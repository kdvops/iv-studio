// Muse Video 2.0 (Meta) as a Create model (src/service/muse.js, Studio's muse2 engine) on the person's own Higgsfield
// plan or fal.ai key: words, references, a first frame (fal) or a clip carried on, 720p with sound. Stand-ins answer
// for Higgsfield's CLI (test/fixtures/hf-standin.mjs) and fal.ai (a local server). Nothing reaches Higgsfield or
// fal.ai and nothing is spent.  node test/muse-video.mjs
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-muse-'))
const file = (name, bytes = 'x') => (fs.writeFileSync(path.join(tmp, name), bytes), path.join(tmp, name))
const face = file('tess-face.png')
const body = file('tess-body.png')
const place = file('place.png')
const first = file('first.png')
const clip = file('clip.mp4')
const clip2 = file('clip2.mp4')
const voice = file('voice.wav')
const tess = { id: 'tess', name: 'Tess Hart', about: 'a woman in her thirties', look: 'shoulder-length auburn hair, freckles', pictures: [{ file: body, role: 'full body' }, { file: face, role: 'face' }] }

const FAL_KEY = 'falkey123:secret789'
const fal = { asked: [], uploads: [], reqs: new Map(), next: 1 }
const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const raw = Buffer.concat(chunks)
    const json = (code, v) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(v)))
    const u = new URL(req.url, 'http://x')
    if (u.pathname.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('hf mp4 bytes')
    fal.asked.push({ method: req.method, path: u.pathname })
    if (u.pathname.startsWith('/put/')) return fal.uploads.push(u.pathname), res.end()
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
      return json(200, { video: { url: `${base}/falvideo/${m[1]}.mp4` } })
    }
    if (req.method === 'POST') {
      const id = `r${fal.next++}`
      fal.reqs.set(id, { asks: 0, plan: ['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'], endpoint: u.pathname, input: JSON.parse(raw.toString() || '{}') })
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

const { MUSE, MUSE_FAL, planMuse, museCliParams, museFalInput, museQuote, museCost } = await import('../src/service/muse.js')
const { seedancePictures } = await import('../src/service/bible.js')
const { HiggsfieldPlan } = await import('../src/service/higgsfieldcli.js')
const { Studio, renderFacts, onHiggsfield, onFal } = await import('../src/service/studio.js')
const { MODELS, readyRoutes, hasRoute } = await import('../src/renderer/src/providers.js')
const { laneOf, isOnline, takesOf, MODEL_NAMES } = await import('../src/service/queuemath.js')
const { seedanceSystem } = await import('../src/service/seedwriter.js')
const own = seedancePictures(tess)
const flagValues = (args, flag) => args.flatMap((x, i) => (x === flag ? [args[i + 1]] : []))

// ---------- the plan ----------
await ok('a Muse shot: 720p with sound on the Higgsfield plan unless asked otherwise, 4 to 30 seconds, final as it is', () => {
  const p = planMuse({ prompt: 'A storm rolls in over the harbour.' })
  assert.equal(p.engine, MUSE)
  assert.equal(p.request.payer, 'plan')
  assert.equal(p.route, 'text')
  assert.deepEqual([p.resolved.width, p.resolved.height, p.resolved.tier], [1280, 720, '720p'])
  assert.equal(planMuse({ prompt: 'x', seconds: 4 }).resolved.seconds, 4)
  assert.equal(planMuse({ prompt: 'x', seconds: 30, aspect: '21:9' }).resolved.seconds, 30)
  assert.throws(() => planMuse({ prompt: 'x', seconds: 3 }), /4 to 30 seconds/)
  assert.throws(() => planMuse({ prompt: 'x', seconds: 31 }), /4 to 30 seconds/)
  assert.throws(() => planMuse({ prompt: 'x', aspect: 'auto' }), /Muse Video 2 makes/)
  assert.throws(() => planMuse({ prompt: 'x', payer: 'key' }), /Higgsfield’s API doesn’t offer Muse/)
  assert.throws(() => planMuse({ prompt: 'x', payer: 'comfy' }), /isn’t on Comfy credits/)
  assert.equal(planMuse({ prompt: 'x', previews: 9 }).resolved.previews, 3)
})

await ok('references: pictures, clips and sounds by role, a character as pictures, a voice line as a sound', () => {
  const p = planMuse({ mode: 'reference', prompt: '@image1 is the place. @video1 gives the camera move. {char} walks in.', character: 'tess', voiceLine: voice, media: [{ kind: 'picture', file: place }, { kind: 'video', file: clip }] }, [tess], { pictures: own })
  assert.equal(p.route, 'reference')
  assert.deepEqual(p.refs.pictures, [place, ...own.map((o) => o.file)])
  assert.deepEqual(p.refs.videos, [clip])
  assert.deepEqual(p.refs.audios, [voice])
  assert.match(p.request.prompt, /@audio1 is Tess's voice/)
  const args = museCliParams(p)
  assert.deepEqual(flagValues(args, '--image-references'), p.refs.pictures)
  assert.deepEqual(flagValues(args, '--video-references'), [clip])
  assert.deepEqual(flagValues(args, '--audio-references'), [voice])
  assert.ok(!args.includes('--resolution') && !args.includes('--mode'), 'Higgsfield’s Muse takes no resolution; generate is its default mode')
  assert.match(args[args.indexOf('--prompt') + 1], /@Image1 is the place\. @Video1 gives the camera move/)
})

await ok('limits: 20 pictures, 5 clips (each 4 s or longer, 30 s in all), 5 sounds', () => {
  const many = (k, kind, ext) => Array.from({ length: k }, (_, i) => ({ kind, file: file(`${kind}${i}.${ext}`) }))
  assert.throws(() => planMuse({ mode: 'reference', prompt: 'x', media: many(21, 'picture', 'png') }), /at most 20 pictures/)
  assert.throws(() => planMuse({ mode: 'reference', prompt: 'x', media: many(6, 'video', 'mp4') }), /at most 5 clips/)
  assert.throws(() => planMuse({ mode: 'reference', prompt: 'x', media: many(6, 'audio', 'wav') }), /at most 5 sounds/)
  assert.throws(() => planMuse({ mode: 'reference', prompt: 'x', media: [{ kind: 'video', file: clip }] }, [], { durations: { [clip]: 3 } }), /at least 4 seconds/)
  assert.throws(() => planMuse({ mode: 'reference', prompt: 'x', media: [{ kind: 'video', file: clip }, { kind: 'video', file: clip2 }] }, [], { durations: { [clip]: 20, [clip2]: 15 } }), /more than 30 seconds/)
  assert.equal(planMuse({ mode: 'reference', prompt: 'x', media: [{ kind: 'video', file: clip }, { kind: 'video', file: clip2 }] }, [], { durations: { [clip]: 15, [clip2]: 15 } }).route, 'reference')
})

await ok('Continue a video: exactly one clip and nothing else, mode video_extend, one take', () => {
  const c = planMuse({ mode: 'continue', prompt: 'She turns and walks out.', previews: 3, media: [{ kind: 'video', file: clip }] })
  assert.equal(c.route, 'continue')
  assert.equal(c.resolved.previews, 1)
  const args = museCliParams(c)
  assert.equal(args[args.indexOf('--mode') + 1], 'video_extend')
  assert.deepEqual(flagValues(args, '--video-references'), [clip])
  assert.ok(!args.includes('--image-references') && !args.includes('--audio-references'))
  assert.throws(() => planMuse({ mode: 'continue', prompt: 'x', media: [{ kind: 'video', file: clip }, { kind: 'picture', file: place }] }), /exactly one clip and nothing else/)
  assert.throws(() => planMuse({ mode: 'continue', prompt: 'x' }), /exactly one clip/)
  const withChar = planMuse({ mode: 'continue', prompt: 'x', character: 'tess', voiceLine: voice, media: [{ kind: 'video', file: clip }] }, [tess], { pictures: own })
  assert.deepEqual([withChar.refs.pictures.length, withChar.refs.audios.length], [0, 0], 'nothing rides along with the clip')
  assert.equal(takesOf({ mode: 'continue', previews: 3 }), 1)
})

await ok('First frame: fal only (image-to-video, one picture); the plan says why not', () => {
  assert.throws(() => planMuse({ mode: 'frames', prompt: 'x', media: [{ kind: 'picture', file: first }] }), /takes no first frame/)
  const f = planMuse({ payer: 'fal', mode: 'frames', prompt: 'She looks up.', media: [{ kind: 'picture', file: first }] })
  const { endpoint, input } = museFalInput(f, { pictures: ['u1'], videos: [], audios: [] })
  assert.equal(endpoint, MUSE_FAL.frames)
  assert.deepEqual(input, { prompt: 'She looks up.', duration: 5, resolution: '720p', image_url: 'u1' })
  assert.throws(() => planMuse({ payer: 'fal', mode: 'frames', prompt: 'x', media: [{ kind: 'picture', file: first }, { kind: 'picture', file: place }] }), /exactly 1 picture/)
})

await ok('fal: text, reference (pictures and sounds, no clips) and continue-video, each with its own inputs', () => {
  assert.deepEqual(museFalInput(planMuse({ payer: 'fal', prompt: 'x', aspect: '9:16' })), { endpoint: MUSE_FAL.text, input: { prompt: 'x', duration: 5, resolution: '720p', aspect_ratio: '9:16' } })
  const r = museFalInput(planMuse({ payer: 'fal', mode: 'reference', prompt: '@image1 @audio1', media: [{ kind: 'picture', file: place }, { kind: 'audio', file: voice }] }), { pictures: ['p'], videos: [], audios: ['a'] })
  assert.equal(r.endpoint, MUSE_FAL.reference)
  assert.deepEqual([r.input.reference_image_urls, r.input.reference_audio_urls, r.input.prompt], [['p'], ['a'], '@Image1 @Audio1'])
  assert.throws(() => planMuse({ payer: 'fal', mode: 'reference', prompt: 'x', media: [{ kind: 'video', file: clip }] }), /Reference clips run on your Higgsfield plan/)
  const c = museFalInput(planMuse({ payer: 'fal', mode: 'continue', prompt: 'x', media: [{ kind: 'video', file: clip }] }), { pictures: [], videos: ['v'], audios: [] })
  assert.deepEqual([c.endpoint, c.input.video_url], [MUSE_FAL.continue, 'v'])
})

await ok('prices: 1 credit a second on the plan; $0.08 a second on fal, and a carried-on clip counts too (up to 30 s)', () => {
  assert.deepEqual([museCost(10, 2).credits, museCost(10, 2).usd], [20, 1.6])
  assert.equal(museCost(5, 1, 12).usd, 1.36)
  assert.equal(museCost(5, 1, 90).usd, 2.8)
  const c = planMuse({ payer: 'fal', mode: 'continue', prompt: 'x', media: [{ kind: 'video', file: clip }] })
  assert.match(museQuote(c).label, /^up to \$2\.80/, 'a clip whose length can’t be read counts at fal’s 30 s')
  assert.equal(museQuote(c, { clipSeconds: 12 }).max, 1.36)
  assert.match(museQuote(planMuse({ prompt: 'x', seconds: 6, previews: 2 }), { perTakeCredits: 6 }).label, /^12 credits on your Higgsfield plan/)
})

await ok('shown only where set up; never in the Comfy.org limit; the writer has Muse’s own rules', () => {
  assert.deepEqual(MODELS.find((m) => m.id === MUSE).routes.map((r) => r.provider), ['hf-plan', 'fal'])
  const none = { account: { hasKey: false }, hfPlan: { signedIn: false }, hfKey: false, falKey: false }
  assert.equal(hasRoute(MUSE, { ...none, account: { hasKey: true }, hfKey: true }), false)
  assert.deepEqual(readyRoutes(MUSE, { ...none, hfPlan: { signedIn: true }, falKey: true }).map((r) => r.payer), ['plan', 'fal'])
  assert.ok(isOnline({ engine: MUSE }))
  assert.deepEqual([laneOf({ engine: MUSE, payer: 'plan' }), laneOf({ engine: MUSE, payer: 'fal' })], ['hf-plan', 'fal'])
  assert.equal(MODEL_NAMES[MUSE], 'Muse Video 2')
  const sys = seedanceSystem({ mode: 'continue', seconds: 6, target: 'muse2' })
  assert.match(sys, /Meta Muse Video 2|Muse Video 2 reads plain English/)
  assert.ok(!/[–—]/.test(sys))
})

// ---------- in Studio ----------
const dataDir = path.join(tmp, 'data')
fs.mkdirSync(dataDir)
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: base })
studio.comfy.filesFor = async () => ({})
studio.comfy.posix = async () => false
const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)

