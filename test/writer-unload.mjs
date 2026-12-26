// Unload before renders, done honestly (GitHub #98, Eriktesla on 1.2.7). With the Strata desktop app as the writer at
// http://127.0.0.1:47831/v1, POST /v1/unload answered 404 {"error":"No route for POST /v1/unload"} and POST /unload
// answered 200 with Strata's own web page (text/html, its app shell answers every unknown path). 1.2.7 took that 200 for
// an unload, while the GPU stayed at 28.2 GB and Strata's /health still said "loaded": true. Strata unloads on its
// model server's own port, with its own key. Now:
//   1. only a JSON yes counts; a web page, plain text, nothing, 404 or 405 means "this address has no unload route"
//   2. an optional Unload address with its own key is asked instead of the writer's address (never the writer's key)
//   3. the GPU's free memory is read before and after, and nothing freed is said plainly
// All against stand-ins: a Strata-like desktop host, a model server on another port with a key, and nvidia-smi.
//   node test/writer-unload.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { releaseWriterServer, unloadUrls, normalizeUnloadUrl, llmConfig, setLlmSource, MIN_FREED } from '../src/service/llm.js'
import { DriverGpu, gpuFreeReader } from '../src/service/gpustat.js'
import { Studio } from '../src/service/studio.js'
import { readSettings, writeSettings } from '../src/service/paths.js'

let failed = 0
let passed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  ok ? passed++ : failed++
}
const here = path.dirname(fileURLToPath(import.meta.url))
const read = (p) => fs.readFileSync(path.join(here, p), 'utf8')
const MIB = 1024 ** 2
const GIB = 1024 ** 3

// ---------- the stand-ins ----------
// This PC's GPU: 24 GB, the writer's model holds 20 GB of it while loaded. smi() is what nvidia-smi would print.
const gpu = { total: 24564, idle: 3960, model: 20480, loaded: true }
const usedMib = () => gpu.idle + (gpu.loaded ? gpu.model : 0)
const smi = () => `0, NVIDIA GeForce RTX 4090, ${gpu.total}, ${usedMib()}, ${gpu.total - usedMib()}\n`
let gpuReads = 0
const gpuFree = async () => (gpuReads++, (gpu.total - usedMib()) * MIB)

const seen = []
const listen = async (handler) => {
  const s = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => handler(req, res, body))
  })
  await new Promise((r) => s.listen(0, '127.0.0.1', r))
  return s
}
const json = (res, code, v) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)))
const PAGE = '<!doctype html><html><head><title>Strata</title></head><body><div id="root"></div></body></html>'

// The Strata desktop host (the writer address): /v1/chat/completions and /health work, /v1/unload is 404 in JSON,
// and every other path is its web page with a 200.
let hostMode = 'strata'
const host = await listen((req, res, body) => {
  seen.push({ at: 'host', method: req.method, url: req.url, auth: req.headers.authorization || '', team: req.headers['x-team'] || '' })
  if (hostMode === 'hang') return
  if (req.url === '/health') return json(res, 200, { ok: true, loaded: gpu.loaded })
  if (req.url === '/v1/unload') return json(res, 404, { error: 'No route for POST /v1/unload' })
  if (hostMode === 'plain') return res.writeHead(200, { 'content-type': 'text/plain' }), res.end('OK')
  if (hostMode === 'empty') return res.writeHead(204), res.end()
  if (hostMode === 'page-no-type') return res.writeHead(200), res.end(PAGE)
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(PAGE)
})
// Strata's model server: its own port and its own key; POST /v1/unload lets the model go.
let modelMode = 'ok'
const MODEL_KEY = 'model-key-123'
const model = await listen((req, res) => {
  seen.push({ at: 'model', method: req.method, url: req.url, auth: req.headers.authorization || '', team: req.headers['x-team'] || '', accept: req.headers.accept || '' })
  if (req.headers.authorization !== `Bearer ${MODEL_KEY}`) return json(res, 401, { error: 'unauthorized' })
  if (req.method !== 'POST' || req.url !== '/v1/unload') return json(res, 404, { error: 'not found' })
  if (modelMode === 'refuse') return json(res, 200, { ok: false, error: 'a generation is running' })
  if (modelMode === 'noop') return json(res, 200, { ok: true })
  gpu.loaded = false
  process.env.SMI_STANDIN_OUT = smi()
  json(res, 200, { ok: true, unloaded: true })
})
const HOST = `http://127.0.0.1:${host.address().port}`
const MODEL = `http://127.0.0.1:${model.address().port}`
const health = async () => (await (await fetch(`${HOST}/health`)).json()).loaded
const reset = () => {
  seen.length = 0
  gpu.loaded = true
  gpuReads = 0
  hostMode = 'strata'
  modelMode = 'ok'
  process.env.SMI_STANDIN_OUT = smi()
}
// the writer as Eriktesla set it up: Strata's desktop host, a writer key and an extra header
const cfg = (more = {}) => ({ provider: 'openai', url: `${HOST}/v1`, model: 'qwen', key: 'sk-writer', headers: { 'X-Team': 'iv' }, unload: true, ...more })
const fast = { gpuFree, pollMs: 100 }

