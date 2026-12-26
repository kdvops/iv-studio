import { useEffect, useRef, useState } from 'react'
import bugArt from '../assets/feedback/bug.webp'
import ideaArt from '../assets/feedback/idea.webp'
import loveArt from '../assets/feedback/love.webp'
import otherArt from '../assets/feedback/other.webp'
import sentArt from '../assets/feedback/sent.webp'

// Send feedback (src/service/feedback.js): a bug, an idea or a kind word, emailed to IV Studio's maker. Opened from the
// sidebar, Settings → About, or Report a problem, by the iv:feedback event. Nothing is sent before Send, and a problem
// report goes along only while it is ticked; "See what it holds" shows the exact text. What was typed stays until it is
// sent, also when the window is closed and opened again. The picture and its headline follow what it's about; once it's
// sent, the paper plane flies.
export const openFeedback = (detail = {}) => window.dispatchEvent(new CustomEvent('iv:feedback', { detail }))

const KINDS = [
  ['bug', 'Broken', 'What did you do, and what happened instead?', bugArt, ['What', 'broke?']],
  ['idea', 'Idea', 'What would you like IV Studio to do?', ideaArt, ['What', 'if?']],
  ['love', 'Love it', 'What’s working well for you?', loveArt, ['What’s', 'good?']],
  ['other', 'Other', 'What’s on your mind?', otherArt, ['We’re', 'listening.']]
]
const SCENES = [...KINDS.map(([id, , , art, words]) => [id, art, words]), ['sent', sentArt, ['It’s', 'away.']]]
const MAX = 4000

export function FeedbackHost() {
  const [open, setOpen] = useState(null)
  const [draft, setDraft] = useState({ message: '', email: '' })
  useEffect(() => {
    const show = (e) => setOpen(e.detail || {})
    window.addEventListener('iv:feedback', show)
    return () => window.removeEventListener('iv:feedback', show)
  }, [])
  if (!open) return null
  return <Feedback start={open} draft={draft} setDraft={setDraft} onClose={() => setOpen(null)} />
}

