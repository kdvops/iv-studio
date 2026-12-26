// The prompt writer on an OpenAI-compatible server (GitHub #15): llama.cpp's llama-server, llama-swap, vLLM,
// LM Studio, LiteLLM, LocalAI, OpenAI itself, or anything else that serves /v1/chat/completions.
// Settings → Prompt writer → OpenAI-compatible holds the address, model, whether it sees pictures, and an
// optional key and extra headers (both stored encrypted by the app). The app and the MCP server each set where
// the settings come from with setLlmSource; the MCP server reads the key and headers from its environment
// (IV_STUDIO_LLM_KEY or OPENAI_API_KEY, IV_STUDIO_LLM_HEADERS), because only the app can unseal them.
// Everything that writes with the "local" writer (prompts, stories, reviews, Projects, Remake, Rebuild, Sounds)
// goes through prompter.js localChat, which calls openaiChat here when this server is the chosen writer.

let source = () => ({})
export function setLlmSource(fn) {
  source = typeof fn === 'function' ? fn : () => ({})
}

// { provider: 'ollama' | 'openai', url, model, vision, key, headers, unload, unloadUrl, unloadKey }
// unload: Settings → Prompt writer → OpenAI-compatible → Unload before renders (releaseWriterServer); unloadUrl and
// unloadKey: its optional Unload address and that address's own key
export function llmConfig() {
  let c = {}
  try {
    c = source() || {}
  } catch {}
  let url = ''
  try {
    url = normalizeApiBase(c.url)
  } catch {}
  return { provider: c.provider === 'openai' ? 'openai' : 'ollama', url, model: String(c.model || '').trim(), vision: !!c.vision, key: String(c.key || '').trim(), headers: c.headers && typeof c.headers === 'object' ? c.headers : {}, unload: !!c.unload, unloadUrl: String(c.unloadUrl || '').trim(), unloadKey: String(c.unloadKey || '').trim() }
}

// "localhost:8080", "http://host:8080/v1/", "https://api.openai.com/v1/chat/completions" -> the API base that
// /models and /chat/completions hang off. A bare host gets /v1, which every server above uses.
export function normalizeApiBase(v) {
  let s = String(v ?? '').trim()
  if (!s) return ''
  // "localhost:8080" has no "://", and Node's URL would read "localhost:" as a scheme
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s.replace(/^\/+/, '')}`
  const u = new URL(s)
  if (!/^https?:$/.test(u.protocol)) throw new Error('bad protocol')
  let p = u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '')
  if (!p) p = '/v1'
  if (u.hostname === '0.0.0.0') u.hostname = '127.0.0.1'
  return `${u.protocol}//${u.host}${p}`
}

// Extra headers, one per line as "Name: value". Returns { name: value }; throws on a line it can't read.
export function parseHeaders(text) {
  const out = {}
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const i = line.indexOf(':')
    const name = i > 0 ? line.slice(0, i).trim() : ''
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) throw new Error(`"${line.slice(0, 40)}" isn't a header. Write one per line, like X-Api-Version: 2.`)
    out[name] = line.slice(i + 1).trim()
  }
  return out
}

const headersOf = (cfg) => ({ 'content-type': 'application/json', ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}), ...cfg.headers })
const say = (cfg) => `the OpenAI-compatible server at ${cfg.url || '(no address)'}`
const Say = (cfg) => `The OpenAI-compatible server at ${cfg.url || '(no address)'}`

async function errorText(r) {
  const t = await r.text().catch(() => '')
  try {
    const j = JSON.parse(t)
    return String(j.error?.message || j.error || j.message || t).slice(0, 300)
  } catch {
    return t.slice(0, 300)
  }
}

