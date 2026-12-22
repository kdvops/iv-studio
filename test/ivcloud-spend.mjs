// IV Cloud's price before each render (src/main/ivcloudspend.js, IV Cloud plan Task S5): the window's question for
// runs the person starts, the spending limit for runs nobody is watching, and IvCloudComfy.submit using it. Stand-ins
// only: nothing reaches IV Cloud and nothing is spent.
//   node test/ivcloud-spend.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { aboutCredits, BUDGET_CODE, ivCloudAsker, runUnattended } from '../src/main/ivcloudspend.js'
import { IvCloudComfy } from '../src/service/ivcloud.js'
import { readLedger, spentToday } from '../src/service/spending.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', String(err?.stack || err).replace(/\s+/g, ' ').slice(0, 600))
  }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ivc-spend-'))
let dirs = 0
const dir = () => fs.mkdirSync(path.join(tmp, `d${++dirs}`), { recursive: true }) || path.join(tmp, `d${dirs}`)
const price = { estimate_seconds: 300, hold_credits: 90, by_gpu: [{ gpu_class: 'default', credits: 40 }, { gpu_class: 'h100', credits: 60 }] }
const limitOn = { chatBudget: { on: true, daily: 1000, perStep: 250 } }

await ok('about: the dearest GPU for the estimate, never more than the hold', () => {
  assert.equal(aboutCredits(price), 60)
  assert.equal(aboutCredits({ hold_credits: 90, by_gpu: [{ credits: 120 }] }), 90)
  assert.equal(aboutCredits({ hold_credits: 90 }), 90)
})

await ok('a render the person starts asks the window with the price, the hold and the balance', async () => {
  const asked = []
  const askSpend = ivCloudAsker({ me: async () => ({ balance: { available: 1240, held: 0 } }), ask: async (q) => (asked.push(q), true), settings: () => ({}), dataDir: dir() })
  const spend = await askSpend({ price, estimateSeconds: 300, label: 'Shot 2', kind: 'previews' })
  assert.deepEqual(spend, { approvedCredits: 90 })
  assert.deepEqual(asked, [{ kind: 'ivcloud-price', credits: 60, hold: 90, available: 1240, seconds: 300, label: 'Shot 2' }])
})

await ok('Cancel in the window starts nothing and says so', async () => {
  const askSpend = ivCloudAsker({ me: async () => ({ balance: { available: 1240 } }), ask: async () => false, settings: () => ({}), dataDir: dir() })
  await assert.rejects(askSpend({ price }), (e) => e.code === 'cancelled' && /wasn’t confirmed/.test(e.message))
})

await ok('a balance that can’t be read still asks (available is null)', async () => {
  const asked = []
  const askSpend = ivCloudAsker({ me: async () => Promise.reject(new Error('offline')), ask: async (q) => (asked.push(q), true), settings: () => ({}), dataDir: dir() })
  await askSpend({ price })
  assert.equal(asked[0].available, null)
})

await ok('nobody watching, limit on: goes without asking and is written in the day’s IV Cloud record', async () => {
  const d = dir()
  let asked = 0
  const askSpend = ivCloudAsker({ me: async () => ({ balance: { available: 1240 } }), ask: async () => (asked++, true), settings: () => limitOn, dataDir: d })
  const spend = await runUnattended('finals', () => askSpend({ price, kind: 'finish' }))
  assert.equal(spend.approvedCredits, 90)
  assert.equal(asked, 0, 'no window asked')
  const e = readLedger(d)
  assert.equal(e.length, 1)
  assert.equal(e[0].provider, 'ivcloud')
  assert.equal(spentToday(e, new Date(), 'ivcloud'), 90)
  assert.equal(spentToday(e, new Date()), 0, 'not counted as Comfy.org credits')
})

await ok('nobody watching: past the day’s limit it stops with the reason; nothing written', async () => {
  const d = dir()
  const askSpend = ivCloudAsker({ me: async () => ({ balance: { available: 5000 } }), ask: async () => true, settings: () => ({ chatBudget: { on: true, daily: 150, perStep: 250 } }), dataDir: d })
  await runUnattended('finals', () => askSpend({ price }))
  await assert.rejects(
    runUnattended('finals', () => askSpend({ price })),
    (e) => e.code === BUDGET_CODE && /Only 60 credits are left/.test(e.message)
  )
  assert.equal(readLedger(d).length, 1)
})