await ok('on the plan without the CLI, or fal without a key: says where to set it up, nothing made', async () => {
  await assert.rejects(studio.generatePreviews({ engine: MUSE, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 5 } }), (e) => e.code === 'no_cli')
  await assert.rejects(studio.generatePreviews({ engine: MUSE, payer: 'fal', prompt: 'x', seconds: 5, spend: { approvedUsd: 1 } }), (e) => e.code === 'no_key')
  assert.equal(shots(), 0)
})
studio.higgsfieldCli = () => new HiggsfieldPlan(STANDIN)
studio.falKey = () => FAL_KEY

let planJob
await ok('on the plan: Higgsfield’s price first, refused until agreed, then one job a take, final as it is', async () => {
  reset()
  const q = await studio.priceRender({ engine: MUSE, payer: 'plan', mode: 'reference', prompt: '@image1', seconds: 6, previews: 2, media: [{ kind: 'picture', file: place }] })
  assert.equal(q.credits, 12)
  assert.ok(!state().calls[0].includes('--image-references'), 'priced without uploading the pictures')
  await assert.rejects(studio.generatePreviews({ engine: MUSE, payer: 'plan', mode: 'reference', prompt: '@image1', seconds: 6, previews: 2, media: [{ kind: 'picture', file: place }], spend: { approvedCredits: 11 } }), (e) => e.code === 'spend_not_approved')
  assert.equal((state().created || []).length, 0)
  planJob = await studio.generatePreviews({ engine: MUSE, payer: 'plan', mode: 'reference', prompt: '@image1 is the place.', seconds: 6, previews: 2, media: [{ kind: 'picture', file: place }], spend: { approvedCredits: 12 } })
  assert.equal(state().created.length, 2)
  assert.ok(state().created.every((c) => c.model === 'muse_video_2_0' && flagValues(c.args, '--image-references')[0] === place))
  assert.ok(onHiggsfield(planJob))
  let j
  for (let i = 0; i < 3; i++) j = await studio.refreshJob(planJob.id)
  assert.equal(j.status, 'success')
  assert.ok(j.outputs.every((o) => o.path.includes(`${path.sep}muse${path.sep}`) && o.draftTaskId === undefined))
  const fin = await studio.finishCandidate({ jobId: planJob.id, candidate: 2 })
  assert.equal(fin.outputs[0].kind, 'final')
  const facts = renderFacts({ job: j, jobs: [j], request: j.plan.request })
  assert.equal(facts.model, MUSE)
})

