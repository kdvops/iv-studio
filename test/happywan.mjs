// HappyWan (Alibaba's Wan model after Wan 3.0, 2026-12-07) as a Create and Film it model beside MAGI-2 and Seedance
// 2.5 (src/service/happywan.js, Studio's happywan engine), on the person's own Higgsfield plan, fal.ai key or Comfy
// credits. Stand-ins answer for all three: Higgsfield's CLI (test/fixtures/hf-standin.mjs), fal.ai (a local server)
// and ComfyUI (a local server with HappyWan's node definitions from ComfyUI b63f171, test/fixtures/happywan-info.json).
// Nothing reaches Higgsfield, fal.ai or Comfy.org and nothing is spent.  node test/happywan.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', String(err.stack || err.message).replace(/\s+/g, ' ').slice(0, 700))
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-happywan-'))
const file = (name, bytes = 'x') => (fs.writeFileSync(path.join(tmp, name), bytes), path.join(tmp, name))
const face = file('tess-face.png')
const body = file('tess-body.png')
const place = file('place.png')
const first = file('first.png')
const last = file('last.png')
const clip = file('clip.mp4')
const voice = file('voice.wav')
const tess = { id: 'tess', name: 'Tess Hart', about: 'a woman in her thirties', look: 'shoulder-length auburn hair, freckles', pictures: [{ file: body, role: 'full body' }, { file: face, role: 'face' }] }

// ---------- the stand-ins ----------
const info = { ...JSON.parse(fs.readFileSync(new URL('./fixtures/partner-info.json', import.meta.url))), ...JSON.parse(fs.readFileSync(new URL('./fixtures/happywan-info.json', import.meta.url))) }
const comfy = { posted: [], uploads: [], history: {}, noNodes: false }
const FAL_KEY = 'falkey123:secret789'
const fal = { asked: [], uploads: [], reqs: new Map(), next: 1 }
const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const body = Buffer.concat(chunks)
    const json = (code, v) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(v)))
    const u = new URL(req.url, 'http://x')
    // ComfyUI
    const oi = u.pathname.match(/^\/object_info\/(.+)$/)
    if (oi) {
      const cls = decodeURIComponent(oi[1])
      if (comfy.noNodes && cls.startsWith('HappyWan')) return json(404, {})
      return info[cls] ? json(200, { [cls]: info[cls] }) : json(404, {})
    }
    if (u.pathname === '/prompt' && req.method === 'POST') return comfy.posted.push(JSON.parse(body.toString())), json(200, { prompt_id: `p${comfy.posted.length}` })
    if (u.pathname === '/upload/image') {
      const name = /filename="([^"]+)"/.exec(body.toString('latin1'))?.[1] || 'x'
      comfy.uploads.push(name)
      return json(200, { name, subfolder: 'happywan', type: 'input' })
    }
    const h = u.pathname.match(/^\/history\/(.+)$/)
    if (h) return json(200, comfy.history[h[1]] ? { [h[1]]: comfy.history[h[1]] } : {})
    if (u.pathname === '/queue') return json(200, { queue_running: [], queue_pending: [] })
    if (u.pathname.startsWith('/view')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('comfy mp4 bytes')
    // Higgsfield's CDN (the stand-in CLI's result_url)
    if (u.pathname.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('happywan mp4 bytes')
    // fal.ai
    fal.asked.push({ method: req.method, path: u.pathname, auth: req.headers.authorization || null, body: body.length && req.headers['content-type']?.includes('json') ? JSON.parse(body.toString()) : null })
    if (u.pathname.startsWith('/put/')) return fal.uploads.push({ path: u.pathname, type: req.headers['content-type'] }), res.end()
    if (u.pathname.startsWith('/falvideo/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('fal mp4 bytes')
    if (req.headers.authorization !== `Key ${FAL_KEY}`) return json(401, { detail: 'Unauthorized' })
    if (u.pathname === '/storage/upload/initiate') {
      const id = fal.asked.length
      return json(200, { upload_url: `${base}/put/${id}`, file_url: `https://v3.fal.media/files/${id}` })
    }
    const m = u.pathname.match(/^\/req\/([^/]+)(\/status|\/cancel)?$/)
    if (m) {
      const r = fal.reqs.get(m[1])
      if (!r) return json(404, { detail: 'Not found' })
      if (m[2] === '/status') return r.asks++, json(200, { status: r.plan[Math.min(r.asks - 1, r.plan.length - 1)] })
      if (m[2] === '/cancel') return json(202, { status: 'CANCELLATION_REQUESTED' })
      return json(200, { video: { url: `${base}/falvideo/${m[1]}.mp4` }, duration: r.input.duration })
    }
    if (req.method === 'POST') {
      if (fal.refuseNext) return (fal.refuseNext = false), json(422, { detail: 'content checker refused it' })
      const id = `r${fal.next++}`
      fal.reqs.set(id, { asks: 0, plan: ['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'], endpoint: u.pathname, input: JSON.parse(body.toString() || '{}') })
      return json(200, { request_id: id, status_url: `${base}/req/${id}/status`, response_url: `${base}/req/${id}`, cancel_url: `${base}/req/${id}/cancel` })
    }
    json(404, { detail: 'No route' })
  })
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const base = `http://127.0.0.1:${port}`
process.env.IV_STUDIO_FAL_QUEUE = base
process.env.IV_STUDIO_FAL_REST = base
process.env.IV_STUDIO_FAL_API = base

const stateFile = path.join(tmp, 'hf-state.json')
const reset = (extra = {}) => fs.writeFileSync(stateFile, JSON.stringify({ calls: [], jobs: {}, next: 1, credits: 2213.08, base, workspace: 'ws-1111-2222', ...extra }))
const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))
process.env.HF_STANDIN_STATE = stateFile
const STANDIN = path.resolve('test/fixtures/hf-standin.mjs')
reset()

