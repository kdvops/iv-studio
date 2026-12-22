// The Library keeps how everything was made and can delete what you don't want: a shot's sampler, scheduler and
// loaders (studio.js renderFacts), pictures, songs, sounds and voice lines from their own records (libraryfacts.js),
// the viewer's Delete wording (libraryactions.js), one picture of a set (images.js deleteFile), one export of an edit
// (edits.js removeExport), and the main process finding what to delete by its key (library:delete).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renderFacts } from '../src/service/studio.js'
import { lineFacts, pictureFacts, songFacts, soundFacts } from '../src/service/libraryfacts.js'
import { deleteChoices, reuseKind, reuseRun, runOf } from '../src/renderer/src/libraryactions.js'
import { Images } from '../src/service/images.js'
import { Edits } from '../src/service/edits.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log('ok ', name))
const fact = (r, k) => r.facts.find(([x]) => x === k)?.[1]
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ivlib-'))

await ok('an H3 shot keeps its sampler, scheduler, loaders, speed and writer', () => {
  const request = { mode: 'text', prompt: 'A fox in snow.', steps: 8, sampler: 'er_sde', scheduler: 'beta', textEncoder: 'text_encoders\\qwen3vl_32b_minimax_h3_int8_convrot.safetensors', vae: 'minimax_h3_video_vae.safetensors', speed: 'balanced', writtenBy: 'claude', extraLoras: [{ name: 'Styles/Film grain.safetensors', strength: 0.6 }] }
  const job = { id: 'p', kind: 'previews', plan: { request, resolved: { width: 832, height: 480, seconds: 5, fps: 24, previews: 2, seeds: [1, 1001], model: 'minimax_h3_t2v_int8.safetensors' }, asked: { prompt: 'A fox in snow.' } } }
  const r = renderFacts({ job, jobs: [job], output: { kind: 'preview', candidate: 1 }, request })
  assert.equal(fact(r, 'Sampler'), 'er_sde')
  assert.equal(fact(r, 'Scheduler'), 'beta')
  assert.equal(fact(r, 'Model file'), 'minimax_h3_t2v_int8.safetensors')
  assert.equal(fact(r, 'Text encoder'), 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors')
  assert.equal(fact(r, 'VAE'), 'minimax_h3_video_vae.safetensors')
  assert.equal(fact(r, 'Speed'), 'Balanced')
  assert.equal(fact(r, 'Prompt by'), 'Claude Code')
  assert.equal(fact(r, 'LoRAs'), 'Film grain 0.6')
  assert.equal(fact(r, 'Seed'), '1')
  assert.equal(r.prompt, 'A fox in snow.')
})

await ok('a paid take shows no sampler it never used; the workflow’s own loaders say nothing', () => {
  const request = { mode: 'text', prompt: 'x', sampler: 'er_sde', scheduler: 'beta' }
  const job = { id: 's', kind: 'previews', plan: { engine: 'seedance', request, resolved: { width: 1280, height: 720, seconds: 5, model: 'Seedance 2.5' } } }
  const r = renderFacts({ job, jobs: [job], output: { kind: 'preview', candidate: 1 }, request })
  assert.equal(fact(r, 'Sampler'), undefined)
  const h3 = { id: 'h', kind: 'previews', plan: { request: { mode: 'text', prompt: 'x', textEncoder: null, vae: null }, resolved: { model: 'fl2va' } } }
  const r2 = renderFacts({ job: h3, jobs: [h3], output: { kind: 'preview', candidate: 1 }, request: h3.plan.request })
  assert.equal(fact(r2, 'Text encoder'), undefined)
  assert.equal(fact(r2, 'Model file'), undefined, 'a model name that isn’t a file isn’t shown as one')
})

await ok('a picture set: model, LoRAs, seed, steps, CFG, sampler (its family’s own when not picked), prompts', () => {
  const r = { id: 'i1', name: 'Fox', mode: 'generate', family: 'flux2', familyLabel: 'FLUX.2', model: 'flux2_dev_fp8mixed.safetensors', prompt: 'A red fox.', negative: 'blurry', loras: [{ name: 'loras\\Painterly.safetensors', strength: 0.8 }], width: 1024, height: 1024, count: 2, seed: 77, steps: 28, cfg: 3.5, status: 'success', files: [] }
  const p = pictureFacts(r, 1)
  assert.equal(fact(p, 'Model'), 'FLUX.2')
  assert.equal(fact(p, 'Model file'), 'flux2_dev_fp8mixed.safetensors')
  assert.equal(fact(p, 'Made on'), 'This PC')
  assert.equal(fact(p, 'Size'), '1024 × 1024')
  assert.equal(fact(p, 'LoRAs'), 'Painterly 0.8')
  assert.equal(fact(p, 'Seed'), '77')
  assert.equal(fact(p, 'Picture'), '2 of 2')
  assert.equal(fact(p, 'Steps'), '28')
  assert.equal(fact(p, 'CFG'), '3.5')
  assert.ok(fact(p, 'Sampler'), 'the family’s own sampler')
  assert.equal(p.prompt, 'A red fox.')
  assert.equal(p.negative, 'blurry')
  const picked = pictureFacts({ ...r, sampler: 'dpmpp_2m', scheduler: 'karras', textEncoder: 'te\\qwen.safetensors', vae: 'flux2-vae.safetensors' })
  assert.equal(fact(picked, 'Sampler'), 'dpmpp_2m')
  assert.equal(fact(picked, 'Scheduler'), 'karras')
  assert.equal(fact(picked, 'Text encoder'), 'qwen.safetensors')
  assert.equal(fact(picked, 'VAE'), 'flux2-vae.safetensors')
  const codex = pictureFacts({ id: 'c', mode: 'generate', engine: 'codex', familyLabel: 'GPT Image', model: 'gpt-image', prompt: 'p', negative: '', loras: [], count: 1, seed: null })
  assert.equal(fact(codex, 'Made on'), 'ChatGPT, through your Codex')
  assert.equal(fact(codex, 'Sampler'), undefined)
  assert.equal(fact(codex, 'Seed'), undefined)
  assert.equal(codex.negative, null)
})

await ok('songs, sounds and voice lines', () => {
  const s = songFacts({ engine: 'ace', caption: 'lofi, warm', lyrics: '[verse]\nhello', seconds: 60, seed: 5, bpm: 90, key: 'A minor', timesignature: '4', language: 'en' })
  assert.equal(fact(s, 'Model'), 'ACE-Step 1.5')
  assert.equal(fact(s, 'Tempo'), '90 BPM')
  assert.equal(fact(s, 'Key'), 'A minor')
  assert.equal(fact(s, 'Time signature'), '4/4')
  assert.equal(s.prompt, 'lofi, warm')
  assert.equal(s.lyrics, '[verse]\nhello')
  const m = songFacts({ engine: 'minimax', caption: 'c', lyrics: '', instrumental: true, seconds: 30, seed: 1 })
  assert.equal(fact(m, 'Instrumental'), 'Yes')
  assert.equal(m.lyrics, null)
  const snd = soundFacts({ description: 'rain on a tin roof', seconds: 8, takes: 2, seed: 3 }, 'Ambience')
  assert.equal(fact(snd, 'Kind'), 'Ambience')
  assert.equal(snd.prompt, 'rain on a tin roof')
  const l = lineFacts({ voice: 'Tess', engine: 'voxcpm2', seed: 9, text: 'Hi there.' })
  assert.equal(fact(l, 'Voice'), 'Tess')
  assert.equal(fact(l, 'Engine'), 'VoxCPM2')
  assert.equal(l.prompt, 'Hi there.')
})

await ok('Delete says what goes and what stays, per kind', () => {
  const set = (k, len = 1) => ({ name: 'Fox', items: Array.from({ length: len }) })
  const shot = deleteChoices({ set: 'project:p1', key: 'j:final:' }, set('project', 3))
  assert.equal(shot.length, 1)
  assert.equal(shot[0].label, 'Delete shot')
  assert.match(shot[0].message, /all 3 of its versions/)
  assert.match(shot[0].message, /stay in ComfyUI’s output folder/)
  const pics = deleteChoices({ set: 'image:i1', key: 'image:i1:0', variant: 'Picture 1' }, set('image', 4))
  assert.deepEqual(pics.map((d) => [d.label, !!d.all]), [['Delete this picture', false], ['Delete all 4', true]])
  assert.equal(deleteChoices({ set: 'image:i1', key: 'image:i1:0' }, set('image', 1))[0].all, true)
  assert.equal(deleteChoices({ set: 'edit:e1', key: 'export:C:\\v.mp4' }, set('edit'))[0].label, 'Delete this export')
  assert.equal(deleteChoices({ set: 'line:l1', key: 'line:l1' }, set('line'))[0].label, 'Delete voice line')
  assert.equal(deleteChoices({ set: 'music:m1', key: 'music:m1' }, set('music'))[0].label, 'Delete song')
  assert.equal(deleteChoices({ set: 'sound:s1', key: 'sound:s1:0' }, set('sound', 2))[0].label, 'Delete sound (2 takes)')
  assert.equal(deleteChoices({ set: 'clipfx:c1', key: 'clipfx:c1:0' }, set('clipfx'))[0].label, 'Delete effect')
  assert.deepEqual(deleteChoices({ set: 'weird:x', key: 'x' }, set('x')), [])
})

await ok('one picture of a set goes; the last one takes the set', async () => {
  const dir = tmp()
  const imgs = new Images({ studio: { deleteProject() {}, cancelJob: async () => {} }, dataDir: dir })
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true })
  const files = ['a.png', 'b.png'].map((f) => path.join(dir, f))
  for (const f of files) fs.writeFileSync(f, 'x')
  imgs.saveAll([{ id: 'i1', name: 'Fox', status: 'success', projectId: 'p', files }])
  await imgs.deleteFile('i1', files[0])
  assert.equal(fs.existsSync(files[0]), false)
  assert.deepEqual(imgs.all()[0].files, [files[1]])
  await assert.rejects(imgs.deleteFile('i1', path.join(dir, 'not-in-set.png')), /isn’t in this set/)
  await imgs.deleteFile('i1', files[1])
  assert.equal(imgs.all().length, 0)
  assert.equal(fs.existsSync(files[1]), false)
})

