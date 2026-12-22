import { useEffect, useState } from 'react'

// The page kit (all-pages redesign, docs/iv-studio-all-pages-redesign in the IVAI workspace): the pieces every page is
// built from, lifted from the Workflows redesign so each page reads the same way: "I'm starting with" chips, the
// runs-on dots, five status words, groups with one line, cards that say what goes in and what comes out, and a
// card for something waiting on you. The look is the .wf-* rules Workflows brought, plus .pk-* for the new pieces.

// What a thing runs on: one table for every page's dots and words
export const RUNS = {
  free: 'Free on your PC',
  agent: 'Your agent plans it',
  paid: 'Paid, price shown first',
  mixed: 'Free, or paid online'
}

// The five status words, the same on every page
export const STATUS = {
  pick: 'Pick a take',
  run: 'Rendering',
  tonight: 'Finals tonight',
  done: 'Finished',
  next: 'Next step'
}

// chips: [[id, label, count, status]]; a chip with no count shows none, one with a status (a STATUS id) its colour
// dot. label: the row's own words ("I'm starting with", "Show").
export function StartChips({ label = "I'm starting with", chips, value, onChange, className = '' }) {
  return (
    <div className={`wf-start ${className}`} role="radiogroup" aria-label={label}>
      <span className="wf-start-label mono">{label}</span>
      {chips.map(([id, text, n, status]) => (
        <button key={id} role="radio" aria-checked={value === id} className={`wf-chip ${value === id ? 'on' : ''}`} onClick={() => onChange(id)}>
          {status && <i className={`pk-chip-dot pk-dot-${status}`} aria-hidden="true" />}
          {text} {n != null && <span className="wf-chip-n mono">{n}</span>}
        </button>
      ))}
    </div>
  )
}

// Buttons that each start something ("New shot from: Words, A picture ..."): the chips' look, but each one goes.
// items: [[id, label, onClick]]
export function StartButtons({ label, items, note, className = '' }) {
  return (
    <div className={`pk-starts ${className}`}>
      <div className="wf-start" role="group" aria-label={label}>
        <span className="wf-start-label mono">{label}</span>
        {items.map(([id, text, onClick]) => (
          <button key={id} className="wf-chip pk-start-btn" onClick={onClick}>
            {text}
          </button>
        ))}
      </div>
      {note && <p className="small dim pk-starts-note">{note}</p>}
    </div>
  )
}

// Every filter in one button (Shots, Library, LoRAs): closed it says what's on ("Filters · Tess, 16:9"), open it
// shows the rows (children, ShelfKit's Chips) under the bar. Clear turns them all off.
export function FiltersButton({ id, active = [], onClear, shown, total, children }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={`btn pk-filters-btn ${active.length ? 'on' : ''}`} aria-expanded={open} aria-controls={`pk-filters-${id}`} onClick={() => setOpen(!open)}>
        Filters{active.length > 0 && <span className="pk-filters-on"> · {active.join(', ')}</span>}
        <span className="pk-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {active.length > 0 && (
        <button className="btn pk-filters-clear" onClick={onClear} aria-label={`Clear the filters, showing ${shown} of ${total}`}>
          Clear · {shown} of {total}
        </button>
      )}
      {open && (
        <div id={`pk-filters-${id}`} className="pk-filters-body" role="group" aria-label="Filters">
          {children}
        </div>
      )}
    </>
  )
}

