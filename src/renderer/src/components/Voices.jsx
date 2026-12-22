import { useEffect, useMemo, useState } from 'react'
import { takeWords } from '../audio'
import Stage from './Stage'
import { showBelow } from './AudioQuick'
import { ChoiceCard, Group, InOut, usePages } from './PageKit'
import { ask } from './Confirm'
import { MediaEditor, MediaTile } from './MediaEditor'
import { ListSearch, MoreMenu, Player, Track, VoiceAvatar } from './AudioKit'
import MicButton from './MicButton'

const V = () => window.ivstudio.voices
const KIND = { designed: 'Designed', clone: 'From a recording', ready: 'Ready-made' }
const ENGINE_LABEL = { voxcpm2: 'VoxCPM2', cosyvoice: 'CosyVoice 3' }
const DESIGN_EXAMPLE = 'A woman in her forties from Glasgow. Low, warm and a little gravelly; quick, dry and kind. Close, natural recording in a small room.'
const LINE_EXAMPLE = 'Okay, so I found the café. And it’s closed. Of course it’s closed.'
const GB = (b) => `${Math.round(b / 1024 ** 3)} GB`
const secs = (d) => (d ? `${Math.round(d)} s` : null)
// about how long a line takes to say: 2.6 words a second, a natural pace
const sayTime = (text) => {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0
  return { words, seconds: Math.max(1, Math.round(words / 2.6)) }
}

// IV Studio's voice engine (VoxCPM2 and Whisper in its own folder), with Set up the first time.
export function useVoiceEngine() {
  const [status, setStatus] = useState(null)
  const check = () => V().status().then(setStatus, () => setStatus({ ready: false, engines: [] }))
  useEffect(() => {
    check()
  }, [])
  return [status, check]
}

// A slim strip at the top of Voices and Lines: ready (and which models), or the one-time setup.
export function EngineStatus({ status, check, notify, sameAs }) {
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState(false)
  const [log, setLog] = useState('')
  useEffect(() => V().onLog((line) => setLog(String(line).slice(0, 200))), [])
  // a setup started elsewhere (another page, an agent) shows here until it finishes
  useEffect(() => {
    if (!status?.installing) return
    const t = setInterval(check, 3000)
    return () => clearInterval(t)
  }, [status?.installing])
  async function setup() {
    setBusy(true)
    try {
      await V().setup()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
      check()
    }
  }
  if (!status) return <div className="engine-strip mono dim">Checking the voice engine…</div>
  if (status.ready)
    return (
      <div className={`engine-strip ready pk-engine-line ${more ? 'open' : ''}`}>
        <span className="engine-dot" />
        <span className="mono">Voice engine ready</span>
        <span className="small dim">
          {status.cloud ? `in your ${status.cloud === 'runpod' ? 'RunPod' : 'Modal'} cloud` : 'on this PC'}
          {sameAs ? ` · the same engine as ${sameAs}` : ''}
        </span>
        <button type="button" className="btn btn-small pk-engine-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Less' : 'More'}
        </button>
        {more && (
          <p className="small dim pk-engine-models">
            {status.setup?.models.map((m) => `${m.name}${m.by ? ` (${m.by}${m.licence ? `, ${m.licence}` : ''})` : ''}`).join(' · ') || 'IV Studio’s own voice engine'}
          </p>
        )}
      </div>
    )
  const working = busy || status.installing
  return (
    <div className="engine-strip off">
      <div>
        <p className="mono pink">Voices need a one-time setup</p>
        <p className="small dim">
          {status.cloud
            ? `IV Studio speaks with ${status.setup?.models.map((m) => `${m.name} (${m.by}, ${m.licence})`).join(' and ')}, running on your ${status.cloud === 'runpod' ? 'RunPod' : 'Modal'} cloud GPU beside ComfyUI. Setup puts about ${GB(status.setup?.size || 0)} in your cloud storage, once (${status.cloud === 'runpod' ? 'on a cloud GPU, 10–20 minutes, about $0.30' : 'on a CPU, a few cents'}). Each line then runs on the cloud GPU, billed by the second.`
            : `IV Studio speaks with ${status.setup?.models.map((m) => `${m.name} (${m.by}, ${m.licence})`).join(' and ')}, running on this PC. Setup downloads about ${GB(status.setup?.size || 0)} into IV Studio's folder, once.`}
        </p>
        {working && <p className="mono small dim voice-log">{log}</p>}
      </div>
      <button className="btn btn-primary" disabled={working} onClick={setup}>
        {working ? 'Setting up…' : `Set up voices${status.cloud ? ' in the cloud' : ''} · ${GB(status.setup?.size || 0)}`}
      </button>
    </div>
  )
}

