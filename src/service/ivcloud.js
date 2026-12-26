// IV Cloud: IV's own GPUs, paid with IV Cloud credits from the person's IVAI account, with no RunPod, Modal or Comfy
// account of their own. Two parts:
//   IvCloudApi: the HTTP client for the IV Cloud API (plans, account, prices, uploads, jobs, billing, device sign-in).
//   IvCloudComfy: a Comfy (comfy.js) that renders through it, so Studio sends, follows and collects IV Cloud renders
//   the way it does a ComfyUI's: submit gives a job id as the prompt id, queue and history answer in ComfyUI's shapes.
// The sign-in token goes only to the IV Cloud API. Uploads and finished files move through short-lived signed Storage
// links, which carry their own permission, so those requests never get the token.
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Comfy } from './comfy.js'
import { cleanFolder } from './paths.js'
import { checkLocalOnly } from './localonly.js'
import { savesOf } from './volumerescue.js'
import { noComfyCreditsOnIvCloud, noOwnLorasOnIvCloud, ownModelsIn } from './ivcloudgates.js'

export const IVCLOUD_API = 'https://utajiwjbzrpwjtbcsnly.supabase.co/functions/v1/iv-cloud-api/v1'

// The API's error codes, in words for the person
const SENTENCES = {
  sign_in_required: 'Sign in to IV Cloud again on the Cloud page.',
  insufficient_credits: "You're out of IV Cloud credits. Add credits on the Cloud page.",
  account_suspended: "Your IV Cloud account is on hold, so it can't start renders. Get in touch with Infinite Variance.",
  jobs_paused: "IV Cloud isn't taking new renders right now.",
  service_busy: 'IV Cloud is busy right now. Try again in a few minutes.',
  prompt_rejected: "IV Cloud won't render this prompt.",
  checkout_closed: 'Buying IV Cloud credits is closed for now.',
  billing_not_configured: 'Buying IV Cloud credits is closed for now.',
  no_billing_account: 'There is no IV Cloud billing to manage yet. Add credits first.',
  upload_too_large: 'That file is too big for IV Cloud.',
  too_many_pending_uploads: 'IV Cloud has too many unfinished uploads from you. Try again in a few minutes.',
  code_expired: 'That sign-in code ran out. Start signing in again.',
  code_used: 'That sign-in code was already used. Start signing in again.',
  code_unknown: "IV Cloud doesn't know that sign-in code. Start signing in again."
}

export class IvCloudError extends Error {
  constructor(code, { status = null, problems = null, detail = null, message = null } = {}) {
    super(message || ivCloudSentence(code, problems, status))
    this.name = 'IvCloudError'
    this.code = code
    this.status = status
    if (problems) this.problems = problems
    if (detail) this.detail = detail
  }
}

function ivCloudSentence(code, problems, status) {
  if (code === 'graph_rejected') {
    const list = (problems || []).map(String).filter(Boolean)
    return list.length ? `IV Cloud can't run this: ${list.slice(0, 8).join('; ')}${list.length > 8 ? ` (and ${list.length - 8} more)` : ''}.` : "IV Cloud can't run this."
  }
  return SENTENCES[code] || `IV Cloud answered ${code || 'with an error'}${status ? ` (${status})` : ''}.`
}

const UPLOAD_FRESH_MS = 5 * 86400e3
// What kind of upload a file is, from its extension (the API's kinds)
const KINDS = {
  image: /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i,
  video: /\.(mp4|mov|webm|mkv|avi|m4v)$/i,
  audio: /\.(wav|mp3|flac|ogg|m4a|aac|opus)$/i,
  lora: /\.(safetensors)$/i
}
export function uploadKind(file) {
  return Object.entries(KINDS).find(([, rx]) => rx.test(file))?.[0] || 'other'
}
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4' }
const contentType = (file) => TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream'

export class IvCloudApi {
  // fetchImpl: for tests. Without one, the process's fetch is looked up on each call, so Local only (localonly.js,
  // which wraps it) always applies.
  constructor({ base = IVCLOUD_API, token = null, fetchImpl = null } = {}) {
    this.base = String(base).replace(/\/$/, '')
    this.token = token
    this.fetchImpl = fetchImpl
    // object_info answers kept with their ETag (the API answers 304 while they're current)
    this.etags = new Map()
  }

  fetch(url, opts) {
    return (this.fetchImpl || globalThis.fetch)(url, opts)
  }