const hw = await import('../src/service/happywan.js')
const { HAPPYWAN, planHappyWan, happyWanCost, happyWanQuote, happyWanComfyQuote, happyWanCliParams, happyWanFalInput, happyWanGraph, wanPrompt, HAPPYWAN_FAL, HAPPYWAN_NODES } = hw
const { planMagi, magiCliParams } = await import('../src/service/magi.js')
const { seedancePictures } = await import('../src/service/bible.js')
const { fillDefaults } = await import('../src/service/nodeschema.js')
const { graphProblems } = await import('../src/service/seedance.js')
const { priceGraph } = await import('../src/service/pricing.js')
const { HiggsfieldPlan } = await import('../src/service/higgsfieldcli.js')
const { Studio, renderFacts, onHiggsfield, onFal } = await import('../src/service/studio.js')
const { MODELS, readyRoutes, pickRoute } = await import('../src/renderer/src/providers.js')
const { ROUTES, LENGTH, NAMES, PAID, canUse, estimate } = await import('../src/service/filmmodels.js')
const { laneOf, MODEL_NAMES } = await import('../src/service/queuemath.js')
const own = seedancePictures(tess)
const staged = (plan) => ({ pictures: plan.refs.pictures.map((f) => path.basename(f)), videos: plan.refs.videos.map((f) => path.basename(f)), audios: plan.refs.audios.map((f) => path.basename(f)) })
const flagValues = (args, flag) => args.flatMap((x, i) => (x === flag ? [args[i + 1]] : []))

// ---------- the plan ----------
await ok('a HappyWan shot: 720p on the Higgsfield plan unless asked otherwise, 2 to 45 seconds, final as it is', () => {
  const p = planHappyWan({ prompt: 'A storm rolls in over the harbour.' })
  assert.equal(p.engine, HAPPYWAN)
  assert.equal(p.request.payer, 'plan')
  assert.equal(p.request.tier, '720p')
  assert.equal(p.route, 'text')
  assert.deepEqual([p.resolved.width, p.resolved.height], [1280, 720])
  assert.equal(planHappyWan({ prompt: 'x', seconds: 2 }).resolved.seconds, 2)
  assert.equal(planHappyWan({ prompt: 'x', seconds: 45, tier: '1080p', aspect: '9:16' }).resolved.height, 1920)
  assert.throws(() => planHappyWan({ prompt: 'x', seconds: 1 }), /2 to 45 seconds/)
  assert.throws(() => planHappyWan({ prompt: 'x', seconds: 46 }), /2 to 45 seconds/)
  assert.throws(() => planHappyWan({ prompt: 'x', tier: 'draft' }), /480p, 720p, 1080p/)
  assert.throws(() => planHappyWan({ prompt: 'x', aspect: '2:1' }), /HappyWan makes/)
  assert.throws(() => planHappyWan({ prompt: ' ' }), /prompt is required/)
  assert.equal(planHappyWan({ prompt: 'x', previews: 9 }).resolved.previews, 3, 'three takes at most')
})

