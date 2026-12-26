// GitHub #145: an H3 finish ended in seconds with no error and no video, and IV Studio said the final was ready. With
// deroping on, the same finish worked.
//   - Finishes use LBH's 2D latent upscaler when its model is there (since 1.2.8). The node pack Setup installed until 1.3.1 (commit
//     40316cf) has an older 2D node, which wants "scale" and knows nothing of the size, sharpness and chunking IV Studio
//     sends. Deroping leaves that node out of the graph.
//   - ComfyUI drops only the outputs that depend on a node it refuses, runs the rest (here the picked take, which is
//     cached) and calls that a success. Its answer to /prompt names the refused node; nothing read it.
// The real Studio against a stand-in ComfyUI that checks each graph as ComfyUI's validate_prompt does: nothing renders.
//   node test/finish-no-video.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Studio } from '../src/service/studio.js'
import { capabilities, upscalerPick } from '../src/service/remote.js'
import { explainFailure } from '../src/service/failures.js'
import { DEROPE_CHECKPOINT, DEROPE_CLASSES, DEROPE_ID } from '../src/service/derope.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

// ---------- what each ComfyUI has ----------
const F2D = 'minimax_h3_latent_upscaler_2d_conv_v1_fp16.safetensors'
const F3D = 'minimax_h3_latent_upscaler_3d_conv_v1_fp16.safetensors'
const files = ['COMBO', { options: [F2D, F3D] }]
const any = ['*', {}]
// the 2D node's inputs in the pack at 40316cf (2026-09-17), the one Setup installed until 1.3.1, and since 87d8822 (2026-11-10)
const OLD_2D = { input: { required: { latent: ['LATENT'], model_name: [[F2D, F3D]], scale: ['FLOAT', { default: 2 }], device: [['cuda', 'cpu']], precision: [['fp32', 'fp16', 'bf16']] } } }
const NEW_2D = { input: { required: { latent: any, model_name: files, mode: any, sharpness: any, align: any, temporal_chunking: any, force_unload: any, device: any, precision: any } } }
const NODE_3D = { input: { required: { latent: any, model_name: files, mode: any, align: any, enable_temporal_chunking: any, force_unload: any, device: any, precision: any } } }
const template = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.json', 'utf8'))
const base = Object.fromEntries([...new Set(Object.values(template).map((n) => n.class_type)), ...DEROPE_CLASSES].map((c) => [c, { input: { required: {} } }]))
base.DLSS5_Enhance_Video = { input: { required: {} } }
base.MiniMaxH3TemporalUpscaler = { input: { required: { checkpoint: [[DEROPE_CHECKPOINT]] } } }
base.MinimaxH3LatentUpscaler3D = NODE_3D
// what Setup installs has to be a pack whose 2D node takes what IV Studio sends
const pin = JSON.parse(fs.readFileSync('resources/models.json', 'utf8').replace(/^\uFEFF/, ''))
check('Setup doesn’t install the pack whose 2D node is too old', JSON.stringify(pin).includes('Comfyui_Minimax_h3_latent_Upscaler') && !JSON.stringify(pin).includes('40316cf'))
const withNode = (node) => ({ ...base, ...(node ? { MinimaxH3LatentUpscalerNode2D: node } : {}) })
// ComfyUI 0.44+'s built-in upscaler
const CORE = { MiniMaxH3LatentUpscaleWithModel: { input: { required: { model: any, samples: any, width: any, height: any } } }, LatentUpscaleModelLoader: { input: { required: { model_name: files } } } }

