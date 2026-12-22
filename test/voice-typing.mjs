// Voice typing: the mic in text boxes and the hold-to-talk keys (renderer voiceTyping.js, MicButton.jsx, VoiceTyping.jsx)
// and the main process side (service/voicetype.js). Plain logic only, no window: the words going in at the cursor or in
// place of the selection, the box's value set the way React hears it, hold versus tap, the key combos (the Windows key
// is Meta), which boxes take voice typing, the recording's temporary file always deleted, always this PC's Whisper
// (never the cloud), the GPU left alone while a render runs, and what it says when the speech engine isn't set up.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { comboDown, comboUp, COMBOS, eligibleBox, HK_IDLE, hotkeyStep, insertIntoBox, insertText, noBoxText, notInstalledText, otherKey, parseCombo, setBoxValue, TAP_MS, NOTHING_HEARD, TOO_SHORT, BOX_GONE, writingText } from '../src/renderer/src/voiceTyping.js'
import { micErrorText } from '../src/renderer/src/voiceRecorder.js'
import { VT_COMBOS, VT_LANGUAGES, vtHear, vtLanguage, vtSettings, vtStatus, vtTempFile, vtWarm } from '../src/service/voicetype.js'
import { readSettings } from '../src/service/paths.js'
import { VoiceEngine } from '../src/service/voiceengine.js'
import { Voices } from '../src/service/voices.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log('ok ', name))
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ivvt-'))
const key = (k, mods = {}, code = '') => ({ key: k, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })

// ---------- the words going in ----------
await ok('words go in at the cursor, with a space where they would touch the text', () => {
  assert.deepEqual(insertText('Tess walks', 10, 10, 'into the kitchen'), { value: 'Tess walks into the kitchen', caret: 27 })
  assert.deepEqual(insertText('Tess the kitchen', 5, 5, 'walks into'), { value: 'Tess walks into the kitchen', caret: 15 })
  assert.deepEqual(insertText('', 0, 0, '  A fox at dawn.  '), { value: 'A fox at dawn.', caret: 14 })
  // no space added before punctuation that follows, nor after a space that's already there
  assert.equal(insertText('A fox , at dawn', 5, 5, 'crossing').value, 'A fox crossing , at dawn')
  assert.equal(insertText('Hello .', 6, 6, 'there').value, 'Hello there.')
  assert.equal(insertText('Line one\n', 9, 9, 'line two').value, 'Line one\nline two')
})
await ok('words replace the selection and keep everything else', () => {
  assert.deepEqual(insertText('A red car at night', 2, 5, 'blue'), { value: 'A blue car at night', caret: 6 })
  assert.equal(insertText('Keep this. Replace all of this', 11, 30, 'New words.').value, 'Keep this. New words.')
})
await ok('no cursor known: the words go at the end; nothing heard leaves the box as it was', () => {
  assert.equal(insertText('Start', null, null, 'and more').value, 'Start and more')
  assert.equal(insertText('Start', 99, 120, 'end').value, 'Start end')
  assert.deepEqual(insertText('Same', 2, 2, '   '), { value: 'Same', caret: 2 })
})

// React keeps a controlled box's value in a tracker on the element itself: setting el.value goes through it and React
// thinks nothing changed. The prototype's setter goes around it, and the input event is what onChange listens for.
class FakeTextArea {
  constructor(value = '') {
    this._v = value
    this.events = []
    this.tracker = []
    this.tagName = 'TEXTAREA'
    this.isConnected = true
    Object.defineProperty(this, 'value', { configurable: true, get: () => this._v, set: (v) => (this.tracker.push(v), (this._v = v)) })
  }
  dispatchEvent(e) {
    this.events.push(e)
    return true
  }
  focus() {
    this.focused = true
  }
  setSelectionRange(a, b) {
    this.selectionStart = a
    this.selectionEnd = b
  }
}
Object.defineProperty(FakeTextArea.prototype, 'value', {
  get() {
    return this._v
  },
  set(v) {
    this.protoSet = (this.protoSet || 0) + 1
    this._v = v
  }
})
await ok('the box is set with the native value setter and an input event that bubbles (what React hears)', () => {
  const el = new FakeTextArea('old')
  setBoxValue(el, 'new words')
  assert.equal(el._v, 'new words')
  assert.equal(el.protoSet, 1, 'the prototype setter')
  assert.deepEqual(el.tracker, [], 'not the tracker on the element')
  assert.equal(el.events.length, 1)
  assert.equal(el.events[0].type, 'input')
  assert.equal(el.events[0].bubbles, true)
})
await ok('insertIntoBox puts the words at the saved cursor, gives the box the focus back, caret after the words', () => {
  const el = new FakeTextArea('Tess at the table')
  assert.equal(insertIntoBox(el, 'sits', { start: 5, end: 5 }), true)
  assert.equal(el._v, 'Tess sits at the table')
  assert.equal(el.focused, true)
  assert.equal(el.selectionStart, 9)
  assert.equal(el.events[0].type, 'input')
  const gone = new FakeTextArea('x')
  gone.isConnected = false
  assert.equal(insertIntoBox(gone, 'words', null), false, 'a closed box gets nothing (the notice says so)')
})

