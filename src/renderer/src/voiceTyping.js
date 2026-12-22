// Voice typing: talk instead of typing, in IV Studio's own windows (the main window and the popped-out chat). Two ways
// in: the small mic in the boxes where people write sentences (MicButton.jsx), and holding a key combo (Ctrl+Win by
// default) in any text box (VoiceTyping.jsx). IV Studio's own Whisper on this PC writes it down (main process
// voicetype:hear, src/service/voicetype.js); nothing is sent off the PC.
//
// The first half of this file is plain logic (no window needed, test/voice-typing.mjs); the second half is the one
// recording session both ways share, so only one recording runs at a time.
import { micErrorText, openRecorder, MIN_BYTES } from './voiceRecorder.js'

// ---------- the keys ----------
// A press shorter than this is a tap: tap to start, tap again to stop. Held longer, letting go stops it.
export const TAP_MS = 300
export const COMBOS = {
  'ctrl+win': { id: 'ctrl+win', label: 'Ctrl+Win', keys: ['Control', 'Meta'] },
  'ctrl+alt+space': { id: 'ctrl+alt+space', label: 'Ctrl+Alt+Space', keys: ['Control', 'Alt', ' '] },
  'ctrl+shift+space': { id: 'ctrl+shift+space', label: 'Ctrl+Shift+Space', keys: ['Control', 'Shift', ' '] }
}
export const parseCombo = (id) => COMBOS[String(id || '').toLowerCase().replace(/\s+/g, '')] || COMBOS['ctrl+win']
// Windows reports the Windows key as Meta (OS on some older keyboards' drivers); Space as ' ' with code Space
const keyName = (e) => (e.key === 'OS' || e.key === 'Win' ? 'Meta' : e.code === 'Space' || e.key === 'Spacebar' ? ' ' : e.key)
const MOD_FLAG = { Control: 'ctrlKey', Meta: 'metaKey', Alt: 'altKey', Shift: 'shiftKey' }

// Is this keydown the moment the whole combo is held? Every key of the combo is down (the pressed key, or its modifier
// flag), and no other modifier is.
export function comboDown(combo, e) {
  const k = keyName(e)
  if (!combo.keys.includes(k)) return false
  for (const key of combo.keys) {
    if (key === k) continue
    if (MOD_FLAG[key] ? !e[MOD_FLAG[key]] : true) return false
  }
  for (const [mod, flag] of Object.entries(MOD_FLAG)) if (!combo.keys.includes(mod) && e[flag]) return false
  // the last key of a Space combo must be Space itself, so Ctrl+Alt held after Space doesn't count
  if (combo.keys.includes(' ') && k !== ' ') return false
  return true
}
// letting go of any key of the combo ends the hold
export const comboUp = (combo, e) => combo.keys.includes(keyName(e))
// a key that isn't part of the combo, pressed while holding it: another shortcut (Ctrl+Win+D), so the voice is dropped
export const otherKey = (combo, e) => !combo.keys.includes(keyName(e))

// Hold or tap, as one step at a time. hk: { mode: null | 'hold' | 'latched', t0 }. ev.kind: down (the combo is
// held), up (a key of it let go), other (another key while holding), blur (the window lost the keys).
// phase: the session's phase. Returns the next hk and what to do: start, finish, cancel, latch or null.
export const HK_IDLE = { mode: null, t0: 0 }
export function hotkeyStep(hk, ev, phase = 'idle') {
  if (ev.kind === 'down') {
    if (hk.mode === 'latched') return { hk: HK_IDLE, act: phase === 'idle' ? null : 'finish' }
    if (hk.mode === 'hold' || phase !== 'idle') return { hk, act: null }
    return { hk: { mode: 'hold', t0: ev.at }, act: 'start' }
  }
  if (ev.kind === 'up') {
    if (hk.mode !== 'hold') return { hk, act: null }
    return ev.at - hk.t0 < TAP_MS ? { hk: { mode: 'latched', t0: hk.t0 }, act: 'latch' } : { hk: HK_IDLE, act: 'finish' }
  }
  if (ev.kind === 'other') return hk.mode === 'hold' ? { hk: HK_IDLE, act: 'cancel' } : { hk, act: null }
  if (ev.kind === 'blur') return hk.mode ? { hk: HK_IDLE, act: 'finish' } : { hk, act: null }
  return { hk, act: null }
}

