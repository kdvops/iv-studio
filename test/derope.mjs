// Deroping in a finish (derope.js): HyRo34's MiniMax H3 Temporal Upscaler v2.0.0 replaces the 2 MP pass, following
// the pack's own 02 Unified Production workflow. Opt-in only: its model is CC BY-NC 4.0, so neither Install missing
// node packs nor any model download gets it before the person accepts that licence. Graphs and gates only: nothing
// renders here, and the pack's nodes are checked against the class names and inputs of its v2.0.0 source.
//   node test/derope.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { applyPatch, planFinish, planPreviews } from '../src/service/plan.js'
import { buildPrompt, checkPrompt } from '../src/service/graph.js'
import { missingPacks } from '../src/service/nodepacks.js'
import { ModelInstaller } from '../src/service/models.js'
import { DEROPE_CHECKPOINT, DEROPE_CLASSES, DEROPE_LICENCE, DEROPE_MODEL_ID, deropeAccepted, deropePatch, deropeReady, deropeScale } from '../src/service/derope.js'

const template = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.json', 'utf8'))
const meta = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.groups.json', 'utf8'))
const manifest = JSON.parse(fs.readFileSync('resources/models.json', 'utf8'))
const chars = [{ id: 'tess', name: 'Tess', lora: 'tess.safetensors', strength: 0.8, trigger: 't3ss4' }]
const text = { mode: 'text', prompt: 'A dancer spins fast across a rooftop.', character: 'none', seconds: 5 }

