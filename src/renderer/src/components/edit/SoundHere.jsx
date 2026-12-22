import { useEffect, useState } from 'react'
import { STRETCH, checkStretch } from '../../../../service/soundhere'
import MicButton from '../MicButton'

// Edit → right-click a clip → Sound for this stretch… (issue #60): sound effects, an ambience or both for 1 to 30 s
// of a clip, made by Stable Audio 3 on this PC's ComfyUI. The main process makes it and lands it on a free audio
// track at the stretch's start (src/service/soundhere.js), even if the person has left Edit by then. The Sounds page
// opens the same dialog for part of a video file; that sound lands in a new edit with the video.

const KINDS = [
  ['sfx', 'Sound effects', 'Things that happen: a door, footsteps, a crash'],
  ['ambience', 'Ambience', 'The air of the place: rain, a crowd, wind'],
  ['both', 'Both', 'The place and what happens in it, in one sound']
]
const EXAMPLE = {
  sfx: 'A heavy wooden door slams shut in a stone hallway, a short echo after.',
  ambience: 'Steady rain on a tin roof, distant rolling thunder, water dripping from a gutter close by.',
  both: 'Steady rain on a tin roof with distant thunder; halfway through, a heavy wooden door slams shut close by.'
}

// the same words the Sounds page uses when Stable Audio 3 isn't set up, with the way to its setup
export const notReadyText = (st) =>
  !st || st.ready
    ? null
    : st.error
      ? `ComfyUI isn't answering: ${st.error}`
      : st.missingNodes?.length
        ? `This ComfyUI has no ${st.missingNodes.join(', ')}. Update ComfyUI first.`
        : `Sounds need ${st.missing.map((m) => m.label).join(' and ')}. Download ${st.missing.length === 1 ? 'it' : 'them'} on the Sounds page first.`

const fileName = (f) => String(f || '').split(/[\\/]/).pop()

// spec: { clip, from, to } (times on the timeline), or { file, from, to } (times in a video file, from the Sounds page)
export function SoundDialog({ edit, spec, notify, onStart, onClose, go }) {
  const c = edit?.clips.find((x) => x.id === spec.clip)
  const onFile = !!spec.file
  const [kind, setKind] = useState('sfx')
  const [from, setFrom] = useState(spec.from)
  const [to, setTo] = useState(spec.to)
  const [idea, setIdea] = useState('')
  const [description, setDescription] = useState('')
  const [filled, setFilled] = useState(null) // 'soundscape' | 'prompt': where the words it opened with came from
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    window.ivstudio.sounds.status().then(setStatus, (err) => setStatus({ ready: false, error: err.message }))
    // what the clip's own render says it sounds like: an H3 soundscape is already a sound description, so it opens
    // as one (effects and ambience together); any other prompt opens as a few words for Write it for me
    window.ivstudio.sounds
      .wordsFor(onFile ? { file: spec.file } : { editId: edit.id, clip: spec.clip })
      .then((w) => {
        if (w?.description) setDescription((d) => d || w.description), setKind('both'), setFilled('soundscape')
        else if (w?.idea) setIdea((i) => i || w.idea), setFilled('prompt')
      })
      .catch(() => {})
    const esc = (e) => e.key === 'Escape' && (e.stopImmediatePropagation(), onClose())
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [])

  let length = 0
  let problem = null
  try {
    length = checkStretch(from, to).length
  } catch (err) {
    problem = err.message
  }
  const notReady = notReadyText(status)
  const needsModels = !!status && !status.ready && !status.error && !status.missingNodes?.length && status.missing?.length > 0

  // "Write it for me": the person's writer (Settings → Prompt writer) turns a few words into a full description
  async function write() {
    setBusy('Writing…')
    try {
      const r = await window.ivstudio.sounds.write({ idea, kind })
      setDescription(r.description)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }

  async function goMake() {
    setBusy('Starting…')
    try {
      await onStart({ from: Number(from), to: Number(to), kind, description: description.trim(), name: idea.trim() || undefined })
      onClose()
    } catch (err) {
      notify(err.message)
      setBusy(null)
    }
  }

  return (
    <div className="gen-backdrop" onPointerDown={onClose}>
      <div className="gen-dialog" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Sound for this stretch">
        <div className="gen-head">
          <h2>Sound for this stretch</h2>
          <button className="link-btn mono" onClick={onClose}>
            Close ×
          </button>
        </div>
        <p className="small dim">
          {onFile
            ? `For part of ${fileName(spec.file)}. Made on this PC with Stable Audio 3, the length of the stretch. The video goes into a new edit and the sound lands under the stretch on its own audio track; the video's own sound stays as it is.`
            : "Made on this PC with Stable Audio 3, the length of the stretch. It lands on a free audio track at the start of the stretch; the clip's own sound stays as it is."}
        </p>

        <div className="gen-modes">
          {KINDS.map(([id, label, hint]) => (
            <button key={id} className={`mode-card ${kind === id ? 'on' : ''}`} onClick={() => setKind(id)}>
              <span className="mode-name">{label}</span>
              <span className="dim small">{hint}</span>
            </button>
          ))}
        </div>

        <div className="row tight">
          <span className="row-label">Stretch</span>
          <div className="gen-range mono">
            <input type="number" step="0.1" value={from} min={0} max={to} aria-label={onFile ? 'From, in seconds in the video' : 'From, in seconds on the timeline'} onChange={(e) => setFrom(e.target.value)} />
            <span>to</span>
            <input type="number" step="0.1" value={to} min={from} aria-label={onFile ? 'To, in seconds in the video' : 'To, in seconds on the timeline'} onChange={(e) => setTo(e.target.value)} />
            <span className="dim">{onFile ? 's in the video' : 's on the timeline'} · {problem ? '' : `${length.toFixed(1)} s`}</span>
          </div>
        </div>
        {problem && <p className="small error-text">{problem}</p>}

        <div className="gen-write">
          <input value={idea} placeholder="The sound, in a few words" onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && idea.trim() && !busy && write()} />
          <button className="btn btn-small" disabled={!idea.trim() || !!busy} onClick={write}>
            ✦ Write it for me
          </button>
        </div>
        <textarea className="prompt" rows={4} value={description} placeholder={EXAMPLE[kind]} aria-label="What the sound is" onChange={(e) => setDescription(e.target.value)} />
        <MicButton />
        {filled === 'soundscape' && <p className="small dim">From the sound the shot was rendered with. Change it as you like.</p>}
        {filled === 'prompt' && <p className="small dim">The few words are from the shot's prompt. Write it for me turns them into a sound, or write your own.</p>}

        {notReady && (
          <p className="small error-text">
            {notReady}{' '}
            {needsModels && go && (
              <button className="link-btn" onClick={() => (onClose(), go('sounds'))}>
                Open Sounds
              </button>
            )}
          </p>
        )}
        <div className="gen-foot">
          <span className="small dim">
            {STRETCH.min} to {STRETCH.max} s. Usually under a minute on your GPU.{c ? ' Undo takes it off again.' : ''}
          </span>
          <button className="btn btn-primary" disabled={!description.trim() || !!busy || !!problem || !status || !!notReady} onClick={goMake}>
            {busy || 'Make the sound'}
          </button>
        </div>
      </div>
    </div>
  )
}
