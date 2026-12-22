// Kling 4.5 Preview as a Create model (src/service/kling.js, Studio's kling45 engine) on the person's own Higgsfield
// plan or fal.ai key: 480p drafts to hunt with, the picked draft finished at 1080p by its draft id. Stand-ins answer
// for Higgsfield's CLI (test/fixtures/hf-standin.mjs) and fal.ai (a local server). Nothing reaches Higgsfield or
// fal.ai and nothing is spent.  node test/kling.mjs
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-kling-'))
const file = (name, bytes = 'x') => (fs.writeFileSync(path.join(tmp, name), bytes), path.join(tmp, name))
const face = file('tess-face.png')
const body = file('tess-body.png')
const place = file('place.png')
const first = file('first.png')
const last = file('last.png')
const clip = file('clip.mp4')
const voice = file('voice.wav')
const tess = { id: 'tess', name: 'Tess Hart', about: 'a woman in her thirties', look: 'shoulder-length auburn hair, freckles', pictures: [{ file: body, role: 'full body' }, { file: face, role: 'face' }] }

// ---------- the stand-ins: Higgsfield's CDN and fal.ai ----------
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
    fal.asked.push({ method: req.method, path: u.pathname, auth: req.headers.authorization || null })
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
      if (m[2] === '/cancel') return json(202, { status: 'CANCELLATION_REQUESTED' })
      // like fal's Kling 4.5 pages: a 480p take comes back with its draft_id (kept 14 days)
      return json(200, { video: { url: `${base}/falvideo/${m[1]}.mp4` }, ...(r.input.resolution === '480p' ? { draft_id: `draft-${m[1]}`, draft_expires_at: '2026-12-31T00:00:00Z' } : {}) })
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

const { KLING, KLING_FAL, planKling, klingPrompt, klingCliParams, klingFinalCliParams, klingFalInput, klingQuote, klingCost } = await import('../src/service/kling.js')
const { seedancePictures } = await import('../src/service/bible.js')
const { HiggsfieldPlan } = await import('../src/service/higgsfieldcli.js')
const { Studio, renderFacts, onHiggsfield, onFal } = await import('../src/service/studio.js')
const { MODELS, readyRoutes, hasRoute } = await import('../src/renderer/src/providers.js')
const { laneOf, isOnline, MODEL_NAMES } = await import('../src/service/queuemath.js')
const { seedanceSystem } = await import('../src/service/seedwriter.js')
const { lintSeedance } = await import('../src/service/seedlint.js')
const own = seedancePictures(tess)
const flagValues = (args, flag) => args.flatMap((x, i) => (x === flag ? [args[i + 1]] : []))

// ---------- the plan ----------
await ok('a Kling shot is a 480p draft on the Higgsfield plan unless asked otherwise, 3 to 45 seconds', () => {
  const p = planKling({ prompt: 'A storm rolls in over the harbour.' })
  assert.equal(p.engine, KLING)
  assert.equal(p.request.payer, 'plan')
  assert.equal(p.request.tier, 'draft')
  assert.ok(p.resolved.draft)
  assert.deepEqual([p.resolved.width, p.resolved.height], [854, 480])
  assert.deepEqual([planKling({ prompt: 'x', tier: '1080p', aspect: '9:16' }).resolved.width, planKling({ prompt: 'x', tier: '1080p', aspect: '9:16' }).resolved.height], [1080, 1920])
  assert.equal(planKling({ prompt: 'x', seconds: 3 }).resolved.seconds, 3)
  assert.equal(planKling({ prompt: 'x', seconds: 45 }).resolved.seconds, 45)
  assert.throws(() => planKling({ prompt: 'x', seconds: 2 }), /3 to 45 seconds/)
  assert.throws(() => planKling({ prompt: 'x', seconds: 46 }), /3 to 45 seconds/)
  assert.throws(() => planKling({ prompt: 'x', tier: '720p' }), /480p drafts or 1080p/)
  assert.throws(() => planKling({ prompt: 'x', aspect: '2:1' }), /Kling 4.5 makes/)
  assert.throws(() => planKling({ prompt: 'x', promptMode: 'loose' }), /director or precision/)
  assert.throws(() => planKling({ prompt: ' ' }), /prompt is required/)
  assert.equal(planKling({ prompt: 'x', previews: 9 }).resolved.previews, 3, 'three takes at most')
})

