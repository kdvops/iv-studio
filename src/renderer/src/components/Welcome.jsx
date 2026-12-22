import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { finishFor, previewFor, SPEED_IDS, SPEEDS } from '../../../service/speed'
import { createPortal } from 'react-dom'
import Hero from './Hero'
import GetComfy from './GetComfy'
import { StepHead } from './CreateKit'
import { startTour } from '../tours'
import { setSimpleWords, simpleWords } from '../words'
import { highContrast, setContrast } from '../a11y'
import { applyAccent } from '../accent'
import AccentPicker from './AccentPicker'
import { READY_FX } from '../renders'
import artNew from '../assets/welcome/level-new.webp'
import artSome from '../assets/welcome/level-some.webp'
import artLots from '../assets/welcome/level-lots.webp'
import { UsageAsk } from './Privacy'
import NewsletterBox from './NewsletterBox'
import { openStarter } from './Starters'
import { AgentRows, useAgentSetup } from './AgentSetup'
import { openH3Terms, useH3Terms } from './H3Terms'
import WizIcon from './WizIcons'

// The welcome wizard (Check my PC): opens on first launch, and again from Settings. It reads this computer
// (hardware:scan; nothing leaves the PC), says plainly what it can do, suggests a way of working (this PC, the
// cloud or both), the defaults for shots and the writer, and the models worth downloading, then applies what the
// person picked (hardware:apply). Each stage has its own banner art (assets/pages/pc-*.webp, drawn with Codex).
const STEPS = [
  ['hello', 'Welcome', 'How much you know'],
  ['you', 'Make it yours', 'Names and colour'],
  ['pc', 'Your PC', 'What it can do'],
  ['way', 'Your way', 'Where things render'],
  ['get', 'Downloads', 'What to get'],
  ['done', 'Ready', 'Off you go']
]
const ART = { hello: '', you: '', pc: 'pc-card', way: 'pc-path', get: 'pc-path', done: '' }
const GB = 1024 ** 3
const gbs = (b) => (b / GB >= 1000 ? `${(b / GB / 1024).toFixed(1)} TB` : `${b / GB >= 100 ? Math.round(b / GB) : (b / GB).toFixed(b / GB < 10 ? 1 : 0)} GB`)
const WRITERS = { claude: 'Claude', codex: 'ChatGPT', hermes: 'Hermes', local: 'Local (Ollama)' }

// small line icons, in the app's style
const Icon = ({ name }) => {
  const p = {
    gpu: <><rect x="3" y="7" width="18" height="10" rx="1" /><circle cx="9" cy="12" r="2.6" /><circle cx="16" cy="12" r="2.6" /><path d="M3 17v2M7 17v1.5M11 17v1.5M15 17v1.5" /></>,
    ram: <><rect x="3" y="8" width="18" height="8" rx="1" /><path d="M7 11h2M11 11h2M15 11h2M6 16v2M10 16v2M14 16v2M18 16v2" /></>,
    cpu: <><rect x="7" y="7" width="10" height="10" rx="1" /><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" /></>,
    disk: <><ellipse cx="12" cy="6.5" rx="7.5" ry="2.5" /><path d="M4.5 6.5v11c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-11M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5" /></>,
    writer: <><path d="M4 20l1-4L16 5l3 3L8 19l-4 1z" /><path d="M14 7l3 3" /></>,
    pc: <><rect x="3" y="4" width="18" height="12" rx="1" /><path d="M9 20h6M12 16v4" /></>,
    cloud: <path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z" />,
    both: <><rect x="2.5" y="8" width="11" height="8" rx="1" /><path d="M6 20h4M8 16v4" /><path d="M14.5 11h5.5a3 3 0 0 0 .4-6A4.4 4.4 0 0 0 12.6 6" /></>,
    check: <path d="M5 12.5l4.2 4.2L19 7" />
  }[name]
  return (
    <svg className="wel-icon" viewBox="0 0 24 24" aria-hidden="true">
      {p}
    </svg>
  )
}

const stepN = (id) => STEPS.findIndex(([s]) => s === id) + 1

const STATE_WORD = { great: 'Great', good: 'Good', ok: 'Fine', weak: 'Limited' }