// ---------- the boxes ----------
const TEXT_TYPES = ['text', 'search', 'url', '']
// A box voice typing writes into: a textarea, a text, search or address input, or an editable area. Not one that is
// switched off, read-only, a password, or marked data-voice="off".
export function eligibleBox(el) {
  if (!el || el.disabled || el.readOnly) return false
  if (el.dataset?.voice === 'off' || el.getAttribute?.('data-voice') === 'off') return false
  const tag = String(el.tagName || '').toLowerCase()
  if (tag === 'textarea') return true
  if (tag === 'input') return TEXT_TYPES.includes(String(el.getAttribute?.('type') ?? el.type ?? '').toLowerCase())
  return el.isContentEditable === true
}

// The words go in at the cursor, or in place of what is selected, keeping everything else. A space is added where the
// words would touch the text around them. Returns the new value and where the cursor goes (after the words).
export function insertText(value, start, end, words) {
  const v = String(value ?? '')
  const said = String(words ?? '').trim()
  let a = Number.isInteger(start) ? Math.max(0, Math.min(start, v.length)) : v.length
  let b = Number.isInteger(end) ? Math.max(a, Math.min(end, v.length)) : a
  if (!said) return { value: v, caret: b }
  const before = v.slice(0, a)
  const after = v.slice(b)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^[\s.,!?;:)\]}"'’”]/.test(after) ? ' ' : ''
  const piece = lead + said + trail
  return { value: before + piece + after, caret: before.length + lead.length + said.length }
}

// React keeps its own copy of a controlled box's value: setting el.value directly is undone on the next render. The
// prototype's own value setter, then an input event, is what React's onChange hears (as if typed).
export function setBoxValue(el, value) {
  const proto = Object.getPrototypeOf(el)
  const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value')
  if (desc?.set) desc.set.call(el, value)
  else el.value = value
  const Ev = typeof InputEvent === 'function' ? InputEvent : Event
  el.dispatchEvent(new Ev('input', { bubbles: true, inputType: 'insertText' }))
}

// Where the cursor or selection is now, to put the words there later (the box can lose focus while listening).
export function readSelection(el) {
  if (!el) return null
  if (el.isContentEditable && typeof window !== 'undefined') {
    const s = window.getSelection()
    return s && s.rangeCount && el.contains(s.anchorNode) ? { range: s.getRangeAt(0).cloneRange() } : null
  }
  return { start: el.selectionStart ?? null, end: el.selectionEnd ?? null }
}

// Puts the words into the box and tells the page (input event), then gives the box the focus back with the cursor after
// the words, so a box that saves when it loses focus saves them as usual. Returns false when the box is gone.
export function insertIntoBox(el, words, sel = null) {
  if (!el || el.isConnected === false) return false
  if (el.isContentEditable) {
    el.focus?.({ preventScroll: true })
    if (sel?.range && typeof window !== 'undefined') {
      const s = window.getSelection()
      s.removeAllRanges()
      s.addRange(sel.range)
    }
    document.execCommand('insertText', false, String(words).trim())
    return true
  }
  const live = typeof document !== 'undefined' && document.activeElement === el
  const start = live ? el.selectionStart : sel?.start
  const end = live ? el.selectionEnd : sel?.end
  const { value, caret } = insertText(el.value, start ?? null, end ?? null, words)
  setBoxValue(el, value)
  el.focus?.({ preventScroll: true })
  try {
    el.setSelectionRange?.(caret, caret)
  } catch {}
  return true
}

// ---------- what voice typing says ----------
const GB = (b) => `${Math.round((b || 0) / 1024 ** 3)} GB`
export function notInstalledText({ cloud = false, size = 0 } = {}) {
  const base = `Voice typing writes down what you say with IV Studio’s own speech engine, here on this PC, so nothing you say leaves your computer. It comes with the voices setup (about ${GB(size || 12 * 1024 ** 3)}, once, free).`
  return cloud ? `${base} IV Studio renders in the cloud right now, and voices set up from there go in the cloud, so switch back to rendering on this PC first.` : base
}
export const noBoxText = (combo) => `Click in a box first, then hold ${parseCombo(combo).label} to talk.`
export const NOTHING_HEARD = 'Nothing was heard. Check your microphone, then try again.'
export const TOO_SHORT = 'That was too short to hear. Talk a little longer.'
export const BOX_GONE = 'The box closed before the words were written, so they weren’t put in.'
export const writingText = (cold) => (cold ? 'Writing it down… The first time takes a little longer.' : 'Writing it down…')

