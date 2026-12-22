// The RunPod cloud studio fixes for GitHub #109, #110, #111 and #113, without RunPod and without a GPU.
//   #109 Test checkpoints / Choose one with renders on the cloud and no ComfyUI on this PC: the real runpod_train.py
//        (serve mode, run here) lists and serves the run's checkpoints, they're saved in this PC's LoRA folders with
//        forward-slash names, the test grid goes to the cloud render, and adopting puts the file in the cloud storage
//        (only when a GPU is already up) and stores the name with forward slashes. Rendering here is unchanged.
//   #110 a full volume: the client's plain words (507, a boot that stopped, a download that stopped), the size on the
//        first chunk; the pods' side (gate.py and runpod_train.py on ENOSPC/EDQUOT) runs in test/cloud_issues_test.py.
//   #111 the saved model lists are asked for again from a running GPU (another pod, after an upload, when old, or
//        Check again), never by starting one; LoRAs IV Studio put in the cloud storage count even when the saved
//        lists lack them; a refreshed listing drops files deleted there.
//   #113 the cards that said "Free · this PC" say where a render really runs.
//   node test/cloud-issues.mjs [python]
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DISK_FULL, diskFullWords, RunPod, uploadError } from '../src/service/runpod.js'
import { CloudPrep, INFO_TTL, volumeNames, withListing } from '../src/service/cloudprep.js'
import { Trainings } from '../src/service/training.js'
import { refmodChip, renderPlace } from '../src/renderer/src/renderPlace.js'

