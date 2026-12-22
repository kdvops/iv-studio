// fal.ai and OpenRouter as providers (Matthew 2026-11-30: "bring any provider api key", "FAL for images and videos as
// one provider", "openrouter for AI LLMs", "3 hunt for seedance 2.5 draft mode"), and Settings → Providers as a list
// with + Add provider. A stand-in fal.ai answers (queue, storage, price list, results); OpenRouter's calls get a stand-in
// fetch. Nothing reaches fal.ai or OpenRouter and nothing is spent.  node test/fal-openrouter.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', String(err.stack || err.message).replace(/\s+/g, ' ').slice(0, 600))
  }
}

// ---- a real little PNG for the picture results ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-fal-'))
const png = path.join(tmp, 'pic.png')
spawnSync(ffmpegStatic.ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x320', '-frames:v', '1', png], { windowsHide: true })
const PNG = fs.readFileSync(png)

// ---- the stand-in fal.ai ----
const KEY = 'falkey123:secret789'
const fal = { asked: [], uploads: [], reqs: new Map(), next: 1 }
const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString()
    const json = (code, v) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(v)))
    const u = new URL(req.url, 'http://x')
    fal.asked.push({ method: req.method, path: u.pathname, auth: req.headers.authorization || null, body: body && req.headers['content-type']?.includes('json') ? JSON.parse(body) : null })
    if (u.pathname.startsWith('/put/')) return fal.uploads.push({ path: u.pathname, type: req.headers['content-type'], auth: req.headers.authorization || null }), res.end()
    if (u.pathname.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('fake mp4 bytes')
    if (u.pathname.startsWith('/img/')) return res.writeHead(200, { 'Content-Type': 'image/png' }), res.end(PNG)
    if (req.headers.authorization !== `Key ${KEY}`) return json(401, { detail: 'Unauthorized' })
    if (u.pathname === '/v1/models/pricing') return json(200, { prices: [{ endpoint_id: u.searchParams.get('endpoint_id'), unit_price: 0.0214, unit: '1k tokens', currency: 'USD' }] })
    if (u.pathname === '/storage/upload/initiate') {
      const id = fal.asked.length
      return json(200, { upload_url: `${base}/put/${id}`, file_url: `https://v3.fal.media/files/${id}` })
    }
    const m = u.pathname.match(/^\/req\/([^/]+)(\/status|\/cancel)?$/)
    if (m) {
      const r = fal.reqs.get(m[1])
      if (!r) return json(404, { detail: 'Not found' })
      if (m[2] === '/status') {
        r.asks++
        return json(200, { status: r.plan[Math.min(r.asks - 1, r.plan.length - 1)] })
      }
      if (m[2] === '/cancel') return r.asks === 0 ? ((r.cancelled = true), json(200, { status: 'OK' })) : json(202, { status: 'CANCELLATION_REQUESTED' })
      if (r.fail) return json(422, { detail: 'content checker refused it' })
      if (r.endpoint.includes('nano-banana')) return json(200, { images: Array.from({ length: r.input.num_images || 1 }, (_, i) => ({ url: `${base}/img/${m[1]}_${i}.png` })) })
      return json(200, { video: { url: `${base}/video/${m[1]}.mp4` }, draft_id: r.input.draft ? `draft-${m[1]}` : null, seed: 1 })
    }
    if (req.method === 'POST') {
      const id = `r${fal.next++}`
      fal.reqs.set(id, { asks: 0, plan: fal.plan || ['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'], endpoint: u.pathname, input: JSON.parse(body || '{}'), fail: !!fal.failNext })
      fal.failNext = false
      return json(200, { request_id: id, status_url: `${base}/req/${id}/status`, response_url: `${base}/req/${id}`, cancel_url: `${base}/req/${id}/cancel`, queue_position: 0 })
    }
    json(404, { detail: 'No route' })
  })
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const base = `http://127.0.0.1:${port}`
process.env.IV_STUDIO_FAL_QUEUE = base
process.env.IV_STUDIO_FAL_REST = base
process.env.IV_STUDIO_FAL_API = base

