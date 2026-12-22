// The one model picker (ModelPicker.jsx) and long lists a page at a time (PageKit usePages), 1.3 polish.
import assert from 'node:assert/strict'
import fs from 'node:fs'

let n = 0
let failed = 0
const ok = (name, fn) => {
  n++
  try {
    fn()
    console.log('ok  ', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message.split('\n')[0])
  }
}
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const at = '../src/renderer/src/components/'
const picker = read(`${at}ModelPicker.jsx`)
const matches = new Function(`${picker.slice(picker.indexOf('export const matches'), picker.indexOf('function useExamplesDir')).replace('export ', '')}; return matches`)()

const kling = { name: 'Kling 4.5', tag: 'Kuaishou', line: 'Sharp, fast motion', good: 'Action', cost: '4 credits', facts: [['Length', '3 to 15 s']] }
ok('search looks through the name, maker, words, facts and price, in any order', () => {
  for (const q of ['', 'kling', 'KLING', 'motion sharp', '15 s', 'credits kuaishou']) assert.ok(matches(kling, q), q)
  for (const q of ['seedance', 'kling free']) assert.ok(!matches(kling, q), q)
})
ok('a fact that is not text does not break the search', () => assert.ok(!matches({ name: 'H3', facts: [['Price', { x: 1 }]] }, 'zzz')))
ok('Create (video and picture), Anime and Repair frames all use it, with no card walls left', () => {
  for (const f of ['Create', 'Images', 'Anime', 'FrameRepairPage']) assert.match(read(`${at}${f}.jsx`), /<ModelPicker\s/, f)
  for (const f of ['Create', 'Images', 'Anime']) assert.doesNotMatch(read(`${at}${f}.jsx`), /pk-model-cols|anime-engines|ModelGallery|ModelTicker/, f)
})
ok('a model that is not set up, or cannot take the start, is never picked: it says why', () => {
  assert.match(picker, /if \(!m\.why && !m\.unset\) return onPick\(m\.id\)/)
})
ok('keys: arrows and Enter from the search, Escape closes, Tab stays inside, focus goes back to the bar', () => {
  for (const want of [/'ArrowDown'/, /'ArrowUp'/, /'Enter'/, /'Escape'/, /'Tab'/, /bar\.current\?\.focus\(\)/, /aria-modal="true"/, /role="combobox"/]) assert.match(picker, want)
})
ok('long lists come a page at a time: shots to pick, lines, songs and picture sets', () => {
  for (const [f, call] of [['Library', /usePages\(list, 6/], ['Voices', /usePages\(shown, 20/], ['Music', /usePages\(shown, 15/], ['Images', /usePages\(sets, 24/]]) assert.match(read(`${at}${f}.jsx`), call, f)
})
ok('every sample the picker plays ships with its still', () => {
  const dir = new URL('../resources/examples/', import.meta.url)
  const files = [...read('../src/renderer/src/providers.js').matchAll(/file: '([\w-]+)\.mp4'/g)].map((m) => m[1])
  assert.ok(files.length > 3)
  for (const f of files) for (const ext of ['mp4', 'webp']) assert.ok(fs.existsSync(new URL(`${f}.${ext}`, dir)), `${f}.${ext}`)
})
ok('every picture model has its own cover, said to be cover art', () => {
  const ids = [...read('../src/service/images.js').matchAll(/^ {2,4}id: '([\w-]+)',$/gm), ...read('../src/service/fal.js').matchAll(/^ {4}id: '(fal-[\w-]+)',$/gm)].map((m) => m[1])
  assert.ok(ids.length >= 15, ids.join())
  const seen = new Set()
  for (const id of ids) {
    const f = new URL(`../src/renderer/src/assets/models/${/nano-banana-3$/.test(id) ? 'nano-banana-3' : id}.webp`, import.meta.url)
    assert.ok(fs.existsSync(f), id)
    seen.add(fs.readFileSync(f).toString('base64'))
  }
  assert.equal(seen.size, ids.length, 'no two alike')
  assert.match(read('../src/renderer/src/modelCovers.js'), /not a result from this model/)
})
ok('no long dashes in the picker', () => assert.doesNotMatch(picker, /[—–]/))

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
