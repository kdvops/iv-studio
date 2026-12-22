// Paid shots and scenes through the queue in all three builders (builders plan B3, the film plan's F3): Film it
// prices each paid shot and lines it up waiting for the window's one confirm, nothing starts before that OK, each
// starts with its own agreed price, a paid take lands finished, a cancelled confirm leaves nothing behind, and shots
// that can't go say why. A real queue (queue.js) with a stand-in studio: no ComfyUI, no Higgsfield, nothing spent.
// node test/paid-queue.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'
import { MusicVideos } from '../src/service/musicvideo.js'
import { Queue, okFor } from '../src/service/queue.js'
import { confirmPlan } from '../src/service/queuemath.js'
import { planSeedance } from '../src/service/seedance.js'
import { planMagi } from '../src/service/magi.js'
import { estimate } from '../src/service/filmmodels.js'

let n = 0
let failed = 0
async function ok(name, fn) {
  n++
  try {
    await fn()
    console.log(`ok ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.stack || err.message}`)
  }
}

// A stand-in studio: prices like the real quotes (35 credits for a 5 s Seedance take on the plan, up to $0.572 for a
// 5 s MAGI-2 take on Comfy credits), runs that make their project and one take, and finishes that record a take as is.
function standIn(dir) {
  const jobs = []
  const projects = new Set()
  const s = {
    jobs,
    started: [],
    finished: [],
    resourcesDir: dir,
    characters: () => [],
    gpuBusy: async () => false,
    getProject: (id) => {
      if (!projects.has(id)) throw new Error('no project')
      return { id }
    },
    createProject: (name) => {
      const id = `p${projects.size + 1}`
      projects.add(id)
      return { id, name }
    },
    listJobs: (projectId) => jobs.filter((j) => j.projectId === projectId),
    priceRender: async (input) =>
      input.payer === 'plan' ? { paid: true, provider: 'higgsfield-plan', credits: 7 * input.seconds, min: 0, max: 0, label: `${7 * input.seconds} credits on your Higgsfield plan`, unknown: [] } : { paid: true, min: 0, max: Math.round(0.1144 * input.seconds * 1000) / 1000, label: 'Comfy credits', unknown: [] },
    generatePreviews: async (input) => {
      s.started.push(input)
      const projectId = input.projectId || s.createProject(input.projectName).id
      const j = { id: `j${jobs.length + 1}`, kind: 'previews', projectId, status: 'running', plan: { engine: input.engine || 'h3' }, outputs: [], createdAt: new Date(Date.now() + jobs.length).toISOString() }
      jobs.push(j)
      return j
    },
    getJob: (id) => {
      const j = jobs.find((x) => x.id === id)
      if (!j) throw new Error(`No job ${id}`)
      return j
    },
    publicJob: (j) => j,
    refreshJob: async (id) => s.getJob(id),
    finishCandidate: async ({ jobId, candidate, way }) => {
      const src = s.getJob(jobId)
      s.finished.push({ jobId, candidate, way })
      const take = src.outputs.find((o) => o.candidate === candidate)
      const f = { id: `j${jobs.length + 1}`, kind: 'finish', parent: jobId, projectId: src.projectId, status: 'success', outputs: [{ kind: 'final', path: take.path, url: take.path }], plan: { engine: src.plan.engine, finish: { candidate, way } }, createdAt: new Date(Date.now() + 1000 + jobs.length).toISOString() }
      jobs.push(f)
      return f
    }
  }
  // a run finishing with one take
  s.land = (jobId) => {
    const j = s.getJob(jobId)
    j.status = 'success'
    j.outputs = [{ kind: 'preview', candidate: 1, path: path.join(dir, `${jobId}.mp4`), url: `${jobId}.mp4` }]
  }
  return s
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-paidq-'))
  const studio = standIn(dir)
  const queue = new Queue({ dir: path.join(dir, 'queue'), start: (input) => studio.generatePreviews(input), refresh: async (id) => studio.getJob(id) })
  const films = new Productions({ dataDir: dir, studio: () => studio, queue: () => queue })
  const place = path.join(dir, 'harbour.png')
  fs.writeFileSync(place, 'png')
  let p = films.create({ name: 'The Harbour' })
  p = films.setScript(p.id, 'EXT. HARBOUR - NIGHT\n\nTess runs.\n')
  const sid = p.scenes[0].id
  const shots = [
    { action: 'Tess looks at the sea.', prompt: 'h3 prompt' },
    { action: 'Tess sprints along the pier and leaps a rope.', prompt: 'Seedance prompt', video: { engine: 'seedance', payer: 'plan' }, promptFor: 'seedance' },
    { action: 'The camera tracks Tess as she races past the boats.', prompt: 'MAGI-2 prompt with @image1', video: { engine: 'magi2', payer: 'comfy' }, promptFor: 'magi2', promptRefs: [{ tag: '@image1', kind: 'picture', what: 'the place: Harbour', file: place }] },
    { action: 'She jumps onto the deck.', prompt: 'an H3 prompt', video: { engine: 'seedance', payer: 'plan' } },
    { action: 'She carries on running.', prompt: 'Seedance prompt', video: { engine: 'seedance', payer: 'plan' }, promptFor: 'seedance', continues: true }
  ]
  for (const sh of shots) p = films.editShot(p.id, sid, p.scenes[0].shots.at(-1)?.id || null, { add: true, action: sh.action, seconds: 5, prompt: sh.prompt })
  p = films.patch(p.id, (q) =>
    q.scenes[0].shots.forEach((t, i) => {
      const s = shots[i]
      if (s.video) t.video = { ...s.video, by: 'person' }
      if (s.promptFor) t.promptFor = s.promptFor
      if (s.promptRefs) t.promptRefs = s.promptRefs
      if (s.continues) t.continues = true
    })
  )
  return { dir, studio, queue, films, p, sid, place }
}
const approveAll = (queue, items) => items.forEach((it) => queue.approve(it.id, okFor(queue.get(it.id))))

