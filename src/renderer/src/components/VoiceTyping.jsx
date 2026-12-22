import { useEffect, useRef, useState } from 'react'
import { comboDown, comboUp, eligibleBox, HK_IDLE, hotkeyStep, noBoxText, otherKey, parseCombo, vt, writingText } from '../voiceTyping'
import '../voicetyping.css'

// Voice typing in this window (voiceTyping.js): the talk-in-any-box keys, the floating Listening pill near the box,
// and voice typing's own notices (no box picked, the speech engine not set up yet, nothing heard). One in the main
// window (App.jsx) and one in the popped-out chat (ChatWindow.jsx). Only IV Studio's own windows: the keys work while
// one of them has the focus, never in other programs.
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// Settings → Voice typing (VoiceTypingCard.jsx), with the defaults
const fromSettings = (s = {}) => ({ hotkey: s.voiceTypeHotkey !== false, combo: parseCombo(s.voiceTypeCombo).id, language: s.voiceTypeLanguage || 'auto' })

// where to draw something next to a box: just above its top-right corner, or below when there's no room above
function near(box) {
  if (!box?.getBoundingClientRect || box.isConnected === false) return { left: '50%', bottom: 28, transform: 'translateX(-50%)' }
  const r = box.getBoundingClientRect()
  const right = Math.max(12, window.innerWidth - r.right)
  return r.top > 60 ? { right, top: r.top - 8, transform: 'translateY(-100%)' } : { right, top: Math.min(window.innerHeight - 60, r.bottom + 8) }
}

// Opens Audio → Voices, where the voice engine is set up: here in the main window, or from the chat's own window
export function openVoices() {
  if (window.location.hash === '#chat') return window.ivstudio.chat.openInApp({ kind: 'voices' }).catch(() => {})
  window.dispatchEvent(new CustomEvent('iv:go', { detail: { page: 'voices', section: 'audio' } }))
}

export default function VoiceTyping() {
  const [s, setS] = useState(vt.get)
  const [opts, setOpts] = useState(() => fromSettings())
  const hk = useRef(HK_IDLE)
  useEffect(() => vt.subscribe(setS), [])

  // the settings, again whenever they change here or this window comes back to the front (the other window may have
  // changed them)
  useEffect(() => {
    const load = () =>
      window.ivstudio.settings.get().then((x) => {
        const o = fromSettings(x)
        vt.configure(o)
        setOpts(o)
      }, () => {})
    load()
    window.addEventListener('iv:settings', load)
    window.addEventListener('focus', load)
    return () => (window.removeEventListener('iv:settings', load), window.removeEventListener('focus', load))
  }, [])

  // the keys: hold to talk, or tap to start and tap again to stop (voiceTyping.js hotkeyStep)
  useEffect(() => {
    if (!opts.hotkey) return
    const combo = parseCombo(opts.combo)
    const run = (act) => {
      if (act === 'start') {
        const box = document.activeElement
        if (!eligibleBox(box)) {
          hk.current = HK_IDLE
          return vt.notify(noBoxText(combo.id))
        }
        vt.start(box, 'hotkey')
      } else if (act === 'finish') vt.finish()
      else if (act === 'cancel') vt.cancel()
      else if (act === 'latch') vt.latch()
    }
    const step = (ev) => {
      const r = hotkeyStep(hk.current, { ...ev, at: performance.now() }, vt.get().phase)
      hk.current = r.hk
      run(r.act)
    }
    const down = (e) => {
      if (comboDown(combo, e)) {
        // a Space combo would otherwise type a space; Windows still sees the Windows key (see the README)
        e.preventDefault()
        if (e.repeat) return
        step({ kind: 'down' })
      } else if (hk.current.mode === 'hold' && otherKey(combo, e)) step({ kind: 'other' })
    }
    const up = (e) => {
      if (hk.current.mode === 'hold' && comboUp(combo, e)) step({ kind: 'up' })
    }
    // the keyup can be lost when the window loses the focus (the Start menu, Alt+Tab): the session finishes then
    // (voiceTyping.js), and the keys start over
    const away = () => (hk.current = HK_IDLE)
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', away)
    return () => (window.removeEventListener('keydown', down, true), window.removeEventListener('keyup', up, true), window.removeEventListener('blur', away))
  }, [opts.hotkey, opts.combo])

  // a session that ends any other way (Esc, the mic, the window losing focus) lets go of a tapped hotkey too
  useEffect(() => {
    if (s.phase === 'idle') hk.current = HK_IDLE
  }, [s.phase])

  // notices go away by themselves
  useEffect(() => {
    if (!s.notice) return
    const t = setTimeout(() => vt.clearNotice(), s.notice.kind === 'missing' ? 15000 : 6000)
    return () => clearTimeout(t)
  }, [s.notice])

  const label = parseCombo(opts.combo).label
  const pill = s.via === 'hotkey' && s.phase !== 'idle'
  return (
    <>
      {pill && (
        <div className={`vt-pill ${s.phase}`} style={near(s.box)} role="status" aria-live="polite">
          {s.phase === 'writing' ? (
            <>
              <span className="vt-spin" aria-hidden="true" />
              <b>{writingText(s.cold)}</b>
            </>
          ) : (
            <>
              <i className="vt-dot" aria-hidden="true" />
              <b>{s.phase === 'starting' ? 'Starting…' : 'Listening'}</b>
              <span className="mono">{mmss(s.secs)}</span>
              <span className="dim">{s.latched ? `Press ${label} again to stop. Esc drops it.` : `Let go to write it down. Esc drops it.`}</span>
            </>
          )}
        </div>
      )}
      {s.notice && (
        <div className={`vt-notice ${s.notice.kind}`} style={near(s.notice.box)} role="alert">
          <p>{s.notice.text}</p>
          <div className="vt-notice-row">
            {s.notice.kind === 'missing' && (
              <button className="btn btn-small btn-primary" onClick={() => (vt.clearNotice(), openVoices())}>
                Set up voices
              </button>
            )}
            <button className="btn btn-small" onClick={() => vt.clearNotice()}>
              {s.notice.kind === 'missing' ? 'Not now' : 'OK'}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