// ---------- hold or tap ----------
await ok('holding the keys records until they are let go', () => {
  let r = hotkeyStep(HK_IDLE, { kind: 'down', at: 1000 })
  assert.equal(r.act, 'start')
  r = hotkeyStep(r.hk, { kind: 'down', at: 1100 }, 'listening')
  assert.equal(r.act, null, 'held keys repeating start nothing new')
  r = hotkeyStep(r.hk, { kind: 'up', at: 1000 + TAP_MS + 500 }, 'listening')
  assert.equal(r.act, 'finish')
  assert.equal(r.hk.mode, null)
})
await ok('a quick tap (under 300 ms) starts it; the next press stops it', () => {
  assert.equal(TAP_MS, 300)
  let r = hotkeyStep(HK_IDLE, { kind: 'down', at: 0 })
  r = hotkeyStep(r.hk, { kind: 'up', at: 120 }, 'listening')
  assert.equal(r.act, 'latch')
  assert.equal(r.hk.mode, 'latched')
  r = hotkeyStep(r.hk, { kind: 'up', at: 5000 }, 'listening')
  assert.equal(r.act, null, 'letting go after a tap does nothing')
  r = hotkeyStep(r.hk, { kind: 'down', at: 6000 }, 'listening')
  assert.equal(r.act, 'finish')
  assert.equal(r.hk.mode, null)
  // exactly at the line counts as a hold
  r = hotkeyStep(hotkeyStep(HK_IDLE, { kind: 'down', at: 0 }).hk, { kind: 'up', at: TAP_MS }, 'listening')
  assert.equal(r.act, 'finish')
})
await ok('another key while holding drops it; the window losing the keys finishes it; a busy session isn’t restarted', () => {
  let r = hotkeyStep(hotkeyStep(HK_IDLE, { kind: 'down', at: 0 }).hk, { kind: 'other', at: 50 }, 'listening')
  assert.equal(r.act, 'cancel')
  r = hotkeyStep(hotkeyStep(HK_IDLE, { kind: 'down', at: 0 }).hk, { kind: 'blur', at: 900 }, 'listening')
  assert.equal(r.act, 'finish')
  r = hotkeyStep({ mode: 'latched', t0: 0 }, { kind: 'blur', at: 9000 }, 'listening')
  assert.equal(r.act, 'finish', 'a tapped recording too: the mic never stays on')
  assert.equal(hotkeyStep(HK_IDLE, { kind: 'down', at: 0 }, 'writing').act, null)
  assert.equal(hotkeyStep(HK_IDLE, { kind: 'down', at: 0 }, 'listening').act, null, 'the mic button’s recording is left alone')
  assert.equal(hotkeyStep({ mode: 'latched', t0: 0 }, { kind: 'down', at: 1 }, 'idle').act, null, 'a stale tap with nothing recording')
})

