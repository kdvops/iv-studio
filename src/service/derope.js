// Deroping (temporal latent upscaling) for a finish: HyRo34's MiniMax H3 Temporal Upscaler v2.0.0
// (github.com/HyRo34/Minimax-H3-Temporal-Latent-Upscaler) finds the fast-moving 17-frame blocks of the picked take's
// latent, stretches only those up to 4x in time with BobMcoy's de-smear checkpoint, draws that burst again in two
// steps, joins it back, then upscales and polishes the whole take at the final size and decodes back to 24 fps
// (the hold map). Fast motion and faces far away come out cleaner; calm takes skip the redraw.
// Its graph follows the pack's own "02 Unified Production" workflow, on IV Studio's model (node 8), VAE (3) and
// the conditioning the template's 2 MP pass would have used (node 26's, 1104 or what the groups rewired it to). The final keeps the take's own sound (or the person's recording): the redraw happens on the
// stretched timeline, so new sound from it wouldn't line up.
//
// Opt-in: the checkpoint is CC BY-NC 4.0 (non-commercial), so IV Studio installs the pack and downloads the model
// only after the person accepts that licence (settings.optIns.derope), never in Install missing node packs or a
// bulk download (models.json "optIn": "derope").

export const DEROPE_ID = 'derope'
export const DEROPE_MODEL_ID = 'h3_derope_v2'
export const DEROPE_CHECKPOINT = 'minimax_h3_temporal_upscaler_4x_desmear_v2_bf16.safetensors'
// its spatial step: the LBH 3D upscaler by name (renamed to this PC's copy like any model). Left on 'auto', the pack
// ranks the latent upscalers by name and would take the 2D one once it's downloaded, a pairing nobody has tested.
export const DEROPE_SPATIAL = 'minimax_h3_latent_upscaler_3d_conv_v1_fp16.safetensors'
export const DEROPE_CLASSES = ['MiniMaxH3TemporalUpscaler', 'MiniMaxH3CropMotionWindow', 'MiniMaxH3MergeMotionWindow', 'MiniMaxH3UpscaleSchedule', 'MiniMaxH3DMADReNoiseSampler', 'MiniMaxH3TemporalVAEDecode']

// What the person reads and accepts before anything is installed (the window's licence card, Setup, the guide)
export const DEROPE_LICENCE = {
  version: 1,
  name: 'CC BY-NC 4.0',
  url: 'https://creativecommons.org/licenses/by-nc/4.0/',
  model: 'https://huggingface.co/BobMcoy/MinimaxH3_Temporal_Upscaler4x',
  pack: 'https://github.com/HyRo34/Minimax-H3-Temporal-Latent-Upscaler',
  title: 'Deroping uses a non-commercial model',
  lines: [
    'Deroping cleans up fast motion and faces far away in a finish. It uses BobMcoy’s MiniMax H3 temporal upscaler (based on George0667’s), which is licensed CC BY-NC 4.0: non-commercial use only.',
    'Don’t use deroped finals in paid client work, ads or anything you sell. For those, finish without deroping.',
    'Turning it on installs HyRo34’s MiniMax H3 Temporal Upscaler node pack (v2.0.0, pinned) into ComfyUI and downloads the 0.7 GB model into models/h3_temporal_models. The node pack needs ComfyUI 0.48 or newer.',
    'IV Studio doesn’t make or own these files; their authors’ own terms apply.'
  ]
}

// The spatial scale the pack's upscaler needs to reach the finish's megapixels from the take's size (1 to 3, in 0.05
// steps), and the size it makes: width and height times the scale, each to a multiple of 32 (672x384 at 2.85 is
// 1920x1088, as the pack's own guide says).
export function deropeScale(width, height, megapixels) {
  const raw = Math.sqrt((megapixels * 1e6) / (width * height))
  const scale = Math.min(3, Math.max(1, Math.round(raw * 20) / 20))
  const to32 = (v) => Math.max(32, Math.round((v * scale) / 32) * 32)
  return { scale, width: to32(width), height: to32(height) }
}

