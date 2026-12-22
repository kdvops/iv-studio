// Both online models on either provider (Matthew, 2026-11-29): MAGI-2 on the person's Comfy.org credits (ComfyUI's
// MAGI-2 partner nodes, magi.js magiGraph) and Seedance 2.5 on their Higgsfield plan (Higgsfield's CLI, seedance.js
// seedanceCliParams), next to the routes that already worked. A stand-in ComfyUI and a stand-in Higgsfield CLI
// (test/fixtures/hf-standin.mjs) answer; nothing reaches Comfy.org or Higgsfield and nothing is spent.
// The MAGI-2 node definitions are ComfyUI 0.46.4's own (test/fixtures/magi-info.json).  node test/routes.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { magiCliParams, magiGraph, planMagi, MAGI, MAGI_NODES } from '../src/service/magi.js'
import { planSeedance, seedanceCliParams, seedanceGraph, SEEDANCE } from '../src/service/seedance.js'
import { providerTags } from '../src/service/seedlint.js'
import { seedancePictures } from '../src/service/bible.js'
import { fillDefaults } from '../src/service/nodeschema.js'
import { graphProblems } from '../src/service/seedance.js'
import { priceGraph } from '../src/service/pricing.js'
import { HiggsfieldPlan } from '../src/service/higgsfieldcli.js'
import { Studio, costParams, onHiggsfield } from '../src/service/studio.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', String(err.message).replace(/\s+/g, ' ').slice(0, 500))
  }
}

const info = { ...JSON.parse(fs.readFileSync(new URL('./fixtures/partner-info.json', import.meta.url))), ...JSON.parse(fs.readFileSync(new URL('./fixtures/magi-info.json', import.meta.url))) }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-routes-'))
const file = (name, bytes = 'x') => (fs.writeFileSync(path.join(tmp, name), bytes), path.join(tmp, name))
const face = file('tess-face.png')
const body = file('tess-body.png')
const place = file('place.png')
const first = file('first.png')
const last = file('last.png')
const clip = file('clip.mp4')
const tess = { id: 'tess', name: 'Tess Hart', about: 'a woman in her thirties', look: 'shoulder-length auburn hair, freckles', pictures: [{ file: body, role: 'full body' }, { file: face, role: 'face' }] }
const own = seedancePictures(tess)
const staged = (plan) => ({ pictures: plan.refs.pictures.map((f) => path.basename(f)), videos: plan.refs.videos.map((f) => path.basename(f)), audios: plan.refs.audios.map((f) => path.basename(f)) })
const flagValues = (args, flag) => args.flatMap((x, i) => (x === flag ? [args[i + 1]] : []))

// ---------- MAGI-2 on Comfy credits: the graph ----------
await ok('MAGI-2 text on Comfy: one Magi2TextToVideoApi and one SaveVideo per take, ComfyUI finds nothing missing', async () => {
  const plan = planMagi({ payer: 'comfy', prompt: 'A lighthouse at dusk, the beam sweeping.', seconds: 5, previews: 2, seed: 7 })
  const g = magiGraph(plan, staged(plan), info, 'shot_r1', fillDefaults)
  assert.equal(g.take1.class_type, 'Magi2TextToVideoApi')
  assert.equal(g.take1.inputs.prompt, 'A lighthouse at dusk, the beam sweeping.')
  assert.equal(g.take1.inputs.duration, 5)
  assert.equal(g.take1.inputs.resolution, '1080p')
  assert.equal(g.take1.inputs.aspect_ratio, '16:9')
  assert.notEqual(g.take1.inputs.seed, g.take2.inputs.seed, 'each take its own seed')
  assert.deepEqual(g.save2.inputs.video, ['take2', 0])
  assert.match(g.save1.inputs.filename_prefix, /^IV Studio\/magi2\/shot_r1_take1/)
  assert.deepEqual(graphProblems(g, info), [])
})

await ok('MAGI-2 on Comfy is priced by ComfyUI itself: $0.1144 a second a take', async () => {
  const plan = planMagi({ payer: 'comfy', prompt: 'x', seconds: 5, previews: 2 })
  const price = await priceGraph(magiGraph(plan, staged(plan), info, 'p', fillDefaults), info)
  assert.ok(price.paid)
  assert.ok(Math.abs(price.max - 1.144) < 0.001, `got ${price.max}`)
})

