// A character's own LoRAs for the open picture models (bible.js models.<family>, PICTURE_MODELS). A character keeps
// a list per model (Flux 3, Flux.2, Krea 2, Moss, Qwen Image 2.1, Z-Image, SDXL, MiniMax H3 Image), each LoRA with its
// strength and trigger word. Create -> Image (images.create character) loads that model's list, {char} becomes the
// trigger and name; without a LoRA a model that can make a picture from references is shown their face picture (a
// Generate becomes a Reference), else it reads their look in words. Film sketches load the LoRA of one character in
// the shot (the speaker's first). Old characters read and save as before.
// The real Studio, Images and Productions against a stand-in ComfyUI: nothing renders, the test reads the graphs
// ComfyUI is sent.
//   node test/character-picture-loras.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let failed = 0
let passed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (ok) passed++
  else failed++
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-char-loras-'))
process.env.IV_STUDIO_DATA = path.join(tmp, 'data')
process.env.IV_STUDIO_USER_DATA = path.join(tmp, 'user')
fs.mkdirSync(process.env.IV_STUDIO_DATA, { recursive: true })
fs.mkdirSync(process.env.IV_STUDIO_USER_DATA, { recursive: true })
const DATA = process.env.IV_STUDIO_DATA

const bible = await import('../src/service/bible.js')
const { normalize, showFor, picturePrompt, pictureReadiness, PICTURE_MODELS, readiness } = bible
const { IMAGE_FAMILIES } = await import('../src/service/images.js')
const { LORA_FAMILIES } = await import('../src/service/civitai.js')
const { REFERENCE_FAMILIES } = await import('../src/service/imagerefs.js')
const { Studio } = await import('../src/service/studio.js')
const { Images } = await import('../src/service/images.js')
const { Productions } = await import('../src/service/productions.js')

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const pic = (name) => {
  const f = path.join(tmp, `${name}.png`)
  fs.writeFileSync(f, 'png')
  return f
}

// ---------- the list of picture models ----------
const imageIds = IMAGE_FAMILIES.map((f) => f.id)
const loraImageIds = LORA_FAMILIES.filter((f) => f.kind === 'image').map((f) => f.id)
check('every picture model is an image family IV Studio runs', PICTURE_MODELS.every((m) => imageIds.includes(m.id)), PICTURE_MODELS.map((m) => m.id).filter((id) => !imageIds.includes(id)).join(', '))
check('every LoRA picture family (civitai.js) has a card, and nothing else does', same([...loraImageIds].sort(), PICTURE_MODELS.map((m) => m.id).sort()), `${loraImageIds} vs ${PICTURE_MODELS.map((m) => m.id)}`)
check('ref says which can make a picture from references (imagerefs.js)', PICTURE_MODELS.every((m) => m.ref === !!REFERENCE_FAMILIES[m.id]), PICTURE_MODELS.filter((m) => m.ref !== !!REFERENCE_FAMILIES[m.id]).map((m) => m.id).join(', '))
check('the H3 still keeps the H3 LoRA (no card of its own)', !PICTURE_MODELS.some((m) => m.id === 'h3'))

