// Paint over a part (picturetools.js, images.js): the close-up, what the model is told, and the graph for every editing
// model, with the full-size picture as the only thing outside the painted part. No ComfyUI, no renders.
//   node test/inpaint.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { IMAGE_FAMILIES, Images, imageGraph, paintedPart } from '../src/service/images.js'
import { INPAINT_MODELS, inpaintBox, inpaintGraph, inpaintPrompt, inpaintWork } from '../src/service/picturetools.js'

let passed = 0
const ok = (name) => (passed++, console.log(`ok  ${name}`))
const ffmpeg = createRequire(import.meta.url)('ffmpeg-ffprobe-static').ffmpegPath

// a small painted part (GitHub-sized report: 116 x 118 px of an 832 x 1248 picture) gets a close-up, not the whole picture
const size = { width: 832, height: 1248 }
const part = { x0: 394, y0: 860, x1: 511, y1: 979 }
const box = inpaintBox({ ...size, part })
assert.deepEqual(box, { x: 261, y: 728, width: 384, height: 384 })
const work = inpaintWork(box)
assert.deepEqual(work, { width: 1024, height: 1024 })
assert.ok((part.x1 - part.x0) * (work.width / box.width) > 300, 'the painted part is over 300 px across for the model')
ok('a small part is redrawn at about 1 MP')
for (const p of [{ x0: 0, y0: 0, x1: 40, y1: 40 }, { x0: 800, y0: 1200, x1: 832, y1: 1248 }, { x0: 0, y0: 600, x1: 832, y1: 640 }, { x0: 0, y0: 0, x1: 832, y1: 1248 }]) {
  const b = inpaintBox({ ...size, part: p })
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 832 && b.y + b.height <= 1248, 'inside the picture')
  assert.ok(b.x <= p.x0 && b.y <= p.y0 && b.x + b.width >= p.x1 && b.y + b.height >= p.y1, 'holds the whole painted part')
  const w = inpaintWork(b)
  assert.ok(w.width % 32 === 0 && w.height % 32 === 0)
}
assert.deepEqual(inpaintBox({ width: 200, height: 120, part: { x0: 90, y0: 50, x1: 110, y1: 70 } }), { x: 0, y: 0, width: 200, height: 120 })
ok('corners, a wide strip, the whole picture and a tiny picture stay in bounds')

assert.match(inpaintPrompt({ text: 'a red door.', name: 'image 1' }), /Edit image 1, a close-up\..*clearly visible: a red door\. Keep/)
assert.match(inpaintPrompt({ text: 'a red door', way: 'fill', name: 'the picture' }), /grey patch in the picture is missing.*with: a red door\./)
ok('both ways of asking')

// every model: the close-up is what it edits, and its answer goes back over the full picture through the soft mask
for (const id of INPAINT_MODELS) {
  const f = IMAGE_FAMILIES.find((x) => x.id === id)
  const mp = f.sizes ? f.sizes[0] : 1
  const edit = imageGraph({ family: id, mode: 'edit', unet: 'u', te: 't', vae: 'v', prompt: 'p', ...inpaintWork(box, mp), count: 1, seed: 1, steps: f.steps, cfg: f.cfg, refs: ['pic.png'], megapixels: mp, editLora: f.edit === 'lora' ? 'e' : null, prefix: 'x' })
  for (const way of ['change', 'fill']) {
    const g = inpaintGraph({ graph: edit, image: 'pic.png', mask: 'mask.png', size, box, work: inpaintWork(box, mp), way, prefix: 'out' })
    for (const n of Object.values(g)) for (const v of Object.values(n.inputs)) if (Array.isArray(v)) assert.ok(g[v[0]], `${id}: every link has a node`)
    const src = Object.keys(g).find((k) => g[k].inputs.image === 'pic.png' && g[k].class_type === 'LoadImage')
    const usesSrc = Object.values(g).filter((n) => Object.values(n.inputs).some((v) => Array.isArray(v) && v[0] === src)).map((n) => n.class_type).sort()
    assert.deepEqual(usesSrc, ['ImageCompositeMasked', 'ImageCrop'], `${id}: only the crop and the last paste see the whole picture`)
    const save = Object.values(g).find((n) => n.class_type === 'SaveImage')
    const paste = g[save.inputs.images[0]]
    assert.equal(paste.class_type, 'ImageCompositeMasked')
    assert.deepEqual([paste.inputs.destination, paste.inputs.x, paste.inputs.y], [[src, 0], box.x, box.y])
    assert.equal(save.inputs.filename_prefix, 'out')
    const drawn = g[Object.values(g).find((n) => ['KSampler', 'SamplerCustomAdvanced'].includes(n.class_type)).inputs.latent_image[0]]
    assert.equal(drawn.class_type, 'SetLatentNoiseMask', `${id}: the surroundings are held while it draws`)
    assert.equal(Object.values(g).some((n) => n.class_type === 'EmptyImage'), way === 'fill', 'only fill wipes the part')
  }
  ok(`${f.label}: the graph, both ways`)
}

// a real mask file, and the whole tool against a stand-in ComfyUI
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-inpaint-'))
try {
  const pic = path.join(dir, 'pic.png')
  const mask = path.join(dir, 'mask.png')
  const empty = path.join(dir, 'empty.png')
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=640x480', '-frames:v', '1', pic])
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x480', '-vf', 'drawbox=x=100:y=50:w=60:h=40:c=white:t=fill', '-frames:v', '1', mask])
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x480', '-frames:v', '1', empty])
  assert.deepEqual(await paintedPart(mask, pic), { size: { width: 640, height: 480 }, part: { x0: 100, y0: 50, x1: 160, y1: 90 } })
  await assert.rejects(paintedPart(empty, pic), /Paint over the part/)
  ok('the painted part is read from the mask')

  const sent = []
  const im = new Images({ dataDir: dir, studio: { comfy: { upload: async (p) => path.basename(p) }, createProject: () => ({ id: 'p' }), submitGraph: async (j) => (sent.push(j), { id: 'j', status: 'queued' }) } })
  const fam = (id, ready = true) => ({ id, label: IMAGE_FAMILIES.find((f) => f.id === id).label, ready, edit: ready, models: [`${id}.safetensors`], te: 't', vae: 'v', editLora: 'e' })
  im.toolsStatus = async () => ({ tools: [{ id: 'inpaint', ready: true, missing: [] }], files: {}, painters: [fam('flux3'), fam('qwen21'), fam('krea2', false)] })
  const first = await im.tool({ tool: 'inpaint', image: pic, mask, prompt: 'a red door' })
  assert.equal(first.request.model, 'flux3')
  await im.tool({ tool: 'inpaint', image: pic, mask, prompt: 'a red door', model: 'qwen21', way: 'fill' })
  assert.ok(Object.values(sent[1].graph).some((n) => n.class_type === 'TextEncodeQwenImage21' && /grey patch in the picture/.test(n.inputs.prompt)))
  await assert.rejects(im.tool({ tool: 'inpaint', image: pic, mask, prompt: 'x', model: 'krea2' }), /Krea 2 can’t paint over a part here\. Pick one of: Flux 3 Klein, Qwen Image 2\.1/)
  await assert.rejects(im.tool({ tool: 'inpaint', image: pic, mask, prompt: 'x', way: 'zap' }), /Way is one of/)
  assert.equal(im.all()[0].prompt, 'a red door', 'the set keeps the person’s own words')
  ok('the tool: best model by default, Qwen when picked, and clear refusals')
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
console.log(`${passed} passed`)
