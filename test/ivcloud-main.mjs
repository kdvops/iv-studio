// IV Cloud in the main process (plan Task S2; src/main/ivcloudauth.js and its wiring in src/main/index.js) against a
// stand-in IV Cloud API on 127.0.0.1: device sign-in (waits, slows down, runs out, is cancelled), the token stored
// only sealed, sign-out told to IV Cloud first, the window never seeing or writing the token, IV Cloud refused without
// a sign-in, Studio rendering through IvCloudComfy, and downloads through signed links without the token. No network,
// no Electron.
//   node test/ivcloud-main.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Comfy } from '../src/service/comfy.js'
import { IVCLOUD_API, IvCloudComfy } from '../src/service/ivcloud.js'
import { Studio } from '../src/service/studio.js'
import { offPcName } from '../src/service/localonly.js'
import { readSettings, writeSettings } from '../src/service/paths.js'
import { makeReport } from '../src/service/report.js'
import { DEAD_IVCLOUD, checkIvCloudUse, isIvCloudLink, ivCloudApi, ivCloudApiFor, ivCloudBase, ivCloudEstimator, IvCloudSignIn, ivCloudSignOut, onIvCloud, readSamples, withoutIvCloudLinks } from '../src/main/ivcloudauth.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

const API = '/functions/v1/iv-cloud-api/v1'
const TOKEN = 'ivcd_main-test-token'
const seen = []
// device codes: each answers its list in turn, the last one again and again
const devices = new Map()
let started = 0
let down = false
const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks).toString()
  const u = new URL(req.url, 'http://x')
  seen.push({ method: req.method, path: u.pathname, auth: req.headers.authorization, range: req.headers.range })
  const send = (code, obj) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(obj === undefined ? '' : JSON.stringify(obj)))
  const origin = `http://127.0.0.1:${server.address().port}`
  if (down) return req.socket.destroy()
  if (u.pathname.startsWith('/storage/v1/object/sign/')) {
    res.writeHead(200, { 'Content-Type': 'video/mp4' })
    return res.end('the finished video')
  }
  const route = u.pathname.slice(API.length)
  const json = body ? JSON.parse(body) : {}
  if (route === '/device/start' && req.method === 'POST') {
    const code = `dev-${++started}`
    devices.set(code, devices.get('next') || [{ token: TOKEN, email: 'me@example.com' }])
    devices.delete('next')
    return send(200, { device_code: code, user_code: 'ABCD-EFGH', verify_url: devices.get('verify') || `${origin}/ivcloud/device?code=ABCD-EFGH`, expires_in: 600, interval: 3 })
  }
  if (route === '/device/token' && req.method === 'POST') {
    const list = devices.get(json.device_code)
    if (!list) return send(410, { error: 'code_unknown' })
    const a = list.length > 1 ? list.shift() : list[0]
    if (a.status) return send(a.status, { error: a.error })
    return send(200, a)
  }
  const auth = req.headers.authorization
  if (auth !== `Bearer ${TOKEN}` && auth !== 'Bearer ivcd_other') return send(401, { error: 'sign_in_required' })
  if (route === '/devices/current' && req.method === 'DELETE') return send(200, { signed_out: true })
  if (route === '/me') return send(200, { email: 'me@example.com', credits: 1200 })
  if (route.startsWith('/jobs/') && req.method === 'GET') {
    const id = route.slice('/jobs/'.length)
    return send(200, { id, status: 'finished', outputs: [{ id: 'o1', path: `outputs/${id}/IV_00001.mp4`, filename: 'IV_00001.mp4', subfolder: 'iv_studio', url: `${origin}/storage/v1/object/sign/ivc/outputs/${id}/IV_00001.mp4?token=t` }], comfy_outputs: {} })
  }
  return send(404, { error: 'not_found' })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const base = `${origin}${API}`
const env = { IV_CLOUD_API_URL: base }

// stand-ins for what Electron gives the main process
const seal = (t) => (t ? `sealed:${Buffer.from(t).toString('base64')}` : null)
const unseal = (e) => (typeof e === 'string' && e.startsWith('sealed:') ? Buffer.from(e.slice(7), 'base64').toString() : null)
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..')
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ivcloud-main-'))

