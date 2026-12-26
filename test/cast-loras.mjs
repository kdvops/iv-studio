// Several characters in one picture or shot, each with their own LoRA on their own body (castloras.js): Krea 2 and
// Moss through Cast Canvas, MiniMax H3 through IV Studio's own IVH3Cast. The rules on whose words are whose, who
// stands where and who speaks when; then the real Studio, Images and Productions against a stand-in ComfyUI. Nothing
// renders: the test reads the graphs ComfyUI is sent.
//   node test/cast-loras.mjs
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
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-cast-loras-'))
process.env.IV_STUDIO_DATA = path.join(tmp, 'data')
process.env.IV_STUDIO_USER_DATA = path.join(tmp, 'user')
fs.mkdirSync(process.env.IV_STUDIO_DATA, { recursive: true })
fs.mkdirSync(process.env.IV_STUDIO_USER_DATA, { recursive: true })
const DATA = process.env.IV_STUDIO_DATA

const C = await import('../src/service/castloras.js')
const { normalize } = await import('../src/service/bible.js')
const { ownModelsIn } = await import('../src/service/ivcloudgates.js')
const { Studio } = await import('../src/service/studio.js')
const { Images } = await import('../src/service/images.js')
const { Productions } = await import('../src/service/productions.js')

// ---------- whose words are whose ----------
const P = [
  { id: 'tess', name: 'Tess Marlow', also: ['t3ss4', '{char}'] },
  { id: 'theo', name: 'Theo Lindqvist', also: ['th30l16'] }
]
const ids = (text, people = P) => C.sentencesOf(text, people).map((s) => s.id)
check('a sentence with one name is that person’s; the setting is nobody’s', same(ids('A quiet cafe. Tess smiles. Theo nods.'), [null, 'tess', 'theo']))
check('a sentence with both names is the scene’s', same(ids('Tess and Theo sit together. Theo laughs.'), [null, 'theo']))
check('She and Then he follow the person just named', same(ids('Tess looks up. She smiles. Theo waits. Then he turns away.'), ['tess', 'tess', 'theo', 'theo']))
check('a pronoun after both names belongs to nobody', same(ids('Tess hugs Theo. She smiles.'), [null, null]))
check('{char}, a trigger, an @ mention and a full name all count', same(ids('{char} waves. th30l16 waves back. @Tess sits. Theo Lindqvist stands.'), ['tess', 'theo', 'tess', 'theo']))
check('a name inside another word doesn’t count (Theodore, contessa)', same(ids('Theodore Street is empty. A contessa walks by.'), [null, null]))
const said = 'Tess says: <d>[English] Theo, is it you? Really!</d> Theo answers: <d>[English] It is.</d>'
check('spoken lines never end a sentence or name anyone', same(ids(said), ['tess', 'theo']), JSON.stringify(C.sentencesOf(said, P)))
const fields = 'integrated_multimodal_description: [Shot 1] Live-action. Tess waits.\noverall_soundscape: Rain on glass.'
check('field names and [Shot 1] stay out of the words', same(C.sentencesOf(fields, P).map((s) => s.text), ['Live-action.', 'Tess waits.', 'Rain on glass.']), JSON.stringify(C.sentencesOf(fields, P).map((s) => s.text)))
check('every sentence is cut exactly where it stands in the prompt', C.sentencesOf(fields + ' ' + said, P).every((s) => (fields + ' ' + said).slice(s.start, s.end) === s.text))
check('names with accents and regex characters are safe', same(ids('Zoë waves. J.R. nods.', [{ id: 'z', name: 'Zoë' }, { id: 'j', name: 'J.R.' }]).filter(Boolean), ['z', 'j']), JSON.stringify(C.sentencesOf('Zoë waves. J.R. nods.', [{ id: 'z', name: 'Zoë' }, { id: 'j', name: 'J.R.' }])))
check('an empty prompt has no sentences', same(ids(''), []))

