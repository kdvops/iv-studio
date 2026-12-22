import { useEffect, useMemo, useState } from 'react'
import { fileUrl } from './edit/model'
import { ask } from './Confirm'
import { Step, Choices, DropZone, Summary, SummaryDock, SummaryFrame, StageDrop, ToolFlow, WorkflowNeeds } from './FlowKit'
import { Group, RunsDot, StatusPill } from './PageKit'
import { Field } from './edit/ClipFx'
import Stage from './Stage'
import { mediaKind, renderPopupOn, startRender } from '../renders'

// Workflows → Effects: a photo becomes a short clip, three ways (Freefield's apps, freefield.js): an effect from a
// gallery (Wan 2.1 and its effect LoRAs), a transformation that keeps the face (Flux 3 Klein + LTX-2.5), or a
// transition from one picture into another (LTX-2.5). Every result is kept on this page and in the Library.
// On the tool-page template (all-pages redesign, step 8): What you bring, How (the three kinds, then the effects in
// groups with the rest behind "+ more"), What you get (shape and length), the fine-tune fields under More, and the
// Your clip card with the one button.
const MODES = [
  ['effects', 'Effect', 'Something happens to the photo: Cakeify, explode, money rain, a 360° orbit…'],
  ['morph', 'Transformation', 'It becomes a new version of itself and keeps the face.'],
  ['transitions', 'Transition', 'One picture turns into another.']
]
// what each kind runs on (the apps' own models, above)
const ENGINE = { effects: 'Wan 2.1 with effect LoRAs', morph: 'Flux 3 Klein and LTX-2.5', transitions: 'LTX-2.5' }
// the effect gallery in groups (the app's own option values); one not listed here lands in "More effects"
const GROUPS = {
  effects: [
    ['camera', 'Camera moves', 'the camera does something big', ['orbit-360', 'bullet-time', 'crane-up', 'dolly-zoom', 'crash-zoom-in', 'arc-shot', 'car-chase', 'crane-down', 'crane-over-head', 'hero-run']],
    ['squash', 'Squash, blow up and more', 'something happens to them', ['cakeify', 'explode', 'inflate', 'crush', 'deflate', 'electrify', 'rotate', 'squish']],
    ['faces', 'Faces and moods', 'how they feel, and what’s around them', ['laughing', 'angry', 'money-rain', 'crying', 'puppies', 'steam']]
  ]
}
// how many of a group show before "+ more"
const SHOWN = { camera: 5, squash: 4, faces: 3, all: 8, other: 8 }
// the fields that say what you get; the rest are fine-tuning, under More
const GET = ['aspect', 'frames', 'duration']
const ASPECT = { portrait: '9:16', landscape: '16:9', square: '1:1' }
const IMAGE = /\.(png|jpe?g|webp|bmp)$/i
const base = (p) => String(p).split(/[\\/]/).pop()
const dayOf = (at) => {
  const d = at ? new Date(at) : null
  return d && !isNaN(d) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''
}

