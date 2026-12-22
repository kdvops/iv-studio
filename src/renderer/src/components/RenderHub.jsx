import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { againRequest, imageState, isQuiet, isRunning, jobsState, jobTitle, nextSteps, noSet, publishRenders, readyFx, readyWords, renderPopupOn as popupOn, revealMedia, setRenderPrefs, startRender, track, videoState } from '../renders'
import { reducedMotion } from '../a11y'
import { ask } from './Confirm'
import { clockWords, confirmPlan, finalStatusWords, finalWords, finalsWords, isFinal, LANES, modelWords, priceWords, stageTone, statusTone, statusWords, whereWords } from '../../../service/queuemath'
import { confirmSpend } from './ComfyAccount'
import Help from './Help'

// The game only loads when someone presses Play
const FrameHunt = lazy(() => import('./FrameHunt'))
const reduced = reducedMotion
// quiet now: Settings → Accessibility → Quiet hours, or editing full screen (the app's focus mode)
const quietNow = () => isQuiet(new Date(), !!document.querySelector('.app.app-focus'))

// The render hub, mounted once in App: a pop-up when a render starts (startRender in renders.js), a "ready" drop in the
// corner when it's done, on any page, and the reveal when that drop is clicked.
export default function RenderHub({ openShot, openImage, openTarget, notify }) {
  const [renders, setRenders] = useState([]) // [{ key, kind, name, projectId, job, set, state, at }]
  const [popup, setPopup] = useState(null) // the key of the render the pop-up shows
  const [drops, setDrops] = useState([]) // keys ready to open
  const [opening, setOpening] = useState(null)
  const jobs = useRef({})
  const live = useRef([])
  live.current = renders
  // the queue (service/queue.js): what's lined up across this PC and the person's providers, shown in the tray
  const [queue, setQueue] = useState({ items: [], lanes: {}, finals: null })
  useEffect(() => {
    const q = window.ivstudio.runQueue
    if (!q) return
    q.list().then(setQueue, () => {})
    const offUpdate = q.onUpdate((next) => setQueue(next))
    // a queued run that starts is followed like any render, without a pop-up for each
    const offStarted = q.onStarted((job) => startRender({ kind: 'video', job, projectId: job.projectId, quiet: true }))
    // tonight's Finals are done: one notice with what finished and what didn't (GitHub #86)
    const offFinals = q.onFinalsDone?.((sum) => notify?.(sum.text, sum.failed ? undefined : 'ok'))
    // a provider set up again (Settings → Providers): its held runs may start
    const resume = () => ['hf-plan', 'hf-key', 'fal'].forEach((lane) => q.resume(lane).catch(() => {}))
    window.addEventListener('iv:providers', resume)
    return () => (offUpdate(), offStarted(), offFinals?.(), window.removeEventListener('iv:providers', resume))
  }, [])

  // a render starts: follow it, and show the pop-up
  useEffect(() => {
    const start = (e) => {
      const d = e.detail || {}
      const ids = (d.jobs || []).map((j) => (typeof j === 'string' ? j : j?.id)).filter(Boolean)
      for (const j of d.jobs || []) if (j && typeof j === 'object' && j.id) jobs.current[j.id] = { ...j, ...(jobs.current[j.id] || {}) }
      const key = d.kind === 'image' ? `image:${d.set?.id}` : d.kind === 'jobs' ? `jobs:${ids.join(',')}` : d.kind === 'task' || d.kind === 'poll' ? `${d.kind}:${d.id || Date.now()}` : `video:${d.job?.id}`
      if (d.kind === 'image' ? !d.set?.id : d.kind === 'jobs' ? !ids.length : d.kind === 'task' ? !d.promise : d.kind === 'poll' ? !d.poll : !d.job?.id) return
      const watch = d.job?.id ? [d.job.id] : ids
      if (watch.length) window.ivstudio.jobs.watch(watch).catch(() => {})
      const r = { key, kind: d.kind, what: d.what || null, open: d.open || null, ids, poll: d.poll || null, name: d.name || d.set?.name || jobTitle((d.jobs || []).find((j) => j && typeof j === 'object')?.name || d.job?.name) || 'Your render', unnamed: !d.name && !d.set?.name, projectId: d.projectId || d.job?.projectId || null, job: d.job || null, set: d.set || null, quiet: !!d.quiet, at: Date.now() }
      r.state = stateOf(r)
      // a call that returns when it's done (Effects): done, or failed, when it does
      if (d.kind === 'task')
        Promise.resolve(d.promise).then(
          (result) => setRenders((all) => all.map((x) => (x.key === key ? { ...x, state: { stage: 'done', pct: 100, media: d.media?.(result) || null } } : x))),
          (err) => setRenders((all) => all.map((x) => (x.key === key ? { ...x, state: { stage: 'failed', error: err?.message || 'It stopped.' } } : x)))
        )
      setRenders((all) => [r, ...all.filter((x) => x.key !== key)].slice(0, 16))
      if (popupOn() && !quietNow() && !d.quiet) setPopup(key)
      // a shot without a name of its own takes its project's (made from the prompt)
      if (!d.name && r.projectId)
        window.ivstudio.projects
          .get(r.projectId)
          .then((p) => {
            const name = p?.project?.name || p?.name
            if (name) setRenders((all) => all.map((x) => (x.key === key ? { ...x, name } : x)))
          })
          .catch(() => {})
    }
    window.addEventListener('iv:render', start)
    return () => window.removeEventListener('iv:render', start)
  }, [])

  // Off the list, the corner and the pop-up: a render that was deleted, or that the person stopped (GitHub #63)
  const forget = (keys) => {
    if (!keys.length) return
    setRenders((all) => all.filter((x) => !keys.includes(x.key)))
    setDrops((d) => d.filter((k) => !keys.includes(k)))
    setPopup((p) => (keys.includes(p) ? null : p))
    setOpening((o) => (keys.includes(o) ? null : o))
  }
  const usesJob = (r, id) => (r.kind === 'video' ? r.job?.id === id || r.job?.autoFinishJob === id : r.kind === 'jobs' && r.ids.some((x) => x === id || jobs.current[x]?.autoFinishJob === id))

  // the jobs it follows, as the app hears about them
  useEffect(
    () =>
      window.ivstudio.jobs.onUpdate((j) => {
        // its job was deleted (the shot, or the picture set it made)
        if (j.status === 'gone') return forget(live.current.filter((r) => usesJob(r, j.id)).map((r) => r.key))
        jobs.current[j.id] = j
        // a One final's finish: watch it too
        if (j.autoFinishJob && !jobs.current[j.autoFinishJob]) window.ivstudio.jobs.watch([j.autoFinishJob]).catch(() => {})
        setRenders((all) =>
          all.map((r) =>
            r.kind === 'video' && (r.job?.id === j.id || r.job?.autoFinishJob === j.id)
              ? update(r, r.job?.id === j.id ? j : r.job)
              : r.kind === 'jobs' && r.ids.some((id) => id === j.id || jobs.current[id]?.autoFinishJob === j.id)
                ? { ...r, state: stateOf(r), ...(r.unnamed && r.name === 'Your render' && jobTitle(j.name) ? { name: jobTitle(j.name) } : {}) }
                : r
          )
        )
      }),
    []
  )
  // a tool that runs its own steps (Rebuild, Sizzle): asked every three seconds until it says done
  const asking = renders.some((r) => r.kind === 'poll' && !['done', 'failed'].includes(r.state.stage))
  useEffect(() => {
    if (!asking) return
    const t = setInterval(async () => {
      for (const r of live.current.filter((x) => x.kind === 'poll' && !['done', 'failed'].includes(x.state.stage))) {
        const s = await Promise.resolve(r.poll()).catch(() => null)
        if (s) setRenders((all) => all.map((x) => (x.key === r.key ? { ...x, state: s } : x)))
      }
    }, 3000)
    return () => clearInterval(t)
  }, [asking])
  // picture sets: asked every two seconds while one is being made
  const making = renders.some((r) => r.kind === 'image' && !['done', 'failed'].includes(r.state.stage))
  useEffect(() => {
    if (!making) return
    const t = setInterval(async () => {
      for (const r of live.current.filter((x) => x.kind === 'image' && !['done', 'failed'].includes(x.state.stage))) {
        let gone = false
        const set = await window.ivstudio.images.get(r.set.id).catch((err) => ((gone = noSet(err)), null))
        if (gone) forget([r.key])
        else if (set) setRenders((all) => all.map((x) => (x.key === r.key ? update(x, null, set) : x)))
      }
    }, 2000)
    return () => clearInterval(t)
  }, [making])
  // finished and stopped renders: still there? A picture set or shot deleted on its page leaves the list, and its
  // "ready" drop the corner, instead of opening onto a blank picture (GitHub #63). Asked every eight seconds.
  const settled = renders.some((r) => !isRunning(r) && (r.kind === 'image' || r.kind === 'video' || r.kind === 'jobs'))
  useEffect(() => {
    if (!settled) return
    const t = setInterval(async () => {
      const ids = []
      for (const r of live.current.filter((x) => !isRunning(x))) {
        if (r.kind === 'image') {
          let gone = false
          await window.ivstudio.images.get(r.set.id).catch((err) => (gone = noSet(err)))
          if (gone) forget([r.key])
        } else if (r.kind === 'video' && r.job?.id) ids.push(r.job.id)
        else if (r.kind === 'jobs') ids.push(...r.ids)
      }
      const gone = ids.length ? await window.ivstudio.jobs.gone(ids).catch(() => []) : []
      if (gone.length) forget(live.current.filter((r) => gone.some((id) => usesJob(r, id))).map((r) => r.key))
    }, 8000)
    return () => clearInterval(t)
  }, [settled])
  const stateOf = (r) => (r.kind === 'image' ? imageState(r.set) : r.kind === 'jobs' ? jobsState(r.ids, jobs.current) : r.kind === 'task' || r.kind === 'poll' ? r.state || { stage: 'running', pct: 0 } : videoState(r.job, jobs.current))
  const update = (r, job, set) => {
    const next = { ...r, ...(job ? { job } : {}), ...(set ? { set } : {}) }
    next.state = stateOf(next)
    return next
  }

  // done: the drop in the corner (and the pop-up says so); failed: the pop-up says so, no drop. In quiet hours (or
  // while editing full screen) they wait, and come together when it's over.
  const seen = useRef(new Set())
  const held = useRef([])
  const announce = (r) => {
    // Just a notice (Settings → Accessibility): a short message, no drop. A run the queue started says so the same way:
    // many can finish together, and the tray lists them all as ready
    if (readyFx() === 'off' || r.quiet) notify?.(`${readyWords(r)}: ${r.name}.`, 'ok')
    else setDrops((d) => [r.key, ...d.filter((k) => k !== r.key)].slice(0, 4))
  }
  useEffect(() => {
    publishRenders(renders)
    for (const r of renders) {
      if (r.state.stage === 'done' && !seen.current.has(r.key)) {
        seen.current.add(r.key)
        if (quietNow()) held.current.push(r.key)
        else announce(r)
      }
    }
  }, [renders])
  useEffect(() => {
    const t = setInterval(() => {
      if (!held.current.length || quietNow()) return
      const keys = held.current.splice(0)
      for (const k of keys) {
        const r = live.current.find((x) => x.key === k)
        if (r) announce(r)
      }
      if (keys.length > 1 && readyFx() !== 'off') notify?.(`${keys.length} renders finished while it was quiet.`, 'ok')
    }, 20000)
    return () => clearInterval(t)
  }, [])

  // the tray: stop a render, or take a finished one off the list
  const [hidden, setHidden] = useState(() => new Set())
  // Stop: the render is stopped and leaves the list (GitHub #63: a stopped render stayed, with Watch opening onto
  // nothing); one that finished meanwhile stays, ready, and one ComfyUI couldn't be asked to stop stays, with why
  async function cancel(r) {
    try {
      let finished = false
      if (r.kind === 'image') {
        let gone = false
        const out = await window.ivstudio.images.cancel(r.set.id).catch((err) => {
          if (!(gone = noSet(err))) throw err
          return null
        })
        finished = !gone && out?.status === 'success'
      } else {
        const ids = r.kind === 'video' ? [r.job?.id, jobs.current[r.job?.id]?.autoFinishJob] : r.ids.flatMap((id) => [id, jobs.current[id]?.autoFinishJob])
        // a stop that didn't reach ComfyUI keeps the render on the list: it may well still be running
        let problem = null
        for (const id of ids.filter(Boolean)) if (isRunning({ state: videoState(jobs.current[id] || { status: 'queued' }) })) await window.ivstudio.jobs.cancel(id).catch((err) => (problem ||= err))
        if (problem) throw new Error(`Couldn't stop ${r.name}: ${problem.message}`)
        finished = stateOf(live.current.find((x) => x.key === r.key) || r).stage === 'done'
      }
      if (!finished) forget([r.key])
    } catch (err) {
      notify?.(err.message)
    }
  }
  // the reveal's next steps: Again (a new seed) and Finish this one
  async function again(r) {
    setOpening(null)
    setDrops((d) => d.filter((k) => k !== r.key))
    try {
      if (r.kind === 'image') {
        const s = (await window.ivstudio.images.get(r.set.id).catch(() => null)) || r.set
        const rec = await window.ivstudio.images.create({ mode: s.mode, model: s.model, prompt: s.prompt, negative: s.negative || '', loras: s.loras || [], aspect: s.aspect, megapixels: s.megapixels, count: s.count, steps: s.steps ?? null, cfg: s.cfg ?? null, sampler: s.sampler || null, scheduler: s.scheduler || null, refs: s.refs || [], seed: null })
        startRender({ kind: 'image', set: rec, name: rec.name })
      } else {
        const job = await window.ivstudio.render.previews(againRequest(jobs.current[r.job.id] || r.job))
        startRender({ kind: 'video', job, projectId: job.projectId, name: r.name })
      }
    } catch (err) {
      notify?.(err.message)
    }
  }
  async function finishIt(r, media) {
    setOpening(null)
    setDrops((d) => d.filter((k) => k !== r.key))
    try {
      // the enhancer Check my PC (or the last finish) chose
      const prefs = (await window.ivstudio.settings.get().catch(() => ({})))?.shotPrefs || {}
      const job = jobs.current[media.jobId] || r.state.job
      await track(window.ivstudio.render.finish({ jobId: job.id, candidate: media.candidate, ...(prefs.enhancer ? { enhancer: prefs.enhancer } : {}) }), { name: r.name, open: { page: 'shot', id: job.projectId }, what: 'shot' })
    } catch (err) {
      notify?.(err.message)
    }
  }

  const byKey = (k) => renders.find((r) => r.key === k)
  const go = (r) => {
    setOpening(null)
    setDrops((d) => d.filter((k) => k !== r.key))
    setPopup(null)
    if (r.open) openTarget(r.open)
    else if (r.kind === 'image') openImage(r.set?.id)
    else openShot(r.projectId)
  }
  const shown = popup && byKey(popup)
  return (
    <>
      {shown && <RenderPopup r={shown} onClose={() => setPopup(null)} onOpen={() => (shown.state.stage === 'done' ? setOpening(shown.key) : go(shown))} />}
      {drops.length > 0 && (
        <div className="ready-drops" aria-live="polite">
          {drops.map((k) => {
            const r = byKey(k)
            if (!r) return null
            return (
              <div key={k} className={`ready-drop ${readyFx() === 'simple' ? 'simple' : ''}`}>
                <button className="ready-drop-open" onClick={() => (setPopup(null), setOpening(k))}>
                  <span className="ready-drop-crate" aria-hidden="true">
                    <CrateIcon />
                  </span>
                  <span className="ready-drop-text">
                    <span className="mono ready-drop-kicker">{readyWords(r)}</span>
                    <span className="ready-drop-name">{r.name}</span>
                    <span className="mono small dim">Click to open it</span>
                  </span>
                </button>
                <button className="ready-drop-x" aria-label="Dismiss" title="Dismiss (it stays on its page)" onClick={() => setDrops((d) => d.filter((x) => x !== k))}>
                  ×
                </button>
              </div>
            )
          })}
        </div>
      )}
      {opening && byKey(opening) && <LootReveal r={byKey(opening)} onClose={() => (setOpening(null), setDrops((d) => d.filter((k) => k !== opening)))} onGo={() => go(byKey(opening))} onAgain={() => again(byKey(opening))} onFinish={(m) => finishIt(byKey(opening), m)} />}
      <RenderTray
        queue={queue}
        setQueue={setQueue}
        notify={notify}
        renders={renders.filter((r) => !hidden.has(r.key))}
        onOpen={(r) => (r.state.stage === 'done' ? (setPopup(null), setOpening(r.key)) : setPopup(r.key))}
        onCancel={cancel}
        onDismiss={(r) => setHidden((h) => new Set([...h, r.key]))}
      />
    </>
  )
}

