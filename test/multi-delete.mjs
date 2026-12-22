// Select, then Delete (Library, Shots, Create → Image's pictures, a shot's runs): the picking (multiselect.js), the
// confirm rules and words (bulkrules.js), and the batch in the main process (bulkdelete.js) on a scratch data folder
// with IV Studio's own services: records gone, files moved to a stand-in Recycle Bin (never deleted outright), files an
// edit uses kept, anything rendering or queued left out, one failure reported while the rest go, Incognito's private
// render folders moved too, and nothing outside the data folder touched.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clickSelect, pruneTo, rangeKeys, selectAll, selectWords, toggleKey, typingIn } from '../src/renderer/src/multiselect.js'
import { TYPE_FROM, doneMessage, namesOf, runFamily, typedConfirm, typedOk, whyCounts } from '../src/service/bulkrules.js'
import { bulkDeleter, insideDir, trashTo, usesIndex } from '../src/service/bulkdelete.js'
import { Studio } from '../src/service/studio.js'
import { Images } from '../src/service/images.js'
import { Music } from '../src/service/music.js'
import { Sounds } from '../src/service/sounds.js'
import { FreefieldApps } from '../src/service/freefield.js'
import { Edits } from '../src/service/edits.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log('ok ', name))
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ivbulk-'))
const put = (file, text = 'x') => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, text), file)
const json = (file, v) => put(file, JSON.stringify(v, null, 1))

// ---------- picking ----------
await ok('click toggles one; a second click takes it back', () => {
  const order = ['a', 'b', 'c', 'd', 'e']
  let st = clickSelect({}, 'b', order)
  assert.deepEqual([...st.sel], ['b'])
  assert.equal(st.anchor, 'b')
  st = clickSelect(st, 'b', order)
  assert.deepEqual([...st.sel], [])
  assert.deepEqual([...toggleKey(new Set(['x']), 'y')].sort(), ['x', 'y'])
})

await ok('Shift+click takes the range from the last one clicked, either way, and the anchor stays', () => {
  const order = ['a', 'b', 'c', 'd', 'e', 'f']
  let st = clickSelect({}, 'b', order)
  st = clickSelect(st, 'e', order, { shift: true })
  assert.deepEqual([...st.sel].sort(), ['b', 'c', 'd', 'e'])
  assert.equal(st.anchor, 'b')
  st = clickSelect({ sel: new Set(), anchor: 'e' }, 'a', order, { shift: true })
  assert.deepEqual([...st.sel].sort(), ['a', 'b', 'c', 'd', 'e'])
  // no anchor yet: Shift+click is a plain click
  assert.deepEqual([...clickSelect({}, 'c', order, { shift: true }).sel], ['c'])
  assert.deepEqual(rangeKeys(order, 'f', 'd'), ['d', 'e', 'f'])
  // an anchor the filter has since hidden: a plain toggle
  assert.deepEqual([...clickSelect({ sel: new Set(), anchor: 'zz' }, 'c', order, { shift: true }).sel], ['c'])
})

await ok('Select all takes everything the filter and search leave, shown or further down; the bar says which', () => {
  const everything = Array.from({ length: 240 }, (_, i) => `image:${i}`)
  const matching = everything.filter((k) => Number(k.split(':')[1]) % 2 === 0) // the filter leaves 120
  const sel = selectAll(matching)
  assert.equal(sel.size, 120)
  assert.ok(!sel.has('image:1'), 'a picture the filter hides is never picked')
  const w = selectWords(sel.size, { matching: 120, shown: 36 })
  assert.equal(w.all, 'Select all 120')
  assert.equal(w.count, 'All 120 selected')
  assert.match(w.hint, /84 further down/)
  assert.equal(selectWords(3, { matching: 10, shown: 10 }).all, 'Select all')
  assert.equal(selectWords(3, { matching: 10, shown: 10 }).count, '3 selected')
  assert.equal(selectWords(0, { matching: 10 }).count, 'Nothing selected')
  // the filter changes: only what still matches stays picked
  const kept = pruneTo(new Set(['image:0', 'image:1', 'image:2']), matching)
  assert.deepEqual([...kept], ['image:0', 'image:2'])
  const same = new Set(['image:0'])
  assert.equal(pruneTo(same, matching), same, 'nothing to drop: the same set, so the page doesn’t redraw')
  assert.equal(typingIn({ tagName: 'INPUT' }), true)
  assert.equal(typingIn({ tagName: 'BUTTON' }), false)
})

