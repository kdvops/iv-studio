// IV Cloud (src/service/ivcloud.js) against a stand-in for the IV Cloud API and its signed Storage links on
// 127.0.0.1: uploads and the one job they go with, the idempotency key kept for a retry after a send that may have
// arrived, queue and history in ComfyUI's shapes, errors in words, signed links without the token. No network.
//   node test/ivcloud.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Comfy } from '../src/service/comfy.js'
import { IVCLOUD_API, IvCloudApi, IvCloudComfy, IvCloudError, URL_REFRESH_MS, uploadKind } from '../src/service/ivcloud.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

const TOKEN = 'ivcd_test-token'
const API = '/functions/v1/iv-cloud-api/v1'
const seen = []
const uploads = new Map() // id -> { kind, name, bytes, sha256, put: Buffer|null, complete }
const jobs = new Map() // id -> job json
const byKey = new Map() // idempotency key -> job id
let created = 0
let dropNextJob = false // the next POST /jobs makes the job, then the connection drops before the answer
let broke = false // POST /jobs answers 402
let signVersion = 0
let id = 0
const uuid = () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`
const etag = '"abc123"'
const objectInfo = { LoadImage: { input: { required: { image: [['x.png'], { image_upload: true }] } } }, SaveImage: { input: { required: {} } } }

const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  const u = new URL(req.url, 'http://x')
  seen.push({ method: req.method, path: u.pathname, url: req.url, auth: req.headers.authorization, range: req.headers.range, inm: req.headers['if-none-match'] })
  const send = (code, obj, headers = {}) => (res.writeHead(code, { 'Content-Type': 'application/json', ...headers }), res.end(obj === undefined ? '' : JSON.stringify(obj)))
  const origin = `http://127.0.0.1:${server.address().port}`

  // signed Storage links: their own permission (the token in the query), never a Bearer header
  if (u.pathname.startsWith('/storage/v1/object/upload/sign/')) {
    const up = [...uploads.values()].find((x) => u.pathname.endsWith(`/${x.id}/${x.name}`))
    if (!up || u.searchParams.get('token') !== 'up-ok' || req.method !== 'PUT') return send(403, { error: 'bad link' })
    up.put = body
    return send(200, { Key: u.pathname })
  }
  if (u.pathname.startsWith('/storage/v1/object/sign/')) {
    res.writeHead(206, { 'Content-Type': 'video/mp4', 'Last-Modified': 'Mon, 21 Dec 2026 10:00:00 GMT' })
    return res.end('x')
  }

  if (!u.pathname.startsWith(API)) return send(404, { error: 'not_found' })
  const route = u.pathname.slice(API.length)
  const json = body.length ? JSON.parse(body.toString()) : {}
  if (route === '/plans') return send(200, { plans: [{ id: 'starter', credits: 1500 }] })
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'sign_in_required' })
  if (route === '/me') return send(200, { email: 'test@example.com', balance: { available: 900, held: 100 } })
  if (route === '/system_stats') return send(200, { system: { os: 'posix', comfyui_version: null, cloud: 'iv-cloud', worker_image: '1f5a3123a' }, devices: [{ name: 'IV Cloud GPU', type: 'cuda' }] })
  if (route === '/object_info') {
    if (req.headers['if-none-match'] === etag) return send(304, undefined, { ETag: etag })
    return send(200, objectInfo, { ETag: etag, 'Cache-Control': 'private, max-age=600' })
  }
  if (route.startsWith('/object_info/')) {
    const cls = decodeURIComponent(route.slice('/object_info/'.length))
    return send(200, objectInfo[cls] ? { [cls]: objectInfo[cls] } : {})
  }
  if (route === '/price') return send(200, { estimate_seconds: json.estimate_seconds, hold_credits: Math.ceil((json.estimate_seconds * 1.5 + 120) * 0.09), by_gpu: [] })
  if (route === '/uploads' && req.method === 'POST') {
    const up = { id: uuid(), kind: json.kind, name: json.name, bytes: json.bytes, sha256: json.sha256, put: null, complete: false }
    uploads.set(up.id, up)
    return send(201, { upload_id: up.id, path: `inputs/u1/${up.id}/${up.name}`, bytes: up.bytes, status: 'pending', upload_url: `${origin}/storage/v1/object/upload/sign/ivc/inputs/u1/${up.id}/${up.name}?token=up-ok`, upload_token: 'up-ok' })
  }
  const done = /^\/uploads\/([^/]+)\/complete$/.exec(route)
  if (done && req.method === 'POST') {
    const up = uploads.get(done[1])
    if (!up?.put) return send(409, { error: 'not_uploaded_yet' })
    up.complete = true
    return send(200, { upload_id: up.id, status: 'ready' })
  }
  if (route === '/jobs' && req.method === 'POST') {
    if (broke) return send(402, { error: 'insufficient_credits' })
    if (json.graph?.bad) return send(422, { error: 'graph_rejected', problems: ['node 1: Evil is not allowed on IV Cloud'] })
    if (byKey.has(json.idempotency_key)) return send(200, { ...jobs.get(byKey.get(json.idempotency_key)), existing: true })
    const job = { id: uuid(), status: 'queued', label: json.label, idempotency_key: json.idempotency_key, hold_credits: 99, estimate_seconds: json.estimate_seconds, inputs: json.inputs, graph: json.graph, created_at: new Date(Date.now() + created * 1000).toISOString(), outputs: [] }
    created++
    jobs.set(job.id, job)
    byKey.set(json.idempotency_key, job.id)
    if (dropNextJob) {
      dropNextJob = false
      return req.socket.destroy()
    }
    return send(201, { ...job, existing: false })
  }
  if (route === '/jobs' && req.method === 'GET') return send(200, [...jobs.values()].reverse())
  const one = /^\/jobs\/([^/]+)(\/cancel|\/report)?$/.exec(route)
  if (one) {
    const job = jobs.get(one[1])
    if (!job) return send(404, { error: 'not_found' })
    if (one[2] === '/cancel') {
      if (job.status === 'queued') job.status = 'cancelled'
      else if (['dispatching', 'running'].includes(job.status)) job.cancel_requested = true
      return send(200, job)
    }
    if (one[2] === '/report') return send(201, { ok: true })
    signVersion++
    return send(200, { ...job, outputs: job.outputs.map((o) => ({ ...o, url: `${origin}/storage/v1/object/sign/ivc/outputs/${job.id}/${o.filename}?token=v${signVersion}` })) })
  }
  if (route === '/checkout') return send(200, { url: 'https://checkout.stripe.test/c1' })
  if (route === '/devices/current' && req.method === 'DELETE') return send(200, { ok: true })
  send(404, { error: 'not_found' })
})
// stand-in for the device routes before sign-in (no token needed)
const deviceServer = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const json = JSON.parse(Buffer.concat(chunks).toString() || '{}')
  const send = (code, obj) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(obj)))
  if (req.url.endsWith('/device/start')) return send(200, { device_code: 'dc1', user_code: 'ABCD-2345', verify_url: 'https://infinitevariance.ai/studio-signin?code=ABCD-2345', expires_in: 600, interval: 3, name: json.device_name })
  if (req.url.endsWith('/device/token')) {
    if (json.device_code === 'wait') return send(428, { error: 'authorization_pending' })
    if (json.device_code === 'fast') return send(429, { error: 'slow_down' })
    if (json.device_code === 'old') return send(410, { error: 'code_expired' })
    if (json.device_code === 'used') return send(410, { error: 'code_used' })
    if (json.device_code === 'boom') return send(500, { error: 'server_error' })
    return send(200, { token: 'ivcd_new', email: 'test@example.com' })
  }
  send(404, { error: 'not_found' })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
