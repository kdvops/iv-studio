// Updating the person's own ComfyUI from IV Studio: every custom node pack (ComfyUI-Manager included) to its newest
// version and ComfyUI to its newest stable release, then a restart, with a snapshot first so Undo can put it back.
// It drives ComfyUI-Manager's own HTTP API (the same calls as Manager's buttons) rather than running git or pip
// itself: Manager already knows git packs from registry packs, pip, and what a Desktop install can't do.
// Every dependency comes in as an argument (the Comfy client, the up/wait checks, the websocket listener, folders),
// so test/comfy-updates.mjs runs it all against a fake Manager.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { comfyUp, waitUp } from './comfylauncher.js'

// Installed when Manager is missing. Pinned by commit: the Comfy Registry's newest ComfyUI-Manager is 3.0.1 (2024).
export const MANAGER_PACK = {
  label: 'ComfyUI-Manager',
  dir: 'ComfyUI-Manager',
  url: 'https://github.com/Comfy-Org/ComfyUI-Manager',
  git: 'https://github.com/Comfy-Org/ComfyUI-Manager',
  commit: '4c50a2bc8b9e684d8a85930567957470b952bebe', // V3.42
  for: 'Updates'
}

const MESSAGES = {
  security: 'ComfyUI-Manager’s security level blocks updates. Set security_level = normal in ComfyUI’s user/__manager/config.ini, then restart ComfyUI.',
  busy: 'ComfyUI-Manager is already working on something. Try again when it’s done.',
  rendering: 'ComfyUI is rendering or has jobs queued. Update when it’s done.',
  down: 'ComfyUI isn’t running.',
  v4: 'This ComfyUI has ComfyUI-Manager 4 built in, which IV Studio can’t drive yet. Update ComfyUI and your node packs from the Manager button in ComfyUI itself.'
}
const fail = (code, message = MESSAGES[code]) => Object.assign(new Error(message), { code })