// ---------- the confirm rules and words ----------
await ok('the typed confirm: from 20, or when anything is in use; the number or DELETE', () => {
  assert.equal(TYPE_FROM, 20)
  assert.equal(typedConfirm({ count: 19 }), false)
  assert.equal(typedConfirm({ count: 20 }), true)
  assert.equal(typedConfirm({ count: 2, inUse: 1 }), true)
  assert.equal(typedOk('24', 24), true)
  assert.equal(typedOk(' delete ', 24), true)
  assert.equal(typedOk('DELETE', 3), true)
  assert.equal(typedOk('23', 24), false)
  assert.equal(typedOk('', 24), false)
  assert.equal(typedOk('yes', 24), false)
})

await ok('the toast: what went, what was left out and why, what failed', () => {
  const m = doneMessage({ removed: [{ name: 'a' }, { name: 'b' }], skipped: [{ name: 'c', why: 'rendering' }, { name: 'd', why: 'rendering' }, { name: 'e', why: 'waiting in Finals' }], failed: [{ name: 'Fox', error: 'The file is open in another program.' }], trashed: 3 })
  assert.equal(m, 'Deleted 2. 3 files went to the Recycle Bin. Left out 3: 2 rendering, 1 waiting in Finals. 1 couldn’t be deleted: “Fox”: The file is open in another program.')
  assert.equal(doneMessage({}), 'Nothing was deleted.')
  assert.equal(whyCounts([{ why: 'x' }]), '1 x')
  assert.equal(namesOf(['a', 'b', 'c', 'd', 'e']), '“a”, “b”, “c” and 2 more')
  assert.equal(namesOf(['a', 'b']), '“a” and “b”')
})

await ok('a run goes with its finishes and their enhanced copies, never its neighbours', () => {
  const jobs = [{ id: 'r1', kind: 'previews' }, { id: 'f1', kind: 'finish', parent: 'r1' }, { id: 'e1', kind: 'enhance', parent: 'f1' }, { id: 'r2', kind: 'previews' }, { id: 'f2', kind: 'finish', parent: 'r2' }]
  assert.deepEqual(runFamily(jobs, ['r1']).sort(), ['e1', 'f1', 'r1'])
  assert.deepEqual(runFamily(jobs, []).sort(), [])
})

await ok('who uses a file or an id: edits, films and sequences, never the thing itself', () => {
  const u = usesIndex([
    { label: 'the edit “Cut”', owner: 'edit:e1', record: { media: { m1: { file: 'C:\\data\\images\\a.png' } }, exports: [{ file: 'C:\\out\\cut.mp4' }] } },
    { label: 'the film “Night”', owner: 'film:f1', record: { scenes: [{ shots: [{ projectId: 'proj1234' }] }] } }
  ])
  assert.ok(u.files.has(process.platform === 'win32' ? 'c:\\data\\images\\a.png' : path.resolve('C:\\data\\images\\a.png')))
  assert.equal([...u.ids.get('proj1234')][0].label, 'the film “Night”')
  assert.equal(insideDir('/a/b/c', '/a/b'), true)
  assert.equal(insideDir('/a/b', '/a/b'), false)
  assert.equal(insideDir('/a/bc', '/a/b'), false)
})

