// Finals, the overnight list (GitHub #86; plan: docs/iv-studio-overnight-queue/plan.md in the IVAI workspace): drafts
// run the moment they're made, Finals wait for tonight's start time or Start now, then go one at a time only while
// ComfyUI has nothing else to do. A lost free final on this PC goes again once; nothing paid is ever sent again, and a
// paid final runs only with its own OK. Fake engines and a fake clock; nothing renders and nothing is spent.
//   node test/finals.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Queue } from '../src/service/queue.js'
import { finalsDue, finalsStart, finalsSummary, finalStatusWords, finalWords, finalsWords, clockWords, finalsSettings } from '../src/service/queuemath.js'
import { rerunRequest, rerunBlock, finalLabel } from '../src/service/finals.js'
import { Productions } from '../src/service/productions.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', String(err?.stack || err).replace(/\s+/g, ' ').slice(0, 700))
  }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-finals-'))
let dirs = 0
const at = (h, m = 0, day = 8) => new Date(2026, 11, day, h, m, 0, 0)

// A fake studio: starts and finishes make jobs, refresh reads them; ComfyUI idle or not as the test says
function rig({ clock, idle = true, keepOk = false, dir = path.join(tmp, `q${++dirs}`) } = {}) {
  const jobs = {}
  const calls = []
  let k = 0
  const st = { idle, now: clock || at(12), done: [] }
  const make = (kind) => async (input) => {
    calls.push({ kind, input })
    const id = `j${++k}`
    jobs[id] = { id, kind, status: 'running', where: 'local', plan: {}, projectId: 'p1' }
    return jobs[id]
  }
  const q = new Queue({
    dir,
    start: make('previews'),
    finish: make('finish'),
    refresh: async (id) => {
      if (!jobs[id]) throw new Error(`No job ${id}`)
      return jobs[id]
    },
    idle: () => st.idle,
    onFinalsDone: (s) => st.done.push(s),
    keepOk,
    clock: () => st.now
  })
  return { q, jobs, calls, st, dir }
}
const tick = async (q) => (await q.refreshAll(), await q.tick())
const h3 = (prompt = 'A shot') => ({ prompt, mode: 'text', character: 'none', previews: 3 })
const take = (jobId = 'src1', candidate = 2, more = {}) => ({ jobId, candidate, megapixels: 2, upscale2x: false, enhancer: 'seedvr2', ...more })

// ---------- the schedule ----------
await ok('the start time fires once a night, within six hours of it, and not when it is off', () => {
  assert.equal(finalsDue({ on: false, at: '01:00' }, at(1, 30)), null)
  assert.equal(finalsDue({ on: true, at: '01:00' }, at(0, 59)), null, 'before tonight’s start: yesterday’s is long past')
  assert.equal(finalsDue({ on: true, at: '01:00' }, at(1, 0)).getTime(), at(1, 0).getTime())
  assert.equal(finalsDue({ on: true, at: '01:00' }, at(6, 59)).getTime(), at(1, 0).getTime(), 'app opened late (or after a crash) still fires')
  assert.equal(finalsDue({ on: true, at: '01:00' }, at(7, 0)), null, 'not in the afternoon')
  assert.equal(finalsDue({ on: true, at: '01:00', lastFired: at(1, 0).toISOString() }, at(2, 0)), null, 'fired already tonight')
  assert.equal(finalsDue({ on: true, at: '23:30' }, at(0, 30, 9)).getTime(), at(23, 30, 8).getTime(), 'a 23:30 start seen after midnight')
  assert.equal(finalsStart('bad', at(12)).getHours(), 1, 'a bad time falls back to 1:00')
  assert.deepEqual(finalsSettings({ on: 1, at: '25:00' }), { on: true, at: '01:00' })
  assert.equal(clockWords('01:05'), '1:05')
})

// ---------- drafts first, finals one at a time ----------
await ok('a final waits for tonight: added in the afternoon, nothing is sent', async () => {
  const { q, calls } = rig()
  q.add(take(), { list: 'finals', kind: 'finish', label: 'Harbour · take 2' })
  await tick(q)
  assert.equal(calls.length, 0)
  assert.equal(q.list()[0].status, 'waiting')
  assert.equal(q.lanes().comfyui.waiting, 0, 'Finals are not counted as the queue’s own waiting runs')
})

