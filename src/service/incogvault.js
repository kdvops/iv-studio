// Incognito renders kept out of ComfyUI's folders (Settings → Incognito → Keep renders out of ComfyUI, on by default).
//
// As soon as an Incognito render on this PC's ComfyUI finishes, everything ComfyUI saved for it (videos, pictures,
// sound, Video Helper Suite's workflow PNG beside each video, the path DLSS 5 answers with, and the IV Latent Cache
// files the render wrote) moves into the Incognito data folder (<data>\incognito\renders\<job>), every path the job
// records points there, its temporary previews are deleted from ComfyUI's temp folder, and the prompt is taken out of
// ComfyUI's history (Studio.settleJob writes the job first, then calls forget()).
//
// What ComfyUI needs again later is put back only for the job that needs it and taken away once ComfyUI is idle:
//   - a finish replays its take's graph and reads the take's latent from output\iv_latent_cache (the IV Latent Cache
//     node only looks there), so restoreFor() copies the take's latents back before the finish is queued;
//   - files IV Studio uploaded into input\<Incognito folder> for a job (pictures, a video to continue, a frame) are
//     remembered with where they came from; restage() uploads any a graph names again when they're gone, and
//     cleanup() deletes them (and the restored latents) once ComfyUI's queue is empty.
// Videos ComfyUI reads by path on this PC (VHS_LoadVideoPath: enhance, faces, retakes, Continue's upload) read the
// moved file where it now is. sweep() is the safety net when leaving Incognito, beside the history clear.
// A cloud ComfyUI is left alone: its files are on the cloud, and the ones brought home already land in the Incognito
// data folder (videosFolderOf).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const LATENT_DIR = 'iv_latent_cache'
const localFileUrl = (p) => `ivfile://local/?p=${encodeURIComponent(p)}`
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2))
  fs.renameSync(`${file}.tmp`, file)
}
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}
const isFile = (p) => {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()

// child is inside parent (not parent itself), by path
export function insideDir(child, parent) {
  if (!child || !parent) return false
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

// ComfyUI's output folder from a saved file's full path: fullpath minus "<subfolder>/<filename>"
export function rootFromFullpath(fullpath, subfolder, filename) {
  if (!fullpath || !filename) return null
  const full = path.resolve(fullpath)
  const tail = path.join(String(subfolder || '').replace(/[\\/]+/g, path.sep), filename)
  if (!full.toLowerCase().endsWith((path.sep + tail).toLowerCase())) return null
  return full.slice(0, full.length - tail.length - 1)
}

// Every file a history entry lists, from any node: { filename, subfolder, type, fullpath, workflow }
export function savedFiles(outputs) {
  const list = []
  for (const out of Object.values(outputs || {}))
    for (const v of Object.values(out || {}))
      if (Array.isArray(v)) for (const f of v) if (f && typeof f === 'object' && typeof f.filename === 'string') list.push(f)
  return list
}

// The IV Latent Cache files written between two times (ms): a render's own, since ComfyUI runs one prompt at a time
export function latentsBetween(outputRoot, fromMs, toMs) {
  const dir = path.join(outputRoot, LATENT_DIR)
  let names = []
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.pt'))
  } catch {
    return []
  }
  return names.filter((n) => {
    try {
      const t = fs.statSync(path.join(dir, n)).mtimeMs
      return t >= fromMs && t <= toMs
    } catch {
      return false
    }
  })
}

// When a render ran, from ComfyUI's history messages: { from, to } in ms, or null
export function ranBetween(h) {
  const t = (h?.status?.messages || []).filter((m) => ['execution_start', 'execution_cached', 'execution_success', 'execution_error', 'execution_interrupted'].includes(m[0])).map((m) => Number(m[1]?.timestamp)).filter(Number.isFinite)
  return t.length ? { from: Math.min(...t), to: Math.max(...t) } : null
}

// Moves a file, also across drives; a file ComfyUI still holds for a moment is tried again
async function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true })
  for (let k = 0; ; k++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (err) {
      if (err.code === 'EXDEV') {
        fs.copyFileSync(from, to)
        fs.rmSync(from, { force: true })
        return
      }
      if (k >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err
      await new Promise((r) => setTimeout(r, 300 * (k + 1)))
    }
  }
}
const freeName = (dir, name) => {
  let to = path.join(dir, name)
  const ext = path.extname(name)
  for (let k = 2; fs.existsSync(to); k++) to = path.join(dir, `${path.basename(name, ext)} (${k})${ext}`)
  return to
}

