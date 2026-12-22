// Guided model install: downloads a manifest model from its upstream host straight into the ComfyUI
// models folder, one at a time. A download writes to <file>.part, resumes from it with an HTTP Range
// request, and is only renamed into place once its SHA-256 matches the one Hugging Face publishes
// (the X-Linked-ETag of an LFS/Xet file). Nothing is deleted except a .part that failed its check.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable, Transform } from 'node:stream'
import { catalogModels, hasModelFile, installModelRemote, modelFolderKey, modelFolderKeys } from './comfyupdate.js'
import { isLocalUrl } from './comfylauncher.js'
import { modelOptions, resolveModel } from './setup.js'

// The ComfyUI folder a model goes in: prefer the folder named exactly like the manifest's model type
// (ComfyUI lists unet before diffusion_models), from the first install ComfyUI reports.
export async function modelTarget(comfy, model) {
  const [kind, ...sub] = model.folder.split('/')
  const folders = await comfy.req('/experiment/models')
  const entry = folders.find((f) => f.name === kind)
  if (!entry?.folders?.length) throw new Error(`ComfyUI has no "${kind}" models folder.`)
  const dir = entry.folders.find((f) => path.basename(f) === kind) || entry.folders[0]
  return path.join(dir, ...sub, model.match)
}

// The person's own Hugging Face login, for gated models (LTX-2.5 and its LoRAs need their licence accepted on
// Hugging Face, then a logged-in download): HF_TOKEN, else the token `hf auth login` saved (HF_HOME, else
// ~/.cache/huggingface). Sent only to huggingface.co; never logged or kept by IV Studio.
// The token saved in IV Studio (Settings → Setup, or the Cloud page) comes first; the window sets it at start and
// whenever it changes.
let savedToken = null
export const setSavedHfToken = (t) => (savedToken = t || null)
export function hfLoginFrom(env = process.env, home = os.homedir()) {
  if (savedToken) return 'iv'
  if (env.HF_TOKEN || env.HUGGING_FACE_HUB_TOKEN) return 'env'
  try {
    return fs.readFileSync(path.join(env.HF_HOME || path.join(home, '.cache', 'huggingface'), 'token'), 'utf8').trim() ? 'hf' : null
  } catch {
    return null
  }
}
export function hfToken(env = process.env, home = os.homedir()) {
  if (savedToken) return savedToken
  const t = env.HF_TOKEN || env.HUGGING_FACE_HUB_TOKEN
  if (t) return t.trim()
  const file = path.join(env.HF_HOME || path.join(home, '.cache', 'huggingface'), 'token')
  try {
    return fs.readFileSync(file, 'utf8').trim() || null
  } catch {
    return null
  }
}
export const authFor = (url, token = hfToken()) => (token && /^https:\/\/huggingface\.co\//.test(url) ? { Authorization: `Bearer ${token}` } : {})
const GATED = (url) => `This model is gated: open ${url.replace(/\/resolve\/.*/, '')} while logged in to Hugging Face, accept its licence, then add a Read token in Settings → Setup → Optional tools (or run hf auth login) and try again.`

// Size and SHA-256 as Hugging Face publishes them, without downloading.
export async function upstreamInfo(url, { signal } = {}) {
  const timeout = AbortSignal.timeout(30000)
  const res = await fetch(url, { method: 'HEAD', redirect: 'manual', headers: authFor(url), signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  const sha256 = res.headers.get('x-linked-etag')?.replace(/"/g, '')
  const size = Number(res.headers.get('x-linked-size') || res.headers.get('content-length')) || null
  if (res.status === 401 || res.status === 403) throw new Error(/huggingface\.co/.test(url) ? GATED(url) : 'The host refused the download. The model may need its licence accepted on its page first.')
  if (res.status >= 400) throw new Error(`The host answered ${res.status}.`)
  return { sha256: /^[0-9a-f]{64}$/.test(sha256 || '') ? sha256 : null, size }
}

async function hashFile(file, hash) {
  await pipeline(fs.createReadStream(file), new Transform({ transform: (chunk, _e, cb) => (hash.update(chunk), cb()) }))
}

// The part of a download URL that names the file, with the revision dropped: Hugging Face and GitHub both put the
// file behind .../resolve/<revision>/<name>, and the two hosts often hold different revisions of the same file.
export function fileKey(url) {
  try {
    const u = new URL(url)
    const parts = u.pathname.split('/').filter(Boolean)
    const at = parts.findIndex((p) => p === 'resolve' || p === 'download')
    const base = (at > 0 ? parts.slice(0, at) : parts.slice(0, -1)).join('/')
    return `${u.host}|${base}|${parts[parts.length - 1] || ''}`.toLowerCase()
  } catch {
    return null
  }
}

// ComfyUI-Manager on another PC only downloads a file it recognises from its own model list, so a manifest model has
// to be found in that list first. Three ways, surest first: the very same URL; the same file under another revision;
// or the same file name going into the same ComfyUI folder. A name shared by two entries is no match at all, because
// Manager would then have to guess which file to fetch.
export function catalogMatch(model, catalog = [], folderKeys = []) {
  const entries = catalog.filter((c) => c?.url && c?.filename && c.filename !== '<huggingface>')
  const byUrl = entries.filter((c) => c.url === model.url)
  if (byUrl.length) return { entry: byUrl[0], how: 'url' }
  const want = fileKey(model.url)
  if (want) {
    const byFile = entries.filter((c) => fileKey(c.url) === want)
    if (byFile.length === 1) return { entry: byFile[0], how: 'file' }
  }
  const kind = String(model.folder || '').split('/')[0].toLowerCase()
  const name = String(model.match || '').toLowerCase()
  const byName = entries.filter((c) => String(c.filename).toLowerCase() === name && String(modelFolderKey(c, folderKeys) || '').toLowerCase() === kind)
  return byName.length === 1 ? { entry: byName[0], how: 'name' } : null
}

export class ModelInstaller {
  // optInOk(name): has the person accepted that opt-in's terms (derope.js)? A model marked "optIn" in models.json is
  // refused until then, whoever asks for it (Setup, a bulk download, an agent).
  constructor({ comfy, manifest, onUpdate, optInOk = () => false, remoteManage = null }) {
    this.comfy = comfy
    this.manifest = manifest
    this.optInOk = optInOk
    this.onUpdate = onUpdate || (() => {})
    // the app sets this: () => true when a ComfyUI on the network downloads its own models (see downloadRemote)
    this.remoteManage = remoteManage
    this.state = {} // id -> {status: queued|downloading|verifying|done|error|paused, received, total, error}
    this.queue = []
    this.running = null
  }

  set(id, patch) {
    this.state[id] = { ...this.state[id], ...patch }
    this.onUpdate({ id, ...this.state[id] })
  }

  status = () => this.state

  enqueue(ids) {
    for (const id of ids) {
      const m = this.manifest.models.find((x) => x.id === id)
      if (!m) throw new Error(`Unknown model "${id}".`)
      if (m.optIn && !this.optInOk(m.optIn)) throw Object.assign(new Error(`${m.label} has its own licence (${m.licence || 'see its page'}). Turn it on first, where IV Studio shows that licence (Shots → Finish → Deroping).`), { code: 'opt_in' })
      if (this.queue.includes(id) || this.running?.id === id) continue
      this.queue.push(id)
      this.set(id, { status: 'queued', error: null })
    }
    this.next()
    return this.state
  }

  cancel(id) {
    this.queue = this.queue.filter((q) => q !== id)
    if (this.running?.id === id) this.running.abort.abort()
    else if (this.state[id]) this.set(id, { status: 'paused' })
    return this.state
  }

  async next() {
    if (this.running || !this.queue.length) return
    const id = this.queue.shift()
    const abort = new AbortController()
    this.running = { id, abort }
    try {
      await this.download(this.manifest.models.find((m) => m.id === id), abort.signal)
    } catch (err) {
      this.set(id, abort.signal.aborted ? { status: 'paused' } : { status: 'error', error: err.message })
    } finally {
      this.running = null
      this.next()
    }
  }

  async download(model, signal) {
    if (this.remoteManage?.()) return this.downloadRemote(model, signal)
    const target = await modelTarget(this.comfy, model)
    if (fs.existsSync(target)) {
      await this.ensureVisible(model)
      return this.set(model.id, { status: 'done', path: target })
    }
    this.set(model.id, { status: 'downloading', received: 0, total: model.size || null, path: target })
    // a pinned SHA-256 in the manifest (the Recommended shelf) wins over the one the host publishes; one that isn't a
    // real hash (Hugging Face shows "****…" for a gated file to anyone without access: #32) is ignored
    const up = await upstreamInfo(model.url, { signal })
    const pinned = /^[0-9a-f]{64}$/.test(model.sha256 || '') ? model.sha256 : null
    const sha256 = pinned || up.sha256
    const size = up.size || model.size
    const part = `${target}.part`
    fs.mkdirSync(path.dirname(target), { recursive: true })

    const free = fs.statfsSync(path.dirname(target))
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0
    if (size && free.bavail * free.bsize < size - have + 1024 ** 3) throw new Error(`Not enough free space on ${path.parse(target).root} for ${(size / 1024 ** 3).toFixed(1)} GB.`)

    // Resume: the bytes already on disk go into the hash first.
    const hash = createHash('sha256')
    let received = have
    if (have) {
      this.set(model.id, { status: 'verifying', received, total: size, path: target })
      await hashFile(part, hash)
    }
    if (!size || received < size) {
      const res = await fetch(model.url, { headers: { ...authFor(model.url), ...(received ? { Range: `bytes=${received}-` } : {}) }, signal })
      if (res.status === 401 || res.status === 403) throw new Error(/huggingface\.co/.test(model.url) ? GATED(model.url) : `Download failed: the host answered ${res.status}.`)
      if (!res.ok) throw new Error(`Download failed: the host answered ${res.status}.`)
      if (received && res.status !== 206) throw new Error('The host would not resume this download. Delete the .part file and try again.')
      let last = 0
      const counter = new Transform({
        transform: (chunk, _e, cb) => {
          hash.update(chunk)
          received += chunk.length
          if (Date.now() - last > 500) {
            last = Date.now()
            this.set(model.id, { status: 'downloading', received, total: size, path: target })
          }
          cb(null, chunk)
        }
      })
      await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(part, { flags: have ? 'a' : 'w' }), { signal })
    }

    this.set(model.id, { status: 'verifying', received, total: size })
    const digest = hash.digest('hex')
    if (sha256 && digest !== sha256) {
      fs.rmSync(part, { force: true })
      throw new Error('The download did not match its published checksum and was removed. Try again.')
    }
    fs.renameSync(part, target)
    await this.ensureVisible(model)
    this.set(model.id, { status: 'done', received, total: size, path: target, sha256: digest, verified: !!sha256 })
  }

  async ensureVisible(model) {
    if (!this.comfy.url || isLocalUrl(this.comfy.url)) return
    const info = await this.comfy.objectInfo()
    if (!resolveModel(model, modelOptions(info, model) || [])) {
      throw new Error(`${model.label} is not visible to ComfyUI after downloading. Check that the model folder is shared with the ComfyUI machine and that its loader is installed, then check again.`)
    }
  }

  // A model for a ComfyUI that isn't on this PC: ComfyUI-Manager there downloads it into that ComfyUI's own models
  // folder, so the file never passes through this PC at all. Manager only fetches what its own model list holds, and
  // it fetches whatever its list points at, so the entry is first checked against the SHA-256 IV Studio pins (or the
  // size the host publishes). A model that can't be matched or checked ends as a plain instruction naming the folder
  // and the URL, rather than as the wrong file quietly landing on the other PC.
  async downloadRemote(model, signal) {
    const kind = String(model.folder || '').split('/')[0]
    const hand = (why) => new Error(`I can’t download ${model.label} on that PC: ${why}. Save the file there yourself in ComfyUI/models/${model.folder}/${model.match}, from ${model.url}`)
    const stopped = () => {
      if (signal?.aborted) throw Object.assign(new Error('stopped'), { ivStopped: true })
    }
    try {
      stopped()
      this.set(model.id, { status: 'downloading', remote: true, total: model.size || null })
      const [keys, catalog] = await Promise.all([modelFolderKeys(this.comfy), catalogModels(this.comfy)])
      const hit = catalogMatch(model, catalog, keys)
      if (!hit) throw hand('ComfyUI-Manager there has no entry for it, and Manager only downloads files named in its own model list')
      const folderKey = modelFolderKey(hit.entry, keys) || kind
      const where = `ComfyUI/models/${folderKey}/${hit.entry.filename}`
      // Manager's own flag is a hint; the folder listing on that PC is what ComfyUI will really find there
      if (await hasModelFile(this.comfy, folderKey, hit.entry.filename)) {
        await this.ensureVisible(model)
        return this.set(model.id, { status: 'done', remote: true, verified: false, path: where })
      }
      stopped()
      const pinned = /^[0-9a-f]{64}$/.test(model.sha256 || '') ? model.sha256 : null
      if (hit.how !== 'url') {
        const up = await upstreamInfo(hit.entry.url).catch(() => null)
        if (!up) throw hand('neither this PC nor that one can read its size or checksum on the host. If the file needs a licence accepted, its Hugging Face Read token has to be on that PC')
        if (pinned && up.sha256 && up.sha256 !== pinned) throw hand('its entry in that PC’s ComfyUI-Manager list is another revision of this file')
        const checked = (pinned && up.sha256) || (up.size && model.size && up.size === model.size)
        if (!checked) throw hand('neither this PC nor that one can check it is the same file IV Studio expects')
      }
      const size = model.size || null
      const res = await installModelRemote(this.comfy, hit.entry, {
        filename: hit.entry.filename,
        folderKey,
        onProgress: () => {
          stopped()
          this.set(model.id, { status: 'downloading', remote: true, total: size, path: where })
        }
      })
      await this.ensureVisible(model)
      this.set(model.id, { status: 'done', remote: true, verified: res.verified, total: size, path: where })
    } catch (err) {
      if (err?.ivStopped) {
        this.set(model.id, { status: 'paused', error: null, note: 'IV Studio stopped waiting, but ComfyUI-Manager may still be downloading it on that PC. Check the models folder there before trying again.' })
        throw err
      }
      if (err?.code === 'missing') throw new Error('ComfyUI-Manager isn’t installed on that PC, so IV Studio can’t download models to it. Install it there (github.com/Comfy-Org/ComfyUI-Manager), restart ComfyUI, then try again.')
      if (err?.code === 'security') throw new Error('ComfyUI-Manager’s security level on that PC blocks downloads. Set security_level = normal in that ComfyUI’s user/__manager/config.ini, restart ComfyUI, then try again.')
      throw err
    }
  }
}
