import { useEffect, useRef, useState } from 'react'
import { fileUrl } from './model'
import { ask } from '../Confirm'
import './FrameRepair.css'

const api = () => window.ivstudio
const center = { x: .5, y: .5 }
const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi))

function Sheet({ file, title, poses }) {
  const side = Math.ceil(Math.sqrt(poses))
  return <div className="fr-sheet">
    <span className="mono small dim">{title}</span>
    <div className="fr-tiles">
      <img src={fileUrl(file)} alt={title} />
      <div className="fr-labels" style={{ gridTemplateColumns: `repeat(${side}, 1fr)` }}>
        {Array.from({ length: side * side }, (_, i) => <span key={i} className={i < poses ? '' : 'unused'}>
          <b>{i < poses ? String.fromCharCode(65 + i) : 'Unused'}</b>
        </span>)}
      </div>
    </div>
  </div>
}

// who redraws the grid (framerepair.js ENGINES): ChatGPT Images through Codex, or Nano Banana 3 on the person's own
// Higgsfield plan, fal.ai key or Comfy credits, each listed only when set up
const ENGINE_LABEL = { codex: 'ChatGPT Images · Codex', hf: 'Nano Banana 3 · Higgsfield plan', fal: 'Nano Banana 3 · fal.ai key', comfy: 'Nano Banana 3 · Comfy credits' }
const ENGINE_HINT = { codex: 'One grid uses one image edit on your ChatGPT plan.', hf: 'Higgsfield quotes the price in plan credits before you confirm.', fal: 'Paid from your fal.ai key at fal’s price, shown before you confirm.', comfy: 'Paid from your Comfy credits at the node’s price, shown before you confirm.' }