// One call to Manager (or ComfyUI). Manager answers some routes with plain text, which Comfy.req can't read.
export async function managerReq(comfy, route, { method = 'GET', json, timeout = 15000, text = false } = {}) {
  let res
  try {
    res = await fetch(comfy.url + route, {
      method,
      signal: AbortSignal.timeout(timeout),
      headers: comfy.headers(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      body: json !== undefined ? JSON.stringify(json) : undefined
    })
  } catch (err) {
    if (err.name === 'TimeoutError') throw fail('http', `ComfyUI-Manager did not answer ${route} within ${timeout / 1000} s`)
    if (err.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(err.message)) throw fail('down')
    throw err
  }
  const body = await res.text()
  const status = res.status
  if (status === 403) throw fail('security')
  if (status === 401) throw fail('busy')
  if (status === 404) throw Object.assign(fail('missing', 'ComfyUI-Manager isn’t installed in this ComfyUI.'), { status })
  if (!res.ok) throw Object.assign(fail('http', `ComfyUI-Manager ${route} ${status}: ${body.slice(0, 300)}`), { status })
  if (text) return body
  return body ? JSON.parse(body) : {}
}

// Is Manager there, which version, and does it update ComfyUI to stable releases or nightly?
// ComfyUI-Manager 4 (the comfyui-manager Python package: the ComfyUI desktop app, and ComfyUI started with
// --enable-manager) answers only under /v2/ and switches off any custom_nodes/ComfyUI-Manager, so it's found there and
// marked v4: IV Studio's updates speak Manager 3's routes, and installing Manager 3 beside it would never take (#94).
export async function managerInfo(comfy) {
  try {
    const version = (await managerReq(comfy, '/manager/version', { text: true })).trim()
    const policy = (await managerReq(comfy, '/manager/policy/update', { text: true }).catch(() => '')).trim() || null
    return { present: true, version, policy }
  } catch (err) {
    if (err.code !== 'missing') throw err
  }
  try {
    const version = (await managerReq(comfy, '/v2/manager/version', { text: true })).trim()
    const policy = (await managerReq(comfy, '/v2/manager/policy/update', { text: true }).catch(() => '')).trim() || null
    return { present: true, v4: true, version, policy }
  } catch (err) {
    if (err.code === 'missing') return { present: false, version: null, policy: null }
    throw err
  }
}

const semver = (t) => t.match(/^v(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number)
export function latestStable(versions) {
  const tags = (versions || []).filter(semver)
  tags.sort((a, b) => {
    const [x, y] = [semver(a), semver(b)]
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
  })
  return tags[0] || null
}

// Newer Manager (its main branch since 2026-11-24, Comfy-Org/ComfyUI-Manager#3588) checks in the background:
// POST /customnode/check_update { mode, ui_id } answers {} at once, then every ComfyUI websocket client hears
// 'cm-check-update' { status: 'in_progress', done_count, total_count } while it fetches and
// { status: 'done', updatable, ui_ids } at the end. updatable lists the git packs (nightly or unknown version) whose
// remote has new commits, or is null when the check failed; ui_ids names the requests the check answers, so a check
// that was already running when ours was asked for (and ends without our id) is not ours.
// listenCheckDone opens the socket; open settles once it's connected (false if it couldn't), done gives updatable.
export function listenCheckDone(comfy, uiId, { clientId = uiId } = {}) {
  let ws
  let settled = false
  let resolveOpen
  let resolveDone
  let rejectDone
  const open = new Promise((r) => (resolveOpen = r))
  const done = new Promise((res, rej) => ((resolveDone = res), (rejectDone = rej)))
  done.catch(() => {}) // a check that ends early (old Manager) never waits on it
  const end = (fn, v) => {
    if (settled) return
    settled = true
    fn(v)
  }
  try {
    ws = new WebSocket(`${comfy.url.replace(/^http/, 'ws')}/ws?clientId=${encodeURIComponent(clientId)}`)
    ws.onopen = () => resolveOpen(true)
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return
      let msg
      try {
        msg = JSON.parse(ev.data)
      } catch {
        return
      }
      if (msg.type !== 'cm-check-update' || msg.data?.status !== 'done' || !msg.data.ui_ids?.includes(uiId)) return
      if (Array.isArray(msg.data.updatable)) end(resolveDone, msg.data.updatable)
      else end(rejectDone, fail('check', CHECK_MESSAGES.failed))
    }
    ws.onerror = () => resolveOpen(false)
    ws.onclose = () => {
      resolveOpen(false)
      end(rejectDone, fail('check', CHECK_MESSAGES.lost))
    }
  } catch {
    resolveOpen(false)
  }
  return {
    open,
    done,
    close: () => {
      settled = true
      try {
        ws?.close()
      } catch {}
    }
  }
}

const CHECK_MESSAGES = {
  failed: 'ComfyUI-Manager’s update check failed. ComfyUI’s console window says why. Try again in a minute.',
  lost: 'IV Studio lost its connection to ComfyUI while ComfyUI-Manager was checking for updates. Make sure ComfyUI is still running, then try again.',
  noSocket: 'IV Studio couldn’t connect to ComfyUI to hear the result of ComfyUI-Manager’s update check. Make sure ComfyUI is running, then try again.',
  timeout: (ms) => `ComfyUI-Manager’s update check didn’t finish within ${ms < 120000 ? `${Math.round(ms / 1000)} seconds` : `${Math.round(ms / 60000)} minutes`}. It may still be fetching your node packs, so try again when ComfyUI’s console goes quiet.`
}

// Asks newer Manager for a check and waits for its result: the keys of the git packs with updates. null means this
// Manager has no check_update (older than #3588), so the caller fetches the old way.
export async function askForCheck(comfy, { listen = listenCheckDone, timeoutMs = 10 * 60 * 1000 } = {}) {
  const uiId = `iv-studio-check-${randomUUID()}`
  const listener = listen(comfy, uiId)
  try {
    let openTimer
    const connected = await Promise.race([listener.open, new Promise((r) => (openTimer = setTimeout(() => r(false), 10000)))])
    clearTimeout(openTimer)
    try {
      await managerReq(comfy, '/customnode/check_update', { method: 'POST', json: { mode: 'cache', ui_id: uiId } })
    } catch (err) {
      if (err.status === 404 || err.status === 405) return null
      throw err
    }
    if (!connected) throw fail('check', CHECK_MESSAGES.noSocket)
    let timer
    const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(fail('check', CHECK_MESSAGES.timeout(timeoutMs))), timeoutMs)))
    try {
      return await Promise.race([listener.done, timeout])
    } finally {
      clearTimeout(timer)
    }
  } finally {
    listener.close()
  }
}

