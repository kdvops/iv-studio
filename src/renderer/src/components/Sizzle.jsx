import { useEffect, useState } from 'react'
import { FirstRenders } from './Speed'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Summary, SummaryDock, SummaryFrame, ToolFlow, WorkflowNeeds } from './FlowKit'
import { RunsDot } from './PageKit'
import { SetCode } from './SettingsKit'
import TileDelete from './TileDelete'
import { fileUrl } from './edit/model'
import { sizzleProgress, startRender } from '../renders'

// Website sizzle: a web address in, a promo film out. IV Studio captures the site; your agent writes the
// storyboard from it; you approve it; IV Studio makes the H3 shots, pictures, music and voice-over on this
// PC; then IV Studio cuts a first version on the music's beat (Cut it for me), which your agent can refine in
// Shinobi with the site's own screens, colours and fonts.
const Z = () => window.ivstudio.sizzle
const KIND = { h3: 'H3 shot', image: 'Picture', screen: 'Site screen', title: 'Title' }
// An H3 prompt's shot description, without its field labels and sound fields.
const shotText = (p) => String(p || '').replace(/^\s*integrated_multimodal_description:\s*/i, '').split(/\n\s*overall_soundscape:/i)[0].replace(/\s*There is no writing anywhere in the picture\.?/i, '')
const PROGRESS = [
  ['captured', 'Captured'],
  ['planning', 'Storyboard'],
  ['approved', 'Approved'],
  ['rendering', 'Pieces'],
  ['ready', 'Cut'],
  ['editing', 'Refined']
]
const STATUS = { planning: 'Storyboard', approved: 'Approved', rendering: 'Making the pieces', ready: 'Pieces ready', editing: 'Cut in Shinobi' }
// a sizzle's status as one pill (PageKit's STATUS colours); a storyboard with no scenes is waiting for the agent
const pill = (s) =>
  s.status === 'planning' ? ['next', s.scenes ? 'Approve the storyboard' : 'Waiting for your agent'] : s.status === 'approved' ? ['next', 'Make the pieces'] : s.status === 'rendering' ? ['run', 'Making the pieces'] : s.status === 'ready' ? ['next', 'Pieces ready'] : s.status === 'editing' ? ['done', 'Cut in Shinobi'] : ['next', STATUS[s.status] || s.status]
const hostOf = (url) => {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}
// the banner's runs-on words: your agent plans (blue), your PC renders (green)
function SizzleRuns() {
  return (
    <span className="wf-runs small pk-tool-runs sz-runs">
      <RunsDot runs="agent" label="Your agent plans" className="sz-run" /> <span aria-hidden="true">·</span> <RunsDot runs="free" label="your PC renders" className="sz-run" />
    </span>
  )
}

function agentMessage(s) {
  if (!s.plan)
    return `Make a sizzle video for ${s.url} with IV Studio's Website sizzle workflow (sizzle id ${s.id}).

1. Call get_guide and read "Website sizzle".
2. Look at the capture: get_sizzle, then view_sizzle_capture for any screen you might use.
3. Write a storyboard with save_sizzle_plan: about 20-40 s, a hook, the site's real screens, H3 shots and pictures that fit its look, titles from its own copy, music, and an end card with the logo and the web address.
4. Show me the storyboard and wait for my OK before anything renders.`
  if (s.status === 'ready' || s.status === 'editing')
    return `The pieces for the ${s.name} sizzle (sizzle id ${s.id}) are ready${s.cut ? ' and IV Studio has cut a first version' : ''}. ${s.cut ? 'Look at it (get_sizzle, then the shinobi tools on its project)' : 'Call sizzle_first_cut and look at the frames it returns'}, then make it better with the shinobi tools: read_guide (agent, timeline, effects) first and read the project's iv-brief.md. Preview before rendering, render with start_render and check the result. Tell me what you changed and when it's ready.`
  return `Carry on with the ${s.name} sizzle (sizzle id ${s.id}): get_sizzle shows where it is.`
}

