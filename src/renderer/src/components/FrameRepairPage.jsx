import { useEffect, useState } from 'react'
import { fileUrl } from './edit/model'
import { Step, DropZone, Summary, SummaryDock, SummaryFrame, StageDrop, WorkflowNeeds } from './FlowKit'
import FrameRepair from './edit/FrameRepair'
import Stage from './Stage'
import ModelPicker from './ModelPicker'
import { modelCover } from '../modelCovers'
import { openProviders } from './Providers'

// Repair frames as a workflow (Workflows → Repair frames): pick a video, pick who redraws, and the same frame repair
// panel Edit opens from a clip's right-click menu (edit/FrameRepair.jsx, src/service/framerepair.js) opens on the
// whole video. Applying writes a new copy; the original file is never changed. The copy can go straight to Edit.
const VIDEO = /\.(mp4|mov|m4v)$/i
const base = (p) => String(p).split(/[\\/]/).pop()
const ENGINES = [
  ['codex', 'ChatGPT Images', 'Through Codex, on your ChatGPT plan.', 'plan'],
  ['hf', 'Nano Banana 3', 'On your Higgsfield plan. Priced in credits before it sends.', 'Higgsfield'],
  ['fal', 'Nano Banana 3', 'On your fal.ai key. Priced in dollars before it sends.', 'fal.ai'],
  ['comfy', 'Nano Banana 3', 'On your Comfy credits, through ComfyUI. Priced before it sends.', 'Comfy']
]

