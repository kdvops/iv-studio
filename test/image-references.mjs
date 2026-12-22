// Edit / Reference on the Images page (imagerefs.js, 2026-12-13): Reference makes a NEW picture from every picture
// added, in the shape and size picked, never picture 1's. Checks the request each family gets in Reference against
// Edit (ComfyUI graphs, fal.ai inputs, ChatGPT's instruction, Nano Banana 3's aspect), the reference limits, the
// writer's naming per model with a stand-in writer, the cards and size kept on the set (Use these settings and
// Re-roll read them), the Library's facts, and make_image's mode and roles. No renders, nothing spent, nothing sent.
//   node test/image-references.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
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
    console.log('FAIL', name, '-', String(err.stack || err.message).replace(/\s+/g, ' ').slice(0, 700))
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-imgref-'))
process.env.IV_STUDIO_DATA = path.join(tmp, 'data')
process.env.IV_STUDIO_USER_DATA = path.join(tmp, 'user')
fs.mkdirSync(process.env.IV_STUDIO_DATA, { recursive: true })
fs.mkdirSync(process.env.IV_STUDIO_USER_DATA, { recursive: true })

const { IMAGE_FAMILIES, Images, imageGraph, imageSize } = await import('../src/service/images.js')
const { FAL_FAMILIES, falPicturePrice, falPictureRequests } = await import('../src/service/fal.js')
const { codexImagePrompt } = await import('../src/service/codeximages.js')
const { nb3CliParams, nb3Graph } = await import('../src/service/nanobanana3.js')
const { QUICK_ROLES, REFERENCE_FAMILIES, REFERENCE_NO, cardsFor, maxRefsFor, picturePrice, referenceIdea, referenceLine, saysSomething, withReference } = await import('../src/service/imagerefs.js')
const { imageSystem, refName, referenceLines, writeImagePrompt } = await import('../src/service/imagewriter.js')
const { pictureFacts } = await import('../src/service/libraryfacts.js')
const { setOllamaSource, DEFAULT_LOCAL_MODEL } = await import('../src/service/prompter.js')

const byType = (g, t) => Object.values(g).filter((x) => x.class_type === t)
const base = { unet: 'm.safetensors', te: 't.safetensors', vae: 'v.safetensors', prompt: 'p', seed: 1, steps: 8, cfg: 1, prefix: 'iv_studio/images/t' }
const W = 1376
const H = 768 // imageSize('16:9', 1)

// ---------- the families ----------
await ok('every family is either listed for Reference or says on its tile why not', () => {
  const ids = [...IMAGE_FAMILIES.map((f) => f.id), 'chatgpt', ...FAL_FAMILIES.map((f) => f.id), 'hf-nano-banana-3', 'comfy-nano-banana-3']
  for (const id of new Set(ids)) assert.ok(REFERENCE_FAMILIES[id] || REFERENCE_NO[id], `${id} is in neither list`)
  for (const id of Object.keys(REFERENCE_FAMILIES)) assert.ok(!REFERENCE_NO[id], `${id} in both`)
  assert.deepEqual(Object.keys(REFERENCE_NO).sort(), ['fal-ideogram', 'h3', 'moss', 'sdxl', 'zimage'])
})

await ok('withReference: ready only where Edit is ready, with its limit; the others carry their note', () => {
  const ready = withReference({ id: 'qwen21', label: 'Qwen Image 2.1', ready: true, edit: true, maxRefs: 3 })
  assert.equal(ready.reference, true)
  assert.equal(ready.referenceMax, 3)
  const noEdit = withReference({ id: 'krea2', label: 'Krea 2', ready: true, edit: false, editNote: 'Krea 2 edits need the Identity Edit LoRA.' })
  assert.equal(noEdit.reference, false)
  assert.equal(noEdit.canReference, true)
  assert.match(noEdit.referenceNote, /Identity Edit LoRA/)
  const words = withReference({ id: 'zimage', label: 'Z-Image Turbo', ready: true, edit: false })
  assert.equal(words.reference, false)
  assert.equal(words.canReference, false)
  assert.match(words.referenceNote, /words only/)
})