// The models the server offers (GET /models). Some servers don't list; that's an empty list, not an error.
export async function openaiModels(cfg = llmConfig(), { timeoutMs = 5000 } = {}) {
  if (!cfg.url) throw new Error('Enter the server address first, like http://localhost:8080/v1.')
  let r
  try {
    r = await fetch(`${cfg.url}/models`, { headers: headersOf(cfg), signal: AbortSignal.timeout(timeoutMs) })
  } catch (err) {
    throw new Error(`Nothing answered at ${cfg.url}. Check the address and that the server is running.${err?.name === 'TimeoutError' ? ' (It took too long.)' : ''}`)
  }
  if (r.status === 401 || r.status === 403) throw new Error(`${say(cfg)} refused the key (${r.status}): ${await errorText(r)}`)
  if (!r.ok) return []
  const j = await r.json().catch(() => ({}))
  const list = Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : Array.isArray(j) ? j : []
  return list.map((m) => (typeof m === 'string' ? m : m.id || m.name || m.model)).filter(Boolean)
}

// Is the writer ready? { ok, url, models, error }. Used by Settings and before writing.
export async function openaiStatus(cfg = llmConfig()) {
  if (!cfg.url) return { ok: false, url: '', models: [], error: 'No address yet.' }
  try {
    const models = await openaiModels(cfg)
    return { ok: true, url: cfg.url, models, error: null }
  } catch (err) {
    return { ok: false, url: cfg.url, models: [], error: err.message }
  }
}

// Unload before renders (GitHub #98): a writer server that holds the GPU, like Strata with a big model, lets it go
// before a render on this PC, so the render gets the memory. Off unless the person turns it on. It never throws and
// never waits long: a server that is busy (409), says no or doesn't answer within timeoutMs just means the render
// starts anyway. Nothing counts as unloaded unless the server says so in JSON, and the GPU shows it:
//   1. Where it asks: the Unload address when one is set (cfg.unloadUrl, with its own key cfg.unloadKey and nothing of
//      the writer's), else the writer address's /unload (so /v1/unload for a /v1 address) and then the server root's
//      /unload if that route isn't there, with the writer's key and headers. An address ending in /unload is used as
//      it is.
//   2. What counts: a 2xx answer whose body is a JSON object that doesn't report an error. Eriktesla's Strata 0.2.x
//      desktop app (1.2.7, #98) answers 404 on /v1/unload and 200 with its own web page (text/html) on every other
//      path, /unload too; 1.2.7 took that page for an unload while the model stayed on the GPU. A web page, plain text
//      or an empty answer is "no unload route here", as is a 404 or 405, and the next address is tried.
//      LM Studio has no /unload route (it answers 200 with {"error": "Unexpected endpoint or method"}): its own API
//      lists what is loaded (GET /api/v1/models, LM Studio 0.4.0+) and lets one go (POST /api/v1/models/unload). Only
//      the writer's own model is asked for.
//   3. The check: with gpuFree (bytes free on this PC's GPUs, or null when they can't be read) and an address on this
//      PC, the GPU's free memory is read before asking and again after the JSON answer, until it settles, for at most
//      a few seconds. Nothing freed means not unloaded ("the writer answered but no GPU memory was freed").
// Returns { ok, url, status, error, answered, freed, gpu, noRoute } or { ok: false, skipped: true } when it's off.
//   answered: the server said yes in JSON. gpu: 'freed', 'none' (nothing freed), 'unread' (no reading) or
//   'skipped' (not on this PC, or no gpuFree). freed: bytes. fetchFn, pollMs: for tests.
export const MIN_FREED = 256 * 1024 ** 2
export async function releaseWriterServer(cfg = llmConfig(), { timeoutMs = 15000, fetchFn = fetch, gpuFree = null, pollMs = 500, onlyHere = false } = {}) {
  if (!cfg?.unload || !(cfg.url || cfg.unloadUrl)) return { ok: false, skipped: true }
  let urls
  try {
    urls = unloadUrls(cfg)
  } catch {
    return { ok: false, url: cfg.unloadUrl || cfg.url, error: cfg.unloadUrl ? 'The Unload address can’t be read.' : 'That address can’t be read.' }
  }
  if (onlyHere && !onThisPc(urls[0])) return { ok: false, skipped: true }
  const own = !!String(cfg.unloadUrl || '').trim()
  const who = own ? `The unload address ${urls[0]}` : 'The writer'
  const headers = own ? { 'content-type': 'application/json', accept: 'application/json', ...(cfg.unloadKey ? { authorization: `Bearer ${cfg.unloadKey}` } : {}) } : { accept: 'application/json', ...headersOf(cfg) }
  const started = Date.now()
  const check = typeof gpuFree === 'function' && onThisPc(urls[0])
  const before = check ? await readFree(gpuFree) : null
  let last = null
  const tried = []
  for (const url of urls) {
    let r
    try {
      r = await fetchFn(url, { method: 'POST', headers, signal: AbortSignal.timeout(Math.max(1000, timeoutMs - (Date.now() - started))) })
    } catch (err) {
      return { ok: false, url, error: err?.name === 'TimeoutError' ? `${who} didn’t unload within ${Math.round(timeoutMs / 1000)} s.` : `Nothing answered at ${url}.` }
    }
    const a = await unloadAnswer(r)
    tried.push({ url, status: r.status, what: a.what })
    if (r.ok && a.json && !a.refused) {
      const done = { ok: true, url, status: r.status, answered: true, gpu: 'skipped', freed: null }
      if (!check) return done
      return { ...done, ...(await gpuCheck(gpuFree, before, { started, timeoutMs, pollMs, who: own ? 'The unload address' : 'The writer' })) }
    }
    if (r.ok && a.json && !NO_ENDPOINT.test(a.message)) return { ok: false, url, status: r.status, error: `${who} said it didn’t unload${a.message ? `: ${a.message}` : '.'}` }
    // a page, plain text, nothing, or no such route: try the next address
    if (r.ok || r.status === 404 || r.status === 405) {
      last = { ok: false, url, status: r.status, noRoute: true }
      continue
    }
    return { ok: false, url, status: r.status, error: r.status === 409 ? `${who} is busy answering, so it kept the model.` : a.message || `It answered ${r.status}.` }
  }
  if (!own) {
    const lm = await lmStudioUnload(new URL(urls[0]).origin, cfg, { fetchFn, headers, ms: Math.max(1000, timeoutMs - (Date.now() - started)) })
    if (lm?.error) return { ok: false, url: lm.url, error: lm.error }
    if (lm) {
      const done = { ok: true, url: lm.url, status: 200, answered: true, gpu: 'skipped', freed: null, models: lm.models }
      if (!check || !lm.models.length) return done
      return { ...done, ...(await gpuCheck(gpuFree, before, { started, timeoutMs, pollMs, who: 'LM Studio' })) }
    }
  }
  const seen = tried.map((t) => `${t.url} answered ${t.what}`).join(', and ')
  return { ...last, error: `${who} didn’t unload: this address has no unload route (${seen}).${own ? '' : ' If your server unloads somewhere else, like Strata’s model server, enter that as the Unload address.'}` }
}