export default function FrameRepairPage({ notify, openEdit, go }) {
  const [file, setFile] = useState(null)
  const [recent, setRecent] = useState([])
  const [engines, setEngines] = useState({ codex: true })
  const [engine, setEngine] = useState('codex')
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState(null) // the repaired copy (an Edit media entry: { id, path, name })
  useEffect(() => {
    window.ivstudio.library
      .all()
      .then((items) => setRecent((items || []).filter((i) => i.type === 'video' && VIDEO.test(i.file?.path || '')).sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 8)))
      .catch(() => {})
    window.ivstudio.frameRepair
      .engines?.()
      .then((e) => e && setEngines(e))
      .catch(() => {})
  }, [])
  const pick = async () => {
    const files = await window.ivstudio.files.pick('video')
    const f = (Array.isArray(files) ? files : files ? [files] : []).map((x) => x.path || x)[0]
    if (f) choose(f)
  }
  const choose = (f) => {
    if (!VIDEO.test(f)) return notify('Frame repair takes an MP4, MOV or M4V video.')
    setFile(f)
    setResult(null)
  }
  const dropped = (paths) => {
    const f = paths.find((p) => VIDEO.test(p))
    if (f) choose(f)
    else notify('Drop an MP4, MOV or M4V video.')
  }
  const toEdit = async () => {
    try {
      const e = await window.ivstudio.library.toEdit({ file: { path: result.path }, label: `${base(file).replace(/\.[^.]+$/, '')} · repaired`, type: 'video' })
      openEdit(e.id)
    } catch (err) {
      notify(err.message)
    }
  }
  const engineModels = ENGINES.map(([id, name, about, who]) => ({
    id,
    name,
    tag: id === 'codex' ? 'Default' : who,
    line: about,
    good: 'Redraws only the patch you mark, and keeps the rest of the frame',
    group: 'online',
    runs: id === 'codex' ? 'agent' : 'paid',
    cost: id === 'codex' ? 'Your ChatGPT plan' : 'Price shown first',
    sample: modelCover(id === 'codex' ? 'chatgpt' : 'nano-banana-3'),
    unset: !engines[id],
    setup: () => (
      <button className="btn btn-primary" onClick={() => openProviders(go, { hf: 'hf-plan', fal: 'fal', comfy: 'comfy' }[id])}>
        Set it up in Settings
      </button>
    )
  }))
  const label = ENGINES.find(([id]) => id === engine)
  const facts = [
    ['Video', file ? base(file) : 'none yet'],
    ['Finds problems', 'On this PC'],
    ['Redraws with', `${label[1]}${label[0] === 'codex' ? '' : ` · ${label[3]}`}`],
    ['Original', 'Never changed']
  ]
  const action = {
    label: !file ? 'Pick a video first' : 'Open frame repair',
    disabled: !file || open,
    onClick: () => setOpen(true)
  }

  return (
    <div className="framerepair-page create-v2 flow-page">
      <Stage compact effect="film" art="framerepair" title="Repair frames" kicker="Fix the frames where hands or faces go wrong" help="framerepair" back={{ label: 'Workflows', onClick: () => go('workflows') }}>
        <StageDrop onFiles={dropped}>
          <span className="stage-drop-text">{file ? base(file) : 'Drop a video here'}</span>
          <button className="btn btn-small" onClick={pick}>
            + A video
          </button>
        </StageDrop>
        <WorkflowNeeds page="framerepair" />
      </Stage>

      <p className="small dim cast-lede">IV Studio scans the video on this PC for flicker, lost detail and, if you like, wrong hands and faces. You pick up to nine frames, a picture model redraws just that patch, and it’s blended into a new copy.</p>
      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="The video" sub="An MP4, MOV or M4V up to 3 minutes and 4K, at a steady frame rate.">
            <DropZone onFiles={dropped} filled={!!file} empty="Drop a video here">
              {file && (
                <div className="fr-page-pick">
                  <video src={`${fileUrl(file)}#t=0.5`} controls preload="metadata" />
                  <span className="mono small dim">{base(file)}</span>
                </div>
              )}
              <div className="media-actions">
                <button className="btn btn-small" onClick={pick}>
                  {file ? 'Pick another video' : '+ A video from this PC'}
                </button>
              </div>
            </DropZone>
            {recent.length > 0 && (
              <>
                <p className="small dim fr-page-recent-head">Or one of your newest renders:</p>
                <div className="fr-page-recent">
                  {recent.map((r) => (
                    <button key={r.key} className={`fr-page-tile ${file === r.file.path ? 'on' : ''}`} onClick={() => choose(r.file.path)} aria-pressed={file === r.file.path} title={r.label}>
                      <video src={`${fileUrl(r.file.path)}#t=0.5`} muted preload="metadata" />
                      <span className="small">{r.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </Step>

          <Step n={2} title="Who redraws the frames" sub="Only the small patch you pick is sent, never the whole video. You can change this inside the panel too.">
            <ModelPicker title="Who redraws the frames" models={engineModels} value={engine} onPick={setEngine} />
            {engines.localOnly && <p className="small pink">Local only is on, so nothing can be sent. You can still load a grid you redrew yourself.</p>}
          </Step>

          <Step n={3} title="Repair" sub="The panel finds likely problem frames, you place a patch over the fault, preview the grid, redraw it and pick which frames to keep.">
            {result ? (
              <div className="fr-page-done">
                <video src={fileUrl(result.path)} controls preload="metadata" />
                <p className="small">Repaired copy saved. The original video is unchanged.</p>
                <div className="media-actions flow-left">
                  <button className="btn btn-small btn-primary" onClick={toEdit}>
                    Open it in Edit
                  </button>
                  <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(result.path)}>
                    Show in folder
                  </button>
                  <button
                    className="btn btn-small"
                    onClick={() => {
                      setFile(result.path)
                      setResult(null)
                      setOpen(true)
                    }}
                  >
                    Repair more frames in the copy
                  </button>
                </div>
              </div>
            ) : (
              <p className="small dim">{file ? 'Ready. Open frame repair to start.' : 'Pick a video first.'}</p>
            )}
          </Step>
        </div>

        <Summary label="Repair frames" kind={label[1]} frame={<SummaryFrame aspect="16:9" src={file && fileUrl(file)} video={!!file} tag={file ? base(file) : null} empty="No video yet" />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
      {open && file && (
        <FrameRepair
          key={file}
          clip={{ id: 'workflow', in: 0, out: 1e9 }}
          file={file}
          time={0}
          engine={engine}
          onClose={() => setOpen(false)}
          onApply={(media) => {
            setOpen(false)
            setResult(media)
            notify('Repaired copy saved. The original video is unchanged.', 'info')
          }}
        />
      )}
    </div>
  )
}