await new Promise((r) => deviceServer.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}${API}`
const api = new IvCloudApi({ base, token: TOKEN })
const comfy = new IvCloudComfy(api, 'iv-studio-test')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivcloud-test-'))
const pic = path.join(dir, 'pic.png')
const other = path.join(dir, 'other.wav')
fs.writeFileSync(pic, Buffer.from('fake png bytes'))
fs.writeFileSync(other, Buffer.from('fake wav bytes'))
const posts = () => seen.filter((s) => s.method === 'POST' && s.path === `${API}/jobs`)

await ok('the address is the IVAI project’s iv-cloud-api', () => assert.equal(IVCLOUD_API, 'https://utajiwjbzrpwjtbcsnly.supabase.co/functions/v1/iv-cloud-api/v1'))

await ok('IV Cloud is remote, not hosted, not the person’s own cloud; plain Comfy says no to ivCloud', async () => {
  assert.deepEqual([comfy.remote, comfy.hosted, comfy.ownCloud, comfy.ivCloud], [true, false, false, true])
  assert.equal(new Comfy().ivCloud, false)
  assert.equal(new Comfy('http://x', 'c', 'tok').ivCloud, false)
  assert.equal(await comfy.posix(), true)
  assert.equal(comfy.headers({ Range: 'bytes=0-0' }).Authorization, undefined)
  const before = seen.length
  await comfy.freeMemory()
  await comfy.deleteHistory(['x'])
  assert.equal(seen.length, before)
  await assert.rejects(comfy.req('/free'), /IV Cloud doesn't offer ComfyUI's \/free/)
  assert.deepEqual([uploadKind('a.PNG'), uploadKind('b.mp4'), uploadKind('c.flac'), uploadKind('d.safetensors'), uploadKind('e.txt')], ['image', 'video', 'audio', 'lora', 'other'])
})

let firstJob
await ok('an upload then a submit sends exactly one job, with only the uploads its graph names as inputs', async () => {
  const saved = await comfy.upload(pic)
  assert.equal(saved, 'iv_studio/pic.png') // what a ComfyUI would have called it
  await comfy.upload(other, 'iv_studio/sources') // uploaded, but not named in this graph
  const up = [...uploads.values()].find((x) => x.name === 'pic.png')
  assert.equal(up.kind, 'image')
  assert.equal(up.sha256, createHash('sha256').update(fs.readFileSync(pic)).digest('hex'))
  assert.deepEqual([up.put.toString(), up.complete], ['fake png bytes', true])
  let told = null
  comfy.estimator = (g, ctx) => ((told = ctx), 120)
  const graph = { 1: { class_type: 'LoadImage', inputs: { image: 'iv_studio/pic.png' } }, 2: { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'iv' } } }
  const before = posts().length
  firstJob = await comfy.submit(graph, { iv_studio: { kind: 'previews' } }, { spend: { approvedCredits: 500 }, plan: { kind: 'previews', plan: { resolved: { frames: 121 } } } })
  assert.deepEqual(told.plan, { kind: 'previews', plan: { resolved: { frames: 121 } } })
  assert.equal(told.extra.iv_studio.kind, 'previews')
  assert.equal(posts().length - before, 1)
  const job = jobs.get(firstJob)
  assert.deepEqual(job.inputs, [{ upload_id: up.id, path: 'iv_studio/pic.png' }])
  assert.equal(job.estimate_seconds, 120)
  assert.equal(job.label, 'previews')
  assert.match(job.idempotency_key, /^[0-9a-f-]{36}$/)
  assert.equal(comfy.lastSaves.promptId, firstJob)
  assert.deepEqual(comfy.lastHold, { credits: 99, estimateSeconds: 120 })
  assert.equal(comfy.lastPrice, null)
  const price = seen.filter((s) => s.path === `${API}/price`).at(-1)
  assert.ok(price)
})

await ok('no run without the person’s OK for at least the credits IV Cloud would hold', async () => {
  const before = created
  const graph = { 2: { class_type: 'SaveImage', inputs: { filename_prefix: 'iv' } } }
  await assert.rejects(comfy.submit(graph, {}, {}), (e) => e.code === 'needs_confirm' && /Confirm the price/.test(e.message))
  await assert.rejects(comfy.submit(graph, {}, { spend: { approvedCredits: 10 } }), (e) => e.code === 'needs_confirm' && /only 10 were agreed/.test(e.message))
  assert.equal(created, before)
})

await ok('Comfy credits partner nodes are refused, and the Comfy.org key never leaves this PC', async () => {
  const before = seen.length
  await assert.rejects(comfy.submit({ 1: { class_type: 'X', inputs: {} } }, { api_key_comfy_org: 'secret' }, { spend: { approvedCredits: 999 } }), /don't run on IV Cloud/)
  assert.equal(seen.length, before)
})

await ok('a retried submit after a send that may have arrived makes no second job (same idempotency key)', async () => {
  const make = () => ({ 5: { class_type: 'SaveImage', inputs: { filename_prefix: 'retry' } } })
  const before = created
  dropNextJob = true
  const err = await comfy.submit(make(), {}, { spend: { approvedCredits: 500 } }).then(
    () => null,
    (e) => e
  )
  assert.ok(err, 'the dropped send should fail')
  assert.equal(err.sendState, 'maybe')
  assert.equal(created - before, 1) // it did arrive
  const again = await comfy.submit(make(), {}, { spend: { approvedCredits: 500 } })
  assert.equal(created - before, 1)
  const [a, b] = posts().slice(-2)
  assert.ok(a && b)
  const keys = [...byKey.entries()].filter(([, v]) => v === again).map(([k]) => k)
  assert.deepEqual(keys, [err.idempotencyKey])
  // after that, the same graph is a new run with a new key
  await comfy.submit(make(), {}, { spend: { approvedCredits: 500 } })
  assert.equal(created - before, 2)
})

await ok('a 402 says the credits sentence and is not a maybe; 422 lists its problems; 401 says sign in again', async () => {
  broke = true
  const e402 = await comfy.submit({ 7: { class_type: 'SaveImage', inputs: {} } }, {}, { spend: { approvedCredits: 500 } }).then(
    () => null,
    (e) => e
  )
  broke = false
  assert.ok(e402 instanceof IvCloudError)
  assert.equal(e402.code, 'insufficient_credits')
  assert.equal(e402.status, 402)
  assert.equal(e402.message, "You're out of IV Cloud credits. Add credits on the Cloud page.")
  assert.equal(e402.sendState, undefined)
  await assert.rejects(comfy.submit({ bad: { class_type: 'Evil', inputs: {} } }, {}, { spend: { approvedCredits: 500 } }), (e) => e.code === 'graph_rejected' && /Evil is not allowed on IV Cloud/.test(e.message) && e.problems.length === 1)
  await assert.rejects(new IvCloudApi({ base, token: 'nope' }).me(), (e) => e.code === 'sign_in_required' && e.message === 'Sign in to IV Cloud again on the Cloud page.')
  assert.equal(new IvCloudError('jobs_paused').message, "IV Cloud isn't taking new renders right now.")
})

await ok('queue: this account’s queued and running jobs in ComfyUI’s tuple shape, oldest first', async () => {
  for (const p of ['q1', 'q2']) await comfy.submit({ 6: { class_type: 'SaveImage', inputs: { filename_prefix: p } } }, {}, { spend: { approvedCredits: 500 } })
  const ids = [...jobs.keys()]
  assert.equal(ids.length, 5)
  jobs.get(ids[0]).status = 'running'
  jobs.get(ids[1]).status = 'dispatching'
  jobs.get(ids[2]).status = 'finished'
  const q = await comfy.queue()
  assert.deepEqual(
    q.queue_running.map((i) => i[1]),
    [ids[0], ids[1]]
  )
  assert.ok(q.queue_pending.length >= 1)
  assert.ok(q.queue_pending.every((i) => jobs.get(i[1]).status === 'queued'))
  const item = q.queue_running[0]
  assert.equal(item.length, 4)
  assert.equal(typeof item[0], 'number')
  assert.deepEqual([item[2], item[3]], [{}, { client_id: 'iv-studio-test' }])
})

// Studio.settleJob's own reading of a history entry (src/service/studio.js)
const settled = (h) => {
  const msgs = h.status?.messages || []
  const err = msgs.find((m) => m[0] === 'execution_error')
  const interrupted = msgs.find((m) => m[0] === 'execution_interrupted')
  return { status: err ? 'error' : interrupted ? 'cancelled' : h.status?.status_str === 'success' ? 'success' : 'error', error: err ? `${err[1].node_type}: ${err[1].exception_message}` : null }
}

await ok('history: {} while waiting or running; finished, failed and cancelled read as Studio expects', async () => {
  const [run, , fin, q1, q2] = [...jobs.keys()]
  assert.deepEqual(await comfy.history(run), {})
  assert.deepEqual(await comfy.history('00000000-0000-4000-8000-999999999999'), {})
  Object.assign(jobs.get(fin), {
    status: 'finished',
    started_at: '2026-12-21T10:00:00Z',
    finished_at: '2026-12-21T10:01:40Z',
    comfy_outputs: { 9: { gifs: [{ filename: 'IV_00001.mp4', subfolder: 'iv_studio', type: 'output' }] } },
    outputs: [{ id: 'o1', path: `outputs/${fin}/IV_00001.mp4`, filename: 'IV_00001.mp4', subfolder: 'iv_studio', bytes: 10 }]
  })
  const h = (await comfy.history(fin))[fin]
  assert.deepEqual(settled(h), { status: 'success', error: null })
  assert.equal(h.outputs[9].gifs[0].filename, 'IV_00001.mp4')
  const t = h.status.messages.map((m) => m[1].timestamp)
  assert.equal((t.at(-1) - t[0]) / 1000, 100)
  Object.assign(jobs.get(q1), { status: 'failed', errors: ['CUDA out of memory', 'provider status FAILED'] })
  assert.deepEqual(settled((await comfy.history(q1))[q1]), { status: 'error', error: 'IV Cloud: CUDA out of memory; provider status FAILED' })
  Object.assign(jobs.get(q2), { status: 'cancelled', cancel_requested: true })
  assert.equal(settled((await comfy.history(q2))[q2]).status, 'cancelled')
})

await ok('finished files: a lasting ComfyUI-shaped address, served through a fresh signed link without the token', async () => {
  const fin = [...jobs.keys()][2]
  const h = (await comfy.history(fin))[fin]
  const file = h.outputs[9].gifs[0]
  const url = comfy.viewUrl(file)
  // what jobs keep: <host>/view?..., which the window's media.js turns into ivmedia://view/?...
  const origin = new URL(base).origin
  assert.equal(url, `${origin}/view?filename=IV_00001.mp4&subfolder=iv_studio&type=output&ivc_job=${fin}`)
  assert.equal(url.replace(/^https?:\/\/[^/]+\/view\?/, 'ivmedia://view/?'), `ivmedia://view/?filename=IV_00001.mp4&subfolder=iv_studio&type=output&ivc_job=${fin}`)
  // the same name from a history entry with no job mark (a job's saved outputs) finds its job too
  assert.equal(comfy.viewUrl({ filename: 'IV_00001.mp4', subfolder: 'iv_studio' }), url)
  assert.deepEqual(comfy.fileOf(new URL(url).search), { filename: 'IV_00001.mp4', subfolder: 'iv_studio', type: 'output', ivcJob: fin })
  const signed = await comfy.signedUrl(file)
  assert.match(signed, new RegExp(`/storage/v1/object/sign/ivc/outputs/${fin}/IV_00001\\.mp4\\?token=v\\d+$`))
  const look = await comfy.lookFile(file)
  assert.equal(look.mtime.toISOString(), '2026-12-21T10:00:00.000Z')
  let asked = seen.filter((s) => s.path.startsWith('/storage/v1/object/sign/')).at(-1)
  assert.deepEqual([asked.range, asked.auth], ['bytes=0-0', undefined])
  // the window's ivmedia:// request: the query alone, Range passed on, nothing else
  const res = await comfy.fetchView(new URL(url).search, { Range: 'bytes=0-10', Authorization: 'Bearer leak' })
  assert.equal(res.status, 206)
  asked = seen.filter((s) => s.path.startsWith('/storage/v1/object/sign/')).at(-1)
  assert.deepEqual([asked.range, asked.auth], ['bytes=0-10', undefined])
  assert.equal((await comfy.fetchView('?filename=nothing.mp4&subfolder=')).status, 404)
  // 51 minutes later: asked for again
  for (const v of comfy.urls.values()) v.at -= URL_REFRESH_MS + 60000
  const gets = seen.filter((s) => s.method === 'GET' && s.path === `${API}/jobs/${fin}`).length
  const fresh = await comfy.signedUrl(file)
  assert.notEqual(fresh, signed)
  assert.equal(seen.filter((s) => s.method === 'GET' && s.path === `${API}/jobs/${fin}`).length, gets + 1)
  assert.equal(comfy.viewUrl(file), url)
  assert.equal(await comfy.lookFile({ filename: 'nothing.mp4', subfolder: '' }), null)
})