// LM Studio's answer to a path it doesn't have: 200, {"error": "Unexpected endpoint or method. (POST /v1/unload)"}
const NO_ENDPOINT = /unexpected endpoint|unknown endpoint/i

// LM Studio's own API: what it has loaded, and the writer's model let go. null when this server isn't LM Studio (or is
// older than 0.4.0); { url, models: [ids let go] } or { url, error }. Other models someone loaded there stay.
async function lmStudioUnload(origin, cfg, { fetchFn, headers, ms }) {
  let list
  try {
    const r = await fetchFn(`${origin}/api/v1/models`, { headers, signal: AbortSignal.timeout(ms) })
    list = r.ok ? await r.json() : null
  } catch {}
  if (!Array.isArray(list?.models) || !list.models.some((m) => Array.isArray(m?.loaded_instances))) return null
  const url = `${origin}/api/v1/models/unload`
  const want = String(cfg.model || '').trim()
  const key = want.split('@')[0] // "model@q8_0" names one variant of "model"
  const ids = list.models.flatMap((m) => (m.loaded_instances || []).filter((i) => i?.id && (!want || i.id === want || m.key === want || m.key === key || i.id.split(':')[0] === key)).map((i) => i.id))
  const gone = []
  for (const id of ids) {
    try {
      const r = await fetchFn(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ instance_id: id }), signal: AbortSignal.timeout(ms) })
      const a = await unloadAnswer(r)
      if (!r.ok || !a.json || a.refused) return { url, error: `LM Studio didn’t unload ${id}${a.message ? `: ${a.message}` : ` (${r.status}).`}` }
      gone.push(id)
    } catch (err) {
      return { url, error: err?.name === 'TimeoutError' ? 'LM Studio didn’t unload in time.' : `Nothing answered at ${url}.` }
    }
  }
  return { url, models: gone }
}