await ok('no Continue, and no Higgsfield API key route (Higgsfield’s API doesn’t list HappyWan)', () => {
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'continue', media: [{ kind: 'video', file: clip }] }), /doesn’t carry a clip on with HappyWan/)
  assert.throws(() => planHappyWan({ prompt: 'x', payer: 'key' }), /Higgsfield’s API doesn’t offer HappyWan/)
})

await ok('references: up to 50 pictures, 10 clips, 10 sounds, each clip and sound 2 to 45 s and 45 s in all', () => {
  const pics = Array.from({ length: 51 }, (_, i) => ({ kind: 'picture', file: `p${i}.png` }))
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'reference', media: pics }), /at most 50 pictures/)
  assert.equal(planHappyWan({ prompt: 'x', mode: 'reference', media: pics.slice(0, 50) }).refs.pictures.length, 50)
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'reference', media: Array.from({ length: 11 }, (_, i) => ({ kind: 'video', file: `v${i}.mp4` })) }), /at most 10 videos/)
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'reference', media: [{ kind: 'video', file: 'a.mp4' }] }, [], { durations: { 'a.mp4': 1.2 } }), /2 to 45 seconds long/)
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'reference', media: [{ kind: 'video', file: 'a.mp4' }, { kind: 'video', file: 'b.mp4' }] }, [], { durations: { 'a.mp4': 30, 'b.mp4': 20 } }), /more than 45 seconds/)
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'reference' }), /at least one picture/)
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'frames', media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }, { kind: 'picture', file: place }] }), /needs 1 picture/)
  assert.throws(() => planHappyWan({ prompt: 'x', mode: 'frames', media: [{ kind: 'picture', file: first }, { kind: 'video', file: clip }] }), /pictures only/)
})

await ok('wanPrompt writes @image1, @video2, @audio1 the way Alibaba names them', () => {
  assert.equal(wanPrompt('@image1 is the place. @Video2 shows the move; @audio1 is her voice.'), 'Image 1 is the place. Video 2 shows the move; Audio 1 is her voice.')
  assert.equal(wanPrompt('email@image1x stays'), 'email@image1x stays')
})