export function SizzleList({ notify, openSizzle, go }) {
  const [list, setList] = useState(null)
  const [url, setUrl] = useState('')
  const [format, setFormat] = useState('16:9')
  const [busy, setBusy] = useState(null)
  const [q, setQ] = useState('')
  useEffect(() => {
    Z().list().then(setList)
    return Z().onLog((line) => setBusy(line))
  }, [])
  async function capture() {
    setBusy('Opening the site…')
    try {
      openSizzle((await Z().create({ url: url.trim(), format })).id)
    } catch (err) {
      notify(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      setBusy(null)
    }
  }
  const shown = (list || []).filter((s) => !q.trim() || `${s.name} ${s.url}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="sizzle flow-page">
      <Stage compact effect="fire" art="sizzle" title="Sizzle" kicker="Workflows · A website, made into a film" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="A web address" output="A promo film from the real site" />
        <SizzleRuns />
        <WorkflowNeeds page="sizzle" />
      </Stage>

      {/* the capture bar opens the page (it doesn't fit in the compact banner at 1100) */}
      <div className="sz-capture">
        <div className="stage-panel">
          <input value={url} placeholder="https://your-site.com" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url.trim() && !busy && capture()} aria-label="Web address" />
          <div className="segmented ed-seg" role="radiogroup" aria-label="Shape">
            {['16:9', '9:16', '1:1'].map((f) => (
              <button key={f} role="radio" aria-checked={format === f} className={format === f ? 'on' : ''} onClick={() => setFormat(f)}>
                {f}
              </button>
            ))}
          </div>
          <button className="btn btn-primary" disabled={!url.trim() || !!busy} onClick={capture}>
            {busy ? 'Capturing…' : 'Capture the site'}
          </button>
        </div>
        <p className="small dim sz-capture-note">{busy || 'IV Studio captures the site, your agent writes a storyboard, you approve it, and the shots, music and voice-over are made on this PC.'}</p>
      </div>

      <ToolShelf label="Your sizzles" sub="Each says where it’s at. Click one to carry on." count={shown.length} q={q} setQ={setQ} empty="None yet. Put a web address in the bar above.">
        {shown.map((s) => (
          <ShelfTile
            key={s.id}
            onOpen={() => openSizzle(s.id)}
            media={s.final ? <video src={`${fileUrl(s.final)}#t=1`} muted preload="metadata" /> : s.cover ? <img src={fileUrl(s.cover)} alt="" loading="lazy" /> : <span className="shelf-empty-art">Sizzle</span>}
            status={pill(s)}
            name={s.name}
            meta={[`${s.scenes} scene${s.scenes === 1 ? '' : 's'}`, hostOf(s.url)]}
            del={<TileDelete name={s.name} keeps="Its renders, song and Shinobi film stay." notify={notify} onDelete={async () => (await Z().delete(s.id), setList(await Z().list()))} />}
          />
        ))}
      </ToolShelf>
    </div>
  )
}

function Piece({ sc }) {
  if (sc.kind === 'title') return <div className="sz-title">{sc.text}</div>
  if (!sc.file) return <div className="sz-wait mono small">{sc.status === 'waiting' ? '' : sc.status}</div>
  if (/\.(mp4|webm|mov)$/i.test(sc.file)) return <video src={`${fileUrl(sc.file)}#t=0.5`} muted loop playsInline preload="metadata" onMouseEnter={(e) => e.target.play().catch(() => {})} onMouseLeave={(e) => e.target.pause()} />
  return <img src={fileUrl(sc.file)} alt="" />
}

