// A model for each film shot (film-timeline plan phase F1, src/service/filmmodels.js): what each shot can use, the
// suggested model and why, rough prices, spend limits, and the film service saving and using the pick. No windows,
// no ComfyUI, no providers: nothing here films or spends. node test/film-models.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applySuggestions, canUse, estimate, filmMix, costWords, promptTarget, shotVideo, signals, suggest } from '../src/service/filmmodels.js'
import { Productions } from '../src/service/productions.js'
import { CORE_RULES, HAPPYWAN_RULES, MAGI_RULES, referenceLabels, seedanceSystem } from '../src/service/seedwriter.js'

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

const shot = (over = {}) => ({ id: 's' + Math.random().toString(36).slice(2, 6), action: '', staging: '', camera: '', ends: '', characters: [], speaker: '', line: '', seconds: 5, prompt: 'x', character: 'none', ...over })
const scene = (shots) => ({ id: 'sc1', shots })
const film = (scenes, settings = {}) => ({ id: 'f1', settings: { video: 'h3', ...settings }, scenes })
const all = () => true
const none = () => false
const only = (...payers) => (p) => payers.includes(p)

// the three Tess shots of the 2026-11-30 real run, as a film would hold them
const wheel = shot({ id: 'w', character: 'tess', characters: ['Tess'], action: 'Tess sits at a potter’s wheel in a small brick-walled studio. Wet clay spins between her hands as she draws up a small bowl, then a small satisfied smile.', camera: 'Medium close-up, static' })
const door = shot({ id: 'd', character: 'tess', characters: ['Tess'], action: 'Tess carries a wooden board with three unfired bowls across the studio, sets it down by the brick kiln and swings the heavy iron door open; an orange glow lights her face.', camera: 'The camera tracks beside her at waist height' })
const reveal = shot({ id: 'r', character: 'tess', characters: ['Tess'], action: 'Close-up: gloved hands lift a glowing blue bowl out of the kiln with long iron tongs. Cut to Tess, who leans in and bursts out laughing.', camera: 'The camera arcs slowly from behind her shoulder round to her face' })
const tess = film([scene([wheel, door, reveal])])

await ok('the real run’s split comes out of the rules: the wheel on H3, the kiln door on MAGI-2, the reveal on Seedance', () => {
  const sc = tess.scenes[0]
  const g = sc.shots.map((sh) => suggest(tess, sc, sh, { ready: all }))
  assert.deepEqual(g.map((x) => x.engine), ['h3', 'magi2', 'seedance'])
  assert.match(g[0].why, /one person.*MiniMax H3, free/)
  assert.match(g[1].why, /^a moving camera and action \(swings\): MAGI-2, about 12\.5 credits on Higgsfield plan$/)
  assert.match(g[2].why, /^2 cuts inside the shot, a moving camera and action \(lift\): Seedance 2\.5, about 35 credits on Higgsfield plan$/)
  assert.deepEqual(g[2].price, { credits: 35 })
})

await ok('lines, continuing takes and LTX films stay free, and say why', () => {
  const talk = shot({ speaker: 'TESS', line: 'Look at it.', camera: 'Tracking shot following her', action: 'She runs and jumps.' })
  const sc = scene([shot(), talk])
  assert.equal(suggest(film([sc]), sc, talk, { ready: all }).engine, 'h3')
  assert.match(suggest(film([sc]), sc, talk, { ready: all }).why, /^Tess speaks: MiniMax H3 keeps their face and voice, free$/)
  const cont = shot({ continues: true, camera: 'whip pan', action: 'She runs, jumps and spins.' })
  const sc2 = scene([shot(), cont])
  assert.equal(suggest(film([sc2]), sc2, cont, { ready: all }).engine, 'h3')
  const ltx = film([scene([shot({ action: 'A cat naps on a sofa.' })])], { video: 'ltx' })
  assert.equal(suggest(ltx, ltx.scenes[0], ltx.scenes[0].shots[0], { ready: all }).engine, 'ltx')
})

