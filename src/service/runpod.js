// Cloud mode on the user's own RunPod account, beside Modal (cloud.js). RunPod has no scale-to-zero web
// server, so IV Studio runs ComfyUI in an on-demand pod instead: a network volume in one data center holds
// ComfyUI, its node packs and the H3 models (installed by the first pod, kept for the next), and each wake
// starts a pod from RunPod's official PyTorch image with this app version's resources/cloud folder packed
// into an environment variable. The pod's gate (gate.py) asks for IV Studio's token, reports how far the boot
// got at /iv/health and deletes the pod once it has been idle, so the GPU is billed only while it's up.
// Everything goes through RunPod's REST API v2 with the user's API key (stored encrypted by the app).
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const API = 'https://api.runpod.io/v2' // REST v1 (rest.runpod.io/v1) is retired and no longer resolves (#100)
export const IMAGE = 'runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404'
export const VOLUME_NAME = 'iv-studio'
export const VOLUME_GB = 100 // the H3 models are about 60 GB; ComfyUI, its Python and renders take the rest
// RunPod's network storage prices (per GB a month; its data center catalog, 2026-12-22), for the grow question. A data
// center has one kind or the other: a new volume gets what its data center offers.
export const VOLUME_PER_GB_MONTH = 0.09
export const VOLUME_PER_GB_MONTH_FAST = 0.14
export const volumePerGbMonth = (volume) => (volume?.type === 'HIGH_PERFORMANCE' ? VOLUME_PER_GB_MONTH_FAST : VOLUME_PER_GB_MONTH)
// How long RunPod gets to answer a question. Without it a call RunPod never answered left the setup waiting for minutes
// on "Finding a data center" (2026-12-22). Only reads: a pod or volume that is being made is never given up on halfway.
const READ_TIMEOUT = 30000
export const POD_PREFIX = 'iv-studio'
const PORT = 8189
const CHUNK = 64 * 1024 * 1024 // RunPod's proxy refuses request bodies over 100 MB

// A full disk, in any of the ways a pod reports it: the gate's 507 (#110), Python's own words for ENOSPC (28) and
// EDQUOT (122, RunPod's network volumes have a quota), from an older pod that still answers a bare 500.
export const DISK_FULL = /No space left on device|Disk quota exceeded|\[Errno (28|122)\]|ENOSPC|EDQUOT|storage is full/i
// The plain sentence for a full cloud volume. sizeGb: the volume's size when known (settings.runpod, RunPod's API).
export function diskFullWords({ file = null, sizeGb = null, what = 'cloud storage' } = {}) {
  const size = sizeGb ? ` (${sizeGb} GB)` : ''
  const lost = file ? `, so ${file} couldn’t be saved there` : ''
  return `Your ${what}${size} is full${lost}. Make the volume bigger on RunPod, then shut down the cloud GPU on the Cloud page so the next one starts with the new size.`
}
// An error for a full disk, marked so callers can add what they know (the volume's size)
const diskError = (message, extra = {}) => Object.assign(new Error(message), { code: 'disk_full', status: 507, ...extra })

// GPUs that hold MiniMax H3 comfortably, in the order IV Studio falls back through when the chosen one is out
// of stock in the volume's data center. Prices are RunPod's Secure Cloud list prices (2026-11-03, per hour,
// billed by the second; the RTX 5090 checked 2026-11-06); the Cloud page shows the live ones from RunPod's
// catalog when it can reach it. The 5090 is Blackwell: the pod's torch comes from the CUDA 12.8 index, which has it.
export const GPUS = [
  { id: 'NVIDIA L40S', label: 'L40S · 48 GB', perHour: 1.09, note: 'Recommended: fits H3 in memory, best value' },
  { id: 'NVIDIA RTX 6000 Ada Generation', label: 'RTX 6000 Ada · 48 GB', perHour: 0.99, note: 'Same memory as the L40S, a little slower' },
  { id: 'NVIDIA A100 80GB PCIe', label: 'A100 · 80 GB', perHour: 1.79, note: 'More memory headroom for long sequences' },
  { id: 'NVIDIA H100 80GB HBM3', label: 'H100 · 80 GB', perHour: 3.99, note: 'About twice as fast, about four times the price' },
  { id: 'NVIDIA GeForce RTX 5090', label: 'RTX 5090 · 32 GB', perHour: 1.19, note: 'The newest GeForce: more memory than the 4090; often short on stock' },
  { id: 'NVIDIA GeForce RTX 4090', label: 'RTX 4090 · 24 GB', perHour: 0.89, note: 'The cheapest; the same card IV Studio is built on' }
]

