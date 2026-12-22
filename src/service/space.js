// Space (Settings → Space): where the disk went, and clearing what is no longer needed, safely.
//
// It measures two places on this PC:
//   the data folder   each part of IV Studio's own folder (records, voices, trainings, the voice engine, Shinobi...),
//                     walked without following links: Incognito keeps junctions back to the shared tools
//                     (paths.js incognitoDir), and a link is counted as a link, never as what it points at.
//   the renders       the files IV Studio's job records name (in ComfyUI's output folder, or in the data folder for
//                     takes made online), by kind (previews, finals, enhanced copies, other) and by shot, plus the
//                     files left behind by deleted shots and sequences in IV Studio's own H3 folders.
//
// People share one ComfyUI output folder between tools, so only two kinds of file are ever listed or cleared: a file
// one of IV Studio's job records names, and a file in one of IV Studio's own H3 folders (RENDER_DIRS) whose name
// carries the id of a shot or sequence that no longer exists. Models, node packs, other tools' outputs, settings and
// sign-ins are never looked at. A cloud ComfyUI is never asked (asking wakes the GPU): the page covers this PC only.
//
// Three clean-ups, each listed in full before anything happens:
//   oldPreviews  previews of shots that already have a final, older than the days the person picks
//   orphans      files left behind by deleted shots and sequences
//   losingTakes  the takes of a hunt that weren't picked (a finish names the picked one)
// A picked take, a file anything still names (an edit's timeline, a film, a sequence, a cover...), a run that is
// rendering or waiting in the queue, and the shots of a sequence are never offered. Clearing moves files to the
// Recycle Bin (the trash function the app passes in, Electron's shell.trashItem), never deletes them outright, and
// moves each cleared file's entry in its job record from outputs to trashed, so the Library and the Shot page stop
// showing a file that's gone while the record still says it existed.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { findOutputRoot } from './incogvault.js'
import { isLocalUrl } from './comfylauncher.js'
import { movableEntries } from './datafolder.js'
import { cleanFolder } from './paths.js'

// IV Studio's own render folders inside ComfyUI's output (studio.js and h3refine.js name their files there). Each
// file's name carries its shot's or sequence's id (<name>_<id>_r<run>, <name>_<id>_v<n>), which is how a file left
// behind by a deleted one is known. H3/remake is left out: Remake's own records own those files.
export const RENDER_DIRS = ['H3/hunt', 'H3/final', 'H3/2mp', 'H3/continued', 'H3/enhanced', 'H3/refined', 'H3/sequences']
// Pictures, songs, effects and online takes saved through ComfyUI: measured as one total, never cleared here.
export const OTHER_DIRS = ['iv_studio', 'IV Studio']
export const DAY_CHOICES = [7, 14, 30, 90]
export const DEFAULT_DAYS = 14
export const LISTS = ['oldPreviews', 'orphans', 'losingTakes', 'project']
// a file left behind that changed in the last hour stays: a render may still be settling its record
const FRESH_MS = 60 * 60 * 1000
const DAY = 24 * 60 * 60 * 1000
const DONE = ['success', 'error', 'cancelled']
const FINAL_KINDS = ['final', 'master', 'before_dlss', 'continued_before_dlss']
// the id a render's file name carries: the last _<8 hex>_r<run> or _<8 hex>_v<n>
const NAME_ID = /_([0-9a-f]{8})_[rv]\d+/gi

// Where nothing names a render: logs, indexes, caches, tools and media. Everything else in the data folder that
// names a file (an edit, a film, a sequence, a music video, a project's cover, Create's memory...) keeps it.
// (The run queue's open items come in through busyJobs instead.)
const SKIP_DIRS = new Set(['jobs', 'queue', 'chats', 'activity', 'undo', 'cloud', 'voiceengine', 'loras', 'incognito', 'media', 'renders', 'seedance', 'magi2', 'happywan', 'cache', 'work', 'node_modules', '.git', 'venv', 'models', 'comfy-snapshots'])
const SKIP_FILES = new Set(['settings.json', 'library-index.json', 'usage.json', 'rank-weights.json', 'comfy-check.json', 'comfy-updates.json', 'smoke.json', 'data-folder.json'])
const USES_LIMIT = 25 * 1024 * 1024
const MEDIA = /\.(mp4|m4v|mov|mkv|webm|avi|png|jpe?g|webp|gif|wav|flac|mp3|m4a|ogg|opus)$/i