await ok('one export of an edit goes; the edit stays', () => {
  const dir = tmp()
  const edits = new Edits({ dataDir: dir })
  const e = edits.create('Trailer')
  const a = path.join(dir, 'a.mp4')
  const b = path.join(dir, 'b.mp4')
  fs.writeFileSync(a, 'x')
  fs.writeFileSync(b, 'x')
  edits.write({ ...edits.get(e.id), exports: [{ file: a }, { file: b }] })
  edits.removeExport(e.id, a)
  assert.equal(fs.existsSync(a), false)
  assert.deepEqual(edits.get(e.id).exports.map((x) => x.file), [b])
  assert.equal(edits.get(e.id).name, 'Trailer')
  assert.throws(() => edits.removeExport(e.id, a), /isn’t in this edit/)
})

await ok('the main process finds what to delete by its key, never a path the window sends', () => {
  const src = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
  const at = src.indexOf("handle('library:delete'")
  assert.ok(at > 0)
  const h = src.slice(at, at + 3000)
  assert.match(h, /libraryItems\(\)\.find\(\(i\) => i\.key === key\)/)
  assert.match(h, /This shot is rendering/)
  assert.doesNotMatch(h, /rmSync/, 'files are removed only by each kind’s own delete')
  const pre = fs.readFileSync(new URL('../src/preload/index.js', import.meta.url), 'utf8')
  assert.match(pre, /delete: call\('library:delete'\)/)
  assert.match(src, /\.\.\.pictureFacts\(r, i\)/)
  assert.match(src, /\.\.\.songFacts\(s\)/)
})