const { Fal, FAL_FAMILIES, falPicturePrice, falPictureRequests, normalizeFalKey, seedanceFalInput, seedanceFalPrice, seedanceFalFinalPrice, SEEDANCE_FAL } = await import('../src/service/fal.js')
const { checkOpenrouterKey, modelsOf, openrouterLlm, OPENROUTER_API, priceWords } = await import('../src/service/openrouter.js')
const { planSeedance, SEEDANCE } = await import('../src/service/seedance.js')
const { Studio, onFal } = await import('../src/service/studio.js')
const { Images, falFamiliesStatus } = await import('../src/service/images.js')
const { laneOf, okFor, confirmTotals, confirmPlan, LANES } = await import('../src/service/queuemath.js')
const { writerOf, writerFor, PROMPT_WRITERS } = await import('../src/service/paths.js')
const { MODELS, PROVIDERS, PROVIDER_ORDER, readyRoutes, pickRoute } = await import('../src/renderer/src/providers.js')
const { ROUTES, MONEY, estimate } = await import('../src/service/filmmodels.js')

// ---------- Providers: the list ----------
await ok('Providers lists fal.ai and OpenRouter beside the Comfy account and Higgsfield, each set up by its own key', () => {
  assert.deepEqual(PROVIDER_ORDER, ['comfy', 'hf-plan', 'hf-key', 'fal', 'openrouter'])
  for (const id of PROVIDER_ORDER) assert.ok(PROVIDERS[id]?.name && PROVIDERS[id].mark, id)
  assert.equal(PROVIDERS.fal.ready({ falKey: true }), true)
  assert.equal(PROVIDERS.fal.ready({ falKey: false }), false)
  assert.equal(PROVIDERS.openrouter.ready({ orKey: true }), true)
  const providers = fs.readFileSync(new URL('../src/renderer/src/components/Providers.jsx', import.meta.url), 'utf8')
  assert.match(providers, /\+<\/span> Add provider/)
  assert.match(providers, /'New key'|>\s*New key\s*</)
  assert.match(providers, /'Sign in again'/)
  assert.match(providers, /iv:add-provider/)
})

await ok('Seedance 2.5 runs on fal.ai too; MAGI-2 doesn’t (fal has no MAGI-2)', () => {
  const sd = MODELS.find((m) => m.id === 'seedance')
  assert.ok(sd.routes.some((r) => r.payer === 'fal' && r.provider === 'fal'))
  assert.ok(!MODELS.find((m) => m.id === 'magi2').routes.some((r) => r.provider === 'fal'))
  assert.deepEqual(readyRoutes('seedance', { falKey: true }).map((r) => r.payer), ['fal'])
  assert.equal(pickRoute('seedance', { falKey: true, account: { hasKey: true } }, 'fal').payer, 'fal')
  assert.deepEqual(ROUTES.seedance, ['plan', 'comfy', 'fal'])
  assert.equal(MONEY.fal, 'falUsd')
  assert.ok(Math.abs(estimate('seedance', 'fal', 5).usd - 1.1025) < 0.001)
})

// ---------- fal.ai: the client ----------
await ok('a fal.ai key is checked without spending (its price list), and a refused key says so', async () => {
  assert.equal(normalizeFalKey('  a:b  '), 'a:b')
  assert.throws(() => normalizeFalKey(''), /Paste your fal.ai key/)
  const r = await new Fal(KEY).check()
  assert.equal(r.ok, true)
  assert.equal(r.prices[0].endpoint_id, SEEDANCE_FAL.text)
  await assert.rejects(new Fal('wrong:key').check(), (e) => e.code === 'bad_key')
  assert.ok(!fal.asked.some((a) => a.method === 'POST' && a.path.startsWith('/bytedance')), 'nothing was started')
})