// The finish graph's changes (plan.patch, applied by applyPatch): new nodes 2101-2111, node 27 (the second pass's
// sampler) reading the pack's polish pass, node 28 becoming the pack's temporal decode, and the template's own
// latent upscale (20-22, 24-26) left out. Node 23 (the finish's seed) is shared by both redraws, as in the pack's guide.
export function deropePatch({ width, height, megapixels }) {
  const { scale } = deropeScale(width, height, megapixels)
  const add = (class_type, inputs) => ({ add: true, class_type, inputs })
  return {
    // 1. find the fast blocks and stretch them in time (the picked take's latent, node 90)
    2101: add('MiniMaxH3TemporalUpscaler', { samples: ['90', 0], conditioning: { copyOf: ['26', 'conditioning'] }, checkpoint: DEROPE_CHECKPOINT, motion_mode: 'auto_adaptive_4x (1x/2x/3x/4x)', spatial_scale: 1.0, spatial_checkpoint: 'auto', manual_ranges: '', four_x_method: 'auto', latent_sharpen: 0.0, hold_map_override: '' }),
    // 2. draw the burst again in two steps (calm takes get 0 steps), then put it back
    2102: add('MiniMaxH3CropMotionWindow', { samples: ['2101', 0], conditioning: ['2101', 1], handle_blocks: 1 }),
    2103: add('MiniMaxH3UpscaleSchedule', { model: ['8', 0], samples: ['2102', 0], scheduler: 'distilled_2step', total_steps: 12, inject: 0.42, skip_if_unmasked: true }),
    2104: add('MiniMaxH3DMADReNoiseSampler', { s_noise: 1.0 }),
    2105: add('BasicGuider', { model: ['8', 0], conditioning: ['2102', 1] }),
    2106: add('SamplerCustomAdvanced', { noise: ['23', 0], guider: ['2105', 0], sampler: ['2104', 0], sigmas: ['2103', 0], latent_image: ['2102', 0] }),
    2107: add('MiniMaxH3MergeMotionWindow', { full_samples: ['2101', 0], sampled_crop: ['2106', 0], stitch_plan: ['2102', 2] }),
    // 3. the final size: the pack's own spatial step (it keeps the stretched timeline), then a one-step polish
    2108: add('MiniMaxH3TemporalUpscaler', { samples: ['2107', 0], conditioning: ['2101', 1], checkpoint: DEROPE_CHECKPOINT, motion_mode: 'off (spatial only)', spatial_scale: scale, spatial_checkpoint: DEROPE_SPATIAL, manual_ranges: '', four_x_method: 'auto', latent_sharpen: 0.2, hold_map_override: '' }),
    2109: add('MiniMaxH3UpscaleSchedule', { model: ['8', 0], samples: ['2108', 0], scheduler: 'distilled_1step_polish', total_steps: 12, inject: 0.42, skip_if_unmasked: true }),
    2110: add('BasicGuider', { model: ['8', 0], conditioning: ['2108', 1] }),
    2111: add('KSamplerSelect', { sampler_name: 'euler' }),
    27: { inputs: { noise: ['23', 0], guider: ['2110', 0], sampler: ['2111', 0], sigmas: ['2109', 0], latent_image: ['2108', 0] } },
    // 4. decode back to the take's own 24 fps frames
    28: { class_type: 'MiniMaxH3TemporalVAEDecode', inputs: { samples: ['27', 0], vae: ['3', 0], hold_map: ['2101', 2], trim_tail_padding: true, unload_models_first: true, post_sharpen: 0.06 } },
    20: { drop: true },
    21: { drop: true },
    22: { drop: true },
    24: { drop: true },
    25: { drop: true },
    26: { drop: true }
  }
}

// Is deroping ready on this ComfyUI? object_info has the pack's nodes and lists the checkpoint.
export function deropeReady(info) {
  const missing = DEROPE_CLASSES.filter((c) => !info?.[c])
  const listed = info?.MiniMaxH3TemporalUpscaler?.input?.required?.checkpoint
  const files = Array.isArray(listed?.[0]) ? listed[0] : listed?.[1]?.options || []
  const model = files.some((f) => String(f).split(/[\\/]/).pop() === DEROPE_CHECKPOINT)
  return { ready: !missing.length && model, missing, model }
}

// The licence acceptance the settings hold (settings.optIns.derope), current only for this licence version
export function deropeAccepted(settings) {
  const a = settings?.optIns?.[DEROPE_ID]
  return !!a?.accepted && Number(a.version) === DEROPE_LICENCE.version
}