await ok('no Continue, no clips or sounds, no Higgsfield API key or Comfy route; a voice line is left out with a note', () => {
  assert.throws(() => planKling({ prompt: 'x', mode: 'continue', media: [{ kind: 'video', file: clip }] }), /can’t carry a clip on/)
  assert.throws(() => planKling({ prompt: 'x', mode: 'reference', media: [{ kind: 'video', file: clip }] }), /pictures only/)
  assert.throws(() => planKling({ prompt: 'x', payer: 'key' }), /Higgsfield’s API doesn’t offer Kling 4.5/)
  assert.throws(() => planKling({ prompt: 'x', payer: 'comfy' }), /isn’t on Comfy credits/)
  assert.ok(planKling({ prompt: 'x', voiceLine: voice }).notes.some((s) => /voice line is left out/.test(s)))
})

await ok('references are named <<<image_N>>> on Higgsfield, counted from 1; up to six; a character comes along as pictures', () => {
  assert.equal(klingPrompt('@image1 is Tess, @image2 the place, @Image_3 the coat.', 'plan'), '<<<image_1>>> is Tess, <<<image_2>>> the place, <<<image_3>>> the coat.')
  assert.equal(klingPrompt('@image1 opens, @image2 ends.', 'fal'), '@image_1 opens, @image_2 ends.')
  const p = planKling({ mode: 'reference', prompt: '@image1 is the place. {char} walks in.', character: 'tess', media: [{ kind: 'picture', file: place }] }, [tess], { pictures: own })
  assert.equal(p.route, 'reference')
  assert.equal(p.refs.pictures[0], place, 'the person’s own pictures first')
  assert.equal(p.refs.pictures.length, 1 + own.length)
  const args = klingCliParams(p)
  assert.deepEqual(flagValues(args, '--image-references'), p.refs.pictures)
  const prompt = args[args.indexOf('--prompt') + 1]
  assert.match(prompt, /<<<image_1>>> is the place\. Tess walks in\./)
  assert.match(prompt, /<<<image_2>>>/, 'the character’s picture is named too')
  assert.ok(!/@image\d/i.test(prompt), 'no @image tags reach Higgsfield')
  const seven = Array.from({ length: 7 }, (_, i) => ({ kind: 'picture', file: file(`p${i}.png`) }))
  assert.throws(() => planKling({ mode: 'reference', prompt: 'x', media: seven }), /at most 6 reference pictures/)
})

await ok('references and frames never go together: frames take one or two pictures and nothing else', () => {
  const f = planKling({ mode: 'frames', prompt: '@image1 opens, @image2 ends.', character: 'tess', media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }] }, [tess], { pictures: own })
  assert.equal(f.route, 'frames')
  assert.deepEqual(f.refs.pictures, [first, last], 'the character’s pictures stay out of a frames take')
  assert.ok(f.notes.some((s) => /only named/.test(s)))
  const args = klingCliParams(f)
  assert.equal(args[args.indexOf('--start-image') + 1], first)
  assert.equal(args[args.indexOf('--end-image') + 1], last)
  assert.equal(args[args.indexOf('--aspect-ratio') + 1], 'auto')
  assert.ok(!args.includes('--image-references'), 'start/end frames and image_references are never sent together')
  assert.throws(() => planKling({ mode: 'frames', prompt: 'x', media: [first, last, place].map((p) => ({ kind: 'picture', file: p })) }), /1 picture .* or 2/)
  assert.throws(() => planKling({ mode: 'frames', prompt: 'x' }), /1 picture .* or 2/)
  // a reference take never carries a frame flag
  const r = klingCliParams(planKling({ mode: 'reference', prompt: '@image1', media: [{ kind: 'picture', file: place }] }))
  assert.ok(!r.includes('--start-image') && !r.includes('--end-image'))
})

await ok('a hunt take goes out as a draft: 480p, draft true, one take a job (batch_size is 1 only), prompt mode only when picked', () => {
  const d = klingCliParams(planKling({ prompt: 'x', seconds: 6 }))
  assert.equal(d[d.indexOf('--resolution') + 1], '480p')
  assert.equal(d[d.indexOf('--draft') + 1], 'true')
  assert.equal(d[d.indexOf('--duration') + 1], '6')
  assert.ok(!d.includes('--batch-size') && !d.includes('--prompt-mode'))
  const f = klingCliParams(planKling({ prompt: 'x', tier: '1080p', promptMode: 'precision' }))
  assert.equal(f[f.indexOf('--resolution') + 1], '1080p')
  assert.equal(f[f.indexOf('--draft') + 1], 'false')
  assert.equal(f[f.indexOf('--prompt-mode') + 1], 'precision')
})

