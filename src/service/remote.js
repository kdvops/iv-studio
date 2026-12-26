// Adapts a graph to the ComfyUI it will run on. IV Studio's graphs are made on Windows, so on a Linux
// ComfyUI (the cloud) model names need forward slashes, and the DLSS 5 finishing pass, which is
// Windows-only (Direct3D 12), is replaced with what Linux can do: an optional 2x AI upscale
// (Real-ESRGAN) and optional frame interpolation (RIFE), then a normal save.

export const DLSS_FPS = [0, 30, 50, 60, 120] // what the DLSS program accepts
export const CLOUD_FPS = [0, 48, 72, 120] // RIFE multiplies 24 fps by a whole number
export const CLOUD_UPSCALER = 'RealESRGAN_x2plus.pth'
export const UPSCALER_2D_FILE = /^minimax_h3_latent_upscaler_2d/i
export const UPSCALER_2D_ID = 'upscaler2d' // its models.json id
// Settings → Your PC → Latent upscaler: what a finish's latent upscale uses. 2D when its model is on this PC (the
// default), else the 3D one; sharpness 1 (most faithful) to 6 (sharpest).
export function upscalerPick(s = {}) {
  const sharpness = Math.min(6, Math.max(1, Math.round(Number(s.upscaleSharpness) || 1)))
  return { use: s.latentUpscaler === '3d' ? '3d' : '2d', sharpness }
}

// What adaptGraph's 2D node sends. LBH's pack had another 2D node before 2026-11-10 (the commit Setup installed until 1.3.1 is one):
// it wants "scale" and takes none of the size, sharpness or chunking inputs, so ComfyUI refuses the whole finish after
// it (GitHub #145). A node that requires anything not in this list counts as too old, and finishes use the 3D one.
const SENT_2D = ['latent', 'model_name', 'mode', 'sharpness', 'align', 'temporal_chunking', 'force_unload', 'device', 'precision']
const takes2d = (node) => !!node && Object.keys(node.input?.required || {}).every((k) => SENT_2D.includes(k))

const isLink = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string'
const MODEL_FILE = /\.(safetensors|gguf|sft|pth|pt|ckpt|bin)$/i

// What the target ComfyUI has, from /object_info and /system_stats.
export function capabilities(objectInfo, systemStats) {
  const spec = objectInfo.UpscaleModelLoader?.input?.required?.model_name
  const upscalers = (Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options) || [] // old and new combo formats
  return {
    // ComfyUI reports Python's os.name ('nt') on some versions and sys.platform ('win32') on others
    posix: !['nt', 'win32'].includes(systemStats?.system?.os),
    dlss: !!objectInfo.DLSS5_Enhance_Video,
    rife: !!objectInfo['RIFE VFI'],
    upscale2x: !!objectInfo.DLSS5_Enhance_Video || upscalers.includes(CLOUD_UPSCALER),
    fps: objectInfo.DLSS5_Enhance_Video ? DLSS_FPS : objectInfo['RIFE VFI'] ? CLOUD_FPS : [0],
    // ComfyUI 0.44+ has the H3 latent upscaler built in (the same LBH weights, from models/latent_upscale_models)
    coreUpscaler: !!(objectInfo.MiniMaxH3LatentUpscaleWithModel && objectInfo.LatentUpscaleModelLoader),
    // LBH's 2D latent upscaler (Seed Hunter v3.6's pick: sharper and closer than the 3D one at most sizes, with a
    // sharpness 1 to 6): its node from the same LBH pack, and the file ComfyUI lists for it (null until downloaded, and
    // while the pack is too old to run it)
    upscaler2dNode: takes2d(objectInfo.MinimaxH3LatentUpscalerNode2D),
    upscaler2d: !takes2d(objectInfo.MinimaxH3LatentUpscalerNode2D) ? null : comboOptions(objectInfo.MinimaxH3LatentUpscalerNode2D?.input?.required?.model_name).find((o) => UPSCALER_2D_FILE.test(String(o).replace(/\\/g, '/').split('/').pop())) || null,
    // several characters in one shot, each with their own LoRA (castloras.js): IV Studio's own node, pack version 6
    h3Cast: !!objectInfo.IVH3Cast,
    // KJNodes' per-step preview with H3's tiny VAE (models/vae_approx/taeh3.safetensors), for live previews
    livePreview: comboOptions(objectInfo.ModelPreviewOverrideKJ?.input?.optional?.tiny_vae).includes(LIVE_TAE),
    // the same node for everything else (sequences, pictures, Replace, effects...), with whichever tiny VAEs there are
    previewNode: !!objectInfo.ModelPreviewOverrideKJ,
    tinyVaes: comboOptions(objectInfo.ModelPreviewOverrideKJ?.input?.optional?.tiny_vae)
  }
}
const comboOptions = (spec) => (Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options) || []

