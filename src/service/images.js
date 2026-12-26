// Create -> Image: pictures made on this PC's ComfyUI with the person's own image models. Six families,
// each built after ComfyUI's official template for it (Comfy-Org's workflow templates, 2026-10), with the
// person's checkpoint, LoRAs (model-only), size, count and seed. Generate makes pictures from a prompt; Edit
// changes reference pictures with an instruction and only lists the families that can; Reference makes a new picture
// from reference pictures in the shape and size asked for (imagerefs.js).
//
// A picture set is a ComfyUI job (a project with tool 'image'); when it finishes its pictures are copied
// into the app data's images/ folder, where the Library, the MCP server and Create's gallery find them.
import { noComfyCreditsOnIvCloud } from './ivcloudgates.js'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { comboOptions, fileBase, modelOptions, resolveModel } from './setup.js'
import { keepFiles } from './comfy.js'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { probe } from './media.js'
import { DEPTH_OUTPUTS, INPAINT_MODELS, INPAINT_WAYS, PICTURE_TOOLS, RELIGHT, depthGraph, inpaintBox, inpaintGraph, inpaintPrompt, inpaintWork, relightGraph, relightText, removeBgGraph, upscaleGraph } from './picturetools.js'
import { CODEX_MODEL, codexHome, codexImage, codexImageStatus } from './codeximages.js'
import { codexConfigured } from './harness.js'
import { FAL_FAMILIES, falDownload as fetchTo, falFamilyOf, falImagesOf, falPicturePrice, falPictureRequests } from './fal.js'
import { NB3, NB3_HF, NB3_HF_CREDITS, NB3_NODE, nb3CliParams, nb3CliPriceParams, nb3Families, nb3Graph } from './nanobanana3.js'
import { fillDefaults } from './nodeschema.js'
import { REFERENCE_FAMILIES, cardsFor, maxRefsFor, withReference } from './imagerefs.js'
import { refName, untagged } from './imagewriter.js'
import { picturePrompt, showFor, wordsFor } from './bible.js'
import { CAST_NODES, CAST_NOTES, PICTURE_CAST_MAX, namesOf, pictureCast } from './castloras.js'

// the bundled ffprobe, outside the asar in a packaged app (an upscale reads the picture's size)
const FFPROBE = ffmpegStatic.ffprobePath?.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
const FFMPEG = ffmpegStatic.ffmpegPath?.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)

// ChatGPT Images: not a ComfyUI family. The person's own Codex makes each picture with ChatGPT's image tool, on their
// ChatGPT plan (codeximages.js). It makes and edits (up to four pictures: the one to change, then references), in
// any of the shapes, about half a minute a picture. No LoRAs, seed, steps or size: ChatGPT picks those.
export const CODEX_FAMILY = {
  id: 'chatgpt',
  label: 'ChatGPT Images',
  engine: 'codex',
  maxRefs: 4,
  licence: 'OpenAI’s usage policies; made on your ChatGPT plan',
  note: 'Made by ChatGPT on your own ChatGPT plan: no ComfyUI or graphics card needed, about half a minute a picture.',
  tips: 'Write it the way you’d ask ChatGPT: the subject, the place, the light and the style, in plain sentences. It handles lettering well: put the exact words in quotes. To edit, say what to change and what to keep.'
}
const CODEX_AT_ONCE = 2
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}
// fal.ai's picture models (fal.js FAL_FAMILIES): like ChatGPT Images, no ComfyUI, LoRAs, steps or size; each picture is
// paid on the person's fal.ai key at fal's price, agreed in the window first (spend.approvedUsd). Ready when a key is
// saved (the MCP server has none, so an agent can't spend it).
// A model marked onlyWithKey (Nano Banana 3) is listed only once the key is saved.
export function falFamiliesStatus(hasKey) {
  return FAL_FAMILIES.filter((f) => hasKey || !f.onlyWithKey).map((f) => ({
    id: f.id,
    label: f.label,
    engine: 'fal',
    maker: f.maker,
    models: [f.id],
    ready: !!hasKey,
    missing: hasKey ? [] : ['a fal.ai key (Settings → Providers → + Add provider)'],
    edit: !!f.edit && !!hasKey,
    canEdit: !!f.edit,
    editNote: f.edit ? null : `${f.label} makes new pictures only.`,
    maxRefs: f.maxRefs,
    note: f.note,
    tips: f.tips,
    licence: `fal.ai’s terms; billed to your fal.ai key`,
    price: f.price,
    editPrice: f.editPrice || null,
    editPerRef: f.editPerRef || 0,
    about: !!f.about,
    loraPattern: null,
    steps: null,
    cfg: null,
    sizes: null,
    noNegative: true,
    setup: []
  }))
}
const FAL_AT_ONCE = 2

// The family as the window and agents see it: ready when Codex is installed and signed in.
export function codexFamilyStatus(st = codexImageStatus()) {
  return { ...CODEX_FAMILY, models: st.ready ? [CODEX_MODEL] : [], ready: st.ready, missing: st.missing, edit: st.ready, canEdit: true, editNote: null, loraPattern: null, steps: null, cfg: null, sizes: null, noNegative: true, setup: [] }
}

// A picture at exactly this aspect: kept when it's within 3% of it, otherwise cropped evenly from the middle.
// Always saved as PNG at out.
async function fitAspect(src, out, aspect) {
  const want = IMAGE_ASPECTS[aspect]
  const info = await probe(FFPROBE, src).catch(() => null)
  const w = info?.width
  const h = info?.height
  let vf = null
  if (want && w && h && Math.abs(w / h - want) / want > 0.03) {
    const cw = w / h > want ? Math.round(h * want) : w
    const ch = w / h > want ? h : Math.round(w / want)
    vf = `crop=${cw - (cw % 2)}:${ch - (ch % 2)}`
  }
  if (!vf && /\.png$/i.test(src)) return fs.copyFileSync(src, out)
  await new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-v', 'error', '-y', '-i', src, ...(vf ? ['-vf', vf] : []), '-frames:v', '1', out], { windowsHide: true })
    p.on('error', reject)
    p.on('close', (code) => (code === 0 && fs.existsSync(out) ? resolve() : reject(new Error('Couldn’t save the picture.'))))
  })
}

// unet: the family's checkpoints, by their folder or name in ComfyUI's diffusion_models.
// te / vae: the text encoder and VAE the official template uses, then compatible ones, first found wins.
// steps / cfg: the template's settings; base (undistilled) checkpoints get their own.
// loras: how the family's LoRAs are named (their folder or file), for the LoRA picker.
export const IMAGE_FAMILIES = [
  {
    id: 'flux2',
    label: 'Flux.2 Klein 9B',
    unet: /^flux ?2[\\/]|flux[.-]?2[-_ ]klein/i,
    te: { type: 'flux2', files: ['qwen_3_8b.safetensors', 'qwen_3_8b_fp8mixed.safetensors'] },
    vae: ['flux2-vae.safetensors', 'full_encoder_small_decoder.safetensors'],
    steps: 4,
    cfg: 1,
    base: { match: /base/i, steps: 20, cfg: 5 },
    edit: true,
    loras: /flux ?2|klein|klien/i,
    licence: 'FLUX Non-Commercial License (9B)',
    note: 'Fast, and edits with several reference pictures.'
  },
  {
    id: 'flux3',
    label: 'Flux 3 Klein',
    unet: /^flux ?3[\\/]|flux3[-_]image[-_]klein/i,
    te: { type: 'flux3', files: ['qwen3vl_4b_int8_convrot.safetensors', 'qwen3vl_4b_fp8_scaled.safetensors'] },
    vae: ['flux2-vae.safetensors'],
    steps: 15,
    cfg: 1,
    sampler: 'er_sde',
    editSteps: 16,
    edit: true,
    loras: /flux ?3|flux3/i,
    licence: 'FLUX Kommunity License',
    note: 'A newer open model; edits keep what you don’t mention.'
  },
  {
    id: 'krea2',
    label: 'Krea 2',
    unet: /^krea ?2[\\/]|krea2/i,
    te: { type: 'krea2', files: ['qwen3vl_4b_fp8_scaled.safetensors', 'qwen3vl_4b_int8_convrot.safetensors'] },
    vae: ['qwen_image_vae.safetensors'],
    steps: 8,
    cfg: 1,
    base: { match: /^(?!.*turbo)/i, steps: 20, cfg: 3 },
    edit: 'lora', // with the Krea 2 Identity Edit LoRA and the comfyui-krea2edit nodes
    editLora: /identity[_ -]?edit/i,
    loras: /krea/i,
    licence: 'Krea 2 licence (see its model page)',
    note: 'Aesthetic, photographic looks, and many fine-tunes.'
  },
  {
    id: 'moss',
    label: 'Moss',
    unet: /^moss[\\/]|moss[_-]image/i,
    te: { type: 'moss_image', files: ['qwen3.5_9b_w4a8_gptq.safetensors', 'qwen3.5_9b_uncensored_int8_convrot.safetensors', 'qwen3.5_9b_int8_convrot.safetensors'] },
    vae: ['flux2-vae_small.safetensors', 'flux2-vae.safetensors'],
    steps: 25,
    cfg: 2.5,
    sampler: 'er_sde',
    negative: 'worst quality, bad anatomy, watermark, jpeg artifact',
    edit: false,
    noEdit: 'Moss edits through an edit LoRA that needs a newer ComfyUI.',
    loras: /moss/i,
    licence: 'Apache-2.0',
    note: 'Reads a full scene description, and spells out text well.'
  },
  {
    id: 'qwen21',
    label: 'Qwen Image 2.1',
    unet: /qwen[-_ ]image[-_ ]2\.1/i,
    // only ComfyUI's own Qwen3-VL 8B: a file called qwen3vl_8b_int8_uncensored that goes round is really the 4B (2560
    // wide), and Qwen Image 2.1 then fails in the sampler (GitHub #46)
    te: { type: 'qwen_image', files: ['qwen3vl_8b_int8_convrot.safetensors'] },
    vae: ['qwen_image_2.1_vae_bf16.safetensors'],
    steps: 25,
    cfg: 1,
    edit: true,
    // a storyboard sketch at 0.5 MP in 9:16 came out as two stacked panels (GitHub #114): it's made around 1 to 2 MP
    sketchMp: 1,
    loras: /qwen[ _-]?(image[ _-]?)?2\.1|qwen 2\.1/i,
    licence: 'Qwen Research License (non-commercial use only)',
    note: 'Strong at text in pictures; edits with up to three references.'
  },
  {
    id: 'zimage',
    label: 'Z-Image Turbo',
    unet: /z[-_ ]?image/i,
    te: { type: 'lumina2', files: ['qwen_3_4b_fp8_mixed.safetensors', 'qwen_3_4b.safetensors', 'qwen_3_4b_bf16.safetensors'] },
    vae: ['ae.safetensors', 'Z-ImageVAE.safetensors'],
    steps: 8,
    cfg: 1,
    sampler: 'res_multistep',
    edit: false,
    noEdit: 'Z-Image Turbo makes pictures from a prompt only.',
    loras: /z[-_ ]?image|\bzit\b/i,
    licence: 'Apache-2.0',
    note: 'Very fast photographic pictures.'
  },
  {
    // one file holds the model, text encoders and VAE (CheckpointLoaderSimple), as ComfyUI's SDXL template loads it;
    // any SDXL fine-tune in ComfyUI's checkpoints folder counts
    id: 'sdxl',
    label: 'SDXL',
    unet: /(?!)/,
    checkpoint: /sdxl|sd_xl|[-_ ]xl[-_ .]|xl[-_]?v?\d|\bxl\b|pony|illustrious|noobai|juggernaut|realvis|dreamshaper/i,
    steps: 30,
    cfg: 6,
    sampler: 'dpmpp_2m',
    scheduler: 'karras',
    negative: 'blurry, low quality, worst quality, watermark, text, deformed hands',
    edit: false,
    noEdit: 'SDXL makes pictures from a prompt. To change a picture, use Flux or Qwen Image.',
    loras: /sdxl|\bxl\b|[-_]xl[-_.]|pony|illustrious|noob/i,
    licence: 'CreativeML Open RAIL++-M (SDXL base); fine-tunes have their own',
    note: 'The classic: thousands of fine-tunes and LoRAs on Civitai.'
  },
  {
    // MiniMax-H3-Image, after ComfyUI's two templates (image_minimax_h3_image_t2i and _edit, 2026-11-10): one checkpoint
    // that makes pictures and edits with up to 16 reference pictures, distilled to 6 steps with no CFG, at 4 to 16 MP
    // (it's weak below 4). Its text encoder is H3's own Qwen3-VL 32B, unchanged, so any H3 text encoder works.
    id: 'h3image',
    label: 'MiniMax H3 Image',
    unet: /minimax[_ -]?h3[_ -]?image/i,
    te: { type: 'minimax', files: ['qwen3vl_32b_minimax_h3_int8_convrot.safetensors', 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors', 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', 'qwen3vl_32b_minimax_h3_bf16.safetensors'] },
    vae: ['minimax_h3_image_vae_fp16.safetensors'],
    steps: 6,
    cfg: 1,
    sampler: 'euler',
    edit: true,
    maxRefs: 16,
    node: 'MiniMaxH3ImageConditioning',
    sizes: [4, 8, 16],
    defaultMp: 4,
    noNegative: true,
    loras: /minimax ?h3[ _-]?image|h3[ _-]?image/i,
    licence: 'MiniMax-H3-Image Community License',
    note: 'Big, detailed pictures (up to 16 MP) that follow long descriptions closely; edits with up to 16 pictures. Needs a lot of memory at 16 MP. Edits with the int8 download come out heavily over-sharpened, even in ComfyUI’s own template; new pictures are clean.',
    // MiniMax's own prompt guide (skills/h3-image-prompt-writing), in short, for whoever writes the prompt
    tips: 'Describe the finished picture in plain English, around one clear focus: what is in it, where things are (left/right, front/back), light, style and medium. Keep every name, count and detail asked for. Put any words that should appear in the picture in quotes, exactly as written. For an edit, call the pictures <Picture 1>, <Picture 2> in the order given, say what stays (for example "<Picture 1> is fully preserved."), then describe the finished result rather than giving an order. No negative prompt.'
  },
  {
    // a frame from a very short MiniMax H3 render (text mode, as a shot's first pass): pictures in the look of your H3
    // shots, with your H3 character LoRAs. Its text encoder and VAE are H3's own (Setup); the DMAD 4-step LoRA keeps
    // it at 8 steps.
    id: 'h3',
    label: 'MiniMax H3 (a still)',
    unet: /fl2va/i,
    te: { type: 'minimax', files: ['qwen3vl_32b_minimax_h3_int4_convrot.safetensors', 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors', 'qwen3vl_32b_minimax_h3_bf16.safetensors'] },
    vae: ['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_video_vae_fp16.safetensors'],
    turbo: /DMAD.*4step/i,
    steps: 8,
    cfg: 1,
    sampler: 'er_sde',
    scheduler: 'beta',
    frames: 22,
    edit: false,
    noEdit: 'An H3 still comes from a prompt, with your H3 character LoRAs.',
    loras: /minimax ?h3|\bh3\b|t3ss4|tess|theo/i,
    licence: 'MiniMax H3 Community License (excludes the EU, UK, South Korea and USA)',
    note: 'A frame of a very short H3 render: the look and characters of your H3 shots. Slower than the picture models.'
  }
]

export const IMAGE_ASPECTS = { '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '21:9': 21 / 9 }
export const IMAGE_DEFAULTS = { aspect: '1:1', megapixels: 1, count: 1 }

const now = () => new Date().toISOString()
const slug = (s) => String(s || 'image').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'image'
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2))
}
const DONE = ['success', 'error', 'cancelled']