await ok('Start now sends one final at a time, and only into an empty ComfyUI', async () => {
  const { q, calls, jobs, st } = rig()
  q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  q.add(take('b', 1), { list: 'finals', kind: 'finish' })
  q.startFinals('now')
  st.idle = false // somebody's draft is rendering
  await tick(q)
  assert.equal(calls.length, 0, 'a draft in ComfyUI goes first')
  st.idle = true
  await tick(q)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].kind, 'finish')
  assert.deepEqual(calls[0].input, take('a', 1), 'exactly the saved Finish settings, no OK for a free one')
  await tick(q)
  assert.equal(calls.length, 1, 'still one at a time while the first renders')
  jobs.j1.status = 'success'
  await tick(q)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].input.jobId, 'b')
})

await ok('a draft added to the queue while Finals run goes before the next final', async () => {
  const { q, calls, jobs } = rig()
  q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  q.add(take('b', 1), { list: 'finals', kind: 'finish' })
  q.startFinals('now')
  await tick(q)
  q.add(h3('A draft'), { label: 'draft' })
  jobs.j1.status = 'success'
  await tick(q)
  assert.equal(calls[1].kind, 'previews', 'the draft went next')
  jobs.j2.status = 'success'
  await tick(q)
  assert.equal(calls[2].input.jobId, 'b')
})

await ok('the start time starts tonight’s run by itself; it ends with a summary once nothing is left', async () => {
  const { q, calls, jobs, st } = rig({ clock: at(0, 30) })
  q.setFinals({ on: true, at: '01:00' })
  q.add(take('a', 1), { list: 'finals', kind: 'finish', label: 'Harbour · take 1' })
  q.add(take('b', 2), { list: 'finals', kind: 'finish', label: 'Kiln · take 2' })
  await tick(q)
  assert.equal(calls.length, 0, 'not before 1:00')
  st.now = at(1, 0)
  await tick(q)
  assert.equal(calls.length, 1)
  assert.equal(q.finals().run.by, 'time')
  jobs.j1.status = 'success'
  st.now = at(1, 5)
  await tick(q)
  jobs.j2.status = 'error'
  jobs.j2.error = 'Out of memory'
  st.now = at(1, 9)
  await tick(q)
  await tick(q)
  assert.equal(q.finals().run, null, 'the run ended')
  assert.equal(st.done.length, 1)
  assert.equal(st.done[0].finished, 1)
  assert.equal(st.done[0].failed, 1)
  assert.match(st.done[0].text, /Finals done: 1 finished, 1 didn’t \(Kiln · take 2: Out of memory\)/)
  // a final added after the run doesn't start until tomorrow night
  q.add(take('c', 1), { list: 'finals', kind: 'finish' })
  st.now = at(2, 0)
  await tick(q)
  assert.equal(calls.length, 2, 'tonight’s start already fired')
  st.now = at(1, 0, 9)
  await tick(q)
  assert.equal(calls.length, 3, 'the next night it goes')
})

await ok('Pause stops sending more; Start now carries on', async () => {
  const { q, calls, jobs } = rig()
  q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  q.add(take('b', 1), { list: 'finals', kind: 'finish' })
  q.startFinals('now')
  await tick(q)
  q.pauseFinals()
  jobs.j1.status = 'success'
  await tick(q)
  assert.equal(calls.length, 1)
  assert.ok(q.finals().run.paused, 'a paused run stays (and does not end)')
  q.startFinals('now')
  await tick(q)
  assert.equal(calls.length, 2)
})

await ok('Start now with nothing waiting says so; a take already on Finals is refused', async () => {
  const { q } = rig()
  assert.throws(() => q.startFinals('now'), /No finals are waiting/)
  q.add(take('a', 2), { list: 'finals', kind: 'finish' })
  assert.throws(() => q.add(take('a', 2), { list: 'finals', kind: 'finish' }), /in Finals already/)
  q.add(take('a', 3), { list: 'finals', kind: 'finish' }) // another take of the same run is fine
  assert.throws(() => q.add({}, { list: 'tonight' }), /Nothing to queue/)
  assert.throws(() => q.add({ candidate: 1 }, { list: 'finals', kind: 'finish' }), /Pick a take/)
})

