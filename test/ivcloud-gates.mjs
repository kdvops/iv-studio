// Which features run on IV Cloud (plan Task S3, decision D2). The real Studio and its features on a stand-in IV Cloud:
// an IvCloudComfy whose API is a stand-in object here (no network, no ComfyUI, scratch data only). Each feature either
// reaches IV Cloud (a job made with its graph) or refuses with its sentence before anything is sent:
//   runs: shots (hunt; finish with Real-ESRGAN and RIFE; SeedVR2; the free finish), pictures, Sequences, Keyframes,
//   Film it, retake in the editor (its clip uploaded);
//   refuses: the person's own LoRAs and RefMods (until IV Cloud takes them, Task B6), Replace, Reframe, cut-outs, free
//   field, music, sounds, LoRA training, DLSS, Comfy credits partner nodes, turnaround sheets, Refine faces, LTX 2.5,
//   node packs, and (as before on any cloud) deroping, the H3 pass, continuation only of a cloud final, ComfyUI updates;
//   live step pictures are left out of the graph.
// A graph IV Cloud's check refuses (422 graph_rejected) shows its problems in words.
//   node test/ivcloud-gates.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ivcloud-gates-'))
process.env.IV_STUDIO_DATA = path.join(tmp, 'data')
process.env.IV_STUDIO_USER_DATA = path.join(tmp, 'user')
fs.mkdirSync(process.env.IV_STUDIO_DATA, { recursive: true })
fs.mkdirSync(process.env.IV_STUDIO_USER_DATA, { recursive: true })
const DATA = process.env.IV_STUDIO_DATA
const RES = path.resolve('resources')

const { Studio } = await import('../src/service/studio.js')
const { IvCloudComfy, IvCloudError } = await import('../src/service/ivcloud.js')
const { Images } = await import('../src/service/images.js')
const { Productions } = await import('../src/service/productions.js')
const { Keyframes } = await import('../src/service/keyframes.js')
const { Cutouts } = await import('../src/service/cutout.js')
const { Reframes } = await import('../src/service/reframe.js')
const { FreefieldApps } = await import('../src/service/freefield.js')
const { Music } = await import('../src/service/music.js')
const { Sounds } = await import('../src/service/sounds.js')
const { Remake } = await import('../src/service/remake.js')
const { Replace } = await import('../src/service/replace.js')
const { RefMods } = await import('../src/service/refmods.js')
const { Trainings } = await import('../src/service/training.js')
const { Turnarounds } = await import('../src/service/turnaround.js')

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

// the sentences
const OWN = "Your own LoRAs and RefMods don't run on IV Cloud yet. Use this PC or your own cloud."
const CREDITS = "Comfy credits (partner nodes) don't run on IV Cloud. Use this PC or your own cloud."
const here = (what, run = 'runs', where = 'this PC’s ComfyUI') => `${what} ${run} on ${where} or on your own cloud (RunPod, Modal), not on IV Cloud.`
const exactly = (text) => (err) => {
  assert.equal(err.message, text)
  return true
}

// ---------- what IV Cloud carries, as its object_info says ----------
const H3I = 'minimax_h3_image_pruned_int8_convrot.safetensors'
const IVC_LORA = 'MiniMax H3/h3_distill_8step.safetensors' // a LoRA IV Cloud's worker has
const TURBO = 'MiniMax H3/Turbo/minimax_h3_DMAD_4step_full_lora_avg_rank_39_bf16.safetensors' // and the shots' speed LoRA
const combo = (list) => [list]
const INFO = {
  UNETLoader: { input: { required: { unet_name: combo([H3I]) } } },
  CLIPLoader: { input: { required: { clip_name: combo(['qwen3vl_32b_minimax_h3_int8_convrot.safetensors']), type: combo(['minimax', 'qwen_image']) } } },
  VAELoader: { input: { required: { vae_name: combo(['minimax_h3_image_vae_fp16.safetensors']) } } },
  LoraLoaderModelOnly: { input: { required: { lora_name: combo([IVC_LORA, TURBO]) } } },
  KSampler: { input: { required: { sampler_name: combo(['euler']), scheduler: combo(['simple']) } } },
  MiniMaxH3ImageConditioning: { input: { required: {} } },
  ReferenceMultiLatent: { input: { required: {} } },
  'RIFE VFI': { input: { required: {} } },
  UpscaleModelLoader: { input: { required: { model_name: combo(['RealESRGAN_x2plus.pth']) } } },
  SeedVR2LoadDiTModel: { input: { required: { model: combo(['seedvr2_ema_3b_fp16.safetensors']) } } },
  // KJNodes' step pictures are there, so only IV Studio's own rule keeps them out on IV Cloud
  ModelPreviewOverrideKJ: { input: { required: {}, optional: { tiny_vae: combo(['taeh3.safetensors']) } } }
}