// ---------- the key combos ----------
await ok('Ctrl+Win: the Windows key is Meta, in either order, nothing else held', () => {
  const c = parseCombo('ctrl+win')
  assert.equal(c.label, 'Ctrl+Win')
  assert.equal(comboDown(c, key('Meta', { ctrlKey: true, metaKey: true })), true, 'Ctrl first, then Win')
  assert.equal(comboDown(c, key('Control', { ctrlKey: true, metaKey: true })), true, 'Win first, then Ctrl')
  assert.equal(comboDown(c, key('OS', { ctrlKey: true, metaKey: true })), true, 'older drivers say OS')
  assert.equal(comboDown(c, key('Meta', { metaKey: true })), false, 'Win alone')
  assert.equal(comboDown(c, key('Control', { ctrlKey: true })), false, 'Ctrl alone')
  assert.equal(comboDown(c, key('Meta', { ctrlKey: true, metaKey: true, shiftKey: true })), false, 'Ctrl+Shift+Win is something else')
  assert.equal(comboDown(c, key('Meta', { ctrlKey: true, metaKey: true, altKey: true })), false)
  assert.equal(comboDown(c, key('d', { ctrlKey: true, metaKey: true })), false, 'Ctrl+Win+D (Windows: new desktop)')
  assert.equal(comboUp(c, key('Meta')), true)
  assert.equal(comboUp(c, key('Control')), true)
  assert.equal(comboUp(c, key('a')), false)
  assert.equal(otherKey(c, key('d', { ctrlKey: true, metaKey: true })), true)
  assert.equal(otherKey(c, key('Meta')), false)
})
await ok('Ctrl+Alt+Space and Ctrl+Shift+Space: Space last, with exactly those keys', () => {
  const a = parseCombo('ctrl+alt+space')
  const s = parseCombo('Ctrl+Shift+Space')
  assert.equal(a.label, 'Ctrl+Alt+Space')
  assert.equal(s.label, 'Ctrl+Shift+Space')
  assert.equal(comboDown(a, key(' ', { ctrlKey: true, altKey: true }, 'Space')), true)
  assert.equal(comboDown(a, key(' ', { ctrlKey: true, altKey: true, shiftKey: true }, 'Space')), false)
  assert.equal(comboDown(a, key('Alt', { ctrlKey: true, altKey: true })), false, 'the modifiers alone')
  assert.equal(comboDown(a, key(' ', { ctrlKey: true }, 'Space')), false)
  assert.equal(comboDown(s, key(' ', { ctrlKey: true, shiftKey: true }, 'Space')), true)
  assert.equal(comboDown(s, key('Unidentified', { ctrlKey: true, shiftKey: true }, 'Space')), true, 'an odd layout still has the Space code')
  assert.equal(comboDown(s, key(' ', { ctrlKey: true, altKey: true }, 'Space')), false)
  assert.equal(comboDown(s, key(' ', { ctrlKey: true, shiftKey: true, metaKey: true }, 'Space')), false)
  assert.equal(comboUp(s, key(' ', {}, 'Space')), true)
  assert.equal(comboUp(s, key('Shift')), true)
  assert.equal(comboUp(a, key('Alt')), true)
  assert.equal(comboUp(a, key('Shift')), false)
})
await ok('an unknown or empty combo is Ctrl+Win; the window and the main process agree on the three', () => {
  assert.equal(parseCombo('').id, 'ctrl+win')
  assert.equal(parseCombo('alt+f4').id, 'ctrl+win')
  assert.deepEqual(Object.keys(COMBOS), VT_COMBOS)
  assert.equal(noBoxText('ctrl+win'), 'Click in a box first, then hold Ctrl+Win to talk.')
  assert.equal(noBoxText('ctrl+shift+space'), 'Click in a box first, then hold Ctrl+Shift+Space to talk.')
})

// ---------- which boxes ----------
const el = (tagName, attrs = {}, props = {}) => ({ tagName, getAttribute: (k) => (k in attrs ? attrs[k] : null), dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v])), ...props })
await ok('boxes that take voice typing: textareas, text, search and address inputs, editable areas', () => {
  assert.equal(eligibleBox(el('TEXTAREA')), true)
  assert.equal(eligibleBox(el('INPUT', { type: 'text' })), true)
  assert.equal(eligibleBox(el('INPUT', {})), true, 'an input with no type is a text input')
  assert.equal(eligibleBox(el('INPUT', { type: 'search' })), true)
  assert.equal(eligibleBox(el('INPUT', { type: 'url' })), true)
  assert.equal(eligibleBox(el('DIV', {}, { isContentEditable: true })), true)
})
await ok('and the ones that don’t: passwords, numbers, switched off, read-only, marked off, or no box at all', () => {
  for (const type of ['password', 'number', 'email', 'checkbox', 'range', 'file', 'date']) assert.equal(eligibleBox(el('INPUT', { type })), false, type)
  assert.equal(eligibleBox(el('TEXTAREA', {}, { disabled: true })), false)
  assert.equal(eligibleBox(el('TEXTAREA', {}, { readOnly: true })), false)
  assert.equal(eligibleBox(el('TEXTAREA', { 'data-voice': 'off' })), false)
  assert.equal(eligibleBox(el('DIV')), false)
  assert.equal(eligibleBox(el('BUTTON')), false)
  assert.equal(eligibleBox(null), false)
})