await ok('moving and removing a final stays among Finals and spends nothing', async () => {
  const { q, calls } = rig()
  const d = q.add(h3('draft'), { label: 'draft' })
  q.tick()
  const a = q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  const b = q.add(take('b', 1), { list: 'finals', kind: 'finish' })
  q.move(b.id, -1)
  const order = q.list().filter((i) => i.list === 'finals').map((i) => i.id)
  assert.deepEqual(order, [b.id, a.id])
  q.move(b.id, -1)
  assert.deepEqual(q.list().filter((i) => i.list === 'finals').map((i) => i.id), [b.id, a.id], 'never jumps over the queue’s own runs')
  q.remove(a.id)
  assert.equal(q.list().filter((i) => i.list === 'finals').length, 1)
  await tick(q)
  assert.ok(calls.every((c) => c.kind === 'previews'), 'only the draft was ever sent')
  assert.ok(d)
})

// ---------- crashes and money ----------
await ok('a free final ComfyUI lost in a crash goes again once, exactly as it was, and never twice', async () => {
  const { q, calls, jobs } = rig()
  const it = q.add(take('a', 2), { list: 'finals', kind: 'finish' })
  q.startFinals('now')
  await tick(q)
  Object.assign(jobs.j1, { status: 'error', lost: true, error: 'ComfyUI no longer has this render' })
  await tick(q)
  assert.equal(calls.length, 2, 'sent again')
  assert.deepEqual(calls[1].input, calls[0].input, 'same take and settings')
  assert.equal(q.get(it.id).resent.jobId, 'j1')
  Object.assign(jobs.j2, { status: 'error', lost: true, error: 'ComfyUI no longer has this render' })
  await tick(q)
  await tick(q)
  assert.equal(calls.length, 2, 'a second loss is not sent again')
  assert.equal(q.get(it.id).status, 'failed')
  assert.match(q.get(it.id).note, /lost it again/, 'the note no longer says it goes again')
})

await ok('Try again puts a final that didn’t run back on the list: free ones wait, paid ones need a new OK', async () => {
  const { q, calls, jobs } = rig()
  const it = q.add(take('a', 2), { list: 'finals', kind: 'finish' })
  q.startFinals('now')
  await tick(q)
  Object.assign(jobs.j1, { status: 'error', error: 'Allocation on device: out of memory' })
  await tick(q)
  await tick(q)
  assert.equal(q.get(it.id).status, 'failed')
  assert.equal(q.again(it.id).status, 'waiting')
  assert.equal(q.get(it.id).error, null)
  assert.equal(calls.length, 1, 'nothing sent until Finals run')
  q.startFinals('now')
  await tick(q)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].input, calls[0].input, 'same take and settings')
  assert.throws(() => q.again(it.id), /didn’t run/)
  const draft = q.add({ prompt: 'x' })
  assert.throws(() => q.again(draft.id), /Only a final/)
  const paid = rig()
  const p = paid.q.add(take('s', 1, { way: 'seedance' }), { list: 'finals', kind: 'finish', price: { paid: true, max: 0.57 } })
  paid.q.approve(p.id, { approvedUsd: 0.57 })
  paid.q.startFinals('now')
  await tick(paid.q)
  Object.assign(paid.jobs.j1, { status: 'error', error: 'Seedance refused it' })
  await tick(paid.q)
  const back = paid.q.again(p.id)
  assert.equal(back.status, 'needs_ok')
  assert.equal(back.spend, null, 'its old OK is gone')
})

