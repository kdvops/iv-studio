import { useEffect, useState } from 'react'
import { DEROPE_LICENCE, DEROPE_MODEL_ID } from '../../../service/derope'

// Deroping in a finish (derope.js): a row with Off / On once it's set up, and until then the licence card. The model is
// CC BY-NC 4.0 (non-commercial), so nothing is installed or downloaded before the person ticks the box and presses
// Turn on. Turning it on installs the pinned node pack; the row then offers Restart ComfyUI (ComfyUI only knows the
// model's folder once it has loaded the pack), which starts the model's download when it's back, all in place
// (the real install, 2026-12-17: before this the person had to restart by hand and find the download in Setup).
export function LicenceCard({ onAccept, onCancel, busy }) {
  const [agree, setAgree] = useState(false)
  return (
    <div className="licence-card" role="dialog" aria-label={DEROPE_LICENCE.title}>
      <span className="licence-kicker mono">{DEROPE_LICENCE.name} · non-commercial</span>
      <h4>{DEROPE_LICENCE.title}</h4>
      {DEROPE_LICENCE.lines.map((l) => (
        <p key={l} className="small">
          {l}
        </p>
      ))}
      <p className="small dim">
        <a href={DEROPE_LICENCE.url} target="_blank" rel="noreferrer">
          The licence
        </a>
        {' · '}
        <a href={DEROPE_LICENCE.model} target="_blank" rel="noreferrer">
          The model
        </a>
        {' · '}
        <a href={DEROPE_LICENCE.pack} target="_blank" rel="noreferrer">
          The node pack
        </a>
      </p>
      <label className="licence-agree small">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>I’ve read this. I won’t use deroped finals commercially.</span>
      </label>
      <div className="licence-go">
        <button className="btn btn-small" onClick={onCancel} disabled={busy}>
          Not now
        </button>
        <button className="btn btn-small btn-primary" disabled={!agree || busy} onClick={onAccept}>
          {busy ? 'Turning on…' : 'Turn on deroping'}
        </button>
      </div>
    </div>
  )
}

export default function DeropeRow({ on, onChange, remote, notify }) {
  const [s, setS] = useState(null)
  const [card, setCard] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dl, setDl] = useState(null)
  const [note, setNote] = useState('')
  const refresh = () => window.ivstudio.derope.status().then(setS, () => setS(null))
  useEffect(() => {
    refresh()
    return window.ivstudio.models.onUpdate((u) => {
      if (u.id !== DEROPE_MODEL_ID) return
      setDl(u)
      if (u.status === 'done') refresh()
    })
  }, [])
  // a finish that can't derope (not set up, or turned off since) never asks for it
  useEffect(() => {
    if (on && !s?.ready) onChange(false)
  }, [s?.ready])

  async function download() {
    try {
      setDl(await window.ivstudio.derope.download())
    } catch (err) {
      notify?.(err.message)
    }
  }
  async function restart() {
    setBusy(true)
    setNote('')
    try {
      await window.ivstudio.comfy.restart()
      const now = await window.ivstudio.derope.status()
      setS(now)
      if (now.accepted && !now.missing?.length && !now.model) await download()
      else if (now.missing?.length) setNote('ComfyUI still hasn’t loaded the deroping nodes: it needs version 0.48 or newer.')
    } catch (err) {
      notify?.(`ComfyUI didn’t restart: ${err.message}`)
    } finally {
      setBusy(false)
    }
  }

  async function accept() {
    setBusy(true)
    try {
      const r = await window.ivstudio.derope.enable({ accept: DEROPE_LICENCE.version })
      setS(r.status)
      setCard(false)
      setNote([r.nodesError && `The node pack didn’t install: ${r.nodesError}`, r.modelError && `The model didn’t start downloading: ${r.modelError}`].filter(Boolean).join(' '))
    } catch (err) {
      notify?.(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (remote) return null
  const pct = dl?.total ? Math.floor((dl.received / dl.total) * 100) : null
  const downloading = dl && ['queued', 'downloading', 'verifying'].includes(dl.status)
  const failed = dl?.status === 'error' ? dl.error || 'it stopped' : null
  return (
    <div className="row derope-row">
      <span className="row-label">Deroping</span>
      <div className="enhancer-pick">
        {s?.ready && s.accepted ? (
          <>
            <div className="segmented" role="radiogroup" aria-label="Deroping">
              <button role="radio" aria-checked={!on} className={!on ? 'on' : ''} onClick={() => onChange(false)}>
                Off
              </button>
              <button role="radio" aria-checked={!!on} className={on ? 'on' : ''} onClick={() => onChange(true)}>
                On · fast motion
              </button>
            </div>
            <span className="dim small" data-plain={on ? 'Cleans up fast movement and small faces. Not for paid work.' : 'The usual finish.'}>
              {on
                ? 'Finds the fast-moving moments of the take, draws them again with more frames, then brings them back to normal speed: fast action and faces far away come out cleaner. Slower, and calm takes barely change. Keeps the take’s own sound. Non-commercial (CC BY-NC 4.0).'
                : 'Deroping is off for this finish. Turn it on for fast action or faces far away (non-commercial).'}
            </span>
          </>
        ) : s?.accepted ? (
          <>
            {!downloading && !s.down && s.missing?.length > 0 && (
              <button className="btn btn-small" disabled={busy} onClick={restart}>
                {busy ? 'Restarting ComfyUI…' : 'Restart ComfyUI'}
              </button>
            )}
            {!downloading && !busy && !s.down && !s.missing?.length && !s.model && (
              <button className="btn btn-small" onClick={download}>
                {failed ? 'Try the download again' : 'Download the model (0.7 GB)'}
              </button>
            )}
            <span className="dim small">
              {downloading
                ? `Downloading the deroping model (0.7 GB)${pct != null ? `: ${pct}%` : '…'}`
                : busy
                  ? 'Restarting ComfyUI to load the deroping nodes, then the model downloads…'
                  : s.down
                    ? 'Start ComfyUI to use deroping.'
                    : s.missing?.length
                      ? 'The node pack is installed. ComfyUI loads it on a restart (it needs version 0.48 or newer), then the model downloads.'
                      : !s.model
                        ? failed
                          ? `The model’s download stopped: ${failed}`
                          : 'Deroping is on. Its model (0.7 GB) isn’t downloaded yet.'
                        : 'Checking deroping…'}{' '}
              {note}
            </span>
          </>
        ) : card ? (
          <LicenceCard busy={busy} onAccept={accept} onCancel={() => setCard(false)} />
        ) : (
          <>
            <button className="btn btn-small" onClick={() => setCard(true)} disabled={!s}>
              Turn on…
            </button>
            <span className="dim small">Cleans up fast motion and faces far away. Opt-in: its model is non-commercial, and IV Studio shows you that licence first.</span>
          </>
        )}
      </div>
    </div>
  )
}
