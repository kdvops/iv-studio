import { useCallback, useEffect, useRef, useState } from 'react'
import { media } from '../media'
import { Progress } from './Shot'
import Failure from './Failure'
import { FirstRenders } from './Speed'
import Hero from './Hero'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Choices, WorkflowNeeds, ToolFlow, Summary, SummaryDock } from './FlowKit'
import { useRenderPlace } from '../useRenderPlace'
import { AspectTiles } from './CreateKit'
import TileDelete from './TileDelete'
import PromptWriter, { StoryWriter, isWriting } from './PromptWriter'
import { fileUrl } from './edit/model'
import { LoraPicker, LoraThumb, LoraTray, loraTitle, useYours } from './Loras'
import { track } from '../renders'
import { silentTalk, speaks } from '../../../service/sequence'
import MicButton from './MicButton'

const MAX_LORAS = 4 // sequence.js MAX_SEQUENCE_LORAS

const DONE = ['success', 'error', 'cancelled']
const ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
const SIZES = [0.6, 0.9, 1.2]
const RETAKE_MODES = [
  ['both', 'Picture and sound'],
  ['video', 'Picture only'],
  ['audio', 'Sound only']
]
// Measured on an RTX 4090: a 0.4 MP take renders at about 19 s per second of video; time grows with pixels.
// steps: 8 is what the estimate was measured at; fewer steps shorten the drawing, not the loading and decoding
const estimateMinutes = (seconds, mp, steps = 8) => Math.max(1, Math.round(((seconds * 19 * (mp / 0.4)) / 60) * (0.3 + 0.7 * (Math.min(20, Math.max(1, steps || 8)) / 8))))
const newId = () => Math.random().toString(36).slice(2, 8)

// A story's shots, keeping the ids of the shots already there.
const storyShots = (list, shots) => list.map((prompt, k) => ({ id: shots[k]?.id || newId(), prompt, mode: 'text', media: [] }))

// A writer that finishes after its card has gone (GitHub #40) hands its prompt here: to the sequence's editor when
// it's open, else straight into the saved sequence.
const openEditors = new Map() // sequence id -> apply({ shot, prompt } | { list })
async function lateWrite(seqId, result) {
  const apply = openEditors.get(seqId)
  if (apply) return apply(result)
  const { sequence } = await window.ivstudio.sequences.get(seqId)
  const shots = result.list ? storyShots(result.list, sequence.shots) : sequence.shots.map((s) => (s.id === result.shot ? { ...s, prompt: result.prompt } : s))
  await window.ivstudio.sequences.save(seqId, { shots })
}

const SHOT_HINT =
  'Shots join into one continuous video. Describe the place the same way in every shot. Each later shot opens holding the previous shot\'s closing pose for about a second. Lines start straight away and carry through most of the shot; a shot with no line says what is heard instead. Every shot ends settled, with the line finished and about a second to spare. Keep lines to about 15 words for 10 s shots, 27 for 15 s. Write {char} where the character goes; dialogue as <d>[English] Your line.</d>'

// A shot's prompt as plain fields (what happens, the line and its language) and back again. H3's markup ({char},
// <d>[English] ...</d>) stays exactly as the app sends it: splitShot gives null for a prompt the fields can't show and
// put back byte for byte (two lines, a stray tag), and that shot shows its prompt as written instead. Untouched shots
// are never written again, so their saved prompt doesn't change.
const LINE_TAG = /<d>\[([^\]\n<>]+)\]( ?)([^<]*)<\/d>/
// the words that lead into a line (", and says: ", as a line added here starts), kept as they are and left out of
// What happens; any other words before a line stay in What happens
const LEAD = /,?[ \t]+and[ \t]+says:[ \t]*$/
export function splitShot(prompt) {
  const p = String(prompt ?? '')
  const opens = p.split('<d>').length - 1
  if (opens !== p.split('</d>').length - 1 || opens > 1) return null
  let f
  if (!opens) f = { what: p, lead: null, lang: 'English', gap: ' ', line: '', after: '' }
  else {
    const m = p.match(LINE_TAG)
    if (!m) return null
    const before = p.slice(0, m.index)
    const lead = (before.match(LEAD) || before.match(/\s*$/))[0]
    f = { what: before.slice(0, before.length - lead.length), lead, lang: m[1], gap: m[2], line: m[3], after: p.slice(m.index + m[0].length) }
  }
  return joinShot(f) === p ? f : null
}
// A line added to a shot that had none: "…, and says: " after a description, a space after a full stop.
const autoLead = (what) => (!what ? '' : /[.!?…]["”’)]?$/.test(what) ? ' ' : ', and says: ')
export function joinShot(f) {
  if (f.line === '') return f.what + f.after
  const what = f.lead == null ? f.what.replace(/\s+$/, '') : f.what
  // with What happens emptied, the "and says" in front of the line goes too
  const lead = f.lead == null ? autoLead(what) : !what.trim() && LEAD.test(f.lead) ? '' : f.lead
  return `${what}${lead}<d>[${f.lang}]${f.gap}${f.line}</d>${f.after}`
}
// The character's first name in place of {char} in the fields, when that reads back exactly (a prompt that already
// has the name written out keeps {char} on show).
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const nameRe = (name) => new RegExp(`(?<![\\p{L}\\p{N}_{])${escapeRe(name)}(?![\\p{L}\\p{N}_}])`, 'gu')
export const showChar = (text, name) => (name ? text.replaceAll('{char}', name) : text)
export const readChar = (text, name) => (name ? text.replace(nameRe(name), '{char}') : text)
export const shownName = (f, name) => (f && name && /^\p{L}[\p{L}'-]*$/u.test(name) && [f.what, f.after].every((t) => readChar(showChar(t, name), name) === t) ? name : null)

export function SequenceList({ openSequence, notify, go }) {
  const [list, setList] = useState(null)
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    window.ivstudio.sequences.list().then(setList)
  }, [])

  async function create() {
    try {
      openSequence((await window.ivstudio.sequences.create({ name: name.trim() || 'Untitled sequence' })).id)
    } catch (err) {
      notify(err.message)
    }
  }
  const shown = (list || []).filter((x) => !q.trim() || x.name.toLowerCase().includes(q.trim().toLowerCase()))
  const place = useRenderPlace()

  return (
    <div className="sequences flow-page">
      <Stage compact effect="film" art="sequences" title="Sequences" kicker="Several shots, one continuous take" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="Up to 8 shots, written one by one" output="One continuous video" runs={place.free ? 'free' : 'paid'} runsLabel={place.free ? null : place.label} />
        <div className="stage-panel">
          <input value={name} placeholder="Name a new sequence, e.g. The kitchen letter" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} aria-label="Sequence name" />
          <button className="btn btn-primary" onClick={create}>
            New sequence
          </button>
        </div>
        <WorkflowNeeds page="sequences" />
      </Stage>

      <ToolShelf label="Your sequences" sub="Write the shots, render them as one seamless take or shot by shot, redo any stretch, then render out the final." count={shown.length} q={q} setQ={setQ} empty="No sequences yet. Name one in the bar above.">
        {shown.map((x) => (
          <ShelfTile
            key={x.id}
            onOpen={() => openSequence(x.id)}
            media={<span className="shelf-empty-art">{x.shots} shot{x.shots === 1 ? '' : 's'}</span>}
            status={x.renders ? ['done', 'Final ready'] : x.versions ? ['pick', `${x.versions} version${x.versions === 1 ? '' : 's'}`] : ['next', 'Not rendered']}
            name={x.name}
            meta={[`${x.shots} shot${x.shots === 1 ? '' : 's'} · ${x.method === 'take' ? 'one take' : 'shot by shot'}`, new Date(x.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })]}
            del={<TileDelete name={x.name} notify={notify} onDelete={async () => (await window.ivstudio.sequences.delete(x.id), setList(await window.ivstudio.sequences.list()))} />}
          />
        ))}
      </ToolShelf>
    </div>
  )
}