await ok('MAGI-2 on Comfy carries a character like Seedance: their pictures as @image references, roles and look in the prompt', async () => {
  const plan = planMagi({ payer: 'comfy', mode: 'reference', prompt: '@image1 is the place. Tess walks in.', character: 'tess', seconds: 5, media: [{ kind: 'picture', file: place }] }, [tess], { pictures: own })
  const g = magiGraph(plan, staged(plan), info, 'r', fillDefaults)
  assert.equal(g.take1.class_type, 'Magi2ReferenceToVideoApi')
  assert.deepEqual(g.take1.inputs['reference_images.image_1'], ['img1', 0])
  assert.equal(g.img1.inputs.image, 'place.png', 'the person’s own picture first')
  assert.equal(g.img2.inputs.image, 'tess-face.png', 'then the character, face first')
  assert.equal(g.img3.inputs.image, 'tess-body.png')
  // IV Studio's @image2 goes out in Sand AI's own form, @Image2 (seedlint.js providerTags)
  assert.match(g.take1.inputs.prompt, /@Image2 defines Tess's face/)
  assert.match(g.take1.inputs.prompt, /auburn hair/)
  // the same words and pictures as on Higgsfield
  const cli = magiCliParams({ ...plan, request: { ...plan.request, payer: 'plan' } })
  assert.equal(flagValues(cli, '--prompt')[0], g.take1.inputs.prompt)
  assert.deepEqual(flagValues(cli, '--image-references'), [place, face, body])
  assert.deepEqual(graphProblems(g, info), [])
})

await ok('MAGI-2 first / last frame on Comfy: the two frames, and it asks for a few words', async () => {
  const plan = planMagi({ payer: 'comfy', mode: 'frames', prompt: 'She turns.', seconds: 6, media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }] })
  const g = magiGraph(plan, staged(plan), info, 'f', fillDefaults)
  assert.equal(g.take1.class_type, MAGI_NODES.frames)
  assert.deepEqual(g.take1.inputs.first_frame, ['img1', 0])
  assert.deepEqual(g.take1.inputs.last_frame, ['img2', 0])
  assert.deepEqual(graphProblems(g, info), [])
  assert.throws(() => planMagi({ payer: 'comfy', mode: 'frames', prompt: '', seconds: 5, media: [{ kind: 'picture', file: first }] }), /needs a few words/)
  assert.doesNotThrow(() => planMagi({ payer: 'plan', mode: 'frames', prompt: '', seconds: 5, media: [{ kind: 'picture', file: first }] }), 'Higgsfield takes a first frame alone')
})