// What would change: ComfyUI's version against its newest stable tag, and the installed packs with an update.
// Manager fetches every git pack's remote (no pull) first, which takes a while with many git packs. Newer Manager does
// that in the check above, and getlist's update-state then covers registry packs only (their newest version against
// the installed one), so the git packs the check found are added to it, as Manager's own Custom Nodes Manager does.
// Older Manager does it in fetch_updates, and getlist's update-state covers both.
export async function checkUpdates(comfy, { desktop = false, listen = listenCheckDone, checkTimeoutMs } = {}) {
  const manager = await managerInfo(comfy)
  if (!manager.present) throw fail('missing', 'ComfyUI-Manager isn’t installed in this ComfyUI.')
  if (manager.v4) return { manager, desktop }
  const gitUpdates = await askForCheck(comfy, { listen, ...(checkTimeoutMs ? { timeoutMs: checkTimeoutMs } : {}) })
  if (gitUpdates === null) await managerReq(comfy, '/customnode/fetch_updates', { method: 'POST', json: { mode: 'cache' }, timeout: 300000 })
  const list = await managerReq(comfy, '/customnode/getlist?mode=cache&skip_update=true', { timeout: 120000 })
  // a git pack the registry doesn't know has no id of its own in the list, only its key (its repository's name)
  const packs = Object.entries(list.node_packs || {}).map(([key, p]) => ({ ...p, id: p.id || key, key }))
  const found = new Set((gitUpdates || []).map((k) => String(k).toLowerCase()))
  for (const p of packs) if (found.has(p.key.toLowerCase())) p['update-state'] = 'true'
  const installed = packs.filter((p) => p.state === 'enabled')
  const withUpdates = installed.filter((p) => p['update-state'] === 'true').map((p) => ({ id: p.id, title: p.title || p.id })).sort((a, b) => a.title.localeCompare(b.title))
  const v = await managerReq(comfy, '/comfyui_manager/comfyui_versions', { timeout: 60000 })
  const latest = latestStable(v.versions)
  return {
    manager,
    comfyui: { current: v.current || null, latest, behind: !!latest && !!v.current && v.current !== 'nightly' && v.current !== latest },
    packs: { installed: installed.length, withUpdates },
    desktop
  }
}

// Nothing may be rendering or queued on ComfyUI, and Manager's own queue must be idle.
export async function ensureIdle(comfy) {
  const q = await managerReq(comfy, '/queue')
  if (q.queue_running?.length || q.queue_pending?.length) throw fail('rendering')
  const s = await managerReq(comfy, '/manager/queue/status')
  if (s.is_processing) throw fail('busy')
}

// Saves a Manager snapshot (ComfyUI's commit and every pack's version) and returns its name.
export async function saveSnapshot(comfy) {
  const before = new Set((await managerReq(comfy, '/snapshot/getlist')).items || [])
  await managerReq(comfy, '/snapshot/save', { method: 'POST', json: {} })
  const name = ((await managerReq(comfy, '/snapshot/getlist')).items || []).find((s) => !before.has(s))
  if (!name) throw fail('http', 'ComfyUI-Manager didn’t save a snapshot.')
  return name
}

// Manager reports each pack's result once, in a websocket message to every client, then forgets it.
export function listenQueueDone(comfy, { clientId = 'iv-studio-updates' } = {}) {
  let ws
  let resolveDone
  const done = new Promise((r) => (resolveDone = r))
  try {
    ws = new WebSocket(`${comfy.url.replace(/^http/, 'ws')}/ws?clientId=${clientId}`)
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return
      try {
        const msg = JSON.parse(ev.data)
        if (msg.type === 'cm-queue-status' && msg.data?.status === 'done') resolveDone(msg.data)
      } catch {}
    }
    ws.onerror = () => {}
  } catch {}
  return { done, close: () => ws?.close() }
}

// What Manager said about one pack: 'skip' (already current), 'success' or 'success-stable-v0.44.1' (updated, or
// ComfyUI at that release), 'Path not found: …' (a plain folder with no git or registry source, which Manager can't
// update, such as IV Studio's own pack), or an error.
export function resultOf(pack, msg) {
  const m = String(msg ?? 'unknown')
  if (m === 'skip') return { pack, ok: true, status: 'current', message: null }
  if (m.startsWith('success')) return { pack, ok: true, status: 'updated', message: m === 'success' ? null : m }
  if (/^Path not found/i.test(m)) return { pack, ok: true, status: 'unmanaged', message: 'Not a git or Comfy Registry pack, so ComfyUI-Manager leaves it as it is.' }
  return { pack, ok: false, status: 'failed', message: m }
}

