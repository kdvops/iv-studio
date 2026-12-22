import { useEffect, useRef, useState } from 'react'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Choices, Summary, SummaryDock, SummaryFrame, ToolFlow, WorkflowNeeds } from './FlowKit'
import { RunsDot, StatusPill } from './PageKit'
import { AspectTiles } from './CreateKit'
import { SetCode } from './SettingsKit'
import TileDelete from './TileDelete'
import { fileUrl } from './edit/model'
import MicButton from './MicButton'

const ASPECTS = [
  ['16:9', 1280, 720],
  ['9:16', 1080, 1920],
  ['1:1', 1080, 1080]
]
const RUNNING = ['running', 'queued']
const base = (p) => String(p).split(/[\\/]/).pop()
// a film's status as one pill (PageKit's STATUS colours), from what the list knows: a finished render, renders that
// haven't finished, media in, or nothing yet
const pill = (p) => (p.cover ? ['done', 'Rendered'] : p.renders ? ['next', 'No finished render'] : p.assets ? ['next', `${p.assets} media in`] : ['next', 'No media yet'])
const FLOW = { input: 'Pictures, clips and sound', output: 'A finished edit, cut on the beat', runs: 'agent', runsLabel: 'A one-click style or your agent; renders on your PC' }

// Set up the engine once, then films: create one or open one.
export function ShinobiList({ openShinobi, notify, go }) {
  const [st, setSt] = useState(null)
  const [list, setList] = useState([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState([])
  const load = () => window.ivstudio.shinobi.status().then((s) => (setSt(s), s.installed && window.ivstudio.shinobi.projects().then(setList)))
  useEffect(() => {
    load()
    return window.ivstudio.shinobi.onLog((l) => setLog((x) => [...x.slice(-40), l]))
  }, [])
  async function install() {
    setBusy(true)
    try {
      await window.ivstudio.shinobi.install()
      await load()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  async function create() {
    try {
      openShinobi((await window.ivstudio.shinobi.create(name.trim())).project_id)
    } catch (err) {
      notify(err.message)
    }
  }
  if (!st) return null
  return (
    <div className="shinobi flow-page">
      <Stage compact effect="slash" art="shinobi" title="Shinobi" kicker="Workflows · Edits your agent cuts" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow {...FLOW} />
        {st.installed && (
          <div className="stage-panel">
            <input value={name} placeholder="Name your film, e.g. Theo teaser" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && create()} aria-label="Film name" />
            <button className="btn btn-primary" disabled={!name.trim()} onClick={create}>
              Start a film
            </button>
          </div>
        )}
        <WorkflowNeeds page="shinobi" />
      </Stage>

      {/* the engine, once: one To set up line with one button (it used to fill the banner) */}
      {!st.installed && (
        <section className="sh-setup">
          <div className="sh-setup-head">
            <StatusPill status="next">To set up</StatusPill>
            <b>Shinobi’s engine, once</b>
          </div>
          <p className="small dim">{st.browser ? `About 440 MB in IV Studio’s own folder. It renders with ${base(st.browser).replace('.exe', '')} and IV Studio’s own ffmpeg, at a fixed version. Nothing else on your PC changes.` : 'About 440 MB. Shinobi needs Microsoft Edge or Google Chrome to draw frames: install one, then come back.'}</p>
          <button className="btn btn-primary" disabled={busy || !st.browser} onClick={install}>
            {busy ? 'Setting up…' : 'Set up Shinobi'}
          </button>
        </section>
      )}
      {busy && log.length > 0 && <pre className="code cloud-log">{log.join('\n')}</pre>}

      {st.installed && (
        <ToolShelf label="Your films" sub="Open one to carry on." count={list.length} empty="No films yet. Name one in the bar above.">
          {list.map((p) => (
            <ShelfTile
              key={p.id}
              onOpen={() => openShinobi(p.id)}
              media={p.cover ? <video src={`${fileUrl(p.cover)}#t=0.5`} muted preload="metadata" /> : <span className="shelf-empty-art">No render yet</span>}
              status={pill(p)}
              name={p.name}
              meta={[`${p.assets} media`, p.renders ? `${p.renders} render${p.renders === 1 ? '' : 's'}` : null].filter(Boolean)}
              del={<TileDelete name={p.name} keeps="Its renders go too (copy any you want to keep, or send them to Edit first). Your original files stay." notify={notify} onDelete={async () => (await window.ivstudio.shinobi.delete(p.id), setList(await window.ivstudio.shinobi.projects()))} />}
            />
          ))}
        </ToolShelf>
      )}
    </div>
  )
}

// One film: brief and media, a first cut from a recipe, the hand-off to an agent, renders.
export function ShinobiProject({ projectId, notify, go }) {
  const [p, setP] = useState(null)
  const [presets, setPresets] = useState([])
  const [lib, setLib] = useState(null)
  const [brief, setBrief] = useState('')
  const [preset, setPreset] = useState(null)
  const [aspect, setAspect] = useState('16:9')
  const [seconds, setSeconds] = useState(8)
  const [text, setText] = useState('')
  const [previews, setPreviews] = useState([])
  const [busy, setBusy] = useState(null)
  const [tools, setTools] = useState(null)
  const [query, setQuery] = useState('')
  const S = window.ivstudio.shinobi
  const load = () => S.project(projectId).then((x) => (setP(x), x))
  useEffect(() => {
    load().then((x) => setBrief(x.brief))
    S.presets().then((list) => (setPresets(list), setPreset(list[0]?.name)))
  }, [projectId])
  const rendering = p?.renders.some((r) => RUNNING.includes(r.state))
  useEffect(() => {
    if (!rendering) return
    const h = setInterval(load, 2500)
    return () => clearInterval(h)
  }, [rendering])

  async function act(label, fn) {
    setBusy(label)
    try {
      return await fn()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }
  if (!p) return null
  const visual = p.assets.filter((a) => a.kind !== 'audio')
  const music = p.assets.find((a) => a.kind === 'audio')
  const chosen = presets.find((x) => x.name === preset)
  const [, W, H] = ASPECTS.find((a) => a[0] === aspect)
  // A style that needs music says so ("needs music; 3+ clips"); "music optional" doesn't count.
  const needsMusic = chosen && /\bmusic\b/i.test(chosen.needs) && !/music optional/i.test(chosen.needs)

  const lastRender = p.renders.find((r) => r.video) // the newest finished render (renders come newest first)
  const cover = lastRender ? { path: lastRender.video, kind: 'video' } : visual[0] ? { path: visual[0].path, kind: visual[0].kind } : null
  const facts = [
    ['Media', `${visual.length} picture${visual.length === 1 ? '' : 's'} or clip${visual.length === 1 ? '' : 's'}`],
    ['Sound', music ? music.name : 'none yet'],
    ['Style', chosen?.title || 'none yet'],
    ['Edit', p.timeline ? `${p.timeline.seconds} s · ${p.timeline.shots} shots` : 'not built yet'],
    ['Renders', String(p.renders.length)]
  ]
  async function firstCut() {
    await act('Building the first cut', async () => {
      const r = await S.call('build_recipe', { project_id: projectId, family: chosen.family, asset_ids: visual.map((a) => a.id), music_asset_id: music?.id ?? null, text: text || null, seconds, width: W, height: H, fps: 30 })
      const cur = await S.call('get_project', { project_id: projectId })
      await S.call('save_timeline', { project_id: projectId, timeline: r.timeline || r, revision: cur.revision ?? null })
      // the cut's own length: a song shorter than the asked seconds ends it sooner
      const total = (r.timeline || r)?.canvas?.frames || seconds * 30
      const frames = [0.1, 0.35, 0.6, 0.85].map((f) => Math.round(f * total))
      setPreviews((await S.call('preview_timeline', { project_id: projectId, frames })).preview_images || [])
      await load()
    })
  }
  async function render() {
    await act('Starting the render', async () => {
      await S.call('start_render', { project_id: projectId, request_id: `iv-${Date.now().toString(36)}` })
      await load()
    })
  }
  const agentBrief = `Edit a film with Shinobi, IV Studio's agent-driven editor (its MCP tools: shinobi_tools to list them, shinobi to call one).

Project: "${p.name}" (project_id ${p.id}).
Media already imported:
${p.assets.map((a) => `- ${a.id}: ${a.kind}, ${a.name}`).join('\n') || '- none yet'}
${p.timeline ? `There is a saved timeline (${p.timeline.seconds} s) you can build on.` : 'No timeline yet.'}

What I want:
${brief || '(describe the film here)'}

Read the guides first (shinobi read_guide: agent, timeline, effects). Look at the media with preview_source before choosing shots, preview the timeline before rendering, and render with start_render. Tell me when it's ready; I'll review it in IV Studio's Shinobi page.`

  const action = !p.timeline
    ? { label: busy === 'Building the first cut' ? 'Building…' : 'Build the first cut', disabled: !visual.length || !chosen || !!busy || (needsMusic && !music), onClick: () => firstCut() }
    : { label: rendering ? 'Rendering…' : 'Render the saved edit', disabled: rendering || !!busy, onClick: () => render() }
  const copyForAgent = () => {
    S.saveBrief(projectId, brief)
    navigator.clipboard.writeText(agentBrief)
    notify('Copied. Paste it into your agent.', 'info')
  }
  const renderTile = (r) => (
    <div key={r.id} className="char-clip">
      {r.video ? <video className="char-video" src={fileUrl(r.video)} controls preload="metadata" /> : <div className="char-pending mono small dim">{RUNNING.includes(r.state) ? 'Rendering…' : r.error || r.state}</div>}
      <div className="row-actions">
        <span className="mono small dim">{r.requestId}</span>
        {r.video && (
          <>
            <button className="link-btn mono" onClick={() => act('Making an edit', async () => (await window.ivstudio.shinobi.addToEdit(r.video, p.name), notify('Added to a new edit on the Edit page.', 'info')))}>
              To Edit
            </button>
            <button className="link-btn mono" onClick={() => window.ivstudio.files.reveal({ path: r.video })}>
              Show
            </button>
          </>
        )}
      </div>
    </div>
  )
  const [newest, ...earlier] = p.renders

  return (
    <div className="shinobi create-v2 flow-page">
      <Stage compact effect="slash" art="shinobi" help="shinobi-film" title={p.name} kicker="Shinobi film" back={go && { label: 'All films', onClick: () => go('shinobi') }}>
        <ToolFlow {...FLOW} />
      </Stage>
      {busy && <p className="mono small dim">{busy}…</p>}

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="What you bring" sub="What the film is, and the pictures, clips and sound it's cut from." done={p.assets.length ? `${p.assets.length} item${p.assets.length === 1 ? '' : 's'}` : false}>
            <textarea rows={4} value={brief} placeholder="What's the film? Mood, pace, length, aspect, music, the words on screen…" onChange={(e) => setBrief(e.target.value)} onBlur={() => S.saveBrief(projectId, brief)} />
            <MicButton />
            <div className="media-actions">
              <button className="btn btn-small" onClick={() => act('Importing', async () => setP({ ...(await S.importFiles(projectId)), brief }))}>
                + Files
              </button>
              <button className="btn btn-small" onClick={async () => setLib(lib ? null : await window.ivstudio.edits.library())}>
                + IV Studio render
              </button>
            </div>
            {lib && (
              <div className="ed-lib shinobi-lib">
                {lib.slice(0, 40).map((item) => (
                  <button key={item.key} className="ed-lib-item" onClick={() => act('Importing', async () => (setP({ ...(await S.importRender(projectId, item)), brief }), setLib(null)))}>
                    <span>{item.label}</span>
                    <span className="mono dim small">{item.group}</span>
                  </button>
                ))}
              </div>
            )}
            {p.assets.length > 0 && (
              <div className="media-tiles">
                {p.assets.map((a) => (
                  <div key={a.id} className={`media-tile ${a.kind}`}>
                    <div className="media-thumb">
                      {a.kind === 'image' && <img src={fileUrl(a.path)} alt="" />}
                      {a.kind === 'video' && <video src={`${fileUrl(a.path)}#t=0.3`} muted preload="metadata" />}
                      {a.kind === 'audio' && <span className="media-wave">♪</span>}
                    </div>
                    <div className="media-meta">
                      <span className="mono pink">{a.kind}</span>
                      <span className="media-name" title={a.name}>
                        {a.name}
                      </span>
                      {a.kind === 'video' && (
                        <button className="link-btn mono small" onClick={() => act('Taking its sound', async () => setP({ ...(await S.importAudioOf(projectId, a.path)), brief }))}>
                          Use its sound as the soundtrack
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Step>

          <Step n={2} title="How" sub="A first cut in one click, no agent needed. Your agent can take it from there.">
            <Choices label="Style" className="shinobi-presets" value={preset} onChange={setPreset} options={presets.map((x) => ({ id: x.name, name: x.title, about: x.about, extra: `Needs ${x.needs}`, runs: 'free', runsLabel: 'Renders on your PC' }))} />
            <div className="sh-or mono small dim" aria-hidden="true">
              or
            </div>
            <div className="sh-agent">
              <RunsDot runs="agent" label="Hand it to your agent: one message tells it which film, what's in it and what you want." />
              <button className="btn" onClick={copyForAgent}>
                Copy for your agent
              </button>
            </div>
            <p className="small dim">Your agent edits through IV Studio's MCP (Settings → Agents). The whole message is under More.</p>
          </Step>

          <Step n={3} title="What you get" sub={p.timeline ? 'Shape, length and words on screen. Render the saved edit, then send it to Edit or show it in its folder.' : 'Shape, length and words on screen for the first cut.'} done={newest?.video ? 'Rendered' : p.timeline ? 'First cut' : false}>
            <AspectTiles aspects={ASPECTS.map(([a]) => a)} value={aspect} onChange={setAspect} />
            <div className="create-grid">
              <label className="create-field">
                <span className="create-label mono">Seconds</span>
                <input className="mini" type="number" min={3} max={60} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
              </label>
              <label className="create-field">
                <span className="create-label mono">Title</span>
                <input value={text} placeholder="optional words on screen" onChange={(e) => setText(e.target.value)} />
              </label>
            </div>
            <div className="media-actions flow-left">
              <button className={`btn ${p.timeline ? 'btn-small' : 'btn-primary'}`} disabled={!visual.length || !chosen || !!busy || (needsMusic && !music)} onClick={firstCut}>
                {p.timeline ? 'Build the first cut again' : 'Build the first cut'}
              </button>
            </div>
            {!visual.length && <p className="small dim">Add some pictures or clips in step 1 first.</p>}
            {visual.length > 0 && needsMusic && !music && <p className="small pink">{chosen.title} cuts to music: add a soundtrack (a sound file, or "Use its sound as the soundtrack" on a clip).</p>}
            {previews.length > 0 && (
              <div className="shinobi-previews">
                {previews.map((f) => (
                  <img key={f} src={fileUrl(f)} alt="" />
                ))}
              </div>
            )}
            {newest && <div className="char-clips">{renderTile(newest)}</div>}
          </Step>

          <details className="pk-fold sh-more" onToggle={(e) => e.target.open && !tools && S.tools().then(setTools)}>
            <summary>
              <b>More</b> <span className="dim">· the message for your agent, everything Shinobi can do ({tools?.length || 72} tools){p.timeline ? ", the saved edit's details" : ''}{earlier.length ? ', earlier renders' : ''}</span>
            </summary>
            <div className="pk-fold-body">
              <div onClick={() => S.saveBrief(projectId, brief)}>
                <SetCode text={agentBrief} label="Copy for your agent" tall />
              </div>
              {p.timeline && (
                <p className="mono small dim">
                  Saved edit: {p.timeline.seconds} s · {p.timeline.width}×{p.timeline.height} · {p.timeline.fps} fps · {p.timeline.shots} shots · {p.timeline.texts} titles
                </p>
              )}
              {earlier.length > 0 && <div className="char-clips">{earlier.map(renderTile)}</div>}
              <div className="shinobi-tools">
                <p className="mono small dim">Everything Shinobi can do ({tools?.length || 72} tools)</p>
                <input value={query} placeholder="Search: beat, captions, 3D, speed…" onChange={(e) => setQuery(e.target.value)} aria-label="Search Shinobi's tools" />
                {(tools || [])
                  .filter((t) => !query || `${t.name} ${t.description}`.toLowerCase().includes(query.toLowerCase()))
                  .map((t) => (
                    <div key={t.name} className="shinobi-tool">
                      <span className="mono pink">{t.name}</span>
                      <span className="small">{t.description}</span>
                    </div>
                  ))}
              </div>
            </div>
          </details>
        </div>

        <Summary label="Your film" kind={aspect} inout={{ input: `Your brief and ${p.assets.length} item${p.assets.length === 1 ? '' : 's'}`, output: p.timeline ? `A ${p.timeline.seconds} s edit, ${aspect}` : `A ${seconds} s first cut, ${aspect}` }} frame={<SummaryFrame aspect={aspect} src={cover && fileUrl(cover.path)} video={cover && cover.kind !== 'image'} tag={p.timeline ? `${p.timeline.seconds} s edit` : null} />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}
