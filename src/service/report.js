// Report a problem: one small text file with what someone needs to look into a problem, which the person reads first
// and can attach to a GitHub issue. IV Studio sends nothing: the window shows the exact text, then saves or copies it.
//
// It holds versions (IV Studio, the system, the graphics card and memory, ComfyUI and whether it runs on this PC or a
// cloud, never its address), the node packs and their versions, which models are present by file name, the last failed
// render's kind and settings, IV Studio's explanation (failures.js) and ComfyUI's original message.
// It never holds prompts, character or project names, addresses, keys, tokens, passwords, sign-ins, chats, or the
// person's user name and home folder: every value goes through scrub() before it reaches the text, and the settings of a
// render are an allow-list, so a new field stays out until someone adds it here on purpose.
//
// makeReport({ studio, ... }) gathers and returns the text; buildReport(facts) is the pure part (test/report-problem.mjs).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkSetup } from './setup.js'
import { explainFailure } from './failures.js'
import { isLocalComfy } from './gpustat.js'

export const REPORT_ISSUES_URL = 'https://github.com/hollisorg/iv-studio/issues/new'
export const LEFT_OUT =
  'Left out on purpose: prompts, character and project names, ComfyUI and cloud addresses, keys, tokens, passwords, sign-ins, chats, and the user name and home folder (shown as <home> and <user>).'
const GB = 1024 ** 3

// ---------- scrubbing ----------

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A word that is short could be part of an ordinary word ("Al" in "Also"), so it is only taken out on its own.
const wordRe = (w) => new RegExp(`(?<![A-Za-z0-9])${esc(w)}(?![A-Za-z0-9])`, 'gi')

// Settings keys whose values are private: keys, tokens, addresses, folders and names. Nested ones too (cloud.url).
const PRIVATE_SETTING = /key|token|secret|password|passwd|pin|url|address|host|name|folder|dir|path|launcher|headers|email|account|cookie|session/i
// Settings that hold no typed or private words, only IV Studio's own records: walking them would take ordinary words
// out of the report (a saved PC scan names the graphics card under "name").
const NOT_PRIVATE = new Set(['hardware', 'usage', 'h3Terms', 'window', 'chatWindow', 'topBar', 'onboarded', 'quietHours', 'setupNotUsed', 'comfycloud', 'shotPrefs'])

// The exact private words for one report: what the settings, characters, projects and the failed render hold.
// Values only: scrub() takes each out wherever it shows up (an error that repeats the prompt, a path with a name).
export function privateValues({ settings = {}, characters = [], projects = [], job = null, extra = [] } = {}) {
  const out = new Set()
  const add = (v) => {
    if (typeof v !== 'string') return
    const s = v.trim()
    if (s.length < 3) return
    out.add(s)
    // an address also hides as its host alone ("ComfyUI is not running at 10.0.0.5:8188")
    try {
      const u = new URL(s)
      if (u.host) out.add(u.host)
      if (u.hostname && u.hostname.length >= 3) out.add(u.hostname)
    } catch {}
  }
  const walk = (o, priv, depth = 0) => {
    if (depth > 6 || o == null) return
    if (typeof o === 'string') return priv && add(o)
    if (Array.isArray(o)) return o.forEach((x) => walk(x, priv, depth + 1))
    if (typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, priv || PRIVATE_SETTING.test(k), depth + 1)
  }
  for (const [k, v] of Object.entries(settings || {})) if (!NOT_PRIVATE.has(k)) walk(v, PRIVATE_SETTING.test(k))
  for (const c of characters || []) for (const k of ['name', 'trigger', 'lora', 'refmod', 'id']) add(c?.[k])
  for (const p of projects || []) add(p?.name)
  if (job) {
    add(job.name)
    add(job.server)
    // every word the person typed for this render: whatever string the request holds that isn't a choice from a list
    const typed = (o, key = '', depth = 0) => {
      if (depth > 6 || o == null) return
      if (typeof o === 'string') return CHOICE_KEYS.has(key) || SAFE_STRINGS.has(key) ? null : add(o)
      if (Array.isArray(o)) return o.forEach((x) => typed(x, key, depth + 1))
      if (typeof o === 'object') for (const [k, v] of Object.entries(o)) typed(v, k, depth + 1)
    }
    typed(job.plan?.request)
    for (const v of promptPieces(job.plan?.request)) add(v)
  }
  for (const v of extra) add(v)
  return [...out]
}