// ---------- the main process: this PC's Whisper, the temporary file, the GPU ----------
const fakeVoices = ({ installed = true, text = 'a fox crossing a frozen lake', fail = null } = {}) => {
  const calls = []
  return {
    calls,
    engine: { installed: () => installed },
    async transcribe(file, opts) {
      calls.push({ file, opts, existed: fs.existsSync(file), bytes: fs.existsSync(file) ? fs.statSync(file).size : 0 })
      if (fail) throw new Error(fail)
      return `  ${text}  `
    }
  }
}
const audio = new Uint8Array(5000).fill(7)
await ok('the recording is a temporary file, deleted right after Whisper reads it', async () => {
  const dir = tmp()
  const v = fakeVoices()
  const out = await vtHear({ bytes: audio, language: 'auto', voices: v, tmpDir: dir })
  assert.equal(out.text, 'a fox crossing a frozen lake')
  assert.equal(v.calls.length, 1)
  assert.equal(v.calls[0].existed, true)
  assert.equal(v.calls[0].bytes, 5000)
  assert.match(path.basename(v.calls[0].file), /^ivs-type-[0-9a-f-]{12}\.webm$/)
  assert.equal(fs.existsSync(v.calls[0].file), false, 'gone afterwards')
  assert.deepEqual(fs.readdirSync(dir), [])
})
await ok('and deleted when Whisper fails too', async () => {
  const dir = tmp()
  const v = fakeVoices({ fail: 'The voice engine stopped.' })
  await assert.rejects(() => vtHear({ bytes: audio, voices: v, tmpDir: dir }), /voice engine stopped/)
  assert.equal(v.calls[0].existed, true)
  assert.deepEqual(fs.readdirSync(dir), [])
})
await ok('too short or too long: nothing is written; a new name for every recording', async () => {
  const dir = tmp()
  const v = fakeVoices()
  await assert.rejects(() => vtHear({ bytes: new Uint8Array(100), voices: v, tmpDir: dir }), /too short/)
  assert.equal(v.calls.length, 0)
  assert.deepEqual(fs.readdirSync(dir), [])
  assert.notEqual(vtTempFile(dir), vtTempFile(dir))
  assert.equal(path.dirname(vtTempFile(dir)), dir)
})
await ok('always this PC’s engine, never asking ComfyUI to unload; on the CPU while a render has the GPU', async () => {
  const v = fakeVoices()
  await vtHear({ bytes: audio, language: 'de', voices: v, busy: async () => false })
  assert.deepEqual(v.calls[0].opts, { local: true, language: 'de', device: null, room: false })
  await vtHear({ bytes: audio, language: 'auto', voices: v, busy: async () => true })
  assert.deepEqual(v.calls[1].opts, { local: true, language: null, device: 'cpu', room: false })
  await vtHear({ bytes: audio, language: 'xx', voices: v, busy: async () => Promise.reject(new Error('ComfyUI is off')) })
  assert.deepEqual(v.calls[2].opts, { local: true, language: null, device: null, room: false }, 'an unknown language is Automatic; ComfyUI off is not busy')
})
await ok('Whisper loads while they talk: this PC, no unload, the CPU while a render runs, then the idle timer', async () => {
  const calls = []
  let soon = 0
  const v = { engine: { installed: () => true, call: async (op, args, o) => calls.push({ op, args, o }) }, releaseSoon: () => soon++ }
  assert.deepEqual(await vtWarm({ voices: v, busy: async () => true }), { warming: true, device: 'cpu' })
  assert.deepEqual(await vtWarm({ voices: v }), { warming: true, device: 'auto' })
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(calls, [
    { op: 'load_asr', args: { device: 'cpu' }, o: { room: false } },
    { op: 'load_asr', args: {}, o: { room: false } }
  ])
  assert.equal(soon, 2, 'a recording that was dropped still lets the GPU go after a while')
  const failing = { engine: { installed: () => true, call: async () => Promise.reject(new Error('stopped')) } }
  assert.deepEqual(await vtWarm({ voices: failing }), { warming: true, device: 'auto' }, 'a failed warm-up never fails the recording')
  assert.deepEqual(await vtWarm({ voices: { engine: { installed: () => false } } }), { missing: true })
  assert.equal(writingText(false), 'Writing it down…')
  assert.match(writingText(true), /first time takes a little longer/)
})
await ok('the speech engine not set up: no recording kept, and the window is told so', async () => {
  const v = fakeVoices({ installed: false })
  assert.deepEqual(await vtHear({ bytes: audio, voices: v }), { missing: true })
  assert.equal(v.calls.length, 0)
  const st = vtStatus({ engine: { status: () => ({ installed: false, installing: false, running: false, setup: { size: 12 * 1024 ** 3 } }) }, target: 'cloud' })
  assert.deepEqual(st, { installed: false, installing: false, running: false, size: 12 * 1024 ** 3, cloud: true })
})
await ok('what the not-set-up notice says: this PC, nothing leaves it, the size; the cloud line only in the cloud', () => {
  const local = notInstalledText({ size: 12 * 1024 ** 3 })
  assert.match(local, /speech engine, here on this PC/)
  assert.match(local, /nothing you say leaves your computer/)
  assert.match(local, /about 12 GB, once, free/)
  assert.doesNotMatch(local, /cloud/)
  assert.match(notInstalledText({ cloud: true, size: 12 * 1024 ** 3 }), /switch back to rendering on this PC first/)
  assert.match(notInstalledText({}), /about 12 GB/, 'a size even when none was given')
})
await ok('the microphone messages are the chat’s own', () => {
  assert.match(micErrorText(new Error('Permission denied')), /isn’t allowed to use the microphone.*Windows Settings → Privacy → Microphone/)
  assert.equal(micErrorText({ name: 'NotFoundError', message: 'Requested device not found' }), 'No microphone was found.')
  const chat = read('src/renderer/src/components/ChatPanel.jsx')
  assert.match(chat, /useVoiceRecorder\(\{ \.\.\.opts, hear: \(buf\) => window\.ivstudio\.chat\.hear\(buf\) \}\)/, 'the chat records through the shared hook')
})
await ok('languages: Automatic first, Whisper codes, settings default to on, Ctrl+Win, Automatic', () => {
  assert.deepEqual(VT_LANGUAGES[0], ['auto', 'Automatic'])
  for (const [c] of VT_LANGUAGES.slice(1)) assert.match(c, /^[a-z]{2}$/)
  assert.equal(vtLanguage('auto'), null)
  assert.equal(vtLanguage('ja'), 'ja')
  assert.equal(vtLanguage('<|en|>'), null)
  const d = readSettings(tmp())
  assert.equal(d.voiceTypeHotkey, true)
  assert.equal(d.voiceTypeCombo, 'ctrl+win')
  assert.equal(d.voiceTypeLanguage, 'auto')
  assert.deepEqual(vtSettings(d), { hotkey: true, combo: 'ctrl+win', language: 'auto' })
  assert.deepEqual(vtSettings({ voiceTypeHotkey: false, voiceTypeCombo: 'nope', voiceTypeLanguage: 'fr' }), { hotkey: false, combo: 'ctrl+win', language: 'fr' })
})