// ---------- Seedance 2.5 on the Higgsfield plan: the CLI params ----------
await ok('Seedance on Higgsfield carries a character exactly like on ComfyUI: the same prompt and the same pictures', () => {
  const ask = { payer: 'plan', tier: '720p', mode: 'reference', prompt: '@image1 is the place. Tess walks in.', character: 'tess', seconds: 5, media: [{ kind: 'picture', file: place }] }
  const onHf = planSeedance(ask, [tess], { pictures: own })
  const onComfy = planSeedance({ ...ask, payer: 'comfy' }, [tess], { pictures: own })
  const a = seedanceCliParams(onHf)
  // the same words; each provider gets the picture names its own guide uses: @Image 2 on Higgsfield, @Image2 on ComfyUI
  assert.equal(flagValues(a, '--prompt')[0], providerTags(onComfy.request.prompt, 'at-space'))
  assert.match(flagValues(a, '--prompt')[0], /^@Image 2 defines Tess's face/)
  assert.deepEqual(flagValues(a, '--image-references'), onComfy.refs.pictures)
  assert.deepEqual(flagValues(a, '--image-references'), [place, face, body])
  assert.deepEqual(flagValues(a, '--mode'), ['omni_reference'])
  assert.deepEqual(flagValues(a, '--resolution'), ['720p'])
})

await ok('Seedance on Higgsfield: words alone, a character alone, first/last frame and carrying a clip on', () => {
  const t = seedanceCliParams(planSeedance({ payer: 'plan', tier: '1080p', prompt: 'A storm rolls in.', seconds: 8, aspect: '9:16' }))
  assert.deepEqual([flagValues(t, '--mode'), flagValues(t, '--aspect-ratio'), flagValues(t, '--duration'), flagValues(t, '--resolution')], [['t2v'], ['9:16'], ['8'], ['1080p']])
  assert.equal(flagValues(t, '--image-references').length, 0)
  const c = seedanceCliParams(planSeedance({ payer: 'plan', tier: '720p', prompt: 'Tess looks up.', character: 'tess', seconds: 5 }, [tess], { pictures: own }))
  assert.deepEqual(flagValues(c, '--mode'), ['omni_reference'], 'a character’s pictures need the references mode')
  assert.deepEqual(flagValues(c, '--image-references'), [face, body])
  const f = seedanceCliParams(planSeedance({ payer: 'plan', tier: '720p', mode: 'frames', prompt: 'She turns.', seconds: 5, media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }] }))
  assert.deepEqual([flagValues(f, '--start-image'), flagValues(f, '--end-image'), flagValues(f, '--aspect-ratio')], [[first], [last], ['auto']])
  const x = seedanceCliParams(planSeedance({ payer: 'plan', tier: '720p', mode: 'continue', prompt: 'It keeps going.', seconds: 5, media: [{ kind: 'video', file: clip }] }))
  assert.deepEqual([flagValues(x, '--mode'), flagValues(x, '--extension-mode'), flagValues(x, '--video-references')], [['video_extension'], ['forward'], [clip]])
})

await ok('Seedance on Higgsfield makes 720p or 1080p finals; it has no API-key route', () => {
  assert.throws(() => planSeedance({ payer: 'plan', tier: 'draft', prompt: 'x', seconds: 5 }), /720p or 1080p/)
  assert.throws(() => planSeedance({ payer: 'plan', tier: 'flash720', prompt: 'x', seconds: 5 }), /720p or 1080p/)
  assert.throws(() => planSeedance({ payer: 'key', tier: '720p', prompt: 'x', seconds: 5 }), /API doesn’t offer Seedance 2.5/)
  assert.doesNotThrow(() => planSeedance({ payer: 'comfy', tier: 'draft', prompt: 'x', seconds: 5 }))
})

await ok('a price check never hands the CLI the references; which jobs Higgsfield runs', () => {
  assert.deepEqual(costParams(['--prompt', 'p', '--image-references', 'a.png', '--duration', '5', '--start-image', 'b.png', '--video-references', 'c.mp4']), ['--prompt', 'p', '--duration', '5'])
  assert.ok(onHiggsfield({ plan: { engine: MAGI, payer: 'plan' } }))
  assert.ok(onHiggsfield({ plan: { engine: MAGI, payer: 'key' } }))
  const omni = ['--prompt', 'p', '--mode', 'omni_reference', '--image-references', 'a.png']
  assert.deepEqual(costParams(omni), omni, 'Seedance references mode keeps its media: Higgsfield won’t price it without')
  const ext = ['--mode', 'video_extension', '--video-references', 'c.mp4']
  assert.deepEqual(costParams(ext), ext)
  assert.deepEqual(costParams(['--mode', 't2v', '--start-image', 'b.png']), ['--mode', 't2v'])
  assert.ok(onHiggsfield({ plan: { engine: MAGI } }), 'older MAGI-2 jobs ran on Higgsfield')
  assert.ok(!onHiggsfield({ plan: { engine: MAGI, payer: 'comfy' } }))
  assert.ok(onHiggsfield({ plan: { engine: SEEDANCE, payer: 'plan' } }))
  assert.ok(!onHiggsfield({ plan: { engine: SEEDANCE } }), 'older Seedance jobs ran on ComfyUI')
})