function Seg({ value, options, onChange, format = (v) => v }) {
  return (
    <div className="segmented">
      {options.map((o) => {
        const [v, label] = Array.isArray(o) ? o : [o, format(o)]
        return (
          <button key={String(v)} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
            {label}
          </button>
        )
      })}
    </div>
  )
}

function ShotCard({ shot, i, count, onChange, onMove, onDuplicate, onDelete, writer, focused, sent, seqId, char, seconds, method }) {
  const key = `seq:${seqId}:${shot.id}`
  // open again on what you left: an idea typed, or a write still running
  const [writing, setWriting] = useState(() => !!shot.idea || isWriting(key))
  const [more, setMore] = useState(false)
  const [asWritten, setAsWritten] = useState(false) // the prompt with its markup, as H3 gets it
  const f = splitShot(shot.prompt)
  const raw = !f || asWritten
  const first = char?.name?.split(/\s+/)[0] || null
  const name = raw ? null : shownName(f, first)
  // a field changed: the prompt put back together with it, the rest byte for byte as it was
  const put = (patch) => onChange({ prompt: joinShot({ ...f, ...patch }) })
  const sentText = sent?.text ? (sent.char ? sent.text.replaceAll('{char}', sent.char.trigger) : sent.text) : char ? shot.prompt.replaceAll('{char}', char.trigger) : shot.prompt
  return (
    <div id={`seq-shot-${shot.id}`} className={`seq-shot ${focused ? 'focused' : ''}`}>
      <div className="seq-shot-head">
        <span className="seq-shot-no">Shot {i + 1}</span>
        <span className="small dim">{seconds} s</span>
        <div className="seq-shot-tools">
          <button className="btn btn-small" onClick={() => setWriting(!writing)}>
            {writing ? 'Hide writer' : '✦ Write it for me'}
          </button>
          <button className="btn btn-small" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? 'Less' : 'More'}
          </button>
        </div>
      </div>
      {more && (
        <div className="seq-shot-more">
          <button className="btn btn-small" disabled={i === 0} onClick={() => onMove(-1)} aria-label="Move up">
            ↑ Up
          </button>
          <button className="btn btn-small" disabled={i === count - 1} onClick={() => onMove(1)} aria-label="Move down">
            ↓ Down
          </button>
          <button className="btn btn-small" onClick={onDuplicate}>
            Duplicate
          </button>
          <button className="btn btn-small danger" disabled={count === 1} onClick={onDelete}>
            Delete
          </button>
          {f && (
            <button className="btn btn-small" aria-pressed={asWritten} onClick={() => setAsWritten(!asWritten)}>
              {asWritten ? 'Back to plain fields' : 'Write it with the markup'}
            </button>
          )}
        </div>
      )}
      {writing && (
        <PromptWriter
          compact
          tool="sequences"
          context={writer.context}
          current={shot.prompt}
          onWritten={(prompt) => onChange({ prompt })}
          idea={shot.idea || ''}
          onIdea={(idea) => onChange({ idea })}
          lastingKey={key}
          onLate={(prompt) => lateWrite(seqId, { shot: shot.id, prompt }).catch((err) => writer.notify(err.message))}
          notify={writer.notify}
          go={writer.go}
        />
      )}
      <div className={`seq-fields ${raw ? 'as-written' : ''}`}>
        <span className="seq-field-k mono">{raw ? 'The prompt, as written' : 'What happens'}</span>
        <div className="seq-field-box">
          <textarea className="prompt seq-prompt" rows={raw ? 5 : 3} value={raw ? shot.prompt : showChar(f.what, name)} placeholder={raw ? '{char} sits at the kitchen table… and says: <d>[English] …</d>' : `${first || 'She'} sits at the kitchen table, opens the letter and reads it twice.`} aria-label={raw ? `Shot ${i + 1}'s prompt` : `What happens in shot ${i + 1}`} onChange={(e) => (raw ? onChange({ prompt: e.target.value }) : put({ what: readChar(e.target.value, name) }))} />
          <MicButton />
        </div>
        {!raw && (
          <>
            <span className="seq-field-k mono">
              {first ? `${first} says` : 'The line'}
              {f.lang !== 'English' && <span className="dim"> · {f.lang}</span>}
            </span>
            <input className="seq-line" value={f.line} placeholder="Nothing: only the place's own sounds" aria-label={`The line in shot ${i + 1}, in ${f.lang}`} onChange={(e) => put({ line: e.target.value.replace(/[<>\n]/g, '') })} />
            {f.after.trim() && (
              <>
                <span className="seq-field-k mono">After the line</span>
                <input className="seq-line" value={showChar(f.after, name)} aria-label={`After the line in shot ${i + 1}`} onChange={(e) => put({ after: readChar(e.target.value, name) })} />
              </>
            )}
          </>
        )}
      </div>
      {!f && <p className="small dim">This shot has more than one line, or markup the plain fields can’t show, so it’s shown as written. What you write here is sent as it is.</p>}
      {sent?.voiced && shot.prompt.trim() && !speaks(shot.prompt) && (
        <p className={`small seq-silent ${silentTalk(shot.prompt) ? 'warn-text' : 'dim'}`}>
          {silentTalk(shot.prompt)
            ? `No spoken line here, but “${silentTalk(shot.prompt)}” has someone talking. The voice sample is left off a shot with no line, so talking here won't be in the character's voice. Give it a line in <d>[English] …</d>, or say what they do with their mouth closed.`
            : 'No spoken line, so the voice sample is left off this shot, and it is told no one speaks and that only the place\'s sounds and breathing are heard.'}
        </p>
      )}
      {(sent?.text || shot.prompt.trim()) && (
        <details className="seq-sent">
          <summary className="mono dim">What gets sent</summary>
          <pre className="seq-sent-text">{sentText}</pre>
          <p className="small dim">
            {sent?.text
              ? sent.kind === 'refs'
                ? 'H3 Multishot puts this in detailed_description and adds the ref2va sections around it (subject_definitions, summary, retention_analysis, non_diegetic_music: N/A). With pictures, the first line ties them to the character. The voice sample is never named in the text: H3 Multishot already ties it to <Audio 1>, and on a shot with no line it is left off.'
                : 'Sent exactly as written, to the fl2va model. Shots after the first open on the last frame of the one before.'
              : method === 'shots'
                ? `The shot's prompt as written${char ? `, with ${char.trigger} for {char}` : ''}. Shot 1 hunts three previews; each later shot carries on from the one before.`
                : `The shot's prompt as written${char ? `, with ${char.trigger} for {char}` : ''}. The take's own wording shows here once it's saved.`}
          </p>
        </details>
      )}
    </div>
  )
}

