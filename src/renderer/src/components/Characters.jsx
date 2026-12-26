import { useEffect, useRef, useState } from 'react'
import { LoraPicker, loraTitle } from './Loras'
import { ask } from './Confirm'
import Hero from './Hero'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import TileDelete from './TileDelete'
import { MediaEditor, MediaTile } from './MediaEditor'
import { fileUrl } from './edit/model'
import { media } from '../media'
import { StepHead } from './CreateKit'
import { LoraIcon, RefModIcon, RefModMaker, RefModPicker, SourceChooser } from './CharacterSources'
import CharacterProfile from './CharacterProfile'
import { useRenderSettings } from '../useRenderPlace'
import { refmodChip, renderPlace } from '../renderPlace'
import { captionItems, needsCaption } from '../../../service/loracaptions'
import MicButton from './MicButton'
import { Group, InOut, RunsDot, StatusPill } from './PageKit'
import { showFor } from '../../../service/bible'

const STEPS = [
  ['design', 'Design'],
  ['clips', 'Clips'],
  ['train', 'Train'],
  ['pick', 'Pick']
]
// a style LoRA (GitHub #86) has no face to design and no talking clips: its pictures, then Train and Pick
const STYLE_STEPS = [
  ['design', 'Pictures'],
  ['train', 'Train'],
  ['pick', 'Pick']
]
const stepsFor = (t) => (t.kind === 'style' ? STYLE_STEPS : STEPS)
// what each step of the wizard is for, under its name
const STEP_SUB = { design: 'Their face and scenes', clips: 'Voice and talking clips', train: 'Here or in the cloud', pick: 'Test and choose one' }
const STYLE_SUB = { ...STEP_SUB, design: 'Your pictures and captions' }
const DONE = ['success', 'error', 'cancelled']
const RUNNING = ['preparing', 'models', 'uploading', 'training']
const STATE_TEXT = {
  preparing: 'Building the dataset…',
  models: 'Getting the H3 training files ready (about 42 GB in your cloud storage, the first time only)…',
  uploading: 'Uploading the dataset…',
  training: 'Training',
  done: 'Training finished',
  failed: 'Training stopped',
  stopped: 'Stopped'
}
const src = (file) => (file?.url ? media(file.url) : file?.path ? fileUrl(file.path) : null)

// Make a new character: [id, what you have, one line]
const WAYS = [
  ['nothing', 'Nothing yet', 'Add a ready-made actor'],
  ['words', 'An idea of them', 'Describe them, get a face'],
  ['photos', 'Photos', 'Their face from a few sides'],
  ['lora', 'A LoRA or RefMod', 'One you already have']
]

// Every character in one place: the ones you can use now (presets), ready-made ones to download, and
// characters you're designing or training. Each is a portrait card; its settings open in a pop-up.
// A character's profile to open from another page (Create → Image's "Add a ... LoRA"): kept until the Characters
// page is there to open it, and sent at once in case it already is.
let pendingOpen = null
export function openCharacterProfile(id, tab = 'look') {
  pendingOpen = { id, tab }
  window.dispatchEvent(new CustomEvent('iv:character-open', { detail: pendingOpen }))
}

