// Take a project with you (the improvements plan, idea 03, Version 1): a film saved as one .ivproject file, and
// opened again in another data folder or on another PC. Films (Projects: short films and commercials) come first:
// they are what people move and back up; music videos, sequences and other workflows can follow.
//
// The file is a zip (interchange.js writeZip) holding:
//   manifest.json  what wrote it (format version and IV Studio version), what is inside, the LoRAs and models it
//                  needs by name (they are never packed), and the plain list of files with their sizes
//   project.json   the film's record, each shot's renders record (Studio project) and its jobs, the edit, the
//                  characters it uses (their words and pictures, never their LoRA files) and, if ticked, voices
//   files/...      the pictures, videos and sounds those records point at: the chosen finals, the edit's media,
//                  sketches, faces and place pictures, music. Previews only if ticked; voices and spoken lines
//                  only if ticked, as a voice is someone's own.
// Paths in the records are made relative when saving ("ivproject:files/0007-face.png") and pointed at the new
// copies when opening. Settings, keys and sign-ins are never read; anything that looks like a key, and any folder
// path that wasn't packed, is taken out, so no path with the person's name leaves in the file.
//
// Opening treats the file as untrusted: a strict zip reader (no zip64, no encryption, no names outside files/, no
// "..", no absolute paths or drive letters, sizes capped, each entry's CRC checked), JSON of the expected shape only,
// and every path in the records either one of the file's own copies or removed. Opening never overwrites anything:
// the film, its shots, jobs, edit, characters and voices all get new ids (a name already in use gets "(copy)"), new
// files go in new folders only, and if anything fails part way, what was written is taken out again.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { randomUUID } from 'node:crypto'
import { writeZip } from './interchange.js'
import { freeBytes, gb, inside } from './datafolder.js'

export const EXT = 'ivproject'
export const FORMAT = 'iv-studio-project'
export const FORMAT_VERSION = 1
const MB = 1024 * 1024
// The zip writer has no zip64, so a file stays under 4 GB. The rest keep a crafted file from filling the disk or
// the memory: JSON is read into memory, media is streamed.
export const LIMITS = { file: 0xffffffff, entries: 20000, entryBytes: 0xffffffff - 64 * MB, totalBytes: 0xffffffff, manifestBytes: 1 * MB, projectBytes: 64 * MB, inflateBytes: 256 * MB, depth: 64, nodes: 2000000 }

const KINDS = { picture: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'], video: ['mp4', 'mov', 'webm', 'mkv', 'm4v'], sound: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'aac', 'opus'] }
const ALL_EXTS = Object.values(KINDS).flat()
export const kindOf = (f) => {
  const e = path.extname(String(f || '')).slice(1).toLowerCase()
  return Object.keys(KINDS).find((k) => KINDS[k].includes(e)) || null
}
// a packed file's place in the zip; the 4-digit number keeps names unique, the rest is only for people to read
const FILE_NAME = new RegExp(`^files/\\d{4,6}-[A-Za-z0-9._ -]{0,80}\\.(?:${ALL_EXTS.join('|')})$`, 'i')
const REF = 'ivproject:'
const REF_URL = 'ivproject-url:'
const DONE = ['success', 'error', 'cancelled']
const ID = /^[A-Za-z0-9_-]{1,64}$/
const now = () => new Date().toISOString()
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const WIN = process.platform === 'win32'
const norm = (p) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p))
// a file in IV Studio's own data folder, as the window plays it (main's ivfile:// protocol; studio.js localFileUrl)
const localFileUrl = (p) => `ivfile://local/?p=${encodeURIComponent(p)}`