  // A call to the IV Cloud API (the only requests that carry the token). Errors become IvCloudError; a request that
  // got no answer keeps its own error (no status), so callers can tell "refused" from "may have arrived".
  async request(route, { method = 'GET', json, timeout = 30000, headers = {}, raw = false } = {}) {
    const res = await this.fetch(this.base + route, {
      method,
      signal: AbortSignal.timeout(timeout),
      headers: { ...headers, ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
      body: json !== undefined ? JSON.stringify(json) : undefined
    })
    if (raw) return res
    const text = await res.text()
    let body = null
    try {
      body = text ? JSON.parse(text) : {}
    } catch {
      body = null
    }
    if (!res.ok) throw new IvCloudError(body?.error || `http_${res.status}`, { status: res.status, problems: body?.problems, detail: body?.detail })
    if (body === null) throw new IvCloudError('bad_answer', { status: res.status, message: `IV Cloud sent an answer IV Studio can't read (${route}).` })
    return body
  }

  plans = () => this.request('/plans')
  me = () => this.request('/me')
  price = (estimateSeconds) => this.request('/price', { method: 'POST', json: { estimate_seconds: estimateSeconds } })
  systemStats = () => this.request('/system_stats', { timeout: 20000 })

  // ComfyUI's object_info shape, cut to what IV Cloud runs; kept with its ETag, so a repeat costs a 304.
  async objectInfo(cls) {
    const route = cls ? `/object_info/${encodeURIComponent(cls)}` : '/object_info'
    const kept = this.etags.get(route)
    const res = await this.request(route, { raw: true, timeout: 60000, headers: kept ? { 'If-None-Match': kept.etag } : {} })
    if (res.status === 304 && kept) return kept.body
    const text = await res.text()
    let body = null
    try {
      body = text ? JSON.parse(text) : {}
    } catch {}
    if (!res.ok) throw new IvCloudError(body?.error || `http_${res.status}`, { status: res.status })
    if (body === null) throw new IvCloudError('bad_answer', { status: res.status, message: "IV Cloud sent a node list IV Studio can't read." })
    const etag = res.headers.get('etag')
    if (etag) this.etags.set(route, { etag, body })
    return body
  }

  // Puts a file in IV Cloud's storage for a job: its hash, a signed upload link, the bytes (sent to that link without
  // the token), then the API checks it arrived. { id, sha256 }
  async uploadFile(filePath, kind = uploadKind(filePath)) {
    const data = fs.readFileSync(filePath)
    const sha256 = createHash('sha256').update(data).digest('hex')
    const type = contentType(filePath)
    const up = await this.request('/uploads', { method: 'POST', json: { kind, name: path.basename(filePath), bytes: data.length, sha256, content_type: type } })
    if (!up?.upload_id || !up?.upload_url) throw new IvCloudError('bad_answer', { message: "IV Cloud didn't give an upload link." })
    const put = await this.fetch(up.upload_url, { method: 'PUT', headers: { 'Content-Type': type, 'x-upsert': 'false' }, body: data, signal: AbortSignal.timeout(600000) })
    put.body?.cancel?.().catch(() => {})
    if (!put.ok) throw new IvCloudError('upload_failed', { status: put.status, message: `Uploading ${path.basename(filePath)} to IV Cloud failed (${put.status}).` })
    await this.request(`/uploads/${encodeURIComponent(up.upload_id)}/complete`, { method: 'POST', json: {} })
    return { id: up.upload_id, sha256 }
  }

  // inputs: [{ id or upload_id, path }], path as the graph names the file (e.g. "iv_studio/pic.png")
  createJob = ({ idempotencyKey, graph, inputs = [], estimateSeconds, label = null }) =>
    this.request('/jobs', {
      method: 'POST',
      timeout: 60000,
      json: { idempotency_key: idempotencyKey, graph, inputs: inputs.map((i) => ({ upload_id: i.upload_id || i.id, path: i.path })), estimate_seconds: estimateSeconds, ...(label ? { label } : {}) }
    })
  job = (id) => this.request(`/jobs/${encodeURIComponent(id)}`)
  async jobs() {
    const r = await this.request('/jobs')
    return Array.isArray(r) ? r : r?.jobs || []
  }
  cancel = (id) => this.request(`/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', json: {} })
  report = (id, reason) => this.request(`/jobs/${encodeURIComponent(id)}/report`, { method: 'POST', json: { reason: String(reason || '').slice(0, 500) } })
  checkout = (planId) => this.request('/checkout', { method: 'POST', json: { plan_id: planId } })
  portal = () => this.request('/portal', { method: 'POST', json: {} })

  // Device sign-in (plan Task B2): a code the person approves on infinitevariance.ai.
  deviceStart = (name) => this.request('/device/start', { method: 'POST', json: { device_name: String(name || 'IV Studio').slice(0, 100) } })
  // { token, email } once approved; { pending: true } while waiting ({ pending: true, slowDown: true } when asked too
  // often); { expired: true, code } once the code ran out or was already used.
  async deviceToken(deviceCode) {
    try {
      return await this.request('/device/token', { method: 'POST', json: { device_code: deviceCode } })
    } catch (err) {
      if (err.code === 'authorization_pending') return { pending: true }
      if (err.code === 'slow_down') return { pending: true, slowDown: true }
      // the code ran out or was used: stop asking, the person starts again
      if (err.code === 'code_expired' || err.code === 'code_used') return { expired: true, code: err.code }
      throw err
    }
  }
  // Signs this PC out (its token stops working), then forgets the token.
  async signOut() {
    if (this.token) await this.request('/devices/current', { method: 'DELETE' })
    this.token = null
    return true
  }
}

// ComfyUI's history status for a finished, failed or cancelled IV Cloud job, as Studio.settleJob reads it
const RUNNING = new Set(['queued', 'dispatching', 'running'])
const errText = (e) => (typeof e === 'string' ? e : e?.exception_message || e?.message || JSON.stringify(e))
const ms = (t) => (t ? Date.parse(t) : NaN)
// a signed link is good for an hour; one older than this is asked for again
export const URL_REFRESH_MS = 50 * 60 * 1000
// how long a send that may have arrived keeps its idempotency key for a retry of the same graph
const MAYBE_MS = 24 * 3600 * 1000

export class IvCloudComfy extends Comfy {
  constructor(api, clientId = 'iv-studio') {
    super(api.base, clientId, null, null)
    this.api = api
    // Studio: (graph, { extra, plan }) => seconds this graph should take (timing.js), for the hold. 600 when not set.
    this.estimator = null
    // ({ price, estimateSeconds, label, kind }) => { approvedCredits }: the app's question before a run sent without an OK
    // (src/main/ivcloudspend.js). Not set: such a run refuses with needs_confirm.
    this.askSpend = null
    // saved path ("iv_studio/pic.png") -> { id, sha256 } for files uploaded to IV Cloud
    this.uploads = new Map()
    // signed links of finished files: `${job}\n${subfolder}/${filename}` -> { url, at }; and name -> latest job
    this.urls = new Map()
    this.byName = new Map()
    // graph fingerprint -> { key, at } for sends that may have arrived (err.sendState 'maybe')
    this.maybe = new Map()
  }

  get remote() {
    return true
  }
  get hosted() {
    return false
  }
  get ownCloud() {
    return false
  }
  get ivCloud() {
    return true
  }
  async posix() {
    return true
  }
  async rocmWindows() {
    return false
  }
  // IV Cloud manages its own GPUs and keeps its own job list
  async freeMemory() {}
  async deleteHistory() {}
  // The token is only ever added by IvCloudApi, for the API itself: anything fetched with these headers (signed file
  // links) goes without it.
  headers(extra = {}) {
    return { ...extra }
  }
  // Nothing reaches the API through ComfyUI's routes
  async req(route) {
    throw Object.assign(new Error(`IV Cloud doesn't offer ComfyUI's ${String(route).split('?')[0]}. Use this PC or your own cloud for this.`), { code: 'ivcloud_unsupported' })
  }

  systemStats = () => this.api.systemStats()
  objectInfo = (cls) => this.api.objectInfo(cls)
  realObjectInfo = (cls) => this.api.objectInfo(cls)

  // This account's queued and running IV Cloud jobs in ComfyUI's queue shape, oldest first
  queue = async () => {
    const list = await this.api.jobs()
    const queue_running = []
    const queue_pending = []
    const oldest = [...list].sort((a, b) => (ms(a.created_at) || 0) - (ms(b.created_at) || 0))
    oldest.forEach((j, n) => {
      const item = [n, j.id, {}, { client_id: this.clientId }]
      if (j.status === 'queued') queue_pending.push(item)
      else if (j.status === 'dispatching' || j.status === 'running') queue_running.push(item)
    })
    return { queue_running, queue_pending }
  }

  // {} while the job waits or runs (or IV Cloud doesn't know it); its ComfyUI history entry once it has ended
  history = async (id) => {
    let job
    try {
      job = await this.api.job(id)
    } catch (err) {
      if (err.status === 404) return {}
      throw err
    }
    if (!job || RUNNING.has(job.status)) return {}
    this.remember(job)
    const outputs = this.tagged(job)
    const gpu = job.gpu_class ? { gpu: job.gpu_class } : {}
    const start = ms(job.started_at)
    const end = ms(job.finished_at) || Date.now()
    const times = Number.isFinite(start) ? [['execution_start', { prompt_id: id, timestamp: start }]] : []
    if (job.status === 'finished') return { [id]: { outputs, status: { status_str: 'success', completed: true, ...gpu, messages: [...times, ...(times.length ? [['execution_success', { prompt_id: id, timestamp: end }]] : [])] } } }
    if (job.status === 'cancelled') return { [id]: { outputs, status: { status_str: 'error', completed: false, messages: [...times, ['execution_interrupted', { prompt_id: id, node_id: null, node_type: null, executed: [], timestamp: end }]] } } }
    const why = (job.errors || []).map(errText).filter(Boolean).join('; ') || 'The render failed on IV Cloud.'
    return { [id]: { outputs, status: { status_str: 'error', completed: false, messages: [...times, ['execution_error', { prompt_id: id, node_id: null, node_type: 'IV Cloud', exception_message: why, timestamp: end }]] } } }
  }

  // The job's ComfyUI outputs, each file marked with its job so viewUrl finds the right signed link
  tagged(job) {
    const outputs = JSON.parse(JSON.stringify(job.comfy_outputs || {}))
    for (const node of Object.values(outputs))
      for (const list of Object.values(node || {})) if (Array.isArray(list)) for (const f of list) if (f && typeof f === 'object' && f.filename) f.ivcJob = job.id
    return outputs
  }

  remember(job) {
    const at = Date.now()
    for (const o of job.outputs || []) {
      if (!o?.url || !o.filename) continue
      const name = `${o.subfolder || ''}/${o.filename}`
      this.urls.set(`${job.id}\n${name}`, { url: o.url, at })
      this.byName.set(name, job.id)
      this.byName.set(`/${o.filename}`, job.id)
    }
  }

  linkFor(file) {
    const name = `${file?.subfolder || ''}/${file?.filename}`
    const job = file?.ivcJob || this.byName.get(name) || this.byName.get(`/${file?.filename}`)
    if (!job) return { job: null, hit: null }
    const hit = this.urls.get(`${job}\n${name}`) || [...this.urls.entries()].find(([k]) => k.startsWith(`${job}\n`) && k.endsWith(`/${file.filename}`))?.[1] || null
    return { job, hit }
  }

  // A finished file's signed link, asked for again when it is older than 50 minutes. null when IV Cloud has no such file.
  async signedUrl(file) {
    const { job, hit } = this.linkFor(file)
    if (hit && Date.now() - hit.at < URL_REFRESH_MS) return hit.url
    if (!job) return null
    try {
      this.remember(await this.api.job(job))
    } catch {
      return hit?.url || null
    }
    return this.linkFor({ ...file, ivcJob: job }).hit?.url || null
  }

  // A ComfyUI-shaped address that never runs out: <IV Cloud's host>/view?filename=...&subfolder=...&type=...&ivc_job=...
  // Jobs keep it and the window turns it into ivmedia://view/?... (renderer media.js) like any ComfyUI's; the main
  // process then gets a fresh signed link for it (fetchView). Fetched as it is, it reaches nothing and carries no token.
  viewUrl(file) {
    const job = file?.ivcJob || this.linkFor(file).job
    const q = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output', ...(job ? { ivc_job: job } : {}) })
    return `${new URL(this.url).origin}/view?${q}`
  }

  // The file a viewUrl (or its ?query alone) names
  fileOf(urlOrSearch) {
    const s = String(urlOrSearch || '')
    const q = new URLSearchParams(s.includes('?') ? s.slice(s.indexOf('?') + 1) : s)
    return { filename: q.get('filename') || '', subfolder: q.get('subfolder') || '', type: q.get('type') || 'output', ...(q.get('ivc_job') ? { ivcJob: q.get('ivc_job') } : {}) }
  }

  // A finished file's bytes through a fresh signed link (never the token): for the window's ivmedia:// protocol and
  // downloads. headers: only Range is passed on. A Response; 404 when IV Cloud has no such file.
  async fetchView(urlOrSearch, headers = {}) {
    const url = await this.signedUrl(this.fileOf(urlOrSearch))
    if (!url) return new Response('Not found', { status: 404 })
    const range = headers.Range || headers.range
    return this.api.fetch(url, { headers: range ? { Range: range } : {} })
  }

  // Whether IV Cloud has a finished file, without downloading it: { mtime } or null (volumerescue.js)
  async lookFile(file) {
    try {
      const url = await this.signedUrl(file)
      if (!url) return null
      const res = await this.api.fetch(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(15000) })
      res.body?.cancel?.().catch(() => {})
      if (res.status !== 200 && res.status !== 206) return null
      const lm = res.headers.get('last-modified')
      return { mtime: lm ? new Date(lm) : null }
    } catch {
      return null
    }
  }

  // Uploads a file for the next job and returns the path a ComfyUI would have given it ("iv_studio/<name>"); the
  // upload is sent with the job whose graph names that path.
  async upload(filePath, subfolder = 'iv_studio') {
    checkLocalOnly('IV Cloud')
    if (this.fitter) filePath = await this.fitter(filePath)
    const into = cleanFolder(this.folders.input)
    if (into) subfolder = `${into}/${subfolder}`
    const saved = `${subfolder ? `${subfolder}/` : ''}${path.basename(filePath)}`
    const up = await this.api.uploadFile(filePath, uploadKind(filePath))
    this.uploads.set(saved, { ...up, file: filePath, at: Date.now() })
    return saved
  }

  // The remembered uploads this graph names: exactly, or inside a JSON list of media (as the API's graph check reads)
  inputsFor(prompt) {
    const strings = []
    for (const node of Object.values(prompt || {})) for (const v of Object.values(node?.inputs || {})) if (typeof v === 'string') strings.push(v)
    const out = []
    for (const [p, up] of this.uploads) {
      const named = strings.some((s) => s === p || (/^\s*[[{]/.test(s) && s.includes(JSON.stringify(p))))
      if (named) out.push({ upload_id: up.id, path: p })
    }
    return out
  }

  // IV Cloud deletes an upload 7 days after a render last used it. An app left open that long sends the file again.
  async freshenUploads(prompt) {
    for (const { path: saved } of this.inputsFor(prompt)) {
      const up = this.uploads.get(saved)
      if (!up?.file || Date.now() - up.at < UPLOAD_FRESH_MS || !fs.existsSync(up.file)) continue
      this.uploads.set(saved, { ...(await this.api.uploadFile(up.file, uploadKind(up.file))), file: up.file, at: Date.now() })
    }
  }

  // VHS_LoadVideoPath reads a file on the machine ComfyUI runs on: a video on this PC, named directly or through a
  // PrimitiveString, is uploaded and read by VHS_LoadVideo as an input instead. Paths that aren't files here stay
  // (IV Cloud's graph check answers for them).
  async uploadVideoPaths(prompt) {
    const local = (v) => typeof v === 'string' && path.isAbsolute(v) && fs.existsSync(v) && fs.statSync(v).isFile()
    const sent = new Map()
    const up = async (file) => {
      if (!sent.has(file)) sent.set(file, await this.upload(file, 'iv_studio/sources'))
      return sent.get(file)
    }
    for (const node of Object.values(prompt || {})) {
      if (node?.class_type !== 'VHS_LoadVideoPath') continue
      let v = node.inputs?.video
      if (Array.isArray(v) && prompt[v[0]]?.class_type === 'PrimitiveString') v = prompt[v[0]].inputs?.value
      if (!local(v)) continue
      node.class_type = 'VHS_LoadVideo'
      node.inputs.video = await up(v)
    }
  }

  // The person's own LoRAs and RefMods wait for IV Cloud to take them (server Task B6): a graph that loads one refuses
  // before anything is priced or sent. IV Cloud's own LoRAs (its LoRA loaders list them) run, and IV Studio's own
  // (stockModels, set by Studio from models.json) are left to IV Cloud's graph check.
  async checkOwnModels(prompt) {
    const graph = Object.values(prompt || {})
    if (!graph.some((n) => /Lora|RefMod/i.test(String(n?.class_type || '')))) return
    const listed = []
    for (const cls of ['LoraLoaderModelOnly', 'LoraLoader']) {
      try {
        const spec = (await this.objectInfo(cls))?.[cls]?.input?.required?.lora_name
        listed.push(...((Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options) || []))
      } catch {}
    }
    const own = ownModelsIn(prompt, listed, this.stockModels)
    if (own.refmods || own.loras.length) noOwnLorasOnIvCloud(this)
  }

  // spend: the person's OK for this run ({ approvedCredits }), checked against what IV Cloud would hold for it.
  // plan: { kind, plan } of the job this is (Studio.sendNow), for the estimator.
  async submit(prompt, extra = {}, { spend = null, plan = null } = {}) {
    checkLocalOnly('IV Cloud')
    if (extra?.api_key_comfy_org) noComfyCreditsOnIvCloud(this)
    // a video this PC's ComfyUI would read by its path goes up with the job instead (enhance, retake, a cut-out...)
    await this.uploadVideoPaths(prompt)
    await this.prepareGraph(prompt, extra)
    await this.checkOwnModels(prompt)
    await this.freshenUploads(prompt)
    const inputs = this.inputsFor(prompt)
    const guess = Number(await this.estimator?.(prompt, { extra, plan }))
    const estimateSeconds = Number.isFinite(guess) && guess > 0 ? Math.round(guess) : 600
    const price = await this.api.price(estimateSeconds)
    const label = String(extra?.iv_studio?.label || extra?.iv_studio?.kind || '').slice(0, 200) || null
    // no OK given with the run (a queue item carries its own): the app asks now, once, with IV Cloud's price
    // (src/main/ivcloudspend.js: the window, or the spending limit for a run nobody is watching)
    if (!spend && this.askSpend) spend = await this.askSpend({ price, estimateSeconds, label, kind: extra?.iv_studio?.kind || null })
    checkCredits(price, spend)
    // the same graph sent again after a send that may have arrived keeps its key, so IV Cloud makes no second job
    const print = createHash('sha256').update(JSON.stringify({ prompt, inputs, label })).digest('hex')
    for (const [k, v] of this.maybe) if (Date.now() - v.at > MAYBE_MS) this.maybe.delete(k)
    const key = this.maybe.get(print)?.key || randomUUID()
    let job
    try {
      job = await this.api.createJob({ idempotencyKey: key, graph: prompt, inputs, estimateSeconds, label })
    } catch (err) {
      // IV Cloud refusing it (a 4xx) started nothing; no answer or a server error may have made the job
      if (!(err.status >= 400 && err.status < 500)) {
        err.sendState = 'maybe'
        err.idempotencyKey = key
        this.maybe.set(print, { key, at: Date.now() })
      } else this.maybe.delete(print)
      throw err
    }
    this.maybe.delete(print)
    if (!job?.id) throw Object.assign(new Error("IV Cloud didn't say which render it started."), { sendState: 'maybe' })
    this.lastSaves = { promptId: job.id, saves: savesOf(prompt) }
    // credits, not dollars: the Library's dollar cost stays empty for IV Cloud runs
    this.lastPrice = null
    this.lastHold = { credits: job.hold_credits ?? price.hold_credits, estimateSeconds }
    return job.id
  }

  // Cancels only this job: a queued one ends now with its hold returned; a running one stops and is charged its seconds.
  async cancel(promptId) {
    const job = await this.api.cancel(promptId)
    if (job?.status === 'cancelled') return 'removed from queue'
    if (job?.cancel_requested && RUNNING.has(job.status)) return 'interrupted'
    return 'not queued'
  }
}

// The person's OK for an IV Cloud run: at least the credits IV Cloud would hold for it
export function checkCredits(price, spend) {
  const hold = Number(price?.hold_credits)
  if (!Number.isFinite(hold) || hold <= 0) throw new IvCloudError('bad_answer', { message: "IV Cloud didn't say what this would cost." })
  const agreed = Number(spend?.approvedCredits)
  if (!spend) throw Object.assign(new Error(`This renders on IV Cloud (up to ${hold} credits held). Confirm the price before running it.`), { code: 'needs_confirm', price })
  if (!(agreed >= hold)) throw Object.assign(new Error(`This holds up to ${hold} IV Cloud credits; only ${Number.isFinite(agreed) ? agreed : 0} were agreed to.`), { code: 'needs_confirm', price })
  return true
}
