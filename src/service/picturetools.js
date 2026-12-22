// Create -> Image -> Tools: one-step fixes for a picture, each an API graph of ComfyUI's own nodes (the workflows of
// Freefield's apps, github.com/neuregex/freefield, MIT, adapted to the models IV Studio already uses).
//   inpaint   paint over part of a picture and describe the change; an editing model redraws a close-up of that part
//   relight   new light for the whole picture (Qwen Image Edit 2509 + its Relight and Lightning LoRAs)
//   removebg  the subject cut out onto transparency (BiRefNet)
//   upscale   2x or 4x with restored detail (SeedVR2, the ComfyUI-SeedVR2_VideoUpscaler pack IV Studio finishes with)
//   depth     a depth or normal map (MoGe-2)
export const PICTURE_TOOLS = [
  { id: 'inpaint', label: 'Paint over a part', short: 'Brush the part to change, say what it becomes', needs: ['flux3'] },
  { id: 'relight', label: 'Relight', short: 'New light for the whole picture', needs: ['relight_unet', 'relight_lightning', 'relight_lora'] },
  { id: 'removebg', label: 'Remove background', short: 'The subject on transparency', needs: [] },
  { id: 'upscale', label: 'Upscale', short: '2× or 4× with restored detail', needs: [] },
  { id: 'depth', label: 'Depth map', short: 'Depth or normal map', needs: [] }
]

// Relight's presets: [the words the Relight LoRA reads, the label]. Freefield's presets and controls.
export const RELIGHT = {
  light: [
    ['golden hour sunlight through a low window, warm color temperature, long soft shadows', 'Golden hour'],
    ['twilight blue-hour light with warm practical lamps, soft light and blurred shadows', 'Blue hour'],
    ['neon night lighting, magenta and cyan rim light, dark moody background', 'Neon night'],
    ['soft studio light from a large softbox on the left, gentle fill, clean shadows', 'Studio softbox'],
    ['dramatic chiaroscuro, a single hard key light from the side, deep shadows', 'Dramatic key light'],
    ['overcast daylight, soft and even, no hard shadows', 'Overcast'],
    ['warm candlelight, flickering amber glow, deep shadows', 'Candlelight'],
    ['a single light source', 'One light, your way']
  ],
  direction: [['', 'Any'], [', the light coming from above', 'Above'], [', the light coming from the front', 'Front'], [', the light coming from the left', 'Left'], [', the light coming from the right', 'Right'], [', the light coming from behind the subject', 'Behind'], [', the light coming from below', 'Below']],
  quality: [['', 'Any'], [', soft light with blurred shadow edges', 'Soft'], [', hard light with crisp shadow edges', 'Hard']],
  brightness: [['', 'Any'], [', dim and low-key', 'Dim'], [', bright and high-key', 'Bright']],
  color: [['', 'Any'], [', neutral white colored light', 'White'], [', warm tungsten colored light', 'Warm'], [', cool blue-white colored light', 'Cool'], [', red colored light', 'Red'], [', orange colored light', 'Orange'], [', green colored light', 'Green'], [', cyan colored light', 'Cyan'], [', blue colored light', 'Blue'], [', purple colored light', 'Purple'], [', pink colored light', 'Pink']]
}
export const relightText = ({ light = RELIGHT.light[0][0], direction = '', quality = '', brightness = '', color = '', details = '' } = {}) =>
  `重新照明, relight the image using ${light}${direction}${quality}${brightness}${color}.${String(details || '').trim() ? ` ${String(details).trim()}` : ''}`

export const DEPTH_OUTPUTS = [
  ['depth_colored', 'Depth, in colour'],
  ['depth', 'Depth, greyscale'],
  ['normal_opengl', 'Normal map (OpenGL)'],
  ['normal_directx', 'Normal map (DirectX)']
]

const save = (images, prefix) => ({ class_type: 'SaveImage', inputs: { images, filename_prefix: prefix } })

export function removeBgGraph({ image, model = 'birefnet.safetensors', prefix }) {
  return {
    1: { class_type: 'LoadImage', inputs: { image } },
    2: { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: model } },
    3: { class_type: 'RemoveBackground', inputs: { image: ['1', 0], bg_removal_model: ['2', 0] } },
    4: { class_type: 'InvertMask', inputs: { mask: ['3', 0] } },
    5: { class_type: 'JoinImageWithAlpha', inputs: { image: ['1', 0], alpha: ['4', 0] } },
    6: save(['5', 0], prefix)
  }
}