// Where a mask is painted: the picture's size as ComfyUI opens it (a phone photo turned upright, as the window paints
// it), and the white part's edges there.
export async function paintedPart(mask, image) {
  const [m, i] = await Promise.all([probe(FFPROBE, mask), probe(FFPROBE, image)])
  if (!m?.width || !i?.width) throw new Error('That picture or its mask couldn’t be read.')
  const turned = m.width === i.height && m.height === i.width
  const size = turned ? { width: i.height, height: i.width } : { width: i.width, height: i.height }
  const grey = await new Promise((resolve, reject) => {
    const parts = []
    const p = spawn(FFMPEG, ['-v', 'error', '-i', mask, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true })
    p.stdout.on('data', (d) => parts.push(d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(parts)) : reject(new Error('The mask couldn’t be read.'))))
  })
  let [x0, y0, x1, y1] = [m.width, m.height, -1, -1]
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++)
      if (grey[y * m.width + x] > 127) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) throw new Error('Paint over the part to change first.')
  const [kx, ky] = [size.width / m.width, size.height / m.height]
  return { size, part: { x0: x0 * kx, y0: y0 * ky, x1: (x1 + 1) * kx, y1: (y1 + 1) * ky } }
}

// Width and height for an aspect at about this many megapixels, on a 32-pixel grid every family accepts. Most
// families stop at 4 MP; MiniMax H3 Image works best at 16 (its own table: 4096x4096, 5472x3072, 6272x2688...).
export function imageSize(aspect, megapixels) {
  const ar = IMAGE_ASPECTS[aspect] || 1
  const px = Math.max(0.25, Math.min(20, Number(megapixels) || 1)) * 1024 * 1024
  const w = Math.round(Math.sqrt(px * ar) / 32) * 32
  const h = Math.round(Math.sqrt(px / ar) / 32) * 32
  return { width: w, height: h }
}

// The family a checkpoint belongs to, by its name.
export const familyOfModel = (unet) => IMAGE_FAMILIES.find((f) => f.unet.test(unet)) || IMAGE_FAMILIES.find((f) => f.checkpoint?.test(unet)) || null

// The sampler and scheduler a family runs on when the person doesn't pick one (More → Sampler, Scheduler). Flux.2's
// own schedule is Flux2Scheduler (it shifts by the picture's size), so it has no named scheduler.
export const familySampler = (f) => f?.sampler || 'euler'
export const familyScheduler = (f) => (f?.id === 'flux2' ? null : f?.scheduler || 'simple')