await ok('limits per model in each mode: Krea 2 edits 1 but takes 2 references; H3 Image 16; ChatGPT 4', () => {
  assert.equal(maxRefsFor({ id: 'krea2', maxRefs: 1, referenceMax: 2 }, 'edit'), 1)
  assert.equal(maxRefsFor({ id: 'krea2', maxRefs: 1, referenceMax: 2 }, 'reference'), 2)
  assert.equal(maxRefsFor({ id: 'h3image' }, 'reference'), 16)
  assert.equal(maxRefsFor({ id: 'chatgpt' }, 'reference'), 4)
  assert.equal(maxRefsFor({ id: 'fal-gpt-image' }, 'reference'), 16)
  assert.equal(maxRefsFor({ id: 'fal-seedream' }, 'reference'), 10)
})

// ---------- the ComfyUI graphs: Edit follows picture 1, Reference takes the size asked for ----------
await ok('Flux.2: Reference is an empty latent at the chosen size with every reference latent; Edit is too (it always was)', () => {
  const g = imageGraph({ ...base, family: 'flux2', mode: 'reference', width: W, height: H, refs: ['a.png', 'b.png', 'c.png', 'd.png'] })
  const lat = byType(g, 'EmptyFlux2LatentImage')[0]?.inputs
  assert.equal(lat.width, W)
  assert.equal(lat.height, H)
  assert.equal(byType(g, 'ReferenceLatent').length, 8, 'each of the four on both the prompt and the negative')
  assert.equal(byType(g, 'LoadImage').length, 4)
})

await ok('Flux 3: Reference uses an empty latent at the chosen size; Edit takes ReferenceMultiLatent’s own (picture 1’s)', () => {
  const ref = imageGraph({ ...base, family: 'flux3', mode: 'reference', width: W, height: H, refs: ['a.png', 'b.png', 'c.png'] })
  const lat = byType(ref, 'EmptyFlux2LatentImage')[0]?.inputs
  assert.deepEqual([lat.width, lat.height], [W, H])
  assert.equal(Object.keys(byType(ref, 'ReferenceMultiLatent')[0].inputs).filter((k) => k.startsWith('images.')).length, 3)
  const edit = imageGraph({ ...base, family: 'flux3', mode: 'edit', width: W, height: H, refs: ['a.png'] })
  assert.equal(byType(edit, 'EmptyFlux2LatentImage').length, 0)
})

await ok('Qwen Image 2.1: Reference is an empty latent at the chosen size; Edit keeps the encoder’s latent (picture 1’s shape)', () => {
  const ref = imageGraph({ ...base, family: 'qwen21', mode: 'reference', width: W, height: H, refs: ['a.png', 'b.png', 'c.png'], megapixels: 1 })
  const lat = byType(ref, 'EmptyLatentImage')[0]?.inputs
  assert.deepEqual([lat.width, lat.height], [W, H])
  const enc = byType(ref, 'TextEncodeQwenImage21')[0].inputs
  assert.ok(['images.image_1', 'images.image_2', 'images.image_3'].every((k) => Array.isArray(enc[k])))
  const edit = imageGraph({ ...base, family: 'qwen21', mode: 'edit', width: W, height: H, refs: ['a.png', 'b.png'], megapixels: 1 })
  assert.equal(byType(edit, 'EmptyLatentImage').length, 0)
})

await ok('MiniMax H3 Image: Reference conditions at the chosen size; Edit reads picture 1’s size', () => {
  const ref = imageGraph({ ...base, family: 'h3image', mode: 'reference', width: 2720, height: 1536, refs: ['a.png', 'b.png', 'c.png', 'd.png'], megapixels: 4 })
  const c = byType(ref, 'MiniMaxH3ImageConditioning')[0].inputs
  assert.deepEqual([c.width, c.height], [2720, 1536])
  assert.equal(byType(ref, 'GetImageSize').length, 0)
  assert.ok(['images.image_1', 'images.image_4'].every((k) => Array.isArray(c[k])))
  const edit = imageGraph({ ...base, family: 'h3image', mode: 'edit', width: 2720, height: 1536, refs: ['a.png'], megapixels: 4 })
  assert.equal(byType(edit, 'GetImageSize').length, 1)
})