// ---------- the batch on a scratch data folder ----------
const RES = path.resolve('resources')
function world({ trash, films = [], queueItems = [] } = {}) {
  const root = tmp()
  const data = path.join(root, 'data')
  const bin = path.join(root, 'recycle-bin')
  const outside = put(path.join(root, 'not-iv-studio', 'keep-me.png'), 'mine')
  fs.mkdirSync(data, { recursive: true })
  const studio = new Studio({ dataDir: data, resourcesDir: RES, comfyUrl: 'http://127.0.0.1:9' })
  const images = new Images({ studio, dataDir: data })
  const music = new Music({ studio, dataDir: data, probe: async () => ({}) })
  const sounds = new Sounds({ studio, dataDir: data, probe: async () => ({}) })
  const clipfx = new FreefieldApps({ resourcesDir: RES, dataDir: data, studio: () => studio })
  const edits = new Edits({ dataDir: data })
  // voice lines as Voices keeps them (voices/lines.json); its engine isn't needed to delete one
  const linesFile = path.join(data, 'voices', 'lines.json')
  const voices = {
    allLines: () => JSON.parse(fs.readFileSync(linesFile, 'utf8')),
    deleteLine(id, { files = true } = {}) {
      const all = this.allLines()
      const line = all.find((l) => l.id === id)
      json(linesFile, all.filter((l) => l.id !== id))
      if (files) fs.rmSync(line.file, { force: true })
    }
  }
  const productions = { list: () => films.map((f) => ({ id: f.id, name: f.name })), get: (id) => films.find((f) => f.id === id) }
  const queue = { list: () => queueItems }
  const bulk = bulkDeleter({ dataDir: data, studio, images, music, sounds, voices, clipfx, edits, productions, queue, trash: trash || trashTo(bin), providerName: () => 'A Higgsfield render' })
  const project = (id, name, jobs, extra = {}) => {
    for (const j of jobs) json(studio.jobFile(j.id), { status: 'success', outputs: [], createdAt: new Date().toISOString(), ...j })
    json(studio.projectFile(id), { id, name, createdAt: 'x', updatedAt: new Date().toISOString(), jobs: jobs.map((j) => j.id), sequenceId: null, ...extra })
  }
  return { root, data, bin, outside, studio, images, music, sounds, clipfx, edits, voices, linesFile, bulk, project }
}
const binFiles = (w) => (fs.existsSync(w.bin) ? fs.readdirSync(w.bin).sort() : [])

await ok('a mixed Library batch: what goes, what stays, and what is left out with its reason', async () => {
  const queueItems = [{ id: 'q1', list: 'finals', kind: 'finish', status: 'waiting', input: { jobId: 'j3' } }]
  const w = world({ queueItems })
  const comfyOut = put(path.join(w.root, 'ComfyUI', 'output', 'take.mp4'))
  w.project('p1', 'Fox', [{ id: 'j1', kind: 'previews', outputs: [{ kind: 'preview', candidate: 1, path: comfyOut }] }])
  w.project('p2', 'Rain', [{ id: 'j2', kind: 'previews', status: 'running' }])
  w.project('p3', 'Snow', [{ id: 'j3', kind: 'previews' }])
  const pics = [put(path.join(w.data, 'images', 'a.png')), put(path.join(w.data, 'images', 'b.png'))]
  w.images.saveAll([{ id: 'i1', name: 'Cats', status: 'success', files: pics, projectId: 'none' }, { id: 'i2', name: 'Dogs', status: 'running', files: [], jobId: 'x', projectId: 'none' }])
  const song = put(path.join(w.data, 'music', 'song.mp3'))
  w.music.saveAll([{ id: 'm1', name: 'Tune', status: 'success', file: song, projectId: 'none' }])
  const snd = put(path.join(w.data, 'sounds', 'rain.wav'))
  w.sounds.saveAll([{ id: 's1', name: 'Rain', status: 'success', files: [{ file: snd }], projectId: 'none' }])
  const line = put(path.join(w.data, 'voices', 'lines', 'hi.wav'))
  json(w.linesFile, [{ id: 'l1', text: 'Hi there.', file: line }])
  const fx = put(path.join(w.data, 'clipfx', 'fx.mp4'))
  w.clipfx.record({ id: 'c1', title: 'New angle', status: 'success', files: [{ kind: 'video', file: fx }] })
  const e = w.edits.create('Trailer')
  const exp = put(path.join(w.data, 'exports', 'trailer.mp4'))
  w.edits.write({ ...w.edits.get(e.id), exports: [{ file: exp }] })

  const keys = ['project:p1', 'project:p2', 'project:p3', 'image:i1', 'image:i2', 'music:m1', 'sound:s1', 'line:l1', 'clipfx:c1', `edit:${e.id}`, 'provider:hf:1', 'image:gone']
  const plan = w.bulk.plan(keys)
  assert.deepEqual(plan.go.map((g) => g.key), ['project:p1', 'image:i1', 'music:m1', 'sound:s1', 'line:l1', 'clipfx:c1', `edit:${e.id}`])
  assert.deepEqual(Object.fromEntries(plan.skip.map((s) => [s.key, s.why])), { 'project:p2': 'rendering', 'project:p3': 'waiting in Finals', 'image:i2': 'still being made', 'provider:hf:1': 'kept in your provider account', 'image:gone': 'gone already' })
  assert.equal(plan.typed, false)
  assert.equal(plan.files, 7)
  assert.equal(plan.title, 'Delete 7 items?')
  assert.match(plan.removes.join(' '), /1 shot, 1 picture set, 1 song, 1 sound, 1 voice line, 1 effect and 1 set of edit exports leave IV Studio/)
  assert.match(plan.removes.join(' '), /7 files IV Studio kept are moved to the Recycle Bin/)
  assert.match(plan.stays.join(' '), /Their videos stay in ComfyUI’s output folder/)
  assert.match(plan.stays.join(' '), /ComfyUI’s own copies stay/)
  assert.equal(plan.go[0].thumb.type, 'video')
  assert.equal(plan.go[1].thumb.path, pics[0])
  assert.ok(!('units' in plan), 'the window never gets the delete functions')
  assert.ok(!/\u2014/.test(JSON.stringify(plan)), 'no long dashes')

  // Cancel changes nothing: planning touched nothing
  assert.ok([...pics, song, snd, line, fx, exp, comfyOut].every((f) => fs.existsSync(f)))

  const r = await w.bulk.run(keys)
  assert.equal(r.removed.length, 7)
  assert.equal(r.failed.length, 0)
  assert.equal(r.trashed, 7)
  assert.equal(r.skipped.length, 5)
  // records gone
  assert.equal(fs.existsSync(w.studio.projectFile('p1')), false)
  assert.equal(fs.existsSync(w.studio.jobFile('j1')), false)
  assert.deepEqual(w.images.all().map((x) => x.id), ['i2'])
  assert.deepEqual(w.music.all(), [])
  assert.deepEqual(w.sounds.all(), [])
  assert.deepEqual(w.voices.allLines(), [])
  assert.deepEqual(w.clipfx.runs(), [])
  assert.deepEqual(w.edits.get(e.id).exports, [])
  assert.equal(w.edits.get(e.id).name, 'Trailer', 'the edit itself stays')
  // files moved to the stand-in Recycle Bin, not deleted outright
  assert.deepEqual(binFiles(w), ['a.png', 'b.png', 'fx.mp4', 'hi.wav', 'rain.wav', 'song.mp3', 'trailer.mp4'])
  // left alone: the shot's video in ComfyUI's output, the rendering and queued shots, a file outside IV Studio
  assert.ok(fs.existsSync(comfyOut))
  assert.ok(fs.existsSync(w.studio.projectFile('p2')) && fs.existsSync(w.studio.projectFile('p3')))
  assert.equal(fs.readFileSync(w.outside, 'utf8'), 'mine')
})