await ok('a real error (out of memory) is not sent again; a cloud job or a paid final lost is not sent again', async () => {
  const one = rig()
  one.q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  one.q.startFinals('now')
  await tick(one.q)
  Object.assign(one.jobs.j1, { status: 'error', error: 'Allocation on device: out of memory' })
  await tick(one.q)
  await tick(one.q)
  assert.equal(one.calls.length, 1)
  const cloud = rig()
  cloud.q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  cloud.q.startFinals('now')
  await tick(cloud.q)
  Object.assign(cloud.jobs.j1, { status: 'error', lost: true, where: 'cloud' })
  await tick(cloud.q)
  await tick(cloud.q)
  assert.equal(cloud.calls.length, 1, 'a cloud GPU job is not sent again')
  const paid = rig()
  const it = paid.q.add(take('s', 1, { way: 'seedance' }), { list: 'finals', kind: 'finish', price: { paid: true, max: 0.57 } })
  paid.q.approve(it.id, { approvedUsd: 0.57 })
  paid.q.startFinals('now')
  await tick(paid.q)
  assert.equal(paid.calls.length, 1)
  Object.assign(paid.jobs.j1, { status: 'error', lost: true })
  await tick(paid.q)
  await tick(paid.q)
  assert.equal(paid.calls.length, 1, 'a paid final is never sent again')
  // and the queue's own (not Finals) runs keep today's rule: never sent again
  const now = rig()
  now.q.add(h3('draft'))
  await tick(now.q)
  Object.assign(now.jobs.j1, { status: 'error', lost: true })
  await tick(now.q)
  await tick(now.q)
  assert.equal(now.calls.length, 1)
})

await ok('a paid final without its own OK is never sent; with it, the OK goes to the engine as agreed', async () => {
  const { q, calls } = rig()
  const it = q.add(take('s', 1, { way: 'seedance' }), { list: 'finals', kind: 'finish', price: { paid: true, max: 0.57 } })
  assert.equal(it.paid, true)
  assert.equal(it.status, 'needs_ok')
  assert.throws(() => q.startFinals('now'), /No finals are waiting/, 'one waiting for an OK can’t run unattended')
  q.approve(it.id, { approvedUsd: 0.57 })
  q.startFinals('now')
  await tick(q)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].input.spend, { approvedUsd: 0.57 })
  assert.equal(calls[0].input.way, 'seedance')
})

await ok('a paid final whose price went up stops for a new OK; the others carry on', async () => {
  const jobs = {}
  let k = 0
  const calls = []
  const q = new Queue({
    dir: path.join(tmp, `q${++dirs}`),
    start: async () => ({ id: 'x' }),
    finish: async (input) => {
      calls.push(input)
      if (input.way === 'seedance') throw Object.assign(new Error('This costs up to $0.80; only $0.57 was agreed to.'), { code: 'needs_confirm' })
      const id = `f${++k}`
      jobs[id] = { id, status: 'running', where: 'local', plan: {} }
      return jobs[id]
    },
    refresh: async (id) => jobs[id],
    idle: () => true
  })
  const paid = q.add(take('s', 1, { way: 'seedance' }), { list: 'finals', kind: 'finish', price: { paid: true, max: 0.57 } })
  q.approve(paid.id, { approvedUsd: 0.57 })
  q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  q.startFinals('now')
  await q.tick()
  await q.tick()
  assert.equal(q.get(paid.id).status, 'needs_ok')
  assert.match(q.get(paid.id).error, /0\.80/)
  assert.equal(q.get(paid.id).spend, null)
  assert.equal(calls.filter((c) => !c.way).length, 1, 'the free final still went')
})

await ok('after a restart: waiting finals keep waiting, a paid final asks for its OK again, a mid-send one is unsure', async () => {
  const { q, dir } = rig()
  q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  const paid = q.add(take('s', 1, { way: 'seedance' }), { list: 'finals', kind: 'finish', price: { paid: true, max: 0.57 } })
  q.approve(paid.id, { approvedUsd: 0.57 })
  const mid = q.add(take('b', 1), { list: 'finals', kind: 'finish' })
  q.save({ ...q.get(mid.id), status: 'sending' })
  q.setFinals({ on: true, at: '01:00' })
  const again = new Queue({ dir, start: async () => ({}), finish: async () => ({}), refresh: async () => ({}) })
  const byJob = Object.fromEntries(again.list().map((i) => [i.input.jobId, i]))
  assert.equal(byJob.a.status, 'waiting')
  assert.equal(byJob.s.status, 'needs_ok')
  assert.equal(byJob.s.spend, null)
  assert.equal(byJob.b.status, 'unsure')
  assert.deepEqual([again.finals().on, again.finals().at], [true, '01:00'], 'the start time is kept')
})

