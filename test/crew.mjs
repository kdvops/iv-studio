// The crew (agentic co-creating, phase 1, Matthew 2026-11-30): one music track per cut, the art department's look
// (places, props and outfits carried by every shot) and the take reviewer (review.js on the person's writer, with the
// look as its checklist, picking the best take). Stand-ins for the studio, the picture models, the writer, the
// reviewer and the edits: nothing renders, and no writer or reviewer runs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bestTake, Productions, propPrompt, PROPS_RULES } from '../src/service/productions.js'
import { noMusic } from '../src/service/prompter.js'
import { reviewSystem } from '../src/service/review.js'
import { cleanCast, sceneBrief } from '../src/service/musicvideo.js'
import { Studio } from '../src/service/studio.js'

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

const H3 = 'integrated_multimodal_description: [Shot 1] {char} lifts the bowl into the light.\n\noverall_soundscape: Birdsong.\n\nnon_diegetic_music: Gentle fingerpicked acoustic guitar, swelling at the end.'

// a film in a pottery yard with Tess, a blue bowl and two shots; jobs and reviews kept here
function kiln({ lookbook = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-crew-'))
  const file = (name) => (fs.writeFileSync(path.join(dir, name), 'x'), path.join(dir, name))
  const face = file('tess.jpg')
  const yard = file('yard.jpg')
  const bowl = file('bowl.png')
  const tess = { id: 'tess', name: 'Tess Marlow', picture: face }
  const jobs = {} // project id -> [job]
  const byId = (id) => Object.values(jobs).flat().find((j) => j.id === id)
  let k = 0
  const studio = {
    characters: () => [tess],
    listJobs: (pid) => jobs[pid] || [],
    refreshJob: async () => {},
    gpuBusy: async () => false,
    createProject: (name) => ({ id: `pj${++k}`, name }),
    getProject: (pid) => ({ id: pid, jobs: (jobs[pid] || []).map((j) => j.id) }),
    getJob: (id) => byId(id),
    updateJob: (id, patch) => Object.assign(byId(id), patch),
    resourcesDir: dir
  }
  const films = new Productions({ dataDir: dir, studio: () => studio, writer: () => ({ engine: 'claude', model: 'opus' }) })
  let p = films.create({ name: 'Morning Kiln', script: 'EXT. POTTERY YARD - DAWN\n\nTess opens the kiln.\n' })
  p = films.update(p.id, {
    cast: [{ characterId: 'tess', as: 'Tess', outfit: 'a cream wool sweater under a rust canvas apron' }],
    locations: [{ name: 'Pottery Yard', description: 'a brick kiln in a misty yard', pictures: [yard] }],
    props: [{ name: 'the blue bowl', description: 'a wide stoneware bowl with a deep cobalt glaze', pictures: [bowl] }]
  })
  const sc = p.scenes[0]
  p = films.editShot(p.id, sc.id, null, { add: true, action: 'Tess turns the bowl slowly in the dawn light.', camera: 'Close-up, static', characters: ['Tess'], character: 'tess', seconds: 5, prompt: H3 })
  p = films.editShot(p.id, sc.id, p.scenes[0].shots[0].id, { add: true, action: 'Tess walks to the gate.', camera: 'Wide, static', characters: ['Tess'], character: 'tess', seconds: 5, prompt: H3.replace('lifts the bowl into the light', 'walks to the gate') })
  if (lookbook) films.patch(p.id, (q) => (q.lookbook = { at: '2026-11-30', places: 1, props: 1 }))
  return { dir, films, id: p.id, sc: films.get(p.id).scenes[0], jobs, studio, yard, bowl, face, file }
}

await ok('one music track: a shot loses its own music, whatever the writer wrote; a prompt without the field is left alone', () => {
  assert.equal(noMusic(H3).split('non_diegetic_music:')[1], ' N/A')
  assert.match(noMusic(H3), /overall_soundscape: Birdsong\./)
  const mid = 'integrated_multimodal_description: x\n\nnon_diegetic_music:\nStrings.\n\noverall_soundscape: Wind.'
  assert.equal(noMusic(mid), 'integrated_multimodal_description: x\n\nnon_diegetic_music: N/A\n\noverall_soundscape: Wind.')
  assert.equal(noMusic('A plain prompt.'), 'A plain prompt.')
})

await ok('a shot that names a prop carries its picture and look; one that does not, does not', () => {
  const { dir, films, id } = kiln()
  const p = films.get(id)
  const [turn, walk] = p.scenes[0].shots
  assert.deepEqual(films.propsNamed(p, turn).map((x) => x.name), ['the blue bowl'], '"bowl" in the action is the blue bowl')
  assert.deepEqual(films.propsNamed(p, walk), [])
  assert.deepEqual(films.thingsIn(p, turn).map((x) => [x.name, x.kind]), [['the blue bowl', 'prop']])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('with the look made, an H3 shot carries the place and the prop, with no sketch, and no music of its own', async () => {
  const { dir, films, id, yard, bowl } = kiln()
  const shot = films.get(id).scenes[0].shots[0]
  const { input } = await films.shotRequest(id, shot.id, { fromSketch: false, previs: false })
  assert.equal(input.mode, 'reference')
  assert.deepEqual(input.media.map((m) => m.file), [yard, bowl])
  assert.match(input.prompt, /<Subject 1> is the place in <Picture 1>: Pottery Yard, a brick kiln in a misty yard\./)
  assert.match(input.prompt, /is the blue bowl, the prop in <Picture 2>\./)
  assert.match(input.prompt, /non_diegetic_music:\nN\/A$/)
  assert.doesNotMatch(input.prompt, /guitar/)
  // without the look, a shot with no sketch stays in text mode, as before
  const plain = kiln({ lookbook: false })
  const r = await plain.films.shotRequest(plain.id, plain.films.get(plain.id).scenes[0].shots[1].id, { fromSketch: false, previs: false })
  assert.equal(r.input.mode, 'text')
  assert.doesNotMatch(r.input.prompt, /guitar/, 'no music of its own either way')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(plain.dir, { recursive: true, force: true })
})

await ok('a paid shot is written with the place, the prop (named as a prop) and its look, and told the music comes in the edit', async () => {
  const { dir, films, id, sc, yard, bowl } = kiln()
  const shot = films.get(id).scenes[0].shots[0]
  films.editShot(id, sc.id, shot.id, { video: { engine: 'seedance', payer: 'plan' } })
  const asked = []
  films.seedWriter = async (a) => (asked.push(a), 'seedance prompt')
  await films.writeShotPrompt(id, sc.id, shot.id)
  const a = asked[0]
  assert.deepEqual(a.media, [
    { kind: 'picture', file: yard, what: 'the place: Pottery Yard' },
    { kind: 'picture', file: bowl, what: 'the prop: the blue bowl, kept exactly as in its picture' }
  ])
  assert.match(a.idea, /The blue bowl looks like this in every shot: a wide stoneware bowl with a deep cobalt glaze\./)
  assert.match(a.idea, /No background music: the music is laid over the cut in the edit\./)
  assert.deepEqual(films.get(id).scenes[0].shots[0].promptRefs.map((r) => r.what), ['the place: Pottery Yard', 'the prop: the blue bowl, kept exactly as in its picture', "Tess's face (a portrait of them)"])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the art department: the writer names the props, each place and prop is drawn once, outfits written, the look marked made', async () => {
  const { dir, films, id, file } = kiln({ lookbook: false })
  films.update(id, { props: [], locations: [{ name: 'Pottery Yard', description: '', pictures: [] }] })
  const drawn = []
  let m = 0
  films.images = () => ({
    status: async () => ({ families: [{ id: 'zimage', ready: true, models: ['z-image'], edit: false }] }),
    create: async (req) => (drawn.push(req), { id: `r${++m}` }),
    get: async (rid) => ({ files: [file(`${rid}.png`)] })
  })
  const told = []
  films.askWriter = async (w, req) => (told.push(req), { props: [{ name: 'the blue bowl', description: 'a wide stoneware bowl with a deep cobalt glaze' }, { name: '', description: 'nameless' }], places: [{ name: 'pottery yard', description: 'a brick kiln in a misty yard' }] })
  films.writeOutfits = async () => ({ written: 1 })
  const r = await films.lookBook(id)
  assert.deepEqual(r, { places: 1, props: 1, outfits: 1 })
  assert.equal(told[0].system, PROPS_RULES)
  assert.match(told[0].user, /^The script:\nEXT\. POTTERY YARD - DAWN/)
  assert.match(told[0].user, /The places:\n- Pottery Yard$/, 'a place with no look is described by the writer first')
  assert.match(drawn[0].prompt, /wide establishing shot of Pottery Yard, dawn\. a brick kiln in a misty yard\. Nobody in it: an empty set, ready for the actors\. No signs, no lettering and no words anywhere in the picture\./)
  assert.equal(drawn[1].prompt, propPrompt({ name: 'the blue bowl', description: 'a wide stoneware bowl with a deep cobalt glaze' }))
  assert.match(drawn[1].prompt, /no copies of it, no text, no labels, no logos/)
  const p = films.get(id)
  assert.equal(p.locations[0].pictures.length, 1)
  assert.equal(p.locations[0].description, 'a brick kiln in a misty yard')
  assert.deepEqual(p.props.map((x) => [x.name, x.pictures.length]), [['the blue bowl', 1]], 'a nameless prop is dropped')
  assert.ok(p.lookbook.at)
  // again: nothing new to draw unless redone
  drawn.length = 0
  await films.lookBook(id)
  assert.equal(drawn.length, 0)
  assert.equal(films.looking.size, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the reviewer: every take reviewed against its prompt and the look, the best picked, and the cut uses it', async () => {
  const { dir, films, id, sc, jobs, file } = kiln()
  const shot = films.get(id).scenes[0].shots[0]
  films.patch(id, (q) => (q.scenes[0].shots[0].projectId = 'pj9'))
  jobs.pj9 = [{ id: 'j1', kind: 'previews', status: 'success', createdAt: '2026-11-30', plan: { engine: 'h3' }, outputs: [1, 2, 3].map((c) => ({ kind: 'preview', candidate: c, path: file(`t${c}.mp4`) })), ranking: { takes: [{ candidate: 1, score: 0.9 }, { candidate: 2, score: 0.2 }, { candidate: 3, score: 0.5 }] } }]
  const verdicts = { 1: { verdict: 'redo', issues: [{ kind: 'framing', what: 'Her head is out of frame.', unmet: true }] }, 2: { verdict: 'usable', issues: [] }, 3: { verdict: 'usable_with_fixes', issues: [{ kind: 'other', what: 'Two bowls.', unmet: true }] } }
  const calls = []
  films.reviewer = () => ({
    review: async (jobId, c, opts) => {
      calls.push({ jobId, c, opts })
      const j = films.studio().getJob(jobId)
      j.reviews = { ...(j.reviews || {}), [c]: verdicts[c] }
    }
  })
  const r = await films.reviewShot(id, shot.id)
  assert.deepEqual(calls.map((x) => x.c), [1, 2, 3])
  assert.equal(calls[0].opts.engine, 'claude', "on the person's own writer")
  assert.equal(calls[0].opts.target, 'h3')
  assert.deepEqual(calls[0].opts.notes, [
    'On screen: Tess, and no one else in the foreground.',
    'Tess wears a cream wool sweater under a rust canvas apron.',
    'The place: Pottery Yard, a brick kiln in a misty yard. It is the same place in every shot of the scene.',
    'Exactly one the blue bowl: a wide stoneware bowl with a deep cobalt glaze.'
  ])
  assert.equal(r.best.n, 2, 'usable beats a better ranking with a redo verdict')
  const st = films.shotState(films.get(id).scenes[0].shots[0])
  assert.equal(st.suggested, 2)
  assert.equal(st.reviews['3'].verdict, 'usable_with_fixes')
  // reviewed takes aren't reviewed again unless asked
  calls.length = 0
  await films.reviewShot(id, shot.id)
  assert.equal(calls.length, 0)
  await films.reviewShot(id, shot.id, { force: true })
  assert.equal(calls.length, 3)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the best take: usable over fixes over redo, fewer unmet problems, then the ranking; all redo is said', () => {
  assert.equal(bestTake({ 1: { verdict: 'usable_with_fixes', issues: [] }, 2: { verdict: 'usable_with_fixes', issues: [] } }, { takes: [{ candidate: 2, score: 1 }] }).n, 2)
  assert.equal(bestTake({ 1: { verdict: 'usable_with_fixes', issues: [{ unmet: true }, { unmet: true }] }, 2: { verdict: 'usable_with_fixes', issues: [] } }).n, 2)
  assert.deepEqual(bestTake({ 1: { verdict: 'redo', issues: [] }, 2: { verdict: 'redo', issues: [{ unmet: true }] } }), { n: 1, verdict: 'redo', allRedo: true })
  assert.equal(bestTake({ final: { verdict: 'usable' } }), null, 'only numbered takes count')
})

await ok('the reviewer starts by itself, one shot at a time, keeps a failure on the shot, and can be turned off', async () => {
  const { dir, films, id, jobs, file } = kiln()
  films.patch(id, (q) => q.scenes[0].shots.forEach((sh, i) => (sh.projectId = `pj${20 + i}`)))
  for (const i of [0, 1]) jobs[`pj${20 + i}`] = [{ id: `jj${i}`, kind: 'previews', status: 'success', createdAt: '2026-11-30', outputs: [{ kind: 'preview', candidate: 1, path: file(`x${i}.mp4`) }] }]
  let started = 0
  let release
  const gate = new Promise((r) => (release = r))
  films.reviewer = () => ({ review: async () => (started++, await gate, Promise.reject(new Error('The writer can’t see pictures.'))) })
  films.crewTick(films.get(id))
  films.crewTick(films.get(id))
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(started, 1, 'one at a time')
  release()
  await new Promise((r) => setTimeout(r, 20))
  const sh = films.get(id).scenes[0].shots[0]
  assert.deepEqual([sh.crew.job, sh.crew.error], ['jj0', 'The writer can’t see pictures.'])
  // its failure isn't retried by itself; the next shot is next
  started = 0
  films.reviewer = () => ({ review: async () => (started++, undefined) })
  films.crewTick(films.get(id))
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(films.get(id).scenes[0].shots[1].crew.job, 'jj1')
  assert.equal(films.get(id).scenes[0].shots[0].crew.error, 'The writer can’t see pictures.')
  // off for this film
  films.update(id, { crew: { review: false } })
  films.patch(id, (q) => q.scenes[0].shots.forEach((s) => delete s.crew))
  started = 0
  films.crewTick(films.get(id))
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(started, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the cut: the reviewer’s pick goes in until the person picks, and the film’s music plays under it all, once', async () => {
  const { dir, films, id, jobs, file } = kiln()
  const song = file('song.wav')
  const edits = {
    saved: {},
    create(name) {
      return (this.saved.e1 = { id: 'e1', name, clips: [], media: {}, settings: {} })
    },
    get(eid) {
      return JSON.parse(JSON.stringify(this.saved[eid]))
    },
    addMedia: async (f) => ({ id: path.basename(f).replace(/\W/g, ''), path: f, kind: /\.wav$/.test(f) ? 'audio' : 'video', duration: /\.wav$/.test(f) ? 30 : 5 }),
    write(e) {
      this.saved[e.id] = JSON.parse(JSON.stringify(e))
      return e
    }
  }
  films.edits = edits
  films.localCopy = async (o) => o.path
  films.patch(id, (q) => q.scenes[0].shots.forEach((sh, i) => (sh.projectId = `pj${30 + i}`)))
  for (const i of [0, 1]) jobs[`pj${30 + i}`] = [{ id: `c${i}`, kind: 'previews', status: 'success', createdAt: '2026-11-30', outputs: [1, 2].map((c) => ({ kind: 'preview', candidate: c, path: file(`s${i}c${c}.mp4`) })) }]
  films.patch(id, (q) => (q.scenes[0].shots[0].crew = { job: 'c0', best: 2, verdict: 'usable' }))
  films.update(id, { music: { file: song, name: 'Kiln Morning', volume: 0.3 } })
  let r = await films.roughCut(id)
  let e = edits.saved.e1
  const v1 = e.clips.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
  assert.deepEqual(v1.map((c) => e.media[c.media].path), [path.join(dir, 's0c2.mp4'), path.join(dir, 's1c1.mp4')], "shot 1: the reviewer's take 2")
  const a1 = e.clips.filter((c) => c.track === 'A1')
  assert.equal(a1.length, 1)
  assert.deepEqual([a1[0].start, a1[0].out, a1[0].volume, a1[0].fadeOut], [0, 10, 0.3, 2], 'under the whole 10 s cut, faded out')
  assert.deepEqual(e.cutMusic, [a1[0].id])
  // a rebuild keeps one music track; no music, none
  r = await films.roughCut(id)
  e = edits.saved.e1
  assert.equal(e.clips.filter((c) => c.track === 'A1').length, 1)
  films.update(id, { music: null })
  await films.roughCut(id)
  assert.equal(edits.saved.e1.clips.filter((c) => c.track === 'A1').length, 0)
  assert.equal(r.placed, 2)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a finished shot is its newest refined or upscaled version, in the board and the cut; one still running is said', () => {
  const { dir, films, id, jobs, file } = kiln()
  films.patch(id, (q) => (q.scenes[0].shots[0].projectId = 'pj50'))
  const final = file('final.mp4')
  jobs.pj50 = [
    { id: 'p1', kind: 'previews', status: 'success', createdAt: '2026-11-30T10:00', outputs: [{ kind: 'preview', candidate: 1, path: file('p1.mp4') }] },
    { id: 'f1', kind: 'finish', parent: 'p1', status: 'success', createdAt: '2026-11-30T10:05', plan: { finish: { candidate: 1 } }, outputs: [{ kind: 'final', path: final }] }
  ]
  const sh = () => films.get(id).scenes[0].shots[0]
  assert.equal(films.shotState(sh()).final.path, final)
  jobs.pj50.push({ id: 'e1', kind: 'enhance', parent: 'f1', status: 'success', createdAt: '2026-11-30T10:10', plan: { enhance: { engine: 'faces' } }, outputs: [{ kind: 'final', path: file('faces.mp4') }] })
  let st = films.shotState(sh())
  assert.deepEqual([st.final.path, st.final.enhanced, st.final.from.path, st.status], [path.join(dir, 'faces.mp4'), 'faces', final, 'finished'])
  jobs.pj50.push({ id: 'e2', kind: 'enhance', parent: 'f1', status: 'running', createdAt: '2026-11-30T10:20', plan: { enhance: { engine: 'seedvr2' } }, outputs: [] })
  st = films.shotState(sh())
  assert.equal(st.final.path, path.join(dir, 'faces.mp4'), 'the last finished one stands until the new one is done')
  assert.equal(st.enhancing, true)
  Object.assign(jobs.pj50[3], { status: 'success', outputs: [{ kind: 'final', path: file('up.mp4') }] })
  assert.equal(films.shotState(sh()).final.path, path.join(dir, 'up.mp4'))
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('Refine faces on a final finds the character in the take’s hunt (a finish keeps no request of its own)', () => {
  const jobs = { p1: { id: 'p1', kind: 'previews', plan: { request: { character: 'tess', mode: 'text' } } }, f1: { id: 'f1', kind: 'finish', parent: 'p1', plan: { finish: { candidate: 2 } } }, e1: { id: 'e1', kind: 'enhance', parent: 'f1', plan: { enhance: { engine: 'seedvr2' } } } }
  const me = { getJob: (id) => jobs[id] }
  assert.equal(Studio.prototype.requestOf.call(me, jobs.f1).character, 'tess')
  assert.equal(Studio.prototype.requestOf.call(me, jobs.e1).character, 'tess', 'an enhance of a final too')
  assert.deepEqual(Studio.prototype.requestOf.call(me, { id: 'x', plan: {} }), {})
})

await ok('the reviewer is told which model a take is from; a paid take gets notes, not an H3 rewrite', () => {
  assert.match(reviewSystem(), /^You review one take from MiniMax H3/)
  const sd = reviewSystem({ target: 'seedance' })
  assert.match(sd, /^You review one take from ByteDance Seedance 2\.5/)
  assert.match(sd, /leave revised_prompt empty/)
  assert.doesNotMatch(reviewSystem(), /leave revised_prompt empty/)
})

await ok('a music video dresses each person once, says it in every scene, and has no music of its own in a scene', () => {
  const cast = cleanCast([{ character: 'tess', part: 'the potter', outfit: '  a rust shirt and a charcoal apron  ' }, { character: 'none' }])
  assert.equal(cast[0].outfit, 'a rust shirt and a charcoal apron')
  assert.equal(cast[1].outfit, undefined)
  const mv = { idea: 'dawn at the kiln', scenes: [{ start: 0, end: 5, part: 'Part 1' }, { start: 5, end: 12, part: 'Part 1' }], cast, song: { bpm: 99 } }
  for (const [i, s] of mv.scenes.entries()) {
    const b = sceneBrief(mv, s, i, [{ id: 'tess', name: 'Tess Marlow' }])
    assert.match(b, /Tess wears a rust shirt and a charcoal apron, exactly the same as in every other scene\./)
    assert.match(b, /No background music of its own: the song is laid over the scene in the edit\./)
  }
})

console.log(`\n${n - failed} of ${n} passed`)
process.exit(failed ? 1 : 0)
