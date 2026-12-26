// What runs on IV Cloud (ivcloud.js) and what doesn't, in one place so every refusal reads the same (plan Task S3, D2).
// Runs there: shots (hunt and finish), pictures, Sequences, Keyframes and Film it. Everything that needs this PC's files,
// ComfyUI routes IV Cloud doesn't offer, or models it doesn't carry says so and names where it does run. The person's
// own LoRAs and RefMods wait for IV Cloud to take them as uploads (server Task B6). Anything else goes to IV Cloud,
// whose graph check answers for itself (graph_rejected, its problems in words: ivcloud.js).

import { castLoraNames } from './castloras.js'

export const OWN_LORAS_ON_IVCLOUD = "Your own LoRAs and RefMods don't run on IV Cloud yet. Use this PC or your own cloud."
export const COMFY_CREDITS_ON_IVCLOUD = "Comfy credits (partner nodes) don't run on IV Cloud. Use this PC or your own cloud."

// "Reframe runs on this PC’s ComfyUI or on your own cloud (RunPod, Modal), not on IV Cloud."
// plural: "Cut-outs run ..."; where: what "this PC" offers it (training runs on the PC itself, not its ComfyUI).
export function notOnIvCloudSentence(what, { plural = false, where = 'this PC’s ComfyUI' } = {}) {
  return `${what} ${plural ? 'run' : 'runs'} on ${where} or on your own cloud (RunPod, Modal), not on IV Cloud.`
}

const refuse = (message) => Object.assign(new Error(message), { code: 'ivcloud_unsupported' })

// Throws the sentence when IV Studio renders on IV Cloud; nothing changes anywhere else.
export function notOnIvCloud(comfy, what, opts) {
  if (comfy?.ivCloud) throw refuse(notOnIvCloudSentence(what, opts))
}
export function noOwnLorasOnIvCloud(comfy) {
  if (comfy?.ivCloud) throw refuse(OWN_LORAS_ON_IVCLOUD)
}
export function noComfyCreditsOnIvCloud(comfy) {
  if (comfy?.ivCloud) throw refuse(COMFY_CREDITS_ON_IVCLOUD)
}

// The person's own LoRAs and RefMods a graph loads: LoRAs IV Cloud doesn't list (listed: the names its LoRA loaders
// offer) that aren't IV Studio's own either (stock: file names from models.json, which IV Cloud answers for), and any
// RefMod. Read from LoRA loaders, Pixaroma's LoRA list (a JSON state string) and the RefMod nodes.
const LORA_LOADERS = new Set(['LoraLoader', 'LoraLoaderModelOnly'])
const NONE = new Set(['', '(none)', 'None', 'none'])
const slash = (v) => String(v).replace(/\\/g, '/')
export function ownModelsIn(graph, listed = [], stock = new Set()) {
  const have = new Set(listed.map((l) => slash(l).toLowerCase()))
  const known = (name) => have.has(slash(name).toLowerCase()) || stock.has(slash(name).split('/').pop().toLowerCase())
  const loras = []
  let refmods = false
  for (const node of Object.values(graph || {})) {
    const cls = String(node?.class_type || '')
    if (/RefMod/.test(cls)) {
      // a RefMod being made, or loaded (MiniMaxH3RefModsLoader's mod_1..mod_8)
      if (cls === 'MiniMaxH3RefModsLoader') refmods ||= Object.entries(node.inputs || {}).some(([k, v]) => /^mod_\d+$/.test(k) && typeof v === 'string' && !NONE.has(v))
      else if (!/Apply/.test(cls)) refmods = true
      continue
    }
    // several characters, each with their own LoRA (castloras.js)
    if (cls === 'IVH3Cast' || /CastCanvas/.test(cls)) loras.push(...castLoraNames(node.inputs).filter((n) => !known(n)))
    for (const [k, v] of Object.entries(node?.inputs || {})) {
      if (typeof v !== 'string') continue
      if (LORA_LOADERS.has(cls) && k === 'lora_name' && !NONE.has(v) && !known(v)) loras.push(v)
      else if (v.startsWith('{') && v.includes('"loras"')) {
        try {
          for (const l of JSON.parse(v).loras || []) if (l?.name && l.on !== false && !known(l.name)) loras.push(l.name)
        } catch {}
      }
    }
  }
  return { loras, refmods }
}