await ok('Krea 2: Reference targets an empty latent at the chosen size, the second picture on the _b inputs; Edit targets picture 1’s size', () => {
  const ref = imageGraph({ ...base, family: 'krea2', mode: 'reference', width: W, height: H, refs: ['place.png', 'person.png'], megapixels: 1, editLora: 'krea2_identity_edit.safetensors' })
  const t = byType(ref, 'EmptySD3LatentImage')[0].inputs
  assert.deepEqual([t.width, t.height], [W, H])
  const patch = byType(ref, 'Krea2EditModelPatch')[0].inputs
  assert.ok(Array.isArray(patch.source_latent_b) && Array.isArray(patch.source_image_b))
  assert.equal(patch.fit_mode, 'fit')
  assert.ok(byType(ref, 'Krea2EditGroundedEncode').every((e) => Array.isArray(e.inputs.image_b)))
  assert.equal(byType(ref, 'GetImageSize').length, 0)
  const one = imageGraph({ ...base, family: 'krea2', mode: 'reference', width: W, height: H, refs: ['person.png'], megapixels: 1, editLora: 'k.safetensors' })
  assert.equal(byType(one, 'Krea2EditModelPatch')[0].inputs.source_latent_b, undefined)
  const edit = imageGraph({ ...base, family: 'krea2', mode: 'edit', width: W, height: H, refs: ['a.png', 'b.png'], megapixels: 1, editLora: 'k.safetensors' })
  assert.equal(byType(edit, 'GetImageSize').length, 1)
  assert.equal(byType(edit, 'Krea2EditModelPatch')[0].inputs.source_latent_b, undefined, 'Edit stays one picture')
})

