// The music video builder with the shared pieces (wizard plan B1): each scene's own model with a suggestion (the
// singer lip-syncs on H3), prompts written for each scene's model, paid scenes left for the queue, music videos in
// Projects, and the guide. Stand-ins only: no ComfyUI, no ffmpeg, nothing filmed. node test/mv-builder.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MusicVideos } from '../src/service/musicvideo.js'
import { sceneCanUse, sceneVideo, suggestScene } from '../src/service/filmmodels.js'

let n = 0
let failed = 0
async function ok(name, fn) {
  n++
  try {
    await fn()
    console.log(`ok ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.stack || err.message}`)
  }
}
const plan = () => ({ settings: {} })
const scene = (over = {}) => ({ id: 's1', start: 0, end: 6, part: 'verse', prompt: '', cast: null, sings: true, media: [], refs: [], ...over })
// a music video on disk, as map() would leave it (no ffmpeg needed)
function mvOnDisk() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-mvb-'))
  const studio = { characters: () => [{ id: 'tess', name: 'Tess Marlow' }], createProject: () => ({ id: 'p1' }), generatePreviews: async () => ({ id: 'j1' }), getJob: () => null, publicJob: (j) => j }
  const mvs = new MusicVideos({ dataDir: dir, studio, edits: { run: async () => Buffer.alloc(0) } })
  const m = {
    id: 'mv1', name: 'Night drive', idea: 'a night drive through a neon city', aspect: '9:16', cast: [{ character: 'tess', part: '', singer: true }], refs: [], sceneJobs: {}, jobs: [], edits: [], projectId: null, createdAt: '2026-11-30', updatedAt: '2026-11-30',
    song: { file: path.join(dir, 'song.wav'), name: 'song.wav', duration: 20, bars: [], sections: [] },
    scenes: [scene({ id: 'a', start: 0, end: 6, sings: true }), scene({ id: 'b', start: 6, end: 9, sings: false }), scene({ id: 'c', start: 9, end: 20, sings: false, prompt: 'The car swerves and races through the rain; the camera tracks beside it.' })]
  }
  fs.mkdirSync(mvs.dir, { recursive: true })
  fs.writeFileSync(path.join(mvs.dir, 'mv1.json'), JSON.stringify(m))
  return { dir, mvs }
}

await ok('a scene’s suggestion: the singer lip-syncs on H3; otherwise the shot rules from what happens', () => {
  assert.deepEqual(suggestScene(scene(), { singer: 'Tess' }), { engine: 'h3', payer: null, why: 'Tess sings along to the song: MiniMax H3 lip-syncs to it, free', price: null })
  const busy = scene({ sings: false, prompt: 'The car swerves and races through the rain; the camera tracks beside it.', end: 11 })
  const g = suggestScene(busy, { ready: (p) => p === 'plan' })
  assert.equal(g.engine, 'magi2')
  assert.equal(g.why, 'a moving camera and action (races): MAGI-2, about 27.5 credits on Higgsfield plan')
  assert.equal(suggestScene(scene({ sings: false, prompt: 'Tess looks out of the window.' }), { ready: () => true }).engine, 'h3')
  assert.deepEqual(sceneVideo(scene()), { engine: 'h3', payer: null, by: 'film' }, 'a music video’s own model is H3')
  assert.match(sceneCanUse(scene({ end: 3 }), 'seedance', 'plan').why, /4 s or longer; this one is 3 s/)
})

await ok('a scene keeps its pick, refuses one it can’t use, and back to H3', () => {
  const { dir, mvs } = mvOnDisk()
  let m = mvs.edit('mv1', { op: 'set', index: 2, video: { engine: 'seedance', payer: 'plan' } })
  assert.deepEqual(m.scenes[2].video, { engine: 'seedance', payer: 'plan', by: 'person' })
  assert.throws(() => mvs.edit('mv1', { op: 'set', index: 1, video: { engine: 'magi2', payer: 'plan' } }), /MAGI-2 makes shots of 4 s or longer; this one is 3 s/)
  m = mvs.edit('mv1', { op: 'set', index: 2, video: { engine: 'h3' } })
  assert.deepEqual(m.scenes[2].video, { engine: 'h3', payer: null, by: 'person' }, 'H3 picked by hand stays the person’s pick')
  m = mvs.edit('mv1', { op: 'set', index: 2, video: null })
  assert.equal(m.scenes[2].video, undefined)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('prompts are written for each scene’s model; a paid scene waits for the queue', async () => {
  const { dir, mvs } = mvOnDisk()
  mvs.edit('mv1', { op: 'set', index: 2, video: { engine: 'magi2', payer: 'comfy' } })
  const asked = []
  const r = await mvs.writePrompts('mv1', { only: [0, 2] }, async (req) => (asked.push(req), `${req.engine || 'h3'} prompt`))
  assert.deepEqual(r.written, [0, 2])
  assert.equal(asked[0].engine, undefined, 'an H3 scene goes to H3’s writer')
  assert.equal(asked[1].engine, 'magi2')
  assert.equal(asked[1].payer, 'comfy')
  assert.equal(asked[1].seconds, 11)
  const m = mvs.get('mv1')
  assert.deepEqual(m.scenes.map((s) => [s.prompt, s.promptFor || null]), [['h3 prompt', 'h3'], ['', null], ['magi2 prompt', 'magi2']])
  await assert.rejects(mvs.hunt('mv1', 2), /picked for MAGI-2, a paid model: film it from the IV Studio window, which shows its price/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('music videos show in Projects as their own kind and open their builder; the guide asks song, idea, cast', () => {
  const { dir, mvs } = mvOnDisk()
  assert.deepEqual(mvs.list().map((x) => [x.kind, x.name, x.idea, x.aspect]), [['mv', 'Night drive', 'a night drive through a neon city', '9:16']])
  fs.rmSync(dir, { recursive: true, force: true })
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const projects = read('../src/renderer/src/components/Projects.jsx')
  assert.match(projects, /window\.ivstudio\.musicVideos\.list\(\)/)
  assert.match(projects, /const openAny = \(p\) => \(p\.kind === 'mv' \? openMv\(p\.id\) : p\.kind === 'site' \? openSizzle\(p\.id\) : openProject\(p\.id\)\)/)
  assert.match(projects, /new CustomEvent\('iv:open-item', \{ detail: \{ page: 'musicvideo', id \} \}\)/)
  const mv = read('../src/renderer/src/components/MusicVideo.jsx')
  const steps = mv.slice(mv.indexOf('const MV_STEPS = ['), mv.indexOf('function MvGuide('))
  assert.deepEqual([...steps.matchAll(/\['(\w+)', '[^']+', '(\w+)'\]/g)].map((x) => [x[1], x[2]]), [['song', 'music'], ['idea', 'idea'], ['cast', 'cast']])
  assert.match(mv, /api\(\)\.create\(\{ song: song\.file, songName: song\.name, idea, cast \}\)/)
  assert.match(mv, /<SceneModel s=\{s\} i=\{i\} singer=/)
  assert.match(mv, /window\.addEventListener\('iv:mv-guide', open\)/)
})

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