await ok('finishing a draft sends only its draft_job_id at 1080p (Higgsfield refuses a duration or a draft flag there)', () => {
  assert.deepEqual(klingFinalCliParams('job-0001'), ['--draft-job-id', 'job-0001', '--resolution', '1080p'])
  assert.deepEqual(klingFinalCliParams('job-0001', { upscale: true }).slice(-2), ['--draft-upscale-model', 'kling_4_5_preview'])
  assert.throws(() => klingFinalCliParams(null), /no draft id/)
})

await ok('prices: 1 credit a second for a draft and 2.5 at 1080p on the plan; fal $0.049 and $0.197 a second', () => {
  assert.deepEqual([klingCost('draft', 5, 2).credits, klingCost('1080p', 10).credits], [10, 25])
  assert.deepEqual([klingCost('draft', 5, 2).usd, klingCost('1080p', 10).usd], [0.49, 1.97])
  const q = klingQuote(planKling({ prompt: 'x', seconds: 5, previews: 2 }), { perTakeCredits: 5 })
  assert.equal(q.credits, 10)
  assert.match(q.label, /^10 credits on your Higgsfield plan/)
  assert.match(klingQuote(planKling({ prompt: 'x', payer: 'fal', seconds: 5, previews: 2 })).label, /^\$0\.49 on your fal\.ai key/)
})

await ok('fal.ai: words or frames (text-to-video, image-to-video), drafts at 480p; no references, no prompt mode', () => {
  const t = klingFalInput(planKling({ payer: 'fal', prompt: 'x', seconds: 5, aspect: '9:16' }))
  assert.equal(t.endpoint, KLING_FAL.text)
  assert.deepEqual(t.input, { prompt: 'x', duration: 5, resolution: '480p', aspect_ratio: '9:16' })
  const f = klingFalInput(planKling({ payer: 'fal', mode: 'frames', prompt: '@image1 opens, @image2 ends.', media: [{ kind: 'picture', file: first }, { kind: 'picture', file: last }] }), { pictures: ['u1', 'u2'] })
  assert.equal(f.endpoint, KLING_FAL.frames)
  assert.deepEqual([f.input.start_image_url, f.input.end_image_url, f.input.prompt], ['u1', 'u2', '@image_1 opens, @image_2 ends.'])
  assert.throws(() => planKling({ payer: 'fal', mode: 'reference', prompt: 'x', media: [{ kind: 'picture', file: place }] }), /References run on your Higgsfield plan/)
  const pm = planKling({ payer: 'fal', prompt: 'x', promptMode: 'director' })
  assert.equal(pm.request.promptMode, null)
  assert.ok(pm.notes.some((s) => /Higgsfield setting/.test(s)))
})

// ---------- providers, the queue and the writer ----------
await ok('shown only where set up (the Higgsfield plan or a fal.ai key); never in the Comfy.org limit', () => {
  const m = MODELS.find((x) => x.id === KLING)
  assert.deepEqual(m.routes.map((r) => r.provider), ['hf-plan', 'fal'])
  const none = { account: { hasKey: false }, hfPlan: { signedIn: false }, hfKey: false, falKey: false }
  assert.deepEqual(readyRoutes(KLING, none), [])
  assert.equal(hasRoute(KLING, none), false)
  assert.equal(hasRoute(KLING, { ...none, account: { hasKey: true }, hfKey: true }), false, 'a Comfy account or a Higgsfield API key isn’t enough')
  assert.deepEqual(readyRoutes(KLING, { ...none, hfPlan: { signedIn: true } }).map((r) => r.payer), ['plan'])
  assert.deepEqual(readyRoutes(KLING, { ...none, falKey: true }).map((r) => r.payer), ['fal'])
  assert.ok(isOnline({ engine: KLING }))
  assert.equal(laneOf({ engine: KLING, payer: 'plan' }), 'hf-plan')
  assert.equal(laneOf({ engine: KLING, payer: 'fal' }), 'fal')
  assert.notEqual(laneOf({ engine: KLING }), 'comfyui')
  assert.equal(MODEL_NAMES[KLING], 'Kling 4.5')
})