// The addresses releaseWriterServer asks, in order (see above). Throws on an address it can't read.
export function unloadUrls(cfg) {
  if (String(cfg.unloadUrl || '').trim()) {
    const u = new URL(normalizeUnloadUrl(cfg.unloadUrl))
    const p = u.pathname.replace(/\/+$/, '')
    if (/\/unload$/i.test(p)) return [`${u.origin}${p}`]
    return [`${u.origin}${p}/unload`, ...(p ? [`${u.origin}/unload`] : [])]
  }
  const base = normalizeApiBase(cfg.url)
  const origin = new URL(base).origin
  return [`${base}/unload`, ...(origin !== base ? [`${origin}/unload`] : [])]
}

// Settings → Unload address: "127.0.0.1:47832", "http://host:port/v1/unload" -> a full http(s) address, kept as
// written apart from the scheme and a trailing slash ('' clears it). Throws on one it can't read.
export function normalizeUnloadUrl(v) {
  let s = String(v ?? '').trim()
  if (!s) return ''
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s.replace(/^\/+/, '')}`
  const u = new URL(s)
  if (!/^https?:$/.test(u.protocol)) throw new Error('bad protocol')
  if (u.hostname === '0.0.0.0') u.hostname = '127.0.0.1'
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`
}

// Is this address on this PC? Only then can this PC's GPU show the unload.
function onThisPc(url) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

// An unload answer: { json, refused, message, what }. json: the body is a JSON object (never a web page).
// refused: that JSON reports an error (error, ok: false, success: false, unloaded: false, status: 'error').
async function unloadAnswer(r) {
  const type = String(r.headers?.get?.('content-type') || '').toLowerCase()
  const text = await r.text().catch(() => '')
  const page = /text\/html|application\/xhtml/.test(type) || /^\s*<(!doctype|html|head|body)\b/i.test(text)
  let body
  if (!page) {
    try {
      body = JSON.parse(text)
    } catch {}
  }
  const json = !!body && typeof body === 'object' && !Array.isArray(body)
  const errField = json && (body.error || (body.status && /^(error|fail(ed|ure)?)$/i.test(String(body.status)) ? body.status : null))
  const refused = json && (!!errField || body.ok === false || body.success === false || body.unloaded === false)
  const said = json ? (errField && (errField.message || errField)) || body.message || body.detail || '' : page ? '' : text.trim()
  const message = (typeof said === 'string' ? said : JSON.stringify(said)).slice(0, 300)
  const what = page ? `${r.status} with a web page` : json ? `${r.status}` : text.trim() ? `${r.status} without JSON` : `${r.status} with nothing`
  return { json, refused, message, what }
}

const readFree = async (gpuFree) => {
  try {
    const v = await gpuFree()
    return Number.isFinite(v) ? v : null
  } catch {
    return null
  }
}

// After a yes in JSON: read the GPU's free memory until it has grown and settled, or until the time is up (at most
// what's left of timeoutMs, never under 1.5 s and never over 6 s; 3 s with no change at all ends it early).
async function gpuCheck(gpuFree, before, { started, timeoutMs, pollMs, who }) {
  if (before == null) return { gpu: 'unread', freed: null, note: 'IV Studio couldn’t read the GPU’s memory to check.' }
  const wait = Math.min(6000, Math.max(1500, timeoutMs - (Date.now() - started)))
  const end = Date.now() + wait
  const quiet = Date.now() + Math.min(3000, wait)
  let now = before
  let prev = before
  let read = false
  while (Date.now() < end) {
    await new Promise((res) => setTimeout(res, pollMs))
    const v = await readFree(gpuFree)
    if (v == null) continue
    read = true
    now = v
    const grew = now - before
    // freed and no longer growing: done
    if (grew >= MIN_FREED && now - prev < 64 * 1024 ** 2) break
    if (grew < 64 * 1024 ** 2 && Date.now() >= quiet) break
    prev = now
  }
  if (!read) return { gpu: 'unread', freed: null, note: 'IV Studio couldn’t read the GPU’s memory to check.' }
  const freed = Math.max(0, now - before)
  if (freed >= MIN_FREED) return { gpu: 'freed', freed }
  return { ok: false, gpu: 'none', freed, error: `${who} answered, but no GPU memory was freed. It may have had nothing loaded, or the model is held somewhere this address can’t unload.` }
}

