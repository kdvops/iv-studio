import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TOURS, markTourSeen } from '../tours'

const PAD = 8 // room round the lit part
const GAP = 14 // between the lit part and the card
const EDGE = 12 // kept clear of the window's edges

// The first on-screen element a step points at (a selector, or a list of them), or null.
function targetOf(step) {
  if (!step?.at) return null
  for (const sel of [].concat(step.at)) {
    let els
    try {
      // "step:Shape and size" is the Create-style step card with that heading
      els = sel.startsWith('step:') ? [...document.querySelectorAll('.create-step')].filter((s) => s.querySelector('.step-head h2')?.textContent.trim() === sel.slice(5)) : document.querySelectorAll(sel)
    } catch {
      continue
    }
    for (const el of els) {
      if (el.closest('.tour')) continue
      const r = el.getBoundingClientRect()
      if (r.width > 4 && r.height > 4 && getComputedStyle(el).visibility !== 'hidden') return el
    }
  }
  return null
}

const usable = (step) => !step.at || !!targetOf(step)

// a part taller than the window less room for the card is shown from its top
const tallOf = (r) => r.height > window.innerHeight - 260

// The fixed title bar across the top. A part inside it (the ComfyUI badge, the meter, Chat) is lit exactly where it
// is; any other part is lit only below the bar, since the page scrolls under it. A fixed 48 px floor used to push the
// light for title-bar parts to just under the bar. The chat's own window has no such bar.
const BAR = 'header.titlebar'
const inBar = (el) => !!el.closest(BAR)
const barFloor = (el) => (inBar(el) ? 0 : Math.max(0, document.querySelector(BAR)?.getBoundingClientRect().bottom || 0))
// A part of the page that stays put while it scrolls (a sticky timeline, say) and sits over the top of this part, or
// null: the part then looks on screen but is hidden, and the light would frame what is on top of it
const coverOf = (el, r, floor) => {
  const y = Math.max(r.top, floor) + 6
  if (y >= Math.min(r.bottom, window.innerHeight)) return null
  const x = Math.min(Math.max(r.left + Math.min(r.width / 2, 40), 0), window.innerWidth - 1)
  let t = document.elementsFromPoint(x, y).find((e) => !e.closest('.tour'))
  if (!t || t === el || el.contains(t) || t.contains(el)) return null
  for (; t && t !== document.body; t = t.parentElement) {
    if (t.contains(el)) return null
    const p = getComputedStyle(t).position
    if (p === 'sticky' || p === 'fixed') return t
  }
  return null
}
// What covers the part's top: { top: its foot } for a bar stuck across the top of the page (the film's step bar, a
// timeline), the light then starting under it; { low: true } for a bar along the window's foot (Create's dock), the
// part then being below what shows. Create at 1100x720 took its dock for a top bar and scrolled "Who's in it" the
// wrong way, leaving its light a sliver at the window's foot.
const coverInfo = (el, r) => {
  if (inBar(el)) return {}
  const c = coverOf(el, r, barFloor(el))
  if (!c) return {}
  const b = c.getBoundingClientRect()
  return b.bottom < window.innerHeight / 2 && b.top <= barFloor(el) + 24 ? { top: b.bottom } : { low: true }
}
// Where the light may start: under the title bar, and under a bar stuck across the top over the part
const floorOf = (el, r = el.getBoundingClientRect()) => Math.max(barFloor(el), coverInfo(el, r).top ?? 0)
// the part's top is out of the view of the box that scrolls it (the render tray's list, say)
const clipped = (el, r) => {
  for (let a = el.parentElement; a && a !== document.body && !a.classList.contains('page'); a = a.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(a).overflowY) || a.scrollHeight <= a.clientHeight + 1) continue
    const b = a.getBoundingClientRect()
    return r.top < b.top - 1 || r.top + Math.min(r.height, 24) > b.bottom + 1
  }
  return false
}
// out of view: its top under the title bar (or a top bar), its foot past the window's (a tall part needs only its top
// in the upper half), under the foot's bar, or scrolled out of its box
const away = (el, r, floor) => r.top < floor - 1 || (tallOf(r) ? r.top > window.innerHeight / 2 : r.bottom > window.innerHeight - 4) || !!coverInfo(el, r).low || clipped(el, r)

