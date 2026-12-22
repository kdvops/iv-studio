// LBH's 2D latent upscaler (Seed Hunter v3.6's pick): ComfyUI's node and model are detected, a finish's 3D upscale
// becomes the 2D node at the same size and the picked sharpness, 3D stays when picked or when the 2D model is
// missing, the 3D model entry never takes the 2D file, and deroping keeps the 3D one for its spatial step.
import fs from 'node:fs'
import { adaptGraph, capabilities, upscalerPick, UPSCALER_2D_ID } from '../src/service/remote.js'
import { modelFileMap, resolveModel } from '../src/service/setup.js'
import { DEROPE_SPATIAL, deropePatch } from '../src/service/derope.js'

let passed = 0
let failed = 0
const check = (name, ok, more = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
}

const F2D = 'minimax_h3_latent_upscaler_2d_conv_v1_fp16.safetensors'
const F3D = 'minimax_h3_latent_upscaler_3d_conv_v1_fp16.safetensors'
const combo = (options) => ['COMBO', { options }]
// /object_info as this pack and ComfyUI give it (new combo format, as his ComfyUI 0.48.2 answers)
const info = (files, { node2d = true } = {}) => ({
  MinimaxH3LatentUpscaler3D: { input: { required: { model_name: combo(files) } } },
  ...(node2d ? { MinimaxH3LatentUpscalerNode2D: { input: { required: { model_name: combo(files) } } } } : {})
})
const stats = { system: { os: 'nt' } }
const template = JSON.parse(fs.readFileSync(new URL('../resources/workflows/iv_studio_api.json', import.meta.url), 'utf8'))
const manifest = JSON.parse(fs.readFileSync(new URL('../resources/models.json', import.meta.url), 'utf8'))

// ---------- detection ----------
let caps = capabilities(info([F3D, `Minimax H3\\${F2D}`]), stats)
check('the 2D node and its model are found (a file in a subfolder too)', caps.upscaler2dNode && caps.upscaler2d === `Minimax H3\\${F2D}`, JSON.stringify(caps.upscaler2d))
caps = capabilities(info([F3D]), stats)
check('without the 2D model: none', caps.upscaler2dNode && caps.upscaler2d === null)
caps = capabilities(info([F3D, F2D], { node2d: false }), stats)
check('an LBH pack too old for the 2D node: none', !caps.upscaler2dNode && caps.upscaler2d === null)

// ---------- the pick ----------
check('settings: 2D unless 3D is picked, sharpness 1 by default', JSON.stringify(upscalerPick({})) === '{"use":"2d","sharpness":1}' && upscalerPick({ latentUpscaler: '3d' }).use === '3d' && upscalerPick({ latentUpscaler: 'auto' }).use === '2d')
check('sharpness is held to 1 to 6', upscalerPick({ upscaleSharpness: 9 }).sharpness === 6 && upscalerPick({ upscaleSharpness: 0 }).sharpness === 1 && upscalerPick({ upscaleSharpness: '3' }).sharpness === 3)

// ---------- a finish graph ----------
const with2d = capabilities(info([F3D, F2D]), stats)
let g = adaptGraph(template, with2d, { upscaler: { use: '2d', sharpness: 3 } })
const n = g['21']
check("the finish's 3D upscale becomes the 2D node", n.class_type === 'MinimaxH3LatentUpscalerNode2D', n.class_type)
check('same input latent and the same size (megapixels mode kept)', JSON.stringify(n.inputs.latent) === JSON.stringify(template['21'].inputs.latent) && n.inputs.mode === 'megapixels' && JSON.stringify(n.inputs['mode.megapixels']) === JSON.stringify(template['21'].inputs['mode.megapixels']))
check('the 2D model, the picked sharpness and chunked frames', n.inputs.model_name === F2D && n.inputs.sharpness === 3 && n.inputs.temporal_chunking === 'chunked' && n.inputs['temporal_chunking.chunk_frames'] === 32)
check('align, unload, device and precision as the 3D node had them', n.inputs.align === 32 && n.inputs.force_unload === true && n.inputs.device === 'cuda' && n.inputs.precision === 'fp16')
check('no 3D-only input is left on it', !('enable_temporal_chunking' in n.inputs))
const plain = adaptGraph(template, with2d, {})
check('nothing else in the graph changes (against the same graph adapted without the pick)', Object.keys(plain).length === Object.keys(g).length && Object.keys(g).every((k) => k === '21' || JSON.stringify(g[k]) === JSON.stringify(plain[k])))
check('the template itself is untouched', template['21'].class_type === 'MinimaxH3LatentUpscaler3D')

g = adaptGraph(template, with2d, { upscaler: { use: '3d', sharpness: 3 } })
check('3D picked: the 3D node stays', g['21'].class_type === 'MinimaxH3LatentUpscaler3D')
g = adaptGraph(template, capabilities(info([F3D]), stats), { upscaler: { use: '2d', sharpness: 1 } })
check('2D picked but its model missing: the 3D node stays', g['21'].class_type === 'MinimaxH3LatentUpscaler3D')
g = adaptGraph(template, with2d, {})
check('callers that pass no pick (tests, older code) keep the 3D node', g['21'].class_type === 'MinimaxH3LatentUpscaler3D')

// ComfyUI's own upscaler (0.44+) replaces the 3D LBH node; with 2D picked and present, 2D wins
const core = { ...with2d, coreUpscaler: true }
g = adaptGraph(template, core, { upscaleSize: { width: 1888, height: 1056 }, upscaler: { use: '2d', sharpness: 2 } })
check('with ComfyUI’s built-in upscaler too, 2D is used and the built-in swap is skipped', g['21'].class_type === 'MinimaxH3LatentUpscalerNode2D' && !g['21_core_load'])
g = adaptGraph(template, core, { upscaleSize: { width: 1888, height: 1056 }, upscaler: { use: '3d', sharpness: 2 } })
check('3D picked: the built-in swap still happens as before', g['21'].class_type === 'MiniMaxH3LatentUpscaleWithModel' && g['21_core_load'])

// ---------- models.json ----------
const m2 = manifest.models.find((m) => m.id === UPSCALER_2D_ID)
const m3 = manifest.models.find((m) => m.id === 'upscaler')
check('the 2D model is in Setup’s list, optional, pinned, with its size and hash', m2 && m2.optional === true && m2.match === F2D && m2.folder === 'latent_upscale_models' && /\/resolve\/[0-9a-f]{40}\//.test(m2.url) && m2.size === 364308928 && /^[0-9a-f]{64}$/.test(m2.sha256))
check('its licence is Apache-2.0', m2?.license === 'Apache-2.0')
check('the 3D entry never takes the 2D file as its own version', resolveModel(m3, [F2D]) === null && resolveModel(m3, ['minimax_h3_latent_upscaler_3d_bf16.safetensors'])?.how === 'version')
const map = modelFileMap({ models: [m3, m2] }, info([`Minimax H3\\minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors`, F3D]))
check('a bf16 2D copy in a subfolder is named as this ComfyUI lists it', map[F2D] === 'Minimax H3\\minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors', JSON.stringify(map))

// ---------- deroping keeps the 3D one ----------
const p = deropePatch({ width: 864, height: 480, megapixels: 2 })
const nodes = JSON.stringify(p)
check("deroping's spatial step names the 3D upscaler, not 'auto' (which would pick up the 2D file)", DEROPE_SPATIAL === F3D && nodes.includes(`"spatial_checkpoint":"${F3D}"`), nodes.slice(0, 200))

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
