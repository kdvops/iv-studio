// This PC's GPU memory as the driver counts it, for the title bar's meter (SystemMeter.jsx) and Free memory.
// Matthew (2026-12-09): "I can have Minimax running and it still is like not using the maximum VRAM, even though I
// know it probably is." The meter read ComfyUI's /system_stats, whose vram_free is CUDA's free memory plus what
// PyTorch holds but isn't using at that moment. So it left out what other programs use (idle on his 4090: driver
// 3.9 GB in use, ComfyUI's figure 1.5 GB), counted PyTorch's cache as free during a render, and skipped a reading
// whenever a busy ComfyUI took over 4 s to answer. nvidia-smi (installed with every NVIDIA driver on Windows and Linux)
// gives the same figure as Task Manager's dedicated GPU memory and answers while ComfyUI renders.
//
//   nvidia-smi --query-gpu=index,name,memory.total,memory.used,memory.free --format=csv,noheader,nounits
//   0, NVIDIA GeForce RTX 4090, 24564, 3960, 20179          (MiB)
//
// No NVIDIA driver (a Mac, an AMD card): null, and the meter keeps ComfyUI's figure.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const MIB = 1024 ** 2
const QUERY = ['--query-gpu=index,name,memory.total,memory.used,memory.free', '--format=csv,noheader,nounits']

// Where nvidia-smi is: IV_STUDIO_NVIDIA_SMI (a stand-in for tests), Windows' System32 (where the driver puts it),
// the driver's older folder, then PATH. null when none is there.
export function findNvidiaSmi(env = process.env, platform = process.platform) {
  if (env.IV_STUDIO_NVIDIA_SMI) return fs.existsSync(env.IV_STUDIO_NVIDIA_SMI) ? env.IV_STUDIO_NVIDIA_SMI : null
  if (platform === 'darwin') return null
  const exe = platform === 'win32' ? 'nvidia-smi.exe' : 'nvidia-smi'
  const spots = platform === 'win32' ? [path.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', exe), path.join(env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', exe)] : ['/usr/bin/nvidia-smi', '/usr/local/bin/nvidia-smi']
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) spots.push(path.join(dir, exe))
  return (
    spots.find((p) => {
      try {
        return fs.statSync(p).isFile()
      } catch {
        return false
      }
    }) || null
  )
}

// nvidia-smi's CSV lines -> [{ index, name, total, used, free }] in bytes. A line it can't read is left out.
export function parseGpus(text) {
  const out = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const cells = line.split(',').map((c) => c.trim())
    if (cells.length < 5) continue
    const [index, name, total, used, free] = [Number(cells[0]), cells[1], Number(cells[2]), Number(cells[3]), Number(cells[4])]
    if (!Number.isFinite(index) || !name || ![total, used, free].every(Number.isFinite) || total <= 0) continue
    out.push({ index, name, total: total * MIB, used: used * MIB, free: free * MIB })
  }
  return out
}

// The GPU ComfyUI renders on, from its device name ("cuda:0 NVIDIA GeForce RTX 4090 : cudaMallocAsync"): the one
// with that name (CUDA and nvidia-smi can number GPUs differently), else the first.
export function pickGpu(gpus, comfyName) {
  if (!gpus?.length) return null
  const want = String(comfyName || '').replace(/^cuda:\d+\s*/, '').replace(/\s*:.*$/, '').trim().toLowerCase()
  return (want && gpus.find((g) => g.name.toLowerCase() === want)) || gpus[0]
}

// Reads the driver. A missing nvidia-smi is asked again only after 5 minutes (it doesn't appear mid-session); a
// slow or failing one gives null for that reading.
export class DriverGpu {
  constructor({ exe = () => findNvidiaSmi(), run = runSmi, now = () => Date.now() } = {}) {
    this.exe = exe
    this.run = run
    this.now = now
    this.missingAt = null
  }

  async read() {
    if (this.missingAt != null && this.now() - this.missingAt < 5 * 60 * 1000) return null
    const exe = this.exe()
    if (!exe) return (this.missingAt = this.now()), null
    try {
      const gpus = parseGpus(await this.run(exe))
      this.missingAt = null
      return gpus.length ? gpus : null
    } catch (err) {
      if (err?.code === 'ENOENT') this.missingAt = this.now()
      return null
    }
  }
}

function runSmi(exe) {
  return new Promise((resolve, reject) => {
    const isScript = /\.(mjs|cjs|js)$/i.test(exe)
    const file = isScript ? process.execPath : exe
    const args = isScript ? [exe, ...QUERY] : QUERY
    execFile(file, args, { timeout: 3000, windowsHide: true, env: isScript ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env }, (err, stdout) => (err ? reject(err) : resolve(stdout)))
  })
}

// The meter's GPU reading: the driver's figures for the GPU ComfyUI uses when ComfyUI runs on this PC, else
// ComfyUI's own. d: ComfyUI's /system_stats device (or null). local: ComfyUI is on this PC (not a cloud or another
// machine). comfyHeld: what PyTorch has reserved, when ComfyUI says (its allocator may not count it: then null).
export function gpuReading({ driver, d, local }) {
  const comfyHeld = d && Number(d.torch_vram_total) > 256 * MIB ? d.torch_vram_total : null
  const g = local ? pickGpu(driver, d?.name) : null
  if (g) return { name: g.name, total: g.total, free: g.free, used: g.used, comfyHeld, source: 'driver' }
  if (!d) return null
  return { name: String(d.name).replace(/^cuda:\d+\s*/, '').replace(/\s*:.*$/, ''), total: d.vram_total, free: d.vram_free, used: d.vram_total - d.vram_free, comfyHeld, source: 'comfyui' }
}

// Free GPU memory on this PC in bytes, for Unload before renders' check (llm.js releaseWriterServer, GitHub #98): the
// driver's count over every NVIDIA card (the writer may sit on another card than ComfyUI), else the free memory of a
// ComfyUI running on this PC, else null (nothing to check with). comfy: () => the Studio's Comfy, read when asked.
export function gpuFreeReader({ driver = new DriverGpu(), comfy = () => null } = {}) {
  return async () => {
    const gpus = await driver.read().catch(() => null)
    if (gpus?.length) return gpus.reduce((sum, g) => sum + g.free, 0)
    const c = comfy()
    if (!c || c.remote || !isLocalComfy(c.url)) return null
    const st = await c.systemStats({ timeout: 2000 }).catch(() => null)
    const free = Number(st?.devices?.[0]?.vram_free)
    return Number.isFinite(free) && free > 0 ? free : null
  }
}

// Is this ComfyUI address on this PC?
export function isLocalComfy(url) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}