// Scrolls a part into view: to just under a top bar over it, else to the middle (a tall one to the top)
function bring(el, r, floor, behavior) {
  const under = floor - barFloor(el) // how much of the window's top a bar stuck over the part takes, under the title bar
  if (under > 0) {
    // brought down to just under the sticky part: scrolled to the top, with that much room kept above it
    const was = el.style.scrollMarginTop
    el.style.scrollMarginTop = `${Math.round(under + 16)}px`
    el.scrollIntoView({ block: 'start', behavior })
    setTimeout(() => (el.style.scrollMarginTop = was), 900)
  } else if (r.top < floor + 12 || r.bottom > window.innerHeight - 20 || tallOf(r) || coverInfo(el, r).low || clipped(el, r)) el.scrollIntoView({ block: tallOf(r) ? 'start' : 'center', behavior })
}

// Moves the nearest box that scrolls the part so its top sits under the floor (a tall one) or it sits mid-window
function nudge(el, r, floor) {
  for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(a).overflowY) || a.scrollHeight <= a.clientHeight + 1) continue
    const want = tallOf(r) ? floor + 16 : Math.max(floor + 16, (floor + window.innerHeight) / 2 - r.height / 2)
    a.scrollTop += r.top - want
    return
  }
}

// The tour player: one per window. "?" buttons start a page's tour (tours.js startTour); it lights up each part
// in turn and puts a card beside it. Esc closes, the arrow keys step.
export default function TourHost() {
  const [tour, setTour] = useState(null) // { id, steps }
  const [i, setI] = useState(0)
  const [rect, setRect] = useState(null)
  const [card, setCard] = useState({ top: 0, left: 0, ready: false })
  // true while a step's page is still opening (go): the card waits, then shows beside the part or in the middle
  const [seeking, setSeeking] = useState(false)
  const cardRef = useRef(null)
  const elRef = useRef(null)

  useEffect(() => {
    const start = (e) => {
      // a tour by its id, or a one-step tour made on the spot (tours.js spotTour: the chat's "show me where")
      const t = typeof e.detail === 'object' && e.detail?.steps ? e.detail : TOURS[e.detail]
      if (!t) return
      // steps on another page (go) are kept: their part only shows once the app has gone there
      const steps = t.steps.filter((s) => s.go || usable(s))
      if (!steps.length) return
      setTour({ id: t.id || e.detail, title: t.title, steps })
      setI(0)
    }
    window.addEventListener('iv:tour', start)
    return () => window.removeEventListener('iv:tour', start)
  }, [])

  const step = tour?.steps[i]
  const last = tour && i === tour.steps.length - 1
  const close = () => {
    if (tour) markTourSeen(tour.id)
    setTour(null)
    setRect(null)
    setSeeking(false)
  }
  const go = (d) => setI((n) => Math.max(0, Math.min(tour.steps.length - 1, n + d)))

  // find this step's part and bring it into view
  useEffect(() => {
    if (!step) return
    let gone = false
    const show = (el) => {
      setSeeking(false)
      elRef.current = el
      if (!el) return setRect(null)
      const r = el.getBoundingClientRect()
      const floor = floorOf(el, r)
      const top = Math.max(r.top, floor)
      setRect({ top, left: r.left, width: r.width, height: Math.max(0, Math.min(r.bottom, window.innerHeight - 12) - top) })
      // a title-bar part never scrolls: scrolling the page under it moves nothing but the page
      if (inBar(el)) return
      bring(el, r, floor, 'smooth')
      // a smooth scroll can be cut short (Create at 1100x720: Next pressed with the mouse left the page 33 px up
      // and the part below the window, its light squeezed to a sliver at the foot); once it should have ended, a
      // part still out of view is brought in at once
      setTimeout(() => {
        if (elRef.current !== el || !el.isConnected) return
        const b = el.getBoundingClientRect()
        const f = floorOf(el, b)
        if (!away(el, b, f)) return
        bring(el, b, f, 'auto')
        // scrollIntoView can also do nothing at all (the film's settings at the Larger text size, 1100x720: the
        // page stayed put however often it was asked); the box that scrolls it is then moved by hand
        const c = el.getBoundingClientRect()
        const g = floorOf(el, c)
        if (away(el, c, g)) nudge(el, c, g)
      }, 700)
    }
    if (!step.go) {
      show(targetOf(step))
      return
    }
    // another page: go there, then wait (up to 3 s) for its part to appear; if it never does, the card shows
    // in the middle instead
    elRef.current = null
    setRect(null)
    setSeeking(true)
    window.dispatchEvent(new CustomEvent('iv:go', { detail: step.go }))
    const t0 = Date.now()
    const look = () => {
      if (gone) return
      const el = step.at && targetOf(step)
      if (el || !step.at || Date.now() - t0 > 3000) return setTimeout(() => !gone && show(el || null), el ? 250 : 0)
      setTimeout(look, 100)
    }
    setTimeout(look, 150)
    return () => {
      gone = true
    }
  }, [tour, i])

  // follow it while the page scrolls, lays out or resizes
  useEffect(() => {
    if (!tour) return
    let raf
    const tick = () => {
      const el = elRef.current
      if (el && el.isConnected) {
        const b = el.getBoundingClientRect()
        // only the part on screen, so a part taller than the window still shows its whole frame
        const top = Math.max(b.top, floorOf(el, b))
        const bottom = Math.min(b.bottom, window.innerHeight - 12)
        const r = { top, left: b.left, width: b.width, height: Math.max(0, bottom - top) }
        setRect((o) => (o && Math.abs(o.top - r.top) < 0.5 && Math.abs(o.left - r.left) < 0.5 && Math.abs(o.width - r.width) < 0.5 && Math.abs(o.height - r.height) < 0.5 ? o : { top: r.top, left: r.left, width: r.width, height: r.height }))
      } else if (el) setRect(null)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [tour, i])

  // the window or the card changing size places the card again (GitHub #108): the window's zoom follows its size a
  // moment after a resize, and a narrower window makes the card narrower and taller, while the part it points at
  // can stay where it was, so following the part alone left the card past the window's right or bottom edge
  const [fit, setFit] = useState(0)
  useEffect(() => {
    if (!tour) return
    const again = () => setFit((n) => n + 1)
    window.addEventListener('resize', again)
    const ro = typeof ResizeObserver === 'function' && cardRef.current ? new ResizeObserver(again) : null
    ro?.observe(cardRef.current)
    // the card is measured at its real size: once the app's fonts have loaded it is placed again (a card measured in
    // the fallback font came out narrower and shorter, and its foot could end up past the window's edge)
    let gone = false
    document.fonts?.ready?.then(() => !gone && again()).catch(() => {})
    return () => ((gone = true), window.removeEventListener('resize', again), ro?.disconnect())
  }, [tour])

  // the card goes below the part, else above, else beside it, else over its foot; always inside the window, and
  // never taller than it (studio.css: a long card scrolls)
  useLayoutEffect(() => {
    const c = cardRef.current
    if (!c || !tour) return
    // placed here, never hidden from a later effect: a step with nothing to light (rect stays null) used to leave
    // the card invisible behind the dimmed window
    if (seeking) return setCard((o) => (o.ready ? { ...o, ready: false } : o))
    const W = window.innerWidth
    const H = window.innerHeight
    const box = c.getBoundingClientRect()
    const cw = box.width
    const ch = box.height
    const clampX = (x) => Math.max(EDGE, Math.min(W - cw - EDGE, x))
    const clampY = (y) => Math.max(EDGE, Math.min(H - ch - EDGE, y))
    if (!rect) return setCard({ top: clampY((H - ch) / 2), left: clampX((W - cw) / 2), ready: true, side: 'middle' })
    const t = rect.top - PAD
    const b = rect.top + rect.height + PAD
    const l = rect.left - PAD
    const r = rect.left + rect.width + PAD
    const cx = rect.left + rect.width / 2 - cw / 2
    let pos
    if (H - b - GAP >= ch + EDGE) pos = { top: b + GAP, left: clampX(cx), side: 'below' }
    else if (t - GAP >= ch + EDGE) pos = { top: t - GAP - ch, left: clampX(cx), side: 'above' }
    else if (W - r - GAP >= cw + EDGE) pos = { top: clampY(rect.top), left: r + GAP, side: 'right' }
    else if (l - GAP >= cw + EDGE) pos = { top: clampY(rect.top), left: l - GAP - cw, side: 'left' }
    else pos = { top: clampY(Math.min(b, H) - ch - 20), left: clampX(cx), side: 'over' }
    pos = { ...pos, top: clampY(pos.top), left: clampX(pos.left) }
    // the notch on the card's edge points at the middle of the lit part (kept off the rounded corners)
    const across = pos.side === 'below' || pos.side === 'above'
    const along = across ? rect.left + rect.width / 2 - pos.left : pos.side === 'left' || pos.side === 'right' ? rect.top + rect.height / 2 - pos.top : null
    pos.arrow = along == null ? null : Math.round(Math.max(24, Math.min((across ? cw : ch) - 24, along)))
    setCard((o) => (o.ready && o.side === pos.side && o.arrow === pos.arrow && Math.abs(o.top - pos.top) < 1 && Math.abs(o.left - pos.left) < 1 ? o : { ...pos, ready: true }))
  }, [rect, i, tour, seeking, fit])

  useEffect(() => {
    if (!tour) return
    // the keys the tour uses are its own: a tour over a dialog (the Library viewer, the render tray) mustn't also close
    // it with Esc or step its versions with the arrows
    const mine = (e) => (e.preventDefault(), e.stopPropagation())
    const key = (e) => {
      if (e.key === 'Escape') (mine(e), close())
      else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !last)) (mine(e), go(1))
      else if (e.key === 'Enter' && last) (mine(e), close())
      else if (e.key === 'ArrowLeft') (mine(e), go(-1))
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [tour, i])

  useEffect(() => {
    if (tour) cardRef.current?.querySelector('.tour-next')?.focus({ preventScroll: true })
  }, [tour, i])

  if (!tour) return null
  const lit = rect && { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label={`How it works: ${tour.title}`}>
      <div className="tour-block" onPointerDown={(e) => e.preventDefault()} />
      {lit ? <div className="tour-spot" style={lit} /> : <div className="tour-dim" />}
      <div
        ref={cardRef}
        className={`tour-card ${card.ready ? 'ready' : ''} side-${card.side || 'middle'}`}
        style={{ top: card.top, left: card.left, '--arrow': card.arrow == null ? undefined : `${card.arrow}px` }}
      >
        {card.arrow != null && <span className="tour-notch" aria-hidden="true" />}
        <div className="tour-card-top">
          <span className="tour-kicker mono" title={tour.title}>
            {tour.title}
          </span>
          <span className="tour-count mono">
            {i + 1} of {tour.steps.length}
          </span>
          <button className="tour-x" aria-label="Close the tour" onClick={close}>
            ×
          </button>
        </div>
        <div className="tour-progress" aria-hidden="true">
          {tour.steps.map((_, n) => (
            <button key={n} tabIndex={-1} className={n === i ? 'on' : n < i ? 'done' : ''} onClick={() => setI(n)} />
          ))}
        </div>
        {/* a step too tall for the window scrolls here; the title row and the buttons stay put */}
        <div className="tour-body" key={i}>
          <h3>{step.title}</h3>
          <p>{step.text}</p>
        </div>
        <div className="tour-foot">
          {last ? (
            <button className="link-btn mono small tour-quiet" onClick={() => window.ivstudio.learn?.openGuide?.().catch(() => {})}>
              The full guide (PDF) ↗
            </button>
          ) : (
            <button className="link-btn mono small tour-quiet" onClick={close}>
              Skip
            </button>
          )}
          <span className="tour-foot-btns">
            {i > 0 && (
              <button className="btn tour-back" onClick={() => go(-1)}>
                Back
              </button>
            )}
            <button className="btn btn-primary tour-next" onClick={() => (last ? close() : go(1))}>
              {last ? 'Done' : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}