// ---------- create() with a stand-in ComfyUI: what is queued, and what the set keeps ----------
const png = (name, w, h) => {
  const f = path.join(tmp, name)
  spawnSync(ffmpegStatic.ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=gray:s=${w}x${h}`, '-frames:v', '1', f], { windowsHide: true })
  return f
}
const portrait = png('portrait.png', 320, 480)
const refs = [portrait, png('jacket.png', 300, 300), png('room.png', 480, 320), png('look.png', 400, 300)]
const sent = []
const fakeStudio = { comfy: { upload: async (p) => path.basename(p) }, createProject: () => ({ id: 'p1' }), submitGraph: async (j) => (sent.push(j.graph), { id: `j${sent.length}`, status: 'queued' }) }
const imgs = new Images({ studio: fakeStudio, dataDir: process.env.IV_STUDIO_DATA })
const fam = (id, label, model, extra = {}) => withReference({ id, label, models: [model], ready: true, edit: true, missing: [], te: 't.safetensors', vae: 'v.safetensors', ...extra })
imgs.status = async () => ({ families: [fam('qwen21', 'Qwen Image 2.1', 'qwen.safetensors', { maxRefs: 3 }), fam('flux2', 'Flux.2 Klein 9B', 'flux2.safetensors', { maxRefs: 6 }), fam('krea2', 'Krea 2', 'krea.safetensors', { maxRefs: 1, editLora: 'k.safetensors' }), withReference({ id: 'zimage', label: 'Z-Image Turbo', models: ['z.safetensors'], ready: true, edit: false, missing: [] })] })

let made
await ok('create: Reference with a portrait picture 1 queues the 16:9 size picked, and keeps the cards in order', async () => {
  made = await imgs.create({ mode: 'reference', model: 'flux2.safetensors', prompt: 'the woman from image 1 wearing the jacket from image 2, in the room from image 3, in the look of image 4', aspect: '16:9', megapixels: 1, count: 1, seed: 42, refs, cards: [{ name: 'Maya', role: 'person', does: 'sits by the window' }, 'object', { role: 'place' }, 'style'] })
  const lat = byType(sent.at(-1), 'EmptyFlux2LatentImage')[0].inputs
  assert.deepEqual([lat.width, lat.height], [W, H])
  assert.equal(made.mode, 'reference')
  assert.deepEqual([made.width, made.height, made.aspect, made.megapixels], [W, H, '16:9', 1])
  assert.deepEqual(made.refs, refs)
  assert.deepEqual(made.cards, [{ name: 'Maya', role: 'person', does: 'sits by the window' }, { name: '', role: 'object', does: '' }, { name: '', role: 'place', does: '' }, { name: '', role: 'style', does: '' }])
})

await ok('the saved set reads back the same (what Use these settings and Re-roll bring back)', () => {
  const again = new Images({ studio: fakeStudio, dataDir: process.env.IV_STUDIO_DATA }).all().find((r) => r.id === made.id)
  for (const k of ['mode', 'family', 'model', 'prompt', 'aspect', 'megapixels', 'seed', 'width', 'height']) assert.deepEqual(again[k], made[k], k)
  assert.deepEqual(again.refs, made.refs)
  assert.deepEqual(again.cards, made.cards)
})

await ok('create: Edit still follows picture 1 (no width or height kept, no empty latent for Qwen)', async () => {
  const r = await imgs.create({ mode: 'edit', model: 'qwen.safetensors', prompt: 'make it night', aspect: '16:9', refs: refs.slice(0, 2), seed: 1 })
  assert.equal(r.width, null)
  assert.equal(byType(sent.at(-1), 'EmptyLatentImage').length, 0)
  assert.equal(r.cards, undefined)
})

await ok('create: the limits and the models that can’t, in plain words', async () => {
  await assert.rejects(imgs.create({ mode: 'reference', model: 'qwen.safetensors', prompt: 'x', refs }), /Qwen Image 2.1 takes up to 3 references/)
  await assert.rejects(imgs.create({ mode: 'reference', model: 'krea.safetensors', prompt: 'x', refs: refs.slice(0, 3) }), /Krea 2 takes up to 2 references/)
  await assert.rejects(imgs.create({ mode: 'reference', model: 'z.safetensors', prompt: 'x', refs: refs.slice(0, 1) }), /words only/)
  await assert.rejects(imgs.create({ mode: 'reference', model: 'flux2.safetensors', prompt: 'x', refs: [] }), /Add the pictures to make it from/)
  await assert.rejects(imgs.create({ mode: 'reference', model: 'flux2.safetensors', prompt: ' ', refs }), /Describe the new picture first/)
  await assert.rejects(imgs.create({ mode: 'paint', model: 'flux2.safetensors', prompt: 'x' }), /generate, edit or reference/)
})

await ok('create: Krea 2 Reference stays at 2 MP or under and queues two pictures at the size picked', async () => {
  const r = await imgs.create({ mode: 'reference', model: 'krea.safetensors', prompt: 'x', aspect: '9:16', megapixels: 4, refs: refs.slice(0, 2), seed: 3 })
  assert.equal(r.megapixels, 2)
  const t = byType(sent.at(-1), 'EmptySD3LatentImage')[0].inputs
  assert.deepEqual({ width: t.width, height: t.height }, imageSize('9:16', 2))
  assert.equal(byType(sent.at(-1), 'LoadImage').length, 2)
})

// ---------- the paid and plan routes ----------
const falOf = (id) => FAL_FAMILIES.find((f) => f.id === id)
await ok('fal.ai aspect models: Reference sends the shape picked, Edit sends auto (it follows the pictures)', () => {
  for (const id of ['fal-nano-banana', 'fal-nano-banana-3', 'fal-flux3']) {
    const f = falOf(id)
    if (!f) continue
    const [ref] = falPictureRequests(f, { mode: 'reference', prompt: 'x', aspect: '16:9', refUrls: ['u1', 'u2', 'u3'] })
    assert.equal(ref.input.aspect_ratio, '16:9', id)
    assert.deepEqual(ref.input.image_urls, ['u1', 'u2', 'u3'])
    assert.equal(ref.endpoint, f.edit)
    const [ed] = falPictureRequests(f, { mode: 'edit', prompt: 'x', aspect: '16:9', refUrls: ['u1'] })
    assert.equal(ed.input.aspect_ratio, 'auto', id)
  }
})

await ok('fal.ai size models: Reference sends width and height in the shape picked (Seedream ~4 MP, GPT Image ~1 MP); Edit sends none', () => {
  const sd = falPictureRequests(falOf('fal-seedream'), { mode: 'reference', prompt: 'x', aspect: '16:9', refUrls: ['a', 'b'] })[0].input.image_size
  assert.ok(sd.width > sd.height && Math.abs(sd.width / sd.height - 16 / 9) < 0.03, JSON.stringify(sd))
  assert.ok(sd.width * sd.height >= 921600 && sd.width * sd.height <= 8294400, 'inside Seedream’s range')
  const gi = falPictureRequests(falOf('fal-gpt-image'), { mode: 'reference', prompt: 'x', aspect: '9:16', refUrls: ['a'] })[0].input.image_size
  assert.ok(gi.height > gi.width && Math.abs(gi.width * gi.height - 1048576) < 80000, JSON.stringify(gi))
  assert.equal(falPictureRequests(falOf('fal-seedream'), { mode: 'edit', prompt: 'x', aspect: '16:9', refUrls: ['a'] })[0].input.image_size, undefined)
  assert.equal(falPictureRequests(falOf('fal-seedream'), { mode: 'generate', prompt: 'x', aspect: '16:9' })[0].input.image_urls, undefined)
})

await ok('prices: Reference pays like Edit, per reference where the model charges for them', () => {
  const f = { price: 0.04, editPrice: 0.05, editPerRef: 0.01 }
  assert.deepEqual(picturePrice(f, { mode: 'reference', count: 2, refs: 3 }), { usd: 0.16, perPicture: 0.08, about: false })
  assert.equal(picturePrice(f, { mode: 'generate', count: 2, refs: 3 }).usd, 0.08)
  for (const g of FAL_FAMILIES) assert.deepEqual(falPicturePrice(g, { mode: 'reference', count: 1, refs: 2 }), falPicturePrice(g, { mode: 'edit', count: 1, refs: 2 }), g.id)
})

await ok('ChatGPT: Reference asks for one NEW picture in the shape picked from every picture; Edit still changes picture 1', () => {
  const r = codexImagePrompt({ mode: 'reference', prompt: 'the woman from image 1 in the room from image 2', aspect: '16:9', refs: 2 })
  assert.match(r, /create exactly ONE new image/)
  assert.match(r, /not an edit of the first one/)
  assert.match(r, /image 1, image 2/)
  assert.doesNotMatch(r, /picture 1 is the one to change/)
  assert.notEqual(r, codexImagePrompt({ mode: 'reference', prompt: 'x', aspect: '9:16', refs: 2 }).replace('x', 'the woman from image 1 in the room from image 2'))
  assert.match(codexImagePrompt({ mode: 'edit', prompt: 'x', refs: 2 }), /picture 1 is the one to change/)
})

await ok('Nano Banana 3 on the Higgsfield plan and on Comfy credits: the aspect picked and every reference', () => {
  const a = nb3CliParams({ prompt: 'x', aspect: '16:9', refs: ['a.png', 'b.png', 'c.png'] })
  assert.equal(a[a.indexOf('--aspect-ratio') + 1], '16:9')
  assert.equal(a.filter((x) => x === '--image-references').length, 3)
  const g = nb3Graph({ prompt: 'x', aspect: '16:9', staged: ['a.png', 'b.png'], prefix: 'p' })
  assert.equal(g.nb1.inputs['resolution.aspect_ratio'], '16:9')
  assert.ok(Array.isArray(g.nb1.inputs['images.image_2']))
})

// ---------- the cards and the writer ----------
await ok('quick roles: Person, Object, Place, Style, all real picture roles; a role alone tells the writer something', () => {
  assert.deepEqual(QUICK_ROLES.map((r) => r.label), ['Person', 'Object', 'Place', 'Style'])
  assert.equal(saysSomething({ name: '', does: '', role: 'place' }), true)
  assert.equal(saysSomething({ name: '', does: '' }), false)
  assert.match(referenceLine({ name: '', does: '', role: 'place' }), /^a place: take /)
  assert.match(referenceLine({ name: 'Maya', role: 'person', does: 'reads' }), /Maya/)
  assert.deepEqual(cardsFor(['a', 'b'], { a: { role: 'object' } }), [{ name: '', role: 'object', does: '' }, null])
  assert.deepEqual(cardsFor(['a'], ['nonsense']), [null])
})

await ok('an empty idea comes from the cards (who does what, else who is in it, else the roles)', () => {
  assert.match(referenceIdea([{ name: 'Maya', role: 'person', does: 'sits by the window' }, { role: 'place' }]), /Maya/)
  assert.equal(referenceIdea([{ name: 'Maya', role: 'person' }, { name: 'Rex', role: 'person' }]), 'A new picture with Maya and Rex.')
  assert.match(referenceIdea([null, { role: 'style' }]), /each used for its role/)
  assert.equal(referenceIdea([null, null]), '')
})

await ok('the writer’s brief in Reference: a NEW picture, each named the model’s way, with the example sentence', () => {
  const sys = imageSystem({ family: 'h3image', mode: 'reference', aspect: '16:9', refs: 4, guide: null })
  assert.match(sys, /NEW picture made from 4 reference pictures/)
  assert.match(sys, /the woman from <Picture 1> wearing the jacket from <Picture 2>, in the room from <Picture 3>, in the look of <Picture 4>/)
  assert.doesNotMatch(sys, /This is an EDIT/)
  assert.match(imageSystem({ family: 'qwen21', mode: 'reference', aspect: '1:1', refs: 2, guide: null }), /<image1>, <image2>/)
  assert.match(imageSystem({ family: 'qwen21', mode: 'edit', aspect: '1:1', refs: 2, guide: null }), /This is an EDIT/)
  assert.ok(!/\u2014/.test(sys), 'no long dashes')
  const lines = referenceLines('fal-seedream', 2, [{ role: 'person', name: 'Maya' }, { role: 'place' }])
  assert.match(lines, /Image 1: /)
  assert.match(lines, /Image 2: a place/)
})

// a stand-in Ollama on another address (never started, never this PC's): it answers with what the test sets
const writer = { seen: [], answer: '' }
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: DEFAULT_LOCAL_MODEL, size: 6e9 }] }))
    if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['completion', 'vision'] }))
    if (req.url === '/api/chat') {
      const b = JSON.parse(body)
      writer.seen.push(b)
      return res.end(JSON.stringify({ message: { content: JSON.stringify({ prompt: typeof writer.answer === 'function' ? writer.answer(writer.seen.length) : writer.answer }) } }))
    }
    res.statusCode = 404
    res.end('{}')
  })
})
const HOST = process.platform === 'darwin' ? Object.values(os.networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address : '127.0.0.2'
await new Promise((r) => server.listen(0, HOST, r))
setOllamaSource(() => `${HOST}:${server.address().port}`)
const resources = path.resolve('resources')
const chatText = (b) => b.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n')

try {
  await ok('writer: an empty idea in Reference is written from the cards, with the pictures named for H3 Image', async () => {
    writer.seen = []
    writer.answer = 'Maya from <Picture 1> sits in the room from <Picture 2> \u2014 at dusk.'
    const out = await writeImagePrompt({ writer: { engine: 'local' }, family: 'h3image', mode: 'reference', aspect: '16:9', idea: '', refs: refs.slice(0, 2), cards: [{ name: 'Maya', role: 'person', does: 'sits by the window' }, { role: 'place' }], resourcesDir: resources })
    const b = writer.seen.at(-1)
    const asked = chatText(b)
    assert.match(asked, /Maya/, 'the idea came from the cards')
    assert.match(asked, /<Picture 2>: a place/)
    assert.match(b.messages.find((m) => m.role === 'system').content, /NEW picture made from 2 reference pictures/)
    assert.ok(b.messages.some((m) => m.images?.length === 2), 'both pictures go to the writer')
    assert.ok(!/\u2014/.test(out.prompt), 'no long dashes in the answer')
    assert.match(out.prompt, /<Picture 1>.*<Picture 2>/)
  })

  await ok('writer: a Qwen answer that leaves a reference out is asked again by name', async () => {
    writer.seen = []
    writer.answer = (k) => (k === 1 ? 'The woman from <image1> in a café.' : 'The woman from <image1> wearing the jacket from <image2> in a café.')
    const out = await writeImagePrompt({ writer: { engine: 'local' }, family: 'qwen21', mode: 'reference', aspect: '1:1', idea: 'her in the jacket at a café', refs: refs.slice(0, 2), cards: [{ role: 'person' }, { role: 'object' }], resourcesDir: resources })
    assert.equal(writer.seen.length, 2)
    assert.match(chatText(writer.seen[1]), /<image2>/)
    assert.match(out.prompt, /<image2>/)
  })

  await ok('writer: nothing written and no cards says what to do', async () => {
    await assert.rejects(writeImagePrompt({ writer: { engine: 'local' }, family: 'flux2', mode: 'reference', idea: '', refs: refs.slice(0, 1), cards: [null], resourcesDir: resources }), /Say what the new picture shows/)
  })

  await ok('writer naming per model (refName) for the Reference families', () => {
    assert.equal(refName('h3image', 3), '<Picture 3>')
    assert.equal(refName('qwen21', 2), '<image2>')
    assert.equal(refName('fal-seedream', 1), 'Image 1')
    assert.equal(refName('flux2', 2), 'image 2')
  })
} finally {
  server.close()
}

// ---------- the Library ----------
await ok('Library facts: Made from your references, its shape, and each reference with who or what it is', () => {
  const rows = pictureFacts(made).facts
  const val = (k) => rows.find((r) => r[0] === k)?.[1]
  assert.equal(val('Kind'), 'Made from your references')
  assert.equal(val('Shape'), '16:9')
  assert.match(val('References'), /portrait\.png \(Maya, person\)/)
  assert.match(val('References'), /room\.png \(place\)/)
  assert.equal(val('Pictures used'), undefined)
})

await ok('the Library offers Use these settings and Re-roll for a Reference set', async () => {
  const { reuseKind } = await import('../src/renderer/src/libraryactions.js')
  assert.equal(reuseKind({ imageId: 'i', imageMode: 'reference' }), 'image')
  assert.equal(reuseKind({ imageId: 'i', imageMode: 'tool' }), null)
})

// ---------- make_image over MCP (the built server, on this scratch copy, ComfyUI at a dead address) ----------
const mcpJs = path.resolve('out/main/mcp.js')
if (!fs.existsSync(mcpJs)) console.log('SKIPPED make_image over MCP: build first (npm run build)')
else {
  await ok('make_image: mode reference and roles in its schema; a reference call reaches IV Studio (no zod refusal)', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
    const { createRequire } = await import('node:module')
    fs.writeFileSync(path.join(process.env.IV_STUDIO_DATA, 'settings.json'), JSON.stringify({ comfyUrl: 'http://127.0.0.1:9', comfyAutoStart: false }))
    const transport = new StdioClientTransport({ command: createRequire(import.meta.url)('electron'), args: [mcpJs], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stderr: 'ignore' })
    const client = new Client({ name: 'imgref', version: '1' })
    await client.connect(transport)
    try {
      const { tools } = await client.listTools()
      const t = tools.find((x) => x.name === 'make_image')
      const props = t.inputSchema.properties
      assert.deepEqual(props.mode.enum, ['generate', 'edit', 'reference'])
      assert.deepEqual(props.roles.items.enum, ['person', 'object', 'place', 'style', 'outfit'])
      assert.match(t.description, /mode reference/)
      const r = await client.callTool({ name: 'make_image', arguments: { mode: 'reference', model: 'not-a-model.safetensors', prompt: 'the woman from image 1 in the room from image 2', aspect: '16:9', refs: refs.slice(0, 2), roles: ['person', 'place'] } })
      assert.equal(r.isError, true)
      assert.doesNotMatch(r.content[0].text, /Invalid|invalid_enum|Expected/i, r.content[0].text)
      const bad = await client.callTool({ name: 'make_image', arguments: { mode: 'reference', model: 'x', prompt: 'x', roles: ['dragon'] } })
      assert.equal(bad.isError, true)
    } finally {
      await client.close()
    }
  })
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n - failed}/${n} passed`)
if (failed) process.exit(1)
