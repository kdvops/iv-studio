// Picture LoRAs for a film (GitHub #128). A film keeps a list of LoRAs for its picture model (settings.pictureLoras)
// and every picture IV Studio draws for it carries them: shot sketches (and Redraw every sketch), drawn faces, place
// pictures and their angles (with the camera angles LoRA kept first), and the look book. A shot can have its own list
// (sketchLoras) or none ([]). Only LoRAs of the family that draws the picture are sent (the family My LoRAs shows,
// the person's own choice first); another family's stay on the list, unsent. The list is saved with the film, and
// changing it marks drawn sketches to redraw.
// The real Studio, Images, Civitai (My LoRAs) and Productions against a stand-in ComfyUI: nothing renders, the test
// reads the graphs ComfyUI is sent. Waiting for a finished picture is stood in (films.picture), as is the outfit writer.
//   node test/film-picture-loras.mjs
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-pic-loras-'))
process.env.IV_STUDIO_DATA = path.join(tmp, 'data')
process.env.IV_STUDIO_USER_DATA = path.join(tmp, 'user')
fs.mkdirSync(process.env.IV_STUDIO_DATA, { recursive: true })
fs.mkdirSync(process.env.IV_STUDIO_USER_DATA, { recursive: true })
const DATA = process.env.IV_STUDIO_DATA

const { Studio } = await import('../src/service/studio.js')
const { Images } = await import('../src/service/images.js')
const { Civitai } = await import('../src/service/civitai.js')
const { Productions, pictureLoraList } = await import('../src/service/productions.js')

// ---------- this PC's models and LoRAs, as the stand-in ComfyUI lists them ----------
const H3I = 'minimax_h3_image_pruned_int8_convrot.safetensors'
const H3FT = 'minimax_h3_image_triprism_ft.safetensors' // a fine-tune next to the original (GitHub #128's checkpoint pick)
const QWEN = 'qwen_image_2.1_int8.safetensors'
const FLUX = 'flux-2-klein-9b.safetensors'
const CAMERA = 'qwen-image-2.1-qma-camera-angles.safetensors'
const INK = 'MiniMax H3 Image/inkwash_h3image.safetensors'
const GRAIN = 'h3image_filmgrain.safetensors'
const MINE = 'my_trained_style_v2.safetensors' // a name that says no model: the person set it to H3 Image on My LoRAs
const FLUXSTYLE = 'Flux.2 Klein/flux2_pastel.safetensors'
const QSTYLE = 'qwen-image-2.1-watercolour.safetensors'
const GONE = 'h3image_deleted.safetensors' // on the film's list, no longer in ComfyUI
const combo = (list) => [list]
const INFO = {
  UNETLoader: { input: { required: { unet_name: combo([H3I, H3FT, QWEN, FLUX]) } } },
  CLIPLoader: { input: { required: { clip_name: combo(['qwen3vl_32b_minimax_h3_int8_convrot.safetensors', 'qwen3vl_8b_int8_convrot.safetensors', 'qwen_3_8b.safetensors']), type: combo(['minimax', 'qwen_image', 'flux2']) } } },
  VAELoader: { input: { required: { vae_name: combo(['minimax_h3_image_vae_fp16.safetensors', 'qwen_image_2.1_vae_bf16.safetensors', 'flux2-vae.safetensors']) } } },
  LoraLoaderModelOnly: { input: { required: { lora_name: combo([CAMERA, INK, GRAIN, MINE, FLUXSTYLE, QSTYLE]) } } },
  KSampler: { input: { required: { sampler_name: combo(['euler', 'res_multistep']), scheduler: combo(['simple', 'beta']) } } },
  MiniMaxH3ImageConditioning: { input: { required: {} } },
  ReferenceMultiLatent: { input: { required: {} } }
}