await ok('the PC stays awake for Finals only while a time is set or they run', () => {
  const { q } = rig()
  q.add(take('a', 1), { list: 'finals', kind: 'finish' })
  assert.equal(q.busy(), false, 'no time set: nothing to stay up for')
  q.setFinals({ on: true })
  assert.equal(q.busy(), true)
  q.setFinals({ on: false })
  q.startFinals('now')
  assert.equal(q.busy(), true)
})

// ---------- Run again tonight ----------
const hunt = {
  id: 'h1',
  kind: 'previews',
  status: 'success',
  projectId: 'p9',
  name: 'harbour_dusk_k3j9x2ab_r2',
  plan: {
    request: { prompt: '{char} on the pier', mode: 'reference', character: 'tess', megapixels: 0.3, steps: 4, previews: 2, seed: 4242, aspect: '16:9', seconds: 5, speed: 'fast', media: [{ kind: 'picture', file: 'minimax_h3/pier.png' }] },
    asked: { prompt: '@tess on the pier', mode: 'reference', character: 'tess', media: [{ kind: 'picture', file: 'C:/pics/pier.png' }], voiceLine: null }
  }
}
await ok('Run again tonight keeps the words, pictures, character and seed, at Quality’s size, steps and takes', () => {
  const r = rerunRequest(hunt)
  assert.equal(r.prompt, '@tess on the pier', 'the words as written')
  assert.deepEqual(r.media, [{ kind: 'picture', file: 'C:/pics/pier.png' }], 'the files on this PC')
  assert.equal(r.character, 'tess')
  assert.equal(r.seed, 4242)
  assert.equal(r.projectId, 'p9', 'lands in the same shot')
  assert.deepEqual([r.speed, r.megapixels, r.steps, r.previews], ['quality', 0.4, 8, 3])
  assert.equal(r.aspect, '16:9')
  assert.equal(r.seconds, 5)
  assert.equal(rerunRequest({ ...hunt, plan: { ...hunt.plan, request: { ...hunt.plan.request, mode: 'continue' }, asked: { ...hunt.plan.asked, mode: 'continue' } } }).previews, 1, 'Continue makes one take')
})

await ok('Run again tonight: only finished H3 runs that kept what they were asked', () => {
  assert.equal(rerunBlock(hunt), null)
  assert.match(rerunBlock({ ...hunt, plan: { ...hunt.plan, engine: 'seedance' } }), /Only MiniMax H3/)
  assert.equal(rerunRequest({ ...hunt, plan: { ...hunt.plan, engine: 'ltx' } }), null)
  assert.match(rerunBlock({ ...hunt, plan: { request: hunt.plan.request } }), /before IV Studio kept/)
  assert.match(rerunBlock({ ...hunt, status: 'running' }), /finish first/)
  assert.match(rerunBlock({ ...hunt, kind: 'finish' }), /Only a run/)
  assert.equal(finalLabel(hunt, { again: true }), 'Harbour dusk · again')
  assert.equal(finalLabel(hunt, { candidate: 2 }), 'Harbour dusk · take 2')
})

await ok('a run-again final is sent with start(), as a run, with no OK', async () => {
  const { q, calls } = rig()
  q.add(rerunRequest(hunt), { list: 'finals', label: finalLabel(hunt, { again: true }) })
  q.startFinals('now')
  await tick(q)
  assert.equal(calls[0].kind, 'previews')
  assert.equal(calls[0].input.seed, 4242)
  assert.equal(calls[0].input.spend, undefined)
})

