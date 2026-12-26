// Quiet shots (GitHub #77): a take that carries a voice sample and has a shot with no spoken line runs on IV Studio's
// own IVMultishotTake node, which leaves the voice off that shot. Without ComfyUI or a GPU.
//   the take graph picks the node; the node pack is version 4 and lists it; the studio refuses the take on a
//   ComfyUI without the node (instead of letting the voice leak); the node's own Python test
//   node test/quiet-shots.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { QUIET_TAKE, quietTake, takeGraph } from '../src/service/sequence.js'
import { withLivePreviewAll } from '../src/service/remote.js'
import { Studio } from '../src/service/studio.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const template = JSON.parse(fs.readFileSync(path.join(root, 'resources/workflows/iv_studio_api.json'), 'utf8'))
const ref2va = template['301'].inputs.unet_name
const tess = { id: 'tess', name: 'Tess Marlow', lora: 'MiniMax H3\\tess\\tess.safetensors', strength: 0.8, trigger: 't3ss4' }

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

const SPOKEN = { prompt: '{char} turns and says: <d>[English] I nearly missed the boat.</d>' }
const QUIET = { prompt: '{char} watches the boats, her lips pressed shut. Rain on the glass.' }
const seq = (shots) => ({ id: 'q1', name: 'Quiet', character: 'tess', aspect: '16:9', megapixels: 0.6, shotSeconds: 10, steps: 8, seed: 7, loras: [], takeKind: 'refs', shots })
const graph = (shots, refs) => takeGraph({ template, seq: seq(shots), character: tess, name: 'q', unet: ref2va, refs }).graph

await ok('a voice sample and a quiet shot: the take runs on IVMultishotTake, with the same inputs', () => {
  const g = graph([SPOKEN, QUIET], { pictures: [], voice: 'iv_studio/v.wav', selfVoice: false })
  assert.equal(g.take.class_type, QUIET_TAKE)
  assert.equal(QUIET_TAKE, 'IVMultishotTake')
  const plain = graph([SPOKEN, SPOKEN], { pictures: [], voice: 'iv_studio/v.wav', selfVoice: false })
  assert.deepEqual(Object.keys(g.take.inputs).sort(), Object.keys(plain.take.inputs).sort())
  assert.deepEqual(g.take.inputs.voice_ref, ['voice', 0])
})
await ok("Keep shot 1's voice and a quiet shot: IVMultishotTake too", () => {
  assert.equal(graph([SPOKEN, QUIET], { pictures: [], voice: null, selfVoice: true }).take.class_type, QUIET_TAKE)
})
await ok('every shot with a line, pictures only, or a plain take: H3 Multishot as before', () => {
  assert.equal(graph([SPOKEN, SPOKEN], { pictures: [], voice: 'iv_studio/v.wav', selfVoice: false }).take.class_type, 'H3MultishotSampler')
  assert.equal(graph([SPOKEN, QUIET], { pictures: ['iv_studio/f.png'], voice: null, selfVoice: false }).take.class_type, 'H3MultishotSampler')
  assert.equal(graph([SPOKEN, QUIET], null).take.class_type, 'H3MultishotSampler')
  assert.equal(quietTake(seq([QUIET]), null), false)
})
await ok('the live preview wraps the quiet take like the multishot sampler', () => {
  const g = withLivePreviewAll(graph([SPOKEN, QUIET], { pictures: [], voice: 'iv_studio/v.wav', selfVoice: false }))
  assert.notDeepEqual(g.take.inputs.model, graph([SPOKEN, QUIET], { pictures: [], voice: 'iv_studio/v.wav', selfVoice: false }).take.inputs.model)
})
await ok("IV Studio's node pack is version 4 and lists the node, so installed copies update", () => {
  const dir = path.join(root, 'resources/comfy-nodes/ComfyUI-IV-Studio')
  assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(), '6')
  const pack = JSON.parse(fs.readFileSync(path.join(root, 'resources/models.json'), 'utf8')).node_packs.find((p) => p.dir === 'ComfyUI-IV-Studio')
  assert.equal(pack.version, 6)
  assert.ok(pack.classes.includes('IVMultishotTake'))
  const init = fs.readFileSync(path.join(dir, '__init__.py'), 'utf8')
  assert.match(init, /"IVMultishotTake": IVMultishotTake/)
})
await ok("the studio refuses a quiet take on a ComfyUI without the node, so the voice can't leak", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-quiet-'))
  const studio = new Studio({ dataDir: data, resourcesDir: path.join(root, 'resources'), comfyUrl: 'http://127.0.0.1:1' })
  fs.writeFileSync(path.join(data, 'v.wav'), 'RIFF')
  const s = studio.createSequence({ name: 'Quiet', character: 'none', shots: [{ id: 'a', ...SPOKEN, mode: 'text', media: [] }, { id: 'b', ...QUIET, mode: 'text', media: [] }] })
  studio.saveSequence(s.id, { takeKind: 'refs', voiceRef: path.join(data, 'v.wav') })
  let sent = null
  studio.stage = async (p) => `iv_studio/${path.basename(p)}`
  studio.submitGraph = async (job) => ((sent = job), { id: 'j1', createdAt: new Date().toISOString() })
  studio.sequenceJob = (_, j) => j
  studio.comfy.objectInfo = async () => ({})
  await assert.rejects(studio.renderTake(s.id), /quiet-shot node[\s\S]*Install missing node packs[\s\S]*restart ComfyUI/)
  assert.equal(sent, null, 'nothing was sent')
  studio.comfy.objectInfo = async (cls) => ({ [cls]: { input: {} } })
  await studio.renderTake(s.id)
  assert.equal(sent.graph.take.class_type, QUIET_TAKE)
})
await ok("the node's own test (Python, stand-in sampler)", () => {
  const py = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0)
  assert.ok(py, 'no Python')
  const r = spawnSync(py, [path.join(root, 'test/quiet_shots_test.py')], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /\d+ passed/)
})

console.log(`\n${n} passed`)