// longest: the picture's longer side; over 2048 px it is brought down first (as Freefield's app does), never up
export function depthGraph({ image, model = 'moge_2_vitl_normal_fp16.safetensors', output = 'depth_colored', longest = 0, prefix }) {
  const big = longest > 2048
  return {
    1: { class_type: 'LoadImage', inputs: { image } },
    ...(big ? { 2: { class_type: 'ImageScaleToMaxDimension', inputs: { image: ['1', 0], upscale_method: 'lanczos', largest_size: 2048 } } } : {}),
    3: { class_type: 'LoadMoGeModel', inputs: { model_name: model } },
    4: { class_type: 'MoGeInference', inputs: { moge_model: ['3', 0], image: [big ? '2' : '1', 0], resolution_level: 2, fov_x_degrees: 0, batch_size: 4, force_projection: true, apply_mask: true, refine_steps: 3 } },
    5: { class_type: 'MoGeRender', inputs: { moge_geometry: ['4', 0], output } },
    6: save(['5', 0], prefix)
  }
}

// SeedVR2 on one picture: resolution is the short side it comes out at.
export function upscaleGraph({ image, dit, resolution, prefix }) {
  return {
    1: { class_type: 'LoadImage', inputs: { image } },
    2: { class_type: 'SeedVR2LoadDiTModel', inputs: { model: dit, device: 'cuda:0', blocks_to_swap: 0, offload_device: 'cpu', cache_model: false, attention_mode: 'sdpa' } },
    3: { class_type: 'SeedVR2LoadVAEModel', inputs: { model: 'ema_vae_fp16.safetensors', device: 'cuda:0', encode_tiled: true, decode_tiled: true, offload_device: 'cpu', cache_model: false } },
    4: { class_type: 'SeedVR2VideoUpscaler', inputs: { image: ['1', 0], dit: ['2', 0], vae: ['3', 0], seed: 42, resolution, max_resolution: 0, batch_size: 1, uniform_batch_size: false, color_correction: 'lab', temporal_overlap: 0, offload_device: 'cpu' } },
    5: save(['4', 0], prefix)
  }
}

// Qwen Image Edit 2509 with the Lightning (4 steps) and Relight LoRAs, Freefield's relight graph.
export function relightGraph({ image, unet, te, vae, lightning, relight, text, seed, prefix }) {
  return {
    1: { class_type: 'LoadImage', inputs: { image } },
    2: { class_type: 'UNETLoader', inputs: { unet_name: unet, weight_dtype: 'default' } },
    3: { class_type: 'CLIPLoader', inputs: { clip_name: te, type: 'qwen_image', device: 'default' } },
    4: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    5: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['2', 0], lora_name: lightning, strength_model: 1 } },
    6: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['5', 0], lora_name: relight, strength_model: 1 } },
    7: { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['6', 0], shift: 3 } },
    8: { class_type: 'CFGNorm', inputs: { model: ['7', 0], strength: 1, pre_cfg: false } },
    9: { class_type: 'FluxKontextImageScale', inputs: { image: ['1', 0] } },
    10: { class_type: 'TextEncodeQwenImageEditPlus', inputs: { clip: ['3', 0], vae: ['4', 0], image1: ['9', 0], prompt: text } },
    11: { class_type: 'TextEncodeQwenImageEditPlus', inputs: { clip: ['3', 0], vae: ['4', 0], image1: ['9', 0], prompt: '' } },
    12: { class_type: 'VAEEncode', inputs: { pixels: ['9', 0], vae: ['4', 0] } },
    13: { class_type: 'KSampler', inputs: { model: ['8', 0], positive: ['10', 0], negative: ['11', 0], latent_image: ['12', 0], seed, steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 } },
    14: { class_type: 'VAEDecode', inputs: { samples: ['13', 0], vae: ['4', 0] } },
    15: save(['14', 0], prefix)
  }
}

// ---------- Paint over a part ----------
// The picture models that can do it, best first; any that edits a picture on this PC. Flux 3 Klein was the only one until
// 1.3, on the whole picture shrunk to 1 MP with the original as its reference: a small painted part got a handful of
// latent pixels and came back as it was (measured: 1.6 of 255 levels changed).
export const INPAINT_MODELS = ['flux3', 'qwen21', 'flux2', 'krea2', 'h3image']

// The close-up the model redraws: the painted part with room around it, inside the picture. part: the painted part's
// { x0, y0, x1, y1 } (x1 and y1 past the end). Never thinner than 1:2, at least 384 px a side when the picture has it.
export function inpaintBox({ width, height, part, room = 0.6, least = 384 }) {
  const pw = part.x1 - part.x0
  const ph = part.y1 - part.y0
  const pad = Math.max(pw, ph) * room
  let w = Math.max(pw + pad * 2, least)
  let h = Math.max(ph + pad * 2, least)
  w = Math.max(w, h / 2)
  h = Math.max(h, w / 2)
  w = Math.min(width, Math.round(w))
  h = Math.min(height, Math.round(h))
  const at = (mid, size, all) => Math.max(0, Math.min(all - size, Math.round(mid - size / 2)))
  return { x: at((part.x0 + part.x1) / 2, w, width), y: at((part.y0 + part.y1) / 2, h, height), width: w, height: h }
}
// the close-up's size for the model: about megapixels, on a 32-pixel grid, in the box's shape
export function inpaintWork(box, megapixels = 1) {
  const k = Math.sqrt((megapixels * 1024 * 1024) / (box.width * box.height))
  const on = (v) => Math.max(256, Math.round((v * k) / 32) * 32)
  return { width: on(box.width), height: on(box.height) }
}