// ---------- stand-ins ----------
const posted = []
let history = {}
const server = http.createServer((req, res) => {
  const send = (code, b) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(b)))
  const m = req.url.match(/^\/object_info\/(.+)$/)
  if (m) {
    const cls = decodeURIComponent(m[1])
    return info[cls] ? send(200, { [cls]: info[cls] }) : send(404, {})
  }
  if (req.url === '/prompt' && req.method === 'POST') {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => (posted.push(JSON.parse(b)), send(200, { prompt_id: `p${posted.length}` })))
    return
  }
  const h = req.url.match(/^\/history\/(.+)$/)
  if (h) return send(200, history[h[1]] ? { [h[1]]: history[h[1]] } : {})
  if (req.url === '/queue') return send(200, { queue_running: [], queue_pending: [] })
  if (req.url.startsWith('/view')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('comfy mp4 bytes')
  if (req.url.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('higgsfield mp4 bytes')
  send(404, {})
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const stateFile = path.join(tmp, 'hf-state.json')
const reset = (extra = {}) => fs.writeFileSync(stateFile, JSON.stringify({ calls: [], jobs: {}, next: 1, credits: 2213.08, base, workspace: 'ws-1111-2222', ...extra }))
const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))
process.env.HF_STANDIN_STATE = stateFile
const STANDIN = path.resolve('test/fixtures/hf-standin.mjs')
reset()

const dataDir = path.join(tmp, 'data')
fs.mkdirSync(dataDir)
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: base })
studio.comfy.filesFor = async () => ({})
studio.comfy.posix = async () => false
const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)

// ---------- MAGI-2 on Comfy credits, in Studio ----------
await ok('MAGI-2 on Comfy needs the Comfy.org key, and says where to add it', async () => {
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'x', seconds: 5, spend: { approvedUsd: 1 } }), /Settings → Providers → Comfy account/)
  assert.equal(posted.length, 0)
})
studio.partnerKey = () => 'comfy-test-key'

await ok('priceRender: MAGI-2 on Comfy is ComfyUI’s own price', async () => {
  const q = await studio.priceRender({ engine: MAGI, payer: 'comfy', prompt: 'x', seconds: 5, previews: 1 })
  assert.ok(q.paid)
  assert.ok(!q.provider, 'the Comfy confirm, not Higgsfield’s')
  assert.ok(Math.abs(q.max - 0.572) < 0.001, `got ${q.max}`)
})

let magiJob
await ok('MAGI-2 on Comfy: refused without an OK for the price; with one it goes to ComfyUI with the key', async () => {
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 1 }), (e) => e.code === 'needs_confirm' || /price|agree|confirm/i.test(e.message))
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 1, spend: { approvedUsd: 0.5 } }))
  const before = posted.length
  magiJob = await studio.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 1, spend: { approvedUsd: 0.58 } })
  assert.equal(posted.length, before + 1)
  const sent = posted.at(-1)
  assert.equal(sent.extra_data.api_key_comfy_org, 'comfy-test-key')
  assert.equal(sent.prompt.take1.class_type, 'Magi2TextToVideoApi')
  assert.equal(magiJob.plan.payer, 'comfy')
  assert.equal(magiJob.plan.engine, MAGI)
  assert.equal(state().calls.length, 0, 'Higgsfield never asked')
})

await ok('its take comes back from ComfyUI, is kept on this PC, and is final as it is', async () => {
  history[magiJob.promptId] = { status: { status_str: 'success', messages: [] }, outputs: { save1: { images: [{ filename: 'shot_take1_00001_.mp4', subfolder: 'IV Studio/magi2', type: 'output' }] } } }
  const done = await studio.refreshJob(magiJob.id)
  assert.equal(done.status, 'success')
  const take = done.outputs.find((o) => o.kind === 'preview')
  assert.equal(take.candidate, 1)
  assert.ok(take.path && fs.existsSync(take.path) && take.path.includes(`${path.sep}magi2${path.sep}`), take.path)
  const fin = await studio.finishCandidate({ jobId: magiJob.id, candidate: 1 })
  assert.equal(fin.status, 'success')
  assert.equal(fin.outputs[0].kind, 'final')
})

// ---------- Seedance 2.5 on the Higgsfield plan, in Studio ----------
await ok('Seedance on the plan without the CLI says where to sign in', async () => {
  await assert.rejects(studio.generatePreviews({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'x', seconds: 5, spend: { approvedCredits: 35 } }), (e) => e.code === 'no_cli' && /Settings → Providers/.test(e.message))
})
studio.higgsfieldCli = () => new HiggsfieldPlan(STANDIN)

