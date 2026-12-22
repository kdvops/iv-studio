import { useEffect, useRef, useState } from 'react'
import { SetCard, SetField, SetSwitch, Pill, SetPath } from './SettingsKit'

// Settings → Incognito (src/main/incognitodata.js): renders kept out of ComfyUI's folders, Local only, clean exports,
// auto-delete and Shred Incognito. IncognitoCard is the card; LocalOnlyBadge is the title bar's "Local only" mark;
// useIncognitoNotices shows auto-delete and Shred notices and the plain message when Local only stops something.

const D = () => window.ivstudio.incogData
const size = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : b ? `${Math.max(1, Math.round(b / 1024))} KB` : '0 MB')
const AUTO = [
  [0, 'Off'],
  [1, '1 day'],
  [7, '7 days'],
  [30, '30 days']
]

export function IncognitoCard({ n, settings, setSettings, notify, incognito }) {
  const [status, setStatus] = useState(null)
  const [plan, setPlan] = useState(null)
  const [word, setWord] = useState('')
  const [shredding, setShredding] = useState(false)
  const load = () => D().status().then(setStatus, () => {})
  useEffect(() => {
    load()
  }, [])
  async function save(patch) {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      load()
      window.dispatchEvent(new Event('iv:incogdata'))
    } catch (err) {
      notify(err.message)
    }
  }
  async function preview() {
    setWord('')
    try {
      setPlan(await D().shredPlan())
    } catch (err) {
      notify(err.message)
    }
  }
  async function shred() {
    setShredding(true)
    try {
      const r = await D().shred(word)
      notify(r.restarting ? `${r.said} IV Studio restarts into your normal space.` : `${r.said} Incognito is empty now.`, 'info')
      setPlan(null)
      setWord('')
    } catch (err) {
      notify(err.message)
    }
    setShredding(false)
  }
  const s = settings
  const vault = s.incognitoVault !== false
  const local = !!s.incognitoLocalOnly
  const clean = s.incognitoCleanExports !== false
  const days = Number(s.incognitoAutoDelete) || 0
  const ready = plan && plan.targets.some((t) => t.exists && !t.refused)
  return (
    <SetCard
      id="incogdata"
      n={n}
      title="Incognito"
      sub="How Incognito keeps what you make private. These apply while you’re in Incognito, unless a line says otherwise."
      aside={incognito ? <Pill tone="warn">In Incognito now</Pill> : null}
    >
      <SetField
        label="Keep renders out of ComfyUI"
        hint={
          vault
            ? 'As soon as an Incognito render is done, its files move out of ComfyUI’s output folder into Incognito’s own data folder (below), and ComfyUI forgets it. When ComfyUI needs one again (a finish, Continue, a frame, a retake), IV Studio puts it back for that job and takes it away after.'
            : `Off: Incognito renders stay in ComfyUI’s output\\${(s.privateFolder || 'IV Private').trim()} folder, and leave its history when you leave Incognito.`
        }
      >
        <SetSwitch checked={vault} onChange={(v) => save({ incognitoVault: v })}>
          Move Incognito renders into Incognito’s folder
        </SetSwitch>
        {vault && status?.rendersDir && <SetPath path={status.rendersDir} />}
      </SetField>

      <SetField label="Local only" hint={local ? 'Nothing that would send a prompt, picture or file to another computer runs while you’re in Incognito. Only this PC’s own addresses are reached.' : 'Off. Turn it on to keep everything on this PC while you’re in Incognito.'}>
        <SetSwitch checked={local} onChange={(v) => save({ incognitoLocalOnly: v })}>
          Keep everything on this PC
        </SetSwitch>
        {local && status?.blocks && <p className="small incog-blocks-head">Stopped while you’re in Incognito:</p>}
        {local && status?.blocks && (
          <ul className="incog-blocks small dim" aria-label="Stopped while you’re in Incognito">
            {status.blocks.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
      </SetField>

      <SetField label="Clean exports" hint="Files you save, download or export carry no prompt, workflow, seed or settings: picture text and EXIF are stripped and videos are copied without their tags (not re-encoded).">
        <SetSwitch checked={clean} onChange={(v) => save({ incognitoCleanExports: v })}>
          In Incognito
        </SetSwitch>
        <SetSwitch checked={!!s.cleanExportsEverywhere} onChange={(v) => save({ cleanExportsEverywhere: v })}>
          In the normal space too
        </SetSwitch>
      </SetField>

      <SetField label="Auto-delete" hint="Each time Incognito starts, renders, shots, edits, songs and other things you made that are older than this are deleted. Characters and voices stay.">
        <div className="set-seg" role="radiogroup" aria-label="Auto-delete">
          {AUTO.map(([d, label]) => (
            <button key={d} role="radio" aria-checked={days === d} className={`btn btn-small ${days === d ? 'btn-primary' : ''}`} onClick={() => save({ incognitoAutoDelete: d })}>
              {label}
            </button>
          ))}
        </div>
      </SetField>

      <SetField label="Shred Incognito" hint="Permanently deletes everything made in Incognito and its folders in ComfyUI. Your normal space, and the characters and voices kept there, aren’t touched. This also removes the Incognito lock, if you set one.">
        {!plan ? (
          <button className="btn btn-small" onClick={preview}>
            Show what would be deleted…
          </button>
        ) : (
          <div className="incog-shred">
            <ul className="incog-shred-list">
              {plan.targets.map((t) => (
                <li key={t.path} className={t.refused ? 'refused' : ''}>
                  <b>{t.label}</b>
                  <SetPath path={t.path} />
                  <span className="small dim">{t.refused ? `Left alone: ${t.refused}` : t.exists ? `${t.files} file${t.files === 1 ? '' : 's'}, ${size(t.bytes)}${t.links ? `, ${t.links} shared link${t.links === 1 ? '' : 's'} (only the link goes)` : ''}` : 'Nothing there'}</span>
                </li>
              ))}
            </ul>
            {!plan.comfyFound && <p className="small dim">ComfyUI’s folder wasn’t found, so only Incognito’s data folder is listed. Start ComfyUI to include its Incognito folders.</p>}
            {plan.lock && <p className="small">The Incognito lock is removed too.</p>}
            <p className="small">
              {ready ? (
                <>
                  {plan.files} file{plan.files === 1 ? '' : 's'}, {size(plan.bytes)} in all. This can’t be undone.{plan.inIncognito ? ' IV Studio then restarts into your normal space.' : ''}
                </>
              ) : (
                'There’s nothing to shred.'
              )}
            </p>
            <div className="set-inline">
              <input className="mono incog-shred-word" value={word} placeholder={`Type ${plan.word}`} aria-label={`Type ${plan.word} to confirm`} disabled={!ready || shredding} onChange={(e) => setWord(e.target.value)} />
              <button className="btn btn-small btn-danger" disabled={!ready || shredding || word.trim() !== plan.word} onClick={shred}>
                {shredding ? 'Shredding…' : 'Shred Incognito'}
              </button>
              <button className="link-btn" disabled={shredding} onClick={() => (setPlan(null), setWord(''))}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </SetField>
    </SetCard>
  )
}

// The title bar's mark while Local only is in force
export function LocalOnlyBadge({ on }) {
  if (!on) return null
  return (
    <span className="mono local-only-badge" title="Local only is on in Incognito: nothing leaves this PC (Settings → Incognito)">
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="1.5" />
        <path d="M8 20h8M12 16v4" />
      </svg>
      Local only
    </span>
  )
}

// Auto-delete and Shred notices, and the plain message when Local only stops something (the same one at most every 8 s)
export function useIncognitoNotices(notify) {
  const last = useRef({})
  useEffect(() => {
    const api = D()
    if (!api) return
    const show = (text, kind) => {
      if (!text) return
      const now = Date.now()
      if (now - (last.current[text] || 0) < 8000) return
      last.current[text] = now
      notify(text, kind)
    }
    api.notice().then((t) => show(t, 'info'), () => {})
    const off1 = api.onNotice((t) => show(t, 'info'))
    const off2 = api.onBlocked((t) => show(t))
    return () => (off1?.(), off2?.())
  }, [])
}
