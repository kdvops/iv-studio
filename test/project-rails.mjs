// Projects' Start new / Continue rows (Matthew 2026-11-30: "lets make new more visible ... netflix style that you can
// mouse wheel or arrow through") and picking a project's cover ("of course we gotta let them pick the cover").
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'
import { MusicVideos } from '../src/service/musicvideo.js'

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
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')

function film() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-rails-'))
  const file = (name) => (fs.writeFileSync(path.join(dir, name), 'x'), path.join(dir, name))
  const studio = { characters: () => [], listJobs: () => [], refreshJob: async () => {}, gpuBusy: async () => false }
  const films = new Productions({ dataDir: dir, studio: () => studio })
  const p = films.create({ name: 'Kiln Dusk', script: 'EXT. POTTERY YARD - DUSK\n\nTess sets down the cups.\n' })
  return { dir, films, id: p.id, file }
}

await ok('a film’s automatic cover: a sketch, else the look book’s place, else its prop', () => {
  const { dir, films, id, file } = film()
  assert.equal(films.list()[0].cover, null)
  const prop = file('cups.png')
  films.update(id, { props: [{ name: 'cups', pictures: [prop] }] })
  assert.equal(films.list()[0].cover, prop)
  const yard = file('yard.jpg')
  films.update(id, { locations: [{ name: 'Pottery Yard', pictures: [path.join(dir, 'gone.jpg'), yard] }] })
  assert.equal(films.list()[0].cover, yard, 'a picture that is gone is skipped')
  assert.equal(films.list()[0].coverPicked, false)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('picking the cover: kept first, checked, back to automatic, and it doesn’t move the film up the row', () => {
  const { dir, films, id, file } = film()
  const yard = file('yard.jpg')
  films.update(id, { locations: [{ name: 'Pottery Yard', pictures: [yard] }] })
  const before = films.get(id).updatedAt
  const mine = file('mine.webp')
  films.setCover(id, mine)
  const l = films.list()[0]
  assert.deepEqual([l.cover, l.coverPicked], [mine, true])
  assert.equal(films.get(id).updatedAt, before)
  assert.throws(() => films.setCover(id, file('notes.txt')), /Pick a picture \(PNG, JPG or WebP\)/)
  assert.throws(() => films.setCover(id, path.join(dir, 'missing.jpg')), /Pick a picture/)
  films.setCover(id, null)
  assert.deepEqual([films.list()[0].cover, films.list()[0].coverPicked], [yard, false])
  // a picked cover that was deleted falls back to the automatic one
  films.setCover(id, mine)
  fs.rmSync(mine)
  assert.equal(films.list()[0].cover, yard)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the cover choices: a frame from each filmed shot, the sketches and the look book, each once', async () => {
  const { dir, films, id, file } = film()
  const sc = films.get(id).scenes[0]
  let p = films.editShot(id, sc.id, null, { add: true, action: 'Tess sets the tray of cups on the shelf.', seconds: 5, prompt: 'x' })
  p = films.editShot(id, sc.id, p.scenes[0].shots[0].id, { add: true, action: 'Close on the cups.', seconds: 4, prompt: 'x' })
  const [s1, s2] = films.get(id).scenes[0].shots
  const sketch = file('sketch2.png')
  films.patch(id, (q) => (q.scenes[0].shots[1].sketch = sketch))
  const yard = file('yard.jpg')
  films.update(id, { locations: [{ name: 'Pottery Yard', pictures: [yard, yard] }] })
  const take = file('take1.mp4')
  films.view = async () => {
    const q = films.get(id)
    return { ...q, scenes: q.scenes.map((x) => ({ ...x, shots: x.shots.map((sh) => ({ ...sh, state: sh.id === s1.id ? { final: { path: take } } : { candidates: [] } })) })) }
  }
  films.localCopy = async (o) => o.path
  films.mediaSeconds = async () => 5
  const runs = []
  films.edits = {
    run: async (args) => {
      runs.push(args)
      fs.writeFileSync(args.at(-1), 'jpg')
      return Buffer.alloc(0)
    }
  }
  const c = await films.coverChoices(id)
  assert.deepEqual(
    c.map((x) => [x.kind, x.label]),
    [
      ['frame', 'Shot 1: Tess sets the tray of cups on the shelf.'],
      ['sketch', 'Shot 2 sketch'],
      ['place', 'Pottery Yard']
    ]
  )
  assert.ok(c[0].file.includes(path.join('productions', 'covers', id)))
  assert.deepEqual(runs[0].slice(runs[0].indexOf('-ss'), runs[0].indexOf('-ss') + 2), ['-ss', '2.5'], 'from the middle of the take')
  // cut once: asking again reuses the frame
  await films.coverChoices(id)
  assert.equal(runs.length, 1)
  void s2
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a music video’s cover: saved, checked, listed, and it doesn’t move the video up the row', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-rails-'))
  const mvs = new MusicVideos({ dataDir: dir, edits: {} })
  const m = { id: 'mv1', name: 'Kiln Morning', idea: '', aspect: '16:9', cast: [], song: { file: 'x.wav', name: 'x', duration: 12 }, refs: [], scenes: [], sceneJobs: {}, jobs: [], edits: [], createdAt: '2026-11-30' }
  mvs.write(m)
  const before = mvs.get('mv1').updatedAt
  const pic = path.join(dir, 'cover.jpg')
  fs.writeFileSync(pic, 'x')
  mvs.save('mv1', { cover: pic })
  assert.equal(mvs.get('mv1').updatedAt, before)
  assert.deepEqual([mvs.list()[0].cover, mvs.list()[0].coverPicked], [pic, true])
  assert.throws(() => mvs.save('mv1', { cover: path.join(dir, 'nope.jpg') }), /Pick a picture/)
  mvs.save('mv1', { cover: null })
  assert.equal(mvs.list()[0].cover, null)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the window: Start something cards, one list of projects, rows that scroll with arrows, wheel and keys, and the cover picker', () => {
  const ui = read('../src/renderer/src/components/Projects.jsx')
  assert.match(ui, /title="Start something"/)
  assert.match(ui, /title="Your projects"/)
  assert.doesNotMatch(ui, /<StartRails|<Rail /, 'no second copy of the newest projects')
  for (const k of ['film', 'ad', 'mv', 'site']) assert.match(ui, new RegExp(`\\{ id: '${k}', name:`))
  // the rows themselves are shared with Shots and Edit (PosterRails.jsx)
  const rails = read('../src/renderer/src/components/PosterRails.jsx')
  assert.match(rails, /addEventListener\('wheel', wheel, \{ passive: false \}\)/, 'the wheel moves the row')
  assert.match(rails, /e\.key !== 'ArrowRight' && e\.key !== 'ArrowLeft'/, 'arrow keys move between posters')
  assert.match(rails, /className="proj-poster-cover-btn mono"/)
  assert.match(rails, /window\.ivstudio\.files\.pick\('picture'\)/)
  assert.match(ui, /P\(\)\.setCover\(covering\.id, file\)/)
  assert.match(ui, /label: 'Change the cover', onClick: \(\) => setCovering\(p\)/)
  assert.match(read('../src/preload/index.js'), /coverChoices: call\('productions:coverChoices'\),\s*setCover: call\('productions:setCover'\)/)
  const css = read('../src/renderer/src/studio.css')
  assert.match(css, /\.proj-rail-arrow \{[\s\S]*?width: 46px;[\s\S]*?height: 46px;/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.proj-poster,/)
  const block = ui.slice(ui.indexOf('// Start something: each kind'), ui.indexOf('export function ProjectsList'))
  assert.doesNotMatch(block, /—/, 'no em dashes')
})

console.log(`\npassed ${n - failed}, failed ${failed}`)
process.exit(failed ? 1 : 0)