// The data folder's parts, in plain words (any other folder shows by its name).
const PART_LABELS = {
  projects: 'Shot records',
  jobs: 'Render records',
  sequences: 'Sequences',
  edits: 'Edits',
  productions: 'Films',
  voices: 'Voices and lines',
  voiceengine: 'Voice engine',
  trainings: 'Character trainings',
  characters: 'Characters',
  shinobi: 'Shinobi',
  cloud: 'Cloud',
  loras: 'LoRAs',
  media: 'Imported media',
  seedance: 'Seedance takes',
  magi2: 'MAGI-2 takes',
  happywan: 'HappyWan takes',
  renders: 'Incognito renders',
  music: 'Music',
  sounds: 'Sounds',
  images: 'Pictures',
  chats: 'Chats',
  activity: 'Activity',
  videos: 'Finished videos',
  incognito: 'Incognito'
}
const LOOSE = '(files)'

const WIN = process.platform === 'win32'
const norm = (p) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p))
// a file's key for the window: its path, hashed, so the window never names a file (clear() finds it again)
const keyOf = (p) => createHash('sha1').update(norm(p)).digest('hex').slice(0, 16)
const isAbs = (s) => typeof s === 'string' && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(s)
const safe = (read, fallback = null) => {
  try {
    return read()
  } catch {
    return fallback
  }
}
// child is inside parent (not parent itself), by path
export function insideDir(child, parent) {
  if (!child || !parent) return false
  const rel = path.relative(norm(parent), norm(child))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}
const lstat = async (p) => {
  try {
    return await fsp.lstat(p)
  } catch {
    return null
  }
}
const readJson = async (file) => {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch {
    return null
  }
}
const writeJson = (file, value) => {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2))
  fs.renameSync(`${file}.tmp`, file)
}
const listDir = async (dir) => {
  try {
    return await fsp.readdir(dir)
  } catch {
    return []
  }
}

export class Stopped extends Error {
  constructor() {
    super('Measuring stopped.')
    this.stopped = true
  }
}

// Is every step from `root` down to `p` a real folder (no link or junction on the way) and `p` itself a plain file?
// -> its lstat, or null. Checked again right before a file goes to the Recycle Bin.
export async function plainFileUnder(p, root) {
  if (!insideDir(p, root)) return null
  let dir = path.dirname(path.resolve(p))
  while (insideDir(dir, root)) {
    const st = await lstat(dir)
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return null
    dir = path.dirname(dir)
  }
  const rootSt = await lstat(root)
  if (!rootSt || !rootSt.isDirectory()) return null
  const st = await lstat(p)
  return st && st.isFile() && !st.isSymbolicLink() ? st : null
}

// Everything under `dir` without following links: { bytes, files, links }. onFile(abs, stat) sees each plain file.
// Checks `signal.stopped` as it goes and throws Stopped; tick(bytes, files) is called now and then for progress.
export async function measureTree(dir, { signal = null, tick = null, onFile = null, skip = null } = {}) {
  const out = { bytes: 0, files: 0, links: 0 }
  const top = await lstat(dir)
  if (!top) return out
  if (top.isSymbolicLink()) return { ...out, links: 1 }
  if (top.isFile()) {
    onFile?.(dir, top)
    return { bytes: top.size, files: 1, links: 0 }
  }
  const stack = [dir]
  while (stack.length) {
    if (signal?.stopped) throw new Stopped()
    const d = stack.pop()
    const names = await listDir(d)
    for (let i = 0; i < names.length; i += 64) {
      const batch = names.slice(i, i + 64).map((n) => path.join(d, n))
      const stats = await Promise.all(batch.map(lstat))
      batch.forEach((p, k) => {
        const st = stats[k]
        if (!st) return
        if (st.isSymbolicLink()) return out.links++
        if (st.isDirectory()) return skip?.(p) || stack.push(p)
        if (!st.isFile()) return
        out.bytes += st.size
        out.files++
        onFile?.(p, st)
      })
      tick?.(out.bytes, out.files)
    }
  }
  return out
}