await ok('a file an edit uses stays, and in use means the typed confirm, checked again in the batch', async () => {
  const w = world()
  const used = put(path.join(w.data, 'images', 'used.png'))
  const free = put(path.join(w.data, 'images', 'free.png'))
  w.images.saveAll([{ id: 'i1', name: 'Hero', status: 'success', files: [used, free], projectId: 'none' }])
  const e = w.edits.create('Cut')
  w.edits.write({ ...w.edits.get(e.id), media: { m1: { file: used, kind: 'image' } } })
  const plan = w.bulk.plan(['image:i1'])
  assert.equal(plan.typed, true)
  assert.equal(plan.inUse, 1)
  assert.equal(plan.kept, 1)
  assert.equal(plan.files, 1)
  assert.deepEqual(plan.usedBy, ['the edit “Cut”'])
  assert.match(plan.stays.join(' '), /1 file stays on disk because the edit “Cut” uses it/)
  await assert.rejects(w.bulk.run(['image:i1'], ''), /Type 1 \(or DELETE\)/)
  await assert.rejects(w.bulk.run(['image:i1'], '2'), /Type 1/)
  assert.ok(fs.existsSync(free) && w.images.all().length === 1, 'nothing went without the typed confirm')
  const r = await w.bulk.run(['image:i1'], '1')
  assert.equal(r.removed.length, 1)
  assert.ok(fs.existsSync(used), 'the edit still has its picture')
  assert.equal(fs.existsSync(free), false)
  assert.deepEqual(binFiles(w), ['free.png'])
})

