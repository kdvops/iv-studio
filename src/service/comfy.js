// Minimal ComfyUI HTTP client: prompt submission, history, queue, targeted interrupt, uploads, schemas.
import fs from 'node:fs'
import path from 'node:path'
import { cleanFolder, outputsUnder } from './paths.js'
import { freeBeforeRender, rocmWindows } from './amdcrash.js'
import { checkSpend, infoFor, priceGraph } from './pricing.js'
import { posixModelNames } from './remote.js'
import { checkH3Terms } from './terms.js'
import { savesOf } from './volumerescue.js'
import { checkLocalOnly } from './localonly.js'

// Which MiniMax H3 model a graph loads: 'image' (H3 Image's diffusion model), 'video' (H3, its distills and LoRA
// builds) or null. Read from the diffusion model loaders' file names (UNETLoader and the like), so the text encoder and
// VAEs, which H3 Image and H3 video share in part, don't count.
export function h3Kind(prompt) {
  let kind = null
  for (const node of Object.values(prompt || {})) {
    const cls = String(node?.class_type || '')
    if (!/unet|diffusion|gguf/i.test(cls)) continue
    for (const v of Object.values(node?.inputs || {})) {
      if (typeof v !== 'string' || !/minimax[ _-]?h3|(^|[\\/])MiniMax H3[\\/]/i.test(v)) continue
      if (/minimax[ _-]?h3[ _-]?image/i.test(v)) kind ||= 'image'
      else return 'video'
    }
  }
  return kind
}
// the H3 model last sent to each ComfyUI address (Comfy.freeOnH3Switch)
const lastH3 = new Map()

export class Comfy {
  // token: a cloud ComfyUI sits behind IV Studio's gate (resources/cloud/gate.py), which wants it as a
  // Bearer header. A local ComfyUI has none.
  // apiKey: Comfy Cloud (cloud.comfy.org), Comfy's own hosted ComfyUI: the person's API key from
  // platform.comfy.org, sent as X-API-Key, with url COMFY_CLOUD (its routes are ComfyUI's under /api).
  // folders: where in ComfyUI's output what it saves goes, and where in input what it uploads goes
  // (Settings -> Folders; see comfyFolders). '' = as the graph says.
  constructor(url = 'http://127.0.0.1:8188', clientId = 'iv-studio', token = null, apiKey = null) {
    this.url = url.replace(/\/$/, '')
    this.clientId = clientId
    this.token = token
    this.apiKey = apiKey
    this.folders = { output: '', input: '' }
    // RunPod (runpod.js): async () => the address of a pod started because the last one shut itself off,
    // or null when the current one is fine. Called once when a request can't reach the cloud.
    this.waker = null
    // Studio: async () => { IV Studio's model file: the version this ComfyUI has } (setup.js modelFileMap), so a
    // ComfyUI set up from ComfyUI's own templates (an fp8 or NVFP4 build) renders without the exact files.
    this.fileMapper = null
    this.fileMap = null
    // The person's own cloud (Modal, RunPod): a CloudPrep (cloudprep.js), set by the app. It answers model lists
    // without waking the GPU and puts a graph's models and LoRAs in the cloud's storage before it's queued.
    this.prep = null
    // Studio: async (file) => the file to upload in its place when it's over ComfyUI's upload limit (uploadfit.js)
    this.fitter = null
    // Studio: () => whether the AMD crash guard is on (Settings → Your PC, GitHub #94: amdcrash.js). Without it nothing
    // changes.
    this.amdGuard = null
    // how long to give ComfyUI to take up a /free before the render goes in behind it (freeBeforeOnAmd)
    this.settleMs = 1000
  }

  // Whether this ComfyUI runs on Linux or a Mac, where its model lists use forward slashes. IV Studio's own cloud and
  // Comfy Cloud are Linux; a local one is asked once (system_stats), and a ComfyUI that can't say counts as this PC.
  // The same answer says whether it runs on Windows with an AMD card (rocm, amdcrash.js), so that costs no extra ask.
  async posix() {
    if (this.remote) return true
    if (this.osFor?.url !== this.url) {
      const stats = await this.systemStats({ timeout: 10000 }).catch(() => null)
      const os = stats?.system?.os
      this.osFor = { url: this.url, posix: os ? !['nt', 'win32'].includes(os) : process.platform !== 'win32', rocm: rocmWindows(stats), known: !!stats }
    }
    return this.osFor.posix
  }

