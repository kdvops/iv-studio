// Nano Banana 3 (Google, released 2026-12-08) as a picture model in Create's Image side, on whichever of the person's
// own providers is set up, each listed only when it is:
//   fal.ai key        fal.js FAL_FAMILIES 'fal-nano-banana-3' (google/nano-banana-3, /edit)
//   Higgsfield plan   'hf-nano-banana-3' here: the CLI's job type nano_banana_3, one job per picture, priced by the
//                     CLI's own free quote before anything starts (1.25 credits a 1K picture on 2026-12-08)
//   Comfy credits     'comfy-nano-banana-3' here: ComfyUI's GeminiNanoBanana3 partner node (ComfyUI commit 401c62f,
//                     2026-12-08; not in a tagged release yet), priced by the node's own badge and checked again by
//                     Comfy.submit (about $0.059 a 1K picture: $0.048 for the picture, $0.011 for its thinking)
// Every picture is 1K with an opaque background (the models default to "auto", which may come back see-through).
// No seed: Higgsfield's job takes none and ComfyUI's node says the model ignores it.
export const NB3 = { label: 'Nano Banana 3', maker: 'Google', maxRefs: 14 }
export const NB3_HF = 'nano_banana_3'
export const NB3_HF_CREDITS = 1.25
export const NB3_NODE = 'GeminiNanoBanana3'
export const NB3_COMFY_USD = 0.048048 + 0.010725
// the shapes all three take (IV Studio's picture shapes that are among them)
const ASPECTS = ['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16']
export const nb3Aspect = (aspect) => (ASPECTS.includes(aspect) ? aspect : '1:1')

const base = {
  maker: NB3.maker,
  maxRefs: NB3.maxRefs,
  models: [],
  loraPattern: null,
  steps: null,
  cfg: null,
  canEdit: true,
  editNote: null,
  tips: 'Write it as a description, not a list of words: what it’s for, the subject, the place, the light and the camera. Name each reference by its order. Say what you want, not what you don’t.'
}
// The Higgsfield-plan and Comfy-credits families, for images.js status(): listed only when that provider is ready.
export function nb3Families({ plan = false, comfyKey = false, comfyNode = false } = {}) {
  const out = []
  if (plan)
    out.push({ ...base, id: 'hf-nano-banana-3', label: 'Nano Banana 3', engine: 'hfplan', models: ['hf-nano-banana-3'], ready: true, missing: [], edit: true, note: 'Google’s newest picture model (December 2026) on your Higgsfield plan: up to 14 references.', licence: 'Higgsfield’s terms; paid from your Higgsfield plan credits', credits: NB3_HF_CREDITS })
  if (comfyKey)
    out.push({ ...base, id: 'comfy-nano-banana-3', label: 'Nano Banana 3', engine: 'comfyapi', models: ['comfy-nano-banana-3'], ready: comfyNode, missing: comfyNode ? [] : ['a ComfyUI with the Nano Banana 3 node (ComfyUI from 8 December 2026: update ComfyUI)'], edit: comfyNode, note: 'Google’s newest picture model (December 2026) on your Comfy credits, through ComfyUI: up to 14 references.', licence: 'Comfy.org’s terms; paid from your Comfy credits', price: NB3_COMFY_USD, about: true })
  return out
}

// The CLI's params for one picture: refs are local files (the CLI uploads them).
export function nb3CliParams({ prompt, aspect = '1:1', refs = [] }) {
  const a = ['--prompt', prompt, '--aspect-ratio', nb3Aspect(aspect), '--resolution', '1k', '--background', 'opaque', '--output-format', 'png']
  for (const f of refs) a.push('--image-references', f)
  return a
}
// What the price check sends (the CLI's quote reads no files, so references aren't uploaded for it).
export const nb3CliPriceParams = ({ aspect = '1:1' }) => ['--prompt', 'price', '--aspect-ratio', nb3Aspect(aspect), '--resolution', '1k', '--background', 'opaque']

// The ComfyUI graph for a set: one node per picture (the node makes one), each saved by its own SaveImage.
// staged: the references' ComfyUI names, in order. fill: nodeschema.js fillDefaults with the node's own definition.
export function nb3Graph({ prompt, aspect = '1:1', count = 1, staged = [], prefix, info = null, fill = (def, inputs) => inputs }) {
  const g = {}
  staged.forEach((f, i) => (g[`ref${i + 1}`] = { class_type: 'LoadImage', inputs: { image: f }, _meta: { title: `image ${i + 1}` } }))
  const n = Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
  for (let k = 1; k <= n; k++) {
    const inputs = { prompt, resolution: '1K', 'resolution.aspect_ratio': nb3Aspect(aspect), background: 'opaque', thinking_level: 'MEDIUM', seed: k, response_modalities: 'IMAGE' }
    staged.forEach((_, i) => (inputs[`images.image_${i + 1}`] = [`ref${i + 1}`, 0]))
    g[`nb${k}`] = { class_type: NB3_NODE, inputs: info?.[NB3_NODE] ? fill(info[NB3_NODE], inputs) : inputs, _meta: { title: `Nano Banana 3 picture ${k}` } }
    g[`save${k}`] = { class_type: 'SaveImage', inputs: { images: [`nb${k}`, 0], filename_prefix: `${prefix}_${k}` }, _meta: { title: 'save' } }
  }
  return g
}
