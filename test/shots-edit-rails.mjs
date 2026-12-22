// Shots' and Edit's Start new / Continue rows (Matthew 2026-11-30: "how do we do the same with shots, edits pages")
// with covers picked by themselves that the person can change ("lets have it auto pick a cover but they can edit it
// and set their own"), and the shared rows (PosterRails.jsx) all three pages use.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkCover, framePath, frameOf, pickedCover } from '../src/service/covers.js'
import { Edits } from '../src/service/edits.js'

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
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-rails2-'))

await ok('covers: only a picture on this PC; a frame cut once per video and time, again when the video changes', async () => {
  const dir = tmp()
  const pic = path.join(dir, 'a.png')
  fs.writeFileSync(pic, 'x')
  assert.doesNotThrow(() => checkCover(pic))
  assert.doesNotThrow(() => checkCover(null))
  assert.throws(() => checkCover(path.join(dir, 'a.txt')), /Pick a picture/)
  assert.equal(pickedCover(path.join(dir, 'gone.png')), null)
  const vid = path.join(dir, 'take.mp4')
  fs.writeFileSync(vid, 'v1')
  const runs = []
  const run = async (args) => (runs.push(args), fs.writeFileSync(args.at(-1), 'jpg'))
  const f1 = await frameOf(run, vid, 2.5, path.join(dir, 'covers'))
  await frameOf(run, vid, 2.5, path.join(dir, 'covers'))
  assert.equal(runs.length, 1, 'kept')
  assert.deepEqual(runs[0].slice(runs[0].indexOf('-ss'), runs[0].indexOf('-ss') + 4), ['-ss', '2.5', '-i', vid])
  assert.notEqual(framePath(path.join(dir, 'covers'), vid, 3), f1, 'another time, another frame')
  fs.writeFileSync(vid, 'a longer v2')
  assert.notEqual(framePath(path.join(dir, 'covers'), vid, 2.5), f1, 'a changed video is cut again')
  fs.rmSync(dir, { recursive: true, force: true })
})

// an Edits with a stand-in ffprobe and ffmpeg
function edits() {
  const dir = tmp()
  const e = new Edits({ dataDir: dir, ffmpeg: 'ffmpeg' })
  e.probe = async () => ({ kind: 'video', duration: 5, hasAudio: true, width: 1920, height: 1080 })
  const runs = []
  e.run = async (args) => (runs.push(args), fs.writeFileSync(args.at(-1), 'jpg'), Buffer.alloc(0))
  const file = (name) => (fs.writeFileSync(path.join(dir, name), 'x'), path.join(dir, name))
  return { dir, e, runs, file }
}