// The output folder ComfyUI was started with (--output-directory, else --base-directory's output), from the argv
// /system_stats reports. Only absolute paths count (a relative one depends on ComfyUI's own working folder). -> path or null
export function outputFromArgv(argv) {
  if (!Array.isArray(argv)) return null
  const value = (flag) => {
    let v = null
    argv.forEach((a, i) => {
      const s = String(a ?? '')
      if (s === flag && argv[i + 1] != null) v = String(argv[i + 1])
      else if (s.startsWith(`${flag}=`)) v = s.slice(flag.length + 1)
    })
    return v && path.isAbsolute(v) ? v : null
  }
  const out = value('--output-directory')
  if (out) return path.normalize(out)
  const base = value('--base-directory')
  return base ? path.join(base, 'output') : null
}

// ComfyUI's output folder on this PC: from a saved file's full path, the folder ComfyUI was started with
// (--output-directory: the custom_nodes guess below would name the wrong folder), the last one found (cached), the
// folder its custom_nodes sit beside (ComfyUI and ComfyUI Desktop keep output there), or the ComfyUI folder in Settings.
export async function findOutputRoot({ comfy, hints = [], cached = '', folder = '' } = {}) {
  for (const f of hints) {
    const r = rootFromFullpath(f.fullpath, f.subfolder, f.filename)
    if (r && isDir(r)) return r
  }
  try {
    const stats = await comfy.req('/system_stats', { timeout: 10000 })
    const r = outputFromArgv(stats?.system?.argv)
    if (r && isDir(r)) return r
  } catch {}
  if (cached && isDir(cached)) return cached
  try {
    const paths = await comfy.req('/internal/folder_paths', { timeout: 10000 })
    for (const p of paths?.custom_nodes || []) {
      const dir = Array.isArray(p) ? p[0] : p
      const out = dir && path.join(path.dirname(dir), 'output')
      if (out && isDir(out)) return out
    }
  } catch {}
  for (const f of folder ? [path.join(folder, 'output'), path.join(folder, 'ComfyUI', 'output')] : []) if (isDir(f)) return f
  return null
}
// ComfyUI keeps input and temp beside output
export const siblingRoots = (output) => (output ? { output, input: path.join(path.dirname(output), 'input'), temp: path.join(path.dirname(output), 'temp') } : null)

export class IncognitoVault {
  // dataDir: the Incognito data folder. comfy: () => the Comfy client in use. isActive: () => Incognito with the
  // setting on. privateFolder: () => the Incognito folder name under input/output. folder: () => Settings' ComfyUI
  // folder. cached / remember: the last output folder found (kept in settings so Shred finds it with ComfyUI off).
  constructor({ dataDir, comfy, isActive = () => true, privateFolder = () => 'IV Private', folder = () => '', cached = () => '', remember = null }) {
    Object.assign(this, { dataDir, comfyOf: comfy, isActive, privateFolder, folder, cached, remember })
    this.root = null
  }
  get comfy() {
    return this.comfyOf()
  }
  get dir() {
    return path.join(this.dataDir, 'renders')
  }
  get stateFile() {
    return path.join(this.dataDir, 'vault', 'state.json')
  }
  state() {
    return { uploads: {}, restored: [], ...readJson(this.stateFile, {}) }
  }
  saveState(s) {
    writeJson(this.stateFile, s)
  }
  // Whether this render's files should move: Incognito, the setting on, and ComfyUI on this PC
  on() {
    return !!this.isActive() && !this.comfy?.remote
  }