// What the data folder still names: absolute paths, file names (also inside ivfile:// and ComfyUI /view addresses)
// and ids. records: [{ value, ids }] where ids says whether its ids count (a project's job list doesn't: a shot owns
// its runs; a sequence's or a film's job ids keep those runs).
export function usesOf(records) {
  const paths = new Set()
  const names = new Set()
  const ids = new Set()
  const addPath = (s) => {
    paths.add(norm(s))
    // a Windows path's name on any system (a record written on Windows, read on Linux or a Mac)
    names.add(path.basename(s.replace(/\\/g, '/')).toLowerCase())
  }
  const walk = (v, withIds, depth = 0) => {
    if (depth > 60 || v == null) return
    if (typeof v === 'string') {
      let s = v
      if (s.startsWith('ivfile://')) s = safe(() => new URL(s).searchParams.get('p'), '') || ''
      if (/^https?:\/\/[^?]+\/view\?/i.test(s)) {
        const f = safe(() => new URL(s).searchParams.get('filename'), '')
        if (f) names.add(path.basename(f).toLowerCase())
        return
      }
      if (isAbs(s)) return addPath(s)
      if (MEDIA.test(s) && s.length < 400) return void names.add(path.basename(s.replace(/\\/g, '/')).toLowerCase())
      if (withIds && /^[A-Za-z0-9_-]{6,64}$/.test(s)) ids.add(s)
      return
    }
    if (Array.isArray(v)) for (const x of v) walk(x, withIds, depth + 1)
    else if (typeof v === 'object') for (const x of Object.values(v)) walk(x, withIds, depth + 1)
  }
  for (const r of records || []) walk(r.value, r.ids !== false)
  return { paths, names, ids }
}

// The data folder's JSON records that can name a render (see SKIP_DIRS), read without following links.
async function recordsIn(dir, { signal } = {}) {
  const out = []
  const visit = async (d, rel) => {
    if (signal?.stopped) throw new Stopped()
    for (const name of await listDir(d)) {
      const p = path.join(d, name)
      const st = await lstat(p)
      if (!st || st.isSymbolicLink()) continue
      if (st.isDirectory()) {
        if (!SKIP_DIRS.has(name.toLowerCase())) await visit(p, rel ? `${rel}/${name}` : name)
        continue
      }
      if (!st.isFile() || !/\.json$/i.test(name) || st.size > USES_LIMIT) continue
      if (!rel && SKIP_FILES.has(name.toLowerCase())) continue
      const value = await readJson(p)
      if (value != null) out.push({ value, ids: rel.split('/')[0].toLowerCase() !== 'projects' })
    }
  }
  await visit(dir, '')
  return out
}

async function readAll(dir) {
  const out = []
  for (const f of await listDir(dir)) {
    if (!f.endsWith('.json')) continue
    const v = await readJson(path.join(dir, f))
    if (v && typeof v === 'object') out.push(v)
  }
  return out
}

// The id a render's file name carries (the last one), or null.
export function nameId(file) {
  const all = [...path.basename(String(file || '')).matchAll(NAME_ID)]
  return all.length ? all.at(-1)[1].toLowerCase() : null
}