// Live previews: the model that feeds a guider is wrapped in KJNodes' ModelPreviewOverrideKJ, which sends a small
// picture of each step over ComfyUI's websocket (kj_preview_override) to the client that queued the prompt.
// Previews wrap the preview guider (node 14). A finish wraps the 2 MP pass's guider (26) too, and 14 for when
// ComfyUI has dropped the preview from its cache and renders it again first. Guiders fed by a different model
// than the first are left alone, and a guider missing from the graph is skipped.
export const LIVE_TAE = 'taeh3.safetensors'
export const LIVE_NODE = 'iv_live'
export function withLivePreview(graph, { guiders = ['14'], size = 448 } = {}) {
  const g = structuredClone(graph)
  if (g[LIVE_NODE]) return g
  const present = guiders.filter((id) => g[id]?.inputs?.model)
  if (!present.length) return g
  const model = g[present[0]].inputs.model
  g[LIVE_NODE] = { class_type: 'ModelPreviewOverrideKJ', inputs: { model, max_resolution: size, jpeg_quality: 72, suppress_default_preview: true, preview_frames: 1, preview_fps: 12, tiny_vae: LIVE_TAE } }
  for (const id of present) if (JSON.stringify(g[id].inputs.model) === JSON.stringify(model)) g[id].inputs.model = [LIVE_NODE, 0]
  return g
}

// Live previews for any other graph (sequences' one takes and retakes, pictures, Replace and Remake, effects,
// reframes, LTX shots...): the model of every node that samples is wrapped, one preview node per distinct model.
// The step pictures use a tiny VAE that matches the model when there is one (taeh3 for H3 video, taesdxl for
// SDXL), else ComfyUI's own latent-to-colour preview, rougher but enough to see the picture take shape.
const SAMPLES = /^(BasicGuider|CFGGuider|DualCFGGuider|LTXVDualCFGGuider|KSampler|KSamplerAdvanced|SamplerCustom|H3MultishotSampler|IVMultishotTake|H3Retake)$/
export function withLivePreviewAll(graph, { tinyVaes = [], size = 448 } = {}) {
  const g = structuredClone(graph)
  if (Object.keys(g).some((k) => k.startsWith(LIVE_NODE))) return g
  const tinyFor = (link) => {
    // follow the model back through LoRAs and patches to the file it was loaded from
    for (let at = link, n = 0; isLink(at) && n < 40; n++) {
      const node = g[at[0]]
      if (!node) break
      const c = node.class_type
      if (c === 'UNETLoader' || c === 'UnetLoaderGGUF') {
        const name = String(node.inputs.unet_name || '')
        return /h3|minimax/i.test(name) && !/image/i.test(name) && tinyVaes.includes(LIVE_TAE) ? LIVE_TAE : 'none'
      }
      if (c === 'CheckpointLoaderSimple') return tinyVaes.includes('taesdxl_decoder.safetensors') ? 'taesdxl_decoder.safetensors' : 'none'
      at = node.inputs.model
    }
    return 'none'
  }
  const wrapped = new Map() // the model link, as JSON -> its preview node
  for (const [id, node] of Object.entries(g)) {
    if (!SAMPLES.test(node.class_type) || !isLink(node.inputs?.model)) continue
    const key = JSON.stringify(node.inputs.model)
    if (!wrapped.has(key)) {
      const name = wrapped.size ? `${LIVE_NODE}_${wrapped.size + 1}` : LIVE_NODE
      g[name] = { class_type: 'ModelPreviewOverrideKJ', inputs: { model: node.inputs.model, max_resolution: size, jpeg_quality: 72, suppress_default_preview: true, preview_frames: 1, preview_fps: 12, tiny_vae: tinyFor(node.inputs.model) } }
      wrapped.set(key, name)
    }
    g[id].inputs.model = [wrapped.get(key), 0]
  }
  return g
}

function slashes(v) {
  return typeof v === 'string' && MODEL_FILE.test(v) ? v.replace(/\\/g, '/') : v
}

function fixLoraState(v) {
  try {
    const s = JSON.parse(v)
    if (!Array.isArray(s.loras)) return v
    s.loras = s.loras.map((l) => ({ ...l, name: slashes(l.name) }))
    return JSON.stringify(s)
  } catch {
    return v
  }
}

// Model names with forward slashes, for a ComfyUI on Linux or a Mac (it lists "MiniMax H3/tess/x.safetensors", never
// with backslashes): every model-file input, and the LoRA list inside a LoraLoaderState. In place; returns the graph.
// Comfy.submit runs it on every graph for such a ComfyUI, so pictures, music, effects and a character's LoRA find
// their files there too, not only shots.
export function posixModelNames(g) {
  for (const node of Object.values(g || {})) {
    for (const [k, v] of Object.entries(node?.inputs || {})) {
      if (k === 'LoraLoaderState' && typeof v === 'string') node.inputs[k] = fixLoraState(v)
      else node.inputs[k] = slashes(v)
    }
  }
  return g
}

