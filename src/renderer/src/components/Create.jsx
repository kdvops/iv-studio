import { useEffect, useMemo, useRef, useState } from 'react'
import { useSelection } from '../selection'
import Stage from './Stage'
import QuickBar, { showBelow } from './AudioQuick'
import { sendIdea, useKeptText } from './PromptWriter'
import { MediaEditor, MediaTile } from './MediaEditor'
import PromptWriter from './PromptWriter'
import { LoraPicker, LoraThumb, loraTitle, useYours } from './Loras'
import Findings from './Findings'
import { MentionBox, MentionNotes, PlaceDialog } from './Mentions'
import { blocking, lintPrompt } from '../../../service/lint'
import { fileUrl } from './edit/model'
import { AspectGlyph, DropIcon, SeedPick, showStep, StepHead, StepJump, useFolds } from './CreateKit'
import { pretty as refmodTitle, RefModIcon, RefModPicker } from './CharacterSources'
import { lintSeedance } from '../../../service/seedlint'
import { runLabel } from '../../../service/queuemath'
import { confirmSpend, credits, dollars, useAccount } from './ComfyAccount'
import { openProviders, useHiggsfieldPlan } from './Providers'
import { characterLine, hasRoute, modelOf, MORE_MODELS, orList, PROVIDERS, pickRoute, providersFor, readyRoutes, routeLine, stillChecking } from '../providers'
import { SpeedRow } from './Speed'
import { finishFor, previewFor, savedPreviewMp, savedSpeed, speedOf } from '../../../service/speed'
import Starters from './Starters'
import { CinemaChips, CinemaPicker, PromptTools, useSlate } from './CraftKit'
import { withSetups, withoutSetups } from '../../../service/setuptext'
import { starterById, starterForm } from '../starters'
import TemplateBar from './Templates'
import LoaderPick, { loaderName } from './LoaderPick'
import { showFor } from '../../../service/bible'
import { applyQuickFinal, QUICK_FINALS, quickFinalOf, renderPopupOn, sameQuickFinal, startRender } from '../renders'
import { nearestAspect, photoRatio } from '../../../service/plan'

// the preview pass's tested sampler and scheduler (plan.js DEFAULTS)
const SAMPLER_DEFAULT = 'er_sde'
const SCHEDULER_DEFAULT = 'beta'
// the speed preset the form's preview size, steps and takes match (service/speed.js), or null (Custom)
const finishLabel = (f) => `${f.megapixels} MP${f.upscale2x ? ' + 2x' : ''}`
const speedOfForm = (f) => speedOf({ megapixels: f.megapixels, steps: f.steps, previews: f.previews })

// [id, label, hint, the hint in plain words (Simple words)]
const MODES = [
  ['text', 'Text', 'Just the prompt.', 'Describe it in words; nothing else needed.'],
  ['reference', 'References', 'Pictures, videos or audio guide the shot. Name them <Picture 1>, <Video 1>, <Audio 1>.', 'Your own pictures, clips or sounds steer the shot. Call them <Picture 1>, <Video 1>, <Audio 1> in your words.'],
  ['frames', 'First / last frame', 'The clip opens on picture 1 and, optionally, ends on picture 2.', 'The video starts on your picture, and can end on a second one.'],
  ['continue', 'Continue a video', 'Carries a clip on from its last frames. Hunt takes, then finish the whole video at full size.', 'Picks up where a video ends and keeps it going.']
]
const ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
const PREVIEW_MP = [0.3, 0.4, 0.6, 0.8]
// Second pass off: H3 renders the take once at this size and it is the final (no MiniMax latent upscale after it)
const RENDER_MP = [0.4, 0.6, 0.8, 1, 1.5, 2]
// How → No upscale: the megapixel slider, its marks (16:9 sizes) and what a size is called
const RENDER_MIN = 0.4
const RENDER_MAX = 2
const RENDER_MARKS = [
  [0.4, '480p'],
  [0.9, '720p'],
  [2, '1080p']
]
function sizeName(width, height) {
  const s = Math.min(width, height)
  if (s >= 1300) return 'bigger than 1080p'
  if (s >= 1060) return 'about 1080p (Full HD)'
  if (s >= 900) return 'between 720p and 1080p'
  if (s >= 700) return 'about 720p (HD)'
  if (s >= 520) return 'between 480p and 720p'
  if (s >= 460) return 'about 480p'
  return 'smaller than 480p'
}
// One final (no hunt): the one take finished at this size, with this enhancer after it (plan.js ENHANCERS)
const FINAL_MP = [1, 1.5, 2]
const FINAL_ENHANCERS = [
  ['none', 'None', 'The full-size render as it is: no clean-up or upscale after it.'],
  ['dlss', 'DLSS 5', 'DLSS 5 cleans it up after the full-size render. Quick (about 15 s).'],
  ['seedvr2', 'SeedVR2', 'SeedVR2 restores detail to 1080p after the full-size render. Slower (a few minutes).']
]
// Preview quality: the turbo add-on IV Studio uses (DMAD) was trained for 4 steps; Standard gives it 8. A finish
// re-uses the picked preview's latent, so the 2 MP pass is the same either way.
const QUALITY = [
  [4, 'Draft', '4 steps: about 40% quicker previews, a touch softer. Good for hunting.'],
  [8, 'Standard', '8 steps: the default.']
]

const TEMPLATE = `integrated_multimodal_description: [Shot 1] Live-action, filmed on a smartphone. There is no writing anywhere in the picture: no signs, no labels, no captions. A medium close-up of {char}, a woman wearing ___, ___. The camera is handheld, a gentle sway. {char} (S1) ___, then says: <d>[English] ___</d>

overall_soundscape: ___. Her voice is close and natural.

non_diegetic_music: N/A`

const REF_TEMPLATE = `subject_definitions: <Subject 1> is {char}, a woman. <Subject 2> is the ___ from <Picture 1>.

retention_analysis: <Picture 1>: reference - the location keeps ___; the camera position follows the description.

detailed_description: [Shot 1] Live-action, filmed on a smartphone. There is no writing anywhere in the picture: no signs, no labels, no captions. In the ___ from <Picture 1>. {char} is wearing ___. {char} (S1) ___ and says: <d>[English] ___</d>

overall_soundscape: ___. Her voice is close and natural.

non_diegetic_music: N/A`

// Seedance 2.5 (Comfy credits): references are @image1, @video1, @audio1 in attach order; plain sentences.
const SEEDANCE_TEMPLATE = `{char}, a woman in her late twenties wearing ___, ___ in ___. Cinematic and realistic, ___ light.

One continuous medium shot, ___ camera.
0-2 seconds: ___. End state: ___.
2-5 seconds: ___. Dialogue language: American English. {char} says quietly: "___" End state: ___.

Audio: ___.

Pure video, no subtitles, no on-screen text, no background music.`
const TIERS = [
  ['draft', 'Draft · 480p', 'Quick and cheap to hunt with. Finish the one you pick at 1080p with Seedance, or free on this PC.'],
  ['flash480', 'Flash · 480p', 'Seedance 2.5 Flash: cheaper and quicker than Draft. Its takes are finished already (they can’t go up to 1080p with Seedance).'],
  ['flash720', 'Flash · 720p', 'Seedance 2.5 Flash at 720p: cheaper than 720p, final straight away.'],
  ['720p', '720p', 'Final quality straight away.'],
  ['1080p', '1080p', 'Final quality, full HD.']
]
// Seedance's own words for the mode cards
const SD_HINTS = {
  text: 'Just the prompt. A character comes along as their face picture.',
  reference: 'Up to 30 pictures, 10 clips and 10 sounds. Name them @image1, @video1, @audio1.',
  frames: 'Opens on picture 1 and, optionally, lands on picture 2.',
  continue: 'Carries a clip on for the length you set. One take.'
}
// The models and the providers each runs on are in providers.js: MiniMax H3 first and the default, the rest in the
// More models picker.
// MAGI-2 on the person's Higgsfield API key (service/magi.js): words, references or a first (and last) frame; 1080p,
// 4 to 30 seconds; references named @image1, @video1, @audio1 like Seedance's; no Continue
const MG_HINTS = {
  text: 'Just the prompt. A character comes along as their pictures.',
  reference: 'Up to 10 pictures, 5 clips and 5 sounds (2 to 30 s each). Name them @image1, @video1, @audio1.',
  frames: 'Opens on picture 1 and, optionally, lands on picture 2.'
}
// LTX 2.5 (service/ltx.js): words, or a first (and last) frame; no characters, LoRAs or voice lines
const LX_HINTS = {
  text: 'Just the prompt, in one plain paragraph.',
  frames: 'Opens on picture 1 and, optionally, lands on picture 2. Keeps a person the same through their picture.'
}
const LTX_TEMPLATE = 'A 3D animated short in a warm, soft style. A ___ in ___, ___ light. ___ happens, step by step. The camera slowly ___. We hear ___, and ___ says, "___".'

const base = (p) => p.split(/[\\/]/).pop()
// A new shot's form (New, and what Create opens on before anything is remembered)
const FRESH_FORM = {
  projectId: null, // set when editing a shot's run: the new run joins that shot
  projectName: '',
  engine: 'h3', // 'h3' (this PC) or 'seedance' (Comfy credits)
  tier: 'draft',
  audio: true,
  mode: 'text',
  character: 'none',
  with: [], // others in the shot (GitHub #30): they come along as their face pictures (cast.js withCast)
  prompt: '',
  aspect: '16:9',
  megapixels: 0.4,
  seconds: 5,
  previews: 3,
  seed: '', // '' is a new seed every run (studio.js withSeed); a number keeps that one
  steps: 8,
  sampler: SAMPLER_DEFAULT,
  scheduler: SCHEDULER_DEFAULT,
  // H3's text encoder and video VAE (Advanced); '' is the workflow's own
  textEncoder: '',
  vae: '',
  media: [],
  overlapFrames: 22,
  voiceLine: null,
  refmods: [],
  retention: 1,
  extraLoras: [],
  // First / last frame: the shot takes the first frame's own shape instead of the aspect tile
  matchPhoto: false,
  // One final (H3): one take, finished straight away at finalMp with finalEnhancer, instead of a hunt
  oneFinal: false,
  finalMp: 2,
  finalEnhancer: 'none',
  // Second pass (H3): true, the take is made small and MiniMax's latent upscaler draws it again at full size; false, the
  // take is rendered once at megapixels (up to 2 MP) and is the final as it is (plan.js secondPass)
  secondPass: true,
  // which writer wrote the prompt (Write it for me), kept with the run for its history; null when typed
  writtenBy: null
}
// the parts of a form a speed preset sets; they don't count as a change of setup
const SPEED_KEYS = ['megapixels', 'steps', 'previews']
const setupOf = (f) => JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k]) => !['projectId', 'projectName', 'voiceItem', ...SPEED_KEYS].includes(k)).map(([k, v]) => [k, k === 'media' ? (v || []).map((m) => m.path) : v])))
const FRESH_SETUP = setupOf(FRESH_FORM)
// The first <d>[Language] …</d> in a prompt takes the spoken words; a prompt without one is left alone.
const DIALOGUE = /<d>\[([^\]]+)\][^<]*<\/d>/
const withLine = (prompt, text) => {
  const m = DIALOGUE.exec(prompt)
  return m ? prompt.replace(m[0], `<d>[${m[1]}] ${text}</d>`) : prompt
}

