import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { eligibleBox, parseCombo, vt, writingText } from '../voiceTyping'
import '../voicetyping.css'

// The small mic in a text box (voice typing, voiceTyping.js): put <MicButton /> straight after the <textarea> or
// <input>. It sits in the box's bottom-right corner; click to talk, click again (or Enter) to put the words in at the
// cursor, Esc drops it. Its box is the element just before it, so no ref is needed.
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export default function MicButton({ label = 'Talk instead of typing' }) {
  const ref = useRef(null)
  const box = useRef(null)
  const [pos, setPos] = useState(null)
  const [s, setS] = useState(vt.get)
  useEffect(() => vt.subscribe(setS), [])

  // find the box and keep the mic on its corner as the box (or anything above it) changes size. After every render:
  // a box with a key can be replaced by a new one (a shot's prompt after it saves), and the mic follows it.
  const watch = useRef(null)
  useLayoutEffect(() => {
    const me = ref.current
    const el = me?.previousElementSibling
    if (el === box.current) return
    watch.current?.()
    watch.current = null
    box.current = null
    if (!el || !eligibleBox(el)) return
    box.current = el
    const parent = me.parentElement
    if (parent && getComputedStyle(parent).position === 'static') parent.style.position = 'relative'
    el.setAttribute('data-vt-mic', '')
    const place = () => setPos({ left: el.offsetLeft + el.offsetWidth - 6, top: el.offsetTop + el.offsetHeight - 6, hidden: !el.offsetWidth })
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    if (parent) ro.observe(parent)
    watch.current = () => (ro.disconnect(), el.removeAttribute('data-vt-mic'))
  })
  useEffect(
    () => () => {
      watch.current?.()
      watch.current = null
      box.current = null
    },
    []
  )

  const mine = s.box && s.box === box.current
  const phase = mine ? s.phase : 'idle'
  const busyElsewhere = !mine && s.phase !== 'idle'
  const click = () => {
    const el = box.current
    if (!el) return
    if (phase === 'listening') return vt.finish()
    if (phase === 'idle' && !busyElsewhere) vt.start(el, 'mic')
  }
  const tip = phase === 'listening' ? 'Put the words in (click or Enter). Esc drops them.' : phase === 'writing' ? 'Writing it down…' : phase === 'starting' ? 'Starting the microphone…' : vt.options().hotkey === false ? label : `${label}. Or hold ${parseCombo(vt.options().combo).label} in any box.`
  return (
    <span ref={ref} className={`vt-mic-wrap ${phase}`} style={pos ? { left: pos.left, top: pos.top, visibility: pos.hidden ? 'hidden' : undefined } : { visibility: 'hidden' }}>
      {phase === 'listening' && (
        <span className="vt-mic-time mono" role="status" aria-live="polite">
          <i className="vt-dot" aria-hidden="true" />
          {mmss(s.secs)}
        </span>
      )}
      {phase === 'writing' && (
        <span className="vt-mic-time" role="status" aria-live="polite">
          {writingText(s.cold)}
        </span>
      )}
      <button
        type="button"
        className={`vt-mic ${phase}`}
        disabled={busyElsewhere || phase === 'writing' || box.current?.disabled}
        aria-label={phase === 'listening' ? 'Stop and put the words in' : label}
        aria-pressed={phase === 'listening'}
        title={tip}
        // keep the focus (and the cursor) in the box while clicking the mic
        onMouseDown={(e) => e.preventDefault()}
        onClick={click}
      >
        {phase === 'writing' || phase === 'starting' ? (
          <span className="vt-spin" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        )}
      </button>
    </span>
  )
}