export class RunPod {
  // key: () => the user's RunPod API key. fetchImpl and api are for tests.
  constructor({ resourcesDir, key, onLog, fetchImpl = fetch, api = API, chunk = CHUNK, readTimeout = READ_TIMEOUT }) {
    this.chunk = chunk
    this.readTimeout = readTimeout
    this.resourcesDir = resourcesDir
    this.key = key
    this.onLog = onLog || (() => {})
    this.fetch = fetchImpl
    this.api = api
  }

  async req(route, { method = 'GET', json } = {}) {
    const key = this.key()
    if (!key) throw new Error('Add your RunPod API key first.')
    const read = method === 'GET'
    const res = await this.fetch(this.api + route, {
      method,
      ...(read ? { signal: AbortSignal.timeout(this.readTimeout) } : {}),
      headers: { Authorization: `Bearer ${key}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : undefined
    }).catch((err) => {
      if (read && /Timeout|Abort/.test(err?.name)) throw Object.assign(new Error('RunPod didn’t answer. Nothing was started by this. Check your connection and status.runpod.io, then try again.'), { code: 'timeout' })
      throw err
    })
    const text = await res.text()
    let body = null
    try {
      body = text ? JSON.parse(text) : null
    } catch {}
    if (!res.ok) {
      const why = body?.detail || body?.title || body?.error || text.slice(0, 300)
      if (res.status === 401 || res.status === 403) throw Object.assign(new Error('RunPod refused the API key. Check it on RunPod’s Settings → API Keys page.'), { status: res.status })
      throw Object.assign(new Error(`RunPod ${method} ${route.split('?')[0]} ${res.status}: ${why}`), { status: res.status, body })
    }
    return body
  }

  static list(body, ...keys) {
    if (Array.isArray(body)) return body
    for (const k of keys) if (Array.isArray(body?.[k])) return body[k]
    return []
  }

  // Checks the key (any read works); returns how many network volumes the account has.
  async check() {
    const vols = RunPod.list(await this.req('/network-volumes'), 'networkVolumes', 'items', 'data')
    return { volumes: vols.length }
  }

  // The data centers that can hold a network volume (IV Studio keeps the models on one), each with the GPUs
  // free there now. A GPU free only where there's no network storage is no use to IV Studio.
  async storageCenters() {
    const dcs = RunPod.list(await this.req('/catalog/datacenters?include=GPU_AVAILABILITY'), 'dataCenters')
    return dcs.filter((d) => (d.networkVolumeTypes || []).length).map((d) => ({ id: d.id, standard: d.networkVolumeTypes.includes('STANDARD'), free: (d.gpuAvailability || []).filter((g) => g.availability !== 'NONE').map((g) => g.id) }))
  }

  // The curated GPUs with RunPod's live price, and whether each is free now in a data center with network
  // storage (dataCenters: those data centers). inStock is false for a GPU free only where storage isn't offered.
  async catalog() {
    const [body, centers] = await Promise.all([this.req('/catalog/gpus?include=AVAILABILITY&product=POD&cloud=SECURE&minCudaVersion=12.8'), this.storageCenters()])
    const live = new Map(RunPod.list(body, 'gpus').map((g) => [g.id, g]))
    return GPUS.map((g) => {
      const dataCenters = centers.filter((c) => c.free.includes(g.id)).map((c) => c.id)
      return { ...g, perHour: live.get(g.id)?.price?.secure || g.perHour, inStock: dataCenters.length > 0, dataCenters }
    })
  }

  // "RTX 4090 · 24 GB ($0.89 an hour), A100 · 80 GB ($2.09 an hour)": ours in `list`, cheapest first
  static priced(list) {
    return [...list]
      .sort((a, b) => a.perHour - b.perHour)
      .map((g) => `${g.label} ($${g.perHour.toFixed(2)} an hour)`)
      .join(', ')
  }

  // the same, for the setup's buttons (SetupProgress.jsx)
  static choices(list) {
    return [...list].sort((a, b) => a.perHour - b.perHour).map(({ id, label, perHour }) => ({ id, label, perHour }))
  }

  // A data center that can hold a network volume and has the chosen GPU free now, preferring the one with the
  // most of our GPUs so later wakes have somewhere to fall back to, then the cheaper kind of storage. When the chosen GPU isn't free in any of
  // them, nothing is made: the person is told what is free, and at what price, and chooses. strict: false (training,
  // which falls back across its own GPU list) takes the data center with the most of ours instead.
  async pickDataCenter(gpu, { strict = true } = {}) {
    const [centers, cat] = await Promise.all([this.storageCenters(), this.catalog().catch(() => GPUS)])
    const ours = new Set(GPUS.map((g) => g.id))
    const withChosen = centers.filter((c) => c.free.includes(gpu)).sort((a, b) => b.free.filter((id) => ours.has(id)).length - a.free.filter((id) => ours.has(id)).length || b.standard - a.standard)
    if (withChosen.length) return withChosen[0].id
    if (!strict) {
      const most = centers.map((c) => ({ id: c.id, n: c.free.filter((id) => ours.has(id)).length })).filter((c) => c.n > 0).sort((a, b) => b.n - a.n)[0]
      if (most) return most.id
      throw new Error('No RunPod data center with network storage has an H3-ready GPU free right now. Try again in a few minutes.')
    }
    const label = GPUS.find((g) => g.id === gpu)?.label || gpu
    const free = cat.filter((g) => g.id !== gpu && centers.some((c) => c.free.includes(g.id)))
    const err = new Error(
      `No ${label} is free right now in a RunPod data center that can keep your storage, so nothing was made or billed.` +
        (free.length ? ` Free now: ${RunPod.priced(free)}. Choose one of those, or try again in a little while.` : ' No other H3-ready GPU is free there either. Try again in a little while.')
    )
    err.gpuTaken = true
    err.free = RunPod.choices(free)
    throw err
  }

  // The account's iv-studio volume, or a new one (VOLUME_GB in dataCenter). Storage bills until it's deleted.
  async ensureVolume(dataCenter) {
    const vols = RunPod.list(await this.req('/network-volumes'), 'networkVolumes', 'items', 'data')
    const have = vols.find((v) => v.name === VOLUME_NAME)
    if (have) return have
    this.onLog(`Creating your ${VOLUME_GB} GB network volume "${VOLUME_NAME}" in ${dataCenter}…`)
    return this.req('/network-volumes', { method: 'POST', json: { name: VOLUME_NAME, size: VOLUME_GB, dataCenter } })
  }

  // resources/cloud (+ models.json and IV Studio's node pack) as a base64 .tar.gz, so the pod runs exactly
  // this version's files without IV Studio publishing anything. Windows' own tar writes it.
  // only: just these files of resources/cloud (the training pod needs runpod_train.py alone)
  bundle(only = null) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-runpod-'))
    try {
      for (const f of only || ['runpod_boot.py', 'gate.py', 'ivcloud.py', 'voicehost.py', 'extra_model_paths.yaml', 'cloud.json']) fs.copyFileSync(path.join(this.resourcesDir, 'cloud', f), path.join(dir, f))
      if (!only) {
        fs.copyFileSync(path.join(this.resourcesDir, 'models.json'), path.join(dir, 'models.json'))
        // the voice engine's worker, the same file the PC runs
        fs.copyFileSync(path.join(this.resourcesDir, 'python', 'voice_server.py'), path.join(dir, 'voice_server.py'))
        for (const p of bundledPacks(this.resourcesDir)) fs.cpSync(path.join(this.resourcesDir, p.bundled), path.join(dir, p.dir), { recursive: true, filter: (s) => !s.includes('__pycache__') })
      }
      const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
      const out = path.join(os.tmpdir(), `iv-runpod-${randomBytes(4).toString('hex')}.tgz`)
      execFileSync(tar, ['-czf', out, '-C', dir, '.'], { windowsHide: true })
      const b64 = fs.readFileSync(out).toString('base64')
      fs.rmSync(out, { force: true })
      return b64
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  // hf: the person's Hugging Face token, for gated model files (the pod's own downloads at boot)
  podBody({ gpu, volume, token, idleSeconds, hf = null }) {
    return {
      name: `${POD_PREFIX}-${Date.now().toString(36)}`,
      image: IMAGE,
      cloud: 'SECURE',
      gpu: { id: gpu, count: 1, minCudaVersion: '12.8' },
      dataCenterIds: [volume.dataCenter],
      disk: 40,
      mounts: { network: [{ volumeId: volume.id, path: '/workspace' }] },
      ports: [`${PORT}/http`],
      env: { IV_TOKEN: token, IV_IDLE_SECONDS: String(idleSeconds), IV_BUNDLE: this.bundle(), ...(hf ? { HF_TOKEN: hf } : {}) },
      entrypoint: ['bash', '-c'],
      cmd: ['mkdir -p /opt/iv && echo "$IV_BUNDLE" | base64 -d | tar -xz -C /opt/iv && exec python3 /opt/iv/runpod_boot.py']
    }
  }

  // why a setup's wait ended when the person stopped the GPU during the model download
  static PAUSED = 'Stopped the GPU during the model download, so it no longer bills. Your storage keeps everything downloaded so far: Set up again carries on from there.'
  static url = (podId) => `https://${podId}-${PORT}.proxy.runpod.net`

  // IV Studio's pods that are up or coming up.
  async pods() {
    const all = RunPod.list(await this.req('/pods'), 'pods', 'items', 'data')
    return all
      .filter((p) => String(p.name || '').startsWith(POD_PREFIX) && !['EXITED', 'TERMINATED'].includes(p.status))
      .map((p) => ({ id: p.id, status: p.status, gpu: p.gpu?.id, perHour: p.cost, startedAt: p.startedAt || p.createdAt, url: RunPod.url(p.id) }))
  }

  // The GPUs a pod may start on: the chosen one, then ours that cost no more an hour (live prices), the most
  // memory first. Never a pricier one: the person chose their price (a taken L40S once became a $2.09 A100).
  static fallbacks(gpu, cat = GPUS) {
    const price = (id) => cat.find((g) => g.id === id)?.perHour ?? GPUS.find((g) => g.id === id)?.perHour ?? Infinity
    const memory = (id) => Number(GPUS.find((g) => g.id === id)?.label.match(/(\d+) GB/)?.[1] || 0)
    const cap = price(gpu)
    return [gpu, ...GPUS.map((g) => g.id).filter((id) => id !== gpu && price(id) <= cap).sort((a, b) => memory(b) - memory(a) || price(a) - price(b))]
  }

  // Starts a pod on the chosen GPU, or one of ours that costs no more and is free in the volume's data center.
  async createPod({ gpu, volume, token, idleSeconds, hf = null }) {
    const cat = await this.catalog().catch(() => GPUS)
    const order = RunPod.fallbacks(gpu, cat)
    let last
    for (const id of order) {
      try {
        const pod = await this.req('/pods', { method: 'POST', json: this.podBody({ gpu: id, volume, token, idleSeconds, hf }) })
        if (id !== gpu) this.onLog(`${GPUS.find((g) => g.id === gpu)?.label || gpu} was taken in ${volume.dataCenter}; started a ${GPUS.find((g) => g.id === id)?.label || id} instead.`)
        return { id: pod.id, gpu: id, perHour: pod.cost, url: RunPod.url(pod.id) }
      } catch (err) {
        last = err
        // out of capacity: try the next GPU; anything else (a bad key, a bad request) stops here
        if (!(err.status >= 400 && err.status < 500 && /capacity|available|no (gpu|machine|instance)|stock|resources/i.test(err.message))) throw err
      }
    }
    const label = GPUS.find((g) => g.id === gpu)?.label || gpu
    const pricier = cat.filter((g) => !order.includes(g.id) && (g.dataCenters || []).includes(volume.dataCenter))
    const err = new Error(
      `The ${label} is taken in ${volume.dataCenter} (where your storage is), and no GPU that costs the same or less is free there right now.` +
        (pricier.length ? ` Free there: ${RunPod.priced(pricier)}. Choose one on the Cloud page to use it, or try again in a few minutes.` : ' Try again in a few minutes.')
    )
    err.gpuTaken = true
    err.free = RunPod.choices(pricier)
    err.detail = last?.message
    throw err
  }

  // What the pod's gate says about the boot ({gate, stage, detail, percent}), or null while it's unreachable.
  async health(url) {
    try {
      const res = await this.fetch(`${url}/iv/health`, { signal: AbortSignal.timeout(15000) })
      if (!res.ok) return null
      const h = await res.json()
      return h?.gate === 'ok' ? h : null
    } catch {
      return null
    }
  }

  // Waits for the pod's ComfyUI, logging each new boot stage. The first boot installs and downloads (30+ min).
  // Stop the GPU, keep the download (the slow-download warning) sets paused: the wait ends with PAUSED.
  async waitReady(url, { timeoutMs = 3 * 3600 * 1000, onStage } = {}) {
    const t0 = Date.now()
    let said = ''
    this.paused = false
    for (;;) {
      if (this.paused) {
        this.paused = false
        throw new Error(RunPod.PAUSED)
      }
      const h = await this.health(url)
      const line = h ? `${h.stage || 'booting'}: ${h.detail || ''}` : 'Waiting for the pod to boot…'
      if (line !== said) {
        this.onLog(line)
        onStage?.(h)
        said = line
      }
      // the setup's progress view follows every answer (model percentages change within a stage)
      this.onHealth?.(h)
      if (h?.stage === 'ready') return { seconds: Math.round((Date.now() - t0) / 1000) }
      if (h?.stage === 'error') throw DISK_FULL.test(h.detail || '') ? diskError(diskFullWords()) : new Error(`The cloud pod stopped: ${h.detail}`)
      if (Date.now() - t0 > timeoutMs) throw new Error('The cloud pod took too long to start.')
      await new Promise((r) => setTimeout(r, 5000))
    }
  }

  // Deletes IV Studio's pods now (Shut down GPU). The volume, and everything on it, stays.
  async stopAll() {
    const running = await this.pods()
    for (const p of running) {
      this.onLog(`Shutting down cloud GPU ${p.id}…`)
      await this.req(`/pods/${p.id}`, { method: 'DELETE' })
    }
    return { stopped: running.length }
  }

  // The account's iv-studio volume ({id, size (GB), dataCenter}), or null.
  async volume(id) {
    const vols = RunPod.list(await this.req('/network-volumes'), 'networkVolumes', 'items', 'data')
    return vols.find((v) => v.id === id) || null
  }

  // Makes the volume bigger (RunPod can't make one smaller). Only with the person's OK: storage bills monthly.
  async growVolume(id, sizeGb) {
    this.onLog(`Growing your network volume to ${sizeGb} GB…`)
    return this.req(`/network-volumes/${id}`, { method: 'PATCH', json: { size: sizeGb } })
  }

  // The model files on the volume ({path: bytes}), through the running pod's gate. peek: only looking (refreshing
  // the saved lists), which the gate doesn't count as use, so it never keeps an idle GPU up.
  async files(url, token, { peek = false } = {}) {
    const res = await this.fetch(`${url}/iv/files`, { headers: { Authorization: `Bearer ${token}`, ...(peek ? { 'X-IV-Peek': '1' } : {}) }, signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`Listing your cloud storage failed (${res.status}).`)
    return res.json()
  }

  // A running pod's model lists (ComfyUI's /object_info), only looking: never starts a pod, never keeps one up (#111).
  async peekInfo(url, token) {
    const res = await this.fetch(`${url}/object_info`, { headers: { Authorization: `Bearer ${token}`, 'X-IV-Peek': '1' }, signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`Reading the cloud's model lists failed (${res.status}).`)
    return res.json()
  }

  // Downloads models (by id) onto the volume in the running pod, and waits. onProgress gets the gate's report.
  async fetchModels(url, token, ids, { hf = null, onProgress, pollMs = 3000 } = {}) {
    const start = await this.fetch(`${url}/iv/fetch`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, hf: hf || '' }) })
    if (!start.ok && start.status !== 409) throw new Error(`Starting the download in the cloud failed (${start.status}): ${(await start.text()).slice(0, 300)}`)
    for (;;) {
      await new Promise((r) => setTimeout(r, pollMs))
      const res = await this.fetch(`${url}/iv/fetch`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) }).catch(() => null)
      if (!res?.ok) continue
      const f = await res.json()
      onProgress?.(f)
      if (f.state === 'done') return f.done || ids
      if (f.state === 'error') throw DISK_FULL.test(f.error || '') ? diskError(diskFullWords()) : new Error(f.error || 'The download in the cloud stopped.')
    }
  }

  // A local file (a character LoRA or RefMod) into the volume's models folder, through the running pod's
  // gate in 64 MB chunks, then checked against its SHA-256 there. The first chunk says the whole size, so a gate
  // that can see the volume is too full stops before anything is sent (507); a full disk mid-way is a 507 too, and
  // either comes back as an error with code 'disk_full' and plain words (#110).
  async uploadModel(url, token, localFile, remotePath) {
    this.onLog(`Uploading ${path.basename(localFile)}…`)
    const size = fs.statSync(localFile).size
    const hash = createHash('sha256')
    const fd = fs.openSync(localFile, 'r')
    try {
      for (let offset = 0; offset < size || offset === 0; offset += this.chunk) {
        const buf = Buffer.alloc(Math.min(this.chunk, size - offset))
        fs.readSync(fd, buf, 0, buf.length, offset)
        hash.update(buf)
        const res = await this.fetch(`${url}/iv/upload?path=${encodeURIComponent(remotePath)}&offset=${offset}${offset === 0 ? `&size=${size}` : ''}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: buf })
        if (!res.ok) throw await uploadError(res, `Uploading ${path.basename(localFile)}`, path.basename(localFile))
        if (size === 0) break
      }
    } finally {
      fs.closeSync(fd)
    }
    const res = await this.fetch(`${url}/iv/upload?path=${encodeURIComponent(remotePath)}&sha256=${hash.digest('hex')}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) throw await uploadError(res, `Saving ${path.basename(localFile)} in the cloud`, path.basename(localFile))
    return res.json()
  }
}

// What a refused upload chunk means, in words: a full disk (the gate's 507, or a disk error in the text) is its own
// error with the gate's numbers; anything else keeps the status and the first of the body.
export async function uploadError(res, doing, file) {
  const text = await res.text().catch(() => '')
  let body = null
  try {
    body = JSON.parse(text)
  } catch {}
  // the pod's own words when it gave them (the training pod names its training volume), else ours
  if (res.status === 507 || body?.disk === 'full' || DISK_FULL.test(text)) return diskError(body?.disk === 'full' && body.error ? body.error : diskFullWords({ file }), { freeGb: body?.freeGb ?? null, totalGb: body?.totalGb ?? null, file })
  return Object.assign(new Error(`${doing} failed (${res.status}): ${(body?.error || text).slice(0, 200)}`), { status: res.status })
}

// The node packs that ship inside IV Studio (its own, Viggle Remake's): models.json's node_packs with "bundled".
export function bundledPacks(resourcesDir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(resourcesDir, 'models.json'), 'utf8'))
    return (m.node_packs || []).filter((p) => p.bundled && !p.windowsOnly && p.cloud !== false && fs.existsSync(path.join(resourcesDir, p.bundled)))
  } catch {
    return []
  }
}