  async roots(hints = []) {
    const r = await findOutputRoot({ comfy: this.comfy, hints, cached: this.root || this.cached?.() || '', folder: this.folder?.() || '' })
    if (r && r !== this.root) {
      this.root = r
      try {
        this.remember?.(r)
      } catch {}
    }
    return siblingRoots(r)
  }

  // A finished render (job with outputs from collectOutputs, h: ComfyUI's history entry): its files moved into
  // renders\<job>, job.outputs pointing there, its temp previews deleted. Returns job.vault, or null when nothing ran.
  async afterRender(job, h) {
    if (!this.on() || !job?.id) return null
    const dest = path.join(this.dir, job.id)
    fs.mkdirSync(dest, { recursive: true })
    // the app and the MCP server can both settle a job: the second takes what the first one moved
    const lock = path.join(dest, '.settling')
    if (!this.lock(lock)) {
      for (let k = 0; k < 40; k++) {
        const disk = readJson(this.jobFileOf?.(job.id) || '', null)
        if (disk?.vault) {
          job.outputs = disk.outputs
          job.vault = disk.vault
          return job.vault
        }
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    this.locked = lock
    const files = savedFiles(h?.outputs)
    const roots = await this.roots(files.filter((f) => f.fullpath))
    const moved = new Map() // old path (lower case) -> new path
    const take = async (from) => {
      const key = path.resolve(from).toLowerCase()
      if (moved.has(key) || !isFile(from)) return
      const to = freeName(dest, path.basename(from))
      await move(from, to)
      moved.set(key, to)
    }
    let left = 0
    for (const f of files) {
      if (f.type === 'temp') {
        const p = roots && path.join(roots.temp, f.subfolder || '', f.filename)
        if (p && insideDir(p, roots.temp)) fs.rmSync(p, { force: true })
        continue
      }
      if (f.type && f.type !== 'output') continue
      const from = f.fullpath && isFile(f.fullpath) ? f.fullpath : roots && path.join(roots.output, f.subfolder || '', f.filename)
      if (!from || !isFile(from) || !(roots && insideDir(from, roots.output))) {
        left++
        continue
      }
      await take(from)
      // Video Helper Suite saves the graph as a PNG beside each video
      if (f.workflow) await take(path.join(path.dirname(from), f.workflow)).catch(() => {})
    }
    // files a node reports by path (DLSS 5's answer), and anything else the job lists that's still in output
    for (const o of job.outputs || []) {
      const from = o.path || (roots && o.filename ? path.join(roots.output, o.subfolder || '', o.filename) : null)
      if (from && roots && insideDir(from, roots.output) && !moved.has(path.resolve(from).toLowerCase())) await take(from).catch(() => left++)
    }
    // the IV Latent Cache files this render wrote (a finish reads them back: restoreFor)
    const latents = []
    const when = ranBetween(h)
    if (roots && when) {
      for (const name of latentsBetween(roots.output, when.from - 1500, when.to + 5000)) {
        const from = path.join(roots.output, LATENT_DIR, name)
        const to = path.join(dest, 'latents', name)
        if (fs.existsSync(to)) fs.rmSync(from, { force: true })
        else await move(from, to)
        latents.push(name)
      }
    }
    // every path the job records now points at the moved file
    for (const o of job.outputs || []) {
      const from = o.path || (roots && o.filename ? path.join(roots.output, o.subfolder || '', o.filename) : null)
      const to = from && moved.get(path.resolve(from).toLowerCase())
      if (to) Object.assign(o, { path: to, url: localFileUrl(to), vaulted: true })
    }
    job.vault = { at: new Date().toISOString(), dir: dest, files: moved.size, latents, ...(left ? { left } : {}) }
    return job.vault
  }
  lock(file) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' })
      return true
    } catch {
      try {
        if (Date.now() - fs.statSync(file).mtimeMs > 60000) return fs.writeFileSync(file, String(process.pid)), true
      } catch {}
      return false
    }
  }

