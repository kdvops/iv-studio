import { useEffect, useRef, useState } from 'react'
import Stage from './Stage'
import { SettingsTabs } from './Settings'
import { SetCard, SetField, SetPath, Pill } from './SettingsKit'
import { ask } from './Confirm'

// Settings → Space (src/service/space.js): where the disk went on this PC, and three clean-ups that list every file
// before anything moves. The main process measures (opening the page only reads) and clears; files go to the Recycle
// Bin, never deleted outright. The window never names a file: it sends back the keys of the list it showed.
const DAYS = [7, 14, 30, 90]
const LIST_SHOWN = 500
export const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : b > 0 ? `${Math.max(1, Math.round(b / 1e3))} KB` : '0 KB')
const files = (n) => `${n.toLocaleString()} ${n === 1 ? 'file' : 'files'}`

const CLEANUPS = [
  { id: 'oldPreviews', title: 'Old previews of finished shots', hint: 'Previews of shots that already have a final, older than the days you pick. The take you finished stays.' },
  { id: 'orphans', title: 'Left behind by deleted shots', hint: 'Renders of shots and sequences you deleted. Deleting a shot keeps its files; these are those files.' },
  { id: 'losingTakes', title: 'Takes you didn’t pick', hint: 'In each run you finished, the other takes. The picked take and its final stay.' }
]
const KINDS = [
  ['preview', 'Previews'],
  ['final', 'Finals'],
  ['enhanced', 'Enhanced copies'],
  ['other', 'Other renders']
]

// A row with its size as a bar against the biggest on the card.
function SizeRow({ label, sub, bytes, max, count, children }) {
  const pct = max > 0 ? Math.max(bytes > 0 ? 1.5 : 0, (bytes / max) * 100) : 0
  return (
    <li className="space-row">
      <div className="space-row-text">
        <span className="space-row-label">{label}</span>
        {sub && <span className="small dim">{sub}</span>}
      </div>
      <span className="space-row-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="space-row-size mono">
        {size(bytes)}
        {count != null && <span className="dim"> · {files(count)}</span>}
      </span>
      {children && <span className="space-row-act">{children}</span>}
    </li>
  )
}