function signIn(opts = {}) {
  const calls = { codes: [], opened: [], saved: [], slept: [] }
  const s = new IvCloudSignIn({
    makeApi: (token) => ivCloudApi(token, { testCopy: true, env }),
    keysSafe: () => opts.keysSafe ?? true,
    keyStoreMissing: 'no keyring',
    seal,
    save: (p) => calls.saved.push(p),
    openExternal: (u) => calls.opened.push(u),
    onCode: (c) => calls.codes.push(c),
    testCopy: opts.testCopy ?? true,
    sleep: async (ms) => {
      calls.slept.push(ms)
      await opts.onSleep?.(calls.slept.length)
    }
  })
  return { s, calls }
}

await ok('the address: the real IV Cloud API, and in a test copy only a stand-in given to it (else nowhere)', async () => {
  assert.equal(ivCloudBase(), IVCLOUD_API)
  assert.equal(ivCloudBase({ testCopy: true, env: {} }), DEAD_IVCLOUD)
  assert.equal(ivCloudBase({ testCopy: true, env }), base)
  assert.equal(ivCloudApiFor({ ivCloudToken: seal(TOKEN) }, { unseal, testCopy: true, env }).token, TOKEN)
  assert.equal(ivCloudApiFor({ ivCloudToken: 'not sealed' }, { unseal, testCopy: true, env }).token, null)
})

await ok('sign-in: code to the window, page opened, waits, slows down when asked, then keeps only the sealed token', async () => {
  devices.set('next', [{ status: 428, error: 'authorization_pending' }, { status: 429, error: 'slow_down' }, { status: 428, error: 'authorization_pending' }, { token: TOKEN, email: 'me@example.com' }])
  const { s, calls } = signIn()
  const r = await s.start()
  assert.deepEqual(r, { email: 'me@example.com' })
  assert.deepEqual(calls.codes, [{ userCode: 'ABCD-EFGH', verifyUrl: `${origin}/ivcloud/device?code=ABCD-EFGH`, expiresIn: 600 }])
  assert.deepEqual(calls.opened, [`${origin}/ivcloud/device?code=ABCD-EFGH`])
  // every 3 s, and 5 s slower from a slow_down on (as device sign-in asks)
  assert.deepEqual(calls.slept, [3000, 3000, 8000, 8000])
  assert.equal(calls.saved.length, 1)
  const saved = calls.saved[0]
  assert.equal(saved.ivCloudToken, seal(TOKEN))
  assert.ok(!JSON.stringify(saved).includes(TOKEN), 'the plain token is never saved')
  assert.equal(saved.ivcloud.email, 'me@example.com')
  assert.ok(Date.parse(saved.ivcloud.signedInAt))
  assert.equal(s.running, false)
  // /device/start and /device/token carry no token
  assert.ok(seen.filter((x) => x.path.startsWith(`${API}/device/`)).every((x) => !x.auth))
})

await ok('sign-in: a code that ran out or was used stops asking and saves nothing', async () => {
  for (const error of ['code_expired', 'code_used']) {
    devices.set('next', [{ status: 428, error: 'authorization_pending' }, { status: 410, error }])
    const { s, calls } = signIn()
    assert.deepEqual(await s.start(), { expired: true })
    assert.equal(calls.slept.length, 2)
    assert.deepEqual(calls.saved, [])
  }
})

await ok('sign-in: cancel stops it; a token approved just as it was cancelled is signed out again, never kept', async () => {
  devices.set('next', [{ status: 428, error: 'authorization_pending' }])
  let one
  one = signIn({ onSleep: (k) => k === 2 && one.s.cancel() })
  assert.deepEqual(await one.s.start(), { cancelled: true })
  assert.deepEqual(one.calls.saved, [])
  // approved between the cancel and the answer: that token is signed out at once
  const saved = []
  const race = new IvCloudSignIn({
    makeApi: (token) => {
      const api = ivCloudApi(token, { testCopy: true, env })
      if (!token) api.deviceToken = async () => (race.cancel(), { token: 'ivcd_other', email: 'me@example.com' })
      return api
    },
    keysSafe: () => true,
    seal,
    save: (p) => saved.push(p),
    testCopy: true,
    sleep: async () => {}
  })
  const before = seen.length
  assert.deepEqual(await race.start(), { cancelled: true })
  assert.deepEqual(saved, [])
  const revoked = seen.slice(before).filter((x) => x.method === 'DELETE' && x.path === `${API}/devices/current`)
  assert.deepEqual(revoked.map((x) => x.auth), ['Bearer ivcd_other'])
  const two = { s: race }
  assert.equal(two.s.cancel(), false, 'nothing left to cancel')
})