// ---------- stored ----------
const FACE = pic('tess-face')
const tessRaw = {
  id: 'tess',
  name: 'Tess Marlow',
  lora: 'MiniMax H3\\tess\\tess.safetensors',
  trigger: 't3ss4',
  strength: 0.8,
  look: 'auburn hair, freckles',
  picture: FACE,
  models: {
    h3: { loras: [{ name: 'MiniMax H3\\noir.safetensors', strength: 0.5 }] },
    flux2: { loras: [{ name: 'Flux.2 Klein\\tess_flux2.safetensors', strength: '0.9', trigger: '  tsflx  ' }, { name: 'Flux.2 Klein/tess_flux2.safetensors', strength: 1 }, { name: '' }] },
    moss: { loras: [] },
    krea2: { loras: [{ name: 'Krea 2/tess_krea.safetensors' }] }
  }
}
const tess = normalize(tessRaw)
check('a picture model keeps its LoRAs: each once (either slash), strength a number, trigger trimmed', same(tess.models.flux2, { loras: [{ name: 'Flux.2 Klein\\tess_flux2.safetensors', strength: 0.9, trigger: 'tsflx' }] }), JSON.stringify(tess.models.flux2))
check('a LoRA saved without strength or trigger gets 0.8 and none', same(tess.models.krea2.loras, [{ name: 'Krea 2/tess_krea.safetensors', strength: 0.8, trigger: '' }]))
check('a picture model with no LoRAs left drops out', !('moss' in tess.models))
check("the H3 LoRAs are untouched (main and More LoRAs)", tess.lora === tessRaw.lora && same(tess.models.h3.loras, [{ name: 'MiniMax H3\\noir.safetensors', strength: 0.5 }]))
const old = normalize({ id: 'old', name: 'Old Preset', lora: 'MiniMax H3\\old.safetensors', trigger: 'oldt', strength: 0.8 })
check('an old character reads as before: only the H3 card, no picture models', same(Object.keys(old.models), ['h3']))
check('normalizing twice changes nothing', same(normalize(tess), tess))
check("the H3 and Seedance cards still read the same", same(Object.keys(readiness(tess)), ['h3', 'seedance']) && readiness(tess).h3.ready === 'lora')