  // After the job is written: ComfyUI forgets the prompt (its queue panel would show the pictures and settings)
  async forget(job) {
    if (this.locked) fs.rmSync(this.locked, { force: true })
    this.locked = null
    if (!this.on() || !job?.promptId) return
    await this.comfy.deleteHistory([job.promptId]).catch(() => {})
  }

  // Before a finish is queued: its take's latents back in output\iv_latent_cache, so the finish doesn't sample again
  async restoreFor(source) {
    const names = source?.vault?.latents || []
    if (!this.on() || !names.length) return 0
    const roots = await this.roots()
    if (!roots) return 0
    const s = this.state()
    let n = 0
    for (const name of names) {
      const from = path.join(this.dir, source.id, 'latents', name)
      const to = path.join(roots.output, LATENT_DIR, name)
      if (!isFile(from)) continue
      if (!isFile(to)) {
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.copyFileSync(from, to)
      }
      if (!s.restored.includes(name)) s.restored.push(name)
      n++
    }
    this.saveState(s)
    return n
  }

  // Comfy.onUpload: a file put in ComfyUI's input for an Incognito job (name as ComfyUI took it, the subfolder asked
  // for, the file it came from). A file from the temp folder is kept in the vault, so it can be put back later.
  trackUpload(name, sub, source) {
    if (!this.on() || !name) return
    let from = source
    try {
      if (from && insideDir(from, os.tmpdir()) && !insideDir(from, this.dataDir)) {
        // same file name: putting it back must give ComfyUI the name the graphs use
        const keep = path.join(this.dataDir, 'vault', 'inputs', `${Date.now()}`, path.basename(from))
        fs.mkdirSync(path.dirname(keep), { recursive: true })
        fs.copyFileSync(from, keep)
        from = keep
      }
    } catch {}
    const s = this.state()
    s.uploads[name] = { sub, source: from, at: new Date().toISOString() }
    this.saveState(s)
  }

  // Comfy.beforeSend: any remembered upload this graph names that's gone from ComfyUI's input goes back first
  async restage(prompt) {
    if (!this.on()) return 0
    const s = this.state()
    const names = Object.keys(s.uploads)
    if (!names.length) return 0
    const text = JSON.stringify(prompt)
    const roots = await this.roots()
    let n = 0
    for (const name of names) {
      if (!text.includes(name)) continue
      const there = roots && isFile(path.join(roots.input, name))
      const { sub, source } = s.uploads[name]
      if (there || !source || !isFile(source)) continue
      this.restaging = true
      try {
        await this.comfy.upload(source, sub)
        n++
      } finally {
        this.restaging = false
      }
    }
    return n
  }

  // Once ComfyUI has nothing queued or running: the restored latents and the uploads go again. force: don't ask
  // ComfyUI (leaving Incognito, Shred).
  async cleanup({ force = false } = {}) {
    if (!force && !this.on()) return null
    const s = this.state()
    if (!s.restored.length && !Object.keys(s.uploads).length) return { latents: 0, uploads: 0 }
    if (!force) {
      try {
        const q = await this.comfy.queue()
        if (q.queue_running?.length || q.queue_pending?.length) return null
      } catch {
        return null
      }
    }
    const roots = await this.roots()
    if (!roots) return null
    let latents = 0
    let uploads = 0
    for (const name of s.restored) {
      const p = path.join(roots.output, LATENT_DIR, name)
      if (insideDir(p, roots.output) && isFile(p)) (fs.rmSync(p, { force: true }), latents++)
    }
    s.restored = []
    // only inside input\<Incognito folder>, never anything of the normal space
    const mine = path.join(roots.input, String(this.privateFolder() || 'IV Private'))
    for (const name of Object.keys(s.uploads)) {
      const p = path.join(roots.input, name)
      if (insideDir(p, mine) && !same(p, mine) && isFile(p)) (fs.rmSync(p, { force: true }), uploads++)
    }
    this.saveState(s)
    return { latents, uploads }
  }
  sweep() {
    return this.cleanup({ force: true })
  }
}