export class Space {
  // studio: () => the Studio in use (its dataDir is what this run makes things in: <data> or <data>\incognito).
  // baseDir: the data folder settings live in. settings: () => the settings. incognito: this run is in Incognito.
  // trash: (path) => Promise, the Recycle Bin (shell.trashItem); the app's tests pass a stand-in folder.
  // busyJobs: () => job ids an open queue item still needs. findRoot: ComfyUI's output folder (tests can pass one).
  constructor({ studio, baseDir = null, settings = () => ({}), incognito = false, trash = null, busyJobs = () => [], findRoot = null, now = () => Date.now() }) {
    Object.assign(this, { studioOf: typeof studio === 'function' ? studio : () => studio, baseDir, settings, incognito, trash, busyJobs, findRoot, now })
    this.measuring = null
    this.signal = null
    this.clearing = false
    this.last = null
  }
  get studio() {
    return this.studioOf()
  }

  // Where ComfyUI renders: 'local' (this PC), 'cloud' (RunPod, Modal, Comfy Cloud: never asked) or 'other' (an
  // address on another computer: only files this PC can reach count). note: what the page says about it.
  place() {
    const s = this.settings() || {}
    const comfy = this.studio?.comfy
    if (s.target === 'cloud' || comfy?.remote) return { place: 'cloud', note: 'This page covers this PC only. Renders on your cloud ComfyUI aren’t counted or cleared here.' }
    if (comfy?.url && !isLocalUrl(comfy.url)) return { place: 'other', note: 'ComfyUI runs on another computer, so only the renders this PC can reach are counted. This page covers this PC only.' }
    return { place: 'local', note: null }
  }

  async outputRoot(place, hints) {
    if (this.findRoot) return (await this.findRoot({ place, hints })) || null
    const s = this.settings() || {}
    // only this PC's ComfyUI is asked where it saves; a cloud or another computer's answer names their own folders
    const comfy = place === 'local' && this.studio?.comfy ? this.studio.comfy : { req: () => Promise.reject(new Error('not asked')) }
    return (await findOutputRoot({ comfy, hints, cached: s.comfyOutputDir || '', folder: s.comfyFolder || '' }).catch(() => null)) || null
  }