export default function Create({ setup, characters, notify, openShot, go, incomingLine, clearIncomingLine, incomingLora, clearIncomingLora, incomingPicture, clearIncomingPicture, incomingCharacter, clearIncomingCharacter, incomingRun, clearIncomingRun, kindSwitch }) {
  // the speed preset saved in Settings → Your PC (service/speed.js)
  const [savedId, setSavedId] = useState('quality')
  // your own quick finals (Settings: quickFinals), beside the built-in ones
  const [quickFinals, setQuickFinals] = useState([])
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => setQuickFinals(Array.isArray(s.quickFinals) ? s.quickFinals : []), () => {})
  }, [])
  const saveQuickFinals = (list) => {
    setQuickFinals(list)
    window.ivstudio.settings.set({ quickFinals: list }).catch((err) => notify(err.message))
  }
  const [form, setForm] = useState(() => structuredClone(FRESH_FORM))

  // Advanced (preview size, takes, quality, seed, steps, sampler): open or shut as you last left it
  const [advanced, setAdvancedState] = useState(() => {
    try {
      return localStorage.getItem('iv.create.advanced') === '1'
    } catch {
      return false
    }
  })
  const setAdvanced = (v) => {
    setAdvancedState(v)
    try {
      localStorage.setItem('iv.create.advanced', v ? '1' : '0')
    } catch {
      // not remembered, that's all
    }
  }
  const [pickingRefmod, setPickingRefmod] = useState(false)
  // the samplers and schedulers this ComfyUI offers, read when Advanced first opens
  const [samplers, setSamplers] = useState(null)
  useEffect(() => {
    if (advanced && !samplers) window.ivstudio.samplers().then(setSamplers, () => setSamplers({ samplers: [], schedulers: [] }))
  }, [advanced])
  // and the text encoders and VAEs it can load, the ones made for H3 first
  const [loaders, setLoaders] = useState(null)
  useEffect(() => {
    if (advanced && !loaders) window.ivstudio.loaders().then(setLoaders, () => setLoaders({ textEncoders: [], vaes: [], fits: { textEncoders: [], vaes: [] }, defaults: {} }))
  }, [advanced])
  // the defaults Check my PC chose for this computer (Settings → Your PC); a fresh form only
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => {
      // the saved speed preset (Settings → Your PC, picked by Check my PC) sets a fresh form's size, steps and takes
      const id = savedSpeed(s)
      setSavedId(id)
      // and the saved first-render size (Settings → Your PC → First renders) its preview size
      const mp = savedPreviewMp(s)
      setForm((f) => (f.projectId || f.megapixels !== 0.4 || f.steps !== 8 || f.previews !== 3 ? f : { ...f, ...previewFor(id), ...(mp ? { megapixels: mp } : {}) }))
    }, () => {})
  }, [])
  // faces: a character's own picture, else its ready-made picture from the catalog (as on Characters)
  const [catalog, setCatalog] = useState([])
  useEffect(() => {
    window.ivstudio.characters.catalog?.().then(setCatalog, () => {})
  }, [])
  const faceOf = (c) => c?.picture || catalog.find((x) => x.id === c?.id)?.picture || null
  // ComfyUI's LoRA names, so the character note can say when a LoRA isn't there
  const [loraNames, setLoraNames] = useState([])
  useEffect(() => {
    window.ivstudio.characters.loras?.().then((l) => setLoraNames(l || []), () => {})
  }, [])
  // the Seedance qualities this ComfyUI can make (Flash needs a ComfyUI newer than 0.45.0); all until it answers
  const [tiersHere, setTiersHere] = useState(null)
  useEffect(() => {
    window.ivstudio.render.seedanceTiers?.().then((t) => setTiersHere(t?.length ? t : null), () => {})
  }, [])
  const tiersShown = TIERS.filter(([id]) => !tiersHere || form.payer === 'fal' || tiersHere.includes(id) || form.tier === id)
  // @ mentions: the cast and places a prompt can name (cast.js), and the new-place dialog with what to do after it
  const [members, setMembers] = useState([])
  const [newPlace, setNewPlace] = useState(null)
  // the Cinematography picker (CraftKit): the setups whose phrases are in the prompt
  const [cinema, setCinema] = useState([])
  const [cinemaOpen, setCinemaOpen] = useState(false)
  const slate = useSlate()
  useEffect(() => {
    window.ivstudio.cast.list().then(setMembers, () => setMembers([]))
  }, [characters])
  const [plan, setPlan] = useState(null)
  const [planError, setPlanError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  // Create's memory (src/service/createmem.js): Create opens set up as it was last left or run, unless something
  // was sent here to start from (a run to edit, a line, a starter...). Every change is kept; New empties the form.
  const [last, setLast] = useState(null) // the remembered setup's note, while the form is still that setup
  const memReady = useRef(false)
  const openedOn = useRef(null)
  const formNow = useRef(form)
  formNow.current = form
  // files probed again for their tiles; ones that are gone are left out
  const withInfo = async (list) =>
    (
      await Promise.all(
        (list || []).map((m) =>
          window.ivstudio.media.probe(m.path).then(
            (info) => ({ ...m, info }),
            () => null
          )
        )
      )
    ).filter(Boolean)
  const filled = async (saved) => {
    const media = saved.media ? await withInfo(saved.media) : undefined
    const voice = saved.voiceLine ? (await withInfo([{ kind: 'audio', path: saved.voiceLine }]))[0] || null : saved.voiceLine === undefined ? undefined : null
    const known = (id) => !characters?.length || characters.some((c) => c.id === id)
    return {
      ...saved,
      ...(media ? { media } : {}),
      ...(voice !== undefined ? { voiceLine: voice?.path || null, voiceItem: voice } : {}),
      ...(saved.character && !known(saved.character) ? { character: 'none' } : {}),
      // 4242 was everyone's fixed seed before 1.1.26: a setup remembered or saved with it goes random
      ...(saved.seed === 4242 ? { seed: '' } : {}),
      ...(saved.with ? { with: saved.with.filter(known) } : {})
    }
  }
  useEffect(() => {
    let live = true
    window.ivstudio.createMemory
      .get('video')
      .then(async (m) => {
        const saved = m.last?.form
        if (saved && setupOf({ ...FRESH_FORM, ...saved }) !== FRESH_SETUP) {
          const patch = await filled(saved)
          if (live && setupOf(formNow.current) === FRESH_SETUP && !formNow.current.projectId) {
            const next = { ...structuredClone(FRESH_FORM), ...patch, projectId: null, projectName: '' }
            openedOn.current = setupOf(next)
            setForm(next)
            setLast(m.last)
          }
        }
      })
      .catch(() => {})
      .finally(() => (memReady.current = true))
    return () => (live = false)
  }, [])
  useEffect(() => {
    if (!memReady.current) return
    if (last && setupOf(form) !== openedOn.current) setLast(null)
    const t = setTimeout(() => window.ivstudio.createMemory.saveLast('video', form).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [form])
  function startNew() {
    setForm({ ...structuredClone(FRESH_FORM), ...previewFor(savedId) })
    setStarter(null)
    setLast(null)
  }
  // a template: everything set up, with the prompt and the media only when asked for
  const pickTemplate = (f, { prompt, media }) => {
    const { projectId, projectName, voiceItem, ...rest } = f
    if (!prompt) delete rest.prompt
    if (!media) (delete rest.media, delete rest.voiceLine)
    return rest
  }
  async function applyTemplate(t) {
    const patch = await filled(t.form)
    setForm((f) => ({ ...f, ...patch, ...(!t.form.media && patch.mode !== f.mode ? { media: [] } : {}) }))
    setStarter(null)
  }
  const engineName = (id) => modelOf(id).name
  const templateSummary = (f) =>
    [engineName(f.engine), MODES.find(([id]) => id === f.mode)?.[1], characters?.find?.((c) => c.id === f.character)?.name, f.aspect, f.seconds && `${f.seconds} s`, f.extraLoras?.length && `${f.extraLoras.length} LoRA${f.extraLoras.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ')
  // an iv:go with a mode (App.jsx) can open Create on that mode
  useEffect(() => {
    const go = (e) => e.detail?.create === 'video' && e.detail.mode && set({ mode: e.detail.mode, media: [] })
    window.addEventListener('iv:learn', go)
    return () => window.removeEventListener('iv:learn', go)
  }, [])

  useEffect(() => {
    // a picked character that was deleted falls back to None (the default)
    if (form.character !== 'none' && !characters.some((c) => c.id === form.character)) set({ character: 'none' })
    if (form.with?.some((id) => !characters.some((c) => c.id === id))) set({ with: form.with.filter((id) => characters.some((c) => c.id === id)) })
  }, [characters])

  // the first frame's own size, when the shot takes its shape ("Same as photo")
  const firstPic = form.mode === 'frames' ? form.media.find((m) => m.kind === 'picture') : null
  const picShape = photoRatio(firstPic?.info) ? { width: firstPic.info.width, height: firstPic.info.height } : null
  const photo = form.matchPhoto ? picShape : null
  const oneFinal = form.oneFinal && form.engine === 'h3'
  // Second pass off (H3): one render at the size picked, no MiniMax upscale after it
  const onePass = form.secondPass === false && form.engine === 'h3'
  // the final's size in megapixels: the render itself in one pass, else the second pass's
  const finalMpShown = onePass ? form.megapixels : form.finalMp
  // Shape and size → How: Hunt previews, One final, or No upscale (one video, rendered once at the slider's size)
  const howNow = onePass ? 'noup' : oneFinal ? 'final' : 'hunt'
  const firstPassMp = PREVIEW_MP.includes(form.megapixels) ? form.megapixels : 0.4
  // the size No upscale had last, so leaving it and coming back keeps the slider where the person put it
  const noUpMp = useRef(null)
  const howPick = (id) => {
    if (onePass && id !== 'noup') noUpMp.current = form.megapixels
    const fits = (mp) => mp >= RENDER_MIN && mp <= RENDER_MAX
    return id === 'noup'
      ? { oneFinal: true, secondPass: false, megapixels: onePass ? form.megapixels : fits(noUpMp.current) ? noUpMp.current : fits(form.finalMp) ? form.finalMp : RENDER_MAX }
      : { oneFinal: id === 'final', secondPass: true, megapixels: firstPassMp }
  }
  const request = useMemo(() => {
    const { projectId, projectName, voiceItem, matchPhoto, oneFinal: one, finalMp, finalEnhancer, secondPass, ...r } = form
    // One final: one take, finished as soon as it's done (studio.js autoFinish); DLSS stays at 1x. In one pass the
    // finish is only the enhancer, at the take's own size.
    const pass = onePass ? { secondPass: false } : {}
    const auto = oneFinal ? { previews: 1, autoFinish: { megapixels: onePass ? r.megapixels : finalMp, enhancer: finalEnhancer, ...pass, ...(finalEnhancer === 'dlss' ? { upscale2x: false } : {}) } } : {}
    // "Same as photo": the picture's size, and the standard aspect nearest it for everything that files shots by aspect
    const shape = photo ? { photoSize: photo, aspect: nearestAspect(photo) } : {}
    // a Continue shot made here hunts takes and gets the full finish (plan.js continueFull)
    // a text encoder or VAE picked under Advanced goes with an H3 shot only; '' leaves the workflow's own
    const loaderPicks = { textEncoder: r.engine === 'h3' && r.textEncoder ? r.textEncoder : undefined, vae: r.engine === 'h3' && r.vae ? r.vae : undefined }
    return { ...r, ...loaderPicks, seed: r.seed === '' || r.seed == null ? undefined : r.seed, ...pass, ...auto, ...shape, ...(r.mode === 'continue' && !['seedance', 'magi2'].includes(r.engine) ? { continueFull: true } : {}), speed: oneFinal || onePass ? undefined : speedOfForm(form) || undefined, character: r.character ?? 'none', payer: r.engine === 'magi2' ? r.payer || 'plan' : r.engine === 'seedance' ? r.payer || 'comfy' : undefined, with: ['seedance', 'magi2'].includes(r.engine) ? undefined : (r.with || []).filter((id) => id !== r.character), media: r.media.map((m) => ({ kind: m.kind, file: m.path, ...(m.softMouth ? { softMouth: true } : {}) })) }
  }, [form, photo?.width, photo?.height, oneFinal, onePass])
  const speed = request.speed || null
  // a Custom shot finishes like the saved preset (the Finish panel's default too)
  const finishSpeed = speed || savedId

  const sd = form.engine === 'seedance'
  const lx = form.engine === 'ltx'
  const mg = form.engine === 'magi2'
  // an online, paid model with Seedance-style prompts and references (Seedance on Comfy credits, MAGI-2 on Higgsfield)
  const web = sd || mg
  // H3's own controls (LoRAs, RefMods, speed presets, the checker...) show for H3 only
  const h3 = !sd && !lx && !mg
  // the length each model makes: H3 1-15 s, LTX 2-20 s, Seedance and MAGI-2 4-30 s
  const lenMin = web ? 4 : lx ? 2 : 1
  const lenMax = web ? 30 : lx ? 20 : 15
  // The providers set up in Settings → Providers (providers.js): the Comfy.org account, whether a Higgsfield key is
  // saved (the window never sees it), and Higgsfield's CLI ({ installed, signedIn, credits, plan }, read only while a
  // Higgsfield model is picked or the picker is open). A model offers only the routes set up there.
  const [pickerOpen, setPickerOpen] = useState(false)
  const account = useAccount()
  const [hfKey, setHfKey] = useState(null)
  const [falKey, setFalKey] = useState(null)
  useEffect(() => {
    let live = true
    const read = () => window.ivstudio.settings.get().then((st) => live && (setHfKey(!!st?.hasHiggsfieldKey), setFalKey(!!st?.hasFalKey)), () => live && (setHfKey(false), setFalKey(false)))
    read()
    window.addEventListener('iv:providers', read)
    return () => ((live = false), window.removeEventListener('iv:providers', read))
  }, [])
  const [hfPlan] = useHiggsfieldPlan(web || pickerOpen)
  const provStatus = { account, hfPlan, hfKey, falKey }
  const route = web ? pickRoute(form.engine, provStatus, form.payer) : null
  const routes = web ? readyRoutes(form.engine, provStatus) : []
  const checkingProviders = web && stillChecking(form.engine, provStatus)
  const noRoute = web && !checkingProviders && !route
  // the payer goes to the service ('plan', 'key' or 'comfy'); it follows the route that's set up
  useEffect(() => {
    if (web && route && form.payer !== route.payer) set({ payer: route.payer })
  }, [web, form.engine, route?.payer])
  const payer = web ? route?.payer || form.payer : undefined
  // Seedance on the Higgsfield plan makes 720p or 1080p finals (no Draft or Flash there)
  const hfSeedance = sd && route?.provider === 'hf-plan'
  useEffect(() => {
    if (hfSeedance && !['720p', '1080p'].includes(form.tier)) set({ tier: '720p' })
  }, [hfSeedance, form.tier])
  // for the chat: how this shot is set up so far (selection.js); the prompt's own words stay here
  const charName = characters?.find?.((c) => c.id === form.character)?.name
  useSelection(
    'create',
    { setup: `${sd ? 'Seedance 2.5' : mg ? 'MAGI-2' : lx ? 'LTX 2.5' : 'MiniMax H3'}, ${form.mode} mode, ${charName || 'no character'}${h3 && form.with?.length ? ` with ${form.with.map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean).join(', ')}` : ''}, ${form.aspect}, ${form.seconds} s, ${form.media.length} reference${form.media.length === 1 ? '' : 's'}${form.extraLoras.length ? `, ${form.extraLoras.length} LoRA${form.extraLoras.length === 1 ? '' : 's'}` : ''}, prompt ${form.prompt.trim() ? `${form.prompt.trim().split(/\s+/).length} words` : 'empty'}` },
    [form.engine, form.mode, form.character, (form.with || []).join(','), form.aspect, form.seconds, form.media.length, form.extraLoras.length, form.prompt.length > 0, Math.round(form.prompt.length / 40)]
  )
  // the shot has a spoken line (or a voice line): a reference video's mouth can't be softened then (softmouth.js)
  const talks = !!form.voiceLine || /<d>[\s\S]*?\S[\s\S]*?<\/d>/.test(form.prompt || '')
  // Seedance: what the hunt would cost, from ComfyUI's own price for each take (pricing.js)
  // Each quote is kept with the model and provider it was for, and shown only while they're still picked: switching
  // Pays with shows "Working it out…" until the new provider answers, never the old one's price (2026-11-30: Seedance
  // switched to the Higgsfield plan read "about $0.74" from Comfy for a few seconds before 35 credits).
  const [quoted, setPrice] = useState(null)
  const priceFor = `${form.engine}|${route?.provider || ''}|${route?.payer || ''}`
  const price = quoted?.for === priceFor ? quoted.price : null
  // the banner bar's idea, handed to the prompt writer below when Write it for me is pressed
  // kept when switching to Image and back (GitHub #62)
  const [quickIdea, setQuickIdea] = useKeptText('create:quick')
  // how long this hunt will take here, from this machine's own renders (src/service/timing.js)
  const [eta, setEta] = useState(null)
  useEffect(() => {
    if (!web || !route) return setPrice(null)
    let live = true
    const t = setTimeout(() => {
      window.ivstudio.render
        .price({ ...request, prompt: request.prompt || 'x' })
        .then((p) => live && setPrice(p ? { for: priceFor, price: p } : null))
        .catch(() => live && setPrice(null))
    }, 250)
    return () => ((live = false), clearTimeout(t))
  }, [request, web, route?.payer, priceFor])

  useEffect(() => {
    let live = true
    const probe = { ...request, prompt: request.prompt || 'x' }
    window.ivstudio.render
      .plan(probe, oneFinal ? request.autoFinish : finishFor(request.speed || savedId, { upscale2x: setup?.caps?.upscale2x !== false }))
      .then((p) => live && (setPlan(p), setPlanError(null)))
      .catch((err) => live && (setPlan(null), setPlanError(err.message)))
    return () => {
      live = false
    }
  }, [request, savedId, oneFinal])

  async function addMedia(kind) {
    addFiles((await window.ivstudio.files.pick(kind)).map((path) => ({ kind, path })))
  }
  // Adds [{kind, path}] in one update (so several kinds dropped at once all land), each probed for the tile.
  async function addFiles(list) {
    if (!list.length) return
    const added = await Promise.all(list.map(async (m) => ({ ...m, info: await window.ivstudio.media.probe(m.path).catch(() => null) })))
    setForm((f) => {
      const limit = f.mode === 'frames' ? 2 : f.mode === 'continue' ? 1 : 12
      return { ...f, media: [...(f.mode === 'continue' ? [] : f.media), ...added].slice(0, limit) }
    })
  }

  // A line spoken in the character's voice (here, or from Audio > Lines) becomes the voice line, and its
  // words go into the prompt's dialogue so H3 says what it lip-syncs. A song from Audio > Music becomes the
  // voice line as it is.
  const [say, setSay] = useState('')
  const [speaking, setSpeaking] = useState(false)
  async function takeLine(line) {
    const info = await window.ivstudio.media.probe(line.file).catch(() => null)
    // a song (Music): it becomes what the character sings to; the prompt is the person's to write
    if (line.kind === 'music') {
      set({ voiceLine: line.file, voiceItem: { kind: 'audio', path: line.file, info } })
      notify(`"${line.name}" is the voice line now. Click its tile to trim it to the shot, and say in the prompt that they sing.`, 'info')
      return
    }
    const prompt = withLine(form.prompt.trim() ? form.prompt : form.mode === 'reference' ? REF_TEMPLATE : TEMPLATE, line.text)
    set({ voiceLine: line.file, voiceItem: { kind: 'audio', path: line.file, info }, prompt })
    if (!DIALOGUE.test(prompt)) notify('The line is the voice line now. Put the same words in the prompt, inside <d>[English] …</d>.', 'info')
  }
  async function speakLine() {
    setSpeaking(true)
    try {
      await takeLine(await window.ivstudio.voices.speak({ voiceId: char.voiceId, text: say }))
      setSay('')
    } catch (err) {
      notify(err.message)
    } finally {
      setSpeaking(false)
    }
  }
  useEffect(() => {
    if (!incomingLine) return
    takeLine(incomingLine)
    clearIncomingLine?.()
  }, [incomingLine])
  // "Edit and run again" from a shot: its run as written (mentions and local files), to change and render into that shot
  useEffect(() => {
    if (!incomingRun) return
    const { request: q, asked, projectId, projectName } = incomingRun
    const media = (asked?.media || q.media || []).map((m) => ({ kind: m.kind, path: m.file || m.path, ...(m.softMouth ? { softMouth: true } : {}) }))
    setForm((f) => ({
      ...f,
      projectId,
      projectName,
      mode: asked?.mode || q.mode,
      engine: asked?.engine || q.engine || 'h3',
      tier: asked?.tier || q.tier || f.tier,
      audio: asked?.audio ?? q.audio ?? true,
      character: q.character ?? 'none',
      with: asked?.with || q.with || [],
      prompt: asked?.prompt ?? q.prompt,
      aspect: q.aspect || f.aspect,
      megapixels: q.megapixels || f.megapixels,
      // a run made in one pass comes back that way (its megapixels are its render size, not a first pass)
      secondPass: q.secondPass !== false,
      seconds: q.seconds || f.seconds,
      previews: q.previews || f.previews,
      seed: q.seed ?? f.seed,
      steps: q.steps || f.steps,
      sampler: q.sampler || SAMPLER_DEFAULT,
      scheduler: q.scheduler || SCHEDULER_DEFAULT,
      textEncoder: q.textEncoder || '',
      vae: q.vae || '',
      overlapFrames: q.overlapFrames || f.overlapFrames,
      refmods: q.refmods || [],
      retention: q.retention ?? 1,
      extraLoras: q.extraLoras || [],
      voiceLine: asked?.voiceLine || null,
      voiceItem: asked?.voiceLine ? { kind: 'audio', path: asked.voiceLine } : null,
      media
    }))
    media.forEach((m, i) => window.ivstudio.media.probe(m.path).then((info) => setForm((f) => ({ ...f, media: f.media.map((x, j) => (j === i && x.path === m.path ? { ...x, info } : x)) })), () => {}))
    // from a finished version (Continue from this, or its last frame): a new shot that starts where it ended
    if (incomingRun.from === 'continue') notify('A new shot that carries the finished version on. Say what happens next, or let Write it for me look at its last frame.', 'info')
    else if (incomingRun.from === 'frames') notify('A new shot that opens on the last frame. Say what happens next, or let Write it for me look at it.', 'info')
    else if (incomingRun.from === 'film' && incomingRun.film) notify(`Scene ${incomingRun.film.scene}, shot ${incomingRun.film.shot} of ${incomingRun.film.name}, with everything Film it would use. Change anything and hunt: the takes go back to the film's storyboard.`, 'info')
    clearIncomingRun?.()
  }, [incomingRun])
  // Start from an example (starters.js): the row on this page, or the welcome wizard's "Make your first shot"
  const [starter, setStarter] = useState(null)
  const applyStarter = (s) => {
    setForm((f) => ({ ...f, ...starterForm(s) }))
    setStarter(s.id)
  }
  const promptNow = useRef('')
  promptNow.current = form.prompt
  useEffect(() => {
    const pick = (e) => {
      const s = starterById(e.detail?.id)
      // never over words someone has already written
      if (s && !promptNow.current.trim()) applyStarter(s)
    }
    window.addEventListener('iv:starter', pick)
    return () => window.removeEventListener('iv:starter', pick)
  }, [])
  // "New shot" with a character from the dashboard
  useEffect(() => {
    if (!incomingCharacter) return
    set({ character: incomingCharacter, with: [] })
    clearIncomingCharacter?.()
  }, [incomingCharacter])

  // The LoRA tray: each LoRA as its picture with a strength slider. A LoRA's trigger words go into the
  // prompt when it's added (the shot's first description), unless the person turned that off for it.
  const [picking, setPicking] = useState(false)
  const [yours, , reloadYours] = useYours()
  const loraInfo = (name) => yours?.find((x) => x.name === name)
  function addLora({ name, words = [], title, strength: suggested }) {
    if (form.extraLoras.some((l) => l.name === name)) return notify(`${title || loraTitle(name)} is already in the shot.`, 'info')
    const info = loraInfo(name)
    // the person's own setting, else the strength a Recommended LoRA suggests, else 1
    const strength = info?.prefs?.strength ?? suggested ?? 1
    const auto = info?.prefs?.autoTrigger !== false
    const add = auto ? words.filter((w) => w && !form.prompt.includes(w)) : []
    const prompt = add.length ? (/\[Shot 1\] /.test(form.prompt) ? form.prompt.replace('[Shot 1] ', `[Shot 1] ${add.join(', ')}. `) : `${add.join(', ')}. ${form.prompt}`) : form.prompt
    set({ extraLoras: [...form.extraLoras, { name, strength }], prompt })
    if (add.length) notify(`Added ${title || loraTitle(name)} and its trigger words (${add.join(', ')}) to the prompt.`, 'info')
    setPicking(false)
    reloadYours()
  }
  useEffect(() => {
    if (!incomingLora) return
    addLora(incomingLora)
    clearIncomingLora?.()
  }, [incomingLora])
  // a picture from Create -> Image (Use in a shot): the shot opens on it, as its first frame
  useEffect(() => {
    if (!incomingPicture) return
    set({ mode: 'frames', media: [] })
    addFiles([{ kind: 'picture', path: incomingPicture }])
    clearIncomingPicture?.()
  }, [incomingPicture])

  async function pickVoice() {
    const [file] = await window.ivstudio.files.pick('audio')
    if (file) set({ voiceLine: file, voiceItem: { kind: 'audio', path: file, info: await window.ivstudio.media.probe(file).catch(() => null) } })
  }

  // Files dropped on the references area, sorted by kind; the mode decides which kinds it takes.
  const [dragOver, setDragOver] = useState(false)
  async function dropMedia(e) {
    e.preventDefault()
    setDragOver(false)
    const kindOf = (p) => (/\.(png|jpe?g|webp|bmp)$/i.test(p) ? 'picture' : /\.(mp4|mov|webm|mkv|m4v)$/i.test(p) ? 'video' : /\.(wav|mp3|flac|m4a|ogg|aac)$/i.test(p) ? 'audio' : null)
    const allowed = form.mode === 'frames' ? ['picture'] : form.mode === 'continue' ? ['video'] : ['picture', 'video', 'audio']
    const chosen = await Promise.all([...e.dataTransfer.files].map((f) => window.ivstudio.media.pathFor(f)))
    const paths = chosen.filter(Boolean)
    const fit = paths.filter((p) => allowed.includes(kindOf(p)))
    if (fit.length < paths.length) notify(`This mode takes ${allowed.map((k) => `${k}s`).join(', ')}; the other files were left out.`)
    addFiles(fit.map((path) => ({ kind: kindOf(path), path })))
  }

  // The media editor: which reference is open (an index into media, or 'voice').
  const [editing, setEditing] = useState(null)
  const editItem = editing === 'voice' ? form.voiceItem || { kind: 'audio', path: form.voiceLine } : form.media[editing]
  const editHint = {
    frames: photo ? 'The shot takes the first frame’s own shape (Same as photo), so nothing is squashed. Crop it to change the shape.' : `Frames are stretched to the shot's size (${form.aspect}). Crop to "Shot" so nothing gets squashed.`,
    continue: 'The shot carries on from the last frames you keep: trim where the clip should hand over.',
    reference: 'Keep only what the shot should use. Shorter references are quicker.'
  }
  function applyEdit(next) {
    if (editing === 'voice') set({ voiceLine: next.path, voiceItem: next })
    else set({ media: form.media.map((m, j) => (j === editing ? next : m)) })
    setEditing(null)
  }
  const mediaLabel = (m, i) => (form.mode === 'frames' ? (i === 0 ? 'First frame' : 'Last frame') : form.mode === 'continue' ? 'Source video' : `<${m.kind[0].toUpperCase() + m.kind.slice(1)} ${form.media.filter((x, j) => x.kind === m.kind && j <= i).length}>`)

  // Seedance makes 4 to 30 seconds, H3 1 to 15: the length is kept inside the new engine's range
  function switchEngine(engine) {
    setForm((f) => {
      // LTX makes text and first/last-frame shots only
      const mode = (engine === 'ltx' && !['text', 'frames'].includes(f.mode)) || (engine === 'magi2' && f.mode === 'continue') ? 'text' : f.mode
      const seconds = engine === 'seedance' || engine === 'magi2' ? Math.min(30, Math.max(4, Math.round(f.seconds))) : engine === 'ltx' ? Math.min(20, Math.max(2, Math.round(f.seconds))) : Math.min(15, f.seconds)
      // MAGI-2 takes are paid and final as they are: one take unless more are asked for
      const takes = engine === 'magi2' && f.engine !== 'magi2' ? { previews: 1 } : {}
      return { ...f, engine, mode, seconds, ...takes, ...(mode !== f.mode ? { media: [] } : {}) }
    })
  }

  // Add to queue (service/queue.js): the same run, lined up to start when its lane has room, so the next idea can be
  // written now. A paid one is quoted now and waits for its OK in the render tray (Start all); nothing is spent here.
  const [queuing, setQueuing] = useState(false)
  async function addToQueue() {
    setQueuing(true)
    try {
      const quote = web ? await window.ivstudio.render.price(request) : null
      const label = runLabel(form.prompt, { name: form.projectName, character: charName?.split(' ')[0] })
      const item = await window.ivstudio.runQueue.add({ ...request, projectId: form.projectId || undefined, projectName: form.projectName || undefined }, { price: quote, label })
      window.ivstudio.createMemory.saveLast('video', form).catch(() => {})
      notify(item.paid ? 'Queued. It waits for your OK: open the render tray and press Start all.' : 'Queued. It starts as soon as ComfyUI is free.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setQueuing(false)
    }
  }

  async function hunt() {
    setBusy(true)
    try {
      let spend
      if (web) {
        const p = await window.ivstudio.render.price(request)
        spend = await confirmSpend(p, { what: `${r?.previews || 1} ${mg ? 'MAGI-2' : 'Seedance'} take${r?.previews > 1 ? 's' : ''}` })
        if (!spend) return
      }
      const job = await window.ivstudio.render.previews({ ...request, projectId: form.projectId || undefined, projectName: form.projectName || undefined, ...(spend ? { spend } : {}) })
      // the last run: Create opens on it next time
      window.ivstudio.createMemory.saveLast('video', form, { ran: true }).catch(() => {})
      openShot(job.projectId)
      // the render pop-up, and the ready drop when it's done (RenderHub.jsx)
      startRender({ kind: 'video', job, projectId: job.projectId, name: form.projectName.trim() || null })
      if (!renderPopupOn()) notify(onePass ? `One video started at ${form.megapixels} MP, no upscale. It is the final as soon as it is done; you can keep working.` : oneFinal ? `One take started. It is finished at ${form.finalMp} MP as soon as it is done; you can keep working.` : 'Previews started. You can keep working; they appear here as they finish.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  const char = characters.find((c) => c.id === form.character)
  // "Who's in it" (GitHub #30): the first one picked leads (their LoRA carries them); clicking more adds them to the
  // shot, and clicking a picked one takes them out (the next one picked leads). Seedance takes one character.
  const pickCast = (id) => {
    if (web) return set({ character: id, with: [] })
    const others = form.with || []
    if (form.character === id) return set({ character: others[0] || 'none', with: others.slice(1) })
    if (others.includes(id)) return set({ with: others.filter((x) => x !== id) })
    if (form.character === 'none' || !characters.some((c) => c.id === form.character)) return set({ character: id })
    set({ with: [...others, id] })
  }
  // The prompt checker (src/service/lint.js) on every edit; its errors hold back the hunt unless rendered anyway.
  // Seedance's references, in the order the graph attaches them (seedance.js): the person's own, then the
  // character's face, then the voice line
  const sdRefs = useMemo(() => {
    const face = form.mode !== 'frames' && char && faceOf(char) ? 1 : 0
    const n = (k) => form.media.filter((m) => m.kind === k).length
    const voice = form.voiceLine && form.mode !== 'frames' ? 1 : 0
    // the face and the voice line get their role lines from IV Studio when the prompt leaves them out
    const auto = [face && `@image${n('picture') + 1}`, voice && `@audio${n('audio') + 1}`].filter(Boolean)
    return { pictures: Array(n('picture') + face).fill(0), videos: Array(n('video')).fill(0), audios: Array(n('audio') + voice).fill(0), auto }
  }, [form.media, form.mode, form.voiceLine, char, catalog])
  const findings = useMemo(
    () => (!form.prompt.trim() ? [] : web ? lintSeedance(form.prompt, { mode: form.mode, seconds: form.seconds, refs: sdRefs, auto: sdRefs.auto }) : lx ? [] : lintPrompt(form.prompt, { mode: form.mode, seconds: form.seconds, media: form.media, character: char ? { name: char.name, trigger: char.trigger } : null, voiceLine: form.voiceLine, mentions: members.map((m) => m.handle) })),
    [form.prompt, form.mode, form.seconds, form.media, form.voiceLine, char, members, web, sdRefs]
  )
  const errors = blocking(findings)
  const [anyway, setAnyway] = useState(false)
  useEffect(() => setAnyway(false), [form.prompt])
  const r = plan?.resolved
  useEffect(() => {
    if (web || !r?.width || !r?.frames) return setEta(null)
    let alive = true
    const fps = r.fps || 24
    window.ivstudio.timing
      .estimate({ kind: 'previews', megapixels: (r.width * r.height) / 1e6, seconds: r.frames / fps, fps, previews: r.previews, steps: form.steps })
      .then((e) => alive && setEta(e), () => alive && setEta(null))
    return () => (alive = false)
  }, [web, r?.width, r?.height, r?.frames, r?.previews, form.steps])
  const comfyOk = setup?.items?.some((i) => i.id === 'comfyui' && i.status === 'ok')
  // H3 and LTX need this PC's ComfyUI ready; an online model needs a ComfyUI only on the Comfy account (its partner
  // nodes run there), not on Higgsfield
  const comfyDown = setup && (web ? route?.provider === 'comfy' && !comfyOk : !setup.ready)
  const blocked = comfyDown || (web && !route)

  // the step numbers: "What it builds on" only shows for modes that take media
  const steps = form.mode === 'text' ? { who: 2, what: 3, shape: 4 } : { who: 2, media: 3, what: 4, shape: 5 }
  const modeLabel = MODES.find(([id]) => id === form.mode)?.[1]
  const counts = ['picture', 'video', 'audio'].map((k) => [k, form.media.filter((m) => m.kind === k).length]).filter(([, n]) => n)
  const priceText = web && price?.paid ? (price.provider === 'higgsfield-plan' ? `${price.credits % 1 ? price.credits.toFixed(1) : price.credits} credits` : price.max - price.min > 0.005 ? `up to ${dollars(price.max)}` : `about ${dollars(price.max)}`) : ''
  const huntLabel = busy ? 'Starting…' : errors.length && !anyway ? `Fix ${errors.length} error${errors.length > 1 ? 's' : ''} first` : web ? `${mg || hfSeedance ? 'Make' : 'Hunt'} ${r?.previews || ''} take${r?.previews > 1 ? 's' : ''}${priceText ? ` · ${priceText}` : ''}` : oneFinal ? (onePass ? `Render one video · ${finalMpShown} MP · no upscale` : `Render one final · ${finalMpShown} MP`) : onePass ? `Render ${r?.previews || ''} take${r?.previews > 1 ? 's' : ''} · ${form.megapixels} MP` : `Hunt ${r?.previews || ''} preview${r?.previews > 1 ? 's' : ''}`
  const canHunt = !(busy || !form.prompt.trim() || !r || blocked || (errors.length > 0 && !anyway))

  // Folding steps and the jump bar: each step's one-line summary, for its folded head and its chip
  const folds = useFolds()
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
  const others = h3 ? (form.with || []).map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean) : []
  const promptLine = form.prompt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const enhancerName = FINAL_ENHANCERS.find(([id]) => id === form.finalEnhancer)?.[1]
  const stepList = [
    { id: 'kind', n: 1, short: 'Kind', summary: `${engineName(form.engine)} · ${modeLabel}` },
    {
      id: 'who',
      n: steps.who,
      short: 'Who',
      summary: [lx ? 'No characters with LTX' : char?.name || 'No character', others.length && `with ${others.join(', ')}`, form.extraLoras.length && plural(form.extraLoras.length, 'LoRA'), form.refmods.length && plural(form.refmods.length, 'RefMod')].filter(Boolean).join(' · ')
    },
    steps.media && {
      id: 'media',
      n: steps.media,
      short: form.mode === 'frames' ? 'Frames' : form.mode === 'continue' ? 'The video' : 'Builds on',
      summary: counts.length ? counts.map(([k, n]) => plural(n, k)).join(', ') : 'Nothing added yet',
      warn: !form.media.length
    },
    {
      id: 'what',
      n: steps.what,
      short: 'What happens',
      summary: !promptLine ? 'No prompt yet' : `${errors.length ? `${plural(errors.length, 'error')} to fix · ` : ''}${promptLine.length > 90 ? `${promptLine.slice(0, 90)}…` : promptLine}`,
      warn: !promptLine || errors.length > 0
    },
    {
      id: 'shape',
      n: steps.shape,
      short: 'Shape',
      summary: [
        form.mode === 'frames' && form.matchPhoto ? 'Photo shape' : form.aspect,
        `${form.seconds} s`,
        sd ? TIERS.find(([id]) => id === form.tier)?.[1] : mg ? `1080p · ${plural(form.previews, 'take')}` : oneFinal ? `One final · ${onePass ? 'one pass · ' : ''}${finalMpShown} MP · ${form.finalEnhancer === 'none' ? 'no enhancer' : enhancerName}` : onePass ? `${plural(form.previews, 'take')} · one pass · ${form.megapixels} MP` : plural(form.previews, 'preview')
      ]
        .filter(Boolean)
        .join(' · ')
    }
  ]
    .filter(Boolean)
    .map((s) => ({ ...s, folded: folds.isFolded(s.id) }))
  const stepBox = (id) => ({ id: `create-step-${id}`, className: `create-step${folds.isFolded(id) ? ' folded' : ''}` })
  const foldOf = (id) => {
    const s = stepList.find((x) => x.id === id)
    return { folded: s?.folded, summary: s?.summary, warn: s?.warn, onToggle: () => folds.toggle(id) }
  }
  const jumpTo = (id) => (folds.open(id), showStep(id))
  // what the settings folded under Advanced are now, so nothing hidden is a mystery: "0.4 MP · 3 previews · Standard"
  const advancedLine = [
    // in one pass the size is out in Shape and size, not under Advanced
    !onePass && `${oneFinal ? 'first pass ' : ''}${form.megapixels} MP`,
    !oneFinal && `${form.previews} ${onePass ? 'take' : 'preview'}${form.previews === 1 ? '' : 's'}`,
    QUALITY.find(([st]) => st === form.steps)?.[1] || `${form.steps} steps`,
    form.sampler !== SAMPLER_DEFAULT && form.sampler,
    form.scheduler !== SCHEDULER_DEFAULT && form.scheduler,
    form.textEncoder && `encoder ${loaderName(form.textEncoder)}`,
    form.vae && `VAE ${loaderName(form.vae)}`
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="create create-v2">
      <Stage effect="sparks" art="create" title="Create" kicker="New shot">
        {/* the idea goes to the prompt writer under What happens, which writes the shot's prompt */}
        <QuickBar
          label="Your idea"
          placeholder="Your idea in plain words: who, where, what happens…"
          value={quickIdea}
          onChange={setQuickIdea}
          goLabel="Write it for me"
          disabled={!quickIdea.trim()}
          onGo={() => (sendIdea(quickIdea, true), setQuickIdea(''), folds.open('what'), showBelow('.create .writer'))}
        />
      </Stage>
      {kindSwitch}

      <TemplateBar
        kind="video"
        form={form}
        pick={pickTemplate}
        apply={applyTemplate}
        onNew={startNew}
        fresh={setupOf(form) === FRESH_SETUP && !form.projectId}
        last={last}
        summary={templateSummary}
        hasPrompt={!!form.prompt.trim()}
        hasMedia={form.media.length > 0 || !!form.voiceLine}
        mediaWord="the pictures, clips and voice line"
        notify={notify}
      />

      {form.projectId && (
        <p className="notice editing-run">
          Editing a run of <b>{form.projectName}</b>: the new run joins that shot, next to the others.{' '}
          <button className="link-btn" onClick={() => set({ projectId: null, projectName: '' })}>
            Make it a new shot instead
          </button>
        </p>
      )}

      {noRoute && <AddProvider model={form.engine} go={go} />}
      {comfyDown && (
        <p className="notice">
          ComfyUI isn't ready yet.{' '}
          <button className="link-btn" onClick={() => go('setup')}>
            Open Setup
          </button>
        </p>
      )}

      <StepJump steps={stepList} onJump={jumpTo} onAll={(fold) => folds.setAll(stepList.map((s) => s.id), fold)} />

      <div className="create-layout">
        <div className="create-steps">
          <section {...stepBox('kind')}>
            <StepHead n={1} fold={foldOf('kind')} title="What kind of shot" sub={lx ? 'LTX 2.5, on this PC: quick takes with sound, good for cartoons and animation. It starts from words, or from a first frame (and a last).' : mg ? 'MAGI-2 renders 1080p takes with sound on your Higgsfield plan or key, or your Comfy credits, priced before it runs. It starts from words, your references, or a first frame (and a last).' : sd ? 'Seedance 2.5 renders on your Comfy credits or your Higgsfield plan, priced before it runs. It starts from words, your references, a first frame, or a clip to carry on.' : 'How H3 starts: from words, from your pictures and clips, from a first frame, or carrying a video on.'} subPlain={mg ? 'MAGI-2 makes the video online, on your Higgsfield plan or your Comfy credits. Start from words, your own pictures, clips or sounds, or a first picture.' : sd ? 'Seedance makes the video online, on your Comfy credits or your Higgsfield plan. Start from words, your own pictures or clips, a first picture, or a video to carry on.' : 'Pick how the video starts: from words, from your own pictures and clips, from a first picture, or carrying on a video.'} />
            <ModelPicker engine={form.engine} status={provStatus} open={pickerOpen} setOpen={setPickerOpen} onPick={switchEngine} go={go} />
            <div className="mode-cards create-modes">
              {MODES.filter(([id]) => (!lx || LX_HINTS[id]) && (!mg || MG_HINTS[id])).map(([id, label, hint, plain]) => (
                <button key={id} className={`mode-card ${form.mode === id ? 'on' : ''}`} onClick={() => set({ mode: id, media: [] })}>
                  <ModeIcon id={id} />
                  <span className="mode-name">{label}</span>
                  <span className="dim small" data-plain={sd || lx || mg ? undefined : plain}>
                    {sd ? SD_HINTS[id] : mg ? MG_HINTS[id] : lx ? LX_HINTS[id] : hint}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section {...stepBox('who')}>
            <StepHead n={steps.who} fold={foldOf('who')} title="Who's in it" sub={web ? `A character comes along as their pictures, so ${mg ? 'MAGI-2' : 'Seedance'} keeps their look.` : 'A character keeps the same face and voice in every shot. LoRAs add a look, a style or a move; RefMods bring a saved look, voice or place.'} subPlain={web ? 'Pick a character and their face comes along, so they look the same.' : 'Pick a character and they keep the same face and voice in every shot. Looks add a style or a kind of movement; reference packs bring a saved face, voice or place.'} />
            {lx && <p className="dim small engine-note">LTX 2.5 has no character LoRAs. To keep a person the same, start from a first frame of them (First / last frame).</p>}
            {!lx && (
            <div className="cast-picker" role="group" aria-label="Characters">
              {characters.map((c) => {
                const main = form.character === c.id
                const also = !web && (form.with || []).includes(c.id)
                return (
                  <button key={c.id} aria-pressed={main || also} className={`cast-chip ${main || also ? 'on' : ''} ${also ? 'also' : ''}`} title={main && !web ? `${c.name} leads the shot` : also ? `${c.name} comes along as their face picture` : undefined} onClick={() => pickCast(c.id)}>
                    <span className="cast-chip-face">{faceOf(c) ? <img src={fileUrl(faceOf(c))} alt="" /> : c.name.slice(0, 1)}</span>
                    <span className="cast-chip-name">{c.name.split(' ')[0]}</span>
                    {main && !web && form.with?.length > 0 && <span className="cast-chip-tag mono">lead</span>}
                  </button>
                )
              })}
              <button aria-pressed={form.character === 'none' && !form.with?.length} className={`cast-chip none ${form.character === 'none' && !form.with?.length ? 'on' : ''}`} onClick={() => set({ character: 'none', with: [] })}>
                <span className="cast-chip-face">∅</span>
                <span className="cast-chip-name">Nobody</span>
              </button>
            </div>
            )}
            {h3 && characters.length > 1 && !form.with?.length && <p className="dim small engine-note" data-plain="Click more than one to put them in the shot together.">Click more than one character to put them in the shot together.</p>}
            {h3 && form.with?.length > 0 && <CastNote lead={char} others={form.with.map((id) => characters.find((c) => c.id === id)).filter(Boolean)} mode={form.mode} faceOf={faceOf} />}
            {web && <p className="dim small engine-note">{mg ? 'MAGI-2' : 'Seedance'} takes a character as their pictures (face, three-quarter and full body) and their look in words. LoRAs and RefMods are for H3 only.</p>}
            {/* what the picked model gets of the character, from their bible (bible.js) */}
            {!lx && char && (() => {
              const s = showFor(web ? 'seedance' : 'h3', char, { exists: (l) => !loraNames.length || loraNames.some((x) => x.replace(/\\/g, '/').toLowerCase() === String(l).replace(/\\/g, '/').toLowerCase()) })
              return (
                <p className={`small engine-note bible-uses ${s.way === 'words' ? 'pink' : ''}`}>
                  <span className="mono">Uses: {s.label}</span>
                  {s.note && <span className="dim"> · {s.note}</span>}
                </p>
              )
            })()}
            {h3 && (
            <>
            <div className="create-field">
              <span className="create-label mono">LoRAs</span>
              <div className="lora-tray">
                {form.extraLoras.map((l, i) => {
                  const info = loraInfo(l.name)
                  return (
                    <div key={l.name} className="lora-chip">
                      <LoraThumb className="small" preview={info?.prefs?.picture ? { file: info.prefs.picture, type: 'image' } : info?.civitai?.preview} label={loraTitle(l.name)} mature={info?.civitai?.mature} />
                      <div className="lora-chip-body">
                        <span className="lora-chip-name" title={l.name}>
                          {info?.civitai?.name || loraTitle(l.name)}
                        </span>
                        <div className="lora-chip-strength">
                          <input type="range" min={0} max={1.5} step={0.05} value={l.strength} onChange={(e) => set({ extraLoras: form.extraLoras.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) })} />
                          <span className="mono small">{Number(l.strength).toFixed(2)}</span>
                        </div>
                      </div>
                      <button className="lora-chip-x" title="Take it out of the shot" onClick={() => set({ extraLoras: form.extraLoras.filter((_, j) => j !== i) })}>
                        ×
                      </button>
                    </div>
                  )
                })}
                <button className="lora-add" onClick={() => setPicking(true)}>
                  + Add LoRA
                </button>
              </div>
            </div>
            {picking && <LoraPicker notify={notify} go={go} onClose={() => setPicking(false)} onPick={addLora} />}
            <div className="create-field">
              <span className="create-label mono">RefMods</span>
              <div className="lora-tray refmod-tray">
                {form.refmods.map((m, i) => (
                  <div key={m.name} className="lora-chip refmod-chip">
                    <span className="refmod-chip-icon" aria-hidden="true">
                      <RefModIcon />
                    </span>
                    <div className="lora-chip-body">
                      <span className="lora-chip-name" title={m.name}>
                        {refmodTitle(m.name)}
                      </span>
                      <div className="lora-chip-strength">
                        <input type="range" min={0} max={1} step={0.05} value={m.strength} aria-label={`${refmodTitle(m.name)} strength`} onChange={(e) => set({ refmods: form.refmods.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) })} />
                        <span className="mono small">{Number(m.strength).toFixed(2)}</span>
                      </div>
                    </div>
                    <button className="lora-chip-x" title="Take it out of the shot" onClick={() => set({ refmods: form.refmods.filter((_, j) => j !== i) })}>
                      ×
                    </button>
                  </div>
                ))}
                {form.refmods.length < 8 && (
                  <button className="lora-add" onClick={() => setPickingRefmod(true)}>
                    + Add RefMod
                  </button>
                )}
              </div>
              {form.refmods.length > 0 && (
                <div className="create-field inline refmod-retention">
                  <span className="create-label mono">Retention</span>
                  <div className="segmented">
                    {[
                      [1, 'Full'],
                      [0.7, 'Partial'],
                      [0.4, 'Style']
                    ].map(([v, l]) => (
                      <button key={v} className={form.retention === v ? 'on' : ''} onClick={() => set({ retention: v })}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <span className="dim small">Saved references: a character's look or voice, a place, a style. Best with References mode.</span>
            </div>
            </>
            )}
            {pickingRefmod && (
              <RefModPicker
                onClose={() => setPickingRefmod(false)}
                onPick={({ name }) => {
                  if (!form.refmods.some((m) => m.name === name)) set({ refmods: [...form.refmods, { name, strength: 1, copies: 1 }].slice(0, 8) })
                  setPickingRefmod(false)
                }}
              />
            )}
          </section>

          {form.mode !== 'text' && (
            <section {...stepBox('media')}>
              <StepHead
                n={steps.media}
                fold={foldOf('media')}
                title={form.mode === 'frames' ? 'The frames' : form.mode === 'continue' ? 'The video to carry on' : 'What it builds on'}
                sub={form.mode === 'frames' ? 'The first frame, and a last frame if the clip should land on one.' : form.mode === 'continue' ? 'The clip to continue. 24 fps works best.' : web ? `A place, an outfit, a voice, a camera move: name each one in the prompt as @image1, @video1, @audio1 and say what to take from it.${mg ? ' Clips and sounds are 2 to 30 seconds each.' : ''}` : 'A place, an outfit, a voice: name them in the prompt as <Picture 1>, <Video 1>, <Audio 1>.'}
              />
              <div className={`media create-drop ${dragOver ? 'drag-over' : ''} ${form.media.length ? 'filled' : ''}`} onDragOver={(e) => (e.preventDefault(), setDragOver(true))} onDragLeave={() => setDragOver(false)} onDrop={dropMedia}>
                {form.media.length > 0 ? (
                  <div className="media-tiles">
                    {form.media.map((m, i) => (
                      <MediaTile
                        key={`${i}:${m.path}`}
                        item={m}
                        label={mediaLabel(m, i)}
                        onEdit={() => setEditing(i)}
                        onRemove={() => set({ media: form.media.filter((_, j) => j !== i) })}
                        extra={
                          form.mode === 'reference' && m.kind === 'video' && !web ? (
                            <label className="soft-mouth small" title={talks ? 'This shot has a spoken line, so the mouth has to move: soft mouth is off.' : 'Blurs the mouths in this video before H3 sees it, so the new face doesn’t mouth the words spoken in it. H3 can copy the blur into the first second; trim it in Edit. Needs the face models (Characters).'}>
                              <input type="checkbox" disabled={talks} checked={!!m.softMouth && !talks} onChange={(e) => set({ media: form.media.map((x, j) => (j === i ? { ...x, softMouth: e.target.checked } : x)) })} />
                              Soft mouth{talks ? ' (off: the shot speaks)' : ''}
                            </label>
                          ) : null
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="create-drop-empty">
                    <DropIcon />
                    <span>Drop {form.mode === 'frames' ? 'pictures' : form.mode === 'continue' ? 'a clip' : 'pictures, clips or sound'} here</span>
                  </div>
                )}
                <div className="media-actions">
                  {(form.mode === 'frames' || form.mode === 'reference') && (
                    <button className="btn btn-small" onClick={() => addMedia('picture')}>
                      + Picture
                    </button>
                  )}
                  {(form.mode === 'continue' || form.mode === 'reference') && (
                    <button className="btn btn-small" onClick={() => addMedia('video')}>
                      + Video
                    </button>
                  )}
                  {form.mode === 'reference' && (
                    <button className="btn btn-small" onClick={() => addMedia('audio')}>
                      + Audio
                    </button>
                  )}
                  {form.media.length > 0 && <span className="dim small">Click one to crop or trim it; the original isn't changed.</span>}
                </div>
              </div>
              {form.mode === 'continue' && !sd && (
                <div className="create-field inline">
                  <span className="create-label mono">Overlap frames</span>
                  <div className="segmented">
                    {[5, 22, 39, 56].map((n) => (
                      <button key={n} className={form.overlapFrames === n ? 'on' : ''} onClick={() => set({ overlapFrames: n })}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="dim small mode-writer-hint">
                ✦ Add them first: <b>Write it for me</b> looks at {form.mode === 'continue' ? 'the last frame' : 'them'} and writes what it sees into the prompt.
              </p>
            </section>
          )}

          {h3 && !form.projectId && (!form.prompt.trim() || starter) && <Starters onPick={applyStarter} current={starter} />}
          <section {...stepBox('what')}>
            <StepHead n={steps.what} fold={foldOf('what')} title="What happens" sub={web ? 'Who, what happens, where, the camera and the sound, in plain sentences. Give every reference a job.' : 'Clothes, place, camera, action and the lines. Never the face or voice: the character carries those.'} subPlain={web ? 'Say who is there, what happens, where, how the camera moves and what we hear. Say what each of your pictures is for.' : 'Describe the clothes, the place, the camera, what happens and what is said. Skip the face and voice: the character already has those.'} />
            <PromptWriter
              listen
              keep="create:writer"
              context={{ engine: form.engine, mode: form.mode, seconds: form.seconds, aspect: form.aspect, character: form.character ?? 'none', with: web ? [] : form.with || [], media: form.media.map((m) => ({ kind: m.kind, file: m.path })), voiceLine: form.voiceLine || null }}
              current={form.prompt}
              names={char ? [char.name, ...characters.filter((c) => c.id !== char.id).map((c) => c.name), 'Someone'] : ['Someone', ...characters.map((c) => c.name)]}
              onPrevis={(clip) => {
                // a previs is a video reference: References mode keeps the pictures (Text has none)
                if (form.mode !== 'reference') set({ mode: 'reference', media: form.media.filter((m) => m.kind === 'picture') })
                addFiles([{ kind: 'video', path: clip.file }])
              }}
              onWritten={(prompt, by) => set({ prompt: web ? prompt : withSetups(prompt, cinema), writtenBy: by || null })}
              notify={notify}
              go={go}
            />
            <div className="prompt-head">
              <span className="create-label mono">
                Prompt {char && <span className="dim">· write <code>{'{char}'}</code> for {char.name.split(' ')[0]}</span>}
              </span>
              <button className="link-btn mono" onClick={() => set({ prompt: web ? SEEDANCE_TEMPLATE : lx ? LTX_TEMPLATE : form.mode === 'reference' ? REF_TEMPLATE : TEMPLATE })}>
                Insert template
              </button>
            </div>
            <MentionBox
              className="prompt"
              rows={9}
              value={form.prompt}
              members={members}
              onNewPlace={(then) => setNewPlace(() => then)}
              placeholder="Describe the shot: clothes, place, camera, action and the lines. Type @ for your cast and places."
              onChange={(prompt) => set({ prompt })}
            />
            <MentionNotes notes={plan?.notes} />
            {form.prompt.trim() && <Findings findings={findings} onFix={(prompt) => set({ prompt })} />}
            {h3 && (
              <div className="create-craft" data-tour="create-craft">
                <CinemaChips
                  value={cinema}
                  onChange={(next) => (set({ prompt: withSetups(withoutSetups(form.prompt, cinema.filter((c) => !next.some((n) => n.id === c.id))), next) }), setCinema(next))}
                  onOpen={() => setCinemaOpen(true)}
                />
                <PromptTools
                  prompt={form.prompt}
                  writer={slate?.writer}
                  run={async ({ tool, note }) => {
                    const r = await window.ivstudio.craft.rewrite({ prompt: form.prompt, tool, note, context: { spec: `${form.seconds} s, ${form.mode} mode, ${form.aspect}` } })
                    set({ prompt: r.prompt })
                    return r
                  }}
                  variants={() => window.ivstudio.craft.variants({ prompt: form.prompt, context: { spec: `${form.seconds} s, ${form.mode} mode, ${form.aspect}` } })}
                  onUse={(prompt) => set({ prompt })}
                />
              </div>
            )}
            {cinemaOpen && (
              <CinemaPicker
                value={cinema}
                onChange={(next) => (set({ prompt: withSetups(withoutSetups(form.prompt, cinema.filter((c) => !next.some((n) => n.id === c.id))), next) }), setCinema(next))}
                onClose={() => setCinemaOpen(false)}
              />
            )}
            {newPlace && (
              <PlaceDialog
                notify={notify}
                onClose={() => setNewPlace(null)}
                onSaved={(place, list) => {
                  setMembers(list)
                  setNewPlace(null)
                  if (place) newPlace(place)
                }}
              />
            )}

            {!lx && (
            <div className="create-voice">
              <div className="create-voice-head">
                <span className="create-label mono">Voice line</span>
                <span className="dim small">
                  {web ? `Optional. A recording ${mg ? 'MAGI-2' : 'Seedance'} uses as the voice and the words (it goes along as an @audio reference${mg ? ', 2 to 30 seconds' : ''}).` : char?.voiceId ? `Optional. Speak a line in ${char.name.split(' ')[0]}'s voice, or add a recording; the words go into the prompt.` : char ? `Optional. Give ${char.name.split(' ')[0]} a voice under Audio › Voices to speak lines here.` : 'Optional. A recording H3 lip-syncs to; write the same words in the prompt.'}
                </span>
              </div>
              <div className="voice-control">
                {form.voiceLine ? (
                  <MediaTile item={form.voiceItem || { kind: 'audio', path: form.voiceLine }} label="Lip-sync" onEdit={() => setEditing('voice')} onRemove={() => set({ voiceLine: null, voiceItem: null })} />
                ) : (
                  <>
                    {char?.voiceId && (
                      <div className="speak-line">
                        <input value={say} placeholder={`What ${char.name.split(' ')[0]} says`} onChange={(e) => setSay(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && say.trim() && !speaking && speakLine()} />
                        <button className="btn btn-small btn-primary" disabled={!say.trim() || speaking} onClick={speakLine}>
                          {speaking ? 'Speaking… (up to a minute the first time)' : 'Speak it'}
                        </button>
                      </div>
                    )}
                    <button className="btn btn-small" onClick={pickVoice}>
                      {web ? '+ Voice recording' : '+ Recording to lip-sync'}
                    </button>
                  </>
                )}
              </div>
            </div>
            )}
          </section>

          <section {...stepBox('shape')}>
            <StepHead n={steps.shape} fold={foldOf('shape')} title="Shape and size" sub={mg ? 'Every MAGI-2 take is 1080p and final as it is. Make one take, or up to three to pick from.' : hfSeedance ? 'On your Higgsfield plan every Seedance take is 720p or 1080p and final as it is. Make one take, or up to three to pick from.' : sd ? 'Hunt with cheap Draft takes, then finish the one you pick. Or render 720p or 1080p takes straight away.' : oneFinal ? (onePass ? `One take, rendered once at ${finalMpShown} MP. No second pass, no previews to pick from.` : `One take, finished at ${form.finalMp} MP straight away. No previews to pick from.`) : onePass ? `Each take is rendered once at ${form.megapixels} MP; the one you pick is the final as it is. No second pass.` : 'The previews are small and quick; the one you pick is finished at full size.'} subPlain={mg ? 'Each take is a finished full HD video. Make one, or a few to choose from.' : hfSeedance ? 'Each take is a finished 720p or 1080p video. Make one, or a few to choose from.' : sd ? 'Try a few cheap rough takes first, then finish the one you like. Or make sharp 720p or 1080p takes straight away.' : oneFinal ? 'One video, made at full size straight away.' : onePass ? 'Each version is made at full size once. The one you like is the finished video.' : 'You get a few small, quick versions first. The one you like is then made again at full size.'} />
            <div className="aspect-tiles" role="radiogroup" aria-label="Aspect ratio">
              {form.mode === 'frames' && (
                <button role="radio" aria-checked={!!form.matchPhoto} disabled={!picShape} title={picShape ? `Same as photo: the first frame's own shape, ${picShape.width} × ${picShape.height}` : 'Same as photo: add a first frame to use its shape'} className={`aspect-tile photo-tile ${form.matchPhoto ? 'on' : ''}`} onClick={() => set({ matchPhoto: true })}>
                  <AspectGlyph a={picShape ? `${picShape.width}:${picShape.height}` : '4:3'} />
                  <span className="mono">Photo</span>
                </button>
              )}
              {ASPECTS.map((a) => {
                const on = form.aspect === a && !photo
                return (
                  <button key={a} role="radio" aria-checked={on} className={`aspect-tile ${on ? 'on' : ''}`} onClick={() => set({ aspect: a, matchPhoto: false })}>
                    <AspectGlyph a={a} />
                    <span className="mono">{a}</span>
                  </button>
                )
              })}
            </div>
            {form.mode === 'frames' && form.matchPhoto && (
              <p className="dim small engine-note">
                {photo ? `Same as photo: ${photo.width} × ${photo.height}${r ? `, made at ${r.width} × ${r.height}` : ''}.${Math.max(photo.width, photo.height) / Math.min(photo.width, photo.height) > 21 / 9 + 0.01 ? ' Wider than 21:9, so it is made at 21:9.' : ''}` : 'Same as photo: add a first frame and the shot takes its shape.'}
              </p>
            )}
            <div className="create-field">
              <span className="create-label mono">
                Length <span className="create-value">{form.seconds} s</span>
              </span>
              <div className="length-slider">
                <input type="range" min={lenMin} max={lenMax} step={web || lx ? 1 : 0.5} value={form.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })} aria-label="Length in seconds" />
                <div className="length-marks mono" aria-hidden="true">
                  {(web ? [4, 10, 20, 30] : lx ? [2, 5, 10, 20] : [1, 5, 10, 15]).map((s) => (
                    <span key={s} style={{ left: `${((s - lenMin) / (lenMax - lenMin)) * 100}%` }}>
                      {s}s
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {web && (
              <div className="create-grid">
                {sd && (
                <div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {tiersShown.filter(([id]) => !hfSeedance || ['720p', '1080p'].includes(id)).map(([id, label, hint]) => (
                      <button key={id} className={form.tier === id ? 'on' : ''} onClick={() => set({ tier: id })} title={hint}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="dim small">
                    {TIERS.find(([id]) => id === form.tier)?.[2]}
                    {hfSeedance ? ' On your Higgsfield plan: 720p or 1080p, final as it is.' : tiersHere && !tiersHere.includes('flash480') && ' Seedance 2.5 Flash comes with a newer ComfyUI (Settings → ComfyUI updates).'}
                  </span>
                </div>
                )}
                {form.mode !== 'continue' && (
                  <div className="create-field">
                    <span className="create-label mono">Takes</span>
                    <div className="segmented">
                      {[1, 2, 3].map((n) => (
                        <button key={n} className={form.previews === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {route && (
                  <div className="create-field">
                    <span className="create-label mono">Pays with</span>
                    {routes.length > 1 ? (
                      <div className="segmented wrap" role="radiogroup" aria-label="Pays with">
                        {routes.map((rt) => (
                          <button key={rt.payer} role="radio" aria-checked={route.payer === rt.payer} className={route.payer === rt.payer ? 'on' : ''} onClick={() => set({ payer: rt.payer })}>
                            {PROVIDERS[rt.provider].tab}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="pays-one">{PROVIDERS[route.provider].short}</span>
                    )}
                    <span className="dim small">
                      {route.provider === 'hf-plan' ? `Plan credits, through Higgsfield’s own CLI${Number.isFinite(hfPlan?.credits) ? ` · ${Math.floor(hfPlan.credits).toLocaleString()} credits left` : ''}.` : route.provider === 'hf-key' ? 'Dollars on your Higgsfield API key (open.higgsfield.ai).' : route.provider === 'fal' ? 'Dollars on your fal.ai key, at fal’s price. Draft takes work here too.' : `Your Comfy.org credits${account?.balance ? ` · ${credits(account.balance.credits)} left` : ''}.`}{' '}
                      <button className="link-btn" onClick={() => openProviders(go)}>
                        {routes.length < modelOf(form.engine).routes.length ? 'Add another provider' : 'Providers'}
                      </button>
                    </span>
                  </div>
                )}
                <div className="create-field">
                  <span className="create-label mono">Sound</span>
                  <div className="segmented">
                    {[
                      [true, 'With sound'],
                      [false, 'Silent']
                    ].map(([v, l]) => (
                      <button key={l} className={form.audio === v ? 'on' : ''} onClick={() => set({ audio: v })}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="create-field">
                  <span className="create-label mono">Price</span>
                  <span className="sd-price">{noRoute ? 'Add a provider first' : comfyDown ? 'Start ComfyUI to see it' : price ? price.label : 'Working it out…'}</span>
                  <span className="dim small">{route?.provider === 'hf-plan' ? (mg ? 'Higgsfield’s price, 2.5 credits a second, from your plan.' : 'Higgsfield’s own price, from your plan.') : route?.provider === 'hf-key' ? 'Higgsfield’s price, $0.08 a second, billed to your Higgsfield key.' : route?.provider === 'fal' ? 'fal’s published price, billed to your fal.ai key: about $0.22 a second for a Draft, $0.47 at 720p, $1.16 at 1080p.' : 'ComfyUI’s own price, on your Comfy.org credits.'} You confirm before anything runs.</span>
                </div>
              </div>
            )}
            {h3 && (
              <div className="create-field">
                <span className="create-label mono">How</span>
                <div className="segmented" role="radiogroup" aria-label="How to make it">
                  {[
                    ['hunt', 'Hunt previews'],
                    ['final', 'One final'],
                    ['noup', 'No upscale']
                  ].map(([id, l]) => (
                    <button key={id} role="radio" aria-checked={howNow === id} className={howNow === id ? 'on' : ''} onClick={() => set(howPick(id))}>
                      {l}
                    </button>
                  ))}
                </div>
                <span className="dim small" data-plain={onePass ? 'One video, made once at the size you pick. Nothing makes it bigger afterwards.' : oneFinal ? 'One video, made at full size. No previews to choose from.' : 'A few small versions first; you pick one to make at full size.'}>
                  {onePass
                    ? 'Renders one video once, at the size below, and that is the final: no previews, no MiniMax upscale, no second draw.'
                    : oneFinal
                      ? 'Renders one take and finishes it at full size straight away: no previews, no picking.'
                      : 'Small, quick previews first; the one you pick is finished at full size.'}
                </span>
              </div>
            )}
            {h3 && onePass && (
              <div className="create-field">
                <span className="create-label mono">
                  Size <span className="create-value">{form.megapixels} MP</span>
                </span>
                <div className="length-slider">
                  <input type="range" min={RENDER_MIN} max={RENDER_MAX} step={0.1} value={form.megapixels} onChange={(e) => set({ megapixels: Number(e.target.value) })} aria-label="Size in megapixels" />
                  <div className="length-marks mono" aria-hidden="true">
                    {RENDER_MARKS.map(([mp, name]) => (
                      <span key={mp} style={{ left: `${((mp - RENDER_MIN) / (RENDER_MAX - RENDER_MIN)) * 100}%` }}>
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="dim small render-size-note" data-plain={r?.width ? `${r.width} × ${r.height}, ${sizeName(r.width, r.height)}. Bigger takes longer and needs a bigger graphics card.` : undefined}>
                  {r?.width ? `${r.width} × ${r.height}, ${sizeName(r.width, r.height)}. ` : ''}
                  720p is about 0.9 MP and 1080p about 2 MP. Bigger takes longer and needs more graphics card memory.
                </span>
              </div>
            )}
            {h3 && (
              <div className="create-field quick-finals">
                <span className="create-label mono">Quick finals</span>
                <div className="quick-final-row">
                  {[...QUICK_FINALS.filter((q) => !q.framesOnly || form.mode === 'frames'), ...quickFinals].map((q) => (
                    <span key={q.id} className={`quick-final ${sameQuickFinal(form, q) ? 'on' : ''}`}>
                      <button className="btn btn-small" onClick={() => setForm((f) => applyQuickFinal(f, q))} title="One final with this setup">
                        {q.label}
                      </button>
                      {q.id.startsWith('mine-') && (
                        <button className="quick-final-x" aria-label={`Remove ${q.label}`} onClick={() => saveQuickFinals(quickFinals.filter((x) => x.id !== q.id))}>
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {oneFinal && !QUICK_FINALS.concat(quickFinals).some((q) => sameQuickFinal(form, q)) && quickFinals.length < 8 && (
                    <button className="link-btn mono small" onClick={() => saveQuickFinals([...quickFinals, quickFinalOf(form)])}>
                      + Save this setup
                    </button>
                  )}
                </div>
              </div>
            )}
            {h3 && oneFinal && (
              <div className="create-grid">
                {!onePass && (
                  <div className="create-field">
                    <span className="create-label mono">Final size</span>
                    <div className="segmented">
                      {FINAL_MP.map((mp) => (
                        <button key={mp} className={form.finalMp === mp ? 'on' : ''} onClick={() => set({ finalMp: mp })}>
                          {mp} MP
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="create-field">
                  <span className="create-label mono">Enhancer</span>
                  <div className="segmented">
                    {FINAL_ENHANCERS.filter(([id]) => id !== 'dlss' || setup?.caps?.dlss !== false || form.finalEnhancer === id).map(([id, label, hint]) => (
                      <button key={id} className={form.finalEnhancer === id ? 'on' : ''} onClick={() => set({ finalEnhancer: id })} title={hint}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="dim small">{FINAL_ENHANCERS.find(([id]) => id === form.finalEnhancer)?.[2]}</span>
                </div>
              </div>
            )}
            {/* the speed presets set a small first pass and the finish after it; with No upscale the size is the Size slider */}
            {h3 && !oneFinal && !onePass && <SpeedRow value={speed} onPick={(id) => set(previewFor(id))} />}
            <div className="create-field">
              <span className="create-label mono">
                Shot name <span className="dim">· optional</span>
              </span>
              <input className="shot-name-input" value={form.projectName} placeholder="e.g. Tess car rant" onChange={(e) => set({ projectName: e.target.value })} />
            </div>

            {h3 && <SeedPick seed={form.seed} max={1e9} onChange={(seed) => set({ seed })} />}
            {h3 && (
            <div className={`more-settings ${advanced ? 'open' : ''}`}>
              <button type="button" className="more-settings-toggle mono" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced}>
                {advanced ? '−' : '+'} Advanced
                <span className="dim" title={advancedLine}>
                  {advancedLine}
                </span>
              </button>
              {advanced && (
                <div className="more-settings-body">
                  <div className="create-grid">
                    {!onePass && (
                      <div className="create-field">
                        <span className="create-label mono">{oneFinal ? 'First pass size' : 'Preview size'}</span>
                        <div className="segmented">
                          {PREVIEW_MP.map((mp) => (
                            <button key={mp} className={form.megapixels === mp ? 'on' : ''} onClick={() => set({ megapixels: mp })}>
                              {mp} MP
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {!oneFinal && (
                      <div className="create-field">
                        <span className="create-label mono">{onePass ? 'Takes' : 'Previews'}</span>
                        <div className="segmented">
                          {[1, 2, 3].map((n) => (
                            <button key={n} className={form.previews === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                              {n}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="create-field">
                      <span className="create-label mono">Quality</span>
                      <div className="segmented">
                        {QUALITY.map(([steps, label]) => (
                          <button key={steps} className={form.steps === steps ? 'on' : ''} onClick={() => set({ steps })} title={QUALITY.find(([s]) => s === steps)?.[2]}>
                            {label}
                          </button>
                        ))}
                      </div>
                      <span className="dim small">{QUALITY.find(([s]) => s === form.steps)?.[2] || `${form.steps} steps (set below)`}</span>
                    </div>
                  </div>
                <div className="adv-panels">
                  <div className="adv-panel">
                    <span className="adv-panel-title mono">Sampling</span>
                    <div className="adv-rows">
                      <span className="create-label mono">Steps</span>
                      <input className="mini" type="number" min={4} max={20} value={form.steps} onChange={(e) => set({ steps: Number(e.target.value) || 8 })} aria-label="Steps" />
                      <span className="create-label mono">Sampler</span>
                      <select value={form.sampler} onChange={(e) => set({ sampler: e.target.value })} aria-label="Sampler">
                        {[...new Set([form.sampler, ...(samplers?.samplers || [])])].map((n) => (
                          <option key={n} value={n}>
                            {n}
                            {n === SAMPLER_DEFAULT ? ' (default)' : ''}
                          </option>
                        ))}
                      </select>
                      <span className="create-label mono">Scheduler</span>
                      <select value={form.scheduler} onChange={(e) => set({ scheduler: e.target.value })} aria-label="Scheduler">
                        {[...new Set([form.scheduler, ...(samplers?.schedulers || [])])].map((n) => (
                          <option key={n} value={n}>
                            {n}
                            {n === SCHEDULER_DEFAULT ? ' (default)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="dim small adv-note">
                      For the previews. {samplers && !samplers.samplers.length ? 'Start ComfyUI to see every choice. ' : ''}er_sde with beta is what IV Studio is tuned on; the full-size finish keeps its own refine settings.
                      {(form.sampler !== SAMPLER_DEFAULT || form.scheduler !== SCHEDULER_DEFAULT) && (
                        <>
                          {' '}
                          <button className="link-btn" onClick={() => set({ sampler: SAMPLER_DEFAULT, scheduler: SCHEDULER_DEFAULT })}>
                            Back to the defaults
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="adv-panel">
                    <span className="adv-panel-title mono">Model files</span>
                    <div className="adv-rows">
                      <span className="create-label mono">Text encoder</span>
                      <LoaderPick label="Text encoder" value={form.textEncoder} onChange={(textEncoder) => set({ textEncoder })} own={loaders?.defaults?.textEncoder} ownLabel={loaders?.defaults?.textEncoder ? `${loaderName(loaders.defaults.textEncoder)} (default)` : 'Default'} fits={loaders?.fits?.textEncoders} all={loaders?.textEncoders} madeFor="H3" />
                      <span className="create-label mono">VAE</span>
                      <LoaderPick label="VAE" value={form.vae} onChange={(vae) => set({ vae })} own={loaders?.defaults?.vae} ownLabel={loaders?.defaults?.vae ? `${loaderName(loaders.defaults.vae)} (default)` : 'Default'} fits={loaders?.fits?.vaes} all={loaders?.vaes} madeFor="H3" />
                    </div>
                    <p className="dim small adv-note">
                      {loaders && !loaders.textEncoders.length ? 'Start ComfyUI to see every file. ' : ''}The text encoder reads the prompt; the VAE turns the takes into frames, and the finish uses the same one. Other files may fail or come out wrong with H3.
                      {(form.textEncoder || form.vae) && (
                        <>
                          {' '}
                          <button className="link-btn" onClick={() => set({ textEncoder: '', vae: '' })}>
                            Back to the defaults
                          </button>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                </div>
              )}
            </div>
            )}
          </section>
        </div>

        {/* Your shot: the frame in its shape, what will render, and the button. Pinned while the steps scroll. */}
        <aside className="shot-card" aria-label="Your shot">
          <div className="shot-card-head mono">
            <span>Your shot</span>
            <span className="dim">{sd ? `Seedance · ${modeLabel}` : mg ? `MAGI-2 · ${modeLabel}` : modeLabel}</span>
          </div>
          <ShotFrame aspect={photo ? `${photo.width}:${photo.height}` : form.aspect} media={form.media} mode={form.mode} char={char} face={faceOf(char)} seconds={form.seconds} />
          <div className="shot-time" aria-hidden="true">
            {Array.from({ length: 15 }, (_, i) => (
              <span key={i} className={i < Math.ceil((form.seconds * 15) / (web ? 30 : 15)) ? 'on' : ''} />
            ))}
          </div>
          <dl className="shot-facts">
            <div>
              <dt>Who</dt>
              <dd>
                {char ? char.name : 'Nobody in particular'}
                {h3 && form.with?.length > 0 ? ` with ${form.with.map((id) => characters.find((c) => c.id === id)?.name.split(' ')[0]).filter(Boolean).join(', ')}` : ''}
              </dd>
            </div>
            {h3 && form.extraLoras.length > 0 && (
              <div>
                <dt>LoRAs</dt>
                <dd>{form.extraLoras.map((l) => loraInfo(l.name)?.civitai?.name || loraTitle(l.name)).join(', ')}</dd>
              </div>
            )}
            {form.mode !== 'text' && (
              <div>
                <dt>{form.mode === 'frames' ? 'Frames' : form.mode === 'continue' ? 'Source' : 'References'}</dt>
                <dd>{counts.length || form.refmods.length ? [...counts, ...(form.refmods.length ? [['RefMod', form.refmods.length]] : [])].map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', ') : <span className="pink">none yet</span>}</dd>
              </div>
            )}
            <div>
              <dt>Voice line</dt>
              <dd>{form.voiceLine ? base(form.voiceLine) : 'None'}</dd>
            </div>
            {r ? (
              <>
                <div>
                  <dt>{web ? 'Takes' : oneFinal ? 'Take' : 'Previews'}</dt>
                  <dd>
                    {r.previews} × {r.width}×{r.height} · {r.seconds} s
                  </dd>
                </div>
                <div>
                  <dt>Finish</dt>
                  <dd>
                    {lx ? `LTX's own 2× upscale → ${plan.finish.width}×${plan.finish.height}` : oneFinal ? `${finalMpShown} MP ${onePass ? 'in one pass' : 'straight away'}${form.finalEnhancer === 'none' ? '' : `, then ${FINAL_ENHANCERS.find(([id]) => id === form.finalEnhancer)?.[1]}`} → ${plan.finish.width}×${plan.finish.height}` : onePass ? `the take you pick, as it is (no second pass) → ${plan.finish.width}×${plan.finish.height}` : mg ? 'the take you pick, as it is' : sd ? (r.draft ? `1080p with Seedance, or on this PC` : 'the take you pick, as it is') : `${finishLabel(finishFor(finishSpeed, { upscale2x: setup?.caps?.upscale2x !== false }))} → ${plan.finish.width}×${plan.finish.height}`}
                  </dd>
                </div>
                {web && (
                  <div>
                    <dt>Price</dt>
                    <dd>{noRoute ? 'Add a provider first' : comfyDown ? 'Start ComfyUI to see it' : price ? price.label : '…'}</dd>
                  </div>
                )}
              </>
            ) : null}
            <div>
              <dt>Quality</dt>
              <dd>{mg ? `1080p · ${form.audio ? 'with sound' : 'silent'}` : sd ? `${TIERS.find(([id]) => id === form.tier)?.[1]} · ${form.audio ? 'with sound' : 'silent'}` : `${QUALITY.find(([s]) => s === form.steps)?.[1] || `${form.steps} steps`} · ${form.seed === '' ? 'random seed' : `seed ${form.seed}`}`}</dd>
            </div>
          </dl>
          {!r && planError && <p className="shot-card-error small">{planError}</p>}
          {h3 && plan?.mode && plan.mode !== form.mode && <p className="dim small">Renders in References mode, for the @ pictures.</p>}
          {errors.length > 0 && !anyway && (
            <button className="link-btn mono small go-anyway" onClick={() => setAnyway(true)}>
              Render anyway
            </button>
          )}
          {eta?.line && <p className="eta-line small dim">{eta.line}</p>}
          {noRoute ? (
            <button className="btn btn-primary shot-card-go" onClick={() => openProviders(go, providersFor(form.engine)[0].id)}>
              Add a provider
            </button>
          ) : (
            <>
              <button className="btn btn-primary shot-card-go" disabled={!canHunt} onClick={hunt}>
                {huntLabel}
              </button>
              <button className="btn shot-card-queue" disabled={!canHunt || queuing} onClick={addToQueue} title="Line it up: it starts when its turn comes, and you can write the next one now">
                {queuing ? 'Queuing…' : 'Add to queue'}
              </button>
            </>
          )}
        </aside>
      </div>

      {/* Narrow windows: the same, as a bar at the bottom of the window. */}
      <section className="go-dock create-dock">
        <div className="go-info">
          {r ? (
            <>
              <span className="mono">
                {r.previews} {web || oneFinal ? 'take' : 'preview'}{r.previews > 1 ? 's' : ''} · {r.width} × {r.height} · {r.seconds} s · {sd ? 'Seedance 2.5' : r.model}
                {h3 && plan.mode && plan.mode !== form.mode ? ' · References (for the @ pictures)' : ''}
              </span>
              <span className="mono dim">{web ? (noRoute ? 'Add a provider first' : comfyDown ? 'Start ComfyUI to see the price' : price ? price.label : 'Working out the price…') : lx ? `${r.frames} frames · finish with LTX's 2× upscale → ${plan.finish.width} × ${plan.finish.height}` : oneFinal ? `${r.frames} frames · one final at ${finalMpShown} MP${onePass ? ', one pass' : ''} → ${plan.finish.width} × ${plan.finish.height}` : onePass ? `${r.frames} frames · one pass, no upscale → ${plan.finish.width} × ${plan.finish.height}` : `${r.frames} frames · finish at ${finishLabel(finishFor(finishSpeed, { upscale2x: setup?.caps?.upscale2x !== false }))} → ${plan.finish.width} × ${plan.finish.height}`}</span>
            </>
          ) : (
            <span className="mono pink">{planError}</span>
          )}
        </div>
        {errors.length > 0 && !anyway && (
          <button className="link-btn mono small go-anyway" onClick={() => setAnyway(true)}>
            Render anyway
          </button>
        )}
        {noRoute ? (
          <button className="btn btn-primary" onClick={() => openProviders(go, providersFor(form.engine)[0].id)}>
            Add a provider
          </button>
        ) : (
          <>
            <button className="btn btn-primary" disabled={!canHunt} onClick={hunt}>
              {huntLabel}
            </button>
            <button className="btn create-dock-queue" disabled={!canHunt || queuing} onClick={addToQueue} title="Line it up: it starts when its turn comes">
              {queuing ? 'Queuing…' : 'Add to queue'}
            </button>
          </>
        )}
      </section>
      {editItem && <MediaEditor item={editItem} shotAspect={form.aspect} hint={editing === 'voice' ? 'Keep just the line to lip-sync. Write the same words in the prompt.' : editHint[form.mode]} onApply={applyEdit} onClose={() => setEditing(null)} notify={notify} />}
    </div>
  )
}

// The model choice: MiniMax H3, the default, and to its right the More models picker (providers.js). Each row says
// whether a provider it runs on is set up, and how it carries the person's characters.
function ModelPicker({ engine, status, open, setOpen, onPick, go }) {
  const box = useRef(null)
  const h3 = engine === 'h3'
  useEffect(() => {
    if (!open) return
    const away = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => (document.removeEventListener('mousedown', away), document.removeEventListener('keydown', esc))
  }, [open])
  const pick = (id) => (onPick(id), setOpen(false))
  return (
    <div className="engine-switch model-picker" role="group" aria-label="Model">
      <button aria-pressed={h3} className={`engine-card ${h3 ? 'on' : ''}`} onClick={() => pick('h3')}>
        <span className="engine-name">MiniMax H3</span>
        <span className="dim small mono">On this PC · free · default</span>
      </button>
      <div className="more-models" ref={box}>
        <button aria-pressed={!h3} aria-haspopup="listbox" aria-expanded={open} className={`engine-card more-card ${!h3 ? 'on' : ''}`} onClick={() => setOpen(!open)}>
          <span className="engine-name">
            {h3 ? 'More models' : modelOf(engine).name}
            <svg className="more-chev" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="dim small mono">{h3 ? MORE_MODELS.map((m) => m.name).join(' · ') : routeLine(engine, status)}</span>
        </button>
        {open && (
          <div className="model-menu" role="listbox" aria-label="More models">
            {MORE_MODELS.map((m) => (
              <button key={m.id} role="option" aria-selected={engine === m.id} className={`model-row ${engine === m.id ? 'on' : ''}`} onClick={() => pick(m.id)}>
                <span className="model-row-head">
                  <span className="engine-name">{m.name}</span>
                  <span className={`model-route mono small ${hasRoute(m.id, status) ? 'ok' : stillChecking(m.id, status) ? '' : 'need'}`}>{routeLine(m.id, status)}</span>
                </span>
                <span className="dim small">{m.note}</span>
                <span className="dim small model-cast">{characterLine(m.id)}</span>
              </button>
            ))}
            <button className="link-btn small model-manage" onClick={() => (setOpen(false), openProviders(go))}>
              Manage providers
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// A paid model with no provider set up yet: which ones it runs on, each a jump to its place in Settings → Providers.
function AddProvider({ model, go }) {
  const list = providersFor(model)
  return (
    <div className="notice add-provider">
      <p>
        {modelOf(model).name} needs a provider: {orList(list.map((p) => p.name))}. Add one in Settings → Providers, then come back. You see the price and say yes before anything is spent.
      </p>
      <div className="speak-line">
        {list.map((p, i) => (
          <button key={p.id} className={`btn btn-small ${i === 0 ? 'btn-primary' : ''}`} onClick={() => openProviders(go, p.id)}>
            Add {p.name}
          </button>
        ))}
      </div>
    </div>
  )
}

// Line icons for the four modes.
function ModeIcon({ id }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }
  return (
    <svg className="mode-icon" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      {id === 'text' && (
        <g {...p}>
          <path d="M7 9h18M16 9v15M11 24h10" />
        </g>
      )}
      {id === 'reference' && (
        <g {...p}>
          <rect x="5" y="8" width="15" height="12" rx="1.5" />
          <rect x="12" y="13" width="15" height="12" rx="1.5" />
          <circle cx="17" cy="18" r="1.6" />
          <path d="M13 24l4-3.5 3 2.5 3-2 3 3" />
        </g>
      )}
      {id === 'frames' && (
        <g {...p}>
          <rect x="4" y="10" width="9" height="12" rx="1" />
          <rect x="19" y="10" width="9" height="12" rx="1" />
          <path d="M14.5 16h3M16 14.5l1.5 1.5-1.5 1.5" />
        </g>
      )}
      {id === 'continue' && (
        <g {...p}>
          <rect x="4" y="9" width="14" height="14" rx="1.5" />
          <path d="M7 9v14M15 9v14" />
          <path d="M21 16h7M25 13l3 3-3 3" />
        </g>
      )}
    </svg>
  )
}

// The shot in its shape, with what it starts from inside: the first frame or picture, the source clip, or the
// character's face; the shape changes as the aspect does.
function ShotFrame({ aspect, media, mode, char, face, seconds }) {
  const [w, h] = aspect.split(':').map(Number)
  const pic = media.find((m) => m.kind === 'picture')
  const vid = media.find((m) => m.kind === 'video')
  const src = pic ? fileUrl(pic.path) : null
  return (
    <div className="shot-frame-wrap">
      <div className="shot-frame" style={{ aspectRatio: `${w} / ${h}`, '--ar': w / h }}>
        {src ? (
          <img src={src} alt="" />
        ) : vid ? (
          <video src={`${fileUrl(vid.path)}#t=1`} muted preload="metadata" />
        ) : face ? (
          <img className="face" src={fileUrl(face)} alt="" />
        ) : (
          <span className="shot-frame-empty mono">{aspect}</span>
        )}
        {(() => {
          const tag = mode === 'frames' && pic ? 'First frame' : mode === 'continue' && vid ? 'Carries on' : char ? char.name.split(' ')[0] : null
          return tag && <span className="shot-frame-tag mono">{tag}</span>
        })()}
        <span className="shot-frame-len mono">{seconds} s</span>
      </div>
    </div>
  )
}

// Who leads and who comes along, under "Who's in it" (GitHub #30).
function CastNote({ lead, others, mode, faceOf }) {
  const first = (c) => c.name.split(' ')[0]
  const list = (cs) => (cs.length > 1 ? `${cs.slice(0, -1).map(first).join(', ')} and ${first(cs[cs.length - 1])}` : first(cs[0]))
  const faceless = others.filter((c) => !faceOf(c))
  const pictured = others.filter((c) => faceOf(c))
  return (
    <p className="dim small engine-note cast-note">
      {lead ? `${first(lead)} leads, with their trained look. ` : ''}
      {pictured.length > 0 && (mode === 'frames' || mode === 'continue' ? `${list(pictured)} ${pictured.length > 1 ? 'are' : 'is'} written as words: ${mode === 'frames' ? 'First / last frame' : 'Continue'} mode can't attach their pictures. Use References mode to keep their look. ` : `${list(pictured)} ${pictured.length > 1 ? 'come' : 'comes'} along as ${pictured.length > 1 ? 'their face pictures' : 'their face picture'}, so the shot renders in References mode. `)}
      {faceless.length > 0 && `${list(faceless)} ${faceless.length > 1 ? 'have' : 'has'} no face picture, so H3 will imagine them.`}
    </p>
  )
}