// Snapshot, then every pack and ComfyUI through Manager's queue. onProgress: { phase, done, total }.
// Returns { snapshot, results: [{ pack, ok, message }] }. ComfyUI loads the new versions when it restarts.
export async function update(comfy, { desktop = false, onProgress = () => {}, listen = listenQueueDone, every = 2000, timeoutMs = 60 * 60 * 1000 } = {}) {
  if ((await managerInfo(comfy)).v4) throw fail('v4')
  await ensureIdle(comfy)
  onProgress({ phase: 'snapshot' })
  const snapshot = await saveSnapshot(comfy)
  const listener = listen(comfy)
  try {
    await managerReq(comfy, '/manager/queue/reset', { method: 'POST', json: {} })
    await managerReq(comfy, '/manager/queue/update_all', { method: 'POST', json: { mode: 'cache' }, timeout: 120000 })
    if (!desktop) await managerReq(comfy, '/manager/queue/update_comfyui', { method: 'POST', json: {} })
    await managerReq(comfy, '/manager/queue/start', { method: 'POST', json: {} })
    let report = null
    listener.done.then((r) => (report = r))
    const t0 = Date.now()
    for (;;) {
      const s = await managerReq(comfy, '/manager/queue/status')
      onProgress({ phase: 'updating', done: s.done_count, total: s.total_count })
      if (!s.is_processing) {
        // the final message can trail the queue going idle by a moment
        report ||= await Promise.race([listener.done, new Promise((r) => setTimeout(() => r(null), 10000))])
        break
      }
      if (Date.now() - t0 > timeoutMs) throw fail('http', 'ComfyUI-Manager didn’t finish within an hour.')
      await new Promise((r) => setTimeout(r, every))
    }
    const results = Object.entries(report?.nodepack_result || {}).map(([pack, v]) => resultOf(pack, v && typeof v === 'object' ? v.msg : v))
    return { snapshot, results, reported: !!report }
  } finally {
    listener.close()
  }
}

// Manager restarts ComfyUI the way it was started (same flags); wait for it to go down, then to answer again.
export async function restart(comfy, { up = comfyUp, wait = waitUp, downTimeoutMs = 60000, every = 1000 } = {}) {
  try {
    await managerReq(comfy, '/manager/reboot', { method: 'POST', json: {}, timeout: 10000 })
  } catch (err) {
    if (err.code === 'security' || err.code === 'missing') throw err // the restart itself drops the connection; that's fine
  }
  const t0 = Date.now()
  while (await up(comfy.url, 2000)) {
    if (Date.now() - t0 > downTimeoutMs) throw fail('http', 'ComfyUI didn’t restart.')
    await new Promise((r) => setTimeout(r, every))
  }
  await wait(comfy.url)
  const stats = await managerReq(comfy, '/system_stats')
  return { version: stats.system?.comfyui_version || null }
}

// ---------- the last update, for Undo ----------
export const recordPath = (dataDir) => path.join(dataDir, 'comfy-updates.json')
export function readRecord(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(recordPath(dataDir), 'utf8'))
  } catch {
    return null
  }
}
export function writeRecord(dataDir, record) {
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(recordPath(dataDir), JSON.stringify(record, null, 2))
}
const managerDir = (comfyRoot) => path.join(comfyRoot, 'user', '__manager')

// IV Studio's own copy of the snapshot, so Undo still works when ComfyUI won't start.
export function copySnapshot(dataDir, comfyRoot, name) {
  const from = path.join(managerDir(comfyRoot), 'snapshots', `${name}.json`)
  if (!fs.existsSync(from)) return null
  const to = path.join(dataDir, 'comfy-snapshots', `${name}.json`)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(from, to)
  return to
}

// The pack folders that are switched on in custom_nodes (Manager keeps switched-off ones in custom_nodes/.disabled).
export function packFolders(customNodes) {
  try {
    return fs.readdirSync(customNodes, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== '__pycache__').map((e) => e.name).sort()
  } catch {
    return []
  }
}