await ok('Continue on the plan is priced with its clip (Higgsfield may price by it) and sent as video_extend', async () => {
  reset()
  const q = await studio.priceRender({ engine: MUSE, payer: 'plan', mode: 'continue', prompt: 'She walks out.', seconds: 5, media: [{ kind: 'video', file: clip }] })
  assert.equal(q.credits, 5)
  const priced = state().calls[0]
  assert.equal(priced[priced.indexOf('--mode') + 1], 'video_extend')
  assert.deepEqual(flagValues(priced, '--video-references'), [clip])
  const j = await studio.generatePreviews({ engine: MUSE, payer: 'plan', mode: 'continue', prompt: 'She walks out.', seconds: 5, media: [{ kind: 'video', file: clip }], spend: { approvedCredits: 5 } })
  assert.equal(state().created.length, 1)
  assert.equal(j.plan.resolved.previews, 1)
})

await ok('on fal: continue-video priced with the clip counted, then sent with the clip’s address', async () => {
  const q = await studio.priceRender({ engine: MUSE, payer: 'fal', mode: 'continue', prompt: 'x', seconds: 5, media: [{ kind: 'video', file: clip }] })
  assert.ok(q.max >= 0.4 && q.max <= 2.8, String(q.max))
  await assert.rejects(studio.generatePreviews({ engine: MUSE, payer: 'fal', mode: 'continue', prompt: 'x', seconds: 5, media: [{ kind: 'video', file: clip }], spend: { approvedUsd: 0.4 } }), (e) => e.code === 'spend_not_approved')
  const j = await studio.generatePreviews({ engine: MUSE, payer: 'fal', mode: 'continue', prompt: 'x', seconds: 5, media: [{ kind: 'video', file: clip }], spend: { approvedUsd: q.max } })
  const sub = [...fal.reqs.values()].at(-1)
  assert.equal(sub.endpoint, `/${MUSE_FAL.continue}`)
  assert.match(sub.input.video_url, /^https:\/\/v3\.fal\.media\/files\//)
  assert.ok(onFal(j))
  let r
  for (let i = 0; i < 4; i++) r = await studio.refreshJob(j.id)
  assert.equal(r.status, 'success')
})

// ---------- Edit a clip (2026-12-18: Replace → Swap people → Muse 2 edit) ----------
await ok('Edit a clip on the plan: video_edit with the clip and the person, priced by Higgsfield, one take', async () => {
  reset()
  const req = { engine: MUSE, payer: 'plan', mode: 'edit', prompt: 'Edit @video1: replace the woman with the man in @image1.', seconds: 5, media: [{ kind: 'video', file: clip }, { kind: 'picture', file: face }] }
  const q = await studio.priceRender(req)
  assert.equal(q.credits, 5)
  const priced = state().calls[0]
  assert.equal(priced[priced.indexOf('--mode') + 1], 'video_edit')
  assert.deepEqual(flagValues(priced, '--video-references'), [clip])
  assert.deepEqual(flagValues(priced, '--image-references'), [face])
  const j = await studio.generatePreviews({ ...req, previews: 3, spend: { approvedCredits: 5 } })
  assert.equal(j.plan.resolved.previews, 1, 'an edit is one take')
})
await ok('Edit a clip on fal: video-to-video with the clip and the person, the clip’s seconds billed too', async () => {
  const req = { engine: MUSE, payer: 'fal', mode: 'edit', prompt: 'Edit @video1: replace the woman with @image1.', seconds: 5, media: [{ kind: 'video', file: clip }, { kind: 'picture', file: face }] }
  const q = await studio.priceRender(req)
  assert.ok(q.max >= 0.4, String(q.max))
  const j = await studio.generatePreviews({ ...req, spend: { approvedUsd: q.max } })
  const sub = [...fal.reqs.values()].at(-1)
  assert.equal(sub.endpoint, `/${MUSE_FAL.edit}`)
  assert.equal(sub.input.video_urls.length, 1)
  assert.equal(sub.input.reference_image_urls.length, 1)
  assert.match(sub.input.prompt, /@Image1|@image1/)
  assert.ok(onFal(j))
})
await ok('Edit a clip needs exactly one clip and takes no sounds', () => {
  assert.throws(() => planMuse({ mode: 'edit', prompt: 'x', media: [{ kind: 'picture', file: face }] }), /exactly one clip/)
  assert.throws(() => planMuse({ mode: 'edit', prompt: 'x', media: [{ kind: 'video', file: clip }, { kind: 'audio', file: voice }] }), /no other sounds/)
  const p = planMuse({ mode: 'edit', prompt: 'x', media: [{ kind: 'video', file: clip }, { kind: 'picture', file: face }] })
  assert.equal(p.route, 'edit')
  assert.ok(museCliParams(p).includes('video_edit'))
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n - failed} passed, ${failed} failed`)
if (failed) process.exit(1)