// Long prompts also show up cut short in ComfyUI's messages ("CLIPTextEncode: 'A woman walks into the...'"), so each
// sentence of 24 characters or more and every three words in a row are taken out on their own.
function promptPieces(request) {
  const out = []
  for (const [k, v] of Object.entries(request || {})) {
    if (typeof v !== 'string' || !TEXT_KEYS.test(k)) continue
    for (const s of v.split(/[.!?;\n\r]+/)) if (s.trim().length >= 24) out.push(s.trim())
    // every three words in a row (12 characters or more), so a piece cut anywhere still goes
    const words = v.split(/\s+/).filter(Boolean)
    for (let i = 0; i + 3 <= words.length && i < 400; i++) {
      const w = words.slice(i, i + 3).join(' ')
      if (w.length >= 12) out.push(w)
    }
  }
  return out
}
// a picture's or clip's kind ('image', 'video') is IV Studio's word, not the person's
const CHOICE_KEYS = new Set(['kind', 'type', 'audio_mode', 'mime', 'ext'])
const TEXT_KEYS = /prompt|text|line|story|idea|negative|caption|description|note|lyrics|script/i

// Shapes that are a key or token wherever they appear
const TOKEN_SHAPES = [
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}/g, // OpenAI, Anthropic
  /\bhf_[A-Za-z0-9]{16,}/g, // Hugging Face
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\brpa_[A-Za-z0-9]{16,}/g, // RunPod
  /\bcomfyui-[A-Za-z0-9]{16,}/g, // Comfy.org API keys
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  /\b[a-fA-F0-9]{32,}\b/g, // hex keys (Civitai's are 32), long hashes
  // 40 or more letters and digits in one run, with a digit in it: nothing but a key is that long
  /(?<![A-Za-z0-9])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9])/g
]
// A run of 20 or more letters and digits that jumps between them often is a random key. Node and model names jump
// rarely ("MiniMaxH3MediaLoader" twice), and split into short words with _ and -, so they stay.
const RANDOM_RUN = /(?<![A-Za-z0-9])[A-Za-z0-9+/]{20,}={0,2}(?![A-Za-z0-9])/g
const looksRandom = (run) => (run.match(/\d/g) || []).length >= 3 && (run.match(/[A-Za-z]\d|\d[A-Za-z]/g) || []).length >= 4