await ok('object_info and system_stats come from the API (object_info kept by its ETag)', async () => {
  assert.deepEqual(await comfy.objectInfo(), objectInfo)
  assert.deepEqual(await comfy.objectInfo(), objectInfo)
  const asks = seen.filter((s) => s.path === `${API}/object_info`)
  assert.equal(asks.at(-1).inm, etag)
  assert.deepEqual(await comfy.objectInfo('LoadImage'), { LoadImage: objectInfo.LoadImage })
  assert.deepEqual(await comfy.realObjectInfo('Nope'), {})
  const stats = await comfy.systemStats()
  assert.equal(stats.system.cloud, 'iv-cloud')
  assert.equal(stats.devices[0].name, 'IV Cloud GPU')
})

await ok('cancel: a queued job is removed, a running one interrupted, a finished one is not queued', async () => {
  const graph = { 8: { class_type: 'SaveImage', inputs: { filename_prefix: 'c' } } }
  const queued = await comfy.submit(graph, {}, { spend: { approvedCredits: 500 } })
  assert.equal(await comfy.cancel(queued), 'removed from queue')
  const running = [...jobs.keys()][0]
  assert.equal(await comfy.cancel(running), 'interrupted')
  assert.equal(await comfy.cancel([...jobs.keys()][2]), 'not queued')
})