await ok('the Kling writer: director by default, precision when picked, @image1 references, frames unnamed', () => {
  const dir = seedanceSystem({ mode: 'reference', seconds: 5, target: 'kling45', labels: [{ kind: 'picture', tag: '@image1', label: 'place' }] })
  assert.match(dir, /Kling 4\.5 in director mode/)
  assert.match(dir, /@image1/)
  const pre = seedanceSystem({ mode: 'text', seconds: 5, target: 'kling45', variant: 'precision' })
  assert.match(pre, /Kling 4\.5 in precision mode/)
  assert.match(pre, /0-3 seconds/)
  assert.ok(!/[–—]/.test(dir + pre), 'no long dashes')
  // the checker names Kling and wants frames unnamed, as for the other non-Seedance models
  const lint = lintSeedance('@image1 opens on the harbour.', { mode: 'frames', seconds: 5, refs: { pictures: [{}] }, model: KLING })
  assert.ok(lint.some((f) => f.code === 'frame-named' || /Kling 4\.5/.test(f.message)), JSON.stringify(lint.map((f) => f.code)))
})

// ---------- in Studio: the Higgsfield plan ----------
const dataDir = path.join(tmp, 'data')
fs.mkdirSync(dataDir)
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: base })
studio.comfy.filesFor = async () => ({})
studio.comfy.posix = async () => false
const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)
const jobFiles = () => fs.readdirSync(path.join(dataDir, 'jobs')).map((f) => fs.readFileSync(path.join(dataDir, 'jobs', f), 'utf8')).join('\n')

await ok('on the plan without the CLI: says where to sign in, nothing made; a key route says why not', async () => {
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 5 } }), (e) => e.code === 'no_cli' && /Settings → Providers/.test(e.message))
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'key', prompt: 'x', seconds: 5, spend: { approvedUsd: 9 } }), /Higgsfield’s API doesn’t offer Kling 4.5/)
  assert.equal(shots(), 0)
})
studio.higgsfieldCli = () => new HiggsfieldPlan(STANDIN)

await ok('priceRender on the plan is Higgsfield’s own price for drafts, asked of its CLI (free, without uploading pictures)', async () => {
  reset()
  const q = await studio.priceRender({ engine: KLING, payer: 'plan', tier: 'draft', mode: 'reference', prompt: '@image1', seconds: 5, previews: 2, media: [{ kind: 'picture', file: place }] })
  assert.equal(q.provider, 'higgsfield-plan')
  assert.equal(q.credits, 10)
  const calls = state().calls
  assert.deepEqual(calls.map((c) => c.slice(0, 3).join(' ')), ['generate cost kling_4_5_preview'])
  assert.ok(!calls[0].includes('--image-references'))
  assert.equal((await studio.priceRender({ engine: KLING, payer: 'plan', tier: '1080p', prompt: '', seconds: 10 })).credits, 25)
  const plan = await studio.planRender({ engine: KLING, payer: 'plan', prompt: 'x', seconds: 5 })
  assert.equal(plan.finish.way, 'kling')
  assert.deepEqual([plan.finish.width, plan.finish.height], [1920, 1080])
})

await ok('a plan hunt not agreed never starts; nor one Higgsfield now prices higher; dollars don’t pay the plan', async () => {
  reset()
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'plan', prompt: 'x', seconds: 5 }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedUsd: 99 } }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'plan', prompt: 'x', seconds: 5, previews: 2, spend: { approvedCredits: 5 } }), (e) => e.code === 'spend_not_approved' && /10 credits/.test(e.message))
  assert.ok(!(state().created || []).length, 'priced, never created')
  assert.equal(shots(), 0)
})

let planJob
await ok('on the plan: priced again, then one draft job per take with the right roles, kept in the shot', async () => {
  reset()
  planJob = await studio.generatePreviews({ engine: KLING, payer: 'plan', mode: 'reference', prompt: '@image1 is the place. A storm rolls in.', seconds: 5, previews: 2, promptMode: 'director', media: [{ kind: 'picture', file: place }], spend: { approvedCredits: 10 } })
  const calls = state().calls
  assert.deepEqual(calls.map((c) => c.slice(0, 3).join(' ')), ['generate cost kling_4_5_preview', 'generate create kling_4_5_preview', 'generate create kling_4_5_preview'])
  for (const c of calls.slice(1)) {
    assert.equal(c[c.indexOf('--draft') + 1], 'true')
    assert.equal(c[c.indexOf('--resolution') + 1], '480p')
    assert.equal(c[c.indexOf('--prompt-mode') + 1], 'director')
    assert.deepEqual(flagValues(c, '--image-references'), [place])
    assert.ok(!c.includes('--start-image'))
  }
  const prompts = state().prompts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p)))
  assert.equal(prompts.length, 3, 'priced once, two takes')
  assert.ok(prompts.every((p) => /<<<image_1>>> is the place/.test(p)), prompts.join(' | '))
  assert.deepEqual(planJob.plan.cost, { credits: 10, provider: 'higgsfield-plan' })
  assert.ok(onHiggsfield(planJob))
  assert.equal(planJob.plan.asked.promptMode, 'director')
  assert.equal(shots(), 1)
})

