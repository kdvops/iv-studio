// Free memory after a render (Matthew, 2026-12-03: "it holds on to RAM after a run ... give them the option of whether
// they want to purge RAM and VRAM after a render"). After a render ComfyUI kept its models and the run's in-between
// results until the next render or a Free memory click. Now, with Settings -> Your PC -> Free memory after a render on
// (the default), studio.freeAfterRun asks ComfyUI to free once its queue is empty: never while a finish or SeedVR2
// step the render started waits, never on a cloud ComfyUI, and only once per render. Stand-in ComfyUI only.
//   node test/free-after-render.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Studio } from '../src/service/studio.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

// the stand-in: its queue and history are set by each case; every POST /free is kept
const comfy = { running: [], pending: [], history: {}, frees: [] }
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/queue' && req.method === 'GET') return res.end(JSON.stringify({ queue_running: comfy.running.map((p, i) => [i, p]), queue_pending: comfy.pending.map((p, i) => [i + 10, p]) }))
  if (u.pathname === '/free' && req.method === 'POST') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      comfy.frees.push(JSON.parse(body || '{}'))
      res.end('{}')
    })
    return
  }
  const m = u.pathname.match(/^\/history\/(.+)$/)
  if (m) {
    const id = decodeURIComponent(m[1])
    return res.end(JSON.stringify(comfy.history[id] ? { [id]: comfy.history[id] } : {}))
  }
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`
const done = { status: { status_str: 'success', messages: [] }, outputs: {} }

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-free-'))
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: url })
const job = (s, promptId, extra = {}) => {
  const j = s.recordJob({ kind: 'previews', projectId: null, name: `case_${promptId}`, promptId, plan: { resolved: {}, ...extra } })
  return j.id
}
// a finish's saved video (node 51): one without it counts as failed (finish-no-video.mjs)
const FINAL = { 51: { text: ['C:/ComfyUI/output/H3/final/case_final.mp4'] } }
// a render that finished: ComfyUI's history has it, nothing else is queued
const finish = (promptId, outputs = {}) => {
  comfy.history[promptId] = { ...done, outputs }
  comfy.running = []
  comfy.pending = []
}

try {
  // without the setting wired (tests, older callers) nothing changes
  let id = job(studio, 'p-unwired')
  finish('p-unwired')
  let j = await studio.refreshJob(id)
  check('without freeAfterRender nothing is freed, as before', j.status === 'success' && comfy.frees.length === 0, JSON.stringify(comfy.frees))

  // turned off in Settings
  studio.freeAfterRender = () => false
  id = job(studio, 'p-off')
  finish('p-off')
  j = await studio.refreshJob(id)
  check('turned off, ComfyUI keeps its models after a render', j.status === 'success' && comfy.frees.length === 0)

  // on, and ComfyUI has nothing else to do
  studio.freeAfterRender = () => true
  id = job(studio, 'p-on')
  finish('p-on')
  j = await studio.refreshJob(id)
  check('on, ComfyUI frees once the render is done and its queue is empty', j.status === 'success' && comfy.frees.length === 1, JSON.stringify(comfy.frees))
  check('it unloads the models and clears the run memory', comfy.frees[0]?.unload_models === true && comfy.frees[0]?.free_memory === true, JSON.stringify(comfy.frees[0]))
  await studio.refreshJob(id)
  check('a finished job asked about again does not free again', comfy.frees.length === 1)

  // on, but someone's next render waits
  comfy.frees = []
  id = job(studio, 'p-busy')
  comfy.history['p-busy'] = done
  comfy.pending = ['p-next']
  j = await studio.refreshJob(id)
  check('with another render queued it waits (the next render may want the same models)', j.status === 'success' && comfy.frees.length === 0)
  comfy.running = ['p-next']
  comfy.pending = []
  id = job(studio, 'p-busy2')
  comfy.history['p-busy2'] = done
  j = await studio.refreshJob(id)
  check('and while one is running', comfy.frees.length === 0)

  // One final: the take's finish starts as the take finishes, so it waits for the finish
  comfy.frees = []
  studio.finishCandidate = async () => {
    comfy.pending.push('p-auto-finish')
    return { id: 'auto-finish-job' }
  }
  id = job(studio, 'p-take', { autoFinish: { candidate: 1, megapixels: 2 } })
  finish('p-take')
  j = await studio.refreshJob(id)
  check('One final: no free while its finish is queued', j.status === 'success' && j.autoFinishJob === 'auto-finish-job' && comfy.frees.length === 0, JSON.stringify({ frees: comfy.frees, auto: j.autoFinishJob }))
  const fin = studio.recordJob({ kind: 'finish', projectId: null, name: 'case_finish', promptId: 'p-auto-finish', plan: { resolved: {}, finish: { enhancer: 'dlss' } } }).id
  finish('p-auto-finish', FINAL)
  j = await studio.refreshJob(fin)
  check('and it frees once that finish is done', j.status === 'success' && comfy.frees.length === 1)

  // a finish SeedVR2 enhances: it waits for the enhance step too
  comfy.frees = []
  studio.enhanceFinal = async () => {
    comfy.pending.push('p-enhance')
    return { id: 'enhance-job' }
  }
  const sv = studio.recordJob({ kind: 'finish', projectId: null, name: 'case_sv', promptId: 'p-sv-finish', plan: { resolved: {}, finish: { enhancer: 'seedvr2' } } }).id
  finish('p-sv-finish', FINAL)
  j = await studio.refreshJob(sv)
  check('a SeedVR2 finish: no free while its enhance step is queued', j.enhanceJob === 'enhance-job' && comfy.frees.length === 0, JSON.stringify(j.enhanceError || ''))

  // the person's own cloud GPU: never (it bills by the second and frees itself when it idles off)
  comfy.frees = []
  const cloud = new Studio({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'iv-free-cloud-')), resourcesDir: path.resolve('resources'), comfyUrl: url, comfyToken: 'stand-in' })
  cloud.freeAfterRender = () => true
  id = job(cloud, 'p-cloud')
  finish('p-cloud')
  j = await cloud.refreshJob(id)
  check('never on a cloud ComfyUI', j.status === 'success' && comfy.frees.length === 0)

  // a free that fails never fails the render
  const broken = new Studio({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'iv-free-broken-')), resourcesDir: path.resolve('resources'), comfyUrl: url })
  broken.freeAfterRender = () => true
  broken.comfy.freeMemory = async () => {
    throw new Error('ComfyUI said no')
  }
  id = job(broken, 'p-broken')
  finish('p-broken')
  j = await broken.refreshJob(id)
  check('a free that fails leaves the render as it was', j.status === 'success')

  // wiring: the app and the MCP server read the setting (on unless turned off), and Settings -> Your PC has the switch
  const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
  const wire = 'studio.freeAfterRender = () => readSettings(BASE).freeAfterRender !== false'
  check('the app and the MCP server follow the setting', src('../src/main/index.js').includes(wire) && src('../src/mcp/server.js').includes(wire))
  check('it is on by default', /freeAfterRender: true/.test(src('../src/service/paths.js')))
  const settings = src('../src/renderer/src/components/Settings.jsx')
  const field = settings.slice(settings.indexOf('<SetField label="Free memory after a render"'), settings.indexOf('</SetField>', settings.indexOf('<SetField label="Free memory after a render"')))
  check('Settings -> Your PC has the switch', field.includes('settings.freeAfterRender !== false') && settings.indexOf('Free memory after a render') < settings.indexOf('function WordsCard'))
  check('its words have no em dashes', field.length > 0 && !field.includes('—'))
} finally {
  server.close()
}

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