// One clean-up's exact list, then the one button that moves it to the Recycle Bin.
function Review({ plan, busy, onClear, onClose }) {
  if (!plan) return <p className="small dim space-review-wait">Listing what would go…</p>
  if (!plan.count)
    return (
      <div className="space-review">
        <p className="small dim">Nothing to clear here right now.</p>
        <div className="set-actions">
          <button className="link-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    )
  return (
    <div className="space-review">
      <p className="small">
        These {files(plan.count)} ({size(plan.bytes)}) would go to the Recycle Bin. Nothing else is touched.
      </p>
      <div className="space-list" role="region" aria-label="Files that would go" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>File</th>
              <th>Shot</th>
              <th>Why</th>
              <th className="num">Size</th>
            </tr>
          </thead>
          <tbody>
            {plan.items.slice(0, LIST_SHOWN).map((i) => (
              <tr key={i.key} title={i.where}>
                <td className="mono">{i.name}</td>
                <td>{i.shot}</td>
                <td className="dim">
                  {i.why}
                  {i.age ? `, ${i.age} ${i.age === 1 ? 'day' : 'days'} old` : ''}
                </td>
                <td className="num mono">{size(i.size)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {plan.count > LIST_SHOWN && <p className="small dim">And {files(plan.count - LIST_SHOWN)} more like these, all in the count above.</p>}
      </div>
      <div className="set-actions">
        <button className="link-btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-small btn-primary" disabled={busy} onClick={onClear}>
          {busy ? 'Moving…' : `Move ${files(plan.count)} to the Recycle Bin`}
        </button>
      </div>
    </div>
  )
}

export default function SpacePage({ go, setup, notify }) {
  const [report, setReport] = useState(null)
  const [measuring, setMeasuring] = useState(false)
  const [progress, setProgress] = useState(null)
  const [stopped, setStopped] = useState(false)
  const [days, setDays] = useState(14)
  // the open list: { list, projectId, name }, its plan, and whether it's being cleared
  const [open, setOpen] = useState(null)
  const [plan, setPlan] = useState(null)
  const [clearing, setClearing] = useState(false)
  const alive = useRef(true)

  async function measure(d = days) {
    setMeasuring(true)
    setStopped(false)
    setProgress(null)
    try {
      const r = await window.ivstudio.space.measure({ days: d })
      if (alive.current) setReport(r)
    } catch (err) {
      if (!alive.current) return
      if (/stopped/i.test(err.message)) setStopped(true)
      else notify(err.message)
    } finally {
      if (alive.current) setMeasuring(false)
    }
  }
  useEffect(() => {
    alive.current = true
    const off = window.ivstudio.space.onProgress((p) => alive.current && setProgress(p))
    measure()
    return () => {
      alive.current = false
      off?.()
    }
  }, [])

  async function review(list, projectId = null, name = null) {
    if (open && open.list === list && open.projectId === projectId) return (setOpen(null), setPlan(null))
    setOpen({ list, projectId, name })
    setPlan(null)
    try {
      const p = await window.ivstudio.space.plan({ list, days, projectId })
      if (alive.current) setPlan(p)
    } catch (err) {
      notify(err.message)
      setOpen(null)
    }
  }
  async function pickDays(d) {
    setDays(d)
    if (open?.list === 'oldPreviews' || open?.list === 'project') setOpen(null)
    await measure(d)
  }
  async function clear() {
    if (!plan?.count) return
    const ok = await ask({
      title: `Move ${files(plan.count)} to the Recycle Bin?`,
      message: `${files(plan.count)}, ${size(plan.bytes)}, exactly the list shown. You can put them back from the Recycle Bin until you empty it. Anything that changed since the list was made stays.`,
      confirm: 'Move to the Recycle Bin',
      danger: true
    })
    if (!ok) return
    setClearing(true)
    try {
      const r = await window.ivstudio.space.clear({ list: open.list, days, projectId: open.projectId, keys: plan.items.map((i) => i.key) })
      const left = r.failed.length ? ` ${files(r.failed.length)} couldn’t move: ${r.failed[0].error}` : ''
      notify(`Moved ${files(r.moved)} (${size(r.bytes)}) to the Recycle Bin.${left}`, r.failed.length ? undefined : 'info')
      setOpen(null)
      setPlan(null)
      await measure()
    } catch (err) {
      notify(err.message)
    } finally {
      setClearing(false)
    }
  }

  const r = report
  const kinds = r?.renders.kinds
  const kindMax = r ? Math.max(1, ...KINDS.map(([k]) => kinds[k].bytes), r.renders.orphans.bytes, r.renders.others.bytes) : 1
  const renderTotal = r ? r.renders.total.bytes + r.renders.orphans.bytes + r.renders.others.bytes : 0
  const shots = (r?.renders.shots || []).slice(0, 30)
  const shotMax = Math.max(1, ...shots.map((s) => s.bytes))
  const partMax = Math.max(1, ...(r?.data.parts || []).map((p) => p.bytes))
  const phase = progress?.phase === 'data' ? 'Measuring the data folder…' : 'Looking at your renders…'
  const reviewFor = (list, projectId = null) => open && open.list === list && open.projectId === projectId && <Review plan={plan} busy={clearing} onClear={clear} onClose={() => (setOpen(null), setPlan(null))} />

  return (
    <div className="settings settings-v2 space-page">
      <Stage compact effect="dial" art="settings" title="Settings" kicker="Infinite Variance" help="space" />
      <SettingsTabs tab="space" go={go} setup={setup} />

      <div className="set-cards">
        <SetCard
          id="space"
          n={1}
          title="Space"
          sub="Where IV Studio’s disk space went on this PC, and what you can clear. Clearing moves files to the Recycle Bin, and only after you’ve seen the list."
          aside={r?.place === 'cloud' ? <Pill tone="warn">This PC only</Pill> : r?.incognito ? <Pill>Incognito</Pill> : null}
        >
          {r?.note && <p className="small set-plain space-note">{r.note}</p>}
          <div className="space-totals">
            <div>
              <span className="mono small dim">Renders</span>
              <strong>{r ? size(renderTotal) : '…'}</strong>
            </div>
            <div>
              <span className="mono small dim">Data folder</span>
              <strong>{r ? size(r.data.bytes) : '…'}</strong>
            </div>
            <div>
              <span className="mono small dim">Could clear</span>
              <strong>{r ? size(Math.max(r.cleanups.oldPreviews.bytes, r.cleanups.losingTakes.bytes) + r.cleanups.orphans.bytes) : '…'}</strong>
            </div>
          </div>
          {measuring ? (
            <div className="dl space-measuring">
              <div className="bar">
                <span className="indeterminate" style={{ width: '30%' }} />
              </div>
              <span className="mono dim small" aria-live="polite">
                {phase}
                {progress?.files ? ` ${files(progress.files)}, ${size(progress.bytes)}` : ''}
              </span>
              <button className="link-btn" onClick={() => window.ivstudio.space.stop()}>
                Stop
              </button>
            </div>
          ) : (
            <div className="set-actions">
              {stopped && <span className="small dim">Stopped before it finished.</span>}
              {r && <span className="small dim">Measured {new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</span>}
              <button className="btn btn-small" onClick={() => measure()}>
                Measure again
              </button>
            </div>
          )}
        </SetCard>

        {r && (
          <SetCard id="space-clean" n={2} title="Clean up" sub="Each list shows every file first. A take you picked, anything on an edit’s timeline or in a film or sequence, and shots still rendering are never offered.">
            {CLEANUPS.map((c) => {
              const t = r.cleanups[c.id]
              return (
                <SetField key={c.id} label={c.title} hint={c.hint}>
                  <div className="set-inline">
                    <span className="mono space-amount">{t.count ? `${files(t.count)} · ${size(t.bytes)}` : 'Nothing'}</span>
                    {c.id === 'oldPreviews' && (
                      <label className="small dim space-days">
                        Older than{' '}
                        <select value={days} disabled={measuring} onChange={(e) => pickDays(Number(e.target.value))}>
                          {DAYS.map((d) => (
                            <option key={d} value={d}>
                              {d} days
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button className="btn btn-small" disabled={measuring || clearing || !t.count} onClick={() => review(c.id)} aria-expanded={!!(open && open.list === c.id)}>
                      {open && open.list === c.id ? 'Hide the list' : 'Review'}
                    </button>
                  </div>
                  {reviewFor(c.id)}
                </SetField>
              )
            })}
          </SetCard>
        )}

        {r && (
          <SetCard id="space-renders" n={3} title="Renders" sub={r.output.found ? 'IV Studio’s renders in ComfyUI’s output folder, and takes made online kept in the data folder. Other tools’ files in the same folder aren’t counted.' : 'ComfyUI’s output folder wasn’t found on this PC, so only renders kept in the data folder are counted.'}>
            {r.output.folder && (
              <SetField label="Output folder">
                <div className="set-inline grow">
                  <SetPath path={r.output.folder} />
                  <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(r.output.folder)}>
                    Show
                  </button>
                </div>
              </SetField>
            )}
            <ul className="space-rows">
              {KINDS.map(([k, label]) => (
                <SizeRow key={k} label={label} bytes={kinds[k].bytes} count={kinds[k].count} max={kindMax} />
              ))}
              <SizeRow label="Left behind by deleted shots" bytes={r.renders.orphans.bytes} count={r.renders.orphans.count} max={kindMax} />
              <SizeRow label="Other IV Studio files" sub="Pictures, music, effects and more. Counted here; clear them from their own pages." bytes={r.renders.others.bytes} count={r.renders.others.count} max={kindMax} />
            </ul>
          </SetCard>
        )}

        {r && shots.length > 0 && (
          <SetCard id="space-shots" n={4} title="By shot" sub="The shots taking the most space. Review clears that shot’s old previews and takes you didn’t pick.">
            <ul className="space-rows">
              {shots.map((s) => (
                <li key={s.id || 'none'} className="space-shot">
                  <ul className="space-rows">
                    <SizeRow label={s.name} sub={s.kind === 'sequence' ? 'Sequence' : s.kind === 'training' ? 'Character training' : s.kind === 'workflow' ? 'Workflow' : s.kind === 'none' ? null : s.clearable.count ? `${size(s.clearable.bytes)} could go` : null} bytes={s.bytes} count={s.count} max={shotMax}>
                      {s.id && s.clearable.count > 0 && (
                        <button className="btn btn-small" disabled={measuring || clearing} onClick={() => review('project', s.id, s.name)} aria-expanded={!!(open && open.projectId === s.id)}>
                          {open && open.projectId === s.id ? 'Hide' : 'Review'}
                        </button>
                      )}
                    </SizeRow>
                  </ul>
                  {s.id && reviewFor('project', s.id)}
                </li>
              ))}
            </ul>
          </SetCard>
        )}

        {r && (
          <SetCard id="space-data" n={5} title="Data folder" sub="IV Studio’s own folder, part by part. Links (Incognito’s links to the shared tools) count as links, not as what they point at. Settings → Data folder can move it to another drive.">
            <SetField label="Folder" hint={`${size(r.data.bytes)} in ${files(r.data.files)}. Character trainings ${size(r.trainings.bytes)}, voice engine ${size(r.voiceEngine.bytes)}.`}>
              <div className="set-inline grow">
                <SetPath path={r.data.dir} />
                <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(r.data.dir)}>
                  Show
                </button>
              </div>
            </SetField>
            <ul className="space-rows">
              {r.data.parts.map((p) => (
                <SizeRow key={p.id} label={p.label} sub={p.linked ? 'A link to the shared copy, not counted again' : null} bytes={p.bytes} count={p.files} max={partMax} />
              ))}
            </ul>
          </SetCard>
        )}
      </div>
    </div>
  )
}