// ---------- who stands where ----------
const lr = (text, people = P) => C.leftToRight(text, people).map((p) => p.id)
check('the order picked stands when the prompt doesn’t say', same(lr('Tess smiles. Theo nods.'), ['tess', 'theo']))
check('the prompt’s sides win, and one side is enough for two', same(lr('Tess sits on the right.'), ['theo', 'tess']) && same(lr('On the left, Theo waits.'), ['theo', 'tess']))
check('boxes: side by side, inside the frame, none overlapping', C.defaultBoxes(3).every((b, i, all) => b[0] >= 0 && b[2] <= 1 && (!i || b[0] >= all[i - 1][2])))
check('H3’s boxes touch, so nobody’s edge is left out', same(C.defaultBoxes(2, { tight: true }), [[0, 0, 0.5, 1], [0.5, 0, 1, 1]]))
check('a box that’s bad or too small falls back to its column', same(C.boxesFor(['a', 'b'], { a: [0.5, 0, 0.51, 1], b: ['x', 0, 1, 1] }, { tight: true }), [[0, 0, 0.5, 1], [0.5, 0, 1, 1]]))
check('a drawn box is kept', same(C.boxesFor(['a', 'b'], { b: [0.4, 0.1, 0.9, 1] })[1], [0.4, 0.1, 0.9, 1]))
const three = C.defaultBoxes(3)
check('sides in words: left, middle, right', same(three.map((b) => C.sideOf(b, three)), ['on the left', 'in the middle', 'on the right']))

// ---------- who speaks when ----------
const when = (text) => Object.fromEntries(C.speakingTimes(C.sentencesOf(text, P), ['tess', 'theo']))
check('one speaker has the whole clip', same(when('Tess says: <d>[English] Hello.</d> Theo listens.'), { tess: [[0, 1]], theo: [] }))
const both = when('Tess says: <d>[English] aaaaaaaaaaaaaaa</d> Theo answers: <d>[English] bbbbb</d>')
check('two speakers share it by the length of their lines', same(both, { tess: [[0, 0.75]], theo: [[0.75, 1]] }), JSON.stringify(both))
check('nobody speaks: nobody’s voice', same(when('Tess smiles. Theo nods.'), { tess: [], theo: [] }))
check('the last person named before a line says it', C.sentencesOf('Tess turns and Theo says: <d>[English] Go.</d>', P)[0].lines[0].id === 'theo')

