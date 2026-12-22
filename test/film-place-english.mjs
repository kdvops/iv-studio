// A film shot's video prompt has its place and props in English (GitHub #126, Eriktesla's Dutch test film: in a
// voice-sample shot H3 read the untranslated place description aloud before the line, 2 takes of 2, and 0 of 2
// with the English description the sketches already had).
//   - the place line in the subject definitions is the place's English name and description, the same words the
//     sketches use (sketchEnglish): one writer call, kept, and no new call the next time
//   - a prop's name is in English in its subject definition, and the place's and props' names are in English in
//     the shot's words, but never inside a spoken line (<d>...</d>), which stays word for word
//   - a writer that fails leaves the original words and the shot still goes out; an English film makes no call
// No GPU, no ComfyUI: stand-ins for the studio and the writer.
//   node test/film-place-english.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions, namesInEnglish } from '../src/service/productions.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok  ', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.stack || err.message)
  }
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-film-place-en-'))
const touch = (dir, name) => {
  const f = path.join(dir, name)
  fs.writeFileSync(f, 'x')
  return f
}

const PLACE_NL = 'Een eenvoudige binnenwerkplaats met lichtgrijze gemetselde muren en een betonnen vloer.'
const PLACE_EN = 'A simple indoor workshop with light gray brick walls and a concrete floor.'
const DUTCH = [
  [PLACE_NL, PLACE_EN],
  ['Werkplaats', 'Workshop'],
  ['een rode thermoskan met een zilveren dop', 'a red thermos with a silver cap'],
  ['de rode thermoskan', 'the red thermos']
]
const LINE = '<d>[Dutch] Hier, de rode thermoskan uit de werkplaats.</d>'

const film = ({ dutch = true } = {}) => {
  const dir = tmp()
  const sample = touch(dir, 'bram-sample.wav')
  const room = touch(dir, 'workshop.png')
  const thermos = touch(dir, 'thermos.png')
  const studio = { characters: () => [], createProject: (name) => ({ id: 'proj1', name }), getProject: (pid) => ({ id: pid, name: 'x' }), listJobs: () => [], getJob: () => null, facePicture: () => null, gpuBusy: async () => false }
  const films = new Productions({ dataDir: dir, studio: () => studio })
  films.asked = []
  films.askWriter = async (w, { user }) => {
    const { texts } = JSON.parse(user)
    films.asked.push(texts)
    return { english: texts.map((t) => DUTCH.find(([nl]) => nl === t)?.[1] ?? t) }
  }
  const p = films.create({ name: 'Thermos', aspect: '16:9' })
  const place = dutch ? { name: 'Werkplaats', description: PLACE_NL } : { name: 'Workshop', description: PLACE_EN }
  const prop = dutch ? { name: 'de rode thermoskan', description: 'een rode thermoskan met een zilveren dop' } : { name: 'the red thermos', description: 'a red thermos with a silver cap' }
  films.patch(p.id, (q) => {
    q.lookbook = { at: new Date().toISOString() }
    q.locations = [{ id: 'l1', ...place, pictures: [room] }]
    q.props = [{ id: 'pr1', ...prop, pictures: [thermos] }]
    q.cast = [{ as: 'BRAM', characterId: null, description: 'a man in his fifties', face: null, voice: { sample, name: 'bram.wav', language: 'nl', seconds: 9 } }]
    q.settings = { ...(q.settings || {}), lineMode: 'sample' }
    q.scenes = [{ id: 's1', heading: `INT. ${place.name.toUpperCase()} - DAY`, location: place.name, shots: [{ id: 'a', action: `Bram hands ${prop.name} to Lies.`, characters: ['BRAM'], speaker: 'BRAM', line: 'Hier, de rode thermoskan uit de werkplaats.', seconds: 8, prompt: `integrated_multimodal_description: [Shot 1] In the ${place.name}, Bram hands ${prop.name} to Lies and says ${LINE}`, character: 'none', seed: 5 }] }]
  })
  return { dir, films, id: p.id, sample, room, thermos }
}
const request = (films, id) => films.shotRequest(id, 'a', { fromSketch: false, previs: false })

