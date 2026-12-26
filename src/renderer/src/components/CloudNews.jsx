import { useEffect, useRef, useState } from 'react'
import van from '../assets/cloud/van.webp'
import { cloudNewsToShow } from '../../../service/cloudnews.js'

// IV Cloud's one-time pop-up (src/service/cloudnews.js says when). Matthew's rule for the words (2026-12-22): it only
// makes things easier for new members, it's optional, and everyone can keep their own keys and subscriptions. Nothing is
// sent unless an email address is typed and the button pressed; closing it any way at all means it never comes back.
const WAIT_MS = 2500

export default function CloudNews({ go, quiet }) {
  const [kind, setKind] = useState(null)
  const [due, setDue] = useState(null)
  // decided once, from how the app was when it opened (so never right after the welcome wizard)
  useEffect(() => {
    let live = true
    Promise.all([window.ivstudio.settings.get(), window.ivstudio.usage.status(), window.ivstudio.cloud.status(), window.ivstudio.app.info()]).then(
      ([s, u, c, info]) => live && setDue(cloudNewsToShow({ on: c.ivcloudOn, seen: s.cloudNews, onboarded: s.onboarded, incognito: info.incognito, betaOpen: u.betaOpen, betaJoined: u.betaJoined, signedIn: s.hasIvCloudToken })),
      () => {}
    )
    return () => (live = false)
  }, [])
  // it waits for a quiet moment: the Dashboard, with no other window open
  useEffect(() => {
    if (!due || quiet) return
    const t = setInterval(() => {
      if (document.querySelector('.modal-backdrop, .tour, .wiz') || !document.hasFocus()) return
      clearInterval(t)
      window.ivstudio.settings.set({ cloudNews: due }).catch(() => {})
      setKind(due)
      setDue(null)
    }, WAIT_MS)
    return () => clearInterval(t)
  }, [due, quiet])
  return kind ? <CloudNewsWindow kind={kind} go={go} onClose={() => setKind(null)} /> : null
}

function CloudNewsWindow({ kind, go, onClose }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const [joined, setJoined] = useState(false)
  const first = useRef(null)
  const soon = kind === 'soon'
  useEffect(() => first.current?.focus(), [joined])
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && !busy && (e.preventDefault(), e.stopPropagation(), onClose())
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [busy, onClose])
  const join = async (e) => {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await window.ivstudio.usage.joinBeta(email)
      setJoined(true)
    } catch (err) {
      setProblem(err.message)
    }
    setBusy(false)
  }
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal cloudnews" role="dialog" aria-modal="true" aria-labelledby="cloudnews-title">
        <div className="cn-pic">
          <img src={van} alt="" draggable={false} />
          <h2 id="cloudnews-title">{soon ? 'IV Cloud is coming' : 'IV Cloud is open'}</h2>
          <button type="button" className="fb-close" aria-label="Close" disabled={busy} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="cn-body">
          <p className="cn-lead">Making videos without the setup. Sign in, pick a plan, and your shots render on our graphics cards.</p>
          <p className="cn-fair">
            It’s here to make starting easier for new members, and it’s always optional. You can still use your own graphics card, your own API keys and the subscriptions you already have. IV Studio stays free and open source.
          </p>
          {joined ? (
            <div className="cn-row">
              <p role="status">You’re on the list. We’ll email you when it opens.</p>
              <button ref={first} type="button" className="btn btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          ) : soon ? (
            <form className="cn-form" onSubmit={join} noValidate>
              <label htmlFor="cloudnews-email">Your email, used to tell you when it opens and nothing else</label>
              <div className="cn-row">
                <input ref={first} id="cloudnews-email" className="input" type="email" placeholder="you@example.com" autoComplete="email" value={email} onChange={(e) => (setEmail(e.target.value), setProblem(null))} aria-invalid={!!problem} aria-describedby={problem ? 'cloudnews-problem' : undefined} />
                <button className="btn btn-primary" disabled={busy || !email.trim()}>
                  {busy ? 'Adding you…' : 'Tell me when it opens'}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={onClose}>
                  No thanks
                </button>
              </div>
              {problem && (
                <p id="cloudnews-problem" className="fb-problem" role="alert">
                  {problem}
                </p>
              )}
            </form>
          ) : (
            <div className="cn-row">
              <button ref={first} type="button" className="btn btn-primary" onClick={() => (onClose(), go('cloud'))}>
                See the plans
              </button>
              <button type="button" className="btn" onClick={onClose}>
                No thanks
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