// One take comes in two kinds (GitHub #38): Plain runs on fl2va with the prompts as written; With references runs
// on ref2va and carries the character's face, more pictures of the person and a voice into every shot.
function TakeKind({ seq, take, char, edit }) {
  // the page's own choice first: the saved view catches up half a second later
  const kind = seq.takeKind === 'refs' || seq.takeKind === 'plain' ? seq.takeKind : take?.kind || 'plain'
  const refs = { face: true, pictures: [], selfVoice: false, ...(seq.refs || {}) }
  const setRefs = (patch) => edit({ refs: { ...refs, ...patch } })
  const pics = (take?.face && refs.face ? 1 : 0) + refs.pictures.length
  const model = (take?.model || '').split(/[\\/]/).pop().replace(/\.safetensors$/, '')
  return (
    <div className="seq-kind">
      <Choices
        label="Kind of take"
        className="flow-two"
        value={kind}
        onChange={(takeKind) => edit({ takeKind })}
        options={[
          ['plain', 'Plain', 'The fl2va model and your prompts as written. Each shot opens on the last frame of the one before. Best for most takes.', 'fl2va'],
          ['refs', 'With references', 'The ref2va model carries a face, pictures of the person or a voice into every shot, so they hold across the take. Needs at least one.', 'ref2va']
        ]}
      />
      {model && <p className="small dim">This take renders on <span className="mono">{model}</span> (change it in Settings → Models).</p>}
      {kind === 'refs' && (
        <div className="seq-refs">
          <div className="row">
            <span className="row-label">Pictures</span>
            <div className="seq-ref-pics">
              {take?.face && (
                <label className={`seq-ref-face ${refs.face ? 'on' : ''}`} title={`${char?.name || 'The character'}'s face picture`}>
                  <img className="seq-ref-pic" src={fileUrl(take.face)} alt="" />
                  <input type="checkbox" checked={refs.face} onChange={(e) => setRefs({ face: e.target.checked })} />
                  <span className="small">{char?.name?.split(' ')[0] || 'Face'}</span>
                </label>
              )}
              {refs.pictures.map((p, k) => (
                <span key={p} className="seq-ref-face on">
                  <img className="seq-ref-pic" src={fileUrl(p)} alt="" />
                  <button className="link-btn mono" onClick={() => setRefs({ pictures: refs.pictures.filter((_, j) => j !== k) })}>
                    Remove
                  </button>
                </span>
              ))}
              {pics < 4 && (
                <button
                  className="btn btn-small"
                  onClick={async () => {
                    const files = await window.ivstudio.files.pick('picture')
                    if (files.length) setRefs({ pictures: [...refs.pictures, ...files].slice(0, 4 - (take?.face && refs.face ? 1 : 0)) })
                  }}
                >
                  + Picture of the person
                </button>
              )}
            </div>
          </div>
          <p className="small dim">Pictures of the one main person, up to 4: H3 Multishot treats every picture as that person, so not a place or someone else.</p>
          <div className="row">
            <span className="row-label">Voice</span>
            <div className="voice-control">
              <button
                className="btn btn-small"
                onClick={async () => {
                  const [file] = await window.ivstudio.files.pick('audio')
                  if (file) edit({ voiceRef: file })
                }}
              >
                {seq.voiceRef ? 'Change' : '+ Voice sample'}
              </button>
              {seq.voiceRef ? (
                <>
                  <span className="mono small">{seq.voiceRef.split(/[\\/]/).pop()}</span>
                  <button className="link-btn mono" onClick={() => edit({ voiceRef: null })}>
                    Remove
                  </button>
                </>
              ) : (
                <label className="check small">
                  <input type="checkbox" checked={refs.selfVoice} onChange={(e) => setRefs({ selfVoice: e.target.checked })} /> Keep shot 1’s voice (no sample needed)
                </label>
              )}
            </div>
          </div>
          {!take?.references?.count && <p className="small pink">Add at least one reference, or switch to Plain.</p>}
          <p className="small dim">Write each shot as usual. IV Studio opens it with a line naming the references (“{'{char}'} looks like the person in &lt;Picture 1&gt;.”), and H3 Multishot adds the ref2va sections; open “What gets sent” under a shot to see it.</p>
        </div>
      )}
    </div>
  )
}