// ---------- the stand-in ComfyUI: answers what Studio, Images and My LoRAs ask, and keeps every graph it's sent ----------
const comfy = { sent: [], n: 0 }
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
    const id = `p-${++comfy.n}`
    comfy.sent.push(sent.prompt)
    return res.end(JSON.stringify({ prompt_id: id, number: comfy.n, node_errors: {} }))
  }
  if (u.pathname === '/upload/image') {
    await body(req)
    return res.end(JSON.stringify({ name: `up_${++comfy.n}.png`, subfolder: 'iv_studio/images', type: 'input' }))
  }
  if (u.pathname === '/queue') return res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
  if (u.pathname === '/system_stats') return res.end(JSON.stringify({ system: { os: 'nt' }, devices: [] }))
  if (u.pathname === '/experiment/models') return res.end(JSON.stringify([{ name: 'loras', folders: [] }]))
  await body(req)
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`

const studio = new Studio({ dataDir: DATA, resourcesDir: path.resolve('resources'), comfyUrl: url })
const images = new Images({ studio, dataDir: DATA })
const civitai = new Civitai({ dataDir: DATA, comfy: studio.comfy })
civitai.setPrefs(MINE, { family: 'h3image' })
const make = () => {
  const films = new Productions({ dataDir: DATA, studio: () => studio, images: () => images, loras: () => civitai })
  // a finished picture comes back at once (nothing renders here), and the look book's outfits need no writer
  films.picture = async (imgs, rec, what) => pic(`${what.replace(/\W+/g, '-')}-${rec.id}`)
  films.writeOutfits = async () => ({ written: 0 })
  return films
}
const pic = (name) => {
  const f = path.join(tmp, `${name}.png`)
  fs.writeFileSync(f, 'png')
  return f
}

// the LoRAs a graph loads, in order, as [name, strength]
const lorasIn = (g) => Object.entries(g || {}).filter(([, x]) => x.class_type === 'LoraLoaderModelOnly').sort(([a], [b]) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')) || a.localeCompare(b)).map(([, x]) => [x.inputs.lora_name, x.inputs.strength_model])
// the graphs one call sends
const sentBy = async (fn) => {
  const from = comfy.sent.length
  const out = await fn()
  return { out, graphs: comfy.sent.slice(from) }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
// the checkpoint a picture graph loads
const unetIn = (g) => Object.values(g || {}).find((x) => x.class_type === 'UNETLoader')?.inputs?.unet_name

const FILM_LORAS = [
  { name: INK, strength: 0.7, title: 'Ink wash' },
  { name: FLUXSTYLE, strength: 0.9 },
  { name: MINE, strength: 1.1 },
  { name: GRAIN, strength: 0.45 },
  { name: GONE, strength: 1 }
]
const H3_SENT = [[INK, 0.7], [MINE, 1.1], [GRAIN, 0.45]]

try {
  let films = make()
  const room = pic('kitchen')
  let p = films.create({ name: 'Ink', script: 'INT. KITCHEN - NIGHT\n\nMara pours tea.\n\nMARA\nIt is late.\n' })
  const id = p.id
  p = films.update(id, {
    locations: [{ name: 'Kitchen', description: 'a small kitchen with a round table and a lamp', pictures: [room] }],
    settings: { picture: 'h3image', pictureLoras: FILM_LORAS }
  })
  const sc = p.scenes[0]
  for (const [k, action] of ['Mara pours tea at the table.', 'Mara looks out of the window.', 'Mara sits down with her cup.'].entries()) p = films.editShot(id, sc.id, p.scenes[0].shots.at(-1)?.id || null, { add: true, action, camera: 'Medium shot', seconds: 5, characters: [] })
  const [a, b, c] = films.get(id).scenes[0].shots.map((x) => x.id)

  // ---------- saved with the film ----------
  const saved = make().get(id).settings
  check('the list is saved with the film and reads back the same (a new Productions, from disk)', same(saved.pictureLoras, pictureLoraList(FILM_LORAS)), JSON.stringify(saved.pictureLoras))
  check('the picture model is kept beside it', saved.picture === 'h3image')
  const keep = films.update(id, { settings: { speed: 'fast' } }).settings
  check('changing another setting keeps the list', same(keep.pictureLoras, saved.pictureLoras) && keep.speed === 'fast')
  check('each name once, strengths as numbers', same(pictureLoraList([{ name: 'a', strength: '0.5' }, { name: 'a', strength: 1 }, { name: '' }, { name: 'b' }]), [{ name: 'a', strength: 0.5 }, { name: 'b', strength: 1 }]))

  // ---------- one shot's own list, and one with none ----------
  films.editShot(id, sc.id, b, { sketchLoras: [{ name: GRAIN, strength: 0.3 }] })
  films.editShot(id, sc.id, c, { sketchLoras: [] })
  const shots = make().get(id).scenes[0].shots
  check('a shot keeps its own list and another its "none" (saved)', same(shots[1].sketchLoras, [{ name: GRAIN, strength: 0.3 }]) && same(shots[2].sketchLoras, []) && shots[0].sketchLoras === undefined)

  // ---------- sketches ----------
  let r = await sentBy(() => films.sketch(id))
  check('sketching sends one picture per shot', r.out.length === 3 && r.graphs.length === 3, `${r.out.length} made, ${r.graphs.length} sent`)
  check("a sketch's graph loads the film's H3 Image LoRAs, in order, at their strengths", same(lorasIn(r.graphs[0]), H3_SENT), JSON.stringify(lorasIn(r.graphs[0])))
  check("another family's LoRA (Flux.2) is not sent, and one ComfyUI no longer has isn't either", !JSON.stringify(r.graphs).includes('flux2_pastel') && !JSON.stringify(r.graphs).includes(GONE))
  check('the family set on My LoRAs counts (a name that says no model)', lorasIn(r.graphs[0]).some(([n]) => n === MINE))
  check("a shot with its own list uses it instead of the film's", same(lorasIn(r.graphs[1]), [[GRAIN, 0.3]]), JSON.stringify(lorasIn(r.graphs[1])))
  check('a shot with none gets no LoRA', lorasIn(r.graphs[2]).length === 0, JSON.stringify(lorasIn(r.graphs[2])))
  check('the sketches are drawn with H3 Image', r.graphs.every((g) => JSON.stringify(g).includes(H3I)))
  check('the picture sets keep the LoRAs they were made with', same(images.all().find((x) => x.id === r.out[0].set)?.loras.map((l) => [l.name, l.strength]), H3_SENT))

  // ---------- Redraw every sketch ----------
  r = await sentBy(() => films.sketch(id, { redo: true }))
  check('Redraw every sketch draws them all again with the same LoRAs', r.graphs.length === 3 && same(lorasIn(r.graphs[0]), H3_SENT) && same(lorasIn(r.graphs[1]), [[GRAIN, 0.3]]) && lorasIn(r.graphs[2]).length === 0)

  // ---------- a changed list marks drawn sketches to redraw (a shot with its own list keeps its sketch) ----------
  films.patch(id, (q) => q.scenes[0].shots.forEach((x) => ((x.sketch = pic(`sk-${x.id}`)), (x.sketchStale = false))))
  films.update(id, { settings: { pictureLoras: [...FILM_LORAS, { name: QSTYLE, strength: 0.6 }] } })
  let st = films.get(id).scenes[0].shots.map((x) => !!x.sketchStale)
  check("a changed film list marks the sketches drawn with it to redraw, not the shots with their own", same(st, [true, false, false]), JSON.stringify(st))
  films.patch(id, (q) => q.scenes[0].shots.forEach((x) => (x.sketchStale = false)))
  films.update(id, { settings: { speed: null } })
  check('saving other settings marks nothing', films.get(id).scenes[0].shots.every((x) => !x.sketchStale))
  films.editShot(id, sc.id, c, { sketchLoras: null })
  st = films.get(id).scenes[0].shots
  check("a shot put back on the film's list loses its own and its sketch is marked", st[2].sketchLoras === undefined && st[2].sketchStale === true && !st[0].sketchStale)
  films.editShot(id, sc.id, c, { sketchLoras: [] })

  // ---------- a drawn face ----------
  films.update(id, { cast: [{ as: 'Mara', characterId: null, description: 'a woman in her sixties, grey bun', face: null }] })
  r = await sentBy(() => films.drawFace(id, 'Mara'))
  check("a drawn face carries the film's LoRAs", r.graphs.length === 1 && same(lorasIn(r.graphs[0]), H3_SENT), JSON.stringify(lorasIn(r.graphs[0])))

  // ---------- the look book: the place picture and the prop ----------
  films.update(id, { locations: [{ ...films.get(id).locations[0], pictures: [] }], props: [{ name: 'the teapot', description: 'a chipped blue enamel teapot', pictures: [] }] })
  r = await sentBy(() => films.lookBook(id))
  check('the look book draws the place and the prop', r.graphs.length === 2 && r.out.places === 1 && r.out.props === 1, `${r.graphs.length} sent, ${JSON.stringify(r.out)}`)
  check("the look book's place picture carries the film's LoRAs", same(lorasIn(r.graphs[0]), H3_SENT), JSON.stringify(lorasIn(r.graphs[0])))
  check("the look book's prop picture carries them too", same(lorasIn(r.graphs[1]), H3_SENT), JSON.stringify(lorasIn(r.graphs[1])))

  // ---------- a place drawn for a sketch (no photo yet) ----------
  films.update(id, { locations: [{ ...films.get(id).locations[0], pictures: [] }] })
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  check("a place drawn before a sketch carries the film's LoRAs, and so does the sketch", r.graphs.length === 2 && r.graphs.every((g) => same(lorasIn(g), H3_SENT)), JSON.stringify(r.graphs.map(lorasIn)))

  // ---------- angles: drawn with Qwen Image 2.1, the camera LoRA first ----------
  r = await sentBy(() => films.drawAngles(id, films.get(id).locations[0].id, { views: ['quarter'] }))
  check("an H3 Image film: the angle keeps the camera LoRA and sends none of the film's (Qwen draws it, even its Qwen LoRA)", r.graphs.length === 1 && same(lorasIn(r.graphs[0]), [[CAMERA, 1]]), JSON.stringify(lorasIn(r.graphs[0])))
  films.update(id, { settings: { picture: 'qwen21' } })
  r = await sentBy(() => films.drawAngles(id, films.get(id).locations[0].id, { views: ['quarter', 'wide'] }))
  check("a Qwen Image 2.1 film: each angle has the camera LoRA first, then the film's Qwen LoRA", r.graphs.length === 2 && r.graphs.every((g) => same(lorasIn(g), [[CAMERA, 1], [QSTYLE, 0.6]])), JSON.stringify(r.graphs.map(lorasIn)))

  // ---------- the film's checkpoint within its family (GitHub #128: settings.pictureModel instead of models[0]) ----------
  films.update(id, { settings: { picture: 'h3image' } })
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  check('with no checkpoint picked, the family draws with its first', r.graphs.length >= 1 && r.graphs.every((g) => unetIn(g) === H3I), JSON.stringify(r.graphs.map(unetIn)))
  films.patch(id, (q) => q.scenes[0].shots.forEach((x) => ((x.sketch = x.sketch || pic(`sk2-${x.id}`)), (x.sketchStale = false))))
  let fs128 = films.update(id, { settings: { pictureModel: H3FT } }).settings
  check('the picked checkpoint is saved with the film', fs128.pictureModel === H3FT && make().get(id).settings.pictureModel === H3FT, JSON.stringify(fs128))
  check('picking it marks every drawn sketch to redraw', films.get(id).scenes[0].shots.every((x) => x.sketchStale), JSON.stringify(films.get(id).scenes[0].shots.map((x) => !!x.sketchStale)))
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  check('a sketch is drawn with the picked checkpoint, with the LoRAs as before', r.graphs.length >= 1 && r.graphs.every((g) => unetIn(g) === H3FT) && same(lorasIn(r.graphs.at(-1)), H3_SENT), JSON.stringify({ unets: r.graphs.map(unetIn), loras: r.graphs.map(lorasIn) }))
  r = await sentBy(() => films.drawFace(id, 'Mara', { again: true }))
  check('so is a drawn face', r.graphs.length === 1 && unetIn(r.graphs[0]) === H3FT, JSON.stringify(r.graphs.map(unetIn)))
  films.update(id, { locations: [{ ...films.get(id).locations[0], pictures: [] }], props: [{ name: 'the kettle', description: 'a dented copper kettle', pictures: [] }] })
  r = await sentBy(() => films.lookBook(id))
  check("and the look book's place and prop", r.graphs.length === 2 && r.graphs.every((g) => unetIn(g) === H3FT), JSON.stringify(r.graphs.map(unetIn)))
  films.patch(id, (q) => q.scenes[0].shots.forEach((x) => (x.sketchStale = false)))
  const sAll = films.get(id).settings
  films.update(id, { settings: { ...sAll, speed: 'fast' } })
  check('the window sending every setting back keeps the checkpoint and marks nothing', films.get(id).settings.pictureModel === H3FT && films.get(id).scenes[0].shots.every((x) => !x.sketchStale))
  films.patch(id, (q) => (q.settings.pictureModel = 'minimax_h3_image_deleted.safetensors'))
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  check('a picked checkpoint no longer on this PC falls back to the first', r.graphs.length >= 1 && r.graphs.every((g) => unetIn(g) === H3I), JSON.stringify(r.graphs.map(unetIn)))
  films.update(id, { settings: { pictureModel: H3FT } })
  films.update(id, { settings: { pictureModel: null } })
  check('null goes back to the first', films.get(id).settings.pictureModel === undefined)
  films.update(id, { settings: { pictureModel: H3FT } })
  films.update(id, { settings: { ...films.get(id).settings, picture: 'flux2' } })
  check("another family drops the checkpoint, even when the window sends the old one back", films.get(id).settings.pictureModel === undefined && films.get(id).settings.picture === 'flux2')
  films.update(id, { settings: { picture: 'h3image', pictureModel: H3FT } })
  check('a family and its checkpoint can be picked in one change', films.get(id).settings.pictureModel === H3FT)
  films.update(id, { settings: { picture: 'auto' } })
  check('Best on this PC has no checkpoint of its own', films.get(id).settings.pictureModel === undefined)

  // ---------- the picture model changes: the other family's LoRAs stay listed, unsent ----------
  films.update(id, { settings: { picture: 'flux2' } })
  const now = films.get(id).settings.pictureLoras
  check('a new picture model leaves the list as it was', now.length === 6 && now.some((l) => l.name === INK))
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  check('a Flux.2 film sends only its Flux.2 LoRA; the H3 Image ones are not sent', r.graphs.length >= 1 && r.graphs.every((g) => same(lorasIn(g), [[FLUXSTYLE, 0.9]])), JSON.stringify(r.graphs.map(lorasIn)))
  r = await sentBy(() => films.drawFace(id, 'Mara', { again: true }))
  check('so does a face drawn for it', same(lorasIn(r.graphs[0]), [[FLUXSTYLE, 0.9]]), JSON.stringify(lorasIn(r.graphs[0])))
  r = await sentBy(() => films.sketch(id, { shotIds: [b] }))
  check("a shot's own list is filtered the same way (its H3 Image LoRA isn't sent to Flux.2)", same(r.graphs.map(lorasIn).at(-1), []), JSON.stringify(r.graphs.map(lorasIn)))

  // ---------- "Best on this PC" draws with whatever fits; only that family's LoRAs go ----------
  films.update(id, { settings: { picture: 'auto' } })
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  const used = r.graphs.map((g) => (JSON.stringify(g).includes(H3I) ? 'h3image' : JSON.stringify(g).includes(FLUX) ? 'flux2' : JSON.stringify(g).includes(QWEN) ? 'qwen21' : '?'))
  const want = { h3image: H3_SENT, flux2: [[FLUXSTYLE, 0.9]], qwen21: [[QSTYLE, 0.6]] }
  check('with Best on this PC each picture gets the LoRAs of the model that drew it', r.graphs.length >= 1 && r.graphs.every((g, k) => same(lorasIn(g), want[used[k]])), JSON.stringify({ used, loras: r.graphs.map(lorasIn) }))

  // ---------- without My LoRAs' list: the family it was picked as, else its name ----------
  const bare = new Productions({ dataDir: DATA, studio: () => studio, images: () => images })
  bare.picture = films.picture
  bare.update(id, { settings: { picture: 'h3image', pictureLoras: [{ name: INK, strength: 0.7 }, { name: MINE, strength: 1.1, family: 'h3image' }, { name: FLUXSTYLE, strength: 0.9 }, { name: QSTYLE, strength: 0.6, family: 'h3image' }] } })
  const pick = await bare.pictureLoras(bare.get(id))
  check('with no LoRA list to ask, the family picked as or the name decides', same(pick({ id: 'h3image' }).map((l) => l.name), [INK, MINE, QSTYLE]))
  check('a picture drawn with another model than the picked one gets none', pick({ id: 'flux2' }).length === 0)
  bare.update(id, { settings: { picture: 'auto' } })
  const auto = await bare.pictureLoras(bare.get(id))
  check('with Best on this PC, each model gets its own (by the name here)', same(auto({ id: 'flux2' }).map((l) => l.name), [FLUXSTYLE]) && same(auto({ id: 'h3image' }).map((l) => l.name), [INK, MINE, QSTYLE]))
  check('no picture model, no LoRAs', pick(null).length === 0)

  // ---------- clearing ----------
  const cleared = films.update(id, { settings: { pictureLoras: [] } }).settings
  check('an empty list clears it', cleared.pictureLoras === undefined)
  r = await sentBy(() => films.sketch(id, { shotIds: [a] }))
  check('and the next sketch has no picture LoRA', r.graphs.every((g) => lorasIn(g).length === 0), JSON.stringify(r.graphs.map(lorasIn)))

  // ---------- MCP: update_film and edit_film_shot take them ----------
  const mcp = fs.readFileSync(path.resolve('src/mcp/server.js'), 'utf8')
  const updateFilm = mcp.slice(mcp.indexOf("tool('update_film'"), mcp.indexOf("tool('set_film_script'"))
  check('MCP update_film takes settings.pictureModel (#128 checkpoint)', /pictureModel: z\.string\(\)\.nullable\(\)\.optional\(\)/.test(updateFilm))
  check('MCP update_film takes settings.pictureLoras', /pictureLoras: z\.array\(z\.object\(\{ name: z\.string\(\), strength: z\.number\(\)/.test(updateFilm))
  check("MCP edit_film_shot takes a shot's sketchLoras (a list, [] or null)", /sketchLoras: z\.array\(z\.object\(\{ name: z\.string\(\), strength: z\.number\(\)\.default\(1\) \}\)\)\.nullable\(\)/.test(mcp.slice(mcp.indexOf('const shotPatch'), mcp.indexOf("tool('list_films'"))))
} catch (err) {
  failed++
  console.log('FAIL the run stopped:', err.stack || err.message)
} finally {
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(`${passed}/${passed + failed} checks passed`)
if (failed) process.exit(1)
