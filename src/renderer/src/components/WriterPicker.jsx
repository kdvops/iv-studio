import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// Who writes the prompt (Matthew 2026-12-21, "make "What it shows" write for me model picker more clear and clean"): the
// button says who writes now; its menu gives each writer a mark, a line on what it does, what it uses and whether it's
// ready. It opens over the page (a portal), so no card cuts it off.
// writers: [{ id, name, line, uses, runs, off }] (off: why it isn't ready, in a word or two)
const Mark = ({ w }) => (
  <span className={`wp-mark wp-${w.id}`} aria-hidden="true">
    {w.id === 'local' ? (
      <svg viewBox="0 0 24 24">
        <rect x="6" y="6" width="12" height="12" />
        <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
      </svg>
    ) : (
      w.id === 'codex' ? 'G' : w.name.slice(0, 1)
    )}
  </span>
)

export default function WriterPicker({ writers, value, disabled, onPick }) {
  const [open, setOpen] = useState(false)
  const btn = useRef(null)
  const now = writers.find((w) => w.id === value)
  const close = (focus) => {
    setOpen(false)
    if (focus) setTimeout(() => btn.current?.focus(), 0)
  }
  return (
    <span className="writer-engine">
      <button ref={btn} type="button" className="wp-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Who writes the prompt: ${now?.name || 'choose'}`} disabled={disabled} onClick={() => setOpen(!open)}>
        {now && <Mark w={now} />}
        <span className="wp-btn-text">
          <span className="wp-btn-kicker">Written by</span>
          <span className="wp-btn-name">{now?.name || 'Choose'}</span>
        </span>
        {now?.off ? <span className="wp-off">{now.off}</span> : now && <span className="wp-uses">{now.uses}</span>}
        <i className="wp-caret" aria-hidden="true" />
      </button>
      {open && createPortal(<Menu at={btn} writers={writers} value={value} onClose={close} onPick={(id) => (id !== value && onPick(id), close(true))} />, document.body)}
    </span>
  )
}

function Menu({ at, writers, value, onPick, onClose }) {
  const box = useRef(null)
  const [pos, setPos] = useState(null)
  useLayoutEffect(() => {
    const b = at.current.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = box.current
    const below = window.innerHeight - b.bottom - 12
    setPos({ left: Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8)), top: below >= h || b.top < h ? Math.max(8, Math.min(b.bottom + 6, window.innerHeight - h - 8)) : b.top - h - 6 })
  }, [])
  useEffect(() => {
    if (!pos) return
    ;(box.current.querySelector('[aria-checked="true"]') || box.current.querySelector('button'))?.focus()
    const away = (e) => !box.current?.contains(e.target) && !at.current?.contains(e.target) && onClose()
    const moved = (e) => !box.current?.contains(e.target) && onClose()
    document.addEventListener('pointerdown', away)
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', moved)
    return () => {
      document.removeEventListener('pointerdown', away)
      window.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', moved)
    }
  }, [!!pos])
  function keys(e) {
    if (e.key === 'Escape') return e.stopPropagation(), onClose(true)
    if (e.key === 'Tab') return onClose(true)
    const all = [...box.current.querySelectorAll('button')]
    const i = all.indexOf(document.activeElement)
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key]
    if (to != null) e.preventDefault(), all[to].focus()
  }
  return (
    <div ref={box} className="wp-menu" role="menu" aria-label="Who writes the prompt" style={pos || { visibility: 'hidden', left: 0, top: 0 }} onKeyDown={keys}>
      <p className="wp-head">Who writes the prompt?</p>
      {writers.map((w) => (
        <button key={w.id} type="button" role="menuitemradio" aria-checked={w.id === value} className={`wp-row ${w.id === value ? 'on' : ''}`} onClick={() => onPick(w.id)}>
          <Mark w={w} />
          <span className="wp-row-text">
            <b>{w.name}</b>
            <span>{w.line}</span>
          </span>
          <span className="wp-row-end">
            <span className="wp-uses">{w.uses}</span>
            {w.off ? <span className="wp-off">{w.off}</span> : <span className="wp-ready">{w.id === value ? 'In use' : 'Ready'}</span>}
          </span>
        </button>
      ))}
      <p className="wp-foot">This is for this page only. Settings, Prompt writer sets the one every page starts with.</p>
    </div>
  )
}