await ok('a reference goes up to fal storage without the key on the PUT', async () => {
  const pic = path.join(tmp, 'face.png')
  fs.copyFileSync(png, pic)
  const url = await new Fal(KEY).upload(pic)
  assert.match(url, /^https:\/\/v3\.fal\.media\/files\//)
  const last = fal.uploads.at(-1)
  assert.equal(last.type, 'image/png')
  assert.equal(last.auth, null)
})

// ---------- Seedance 2.5 on fal: the requests ----------
const plan = (o) => planSeedance({ payer: 'fal', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 3, seed: 7, ...o })
await ok('a Draft hunt on fal: three 480p drafts, each one a request with draft on, and the price fal publishes', () => {
  const p = plan({ tier: 'draft' })
  assert.equal(p.resolved.previews, 3)
  const { endpoint, input } = seedanceFalInput(p, 1)
  assert.equal(endpoint, SEEDANCE_FAL.text)
  assert.equal(input.draft, true)
  assert.equal(input.resolution, '480p')
  assert.equal(input.duration, '5')
  assert.equal(input.aspect_ratio, '16:9')
  assert.equal(seedanceFalPrice(p).usd, 3.31)
  assert.equal(seedanceFalFinalPrice(5), 5.82)
})
await ok('fal’s Seedance: first / last frame, references (named @Image1), Continue, 1080p and Flash each go to the right endpoint', () => {
  const pic = path.join(tmp, 'a.png')
  const vid = path.join(tmp, 'v.mp4')
  fs.writeFileSync(pic, 'x')
  fs.writeFileSync(vid, 'x')
  const fr = seedanceFalInput(plan({ tier: '720p', mode: 'frames', media: [{ kind: 'picture', file: pic }, { kind: 'picture', file: pic + '2' }] }), 1, { pictures: ['u1', 'u2'], videos: [], audios: [] })
  assert.equal(fr.endpoint, SEEDANCE_FAL.frames)
  assert.deepEqual([fr.input.image_url, fr.input.end_image_url], ['u1', 'u2'])
  const rf = seedanceFalInput(plan({ tier: '1080p', mode: 'reference', prompt: '@image1 walks in.', media: [{ kind: 'picture', file: pic }] }), 2, { pictures: ['u1'], videos: [], audios: [] })
  assert.equal(rf.endpoint, SEEDANCE_FAL.reference)
  assert.equal(rf.input.task, 'reference')
  assert.match(rf.input.prompt, /@Image1 walks in\./)
  assert.deepEqual(rf.input.image_urls, ['u1'])
  assert.equal(rf.input.seed, 1007)
  assert.equal(rf.input.draft, undefined, 'a 1080p take is final as it is')
  const ct = seedanceFalInput(plan({ tier: '720p', mode: 'continue', media: [{ kind: 'video', file: vid }] }), 1, { pictures: [], videos: ['v1'], audios: [] })
  assert.equal(ct.input.task, 'extension')
  assert.deepEqual(ct.input.video_urls, ['v1'])
  const fl = seedanceFalInput(plan({ tier: 'flash720' }), 1)
  assert.equal(fl.endpoint, SEEDANCE_FAL.flashText)
  assert.equal(fl.input.resolution, '720p')
  const withClip = seedanceFalPrice(plan({ tier: '720p', mode: 'continue', media: [{ kind: 'video', file: vid }], previews: 1 }), 10)
  assert.equal(withClip.about, true, 'a reference clip makes it "about"')
})

// ---------- Seedance 2.6 on fal (2026-12-18) ----------
await ok('Seedance 2.6 on fal: its own endpoints, 720p / 1080p / 4K, no draft, and the token price fal publishes', async () => {
  const { SEEDANCE26_FAL } = await import('../src/service/fal.js')
  const pic = path.join(tmp, 'a26.png')
  const vid = path.join(tmp, 'v26.mp4')
  fs.writeFileSync(pic, 'x')
  fs.writeFileSync(vid, 'x')
  const t = seedanceFalInput(plan({ tier: 's26_720' }), 1)
  assert.equal(t.endpoint, SEEDANCE26_FAL.text)
  assert.equal(t.input.resolution, '720p')
  assert.equal(t.input.draft, undefined)
  assert.equal(seedanceFalInput(plan({ tier: 's26_4k' }), 1).input.resolution, '4k')
  const fr = seedanceFalInput(plan({ tier: 's26_1080', mode: 'frames', media: [{ kind: 'picture', file: pic }] }), 1, { pictures: ['u1'], videos: [], audios: [] })
  assert.equal(fr.endpoint, SEEDANCE26_FAL.frames)
  assert.equal(fr.input.resolution, '1080p')
  const rf = seedanceFalInput(plan({ tier: 's26_720', mode: 'reference', prompt: '@image1 waves.', media: [{ kind: 'picture', file: pic }] }), 1, { pictures: ['u1'], videos: [], audios: [] })
  assert.equal(rf.endpoint, SEEDANCE26_FAL.reference)
  assert.match(rf.input.prompt, /@Image1 waves\./)
  const ct = seedanceFalInput(plan({ tier: 's26_720', mode: 'continue', media: [{ kind: 'video', file: vid }] }), 1, { pictures: [], videos: ['v1'], audios: [] })
  assert.equal(ct.endpoint, SEEDANCE26_FAL.reference)
  assert.equal(ct.input.task, 'extension')
  // (1280 x 720 x 5 s x 24 / 1024) tokens x $0.0226 per 1,000 = $2.44 a take, 3 takes $7.32
  assert.equal(seedanceFalPrice(plan({ tier: 's26_720' })).perTake, 2.44)
  assert.equal(seedanceFalPrice(plan({ tier: 's26_720' })).usd, 7.32)
  assert.equal(seedanceFalPrice(plan({ tier: 's26_1080', previews: 1 })).usd, 6.03)
  assert.equal(seedanceFalPrice(plan({ tier: 's26_4k', previews: 1 })).usd, 9.72)
})
await ok('Seedance 2.6 on the Higgsfield plan: job type seedance_2_6, 720p / 1080p / 4K; until Higgsfield’s CLI has it, a plain message', async () => {
  const { seedanceHfModel, seedanceCliParams, hfNotYet } = await import('../src/service/seedance.js')
  const p = planSeedance({ payer: 'plan', tier: 's26_4k', prompt: 'x', seconds: 5, previews: 1 })
  assert.deepEqual(p.errors || [], [])
  assert.equal(seedanceHfModel(p), 'seedance_2_6')
  assert.equal(seedanceHfModel(planSeedance({ payer: 'plan', tier: '720p', prompt: 'x', seconds: 5, previews: 1 })), 'seedance_2_5')
  const a = seedanceCliParams(p)
  assert.equal(a[a.indexOf('--resolution') + 1], '4k')
  assert.match(hfNotYet(new Error('No model with job_type "seedance_2_6".'), 's26_720').message, /isn’t on Higgsfield’s CLI yet.*fal\.ai key/)
  const other = new Error('Out of credits')
  assert.equal(hfNotYet(other, 's26_720'), other)
  assert.equal(p.resolved.model, 'Seedance 2.6')
})

// ---------- Seedance 2.5 on fal: in Studio, end to end ----------
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-fal-studio-'))
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: 'http://127.0.0.1:9' })
const face = path.join(dataDir, 'face.png')
fs.copyFileSync(png, face)