// Builds the API graph. refs: picture names already in ComfyUI's input folder (Edit). sampler / scheduler: the
// person's pick from ComfyUI's lists, or null for the family's own.
export function imageGraph({ family, mode = 'generate', unet, te, vae, loras = [], prompt, negative = '', width, height, count = 1, seed, steps, cfg, refs = [], megapixels = 1, editLora = null, turbo = null, prefix, keepAspect = false, sampler: pickedSampler = null, scheduler: pickedScheduler = null, cast = null }) {
  const f = IMAGE_FAMILIES.find((x) => x.id === family)
  // Reference (imagerefs.js): a new picture from every picture, at width x height whatever picture 1's shape: the
  // edit graph with keepAspect, and Krea 2's two-picture form
  const reference = mode === 'reference'
  if (reference) [mode, keepAspect] = ['edit', true]
  const sampler = pickedSampler || familySampler(f)
  const scheduler = pickedScheduler || familyScheduler(f)
  const g = {}
  let n = 0
  const add = (class_type, inputs) => ((g[String(++n)] = { class_type, inputs }), String(n))
  if (family === 'sdxl') {
    // ComfyUI's SDXL template: the checkpoint, LoRAs on model and text encoder, KSampler, decode
    const ckpt = add('CheckpointLoaderSimple', { ckpt_name: unet })
    let model = [ckpt, 0]
    let clip = [ckpt, 1]
    for (const l of loras) {
      const node = add('LoraLoader', { model, clip, lora_name: l.name, strength_model: Number(l.strength ?? 1), strength_clip: Number(l.strength ?? 1) })
      model = [node, 0]
      clip = [node, 1]
    }
    const pos = [add('CLIPTextEncode', { clip, text: prompt }), 0]
    const neg = [add('CLIPTextEncode', { clip, text: negative || f.negative }), 0]
    const latent = [add('EmptyLatentImage', { width, height, batch_size: Math.max(1, Math.min(4, Math.round(count))) }), 0]
    const out = [add('KSampler', { model, seed, steps, cfg, sampler_name: sampler, scheduler, denoise: 1, positive: pos, negative: neg, latent_image: latent }), 0]
    // the checkpoint's own VAE, or one picked in More → VAE (SDXL's text encoders live inside the checkpoint)
    const decoder = vae ? [add('VAELoader', { vae_name: vae }), 0] : [ckpt, 2]
    add('SaveImage', { images: [add('VAEDecode', { samples: out, vae: decoder }), 0], filename_prefix: prefix })
    return g
  }
  if (family === 'h3') {
    // IV Studio's text-mode shot, cut short: H3 conditioning and its audio+video latent, the turbo LoRA and the
    // person's LoRAs, er_sde on a beta schedule; one frame from the middle of each take is kept
    let model = [add('UNETLoader', { unet_name: unet, weight_dtype: 'default' }), 0]
    for (const l of [...(turbo ? [{ name: turbo, strength: 1 }] : []), ...loras]) model = [add('LoraLoaderModelOnly', { model, lora_name: l.name, strength_model: Number(l.strength ?? 1) }), 0]
    const clip = [add('CLIPLoader', { clip_name: te, type: f.te.type, device: 'default' }), 0]
    const vaeOut = [add('VAELoader', { vae_name: vae }), 0]
    const cond = add('MiniMaxH3ImageToVideo', { clip, vae: vaeOut, prompt, width, height, length: f.frames })
    const guider = [add('BasicGuider', { model, conditioning: [cond, 0] }), 0]
    const samplerNode = [add('KSamplerSelect', { sampler_name: sampler }), 0]
    const sigmas = [add('BasicScheduler', { model, scheduler, steps, denoise: 1 }), 0]
    for (let i = 0; i < Math.max(1, Math.min(4, Math.round(count))); i++) {
      const out = add('SamplerCustomAdvanced', { noise: [add('RandomNoise', { noise_seed: seed + i * 1000 }), 0], guider, sampler: samplerNode, sigmas, latent_image: [cond, 1] })
      const video = [add('LTXVSeparateAVLatent', { av_latent: [out, 0] }), 0]
      const frames = [add('VAEDecode', { samples: video, vae: vaeOut }), 0]
      add('SaveImage', { images: [add('ImageFromBatch', { image: frames, batch_index: Math.floor(f.frames / 2), length: 1 }), 0], filename_prefix: prefix })
    }
    return g
  }
  const unetNode = add('UNETLoader', { unet_name: unet, weight_dtype: 'default' })
  let model = [unetNode, 0]
  // Krea 2 edits through its identity edit LoRA, first in the chain
  for (const l of [...(mode === 'edit' && editLora ? [{ name: editLora, strength: 1 }] : []), ...loras]) model = [add('LoraLoaderModelOnly', { model, lora_name: l.name, strength_model: Number(l.strength ?? 1) }), 0]
  const clip = [add('CLIPLoader', { clip_name: te, type: f.te.type, device: 'default' }), 0]
  const vaeOut = [add('VAELoader', { vae_name: vae }), 0]
  const batch = Math.max(1, Math.min(4, Math.round(count)))
  const encode = (text) => [add('CLIPTextEncode', { clip, text }), 0]
  const ksample = (m, pos, neg, latent, stepsN = steps) => [add('KSampler', { model: m, seed, steps: stepsN, cfg, sampler_name: sampler, scheduler, denoise: 1, positive: pos, negative: neg, latent_image: latent }), 0]
  const save = (samples) => add('SaveImage', { images: [add('VAEDecode', { samples, vae: vaeOut }), 0], filename_prefix: prefix })
  const negOf = (pos) => (cfg > 1 ? encode(negative || f.negative || '') : [add('ConditioningZeroOut', { conditioning: pos }), 0])
  const loadRefs = () => refs.map((name) => [add('LoadImage', { image: name }), 0])
  const sized = (img) => [add('ImageScaleToTotalPixels', { image: img, upscale_method: 'lanczos', megapixels, resolution_steps: 16 }), 0]
  const repeat = (latent) => (batch > 1 ? [add('RepeatLatentBatch', { samples: latent, amount: batch }), 0] : latent)

  // several characters, each with their own LoRA on their own body (castloras.js pictureCast): Cast Canvas gives the
  // model, both conditionings and the latent; the person's other LoRAs are already on the model, for the whole picture
  if (cast && CAST_NODES[family]) {
    const canvas = add(CAST_NODES[family], {
      model,
      clip,
      width: Math.round(width / 16) * 16,
      height: Math.round(height / 16) * 16,
      scene: cast.scene,
      negative: negative || f.negative || '',
      separation: 1,
      ...(family === 'krea2' ? { plan_steps: 2, placement: 0.5, prompt_style: 'words' } : {}),
      softness: 0,
      batch_size: 1,
      follow_bodies: true,
      scan_step: 2,
      draft: true,
      segmenter: 'SAM 3.1',
      canvas: cast.canvas
    })
    // it finds the bodies in one picture at a time, so several pictures are separate samplers, each on its own seed
    for (let i = 0; i < batch; i++) save([add('KSampler', { model: [canvas, 0], seed: seed + i * 1000, steps, cfg, sampler_name: sampler, scheduler, denoise: 1, positive: [canvas, 1], negative: [canvas, 2], latent_image: [canvas, 3] }), 0])
    return g
  }

  if (family === 'flux2') {
    let pos = encode(prompt)
    let neg = cfg > 1 ? encode(negative) : [add('ConditioningZeroOut', { conditioning: pos }), 0]
    let w = width
    let h = height
    if (mode === 'edit') {
      const imgs = loadRefs().map(sized)
      // an edit takes its first picture's size, unless keepAspect asks for width x height (a film's frame)
      if (!keepAspect) {
        const size = add('GetImageSize', { image: imgs[0] })
        ;[w, h] = [[size, 0], [size, 1]]
      }
      for (const img of imgs) {
        const lat = [add('VAEEncode', { pixels: img, vae: vaeOut }), 0]
        pos = [add('ReferenceLatent', { conditioning: pos, latent: lat }), 0]
        neg = [add('ReferenceLatent', { conditioning: neg, latent: lat }), 0]
      }
    }
    const guider = [add('CFGGuider', { model, positive: pos, negative: neg, cfg }), 0]
    const out = add('SamplerCustomAdvanced', {
      noise: [add('RandomNoise', { noise_seed: seed }), 0],
      guider,
      sampler: [add('KSamplerSelect', { sampler_name: sampler }), 0],
      // Flux.2's own schedule, unless the person picked one
      sigmas: scheduler ? [add('BasicScheduler', { model, scheduler, steps, denoise: 1 }), 0] : [add('Flux2Scheduler', { steps, width: w, height: h }), 0],
      latent_image: [add('EmptyFlux2LatentImage', { width: w, height: h, batch_size: batch }), 0]
    })
    save([out, 0])
  } else if (family === 'flux3') {
    const pos = encode(prompt)
    const neg = [add('ConditioningZeroOut', { conditioning: pos }), 0]
    if (mode === 'edit') {
      const inputs = { positive: pos, negative: neg, vae: vaeOut, resolution: 'resize', 'resolution.megapixels': megapixels }
      loadRefs().forEach((img, i) => (inputs[`images.image${i}`] = img))
      const ref = add('ReferenceMultiLatent', inputs)
      const latent = keepAspect ? [add('EmptyFlux2LatentImage', { width, height, batch_size: batch }), 0] : repeat([ref, 2])
      save(ksample(model, [ref, 0], [ref, 1], latent, f.editSteps))
    } else save(ksample(model, pos, neg, [add('EmptyFlux2LatentImage', { width, height, batch_size: batch }), 0]))
  } else if (family === 'krea2') {
    if (mode === 'edit') {
      // Reference: the chosen size, and up to two pictures (the node pack's two-input form: the place on the main
      // inputs, the person on the _b ones); its fit mode fits each picture to the size (comfyui-krea2edit README)
      const [img, imgB] = loadRefs()
        .slice(0, reference ? 2 : 1)
        .map(sized)
      const size = reference ? null : add('GetImageSize', { image: img })
      const target = [add('EmptySD3LatentImage', reference ? { width, height, batch_size: 1 } : { width: [size, 0], height: [size, 1], batch_size: 1 }), 0]
      const second = imgB ? { source_latent_b: [add('VAEEncode', { pixels: imgB, vae: vaeOut }), 0], source_image_b: imgB } : {}
      const patched = [add('Krea2EditModelPatch', { model, source_latent: [add('VAEEncode', { pixels: img, vae: vaeOut }), 0], ...second, vae: vaeOut, source_image: img, target_latent: target, ref_boost: 1, ref_boost_a: 1, fit_mode: 'fit' }), 0]
      const pos = [add('Krea2EditGroundedEncode', { clip, prompt, image: img, ...(imgB ? { image_b: imgB } : {}), grounding_px: 1024, system_prompt: '' }), 0]
      const neg = [add('Krea2EditGroundedEncode', { clip, prompt: negative || '', image: img, ...(imgB ? { image_b: imgB } : {}), grounding_px: 1024, system_prompt: '' }), 0]
      save(ksample(patched, pos, neg, repeat(target)))
    } else {
      const pos = encode(prompt)
      save(ksample(model, pos, negOf(pos), [add('EmptyLatentImage', { width, height, batch_size: batch }), 0]))
    }
  } else if (family === 'moss') {
    const pos = encode(prompt)
    save(ksample(model, pos, encode(negative || f.negative), [add('EmptyFlux2LatentImage', { width, height, batch_size: batch }), 0]))
  } else if (family === 'qwen21') {
    const cached = [add('QwenImage21Cache', { model, device: 'auto', dtype: 'default' }), 0]
    const inputs = { clip, prompt, negative_prompt: negative || '', resolution: Math.round((Math.sqrt(megapixels) * 1024) / 32) * 32 }
    if (mode === 'edit') {
      inputs.vae = vaeOut
      loadRefs().forEach((img, i) => (inputs[`images.image_${i + 1}`] = img))
    }
    const enc = add('TextEncodeQwenImage21', inputs)
    // an edit's latent comes from the encoder in its first picture's shape; keepAspect (a film's sketch, GitHub #56)
    // asks for width x height instead, so a portrait face first doesn't make a 16:9 film's sketch portrait
    const latent = mode === 'edit' && !keepAspect ? repeat([enc, 2]) : [add('EmptyLatentImage', { width, height, batch_size: batch }), 0]
    save(ksample(cached, [enc, 0], [enc, 1], latent))
  } else if (family === 'h3image') {
    // ComfyUI's MiniMax-H3-Image templates: H3 Image conditioning (the prompt, the size and, for an edit, the
    // reference pictures as <Picture 1>, <Picture 2>...) gives the conditioning and the empty latent; no CFG, so the
    // negative is zeroed; 6 steps of euler. An edit's pictures are scaled to the size asked for (it's weak below 4 MP),
    // on a 32-pixel grid, and the result takes the first picture's shape.
    const inputs = { clip, vae: vaeOut, prompt, width, height }
    if (mode === 'edit') {
      const imgs = loadRefs().map((img) => [add('ImageScaleToTotalPixels', { image: img, upscale_method: 'area', megapixels, resolution_steps: 32 }), 0])
      imgs.forEach((img, i) => (inputs[`images.image_${i + 1}`] = img))
      if (!keepAspect) {
        const size = add('GetImageSize', { image: imgs[0] })
        ;[inputs.width, inputs.height] = [[size, 0], [size, 1]]
      }
    }
    const cond = add('MiniMaxH3ImageConditioning', inputs)
    const neg = [add('ConditioningZeroOut', { conditioning: [cond, 0] }), 0]
    // H3 Image's sampler takes one picture at a time ("MiniMax H3 supports batch size 1", GitHub #39), so several
    // pictures are separate samplers on the same conditioning, each on its own seed (seed, seed + 1000, ...)
    for (let i = 0; i < batch; i++) {
      const out = [add('KSampler', { model, seed: seed + i * 1000, steps, cfg, sampler_name: sampler, scheduler, denoise: 1, positive: [cond, 0], negative: neg, latent_image: [cond, 1] }), 0]
      save(out)
    }
  } else if (family === 'zimage') {
    const shifted = [add('ModelSamplingAuraFlow', { model, shift: 3 }), 0]
    const pos = encode(prompt)
    save(ksample(shifted, pos, negOf(pos), [add('EmptySD3LatentImage', { width, height, batch_size: batch }), 0]))
  } else throw new Error(`Unknown image family "${family}".`)
  return g
}

// Can this ComfyUI put several characters in one picture, each with their own LoRA: { ready, max, need: what's missing }
export function castStatus(info, family, checkpoints = []) {
  const need = [...(info[CAST_NODES[family]] ? [] : ['the Cast Canvas nodes (ComfyUI-AusBoss)']), ...(checkpoints.some((c) => /^sam3/i.test(fileBase(c))) ? [] : ['SAM 3.1'])]
  return { ready: !need.length, max: PICTURE_CAST_MAX, need }
}

export class Images {
  constructor({ studio, dataDir }) {
    this.studio = studio
    this.dir = path.join(dataDir, 'images')
  }

  file = () => path.join(this.dir, 'images.json')
  all = () => readJson(this.file(), [])
  saveAll = (list) => writeJson(this.file(), list)

