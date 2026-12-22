// Each model gets prompts in its own maker's form (2026-12-08): the video writers follow each model's own guide, the
// references go out with each provider's own names, every picture model has a guide, and Nano Banana 3 runs on the
// Higgsfield plan or Comfy credits only with the person's OK to the price.
//   node test/model-prompts.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { providerTags, lintSeedance, noDashes, quotedWords, missingWords, requote } from '../src/service/seedlint.js'
import { seedanceSystem, MAGI_RULES, HAPPYWAN_RULES, CORE_RULES } from '../src/service/seedwriter.js'
import { LTX_WRITER_RULES, ltxProblems } from '../src/service/ltx.js'
import { GUIDED, guideFile, imageSystem, loadImageGuide, refName } from '../src/service/imagewriter.js'
import { FAL_FAMILIES, falPictureRequests } from '../src/service/fal.js'
import { NB3_HF, NB3_NODE, nb3CliParams, nb3Families, nb3Graph } from '../src/service/nanobanana3.js'
import { Images } from '../src/service/images.js'

let passed = 0
let failed = 0
async function ok(name, fn) {
  try {
    await fn()
    passed++
    console.log(`ok   ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.stack || err.message}`)
  }
}
const resources = path.resolve('resources')

// ---------- what the writers hand back ----------
await ok('long dashes from a writer become commas, and 6–8 becomes 6-8', () => {
  assert.equal(noDashes("He shouts \"Hold her steady!\" — the camera stays low."), 'He shouts "Hold her steady!", the camera stays low.')
  assert.equal(noDashes('OPEN LATE — FRIDAYS'), 'OPEN LATE, FRIDAYS')
  assert.equal(noDashes('6–8 seconds'), '6-8 seconds')
  assert.equal(noDashes('the end —.'), 'the end.')
  assert.equal(noDashes('plain words, no dash'), 'plain words, no dash')
})

// ---------- the names each provider reads ----------
await ok('references go out the way each provider names them: @Image1, @Image 1 or Image 1', () => {
  const p = '@image1 is the room. @image2 walks in. @video1 sets the motion, @audio1 the voice. @image12 too.'
  assert.equal(providerTags(p, 'at'), '@Image1 is the room. @Image2 walks in. @Video1 sets the motion, @Audio1 the voice. @Image12 too.')
  assert.equal(providerTags(p, 'at-space'), '@Image 1 is the room. @Image 2 walks in. @Video 1 sets the motion, @Audio 1 the voice. @Image 12 too.')
  assert.equal(providerTags(p, 'plain'), 'Image 1 is the room. Image 2 walks in. Video 1 sets the motion, Audio 1 the voice. Image 12 too.')
  assert.equal(providerTags('email me@imagery.com', 'at'), 'email me@imagery.com', 'only reference names change')
})

// ---------- the video writers ----------
await ok('the prompt check names the model it checks, and frames on MAGI-2 or HappyWan name no picture', () => {
  const m = lintSeedance('@image1 opens on a kitchen. She turns.', { mode: 'frames', seconds: 6, refs: { pictures: 2 }, model: 'magi2' })
  assert.ok(m.some((x) => x.code === 'frame-named'), JSON.stringify(m))
  const h = lintSeedance('A kitchen at dawn. She turns to the window.', { mode: 'frames', seconds: 6, refs: { pictures: 2 }, model: 'happywan' })
  assert.ok(!h.some((x) => x.code === 'frame-named'))
  const words = lintSeedance('', { model: 'magi2' }).map((x) => x.message).join(' ')
  assert.ok(!/Seedance/.test(words), words)
})

await ok('each video model gets its own rules: Seedance, MAGI-2 and HappyWan', () => {
  const sd = seedanceSystem({ mode: 'text', seconds: 8, target: 'seedance', full: 'FULL GUIDE' })
  assert.ok(sd.includes('FULL GUIDE'), 'Seedance gets its whole guide')
  assert.ok(seedanceSystem({ seconds: 8 }).includes(CORE_RULES.slice(0, 60)), 'or its core rules without one')
  const mg = seedanceSystem({ mode: 'text', seconds: 8, target: 'magi2', full: 'FULL GUIDE' })
  assert.ok(mg.includes(MAGI_RULES.slice(0, 60)), 'MAGI-2 rules')
  assert.ok(!mg.includes('FULL GUIDE'), 'not the Seedance guide')
  assert.match(mg, /0 to 8 seconds/)
  const hw = seedanceSystem({ mode: 'reference', seconds: 10, target: 'happywan', labels: ['@image1 the room'] })
  assert.ok(hw.includes(HAPPYWAN_RULES.slice(0, 60)), 'HappyWan rules')
  assert.match(hw, /0 to 10 seconds/)
  assert.match(MAGI_RULES, /timeline|timed/i)
  assert.match(MAGI_RULES, /music/i)
  assert.match(HAPPYWAN_RULES, /No dialogue|No background music|One continuous shot/)
  for (const r of [MAGI_RULES, HAPPYWAN_RULES, LTX_WRITER_RULES]) assert.ok(!/[—–]/.test(r), 'no em or en dashes')
})