// What the editing model is told. name: how this model calls its first picture.
// change: it sees the painted part and alters it; fill: the part is blanked first, so nothing there can come back.
export const INPAINT_WAYS = [
  ['change', 'Change what’s there', 'It sees the part you painted and alters it: a colour, a material, an expression.'],
  ['fill', 'Put something new there', 'The part you painted is wiped first, then filled with what you describe. Also the way to take something out.']
]
export const inpaintPrompt = ({ text, way = 'change', name = 'image 1' }) => {
  const said = String(text || '').trim().replace(/[.\s]+$/, '')
  return way === 'fill'
    ? `Edit ${name}. The flat grey patch in ${name} is missing. Fill the whole patch with: ${said}. Match the light, perspective, sharpness and grain around it so no edge or grey is left. Keep everything outside the patch exactly as it is.`
    : `Edit ${name}, a close-up. Make this change to the middle of the picture, and make it clearly visible: ${said}. Keep the framing, the light and everything else exactly as it is.`
}

// Turns an editing model's own graph (images.js imageGraph, mode edit, one picture) into one that redraws the painted
// part: the model gets the close-up, and only the painted part of its answer goes back over the full-size picture.
export function inpaintGraph({ graph, image, mask, size, box, work, way = 'change', hold = true, prefix }) {
  const g = structuredClone(graph)
  let n = Math.max(...Object.keys(g).map(Number))
  const add = (class_type, inputs) => ((g[String(++n)] = { class_type, inputs }), [String(n), 0])
  const src = Object.keys(g).find((id) => g[id].class_type === 'LoadImage' && g[id].inputs.image === image)
  const out = Object.keys(g).find((id) => g[id].class_type === 'SaveImage')
  if (!src || !out) throw new Error('That model’s edit can’t be used to paint over a part.')
  const users = Object.values(g).flatMap((x) => Object.entries(x.inputs).filter(([, v]) => Array.isArray(v) && v[0] === src).map(([k]) => [x, k]))
  // the mask at the picture's size, then its close-up, grown and softened so the join doesn't show
  const crop = (from) => add('ImageCrop', { image: from, width: box.width, height: box.height, x: box.x, y: box.y })
  const painted = crop(add('ImageScale', { image: add('LoadImage', { image: mask }), upscale_method: 'bilinear', width: size.width, height: size.height, crop: 'disabled' }))
  const soft = Math.max(2, Math.min(31, Math.round(Math.min(box.width, box.height) * 0.015)))
  const grown = add('GrowMask', { mask: add('ImageToMask', { image: painted, channel: 'red' }), expand: soft * 2, tapered_corners: true })
  const edge = add('ImageToMask', { image: add('ImageBlur', { image: add('MaskToImage', { mask: grown }), blur_radius: soft, sigma: Math.max(1, Math.min(10, soft / 2)) }), channel: 'red' })
  const closeUp = crop([src, 0])
  let shown = closeUp
  if (way === 'fill') {
    const grey = add('EmptyImage', { width: box.width, height: box.height, batch_size: 1, color: 0x808080 })
    shown = add('ImageCompositeMasked', { destination: closeUp, source: grey, x: 0, y: 0, resize_source: false, mask: grown })
  }
  const big = add('ImageScale', { image: shown, upscale_method: 'lanczos', width: work.width, height: work.height, crop: 'disabled' })
  for (const [x, k] of users) x.inputs[k] = big
  // hold: everything outside the painted part stays as it is while the model draws, so what it draws fits inside
  // (without it Qwen Image 2.1 drew past the paint and the join cut it off, real renders 2026-12-21)
  const sampler = Object.values(g).find((x) => ['KSampler', 'SamplerCustomAdvanced'].includes(x.class_type))
  const vae = Object.keys(g).find((id) => g[id].class_type === 'VAELoader')
  if (hold && sampler && vae) {
    const as = (from) => add('ImageScale', { image: from, upscale_method: 'lanczos', width: work.width, height: work.height, crop: 'disabled' })
    sampler.inputs.latent_image = add('SetLatentNoiseMask', { samples: add('VAEEncode', { pixels: as(closeUp), vae: [vae, 0] }), mask: add('ImageToMask', { image: as(add('MaskToImage', { mask: grown })), channel: 'red' }) })
  }
  const back = add('ImageScale', { image: g[out].inputs.images, upscale_method: 'lanczos', width: box.width, height: box.height, crop: 'disabled' })
  g[out].inputs = { images: add('ImageCompositeMasked', { destination: [src, 0], source: back, x: box.x, y: box.y, resize_source: false, mask: edge }), filename_prefix: prefix }
  return g
}