  // What each family can do on this ComfyUI: its checkpoints, the text encoder and VAE found for it, what's
  // missing, and whether it can edit.
  async status() {
    // the person's own cloud (Modal, RunPod) answers from its saved lists plus the models it can download (one pinned
    // model per family, cloud.json); Comfy Cloud has its own, read like this PC's
    // ChatGPT Images needs Codex, not ComfyUI, so it's listed (and ready) whether or not ComfyUI answers
    const codex = codexFamilyStatus()
    // falReady: IV Studio's chat, where the fal.ai key is saved but only lent for an Allowed step (server.js)
    const fal = falFamiliesStatus(!!(this.studio.falReady ? this.studio.falReady() : this.studio.falKey?.()))
    let info
    try {
      info = await this.studio.comfy.objectInfo()
    } catch (err) {
      return { error: codex.ready || fal.some((f) => f.ready) ? null : err.message, comfyError: err.message, families: [...IMAGE_FAMILIES.map((f) => ({ ...strip(f), ready: false, models: [], missing: ['ComfyUI (it isn’t answering)'], setup: [] })), codex, ...fal, ...this.nb3(null)].map(withReference), aspects: Object.keys(IMAGE_ASPECTS), defaults: IMAGE_DEFAULTS, remote: !!this.studio.comfy?.remote }
    }
    const unets = comboOptions(info, 'UNETLoader', 'unet_name') || []
    const clips = comboOptions(info, 'CLIPLoader', 'clip_name') || []
    const vaes = comboOptions(info, 'VAELoader', 'vae_name') || []
    const loras = comboOptions(info, 'LoraLoaderModelOnly', 'lora_name') || []
    const types = comboOptions(info, 'CLIPLoader', 'type') || []
    const pick = (opts, names) => names.map((n) => opts.find((o) => o.split(/[\\/]/).pop() === n)).find(Boolean) || null
    const checkpoints = comboOptions(info, 'CheckpointLoaderSimple', 'ckpt_name') || []
    // a family's own text encoder and VAE as a render really gets them: the version Settings → Setup chose, which
    // Comfy.submit would swap in anyway (so More can name the file that's used)
    const files = (await this.studio.comfy.filesFor?.().catch(() => null)) || {}
    const actual = (opts, n) => {
      const to = n && (files[n] ?? files[fileBase(n)])
      return to ? opts.find((o) => fileBase(o) === fileBase(to)) || n : n
    }
    const families = IMAGE_FAMILIES.map((f) => {
      if (f.checkpoint) {
        // SDXL-type: the checkpoint is the whole model
        const models = checkpoints.filter((c) => f.checkpoint.test(c.split(/[\\/]/).pop()))
        // its VAE is the checkpoint's own unless one is picked; the text encoders can't be changed
        return { ...strip(f), models, te: null, vae: null, fits: { textEncoders: [], vaes: vaes.filter((o) => /sdxl/i.test(fileBase(o))) }, editLora: null, ready: models.length > 0, missing: [], edit: false, editNote: f.noEdit }
      }
      const models = unets.filter((u) => f.unet.test(u) && familyOfModel(u)?.id === f.id)
      const te = actual(clips, pick(clips, f.te.files))
      const vae = actual(vaes, pick(vaes, f.vae))
      // the text encoders and VAEs made for this family (its own and the compatible ones), listed first in More
      const fits = { textEncoders: clips.filter((o) => f.te.files.includes(fileBase(o))), vaes: vaes.filter((o) => f.vae.includes(fileBase(o))) }
      const missing = [...(te ? [] : [`text encoder ${f.te.files[0]}`]), ...(vae ? [] : [`VAE ${f.vae[0]}`]), ...(types.includes(f.te.type) ? [] : [`ComfyUI support for ${f.label} (update ComfyUI)`])]
      let edit = f.edit === true
      let editNote = f.noEdit || null
      let editLora = null
      if (f.edit === 'lora') {
        editLora = loras.find((l) => f.editLora.test(l)) || null
        const nodes = ['Krea2EditModelPatch', 'Krea2EditGroundedEncode'].every((c) => info[c])
        edit = !!editLora && nodes
        editNote = edit ? null : !nodes ? 'Krea 2 edits need the comfyui-krea2edit nodes.' : 'Krea 2 edits need the Krea 2 Identity Edit LoRA (krea2_identity_edit) in ComfyUI’s loras folder.'
      }
      if (f.id === 'flux3' && !info.ReferenceMultiLatent) [edit, editNote] = [false, 'Flux 3 Klein edits need a newer ComfyUI.']
      // a family built on a node newer than this ComfyUI (MiniMax H3 Image, 2026-11-10)
      if (f.node && !info[f.node]) missing.push(`ComfyUI's ${f.label} support (update ComfyUI)`)
      // H3 stills need H3's turbo LoRA and ComfyUI's own H3 nodes
      let turbo = null
      if (f.turbo) {
        turbo = loras.find((l) => f.turbo.test(l.split(/[\\/]/).pop())) || null
        if (!turbo) missing.push('the DMAD 4-step turbo LoRA (Settings → Setup)')
        if (!info.MiniMaxH3ImageToVideo || !info.LTXVSeparateAVLatent) missing.push('ComfyUI’s MiniMax H3 nodes (update ComfyUI)')
      }
      // several characters, each with their own LoRA (castloras.js): Cast Canvas, and SAM 3.1 to find each body
      const cast = CAST_NODES[f.id] ? { cast: castStatus(info, f.id, checkpoints) } : {}
      return { ...strip(f), ...cast, models, te, vae, fits, editLora, turbo, ready: models.length > 0 && !missing.length, missing, edit: edit && models.length > 0 && !missing.length, canEdit: f.edit !== false, editNote }
    })
    // what each family downloads from Settings → Setup (models.json pictureFamilies), and which of those files this
    // ComfyUI already has, so a family that isn't set up can say what it needs and get it in one click (GitHub #22)
    const manifest = this.studio.manifest?.models || []
    for (const f of families) {
      f.setup = manifest
        .filter((m) => m.pictureFamilies?.includes(f.id))
        .map((m) => ({ id: m.id, label: m.label, size: m.size || 0, present: !!resolveModel(m, modelOptions(info, m) || [])?.file, gated: m.gated || null }))
    }
    // the samplers and schedulers this ComfyUI offers (More → Sampler, Scheduler)
    const samplers = comboOptions(info, 'KSampler', 'sampler_name') || []
    const schedulers = comboOptions(info, 'KSampler', 'scheduler') || []
    // and every text encoder and VAE it can load (More → Text encoder, VAE)
    return { families: [...families, codex, ...fal, ...this.nb3(info)].map(withReference), aspects: Object.keys(IMAGE_ASPECTS), defaults: IMAGE_DEFAULTS, samplers, schedulers, textEncoders: clips, vaes, remote: !!this.studio.comfy?.remote }
  }