  // Whether this ComfyUI is on this PC and runs on Windows with an AMD card (GitHub #94). Never for the cloud. A ComfyUI
  // that didn't answer system_stats the first time (busy loading a model) is asked again here until it does.
  async rocmWindows() {
    if (this.remote) return false
    await this.posix()
    if (this.osFor && !this.osFor.known) {
      const stats = await this.systemStats({ timeout: 10000 }).catch(() => null)
      if (stats) Object.assign(this.osFor, { rocm: rocmWindows(stats), known: true })
    }
    return !!this.osFor?.rocm
  }

  // Whether the AMD crash guard is on for this ComfyUI (GitHub #94): the switch is on and it is this PC's ComfyUI on
  // Windows with an AMD card. Its renders then go to ComfyUI one at a time (Film it puts its shots in the queue), since
  // the guard can free ComfyUI's memory only while its queue is empty. Never throws.
  async amdHolds() {
    try {
      return typeof this.amdGuard === 'function' && !!this.amdGuard() && !this.remote && (await this.rocmWindows())
    } catch {
      return false
    }
  }

  // GitHub #94 (amdcrash.js): with the AMD crash guard on, before an H3 render on this PC's ComfyUI on Windows with an
  // AMD card, and only while its queue is empty, IV Studio asks it to unload its models and forget what it cached, then
  // gives it a moment to do that before the render goes in, so the render starts as the first one after a start does.
  // Best effort: a failure here never stops the render. Returns true when it asked.
  async freeBeforeOnAmd(prompt) {
    try {
      const guard = typeof this.amdGuard === 'function' && !!this.amdGuard()
      const h3 = h3Kind(prompt)
      if (!guard || !h3 || this.remote) return false
      const rocm = await this.rocmWindows()
      if (!rocm) return false
      const queue = await this.queue()
      if (!freeBeforeRender({ guard, h3, local: true, rocm, queue })) return false
      await this.freeMemory()
      if (this.settleMs > 0) await new Promise((r) => setTimeout(r, this.settleMs))
      return true
    } catch {
      return false
    }
  }

  // The model names to swap into a graph, asked for again after a minute (the person may add files meanwhile).
  async filesFor() {
    if ((this.remote && !this.hosted) || !this.fileMapper) return {}
    if (!this.fileMap || Date.now() - this.fileMap.at > 60000) this.fileMap = { at: Date.now(), map: await this.fileMapper().catch(() => ({})) }
    return this.fileMap.map
  }

  get remote() {
    return !!(this.token || this.apiKey)
  }

  // The person's own cloud GPU (Modal, RunPod): ComfyUI behind IV Studio's gate. Asking it anything wakes the GPU,
  // so model lists come from cloudprep.js instead.
  get ownCloud() {
    return !!this.token && !this.apiKey
  }

  // Comfy Cloud: always on and billed per run, so asking it what it has costs nothing (unlike waking a GPU of our own)
  get hosted() {
    return !!this.apiKey
  }

  // IV Cloud (ivcloud.js): IV's own GPUs, paid with IV Cloud credits. Only its client says yes.
  get ivCloud() {
    return false
  }