  // Everything the page and the clean-ups need, read fresh: the job records and the files they name, what else the
  // data folder still names, ComfyUI's output folder and the files left behind in IV Studio's H3 folders.
  async index({ signal = null, tick = null } = {}) {
    const st = this.studio
    const s = this.settings() || {}
    const content = st.dataDir
    const base = this.baseDir || content
    const other = this.incognito ? base : path.join(base, 'incognito')
    const { place, note } = this.place()
    const jobs = await readAll(path.join(content, 'jobs'))
    const projects = new Map((await readAll(path.join(content, 'projects'))).map((p) => [p.id, p]))
    const sequences = await readAll(path.join(content, 'sequences'))
    const otherJobs = norm(other) !== norm(content) ? await readAll(path.join(other, 'jobs')) : []
    const live = new Set([...projects.keys(), ...sequences.map((x) => x.id)].map((x) => String(x).toLowerCase()))
    if (norm(other) !== norm(content)) {
      for (const f of await listDir(path.join(other, 'projects'))) live.add(f.replace(/\.json$/i, '').toLowerCase())
      for (const f of await listDir(path.join(other, 'sequences'))) live.add(f.replace(/\.json$/i, '').toLowerCase())
    }
    const uses = usesOf(await recordsIn(content, { signal }))

    const hints = []
    for (const j of jobs) for (const o of j.outputs || []) if (o?.path && o.filename && isAbs(o.path)) hints.push({ fullpath: o.path, subfolder: o.subfolder || '', filename: o.filename })
    const root = await this.outputRoot(place, hints.slice(-20).reverse())
    const folder = cleanFolder(this.incognito ? s.privateFolder || 'IV Private' : s.outputFolder)
    const otherFolder = cleanFolder(this.incognito ? s.outputFolder : s.privateFolder || 'IV Private')
    const modeRoot = root ? (folder ? path.join(root, ...folder.split('/')) : root) : null
    const otherRoot = root && otherFolder ? path.join(root, ...otherFolder.split('/')) : null
    // a file may sit in ComfyUI's output folder (never in the other mode's folder) or in this run's data folder
    const homeOf = (p) => (root && insideDir(p, root) && !(otherRoot && (insideDir(p, otherRoot) || norm(p) === norm(otherRoot))) ? root : insideDir(p, content) && !(norm(other) !== norm(content) && insideDir(p, other)) ? content : null)

    const pathOf = (j, o) => {
      if (o?.path && isAbs(o.path)) return o.path
      if (j.where === 'cloud' || !root || !o?.filename) return null
      return path.join(root, ...String(o.subfolder || '').split(/[\\/]+/).filter(Boolean), o.filename)
    }
    const files = new Map() // norm path -> { path, home, size, mtimeMs, refs: [{ job, output, index }] }
    let looked = 0
    for (const j of jobs) {
      for (const [index, o] of (j.outputs || []).entries()) {
        if (signal?.stopped) throw new Stopped()
        const p = pathOf(j, o)
        if (!p) continue
        const k = norm(p)
        let f = files.get(k)
        if (!f) {
          const home = homeOf(p)
          const stat = home ? await plainFileUnder(p, home) : null
          if (!stat) continue
          f = { path: path.resolve(p), home, size: stat.size, mtimeMs: stat.mtimeMs, refs: [] }
          files.set(k, f)
          if (++looked % 200 === 0) tick?.()
        }
        f.refs.push({ job: j, output: o, index })
      }
    }
    // every path any job record names, this mode's or the other's: never left behind
    const named = new Set(files.keys())
    for (const j of [...jobs, ...otherJobs]) for (const o of j.outputs || []) if (o?.path && isAbs(o.path)) named.add(norm(o.path))

    // files left behind by deleted shots and sequences, in IV Studio's own folders only
    const orphans = []
    const others = { bytes: 0, files: 0 }
    if (modeRoot) {
      const now = this.now()
      for (const rel of RENDER_DIRS) {
        const dir = path.join(modeRoot, ...rel.split('/'))
        if (!(await plainDirUnder(dir, root))) continue
        await measureTree(dir, {
          signal,
          tick,
          onFile: (p, stat) => {
            const k = norm(p)
            if (named.has(k) || uses.paths.has(k) || uses.names.has(path.basename(p).toLowerCase())) return
            if (otherRoot && insideDir(p, otherRoot)) return
            const id = nameId(p)
            if (!id || live.has(id)) return
            orphans.push({ path: path.resolve(p), size: stat.size, mtimeMs: stat.mtimeMs, fresh: now - stat.mtimeMs < FRESH_MS, folder: rel })
          }
        })
      }
      for (const rel of OTHER_DIRS) {
        const dir = path.join(modeRoot, rel)
        if (!(await plainDirUnder(dir, root))) continue
        await measureTree(dir, {
          signal,
          tick,
          onFile: (p, stat) => {
            if (files.has(norm(p)) || (otherRoot && insideDir(p, otherRoot))) return
            others.bytes += stat.size
            others.files++
          }
        })
      }
    }
    return { place, note, content, root, modeRoot, jobs, projects, sequences, uses, files, orphans, others, pathOf }
  }

