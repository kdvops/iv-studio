import { useEffect, useState } from 'react'
import { reducedMotion } from '../a11y'

// Types each suggestion into the empty box, holds it, rubs it out and goes on. Less motion: each one appears whole.
// Stops for good once the person starts typing, and waits while the window is hidden. { text, at }: what the box shows,
// and which suggestion it is.
function useTyping(list, on) {
  const [s, setS] = useState({ i: 0, n: 0, back: false })
  const word = list?.[s.i % (list?.length || 1)]?.text || ''
  const still = reducedMotion()
  useEffect(() => {
    if (!on || !word) return
    const next = () => {
      if (document.hidden) return setS((x) => ({ ...x }))
      setS((x) => {
        if (still) return { i: x.n ? x.i + 1 : x.i, n: word.length, back: false }
        if (x.back) return x.n > 0 ? { ...x, n: Math.max(0, x.n - 3) } : { i: x.i + 1, n: 0, back: false }
        return x.n < word.length ? { ...x, n: x.n + 1 } : { ...x, back: true }
      })
    }
    const wait = still ? (s.n ? 7000 : 0) : s.back ? 18 : s.n === 0 ? 450 : s.n < word.length ? 34 + ((s.n * 37) % 40) : 3200
    const t = setTimeout(next, document.hidden ? 1000 : wait)
    return () => clearTimeout(t)
  }, [on, word, s, still])
  return { text: word.slice(0, s.n), at: list?.[s.i % (list?.length || 1)] || null }
}

// The quick-start bar on a page's tall banner (the audio pages, and the visual side's main pages): the page's main
// words and its main button, in the Workflows tools' glass panel (.stage-panel). It edits the same state as the page's form below, so
// nothing is typed twice. When the page can't run yet, a short note says why, with a button that shows the way.
//
// value / onChange: the words. onGo: the page's own action (the same one the form's button runs). disabled: exactly
// the form button's disabled. before: anything that sits before the words (Lines' voice picker). after: more buttons.
// note: { text, action?: { label, onClick } } when the page isn't ready.
//
// typing: [{ text }] the empty box types by itself, one after another (the Dashboard's ideas); onTry(one) takes the one
// showing.
//
// search: the words are a search. Then the button is always Search, and it (or Enter) takes the person down to the
// results (results: the selector where they start); once something is typed, a line under the bar says how many
// match (found, counted as noun) and goes there too. The page's own "+ New ..." is alt ({ label, onClick, disabled }),
// a separate smaller button under the bar so it isn't mistaken for part of the search.
export default function QuickBar({ value, onChange, placeholder, label, goLabel, busyLabel, busy, disabled, onGo, before, after, note, search = false, results = '.lede', found, noun = 'result', alt, typing, onTry }) {
  const go = () => !disabled && onGo?.()
  const words = String(value || '').trim()
  const toResults = () => showBelow(results)
  const typed = useTyping(typing, !!typing?.length && !value)
  const offer = !value && typing?.length ? typed.at : null
  const plural = (n) => `${n} ${noun}${n === 1 ? '' : 's'}`
  return (
    <>
      <div className={`stage-panel stage-quick ${search ? 'stage-search' : ''} ${offer ? 'stage-typing' : ''}`}>
        {before}
        {search && (
          <svg className="stage-search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L20 20" />
          </svg>
        )}
        <input
          type={search ? 'search' : 'text'}
          value={value}
          placeholder={offer ? `${typed.text}${reducedMotion() ? '' : '▏'}` : placeholder}
          aria-label={label}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') search ? words && toResults() : go()
          }}
        />
        {offer && onTry && (
          <button className="btn btn-primary stage-try" title={offer.text} aria-label={`Try it: ${offer.text}`} onClick={() => onTry(offer)}>
            Try it
          </button>
        )}
        {/* while the box offers an idea, Try it is the one button: Make it comes with the words */}
        {offer && onTry ? null : search ? (
          <button className="btn btn-primary" disabled={!words} onClick={toResults} title={words ? 'Show the results below' : 'Type what to look for first'}>
            Search
          </button>
        ) : (
          goLabel && (
            <button className="btn btn-primary" disabled={disabled} onClick={go}>
              {busy ? busyLabel || 'Working…' : goLabel}
            </button>
          )
        )}
        {!(offer && onTry) && after}
      </div>
      {search && words && (
        <p className="stage-note stage-found small" aria-live="polite">
          {found === 0 ? (
            <>No {noun}s match “{words}”.</>
          ) : (
            <button className="link-btn" onClick={toResults}>
              {found == null ? 'See the results' : `${plural(found)} match: see ${found === 1 ? 'it' : 'them'}`} ↓
            </button>
          )}
        </p>
      )}
      {search && alt && (
        <div className="stage-alt">
          <span className="small dim">or</span>
          <button className="btn btn-small" disabled={alt.disabled} onClick={alt.onClick}>
            {alt.label}
          </button>
        </div>
      )}
      {note && (
        <p className="stage-note stage-quick-note small">
          {note.text}
          {note.action && (
            <>
              {' '}
              <button className="link-btn" onClick={note.action.onClick}>
                {note.action.label}
              </button>
            </>
          )}
        </p>
      )}
    </>
  )
}

// Brings a part of the page below the banner into view (the setup card, the form, a search's results); straight
// there under Reduce motion.
export const showBelow = (selector) => {
  const still = document.documentElement.classList.contains('rm') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  document.querySelector(selector)?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
}
