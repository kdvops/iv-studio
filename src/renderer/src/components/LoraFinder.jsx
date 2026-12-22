import { useEffect, useRef, useState } from 'react'
import MicButton from './MicButton'
import Loading from './Loading'
import { Details, LoraInfo, LoraThumb, useYours } from './Loras'
import './lorafinder.css'

// Find LoRAs with AI (service/lorafinder.js): say what you're after, or use what you're making in Create, and your own
// prompt writer plans the search, IV Studio looks through your LoRAs, Civitai and Hugging Face, and the writer ranks
// what it found with a line on why each fits. Opened from the LoRAs page and from the LoRA trays on Create and
// Create -> Image. onAdd({ name, words, title, family, strength }) puts an installed LoRA in the tray.
const F = () => window.ivstudio.lorafind
const L = () => window.ivstudio.loras
const MB = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b < 1024 ** 2 ? 'under 1 MB' : `${Math.round(b / 1024 ** 2)} MB`)
const K = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n))
const SOURCE = { yours: 'On this PC', recommended: 'Recommended', civitai: 'Civitai', hf: 'Hugging Face' }
const KIND = { style: 'Style', character: 'Character', concept: 'Concept', motion: 'Motion', lighting: 'Lighting', camera: 'Camera', other: 'Anything that fits' }
const STEP = { plan: 'Planning the search', search: 'Searching', rank: 'Picking the best ones' }
// "Use the local writer instead of Context IR" is asked once per run of the app
let contextIrOk = false

// Settings → Prompt writer: open Settings, then its Prompt writer card once it's on screen
export function openWriterSettings(go) {
  go?.('settings')
  let tries = 0
  const t = setInterval(() => {
    const el = document.getElementById('set-writer')
    if (el || ++tries > 30) {
      clearInterval(t)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      // the cards above it load their own state and grow, which can push it away again: settle it while that happens
      for (const ms of [700, 1600]) setTimeout(() => {
        const r = el?.getBoundingClientRect()
        if (r && (r.top > innerHeight * 0.5 || r.bottom < 0)) el.scrollIntoView({ block: 'start' })
      }, ms)
    }
  }, 100)
}