  // Each job-named file's kind, shot and whether a clean-up may offer it.
  classify(ix, { days = DEFAULT_DAYS } = {}) {
    const kids = new Map() // previews job id -> its finish jobs
    for (const j of ix.jobs) if (j.kind === 'finish' && j.parent) (kids.get(j.parent) || kids.set(j.parent, []).get(j.parent)).push(j)
    const busy = new Set((safe(() => this.busyJobs(), []) || []).map(String))
    // a shot with anything rendering, or waiting in the queue, is left alone whole
    const busyShots = new Set()
    for (const j of ix.jobs) if (j.projectId && (!DONE.includes(j.status) || busy.has(j.id))) busyShots.add(j.projectId)
    for (const id of busy) if (ix.projects.has(id)) busyShots.add(id)
    // a shot that has a final on this PC: a finish (or enhance) of it whose final is a file here
    const finished = new Set()
    for (const f of ix.files.values()) for (const r of f.refs) if (r.job.projectId && r.job.status === 'success' && ['finish', 'enhance'].includes(r.job.kind) && FINAL_KINDS.includes(r.output.kind)) finished.add(r.job.projectId)
    const cutoff = this.now() - Math.max(0, Number(days) || 0) * DAY

    const kindOf = (f) => {
      const ks = f.refs.map((r) => (r.job.kind === 'enhance' ? 'enhanced' : FINAL_KINDS.includes(r.output.kind) ? 'final' : r.output.kind === 'preview' ? 'preview' : 'other'))
      return ['enhanced', 'final', 'preview', 'other'].find((k) => ks.includes(k))
    }
    // why a preview can't go, or null. picked: a finish of its run names its take.
    const keep = (f) => {
      if (ix.uses.paths.has(norm(f.path)) || ix.uses.names.has(path.basename(f.path).toLowerCase())) return 'in use'
      for (const r of f.refs) {
        const j = r.job
        if (j.kind !== 'previews' || r.output.kind !== 'preview') return 'not a preview'
        if (j.status !== 'success') return 'not finished'
        if (busy.has(j.id) || busyShots.has(j.projectId)) return 'busy'
        if (ix.uses.ids.has(j.id)) return 'in use'
        const p = ix.projects.get(j.projectId)
        if (!p) return 'no shot'
        if (p.sequenceId || p.trainingId) return 'part of a sequence or training'
        const picks = (kids.get(j.id) || []).map((x) => Number(x.plan?.finish?.candidate)).filter(Boolean)
        if (picks.includes(Number(r.output.candidate))) return 'picked'
      }
      return null
    }
    const out = []
    for (const f of ix.files.values()) {
      const kind = kindOf(f)
      const first = f.refs[0].job
      const why = kind === 'preview' ? keep(f) : 'kept'
      const runs = [...new Set(f.refs.map((r) => r.job.id))]
      const losing = !why && runs.every((id) => (kids.get(id) || []).length > 0)
      const at = Math.min(...f.refs.map((r) => Date.parse(r.job.finishedAt || r.job.createdAt) || f.mtimeMs))
      const old = !why && finished.has(first.projectId) && at <= cutoff
      out.push({ ...f, kind, projectId: first.projectId || null, jobIds: runs, keep: why, losing, old, at, candidate: f.refs[0].output.candidate || null })
    }
    return out
  }