let finishJob
await ok('refresh downloads each draft into the kling folder and keeps its job id as the draft id', async () => {
  let j
  for (let i = 0; i < 3; i++) j = await studio.refreshJob(planJob.id)
  assert.equal(j.status, 'success')
  const takes = j.outputs.filter((o) => o.kind === 'preview')
  assert.equal(takes.length, 2)
  for (const o of takes) {
    assert.ok(o.path.includes(`${path.sep}kling${path.sep}`), o.path)
    assert.equal(fs.readFileSync(o.path, 'utf8'), 'hf mp4 bytes')
  }
  assert.deepEqual(takes.map((o) => o.draftTaskId), ['job-0001-aaaa-bbbb', 'job-0002-aaaa-bbbb'], 'the Higgsfield job id of each draft')
  const facts = renderFacts({ job: j, jobs: [j], request: j.plan.request })
  assert.equal(facts.model, KLING)
  assert.ok(facts.facts.some(([, v]) => /Kling 4\.5/.test(String(v))), 'the Library names the model')
})

await ok('finishing a picked draft: its own price from the CLI for that draft, refused until agreed, then draft_job_id at 1080p', async () => {
  const take = studio.getJob(planJob.id).outputs.find((o) => o.candidate === 2)
  const before = state().calls.length
  const p = await studio.priceFinish({ jobId: planJob.id, way: 'kling', candidate: 2 })
  assert.equal(p.provider, 'higgsfield-plan')
  assert.equal(p.credits, 12.5, '2.5 credits a second for the 5 s draft (stand-in)')
  const asked = state().calls.slice(before)
  assert.deepEqual(asked.map((c) => c.slice(0, 3).join(' ')), ['generate cost kling_4_5_preview'])
  assert.deepEqual(asked[0].slice(3).filter((x) => x !== 'kling_4_5_preview'), ['--draft-job-id', take.draftTaskId, '--resolution', '1080p'])
  await assert.rejects(studio.finishCandidate({ jobId: planJob.id, candidate: 2 }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.finishCandidate({ jobId: planJob.id, candidate: 2, way: 'kling', spend: { approvedCredits: 12 } }), (e) => e.code === 'spend_not_approved')
  assert.equal((state().created || []).length, 2, 'nothing more started')
  finishJob = await studio.finishCandidate({ jobId: planJob.id, candidate: 2, way: 'kling', spend: { approvedCredits: 12.5 } })
  const made = state().created.at(-1)
  assert.equal(made.model, 'kling_4_5_preview')
  assert.equal(made.args[made.args.indexOf('--draft-job-id') + 1], take.draftTaskId)
  assert.ok(!made.args.includes('--duration') && !made.args.includes('--draft') && !made.args.includes('--prompt'), 'only the draft id and 1080p')
  assert.equal(finishJob.kind, 'finish')
  assert.equal(finishJob.parent, planJob.id)
  assert.deepEqual(finishJob.plan.cost, { credits: 12.5, provider: 'higgsfield-plan' })
  assert.ok(onHiggsfield(finishJob))
})

await ok('the 1080p final lands in the shot beside its draft (both kept in the shot’s history)', async () => {
  let j
  for (let i = 0; i < 3; i++) j = await studio.refreshJob(finishJob.id)
  assert.equal(j.status, 'success')
  assert.equal(j.outputs.length, 1)
  assert.equal(j.outputs[0].kind, 'final')
  assert.ok(j.outputs[0].path.endsWith('_final.mp4') && j.outputs[0].path.includes(`${path.sep}kling${path.sep}`))
  assert.equal(studio.getJob(planJob.id).outputs.filter((o) => o.kind === 'preview').length, 2, 'the drafts stay')
  const facts = renderFacts({ job: j, jobs: [studio.getJob(planJob.id), j], request: j.plan.request })
  assert.ok(facts.facts.some(([k, v]) => k === 'Finish' && /1080p, from the draft/.test(v)), JSON.stringify(facts.facts))
})

await ok('keeping a draft as it is costs nothing and asks Higgsfield nothing', async () => {
  const before = state().calls.length
  const free = await studio.priceFinish({ jobId: planJob.id, way: 'take' })
  assert.equal(free.paid, false)
  const fin = await studio.finishCandidate({ jobId: planJob.id, candidate: 1, way: 'take' })
  assert.equal(fin.status, 'success')
  assert.equal(fin.outputs[0].kind, 'final')
  assert.equal(state().calls.length, before)
})

await ok('a 1080p take is final as it is: no draft id, its finish is the take itself', async () => {
  reset()
  const j0 = await studio.generatePreviews({ engine: KLING, payer: 'plan', tier: '1080p', prompt: 'x', seconds: 4, spend: { approvedCredits: 10 } })
  const c = state().created[0].args
  assert.equal(c[c.indexOf('--draft') + 1], 'false')
  let j
  for (let i = 0; i < 3; i++) j = await studio.refreshJob(j0.id)
  assert.equal(j.outputs[0].draftTaskId, undefined)
  const p = await studio.priceFinish({ jobId: j0.id, way: 'kling' })
  assert.equal(p.paid, false)
  const fin = await studio.finishCandidate({ jobId: j0.id, candidate: 1 })
  assert.equal(fin.status, 'success')
})

// ---------- in Studio: fal.ai ----------
await ok('on fal.ai without a key: says where to add one', async () => {
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'fal', prompt: 'x', seconds: 5, spend: { approvedUsd: 9 } }), (e) => e.code === 'no_key' && /Settings → Providers/.test(e.message))
})
studio.falKey = () => FAL_KEY

