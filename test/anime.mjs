// Anime (src/service/anime.js and Studio's anime hooks): one look worded into every scene's prompt, any online model,
// and each take re-timed on this PC to the look's drawings per second. A stand-in answers for Higgsfield's CLI
// (test/fixtures/hf-standin.mjs) and its CDN serves a real short video, so the re-timing runs for real with ffmpeg.
// Nothing reaches Higgsfield and nothing is spent.  node test/anime.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', String(err.stack || err.message).replace(/\s+/g, ' ').slice(0, 700))
  }
}

const { ANIME_ENGINES, ANIME_MARK, ANIME_STYLES, ANIME_TEMPOS, ANIME_DEFAULT_LOOK, animeLook, animeLookLines, animePrompt, animeIdea, animeFfmpegArgs, animeFileOf } = await import('../src/service/anime.js')
const ffmpegStatic = (await import('ffmpeg-ffprobe-static')).default
const FFMPEG = ffmpegStatic.ffmpegPath
const FFPROBE = ffmpegStatic.ffprobePath

// ---------- the look ----------
await ok('a look fills in its defaults and refuses unknown choices', () => {
  assert.deepEqual(animeLook({}), ANIME_DEFAULT_LOOK)
  assert.equal(animeLook({ drawings: '8' }).drawings, 8)
  assert.throws(() => animeLook({ style: 'nope' }), /Unknown anime style/)
  assert.throws(() => animeLook({ palette: 'rainbow' }), /Unknown palette/)
  assert.throws(() => animeLook({ drawings: 10 }), /Drawings per second is 8, 12, 16, 24/)
  assert.throws(() => animeLook({ tempo: 'warp' }), /Unknown tempo/)
  assert.throws(() => animeLook({ language: 'xx' }), /Unknown dialogue language/)
  assert.equal(new Set(ANIME_STYLES.map((s) => s.id)).size, ANIME_STYLES.length, 'style ids are unique')
})

await ok('the look in words: the style, palette, tempo and language, never a photo or 3D; no dialogue without sound', () => {
  const l = animeLookLines({ style: 'action', palette: 'neon', tempo: 'brisk', language: 'ja' })
  assert.ok(l.startsWith(ANIME_MARK))
  assert.match(l, /speed lines/)
  assert.match(l, /neon night palette/)
  assert.match(l, /quick, snappy movement/)
  assert.doesNotMatch(ANIME_TEMPOS.map((t) => t.words).join(' '), /\bcuts?\b/i, 'tempo is about movement, so it never fights a scene that says no cuts')
  assert.match(l, /spoken lines are in Japanese/)
  assert.match(l, /never a photo or a 3D render/)
  assert.ok(!/spoken lines/.test(animeLookLines({ language: 'auto' })), 'As written says nothing about language')
  assert.match(animeLookLines({ sound: false }), /No dialogue\./)
  assert.ok(!/—|–/.test(ANIME_STYLES.map((s) => s.words + s.about).join(' ')), 'no long dashes in the presets')
})

await ok('animePrompt adds the look once, at the end; animeIdea hands it to the writer', () => {
  const p = animePrompt('<<<image_1>>> is Rin. She sprints across the rooftop.', { style: 'retro' })
  assert.ok(p.startsWith('<<<image_1>>> is Rin.'), 'the scene stays first (references keep their place)')
  assert.match(p, /hand-inked lines/)
  assert.equal(animePrompt(p, { style: 'mecha' }), p, 'a prompt that already has the look is left alone')
  assert.match(animeIdea('Rin finds the letter', { style: 'watercolor' }), /^Rin finds the letter[\s\S]*Write the look into the prompt[\s\S]*watercolour/)
})

await ok('ffmpeg: 12 drawings a second holds each for two frames at 24 fps; sound kept or dropped; nothing to do at 24 with sound', () => {
  assert.equal(animeFfmpegArgs('a.mp4', 'b.mp4', { drawings: 24 }), null)
  const a = animeFfmpegArgs('a.mp4', 'b.mp4', { drawings: 12 })
  assert.equal(a[a.indexOf('-vf') + 1], 'fps=12,fps=24')
  assert.ok(a.includes('-c:a') && !a.includes('-an'))
  const b = animeFfmpegArgs('a.mp4', 'b.mp4', { drawings: 24, sound: false })
  assert.ok(!b.includes('-vf') && b.includes('-an'))
  assert.equal(animeFileOf('C:\\x\\shot_c1.mp4'), 'C:\\x\\shot_c1_anime.mp4')
})

// ---------- a real take through a stand-in Higgsfield ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-anime-'))
const sample = path.join(tmp, 'sample.mp4')
// 2 s of a picture that changes every frame, with a tone
const made = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', sample])
if (made.status !== 0) throw new Error(`couldn't make the sample: ${made.stderr}`)
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end(fs.readFileSync(sample))
  res.writeHead(404), res.end()
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const base = `http://127.0.0.1:${port}`
const stateFile = path.join(tmp, 'hf-state.json')
fs.writeFileSync(stateFile, JSON.stringify({ calls: [], jobs: {}, next: 1, credits: 500, base, workspace: 'ws-1' }))
process.env.HF_STANDIN_STATE = stateFile
const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))

const { Studio } = await import('../src/service/studio.js')
const { HiggsfieldPlan } = await import('../src/service/higgsfieldcli.js')
const dataDir = path.join(tmp, 'data')
fs.mkdirSync(dataDir, { recursive: true })
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: base })
studio.comfy.filesFor = async () => ({})
studio.comfy.posix = async () => false
studio.higgsfieldCli = () => new HiggsfieldPlan(path.resolve('test/fixtures/hf-standin.mjs'))