  // The page: the data folder's parts, the renders by kind and by shot, and what each clean-up would free.
  async measure({ onProgress = null, days = DEFAULT_DAYS } = {}) {
    if (this.measuring) return this.measuring
    const signal = (this.signal = { stopped: false })
    let last = 0
    let seen = { bytes: 0, files: 0 }
    const progress = (phase, extra = {}) => {
      const t = Date.now()
      if (t - last < 150) return
      last = t
      onProgress?.({ phase, ...seen, ...extra })
    }
    this.measuring = (async () => {
      const st = this.studio
      const content = st.dataDir
      onProgress?.({ phase: 'renders', bytes: 0, files: 0 })
      const ix = await this.index({ signal, tick: () => progress('renders') })
      const rows = this.classify(ix, { days })

      // the data folder, part by part
      const entries = movableEntries(content).filter((n) => this.incognito || n.toLowerCase() !== 'incognito')
      const parts = new Map()
      let done = { bytes: 0, files: 0 }
      for (const name of entries) {
        const p = path.join(content, name)
        const s0 = await lstat(p)
        if (!s0) continue
        const id = s0.isDirectory() || s0.isSymbolicLink() ? name : LOOSE
        const m = await measureTree(p, {
          signal,
          tick: (bytes, files) => {
            seen = { bytes: done.bytes + bytes, files: done.files + files }
            progress('data')
          }
        })
        done = { bytes: done.bytes + m.bytes, files: done.files + m.files }
        const part = parts.get(id) || { id, label: PART_LABELS[id.toLowerCase()] || (id === LOOSE ? 'Settings and small files' : name), bytes: 0, files: 0, links: 0 }
        part.bytes += m.bytes
        part.files += m.files
        part.links += m.links
        if (s0.isSymbolicLink()) part.linked = true
        parts.set(id, part)
      }
      const dataParts = [...parts.values()].sort((a, b) => b.bytes - a.bytes)

      const kinds = Object.fromEntries(['preview', 'final', 'enhanced', 'other'].map((k) => [k, { count: 0, bytes: 0 }]))
      const shots = new Map()
      for (const r of rows) {
        kinds[r.kind].count++
        kinds[r.kind].bytes += r.size
        const id = r.projectId || '_none'
        const p = ix.projects.get(r.projectId)
        const seq = p?.sequenceId ? ix.sequences.find((x) => x.id === p.sequenceId) : null
        const row = shots.get(id) || { id: r.projectId, name: seq?.name || p?.name?.replace(/ \(sequence\)$/, '') || (r.projectId ? 'A shot' : 'Not in a shot'), kind: p?.sequenceId ? 'sequence' : p?.trainingId ? 'training' : p?.tool ? 'workflow' : r.projectId ? 'shot' : 'none', count: 0, bytes: 0, clearable: { count: 0, bytes: 0 } }
        row.count++
        row.bytes += r.size
        if (r.old || r.losing) {
          row.clearable.count++
          row.clearable.bytes += r.size
        }
        shots.set(id, row)
      }
      const sum = (list) => ({ count: list.length, bytes: list.reduce((n, x) => n + x.size, 0) })
      const orphans = ix.orphans.filter((o) => !o.fresh)
      const part = (id) => dataParts.find((x) => x.id.toLowerCase() === id) || { id, label: PART_LABELS[id], bytes: 0, files: 0, links: 0 }
      const report = {
        at: new Date(this.now()).toISOString(),
        place: ix.place,
        note: ix.note,
        incognito: !!this.incognito,
        days: Number(days) || DEFAULT_DAYS,
        data: { dir: content, bytes: done.bytes, files: done.files, parts: dataParts },
        trainings: part('trainings'),
        voiceEngine: part('voiceengine'),
        output: { root: ix.root, folder: ix.modeRoot, found: !!ix.root },
        renders: { kinds, orphans: sum(orphans), others: { count: ix.others.files, bytes: ix.others.bytes }, total: sum(rows), shots: [...shots.values()].sort((a, b) => b.bytes - a.bytes) },
        cleanups: { oldPreviews: sum(rows.filter((r) => r.old)), orphans: sum(orphans), losingTakes: sum(rows.filter((r) => r.losing)) }
      }
      this.last = report
      return report
    })()
    try {
      return await this.measuring
    } finally {
      this.measuring = null
      this.signal = null
    }
  }

  // Stops a measure that's going (it ends with Stopped).
  stop() {
    if (this.signal) this.signal.stopped = true
  }

  // Exactly what one clean-up would move to the Recycle Bin: { list, items: [{ key, name, where, shot, size, age, why }],
  // count, bytes }. list: oldPreviews, orphans, losingTakes, or project (one shot's old previews and losing takes).
  async plan(list, { days = DEFAULT_DAYS, projectId = null } = {}) {
    const { items } = await this.candidates(list, { days, projectId })
    const pub = items.map(({ key, name, where, shot, size, age, why }) => ({ key, name, where, shot, size, age, why }))
    return { list, days: Number(days) || DEFAULT_DAYS, projectId, items: pub, count: pub.length, bytes: pub.reduce((n, x) => n + x.size, 0) }
  }