// ---------- the stand-in ComfyUI ----------
const comfy = { info: null, history: {}, sent: [], n: 0, noOutput: null, freed: 0 }
const isLink = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string'
const OUTPUTS = ['VHS_VideoCombine', 'PreviewAny', 'SaveImage']
// execution.py validate_prompt: each output is checked with everything above it; a node missing a required input makes
// every output below it invalid, and only those are ignored. No output left at all is a 400.
function validate(prompt) {
  const own = (id) => Object.keys(comfy.info[prompt[id].class_type]?.input?.required || {}).filter((k) => !(k in prompt[id].inputs))
  const above = (id, seen = new Set()) => {
    if (seen.has(id)) return seen
    seen.add(id)
    for (const v of Object.values(prompt[id].inputs)) if (isLink(v) && prompt[v[0]]) above(v[0], seen)
    return seen
  }
  const good = []
  const node_errors = {}
  for (const o of Object.keys(prompt).filter((id) => OUTPUTS.includes(prompt[id].class_type))) {
    const bad = [...above(o)].filter((id) => own(id).length)
    if (!bad.length) good.push(o)
    for (const id of bad) (node_errors[id] ||= { errors: own(id).map((k) => ({ type: 'required_input_missing', message: 'Required input is missing', details: k, extra_info: { input_name: k } })), dependent_outputs: [], class_type: prompt[id].class_type }).dependent_outputs.push(o)
  }
  return { good, node_errors }
}
const body = (req) =>
  new Promise((done) => {
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => done(text))
  })
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  const send = (o) => res.end(JSON.stringify(o))
  if (u.pathname === '/object_info') return send(comfy.info)
  if (u.pathname.startsWith('/object_info/')) {
    const c = decodeURIComponent(u.pathname.slice(13))
    return send(comfy.info[c] ? { [c]: comfy.info[c] } : {})
  }
  if (u.pathname === '/system_stats') return send({ system: { os: 'nt' }, devices: [] })
  if (u.pathname === '/queue' && req.method === 'GET') return send({ queue_running: [], queue_pending: [] })
  if (u.pathname === '/prompt' && req.method === 'POST') {
    const { prompt } = JSON.parse(await body(req))
    const { good, node_errors } = validate(prompt)
    if (!good.length) {
      res.statusCode = 400
      return send({ error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation' }, node_errors })
    }
    const id = `p-${++comfy.n}`
    comfy.sent.push({ id, prompt, node_errors })
    // what is left runs and is a success, whatever was ignored
    const outputs = {}
    for (const o of good) {
      if (comfy.noOutput?.(o)) continue
      if (prompt[o].class_type === 'VHS_VideoCombine') outputs[o] = { gifs: [{ filename: `v${o}_00001.mp4`, subfolder: 'H3', type: 'output', fullpath: `C:\\ComfyUI\\output\\H3\\v${o}_00001.mp4` }] }
      else outputs[o] = { text: [`C:\\ComfyUI\\output\\H3\\final\\f${o}.mp4`] }
    }
    comfy.history[id] = { status: { status_str: 'success', completed: true, messages: [['execution_start', { timestamp: 1000 }], ['execution_success', { timestamp: 5000 }]] }, outputs }
    return send({ prompt_id: id, number: comfy.n, node_errors })
  }
  const m = u.pathname.match(/^\/history\/(.+)$/)
  if (m) return send(comfy.history[m[1]] ? { [m[1]]: comfy.history[m[1]] } : {})
  await body(req)
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-finish145-'))
const newStudio = () => {
  const s = new Studio({ dataDir: dir, resourcesDir: path.resolve('resources'), comfyUrl: `http://127.0.0.1:${port}` })
  s.upscalerPick = () => upscalerPick({}) // the default in Settings: 2D when its model is there
  s.optInOk = (name) => name === DEROPE_ID
  return s
}
// one take, then the report's finish: 2 MP, DLSS 5 at 0.8 Cinematic, 24 fps, new sound
const REPORT = { candidate: 1, megapixels: 2, enhancer: 'dlss', upscale2x: false, dlssStrength: 0.8, dlssStyle: 'Cinematic', fps: 0, audio: 'pass' }
async function run(info, finish = {}) {
  comfy.info = info
  comfy.noOutput = null
  const studio = newStudio()
  const p = studio.createProject('Finish 145')
  const hunt = await studio.generatePreviews({ projectId: p.id, prompt: 'a fox in the snow', character: 'none', previews: 1, seed: 7 })
  await studio.refreshJob(hunt.id)
  const { before, ...opts } = finish
  before?.()
  const job = await studio.finishCandidate({ jobId: hunt.id, ...REPORT, ...opts })
  const sent = comfy.sent.at(-1)
  const done = await studio.refreshJob(job.id)
  return { studio, sent, done, saved: JSON.parse(fs.readFileSync(studio.jobFile(job.id), 'utf8')), final: done.outputs.find((o) => o.kind === 'final'), upscaler: sent.prompt['21']?.class_type }
}
const brief = (r) => JSON.stringify({ status: r.done.status, outputs: r.done.outputs.map((o) => o.kind), upscaler: r.upscaler, refused: Object.keys(r.sent.node_errors), error: r.done.error })

try {
  // ---------- the report ----------
  let r = await run(withNode(OLD_2D))
  check('Setup’s own upscaler pack plus the 2D model: the finish makes a final video', r.done.status === 'success' && !!r.final, brief(r))
  check('it uses the 3D upscaler, which that pack can run', r.upscaler === 'MinimaxH3LatentUpscaler3D' && !Object.keys(r.sent.node_errors).length, brief(r))
  const node50 = r.sent.prompt['50']?.inputs || {}
  check('DLSS 5 keeps the settings asked for', node50['NR Intensity'] === 0.8 && node50['NR Style'] === 'Cinematic', JSON.stringify(node50))
  r = await run({ ...withNode(OLD_2D), ...CORE })
  check('the same on ComfyUI 0.44+: its built-in upscaler', r.done.status === 'success' && !!r.final && r.upscaler === 'MiniMaxH3LatentUpscaleWithModel', brief(r))
  r = await run(withNode(OLD_2D), { derope: true })
  check('with deroping on it works, as in the report (the upscaler node isn’t in that graph)', r.done.status === 'success' && !!r.final && !r.upscaler, brief(r))

  // ---------- the 2D upscaler where its node can run it ----------
  r = await run(withNode(NEW_2D))
  check('a newer pack still finishes with the 2D upscaler', r.done.status === 'success' && !!r.final && r.upscaler === 'MinimaxH3LatentUpscalerNode2D', brief(r))
  const stats = { system: { os: 'nt' } }
  const old = capabilities(withNode(OLD_2D), stats)
  check('Settings sees the old pack as too old for 2D, not as ready', old.upscaler2dNode === false && old.upscaler2d === null, JSON.stringify([old.upscaler2dNode, old.upscaler2d]))
  const fresh = capabilities(withNode(NEW_2D), stats)
  check('and the newer one as ready, with its model', fresh.upscaler2dNode === true && fresh.upscaler2d === F2D, JSON.stringify([fresh.upscaler2dNode, fresh.upscaler2d]))

  // ---------- a finish ComfyUI only half accepts, whatever the node ----------
  const picky = { ...withNode(NEW_2D), DLSS5_Enhance_Video: { input: { required: { 'Brand New Input': any } } } }
  r = await run(picky)
  check('a finish with its last step refused is failed, not ready', r.done.status === 'error' && !r.final, brief(r))
  check('it names the node and the input ComfyUI refused', /DLSS5_Enhance_Video/.test(r.done.error || '') && /Brand New Input/.test(r.done.error || ''), r.done.error)
  check('and says it in plain words, with a way to Setup', r.done.explain?.id === 'validation' && r.done.explain.fixes.some((f) => f.id === 'open-setup'), JSON.stringify(r.done.explain))
  check('it is saved that way, and stays that way when read again', r.saved.status === 'error' && !!r.saved.finishedAt && (await r.studio.refreshJob(r.done.id)).status === 'error')
  r = await run(picky, { enhancer: 'none' })
  check('a finish without DLSS 5 is untouched by DLSS 5’s trouble', r.done.status === 'success' && !!r.final, brief(r))

  // ---------- every kind of finish that works still counts as ready ----------
  const noDlss = { ...withNode(NEW_2D) }
  delete noDlss.DLSS5_Enhance_Video // a cloud GPU, Linux or a Mac: the video is saved without DLSS 5
  const bad = []
  for (const [where, info] of [['DLSS 5', withNode(NEW_2D)], ['no DLSS 5', noDlss]])
    for (const enhancer of ['dlss', 'seedvr2', 'none'])
      for (const [size, opts] of [['2 MP', {}], ['one pass', { secondPass: false }], ['deroped', { derope: true }]]) {
        r = await run(info, { enhancer, ...opts })
        if (r.done.status !== 'success' || !r.final) bad.push(`${where}, ${enhancer}, ${size}: ${brief(r)}`)
      }
  check('every enhancer, with and without DLSS 5, at 2 MP, in one pass and deroped, is ready with its final', !bad.length, bad.join(' | '))

  // ---------- accepted whole, but it answers with no video ----------
  r = await run(withNode(NEW_2D), { before: () => (comfy.noOutput = (id) => id !== '42') })
  check('a finish that saved no video is failed too', r.done.status === 'error' && !r.final, brief(r))
  check('its message says there is no video, without blaming a node', /no final video/i.test(r.done.error || '') && !/turned/.test(r.done.error || ''), r.done.error)
  r = await run(withNode(NEW_2D), { enhancer: 'seedvr2', before: () => (comfy.noOutput = (id) => id !== '42') })
  check('and SeedVR2 isn’t started on nothing', r.done.status === 'error' && !r.saved.enhanceJob && !r.saved.enhanceError, brief(r))
  const words = [r.done.error, explainFailure('Required input is missing', {})?.why].join(' ')
  check('no long dashes in what a person reads', !/[\u2013\u2014]/.test(words), words)
} finally {
  server.close()
  server.closeAllConnections?.()
  fs.rmSync(dir, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