await ok('a character comes along exactly as with MAGI-2 and Seedance: the same pictures and the same prompt', () => {
  for (const mode of ['text', 'reference']) {
    const media = mode === 'reference' ? [{ kind: 'picture', file: place }] : []
    const ask = { mode, prompt: mode === 'reference' ? '@image1 is the place. Tess walks in.' : 'Tess walks in.', character: 'tess', seconds: 5, media }
    const w = planHappyWan(ask, [tess], { pictures: own })
    const m = planMagi({ ...ask, payer: 'plan' }, [tess], { pictures: own })
    assert.deepEqual(w.refs.pictures, m.refs.pictures, mode)
    assert.equal(w.request.prompt, m.request.prompt, mode)
    assert.equal(w.route, 'reference')
  }
  const f = planHappyWan({ mode: 'frames', prompt: 'Tess turns.', character: 'tess', media: [{ kind: 'picture', file: first }] }, [tess], { pictures: own })
  assert.deepEqual(f.refs.pictures, [first], 'First / last frame only names her')
  assert.ok(f.notes.some((x) => /only named/.test(x)))
  const v = planHappyWan({ prompt: 'Tess speaks.', character: 'tess', voiceLine: voice }, [tess], { pictures: own })
  assert.deepEqual(v.refs.audios, [voice])
  assert.match(v.request.prompt, /@audio1 is Tess's voice/)
})

// ---------- prices ----------
await ok('prices: Higgsfield 1.5 / 2.75 / 5.25 credits a second, fal $0.05 / $0.10 / $0.20, per take', () => {
  assert.deepEqual([happyWanCost('480p', 5).credits, happyWanCost('720p', 5).credits, happyWanCost('1080p', 5).credits], [7.5, 13.75, 26.25])
  assert.equal(happyWanCost('1080p', 45).credits, 236.25)
  assert.deepEqual([happyWanCost('480p', 10).usd, happyWanCost('720p', 10).usd, happyWanCost('1080p', 10).usd], [0.5, 1, 2])
  assert.equal(happyWanCost('720p', 5, 3).credits, 41.25)
  assert.equal(happyWanCost('720p', 5, 2, 6).usd, 2.2, 'fal bills the reference clips’ seconds too')
  const q = happyWanQuote(planHappyWan({ prompt: 'x', seconds: 5, previews: 2 }))
  assert.equal(q.provider, 'higgsfield-plan')
  assert.equal(q.credits, 27.5)
  assert.equal(q.label, '27.5 credits on your Higgsfield plan')
  const f = happyWanQuote(planHappyWan({ prompt: 'x', seconds: 8, tier: '1080p', payer: 'fal' }))
  assert.equal(f.provider, 'fal')
  assert.equal(f.max, 1.6)
  assert.equal(f.label, '$1.60 on your fal.ai key')
  const withClip = happyWanQuote(planHappyWan({ prompt: '@video1', mode: 'reference', payer: 'fal', media: [{ kind: 'video', file: clip }] }))
  assert.ok(withClip.about && /^about /.test(withClip.label), 'a clip whose length can’t be read is said to be about')
})

await ok('Film it and the queue know HappyWan: its name, routes, 2 to 45 s, its lanes, no Continue', () => {
  assert.equal(NAMES.happywan, 'HappyWan')
  assert.ok(PAID.includes('happywan'))
  assert.deepEqual(ROUTES.happywan, ['plan', 'fal', 'comfy'])
  assert.deepEqual(LENGTH.happywan, [2, 45])
  assert.equal(estimate('happywan', 'plan', 10).credits, 27.5)
  assert.ok(Math.abs(estimate('happywan', 'fal', 10).usd - 1) < 0.001)
  assert.equal(MODEL_NAMES.happywan, 'HappyWan')
  assert.equal(laneOf({ engine: 'happywan', payer: 'plan' }), 'hf-plan')
  assert.equal(laneOf({ engine: 'happywan', payer: 'fal' }), 'fal')
  assert.equal(laneOf({ engine: 'happywan', payer: 'comfy' }), 'comfyui')
  const film = { shots: [{ id: 'a', seconds: 5 }, { id: 'b', seconds: 5, continues: 'a' }] }
  assert.equal(canUse(film, film, film.shots[0], 'happywan', 'plan').ok, true)
  assert.equal(canUse(film, film, film.shots[1], 'happywan', 'plan').ok, false, 'a continuing shot can’t use HappyWan')
})

await ok('Create’s More models lists HappyWan on the Higgsfield plan, fal.ai and Comfy credits, carrying characters', () => {
  const m = MODELS.find((x) => x.id === 'happywan')
  assert.equal(m.name, 'HappyWan')
  assert.equal(m.characters, 'pictures')
  assert.deepEqual(m.routes.map((r) => [r.payer, r.provider]), [['plan', 'hf-plan'], ['fal', 'fal'], ['comfy', 'comfy']])
  assert.ok(!m.routes.some((r) => r.provider === 'hf-key'))
  assert.deepEqual(readyRoutes('happywan', { falKey: true }).map((r) => r.payer), ['fal'])
  assert.equal(pickRoute('happywan', { falKey: true, account: { hasKey: true } }, 'comfy').payer, 'comfy')
  assert.ok(MODELS.findIndex((x) => x.id === 'happywan') < MODELS.findIndex((x) => x.id === 'ltx'))
})

// ---------- what each provider is sent ----------
await ok('Higgsfield CLI flags: words; first and last frame (shape from the frame); references repeated per file', () => {
  const t = happyWanCliParams(planHappyWan({ prompt: 'A storm', seconds: 6, aspect: '9:16', tier: '480p', audio: false }))
  assert.deepEqual(t, ['--prompt', 'A storm', '--duration', '6', '--resolution', '480p', '--generate-audio', 'false', '--aspect-ratio', '9:16'])
  assert.ok(!t.includes('--seed'), 'HappyWan on Higgsfield takes no seed')
  const f = happyWanCliParams(planHappyWan({ mode: 'frames', prompt: 'x', media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }] }))
  assert.deepEqual(flagValues(f, '--aspect-ratio'), ['auto'])
  assert.deepEqual([flagValues(f, '--start-image'), flagValues(f, '--end-image')], [[first], [last]])
  const r = happyWanCliParams(planHappyWan({ mode: 'reference', prompt: '@image1 @image2 @video1 @audio1', media: [{ kind: 'picture', file: place }, { kind: 'picture', file: face }, { kind: 'video', file: clip }, { kind: 'audio', file: voice }] }))
  assert.deepEqual(flagValues(r, '--image-references'), [place, face])
  assert.deepEqual(flagValues(r, '--video-references'), [clip])
  assert.deepEqual(flagValues(r, '--audio-references'), [voice])
  assert.equal(r[r.indexOf('--prompt') + 1], 'Image 1 Image 2 Video 1 Audio 1')
})