// Manager's snapshot restore switches off every pack its snapshot doesn't track, and a snapshot tracks only git and
// Comfy Registry packs, so a plain folder (IV Studio's own pack among them) lands in .disabled. Undo puts back the
// ones that were on when the snapshot was saved: a folder of that name, or name@version, in .disabled moves back
// unless one of that name is in custom_nodes already. Returns the names moved; ComfyUI loads them when it restarts.
export function reenable(customNodes, names = []) {
  const disabledDir = path.join(customNodes, '.disabled')
  let inside
  try {
    inside = fs.readdirSync(disabledDir)
  } catch {
    return []
  }
  const moved = []
  for (const name of names) {
    if (fs.existsSync(path.join(customNodes, name))) continue
    const hit = inside.find((d) => d === name || d.toLowerCase().startsWith(`${name.toLowerCase()}@`))
    if (!hit) continue
    fs.renameSync(path.join(disabledDir, hit), path.join(customNodes, name))
    moved.push(name)
  }
  return moved
}

// Puts the snapshot back. ComfyUI up: Manager schedules it ('api'; restart next). ComfyUI down: the snapshot goes
// where Manager's restore puts it, startup-scripts/restore-snapshot.json, which Manager applies at the next start
// ('file'; start ComfyUI next).
export async function undo(comfy, record, { comfyRoot, up = comfyUp } = {}) {
  if (!record?.snapshot) throw new Error('There’s no update to undo.')
  if (await up(comfy.url, 2000)) {
    await managerReq(comfy, '/snapshot/restore', { method: 'POST', json: { target: record.snapshot } })
    return { via: 'api' }
  }
  const dir = managerDir(comfyRoot || '')
  if (!comfyRoot || !record.snapshotCopy || !fs.existsSync(record.snapshotCopy) || !fs.existsSync(dir)) throw new Error('Start ComfyUI first, then Undo.')
  fs.mkdirSync(path.join(dir, 'startup-scripts'), { recursive: true })
  fs.copyFileSync(record.snapshotCopy, path.join(dir, 'startup-scripts', 'restore-snapshot.json'))
  return { via: 'file' }
}

// Installs a git node pack on a ComfyUI that isn't on this PC (same LAN): ComfyUI-Manager clones the repository
// there, the same call Manager's own UI makes. Manager clones the default branch — no commit pin, unlike the
// local install path which can check out a pinned commit.
export async function installPackRemote(comfy, { url, timeout = 300000 } = {}) {
  const body = await managerReq(comfy, '/customnode/install/git_url', { method: 'POST', json: { url }, timeout })
  if (body && body.success === false) throw fail('http', body.message || 'ComfyUI-Manager declined the install.')
  return body
}

// Manager's own model list, as kept on that PC: every file it is allowed to download, with 'installed' saying which
// ones are already there. The list doubles as Manager's download whitelist, so a file that isn't in it can't be
// fetched remotely no matter what URL we hold.
export async function catalogModels(comfy, { timeout = 120000 } = {}) {
  const body = await managerReq(comfy, '/externalmodel/getlist?mode=cache', { timeout })
  return body?.models || []
}

// The model folders ComfyUI on that PC really reads, so a downloaded file can be looked for where it landed.
export async function modelFolderKeys(comfy, { timeout = 30000 } = {}) {
  const body = await comfy.req('/models', { timeout }).catch(() => null)
  return Array.isArray(body) ? body : []
}

// Which folder Manager saves each model type in: the same table Manager itself uses. A type missing here goes to
// models/etc, a folder ComfyUI won't list, so callers get null rather than a folder they can't confirm.
export const MANAGER_MODEL_DIR = {
  checkpoints: 'checkpoints',
  checkpoint: 'checkpoints',
  unclip: 'checkpoints',
  text_encoders: 'text_encoders',
  clip: 'text_encoders',
  vae: 'vae',
  lora: 'loras',
  't2i-adapter': 'controlnet',
  't2i-style': 'controlnet',
  controlnet: 'controlnet',
  clip_vision: 'clip_vision',
  gligen: 'gligen',
  upscale: 'upscale_models',
  embedding: 'embeddings',
  embeddings: 'embeddings',
  unet: 'diffusion_models',
  diffusion_model: 'diffusion_models'
}