// ---------- the voice engine ----------
const stubEngine = () => {
  const e = new VoiceEngine({ dataDir: tmp(), resourcesDir: tmp(), beforeLoad: async () => (e.rooms = (e.rooms || 0) + 1) })
  e.sent = []
  e.start = async () => {
    if (e.proc) return
    e.proc = { p: { stdin: { write: (line) => (e.sent.push(JSON.parse(line)), e.pending.get(JSON.parse(line).id).resolve({ ok: true, text: 'hi' })) } } }
  }
  return e
}
await ok('voice typing starts the engine without making ComfyUI unload; a voice line still asks, once', async () => {
  const e = stubEngine()
  await e.call('transcribe', { file: 'a.wav', device: 'cpu' }, { room: false })
  assert.equal(e.rooms || 0, 0)
  assert.equal(e.sent[0].device, 'cpu')
  await e.call('speak', { text: 'Hi' })
  assert.equal(e.rooms, 1, 'VoxCPM2 makes room before it loads')
  await e.call('speak', { text: 'Again' })
  assert.equal(e.rooms, 1)
  const f = stubEngine()
  await f.call('transcribe', { file: 'b.wav' })
  assert.equal(f.rooms, 1, 'the chat mic and everything else: as before')
})
await ok('Voices.transcribe local: this PC’s engine while rendering in the cloud, language and device passed, the WAV deleted', async () => {
  const v = new Voices({ dataDir: tmp(), resourcesDir: tmp(), ffmpeg: 'ffmpeg' })
  const seen = []
  let wav = null
  v.ffmpegTo = async (_from, to) => (fs.writeFileSync(to, 'x'), (wav = to))
  v.engine = { call: async (op, args, o) => (seen.push({ who: 'pc', op, args, o, wav: fs.existsSync(args.file) }), { text: ' words ' }), release() {} }
  v.cloud = () => ({ call: async (op, args) => (seen.push({ who: 'cloud', op, args }), { text: 'cloud words' }), release() {} })
  assert.equal(await v.transcribe('in.webm', { local: true, language: 'en', device: 'cpu', room: false }), 'words')
  assert.equal(seen[0].who, 'pc')
  assert.deepEqual(seen[0].args, { file: wav, language: 'en', device: 'cpu' })
  assert.deepEqual(seen[0].o, { room: false })
  assert.equal(seen[0].wav, true)
  assert.equal(fs.existsSync(wav), false)
  assert.equal(await v.transcribe('in.webm'), 'cloud words', 'everything else uses the cloud engine there, as before')
  assert.deepEqual(seen[1].args, { file: seen[1].args.file })
  clearTimeout(v.idle)
})
await ok('the engine script hears the language and device; the speech engine keeps one Whisper copy', () => {
  const py = read('resources/python/voice_server.py')
  assert.match(py, /return self\.transcribe\(req\["file"\], req\.get\("language"\), req\.get\("device"\)\)/)
  assert.match(py, /def transcribe\(self, file, language=None, device=None\):/)
  assert.match(py, /except torch\.cuda\.OutOfMemoryError:/)
  assert.match(py, /self\.asr\.clear\(\)/)
  assert.match(py, /if op == "load_asr":\s+self\.whisper\(req\.get\("device"\)\)/)
})