export function CharacterList({ openCharacter, openShot, notify, characters, setCharacters, go, startShotWith, setup }) {
  const pcCanTrain = usePcCanTrain(setup)
  // where renders go (this PC or the cloud): a RefMod is made there, and on the cloud the LoRA list is its saved one
  const renderSettings = useRenderSettings()
  const place = renderPlace(renderSettings)
  const [rechecking, setRechecking] = useState(false)
  const [list, setList] = useState(null)
  // which character's LoRA the picker is choosing ('new' adds a character)
  const [pickFor, setPickFor] = useState(null)
  const [editing, setEditing] = useState(null)
  // the profile's first tab when it opens (a character made from photos opens on Pictures)
  const [editTab, setEditTab] = useState('look')
  const [ready, setReady] = useState([])
  const [loras, setLoras] = useState([])
  const [progress, setProgress] = useState({})
  const [voices, setVoices] = useState([])
  const [refmods, setRefmods] = useState([])
  // adding: 'choose' (LoRA or RefMod), 'refmod' (the RefMod list for a new character) or a character id (another RefMod for it)
  const [adding, setAdding] = useState(null)
  // Train your own: 'lora' (design and train), 'refmod' (make one from pictures) or 'style' (a style LoRA)
  const [path, setPath] = useState(null)
  const [name, setName] = useState('')
  const [styleName, setStyleName] = useState('')
  const [who, setWho] = useState('a woman in her thirties')
  // Make a new character: the way picked (none yet: the ready-made actors while there are some to add), and the name
  // for From photos
  const [start, setStart] = useState(null)
  const [photoName, setPhotoName] = useState('')
  const C = window.ivstudio.characters
  const loadReady = () => C.catalog().then(setReady, () => {})
  useEffect(() => {
    window.ivstudio.voices.list().then(setVoices, () => {})
    window.ivstudio.training.list().then(setList)
    loadReady()
    C.loras().then(setLoras, () => {})
    window.ivstudio.refmods.list().then(setRefmods, () => {})
    return C.onProgress(({ id, progress: p }) => setProgress((x) => ({ ...x, [id]: p })))
  }, [])
  async function create() {
    try {
      openCharacter((await window.ivstudio.training.create({ name, who })).id)
    } catch (err) {
      notify(err.message)
    }
  }
  async function createStyle() {
    try {
      openCharacter((await window.ivstudio.training.create({ name: styleName, kind: 'style' })).id)
    } catch (err) {
      notify(err.message)
    }
  }
  async function saveCharacter(id, patch) {
    setCharacters(await C.save(characters.map((c) => (c.id === id ? { ...c, ...patch } : c))))
  }
  const refresh = async () => setCharacters(await C.list())
  const openBible = (id, tab = 'look') => (setEditTab(tab), setEditing(id))
  useEffect(() => {
    const take = (d) => {
      if (!d?.id) return
      pendingOpen = null
      openBible(d.id, d.tab || 'look')
    }
    take(pendingOpen)
    const on = (e) => take(e.detail)
    window.addEventListener('iv:character-open', on)
    return () => window.removeEventListener('iv:character-open', on)
  }, [])
  // a new character from photos: name it, pick the pictures, and its bible opens on Pictures
  async function fromPhotos(newName) {
    const files = await window.ivstudio.files.pick('picture')
    if (!files.length) return
    try {
      const made = await C.saveOne({ name: newName })
      await C.addPictures({ id: made.id, files })
      await refresh()
      setAdding(null)
      openBible(made.id, 'pictures')
    } catch (err) {
      notify(err.message)
    }
  }
  async function install(id) {
    setProgress((x) => ({ ...x, [id]: 0 }))
    try {
      await C.install(id)
      setCharacters(await C.list())
      window.ivstudio.voices.list().then(setVoices, () => {})
      notify(`${ready.find((r) => r.id === id)?.name} is ready: pick them in Create and write {char} in the prompt.`, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setProgress((x) => ({ ...x, [id]: undefined }))
      loadReady()
    }
  }
  const has = (lora) => loras.some((l) => l.replace(/\\/g, '/').toLowerCase() === String(lora).replace(/\\/g, '/').toLowerCase())
  // a RefMod character needs its RefMod in ComfyUI; a LoRA one its LoRA; one with neither (pictures or words) needs
  // nothing there
  const isRef = (c) => !c.lora && !!c.refmod
  const bibleOnly = (c) => !c.lora && !c.refmod
  const found = (c) => (bibleOnly(c) ? true : isRef(c) ? refmods.includes(c.refmod) : has(c.lora))
  // On the cloud the LoRA list is the one your cloud GPU gave last time (#111): Check again asks a running GPU now
  const cloudList = place.where === 'cloud'
  const missingLora = characters.some((c) => c.lora && !has(c.lora))
  async function recheckLoras() {
    setRechecking(true)
    try {
      const r = await C.recheck()
      setLoras(r.loras || [])
      if (r.fresh === false) notify('No cloud GPU is running, so this is the list it gave last time. It’s checked again by itself the next time one is up.')
    } catch (err) {
      notify(err.message)
    } finally {
      setRechecking(false)
    }
  }
  const offered = ready.filter((r) => !characters.some((c) => c.id === r.id))
  const face = (c) => c.picture || ready.find((r) => r.id === c.id)?.picture
  const voiceOf = (c) => voices.find((v) => v.id === c.voiceId)
  const downloadLabel = (id, size) => (progress[id] != null ? `Downloading ${Math.round(progress[id] * 100)}%` : `Download · ${Math.round(size / 1e6)} MB`)
  const open = characters.find((c) => c.id === editing)
  const way = start || (offered.length || !ready.length ? 'nothing' : 'words')
  const unfinished = (list || []).filter((t) => !t.characterId).length

  return (
    <div className="characters">
      {!open && (
      <>
      <Stage compact effect="halo" art="characters" title="Characters" kicker="Your recurring actors">
        {/* the same name as From a description below: a new character to design */}
        <QuickBar label="A new character's name" placeholder="Name a new character, e.g. Maya Ortiz" value={name} onChange={setName} goLabel="Design them" disabled={!name.trim()} onGo={create} />
      </Stage>
      <p className="small dim cast-lede">
        The same face and voice in every shot and every model. Pick one in Create or Sequences and write <span className="mono">{'{char}'}</span> where they go.
      </p>

      <datalist id="iv-loras">
        {loras.filter((l) => /h3|minimax/i.test(l)).map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>

      <Group id="cast" title="Your cast" sub="Click one for their page." count={characters.length} className="pk-cast">
        {cloudList && missingLora && (
          <p className="dim small">
            LoRA missing is from the list your cloud GPU gave last time.{' '}
            <button className="btn btn-small" disabled={rechecking} onClick={recheckLoras}>
              {rechecking ? 'Checking…' : 'Check again'}
            </button>
          </p>
        )}
        <div className="pk-cast-grid">
          {characters.map((c) => {
            const ok = found(c)
            const v = voiceOf(c)
            const first = c.name.split(/\s+/)[0]
            const h3 = showFor('h3', c, { exists: has })
            const sd = showFor('seedance', c)
            const picLoras = Object.entries(c.models || {}).filter(([k, m]) => k !== 'h3' && m?.loras?.length).length
            const rows = [
              ['H3', isRef(c) ? (ok ? 'their RefMod' : 'RefMod not found') : h3.way === 'lora' ? 'their LoRA' : c.lora ? 'LoRA file not found' : h3.way === 'pictures' ? 'their face picture' : 'words', !ok],
              ['Seedance', sd.way === 'pictures' ? `${sd.pictures.length} picture${sd.pictures.length > 1 ? 's' : ''}` : 'words only'],
              ['Pictures', picLoras ? `their LoRA in ${picLoras} model${picLoras > 1 ? 's' : ''}` : c.picture ? 'their face picture' : 'words'],
              ['Voice', !v ? 'none yet' : v.name === c.name ? 'their own' : `${v.name} (borrowed)`, !v]
            ]
            return (
              <div key={c.id} className="pk-castcard">
                <button className="pk-castcard-open" onClick={() => openBible(c.id)} aria-label={`${c.name}: their page`}>
                  <span className="pk-castcard-face">
                    {face(c) ? <img src={fileUrl(face(c))} alt="" /> : <span className="portrait-initial">{c.name.slice(0, 1)}</span>}
                    {!ok && <StatusPill status="next">1 thing to fix</StatusPill>}
                    <span className="pk-castcard-name">{c.name}</span>
                  </span>
                  <span className="pk-castcard-rows">
                    {rows.map(([k, val, warn]) => (
                      <span key={k} className="pk-castcard-row small">
                        <span>{k}</span>
                        <span className={warn ? 'pink' : 'dim'}>{val}</span>
                      </span>
                    ))}
                  </span>
                </button>
                {ok ? (
                  startShotWith && (
                    <button className="btn btn-primary pk-castcard-go" onClick={() => startShotWith(c.id)}>
                      New shot with {first}
                    </button>
                  )
                ) : (
                  <button className="btn pk-castcard-go" onClick={() => openBible(c.id, 'models')}>
                    Fix it
                  </button>
                )}
              </div>
            )
          })}
          <button className="pk-castcard-add" onClick={() => document.getElementById('pk-group-make')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <span className="pk-castcard-plus" aria-hidden="true">
              +
            </span>
            <span className="pk-castcard-addname">New character</span>
            <span className="small dim">From nothing, words, photos or a LoRA</span>
          </button>
        </div>
      </Group>

      <Group id="make" title="Make a new character" className="pk-make">
        <div className="pk-ways">
          <div className="pk-ways-list" role="tablist" aria-label="What you have" aria-orientation="vertical">
            {WAYS.map(([id, label, line]) => (
              <button
                key={id}
                role="tab"
                id={`pk-way-${id}`}
                aria-selected={way === id}
                aria-controls="pk-way-panel"
                tabIndex={way === id ? 0 : -1}
                className={`pk-way ${way === id ? 'on' : ''}`}
                onClick={() => setStart(id)}
                onKeyDown={(e) => {
                  const i = WAYS.findIndex(([w]) => w === id)
                  const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1 }[e.key]
                  if (to == null) return
                  e.preventDefault()
                  const next = WAYS[(to + WAYS.length) % WAYS.length][0]
                  setStart(next)
                  document.getElementById(`pk-way-${next}`)?.focus()
                }}
              >
                <span className="pk-way-name">{label}</span>
                <span className="small">{line}</span>
              </button>
            ))}
          </div>
          <div className="pk-way-panel" id="pk-way-panel" role="tabpanel" aria-labelledby={`pk-way-${way}`}>
            {way === 'nothing' && (
              <>
                <h3>Ready-made actors</h3>
                <p>IV Studio’s own invented people, each with their H3 LoRA, pictures and voice. Add one and they join your cast.</p>
                {ready.length === 0 && <p className="dim">None to show yet.</p>}
                <div className="pk-ready-list">
                  {ready.map((r) => {
                    const added = characters.some((c) => c.id === r.id)
                    return (
                      <div key={r.id} className={`pk-ready-card ${added ? 'added' : ''}`}>
                        <span className="pk-ready-face">{r.picture ? <img src={fileUrl(r.picture)} alt="" /> : <span className="portrait-initial">{r.name.slice(0, 1)}</span>}</span>
                        <span className="pk-ready-name">{r.name}</span>
                        {added ? (
                          <span className="small dim">In your cast</span>
                        ) : r.available ? (
                          <button className="btn btn-primary" disabled={progress[r.id] != null} onClick={() => install(r.id)}>
                            {downloadLabel(r.id, r.lora.size)}
                          </button>
                        ) : (
                          <span className="small dim">Coming soon</span>
                        )}
                      </div>
                    )
                  })}
                </div>
                <RunsDot runs="free" label="Free download" />
              </>
            )}
            {way === 'words' && (
              <>
                <h3>Describe them</h3>
                <p>IV Studio designs their face for you to pick from, then their scenes. Give them talking clips and train their LoRA whenever you like.</p>
                <form
                  className="pk-make-form pk-make-words"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (name.trim()) create()
                  }}
                >
                  <label>
                    <span className="small">Their name</span>
                    <input value={name} placeholder="Maya Ortiz" onChange={(e) => setName(e.target.value)} />
                  </label>
                  <label>
                    <span className="small">Who they are</span>
                    <input value={who} placeholder="a woman in her fifties" onChange={(e) => setWho(e.target.value)} />
                  </label>
                  <button className="btn btn-primary" type="submit" disabled={!name.trim()}>
                    Design them
                  </button>
                </form>
                <RunsDot runs="mixed" label="On your picture models, free or paid" />
              </>
            )}
            {way === 'photos' && (
              <>
                <h3>Use photos of them</h3>
                <p>A few sides of the same face work best. Seedance uses the photos as references, and H3 their face until they have a LoRA. Only invented people, or real people who agreed to it.</p>
                <form
                  className="pk-make-form pk-make-photos"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (photoName.trim()) fromPhotos(photoName.trim())
                  }}
                >
                  <label>
                    <span className="small">Their name</span>
                    <input value={photoName} placeholder="June Park" onChange={(e) => setPhotoName(e.target.value)} />
                  </label>
                  <button className="btn btn-primary" type="submit" disabled={!photoName.trim()}>
                    Pick photos
                  </button>
                </form>
                <RunsDot runs="free" label="Free" />
              </>
            )}
            {way === 'lora' && (
              <>
                <h3>Use a LoRA or RefMod you have</h3>
                <p>An H3 LoRA in ComfyUI or from Civitai, with its trigger word, or a RefMod you already made. They’re ready in H3 straight away; add photos after for Seedance.</p>
                <div className="pk-way-btns">
                  <button className="btn btn-primary" onClick={() => setPickFor('new')}>
                    Pick a LoRA
                  </button>
                  <button className="btn" onClick={() => setAdding('refmod')}>
                    Pick a RefMod
                  </button>
                </div>
                <RunsDot runs="free" label="Free" />
              </>
            )}
          </div>
        </div>
      </Group>

      <Group id="better" title="Make them better" sub="Optional. Teach a model one face, or one look." className="pk-better train-own">
        <div className="pk-trainers">
          {[
            ['lora', 'Train a LoRA', 'The best likeness in H3', 'A character and talking clips', 'Their own H3 LoRA', pcCanTrain ? 'mixed' : 'paid', pcCanTrain ? 'Free on your PC, or $3 to $4 in the cloud' : '$3 to $4 in the cloud'],
            ['refmod', 'Make a RefMod', 'A saved reference, no training', 'Your pictures of them', 'A reference pack, in seconds', place.free ? 'free' : 'paid', refmodChip(renderSettings)],
            ['style', 'Train a style', 'A look, not a person', '15 to 30 pictures in one look', 'A style for any shot', pcCanTrain ? 'free' : 'paid', pcCanTrain ? 'Free on your PC' : 'On a cloud GPU']
          ].map(([id, label, line, input, output, runs, words]) => (
            <button key={id} className={`pk-trainer ${path === id ? 'on' : ''}`} aria-expanded={path === id} aria-controls="pk-trainer-form" onClick={() => setPath(path === id ? null : id)}>
              <span className="pk-trainer-text">
                <span className="pk-trainer-name">{label}</span>
                <span className="small">{line}</span>
              </span>
              <InOut input={input} output={output} />
              <RunsDot runs={runs} label={words} />
            </button>
          ))}
        </div>
        <div id="pk-trainer-form">
        {path === 'lora' && (
          <form
            className="cast-new train-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) create()
            }}
          >
            <label>
              <span className="mono label">Name</span>
              <input value={name} placeholder="e.g. Maya Ortiz" onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span className="mono label">Who</span>
              <input value={who} placeholder="a man in his fifties" onChange={(e) => setWho(e.target.value)} />
            </label>
            <button className="btn btn-primary" type="submit" disabled={!name.trim()}>
              Start designing
            </button>
            <div className="pk-train-how small">
              <p>
                <b>What’s a LoRA?</b> A small file that teaches H3 one face, so they look like themselves in every shot. Only invented people, or real people who agreed to it.
              </p>
              <p>
                <b>How it goes:</b> design them or use your photos, make talking clips here, train for about 30 minutes, then pick the best result.
              </p>
              <p>
                <b>Needs:</b> {pcCanTrain ? 'nothing more, this graphics card can train.' : 'an NVIDIA card with 16 GB or more, or your RunPod or Modal account.'}
              </p>
            </div>
          </form>
        )}
        {path === 'style' && (
          <form
            className="cast-new train-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (styleName.trim()) createStyle()
            }}
          >
            <label>
              <span className="mono label">Style name</span>
              <input value={styleName} placeholder="e.g. Rainy noir" onChange={(e) => setStyleName(e.target.value)} />
            </label>
            <button className="btn btn-primary" type="submit" disabled={!styleName.trim()}>
              Start
            </button>
          </form>
        )}
        {path === 'refmod' && (
          <div className="train-form">
            <RefModMaker
              notify={notify}
              onCancel={() => setPath(null)}
              onMade={async (c) => {
                setCharacters(await C.list())
                window.ivstudio.refmods.list().then(setRefmods, () => {})
                setPath(null)
                openBible(c.id, 'models')
              }}
            />
          </div>
        )}
        </div>
        <TrainingQueue notify={notify} open={openCharacter} />
      </Group>
        {list?.length > 0 && (
      <Group id="trainings" title="Designs and trainings" sub={unfinished > 0 ? `${unfinished} not finished. Open one to carry on.` : 'Open one to see its clips and results.'} count={list.length} className="pk-trainings">
            <div className="cast-grid cast-grid-small">
              {list.map((t) => (
                <div key={t.id} className="portrait tile-wrap">
                  <button className="portrait-open" onClick={() => openCharacter(t.id)}>
                    <span className="portrait-face">{t.cover ? <Face file={src(t.cover)} name={t.name} /> : <span className="portrait-initial">{t.name.slice(0, 1)}</span>}</span>
                    <span className={`portrait-flag mono ${t.characterId || t.styleLora ? 'ok' : ''}`}>{t.characterId || t.styleLora ? 'Trained' : t.state ? STATE_TEXT[t.state] || t.state : `Step: ${stepsFor(t).find(([k]) => k === t.step)?.[1] || t.step}`}</span>
                    <span className="portrait-body">
                      <span className="portrait-name">{t.name}</span>
                      <span className="portrait-meta mono">
                        {t.kind === 'style' ? 'Style · ' : ''}
                        {t.trigger}
                      </span>
                    </span>
                  </button>
                  <TileDelete name={t.name} keeps={t.styleLora ? 'The style LoRA stays in your LoRAs; this removes the pictures, captions and dataset.' : t.characterId ? 'The character preset and its LoRA stay; this removes the design stills, clips and dataset.' : 'This removes its design stills, clips and dataset.'} notify={notify} onDelete={async () => (await window.ivstudio.training.delete(t.id), setList(await window.ivstudio.training.list()))} />
                </div>
              ))}
            </div>
      </Group>
        )}

      </>
      )}
      {open && (
        <CharacterProfile
          c={open}
          face={face(open)}
          hasLora={(l) => !l || has(l) || !loras.length}
          isRef={isRef(open)}
          voices={voices}
          offer={ready.find((r) => r.id === open.id && r.available)}
          progress={progress[open.id]}
          downloadLabel={downloadLabel}
          install={() => install(open.id)}
          chooseLora={() => setPickFor(open.id)}
          chooseRefMod={() => setAdding(open.id)}
          newShot={startShotWith && found(open) ? () => startShotWith(open.id) : null}
          openShot={openShot}
          refresh={refresh}
          notify={notify}
          go={go}
          Turnaround={Turnaround}
          startTab={editTab}
          remove={async () => {
            setEditing(null)
            setCharacters(await C.save(characters.filter((x) => x.id !== open.id)))
          }}
          onBack={() => setEditing(null)}
        />
      )}
      {adding === 'new' && <NewCharacter onClose={() => setAdding(null)} fromPhotos={fromPhotos} onLora={() => (setAdding(null), setPickFor('new'))} onRefMod={() => setAdding('refmod')} onDesign={(n) => (setAdding(null), setName(n), setPath('lora'), setTimeout(() => document.querySelector('.train-own')?.scrollIntoView({ behavior: 'smooth' }), 50))} />}
      {adding === 'choose' && <SourceChooser onClose={() => setAdding(null)} onLora={() => (setAdding(null), setPickFor('new'))} onRefMod={() => setAdding('refmod')} />}
      {adding && adding !== 'choose' && adding !== 'new' && (
        <RefModPicker
          current={adding === 'refmod' ? null : characters.find((c) => c.id === adding)?.refmod}
          onClose={() => setAdding(null)}
          onPick={async ({ name: mod, title }) => {
            // a new character from the RefMod (its settings open next), or another RefMod for an existing one
            if (adding === 'refmod') {
              const id = `char${Date.now().toString(36)}`
              setCharacters(await C.save([...characters, { id, name: title, refmod: mod, strength: 1, trigger: '' }]))
              openBible(id, 'models')
            } else await saveCharacter(adding, { refmod: mod })
            setAdding(null)
          }}
        />
      )}
      {pickFor && (
        <LoraPicker
          notify={notify}
          go={go}
          onClose={() => setPickFor(null)}
          onPick={async ({ name, words = [], title }) => {
            // a new character from the LoRA (its settings open next), or another LoRA for an existing one
            if (pickFor === 'new') {
              const id = `char${Date.now().toString(36)}`
              setCharacters(await C.save([...characters, { id, name: title || loraTitle(name), lora: name, strength: 0.8, trigger: words[0] || 'n4m3' }]))
              openBible(id, 'look')
            } else await saveCharacter(pickFor, { lora: name, ...(words[0] ? { trigger: words[0] } : {}) })
            setPickFor(null)
          }}
        />
      )}
    </div>
  )
}

