// Screenshots for the IV Studio Guide, from the built app (run `npm.cmd run build` first) on a scratch test copy.
//
//   node guide/shoot.mjs <scratch folder> [only,these,shots]
//
// Safety: IV_STUDIO_DATA and IV_STUDIO_USER_DATA point into the scratch folder (never the person's real data),
// ComfyUI, Ollama and the OpenAI-compatible writer point at a dead address (http://127.0.0.1:9), ComfyUI never starts
// by itself, and the window is closed with Browser.close. Nothing renders and nothing is downloaded or paid for.
// The seeded shots, pictures and sketches are ffmpeg test patterns: stand-ins, not renders, and the guide says so.
// The window is 1440 x 900 (CDP port 9354). Pictures go to guide/shots/<name>.jpg, and the numbered markers the
// guide draws over them go to guide/shots/markers.json (each marker in percent of the picture).
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const wt = path.resolve(here, '..')
const [scratchArg, onlyArg] = process.argv.slice(2)
if (!scratchArg || !/scratch/i.test(scratchArg)) throw new Error('Give a scratch folder whose path says scratch, e.g. %TEMP%\\guide-scratch')
const scratch = path.resolve(scratchArg)
const only = onlyArg ? new Set(onlyArg.split(',')) : null
const PORT = 9354
const W = 1440, H = 900
const DEAD = 'http://127.0.0.1:9'
// every How it works tour counts as seen, so no tour opens by itself in a picture
const TOUR_KEYS = [...new Set([...fs.readFileSync(path.join(wt, 'src', 'renderer', 'src', 'tours.js'), 'utf8').matchAll(/^  ['"]?([a-z][a-z0-9-]*)['"]?: \{/gm)].map((m) => m[1]))]
const OUT = path.join(here, 'shots')
fs.mkdirSync(OUT, { recursive: true })
if (!fs.existsSync(path.join(wt, 'out', 'main', 'index.js'))) throw new Error('Build the app first: npm.cmd run build')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const writeJ = (f, v) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, JSON.stringify(v, null, 2)))
const ago = (min) => new Date(Date.now() - min * 60000).toISOString()
const ffmpeg = createRequire(path.join(wt, 'package.json'))('ffmpeg-ffprobe-static').ffmpegPath

// ---------------------------------------------------------------- scratch data
function seed(DATA) {
  const media = path.join(scratch, 'ComfyUI', 'output')
  fs.mkdirSync(media, { recursive: true })
  writeJ(path.join(DATA, 'settings.json'), {
    onboarded: new Date().toISOString(),
    comfyUrl: DEAD, ollamaUrl: DEAD, openaiUrl: DEAD,
    window: { x: 0, y: 0, width: W, height: H },
    livePreview: false, freeAfterRender: false, describeLibrary: false, promptEngine: 'local',
    h3Terms: { version: '2026-11-10', at: new Date().toISOString() }
  })
  const COLORS = ['0xf44859', '0x3d8bff', '0x2bb673', '0xf1c40f', '0x9b59b6', '0x1abc9c', '0xe67e22', '0x34495e']
  const video = (f, c, secs = 4) => (execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=832x480:rate=24`, '-f', 'lavfi', '-i', `color=c=${c}:size=832x480:rate=24`, '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100', '-filter_complex', '[0][1]blend=all_mode=overlay', '-t', String(secs), '-pix_fmt', 'yuv420p', '-shortest', f]), f)
  const png = (f, c, size = '1024x1024') => (fs.mkdirSync(path.dirname(f), { recursive: true }), execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `gradients=size=${size}:c0=${c}:c1=0x100c0e:x0=0:y0=0:x1=900:y1=900`, '-frames:v', '1', f]), f)
  const videos = COLORS.map((c, i) => video(path.join(media, `stand_in_${i}.mp4`), c))
  let n = 0
  const out = (i, candidate = 1, kind = 'preview') => {
    const f = path.join(media, `IV_take_${String(++n).padStart(3, '0')}.mp4`)
    fs.copyFileSync(videos[i % videos.length], f)
    return { kind, candidate, path: f, filename: path.basename(f) }
  }
  const job = (id, projectId, minutes, extra = {}) => writeJ(path.join(DATA, 'jobs', `${id}.json`), { id, kind: 'previews', projectId, status: 'success', createdAt: ago(minutes), finishedAt: ago(minutes), plan: { request: { mode: 'text', prompt: 'A test shot.', aspect: '16:9', seed: 1, seconds: 5 }, resolved: { width: 832, height: 480, seconds: 5 } }, outputs: [], ...extra })
  const SHOTS = [
    ['Harbour at dusk', 'A fishing boat comes into a quiet harbour at dusk, gulls overhead.'],
    ['The kiln', 'A potter opens a brick kiln; orange light washes over her face.'],
    ['Night market', 'Steam rises from a noodle stall in a busy night market.'],
    ['Desert road', 'A red car drives down an empty desert road at noon.'],
    ['Rain on glass', 'Rain runs down a café window while a man reads a letter.'],
    ['Forest path', 'A girl in a yellow coat walks along a misty forest path.'],
    ['City rooftop', 'Two friends talk on a city rooftop as the lights come on.']
  ]
  SHOTS.forEach(([name, prompt], i) => {
    const id = `shot${String(i + 1).padStart(4, '0')}`, jid = `job${String(i + 1).padStart(9, '0')}`
    job(jid, id, 30 + i * 90, { outputs: [out(i, 1), out(i + 1, 2)], plan: { request: { mode: 'text', prompt, aspect: '16:9', seed: 4000 + i, seconds: 5 }, resolved: { width: 832, height: 480, seconds: 5 } } })
    writeJ(path.join(DATA, 'projects', `${id}.json`), { id, name, createdAt: ago(30 + i * 90), updatedAt: ago(30 + i * 90), jobs: [jid], sequenceId: null })
  })
  // the shot page: two runs of takes and one finished version
  const P = 'The lighthouse'
  const r1 = 'run000000001', r2 = 'run000000002'
  job(r1, 'shotlight', 25, { outputs: [out(2, 1), out(3, 2), out(4, 3)], plan: { request: { mode: 'text', prompt: 'A keeper climbs the spiral stairs of a lighthouse with a lantern.', aspect: '16:9', seed: 4242, seconds: 5, speed: 'balanced' }, resolved: { width: 832, height: 480, seconds: 5 } } })
  job(r2, 'shotlight', 12, { outputs: [out(5, 1), out(6, 2)], plan: { request: { mode: 'text', prompt: 'A keeper climbs the spiral stairs of a lighthouse with a lantern, wind howling outside.', aspect: '16:9', seed: 4243, seconds: 5, speed: 'balanced' }, resolved: { width: 832, height: 480, seconds: 5 } } })
  job('fin000000001', 'shotlight', 8, { kind: 'finish', parent: r1, outputs: [out(3, 2, 'final')] })
  writeJ(path.join(DATA, 'projects', 'shotlight.json'), { id: 'shotlight', name: P, createdAt: ago(25), updatedAt: ago(5), jobs: [r1, 'fin000000001', r2], sequenceId: null })
  // pictures
  const sets = []
  const PICS = [['Lighthouse at night', 'zimage', 'Z-Image Turbo'], ['Kitchen table', 'klein9b', 'Flux.2 Klein 9B'], ['Red car', 'zimage', 'Z-Image Turbo'], ['Yellow coat', 'qwen', 'Qwen Image 2.1'], ['Market stall', 'zimage', 'Z-Image Turbo'], ['Rooftop', 'krea2', 'Krea 2']]
  PICS.forEach(([name, family, familyLabel], i) => {
    const id = `img${String(i + 1).padStart(3, '0')}`
    const files = [1, 2].map((k) => png(path.join(DATA, 'images', `${id}_${k}.png`), COLORS[(i + k) % COLORS.length]))
    sets.push({ id, name, mode: 'generate', family, familyLabel, model: 'stand-in.safetensors', prompt: `${name}, test stand-in.`, negative: '', loras: [], width: 1024, height: 1024, count: 2, seed: 100 + i, status: 'success', files, projectId: `pic${i}`, createdAt: ago(40 + i * 70), finishedAt: ago(40 + i * 70) })
  })
  writeJ(path.join(DATA, 'images', 'images.json'), sets)
  // a song
  const song = path.join(DATA, 'music', 'song1.wav')
  fs.mkdirSync(path.dirname(song), { recursive: true })
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '6', song])
  writeJ(path.join(DATA, 'music', 'songs.json'), [{ id: 'song0001', name: 'Harbour theme (stand-in)', engine: 'ace', status: 'success', file: song, duration: 6, caption: 'calm acoustic guitar, warm, slow', lyrics: '', seconds: 6, seed: 1, projectId: 'nonesong', createdAt: ago(50), finishedAt: ago(50) }])
  // an edit with clips on V1 and the song on A1
  const vids = [0, 1, 2, 3].map((i) => videos[i])
  const mediaMap = {}
  vids.forEach((f, i) => (mediaMap[`m${i}`] = { id: `m${i}`, kind: 'video', path: f, file: f, name: SHOTS[i][0], duration: 4, width: 832, height: 480 }))
  mediaMap.song = { id: 'song', kind: 'audio', path: song, file: song, name: 'Harbour theme (stand-in)', duration: 6 }
  const clips = vids.map((_, i) => ({ id: `c${i}`, track: 'V1', media: `m${i}`, start: i * 4, in: 0, out: 4, fadeIn: 0, fadeOut: 0, volume: 1, muted: false }))
  clips.push({ id: 'ca', track: 'A1', media: 'song', start: 0, in: 0, out: 6, fadeIn: 0, fadeOut: 1, volume: 0.8, muted: false })
  clips.push({ id: 'ct', track: 'T1', media: null, start: 0, in: 0, out: 3, fadeIn: 0.5, fadeOut: 0.5, text: { content: 'THE HARBOUR', size: 64, position: 'center', box: false } })
  writeJ(path.join(DATA, 'edits', 'edit0001.json'), { id: 'edit0001', name: 'Harbour cut', createdAt: ago(20), updatedAt: ago(20), settings: { format: '1080p', fps: 24 }, media: mediaMap, clips, exports: [] })
  // Finals: two picked takes waiting for tonight
  const fin = (id, jobId, cand, label, mins) => writeJ(path.join(DATA, 'queue', `${id}.json`), { id, order: Date.now() - mins * 1000, label, list: 'finals', kind: 'finish', input: { jobId, candidate: cand, megapixels: 2, enhancer: 'seedvr2' }, lane: 'comfyui', paid: false, takes: 1, price: null, spend: null, status: 'waiting', jobId: null, projectId: null, error: null, note: null, createdAt: ago(mins) })
  fin('qguide0001', 'job000000001', 2, 'Harbour at dusk · take 2', 6)
  fin('qguide0002', 'job000000003', 1, 'Night market · take 1', 4)
  return { media, png, COLORS, videos }
}

async function seedFilm(DATA, { png, COLORS, media }) {
  const { Productions } = await import(pathToFileURL(path.join(wt, 'src/service/productions.js')).href)
  const films = new Productions({ dataDir: DATA, studio: () => ({ characters: () => [], listJobs: () => [], gpuBusy: async () => false }) })
  const sk = (i) => png(path.join(media, `sketch_${i}.png`), COLORS[i % COLORS.length], '1280x720')
  const face = png(path.join(media, 'face_keeper.png'), COLORS[0], '512x512')
  const face2 = png(path.join(media, 'face_boat.png'), COLORS[1], '512x512')
  const place = png(path.join(media, 'place_light.png'), COLORS[5], '1280x720')
  const script = 'INT. LIGHTHOUSE - NIGHT\n\nMARA climbs the stairs with a lantern.\n\nMARA\nSomeone is out there.\n\nEXT. SEA - NIGHT\n\nA small boat answers with a light.\n'
  let p = films.create({ name: 'The Keeper', logline: 'A lighthouse keeper sees a light where no boat should be.', aspect: '16:9', targetSeconds: 60, script })
  p = films.update(p.id, {
    step: 'board',
    cast: [{ as: 'Mara', characterId: null, description: 'sixties, grey braid, wool jumper', face }, { as: 'Boatman', characterId: null, description: 'young, yellow oilskin', face: face2 }],
    locations: [{ name: 'Lighthouse', description: 'a stone spiral stair, a lantern room at the top', pictures: [place] }]
  })
  const sc = p.scenes[0]
  const add = (sceneId, shot) => (p = films.editShot(p.id, sceneId, p.scenes.find((s) => s.id === sceneId).shots.at(-1)?.id || null, { add: true, seconds: 5, prompt: '[Shot 1] A shot.', ...shot }))
  add(sc.id, { action: 'Mara climbs the spiral stairs, lantern in hand.', characters: ['Mara'], camera: 'Wide shot' })
  add(sc.id, { action: 'Mara stops at the window and stares out.', characters: ['Mara'], speaker: 'Mara', line: 'Someone is out there.', camera: 'Medium shot' })
  add(sc.id, { action: 'Her eyes, lit by the turning lamp.', characters: ['Mara'], camera: 'Close-up' })
  if (p.scenes[1]) {
    add(p.scenes[1].id, { action: 'A small boat on a black sea flashes a light back.', characters: ['Boatman'], camera: 'Wide shot' })
    add(p.scenes[1].id, { action: 'The boatman lowers his lamp.', characters: ['Boatman'], camera: 'Medium shot' })
  }
  let k = 0
  films.patch(p.id, (q) => { for (const s of q.scenes) for (const sh of s.shots) sh.sketch = sk(k++) })
  return p.id
}

// ---------------------------------------------------------------- CDP
async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((r, j) => (ws.addEventListener('open', r), ws.addEventListener('error', j)))
  let id = 0
  const waiting = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m), waiting.delete(m.id))
  })
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++id, r), ws.send(JSON.stringify({ id, method, params }))))
  const run = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
    return r.result?.result?.value
  }
  await send('Runtime.enable')
  return { ws, send, run }
}
async function attach() {
  for (let i = 0; i < 120; i++) {
    await sleep(500)
    try {
      const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page' && !x.url.startsWith('devtools') && !/chat/i.test(x.url))
      if (!t) continue
      const w = await cdp(t.webSocketDebuggerUrl)
      const end = Date.now() + 40000
      while (Date.now() < end && !(await w.run('!!window.ivstudio && !!document.querySelector(".page")').catch(() => false))) await sleep(300)
      return w
    } catch {}
  }
  throw new Error('the window did not open')
}
async function closeGently() {
  try {
    const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
    const b = await cdp(v.webSocketDebuggerUrl)
    b.send('Browser.close')
  } catch {}
  for (let i = 0; i < 60; i++) {
    await sleep(500)
    try { await fetch(`http://127.0.0.1:${PORT}/json/version`) } catch { return true }
  }
  return false
}

// ---------------------------------------------------------------- the session
let w
const markers = fs.existsSync(path.join(OUT, 'markers.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'markers.json'), 'utf8')) : {}
const log = []
const go = async (detail, wait = 1800) => (await w.run(`window.dispatchEvent(new CustomEvent('iv:go', { detail: ${JSON.stringify(detail)} }))`), await sleep(wait))
const js = (s) => JSON.stringify(s)
// find an element: a CSS selector, or { text, in } for the visible element under `in` whose own text starts with text
const FIND = `(q) => {
  const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
  if (typeof q === 'string') return [...document.querySelectorAll(q)].find(vis) || null
  const pool = [...document.querySelectorAll(q.in || 'button, a, label, h2, h3, .chip')].filter(vis)
  const t = (e) => (e.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase()
  const want = q.text.toLowerCase()
  const area = (e) => { const b = e.getBoundingClientRect(); return b.width * b.height }
  const by = (f) => pool.filter(f).sort((a, b) => area(a) - area(b))[0]
  return by((e) => t(e) === want) || by((e) => t(e).startsWith(want)) || by((e) => t(e).includes(want)) || null
}`
const exists = (q) => w.run(`(${FIND})(${js(q)}) ? true : false`)
const click = async (q, wait = 800) => {
  const r = await w.run(`(() => { const e = (${FIND})(${js(q)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] })()`)
  if (!r) throw new Error(`nothing to click: ${js(q)}`)
  await sleep(250)
  const r2 = await w.run(`(() => { const e = (${FIND})(${js(q)}); const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] })()`)
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await w.send('Input.dispatchMouseEvent', { type, x: r2[0], y: r2[1], button: 'left', clickCount: 1 })
  await sleep(wait)
}
const scrollTo = async (q, block = 'start', offset = 0) => {
  await w.run(`(() => { const e = (${FIND})(${js(q)}); if (!e) throw new Error('no ' + ${js(js(q))}); e.scrollIntoView({ block: ${js(block)} }); if (${offset}) { let p = e.parentElement; while (p && p.scrollHeight <= p.clientHeight + 2) p = p.parentElement; if (p) p.scrollTop += ${offset} } })()`)
  await sleep(700)
}
const scrollTop = async () => (await w.run(`document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0 })`), await sleep(400))
const typeInto = async (q, text) => {
  await w.run(`(() => { const e = (${FIND})(${js(q)}); e.focus(); const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ${js(text)}); e.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await sleep(400)
}
const key = async (k, code, vk) => {
  await w.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await w.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
  await sleep(400)
}
// blur anything that shows a path in a user folder (a real user name) or a key, and show a frame of each video
const REDACT = `(() => {
  const bad = (x) => /[A-Za-z]:\\\\Users\\\\|\\/home\\/|\\/Users\\//.test(x || '')
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const hits = new Set()
  while (walker.nextNode()) if (bad(walker.currentNode.nodeValue)) hits.add(walker.currentNode.parentElement)
  document.querySelectorAll('input, textarea').forEach((i) => { if (bad(i.value) || bad(i.placeholder)) hits.add(i) })
  hits.forEach((e) => (e.style.filter = 'blur(6px)'))
  document.querySelectorAll('video').forEach((v) => { try { v.preload = 'auto'; if (v.readyState < 2) v.load(); v.muted = true; v.currentTime = 1.2 } catch {} })
  return hits.size
})()`
// a picture of the window, with numbered markers on the given parts: [[n, query], ...]
async function snap(name, marks = []) {
  await w.run(`document.activeElement?.blur?.()`).catch(() => {})
  await w.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: W - 2, y: H - 2 })
  await w.run(REDACT).catch(() => {})
  await sleep(1500)
  await w.run(REDACT).catch(() => {})
  await sleep(300)
  const placed = []
  for (const [n, q, where = 'tl'] of marks) {
    const b = await w.run(`(() => { const e = (${FIND})(${js(q)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] })()`)
    if (!b || b[1] > H - 8 || b[1] + b[3] < 8 || b[0] > W - 8) { log.push(`MISSING marker ${n} on ${name}: ${js(q)}${b ? ' (off screen)' : ''}`); continue }
    let [x, y] = where === 'c' ? [b[0] + b[2] / 2, b[1] + b[3] / 2] : where === 'r' ? [b[0] + b[2], b[1] + b[3] / 2] : where === 'l' ? [b[0], b[1] + b[3] / 2] : [b[0] + 4, b[1] + 4]
    x = Math.max(14, Math.min(W - 14, x)); y = Math.max(14, Math.min(H - 14, y))
    placed.push({ n, x: +(x / W * 100).toFixed(2), y: +(y / H * 100).toFixed(2) })
  }
  const r = await w.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })
  fs.writeFileSync(path.join(OUT, `${name}.jpg`), Buffer.from(r.result.data, 'base64'))
  markers[name] = placed
  log.push(`ok ${name} (${placed.length} markers)`)
  console.log(log.at(-1))
}
const want = (name) => !only || only.has(name)

// each scene: [name, async () => {...}]; a scene that fails is logged and the next one runs
const SCENES = [
  ['welcome', null], // its own launch, below
  ['dashboard', async () => {
    await go({ page: 'home', section: 'video' }, 2500)
    await w.run(`document.querySelector('[aria-label="Dismiss what\\'s new"]')?.click()`).catch(() => {})
    await sleep(500)
    await scrollTo('.dash-start', 'start', -60)
    await snap('dashboard', [[1, '.nav'], [2, '.dash-start'], [3, '.dash-recent'], [4, '.dash-cast'], [5, '.engine-badge'], [6, '.chat-open'], [7, '.hero-help, .help-btn'], [8, '.incognito-switch']])
  }],
  ['setup', async () => {
    await go({ page: 'setup', section: 'video' }, 3500)
    await snap('setup', [[1, '.settings-tabs'], [2, '.setup-summary'], [3, '.setup-toolbar'], [4, '.get-comfy']])
  }],
  ['create-top', async () => {
    await go({ page: 'create', section: 'video', create: 'video' }, 2500)
    await scrollTo('.create-kind', 'start', -30)
    await snap('create-top', [[1, '.create-kind'], [2, '.template-bar'], [3, '.engine-switch'], [4, '.mode-cards'], [5, '.cast-picker'], [6, '.shot-card']])
  }],
  ['create-refs', async () => {
    await go({ page: 'create', section: 'video', create: 'video' }, 1500)
    await click({ text: 'References', in: '.mode-card' }, 900)
    await scrollTo('#create-step-media', 'start', -20)
    await snap('create-refs', [[1, '.create-drop'], [2, '.starters-open'], [3, '.writer']])
  }],
  ['create-prompt', async () => {
    await click({ text: 'Text', in: '.mode-card' }, 700)
    await scrollTo('#create-step-what', 'start', -20)
    await snap('create-prompt', [[1, '.writer'], [2, { text: 'Write my prompt', in: 'button' }], [3, '.writer-stage'], [4, '.craft-open'], [5, { text: 'Apply note', in: 'button' }], [6, { text: '3 variants', in: 'button' }]])
  }],
  ['create-shape', async () => {
    await scrollTo('#create-step-shape', 'start', -20)
    await snap('create-shape', [[1, '.aspect-tiles'], [2, '.speed-row'], [3, '.shot-card-go'], [4, '.shot-card-queue']])
  }],
  ['create-modelmenu', async () => {
    await scrollTop()
    await click('.more-card', 900)
    await snap('create-modelmenu', [[1, '.model-menu'], [2, '.model-manage']])
    await key('Escape', 'Escape', 27)
  }],
  ['image-generate', async () => {
    await go({ page: 'create', section: 'video', create: 'image' }, 2500)
    await scrollTop()
    await snap('image-generate', [[1, { text: 'Generate', in: '.mode-card' }], [2, { text: 'Edit / Reference', in: '.mode-card' }], [3, { text: 'Tools', in: '.mode-card' }], [4, '.family-cards'], [5, '.shot-card']])
  }],
  ['image-reference', async () => {
    await click({ text: 'Edit / Reference', in: '.mode-card' }, 900)
    await scrollTo('.image-ref-ways', 'center')
    await snap('image-reference', [[1, '.image-ref-ways'], [2, '.image-ref.add']])
  }],
  ['image-tools', async () => {
    await click({ text: 'Tools', in: '.mode-card' }, 900)
    await scrollTo('.tool-cards', 'center')
    await snap('image-tools', [[1, '.tool-cards']])
  }],
  ['image-gallery', async () => {
    await click({ text: 'Generate', in: '.mode-card' }, 900)
    await scrollTo('.image-gallery', 'start', -10)
    await snap('image-gallery', [[1, '.image-gallery h2, .image-gallery h3']])
  }],
  ['image-viewer', async () => {
    await click('.image-gallery img', 1200)
    await snap('image-viewer', [[1, { text: 'Use in a shot', in: '.image-viewer button' }], [2, { text: 'Edit this', in: '.image-viewer button' }], [3, { text: 'Use as a reference', in: '.image-viewer button' }], [4, { text: 'Fix this', in: '.image-viewer button' }]])
    await key('Escape', 'Escape', 27)
  }],
  ['shots', async () => {
    await go({ page: 'library', section: 'video' }, 2500)
    await scrollTop()
    await snap('shots', [[1, '.stage-quick'], [2, '.proj-rails'], [3, '.shelf-bar'], [4, '.shelf-filters'], [5, '.shelf-tile']])
  }],
  ['shot-page', async () => {
    await w.run(`window.dispatchEvent(new CustomEvent('iv:go', { detail: { page: 'library', section: 'video' } }))`)
    await sleep(1500)
    await click({ text: 'The lighthouse', in: '.shelf-tile, .shelf-tile *' }, 2500)
    await scrollTop()
    await snap('shot-page', [[1, '.shot-actions'], [2, '.versions-card'], [3, '.run-head'], [4, '.candidates']])
  }],
  ['shot-takes', async () => {
    await scrollTo('.candidates', 'center')
    await snap('shot-takes', [[1, '.take-pick'], [2, { text: 'Review', in: '.candidate button' }], [3, { text: 'Mark', in: '.candidate button' }], [4, '.run-tonight']])
  }],
  ['shot-finish', async () => {
    await click('.take-pick', 1500)
    await scrollTo('.finish-tonight', 'center').catch(() => {})
    await snap('shot-finish', [[1, '.finish-panel'], [2, '.finish-tonight'], [3, { text: 'Finish', in: '.finish-go button' }]])
    await key('Escape', 'Escape', 27)
  }],
  ['projects', async () => {
    await go({ page: 'projects', section: 'video' }, 2500)
    await snap('projects', [[1, '.stage-quick'], [2, '.shelf-bar'], [3, '.proj-card']])
  }],
  ['projects-new', async () => {
    await click({ text: '+ New', in: 'button' }, 1200)
    await snap('projects-new')
    await key('Escape', 'Escape', 27)
  }],
  ['film-board', async () => {
    await go({ page: 'projects', section: 'video' }, 1500)
    await click({ text: 'The Keeper', in: '.proj-card, .proj-card *' }, 2500)
    await click({ text: 'Storyboard', in: '.wiz-step-btn' }, 2000)
    await scrollTop()
    await snap('film-board', [[1, '.wiz-steps'], [2, { text: '▶ Play the animatic', in: 'button' }], [3, '.wiz-settings'], [4, '.wiz-panels']])
  }],
  ['film-panels', async () => {
    await scrollTo('.wiz-panels', 'start', -80)
    await snap('film-panels', [[1, '.wiz-scene-tools'], [2, '.wiz-panels']])
  }],
  ['film-drawer', async () => {
    await click('.wiz-panels .wiz-panel, .wiz-panels > *', 1500)
    await snap('film-drawer')
    await key('Escape', 'Escape', 27)
  }],
  ['film-it', async () => {
    await click({ text: 'Film it', in: '.wiz-step-btn' }, 2000)
    await scrollTop()
    await snap('film-it', [[1, '.wiz-steps']])
  }],
  ['film-cast', async () => {
    await click({ text: 'Cast and places', in: '.wiz-step-btn' }, 2000)
    await scrollTop()
    await snap('film-cast', [[1, '.wiz-steps']])
  }],
  ['finals', async () => {
    await go({ page: 'home', section: 'video' }, 1500)
    if (await exists('.render-tray-pill')) await click('.render-tray-pill', 1200)
    if (await exists('.render-tray-finals')) await scrollTo('.render-tray-finals', 'start')
    await snap('finals', [[1, '.render-tray-finals-bar'], [2, '.finals-at'], [3, { text: 'Start now', in: '.render-tray button' }], [4, '.render-tray-finals .render-tray-row']])
    if (await exists('.render-tray.open')) await key('Escape', 'Escape', 27)
  }],
  ['edits', async () => {
    await go({ page: 'edits', section: 'video' }, 2500)
    await snap('edits', [[1, '.stage-quick'], [2, '.proj-rails'], [3, '.shelf-grid']])
  }],
  ['editor', async () => {
    await click({ text: 'Harbour cut', in: '.shelf-grid *' }, 3000)
    await click('.ed-tl-wrap', 500).catch(() => {})
    await snap('editor', [[1, '.ed-bin'], [2, '.ed-monitor.ed-source'], [3, '.ed-monitor.ed-program'], [4, '.ed-effects'], [5, '.ed-toolbar'], [6, '.ed-tl-wrap'], [7, '.ed-handoff'], [8, '.ed-export-btn']])
  }],
  ['workflows', async () => {
    await go({ page: 'workflows', section: 'video' }, 2500)
    await scrollTo('.workflow-cards', 'start', -60)
    await snap('workflows')
  }],
  ['sequences', async () => {
    await go({ page: 'sequences', section: 'video' }, 2500)
    await snap('sequences', [[1, '.stage-panel'], [2, '.tool-shelf']])
  }],
  ['effects', async () => {
    await go({ page: 'effects', section: 'video' }, 2500)
    await snap('effects', [[1, '.stage-drop'], [2, '.effect-gallery']])
  }],
  ['library', async () => {
    await go({ page: 'media', section: 'video' }, 2500)
    await scrollTop()
    await snap('library', [[1, '.stage-quick'], [2, '.shelf-bar'], [3, '.ms-toggle'], [4, '.shelf-filters'], [5, '.lib-tile']])
  }],
  ['library-viewer', async () => {
    await click('.lib-tile', 1500)
    await snap('library-viewer', [[1, '.viewer-details'], [2, '.viewer-reuse'], [3, { text: 'Add to edit', in: '.viewer-actions button' }], [4, '.viewer-delete']])
    await key('Escape', 'Escape', 27)
  }],
  ['library-select', async () => {
    await click('.ms-toggle', 800)
    const keys = await w.run(`[...document.querySelectorAll('[data-ms-key]')].slice(0, 3).map((e) => e.getAttribute('data-ms-key'))`)
    for (const k of keys) await click(`[data-ms-key="${k}"]`, 300)
    await snap('library-select', [[1, '.ms-toggle'], [2, '.ms-bar'], [3, '.ms-delete']])
  }],
  ['library-warning', async () => {
    await click('.ms-delete', 1000)
    await snap('library-warning', [[1, '.bulk-confirm h2']])
    await click({ text: 'Cancel', in: '.bulk-confirm button' }, 600)
    await click({ text: 'Done', in: '.ms-bar button' }, 600).catch(() => {})
  }],
  ['characters', async () => {
    await go({ page: 'characters', section: 'video' }, 2500)
    await scrollTop()
    await snap('characters', [[1, '.stage-quick'], [2, '.cast-section .portrait'], [3, '.portrait-add']])
  }],
  ['characters-train', async () => {
    await scrollTo('.train-paths', 'center')
    await snap('characters-train', [[1, '.train-paths > *:nth-child(1)'], [2, '.train-paths > *:nth-child(2)'], [3, '.train-paths > *:nth-child(3)']])
  }],
  ['character-profile', async () => {
    await scrollTop()
    await click('.cast-section .portrait', 2000)
    await snap('character-profile')
  }],
  ['loras', async () => {
    await go({ page: 'loras', section: 'video' }, 2500)
    await click({ text: 'Recommended', in: '.lora-tabs button' }, 1500).catch(() => {})
    await snap('loras', [[1, '.lora-families'], [2, '.lora-tabs'], [3, '.lora-find-page']])
  }],
  ['lora-tray', async () => {
    await go({ page: 'create', section: 'video', create: 'video' }, 2000)
    await scrollTo('#create-step-who', 'start', -20)
    await snap('lora-tray', [[1, '.cast-picker'], [2, '.lora-add:not(.lora-find)'], [3, '.lora-find']])
  }],
  ['cloud', async () => {
    await go({ page: 'cloud', section: 'video' }, 2500)
    await scrollTop()
    await snap('cloud', [[1, '.stage-cloud'], [2, '.cloud-guided'], [3, '.cloud-control']])
  }],
  ['cloud-wizard', async () => {
    await click({ text: 'Guided setup', in: '.cloud-guided button, .cloud-guided a' }, 1800)
    await snap('cloud-wizard')
    await key('Escape', 'Escape', 27)
  }],
  ['audio', async () => {
    await go({ page: 'audio', section: 'audio' }, 2500)
    await snap('audio', [[1, '.nav .section-switch'], [2, '.workflow-cards']])
  }],
  ['voices', async () => {
    await go({ page: 'voices', section: 'audio' }, 2500)
    await snap('voices', [[1, '.stage-quick'], [2, '.engine-strip'], [3, '.audio-card']])
  }],
  ['lines', async () => {
    await go({ page: 'lines', section: 'audio' }, 2500)
    await snap('lines')
  }],
  ['music', async () => {
    await go({ page: 'music', section: 'audio' }, 2500)
    await snap('music', [[1, '.stage-quick'], [2, '.engine-cards'], [3, '.composer label.field'], [4, '.composer-foot']])
  }],
  ['sounds', async () => {
    await go({ page: 'sounds', section: 'audio' }, 2500)
    await snap('sounds', [[1, '.sound-kinds'], [2, '.composer-foot']])
  }],
  ['settings', async () => {
    await go({ page: 'settings', section: 'video' }, 2500)
    await scrollTop()
    await snap('settings', [[1, '.settings-tabs'], [2, '.set-nav'], [3, '#set-pc']])
  }],
  ['settings-access', async () => {
    await go({ page: 'settings', section: 'video' }, 1500)
    await scrollTo('#set-access', 'start', -10)
    await snap('settings-access', [[1, { text: 'Interface size', in: '#set-access *' }]])
  }],
  ['settings-voice', async () => {
    await scrollTo('#set-voicetyping', 'start', -10)
    await snap('settings-voice')
  }],
  ['settings-writer', async () => {
    await scrollTo('#set-writer', 'start', -10)
    await snap('settings-writer')
  }],
  ['settings-providers', async () => {
    await scrollTo('#set-providers', 'start', -10)
    await snap('settings-providers')
  }],
  ['settings-agents', async () => {
    if (await exists('#set-agents')) { await scrollTo('#set-agents', 'start', -10); await snap('settings-agents') }
    else log.push('no #set-agents on this copy')
  }],
  ['settings-incognito', async () => {
    await scrollTo('#set-incoglock', 'start', -10)
    await snap('settings-incognito')
  }],
  ['settings-incogdata', async () => {
    await scrollTo('#set-incogdata', 'start', -10)
    await snap('settings-incogdata')
  }],
  ['settings-about', async () => {
    await scrollTo('#set-about', 'start', -10)
    await snap('settings-about', [[1, { text: 'The guide (PDF)', in: '#set-about a, #set-about button' }]])
  }],
  ['settings-yourpc', async () => {
    await scrollTo('#set-pc', 'start', 280)
    await snap('settings-yourpc')
  }],
  ['incognito-intro', async () => {
    await go({ page: 'home', section: 'video' }, 1500)
    await click('.incognito-switch', 1500)
    await snap('incognito-intro')
    await click({ text: 'Not now', in: 'button' }, 800).catch(() => key('Escape', 'Escape', 27))
  }],
  ['voice-mic', async () => {
    await go({ page: 'create', section: 'video', create: 'video' }, 2000)
    await scrollTo('#create-step-what', 'start', -20)
    await snap('voice-mic', [[1, '.vt-mic']])
  }],
  ['tour', async () => {
    await go({ page: 'library', section: 'video' }, 2000)
    await scrollTop()
    await click('.hero-help .help-btn, .help-btn', 1500)
    for (let i = 0; i < 12; i++) {
      if (await exists({ text: 'The full guide (PDF)', in: '.tour-card a, .tour-card button' })) break
      await click({ text: 'Next', in: '.tour-card button' }, 900).catch(() => {})
    }
    await snap('tour', [[1, '.tour-card'], [2, { text: 'The full guide (PDF)', in: '.tour-card a, .tour-card button' }]])
    await key('Escape', 'Escape', 27)
  }],
  ['chat', async () => {
    await go({ page: 'home', section: 'video' }, 1500)
    await click('.chat-open', 1500)
    await snap('chat', [[1, '.chat-panel']])
    await click('.chat-open', 800).catch(() => {})
  }]
]

async function session(DATA, USER, scenes, extraEnv = {}) {
  const exe = path.join(wt, 'node_modules', 'electron', 'dist', 'electron.exe')
  const env = { ...process.env, IV_STUDIO_DATA: DATA, IV_STUDIO_USER_DATA: USER, IV_STUDIO_COMFY_AUTOSTART: '0', IV_HIVEMIND_EXE: path.join(scratch, 'none.exe'), ...extraEnv }
  const child = spawn(exe, [wt, `--remote-debugging-port=${PORT}`], { env, stdio: 'ignore' })
  try {
    w = await attach()
    await w.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
    // the tours stop blinking for the pictures, and the What's new chip is seen
    await w.run(`localStorage.setItem('iv.toursSeen', JSON.stringify(${JSON.stringify(TOUR_KEYS)})); localStorage.setItem('iv.seenNews', '9.9.9')`)
    await sleep(3000)
    for (const [name, fn] of scenes) {
      if (!fn || !want(name)) continue
      try { await fn() } catch (e) { log.push(`FAIL ${name}: ${e.message}`); console.log(log.at(-1)); await key('Escape', 'Escape', 27).catch(() => {}) }
    }
  } finally {
    const closed = await closeGently()
    if (!closed) log.push('the window did not close by itself')
    await sleep(500)
    void child
  }
}

// ---- first launch: the welcome wizard, on its own fresh copy
if (want('welcome')) {
  const base = path.join(scratch, 'first')
  fs.rmSync(base, { recursive: true, force: true })
  const DATA = path.join(base, 'data'), USER = path.join(base, 'user')
  writeJ(path.join(DATA, 'settings.json'), { comfyUrl: DEAD, ollamaUrl: DEAD, openaiUrl: DEAD, window: { x: 0, y: 0, width: W, height: H } })
  fs.mkdirSync(USER, { recursive: true })
  await session(DATA, USER, [['welcome', async () => {
    await sleep(1500)
    await snap('welcome', [[1, '.welcome-steps'], [2, '.wel-level'], [3, '.welcome-skip']])
  }]])
}

// ---- Find LoRAs with AI, on its own copy: the prompt writer is a stand-in on 127.0.0.1, and this PC's LoRAs, Civitai
// and Hugging Face are stand-in results (IV_STUDIO_TEST_LORAFIND, as the finder's own window check does), so nothing
// reaches a real writer, Civitai or Hugging Face. Download is opened only to show its question, then Not now.
if (['lora-finder', 'lora-finder-download'].some(want)) {
  const base = path.join(scratch, 'finder')
  fs.rmSync(base, { recursive: true, force: true })
  const DATA = path.join(base, 'data'), USER = path.join(base, 'user')
  fs.mkdirSync(USER, { recursive: true })
  const pic = (name, c0, c1) => { const f = path.join(base, 'pics', `${name}.png`); fs.mkdirSync(path.dirname(f), { recursive: true }); execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `gradients=s=320x420:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=320:y1=420:nb_colors=2`, '-frames:v', '1', f]); return f }
  const dataUrl = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`
  const P = { neon: pic('neon', '0xff2a8a', '0x1a0b3d'), rain: pic('rain', '0x4a6aff', '0x0a1020'), glow: pic('glow', '0x9a4aff', '0x200a3a'), night: pic('night', '0xffc04a', '0x101020') }
  const MB = 1024 * 1024
  const civ = (id, name, words, size, downloads, likes, picture) => ({ id, name, creator: 'stand-in', tags: ['style'], downloads, likes, mature: false, version: { id: id * 10, name: 'v1', baseModel: 'MiniMax H3', trainedWords: words }, file: { id: id * 100, name: `${name.replace(/\W+/g, '_')}.safetensors`, size: size * MB, sha256: `standin${id}` }, previews: [{ url: dataUrl(picture), type: 'image', mature: false }], installed: false })
  const { RECOMMENDED } = await import(pathToFileURL(path.join(wt, 'src', 'service', 'recommended.js')).href)
  const STAND = path.join(base, 'lorafind-standin.json')
  writeJ(STAND, {
    yours: [{ name: 'Styles\\neon_city_h3.safetensors', file: null, size: 151 * MB, sha256: 'standin701', civitai: { modelId: 701, versionId: 7010, name: 'Neon City Nights (stand-in)', version: 'v2', baseModel: 'MiniMax H3', trainedWords: ['neon city'], mature: false, preview: { file: P.neon, type: 'image' } }, checked: new Date().toISOString(), family: 'h3', h3: true, prefs: {} }],
    civitai: [civ(801, 'Rain Soaked Streets (stand-in)', ['rain soaked'], 152, 8400, 610, P.rain), civ(802, 'Neon Glow (stand-in)', ['neon glow'], 300, 15200, 1300, P.glow), civ(805, 'Night City Lights (stand-in)', ['night lights'], 151, 1900, 88, P.night)],
    hf: [{ id: 'stand-in/neon-rain-h3-lora', tags: ['lora', 'base_model:adapter:MiniMaxAI/MiniMax-H3', 'license:apache-2.0'], downloads: 320, likes: 12 }],
    recommended: { list: RECOMMENDED, onDisk: {} }
  })
  const writer = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const json = (v) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)))
    const u = new URL(req.url, 'http://x')
    if (u.pathname === '/v1/models') return json({ data: [{ id: 'stand-in-writer' }] })
    if (u.pathname !== '/v1/chat/completions') return (res.writeHead(404), res.end())
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    const system = body.messages?.[0]?.content || ''
    const user = body.messages?.at(-1)?.content || ''
    let answer
    if (/search plan/.test(system)) answer = { kind: 'style', words: ['neon city', 'rain', 'night lights'], look: 'Wet night streets lit by neon signs.' }
    else {
      const lines = [...user.matchAll(/^(c\d+): ([^|]+) \| ([^|\n]+)(.*)$/gm)].map((m) => ({ id: m[1], name: m[3].trim() }))
      answer = { picks: lines.slice(0, 6).map((l) => ({ id: l.id, why: `${l.name.replace(/ \(stand-in\)$/, '')} brings neon and wet night streets, right for a rainy city.` })) }
    }
    json({ choices: [{ message: { role: 'assistant', content: JSON.stringify(answer) } }] })
  })
  await new Promise((r) => writer.listen(0, '127.0.0.1', r))
  writeJ(path.join(DATA, 'settings.json'), {
    onboarded: new Date().toISOString(), comfyUrl: DEAD, ollamaUrl: DEAD, window: { x: 0, y: 0, width: W, height: H },
    livePreview: false, describeLibrary: false, promptEngine: 'openai', openaiUrl: `http://127.0.0.1:${writer.address().port}/v1`, openaiModel: 'stand-in-writer',
    civitaiKey: 'guide-placeholder-not-a-key', h3Terms: { version: '2026-11-10', at: new Date().toISOString() }
  })
  const waitFor = async (expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await w.run(expr).catch(() => false)) return true; await sleep(300) } return false }
  await session(DATA, USER, [
    ['lora-finder', async () => {
      await go({ page: 'loras', section: 'video' }, 2500)
      await click('.lora-find-page', 1200)
      await typeInto('.lora-finder textarea', 'rainy neon city')
      await click('.lora-finder .lf-go .btn-primary', 500)
      if (!(await waitFor(`document.querySelectorAll('.lf-card').length > 0`))) throw new Error('no cards came back')
      await sleep(1200)
      await snap('lora-finder', [[1, '.lora-finder .lf-ask-box'], [2, '.lf-plan'], [3, '.lf-card .lf-why'], [4, '.lf-card .lf-buttons']])
    }],
    ['lora-finder-download', async () => {
      await click({ text: 'Download', in: '.lf-card .lf-buttons button' }, 700)
      await snap('lora-finder-download', [[1, '.lf-ask']])
      await click({ text: 'Not now', in: '.lf-ask button' }, 500)
      await key('Escape', 'Escape', 27)
    }]
  ], { IV_STUDIO_TEST_LORAFIND: STAND })
  writer.close()
}
// ---- everything else, on a seeded copy
if (!only || [...only].some((n) => !n.startsWith('lora-finder'))) {
const base = path.join(scratch, 'seeded')
fs.rmSync(base, { recursive: true, force: true })
const DATA = path.join(base, 'data'), USER = path.join(base, 'user')
fs.mkdirSync(USER, { recursive: true })
const seeded = seed(DATA)
await seedFilm(DATA, seeded)
await session(DATA, USER, SCENES)
}

writeJ(path.join(OUT, 'markers.json'), markers)
fs.writeFileSync(path.join(scratch, 'guide-shoot-log.txt'), log.join('\n'))
console.log(`\n${log.filter((l) => l.startsWith('ok')).length} pictures; problems:\n${log.filter((l) => !l.startsWith('ok')).join('\n') || 'none'}`)
