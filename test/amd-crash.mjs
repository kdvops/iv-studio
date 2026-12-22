// GitHub #94: on AMD graphics cards under Windows, ComfyUI itself crashes (memory access violation, 0xC0000005) while
// it films MiniMax H3, usually on the second render after it starts (Comfy-Org/ComfyUI#17624). IV Studio can't fix
// ComfyUI, but with the AMD crash guard on (Settings → Your PC, on unless turned off) it asks ComfyUI to free its memory
// before every H3 render while ComfyUI's queue is empty, so each render starts like the first one after a start (the
// one that goes through), and a render lost on such a ComfyUI says what is known and what to do. NVIDIA, Macs, Linux and
// the cloud are unchanged. Stand-in ComfyUI only: nothing renders, and no real AMD card was used.
//   node test/amd-crash.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AMD_ISSUE_URL, AMD_LOST_JOB, freeBeforeRender, rocmWindows } from '../src/service/amdcrash.js'
import { Comfy } from '../src/service/comfy.js'
import { explainFailure } from '../src/service/failures.js'
import { readSettings } from '../src/service/paths.js'
import { Studio, LOST_JOB } from '../src/service/studio.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

// ---------- what ComfyUI's /system_stats says on each kind of PC ----------
const STATS = {
  // the reporter's: ComfyUI Desktop on Windows, RX 7900 XTX, a ROCm build of PyTorch
  amdWin: { system: { os: 'win32', pytorch_version: '2.9.1+rocm7.2.1' }, devices: [{ name: 'cuda:0 AMD Radeon RX 7900 XTX : native', type: 'cuda' }] },
  // TheRock's PyTorch names its ROCm build differently; older ComfyUI says 'nt'
  amdWinSdk: { system: { os: 'nt', pytorch_version: '2.9.1+rocmsdk20260116' }, devices: [{ name: 'cuda:0 AMD Radeon RX 9070 XT : native', type: 'cuda' }] },
  // an AMD card that the PyTorch version doesn't give away (ZLUDA and the like)
  amdWinName: { system: { os: 'win32', pytorch_version: '2.8.0' }, devices: [{ name: 'cuda:0 AMD Radeon RX 7900 XTX [ZLUDA] : native', type: 'cuda' }] },
  nvidiaWin: { system: { os: 'win32', pytorch_version: '2.12.1+cu130' }, devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 4090 : cudaMallocAsync', type: 'cuda' }] },
  amdLinux: { system: { os: 'linux', pytorch_version: '2.9.1+rocm7.2.1' }, devices: [{ name: 'cuda:0 AMD Radeon RX 7900 XTX : native', type: 'cuda' }] },
  mac: { system: { os: 'darwin', pytorch_version: '2.9.0' }, devices: [{ name: 'mps', type: 'mps' }] },
  // an AMD processor with an NVIDIA card: the CPU never counts
  cpuOnly: { system: { os: 'win32', pytorch_version: '2.12.1+cpu' }, devices: [{ name: 'cpu AMD Ryzen 5 7600X', type: 'cpu' }] }
}

// ---------- 1. telling an AMD ComfyUI on Windows apart ----------
check('a ROCm PyTorch on Windows is an AMD ComfyUI on Windows', rocmWindows(STATS.amdWin) === true)
check('TheRock’s ROCm build and the older "nt" count too', rocmWindows(STATS.amdWinSdk) === true)
check('an AMD Radeon device counts even when the PyTorch version doesn’t say ROCm', rocmWindows(STATS.amdWinName) === true)
check('NVIDIA on Windows does not', rocmWindows(STATS.nvidiaWin) === false)
check('AMD on Linux does not (the crash is reported on Windows)', rocmWindows(STATS.amdLinux) === false)
check('a Mac does not', rocmWindows(STATS.mac) === false)
check('an AMD processor does not', rocmWindows(STATS.cpuOnly) === false)
check('no answer does not', rocmWindows(null) === false && rocmWindows({}) === false)

// ---------- 2. when to free before a render ----------
const idle = { queue_running: [], queue_pending: [] }
check('guard on, an H3 graph, an AMD ComfyUI on Windows, nothing queued: free first', freeBeforeRender({ guard: true, h3: 'video', local: true, rocm: true, queue: idle }) === true)
check('H3 Image too (it shares H3’s text encoder)', freeBeforeRender({ guard: true, h3: 'image', local: true, rocm: true, queue: idle }) === true)
check('not with the guard off', freeBeforeRender({ guard: false, h3: 'video', local: true, rocm: true, queue: idle }) === false)
check('not for a graph without H3', freeBeforeRender({ guard: true, h3: null, local: true, rocm: true, queue: idle }) === false)
check('not on NVIDIA', freeBeforeRender({ guard: true, h3: 'video', local: true, rocm: false, queue: idle }) === false)
check('not on the cloud', freeBeforeRender({ guard: true, h3: 'video', local: false, rocm: true, queue: idle }) === false)
check('not while ComfyUI renders something (it would free only after it)', freeBeforeRender({ guard: true, h3: 'video', local: true, rocm: true, queue: { queue_running: [[1, 'p']], queue_pending: [] } }) === false)
check('not while renders wait (it would free only after all of them)', freeBeforeRender({ guard: true, h3: 'video', local: true, rocm: true, queue: { queue_running: [], queue_pending: [[2, 'q']] } }) === false)

// ---------- 3. Comfy.submit against a stand-in ComfyUI ----------
const stand = { stats: STATS.amdWin, running: [], pending: [], log: [], history: {} }
const body = (req) =>
  new Promise((done) => {
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => done(text))
  })
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  const text = await body(req)
  stand.log.push({ at: Date.now(), method: req.method, route: u.pathname, body: text ? JSON.parse(text) : null })
  if (u.pathname === '/system_stats' && stand.statsFail > 0) {
    stand.statsFail--
    res.statusCode = 500
    return res.end('{}')
  }
  if (u.pathname === '/system_stats') return res.end(JSON.stringify(stand.stats))
  if (u.pathname === '/queue' && req.method === 'GET') return res.end(JSON.stringify({ queue_running: stand.running.map((p, i) => [i, p, {}, {}]), queue_pending: stand.pending.map((p, i) => [i + 10, p, {}, {}]) }))
  if (u.pathname === '/prompt') return res.end(JSON.stringify({ prompt_id: `p-${stand.log.length}`, number: 1, node_errors: {} }))
  const m = u.pathname.match(/^\/history\/(.+)$/)
  if (m) return res.end(JSON.stringify(stand.history[decodeURIComponent(m[1])] ? { [m[1]]: stand.history[m[1]] } : {}))
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`

const h3Graph = () => ({ 1: { class_type: 'UNETLoader', inputs: { unet_name: 'minimax_h3_fp8.safetensors' } }, 2: { class_type: 'SaveVideo', inputs: { filename_prefix: 'iv', video: ['1', 0] } } })
const imageGraph = () => ({ 1: { class_type: 'UNETLoader', inputs: { unet_name: 'z_image_turbo_bf16.safetensors' } }, 2: { class_type: 'SaveImage', inputs: { filename_prefix: 'iv', images: ['1', 0] } } })
// one submit on a fresh client (it asks /system_stats again). Every graph here loads the same H3 model, so comfy.js's
// switch between H3 models never frees on its own.
let n = 0
async function submitOnce({ stats, guard = undefined, graph = h3Graph(), running = [], pending = [], token = null, settleMs = 60 } = {}) {
  Object.assign(stand, { stats, running, pending, log: [] })
  const c = new Comfy(url, `test-${++n}`, token)
  if (guard !== undefined) c.amdGuard = () => guard
  c.settleMs = settleMs
  await c.submit(graph)
  return stand.log.map((l) => ({ ...l }))
}
const routes = (log) => log.map((l) => `${l.method} ${l.route}`)
const frees = (log) => log.filter((l) => l.route === '/free')

try {
  // the reporter's PC, the guard on, nothing queued
  let log = await submitOnce({ stats: STATS.amdWin, guard: true })
  const free = frees(log)[0]
  const prompt = log.find((l) => l.route === '/prompt')
  check('AMD on Windows: ComfyUI is asked to free before the H3 render', free && prompt && log.indexOf(free) < log.indexOf(prompt), routes(log).join(', '))
  check('it asks to unload every model and free memory (ComfyUI then also forgets its cached results)', free?.body?.unload_models === true && free?.body?.free_memory === true, JSON.stringify(free?.body))
  check('the render goes in only after ComfyUI has had a moment to take that up', prompt && free && prompt.at - free.at >= 50, `${prompt?.at - free?.at} ms`)
  check('exactly one free, and the render is still sent', frees(log).length === 1 && !!prompt)

  for (const stats of ['amdWinSdk', 'amdWinName']) {
    log = await submitOnce({ stats: STATS[stats], guard: true })
    check(`the same for ${stats}`, frees(log).length === 1)
  }

  stand.statsFail = 1
  log = await submitOnce({ stats: STATS.amdWin, guard: true })
  check('a ComfyUI too busy to say what it runs on at first is asked again, then freed', frees(log).length === 1 && routes(log).filter((r) => r === 'GET /system_stats').length === 2, routes(log).join(', '))

  log = await submitOnce({ stats: STATS.amdWin, guard: false })
  check('AMD on Windows with the guard off: no free (as before)', frees(log).length === 0 && log.some((l) => l.route === '/prompt'), routes(log).join(', '))
  log = await submitOnce({ stats: STATS.amdWin })
  check('a Comfy without the guard wired (tests, older callers): no free', frees(log).length === 0)
  log = await submitOnce({ stats: STATS.amdWin, guard: true, running: ['other'] })
  check('AMD, guard on, ComfyUI busy rendering: no free (it would land after, not between)', frees(log).length === 0 && log.some((l) => l.route === '/prompt'))
  log = await submitOnce({ stats: STATS.amdWin, guard: true, pending: ['waiting'] })
  check('AMD, guard on, renders waiting: no free', frees(log).length === 0)
  log = await submitOnce({ stats: STATS.amdWin, guard: true, graph: imageGraph() })
  check('AMD, guard on, a graph without H3: no free', frees(log).length === 0)
  log = await submitOnce({ stats: STATS.amdWin, guard: true, token: 'cloud-token' })
  check('a cloud ComfyUI: never (not even a look at its queue for this)', frees(log).length === 0 && !log.some((l) => l.route === '/queue'), routes(log).join(', '))

  // NVIDIA, Macs and Linux: the requests are exactly what they were without the guard
  for (const stats of ['nvidiaWin', 'mac', 'amdLinux']) {
    const on = routes(await submitOnce({ stats: STATS[stats], guard: true }))
    const off = routes(await submitOnce({ stats: STATS[stats] }))
    check(`${stats}: the guard changes nothing (same requests, no free, no extra questions)`, JSON.stringify(on) === JSON.stringify(off) && !on.includes('POST /free'), `${on.join(', ')} | ${off.join(', ')}`)
  }
  const nv = routes(await submitOnce({ stats: STATS.nvidiaWin, guard: true }))
  check('NVIDIA asks /system_stats once, as before', nv.filter((r) => r === 'GET /system_stats').length === 1, nv.join(', '))

  // a failing /free never stops the render
  const c = new Comfy(url, 'test-fail')
  c.amdGuard = () => true
  c.settleMs = 0
  c.freeMemory = async () => {
    throw new Error('no')
  }
  Object.assign(stand, { stats: STATS.amdWin, running: [], pending: [], log: [] })
  const id = await c.submit(h3Graph()).catch((err) => `threw: ${err.message}`)
  check('a free that fails never stops the render', /^p-/.test(id), id)

  // ---------- 4. the Studio: its setting, and a render lost on an AMD ComfyUI ----------
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-amd94-'))
  try {
    check('the setting is on by default (it acts only on Windows with an AMD card)', readSettings(dataDir).amdCrashGuard === true)
    const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: url })
    check('Studio leaves the guard off until the app sets it', studio.comfy.amdGuard() === false)
    studio.amdCrashGuard = () => true
    check('the app’s setting reaches the ComfyUI client', studio.comfy.amdGuard() === true)
    studio.amdCrashGuard = () => false
    check('and switching it off does too', studio.comfy.amdGuard() === false)

    Object.assign(stand, { stats: STATS.amdWin, running: [], pending: [], history: {} })
    const lost = studio.recordJob({ kind: 'previews', projectId: null, name: 'amd', promptId: 'p-gone', plan: { resolved: {} } })
    let j = await studio.refreshJob(lost.id)
    check('a render lost on an AMD ComfyUI on Windows names the known ComfyUI crash', j.status === 'error' && j.lost && j.error === AMD_LOST_JOB, JSON.stringify(j))
    check('the page explains it, with Restart ComfyUI and Try again', j.explain?.id === 'amd-crash' && j.explain.fixes.map((f) => f.id).join() === 'restart-comfy,try-again', JSON.stringify(j.explain))
    check('the explanation says what is known and what to do', /17624/.test(j.explain.why) && /first render after a fresh start/.test(j.explain.why) && /AMD crash guard/.test(j.explain.why) && /one H3 render at a time/.test(j.explain.why))

    const studio2 = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: url })
    stand.stats = STATS.nvidiaWin
    const lost2 = studio2.recordJob({ kind: 'previews', projectId: null, name: 'nv', promptId: 'p-gone-2', plan: { resolved: {} } })
    j = await studio2.refreshJob(lost2.id)
    check('on NVIDIA a lost render says what it always said', j.error === LOST_JOB && j.explain?.id === 'lost', JSON.stringify(j.explain))
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true })
  }

  // ---------- 5. the words ----------
  const amd = explainFailure(AMD_LOST_JOB)
  check('the lost message links the ComfyUI issue', AMD_LOST_JOB.includes(AMD_ISSUE_URL))
  check('the plain "lost" message is not mistaken for the AMD one', explainFailure(LOST_JOB).id === 'lost')
  const settings = fs.readFileSync(path.resolve('src/renderer/src/components/Settings.jsx'), 'utf8')
  const hint = (/label="AMD crash guard"\s+hint="([^"]+)"/.exec(settings) || [])[1] || ''
  check('Settings has the AMD crash guard switch with its explanation', hint.length > 100 && /amdCrashGuard/.test(settings), hint.slice(0, 80))
  check('no em dashes in any of the words', !/—/.test(AMD_LOST_JOB + amd.title + amd.why + amd.fixes.map((f) => f.label).join('') + hint))
} finally {
  server.close()
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
