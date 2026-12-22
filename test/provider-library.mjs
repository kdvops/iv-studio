// Provider renders in the Library (src/service/providerlib.js): renders made on Higgsfield's website, app or MCP are
// listed through the person's signed-in CLI and show in the Library with a Download button, or download by themselves
// when "Download new ones automatically" is on. A stand-in CLI (test/fixtures/hf-standin.mjs) and a local file server
// answer; nothing reaches Higgsfield and nothing is spent.  node test/provider-library.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { HiggsfieldPlan } from '../src/service/higgsfieldcli.js'
import { ProviderLibrary, fromHiggsfield, ownRequestIds, safeUrl } from '../src/service/providerlib.js'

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-providerlib-'))
const data = path.join(tmp, 'data')
fs.mkdirSync(path.join(data, 'jobs'), { recursive: true })

// ---------- a file server standing in for Higgsfield's CDN ----------
const files = new Map() // path -> Buffer
const served = []
const server = http.createServer((req, res) => {
  served.push(req.url)
  const body = files.get(req.url)
  if (!body) return res.writeHead(404), res.end()
  res.writeHead(200, { 'Content-Length': body.length })
  res.end(body)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const put = (p, text) => (files.set(p, Buffer.from(text)), `${base}${p}`)

// ---------- the stand-in CLI ----------
const stateFile = path.join(tmp, 'hf-state.json')
process.env.HF_STANDIN_STATE = stateFile
const STANDIN = path.resolve('test/fixtures/hf-standin.mjs')
const st = { calls: [], credits: 1000, jobs: {}, next: 1, base, list: [] }
const writeState = () => fs.writeFileSync(stateFile, JSON.stringify(st))
const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))
writeState()

const job = (id, over = {}) => ({
  created_at: over.at || '2026-12-08T22:17:22Z',
  display_name: over.name || 'Happy Wan',
  id,
  job_type: over.type || 'happy_wan',
  min_result_url: over.min || null,
  params: { prompt: over.prompt ?? `A shot called ${id}`, duration: 5, resolution: '720p', aspect_ratio: '16:9', medias: [{ data: { url: `${base}/inputs/${id}-ref.png` }, role: 'image' }] },
  result_url: over.url === undefined ? put(`/user_x/${id}.mp4`, `video ${id}`) : over.url,
  status: over.status || 'completed',
  thumbnail_url: over.thumb === undefined ? put(`/user_x/${id}_thumbnail.webp`, `thumb ${id}`) : over.thumb
})

let prefs = {}
const make = (extra = {}) =>
  new ProviderLibrary({ dataDir: data, settings: () => prefs, higgsfieldCli: () => new HiggsfieldPlan(STANDIN), ...extra })
const until = async (fn, ms = 8000) => {
  const t = Date.now()
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 40))
  }
}

// ---------- what a Higgsfield job becomes ----------
await ok('a finished video, picture, song and voice line each get the right kind; unfinished jobs are left out', () => {
  const v = fromHiggsfield(job('v1'))
  assert.equal(v.type, 'video')
  assert.equal(v.ext, '.mp4')
  assert.match(v.thumbUrl, /_thumbnail\.webp$/)
  assert.deepEqual(v.facts.find(([k]) => k === 'Resolution'), ['Resolution', '720p'])
  const pic = fromHiggsfield(job('p1', { type: 'nano_banana_3', name: 'Nano Banana 3', url: `${base}/user_x/p1.abc.png`, min: `${base}/user_x/p1.min.png`, thumb: null }))
  assert.equal(pic.type, 'image')
  assert.equal(pic.thumbUrl, `${base}/user_x/p1.min.png`)
  assert.equal(fromHiggsfield(job('m1', { type: 'elevenlabs_music_v2_5', url: `${base}/user_x/m1.mp3`, thumb: null })).type, 'music')
  assert.equal(fromHiggsfield(job('a1', { type: 'seed_audio', url: `${base}/user_x/a1.wav`, thumb: null })).type, 'voice')
  assert.equal(fromHiggsfield(job('x1', { status: 'nsfw', url: null })), null)
  assert.equal(fromHiggsfield(job('x2', { status: 'in_progress', url: null })), null)
  assert.equal(fromHiggsfield({ id: 'x3', status: 'completed', result_url: null }), null)
})

await ok('only https (or this PC, for a stand-in) is downloaded from', () => {
  assert.equal(safeUrl('https://d8j0ntlcm91z4.cloudfront.net/a.mp4'), true)
  assert.equal(safeUrl(`${base}/a.mp4`), true)
  assert.equal(safeUrl('http://example.com/a.mp4'), false)
  assert.equal(safeUrl('file:///C:/Windows/win.ini'), false)
  assert.equal(safeUrl('javascript:alert(1)'), false)
})