await ok('Use these settings / Re-roll: which versions can, and the run Create gets', () => {
  assert.equal(reuseKind({ projectId: 'p', jobId: 'j', group: 'Shots' }), 'shot')
  assert.equal(reuseKind({ projectId: 'p', jobId: 'j', group: 'Replace' }), null, 'a Replace isn’t made in Create')
  assert.equal(reuseKind({ projectId: null, sequenceId: 's', jobId: 'j' }), null, 'a sequence shot goes to its sequence')
  assert.equal(reuseKind({ imageId: 'i', imageMode: 'generate' }), 'image')
  assert.equal(reuseKind({ imageId: 'i', imageMode: 'frame' }), null)
  assert.equal(reuseKind({ set: 'music:m' }), null)
  const run = { id: 'r', kind: 'previews', plan: { request: { prompt: 'p', seed: 42, sampler: 'er_sde', extraLoras: [{ name: 'a' }] }, asked: { prompt: 'p' } } }
  const jobs = [run, { id: 'f', kind: 'finish', parent: 'r' }, { id: 'e', kind: 'enhance', parent: 'f' }]
  assert.equal(runOf(jobs, 'e'), run, 'an enhanced final goes back to its takes')
  assert.equal(runOf(jobs, 'r'), run)
  assert.equal(runOf(jobs, 'x'), null)
  assert.equal(reuseRun(run, false).plan.request.seed, 42, 'Use these settings keeps the seed')
  assert.equal(reuseRun(run, true).plan.request.seed, '', 'Re-roll asks for a new one')
  assert.equal(reuseRun(run, true).plan.request.sampler, 'er_sde')
  assert.deepEqual(reuseRun(run, true).plan.request.extraLoras, [{ name: 'a' }])
  assert.equal(run.plan.request.seed, 42, 'the job itself is left alone')
  const app = fs.readFileSync(new URL('../src/renderer/src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /return editRun\(reuseRun\(run, reroll\), project\)/)
  assert.match(app, /incomingAgain=\{againForImage\}/)
  const imgs = fs.readFileSync(new URL('../src/renderer/src/components/Images.jsx', import.meta.url), 'utf8')
  assert.match(imgs, /againFrom\(incomingAgain\.set, \{ keepSeed: !incomingAgain\.reroll \}\)/)
  const studio = fs.readFileSync(new URL('../src/service/studio.js', import.meta.url), 'utf8')
  assert.match(studio, /sequenceId: p\.sequenceId \|\| null, jobId: j\.id,/)
})

console.log(`${n} library checks passed`)
