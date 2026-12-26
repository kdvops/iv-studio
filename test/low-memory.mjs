// One thing at a time (low memory), GitHub #77: "an option for director to separate local llm and video generation
// runs for low ram systems ... pause generation clear ram run director director finishes review of shot close director
// resume generations repeat". With Settings → Your PC → One thing at a time on, the director's thinking on a model on
// this PC takes turns with ComfyUI: a turn waits for ComfyUI's queue to empty, frees ComfyUI's memory, thinks, then
// lets the local model go; the queue starts nothing on ComfyUI meanwhile; the director films one free shot at a time
// and has it reviewed before the next. Stand-ins only: nothing renders, writes, reviews or spends.
//   node test/low-memory.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Productions } from '../src/service/productions.js'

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
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')
const settle = async (k = 5) => {
  for (let i = 0; i < k; i++) await new Promise((r) => setTimeout(r, 2))
}

// a stand-in ComfyUI (its queue, and every free asked of it) and a film with three shots: 1 and 3 free, 2 paid
const released = [] // every ask for a writer's own server (LM Studio) to let its model go
function film({ on = true, engine = 'local', remote = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lowmem-'))
  const log = []
  const comfy = {
    remote,
    running: [],
    pending: [],
    queue: async () => ({ queue_running: comfy.running, queue_pending: comfy.pending }),
    freeMemory: async () => log.push('free')
  }
  const studio = { comfy, characters: () => [], listJobs: () => [], refreshJob: async () => {}, gpuBusy: async () => comfy.running.length > 0 }
  const settings = { oneAtATime: on }
  const films = new Productions({ dataDir: dir, studio: () => studio, writer: () => ({ engine }), reviewer: () => ({}), oneAtATime: () => settings.oneAtATime })
  films.directorEvery = 60000
  films.idleEvery = 5
  films.unloadWriter = async () => log.push('unload')
  studio.releaseWriter = async (o) => void released.push(o)
  let p = films.create({ name: 'Morning Kiln', script: 'EXT. POTTERY YARD - DAWN\n\nTess opens the kiln.\n' })
  const sc = p.scenes[0]
  let prev = null
  for (const action of ['Tess hauls the kiln door open.', 'Close on her hands turning the bowl.', 'Tess smiles at the bowl.']) {
    p = films.editShot(p.id, sc.id, prev, { add: true, action, seconds: 5, prompt: '' })
    prev = p.scenes[0].shots.at(-1).id
  }
  const ids = films.get(p.id).scenes[0].shots.map((s) => s.id)
  films.patch(p.id, (q) => (q.scenes[0].shots[1].video = { engine: 'seedance', payer: 'plan', by: 'person' }))
  const st = Object.fromEntries(ids.map((x) => [x, { status: 'draft' }]))
  const queued = {}
  films.shotState = (sh) => st[sh.id]
  films.queuedState = (sh) => queued[sh.id] || null
  films.lookBook = async (id) => {
    log.push('look')
    films.patch(id, (q) => (q.lookbook = { at: 'now' }))
  }
  films.writeShotPrompt = async (id, scId, shotId) => {
    log.push(`prompt:${ids.indexOf(shotId) + 1}`)
    films.patch(id, (q) => (films.find(q, shotId).sh.prompt = 'a prompt'))
    st[shotId] = { status: 'ready' }
  }
  films.filmShots = async (id, shotIds) => {
    log.push(`film:${shotIds.map((x) => ids.indexOf(x) + 1).join(',')}`)
    for (const x of shotIds) st[x] = { status: 'rendering' }
    return shotIds.map((x) => ({ id: `job-${x}` }))
  }
  films.queuePaid = async (id, { shotIds }) => {
    log.push(`queue:${shotIds.map((x) => ids.indexOf(x) + 1).join(',')}`)
    for (const x of shotIds) queued[x] = { status: 'queued', queue: 'needs_ok' }
    return { items: [], held: [] }
  }
  films.reviewShot = async (id, shotId) => {
    log.push(`review:${ids.indexOf(shotId) + 1}`)
    films.patch(id, (q) => (films.find(q, shotId).sh.crew = { job: st[shotId].previewsJob, best: 1, verdict: 'usable' }))
  }
  const tick = async () => {
    films.crewTick(films.get(p.id))
    films.directorTick(films.get(p.id))
    await settle()
  }
  // a take lands: its shot has a project (crewTick reviews only filmed shots) and its previews are done
  const lands = (shotId) => {
    films.patch(p.id, (q) => (films.find(q, shotId).sh.projectId = `proj-${shotId}`))
    st[shotId] = { status: 'pick', previewsStatus: 'success', previewsJob: `pv-${shotId}`, candidates: [{ n: 1 }, { n: 2 }] }
  }
  return { dir, films, id: p.id, ids, st, queued, log, comfy, settings, tick, lands }
}
const said = (films, id) => films.get(id).feed.filter((f) => f.who === 'director').map((f) => f.text)

await ok('off (the default): a turn just runs, with no waiting, freeing or unloading', async () => {
  const { dir, films, log, comfy } = film({ on: false })
  comfy.running = [[1, 'p']]
  assert.equal(await films.turn(async () => (log.push('think'), 7)), 7)
  assert.deepEqual(log, ['think'])
  assert.equal(films.lowMemory(), false)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('on: a turn waits for the render going on and everything queued, frees ComfyUI, thinks, then lets the model go', async () => {
  const { dir, films, log, comfy } = film()
  comfy.running = [[1, 'p1']]
  comfy.pending = [[2, 'p2']]
  const t = films.turn(async () => (log.push('think'), 'done'))
  await settle()
  assert.deepEqual(log, [], 'nothing while ComfyUI renders')
  assert.equal(films.thinking, 1, 'the queue holds its ComfyUI lane while the turn waits')
  comfy.running = [[2, 'p2']]
  comfy.pending = []
  await settle()
  assert.deepEqual(log, [], 'the queued render goes first too')
  comfy.running = []
  assert.equal(await t, 'done')
  assert.deepEqual(log, ['free', 'think', 'unload'])
  assert.equal(films.thinking, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('turns go one after another, and a failing turn still lets the model go and the next one run', async () => {
  const { dir, films, log } = film()
  const a = films.turn(async () => {
    log.push('a')
    await settle(2)
    throw new Error('writer down')
  })
  const b = films.turn(async () => log.push('b'))
  await assert.rejects(a, /writer down/)
  await b
  assert.deepEqual(log, ['free', 'a', 'unload', 'free', 'b', 'unload'])
  assert.equal(films.thinking, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a writer elsewhere (Claude) thinks without a turn; ComfyUI elsewhere (cloud) means no turns at all', async () => {
  let f = film({ engine: 'claude' })
  f.comfy.running = [[1, 'p']]
  await f.films.turn(async () => f.log.push('think'))
  assert.deepEqual(f.log, ['think'])
  assert.equal(f.films.lowMemory(), true, 'the director still films one at a time')
  fs.rmSync(f.dir, { recursive: true, force: true })
  f = film({ remote: true })
  f.comfy.running = [[1, 'p']]
  await f.films.turn(async () => f.log.push('think'))
  assert.deepEqual(f.log, ['think'])
  assert.equal(f.films.lowMemory(), false)
  fs.rmSync(f.dir, { recursive: true, force: true })
})

await ok('the director: the look and the prompts in turns, one free shot filmed, reviewed, then the next', async () => {
  const { dir, films, id, ids, log, comfy, tick, lands } = film()
  films.patch(id, (q) => (q.director = { on: true, stage: 'starting', retakes: {} }))
  await tick()
  assert.deepEqual(log.splice(0), ['free', 'look', 'unload'])
  await tick()
  assert.deepEqual(log.splice(0), ['free', 'prompt:1', 'prompt:2', 'prompt:3', 'unload'])
  // only shot 1 is filmed; the paid shot goes to the queue as always
  await tick()
  assert.deepEqual(log.splice(0), ['film:1', 'queue:2'])
  assert.match(said(films, id).at(-1), /Filming shot 1 on this PC, one at a time \(One thing at a time is on\)\./)
  // shot 3 waits while shot 1 renders
  comfy.running = [[1, 'shot1']]
  await tick()
  await tick()
  assert.deepEqual(log, [])
  assert.equal(films.get(id).director.waiting, 'one-at-a-time')
  // shot 1 lands: it is reviewed (in a turn, ComfyUI freed first) before shot 3 is filmed
  comfy.running = []
  lands(ids[0])
  await tick()
  await settle()
  assert.deepEqual(log.splice(0), ['free', 'review:1', 'unload'])
  await tick()
  assert.deepEqual(log.splice(0), ['film:3'])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the reviewer waits its turn while ComfyUI renders, and the queue is told the director is thinking', async () => {
  const { dir, films, id, ids, log, comfy, lands } = film()
  films.patch(id, (q) => {
    q.lookbook = { at: 'x' }
    q.scenes[0].shots.forEach((s) => (s.prompt = 'p'))
  })
  lands(ids[0])
  comfy.running = [[1, 'someone else’s render']]
  films.crewTick(films.get(id))
  await settle()
  assert.deepEqual(log, [])
  assert.equal(films.thinking, 1)
  assert.equal(films.reviewing.size, 1)
  comfy.running = []
  await settle(8)
  assert.deepEqual(log, ['free', 'review:1', 'unload'])
  assert.equal(films.thinking, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('off, the director films every free shot at once, as before', async () => {
  const { dir, films, id, log, tick } = film({ on: false })
  films.patch(id, (q) => (q.director = { on: true, stage: 'starting', retakes: {} }))
  await tick()
  await tick()
  log.length = 0
  await tick()
  assert.deepEqual(log, ['film:1,3', 'queue:2'])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('wired: the setting is off by default, in Settings → Your PC, and the app and MCP server read it', () => {
  assert.match(read('../src/service/paths.js'), /oneAtATime: false/)
  const s = read('../src/renderer/src/components/Settings.jsx')
  assert.match(s, /label="One thing at a time"/)
  assert.match(s, /checked=\{!!settings\.oneAtATime\}/)
  const main = read('../src/main/index.js')
  assert.match(main, /oneAtATime: \(\) => !!readSettings\(BASE\)\.oneAtATime/)
  assert.match(main, /productions\.thinking \? 'Waiting while the director thinks/)
  assert.match(read('../src/mcp/server.js'), /new Productions\(\{ oneAtATime: \(\) => !!readSettings\(BASE\)\.oneAtATime/)
})

await ok('after a turn of thinking, a writer on its own server (LM Studio) is asked to let go too (#77)', () => {
  assert.ok(released.length && released.every((o) => o?.now === true), JSON.stringify(released))
})

console.log(`\n${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