// ---------- the window's words ----------
await ok('the tray’s words for Finals', () => {
  const w = (s, items) => finalsWords(s, items)
  const waiting = [{ list: 'finals', status: 'waiting' }, { list: 'finals', status: 'waiting' }]
  assert.equal(w({ on: true, at: '01:00' }, waiting), '2 waiting for 1:00 tonight')
  assert.equal(w({ on: false, at: '01:00' }, waiting), '2 waiting: set a time or press Start now')
  assert.equal(w({ run: { paused: false } }, waiting), 'Running now: one at a time, your drafts go first')
  assert.equal(w({ run: { paused: true } }, waiting), 'Paused')
  assert.equal(finalWords({ kind: 'finish', input: take('a', 2) }), 'Take 2 · 2 MP · SeedVR2')
  assert.equal(finalWords({ kind: 'finish', input: { candidate: 1, megapixels: 1, upscale2x: true, enhancer: 'none' } }), 'Take 1 · 1 MP + 2x')
  assert.equal(finalWords({ kind: 'finish', input: { candidate: 3, way: 'seedance' } }), 'Take 3 · Seedance 1080p')
  assert.equal(finalWords({ kind: 'previews', input: rerunRequest(hunt) }), 'Again at Quality · 3 takes')
  assert.equal(finalStatusWords({ status: 'waiting' }, {}), 'Waiting for tonight')
  assert.equal(finalStatusWords({ status: 'waiting' }, { run: { paused: false } }), 'Next, once ComfyUI is free')
  assert.match(finalStatusWords({ status: 'needs_ok' }, {}), /Needs your OK/)
  assert.equal(finalStatusWords({ status: 'done', resent: { at: 'x' } }, {}), 'Done (sent again once after a crash)')
  assert.equal(finalsSummary([], null).text, 'Finals: nothing ran.')
})

