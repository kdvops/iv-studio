import { useEffect, useRef, useState } from 'react'
import eyeClosed from '../assets/eye-closed.webp'
import { waitWords } from '../../../service/incognitoguard'
import './IncognitoGuard.css'

// The Incognito lock screen: the whole window while Incognito is locked (main.jsx shows it for ?guard=lock, which the
// main process loads in place of the app; src/main/incognitoguard.js). It's a page of its own, so nothing made in
// Incognito is loaded behind it, and the main process answers it nothing but the guard's own calls.
// Back to the normal space needs no PIN: the normal space shows nothing private.
export default function IncognitoLock() {
  const [st, setSt] = useState(null)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [working, setWorking] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [fresh, setFresh] = useState('')
  const [again, setAgain] = useState('')
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const pinRef = useRef(null)
  const g = window.ivstudio.guard

  const refresh = () =>
    g.status().then(
      (s) => (setSt(s), setWaitUntil(s.wait ? Date.now() + s.wait : 0)),
      () => {}
    )
  useEffect(() => {
    refresh()
    return g.onChange(refresh)
  }, [])
  useEffect(() => {
    if (!waitUntil) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [waitUntil])
  useEffect(() => {
    if (st && !forgot) setTimeout(() => pinRef.current?.focus(), 0)
  }, [st?.locked, forgot])
  // opened somehow without a lock (unlocked in the meantime): the app's own page
  useEffect(() => {
    if (st && !st.locked && st.incognito !== undefined) window.location.replace(window.location.href.split('?')[0])
  }, [st])

  const wait = Math.max(0, waitUntil - now)
  const helloName = st?.hello?.name || 'Windows Hello'
  const digits = (v) => v.replace(/\D/g, '').slice(0, 12)

  async function run(fn) {
    setWorking(true)
    setErr('')
    try {
      await fn()
    } catch (x) {
      setErr(x.message)
      refresh()
      setWorking(false)
    }
  }
  const unlock = (e) => {
    e?.preventDefault()
    if (!pin || working || wait) return
    run(async () => {
      try {
        await g.unlock(pin)
      } finally {
        setPin('')
        setTimeout(() => pinRef.current?.focus(), 0)
      }
    })
  }
  const hello = () => run(() => g.hello())
  const back = () => run(() => g.leave())
  const reset = (e) => {
    e?.preventDefault()
    if (fresh !== again) return setErr('The two PINs aren’t the same.')
    run(() => g.resetPin(fresh))
  }

  return (
    <div className="guard-lock">
      <div className="guard-drag" aria-hidden="true" />
      <main className="guard-card" role="dialog" aria-modal="true" aria-labelledby="guard-title" aria-describedby="guard-lead">
        <div className="guard-art" aria-hidden="true">
          <img className="guard-eye" src={eyeClosed} alt="" />
          <span className="guard-lid" />
        </div>
        <div className="guard-body">
          <p className="mono guard-kicker">Incognito</p>
          {!forgot ? (
            <>
              <h1 id="guard-title">Locked</h1>
              <p id="guard-lead" className="guard-lead">
                Type your PIN to open Incognito. Nothing made there shows until you do.
              </p>
              <form className="guard-pin" onSubmit={unlock}>
                <label className="guard-pin-field">
                  <span className="guard-sr">PIN</span>
                  <input ref={pinRef} type="password" inputMode="numeric" autoComplete="off" placeholder="PIN" aria-label="PIN" value={pin} disabled={!st || working || !!wait} onChange={(e) => setPin(digits(e.target.value))} />
                </label>
                <button type="submit" className="btn btn-primary guard-go" disabled={!pin || working || !!wait}>
                  {working ? 'Checking…' : 'Unlock'}
                </button>
              </form>
              {st?.hello?.on && (
                <button className="btn guard-hello" disabled={working} onClick={hello}>
                  Use {helloName}
                </button>
              )}
            </>
          ) : (
            <>
              <h1 id="guard-title">Forgot your PIN?</h1>
              {st?.hello?.available ? (
                <>
                  <p id="guard-lead" className="guard-lead">
                    Type a new PIN, then confirm it’s you with {helloName}. Everything in Incognito stays as it is.
                  </p>
                  <form className="guard-reset" onSubmit={reset}>
                    <input type="password" inputMode="numeric" autoComplete="off" placeholder="New PIN" aria-label="New PIN" value={fresh} disabled={working} onChange={(e) => setFresh(digits(e.target.value))} />
                    <input type="password" inputMode="numeric" autoComplete="off" placeholder="New PIN again" aria-label="New PIN again" value={again} disabled={working} onChange={(e) => setAgain(digits(e.target.value))} />
                    <button type="submit" className="btn btn-primary guard-go" disabled={working || fresh.length < 4 || !again}>
                      {working ? `Waiting for ${helloName}…` : `Confirm with ${helloName}`}
                    </button>
                  </form>
                </>
              ) : (
                <p id="guard-lead" className="guard-lead">
                  Without the PIN, Incognito can’t be opened. To start again, go back to the normal space and use Shred Incognito in Settings. It deletes everything made in Incognito, and the lock with it.
                </p>
              )}
            </>
          )}

          <p className={`guard-msg ${err || wait ? 'on' : ''}`} role="alert">
            {wait ? `Too many wrong PINs. Try again in ${waitWords(wait)}.` : err}
          </p>

          <div className="guard-foot">
            <button className="btn btn-small" disabled={working} onClick={back}>
              Back to the normal space
            </button>
            <span className="spacer" />
            <button className="link-btn" disabled={working} onClick={() => (setForgot(!forgot), setErr(''), setFresh(''), setAgain(''))}>
              {forgot ? 'Back to the PIN' : 'Forgot your PIN?'}
            </button>
          </div>
        </div>
      </main>
      <IncognitoIdleNotice />
    </div>
  )
}

// The 30 second "Leaving Incognito" notice before leave-when-idle acts, with Stay. Shown in the app (App.jsx, in
// Incognito) and on the lock page; the main process says when (guard:notice).
export function IncognitoIdleNotice() {
  const [n, setN] = useState(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => window.ivstudio.guard.onNotice((p) => setN(p?.show ? { until: Date.now() + (p.seconds || 30) * 1000, action: p.action } : null)), [])
  useEffect(() => {
    if (!n) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [n])
  if (!n) return null
  const left = Math.max(0, Math.ceil((n.until - now) / 1000))
  return (
    <div className="guard-notice" role="alertdialog" aria-labelledby="guard-notice-title" aria-describedby="guard-notice-why">
      <img className="guard-notice-eye" src={eyeClosed} alt="" aria-hidden="true" />
      <div className="guard-notice-text">
        <b id="guard-notice-title">
          {n.action === 'lock' ? 'Locking' : 'Leaving'} Incognito in {left} s
        </b>
        <span id="guard-notice-why" className="small dim">
          No one has used IV Studio for a while.
        </span>
      </div>
      <button className="btn btn-small btn-primary" autoFocus onClick={() => (window.ivstudio.guard.stay().catch(() => {}), setN(null))}>
        Stay
      </button>
    </div>
  )
}