await ok('20 or more asks for the typed confirm', async () => {
  const w = world()
  w.images.saveAll(Array.from({ length: 20 }, (_, i) => ({ id: `i${i}`, name: `Pic ${i}`, status: 'success', files: [put(path.join(w.data, 'images', `${i}.png`))], projectId: 'none' })))
  const keys = Array.from({ length: 20 }, (_, i) => `image:i${i}`)
  const plan = w.bulk.plan(keys)
  assert.equal(plan.typed, true)
  assert.equal(plan.word, '20')
  assert.equal(plan.inUse, 0)
  assert.equal(w.bulk.plan(keys.slice(0, 19)).typed, false)
  const r = await w.bulk.run(keys, 'DELETE')
  assert.equal(r.removed.length, 20)
  assert.equal(binFiles(w).length, 20)
})

await ok('one failure is reported and the rest carry on; its record stays', async () => {
  const w0 = world()
  const bin = trashTo(w0.bin)
  const w = world({ trash: async (p) => (path.basename(p) === 'locked.png' ? Promise.reject(new Error('The file is open in another program.')) : bin(p)) })
  const locked = put(path.join(w.data, 'images', 'locked.png'))
  const fine = put(path.join(w.data, 'images', 'fine.png'))
  w.images.saveAll([{ id: 'a', name: 'Locked', status: 'success', files: [locked], projectId: 'none' }, { id: 'b', name: 'Fine', status: 'success', files: [fine], projectId: 'none' }])
  const r = await w.bulk.run(['image:a', 'image:b'])
  assert.deepEqual(r.removed.map((x) => x.key), ['image:b'])
  assert.deepEqual(r.failed, [{ key: 'image:a', name: 'Locked', error: 'The file is open in another program.' }])
  assert.deepEqual(w.images.all().map((x) => x.id), ['a'])
  assert.ok(fs.existsSync(locked))
  assert.match(doneMessage(r), /Deleted 1\..*1 couldn’t be deleted: “Locked”/)
})

await ok('a picture outside the data folder stays where it is', async () => {
  const w = world()
  w.images.saveAll([{ id: 'i1', name: 'Odd', status: 'success', files: [w.outside], projectId: 'none' }])
  const plan = w.bulk.plan(['image:i1'])
  assert.equal(plan.files, 0)
  assert.match(plan.stays.join(' '), /1 file outside IV Studio’s data folder stays where it is/)
  await w.bulk.run(['image:i1'])
  assert.equal(fs.readFileSync(w.outside, 'utf8'), 'mine')
  assert.equal(w.images.all().length, 0)
})

await ok('a shot’s runs: each goes with its finals and enhanced copies; a run a film names is left out', async () => {
  const films = [{ id: 'f1', name: 'Night', scenes: [{ shots: [{ take: { jobId: 'r3a1b2c3d4e5' } }] }] }]
  const w = world({ films })
  w.project('p', 'Fox', [
    { id: 'r1', kind: 'previews', createdAt: '2026-01-01', outputs: [{ kind: 'preview', candidate: 1, path: 'C:\\x\\1.mp4' }] },
    { id: 'f1', kind: 'finish', parent: 'r1', createdAt: '2026-01-02' },
    { id: 'e1', kind: 'enhance', parent: 'f1', createdAt: '2026-01-03' },
    { id: 'r2', kind: 'previews', createdAt: '2026-01-04' },
    { id: 'r3a1b2c3d4e5', kind: 'previews', createdAt: '2026-01-05' },
    { id: 'r4', kind: 'previews', createdAt: '2026-01-06', status: 'running' }
  ])
  const plan = w.bulk.plan(['run:p:r1', 'run:p:r3a1b2c3d4e5', 'run:p:r4'])
  assert.deepEqual(plan.go.map((g) => [g.key, g.name]), [['run:p:r1', 'Fox · run 1']])
  assert.deepEqual(plan.skip.map((s) => [s.key, s.why]), [['run:p:r3a1b2c3d4e5', 'used by the film “Night”'], ['run:p:r4', 'rendering']])
  assert.match(plan.removes.join(' '), /The run goes with the finals and enhanced copies made from it/)
  assert.equal(plan.title, 'Delete 1 run?')
  const r = await w.bulk.run(['run:p:r1', 'run:p:r3a1b2c3d4e5', 'run:p:r4'])
  assert.equal(r.removed.length, 1)
  assert.deepEqual(w.studio.getProject('p').jobs, ['r2', 'r3a1b2c3d4e5', 'r4'])
  for (const id of ['r1', 'f1', 'e1']) assert.equal(fs.existsSync(w.studio.jobFile(id)), false)
  assert.ok(fs.existsSync(w.studio.jobFile('r2')))
})