// What each server accepted for structured answers, by address, so the next call starts with what works:
// 'json_schema' (OpenAI, vLLM, llama.cpp, LM Studio), then 'json_object', then plain text.
const formatFor = new Map()
const FORMATS = ['json_schema', 'json_object', 'none']
const responseFormat = (f, schema) => (f === 'json_schema' ? { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } } : f === 'json_object' ? { type: 'json_object' } : undefined)

// One answer. messages: [{ role, content, images?: [base64 JPEG] }], Ollama's shape, turned into OpenAI's here.
// Returns the reply text (the JSON is parsed by the caller).
export async function openaiChat({ cfg = llmConfig(), model, system, messages, schema, temperature = 0.5, maxTokens = 6000, timeoutMs = 600000 }) {
  if (!cfg.url) throw new Error('The OpenAI-compatible writer has no address. Enter it in Settings → Prompt writer.')
  const name = model || cfg.model
  if (!name) throw new Error('Choose the model for the OpenAI-compatible writer in Settings → Prompt writer.')
  const jsonNote = schema ? `\n\nAnswer with one JSON object that matches this JSON schema, and nothing else:\n${JSON.stringify(schema)}` : ''
  const convert = (m) => {
    const imgs = cfg.vision ? m.images || [] : []
    if (!imgs.length) return { role: m.role, content: m.content }
    return { role: m.role, content: [{ type: 'text', text: m.content }, ...imgs.map((b) => ({ type: 'image_url', image_url: { url: String(b).startsWith('data:') ? b : `data:image/jpeg;base64,${b}` } }))] }
  }
  const start = schema ? Math.max(0, FORMATS.indexOf(formatFor.get(cfg.url) || 'json_schema')) : 2
  let last = ''
  for (let i = start; i < FORMATS.length; i++) {
    const f = FORMATS[i]
    const body = {
      model: name,
      stream: false,
      temperature,
      max_tokens: maxTokens,
      // the schema goes in the system message too: json_object and plain servers need it, and it helps the rest
      messages: [{ role: 'system', content: `${system || ''}${f === 'json_schema' ? '' : jsonNote}`.trim() }, ...messages.map(convert)]
    }
    const rf = schema && responseFormat(f, schema)
    if (rf) body.response_format = rf
    let r
    try {
      r = await fetch(`${cfg.url}/chat/completions`, { method: 'POST', headers: headersOf(cfg), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
    } catch (err) {
      throw new Error(err?.name === 'TimeoutError' ? `${say(cfg)} took too long to answer.` : `Nothing answered at ${cfg.url}. Check the address in Settings → Prompt writer and that the server is running.`)
    }
    if (r.ok) {
      const j = await r.json().catch(() => ({}))
      const msg = j.choices?.[0]?.message || {}
      const text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map((p) => p.text || '').join('') : ''
      if (schema) formatFor.set(cfg.url, f)
      return text
    }
    last = await errorText(r)
    if (r.status === 401 || r.status === 403) throw new Error(`${say(cfg)} refused the key (${r.status}): ${last}`)
    if (r.status === 404 && /model/i.test(last)) throw new Error(`${say(cfg)} doesn't have the model "${name}": ${last}`)
    // a server that can't take pictures says so: tell the person to switch it off rather than guessing
    if (cfg.vision && /image|vision|multimodal|image_url/i.test(last) && !/response_format|json_schema|json_object|grammar|schema/i.test(last)) throw new Error(`${say(cfg)} can't take pictures with "${name}": ${last} Turn off "It can see pictures" in Settings → Prompt writer, or choose a vision model.`)
    // otherwise a 400/422/500 on the structured format: try the next, plainer one
    if (![400, 404, 415, 422, 500, 501].includes(r.status)) break
  }
  throw new Error(`${say(cfg)}: ${last || 'it refused the request.'}`)
}