// ---------- the H3 shot ----------
const pic = (name) => {
  const f = path.join(tmp, `${name}.png`)
  fs.writeFileSync(f, 'png')
  return f
}
const TH3 = 'MiniMax H3\\tess\\tess.safetensors'
const OH3 = 'MiniMax H3\\theo\\theo.safetensors'
const people = [
  { id: 'tess', name: 'Tess Marlow', about: 'a woman in her thirties', look: 'auburn hair, freckles', lora: TH3, trigger: 't3ss4', strength: 0.8, picture: pic('tess'), models: { h3: { loras: [{ name: 'MiniMax H3\\coat.safetensors', strength: 0.5 }] }, krea2: { loras: [{ name: 'Krea2\\tess.safetensors', strength: 0.9, trigger: 'tsk' }] }, moss: { loras: [{ name: 'Moss\\tess.safetensors', strength: 1, trigger: 'tsm' }] } } },
  { id: 'theo', name: 'Theo Lindqvist', about: 'a young man', look: 'wavy blond hair', lora: OH3, trigger: 'th30l16', strength: 0.7, picture: pic('theo'), models: { krea2: { loras: [{ name: 'Krea2\\theo.safetensors', strength: 1, trigger: 'thk' }] } } },
  { id: 'maya', name: 'Maya Ortiz', look: 'short black hair', picture: pic('maya') }
]
const chars = people.map(normalize)
const ask = { character: 'tess', with: ['theo'], mode: 'text', prompt: '[Shot 1] A cafe. {char} smiles and says: <d>[English] Theo, hello.</d> Theo nods. Theo nods.' }
const h = C.h3Cast(ask, chars)
check('names become trigger words, but not inside a spoken line', /t3ss4 smiles and says: <d>\[English\] Theo, hello\.<\/d> th30l16 nods\./.test(h.request.prompt), h.request.prompt)
check('the prompt says who is where, right after [Shot 1]', h.request.prompt.startsWith('[Shot 1] On the left of the picture is t3ss4, a woman in her thirties. On the right of the picture is th30l16, a young man. A cafe.'), h.request.prompt)
check('a prompt that already places everyone gets nothing added', !/of the picture is/.test(C.h3Cast({ ...ask, prompt: 'Tess sits on the left. Theo sits on the right.' }, chars).request.prompt))
const cast = h.request.castLoras.people
check('each person has their own LoRAs, box and speaking time', same(cast.map((c) => [c.name, c.loras, c.box, c.times]), [['Tess', [{ name: TH3, strength: 0.8 }, { name: 'MiniMax H3\\coat.safetensors', strength: 0.5 }], [0, 0, 0.5, 1], [[0, 1]]], ['Theo', [{ name: OH3, strength: 0.7 }], [0.5, 0, 1, 1], []]]), JSON.stringify(cast))
const found = (w) => {
  let at = -1
  for (let i = 0; i <= w.nth; i++) at = h.request.prompt.indexOf(w.text, at + 1)
  return at
}
check('every word range is in the prompt, and a sentence said twice is two ranges', cast.every((c) => c.words.length && c.words.every((w) => found(w) >= 0)) && new Set(cast[1].words.map(found)).size === cast[1].words.length && cast[1].words.length === 3, JSON.stringify(cast[1].words))
check('nobody’s LoRA is left on the whole picture', h.request.character === 'none' && !('with' in h.request))
const right = C.h3Cast({ ...ask, prompt: 'Tess is on the right. Theo waits.' }, chars)
check('someone the prompt puts on the right gets the right box', same(right.order.map((x) => x.id), ['theo', 'tess']) && right.request.castLoras.people[1].box[0] === 0.5)
const why = (r, opts) => C.h3CastProblem({ ...ask, ...r }, chars, opts)
check('it can be done with two LoRAs from words', why({}) === null)
check('and says why when it can’t', /Maya has no H3 LoRA/.test(why({ with: ['theo', 'maya'] })) && /pictures or videos/.test(why({ mode: 'reference' })) && /pictures or videos/.test(why({ media: [{ kind: 'picture', file: 'x.png' }] })) && /RefMods/.test(why({ refmods: [{ name: 'x' }] })) && /voice line/.test(why({ voiceLine: 'x.wav' })) && /nodes in ComfyUI/.test(why({}, { node: false })) && /no H3 LoRA in ComfyUI/.test(why({}, { exists: (n) => n !== OH3 })) && /off/.test(why({ ownLoras: false })) && /two characters/.test(why({ with: ['tess'] })))

// ---------- the picture ----------
const pc = C.pictureCast({ family: 'krea2', prompt: 'A bright cafe. {char} holds a cup. Theo sits on the left. Tess and Theo laugh.', characters: chars.slice(0, 2) })
const boxes = JSON.parse(pc.canvas).boxes
check('a picture: the scene keeps the setting and what they share', pc.scene === 'A bright cafe. Tess and Theo laugh.', pc.scene)
check('each box has their trigger, who they are and their own sentences, left to right', same(boxes.map((b) => b.caption), ['thk, a young man. Theo sits on the left.', 'tsk, a woman in her thirties. Tess holds a cup.']), JSON.stringify(boxes.map((b) => b.caption)))
check('and only their own LoRA', same(boxes.map((b) => b.loras), [[{ name: 'Krea2\\theo.safetensors', strength: 1, on: true }], [{ name: 'Krea2\\tess.safetensors', strength: 0.9, on: true }]]))
const mixed = C.pictureCast({ family: 'moss', prompt: 'A park. Tess waves. Maya runs.', characters: [chars[0], chars[2]] })
const mb = JSON.parse(mixed.canvas).boxes
check('someone without a LoRA is drawn from their look in words, in their own box', mb[1].loras.length === 0 && mb[1].caption === 'short black hair. Maya runs.' && mixed.people[1].way === 'words', JSON.stringify(mb[1]))
check('a prompt with no scene still has one', C.pictureCast({ family: 'krea2', prompt: 'Tess waves.', characters: chars.slice(0, 2) }).scene === 'Tess and Theo together.')

