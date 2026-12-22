// Renders made on a provider, outside IV Studio, in the person's Library (Matthew 2026-12-09: "they generate a video
// on Higgsfield, it should be in their library"; "it could just have a download button, but they could have auto
// download and save to library on"). Each provider is a source with one job: list the person's recent renders in one
// shape. Everything else is the same for every source: the list is kept on this PC (provider-library.json), a small
// picture of each is saved so the Library can show it, and the full file comes down when the person clicks Download,
// or by itself for renders made after they turned on "Download new ones automatically".
//
// Nothing here spends: listing and downloading are free on every source. Renders IV Studio started itself are left
// out (they're already in the Library as takes of their shot). Nothing is sent anywhere but the source's own address.
//
//   Higgsfield plan (hf-plan): `hf generate list --size 100 --json` through the person's signed-in CLI (higgsfieldcli.js).
//     It answers the newest 100 jobs of the workspace, from the website, the phone app, the MCP or the CLI, with no
//     paging (size above 100 is refused), so the list kept here grows by syncing every few minutes.
//
// A source added later (fal.ai's request history, say) is one more entry in SOURCES.
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const DONE_EXT = { video: '.mp4', image: '.png', music: '.mp3', voice: '.wav' }
const KIND_OF_EXT = { '.mp4': 'video', '.mov': 'video', '.webm': 'video', '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.mp3': 'music', '.wav': 'music', '.m4a': 'music', '.flac': 'music', '.ogg': 'music' }
const SPEECH = /seed_audio|tts|speech|voice|dialog/i

const extOf = (url) => {
  try {
    return path.extname(new URL(url).pathname).toLowerCase()
  } catch {
    return ''
  }
}

// An address a file may come down from: https anywhere; plain http only on this PC (a test stand-in).
export function safeUrl(url) {
  try {
    const u = new URL(String(url))
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
  } catch {
    return false
  }
}

// "Happy Wan · 1080p · 20 s · 16:9"
const factsOf = (p = {}, name) =>
  [
    ['Model', name],
    ['Resolution', p.resolution || (p.width && p.height ? `${p.width}×${p.height}` : null)],
    ['Length', Number(p.duration) ? `${p.duration} s` : null],
    ['Shape', p.aspect_ratio],
    ['Seed', Number.isFinite(p.seed) ? String(p.seed) : null]
  ].filter(([, v]) => v)

// One Higgsfield job, as every source hands a render over: { id, type, model, name, prompt, at, url, thumbUrl, facts },
// or null for a job that has no finished file (still going, failed, moderated).
export function fromHiggsfield(job) {
  if (!job?.id || String(job.status).toLowerCase() !== 'completed' || !job.result_url) return null
  const ext = extOf(job.result_url)
  let type = KIND_OF_EXT[ext] || (/image|banana|seedream|flux|soul/i.test(job.job_type) ? 'image' : /audio|music|sound|tts/i.test(job.job_type) ? 'music' : 'video')
  if (type === 'music' && SPEECH.test(job.job_type) && !/music/i.test(job.job_type)) type = 'voice'
  const p = job.params || {}
  const prompt = typeof p.prompt === 'string' ? p.prompt.trim() : ''
  const name = String(job.display_name || job.job_type || 'Higgsfield')
  return {
    id: String(job.id),
    type,
    model: String(job.job_type || ''),
    name,
    prompt,
    at: job.created_at || null,
    url: job.result_url,
    ext: ext || DONE_EXT[type],
    thumbUrl: type === 'image' ? job.min_result_url || job.result_url : job.thumbnail_url || null,
    facts: factsOf(p, name)
  }
}

export const SOURCES = {
  'hf-plan': {
    name: 'Higgsfield',
    group: 'From Higgsfield',
    folder: 'higgsfield',
    // cli: a HiggsfieldPlan, or null when the CLI isn't here
    async list({ higgsfieldCli }) {
      const cli = higgsfieldCli?.()
      if (!cli) throw Object.assign(new Error('Higgsfield’s CLI isn’t installed.'), { code: 'no_cli' })
      const out = await cli.run(['generate', 'list', '--size', '100'], { timeout: 60000 })
      return (Array.isArray(out) ? out : Array.isArray(out?.jobs) ? out.jobs : []).map(fromHiggsfield).filter(Boolean)
    }
  }
}

// The job ids IV Studio itself started on a provider: every take's requestId in the data folder's jobs/.
export function ownRequestIds(dataDir) {
  const ids = new Set()
  const dir = path.join(dataDir, 'jobs')
  let names = []
  try {
    names = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return ids
  }
  for (const f of names) {
    let text = ''
    try {
      text = fs.readFileSync(path.join(dir, f), 'utf8')
    } catch {
      continue
    }
    if (!text.includes('requestId')) continue
    for (const m of text.matchAll(/"requestId"\s*:\s*"([^"]+)"/g)) ids.add(m[1])
  }
  return ids
}

