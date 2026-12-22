// H3 edit in Replace → Swap people (h3swap.js): Seed Hunter's way of swapping a person, the source video as
// <Video 1> and the new person as <Picture 1> in an ordinary reference shot. Checks the prompt's six sections and
// tags, that IV Studio's own prompt check finds nothing blocking, and that the planner builds a complete graph with
// the video first. Nothing renders here.
//   node test/h3swap.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { applyPatch, planFinish, planPreviews } from '../src/service/plan.js'
import { buildPrompt, checkPrompt } from '../src/service/graph.js'
import { blocking, lintPrompt } from '../src/service/lint.js'
import { beatsText, museSwapPrompt, museSwapReady, museSwapRun, museSwapSeconds, parseBeats, swapAspect, swapPrompt, swapReady, swapRun, swapSeconds, SWAP_MAX_SECONDS } from '../src/service/h3swap.js'
import { planMuse } from '../src/service/muse.js'
import { frameTimes, readSwap, SWAP_READ_SCHEMA, tidyRead } from '../src/service/swapread.js'

const template = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.json', 'utf8'))
const meta = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.groups.json', 'utf8'))

let n = 0
let failed = 0
const ok = (name, fn) => {
  n++
  try {
    fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}
const video = { kind: 'video', path: 'C:/clips/dance.mp4', info: { duration: 7.3, width: 1920, height: 1080 } }
// the details the writer gives (swapread.js), as in the real test that worked
const details = {
  name: 'Theo',
  look: 'tousled ash-blond hair over the forehead, blue-grey eyes, light blond stubble, slim build',
  lookShort: 'a young man with tousled ash-blond hair',
  replaced: 'the dark-haired woman in the bus shelter',
  clothes: 'an olive-green jacket over a blue zip fleece',
  setting: 'a static medium shot in a rain-streaked bus shelter at night',
  others: 'none',
  beats: [
    { seconds: 0, action: 'looks down and speaks quietly' },
    { seconds: 1, action: 'raises the left wrist and checks the watch' },
    { seconds: 3, action: 'looks up at the camera with a wry smile' }
  ],
  ending: 'facing the camera with a small tired smile'
}
const run = swapRun({ video, picture: 'C:/people/theo.png', ...details })
const SECTIONS = ['subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:']

ok('the prompt has the six sections in order', () => {
  const at = SECTIONS.map((s) => run.request.prompt.indexOf(s))
  assert.ok(at.every((i) => i >= 0), `missing: ${SECTIONS.filter((_, k) => at[k] < 0)}`)
  assert.deepEqual([...at].sort((a, b) => a - b), at)
})

ok('the prompt describes both people, the shot and what happens in time', () => {
  const p = run.request.prompt
  assert.match(p, /\[video editing \+ reference generation \+ audio reuse\]/)
  assert.match(p, /fully_preserved/)
  assert.match(p, /attribute_transfer/)
  assert.match(p, /<Subject 1> is Theo, exactly as shown in <Picture 1>: tousled ash-blond hair/)
  assert.match(p, /<Video 1> is the source video of the dark-haired woman in the bus shelter in an olive-green jacket/)
  assert.match(p, /only the face, hair, skin and build of the dark-haired woman in the bus shelter are replaced by <Subject 1>, a young man with tousled ash-blond hair, wearing an olive-green jacket over a blue zip fleece as in <Video 1>;/)
  assert.match(p, /\[Shot 1\] <Subject 1>, a young man with tousled ash-blond hair, in an olive-green jacket over a blue zip fleece, is where the dark-haired woman in the bus shelter is in <Video 1> and looks down and speaks quietly\./)
  assert.match(p, /At 1 second, <Subject 1> raises the left wrist and checks the watch\. At 3 seconds, <Subject 1> looks up/)
  assert.match(p, /<Subject 1> ends facing the camera with a small tired smile, in the same place and pose as the final frame of <Video 1>\./)
  assert.match(p, /the frame holds only <Subject 1>/)
  assert.doesNotMatch(p, /At \d\d:\d\d/, 'no made-up cuts')
  assert.doesNotMatch(p, /[\u2013\u2014]/, 'no long dashes')
  assert.doesNotMatch(p, /<d>/, 'no made-up lines')
})

ok('their own clothes when Keep those clothes is off, and other people stay', () => {
  const p = swapPrompt({ ...details, keepClothes: false, others: 'a man reading a paper on the bench' })
  assert.match(p, /face, hair, skin, build and clothes of the dark-haired woman/)
  assert.doesNotMatch(p, /wearing an olive-green/)
  assert.match(p, /everyone else \(a man reading a paper on the bench\) stays exactly as in <Video 1>/)
})

ok('no details: the generic form still names everything, and is marked not ready', () => {
  const p = swapPrompt({})
  assert.match(p, /<Subject 1> is exactly as shown in <Picture 1>\./)
  assert.match(p, /of the main person are replaced/)
  assert.deepEqual(swapReady({}).missing, ['their look', 'who they replace', 'what happens'])
  assert.equal(swapReady(details).ready, true)
})

ok('What happens lines read both ways', () => {
  const text = beatsText(details.beats)
  assert.equal(text, '0 s: looks down and speaks quietly\n1 s: raises the left wrist and checks the watch\n3 s: looks up at the camera with a wry smile')
  assert.deepEqual(parseBeats(text), details.beats)
  assert.deepEqual(parseBeats('2.5 sec - turns away\nnot a beat\n1s: waves'), [{ seconds: 1, action: 'waves' }, { seconds: 2.5, action: 'turns away' }])
})

ok('typed text cannot add tags or long dashes', () => {
  const p = swapPrompt({ who: 'the <Picture 2> guy — left', name: '{char}', look: 'red <d>hat</d>', beats: [{ seconds: 1, action: '[cut] <Video 2> waves' }] })
  assert.doesNotMatch(p, /<Picture 2>|<Video 2>|\{char\}|<d>|\[cut\]|\u2014/)
})

ok('the silent version makes the room sound again and has no audio reuse', () => {
  const p = swapPrompt({ keepSound: false })
  assert.doesNotMatch(p, /audio reuse/)
  assert.match(p, /non_diegetic_music: N\/A/)
})

ok('the shot: reference mode, video first, picture second with its card', () => {
  const q = run.request
  assert.equal(q.mode, 'reference')
  assert.equal(q.engine, 'h3')
  assert.equal(q.character, 'none')
  assert.deepEqual(q.media.map((m) => m.kind), ['video', 'picture'])
  assert.equal(q.media[0].path, 'C:/clips/dance.mp4')
  assert.equal(q.media[1].card.role, 'person')
  assert.equal(q.media[1].card.name, 'Theo')
  assert.match(q.media[1].card.does, /the dark-haired woman in the bus shelter/)
  assert.equal(q.media[1].card.auto, false, 'IV Studio’s card guess must not overwrite it')
  assert.equal(run.from, 'replace')
  assert.equal(run.projectName, 'Swap: Theo')
})

ok('the shot takes the video’s shape and length', () => {
  assert.equal(run.request.aspect, '16:9')
  assert.equal(run.request.seconds, 7)
  assert.equal(swapAspect(1080, 1920), '9:16')
  assert.equal(swapAspect(1000, 1000), '1:1')
  assert.equal(swapAspect(2560, 1080), '21:9')
  assert.equal(swapAspect(1440, 1080), '4:3')
  assert.equal(swapAspect(0, 0), '16:9')
  assert.equal(swapSeconds(3.9), 3.5)
  assert.equal(swapSeconds(1.2), 2)
  assert.equal(swapSeconds(40), SWAP_MAX_SECONDS)
  assert.equal(swapSeconds(undefined), 5)
  assert.equal(swapRun({ video: { path: 'a.mp4', info: { duration: 40 } }, picture: 'p.png' }).tooLong, true)
  assert.equal(run.tooLong, false)
})

ok('missing video or person is refused', () => {
  assert.throws(() => swapRun({ picture: 'p.png' }), /video/)
  assert.throws(() => swapRun({ video }), /picture/)
})

ok('IV Studio’s prompt check finds nothing blocking', () => {
  const q = run.request
  const media = q.media.map((m) => ({ kind: m.kind, file: m.path }))
  const found = lintPrompt(q.prompt, { mode: q.mode, seconds: q.seconds, media })
  assert.deepEqual(blocking(found), [], JSON.stringify(blocking(found)))
  assert.deepEqual(found.filter((f) => f.level === 'warning').map((f) => f.code), [], 'no warnings either')
})

ok('the reader asks the writer with the picture and six timed frames, and tidies the answer', async () => {})
const readerCheck = (async () => {
  const asked = []
  const answer = { look: 'tousled ash-blond hair — blue-grey eyes', lookShort: 'a young man with blond hair', replaced: 'the <Video 1> woman', clothes: 'an olive jacket', setting: 'a bus shelter at night', others: '', beats: [{ seconds: 3.2, action: 'She lifts her head and smiles at the camera' }, { seconds: 0.4, action: 'looks down' }, { seconds: 99, action: 'walks off' }], ending: 'facing the camera.' }
  const r = await readSwap({ writer: { engine: 'claude' }, video: 'v.mp4', duration: 5.2, picture: 'p.png', who: 'the woman', ask: async (w, q) => (asked.push(q), answer), frame: async ({ file, at }) => Buffer.from(`${file}@${at ?? '-'}`) })
  const q = asked[0]
  assert.equal(q.images.length, 7, 'the picture and six frames')
  assert.equal(q.images[0].name, 'new-person.jpg')
  assert.deepEqual(q.images.slice(1).map((i) => i.name), frameTimes(5.2).map((t, i) => `frame-${i + 1}-at-${t}s.jpg`))
  assert.match(q.user, /The person to replace: the woman\./)
  assert.deepEqual(q.schema, SWAP_READ_SCHEMA)
  assert.equal(r.look, 'tousled ash-blond hair , blue-grey eyes'.replace(' ,', ','))
  assert.equal(r.replaced, 'the Video 1 woman')
  assert.equal(r.others, 'none')
  assert.deepEqual(r.beats, [{ seconds: 0, action: 'looks down' }, { seconds: 3, action: 'lifts the head and smiles at the camera' }, { seconds: 5.2, action: 'walks off' }])
  assert.equal(r.ending, 'facing the camera')
  await assert.rejects(readSwap({ writer: { engine: 'local' }, video: 'v.mp4', picture: 'p.png', status: async () => ({ running: false }) }), /local writer isn’t running/)
  await assert.rejects(readSwap({ writer: { engine: 'local' }, video: 'v.mp4', picture: 'p.png', status: async () => ({ running: true }), sees: async () => false }), /can’t look at pictures/)
  await assert.rejects(readSwap({ writer: { engine: 'codex' }, video: 'v.mp4', picture: 'p.png', ask: async () => ({}), frame: async () => Buffer.from('x') }), /didn’t describe them/)
  assert.deepEqual(tidyRead({}, 5).beats, [])
})()

const request = (q) => ({ ...q, media: q.media.map((m) => ({ kind: m.kind, file: `swap/${m.path.split('/').pop()}`, duration: m.kind === 'video' ? 7.3 : null, width: 1920, height: 1080 })) })

ok('the planner builds a complete hunt with the video as the first reference', () => {
  const plan = planPreviews({ ...request(run.request), previews: 3 }, [])
  const g = buildPrompt(template, meta, plan.groups, plan.values)
  assert.deepEqual(checkPrompt(g), [])
  const loader = Object.values(g).find((x) => x.class_type === 'MiniMaxH3MediaLoader')
  const state = JSON.parse(loader.inputs.media_state)
  assert.deepEqual(state.map((m) => m.kind), ['video', 'picture'])
  assert.equal(state[0].audio_mode, 'paired', 'the video’s own sound goes in with it')
  assert.equal(g['87'].inputs?.value ?? g['87'].inputs?.text ?? plan.values['87'], run.request.prompt)
})

ok('the take finishes like any shot, deroping included', () => {
  const previewPlan = planPreviews({ ...request(run.request), previews: 1 }, [])
  const fin = planFinish(previewPlan, { candidate: 1, megapixels: 2, enhancer: 'dlss', derope: true })
  assert.equal(fin.resolved.deroped, true)
  const g = applyPatch(buildPrompt(template, meta, fin.groups, fin.values), fin.patch)
  assert.deepEqual(checkPrompt(g), [])
  assert.equal(g['28'].class_type, 'MiniMaxH3TemporalVAEDecode')
})

try {
  await readerCheck
  console.log('ok the reader (checked above) works')
} catch (err) {
  failed++
  console.log('FAIL the reader -', err.message)
}
// ---------- Muse 2 edit (2026-12-18) ----------
{
  const check = (name, cond) => ok(name, () => assert.ok(cond))
  const d = { name: 'Theo', look: 'tousled ash-blond hair, light stubble', replaced: 'the dark-haired woman', clothes: 'an olive-green jacket', setting: 'a bus shelter at night', others: 'none', beats: parseBeats('0 s: looks down\n1 s: checks the watch'), ending: 'smiling at the camera' }
  const r = museSwapRun({ video: { path: 'C:/v/src.mp4', info: { duration: 8.4, width: 1920, height: 1080 } }, picture: 'C:/p/theo.png', ...d })
  check('Muse 2 edit opens Create on Muse Video 2, Edit a clip, the clip first and the person second', r.request.engine === 'muse2' && r.request.mode === 'edit' && r.request.media[0].kind === 'video' && r.request.media[1].kind === 'picture')
  check('Muse 2 edit: as long as the clip (4 to 30 s), its shape, one take', r.request.seconds === 8 && r.request.aspect === '16:9' && r.request.previews === 1 && museSwapSeconds(2) === 4 && museSwapSeconds(45) === 30)
  const pr = r.request.prompt
  check('Muse 2 edit prompt: Muse’s own form, @video1 and @image1 each with one job, beats with times, sound kept', /^Edit @video1: replace the dark-haired woman with Theo\./.test(pr) && /@image1 is Theo: take their face, hair, skin and build \(tousled/.test(pr) && /1 second: Theo checks the watch\./.test(pr) && /Keep the sound of @video1 unchanged/.test(pr) && !/<Video 1>|<Picture 1>|[\u2013\u2014]/.test(pr))
  check('Muse 2 edit needs only who is replaced', museSwapReady({ replaced: 'the woman' }).ready && !museSwapReady({}).ready)
  const p = planMuse({ ...r.request, media: r.request.media.map((m) => ({ kind: m.kind, file: m.path })) })
  check('the request plans as a Muse edit (one clip, one picture)', p.route === 'edit' && p.refs.videos.length === 1 && p.refs.pictures.length === 1)
  check('a too-short clip is flagged', museSwapRun({ video: { path: 'a.mp4', info: { duration: 2 } }, picture: 'p.png', replaced: 'him' }).tooShort === true)
  check('the prompt helper alone matches', museSwapPrompt(d) === pr)
}

console.log(`\n${n - failed} passed, ${failed} failed`)
if (failed) process.exit(1)