await ok('LTX 2.5 rules follow Lightricks: one paragraph, the camera stated, sound where it happens', () => {
  assert.match(LTX_WRITER_RULES, /paragraph/i)
  assert.match(LTX_WRITER_RULES, /camera/i)
  assert.match(LTX_WRITER_RULES, /sound|hear/i)
})

// ---------- the picture writers ----------
await ok('every picture model on every provider has a guide the writer loads', () => {
  const ids = [...FAL_FAMILIES.map((f) => f.id), ...nb3Families({ plan: true, comfyKey: true, comfyNode: true }).map((f) => f.id)]
  for (const id of ids) {
    assert.ok(GUIDED.includes(id), `${id} is guided`)
    const g = loadImageGuide(resources, id)
    assert.ok(g.length > 1500 && !/^Source:/m.test(g), `${id}: ${guideFile(id)}`)
  }
  assert.equal(guideFile('hf-nano-banana-3'), guideFile('fal-nano-banana'), 'both Nano Bananas read Google’s guide')
  assert.equal(guideFile('fal-gpt-image'), 'chatgpt.md')
})

await ok('edits name the pictures the way each maker’s guide does', () => {
  assert.equal(refName('fal-nano-banana-3', 1), 'the first image')
  assert.equal(refName('comfy-nano-banana-3', 14), 'the fourteenth image')
  assert.equal(refName('fal-seedream', 2), 'Image 2')
  assert.equal(refName('fal-flux3', 2), 'image 2')
  const one = imageSystem({ family: 'hf-nano-banana-3', mode: 'edit', refs: 1, guide: 'g' })
  assert.ok(one.includes('"the image", with no number or tag'))
  const three = imageSystem({ family: 'fal-nano-banana-3', mode: 'edit', refs: 3, guide: 'g' })
  assert.ok(three.includes('the first image, the second image, the third image'))
  const gpt = imageSystem({ family: 'fal-gpt-image', guide: 'g' })
  assert.match(gpt, /fal\.ai key, not their ChatGPT plan/)
  assert.match(gpt, /GPT Image 2\.6/)
})

// ---------- Nano Banana 3 ----------
await ok('Nano Banana 3 is listed only on the providers that are set up', () => {
  assert.deepEqual(nb3Families(), [])
  assert.deepEqual(nb3Families({ plan: true }).map((f) => [f.id, f.engine, f.ready]), [['hf-nano-banana-3', 'hfplan', true]])
  const c = nb3Families({ comfyKey: true })
  assert.deepEqual(c.map((f) => [f.id, f.engine, f.ready, f.edit]), [['comfy-nano-banana-3', 'comfyapi', false, false]])
  assert.match(c[0].missing[0], /update ComfyUI/)
  assert.equal(nb3Families({ comfyKey: true, comfyNode: true })[0].ready, true)
  const fal = FAL_FAMILIES.find((f) => f.id === 'fal-nano-banana-3')
  assert.equal(fal.generate, 'google/nano-banana-3')
  assert.equal(fal.maxRefs, 14)
})

await ok('Nano Banana 3 on fal: 1K, an opaque background, the shape asked for', () => {
  const fal = FAL_FAMILIES.find((f) => f.id === 'fal-nano-banana-3')
  const [r] = falPictureRequests(fal, { prompt: 'A lighthouse at dusk', aspect: '16:9', count: 2 })
  assert.equal(r.input.background, 'opaque')
  assert.equal(r.input.resolution, '1K')
  assert.equal(r.input.aspect_ratio, '16:9')
  assert.equal(r.input.num_images, 2)
})

await ok('Nano Banana 3 on the Higgsfield plan: the CLI’s own words, every reference by file', () => {
  const a = nb3CliParams({ prompt: 'Put the first image on the shelf.', aspect: '4:5', refs: ['a.png', 'b.png'] })
  assert.deepEqual(a, ['--prompt', 'Put the first image on the shelf.', '--aspect-ratio', '4:5', '--resolution', '1k', '--background', 'opaque', '--output-format', 'png', '--image-references', 'a.png', '--image-references', 'b.png'])
  assert.equal(nb3CliParams({ prompt: 'x', aspect: '7:3' })[3], '1:1', 'a shape it doesn’t take falls back to square')
})

