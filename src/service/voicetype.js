// Voice typing: the small mic in IV Studio's text boxes and the hold-to-talk keys (renderer voiceTyping.js). What the
// window recorded becomes words with IV Studio's own Whisper on this PC: always this PC's engine, even while IV Studio
// renders in the cloud, so the recording never leaves the computer. The recording is a temporary file that is deleted
// as soon as Whisper has read it, also when that fails.
//
// The graphics card: while a render runs (or waits) on this PC's ComfyUI, Whisper runs on the processor instead, so it
// never takes memory a render needs; otherwise it runs on the GPU when there is one. It never asks ComfyUI to unload
// its models first (Whisper large-v3 turbo is about 1.6 GB on the GPU), so the next render doesn't load them again.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { vtLanguage } from './voicelangs.js'

export { VT_LANGUAGES, vtLanguage } from './voicelangs.js'

// shorter than this is a click, not words (the chat mic uses the same floor)
export const VT_MIN_BYTES = 2000
export const VT_MAX_BYTES = 40 * 1024 * 1024

// where one recording waits for Whisper: a new name each time, in the system's temp folder
export const vtTempFile = (dir = os.tmpdir()) => path.join(dir, `ivs-type-${randomUUID().slice(0, 12)}.webm`)

// Settings as the window uses them, with the defaults (paths.js DEFAULT_SETTINGS has the same three keys).
export const VT_COMBOS = ['ctrl+win', 'ctrl+alt+space', 'ctrl+shift+space']
export function vtSettings(s = {}) {
  return {
    hotkey: s.voiceTypeHotkey !== false,
    combo: VT_COMBOS.includes(s.voiceTypeCombo) ? s.voiceTypeCombo : 'ctrl+win',
    language: vtLanguage(s.voiceTypeLanguage) || 'auto'
  }
}

// Is voice typing ready on this PC? installed: the voice engine (Whisper comes with it) is set up here; cloud: IV Studio
// renders in the cloud now, where the Voices page sets voices up in the cloud, which voice typing doesn't use.
export function vtStatus({ engine, target }) {
  const st = engine.status()
  return { installed: !!st.installed, installing: !!st.installing, running: !!st.running, size: st.setup?.size || 0, cloud: target === 'cloud' }
}

// While someone is still talking: start this PC's engine and load Whisper, so the words come back sooner when they
// stop (the first load takes a while, see the README). Same device choice as vtHear; never fails the recording.
export async function vtWarm({ voices, busy = async () => false }) {
  if (!voices.engine.installed()) return { missing: true }
  const gpuBusy = await busy().catch(() => false)
  voices.engine
    .call('load_asr', gpuBusy ? { device: 'cpu' } : {}, { room: false })
    .then(() => voices.releaseSoon?.(), () => {})
  return { warming: true, device: gpuBusy ? 'cpu' : 'auto' }
}

// bytes: what the window recorded (webm/opus). Returns { text, device } or { missing: true } when the engine isn't set
// up on this PC. busy: async () => true while this PC's ComfyUI has a render running or waiting.
export async function vtHear({ bytes, language, voices, busy = async () => false, tmpDir = os.tmpdir() }) {
  if (!voices.engine.installed()) return { missing: true }
  const buf = Buffer.from(bytes || [])
  if (buf.length < VT_MIN_BYTES) throw new Error('That was too short to hear. Talk a little longer.')
  if (buf.length > VT_MAX_BYTES) throw new Error('That recording is too long. Stop after a minute or two.')
  const file = vtTempFile(tmpDir)
  fs.writeFileSync(file, buf)
  try {
    const gpuBusy = await busy().catch(() => false)
    const text = await voices.transcribe(file, { local: true, language: vtLanguage(language), device: gpuBusy ? 'cpu' : null, room: false })
    return { text: String(text || '').replace(/\s+/g, ' ').trim(), device: gpuBusy ? 'cpu' : 'auto' }
  } finally {
    fs.rmSync(file, { force: true })
  }
}
