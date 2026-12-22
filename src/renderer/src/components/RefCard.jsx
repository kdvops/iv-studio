import { useEffect, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { cardSummary, hasCard, roleOf, rolesFor } from '../../../service/refcards.js'

// A reference as a card that flips (2026-12-08, Matthew: "click on it, and the card flips around and shows them in
// a clean way what the stuff is"). The front is the picture, with who or what it is; the back says, in plain words,
// who it is, what the shot takes from it and what they do, and lets the person change any of it. The writers get the
// card (refcards.js), so the idea can be one short line.
// item: { kind, path, source?, edit?, info?, card? }. tag: how the prompt names it (<Picture 1>, @image1).
// onCard(card): a change on the back. guessing: IV Studio is looking at it. onGuess(): Fill this in from the picture.
export function RefCard({ item, tag, onEdit, onRemove, onCard, guessing = false, onGuess, extra = null }) {
  const [flipped, setFlipped] = useState(false)
  const back = useRef(null)
  const front = useRef(null)
  const card = item.card || {}
  const role = roleOf(item.kind, card.role)
  const filled = hasCard(card)
  const len = item.info?.duration
  const base = String(item.source || item.path).split(/[\\/]/).pop()
  const set = (patch) => onCard({ ...card, role: card.role || role?.id, ...patch, auto: false })
  const flip = (to) => {
    setFlipped(to)
    // the side that shows gets the keyboard; the hidden side's controls leave the tab order (inert)
    requestAnimationFrame(() => (to ? back.current?.querySelector('input, textarea, button')?.focus() : front.current?.focus()))
  }
  useEffect(() => {
    if (!flipped) return
    const key = (e) => e.key === 'Escape' && flip(false)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [flipped])

  return (
    <div className={`ref-card ${item.kind} ${flipped ? 'flipped' : ''}`}>
      <div className="ref-card-inner">
        <div className="ref-card-face ref-card-front media-tile" inert={flipped}>
          <button ref={front} className="media-thumb" onClick={() => flip(true)} aria-label={`${tag}: ${filled ? cardSummary(item.kind, card) : 'say who or what this is'}. Click to flip.`}>
            {item.kind === 'picture' && <img src={fileUrl(item.path)} alt="" />}
            {item.kind === 'video' && <video src={`${fileUrl(item.path)}#t=0.1`} muted preload="metadata" />}
            {item.kind === 'audio' && <span className="media-wave">♪</span>}
            <span className="ref-card-hint mono">{filled ? 'Flip' : 'Who’s this?'}</span>
          </button>
          <div className="media-meta">
            <span className="ref-card-head">
              <span className="mono pink">{tag}</span>
              {guessing ? <span className="ref-card-looking small dim">Looking at it…</span> : filled ? <span className="ref-card-name">{card.name || role?.label}</span> : <button className="link-btn small" onClick={() => flip(true)}>Say who or what this is</button>}
            </span>
            {filled && card.does ? <span className="ref-card-does small dim">{card.does}</span> : <span className="mono dim small">{[filled && role?.label, len && `${len.toFixed(2)} s`, item.info?.width && `${item.info.width}×${item.info.height}`].filter(Boolean).join(' · ') || base}</span>}
            {extra}
          </div>
          <button className="media-remove" onClick={onRemove} title="Remove">
            ×
          </button>
        </div>

        <div ref={back} className="ref-card-face ref-card-back" inert={!flipped} aria-hidden={!flipped}>
          <div className="ref-card-back-head">
            <span className="mono pink">{tag}</span>
            <button className="btn btn-small" onClick={() => flip(false)}>
              Done
            </button>
          </div>
          <label className="ref-card-field">
            <span className="small dim">{item.kind === 'audio' ? 'Whose sound is this?' : 'Who or what is this?'}</span>
            <input value={card.name || ''} placeholder={item.kind === 'picture' ? 'Maya, the dog, the café…' : item.kind === 'video' ? 'The dance, the car chase…' : 'Maya’s voice, the rain…'} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <div className="ref-card-roles" role="radiogroup" aria-label="What the shot takes from it">
            {rolesFor(item.kind).map((r) => (
              <button key={r.id} role="radio" aria-checked={role?.id === r.id} className={`chip ${role?.id === r.id ? 'on' : ''}`} onClick={() => set({ role: r.id })}>
                {r.label}
              </button>
            ))}
          </div>
          {role && <p className="ref-card-take small">Takes {role.take}.</p>}
          {item.kind !== 'audio' && (
            <label className="ref-card-field">
              <span className="small dim">{role?.id === 'person' ? 'What do they do in this shot?' : 'What happens with it? (optional)'}</span>
              <textarea rows={2} value={card.does || ''} placeholder={role?.id === 'person' ? 'Rides past the café and waves' : role?.id === 'place' ? 'It’s where the shot happens, at sunset' : ''} maxLength={240} onChange={(e) => set({ does: e.target.value })} />
            </label>
          )}
          <div className="ref-card-back-foot">
            {onGuess && item.kind !== 'audio' && (
              <button className="link-btn small" disabled={guessing} onClick={onGuess}>
                {guessing ? 'Looking at it…' : 'Fill this in from the picture'}
              </button>
            )}
            {onEdit && (
              <button className="link-btn small" onClick={() => (flip(false), onEdit())}>
                {item.kind === 'picture' ? 'Crop' : 'Trim'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