// The pop-up while a render runs: where it is, that the person can leave, and a game if they'd like one
function RenderPopup({ r, onClose, onOpen }) {
  const [play, setPlay] = useState(false)
  const [off, setOff] = useState(!popupOn())
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  const s = r.state
  const words =
    s.stage === 'done'
      ? 'Done. It’s ready.'
      : s.stage === 'failed'
        ? `It stopped: ${s.error}`
        : s.stage === 'finishing'
          ? `Finishing at full size${s.pct ? ` · ${s.pct}%` : s.position ? ` · ${s.position} in the queue` : '…'}`
          : s.stage === 'running'
            ? `${s.label || 'Rendering'}${s.count > 1 ? ` · ${s.done} of ${s.count} done` : ''}${s.pct ? ` · ${s.pct}%` : '…'}`
            : `Waiting its turn${s.position ? ` · ${s.position} in the queue` : '…'}`
  const pct = s.stage === 'done' ? 100 : s.stage === 'finishing' ? 50 + s.pct / 2 : r.job?.plan?.autoFinish ? s.pct / 2 : s.pct
  // the same switch as Settings → Accessibility → Render pop-up
  const keep = async (v) => {
    setOff(v)
    try {
      setRenderPrefs(await window.ivstudio.settings.set({ renderPopup: !v }))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch {}
  }
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal render-popup ${s.stage}`} role="dialog" aria-modal="true" aria-labelledby="render-popup-title">
        <div className="modal-head">
          <span className="mono render-popup-kicker">{r.kind === 'image' ? 'Making pictures' : r.what === 'song' ? 'Making your song' : r.what === 'sound' ? 'Making your sound' : 'Rendering'}</span>
          <span className="spacer" />
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <h2 id="render-popup-title" className="render-popup-name">
          {r.name}
        </h2>
        <div className="render-popup-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <span style={{ width: `${Math.max(4, pct)}%` }} />
        </div>
        <p className="mono small render-popup-state">{words}</p>
        {s.stage !== 'done' && s.stage !== 'failed' && <p className="render-popup-note">You can close this and keep exploring. When it’s ready, it shows up in the corner, on any page.</p>}
        {play ? (
          <Suspense fallback={<p className="small dim">Loading the game…</p>}>
            <FrameHunt />
          </Suspense>
        ) : (
          s.stage !== 'done' &&
          s.stage !== 'failed' && (
            <button className="arcade-btn render-popup-play" onClick={() => setPlay(true)}>
              <span className="arcade-btn-well" aria-hidden="true">
                <span className="arcade-btn-cap">▶</span>
              </span>
              <span className="arcade-btn-label">
                <b>Play Frame Hunt</b>
                <small>while you wait · 1 player</small>
              </span>
            </button>
          )
        )}
        <div className="modal-foot">
          <label className="small dim render-popup-off">
            <input type="checkbox" checked={off} onChange={(e) => keep(e.target.checked)} /> Don’t open this when a render starts
          </label>
          <span className="spacer" />
          {s.stage === 'done' ? (
            <button className="btn btn-small btn-primary" onClick={onOpen}>
              Open it
            </button>
          ) : (
            <button className="btn btn-small btn-primary" onClick={onClose}>
              Keep exploring
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// The reveal: a crate drops in, shakes, bursts open in light, and the finished render rises out of it
function LootReveal({ r, onClose, onGo, onAgain, onFinish }) {
  // Simple (Settings → Accessibility) and reduced motion go straight to the card
  const calm = reduced() || readyFx() === 'simple'
  const [phase, setPhase] = useState(calm ? 'open' : 'drop')
  useEffect(() => {
    if (phase === 'open') return
    const t = [setTimeout(() => setPhase('shake'), 450), setTimeout(() => setPhase('burst'), 1350), setTimeout(() => setPhase('open'), 1900)]
    return () => t.forEach(clearTimeout)
  }, [])
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  const media = revealMedia(r, r.state, r.set)
  const next = nextSteps(r, r.state, media)
  const src = media?.file ? fileUrl(media.file) : media?.url
  return (
    <div className={`loot ${phase} ${calm ? 'calm' : ''}`} role="dialog" aria-modal="true" aria-label={`${r.name} is ready`} onPointerDown={(e) => e.target === e.currentTarget && phase === 'open' && onClose()}>
      <div className="loot-rays" aria-hidden="true" />
      <div className="loot-stage">
        <div className="loot-crate" aria-hidden="true">
          <span className="loot-lid" />
          <span className="loot-box">
            <CrateIcon />
          </span>
        </div>
        <div className="loot-card">
          <span className="mono loot-kicker">{readyWords(r)}</span>
          <div className={`loot-media ${media?.kind === 'audio' ? 'audio' : ''}`}>
            {src ? media.kind === 'image' ? <img src={src} alt="" /> : media.kind === 'audio' ? <audio src={src} controls autoPlay /> : <video src={src} muted autoPlay loop playsInline /> : <span className="mono dim">Open it to see</span>}
          </div>
          <h2 className="loot-name">{r.name}</h2>
          {media?.more > 0 && <span className="small dim">and {media.more} more inside</span>}
          {r.state?.note && <span className="small dim">{r.state.note}</span>}
          <div className="loot-actions">
            <button className="btn btn-small" onClick={onClose}>
              Later
            </button>
            {next.again && (
              <button className="btn btn-small" onClick={onAgain} title="The same again with a new seed">
                ↻ Again
              </button>
            )}
            {next.finish && (
              <button className="btn btn-small" onClick={() => onFinish(media)} title={`Finish take ${media.candidate} at full size with your usual enhancer`}>
                Finish take {media.candidate}
              </button>
            )}
            <button className="btn btn-small btn-primary" onClick={onGo} autoFocus>
              Open it
            </button>
          </div>
        </div>
      </div>
      <div className="loot-sparks" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} style={{ '--a': `${(360 / 14) * i}deg`, '--d': `${120 + (i % 4) * 40}px` }} />
        ))}
      </div>
    </div>
  )
}

// The tray: everything rendering and ready, across every tool, in one place. A pill in the corner; open, a list with
// each render's progress, Open, Stop and a way to take finished ones off the list.
function RenderTray({ queue, setQueue, notify, renders, onOpen, onCancel, onDismiss }) {
  const [open, setOpen] = useState(false)
  // the Dashboard's Waiting for you opens it (Open the list, Open the tray)
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('iv:open-tray', show)
    return () => window.removeEventListener('iv:open-tray', show)
  }, [])
  const box = useRef(null)
  // open, it closes with ×, Escape, a click anywhere else, or by opening a render from it
  useEffect(() => {
    if (!open) return
    const key = (e) => e.key === 'Escape' && setOpen(false)
    // a click on the tray's own How it works tour (Tour.jsx) isn't a click away
    const away = (e) => box.current && !box.current.contains(e.target) && !e.target.closest?.('.tour') && setOpen(false)
    window.addEventListener('keydown', key)
    document.addEventListener('pointerdown', away)
    return () => (window.removeEventListener('keydown', key), document.removeEventListener('pointerdown', away))
  }, [open])
  const running = renders.filter(isRunning)
  const ready = renders.filter((r) => r.state.stage === 'done')
  // the queue's own runs, and Finals (the overnight list, GitHub #86), shown apart
  const now = { ...queue, items: queue.items.filter((i) => !isFinal(i)) }
  const finals = queue.items.filter(isFinal)
  const lined = now.items.filter((i) => ['needs_ok', 'waiting'].includes(i.status)).length
  const tonight = finals.filter((i) => ['needs_ok', 'waiting'].includes(i.status)).length
  if (!renders.length && !queue.items.length) return null
  const canStop = (r) => isRunning(r) && (r.kind === 'image' || r.kind === 'video' || r.kind === 'jobs')
  const words = (s) => (s.stage === 'done' ? 'Ready' : s.stage === 'failed' ? 'Stopped' : s.stage === 'finishing' ? `Finishing${s.pct ? ` · ${s.pct}%` : ''}` : s.stage === 'running' ? `${s.count > 1 ? `${s.done} of ${s.count} · ` : ''}${s.pct ? `${s.pct}%` : 'Rendering'}` : `Waiting${s.position ? ` · ${s.position} in line` : ''}`)
  return (
    <div className={`render-tray ${open ? 'open' : ''}`} ref={box}>
      {open && (
        <div className="render-tray-list" role="list" aria-label="Your renders">
          <div className="render-tray-head mono small">
            <span>{queue.items.length ? 'Queue and renders' : 'Renders'}</span>
            <span className="spacer" />
            {ready.length > 0 && (
              <button className="link-btn mono small" onClick={() => ready.forEach(onDismiss)}>
                Clear finished
              </button>
            )}
            <Help page="tray" compact />
            <button className="lora-chip-x render-tray-close" aria-label="Close the list" title="Close (Esc)" onClick={() => setOpen(false)}>
              ×
            </button>
          </div>
          {now.items.length > 0 && <QueueList queue={now} setQueue={setQueue} notify={notify} />}
          {finals.length > 0 && <FinalsList items={finals} state={queue.finals || {}} setQueue={setQueue} notify={notify} />}
          {renders.length > 0 && queue.items.length > 0 && <div className="render-tray-head mono small">Renders</div>}
          {renders.map((r) => (
            <div key={r.key} className={`render-tray-row ${r.state.stage}`} role="listitem">
              <div className="render-tray-text">
                <span className="render-tray-name" title={r.name}>
                  {r.name}
                </span>
                <span className={`tray-tag ${stageTone(r.state.stage)}`}>{words(r.state)}</span>
                {isRunning(r) && (
                  <span className="render-tray-bar">
                    <span style={{ width: `${Math.max(4, r.state.pct || 0)}%` }} />
                  </span>
                )}
              </div>
              <div className="render-tray-actions">
                {r.state.stage !== 'failed' && (
                  <button className="btn btn-small" onClick={() => (setOpen(false), onOpen(r))}>
                    {r.state.stage === 'done' ? 'Open' : 'Watch'}
                  </button>
                )}
                {canStop(r) && (
                  <button className="link-btn mono small" onClick={() => onCancel(r)}>
                    Stop
                  </button>
                )}
                {!isRunning(r) && (
                  <button className="lora-chip-x" aria-label={`Take ${r.name} off the list`} onClick={() => onDismiss(r)}>
                    ×
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <button className={`render-tray-pill mono ${running.length ? 'busy' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)} title="Everything rendering and ready">
        <span className="render-tray-dot" />
        {running.length ? `${running.length} rendering` : ''}
        {running.length && ready.length ? ' · ' : ''}
        {ready.length ? `${ready.length} ready` : ''}
        {!running.length && !ready.length && renders.length ? `${renders.length} stopped` : ''}
        {lined ? `${renders.length ? ' · ' : ''}${lined} queued` : ''}
        {tonight ? `${renders.length || lined ? ' · ' : ''}${tonight} for tonight` : ''}
        {!renders.length && !lined && !tonight ? `${queue.items.length} in the queue` : ''}
      </button>
    </div>
  )
}