await ok('sign-in: refused when the token cannot be stored encrypted, and one at a time', async () => {
  const before = seen.length
  const { s } = signIn({ keysSafe: false })
  await assert.rejects(s.start(), (e) => e.code === 'KEY_STORE_MISSING' && e.message === 'no keyring')
  assert.equal(seen.length, before, 'nothing asked of IV Cloud')
  devices.set('next', [{ status: 428, error: 'authorization_pending' }])
  let gate
  const held = new Promise((r) => (gate = r))
  const { s: busy } = signIn({ onSleep: () => held })
  const first = busy.start()
  await new Promise((r) => setTimeout(r, 20))
  assert.ok(busy.code?.userCode, 'the waiting code is there for a window that reopens')
  await assert.rejects(busy.start(), /already waiting/)
  busy.cancel()
  gate()
  assert.deepEqual(await first, { cancelled: true })
})

await ok('sign-in: only IV’s https page is opened (a stand-in on this PC only in a test copy)', async () => {
  devices.set('verify', 'javascript:alert(1)')
  const a = signIn()
  await a.s.start()
  assert.deepEqual(a.calls.opened, [])
  devices.set('verify', `${origin}/ivcloud/device`)
  const b = signIn({ testCopy: false })
  await b.s.start()
  assert.deepEqual(b.calls.opened, [], 'http on this PC is not opened outside a test copy')
  devices.delete('verify')
})

await ok('sign-out: IV Cloud told first with the token, then the settings cleared and rendering back on this PC', async () => {
  const saved = []
  const before = seen.length
  const r = await ivCloudSignOut({ settings: { target: 'cloud', cloudProvider: 'ivcloud', ivCloudToken: seal(TOKEN), ivcloud: { email: 'me@example.com' } }, unseal, makeApi: (t) => ivCloudApi(t, { testCopy: true, env }), save: (p) => saved.push(p) })
  assert.deepEqual(r, { revoked: true, switchedToLocal: true, note: null })
  assert.deepEqual(saved, [{ ivCloudToken: null, ivcloud: null, target: 'local' }])
  const del = seen.slice(before).find((x) => x.method === 'DELETE')
  assert.deepEqual([del.path, del.auth], [`${API}/devices/current`, `Bearer ${TOKEN}`])
  // a token IV Cloud already refuses counts as signed out; rendering elsewhere stays where it is
  const s2 = []
  const r2 = await ivCloudSignOut({ settings: { target: 'cloud', cloudProvider: 'runpod', ivCloudToken: seal('ivcd_gone') }, unseal, makeApi: (t) => ivCloudApi(t, { testCopy: true, env }), save: (p) => s2.push(p) })
  assert.deepEqual([r2.revoked, r2.switchedToLocal], [true, false])
  assert.deepEqual(s2, [{ ivCloudToken: null, ivcloud: null }])
  // IV Cloud out of reach: still signed out here, and says so
  down = true
  const s3 = []
  const r3 = await ivCloudSignOut({ settings: { ivCloudToken: seal(TOKEN) }, unseal, makeApi: (t) => ivCloudApi(t, { testCopy: true, env }), save: (p) => s3.push(p) })
  down = false
  assert.equal(r3.revoked, false)
  assert.match(r3.note, /may still be listed on your account/)
  assert.deepEqual(s3, [{ ivCloudToken: null, ivcloud: null }])
})

await ok('IV Cloud is refused without a sign-in (cloud:use); other providers and This PC are not affected', async () => {
  assert.throws(() => checkIvCloudUse({ cloudProvider: 'ivcloud' }, 'cloud', unseal), /^Error: Sign in to IV Cloud first\.$/)
  assert.throws(() => checkIvCloudUse({ cloudProvider: 'ivcloud', ivCloudToken: 'garbled' }, 'cloud', unseal), /Sign in to IV Cloud first/)
  checkIvCloudUse({ cloudProvider: 'ivcloud', ivCloudToken: seal(TOKEN) }, 'cloud', unseal)
  checkIvCloudUse({ cloudProvider: 'ivcloud' }, 'local', unseal)
  checkIvCloudUse({ cloudProvider: 'runpod' }, 'cloud', unseal)
  assert.equal(onIvCloud({ target: 'cloud', cloudProvider: 'ivcloud' }), true)
  assert.equal(onIvCloud({ target: 'local', cloudProvider: 'ivcloud' }), false)
  const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8')
  const use = main.slice(main.indexOf("handle('cloud:use'"), main.indexOf('makeStudio()', main.indexOf("handle('cloud:use'")))
  assert.match(use, /checkIvCloudUse\(s, target, unseal\)/)
  assert.match(main, /cloudProvider: \['runpod', 'comfycloud', 'ivcloud'\]\.includes\(p\)/)
})

