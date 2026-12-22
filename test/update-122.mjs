// IV Studio 1.2.2's fixes, without Electron or ComfyUI:
//   #75  the Dashboard's Start something poster is "Edit", not "An edit"
//   the MCP start menu no longer counts image models
//   ComfyUI's memory is freed once when jobs switch between the H3 image and H3 video models (comfy.js)
//   the right-click menu (copy, paste and the rest) in every window (main/contextmenu.js)
//   #60  Edit's "Sound for this stretch…": the stretch, the track it lands on, the clip (soundhere.js), the place kept
//        on the sound (sounds.js) and the wiring in main, preload and the editor
//   node test/update-122.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Comfy, h3Kind } from '../src/service/comfy.js'
import { menuFor } from '../src/main/contextmenu.js'
import { STRETCH, checkStretch, freeAudioTrack, placeSound, stretchAround } from '../src/service/soundhere.js'
import { Sounds } from '../src/service/sounds.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = (p) => fs.readFileSync(path.join(here, '..', 'src', p), 'utf8')

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

// ---------- #75 and the start menu ----------
await ok('#75: the Dashboard poster is "Edit"', () => {
  const d = src('renderer/src/components/Dashboard.jsx')
  assert.match(d, /id: 'edit', name: 'Edit',/)
  assert.doesNotMatch(d, /'An edit'/)
})
await ok('the start menu counts no image models', () => {
  const s = src('service/startmenu.js')
  assert.doesNotMatch(s, /six image models/)
  assert.match(s, /image models set up on this PC or with a provider/)
})

// ---------- H3 image <-> video memory ----------
const unet = (name) => ({ 1: { class_type: 'UNETLoader', inputs: { unet_name: name } }, 2: { class_type: 'KSampler', inputs: { seed: 1 } } })
await ok('h3Kind reads the model a job loads', () => {
  assert.equal(h3Kind(unet('minimax_h3_image_fp8.safetensors')), 'image')
  assert.equal(h3Kind(unet('MiniMax-H3-Image-Q8.gguf')), 'image')
  assert.equal(h3Kind(unet('minimax_h3_fp8.safetensors')), 'video')
  assert.equal(h3Kind(unet('MiniMax H3/h3_distilled.safetensors')), 'video')
  assert.equal(h3Kind(unet('flux1-dev.safetensors')), null)
  assert.equal(h3Kind({ 1: { class_type: 'LoadImage', inputs: { image: 'minimax_h3.png' } } }), null)
  assert.equal(h3Kind(null), null)
})
const fakeComfy = (url, { hosted = false, pending = 0 } = {}) => {
  const c = { url, hosted, frees: 0, queue: async () => ({ queue_pending: Array(pending).fill(['x']) }), freeMemory: async () => void c.frees++ }
  c.switch = (prompt, opts) => Comfy.prototype.freeOnH3Switch.call(c, prompt, opts)
  return c
}
const IMG = unet('minimax_h3_image.safetensors')
const VID = unet('minimax_h3.safetensors')
await ok('memory is freed once on a switch, not between jobs of the same model', async () => {
  const c = fakeComfy('http://a:8188')
  assert.equal(await c.switch(VID), false) // first H3 job: nothing to switch from
  assert.equal(await c.switch(VID), false)
  assert.equal(await c.switch(IMG), true)
  assert.equal(await c.switch(IMG), false)
  assert.equal(await c.switch(VID), true)
  assert.equal(await c.switch(unet('flux1-dev.safetensors')), false) // other models leave the record alone
  assert.equal(await c.switch(VID), false)
  assert.equal(c.frees, 2)
})
await ok('no free while other jobs wait, on Comfy Cloud, or for a job put at the front', async () => {
  const busy = fakeComfy('http://b:8188', { pending: 2 })
  await busy.switch(VID)
  assert.equal(await busy.switch(IMG), false)
  const cloud = fakeComfy('https://cloud.comfy.org', { hosted: true })
  await cloud.switch(VID)
  assert.equal(await cloud.switch(IMG), false)
  const front = fakeComfy('http://c:8188')
  await front.switch(VID)
  assert.equal(await front.switch(IMG, { front: true }), false)
  assert.equal(busy.frees + cloud.frees + front.frees, 0)
})
await ok('every job goes through the switch check before it is sent', () => {
  const c = src('service/comfy.js')
  const submit = c.slice(c.indexOf('async submit('), c.indexOf('async submit(') + 1500)
  assert.match(submit, /await this\.freeOnH3Switch\(prompt, \{ front \}\)/)
})