await ok('with no provider set up a busy shot stays on H3, naming what would suit it', () => {
  const sc = tess.scenes[0]
  const g = suggest(tess, sc, reveal, { ready: none })
  assert.equal(g.engine, 'h3')
  assert.equal(g.wanted, 'seedance')
  assert.match(g.why, /Seedance 2\.5 would suit it, but no provider for it is set up, so MiniMax H3, free/)
  // Comfy credits only: Seedance there, about $0.74 for 5 s
  const c = suggest(tess, sc, reveal, { ready: only('comfy') })
  assert.equal(c.payer, 'comfy')
  assert.deepEqual(c.price, { usd: 0.74 })
})

await ok('what a shot can use: continuing takes, lengths, providers, and LTX without characters', () => {
  const first = shot({ id: 'a' })
  const cont = shot({ id: 'b', continues: true })
  const sc = scene([first, cont])
  const f = film([sc])
  assert.match(canUse(f, sc, cont, 'magi2', 'plan').why, /MAGI-2 can’t continue a take/)
  assert.match(canUse(f, sc, cont, 'seedance', 'comfy').why, /only on your Higgsfield plan/)
  assert.equal(canUse(f, sc, cont, 'seedance', 'plan').ok, true)
  assert.match(canUse(f, sc, cont, 'ltx').why, /LTX 2\.5 can’t continue a take/)
  // the first shot of a scene can't carry on from anything, so its flag doesn't count
  assert.equal(canUse(f, sc, { ...first, continues: true }, 'magi2', 'plan').ok, true)
  assert.match(canUse(f, sc, shot({ seconds: 3 }), 'seedance', 'plan').why, /4 s or longer; this one is 3 s/)
  assert.match(canUse(f, sc, first, 'seedance', 'key').why, /doesn’t run on Higgsfield key/)
  assert.match(canUse(f, sc, first, 'magi2', 'plan', { ready: none }).why, /needs a provider: add Higgsfield plan or Comfy credits or Higgsfield key/)
  assert.match(canUse(f, sc, first, 'magi2', 'plan', { ready: only('comfy') }).why, /Higgsfield plan isn’t set up/)
  assert.match(canUse(f, sc, shot({ character: 'tess' }), 'ltx').warn, /keeps the person only through the shot’s sketch/)
  assert.equal(canUse(f, sc, first, 'nope').ok, false)
})

await ok('rough prices in each money', () => {
  assert.deepEqual(estimate('seedance', 'plan', 5), { credits: 35 })
  assert.deepEqual(estimate('magi2', 'plan', 5), { credits: 12.5 })
  assert.deepEqual(estimate('magi2', 'comfy', 5), { usd: 0.572 })
  assert.deepEqual(estimate('magi2', 'comfy', 2), { usd: 0.458 }, 'MAGI-2 makes 4 s at least')
  assert.equal(estimate('h3', null, 5), null)
})

await ok('Use suggestions: free picks always, paid ones only inside the film’s limit, a person’s pick never touched', () => {
  const sc = scene([wheel, door, reveal, { ...reveal, id: 'r2' }])
  const noLimit = film([sc])
  let r = applySuggestions(noLimit, { ready: only('plan') })
  assert.deepEqual(r.picks.map((x) => [x.shotId, x.video.engine]), [['w', 'h3']])
  assert.equal(r.held.length, 3)
  assert.match(r.held[0].why, /No spend limit for Higgsfield plan/)
  // 50 credits: MAGI-2 (12.5) and one Seedance (35) fit, the second Seedance doesn't
  r = applySuggestions(film([sc], { spend: { hfCredits: 50 } }), { ready: only('plan') })
  assert.deepEqual(r.picks.map((x) => [x.shotId, x.video.engine, x.video.payer, x.video.by]), [['w', 'h3', null, 'suggestion'], ['d', 'magi2', 'plan', 'suggestion'], ['r', 'seedance', 'plan', 'suggestion']])
  assert.deepEqual(r.held.map((x) => x.shotId), ['r2'])
  assert.match(r.held[0].why, /would go over this film’s Higgsfield plan limit/)
  assert.equal(r.spent.hfCredits, 47.5)
  // a pick the person made stays, and counts against the limit
  const mine = { ...door, video: { engine: 'seedance', payer: 'plan', by: 'person' } }
  r = applySuggestions(film([scene([wheel, mine, reveal])], { spend: { hfCredits: 50 } }), { ready: only('plan') })
  assert.ok(!r.picks.some((x) => x.shotId === 'd'))
  assert.deepEqual(r.held.map((x) => x.shotId), ['r'], 'the person’s Seedance (35) leaves no room for another 35')
})