// The queue in the tray: each lane with what runs and waits there, every run with its model, where it runs, its own
// price and where it stands, and Start all for the paid ones (one confirm, each money apart: queuemath.js confirmPlan)
function QueueList({ queue, setQueue, notify }) {
  const q = window.ivstudio.runQueue
  // MiniMax H3's terms box (H3Terms.jsx) holds the first H3 run until it's answered; its row says so
  const [termsAsking, setTermsAsking] = useState(false)
  useEffect(() => {
    const t = window.ivstudio.terms
    if (!t) return
    t.state?.().then((s) => setTermsAsking(!!s?.asking), () => {})
    const offAsk = t.onAsk?.(() => setTermsAsking(true))
    const offChanged = t.onChanged?.((s) => setTermsAsking(!!s?.asking))
    return () => (offAsk?.(), offChanged?.())
  }, [])
  const ctx = { termsAsking }
  const act = (p) => p.then(setQueue, (err) => notify?.(err.message))
  const needOk = queue.items.filter((i) => i.status === 'needs_ok')
  const finished = queue.items.filter((i) => ['done', 'failed', 'unsure'].includes(i.status))
  async function startAll() {
    const balances = {}
    if (needOk.some((i) => i.lane === 'comfyui')) {
      const a = await window.ivstudio.account.state().catch(() => null)
      if (Number.isFinite(a?.balance?.usd)) balances.comfyUsd = a.balance.usd
    }
    if (needOk.some((i) => i.lane === 'hf-plan')) {
      const p = await window.ivstudio.settings.higgsfieldPlan().catch(() => null)
      if (Number.isFinite(p?.credits)) balances.hfCredits = p.credits
    }
    const plan = confirmPlan(queue.items, balances)
    if (!plan.details.length) return
    const yes = await ask({ kicker: 'Paid runs', title: plan.title, message: plan.message, details: plan.details, confirm: plan.confirm, cancel: plan.approve.length ? 'Cancel' : 'Close' })
    if (yes && plan.approve.length) act(q.approve(plan.approve))
  }
  return (
    <div className="render-tray-queue">
      <div className="render-tray-head mono small">
        <span>Queue</span>
        <span className="spacer" />
        {finished.length > 0 && (
          <button className="link-btn mono small" onClick={() => act(q.clear())}>
            Clear finished
          </button>
        )}
      </div>
      {needOk.length > 0 && (
        <div className="render-tray-queue-ok">
          <span className="small">
            {needOk.length} paid run{needOk.length === 1 ? '' : 's'} waiting for your OK
          </span>
          <button className="btn btn-small btn-primary" onClick={startAll}>
            Start all
          </button>
        </div>
      )}
      {Object.keys(LANES).map((lane) => {
        const items = queue.items.filter((i) => i.lane === lane)
        if (!items.length) return null
        const info = queue.lanes?.[lane] || {}
        const going = items.filter((i) => ['sending', 'sent'].includes(i.status)).length
        const waiting = items.filter((i) => ['needs_ok', 'waiting'].includes(i.status)).length
        return (
          <div key={lane} className="render-tray-lane" role="list" aria-label={LANES[lane].name}>
            <div className="render-tray-lane-head mono small">
              <span>{LANES[lane].name}</span>
              <span className="dim">{[going && `${going} started`, waiting && `${waiting} waiting`].filter(Boolean).join(' · ')}</span>
            </div>
            {info.held && (
              <div className="render-tray-held small">
                <span>{info.held}</span>
                <button className="link-btn mono small" onClick={() => act(q.resume(lane))}>
                  Try again
                </button>
              </div>
            )}
            {items.map((it) => {
              const lined = ['needs_ok', 'waiting'].includes(it.status)
              return (
                <div key={it.id} className={`render-tray-row queue-${it.status}`} role="listitem">
                  <div className="render-tray-text">
                    <span className="render-tray-name" title={it.label}>
                      {it.label}
                    </span>
                    <span className="mono small dim">
                      {modelWords(it)} · {whereWords(it)} · {priceWords(it)}
                    </span>
                    <span className={`tray-tag render-tray-status ${statusTone(it, ctx)}`}>{statusWords(it, ctx)}</span>
                  </div>
                  <div className="render-tray-actions">
                    {lined && (
                      <>
                        <button className="lora-chip-x" aria-label={`Move ${it.label} up`} title="Earlier" onClick={() => act(q.move(it.id, -1))}>
                          ↑
                        </button>
                        <button className="lora-chip-x" aria-label={`Move ${it.label} down`} title="Later" onClick={() => act(q.move(it.id, 1))}>
                          ↓
                        </button>
                      </>
                    )}
                    {!['sending', 'sent'].includes(it.status) && (
                      <button className="lora-chip-x" aria-label={`Take ${it.label} off the queue`} title="Off the queue (nothing is spent)" onClick={() => act(q.remove(it.id))}>
                        ×
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

// Finals in the tray (GitHub #86): what waits for tonight, the start time, Start now and Pause, and each final with
// what it will do, its price and where it stands. Drafts keep running the moment they're made; Finals go one at a time
// only while ComfyUI has nothing else to do. A paid final runs only with its own OK (OK it here after a restart).
function FinalsList({ items, state, setQueue, notify }) {
  const q = window.ivstudio.runQueue
  const act = (p) => p.then(setQueue, (err) => notify?.(err.message))
  const [at, setAt] = useState(state.at || '01:00')
  useEffect(() => setAt(state.at || '01:00'), [state.at])
  const waiting = items.filter((i) => i.status === 'waiting').length
  const running = !!state.run && !state.run.paused
  const finished = items.filter((i) => ['done', 'failed', 'unsure'].includes(i.status))
  async function okOne(it) {
    try {
      const price = await window.ivstudio.render.priceFinish({ jobId: it.input.jobId, way: 'seedance' })
      const spend = await confirmSpend(price, { what: `take ${it.input.candidate || 1} at 1080p, tonight` })
      if (spend) act(q.approve([{ id: it.id, spend }]))
    } catch (err) {
      notify?.(err.message)
    }
  }
  return (
    <div className="render-tray-queue render-tray-finals" role="list" aria-label="Finals">
      <div className="render-tray-head mono small">
        <span>Finals</span>
        <span className="spacer" />
        {finished.length > 0 && !running && (
          <button className="link-btn mono small" onClick={() => finished.forEach((it) => act(q.remove(it.id)))}>
            Clear finished
          </button>
        )}
      </div>
      <div className="render-tray-finals-bar small">
        <span className="dim">{finalsWords(state, items)}</span>
        <label className="finals-at">
          <input type="checkbox" checked={!!state.on} onChange={(e) => act(q.finalsSet({ on: e.target.checked, at }))} />
          <span>Run at</span>
          <input type="time" value={at} aria-label="Finals start time" onChange={(e) => setAt(e.target.value)} onBlur={() => at !== state.at && act(q.finalsSet({ at }))} />
        </label>
        {running ? (
          <button className="btn btn-small" onClick={() => act(q.finalsPause())}>
            Pause
          </button>
        ) : (
          <button className="btn btn-small btn-primary" disabled={!waiting} onClick={() => act(q.finalsStart())} title="Start the finals now. Drafts you make meanwhile still go first.">
            Start now
          </button>
        )}
      </div>
      {state.lastRun && !running && <div className="render-tray-held small">{state.lastRun.text}</div>}
      {items.map((it) => {
        const lined = ['needs_ok', 'waiting'].includes(it.status)
        return (
          <div key={it.id} className={`render-tray-row queue-${it.status}`} role="listitem">
            <div className="render-tray-text">
              <span className="render-tray-name" title={it.label}>
                {it.label}
              </span>
              <span className="mono small dim">
                {finalWords(it)} · {priceWords(it)}
              </span>
              <span className={`tray-tag render-tray-status ${statusTone(it)}`}>{finalStatusWords(it, state)}</span>
              {it.status === 'failed' && it.error && <span className="small">{it.error}</span>}
              {it.note && it.status !== 'done' && <span className="small dim">{it.note}</span>}
            </div>
            <div className="render-tray-actions">
              {it.status === 'needs_ok' && it.kind === 'finish' && (
                <button className="btn btn-small" onClick={() => okOne(it)}>
                  OK for tonight
                </button>
              )}
              {it.status === 'failed' && (
                <button className="btn btn-small" title="Back on Finals for the next run" onClick={() => act(q.finalAgain(it.id))}>
                  Try again
                </button>
              )}
              {lined && (
                <>
                  <button className="lora-chip-x" aria-label={`Move ${it.label} up`} title="Earlier" onClick={() => act(q.move(it.id, -1))}>
                    ↑
                  </button>
                  <button className="lora-chip-x" aria-label={`Move ${it.label} down`} title="Later" onClick={() => act(q.move(it.id, 1))}>
                    ↓
                  </button>
                </>
              )}
              {!['sending', 'sent'].includes(it.status) && (
                <button className="lora-chip-x" aria-label={`Take ${it.label} off Finals`} title="Off Finals (nothing is spent)" onClick={() => act(q.remove(it.id))}>
                  ×
                </button>
              )}
            </div>
          </div>
        )
      })}
      {!state.on && !running && waiting > 0 && <div className="small dim render-tray-finals-tip">Tick Run at for tonight ({clockWords(at)}), or press Start now. Finals run only while IV Studio is open.</div>}
    </div>
  )
}

function CrateIcon() {
  // a crate with the IV eye on its front
  return (
    <svg viewBox="0 0 48 40" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="4" y="10" width="40" height="27" rx="2" />
      <path d="M4 18h40M17 10v27M31 10v27" opacity="0.35" />
      <path d="M2 6h44v6H2z" />
      <path d="M13 26s4-5 11-5 11 5 11 5-4 5-11 5-11-5-11-5z" />
      <circle cx="24" cy="26" r="2.4" fill="currentColor" stroke="none" />
    </svg>
  )
}