// Pick a stretch of a version and redo it.
function RetakePanel({ version, onStart, notify }) {
  const video = useRef(null)
  const [duration, setDuration] = useState(0)
  const [range, setRange] = useState([0, 3])
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState('both')
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setRange((r) => (k === 0 ? [Math.min(v, r[1] - 0.2), r[1]] : [r[0], Math.max(v, r[0] + 0.2)]))
  const at = () => +(video.current?.currentTime || 0).toFixed(1)

  async function go() {
    setBusy(true)
    try {
      onStart(await track(window.ivstudio.sequences.retake(version.seqId, { versionId: version.id, prompt, start: range[0], end: range[1], mode }), { open: { page: 'sequence', id: version.seqId }, what: 'take' }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="finish-panel">
      <p className="mono label">Retake part of {version.label}</p>
      <video ref={video} className="final-video" src={media(version.file.url)} controls preload="metadata" onLoadedMetadata={(e) => setDuration(+e.target.duration.toFixed(1))} />
      <div className="timeline">
        <div className="timeline-track">
          <span className="timeline-sel" style={{ left: `${(range[0] / (duration || 1)) * 100}%`, width: `${((range[1] - range[0]) / (duration || 1)) * 100}%` }} />
        </div>
        <input type="range" min={0} max={duration || 1} step={0.1} value={range[0]} onChange={(e) => set(0, Number(e.target.value))} />
        <input type="range" min={0} max={duration || 1} step={0.1} value={range[1]} onChange={(e) => set(1, Number(e.target.value))} />
      </div>
      <div className="row">
        <span className="row-label">Stretch</span>
        <div className="seed">
          <span className="mono">
            {range[0].toFixed(1)}–{range[1].toFixed(1)} s
          </span>
          <button className="btn btn-small" onClick={() => set(0, at())}>
            Start at playhead
          </button>
          <button className="btn btn-small" onClick={() => set(1, at())}>
            End at playhead
          </button>
        </div>
      </div>
      <div className="row">
        <span className="row-label">Redo</span>
        <Seg value={mode} options={RETAKE_MODES} onChange={setMode} />
      </div>
      <textarea className="prompt" rows={4} value={prompt} placeholder="What happens in this stretch, written like a shot prompt. {char} works here too." onChange={(e) => setPrompt(e.target.value)} />
      <MicButton />
      <div className="finish-go">
        <span className="mono dim">Everything outside the stretch stays as it is. Takes several minutes: the whole video is re-encoded.</span>
        <button className="btn btn-primary" disabled={busy || !prompt.trim()} onClick={go}>
          {busy ? 'Starting…' : 'Retake'}
        </button>
      </div>
    </div>
  )
}

function RenderOutPanel({ version, method, onStart, notify, caps }) {
  const FPS = caps?.fps || [0, 30, 50, 60, 120]
  const [opts, setOpts] = useState({ normalize: method === 'shots', scale: 1, fps: 0 })
  const [busy, setBusy] = useState(false)
  const set = (patch) => setOpts((o) => ({ ...o, ...patch }))
  async function go() {
    setBusy(true)
    try {
      onStart(await track(window.ivstudio.sequences.renderOut(version.seqId, { versionId: version.id, ...opts }), { open: { page: 'sequence', id: version.seqId }, what: 'video' }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="finish-panel">
      <p className="mono label">Render out {version.label}</p>
      <div className="row">
        <span className="row-label">Smooth colour</span>
        <Seg value={opts.normalize} options={[[false, 'Off'], [true, 'On']]} onChange={(normalize) => set({ normalize })} />
      </div>
      <div className="row">
        <span className="row-label">{caps?.dlss === false ? '2× upscale' : 'RTX upscale'}</span>
        <Seg value={opts.scale} options={[[1, 'Off'], [2, '2×']]} onChange={(scale) => set({ scale })} />
      </div>
      <div className="row">
        <span className="row-label">Frame rate</span>
        <Seg value={opts.fps} options={FPS} format={(f) => (f ? f : '24')} onChange={(fps) => set({ fps })} />
      </div>
      <div className="finish-go">
        <span className="mono dim">{caps?.dlss === false ? 'Cloud finish' : 'DLSS clean-up'}{opts.normalize ? ', colour matched across the joins' : ''}.</span>
        <button className="btn btn-primary" disabled={busy} onClick={go}>
          {busy ? 'Starting…' : 'Render out'}
        </button>
      </div>
    </div>
  )
}

// Shot by shot: hunt, pick and finish each shot in order.
function ShotRow({ seqId, i, shot, state, live, onStart, notify, flush }) {
  const [picked, setPicked] = useState(1)
  const [busy, setBusy] = useState(false)
  const pj = state?.previews && (live[state.previews.id] || state.previews)
  const fj = state?.finish && (live[state.finish.id] || state.finish)
  const previews = pj?.outputs?.filter((o) => o.kind === 'preview') || []
  const status = state?.fresh ? 'Finished' : state?.stale ? 'Changed since it was rendered' : fj && !DONE.includes(fj.status) ? 'Finishing' : pj && !DONE.includes(pj.status) ? 'Hunting' : previews.length ? 'Pick a preview' : 'Not started'

  async function act(fn) {
    setBusy(true)
    try {
      await flush()
      onStart(await fn())
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`seq-row ${state?.fresh ? 'done' : ''}`}>
      <div className="seq-row-head">
        <span className="seq-shot-no">Shot {i + 1}</span>
        <span className={`mono small ${state?.stale ? 'pink' : 'dim'}`}>{status}</span>
        <span className="dim small seq-row-prompt" title={shot.prompt}>
          {shot.prompt.slice(0, 90)}
        </span>
        <button className="btn btn-small" disabled={busy || !state?.ready || !shot.prompt.trim() || (pj && !DONE.includes(pj.status))} onClick={() => act(() => track(window.ivstudio.sequences.huntShot(seqId, i, {}), { open: { page: 'sequence', id: seqId }, what: 'take' }))} title={state?.ready ? '' : `Finish shot ${i} first`}>
          {pj ? 'Hunt again' : i === 0 ? 'Hunt 3 previews' : 'Render preview'}
        </button>
      </div>
      <Progress job={pj} />
      <Progress job={fj} />
      {pj?.status === 'error' && <Failure job={pj} notify={notify} />}
      {fj?.status === 'error' && <Failure job={fj} notify={notify} />}
      {previews.length > 0 && !state?.fresh && (
        <>
          <div className={`candidates n${previews.length}`}>
            {previews.map((o) => (
              <figure key={o.candidate} className={`candidate ${picked === o.candidate ? 'on' : ''}`}>
                <video src={media(o.url)} controls loop preload="metadata" />
                <figcaption>
                  <span className="mono">#{o.candidate}</span>
                  {previews.length > 1 && (
                    <button className="btn btn-small" onClick={() => setPicked(o.candidate)}>
                      {picked === o.candidate ? 'Picked' : 'Pick'}
                    </button>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
          <button className="btn btn-primary seq-use" disabled={busy || (fj && !DONE.includes(fj.status))} onClick={() => act(() => track(window.ivstudio.sequences.finishShot(seqId, i, { candidate: picked }), { open: { page: 'sequence', id: seqId }, what: 'shot' }))}>
            Use #{picked}
          </button>
        </>
      )}
      {state?.fresh && state.raw && <video className="seq-row-video" src={media(state.raw.url)} controls preload="metadata" />}
    </div>
  )
}

// shotFocus: { runId, prompt } from a shot-by-shot run's "Edit and run again": open on that run's shot (with the
// revised prompt, if any) so the edit renders through the sequence and stays that shot's.
export function SequenceEditor({ sequenceId, characters, notify, go, jobs: live, caps, remote, shotFocus, clearShotFocus }) {
  const [seq, setSeq] = useState(null)
  const [view, setView] = useState(null)
  const [panel, setPanel] = useState(null) // {kind: 'retake'|'out', versionId}
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [focused, setFocused] = useState(null) // the id of the shot a run's edit opened on
  const [yours, , reloadYours] = useYours()
  const place = useRenderPlace()
  const saveTimer = useRef(null)
  const pendingSave = useRef(null)

  const load = useCallback(async () => {
    const v = await window.ivstudio.sequences.get(sequenceId)
    setView(v)
    setSeq((s) => s || v.sequence)
    const open = v.sequence.jobs.filter((id) => {
      const all = [...v.versions.map((x) => x.job), ...v.renders.map((x) => x.job), ...v.shots.flatMap((x) => [x.previews, x.finish])].filter(Boolean)
      const j = all.find((x) => x.id === id)
      return j && !DONE.includes(j.status)
    })
    if (open.length) window.ivstudio.jobs.watch(open)
    return v
  }, [sequenceId])

  // a sequence deleted elsewhere (or one an old link points at) says so instead of a blank page (GitHub #41)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    load().catch((err) => (/No sequence/.test(err.message) ? setGone(true) : notify(err.message)))
  }, [load])

  // Reload when a job of this sequence changes state.
  const liveKey = view ? view.sequence.jobs.map((id) => live[id]?.status || '').join() : ''
  useEffect(() => {
    if (view) load()
  }, [liveKey])

  async function flush() {
    clearTimeout(saveTimer.current)
    if (pendingSave.current) {
      const patch = pendingSave.current
      pendingSave.current = null
      await window.ivstudio.sequences.save(sequenceId, patch)
    }
  }
  // Edits show at once and save half a second after the last change (flush() saves before any render).
  function edit(patch) {
    setSeq((s) => ({ ...s, ...patch }))
    pendingSave.current = { ...(pendingSave.current || {}), ...patch }
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => flush().then(load).catch((err) => notify(err.message)), 500)
  }
  useEffect(() => () => flush(), [])
  // late writer results land in this editor while it's open (lateWrite)
  const latest = useRef(null)
  latest.current = { shots: seq?.shots || [], edit }
  useEffect(() => {
    const apply = ({ shot, prompt, list }) => {
      const { shots: now, edit: put } = latest.current
      put({ shots: list ? storyShots(list, now) : now.map((s) => (s.id === shot ? { ...s, prompt } : s)) })
    }
    openEditors.set(sequenceId, apply)
    return () => openEditors.get(sequenceId) === apply && openEditors.delete(sequenceId)
  }, [sequenceId])

  const shots = seq?.shots || []
  const setShot = (i, patch) => edit({ shots: shots.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const moveShot = (i, d) => {
    const next = [...shots]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    edit({ shots: next })
  }

  useEffect(() => {
    if (!shotFocus || !seq || !view) return
    clearShotFocus?.()
    ;(async () => {
      const info = view.sequence.projectId ? await window.ivstudio.sequences.runsOf(view.sequence.projectId).catch(() => null) : null
      const r = info?.runs?.[shotFocus.runId]
      const i = r?.index ?? -1
      if (i < 0 || !shots[i]) return notify(r?.problem ? `That run no longer fits this sequence. ${r.problem}` : "Couldn't tell which shot that run was. Edit the shot here and render it again.", 'info')
      if (shotFocus.prompt) setShot(i, { prompt: shotFocus.prompt })
      setFocused(shots[i].id)
      requestAnimationFrame(() => document.getElementById(`seq-shot-${shots[i].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
      const next = seq.method === 'shots' ? `render shot ${i + 1} again under Render` : 'render the take again'
      notify(`Shot ${i + 1}${shotFocus.prompt ? ' has the revised prompt' : ''}. Change it here, then ${next}, so the new render stays part of the sequence.`, 'info')
    })()
  }, [shotFocus, seq, view])

  // Extra LoRAs for every shot, after the character's. Adding one puts its trigger words at the start of each
  // written shot that lacks them (as Create does), unless that LoRA's auto-trigger is off.
  const loras = seq?.loras || []
  const loraInfo = (name) => yours?.find((x) => x.name === name)
  function addLora({ name, words = [], title }) {
    setPicking(false)
    if (loras.some((l) => l.name === name)) return notify(`${title || loraTitle(name)} is already in the sequence.`, 'info')
    if (loras.length >= MAX_LORAS) return notify(`A sequence takes up to ${MAX_LORAS} LoRAs. Take one out first.`, 'info')
    const info = loraInfo(name)
    const strength = info?.prefs?.strength ?? 1
    const auto = info?.prefs?.autoTrigger !== false
    const add = auto ? words.filter(Boolean) : []
    let changed = 0
    const nextShots = shots.map((s) => {
      const missing = add.filter((w) => !s.prompt.includes(w))
      if (!s.prompt.trim() || !missing.length) return s
      changed++
      return { ...s, prompt: `${missing.join(', ')}. ${s.prompt}` }
    })
    edit({ loras: [...loras, { name, strength, ...(title && { title }) }], ...(changed && { shots: nextShots }) })
    notify(changed ? `Added ${title || loraTitle(name)} and its trigger words (${add.join(', ')}) to ${changed} shot${changed === 1 ? '' : 's'}.` : `Added ${title || loraTitle(name)} to every shot.`, 'info')
    reloadYours()
  }

  async function act(fn) {
    setBusy(true)
    try {
      await flush()
      const job = await fn()
      window.ivstudio.jobs.watch([job.id])
      await load()
      setPanel(null)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  const onStart = (job) => {
    window.ivstudio.jobs.watch([job.id])
    load()
    setPanel(null)
  }

  if (gone)
    return (
      <div className="page">
        <Hero art="sequences" help="sequence" back={{ label: 'All sequences', onClick: () => go('sequences') }} kicker="Sequence">
          <h1>This sequence was deleted</h1>
        </Hero>
        <p className="dim">Its renders are still on your PC, but the sequence itself is gone.</p>
      </div>
    )
  if (!seq || !view) return null
  const char = characters.find((c) => c.id === seq.character)
  // a sequence renders its character with a LoRA (sequence.js refuses RefMod-only characters), so only those are offered
  const withLora = characters.filter((c) => c.lora)
  const refmodOnly = characters.filter((c) => !c.lora && c.refmod)
  const total = shots.length * seq.shotSeconds
  const takeRunning = view.versions.some((v) => v.kind === 'take' && v.job && !DONE.includes((live[v.job.id] || v.job).status))
  const takeBlocked = busy || takeRunning || shots.some((s) => !s.prompt.trim())
  const renderTake = () => act(() => track(window.ivstudio.sequences.take(sequenceId), { name: seq.name, open: { page: 'sequence', id: sequenceId }, what: 'take' }))
  const takeLabel = takeRunning ? 'Rendering…' : view.versions.some((v) => v.kind === 'take') ? 'Render another take' : 'Render take'
  const first = char?.name?.split(/\s+/)[0]
  const minutes = estimateMinutes(total, seq.megapixels, seq.steps)
  const nShots = `${shots.length} shot${shots.length === 1 ? '' : 's'}`
  const card = {
    inout: { input: `${nShots}${first ? `, ${first}` : ''}`, output: seq.method === 'take' ? `One ${total} s take` : `${nShots} picked in turn, ${total} s` },
    facts: [
      ['Runs on', place.free ? 'This PC, free' : place.label],
      ['Time', `About ${minutes} min${seq.method === 'shots' ? ', plus picking' : ''}`],
      ['Then', 'Retake any stretch, then render out']
    ],
    action:
      seq.method === 'take'
        ? { label: takeLabel, disabled: takeBlocked, onClick: renderTake }
        : { label: 'Hunt the shots in Render', onClick: () => document.getElementById('seq-render')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  }

  return (
    <div className="sequence create-v2 flow-page">
      <Stage compact effect="film" art="sequences" help="sequence" title={seq.name || 'Untitled sequence'} kicker={`Sequence · ${nShots} · ${total} s`} back={{ label: 'All sequences', onClick: () => go('sequences') }}>
        <ToolFlow input={card.inout.input} output={card.inout.output} runs={place.free ? 'free' : 'paid'} runsLabel={place.free ? null : place.label} />
        <div className="stage-panel seq-name-bar">
          <input className="shot-name" value={seq.name} onChange={(e) => edit({ name: e.target.value })} aria-label="Sequence name" />
        </div>
      </Stage>

      <div className="create-layout">
      <div className="create-steps">
      <Step n={1} title="How it renders">
        <Choices
          label="How it renders"
          className="flow-two"
          value={seq.method}
          onChange={(method) => edit({ method })}
          options={[
            { id: 'take', name: 'One take', input: 'All the shots', output: 'One take: matched colour, unbroken sound', about: 'All shots render together as one seamless take, with no cuts. All or nothing.' },
            { id: 'shots', name: 'Shot by shot', input: 'One shot at a time', output: 'Each picked, carrying on from the last', about: 'Hunt and pick each shot in turn. Change a shot and only the shots after it need redoing.' }
          ]}
        />
        {seq.method === 'take' && <TakeKind seq={seq} take={view.take} char={char} edit={edit} />}
      </Step>

      <Step n={2} title="The shots" sub={`Up to 8 shots of ${seq.shotSeconds} s, in plain words.${char ? ` ${first} stands for ${char.trigger}.` : ' No character.'} What gets sent shows the prompt H3 reads.`}>
        <StoryWriter
          character={seq.character}
          shotSeconds={seq.shotSeconds}
          existing={shots.filter((s) => s.prompt.trim()).length}
          onShots={(list) => edit({ shots: storyShots(list, shots) })}
          story={seq.story || ''}
          onStory={(story) => edit({ story })}
          lastingKey={`story:${sequenceId}`}
          onLate={(list) => lateWrite(sequenceId, { list }).catch((err) => notify(err.message))}
          notify={notify}
        />
        <details className="seq-hint">
          <summary className="mono dim">How to write shots that join cleanly</summary>
          <p className="small dim">{SHOT_HINT}</p>
        </details>
        {shots.map((s, i) => (
          <ShotCard
            key={s.id}
            shot={s}
            i={i}
            count={shots.length}
            onChange={(p) => setShot(i, p)}
            onMove={(d) => moveShot(i, d)}
            onDuplicate={() => edit({ shots: [...shots.slice(0, i + 1), { ...s, id: newId() }, ...shots.slice(i + 1)] })}
            onDelete={() => edit({ shots: shots.filter((_, j) => j !== i) })}
            writer={{ notify, go, context: { mode: 'text', seconds: seq.shotSeconds, aspect: seq.aspect, character: seq.character, sequence: true, previous: i > 0 ? shots[i - 1].prompt : null } }}
            focused={focused === s.id}
            seqId={sequenceId}
            char={char}
            seconds={seq.shotSeconds}
            method={seq.method}
            sent={seq.method === 'take' ? { text: view.take?.script?.[i], kind: view.take?.kind, char, voiced: view.take?.kind === 'refs' && !!(view.take?.references?.voice || (view.take?.references?.selfVoice && i > 0)) } : null}
          />
        ))}
        <button className="btn btn-small seq-add" disabled={shots.length >= 8} onClick={() => edit({ shots: [...shots, { id: newId(), prompt: '', mode: 'text', media: [] }] })}>
          + Add shot
        </button>
      </Step>

      <Step n={3} title="Look and size" sub="Who plays it, the frame and each shot's length. LoRAs, size, steps and seed are under More.">
        <div className="row">
          <span className="row-label">Who plays it</span>
          <Seg value={seq.character} options={[...withLora.map((c) => [c.id, c.name.split(' ')[0]]), ['none', 'None']]} onChange={(character) => edit({ character })} />
        </div>
        {refmodOnly.length > 0 && (
          <p className="small dim seq-refmod-note">
            {refmodOnly.map((c) => c.name.split(' ')[0]).join(', ')} {refmodOnly.length === 1 ? 'is a RefMod character' : 'are RefMod characters'}: a sequence needs a character with a LoRA, so {refmodOnly.length === 1 ? 'that one plays' : 'they play'} in Create instead.
            {char && !char.lora && ' This sequence still names one; pick another or None.'}
          </p>
        )}
        <AspectTiles aspects={ASPECTS} value={seq.aspect} onChange={(aspect) => edit({ aspect })} />
        <div className="row">
          <span className="row-label">Shot length</span>
          <Seg value={seq.shotSeconds} options={[[10, '10 s'], [15, '15 s']]} onChange={(shotSeconds) => edit({ shotSeconds })} />
        </div>
        <details className="seq-more">
          <summary className="mono">
            <b>More</b> <span className="dim">· LoRAs, size, steps, seed{seq.method === 'take' ? ', the first frame' : ''}</span>
          </summary>
        <div className="row seq-loras">
          <span className="row-label">LoRAs</span>
          <LoraTray loras={loras} onChange={(loras) => edit({ loras })} items={yours} reload={reloadYours} notify={notify} go={go} removeTitle="Take it out of the sequence" canAdd={loras.length < MAX_LORAS} onAdd={() => setPicking(true)} />
        </div>
        {picking && <LoraPicker notify={notify} go={go} onClose={() => setPicking(false)} onPick={addLora} />}
        <div className="row">
          <span className="row-label">Size</span>
          <Seg value={seq.megapixels} options={SIZES} format={(mp) => `${mp} MP`} onChange={(megapixels) => edit({ megapixels })} />
        </div>
        {/* GitHub #77: 4 steps for quicker hunting, as Create's quicker speeds do; 8 is the tested default */}
        <div className="row seq-steps">
          <span className="row-label">Steps</span>
          <Seg value={seq.steps} options={[[8, '8 · best'], [4, '4 · quicker']]} onChange={(steps) => edit({ steps })} />
        </div>
        {seq.steps === 4 && <p className="small dim seq-steps-note">About half the drawing time, for trying ideas. Joins and faces can be a little rougher; render the keeper at 8.</p>}
        <div className="row">
          <span className="row-label">Seed</span>
          <div className="seed">
            <input type="number" value={seq.seed} onChange={(e) => edit({ seed: Math.max(0, Number(e.target.value) || 0) })} />
            <button className="btn btn-small" onClick={() => edit({ seed: Math.floor(Math.random() * 1e9) })}>
              🎲 New seed
            </button>
          </div>
        </div>
        {seq.method === 'take' && (
          <div className="row seq-start">
            <span className="row-label">First frame</span>
            <div className="voice-control">
              {seq.startImage && <img className="seq-ref-pic" src={fileUrl(seq.startImage)} alt="Shot 1's first frame" />}
              <button
                className="btn btn-small"
                onClick={async () => {
                  const [file] = await window.ivstudio.files.pick('picture')
                  if (file) edit({ startImage: file })
                }}
              >
                {seq.startImage ? 'Change' : '+ First frame'}
              </button>
              {seq.startImage ? (
                <button className="link-btn mono" onClick={() => edit({ startImage: null })}>
                  Remove
                </button>
              ) : (
                <span className="dim small">Optional. Shot 1 opens on this picture; the rest carry on from it.</span>
              )}
            </div>
          </div>
        )}
        </details>
      </Step>

      <div id="seq-render" className="seq-render-anchor">
      <Step n={4} title="Render" sub={`${shots.length} shot${shots.length === 1 ? '' : 's'} · ${total} s · roughly ${estimateMinutes(total, seq.megapixels, seq.steps)} min${seq.method === 'shots' ? ' in total, plus picking' : ''}`}>
        {seq.method === 'take' ? (
          <button className="btn btn-primary big" disabled={takeBlocked} onClick={renderTake}>
            {takeLabel}
          </button>
        ) : (
          <>
            <FirstRenders compact label="Shot 1’s takes" />
            {shots.map((s, i) => <ShotRow key={s.id} seqId={sequenceId} i={i} shot={s} state={view.shots[i]} live={live} onStart={onStart} notify={notify} flush={flush} />)}
          </>
        )}
      </Step>

      </div>

      <Step n={5} title="Versions" sub="Takes, the shot-by-shot result and retakes. Retake redoes a stretch; Render out makes the final.">
        {view.versions.length === 0 && <p className="dim small">Renders, the shot-by-shot result and retakes appear here.</p>}
        {view.versions.map((v) => {
          const j = v.job && (live[v.job.id] || v.job)
          const ver = { ...v, seqId: sequenceId }
          return (
            <div key={v.id} className="final">
              <div className="final-head">
                <span className="mono pink">{v.label}</span>
                {j?.seconds ? <span className="mono dim">{j.seconds} s render</span> : null}
                {v.file?.path && (
                  <>
                    <button className="link-btn mono" onClick={() => setPanel(panel?.versionId === v.id && panel.kind === 'retake' ? null : { kind: 'retake', versionId: v.id })}>
                      Retake…
                    </button>
                    <button className="link-btn mono" onClick={() => setPanel(panel?.versionId === v.id && panel.kind === 'out' ? null : { kind: 'out', versionId: v.id })}>
                      Render out…
                    </button>
                    <button className="link-btn mono" onClick={() => window.ivstudio.files.reveal(v.file).catch((err) => notify(err.message))}>
                      {remote ? 'Download' : 'Show in folder'}
                    </button>
                  </>
                )}
              </div>
              <Progress job={j} />
              {j?.status === 'error' && <Failure job={j} notify={notify} />}
              {v.prompt && <p className="mono dim small">{v.prompt}</p>}
              {panel?.versionId === v.id && panel.kind === 'retake' ? (
                <RetakePanel version={ver} onStart={onStart} notify={notify} />
              ) : (
                v.file && <video className="final-video" src={media(v.file.url)} controls preload="metadata" />
              )}
              {panel?.versionId === v.id && panel.kind === 'out' && <RenderOutPanel version={ver} method={seq.method} onStart={onStart} notify={notify} caps={caps} />}
            </div>
          )
        })}
      </Step>

      {view.renders.length > 0 && (
        <Step n={6} title="Finals" sub="Rendered out, ready to use.">
          {view.renders.map((r) => {
            const j = r.job && (live[r.job.id] || r.job)
            const v = view.versions.find((x) => x.id === r.versionId)
            return (
              <div key={r.id} className="final">
                <div className="final-head">
                  <span className="mono pink">Final of {v?.label || r.versionId}</span>
                  <span className="mono dim">
                    {r.normalize ? 'colour smoothed · ' : ''}
                    {r.scale === 2 ? 'RTX 2× · ' : ''}
                    {r.fps || 24} fps{j?.seconds ? ` · ${j.seconds} s render` : ''}
                  </span>
                  {r.file?.path && (
                    <button className="link-btn mono" onClick={() => window.ivstudio.files.reveal(r.file).catch((err) => notify(err.message))}>
                      {remote ? 'Download' : 'Show in folder'}
                    </button>
                  )}
                </div>
                <Progress job={j} />
                {j?.status === 'error' && <Failure job={j} notify={notify} />}
                {r.file && <video className="final-video" src={media(r.file.url)} controls preload="metadata" />}
              </div>
            )
          })}
        </Step>
      )}
      </div>

      <Summary label="Your take" kind={seq.method === 'take' ? 'One take' : 'Shot by shot'} inout={card.inout} facts={card.facts} action={card.action} />
      </div>
      <SummaryDock facts={card.facts} action={card.action} />
    </div>
  )
}