// ---------- off by default ----------
st.list = [job('11111111-a'), job('22222222-b', { at: '2026-12-07T10:00:00Z' })]
writeState()
await ok('with the switch off nothing is listed and the Library has nothing from Higgsfield', async () => {
  const lib = make()
  await lib.sync({ force: true })
  assert.equal(readState().calls.filter((c) => c[1] === 'list').length, 0)
  assert.deepEqual(lib.libraryItems(), [])
  assert.equal(lib.status().sources['hf-plan'].on, false)
})

// ---------- on: listed, thumbnails, own takes left out ----------
fs.writeFileSync(path.join(data, 'jobs', 'own.json'), JSON.stringify({ id: 'j1', takes: [{ candidate: 1, requestId: '33333333-own', status: 'completed' }] }))
st.list.push(job('33333333-own', { at: '2026-12-06T10:00:00Z' }))
writeState()
let lib
await ok('turned on: the newest 100 are listed, small pictures saved, and IV Studio’s own takes left out', async () => {
  assert.ok(ownRequestIds(data).has('33333333-own'))
  prefs = { 'hf-plan': { on: true } }
  lib = make()
  await lib.sync({ force: true })
  const list = readState().calls.filter((c) => c[0] === 'generate' && c[1] === 'list')
  assert.equal(list.length, 1)
  assert.deepEqual(list[0].slice(2), ['--size', '100'])
  const items = lib.libraryItems()
  assert.deepEqual(items.map((i) => i.key).sort(), ['provider:hf-plan:11111111-a', 'provider:hf-plan:22222222-b'])
  for (const i of items) {
    assert.equal(i.remote, true)
    assert.equal(i.file, null)
    assert.equal(i.group, 'From Higgsfield')
    assert.equal(i.provider.status, 'remote')
    assert.ok(i.provider.thumb && fs.readFileSync(i.provider.thumb, 'utf8').startsWith('thumb '))
  }
  assert.ok(!served.some((u) => u.endsWith('.mp4')), 'no video downloaded without asking')
  const s = lib.status().sources['hf-plan']
  assert.equal(s.count, 2)
  assert.equal(s.saved, 0)
  // what's kept: no input pictures of the job, nothing from the account
  const kept = fs.readFileSync(path.join(data, 'providers', 'provider-library.json'), 'utf8')
  assert.ok(!kept.includes('/inputs/'), 'the job’s inputs aren’t kept')
  assert.ok(!kept.includes('@example.com'))
})

await ok('a second sync within two minutes doesn’t ask again, unless forced', async () => {
  const before = readState().calls.filter((c) => c[1] === 'list').length
  await lib.sync()
  assert.equal(readState().calls.filter((c) => c[1] === 'list').length, before)
  await lib.sync({ force: true })
  assert.equal(readState().calls.filter((c) => c[1] === 'list').length, before + 1)
  assert.equal(lib.libraryItems().length, 2, 'nothing listed twice')
})

// ---------- Download ----------
await ok('Download brings the file to this PC and it becomes a normal Library item', async () => {
  lib.download('hf-plan:11111111-a')
  await until(() => lib.state.items['hf-plan:11111111-a'].status === 'saved')
  const i = lib.libraryItems().find((x) => x.key === 'provider:hf-plan:11111111-a')
  assert.equal(i.remote, undefined)
  assert.equal(fs.readFileSync(i.file.path, 'utf8'), 'video 11111111-a')
  assert.ok(i.file.path.startsWith(path.join(data, 'providers', 'higgsfield')))
  assert.ok(!fs.existsSync(`${i.file.path}.part`))
  assert.equal(i.prompt, 'A shot called 11111111-a')
  assert.ok(i.facts.some(([k, v]) => k === 'From' && v === 'Higgsfield'))
})

await ok('a link that fails shows Download failed; the next sync’s fresh link downloads it', async () => {
  st.list = st.list.map((j) => (j.id === '22222222-b' ? { ...j, result_url: `${base}/gone/22222222-b.mp4` } : j))
  writeState()
  await lib.sync({ force: true })
  lib.download('hf-plan:22222222-b')
  await until(() => lib.state.items['hf-plan:22222222-b'].status === 'failed')
  assert.match(lib.state.items['hf-plan:22222222-b'].error, /404/)
  st.list = st.list.map((j) => (j.id === '22222222-b' ? { ...j, result_url: put('/user_x/22222222-b-fresh.mp4', 'video b fresh') } : j))
  writeState()
  await lib.sync({ force: true })
  lib.download('hf-plan:22222222-b')
  await until(() => lib.state.items['hf-plan:22222222-b'].status === 'saved')
  assert.equal(fs.readFileSync(lib.state.items['hf-plan:22222222-b'].file, 'utf8'), 'video b fresh')
})