// A value or the value of the primitive node a link points at.
function resolve(g, v) {
  if (!isLink(v)) return v
  const n = g[v[0]]
  if (!n) return undefined
  const i = n.inputs
  return i.value ?? i.int ?? i.float ?? i.number ?? i.seed
}

// upscaleSize: a finish's size after the latent upscale (plan.js resolved.upscaleSize). With it, on a ComfyUI that
// has the built-in upscaler, the LBH node pack's upscaler becomes ComfyUI's own: the same model and size, faster,
// without its memory spikes. Without it, or on an older ComfyUI, the LBH node stays.
// upscaler (upscalerPick): with use '2d' and the 2D model on this ComfyUI, every LBH 3D upscale becomes LBH's 2D
// node at the same size (its mode inputs kept), at the picked sharpness; it then stays the LBH node (ComfyUI's own
// loader is the 3D one). With '3d', or without the 2D model, nothing changes.
export function adaptGraph(graph, caps, { upscaleSize = null, upscaler = null } = {}) {
  const g = structuredClone(graph)
  if (upscaler?.use === '2d' && caps.upscaler2d && caps.upscaler2dNode) {
    for (const [id, node] of Object.entries(g)) {
      if (node.class_type !== 'MinimaxH3LatentUpscaler3D') continue
      const inp = node.inputs || {}
      const mode = Object.fromEntries(Object.entries(inp).filter(([k]) => k === 'mode' || k.startsWith('mode.')))
      g[id] = {
        class_type: 'MinimaxH3LatentUpscalerNode2D',
        inputs: { latent: inp.latent, model_name: caps.upscaler2d, ...mode, sharpness: upscaler.sharpness || 1, align: inp.align ?? 32, temporal_chunking: inp.enable_temporal_chunking === false ? 'single pass' : 'chunked', ...(inp.enable_temporal_chunking === false ? {} : { 'temporal_chunking.chunk_frames': 32 }), force_unload: inp.force_unload ?? true, device: inp.device || 'cuda', precision: inp.precision || 'fp16' },
        _meta: { ...(node._meta || {}), title: 'Minimax H3 Latent Upscaler (2D)' }
      }
    }
  }
  if (caps.coreUpscaler && upscaleSize) {
    for (const [id, node] of Object.entries(g)) {
      if (node.class_type !== 'MinimaxH3LatentUpscaler3D') continue
      const load = `${id}_core_load`
      g[load] = { class_type: 'LatentUpscaleModelLoader', inputs: { model_name: node.inputs.model_name } }
      g[id] = { class_type: 'MiniMaxH3LatentUpscaleWithModel', inputs: { model: [load, 0], samples: node.inputs.latent, width: upscaleSize.width, height: upscaleSize.height } }
    }
  }
  if (caps.posix) posixModelNames(g)
  if (!caps.dlss) {
    for (const [id, node] of Object.entries(g)) {
      if (node.class_type !== 'DLSS5_Enhance_Video') continue
      const inp = node.inputs
      const scale = Number(resolve(g, inp.Scale)) || 1
      const fps = Number(resolve(g, inp['Target FPS'])) || 0
      const load = `${id}_cl_load`
      g[load] = { class_type: 'VHS_LoadVideoPath', inputs: { video: inp['Video Path'], force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1, format: 'AnimateDiff' } }
      let img = [load, 0]
      if (scale > 1 && caps.upscale2x) {
        g[`${id}_cl_upm`] = { class_type: 'UpscaleModelLoader', inputs: { model_name: CLOUD_UPSCALER } }
        g[`${id}_cl_up`] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: [`${id}_cl_upm`, 0], image: img } }
        img = [`${id}_cl_up`, 0]
      }
      let rate = 24
      if (fps > 24 && caps.rife) {
        const mult = Math.max(2, Math.round(fps / 24))
        g[`${id}_cl_rife`] = { class_type: 'RIFE VFI', inputs: { ckpt_name: 'rife47.pth', frames: img, clear_cache_after_n_frames: 10, multiplier: mult, fast_mode: true, ensemble: true, scale_factor: 1 } }
        img = [`${id}_cl_rife`, 0]
        rate = 24 * mult
      }
      g[`${id}_cl_name`] = { class_type: 'StringConcatenate', inputs: { string_a: `${inp['Output Directory'] || 'H3/final'}/`, string_b: inp['Filename Prefix'] ?? 'iv_studio', delimiter: '' } }
      g[`${id}_cl_save`] = {
        class_type: 'VHS_VideoCombine',
        inputs: { images: img, audio: [load, 2], frame_rate: rate, loop_count: 0, filename_prefix: [`${id}_cl_name`, 0], format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 17, save_metadata: true, trim_to_audio: false, pingpong: false, save_output: true }
      }
      // The DLSS node's id now answers with the saved file's path, so everything after it is unchanged.
      g[id] = { class_type: 'VHS_SelectFilename', inputs: { filenames: [`${id}_cl_save`, 0], index: -1 } }
    }
  }
  return g
}