export function SizzleProject({ sizzleId, notify, go, openShinobi }) {
  const [s, setS] = useState(null)
  const [busy, setBusy] = useState(null)
  const load = () => Z().get(sizzleId).then(setS, (err) => notify(err.message))
  useEffect(() => {
    load()
    return Z().onLog((line) => setBusy(line))
  }, [sizzleId])
  // while pieces are being made (or an agent is working on it), keep it current
  useEffect(() => {
    const fast = s?.status === 'rendering' || (s?.render?.state && !s.render.video && !s.render.error)
    const h = setInterval(load, fast ? 8000 : 20000)
    return () => clearInterval(h)
  }, [s?.status, s?.render?.state, s?.render?.video])
  async function act(label, fn) {
    setBusy(label)
    try {
      setS(await fn())
      if (label.startsWith('Sending')) await load()
    } catch (err) {
      notify(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(null)
    }
  }
  if (!s) return null
  const site = s.site
  const screens = site.captures.filter((c) => c.name === 'hero' || c.name.startsWith('screen-'))
  const capture = (n) => site.captures.find((c) => c.name === n)
  const msg = agentMessage(s)
  const made = s.scenes.filter((x) => x.kind === 'h3' || x.kind === 'image')
  const done = made.filter((x) => x.status === 'success').length
  const rendering = s.render?.state && !s.render.video && !s.render.error
  const at = Math.max(1, PROGRESS.findIndex(([id]) => id === s.status))

  // the card's one button: the next thing this sizzle needs
  const copy = () => {
    navigator.clipboard.writeText(msg)
    notify('Copied. Paste it into your agent.', 'info')
  }
  const approve = () => act('Approving', () => Z().approve(s.id).then(() => Z().get(s.id)))
  const makePieces = () => act('Starting the renders', () => Z().makeAssets(s.id).then((next) => (startRender({ kind: 'poll', id: `sizzle:${s.id}`, poll: () => sizzleProgress(s.id), name: s.name, open: { page: 'sizzle', id: s.id }, what: 'video' }), next)))
  const cut = () => act('Cutting the film', () => Z().firstCut(s.id, { render: true }))
  const action = !s.plan
    ? { label: 'Copy message', onClick: copy }
    : s.status === 'planning'
      ? { label: 'Approve storyboard', disabled: !!busy, onClick: approve }
      : s.status === 'approved'
        ? { label: 'Make the pieces', disabled: !!busy, onClick: makePieces }
        : s.status === 'rendering'
          ? { label: `Making the pieces · ${done} of ${made.length}`, disabled: true, onClick: () => {} }
          : { label: rendering ? 'Rendering in Shinobi…' : s.cut ? 'Cut it again' : 'Cut it for me', disabled: !!busy || rendering, onClick: cut }
  const music = s.plan?.music ? (s.plan.music.engine === 'ace' ? 'ACE-Step' : 'MiniMax Music 3') : 'From the storyboard'
  const facts = [
    ['Site', hostOf(s.url)],
    ['Storyboard', s.plan ? `${s.scenes.length} scenes · ${s.plan.seconds} s` : 'Waiting for your agent'],
    ['Shots', 'MiniMax H3 on this PC'],
    ['Music', music],
    ['Then', 'Your agent can refine it in Shinobi']
  ]
  const note = !s.plan ? 'Approve appears here once the storyboard is in.' : s.status === 'rendering' ? 'H3 shots take 3-5 min each.' : null

  return (
    <div className="sizzle create-v2 flow-page">
      <Stage compact effect="fire" art="sizzle" help="sizzle-project" title={s.name} kicker={`Website sizzle · ${s.format}`} back={{ label: 'All sizzles', onClick: () => go('sizzle') }}>
        <ToolFlow input={hostOf(s.url)} output={`A ${s.format} promo film from the real site`} />
        <SizzleRuns />
      </Stage>
      {/* where it's at: captured, storyboard, approved, pieces, cut, refined */}
      <ol className="wizard-steps flow-progress" aria-label="Progress">
        {PROGRESS.map(([id, label], i) => (
          <li key={id} className={`${i === at ? 'on' : ''} ${i <= at ? 'reached' : ''}`}>
            <span className="flow-progress-in">
              <span className="wizard-n">{i < at ? '✓' : i + 1}</span>
              <span className="wizard-label">{label}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mono small dim sz-status">
        {s.url}
        {busy && ` · ${busy.replace(/…$/, '')}…`}
      </p>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="What you bring" sub="The site, as captured: its screens, colours, fonts, logo and pictures, what the film is built from." done="Captured">
            <div className="sz-site">
              <img className="sz-hero" src={fileUrl(capture('hero').file)} alt="The top of the page" />
              <div className="sz-kit">
                <h3>{site.title}</h3>
                {site.description && <p className="small dim">{site.description}</p>}
                <div className="sz-swatches">
                  {site.colors.map((c) => (
                    <span key={c} className="sz-swatch" style={{ background: c }} title={c}>
                      <span className="mono">{c}</span>
                    </span>
                  ))}
                </div>
                <p className="mono small dim">Fonts: {site.fonts.join(', ')}</p>
                {capture('logo') && <img className="sz-logo" src={fileUrl(capture('logo').file)} alt="Logo" />}
              </div>
            </div>
            <div className="sz-strip">
              {[...screens, capture('mobile')].filter(Boolean).map((c) => (
                <figure key={c.name}>
                  <img src={fileUrl(c.file)} alt={c.what} />
                  <figcaption className="mono small dim">{c.name}</figcaption>
                </figure>
              ))}
              {site.images.map((im, k) => (
                <figure key={im.file}>
                  <img src={fileUrl(im.file)} alt={im.alt} />
                  <figcaption className="mono small dim">image-{k + 1}</figcaption>
                </figure>
              ))}
            </div>
          </Step>

          <Step n={2} title="How: your agent writes the storyboard" sub="Paste this into Claude, ChatGPT or another agent connected to IV Studio (Settings → Agents). It changes as the sizzle moves on." done={s.plan ? 'Storyboard in' : false}>
            <div className="sz-agent-row">
              <RunsDot runs="agent" label="Uses your own agent and its plan" />
              <button className="btn btn-small" onClick={() => go('settings')}>
                Connect an agent
              </button>
            </div>
            <SetCode text={msg} label="Copy message" tall />
            {!s.plan && <p className="small dim">The storyboard shows in step 3 as soon as your agent saves it.</p>}
          </Step>

          <Step n={3} title="What you get" sub={`${s.plan ? `${s.scenes.length} scenes · ${s.plan.seconds} s. ` : ''}Approve the storyboard, then the shots, music and voice-over are made on this PC and cut on the beat.`}>
            {!s.plan && <p className="small dim">Nothing yet. Your agent writes the storyboard from the capture; nothing renders until you approve it.</p>}
            {s.plan && (
              <>
                <div className="sz-scenes">
                  {s.scenes.map((sc, k) => (
                    <div key={sc.id} className={`sz-scene ${sc.status}`}>
                      <div className="sz-media">
                        <Piece sc={sc} />
                      </div>
                      <div className="sz-text">
                        <span className="mono small">
                          {k + 1} · {KIND[sc.kind]} · {sc.seconds} s{(sc.kind === 'h3' || sc.kind === 'image') && s.status !== 'planning' && s.status !== 'approved' ? ` · ${sc.status}` : ''}
                        </span>
                        <span className="small">{sc.kind === 'title' ? `"${sc.text}"` : sc.kind === 'screen' ? sc.capture : sc.kind === 'h3' ? shotText(sc.prompt) : sc.prompt}</span>
                        {sc.note && <span className="small dim">{sc.note}</span>}
                        {sc.error && <span className="small error-text">{sc.error}</span>}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="small">
                  <span className="mono pink">Music</span> {s.plan.music.caption} <span className="dim">({s.plan.music.engine === 'ace' ? 'ACE-Step' : 'MiniMax Music 3'}{s.assets.music ? ` · ${s.assets.music.status}` : ''})</span>
                </p>
                {s.plan.voiceover && (
                  <p className="small">
                    <span className="mono pink">Voice-over</span> {s.plan.voiceover.lines.map((l) => `"${l}"`).join(' ')}
                  </p>
                )}
                {s.plan.notes && <p className="small dim">{s.plan.notes}</p>}
                {['planning', 'approved'].includes(s.status) && <FirstRenders compact label="H3 shots’ takes" />}
                <div className="row-actions">
                  {s.status === 'planning' && (
                    <button className="btn btn-small" disabled={!!busy} onClick={approve}>
                      Approve storyboard
                    </button>
                  )}
                  {s.status === 'approved' && (
                    <button className="btn btn-small" disabled={!!busy} onClick={makePieces}>
                      Make the pieces
                    </button>
                  )}
                  {s.status === 'rendering' && (
                    <span className="mono small dim">
                      {done} of {made.length} made · music {s.assets.music?.status || 'waiting'} · H3 shots take 3-5 min each
                    </span>
                  )}
                  {(s.status === 'ready' || s.status === 'editing') && (
                    <button className="btn btn-small" disabled={!!busy || rendering} onClick={cut}>
                      {s.cut ? 'Cut it again' : 'Cut it for me'}
                    </button>
                  )}
                  {s.status === 'ready' && (
                    <button className="btn btn-small" disabled={!!busy} onClick={() => act('Sending to Shinobi', () => Z().toShinobi(s.id))}>
                      Send to Shinobi for my agent
                    </button>
                  )}
                  {rendering && <span className="mono small dim">Rendering in Shinobi · about 2-3 min</span>}
                  {s.shinobi && (
                    <button className="btn btn-small" onClick={() => openShinobi(s.shinobi.projectId)}>
                      Open in Shinobi
                    </button>
                  )}
                </div>
              </>
            )}
            {s.final && <video key={s.final} className="sz-final" src={fileUrl(s.final)} controls playsInline />}
            {s.cut && (
              <p className="mono small dim">
                First cut {new Date(s.cut.at).toLocaleString()} · {s.cut.seconds} s{s.render?.error ? ` · the render failed: ${s.render.error}` : ''}
              </p>
            )}
          </Step>
        </div>

        <Summary label="Your film" kind={s.format} inout={{ input: s.plan ? 'The captured site, your agent’s storyboard' : 'The captured site', output: `A ${s.format} promo film, cut on the beat` }} frame={<SummaryFrame aspect={s.format} src={s.final ? fileUrl(s.final) : capture('hero') && fileUrl(capture('hero').file)} video={!!s.final} tag={s.final ? 'Latest cut' : null} />} facts={facts} action={action} note={note} />
      </div>
      <SummaryDock facts={facts.slice(0, 2)} action={action} />
    </div>
  )
}