const ROOT = path.resolve('.')
const RES = path.join(ROOT, 'resources')
const PY = process.argv[2] || (process.platform === 'win32' ? 'python' : 'python3')
let pass = 0
let fail = 0
const ok = (cond, what) => {
  if (cond) (pass++, console.log(`  ok   ${what}`))
  else (fail++, console.log(`  FAIL ${what}`))
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const longDash = (s) => /[–—]/.test(String(s))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-cloud-issues-'))
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')

// ---------- #113: where a render runs ----------
function placeTests() {
  console.log('#113 where a free render runs')
  const local = renderPlace({ target: 'local' })
  ok(local.free && local.label === 'Free · this PC', 'rendering on this PC: Free · this PC')
  ok(renderPlace(null).label === 'Free · this PC', 'before the settings arrive: this PC')
  for (const p of ['runpod', 'modal', undefined]) {
    const c = renderPlace({ target: 'cloud', cloudProvider: p })
    ok(!c.free && !/free/i.test(c.label) && /by the second/.test(c.label) && /billed by the second/.test(c.title) && c.title.includes(p === 'runpod' ? 'RunPod' : 'Modal'), `own cloud (${p || 'default Modal'}): ${c.label}, never Free`)
  }
  const cc = renderPlace({ target: 'cloud', cloudProvider: 'comfycloud' })
  ok(!cc.free && cc.label === 'Comfy Cloud · per run', 'Comfy Cloud: per run')
  ok(refmodChip({ target: 'local' }) === 'Free on your PC' && refmodChip({ target: 'cloud', cloudProvider: 'runpod' }) === 'On your cloud GPU', 'Make a RefMod: free on this PC, else on your cloud GPU')
  for (const s of [local, renderPlace({ target: 'cloud', cloudProvider: 'runpod' }), cc]) ok(!longDash(s.label + s.title), `no long dash: ${s.title}`)
  const pj = read('src/renderer/src/components/Projects.jsx')
  const mv = read('src/renderer/src/components/MusicVideo.jsx')
  const ch = read('src/renderer/src/components/Characters.jsx')
  ok(!pj.includes("'Free · this PC'") && pj.includes('place.label') && pj.includes('useRenderPlace()'), 'the film shot pop-up card uses it')
  ok(!mv.includes("'Free · this PC'") && mv.includes('place.label') && mv.includes('useRenderPlace()'), 'the music video scene card uses it')
  ok(ch.includes('refmodChip(renderSettings)') && /pcCanTrain \? 'Free on your PC, or \$3 to \$4 in the cloud'/.test(ch), 'Characters: the RefMod chip follows the render target; the training chip stays (training on this PC is free)')
  ok(read('src/renderer/src/components/Cloud.jsx').includes("await window.ivstudio.cloud.use(target)\n      // cards") || /cloud\.use\(target\)[\s\S]{0,200}iv:cloud-changed/.test(read('src/renderer/src/components/Cloud.jsx')), 'switching on the Cloud page tells the cards')
}

// ---------- #110: a full volume, the app's side ----------
async function diskTests() {
  console.log('#110 a full cloud volume (the app)')
  const w = diskFullWords({ file: 'nina.safetensors', sizeGb: 100 })
  ok(w.includes('(100 GB)') && w.includes('nina.safetensors') && /bigger/.test(w) && /shut down the cloud GPU/.test(w) && !longDash(w), `plain words with the size: ${w}`)
  ok(DISK_FULL.test('OSError: [Errno 122] Disk quota exceeded') && DISK_FULL.test('No space left on device') && !DISK_FULL.test('CUDA out of memory'), 'the disk-full words are recognised, other errors are not')

  const file = path.join(tmp, 'nina.safetensors')
  fs.writeFileSync(file, Buffer.alloc(1000, 7))
  const urls = []
  const answer = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  let reply = () => answer(507, { error: 'Your cloud storage is full: the models volume has no room left.', disk: 'full', freeGb: 0, totalGb: 100 })
  const rp = new RunPod({ resourcesDir: RES, key: () => 'unused', fetchImpl: async (url) => (urls.push(String(url)), reply(String(url))) })
  const e1 = await rp.uploadModel('http://pod', 'tok', file, 'loras/MiniMax H3/nina/nina.safetensors').catch((e) => e)
  ok(e1.code === 'disk_full' && e1.status === 507 && e1.totalGb === 100 && /full/.test(e1.message) && !/\(507\)/.test(e1.message), `the gate's 507 is an error with plain words: ${e1.message}`)
  ok(urls[0].includes('offset=0') && urls[0].includes('&size=1000'), 'the first chunk says the whole size')
  reply = () => answer(500, 'OSError: [Errno 28] No space left on device')
  const e2 = await rp.uploadModel('http://pod', 'tok', file, 'loras/x.safetensors').catch((e) => e)
  ok(e2.code === 'disk_full' && e2.message.includes('nina.safetensors') && !/Errno/.test(e2.message), 'an older pod’s bare 500 with the disk error says the same')
  reply = () => answer(403, 'nope')
  const e3 = await rp.uploadModel('http://pod', 'tok', file, 'loras/x.safetensors').catch((e) => e)
  ok(!e3.code && /failed \(403\): nope/.test(e3.message), 'any other refusal keeps its status and text')
  reply = () => answer(507, { error: 'Your training storage is full: the training volume has no room left.', disk: 'full' })
  const e4 = await uploadError(await reply(), 'Uploading', 'still.png')
  ok(e4.code === 'disk_full' && /training volume/.test(e4.message), 'the pod’s own words are kept when it names its volume')

  reply = () => answer(200, { gate: 'ok', stage: 'error', detail: 'OSError: [Errno 122] Disk quota exceeded: /workspace/ComfyUI/custom_nodes/x' })
  const e5 = await rp.waitReady('http://pod').catch((e) => e)
  ok(e5.code === 'disk_full' && /storage/.test(e5.message) && !/Errno/.test(e5.message), `a boot that stopped on a full disk says the disk: ${e5.message}`)
  reply = () => answer(200, { gate: 'ok', stage: 'error', detail: 'git clone failed' })
  const e6 = await rp.waitReady('http://pod').catch((e) => e)
  ok(!e6.code && e6.message === 'The cloud pod stopped: git clone failed', 'any other boot failure is unchanged')
  reply = (u) => (u.endsWith('/iv/fetch') && urls.filter((x) => x.endsWith('/iv/fetch')).length === 1 ? answer(200, { state: 'running' }) : answer(200, { state: 'error', error: 'OSError: [Errno 28] No space left on device' }))
  const e7 = await rp.fetchModels('http://pod', 'tok', ['h3'], { pollMs: 5 }).catch((e) => e)
  ok(e7.code === 'disk_full', 'a model download that filled the disk says so')

  // the Python side: gate.py and runpod_train.py on ENOSPC / EDQUOT, the size check, peeking, the boot's words
  const py = spawnSync(PY, ['--version'], { encoding: 'utf8' })
  if (py.error || py.status !== 0) return console.log(`  skip the pods' side (no Python at ${PY})`)
  try {
    const out = execFileSync(PY, [path.join(ROOT, 'test', 'cloud_issues_test.py')], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    const m = out.match(/(\d+) passed, (\d+) failed/)
    ok(m && m[2] === '0', `cloud_issues_test.py: ${m ? m[0] : out.slice(-300)}${/skip gate/.test(out) ? ' (gate.py part skipped: no aiohttp)' : ''}`)
  } catch (e) {
    ok(false, `cloud_issues_test.py:\n${e.stdout || ''}${e.stderr || ''}`)
  }
}

// ---------- #111: the saved model lists ----------
const infoWith = (loras) => {
  const o = { LoraLoaderModelOnly: { input: { required: { lora_name: [loras, {}] } } } }
  for (let i = 0; i < 60; i++) o[`Node${i}`] = { input: { required: {} } }
  return o
}
const lorasOf = (info) => info.LoraLoaderModelOnly.input.required.lora_name[0]

async function listTests() {
  console.log('#111 the saved model lists')
  const dataDir = path.join(tmp, 'prep')
  const zed = path.join(tmp, 'zed.safetensors')
  fs.writeFileSync(zed, 'zed lora')
  const state = { up: true, pod: 'pod-a', live: 0, woke: 0, uploads: [], info: infoWith(['MiniMax H3/Turbo/t.safetensors', 'MiniMax H3/Nina Vel v2/n-000024.safetensors']), files: { 'loras/MiniMax H3/Nina Vel v2/n-000024.safetensors': 149162072 } }
  const provider = {
    name: 'runpod',
    podKey: () => state.pod,
    live: async () => (state.live++, state.up ? { key: state.pod, fetchInfo: async () => state.info, files: async () => state.files } : null),
    upload: async (f, remote) => state.uploads.push(remote),
    changed: async () => {}
  }
  const prep = new CloudPrep({ dataDir, provider, catalog: [], stamp: 's1', ask: async () => true, localFile: async (kind, name) => (name.endsWith('z.safetensors') ? zed : null), fetchInfo: async () => (state.woke++, infoWith([])) })
  prep.remember(infoWith(['MiniMax H3/Turbo/t.safetensors']), 'pod-a')
  const names = async () => lorasOf(await prep.objectInfo('LoraLoaderModelOnly'))

  ok((await names()).length === 1 && state.live === 0, 'saved lists from this GPU, not old: used as they are, nothing asked')
  state.pod = 'pod-b'
  const l1 = await names()
  ok(l1.includes('MiniMax H3/Nina Vel v2/n-000024.safetensors') && state.live === 1, 'another GPU (a new pod): asked again before answering, so a LoRA that is there shows')
  const led = JSON.parse(fs.readFileSync(path.join(dataDir, 'cloud', 'ledger-runpod.json'), 'utf8'))
  ok(led.infoKey === 'pod-b' && !led.infoStale && led.infoAt > Date.now() - 5000, 'the ledger keeps which GPU answered and when')
  ok(led.files['loras/MiniMax H3/Nina Vel v2/n-000024.safetensors'] === 149162072, 'and a fresh listing of the volume’s files (peeked)')

  // old lists: answered at once, refreshed behind
  fs.writeFileSync(path.join(dataDir, 'cloud', 'ledger-runpod.json'), JSON.stringify({ ...led, infoAt: Date.now() - INFO_TTL - 1000 }))
  prep.cached = null
  prep.liveAt = 0
  state.info = infoWith([...lorasOf(state.info), 'MiniMax H3/maya/m.safetensors'])
  const t0 = Date.now()
  const l2 = await names()
  ok(!l2.includes('MiniMax H3/maya/m.safetensors') && Date.now() - t0 < 1000, `lists older than ${INFO_TTL / 60000} minutes: answered at once from the saved ones`)
  await prep.freshening
  ok((await names()).includes('MiniMax H3/maya/m.safetensors'), '...and asked for again behind it, so the next answer has the new LoRA')

  // no GPU up: the saved lists stand, nothing is started, and it isn't asked again every time
  state.up = false
  prep.stale()
  const before = state.live
  const l3 = await names()
  ok(l3.includes('MiniMax H3/maya/m.safetensors') && state.live === before + 1, 'no GPU up: asked once, the saved lists stand')
  await names()
  ok(state.live === before + 1, '...and not asked again within a minute')

  // an upload: the LoRA counts at once (the ledger knows it's there), and the lists are due again
  await prep.prepareNow({ 1: { class_type: 'LoraLoaderModelOnly', inputs: { lora_name: 'MiniMax H3/zed/z.safetensors' } } })
  ok(state.uploads.includes('loras/MiniMax H3/zed/z.safetensors'), 'a render uploads this PC’s LoRA')
  ok((await names()).includes('MiniMax H3/zed/z.safetensors'), 'an uploaded LoRA counts even while the saved lists lack it (no GPU to ask)')
  ok(prep.ledger().infoStale === true, 'the upload marks the saved lists as due')
  state.up = true
  state.info = infoWith([...lorasOf(state.info), 'MiniMax H3/zed/z.safetensors'])
  prep.liveAt -= 61000 // a minute on (the last look found no GPU)
  await names()
  ok(prep.ledger().infoStale === false && lorasOf(prep.ledger().info).includes('MiniMax H3/zed/z.safetensors'), 'the next ask with a GPU up (a minute after the last look found none) refreshes them')

  // Check again
  state.info = infoWith(['MiniMax H3/Turbo/t.safetensors'])
  state.files = { 'loras/MiniMax H3/Turbo/t.safetensors': 10 }
  ok((await prep.freshen({ force: true })) === true, 'Check again asks a running GPU even when nothing is due')
  const after = await names()
  ok(!after.includes('MiniMax H3/zed/z.safetensors') && !after.includes('MiniMax H3/Nina Vel v2/n-000024.safetensors'), 'a LoRA deleted from the volume stops counting (the other direction in #111)')
  ok(state.woke === 0, 'never once was a GPU started for the lists (fetchInfo, which wakes one, unused)')

  ok(JSON.stringify(volumeNames({ 'loras/a/b.safetensors': 1, 'refmods/tess.safetensors': 2, 'checkpoints/x.safetensors': 3 })) === JSON.stringify({ loras: ['a/b.safetensors'], refmods: ['tess'] }), 'volumeNames: LoRAs and RefMods by their loaders’ names')
  const merged = withListing({ 'loras/gone.safetensors': 1, 'voice/engine': true }, { 'loras/new.safetensors': 2 })
  ok(!merged['loras/gone.safetensors'] && merged['loras/new.safetensors'] === 2 && merged['voice/engine'] === true, 'withListing: model files from the listing, other entries kept')

  // Modal (no live): unchanged, never asked
  const quiet = new CloudPrep({ dataDir: path.join(tmp, 'prep-modal'), provider: { name: 'modal' }, catalog: [], stamp: 's1', ask: async () => true, localFile: async () => null, fetchInfo: async () => infoWith(['a.safetensors']) })
  ok(lorasOf(await quiet.objectInfo('LoraLoaderModelOnly')).includes('a.safetensors') && (await quiet.freshen({ force: true })) === false, 'a provider that can’t peek keeps the old behaviour')

  // the client's peek reads
  const seen = []
  const rp = new RunPod({ resourcesDir: RES, key: () => 'unused', fetchImpl: async (url, init) => (seen.push([String(url), init.headers]), new Response('{}', { status: 200 })) })
  await rp.peekInfo('http://pod', 'tok')
  await rp.files('http://pod', 'tok', { peek: true })
  await rp.files('http://pod', 'tok')
  ok(seen[0][0] === 'http://pod/object_info' && seen[0][1]['X-IV-Peek'] === '1' && seen[1][1]['X-IV-Peek'] === '1' && !seen[2][1]['X-IV-Peek'], 'peekInfo and files({peek}) send X-IV-Peek; an ordinary listing doesn’t')
  const main = read('src/main/index.js')
  ok(/podKey: \(\) => readSettings\(BASE\)\.runpod\?\.podId/.test(main) && /runpod\.peekInfo\(r\.url/.test(main) && /h\?\.stage !== 'ready'\) return null/.test(main), 'main: RunPod peeks only at a ready pod, keyed by the pod IV Studio started')
  ok(main.includes("handle('characters:recheck'") && read('src/preload/index.js').includes("recheck: call('characters:recheck')"), 'Check again is wired to the window')
}

// ---------- #109: checkpoints with renders on the cloud ----------
async function checkpointTests() {
  console.log('#109 Test checkpoints / Choose one, renders on the cloud')
  const py = spawnSync(PY, ['--version'], { encoding: 'utf8' })
  if (py.error || py.status !== 0) return console.log(`  skip (no Python at ${PY} for runpod_train.py)`)
  const RUN = 'nina_vel_x_1'
  const ws = path.join(tmp, 'ws')
  const loras = path.join(ws, 'train', RUN, 'loras')
  fs.mkdirSync(loras, { recursive: true })
  for (const e of [1, 2, 3]) fs.writeFileSync(path.join(loras, `${RUN}_mmh3-00000${e}.safetensors`), Buffer.from(`checkpoint ${e} `.repeat(500)))
  fs.mkdirSync(path.join(loras, `${RUN}_mmh3-000003-state`))
  const port = 19100 + Math.floor(Math.random() * 300)
  const pod = spawn(PY, [path.join(RES, 'cloud', 'runpod_train.py')], { env: { ...process.env, IV_TOKEN: 'tok', IV_RUN: RUN, IV_MODE: 'serve', IV_WORKSPACE: ws, IV_PORT: String(port), IV_IDLE_SECONDS: '600' }, windowsHide: true })
  let err = ''
  pod.stderr.on('data', (d) => (err += d))
  const asked = []
  // only the pod's address answers, routed to the local script; RunPod's API is never reached
  const fetchImpl = async (url, init) => {
    url = String(url)
    asked.push(url)
    if (!url.startsWith('https://podn-')) throw new TypeError('fetch failed (no real RunPod here)')
    return fetch(url.replace(/^https:\/\/[^/]+/, `http://127.0.0.1:${port}`), init)
  }
  try {
    for (let i = 0; i < 50; i++) if ((await fetch(`http://127.0.0.1:${port}/iv/health`).catch(() => null))?.ok) break
    else await sleep(200)
    const dataDir = path.join(tmp, 'data')
    let chars = []
    const calls = { prepare: [], previews: [] }
    let up = true
    let prepFail = null
    const studio = {
      comfy: { ownCloud: true, prep: { live: async () => up, prepare: async (g) => { if (prepFail) throw prepFail; calls.prepare.push(g) } } },
      loraRoot: async () => {
        throw new Error("Couldn't find this ComfyUI's loras folder (character downloads need a ComfyUI on this PC).")
      },
      characters: () => chars,
      saveCharacters: (l) => (chars = l),
      createProject: () => ({ id: 'p1' }),
      generatePreviews: async (o) => (calls.previews.push(o), { id: `job${calls.previews.length}` })
    }
    const logs = []
    const tr = new Trainings({ dataDir, resourcesDir: RES, studio, onLog: (l) => logs.push(l), onChange: () => {} })
    tr.runpod = new RunPod({ resourcesDir: RES, key: () => 'unused', fetchImpl })
    const t = tr.create({ name: 'Nina Vel' })
    tr.write({ ...tr.get(t.id), train: { where: 'runpod', name: RUN, state: 'done', pod: { id: 'podn', url: RunPod.url('podn'), token: 'tok' } } })

    const listed = await tr.listCheckpoints(t.id)
    ok(listed.checkpoints.map((c) => c.epoch).join() === '1,2,3', 'the run’s checkpoints are listed over the pod (/iv/list train/<run>/loras), the saved state left out')
    const got = await tr.fetchCheckpoints(t.id, [1, 2])
    const c2 = got.checkpoints.find((c) => c.epoch === 2)
    const saved = path.join(dataDir, 'models', 'loras', 'MiniMax H3', 'nina_vel', `${RUN}_mmh3-000002.safetensors`)
    ok(c2.lora === `MiniMax H3/nina_vel/${RUN}_mmh3-000002.safetensors`, `no ComfyUI on this PC: downloaded and named with forward slashes (${c2.lora})`)
    ok(fs.existsSync(saved) && fs.readFileSync(saved).equals(fs.readFileSync(path.join(loras, `${RUN}_mmh3-000002.safetensors`))), '...into the data folder’s models/loras, the folder a cloud render uploads from, byte for byte')
    ok(!asked.some((u) => !u.startsWith('https://podn-')), 'nothing but the pod’s own address was asked (no RunPod API, no new pod)')

    const tested = await tr.testCheckpoints(t.id, { epochs: [1, 2] })
    ok(calls.previews.length === 2 && calls.previews.every((p) => p.characterOverride.lora.startsWith('MiniMax H3/nina_vel/')) && tested.tests.length === 2, 'the test grid goes to the render (the cloud one here), one take per checkpoint, forward-slash names')

    await tr.adopt(t.id, 2)
    ok(calls.prepare.length === 1 && calls.prepare[0].adopt.inputs.lora_name === c2.lora, 'Choose one with a cloud GPU up: the checkpoint is put in the cloud storage now (loras/MiniMax H3/<name>/)')
    ok(chars[0]?.lora === c2.lora && chars[0].id === 'nina-vel' && tr.get(t.id).chosenEpoch === 2, 'the character keeps the forward-slash name')
    up = false
    await tr.adopt(t.id, 1)
    ok(calls.prepare.length === 1 && chars[0].lora.endsWith('-000001.safetensors'), 'with no GPU up: chosen all the same, no GPU started (the first render uploads it)')
    up = true
    prepFail = Object.assign(new Error('Your cloud storage (100 GB) is full.'), { code: 'disk_full' })
    ok(await tr.adopt(t.id, 2).then(() => false, (e) => e.code === 'disk_full'), 'a full cloud volume stops it with the plain words')
    prepFail = new Error('fetch failed')
    await tr.adopt(t.id, 2)
    ok(chars[0].lora === c2.lora && logs.some((l) => /first render/.test(l)), 'any other upload trouble: still chosen, and it says the first render takes it up')
    prepFail = null

    // a ComfyUI on this PC while renders go to the cloud: its LoRA folder is used, still forward slashes
    const comfyLoras = path.join(tmp, 'ComfyUI', 'models', 'loras')
    fs.mkdirSync(path.join(comfyLoras, 'MiniMax H3'), { recursive: true })
    tr.localLoras = async () => [comfyLoras, path.join(dataDir, 'models', 'loras')]
    const d = await tr.loraDir(tr.get(t.id))
    ok(d.dir === path.join(comfyLoras, 'MiniMax H3', 'nina_vel') && d.rel === 'MiniMax H3/nina_vel', 'with a ComfyUI on this PC too, its LoRA folder (the one with MiniMax H3) is used')

    // rendering here: unchanged
    studio.comfy = { ownCloud: false }
    const localRoot = path.join(tmp, 'LocalComfy', 'loras')
    fs.mkdirSync(localRoot, { recursive: true })
    studio.loraRoot = async () => localRoot
    const g3 = (await tr.fetchCheckpoints(t.id, [3])).checkpoints.find((c) => c.epoch === 3)
    ok(g3.lora === `MiniMax H3\\nina_vel\\${RUN}_mmh3-000003.safetensors` && fs.existsSync(path.join(localRoot, 'MiniMax H3', 'nina_vel', `${RUN}_mmh3-000003.safetensors`)), 'rendering on this PC: the local ComfyUI’s folder and its backslash names, as before')
    await tr.adopt(t.id, 3)
    ok(chars[0].lora === g3.lora && calls.prepare.length === 1, 'and adopting there uploads nothing and keeps the name as it was')
    ok(read('src/main/index.js').includes("trainings.localLoras = () => localFolders('loras')"), 'main gives Trainings this PC’s LoRA folders (its ComfyUI’s and the data folder’s)')
  } finally {
    pod.kill()
  }
  if (err.includes('Traceback')) ok(false, `runpod_train.py printed a traceback:\n${err}`)
}

try {
  placeTests()
  await diskTests()
  await listTests()
  await checkpointTests()
} catch (e) {
  fail++
  console.log(`  FAIL ${e.stack}`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
}
assert.ok(pass > 0)
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
