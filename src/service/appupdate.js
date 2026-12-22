// IV Studio's update pop-up (Update.jsx UpdateDialog): when IV Studio's own update is downloaded, this checks this
// PC's ComfyUI and its node packs too (comfyupdate.js through Studio.comfyUpdates), so the person can update just
// IV Studio, or ComfyUI and every node pack as well before IV Studio restarts into its new version.
// Every dependency comes in as an argument, so test/app-update.mjs runs it with stand-ins.
import fs from 'node:fs'
import path from 'node:path'
import { readRecord, writeRecord } from './comfyupdate.js'

// What the pop-up says about ComfyUI, from a Studio.comfyUpdates answer.
//   kind: 'updates' (something to update), 'current' (nothing new) or 'unavailable' (can't update from here: reason)
// What Update all adds of IV Studio's own node packs (Studio.ivPacksNeeded), as a sentence; null when nothing.
export function ivPacksText(ivPacks = [], { also = false } = {}) {
  const add = ivPacks.filter((p) => !['older', 'untracked'].includes(p.why)).length
  const newer = ivPacks.some((p) => p.why === 'older')
  // packs ComfyUI-Manager lists as invalid installations (GitHub #130): Manager's record is added
  const fix = ivPacks.filter((p) => p.why === 'untracked').length
  const bits = []
  if (add) bits.push(`adds ${add} node pack${add > 1 ? 's' : ''} it needs`)
  if (newer) bits.push('brings its own nodes up to date')
  if (fix) bits.push(`fixes ${fix} node pack${fix > 1 ? 's' : ''} ComfyUI-Manager lists as invalid`)
  return bits.length ? `IV Studio ${also ? 'also ' : ''}${bits.join(' and ')}.` : null
}

export function summarize(info) {
  const ivPacks = info?.ivPacks || []
  if (info?.manager?.v4) return { kind: 'unavailable', reason: 'manager4', ivPacks, ivText: ivPacksText(ivPacks), text: `This ComfyUI has ComfyUI-Manager ${info.manager.version || '4'} built in. IV Studio can’t update through Manager 4 yet, so update ComfyUI and your node packs from the Manager button in ComfyUI itself.` }
  if (!info?.manager?.present) return { kind: 'unavailable', reason: 'manager', ivPacks, ivText: ivPacksText(ivPacks), text: 'ComfyUI-Manager isn’t in this ComfyUI, so IV Studio can’t update it yet. Install ComfyUI-Manager to turn updates on.' }
  const packs = (info.packs?.withUpdates || []).map((p) => p.title)
  const core = info.comfyui || {}
  // the ComfyUI desktop app updates ComfyUI itself; IV Studio does its node packs only
  const coreNew = !info.desktop && !!core.behind
  const parts = []
  if (coreNew) parts.push(`ComfyUI ${core.current} → ${core.latest}`)
  if (packs.length) parts.push(`${packs.length} node pack${packs.length > 1 ? 's' : ''}`)
  const iv = ivPacksText(ivPacks, { also: parts.length > 0 })
  const main = parts.length ? `${parts.join(' and ')} ${parts.length > 1 || packs.length > 1 ? 'have' : 'has'} an update.` : null
  return {
    kind: parts.length || iv ? 'updates' : 'current',
    comfyui: { current: core.current || null, latest: core.latest || null, behind: coreNew },
    desktop: !!info.desktop,
    policy: info.manager?.policy || null,
    packs,
    ivPacks,
    ivText: ivPacksText(ivPacks),
    installed: info.packs?.installed || 0,
    text: main || iv ? [main, iv].filter(Boolean).join(' ') : `ComfyUI ${core.current || ''} and your ${info.packs?.installed || 0} node packs are up to date.`.replace('  ', ' ')
  }
}

