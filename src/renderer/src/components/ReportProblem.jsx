import { useEffect, useRef, useState } from 'react'
import { openFeedback } from './Feedback'

// Report a problem (src/service/report.js): the exact text of the file, shown before anything is saved. Send it to us opens
// Send feedback (Feedback.jsx) with it, for a few words and the Send button. Nothing goes by itself: Save file writes it where the person picks (then shows it in the file manager), Copy puts it on the
// clipboard, and Open GitHub issues opens the new-issue page in the browser, where the person attaches the file.
//
// failure: { jobId, kind, error } from a failed-render box, or null (Settings) for the newest failed render.
export default function ReportProblem({ failure = null, onClose }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)
  const [noModels, setNoModels] = useState(false)
  const closeRef = useRef(null)
  const ask = failure ? { jobId: failure.jobId || null, kind: failure.kind || null, error: failure.error || '' } : null

  useEffect(() => {
    let live = true
    setBusy(true)
    setError(null)
    setNote(null)
    window.ivstudio.report
      .make({ failure: ask, leaveOutModels: noModels })
      .then((r) => live && setText(r.text))
      .catch((err) => live && setError(err.message))
      .finally(() => live && setBusy(false))
    return () => {
      live = false
    }
    // the box's failure doesn't change while the dialog is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noModels])

  useEffect(() => {
    closeRef.current?.focus()
    const key = (e) => e.key === 'Escape' && (e.preventDefault(), onClose())
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])

  const run = async (fn, said) => {
    setNote(null)
    try {
      const r = await fn()
      if (r !== null) setNote(typeof said === 'function' ? said(r) : said)
    } catch (err) {
      setNote(err.message)
    }
  }
  const ready = !busy && !error && !!text

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal report-problem" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <div className="modal-head">
          <h2 id="report-title">Report a problem</h2>
          <span className="spacer" />
          <button ref={closeRef} className="lora-chip-x" aria-label="Close the report" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="small report-lead">
          This is everything the file holds. Read it first: nothing goes anywhere unless you send it. Prompts, names, addresses, keys and your user folder are left out. Send it to us with a few words, or save it and attach it to a new issue on GitHub.
        </p>
        <label className="report-switch small">
          <input type="checkbox" checked={noModels} onChange={(e) => setNoModels(e.target.checked)} disabled={busy} />
          Leave out model names (for private models or LoRAs)
        </label>
        <div className="report-body">
          {busy ? <p className="small dim">Putting it together…</p> : error ? <p className="notice">{error}</p> : <pre className="report-text mono small">{text}</pre>}
        </div>
        <div className="modal-foot report-foot">
          <button
            className="btn btn-small btn-primary"
            disabled={!ready}
            onClick={() => {
              openFeedback({ kind: 'bug', failure, leaveOutModels: noModels })
              onClose()
            }}
          >
            Send it to us
          </button>
          <button className="btn btn-small" disabled={!ready} onClick={() => run(() => window.ivstudio.report.save(), (name) => `Saved as ${name}. It’s shown in its folder.`)}>
            Save file
          </button>
          <button className="btn btn-small" disabled={!ready} onClick={() => run(() => window.ivstudio.report.copy(), 'Copied. Paste it into the issue, or save the file and attach it.')}>
            Copy
          </button>
          <button className="btn btn-small" onClick={() => run(() => window.ivstudio.report.openIssues(), 'GitHub’s new-issue page is open in your browser. Attach the file there.')}>
            Open GitHub issues ↗
          </button>
          <span className="spacer" />
          {note && (
            <span className="small report-note" role="status">
              {note}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