let n = 0
let failed = 0
const ok = (name, fn) => {
  n++
  try {
    fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}
const graphOf = (finish) => applyPatch(buildPrompt(template, meta, finish.groups, finish.values), finish.patch)

// what every new node's inputs must be, from the pack's v2.0.0 source (240ba87c, __init__.py define_schema)
const SCHEMA = {
  MiniMaxH3TemporalUpscaler: ['samples', 'conditioning', 'checkpoint', 'motion_mode', 'spatial_scale', 'spatial_checkpoint', 'manual_ranges', 'four_x_method', 'latent_sharpen', 'hold_map_override'],
  MiniMaxH3CropMotionWindow: ['samples', 'conditioning', 'handle_blocks'],
  MiniMaxH3MergeMotionWindow: ['full_samples', 'sampled_crop', 'stitch_plan'],
  MiniMaxH3UpscaleSchedule: ['model', 'samples', 'scheduler', 'total_steps', 'inject', 'skip_if_unmasked'],
  MiniMaxH3DMADReNoiseSampler: ['s_noise'],
  MiniMaxH3TemporalVAEDecode: ['samples', 'vae', 'hold_map', 'trim_tail_padding', 'unload_models_first', 'post_sharpen']
}
const MOTION_MODES = ['auto_adaptive_4x (1x/2x/3x/4x)', 'auto_adaptive (1x/2x/3x)', 'auto_2x', 'auto_3x', 'auto_4x', 'full_2x', 'full_3x', 'full_4x', 'off (spatial only)', 'manual']
const SCHEDULERS = ['dmad_6step', 'dmad_5step', 'dmad_4step', 'distilled_2step', 'distilled_3step', 'distilled_1step_desmear', 'distilled_2step_polish', 'distilled_1step_polish', 'beta', 'simple', 'normal', 'sgm_uniform', 'karras', 'exponential']

ok('without deroping, a finish is exactly what it was (no patch of its own, the template’s 2 MP pass)', () => {
  const p = planPreviews(text, chars)
  const f = planFinish(p, {})
  assert.equal(f.patch, p.patch)
  const g = graphOf(f)
  assert.equal(g['21'].class_type, 'MinimaxH3LatentUpscaler3D')
  assert.equal(g['28'].class_type, 'VAEDecode')
  assert.ok(!('2101' in g))
  assert.equal(f.resolved.deroped, undefined)
})

ok('a deroped finish follows the pack’s guide: stretch, crop, 2-step redraw, merge, spatial, 1-step polish, temporal decode', () => {
  const p = planPreviews(text, chars)
  const f = planFinish(p, { derope: true, megapixels: 2 })
  const g = graphOf(f)
  assert.deepEqual(checkPrompt(g), [], 'every link points at a node that is there')
  assert.equal(g['2101'].class_type, 'MiniMaxH3TemporalUpscaler')
  assert.deepEqual(g['2101'].inputs.samples, ['90', 0], 'the picked take’s own latent')
  assert.deepEqual(g['2101'].inputs.conditioning, buildPrompt(template, meta, f.groups, f.values)['26'].inputs.conditioning, 'the conditioning the 2 MP pass would have had')
  assert.equal(g['2101'].inputs.motion_mode, 'auto_adaptive_4x (1x/2x/3x/4x)')
  assert.equal(g['2101'].inputs.spatial_scale, 1.0)
  assert.equal(g['2103'].inputs.scheduler, 'distilled_2step')
  assert.equal(g['2103'].inputs.inject, 0.42)
  assert.deepEqual(g['2106'].inputs.sampler, ['2104', 0], 'the DMAD re-noise sampler for the burst')
  assert.deepEqual(g['2107'].inputs, { full_samples: ['2101', 0], sampled_crop: ['2106', 0], stitch_plan: ['2102', 2] })
  assert.equal(g['2108'].inputs.motion_mode, 'off (spatial only)')
  assert.deepEqual(g['2108'].inputs.samples, ['2107', 0])
  assert.equal(g['2109'].inputs.scheduler, 'distilled_1step_polish')
  assert.equal(g['2111'].inputs.sampler_name, 'euler')
  assert.deepEqual(g['27'].inputs, { noise: ['23', 0], guider: ['2110', 0], sampler: ['2111', 0], sigmas: ['2109', 0], latent_image: ['2108', 0] })
  assert.equal(g['28'].class_type, 'MiniMaxH3TemporalVAEDecode')
  assert.deepEqual(g['28'].inputs.hold_map, ['2101', 2], 'decoded back to the take’s 24 fps by the first stretch’s hold map')
  assert.deepEqual(g['28'].inputs.vae, ['3', 0], 'IV Studio’s own H3 VAE')
  for (const id of ['20', '21', '22', '24', '25', '26']) assert.ok(!(id in g), `the template’s own latent upscale node ${id} is left out`)
  assert.deepEqual(g['30'].inputs.images, ['28', 0], 'the video is made from the deroped frames')
  assert.equal(f.resolved.deroped, true)
})

ok('every new node uses the pack’s real class names, inputs and choices', () => {
  const g = graphOf(planFinish(planPreviews(text, chars), { derope: true }))
  for (const [id, node] of Object.entries(g)) {
    if (!SCHEMA[node.class_type]) continue
    assert.deepEqual(Object.keys(node.inputs).sort(), [...SCHEMA[node.class_type]].sort(), `${id} ${node.class_type}`)
    if (node.class_type === 'MiniMaxH3TemporalUpscaler') {
      assert.ok(MOTION_MODES.includes(node.inputs.motion_mode))
      assert.equal(node.inputs.checkpoint, DEROPE_CHECKPOINT)
      assert.ok(node.inputs.spatial_scale >= 1 && node.inputs.spatial_scale <= 3)
    }
    if (node.class_type === 'MiniMaxH3UpscaleSchedule') assert.ok(SCHEDULERS.includes(node.inputs.scheduler))
  }
  assert.deepEqual([...new Set(Object.values(g).map((x) => x.class_type).filter((c) => SCHEMA[c]))].sort(), [...DEROPE_CLASSES].sort())
})

ok('a deroped final keeps the take’s own sound (New sound would be drawn on the stretched timeline); a recording stays', () => {
  const p = planPreviews(text, chars)
  const f = planFinish(p, { derope: true, audio: 'pass' })
  assert.equal(f.finish.audio, 'preview')
  assert.ok(f.groups.includes('audio_preview'))
  assert.deepEqual(graphOf(f)['811'].inputs.samples, ['90', 0])
  const voiced = planPreviews({ ...text, voiceLine: { file: 'line.wav' } }, chars)
  assert.equal(planFinish(voiced, { derope: true, audio: 'voice' }).finish.audio, 'voice')
})

ok('the final size: the pack’s spatial scale to the finish’s megapixels, each side to 32 (its guide: 672x384 at 2.85 is 1920x1088)', () => {
  assert.deepEqual(deropeScale(672, 384, (1920 * 1088) / 1e6), { scale: 2.85, width: 1920, height: 1088 })
  const s = deropeScale(672, 384, 2)
  assert.equal(s.scale, 2.8)
  assert.deepEqual([s.width % 32, s.height % 32], [0, 0])
  assert.equal(deropeScale(1920, 1088, 2).scale, 1, 'never below 1')
  assert.equal(deropeScale(320, 180, 4).scale, 3, 'never above 3')
  const p = planPreviews(text, chars)
  const f = planFinish(p, { derope: true, megapixels: 2, enhancer: 'none' })
  const want = deropeScale(p.resolved.width, p.resolved.height, 2)
  assert.deepEqual([f.resolved.width, f.resolved.height], [want.width, want.height])
  assert.equal(graphOf(f)['2108'].inputs.spatial_scale, want.scale)
})

ok('deroping needs the second pass and isn’t offered for Continue shots', () => {
  const p = planPreviews(text, chars)
  assert.throws(() => planFinish(p, { derope: true, secondPass: false }), /needs the second pass/)
  const c = planPreviews({ mode: 'continue', prompt: 'x', character: 'none', media: [{ kind: 'video', file: 'minimax_h3/a.mp4' }], continueFull: true }, chars)
  assert.throws(() => planFinish(c, { derope: true }), /Continue shots/)
})

ok('a shot’s own patch (a RefMod or a model swap) is kept alongside deroping’s', () => {
  const p = { ...planPreviews(text, chars), patch: { 8: { inputs: { start_percent: 0.3 } } } }
  const f = planFinish(p, { derope: true })
  assert.deepEqual(f.patch['8'], { inputs: { start_percent: 0.3 } })
  assert.ok(f.patch['2101'])
})

ok('applyPatch: add puts a new node in, drop takes one out, and a change to a missing node is still ignored', () => {
  const g = applyPatch({ 1: { class_type: 'A', inputs: { x: 1 } }, 2: { class_type: 'B', inputs: {} } }, { 3: { add: true, class_type: 'C', inputs: { y: ['1', 0] } }, 2: { drop: true }, 9: { inputs: { z: 1 } } })
  assert.deepEqual(Object.keys(g).sort(), ['1', '3'])
  assert.deepEqual(g['3'], { class_type: 'C', inputs: { y: ['1', 0] } })
})

ok('Install missing node packs never includes the deroping pack unless its opt-in is named', () => {
  const pack = manifest.node_packs.find((p) => p.optIn === 'derope')
  assert.ok(pack, 'the pack is in models.json')
  assert.equal(pack.commit, '240ba87c056679d1314908ba90f277f14579a32e', 'pinned to v2.0.0')
  assert.equal(pack.cloud, false)
  assert.deepEqual([...pack.classes].sort(), [...DEROPE_CLASSES].sort())
  const info = {} // a ComfyUI with no nodes at all: every pack is missing
  assert.ok(!missingPacks(manifest, info).includes(pack))
  assert.ok(missingPacks(manifest, info, { optIn: ['derope'] }).includes(pack))
  assert.ok(missingPacks(manifest, info).length > 5, 'the other packs are still listed')
})

ok('the model can’t be downloaded until the licence is accepted, whoever asks', () => {
  const m = manifest.models.find((x) => x.id === DEROPE_MODEL_ID)
  assert.equal(m.optIn, 'derope')
  assert.equal(m.match, DEROPE_CHECKPOINT)
  assert.equal(m.folder, 'h3_temporal_models')
  assert.match(m.url, /\/resolve\/[0-9a-f]{40}\//, 'pinned to one commit')
  assert.match(m.sha256, /^[0-9a-f]{64}$/)
  assert.equal(m.licence, 'CC BY-NC 4.0')
  const quiet = { comfy: {}, manifest: { models: [m] }, onUpdate: () => {} }
  const no = new ModelInstaller(quiet)
  assert.throws(() => no.enqueue([DEROPE_MODEL_ID]), (err) => err.code === 'opt_in' && /CC BY-NC 4\.0/.test(err.message))
  assert.equal(no.queue.length, 0)
  const yes = new ModelInstaller({ ...quiet, optInOk: (name) => name === 'derope' })
  yes.next = () => {} // don't start a real download
  yes.enqueue([DEROPE_MODEL_ID])
  assert.deepEqual(yes.queue, [DEROPE_MODEL_ID])
})

ok('ready only with all six nodes and the model listed (both of ComfyUI’s combo forms)', () => {
  const nodes = Object.fromEntries(DEROPE_CLASSES.map((c) => [c, { input: { required: {} } }]))
  assert.equal(deropeReady({}).ready, false)
  assert.deepEqual(deropeReady({}).missing, DEROPE_CLASSES)
  const v1 = { ...nodes, MiniMaxH3TemporalUpscaler: { input: { required: { checkpoint: [[DEROPE_CHECKPOINT, 'other.safetensors']] } } } }
  assert.equal(deropeReady(v1).ready, true)
  const v2 = { ...nodes, MiniMaxH3TemporalUpscaler: { input: { required: { checkpoint: ['COMBO', { options: ['sub/' + DEROPE_CHECKPOINT] }] } } } }
  assert.equal(deropeReady(v2).ready, true)
  const noModel = { ...nodes, MiniMaxH3TemporalUpscaler: { input: { required: { checkpoint: [['none']] } } } }
  assert.deepEqual([deropeReady(noModel).ready, deropeReady(noModel).model], [false, false])
})

ok('acceptance counts only for this licence version, and is off by default', () => {
  assert.equal(deropeAccepted({}), false)
  assert.equal(deropeAccepted({ optIns: { derope: null } }), false)
  assert.equal(deropeAccepted({ optIns: { derope: { accepted: '2026-12-17T00:00:00Z', version: DEROPE_LICENCE.version } } }), true)
  assert.equal(deropeAccepted({ optIns: { derope: { accepted: '2026-12-17T00:00:00Z', version: DEROPE_LICENCE.version - 1 } } }), false)
})

ok('the licence card says what it is: non-commercial, the pack, the model, and the links', () => {
  const all = DEROPE_LICENCE.lines.join(' ')
  assert.equal(DEROPE_LICENCE.name, 'CC BY-NC 4.0')
  assert.match(all, /non-commercial/)
  assert.match(all, /HyRo34/)
  assert.match(all, /BobMcoy/)
  assert.match(all, /0\.48/)
  for (const u of [DEROPE_LICENCE.url, DEROPE_LICENCE.model, DEROPE_LICENCE.pack]) assert.match(u, /^https:\/\//)
  assert.ok(!/—/.test(all), 'no long dashes')
})

ok('the patch never touches anything a finish without deroping uses', () => {
  const patch = deropePatch({ width: 672, height: 384, megapixels: 2 })
  const touched = Object.keys(patch).filter((id) => !patch[id].add)
  assert.deepEqual(touched.sort(), ['20', '21', '22', '24', '25', '26', '27', '28'].sort())
})

console.log(`${n - failed} passed, ${failed} failed`)
if (failed) process.exit(1)