  // Queues a set of pictures. request: { mode: generate|edit, model (a checkpoint), prompt, negative, loras
  // [{name, strength}], aspect, megapixels, count 1-4, seed, steps, cfg, refs [local picture paths] (Edit), name,
  // tag (keeps the set out of the gallery), keepAspect (an edit comes out at aspect, not its picture's shape;
  // Flux.2, Flux 3, H3 Image and Qwen Image 2.1), sampler / scheduler (one of this ComfyUI's, or leave out for the
  // family's own), textEncoder / vae (files this ComfyUI lists, or leave out for the family's own; SDXL takes a VAE
  // only) }. mode reference: a new picture from refs (every one a reference) at aspect and megapixels, whatever the
  // first picture's shape (imagerefs.js); cards: what each reference is, in order (a role word such as 'place', or
  // { name, role, does }), kept on the set. character: a character's id; the model loads that character's own LoRAs
  // for it (bible.js models.<family>) and {char} in the prompt becomes them. Without a LoRA a model that can make a
  // picture from references is shown their face picture (a Generate becomes a Reference), else it reads their look
  // in words. The set keeps characterNote saying how they were shown.
  async create({ mode = 'generate', model, prompt = '', negative = '', loras = [], aspect = IMAGE_DEFAULTS.aspect, megapixels = IMAGE_DEFAULTS.megapixels, count = IMAGE_DEFAULTS.count, seed = null, steps = null, cfg = null, sampler = null, scheduler = null, textEncoder = null, vae = null, refs = [], cards = null, name, tag = null, keepAspect = false, spend = null, character = null, with: also = [], boxes = null } = {}) {
    let text = String(prompt || '').trim()
    if (!text) throw new Error(mode === 'edit' ? 'Say what to change in the picture.' : mode === 'reference' ? 'Describe the new picture first.' : 'Describe the picture first.')
    const who = character && character !== 'none' ? this.studio.characters().find((c) => c.id === character) : null
    if (character && character !== 'none' && !who) throw new Error(`No character "${character}". Pick one from list_characters.`)
    // more characters in the picture with that one: Krea 2 and Moss, each with their own LoRA (castloras.js)
    const together = [...new Set([character, ...(also || [])].filter((id) => id && id !== 'none'))].map((id) => {
      const c = this.studio.characters().find((x) => x.id === id)
      if (!c) throw new Error(`No character "${id}". Pick one from list_characters.`)
      return c
    })
    let kept = cardsFor(refs, cards || [])
    let keptCards = kept.some(Boolean) ? { cards: kept } : {}
    // cloud picture models take no LoRAs: the character comes in by name and their look in words
    const cloud = model === CODEX_MODEL || model === CODEX_FAMILY.id || falFamilyOf(model) || model === 'hf-nano-banana-3' || model === 'comfy-nano-banana-3'
    if (together.length > 1 && cloud) throw new Error('Several characters with their own LoRAs work on Krea 2 and Moss. Pick one of those, or one character.')
    if (who && cloud) text = picturePrompt(text, who, { way: 'words', words: wordsFor(who) })
    if (model === CODEX_MODEL || model === CODEX_FAMILY.id) return this.codexCreate({ mode, prompt: text, aspect, count, refs, name, tag, keptCards })
    if (falFamilyOf(model)) return this.falCreate({ family: model, mode, prompt: text, aspect, count, refs, name, tag, seed, spend, keptCards })
    if (model === 'hf-nano-banana-3') return this.nb3PlanCreate({ mode, prompt: text, aspect, count, refs, name, tag, spend, keptCards })
    if (model === 'comfy-nano-banana-3') return this.nb3ComfyCreate({ mode, prompt: text, aspect, count, refs, name, tag, spend, keptCards })
    const st = await this.status()
    if (st.error) throw new Error(st.error)
    const fam = st.families.find((f) => f.models.includes(model)) || st.families.find((f) => f.id === familyOfModel(String(model || ''))?.id)
    if (!fam) throw new Error(`"${model}" isn't an image model IV Studio knows. Pick one from list_image_models.`)
    if (!fam.models.includes(model)) throw new Error(`${fam.label} has no checkpoint "${model}" in ComfyUI.`)
    if (!fam.ready) throw new Error(`${fam.label} needs ${fam.missing.join(', ')}.`)
    let characterNote = null
    let cast = null
    if (together.length > 1) {
      if (!CAST_NODES[fam.id]) throw new Error(`${fam.label} can’t give each character their own LoRA. Krea 2 and Moss can.`)
      if (mode !== 'generate' || refs.length) throw new Error('Several characters with their own LoRAs make a new picture from words. Take the pictures out, or pick one character.')
      if (together.length > PICTURE_CAST_MAX) throw new Error(`Up to ${PICTURE_CAST_MAX} characters in one picture.`)
      if (!fam.cast?.ready) throw new Error(`Several characters in one picture need ${(fam.cast?.need || ['the Cast Canvas nodes']).join(' and ')}. Add ${fam.cast?.need?.length > 1 ? 'them' : 'it'} in Settings → Setup.`)
      const have = await this.studio.loraNames().catch(() => null)
      const same = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase()
      cast = pictureCast({ family: fam.id, prompt: text, characters: together, boxes, exists: (n) => !have || have.some((l) => same(l, n)) })
      const lora = cast.people.filter((p) => p.way === 'lora')
      const words = cast.people.filter((p) => p.way !== 'lora')
      characterNote = `Left to right: ${cast.people.map((p) => p.name.split(/\s+/)[0]).join(', ')}. ${lora.length ? `${namesOf(lora)} ${lora.length > 1 ? 'each have' : 'has'} their own ${fam.label} LoRA. ` : ''}${words.length ? `${namesOf(words)} ${words.length > 1 ? 'have' : 'has'} none, so ${fam.label} reads their look in words. ` : ''}${CAST_NOTES[fam.id] || ''}`.trim()
    } else if (who) {
      const have = await this.studio.loraNames().catch(() => null)
      const same = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase()
      let shown = showFor(fam.id, who, { exists: (n) => !have || have.some((l) => same(l, n)), canRef: !!fam.reference })
      // the H3 still: the character's H3 LoRA with its own trigger word; a RefMod can't draw a still
      if (fam.id === 'h3') shown = shown.way === 'lora' ? { ...shown, trigger: who.trigger || '' } : shown.way === 'refmod' ? { ...shown, way: 'words' } : shown
      if (shown.way === 'lora') loras = [...shown.loras, ...loras.filter((l) => l?.name && !shown.loras.some((x) => same(x.name, l.name)))]
      else if (shown.way === 'pictures' && fam.reference && mode === 'generate' && !refs.length) {
        mode = 'reference'
        refs = [shown.pictures[0].file]
        kept = [{ name: who.name, role: 'person', does: '' }]
        keptCards = { cards: kept }
        const tagName = String(REFERENCE_FAMILIES[fam.id]?.names || 'image 1').split(',')[0].trim()
        text = `${text}${/[.!?]$/.test(text) ? '' : '.'} ${who.name.split(/\s+/)[0]} is the person in ${tagName}.`
      } else if (shown.way === 'pictures') shown = { ...shown, way: 'words', note: mode === 'generate' ? shown.note : `${who.name} has no ${fam.label} LoRA, so ${fam.label} reads their look in words with your pictures.` }
      text = picturePrompt(text, who, shown)
      characterNote = shown.way === 'lora' ? `${fam.label} loaded ${who.name}'s LoRA${shown.loras.length > 1 ? 's' : ''}.` : shown.note || null
    }
    if (mode === 'edit') {
      if (!fam.edit) throw new Error(fam.editNote || `${fam.label} can't edit pictures.`)
      if (!refs.length) throw new Error('Add the picture to edit.')
      if (fam.id === 'krea2' && refs.length > 1) throw new Error('Krea 2 edits one picture at a time.')
      const most = fam.maxRefs || (fam.id === 'qwen21' ? 3 : 6)
      if (refs.length > most) throw new Error(`${fam.label} takes up to ${most} reference pictures.`)
    } else if (mode === 'reference') {
      if (!fam.reference) throw new Error(fam.referenceNote || `${fam.label} can't make a picture from references.`)
      if (!refs.length) throw new Error('Add the pictures to make it from.')
      const most = maxRefsFor(fam, mode)
      if (refs.length > most) throw new Error(`${fam.label} takes up to ${most} references.`)
    } else if (mode !== 'generate') throw new Error('Mode is generate, edit or reference.')
    const spec = IMAGE_FAMILIES.find((f) => f.id === fam.id)
    // a sampler or scheduler picked in More, checked against this ComfyUI's own lists
    sampler = String(sampler || '').trim() || null
    scheduler = String(scheduler || '').trim() || null
    if (sampler && st.samplers?.length && !st.samplers.includes(sampler)) throw new Error(`This ComfyUI has no sampler "${sampler}". Pick one from the list.`)
    if (scheduler && st.schedulers?.length && !st.schedulers.includes(scheduler)) throw new Error(`This ComfyUI has no scheduler "${scheduler}". Pick one from the list.`)
    // a text encoder or VAE picked in More, also from this ComfyUI's own lists
    textEncoder = String(textEncoder || '').trim() || null
    vae = String(vae || '').trim() || null
    if (textEncoder && spec.checkpoint) throw new Error(`${fam.label}'s text encoders are inside its checkpoint; pick a VAE only.`)
    if (textEncoder && !st.textEncoders?.includes(textEncoder)) throw new Error(`This ComfyUI has no text encoder "${textEncoder}". Pick one from the list.`)
    if (vae && !st.vaes?.includes(vae)) throw new Error(`This ComfyUI has no VAE "${vae}". Pick one from the list.`)
    // a family that's weak below its smallest size (MiniMax H3 Image under 4 MP) gets its own default
    if (spec.sizes && !(Number(megapixels) >= spec.sizes[0])) megapixels = spec.defaultMp || spec.sizes[0]
    // and the others stay at the 4 MP they were built for
    if (!spec.sizes) megapixels = Math.min(4, Number(megapixels) || 1)
    // Krea 2's edit nodes were trained up to 2 MP (comfyui-krea2edit README)
    if (mode === 'reference' && REFERENCE_FAMILIES[fam.id]?.mp) megapixels = Math.min(REFERENCE_FAMILIES[fam.id].mp, megapixels)
    const isBase = spec.base && spec.base.match.test(model.split(/[\\/]/).pop())
    const s = seed == null || seed === '' ? Math.floor(Math.random() * 2 ** 31) : Math.floor(Number(seed))
    const usedSteps = Math.round(Number(steps) || (isBase ? spec.base.steps : spec.steps))
    const usedCfg = Number(cfg) || (isBase ? spec.base.cfg : spec.cfg)
    const { width, height } = imageSize(aspect, megapixels)
    const uploaded = []
    for (const r of refs) {
      if (!fs.existsSync(r)) throw new Error(`No picture at ${r}.`)
      uploaded.push(await this.studio.comfy.upload(r, 'iv_studio/images'))
    }
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || text.split(/[.,\n]/)[0].slice(0, 48)
    const graph = imageGraph({ family: fam.id, mode, unet: model, te: textEncoder || fam.te, vae: vae || fam.vae, loras: loras.filter((l) => l?.name), prompt: text, negative, width, height, count, seed: s, steps: usedSteps, cfg: usedCfg, refs: uploaded, megapixels: Number(megapixels) || 1, editLora: fam.editLora, turbo: fam.turbo || null, cast, keepAspect: keepAspect && mode === 'edit' && ['flux2', 'flux3', 'h3image', 'qwen21'].includes(fam.id), sampler, scheduler, prefix: `iv_studio/images/${slug(title)}_${id}` })
    // a picked text encoder or VAE is sent as picked, never swapped for the version Settings chose (comfy.js)
    keepFiles(graph, Object.entries(graph).flatMap(([nid, x]) => (textEncoder && x.class_type === 'CLIPLoader' ? [[nid, 'clip_name']] : vae && x.class_type === 'VAELoader' ? [[nid, 'vae_name']] : [])))
    const project = this.studio.createProject(`Image · ${title}`, null, null, 'image')
    const job = await this.studio.submitGraph({ kind: `picture:${fam.id}`, graph, projectId: project.id, name: title, plan: { images: true, request: { prompt: text } } })
    const record = { id, name: title, mode, family: fam.id, familyLabel: fam.label, model, prompt: text, negative, loras: loras.filter((l) => l?.name), aspect, megapixels: Number(megapixels) || 1, width: mode === 'edit' ? null : width, height: mode === 'edit' ? null : height, count: Math.max(1, Math.min(4, Math.round(count))), seed: s, steps: usedSteps, cfg: usedCfg, ...(sampler ? { sampler } : {}), ...(scheduler ? { scheduler } : {}), ...(textEncoder ? { textEncoder } : {}), ...(vae ? { vae } : {}), refs, ...keptCards, ...(tag ? { tag } : {}), ...(who ? { character: who.id, characterNote } : {}), ...(cast ? { with: together.slice(1).map((c) => c.id), boxes: Object.fromEntries(cast.people.map((p) => [p.id, p.box])) } : {}), projectId: project.id, jobId: job.id, status: job.status, files: [], createdAt: now() }
    this.saveAll([record, ...this.all()])
    return record
  }