await ok('without a fal key, Seedance on fal says where to add one (and the queue holds it: no_key)', async () => {
  await assert.rejects(studio.generatePreviews({ engine: SEEDANCE, payer: 'fal', tier: 'draft', prompt: 'x', seconds: 5, spend: { approvedUsd: 9 } }), (e) => e.code === 'no_key' && /Settings → Providers/.test(e.message))
})
studio.falKey = () => KEY

await ok('priceRender quotes Seedance on fal from fal’s own price, without ComfyUI', async () => {
  const q = await studio.priceRender({ engine: SEEDANCE, payer: 'fal', tier: 'draft', prompt: '', seconds: 5, previews: 3 })
  assert.equal(q.provider, 'fal')
  assert.equal(q.max, 3.31)
  assert.match(q.label, /\$3\.31 on your fal\.ai key/)
})

await ok('a run that hasn’t been agreed (or costs more) never reaches fal', async () => {
  const before = fal.asked.length
  await assert.rejects(studio.generatePreviews({ engine: SEEDANCE, payer: 'fal', tier: 'draft', prompt: 'A storm', seconds: 5, previews: 3 }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.generatePreviews({ engine: SEEDANCE, payer: 'fal', tier: 'draft', prompt: 'A storm', seconds: 5, previews: 3, spend: { approvedUsd: 3 } }), (e) => e.code === 'spend_not_approved')
  assert.equal(fal.asked.length, before)
})

let huntId
await ok('three Draft takes start on fal; the picture goes up once; the job file never holds the key', async () => {
  const before = fal.asked.length
  const job = await studio.generatePreviews({ engine: SEEDANCE, payer: 'fal', tier: 'draft', mode: 'reference', prompt: '@image1 is the lighthouse keeper. A storm rolls in.', seconds: 5, previews: 3, seed: 11, aspect: '16:9', media: [{ kind: 'picture', file: face }], spend: { approvedUsd: 3.31 } })
  huntId = job.id
  assert.ok(onFal(job))
  const asked = fal.asked.slice(before)
  const submits = asked.filter((a) => a.method === 'POST' && a.path === `/${SEEDANCE_FAL.reference}`)
  assert.equal(submits.length, 3)
  assert.equal(asked.filter((a) => a.path === '/storage/upload/initiate').length, 1)
  for (const s of submits) assert.equal(s.body.draft, true)
  assert.deepEqual(submits.map((s) => s.body.seed), [11, 1011, 2011])
  const saved = fs.readFileSync(path.join(dataDir, 'jobs', `${job.id}.json`), 'utf8')
  assert.ok(!saved.includes('secret789'))
  assert.equal(JSON.parse(saved).plan.cost.usd, 3.31)
})

await ok('the takes come back with their draft ids, as previews to pick from', async () => {
  let job
  for (let i = 0; i < 4; i++) job = await studio.refreshJob(huntId)
  assert.equal(job.status, 'success')
  const previews = job.outputs.filter((o) => o.kind === 'preview')
  assert.equal(previews.length, 3)
  assert.ok(previews.every((p) => /^draft-r\d+$/.test(p.draftTaskId)))
  assert.ok(previews.every((p) => fs.existsSync(p.path)))
})

await ok('finishing a picked draft: priced at fal’s 1080p rate, asks first, then draft/complete with its draft id', async () => {
  const price = await studio.priceFinish({ jobId: huntId, way: 'seedance' })
  assert.equal(price.provider, 'fal')
  assert.equal(price.max, 5.82)
  await assert.rejects(studio.finishCandidate({ jobId: huntId, candidate: 2, way: 'seedance' }), (e) => e.code === 'spend_not_approved')
  const job = await studio.finishCandidate({ jobId: huntId, candidate: 2, way: 'seedance', spend: { approvedUsd: 5.82 } })
  const sent = fal.asked.filter((a) => a.method === 'POST' && a.path === `/${SEEDANCE_FAL.final}`).at(-1)
  assert.match(sent.body.draft_id, /^draft-r\d+$/)
  assert.equal(sent.body.resolution, '1080p')
  let fin = job
  for (let i = 0; i < 4; i++) fin = await studio.refreshJob(job.id)
  assert.equal(fin.status, 'success')
  assert.equal(fin.outputs[0].kind, 'final')
  assert.ok(fs.existsSync(fin.outputs[0].path))
})

await ok('cancel: a take still waiting comes off fal’s queue', async () => {
  fal.plan = ['IN_QUEUE']
  const job = await studio.generatePreviews({ engine: SEEDANCE, payer: 'fal', tier: '720p', prompt: 'A storm', seconds: 4, previews: 1, spend: { approvedUsd: 1.9 } })
  fal.plan = null
  const r = await studio.cancelJob(job.id)
  assert.match(r.result, /removed from queue/)
  assert.equal(r.job.status, 'cancelled')
})

// ---------- pictures on fal ----------
await ok('fal’s picture models are listed in Create → Image, ready only with a key, with their price', () => {
  const off = falFamiliesStatus(false)
  assert.ok(off.length >= 4)
  assert.ok(off.every((f) => !f.ready && f.engine === 'fal' && /fal\.ai key/.test(f.missing[0])))
  const on = falFamiliesStatus(true)
  assert.ok(on.every((f) => f.ready))
  assert.ok(on.find((f) => f.id === 'fal-nano-banana').edit)
  assert.ok(!on.find((f) => f.id === 'fal-ideogram').edit)
  const nb = FAL_FAMILIES.find((f) => f.id === 'fal-nano-banana')
  // fal bills Nano Banana 2.1 by tokens: about $0.05 a 1K picture (fal's page, 2026-12-08)
  assert.deepEqual(falPicturePrice(nb, { count: 3 }), { usd: 0.15, perPicture: 0.05, about: true })
  const sd = FAL_FAMILIES.find((f) => f.id === 'fal-seedream')
  // an edit is made at fal's default 2K ($0.0525), plus each reference
  assert.equal(falPicturePrice(sd, { count: 1, refs: 2, mode: 'edit' }).usd, 0.08)
  assert.equal(falPicturePrice(sd, { count: 1 }).usd, 0.04)
  assert.equal(falPictureRequests(nb, { prompt: 'x', count: 3 }).length, 1, 'one request makes all three')
  assert.equal(falPictureRequests(FAL_FAMILIES.find((f) => f.id === 'fal-flux3'), { prompt: 'x', count: 3, seed: 5 }).length, 3)
})

await ok('a fal picture set: refused until agreed, then made, saved as PNGs at the shape asked for', async () => {
  const images = new Images({ studio, dataDir })
  await assert.rejects(images.create({ model: 'fal-nano-banana', prompt: 'A red kite', count: 2 }), (e) => e.code === 'spend_not_approved')
  const rec = await images.create({ model: 'fal-nano-banana', prompt: 'A red kite over the sea', count: 2, aspect: '16:9', spend: { approvedUsd: 0.1 } })
  assert.equal(rec.engine, 'fal')
  let cur = rec
  for (let i = 0; i < 40 && cur.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 500))
    cur = images.all().find((x) => x.id === rec.id)
  }
  assert.equal(cur.status, 'success', cur.error || '')
  assert.equal(cur.files.length, 2)
  assert.ok(cur.files.every((f) => f.endsWith('.png') && fs.existsSync(f)))
  assert.ok(Math.abs(cur.width / cur.height - 16 / 9) < 0.05, `cropped to 16:9 (${cur.width} x ${cur.height})`)
  const sent = fal.asked.filter((a) => a.method === 'POST' && a.path === '/google/nano-banana-2.1').at(-1)
  assert.equal(sent.body.num_images, 2)
  assert.equal(sent.body.aspect_ratio, '16:9')
})