export default function FrameRepair({ clip, file, time, onClose, onApply, engine: startEngine = 'codex' }) {
  const [info, setInfo] = useState(null)
  const [start, setStart] = useState(0)
  const [count, setCount] = useState(9)
  const [index, setIndex] = useState(0)
  const [size, setSize] = useState(100)
  const [points, setPoints] = useState(Array(9).fill(center))
  const [grid, setGrid] = useState('')
  const [picture, setPicture] = useState('')
  const [reference, setReference] = useState('')
  const [match, setMatch] = useState(true) // send the clean frame next to the damage too
  const [use, setUse] = useState([])
  const [prompt, setPrompt] = useState('')
  const [engine, setEngine] = useState(startEngine)
  const [engines, setEngines] = useState({ codex: true })
  const paid = engine !== 'codex'
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [job, setJob] = useState(null)
  const [scan, setScan] = useState(null)
  const [quick, setQuick] = useState(null)
  const [vision, setVision] = useState(null)
  const [scanError, setScanError] = useState('')
  const [reuse, setReuse] = useState(true)
  const [mapping, setMapping] = useState(null)
  const [whole, setWhole] = useState(true)
  const [choice, setChoice] = useState('')
  const [reviewType, setReviewType] = useState('all')

  useEffect(() => {
    api().frameRepair.engines?.().then(e => e && setEngines(e)).catch(() => {})
  }, [])
  async function scanFrames(data, mode) {
    const deep = mode === 'vision'
    const range = deep && !whole ? { start, count } : {}
    if (deep && whole && data.last - data.first > 30) {
      const ok = await ask({ title: 'Check faces and hands in the whole clip?',
        message: `Ollama will inspect ${quick.poses} poses on this computer. This can take several seconds per pose and use your GPU. Stop any time and keep the suggestions so far.`,
        confirm: 'Check whole clip' })
      if (!ok || !active.current) return
    }
    setScanError('')
    setScan({ mode, done: 0, total: 0 })
    try {
      let state = await api().frameRepair.scan(data.id, { mode, ...range })
      while (state.running && active.current) {
        setScan({ ...state, mode })
        await new Promise(resolve => setTimeout(resolve, 350))
        if (!active.current) return
        state = await api().frameRepair.progress(data.id)
      }
      if (!active.current) return
      if (deep) {
        setChoice('')
        setVision({ ...state, range })
        setReviewType('vision')
      } else if (!state.stopped && !state.error) setQuick(state)
      if (state.error) setScanError(state.error)
    } catch (err) {
      setScanError(err.message)
    } finally { setScan(null) }
  }

  function chooseHit(hit) {
    if (!hit) return
    setStart(hit.start)
    setCount(hit.count)
    setIndex(0)
    setPoints(Array(9).fill({ x: hit.x, y: hit.y }))
    setSize(hit.size)
    setChoice(hit.key)
    setError('')
    // Suggested language is local, editable, and never forwarded without confirmation.
    setPrompt(hit.kind === 'Face' ? 'Restore the missing or distorted facial features. Preserve the gaze, expression and lighting.' :
      hit.kind === 'Hand' ? 'Correct malformed fingers and joints. Preserve the hand position, grip and any objects.' :
        'Restore the lost detail and remove the sudden visual glitch. Preserve motion and lighting.')
  }
  const video = useRef(null)
  const active = useRef(false)

  useEffect(() => {
    let id, closed = false
    active.current = true
    api().frameRepair.open({ file, from: clip.in, to: clip.out }).then(data => {
      id = data.id
      if (closed) return api().frameRepair.close(id)
      const n = clamp(Math.floor(time * data.fps), data.first, data.last)
      setStart(n)
      setCount(Math.min(9, data.last - n + 1))
      setSize(Math.max(32, Math.round(Math.min(data.width, data.height) / 6) * 2))
      setInfo(data)
      scanFrames(data, 'quick')
    }).catch(err => !closed && setError(err.message))
    return () => {
      closed = true
      active.current = false
      if (id) api().frameRepair.close(id).catch(() => {})
    }
  }, [file, clip.in, clip.out, time])

  const frame = start + index
  function seek() {
    if (video.current?.readyState && info) video.current.currentTime = (frame + .5) / info.fps
  }
  useEffect(seek, [frame, info, grid])
  function moveStart(n) {
    setStart(n)
    setChoice('')
    setIndex(0)
    setCount(Math.min(count, info.last - n + 1))
    setError('')
  }
  function place(e) {
    const r = e.currentTarget.getBoundingClientRect()
    const point = { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }
    setPoints(old => old.map((p, i) => i >= index ? point : p))
  }
  async function task(label, work) {
    setError('')
    setBusy(label)
    try { await work() }
    catch (e) { setError(e.message) }
    finally { setBusy(''); setJob(null) }
  }
  function prepare() {
    task('Cropping on this computer…', async () => {
      const result = await api().frameRepair.prepare(info.id, { start, size, points: points.slice(0, count), autoReuse: reuse })
      setGrid(result.grid)
      setMapping(result)
      setUse(Array(count).fill(true))
    })
  }
  const provider = ENGINE_LABEL[engine]
  const beside = match ? mapping?.neighbour : null
  function redraw() {
    task(paid ? 'Checking current price…' : 'Waiting for confirmation…', async () => {
      const q = paid ? await api().frameRepair.quote(info.id, engine, 1 + (beside ? 1 : 0) + (reference ? 1 : 0)) : null
      const credits = q?.credits ?? null
      const usd = q?.usd ?? null
      const cost = q ? (q.credits != null ? `${q.credits} Higgsfield credits` : `${q.about ? 'about ' : ''}$${q.usd.toFixed(2)} on your ${engine === 'fal' ? 'fal.ai key' : 'Comfy credits'}`) : ''
      if (!active.current) return
      const yes = await ask({
        kicker: 'Frame repair', title: paid ? `Spend ${engine === 'hf' ? 'up to ' : ''}${cost}?` : 'Use one Codex image edit?',
        message: `Send the crop grid${beside ? `, the same patch of frame ${beside.frame + 1}` : ''}${reference ? ', your reference picture' : ''} and your instructions to ${provider}. ${paid ? (engine === 'hf' ? 'A higher quote stops the request.' : 'A higher price stops the request.') : 'This counts toward your ChatGPT plan usage.'} The full video stays here. The resulting grid is saved in your image gallery.`,
        confirm: paid ? `Redraw · ${credits != null ? `${credits} credits` : `$${usd.toFixed(2)}`}` : 'Send to Codex'
      })
      if (!yes || !active.current) return
      setBusy('Redrawing the grid…')
      let rec = await api().frameRepair.redraw(info.id, { grid, prompt, reference, neighbour: !!beside, engine, credits, usd })
      setJob(rec.id)
      while (active.current && !['success', 'error', 'cancelled'].includes(rec.status)) {
        await new Promise(resolve => setTimeout(resolve, 1300))
        if (!active.current) return
        rec = await api().images.get(rec.id)
      }
      if (rec.status !== 'success' || !rec.files?.[0]) throw new Error(rec.error || 'Redraw stopped.')
      setPicture(rec.files[0])
      setUse(Array(count).fill(true))
    })
  }
  function pick(set) {
    task('Choosing a picture…', async () => {
      const [path] = await api().files.pick('picture')
      if (path) set(path)
    })
  }
  const allHits = [...(vision?.results || []), ...(quick?.results || [])].map((h, i) => ({
    ...h, key: [h.kind, h.start, i].join('-'), type: h.kind === 'Face' || h.kind === 'Hand' ? 'vision' : 'quick'
  })).sort((a, b) => a.start - b.start)
  const hits = allHits.filter(h => reviewType === 'all' || h.type === reviewType)
  const poses = mapping?.representatives.length ?? count
  const selected = use.filter(Boolean).length
  const max = info && Math.min(info.width, info.height)
  const p = points[index]
  const percent = n => `${100 * n}%`
  const axis = (v, span) => percent(clamp(v - size / (2 * span), 0, 1 - size / span))
  const steps = Array.from({ length: count }, (_, i) => i)

  return <div className="modal-backdrop">
    <div className="modal frame-repair" role="dialog" aria-label="Repair frames" aria-modal="true">
      <div className="modal-head">
        <h2>Repair frames</h2>
        <span className="mono small dim">{picture ? '03 / Review' : grid ? '02 / Redraw' : '01 / Place patch'}</span>
        <span className="spacer" />
        {info && <span className="mono small dim">{info.width} × {info.height} · {info.fps.toFixed(2)} fps</span>}
      </div>
      {info && !grid && <section className="fr-detect" aria-label="Frame detection">
        <div className="fr-line">
          <strong>Check this clip</strong>
          <span className="small dim" role="status">{scan ?
            `${scan.mode === 'quick' ? 'Scanning locally' : 'Checking anatomy'} · ${scan.done} / ${scan.total || '…'}${scan.matches ? ' · ' + scan.matches + ' potential issues' : ''}` :
            quick ? `${quick.done} frames scanned locally` : 'Manual selection available'}</span>
          <span className="spacer" />
          {scan ? <button className="btn btn-small" onClick={() => api().frameRepair.stop(info.id).catch(e => setScanError(e.message))}>Stop scan</button> :
            quick ? <>
              <select aria-label="Vision range" value={whole ? 'all' : 'here'} disabled={!!busy} onChange={e => setWhole(e.target.value === 'all')}>
                <option value="here">Selected frames</option><option value="all">Whole clip</option>
              </select>
              <button className="btn btn-small" disabled={!!busy} onClick={() => scanFrames(info, 'vision')}>Check faces &amp; hands</button>
            </> : <button className="btn btn-small" onClick={() => scanFrames(info, 'quick')}>Scan again</button>}
        </div>
        {scan && <progress value={scan.done} max={scan.total || 1} />}
        {quick && !scan && <>
          <div className="fr-line">
            <select aria-label="Issue type" value={reviewType} onChange={e => { setReviewType(e.target.value); setChoice('') }}>
              <option value="all">All suggestions ({allHits.length})</option>
              <option value="quick">Flicker &amp; detail ({quick.results.length})</option>
              {vision && <option value="vision">Faces &amp; hands ({vision.results.length})</option>}
            </select>
            <select aria-label="Suggested repair" value={choice} disabled={!hits.length || !!busy} onChange={e => chooseHit(hits.find(h => h.key === e.target.value))}>
              <option value="">{hits.length ? 'Jump to a possible issue…' : 'No suggestions in this scan'}</option>
              {hits.map(hit => <option key={hit.key} value={hit.key}>{hit.kind} · {hit.start + 1}{hit.count > 1 ? '–' + (hit.start + hit.count) : ''} · {(hit.start / info.fps).toFixed(2)}s</option>)}
            </select>
            <button className="btn btn-small" disabled={!hits.length || !!busy} onClick={() => chooseHit(hits[(hits.findIndex(h => h.key === choice) + 1) % hits.length])}>Next issue</button>
          </div>
          <div className="small dim">{hits.find(h => h.key === choice)?.reason ||
            (vision && reviewType === 'vision' ? `${vision.stopped ? 'Stopped after' : 'Checked'} ${vision.done} of ${vision.total} poses in ${vision.range.count ? 'frames ' + (vision.range.start + 1) + '–' + (vision.range.start + vision.range.count) : 'the clip'}. Check suggestions before applying.` :
            'Quick scan flags sudden changes, including flashes. Use a local Ollama vision model to inspect faces and hands.')}</div>
        </>}
        {scanError && <div role="alert">{scanError}</div>}
      </section>}
      {info && !grid && <div className="fr-columns">
        <div className="fr-stage">
          <div className="fr-shot" style={{ aspectRatio: `${info.width}/${info.height}`, width: `min(100%, ${49 * info.width / info.height}vh)` }}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); place(e) }}
            onPointerMove={e => e.currentTarget.hasPointerCapture(e.pointerId) && place(e)}>
            <video ref={video} src={fileUrl(file)} onLoadedMetadata={seek} preload="auto" muted onError={() => setError('This video cannot be previewed. Try an H.264 MP4.')} />
            <span style={{ left: axis(p.x, info.width), top: axis(p.y, info.height), width: percent(size / info.width), height: percent(size / info.height) }} />
          </div>
        </div>
        <fieldset disabled={!!busy || scan?.mode === 'vision'}>
          <label className="fr-number">First source frame
            <input aria-label="Source frame number" type="number" min={info.first + 1} max={info.last + 1}
              key={start} defaultValue={start + 1} onBlur={e => {
                const n = clamp(Math.round(Number(e.target.value)) - 1, info.first, info.last)
                if (e.target.value && n !== start) moveStart(n)
                else e.target.value = start + 1
              }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <input type="range" min={info.first} max={info.last} value={start} onChange={e => moveStart(+e.target.value)} />
          </label>
          <label>Frames to repair
            <select value={count} onChange={e => { setCount(+e.target.value); setIndex(0) }}>
              {Array.from({ length: Math.min(9, info.last - start + 1) }, (_, i) => <option key={i}>{i + 1}</option>)}
            </select>
          </label>
          <label>Patch width · {size} px<input type="range" min="32" max={max} step="2" value={size} onChange={e => setSize(+e.target.value)} /></label>
          <div className="small dim">Click the damaged area. Step through these frames and reposition the box as the subject moves. Each change carries forward.</div>
          <div className="fr-steps">{steps.map(i => <button key={i} aria-pressed={i === index} onClick={() => setIndex(i)}>{start + i + 1}</button>)}</div>
          <label className="fr-toggle"><input type="checkbox" checked={reuse} onChange={e => setReuse(e.target.checked)} />Reuse matching poses automatically</label>
        </fieldset>
      </div>}
      {grid && <div className="fr-map">
        <strong>{count} {count === 1 ? 'frame' : 'frames'} · {poses} {poses === 1 ? 'pose' : 'poses'}</strong>
        {mapping.representatives.map((i, cell) => {
          const a = start + mapping.cells.indexOf(cell) + 1
          const b = start + mapping.cells.lastIndexOf(cell) + 1
          return <span className="mono small" key={cell}>{String.fromCharCode(65 + cell)} · {a}{a !== b ? '–' + b : ''}</span>
        })}
        {poses < count && <small>One grid covers all poses. Go back to turn reuse off.</small>}
      </div>}
      {grid && <div className="fr-columns">
        <Sheet title="Original patches" file={grid} poses={poses} />
        {picture ? <Sheet title="Redraw · check alignment" file={picture} poses={poses} /> :
          <fieldset disabled={!!busy}>
            <label>Image editor<select disabled={info.localOnly} value={engine} onChange={e => setEngine(e.target.value)}>
              {Object.keys(ENGINE_LABEL).filter(k => engines[k] || k === engine).map(k => <option key={k} value={k}>{ENGINE_LABEL[k]}</option>)}
            </select></label>
            <label>What needs fixing?<textarea rows={3} value={prompt} placeholder="Restore the missing eyes. Keep the gaze and motion blur." onChange={e => setPrompt(e.target.value)} /></label>
            {mapping?.neighbour ? <label className="fr-beside">
              <img src={fileUrl(mapping.neighbour.file)} alt={`The same patch in frame ${mapping.neighbour.frame + 1}`} />
              <span><b>Match frame {mapping.neighbour.frame + 1}</b><small>The clean frame just {mapping.neighbour.side}. It’s sent too, so the redraw copies its look.</small></span>
              <input type="checkbox" checked={match} onChange={e => setMatch(e.target.checked)} />
            </label> : <span className="small dim">No clean frame of this shot next to these. A reference picture helps the redraw match.</span>}
            <button className="btn btn-small" onClick={() => reference ? setReference('') : pick(setReference)}>{reference ? 'Remove reference · ' + reference.split(/[\\/]/).pop() : 'Add a reference picture'}</button>
            <span className="small dim">{info.localOnly ? 'Local only is on. Import a completed grid below.' : ENGINE_HINT[engine]} {poses < Math.ceil(Math.sqrt(poses)) ** 2 && 'Repeated cells at the end are ignored.'}</span>
            <button className="link-btn small" onClick={() => pick(setPicture)}>Load a completed grid from disk</button>
          </fieldset>}
      </div>}
      {picture && <div className="fr-steps"><span className="small">Apply highlighted frames only</span>{steps.map(i => <button key={i} disabled={!!busy} aria-pressed={use[i]} onClick={() => setUse(use.map((b, k) => k === i ? !b : b))}>{start + i + 1} · {String.fromCharCode(65 + mapping.cells[i])}</button>)}</div>}
      {error && <div role="alert">{error}</div>}
      <div className="modal-foot">
        <button className="btn btn-small" disabled={!!busy} onClick={onClose}>Close</button>
        {grid && <button className="btn btn-small" disabled={!!busy} onClick={() => { setError(''); picture ? setPicture('') : setGrid('') }}>Back</button>}
        <span className="spacer" />
        {busy ? <><span role="status">{busy}</span>{job && <button className="btn btn-small" onClick={() => api().images.cancel(job).catch(e => setError(e.message))}>Stop</button>}</> :
          !grid ? <button className="btn btn-small btn-primary" disabled={!info || !!scan || (!!error && !video.current?.readyState)} onClick={prepare}>Preview grid</button> :
          !picture ? <button className="btn btn-small btn-primary" disabled={!prompt.trim() || info.localOnly} onClick={redraw}>{paid ? 'Check price & redraw' : 'Redraw grid'}</button> :
          <button className="btn btn-small btn-primary" disabled={!selected} onClick={() => task('Blending into a new copy…', async () => {
            const media = await api().frameRepair.apply(info.id, { picture, grid, use })
            if (active.current) onApply(media)
          })}>Apply {selected} {selected === 1 ? 'frame' : 'frames'}</button>}
      </div>
    </div>
  </div>
}