// ---------- what each picture model gets ----------
let s = showFor('flux2', tess)
check('a model with their LoRA: lora, with its strength and trigger', s.way === 'lora' && same(s.loras, [{ name: 'Flux.2 Klein\\tess_flux2.safetensors', strength: 0.9 }]) && s.trigger === 'tsflx', JSON.stringify(s))
s = showFor('flux2', tess, { exists: (n) => !/tess_flux2/.test(n) })
check("their LoRA not in ComfyUI: a model that takes references gets the face picture, and says why", s.way === 'pictures' && s.pictures[0].file === FACE && /isn't in ComfyUI/.test(s.note), JSON.stringify(s))
s = showFor('moss', tess)
check("no LoRA and a model that can't take references: words, and says why", s.way === 'words' && /no Moss LoRA/.test(s.note) && /can't make a picture from a reference/.test(s.note), s.note)
s = showFor('qwen21', normalize({ id: 'x', name: 'Nobody Here' }))
check('no LoRA, no picture, no words: the name only', s.way === 'words' && /no picture/.test(s.note) && /the name/.test(s.note), s.note)
s = showFor('flux3', tess, { canRef: false })
check('a model whose references aren’t set up here (canRef false) falls to words', s.way === 'words', s.way)
const pr = pictureReadiness(tess)
check('readiness per picture model, with how many LoRAs each has', pr.flux2.ready === 'lora' && pr.flux2.count === 1 && pr.krea2.ready === 'lora' && pr.moss.ready === 'words' && pr.flux3.ready === 'pictures' && pr.moss.count === 0, JSON.stringify(pr))

// ---------- the prompt ----------
const lora = showFor('flux2', tess)
check('{char} becomes the trigger and first name', picturePrompt('{char} reading by a window', tess, lora) === 'tsflx Tess reading by a window')
check('without {char} the trigger leads, once', picturePrompt('a woman reading', tess, lora) === 'tsflx, a woman reading' && picturePrompt('tsflx woman reading', tess, lora) === 'tsflx woman reading')
const words = showFor('moss', tess)
check('without a LoRA: the first name, and their look in words once', picturePrompt('{char} at the beach', tess, words) === 'Tess at the beach. Tess: auburn hair, freckles.', picturePrompt('{char} at the beach', tess, words))
check('a LoRA with no trigger: just the name', picturePrompt('{char} smiles', tess, { ...lora, trigger: '' }) === 'Tess smiles')

// ---------- Create -> Image and films, against a stand-in ComfyUI ----------
const FLUX = 'flux-2-klein-9b.safetensors'
const H3I = 'minimax_h3_image_pruned_int8_convrot.safetensors'
const TESS_FLUX = 'Flux.2 Klein\\tess_flux2.safetensors'
const TESS_H3I = 'MiniMax H3 Image\\tess_h3image.safetensors'
const STYLE = 'Flux.2 Klein\\flux2_pastel.safetensors'
const MAYA_H3I = 'MiniMax H3 Image\\maya_h3image.safetensors'
const combo = (list) => [list]
const INFO = {
  UNETLoader: { input: { required: { unet_name: combo([FLUX, H3I]) } } },
  CLIPLoader: { input: { required: { clip_name: combo(['qwen3vl_32b_minimax_h3_int8_convrot.safetensors', 'qwen_3_8b.safetensors']), type: combo(['minimax', 'flux2']) } } },
  VAELoader: { input: { required: { vae_name: combo(['minimax_h3_image_vae_fp16.safetensors', 'flux2-vae.safetensors']) } } },
  LoraLoaderModelOnly: { input: { required: { lora_name: combo([TESS_FLUX, TESS_H3I, STYLE, MAYA_H3I, 'MiniMax H3\\tess\\tess.safetensors']) } } },
  KSampler: { input: { required: { sampler_name: combo(['euler']), scheduler: combo(['simple']) } } },
  MiniMaxH3ImageConditioning: { input: { required: {} } },
  ReferenceMultiLatent: { input: { required: {} } }
}
const comfy = { sent: [], uploads: 0, n: 0 }
const body = (req) =>
  new Promise((done) => {
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => done(text))
  })
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/object_info') return res.end(JSON.stringify(INFO))
  const one = u.pathname.match(/^\/object_info\/(.+)$/)
  if (one) {
    const cls = decodeURIComponent(one[1])
    return res.end(JSON.stringify(INFO[cls] ? { [cls]: INFO[cls] } : {}))
  }
  if (u.pathname === '/prompt' && req.method === 'POST') {
    const sent = JSON.parse(await body(req))
    comfy.sent.push(sent.prompt)
    return res.end(JSON.stringify({ prompt_id: `p-${++comfy.n}`, number: comfy.n, node_errors: {} }))
  }
  if (u.pathname === '/upload/image') {
    await body(req)
    comfy.uploads++
    return res.end(JSON.stringify({ name: `up_${++comfy.n}.png`, subfolder: 'iv_studio/images', type: 'input' }))
  }
  if (u.pathname === '/queue') return res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
  if (u.pathname === '/system_stats') return res.end(JSON.stringify({ system: { os: 'nt' }, devices: [] }))
  if (u.pathname === '/experiment/models') return res.end(JSON.stringify([{ name: 'loras', folders: [] }]))
  await body(req)
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const studio = new Studio({ dataDir: DATA, resourcesDir: path.resolve('resources'), comfyUrl: `http://127.0.0.1:${port}` })
const images = new Images({ studio, dataDir: DATA })

const lorasIn = (g) => Object.entries(g || {}).filter(([, x]) => x.class_type === 'LoraLoaderModelOnly').sort(([a], [b]) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')) || a.localeCompare(b)).map(([, x]) => [x.inputs.lora_name, x.inputs.strength_model])
const textIn = (g) => JSON.stringify(g)
const sentBy = async (fn) => {
  const from = comfy.sent.length
  const up = comfy.uploads
  const out = await fn()
  return { out, graphs: comfy.sent.slice(from), uploads: comfy.uploads - up }
}

try {
  const st = await images.status()
  const flux = st.families.find((f) => f.id === 'flux2')
  const h3i = st.families.find((f) => f.id === 'h3image')
  check('the stand-in has Flux.2 and H3 Image ready, both taking references', flux?.ready && flux.reference && h3i?.ready && h3i.reference, JSON.stringify({ flux: flux && { ready: flux.ready, ref: flux.reference, missing: flux.missing }, h3i: h3i && { ready: h3i.ready, ref: h3i.reference, missing: h3i.missing } }))

  studio.saveCharacters([
    { ...tessRaw, models: { h3: tessRaw.models.h3, flux2: { loras: [{ name: TESS_FLUX, strength: 0.9, trigger: 'tsflx' }] }, h3image: { loras: [{ name: 'MiniMax H3 Image\\gone.safetensors', strength: 1, trigger: 'gone' }] } } },
    { id: 'maya', name: 'Maya Ortiz', look: 'short black hair', picture: pic('maya-face'), models: { h3image: { loras: [{ name: MAYA_H3I, strength: 0.7, trigger: 'my4' }] } } },
    { id: 'ghost', name: 'Ghost Words', look: 'a pale man in a grey coat' }
  ])
  check('saved characters keep their picture LoRAs on disk', same(studio.characters().find((c) => c.id === 'tess').models.flux2.loras, [{ name: TESS_FLUX, strength: 0.9, trigger: 'tsflx' }]))

  // a LoRA for this model
  let r = await sentBy(() => images.create({ model: FLUX, prompt: '{char} reading by a window', character: 'tess', loras: [{ name: STYLE, strength: 0.6 }, { name: TESS_FLUX, strength: 0.3 }] }))
  check('Create -> Image with a character: their Flux.2 LoRA loads first, then the tray’s (theirs once, at their strength)', r.graphs.length === 1 && same(lorasIn(r.graphs[0]), [[TESS_FLUX, 0.9], [STYLE, 0.6]]), JSON.stringify(lorasIn(r.graphs[0])))
  check('{char} becomes their trigger and name in what ComfyUI gets', textIn(r.graphs[0]).includes('tsflx Tess reading by a window'))
  check('the set keeps who and how', r.out.character === 'tess' && /loaded Tess Marlow's LoRA/.test(r.out.characterNote) && r.out.mode === 'generate' && same(r.out.loras.map((l) => l.name), [TESS_FLUX, STYLE]), JSON.stringify({ c: r.out.character, n: r.out.characterNote, m: r.out.mode }))

  // no LoRA for this model (theirs isn't in ComfyUI): the face picture, as a reference
  r = await sentBy(() => images.create({ model: H3I, prompt: '{char} on a rooftop at dusk', character: 'tess', megapixels: 4 }))
  check("their H3 Image LoRA isn't in ComfyUI: the Generate becomes a Reference from their face picture", r.out.mode === 'reference' && same(r.out.refs, [FACE]) && r.uploads === 1, JSON.stringify({ mode: r.out.mode, refs: r.out.refs, up: r.uploads }))
  check("the missing LoRA isn't sent, and the prompt names the picture H3 Image's way", lorasIn(r.graphs[0]).length === 0 && textIn(r.graphs[0]).includes('Tess is the person in <Picture 1>'), JSON.stringify(lorasIn(r.graphs[0])))
  check('the reference card says who the picture is', same(r.out.cards, [{ name: 'Tess Marlow', role: 'person', does: '' }]), JSON.stringify(r.out.cards))
  check('the set says why', /isn't in ComfyUI/.test(r.out.characterNote || ''), r.out.characterNote)

  // their H3 Image LoRA there
  r = await sentBy(() => images.create({ model: H3I, prompt: '{char} on a rooftop', character: 'maya', megapixels: 4 }))
  check("another character's H3 Image LoRA loads for H3 Image, with their trigger", same(lorasIn(r.graphs[0]), [[MAYA_H3I, 0.7]]) && textIn(r.graphs[0]).includes('my4 Maya on a rooftop') && r.out.mode === 'generate', JSON.stringify(lorasIn(r.graphs[0])))

  // no LoRA, no picture: words
  r = await sentBy(() => images.create({ model: FLUX, prompt: '{char} waits at a bus stop', character: 'ghost' }))
  check('no LoRA and no picture: a plain Generate with their name and look in words', r.out.mode === 'generate' && lorasIn(r.graphs[0]).length === 0 && textIn(r.graphs[0]).includes('Ghost waits at a bus stop. Ghost: a pale man in a grey coat.'), r.out.prompt)

  // an edit with the person's own pictures stays an edit
  const scene = pic('street')
  r = await sentBy(() => images.create({ mode: 'edit', model: FLUX, prompt: 'put {char} in the doorway', character: 'maya', refs: [scene] }))
  check('an Edit with their own pictures stays an Edit (no face added) and reads their look in words', r.out.mode === 'edit' && same(r.out.refs, [scene]) && textIn(r.graphs[0]).includes('put Maya in the doorway. Maya: short black hair.'), JSON.stringify({ mode: r.out.mode, prompt: r.out.prompt }))

  // no character
  r = await sentBy(() => images.create({ model: FLUX, prompt: 'a red bicycle', loras: [{ name: STYLE, strength: 0.6 }] }))
  check('without a character nothing changes', same(lorasIn(r.graphs[0]), [[STYLE, 0.6]]) && !('character' in r.out) && r.out.prompt === 'a red bicycle')
  let threw = ''
  try {
    await images.create({ model: FLUX, prompt: 'x', character: 'nobody' })
  } catch (err) {
    threw = err.message
  }
  check('an unknown character is refused, saying where to look', /No character "nobody"/.test(threw), threw)

  // ---------- film sketches ----------
  const films = new Productions({ dataDir: DATA, studio: () => studio, images: () => images, loras: () => null })
  films.picture = async (imgs, rec, what) => pic(`${what.replace(/\W+/g, '-')}-${rec.id}`)
  let p = films.create({ name: 'Roof', script: 'EXT. ROOF - DUSK\n\nMaya watches the city.\n\nMAYA\nIt is quiet.\n\nTess walks up.\n\nTESS\nToo quiet.\n' })
  const id = p.id
  p = films.update(id, {
    locations: [{ name: 'Roof', description: 'a flat roof with a water tank', pictures: [pic('roof')] }],
    cast: [
      { as: 'Maya', characterId: 'maya' },
      { as: 'Tess', characterId: 'tess' }
    ],
    settings: { picture: 'h3image' }
  })
  const sc = p.scenes[0]
  for (const x of [...p.scenes[0].shots]) films.editShot(id, sc.id, x.id, { remove: true })
  films.editShot(id, sc.id, null, { add: true, action: 'Maya looks over the city.', camera: 'Medium shot', seconds: 5, speaker: 'Maya', characters: ['Maya'] })
  films.editShot(id, sc.id, films.get(id).scenes[0].shots.at(-1).id, { add: true, action: 'Tess and Maya stand at the edge.', camera: 'Wide shot', seconds: 5, speaker: 'Tess', characters: ['Tess', 'Maya'] })
  const shots = films.get(id).scenes[0].shots
  check('the film has the two shots to sketch', shots.length === 2, String(shots.length))
  r = await sentBy(() => films.sketch(id))
  check('both sketches are drawn', r.graphs.length === 2, String(r.graphs.length))
  check("a shot with Maya speaking: her H3 Image LoRA loads, and her trigger leads the prompt", same(lorasIn(r.graphs[0]), [[MAYA_H3I, 0.7]]) && textIn(r.graphs[0]).includes('my4, '), JSON.stringify(lorasIn(r.graphs[0])))
  check("a shot of Tess and Maya loads neither face LoRA (one would pull both faces to that person)", lorasIn(r.graphs[1]).length === 0 && !textIn(r.graphs[1]).includes('my4'), JSON.stringify(lorasIn(r.graphs[1])))
  check('the faces still go in as pictures', r.graphs.every((g) => textIn(g).includes('up_')))
  // a shot of Tess alone: her H3 Image LoRA isn't in ComfyUI, so none is sent
  films.editShot(id, sc.id, shots[1].id, { add: true, action: 'Tess turns away.', camera: 'Close-up', seconds: 4, speaker: 'Tess', characters: ['Tess'] })
  const tessShot = films.get(id).scenes[0].shots.at(-1).id
  r = await sentBy(() => films.sketch(id, { shotIds: [tessShot] }))
  check("a shot of Tess alone: her H3 Image LoRA isn't in ComfyUI, so it isn't sent", r.graphs.length === 1 && lorasIn(r.graphs[0]).length === 0, JSON.stringify(r.graphs.map(lorasIn)))
  // a film with a picture LoRA of its own keeps it, after the character's
  films.update(id, { settings: { picture: 'h3image', pictureLoras: [{ name: MAYA_H3I, strength: 0.2 }] } })
  r = await sentBy(() => films.sketch(id, { shotIds: [shots[0].id], redo: true }))
  check("the character's LoRA comes first and the film's list doesn't add it twice", same(lorasIn(r.graphs[0]), [[MAYA_H3I, 0.7]]), JSON.stringify(r.graphs.map(lorasIn)))
} finally {
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