// ---------- the stand-in IV Cloud API: keeps every upload and job ----------
const api = {
  base: 'http://127.0.0.1:9/functions/v1/iv-cloud-api/v1',
  token: 'ivcd_stand-in',
  uploaded: [],
  made: [],
  reject: null, // the next createJob answers with this IvCloudError
  async objectInfo(cls) {
    return cls ? (INFO[cls] ? { [cls]: INFO[cls] } : {}) : INFO
  },
  async systemStats() {
    return { system: { os: 'posix' }, devices: [{ name: 'IV Cloud GPU', type: 'cuda' }] }
  },
  async price(estimateSeconds) {
    return { estimate_seconds: estimateSeconds, hold_credits: 12 }
  },
  async uploadFile(file, kind) {
    this.uploaded.push({ file, kind })
    return { id: `up-${this.uploaded.length}`, sha256: 'x' }
  },
  async createJob(job) {
    if (this.reject) {
      const err = this.reject
      this.reject = null
      throw err
    }
    this.made.push(job)
    return { id: `job-${this.made.length}`, status: 'queued', hold_credits: 12 }
  },
  async jobs() {
    return []
  },
  // a finished job, with the signed link of its file
  async job(id) {
    return { id, status: 'finished', comfy_outputs: {}, outputs: [{ filename: 'IV_cloud_00001.mp4', subfolder: 'H3/final', type: 'output', url: 'http://127.0.0.1:9/storage/v1/object/sign/ivc/x.mp4?token=t' }] }
  },
  async fetch() {
    return new Response('the finished video from IV Cloud')
  },
  async cancel() {
    return { status: 'cancelled' }
  }
}

const studio = new Studio({ dataDir: DATA, resourcesDir: RES, comfyUrl: 'http://127.0.0.1:8188', ivCloud: api })
assert.ok(studio.comfy instanceof IvCloudComfy && studio.comfy.ivCloud)
// the person's OK for the price (Task S5 asks for it in the window): agreed here for every run
const send = studio.comfy.submit.bind(studio.comfy)
studio.comfy.submit = (graph, extra, opts = {}) => send(graph, extra, { ...opts, spend: { approvedCredits: 1e6 } })
studio.livePreview = () => true

// the graph of the job one call made on IV Cloud (and that it made exactly one)
const reaches = async (fn, count = 1) => {
  const from = api.made.length
  const ups = api.uploaded.length
  const out = await fn()
  const made = api.made.slice(from)
  assert.equal(made.length, count, `expected ${count} IV Cloud job(s), got ${made.length}`)
  return { out, job: made.at(-1), graphs: made.map((m) => m.graph), uploads: api.uploaded.slice(ups) }
}
// refuses with its sentence, and nothing reaches IV Cloud
const refuses = async (fn, text) => {
  const from = api.made.length
  await assert.rejects(fn, exactly(text))
  assert.equal(api.made.length, from, 'nothing was sent to IV Cloud')
}
const classes = (g) => Object.values(g).map((x) => x.class_type)
const file = (name, body = 'x') => {
  const f = path.join(tmp, name)
  fs.writeFileSync(f, body)
  return f
}
const writeJob = (job) => {
  fs.mkdirSync(path.join(DATA, 'jobs'), { recursive: true })
  fs.writeFileSync(studio.jobFile(job.id), JSON.stringify({ createdAt: new Date().toISOString(), outputs: [], ...job }))
  return job.id
}
const P = 'integrated_multimodal_description:\n[Shot 1] Medium static shot: a lighthouse keeper climbs the stairs.\n\noverall_soundscape:\nWind.\n\nnon_diegetic_music:\nN/A'
const clip = file('take.mp4', 'a take on this PC')
const pic = file('face.png', 'png')
const pic2 = file('place.png', 'png')