await ok('the window never sees or writes the token: settings:get, settings:set, the problem report', async () => {
  const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8').replace(/\r\n/g, '\n')
  // settings:get returns publicSettings, which leaves the token out and says only whether there is one
  assert.match(main, /handle\('settings:get', \(\) => publicSettings\(readSettings\(BASE\)\)\)/)
  const pubFn = main.slice(main.indexOf('const publicSettings = (s) => {'), main.indexOf('const comfyKey ='))
  assert.match(pubFn, /const \{[^}]*\bivCloudToken,[^}]*\.\.\.rest \} = s\n/)
  assert.match(pubFn, /hasIvCloudToken: !!ivCloudToken/)
  assert.doesNotMatch(pubFn, /\.\.\.s\b/)
  // settings:set leaves both IV Cloud keys out of what the window may write
  const at = main.indexOf("handle('settings:set'")
  const line = main.slice(at, main.indexOf('\n', main.indexOf('const {', at)))
  assert.match(line, /\bivCloudToken: _ivt\b/)
  assert.match(line, /\bivcloud: _ivc\b/)
  assert.match(line, /\bcloudProvider\b/)
  // kept by writeSettings (DEFAULT_SETTINGS) and read back as saved
  writeSettings({ ivCloudToken: seal(TOKEN), ivcloud: { email: 'me@example.com', signedInAt: '2026-12-21T00:00:00Z' } }, scratch)
  const back = readSettings(scratch)
  assert.equal(back.ivCloudToken, seal(TOKEN))
  assert.equal(back.ivcloud.email, 'me@example.com')
  // the problem report: neither the sealed token nor the account's email
  const studio = new Studio({ dataDir: scratch, resourcesDir: path.join(root, 'resources'), comfyUrl: 'http://127.0.0.1:9' })
  const { text } = await makeReport({ studio, settings: back, app: { version: 'test' } })
  assert.ok(!text.includes(seal(TOKEN)) && !text.includes(TOKEN), 'no token in the report')
  assert.ok(!text.includes('me@example.com'), 'no email in the report')
})

await ok('Studio renders through IvCloudComfy when given IV Cloud, and makeStudio gives it only on IV Cloud', async () => {
  const api = ivCloudApi(TOKEN, { testCopy: true, env })
  const studio = new Studio({ dataDir: scratch, resourcesDir: path.join(root, 'resources'), comfyUrl: 'http://127.0.0.1:8188', ivCloud: api })
  assert.ok(studio.comfy instanceof IvCloudComfy)
  assert.deepEqual([studio.comfy.ivCloud, studio.comfy.remote, studio.comfy.hosted, studio.comfy.ownCloud], [true, true, false, false])
  assert.equal(studio.comfy.api, api)
  assert.equal(typeof studio.comfy.fitter, 'function', 'big videos still go up as smaller copies')
  const plain = new Studio({ dataDir: scratch, resourcesDir: path.join(root, 'resources'), comfyUrl: 'http://127.0.0.1:8188' })
  assert.ok(plain.comfy instanceof Comfy && !(plain.comfy instanceof IvCloudComfy))
  assert.equal(plain.comfy.ivCloud, false)
  const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8').replace(/\r\n/g, '\n')
  const make = main.slice(main.indexOf('function makeStudio() {'), main.indexOf('studio.livePreview ='))
  assert.match(make, /const ivc = onIvCloud\(s\) \? ivCloudApiFor\(s, \{ unseal, testCopy: TEST_COPY \}\) : null/)
  assert.match(make, /const cloud = ivc\n\s+\? \{ ivCloud: ivc \}/)
})

