import { useEffect, useMemo, useRef, useState } from 'react'
import { renderPopupOn, startRender } from '../renders'
import Stage from './Stage'
import ModelPicker from './ModelPicker'
import { modelCover } from '../modelCovers'
import { InOut, usePages } from './PageKit'
import StartTiles from './StartTiles'
import { LoraPicker, LoraThumb, LoraTray, loraTitle, useYours } from './Loras'
import LoraFinder from './LoraFinder'
import { fileUrl } from './edit/model'
import { ask } from './Confirm'
import { AspectTiles, DropIcon, SeedPick, StepHead } from './CreateKit'
import PictureTools from './PictureTools'
import HfLogin from './HfLogin'
import TemplateBar from './Templates'
import LoaderPick, { loaderName } from './LoaderPick'
import { ImageWriter } from './PromptWriter'
import { RefCard } from './RefCard'
import { hasCard } from '../../../service/refcards'
import { QUICK_ROLES, maxRefsFor, picturePrice, saysSomething, takesRefs } from '../../../service/imagerefs'
import { pictureModel, showFor } from '../../../service/bible'
import { PICTURE_CAST_MAX, CAST_NODES, CAST_NOTES } from '../../../service/castloras'
import CastStage from './CastStage'
import { openCharacterProfile } from './Characters'
import { openProviders } from './Providers'
import MicButton from './MicButton'
import { deleteMany, SelectBar, SelectButton, selectProps, Tick, useMultiSelect } from './MultiSelect'

