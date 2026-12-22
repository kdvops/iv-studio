import { useEffect, useState } from 'react'
import Stage from './Stage'
import { Step, Choices, DropZone, Summary, SummaryDock, SummaryFrame, ToolFlow, WorkflowNeeds } from './FlowKit'
import { Group, RunsDot, StartChips, StatusPill } from './PageKit'
import { MediaEditor, MediaTile } from './MediaEditor'
import { fileUrl } from './edit/model'
import { media } from '../media'
import RemakeFlow from './RemakeFlow'
import H3Swap from './H3Swap'
import { track } from '../renders'
import { MUSE_SWAP_SECONDS } from '../../../service/h3swap'
import { MUSE_CREDITS_PER_SECOND, MUSE_FAL_USD_PER_SECOND } from '../../../service/muse'

// Replace on the tool-page template (all-pages redesign, step 8): the banner says what goes in, what comes out and
// where it runs; "What changes" is one chip row; Swap people's "How to swap" is three cards with In → Out and where
// each runs; Your result carries the one button; Your runs show one status each. The old engine sits under More.

// Remake (the engine since 0.3.0): swap people or change the scene. The fourth word: the What changes chip's own.
const REMAKE_MODES = [
  ['swap', 'Swap people', 'Your character takes someone’s place: face, hair, body and clothes.'],
  ['change', 'Change the scene', 'Remove or add things, or change the weather, light, setting or style.'],
  ['finish', 'Finish', 'Restore small faces, or soften H3’s look.', 'Finish faces or colours']
]
// the old engine (OpenJutsu), kept for one release under More at the foot of the page
const MODES = [
  ['person', 'Person', 'Your character takes the place of the main person.'],
  ['people', 'Several people', '1 to 4 characters, each replacing someone you describe.'],
  ['object', 'Object', 'Change, remove, or replace the background around something.'],
  ['finish', 'Finish', 'Restore small faces, or soften H3’s look.']
]
// Swap people: Viggle's Remake, H3 editing the video itself (Seed Hunter's way, H3Swap.jsx), or Muse Video 2's edit
const SWAP_WAYS = [
  { id: 'remake', name: 'Remake', about: 'Viggle’s swap model, on your PC.', input: 'Up to 2 people', output: 'Swapped, voices too', runs: 'free' },
  { id: 'h3', name: 'H3 edit', about: 'Seed Hunter’s way: H3 redraws the video with your person in it. No Viggle.', input: 'Your person', output: 'Takes to hunt, pick and finish at 2 MP', runs: 'free' },
  {
    id: 'muse',
    name: 'Muse 2 edit',
    about: 'Meta’s Muse Video 2 edits the clip with your person in it.',
    input: `A ${MUSE_SWAP_SECONDS.min} to ${MUSE_SWAP_SECONDS.max} s clip`,
    output: '720p, the clip’s sound kept',
    runs: 'paid',
    runsLabel: `${MUSE_CREDITS_PER_SECOND} credit a second on your Higgsfield plan, or $${MUSE_FAL_USD_PER_SECOND} a second on fal.ai`
  }
]
const OBJECT_MODES = [
  ['change', 'Change it'],
  ['remove', 'Remove it'],
  ['background', 'New background']
]
const DONE = ['success', 'error', 'cancelled']
// one status per run, from its real state
const runStatus = (j) =>
  j.status === 'success'
    ? ['done', 'Finished']
    : j.status === 'running'
      ? ['run', j.progress?.max ? `Rendering · ${Math.round((100 * j.progress.value) / j.progress.max)}%` : 'Rendering']
      : j.status === 'queued'
        ? ['run', `Waiting its turn${j.queuePosition ? ` · ${j.queuePosition} in line` : ''}`]
        : j.status === 'cancelled'
          ? ['next', 'Stopped']
          : j.status === 'error'
            ? ['next', 'Failed']
            : ['run', j.status || 'Rendering']
const dayOf = (at) => {
  const d = at ? new Date(at) : null
  return d && !isNaN(d) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''
}