await ok('Incognito: the private copies moved into Incognito’s own folder go to the Recycle Bin with the shot', async () => {
  const w = world()
  const vault = path.join(w.data, 'renders', 'j1')
  put(path.join(vault, 'take.mp4'))
  const stray = path.join(w.root, 'elsewhere', 'j9')
  put(path.join(stray, 'x.mp4'))
  w.project('p1', 'Secret', [{ id: 'j1', kind: 'previews', vault: { dir: vault }, outputs: [{ kind: 'preview', candidate: 1, path: path.join(vault, 'take.mp4') }] }, { id: 'j9', kind: 'previews', vault: { dir: stray } }])
  const plan = w.bulk.plan(['project:p1'])
  assert.equal(plan.dirs, 1, 'only a folder inside the data folder’s renders')
  assert.match(plan.removes.join(' '), /1 private render folder in Incognito’s own folder is moved to the Recycle Bin/)
  assert.match(plan.stays.join(' '), /Videos outside Incognito’s folder stay where they are/)
  await w.bulk.run(['project:p1'])
  assert.equal(fs.existsSync(vault), false)
  assert.deepEqual(binFiles(w), ['j1'])
  assert.ok(fs.existsSync(path.join(stray, 'x.mp4')))
})

await ok('a sequence goes as the Sequences page deletes one; a shot a film uses asks for the typed confirm', async () => {
  const films = [{ id: 'f1', name: 'Night', scenes: [{ shots: [{ projectId: 'proj0001' }] }] }]
  const w = world({ films })
  w.project('proj0001', 'In the film', [{ id: 'j1', kind: 'previews' }])
  json(w.studio.sequenceFile('s1'), { id: 's1', name: 'Chase', jobs: [], shots: [], versions: [], renders: [], updatedAt: 'x', projectId: null })
  const plan = w.bulk.plan(['project:proj0001', 'sequence:s1'])
  assert.equal(plan.typed, true)
  assert.deepEqual(plan.usedBy, ['the film “Night”'])
  assert.match(plan.stays.join(' '), /In use by the film “Night”/)
  await w.bulk.run(['project:proj0001', 'sequence:s1'], '2')
  assert.equal(fs.existsSync(w.studio.projectFile('proj0001')), false)
  assert.equal(fs.existsSync(w.studio.sequenceFile('s1')), false)
})

await ok('the main process plans and deletes by key, the Recycle Bin or the test stand-in, and every page asks first', () => {
  const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const main = src('main/index.js')
  assert.match(main, /handle\('bulk:plan'/)
  assert.match(main, /handle\('bulk:delete'/)
  assert.match(main, /TEST_COPY && process\.env\.IV_STUDIO_TEST_TRASH \? trashTo\(process\.env\.IV_STUDIO_TEST_TRASH\) : \(p\) => shell\.trashItem\(p\)/)
  assert.match(src('preload/index.js'), /bulk: \{ plan: call\('bulk:plan'\), delete: call\('bulk:delete'\) \}/)
  for (const page of ['MediaLibrary', 'Library', 'Images', 'Shot']) {
    const s = src(`renderer/src/components/${page}.jsx`)
    assert.match(s, /useMultiSelect\(/, page)
    assert.match(s, /<SelectBar /, page)
    assert.match(s, /deleteMany\(ms\.keys\(\)/, page)
  }
  const ui = src('renderer/src/components/MultiSelect.jsx')
  assert.match(ui, /aria-live="polite"/)
  assert.match(ui, /role: 'checkbox'/)
  assert.match(ui, /'aria-checked'/)
  assert.match(src('renderer/src/App.jsx'), /<BulkConfirmHost \/>/)
  for (const f of ['service/bulkdelete.js', 'service/bulkrules.js', 'renderer/src/multiselect.js', 'renderer/src/components/MultiSelect.jsx', 'renderer/src/components/MultiSelect.css']) assert.ok(!src(f).includes('\u2014'), `${f} has no long dash`)
})

console.log(`\n${n} multi-delete checks passed`)