  async candidates(list, { days = DEFAULT_DAYS, projectId = null } = {}) {
    if (!LISTS.includes(list)) throw new Error('Not a clean-up this page has.')
    if (list === 'project' && !projectId) throw new Error('Which shot?')
    const ix = await this.index()
    const now = this.now()
    const where = (p) => {
      const home = ix.root && insideDir(p, ix.root) ? ix.root : ix.content
      const rel = path.relative(home, p).split(path.sep).join('/')
      return `${home === ix.root ? 'ComfyUI output' : 'Data folder'}/${rel}`
    }
    const age = (t) => Math.max(0, Math.floor((now - t) / DAY))
    const items = []
    if (list === 'orphans') {
      for (const o of ix.orphans) if (!o.fresh) items.push({ key: `o:${keyOf(o.path)}`, path: o.path, home: ix.root, name: path.basename(o.path), where: where(o.path), shot: 'A deleted shot or sequence', size: o.size, age: age(o.mtimeMs), why: 'Left behind', refs: [] })
    } else {
      for (const r of this.classify(ix, { days })) {
        if (r.kind !== 'preview' || r.keep) continue
        if (projectId && r.projectId !== projectId) continue
        const take = list === 'losingTakes' ? r.losing : list === 'oldPreviews' ? r.old : r.losing || r.old
        if (!take) continue
        const p = ix.projects.get(r.projectId)
        items.push({ key: `j:${r.jobIds[0]}:${keyOf(r.path)}`, path: r.path, home: r.home, name: path.basename(r.path), where: where(r.path), shot: p?.name || 'A shot', size: r.size, age: age(r.at), why: r.losing ? `Take ${r.candidate || '?'}, not picked` : `Preview older than ${Number(days) || DEFAULT_DAYS} days`, refs: r.refs })
      }
    }
    items.sort((a, b) => b.size - a.size)
    return { ix, items }
  }

  // Moves what plan() listed to the Recycle Bin. keys: the plan's keys the person saw; only those of them that are
  // still on the fresh list go (anything that changed since, picked or put on a timeline, stays). Each file is checked
  // again right before it goes. Returns { moved, bytes, failed: [{ name, error }], skipped }.
  async clear(list, { days = DEFAULT_DAYS, projectId = null, keys = [] } = {}) {
    if (typeof this.trash !== 'function') throw new Error('Clearing isn’t available here.')
    if (this.clearing) throw new Error('A clean-up is still going. Wait for it to finish.')
    this.clearing = true
    try {
      const want = new Set((Array.isArray(keys) ? keys : []).map(String))
      const { ix, items } = await this.candidates(list, { days, projectId })
      const go = items.filter((i) => want.has(i.key))
      const out = { moved: 0, bytes: 0, failed: [], skipped: want.size - go.length }
      const gone = new Map() // job id -> norm paths that went
      for (const it of go) {
        const stat = await plainFileUnder(it.path, it.home)
        if (!stat) {
          out.failed.push({ name: it.name, error: 'It changed or is gone, so it was left alone.' })
          continue
        }
        try {
          await this.trash(it.path)
        } catch (err) {
          out.failed.push({ name: it.name, error: err?.message || String(err) })
          continue
        }
        out.moved++
        out.bytes += stat.size
        for (const r of it.refs) (gone.get(r.job.id) || gone.set(r.job.id, new Set()).get(r.job.id)).add(norm(it.path))
      }
      // each record keeps what went, under trashed, so the Library stops showing a file that's gone
      const st = this.studio
      const at = new Date(this.now()).toISOString()
      for (const [id, paths] of gone) {
        const file = st.jobFile ? st.jobFile(id) : path.join(st.dataDir, 'jobs', `${id}.json`)
        const job = safe(() => JSON.parse(fs.readFileSync(file, 'utf8')))
        if (!job) continue
        const isGone = (o) => {
          const p = ix.pathOf(job, o)
          return !!p && paths.has(norm(p))
        }
        const went = (job.outputs || []).filter(isGone)
        if (!went.length) continue
        job.outputs = (job.outputs || []).filter((o) => !isGone(o))
        job.trashed = [...(job.trashed || []), ...went.map((o) => ({ ...o, trashedAt: at }))]
        writeJson(file, job)
      }
      return out
    } finally {
      this.clearing = false
    }
  }
}

// A folder with no link or junction from `root` down to it (and itself a real folder).
async function plainDirUnder(dir, root) {
  if (!insideDir(dir, root)) return false
  let d = path.resolve(dir)
  while (insideDir(d, root)) {
    const st = await lstat(d)
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return false
    d = path.dirname(d)
  }
  return true
}