let falJob
await ok('on fal.ai: refused without the price agreed; with it each draft goes to text-to-video at 480p', async () => {
  await assert.rejects(studio.generatePreviews({ engine: KLING, payer: 'fal', prompt: 'x', seconds: 5, previews: 2, spend: { approvedUsd: 0.4 } }), (e) => e.code === 'spend_not_approved')
  assert.equal(fal.reqs.size, 0)
  const q = await studio.priceRender({ engine: KLING, payer: 'fal', prompt: '', seconds: 5, previews: 2 })
  assert.equal(q.max, 0.49)
  falJob = await studio.generatePreviews({ engine: KLING, payer: 'fal', prompt: 'A storm rolls in.', seconds: 5, previews: 2, spend: { approvedUsd: 0.49 } })
  const subs = [...fal.reqs.values()]
  assert.equal(subs.length, 2)
  assert.ok(subs.every((r) => r.endpoint === `/${KLING_FAL.text}` && r.input.resolution === '480p'))
  assert.ok(onFal(falJob))
  assert.ok(!jobFiles().includes('secret789'), 'the key is never kept with a job')
})

await ok('fal drafts come back with their draft_id; finishing one goes to draft-to-video at its own price', async () => {
  let j
  for (let i = 0; i < 4; i++) j = await studio.refreshJob(falJob.id)
  assert.equal(j.status, 'success')
  const takes = j.outputs.filter((o) => o.kind === 'preview')
  assert.ok(takes.every((o) => /^draft-r\d+$/.test(o.draftTaskId) && o.path.includes(`${path.sep}kling${path.sep}`)))
  const p = await studio.priceFinish({ jobId: falJob.id, way: 'kling', candidate: 1 })
  assert.deepEqual([p.provider, p.max], ['fal', 0.99])
  await assert.rejects(studio.finishCandidate({ jobId: falJob.id, candidate: 1, way: 'kling', spend: { approvedUsd: 0.5 } }), (e) => e.code === 'spend_not_approved')
  const fin = await studio.finishCandidate({ jobId: falJob.id, candidate: 1, way: 'kling', spend: { approvedUsd: 0.99 } })
  const last = [...fal.reqs.values()].at(-1)
  assert.equal(last.endpoint, `/${KLING_FAL.final}`)
  assert.deepEqual(last.input, { draft_id: takes[0].draftTaskId })
  let f
  for (let i = 0; i < 4; i++) f = await studio.refreshJob(fin.id)
  assert.equal(f.outputs[0].kind, 'final')
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n - failed} passed, ${failed} failed`)
if (failed) process.exit(1)