// One character's settings in a pop-up: name, trigger, strength, LoRA and voice. Changes save as you type.
// New character: name them, then how to start. Photos make a bible straight away (its Pictures tab opens); a LoRA or
// RefMod you have opens their pickers; a description goes to Train your own (design faces, then train).
function NewCharacter({ onClose, fromPhotos, onLora, onRefMod, onDesign }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const named = name.trim()
  const ways = [
    ['photos', 'From photos', 'Pictures of them from a few sides. Seedance uses them as references, and H3 their face until they have a LoRA.', true],
    ['lora', 'From a LoRA you have', 'An H3 LoRA in ComfyUI or from Civitai, with its trigger word. Add photos after for Seedance.', false],
    ['refmod', 'From a RefMod', 'A RefMod you already made. Add photos after for Seedance.', false],
    ['design', 'From a description', 'Describe who they are; IV Studio designs their face, then you can train their LoRA.', true]
  ]
  async function pick(way) {
    if (way === 'lora') return onLora()
    if (way === 'refmod') return onRefMod()
    if (way === 'design') return onDesign(named)
    setBusy(true)
    await fromPhotos(named)
    setBusy(false)
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal bible-new" role="dialog" aria-label="New character">
        <div className="cast-modal-top">
          <h2>New character</h2>
          <button className="link-btn mono cast-modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <label className="bible-field">
          <span className="mono label">Name</span>
          <input autoFocus value={name} placeholder="e.g. June Park" onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="small dim">How do you want to start? You can add the rest later: photos, LoRAs, their look and voice all live in one character. Only invented people, or real people who agreed to it.</p>
        <div className="bible-ways">
          {ways.map(([id, title, sub, needsName]) => (
            <button key={id} className="bible-way" disabled={busy || (needsName && !named)} onClick={() => pick(id)} title={needsName && !named ? 'Name them first' : ''}>
              <span className="bible-way-title">{title}</span>
              <span className="small dim">{sub}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// One character from design to a saved preset.
export function CharacterTrainer({ trainingId, notify, go, setCharacters, setup }) {
  const pcCanTrain = usePcCanTrain(setup)
  const [t, setT] = useState(null)
  const [meta, setMeta] = useState(null)
  const [step, setStep] = useState(null)
  const [busy, setBusy] = useState(null)
  const [log, setLog] = useState([])
  const live = useRef(true)

  const load = () => window.ivstudio.training.get(trainingId).then((x) => live.current && setT(x), (err) => notify(err.message))
  useEffect(() => {
    live.current = true
    window.ivstudio.training.meta().then(setMeta)
    load()
    const offChange = window.ivstudio.training.onChanged(({ id }) => id === trainingId && load())
    const offLog = window.ivstudio.training.onLog(({ id, line }) => id === trainingId && setLog((l) => [...l.slice(-300), line]))
    return () => {
      live.current = false
      offChange()
      offLog()
    }
  }, [trainingId])
  useEffect(() => {
    if (t && !step) setStep({ done: 'pick', pick: 'pick', train: 'train', clips: 'clips', design: 'design' }[stepOf(t)])
  }, [t])

  // Keep polling while renders are queued or running.
  const pending = t && Object.values(t.jobs || {}).some((j) => !DONE.includes(j.status))
  useEffect(() => {
    if (!pending) return
    const h = setInterval(load, 3000)
    return () => clearInterval(h)
  }, [pending])
  // A training that runs on Modal without this window streaming it: read its log from storage now and then.
  const detached = t?.train?.state === 'training'
  useEffect(() => {
    if (!detached) return
    const check = () => window.ivstudio.training.check(trainingId).catch(() => {})
    check()
    const h = setInterval(check, 60000)
    return () => clearInterval(h)
  }, [detached])

  async function act(label, fn) {
    setBusy(label)
    try {
      const r = await fn()
      if (r?.id === trainingId) await load()
      return r
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }

  if (!t || !meta || !step) return null
  const job = (id) => t.jobs?.[id]
  const save = (patch) => act('Saving', () => window.ivstudio.training.save(trainingId, patch))

  return (
    <div className="characters trainer">
      <Hero art="characters" help="character" title={t.name} kicker={`${t.kind === 'style' ? 'Style' : 'Character'} · trigger ${t.trigger}`} />
      <ol className="wizard-steps" aria-label="Steps">
        {stepsFor(t).map(([id, label], i) => {
          const steps = stepsFor(t)
          const reached = steps.findIndex(([x]) => x === stepOf(t)) >= i
          return (
            <li key={id} className={`${step === id ? 'on' : ''} ${reached ? 'reached' : ''}`}>
              <button onClick={() => setStep(id)} aria-current={step === id ? 'step' : undefined}>
                <span className="wizard-n">{reached && step !== id && steps.findIndex(([x]) => x === stepOf(t)) > i ? '✓' : i + 1}</span>
                <span className="wizard-label">{label}</span>
                <span className="wizard-sub dim small">{(t.kind === 'style' ? STYLE_SUB : STEP_SUB)[id]}</span>
              </button>
            </li>
          )
        })}
      </ol>
      {busy && <p className="mono small dim">{busy}…</p>}

      {step === 'design' && t.kind === 'style' && <StylePictures t={t} act={act} save={save} trainingId={trainingId} notify={notify} next={() => setStep('train')} />}
      {step === 'design' && t.kind !== 'style' && <Design t={t} job={job} act={act} save={save} trainingId={trainingId} notify={notify} />}
      {step === 'clips' && <Clips t={t} job={job} act={act} save={save} trainingId={trainingId} meta={meta} notify={notify} next={() => setStep('train')} />}
      {step === 'train' && <Train t={t} act={act} meta={meta} log={log} go={go} trainingId={trainingId} next={() => setStep('pick')} pcCanTrain={pcCanTrain} notify={notify} />}
      {step === 'pick' && <Pick t={t} job={job} act={act} trainingId={trainingId} go={go} setCharacters={setCharacters} />}
    </div>
  )
}

function stepOf(t) {
  if (t.characterId || t.styleLora || t.train?.state === 'done') return 'pick'
  if (t.train) return 'train'
  if (t.kind === 'style') return 'design'
  if (t.stills.some((s) => s.file)) return 'clips'
  return 'design'
}

// A render's picture or video, or how far it has got.
// A likeness score as a small badge: ArcFace cosine similarity with the picked face.
function Score({ value }) {
  if (value == null) return null
  const tone = value >= 0.5 ? 'good' : value >= 0.4 ? 'ok' : 'low'
  return <span className={`char-score ${tone}`} title="Face likeness with the picked face (InsightFace ArcFace): 0.6+ the same person, 0.4-0.6 a family resemblance, under 0.4 someone else">{value.toFixed(2)}</span>
}

// Scoring stills and clips against the picked face, after a one-time download of InsightFace's models.
function Likeness({ t, act, trainingId, pick }) {
  const [st, setSt] = useState(null)
  const [progress, setProgress] = useState(null)
  useEffect(() => {
    window.ivstudio.shinobi.status().then(setSt)
    return window.ivstudio.shinobi.onFaceProgress(setProgress)
  }, [])
  if (!st || !t.face) return null
  if (!st.faceModels)
    return (
      <div className="char-likeness">
        <p className="small">
          <span className="pink">Rank by likeness.</span> IV Studio can score every still and clip against the picked face and keep the closest, the way Tess's set was chosen. It uses InsightFace's face models (289 MB, downloaded once from InsightFace's release{st.installed ? '' : ', with Shinobi’s engine, about 440 MB'}). {st.faceLicence}
        </p>
        <button className="btn btn-small" onClick={() => act('Downloading the face models', () => window.ivstudio.shinobi.faceModels()).then(() => window.ivstudio.shinobi.status().then(setSt))}>
          {progress != null && progress < 1 ? `Downloading… ${Math.round(progress * 100)}%` : 'Download the face models'}
        </button>
      </div>
    )
  return (
    <div className="char-likeness">
      <button className="btn btn-small" onClick={() => act('Scoring likeness', () => window.ivstudio.training.rank(trainingId, { pick }))}>
        {pick ? 'Score and keep the closest of each scene' : 'Score against the face'}
      </button>
      {t.rankedAt && <span className="mono small dim">Scored {new Date(t.rankedAt).toLocaleTimeString()}. 0.5+ good · 0.4–0.5 fair · under 0.4 another face</span>}
    </div>
  )
}

function Render({ j, kind = 'image', onClick, picked, score }) {
  if (!j || !DONE.includes(j.status))
    return <div className="char-pending mono small dim">{j?.status === 'running' ? `Rendering${j.progress?.max ? ` ${Math.round((100 * j.progress.value) / j.progress.max)}%` : '…'}` : j?.queuePosition ? `Queued · ${j.queuePosition}` : 'Queued'}</div>
  if (j.status !== 'success') return <div className="char-pending mono small pink">{j.error || j.status}</div>
  const out = j.outputs.find((o) => o.kind === (kind === 'image' ? 'image' : 'preview'))
  if (!out) return <div className="char-pending mono small dim">No output</div>
  return kind === 'image' ? (
    <button className={`char-img ${picked ? 'picked' : ''}`} onClick={() => onClick?.(out)}>
      <img src={media(out.url)} alt="" />
      <Score value={score} />
    </button>
  ) : (
    <div className="char-video-wrap">
      <video className="char-video" src={media(out.url)} controls preload="metadata" />
      <Score value={score} />
    </div>
  )
}

function Design({ t, job, act, save, trainingId, notify }) {
  const [faceText, setFaceText] = useState(t.faceText)
  const [who, setWho] = useState(t.who)
  const [trigger, setTrigger] = useState(t.trigger)
  const [caption, setCaption] = useState('')
  const T = window.ivstudio.training
  return (
    <>
      <section className="block create-step">
        <StepHead n={1} title="The face" />
        <div className="row">
          <span className="row-label">Who</span>
          <input value={who} onChange={(e) => setWho(e.target.value)} onBlur={() => who !== t.who && save({ who })} />
        </div>
        <div className="row">
          <span className="row-label">Trigger word</span>
          <input className="mono" value={trigger} onChange={(e) => setTrigger(e.target.value)} onBlur={() => trigger !== t.trigger && save({ trigger })} />
        </div>
        <p className="small dim">Made up, so H3 has no idea what it means until it learns this face. Prompts write {'{char}'} for it.</p>
        <span className="row-label">Face</span>
        <textarea rows={3} value={faceText} placeholder="e.g. oval face, light freckles across the nose, hazel eyes, straight dark brown shoulder-length hair with a side parting, thin eyebrows" onChange={(e) => setFaceText(e.target.value)} />
        <MicButton />
        <p className="small dim">Only the face and hair: age, face shape, eyes, skin, hair. It's used for the design stills only; captions never mention it, so the face binds to the trigger word.</p>
        <button className="btn btn-primary" onClick={() => act('Making four faces', () => T.designFaces(trainingId, { faceText, who }))}>
          {t.faceCandidates.length ? 'Make four more faces' : 'Make four faces'}
        </button>
        {t.faceCandidates.length > 0 && (
          <div className="char-grid">
            {t.faceCandidates.map((c) => (
              <Render key={c.jobId} j={job(c.jobId)} picked={t.face?.jobId === c.jobId} onClick={(file) => act('Picking', () => T.pickFace(trainingId, { jobId: c.jobId, file }))} />
            ))}
          </div>
        )}
        {t.face && <p className="small">Face picked. Every scene uses its seed and description, so they read as one person.</p>}
      </section>

      <section className="block create-step">
        <StepHead n={2} title="Scenes" />
        <p className="small dim">Eight stills in different places, clothes and light, so none of them welds to the trigger. Each scene has four candidates: pick the one that looks most like your face ("Two more" if none do), or leave the scene out. A weak still teaches the LoRA a blend.</p>
        {t.stills.length > 0 && <Likeness t={t} act={act} trainingId={trainingId} pick />}
        {t.stills.some((s) => s.file) && <CaptionBar t={t} act={act} trainingId={trainingId} notify={notify} />}
        {t.face && !t.stills.some((s) => s.source === 'generated') && (
          <button className="btn btn-primary" onClick={() => act('Making the scenes', () => T.designScenes(trainingId))}>
            Make the scene stills
          </button>
        )}
        {t.stills.map((s) => (
          <div key={s.id} className="char-still">
            <div className="char-grid">
              {s.source === 'upload' ? (
                <span className="char-img picked">
                  <img src={src(s.file)} alt="" />
                </span>
              ) : (
                s.candidates.map((c, k) => <Render key={c.jobId} j={job(c.jobId)} picked={s.pick === k} score={c.score} onClick={(file) => act('Picking', () => T.pickStill(trainingId, s.id, { pick: k, file }))} />)
              )}
            </div>
            <div className="char-still-side">
              <CaptionField t={t} kind="still" item={s} act={act} trainingId={trainingId} notify={notify} />
              <div className="row-actions">
                {s.source === 'generated' && (
                  <>
                    <button className="link-btn mono" onClick={() => act('Rendering', () => T.rerollStill(trainingId, s.id))}>
                      Two more
                    </button>
                    <button className="link-btn mono" onClick={() => act('Saving', () => T.pickStill(trainingId, s.id, { pick: null }))}>
                      Leave out
                    </button>
                  </>
                )}
                {s.source === 'upload' && (
                  <button className="link-btn mono" onClick={() => act('Removing', () => T.removeItem(trainingId, 'still', s.id))}>
                    Remove
                  </button>
                )}
                <span className={`mono small ${s.file ? 'cloud-ok' : 'dim'}`}>{s.file ? '● In the set' : 'Not in the set'}</span>
              </div>
            </div>
          </div>
        ))}
      </section>

      <section className="block create-step">
        <StepHead n={3} title="Or your own pictures" />
        <label className="me-snap small">
          <input type="checkbox" checked={!!t.consent} onChange={(e) => save({ consent: e.target.checked })} /> These pictures and clips are of an invented person, or of someone who agreed to be trained
        </label>
        <div className="row">
          <span className="row-label">Caption</span>
          <input value={caption} placeholder="what's in them: clothes, place, framing (never the face)" onChange={(e) => setCaption(e.target.value)} />
        </div>
        <button className="btn btn-small" disabled={!t.consent} onClick={() => addThenCaption({ t, act, notify, trainingId, add: () => T.addStills(trainingId, caption), auto: !caption.trim() })}>
          + Add pictures
        </button>
        {t.consent && <p className="small dim">Leave the caption empty and IV Studio’s local writer writes one for each picture, if it can see pictures. Check them before you train.</p>}
      </section>
    </>
  )
}

// ---------- captions (GitHub #86) ----------
// One picture's or clip's caption: typed here, or written by IV Studio's local writer (Write caption). The input
// is keyed by the caption, so a caption written meanwhile shows at once.
function CaptionField({ t, kind, item, act, trainingId, notify }) {
  const T = window.ivstudio.training
  const missing = needsCaption(item, t)
  return (
    <div className="lora-caption">
      <textarea
        rows={3}
        key={item.caption}
        className={`small ${missing ? 'lora-caption-gap' : ''}`}
        aria-label="Caption"
        defaultValue={item.caption}
        onBlur={(e) => e.target.value !== item.caption && act('Saving', () => T.setCaption(trainingId, kind, item.id, e.target.value))}
      />
      <div className="row-actions">
        <button className="link-btn mono" onClick={() => writeCaptions({ act, notify, trainingId, opts: { itemIds: [item.id] }, label: 'Writing the caption' })}>
          {missing ? 'Write caption' : 'Write again'}
        </button>
        {missing ? <span className="mono small pink">No caption of its own yet</span> : item.captionBy && item.captionBy !== 'you' && <span className="mono small dim">Written by {item.captionBy}</span>}
      </div>
    </div>
  )
}
// The local writer writes captions; what didn't work is said once, after.
async function writeCaptions({ act, notify, trainingId, opts, label = 'Writing captions' }) {
  const r = await act(label, () => window.ivstudio.training.writeCaptions(trainingId, opts))
  const failed = r?.captions?.failed || []
  if (failed.length) notify(`${failed.length} caption${failed.length === 1 ? '' : 's'} weren’t written: ${failed[0].error}`)
  return r
}
// What captions are for, how many are still missing, and the button that writes them.
function CaptionBar({ t, act, trainingId, notify }) {
  const missing = captionItems(t, { only: 'missing' }).length
  return (
    <div className="lora-captions-bar">
      <p className="small dim">
        {t.kind === 'style'
          ? `Captions say what is in each picture and nothing about its look, so the look binds to ${t.trigger}.`
          : `Captions say what is in each picture, never the face, so the face binds to ${t.trigger}.`}{' '}
        IV Studio’s local writer can write them for you (it has to be able to see pictures). Read them before you train.
      </p>
      {missing > 0 ? (
        <button className="btn btn-small" onClick={() => writeCaptions({ act, notify, trainingId, opts: { only: 'missing' } })}>
          Write {missing} missing caption{missing === 1 ? '' : 's'}
        </button>
      ) : (
        <span className="mono small cloud-ok">● Every picture has a caption</span>
      )}
    </div>
  )
}
// Adds pictures or clips; with no caption typed, the writer writes theirs at once if it can see pictures.
async function addThenCaption({ t, act, notify, trainingId, add, auto }) {
  const before = t.stills.length + t.clips.length
  const r = await act('Adding', add)
  if (!r || !auto || r.stills.length + r.clips.length <= before) return
  const w = await window.ivstudio.training.captionWriter().catch(() => null)
  if (w?.vision) await writeCaptions({ act, notify, trainingId, opts: { only: 'missing' } })
  else notify(w?.name ? `${w.name} can’t see pictures, so the captions weren’t written. Type them, or choose a model that can see in Settings › Prompt writer.` : 'The local writer isn’t ready, so the captions weren’t written. Type them, or set it up in Settings › Prompt writer.', 'info')
}

// ---------- a style LoRA's pictures ----------
function StylePictures({ t, act, save, trainingId, notify, next }) {
  const [trigger, setTrigger] = useState(t.trigger)
  const T = window.ivstudio.training
  const items = t.stills.filter((s) => s.file).length + t.clips.filter((c) => c.keep && c.file).length
  return (
    <>
      <section className="block create-step">
        <StepHead n={1} title="The trigger word" />
        <div className="row">
          <span className="row-label">Trigger word</span>
          <input className="mono" value={trigger} onChange={(e) => setTrigger(e.target.value)} onBlur={() => trigger !== t.trigger && save({ trigger })} />
        </div>
        <p className="small dim">Made up, so H3 has no idea what it means until it learns this look. Shots with the style put it at the start of the prompt.</p>
      </section>
      <section className="block create-step">
        <StepHead n={2} title="Your pictures" sub={`${items} in the set`} />
        <p className="small dim">15 to 30 pictures in the one look, of different subjects, places and framing, so the look is the only thing they share. Clips teach how it moves, too.</p>
        <label className="me-snap small">
          <input type="checkbox" checked={!!t.consent} onChange={(e) => save({ consent: e.target.checked })} /> These pictures and clips are mine, or I have the right to train on them
        </label>
        <div className="row-actions">
          <button className="btn btn-small" disabled={!t.consent} onClick={() => addThenCaption({ t, act, notify, trainingId, add: () => T.addStills(trainingId, ''), auto: true })}>
            + Add pictures
          </button>
          <button className="btn btn-small" disabled={!t.consent} onClick={() => addThenCaption({ t, act, notify, trainingId, add: () => T.addClips(trainingId, ''), auto: true })}>
            + Add clips
          </button>
        </div>
        {(t.stills.length > 0 || t.clips.length > 0) && <CaptionBar t={t} act={act} trainingId={trainingId} notify={notify} />}
        <div className="char-clips">
          {t.stills.map((s) => (
            <div key={s.id} className="char-clip">
              <img className="style-pic" src={src(s.file)} alt="" />
              <CaptionField t={t} kind="still" item={s} act={act} trainingId={trainingId} notify={notify} />
              <div className="row-actions">
                <button className="link-btn mono" onClick={() => act('Removing', () => T.removeItem(trainingId, 'still', s.id))}>
                  Remove
                </button>
              </div>
            </div>
          ))}
          {t.clips.map((c) => (
            <div key={c.id} className={`char-clip ${c.keep ? '' : 'left-out'}`}>
              <video className="char-video" src={src(c.file)} controls preload="metadata" />
              <CaptionField t={t} kind="clip" item={c} act={act} trainingId={trainingId} notify={notify} />
              <div className="row-actions">
                <label className="me-snap small">
                  <input type="checkbox" checked={c.keep} onChange={(e) => act('Saving', () => T.keepClip(trainingId, c.id, e.target.checked))} /> In the set
                </label>
                <button className="link-btn mono" onClick={() => act('Removing', () => T.removeItem(trainingId, 'clip', c.id))}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
      <button className="btn btn-primary" onClick={next}>
        Next: train
      </button>
    </>
  )
}

// ---------- the training queue (GitHub #86) ----------
// Trainings lined up, one after another, on the Characters page and in the Train step. A paid one shows its price
// and runs only with its own OK; move them up and down, take them off, or pause the queue.
const QUEUE_TONE = { done: 'ok', running: 'busy', needs_ok: 'ask', waiting: 'idle', failed: 'bad', stopped: 'idle' }
export function TrainingQueue({ notify, open }) {
  const [q, setQ] = useState(null)
  const T = window.ivstudio.training
  useEffect(() => {
    T.queue().then(setQ, () => {})
    return T.onQueue(setQ)
  }, [])
  if (!q?.items?.length) return null
  const run = async (fn) => {
    try {
      const v = await fn()
      if (v?.items) setQ(v)
    } catch (err) {
      notify(err.message)
    }
  }
  async function okOne(e) {
    const yes = await ask({
      kicker: `Uses your ${PLACES[e.where].name} account`,
      title: `OK ${e.name}’s training?`,
      message: `${PLACES[e.where].name} bills by the second. It starts when the trainings before it are done. If the price goes up before then, it asks you again.`,
      details: [
        ['Where', `${PLACES[e.where].name} · ${e.gpu}`],
        ['Time', `about ${e.price.minutes} minutes (${e.price.steps} steps)`],
        ['Cost', e.priceWords]
      ],
      confirm: 'OK this price'
    })
    if (yes) run(() => T.queueApprove(e.id, e.price.dollars))
  }
  const waiting = (e) => ['needs_ok', 'waiting'].includes(e.status)
  const finished = q.items.filter((e) => ['done', 'failed', 'stopped'].includes(e.status)).length
  return (
    <div className="train-queue">
      <div className="train-queue-head">
        <h3>Training queue</h3>
        <span className="dim small">One at a time: each starts when nothing else is training. Paid ones run only with your OK.</span>
        <div className="row-actions">
          <button className="btn btn-small" onClick={() => run(() => T.queuePause(!q.paused))}>
            {q.paused ? 'Resume' : 'Pause'}
          </button>
          {finished > 0 && (
            <button className="link-btn mono" onClick={() => run(() => T.queueClearDone())}>
              Clear finished
            </button>
          )}
        </div>
      </div>
      {q.paused && <p className="small pink">Paused: nothing more starts until you resume. A training already running carries on.</p>}
      <ol className="train-queue-list">
        {q.items.map((e) => (
          <li key={e.id} className={`train-queue-item tone-${QUEUE_TONE[e.status] || 'idle'}`}>
            <button className="link-btn train-queue-name" onClick={() => open?.(e.trainingId)}>
              {e.name}
              <span className="dim small"> · {e.kind === 'style' ? 'style' : 'character'}{e.run?.more ? ` · ${e.run.more} more epochs` : ''}</span>
            </button>
            <span className="mono small">{e.where === 'local' ? 'This PC' : `${PLACES[e.where].name} · ${e.gpu}`}</span>
            <span className="mono small">{e.priceWords}</span>
            <span className="small train-queue-status">{e.statusWords}</span>
            <span className="row-actions">
              {e.status === 'needs_ok' && (
                <button className="btn btn-small btn-primary" onClick={() => okOne(e)}>
                  OK {e.priceWords.replace(/^about /, '~')}
                </button>
              )}
              {waiting(e) && (
                <>
                  <button className="link-btn mono" aria-label="Move up" onClick={() => run(() => T.queueMove(e.id, -1))}>
                    ↑
                  </button>
                  <button className="link-btn mono" aria-label="Move down" onClick={() => run(() => T.queueMove(e.id, 1))}>
                    ↓
                  </button>
                </>
              )}
              {e.status !== 'running' && (
                <button className="link-btn mono" onClick={() => run(() => T.queueRemove(e.id))}>
                  Remove
                </button>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Clips({ t, job, act, save, trainingId, meta, notify, next }) {
  const [lines, setLines] = useState(meta.talks.map((x) => x.line))
  const [caption, setCaption] = useState('')
  const [editing, setEditing] = useState(false)
  const T = window.ivstudio.training
  const kept = t.stills.filter((s) => s.file).length
  const voice = t.voice?.path ? { kind: 'audio', path: t.voice.path, source: t.voice.source, edit: t.voice.edit, info: t.voice.info } : null
  const [voices, setVoices] = useState([])
  useEffect(() => {
    window.ivstudio.voices.list().then(setVoices, () => {})
  }, [])
  async function pickVoice() {
    const [file] = await window.ivstudio.files.pick('audio')
    if (file) save({ voice: { path: file, info: await window.ivstudio.media.probe(file).catch(() => null) } })
  }
  return (
    <>
      <section className="block create-step">
        <StepHead n={1} title="Voice (optional)" />
        <p className="small dim">One of your voices (design one under Audio › Voices) or a clean recording; never a real person's voice without their consent. The clips speak with it, so the LoRA learns it too. 10–30 seconds is plenty.</p>
        {voice ? (
          <div className="voice-control">
            <MediaTile item={voice} label="Voice" onEdit={() => setEditing(true)} onRemove={() => save({ voice: null })} />
          </div>
        ) : (
          <div className="row-actions">
            <button className="btn btn-small" onClick={pickVoice}>
              + Voice recording
            </button>
            {voices.length > 0 && (
              <select value="" onChange={async (e) => {
                const v = voices.find((x) => x.id === e.target.value)
                if (v) save({ voice: { path: v.reference, info: await window.ivstudio.media.probe(v.reference).catch(() => null) } })
              }}>
                <option value="">or one of your voices…</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {editing && voice && (
          <MediaEditor
            item={voice}
            hint="Keep a clean stretch of the voice, without music or other people."
            onApply={(v) => (save({ voice: { path: v.path, source: v.source, edit: v.edit, info: v.info } }), setEditing(false))}
            onClose={() => setEditing(false)}
            notify={notify}
          />
        )}
      </section>

      <section className="block create-step">
        <StepHead n={2} title="Talking clips" />
        <p className="small dim">
          Clips teach how they move and talk. IV Studio renders them with H3 on this PC from two of your stills{voice ? ' and the voice' : ''}: eight 5-second clips, about a minute each. Edit the lines if you like.
        </p>
        {!t.clips.some((c) => c.source === 'generated') && (
          <>
            <div className="char-lines">
              {meta.talks.map((x, k) => (
                <div key={k} className="row">
                  <span className="row-label small dim">{x.scene.split(',')[0]}</span>
                  <input value={lines[k]} onChange={(e) => setLines(lines.map((l, j) => (j === k ? e.target.value : l)))} />
                </div>
              ))}
            </div>
            <button className="btn btn-primary" disabled={kept < 2} onClick={() => act('Queuing the clips', () => T.makeClips(trainingId, { talks: meta.talks.map((x, k) => ({ ...x, line: lines[k] })) }))}>
              Render the talking clips
            </button>
            {kept < 2 && <p className="small pink">Keep at least two stills in Design first.</p>}
          </>
        )}
        <div className="char-clips">
          {t.clips.map((c) => (
            <div key={c.id} className={`char-clip ${c.keep ? '' : 'left-out'}`}>
              {c.source === 'upload' ? <video className="char-video" src={src(c.file)} controls preload="metadata" /> : <Render j={job(c.jobId)} kind="video" score={c.score} />}
              <CaptionField t={t} kind="clip" item={c} act={act} trainingId={trainingId} notify={notify} />
              <div className="row-actions">
                <label className="me-snap small">
                  <input type="checkbox" checked={c.keep} onChange={(e) => act('Saving', () => T.keepClip(trainingId, c.id, e.target.checked))} /> In the set
                </label>
                {c.source === 'upload' ? (
                  <button className="link-btn mono" onClick={() => act('Removing', () => T.removeItem(trainingId, 'clip', c.id))}>
                    Remove
                  </button>
                ) : (
                  DONE.includes(job(c.jobId)?.status) && (
                    <button className="link-btn mono" onClick={() => act('Rendering again', () => T.remakeClips(trainingId, [c.id]))}>
                      Render again
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
        {t.clips.some((c) => c.file) && <Likeness t={t} act={act} trainingId={trainingId} />}
        {t.clips.some((c) => c.file && c.source === 'upload') && <CaptionBar t={t} act={act} trainingId={trainingId} notify={notify} />}
        <p className="small dim">If the face drifts or the mouth smears, render that clip again or leave it out. Every clip uses the picked face as its main reference.</p>
      </section>

      <section className="block create-step">
        <StepHead n={3} title="Or your own clips" />
        <p className="small dim">Phone videos or generations (Seedance, Kling…) of the same person talking. Long clips are cut into 5-second pieces and fitted to H3's frame grid.</p>
        <div className="row">
          <span className="row-label">Caption</span>
          <input value={caption} placeholder="clothes, place, action, framing (never the face or voice)" onChange={(e) => setCaption(e.target.value)} />
        </div>
        <button className="btn btn-small" disabled={!t.consent} onClick={() => addThenCaption({ t, act, notify, trainingId, add: () => T.addClips(trainingId, caption), auto: !caption.trim() })}>
          + Add clips
        </button>
        {!t.consent && <p className="small dim">Tick the consent box in Design first.</p>}
      </section>
      <button className="btn btn-primary" onClick={next}>
        Next: train
      </button>
    </>
  )
}

// The Train step: the set, the recipe (a preset plus what it learns, detail, look and checkpoints, with the rest
// under Advanced), where it trains with an optional spending cap, then progress and Train more.
const PRESET_ORDER = ['quick', 'standard', 'thorough']
const STYLE_ORDER = ['style']
const PRESET_TEXT = {
  quick: ['Quick', 'Rank 8, a shorter run. Likeness early, and tends to stay flexible.'],
  standard: ['Standard', 'What Tess and Theo trained with.'],
  thorough: ['Thorough', 'Half as long again, for a big set or when Standard looks unfinished.'],
  style: ['Style', 'Fizgig’s own style recipe: rank 8, a shorter run, trained on the look rather than a face.']
}
const BUDGETS = [null, 3, 5, 10]
const MORE = [10, 20, 40]
const PRESET_RANK = { quick: 8, standard: 16, thorough: 16, style: 8 }
export function usePcCanTrain(setup) {
  const [scan, setScan] = useState(undefined)
  useEffect(() => {
    window.ivstudio.settings
      .get()
      .then((s) => setScan(s.hardware ? (s.hardware.canTrain ?? ['top', 'all', 'most'].includes(s.hardware.tier)) : null))
      .catch(() => setScan(null))
  }, [])
  if (scan !== null && scan !== undefined) return scan
  const gpu = setup?.items?.find((i) => i.id === 'gpu')?.detail || ''
  const gb = Number(/(\d+(?:\.\d+)?)\s*GB/i.exec(gpu)?.[1] || 0)
  return /nvidia|geforce|rtx/i.test(gpu) && gb >= 16
}

const PLACES = {
  local: { name: 'This PC', who: 'Your graphics card' },
  runpod: { name: 'RunPod', who: 'Your RunPod account' },
  modal: { name: 'Modal', who: 'Your Modal account' }
}

function Seg({ label, value, options, onChange, disabled, hint }) {
  return (
    <div className="train-row">
      <span className="train-row-label mono small">{label}</span>
      <div>
        <div className="segmented wrap">
          {options.map(([v, text]) => (
            <button key={String(v)} className={value === v ? 'on' : ''} disabled={disabled} onClick={() => onChange(v)}>
              {text}
            </button>
          ))}
        </div>
        {hint && <p className="dim small train-row-hint">{hint}</p>}
      </div>
    </div>
  )
}

function Train({ t, act, meta, log, go, trainingId, next, pcCanTrain, notify }) {
  const style = t.kind === 'style'
  const [opts, setOpts] = useState(() => ({ ...(meta.trainDefaults || {}), ...(pcCanTrain ? { where: 'local' } : {}), ...(t.train?.options || {}), ...(style ? { preset: 'style' } : {}) }))
  const where = opts.where || 'modal'
  // the PC check can land after the first draw: a new training then moves to This PC
  useEffect(() => {
    if (pcCanTrain && !t.train?.options?.where) setOpts((o) => ({ ...o, where: 'local' }))
  }, [pcCanTrain])
  const gpus = meta.gpusBy?.[where] || meta.gpus
  const [gpuPick, setGpu] = useState(t.train?.gpu || 'H200')
  const gpu = gpus.some((g) => g.id === gpuPick) ? gpuPick : where === 'modal' ? 'H200' : gpus[0].id
  const [local, setLocal] = useState(null)
  const [epochs, setEpochs] = useState('') // blank: the preset's own
  const [customBudget, setCustomBudget] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [est, setEst] = useState(t.estimate)
  const [more, setMore] = useState(20)
  const [moreEst, setMoreEst] = useState(null)
  const [cloud, setCloud] = useState(null)
  const logEl = useRef(null)
  const T = window.ivstudio.training
  const set = (patch) => setOpts((o) => ({ ...o, ...patch }))
  useEffect(() => {
    window.ivstudio.cloud.status().then(setCloud)
  }, [])
  const checkLocal = () => T.localCheck().then(setLocal, (e) => setLocal({ error: e.message }))
  useEffect(() => {
    if (where === 'local') checkLocal()
  }, [where])
  useEffect(() => {
    T.estimate(trainingId, { gpu, epochs: Number(epochs) || undefined, options: opts }).then(setEst, () => {})
  }, [gpu, epochs, JSON.stringify(opts), t.updatedAt])
  useEffect(() => {
    logEl.current?.scrollTo(0, logEl.current.scrollHeight)
  }, [log])
  const kept = t.stills.filter((s) => s.file).length
  const clips = t.clips.filter((c) => c.keep && c.file).length
  // the smallest set: a face needs 4 stills and 8 items, a style 8 pictures or clips
  const tooFew = style ? kept + clips < 8 : kept < 4 || kept + clips < 8
  const st = t.train?.state
  const running = RUNNING.includes(st)
  const p = t.train?.progress
  const readyBy = {
    modal: !!(cloud?.toolkit && cloud?.workspace),
    runpod: !!cloud?.runpod?.hasKey,
    local: !!(local?.fizgig && local?.missing && !local.missing.length)
  }
  const ready = readyBy[where]
  const free = where === 'local'
  // Train more runs where the run was trained, whatever the place picker says now (GitHub #134)
  const moreWhere = t.train?.where || where
  const readyMore = readyBy[moreWhere]
  const moreFree = moreWhere === 'local'
  const canMore = ['done', 'stopped'].includes(st) && t.train?.name
  useEffect(() => {
    if (canMore) T.estimate(trainingId, { gpu, more, options: { ...t.train.options, budget: opts.budget } }).then(setMoreEst, () => {})
  }, [canMore, gpu, more, opts.budget])
  const budgetLabel = opts.budget ? `$${opts.budget}` : 'No cap'

  // The confirm for a start, or for adding it to the queue: where, recipe, time and price, and the OK for that price.
  function confirmBox(extra, queued) {
    const e = extra ? moreEst : est
    const place = extra ? moreWhere : where
    const free = place === 'local'
    const gpuId = extra ? e?.gpu || t.train?.gpu : gpu
    const gpuLabel = (extra ? meta.gpusBy?.[place] || meta.gpus : gpus).find((g) => g.id === gpuId)?.label || gpuId
    return {
      kicker: free ? 'On this PC, free' : `Uses your ${PLACES[place].name} account`,
      title: queued ? `Add ${t.name} to the training queue?` : extra ? `Train ${t.name} ${extra} more epochs?` : `Train ${t.name}?`,
      message:
        (queued ? `It starts when the trainings before it are done${free ? '' : `, and this OK covers about $${e.dollars}; if the price goes up before it starts, it asks you again`}. ` : '') +
        (free
          ? 'It trains on your graphics card. Don’t render while it trains; it keeps going if you close IV Studio.'
          : place === 'runpod'
            ? `RunPod bills by the second. The first run also downloads the H3 training files into your volume (about 42 GB, 10 to 20 minutes of GPU). The pod removes itself half an hour after training ends${opts.budget ? `, and training stops at your $${opts.budget} cap` : ''}.`
            : `Modal bills by the second and stops the GPU when training ends${opts.budget ? `, or at your $${opts.budget} cap (even if IV Studio is closed)` : ''}.`),
      details: [
        ['Recipe', extra ? `carries on from epoch ${t.train.epochs}, same recipe` : style ? `Style · rank ${est.rank} · ${est.epochs} epochs${opts.detail === 'fine' ? ' · fine detail' : ''}` : `${PRESET_TEXT[opts.preset || 'standard'][0]} · rank ${est.rank} · ${est.epochs} epochs · ${opts.learn === 'look' ? 'look only' : 'look and voice'}${opts.detail === 'fine' ? ' · fine detail' : ''}${opts.mode === 'whole' ? ' · whole look' : ''}`],
        ['Where', free ? 'This PC' : `${PLACES[place].name} · ${gpuLabel}`],
        ...(place === 'modal' ? [['Workspace', cloud.workspace]] : []),
        ['Time', `about ${e.minutes} minutes (${e.steps} steps)${free ? ', a first estimate here' : ''}`],
        ['Cost', free ? 'free' : `about $${e.dollars}${opts.budget && e.dollars > opts.budget ? `, capped at $${opts.budget}` : ''}`]
      ],
      confirm: queued ? 'Add to the queue' : extra ? 'Train more' : 'Start training'
    }
  }
  const runFor = (extra) => (extra ? { gpu: moreFree ? 'local' : t.train?.gpu || gpu, more: extra, options: { budget: moreFree ? null : opts.budget } } : { gpu, epochs: Number(epochs) || undefined, options: { ...opts, budget: free ? null : opts.budget } })
  async function start(extra) {
    const e = extra ? moreEst : est
    if (!e) return
    if (!(await ask(confirmBox(extra, false)))) return
    act('Starting', () => T.start(trainingId, runFor(extra)))
  }
  // The same run, lined up after the trainings before it; a paid one carries the price just OK'd
  async function enqueue(extra) {
    const e = extra ? moreEst : est
    if (!e) return
    if (!(await ask(confirmBox(extra, true)))) return
    const v = await act('Adding to the queue', () => T.queueAdd(trainingId, runFor(extra), free ? null : { dollars: e.dollars }))
    if (v?.items) notify?.(`${t.name} is in the training queue: it starts when the trainings before it are done.`, 'info')
  }

  return (
    <>
      <section className="block create-step">
        <StepHead n={1} title="The set" sub={style ? `${kept} picture${kept === 1 ? '' : 's'} and ${clips} clip${clips === 1 ? '' : 's'}` : `${kept} still${kept === 1 ? '' : 's'} and ${clips} talking clip${clips === 1 ? '' : 's'}`} />
        <p className="small dim">{style ? '15 to 30 pictures in the one look, of different subjects and places, is a good start.' : 'Claire had 8 stills, 7 face crops and 14 clips; Tess 15, 15 and 48 voice clips. 6–10 stills and 8–14 clips is a good start.'}</p>
        {tooFew && <p className="small pink">{style ? 'Too few to learn a style yet: add at least 8 pictures or clips.' : 'Too few to learn a face yet: keep at least 4 stills and 8 items in all.'}</p>}
        {captionItems(t, { only: 'missing' }).length > 0 && <p className="small pink">{captionItems(t, { only: 'missing' }).length} in the set have no caption of their own yet. Write them in the {style ? 'Pictures' : 'Design and Clips'} step.</p>}
        <button className="link-btn mono" onClick={() => act('Building the dataset', () => T.openDataset(trainingId))}>
          Open the dataset folder (to train it yourself) ↗
        </button>
      </section>

      <section className="block create-step">
        <StepHead n={2} title="The recipe" sub={style ? 'Fizgig’s own H3 style recipe.' : 'Tested H3 recipes. Standard suits most characters.'} />
        <div className="train-presets">
          {(style ? STYLE_ORDER : PRESET_ORDER).map((k) => {
            const pe = est?.presets?.[k]
            return (
              <button key={k} className={`train-preset ${(opts.preset || 'standard') === k ? 'on' : ''}`} disabled={running} onClick={() => (set({ preset: k }), setEpochs(''))}>
                {(k === 'standard' || k === 'style') && <span className="wel-rec mono">Default</span>}
                <h3>{PRESET_TEXT[k][0]}</h3>
                {pe && (
                  <span className="mono small train-preset-cost">
                    {pe.epochs} epochs · ~{pe.minutes} min · {free ? 'free' : `~$${pe.dollars}`}
                  </span>
                )}
                <p className="dim small">{PRESET_TEXT[k][1]}</p>
              </button>
            )
          })}
        </div>
        <div className="train-rows">
          {!style && <Seg
            label="What it learns"
            value={opts.learn || 'look_voice'}
            onChange={(v) => set({ learn: v })}
            disabled={running}
            options={[
              ['look_voice', 'Look and voice'],
              ['look', 'Look only']
            ]}
            hint={opts.learn === 'look' ? 'Stills only: cheaper and quicker. Shots then use the voice you give them.' : 'Stills and the talking clips: their face, how they move and how they sound.'}
          />}
          <Seg
            label="Detail"
            value={opts.detail || 'normal'}
            onChange={(v) => set({ detail: v })}
            disabled={running}
            options={[
              ['normal', 'Normal'],
              ['fine', 'Fine detail']
            ]}
            hint={opts.detail === 'fine' ? 'About 0.5 MP: small things like scars, tattoos and jewellery hold better. About twice the time and cost.' : '0.25 MP, the tested default.'}
          />
          {!style && <Seg
            label="Focus"
            value={opts.mode || 'likeness'}
            onChange={(v) => set({ mode: v })}
            disabled={running}
            options={[
              ['likeness', 'The person'],
              ['whole', 'Their whole look']
            ]}
            hint={opts.mode === 'whole' ? 'Reaches more of the model: their style and movement too, with less of what H3 already knows kept.' : 'H3’s identity blocks only: the best likeness, soonest, and H3 keeps its own range.'}
          />}
          <Seg
            label="Checkpoints"
            value={Number(opts.checkpoints) || 20}
            onChange={(v) => set({ checkpoints: v })}
            disabled={running}
            options={[
              [10, 'About 10'],
              [20, 'About 20'],
              [40, 'About 40']
            ]}
          />
        </div>
        <button className="link-btn mono train-adv-toggle" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}>
          {advanced ? '− Advanced' : '+ Advanced: rank, epochs, seed, captions, schedule'}
        </button>
        {advanced && (
          <div className="train-rows train-adv">
            <Seg
              label="Rank"
              value={opts.rank ?? null}
              onChange={(v) => set({ rank: v })}
              disabled={running}
              options={[
                [null, `Preset (${PRESET_RANK[opts.preset || 'standard']})`],
                [8, '8'],
                [16, '16'],
                [32, '32']
              ]}
              hint="Higher holds more detail in a bigger file, and can be less flexible."
            />
            <div className="train-row">
              <span className="train-row-label mono small">Epochs</span>
              <div className="train-inline">
                <input className="mini" type="number" min={10} max={200} placeholder={String(est?.presets?.[opts.preset || 'standard']?.epochs ?? '')} value={epochs} disabled={running} onChange={(e) => setEpochs(e.target.value)} />
                <span className="dim small">Blank: the preset’s own, from the size of the set.</span>
              </div>
            </div>
            <div className="train-row">
              <span className="train-row-label mono small">Seed</span>
              <input className="mini" type="number" min={0} value={opts.seed ?? 42} disabled={running} onChange={(e) => set({ seed: Number(e.target.value) })} />
            </div>
            <Seg
              label="Caption dropout"
              value={opts.captionDropout ?? 0.05}
              onChange={(v) => set({ captionDropout: v })}
              disabled={running}
              options={[
                [0, 'Off'],
                [0.05, '0.05'],
                [0.1, '0.10 (strong)']
              ]}
              hint="How often a step trains without its caption, so the trigger carries more of the look."
            />
            <Seg
              label="Schedule"
              value={opts.cleanEnd ?? 60}
              onChange={(v) => set({ cleanEnd: v })}
              disabled={running}
              options={[
                [60, 'Likeness and style'],
                [8, 'Movement']
              ]}
              hint="The clean-end share: 60% of steps on nearly clean pictures (the tuned default), or 8%, weighted to movement and composition."
            />
            <Seg
              label="Base precision"
              value={opts.precision || 'auto'}
              onChange={(v) => set({ precision: v })}
              disabled={running}
              options={[
                ['auto', 'Auto'],
                ['int8', 'Accurate (int8)']
              ]}
              hint="Auto lets the trainer fit the card; on a 24 GB card it can drop to a 4-bit base, which is quicker but a little less accurate. int8 is the checkpoint’s own base, as the cloud GPUs train on."
            />
          </div>
        )}
      </section>

      <section className="block create-step">
        <StepHead n={3} title="Where it trains" sub="Free on your own graphics card, or rented by the second." />
        <div className="train-presets train-places">
          {['local', 'runpod', 'modal'].map((w) => {
            const list = meta.gpusBy?.[w] || []
            const from = list.length ? Math.min(...list.map((g) => g.perHour)) : 0
            return (
              <button key={w} className={`train-preset ${where === w ? 'on' : ''}`} disabled={running} onClick={() => set({ where: w })}>
                {readyBy[w] ? <span className="wel-rec mono cw-ready">Ready</span> : w === 'local' && pcCanTrain ? <span className="wel-rec mono cw-ready">Your PC can</span> : null}
                <h3>{PLACES[w].name}</h3>
                <span className="mono small train-preset-cost">{w === 'local' ? 'Free' : `from $${from.toFixed(2)} an hour`}</span>
                <p className="dim small">
                  {w === 'local'
                    ? 'On your graphics card. A few hours; don’t render meanwhile.'
                    : w === 'runpod'
                      ? 'Your RunPod account, by the second. Its storage costs about $7 to $11 a month while it’s kept.'
                      : 'Your Modal account, by the second. Theo trained here in 56 minutes for about $4.10.'}
                </p>
              </button>
            )
          })}
        </div>
        {!ready && where === 'modal' && (
          <p className="small train-ready-note">
            Training runs on your own Modal account.{' '}
            <button className="link-btn" onClick={() => go('cloud')}>
              Set up the Cloud tools and sign in first
            </button>{' '}
            (steps 1 and 2 on the Cloud page; you don't need the rest).
          </p>
        )}
        {!ready && where === 'runpod' && (
          <p className="small train-ready-note">
            Add your RunPod API key first.{' '}
            <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent('iv:cloud-wizard'))}>
              Connect RunPod
            </button>{' '}
            (only the account step; training sets up its own storage).
          </p>
        )}
        {where === 'local' && local && !ready && (
          <div className="small train-ready-note">
            {!local.fizgig ? (
              <p>
                Training here needs the trainer on this PC.{' '}
                <button className="link-btn" onClick={() => window.ivstudio.links.open('https://github.com/shootthesound/Fizgig')}>
                  Get the trainer
                </button>
                , then{' '}
                <button className="link-btn" onClick={() => act('Checking the trainer', async () => (await T.chooseFizgig()) && checkLocal())}>
                  pick its folder
                </button>
                .
              </p>
            ) : local.error ? (
              <p>{local.error}</p>
            ) : (
              <p>These H3 training files aren’t in this PC’s ComfyUI yet: {local.missing.join(', ')}.</p>
            )}
          </div>
        )}
        {where === 'local' && local?.fizgig && <p className="mono small dim">Trainer: {local.fizgig}</p>}
        {!free && (
          <div className="cloud-gpus">
            {gpus.map((g) => (
              <button key={g.id} className={`mode-card ${gpu === g.id ? 'on' : ''}`} disabled={running} onClick={() => setGpu(g.id)}>
                <span className="mode-name">{g.label}</span>
                <span className="mono">${g.perHour.toFixed(2)} an hour, by the second</span>
                <span className="dim small">{g.note}</span>
              </button>
            ))}
          </div>
        )}
        {!free && <div className="train-rows">
          <div className="train-row">
            <span className="train-row-label mono small">Spending cap</span>
            <div>
              <div className="train-inline">
                <div className="segmented wrap">
                  {BUDGETS.map((b) => (
                    <button key={String(b)} className={(opts.budget ?? null) === b && !customBudget ? 'on' : ''} disabled={running} onClick={() => (set({ budget: b }), setCustomBudget(''))}>
                      {b ? `$${b}` : 'No cap'}
                    </button>
                  ))}
                </div>
                <input
                  className="mini"
                  type="number"
                  min={0.5}
                  step={0.5}
                  placeholder="$"
                  aria-label="Your own cap in dollars"
                  value={customBudget}
                  disabled={running}
                  onChange={(e) => (setCustomBudget(e.target.value), set({ budget: Number(e.target.value) > 0 ? Number(e.target.value) : null }))}
                />
              </div>
              <p className="dim small train-row-hint">Training stops itself at the cap, even if IV Studio is closed, and keeps the checkpoints saved so far.</p>
            </div>
          </div>
        </div>}
        {est && !tooFew && (
          <p className="train-sum">
            {free ? (
              <>
                About <span className="pink">{est.minutes} minutes</span> on your graphics card, free (a first estimate; the run measures it): {est.epochs} epochs, {est.steps} steps, rank {est.rank}, about {est.checkpoints} checkpoints.
              </>
            ) : (
              <>
                About <span className="pink">{est.minutes} minutes</span> and <span className="pink">${est.dollars}</span> of {PLACES[where].name} time: {est.epochs} epochs, {est.steps} steps, rank {est.rank}, about {est.checkpoints} checkpoints.
                {est.capped && <span className="pink"> Your {budgetLabel} cap stops it before the end; the checkpoints saved by then stay.</span>} The GPU stops by itself when training ends.
              </>
            )}
          </p>
        )}
        {!running && (
          <div className="row-actions">
            <button className="btn btn-primary" disabled={!ready || tooFew || !est} onClick={() => start()}>
              {st ? 'Train again from the start' : 'Start training'}
            </button>
            <button className="btn" disabled={!ready || tooFew || !est} onClick={() => enqueue()} title="Line it up after the trainings before it">
              Add to the training queue
            </button>
          </div>
        )}
        <TrainingQueue notify={notify} />
      </section>

      {st && (
        <section className="block create-step">
          <StepHead n={4} title="Progress" />
          <p className="small">
            {STATE_TEXT[st] || st}
            {p?.epoch ? ` · epoch ${p.epoch} of ${p.epochs}` : p?.stage ? ` · ${p.stage}` : ''}
          </p>
          {p?.epoch && (
            <div className="char-progress">
              <span style={{ width: `${(100 * p.epoch) / p.epochs}%` }} />
            </div>
          )}
          {t.train.budgetHit && <p className="small pink">It reached your spending cap and stopped; the checkpoints saved by then are ready to test.</p>}
          {t.train.error && <p className="small pink">{t.train.error}</p>}
          {st === 'training' && <p className="small dim">It keeps training {t.train.where === 'local' ? 'on this PC' : `on ${PLACES[t.train.where || 'modal'].name}`} if you close IV Studio; come back here to see how far it got.</p>}
          {running && (
            <button className="link-btn mono" onClick={async () => (await ask({ title: 'Stop training?', message: t.train.where === 'local' ? 'The epochs saved so far stay in the training folder.' : `Billing stops at once. The epochs saved so far stay in your ${PLACES[t.train.where || 'modal'].name} storage.`, confirm: 'Stop training', danger: true })) && act('Stopping', () => T.stop(trainingId))}>
              Stop training
            </button>
          )}
          {st === 'done' && (
            <button className="btn btn-primary" onClick={next}>
              Next: pick the best checkpoint
            </button>
          )}
          {canMore && (
            <div className="train-more">
              <div>
                <h3>Train more</h3>
                <p className="dim small">Not quite there? Carry on from where it stopped (epoch {t.train.epochs}), with the same recipe. The new checkpoints join the list.</p>
              </div>
              <div className="train-inline">
                <div className="segmented">
                  {MORE.map((m) => (
                    <button key={m} className={more === m ? 'on' : ''} onClick={() => setMore(m)}>
                      +{m} epochs
                    </button>
                  ))}
                </div>
                {moreEst && <span className="mono small dim">~{moreEst.minutes} min · {moreFree ? 'on this PC, free' : `${PLACES[moreWhere].name} · ~$${moreEst.dollars}`}</span>}
                <button className="btn" disabled={!readyMore || !moreEst} onClick={() => start(more)}>
                  Train {more} more
                </button>
                <button className="link-btn mono" disabled={!readyMore || !moreEst} onClick={() => enqueue(more)}>
                  Queue it
                </button>
              </div>
            </div>
          )}
          {log.length > 0 && (
            <pre className="code cloud-log" ref={logEl}>
              {log.join('\n')}
            </pre>
          )}
        </section>
      )}
    </>
  )
}

function Pick({ t, job, act, trainingId, go, setCharacters }) {
  const T = window.ivstudio.training
  const epochs = t.checkpoints.map((c) => c.epoch)
  const last = epochs.at(-1)
  const suggested = [...new Set([Math.round(last * 0.5), Math.round(last * 0.75), last].map((e) => epochs.reduce((a, b) => (Math.abs(b - e) < Math.abs(a - e) ? b : a), epochs[0])))].filter(Boolean)
  const [chosen, setChosen] = useState(suggested)
  if (!t.train || t.train.state !== 'done') return <p className="small dim">Train first; the checkpoints show up here when it's done.</p>
  async function test() {
    await act('Downloading the checkpoints', () => T.fetch(trainingId, chosen))
    await act('Rendering the tests', () => T.test(trainingId, { epochs: chosen }))
  }
  async function score() {
    await act('Scoring the tests for likeness', () => T.score(trainingId))
  }
  async function adopt(epoch) {
    await act(t.kind === 'style' ? 'Saving the style' : 'Saving the character', () => T.adopt(trainingId, epoch))
    if (t.kind !== 'style') setCharacters(await window.ivstudio.characters.list())
  }
  return (
    <>
      <section className="block create-step">
        <StepHead n={1} title="Test checkpoints" />
        <p className="small dim">Training saved a checkpoint every few epochs. Trainer previews mislead, so judge them in H3 itself: the same shot and seed for each. Late epochs often look best.</p>
        <div className="char-epochs">
          {epochs.map((e) => (
            <button key={e} className={`mono ${chosen.includes(e) ? 'on' : ''}`} onClick={() => setChosen(chosen.includes(e) ? chosen.filter((x) => x !== e) : [...chosen, e].sort((a, b) => a - b))}>
              {e}
            </button>
          ))}
        </div>
        <button className="btn btn-primary" disabled={!chosen.length} onClick={test}>
          Test {chosen.length} checkpoint{chosen.length === 1 ? '' : 's'}
        </button>
      </section>
      {t.tests.length > 0 && (
        <section className="block create-step">
          <StepHead n={2} title="Choose one" sub={t.kind === 'style' ? 'Watch them: the same harbour scene and seed, each with one checkpoint of the style.' : 'Watch them. The likeness scores compare three frames of each with the picked face: a guide, not a verdict.'} />
          {t.kind !== 'style' && <div className="train-score-row">
            <button className="btn btn-small" disabled={!t.tests.some((x) => job(x.jobId)?.status === 'success')} onClick={score}>
              {t.scoredAt ? 'Score them again' : 'Score them for likeness'}
            </button>
            {t.bestEpoch != null && <span className="mono small">Closest to the face: epoch {t.bestEpoch}</span>}
          </div>}
          <div className="char-clips">
            {[...t.tests].sort((a, b) => a.epoch - b.epoch).map((x) => (
              <div key={x.epoch} className={`char-clip ${t.chosenEpoch === x.epoch ? 'chosen' : ''} ${t.bestEpoch === x.epoch ? 'best' : ''}`}>
                {t.bestEpoch === x.epoch && <span className="wel-rec mono train-best">Best likeness</span>}
                <Render j={job(x.jobId)} kind="video" />
                <div className="row-actions">
                  <span className="mono">
                    Epoch {x.epoch}
                    {x.score != null && <span className="dim"> · likeness {x.score.toFixed(2)}</span>}
                  </span>
                  <button className="btn btn-small" disabled={job(x.jobId)?.status !== 'success'} onClick={() => adopt(x.epoch)}>
                    {t.chosenEpoch === x.epoch ? 'Chosen ✓' : 'Use this one'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {t.styleLora && (
        <section className="block create-step">
          <p className="small">
            <span className="cloud-ok">●</span> {t.name} is in your MiniMax H3 LoRAs now (epoch {t.chosenEpoch} at 0.8). Add it to a shot from Create’s LoRAs; its trigger word {t.trigger} goes in the prompt for you.
          </p>
          <button className="btn btn-primary" onClick={() => go('create')}>
            Make a shot in this style
          </button>
        </section>
      )}
      {t.characterId && (
        <section className="block create-step">
          <p className="small">
            <span className="cloud-ok">●</span> {t.name} is a character now (epoch {t.chosenEpoch} at 0.8). Pick them in Create or Sequences, and write {'{char}'} in the prompt.
          </p>
          <button className="btn btn-primary" onClick={() => go('create')}>
            Make a shot with {t.name.split(' ')[0]}
          </button>
        </section>
      )}
    </>
  )
}

// Turnaround sheet (turnaround.js): five views of the character, turning around, from their face picture, with
// matlod's Turnaround LoRA and matlowai's H3 Contact Sheet nodes. Both are downloads the person makes.
function Turnaround({ c, face, notify, go }) {
  const [st, setSt] = useState(null)
  const [sheets, setSheets] = useState([])
  const [size, setSize] = useState(512)
  const [making, setMaking] = useState(false)
  const [getting, setGetting] = useState(null)
  const load = () => {
    window.ivstudio.turnaround.status().then(setSt, () => setSt({ ready: false, nodes: false, lora: null, error: true }))
    window.ivstudio.turnaround.list(c.id).then(setSheets, () => {})
  }
  useEffect(() => {
    load()
    return window.ivstudio.loras.onRecommended((u) => {
      if (u.id !== 'rec-turnaround') return
      setGetting(u)
      if (u.status === 'done') (setGetting(null), load())
    })
  }, [c.id])
  async function make() {
    setMaking(true)
    try {
      const sheet = await window.ivstudio.turnaround.make({ characterId: c.id, size })
      setSheets((list) => [sheet, ...list])
    } catch (err) {
      notify?.(err.message)
    } finally {
      setMaking(false)
    }
  }
  const latest = sheets[0]
  return (
    <section className="turnaround" aria-label="Turnaround sheet">
      <div className="turnaround-head">
        <span className="mono label">Turnaround sheet</span>
        <span className="small dim">Five views of {c.name.split(' ')[0]} turning around, from the face picture. Handy for designs, references and checking a look.</span>
      </div>
      {!face && <p className="small dim">Add a face picture first.</p>}
      {face && st && !st.ready && (
        <div className="turnaround-need small">
          <span>It needs two things on this PC:</span>
          {!st.lora &&
            (getting && getting.status !== 'error' ? (
              <span className="mono">Turnaround LoRA: {getting.total ? `${Math.round((100 * getting.received) / getting.total)}%` : 'starting…'}</span>
            ) : (
              <button className="btn btn-small" onClick={() => window.ivstudio.loras.recommendedDownload('rec-turnaround').catch((err) => notify?.(err.message))}>
                Get the Turnaround LoRA · {Math.round((st.size || 63e6) / 1e6)} MB
              </button>
            ))}
          {!st.nodes && (
            <button className="btn btn-small" onClick={() => go?.('setup')} title="Settings → Setup → Install missing node packs, then restart ComfyUI">
              Install the Contact Sheet nodes in Setup
            </button>
          )}
          {getting?.status === 'error' && <span className="pink">{getting.error}</span>}
        </div>
      )}
      {face && st?.ready && (
        <div className="turnaround-run">
          <div className="segmented" role="group" aria-label="Size of each view">
            {[512, 1024].map((x) => (
              <button key={x} className={size === x ? 'on' : ''} onClick={() => setSize(x)} title={x === 512 ? 'About a minute on a 4090' : 'About four times as long'}>
                {x} px
              </button>
            ))}
          </div>
          <button className="btn btn-small btn-primary" disabled={making} onClick={make}>
            {making ? 'Making the sheet…' : sheets.length ? 'Make another' : 'Make a turnaround sheet'}
          </button>
        </div>
      )}
      {latest && (
        <figure className="turnaround-sheet">
          <div className="turnaround-views">
            {latest.views.map((v) => (
              <img key={v} src={fileUrl(v)} alt="" />
            ))}
          </div>
          <figcaption className="small dim">
            {latest.size} px a view · seed {latest.seed} ·{' '}
            <button className="link-btn small" onClick={() => window.ivstudio.files.reveal(latest.strip || latest.views[0])}>
              Show files
            </button>{' '}
            ·{' '}
            <button className="link-btn small" onClick={() => window.ivstudio.turnaround.delete(latest.id).then(() => setSheets((l) => l.slice(1)))}>
              Delete
            </button>
            {sheets.length > 1 && ` · ${sheets.length - 1} older`}
            <br />
            Each sheet is different. If the camera tilts instead of turning around, make another.
          </figcaption>
        </figure>
      )}
    </section>
  )
}

// A training's cover over the first letter of the name, which shows while the picture loads and when it has gone
function Face({ file, name }) {
  const [gone, setGone] = useState(false)
  return (
    <>
      <span className="portrait-initial">{name.slice(0, 1)}</span>
      {!gone && <img src={file} alt="" onError={() => setGone(true)} />}
    </>
  )
}