// distinct pictures in a video, near-duplicates dropped (mpdecimate)
const drawings = (file) => {
  const r = spawnSync(FFMPEG, ['-v', 'error', '-i', file, '-an', '-vf', 'mpdecimate', '-f', 'framemd5', '-'], { encoding: 'utf8', maxBuffer: 1 << 24 })
  return r.stdout.split('\n').filter((l) => l && !l.startsWith('#')).length
}
const streams = (file) => JSON.parse(spawnSync(FFPROBE, ['-v', 'error', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }).stdout).streams.map((s) => s.codec_type)

await ok('only the online models make anime scenes', async () => {
  assert.deepEqual(ANIME_ENGINES, ['kling45', 'seedance', 'magi2', 'happywan', 'muse2'])
  assert.throws(() => studio.withAnime({ engine: 'ltx', prompt: 'x', anime: {} }), /Anime scenes run on Kling 4.5/)
  assert.throws(() => studio.withAnime({ engine: 'kling45', prompt: 'x', anime: { style: 'nope' } }), /Unknown anime style/)
  assert.equal(studio.withAnime({ engine: 'h3', prompt: 'x' }).prompt, 'x', 'no anime, nothing changes')
})

let job
await ok('a Kling 4.5 anime take on the plan: the look reaches Higgsfield in the prompt, and the price is unchanged', async () => {
  const price = await studio.priceRender({ engine: 'kling45', payer: 'plan', prompt: 'Rin sprints across the rooftop.', seconds: 5, anime: { style: 'action' } })
  assert.equal(price.credits, 5, 'a 5 s draft is 5 credits, anime or not')
  job = await studio.generatePreviews({ engine: 'kling45', payer: 'plan', prompt: 'Rin sprints across the rooftop.', seconds: 5, anime: { style: 'action', palette: 'neon', drawings: 12 }, spend: { approvedCredits: 5 } })
  // the app hands the prompt to the CLI as a file; the stand-in keeps what it said, the create's last
  const sent = String(state().prompts.at(-1))
  assert.ok(sent.startsWith('Rin sprints across the rooftop.'), `sent: ${JSON.stringify(sent.slice(0, 200))}`)
  assert.match(sent, new RegExp(ANIME_MARK))
  assert.match(sent, /speed lines/)
  assert.equal(job.plan?.request?.anime?.drawings ?? studio.getJob(job.id).plan.request.anime.drawings, 12, 'the look is kept with the job')
})

await ok('the finished take is re-timed on this PC: two frames a drawing, its sound kept, the original beside it', async () => {
  let j
  for (let i = 0; i < 4; i++) j = await studio.refreshJob(job.id)
  assert.equal(j.status, 'success')
  const take = j.outputs.find((o) => o.kind === 'preview')
  assert.match(take.path, /_c1_anime\.mp4$/)
  assert.ok(fs.existsSync(take.path))
  assert.ok(fs.existsSync(take.path.replace('_anime', '')), 'the take as the model made it is kept')
  assert.ok(take.draftTaskId, 'the draft id for the 1080p finish is kept')
  const before = drawings(sample)
  const after = drawings(take.path)
  assert.ok(before >= 44, `the sample changes every frame (${before})`)
  assert.ok(after >= 20 && after <= 28, `about 24 drawings in 2 s at 12 a second (${after})`)
  assert.deepEqual(streams(take.path).sort(), ['audio', 'video'])
})

await ok('its 1080p finish is re-timed too, from the look of the take it finishes', async () => {
  const fin = await studio.onlineFinish(studio.getJob(job.id), { candidate: 1, spend: { approvedCredits: 99 } })
  let f
  for (let i = 0; i < 4; i++) f = await studio.refreshJob(fin.id)
  assert.equal(f.status, 'success')
  const final = f.outputs.find((o) => o.kind === 'final')
  assert.match(final.path, /_final_anime\.mp4$/)
  const d = drawings(final.path)
  assert.ok(d >= 20 && d <= 28, `about 24 drawings (${d})`)
})

await ok('sound off: the take comes back silent; 24 drawings with sound: the take as it was', async () => {
  const silent = await studio.generatePreviews({ engine: 'kling45', payer: 'plan', prompt: 'A quiet street at dusk.', seconds: 5, anime: { drawings: 24, sound: false }, spend: { approvedCredits: 5 } })
  let j
  for (let i = 0; i < 4; i++) j = await studio.refreshJob(silent.id)
  const take = j.outputs.find((o) => o.kind === 'preview')
  assert.match(take.path, /_anime\.mp4$/)
  assert.deepEqual(streams(take.path), ['video'])
  const plain = await studio.generatePreviews({ engine: 'kling45', payer: 'plan', prompt: 'A quiet street at noon.', seconds: 5, anime: { drawings: 24 }, spend: { approvedCredits: 5 } })
  for (let i = 0; i < 4; i++) j = await studio.refreshJob(plain.id)
  assert.ok(!/_anime/.test(j.outputs.find((o) => o.kind === 'preview').path), 'nothing to re-time')
})

await ok('a file ffmpeg can’t read stays as it was, so a take is never lost', async () => {
  const bad = path.join(tmp, 'bad_c1.mp4')
  fs.writeFileSync(bad, 'not a video')
  assert.equal(await studio.animeTake(bad, { drawings: 12 }), bad)
  assert.ok(!fs.existsSync(animeFileOf(bad)))
})

server.close()
console.log(failed ? `${failed} of ${n} failed` : `all ${n} passed`)
process.exit(failed ? 1 : 0)