async function fetchTo(fetchImpl, url, file, timeout) {
  if (!safeUrl(url)) throw new Error('That file’s address isn’t one IV Studio downloads from.')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeout) })
  if (!res.ok || !res.body) throw new Error(`The provider answered ${res.status} for the file.`)
  const part = `${file}.part`
  try {
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part))
    fs.renameSync(part, file)
  } catch (err) {
    fs.rmSync(part, { force: true })
    throw err
  }
  return file
}

// settings(): the person's providerLibrary setting, { [sourceId]: { on, auto, autoSince } }.
// higgsfieldCli: () => a HiggsfieldPlan or null. onChange(): called whenever the list or a download changes.
export class ProviderLibrary {
  constructor({ dataDir, settings, higgsfieldCli = () => null, onChange = () => {}, fetchImpl = globalThis.fetch, sources = SOURCES, now = () => Date.now() }) {
    this.dataDir = dataDir
    this.dir = path.join(dataDir, 'providers')
    this.file = path.join(this.dir, 'provider-library.json')
    this.settings = settings
    this.ctx = { higgsfieldCli }
    this.onChange = onChange
    this.fetch = fetchImpl
    this.sources = sources
    this.now = now
    this.state = this.read()
    this.syncing = null
    this.lastTry = {}
    this.queue = []
    this.downloading = null
  }