await ok('fal.ai: the text, image and reference endpoints with their own fields', () => {
  const t = happyWanFalInput(planHappyWan({ prompt: 'A storm', seconds: 7, aspect: '21:9', tier: '1080p', payer: 'fal' }))
  assert.equal(t.endpoint, HAPPYWAN_FAL.text)
  assert.deepEqual(t.input, { prompt: 'A storm', resolution: '1080p', duration: 7, audio: true, aspect_ratio: '21:9' })
  const f = happyWanFalInput(planHappyWan({ mode: 'frames', prompt: 'x', payer: 'fal', media: [{ kind: 'picture', file: first }] }), { pictures: ['https://f/1'], videos: [], audios: [] })
  assert.equal(f.endpoint, HAPPYWAN_FAL.frames)
  assert.equal(f.input.start_image_url, 'https://f/1')
  assert.ok(!('end_image_url' in f.input))
  assert.equal(f.input.aspect_ratio, 'adaptive')
  const r = happyWanFalInput(planHappyWan({ mode: 'reference', prompt: '@image1 @video1', payer: 'fal', media: [{ kind: 'picture', file: place }, { kind: 'video', file: clip }] }), { pictures: ['https://f/p'], videos: ['https://f/v'], audios: [] })
  assert.equal(r.endpoint, HAPPYWAN_FAL.reference)
  assert.deepEqual([r.input.reference_image_urls, r.input.reference_video_urls], [['https://f/p'], ['https://f/v']])
  assert.equal(r.input.prompt, 'Image 1 Video 1')
})

await ok('ComfyUI: one HappyWan node and one SaveVideo per take, ComfyUI finds nothing missing', () => {
  const t = planHappyWan({ payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 2, seed: 7, tier: '1080p' })
  const g = happyWanGraph(t, staged(t), info, 'shot_r1', fillDefaults)
  assert.equal(g.take1.class_type, HAPPYWAN_NODES.text)
  assert.equal(g.take1.inputs.model, 'happywan')
  assert.equal(g.take1.inputs['model.resolution'], '1080P')
  assert.equal(g.take1.inputs['model.duration'], '5')
  assert.notEqual(g.take1.inputs['model.seed'], g.take2.inputs['model.seed'])
  assert.deepEqual(g.save2.inputs.video, ['take2', 0])
  assert.match(g.save1.inputs.filename_prefix, /^IV Studio\/happywan\/shot_r1_take1/)
  assert.deepEqual(graphProblems(g, info), [])
  const f = planHappyWan({ payer: 'comfy', mode: 'frames', prompt: 'x', media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }] })
  const gf = happyWanGraph(f, staged(f), info, 'f', fillDefaults)
  assert.equal(gf.take1.class_type, HAPPYWAN_NODES.frames)
  assert.deepEqual([gf.take1.inputs['model.first_frame'], gf.take1.inputs['model.last_frame']], [['img1', 0], ['img2', 0]])
  assert.equal(gf.take1.inputs['model.ratio'], 'adaptive')
  assert.deepEqual(graphProblems(gf, info), [])
  const r = planHappyWan({ payer: 'comfy', mode: 'reference', prompt: '@image1 is the place. Tess walks in.', character: 'tess', media: [{ kind: 'picture', file: place }] }, [tess], { pictures: own })
  const gr = happyWanGraph(r, staged(r), info, 'r', fillDefaults)
  assert.deepEqual(gr.take1.inputs['model.reference_images.image1'], ['img1', 0])
  assert.equal(gr.img2.inputs.image, 'tess-face.png', 'the character after the person’s own pictures, face first')
  assert.match(gr.take1.inputs['model.prompt'], /^Image 2 defines Tess's face/)
  assert.deepEqual(graphProblems(gr, info), [])
})