await ok('Film it lines up the paid shots, priced and waiting for an OK; nothing starts, and the ones that can’t go say why', async () => {
  const { dir, studio, queue, films, p, place } = setup()
  const [a, b, c, d, e] = p.scenes[0].shots
  const r = await films.queuePaid(p.id)
  assert.deepEqual(r.items.map((i) => i.label), ['The Harbour · Scene 1 · Shot 2', 'The Harbour · Scene 1 · Shot 3'], 'story labels, in film order')
  assert.deepEqual(r.items.map((i) => [i.lane, i.status, i.paid]), [['hf-plan', 'needs_ok', true], ['comfyui', 'needs_ok', true]])
  assert.deepEqual(r.items[0].price.credits, 35)
  assert.equal(r.items[1].price.max, 0.572)
  const [sd, mg] = r.items.map((i) => i.input)
  assert.deepEqual({ engine: sd.engine, payer: sd.payer, mode: sd.mode, media: sd.media, previews: sd.previews, seconds: sd.seconds, prompt: sd.prompt, tier: sd.tier }, { engine: 'seedance', payer: 'plan', mode: 'text', media: [], previews: 1, seconds: 5, prompt: 'Seedance prompt', tier: '720p' }, 'Seedance at 720p: a final, and what the plan makes')
  assert.equal(mg.tier, undefined)
  assert.deepEqual({ engine: mg.engine, payer: mg.payer, mode: mg.mode, media: mg.media }, { engine: 'magi2', payer: 'comfy', mode: 'reference', media: [{ kind: 'picture', file: place }] }, 'the pictures its prompt names, in order')
  assert.match(sd.projectName, /^The Harbour · /, 'no project until it starts')
  assert.equal(sd.projectId, undefined)
  assert.deepEqual(r.held.map((h) => [h.label, h.why]), [
    ['The Harbour · Scene 1 · Shot 4', 'Its prompt was written for MiniMax H3: write it again for Seedance 2.5 first.'],
    ['The Harbour · Scene 1 · Shot 5', 'Carrying a take on with Seedance 2.5 isn’t built yet: film this shot with MiniMax H3.']
  ])
  assert.equal(studio.started.length, 0, 'nothing was sent')
  await queue.tick()
  assert.equal(studio.started.length, 0, 'no create before the OK')
  const v = await films.view(p.id)
  const st = (id) => v.scenes[0].shots.find((s) => s.id === id).state
  assert.deepEqual([st(b.id).status, st(b.id).why], ['queued', 'Waiting for your OK'])
  assert.equal(st(a.id).status, 'ready', 'the free shot is Film it’s own')
  const again = await films.queuePaid(p.id, { shotIds: [b.id] })
  assert.deepEqual([again.items.length, again.held[0].why], [0, 'It is in the queue already.'])
  await assert.rejects(films.render(p.id, b.id), /a paid model: film it from Film it in the IV Studio window/, 'agents can’t start a paid shot')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('one confirm for them all: each money apart, and each run its own OK', async () => {
  const { dir, films, p } = setup()
  const { items } = await films.queuePaid(p.id)
  const plan = confirmPlan(items, { comfyUsd: 5, hfCredits: 1000 })
  assert.equal(plan.title, 'Start 2 paid runs?')
  assert.equal(plan.confirm, 'Start all · up to $0.57 + 35 credits')
  assert.deepEqual(plan.approve.map((x) => x.spend), [{ approvedUsd: 0.572 }, { approvedCredits: 35, provider: 'higgsfield-plan' }])
  assert.deepEqual(
    plan.details.map((d) => d.join(': ')),
    ['1 · MAGI-2: The Harbour · Scene 1 · Shot 3 · 1 take · up to $0.57', 'Comfy credits: up to $0.57 in all ($5.00 left)', '2 · Seedance 2.5: The Harbour · Scene 1 · Shot 2 · 1 take · 35 credits', 'Higgsfield plan: 35 credits in all (1,000 credits left)']
  )
  const short = confirmPlan(items, { comfyUsd: 0.1, hfCredits: 1000 })
  assert.deepEqual([short.approve.length, short.held.length], [1, 1], 'not enough Comfy credits: that one keeps waiting')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('after the OK: each starts with its own price, in order; the take lands finished, free', async () => {
  const { dir, studio, queue, films, p } = setup()
  const [, b, c] = p.scenes[0].shots
  const { items } = await films.queuePaid(p.id)
  approveAll(queue, items)
  await queue.tick()
  assert.deepEqual(studio.started.map((x) => [x.engine, x.payer, JSON.stringify(x.spend)]), [['magi2', 'comfy', '{"approvedUsd":0.572}'], ['seedance', 'plan', '{"approvedCredits":35,"provider":"higgsfield-plan"}']])
  let v = await films.view(p.id)
  const shot = (id) => v.scenes[0].shots.find((s) => s.id === id)
  assert.ok(shot(b.id).projectId, 'the run’s project became the shot’s')
  assert.equal(shot(b.id).queued, undefined)
  assert.equal(shot(b.id).state.status, 'rendering')
  for (const j of studio.jobs) studio.land(j.id)
  v = await films.view(p.id)
  assert.deepEqual([shot(b.id).state.status, shot(c.id).state.status], ['finished', 'finished'])
  assert.deepEqual(studio.finished.map((f) => f.way), ['take', 'take'], 'recorded as it is, no finish render')
  // Pick a take on a paid shot with several takes records it as it is too
  await films.finish(p.id, b.id, 1)
  assert.equal(studio.finished.at(-1).way, 'take')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a cancelled confirm leaves nothing: the shot is free to film again, no project made', async () => {
  const { dir, studio, queue, films, p } = setup()
  const [, b] = p.scenes[0].shots
  const { items } = await films.queuePaid(p.id, { shotIds: [b.id] })
  queue.remove(items[0].id)
  const v = await films.view(p.id)
  const sh = v.scenes[0].shots.find((s) => s.id === b.id)
  assert.deepEqual([sh.state.status, sh.queued, sh.projectId], ['ready', undefined, null])
  assert.equal(studio.started.length, 0)
  assert.equal((await films.queuePaid(p.id, { shotIds: [b.id] })).items.length, 1, 'it can be lined up again')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a run that didn’t go shows on its shot; a commercial’s shots go by the ad’s parts', async () => {
  const { dir, studio, queue, films, p } = setup()
  const [, b] = p.scenes[0].shots
  const { items } = await films.queuePaid(p.id, { shotIds: [b.id] })
  studio.generatePreviews = async () => {
    throw new Error('Higgsfield said no.')
  }
  approveAll(queue, items)
  await queue.tick()
  const v = await films.view(p.id)
  // (retryHeld, GitHub #86: Retry failed shots never sends a paid shot again; the shot's own button prices it first)
  assert.deepEqual(v.scenes[0].shots.find((s) => s.id === b.id).state, { status: 'error', error: 'Higgsfield said no.', queue: 'failed', retryHeld: 'It is a paid shot, so it isn’t sent again for you: film it again from the shot, which shows its price first.' })
  assert.deepEqual([v.totals.failed, v.totals.failedHeld], [0, 1])
  assert.deepEqual(await films.retryFailed(p.id).then((r) => [r.jobs.length, r.held.map((h) => h.shotId)]), [0, [b.id]])
  let ad = films.create({ kind: 'ad', name: 'Kiln Club', ad: { product: { name: 'Kiln Club', what: 'pottery classes' } } })
  ad = films.setScript(ad.id, 'INT. STUDIO - DAY\n\nClay.\n')
  for (const a of ['Clay slaps the wheel.', 'A beginner frowns.', 'The door opens.']) ad = films.editShot(ad.id, ad.scenes[0].id, ad.scenes[0].shots.at(-1)?.id || null, { add: true, action: a, seconds: 5, prompt: 'x' })
  assert.deepEqual(ad.scenes[0].shots.map((sh) => films.storyLabel(ad, ad.scenes[0], sh)), ['Kiln Club · Shot 1 · Hook', 'Kiln Club · Shot 2 · The product', 'Kiln Club · Shot 3 · Call to action'])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('music videos: paid scenes lined up the same way, then the take lands as the scene’s finished clip', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-paidmv-'))
  const studio = standIn(dir)
  const queue = new Queue({ dir: path.join(dir, 'queue'), start: (input) => studio.generatePreviews(input), refresh: async (id) => studio.getJob(id) })
  const mvs = new MusicVideos({ dataDir: dir, studio, edits: { run: async () => Buffer.alloc(0) }, queue: () => queue })
  const scene = (o) => ({ start: 0, end: 6, part: 'verse', prompt: '', cast: null, sings: false, media: [], refs: [], ...o })
  const m = {
    id: 'mv1', name: 'Night drive', idea: '', aspect: '9:16', cast: [], refs: [], sceneJobs: {}, jobs: [], edits: [], projectId: null, createdAt: '2026-11-30', updatedAt: '2026-11-30',
    song: { file: path.join(dir, 'song.wav'), name: 'song.wav', duration: 20, bars: [], sections: [] },
    scenes: [scene({ id: 'a', prompt: 'Tess sings.' }), scene({ id: 'b', start: 6, end: 11.5, prompt: 'The car races through the rain.', promptFor: 'seedance', video: { engine: 'seedance', payer: 'plan', by: 'person' } }), scene({ id: 'c', start: 11.5, end: 20, prompt: 'An H3 prompt.', video: { engine: 'magi2', payer: 'plan', by: 'person' } })]
  }
  fs.mkdirSync(mvs.dir, { recursive: true })
  fs.writeFileSync(path.join(mvs.dir, 'mv1.json'), JSON.stringify(m))
  const r = await mvs.queuePaid('mv1')
  assert.deepEqual(r.items.map((i) => [i.label, i.input.engine, i.input.seconds, i.input.previews, i.price.credits]), [['Night drive · Scene 2', 'seedance', 6, 1, 42]])
  assert.equal(r.items[0].input.tier, '720p')
  assert.deepEqual(estimate('seedance', 'plan', 5.5), { credits: r.items[0].price.credits }, 'the scene card’s rough price is what the 5.5 s scene is charged (6 whole seconds)')
  assert.equal(r.items[0].input.voiceLine, undefined, 'the song isn’t sent: the edit lays it over the take')
  assert.deepEqual(r.held.map((h) => h.why), ['Its prompt was written for MiniMax H3: write it again for MAGI-2 first.'])
  let v = await mvs.refresh('mv1')
  assert.deepEqual(v.scenes[1].state.queued, { status: 'needs_ok', why: 'Waiting for your OK' })
  assert.equal(v.scenes[1].state.busy, true, 'Hunt all leaves it alone')
  await assert.rejects(mvs.hunt('mv1', 1), /a paid model: film it from the IV Studio window/)
  approveAll(queue, r.items)
  await queue.tick()
  assert.deepEqual(studio.started.map((x) => JSON.stringify(x.spend)), ['{"approvedCredits":42,"provider":"higgsfield-plan"}'])
  v = await mvs.refresh('mv1')
  assert.equal(v.scenes[1].state.previews.id, studio.jobs[0].id, 'the started run is the scene’s takes')
  assert.equal(v.projectId, studio.jobs[0].projectId)
  studio.land(studio.jobs[0].id)
  await queue.refreshAll()
  v = await mvs.refresh('mv1')
  assert.equal(v.scenes[1].state.fresh, true, 'its one take is its finished clip')
  assert.deepEqual(studio.finished.map((f) => f.way), ['take'])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the real planners take what the builders send: Seedance and MAGI-2, on the plan and on Comfy credits', async () => {
  const { dir, films, p } = setup()
  const { items } = await films.queuePaid(p.id)
  for (const it of items) {
    const { projectName, ...req } = it.input
    assert.doesNotThrow(() => (req.engine === 'seedance' ? planSeedance(req) : planMagi(req)), `${req.engine} on ${req.payer}`)
  }
  // the same shot on the other payer
  for (const [engine, payer] of [['seedance', 'comfy'], ['magi2', 'plan']]) {
    films.patch(p.id, (q) => {
      q.scenes[0].shots[1].video = { engine, payer, by: 'person' }
      q.scenes[0].shots[1].promptFor = engine
    })
    const f = films.get(p.id)
    const { projectName, ...req } = films.paidRequest(f, f.scenes[0], f.scenes[0].shots[1])
    assert.doesNotThrow(() => (engine === 'seedance' ? planSeedance(req) : planMagi(req)), `${engine} on ${payer}`)
  }
  fs.rmSync(dir, { recursive: true, force: true })
})

console.log(`\n${n - failed} of ${n} passed`)
if (failed) process.exit(1)