// The folder one catalog entry lands in, or null when that PC would save it where IV Studio can't check for it.
export function modelFolderKey(item, keys = []) {
  const save = String(item?.save_path ?? 'default')
  if (save !== 'default') {
    if (save.startsWith('custom_nodes') || save.startsWith('/') || save.includes('..') || save.includes('\\')) return null
    const [first] = save.split('/')
    return keys.includes(first) ? first : null
  }
  const dir = MANAGER_MODEL_DIR[String(item?.type ?? '').toLowerCase()]
  return dir && keys.includes(dir) ? dir : null
}

// Is the file already on that PC? ComfyUI lists the names inside one model folder, and answers 404 for a folder it
// doesn't know. Catalog names are bare, ComfyUI's list can carry a subfolder, so both spellings count.
export async function hasModelFile(comfy, folderKey, filename) {
  if (!folderKey || !filename) return false
  const files = await comfy.req(`/models/${encodeURIComponent(folderKey)}`).catch(() => null)
  if (!Array.isArray(files)) return false
  const want = String(filename).replace(/\\/g, '/').toLowerCase()
  const base = want.split('/').pop()
  return files.some((f) => {
    const name = String(f).replace(/\\/g, '/').toLowerCase()
    return name === want || (!want.includes('/') && name.split('/').pop() === base)
  })
}

// Downloads a model on a ComfyUI that isn't on this PC (same LAN): ComfyUI-Manager fetches it there and saves it in
// that ComfyUI's own models folder, so the file never touches this PC. `item` has to be the entry as it came out of
// catalogModels, because Manager won't download anything it can't match against its own list. Manager reports the
// result in a broadcast it sends once and then forgets, so the folder is checked alongside it; `verified` says which
// of the two proved the file is there.
export async function installModelRemote(comfy, item, { filename = item?.filename, folderKey = null, listen = listenQueueDone, every = 3000, timeoutMs = 3 * 60 * 60 * 1000, onProgress = () => {} } = {}) {
  const uiId = `ivstudio-${randomUUID()}`
  const w = listen(comfy, { clientId: uiId })
  let event = null
  let observedWorking = false
  let statusErrors = 0
  w.done.then((msg) => { event = msg }, () => {})
  try {
    await managerReq(comfy, '/manager/queue/install_model', { method: 'POST', json: { ...item, ui_id: uiId }, timeout: 30000 })
    try {
      await managerReq(comfy, '/manager/queue/start', { method: 'POST', json: {}, timeout: 15000 })
    } catch (err) {
      if (err?.code !== 'busy') throw err
    }
    const started = Date.now()
    for (;;) {
      if (event) {
        const msg = String(event.model_result?.[uiId] ?? '')
        if (msg.startsWith('success')) {
          if (folderKey && filename && !(await hasModelFile(comfy, folderKey, filename))) throw fail('http', `ComfyUI-Manager reported success, but ${filename} is not in ComfyUI/models/${folderKey}. Check its download log and model folders.`)
          return { ok: true, message: msg, verified: !!(folderKey && filename) }
        }
        if (event.model_result && uiId in event.model_result) throw fail('http', `ComfyUI-Manager couldn’t download it on that PC: ${msg || 'no reason given'}`)
        event = null // a run of somebody else's queue finishing: ours hasn't been reported yet
      }
      const left = timeoutMs - (Date.now() - started)
      if (left <= 0) throw fail('http', `After ${Math.round(timeoutMs / 60000)} minutes the file still isn’t in that PC’s ComfyUI/models/${folderKey || 'etc'} folder. ComfyUI-Manager may still be downloading it — look at its terminal on that PC.`)
      let status
      try {
        status = await managerReq(comfy, '/manager/queue/status')
        statusErrors = 0
      } catch (err) {
        if (++statusErrors >= 3) throw err
      }
      if (status?.is_processing) observedWorking = true
      if (status && observedWorking && !status.is_processing && status.total_count > 0 && status.done_count >= status.total_count && folderKey && filename && await hasModelFile(comfy, folderKey, filename)) return { ok: true, message: 'success', verified: true }
      onProgress({ phase: 'downloading', done: status?.done_count, total: status?.total_count, working: !!status?.is_processing })
      await new Promise((resolve) => setTimeout(resolve, Math.min(every, left)))
    }
  } finally {
    w.close()
  }
}
