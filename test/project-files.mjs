// A project's own files (Projects → Files, src/service/productions.js): add from this PC or the Library, use them as
// cover, face, place, prop, product, music or in the cut, take them out, and an empty project that picks a kind
// later. No models, network or GPU. Run: node test/project-files.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import binaries from 'ffmpeg-ffprobe-static'
import { Edits } from '../src/service/edits.js'
import { Productions, fileKind } from '../src/service/productions.js'

let passed = 0
const failed = []
async function check(name, fn) {
  try {
    await fn()
    passed++
    console.log(`ok   ${name}`)
  } catch (err) {
    failed.push(name)
    console.log(`FAIL ${name}: ${err.message}`)
  }
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-projfiles-'))
const edits = new Edits({ dataDir, ffmpeg: binaries.ffmpegPath, ffprobe: binaries.ffprobePath })
const studio = { characters: () => [], listProjects: () => [], getProject: () => null }
const prods = new Productions({ dataDir, studio: () => studio, edits, localCopy: async (f) => f })
const run = (args) => edits.run(['-v', 'error', '-y', ...args])
const pic = path.join(dataDir, 'pc', 'face.png')
const place = path.join(dataDir, 'pc', 'street.jpg')
const clip = path.join(dataDir, 'pc', 'b-roll.mp4')
const song = path.join(dataDir, 'pc', 'theme.wav')
const text = path.join(dataDir, 'pc', 'notes.txt')
fs.mkdirSync(path.dirname(pic), { recursive: true })
await run(['-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', pic])
await run(['-f', 'lavfi', '-i', 'color=blue:s=64x64', '-frames:v', '1', place])
await run(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=24', '-frames:v', '24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip])
await run(['-f', 'lavfi', '-i', 'sine=f=440:d=1', song])
fs.writeFileSync(text, 'not media')

await check('file kinds come from the extension', () => {
  assert.equal(fileKind('a.PNG'), 'picture')
  assert.equal(fileKind('a.m4v'), 'video')
  assert.equal(fileKind('a.flac'), 'sound')
  assert.equal(fileKind('a.txt'), null)
})

const film = prods.create({ name: 'The Last Bakery', aspect: '16:9', targetSeconds: 60 })
await check('a new project starts with no files', () => assert.deepEqual(prods.files(film.id), []))