// ---------- right-click menu ----------
const ids = (items) => items.map((x) => x.type || x.id)
const flags = { canUndo: true, canRedo: false, canCut: true, canCopy: true, canPaste: true, canSelectAll: true }
await ok('a text box gets Undo, Redo, Cut, Copy, Paste, Paste as plain text and Select all', () => {
  const m = menuFor({ isEditable: true, editFlags: flags })
  assert.deepEqual(ids(m), ['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'pastePlain', 'separator', 'selectAll'])
  assert.equal(m.find((x) => x.id === 'redo').enabled, false)
  assert.equal(m.find((x) => x.id === 'paste').enabled, true)
  assert.deepEqual(
    m.filter((x) => x.label).map((x) => x.label),
    ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Paste as plain text', 'Select all']
  )
})
await ok('a misspelt word gets its fixes and Add to the dictionary first', () => {
  const m = menuFor({ isEditable: true, editFlags: flags, misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten', 'tea', 'tech', 'then', 'thee'] })
  assert.deepEqual(m.slice(0, 5).map((x) => x.label), ['the', 'ten', 'tea', 'tech', 'then'])
  assert.equal(m[6].label, 'Add “teh” to the dictionary')
  const none = menuFor({ isEditable: true, editFlags: flags, misspelledWord: 'xqzt', dictionarySuggestions: [] })
  assert.equal(none[0].label, 'No spelling suggestions')
  assert.equal(none[0].enabled, false)
})
await ok('selected text, a picture and a link outside a text box', () => {
  assert.deepEqual(ids(menuFor({ selectionText: 'hello' })), ['copy', 'separator', 'selectAll'])
  assert.deepEqual(ids(menuFor({ mediaType: 'image', x: 4, y: 9 })), ['copyImage', 'separator', 'selectAll'])
  assert.deepEqual(menuFor({ mediaType: 'image', x: 4, y: 9 })[0], { id: 'copyImage', label: 'Copy image', x: 4, y: 9 })
  assert.deepEqual(ids(menuFor({ linkURL: 'https://github.com/hollisorg/iv-studio' })), ['copyLink', 'openLink', 'separator', 'selectAll'])
  assert.deepEqual(ids(menuFor({ linkURL: 'file:///C:/x.mp4' })), ['copyLink', 'separator', 'selectAll'])
  assert.deepEqual(ids(menuFor({ selectionText: 'hi', linkURL: 'https://a.b' })), ['copy', 'separator', 'copyLink', 'openLink', 'separator', 'selectAll'])
})
await ok('nothing to offer, no menu', () => {
  assert.deepEqual(menuFor({}), [])
  assert.deepEqual(menuFor({ selectionText: '   ' }), [])
  assert.deepEqual(menuFor(), [])
})
await ok('the menu is on the main window and the chat window', () => {
  const m = src('main/index.js')
  assert.match(m, /attachContextMenu\(win\.webContents, \{ Menu, clipboard, shell \}\)/)
  assert.match(m, /attachContextMenu\(chatWin\.webContents, \{ Menu, clipboard, shell \}\)/)
})

// ---------- #60 Sound for this stretch ----------
const clip = (id, track, start, len, extra = {}) => ({ id, track, media: 'm1', start, in: 0, out: len, ...extra })
await ok('the stretch opens as 5 s around the click, inside the clip', () => {
  assert.deepEqual(stretchAround(clip('a', 'V1', 10, 20), 15), { from: 12.5, to: 17.5 })
  assert.deepEqual(stretchAround(clip('a', 'V1', 10, 20), 10.2), { from: 10, to: 15 })
  assert.deepEqual(stretchAround(clip('a', 'V1', 10, 20), 29.9), { from: 25, to: 30 })
  assert.deepEqual(stretchAround(clip('a', 'V1', 2, 3), 3), { from: 2, to: 5 })
})
await ok('a stretch is 1 to 30 s', () => {
  assert.deepEqual(checkStretch('4', '9.5'), { from: 4, to: 9.5, length: 5.5 })
  assert.equal(STRETCH.max, 30)
  assert.throws(() => checkStretch(4, 4.5), /at least 1 s/)
  assert.throws(() => checkStretch(0, 31), /up to 30 s/)
  assert.throws(() => checkStretch('', 'x'), /two times/)
  assert.throws(() => checkStretch(-1, 3), /two times/)
})
await ok('it lands on A2 and up first, then A1, else a new track', () => {
  const e = { tracks: [{ id: 'V1' }, { id: 'A1' }, { id: 'A2' }, { id: 'T1' }], clips: [clip('s', 'A1', 0, 60)] }
  assert.equal(freeAudioTrack(e, 5, 10), 'A2')
  e.clips.push(clip('x', 'A2', 8, 4))
  assert.equal(freeAudioTrack(e, 5, 10), 'A3') // A1 and A2 both busy there
  assert.equal(freeAudioTrack(e, 12, 15), 'A2') // touching the end of x is free
  e.clips = [clip('x', 'A2', 8, 4)]
  assert.equal(freeAudioTrack(e, 5, 10), 'A1')
  e.tracks = [{ id: 'V1' }, { id: 'A1', locked: true }, { id: 'A2' }]
  assert.equal(freeAudioTrack(e, 5, 10), 'A3') // a locked track is never used
})
await ok('the clip: at the stretch, its length, cut to the file; an ambience fades', () => {
  const e = { tracks: [{ id: 'V1' }, { id: 'A1' }, { id: 'A2' }], clips: [clip('v', 'V1', 0, 20)] }
  const fx = placeSound(e, { id: 'mS', duration: 6.02 }, { at: 3.5, length: 6, soundId: 'ab12', kind: 'sfx' })
  assert.deepEqual(fx.clip, { id: 'sndab12', track: 'A2', media: 'mS', start: 3.5, in: 0, out: 6, fadeIn: 0, fadeOut: 0.05, volume: 1, muted: false })
  assert.equal(fx.clips.length, 2)
  const amb = placeSound(e, { id: 'mS', duration: 4.9 }, { at: 3.5, length: 6, soundId: 'ab12', kind: 'ambience' })
  assert.equal(amb.clip.out, 4.9)
  assert.equal(amb.clip.fadeIn, 0.5)
  // placing it again replaces it rather than doubling it
  assert.equal(placeSound({ ...e, clips: fx.clips }, { id: 'mS', duration: 6 }, { at: 3.5, length: 6, soundId: 'ab12' }).clips.length, 2)
})
await ok('the sound keeps its place in the edit, so it lands after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-sound-'))
  const submitted = []
  const studio = { createProject: (name) => ({ id: 'p1', name }), submitGraph: async (j) => (submitted.push(j), { id: 'j1', status: 'queued' }) }
  class Ready extends Sounds {
    status = async () => ({ ready: true, missing: [], missingNodes: [], files: { sa3: 'sa3.safetensors', sa3_te: 't5.safetensors' } })
  }
  const s = new Ready({ studio, dataDir: dir, probe: async () => null })
  const made = await s.create({ description: 'Rain on a tin roof.', kind: 'ambience', seconds: 6, place: { editId: 'e1', at: 3.5, length: 6 } })
  assert.deepEqual(made.place, { editId: 'e1', at: 3.5, length: 6 })
  assert.equal(made.seconds, 6)
  assert.equal(submitted.length, 1)
  assert.deepEqual(s.all()[0].place, { editId: 'e1', at: 3.5, length: 6 })
  s.setPlace(made.id, { landed: 'snd' + made.id, track: 'A2' })
  assert.deepEqual(s.all()[0].place, { editId: 'e1', at: 3.5, length: 6, landed: 'snd' + made.id, track: 'A2' })
  const plain = await s.create({ description: 'A door slams.', seconds: 2 })
  assert.equal('place' in plain, false)
  assert.equal(s.setPlace(plain.id, { landed: 'x' }), null)
  fs.rmSync(dir, { recursive: true, force: true })
})
await ok('the wiring: main, preload and the editor', () => {
  const m = src('main/index.js')
  assert.match(m, /handle\('sounds:forEdit'/)
  assert.match(m, /handle\('sounds:get'/)
  assert.match(m, /for \(const s of sounds\.all\(\)\) if \(s\.place && !s\.place\.landed && !s\.place\.error\) watchLanding\(s\.id\)/)
  const p = src('preload/index.js')
  assert.match(p, /forEdit: call\('sounds:forEdit'\)/)
  assert.match(p, /get: call\('sounds:get'\)/)
  const ed = src('renderer/src/components/edit/Editor.jsx')
  assert.match(ed, /label: 'Sound for this stretch…'/)
  assert.match(ed, /<SoundDialog /)
  assert.match(src('renderer/src/renders.js'), /export async function soundHereProgress/)
})

console.log(`\n${n} passed`)