  read() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      // a download cut off when the app closed starts over as not downloaded
      for (const r of Object.values(s.items || {})) if (r.status === 'downloading') r.status = 'remote'
      return { items: s.items || {}, sources: s.sources || {} }
    } catch {
      return { items: {}, sources: {} }
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 1))
    fs.renameSync(tmp, this.file)
  }

  changed() {
    this.save()
    try {
      this.onChange(this.status())
    } catch {}
  }

  prefs(id) {
    const all = this.settings?.() || {}
    return all[id] || {}
  }

  on(id) {
    return !!this.prefs(id).on
  }

  // { sources: { [id]: { on, auto, name, lastSync, error, count, saved, remote } }, downloading }
  status() {
    const sources = {}
    for (const [id, src] of Object.entries(this.sources)) {
      const mine = Object.values(this.state.items).filter((r) => r.source === id && !r.hidden)
      const p = this.prefs(id)
      sources[id] = { on: !!p.on, auto: !!p.auto, name: src.name, lastSync: this.state.sources[id]?.at || null, error: this.state.sources[id]?.error || null, count: mine.length, saved: mine.filter((r) => r.status === 'saved').length, remote: mine.filter((r) => r.status !== 'saved').length }
    }
    return { sources, downloading: this.downloading, waiting: this.queue.length }
  }

  // Lists every source that's on; new renders are added, their small picture saved, and (with auto on) the ones made
  // after auto was turned on queued to download. Returns status(). One sync at a time; `force` skips the 2-minute rest.
  sync({ force = false } = {}) {
    if (this.syncing) return this.syncing
    // cleared once it's settled, and only after it's been set: a sync with nothing to do settles at once
    const run = (async () => {
      for (const id of Object.keys(this.sources)) {
        if (!this.on(id)) continue
        if (!force && this.now() - (this.lastTry[id] || 0) < 120000) continue
        this.lastTry[id] = this.now()
        await this.syncOne(id)
      }
      return this.status()
    })()
    this.syncing = run
    run.then(
      () => this.syncing === run && (this.syncing = null),
      () => this.syncing === run && (this.syncing = null)
    )
    return run
  }

  async syncOne(id) {
    const src = this.sources[id]
    let list
    try {
      list = await src.list(this.ctx)
    } catch (err) {
      this.state.sources[id] = { ...this.state.sources[id], error: err.message, errorCode: err.code || null }
      return this.changed()
    }
    const own = ownRequestIds(this.dataDir)
    let added = 0
    for (const r of list) {
      const key = `${id}:${r.id}`
      if (own.has(r.id)) {
        // made by IV Studio after all (a take started before this list was read): it's in the Library already
        if (this.state.items[key] && this.state.items[key].status !== 'saved') delete this.state.items[key]
        continue
      }
      const had = this.state.items[key]
      if (had) {
        // a link that ran out is replaced by the fresh one Higgsfield just gave
        Object.assign(had, { url: r.url, thumbUrl: r.thumbUrl })
        continue
      }
      this.state.items[key] = { key, source: id, ...r, status: 'remote', file: null, thumb: null, addedAt: new Date(this.now()).toISOString() }
      added++
    }
    this.state.sources[id] = { at: new Date(this.now()).toISOString(), error: null, seen: list.length }
    this.changed()
    await this.thumbs(id)
    const p = this.prefs(id)
    if (p.auto) {
      const since = p.autoSince ? Date.parse(p.autoSince) : 0
      for (const r of Object.values(this.state.items)) if (r.source === id && !r.hidden && r.status === 'remote' && Date.parse(r.at || 0) >= since) this.enqueue(r.key)
    }
    return added
  }

  // The small pictures the Library shows before a render is downloaded (a few KB each; sounds have none).
  async thumbs(id) {
    const src = this.sources[id]
    let any = false
    for (const r of Object.values(this.state.items)) {
      if (r.source !== id || r.thumb || !r.thumbUrl || r.thumbFailed) continue
      const ext = extOf(r.thumbUrl) || '.webp'
      const file = path.join(this.dir, src.folder, 'thumbs', `${r.id}${ext}`)
      try {
        await fetchTo(this.fetch, r.thumbUrl, file, 30000)
        r.thumb = file
      } catch {
        r.thumbFailed = true
      }
      any = true
    }
    if (any) this.changed()
  }

  // Download one render (key), or every one of a source not downloaded yet ({ all: sourceId }). Returns status().
  download(arg) {
    const keys = arg?.all ? Object.values(this.state.items).filter((r) => r.source === arg.all && !r.hidden && r.status !== 'saved').map((r) => r.key) : [arg]
    for (const k of keys) this.enqueue(k)
    return this.status()
  }

  enqueue(key) {
    const r = this.state.items[key]
    if (!r || r.status === 'saved' || r.status === 'downloading' || this.queue.includes(key)) return
    r.status = 'waiting'
    r.error = null
    this.queue.push(key)
    this.pump()
  }

  // One file at a time, so a big catch-up doesn't fill the connection.
  async pump() {
    if (this.downloading) return
    const key = this.queue.shift()
    if (!key) return
    const r = this.state.items[key]
    if (!r) return this.pump()
    this.downloading = key
    r.status = 'downloading'
    this.changed()
    const src = this.sources[r.source]
    const day = String(r.at || '').slice(0, 10) || 'undated'
    const file = path.join(this.dir, src.folder, `${day}_${r.model || 'render'}_${r.id}${r.ext || DONE_EXT[r.type] || ''}`.replace(/[^\w.\-]+/g, '_'))
    try {
      await fetchTo(this.fetch, r.url, file, 15 * 60 * 1000)
      Object.assign(r, { status: 'saved', file, savedAt: new Date(this.now()).toISOString(), error: null })
    } catch (err) {
      // an old link may have run out: the next sync brings a fresh one, and Download tries again
      Object.assign(r, { status: 'failed', error: err.message })
    }
    this.downloading = null
    this.changed()
    this.pump()
  }

  // Hidden from the Library (and its file removed when it was downloaded). Nothing changes on the provider.
  hide(key, { removeFile = true } = {}) {
    const r = this.state.items[key]
    if (!r) return this.status()
    this.queue = this.queue.filter((k) => k !== key)
    if (removeFile && r.file && r.status === 'saved') fs.rmSync(r.file, { force: true })
    Object.assign(r, { hidden: true, status: r.status === 'saved' && !removeFile ? 'saved' : 'remote', file: removeFile ? null : r.file })
    this.changed()
    return this.status()
  }

  // Library items (main's libraryItems): a downloaded render is a normal item with its file; one not downloaded yet
  // carries remote: true, its small picture and no file.
  libraryItems() {
    const out = []
    for (const r of Object.values(this.state.items)) {
      if (r.hidden || !this.on(r.source)) continue
      const src = this.sources[r.source]
      const saved = r.status === 'saved' && r.file && fs.existsSync(r.file)
      if (r.status === 'saved' && !saved) r.status = 'remote'
      const label = r.prompt ? r.prompt.replace(/\s+/g, ' ').slice(0, 80) : r.name
      out.push({
        key: `provider:${r.key}`,
        type: r.type,
        group: src.group,
        label,
        detail: r.name,
        at: r.at,
        set: `provider:${r.key}`,
        setName: label,
        variant: saved ? `From ${src.name}` : 'Not downloaded',
        rank: 0,
        prompt: r.prompt || undefined,
        facts: [...(r.facts || []), ['From', src.name]],
        provider: { key: r.key, source: r.source, name: src.name, status: r.status, error: r.error || null, thumb: r.thumb && fs.existsSync(r.thumb) ? r.thumb : null },
        ...(saved ? { file: { path: r.file } } : { remote: true, file: null })
      })
    }
    return out
  }
}
