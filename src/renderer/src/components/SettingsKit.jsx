import { createContext, useContext, useState } from 'react'

// The pieces Settings is built from: a numbered card per topic, a labelled row inside it, a switch, a small
// status pill and a copyable code block. Kept apart so Update.jsx can use them too without a circular import.

// The Settings page shows its topics as rows (Matthew 2026-12-20, "Use the grouped rows for Settings"): a row is the
// topic, its current value and Change, and opens in place. The page gives SetRows { isOpen(id), toggle(id), hidden(id) };
// anywhere else (Space) a SetCard stays a numbered card. The body stays in the page while closed (hidden), so a key
// half typed, a pop-up's state and the tours' targets survive closing a row.
export const SetRows = createContext(null)

export function SetCard({ id, n, title, sub, aside, value, children, foot }) {
  const rows = useContext(SetRows)
  if (rows) {
    const open = rows.isOpen(id)
    return (
      <section id={`set-${id}`} className={`set-card set-row ${open ? 'open' : ''}`} data-set={id} hidden={rows.hidden(id)}>
        <header className="set-row-head">
          <h3 className="set-row-title">{title}</h3>
          <div className="set-row-value small">
            {aside && <span className="set-row-aside">{aside}</span>}
            {value ? <span className="set-row-now">{value}</span> : sub && !open ? <span className="set-row-sub dim">{sub}</span> : null}
          </div>
          <button className="btn btn-small set-row-btn" aria-expanded={open} aria-controls={`set-body-${id}`} onClick={() => rows.toggle(id)}>
            {open ? 'Close' : 'Change'}
          </button>
        </header>
        <div id={`set-body-${id}`} className="set-row-body" hidden={!open}>
          {sub && (value || open) && <p className="dim small set-row-about">{sub}</p>}
          <div className="set-card-body">{children}</div>
          {foot && <p className="set-card-foot small dim">{foot}</p>}
        </div>
      </section>
    )
  }
  return (
    <section id={`set-${id}`} className="set-card" data-set={id}>
      <header className="set-card-head">
        <span className="set-card-n">{String(n).padStart(2, '0')}</span>
        <div className="set-card-title">
          <h2>{title}</h2>
          {sub && <p className="dim small">{sub}</p>}
        </div>
        {aside && <div className="set-card-aside">{aside}</div>}
      </header>
      <div className="set-card-body">{children}</div>
      {foot && <p className="set-card-foot small dim">{foot}</p>}
    </section>
  )
}

// One setting: its name on the left, the control and a line of help on the right.
export function SetField({ label, tag, hint, children, warn }) {
  return (
    <div className="set-field">
      <div className="set-field-label">
        <span>{label}</span>
        {tag && <span className="set-field-tag mono">{tag}</span>}
      </div>
      <div className="set-field-ctl">
        {children}
        {warn && <p className="set-hint pink">{warn}</p>}
        {hint && <p className="set-hint">{hint}</p>}
      </div>
    </div>
  )
}

export function SetSwitch({ checked, onChange, children, disabled = false }) {
  return (
    <label className={`switch-toggle set-switch ${disabled ? 'disabled' : ''}`}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track">
        <span className="switch-knob" />
      </span>
      <span>{children}</span>
    </label>
  )
}

// ok (green), warn (pink) or plain
export function Pill({ tone = '', children, title }) {
  return (
    <span className={`set-pill ${tone}`} title={title}>
      {tone && <i aria-hidden="true" />}
      {children}
    </span>
  )
}

// A path, kept on one line; the whole path shows on hover.
export function SetPath({ path, empty = 'Not set' }) {
  return (
    <span className={`set-path mono ${path ? '' : 'dim'}`} title={path || ''}>
      {path || empty}
    </span>
  )
}

// A block of code with its Copy button in the corner.
export function SetCode({ text, label = 'Copy', tall }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className={`set-code ${tall ? 'tall' : ''}`}>
      <pre>{text}</pre>
      <button
        className="btn btn-small set-code-copy"
        onClick={() => {
          navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? 'Copied ✓' : label}
      </button>
    </div>
  )
}