export default function Welcome({ onClose, go, notify, first }) {
  const [step, setStep] = useState('hello')
  const [data, setData] = useState(null) // { scan, rec, promptEngine }
  const [error, setError] = useState(null)
  const [shown, setShown] = useState(0) // scan rows revealed so far
  const [way, setWay] = useState(null)
  const [prefs, setPrefs] = useState(null)
  const [writer, setWriter] = useState(null)
  const [pick, setPick] = useState(null) // model group ids to download
  const [packs, setPacks] = useState(true)
  const [started, setStarted] = useState(null) // what Download started
  const [comfyStarting, setComfyStarting] = useState(false)
  // how much they know about AI video and pictures, and Simple words (words.js), which follows the answer
  const [level, setLevel] = useState(null)
  const [simple, setSimple] = useState(simpleWords)
  const words = (on) => (setSimple(on), setSimpleWords(on))
  const [hc, setHc] = useState(highContrast)
  const contrast = (on) => (setHc(on), setContrast(on))
  // the accent colour (accent.js): shown at once, saved with the rest at the end
  const [accent, setAccent] = useState(() => document.documentElement.dataset.accent || 'red')
  const tint = (id) => (setAccent(id), applyAccent(id))
  // "When a render is ready" (renders.js READY_FX), saved with the rest of the setup
  const [fx, setFx] = useState('full')
  // you and your agent: names, and the app it runs on; saved with the rest at the end (Settings → You and your agent)
  const [names, setNames] = useState({ userName: '', agentName: '', chatEngine: '' })
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => setNames({ userName: s.userName || '', agentName: s.agentName || '', chatEngine: s.chatEngine || '' }), () => {})
  }, [])
  const named = { userName: names.userName.trim(), agentName: names.agentName.trim(), ...(names.chatEngine ? { chatEngine: names.chatEngine } : {}) }
  const knows = (id) => {
    setLevel(id)
    words(id === 'new')
    setTimeout(() => setStep('you'), 280)
  }
  const isNew = level === 'new'
  // anonymous usage counting (Privacy.jsx): off unless they say yes here; an earlier yes stays yes
  const [count, setCount] = useState(false)
  const countWas = useRef(null)
  useEffect(() => {
    window.ivstudio.usage.status().then((s) => ((countWas.current = s.choice), setCount(s.choice === 'on')), () => {})
  }, [])
  const body = useRef(null)
  const at = STEPS.findIndex(([id]) => id === step)
  // which way the steps move, so a step slides in from the right going on and from the left going back
  // (worked out once per step change, so later renders of the same step don't flip it and restart the slide)
  const lastAt = useRef(at)
  const dirRef = useRef('fwd')
  if (lastAt.current !== at) {
    dirRef.current = at > lastAt.current ? 'fwd' : 'back'
    lastAt.current = at
  }
  const dir = dirRef.current
  const stepRef = useRef(step)
  stepRef.current = step
  const skipRef = useRef(null) // Esc always runs the latest close (with the latest choices)

  async function scan() {
    setError(null)
    setShown(0)
    setData(null)
    try {
      const d = await window.ivstudio.hardware.scan()
      setData(d)
      setWay((w) => w || d.rec.tier.renderOn)
      setPrefs((p) => p || d.rec.prefs)
      setWriter((w) => w || d.rec.writer)
      setPick(d.rec.downloads.filter((g) => g.recommended).map((g) => g.id))
    } catch (e) {
      setError(e.message)
    }
  }
  // the checklist ticks over one row at a time once the scan is back
  const rows = useMemo(() => (data ? scanRows(data) : []), [data])
  useEffect(() => {
    if (!data || shown >= rows.length) return
    const t = setTimeout(() => setShown((n) => n + 1), 170)
    return () => clearTimeout(t)
  }, [data, shown, rows.length])
  useEffect(() => {
    if (step === 'pc' && !data && !error) scan()
    body.current?.scrollTo?.({ top: 0 })
  }, [step])
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && skipRef.current()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const rec = data?.rec
  // Claude Code and Codex: what the scan found, plus anything installed from the "Do you use..." card since
  const agents = useAgentSetup()
  const scanInstalls = data?.scan?.installs || {}
  const installs = { ...scanInstalls, claude: scanInstalls.claude || !!agents?.claude?.installed, codex: scanInstalls.codex || !!agents?.codex?.installed }
  const scanned = data && shown >= rows.length

  async function finish(target, cloudWizard = false) {
    try {
      await window.ivstudio.hardware.apply({ shotPrefs: prefs, promptEngine: writer !== data?.promptEngine ? writer : undefined, hardware: summaryOf(data), plainWords: simple, highContrast: hc, accent, readyFx: fx, ...named, ...(level ? { aiLevel: level } : {}) })
    } catch (e) {
      notify?.(e.message)
    }
    // the answer to "Help improve IV Studio?" is saved here, once they've seen the question
    if (countWas.current === null || (countWas.current === 'on') !== count) await window.ivstudio.usage.set(count).catch(() => {})
    window.dispatchEvent(new CustomEvent('iv:settings'))
    onClose()
    if (target === 'tour') setTimeout(() => startTour('full'), 400)
    else if (target) go(target)
    if (cloudWizard) window.dispatchEvent(new CustomEvent('iv:cloud-wizard'))
  }
  async function skip() {
    if (stepRef.current === 'done') return finish()
    try {
      await window.ivstudio.hardware.apply({ plainWords: simple, highContrast: hc, accent, readyFx: fx, ...named, ...(level ? { aiLevel: level } : {}) })
    } catch {}
    window.dispatchEvent(new CustomEvent('iv:settings'))
    onClose()
  }
  async function download() {
    const groups = rec.downloads.filter((g) => pick.includes(g.id) && !g.have)
    const ids = groups.flatMap((g) => g.missing)
    try {
      if (ids.length) await window.ivstudio.models.download(ids)
      if (packs) window.ivstudio.setup.installNodes().catch(() => {})
      setStarted({ groups: groups.map((g) => g.label), bytes: groups.reduce((s, g) => s + g.bytes, 0), packs })
    } catch (e) {
      notify?.(e.message)
    }
  }
  async function startComfy() {
    setComfyStarting(true)
    try {
      await window.ivstudio.comfy.start()
      await scan()
    } catch (e) {
      notify?.(e.message)
    }
    setComfyStarting(false)
  }

  skipRef.current = skip
  // A step whose sections don't all fit the window shows them a page at a time (as many as fit on each), so the
  // panel never has to scroll: Next and Back walk the pages first, then the steps.
  const stepBody = useRef(null)
  const [pages, setPages] = useState([[0]]) // section indexes on each page
  const [part, setPart] = useState(0)
  const fromEnd = useRef(false) // Back into a step: open on its last page
  const packedFor = useRef(step) // the step the pages were packed for: a new step opens on its first (or last) page
  const anchor = useRef(0) // the first section on the page being shown, so a repack keeps showing it
  const sizes = useRef(new WeakMap()) // each section's height as the last packing left it
  const watcher = useRef(null)
  const [, setFit] = useState(0) // bumped on resize or when a folded section opens, to pack the pages again
  useEffect(() => {
    const again = () => setFit((n) => n + 1)
    window.addEventListener('resize', again)
    document.addEventListener('toggle', again, true) // <details> opening or closing (toggle doesn't bubble)
    // once the step has slid in: mid-slide it hangs lower, so the first packing can leave it a list too short
    const settled = (e) => e.target === stepBody.current && again()
    document.addEventListener('animationend', settled)
    // a section that changes size by itself (its own data arriving): only a shown one whose height isn't the one
    // the last packing left it at, so the packing's own changes don't set it off again
    const watch = window.ResizeObserver && new ResizeObserver((all) => all.some(({ target: k }) => k.style.display !== 'none' && Math.abs(k.getBoundingClientRect().height - (sizes.current.get(k) ?? -1)) > 1) && again())
    watcher.current = watch
    return () => (window.removeEventListener('resize', again), document.removeEventListener('toggle', again, true), document.removeEventListener('animationend', settled), watch?.disconnect())
  }, [])
  useLayoutEffect(() => {
    const el = stepBody.current
    const scroller = body.current
    if (!el || !scroller) return
    const kids = [...el.children]
    const sections = kids.filter((k) => k.matches('.create-step')) // a section, or a folded one (Fold)
    // measured at full size: every section shown, the nice-to-haves back and the long lists at full length
    const optional = [...el.querySelectorAll('[data-optional]')]
    const fits = [...el.querySelectorAll('[data-fit]')].map((f) => [f, f.scrollTop])
    for (const k of kids) k.style.display = ''
    for (const o of optional) o.style.display = ''
    for (const [f] of fits) f.style.maxHeight = ''
    let packed = [kids.map((_, i) => i)]
    if (sections.length > 1 && sections.length === kids.length) {
      const pad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0
      // offsetTop, not the bounding box: the step slides in (wel-text-up), and mid-slide it sits lower
      const room = scroller.clientHeight - (el.offsetTop - scroller.offsetTop) - pad
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0
      packed = []
      let used = 0
      kids.forEach((k, i) => {
        const h = k.getBoundingClientRect().height
        if (packed.length && used + gap + h <= room) packed[packed.length - 1].push(i), (used += gap + h)
        else packed.push([i]), (used = h)
      })
    }
    const same = packed.length === pages.length && packed.every((p, i) => p.join() === pages[i].join())
    const fresh = packedFor.current !== step
    packedFor.current = step
    const held = packed.findIndex((p) => p.includes(anchor.current))
    const now = fresh ? (fromEnd.current ? packed.length - 1 : 0) : held >= 0 ? held : Math.min(part, packed.length - 1)
    fromEnd.current = false
    anchor.current = packed[now][0]
    kids.forEach((k, i) => (k.style.display = packed[now].includes(i) ? '' : 'none'))
    // still too tall for the window: a long list scrolls in its own box, then the nice-to-haves go, then the list
    // gets shorter still
    const over = () => scroller.scrollHeight - scroller.clientHeight
    const shrink = (least) => {
      for (const [f] of fits) if (over() > 0) f.style.maxHeight = `${Math.max(least, f.clientHeight - over())}px`
    }
    shrink(200)
    for (const o of optional) if (over() > 0) o.style.display = 'none'
    shrink(110)
    for (const [f, top] of fits) f.scrollTop = top
    for (const k of kids) sizes.current.set(k, k.getBoundingClientRect().height)
    watcher.current?.disconnect()
    for (const k of kids) watcher.current?.observe(k)
    if (!same) setPages(packed)
    if (now !== part) setPart(now)
  })
  const lastPart = part >= pages.length - 1
  const goStep = (id, end = false) => {
    fromEnd.current = end
    setStep(id)
  }
  const toPart = (n) => {
    anchor.current = pages[n][0]
    setPart(n)
  }
  const next = () => (lastPart ? goStep(STEPS[Math.min(STEPS.length - 1, at + 1)][0]) : toPart(part + 1))
  const back = () => (part > 0 ? toPart(part - 1) : goStep(STEPS[Math.max(0, at - 1)][0], true))
  const canNext = step !== 'pc' || scanned

  const titles = {
    hello: ['Welcome to IV Studio', 'One question first'],
    you: ['Make it yours', 'Your name, your helper and your colour'],
    pc: scanned ? ['Your PC', 'What this computer can do'] : ['Checking your PC', 'Nothing leaves this computer'],
    way: ['Your way of working', 'Where things render, and the defaults'],
    get: ['What to download', 'Models go into ComfyUI’s own folders'],
    done: ['You’re set', 'Change any of this later in Settings']
  }

  return createPortal(
    <div className="welcome" role="dialog" aria-modal="true" aria-label="Welcome to IV Studio">
      <div className="welcome-panel">
        <button className="welcome-skip link-btn mono" onClick={skip} title="Close the wizard (Esc). Open it again from Settings → Check my PC.">
          {step === 'done' ? 'Done' : first ? 'Skip for now' : 'Close'} ×
        </button>
        <div className="welcome-scroll" ref={body}>
          <div key={step} className="welcome-hero-wrap">
            <Hero art={step === 'pc' && !scanned ? 'pc-scan' : ART[step]} title={titles[step][0]} kicker={titles[step][1]} help={false} />
          </div>
          <ol className="wizard-steps welcome-steps" aria-label="Steps" style={{ '--steps': STEPS.length }}>
            {STEPS.map(([id, label, sub], i) => (
              <li key={id} className={`${step === id ? 'on' : ''} ${i <= at ? 'reached' : ''}`}>
                <button onClick={() => (i <= at || (level && i <= 2) || (scanned && i < STEPS.length - 1) ? setStep(id) : null)} aria-current={step === id ? 'step' : undefined} disabled={i > at && !(level && i <= 2) && !(scanned && i < STEPS.length - 1)}>
                  <span className="wizard-n">{i < at ? '✓' : i + 1}</span>
                  <span className="wizard-label">{label}</span>
                  <span className="wizard-sub dim small">{sub}</span>
                </button>
              </li>
            ))}
          </ol>

          <div className={`welcome-body wel-${dir}`} key={`b-${step}`} ref={stepBody}>
            {step === 'hello' && <Hello level={level} knows={knows} />}
            {step === 'you' && <MakeItYours isNew={isNew} names={names} setNames={setNames} agents={agents} simple={simple} words={words} hc={hc} contrast={contrast} accent={accent} tint={tint} fx={fx} setFx={setFx} />}
            {step === 'pc' && (scanned && rec ? <YourPc rec={rec} scan={data.scan} isNew={isNew} /> : <Scan rows={rows} shown={shown} error={error} retry={scan} />)}
            {step === 'way' && rec && <Way rec={rec} way={way} setWay={setWay} prefs={prefs} setPrefs={setPrefs} writer={writer} setWriter={setWriter} installs={installs} agents={agents} scan={data.scan} notify={notify} isNew={isNew} />}
            {step === 'get' && rec && <Get isNew={isNew} rec={rec} way={way} pick={pick} setPick={setPick} packs={packs} setPacks={setPacks} installs={installs} scan={data.scan} started={started} download={download} startComfy={startComfy} comfyStarting={comfyStarting} rescan={scan} notify={notify} />}
            {step === 'done' && rec && <Done rec={rec} way={way} prefs={prefs} writer={writer} started={started} onTour={() => finish('tour')} count={count} setCount={setCount} />}
          </div>
        </div>

        <footer className="welcome-foot" style={{ '--done': `${((at + (lastPart ? 1 : (part + 1) / Math.max(1, pages.length))) / STEPS.length) * 100}%` }}>
          {/* how far along: fills step by step (and page by page within a step) */}
          <span className="welcome-foot-fill" aria-hidden="true" />
          <span className="mono small dim">
            Step {at + 1} of {STEPS.length}
            {pages.length > 1 && ` · page ${part + 1} of ${pages.length}`}
          </span>
          <div className="welcome-foot-btns">
            {(at > 0 || part > 0) && (
              <button className="btn" onClick={back}>
                ← Back
              </button>
            )}
            {step === 'hello' && (
              <button className="btn btn-primary" onClick={next} disabled={!level} title={level ? undefined : 'Pick one first'}>
                Next →
              </button>
            )}
            {step === 'you' && (
              <button className="btn btn-primary" onClick={next}>
                {lastPart ? 'Check my PC →' : 'Next →'}
              </button>
            )}
            {step !== 'hello' && step !== 'you' && step !== 'done' && (
              <button className="btn btn-primary" onClick={next} disabled={!canNext}>
                {step === 'pc' && !scanned ? 'Checking…' : 'Next →'}
              </button>
            )}
            {step === 'done' && !lastPart && (
              <button className="btn btn-primary" onClick={next}>
                Next →
              </button>
            )}
            {step === 'done' && lastPart && (
              <>
                {/* the cloud: straight into its own setup wizard (and its page behind it) */}
                {way !== 'local' && (
                  <button className={`btn ${way === 'cloud' ? 'btn-primary' : ''}`} onClick={() => finish('cloud', true)}>
                    Set up the cloud{way === 'cloud' ? ' →' : ''}
                  </button>
                )}
                {/* Create opens with the first starter filled in (starters.js), ready to hunt */}
                <button className={`btn ${way === 'cloud' ? '' : 'btn-primary'}`} onClick={() => finish('create').then(() => setTimeout(() => openStarter('first'), 600))}>
                  Make your first shot{way === 'cloud' ? '' : ' →'}
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>,
    document.body
  )
}

// [id, title, what they'd say, what IV Studio does, icon (WizIcons), the tall card's picture (Codex art, no words)]
const LEVELS = [
  ['new', 'New to it', 'I haven’t made AI video or pictures before.', 'Everyday words, fewer choices, and IV Studio picks the settings.', 'idea', artNew],
  ['some', 'Tried a little', 'I’ve used an app or two.', 'The usual choices, with what IV Studio suggests already picked.', 'spark', artSome],
  ['lots', 'Know it well', 'LoRAs, seeds and samplers are old friends.', 'Every setting, from the first step.', 'tune', artLots]
]

function Hello({ level, knows }) {
  return (
    <section className="block create-step wel-first">
      <h2 className="wel-first-q">How much do you know about making AI video and pictures?</h2>
      <p className="wel-first-sub dim">There’s no wrong answer. IV Studio sets itself up to match, and you can change it later.</p>
      {/* tall 9:16 cards with their own picture; on hover, focus or once picked, what IV Studio does slides in over what they'd say */}
      <div className="wel-ways wel-levels wel-levels-big wel-level-cards">
        {LEVELS.map(([id, title, desc, more, icon, art], i) => (
          <button key={id} className={`wel-way wel-level wel-level-card ${level === id ? 'on' : ''}`} style={{ '--i': i }} onClick={() => knows(id)} aria-pressed={level === id}>
            <img className="wel-level-art" src={art} alt="" aria-hidden="true" draggable="false" />
            <span className="wel-level-icon" aria-hidden="true">
              <WizIcon name={icon} size={24} />
            </span>
            {level === id && (
              <span className="wel-level-check" aria-hidden="true">
                <WizIcon name="check" size={15} />
              </span>
            )}
            <span className="wel-level-body">
              <h3>{title}</h3>
              <span className="wel-level-lines">
                <p className="wel-level-say words-exact">{desc}</p>
                <p className="wel-level-more words-exact">{more}</p>
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

// Make it yours: names (you, your agent and the app it runs on), the colour, and the words and contrast switches.
// For someone new, the agent is called a helper, explained in a sentence, and optional.
function MakeItYours({ isNew, names, setNames, agents, simple, words, hc, contrast, accent, tint, fx, setFx }) {
  const [chatApps, setChatApps] = useState({})
  useEffect(() => {
    window.ivstudio.chat.status().then((s) => setChatApps(s.installed || {}), () => {})
  }, [])
  // Local AI: the chat on the person's own Ollama (localchat.js)
  const has = { claude: !!agents?.claude?.installed, codex: !!agents?.codex?.installed, hermes: !!chatApps.hermes, local: !!chatApps.local }
  const any = has.claude || has.codex || has.hermes || has.local
  return (
    <>
      <section className="block create-step wel-names">
        <StepHead
          n={stepN('you')}
          title={isNew ? 'You and your helper' : 'You and your agent'}
          sub={isNew ? 'IV Studio can work with an AI helper that makes things for you when you ask in plain words. Give it a name if you like; you can skip this.' : 'Name your agent and tell it yours. It answers to its name in the chat, on the Dashboard and in the activity log.'}
        />
        <div className="wel-names-row">
          <label>
            <span className="mono small dim">Your name</span>
            <input value={names.userName} maxLength={40} placeholder="Your name" onChange={(e) => setNames({ ...names, userName: e.target.value })} />
          </label>
          <label>
            <span className="mono small dim">{isNew ? 'Your helper’s name' : 'Your agent’s name'}</span>
            <input value={names.agentName} maxLength={40} placeholder={isNew ? 'Nova, Max, anything' : 'Name your agent'} onChange={(e) => setNames({ ...names, agentName: e.target.value })} />
          </label>
        </div>
        {any ? (
          <Seg
            label="It runs on"
            value={names.chatEngine || (has.claude ? 'claude' : has.codex ? 'codex' : has.hermes ? 'hermes' : 'local')}
            onChange={(v) => setNames({ ...names, chatEngine: v })}
            options={[
              ['claude', 'Claude', !has.claude && 'Claude isn’t on this PC'],
              ['codex', 'ChatGPT', !has.codex && 'ChatGPT isn’t on this PC'],
              ['hermes', 'Hermes', !has.hermes && 'Hermes isn’t on this PC'],
              ['local', 'Local AI', !has.local && 'Local AI needs Ollama on this PC']
            ]}
          />
        ) : (
          <p className="dim small">
            {isNew
              ? 'The helper runs on an app such as Claude or ChatGPT, on your own plan. You don’t need one to start: a few steps on, IV Studio shows how to add one, or add it later in Settings.'
              : 'No Claude, ChatGPT or Hermes on this PC yet. The “Your way” step can install Claude or ChatGPT; the name is kept for when you do.'}
          </p>
        )}
      </section>
      <section className="block create-step">
        <StepHead title="Pick a colour" sub="For buttons, highlights and the artwork. Red is IV Studio’s own." />
        <AccentPicker value={accent} onPick={tint} />
      </section>
      <section className="block create-step">
        <StepHead title="Easier to read" sub="Both change any time in Settings." />
        <label className="switch-toggle wel-simple">
          <input type="checkbox" checked={simple} onChange={(e) => words(e.target.checked)} />
          <span className="switch-track">
            <span className="switch-knob" />
          </span>
          <span>
            <strong>Simple words</strong>
            <span className="dim small words-exact">
              {isNew ? 'On for you: the app uses everyday words instead of technical ones, like “trained look” for LoRA.' : 'The app says “trained look” for LoRA, “variation number” for seed, “quick sharpen” for DLSS and so on.'}
            </span>
          </span>
        </label>
        <label className="switch-toggle wel-simple">
          <input type="checkbox" checked={hc} onChange={(e) => contrast(e.target.checked)} />
          <span className="switch-track">
            <span className="switch-knob" />
          </span>
          <span>
            <strong>Higher contrast text</strong>
            <span className="dim small">Grey text turns close to white. Settings → Accessibility also has bigger text and less motion.</span>
          </span>
        </label>
      </section>
      <section className="block create-step">
        <StepHead title="When a render is ready" sub="How IV Studio tells you a shot or picture is done. Settings → Accessibility changes it any time." />
        <div className="segmented" role="radiogroup" aria-label="When a render is ready">
          {READY_FX.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={fx === id} className={fx === id ? 'on' : ''} onClick={() => setFx(id)}>
              {label}
            </button>
          ))}
        </div>
        <p className="dim small">{READY_FX.find(([id]) => id === fx)?.[2]}</p>
      </section>
    </>
  )
}

// the scan's checklist rows, from what came back
function scanRows({ scan, rec }) {
  const v = Object.fromEntries(rec.verdicts.map((x) => [x.id, x]))
  const i = scan.installs || {}
  return [
    { icon: 'gpu', label: 'Graphics card', value: v.gpu?.value, state: v.gpu?.state },
    { icon: 'ram', label: 'Memory', value: v.ram?.value, state: v.ram?.state },
    { icon: 'cpu', label: 'Processor', value: v.cpu?.value, state: v.cpu?.state },
    { icon: 'disk', label: 'Drives', value: (scan.drives || []).map((d) => `${d.path.replace(/\\$/, '')} ${gbs(d.free)} free`).join(' · ') || 'Unknown', state: v.disk?.state || 'ok' },
    { icon: 'pc', label: 'ComfyUI', value: i.comfyRunning ? 'Running' : i.comfyElsewhere ? `Running at ${i.comfyElsewhere.replace(/^https?:\/\//, '')}` : i.comfyFound ? 'Installed, not running' : 'Not found', state: i.comfyRunning ? 'great' : i.comfyElsewhere ? 'good' : i.comfyFound ? 'ok' : 'weak' },
    { icon: 'writer', label: 'Prompt writers', value: [i.claude && 'Claude', i.codex && 'ChatGPT', i.ollama && 'Ollama'].filter(Boolean).join(' · ') || 'None yet', state: i.claude || i.codex || i.ollama ? 'good' : 'ok' },
    { icon: 'ram', label: 'Voices', value: i.voices ? 'Set up' : 'Not set up yet', state: i.voices ? 'good' : 'ok' },
    { icon: 'cloud', label: 'Cloud', value: i.cloud ? 'Set up' : 'Not set up yet', state: i.cloud ? 'good' : 'ok' }
  ]
}

const WHAT = [
  ['Shots', 'Write an idea, try a few takes, pick one and finish it at full size.'],
  ['Characters and voices', 'Your own cast, with faces, voices and trained looks.'],
  ['Films and edits', 'Short films from a script, cut together in the editor.'],
  ['On your PC or in the cloud', 'Free on your own graphics card, or rented by the minute.']
]

function Scan({ rows, shown, error, retry }) {
  const placeholder = ['Graphics card', 'Memory', 'Processor', 'Drives', 'ComfyUI', 'Prompt writers', 'Voices', 'Cloud']
  return (
    <section className="block create-step">
      <StepHead n={stepN('pc')} title="Reading your PC" sub="Graphics card, memory, processor, drives and what’s installed." />
      {error ? (
        <div className="wel-error">
          <p>The scan didn’t finish: {error}</p>
          <button className="btn" onClick={retry}>
            Try again
          </button>
        </div>
      ) : (
        <ul className="wel-scan">
          {placeholder.map((label, k) => {
            const r = rows[k]
            const done = r && k < shown
            return (
              <li key={label} className={done ? `done s-${r.state}` : k === shown ? 'now' : ''}>
                <span className="wel-scan-mark">{done ? <Icon name="check" /> : <span className="wel-spin" />}</span>
                <span className="wel-scan-label">{label}</span>
                <span className="wel-scan-value mono small">{done ? r.value : 'checking…'}</span>
              </li>
            )
          })}
        </ul>
      )}
      <h3 className="wel-while mono small" data-optional>
        While it looks: what IV Studio does
      </h3>
      <div className="wel-what" data-optional>
        {WHAT.map(([t, d], i) => (
          <div key={t} className="wel-what-card" style={{ '--i': i }}>
            <h3>{t}</h3>
            <p className="dim small">{d}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

// a bar for an amount against a scale (VRAM against 32 GB, RAM against 128 GB, free against the drive)
const Meter = ({ value, max }) => (
  <span className="wel-meter" aria-hidden="true">
    <span style={{ width: `${Math.max(3, Math.min(100, (value / max) * 100))}%` }} />
  </span>
)

// Your PC in a sentence each, for someone new: what they can make here, and where the rest goes
function PlainPc({ rec }) {
  const here = { top: 'Everything, right here.', all: 'Everything, right here.', most: 'Most things here; the biggest videos are slower.', some: 'Pictures, music and short videos here; longer videos in the cloud.', cloud: 'Video in the cloud; this PC runs the app.' }
  return (
    <ul className="wel-plain">
      <li>
        <Icon name="pc" />
        <span>
          <strong>What you can make on this PC:</strong> {here[rec.tier.id] || rec.tier.summary}
        </span>
      </li>
      <li>
        <Icon name="cloud" />
        <span>
          <strong>Where things render:</strong> {rec.tier.renderOn === 'local' ? 'On this PC, free.' : rec.tier.renderOn === 'cloud' ? 'In the cloud, on your own account, paid by the minute.' : 'Here, with the cloud for the biggest videos.'} The next step lets you change it.
        </span>
      </li>
    </ul>
  )
}

function YourPc({ rec, scan, isNew }) {
  const gpu = (scan.gpus || []).find((g) => g.vram) || null
  const meter = { gpu: gpu && [gpu.vram, 32 * GB], ram: [scan.ram, 64 * GB] }
  return (
    <>
      <section className={`wel-verdict t-${rec.tier.id}`}>
        <span className="wel-verdict-kicker mono">Verdict</span>
        <h2>{rec.tier.title}</h2>
        <p>{rec.tier.summary}</p>
      </section>
      {isNew && <PlainPc rec={rec} />}
      <div className={`wel-cards ${isNew ? 'wel-cards-folded' : ''}`}>
        {rec.verdicts.map((v, i) => (
          <article key={v.id} className={`wel-card s-${v.state}`} style={{ '--i': i }}>
            <header>
              <Icon name={v.id === 'disk' ? 'disk' : v.id === 'writer' ? 'writer' : v.id} />
              <span className="mono small">{v.label}</span>
              <span className={`wel-state s-${v.state}`}>{STATE_WORD[v.state]}</span>
            </header>
            <strong>{v.value}</strong>
            {meter[v.id] && <Meter value={meter[v.id][0]} max={meter[v.id][1]} />}
            <p className="dim small">{v.say}</p>
          </article>
        ))}
      </div>
      {isNew && (
        <button className="link-btn mono small wel-pc-more" onClick={(e) => e.currentTarget.parentElement.querySelector('.wel-cards')?.classList.toggle('wel-cards-folded')}>
          Show the details
        </button>
      )}
      {rec.tips.length > 0 && (
        <ul className="wel-tips">
          {rec.tips.map((t) => (
            <li key={t.text} className={`t-${t.state}`}>
              {t.text}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

const WAYS = [
  ['local', 'pc', 'This PC', 'Everything renders on your graphics card. Free, private, as fast as your card.'],
  ['both', 'both', 'Both', 'Pictures, music and voices here; the heaviest video in the cloud when you need it.'],
  ['cloud', 'cloud', 'The cloud', 'Video renders on RunPod, Modal or Comfy Cloud, billed by the minute or per run.']
]

function Seg({ value, options, onChange, label }) {
  return (
    <div className="wel-seg-row">
      <span className="mono small">{label}</span>
      <div className="segmented">
        {options.map(([v, t, off]) => (
          <button key={String(v)} className={value === v ? 'on' : ''} disabled={off} onClick={() => onChange(v)} title={off || undefined}>
            {t}
          </button>
        ))}
      </div>
    </div>
  )
}

// a speed preset's values in the shape Check my PC saves (shotPrefs)
function prefsForSpeed(id) {
  const p = previewFor(id)
  return { speed: id, previewMp: p.megapixels, quality: p.steps === 4 ? 'draft' : 'standard', finalMp: finishFor(id).megapixels }
}

// A section of a step: open for anyone who knows the ropes, folded for someone new (with a plainer line), so the
// choices are there but nothing has to be decided.
function Fold({ isNew, title, sub, newSub, children }) {
  if (!isNew)
    return (
      <section className="block create-step">
        <StepHead title={title} sub={sub} />
        {children}
      </section>
    )
  return (
    <details className="block create-step wel-fold">
      <summary>
        <StepHead title={title} sub={newSub || sub} />
        <span className="wel-fold-more mono small">Change</span>
      </summary>
      {children}
    </details>
  )
}

function Way({ rec, way, setWay, prefs, setPrefs, writer, setWriter, installs, agents, scan, notify, isNew }) {
  const set = (p) => setPrefs((x) => ({ ...x, ...p }))
  const [videos, setVideos] = useState(null)
  useEffect(() => {
    window.ivstudio.folders.videos().then(setVideos, () => {})
  }, [])
  async function chooseVideos() {
    try {
      const v = await window.ivstudio.folders.chooseVideos()
      if (v) setVideos(v)
    } catch (e) {
      notify?.(e.message)
    }
  }
  const dlssOk = scan.os?.platform === 'win32' && (scan.gpus || []).some((g) => g.vendor === 'nvidia')
  return (
    <>
      <section className="block create-step">
        <StepHead n={stepN('way')} title="Where things render" sub="Pick one; switch any time on the Cloud page." />
        <div className="wel-ways">
          {WAYS.map(([id, icon, title, desc]) => (
            <button key={id} className={`wel-way ${way === id ? 'on' : ''}`} onClick={() => setWay(id)} aria-pressed={way === id}>
              {rec.tier.renderOn === id && <span className="wel-rec mono">Recommended</span>}
              <Icon name={icon} />
              <h3>{title}</h3>
              <p className="dim small">{desc}</p>
            </button>
          ))}
        </div>
      </section>
      <section className="block create-step wel-agents">
        <StepHead
          title={isNew ? 'Add a helper (optional)' : 'Do you use Claude or ChatGPT?'}
          sub={isNew ? 'Claude and ChatGPT are AI helpers you sign in to with your own plan. With one, you can ask for a video in plain words and it does the steps for you. Not sure? Skip it; everything works without.' : 'If you have either, IV Studio can use it on your own plan to write your prompts and to make a whole idea for you from the Dashboard.'}
        />
        <AgentRows setup={agents} notify={notify} />
        <p className="dim small wel-agents-skip">Don’t use either? That’s fine: skip this. The Local writer works without them, and you can add them any time in Settings → Agents.</p>
      </section>
      <Fold isNew={isNew} title="Defaults for your shots" sub="Set to suit this PC. Every shot can still change them." newSub="IV Studio picked these to suit this PC. Open this only if you want to change them.">
        <div className="wel-segs">
          <Seg label="Speed" value={prefs.speed} onChange={(v) => set(prefsForSpeed(v))} options={SPEED_IDS.map((id) => [id, `${SPEEDS[id].label}${rec.prefs.speed === id ? ' · suits this PC' : ''}`])} />
          {SPEEDS[prefs.speed] && <p className="dim small wel-speed">{SPEEDS[prefs.speed].say} {SPEEDS[prefs.speed].trade}</p>}
          <Seg label="Enhancer" value={prefs.enhancer} onChange={(v) => set({ enhancer: v })} options={[['dlss', 'DLSS 5', !dlssOk && 'Needs an NVIDIA RTX card on Windows'], ['seedvr2', 'SeedVR2']]} />
          <Seg
            label="Prompt writer"
            value={writer}
            onChange={setWriter}
            options={[
              ['claude', 'Claude', !installs.claude && 'Claude isn’t on this PC'],
              ['codex', 'ChatGPT', !installs.codex && 'ChatGPT isn’t on this PC'],
              ['hermes', 'Hermes', !installs.hermes && 'Hermes isn’t on this PC'],
              ['local', 'Local (Ollama)']
            ]}
          />
        </div>
        <p className="wel-note dim small">
          <strong>Training a character:</strong> {rec.training.say}
        </p>
      </Fold>
      <section className="block create-step">
        <StepHead title="Where finished videos go" sub="Films and edits you export, and cloud renders brought to this PC. Change it any time in Settings → Folders." />
        <div className="wel-videos">
          <span className="mono wel-videos-path">{videos?.path || '…'}</span>
          {videos?.free != null && <span className="mono small dim">{gbs(videos.free)} free</span>}
          <button className="btn btn-small" disabled={!videos || videos.incognito} onClick={chooseVideos}>
            Change…
          </button>
        </div>
        <p className="wel-note dim small">Renders made on this PC are kept in ComfyUI’s own output folder, on the drive ComfyUI is on{scan.modelsDrive ? ` (${scan.modelsDrive.path.replace(/\\$/, '')})` : ''}.</p>
      </section>
    </>
  )
}

// No ComfyUI answering at the saved address: one found on another port ("Use it"), its address typed in, a check
// again for a ComfyUI still loading, Start ComfyUI, or (none on this PC) Get ComfyUI for me.
function FindComfy({ installs, startComfy, comfyStarting, rescan, notify }) {
  const [addr, setAddr] = useState('')
  const [busy, setBusy] = useState(false)
  async function use(url) {
    setBusy(true)
    try {
      await window.ivstudio.settings.set({ comfyUrl: url })
      window.dispatchEvent(new CustomEvent('iv:settings'))
      await rescan()
    } catch (e) {
      notify?.(e.message)
    }
    setBusy(false)
  }
  async function again() {
    setBusy(true)
    await rescan()
    setBusy(false)
  }
  const at = installs.comfyElsewhere
  return (
    <div className="wel-callout wel-find">
      {at ? (
        <>
          <p>
            ComfyUI is running at <span className="mono">{at.replace(/^http:\/\//, '')}</span>, not at the address IV Studio had saved.
          </p>
          <button className="btn btn-primary" onClick={() => use(at)} disabled={busy}>
            Use it
          </button>
        </>
      ) : (
        <>
          <p>{installs.comfyFound ? 'ComfyUI isn’t answering, so IV Studio can’t see which models you already have, or download into it. If it’s still starting up, wait for it to finish loading, then check again.' : 'No ComfyUI found on this PC.'}</p>
          <div className="wel-find-btns">
            {installs.comfyFound && (
              <button className="btn btn-primary" onClick={startComfy} disabled={comfyStarting || busy}>
                {comfyStarting ? 'Starting ComfyUI…' : 'Start ComfyUI'}
              </button>
            )}
            <button className="btn" onClick={again} disabled={busy || comfyStarting}>
              {busy ? 'Checking…' : 'Check again'}
            </button>
          </div>
        </>
      )}
      <div className="wel-find-addr">
        <span className="small dim">Already running at another address? Type it as you would in a browser:</span>
        <div className="set-inline grow">
          <input value={addr} placeholder="localhost:8000" onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addr.trim() && use(addr.trim())} />
          <button className="btn btn-small" disabled={!addr.trim() || busy} onClick={() => use(addr.trim())}>
            Use this address
          </button>
        </div>
      </div>
      {!installs.comfyFound && !at && <GetComfy notify={notify} recheck={rescan} />}
    </div>
  )
}

function Get({ isNew, rec, way, pick, setPick, packs, setPacks, installs, scan, started, download, startComfy, comfyStarting, rescan, notify }) {
  if (way === 'cloud')
    return (
      <section className="block create-step">
        <StepHead n={stepN('get')} title="Nothing to download here" sub="In the cloud, the models live on your cloud storage." />
        <p className="wel-lede">The Cloud page sets up RunPod, Modal or Comfy Cloud and fetches the models there the first time. This PC only needs IV Studio.</p>
      </section>
    )
  const groups = rec.downloads
  const toggle = (id) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const chosen = groups.filter((g) => pick.includes(g.id) && !g.have)
  const bytes = chosen.reduce((s, g) => s + g.bytes, 0)
  const md = scan.modelsDrive
  const short = md && bytes > md.free
  const allHere = installs.modelsKnown && groups.every((g) => g.have || !g.recommended) && !groups.some((g) => g.recommended)
  return (
    <section className="block create-step">
      <StepHead n={stepN('get')} title="What to download" sub={isNew ? 'IV Studio picked what you need. Press the button and it downloads in the background while you start.' : 'The ones for how you’ll work are ticked. Each is checked against its published fingerprint.'} />
      {!isNew && <p className="wel-lede" data-optional>IV Studio uses the ComfyUI already on this PC, wherever it is (the Desktop app, or a portable ComfyUI on another drive), or gets one for you. These download into that ComfyUI’s models folder, so they go on its drive.</p>}
      {!installs.modelsKnown && <FindComfy installs={installs} startComfy={startComfy} comfyStarting={comfyStarting} rescan={rescan} notify={notify} />}
      {allHere && (
        <div className="wel-allhere" data-optional>
          <Icon name="check" />
          <p>Everything this way of working needs is already on this PC. Tick anything extra you’d like.</p>
        </div>
      )}
      {isNew && <p className="wel-lede">{chosen.length ? `${chosen.length === 1 ? 'One download' : `${chosen.length} downloads`}, ${gbs(bytes)} in all. You can keep using IV Studio while they come in.` : 'Nothing more to download for now.'}</p>}
      <details className="wel-dl-fold" open={!isNew}>
        <summary className="mono small">{isNew ? 'See or change the list' : 'The list'}</summary>
      <ul className="wel-downloads" data-fit>
        {groups.map((g) => (
          <li key={g.id} className={`${g.have ? 'have' : ''} ${pick.includes(g.id) ? 'on' : ''}`}>
            <label>
              {g.have ? <span className="wel-have"><Icon name="check" /></span> : <input type="checkbox" checked={pick.includes(g.id)} disabled={!installs.modelsKnown || !!started} onChange={() => toggle(g.id)} />}
              <span className="wel-dl-name">{g.label}</span>
              {g.recommended && <span className="wel-rec mono">Recommended</span>}
              <span className="wel-dl-size mono small">{g.have ? 'Already here' : g.size}</span>
            </label>
          </li>
        ))}
      </ul>
      <label className="wel-packs">
        <input type="checkbox" checked={packs} disabled={!installs.modelsKnown || !!started} onChange={(e) => setPacks(e.target.checked)} />
        <span>Also add the ComfyUI node packs IV Studio uses (pinned versions; existing ones are left alone)</span>
      </label>
      </details>
      <div className="wel-get-foot">
        <span className={`mono small ${short ? 'wel-short' : ''}`}>
          {gbs(bytes)} selected{md ? ` · ${gbs(md.free)} free on ${md.path}` : ''}
          {short ? ' · not enough room' : ''}
        </span>
        {started ? (
          <span className="wel-started">
            <Icon name="check" /> Downloading in the background: {gbs(started.bytes)}
            {started.packs ? ' and the node packs' : ''}. Follow it in Settings → Setup.
          </span>
        ) : (
          <button className="btn btn-primary" onClick={download} disabled={!installs.modelsKnown || (!chosen.length && !packs) || short}>
            Download {chosen.length ? gbs(bytes) : 'node packs'}
          </button>
        )}
      </div>
    </section>
  )
}

function Done({ rec, way, prefs, writer, started, onTour, count, setCount }) {
  const w = WAYS.find(([id]) => id === way)
  const lines = [
    ['Renders', w ? w[2] : way],
    ['Speed', SPEEDS[prefs.speed]?.label || 'Quality'],
    ['Previews', `${prefs.previewMp} MP · ${prefs.quality === 'draft' ? 'Draft' : 'Standard'}`],
    ['Finals', `${prefs.finalMp} MP${SPEEDS[prefs.speed]?.upscale2x ? ' + 2x' : ''} with ${prefs.enhancer === 'dlss' ? 'DLSS 5' : 'SeedVR2'}`],
    ['Prompt writer', WRITERS[writer]],
    ['Downloads', started ? `${gbs(started.bytes)} on the way` : way === 'cloud' ? 'In the cloud' : rec.downloads.some((g) => g.recommended) ? 'Not started' : 'All here']
  ]
  return (
    <>
      <section className="block create-step">
        <StepHead n={stepN('done')} title="Here’s your setup" sub="Applied when you leave this page." />
        <dl className="wel-summary">
          {lines.map(([k, v]) => (
            <div key={k}>
              <dt className="mono small">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="wel-lede">
          {way === 'local'
            ? 'Make your first shot: it opens with an example already written, so you can press Hunt, pick the take you like and finish it. Or write your own.'
            : 'Set up the cloud first (one sign-in), then make your first shot.'}
        </p>
      </section>
      <section className="block create-step wel-before">
        <StepHead title="Before you start" sub="The tour, H3’s rules and one question." />
        {/* the full tour (tours.js full): page by page, and how to get each page's own tour */}
        <div className="wel-tour">
          <span className="wel-tour-q" aria-hidden="true">
            ?
          </span>
          <div>
            <strong>New here? Take the tour</strong>
            <p className="small dim">Two minutes, page by page, ending on the How it works button every page has. End it any time.</p>
          </div>
          <button className="btn" onClick={onTour}>
            Take the tour →
          </button>
        </div>
        <WelcomeTerms />
        <UsageAsk on={count} onChange={setCount} />
      </section>
      {/* The IV Newsletter, once: gone after Join or Not now (src/service/newsletter.js) */}
      <NewsletterSection />
    </>
  )
}

// MiniMax H3's terms (terms.js): read and agreed here, or at the first H3 render
// The IV Newsletter on the last page, once: hidden for good after Join or Not now (src/service/newsletter.js).
function NewsletterSection() {
  const api = window.ivstudio?.newsletter
  const [show, setShow] = useState(false)
  useEffect(() => {
    let alive = true
    api?.status().then((s) => alive && setShow(!s.joinedAt && !s.cardClosedAt), () => {})
    return () => (alive = false)
  }, [])
  if (!show) return null
  return (
    <section className="block create-step">
      <StepHead title="The IV Newsletter" sub="Optional. One email a week, only if you join." />
      <NewsletterBox api={api} variant="card" title={false} onClose={() => setShow(false)} />
    </section>
  )
}

function WelcomeTerms() {
  const terms = useH3Terms()
  if (!terms) return null
  return (
    <div className="wel-tour wel-terms">
      <span className="wel-tour-q" aria-hidden="true">
        {terms.accepted ? '✓' : '§'}
      </span>
      <div>
        <strong>The rules for MiniMax H3</strong>
        <p className="small dim">
          {terms.accepted
            ? 'You’ve agreed to IV Studio’s terms for H3. They’re in Settings › About whenever you want them.'
            : 'Shots are made with MiniMax H3. Before the first one, read its rules (real people only with consent, nothing involving minors, say it’s AI when you post it) and agree once.'}
        </p>
      </div>
      <button className="btn" onClick={() => openH3Terms({ accepted: terms.accepted })}>
        {terms.accepted ? 'Read them' : 'Read and agree →'}
      </button>
    </div>
  )
}

// what Settings shows afterwards
function summaryOf(d) {
  if (!d) return null
  const g = (d.scan.gpus || [])[0]
  return { at: d.scan.at, tier: d.rec.tier.id, title: d.rec.tier.title, gpu: g ? `${g.name}${g.vram ? ` · ${gbs(g.vram)}` : ''}` : null, ram: gbs(d.scan.ram), cpu: d.scan.cpu?.model, canTrain: !!d.rec.training?.localReady }
}
