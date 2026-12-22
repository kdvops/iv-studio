import { useEffect, useRef, useState } from 'react'
import { clickSelect, pruneTo, selectAll, selectWords, typingIn } from '../multiselect'
import { doneMessage, typedOk } from '../../../service/bulkrules'
import { fileUrl } from './edit/model'
import { media } from '../media'
import './MultiSelect.css'

// Select, then Delete, on the Library, Shots, Create → Image's pictures and a shot's runs (Matthew 2026-12-13: "select
// all or select multiple and delete, with a warning before you do it").
//   const ms = useMultiSelect(order)     order: every key that matches the page's filter and search, in its order
//   <SelectButton ms={ms} />             in the page's toolbar: Select / Done
//   <button {...selectProps(ms, key, name)} onClick={ms.on ? undefined : open}>  a tile: in Select mode it's a checkbox
//   <SelectBar ms={ms} ... />            N selected · Select all · Clear · Delete N · Done (pinned to the bottom)
//   deleteMany(keys, { notify, after })  asks first (BulkConfirmHost), then one batch in the main process (bulkdelete.js)
// Esc leaves Select mode; Ctrl+A selects all that match unless a text box has the focus.

export function useMultiSelect(order) {
  const [on, setOn] = useState(false)
  const [state, setState] = useState({ sel: new Set(), anchor: null })
  const orderKey = order.join('\n')
  // only what still matches stays picked when the filter, the search or the list changes
  useEffect(() => setState((s) => (pruneTo(s.sel, order) === s.sel ? s : { ...s, sel: pruneTo(s.sel, order) })), [orderKey])
  const stop = () => (setOn(false), setState({ sel: new Set(), anchor: null }))
  const all = () => setState((s) => ({ sel: selectAll(order), anchor: s.anchor }))
  useEffect(() => {
    if (!on) return
    const key = (e) => {
      if (document.querySelector('.modal-backdrop, .viewer-backdrop')) return // a dialog has the keys
      if (e.key === 'Escape') (e.preventDefault(), stop())
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typingIn(document.activeElement)) (e.preventDefault(), all())
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [on, orderKey])
  return {
    on,
    start: () => setOn(true),
    stop,
    all,
    clear: () => setState({ sel: new Set(), anchor: null }),
    click: (key, e) => setState((s) => clickSelect(s, key, order, { shift: !!e?.shiftKey })),
    has: (key) => state.sel.has(key),
    size: state.sel.size,
    // what's picked, in the page's order
    keys: () => order.filter((k) => state.sel.has(k))
  }
}

// A tile or row in Select mode: a checkbox with a 44 px target (the whole tile), its tick drawn in the corner
export function selectProps(ms, key, name) {
  if (!ms.on) return {}
  return {
    role: 'checkbox',
    'aria-checked': ms.has(key),
    'aria-label': `Select ${name}`,
    'data-ms-key': key,
    onClick: (e) => (e.preventDefault(), e.stopPropagation(), ms.click(key, e))
  }
}

export function Tick({ ms, on }) {
  if (!ms.on) return null
  return (
    <span className={`ms-tick ${on ? 'on' : ''}`} aria-hidden="true">
      <span className="ms-tick-box">{on ? '✓' : ''}</span>
    </span>
  )
}

export function SelectButton({ ms, disabled = false, label = 'Select' }) {
  return (
    <button className={`btn btn-small ms-toggle ${ms.on ? 'on' : ''}`} aria-pressed={ms.on} disabled={disabled && !ms.on} onClick={ms.on ? ms.stop : ms.start} title={ms.on ? 'Leave Select (Esc)' : 'Pick several to delete at once'}>
      {ms.on ? 'Done' : label}
    </button>
  )
}

// matching: every one the filter and search leave; shown: tiles on the screen so far (more load as you scroll)
export function SelectBar({ ms, matching, shown = matching, onDelete, busy = false }) {
  if (!ms.on) return null
  const w = selectWords(ms.size, { matching, shown })
  return (
    <div className="ms-bar" role="toolbar" aria-label="Selection">
      <span className="ms-count">
        <b aria-live="polite">{w.count}</b>
        {w.hint && <span className="dim small"> · {w.hint}</span>}
      </span>
      <button className="btn btn-small" onClick={ms.all} title={`${w.allTitle} (Ctrl+A)`} disabled={!matching || ms.size === matching}>
        {w.all}
      </button>
      <button className="btn btn-small" onClick={ms.clear} disabled={!ms.size}>
        Clear
      </button>
      <span className="spacer" />
      <button className="btn btn-small btn-danger ms-delete" disabled={!ms.size || busy} onClick={onDelete}>
        {busy ? 'Deleting…' : `Delete${ms.size ? ` ${ms.size}` : ''}`}
      </button>
      <button className="btn btn-small" onClick={ms.stop} title="Leave Select (Esc)">
        Done
      </button>
    </div>
  )
}

// Ask first (what goes, what stays, what's left out), then one batch in the main process; the toast says how it went.
// Resolves with the result, or null when cancelled or nothing happened.
// onStart: once the person says Delete (the page's button reads Deleting... from then, not while the warning is open)
export async function deleteMany(keys, { notify, after, onStart } = {}) {
  let plan
  try {
    plan = await window.ivstudio.bulk.plan(keys)
  } catch (err) {
    notify?.(err.message)
    return null
  }
  const answer = await askBulk(plan)
  if (answer === false || !plan.go.length) return null
  onStart?.()
  try {
    const r = await window.ivstudio.bulk.delete({ keys: plan.go.map((g) => g.key), confirm: answer })
    notify?.(doneMessage({ ...r, skipped: [...plan.skip, ...r.skipped.filter((s) => !plan.skip.some((x) => x.key === s.key))] }), r.failed.length ? 'error' : 'ok')
    await after?.(r)
    return r
  } catch (err) {
    notify?.(err.message)
    await after?.(null)
    return null
  }
}

// ---------- the warning ----------
let openBulk = null
export function askBulk(plan) {
  return new Promise((resolve) => (openBulk ? openBulk({ plan, resolve }) : resolve(window.confirm(plan.title) ? 'DELETE' : false)))
}

function Thumb({ t }) {
  if (t?.type === 'image' && t.path) return <img src={fileUrl(t.path)} alt="" loading="lazy" />
  if (t?.type === 'video' && (t.path || t.url)) return <video src={`${t.path ? fileUrl(t.path) : media(t.url)}#t=0.3`} muted preload="metadata" />
  return <span className="ms-thumb-sound mono">♪</span>
}

const STRIP = 6
export function BulkConfirmHost() {
  const [req, setReq] = useState(null)
  const [text, setText] = useState('')
  const cancelRef = useRef(null)
  const inputRef = useRef(null)
  useEffect(() => {
    openBulk = setReq
    return () => (openBulk = null)
  }, [])
  const plan = req?.plan
  const ready = plan && plan.go.length > 0 && (!plan.typed || typedOk(text, plan.word))
  function answer(yes) {
    if (!req) return
    req.resolve(yes && ready ? (plan.typed ? text.trim() : 'yes') : false)
    setReq(null)
    setText('')
  }
  useEffect(() => {
    if (!req) return
    setTimeout(() => (req.plan.typed && req.plan.go.length ? inputRef : cancelRef).current?.focus(), 0)
    const onKey = (e) => {
      if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), answer(false))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [req])
  if (!plan) return null
  const n = plan.go.length
  const more = n - STRIP
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="modal confirm danger bulk-confirm" role="alertdialog" aria-modal="true" aria-labelledby="bulk-title" aria-describedby="bulk-what">
        <p className="mono label">{n ? 'Are you sure?' : 'Nothing to delete'}</p>
        <h2 id="bulk-title">{plan.title}</h2>
        {n > 0 && (
          <div className="bulk-strip" aria-label={`${n} picked`}>
            {plan.go.slice(0, STRIP).map((g) => (
              <span key={g.key} className="bulk-thumb" title={g.name}>
                <Thumb t={g.thumb} />
              </span>
            ))}
            {more > 0 && <span className="bulk-more mono">and {more} more</span>}
          </div>
        )}
        <div id="bulk-what" className="bulk-what">
          {plan.removes.length > 0 && (
            <div>
              <p className="mono small dim">What goes</p>
              <ul>
                {plan.removes.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          {plan.stays.length > 0 && (
            <div>
              <p className="mono small dim">What stays</p>
              <ul>
                {plan.stays.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}
          {plan.skip.length > 0 && (
            <div className="bulk-skip">
              <p className="mono small dim">Left out ({plan.skip.length})</p>
              <ul>
                {plan.skip.slice(0, 5).map((s) => (
                  <li key={s.key}>
                    “{s.name}”: {s.why}
                  </li>
                ))}
                {plan.skip.length > 5 && <li>and {plan.skip.length - 5} more</li>}
              </ul>
            </div>
          )}
        </div>
        {n > 0 && plan.typed && (
          <label className="bulk-typed">
            <span className="small">
              {plan.inUse ? `${plan.inUse === 1 ? 'One of these is' : `${plan.inUse} of these are`} in use. ` : ''}Type <b>{plan.word}</b> (or DELETE) to delete {n === 1 ? 'it' : `all ${n}`}.
            </span>
            <input ref={inputRef} className="confirm-input" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ready && answer(true)} aria-label={`Type ${plan.word} to confirm`} autoComplete="off" spellCheck={false} />
          </label>
        )}
        <div className="modal-foot">
          <span className="spacer" />
          <button ref={cancelRef} className="btn btn-small" onClick={() => answer(false)}>
            {n ? 'Cancel' : 'Close'}
          </button>
          {n > 0 && (
            <button className="btn btn-small btn-danger" disabled={!ready} onClick={() => answer(true)}>
              Delete {n}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