await ok('nobody watching, limit off: stops and says how to let it go', async () => {
  const askSpend = ivCloudAsker({ me: async () => ({ balance: { available: 5000 } }), ask: async () => true, settings: () => ({}), dataDir: dir() })
  await assert.rejects(
    runUnattended('finals', () => askSpend({ price })),
    (e) => e.code === BUDGET_CODE && /spending limit: turn one on in Settings → Agents/.test(e.message)
  )
})

await ok('nobody watching: not enough credits stops, naming IV Cloud', async () => {
  const askSpend = ivCloudAsker({ me: async () => ({ balance: { available: 50 } }), ask: async () => true, settings: () => limitOn, dataDir: dir() })
  await assert.rejects(
    runUnattended('finals', () => askSpend({ price })),
    (e) => e.code === BUDGET_CODE && /Your IV Cloud balance is 50 credits/.test(e.message)
  )
})

// IvCloudComfy.submit with the asker: the window's OK reaches the API as the hold; Cancel sends nothing
const stubApi = (jobs) => ({
  price: async (secs) => ({ ...price, estimate_seconds: secs }),
  createJob: async (j) => (jobs.push(j), { id: `job${jobs.length}`, hold_credits: 90 }),
  objectInfo: async () => ({}),
  systemStats: async () => ({ system: {}, devices: [] }),
  uploadFile: async () => ({ id: 'u1', sha256: 'x' })
})
const graph = () => ({ 1: { class_type: 'SaveImage', inputs: { filename_prefix: 'iv_studio/test' } } })

await ok('submit: asks once, then sends with the agreed credits', async () => {
  const jobs = []
  const c = new IvCloudComfy(stubApi(jobs))
  let asks = 0
  c.askSpend = async ({ price: p }) => (asks++, { approvedCredits: p.hold_credits })
  c.prepareGraph = async () => {}
  const id = await c.submit(graph(), { iv_studio: { kind: 'image', label: 'A picture' } })
  assert.equal(id, 'job1')
  assert.equal(asks, 1)
  assert.equal(jobs.length, 1)
})

await ok('submit: Cancel sends nothing', async () => {
  const jobs = []
  const c = new IvCloudComfy(stubApi(jobs))
  c.askSpend = async () => {
    throw Object.assign(new Error('Not rendered: the IV Cloud price wasn’t confirmed.'), { code: 'cancelled' })
  }
  c.prepareGraph = async () => {}
  await assert.rejects(c.submit(graph(), {}), (e) => e.code === 'cancelled')
  assert.equal(jobs.length, 0)
})

await ok('submit: an OK already given (a queue item’s own) is used without asking again', async () => {
  const jobs = []
  const c = new IvCloudComfy(stubApi(jobs))
  let asks = 0
  c.askSpend = async () => (asks++, { approvedCredits: 90 })
  c.prepareGraph = async () => {}
  await c.submit(graph(), {}, { spend: { approvedCredits: 90 } })
  assert.equal(asks, 0)
  assert.equal(jobs.length, 1)
})

await ok('submit: with no asker it still refuses without an OK (needs_confirm), as before', async () => {
  const jobs = []
  const c = new IvCloudComfy(stubApi(jobs))
  c.prepareGraph = async () => {}
  await assert.rejects(c.submit(graph(), {}), (e) => e.code === 'needs_confirm')
  assert.equal(jobs.length, 0)
})

await ok('the queue sends tonight’s Finals as runs nobody is watching, and its own runs as watched', async () => {
  const { Queue } = await import('../src/service/queue.js')
  const { isUnattended } = await import('../src/service/unattended.js')
  const seen = []
  const q = new Queue({
    dir: dir(),
    start: async (input) => (seen.push([input.prompt, isUnattended()]), { id: `j${seen.length}` }),
    finish: async (input) => (seen.push([input.prompt, isUnattended()]), { id: `j${seen.length}` }),
    refresh: async (id) => ({ id, status: 'queued' })
  })
  await q.send({ id: 'a', lane: 'comfyui', status: 'waiting', input: { prompt: 'drafted now' } })
  await q.send({ id: 'b', lane: 'comfyui', status: 'waiting', list: 'finals', kind: 'finish', input: { prompt: 'tonight' } })
  assert.deepEqual(seen, [['drafted now', false], ['tonight', true]])
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n - failed} of ${n} passed`)
if (failed) process.exit(1)