// ---------- 1. Strata's desktop host: no unload route, and nothing claims success ----------
reset()
let r = await releaseWriterServer(cfg(), fast)
check('#98 Strata host: /v1/unload (404) then /unload (200, its web page) is not an unload', !r.ok && !r.answered && r.noRoute && seen.filter((s) => s.at === 'host' && s.method === 'POST').map((s) => s.url).join() === '/v1/unload,/unload', JSON.stringify({ r, seen }))
check('#98 it says plainly the writer didn’t unload and the address has no unload route', /^The writer didn’t unload: this address has no unload route/.test(r.error) && /\/v1\/unload answered 404/.test(r.error) && /\/unload answered 200 with a web page/.test(r.error), r.error)
check('#98 it points to the Unload address', /enter that as the Unload address/.test(r.error), r.error)
check('#98 and the model really is still loaded (stand-in /health)', (await health()) === true)
check('#98 no GPU polling after a non-answer (only the before reading)', gpuReads === 1, `${gpuReads} reads`)
for (const [mode, what] of [
  ['page-no-type', 'a web page with no content type'],
  ['plain', 'plain text "OK"'],
  ['empty', 'a 204 with nothing']
]) {
  reset()
  hostMode = mode
  r = await releaseWriterServer(cfg(), fast)
  check(`#98 ${what} on /unload is not an unload either`, !r.ok && r.noRoute && /no unload route/.test(r.error), JSON.stringify(r))
}

// ---------- 2. the Unload address, with its own key ----------
reset()
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), fast)
check('#98 Unload address: asked there only, once, with its own key', r.ok && r.answered && seen.length === 1 && seen[0].at === 'model' && seen[0].url === '/v1/unload' && seen[0].auth === `Bearer ${MODEL_KEY}`, JSON.stringify({ r, seen }))
check('#98 the writer’s key and extra headers never go to the Unload address', seen.every((s) => !/sk-writer/.test(s.auth) && !s.team))
check('#98 it asks for JSON', /application\/json/.test(seen[0]?.accept || ''))
check('#98 the GPU shows it: about 20 GB freed, counted as unloaded', r.gpu === 'freed' && Math.abs(r.freed - 20480 * MIB) < MIB && (await health()) === false, JSON.stringify(r))
check('#98 the answer never carries a key', !/model-key|sk-writer/.test(JSON.stringify(r)))