// ---------- the queue's fal lane ----------
await ok('the queue puts Seedance on fal in its own lane, agreed and totalled in dollars apart from the others', () => {
  assert.ok(LANES.fal)
  assert.equal(laneOf({ engine: 'seedance', payer: 'fal' }), 'fal')
  const item = { id: 'a', lane: 'fal', paid: true, status: 'needs_ok', takes: 3, label: 'Shot', input: { engine: 'seedance' }, price: { max: 3.31 } }
  assert.deepEqual(okFor(item), { approvedUsd: 3.31, provider: 'fal' })
  const t = confirmTotals([item, { ...item, id: 'b', lane: 'comfyui', price: { max: 1 } }])
  assert.equal(t.falUsd, 3.31)
  assert.equal(t.comfyUsd, 1)
  const c = confirmPlan([item])
  assert.match(c.confirm, /\$3\.31/)
  assert.ok(c.details.some(([k]) => k === 'fal.ai key'))
})

// ---------- OpenRouter ----------
await ok('OpenRouter is a prompt writer that writes through the OpenAI-compatible code, with its own address and key', () => {
  assert.ok(PROMPT_WRITERS.includes('openrouter'))
  assert.deepEqual(writerOf({ promptEngine: 'openrouter', openrouterModel: 'google/gemini-3-pro' }), { engine: 'local', provider: 'openai', model: 'google/gemini-3-pro' })
  assert.equal(writerFor({ promptEngine: 'local' }, { writer: 'openrouter' }).provider, 'openai')
  const cfg = openrouterLlm({ openrouterModel: 'google/gemini-3-pro', openrouterVision: true }, ' sk-or-1 ')
  assert.equal(cfg.url, OPENROUTER_API)
  assert.equal(cfg.key, 'sk-or-1')
  assert.equal(cfg.vision, true)
  assert.equal(cfg.headers['X-Title'], 'IV Studio')
})