// Takes the private parts out of any text. home: the person's home folder; user: their account name; secrets: exact
// values from privateValues(). Never throws; whatever it can't read becomes ''.
export function scrub(text, { home = '', user = '', secrets = [] } = {}) {
  let s = String(text ?? '')
  if (!s) return s
  // 1. the exact private values. Every place each one shows up is found in the text as it came, and places that
  // overlap or touch become one mark, so a prompt's pieces (every three words, cut anywhere) leave nothing between them.
  const spans = []
  for (const v of [...new Set(secrets)].filter((v) => typeof v === 'string' && v.length >= 3)) {
    const address = /^[a-z]+:\/\//i.test(v) || /^[\w.-]+:\d{2,5}$/.test(v) || /^\d{1,3}(\.\d{1,3}){3}$/.test(v)
    // and as JSON writes it (a path's backslashes doubled)
    for (const form of v.includes('\\') ? [v, v.replace(/\\/g, '\\\\')] : [v]) {
      const re = form.length < 6 ? wordRe(form) : new RegExp(esc(form), 'g')
      for (const m of s.matchAll(re)) spans.push([m.index, m.index + m[0].length, address])
    }
  }
  if (spans.length) {
    spans.sort((a, b) => a[0] - b[0])
    const merged = []
    for (const [a, b, addr] of spans) {
      const last = merged[merged.length - 1]
      // touching, or only spaces and punctuation between: one mark
      if (last && (a <= last[1] || /^[\s,.;:!?'’"-]*$/.test(s.slice(last[1], a)))) {
        last[1] = Math.max(last[1], b)
        last[2] = last[2] || addr
      } else merged.push([a, b, addr])
    }
    let out = ''
    let at = 0
    for (const [a, b, addr] of merged) {
      // a word cut in half at the edge goes with it ("Quil" from a prompt ComfyUI cut at 60 characters)
      let x = a
      let y = b
      if (!addr) {
        while (x > at && /[\p{L}\p{N}'’]/u.test(s[x - 1])) x--
        while (y < s.length && /[\p{L}\p{N}'’]/u.test(s[y])) y++
      }
      out += s.slice(at, x) + (addr ? '<address>' : '<left out>')
      at = y
    }
    s = out + s.slice(at)
  }
  // 2. the home folder, however it's written: C:\Users\x, C:/Users/x, C:\\Users\\x (JSON), any case
  if (home && home.length >= 3) {
    const parts = home.split(/[\\/]+/).filter(Boolean).map(esc)
    const lead = /^[\\/]/.test(home) ? '[\\\\/]+' : ''
    s = s.replace(new RegExp(lead + parts.join('[\\\\/]+'), 'gi'), '<home>')
  }
  // 3. anyone else's user folder (another drive, an older account, a path ComfyUI wrote on another PC)
  // (an account folder can have a space in it, "C:\Users\Jo Smith\", so a name with spaces counts when a folder follows)
  s = s.replace(/([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)(?!<)(?:[^\\/"'<>:|*?\r\n]{1,64}?(?=[\\/])|[^\\/\s"'<>:|*?]+)/gi, '$1<user>')
  s = s.replace(/(^|[\s"'(=:[])(\/(?:Users|home)\/)(?!<)(?:[^/"'<>\r\n]{1,64}?(?=\/)|[^/\s"'<>]+)/g, '$1$2<user>')
  // 4. the account name on its own
  if (user && user.length >= 3) s = s.replace(wordRe(user), '<user>')
  // 5. addresses: web addresses (and their query strings), e-mail, IP addresses, host:port, cloud tunnels
  s = s.replace(/\b(?:https?|wss?|ftp):\/\/[^\s"'<>)\]]+/gi, '<address>')
  s = s.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, '<email>')
  s = s.replace(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{2,5})?(?![\d.])/g, '<address>')
  s = s.replace(/\[?(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\]?(?::\d{2,5})?(?=[\s,;)"']|$)/gi, (m) => (/^\[?::1\]?/.test(m) || m.split(':').length > 3 ? '<address>' : m))
  s = s.replace(/\blocalhost(?::\d{2,5})?\b/gi, '<address>')
  s = s.replace(/\b(?:[a-z0-9-]+\.)+(?:runpod\.net|modal\.run|modal\.com|trycloudflare\.com|ngrok(?:-free)?\.(?:io|app|dev)|loca\.lt|gradio\.live)\b/gi, '<address>')
  s = s.replace(/\b(?:[a-z0-9-]+\.){1,}[a-z]{2,}:\d{2,5}\b/gi, '<address>')
  // 6. a value given after a key's name ("api_key=...", "Authorization: Bearer ...")
  s = s.replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 <redacted>')
  s = s.replace(/\b((?:x-)?api[_-]?key|apikey|access[_-]?token|auth[_-]?token|refresh[_-]?token|token|secret|client[_-]?secret|password|passwd|pwd|authorization|cookie|session[_-]?id)(["']?\s*[:=]\s*["']?)(?!<|bearer\s|basic\s)[^\s"',;&]+/gi, '$1$2<redacted>')
  // 7. anything shaped like a key
  for (const re of TOKEN_SHAPES) s = s.replace(re, '<redacted>')
  s = s.replace(RANDOM_RUN, (m) => (looksRandom(m) ? '<redacted>' : m))
  return s
}

// ---------- the settings of a failed render ----------

// String settings that are a choice from a list, never typed words. Anything else that is text stays out.
const SAFE_STRINGS = new Set([
  'mode', 'model', 'engine', 'aspect', 'sampler', 'scheduler', 'speed', 'preset', 'enhancer', 'dlssStyle', 'audio', 'route', 'payer', 'quality',
  'resolution', 'photoSize', 'continueFinish', 'kind', 'textEncoder', 'vae', 'checkpoint'
])
// Strings that are model files: shown only when model names are in the report
const MODEL_STRINGS = new Set(['textEncoder', 'vae', 'checkpoint'])
// Lists counted, never shown (pictures, references, LoRAs): their names can say who or what is in them
const COUNTED = new Set(['media', 'refs', 'refmods', 'extraLoras', 'loras', 'keyframes', 'pictures', 'images', 'references', 'shots', 'lines'])
// Said as there or not (a character, a voice line), never what they are
const PRESENCE = /character|voice|trigger|lora|refmod|person|subject|name|prompt|text|story|idea|line|negative|caption|description|note|lyrics|script|picture|image|video|file|path|url|place|cast|outfit|face/i

function settingsOf(o, { prefix = '', models = true, out = [], hidden = new Set() } = {}) {
  for (const [k, v] of Object.entries(o || {})) {
    const key = prefix + k
    if (v == null || v === '') continue
    if (typeof v === 'number' && Number.isFinite(v) && !PRESENCE.test(k)) out.push([key, String(+v.toFixed(4))])
    else if (typeof v === 'boolean' && !PRESENCE.test(k)) out.push([key, v ? 'yes' : 'no'])
    // a choice looks like one: short, no sentence, no address (a model file may have one folder in front)
    else if (typeof v === 'string' && SAFE_STRINGS.has(k) && (MODEL_STRINGS.has(k) ? /^[\w .()+-]{1,60}([\\/][\w .()+-]{1,120})?$/ : /^[\w .:()+-]{1,40}$/).test(v)) {
      if (MODEL_STRINGS.has(k) && !models) out.push([key, '(model name left out)'])
      else out.push([key, v])
    } else if (Array.isArray(v) && COUNTED.has(k)) {
      const kinds = v.map((x) => (x && typeof x === 'object' && typeof x.kind === 'string' && /^[a-z]{1,12}$/.test(x.kind) ? x.kind : 'item'))
      const tally = Object.entries(kinds.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {})).map(([x, n]) => `${n} ${x}${n === 1 ? '' : 's'}`)
      out.push([key, v.length ? `${v.length} (${tally.join(', ')})` : '0'])
    } else if (Array.isArray(v) && v.length && v.length <= 12 && v.every((x) => typeof x === 'number') && !PRESENCE.test(k)) out.push([key, v.join(', ')])
    else if (v && typeof v === 'object' && !Array.isArray(v) && Number.isFinite(v.width) && Number.isFinite(v.height) && !PRESENCE.test(k)) out.push([key, `${v.width}x${v.height}`])
    else if (v && typeof v === 'object' && !Array.isArray(v) && !PRESENCE.test(k) && !prefix) settingsOf(v, { prefix: `${key}.`, models, out, hidden })
    else if (PRESENCE.test(k) || typeof v === 'string') hidden.add(k)
  }
  return { out, hidden }
}

// What a failed render was asked to do, as safe lines: [name, value] pairs and the names of what was left out.
export function jobSettings(job, { models = true } = {}) {
  const plan = job?.plan || {}
  const hidden = new Set()
  const lines = []
  for (const [k, v] of [['engine', plan.engine], ['payer', plan.payer], ['route', plan.route]]) if (typeof v === 'string' && /^[\w .:+-]{1,40}$/.test(v)) lines.push([k, v])
  lines.push(...settingsOf(plan.request, { models, hidden }).out)
  // what it would have made, worked out by IV Studio (sizes, frames, seeds)
  lines.push(...settingsOf(plan.resolved, { prefix: 'made: ', models, hidden }).out)
  if (plan.finish) lines.push(...settingsOf(plan.finish, { prefix: 'finish: ', models, hidden }).out)
  // there or not, never what: a character, a voice line, pictures
  const req = plan.request || {}
  const has = []
  if (req.character && req.character !== 'none') has.push('a character')
  if (req.voiceLine) has.push('a voice line')
  if (typeof req.prompt === 'string' && req.prompt.trim()) has.push('a prompt')
  return { lines, has, hidden: [...hidden].sort() }
}

// ---------- the text ----------

export function osName({ platform, release, arch } = {}) {
  const r = String(release || '')
  if (platform === 'win32') {
    const build = Number(r.split('.')[2]) || 0
    return `Windows ${build >= 22000 ? '11' : '10'} (${r || 'unknown build'})${arch ? `, ${arch}` : ''}`
  }
  if (platform === 'darwin') {
    const major = Number(r.split('.')[0]) || 0
    return `macOS ${major >= 20 ? major - 9 : `(Darwin ${r})`}${arch ? `, ${arch}` : ''}`
  }
  if (platform === 'linux') return `Linux ${r}${arch ? `, ${arch}` : ''}`
  return `${platform || 'unknown'} ${r}`.trim()
}
const gb = (bytes) => (Number(bytes) > 0 ? `${Math.round((Number(bytes) / GB) * 10) / 10} GB` : 'unknown')
const WHERE = {
  local: 'on this PC',
  network: 'on another computer (not this PC, not a cloud IV Studio set up)',
  'own-cloud': 'your own cloud GPU (set up by IV Studio)',
  'comfy-cloud': 'Comfy Cloud (Comfy.org’s hosted ComfyUI)',
  'iv-cloud': 'IV Cloud (IV’s own GPUs, on IV Cloud credits)'
}
const STATUS = { ok: 'ok', warn: 'needs a look', missing: 'missing' }

// The report's text from what makeReport gathered. Pure: the same facts always make the same text. Every value from
// the facts is scrubbed; the fixed words around them are IV Studio's own.
export function buildReport(facts, { home = '', user = '', secrets = [], leaveOutModels = false } = {}) {
  const clean = (v) => scrub(v, { home, user, secrets })
  const L = []
  const line = (label, value) => L.push(`${label}: ${clean(value)}`)
  const head = (t) => L.push('', `== ${t} ==`)
  const f = facts || {}

  head('IV Studio')
  line('Version', f.app?.version || 'unknown')
  if (f.app?.portable) L.push('Build: portable')

  head('This computer')
  line('System', osName(f.os))
  if (f.pc?.cpu) line('Processor', `${f.pc.cpu}${f.pc.threads ? ` (${f.pc.threads} threads)` : ''}`)
  if (f.pc?.ram) line('Memory', gb(f.pc.ram))
  const gpus = f.pc?.gpus || []
  if (!gpus.length) L.push('Graphics: none found')
  for (const g of gpus) line('Graphics', [g.name || 'unknown card', g.vram ? gb(g.vram) : null, g.driver ? `driver ${g.driver}` : null].filter(Boolean).join(', '))

  head('ComfyUI')
  const c = f.comfy || {}
  L.push(`Where: ${WHERE[c.where] || 'unknown'}`)
  if (c.notAsked) L.push(`Asked: no. ${c.notAsked}`)
  else if (!c.reached) line('Answered', `no. ${c.why || 'It did not answer.'}`)
  else {
    L.push('Answered: yes')
    if (c.version) line('Version', c.version)
    if (c.frontend) line('Frontend', c.frontend)
    if (c.cloudVersion) line('Cloud version', c.cloudVersion)
    if (c.os) line('Runs on', c.os)
    if (c.python) line('Python', c.python)
    if (c.pytorch) line('PyTorch', c.pytorch)
    for (const d of c.devices || []) line('Device', [d.name, d.type, d.vram ? `${gb(d.vram)} total` : null, d.vramFree ? `${gb(d.vramFree)} free` : null].filter(Boolean).join(', '))
    if (c.ram) line('ComfyUI sees memory', gb(c.ram))
  }

  if (f.packs?.length) {
    head('Node packs IV Studio uses')
    for (const p of f.packs) line(`- ${p.label}`, `${STATUS[p.status] || p.status}${p.detail ? `. ${p.detail}` : ''}`)
  } else if (c.reached && !c.notAsked) {
    head('Node packs IV Studio uses')
    L.push(f.setupError ? `Could not check: ${clean(f.setupError)}` : 'Could not check.')
  }
  if (f.folders?.length) {
    head('Everything in custom_nodes')
    for (const x of f.folders) line(`- ${x.name}`, x.version || 'no version found')
    if (f.foldersMore) L.push(`(and ${f.foldersMore} more)`)
  }

  if (f.models) {
    head('Models')
    const present = f.models.filter((m) => m.status === 'ok')
    const missing = f.models.filter((m) => m.status !== 'ok' && !m.optional)
    const optionalMissing = f.models.filter((m) => m.status !== 'ok' && m.optional).length
    if (leaveOutModels) L.push('Model file names left out (the person chose to). Counts only.')
    L.push(`Present: ${present.length}`)
    if (!leaveOutModels) for (const m of present) line(`- ${m.label}`, m.file || 'present')
    L.push(`Missing (needed for shots): ${missing.length}`)
    for (const m of missing) line(`- ${m.label}`, 'not found')
    L.push(`Missing (optional tools): ${optionalMissing}`)
  }

  head('Last failed render')
  const j = f.job
  if (!j) L.push('None found.')
  else {
    if (j.kind) line('Kind', j.kind)
    line('Ran', j.where === 'cloud' ? 'on a cloud ComfyUI' : 'on this ComfyUI')
    if (j.createdAt) line('Started', j.createdAt)
    if (j.finishedAt) line('Ended', j.finishedAt)
    if (j.settings?.lines?.length) {
      L.push('Settings:')
      for (const [k, v] of j.settings.lines) L.push(`  ${clean(k)}: ${clean(v)}`)
    } else L.push('Settings: none saved with it')
    if (j.settings?.has?.length) L.push(`It had: ${j.settings.has.join(', ')} (left out)`)
    if (j.settings?.hidden?.length) L.push(`Left out of the settings: ${j.settings.hidden.map(clean).join(', ')}`)
    L.push('')
    if (j.explain) {
      line('IV Studio said', j.explain.title)
      L.push(`  ${clean(j.explain.why)}`)
    } else L.push('IV Studio said: it has no plain-words explanation for this message yet.')
    L.push('', 'ComfyUI’s original message:')
    for (const l of clean(cut(j.error || '(no message was saved)')).split(/\r?\n/)) L.push(`  ${l}`)
  }

  const top = [
    'IV Studio problem report',
    `Made ${f.createdAt || new Date().toISOString()} by IV Studio’s Report a problem button.`,
    'IV Studio never sends this by itself. The person who made it could read it first and chose to share it.',
    LEFT_OUT
  ]
  return [...top, ...L, ''].join('\n')
}

// ComfyUI's messages can list every model file it has; keep the start and the end
function cut(text, max = 6000) {
  const s = String(text)
  if (s.length <= max) return s
  return `${s.slice(0, 4000)}\n[... ${s.length - 5500} characters cut ...]\n${s.slice(-1500)}`
}

// ---------- gathering ----------

// The version a node pack folder carries: IV Studio's VERSION file, pyproject.toml's version, or its git commit.
export function folderVersion(dir) {
  try {
    const v = fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim()
    if (v && v.length < 40) return `version ${v}`
  } catch {}
  try {
    const m = /^\s*version\s*=\s*["']([^"']{1,40})["']/m.exec(fs.readFileSync(path.join(dir, 'pyproject.toml'), 'utf8'))
    if (m) return `version ${m[1]}`
  } catch {}
  try {
    const head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim()
    let sha = /^[0-9a-f]{40}$/i.test(head) ? head : null
    const ref = /^ref:\s*(\S+)/.exec(head)?.[1]
    if (!sha && ref) {
      try {
        sha = fs.readFileSync(path.join(dir, '.git', ref), 'utf8').trim()
      } catch {
        const packed = fs.readFileSync(path.join(dir, '.git', 'packed-refs'), 'utf8')
        sha = new RegExp(`^([0-9a-f]{40}) ${esc(ref)}$`, 'm').exec(packed)?.[1] || null
      }
    }
    if (sha) return `git ${sha.slice(0, 12)}`
  } catch {}
  if (fs.existsSync(path.join(dir, '.tracking'))) return 'Comfy Registry install, no version file'
  return null
}

// Every folder in this PC's custom_nodes (name and version, never its path), disabled ones marked.
function customNodeFolders(dirs, max = 80) {
  const out = []
  for (const dir of dirs) {
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.name.startsWith('__') || e.name === '.disabled') continue
      if (e.isDirectory() && !e.name.startsWith('.')) out.push({ name: e.name, version: folderVersion(path.join(dir, e.name)) })
      else if (e.isFile() && e.name.endsWith('.py')) out.push({ name: e.name, version: 'single file' })
    }
    // ComfyUI-Manager's switched-off packs
    try {
      for (const e of fs.readdirSync(path.join(dir, '.disabled'), { withFileTypes: true })) if (e.isDirectory()) out.push({ name: `${e.name} (switched off)`, version: folderVersion(path.join(dir, '.disabled', e.name)) })
    } catch {}
  }
  out.sort((a, b) => a.name.localeCompare(b.name))
  return { folders: out.slice(0, max), more: Math.max(0, out.length - max) }
}

// Where this ComfyUI is, as a kind, never the address
export function comfyWhere(comfy) {
  if (comfy?.ivCloud) return 'iv-cloud'
  if (comfy?.hosted) return 'comfy-cloud'
  if (comfy?.ownCloud) return 'own-cloud'
  return isLocalComfy(comfy?.url) ? 'local' : 'network'
}

// The newest failed render in the data folder's jobs (the newest 300 looked at), or the one named.
export function failedJob(dataDir, jobId = null) {
  const dir = path.join(dataDir, 'jobs')
  const read = (f) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    } catch {
      return null
    }
  }
  if (jobId && /^[\w-]{1,64}$/.test(jobId)) {
    const j = read(`${jobId}.json`)
    if (j) return j
  }
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return null
  }
  const dated = files.map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, 300)
  for (const { f } of dated) {
    const j = read(f)
    if (j?.status === 'error') return j
  }
  return null
}

// Gathers everything and returns { text, facts }.
// studio: the app's Studio (its ComfyUI client, manifest, workflow, characters, projects and jobs).
// settings: the saved settings (only to know what to take out). hardware: scanHardware()'s answer, or null.
// failure: { jobId, kind, error } from a failed-render box, or null for the newest failed render.
export async function makeReport({ studio, settings = {}, hardware = null, app = {}, failure = null, leaveOutModels = false, home = os.homedir(), user = safeUser(), now = new Date() }) {
  const comfy = studio.comfy
  const facts = { createdAt: now.toISOString().replace(/\.\d+Z$/, 'Z'), app: { version: app.version, portable: !!app.portable } }
  facts.os = hardware?.os || { platform: process.platform, release: os.release(), arch: process.arch }
  facts.pc = { cpu: hardware?.cpu?.model || os.cpus()[0]?.model?.trim() || null, threads: hardware?.cpu?.threads || os.cpus().length, ram: hardware?.ram || os.totalmem(), gpus: (hardware?.gpus || []).map((g) => ({ name: g.name, vram: g.vram, driver: g.driver })) }

  // ComfyUI: the person's own cloud GPU isn't asked (that would wake it, and it bills by the minute)
  const where = comfyWhere(comfy)
  facts.comfy = { where }
  let stats = null
  if (where === 'own-cloud') facts.comfy.notAsked = 'Asking would wake your cloud GPU, which is billed while it runs.'
  else {
    try {
      stats = await comfy.systemStats({ timeout: 8000 })
      const sys = stats?.system || {}
      Object.assign(facts.comfy, {
        reached: true,
        version: sys.comfyui_version || null,
        frontend: sys.comfyui_frontend_version || sys.frontend_version || null,
        cloudVersion: sys.cloud_version || null,
        os: sys.os ? ({ nt: 'Windows', win32: 'Windows', linux: 'Linux', darwin: 'macOS', posix: 'Linux or macOS' }[sys.os] || sys.os) : null,
        python: typeof sys.python_version === 'string' ? sys.python_version.split(' ')[0] : null,
        pytorch: sys.pytorch_version || null,
        ram: sys.ram_total || null,
        // ComfyUI's argv is left out: it can hold folders (--output-directory) and addresses (--listen)
        devices: (stats?.devices || []).map((d) => ({ name: String(d.name || '').replace(/^cuda:\d+ /, '').replace(/ : \w+$/, ''), type: d.type, vram: d.vram_total, vramFree: d.vram_free }))
      })
    } catch (err) {
      Object.assign(facts.comfy, { reached: false, why: err?.message || String(err) })
    }
  }

  // node packs and models, the way Setup reads them (characters left out: their names are private)
  if (stats) {
    try {
      const r = await checkSetup({ comfy, template: studio.template, manifest: studio.manifest, characters: [], chosen: studio.models || {} })
      facts.packs = r.items.filter((i) => i.kind === 'node_pack').map((i) => ({ label: i.label, status: i.status, detail: i.detail }))
      facts.models = r.items.filter((i) => i.kind === 'model').map((i) => ({ label: i.label, status: i.status, file: i.status === 'ok' ? i.detail : null, optional: !!i.optional }))
    } catch (err) {
      facts.setupError = err?.message || String(err)
    }
    if (where === 'local') {
      try {
        const paths = await comfy.req('/internal/folder_paths', { timeout: 8000 })
        const dirs = (paths.custom_nodes || []).map((x) => (Array.isArray(x) ? x[0] : x)).filter((d) => d && fs.existsSync(d))
        const { folders, more } = customNodeFolders(dirs)
        facts.folders = folders
        facts.foldersMore = more
      } catch {}
    }
  }

  // the failed render: its own record when the box named one, else the newest that failed
  let job = failedJob(studio.dataDir, failure?.jobId || null)
  if (failure?.jobId && job && job.id !== failure.jobId) job = null
  if (!job && failure && (failure.error || failure.kind)) job = { kind: failure.kind || null, error: failure.error || '', where: comfy.remote ? 'cloud' : 'local' }
  if (job) {
    facts.job = {
      kind: typeof job.kind === 'string' ? job.kind : null,
      where: job.where,
      createdAt: job.createdAt || null,
      finishedAt: job.finishedAt || null,
      settings: jobSettings(job, { models: !leaveOutModels }),
      explain: explainFailure(job.error, { where: job.where, kind: job.kind }),
      error: job.error || ''
    }
    if (facts.job.explain) facts.job.explain = { title: facts.job.explain.title, why: facts.job.explain.why }
  }

  let characters = []
  let projects = []
  try {
    characters = studio.characters()
  } catch {}
  try {
    projects = studio.listProjects()
  } catch {}
  const secrets = privateValues({ settings, characters, projects, job, extra: [comfy.url, comfy.token, comfy.apiKey] })
  const text = buildReport(facts, { home, user, secrets, leaveOutModels })
  return { text, facts }
}

function safeUser() {
  try {
    return os.userInfo().username
  } catch {
    return process.env.USERNAME || process.env.USER || ''
  }
}

// The file's name: the date only, nothing about the person
export const reportFileName = (now = new Date()) => `IV Studio problem report ${now.toISOString().slice(0, 10)}.txt`