await ok('ComfyUI prices HappyWan itself ($0.143 a second at 720p); with a reference clip only a rate, so IV Studio works it out', async () => {
  const t = planHappyWan({ payer: 'comfy', prompt: 'x', seconds: 5, previews: 2 })
  const p = await priceGraph(happyWanGraph(t, staged(t), info, 'p', fillDefaults), info)
  assert.ok(p.paid && !p.unknown.length)
  assert.ok(Math.abs(p.max - 1.43) < 0.001, `got ${p.max}`)
  const c = planHappyWan({ payer: 'comfy', mode: 'reference', prompt: '@video1', seconds: 6, tier: '480p', media: [{ kind: 'video', file: clip }] })
  const rate = await priceGraph(happyWanGraph(c, staged(c), info, 'c', fillDefaults), info)
  assert.equal(rate.unknown.length, 1, 'ComfyUI shows "$0.0715/second", not a total')
  const q = happyWanComfyQuote(c, 0)
  assert.deepEqual([q.min, q.max], [0.43, 3.65], 'all 45 s of clips counted when their length can’t be read')
  assert.equal(happyWanComfyQuote(c, 4).max, 0.72)
  assert.match(q.label, /^up to \$3\.65 on your Comfy credits/)
})

// ---------- in Studio: the Higgsfield plan ----------
const dataDir = path.join(tmp, 'data')
fs.mkdirSync(dataDir)
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: base })
studio.comfy.filesFor = async () => ({})
studio.comfy.posix = async () => false
const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)
const jobFiles = () => fs.readdirSync(path.join(dataDir, 'jobs')).map((f) => fs.readFileSync(path.join(dataDir, 'jobs', f), 'utf8')).join('\n')

await ok('on the plan without the CLI: says where to sign in, nothing made', async () => {
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 13.75 } }), (e) => e.code === 'no_cli' && /Settings → Providers/.test(e.message))
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'key', prompt: 'x', seconds: 5, spend: { approvedUsd: 9 } }), /Higgsfield’s API doesn’t offer HappyWan/)
  assert.equal(shots(), 0)
})
studio.higgsfieldCli = () => new HiggsfieldPlan(STANDIN)

await ok('priceRender on the plan is Higgsfield’s own price, asked of its CLI (free)', async () => {
  reset()
  const q = await studio.priceRender({ engine: HAPPYWAN, payer: 'plan', tier: '1080p', prompt: '', seconds: 10, previews: 2 })
  assert.equal(q.provider, 'higgsfield-plan')
  assert.equal(q.credits, 105)
  assert.deepEqual(state().calls.map((c) => c.slice(0, 3).join(' ')), ['generate cost happy_wan'])
})

await ok('a plan run not agreed never starts; nor one Higgsfield now prices higher; dollars don’t pay the plan', async () => {
  reset()
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'plan', prompt: 'x', seconds: 5 }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedUsd: 99 } }), (e) => e.code === 'spend_not_approved')
  reset({ happyWanRate: { '480p': 2, '720p': 3, '1080p': 6 } })
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 13.75 } }), (e) => e.code === 'spend_not_approved' && /15 credits/.test(e.message))
  assert.ok(!(state().created || []).length, 'priced, never created')
  assert.equal(shots(), 0)
})

let planJob
await ok('on the plan: priced again, then one create per take with the files, kept in the shot', async () => {
  reset()
  planJob = await studio.generatePreviews({ engine: HAPPYWAN, payer: 'plan', mode: 'reference', prompt: '@image1 is the place. A storm rolls in.', seconds: 5, previews: 2, media: [{ kind: 'picture', file: place }], spend: { approvedCredits: 27.5 } })
  const calls = state().calls
  assert.deepEqual(calls.map((c) => c.slice(0, 3).join(' ')), ['generate cost happy_wan', 'generate create happy_wan', 'generate create happy_wan'])
  assert.ok(!calls[0].includes('--image-references'), 'priced without uploading the pictures')
  assert.equal(calls[1][calls[1].indexOf('--image-references') + 1], place)
  assert.equal(planJob.plan.engine, HAPPYWAN)
  assert.equal(planJob.plan.payer, 'plan')
  assert.deepEqual(planJob.plan.cost, { credits: 27.5, provider: 'higgsfield-plan' })
  assert.ok(onHiggsfield(planJob))
  assert.equal(shots(), 1)
})