  // ---------- Pictures on fal.ai (fal.js) ----------
  // A set made on the person's fal.ai key: priced first (fal's published price, agreed in the window), then each
  // request runs here, its pictures copied into images/ (cropped to the shape asked for) as they land. Like ChatGPT
  // Images, the set belongs to this process (owner).
  async falCreate({ family, mode = 'generate', prompt, aspect = IMAGE_DEFAULTS.aspect, count = 1, refs = [], name, tag = null, seed = null, spend = null, keptCards = {} }) {
    const fam = falFamilyOf(family)
    if (!this.studio.falKey?.()) throw Object.assign(new Error(`${fam.label} runs on your fal.ai key: add it in Settings → Providers.`), { code: 'no_key' })
    if (!['generate', 'edit', 'reference'].includes(mode)) throw new Error('Mode is generate, edit or reference.')
    if (mode !== 'generate' && !fam.edit) throw new Error(`${fam.label} makes new pictures only.`)
    if (mode === 'edit' && !refs.length) throw new Error('Add the picture to edit.')
    if (mode === 'reference' && !refs.length) throw new Error('Add the pictures to make it from.')
    if (refs.length > fam.maxRefs) throw new Error(`${fam.label} takes up to ${fam.maxRefs} pictures.`)
    for (const r of refs) if (!fs.existsSync(r)) throw new Error(`No picture at ${r}.`)
    if (!IMAGE_ASPECTS[aspect]) aspect = IMAGE_DEFAULTS.aspect
    const n = Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
    const price = falPicturePrice(fam, { count: n, refs: refs.length, mode })
    if (!(Number(spend?.approvedUsd) + 1e-9 >= price.usd)) throw Object.assign(new Error(`${n} ${fam.label} picture${n > 1 ? 's' : ''} cost${n > 1 ? '' : 's'} ${price.about ? 'about ' : ''}$${price.usd.toFixed(2)} on your fal.ai key, and that hasn’t been agreed. Make ${n > 1 ? 'them' : 'it'} from Create, which asks first.`), { code: 'spend_not_approved', price })
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || prompt.split(/[.,\n]/)[0].slice(0, 48)
    const record = { id, name: title, mode, family: fam.id, familyLabel: fam.label, engine: 'fal', model: fam.id, prompt, negative: '', loras: [], aspect, megapixels: null, width: null, height: null, count: n, seed: Number.isInteger(seed) ? seed : null, refs, ...keptCards, ...(tag ? { tag } : {}), cost: { usd: price.usd, provider: 'fal', about: price.about }, owner: process.pid, status: 'running', progress: { value: 0, max: n }, files: [], requests: [], createdAt: now() }
    this.saveAll([record, ...this.all()])
    this.falRun(record).catch(() => {})
    return record
  }
  async falRun(rec) {
    const fal = this.studio.fal()
    const fam = falFamilyOf(rec.family)
    const stopped = () => this.all().find((x) => x.id === rec.id)?.status === 'cancelled'
    const errors = []
    let done = 0
    let pictureNo = 0
    try {
      const refUrls = []
      for (const r of rec.refs) refUrls.push(await fal.upload(r))
      const reqs = falPictureRequests(fam, { mode: rec.mode, prompt: rec.prompt, aspect: rec.aspect, count: rec.count, refUrls, seed: rec.seed })
      let next = 0
      const worker = async () => {
        while (next < reqs.length && !stopped()) {
          const q = reqs[next++]
          try {
            const sent = await fal.submit(q.endpoint, q.input)
            const cur = this.all().find((x) => x.id === rec.id)
            this.saveRec(rec.id, { requests: [...(cur?.requests || []), { ...sent, endpoint: q.endpoint }] })
            let s = { status: 'queued' }
            const t0 = Date.now()
            while (!['completed', 'failed'].includes(s.status)) {
              if (stopped()) return void (await fal.cancel(sent))
              if (Date.now() - t0 > 15 * 60000) throw new Error('fal.ai took more than 15 minutes.')
              await new Promise((r) => setTimeout(r, 2500))
              s = await fal.status(sent)
            }
            if (s.status === 'failed') throw new Error(s.error || 'fal.ai couldn’t make it.')
            const urls = falImagesOf(s.result)
            if (!urls.length) throw new Error('fal.ai finished but sent no picture.')
            fs.mkdirSync(this.dir, { recursive: true })
            for (const u of urls) {
              const k = ++pictureNo
              const tmp = path.join(this.dir, `.${rec.id}_${k}.part.${(/\.(png|jpe?g|webp)(\?|$)/i.exec(u)?.[1] || 'png').toLowerCase()}`)
              await fetchTo(u, tmp)
              const file = path.join(this.dir, `${slug(rec.name)}_${rec.id}_${k}.png`)
              await fitAspect(tmp, file, rec.mode === 'edit' ? null : rec.aspect)
              fs.rmSync(tmp, { force: true })
              const cur2 = this.all().find((x) => x.id === rec.id)
              this.saveRec(rec.id, { files: [...(cur2?.files || []), file].sort(), progress: { value: Math.min(rec.count, ++done), max: rec.count } })
            }
          } catch (err) {
            if (!stopped()) errors.push(err.message)
            done += q.pictures
            this.saveRec(rec.id, { progress: { value: Math.min(rec.count, done), max: rec.count } })
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(FAL_AT_ONCE, reqs.length) }, worker))
    } catch (err) {
      errors.push(err.message)
    }
    if (stopped()) return
    const cur = this.all().find((x) => x.id === rec.id)
    const files = cur?.files || []
    const first = files[0] && (await probe(FFPROBE, files[0]).catch(() => null))
    const finish = { status: files.length ? 'success' : 'error', finishedAt: now(), width: first?.width || null, height: first?.height || null }
    if (!files.length) finish.error = errors[0] || 'fal.ai made no picture.'
    else if (errors.length) finish.note = `${errors.length} request${errors.length > 1 ? 's' : ''} didn’t come back: ${errors[0]}`
    this.saveRec(rec.id, { ...finish, progress: undefined })
  }
  falCancel(rec) {
    if (!DONE.includes(rec.status)) this.saveRec(rec.id, { status: 'cancelled', finishedAt: now(), progress: undefined })
    for (const q of rec.requests || []) this.studio.fal?.().cancel(q).catch(() => {})
    return { ...this.all().find((x) => x.id === rec.id), result: 'stopped' }
  }

