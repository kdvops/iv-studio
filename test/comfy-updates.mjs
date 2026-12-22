// Updating ComfyUI, its node packs and ComfyUI-Manager (src/service/comfyupdate.js), against a fake ComfyUI-Manager:
// the check, the update with its snapshot and per-pack results, the restart, and Undo with ComfyUI up or down.
// Starts no real ComfyUI and changes nothing outside temporary folders.
//   node test/comfy-updates.mjs
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Comfy } from '../src/service/comfy.js'
import { checkUpdates, copySnapshot, ensureIdle, hasModelFile, installModelRemote, latestStable, managerInfo, managerReq, packFolders, readRecord, reenable, restart, resultOf, saveSnapshot, undo, update, writeRecord } from '../src/service/comfyupdate.js'
import { Studio } from '../src/service/studio.js'
import { summarize } from '../src/service/appupdate.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-updates-'))

// ---------- the fake ComfyUI + ComfyUI-Manager ----------
const fresh = () => ({
  version: 'V3.42',
  policy: 'stable-comfyui',
  security: 'normal',
  packs: {
    a: { id: 'a', title: 'Alpha Pack', state: 'enabled', 'update-state': 'true' },
    b: { id: 'b', title: 'Beta Pack', state: 'enabled', 'update-state': 'false' },
    c: { id: 'c', title: 'Not Here', state: 'not-installed', 'update-state': 'true' },
    'comfyui-manager': { id: 'comfyui-manager', title: 'ComfyUI-Manager', state: 'enabled', 'update-state': 'true' }
  },
  versions: { versions: ['nightly', 'v0.44.2', 'v0.44.1'], current: 'v0.44.1' },
  comfyQueue: { queue_running: [], queue_pending: [] },
  managerBusy: false,
  processingPolls: 0, // how many queue/status polls report is_processing after the queue starts
  snapshots: ['2026-11-05_05-13-03_autosave'],
  comfyuiVersion: '0.44.2',
  calls: [],
  bodies: {},
  // 'old': V3.42 and earlier, fetch_updates and no check_update (aiohttp answers 404); 'old405': a check_update route
  // that refuses POST; 'new': Manager main since 2026-11-24 (#3588), check_update and the cm-check-update event
  manager: 'old',
  checkUpdatable: [], // what a new Manager's check finds: keys of git packs with new commits
  check: 'ok', // 'ok' | 'failed' (updatable null) | 'silent' (never ends) | 'drop' (the socket closes) | 'earlier' (an earlier check ends first)
  noSocket: false, // ComfyUI refuses the websocket
  v4: false, // ComfyUI-Manager 4 (the comfyui-manager Python package): every route only under /v2/ (#94)
  wsClients: []
})
// the git packs a new Manager lists: one the registry knows at nightly (update-state false) and one it doesn't (no id, no update-state)
const newManagerPacks = () => ({
  a: { id: 'a', title: 'Alpha Pack', state: 'enabled', 'update-state': 'true' },
  b: { id: 'b', title: 'Beta Pack', state: 'enabled', 'update-state': 'false' },
  n: { id: 'n', title: 'Nightly Pack', state: 'enabled', active_version: 'nightly', 'update-state': 'false' },
  'ComfyUI-Gamma': { title: 'Gamma Git Pack', state: 'enabled', version: 'unknown', active_version: 'unknown' },
  d: { id: 'd', title: 'Delta Git Pack', state: 'enabled', active_version: 'nightly', 'update-state': 'false' },
  c: { id: 'c', title: 'Not Here', state: 'not-installed', 'update-state': 'false' }
})