await ok('downloads and the window’s pictures come through a fresh signed link, never with the token', async () => {
  const api = ivCloudApi(TOKEN, { testCopy: true, env })
  const studio = new Studio({ dataDir: scratch, resourcesDir: path.join(root, 'resources'), comfyUrl: 'http://127.0.0.1:8188', ivCloud: api })
  const url = studio.comfy.viewUrl({ filename: 'IV_00001.mp4', subfolder: 'iv_studio', type: 'output', ivcJob: 'job-1' })
  const dir = path.join(scratch, 'copies')
  const before = seen.length
  const file = await studio.localCopy({ url }, dir)
  assert.equal(fs.readFileSync(file, 'utf8'), 'the finished video')
  const mine = seen.slice(before)
  assert.deepEqual(mine.map((x) => [x.method, x.path]), [['GET', `${API}/jobs/job-1`], ['GET', '/storage/v1/object/sign/ivc/outputs/job-1/IV_00001.mp4']])
  assert.equal(mine[0].auth, `Bearer ${TOKEN}`)
  assert.equal(mine[1].auth, undefined, 'the signed link gets no token')
  // the ivmedia:// handler asks IV Cloud the same way when Studio renders there
  const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8').replace(/\r\n/g, '\n')
  const media = main.slice(main.indexOf("protocol.handle('ivmedia'"), main.indexOf('const links ='))
  assert.match(media, /if \(studio\.comfy\.ivCloud\) return studio\.comfy\.fetchView\(u\.search, range \? \{ Range: range \} : \{\}\)/)
  const r = await studio.comfy.fetchView(new URL(url).search, { Range: 'bytes=0-3' })
  assert.equal(r.status, 200)
  assert.equal(seen.at(-1).range, 'bytes=0-3')
  assert.equal(seen.at(-1).auth, undefined)
})

await ok('the hold estimate comes from the person’s own cloud renders like it, else IV Cloud’s default', async () => {
  const jobs = path.join(scratch, 'jobs')
  fs.mkdirSync(jobs, { recursive: true })
  const job = (i, seconds) => ({ id: `j${i}`, kind: 'previews', where: 'cloud', ivcloudGpu: 'rtx4090', status: 'success', seconds, finishedAt: `2026-12-2${i}T00:00:00Z`, plan: { request: { megapixels: 1, seconds: 5, previews: 2, steps: 8 }, resolved: { width: 1024, height: 1024, frames: 121, previews: 2 } } })
  fs.writeFileSync(path.join(jobs, 'a.json'), JSON.stringify(job(1, 200)))
  fs.writeFileSync(path.join(jobs, 'b.json'), JSON.stringify(job(2, 220)))
  fs.writeFileSync(path.join(jobs, 'c.json'), '{broken')
  const est = ivCloudEstimator(() => readSamples(jobs))
  assert.equal(est({}, { plan: { kind: 'previews', plan: job(3).plan } }), 210)
  assert.equal(est({}, { plan: { kind: 'enhance', plan: {} } }), null)
  assert.equal(est({}, {}), null)
  assert.deepEqual(readSamples(path.join(scratch, 'nothing-here')), [])
})

await ok('IV Cloud’s back-to-IV-Studio links only bring the window forward; Local only names IV Cloud', async () => {
  assert.equal(isIvCloudLink('iv-studio://ivcloud/signed-in'), true)
  assert.equal(isIvCloudLink('iv-studio://ivcloud'), true)
  assert.equal(isIvCloudLink('iv-studio://workspace/handoff?x=1'), false)
  assert.deepEqual(withoutIvCloudLinks(['IV Studio.exe', 'iv-studio://ivcloud/signed-in', 'iv-studio://workspace/x']), ['IV Studio.exe', 'iv-studio://workspace/x'])
  const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8')
  assert.match(main, /app\.on\('open-url',\(event,url\)=>\{event\.preventDefault\(\);if\(isIvCloudLink\(url\)\)\{win\?\.show\(\);win\?\.focus\(\);return\}/)
  assert.match(main, /const captureWorkspace=\(args\)=>\{args=withoutIvCloudLinks\(args\);pendingWorkspaceArgs=args;ivWorkspace\?\.capture\(args\)\}/)
  assert.match(main, /'second-instance', \(_event,args\) => \{\r?\n  captureWorkspace\(args\)/)
  assert.equal(offPcName(`${IVCLOUD_API}/jobs`), 'IV Cloud')
  assert.equal(offPcName('https://utajiwjbzrpwjtbcsnly.supabase.co/functions/v1/iv-newsletter'), 'The IV Newsletter')
})

server.close()
fs.rmSync(scratch, { recursive: true, force: true })
console.log(`\n${n} checks passed`)