  headers(extra = {}) {
    return { ...extra, ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}) }
  }

  async req(route, opts = {}) {
    try {
      return await this.once(route, opts)
    } catch (err) {
      // a pod that idled off: RunPod's proxy answers 404/502/52x, or the name no longer resolves
      const gone = err.status === 404 || err.status === 502 || (err.status >= 520 && err.status < 530) || /fetch failed|ENOTFOUND|ECONNRESET/.test(`${err.message} ${err.cause?.code || ''}`)
      if (!this.waker || !gone) throw err
      this.waking ||= this.waker().finally(() => (this.waking = null))
      const url = await this.waking
      if (!url) throw err
      this.url = url.replace(/\/$/, '')
      return this.once(route, opts)
    }
  }

  async once(route, { method = 'GET', body, json, timeout = 15000 } = {}) {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), timeout)
    try {
      const res = await fetch(this.url + route, {
        method,
        signal: ctl.signal,
        headers: this.headers(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        body: json !== undefined ? JSON.stringify(json) : body
      })
      const text = await res.text()
      if (!res.ok) {
        let detail = text
        try {
          const j = JSON.parse(text)
          detail = j.error?.message ? `${j.error.message}${j.node_errors ? ' ' + summariseNodeErrors(j.node_errors) : ''}` : text
        } catch {}
        throw Object.assign(new Error(`ComfyUI ${route} ${res.status}: ${detail.slice(0, 800)}`), { status: res.status })
      }
      return text ? JSON.parse(text) : {}
    } catch (err) {
      // busy: the server took the connection (so ComfyUI is running) but didn't reply in time; down: nothing listens
      if (err.name === 'AbortError')
        throw Object.assign(
          new Error(this.remote ? `ComfyUI did not answer ${route} within ${timeout / 1000} s` : `ComfyUI is running at ${this.url} but didn’t answer within ${timeout / 1000} s. It’s probably busy loading a model, rendering, or short on memory. Wait for it to settle, then try again.`),
          { busy: true }
        )
      if (err.cause?.code === 'ECONNREFUSED') throw Object.assign(new Error(`ComfyUI is not running at ${this.url}`), { down: true })
      if (this.hosted && COMFY_CLOUD_ERRORS[err.status]) throw Object.assign(new Error(COMFY_CLOUD_ERRORS[err.status]), { status: err.status })
      if (err.status === 503 && this.remote) throw Object.assign(new Error('The cloud GPU is still starting up.'), { status: 503, starting: true })
      throw err
    } finally {
      clearTimeout(t)
    }
  }

  // A ComfyUI loading a big model or rendering can hold its server up for many seconds (much longer when it's short on
  // memory), so readiness checks wait 20 s; the title bar's meter asks with a short timeout and just skips a beat.
  systemStats = ({ timeout = 20000 } = {}) => this.req('/system_stats', { timeout })
  queue = () => this.req('/queue')
  // Comfy Cloud keeps ComfyUI's history shape under history_v2 (its /jobs is the newer form)
  history = (id) => this.req(this.hosted ? `/history_v2/${id}` : `/history/${id}`)
  objectInfo = (cls) => (this.prep ? this.prep.objectInfo(cls) : this.realObjectInfo(cls))
  // The ComfyUI's own answer (on the cloud, this wakes the GPU; a cold start can take a few minutes).
  realObjectInfo = (cls) => this.req(cls ? `/object_info/${encodeURIComponent(cls)}` : '/object_info', { timeout: this.remote && !this.hosted ? 600000 : 60000 })

  // What every send does to a graph first, wherever it goes (submit here, and IV Cloud's: ivcloud.js).
  async prepareGraph(prompt, extra = {}) {
    // MiniMax H3 only after the person has accepted its terms (terms.js)
    await checkH3Terms(prompt)
    // Local only in Incognito (localonly.js): paid partner nodes would send the prompt to Comfy.org from ComfyUI
    if (extra.api_key_comfy_org) checkLocalOnly('Comfy credits (partner nodes)')
    // Incognito (incogvault.js): uploads this graph names that were taken out of ComfyUI's input go back first
    if (this.beforeSend) await this.beforeSend(prompt)
    outputsUnder(prompt, this.folders.output)
    renameFiles(prompt, await this.filesFor())
    // model names in folders with forward slashes on a ComfyUI that lists them so (every job, not only shots)
    if (await this.posix()) posixModelNames(prompt)
    return prompt
  }

  // front: put it ahead of waiting renders (used for quick jobs such as writing a prompt).
  // A graph that runs MiniMax H3 waits for the person's OK to its terms first (terms.js).
  // spend: the person's OK for paid partner nodes ({ approvedUsd, unknownOk }, see pricing.js checkSpend). A graph
  // that can spend Comfy.org credits (a key attached, or Comfy Cloud) is priced first and refused without it.
  async submit(prompt, extra = {}, { front = false, spend = null } = {}) {
    await this.prepareGraph(prompt, extra)
    // the person's own cloud: its models downloaded and this PC's LoRAs uploaded first (asks before downloading)
    if (this.prep) await this.prep.prepare(prompt)
    // an AMD card on Windows: memory freed before every H3 render (GitHub #94); that covers a switch between H3 models too
    if (await this.freeBeforeOnAmd(prompt)) lastH3.set(this.url, h3Kind(prompt))
    else await this.freeOnH3Switch(prompt, { front })
    let price = null
    if (extra.api_key_comfy_org || this.hosted) {
      price = await priceGraph(prompt, await infoFor(this, prompt))
      checkSpend(price, spend)
    }
    // ComfyUI refusing the graph (a 4xx) started nothing; no answer or a server error may have queued it
    // (err.sendState = 'maybe', so nobody sends it again: queue.js)
    const r = await this.req('/prompt', { method: 'POST', json: { prompt, client_id: this.clientId, extra_data: extra, ...(front ? { front: true } : {}) } }).catch((err) => {
      if (!(err.status >= 400 && err.status < 500)) err.sendState = 'maybe'
      throw err
    })
    // the files it will save, so a render whose history is gone can still be found (volumerescue.js)
    this.lastSaves = { promptId: r.prompt_id, saves: savesOf(prompt) }
    // ComfyUI takes a graph when any of its outputs is valid, ignores the rest and still calls the run a success. What it
    // refused is only said here, so the job keeps it (studio.js settleJob, GitHub #145)
    const refused = refusedNodes(r.node_errors)
    this.lastRefused = refused ? { promptId: r.prompt_id, text: refused } : null
    if (price?.paid) Comfy.onPaid?.({ comfy: this, promptId: r.prompt_id, price })
    // what that cost (the job records it; the Library shows it)
    this.lastPrice = price?.paid ? { usd: price.max, label: price.label, rate: !!price.rate } : null
    return r.prompt_id
  }

  // Cancels only this prompt: drops it from the queue, or interrupts it if it is the one running.
  async cancel(promptId) {
    const q = await this.queue()
    if (q.queue_pending.some((item) => item[1] === promptId)) {
      await this.req('/queue', { method: 'POST', json: { delete: [promptId] } })
      return 'removed from queue'
    }
    if (q.queue_running.some((item) => item[1] === promptId)) {
      await this.req('/interrupt', { method: 'POST', json: { prompt_id: promptId } })
      return 'interrupted'
    }
    return 'not queued'
  }

  // Removes finished prompts from ComfyUI's history (its queue panel shows their pictures and settings).
  async deleteHistory(promptIds) {
    if (promptIds.length) await this.req('/history', { method: 'POST', json: { delete: promptIds } })
  }

  // Switching between MiniMax H3 Image and H3 video on one ComfyUI (2026-12-04, Matthew's 4090): an H3 still right
  // after H3 Image pictures crawled through shared memory for 12 minutes with the card "99% busy" at 131 W, and took
  // 96 s once ComfyUI had freed its memory. So when a graph's H3 model differs from the last H3 graph sent to this
  // ComfyUI, IV Studio asks it to free memory first; ComfyUI does that once the prompt it is running ends, so the switch
  // starts clean. Only when nothing else waits in its queue (a flag set then would land between the wrong jobs), never
  // for a job put in front, and never on Comfy Cloud. Best effort: a failure here never stops the render.
  async freeOnH3Switch(prompt, { front = false } = {}) {
    const kind = h3Kind(prompt)
    if (!kind || this.hosted) return false
    const last = lastH3.get(this.url)
    lastH3.set(this.url, kind)
    if (!last || last === kind || front) return false
    try {
      const q = await this.queue()
      if (q?.queue_pending?.length) return false
      await this.freeMemory()
      return true
    } catch {
      return false
    }
  }

  // Asks ComfyUI to unload its models and free memory. ComfyUI does it between prompts, never inside one,
  // so nothing running is disturbed; the next prompt just loads what it needs.
  async freeMemory() {
    if (this.hosted) return // Comfy Cloud manages its own GPUs
    await this.req('/free', { method: 'POST', json: { unload_models: true, free_memory: true } })
  }

  // Copies a local file into ComfyUI's input folder (any type) and returns its name relative to input.
  // A file over ComfyUI's upload limit goes through fitter first (Studio sets it: uploadfit.js makes a smaller copy of
  // a long video, GitHub #58).
  async upload(filePath, subfolder = 'iv_studio') {
    if (this.fitter) filePath = await this.fitter(filePath)
    const asked = subfolder
    const into = cleanFolder(this.folders.input)
    if (into) subfolder = `${into}/${subfolder}`
    const form = new FormData()
    const name = path.basename(filePath)
    form.append('image', new Blob([fs.readFileSync(filePath)]), name)
    form.append('subfolder', subfolder)
    form.append('type', 'input')
    form.append('overwrite', 'true')
    const r = await this.req('/upload/image', { method: 'POST', body: form, timeout: 120000 }).catch((err) => {
      if (err.status !== 413) throw err
      throw Object.assign(new Error(`${name} is too big for ComfyUI's upload limit (100 MB unless ComfyUI was started with a bigger --max-upload-size). Use a shorter or smaller file.`), { status: 413 })
    })
    const saved = r.subfolder ? `${r.subfolder}/${r.name}` : r.name
    // Incognito (incogvault.js) remembers what it put in input, to take it away again once ComfyUI is idle
    try {
      this.onUpload?.(saved, asked, filePath)
    } catch {}
    return saved
  }

  // Whether ComfyUI has a saved file, without downloading it and without waking a cloud GPU that has gone to sleep
  // (no waker here): { mtime } or null. For volumerescue.js.
  async lookFile(file) {
    try {
      const res = await fetch(this.viewUrl(file), { headers: this.headers({ Range: 'bytes=0-0' }), signal: AbortSignal.timeout(15000) })
      res.body?.cancel().catch(() => {})
      if (res.status !== 200 && res.status !== 206) return null
      const lm = res.headers.get('last-modified')
      return { mtime: lm ? new Date(lm) : null }
    } catch {
      return null
    }
  }

  viewUrl(file) {
    const q = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' })
    return `${this.url}/view?${q}`
  }
}