await ok('priceRender: Seedance on the plan is Higgsfield’s own price, from its CLI', async () => {
  reset()
  const q = await studio.priceRender({ engine: SEEDANCE, payer: 'plan', tier: '1080p', mode: 'reference', prompt: '@image1 is the place.', seconds: 5, previews: 2, media: [{ kind: 'picture', file: place }] })
  assert.equal(q.provider, 'higgsfield-plan')
  assert.equal(q.model, 'Seedance 2.5')
  assert.equal(q.credits, 160)
  assert.deepEqual(state().calls.map((c) => c.slice(0, 3).join(' ')), ['generate cost seedance_2_5'])
})

await ok('a character on Seedance (references mode) can be priced: Higgsfield needs the media for that mode', async () => {
  reset()
  studio.characters = () => [tess]
  const q = await studio.priceRender({ engine: SEEDANCE, payer: 'plan', tier: '1080p', prompt: 'Tess looks up.', character: 'tess', seconds: 8, previews: 2 })
  delete studio.characters
  assert.equal(q.credits, 256)
  assert.equal(state().pricedWithMedia, 1, 'priced with her pictures, as the take would send them')
  // words alone are priced without any media
  reset()
  await studio.priceRender({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'A storm rolls in.', seconds: 5, previews: 1 })
  assert.ok(!state().pricedWithMedia)
})

let sdJob
await ok('Seedance on the plan: nothing starts without the credits agreed; with them, one CLI job per take with the files', async () => {
  reset()
  await assert.rejects(studio.generatePreviews({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'x', seconds: 5, previews: 2, spend: { approvedCredits: 35 } }), (e) => e.code === 'spend_not_approved' && /70/.test(e.message))
  await assert.rejects(studio.generatePreviews({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'x', seconds: 5, previews: 1, spend: { approvedUsd: 99 } }), (e) => e.code === 'spend_not_approved', 'dollars don’t pay the plan')
  assert.ok(!(state().created || []).length)
  assert.equal(shots(), 1, 'no new shot from a refused run')
  sdJob = await studio.generatePreviews({ engine: SEEDANCE, payer: 'plan', tier: '720p', mode: 'reference', prompt: '@image1 is the place. A storm rolls in.', seconds: 5, previews: 2, media: [{ kind: 'picture', file: place }], spend: { approvedCredits: 70 } })
  const made = state().created
  assert.equal(made.length, 2)
  assert.ok(made.every((c) => c.model === 'seedance_2_5'))
  assert.deepEqual(flagValues(made[0].args, '--image-references'), [place])
  assert.equal(sdJob.plan.payer, 'plan')
  assert.equal(studio.getJob(sdJob.id).plan.cost.credits, 70, 'the saved job records what it cost')
  assert.equal(posted.filter((p) => p.prompt?.take1?.class_type?.startsWith('ByteDance')).length, 0, 'ComfyUI never asked')
})

await ok('its takes come back from Higgsfield into the data folder, and a take is final as it is', async () => {
  let job
  for (let i = 0; i < 4; i++) job = await studio.refreshJob(sdJob.id)
  assert.equal(job.status, 'success')
  const takes = job.outputs.filter((o) => o.kind === 'preview')
  assert.equal(takes.length, 2)
  assert.ok(takes.every((t) => fs.existsSync(t.path) && t.path.includes(`${path.sep}seedance${path.sep}`)))
  const fin = await studio.finishCandidate({ jobId: sdJob.id, candidate: 2 })
  assert.equal(fin.outputs[0].kind, 'final')
  assert.equal(fin.outputs[0].path, takes[1].path)
})

await ok('Seedance on ComfyUI still works as before (no payer means the Comfy account)', async () => {
  reset()
  const before = posted.length
  const job = await studio.generatePreviews({ engine: SEEDANCE, tier: '720p', prompt: 'A storm rolls in.', seconds: 5, previews: 1, spend: { approvedUsd: 5 } })
  assert.equal(posted.length, before + 1)
  assert.match(posted.at(-1).prompt.take1.class_type, /^ByteDance2/)
  assert.ok(!onHiggsfield(job))
  assert.equal(state().calls.length, 0)
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