// The side panel for the thing you picked (Library, a project's Files): its picture, what went in and came out, what
// made it, then what you can do with it next. actions: [{ label, hint, onClick, disabled }]. foot: small buttons.
export function UseItPanel({ media, name, input, output, runs, runsLabel, meta, actions = [], foot, empty, children }) {
  if (!name)
    return (
      <aside className="pk-useit pk-useit-empty" aria-label="Use it">
        <p className="small dim">{empty || 'Click something to see what you can do with it.'}</p>
      </aside>
    )
  return (
    <aside className="pk-useit" aria-label={`Use it: ${name}`}>
      {media && <div className="pk-useit-media">{media}</div>}
      <h3 className="pk-useit-name">{name}</h3>
      {(input || output) && <InOut input={input} output={output} />}
      {(runs || meta) && (
        <p className="small pk-useit-meta">
          {runs && <i className={`wf-dot wf-dot-${runs}`} aria-hidden="true" />} {[runsLabel, meta].filter(Boolean).join(' · ')}
        </p>
      )}
      {actions.length > 0 && (
        <>
          <p className="mono small pk-useit-label">Use it</p>
          <div className="pk-useit-actions">
            {actions.map((a) => (
              <button key={a.label} className="pk-useit-act" disabled={a.disabled} onClick={a.onClick}>
                <span>{a.label}</span>
                {a.hint && <span className="mono small dim">{a.hint}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {children}
      {foot && <div className="pk-useit-foot">{foot}</div>}
    </aside>
  )
}

// runs: a RUNS id. Its words, unless the thing has its own (label).
export function RunsDot({ runs, label, className = 'wf-runs small' }) {
  return (
    <span className={className}>
      <i className={`wf-dot wf-dot-${runs}`} aria-hidden="true" /> {label || RUNS[runs]}
    </span>
  )
}

// The dots and their words, above a page's cards. runs: the RUNS table, or only the ids a page uses.
export function RunsLegend({ runs = RUNS }) {
  return (
    <div className="wf-legend small">
      {Object.entries(runs).map(([id, label]) => (
        <span key={id}>
          <i className={`wf-dot wf-dot-${id}`} aria-hidden="true" /> {label}
        </span>
      ))}
    </div>
  )
}

// How far a render is, in words (the render hub's state): the Dashboard's Waiting for you and Shots' Rendering
export const renderWords = (st = {}) => (st.stage === 'finishing' ? `Finishing${st.pct ? ` · ${st.pct}%` : ''}` : st.stage === 'running' ? `${st.count > 1 ? `${st.done} of ${st.count} · ` : ''}${st.pct ? `${st.pct}% done` : 'Rendering'}` : `Waiting its turn${st.position ? ` · ${st.position} in line` : ''}`)

// One of the five status words, as a pill. children: other words for the same status ("3 takes to pick").
export function StatusPill({ status, children }) {
  return <span className={`pk-status pk-status-${status} mono`}>{children || STATUS[status]}</span>
}

// A group of cards: heading, one line, a count and "See all". id: for the heading's label.
export function Group({ id, title, sub, count, more, className = '', children }) {
  return (
    <section className={`wf-group ${className}`} aria-labelledby={`pk-group-${id}`}>
      <div className="wf-group-head">
        <h2 id={`pk-group-${id}`}>{title}</h2>
        {sub && <p className="small dim">{sub}</p>}
        {count != null && <span className="pk-count mono">{count}</span>}
        {more && (
          <button className="btn btn-small pk-see-all" onClick={more[1]}>
            {more[0]}
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

// One choice among several (Create's models): its name, a tag, what it makes and what it costs. on: picked. why: the
// reason it can't be picked now (it greys out and says so). unset: not set up yet, still clickable (a picture model
// opens what it needs), shown dimmer.
export function ChoiceCard({ name, tag, line, need, runs, runsLabel, on = false, why, unset = false, onClick, ...rest }) {
  return (
    <button className={`pk-choice ${on ? 'on' : ''} ${unset ? 'unset' : ''}`} aria-pressed={on} disabled={!!why} onClick={onClick} {...rest}>
      <span className="pk-choice-head">
        <span className="pk-choice-name">{name}</span>
        {tag && <span className="pk-choice-tag mono">{tag}</span>}
      </span>
      <span className="pk-choice-line small">{line}</span>
      <span className="pk-choice-runs small">{why ? <span className="dim">{why}</span> : <RunsDot runs={runs} label={runsLabel} className="wf-runs" />}</span>
      {need && <span className="pk-choice-need small dim">{need}</span>}
    </button>
  )
}

// A card that answers what goes in, what comes out and what it runs on. The whole card opens it (onOpen, a button
// stretched over the card), and More (its long words and Needs) and an extra button (extra: [label, onClick, aria])
// sit on top of that. art: a picture URL. fresh: a NEW tag. status: [STATUS id, words] in the picture's corner (Audio's
// Ready / To set up).
export function FlowCard({ id, art, fresh, status, name, tag, input, output, runs, runsLabel, about, needs, onOpen, extra }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="workflow-card wf-card">
      <span className="wf-art" aria-hidden="true" style={art ? { backgroundImage: `url("${art}")` } : undefined}>
        {fresh && <span className="wf-new mono">NEW</span>}
        {status && <StatusPill status={status[0]}>{status[1]}</StatusPill>}
      </span>
      <button className="workflow-open wf-body" onClick={onOpen}>
        <span className="wf-name">{name}</span>
        <span className="wf-tag small dim">{tag}</span>
        <InOut input={input} output={output} />
      </button>
      <div className="wf-foot">
        <RunsDot runs={runs} label={runsLabel} />
        <span className="wf-actions">
          {(about || needs?.length > 0) && (
            <button className="btn btn-small wf-needs-btn" aria-expanded={open} aria-controls={`wf-needs-${id}`} onClick={() => setOpen(!open)}>
              {open ? 'Less' : 'More'}
            </button>
          )}
          {extra}
        </span>
      </div>
      {open && (
        <div id={`wf-needs-${id}`} className="wf-more small">
          {about && <p className="dim">{about}</p>}
          {needs?.length > 0 && (
            <p className="workflow-needs">
              <span className="mono pink">Needs</span> {needs.join(' · ')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// One numbered step of a setup (Cloud, the Workflows tool pages): its number, a heading, one line, and Done when it is.
export function StepBox({ n, title, sub, done = false, className = '', children }) {
  return (
    <section className={`pk-step ${done ? 'done' : ''} ${className}`}>
      <div className="pk-step-head">
        <span className="pk-step-n mono">{n}</span>
        <h3>{title}</h3>
        {sub && <p className="small dim">{sub}</p>}
        {done && <span className="pk-step-done mono">✓ Done</span>}
      </div>
      {children}
    </section>
  )
}

// The In → Out strip
export function InOut({ input, output }) {
  return (
    <span className="wf-flow">
      <span className="wf-io">
        <small className="mono">In</small>
        <b>{input}</b>
      </span>
      <span className="wf-arrow" aria-hidden="true">
        →
      </span>
      <span className="wf-io">
        <small className="mono">Out</small>
        <b>{output}</b>
      </span>
    </span>
  )
}

// Something waiting on you: a picture or video, its status, name, one line and one button. The picture opens it too.
export function WaitingCard({ status, statusWords, video, still, picture, name, sub, action, onOpen }) {
  const [plain, setPlain] = useState(false) // no still to be had (a cloud's render): the video itself
  return (
    <button className="pk-wait" onClick={onOpen} title={action}>
      <span className="pk-wait-media">
        {still && !plain ? <img src={still} alt="" onError={() => setPlain(true)} /> : video ? <video src={`${video}#t=0.3`} muted playsInline preload="metadata" /> : picture ? <img src={picture} alt="" /> : null}
        {status !== 'pick' && <StatusPill status={status}>{statusWords}</StatusPill>}
      </span>
      <span className="pk-wait-name">{name}</span>
      <span className="small pk-wait-sub">
        <b>{action}</b>
        {sub && <span className="dim"> · {sub}</span>}
      </span>
    </button>
  )
}

// A long list a page at a time (Lines, Music, Shots' takes to pick, Your pictures): the first `step`, then Show more.
// key: what the list is filtered by; changing it goes back to the first page. -> [the part to show, the button or null]
export function usePages(list, step = 20, key = '', noun = '') {
  const [n, setN] = useState(step)
  useEffect(() => setN(step), [key, step])
  const left = list.length - n
  const more =
    left > 0 ? (
      <div className="pk-more">
        <button className="btn" onClick={() => setN(n + step)}>
          Show {Math.min(step, left)} more{noun ? ` ${noun}` : ''}
        </button>
        <span className="small dim">
          {n} of {list.length}
        </span>
        {left > step && (
          <button className="link-btn small" onClick={() => setN(list.length)}>
            Show all
          </button>
        )}
      </div>
    ) : null
  return [list.slice(0, n), more]
}