await ok('OpenRouter’s key is checked without spending (GET /key); a refused key says so', async () => {
  const calls = []
  const fetchFn = async (url, opts) => (calls.push({ url, auth: opts.headers.authorization }), opts.headers.authorization === 'Bearer good' ? new Response(JSON.stringify({ data: { label: 'IV', limit: 10, limit_remaining: 7.5, usage: 2.5 } })) : new Response('{"error":{"message":"No auth credentials found"}}', { status: 401 }))
  const info = await checkOpenrouterKey('good', { fetchFn })
  assert.deepEqual(info, { label: 'IV', limit: 10, remaining: 7.5, usage: 2.5, free: false })
  assert.equal(calls[0].url, `${OPENROUTER_API}/key`)
  await assert.rejects(checkOpenrouterKey('bad', { fetchFn }), (e) => e.code === 'bad_key' && /refused/.test(e.message))
})

await ok('OpenRouter’s models: writing models only, which see pictures, and their price per million tokens', () => {
  const list = modelsOf([
    { id: 'google/gemini-3-pro', name: 'Google: Gemini 3 Pro', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, pricing: { prompt: '0.000002', completion: '0.000012' } },
    { id: 'meta/llama-5', name: 'Meta: Llama 5', architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' } },
    { id: 'black-forest-labs/flux', name: 'FLUX', architecture: { input_modalities: ['text'], output_modalities: ['image'] } }
  ])
  assert.deepEqual(list.map((m) => m.id), ['google/gemini-3-pro', 'meta/llama-5'])
  assert.equal(list[0].vision, true)
  assert.equal(list[0].inPrice, 2)
  assert.equal(list[0].outPrice, 12)
  assert.equal(priceWords(list[1]), 'Free')
})

await ok('the Prompt writer card offers OpenRouter with Gemini first among its quick picks (GitHub #54)', () => {
  const s = fs.readFileSync(new URL('../src/renderer/src/components/Settings.jsx', import.meta.url), 'utf8')
  // the writer list itself lives in writers.js, shared with the Incognito intro
  const w = fs.readFileSync(new URL('../src/renderer/src/writers.js', import.meta.url), 'utf8')
  assert.match(w, /\['openrouter', 'OpenRouter', 'Gemini, Claude, GPT and more · your key'/)
  assert.match(s, /\['google\/gemini', 'anthropic\/claude', 'openai\/gpt', 'qwen\/qwen'\]/)
  const main = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
  assert.match(main, /if \(s\.promptEngine === 'openrouter'\) return openrouterLlm\(s, unseal\(s\.openrouterKey\)\)/)
  assert.match(main, /hasOpenrouterKey: !!openrouterKey, hasFalKey: !!falKey/)
})

// ---------- GitHub #66: Copy on Ivy's replies ----------
await ok('each of the agent’s replies has a Copy button that copies it whole, Markdown and all (GitHub #66)', () => {
  const chat = fs.readFileSync(new URL('../src/renderer/src/components/ChatPanel.jsx', import.meta.url), 'utf8')
  assert.match(chat, /<CopyReply text=\{e\.text\} \/>/)
  assert.match(chat, /navigator\.clipboard\?\.writeText\(text\)/)
  assert.match(chat, /aria-label="Copy this reply"/)
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
fs.rmSync(dataDir, { recursive: true, force: true })
console.log(`\npassed ${n - failed}, failed ${failed}`)
process.exit(failed ? 1 : 0)