export default function Replace({ notify, characters, replaceSeed, go, filmShotToCreate }) {
  const [meta, setMeta] = useState(null)
  const [oldEngine, setOldEngine] = useState(() => {
    try {
      return localStorage.getItem('iv.replaceOldEngine') === '1'
    } catch {
      return false
    }
  })
  const [mode, setMode] = useState(oldEngine ? 'person' : 'swap')
  const [swapWay, setSwapWay] = useState(() => {
    try {
      const w = localStorage.getItem('iv.replaceSwapWay')
      return w === 'h3' || w === 'muse' ? w : 'remake'
    } catch {
      return 'remake'
    }
  })
  const pickSwapWay = (w) => {
    setSwapWay(w)
    try {
      localStorage.setItem('iv.replaceSwapWay', w)
    } catch {}
  }
  const h3Swap = !oldEngine && mode === 'swap' && (swapWay === 'h3' || swapWay === 'muse')
  const remake = !oldEngine && (mode === 'swap' || mode === 'change')
  const [video, setVideo] = useState(null) // MediaEditor item
  const [editing, setEditing] = useState(false)
  const [pictures, setPictures] = useState([]) // [{path, role}]
  const [faces, setFaces] = useState([])
  const [characterId, setCharacterId] = useState('')
  const [obj, setObj] = useState({ mode: 'change', target: '', changeTo: '' })
  const [finish, setFinish] = useState('faces')
  const [faceStyle, setFaceStyle] = useState('photo')
  const [detail, setDetail] = useState(-0.2)
  const [run, setRun] = useState({ resolution: '576p', motion: 512, clipSeconds: 6, seed: 7, noLipSync: false, hatFix: false, margin: 'normal', onePass: false })
  const [check, setCheck] = useState(null)
  const [history, setHistory] = useState([])
  const [busy, setBusy] = useState(null)
  // the main button of Remake or of H3 edit / Muse 2 edit (RemakeFlow and H3Swap say what it is), for Your result
  const [flowAction, setFlowAction] = useState(null)
  const R = window.ivstudio.replace
  const flowMode = mode === 'finish' ? (finish === 'faces' ? 'faces' : 'colours') : mode === 'people' && run.onePass && pictures.length === 2 ? 'people_maxq' : mode

  // from the editor's "Remake this clip": that stretch of the clip, in Swap people
  useEffect(() => {
    if (!replaceSeed?.path) return
    window.ivstudio.media
      .probe(replaceSeed.path)
      .catch(() => null)
      .then((info) => setVideo({ kind: 'video', path: replaceSeed.path, info, section: replaceSeed.section }))
    if (!oldEngine) setMode(replaceSeed.kind || 'swap')
  }, [replaceSeed?.at])
  const loadHistory = () => R.history().then(setHistory)
  useEffect(() => {
    R.meta().then(setMeta)
    R.characterFaces().then(setFaces)
    loadHistory()
  }, [])
  useEffect(() => {
    setCheck(null)
    if (remake) return
    R.check(flowMode).then(setCheck, (err) => setCheck({ ready: false, error: err.message, packs: [], models: [] }))
  }, [flowMode, remake])
  function switchEngine(old) {
    setOldEngine(old)
    try {
      localStorage.setItem('iv.replaceOldEngine', old ? '1' : '0')
    } catch {}
    setMode(old ? 'person' : 'swap')
    setPictures([])
  }
  const running = history.some((j) => !DONE.includes(j.status))
  useEffect(() => {
    if (!running) return
    const h = setInterval(loadHistory, 4000)
    return () => clearInterval(h)
  }, [running])

  async function pickVideo() {
    const [file] = await window.ivstudio.files.pick('video')
    if (file) setVideo({ kind: 'video', path: file, info: await window.ivstudio.media.probe(file).catch(() => null) })
  }
  async function addPicture() {
    const files = await window.ivstudio.files.pick('picture')
    const max = mode === 'people' ? meta.maxCharacters : 1
    setPictures((p) => [...(max === 1 ? [] : p), ...files.map((path) => ({ path, role: '' }))].slice(0, max))
  }
  function useFace(f) {
    const max = mode === 'people' ? meta.maxCharacters : 1
    setPictures((p) => [...(max === 1 ? [] : p), { path: f.picture, role: '', name: f.name, characterId: f.characterId }].slice(0, max))
    if (max === 1 && f.characterId) setCharacterId(f.characterId)
  }

  async function start(kind) {
    setBusy(kind === 'mask' ? 'Checking the mask' : 'Starting')
    try {
      const m = kind === 'mask' ? 'mask' : flowMode
      const settings = {
        resolution: run.resolution,
        motion: run.motion,
        clipSeconds: run.clipSeconds,
        seed: run.seed,
        margin: run.margin,
        hatFix: run.hatFix,
        noLipSync: run.noLipSync,
        ...(mode === 'person' && { role: pictures[0]?.role || '' }),
        ...(mode === 'people' && { roles: pictures.map((p) => p.role) }),
        ...(mode === 'object' && obj),
        ...(m === 'mask' && mode === 'object' && { target: obj.target }),
        ...(m === 'faces' && { style: faceStyle }),
        ...(m === 'colours' && { detail })
      }
      await track(R.run({ mode: m, video: video.path, pictures: m === 'mask' || m === 'colours' ? [] : pictures.map((p) => p.path), settings, characterId: mode === 'person' ? characterId || null : null }), { open: { page: 'replace' }, what: 'video' })
      notify(kind === 'mask' ? 'Mask check started: it shows what will be redrawn, in about a minute.' : 'Started. Replace renders clip by clip; it shows under Your runs when it’s done.', 'info')
      await loadHistory()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }

  if (!meta) return null
  const needsPictures = mode === 'person' || mode === 'people' || (mode === 'finish' && finish === 'faces')
  const showPictures = needsPictures || (mode === 'object' && obj.mode !== 'remove')
  const charPreset = characters.find((c) => c.id === characterId)
  const can = !!video && check?.ready && (!needsPictures || pictures.length > 0) && (mode !== 'object' || (obj.target && (obj.mode === 'remove' || obj.changeTo || pictures.length)))
  const modes = oldEngine ? MODES : REMAKE_MODES
  const modeAbout = modes.find(([id]) => id === mode)?.[2]
  // Remake and H3 edit number their steps after How to swap (step 2) in Swap people, after the video otherwise
  const flowFrom = mode === 'swap' ? 3 : 2

  // Your result: the way, where it runs, what comes first or next, and the one button
  const way = oldEngine ? MODES.find(([id]) => id === mode)?.[1] : mode === 'swap' ? SWAP_WAYS.find((w) => w.id === swapWay).name : mode === 'change' ? 'Remake' : 'Finish'
  const muse = h3Swap && swapWay === 'muse'
  const len = video?.section?.length || video?.info?.duration
  const who = (remake ? flowAction?.who : pictures.map((p) => p.name).filter(Boolean).join(' and ')) || ''
  const input = [video ? (len ? `Your ${Math.round(len)} s video` : 'Your video') : 'A video', who].filter(Boolean).join(', ')
  const output =
    mode === 'finish' ? (finish === 'faces' ? 'Clearer faces, same video' : 'A softer look, same video') : muse ? '720p, the clip’s sound kept' : h3Swap ? 'Takes to pick from, then finish' : mode === 'change' || mode === 'object' ? 'The same video, changed' : `${who || 'Your person'} in their place`
  const then = remake ? (h3Swap ? (muse ? 'Create shows the price before anything is spent' : 'Hunt takes in Create, pick one and finish it') : 'You check a painted frame of each shot') : 'It lands under Your runs'
  const facts = [
    ['Way', way],
    ['Runs on', muse ? <RunsDot runs="paid" label="Your Higgsfield plan or fal.ai key, price first" /> : <RunsDot runs="free" label="This PC, free" />],
    [remake && !h3Swap ? 'First' : 'Then', then]
  ]
  const action = remake
    ? flowAction || { label: 'Add the video first', disabled: true, onClick: () => {} }
    : { label: busy ? `${busy}…` : mode === 'finish' ? (finish === 'faces' ? 'Fix the faces' : 'Fix the colours') : 'Replace', disabled: !can || !!busy, onClick: () => start('run') }

  return (
    <div className="replace create-v2 flow-page">
      <Stage compact effect="morph" art="replace" title="Replace" kicker="Swap who's in the shot" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="A video, and who or what changes" output="The same video: camera, cuts and sound kept" runs="mixed" runsLabel="Free on your PC, or Muse 2 edit online" />
        <WorkflowNeeds page="replace" />
      </Stage>

      <StartChips label="What changes" className="replace-modes" chips={modes.map(([id, name, , chip]) => [id, chip || name])} value={mode} onChange={(id) => (setMode(id), setPictures([]), setCharacterId(''))} />
      <p className="small dim replace-mode-about">
        {modeAbout}
        {oldEngine && ' The old engine is on: only the person or thing you choose is redrawn by H3, clip by clip, with SAM 3.1 tracking them and Qwen3-VL writing the prompts. Switch back under More.'}
      </p>

      <div className="create-layout">
        <div className="create-steps">
          {!remake && check && !check.ready && (
            <section className="group replace-missing">
              <div className="group-head">
                <h2>{check.cloud ? 'Not in the cloud yet' : 'Needed first'}</h2>
              </div>
              <div className="group-body">
                {check.error && <p className="small pink">{check.error}</p>}
                {check.packs.map((p) => (
                  <p key={p.url} className="small">
                    Node pack{' '}
                    <button className="link-btn" onClick={() => window.ivstudio.links.open(p.url)}>
                      {p.name}
                    </button>{' '}
                    <span className="dim mono">({p.missing.join(', ')})</span>
                  </p>
                ))}
                {check.models.map((m) => (
                  <p key={m.name} className="small">
                    Model {m.name}, in <span className="mono">models/{m.where}</span>: download it in Settings → Setup.
                  </p>
                ))}
              </div>
            </section>
          )}

          <Step
            n={1}
            title="The video"
            done={video ? 'Added' : false}
            sub={remake ? 'Up to 14 s at a time. The camera, cuts, motion and soundtrack stay. Click it to trim or crop.' : 'It needs a soundtrack; longer videos run in several H3 clips. Click it to trim or crop.'}
          >
            <DropZone
              filled={!!video}
              empty="Drop the video to change here"
              onFiles={async ([file]) => setVideo({ kind: 'video', path: file, info: await window.ivstudio.media.probe(file).catch(() => null) })}
            >
              {video ? (
                <div className="voice-control">
                  <MediaTile item={video} label="Source" onEdit={() => setEditing(true)} onRemove={() => setVideo(null)} />
                  {video.section?.length ? (
                    <span className="small dim">
                      The clip from your edit: {video.section.start.toFixed(2)} to {(video.section.start + video.section.length).toFixed(2)} s of it.
                    </span>
                  ) : null}
                </div>
              ) : (
                <div className="media-actions">
                  <button className="btn btn-small" onClick={pickVideo}>
                    + Source video
                  </button>
                </div>
              )}
            </DropZone>
          </Step>

          {!oldEngine && mode === 'swap' && (
            <Step n={2} title="How to swap" sub="Three ways. Each says what goes in, what comes out and where it runs.">
              <Choices label="How to swap" className="flow-three replace-swap-ways" value={swapWay} onChange={pickSwapWay} options={SWAP_WAYS} />
            </Step>
          )}
          {h3Swap && <H3Swap key={swapWay} engine={swapWay === 'muse' ? 'muse2' : 'h3'} video={video} notify={notify} toCreate={filmShotToCreate} from={flowFrom} onAction={setFlowAction} />}
          {remake && !h3Swap && <RemakeFlow kind={mode} video={video} notify={notify} onStarted={loadHistory} from={flowFrom} onAction={setFlowAction} />}

          {!remake && mode === 'object' && (
            <Step n={2} title="What changes">
              <div className="segmented">
                {OBJECT_MODES.map(([id, label]) => (
                  <button key={id} className={obj.mode === id ? 'on' : ''} onClick={() => setObj({ ...obj, mode: id })}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="row">
                <span className="row-label">{obj.mode === 'background' ? 'What stays' : 'What'}</span>
                <input value={obj.target} placeholder={obj.mode === 'background' ? 'person' : 'hair, the jacket, the car (commas for several)'} onChange={(e) => setObj({ ...obj, target: e.target.value })} />
              </div>
              {obj.mode !== 'remove' && (
                <div className="row">
                  <span className="row-label">{obj.mode === 'background' ? 'New place' : 'Becomes'}</span>
                  <input value={obj.changeTo} placeholder={obj.mode === 'background' ? 'a rainy Tokyo street at night' : 'short bleached hair'} onChange={(e) => setObj({ ...obj, changeTo: e.target.value })} />
                </div>
              )}
              {obj.mode === 'remove' && (
                <div className="row">
                  <span className="row-label">Shows instead</span>
                  <input value={obj.changeTo} placeholder="optional: what fills the space" onChange={(e) => setObj({ ...obj, changeTo: e.target.value })} />
                </div>
              )}
            </Step>
          )}

          {mode === 'finish' && (
            <Step n={2} title="Finish">
              <div className="segmented">
                <button className={finish === 'faces' ? 'on' : ''} onClick={() => setFinish('faces')}>
                  Fix faces
                </button>
                <button className={finish === 'colours' ? 'on' : ''} onClick={() => setFinish('colours')}>
                  Fix colours
                </button>
              </div>
              {finish === 'faces' ? (
                <>
                  <p className="small dim">H3 draws faces poorly when the person is small. This redraws the face at close-up size from a picture of them, then pastes it back.</p>
                  <div className="segmented">
                    <button className={faceStyle === 'photo' ? 'on' : ''} onClick={() => setFaceStyle('photo')}>
                      Match the picture
                    </button>
                    <button className={faceStyle === 'mouth' ? 'on' : ''} onClick={() => setFaceStyle('mouth')}>
                      Follow the mouth
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="small dim">Softens H3's harsh look without an H3 run: less fine detail contrast, then a filmic tone curve on every frame.</p>
                  <div className="row">
                    <span className="row-label">Detail</span>
                    <input type="range" min={-1} max={1} step={0.05} value={detail} onChange={(e) => setDetail(Number(e.target.value))} />
                    <span className="mono small">{detail.toFixed(2)}</span>
                  </div>
                </>
              )}
            </Step>
          )}

          {!remake && showPictures && (
            <Step n={mode === 'finish' || mode === 'object' ? 3 : 2} title={mode === 'finish' ? 'The face' : mode === 'object' ? 'Or show it (optional)' : 'Who goes in'}>
              <div className="media-actions">
                <button className="btn btn-small" onClick={addPicture}>
                  + Picture
                </button>
                {mode !== 'object' &&
                  faces.map((f) => (
                    <button key={f.id} className="btn btn-small" onClick={() => useFace(f)}>
                      {f.name}
                    </button>
                  ))}
              </div>
              {pictures.length > 0 && (
                <div className="media-tiles">
                  {pictures.map((p, i) => (
                    <div key={`${p.path}${i}`} className="media-tile">
                      <div className="media-thumb">
                        <img src={fileUrl(p.path)} alt="" />
                      </div>
                      {mode !== 'finish' && mode !== 'object' && <input className="small" value={p.role} placeholder={mode === 'people' ? 'who: the woman on the left' : 'who to replace (optional)'} onChange={(e) => setPictures(pictures.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} />}
                      <button className="media-remove" aria-label="Remove" onClick={() => setPictures(pictures.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {mode === 'person' && characters.length > 0 && (
                <div className="row">
                  <span className="row-label">Character LoRA</span>
                  <select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                    <option value="">None (the picture alone)</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {charPreset && <p className="small dim">{charPreset.name}'s LoRA joins the run at {charPreset.strength}, which holds their face and voice more firmly than a picture alone.</p>}
              {mode === 'people' && pictures.length === 2 && (
                <label className="me-snap small">
                  <input type="checkbox" checked={run.onePass} onChange={(e) => setRun({ ...run, onePass: e.target.checked })} /> One pass per person (better likeness, about twice as long)
                </label>
              )}
            </Step>
          )}

          {!remake && mode !== 'finish' && (
            <details className="block replace-settings">
              <summary className="mono label">Settings</summary>
              <div className="row">
                <span className="row-label">Resolution</span>
                <div className="segmented">
                  {meta.resolutions.map((r) => (
                    <button key={r} className={run.resolution === r ? 'on' : ''} onClick={() => setRun({ ...run, resolution: r })}>
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div className="row">
                <span className="row-label">Motion detail</span>
                <div className="segmented">
                  {[512, 768, 1376].map((m) => (
                    <button key={m} className={run.motion === m ? 'on' : ''} onClick={() => setRun({ ...run, motion: m })}>
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              {run.motion > 512 && <p className="small pink">Larger motion references need much more GPU memory; on a 24 GB card 768 can slow each step to minutes.</p>}
              <div className="row">
                <span className="row-label">Clip length</span>
                <input className="mini" type="number" min={2.5} max={15} step={0.5} value={run.clipSeconds} onChange={(e) => setRun({ ...run, clipSeconds: Number(e.target.value) })} />
              </div>
              <div className="row">
                <span className="row-label">Mask edge</span>
                <div className="segmented">
                  {['tight', 'normal', 'loose'].map((m) => (
                    <button key={m} className={run.margin === m ? 'on' : ''} onClick={() => setRun({ ...run, margin: m })}>
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <div className="row">
                <span className="row-label">Seed</span>
                <input className="mini" type="number" value={run.seed} onChange={(e) => setRun({ ...run, seed: Number(e.target.value) })} />
              </div>
              {mode !== 'object' && (
                <>
                  <label className="me-snap small">
                    <input type="checkbox" checked={run.noLipSync} onChange={(e) => setRun({ ...run, noLipSync: e.target.checked })} /> No lip-sync (the people don't talk or sing along)
                  </label>
                  <label className="me-snap small">
                    <input type="checkbox" checked={run.hatFix} onChange={(e) => setRun({ ...run, hatFix: e.target.checked })} /> Hat fix (include hats in the mask)
                  </label>
                </>
              )}
            </details>
          )}

          {!remake && mode !== 'finish' && (
            <div className="replace-go">
              <button className="btn btn-small" disabled={!video || !check?.ready || !!busy || (mode === 'object' && !obj.target)} onClick={() => start('mask')}>
                Check the mask
              </button>
              <span className="small dim">Shows what will be redrawn, in about a minute.</span>
            </div>
          )}

          {/* the old engine, folded away; open while it's on, so the way back is in view */}
          <details className="pk-fold replace-more" open={oldEngine}>
            <summary>
              <b>More</b> <span className="dim">· the old engine (masks), for comparison</span>
            </summary>
            <div className="pk-fold-body">
              <label className="me-snap small">
                <input type="checkbox" checked={oldEngine} onChange={(e) => switchEngine(e.target.checked)} /> Use the old engine (masks, for comparison; it goes in a later version)
              </label>
              <p className="small dim">The old engine redraws only the person or thing you choose, clip by clip, and can check its mask first.</p>
            </div>
          </details>
          <p className="small dim replace-foot">Only replace people with characters you made, or with someone's consent.</p>
        </div>

        <Summary
          label="Your result"
          kind={way}
          inout={{ input, output }}
          frame={<SummaryFrame aspect="16:9" src={video && fileUrl(video.path)} video={!!video} tag={len ? `${Math.round(len)} s` : null} empty="No video yet" />}
          facts={facts}
          action={action}
        />
      </div>
      <SummaryDock facts={facts} action={action} />

      {history.length > 0 && (
        <Group id="replace-runs" className="replace-runs" title="Your runs" sub="Every replace you've run, newest first. Send one to Edit or show it in its folder." count={history.length}>
          <div className="tp-runs">
            {history.map((j) => {
              const fin = j.outputs?.find((o) => o.kind === 'final')
              const [st, words] = runStatus(j)
              return (
                <div key={j.id} className="tp-run">
                  <div className="tp-run-media">{fin ? <video src={fin.path ? fileUrl(fin.path) : media(fin.url)} controls preload="metadata" /> : <span className="tp-run-wait" aria-hidden="true" />}</div>
                  <div className="tp-run-body">
                    <span className="tp-run-name">{j.projectName}</span>
                    <span className={`small ${j.status === 'error' ? 'pink' : 'dim'}`}>{j.status === 'error' && j.error ? j.error : [j.engine === 'remake' ? 'Remake' : null, dayOf(j.createdAt)].filter(Boolean).join(' · ')}</span>
                  </div>
                  <StatusPill status={st}>{words}</StatusPill>
                  <div className="tp-run-acts">
                    {fin && (
                      <button className="btn" onClick={() => R.toEdit(fin, j.projectName).then(() => notify('Added to a new edit on the Edit page.', 'info'), (err) => notify(err.message))}>
                        Send to Edit
                      </button>
                    )}
                    {fin && (
                      <button className="btn" onClick={() => window.ivstudio.files.reveal(fin)}>
                        Show in folder
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Group>
      )}

      {editing && video && <MediaEditor item={video} hint="Keep the part to swap. Each H3 clip is up to 15 s; longer parts run as several clips." onApply={(v) => (setVideo({ ...v, section: null }), setEditing(false))} onClose={() => setEditing(false)} notify={notify} />}
    </div>
  )
}