await ok('a shot’s model, the model its prompt is written for, and the film’s mix', () => {
  const f = film([scene([wheel, { ...door, video: { engine: 'magi2', payer: 'comfy', by: 'person' } }, { ...reveal, video: { engine: 'ltx', by: 'suggestion' } }])])
  const [a, b, c] = f.scenes[0].shots
  assert.deepEqual(shotVideo(f, a), { engine: 'h3', payer: null, by: 'film' })
  assert.deepEqual(shotVideo(f, b), { engine: 'magi2', payer: 'comfy', by: 'person' })
  assert.equal(promptTarget(f, b), 'magi2', 'a paid pick is written in its own model’s way (F2)')
  assert.equal(promptTarget(f, c), 'ltx')
  assert.deepEqual(filmMix(f), { counts: { h3: 1, magi2: 1, ltx: 1 }, cost: { comfyUsd: 0.572 } })
  assert.equal(costWords({ comfyUsd: 0.572, hfCredits: 35 }), 'about $0.57 of Comfy credits + about 35 Higgsfield credits')
  assert.deepEqual(signals(f, f.scenes[0], c).cuts, 2)
})

await ok('the film service saves a pick, refuses one the shot can’t use, and Film it leaves paid picks for the queue', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-film-models-'))
  const sent = []
  let made = 0
  const studio = {
    characters: () => [],
    listJobs: () => [],
    refreshJob: async () => {},
    gpuBusy: async () => false,
    createProject: (name) => ({ id: `proj${++made}`, name }),
    getProject: (pid) => ({ id: pid, name: pid }),
    generatePreviews: async (input) => (sent.push(input), { id: `job${sent.length}` })
  }
  const films = new Productions({ dataDir: dir, studio: () => studio })
  let p = films.create({ name: 'First bowl', script: 'INT. POTTERY STUDIO - DAY\n\nTess works the wheel.\n' })
  const sc = p.scenes[0]
  for (const [i, s] of [wheel, door, reveal].entries()) p = films.editShot(p.id, sc.id, p.scenes[0].shots.at(-1)?.id || null, { add: true, action: s.action, camera: s.camera, prompt: `prompt ${i + 1}`, seconds: 5 })
  const ids = p.scenes[0].shots.map((s) => s.id)
  // a person's pick, a suggestion, and back to the film's model
  p = films.editShot(p.id, sc.id, ids[2], { video: { engine: 'seedance', payer: 'plan' } })
  assert.deepEqual(p.scenes[0].shots[2].video, { engine: 'seedance', payer: 'plan', by: 'person' })
  p = films.editShot(p.id, sc.id, ids[1], { video: { engine: 'ltx', payer: 'comfy', by: 'suggestion' } })
  assert.deepEqual(p.scenes[0].shots[1].video, { engine: 'ltx', payer: null, by: 'suggestion' }, 'a free model has no payer')
  assert.equal(films.writtenForOther(p, p.scenes[0].shots[1]), true, 'its H3 prompt is now for the other model')
  // continues: MAGI-2 refused, saying why; nothing saved
  p = films.editShot(p.id, sc.id, ids[1], { continues: true, video: null })
  assert.throws(() => films.editShot(p.id, sc.id, ids[1], { video: { engine: 'magi2', payer: 'plan' } }), /MAGI-2 can’t continue a take/)
  assert.equal(films.get(p.id).scenes[0].shots[1].video, undefined)
  films.editShot(p.id, sc.id, ids[1], { continues: false })
  // several at once, one of them impossible (3 s on Seedance)
  films.editShot(p.id, sc.id, ids[0], { seconds: 3 })
  const r = films.setVideos(p.id, [
    { sceneId: sc.id, shotId: ids[0], video: { engine: 'seedance', payer: 'plan', by: 'suggestion' } },
    { sceneId: sc.id, shotId: ids[1], video: { engine: 'magi2', payer: 'comfy', by: 'suggestion' } }
  ])
  assert.deepEqual(r.skipped.map((x) => x.shotId), [ids[0]])
  assert.match(r.skipped[0].why, /4 s or longer/)
  assert.deepEqual(r.film.scenes[0].shots[1].video, { engine: 'magi2', payer: 'comfy', by: 'suggestion' })
  // spend limits are kept in the film's settings; a blank one goes away
  p = films.update(p.id, { settings: { spend: { hfCredits: 50, comfyUsd: null, hfKeyUsd: '' } } })
  assert.deepEqual(p.settings.spend, { hfCredits: 50 })
  p = films.update(p.id, { settings: { spend: {} } })
  assert.equal(p.settings.spend, undefined)
  // Film it: the H3 shot films; the MAGI-2 and Seedance picks wait for the queue, and filming one alone says why
  const jobs = await films.renderScene(p.id, sc.id, { previews: 1 })
  assert.equal(jobs.length, 1)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].prompt.startsWith('prompt 1'), true)
  await assert.rejects(films.render(p.id, ids[2]), /picked for Seedance 2\.5, a paid model: film it from Film it in the IV Studio window, which shows its price/)
  assert.equal(sent.length, 1, 'nothing was sent for a paid pick')
  // an LTX pick films with LTX in an H3 film
  films.editShot(p.id, sc.id, ids[1], { video: { engine: 'ltx' } })
  films.setShotPrompt(p.id, sc.id, ids[1], 'An LTX paragraph.', 'written')
  await films.render(p.id, ids[1], { previews: 1 })
  assert.equal(sent[1].engine, 'ltx')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a shot keeps its own cinematography, and its prompt is written with it on top of the film’s look', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-film-cinema-'))
  const films = new Productions({ dataDir: dir, studio: () => ({ characters: () => [], listJobs: () => [] }) })
  let p = films.create({ name: 'Ad', script: 'INT. KITCHEN - DAY\n\nA cup on a table.\n' })
  const sc = p.scenes[0]
  p = films.editShot(p.id, sc.id, null, { add: true, action: 'A cup on a table.', seconds: 5 })
  const id = p.scenes[0].shots[0].id
  p = films.editShot(p.id, sc.id, id, { setups: [{ id: 'macro', label: 'Macro lens', snippet: 'Macro lens, shallow focus.' }, { id: 'x' }] })
  assert.deepEqual(p.scenes[0].shots[0].setups, [{ id: 'macro', label: 'Macro lens', snippet: 'Macro lens, shallow focus.' }], 'one without words is dropped')
  p = films.editShot(p.id, sc.id, id, { setups: [] })
  assert.equal(p.scenes[0].shots[0].setups, undefined)
  const src = fs.readFileSync(new URL('../src/service/productions.js', import.meta.url), 'utf8')
  assert.match(src, /Cinematography for this shot: \$\{sh\.setups\.map/)
  const ui = fs.readFileSync(new URL('../src/renderer/src/components/Projects.jsx', import.meta.url), 'utf8')
  assert.match(ui, /<CinemaPicker value=\{sh\.setups \|\| \[\]\}/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('each model has its own prompt rules: Seedance its guide, MAGI-2 its timed plan, HappyWan its own forms', () => {
  const sd = seedanceSystem({ seconds: 5 })
  assert.match(sd, /^You write prompts for ByteDance Seedance 2\.6 \/ 2\.5/)
  assert.ok(sd.includes(CORE_RULES))
  const mg = seedanceSystem({ seconds: 5, target: 'magi2', full: 'the Seedance guide' })
  assert.match(mg, /^You write prompts for Sand AI MAGI-2/)
  assert.ok(mg.includes(MAGI_RULES) && !mg.includes('the Seedance guide') && !mg.includes(CORE_RULES), 'never the Seedance guide')
  assert.match(MAGI_RULES, /timed plan/)
  assert.match(MAGI_RULES, /One continuous take, no cuts\./)
  const hw = seedanceSystem({ seconds: 8, target: 'happywan', full: 'the Seedance guide' })
  assert.match(hw, /^You write prompts for Alibaba HappyWan/)
  assert.ok(hw.includes(HAPPYWAN_RULES) && !hw.includes('the Seedance guide') && !hw.includes(MAGI_RULES), 'HappyWan gets its own rules')
  // first and last frames have no names on MAGI-2 and HappyWan; Seedance names them
  const frames = [{ tag: '@image1', kind: 'picture', what: 'the first frame' }]
  assert.ok(!/@image1: the first frame/.test(seedanceSystem({ mode: 'frames', target: 'happywan', labels: frames })))
  assert.match(seedanceSystem({ mode: 'frames', target: 'magi2', labels: frames }), /Never name them/)
  assert.match(seedanceSystem({ mode: 'frames', labels: frames }), /@image1: the first frame/)
  // Create's MAGI-2 and HappyWan shots get their own rules too
  assert.match(fs.readFileSync(new URL('../src/service/studio.js', import.meta.url), 'utf8'), /target: request\.engine === MAGI \? 'magi2' : request\.engine === HAPPYWAN \? 'happywan' : request\.engine === KLING \? 'kling45' : request\.engine === MUSE \? 'muse2' : 'seedance'/)
})

await ok('a film shot picked for Seedance or MAGI-2 is written for that model, with the face and place named, and the pictures kept', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-film-f2-'))
  const face = path.join(dir, 'tess.jpg')
  const room = path.join(dir, 'studio.jpg')
  fs.writeFileSync(face, 'jpg')
  fs.writeFileSync(room, 'jpg')
  const tess = { id: 'tess', name: 'Tess Marlow', picture: face }
  const studio = { characters: () => [tess], listJobs: () => [], gpuBusy: async () => false, resourcesDir: dir }
  const asked = []
  const films = new Productions({ dataDir: dir, studio: () => studio, writer: () => ({ engine: 'claude', model: 'opus' }) })
  films.seedWriter = async (a) => (asked.push(a), `${a.target} prompt: @image1 is the place. @image2 is Tess's face.`)
  let p = films.create({ name: 'First bowl', script: 'INT. POTTERY STUDIO - DAY\n\nTess works the wheel.\n' })
  p = films.update(p.id, { cast: [{ characterId: 'tess', as: 'Tess', outfit: 'a navy sweatshirt under a rust-orange apron' }], locations: [{ name: 'Pottery studio', description: 'Brick walls, shelves of bowls.', pictures: [room] }] })
  const sc = p.scenes[0]
  p = films.editShot(p.id, sc.id, null, { add: true, action: 'Close-up: gloved hands lift a glowing bowl. Cut to Tess laughing.', camera: 'The camera arcs round to her face', characters: ['Tess'], character: 'tess', seconds: 3, prompt: 'an H3 prompt' })
  const id = p.scenes[0].shots[0].id
  // 3 s is too short for Seedance: pick it at 5 s
  films.editShot(p.id, sc.id, id, { seconds: 5 })
  p = films.editShot(p.id, sc.id, id, { video: { engine: 'seedance', payer: 'plan' } })
  assert.equal(films.writtenForOther(p, p.scenes[0].shots[0]), true, 'its H3 prompt now needs writing for Seedance')
  const said = await films.writeShotPrompt(p.id, sc.id, id)
  assert.equal(said, "seedance prompt: @image1 is the place. @image2 is Tess's face.")
  const a = asked[0]
  assert.equal(a.target, 'seedance')
  assert.equal(a.engine, 'claude')
  assert.equal(a.model, 'opus')
  assert.equal(a.mode, 'reference')
  assert.equal(a.seconds, 5)
  assert.equal(a.face, face)
  assert.deepEqual(a.media, [{ kind: 'picture', file: room, what: 'the place: Pottery studio' }])
  // what the writer is told, in attach order: the place is the place, then the face (not "the person's picture")
  assert.deepEqual(referenceLabels(a).map((l) => [l.tag, l.what]), [['@image1', 'the place: Pottery studio'], ['@image2', "Tess's face (a portrait of them)"]])
  assert.match(seedanceSystem({ ...a, labels: referenceLabels(a) }), /@image1: the place: Pottery studio\n@image2: Tess's face/)
  assert.match(a.idea, /Tess wears a navy sweatshirt under a rust-orange apron, exactly the same as in every other shot/)
  assert.match(a.idea, /It is one shot: one continuous take unless the action says to cut\./)
  assert.doesNotMatch(a.idea, /\[Shot 1\]/)
  let sh = films.get(p.id).scenes[0].shots[0]
  assert.equal(sh.promptFor, 'seedance')
  assert.deepEqual(sh.promptRefs.map((r) => [r.tag, r.what]), [['@image1', 'the place: Pottery studio'], ['@image2', "Tess's face (a portrait of them)"]])
  assert.equal(films.writtenForOther(films.get(p.id), sh), false)
  assert.equal(sh.history[0].prompt, 'an H3 prompt', 'the H3 prompt is kept in its history')
  // MAGI-2: its own rules, one continuous take
  films.editShot(p.id, sc.id, id, { video: { engine: 'magi2', payer: 'plan' } })
  await films.writeShotPrompt(p.id, sc.id, id)
  assert.equal(asked[1].target, 'magi2')
  assert.match(asked[1].idea, /It is one continuous take with no cuts\./)
  sh = films.get(p.id).scenes[0].shots[0]
  assert.equal(sh.promptFor, 'magi2')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the window and the agents: the board saves picks in one go, and the MCP server can’t change them', () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')
  const projects = read('../src/renderer/src/components/Projects.jsx')
  assert.match(projects, /P\(\)\.setVideos\(v\.id, r\.picks\)/)
  assert.match(projects, /<ModelBadge v=\{v\} sh=\{sh\} \/>/)
  assert.match(read('../src/preload/index.js'), /setVideos: call\('productions:setVideos'\)/)
  assert.match(read('../src/main/index.js'), /handle\('productions:setVideos'/)
  assert.doesNotMatch(read('../src/mcp/server.js'), /setVideos|video: z\.object/)
})

await ok('Kling 4.5 and Muse Video 2 in Film: picked like the others, priced, written in their own forms, not for a shot that carries on', () => {
  const sh = shot({ seconds: 5 })
  const f = film([scene([sh])])
  assert.equal(canUse(f, f.scenes[0], sh, 'kling45', 'plan').ok, true)
  assert.equal(canUse(f, f.scenes[0], sh, 'muse2', 'fal').ok, true)
  assert.deepEqual(estimate('kling45', 'plan', 5), { credits: 12.5 })
  assert.deepEqual(estimate('muse2', 'plan', 5), { credits: 5 })
  assert.deepEqual(estimate('muse2', 'fal', 5), { usd: 0.4 })
  const on = film([scene([shot({ id: 'a' }), shot({ id: 'b', continues: true })])])
  assert.match(canUse(on, on.scenes[0], on.scenes[0].shots[1], 'muse2', 'plan').why, /can’t continue a take with Muse Video 2/)
  const k = shot({ video: { engine: 'kling45', payer: 'plan' } })
  assert.equal(promptTarget(film([scene([k])]), k), 'kling45')
  const sys = seedanceSystem({ target: 'muse2', mode: 'text' })
  assert.match(sys, /Muse Video 2/)
  assert.match(seedanceSystem({ target: 'kling45', mode: 'text' }), /Kling 4\.5/)
})

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