  // ---------- Nano Banana 3 on the Higgsfield plan and on Comfy credits (nanobanana3.js) ----------
  // Listed only when that provider is set up (the window's main process sets both; the MCP server has neither,
  // except the Higgsfield plan in IV Studio's own chat, which asks before each picture: server.js chatPaid).
  nb3(info) {
    return nb3Families({ plan: !!this.studio.higgsfieldPlan?.(), comfyKey: !!this.studio.partnerKey?.(), comfyNode: !!info?.[NB3_NODE] })
  }
  nb3Check({ mode, refs }) {
    if (!['generate', 'edit', 'reference'].includes(mode)) throw new Error('Mode is generate, edit or reference.')
    if (mode === 'edit' && !refs.length) throw new Error('Add the picture to edit.')
    if (mode === 'reference' && !refs.length) throw new Error('Add the pictures to make it from.')
    if (refs.length > NB3.maxRefs) throw new Error(`${NB3.label} takes up to ${NB3.maxRefs} pictures.`)
    for (const r of refs) if (!fs.existsSync(r)) throw new Error(`No picture at ${r}.`)
  }
  // On the plan: Higgsfield's own price, asked now (free), must be within the credits agreed in the window; then one
  // job per picture, never sent again by itself (a second try could be a second charge).
  async nb3PlanCreate({ mode = 'generate', prompt, aspect = IMAGE_DEFAULTS.aspect, count = 1, refs = [], name, tag = null, spend = null, keptCards = {} }) {
    const cli = this.studio.higgsfieldPlan?.()
    if (!cli) throw Object.assign(new Error('Nano Banana 3 on your Higgsfield plan needs Higgsfield’s CLI, signed in: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
    this.nb3Check({ mode, refs })
    if (!IMAGE_ASPECTS[aspect]) aspect = IMAGE_DEFAULTS.aspect
    const n = Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
    const each = await cli.cost(nb3CliPriceParams({ aspect }), NB3_HF)
    const total = Math.round(each * n * 100) / 100
    const approved = Number(spend?.approvedCredits)
    if (!(approved + 1e-9 >= total)) throw Object.assign(new Error(`${n} Nano Banana 3 picture${n > 1 ? 's' : ''} cost${n > 1 ? '' : 's'} ${total} credits on your Higgsfield plan${Number.isFinite(approved) ? `, more than the ${approved} agreed` : ', and that hasn’t been agreed'}. Nothing was started; make ${n > 1 ? 'them' : 'it'} from Create, which asks first.`), { code: 'spend_not_approved', price: { credits: total } })
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || prompt.split(/[.,\n]/)[0].slice(0, 48)
    const record = { id, name: title, mode, family: 'hf-nano-banana-3', familyLabel: NB3.label, engine: 'hfplan', model: 'hf-nano-banana-3', prompt, negative: '', loras: [], aspect, megapixels: null, width: null, height: null, count: n, seed: null, refs, ...keptCards, ...(tag ? { tag } : {}), cost: { credits: total, provider: 'higgsfield-plan' }, owner: process.pid, status: 'running', progress: { value: 0, max: n }, files: [], jobs: [], createdAt: now() }
    this.saveAll([record, ...this.all()])
    this.nb3PlanRun(record, cli).catch(() => {})
    return record
  }
  async nb3PlanRun(rec, cli) {
    const stopped = () => this.all().find((x) => x.id === rec.id)?.status === 'cancelled'
    const errors = []
    let done = 0
    for (let k = 1; k <= rec.count && !stopped(); k++) {
      try {
        const job = await cli.create(nb3CliParams({ prompt: rec.prompt, aspect: rec.aspect, refs: rec.refs }), NB3_HF)
        this.saveRec(rec.id, { jobs: [...(this.all().find((x) => x.id === rec.id)?.jobs || []), job] })
        let s = { status: 'queued' }
        const t0 = Date.now()
        while (!['completed', 'failed', 'nsfw', 'cancelled'].includes(s.status)) {
          if (stopped()) return
          if (Date.now() - t0 > 15 * 60000) throw new Error('Higgsfield took more than 15 minutes.')
          await new Promise((r) => setTimeout(r, 3000))
          s = await cli.get(job)
        }
        if (s.status !== 'completed') throw new Error(s.error || 'Higgsfield couldn’t make it.')
        const url = s.videoUrl
        if (!url) throw new Error('Higgsfield finished but sent no picture.')
        fs.mkdirSync(this.dir, { recursive: true })
        const tmp = path.join(this.dir, `.${rec.id}_${k}.part.${(/\.(png|jpe?g|webp)(\?|$)/i.exec(url)?.[1] || 'png').toLowerCase()}`)
        await fetchTo(url, tmp)
        const file = path.join(this.dir, `${slug(rec.name)}_${rec.id}_${k}.png`)
        await fitAspect(tmp, file, rec.mode === 'edit' ? null : rec.aspect)
        fs.rmSync(tmp, { force: true })
        const cur = this.all().find((x) => x.id === rec.id)
        this.saveRec(rec.id, { files: [...(cur?.files || []), file].sort(), progress: { value: ++done, max: rec.count } })
      } catch (err) {
        if (!stopped()) errors.push(err.message)
        this.saveRec(rec.id, { progress: { value: ++done, max: rec.count } })
        // a job that may have started is never sent again: stop here
        if (err.sendState === 'maybe') break
      }
    }
    if (stopped()) return
    const files = this.all().find((x) => x.id === rec.id)?.files || []
    const first = files[0] && (await probe(FFPROBE, files[0]).catch(() => null))
    const finish = { status: files.length ? 'success' : 'error', finishedAt: now(), width: first?.width || null, height: first?.height || null }
    if (!files.length) finish.error = errors[0] || 'Higgsfield made no picture.'
    else if (errors.length) finish.note = `${errors.length} picture${errors.length > 1 ? 's' : ''} didn’t come back: ${errors[0]}`
    this.saveRec(rec.id, { ...finish, progress: undefined })
  }
  // On Comfy credits: ComfyUI's own node, priced by its badge; Comfy.submit refuses it beyond the dollars agreed.
  async nb3ComfyCreate({ mode = 'generate', prompt, aspect = IMAGE_DEFAULTS.aspect, count = 1, refs = [], name, tag = null, spend = null, keptCards = {} }) {
    noComfyCreditsOnIvCloud(this.studio.comfy)
    const key = this.studio.partnerKey?.()
    if (!key) throw Object.assign(new Error('Nano Banana 3 on Comfy credits needs your Comfy.org API key: Settings → Providers → Comfy account.'), { code: 'no_key' })
    this.nb3Check({ mode, refs })
    const info = await this.studio.comfy.objectInfo()
    if (!info[NB3_NODE]) throw new Error('This ComfyUI has no Nano Banana 3 node yet. Update ComfyUI (the node came on 8 December 2026).')
    if (!IMAGE_ASPECTS[aspect]) aspect = IMAGE_DEFAULTS.aspect
    const n = Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
    const staged = []
    for (const r of refs) staged.push(await this.studio.comfy.upload(r, 'iv_studio/images'))
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || prompt.split(/[.,\n]/)[0].slice(0, 48)
    const graph = nb3Graph({ prompt, aspect, count: n, staged, prefix: `iv_studio/images/${slug(title)}_${id}`, info, fill: fillDefaults })
    const project = this.studio.createProject(`Image · ${title}`, null, null, 'image')
    const job = await this.studio.submitGraph({ kind: 'picture:comfy-nano-banana-3', graph, projectId: project.id, name: title, plan: { images: true, request: { prompt } }, apiKey: key, spend })
    const record = { id, name: title, mode, family: 'comfy-nano-banana-3', familyLabel: NB3.label, engine: 'comfyapi', model: 'comfy-nano-banana-3', prompt, negative: '', loras: [], aspect, megapixels: null, width: null, height: null, count: n, seed: null, refs, ...keptCards, ...(tag ? { tag } : {}), cost: this.studio.comfy.lastPrice ? { usd: this.studio.comfy.lastPrice.usd, provider: 'comfy', about: true } : null, projectId: project.id, jobId: job.id, status: job.status, files: [], createdAt: now() }
    this.saveAll([record, ...this.all()])
    return record
  }

  // ---------- ChatGPT Images (codeximages.js) ----------
  // A set made by the person's Codex: each picture is its own Codex run, two at a time, copied into images/ as it
  // lands (cropped to the shape asked for). The set belongs to this process (owner); another IV Studio process (the
  // window, or the MCP server) sees it through images.json.
  async codexCreate({ mode = 'generate', prompt, aspect = IMAGE_DEFAULTS.aspect, count = 1, refs = [], name, tag = null, keptCards = {} }) {
    const st = codexImageStatus()
    if (!st.ready) throw new Error(`ChatGPT Images needs ${st.missing.join(' and ')}.`)
    if (!['generate', 'edit', 'reference'].includes(mode)) throw new Error('Mode is generate, edit or reference.')
    if (mode === 'edit' && !refs.length) throw new Error('Add the picture to edit.')
    if (mode === 'reference' && !refs.length) throw new Error('Add the pictures to make it from.')
    if (refs.length > CODEX_FAMILY.maxRefs) throw new Error(`${CODEX_FAMILY.label} takes up to ${CODEX_FAMILY.maxRefs} pictures.`)
    for (const r of refs) if (!fs.existsSync(r)) throw new Error(`No picture at ${r}.`)
    if (!IMAGE_ASPECTS[aspect]) aspect = IMAGE_DEFAULTS.aspect
    const n = Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || prompt.split(/[.,\n]/)[0].slice(0, 48)
    const record = { id, name: title, mode, family: CODEX_FAMILY.id, familyLabel: CODEX_FAMILY.label, engine: 'codex', model: CODEX_MODEL, prompt, negative: '', loras: [], aspect, megapixels: null, width: null, height: null, count: n, seed: null, refs, ...keptCards, ...(tag ? { tag } : {}), owner: process.pid, status: 'running', progress: { value: 0, max: n }, files: [], createdAt: now() }
    this.saveAll([record, ...this.all()])
    this.codexRun(record, st.exe)
    return record
  }
  saveRec(id, patch) {
    let out = null
    this.saveAll(this.all().map((x) => (x.id === id ? (out = { ...x, ...patch }) : x)))
    return out
  }
  async codexRun(rec, exe) {
    this.codexRuns ||= new Map()
    const run = { children: new Set() }
    this.codexRuns.set(rec.id, run)
    const home = codexHome()
    const model = codexConfigured() || ''
    const errors = []
    let next = 0
    let done = 0
    const stopped = () => this.all().find((x) => x.id === rec.id)?.status === 'cancelled'
    const worker = async () => {
      while (next < rec.count && !stopped()) {
        const i = next++
        try {
          const pic = await codexImage({ mode: rec.mode, prompt: rec.prompt, aspect: rec.aspect, refs: rec.refs, exe, model, home, onChild: (c) => (run.children.add(c), c.on('close', () => run.children.delete(c))) })
          if (stopped()) return
          fs.mkdirSync(this.dir, { recursive: true })
          const file = path.join(this.dir, `${slug(rec.name)}_${rec.id}_${i + 1}.png`)
          await fitAspect(pic, file, rec.mode === 'edit' ? null : rec.aspect)
          const cur = this.all().find((x) => x.id === rec.id)
          this.saveRec(rec.id, { files: [...(cur?.files || []), file].sort(), progress: { value: ++done, max: rec.count } })
        } catch (err) {
          if (!stopped()) errors.push(err.message)
          this.saveRec(rec.id, { progress: { value: ++done, max: rec.count } })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CODEX_AT_ONCE, rec.count) }, worker))
    this.codexRuns.delete(rec.id)
    if (stopped()) return
    const cur = this.all().find((x) => x.id === rec.id)
    const files = cur?.files || []
    const first = files[0] && (await probe(FFPROBE, files[0]).catch(() => null))
    const finish = { status: files.length ? 'success' : 'error', finishedAt: now(), width: first?.width || null, height: first?.height || null }
    if (!files.length) finish.error = errors[0] || 'ChatGPT made no picture.'
    else if (errors.length) finish.note = `${errors.length} of ${rec.count} didn’t come back: ${errors[0]}`
    // progress: undefined drops it from images.json
    this.saveRec(rec.id, { ...finish, progress: undefined })
  }
  // Stops a ChatGPT set: marked cancelled (its owner, here or in another process, stops at the next picture), and
  // this process's Codex runs end now.
  codexCancel(rec) {
    if (!DONE.includes(rec.status)) this.saveRec(rec.id, { status: 'cancelled', finishedAt: now(), progress: undefined })
    for (const c of this.codexRuns?.get(rec.id)?.children || []) c.kill()
    return { ...this.all().find((x) => x.id === rec.id), result: 'stopped' }
  }

  // A set brought up to date: a finished job's pictures are copied into images/ once.
  async refresh(rec) {
    if (rec.engine === 'fal' || rec.engine === 'hfplan') {
      if (DONE.includes(rec.status)) return rec
      if (rec.owner === process.pid || (rec.owner && alive(rec.owner))) return rec
      return this.saveRec(rec.id, rec.files?.length ? { status: 'success', finishedAt: now(), note: 'IV Studio closed before every picture was made.', progress: undefined } : { status: 'error', error: `IV Studio closed while ${rec.engine === 'hfplan' ? 'Higgsfield' : 'fal.ai'} was making these.`, finishedAt: now(), progress: undefined })
    }
    if (rec.engine === 'codex') {
      if (DONE.includes(rec.status)) return rec
      // still being made here, or by another IV Studio process that's still open
      if (this.codexRuns?.has(rec.id) || (rec.owner && rec.owner !== process.pid && alive(rec.owner))) return rec
      // its process closed before it finished: what it made is kept
      return this.saveRec(rec.id, rec.files?.length ? { status: 'success', finishedAt: now(), note: 'IV Studio closed before every picture was made.', progress: undefined } : { status: 'error', error: 'IV Studio closed while ChatGPT was making these.', finishedAt: now(), progress: undefined })
    }
    if (DONE.includes(rec.status) && (rec.status !== 'success' || rec.files?.length)) return rec
    let job
    try {
      job = await this.studio.refreshJob(rec.jobId)
    } catch (err) {
      return { ...rec, note: err.message }
    }
    const next = { ...rec, status: job.status, progress: job.progress, queuePosition: job.queuePosition, seconds_taken: job.seconds }
    if (job.status === 'error') next.error = job.error
    if (job.status === 'success') {
      const outs = (job.outputs || []).filter((o) => o.kind === 'image')
      if (!outs.length) Object.assign(next, { status: 'error', error: 'ComfyUI finished but saved no pictures.' })
      else {
        fs.mkdirSync(this.dir, { recursive: true })
        next.files = []
        for (const [i, out] of outs.entries()) {
          const src = await this.studio.localCopy(out, path.join(this.dir, '_comfy'))
          const file = path.join(this.dir, `${slug(rec.name)}_${rec.id}_${i + 1}${path.extname(src) || '.png'}`)
          if (!fs.existsSync(file)) fs.copyFileSync(src, file)
          if (path.dirname(src) === path.join(this.dir, '_comfy')) fs.rmSync(src, { force: true })
          next.files.push(file)
        }
        next.finishedAt = now()
      }
    }
    if (DONE.includes(next.status)) {
      delete next.progress
      delete next.queuePosition
      this.saveAll(this.all().map((x) => (x.id === rec.id ? next : x)))
    }
    return next
  }

  // A video's last frame as a picture in the Library (a finished version's "Use the last frame"): read exactly,
  // not a seek near the end. ffmpeg writes every frame of the final second over the same file, so the file left
  // is the last one. A cloud render is downloaded first. Kept as its own set ("Last frame"), ready to be a
  // shot's first frame or a picture to edit.
  async lastFrame({ file, name } = {}) {
    // the same video's frame, saved before and still there, is used again rather than saved twice
    const key = typeof file === 'string' ? file : file?.path || file?.url || null
    const had = key && this.all().find((r) => r.mode === 'frame' && r.source === key && r.files?.[0] && fs.existsSync(r.files[0]))
    if (had) return had
    const src = await this.studio.localCopy(file, path.join(this.dir, '_comfy'))
    if (!src || !fs.existsSync(src)) throw new Error('That video is not on this PC.')
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || `${path.basename(src, path.extname(src)).replace(/_\d+$/, '').replace(/[_-]+/g, ' ').slice(0, 40)} · last frame`
    fs.mkdirSync(this.dir, { recursive: true })
    const out = path.join(this.dir, `${slug(title)}_${id}.png`)
    const ffmpeg = ffmpegStatic.ffmpegPath?.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
    await new Promise((resolve, reject) => {
      const p = spawn(ffmpeg, ['-v', 'error', '-y', '-sseof', '-1', '-i', src, '-map', '0:v:0', '-update', '1', '-c:v', 'png', out], { windowsHide: true })
      const err = []
      p.stderr.on('data', (d) => err.push(d))
      p.on('error', reject)
      p.on('close', (code) => (code === 0 && fs.existsSync(out) ? resolve() : reject(new Error(`Couldn't read the last frame${err.length ? `: ${String(Buffer.concat(err)).trim().split('\n').pop()}` : '.'}`))))
    })
    if (path.dirname(src) === path.join(this.dir, '_comfy')) fs.rmSync(src, { force: true })
    const info = await probe(FFPROBE, out).catch(() => null)
    const t = now()
    const record = { id, name: title, mode: 'frame', family: 'frame', familyLabel: 'Last frame', model: null, prompt: '', loras: [], width: info?.width || null, height: info?.height || null, count: 1, seed: null, source: key, status: 'success', files: [out], createdAt: t, finishedAt: t }
    this.saveAll([record, ...this.all()])
    return record
  }

  // ---------- Tools: one-step fixes for a picture (picturetools.js) ----------
  // Which tools this ComfyUI can run, and what each still needs (manifest ids, downloaded on Setup or here).
  async toolsStatus() {
    let info, st
    try {
      ;[info, st] = await Promise.all([this.studio.comfy.objectInfo(), this.status()])
    } catch (err) {
      return { error: err.message, tools: PICTURE_TOOLS.map((t) => ({ ...t, ready: false, missing: [] })) }
    }
    const opt = (cls, input) => comboOptions(info, cls, input) || []
    const find = (id) => {
      const m = this.studio.manifest.models.find((x) => x.id === id)
      if (!m) return null
      const [cls, input] = m.loader.split('.')
      const opts = opt(cls, input)
      return [m.match, ...(m.alt || [])].map((n) => opts.find((o) => o.split(/[\\/]/).pop() === n)).find(Boolean) || null
    }
    const need = (ids) => ids.map((id) => ({ id, file: find(id) })).filter((x) => !x.file).map((x) => {
      const m = this.studio.manifest.models.find((y) => y.id === x.id)
      return { id: x.id, label: m?.label || x.id, size: m?.size || 0, folder: m?.folder }
    })
    // paint over a part: every editing model on this PC, the best ready one first
    const painters = INPAINT_MODELS.map((id) => st.families?.find((f) => f.id === id)).filter(Boolean)
    const painter = painters.find((f) => f.ready && f.edit)
    const dits = opt('SeedVR2LoadDiTModel', 'model')
    const tools = PICTURE_TOOLS.map((t) => {
      if (t.id === 'inpaint') return { ...t, ready: !!painter, missing: [], models: painters.filter((f) => f.ready && f.edit).map((f) => f.id), note: painter ? null : 'Needs a picture model that edits: Flux 3 Klein, Qwen Image 2.1, Flux.2 Klein or Krea 2.' }
      if (t.id === 'relight') {
        const missing = need(['relight_unet', 'relight_te', 'relight_vae', 'relight_lightning', 'relight_lora'])
        return { ...t, ready: !missing.length && !!info.TextEncodeQwenImageEditPlus, missing }
      }
      if (t.id === 'removebg') {
        const missing = need(['birefnet'])
        return { ...t, ready: !missing.length && !!info.RemoveBackground, missing }
      }
      if (t.id === 'depth') {
        const missing = need(['moge'])
        return { ...t, ready: !missing.length && !!info.MoGeInference, missing }
      }
      if (t.id === 'upscale') return { ...t, ready: !!info.SeedVR2VideoUpscaler && dits.length > 0, missing: [], note: info.SeedVR2VideoUpscaler ? null : 'Needs the SeedVR2 node pack: Install missing node packs on Setup.' }
      return { ...t, ready: false, missing: [] }
    })
    return { tools, files: { birefnet: find('birefnet'), moge: find('moge'), relight_unet: find('relight_unet'), relight_te: find('relight_te'), relight_vae: find('relight_vae'), relight_lightning: find('relight_lightning'), relight_lora: find('relight_lora'), dit: ['seedvr2_ema_3b_fp16.safetensors', 'seedvr2_ema_3b_fp8_e4m3fn.safetensors', 'seedvr2_ema_3b-Q8_0.gguf'].find((d) => dits.includes(d)) || dits[0] || null }, painters, inpaintWays: INPAINT_WAYS, relight: RELIGHT, depthOutputs: DEPTH_OUTPUTS }
  }

  // Runs one tool on a picture. request: { tool, image (a local picture), mask (inpaint: a picture, white = change),
  // prompt, model (a family of INPAINT_MODELS, or one of its checkpoints) and way 'change' | 'fill' (inpaint), light/direction/quality/brightness/color/details (relight), scale 2|4 (upscale),
  // output (depth), seed, name }. The result joins the gallery like any set (mode 'tool').
  async tool({ tool, image, mask = null, prompt = '', model = null, way = 'change', light, direction, quality, brightness, color, details, scale = 2, output = 'depth_colored', seed = null, name } = {}) {
    const t = PICTURE_TOOLS.find((x) => x.id === tool)
    if (!t) throw new Error(`Tool is one of ${PICTURE_TOOLS.map((x) => x.id).join(', ')}.`)
    if (!image || !fs.existsSync(image)) throw new Error('Pick the picture first.')
    const st = await this.toolsStatus()
    if (st.error) throw new Error(st.error)
    if (st.error) throw new Error(st.error)
    const ts = st.tools.find((x) => x.id === tool)
    if (!ts.ready) throw new Error(ts.missing?.length ? `${t.label} needs ${ts.missing.map((m) => m.label).join(', ')}. Download on Setup.` : ts.note || `${t.label} can’t run on this ComfyUI.`)
    const text = String(prompt || '').trim()
    if (tool === 'inpaint' && !text) throw new Error('Say what the painted part should become.')
    if (tool === 'inpaint' && (!mask || !fs.existsSync(mask))) throw new Error('Paint over the part to change first.')
    const s = seed == null || seed === '' ? Math.floor(Math.random() * 2 ** 31) : Math.floor(Number(seed))
    const id = randomUUID().slice(0, 8)
    const src = path.basename(image).replace(/\.[^.]+$/, '')
    const title = String(name || '').trim() || `${t.label} · ${src}`.slice(0, 60)
    const prefix = `iv_studio/images/${slug(title)}_${id}`
    const up = await this.studio.comfy.upload(image, 'iv_studio/images')
    let graph
    let request = { tool }
    if (tool === 'removebg') graph = removeBgGraph({ image: up, model: st.files.birefnet, prefix })
    else if (tool === 'depth') {
      if (!DEPTH_OUTPUTS.some(([v]) => v === output)) throw new Error(`Output is one of ${DEPTH_OUTPUTS.map(([v]) => v).join(', ')}.`)
      const size = await probe(FFPROBE, image).catch(() => null)
      graph = depthGraph({ image: up, model: st.files.moge, output, longest: Math.max(size?.width || 0, size?.height || 0), prefix })
      request.output = output
    } else if (tool === 'upscale') {
      const factor = Number(scale) === 4 ? 4 : 2
      const size = await probe(FFPROBE, image).catch(() => null)
      const short = Math.min(size?.width || 1024, size?.height || 1024)
      const resolution = Math.min(4096, Math.round((short * factor) / 16) * 16)
      graph = upscaleGraph({ image: up, dit: st.files.dit, resolution, prefix })
      request = { ...request, scale: factor, resolution }
    } else if (tool === 'relight') {
      const words = relightText({ light, direction, quality, brightness, color, details })
      graph = relightGraph({ image: up, unet: st.files.relight_unet, te: st.files.relight_te, vae: st.files.relight_vae, lightning: st.files.relight_lightning, relight: st.files.relight_lora, text: words, seed: s, prefix })
      request.prompt = words
    } else if (tool === 'inpaint') {
      const ready = st.painters.filter((f) => f.ready && f.edit)
      const fam = model ? ready.find((f) => f.id === model || f.models.includes(model)) : ready[0]
      if (!fam) throw new Error(`${st.painters.find((f) => f.id === model)?.label || `"${model}"`} can’t paint over a part here. Pick one of: ${ready.map((f) => f.label).join(', ')}.`)
      if (!INPAINT_WAYS.some(([id]) => id === way)) throw new Error(`Way is one of ${INPAINT_WAYS.map(([id]) => id).join(', ')}.`)
      const spec = IMAGE_FAMILIES.find((f) => f.id === fam.id)
      const { size, part } = await paintedPart(mask, image)
      const box = inpaintBox({ ...size, part })
      const work = inpaintWork(box, spec.sizes ? spec.sizes[0] : 1)
      const unet = fam.models.includes(model) ? model : fam.models[0]
      const isBase = spec.base && spec.base.match.test(unet.split(/[\\/]/).pop())
      const words = inpaintPrompt({ text, way, name: untagged(fam.id, 1) ? 'the picture' : refName(fam.id, 1) })
      const m = await this.studio.comfy.upload(mask, 'iv_studio/images')
      const edit = imageGraph({ family: fam.id, mode: 'edit', unet, te: fam.te, vae: fam.vae, prompt: words, ...work, count: 1, seed: s, steps: isBase ? spec.base.steps : spec.steps, cfg: isBase ? spec.base.cfg : spec.cfg, refs: [up], megapixels: spec.sizes ? spec.sizes[0] : 1, editLora: fam.editLora, prefix })
      graph = inpaintGraph({ graph: edit, image: up, mask: m, size, box, work, way, hold: fam.id !== 'h3image', prefix })
      request = { ...request, prompt: text, model: fam.id, way }
    }
    const project = this.studio.createProject(`Image · ${title}`, null, null, 'image')
    const job = await this.studio.submitGraph({ kind: `picture:tool-${tool}`, graph, projectId: project.id, name: title, plan: { images: true, request: { prompt: request.prompt || t.label } } })
    const record = { id, name: title, mode: 'tool', tool, family: `tool-${tool}`, familyLabel: t.label, prompt: request.prompt || '', request, refs: [image], ...(mask ? { mask } : {}), count: 1, seed: s, projectId: project.id, jobId: job.id, status: job.status, files: [], createdAt: now() }
    this.saveAll([record, ...this.all()])
    return record
  }

  // A mask painted in the window (a PNG data URL), saved beside the gallery for an inpaint.
  saveMask(dataUrl) {
    const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''))
    if (!m) throw new Error('That mask isn’t a PNG picture.')
    const dir = path.join(this.dir, '_masks')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `mask_${randomUUID().slice(0, 8)}.png`)
    fs.writeFileSync(file, Buffer.from(m[1], 'base64'))
    return file
  }

  // tagged sets (a film's storyboard sketches) belong to their page and stay out of the gallery
  list = ({ all = false } = {}) => Promise.all(this.all().filter((r) => all || !r.tag).map((r) => this.refresh(r)))

  async get(id) {
    const r = this.all().find((x) => x.id === id)
    if (!r) throw new Error(`No picture set ${id}.`)
    return this.refresh(r)
  }

  async cancel(id) {
    const r = this.all().find((x) => x.id === id)
    if (!r) throw new Error(`No picture set ${id}.`)
    if (r.engine === 'codex') return this.codexCancel(r)
    if (r.engine === 'fal' || r.engine === 'hfplan') return this.falCancel(r)
    const c = await this.studio.cancelJob(r.jobId)
    return { ...(await this.refresh(r)), result: c.result }
  }

  // Removes the set and its copies in images/. ComfyUI's own output files stay. files: false leaves the copies to the
  // caller (Select, then Delete, sends them to the Recycle Bin first: bulkdelete.js).
  async delete(id, { files = true } = {}) {
    const r = this.all().find((x) => x.id === id)
    if (!r) throw new Error(`No picture set ${id}.`)
    if (r.engine === 'codex') this.codexCancel(r)
    if (r.engine === 'fal' || r.engine === 'hfplan') this.falCancel(r)
    else if (!DONE.includes(r.status)) await this.studio.cancelJob(r.jobId).catch(() => {})
    if (files) for (const f of r.files || []) fs.rmSync(f, { force: true })
    try {
      this.studio.deleteProject(r.projectId)
    } catch {}
    this.saveAll(this.all().filter((x) => x.id !== id))
    return { deleted: id }
  }

  // One picture of a finished set (the Library's Delete this picture): its file goes and the set keeps the rest.
  // The last one takes the whole set with it.
  async deleteFile(id, file) {
    const r = this.all().find((x) => x.id === id)
    if (!r) throw new Error(`No picture set ${id}.`)
    if (!(r.files || []).includes(file)) throw new Error('That picture isn’t in this set.')
    if (r.files.length === 1) return this.delete(id)
    if (!DONE.includes(r.status)) throw new Error('Wait for this set to finish, then delete the picture.')
    fs.rmSync(file, { force: true })
    this.saveAll(this.all().map((x) => (x.id === id ? { ...x, files: x.files.filter((f) => f !== file) } : x)))
    return { deleted: id, file }
  }
}

// what the window and agents see of a family spec (no regular expressions)
function strip(f) {
  return { id: f.id, label: f.label, licence: f.licence, note: f.note, edit: f.edit === true, loraPattern: f.loras.source, steps: f.steps, cfg: f.cfg, sampler: familySampler(f), scheduler: familyScheduler(f), maxRefs: f.maxRefs || (f.id === 'krea2' ? 1 : f.id === 'qwen21' ? 3 : 6), sizes: f.sizes || null, defaultMp: f.defaultMp || null, sketchMp: f.sketchMp || null, noNegative: !!f.noNegative, tips: f.tips || null }
}