try {
  // ---------- runs on IV Cloud ----------
  let hunt
  await ok('a shot hunt reaches IV Cloud, with a LoRA IV Cloud has and no step pictures', async () => {
    const r = await reaches(() => studio.generatePreviews({ prompt: P, character: 'none', previews: 2, seconds: 5, extraLoras: [{ name: IVC_LORA, strength: 0.6 }] }))
    hunt = r.out
    assert.ok(classes(r.job.graph).some((c) => /MiniMaxH3|MinimaxH3|H3/.test(c)), 'an H3 graph')
    assert.ok(!classes(r.job.graph).includes('ModelPreviewOverrideKJ'), 'live step pictures stay on this PC')
    assert.ok(JSON.stringify(r.job.graph).includes('h3_distill_8step'), 'IV Cloud’s own LoRA is sent')
  })

  await ok('a finish reaches IV Cloud with Real-ESRGAN and RIFE in place of DLSS 5', async () => {
    const r = await reaches(() => studio.finishCandidate({ jobId: hunt.id, candidate: 1, fps: 48, upscale2x: true }))
    const c = classes(r.job.graph)
    assert.ok(c.includes('RIFE VFI') && c.includes('ImageUpscaleWithModel'), c.join(', '))
    assert.ok(!c.includes('DLSS5_Enhance_Video'))
  })

  await ok('a finish with SeedVR2 reaches IV Cloud', async () => {
    await reaches(() => studio.finishCandidate({ jobId: hunt.id, candidate: 1, enhancer: 'seedvr2' }))
  })

  // a finished final on this PC, and one made on IV Cloud (only its address)
  const localFinal = writeJob({ id: 'fin-local', kind: 'finish', status: 'success', name: 'Keeper', plan: { resolved: { fps: 24 } }, outputs: [{ kind: 'final', path: clip, filename: 'take.mp4' }] })
  const cloudUrl = studio.comfy.viewUrl({ filename: 'IV_cloud_00001.mp4', subfolder: 'H3/final', type: 'output', ivcJob: 'job-old' })
  const cloudFinal = writeJob({ id: 'fin-cloud', kind: 'finish', status: 'success', name: 'Keeper', plan: { resolved: { fps: 24 } }, outputs: [{ kind: 'final', path: '/workspace/ComfyUI/output/H3/final/IV_cloud_00001.mp4', url: cloudUrl, filename: 'IV_cloud_00001.mp4', subfolder: 'H3/final' }] })

  await ok('Enhance with SeedVR2 uploads a final on this PC and reads it on IV Cloud', async () => {
    const r = await reaches(() => studio.enhanceFinal({ jobId: localFinal, engine: 'seedvr2' }))
    assert.equal(r.job.graph.load.class_type, 'VHS_LoadVideo')
    assert.equal(r.job.graph.load.inputs.video, 'iv_studio/sources/take.mp4')
    assert.deepEqual(r.uploads.map((u) => u.file), [clip])
    assert.deepEqual(r.job.inputs.map((i) => i.path), ['iv_studio/sources/take.mp4'])
  })

  await ok('Enhance with SeedVR2 of a final made on IV Cloud brings it here first, then sends it up', async () => {
    const r = await reaches(() => studio.enhanceFinal({ jobId: cloudFinal, engine: 'seedvr2' }))
    assert.equal(r.job.graph.load.class_type, 'VHS_LoadVideo')
    assert.equal(r.job.graph.load.inputs.video, 'iv_studio/sources/IV_cloud_00001.mp4')
    assert.equal(fs.readFileSync(r.uploads[0].file, 'utf8'), 'the finished video from IV Cloud')
  })

  // a Seedance take on this PC (made on fal.ai or the Higgsfield plan)
  const seedance = writeJob({ id: 'sd-take', kind: 'previews', status: 'success', name: 'Keeper', projectId: null, plan: { engine: 'seedance', payer: 'fal', request: { aspect: '16:9', prompt: 'x' }, resolved: { width: 1280, height: 720, seconds: 5, draft: false, previews: 1 } }, outputs: [{ kind: 'preview', candidate: 1, path: clip, filename: 'take.mp4' }] })
  await ok('the free finish (SeedVR2 to 1080p) reaches IV Cloud', async () => {
    const r = await reaches(() => studio.finishCandidate({ jobId: seedance, candidate: 1, way: 'local', engine: 'seedvr2' }))
    assert.ok(classes(r.job.graph).includes('SeedVR2VideoUpscaler'))
  })

  await ok('a picture reaches IV Cloud', async () => {
    const images = new Images({ studio, dataDir: DATA })
    const r = await reaches(() => images.create({ model: H3I, prompt: 'A lighthouse at dusk.' }))
    assert.ok(classes(r.job.graph).includes('UNETLoader'))
  })

  await ok('a Sequence take reaches IV Cloud', async () => {
    const s = studio.createSequence({ name: 'Climb', character: 'none', shots: [{ id: 'a', prompt: 'The keeper climbs.', mode: 'text', media: [] }, { id: 'b', prompt: 'He lights the lamp.', mode: 'text', media: [] }] })
    await reaches(() => studio.renderTake(s.id))
  })

  await ok('a Keyframes move reaches IV Cloud, its pictures uploaded', async () => {
    const kf = new Keyframes({ dataDir: DATA, studio, edits: null })
    const k = kf.create({ name: 'Dawn', pictures: [pic, pic2] })
    const r = await reaches(() => kf.hunt(k.id, 0))
    assert.equal(r.uploads.length, 2)
  })

  await ok('Film it sends its shots to IV Cloud', async () => {
    const films = new Productions({ dataDir: DATA, studio: () => studio, queue: () => null })
    let p = films.create({ name: 'The Lighthouse' })
    p = films.setScript(p.id, 'INT. LIGHTHOUSE - NIGHT\n\nThe keeper climbs.\n')
    const sid = p.scenes[0].id
    for (let i = 1; i <= 2; i++) p = films.editShot(p.id, sid, p.scenes[0].shots.at(-1)?.id || null, { add: true, action: `The keeper climbs stair ${i}.`, seconds: 5, prompt: P.replace('the stairs', `stair ${i}`) })
    p = films.patch(p.id, (q) => q.scenes[0].shots.forEach((t) => ((t.character = ''), (t.line = ''))))
    await reaches(() => films.renderScene(p.id, null, { previews: 2, fromSketch: false }), 2)
  })

  await ok('retake in the editor uploads its clip and reaches IV Cloud', async () => {
    const r = await reaches(() => studio.retakeFile({ name: 'fix', sourcePath: clip, start: 1, end: 2, prompt: 'He smiles.' }))
    assert.equal(r.job.graph.src.class_type, 'VHS_LoadVideo')
    assert.equal(r.job.graph.src.inputs.video, 'iv_studio/sources/take.mp4')
  })

  await ok('any other graph that reads a video on this PC by its path gets it uploaded', async () => {
    const r = await reaches(() => studio.comfy.submit({ load: { class_type: 'VHS_LoadVideoPath', inputs: { video: clip } }, path: { class_type: 'PrimitiveString', inputs: { value: clip } }, cut: { class_type: 'VHS_LoadVideoPath', inputs: { video: ['path', 0] } }, save: { class_type: 'SaveVideo', inputs: { video: ['load', 0] } } }, {}))
    assert.equal(r.job.graph.load.class_type, 'VHS_LoadVideo')
    assert.equal(r.job.graph.load.inputs.video, 'iv_studio/sources/take.mp4')
    assert.equal(r.job.graph.cut.class_type, 'VHS_LoadVideo')
    assert.equal(r.job.graph.cut.inputs.video, 'iv_studio/sources/take.mp4')
    assert.deepEqual(r.job.inputs, [{ upload_id: r.job.inputs[0].upload_id, path: 'iv_studio/sources/take.mp4' }])
  })

  await ok('a LoRA IV Studio itself downloads (models.json) is IV Cloud’s to answer for, not refused as the person’s own', async () => {
    await reaches(() => studio.comfy.submit({ lora: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['m', 0], lora_name: 'Qwen 2.1/qwen-image-2.1-qma-camera-angles.safetensors', strength_model: 1 } }, m: { class_type: 'UNETLoader', inputs: { unet_name: H3I } } }, {}))
  })

  await ok('a graph IV Cloud refuses shows its problems in words', async () => {
    api.reject = new IvCloudError('graph_rejected', { status: 422, problems: ['node 7: H3Retake is not allowed on IV Cloud'] })
    await assert.rejects(studio.generatePreviews({ prompt: P, character: 'none', previews: 1, seconds: 5 }), (e) => e.code === 'graph_rejected' && e.message === "IV Cloud can't run this: node 7: H3Retake is not allowed on IV Cloud.")
  })

  // ---------- the person's own LoRAs and RefMods: after IV Cloud takes them (Task B6) ----------
  await ok('a shot with a character’s LoRA refuses (a checkpoint under test)', () => refuses(() => studio.generatePreviews({ prompt: P, previews: 1, seconds: 5, characterOverride: { id: 'trial_1', name: 'Mara', lora: 'MiniMax H3/mara/mara-000040.safetensors', strength: 0.8, trigger: 'mara' } }), OWN))
  await ok('a saved character whose LoRA IV Cloud doesn’t list goes through their picture, as on any ComfyUI without it', async () => {
    const r = await reaches(() => studio.generatePreviews({ prompt: P, character: 'tess', previews: 1, seconds: 5 }))
    assert.ok(!JSON.stringify(r.job.graph).includes('tess_mmh3'), 'her LoRA isn’t sent')
  })
  await ok('a shot with the person’s own LoRA refuses', () => refuses(() => studio.generatePreviews({ prompt: P, character: 'none', previews: 1, seconds: 5, extraLoras: [{ name: 'MiniMax H3/my_style_v2.safetensors', strength: 0.8 }] }), OWN))
  await ok('a shot with a RefMod refuses', () => refuses(() => studio.generatePreviews({ prompt: P, character: 'none', mode: 'reference', previews: 1, seconds: 5, refmods: [{ name: 'characters/tess_visual', strength: 1 }], media: [{ kind: 'picture', file: pic }] }), OWN))
  await ok('a picture with the person’s own LoRA refuses', () => refuses(() => new Images({ studio, dataDir: DATA }).create({ model: H3I, prompt: 'A lighthouse.', loras: [{ name: 'h3image_inkwash.safetensors', strength: 0.7 }] }), OWN))
  await ok('a one take with a character’s LoRA refuses', async () => {
    const c = studio.saveCharacter({ name: 'Mara', lora: 'MiniMax H3/mara/mara-000040.safetensors', trigger: 'mara', strength: 0.8 })
    const s = studio.createSequence({ name: 'Mara', character: c.id, shots: [{ id: 'a', prompt: '{char} climbs.', mode: 'text', media: [] }] })
    await refuses(() => studio.renderTake(s.id), OWN)
  })
  await ok('making a RefMod refuses', () => refuses(() => new RefMods({ studio, dataDir: DATA }).make({ name: 'Tess', pictures: [pic], consent: true }), OWN))
  await ok('downloading a character’s LoRA into ComfyUI refuses', () => refuses(() => studio.loraRoot(), OWN))

  // ---------- refuses on IV Cloud, naming this PC and the person's own cloud ----------
  await ok('Replace refuses (Remake, its status, and the old engine)', async () => {
    const remake = new Remake({ studio, images: null, dataDir: DATA, resourcesDir: RES })
    await refuses(() => remake.render('nope'), here('Replace'))
    const status = await remake.check('swap')
    assert.equal(status.ready, false)
    assert.equal(status.error, here('Replace'))
    const old = new Replace({ studio, resourcesDir: RES, dataDir: DATA })
    await refuses(() => old.run({ mode: 'person', video: clip }), here('Replace'))
    assert.equal((await old.check('person')).error, here('Replace'))
  })
  await ok('Reframe refuses, for videos and pictures', async () => {
    const r = new Reframes({ dataDir: DATA, studio: () => studio, edits: {}, images: () => new Images({ studio, dataDir: DATA }) })
    await refuses(() => r.make({ file: clip }), here('Reframe'))
    await refuses(() => r.makePicture({ file: pic }), here('Reframe'))
  })
  await ok('cut-outs refuse', () => refuses(() => new Cutouts({ dataDir: DATA, studio: () => studio, edits: {} }).make({ file: pic }), here('Cut-outs', 'run')))
  await ok('free field refuses', () => refuses(() => new FreefieldApps({ resourcesDir: RES, dataDir: DATA, studio: () => studio }).run({ fx: 'dub', file: clip }), here('Dub')))
  await ok('music refuses', async () => {
    const music = new Music({ studio, dataDir: DATA, probe: null })
    await refuses(() => music.create({ caption: 'Slow piano, rain.' }), here('Music'))
    assert.equal((await music.status()).error, here('Music'))
  })
  await ok('sounds refuse', async () => {
    const sounds = new Sounds({ studio, dataDir: DATA, probe: null })
    await refuses(() => sounds.create({ description: 'A door slams in a stone hall.' }), here('Sounds', 'run'))
    assert.equal((await sounds.status()).error, here('Sounds', 'run'))
  })
  await ok('LoRA training refuses', async () => {
    const t = new Trainings({ dataDir: DATA, resourcesDir: RES, studio })
    await refuses(() => t.startTraining('nope'), here('LoRA training', 'runs', 'this PC'))
    await refuses(() => t.testCheckpoints('nope'), here('LoRA training', 'runs', 'this PC'))
  })
  await ok('turnaround sheets refuse', () => refuses(() => new Turnarounds({ dataDir: DATA, studio: () => studio }).make({ picture: pic }), here('Turnaround sheets', 'run')))
  await ok('DLSS 5 refuses, in Enhance and the free finish', async () => {
    await refuses(() => studio.enhanceFinal({ jobId: localFinal, engine: 'dlss' }), 'DLSS 5 runs on Windows PCs only. In the cloud, enhance with SeedVR2.')
    await refuses(() => studio.finishCandidate({ jobId: seedance, candidate: 1, way: 'local', engine: 'dlss' }), 'DLSS 5 runs on Windows PCs only. In the cloud, finish with SeedVR2, Seedance 1080p, or keep the take as it is.')
  })
  await ok('Refine faces refuses', () => refuses(() => studio.enhanceFinal({ jobId: localFinal, engine: 'faces' }), here('Refine faces')))
  await ok('the H3 pass refuses', () => refuses(() => studio.finishCandidate({ jobId: seedance, candidate: 1, way: 'local', engine: 'h3' }), "The H3 pass runs on this PC's ComfyUI. In the cloud, finish with SeedVR2 or Seedance 1080p, or keep the take as it is."))
  await ok('LTX 2.5 refuses', () => refuses(() => studio.ltxCheck(), here('LTX 2.5')))
  await ok('deroping refuses', () => refuses(() => studio.deropeCheck(), 'Deroping runs on this PC’s ComfyUI only.'))
  await ok('continuation only of a final made on IV Cloud refuses', async () => {
    writeJob({ id: 'cont-take', kind: 'previews', status: 'success', plan: { request: { mode: 'continue', overlapFrames: 25 }, resolved: { frames: 241 } } })
    const fin = writeJob({ id: 'cont-fin', kind: 'finish', status: 'done', parent: 'cont-take', plan: { resolved: { continued: true } }, outputs: [{ kind: 'final', url: cloudUrl, filename: 'IV_cloud_00001.mp4' }] })
    await refuses(() => studio.continuationOnly({ jobId: fin }), 'Continuation only works on finals made on this PC.')
  })
  await ok('node packs and ComfyUI updates refuse', async () => {
    await refuses(() => studio.installNodePacks({}), here('Installing node packs'))
    assert.throws(() => studio.localOnly(), exactly('Updates run on this PC’s ComfyUI only.'))
  })

  // ---------- Comfy credits partner nodes: only that route; the others keep theirs ----------
  await ok('Comfy credits refuse for Seedance, MAGI-2, HappyWan, Nano Banana 3 and Context IR', async () => {
    studio.partnerKey = () => 'comfy-org-key'
    await refuses(() => studio.generatePreviews({ engine: 'seedance', payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5 }), CREDITS)
    await refuses(() => studio.finishCandidate({ jobId: writeJob({ id: 'sd-draft', kind: 'previews', status: 'success', plan: { engine: 'seedance', request: { aspect: '16:9' }, resolved: { width: 864, height: 496, seconds: 5, draft: true } }, outputs: [{ kind: 'preview', candidate: 1, path: clip, draftTaskId: 'd1' }] }), candidate: 1, way: 'seedance' }), CREDITS)
    await refuses(() => studio.generatePreviews({ engine: 'magi2', payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5 }), CREDITS)
    await refuses(() => studio.generatePreviews({ engine: 'happywan', payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5 }), CREDITS)
    await refuses(() => new Images({ studio, dataDir: DATA }).create({ model: 'comfy-nano-banana-3', prompt: 'A lighthouse.' }), CREDITS)
    await refuses(() => studio.writePrompt({ idea: 'A keeper climbs.' }, { engine: 'contextir', apiKey: 'comfy-org-key' }), CREDITS)
    // Seedance on fal.ai keeps its own route: it asks for the fal.ai key, as anywhere
    studio.falKey = () => null
    await assert.rejects(studio.generatePreviews({ engine: 'seedance', payer: 'fal', prompt: 'A lighthouse at dusk.', seconds: 5 }), (e) => !/IV Cloud/.test(e.message))
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(`\n${n}/${n} checks passed`)