// ComfyUI's websocket, as little of it as these tests need: the handshake, text frames out, close frames answered.
const wsFrame = (text) => {
  const data = Buffer.from(text)
  const head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255])
  return Buffer.concat([head, data])
}
const broadcast = (type, data) => {
  for (const s of state.wsClients) if (!s.destroyed) s.write(wsFrame(JSON.stringify({ type, data })))
}
const runCheck = (uiId) => {
  if (state.check === 'silent') return
  if (state.check === 'drop') return state.wsClients.forEach((s) => s.destroy())
  if (state.check === 'earlier') broadcast('cm-check-update', { status: 'done', updatable: ['a'], ui_ids: ['the-manager-page'] })
  broadcast('cm-check-update', { status: 'in_progress', done_count: 1, total_count: 2 })
  broadcast('cm-check-update', { status: 'done', updatable: state.check === 'failed' ? null : state.checkUpdatable, ui_ids: ['the-manager-page', uiId] })
}
let state = fresh()
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (d) => (body += d))
  req.on('end', () => {
    const route = req.url.split('?')[0]
    state.calls.push(`${req.method} ${route}`)
    if (body) state.bodies[`${req.method} ${route}`] = JSON.parse(body)
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': typeof data === 'string' ? 'text/plain' : 'application/json' })
      res.end(data === undefined ? '' : typeof data === 'string' ? data : JSON.stringify(data))
    }
    const guarded = ['/manager/queue/update_all', '/manager/queue/update', '/manager/queue/start', '/snapshot/restore', '/manager/reboot']
    if (guarded.includes(route) && !['weak', 'normal', 'normal-'].includes(state.security)) return send(403, 'A security error has occurred.')
    // Manager 4.6's glob/manager_server.py: /v2/manager/version and /v2/manager/policy/update, nothing at Manager 3's routes
    if (state.v4) {
      if (route === '/v2/manager/version') return send(200, 'V4.6')
      if (route === '/v2/manager/policy/update') return send(200, state.policy)
      if (/^\/(manager|customnode|snapshot|comfyui_manager|v2)\//.test(route)) return send(404, 'Not Found')
    }
    if (route === '/manager/version') return state.version ? send(200, state.version) : send(404, 'Not Found')
    if (route === '/manager/policy/update') return send(200, state.policy)
    if (route === '/customnode/fetch_updates') {
      if (state.manager === 'new') return send(410, { error: 'This endpoint has been deprecated', message: 'Repository fetching is no longer supported. Please ask for a check with /customnode/check_update.', deprecated: true })
      return send(201)
    }
    if (route === '/customnode/check_update') {
      if (state.manager === 'old') return send(404, 'Not Found')
      if (state.manager === 'old405') return send(405, 'Method Not Allowed')
      const { mode, ui_id } = JSON.parse(body)
      if (!mode || !ui_id) return send(400)
      send(200, {})
      return setTimeout(() => runCheck(ui_id), 20)
    }
    if (route === '/customnode/getlist') return send(200, { channel: 'default', node_packs: state.packs })
    if (route === '/comfyui_manager/comfyui_versions') return send(200, state.versions)
    if (route === '/queue') return send(200, state.comfyQueue)
    if (route === '/object_info') return send(200, state.objectInfo || {})
    if (route === '/internal/folder_paths') return state.customNodes ? send(200, { custom_nodes: [[state.customNodes, []]] }) : send(404, 'Not Found')
    if (route === '/system_stats') return send(200, { system: { comfyui_version: state.comfyuiVersion, os: 'win32' } })
    if (route === '/manager/queue/status') {
      const started = state.calls.includes('POST /manager/queue/start')
      const processing = state.managerBusy || (started && state.processingPolls-- > 0)
      return send(200, { total_count: 3, done_count: processing ? 1 : 3, in_progress_count: processing ? 1 : 0, is_processing: processing })
    }
    if (route === '/snapshot/getlist') return send(200, { items: [...state.snapshots].sort().reverse() })
    if (route === '/snapshot/save') return state.snapshots.push('2026-11-06_12-00-00_snapshot'), send(200)
    if (route === '/manager/queue/update_all') return state.managerBusy ? send(401) : send(200)
    if (route === '/models/loras') return send(200, state.modelFiles || [])
    if (['/manager/queue/reset', '/manager/queue/update_comfyui', '/manager/queue/install_model', '/manager/queue/start', '/snapshot/restore', '/manager/reboot'].includes(route)) return send(200)
    send(404, 'Not Found')
  })
})
server.on('upgrade', (req, socket) => {
  socket.on('error', () => {})
  if (state.noSocket || !req.url.startsWith('/ws')) return socket.destroy()
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  state.wsClients.push(socket)
  state.calls.push(`WS ${req.url.split('?')[0]}`)
  socket.write(wsFrame(JSON.stringify({ type: 'status', data: { status: { exec_info: { queue_remaining: 0 } } } })))
  socket.on('data', (d) => {
    if ((d[0] & 0x0f) === 0x8) socket.end(Buffer.from([0x88, 0])) // the client's close frame
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const comfy = new Comfy(`http://127.0.0.1:${server.address().port}`)
const finished = (nodepack_result) => () => ({ done: Promise.resolve({ nodepack_result }), close() {} })

try {
  await ok('remote model detection finds files in subfolders', async () => {
    state.modelFiles = ['styles/test.safetensors']
    assert.equal(await hasModelFile(comfy, 'loras', 'test.safetensors'), true)
    assert.equal(await hasModelFile(comfy, 'loras', 'other/test.safetensors'), false)
    state = fresh()
  })

  await ok('Manager success without a visible model is an error', async () => {
    const listen = (_comfy, { clientId }) => ({ done: Promise.resolve({ model_result: { [clientId]: 'success' } }), close() {} })
    await assert.rejects(installModelRemote(comfy, { filename: 'test.safetensors' }, { folderKey: 'loras', listen, every: 5, timeoutMs: 200 }), /reported success.*not in/)
    state = fresh()
  })

  await ok('Manager start errors are reported instead of pretending the download is queued', async () => {
    state.security = 'high'
    const listen = () => ({ done: new Promise(() => {}), close() {} })
    await assert.rejects(installModelRemote(comfy, { filename: 'test.safetensors' }, { folderKey: 'loras', listen, every: 5, timeoutMs: 200 }), (e) => e.code === 'security')
    state = fresh()
  })

  await ok('a file appearing during a Manager download is not finished until its queue completes', async () => {
    state.modelFiles = ['styles/test.safetensors']
    state.processingPolls = 2
    const listen = () => ({ done: new Promise(() => {}), close() {} })
    const result = await installModelRemote(comfy, { filename: 'test.safetensors' }, { folderKey: 'loras', listen, every: 5, timeoutMs: 500 })
    assert.equal(result.verified, true)
    assert.ok(state.calls.filter((c) => c === 'GET /manager/queue/status').length >= 3)
    state = fresh()
  })

  // ---------- Task 1: info and the check ----------
  await ok('managerInfo reads Manager’s version and update policy', async () => {
    assert.deepEqual(await managerInfo(comfy), { present: true, version: 'V3.42', policy: 'stable-comfyui' })
    state.version = null
    assert.deepEqual(await managerInfo(comfy), { present: false, version: null, policy: null })
    state = fresh()
  })

  await ok('latestStable picks the highest vX.Y.Z, not nightly', () => {
    assert.equal(latestStable(['nightly', 'v0.44.1', 'v0.44.10', 'v0.44.2']), 'v0.44.10')
    assert.equal(latestStable(['nightly']), null)
  })

  await ok('checkUpdates on an older Manager (no check_update) fetches, then counts installed packs with updates and compares ComfyUI versions', async () => {
    const r = await checkUpdates(comfy)
    const posts = state.calls.filter((c) => c.startsWith('POST'))
    assert.deepEqual(posts, ['POST /customnode/check_update', 'POST /customnode/fetch_updates'], 'asks for a check, then fetches the old way')
    assert.ok(state.calls.indexOf('POST /customnode/fetch_updates') < state.calls.indexOf('GET /customnode/getlist'), 'the fetch comes before reading the list')
    assert.equal(r.packs.installed, 3)
    assert.deepEqual(r.packs.withUpdates.map((p) => p.id), ['a', 'comfyui-manager'])
    assert.deepEqual(r.comfyui, { current: 'v0.44.1', latest: 'v0.44.2', behind: true })
    assert.equal(r.manager.version, 'V3.42')
    assert.equal(r.desktop, false)
    state.versions = { versions: ['nightly', 'v0.44.2'], current: 'nightly' }
    assert.equal((await checkUpdates(comfy)).comfyui.behind, false, 'a nightly ComfyUI is not behind a tag')
    state = fresh()
  })

  // ---------- GitHub #85: newer Manager answers fetch_updates with 410 and checks through check_update ----------
  const newManager = () => {
    state = fresh()
    state.manager = 'new'
    state.version = 'V3.44'
    state.packs = newManagerPacks()
    state.checkUpdatable = ['ComfyUI-Gamma', 'n', 'c-not-installed-anymore']
  }
  const noDash = (e) => !/[—–]/.test(e.message)

  await ok('#85: a newer Manager is asked for a check, and its git packs with updates join the registry ones', async () => {
    newManager()
    const r = await checkUpdates(comfy)
    assert.ok(!state.calls.includes('POST /customnode/fetch_updates'), 'never the 410 route')
    const body = state.bodies['POST /customnode/check_update']
    assert.equal(body.mode, 'cache')
    assert.match(body.ui_id, /^iv-studio-check-[0-9a-f-]{36}$/)
    const at = (c) => state.calls.indexOf(c)
    assert.ok(at('WS /ws') < at('POST /customnode/check_update'), 'listens before asking, so a quick check’s result isn’t missed')
    assert.ok(at('POST /customnode/check_update') < at('GET /customnode/getlist'), 'reads the list once the check is done')
    assert.equal(r.packs.installed, 5)
    assert.deepEqual(r.packs.withUpdates, [
      { id: 'a', title: 'Alpha Pack' }, // registry: getlist's update-state
      { id: 'ComfyUI-Gamma', title: 'Gamma Git Pack' }, // git, unknown to the registry: from the check, named by its key
      { id: 'n', title: 'Nightly Pack' } // registry pack at nightly: from the check
    ])
    assert.deepEqual(r.comfyui, { current: 'v0.44.1', latest: 'v0.44.2', behind: true })
  })

  await ok('#85: a check that finds nothing leaves only the registry packs', async () => {
    newManager()
    state.checkUpdatable = []
    assert.deepEqual((await checkUpdates(comfy)).packs.withUpdates.map((p) => p.id), ['a'])
  })

  await ok('#85: the end of an earlier check that doesn’t name ours is not our answer', async () => {
    newManager()
    state.check = 'earlier'
    state.checkUpdatable = ['d']
    assert.deepEqual((await checkUpdates(comfy)).packs.withUpdates.map((p) => p.id), ['a', 'd'], 'the earlier check’s list (a) is ignored, ours (d) used')
  })

  await ok('#85: a check_update route that refuses POST (405) is an older Manager too', async () => {
    state = fresh()
    state.manager = 'old405'
    const r = await checkUpdates(comfy)
    assert.ok(state.calls.includes('POST /customnode/fetch_updates'))
    assert.deepEqual(r.packs.withUpdates.map((p) => p.id), ['a', 'comfyui-manager'])
  })

  await ok('#85: a check that fails (updatable null) says so in plain words', async () => {
    newManager()
    state.check = 'failed'
    await assert.rejects(checkUpdates(comfy), (e) => e.code === 'check' && /update check failed\. ComfyUI’s console window says why/.test(e.message) && noDash(e))
    assert.ok(!state.calls.includes('GET /customnode/getlist'))
  })

  await ok('#85: a check that never ends times out in plain words', async () => {
    newManager()
    state.check = 'silent'
    await assert.rejects(checkUpdates(comfy, { checkTimeoutMs: 300 }), (e) => e.code === 'check' && /didn’t finish within 0 seconds|didn’t finish within \d+ seconds/.test(e.message) && noDash(e))
  })

  await ok('#85: losing the connection to ComfyUI during the check says so', async () => {
    newManager()
    state.check = 'drop'
    await assert.rejects(checkUpdates(comfy, { checkTimeoutMs: 5000 }), (e) => e.code === 'check' && /lost its connection to ComfyUI/.test(e.message) && noDash(e))
  })

  await ok('#85: no websocket at all: a newer Manager’s check can’t be heard, an older Manager still works', async () => {
    newManager()
    state.noSocket = true
    await assert.rejects(checkUpdates(comfy), (e) => e.code === 'check' && /couldn’t connect to ComfyUI/.test(e.message) && noDash(e))
    state = fresh()
    state.noSocket = true
    assert.deepEqual((await checkUpdates(comfy)).packs.withUpdates.map((p) => p.id), ['a', 'comfyui-manager'])
    state = fresh()
  })

  await ok('checkUpdates without Manager says so', async () => {
    state.version = null
    await assert.rejects(checkUpdates(comfy), (e) => e.code === 'missing')
    state = fresh()
  })

  await ok('a Manager security level that blocks updates is a security error', async () => {
    state.security = 'high'
    await assert.rejects(managerReq(comfy, '/manager/queue/update_all', { method: 'POST', json: {} }), (e) => e.code === 'security' && /security_level = normal/.test(e.message))
    state = fresh()
  })

  // ---------- Task 2: the update ----------
  await ok('update: snapshot, then reset, update all, update ComfyUI, start; per-pack results', async () => {
    state.processingPolls = 2
    const seen = []
    const r = await update(comfy, { onProgress: (u) => seen.push(u.phase), listen: finished({ a: 'success', b: 'skip', comfyui: 'success-stable-v0.44.2', bad: 'git pull failed' }), every: 10 })
    const order = ['POST /snapshot/save', 'POST /manager/queue/reset', 'POST /manager/queue/update_all', 'POST /manager/queue/update_comfyui', 'POST /manager/queue/start']
    const at = order.map((c) => state.calls.indexOf(c))
    assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `call order: ${state.calls.join(', ')}`)
    assert.equal(r.snapshot, '2026-11-06_12-00-00_snapshot')
    const by = Object.fromEntries(r.results.map((x) => [x.pack, x]))
    assert.deepEqual(by.bad, { pack: 'bad', ok: false, status: 'failed', message: 'git pull failed' })
    assert.equal(by.a.status, 'updated')
    assert.equal(by.b.status, 'current')
    assert.equal(by.comfyui.status, 'updated')
    assert.equal(seen[0], 'snapshot')
    assert.ok(seen.includes('updating'))
    state = fresh()
  })

  await ok('update under ComfyUI Desktop updates the nodes only', async () => {
    await update(comfy, { desktop: true, listen: finished({}), every: 10 })
    assert.ok(!state.calls.includes('POST /manager/queue/update_comfyui'))
    state = fresh()
  })

  await ok('update refuses while ComfyUI renders, before saving anything', async () => {
    state.comfyQueue.queue_pending = [[1, 'p1', {}, {}, []]]
    await assert.rejects(update(comfy, { listen: finished({}), every: 10 }), (e) => e.code === 'rendering')
    assert.ok(!state.calls.includes('POST /snapshot/save'))
    state = fresh()
  })

  await ok('update refuses while Manager is busy', async () => {
    state.managerBusy = true
    await assert.rejects(ensureIdle(comfy), (e) => e.code === 'busy')
    state = fresh()
  })

  await ok('saveSnapshot names the snapshot Manager just saved', async () => {
    assert.equal(await saveSnapshot(comfy), '2026-11-06_12-00-00_snapshot')
    state = fresh()
  })

  // ---------- Task 3: restart, record, undo ----------
  await ok('restart: Manager restarts ComfyUI, IV Studio waits for it to go down and come back', async () => {
    let answers = [true, false]
    const r = await restart(comfy, { up: async () => answers.shift() ?? false, wait: async () => ({ seconds: 1 }), every: 5 })
    assert.ok(state.calls.includes('POST /manager/reboot'))
    assert.equal(r.version, '0.44.2')
    state = fresh()
  })

  await ok('restart that never goes down is an error', async () => {
    await assert.rejects(restart(comfy, { up: async () => true, wait: async () => ({}), downTimeoutMs: 50, every: 5 }), /didn’t restart/)
    state = fresh()
  })

  await ok('the last-update record and the snapshot copy', () => {
    const data = tmp()
    const root = tmp()
    const name = '2026-11-06_12-00-00_snapshot'
    fs.mkdirSync(path.join(root, 'user', '__manager', 'snapshots'), { recursive: true })
    fs.writeFileSync(path.join(root, 'user', '__manager', 'snapshots', `${name}.json`), '{"comfyui":"abc"}')
    const copy = copySnapshot(data, root, name)
    assert.equal(fs.readFileSync(copy, 'utf8'), '{"comfyui":"abc"}')
    assert.equal(copySnapshot(data, root, 'missing'), null)
    assert.equal(readRecord(data), null)
    writeRecord(data, { snapshot: name, snapshotCopy: copy })
    assert.equal(readRecord(data).snapshot, name)
  })

  await ok('undo with ComfyUI up asks Manager to restore the snapshot', async () => {
    const r = await undo(comfy, { snapshot: 'snap1', snapshotCopy: null }, { comfyRoot: tmp(), up: async () => true })
    assert.deepEqual(r, { via: 'api' })
    assert.deepEqual(state.bodies['POST /snapshot/restore'], { target: 'snap1' })
    state = fresh()
  })

  await ok('undo with ComfyUI down puts the snapshot where Manager restores it at startup', async () => {
    const data = tmp()
    const root = tmp()
    fs.mkdirSync(path.join(root, 'user', '__manager'), { recursive: true })
    const copy = path.join(data, 'snap1.json')
    fs.writeFileSync(copy, '{"comfyui":"old"}')
    const r = await undo(comfy, { snapshot: 'snap1', snapshotCopy: copy }, { comfyRoot: root, up: async () => false })
    assert.deepEqual(r, { via: 'file' })
    assert.equal(fs.readFileSync(path.join(root, 'user', '__manager', 'startup-scripts', 'restore-snapshot.json'), 'utf8'), '{"comfyui":"old"}')
    await assert.rejects(undo(comfy, { snapshot: 'snap1', snapshotCopy: copy }, { comfyRoot: tmp(), up: async () => false }), /Start ComfyUI first/)
  })

  await ok('Manager’s answers per pack, as a real ComfyUI gave them on 2026-11-06', () => {
    assert.equal(resultOf('x', 'skip').status, 'current')
    assert.equal(resultOf('comfyui', 'success-stable-v0.44.1').status, 'updated')
    const plain = resultOf('ComfyUI-IV-Studio', 'Path not found: F:\\ComfyUI\\custom_nodes\\ComfyUI-IV-Studio')
    assert.equal(plain.status, 'unmanaged')
    assert.equal(plain.ok, true, 'a plain folder Manager can’t update is not a failure')
    assert.equal(resultOf('y', 'Failed to update').ok, false)
  })

  await ok('Undo switches back on the packs Manager’s restore put in .disabled, and only those', () => {
    const cn = tmp()
    for (const d of ['git-pack', 'ComfyUI-IV-Studio', '__pycache__', '.disabled']) fs.mkdirSync(path.join(cn, d))
    const enabled = packFolders(cn)
    assert.deepEqual(enabled, ['ComfyUI-IV-Studio', 'git-pack'], 'switched-on folders only')
    // Manager's restore moves the plain folder (and a registry pack, as name@version) into .disabled
    fs.renameSync(path.join(cn, 'ComfyUI-IV-Studio'), path.join(cn, '.disabled', 'ComfyUI-IV-Studio'))
    fs.mkdirSync(path.join(cn, '.disabled', 'reg-pack@1_2_3'))
    fs.mkdirSync(path.join(cn, '.disabled', 'switched-off-by-me'))
    fs.mkdirSync(path.join(cn, '.disabled', 'git-pack'))
    const moved = reenable(cn, [...enabled, 'reg-pack'])
    assert.deepEqual(moved.sort(), ['ComfyUI-IV-Studio', 'reg-pack'])
    assert.ok(fs.existsSync(path.join(cn, 'ComfyUI-IV-Studio')) && fs.existsSync(path.join(cn, 'reg-pack')))
    assert.ok(fs.existsSync(path.join(cn, '.disabled', 'switched-off-by-me')), 'a pack that was off before stays off')
    assert.ok(fs.existsSync(path.join(cn, '.disabled', 'git-pack')), 'a name already in custom_nodes is not overwritten')
    assert.deepEqual(reenable(tmp(), ['x']), [], 'no .disabled folder: nothing to do')
  })

  await ok('undo without an update to undo', async () => {
    await assert.rejects(undo(comfy, null, { comfyRoot: tmp() }), /no update to undo/)
  })

  // ---------- Task 4: studio refuses a ComfyUI that isn't on this PC ----------
  await ok('Studio: updates run on this PC’s ComfyUI only', async () => {
    const studio = new Studio({ dataDir: tmp(), resourcesDir: path.resolve('resources'), comfyUrl: 'http://127.0.0.1:8188', comfyToken: 'x' })
    for (const fn of ['comfyUpdates', 'updateComfy', 'undoComfyUpdate', 'installManager']) await assert.rejects(studio[fn](), /this PC’s ComfyUI only/, fn)
  })
  // ---------- Update all (2026-12-05): Manager's updates, IV Studio's own node packs, one restart ----------
  const IV = 'ComfyUI-IV-Studio'
  const IV_CLASSES = ['IVLatentCache', 'IVShotList', 'IVFreeMemory', 'IVMultishotTake']
  // a Studio on the fake ComfyUI, with a custom_nodes folder of its own and only IV Studio's own pack in its manifest
  // (the others would download from GitHub)
  const studioOnFake = () => {
    const root = tmp()
    const customNodes = path.join(root, 'custom_nodes')
    fs.mkdirSync(path.join(customNodes, 'old-pack'), { recursive: true })
    state = fresh()
    state.customNodes = customNodes
    state.objectInfo = {}
    const studio = new Studio({ dataDir: tmp(), resourcesDir: path.resolve('resources'), comfyUrl: comfy.url })
    studio.manifest = { ...studio.manifest, node_packs: studio.manifest.node_packs.filter((p) => p.dir === IV) }
    return { studio, customNodes }
  }

  await ok('check: IV Studio’s own pack missing, older, current, or marked Not used', async () => {
    const { studio, customNodes } = studioOnFake()
    let r = await studio.comfyUpdates()
    assert.deepEqual(r.ivPacks.map((p) => [p.dir, p.why]), [[IV, 'missing']])
    assert.equal(summarize(r).text, 'ComfyUI v0.44.1 → v0.44.2 and 2 node packs have an update. IV Studio also adds 1 node pack it needs.')
    // an older copy whose nodes all load
    state.objectInfo = Object.fromEntries(IV_CLASSES.map((c) => [c, {}]))
    fs.mkdirSync(path.join(customNodes, IV))
    fs.writeFileSync(path.join(customNodes, IV, 'VERSION'), '3')
    r = await studio.comfyUpdates()
    assert.deepEqual(r.ivPacks.map((p) => p.why), ['older'])
    assert.match(summarize(r).text, /IV Studio also brings its own nodes up to date\.$/)
    // current
    fs.writeFileSync(path.join(customNodes, IV, 'VERSION'), '99')
    assert.deepEqual((await studio.comfyUpdates()).ivPacks, [])
    // Not used on Setup (GitHub #53)
    fs.rmSync(path.join(customNodes, IV), { recursive: true })
    state.objectInfo = {}
    studio.notUsed = () => [`pack:${studio.manifest.node_packs[0].label}`]
    assert.deepEqual((await studio.comfyUpdates()).ivPacks, [])
    // with nothing from Manager either, the summary says so; only IV Studio's packs still count as an update
    state.packs.a['update-state'] = 'false'
    state.packs['comfyui-manager']['update-state'] = 'false'
    state.versions.current = 'v0.44.2'
    assert.equal(summarize(await studio.comfyUpdates()).kind, 'current')
    studio.notUsed = () => []
    const only = summarize(await studio.comfyUpdates())
    assert.equal(only.kind, 'updates')
    assert.equal(only.text, 'IV Studio adds 1 node pack it needs.')
  })

  await ok('Update all: Manager first, then IV Studio’s own pack, then one restart through the app’s Restart ComfyUI', async () => {
    const { studio, customNodes } = studioOnFake()
    state.comfyuiVersion = '0.44.1'
    const steps = []
    const restarts = []
    const rec = await studio.updateComfy({
      onProgress: (p) => steps.push(p.phase),
      restartComfy: async () => {
        restarts.push(state.calls.length)
        state.comfyuiVersion = '0.44.2'
      },
      listen: finished({ comfyui: 'success-stable-v0.44.2', 'Alpha Pack': 'success', 'Beta Pack': 'skip' })
    })
    assert.equal(restarts.length, 1, 'one restart')
    assert.ok(!state.calls.includes('POST /manager/reboot'), 'the app’s restart, not Manager’s')
    assert.ok(fs.existsSync(path.join(customNodes, IV, '__init__.py')), 'IV Studio’s pack is copied in')
    assert.deepEqual(rec.ivPacks.map((r) => [r.status, r.ok]), [['added', true]])
    const at = (p) => steps.indexOf(p)
    assert.ok(at('snapshot') < at('updating') && at('updating') < at('packs') && at('packs') < at('restarting') && at('restarting') < at('done'), steps.join(' '))
    assert.equal(rec.comfyuiBefore, '0.44.1')
    assert.equal(rec.comfyuiAfter, '0.44.2')
    assert.equal(readRecord(studio.dataDir).ivPacks.length, 1, 'the record keeps IV Studio’s packs too')
    assert.ok(readRecord(studio.dataDir).enabledPacks.includes('old-pack'))
    assert.ok(!readRecord(studio.dataDir).enabledPacks.includes(IV), 'a pack Update all added stays out of Undo’s switch-back-on list')
  })

  await ok('Update all: ivPacks false leaves IV Studio’s packs alone', async () => {
    const { studio, customNodes } = studioOnFake()
    const rec = await studio.updateComfy({ ivPacks: false, restartComfy: async () => {}, listen: finished({ comfyui: 'skip' }) })
    assert.deepEqual(rec.ivPacks, [])
    assert.ok(!fs.existsSync(path.join(customNodes, IV)))
  })
  // ---------- #94: ComfyUI-Manager 4 built into ComfyUI ----------
  await ok('Manager 4 (only under /v2/) is found and marked, not taken for a missing Manager (#94)', async () => {
    state = { ...fresh(), v4: true, version: null }
    assert.deepEqual(await managerInfo(comfy), { present: true, v4: true, version: 'V4.6', policy: 'stable-comfyui' })
    // Manager 3 is still asked first
    state = fresh()
    assert.deepEqual(await managerInfo(comfy), { present: true, version: 'V3.42', policy: 'stable-comfyui' })
    assert.equal(state.calls.filter((c) => c.includes('/v2/')).length, 0)
  })
  await ok('Manager 4: the check says so plainly and offers no install; the update changes nothing', async () => {
    state = { ...fresh(), v4: true, version: null }
    const info = await checkUpdates(comfy, { listen: () => ({ done: new Promise(() => {}), close() {} }) })
    assert.equal(info.manager.v4, true)
    const sum = summarize(info)
    assert.equal(sum.reason, 'manager4')
    assert.match(sum.text, /ComfyUI-Manager V4\.6 built in/)
    assert.doesNotMatch(sum.text, /Install ComfyUI-Manager/)
    assert.ok(!state.calls.some((c) => /getlist|check_update|fetch_updates|comfyui_versions/.test(c)))
    state.calls = []
    await assert.rejects(update(comfy, { listen: finished({}) }), (err) => err.code === 'v4' && /Manager button in ComfyUI itself/.test(err.message))
    assert.ok(!state.calls.some((c) => /snapshot|queue/.test(c)), state.calls.join(', '))
  })
  await ok('Manager 4: Install ComfyUI-Manager adds no Manager 3 folder it would switch off (#94)', async () => {
    const customNodes = tmp()
    state = { ...fresh(), v4: true, version: null, customNodes }
    const studio = new Studio({ dataDir: tmp(), resourcesDir: path.resolve('resources'), comfyUrl: comfy.url })
    const r = await studio.installManager({ folder: path.dirname(customNodes) })
    assert.equal(r.v4, true)
    assert.equal(r.restart, false)
    assert.equal(r.results[0].status, 'present')
    assert.deepEqual(fs.readdirSync(customNodes), [])
  })
} finally {
  server.close()
}
console.log(`\n${n} checks passed`)