await ok('an edit from shots: each end to end on V1, in the order picked, named after its shot', async () => {
  const { dir, e, file } = edits()
  const made = await e.fromFiles('Untitled edit', [
    { file: file('b.mp4'), label: 'Kiln Dusk · 2' },
    { file: file('a.mp4'), label: 'Kiln Dusk · 1' }
  ])
  const v1 = made.clips.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
  assert.deepEqual(v1.map((c) => [c.start, made.media[c.media].name]), [
    [0, 'Kiln Dusk · 2'],
    [5, 'Kiln Dusk · 1']
  ])
  assert.equal(e.list()[0].clips, 2)
  await assert.rejects(() => e.fromFiles('x', []), /Pick at least one shot/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('an edit’s cover: the first frame on its timeline by itself; a picked one first; choices from each clip; no reorder', async () => {
  const { dir, e, runs, file } = edits()
  const made = await e.fromFiles('Cut', [
    { file: file('a.mp4'), label: 'One' },
    { file: file('b.mp4'), label: 'Two' }
  ])
  assert.deepEqual([e.list()[0].cover.kind, e.list()[0].cover.path, e.list()[0].coverPicked], ['video', path.join(dir, 'a.mp4'), false])
  const choices = await e.coverChoices(made.id)
  assert.deepEqual(choices.map((c) => c.label), ['0:00 · One', '0:05 · Two'])
  assert.equal(runs.length, 2)
  assert.deepEqual(runs[1].slice(runs[1].indexOf('-ss'), runs[1].indexOf('-ss') + 2), ['-ss', '2.5'], 'the middle of the clip')
  const before = e.get(made.id).updatedAt
  await new Promise((r) => setTimeout(r, 5))
  e.setCover(made.id, choices[1].file)
  assert.equal(e.get(made.id).updatedAt, before, 'a cover is not work on the edit')
  assert.deepEqual([e.list()[0].cover.path, e.list()[0].cover.kind, e.list()[0].coverPicked], [choices[1].file, 'picture', true])
  assert.throws(() => e.setCover(made.id, file('notes.txt')), /Pick a picture/)
  e.setCover(made.id, null)
  assert.equal(e.list()[0].cover.kind, 'video')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a shot’s cover: picked and kept on the shot, checked, and the list keeps the take as the automatic one', () => {
  const src = read('../src/service/studio.js')
  assert.match(src, /setProjectCover\(id, file = null\) \{\s*checkCover\(file\)/)
  const main = read('../src/main/index.js')
  assert.match(main, /coverPicture: picked, coverPicked: !!picked, finals: finals\.length, previews: previews\.length/)
  assert.match(main, /handle\('projects:coverChoices'/)
  assert.match(main, /handle\('edits:fromShots'/)
  assert.match(main, /\$\{o\.kind === 'final' \? 'Finished' : `Take \$\{o\.candidate\}`\}/)
})

// the all-pages redesign (2026-12-21) made Shots' six posters four New shot from buttons and its Continue row the
// Pick a take / Rendering / Finished groups; the order and the way into Create are the same
await ok('Shots: waiting for a pick first, then rendering, then the newest; New shot from opens Create on its way', async () => {
  const ui = read('../src/renderer/src/components/Library.jsx')
  const rank = (p) => (p.previews && !p.finals && !p.running ? 0 : p.running ? 1 : 2)
  assert.match(ui, /export const shotRank = \(p\) => \(p\.previews && !p\.finals && !p\.running \? 0 : p\.running \? 1 : 2\)/)
  const shots = [
    { id: 'done', previews: 3, finals: 1, updatedAt: '3' },
    { id: 'run', previews: 0, running: true, updatedAt: '1' },
    { id: 'pick', previews: 3, finals: 0, updatedAt: '2' },
    { id: 'old', previews: 3, finals: 1, updatedAt: '0' }
  ]
  assert.deepEqual([...shots].sort((a, b) => rank(a) - rank(b) || String(b.updatedAt).localeCompare(String(a.updatedAt))).map((s) => s.id), ['pick', 'run', 'done', 'old'])
  for (const m of ['text', 'frames', 'reference', 'continue']) assert.match(ui, new RegExp(`\\{ id: '${m}', name:`))
  assert.match(ui, /new CustomEvent\('iv:go', \{ detail: \{ page: 'create', create: 'video', mode: k\.id \} \}\)/)
  assert.match(ui, /Keyframes and Sequences live in Workflows/)
  assert.match(ui, /<StartButtons label="New shot from"/)
})

await ok('Edit: a blank timeline, a film’s cut, your shots, a website promo; the pickers and the cover', () => {
  const ui = read('../src/renderer/src/components/Edit.jsx')
  for (const k of ['blank', 'film', 'shots', 'site']) assert.match(ui, new RegExp(`\\{ id: '${k}', name:`))
  assert.match(ui, /openEdit\(p\.editId \|\| \(await window\.ivstudio\.productions\.roughCut\(p\.id\)\)\.editId\)/, 'a film opens its cut, cutting it first when it has none')
  assert.match(ui, /window\.ivstudio\.edits\.fromShots\(ids, 'Untitled edit'\)/)
  assert.match(ui, /<EditRails list=\{list\}/)
  assert.match(read('../src/preload/index.js'), /setCover: call\('edits:setCover'\),\s*coverChoices: call\('edits:coverChoices'\),\s*fromShots: call\('edits:fromShots'\)/)
})

await ok('one set of rows for all three pages: wheel, keys, a take that plays under the pointer, and ticking in order', () => {
  const rails = read('../src/renderer/src/components/PosterRails.jsx')
  assert.match(rails, /addEventListener\('wheel', wheel, \{ passive: false \}\)/)
  assert.match(rails, /e\.key !== 'ArrowRight' && e\.key !== 'ArrowLeft'/)
  assert.match(rails, /onMouseEnter=\{\(\) => play\(true\)\} onMouseLeave=\{\(\) => play\(false\)\}/)
  assert.match(rails, /setOn\(\(cur\) => \(cur\.includes\(it\.id\)/, 'quick ticks all count')
  for (const page of ['Projects', 'Library', 'Edit']) assert.match(read(`../src/renderer/src/components/${page}.jsx`), /from '\.\/PosterRails'/)
  assert.doesNotMatch(read('../src/renderer/src/components/Projects.jsx'), /function Rail\(|function CoverPicker\(/, 'Projects uses the shared rows')
  // a tall take aims at its top, where faces are (Matthew: "not be a head cut off")
  assert.match(rails, /export const focusOf = \(aspect\) => \(TALL\.includes\(aspect\) \? '12%'/)
  assert.match(read('../src/renderer/src/studio.css'), /object-position: center var\(--focus, 38%\)/)
  assert.doesNotMatch(rails, /—/, 'no em dashes')
})

console.log(`\npassed ${n - failed}, failed ${failed}`)
process.exit(failed ? 1 : 0)