await ok('names go into English outside the spoken lines only, whole names, without doubling "the"', () => {
  const pairs = [['Werkplaats', 'the workshop'], ['de rode thermoskan', 'the red thermos'], ['kist', 'chest']]
  assert.equal(
    namesInEnglish(`Werkplaats. He hands de rode thermoskan over in the werkplaats by a kist, not the kistje. ${LINE}`, pairs),
    `The workshop. He hands the red thermos over in the workshop by a chest, not the kistje. ${LINE}`
  )
  assert.equal(namesInEnglish('In the Workshop.', [['Workshop', 'Workshop']]), 'In the Workshop.', 'already English: unchanged')
  assert.equal(namesInEnglish('An ox.', [['ox', 'cow']]), 'An ox.', 'names of two letters are left alone')
  assert.equal(namesInEnglish('', pairs), '')
})

await ok('a Dutch film: the place line, the prop and the shot words are English, the line stays Dutch', async () => {
  const { dir, films, id, sample, room, thermos } = film()
  const { input } = await request(films, id)
  assert.equal(input.mode, 'reference')
  assert.deepEqual(input.media.map((m) => m.file), [room, thermos, sample], 'the place, the prop, then the voice sample')
  assert.match(input.prompt, /<Subject 1> is the place in <Picture 1>: Workshop, A simple indoor workshop with light gray brick walls and a concrete floor\./)
  assert.match(input.prompt, /<Subject 2> is the red thermos, the prop in <Picture 2>\./)
  assert.match(input.prompt, /In the Workshop, Bram hands the red thermos to Lies/)
  assert.ok(input.prompt.includes(LINE), 'the spoken line word for word')
  const outside = input.prompt.replace(/<d>[\s\S]*?<\/d>/g, '')
  assert.doesNotMatch(outside, /Werkplaats|werkplaats|thermoskan|binnenwerkplaats|gemetselde/, 'no Dutch outside the line')
  assert.equal(films.asked.length, 1, 'one writer call for the place and the prop')
  const p = films.get(id)
  assert.ok(p.locations[0].sketchEn?.key && p.props[0].sketchEn?.key, 'kept on the place and the prop, for the sketches too')
  assert.equal(p.locations[0].description, PLACE_NL, 'the film keeps its own words')
  assert.match(films.find(p, 'a').sh.prompt, /Werkplaats/, 'and the shot keeps its saved prompt')
  await request(films, id)
  assert.equal(films.asked.length, 1, 'the next take asks nothing again')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('words the sketches already put into English cost no call', async () => {
  const a = film()
  await a.films.sketchEnglish(a.id, [{ kind: 'location', id: 'l1', src: ['Werkplaats', PLACE_NL] }, { kind: 'prop', id: 'pr1', src: ['de rode thermoskan', 'een rode thermoskan met een zilveren dop'] }])
  assert.equal(a.films.asked.length, 1)
  const { input } = await request(a.films, a.id)
  assert.equal(a.films.asked.length, 1, 'kept from the sketches')
  assert.match(input.prompt, /: Workshop, A simple indoor workshop/)
  fs.rmSync(a.dir, { recursive: true, force: true })
})

await ok('a writer that fails leaves the original words, and the shot still goes out', async () => {
  const { dir, films, id } = film()
  films.askWriter = async () => {
    throw new Error('The local writer isn’t running.')
  }
  const { input } = await request(films, id)
  assert.match(input.prompt, /<Subject 1> is the place in <Picture 1>: Werkplaats, Een eenvoudige binnenwerkplaats/)
  assert.ok(input.prompt.includes(LINE))
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('an English film makes no writer call and its prompt is as before', async () => {
  const { dir, films, id } = film({ dutch: false })
  const { input } = await request(films, id)
  assert.equal(films.asked.length, 0)
  assert.match(input.prompt, /<Subject 1> is the place in <Picture 1>: Workshop, A simple indoor workshop/)
  assert.match(input.prompt, /<Subject 2> is the red thermos, the prop in <Picture 2>\./)
  assert.match(input.prompt, /In the Workshop, Bram hands the red thermos to Lies/)
  fs.rmSync(dir, { recursive: true, force: true })
})

console.log(`${n - failed}/${n} checks passed`)
if (failed) process.exit(1)
