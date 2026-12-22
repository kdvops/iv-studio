// The queue (src/service/queue.js) and finding cloud renders on the volume (src/service/volumerescue.js): multi-queue
// phase 1 (docs/iv-studio-multi-queue/plan.md in the IVAI workspace). Lanes, each item's own OK, nothing ever sent
// twice, restarts, and a render whose cloud ComfyUI forgot it. A stand-in ComfyUI and the stand-in Higgsfield CLI
// (test/fixtures/hf-standin.mjs) answer; nothing reaches Comfy.org or Higgsfield and nothing is spent.
//   node test/queue.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { confirmTotals, DEFAULT_LIMITS, laneOf, MAX_OPEN, okFor, planLimit, Queue, spendFits } from '../src/service/queue.js'
import { fromVolume, savesOf } from '../src/service/volumerescue.js'
import { confirmPlan, priceWords, shortLabel, stageTone, statusTone, runLabel, statusWords, TERMS_WAIT, whereWords } from '../src/service/queuemath.js'
import { HiggsfieldPlan } from '../src/service/higgsfieldcli.js'
import { Studio } from '../src/service/studio.js'
import { MAGI } from '../src/service/magi.js'
import { SEEDANCE } from '../src/service/seedance.js'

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-queue-'))
let dirs = 0
const freshDir = () => path.join(tmp, `q${++dirs}`)

// ---------- the pure parts ----------
await ok('lanes: H3, LTX and Comfy-credit runs share ComfyUI; the Higgsfield plan and key are their own', () => {
  assert.equal(laneOf({ engine: 'h3' }), 'comfyui')
  assert.equal(laneOf({}), 'comfyui')
  assert.equal(laneOf({ engine: 'ltx' }), 'comfyui')
  assert.equal(laneOf({ engine: MAGI, payer: 'comfy' }), 'comfyui')
  assert.equal(laneOf({ engine: SEEDANCE }), 'comfyui', 'Seedance with no payer is the Comfy account')
  assert.equal(laneOf({ engine: MAGI, payer: 'plan' }), 'hf-plan')
  assert.equal(laneOf({ engine: SEEDANCE, payer: 'plan' }), 'hf-plan')
  assert.equal(laneOf({ engine: MAGI, payer: 'key' }), 'hf-key')
  assert.equal(laneOf({ engine: MAGI }), 'hf-key', 'older MAGI-2 runs were on a key')
})

await ok('an OK is in its lane’s money: credits for the plan, dollars for the rest', () => {
  assert.ok(spendFits('hf-plan', { approvedCredits: 35 }))
  assert.ok(!spendFits('hf-plan', { approvedUsd: 99 }))
  assert.ok(spendFits('comfyui', { approvedUsd: 0.58 }))
  assert.ok(!spendFits('comfyui', { approvedCredits: 500 }))
  assert.ok(!spendFits('hf-key', null))
  assert.ok(!spendFits('comfyui', { approvedUsd: 0 }))
})

await ok('okFor gives each item exactly its own quoted price, in Create’s confirm shape', () => {
  assert.deepEqual(okFor({ paid: true, lane: 'hf-plan', price: { credits: 35 } }), { approvedCredits: 35, provider: 'higgsfield-plan' })
  assert.deepEqual(okFor({ paid: true, lane: 'comfyui', price: { max: 0.572 } }), { approvedUsd: 0.572 })
  assert.deepEqual(okFor({ paid: true, lane: 'comfyui', price: { max: 1.2, unknown: ['x'] } }, { unknownOk: true }), { approvedUsd: 1.2, unknownOk: true })
  assert.deepEqual(okFor({ paid: true, lane: 'hf-key', price: { max: 0.4 } }), { approvedUsd: 0.4, provider: 'higgsfield' })
  assert.equal(okFor({ paid: false, lane: 'comfyui', price: null }), null)
})

await ok('the combined confirm keeps Comfy dollars, key dollars and plan credits apart, never added together', () => {
  const t = confirmTotals([
    { paid: true, lane: 'comfyui', price: { max: 0.572 } },
    { paid: true, lane: 'comfyui', price: { max: 1.84 } },
    { paid: true, lane: 'hf-plan', price: { credits: 256 } },
    { paid: true, lane: 'hf-plan', price: { credits: 40 } },
    { paid: true, lane: 'hf-key', price: { max: 0.4 } },
    { paid: false, lane: 'comfyui' },
    { paid: false, lane: 'comfyui' }
  ])
  assert.equal(t.comfyUsd, 2.412)
  assert.equal(t.hfCredits, 296)
  assert.equal(t.hfKeyUsd, 0.4)
  assert.equal(t.free, 2)
  assert.equal(t.items, 7)
  assert.ok(!('total' in t), 'no grand total across currencies')
})

await ok('Higgsfield plan limits from its pricing page (Ultra 8 videos at once)', () => {
  assert.equal(planLimit('ultra'), 8)
  assert.equal(planLimit('Plus'), 6)
  assert.equal(planLimit('starter'), 2)
  assert.equal(planLimit(null), 1)
  assert.equal(DEFAULT_LIMITS.comfyui, 1)
})