reset()
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: 'wrong' }), fast)
check('#98 a wrong unload key: not unloaded, the server’s words kept', !r.ok && !r.answered && r.status === 401 && /unauthorized/.test(r.error) && (await health()) === true, JSON.stringify(r))
reset()
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload` }), fast)
check('#98 no unload key: the writer’s key is not sent instead', !r.ok && seen[0]?.auth === '', JSON.stringify(seen))

reset()
modelMode = 'refuse'
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), fast)
check('#98 a 200 whose JSON says no ({ ok: false, error }) is not an unload', !r.ok && !r.answered && /said it didn’t unload: a generation is running/.test(r.error), JSON.stringify(r))

// ---------- 3. the GPU check ----------
reset()
modelMode = 'noop'
let t0 = Date.now()
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), fast)
let took = Date.now() - t0
check('#98 a JSON yes but nothing freed: not unloaded, and it says so', !r.ok && r.answered && r.gpu === 'none' && r.freed === 0 && /answered, but no GPU memory was freed/.test(r.error), JSON.stringify(r))
check('#98 nothing freed gives up after about 3 s, not the full 15', took < 4500, `${took} ms`)

reset()
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), { gpuFree: async () => null, pollMs: 100 })
check('#98 the GPU can’t be read (no NVIDIA driver, no local ComfyUI): the JSON yes stands, and it says it couldn’t check', r.ok && r.gpu === 'unread' && /couldn’t read the GPU’s memory/.test(r.note), JSON.stringify(r))
reset()
r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), { gpuFree: async () => { throw new Error('smi broke') }, pollMs: 100 })
check('#98 a GPU reading that throws is the same as none', r.ok && r.gpu === 'unread', JSON.stringify(r))

// an address on another computer: this PC's GPU says nothing about it, so it isn't read
{
  let asked = 0
  const remote = async (url) => (asked++, new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  gpuReads = 0
  r = await releaseWriterServer(cfg({ url: 'http://192.168.50.20:8080/v1' }), { gpuFree, fetchFn: remote })
  check('#98 a writer on another computer: the JSON yes counts, this PC’s GPU isn’t read', r.ok && r.gpu === 'skipped' && gpuReads === 0 && asked === 1, JSON.stringify(r))
}

// the real reading path: gpustat's driver reader through the nvidia-smi stand-in, which the unload changes
{
  reset()
  const reader = gpuFreeReader({ driver: new DriverGpu({ exe: () => path.join(here, 'fixtures', 'smi-standin.mjs') }) })
  check('#98 the driver reader gives this PC’s free memory', (await reader()) === (gpu.total - usedMib()) * MIB)
  r = await releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), { gpuFree: reader, pollMs: 200 })
  check('#98 through nvidia-smi (stand-in): 20 GB freed', r.ok && r.gpu === 'freed' && Math.abs(r.freed - 20480 * MIB) < MIB, JSON.stringify(r))
  reset()
  r = await releaseWriterServer(cfg(), { gpuFree: reader, pollMs: 200 })
  check('#98 through nvidia-smi, Strata’s host alone: still not unloaded', !r.ok && r.noRoute, JSON.stringify(r))
}
{
  const smiTwo = { read: async () => [{ free: 2 * GIB }, { free: 10 * GIB }] }
  check('#98 two NVIDIA cards: their free memory together (the writer may be on the other card)', (await gpuFreeReader({ driver: smiTwo })()) === 12 * GIB)
  const none = { read: async () => null }
  const comfy = (more) => ({ url: 'http://127.0.0.1:8188', remote: false, systemStats: async () => ({ devices: [{ vram_free: 7 * GIB }] }), ...more })
  check('#98 no driver: a ComfyUI on this PC stands in', (await gpuFreeReader({ driver: none, comfy: () => comfy() })()) === 7 * GIB)
  check('#98 no driver and ComfyUI elsewhere or in the cloud: nothing to check with', (await gpuFreeReader({ driver: none, comfy: () => comfy({ url: 'http://192.168.1.9:8188' }) })()) === null && (await gpuFreeReader({ driver: none, comfy: () => comfy({ remote: true }) })()) === null && (await gpuFreeReader({ driver: none })()) === null)
  check('#98 ComfyUI not answering: null, never throws', (await gpuFreeReader({ driver: none, comfy: () => comfy({ systemStats: async () => { throw new Error('down') } }) })()) === null)
}

// ---------- the rest of the feature as it was ----------
reset()
r = await releaseWriterServer(cfg({ unload: false, unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), fast)
check('#98 off (the default): nothing asked, the GPU not read', r.skipped && seen.length === 0 && gpuReads === 0)
reset()
hostMode = 'hang'
t0 = Date.now()
r = await releaseWriterServer(cfg(), { ...fast, timeoutMs: 600 })
took = Date.now() - t0
check('#98 no answer: gives up after its time limit and says so', !r.ok && /didn’t unload within/.test(r.error) && took < 2500, `${took} ms ${JSON.stringify(r)}`)
hostMode = 'strata'

// where it asks
check('#98 addresses: writer /v1 -> /v1/unload, then the root’s /unload', unloadUrls({ url: 'http://127.0.0.1:47831/v1' }).join() === 'http://127.0.0.1:47831/v1/unload,http://127.0.0.1:47831/unload')
check('#98 an Unload address ending in /unload is used as it is', unloadUrls({ url: 'x', unloadUrl: 'http://127.0.0.1:47832/v1/unload/' }).join() === 'http://127.0.0.1:47832/v1/unload')
check('#98 an Unload address without /unload: its path’s /unload, then the root’s', unloadUrls({ unloadUrl: '127.0.0.1:47832/v1' }).join() === 'http://127.0.0.1:47832/v1/unload,http://127.0.0.1:47832/unload' && unloadUrls({ unloadUrl: 'localhost:47832' }).join() === 'http://localhost:47832/unload')
check('#98 Unload address tidying: scheme added, 0.0.0.0 is this PC, empty clears it', normalizeUnloadUrl('0.0.0.0:9000/unload') === 'http://127.0.0.1:9000/unload' && normalizeUnloadUrl('  ') === '' && normalizeUnloadUrl('https://box.lan:8443/api/unload/') === 'https://box.lan:8443/api/unload')
{
  let threw = false
  try {
    normalizeUnloadUrl('ftp://x/unload')
  } catch {
    threw = true
  }
  check('#98 an address that isn’t http(s) is refused', threw)
}
r = await releaseWriterServer(cfg({ unloadUrl: 'http://[bad' }), fast)
check('#98 an Unload address that can’t be read: says so, never throws', !r.ok && /Unload address can’t be read/.test(r.error), JSON.stringify(r))
setLlmSource(() => cfg({ unloadUrl: ` ${MODEL}/v1/unload `, unloadKey: ` ${MODEL_KEY} ` }))
check('#98 llmConfig carries the Unload address and key', llmConfig().unloadUrl === `${MODEL}/v1/unload` && llmConfig().unloadKey === MODEL_KEY)
setLlmSource(null)

// before a render: Strata's host alone never holds the render up or claims success
{
  reset()
  const order = []
  const self = { comfy: { remote: false, freeMemory: async () => order.push('free') }, beforeRender: async () => order.push('before'), releaseWriter: () => releaseWriterServer(cfg(), fast), lastFamily: async () => 'other' }
  t0 = Date.now()
  await Studio.prototype.makeRoom.call(self, 'previews')
  check('#98 a render with Strata’s host: the render goes on, and the record says it didn’t unload', order.join() === 'before,free' && self.lastWriterRelease?.ok === false && self.lastWriterRelease?.noRoute && Date.now() - t0 < 3000, JSON.stringify(self.lastWriterRelease))
  reset()
  self.releaseWriter = () => releaseWriterServer(cfg({ unloadUrl: `${MODEL}/v1/unload`, unloadKey: MODEL_KEY }), fast)
  t0 = Date.now()
  await Studio.prototype.makeRoom.call(self, 'previews')
  took = Date.now() - t0
  check('#98 a render with the Unload address: unloaded and checked, in about a second', self.lastWriterRelease?.ok && self.lastWriterRelease.gpu === 'freed' && took < 2500, `${took} ms ${JSON.stringify(self.lastWriterRelease)}`)
}

// ---------- the settings, the app and the MCP server ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-writer-unload-'))
  const defaults = readSettings(dir)
  check('#98 defaults: no Unload address, no unload key, switch off', defaults.openaiUnloadUrl === '' && defaults.openaiUnloadKey === null && defaults.openaiUnload === false)
  writeSettings({ openaiUnloadUrl: 'http://127.0.0.1:47832/v1/unload', openaiUnloadKey: 'sealed:xyz' }, dir)
  const back = readSettings(dir)
  check('#98 the Unload address and the sealed key are kept when saved', back.openaiUnloadUrl === 'http://127.0.0.1:47832/v1/unload' && back.openaiUnloadKey === 'sealed:xyz')
  fs.rmSync(dir, { recursive: true, force: true })
}
const main = read('../src/main/index.js')
const mcp = read('../src/mcp/server.js')
const settingsJsx = read('../src/renderer/src/components/Settings.jsx')
const llm = read('../src/service/llm.js')
check('#98 the app: the Unload address and its key unsealed only for unloading, with this PC’s GPU reading', /const writerUnloadOf = \(s\) => \(\{ \.\.\.openaiServerOf\(s\), unloadUrl: s\.openaiUnloadUrl \|\| '', unloadKey: unseal\(s\.openaiUnloadKey\) \|\| '' \}\)/.test(main) && /const unloadGpuFree = gpuFreeReader\(\{ comfy: \(\) => studio\?\.comfy \}\)/.test(main))
check('#98 the app: renders and Unload now make the same call', /studio\.releaseWriter = \(\{ now = false \} = \{\}\) => \{\s*const w = writerUnloadOf\(readSettings\(BASE\)\)\s*return releaseWriterServer\(\{ \.\.\.w, unload: w\.unload \|\| \(now && w\.provider === 'openai'\) \}, \{ gpuFree: unloadGpuFree, onlyHere: now && !w\.unload \}\)/.test(main) && /handle\('prompts:openaiUnload', \(\) => releaseWriterServer\(\{ \.\.\.writerUnloadOf\(readSettings\(BASE\)\), unload: true \}, \{ gpuFree: unloadGpuFree \}\)\)/.test(main))
check('#98 the app: the unload key is sealed, never sent to the window, never written in plain text', /patch\.openaiUnloadKey = seal\(k\)/.test(main) && /openaiUnloadKey, higgsfieldKey, openrouterKey, falKey, incognitoTicket: _it, \.\.\.rest \} = s/.test(main) && /hasOpenaiUnloadKey: !!openaiUnloadKey/.test(main) && /openaiUnloadKey: _ouk,/.test(main))
check('#98 the app: the Unload address is tidied on save and a bad one refused in plain words', /safe\.openaiUnloadUrl = normalizeUnloadUrl\(safe\.openaiUnloadUrl\)/.test(main) && /That isn’t an address\. Use host:port or a full address, like 127\.0\.0\.1:8081/.test(main))
check('#98 the MCP server: the Unload address from Settings, its key from IV_STUDIO_UNLOAD_KEY, the same GPU check', /unloadUrl: readSettings\(BASE\)\.openaiUnloadUrl \|\| '', unloadKey: process\.env\.IV_STUDIO_UNLOAD_KEY \|\| '' \}/.test(mcp) && /gpuFree: unloadGpuFree, onlyHere: now && !w\.unload/.test(mcp) && /const unloadGpuFree = gpuFreeReader\(\{ comfy: \(\) => studio\.comfy \}\)/.test(mcp))
check('#98 Settings: Unload address and Unload key next to the switch', /label="Unload address"/.test(settingsJsx) && /label="Unload key"/.test(settingsJsx) && /save\(\{ openaiUnloadUrl: unloadAddr \}\)/.test(settingsJsx) && /secrets\(\{ unloadKey \}/.test(settingsJsx) && /type="password" value=\{unloadKey\}/.test(settingsJsx))
check('#98 Settings: Unload now shows the honest result (Unloaded with what was freed, Nothing freed, Didn’t unload)', /`Unloaded · \$\{gb\(unloadTry\.freed\)\} freed`/.test(settingsJsx) && /<Pill tone="warn">Nothing freed<\/Pill>/.test(settingsJsx) && /<Pill tone="warn">Didn’t unload<\/Pill>/.test(settingsJsx))
check('#98 llm.js never logs (no keys in any log)', !/console\./.test(llm))
{
  const start = settingsJsx.indexOf('function OpenAiWriter(')
  const words = [settingsJsx.slice(start, settingsJsx.indexOf('\nfunction ', start + 10)), llm.slice(llm.indexOf('// Unload before renders'), llm.indexOf('// What each server accepted'))].join('\n')
  check('no long dashes in the new words', !/[—–]/.test(words))
}

// ---------- LM Studio (GitHub #77): no /unload route, its own API lists what is loaded and lets one go ----------
{
  let loaded = { 'qwen/qwen3-8b': ['qwen/qwen3-8b', 'qwen/qwen3-8b:2'], 'other/model': ['other/model'] }
  let refuse = false
  const asked = []
  const lms = await listen((req, res, body) => {
    asked.push(`${req.method} ${req.url} ${body}`.trim())
    if (req.method === 'GET' && req.url === '/api/v1/models') return json(res, 200, { models: Object.entries(loaded).map(([key, ids]) => ({ key, loaded_instances: ids.map((id) => ({ id })) })) })
    if (req.method === 'POST' && req.url === '/api/v1/models/unload') {
      if (refuse) return json(res, 400, { error: { message: 'busy' } })
      const { instance_id } = JSON.parse(body)
      for (const k of Object.keys(loaded)) loaded[k] = loaded[k].filter((x) => x !== instance_id)
      return json(res, 200, { instance_id })
    }
    json(res, 200, { error: `Unexpected endpoint or method. (${req.method} ${req.url})` })
  })
  const at = `http://127.0.0.1:${lms.address().port}/v1`
  const w = (more = {}) => ({ provider: 'openai', url: at, model: 'qwen/qwen3-8b', key: '', unload: true, ...more })
  r = await releaseWriterServer(w(), {})
  check('#77 LM Studio: the writer’s model is let go, every copy of it', r.ok && r.models.join() === 'qwen/qwen3-8b,qwen/qwen3-8b:2' && !loaded['qwen/qwen3-8b'].length, JSON.stringify({ r, asked }))
  check('#77 a model someone else loaded there stays', loaded['other/model'].length === 1)
  r = await releaseWriterServer(w(), {})
  check('#77 nothing of ours loaded: fine, and nothing is asked to go', r.ok && r.models.length === 0, JSON.stringify(r))
  loaded['qwen/qwen3-8b'] = ['qwen/qwen3-8b']
  refuse = true
  r = await releaseWriterServer(w(), {})
  check('#77 LM Studio says no: said plainly', !r.ok && /LM Studio didn’t unload qwen\/qwen3-8b/.test(r.error), JSON.stringify(r))
  const calls = []
  r = await releaseWriterServer(w({ url: 'http://192.168.50.20:1234/v1' }), { onlyHere: true, fetchFn: async (u) => (calls.push(u), new Response('{}')) })
  check('#77 One thing at a time leaves a writer on another PC alone', r.skipped && !calls.length, JSON.stringify({ r, calls }))
  lms.close()
}

host.close()
model.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