export const COMFY_CLOUD = 'https://cloud.comfy.org/api'
// What Comfy Cloud's own error codes mean, in words
export const COMFY_CLOUD_ERRORS = {
  401: 'Comfy Cloud refused the API key. Make a new one at platform.comfy.org and paste it on the Cloud page.',
  402: 'Your Comfy Cloud credits have run out. Add credits at comfy.org.',
  429: 'Comfy Cloud’s API needs an active paid subscription (comfy.org/cloud/pricing).'
}

// The nodes ComfyUI refused in a graph it otherwise took, in one line: "NodeType #21: Required input is missing (scale)"
function refusedNodes(errs) {
  return Object.entries(errs || {})
    .map(([id, e]) => `${e.class_type} #${id}: ${(e.errors || []).map((x) => `${x.message}${x.details ? ` (${x.details})` : ''}`).join('; ')}`)
    .join(' ')
    .slice(0, 700)
}

function summariseNodeErrors(errs) {
  return Object.entries(errs)
    .map(([id, e]) => `[${e.class_type} #${id}: ${(e.errors || []).map((x) => x.details || x.message).join('; ')}]`)
    .join(' ')
}

// Swaps model file names in a graph's inputs (IV Studio's own build -> the version this ComfyUI has).
// map keys are file names; a graph's value matches with or without its folder ("Minimax H3\x.safetensors" or "x.safetensors")
const MODEL_FILE = /\.(safetensors|gguf|sft|ckpt|pt|pth|bin)$/i
// text inputs that take a bare file name and find its folder themselves: FaceRefine Plus's Tone Match adds
// ultralytics/bbox/ to its detector, so "bbox/face_yolov8m.pt" would make its lip fix skip
const BARE_NAMES = { H3FaceToneMatch: ['face_detector'] }
// A file the person picked by name (Create → Advanced or More: a text encoder or VAE) is never swapped for the version
// Settings chose: keepFiles marks those inputs in the node's _meta (ComfyUI ignores it), and renameFiles leaves them.
export function keepFiles(prompt, picks) {
  for (const [id, input] of picks) if (prompt[id]) prompt[id]._meta = { ...prompt[id]._meta, ivKeep: [...new Set([...(prompt[id]._meta?.ivKeep || []), input])] }
  return prompt
}
export function renameFiles(prompt, map) {
  if (!map || !Object.keys(map).length) return prompt
  for (const node of Object.values(prompt))
    for (const [k, v] of Object.entries(node.inputs || {})) {
      if (typeof v !== 'string' || !MODEL_FILE.test(v) || BARE_NAMES[node.class_type]?.includes(k) || node._meta?.ivKeep?.includes(k)) continue
      const to = map[v] ?? map[v.replace(/\\/g, '/').split('/').pop()]
      if (to && to !== v) node.inputs[k] = to
    }
  return prompt
}
