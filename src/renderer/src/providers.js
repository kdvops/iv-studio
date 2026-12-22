// The models Create offers and the providers each one runs on (Settings → Providers). Pure data and helpers, so the
// window and the tests (test/providers.mjs) read the same list.
//
// MiniMax H3 is the default and stands on its own; every other model sits in Create's "More models" picker. A model
// offers only the routes whose provider is set up here; with none, Create shows "Add a provider" in place of the
// run button.
//
// Characters: every online model carries a person's characters the way Seedance 2.5 does (bible.js): their pictures
// (face first, then three-quarter, full body...) as references, their look in words, and each picture's job written
// into the prompt. First / last frame takes no extra pictures, so there the character is only named. A new online
// model must say characters: 'pictures' and plan them that way (service/seedance.js, service/magi.js).
import { SEEDANCE_26_ON } from '../../service/seedance.js'

// The providers people add in Settings → Providers. ready(status) says whether one is set up, from
// { account, hfPlan, hfKey, falKey, orKey } (Comfy.org account state, Higgsfield CLI status, and whether a Higgsfield,
// fal.ai or OpenRouter key is saved); known(status) is false while that one is still being read (null). mark: the
// letters on its row; runsToo: what it runs besides Create's models.
export const PROVIDERS = {
  comfy: {
    mark: 'C',
    runsToo: ['Kling', 'Veo', 'the Context IR writer'],
    name: 'Comfy account',
    short: 'Comfy credits',
    tab: 'Comfy credits',
    what: 'Your Comfy.org credits, spent by ComfyUI’s paid partner nodes.',
    ready: (s) => !!s.account?.hasKey,
    known: (s) => s.account != null
  },
  'hf-plan': {
    mark: 'H',
    name: 'Higgsfield plan',
    short: 'My Higgsfield plan',
    tab: 'Higgsfield plan',
    what: 'Your Higgsfield plan’s credits, through Higgsfield’s own CLI, signed in with your account.',
    ready: (s) => !!s.hfPlan?.signedIn,
    known: (s) => s.hfPlan != null
  },
  'hf-key': {
    mark: 'H',
    name: 'Higgsfield API key',
    short: 'Higgsfield API key',
    tab: 'Higgsfield key',
    what: 'Dollars on a pay-as-you-go Higgsfield API key (open.higgsfield.ai).',
    ready: (s) => !!s.hfKey,
    known: (s) => s.hfKey != null
  },
  // fal.ai (Matthew 2026-11-30: "FAL for images and videos as one provider"): one pay-as-you-go key for video and
  // picture models (service/fal.js)
  fal: {
    mark: 'fal',
    runsToo: ['pictures in Create'],
    name: 'fal.ai',
    short: 'fal.ai key',
    tab: 'fal.ai',
    what: 'Dollars on your own fal.ai key: video and picture models, billed by fal.',
    ready: (s) => !!s.falKey,
    known: (s) => s.falKey != null
  },
  // OpenRouter ("openrouter for AI LLMs"): the prompt writer on one key, Gemini included (GitHub #54)
  openrouter: {
    mark: 'OR',
    runsToo: ['the prompt writer: Gemini, Claude, GPT and hundreds more'],
    name: 'OpenRouter',
    short: 'OpenRouter key',
    tab: 'OpenRouter',
    what: 'Your own OpenRouter key and credits, for the prompt writer.',
    ready: (s) => !!s.orKey,
    known: (s) => s.orKey != null
  }
}
// the order Providers lists them in
export const PROVIDER_ORDER = ['comfy', 'hf-plan', 'hf-key', 'fal', 'openrouter']