// ---------- auto download ----------
await ok('with auto on, renders made from then on download by themselves; older ones keep a Download button', async () => {
  prefs = { 'hf-plan': { on: true, auto: true, autoSince: '2026-12-09T12:00:00Z' } }
  st.list = [job('44444444-new', { at: '2026-12-09T13:00:00Z' }), job('55555555-old', { at: '2026-12-01T09:00:00Z' }), ...st.list]
  writeState()
  await lib.sync({ force: true })
  await until(() => lib.state.items['hf-plan:44444444-new']?.status === 'saved')
  assert.equal(lib.state.items['hf-plan:55555555-old'].status, 'remote')
  assert.ok(!served.includes('/user_x/55555555-old.mp4'))
})

await ok('Download all fetches every one not here yet, one at a time', async () => {
  st.list.unshift(job('66666666-c', { at: '2026-11-30T09:00:00Z' }))
  prefs = { 'hf-plan': { on: true } }
  writeState()
  await lib.sync({ force: true })
  let most = 0
  const off = setInterval(() => (most = Math.max(most, Object.values(lib.state.items).filter((r) => r.status === 'downloading').length)), 5)
  lib.download({ all: 'hf-plan' })
  await until(() => Object.values(lib.state.items).filter((r) => !r.hidden).every((r) => r.status === 'saved'))
  clearInterval(off)
  assert.ok(most <= 1, 'never two downloads at once (a fast machine can finish each before the 5 ms check sees it)')
  assert.equal(lib.status().sources['hf-plan'].remote, 0)
})

// ---------- Remove from Library ----------
await ok('Remove from Library deletes the copy on this PC, and the render stays gone after the next sync', async () => {
  const file = lib.state.items['hf-plan:66666666-c'].file
  assert.ok(fs.existsSync(file))
  lib.hide('hf-plan:66666666-c')
  assert.ok(!fs.existsSync(file))
  await lib.sync({ force: true })
  assert.ok(!lib.libraryItems().some((i) => i.key === 'provider:hf-plan:66666666-c'))
})

// ---------- persistence ----------
await ok('the list is kept between launches; a download cut off by closing starts over', async () => {
  lib.state.items['hf-plan:55555555-old'].status = 'downloading'
  lib.save()
  const again = make()
  assert.equal(again.state.items['hf-plan:55555555-old'].status, 'remote')
  assert.equal(again.libraryItems().filter((i) => !i.remote).length, 3)
})

await ok('turned off again: the Library shows none of them, and the files stay on the PC', async () => {
  prefs = { 'hf-plan': { on: false } }
  assert.deepEqual(lib.libraryItems(), [])
  assert.ok(fs.existsSync(lib.state.items['hf-plan:11111111-a'].file))
})

// ---------- problems ----------
await ok('a signed-out CLI is said in the status, nothing thrown, and the kept list stays', async () => {
  prefs = { 'hf-plan': { on: true } }
  st.signedOut = true
  writeState()
  const s = await lib.sync({ force: true })
  assert.match(s.sources['hf-plan'].error, /Sign in to Higgsfield again/)
  assert.ok(lib.libraryItems().length > 0)
  st.signedOut = false
  writeState()
})

await ok('no CLI on this PC: the status says so', async () => {
  const none = new ProviderLibrary({ dataDir: path.join(tmp, 'data2'), settings: () => ({ 'hf-plan': { on: true } }), higgsfieldCli: () => null })
  const s = await none.sync({ force: true })
  assert.match(s.sources['hf-plan'].error, /isn’t installed/)
})

await ok('a job started by IV Studio after it was listed is taken back out of the remote list', async () => {
  st.list.unshift(job('77777777-race', { at: '2026-12-09T14:00:00Z' }))
  writeState()
  await lib.sync({ force: true })
  assert.ok(lib.state.items['hf-plan:77777777-race'])
  fs.writeFileSync(path.join(data, 'jobs', 'race.json'), JSON.stringify({ takes: [{ requestId: '77777777-race' }] }))
  await lib.sync({ force: true })
  assert.equal(lib.state.items['hf-plan:77777777-race'], undefined)
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