// ---------- Film it: Finish the picked takes tonight ----------
await ok('Film it lines up each shot’s picked take, exactly as Finish would send it, and leaves the rest out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-film-finals-'))
  const takes = (n) => Array.from({ length: n }, (_, i) => ({ kind: 'preview', candidate: i + 1, url: `t${i + 1}`, path: `t${i + 1}.mp4` }))
  const hunt = (id, extra = {}) => ({ id, kind: 'previews', status: 'success', createdAt: '2026-12-08T10:00:00Z', outputs: takes(3), plan: {}, ...extra })
  const jobs = {
    pa: [hunt('ha')],
    pb: [hunt('hb')],
    pc: [hunt('hc'), { id: 'fc', kind: 'finish', parent: 'hc', status: 'success', createdAt: '2026-12-08T11:00:00Z', outputs: [{ kind: 'final', url: 'f', path: 'f.mp4' }], plan: { finish: { candidate: 2 } } }],
    pd: [hunt('hd', { plan: { engine: 'magi2' } })],
    pe: [{ id: 'he', kind: 'previews', status: 'running', createdAt: '2026-12-08T10:00:00Z', outputs: [] }]
  }
  const films = new Productions({ dataDir: dir, studio: () => ({ listJobs: (pid) => jobs[pid] || [] }) })
  const p = films.create({ name: 'Kiln' })
  films.patch(p.id, (q) => {
    q.scenes = [
      { id: 's1', shots: [{ id: 'a', projectId: 'pa', prompt: 'x', crew: { job: 'ha', best: 2 } }, { id: 'b', projectId: 'pb', prompt: 'x', voiceLine: 'line.wav' }, { id: 'c', projectId: 'pc', prompt: 'x' }] },
      { id: 's2', shots: [{ id: 'd', projectId: 'pd', prompt: 'x' }, { id: 'e', projectId: 'pe', prompt: 'x' }, { id: 'f', prompt: 'x' }] }
    ]
  })
  const all = films.finishTonight(p.id)
  assert.deepEqual(
    all.items.map((x) => [x.shotId, x.take, x.label]),
    [
      ['a', 2, 'Kiln · scene 1 shot 1 · take 2'],
      ['b', 1, 'Kiln · scene 1 shot 2 · take 1']
    ],
    'the reviewer’s pick, else take 1; finished, filming and unfilmed shots are left out'
  )
  assert.deepEqual(all.items[0].input, { jobId: 'ha', candidate: 2, megapixels: 2, upscale2x: false, fps: 0, audio: 'pass' }, 'what Finish sends (2 MP with no speed preset)')
  assert.equal(all.items[1].input.audio, 'voice', 'a shot with its voice line keeps it as its sound')
  assert.deepEqual(all.skipped.map((x) => x.label), ['Kiln · scene 2 shot 1'], 'a paid model’s take is said, not added')
  assert.match(all.skipped[0].why, /MAGI-2|paid/)
  assert.deepEqual(films.finishTonight(p.id, { sceneId: 's2' }).items, [], 'one scene only')
  const one = films.finishTonight(p.id, { shotId: 'b', candidate: 3 })
  assert.deepEqual(one.items.map((x) => [x.shotId, x.take, x.input.candidate]), [['b', 3, 3]], 'a take picked by hand')
  assert.match(films.finishTonight(p.id, { shotId: 'b', candidate: 7 }).skipped[0].why, /no take 7/)
  assert.match(films.finishTonight(p.id, { shotId: 'c' }).skipped[0].why, /finished already/)
  assert.match(films.finishTonight(p.id, { shotId: 'f' }).skipped[0].why, /hasn’t been filmed/)
  films.patch(p.id, (q) => (q.settings = { ...(q.settings || {}), speed: 'balanced' }))
  const fast = films.finishTonight(p.id, { shotId: 'a' }).items[0].input
  assert.deepEqual([fast.megapixels, fast.upscale2x], [1, true], 'the film’s speed preset sets the size, as Finish does')
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---------- the wiring ----------
await ok('the wiring: Finals in the tray, Finish tonight and Run again tonight, no OK when adding, none from chat', () => {
  const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
  const main = src('../src/main/index.js')
  const add = main.slice(main.indexOf("handle('runqueue:addFinal'"), main.indexOf("handle('runqueue:finalsSet'"))
  assert.match(add, /spend: _no/, 'an OK sent along with adding is dropped')
  assert.doesNotMatch(add, /approve\(/, 'adding never agrees to a price')
  assert.match(main, /finish: async \(opts\) => \{[\s\S]*?studio\.finishCandidate\(opts\)/)
  assert.match(main, /comfyIdle = !!q && !\(q\.queue_running \|\| \[\]\)\.length && !\(q\.queue_pending \|\| \[\]\)\.length/)
  assert.match(main, /buttons: \['Keep IV Studio open', 'Quit anyway'\]/)
  const shot = src('../src/renderer/src/components/Shot.jsx')
  assert.equal((shot.match(/>\s*Finish tonight\s*</g) || []).length, 3, 'the H3, LTX and Seedance Finish panels')
  assert.match(shot, /Run again tonight/)
  const tonight = shot.slice(shot.indexOf('async function addTonight'), shot.indexOf('function Strength('))
  assert.ok(tonight.indexOf('confirmSpend(') > tonight.indexOf('addFinal(') && tonight.indexOf('q.approve(') > tonight.indexOf('confirmSpend('), 'a paid final is OK’d by its own confirm, after adding')
  assert.match(tonight, /if \(!spend\) \{\s*await q\.remove\(item\.id\)/, 'no OK: it comes off the list again')
  const hub = src('../src/renderer/src/components/RenderHub.jsx')
  assert.match(hub, /<FinalsList items=\{finals\}/)
  assert.match(hub, /<QueueList queue=\{now\}/, 'Start all only sees the queue’s own runs')
  assert.match(src('../src/preload/index.js'), /addFinal: call\('runqueue:addFinal'\)/)
  assert.match(hub, /q\.finalAgain\(it\.id\)/, 'Try again on a final that didn’t run')
  const film = main.slice(main.indexOf("handle('productions:finishTonight'"), main.indexOf("handle('runqueue:add',"))
  assert.match(film, /runQueue\.add\(x\.input, \{ label: x\.label, list: 'finals', kind: 'finish' \}\)/, 'film finals go on Finals as finishes, free (no price, no OK)')
  assert.match(film, /!opts\.candidate && inFinals\(x\.input\.jobId\)/, 'a shot with a take in Finals already is counted, not added twice')
  assert.match(src('../src/preload/index.js'), /finishTonight: call\('productions:finishTonight'\)/)
  const projects = src('../src/renderer/src/components/Projects.jsx')
  assert.match(projects, /Finish the \{plural\(toFinish\.length, 'picked take'\)\} tonight/, 'Film it’s button')
  assert.match(projects, /Finish picks tonight/, 'each scene’s')
  assert.match(projects, /P\(\)\.finishTonight\(v\.id, \{ shotId: sh\.id, candidate: c\.n \}\)/, 'and Finish tonight on a take')
  assert.doesNotMatch(src('../src/mcp/server.js'), /runqueue|addFinal|finalsStart|finalsSet|finishTonight/, 'chat has no way into Finals')
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`${n - failed} of ${n} passed`)
if (failed) process.exit(1)