export default function Effects({ notify, go, openEdit }) {
  const [metas, setMetas] = useState({})
  const [status, setStatus] = useState({})
  const [mode, setMode] = useState('effects')
  const [photo, setPhoto] = useState(null)
  const [last, setLast] = useState(null)
  const [values, setValues] = useState({})
  const [runs, setRuns] = useState([])
  const [working, setWorking] = useState(0)
  const [opened, setOpened] = useState({}) // groups showing all their effects
  const reload = () => window.ivstudio.clipfx.runs().then((all) => setRuns(all.filter((r) => MODES.some(([m]) => m === r.fx))), () => {})
  useEffect(() => {
    window.ivstudio.clipfx.meta().then((all) => setMetas(Object.fromEntries(all.filter((m) => MODES.some(([id]) => id === m.fx)).map((m) => [m.fx, m]))))
    window.ivstudio.clipfx.status().then(setStatus, () => {})
    reload()
  }, [])
  const meta = metas[mode]
  useEffect(() => {
    if (meta) setValues(Object.fromEntries((meta.inputs || []).filter((i) => i.default !== undefined && !['image', 'video'].includes(i.type)).map((i) => [i.id, i.default])))
  }, [mode, meta?.fx])
  const choice = meta?.inputs.find((i) => i.id === 'effect')
  const fields = useMemo(() => (meta?.inputs || []).filter((i) => !['image', 'video', 'seed'].includes(i.type) && i.id !== 'effect'), [meta])
  const getFields = fields.filter((i) => GET.includes(i.id))
  const tuneFields = fields.filter((i) => !GET.includes(i.id))
  // the chosen kind's options in their groups, every option in exactly one
  const groups = useMemo(() => {
    if (!choice) return []
    const opts = choice.options || []
    const defs = GROUPS[mode]
    if (!defs) return [['all', mode === 'morph' ? 'Transformations' : choice.label, null, opts]]
    const listed = new Set(defs.flatMap((d) => d[3]))
    const out = defs.map(([id, title, sub, ids]) => [id, title, sub, ids.map((v) => opts.find((o) => o.value === v)).filter(Boolean)])
    const rest = opts.filter((o) => !listed.has(o.value))
    if (rest.length) out.push(['other', 'More effects', null, rest])
    return out.filter((g) => g[3].length)
  }, [choice, mode])
  const st = status[mode]
  const blocked = !st ? 'Checking ComfyUI…' : st.ready ? null : st.missingNodes?.length ? 'Needs node packs: Settings → Setup → Install missing node packs, then restart ComfyUI.' : st.missingModels?.length ? `Needs ${st.missingModels.join(', ')}: download on Setup.` : st.error || 'Not set up.'
  const need2 = mode === 'transitions'
  const ready = !blocked && photo && (!need2 || last)
  function dropped(files) {
    const pics = files.filter((f) => IMAGE.test(f))
    if (!pics.length) return
    if (need2 && photo && !last) setLast(pics[0])
    else {
      setPhoto(pics[0])
      if (need2 && pics[1]) setLast(pics[1])
    }
  }
  async function pick(setter) {
    const [f] = (await window.ivstudio.files.pick('picture')) || []
    if (f) setter(f)
  }
  async function run() {
    setWorking((n) => n + 1)
    // the render pop-up while it works, and the ready drop when it's done (RenderHub.jsx)
    if (!renderPopupOn()) notify(`${meta.label}: working. It lands under Your clips when it's done (a few minutes).`, 'info')
    try {
      const call = window.ivstudio.clipfx.run({ fx: mode, file: photo, last: need2 ? last : null, values })
      startRender({
        kind: 'task',
        id: `effects:${mode}:${Date.now()}`,
        promise: call,
        name: meta.label,
        open: { page: 'effects' },
        what: 'effect',
        media: (r) => {
          const main = r?.files?.find((x) => x.kind === 'video') || r?.files?.[0]
          return main ? { kind: mediaKind(main.file), file: main.file } : null
        }
      })
      await call
    } catch (err) {
      notify(err.message)
    } finally {
      setWorking((n) => n - 1)
      reload()
    }
  }
  async function toEdit(r) {
    try {
      const f = r.files.find((x) => x.kind === 'video') || r.files[0]
      const e = await window.ivstudio.library.toEdit({ file: { path: f.file }, label: r.title, type: 'video' })
      openEdit?.(e.id)
    } catch (err) {
      notify(err.message)
    }
  }
  async function remove(r) {
    if (!(await ask({ title: `Delete “${r.title}”?`, message: 'Its video in IV Studio’s data folder goes too.', confirm: 'Delete', danger: true }))) return
    await window.ivstudio.clipfx.deleteRun(r.id).catch((err) => notify(err.message))
    reload()
  }
  const aspect = ASPECT[values.aspect] || '9:16'
  const lookName = choice?.options.find((o) => o.value === values.effect)?.label
  const lengthIn = meta?.inputs.find((i) => i.id === 'frames')
  const seconds = lengthIn ? lengthIn.options?.find((o) => o.value === values.frames)?.label : values.duration != null ? `${values.duration} s` : null
  const facts = [
    choice && ['Look', lookName || '…'],
    ['Engine', ENGINE[mode]],
    ['Runs on', <RunsDot runs="free" label="This PC, free" />],
    ['Picture', photo ? base(photo) : 'none yet'],
    need2 && ['Last frame', last ? base(last) : 'none yet'],
    ['Then', 'Kept here and in the Library']
  ].filter(Boolean)
  const inout = {
    input: [photo ? 'Your photo' : 'A photo', need2 && (last ? 'your last frame' : 'a last frame')].filter(Boolean).join(' and '),
    output: [seconds ? `A ${seconds}` : 'A short', mode === 'transitions' ? 'transition' : lookName ? lookName.charAt(0).toLowerCase() + lookName.slice(1) : 'clip'].join(' ') + (values.aspect ? `, ${aspect}` : '')
  }
  const action = { label: working ? `Working (${working})…` : meta ? `Make the ${meta.label.toLowerCase()}` : 'Make it', onClick: run, disabled: !ready }
  const optionCard = (o) => (
    <button key={o.value} role="radio" aria-checked={values.effect === o.value} className={`effect-chip ${values.effect === o.value ? 'on' : ''}`} onClick={() => setValues((s) => ({ ...s, effect: o.value }))}>
      {o.label}
    </button>
  )
  return (
    <div className="effects-page create-v2 flow-page">
      <Stage compact effect="burst" art="effects" title="Effects" kicker="A photo, made into a moment" help="effects" back={{ label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="A photo" output="A short clip, 2 to 8 s" runs="free" />
        <StageDrop onFiles={dropped}>
          <span className="stage-drop-text">{photo ? base(photo) : 'Drop a photo here'}</span>
          <button className="btn btn-small" onClick={() => pick(setPhoto)}>
            + A photo
          </button>
        </StageDrop>
        <WorkflowNeeds page="effects" />
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step
            n={1}
            title="What you bring"
            done={photo && (!need2 || last) ? 'Added' : false}
            sub={need2 ? 'The first frame and the last; the clip morphs from one into the other.' : 'A clear photo: one subject, well lit. A Transition also asks for the picture it turns into.'}
          >
            <div className="effects-photos">
              <DropZone onFiles={dropped} filled={!!photo} empty={need2 ? 'Drop the first frame here' : 'Drop a photo here'}>
                {photo && <img className="effects-photo" src={fileUrl(photo)} alt="" />}
                <div className="media-actions">
                  <button className="btn btn-small" onClick={() => pick(setPhoto)}>
                    {photo ? 'Another picture' : need2 ? '+ First frame' : '+ A photo'}
                  </button>
                </div>
              </DropZone>
              {need2 && (
                <DropZone onFiles={(fs) => fs.filter((f) => IMAGE.test(f))[0] && setLast(fs.filter((f) => IMAGE.test(f))[0])} filled={!!last} empty="Drop the last frame here">
                  {last && <img className="effects-photo" src={fileUrl(last)} alt="" />}
                  <div className="media-actions">
                    <button className="btn btn-small" onClick={() => pick(setLast)}>
                      {last ? 'Another picture' : '+ Last frame'}
                    </button>
                  </div>
                </DropZone>
              )}
            </div>
          </Step>

          <Step n={2} title="How" sub="Pick what happens.">
            <Choices label="Kind" options={MODES.map(([id, name, about]) => ({ id, name, about, extra: metas[id]?.inputs.find((i) => i.id === 'effect')?.options?.length || null }))} value={mode} onChange={setMode} className="flow-three" />
            {blocked && st && <p className="small pink">{blocked}</p>}
            {choice && (
              <div className="effect-gallery effects-groups" role="radiogroup" aria-label={choice.label}>
                {groups.map(([id, title, sub, opts]) => {
                  const all = opened[id] || opts.length <= (SHOWN[id] || 8) + 1
                  const shown = all ? opts : opts.slice(0, SHOWN[id] || 8)
                  const hidden = all ? [] : opts.slice(SHOWN[id] || 8)
                  // the picked one always shows
                  const picked = hidden.find((o) => o.value === values.effect)
                  const rest = hidden.filter((o) => o !== picked)
                  return (
                    <div key={id} className="effects-group">
                      <h3 className="effects-group-head">
                        {title}{' '}
                        <span className="small dim">
                          {opts.length}
                          {sub ? ` · ${sub}` : ''}
                        </span>
                      </h3>
                      <div className="effects-group-cards">
                        {shown.map(optionCard)}
                        {picked && optionCard(picked)}
                        {rest.length > 0 && (
                          <button className="effect-chip effects-more-btn" aria-expanded="false" onClick={() => setOpened((s) => ({ ...s, [id]: true }))}>
                            + {rest.length} more: {rest.map((o) => o.label.charAt(0).toLowerCase() + o.label.slice(1)).join(', ')}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Step>

          <Step n={3} title="What you get" sub={!meta ? 'Pick a kind first.' : values.aspect ? 'Your photo is center-cropped to the shape.' : 'How long the clip runs.'}>
            <div className="fx-form">
              {getFields.map((input) => (
                <Field key={input.id} input={input} value={values[input.id]} onChange={(v) => setValues((s) => ({ ...s, [input.id]: v }))} />
              ))}
            </div>
          </Step>

          {tuneFields.length > 0 && (
            <details className="pk-fold effects-more">
              <summary>
                <b>More</b> <span className="dim">· {tuneFields.map((i) => (i.label || i.id).toLowerCase()).join(', ')}. Leave these as they are for a first try.</span>
              </summary>
              <div className="pk-fold-body fx-form">
                {tuneFields.map((input) => (
                  <Field key={input.id} input={input} value={values[input.id]} onChange={(v) => setValues((s) => ({ ...s, [input.id]: v }))} />
                ))}
              </div>
            </details>
          )}
        </div>

        <Summary label="Your clip" kind={meta?.label} inout={inout} frame={<SummaryFrame aspect={aspect} src={photo && fileUrl(photo)} tag={meta?.label} />} facts={facts} action={action} note={blocked} />
      </div>
      <SummaryDock facts={facts} action={action} />

      {runs.length > 0 && (
        <Group id="effects-runs" className="effects-runs" title="Your clips" sub="Every result is kept, here and in the Library." count={runs.length}>
          <div className="tp-runs">
            {runs.map((r) => {
              const v = r.files?.find((f) => f.kind === 'video')
              const [stId, words] = r.status === 'error' ? ['next', 'Failed'] : v ? ['done', 'Finished'] : ['run', 'Working']
              return (
                <div key={r.id} className="tp-run">
                  <div className="tp-run-media">{v ? <video src={fileUrl(v.file)} controls loop preload="metadata" /> : <span className="tp-run-wait" aria-hidden="true" />}</div>
                  <div className="tp-run-body">
                    <span className="tp-run-name">{r.title}</span>
                    <span className={`small ${r.status === 'error' ? 'pink' : 'dim'}`}>{r.status === 'error' ? `Failed: ${r.error}` : [r.label, dayOf(r.createdAt)].filter(Boolean).join(' · ')}</span>
                  </div>
                  <StatusPill status={stId}>{words}</StatusPill>
                  <div className="tp-run-acts">
                    {v && (
                      <button className="btn" onClick={() => toEdit(r)}>
                        Add to an edit
                      </button>
                    )}
                    {v && (
                      <button className="btn" onClick={() => window.ivstudio.files.reveal({ path: v.file })}>
                        Show file
                      </button>
                    )}
                    <button className="btn" onClick={() => remove(r)}>
                      Delete
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </Group>
      )}
    </div>
  )
}