// ---------- the windows ----------
await ok('both IV Studio windows have voice typing; the mic sits in the boxes people write sentences in', () => {
  assert.match(read('src/renderer/src/App.jsx'), /<VoiceTyping \/>/)
  assert.match(read('src/renderer/src/components/ChatWindow.jsx'), /<VoiceTyping \/>/)
  const boxes = { 'Mentions.jsx': 1, 'PromptWriter.jsx': 3, 'Images.jsx': 1, 'Projects.jsx': 6, 'Music.jsx': 3, 'Voices.jsx': 3, 'Sounds.jsx': 1, 'edit/Inspector.jsx': 1, 'edit/Generate.jsx': 1, 'edit/SoundHere.jsx': 1, 'Characters.jsx': 1, 'CharacterProfile.jsx': 2, 'Sequences.jsx': 2, 'Shinobi.jsx': 1, 'MusicVideo.jsx': 2, 'Keyframes.jsx': 1, 'RemakeFlow.jsx': 1 }
  let total = 0
  for (const [f, count] of Object.entries(boxes)) {
    const src = read(`src/renderer/src/components/${f}`)
    const lines = src.split(/\r?\n/)
    const mics = lines.map((l, i) => [l, i]).filter(([l]) => l.trim() === '<MicButton />')
    assert.equal(mics.length, count, f)
    for (const [, i] of mics) assert.match(lines[i - 1].trim(), /^<textarea .*\/>$/, `${f}:${i}: the mic comes straight after its box`)
    total += count
  }
  assert.equal(total, 31)
  assert.doesNotMatch(read('src/renderer/src/components/ChatPanel.jsx'), /<MicButton/, 'the chat has its own mic already')
})
await ok('Settings has its own Voice typing card', () => {
  const s = read('src/renderer/src/components/Settings.jsx')
  assert.match(s, /\['voicetyping', 'Voice typing'[,\]]/)
  assert.match(s, /<VoiceTypingCard n=\{n\('voicetyping'\)\} \{\.\.\.common\} \/>/)
})
await ok('no long dashes in anything voice typing says', () => {
  for (const f of ['src/renderer/src/voiceTyping.js', 'src/renderer/src/voiceRecorder.js', 'src/renderer/src/components/MicButton.jsx', 'src/renderer/src/components/VoiceTyping.jsx', 'src/renderer/src/components/VoiceTypingCard.jsx', 'src/service/voicetype.js', 'src/service/voicelangs.js', 'src/renderer/src/voicetyping.css']) assert.doesNotMatch(read(f), /\u2014/, f)
  for (const t of [notInstalledText({ cloud: true }), noBoxText(), NOTHING_HEARD, TOO_SHORT, BOX_GONE]) assert.doesNotMatch(t, /\u2014/)
})

console.log(`\n${n} passed`)