await ok('account, plans, checkout, report and sign-out; device sign-in waits, slows down, then gives a token', async () => {
  assert.equal((await api.me()).email, 'test@example.com')
  assert.equal((await api.plans()).plans[0].id, 'starter')
  assert.equal((await api.checkout('starter')).url, 'https://checkout.stripe.test/c1')
  assert.deepEqual(await api.report([...jobs.keys()][2], 'test'), { ok: true })
  const dev = new IvCloudApi({ base: `http://127.0.0.1:${deviceServer.address().port}${API}` })
  const start = await dev.deviceStart('Test PC')
  assert.deepEqual([start.user_code, start.interval], ['ABCD-2345', 3])
  assert.deepEqual(await dev.deviceToken('wait'), { pending: true })
  assert.deepEqual(await dev.deviceToken('fast'), { pending: true, slowDown: true })
  assert.deepEqual(await dev.deviceToken('old'), { expired: true, code: 'code_expired' })
  assert.deepEqual(await dev.deviceToken('used'), { expired: true, code: 'code_used' })
  await assert.rejects(dev.deviceToken('boom'), (e) => e.status === 500)
  assert.deepEqual(await dev.deviceToken('dc1'), { token: 'ivcd_new', email: 'test@example.com' })
  const out = new IvCloudApi({ base, token: TOKEN })
  await out.signOut()
  assert.equal(out.token, null)
  const del = seen.filter((s) => s.method === 'DELETE').at(-1)
  assert.deepEqual([del.path, del.auth], [`${API}/devices/current`, `Bearer ${TOKEN}`])
})

await ok('the token never went to a signed Storage link, and every API call carried it', () => {
  const storage = seen.filter((s) => s.path.startsWith('/storage/'))
  assert.ok(storage.length >= 3)
  assert.ok(storage.every((s) => s.auth === undefined))
  const signedIn = seen.filter((s) => s.path.startsWith(API) && s.path !== `${API}/plans` && s.auth !== 'Bearer nope')
  assert.ok(signedIn.every((s) => s.auth === `Bearer ${TOKEN}`))
})

server.close()
deviceServer.close()
fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${n} checks passed`)