// The release's notes (GitHub's release text, HTML or Markdown), as a few plain lines for the pop-up.
export function notesOf(notes) {
  const NL = String.fromCharCode(10)
  const text = (Array.isArray(notes) ? notes.map((n) => n?.note || '').join(NL) : String(notes || ''))
    .replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, NL)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&rsquo;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
  const lines = text
    .split(NL)
    .map((l) => l.replace(/^\s*(?:[-*•]|#+)\s*/, '').trim())
    .filter(Boolean)
  return lines.slice(0, 8).join(NL) || null
}

// What happened, for the note after IV Studio restarts: from comfy-updates.json's record.
export function outcome(record) {
  const results = record?.results || []
  const count = (s) => results.filter((r) => r.status === s && r.pack !== 'comfyui').length
  const core = results.find((r) => r.pack === 'comfyui')
  const iv = record?.ivPacks || []
  const failed = [...results, ...iv].filter((r) => r.status === 'failed').map((r) => r.pack)
  const bits = []
  if (record?.comfyuiBefore && record?.comfyuiAfter && record.comfyuiBefore !== record.comfyuiAfter) bits.push(`ComfyUI ${record.comfyuiBefore} → ${record.comfyuiAfter}`)
  else if (core?.status === 'current') bits.push('ComfyUI was already current')
  const updated = count('updated')
  if (updated) bits.push(`${updated} node pack${updated > 1 ? 's' : ''} updated`)
  const added = iv.filter((r) => r.status === 'added').length
  if (added) bits.push(`${added} of IV Studio’s node pack${added > 1 ? 's' : ''} added`)
  return {
    ok: !failed.length,
    failed,
    text: `${bits.join(', ') || 'Nothing needed updating'}.${failed.length ? ` Didn’t update: ${failed.join(', ')}.` : ''} Undo it in Settings → ComfyUI updates.`
  }
}

// ---------- ComfyUI updates, checked by IV Studio itself ----------
// One check of this PC's ComfyUI and its node packs (Studio.comfyUpdates) for Settings → ComfyUI updates, Setup's
// pill, the sidebar's chip and IV Studio's own update pop-up. tick(), every TICK_MS in the app, checks a little after
// launch (FIRST_CHECK_MS) and then every 12 hours, and again after an update or undo (by the window or an agent),
// but only when the switch is on and ComfyUI is on this PC, answering and idle. The last answer is kept in
// comfy-check.json, so the card shows it at once. test/comfy-check.mjs runs it with stand-ins.
export const CHECK_EVERY_MS = 12 * 60 * 60 * 1000
export const FIRST_CHECK_MS = 2 * 60 * 1000
export const TICK_MS = 15 * 60 * 1000
export const checkPath = (dataDir) => path.join(dataDir, 'comfy-check.json')
const CLOUD = { kind: 'unavailable', reason: 'cloud', text: 'Your renders run on a cloud ComfyUI, which IV Studio doesn’t update from here.' }
const DOWN = { kind: 'unavailable', reason: 'down', text: 'ComfyUI isn’t running, so it can’t be checked. Start it to update it too.' }

export class ComfyChecker {
  // studio: Studio (comfyUpdates, comfy.remote, comfy.url); comfyUp(url, ms); isLocal(url); launcher() and folder():
  // the person's ComfyUI launcher and folder; idle(): nothing rendering or queued on ComfyUI; auto(): the switch in
  // Settings → ComfyUI updates; dataDir: where comfy-check.json (and comfy-updates.json) live; onChange(view).
  constructor({ studio, comfyUp, isLocal, launcher = () => null, folder = () => null, idle = async () => true, auto = () => true, dataDir = null, now = () => Date.now(), onChange = () => {} }) {
    Object.assign(this, { studio, comfyUp, isLocal, launcher, folder, idle, auto, dataDir, now, onChange })
    this.state = { status: 'idle', summary: null, error: null, at: null, ...this.load() }
    if (this.state.status === 'checking') this.state.status = 'idle'
    this.checking = null
    this.held = 0
  }

  load() {
    if (!this.dataDir) return {}
    try {
      const { status, summary, error, at } = JSON.parse(fs.readFileSync(checkPath(this.dataDir), 'utf8'))
      return { status, summary, error, at }
    } catch {
      return {}
    }
  }

  // What the window shows: the last check, the switch, and the last update (for Undo).
  view() {
    const r = this.dataDir ? readRecord(this.dataDir) : null
    const last = r?.snapshot ? { at: r.at, undoneAt: r.undoneAt || null, restorePending: !!r.restorePending } : null
    return { ...this.state, auto: this.auto() !== false, last }
  }

  set(patch) {
    this.state = { ...this.state, ...patch }
    if (this.dataDir && this.state.status !== 'checking') {
      try {
        fs.mkdirSync(this.dataDir, { recursive: true })
        fs.writeFileSync(checkPath(this.dataDir), JSON.stringify(this.state, null, 2))
      } catch {}
    }
    this.onChange(this.view())
    return this.state
  }

  // Checks now (force), or answers the last check when it found something and is younger than maxAgeMs. Never
  // throws: a ComfyUI that can't be checked is 'unavailable' (summary.reason) or 'error'. Two at once share one.
  check({ force = false, maxAgeMs = null } = {}) {
    if (this.checking) return this.checking
    const s = this.state
    if (!force && s.status === 'done' && s.at && (maxAgeMs == null || this.now() - Date.parse(s.at) < maxAgeMs)) return Promise.resolve(s)
    this.checking = (async () => {
      this.set({ status: 'checking', error: null })
      const at = new Date(this.now()).toISOString()
      const comfy = this.studio.comfy
      if (comfy.remote || !this.isLocal(comfy.url)) return this.set({ status: 'unavailable', summary: CLOUD, at })
      if (!(await this.comfyUp(comfy.url, 3000).catch(() => false))) return this.set({ status: 'unavailable', summary: DOWN, at })
      try {
        const info = await this.studio.comfyUpdates({ launcher: this.launcher(), folder: this.folder() })
        const summary = summarize(info)
        return this.set({ status: summary.kind === 'unavailable' ? 'unavailable' : 'done', summary, error: null, at })
      } catch (err) {
        return this.set({ status: 'error', error: err.message, summary: null, at })
      }
    })().finally(() => {
      this.checking = null
      this.onChange(this.view())
    })
    return this.checking
  }

  // An update or undo ran (here or through an agent) after the last check, so its answer is out of date.
  stale() {
    const r = this.dataDir ? readRecord(this.dataDir) : null
    const t = Math.max(Date.parse(r?.at || 0) || 0, Date.parse(r?.undoneAt || 0) || 0)
    return !!this.state.at && t > Date.parse(this.state.at)
  }

  // Is a check due? Never checked, out of date, 12 hours old, ComfyUI was off at the last check (tick only gets here
  // once it's answering), or the last check failed over an hour ago.
  due() {
    const s = this.state
    if (!s.at || this.stale()) return true
    const age = this.now() - Date.parse(s.at)
    if (s.status === 'unavailable' && s.summary?.reason === 'down') return true
    if (s.status === 'unavailable' && s.summary?.reason === 'cloud') return true // the person may have switched back to this PC
    if (s.status === 'error') return age >= 60 * 60 * 1000
    return age >= CHECK_EVERY_MS
  }

  // The timer's call: checks only when it's due, switched on, nothing else is running here (hold), and ComfyUI is on
  // this PC, answering and idle. Changes nothing otherwise, so a ComfyUI that's off doesn't wipe the last answer.
  async tick() {
    if (this.auto() === false || this.checking || this.held || !this.due()) return null
    const comfy = this.studio.comfy
    if (comfy.remote || !this.isLocal(comfy.url)) return null
    if (!(await this.comfyUp(comfy.url, 3000).catch(() => false))) return null
    if (!(await this.idle().catch(() => false))) return null
    return this.check({ force: true })
  }

  // While an update or undo runs, the timer leaves ComfyUI alone.
  async hold(fn) {
    this.held++
    try {
      return await fn()
    } finally {
      this.held--
    }
  }
}

export class AppUpdate {
  // studio: Studio (comfyUpdates, updateComfy, comfy.remote, comfy.url); launcher() and folder(): the person's
  // ComfyUI launcher and folder (settings); comfyUp(url): is ComfyUI answering; isLocal(url); busy(): what this
  // process is doing that a restart would stop (['an edit is exporting', ...]); install(): restart into the new
  // version; dataDir: where comfy-updates.json lives; onChange(state): tell the window. checker: the app's
  // ComfyChecker, so the pop-up's check is the same one the card shows (one is made when none is given);
  // restartComfy: the app's Restart ComfyUI, for the update (Studio.updateComfy).
  constructor({ studio, launcher = () => null, folder = () => null, comfyUp, isLocal, busy = () => [], install, dataDir, onChange = () => {}, checker = null, restartComfy = null }) {
    Object.assign(this, { studio, launcher, folder, comfyUp, isLocal, busy, install, dataDir, onChange, restartComfy })
    this.checker = checker || new ComfyChecker({ studio, comfyUp, isLocal, launcher, folder })
    this.state = { status: 'idle', forVersion: null, summary: null, error: null, at: null }
    this.checking = null
  }

  set(patch) {
    this.state = { ...this.state, ...patch }
    this.onChange(this.state)
    return this.state
  }

  // Checks ComfyUI for the pop-up (once per IV Studio version; again when asked, or when the last check is over an
  // hour old). Never throws: a ComfyUI that can't be checked is 'unavailable' with the reason.
  check({ version = null, force = false } = {}) {
    // "ComfyUI isn't running" is never kept: the first check runs as the update finishes downloading, often while
    // ComfyUI is still starting with IV Studio, and the pop-up kept saying so for an hour once it was ready (#101)
    const down = this.state.status === 'unavailable' && this.state.summary?.reason === 'down'
    const fresh = !down && this.state.at && Date.now() - Date.parse(this.state.at) < 60 * 60 * 1000
    if (this.checking) return this.checking
    if (!force && fresh && this.state.forVersion === version && ['done', 'unavailable'].includes(this.state.status)) return Promise.resolve(this.state)
    this.set({ status: 'checking', forVersion: version, error: null })
    // the shared check (ComfyChecker), fresh each time the pop-up decides to look
    this.checking = this.checker
      .check({ force: true })
      .then((s) => this.set({ status: s.status, summary: s.summary, error: s.error || null, at: s.at, forVersion: version }))
      .finally(() => (this.checking = null))
    return this.checking
  }

  // The pop-up's choice. withComfy: update ComfyUI and every node pack first (a snapshot, then Manager, then a
  // ComfyUI restart; Studio.updateComfy), and restart into IV Studio's new version only when that worked. A ComfyUI
  // that's rendering, or a Manager that's busy, stops it before anything changes.
  async run({ withComfy = false, version = null, onProgress = () => {} } = {}) {
    const waits = this.busy()
    if (waits.length) throw new Error(`Update when it's done: ${waits.join(' and ')}.`)
    if (withComfy) {
      onProgress({ phase: 'starting' })
      const record = await this.checker.hold(() => this.studio.updateComfy({ folder: this.folder(), launcher: this.launcher(), onProgress, restartComfy: this.restartComfy }))
      // remembered, so IV Studio says what happened once it has restarted
      writeRecord(this.dataDir, { ...readRecord(this.dataDir), fromAppUpdate: version, announced: false })
      onProgress({ phase: 'installing', outcome: outcome(record) })
    } else onProgress({ phase: 'installing' })
    await this.install()
    return { installing: true }
  }

  // After the restart: what the ComfyUI update did, once (then it's marked as told).
  notice() {
    const record = readRecord(this.dataDir)
    if (!record?.fromAppUpdate || record.announced) return null
    writeRecord(this.dataDir, { ...record, announced: true })
    return { version: record.fromAppUpdate, ...outcome(record) }
  }
}