const I = () => window.ivstudio.images
// the families whose sampler uses a negative prompt: Write it for me writes one for them (service/imagewriter.js)
const WRITES_NEGATIVE = ['sdxl', 'moss']
// where a paid model runs, for a model listed on more than one provider
const PAID_ON = { fal: 'fal.ai', hfplan: 'Higgsfield', comfyapi: 'Comfy credits' }
const MODES = [
  ['generate', 'Generate', 'Make pictures from a prompt.'],
  ['edit', 'Edit / Reference', 'Change a picture, or make a new one from your pictures.'],
  ['tools', 'Tools', 'Inpaint, relight, remove the background, upscale, depth map.']
]
// a mode's name in a template's summary ('edit' and 'reference' both live on the Edit / Reference card)
const MODE_LABEL = { generate: 'Generate', edit: 'Edit', reference: 'Reference', tools: 'Tools' }
// Edit / Reference: the two ways to use the pictures (imagerefs.js)
const REF_WAYS = [
  ['edit', 'Edit picture 1', 'Change the first picture; the others bring things in. It keeps picture 1’s shape.'],
  ['reference', 'Make a new picture from these', 'Every picture is a reference: a person, an object, a place or a look. You pick the shape.']
]
const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']
// What you start with, each a picture tile (StartTiles.jsx). A fix's id is 'fix:' and its tool (picturetools.js), so
// painting over a part, relighting and the rest are on show here, not behind one "fix" button.
const PIC_START = [
  {
    label: 'Make a new picture',
    tiles: [
      { id: 'generate', name: 'From words', art: 'pic-words', line: 'Describe it, and a picture model makes it.' },
      { id: 'reference', name: 'From your pictures', art: 'pic-refs', line: 'Bring a person, an object, a place or a look into a brand new picture.' }
    ]
  },
  {
    label: 'Change a picture you have',
    tiles: [
      { id: 'edit', name: 'Say what to change', art: 'pic-edit', line: 'Describe the change to the whole picture. Nothing to paint.' },
      { id: 'fix:inpaint', name: 'Paint over a part', art: 'pic-paint', line: 'Brush over one part and say what it becomes, or take it out (inpainting). Everything you don’t paint stays as it is.' },
      { id: 'fix:relight', name: 'Change the light', art: 'pic-light', line: 'New light for the whole picture: golden hour, neon, studio and more.' },
      { id: 'fix:removebg', name: 'Cut out the background', art: 'pic-cut', line: 'The subject on its own, see-through behind it, saved as a PNG.' },
      { id: 'fix:upscale', name: 'Make it bigger', art: 'pic-big', line: 'Two or four times the size, with detail restored.' },
      { id: 'fix:depth', name: 'Depth map', art: 'pic-depth', line: 'How near everything is, as a picture, for compositing and 3D.' }
    ]
  }
]
const ONLINE_ENGINES = ['codex', 'fal', 'hfplan', 'comfyapi']
// what a model costs, on its card: free here, the ChatGPT plan, or the provider's own price for one picture
function familyCost(f) {
  if (f.engine === 'codex') return ['agent', 'Your ChatGPT plan']
  if (f.engine === 'fal') {
    return ['paid', f.price ? `${f.about ? 'about ' : ''}$${Number(f.price.toFixed(4))} a picture on fal.ai` : 'Price shown first, fal.ai']
  }
  if (f.engine === 'hfplan') return ['paid', f.credits ? `${f.credits} credits a picture, Higgsfield plan` : 'Price shown first, Higgsfield plan']
  if (f.engine === 'comfyapi') return ['paid', f.price ? `about $${Number(f.price.toFixed(3))} a picture, Comfy credits` : 'Price shown first, Comfy credits']
  return ['free', 'Free']
}
const SIZES = [0.5, 1, 1.5, 2]
const DONE = ['success', 'error', 'cancelled']
// where 1.2 and earlier kept the form: in the window, shared by the normal app and Incognito. It's now Create's memory
// (createmem.js, per data folder; Incognito's isn't written down). The old copy may hold an Incognito prompt, so it's
// thrown away, never carried over.
const OLD_FORM_KEY = 'iv.imageForm'
const fresh = () => ({ mode: 'generate', family: null, model: null, prompt: '', negative: '', loras: [], aspect: '1:1', megapixels: 1, count: 1, seed: '', steps: '', cfg: '', sampler: '', scheduler: '', textEncoder: '', vae: '', refs: [], cards: {}, character: '', with: [], boxes: null })
const FRESH = JSON.stringify(fresh())
async function rememberedForm() {
  try {
    localStorage.removeItem(OLD_FORM_KEY)
  } catch {}
  const m = await window.ivstudio.createMemory.get('image').catch(() => null)
  return m?.last?.form || null
}
const shortName = (model) => String(model).split(/[\\/]/).pop().replace(/\.(safetensors|gguf)$/i, '')
const sizeOf = (aspect, mp) => {
  const ar = { '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '21:9': 21 / 9 }[aspect] || 1
  const px = mp * 1024 * 1024
  return [Math.round(Math.sqrt(px * ar) / 32) * 32, Math.round(Math.sqrt(px / ar) / 32) * 32]
}

const GB = (b) => `${(b / 1024 ** 3).toFixed(1)} GB`
const ACTIVE = ['queued', 'downloading', 'verifying']

// ChatGPT Images when it isn't ready: it needs the person's Codex, signed in with ChatGPT, not model files.
function CodexSetup({ f, onReady }) {
  return (
    <div className="family-setup">
      <div className="family-setup-head">
        <h3>{f.label} needs ChatGPT</h3>
        <p className="small dim">
          {f.note} <span className="mono">{f.licence}</span>
        </p>
      </div>
      <ol className="family-setup-steps small">
        <li>
          Install ChatGPT: the{' '}
          <a href="https://chatgpt.com/codex" target="_blank" rel="noreferrer">
            ChatGPT’s coding app (Codex)
          </a>
          , or its command-line tool (<code>npm i -g @openai/codex</code>).
        </li>
        <li>Open it and sign in with your ChatGPT account. Pictures then come from your ChatGPT plan; IV Studio adds no charge.</li>
        <li>Press Check again.</li>
      </ol>
      {f.missing?.length > 0 && <p className="small pink">Still needed: {f.missing.join(', ')}.</p>}
      <button className="btn btn-small" onClick={onReady}>
        Check again
      </button>
    </div>
  )
}

// A model family that isn't set up yet (GitHub #22): what it is, the files it needs and which are already here, one
// button that downloads the rest into ComfyUI (the same downloader as Settings → Setup), a Hugging Face login when one
// is gated, and anything else it needs (a newer ComfyUI, a turbo LoRA).
function FamilySetup({ f, remote, notify, go, onReady }) {
  const [dl, setDl] = useState({})
  useEffect(() => {
    window.ivstudio.models.status().then(setDl, () => {})
    return window.ivstudio.models.onUpdate((u) => {
      setDl((all) => ({ ...all, [u.id]: u }))
      if (u.status === 'done') onReady()
      if (u.status === 'error') notify(u.error || 'The download stopped.')
    })
  }, [])
  const files = f.setup || []
  const want = files.filter((x) => !x.present)
  const going = want.filter((x) => ACTIVE.includes(dl[x.id]?.status))
  const todo = want.filter((x) => !ACTIVE.includes(dl[x.id]?.status))
  const bytes = todo.reduce((n, x) => n + x.size, 0)
  const gated = want.filter((x) => x.gated)
  const pages = [...new Map(gated.map((x) => [x.gated, { url: x.gated, label: x.label.replace(/ \(.*\)$/, '') }])).values()]
  const other = f.missing.filter((m) => !/^text encoder|^VAE /.test(m))
  const pct = (x) => {
    const st = dl[x.id]
    return st?.total ? Math.floor((st.received / st.total) * 100) : null
  }
  const busyFile = (x) => ACTIVE.includes(dl[x.id]?.status)
  return (
    <div className="family-setup">
      <div className="family-setup-head">
        <h3>{f.label} isn’t set up yet</h3>
        <p className="small dim">
          {f.note} <span className="mono">Licence: {f.licence}</span>
        </p>
      </div>
      {files.length > 0 ? (
        <ul className="family-setup-files">
          {files.map((x) => (
            <li key={x.id} className={x.present ? 'ok' : ''}>
              <span className="check-icon" aria-hidden="true">
                {x.present ? '●' : busyFile(x) ? '◌' : '○'}
              </span>
              <span className="family-setup-name">{x.label}</span>
              <span className="mono dim small">{x.present ? 'Here' : busyFile(x) ? (pct(x) == null ? 'Waiting…' : `${pct(x)}%`) : x.size ? GB(x.size) : ''}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small dim">IV Studio has no download for this one. Put its model files in ComfyUI’s models folders, then check again.</p>
      )}
      {other.length > 0 && <p className="small pink">Also needs {other.join(', ')}.</p>}
      {remote ? (
        <p className="small dim">In the cloud, IV Studio downloads a model into your cloud storage the first time you use it.</p>
      ) : (
        <>
          {gated.length > 0 && <HfLogin notify={notify} pages={pages} />}
          <div className="family-setup-actions">
            {todo.length > 0 && (
              <button className="btn btn-primary" onClick={() => window.ivstudio.models.download(todo.map((x) => x.id)).catch((err) => notify(err.message))}>
                Download {todo.length === want.length ? (todo.length === 1 ? 'it' : `all ${todo.length}`) : `the other ${todo.length}`} · {GB(bytes)}
              </button>
            )}
            {going.length > 0 && (
              <span className="mono small dim">
                Downloading {going.length} file{going.length === 1 ? '' : 's'}. You can keep working.
              </span>
            )}
            <button className="btn" onClick={onReady}>
              Check again
            </button>
            <button className="link-btn mono small" onClick={() => go?.('setup')}>
              Settings → Setup
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Who's in the picture: one of the characters, shown the way the picked model can (bible.js showFor): their own LoRA
// for this model (loaded with the tray's LoRAs, {char} in the prompt becomes them), else their face picture as a
// reference, else their look in words. images.js does the same when the set is made.
function CharacterPick({ form, set, fam, codex, characters, loraNames, go, ratio }) {
  const c = characters.find((x) => x.id === form.character) || null
  const same = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase()
  const exists = (n) => !loraNames || loraNames.some((l) => same(l, n))
  const pm = fam && pictureModel(fam.id)
  let line = null
  // more people with that one (castloras.js): Krea 2 and Moss, a new picture from words, each with their own LoRA
  const castable = !!(c && fam && CAST_NODES[fam.id] && form.mode === 'generate')
  const others = castable ? (form.with || []).map((id) => characters.find((x) => x.id === id)).filter((x) => x && x.id !== c.id) : []
  const everyone = c ? [c, ...others] : []
  const left = characters.filter((x) => !everyone.some((y) => y.id === x.id))
  const setOthers = (ids) => set({ with: ids, boxes: null })
  const loraOf = (x) => pm && showFor(fam.id, x, { exists, canRef: false })?.way === 'lora'
  if (others.length) {
    const without = everyone.filter((x) => !loraOf(x)).map((x) => x.name.split(/\s+/)[0])
    line = without.length ? `${without.join(' and ')} ${without.length > 1 ? 'have' : 'has'} no ${fam.label} LoRA here, so ${fam.label} reads their look in words.${without.length < everyone.length ? ' Everyone else keeps their own LoRA.' : ''}` : `Everyone keeps their own ${fam.label} LoRA. A picture takes about two to four times as long as with one person.`
  } else if (c && fam) {
    const first = c.name.split(/\s+/)[0]
    if (codex) line = `${fam.label} takes no LoRAs, so it reads ${first}'s name and look in words.`
    else {
      let s = showFor(fam.id, c, { exists, canRef: !!fam.reference })
      if (fam.id === 'h3' && s.way === 'refmod') s = { ...s, way: 'words', note: `${c.name}'s RefMod can't draw a still, so H3 reads their look in words.` }
      if (s.way === 'lora') {
        const trig = fam.id === 'h3' ? c.trigger : s.trigger
        line = `${fam.label} loads ${first}'s LoRA${s.loras.length > 1 ? 's' : ''} with your LoRAs${trig ? `, trigger “${trig}”` : ''}. Write {char} where ${first} goes.`
      } else if (s.way === 'pictures' && form.mode === 'generate' && !form.refs.length) line = `${s.note} The picture is made from it (Reference).`
      else line = s.way === 'pictures' ? `${c.name} has no ${fam.label} LoRA, so ${fam.label} reads their look in words with your pictures.` : s.note
    }
  }
  return (
    <div className="create-field image-character">
      <span className="create-label mono">Character</span>
      <select value={c ? c.id : ''} onChange={(e) => set({ character: e.target.value, with: (form.with || []).filter((id) => e.target.value && id !== e.target.value), boxes: null })} aria-label="Character in the picture">
        <option value="">No one</option>
        {characters.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
            {pm && x.models?.[pm.id]?.loras?.length ? ` · ${pm.label} LoRA` : ''}
          </option>
        ))}
      </select>
      {others.map((x) => (
        <div className="image-character-more" key={x.id}>
          <select value={x.id} onChange={(e) => setOthers(others.map((y) => (y.id === x.id ? e.target.value : y.id)))} aria-label="Another character in the picture">
            {[x, ...left].map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
                {y.models?.[pm.id]?.loras?.length ? ` · ${pm.label} LoRA` : ''}
              </option>
            ))}
          </select>
          <button className="btn btn-small" aria-label={`Take ${x.name} out`} onClick={() => setOthers(others.filter((y) => y.id !== x.id).map((y) => y.id))}>
            Remove
          </button>
        </div>
      ))}
      {castable && left.length > 0 && everyone.length < PICTURE_CAST_MAX && fam.cast?.ready && (
        <button className="btn btn-small image-character-add" onClick={() => setOthers([...others.map((x) => x.id), (left.find(loraOf) || left[0]).id])}>
          Add another person
        </button>
      )}
      {castable && fam.cast?.ready && CAST_NOTES[fam.id] && (left.length > 0 || others.length > 0) && (
        <p className="small image-character-note image-character-exp" role="note">
          {CAST_NOTES[fam.id]}
        </p>
      )}
      {castable && fam.cast && !fam.cast.ready && (
        <p className="small dim image-character-note">
          {fam.label} can keep several characters apart, each with their own LoRA, once ComfyUI has {fam.cast.need.join(' and ')}.{' '}
          {go && (
            <button className="link-btn mono small" onClick={() => go('setup')}>
              Settings → Setup
            </button>
          )}
        </p>
      )}
      {others.length > 0 && fam.cast?.ready && <CastStage people={everyone.map((x) => ({ id: x.id, name: x.name, trigger: showFor(fam.id, x, { exists, canRef: false })?.trigger, face: x.picture, lora: loraOf(x) }))} prompt={form.prompt} ratio={ratio} boxes={form.boxes} onChange={(boxes) => set({ boxes })} />}
      {line && (
        <p className="small dim image-character-note">
          {line}{' '}
          {c && pm && !c.models?.[pm.id]?.loras?.length && go && (
            <button className="link-btn mono small" onClick={() => (go('characters'), openCharacterProfile(c.id, 'models'))}>
              Add a {pm.label} LoRA for {c.name.split(/\s+/)[0]}
            </button>
          )}
        </p>
      )}
    </div>
  )
}

// Create -> Image: Generate and Edit with the person's own image models, their LoRAs, and a gallery.
export default function Images({ kindSwitch, notify, go, pictureToShot, incomingLora = null, clearIncomingLora = () => {}, incomingPicture = null, clearIncomingPicture = () => {}, incomingAgain = null, clearIncomingAgain = () => {} }) {
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState(fresh)
  const [memReady, setMemReady] = useState(false)
  const [sets, setSets] = useState([])
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [finding, setFinding] = useState(false) // Find LoRAs with AI (LoraFinder.jsx)
  const [viewing, setViewing] = useState(null) // { set, i }
  const [fixTool, setFixTool] = useState('inpaint') // which fix Tools shows (the start tiles)
  const [toFix, setToFix] = useState(null) // a picture handed to Tools from the viewer
  const [more, setMore] = useState(false)
  const [setupFam, setSetupFam] = useState(null) // a family that isn't set up, opened to see what it needs
  const [yours, , reloadYours] = useYours()
  // the characters, and the LoRA names ComfyUI lists (to tell whether a character's LoRA is there)
  const [characters, setCharacters] = useState([])
  const [loraNames, setLoraNames] = useState(null)
  useEffect(() => {
    window.ivstudio.characters.list().then(setCharacters, () => {})
    window.ivstudio.characters.loras?.().then((l) => setLoraNames(l || []), () => {})
  }, [])
  // another picture model starts on its own text encoder and VAE (one picked for the last model rarely fits it)
  const set = (patch) =>
    setForm((f) => ({ ...f, ...(patch.family && f.family && patch.family !== f.family && !('textEncoder' in patch) && !('vae' in patch) ? { textEncoder: '', vae: '' } : {}), ...patch }))
  // Templates and New (Templates.jsx; saved in the data folder). New keeps the model picked; the rest starts over.
  const imageSetup = (f) => JSON.stringify({ ...f, family: null, model: null })
  const pickTemplate = (f, { prompt, media }) => {
    const t = { ...f }
    if (!prompt) delete t.prompt
    if (!media) delete t.refs
    return t
  }
  async function applyTemplate(t) {
    const refs = t.form.refs ? (await Promise.all(t.form.refs.map((r) => window.ivstudio.media.probe(r).then(() => r, () => null)))).filter(Boolean) : undefined
    setForm((f) => ({ ...f, ...t.form, ...(refs ? { refs } : t.form.mode !== f.mode ? { refs: [] } : {}) }))
  }
  const templateSummary = (f) => [families.find((x) => x.id === f.family)?.label, MODE_LABEL[f.mode], f.aspect, f.loras?.length && `${f.loras.length} LoRA${f.loras.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ')
  // an iv:go with a mode (App.jsx) can open Image on Generate or Edit
  useEffect(() => {
    const go = (e) => e.detail?.create === 'image' && e.detail.mode && set({ mode: e.detail.mode })
    window.addEventListener('iv:learn', go)
    return () => window.removeEventListener('iv:learn', go)
  }, [])

  const loadStatus = () => I().status().then(setStatus, (err) => setStatus({ error: err.message, families: [] }))
  useEffect(() => {
    loadStatus()
    I().list().then(setSets, () => {})
  }, [])
  // the form as it was last left, from Create's memory (this mode's own); then every change is kept there
  useEffect(() => {
    let live = true
    rememberedForm()
      .then((saved) => live && saved && setForm((f) => (JSON.stringify(f) === FRESH ? { ...fresh(), ...saved, refs: [] } : f)))
      .finally(() => live && setMemReady(true))
    return () => (live = false)
  }, [])
  useEffect(() => {
    if (!memReady) return
    const t = setTimeout(() => window.ivstudio.createMemory.saveLast('image', { ...form, refs: [], cards: {} }).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [form, memReady])
  // while a set is being made, keep it up to date
  const running = sets.some((s) => !DONE.includes(s.status))
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => I().list().then(setSets, () => {}), 2000)
    return () => clearInterval(t)
  }, [running])

  const families = status?.families || []
  // a stale saved form from before Tools, or Tools picked: the model steps below stay on generate/edit/reference
  const fits = (f) => (form.mode === 'edit' ? f.edit : form.mode === 'reference' ? f.reference : true)
  const usable = families.filter((f) => f.ready && fits(f))
  const fam = families.find((f) => f.id === form.family && f.ready) || null
  // fal.ai's picture models (fal.js): paid per picture on the person's fal key, agreed before each set
  const fal = fam?.engine === 'fal'
  // Nano Banana 3 on the Higgsfield plan (credits, quoted by the CLI before it starts) or on Comfy credits (ComfyUI's
  // own node, priced by its badge): nanobanana3.js
  const hfplan = fam?.engine === 'hfplan'
  const comfyapi = fam?.engine === 'comfyapi'
  const paid = fal || hfplan || comfyapi
  // ChatGPT Images (through Codex) and the paid providers' models: no checkpoint, LoRAs, steps, CFG, size or seed
  const codex = fam?.engine === 'codex' || paid
  // Edit and Reference both pay the edit price and per reference (imagerefs.js, as fal.js checks it)
  const falUsd = fal ? picturePrice(fam, { mode: form.mode, count: Math.max(1, form.count), refs: form.refs.length }).usd : 0
  const hfCredits = hfplan ? Math.round(fam.credits * Math.max(1, form.count) * 100) / 100 : 0
  // rounded up to the cent, so the OK covers the node's own price
  const comfyUsd = comfyapi ? Math.ceil(fam.price * Math.max(1, form.count) * 100) / 100 : 0
  const falWords = fal ? `${fam.about ? 'about ' : ''}$${falUsd.toFixed(2)}` : hfplan ? `${hfCredits} credits` : comfyapi ? `about $${comfyUsd.toFixed(2)}` : ''
  // where it's paid from, in the summary lines
  const payWords = fal ? 'your fal.ai key' : hfplan ? 'your Higgsfield plan' : comfyapi ? 'your Comfy credits' : 'your ChatGPT plan'
  // a LoRA sent from the LoRAs page: switch to its model and put it in the tray
  useEffect(() => {
    if (!incomingLora || !status || !memReady) return
    const f = families.find((x) => x.id === incomingLora.family && x.ready)
    clearIncomingLora()
    if (!f) return notify(`${incomingLora.title || loraTitle(incomingLora.name)} is for a picture model that isn’t set up on this PC yet (Setup).`)
    const info = loraInfo(incomingLora.name)
    const words = info?.prefs?.autoTrigger !== false ? (incomingLora.words || []).filter((w) => w && !form.prompt.includes(w)) : []
    const keep = f.id === form.family ? form.loras.filter((l) => l.name !== incomingLora.name) : []
    set({ mode: form.mode === 'edit' && f.edit ? 'edit' : form.mode === 'reference' && f.reference ? 'reference' : 'generate', family: f.id, model: f.models.includes(form.model) ? form.model : f.models[0], loras: [...keep, { name: incomingLora.name, strength: info?.prefs?.strength ?? 1 }], prompt: words.length ? `${words.join(', ')}. ${form.prompt}` : form.prompt })
    notify(`${incomingLora.title || loraTitle(incomingLora.name)} is on, with ${f.label}.`, 'info')
  }, [incomingLora, status, memReady])
  // Again (the viewer) and the Library's Use these settings / Re-roll: the form as a set was made. keepSeed: the same
  // seed (Use these settings); otherwise a new one each run.
  const againFrom = (v, { keepSeed = false } = {}) => {
    if (v.mode === 'tool') {
      setToFix(v.refs?.[0] || null)
      if (v.tool) setFixTool(v.tool)
      set({ mode: 'tools' })
    } else if (v.mode === 'frame') set({ mode: 'edit', refs: v.files || [] })
    // Edit and Reference sets bring their pictures back with their cards (who or what each is, its role)
    else set({ mode: v.mode, family: v.family, model: v.model, prompt: v.prompt, negative: v.negative || '', loras: v.loras || [], aspect: v.aspect || '1:1', megapixels: v.megapixels || 1, count: v.count, seed: keepSeed && v.seed != null ? v.seed : '', ...(v.steps != null ? { steps: v.steps } : {}), ...(v.cfg != null ? { cfg: v.cfg } : {}), sampler: v.sampler || '', scheduler: v.scheduler || '', textEncoder: v.textEncoder || '', vae: v.vae || '', character: v.character || '', with: v.with || [], boxes: v.boxes || null, refs: v.refs || [], cards: Object.fromEntries((v.refs || []).map((r, i) => [r, v.cards?.[i] ? { ...v.cards[i], auto: false } : null]).filter(([, c]) => c)) })
  }
  useEffect(() => {
    if (!incomingAgain || !status || !memReady) return
    clearIncomingAgain()
    againFrom(incomingAgain.set, { keepSeed: !incomingAgain.reroll })
    notify(incomingAgain.reroll ? 'Everything as it was made, with a new seed. Make it when you’re ready.' : 'Everything as it was made, the same seed too. Make it when you’re ready.', 'info')
  }, [incomingAgain, status, memReady])
  // a picture handed over to change (a finished version's last frame): Edit, with it as the picture to edit
  useEffect(() => {
    if (!incomingPicture || !status || !memReady) return
    clearIncomingPicture()
    I().list().then(setSets, () => {})
    editThis(incomingPicture)
    if (families.some((x) => x.ready && x.edit)) notify('The last frame is ready to edit. Say what to change, then make it.', 'info')
  }, [incomingPicture, status, memReady])
  // keep a family and checkpoint that fit the mode
  useEffect(() => {
    if (!status || !memReady) return
    let f = fam && fits(fam) ? fam : usable[0]
    if (!f) return
    const model = f.models.includes(form.model) ? form.model : f.models[0]
    if (f.id !== form.family || model !== form.model) set({ family: f.id, model, loras: f.id === form.family ? form.loras : [] })
  }, [status, memReady, form.mode, form.family])

  const loraInfo = (name) => yours?.find((x) => x.name === name)
  function addLora({ name, words = [], title }) {
    if (form.loras.some((l) => l.name === name)) return notify(`${title || loraTitle(name)} is already on.`, 'info')
    const info = loraInfo(name)
    const add = info?.prefs?.autoTrigger !== false ? words.filter((w) => w && !form.prompt.includes(w)) : []
    set({ loras: [...form.loras, { name, strength: info?.prefs?.strength ?? 1 }], prompt: add.length ? `${add.join(', ')}. ${form.prompt}` : form.prompt })
    if (add.length) notify(`Added ${title || loraTitle(name)} and its trigger words (${add.join(', ')}).`, 'info')
    setPicking(false)
    reloadYours()
  }
  // Who's who on each picture to edit (RefCard, refguess.js), as on Create: looked at once when added, without
  // starting the local writer; "Fill this in from the picture" can start it.
  const [guessing, setGuessing] = useState({})
  const guessed = useRef(new Set())
  async function guessCard(r, boot = false) {
    guessed.current.add(r)
    setGuessing((g) => ({ ...g, [r]: true }))
    try {
      const card = await window.ivstudio.prompts.refcard({ kind: 'picture', file: r, boot, tool: 'images' })
      if (card) setForm((f) => (boot || !f.cards?.[r] || f.cards[r].auto ? { ...f, cards: { ...(f.cards || {}), [r]: { ...card, does: f.cards?.[r]?.does || '' } } } : f))
      else if (boot) notify('The writer couldn’t look at this one. Type who or what it is instead.', 'info')
    } catch (err) {
      if (boot) notify(err.message)
    } finally {
      setGuessing((g) => ({ ...g, [r]: false }))
    }
  }
  useEffect(() => {
    if (!takesRefs(form.mode)) return
    for (const r of form.refs) if (!form.cards?.[r] && !guessed.current.has(r)) guessCard(r)
  }, [form.mode, form.refs])
  async function addRefs(paths) {
    const max = maxRefsFor(fam, form.mode)
    const next = [...form.refs, ...paths].slice(0, max)
    if (form.refs.length + paths.length > max) notify(`${fam?.label || 'This model'} takes up to ${max} picture${max > 1 ? 's' : ''}.`, 'info')
    set({ refs: next })
  }
  function drop(e) {
    e.preventDefault()
    const files = [...(e.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)).filter((p) => /\.(png|jpe?g|webp|bmp)$/i.test(p || ''))
    if (files.length) addRefs(files)
  }

  // a set brought into view and lit for a moment: a new one being made, or one opened from the render hub's reveal
  const [lit, setLit] = useState(null)
  function showSet(id) {
    setLit(id)
    setTimeout(() => document.getElementById(`image-set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
    setTimeout(() => setLit((x) => (x === id ? null : x)), 2600)
  }
  useEffect(() => {
    const show = (e) => {
      const id = e.detail?.id
      if (!id) return
      I()
        .get(id)
        .then((s) => {
          setSets((all) => (all.some((x) => x.id === id) ? all.map((x) => (x.id === id ? s : x)) : [s, ...all]))
          showSet(id)
          if (s?.files?.length) setViewing({ set: s, i: 0 })
        })
        .catch(() => {})
    }
    window.addEventListener('iv:image-show', show)
    return () => window.removeEventListener('iv:image-show', show)
  }, [])

  async function make() {
    let spend = null
    if (fal) {
      const yes = await ask({
        kicker: 'Paid pictures',
        title: `Spend ${falWords} on fal.ai?`,
        message: `${form.count} ${fam.label} picture${form.count > 1 ? 's' : ''}, on your fal.ai key at fal’s published price${fam.about ? ' (fal bills this one by tokens, so it’s about this)' : ''}. A picture that fails isn’t made again by itself.`,
        details: [
          [fam.label, `$${(takesRefs(form.mode) && fam.editPrice ? fam.editPrice : fam.price).toFixed(3)} a picture${takesRefs(form.mode) && fam.editPerRef ? ` + $${fam.editPerRef.toFixed(3)} a reference` : ''}`],
          ['Total', falWords],
          ['Your balance', 'see fal.ai → Billing']
        ],
        confirm: `Make ${form.count > 1 ? 'them' : 'it'} · ${falWords}`
      })
      if (!yes) return
      spend = { approvedUsd: falUsd, provider: 'fal' }
    } else if (hfplan) {
      const yes = await ask({
        kicker: 'Paid pictures',
        title: `Spend ${hfCredits} credits on Higgsfield?`,
        message: `${form.count} ${fam.label} picture${form.count > 1 ? 's' : ''}, from your Higgsfield plan credits. Higgsfield quotes the price again before it starts, and nothing starts if it’s more than this. A picture that fails isn’t made again by itself.`,
        details: [
          [fam.label, `${fam.credits} credits a picture (1K)`],
          ['Total', `${hfCredits} credits`],
          ['Your balance', 'see higgsfield.ai']
        ],
        confirm: `Make ${form.count > 1 ? 'them' : 'it'} · ${hfCredits} credits`
      })
      if (!yes) return
      spend = { approvedCredits: hfCredits, provider: 'higgsfield-plan' }
    } else if (comfyapi) {
      const yes = await ask({
        kicker: 'Paid pictures',
        title: `Spend about $${comfyUsd.toFixed(2)} of Comfy credits?`,
        message: `${form.count} ${fam.label} picture${form.count > 1 ? 's' : ''}, through ComfyUI on your Comfy credits. Google bills the thinking by tokens, so it’s about this; ComfyUI checks the node’s own price first and starts nothing above $${comfyUsd.toFixed(2)}.`,
        details: [
          [fam.label, `about $${fam.price.toFixed(3)} a picture (1K)`],
          ['Up to', `$${comfyUsd.toFixed(2)}`],
          ['Your balance', 'see Settings → Providers → Comfy account']
        ],
        confirm: `Make ${form.count > 1 ? 'them' : 'it'} · about $${comfyUsd.toFixed(2)}`
      })
      if (!yes) return
      spend = { approvedUsd: comfyUsd, provider: 'comfy' }
    }
    setBusy(true)
    try {
      // each picture's card goes with it, in order (kept on the set for Use these settings and Re-roll)
      // the others in the picture go along only where the model keeps them apart (castloras.js)
      const castable = !!fam?.cast?.ready && form.mode === 'generate' && form.character
      const rec = await I().create({ ...form, with: castable ? form.with || [] : [], boxes: castable ? form.boxes || null : null, cards: form.refs.map((r) => form.cards?.[r] || null), ...(spend ? { spend } : {}), seed: form.seed === '' ? null : Number(form.seed), steps: form.steps === '' ? null : Number(form.steps), cfg: form.cfg === '' ? null : Number(form.cfg) })
      setSets((all) => [rec, ...all])
      // the render pop-up and the ready drop (RenderHub.jsx); and the new set, in view and lit, where it's being made
      startRender({ kind: 'image', set: rec, name: rec.name })
      if (!renderPopupOn()) notify('Making your pictures. They appear under Your pictures; you can keep working.', 'info')
      showSet(rec.id)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  function editThis(file) {
    const f = fam?.edit ? fam : families.find((x) => x.ready && x.edit)
    if (!f) return notify('None of your image models can edit pictures yet.')
    set({ mode: 'edit', family: f.id, model: f.models.includes(form.model) ? form.model : f.models[0], refs: [file], prompt: '' })
    setViewing(null)
    document.querySelector('.images-page')?.scrollIntoView({ behavior: 'smooth' })
  }
  // the viewer's Use as a reference: Reference, with this picture added to the ones already there
  function referThis(file) {
    const f = fam?.reference ? fam : families.find((x) => x.ready && x.reference)
    if (!f) return notify('None of your image models can make a picture from references yet.')
    const keep = form.mode === 'reference' && f.id === form.family ? form.refs.filter((r) => r !== file) : []
    const max = maxRefsFor(f, 'reference')
    if (keep.length >= max) notify(`${f.label} takes up to ${max} pictures, so the first one made room.`, 'info')
    set({ mode: 'reference', family: f.id, model: f.models.includes(form.model) ? form.model : f.models[0], refs: [...keep, file].slice(-max) })
    setViewing(null)
    document.querySelector('.images-page')?.scrollIntoView({ behavior: 'smooth' })
  }
  // Edit picture 1 or Make a new picture from these: the pictures stay, cut to what the model takes that way
  function refWay(mode) {
    if (mode === form.mode) return
    const f = fam && (mode === 'edit' ? fam.edit : fam.reference) ? fam : families.find((x) => x.ready && (mode === 'edit' ? x.edit : x.reference))
    const max = maxRefsFor(f, mode)
    if (f && form.refs.length > max) notify(`${f.label} takes ${max === 1 ? 'one picture' : `up to ${max} pictures`} that way, so the last ${form.refs.length - max === 1 ? 'one was' : `${form.refs.length - max} were`} taken off.`, 'info')
    set({ mode, refs: f ? form.refs.slice(0, max) : form.refs })
  }
  async function remove(s) {
    if (!(await ask({ title: 'Delete these pictures?', message: `“${s.name}” and its ${s.files?.length || 0} picture${s.files?.length === 1 ? '' : 's'} leave IV Studio. ComfyUI's own copies stay in its output folder.`, confirm: 'Delete' }))) return
    try {
      await I().delete(s.id)
      setSets((all) => all.filter((x) => x.id !== s.id))
      setViewing(null)
    } catch (err) {
      notify(err.message)
    }
  }
  // Select, then Delete on Your pictures (MultiSelect.jsx): sets still being made are left out
  const ms = useMultiSelect(useMemo(() => sets.map((s) => `image:${s.id}`), [sets]))
  const [deleting, setDeleting] = useState(false)
  const [setsShown, moreSets] = usePages(sets, 24, '', 'sets')
  async function deletePicked() {
    await deleteMany(ms.keys(), { notify, onStart: () => setDeleting(true), after: () => (ms.stop(), I().list().then(setSets, () => {})) })
    setDeleting(false)
  }

  const editMode = form.mode === 'edit'
  // Reference: every picture is a reference, and the new picture takes the shape picked (imagerefs.js); Krea 2's
  // reference nodes go to 2 MP, as images.js keeps it
  const refMode = form.mode === 'reference'
  const refMp = refMode && fam?.referenceMp ? fam.referenceMp : null
  const [w, h] = sizeOf(form.aspect, refMp ? Math.min(refMp, form.megapixels) : form.megapixels)
  const withRefs = editMode || refMode
  const maxRefs = maxRefsFor(fam, form.mode)
  const blocked = !fam || !form.model || (withRefs && !form.refs.length)
  const n = withRefs ? { model: 1, refs: 2, prompt: 3, shape: 4 } : { model: 1, prompt: 2, shape: 3 }
  const makeLabel = (busy ? 'Starting…' : editMode ? `Edit${form.count > 1 ? ` · ${form.count} versions` : ''}` : `Make ${form.count} picture${form.count > 1 ? 's' : ''}`) + (paid && !busy ? ` · ${falWords}` : '')
  const setCard = (r, card) => setForm((f) => ({ ...f, cards: { ...(f.cards || {}), [r]: card } }))
  const canMake = !(busy || blocked || !form.prompt.trim())
  const toolsMode = form.mode === 'tools'
  // the start tiles: a new picture, a picture to change, or one of the one-step fixes (Tools)
  const modeStep = (
    <div className="pk-create-start">
      <StartTiles
        title="What do you want to do?"
        groups={PIC_START}
        value={toolsMode ? `fix:${fixTool}` : form.mode}
        onChange={(id) => {
          if (!id.startsWith('fix:')) return id === 'generate' ? set({ mode: id }) : refWay(id)
          // a picture already added to Edit comes along to the fix
          if (!toolsMode && withRefs && form.refs[0]) setToFix(form.refs[0])
          setFixTool(id.slice(4))
          set({ mode: 'tools' })
        }}
      />
    </div>
  )
  // the picker's rows: each says what it does and what one picture costs, with its cover photo (modelCovers.js)
  const pickFamily = (id) => {
    const f = families.find((x) => x.id === id)
    set({ family: f.id, model: f.models[0], loras: [], ...((f.sizes || SIZES).includes(form.megapixels) ? {} : { megapixels: f.defaultMp || (f.sizes || SIZES)[0] }) })
  }
  const pickerModels = families.map((f) => {
    const off = (editMode && (f.ready ? !f.edit : !f.canEdit)) || (refMode && (f.ready ? !f.reference : !f.canReference))
    const [runs, cost] = familyCost(f)
    const several = families.filter((x) => x.label === f.label).length > 1 && PAID_ON[f.engine]
    const edits = f.ready ? f.edit : f.canEdit
    const refs = f.ready ? f.reference : f.canReference
    return {
      id: f.id,
      name: f.label,
      tag: several || (edits ? 'Edits too' : ''),
      line: edits ? 'Makes and edits pictures' : 'Makes pictures',
      good: f.note,
      group: ONLINE_ENGINES.includes(f.engine) ? 'online' : 'pc',
      runs,
      cost,
      sample: modelCover(f.id),
      facts: [
        ['Edits', edits ? `Yes${f.maxRefs > 1 ? `, with up to ${f.maxRefs} pictures` : ''}` : 'No'],
        ['References', refs ? (f.referenceMax > 1 ? `Up to ${f.referenceMax} pictures` : 'Yes') : 'No'],
        ['Licence', f.licence]
      ],
      why: off ? (editMode ? f.editNote || 'Can’t edit a picture' : f.referenceNote || 'Takes no references').replace(/\.$/, '') : null,
      unset: !f.ready,
      setup: () => familySetup(f)
    }
  })
  // what a model that isn't set up yet needs, in the picker's preview
  const familySetup = (f) =>
    f.engine === 'fal' ? (
      <div className="family-setup small">
        <p>{f.label} runs on your own fal.ai key, paid per picture at fal’s price. Add the key once in Settings → Providers.</p>
        <button className="btn btn-small btn-primary" onClick={() => openProviders(go, 'fal')}>
          Add fal.ai
        </button>
      </div>
    ) : f.engine === 'comfyapi' ? (
      <div className="family-setup small">
        <p>{f.label} on your Comfy credits needs a ComfyUI from 8 December 2026 or later, which has its node. Update ComfyUI in Settings → ComfyUI updates, then come back.</p>
        <button className="btn btn-small btn-primary" onClick={() => go('settings')}>
          Open Settings
        </button>
      </div>
    ) : f.engine === 'codex' ? (
      <CodexSetup f={f} onReady={loadStatus} />
    ) : (
      <FamilySetup key={f.id} f={f} remote={status?.remote} notify={notify} go={go} onReady={loadStatus} />
    )
  return (
    <div className="images-page create-v2">
      <Stage compact effect="sparks" art="create" title="Create" kicker="New picture" help="image" />
      <div className="pk-create-top">
      {kindSwitch}

      <TemplateBar
        kind="image"
        form={form}
        pick={pickTemplate}
        apply={applyTemplate}
        onNew={() => setForm((f) => ({ ...fresh(), family: f.family, model: f.model }))}
        fresh={imageSetup(form) === imageSetup(fresh())}
        summary={templateSummary}
        hasPrompt={!!form.prompt.trim()}
        hasMedia={form.refs.length > 0}
        mediaWord="the pictures to edit"
        notify={notify}
      />
      </div>
      {status?.error && <p className="notice">{status.error}</p>}

      {toolsMode ? (
        <PictureTools tool={fixTool} models={pickerModels.filter((m) => m.group === 'pc')} modeStep={modeStep} notify={notify} onQueued={(rec) => setSets((all) => [rec, ...all])} incoming={toFix} clearIncoming={() => setToFix(null)} />
      ) : (
      <>
      {modeStep}
      <div className="create-layout">
        <div className="create-steps">

          <section className="create-step">
            <StepHead n={n.model} title="The model" sub="What draws it, and any LoRAs for a look or a style." />
            <ModelPicker title="Pick a picture model" starting={editMode ? 'a picture to change' : refMode ? 'your references' : 'words'} models={pickerModels} value={form.family} onPick={pickFamily} loading={!status} />
            {fam && (
              <>
                {!codex && (
                  <div className="create-field">
                    <span className="create-label mono">Checkpoint</span>
                    <select value={form.model || ''} onChange={(e) => set({ model: e.target.value })}>
                      {fam.models.map((m) => (
                        <option key={m} value={m}>
                          {shortName(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <p className="small dim image-family-note">
                  {fam.note} <span className="mono">{codex ? fam.licence : `Licence: ${fam.licence}`}</span>
                </p>
              </>
            )}
            {!codex && (
            <div className="create-field">
              <span className="create-label mono">LoRAs</span>
              <LoraTray loras={form.loras} onChange={(loras) => set({ loras })} items={yours} reload={reloadYours} notify={notify} go={go} removeTitle="Take it off" addDisabled={!fam} onAdd={() => setPicking(true)} onFind={() => setFinding(true)} />
            </div>
            )}
            {characters.length > 0 && <CharacterPick form={form} set={set} fam={fam} codex={codex} characters={characters} loraNames={loraNames} go={go} ratio={w / h} />}
            {picking && <LoraPicker family={fam?.id || 'h3'} notify={notify} go={go} onClose={() => setPicking(false)} onPick={addLora} />}
            {finding && <LoraFinder lockFamily family={fam?.id || 'h3'} context={form.prompt.trim()} onAdd={(l) => (setFinding(false), addLora(l))} onClose={() => setFinding(false)} go={go} notify={notify} />}
          </section>

          {withRefs && (
            <section className="create-step">
              <StepHead
                n={n.refs}
                title={refMode ? 'Your references' : 'The picture to edit'}
                sub={refMode ? `${fam ? `${fam.label} takes up to ${maxRefs} picture${maxRefs === 1 ? '' : 's'}. ` : ''}Say what each one is: a person, an object, a place or a style.` : (fam?.maxRefs || 0) > 1 ? 'Add more pictures to bring things in from them, e.g. “put the jacket from picture 2 on her”.' : 'The picture to change.'}
              />
              <p className="small dim image-ref-way-hint">{REF_WAYS.find(([id]) => id === form.mode)?.[2]}</p>
              <div className="image-refs create-drop" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
                {form.refs.map((r, i) => (
                  <RefCard
                    key={r + i}
                    item={{ kind: 'picture', path: r, card: form.cards?.[r] }}
                    tag={form.refs.length > 1 ? `Picture ${i + 1}` : refMode ? 'The reference' : 'The picture'}
                    onCard={(card) => setCard(r, card)}
                    guessing={!!guessing[r]}
                    onGuess={() => guessCard(r, true)}
                    onRemove={() => set({ refs: form.refs.filter((_, j) => j !== i) })}
                    extra={
                      refMode && (
                        <span className="ref-quick-roles" role="radiogroup" aria-label={`What picture ${i + 1} is`}>
                          {QUICK_ROLES.map((q) => (
                            <button key={q.id} role="radio" aria-checked={form.cards?.[r]?.role === q.id} className={`chip ${form.cards?.[r]?.role === q.id ? 'on' : ''}`} onClick={() => setCard(r, { name: '', does: '', ...(form.cards?.[r] || {}), role: q.id, auto: false })}>
                              {q.label}
                            </button>
                          ))}
                        </span>
                      )
                    }
                  />
                ))}
                {form.refs.length < maxRefs && (
                  <button className="image-ref add" onClick={async () => addRefs(await window.ivstudio.files.pick('picture'))}>
                    <DropIcon />
                    <span>+ Picture</span>
                    <span className="small dim">or drop one here</span>
                  </button>
                )}
              </div>
            </section>
          )}

          <section className="create-step">
            <StepHead n={n.prompt} title={editMode ? 'What to change' : refMode ? 'What the new picture shows' : 'What it shows'} sub={editMode ? 'Say what to change, and what to keep.' : refMode ? 'Bring each picture in by name, e.g. “the woman from picture 1 in the room from picture 3”. Or let Write it for me use your cards.' : 'Subject, place, light and style.'} />
            {fam && (
              <ImageWriter
                family={fam.id}
                familyLabel={fam.label}
                model={form.model}
                mode={form.mode}
                aspect={form.aspect}
                refs={withRefs ? form.refs : []}
                cards={withRefs ? form.refs.map((r) => ((refMode ? saysSomething : hasCard)(form.cards?.[r]) ? form.cards[r] : null)) : []}
                triggers={form.loras.flatMap((l) => loraInfo(l.name)?.prefs?.triggers || loraInfo(l.name)?.civitai?.trainedWords || []).filter((w) => w && form.prompt.includes(w))}
                current={form.prompt}
                negative={form.negative}
                usesNegative={WRITES_NEGATIVE.includes(fam.id)}
                notify={notify}
                go={go}
                onWritten={(out) => {
                  set({ prompt: out.prompt, ...(typeof out.negative === 'string' ? { negative: out.negative } : {}) })
                  if (out.negative) setMore(true)
                }}
              />
            )}
            <textarea className="prompt image-prompt" value={form.prompt} placeholder={editMode ? 'Make it night, keep her face and pose.' : refMode ? 'The woman from picture 1 wearing the jacket from picture 2, in the room from picture 3, in the look of picture 4.' : 'An old farmer kneeling in a golden field at sunset, a 3D animated film still.'} onChange={(e) => set({ prompt: e.target.value })} aria-label={editMode ? 'What to change' : refMode ? 'What the new picture shows' : 'Prompt'} />
            <MicButton />
            {fam?.tips && (
              <details className="image-tips small">
                <summary className="mono">How to write for {fam.label}</summary>
                <p className="dim">{fam.tips}</p>
              </details>
            )}
            {!codex && (
            <div className={`more-settings ${more ? 'open' : ''}`}>
              <button type="button" className="more-settings-toggle mono" onClick={() => setMore(!more)} aria-expanded={more}>
                {more ? '−' : '+'} More: {fam?.noNegative ? 'steps, CFG, sampler, VAE' : 'negative prompt, steps, CFG, sampler, VAE'}
                <span className="dim">{[form.negative && 'negative', form.steps !== '' && `${form.steps} steps`, form.cfg !== '' && `CFG ${form.cfg}`, form.sampler, form.scheduler, form.textEncoder && `encoder ${loaderName(form.textEncoder)}`, form.vae && `VAE ${loaderName(form.vae)}`].filter(Boolean).join(' · ')}</span>
              </button>
              {more && (
                <div className="more-settings-body">
                  {!fam?.noNegative && (
                    <div className="create-field">
                      <span className="create-label mono">Negative</span>
                      <input value={form.negative} placeholder="What to keep out (used when CFG is above 1)" onChange={(e) => set({ negative: e.target.value })} />
                    </div>
                  )}
                  <div className="create-grid">
                    <div className="create-field">
                      <span className="create-label mono">Steps</span>
                      <input type="number" min={1} max={100} value={form.steps} placeholder={fam ? `${fam.steps} (its own)` : ''} onChange={(e) => set({ steps: e.target.value })} />
                    </div>
                    <div className="create-field">
                      <span className="create-label mono">CFG</span>
                      <input type="number" min={0} max={20} step={0.1} value={form.cfg} placeholder={fam ? `${fam.cfg} (its own)` : ''} onChange={(e) => set({ cfg: e.target.value })} />
                    </div>
                  </div>
                  <div className="create-grid">
                    <div className="create-field">
                      <span className="create-label mono">Sampler</span>
                      <select value={form.sampler} onChange={(e) => set({ sampler: e.target.value })} aria-label="Sampler">
                        <option value="">{fam ? `${fam.sampler} (its own)` : 'Its own'}</option>
                        {[...new Set([form.sampler, ...(status?.samplers || [])])].filter(Boolean).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="create-field">
                      <span className="create-label mono">Scheduler</span>
                      <select value={form.scheduler} onChange={(e) => set({ scheduler: e.target.value })} aria-label="Scheduler">
                        <option value="">{fam ? `${fam.scheduler || `${fam.label}’s schedule`} (its own)` : 'Its own'}</option>
                        {[...new Set([form.scheduler, ...(status?.schedulers || [])])].filter(Boolean).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="small dim">
                    {status && !status.samplers?.length ? 'Start ComfyUI to see every choice. ' : ''}Each model is tuned on its own; another sampler or scheduler can need more steps.
                    {(form.sampler || form.scheduler) && (
                      <>
                        {' '}
                        <button className="link-btn" onClick={() => set({ sampler: '', scheduler: '' })}>
                          Back to its own
                        </button>
                      </>
                    )}
                  </p>
                  {fam?.fits && (
                    <>
                      <div className="create-grid">
                        {/* SDXL's text encoders are inside its checkpoint, so it has a VAE choice only */}
                        {fam.te && (
                          <div className="create-field">
                            <span className="create-label mono">Text encoder</span>
                            <LoaderPick label="Text encoder" value={form.textEncoder} onChange={(textEncoder) => set({ textEncoder })} own={fam.te} fits={fam.fits.textEncoders} all={status?.textEncoders} madeFor={fam.label} />
                          </div>
                        )}
                        <div className="create-field">
                          <span className="create-label mono">VAE</span>
                          <LoaderPick label="VAE" value={form.vae} onChange={(vae) => set({ vae })} own={fam.vae} ownLabel={fam.vae ? null : 'The checkpoint’s own'} fits={fam.fits.vaes} all={status?.vaes} madeFor={fam.label} />
                        </div>
                      </div>
                      <p className="small dim">
                        {fam.te ? 'The text encoder reads the prompt; the VAE' : 'The VAE'} turns the result into a picture. Files made for {fam.label} come first; others may fail or come out wrong.
                        {(form.textEncoder || form.vae) && (
                          <>
                            {' '}
                            <button className="link-btn" onClick={() => set({ textEncoder: '', vae: '' })}>
                              Back to its own
                            </button>
                          </>
                        )}
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
            )}
          </section>

          <section className="create-step">
            <StepHead n={n.shape} title={codex ? 'Shape and how many' : 'Shape and size'} sub={editMode ? 'An edit keeps the picture’s own shape.' : refMode && !codex ? 'The new picture’s shape and size. Your references can be any shape.' : refMode && paid ? `The new picture’s shape and how many. ${fam.label} picks the size.` : paid ? `The shape and how many to make. ${fam.label} picks the size.` : codex ? 'The shape and how many to make. ChatGPT picks the size (about 1.6 MP).' : 'The shape, how big, and how many to make at once.'} />
            {!editMode && <AspectTiles aspects={ASPECTS} value={form.aspect} onChange={(aspect) => set({ aspect })} />}
            <div className="create-grid">
              {!codex && (
                <div className="create-field">
                  <span className="create-label mono">Size</span>
                  <div className="segmented">
                    {(fam?.sizes || SIZES).filter((m) => !refMp || m <= refMp).map((m) => (
                      <button key={m} className={form.megapixels === m || (refMp && m === refMp && form.megapixels > refMp) ? 'on' : ''} onClick={() => set({ megapixels: m })}>
                        {m} MP
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="create-field">
                <span className="create-label mono">How many</span>
                <div className="segmented">
                  {[1, 2, 3, 4].map((k) => (
                    <button key={k} className={form.count === k ? 'on' : ''} onClick={() => set({ count: k })}>
                      {k}
                    </button>
                  ))}
                </div>
              </div>
              {!codex && <SeedPick seed={form.seed} lastSeed={sets.find((x) => x.engine !== 'codex' && Number.isFinite(Number(x.seed)) && x.seed !== null && x.seed !== '')?.seed ?? null} onChange={(seed) => set({ seed: seed === '' ? '' : String(seed) })} />}
            </div>
          </section>
        </div>

        {/* Your picture: its shape, what will be made, and the button. Pinned while the steps scroll. */}
        <aside className="shot-card" aria-label="Your picture">
          <div className="shot-card-head mono">
            <span>Your picture</span>
            <span className="dim">{editMode ? 'Edit' : refMode ? 'Reference' : 'Generate'}</span>
          </div>
          <InOut input={editMode ? 'Your picture, your words' : refMode ? 'Your pictures, your words' : 'Your words'} output={`${form.count} picture${form.count > 1 ? 's' : ''}${editMode ? '' : `, ${form.aspect}`}`} />
          {fam && (
            <p className="small pk-shot-runs">
              <i className={`wf-dot wf-dot-${familyCost(fam)[0]}`} aria-hidden="true" /> {fam.label} · {ONLINE_ENGINES.includes(fam.engine) ? (fam.engine === 'codex' ? 'your ChatGPT plan' : `${payWords}, price first`) : 'this PC, free'}
            </p>
          )}
          <PictureFrame aspect={editMode ? null : form.aspect} picture={editMode ? form.refs[0] : null} count={form.count} refs={refMode ? form.refs : []} />
          <dl className="shot-facts">
            <div>
              <dt>Model</dt>
              <dd>{fam ? (codex ? `${fam.label} · ${payWords}` : `${fam.label} · ${shortName(form.model)}`) : status ? 'None ready' : 'Checking…'}</dd>
            </div>
            {form.loras.length > 0 && (
              <div>
                <dt>LoRAs</dt>
                <dd>{form.loras.map((l) => loraInfo(l.name)?.civitai?.name || loraTitle(l.name)).join(', ')}</dd>
              </div>
            )}
            {withRefs && (
              <div>
                <dt>{refMode ? 'References' : 'Pictures'}</dt>
                <dd>{form.refs.length ? `${form.refs.length}` : <span className="pink">none yet</span>}</dd>
              </div>
            )}
            <div>
              <dt>Size</dt>
              <dd>{paid ? (editMode ? 'its own shape' : form.aspect) : codex ? (editMode ? 'ChatGPT picks it' : `${form.aspect}, about 1.6 MP`) : editMode ? `about ${form.megapixels} MP, its own shape` : `${w} × ${h}`}</dd>
            </div>
            <div>
              <dt>Makes</dt>
              <dd>
                {paid ? `${form.count} · ${falWords}` : codex ? `${form.count} · about half a minute each` : `${form.count} · seed ${form.seed === '' ? 'random' : form.seed}`}
              </dd>
            </div>
          </dl>
          <button className="btn btn-primary shot-card-go" disabled={!canMake} onClick={make}>
            {makeLabel}
          </button>
        </aside>
      </div>
      </>
      )}

      {sets.length > 0 && (
        <section className={`audio-section image-gallery ${ms.on ? 'ms-picking' : ''}`}>
          <div className="audio-section-head">
            <h2>
              Your pictures <span className="count">{sets.length}</span>
            </h2>
            <SelectButton ms={ms} />
          </div>
          <div className="image-sets">
            {setsShown.map((s) => (
              <div key={s.id} id={`image-set-${s.id}`} className={`image-set ${lit === s.id ? 'lit' : ''} ${ms.has(`image:${s.id}`) ? 'ms-on' : ''}`}>
                <div className="image-set-head">
                  {ms.on && (
                    <button className="ms-row-tick" {...selectProps(ms, `image:${s.id}`, s.name)}>
                      <Tick ms={ms} on={ms.has(`image:${s.id}`)} />
                    </button>
                  )}
                  <span className="image-set-name" title={s.prompt}>
                    {s.name}
                  </span>
                  <span className="mono small dim">
                    {s.mode === 'frame' ? 'Last frame of a video' : s.mode === 'tool' ? `${s.familyLabel} · tool` : `${s.familyLabel} · ${s.mode === 'edit' ? 'edit' : s.mode === 'reference' ? 'from references' : 'generate'}${s.engine === 'codex' ? '' : s.engine === 'fal' || s.engine === 'comfyapi' ? (s.cost?.usd != null ? ` · ${s.cost.about ? 'about ' : ''}$${s.cost.usd.toFixed(2)}` : '') : s.engine === 'hfplan' ? (s.cost?.credits != null ? ` · ${s.cost.credits} credits` : '') : ''}`}
                  </span>
                  {!ms.on && (
                    <button className="link-btn small" onClick={() => remove(s)}>
                      Delete
                    </button>
                  )}
                </div>
                {s.status === 'success' || (s.status === 'running' && s.files?.length > 0) ? (
                  <>
                    <div className="image-thumbs">
                      {s.files.map((f, i) => (
                        <button key={f} className="image-thumb" onClick={(e) => (ms.on ? ms.click(`image:${s.id}`, e) : setViewing({ set: s, i }))} tabIndex={ms.on ? -1 : undefined}>
                          <img src={fileUrl(f)} alt={`${s.name}, picture ${i + 1}`} loading="lazy" />
                        </button>
                      ))}
                    </div>
                    {s.status === 'running' && <div className="char-pending mono small dim">ChatGPT is making the rest · {s.files.length} of {s.count} done…</div>}
                    {s.note && <div className="mono small dim">{s.note}</div>}
                  </>
                ) : (
                  <div className="char-pending mono small dim">
                    {s.status === 'error' ? s.error : s.status === 'running' && s.engine === 'hfplan' ? `Higgsfield is making ${s.count > 1 ? `them · ${s.progress?.value || 0} of ${s.count} done` : 'it'}…` : s.status === 'running' && s.engine === 'fal' ? `fal.ai is making ${s.count > 1 ? `them · ${s.progress?.value || 0} of ${s.count} done` : 'it'}…` : s.status === 'running' && s.engine === 'codex' ? `ChatGPT is making ${s.count > 1 ? `them · ${s.progress?.value || 0} of ${s.count} done` : 'it'}… (about half a minute each)` : s.status === 'running' ? `Making it${s.progress?.max ? ` · ${Math.round((100 * s.progress.value) / s.progress.max)}%` : '…'}` : s.status === 'cancelled' ? 'Stopped' : `Queued${s.queuePosition ? ` · ${s.queuePosition}` : ''}`}
                  </div>
                )}
              </div>
            ))}
          </div>
          {moreSets}
          <SelectBar ms={ms} matching={sets.length} onDelete={deletePicked} busy={deleting} />
        </section>
      )}

      {/* Narrow windows: what will be made, and the button, as a bar at the bottom of the window. */}
      {!toolsMode && (
      <section className="go-dock create-dock">
        <div className="go-info">
          <span className="mono">{fam ? `${form.count} picture${form.count > 1 ? 's' : ''} · ${codex ? (editMode ? "the picture's shape" : form.aspect) : editMode ? `about ${form.megapixels} MP, the picture's shape` : `${w} × ${h}`} · ${fam.label}` : status ? 'No image model is ready' : 'Checking your image models…'}</span>
          {fam && <span className="mono dim">{paid ? `on ${payWords} · ${falWords}` : codex ? 'on your ChatGPT plan' : shortName(form.model)}{form.loras.length ? ` · ${form.loras.length} LoRA${form.loras.length > 1 ? 's' : ''}` : ''}</span>}
        </div>
        <button className="btn btn-primary" disabled={!canMake} onClick={make}>
          {makeLabel}
        </button>
      </section>
      )}

      {viewing && (
        <ImageViewer
          set={viewing.set}
          index={viewing.i}
          onIndex={(i) => setViewing({ ...viewing, i })}
          onClose={() => setViewing(null)}
          onEdit={editThis}
          onRefer={referThis}
          onFix={(f) => (setToFix(f), setFixTool('inpaint'), set({ mode: 'tools' }), setViewing(null), document.querySelector('.images-page')?.scrollIntoView({ behavior: 'smooth' }))}
          onShot={(f) => (setViewing(null), pictureToShot?.(f))}
          onEditTimeline={async (f) => {
            try {
              const e = await I().toEdit(f, viewing.set.name)
              notify(`Added to the edit “${e.name}”.`, 'info')
            } catch (err) {
              notify(err.message)
            }
          }}
          onAgain={() => {
            againFrom(viewing.set)
            setViewing(null)
          }}
        />
      )}
    </div>
  )
}

// The picture-to-be in its shape (or the picture being edited), with a stack for more than one. Reference: the shape
// picked, with the references it's made from in a row underneath.
function PictureFrame({ aspect, picture, count, refs = [] }) {
  // an edit keeps the picture's own shape: read it from the picture
  const [own, setOwn] = useState(null)
  useEffect(() => setOwn(null), [picture])
  const [w, h] = own || (aspect || '1:1').split(':').map(Number)
  return (
    <>
      <div className="shot-frame-wrap">
        <div className={`shot-frame ${count > 1 ? 'stacked' : ''}`} style={{ aspectRatio: `${w} / ${h}`, '--ar': w / h }}>
          {picture ? <img src={fileUrl(picture)} alt="" onLoad={(e) => setOwn([e.target.naturalWidth, e.target.naturalHeight])} /> : <span className="shot-frame-empty mono">{aspect}</span>}
          {count > 1 && <span className="shot-frame-len mono">× {count}</span>}
        </div>
      </div>
      {refs.length > 0 && (
        <div className="shot-frame-refs" aria-label={`Made from ${refs.length} reference${refs.length > 1 ? 's' : ''}`}>
          {refs.map((r, i) => (
            <img key={r + i} src={fileUrl(r)} alt="" title={`Picture ${i + 1}`} />
          ))}
        </div>
      )}
    </>
  )
}

// A picture large, with what to do next. ← → move through the set, Esc closes.
function ImageViewer({ set, index, onIndex, onClose, onEdit, onRefer, onFix, onShot, onEditTimeline, onAgain }) {
  const file = set.files[index]
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onIndex((index + 1) % set.files.length)
      if (e.key === 'ArrowLeft') onIndex((index + set.files.length - 1) % set.files.length)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [index, set])
  return (
    <div className="lora-picker-backdrop" onClick={onClose}>
      <div className="image-viewer" onClick={(e) => e.stopPropagation()}>
        <img src={fileUrl(file)} alt={set.name} />
        <div className="image-viewer-side">
          <p className="image-set-name">{set.name}</p>
          <p className="small dim">{set.prompt}</p>
          {/* the model's file name has no spaces: it breaks anywhere, the rest only between parts (GitHub #51) */}
          <p className="mono small dim image-viewer-meta">
            <span>{set.familyLabel}</span>
            {!(set.mode === 'tool' || set.mode === 'frame' || set.engine === 'codex' || set.engine === 'fal' || set.engine === 'hfplan' || set.engine === 'comfyapi') && (
              <>
                {' · '}
                <span className="image-viewer-model">{shortName(set.model)}</span>
                {' · '}
                <span className="image-viewer-keep">seed {set.seed}</span>
              </>
            )}
            {set.files.length > 1 && (
              <>
                {' · '}
                <span className="image-viewer-keep">
                  {index + 1} of {set.files.length}
                </span>
              </>
            )}
          </p>
          <div className="image-viewer-actions">
            <button className="btn btn-primary" onClick={() => onShot(file)}>
              Use in a shot
            </button>
            <button className="btn btn-small" onClick={() => onEdit(file)}>
              Edit this
            </button>
            <button className="btn btn-small" onClick={() => onRefer(file)} title="Make a new picture with this one as a reference">
              Use as a reference
            </button>
            <button className="btn btn-small" onClick={() => onFix(file)} title="Paint over a part, change the light, cut out the background, make it bigger or make a depth map">
              Fix this…
            </button>
            <button className="btn btn-small" onClick={() => onEditTimeline(file)}>
              Add to edit
            </button>
            <button className="btn btn-small" onClick={onAgain}>
              Make more like this
            </button>
            <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal({ path: file })}>
              Show file
            </button>
            <button className="link-btn mono" onClick={onClose}>
              Close ×
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