// Seed with a dice button: another number gives another read of the same words.
function SeedField({ value, onChange, placeholder = 'Random' }) {
  return (
    <label className="seed-field mono" title="The same seed gives the same read; another seed, another read">
      Seed
      <input className="mini" type="number" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="seed-roll" onClick={() => onChange(String(Math.floor(Math.random() * 100000)))} aria-label="A new seed" title="A new seed">
        ⟳
      </button>
    </label>
  )
}

// How a line is said (GitHub #52): VoxCPM2's control, CFG and steps. Empty and the defaults say it as before;
// voices.js keeps the same ranges (lineTuning).
const TUNE_DEFAULT = { control: '', cfg: 2, steps: 10 }
const isDefaultTune = (t) => !t.control.trim() && Number(t.cfg) === TUNE_DEFAULT.cfg && Number(t.steps) === TUNE_DEFAULT.steps
export function tuneLabel(l) {
  return [l.control && `“${l.control}”`, l.cfg != null && `CFG ${l.cfg}`, l.steps != null && `${l.steps} steps`].filter(Boolean).join(' · ')
}
function LineTuning({ value, onChange, who = 'their', seedField }) {
  const plain = isDefaultTune(value)
  const [raw, setRaw] = useState(false)
  const set = (patch) => onChange({ ...value, ...patch })
  return (
    <div className="line-tune open pk-line-tune">
      <span className="field-label mono">
        How it’s said <span className="dim">· leave it as recorded, or nudge it</span>
      </span>
      {(
        <div className="line-tune-body">
          <label className="line-tune-control">
            <span className="mono small dim">In words</span>
            <input type="text" maxLength={200} value={value.control} placeholder="whispering, out of breath · slow and warm · shouting across a room" onChange={(e) => set({ control: e.target.value })} />
          </label>
          {value.control.trim() && <p className="small dim line-tune-note">With a style, the voice is copied from its recording alone, so the line follows your words rather than the recording’s own delivery.</p>}
          <label className="line-tune-range pk-ends">
            <span className="mono small dim">Voice</span>
            <span className="small dim pk-end">Looser</span>
            <input type="range" min="1" max="3" step="0.1" value={value.cfg} onChange={(e) => set({ cfg: Number(e.target.value) })} aria-label={`Voice: looser to closer to ${who} voice`} />
            <span className="small dim pk-end">Closer to {who} voice</span>
          </label>
          <label className="line-tune-range pk-ends">
            <span className="mono small dim">Quality</span>
            <span className="small dim pk-end">Quicker</span>
            <input type="range" min="4" max="30" step="1" value={value.steps} onChange={(e) => set({ steps: Number(e.target.value) })} aria-label="Quality: quicker to cleaner" />
            <span className="small dim pk-end">Cleaner</span>
          </label>
          <div className={`more-settings ${raw ? 'open' : ''}`}>
            <button type="button" className="more-settings-toggle mono" aria-expanded={raw} onClick={() => setRaw(!raw)}>
              {raw ? '−' : '+'} More <span className="dim">· the raw numbers (CFG {Number(value.cfg).toFixed(1)}, {value.steps} steps) and the seed</span>
            </button>
            {raw && (
              <div className="more-settings-body">
                <p className="small dim">Voice is VoxCPM2’s CFG: higher keeps closer to the voice and the words; 2.0 is the usual. Quality is its steps: more is slower and can sound cleaner; 10 is the usual.</p>
                {seedField}
              </div>
            )}
          </div>
          {!plain && (
            <button type="button" className="link-btn mono small" onClick={() => onChange(TUNE_DEFAULT)}>
              Back to as recorded
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// Audio > Voices: every voice IV Studio can speak in, which character has it, and two ways to make one.
export function VoicesPage({ notify, characters, setCharacters, go }) {
  const [status, check] = useVoiceEngine()
  const [voices, setVoices] = useState(null)
  const [tab, setTab] = useState('design')
  // the design form's words and takes live here, so the banner's quick bar and the form below share them
  const d = useDesignVoice(notify)
  const load = () => V().list().then(setVoices, (err) => notify(err.message))
  useEffect(() => {
    load()
    // words from the Audio home's Make bar (audio.js giveWords)
    const w = takeWords('voices')
    if (w) (setTab('design'), d.setDescription(w))
  }, [])
  const ownerOf = (id) => characters.filter((c) => c.voiceId === id)
  // the cast with no voice (or one that's gone), shown first with a way to give them one
  const voiceless = voices ? characters.filter((c) => !c.voiceId || !voices.some((v) => v.id === c.voiceId)) : []
  const [giveTo, setGiveTo] = useState('')
  async function giveTo2(voiceId, charId) {
    const list = characters.map((c) => (c.id === charId ? { ...c, voiceId, voiceDeclined: false } : c))
    setCharacters(await window.ivstudio.characters.save(list))
  }
  async function rename(id, name) {
    setVoices((vs) => vs.map((v) => (v.id === id ? { ...v, name } : v)))
    await V().update(id, { name }).catch((err) => notify(err.message))
  }
  async function remove(v) {
    const owners = ownerOf(v.id)
    const keeps = owners.length ? `${owners.map((c) => c.name).join(' and ')} will have no voice. Lines already spoken in it are removed too.` : 'Lines already spoken in it are removed too.'
    if (!(await ask({ title: `Delete “${v.name}”?`, message: keeps, confirm: 'Delete', danger: true }))) return
    try {
      await V().delete(v.id)
      setCharacters(await window.ivstudio.characters.list())
      load()
    } catch (err) {
      notify(err.message)
    }
  }

  return (
    <div className="voices audio-page">
      <Stage compact effect="speech" art="voices" title="Voices" kicker="A voice for every character" help="voices" back={{ label: 'Audio', onClick: () => go('audio') }} />
      <p className="cast-lede small dim">Give a character a voice, so their shots and lines speak in it. Only invented voices, your own, or someone who agreed to it.</p>
      <EngineStatus status={status} check={check} notify={notify} />

      <Group id="voices-yours" title="Your voices" sub="Grouped by who uses them." count={voices?.length || null}>
        {voices?.length === 0 && <p className="audio-empty dim">No voices yet. Make one below, or download Tess or Theo on the Characters page: their voices come with them.</p>}
        {[
          ['cast', 'Your cast’s voices', (voices || []).filter((v) => ownerOf(v.id).length)],
          ['others', 'Others', (voices || []).filter((v) => !ownerOf(v.id).length)]
        ].map(([key, head, list]) =>
          list.length > 0 || (key === 'cast' && voiceless.length > 0) ? (
            <div key={key} className={`pk-voice-group pk-voice-${key}`}>
              <h3 className="mono small dim pk-subhead">{head}</h3>
        <div className="voice-grid">
          {key === 'cast' &&
            voiceless.map((c) => (
              <div key={c.id} className="voice-tile pk-voiceless">
                <div className="voice-tile-head">
                  <VoiceAvatar name={c.name} picture={c.picture} size={44} />
                  <div className="voice-tile-names">
                    <b className="voice-name">{c.name}</b>
                    <span className="mono small pink">No voice yet</span>
                  </div>
                </div>
                <p className="voice-desc small dim">Make one below, or give them one from Others.</p>
                <button className="btn btn-primary" onClick={() => (setGiveTo(c.id), showBelow('.pk-new-voice'))}>
                  Give {c.name} a voice
                </button>
              </div>
            ))}
          {list.map((v) => {
            const owners = ownerOf(v.id)
            return (
              <div key={v.id} className="voice-tile">
                <div className="voice-tile-head">
                  <VoiceAvatar name={v.name} picture={owners.find((c) => c.picture)?.picture} size={44} />
                  <div className="voice-tile-names">
                    <input className="voice-name" value={v.name} onChange={(e) => rename(v.id, e.target.value)} aria-label="Voice name" title={`${v.name} (click to rename)`} />
                    <span className="mono small dim">
                      {KIND[v.kind] || v.kind}
                      {v.seed != null && ` · seed ${v.seed}`}
                    </span>
                  </div>
                  <MoreMenu items={[{ label: 'Delete this voice', danger: true, onClick: () => remove(v) }]} label={`More for ${v.name}`} />
                </div>
                {v.description && <p className="voice-desc small dim">{v.description}</p>}
                <Player file={v.reference} label={v.name} />
                <label className="voice-owner">
                  <span className="mono small dim">Voice of</span>
                  <select value={owners[0]?.id || ''} onChange={(e) => e.target.value && giveTo2(v.id, e.target.value)}>
                    <option value="">{owners.length ? '' : 'Nobody yet'}</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.voiceId && c.voiceId !== v.id ? ' (has a voice)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )
          })}
        </div>
            </div>
          ) : null
        )}
      </Group>

      <Group id="voices-new" title="New voice" sub="Pick what you have." className="pk-new-voice">
        <div className="pk-choices pk-voice-starts" role="radiogroup" aria-label="New voice from">
          <ChoiceCard name="From words" role="radio" aria-checked={tab === 'design'} on={tab === 'design'} line={<InOut input="What they sound like" output="3 takes, keep the one that fits" />} runs="free" runsLabel={status?.cloud ? 'In your cloud' : 'Free on your PC'} onClick={() => setTab('design')} />
          <ChoiceCard name="From a recording" role="radio" aria-checked={tab === 'clone'} on={tab === 'clone'} line={<InOut input="Up to 20 s of someone talking" output="That voice, saying anything" />} runs="free" runsLabel="Yours, invented, or someone who agreed" onClick={() => setTab('clone')} />
        </div>
        <section className="audio-card">
          {tab === 'design' ? <DesignVoice notify={notify} ready={status?.ready} onSaved={load} d={d} characters={characters} giveTo={giveTo} setGiveTo={setGiveTo} onGive={giveTo2} /> : <CloneVoice notify={notify} ready={status?.ready} onSaved={load} />}
        </section>
      </Group>
    </div>
  )
}

// A voice designed from words: the description, the optional words it says, the seed, and the three takes made.
function useDesignVoice(notify) {
  const [description, setDescription] = useState('')
  const [text, setText] = useState('')
  const [seed, setSeed] = useState('1')
  const [busy, setBusy] = useState(false)
  const [takes, setTakes] = useState([])
  async function design() {
    setBusy(true)
    setTakes([])
    try {
      setTakes(await V().design({ description, text, seed: Number(seed) || 1, count: 3 }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  return { description, setDescription, text, setText, seed, setSeed, busy, takes, setTakes, design }
}

function DesignVoice({ notify, ready, onSaved, d, characters = [], giveTo = '', setGiveTo = () => {}, onGive }) {
  const { description, setDescription, text, setText, seed, setSeed, busy, takes, setTakes, design } = d
  const [name, setName] = useState('')
  const [more, setMore] = useState(false)
  const who = characters.find((c) => c.id === giveTo)
  async function keep(t) {
    try {
      const v = await V().create({ name: name || who?.name || 'New voice', file: t.file, text: t.text, description: t.description, seed: t.seed, kind: 'designed' })
      if (who && v?.id) await onGive?.(v.id, who.id)
      notify(who ? `Saved. ${who.name}’s shots and lines speak in it now.` : `Saved “${name || 'New voice'}”. Give it to a character above.`, 'info')
      setGiveTo('')
      setTakes([])
      setName('')
      onSaved()
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <div className="audio-card-body">
      <p className="dim small">Describe a voice that doesn't exist yet. VoxCPM2 makes three takes, about 25 seconds each; keep the one that fits.</p>
      <label className="field">
        <span className="field-label mono">What they sound like</span>
        <textarea rows={3} value={description} placeholder={DESIGN_EXAMPLE} onChange={(e) => setDescription(e.target.value)} />
        <MicButton />
      </label>
      <label className="field">
        <span className="field-label mono">
          What they say <span className="dim">· optional</span>
        </span>
        <input value={text} placeholder="Hi. So this is what I sound like when I'm just talking…" onChange={(e) => setText(e.target.value)} />
      </label>
      <div className={`more-settings ${more ? 'open' : ''}`}>
        <button type="button" className="more-settings-toggle mono" onClick={() => setMore((m) => !m)} aria-expanded={more}>
          {more ? '−' : '+'} More <span className="dim">· seed (the same seed gives the same take again)</span>
        </button>
        {more && (
          <div className="more-settings-body">
            <SeedField value={seed} onChange={setSeed} />
          </div>
        )}
      </div>
      <div className="composer-foot end">
        <button className="btn btn-primary" disabled={!ready || busy || !description.trim()} onClick={design}>
          {busy ? 'Designing three takes…' : 'Make three takes'}
        </button>
      </div>
      {takes.length > 0 && (
        <div className="take-list">
          <div className="field-grid">
            <label className="field">
              <span className="field-label mono">Name it</span>
              <input value={name} placeholder={who ? who.name : 'e.g. Maya Ortiz'} onChange={(e) => setName(e.target.value)} />
            </label>
            {characters.length > 0 && (
              <label className="field">
                <span className="field-label mono">Give it to</span>
                <select value={giveTo} onChange={(e) => setGiveTo(e.target.value)}>
                  <option value="">Nobody yet</option>
                  {characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.voiceId ? ' (has a voice)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="track-list">
            {takes.map((t, i) => (
              <Track
                key={t.file}
                file={t.file}
                title={`Take ${i + 1}`}
                clamp={false}
                meta={`seed ${t.seed}`}
                actions={
                  <button className="btn btn-small btn-primary" onClick={() => keep(t)}>
                    Keep this one
                  </button>
                }
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function CloneVoice({ notify, ready, onSaved }) {
  const [item, setItem] = useState(null)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(null)
  async function pick() {
    const [file] = await window.ivstudio.files.pick('audio')
    if (file) setItem({ kind: 'audio', path: file, info: await window.ivstudio.media.probe(file).catch(() => null) })
  }
  async function read() {
    setBusy('read')
    try {
      setText(await V().transcribe(item.path))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }
  async function save() {
    setBusy('save')
    try {
      await V().create({ name, file: item.path, text, kind: 'clone', consent })
      notify(`Saved “${name}”. Give it to a character above.`, 'info')
      setItem(null)
      setText('')
      setName('')
      setConsent(false)
      onSaved()
    } catch (err) {
      notify(err.message)
    }
    setBusy(null)
  }
  const long = item?.info?.duration > 20
  return (
    <div className="audio-card-body">
      <p className="dim small">A clean 10–20 second recording of one person talking, with no music. Longer recordings are cut to their first 20 seconds; click the recording to choose which part.</p>
      {item ? (
        <div className="voice-control">
          <MediaTile item={item} label="Voice" onEdit={() => setEditing(true)} onRemove={() => setItem(null)} />
          {long && <span className="small pink">Over 20 s: trim it to the best part.</span>}
        </div>
      ) : (
        <button className="drop-pick" onClick={pick}>
          <span className="drop-pick-plus">+</span>
          <span>Choose a recording</span>
          <span className="small dim">WAV, MP3, M4A or FLAC</span>
        </button>
      )}
      {editing && item && <MediaEditor item={item} hint="Keep 10–20 seconds of clear speech." onApply={(next) => (setItem(next), setEditing(false))} onClose={() => setEditing(false)} notify={notify} />}
      {item && (
        <>
          <label className="field">
            <span className="field-label mono">
              The words in it
              <button type="button" className="link-btn mono field-action" disabled={!ready || busy} onClick={read}>
                {busy === 'read' ? 'Listening…' : 'Read them for me'}
              </button>
            </span>
            <textarea rows={3} value={text} placeholder="What's said in the recording. Leave it empty and it's read for you." onChange={(e) => setText(e.target.value)} />
            <MicButton />
          </label>
          <label className="field">
            <span className="field-label mono">Name</span>
            <input value={name} placeholder="e.g. My narrator voice" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="consent small">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            This is my own voice, an invented one, or I have the speaker's permission to use it.
          </label>
          <div className="composer-foot end">
            <button className="btn btn-primary" disabled={!ready || busy || !name.trim() || !consent || long} onClick={save}>
              {busy === 'save' ? 'Saving…' : 'Save voice'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Audio > Lines: say anything in any voice; every line is kept, ready to use in a shot or an edit.
export function LinesPage({ notify, characters, sendToCreate, go }) {
  const [status, check] = useVoiceEngine()
  const [voices, setVoices] = useState([])
  const [lines, setLines] = useState([])
  const [voiceId, setVoiceId] = useState(null)
  const [text, setText] = useState('')
  const [seed, setSeed] = useState('')
  const [tune, setTune] = useState(TUNE_DEFAULT)
  const [tuneKey, setTuneKey] = useState(0) // remounts the panel when "Say it again" brings a line's settings back
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [others, setOthers] = useState(false)
  const loadLines = () => V().lines().then(setLines, () => {})
  useEffect(() => {
    // words from the Audio home's Make bar (audio.js giveWords)
    const said = takeWords('lines')
    if (said) setText(said)
    V()
      .list()
      // a cast member's voice first, else the newest
      .then((vs) => (setVoices(vs), setVoiceId((id) => id || (vs.find((v) => characters.some((c) => c.voiceId === v.id)) || vs[0])?.id || null)), () => {})
    loadLines()
  }, [])
  const voice = voices.find((v) => v.id === voiceId)
  const owner = (id) => characters.find((c) => c.voiceId === id)
  // the cast's voices first; the rest behind "Other voices" (the picked one always shows)
  const castVoices = voices.filter((v) => owner(v.id))
  const rest = castVoices.length ? voices.filter((v) => !owner(v.id)) : []
  const pickable = castVoices.length ? [...castVoices, ...rest.filter((v) => others || v.id === voiceId)] : voices
  const picOf = (voiceName) => {
    const v = voices.find((x) => x.name === voiceName)
    return v && owner(v.id)?.picture
  }
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? lines.filter((l) => `${l.text} ${l.voice}`.toLowerCase().includes(s)) : lines
  }, [lines, q])
  const [linesPart, moreLines] = usePages(shown, 20, q, 'lines')
  const est = sayTime(text)
  async function speak() {
    setBusy(true)
    try {
      await V().speak({ voiceId, text, seed: seed === '' ? undefined : Number(seed), ...(isDefaultTune(tune) ? {} : { control: tune.control, cfg: tune.cfg, steps: tune.steps }) })
      loadLines()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  async function remove(l) {
    if (!(await ask({ title: 'Delete this line?', message: `“${l.text.slice(0, 80)}${l.text.length > 80 ? '…' : ''}” and its sound file go. Shots that already use it keep their copy.`, confirm: 'Delete', danger: true }))) return
    await V().deleteLine(l.id).catch((err) => notify(err.message))
    loadLines()
  }
  return (
    <div className="voices audio-page">
      <Stage compact effect="scope" art="lines" title="Lines" kicker="Say it in their voice" help="lines" back={{ label: 'Audio', onClick: () => go('audio') }} />
      <p className="cast-lede small dim">A line a shot lip-syncs to, in a character’s voice. Every line is kept here.</p>
      <EngineStatus status={status} check={check} notify={notify} sameAs="Voices" />

      <section className="audio-card composer">
        <div className="audio-card-head">
          <h2>New line</h2>
        </div>
        {voices.length === 0 ? (
          <p className="audio-empty dim">
            Lines are spoken in a voice you have made.{' '}
            <button className="btn btn-small" onClick={() => go('voices')}>
              Make a voice
            </button>
          </p>
        ) : (
          <div className="audio-card-body">
            <span className="field-label mono">Who says it <span className="dim">· your cast first; anyone with a voice can say a line</span></span>
            <div className="voice-picker pk-voice-picker" role="radiogroup" aria-label="Voice">
              {pickable.map((v) => {
                const o = owner(v.id)
                return (
                  <button key={v.id} role="radio" aria-checked={voiceId === v.id} className={`voice-chip ${voiceId === v.id ? 'on' : ''}`} onClick={() => setVoiceId(v.id)}>
                    <VoiceAvatar name={v.name} picture={o?.picture} size={30} />
                    <span className="voice-chip-name">
                      {o?.name || v.name}
                      <span className="dim">{o ? (o.name !== v.name ? v.name : 'their own voice') : 'not given to anyone'}</span>
                    </span>
                  </button>
                )
              })}
              {rest.length > 0 && (
                <button type="button" className="btn pk-other-voices" aria-expanded={others} onClick={() => setOthers(!others)}>
                  {others ? 'Fewer voices' : `Other voices ${rest.length}`}
                </button>
              )}
            </div>
            <textarea className="composer-text" rows={4} value={text} placeholder={LINE_EXAMPLE} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim() && status?.ready && !busy && speak()} />
            <MicButton />
            <LineTuning key={tuneKey} value={tune} onChange={setTune} who={owner(voiceId) ? `${owner(voiceId).name}’s` : 'the'} seedField={<SeedField value={seed} onChange={setSeed} placeholder={String(voice?.seed ?? 41)} />} />
            <div className="composer-foot">
              <span className="mono small dim">{est.words ? `${est.words} words · about ${est.seconds} s` : 'Ctrl+Enter speaks'}</span>
              <button className="btn btn-primary" disabled={!status?.ready || busy || !text.trim()} onClick={speak}>
                {busy ? 'Speaking… (up to a minute the first time)' : 'Speak'}
              </button>
            </div>
          </div>
        )}
      </section>

      {lines.length > 0 && (
        <Group id="lines-yours" title="Your lines" sub="Newest first. Use one as a shot’s voice line." count={lines.length}>
          {lines.length > 5 && <ListSearch value={q} onChange={setQ} placeholder="Search lines" />}
          <div className="track-list">
            {linesPart.map((l) => (
              <Track
                key={l.id}
                file={l.file}
                duration={l.duration}
                title={l.text}
                meta={
                  <>
                    <VoiceAvatar name={l.voice} picture={picOf(l.voice)} size={18} />
                    {[l.voice, ENGINE_LABEL[l.engine] || l.engine, `seed ${l.seed}`, tuneLabel(l), secs(l.duration)].filter(Boolean).join(' · ')}
                  </>
                }
                actions={
                  <>
                    <button className="btn btn-small btn-primary" onClick={() => sendToCreate(l)}>
                      Use in a shot
                    </button>
                    <MoreMenu
                      items={[
                        { label: 'Say it again in this voice', onClick: () => (setVoiceId(voices.find((v) => v.name === l.voice)?.id || voiceId), setText(l.text), setTune({ control: l.control || '', cfg: l.cfg ?? TUNE_DEFAULT.cfg, steps: l.steps ?? TUNE_DEFAULT.steps }), setTuneKey((k) => k + 1), window.scrollTo?.(0, 0), document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'smooth' })) },
                        { label: 'Show file', onClick: () => window.ivstudio.files.reveal(l.file) },
                        { label: 'Delete', danger: true, onClick: () => remove(l) }
                      ]}
                    />
                  </>
                }
              />
            ))}
            {shown.length === 0 && <p className="audio-empty dim">No lines match “{q}”.</p>}
          </div>
          {moreLines}
        </Group>
      )}
    </div>
  )
}