// ---------- the queue with fake engines ----------
// start(input) records each call; jobs[id] says how each run stands; behave(input) can throw instead
const rig = ({ limits = {}, ready = () => null, behave = null, dir = freshDir(), keepOk = false } = {}) => {
  const r = { calls: [], jobs: {}, dir }
  r.q = new Queue({
    dir,
    limits: () => limits,
    ready,
    keepOk,
    start: async (input) => {
      r.calls.push(input)
      if (behave) await behave(input)
      const id = `job${r.calls.length}`
      r.jobs[id] = { id, status: 'queued', projectId: input.projectId || 'p1' }
      return r.jobs[id]
    },
    refresh: async (id) => {
      if (!r.jobs[id]) throw new Error('No such run.')
      return r.jobs[id]
    }
  })
  return r
}
const h3 = (prompt) => ({ engine: 'h3', prompt, previews: 3 })
const plan = (prompt, previews = 2) => ({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt, previews })
const planPrice = (credits) => ({ paid: true, credits, label: `${credits} credits` })

await ok('this PC runs one at a time; the rest wait in IV Studio, in order', async () => {
  const r = rig()
  const a = r.q.add(h3('one'))
  const b = r.q.add(h3('two'))
  r.q.add(h3('three'))
  assert.deepEqual(await r.q.tick(), [a.id])
  assert.deepEqual(await r.q.tick(), [], 'nothing more while one is in ComfyUI')
  r.jobs.job1.status = 'success'
  await r.q.refreshAll()
  assert.equal(r.q.get(a.id).status, 'done')
  assert.deepEqual(await r.q.tick(), [b.id])
  assert.deepEqual(r.calls.map((c) => c.prompt), ['one', 'two'])
  assert.ok(r.calls.every((c) => !('spend' in c)), 'a free run carries no OK')
})

await ok('Higgsfield plan takes run alongside ComfyUI, up to the plan’s takes at once', async () => {
  const r = rig({ limits: { 'hf-plan': 4 } })
  r.q.add(h3('local'))
  const p1 = r.q.add(plan('a'), { price: planPrice(70), spend: { approvedCredits: 70 } })
  const p2 = r.q.add(plan('b'), { price: planPrice(70), spend: { approvedCredits: 70 } })
  const p3 = r.q.add(plan('c'), { price: planPrice(70), spend: { approvedCredits: 70 } })
  const started = await r.q.tick()
  assert.equal(started.length, 3, 'the H3 run and two 2-take plan runs (4 takes)')
  assert.ok(started.includes(p1.id) && started.includes(p2.id))
  assert.equal(r.q.get(p3.id).status, 'waiting')
  assert.deepEqual(r.q.lanes()['hf-plan'], { inFlight: 4, limit: 4, waiting: 1, held: null })
  assert.deepEqual(r.calls.find((c) => c.prompt === 'a').spend, { approvedCredits: 70 }, 'each run goes with its own OK')
})

await ok('a run bigger than the lane still goes when the lane is empty', async () => {
  const r = rig({ limits: { 'hf-plan': 1 } })
  const p = r.q.add(plan('big', 3), { price: planPrice(105), spend: { approvedCredits: 105 } })
  assert.deepEqual(await r.q.tick(), [p.id])
})

await ok('a paid run without its own OK waits for one and is never sent; a wrong-money OK is refused', async () => {
  const r = rig()
  const p = r.q.add(plan('no ok yet'), { price: planPrice(70) })
  assert.equal(p.status, 'needs_ok')
  await r.q.tick()
  assert.equal(r.calls.length, 0)
  assert.throws(() => r.q.approve(p.id, { approvedUsd: 70 }), /credits/)
  assert.throws(() => r.q.add({ engine: MAGI, payer: 'comfy', prompt: 'x', previews: 1 }, { spend: { approvedCredits: 5 } }), /dollars/)
  r.q.approve(p.id, okFor(r.q.get(p.id)))
  assert.equal(r.q.get(p.id).status, 'waiting')
  await r.q.tick()
  assert.equal(r.calls.length, 1)
  assert.deepEqual(r.calls[0].spend, { approvedCredits: 70, provider: 'higgsfield-plan' })
  assert.throws(() => r.q.approve(p.id, { approvedCredits: 999 }), /already gone/, 'no OK can be changed once it has gone')
})

await ok('the queue never widens an OK: what goes out is exactly what was agreed', async () => {
  const r = rig()
  const spend = { approvedCredits: 35 }
  const p = r.q.add(plan('exact', 1), { price: planPrice(35), spend })
  spend.approvedCredits = 9999 // the caller's object changing later changes nothing
  await r.q.tick()
  assert.deepEqual(r.calls[0].spend, { approvedCredits: 35 })
  assert.deepEqual(r.q.get(p.id).spend, { approvedCredits: 35 })
})