await ok('refresh asks the CLI and downloads each take into the happywan folder; keeping one is free', async () => {
  let j
  for (let i = 0; i < 3; i++) j = await studio.refreshJob(planJob.id)
  assert.equal(j.status, 'success')
  assert.equal(j.outputs.length, 2)
  for (const o of j.outputs) {
    assert.ok(o.path.includes(`${path.sep}happywan${path.sep}`), o.path)
    assert.equal(fs.readFileSync(o.path, 'utf8'), 'happywan mp4 bytes')
  }
  const before = state().calls.length
  const fin = await studio.finishCandidate({ jobId: planJob.id, candidate: 2 })
  assert.equal(fin.status, 'success')
  assert.equal(fin.outputs[0].kind, 'final')
  assert.equal(state().calls.length, before, 'nothing asked of Higgsfield')
  const src = studio.getJob(planJob.id)
  const facts = renderFacts({ job: src, jobs: [src], request: src.plan.request })
  assert.deepEqual(facts.facts.find(([k]) => k === 'Cost'), ['Cost', '27.5 credits on your Higgsfield plan'])
  assert.ok(facts.facts.some(([k, v]) => /HappyWan/.test(String(v))), 'the Library names the model')
})

await ok('on the plan a first take Higgsfield refuses leaves no shot', async () => {
  reset({ refuse: 'insufficient credits' })
  const before = shots()
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 13.75 } }), (e) => e.code === 'no_credit')
  assert.equal(shots(), before)
})

// ---------- in Studio: fal.ai ----------
await ok('on fal.ai without a key: says where to add one', async () => {
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'fal', prompt: 'x', seconds: 5, spend: { approvedUsd: 9 } }), (e) => e.code === 'no_key' && /Settings → Providers/.test(e.message))
})
studio.falKey = () => FAL_KEY

let falJob
await ok('on fal.ai: refused without the price agreed; with it the references go up once and each take names them', async () => {
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'fal', prompt: 'x', seconds: 5, previews: 2, spend: { approvedUsd: 0.5 } }), (e) => e.code === 'spend_not_approved')
  assert.equal(fal.reqs.size, 0)
  const q = await studio.priceRender({ engine: HAPPYWAN, payer: 'fal', tier: '720p', prompt: '', seconds: 5, previews: 2 })
  assert.equal(q.max, 1)
  falJob = await studio.generatePreviews({ engine: HAPPYWAN, payer: 'fal', mode: 'reference', tier: '720p', prompt: '@image1 is the place. A storm rolls in.', seconds: 5, previews: 2, media: [{ kind: 'picture', file: place }], spend: { approvedUsd: 1 } })
  assert.equal(fal.uploads.length, 1, 'one upload for both takes')
  const subs = [...fal.reqs.values()]
  assert.equal(subs.length, 2)
  assert.ok(subs.every((r) => r.endpoint === `/${HAPPYWAN_FAL.reference}`))
  assert.equal(subs[0].input.prompt, 'Image 1 is the place. A storm rolls in.')
  assert.equal(subs[0].input.reference_image_urls.length, 1)
  assert.ok(onFal(falJob))
  assert.deepEqual(falJob.plan.cost, { usd: 1, provider: 'fal' })
  assert.ok(!jobFiles().includes(FAL_KEY) && !jobFiles().includes('secret789'), 'the key is never kept with a job')
})

await ok('fal.ai takes are downloaded into the happywan folder', async () => {
  let j
  for (let i = 0; i < 4; i++) j = await studio.refreshJob(falJob.id)
  assert.equal(j.status, 'success')
  const takes = j.outputs.filter((o) => o.kind === 'preview')
  assert.equal(takes.length, 2)
  for (const o of takes) assert.ok(o.path.includes(`${path.sep}happywan${path.sep}`) && fs.readFileSync(o.path, 'utf8') === 'fal mp4 bytes', o.path)
})

await ok('on fal.ai a first take fal refuses leaves no shot', async () => {
  const before = shots()
  fal.refuseNext = true
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'fal', prompt: 'x', seconds: 5, spend: { approvedUsd: 0.5 } }))
  assert.equal(shots(), before)
})