// ---------- the one session ----------
// phase: idle | starting | listening | writing. via: 'mic' (MicButton) or 'hotkey'. latched: a hotkey tap is
// recording until the next tap. cold: the speech engine wasn't running, so writing this one down takes longer.
// notice: { kind: 'missing' | 'info', text, box, at } for VoiceTyping.jsx to show.
let state = { phase: 'idle', box: null, via: null, secs: 0, latched: false, cold: false, notice: null }
let rec = null
let sel = null
let pending = null // 'finish' | 'cancel' asked for while the recorder was still starting
let options = { language: 'auto', combo: 'ctrl+win' }
const subs = new Set()
const set = (patch) => {
  state = { ...state, ...patch }
  for (const fn of subs) fn(state)
}
const offWindow = []
function watchWindow() {
  if (typeof window === 'undefined') return
  // the mic never stays on: the window losing focus or being hidden ends the recording (and writes what was said)
  const away = () => (state.phase === 'listening' ? vt.finish() : state.phase === 'starting' ? (pending = 'finish') : null)
  const hidden = () => document.visibilityState === 'hidden' && away()
  // Esc drops it; Enter stops it (the mic, or a tapped hotkey), instead of reaching the box or sending a chat message
  const keys = (e) => {
    if (state.phase !== 'listening' && state.phase !== 'starting') return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      vt.cancel()
    } else if (e.key === 'Enter' && !e.repeat && (state.via === 'mic' || state.latched)) {
      e.preventDefault()
      e.stopPropagation()
      vt.finish()
    }
  }
  window.addEventListener('blur', away)
  document.addEventListener('visibilitychange', hidden)
  window.addEventListener('keydown', keys, true)
  offWindow.push(() => window.removeEventListener('blur', away), () => document.removeEventListener('visibilitychange', hidden), () => window.removeEventListener('keydown', keys, true))
}
const unwatch = () => offWindow.splice(0).forEach((f) => f())
const end = (patch = {}) => {
  unwatch()
  rec = null
  sel = null
  pending = null
  set({ phase: 'idle', box: null, via: null, secs: 0, latched: false, cold: false, ...patch })
}

export const vt = {
  get: () => state,
  subscribe(fn) {
    subs.add(fn)
    return () => subs.delete(fn)
  },
  configure(o) {
    options = { ...options, ...o }
  },
  options: () => options,
  notify(text, box = null, kind = 'info') {
    set({ notice: { kind, text, box, at: Date.now() } })
  },
  clearNotice: () => set({ notice: null }),
  async start(box, via = 'mic') {
    if (state.phase !== 'idle' || !box) return false
    set({ phase: 'starting', box, via, secs: 0, latched: false, notice: null })
    sel = readSelection(box)
    watchWindow()
    let st
    try {
      st = await window.ivstudio.voicetype.status()
    } catch (err) {
      end({ notice: { kind: 'info', text: err.message, box, at: Date.now() } })
      return false
    }
    if (!st.installed) {
      end({ notice: { kind: 'missing', text: notInstalledText(st), box, at: Date.now() } })
      return false
    }
    if (pending === 'cancel') return end(), false
    try {
      rec = await openRecorder({ onTick: (secs) => state.phase === 'listening' && set({ secs }), onLimit: () => vt.finish() })
    } catch (err) {
      end({ notice: { kind: 'info', text: micErrorText(err), box, at: Date.now() } })
      return false
    }
    if (state.phase !== 'starting') {
      rec.drop()
      return false
    }
    set({ phase: 'listening', cold: !st.running })
    // Whisper loads while they talk (the first load is the slow part)
    if (!st.running) window.ivstudio.voicetype.warm?.().catch(() => {})
    if (pending === 'cancel') vt.cancel()
    else if (pending === 'finish') vt.finish()
    return true
  },
  latch: () => state.phase !== 'idle' && set({ latched: true }),
  cancel() {
    if (state.phase === 'starting') return void (pending = 'cancel')
    if (state.phase !== 'listening') return
    rec?.drop()
    end()
  },
  async finish() {
    if (state.phase === 'starting') return void (pending = 'finish')
    if (state.phase !== 'listening' || !rec) return
    const { box } = state
    const r = rec
    const where = sel
    set({ phase: 'writing' })
    unwatch()
    const info = (text, kind = 'info') => end({ notice: { kind, text, box, at: Date.now() } })
    try {
      const bytes = await r.stop()
      if (!bytes || bytes.length < MIN_BYTES) return info(TOO_SHORT)
      const out = await window.ivstudio.voicetype.hear({ bytes, language: options.language })
      if (out?.missing) return info(notInstalledText(await window.ivstudio.voicetype.status().catch(() => ({}))), 'missing')
      if (!out?.text) return info(NOTHING_HEARD)
      if (!insertIntoBox(box, out.text, where)) return info(`${BOX_GONE} “${out.text}”`)
      end()
    } catch (err) {
      info(err.message)
    }
  }
}