await check('adding files keeps only the path, with where it came from', () => {
  const r = prods.addFiles(film.id, [pic, { path: clip, source: 'library', label: 'Shot 3 · final' }, song])
  assert.equal(r.added.length, 3)
  const f = prods.files(film.id)
  assert.deepEqual(f.map((x) => x.kind), ['picture', 'video', 'sound'])
  assert.equal(f[1].source, 'library')
  assert.equal(f[1].label, 'Shot 3 · final')
  assert.equal(f[0].source, 'pc')
  assert.ok(f.every((x) => !x.missing && x.uses.length === 0))
  assert.ok(fs.existsSync(pic), 'the file stays where it was')
})
await check('the same file twice is added once', () => {
  // Windows and Mac read FACE.PNG as face.png; on Linux it would be another file.
  const r = prods.addFiles(film.id, [process.platform === 'linux' ? pic : pic.toUpperCase()])
  assert.equal(r.added.length, 0)
  assert.equal(prods.files(film.id).length, 3)
})
await check('not media, a missing file or a relative path is refused', () => {
  assert.throws(() => prods.addFiles(film.id, [text]), /isn't a picture, video or sound/)
  assert.throws(() => prods.addFiles(film.id, [path.join(dataDir, 'nope.png')]), /No file/)
  assert.throws(() => prods.addFiles(film.id, ['face.png']), /No file/)
  assert.equal(prods.files(film.id).length, 3)
})
await check('the list shows a file count per project', () => {
  assert.equal(prods.list().find((p) => p.id === film.id).files, 3)
})

const fid = (kind) => prods.files(film.id).find((x) => x.kind === kind).id
await check('a picture becomes the cover', async () => {
  const f = await prods.useFile(film.id, fid('picture'), { as: 'cover' })
  assert.equal(prods.get(film.id).cover, pic)
  assert.deepEqual(f.uses.map((u) => u.as), ['cover'])
})
await check('a picture becomes a made-up role’s face (copied into the film, as Use a face does)', async () => {
  const f = await prods.useFile(film.id, fid('picture'), { as: 'face', role: 'Mara Quinn' })
  const c = prods.get(film.id).cast.find((x) => x.as === 'Mara Quinn')
  assert.ok(c?.face && fs.existsSync(c.face))
  assert.ok(f.uses.some((u) => u.as === 'face' && u.role === 'Mara'))
})
await check('a picture becomes a new place, then joins it again without a copy', async () => {
  prods.addFiles(film.id, [place])
  const id = prods.files(film.id).find((x) => x.path === place).id
  const f = await prods.useFile(film.id, id, { as: 'place', name: 'Bakery' })
  const loc = prods.get(film.id).locations.find((l) => l.name === 'Bakery')
  assert.deepEqual(loc.pictures, [place])
  await prods.useFile(film.id, id, { as: 'place', placeId: loc.id })
  assert.deepEqual(prods.get(film.id).locations.find((l) => l.id === loc.id).pictures, [place])
  assert.equal(f.uses.filter((u) => u.as === 'place').length, 1)
})
await check('a picture becomes a prop', async () => {
  const id = prods.files(film.id).find((x) => x.path === place).id
  await prods.useFile(film.id, id, { as: 'prop', name: 'Bike' })
  assert.deepEqual(prods.get(film.id).props.find((x) => x.name === 'Bike').pictures, [place])
})
await check('a sound becomes the music', async () => {
  await prods.useFile(film.id, fid('sound'), { as: 'music' })
  assert.equal(prods.get(film.id).music.file, song)
})
await check('a video goes into the cut’s media, making the cut if there is none', async () => {
  const f = await prods.useFile(film.id, fid('video'), { as: 'cut' })
  const p = prods.get(film.id)
  assert.ok(p.editId)
  const e = edits.get(p.editId)
  assert.ok(Object.values(e.media).some((m) => m.path === clip))
  assert.ok(f.uses.some((u) => u.as === 'cut' && u.editId === p.editId))
  await prods.useFile(film.id, fid('video'), { as: 'cut' })
  assert.equal(Object.values(edits.get(p.editId).media).filter((m) => m.path === clip).length, 1, 'not added twice')
})
await check('a file can’t be used for what it isn’t', async () => {
  await assert.rejects(prods.useFile(film.id, fid('sound'), { as: 'cover' }), /can't be used/)
  await assert.rejects(prods.useFile(film.id, fid('video'), { as: 'face', role: 'Theo' }), /can't be used/)
  await assert.rejects(prods.useFile(film.id, fid('picture'), { as: 'product' }), /only for a commercial/)
  await assert.rejects(prods.useFile(film.id, fid('picture'), { as: 'face' }), /whose face/)
  await assert.rejects(prods.useFile(film.id, fid('picture'), { as: 'nonsense' }), /as must be/)
  await assert.rejects(prods.useFile(film.id, 'nope', { as: 'cover' }), /isn’t in this project/)
})
await check('one cover at a time: a new cover takes the mark off the old one', async () => {
  const id = prods.files(film.id).find((x) => x.path === place).id
  await prods.useFile(film.id, id, { as: 'cover' })
  const f = prods.files(film.id)
  assert.ok(!f.find((x) => x.path === pic).uses.some((u) => u.as === 'cover'))
  assert.ok(f.find((x) => x.path === place).uses.some((u) => u.as === 'cover'))
})
await check('taking a file out keeps it on disk and keeps what it was used for', () => {
  const id = fid('sound')
  prods.removeFile(film.id, id)
  assert.ok(fs.existsSync(song))
  assert.equal(prods.get(film.id).music.file, song)
  assert.ok(!prods.files(film.id).some((x) => x.id === id))
})
await check('a moved file shows as missing and can’t be used', async () => {
  const moved = path.join(dataDir, 'pc', 'gone.png')
  fs.copyFileSync(pic, moved)
  prods.addFiles(film.id, [moved])
  fs.rmSync(moved)
  const f = prods.files(film.id).find((x) => x.path === moved)
  assert.equal(f.missing, true)
  await assert.rejects(prods.useFile(film.id, f.id, { as: 'cover' }), /missing/)
})

await check('an empty project has no kind, then picks a commercial and keeps its files', async () => {
  const p = prods.create({ kind: 'open' })
  assert.equal(p.kind, 'open')
  assert.equal(p.name, 'Untitled project')
  assert.equal(prods.list().find((x) => x.id === p.id).kind, 'open')
  prods.addFiles(p.id, [pic, clip])
  await assert.rejects(prods.useFile(p.id, prods.files(p.id)[0].id, { as: 'face', role: 'Mara' }), /film or a commercial/)
  await prods.useFile(p.id, prods.files(p.id)[0].id, { as: 'cover' })
  const q = prods.update(p.id, { kind: 'ad' })
  assert.equal(q.kind, 'ad')
  assert.equal(q.step, 'idea')
  assert.ok(q.ad?.product)
  assert.equal(prods.files(p.id).length, 2)
  await prods.useFile(p.id, prods.files(p.id)[0].id, { as: 'product' })
  assert.deepEqual(prods.get(p.id).ad.product.pictures, [pic])
  assert.throws(() => prods.update(p.id, { kind: 'short' }), /Only an empty project/)
})
await check('an old project without a files list opens as before', () => {
  const p = prods.create({ name: 'Old one' })
  const raw = JSON.parse(fs.readFileSync(prods.file(p.id), 'utf8'))
  delete raw.files
  fs.writeFileSync(prods.file(p.id), JSON.stringify(raw))
  assert.deepEqual(prods.files(p.id), [])
  assert.equal(prods.list().find((x) => x.id === p.id).files, 0)
  assert.equal(prods.list().find((x) => x.id === p.id).kind, 'short')
})

console.log(`\n${passed}/${passed + failed.length} passed`)
fs.rmSync(dataDir, { recursive: true, force: true })
process.exit(failed.length ? 1 : 0)