// Keys and values that look like sign-ins. Records shouldn't hold any (settings do, and settings never go in), so
// this is a second line: settings-style names (falKey, cloudToken) and the usual key shapes.
const SECRET_KEY = /^(?:token|secret|password|passwd|cookie|cookies|authorization|credentials?|apikey|api_key|access_token|refresh_token)$|[a-z](?:Key|Token|Secret|Password)$/
const SECRET_VALUE = /^(?:(?:sk|rk|pk)[-_][A-Za-z0-9_-]{20,}|(?:hf|ghp|gho|ghs|xox[abps]|fal|key)[-_][A-Za-z0-9_-]{16,}|Bearer\s+\S{16,})$/
// Keys whose sounds are someone's voice: a voice's reference clip, a role's voice sample, a shot's spoken line.
const VOICE_KEYS = new Set(['voice', 'voiceLine', 'sample', 'voiceSample', 'recorded', 'reference'])
// Folder paths inside longer text (a note, an error), cut down to the file's own name.
const WIN_DIRS = /(?<![A-Za-z0-9])[A-Za-z]:[\\/](?:[^\\/\r\n"'<>|*?:]*[\\/])*/g
const UNC_DIRS = /\\\\[^\\/\r\n"'<>|*?:]+[\\/](?:[^\\/\r\n"'<>|*?:]*[\\/])*/g
const NIX_ROOTS = 'Users|home|root|mnt|Volumes|media|private|tmp|var|opt|srv|run'
const NIX_DIRS = new RegExp(`(?<![\\w.:])/(?:${NIX_ROOTS})/(?:[^/\\r\\n"'<>|*?]*/)*`, 'g')
const NIX_ROOT = new RegExp(`^/(?:${NIX_ROOTS})/`)
// A whole string that is a path. Unix-style only when it starts at a usual root or (saving) is a file here, so a line
// like "/imagine a dog" stays words.
const isPath = (s, { exists = false } = {}) =>
  s.length < 4096 && !/[\r\n\0]/.test(s) && (/^[A-Za-z]:[\\/]/.test(s) || /^\\\\[^\\]/.test(s) || (/^\/[^/\s]/.test(s) && (NIX_ROOT.test(s) || (exists ? fs.existsSync(s) : !/\s/.test(s)))))

// Every form a folder's path can take in a record's text: as written, JSON-escaped, with forward slashes, URL-encoded.
function pathForms(dir) {
  if (!dir) return []
  const forms = new Set([dir, JSON.stringify(dir).slice(1, -1), dir.replace(/\\/g, '/'), encodeURIComponent(dir)])
  return [...forms].filter((f) => f.length > 3)
}
const hasForm = (text, forms) => {
  const t = WIN ? text.toLowerCase() : text
  return forms.some((f) => t.includes(WIN ? f.toLowerCase() : f))
}

// Copies a record, taking out sign-in-looking keys, with each string given to visit(string, keys). An array keeps
// only the path strings that are still there (a picture left out drops out of its list).
function walk(v, visit, keys = []) {
  if (typeof v === 'string') return visit(v, keys)
  if (Array.isArray(v)) {
    const out = []
    v.forEach((x, i) => {
      const y = walk(x, visit, [...keys, i])
      if (!(typeof x === 'string' && y === null)) out.push(y)
    })
    return out
  }
  if (isObj(v)) {
    const out = {}
    for (const [k, x] of Object.entries(v)) if (!SECRET_KEY.test(k)) out[k] = walk(x, visit, [...keys, k])
    return out
  }
  return v
}

// ---------- saving ----------

// What a film's project file would hold, without writing anything: the records ready to go, the files to copy in,
// the LoRAs and models it needs and notes on anything left out. deps: { dataDir, films (Productions), edits }.
// previews: also the takes of each shot's newest hunt. voices: also its voices and spoken lines.
export function planPack(filmId, { dataDir, films, edits }, { previews = false, voices = false } = {}) {
  const studio = films.studio()
  const film = films.get(filmId)
  const home = os.homedir()
  const voicesDir = path.join(dataDir, 'voices')
  const files = []
  const byPath = new Map()
  const notes = []
  const add = (abs, what, kind) => {
    const key = norm(abs)
    if (byPath.has(key)) return byPath.get(key)
    let st = null
    try {
      st = fs.statSync(abs)
    } catch {}
    if (!st?.isFile()) {
      byPath.set(key, null)
      notes.push(`${what} (${path.basename(abs)}) isn’t on this PC any more, so it was left out.`)
      return null
    }
    if (st.size > LIMITS.entryBytes) {
      byPath.set(key, null)
      notes.push(`${what} (${path.basename(abs)}) is too big for a project file, so it was left out.`)
      return null
    }
    const ext = path.extname(abs).toLowerCase()
    const base = path.basename(abs, path.extname(abs)).replace(/[^A-Za-z0-9._ -]+/g, '_').slice(0, 60).replace(/^[. ]+|[. ]+$/g, '')
    const name = `files/${String(files.length + 1).padStart(4, '0')}-${base}${ext}`
    files.push({ name, src: abs, bytes: st.size, kind, what })
    byPath.set(key, REF + name)
    return REF + name
  }
  const reuse = (abs) => byPath.get(norm(abs)) || null
  const labelFor = (k, kind) =>
    k.includes('files') ? 'Added to the project' : k.includes('sketch') || k.includes('sketchSet') ? 'Storyboard sketch' : k.includes('locations') ? 'Picture of a place' : k.includes('props') ? 'Picture of a prop' : k.includes('cast') ? 'Face of someone in the cast' : k.includes('music') ? 'Music' : k.includes('cover') ? 'Cover' : `A ${kind}`
  // mode: film | edit | job | character | voice. label: what a packed file is, for the list.
  const visitor = (mode, label = null) => (s, keys) => {
    if (s.startsWith(REF) || s.startsWith(REF_URL)) return s
    if (SECRET_VALUE.test(s)) return ''
    let p = null
    let url = false
    if (s.startsWith('ivfile://')) {
      try {
        p = new URL(s).searchParams.get('p')
        url = true
      } catch {
        return null
      }
    } else if (isPath(s, { exists: true })) p = s
    if (p == null) return stripDirs(s)
    const ref = decide(p, keys.filter((x) => typeof x === 'string'), mode, label)
    return ref ? (url ? REF_URL + ref.slice(REF.length) : ref) : null
  }
  const decide = (p, k, mode, label) => {
    const kind = kindOf(p)
    if (!kind) return null
    const last = k[k.length - 1]
    if (mode === 'voice') return last === 'reference' && kind === 'sound' ? add(p, label, kind) : null
    if (mode === 'character') return kind === 'picture' && (last === 'picture' || (k.includes('pictures') && last === 'file')) ? add(p, label, kind) : null
    // a voice, a spoken line or any sound kept with the voices is someone's voice: only when ticked
    if (kind === 'sound' && (mode === 'job' || k.some((x) => VOICE_KEYS.has(x)) || inside(p, voicesDir))) return voices ? add(p, 'A voice or spoken line', kind) : null
    // what a render was made from: its pictures come along; a video only if it's in the file anyway (a final)
    if (mode === 'job') return kind === 'picture' ? add(p, 'A picture a render used', kind) : reuse(p)
    return add(p, mode === 'edit' ? 'Used in the edit' : labelFor(k, kind), kind)
  }
  const dataForms = pathForms(dataDir)
  const homeForms = pathForms(home)
  const stripDirs = (s) => {
    let out = s.replace(WIN_DIRS, '').replace(UNC_DIRS, '').replace(NIX_DIRS, '')
    for (const f of [...dataForms, ...homeForms]) out = out.split(f).join('')
    return out
  }

  // ---- the film, without what only means something on this PC while it runs ----
  const f = structuredClone(film)
  if (f.director) f.director = { ...f.director, on: false, stage: 'stopped', waiting: null }
  delete f.editor // the agentic editor's rounds: their own edits and exports, made again on the other side
  if (f.breakdown?.state === 'running') f.breakdown = { ...f.breakdown, state: 'error', error: 'It was still planning when this project was saved.' }
  for (const sc of f.scenes || [])
    for (const sh of sc.shots || []) {
      delete sh.queued
      delete sh.sketching
      if (!voices) sh.voiceLine = null
    }
  if (!voices) f.cast = (f.cast || []).map(({ voice: _v, ...c }) => c)
  const filmOut = walk(f, visitor('film'))

  // ---- each shot's renders: every job's record, but only the chosen final's files (and the newest takes if ticked) ----
  const shots = []
  const jobsToWalk = []
  let n = 0
  let renders = 0
  let previewFiles = 0
  for (const sc of film.scenes || [])
    for (const sh of sc.shots || []) {
      n++
      if (!sh.projectId) continue
      let project
      try {
        project = studio.getProject(sh.projectId)
      } catch {
        continue
      }
      const st = films.shotState(sh)
      const keep = new Set([st.final?.path, st.final?.from?.path].filter(Boolean).map(norm))
      const jobs = []
      for (const jid of project.jobs || []) {
        let job
        try {
          job = structuredClone(studio.getJob(jid, { refresh: false }))
        } catch {
          continue
        }
        const outs = []
        for (const o of job.outputs || []) {
          const isPreview = o.kind === 'preview'
          const wanted = o.path && (keep.has(norm(o.path)) || (previews && isPreview && job.id === st.previewsJob))
          const kind = wanted && kindOf(o.path)
          if (!kind) continue
          const ref = add(o.path, isPreview ? `Take ${o.candidate || ''} of shot ${n}`.replace('  ', ' ') : `Final of shot ${n}`, kind)
          if (!ref) continue
          isPreview ? previewFiles++ : renders++
          outs.push({ ...o, path: ref, url: REF_URL + ref.slice(REF.length), filename: path.basename(o.path) })
        }
        if (job.kind === 'finish' && job.id === st.finishJob && st.final && !outs.length) notes.push(`The final of shot ${n} isn’t on this PC (it may be on a cloud ComfyUI), so it was left out.`)
        job.outputs = outs
        // a render still going can't go on elsewhere: it arrives stopped
        if (!DONE.includes(job.status)) Object.assign(job, { status: 'cancelled', error: 'It was still running when this project was saved, so it came without its videos.' })
        delete job.server // the ComfyUI address it ran on
        delete job.previewPlan
        jobs.push(job)
      }
      const proj = walk({ ...project, jobs: jobs.map((j) => j.id) }, visitor('film'))
      const entry = { project: proj, jobs }
      jobsToWalk.push(entry)
      shots.push(entry)
    }

  // ---- the edit: the clips' media only, without its exports (they can be made again) ----
  let edit = null
  if (film.editId) {
    try {
      const e = structuredClone(edits.get(film.editId))
      const used = new Set((e.clips || []).map((c) => c.media).filter(Boolean))
      e.media = Object.fromEntries(Object.entries(e.media || {}).filter(([k]) => used.has(k)))
      e.exports = []
      edit = walk(e, visitor('edit'))
    } catch {
      notes.push('Its edit couldn’t be read, so it was left out.')
    }
  }

  // ---- the characters it uses: words and pictures, never LoRA files ----
  const charIds = new Set()
  for (const c of film.cast || []) if (c?.characterId) charIds.add(c.characterId)
  for (const sc of film.scenes || []) for (const sh of sc.shots || []) if (sh.character && sh.character !== 'none') charIds.add(sh.character)
  for (const e of shots) for (const j of e.jobs) if (typeof j.plan?.request?.character === 'string' && j.plan.request.character !== 'none') charIds.add(j.plan.request.character)
  const all = studio.characters()
  const characters = []
  for (const id of charIds) {
    const c = all.find((x) => x.id === id)
    if (!c) continue
    const out = structuredClone(c)
    // a ready-made character's face lives with IV Studio, not in their record: it goes as their own picture
    if (!out.pictures?.length) {
      const face = studio.facePicture?.(c, studio.resourcesDir)
      if (face) Object.assign(out, { pictures: [{ id: 'face', file: face, role: 'face' }], picture: face })
    }
    if (!voices) delete out.voiceId
    characters.push(walk(out, visitor('character', `Picture of ${c.name}`)))
  }

  // ---- voices, only when ticked: the voice's words and its reference clip ----
  const voiceList = []
  if (voices) {
    const ids = new Set([...characters.map((c) => c.voiceId), ...(film.cast || []).map((c) => c?.voice?.voiceId)].filter((x) => typeof x === 'string' && ID.test(x)))
    for (const id of ids) {
      const v = (() => {
        try {
          return JSON.parse(fs.readFileSync(path.join(voicesDir, id, 'voice.json'), 'utf8'))
        } catch {
          return null
        }
      })()
      if (!v) continue
      delete v.source // where the recording came from on this PC
      voiceList.push(walk(v, visitor('voice', `Voice of ${v.name || 'someone'}`)))
    }
  }

  // ---- last, what each render was made from (videos only when they're in the file anyway) ----
  for (const e of jobsToWalk) e.jobs = e.jobs.map((j) => walk(j, visitor('job')))

  // ---- what it needs that never goes in the file ----
  const needs = needsOf({ film, characters: characters.map((c) => all.find((x) => x.id === c.id) || c), jobs: shots.flatMap((e) => e.jobs) })
  const project = { film: filmOut, shots, edit, characters, voices: voiceList }
  const shotCount = (film.scenes || []).reduce((t, s) => t + (s.shots || []).length, 0)
  const contents = { scenes: (film.scenes || []).length, shots: shotCount, renders, previews: previewFiles, characters: characters.length, voices: voiceList.length, edit: !!edit, files: files.length, bytes: files.reduce((t, x) => t + x.bytes, 0) }
  return { film, project, files, notes, needs, contents, previews, voices, homeForms, dataForms }
}

// LoRAs, RefMods and model files a film's records name (character LoRAs, the look's LoRAs, each render's), each once.
export function needsOf({ film, characters = [], jobs = [] }) {
  const loras = new Map()
  const refmods = new Set()
  const models = new Set()
  const rel = (s) => typeof s === 'string' && s.trim() && !isPath(s) && s.length < 300
  const addLora = (name, hash = null) => rel(name) && !loras.has(name.toLowerCase()) && loras.set(name.toLowerCase(), { name, hash: typeof hash === 'string' && /^[a-f0-9]{8,64}$/i.test(hash) ? hash : null })
  for (const c of characters) {
    addLora(c.lora, c.loraHash || c.sha256)
    for (const l of c.models?.h3?.loras || []) addLora(l?.name, l?.hash || l?.sha256)
    for (const r of [c.refmod, c.voiceRefmod, c.visualRefmod]) if (rel(r)) refmods.add(r)
  }
  for (const l of film?.look?.loras || []) addLora(l?.name, l?.hash || l?.sha256)
  for (const j of jobs) {
    const r = j.plan?.request || {}
    for (const l of r.extraLoras || []) addLora(l?.name, l?.hash || l?.sha256)
    for (const m of r.refmods || []) if (rel(m?.name)) refmods.add(m.name)
    for (const m of [r.textEncoder, r.vae, j.plan?.resolved?.model]) if (rel(m) && /\.(safetensors|sft|gguf|ckpt|pt)$/i.test(m)) models.add(m)
  }
  return { loras: [...loras.values()], refmods: [...refmods], models: [...models] }
}

// Size and contents of a film's project file, for the save dialog and the MCP's estimate_project_file.
export function estimatePack(filmId, deps, opts = {}) {
  const plan = planPack(filmId, deps, opts)
  const json = Buffer.byteLength(JSON.stringify(plan.project))
  return {
    name: plan.film.name,
    bytes: plan.contents.bytes + json,
    size: gb(plan.contents.bytes + json),
    contents: plan.contents,
    files: plan.files.map((f) => ({ name: f.name.slice(6), what: f.what, kind: f.kind, bytes: f.bytes })),
    needs: plan.needs,
    notes: plan.notes,
    previews: !!opts.previews,
    voices: !!opts.voices
  }
}

// Writes the film's project file to outFile (a .ivproject). Returns what went in.
export function pack(filmId, outFile, deps, opts = {}) {
  const plan = planPack(filmId, deps, opts)
  const manifest = {
    format: FORMAT,
    version: FORMAT_VERSION,
    app: { name: 'IV Studio', version: String(deps.appVersion || '') },
    savedAt: now(),
    kind: 'film',
    name: plan.film.name,
    contents: plan.contents,
    needs: plan.needs,
    files: plan.files.map((f) => ({ name: f.name, bytes: f.bytes, kind: f.kind, what: f.what }))
  }
  const projectText = JSON.stringify(plan.project)
  const manifestText = JSON.stringify(manifest, null, 2)
  // the last check: no folder path from this PC (the data folder or the person's home) is left anywhere in the text
  for (const text of [projectText, manifestText]) if (hasForm(text, [...plan.dataForms, ...plan.homeForms])) throw new Error('IV Studio found a folder path from this PC it couldn’t take out of the project, so it didn’t save the file.')
  const total = plan.contents.bytes + projectText.length + manifestText.length
  if (total > LIMITS.totalBytes - MB) throw new Error(`This project comes to ${gb(total)}, more than the 4 GB one project file can hold. Leave out the takes or the voices, or save a film with fewer finals.`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-project-'))
  const part = `${outFile}.part`
  try {
    fs.writeFileSync(path.join(tmp, 'manifest.json'), manifestText)
    fs.writeFileSync(path.join(tmp, 'project.json'), projectText)
    writeZip(part, [{ name: 'manifest.json', file: path.join(tmp, 'manifest.json') }, { name: 'project.json', file: path.join(tmp, 'project.json') }, ...plan.files.map((x) => ({ name: x.name, file: x.src }))])
    fs.renameSync(part, outFile)
  } catch (err) {
    fs.rmSync(part, { force: true })
    throw err
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return { file: outFile, bytes: fs.statSync(outFile).size, contents: plan.contents, notes: plan.notes, needs: plan.needs }
}

// ---------- opening ----------

const refuse = (why) => {
  throw Object.assign(new Error(`IV Studio didn’t open this file: ${why}`), { projectFile: true })
}
const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf, crc = 0) {
  if (zlib.crc32) return zlib.crc32(buf, crc)
  let c = ~crc >>> 0
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return ~c >>> 0
}

// The zip's table of contents, checked: every entry a file IV Studio expects, inside the zip, of a sane size, not
// overlapping another. Returns [{ name, method, crc, comp, size, start }].
export function readIndex(fd, limits = LIMITS) {
  const fileSize = fs.fstatSync(fd).size
  if (fileSize < 22) refuse('it isn’t an IV Studio project file.')
  if (fileSize > limits.file) refuse('it is bigger than a project file can be.')
  const tailLen = Math.min(fileSize, 22 + 65535)
  const tail = Buffer.alloc(tailLen)
  fs.readSync(fd, tail, 0, tailLen, fileSize - tailLen)
  let eocd = -1
  for (let i = tailLen - 22; i >= 0; i--)
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  if (eocd < 0) refuse('it isn’t an IV Studio project file (it isn’t a zip).')
  const count = tail.readUInt16LE(eocd + 10)
  const cdSize = tail.readUInt32LE(eocd + 12)
  const cdOff = tail.readUInt32LE(eocd + 16)
  if (tail.readUInt16LE(eocd + 4) || tail.readUInt16LE(eocd + 6) || tail.readUInt16LE(eocd + 8) !== count) refuse('it is a zip in several parts.')
  if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) refuse('it uses a kind of zip IV Studio doesn’t write.')
  if (count > limits.entries) refuse('it holds more files than a project file can.')
  const eocdAt = fileSize - tailLen + eocd
  if (cdOff + cdSize > eocdAt) refuse('it is damaged (its table of contents is out of place).')
  const cd = Buffer.alloc(cdSize)
  fs.readSync(fd, cd, 0, cdSize, cdOff)
  const entries = []
  const seen = new Set()
  let p = 0
  let total = 0
  for (let k = 0; k < count; k++) {
    if (p + 46 > cdSize || cd.readUInt32LE(p) !== 0x02014b50) refuse('it is damaged (its table of contents is broken).')
    const flags = cd.readUInt16LE(p + 8)
    const method = cd.readUInt16LE(p + 10)
    const crc = cd.readUInt32LE(p + 16)
    const comp = cd.readUInt32LE(p + 20)
    const size = cd.readUInt32LE(p + 24)
    const nameLen = cd.readUInt16LE(p + 28)
    const extraLen = cd.readUInt16LE(p + 30)
    const commentLen = cd.readUInt16LE(p + 32)
    const localOff = cd.readUInt32LE(p + 42)
    if (p + 46 + nameLen > cdSize) refuse('it is damaged (a name runs past its table of contents).')
    const raw = cd.subarray(p + 46, p + 46 + nameLen)
    const name = raw.toString('utf8')
    p += 46 + nameLen + extraLen + commentLen
    if (!Buffer.from(name, 'utf8').equals(raw)) refuse('it has a file inside with a name IV Studio can’t read.')
    // where a name would put a file: never above the project, never at a drive or the root
    if (!name || name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').some((x) => x === '..' || x === '.')) refuse(`it has a file inside that points outside the project (“${name.slice(0, 80)}”).`)
    if (name !== 'manifest.json' && name !== 'project.json' && !FILE_NAME.test(name)) refuse(`it has a file inside that a project file doesn’t hold (“${name.slice(0, 80)}”).`)
    const key = name.toLowerCase()
    if (seen.has(key)) refuse(`it has the same file inside twice (“${name}”).`)
    seen.add(key)
    if (flags & 0x0041 || flags & 0x2000) refuse('it is locked with a password.')
    if (method !== 0 && method !== 8) refuse('it is packed in a way IV Studio doesn’t read.')
    if (method === 0 && comp !== size) refuse('it is damaged (a file’s sizes don’t agree).')
    const cap = name === 'manifest.json' ? limits.manifestBytes : name === 'project.json' ? limits.projectBytes : limits.entryBytes
    if (size > cap) refuse(`a file inside is bigger than IV Studio accepts (“${name}”, ${gb(size)}).`)
    if (method === 8 && name.startsWith('files/') && size > limits.inflateBytes) refuse(`a file inside is bigger than IV Studio accepts packed that way (“${name}”).`)
    total += size
    if (total > limits.totalBytes) refuse('what is inside comes to more than a project file can hold.')
    // the local header must agree with the table of contents
    const head = Buffer.alloc(30)
    if (localOff + 30 > cdOff || fs.readSync(fd, head, 0, 30, localOff) !== 30 || head.readUInt32LE(0) !== 0x04034b50) refuse('it is damaged (a file’s header is missing).')
    const lName = head.readUInt16LE(26)
    const lExtra = head.readUInt16LE(28)
    const lRaw = Buffer.alloc(lName)
    fs.readSync(fd, lRaw, 0, lName, localOff + 30)
    if (!lRaw.equals(raw) || head.readUInt16LE(8) !== method) refuse('it is damaged (a file’s header doesn’t match).')
    const start = localOff + 30 + lName + lExtra
    if (start + comp > cdOff) refuse('it is damaged (a file runs past the end).')
    entries.push({ name, method, crc, comp, size, start })
  }
  // no two entries may share bytes: one stretch read as many files is how zip bombs grow
  const byStart = [...entries].sort((a, b) => a.start - b.start)
  for (let i = 1; i < byStart.length; i++) if (byStart[i].start < byStart[i - 1].start + byStart[i - 1].comp) refuse('it is damaged (two files overlap).')
  return entries
}

// One small entry (the JSON) read whole, inflated with a cap and its CRC checked.
function readSmall(fd, e) {
  const buf = Buffer.alloc(e.comp)
  if (e.comp && fs.readSync(fd, buf, 0, e.comp, e.start) !== e.comp) refuse(`it is damaged (“${e.name}” is cut short).`)
  let data = buf
  if (e.method === 8) {
    try {
      data = zlib.inflateRawSync(buf, { maxOutputLength: Math.max(1, e.size) })
    } catch {
      refuse(`it is damaged (“${e.name}” won’t unpack).`)
    }
  }
  if (data.length !== e.size || crc32(data) >>> 0 !== e.crc >>> 0) refuse(`it is damaged (“${e.name}” doesn’t check out).`)
  return data
}

// One media entry copied out to `dest` (a new file: never over one that's there), its CRC checked on the way.
function extract(fd, e, dest) {
  const out = fs.openSync(dest, 'wx')
  try {
    if (e.method === 8) {
      const data = readSmall(fd, e)
      fs.writeSync(out, data)
      return
    }
    const chunk = Buffer.alloc(Math.min(8 * MB, Math.max(1, e.size)))
    let left = e.size
    let at = e.start
    let crc = 0
    while (left > 0) {
      const n = fs.readSync(fd, chunk, 0, Math.min(chunk.length, left), at)
      if (n <= 0) refuse(`it is damaged (“${e.name}” is cut short).`)
      crc = crc32(chunk.subarray(0, n), crc)
      fs.writeSync(out, chunk, 0, n)
      left -= n
      at += n
    }
    if (crc >>> 0 !== e.crc >>> 0) refuse(`it is damaged (“${e.name}” doesn’t check out).`)
  } finally {
    fs.closeSync(out)
  }
}

// Parsed JSON is only data: no keys that could reach an object's prototype, not too deep, not too many parts.
function checkJson(v, limits, name) {
  let nodes = 0
  const visit = (x, depth) => {
    if (++nodes > limits.nodes) refuse(`its ${name} is bigger than IV Studio accepts.`)
    if (depth > limits.depth) refuse(`its ${name} is nested too deep.`)
    if (Array.isArray(x)) x.forEach((y) => visit(y, depth + 1))
    else if (x && typeof x === 'object')
      for (const k of Object.keys(x)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') refuse(`its ${name} has a part IV Studio won’t read (“${k}”).`)
        visit(x[k], depth + 1)
      }
  }
  visit(v, 0)
}

// The records are the shape IV Studio writes, or the file is refused.
function checkProject(pr) {
  const no = (what) => refuse(`its ${what} isn’t one IV Studio can read.`)
  if (!isObj(pr)) no('project record')
  const { film, shots = [], edit = null, characters = [], voices = [] } = pr
  if (!isObj(film) || typeof film.id !== 'string' || !ID.test(film.id) || typeof film.name !== 'string' || film.name.length > 500 || !Array.isArray(film.scenes)) no('film record')
  if (film.kind != null && !['short', 'ad', 'open'].includes(film.kind)) no('film record')
  if (!film.scenes.every((sc) => isObj(sc) && Array.isArray(sc.shots) && sc.shots.every(isObj))) no('list of scenes')
  for (const k of ['cast', 'locations', 'props']) if (film[k] != null && !(Array.isArray(film[k]) && film[k].every(isObj))) no(`list of ${k}`)
  if (!Array.isArray(shots) || shots.length > 5000) no('list of shots')
  const ids = new Set()
  const unique = (id, what) => {
    if (typeof id !== 'string' || !ID.test(id) || ids.has(`${what}:${id}`)) no(what)
    ids.add(`${what}:${id}`)
  }
  for (const s of shots) {
    if (!isObj(s) || !isObj(s.project) || !Array.isArray(s.project.jobs) || !Array.isArray(s.jobs) || s.jobs.length > 2000) no('shot renders')
    unique(s.project.id, 'shot renders')
    if (!s.project.jobs.every((j) => typeof j === 'string' && ID.test(j))) no('shot renders')
    for (const j of s.jobs) {
      if (!isObj(j) || typeof j.kind !== 'string' || (j.outputs != null && !(Array.isArray(j.outputs) && j.outputs.every(isObj))) || (j.plan != null && !isObj(j.plan))) no('render record')
      unique(j.id, 'render record')
    }
  }
  if (edit !== null && !(isObj(edit) && isObj(edit.media) && Array.isArray(edit.clips) && edit.clips.every(isObj))) no('edit')
  if (edit) unique(edit.id, 'edit')
  if (!Array.isArray(characters) || characters.length > 1000) no('list of characters')
  for (const c of characters) {
    if (!isObj(c) || typeof c.name !== 'string' || (c.pictures != null && !(Array.isArray(c.pictures) && c.pictures.every(isObj)))) no('character')
    unique(c.id, 'character')
  }
  if (!Array.isArray(voices) || voices.length > 500) no('list of voices')
  for (const v of voices) {
    if (!isObj(v) || typeof v.name !== 'string') no('voice')
    unique(v.id, 'voice')
  }
  return { film, shots, edit, characters, voices }
}

// Every "ivproject:files/..." a record points at.
function refsIn(v, out = new Set()) {
  if (typeof v === 'string') {
    if (v.startsWith(REF)) out.add(v.slice(REF.length))
    else if (v.startsWith(REF_URL)) out.add(v.slice(REF_URL.length))
  } else if (Array.isArray(v)) v.forEach((x) => refsIn(x, out))
  else if (isObj(v)) Object.values(v).forEach((x) => refsIn(x, out))
  return out
}

// Reads and checks a project file without writing anything: { manifest, project, entries, refs }. Throws a plain
// "IV Studio didn't open this file: ..." for anything off.
export function readProjectFile(file, { limits = LIMITS } = {}) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
  } catch {
    refuse('it couldn’t be read.')
  }
  try {
    const entries = readIndex(fd, limits)
    const byName = new Map(entries.map((e) => [e.name, e]))
    if (!byName.has('manifest.json') || !byName.has('project.json')) refuse('it isn’t an IV Studio project file (its contents list is missing).')
    const parse = (name) => {
      try {
        return JSON.parse(readSmall(fd, byName.get(name)).toString('utf8'))
      } catch (err) {
        if (err.projectFile) throw err
        refuse(`its ${name} isn’t readable.`)
      }
    }
    const manifest = parse('manifest.json')
    checkJson(manifest, limits, 'manifest.json')
    if (!isObj(manifest) || manifest.format !== FORMAT) refuse('it isn’t an IV Studio project file.')
    if (!Number.isInteger(manifest.version) || manifest.version < 1) refuse('its version isn’t one IV Studio knows.')
    const by = isObj(manifest.app) && typeof manifest.app.version === 'string' && /^[\w.+-]{1,40}$/.test(manifest.app.version) ? ` (${manifest.app.version})` : ''
    if (manifest.version > FORMAT_VERSION) refuse(`it was saved by a newer IV Studio${by}. Update IV Studio, then open it again.`)
    if (manifest.kind !== 'film') refuse('it holds a kind of project this IV Studio can’t open yet.')
    if (!Array.isArray(manifest.files) || !manifest.files.every((f) => isObj(f) && typeof f.name === 'string' && Number.isInteger(f.bytes))) refuse('its list of files isn’t readable.')
    // the list of files and the zip agree, both ways
    const listed = new Map(manifest.files.map((f) => [f.name, f.bytes]))
    for (const e of entries) if (e.name.startsWith('files/') && listed.get(e.name) !== e.size) refuse(`its list of files doesn’t match what is inside (“${e.name}”).`)
    for (const [name] of listed) if (!byName.has(name)) refuse(`a file its list names is missing (“${name.slice(0, 80)}”).`)
    const project = parse('project.json')
    checkJson(project, limits, 'project.json')
    checkProject(project)
    const refs = refsIn(project)
    for (const r of refs) if (!byName.has(r) || !r.startsWith('files/')) refuse(`it points at a file it doesn’t have (“${r.slice(0, 80)}”).`)
    return { manifest, project, entries, refs }
  } finally {
    fs.closeSync(fd)
  }
}

// A name not in `taken` (lower case): the name, else "name (copy)", "name (copy 2)" ...
function freeName(name, taken) {
  const base = String(name || '').trim() || 'Untitled'
  let out = base
  for (let i = 1; taken.has(out.toLowerCase()); i++) out = `${base} (copy${i > 1 ? ` ${i}` : ''})`
  taken.add(out.toLowerCase())
  return out
}
const newId = (n, exists) => {
  for (;;) {
    const id = randomUUID().replace(/-/g, '').slice(0, n)
    if (!exists(id)) return id
  }
}

// Opens a project file as a new film. deps: { dataDir, films (Productions), edits }. Returns { filmId, name, shots,
// characters: [{ name, from }], voices, files, bytes, notes, needs }.
export function openProjectFile(file, { dataDir, films, edits }, { limits = LIMITS } = {}) {
  const studio = films.studio()
  const { manifest, project, entries, refs } = readProjectFile(file, { limits })
  const byName = new Map(entries.map((e) => [e.name, e]))
  const want = [...refs].map((r) => byName.get(r))
  const bytes = want.reduce((t, e) => t + e.size, 0)
  const free = freeBytes(dataDir)
  if (free != null && free < bytes + 256 * MB) refuse(`it needs ${gb(bytes)} and the drive with IV Studio’s data has ${gb(free)} free.`)

  const notes = []
  const exists = (f) => fs.existsSync(f)
  // ---- new ids for everything ----
  const filmId = newId(8, (id) => exists(films.file(id)) || exists(path.join(dataDir, 'imported', id)))
  const ids = new Map([[project.film.id, filmId]])
  const jobMap = new Map()
  const projMap = new Map()
  for (const s of project.shots) {
    projMap.set(s.project.id, newId(8, (id) => exists(studio.projectFile(id)) || [...projMap.values()].includes(id)))
    for (const j of s.jobs) jobMap.set(j.id, newId(12, (id) => exists(studio.jobFile(id)) || [...jobMap.values()].includes(id)))
  }
  const editId = project.edit ? newId(8, (id) => exists(edits.file(id))) : null
  for (const [a, b] of [...projMap, ...jobMap]) ids.set(a, b)
  if (project.edit) ids.set(project.edit.id, editId)
  const charMap = new Map()
  const voiceMap = new Map()
  const charIds = new Set(studio.characters().map((c) => c.id))
  for (const c of project.characters) charMap.set(c.id, `char${newId(8, (id) => charIds.has(`char${id}`) || exists(path.join(dataDir, 'characters', `char${id}`)) || [...charMap.values()].includes(`char${id}`))}`)
  const voicesDir = path.join(dataDir, 'voices')
  for (const v of project.voices) voiceMap.set(v.id, newId(8, (id) => exists(path.join(voicesDir, id))))

  // ---- where each packed file goes: a character's pictures in its own folder, a voice's clip in its folder, the
  // rest in imported/<film> ----
  const dest = new Map()
  const claim = (v, dir, keyOk) =>
    walk(v, (s, keys) => {
      const name = s.startsWith(REF) ? s.slice(REF.length) : null
      if (name && byName.has(name) && !dest.has(name) && keyOk(keys.filter((k) => typeof k === 'string'))) dest.set(name, path.join(dir, path.basename(name)))
      return s
    })
  for (const c of project.characters) claim(c, path.join(dataDir, 'characters', charMap.get(c.id)), (k) => k.at(-1) === 'picture' || (k.includes('pictures') && k.at(-1) === 'file'))
  for (const v of project.voices) claim(v, path.join(voicesDir, voiceMap.get(v.id)), (k) => k.at(-1) === 'reference')
  const filmDir = path.join(dataDir, 'imported', filmId)
  for (const r of refs) if (!dest.has(r)) dest.set(r, path.join(filmDir, path.basename(r)))

  // ---- the records, pointed at the new copies and the new ids; every other path in them is taken out ----
  const KEYED = /^(?:projectId|jobId|editId|sequenceId|parent|trainingId|filmId|productionId)$/
  const fix = (v) =>
    walk(v, (s, keys) => {
      const key = keys.filter((k) => typeof k === 'string').at(-1)
      if (s.startsWith(REF)) return dest.get(s.slice(REF.length)) || null
      if (s.startsWith(REF_URL)) return dest.has(s.slice(REF_URL.length)) ? localFileUrl(dest.get(s.slice(REF_URL.length))) : null
      // a path or a file address from the file could point anywhere on this PC
      if (s.startsWith('ivfile:') || s.startsWith('file:') || isPath(s)) return null
      if (key === 'url' && keys.includes('outputs')) return null
      if (key === 'character') return s === 'none' ? s : charMap.get(s) || 'none'
      if (key === 'characterId') return charMap.get(s) || null
      if (key === 'voiceId') return voiceMap.get(s) || null
      if (ids.has(s)) return ids.get(s)
      // a reference to something not in the file never lands on something already here
      if (KEYED.test(key || '')) return null
      return s
    })

  const at = now()
  const shotsOut = project.shots.map((s) => {
    const pid = projMap.get(s.project.id)
    const jobs = s.jobs.map((j) => {
      const out = fix(j)
      out.id = jobMap.get(j.id)
      out.projectId = pid
      out.outputs = (out.outputs || []).filter((o) => isObj(o) && typeof o.path === 'string')
      if (!DONE.includes(out.status)) Object.assign(out, { status: 'cancelled', error: out.error || 'It was still running when this project was saved.' })
      if (typeof out.createdAt !== 'string') out.createdAt = at
      return out
    })
    const proj = fix(s.project)
    Object.assign(proj, { id: pid, jobs: jobs.map((j) => j.id), sequenceId: null, createdAt: typeof proj.createdAt === 'string' ? proj.createdAt : at, updatedAt: at, name: typeof proj.name === 'string' ? proj.name : 'Shot' })
    delete proj.trainingId
    delete proj.tool
    return { proj, jobs }
  })
  const editOut = project.edit ? Object.assign(fix(project.edit), { id: editId, exports: [], createdAt: at, updatedAt: at }) : null
  if (editOut) {
    editOut.settings = isObj(editOut.settings) ? editOut.settings : { format: '1080p', fps: 24 }
    editOut.media = isObj(editOut.media) ? editOut.media : {}
    editOut.name = typeof editOut.name === 'string' ? editOut.name : 'Edit'
  }
  const charNames = new Set(studio.characters().map((c) => String(c.name || '').toLowerCase()))
  const fileFrom = String(manifest.name || project.film.name || 'a project file').slice(0, 120)
  const charsOut = project.characters.map((c) => {
    const out = fix(c)
    const name = freeName(c.name, charNames)
    out.id = charMap.get(c.id)
    out.name = name
    if (name !== c.name) {
      out.note = `Opened with the project “${fileFrom}” on ${at.slice(0, 10)}. You already had a character called ${c.name}, so this one came in as a copy.`
      notes.push(`You already had a character called ${c.name}, so the one in the file came in as ${name}.`)
    }
    return out
  })
  const voiceNames = new Set(namesIn(voicesDir, (d) => path.join(voicesDir, d, 'voice.json')))
  const voicesOut = project.voices.map((v) => {
    const out = fix(v)
    const name = freeName(v.name, voiceNames)
    if (name !== v.name) notes.push(`You already had a voice called ${v.name}, so the one in the file came in as ${name}.`)
    return Object.assign(out, { id: voiceMap.get(v.id), name, createdAt: typeof out.createdAt === 'string' ? out.createdAt : at })
  })
  const filmOut = fix(project.film)
  const filmNames = new Set(namesIn(films.dir, (f) => path.join(films.dir, f)))
  const filmName = freeName(project.film.name, filmNames)
  if (filmName !== project.film.name) notes.push(`You already had a film called ${project.film.name}, so this one opened as ${filmName}.`)
  Object.assign(filmOut, { id: filmId, name: filmName, editId: editOut ? editId : null, createdAt: typeof filmOut.createdAt === 'string' ? filmOut.createdAt : at, updatedAt: at })
  if (filmOut.director) filmOut.director = { ...filmOut.director, on: false, stage: 'stopped', waiting: null }
  delete filmOut.editor
  for (const sc of filmOut.scenes) for (const sh of sc.shots) delete sh.queued

  // ---- write: files first, records after, the film last (so it shows only once it is whole); undo on any failure ----
  const made = [] // files and new folders written, in order
  // a folder made on the way (jobs, characters, imported ...), so an undo leaves none behind
  const ensureDir = (dir) => {
    const todo = []
    for (let d = path.resolve(dir); !exists(d); d = path.dirname(d)) todo.unshift(d)
    for (const d of todo) {
      fs.mkdirSync(d)
      made.push({ dir: d })
    }
  }
  const charFile = path.join(dataDir, 'characters.json')
  const charBefore = exists(charFile) ? fs.readFileSync(charFile) : null
  let charsSaved = false
  const newDir = (dir) => {
    ensureDir(path.dirname(dir))
    fs.mkdirSync(dir) // a new folder only: throws if it is already there
    made.push(dir)
  }
  const writeNew = (f, value) => {
    ensureDir(path.dirname(f))
    fs.writeFileSync(f, JSON.stringify(value, null, 2), { flag: 'wx' })
    made.push(f)
  }
  let fd
  try {
    const dirs = new Set([...dest.values()].map((f) => path.dirname(f)))
    for (const d of dirs) newDir(d)
    fd = fs.openSync(file, 'r')
    for (const [name, to] of dest) {
      extract(fd, byName.get(name), to)
      made.push(to)
    }
    fs.closeSync(fd)
    fd = null
    for (const { jobs } of shotsOut) for (const j of jobs) writeNew(studio.jobFile(j.id), j)
    for (const { proj } of shotsOut) writeNew(studio.projectFile(proj.id), proj)
    if (editOut) writeNew(edits.file(editOut.id), editOut)
    for (const v of voicesOut) {
      if (!exists(path.join(voicesDir, v.id))) newDir(path.join(voicesDir, v.id))
      writeNew(path.join(voicesDir, v.id, 'voice.json'), v)
    }
    if (charsOut.length) {
      studio.saveCharacters([...studio.characters(), ...charsOut])
      charsSaved = true
    }
    writeNew(films.file(filmId), filmOut)
  } catch (err) {
    if (fd != null) fs.closeSync(fd)
    if (charsSaved) charBefore ? fs.writeFileSync(charFile, charBefore) : fs.rmSync(charFile, { force: true })
    for (const f of made.reverse()) {
      try {
        // what this opening made goes; a folder it only passed through goes only when it is empty again
        if (typeof f === 'string') fs.rmSync(f, { recursive: true, force: true })
        else fs.rmdirSync(f.dir)
      } catch {}
    }
    if (err.projectFile) throw err
    throw new Error(`IV Studio couldn’t open this project, and took out what it had copied: ${err.message}`)
  }
  return {
    filmId,
    name: filmName,
    shots: filmOut.scenes.reduce((t, s) => t + s.shots.length, 0),
    characters: charsOut.map((c, i) => ({ name: c.name, from: project.characters[i].name })),
    voices: voicesOut.length,
    files: dest.size,
    bytes,
    notes,
    needs: isObj(manifest.needs) ? cleanNeeds(manifest.needs) : { loras: [], refmods: [], models: [] },
    savedBy: isObj(manifest.app) && typeof manifest.app.version === 'string' ? manifest.app.version.slice(0, 40) : null
  }
}

// The lower-case names in each record of a folder (films, voices), for "(copy)" names.
function namesIn(dir, fileOf) {
  let list = []
  try {
    list = fs.readdirSync(dir)
  } catch {
    return []
  }
  return list.map((x) => {
    try {
      return String(JSON.parse(fs.readFileSync(fileOf(x), 'utf8')).name || '').toLowerCase()
    } catch {
      return ''
    }
  })
}

// The manifest's needs, kept to plain names (it came from the file).
function cleanNeeds(n) {
  const names = (xs) => (Array.isArray(xs) ? xs : []).filter((x) => typeof x === 'string' && x.length < 300 && !isPath(x)).slice(0, 500)
  const loras = (Array.isArray(n.loras) ? n.loras : [])
    .filter((l) => isObj(l) && typeof l.name === 'string' && l.name.length < 300 && !isPath(l.name))
    .slice(0, 500)
    .map((l) => ({ name: l.name, hash: typeof l.hash === 'string' && /^[a-f0-9]{8,64}$/i.test(l.hash) ? l.hash : null }))
  return { loras, refmods: names(n.refmods), models: names(n.models) }
}

// Which of a film's LoRAs and RefMods this ComfyUI doesn't list. have: { loras, refmods } (Studio.choices()). A LoRA
// counts as there when ComfyUI has it in another folder too (same file name).
export function missingFrom(needs, have) {
  const key = (s) => String(s).replace(/\\/g, '/').toLowerCase()
  const base = (s) => key(s).split('/').pop()
  const loras = new Set((have?.loras || []).map(key))
  const loraBases = new Set((have?.loras || []).map(base))
  const refmods = new Set((have?.refmods || []).map(key))
  return {
    loras: (needs?.loras || []).filter((l) => !loras.has(key(l.name)) && !loraBases.has(base(l.name))),
    refmods: (needs?.refmods || []).filter((r) => !refmods.has(key(r)))
  }
}