function Feedback({ start, draft, setDraft, onClose }) {
  const [kind, setKind] = useState(start.kind || 'idea')
  const [withReport, setWithReport] = useState(true)
  const [noModels, setNoModels] = useState(!!start.leaveOutModels)
  const [report, setReport] = useState({ text: '', error: null, busy: false })
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState(null)
  const [sent, setSent] = useState(false)
  const wordsRef = useRef(null)
  const doneRef = useRef(null)
  const bug = kind === 'bug'
  const [, , ask] = KINDS.find(([id]) => id === kind)

  useEffect(() => {
    if (sent) doneRef.current?.focus()
    else wordsRef.current?.focus()
  }, [sent])
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && !sending && (e.preventDefault(), e.stopPropagation(), onClose())
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [sending, onClose])
  // the report is made when a bug is being written, so what is shown is what would go
  useEffect(() => {
    if (!bug || !withReport) return
    let live = true
    const f = start.failure
    setReport({ text: '', error: null, busy: true })
    window.ivstudio.report
      .make({ failure: f ? { jobId: f.jobId || null, kind: f.kind || null, error: f.error || '' } : null, leaveOutModels: noModels })
      .then((r) => live && setReport({ text: r.text, error: null, busy: false }))
      .catch((err) => live && setReport({ text: '', error: err.message, busy: false }))
    return () => {
      live = false
    }
    // the failure it was opened from doesn't change while it is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bug, withReport, noModels])

  const write = (patch) => {
    setDraft({ ...draft, ...patch })
    setProblem(null)
  }
  async function send(e) {
    e.preventDefault()
    setSending(true)
    setProblem(null)
    try {
      const r = await window.ivstudio.feedback.send({ kind, message: draft.message, email: draft.email, withReport: bug && withReport && !!report.text })
      if (r.ok) {
        setDraft({ message: '', email: draft.email })
        setSent(true)
      } else setProblem(r)
    } catch (err) {
      setProblem({ error: err.message })
    } finally {
      setSending(false)
    }
  }

  const scene = sent ? 'sent' : kind
  return (
    <div className="modal-backdrop feedback-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !sending && onClose()}>
      <form className={`modal feedback ${sending ? 'is-sending' : ''} ${sent ? 'is-sent' : ''}`} role="dialog" aria-modal="true" aria-label="Send feedback" noValidate onSubmit={send}>
        <div className="fb-scene" aria-hidden="true">
          {SCENES.map(([id, art, [a, b]]) => (
            <div key={id} className={`fb-frame ${scene === id ? 'on' : ''}`}>
              <img src={art} alt="" draggable={false} />
              <p>
                {a} <em>{b}</em>
              </p>
            </div>
          ))}
        </div>
        <button type="button" className="fb-close" aria-label="Close feedback" disabled={sending} onClick={onClose}>
          ×
        </button>
        {sent ? (
          <div className="fb-side fb-thanks">
            <h2>Thank you</h2>
            <p role="status">It’s sent. Every message gets read{draft.email.trim() ? ', and any answer comes to the email you gave' : ''}.</p>
            <div className="fb-foot">
              <button type="button" ref={doneRef} className="btn btn-primary" onClick={onClose}>
                Done
              </button>
              <button type="button" className="btn" onClick={() => setSent(false)}>
                Send another
              </button>
            </div>
          </div>
        ) : (
          <div className="fb-side">
            <p className="fb-lead">Straight to the person who makes IV Studio.</p>
            <div className="fb-kinds" role="radiogroup" aria-label="What is it about?">
              {KINDS.map(([id, label, , art]) => (
                <button key={id} type="button" role="radio" aria-checked={kind === id} className={kind === id ? 'on' : ''} onClick={() => setKind(id)}>
                  <img src={art} alt="" draggable={false} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <label className="fb-field">
              <span>{ask}</span>
              <textarea ref={wordsRef} rows={5} maxLength={MAX} value={draft.message} onChange={(e) => write({ message: e.target.value })} aria-invalid={problem?.field === 'message'} />
              {draft.message.length > MAX - 400 && <span className="small dim">{(MAX - draft.message.length).toLocaleString()} characters left</span>}
            </label>
            <label className="fb-field">
              <span>
                Your email <i>only if you’d like an answer</i>
              </span>
              <input type="email" autoComplete="off" value={draft.email} onChange={(e) => write({ email: e.target.value })} aria-invalid={problem?.field === 'email'} />
            </label>
            {bug && (
              <div className="fb-report">
                <label className="report-switch small">
                  <input type="checkbox" checked={withReport} onChange={(e) => setWithReport(e.target.checked)} />
                  Send the problem report too: versions, graphics card and the last failed render. No prompts or names.
                </label>
                {withReport &&
                  (report.busy ? (
                    <p className="small dim">Putting the report together…</p>
                  ) : report.error ? (
                    <p className="small pink">The report couldn’t be made, so only your words will go.</p>
                  ) : (
                    <details>
                      <summary className="small">See what it holds</summary>
                      <label className="report-switch small">
                        <input type="checkbox" checked={noModels} onChange={(e) => setNoModels(e.target.checked)} />
                        Leave out model names
                      </label>
                      <pre className="report-text mono small">{report.text}</pre>
                    </details>
                  ))}
              </div>
            )}
            {problem && (
              <p className="small pink fb-problem" role="alert">
                {problem.error}
              </p>
            )}
            <div className="fb-foot">
              <button type="submit" className="btn btn-primary" disabled={sending || !draft.message.trim() || (bug && withReport && report.busy)}>
                {sending ? 'Sending…' : 'Send it'}
              </button>
              <span className="small dim">Your IV Studio version and system go with it.</span>
            </div>
          </div>
        )}
      </form>
    </div>
  )
}