await ok('a price that went up stops only that run (back to needs an OK); the others still start', async () => {
  const r = rig({
    limits: { 'hf-plan': 8 },
    behave: (input) => {
      if (input.prompt === 'dearer') throw Object.assign(new Error('Higgsfield now asks 40 credits for this, more than the 35 agreed. Nothing was started.'), { code: 'spend_not_approved' })
    }
  })
  const a = r.q.add(plan('dearer', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  const b = r.q.add(plan('fine', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  await r.q.tick()
  const ia = r.q.get(a.id)
  assert.equal(ia.status, 'needs_ok')
  assert.equal(ia.spend, null, 'the old OK is gone')
  assert.match(ia.error, /40 credits/)
  assert.equal(r.q.get(b.id).status, 'sent')
})

await ok('a send that may have started is "not sure", and is never sent again', async () => {
  const r = rig({ behave: () => Promise.reject(Object.assign(new Error('Higgsfield’s CLI didn’t answer in time.'), { code: 'offline', sendState: 'maybe' })) })
  const p = r.q.add(plan('timed out', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  await r.q.tick()
  await r.q.tick()
  await r.q.tick()
  assert.equal(r.calls.length, 1, 'one call, ever')
  const it = r.q.get(p.id)
  assert.equal(it.status, 'unsure')
  assert.match(it.error, /check your provider/)
  assert.throws(() => r.q.approve(p.id, { approvedCredits: 35 }), /already gone/, 'it can’t be OK’d back into the queue')
})

await ok('a plain failure is failed, not tried again', async () => {
  const r = rig({ behave: () => Promise.reject(new Error('This ComfyUI has no MAGI-2 nodes.')) })
  const p = r.q.add({ engine: MAGI, payer: 'comfy', prompt: 'x', previews: 1 }, { price: { paid: true, max: 0.57 }, spend: { approvedUsd: 0.58 } })
  await r.q.tick()
  await r.q.tick()
  assert.equal(r.calls.length, 1)
  assert.equal(r.q.get(p.id).status, 'failed')
})

await ok('a provider that isn’t set up holds only its lane; nothing was sent, so it goes once resumed', async () => {
  let signedIn = false
  const r = rig({
    behave: (input) => {
      if (input.payer === 'plan' && !signedIn) throw Object.assign(new Error('Sign in to Higgsfield again.'), { code: 'signed_out' })
    }
  })
  const p = r.q.add(plan('later', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  const l = r.q.add(h3('meanwhile'))
  await r.q.tick()
  assert.equal(r.q.get(p.id).status, 'waiting')
  assert.equal(r.q.get(l.id).status, 'sent', 'ComfyUI carried on')
  assert.match(r.q.lanes()['hf-plan'].held, /Sign in/)
  await r.q.tick()
  assert.equal(r.calls.filter((c) => c.payer === 'plan').length, 1, 'a held lane isn’t asked again')
  signedIn = true
  r.q.resume('hf-plan')
  await r.q.tick()
  assert.equal(r.q.get(p.id).status, 'sent')
})

await ok('IV Cloud out of credits mid-batch stops the batch with its sentence; the rest stay queued (IV Cloud S5)', async () => {
  let credits = 1
  const r = rig({
    behave: () => {
      if (credits-- <= 0) throw Object.assign(new Error("You're out of IV Cloud credits. Add credits on the Cloud page."), { code: 'insufficient_credits', status: 402 })
    },
    limits: { comfyui: 1 }
  })
  const a = r.q.add(h3('first'))
  const b = r.q.add(h3('second'))
  const c = r.q.add(h3('third'))
  await r.q.tick()
  assert.equal(r.q.get(a.id).status, 'sent')
  // the first one ends, the second finds no credits
  r.jobs.job1.status = 'success'
  await r.q.refreshAll()
  for (let i = 0; i < 3; i++) await r.q.tick()
  const sb = r.q.get(b.id)
  assert.equal(sb.status, 'waiting', 'nothing was started, so it waits')
  assert.match(sb.error || '', /out of IV Cloud credits/)
  assert.equal(r.q.get(c.id).status, 'waiting', 'everything behind it stays queued')
  assert.match(r.q.lanes().comfyui.held || '', /out of IV Cloud credits/)
  const asked = r.calls.length
  await r.q.tick()
  assert.equal(r.calls.length, asked, 'a held lane isn’t asked again')
  credits = 5
  r.q.resume('comfyui')
  await r.q.tick()
  assert.equal(r.q.get(b.id).status, 'sent', 'resumed, it goes')
})

await ok('a lane the app says isn’t ready (ComfyUI not running) starts nothing', async () => {
  const r = rig({ ready: (lane) => (lane === 'comfyui' ? 'ComfyUI isn’t running.' : null) })
  r.q.add(h3('x'))
  assert.deepEqual(await r.q.tick(), [])
  assert.equal(r.calls.length, 0)
})

await ok('after a restart: a run caught mid-send is "not sure"; paid runs ask for their OK again; sent runs are followed, not re-sent', async () => {
  const dir = freshDir()
  const r = rig({ dir, limits: { 'hf-plan': 8 } })
  const sent = r.q.add(plan('sent', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  await r.q.tick()
  const waitingPaid = r.q.add(plan('waiting paid', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  const waitingFree = r.q.add(h3('waiting free'))
  const caught = r.q.add(plan('caught', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  // the app stopped while this one was going out
  fs.writeFileSync(path.join(dir, `${caught.id}.json`), JSON.stringify({ ...r.q.get(caught.id), status: 'sending' }))
  const before = r.calls.length
  const again = rig({ dir, limits: { 'hf-plan': 8 } })
  again.jobs.job1 = { id: 'job1', status: 'success', plan: { cost: { credits: 35, provider: 'higgsfield-plan' } } }
  assert.equal(again.q.get(caught.id).status, 'unsure')
  assert.equal(again.q.get(waitingPaid.id).status, 'needs_ok')
  assert.equal(again.q.get(waitingPaid.id).spend, null)
  assert.equal(again.q.get(waitingFree.id).status, 'waiting')
  await again.q.refreshAll()
  assert.equal(again.q.get(sent.id).status, 'done')
  assert.deepEqual(again.q.get(sent.id).charged, { credits: 35, provider: 'higgsfield-plan' })
  await again.q.tick()
  assert.deepEqual(again.calls.map((c) => c.prompt), ['waiting free'], 'only the free one started; nothing re-sent')
  assert.equal(before, 1)
})

await ok('keepOk: a paid run keeps its OK across a restart when the app says so', () => {
  const dir = freshDir()
  const r = rig({ dir })
  const p = r.q.add(plan('kept', 1), { price: planPrice(35), spend: { approvedCredits: 35 } })
  const again = rig({ dir, keepOk: true })
  assert.equal(again.q.get(p.id).status, 'waiting')
})

await ok('a Comfy-credit run with more takes than the account runs at once is refused when added', () => {
  const r = rig({ limits: { comfyTakes: 2 } })
  assert.throws(() => r.q.add({ engine: SEEDANCE, prompt: 'x', previews: 3 }, { price: { paid: true, max: 2 } }), /3 takes, more than your Comfy account runs at once \(2\)/)
  assert.doesNotThrow(() => r.q.add({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'x', previews: 3 }, { price: planPrice(105) }), 'the Higgsfield plan has its own limit')
})

await ok('at most 30 open runs; finished ones don’t count', async () => {
  const r = rig()
  for (let i = 0; i < MAX_OPEN; i++) r.q.add(h3(`n${i}`))
  assert.throws(() => r.q.add(h3('one too many')), /30 runs at most/)
  await r.q.tick()
  r.jobs.job1.status = 'success'
  await r.q.refreshAll()
  assert.doesNotThrow(() => r.q.add(h3('room again')))
})

await ok('order: move up and down among waiting runs; a sent run can’t be removed from here', async () => {
  const r = rig()
  const a = r.q.add(h3('a'))
  const b = r.q.add(h3('b'))
  const c = r.q.add(h3('c'))
  r.q.move(c.id, -1)
  assert.deepEqual(r.q.list().map((i) => i.label), ['a', 'c', 'b'])
  await r.q.tick()
  assert.throws(() => r.q.remove(a.id), /stop it from the render tray/)
  r.q.remove(b.id)
  assert.deepEqual(r.q.list().map((i) => i.label), ['a', 'c'])
})

await ok('a run whose job was deleted is failed, not re-sent', async () => {
  const r = rig()
  const a = r.q.add(h3('gone'))
  await r.q.tick()
  delete r.jobs.job1
  await r.q.refreshAll()
  assert.equal(r.q.get(a.id).status, 'failed')
  await r.q.tick()
  assert.equal(r.calls.length, 1)
})

await ok('a run whose price shows nothing can’t wait in the queue (Make asks about that first)', () => {
  const r = rig()
  assert.throws(() => r.q.add({ engine: SEEDANCE, prompt: 'x', previews: 1 }, { price: { paid: true, max: 1, unknown: ['Some node'] } }), /shows no price/)
})

// ---------- the window's words and the combined confirm (queuemath.js, RenderHub.jsx) ----------
const item = (over) => ({ id: 'q1', label: 'A run', status: 'needs_ok', paid: true, takes: 1, input: { engine: SEEDANCE, payer: 'plan' }, lane: 'hf-plan', price: { credits: 35 }, ...over })

await ok('each run says where it runs and what it costs in its own money', () => {
  assert.equal(whereWords(item()), 'Higgsfield plan')
  assert.equal(whereWords(item({ lane: 'comfyui', input: { engine: MAGI, payer: 'comfy' } })), 'Comfy credits')
  assert.equal(whereWords(item({ lane: 'comfyui', paid: false, input: { engine: 'h3' } })), 'This PC')
  assert.equal(priceWords(item()), '35 credits')
  assert.equal(priceWords(item({ lane: 'comfyui', price: { max: 0.572 } })), 'up to $0.57')
  assert.equal(priceWords(item({ paid: false })), 'Free')
  assert.match(statusWords(item({ status: 'unsure' })), /check your account/)
  assert.match(statusWords(item({ error: 'Higgsfield now asks 40 credits' })), /again: Higgsfield now asks 40/)
})

await ok('the tray colours each state: finished is green, never red; red only when something went wrong', () => {
  assert.equal(statusTone(item({ status: 'done' })), 'ok')
  assert.equal(stageTone('done'), 'ok')
  assert.equal(statusTone(item({ status: 'sent' })), 'busy')
  assert.equal(statusTone(item({ status: 'needs_ok' })), 'ask')
  assert.equal(statusTone(item({ status: 'waiting' })), 'idle')
  for (const status of ['failed', 'unsure']) assert.equal(statusTone(item({ status })), 'bad')
  assert.equal(stageTone('failed'), 'bad')
  const css = fs.readFileSync(new URL('../src/renderer/src/studio.css', import.meta.url), 'utf8')
  assert.doesNotMatch(css, /done \.render-tray-name \{\s*color: var\(--red\)/)
  assert.match(css, /\.tray-tag\.ok \{\s*--t: #6ee7a8/)
})

await ok('an H3 run held by the one-time MiniMax H3 terms box says so in the tray (real run 2026-11-30)', () => {
  const h3 = item({ status: 'sending', lane: 'comfyui', paid: false, input: { engine: 'h3' } })
  assert.equal(statusWords(h3), 'Starting…')
  assert.equal(statusWords(h3, { termsAsking: true }), TERMS_WAIT)
  assert.equal(statusTone(h3, { termsAsking: true }), 'ask')
  // only H3 on this PC waits on them: not LTX, not a paid run, not one already started
  assert.equal(statusWords({ ...h3, input: { engine: 'ltx' } }, { termsAsking: true }), 'Starting…')
  assert.equal(statusWords(item({ status: 'sending', lane: 'comfyui', input: { engine: MAGI, payer: 'comfy' } }), { termsAsking: true }), 'Starting…')
  assert.equal(statusWords({ ...h3, status: 'sent' }, { termsAsking: true }), 'Started')
  const hub = fs.readFileSync(new URL('../src/renderer/src/components/RenderHub.jsx', import.meta.url), 'utf8')
  assert.match(hub, /t\.onAsk\?\.\(\(\) => setTermsAsking\(true\)\)/)
  assert.match(hub, /statusWords\(it, ctx\)/)
})

await ok('Create never shows the last provider’s price after Pays with changes (real run 2026-11-30)', () => {
  const create = fs.readFileSync(new URL('../src/renderer/src/components/Create.jsx', import.meta.url), 'utf8')
  assert.match(create, /const priceFor = `\$\{form\.engine\}\|\$\{route\?\.provider \|\| ''\}\|\$\{route\?\.payer \|\| ''\}`/)
  assert.match(create, /const price = quoted\?\.for === priceFor \? quoted\.price : null/)
  assert.match(create, /setPrice\(p \? \{ for: priceFor, price: p \} : null\)/)
})

await ok('an unnamed run is called by its prompt as a person reads it, not H3’s section names', () => {
  const h3 = 'integrated_multimodal_description: [Shot 1] A white stone lighthouse on a rocky headland at dusk. {char} (S1) says: <d>Look.</d>\noverall_soundscape: Wind.\nnon_diegetic_music: N/A'
  assert.equal(runLabel(h3, { character: 'Tess' }), 'A white stone lighthouse on a rocky headland at dusk. Tess says: "Look."')
  assert.equal(runLabel('@image1 defines Tess’s face, hair and build. Do not use the image background.\n\nTess runs through rain.'), 'Tess runs through rain.')
  assert.equal(runLabel(h3, { name: '  The wheel ' }), 'The wheel')
  assert.equal(runLabel(''), 'A run')
  assert.ok(runLabel('word '.repeat(40)).length <= 81)
  assert.match(fs.readFileSync(new URL('../src/renderer/src/components/Create.jsx', import.meta.url), 'utf8'), /const label = runLabel\(form\.prompt, \{ name: form\.projectName/)
})

await ok('Start all: one row per run with its own price, a total per money, and each run’s own OK', () => {
  const items = [
    item({ id: 'a', label: 'The kiln', takes: 2, price: { credits: 256 } }),
    item({ id: 'b', label: 'The wheel', input: { engine: MAGI, payer: 'plan' }, takes: 2, price: { credits: 40 } }),
    item({ id: 'c', label: 'Rain run', lane: 'comfyui', input: { engine: MAGI, payer: 'comfy' }, price: { max: 0.572 } }),
    item({ id: 'd', label: 'Not this one', status: 'waiting', price: { credits: 35 } }),
    item({ id: 'e', label: 'Free', paid: false, lane: 'comfyui', input: { engine: 'h3' }, status: 'waiting', price: null })
  ]
  const p = confirmPlan(items, { comfyUsd: 8.69, hfCredits: 8373 })
  assert.equal(p.title, 'Start 3 paid runs?')
  assert.equal(p.confirm, 'Start all · up to $0.57 + 296 credits', 'two totals, never added together')
  assert.deepEqual(p.approve, [
    { id: 'c', spend: { approvedUsd: 0.572 } },
    { id: 'a', spend: { approvedCredits: 256, provider: 'higgsfield-plan' } },
    { id: 'b', spend: { approvedCredits: 40, provider: 'higgsfield-plan' } }
  ])
  const rows = Object.fromEntries(p.details)
  assert.equal(rows['Comfy credits'], 'up to $0.57 in all ($8.69 left)')
  assert.equal(rows['Higgsfield plan'], '296 credits in all (8,373 credits left)')
  assert.equal(rows['2 · Seedance 2.5'], 'The kiln · 2 takes · 256 credits')
  assert.equal(shortLabel('A potter lifts a glowing blue bowl out of the kiln and laughs, then turns to the window.'), 'A potter lifts a glowing blue bowl out of the kiln and…')
  assert.equal(new Set(p.details.map(([k]) => k)).size, p.details.length, 'every row its own label')
})

await ok('Start all: a money without enough left keeps its runs waiting and says so; the others still start', () => {
  const items = [item({ id: 'a', price: { credits: 300 } }), item({ id: 'c', lane: 'comfyui', input: { engine: MAGI, payer: 'comfy' }, price: { max: 0.572 } })]
  const p = confirmPlan(items, { comfyUsd: 8.69, hfCredits: 120 })
  assert.deepEqual(p.held, ['a'])
  assert.deepEqual(p.approve.map((x) => x.id), ['c'])
  assert.match(Object.fromEntries(p.details)['Higgsfield plan'], /not enough, these stay waiting/)
  const none = confirmPlan([items[0]], { hfCredits: 120 })
  assert.equal(none.approve.length, 0)
  assert.equal(none.title, 'Not enough left to start these')
})

await ok('the window: Add to queue sends no OK; Start all OKs only after its confirm, with each run’s own', () => {
  const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
  const create = src('../src/renderer/src/components/Create.jsx')
  const add = create.slice(create.indexOf('async function addToQueue'), create.indexOf('async function hunt'))
  assert.match(add, /runQueue\.add\(/)
  assert.doesNotMatch(add, /spend|approve/, 'adding never agrees to a price')
  const hub = src('../src/renderer/src/components/RenderHub.jsx')
  const start = hub.slice(hub.indexOf('async function startAll'), hub.indexOf('return (', hub.indexOf('async function startAll')))
  assert.ok(start.indexOf('await ask(') > 0 && start.indexOf('q.approve(') > start.indexOf('await ask('), 'the OK goes only after the confirm')
  assert.match(start, /if \(yes && plan\.approve\.length\)/)
  const main = src('../src/main/index.js')
  assert.match(main, /handle\('runqueue:add', \(input, opts = \{\}\) => \{\s*const item = runQueue\.add\(input, \{ price: opts\.price \|\| null, label: opts\.label \|\| null \}\)/, 'the main process takes no OK when adding')
  const mcp = src('../src/mcp/server.js')
  assert.doesNotMatch(mcp, /runqueue|runQueue|queue\.approve/, 'a chat has no way to OK a queued run')
})

// ---------- with the real engines: a stand-in ComfyUI and the stand-in Higgsfield CLI ----------
const info = { ...JSON.parse(fs.readFileSync(new URL('./fixtures/partner-info.json', import.meta.url))), ...JSON.parse(fs.readFileSync(new URL('./fixtures/magi-info.json', import.meta.url))) }
const posted = []
const pending = []
const history = {}
const volume = {} // "subfolder/filename" -> Last-Modified date, the files a cloud ComfyUI has on its volume
let views = 0
const server = http.createServer((req, res) => {
  const send = (code, b) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(b)))
  const m = req.url.match(/^\/object_info\/(.+)$/)
  if (m) {
    const cls = decodeURIComponent(m[1])
    return info[cls] ? send(200, { [cls]: info[cls] }) : send(404, {})
  }
  if (req.url === '/prompt' && req.method === 'POST') {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      posted.push(JSON.parse(b))
      const id = `p${posted.length}`
      pending.push(id)
      send(200, { prompt_id: id })
    })
    return
  }
  const h = req.url.match(/^\/history\/(.+)$/)
  if (h) return send(200, history[h[1]] ? { [h[1]]: history[h[1]] } : {})
  if (req.url === '/queue') return send(200, { queue_running: [], queue_pending: pending.map((id, i) => [i, id]) })
  if (req.url.startsWith('/view')) {
    views++
    const u = new URL(req.url, 'http://x')
    const key = `${u.searchParams.get('subfolder')}/${u.searchParams.get('filename')}`
    if (Object.keys(volume).length && !(key in volume)) return send(404, {})
    const when = volume[key]
    res.writeHead(req.headers.range ? 206 : 200, { 'Content-Type': 'video/mp4', ...(when ? { 'Last-Modified': when.toUTCString() } : {}) })
    return res.end('comfy mp4 bytes')
  }
  if (req.url.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('higgsfield mp4 bytes')
  send(404, {})
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const finish = (promptId, outputs) => {
  pending.splice(pending.indexOf(promptId), 1)
  history[promptId] = { status: { status_str: 'success', messages: [] }, outputs }
}

const stateFile = path.join(tmp, 'hf-state.json')
const resetCli = (extra = {}) => fs.writeFileSync(stateFile, JSON.stringify({ calls: [], jobs: {}, next: 1, credits: 2213, base, workspace: 'ws-1111-2222', ...extra }))
const cli = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))
const patchCli = (p) => fs.writeFileSync(stateFile, JSON.stringify({ ...cli(), ...p }))
process.env.HF_STANDIN_STATE = stateFile
const STANDIN = path.resolve('test/fixtures/hf-standin.mjs')

const studioAt = (dataDir, opts = {}) => {
  fs.mkdirSync(dataDir, { recursive: true })
  const s = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: base, ...opts })
  s.comfy.filesFor = async () => ({})
  s.comfy.posix = async () => false
  s.partnerKey = () => 'comfy-test-key'
  s.higgsfieldCli = () => new HiggsfieldPlan(STANDIN)
  return s
}

{
  resetCli()
  const studio = studioAt(path.join(tmp, 'data'))
  const local = {} // the H3 runs, kept apart: H3 itself is unchanged and has its own tests
  const q = new Queue({
    dir: path.join(tmp, 'data', 'queue'),
    limits: () => ({ 'hf-plan': planLimit('ultra') }),
    start: (input) => (input.engine === 'h3' ? Promise.resolve((local[`h3-${Object.keys(local).length + 1}`] = { id: `h3-${Object.keys(local).length + 1}`, status: 'queued', projectId: 'p-h3' })) : studio.generatePreviews(input)),
    refresh: (id) => (local[id] ? Promise.resolve(local[id]) : studio.refreshJob(id))
  })

  let magi, seed, dear, h3item
  await ok('three providers at once: H3 here first, a Comfy-credit MAGI-2 waits behind it, Seedance on the plan starts now', async () => {
    h3item = q.add(h3('A storm over the harbour.'))
    magi = q.add({ engine: MAGI, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 1 }, { price: { paid: true, max: 0.572 } })
    q.approve(magi.id, okFor(q.get(magi.id)))
    const quote = await studio.priceRender({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'A storm rolls in.', seconds: 5, previews: 1 })
    seed = q.add({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'A storm rolls in.', seconds: 5, previews: 1 }, { price: quote })
    q.approve(seed.id, okFor(q.get(seed.id)))
    // agreed at 35, but two takes cost 70: refused before anything is made
    dear = q.add({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'Two takes.', seconds: 5, previews: 2 }, { price: planPrice(35), spend: { approvedCredits: 35 } })
    await q.tick()
    assert.equal(q.get(h3item.id).status, 'sent')
    assert.equal(q.get(magi.id).status, 'waiting', 'Comfy credits wait behind H3: one ComfyUI queue')
    assert.equal(q.get(seed.id).status, 'sent')
    assert.equal(q.get(dear.id).status, 'needs_ok')
    assert.match(q.get(dear.id).error, /70 credits/)
    assert.equal(cli().created.length, 1, 'one Higgsfield job, for the agreed run only')
    assert.equal(posted.length, 0, 'nothing in ComfyUI yet')
  })

  await ok('when H3 is done, the MAGI-2 run goes to ComfyUI once, with its own OK and the Comfy key', async () => {
    local['h3-1'].status = 'success'
    await q.refreshAll()
    await q.tick()
    await q.tick()
    assert.equal(posted.length, 1)
    assert.equal(posted[0].extra_data.api_key_comfy_org, 'comfy-test-key')
    assert.equal(posted[0].prompt.take1.class_type, 'Magi2TextToVideoApi')
    assert.equal(q.get(magi.id).status, 'sent')
  })

  await ok('everything lands: the Seedance take downloaded, the MAGI-2 take kept, each charged exactly what was agreed', async () => {
    const m = q.get(magi.id)
    finish(studio.getJob(m.jobId).promptId, { save1: { images: [{ filename: 'shot_take1_00001_.mp4', subfolder: 'IV Studio/magi2', type: 'output' }] } })
    for (let i = 0; i < 4; i++) await q.refreshAll()
    assert.equal(q.get(magi.id).status, 'done')
    assert.equal(q.get(seed.id).status, 'done')
    assert.ok(Math.abs(q.get(magi.id).charged.usd - 0.572) < 0.001)
    assert.equal(q.get(seed.id).charged.credits, 35)
    assert.equal(cli().credits, 2213 - 35, 'the plan paid 35 credits, once')
    const take = (id) => studio.getJob(q.get(id).jobId).outputs.find((o) => o.kind === 'preview')
    assert.ok(fs.existsSync(take(magi.id).path) && fs.existsSync(take(seed.id).path))
  })

  await ok('the CLI starts a take but dies before saying so: "not sure", one job made, never sent again', async () => {
    patchCli({ createThenFail: 'connection reset' })
    const before = cli().created.length
    const p = q.add({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'Rain on the window.', seconds: 5, previews: 1 }, { price: planPrice(35), spend: { approvedCredits: 35 } })
    await q.tick()
    await q.tick()
    assert.equal(q.get(p.id).status, 'unsure')
    assert.equal(cli().created.length, before + 1, 'Higgsfield made it once')
    patchCli({ createThenFail: null })
    await q.tick()
    assert.equal(cli().created.length, before + 1, 'and nobody sent it again')
  })

  await ok('signed out of Higgsfield: its lane holds, nothing is made, ComfyUI carries on', async () => {
    patchCli({ signedOut: true })
    const before = cli().created.length
    const p = q.add({ engine: SEEDANCE, payer: 'plan', tier: '720p', prompt: 'Snow.', seconds: 5, previews: 1 }, { price: planPrice(35), spend: { approvedCredits: 35 } })
    const l = q.add(h3('Meanwhile, here.'))
    await q.tick()
    assert.equal(q.get(p.id).status, 'waiting')
    assert.equal(q.get(l.id).status, 'sent')
    assert.equal(cli().created.length, before)
    patchCli({ signedOut: false })
    q.resume('hf-plan')
    await q.tick()
    assert.equal(q.get(p.id).status, 'sent')
    assert.equal(cli().created.length, before + 1)
  })

  await ok('MAGI-2 one at a time per account: the queue still reports every take as it finishes', async () => {
    patchCli({ oneAtATime: true })
    const a = q.add({ engine: MAGI, payer: 'plan', prompt: 'The wheel.', seconds: 5, previews: 1 }, { price: planPrice(12.5), spend: { approvedCredits: 12.5 } })
    const b = q.add({ engine: MAGI, payer: 'plan', prompt: 'The harbour.', seconds: 5, previews: 1 }, { price: planPrice(12.5), spend: { approvedCredits: 12.5 } })
    await q.tick()
    assert.equal(q.get(a.id).status, 'sent')
    assert.equal(q.get(b.id).status, 'sent')
    for (let i = 0; i < 10; i++) await q.refreshAll()
    assert.equal(q.get(a.id).status, 'done')
    assert.equal(q.get(b.id).status, 'done')
    patchCli({ oneAtATime: false })
  })
}

// ---------- a cloud render ComfyUI forgot, found on the volume ----------
await ok('savesOf reads the names a graph will save: literal prefixes and H3’s joined ones', () => {
  const g = {
    save1: { class_type: 'SaveVideo', inputs: { filename_prefix: 'IV Studio/magi2/shot_r1_take1' } },
    name: { class_type: 'StringConcatenate', inputs: { string_a: 'H3/hunt/', string_b: 'shot_r2_c1', delimiter: '' } },
    vhs: { class_type: 'VHS_VideoCombine', inputs: { filename_prefix: ['name', 0], save_output: true } },
    temp: { class_type: 'VHS_VideoCombine', inputs: { filename_prefix: 'x', save_output: false } },
    other: { class_type: 'KSampler', inputs: {} }
  }
  assert.deepEqual(savesOf(g), [
    { node: 'save1', saver: 'SaveVideo', subfolder: 'IV Studio/magi2', base: 'shot_r1_take1' },
    { node: 'vhs', saver: 'VHS_VideoCombine', subfolder: 'H3/hunt', base: 'shot_r2_c1' }
  ])
})

await ok('fromVolume: the newest use of a name, its sound copy too, and only if it was written after the job began', async () => {
  const since = '2026-11-29T10:00:00Z'
  const files = { 'H3/hunt/s_c1_00001.mp4': '2026-11-28T09:00:00Z', 'H3/hunt/s_c1_00002.mp4': '2026-11-29T10:30:00Z', 'H3/hunt/s_c1_00002-audio.mp4': '2026-11-29T10:30:00Z' }
  const look = async (f) => (files[`${f.subfolder}/${f.filename}`] ? { mtime: new Date(files[`${f.subfolder}/${f.filename}`]) } : null)
  const saves = [{ node: 'vhs', saver: 'VHS_VideoCombine', subfolder: 'H3/hunt', base: 's_c1' }]
  const out = await fromVolume(saves, look, { since })
  assert.deepEqual(out.vhs.gifs.map((f) => f.filename), ['s_c1_00002.mp4', 's_c1_00002-audio.mp4'])
  assert.equal(await fromVolume(saves, look, { since: '2026-11-30T10:00:00Z' }), null, 'an older run’s file isn’t this job’s')
  assert.equal(await fromVolume([...saves, { node: 'save2', saver: 'SaveVideo', subfolder: 'x', base: 'missing' }], look, { since }), null, 'all or nothing')
})

{
  const cloud = studioAt(path.join(tmp, 'cloud-data'), { comfyToken: 'tok' })
  let woke = 0
  cloud.comfy.waker = async () => (woke++, null)
  let job
  await ok('a render sent to the person’s cloud records the files its graph will save', async () => {
    job = await cloud.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'A lighthouse at dusk.', seconds: 5, previews: 2, spend: { approvedUsd: 1.15 } })
    const saved = cloud.getJob(job.id)
    assert.equal(saved.where, 'cloud')
    assert.deepEqual(saved.saves.map((s) => [s.node, s.subfolder, s.base]), [['save1', 'IV Studio/magi2', `${job.name}_take1`], ['save2', 'IV Studio/magi2', `${job.name}_take2`]])
  })

  await ok('its pod went away with the history; the takes on the volume come back as a finished render', async () => {
    pending.splice(0) // a new pod: empty queue, empty history
    const now = new Date(Date.now() + 1000)
    volume[`IV Studio/magi2/${job.name}_take1_00001_.mp4`] = now
    volume[`IV Studio/magi2/${job.name}_take2_00001_.mp4`] = now
    const done = await cloud.refreshJob(job.id)
    assert.equal(done.status, 'success')
    assert.deepEqual(done.outputs.filter((o) => o.kind === 'preview').map((o) => o.candidate), [1, 2])
    assert.ok(done.outputs.every((o) => o.path && fs.existsSync(o.path)), 'kept on this PC like any MAGI-2 take')
    assert.match(cloud.getJob(job.id).note, /Found on your cloud storage/)
    assert.equal(woke, 0, 'looking never woke a GPU')
  })

  await ok('files older than the render belong to an earlier one: not taken, and the render is marked lost as before', async () => {
    const j = await cloud.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'Again.', seconds: 5, previews: 1, spend: { approvedUsd: 0.58 } })
    pending.splice(0)
    volume[`IV Studio/magi2/${j.name}_take1_00001_.mp4`] = new Date('2026-01-01T00:00:00Z')
    const after = await cloud.refreshJob(j.id)
    assert.equal(after.status, 'error')
    assert.ok(cloud.getJob(j.id).lost)
  })

  await ok('this PC’s ComfyUI isn’t searched (its files stay where they are); Comfy.lookFile doesn’t wake anything', async () => {
    const here = studioAt(path.join(tmp, 'local-data'))
    const v = views
    const j = await here.generatePreviews({ engine: MAGI, payer: 'comfy', prompt: 'Here.', seconds: 5, previews: 1, spend: { approvedUsd: 0.58 } })
    pending.splice(0)
    assert.equal(await here.fromVolumeFor(here.getJob(j.id)), null)
    assert.equal(views, v)
    const asleep = studioAt(path.join(tmp, 'asleep-data'), { comfyToken: 'tok' })
    asleep.comfy.url = 'http://127.0.0.1:9'
    asleep.comfy.waker = async () => (woke++, null)
    assert.equal(await asleep.comfy.lookFile({ filename: 'x.mp4', subfolder: '' }), null)
    assert.equal(woke, 0)
  })
}

await ok('a ComfyUI that refuses a graph (4xx) started nothing; no answer may have queued it', async () => {
  const c = studioAt(path.join(tmp, 'refuse-data')).comfy
  c.once = async () => {
    throw Object.assign(new Error('ComfyUI /prompt 400: invalid'), { status: 400 })
  }
  await assert.rejects(c.submit({ a: { class_type: 'KSampler', inputs: {} } }), (e) => e.sendState === undefined)
  c.once = async () => {
    throw Object.assign(new Error('ComfyUI did not answer /prompt within 15 s'), { busy: true })
  }
  await assert.rejects(c.submit({ a: { class_type: 'KSampler', inputs: {} } }), (e) => e.sendState === 'maybe')
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