// ---------- in Studio: Comfy credits ----------
await ok('on Comfy credits without the Comfy.org key: says where to add it', async () => {
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'comfy', prompt: 'x', seconds: 5, spend: { approvedUsd: 9 } }), /Settings → Providers → Comfy account/)
  assert.equal(comfy.posted.length, 0)
})
studio.partnerKey = () => 'comfy-test-key'

await ok('a ComfyUI without HappyWan’s nodes says to update it', async () => {
  comfy.noNodes = true
  studio.comfy._info = {}
  await assert.rejects(studio.priceRender({ engine: HAPPYWAN, payer: 'comfy', prompt: 'x', seconds: 5 }), /ComfyUI from 7 December 2026 or newer/)
  comfy.noNodes = false
  studio.comfy._info = {}
})

let comfyJob
await ok('on Comfy credits: ComfyUI’s own price; refused without an OK; with one it goes to ComfyUI with the key', async () => {
  const q = await studio.priceRender({ engine: HAPPYWAN, payer: 'comfy', prompt: 'x', seconds: 5, previews: 1 })
  assert.ok(q.paid && !q.provider)
  assert.ok(Math.abs(q.max - 0.715) < 0.001, `got ${q.max}`)
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5 }))
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, spend: { approvedUsd: 0.5 } }))
  assert.equal(comfy.posted.length, 0)
  comfyJob = await studio.generatePreviews({ engine: HAPPYWAN, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, spend: { approvedUsd: 0.72 } })
  const sent = comfy.posted.at(-1)
  assert.equal(sent.extra_data.api_key_comfy_org, 'comfy-test-key')
  assert.equal(sent.prompt.take1.class_type, 'HappyWanReferenceToVideoApi')
  assert.ok(!jobFiles().includes('comfy-test-key'), 'the key is never kept with a job')
})

await ok('its take comes back from ComfyUI into the happywan folder, final as it is', async () => {
  comfy.history[comfyJob.promptId] = { status: { status_str: 'success', messages: [] }, outputs: { save1: { images: [{ filename: 'shot_take1_00001_.mp4', subfolder: 'IV Studio/happywan', type: 'output' }] } } }
  const done = await studio.refreshJob(comfyJob.id)
  assert.equal(done.status, 'success')
  const take = done.outputs.find((o) => o.kind === 'preview')
  assert.ok(take.path.includes(`${path.sep}happywan${path.sep}`), take.path)
  const fin = await studio.finishCandidate({ jobId: comfyJob.id, candidate: 1 })
  assert.equal(fin.outputs[0].kind, 'final')
})

await ok('on Comfy credits with a reference clip: the worked-out price must be agreed, then ComfyUI is told the rate was seen', async () => {
  const before = comfy.posted.length
  const q = await studio.priceRender({ engine: HAPPYWAN, payer: 'comfy', mode: 'reference', tier: '480p', prompt: '@video1 the move', seconds: 6, media: [{ kind: 'video', file: clip }] })
  assert.equal(q.max, 3.65)
  await assert.rejects(studio.generatePreviews({ engine: HAPPYWAN, payer: 'comfy', mode: 'reference', tier: '480p', prompt: '@video1 the move', seconds: 6, media: [{ kind: 'video', file: clip }], spend: { approvedUsd: 0.43 } }), (e) => e.code === 'needs_confirm')
  assert.equal(comfy.posted.length, before)
  const j = await studio.generatePreviews({ engine: HAPPYWAN, payer: 'comfy', mode: 'reference', tier: '480p', prompt: '@video1 the move', seconds: 6, media: [{ kind: 'video', file: clip }], spend: { approvedUsd: 3.65 } })
  assert.equal(comfy.posted.length, before + 1)
  assert.deepEqual(comfy.posted.at(-1).prompt.take1.inputs['model.reference_videos.video1'], ['vid1', 0])
  assert.equal(j.plan.cost.usd, 3.65)
})

await ok('the fal.ai key is kept when Settings saves it (it was dropped from 1.2.0 to 1.2.3)', async () => {
  const { writeSettings, readSettings } = await import('../src/service/paths.js')
  const dir = fs.mkdtempSync(path.join(tmp, 'settings-'))
  writeSettings({ falKey: 'sealed-standin' }, dir)
  assert.equal(readSettings(dir).falKey, 'sealed-standin')
  writeSettings({ falKey: null }, dir)
  assert.equal(readSettings(dir).falKey, null)
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n - failed} passed, ${failed} failed`)
if (failed) process.exit(1)