// ---------- against a stand-in ComfyUI ----------
const combo = (list) => [list]
const KREA = 'Krea2_Turbo.safetensors'
const MOSS = 'Moss_v1.safetensors'
const FLUX = 'flux-2-klein-9b.safetensors'
const { IMAGE_FAMILIES } = await import('../src/service/images.js')
const fam = (id) => IMAGE_FAMILIES.find((f) => f.id === id)
const tes = ['krea2', 'moss', 'flux2'].map((id) => fam(id).te)
const LORAS = [TH3, OH3, 'MiniMax H3\\coat.safetensors', 'Krea2\\tess.safetensors', 'Krea2\\theo.safetensors', 'Moss\\tess.safetensors', 'Krea2\\film.safetensors']
const INFO = {
  UNETLoader: { input: { required: { unet_name: combo([`krea2\\${KREA}`, `moss\\${MOSS}`, FLUX]) } } },
  CLIPLoader: { input: { required: { clip_name: combo(tes.map((t) => t.files[0])), type: combo([...tes.map((t) => t.type), 'minimax']) } } },
  VAELoader: { input: { required: { vae_name: combo([...new Set(['krea2', 'moss', 'flux2'].map((id) => fam(id).vae[0]))]) } } },
  CheckpointLoaderSimple: { input: { required: { ckpt_name: combo(['sam3.1_multiplex_fp16.safetensors']) } } },
  LoraLoaderModelOnly: { input: { required: { lora_name: combo(LORAS) } } },
  KSampler: { input: { required: { sampler_name: combo(['euler', 'er_sde']), scheduler: combo(['simple']) } } },
  AUSBOSS_NODES_CastCanvasKrea2: { input: { required: {} } },
  AUSBOSS_NODES_CastCanvasMoss: { input: { required: {} } },
  IVH3Cast: { input: { required: {} } }
}
const sent = []
let n = 0
const body = (req) => new Promise((done) => {
  let t = ''
  req.on('data', (c) => (t += c))
  req.on('end', () => done(t))
})
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/object_info') return res.end(JSON.stringify(INFO))
  const one = u.pathname.match(/^\/object_info\/(.+)$/)
  if (one) return res.end(JSON.stringify(INFO[one[1]] ? { [one[1]]: INFO[one[1]] } : {}))
  if (u.pathname === '/prompt' && req.method === 'POST') {
    sent.push(JSON.parse(await body(req)).prompt)
    return res.end(JSON.stringify({ prompt_id: `p-${++n}`, number: n, node_errors: {} }))
  }
  if (u.pathname === '/upload/image') {
    await body(req)
    return res.end(JSON.stringify({ name: `up_${++n}.png`, subfolder: '', type: 'input' }))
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
const sending = async (fn) => {
  const from = sent.length
  const out = await fn()
  return { out, graphs: sent.slice(from) }
}
const nodes = (g, cls) => Object.entries(g).filter(([, x]) => x.class_type === cls)
const refused = async (fn) => {
  try {
    await fn()
    return ''
  } catch (err) {
    return err.message
  }
}
try {
  studio.saveCharacters(people)
  const st = await images.status()
  const krea = st.families.find((f) => f.id === 'krea2')
  const moss = st.families.find((f) => f.id === 'moss')
  check('Krea 2 and Moss say they can, the others don’t', krea.ready && moss.ready && krea.cast?.ready && moss.cast?.ready && !st.families.some((f) => f.cast && !['krea2', 'moss'].includes(f.id)), JSON.stringify([krea.missing, moss.missing, krea.cast]))

  let r = await sending(() => images.create({ model: krea.models[0], prompt: 'A cafe. Tess smiles. Theo nods.', character: 'tess', with: ['theo'], count: 2, seed: 5, megapixels: 1, aspect: '3:2', loras: [{ name: 'Krea2\\film.safetensors', strength: 0.4 }] }))
  let g = r.graphs[0]
  let [cid, canvas] = nodes(g, 'AUSBOSS_NODES_CastCanvasKrea2')[0]
  const ks = nodes(g, 'KSampler').map(([, x]) => x.inputs)
  check('Krea 2: Cast Canvas gives the sampler its model, words and latent', ks.every((k) => same([k.model, k.positive, k.negative, k.latent_image], [[cid, 0], [cid, 1], [cid, 2], [cid, 3]])))
  check('two pictures are two samplers on their own seeds', same(ks.map((k) => k.seed), [5, 1005]) && nodes(g, 'SaveImage').length === 2)
  const flat = nodes(g, 'LoraLoaderModelOnly')
  check('only the person’s own style LoRA covers the whole picture', flat.length === 1 && flat[0][1].inputs.lora_name === 'Krea2\\film.safetensors' && same(canvas.inputs.model, [flat[0][0], 0]))
  check('the size is in steps of 16', canvas.inputs.width % 16 === 0 && canvas.inputs.height % 16 === 0)
  check('the set remembers who, where and how', r.out.character === 'tess' && same(r.out.with, ['theo']) && r.out.boxes.theo.length === 4 && /Left to right: Tess, Theo\. Tess and Theo each have their own Krea 2 LoRA\.$/.test(r.out.characterNote), r.out.characterNote)
  r = await sending(() => images.create({ model: moss.models[0], prompt: 'A park. Tess waves. Maya runs.', character: 'tess', with: ['maya'], boxes: { tess: [0.5, 0.1, 0.95, 1], maya: [0, 0.1, 0.45, 1] } }))
  canvas = nodes(r.graphs[0], 'AUSBOSS_NODES_CastCanvasMoss')[0][1]
  check('Moss: drawn boxes are used, and the note says who has no LoRA and that Moss is experimental', same(JSON.parse(canvas.inputs.canvas).boxes.map((b) => [b.id, b.x]), [['tess', 0.5], ['maya', 0]]) && /Maya has none/.test(r.out.characterNote) && /look in words\. Several people on Moss is experimental/.test(r.out.characterNote) && !('plan_steps' in canvas.inputs), r.out.characterNote)
  r = await sending(() => images.create({ model: krea.models[0], prompt: '{char} smiles.', character: 'tess' }))
  check('one character is made as before', !nodes(r.graphs[0], 'AUSBOSS_NODES_CastCanvasKrea2').length && nodes(r.graphs[0], 'LoraLoaderModelOnly').length === 1 && !('with' in r.out))
  const two = { prompt: 'Tess and Theo.', character: 'tess', with: ['theo'] }
  check('a model that can’t says which can', /Krea 2 and Moss can/.test(await refused(() => images.create({ ...two, model: FLUX }))))
  check('pictures to work from are refused in plain words', /from words/.test(await refused(() => images.create({ ...two, model: krea.models[0], mode: 'edit', refs: [pic('x')] }))))
  check('an unknown second character is refused', /No character "zed"/.test(await refused(() => images.create({ ...two, with: ['zed'], model: krea.models[0] }))))

  // ---------- H3 ----------
  const shot = { mode: 'text', character: 'tess', with: ['theo'], prompt: 'A cafe. Tess says: <d>[English] Hello there.</d> Theo nods.', seconds: 5, seed: 9, previews: 1, projectName: 'Cafe' }
  r = await sending(() => studio.generatePreviews(shot))
  g = r.graphs[0]
  const h3 = nodes(g, 'IVH3Cast')
  check('H3: one IVH3Cast between the LoRAs and the attention nodes', h3.length === 1 && same(g['7'].inputs.model, [h3[0][0], 0]) && same(h3[0][1].inputs.model, ['410', 0]) && same(h3[0][1].inputs.prompt, ['903', 0]) && !!g['8'], JSON.stringify(h3[0]?.[1]?.inputs).slice(0, 200))
  check('no character LoRA covers the whole shot, and no picture is attached', !g['1001'] && JSON.parse(g['1003'].inputs.LoraLoaderState).loras.length === 0 && !g['304'])
  const inPrompt = g['87'].inputs.value
  check('what the node looks for is in the prompt H3 gets', JSON.parse(h3[0][1].inputs.people).every((p) => p.words.every((w) => inPrompt.includes(w.text))), inPrompt)
  const job = r.out.job || r.out
  const kept = studio.getJob(job.id, { refresh: false }).plan.asked
  check('the run keeps what was asked, for Edit and run again', kept.character === 'tess' && same(kept.with, ['theo']) && kept.prompt === shot.prompt)
  const { planPreviews, planFinish } = await import('../src/service/plan.js')
  const plan = studio.getJob(job.id, { refresh: false }).plan
  const fin = planFinish(plan, { candidate: 1 })
  check('the finish carries the same cast, so the take isn’t sampled again', same(fin.patch, plan.patch) && same(fin.values['7.model'], ['1010', 0]))
  check('a plain shot’s plan has none of it', !planPreviews({ prompt: 'x', character: 'none', seed: 1 }, []).patch)
  r = await sending(() => studio.generatePreviews({ ...shot, ownLoras: false }))
  check('switched off: the lead’s LoRA and the other’s face picture, as before', nodes(r.graphs[0], 'IVH3Cast').length === 0 && !!r.graphs[0]['1001'] && !!r.graphs[0]['304'])
  await studio.capabilities()
  const p1 = studio.planRender(shot, false)
  check('the plan says each has their own LoRA', p1.notes.some((x) => /Each with their own LoRA, left to right: Tess, Theo\./.test(x.message)), JSON.stringify(p1.notes))
  const p2 = studio.planRender({ ...shot, with: ['maya'] }, false)
  check('or why not', p2.notes.some((x) => /Maya has no H3 LoRA/.test(x.message)), JSON.stringify(p2.notes))
  delete INFO.IVH3Cast
  studio._caps = null
  studio.comfy.info = null
  const old = new Studio({ dataDir: DATA, resourcesDir: path.resolve('resources'), comfyUrl: `http://127.0.0.1:${port}` })
  r = await sending(() => old.generatePreviews(shot))
  check('an older IV Studio pack in ComfyUI: the shot still renders the old way', nodes(r.graphs[0], 'IVH3Cast').length === 0 && !!r.graphs[0]['304'])

  // ---------- films ----------
  const films = new Productions({ dataDir: DATA, studio: () => studio, images: () => images, loras: () => null })
  films.picture = async (imgs, rec, what) => pic(`${what.replace(/\W+/g, '-')}-${rec.id}`)
  let p = films.create({ name: 'Cafe', script: 'INT. CAFE - DAY\n\nTess waits.\n\nTESS\nHello.\n\nTheo sits.\n\nTHEO\nHi.\n' })
  p = films.update(p.id, { locations: [{ name: 'Cafe', description: 'a bright cafe', pictures: [pic('cafe')] }], cast: [{ as: 'Tess', characterId: 'tess' }, { as: 'Theo', characterId: 'theo' }, { as: 'Maya', characterId: 'maya' }], settings: { picture: 'krea2' } })
  const sc = p.scenes[0]
  for (const x of [...sc.shots]) films.editShot(p.id, sc.id, x.id, { remove: true })
  films.editShot(p.id, sc.id, null, { add: true, action: 'Tess and Theo sit at a table. Tess smiles.', camera: 'Wide shot', seconds: 5, speaker: 'Tess', characters: ['Tess', 'Theo'] })
  films.editShot(p.id, sc.id, films.get(p.id).scenes[0].shots.at(-1).id, { add: true, action: 'Tess and Maya sit at a table.', camera: 'Wide shot', seconds: 5, speaker: 'Tess', characters: ['Tess', 'Maya'] })
  r = await sending(() => films.sketch(p.id))
  check('a film sketch of two people with Krea 2 LoRAs keeps each on their own person', nodes(r.graphs[0], 'AUSBOSS_NODES_CastCanvasKrea2').length === 1 && JSON.parse(nodes(r.graphs[0], 'AUSBOSS_NODES_CastCanvasKrea2')[0][1].inputs.canvas).boxes.every((b) => b.loras.length === 1))
  check('one of them without a LoRA: drawn from their pictures, as before', r.graphs.length === 2 && nodes(r.graphs[1], 'AUSBOSS_NODES_CastCanvasKrea2').length === 0)
  delete INFO.AUSBOSS_NODES_CastCanvasKrea2
  const bare = new Images({ studio: old, dataDir: DATA })
  const no = await refused(() => bare.create({ ...two, model: krea.models[0] }))
  check('without Cast Canvas it says what to add, and where', /Cast Canvas nodes/.test(no) && /Settings → Setup/.test(no), no)
  check('IV Cloud sees the LoRAs inside a cast', same(ownModelsIn({ 1: { class_type: 'IVH3Cast', inputs: h3[0][1].inputs }, 2: canvas }).loras.sort(), [TH3, OH3, 'MiniMax H3\\coat.safetensors', 'Moss\\tess.safetensors'].sort()))
} finally {
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