// route.payer is what the service reads (Create's form.payer); a local model has no provider. Both online models run on
// either provider (Matthew, 2026-11-29): MAGI-2 and Seedance 2.5 on a Comfy account or on Higgsfield. Seedance 2.5 has
// no Higgsfield API-key route: Higgsfield's API doesn't list it (2026-11-29). Seedance 2.5 also runs on a fal.ai key
// (2026-11-30), with Draft takes like on Comfy; fal has no MAGI-2. HappyWan (Alibaba, 2026-12-07; service/happywan.js)
// runs on all three that offer it: the Higgsfield plan, a fal.ai key and a Comfy account (Higgsfield's API doesn't
// list it, 2026-12-08). Kling 4.5 (service/kling.js) and Muse Video 2 (service/muse.js), 2026-12-17: the Higgsfield plan
// or a fal.ai key (Higgsfield's API and Comfy's partner nodes don't offer them).
export const MODELS = [
  { id: 'h3', name: 'MiniMax H3', note: 'On this PC · free', good: 'Any shot, with your own characters’ faces and voices', sample: { file: 'model-h3.mp4', what: 'Two people over a letter, the camera easing in (a real H3 take on this PC).' }, local: true, characters: 'lora', routes: [] },
  {
    id: 'magi2',
    name: 'MAGI-2',
    note: '1080p with sound, 4 to 30 s',
    good: 'Long, steady story shots and dialogue',
    sample: { file: 'model-magi2.mp4', what: 'Tess rides along a harbour at golden hour (a real MAGI-2 take, 1080p).' },
    characters: 'pictures',
    routes: [
      { payer: 'plan', provider: 'hf-plan' },
      { payer: 'key', provider: 'hf-key' },
      { payer: 'comfy', provider: 'comfy' }
    ]
  },
  {
    id: 'seedance',
    // Seedance 2.6 only while it's switched on (seedance.js SEEDANCE_26_ON)
    name: SEEDANCE_26_ON ? 'Seedance 2.6' : 'Seedance 2.5',
    note: SEEDANCE_26_ON ? '2.6 up to 4K, or 2.5 with cheap drafts; up to 30 pictures, clips and sounds, 4 to 30 s' : 'Up to 30 pictures, clips and sounds, 4 to 30 s',
    good: 'Big action and many references at once',
    sample: { file: 'model-seedance.mp4', what: 'Tess runs through heavy rain into a café (a real Seedance 2.5 take, 1080p).' },
    characters: 'pictures',
    routes: [
      { payer: 'comfy', provider: 'comfy' },
      { payer: 'plan', provider: 'hf-plan' },
      { payer: 'fal', provider: 'fal' }
    ]
  },
  {
    id: 'happywan',
    name: 'HappyWan',
    note: 'Alibaba’s newest Wan: up to 45 s, 480p to 1080p, with sound',
    good: 'The longest single takes, moody light',
    sample: { file: 'model-happywan.mp4', what: 'A lighthouse keeper climbs the spiral stairs (a real HappyWan take, 720p).' },
    characters: 'pictures',
    routes: [
      { payer: 'plan', provider: 'hf-plan' },
      { payer: 'fal', provider: 'fal' },
      { payer: 'comfy', provider: 'comfy' }
    ]
  },
  {
    id: 'kling45',
    name: 'Kling 4.5',
    note: 'Cheap 480p drafts to hunt with, then 1080p; 3 to 45 s',
    good: 'Hunting many takes cheaply, then finishing the best',
    sample: { file: 'model-kling45.mp4', what: 'Tess leaps between neon rooftops in the rain (a real Kling 4.5 draft, finished at 1080p).' },
    characters: 'pictures',
    routes: [
      { payer: 'plan', provider: 'hf-plan' },
      { payer: 'fal', provider: 'fal' }
    ]
  },
  {
    id: 'muse2',
    name: 'Muse Video 2',
    note: 'Meta’s model: 720p with sound, 4 to 30 s, carries clips on and edits them',
    good: 'Carrying a clip on, with sound, and swapping people in a clip',
    sample: { file: 'model-muse2.mp4', what: 'Tess runs in from the rain and orders two coffees (a real Muse Video 2 take, carrying on the Seedance one, 720p).' },
    characters: 'pictures',
    routes: [
      { payer: 'plan', provider: 'hf-plan' },
      { payer: 'fal', provider: 'fal' }
    ]
  },
  { id: 'ltx', name: 'LTX 2.5', note: 'Quick takes with sound, good for cartoons', good: 'Fast, free cartoon takes on this PC', sample: { file: 'model-ltx.mp4', what: 'A cartoon fox hops onto a log (a real LTX 2.5 take on this PC).' }, local: true, characters: 'first-frame', routes: [] }
]

export const modelOf = (id) => MODELS.find((m) => m.id === id) || MODELS[0]
export const MORE_MODELS = MODELS.filter((m) => m.id !== 'h3')

// The routes of a model that are set up now.
export function readyRoutes(id, status = {}) {
  return modelOf(id).routes.filter((r) => PROVIDERS[r.provider]?.ready(status))
}

// Whether the model can run here at all as far as providers go (local models always can; ComfyUI being up is
// checked apart, by Setup).
export function hasRoute(id, status = {}) {
  const m = modelOf(id)
  return !!m.local || readyRoutes(id, status).length > 0
}

// The route to pay with: the one asked for when it's set up, else the first that is; null when none is.
export function pickRoute(id, status = {}, wanted = null) {
  const ready = readyRoutes(id, status)
  return ready.find((r) => r.payer === wanted) || ready[0] || null
}

// True while no route is ready yet but a provider it could use is still being read.
export function stillChecking(id, status = {}) {
  return !hasRoute(id, status) && modelOf(id).routes.some((r) => !PROVIDERS[r.provider].known(status))
}

// The providers that would let a model run, for "Add a provider" (all of them, set up or not).
export function providersFor(id) {
  return modelOf(id).routes.map((r) => ({ id: r.provider, ...PROVIDERS[r.provider] }))
}

// One line for a model's row in the More models picker.
export function routeLine(id, status = {}) {
  const m = modelOf(id)
  if (m.local) return 'Ready · on this PC, free'
  const ready = readyRoutes(id, status)
  if (stillChecking(id, status)) return 'Checking your providers…'
  if (ready.length) return `Ready · ${orList(ready.map((r) => PROVIDERS[r.provider].short))}`
  return `Add a provider · ${orList(m.routes.map((r) => PROVIDERS[r.provider].short))}`
}

// "a", "a or b", "a, b or c"
export const orList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}` : xs[0] || '')

// How a model carries the person's characters, in a few words for the picker.
export function characterLine(id) {
  const c = modelOf(id).characters
  return c === 'pictures' ? 'Carries your characters (their pictures and look)' : c === 'lora' ? 'Your characters, face and voice' : 'No characters: start from a picture of them'
}
