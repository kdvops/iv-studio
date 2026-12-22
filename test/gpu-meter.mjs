// The title bar's GPU meter (src/service/gpustat.js): it reads the driver's count (nvidia-smi, as Task Manager
// shows it) for a ComfyUI on this PC, and ComfyUI's own figures otherwise. Matthew, 2026-12-09: with MiniMax running
// the meter showed far less than the GPU really had in use, because ComfyUI's vram_free counts PyTorch's cache as free
// and leaves out other programs.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DriverGpu, findNvidiaSmi, gpuReading, isLocalComfy, parseGpus, pickGpu } from '../src/service/gpustat.js'

let failed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` -> ${extra}` : ''}`)
  if (!ok) failed++
}
const here = path.dirname(fileURLToPath(import.meta.url))
const STANDIN = path.join(here, 'fixtures', 'smi-standin.mjs')
const MIB = 1024 ** 2
const GIB = 1024 ** 3

// nvidia-smi's lines
const two = parseGpus('0, NVIDIA GeForce RTX 4090, 24564, 22100, 2015\r\n1, NVIDIA GeForce RTX 3060, 12288, 300, 11800\r\n')
check('two GPUs read, in bytes', two.length === 2 && two[0].used === 22100 * MIB && two[0].total === 24564 * MIB && two[1].name === 'NVIDIA GeForce RTX 3060', JSON.stringify(two))
check('a line it cannot read is left out', parseGpus('0, NVIDIA GeForce RTX 4090, [N/A], [N/A], [N/A]\nNo devices were found\n').length === 0)
check('nothing in, nothing out', parseGpus('').length === 0 && parseGpus(null).length === 0)

// which GPU: the one ComfyUI renders on
check('picks the GPU ComfyUI names', pickGpu(two, 'cuda:0 NVIDIA GeForce RTX 3060 : cudaMallocAsync').name === 'NVIDIA GeForce RTX 3060')
check('else the first', pickGpu(two, null).name === 'NVIDIA GeForce RTX 4090' && pickGpu(two, 'cuda:0 Some Other Card : native').name === 'NVIDIA GeForce RTX 4090')
check('no GPUs, none picked', pickGpu([], 'x') === null && pickGpu(null) === null)

// the reading: what Matthew saw. ComfyUI said 1.5 GB in use while the driver said 3.9 GB (idle), and during a render
// PyTorch's cache counts as free in ComfyUI's figure.
const comfyDev = { name: 'cuda:0 NVIDIA GeForce RTX 4090 : cudaMallocAsync', vram_total: 24 * GIB, vram_free: 15 * GIB, torch_vram_total: 14 * GIB, torch_vram_free: 6 * GIB }
const driver = parseGpus('0, NVIDIA GeForce RTX 4090, 24564, 22100, 2015')
const r = gpuReading({ driver, d: comfyDev, local: true })
check('local ComfyUI: the driver’s figures', r.source === 'driver' && r.used === 22100 * MIB && r.total === 24564 * MIB && r.name === 'NVIDIA GeForce RTX 4090', JSON.stringify(r))
check('ComfyUI’s share kept for the hover text', r.comfyHeld === 14 * GIB)
check('driver read while ComfyUI is busy (no answer)', gpuReading({ driver, d: null, local: true })?.used === 22100 * MIB)
const c = gpuReading({ driver: null, d: comfyDev, local: true })
check('no driver: ComfyUI’s figures, as before', c.source === 'comfyui' && c.used === 9 * GIB && c.total === 24 * GIB && c.name === 'NVIDIA GeForce RTX 4090', JSON.stringify(c))
check('ComfyUI on another machine: never this PC’s driver', gpuReading({ driver, d: comfyDev, local: false }).source === 'comfyui')
check('nothing at all: no GPU part', gpuReading({ driver: null, d: null, local: true }) === null)
check('cudaMallocAsync’s tiny torch total is not shown as ComfyUI’s share', gpuReading({ driver, d: { ...comfyDev, torch_vram_total: 30 * MIB }, local: true }).comfyHeld === null)

// which ComfyUI addresses are this PC
check('local addresses', ['http://127.0.0.1:8188', 'http://localhost:8188/', 'http://[::1]:8188'].every(isLocalComfy))
check('other addresses', !['http://192.168.1.20:8188', 'https://abc.modal.run', 'not a url', ''].some(isLocalComfy))

// finding nvidia-smi
check('IV_STUDIO_NVIDIA_SMI wins', findNvidiaSmi({ IV_STUDIO_NVIDIA_SMI: STANDIN }, 'win32') === STANDIN)
check('a stand-in that is not there: none', findNvidiaSmi({ IV_STUDIO_NVIDIA_SMI: path.join(here, 'nope.mjs') }, 'win32') === null)
check('a Mac: none', findNvidiaSmi({ PATH: '/usr/bin' }, 'darwin') === null)

// reading the stand-in for real (a child process, as the app does)
const out = '0, NVIDIA GeForce RTX 4090, 24564, 23000, 1100\n'
process.env.SMI_STANDIN_OUT = out
const real = await new DriverGpu({ exe: () => STANDIN }).read()
check('reads the stand-in nvidia-smi', real?.[0]?.used === 23000 * MIB, JSON.stringify(real))
process.env.SMI_STANDIN_FAIL = '1'
check('a failing nvidia-smi: null for that reading', (await new DriverGpu({ exe: () => STANDIN }).read()) === null)
delete process.env.SMI_STANDIN_FAIL

// a missing nvidia-smi is not looked for every 4 s
let t = 0
let looked = 0
const missing = new DriverGpu({ exe: () => (looked++, null), now: () => t })
await missing.read()
await missing.read()
t += 4 * 60 * 1000
await missing.read()
check('missing: asked once in 5 minutes', looked === 1, `looked ${looked}`)
t += 2 * 60 * 1000
await missing.read()
check('then asked again', looked === 2, `looked ${looked}`)

// the meter itself uses the reading's used figure (SystemMeter.jsx)
import fs from 'node:fs'
const meter = fs.readFileSync(path.join(here, '..', 'src', 'renderer', 'src', 'components', 'SystemMeter.jsx'), 'utf8')
check('the meter shows the reading’s used figure', /st\.gpu\.used \?\? st\.gpu\.total - st\.gpu\.free/.test(meter))
check('the hover says whose count it is', /as Task Manager counts it/.test(meter) && /as ComfyUI counts it/.test(meter))

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