await ok('Nano Banana 3 on Comfy credits: ComfyUI’s own node, one per picture, references wired in order', () => {
  const g = nb3Graph({ prompt: 'Combine them.', aspect: '9:16', count: 2, staged: ['r1.png', 'r2.png'], prefix: 'ivs' })
  const nodes = Object.values(g).filter((n) => n.class_type === NB3_NODE)
  assert.equal(nodes.length, 2)
  for (const n of nodes) {
    assert.equal(n.inputs.prompt, 'Combine them.')
    assert.equal(n.inputs.resolution, '1K')
    assert.equal(n.inputs['resolution.aspect_ratio'], '9:16')
    assert.equal(n.inputs.background, 'opaque')
    assert.equal(n.inputs.response_modalities, 'IMAGE')
    assert.deepEqual(n.inputs['images.image_1'], ['ref1', 0])
    assert.deepEqual(n.inputs['images.image_2'], ['ref2', 0])
  }
  assert.equal(Object.values(g).filter((n) => n.class_type === 'SaveImage').length, 2)
  assert.equal(Object.values(nb3Graph({ prompt: 'x', count: 9 })).filter((n) => n.class_type === NB3_NODE).length, 4, 'four at most')
})

await ok('Nano Banana 3 never spends without the person’s OK to the price', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-nb3-'))
  const sent = []
  const cli = {
    cost: async (params, model) => (assert.equal(model, NB3_HF), 1.25),
    create: async (params, model) => (sent.push({ params, model }), 'job1'),
    get: async () => ({ status: 'failed', error: 'stand-in' })
  }
  const studio = { higgsfieldPlan: () => cli, partnerKey: () => null, comfy: {} }
  const images = new Images({ studio, dataDir })
  await assert.rejects(images.create({ model: 'hf-nano-banana-3', prompt: 'A red kite', count: 2 }), (e) => e.code === 'spend_not_approved' && e.price.credits === 2.5)
  await assert.rejects(images.create({ model: 'hf-nano-banana-3', prompt: 'A red kite', count: 2, spend: { approvedCredits: 1.25 } }), (e) => e.code === 'spend_not_approved')
  assert.equal(sent.length, 0, 'nothing sent before the OK')
  const rec = await images.create({ model: 'hf-nano-banana-3', prompt: 'A red kite', count: 1, spend: { approvedCredits: 1.25 } })
  assert.equal(rec.engine, 'hfplan')
  assert.deepEqual(rec.cost, { credits: 1.25, provider: 'higgsfield-plan' })
  // Comfy credits with no Comfy.org key: refused before anything is built
  await assert.rejects(images.create({ model: 'comfy-nano-banana-3', prompt: 'A red kite', spend: { approvedUsd: 1 } }))
  await new Promise((r) => setTimeout(r, 100))
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('the spoken words stay as given: dropped ones are caught, single quotes become double, LTX names are caught', () => {
  const idea = 'Tess pulls on heavy gloves, opens the hot kiln in her pottery studio and says "It survived."'
  assert.deepEqual(quotedWords(idea), ['It survived.'])
  assert.deepEqual(missingWords('She opens the kiln.', idea), ['It survived.'])
  assert.deepEqual(missingWords('she says quietly, "It survived," and smiles', idea), [], 'punctuation and case do not count')
  assert.equal(requote("and says 'It survived.' then", idea), 'and says "It survived." then')
  assert.equal(requote("she's sure it's 'It survived,' ok", idea), `she's sure it's "It survived," ok`, 'apostrophes are left alone')
  // a small local writer's real answer (2026-12-08): a name LTX can't know, and the words in single quotes
  const local = requote("Wide shot of Tess, late twenties, standing before a kiln, and says 'It survived.'", idea)
  const found = ltxProblems(local, idea)
  assert.equal(found.length, 1, JSON.stringify(found))
  assert.match(found[0], /"Tess" may be a person's name/)
  assert.deepEqual(ltxProblems('Live action, a medium shot of a woman at a kiln. She says quietly, "It survived," with no music.', idea), [])
  assert.equal(ltxProblems('One line.\nTwo lines.', 'A potter opens a kiln.').length, 1, 'more than one paragraph')
  assert.deepEqual(ltxProblems('A woman opens a kiln.', 'A potter opens a kiln.'), [], 'no quoted words, no names: nothing to fix')
})

console.log(failed ? `${failed} of ${passed + failed} failed` : `${passed} of ${passed} passed`)
process.exit(failed ? 1 : 0)