function ResultCard({ c, status, addLabel, onAdd, onInfo, onDownloaded, notify, go }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [lora, setLora] = useState(c.lora)
  const [pct, setPct] = useState(null)
  useEffect(() => {
    if (!busy || !c.versionId) return
    return L().onProgress((u) => u.versionId === c.versionId && u.total && setPct(Math.floor((u.received / u.total) * 100)))
  }, [busy])
  useEffect(() => {
    if (!busy || !c.recId) return
    return L().onRecommended((u) => {
      if (u.id !== c.recId) return
      if (u.total) setPct(Math.floor((u.received / u.total) * 100))
      if (u.status === 'error') (setBusy(false), notify?.(u.error))
      if (u.status === 'done') L().recommended().then((d) => (setLora(d.onDisk[c.recId] || null), setBusy(false), onDownloaded?.()), () => setBusy(false))
    })
  }, [busy])
  const have = !!lora
  async function download() {
    setAsking(false)
    setBusy(true)
    setPct(0)
    try {
      if (c.source === 'recommended') return void (await L().recommendedDownload(c.recId))
      const r = await L().download({ modelId: c.modelId, versionId: c.versionId })
      setLora(r.lora)
      onDownloaded?.()
    } catch (err) {
      notify?.(err.message)
    }
    if (c.source !== 'recommended') setBusy(false)
  }
  const canDownload = !have && c.size && (c.source === 'recommended' || (c.source === 'civitai' && c.versionId))
  const add = () => onAdd({ name: lora, words: c.triggers, title: c.name, family: c.family, strength: c.strength })
  return (
    <article className={`lf-card ${have ? 'have' : ''}`} data-source={c.source}>
      <LoraThumb className="lf-thumb" preview={c.preview} label={c.name} mature={c.mature} />
      <div className="lf-body">
        <div className="lf-top">
          <span className={`lf-source mono small ${c.source}`}>{have && c.source !== 'yours' ? 'On this PC' : SOURCE[c.source]}</span>
          {c.creator && <span className="small dim lf-creator">by {c.creator}</span>}
        </div>
        <h3 className="lf-name" title={c.name}>
          {c.name}
        </h3>
        {c.why && <p className="lf-why small">{c.why}</p>}
        {c.triggers?.length > 0 && (
          <div className="lora-words lf-words">
            <span className="mono small dim">Trigger</span>
            {c.triggers.slice(0, 4).map((w) => (
              <span key={w} className="lora-word mono">
                {w}
              </span>
            ))}
          </div>
        )}
        <p className="mono small dim lf-facts">
          {[c.baseModel && `Fits ${c.baseModel}`, c.size ? MB(c.size) : c.source === 'hf' ? 'Size on its page' : null, c.downloads ? `↓ ${K(c.downloads)}` : null].filter(Boolean).join(' · ')}
        </p>
        {asking ? (
          <div className="lf-ask" role="group" aria-label="Download">
            <p className="small">
              Download <b>{c.name}</b> ({MB(c.size)}) into ComfyUI’s loras folder?
            </p>
            <div className="lf-buttons">
              <button className="btn btn-small btn-primary" onClick={download}>
                Download · {MB(c.size)}
              </button>
              <button className="btn btn-small" onClick={() => setAsking(false)}>
                Not now
              </button>
            </div>
          </div>
        ) : (
          <div className="lf-buttons">
            {have && onAdd && (
              <button className="btn btn-small btn-primary" onClick={add}>
                {addLabel}
              </button>
            )}
            {busy ? (
              <span className="mono small">{pct ? `${pct}%` : 'Starting…'}</span>
            ) : canDownload ? (
              c.source === 'civitai' && !status?.hasKey ? (
                <button className="link-btn small" onClick={() => go?.('settings')} title="Downloading from Civitai needs your own free Civitai API key">
                  Add a Civitai key to download
                </button>
              ) : (
                <button className="btn btn-small" onClick={() => setAsking(true)}>
                  Download · {MB(c.size)}
                </button>
              )
            ) : null}
            {c.source === 'hf' ? (
              <button className="btn btn-small" onClick={() => window.ivstudio.links.open(c.url)}>
                Open on Hugging Face ↗
              </button>
            ) : c.source === 'recommended' && !have ? (
              <button className="link-btn small" onClick={() => window.ivstudio.links.open(c.url)}>
                Info ↗
              </button>
            ) : (
              <button className="link-btn small" onClick={() => onInfo({ ...c, lora })}>
                Info
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

// lockFamily: opened from a tray, so the model is the tray's and can't be changed here
export default function LoraFinder({ family: given = 'h3', lockFamily = false, context = '', onAdd, addLabel = 'Add to tray', onClose, go, notify }) {
  const [meta, setMeta] = useState(null)
  const [status, setStatus] = useState(null)
  const [family, setFamily] = useState(given)
  const hasContext = !!String(context || '').trim()
  const [useContext, setUseContext] = useState(hasContext)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(null) // { step, since }
  const [ask, setAsk] = useState(null)
  const [answer, setAnswer] = useState(null)
  const [error, setError] = useState(null)
  const [info, setInfo] = useState(null)
  const [items, , reload] = useYours()
  const run = useRef(0)
  const box = useRef(null)
  useEffect(() => {
    L().meta().then(setMeta, () => {})
    F().status().then(setStatus, () => {})
    const off = F().onProgress((p) => p.runId === run.current && p.step !== 'done' && setBusy((b) => (b ? { ...b, step: p.step, words: p.words || b.words } : b)))
    const esc = (e) => e.key === 'Escape' && !info && onClose()
    window.addEventListener('keydown', esc)
    return () => (off(), window.removeEventListener('keydown', esc))
  }, [info])
  useEffect(() => {
    if (!useContext) box.current?.focus()
  }, [useContext])
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [!!busy])
  const fam = meta?.families?.find((f) => f.id === family)
  const request = useContext ? '' : text.trim()
  const ready = useContext ? hasContext : !!text.trim()

  async function find(useLocal = contextIrOk) {
    if (!ready || busy) return
    const id = ++run.current
    setAsk(null)
    setError(null)
    setAnswer(null)
    setBusy({ step: 'plan', since: Date.now() })
    try {
      const r = await F().find({ request: request || context, context: request ? context : '', family, runId: id, useLocal })
      if (id !== run.current) return
      if (r.ask) setAsk(r)
      else if (r.error) setError(r.error)
      else setAnswer(r)
    } catch (err) {
      if (id === run.current) setError({ kind: 'failed', message: err.message })
    } finally {
      if (id === run.current) setBusy(null)
    }
  }
  const secs = busy ? Math.max(0, Math.round((Date.now() - busy.since) / 1000)) : 0
  void tick
  // Context IR is never called here (paid, and it only writes H3 prompts): the free local writer stands in, asked first
  const writer = status?.engine === 'contextir' ? 'Your free local writer' : status?.writer || 'Your prompt writer'

  return (
    <div className="lora-picker-backdrop" onClick={onClose}>
      <div className="lora-picker lora-finder" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Find LoRAs with AI">
        <div className="lora-picker-head">
          <h2 className="lf-title">Find LoRAs with AI</h2>
          <label className="lf-model mono small">
            <span className="dim">For</span>
            {lockFamily ? (
              <span>{fam?.label || given}</span>
            ) : (
            <select value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Model">
              {(meta?.families || [{ id: given, label: given }]).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            )}
          </label>
          <button className="link-btn mono" onClick={onClose}>
            Close ×
          </button>
        </div>

        {status?.localOnly && <p className="notice lf-localonly">Local only is on in Incognito: online search is off, so this looks through the LoRAs on this PC{status.online ? ', and an online writer is swapped for a local one if you have one' : ''}.</p>}

        <div className="lf-ask-box">
          {hasContext && (
            <div className="segmented lf-from">
              <button className={useContext ? 'on' : ''} onClick={() => setUseContext(true)}>
                What I’m making
              </button>
              <button className={useContext ? '' : 'on'} onClick={() => setUseContext(false)}>
                Something else
              </button>
            </div>
          )}
          {useContext ? (
            <p className="lf-context small">
              <span className="mono small dim">From Create · </span>
              {String(context).trim().slice(0, 320)}
              {String(context).trim().length > 320 ? '…' : ''}
            </p>
          ) : (
            <div className="lf-input">
              <textarea
                ref={box}
                rows={2}
                value={text}
                placeholder="Say what you’re after: 80s anime look, rainy neon city, make her look like a claymation figure…"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), find())}
              />
              <MicButton />
            </div>
          )}
          <div className="lf-go">
            <button className="btn btn-primary" disabled={!ready || !!busy} onClick={() => find()}>
              {busy ? 'Finding…' : 'Find LoRAs'}
            </button>
            <span className="small dim">
              {writer} plans the search and picks the best {fam?.label || ''} LoRAs. Nothing downloads unless you click Download.
            </span>
          </div>
        </div>

        {busy && (
          <div className="lf-progress" aria-live="polite">
            <Loading small label={`${STEP[busy.step] || 'Working'}${busy.step === 'plan' ? ` with ${writer}` : busy.step === 'search' && busy.words?.length ? `: ${busy.words.join(', ')}` : ''}… ${secs}s`} />
          </div>
        )}

        {ask && (
          <div className="notice lf-notice" role="alert">
            <p>{ask.message}</p>
            <div className="lf-buttons">
              <button className="btn btn-small btn-primary" onClick={() => ((contextIrOk = true), find(true))}>
                Use the local writer
              </button>
              <button className="btn btn-small" onClick={() => (onClose(), openWriterSettings(go))}>
                Open Settings → Prompt writer
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="notice lf-notice" role="alert">
            <p>{error.message}</p>
            {error.detail && <p className="small dim">{error.detail}</p>}
            {error.kind === 'notset' && (
              <button className="btn btn-small" onClick={() => (onClose(), openWriterSettings(go))}>
                Open Settings → Prompt writer
              </button>
            )}
          </div>
        )}

        {answer && (
          <>
            {answer.plan && (
              <div className="lf-plan">
                <span className="mono small dim">The plan</span>
                {answer.plan.look && <p className="lf-look">{answer.plan.look}</p>}
                <div className="lora-words">
                  <span className="lora-pill">{KIND[answer.plan.kind] || 'Anything'}</span>
                  {answer.plan.words.map((w) => (
                    <span key={w} className="lora-word mono">
                      {w}
                    </span>
                  ))}
                  <span className="lora-pill ok">Fits {fam?.label || family}</span>
                </div>
              </div>
            )}
            {answer.notes?.map((n) => (
              <p key={n} className="small dim lf-note">
                {n}
              </p>
            ))}
            {answer.results.length ? (
              <>
                <p className="mono small dim lf-count">
                  {answer.ranked ? `${answer.results.length} picked for you, best first` : `${answer.results.length} found`} · looked through {answer.counts?.yours || 0} on this PC
                  {status?.localOnly ? '' : `, ${answer.counts?.civitai || 0} on Civitai and ${(answer.counts?.hf || 0) + (answer.counts?.recommended || 0)} on Hugging Face`}
                </p>
                <div className="lf-grid">
                  {answer.results.map((c) => (
                    <ResultCard key={c.key} c={c} status={status} addLabel={addLabel} onAdd={onAdd} onInfo={setInfo} onDownloaded={reload} notify={notify} go={go} />
                  ))}
                </div>
              </>
            ) : (
              <p className="dim">Nothing that fits {fam?.label || 'this model'} turned up. Try other words, or another model above.</p>
            )}
          </>
        )}
      </div>
      {info && (
        <div onClick={(e) => e.stopPropagation()}>
        {info.modelId && info.source !== 'hf' ? (
          <Details id={info.modelId} meta={meta} go={go} onClose={() => setInfo(null)} onUse={onAdd ? (l) => (setInfo(null), onAdd({ family, ...l })) : undefined} />
        ) : (
          <LoraInfo name={info.lora} info={items?.find((x) => x.name === info.lora)} go={go} notify={notify} onClose={() => setInfo(null)} onFound={reload} />
        )}
        </div>
      )}
    </div>
  )
}
