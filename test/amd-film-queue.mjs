// GitHub #94, the part left after ComfyUI 0.49.1: on an AMD card under Windows, renders from Create and the Shots page
// went through, but Film it (a project's shots, a scene at a time) still crashed ComfyUI after the first render.
// duder3d's log: the second take loaded H3's text encoder again straight after the first finished, with no unload
// between. Film it sent every shot to ComfyUI at once, so they all waited in ComfyUI's own queue, and the AMD crash
// guard frees ComfyUI's memory only while that queue is empty: it freed before the first shot and never again.
// Now, with the guard on (and only there), Film it and Retry failed shots put the shots in IV Studio's queue, which
// sends one run to ComfyUI at a time, so the guard frees ComfyUI before every shot. NVIDIA, Macs, Linux, the cloud and
// the guard turned off are unchanged. The real Studio, Productions and Queue against a stand-in ComfyUI: nothing
// renders, and no real AMD card was used.
//   node test/amd-film-queue.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Studio } from '../src/service/studio.js'
import { Productions } from '../src/service/productions.js'
import { Queue } from '../src/service/queue.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

const STATS = {
  amd: { system: { os: 'win32', pytorch_version: '2.9.1+rocm7.2.1' }, devices: [{ name: 'cuda:0 AMD Radeon RX 7900 XTX : native', type: 'cuda' }] },
  nvidia: { system: { os: 'win32', pytorch_version: '2.9.1+cu130' }, devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 4090 : cudaMallocAsync', type: 'cuda' }] }
}

// ---------- the stand-in ComfyUI: keeps what it was sent and every /free, in order ----------
const comfy = { stats: STATS.amd, pending: [], extra: {}, last: null, log: [], n: 0 }
const body = (req) =>
  new Promise((done) => {
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => done(text))
  })
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/queue' && req.method === 'GET') return res.end(JSON.stringify({ queue_running: [], queue_pending: comfy.pending.map((p, i) => [i + 10, p, {}, comfy.extra[p] || {}]) }))
  if (u.pathname === '/prompt' && req.method === 'POST') {
    const sent = JSON.parse(await body(req))
    const id = `p-${++comfy.n}`
    comfy.extra[id] = sent.extra_data || {}
    comfy.last = id
    comfy.pending.push(id)
    comfy.log.push(`prompt:${id}:waiting ${comfy.pending.length - 1}`)
    return res.end(JSON.stringify({ prompt_id: id, number: comfy.n, node_errors: {} }))
  }
  if (u.pathname === '/free') {
    await body(req)
    comfy.log.push('free')
    return res.end('{}')
  }
  if (u.pathname === '/system_stats') return res.end(JSON.stringify(comfy.stats))
  // the last job ComfyUI ran, as its history keeps it (IV Studio frees between model families from it)
  if (u.pathname === '/history' && comfy.last) return res.end(JSON.stringify({ [comfy.last]: { prompt: [0, comfy.last, {}, comfy.extra[comfy.last]] } }))
  if (u.pathname.startsWith('/history')) return res.end('{}')
  await body(req)
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`

// a fresh IV Studio on its own data, with the guard switch and the queue as the app wires them (index.js)
const make = ({ stats = STATS.amd, guard = true, queue = true } = {}) => {
  comfy.stats = stats
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-amdq-'))
  const studio = new Studio({ dataDir: dir, resourcesDir: path.resolve('resources'), comfyUrl: url })
  studio.amdCrashGuard = () => guard
  studio.comfy.settleMs = 0
  const q = queue ? new Queue({ dir: path.join(dir, 'queue'), start: (input) => studio.generatePreviews(input), refresh: (id) => studio.getJob(id, { refresh: false }) }) : null
  if (q) QUEUES.push(q)
  const films = new Productions({ dataDir: dir, studio: () => studio, queue: () => q })
  return { dir, studio, q, films }
}
const P = (n) => `integrated_multimodal_description:\n[Shot 1] Medium static shot: a lighthouse keeper climbs stair ${n}.\n\noverall_soundscape:\nWind.\n\nnon_diegetic_music:\nN/A`
const film = (films, n) => {
  let p = films.create({ name: 'The Lighthouse' })
  p = films.setScript(p.id, 'INT. LIGHTHOUSE - NIGHT\n\nThe keeper climbs.\n')
  const sid = p.scenes[0].id
  for (let i = 1; i <= n; i++) p = films.editShot(p.id, sid, p.scenes[0].shots.at(-1)?.id || null, { add: true, action: `The keeper climbs stair ${i}.`, seconds: 5, prompt: P(i) })
  p = films.patch(p.id, (q) => q.scenes[0].shots.forEach((t) => ((t.character = ''), (t.line = ''))))
  return p.id
}
const settle = (studio, q) => {
  for (const it of q.list().filter((i) => i.status === 'sent')) studio.updateJob(it.jobId, { status: 'success', finishedAt: new Date().toISOString(), outputs: [] })
  comfy.pending = []
}
// every queue made so far: a part's queue can still be sending its first run in the background (the tick Film it starts
// without waiting), so each part waits for them first; otherwise that late send lands in the next part's count
const QUEUES = []
const reset = async () => {
  for (let i = 0; i < 3; i++) await Promise.all(QUEUES.map((q) => q.ticking).filter(Boolean))
  comfy.last = null
  comfy.log = []
  comfy.pending = []
}

try {
  // ---------- the guard decides ----------
  {
    const amd = make()
    check('AMD on Windows, guard on: one at a time', (await amd.studio.comfy.amdHolds()) === true)
    const off = make({ guard: false })
    check('the guard turned off: as before', (await off.studio.comfy.amdHolds()) === false)
    const nv = make({ stats: STATS.nvidia })
    check('NVIDIA: as before', (await nv.studio.comfy.amdHolds()) === false)
  }

  // ---------- before: what the report saw (the guard off sends them all at once) ----------
  {
    await reset()
    const { films } = make({ guard: false })
    const id = film(films, 3)
    const jobs = await films.renderScene(id, null, { previews: 2, fromSketch: false })
    check('without the guard Film it still sends all three to ComfyUI at once', jobs.length === 3 && jobs.every((j) => j.id) && comfy.pending.length === 3, `${jobs.length} jobs, ${comfy.pending.length} in ComfyUI`)
    check('so the second and third wait behind it in ComfyUI with no free between (the crash in the report)', comfy.log.slice(2).map((l) => l.split(':')[2]).join() === 'waiting 1,waiting 2' && comfy.log.filter((l) => l === 'free').length <= 1, comfy.log.join(' '))
  }

  // ---------- after: the guard on, Film it goes through the queue ----------
  {
    await reset()
    const { studio, q, films } = make()
    const id = film(films, 3)
    const out = await films.renderScene(id, null, { previews: 2, fromSketch: false })
    check('Film it lines the three shots up in the queue', out.length === 3 && out.every((j) => j.queued && !j.id) && q.list().length === 3, JSON.stringify(out))
    await q.tick()
    check('only the first goes to ComfyUI', comfy.pending.length === 1 && q.list().filter((i) => i.status === 'sent').length === 1, `${comfy.pending.length} in ComfyUI`)
    let v = await films.view(id)
    check('the other two show as waiting their turn', v.scenes[0].shots.filter((s) => s.state.status === 'queued').length === 2, JSON.stringify(v.scenes[0].shots.map((s) => s.state.status)))
    for (let k = 0; k < 2; k++) {
      settle(studio, q)
      await q.refreshAll()
      await q.tick()
    }
    settle(studio, q)
    await q.refreshAll()
    const prompts = comfy.log.filter((l) => l.startsWith('prompt:'))
    check('all three were sent, one by one, each into an empty ComfyUI', prompts.length === 3 && prompts.every((l) => l.endsWith('waiting 0')), prompts.join(' '))
    check('ComfyUI was freed right before every one of them', prompts.length === 3 && comfy.log.every((l, i) => !l.startsWith('prompt:') || comfy.log[i - 1] === 'free'), comfy.log.join(' '))
    films.settleQueued(id)
    v = await films.view(id)
    check('each shot ends with its own takes in Shots', v.scenes[0].shots.every((s) => s.projectId && !s.queued), JSON.stringify(v.scenes[0].shots.map((s) => [s.projectId, s.queued])))
    const again = await films.renderScene(id, null, { previews: 2, fromSketch: false })
    check('Film it again has nothing left to send', again.length === 0 && q.list().length === 3)
  }

  // ---------- a shot already waiting isn't sent twice ----------
  {
    await reset()
    const { q, films } = make()
    const id = film(films, 2)
    await films.renderScene(id, null, { previews: 2, fromSketch: false })
    const twice = await films.renderScene(id, null, { previews: 2, fromSketch: false })
    check('Film it while shots wait in the queue sends nothing more', twice.length === 0 && q.list().length === 2, `${twice.length}, ${q.list().length} items`)
  }

  // ---------- Retry failed shots goes through the queue too ----------
  {
    await reset()
    const { studio, q, films } = make({ guard: false })
    const id = film(films, 2)
    const jobs = await films.renderScene(id, null, { previews: 2, fromSketch: false })
    for (const j of jobs) studio.updateJob(j.id, { status: 'error', error: 'ComfyUI lost it.', lost: true, finishedAt: new Date().toISOString() })
    comfy.pending = []
    studio.amdCrashGuard = () => true
    comfy.log = []
    const r = await films.retryFailed(id)
    check('both failed shots wait in the queue instead of going to ComfyUI at once', r.jobs.length === 2 && r.jobs.every((j) => j.queued) && q.list().length === 2 && !r.held.length, JSON.stringify(r))
    await q.tick()
    check('one goes to ComfyUI, freed first', comfy.pending.length === 1 && comfy.log.join(' ') === 'free prompt:p-' + (comfy.n) + ':waiting 0', comfy.log.join(' '))
  }

  // ---------- IV Studio's MCP server has no queue: one shot per call ----------
  {
    await reset()
    const { films } = make({ queue: false })
    const id = film(films, 3)
    const first = await films.renderScene(id, null, { previews: 2, fromSketch: false })
    check('without a queue it sends one shot and says how many wait', first.length === 1 && first[0].id && films.heldBack === 2 && comfy.pending.length === 1, `${first.length} jobs, heldBack ${films.heldBack}`)
  }
} finally {
  server.close()
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
