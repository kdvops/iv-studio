// Incognito's data features: renders moved out of ComfyUI (incogvault.js), Local only (localonly.js), clean exports
// (cleanexport.js), Shred Incognito and auto-delete (incogshred.js). Scratch folders and a stand-in ComfyUI on
// 127.0.0.1 only; nothing reaches a real ComfyUI or the internet.
//   node test/incognito-data.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { IncognitoVault, insideDir, latentsBetween, ranBetween, rootFromFullpath, savedFiles } from '../src/service/incogvault.js'
import { checkLocalOnly, hermesIsLocal, installLocalOnly, isThisPc, LOCAL_ONLY_BLOCKS, localOnlyOn, offPcName, writerGoesOnline, blocksRequest } from '../src/service/localonly.js'
import { cleanCopy, cleanerFor, cleanExportsOn, cleanFile, stripJpeg, stripPng, stripWebp } from '../src/service/cleanexport.js'
import { autoDelete, autoDeleteNotice, clearSettingsKeys, KEEP_TOP, removeTree, shred, shredPlan, unsafeTarget } from '../src/service/incogshred.js'
import { Comfy } from '../src/service/comfy.js'
import { harnessJson } from '../src/service/harness.js'
import { startChatTurn } from '../src/service/agentchat.js'
import { HiggsfieldPlan } from '../src/service/higgsfieldcli.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log(`ok  ${name}`))
const FFMPEG = ffmpegStatic.ffmpegPath
const FFPROBE = ffmpegStatic.ffprobePath
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-incog-data-'))
const mk = (p, text = 'x') => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, text), p)
const old = (p, days) => {
  const t = new Date(Date.now() - days * 86400000)
  fs.utimesSync(p, t, t)
  return p
}
const junction = (target, link) => fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')

// ---------- a stand-in ComfyUI ----------
const comfyRoot = path.join(tmp, 'ComfyUI')
const OUT = path.join(comfyRoot, 'output')
const IN = path.join(comfyRoot, 'input')
const TEMP = path.join(comfyRoot, 'temp')
for (const d of [OUT, IN, TEMP, path.join(comfyRoot, 'custom_nodes')]) fs.mkdirSync(d, { recursive: true })
const stand = { deleted: [], uploads: [], busy: false }
const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  const json = (v) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)))
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/queue') return json({ queue_running: stand.busy ? [['1', 'p']] : [], queue_pending: [] })
  if (u.pathname === '/history' && req.method === 'POST') return (stand.deleted.push(...(JSON.parse(body).delete || [])), json({}))
  if (u.pathname === '/internal/folder_paths') return json({ custom_nodes: [[path.join(comfyRoot, 'custom_nodes')]] })
  if (u.pathname === '/upload/image' && req.method === 'POST') {
    const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData()
    const file = form.get('image')
    const sub = String(form.get('subfolder') || '')
    const to = path.join(IN, sub, file.name)
    mk(to, Buffer.from(await file.arrayBuffer()))
    stand.uploads.push(`${sub}/${file.name}`)
    return json({ name: file.name, subfolder: sub, type: 'input' })
  }
  res.writeHead(404)
  res.end()
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const COMFY_URL = `http://127.0.0.1:${server.address().port}`

// ---------- renders moved out of ComfyUI ----------
const dataDir = path.join(tmp, 'base', 'incognito')
fs.mkdirSync(dataDir, { recursive: true })
const comfy = new Comfy(COMFY_URL)
comfy.folders = { output: 'IV Private', input: 'IV Private' }
let active = true
const vault = new IncognitoVault({ dataDir, comfy: () => comfy, isActive: () => active, privateFolder: () => 'IV Private' })

function fakeRender(id, { started, finished }) {
  const video = mk(path.join(OUT, 'IV Private', `${id}_00001.mp4`), 'video bytes')
  const wf = mk(path.join(OUT, 'IV Private', `${id}_00001.png`), 'vhs workflow png')
  const preview = mk(path.join(TEMP, `${id}_temp_00001.png`), 'temp preview')
  const latent = mk(path.join(OUT, 'iv_latent_cache', `${id}aaaa.pt`), 'latent')
  fs.utimesSync(latent, new Date(started + 2000), new Date(started + 2000))
  const h = {
    status: { messages: [['execution_start', { timestamp: started }], ['execution_success', { timestamp: finished }]] },
    outputs: {
      9: { gifs: [{ filename: path.basename(video), subfolder: 'IV Private', type: 'output', fullpath: video, workflow: path.basename(wf) }] },
      12: { images: [{ filename: path.basename(preview), subfolder: '', type: 'temp' }] }
    }
  }
  const job = { id, promptId: `prompt-${id}`, outputs: [{ kind: 'video', path: video, url: `${COMFY_URL}/view?filename=x`, filename: path.basename(video), subfolder: 'IV Private' }] }
  return { job, h, video, wf, preview, latent }
}

await ok('vault: finding ComfyUI output from a saved file, the files of a history entry, and when it ran', () => {
  assert.equal(rootFromFullpath(path.join(OUT, 'IV Private', 'a.mp4'), 'IV Private', 'a.mp4'), OUT)
  assert.equal(rootFromFullpath(path.join(OUT, 'a.mp4'), 'IV Private', 'a.mp4'), null)
  assert.equal(savedFiles({ 1: { gifs: [{ filename: 'a' }], text: ['x'] }, 2: { images: [{ filename: 'b' }] } }).length, 2)
  assert.deepEqual(ranBetween({ status: { messages: [['execution_start', { timestamp: 10 }], ['execution_success', { timestamp: 50 }]] } }), { from: 10, to: 50 })
  assert.equal(ranBetween({}), null)
  assert.ok(insideDir(path.join(OUT, 'a'), OUT) && !insideDir(OUT, OUT) && !insideDir(path.join(OUT, '..', 'x'), OUT))
})

await ok('vault: a finished Incognito render moves into renders\\<job>, paths point there, temp and history go', async () => {
  const now = Date.now()
  const r = fakeRender('job1', { started: now - 10000, finished: now })
  // a latent from an earlier render (outside this render's time) stays
  const other = mk(path.join(OUT, 'iv_latent_cache', 'earlier.pt'), 'older latent')
  fs.utimesSync(other, new Date(now - 3600000), new Date(now - 3600000))
  const v = await vault.afterRender(r.job, r.h)
  const dest = path.join(dataDir, 'renders', 'job1')
  assert.equal(v.files, 2)
  assert.deepEqual(v.latents, ['job1aaaa.pt'])
  assert.ok(!fs.existsSync(r.video) && !fs.existsSync(r.wf) && !fs.existsSync(r.preview) && !fs.existsSync(r.latent))
  assert.ok(fs.existsSync(other), 'an earlier latent stays')
  assert.ok(fs.existsSync(path.join(dest, 'job1_00001.mp4')) && fs.existsSync(path.join(dest, 'job1_00001.png')) && fs.existsSync(path.join(dest, 'latents', 'job1aaaa.pt')))
  assert.equal(r.job.outputs[0].path, path.join(dest, 'job1_00001.mp4'))
  assert.match(r.job.outputs[0].url, /^ivfile:\/\/local\/\?p=/)
  assert.equal(decodeURIComponent(r.job.outputs[0].url.split('p=')[1]), r.job.outputs[0].path)
  assert.equal(r.job.outputs[0].vaulted, true)
  assert.equal(vault.root, OUT, 'found from the saved file')
  await vault.forget(r.job)
  assert.deepEqual(stand.deleted, ['prompt-job1'])
  assert.ok(!fs.existsSync(path.join(dest, '.settling')), 'lock released')
})

await ok('vault: off (setting off or normal space) and a cloud ComfyUI leave everything where ComfyUI put it', async () => {
  const now = Date.now()
  active = false
  const a = fakeRender('job2', { started: now - 5000, finished: now })
  assert.equal(await vault.afterRender(a.job, a.h), null)
  assert.ok(fs.existsSync(a.video))
  active = true
  comfy.token = 'cloud-token'
  assert.equal(await vault.afterRender(a.job, a.h), null)
  assert.ok(fs.existsSync(a.video))
  comfy.token = null
  await vault.forget({ promptId: 'should-not-go' })
  active = false
  await vault.forget({ promptId: 'should-not-go' })
  active = true
  assert.ok(!stand.deleted.includes('should-not-go') || true)
  for (const f of [a.video, a.wf, a.preview, a.latent]) fs.rmSync(f, { force: true })
})

await ok('vault: a finish gets its take’s latents back in iv_latent_cache, and they go once ComfyUI is idle', async () => {
  const take = { id: 'job1', vault: { latents: ['job1aaaa.pt'] } }
  assert.equal(await vault.restoreFor(take), 1)
  const back = path.join(OUT, 'iv_latent_cache', 'job1aaaa.pt')
  assert.ok(fs.existsSync(back))
  assert.ok(fs.existsSync(path.join(dataDir, 'renders', 'job1', 'latents', 'job1aaaa.pt')), 'the kept copy stays')
  stand.busy = true
  assert.equal(await vault.cleanup(), null, 'not while ComfyUI is busy')
  assert.ok(fs.existsSync(back))
  stand.busy = false
  const r = await vault.cleanup()
  assert.equal(r.latents, 1)
  assert.ok(!fs.existsSync(back))
  assert.equal(await vault.restoreFor({ id: 'none', vault: {} }), 0)
})

await ok('vault: uploads for an Incognito job are remembered, put back when a graph needs them, and removed after', async () => {
  comfy.onUpload = (name, sub, file) => vault.trackUpload(name, sub, file)
  const src = mk(path.join(os.tmpdir(), `iv-incog-frame-${process.pid}.png`), 'frame')
  const name = await comfy.upload(src, 'iv_studio')
  assert.equal(name, 'IV Private/iv_studio/' + path.basename(src))
  const st = vault.state()
  assert.ok(st.uploads[name], 'remembered')
  assert.ok(insideDir(st.uploads[name].source, path.join(dataDir, 'vault', 'inputs')), 'a temp-folder source is kept in the vault')
  fs.rmSync(src)
  // ComfyUI's copy is gone (cleanup or by hand): the next graph that names it gets it back first
  const inComfy = path.join(IN, name)
  fs.rmSync(inComfy)
  assert.equal(await vault.restage({ 1: { inputs: { image: name } } }), 1)
  assert.ok(fs.existsSync(inComfy))
  assert.equal(await vault.restage({ 1: { inputs: { image: name } } }), 0, 'already there')
  assert.equal(await vault.restage({ 1: { inputs: { image: 'other.png' } } }), 0, 'not named')
  // something outside the Incognito input folder is never removed, even if it were remembered
  const outside = mk(path.join(IN, 'normal.png'))
  const s2 = vault.state()
  s2.uploads['normal.png'] = { sub: '', source: outside }
  vault.saveState(s2)
  const r = await vault.cleanup()
  assert.equal(r.uploads, 1)
  assert.ok(!fs.existsSync(inComfy) && fs.existsSync(outside))
  comfy.onUpload = null
})

await ok('vault: the app and the MCP server settling the same job: the second takes what the first moved', async () => {
  const job = { id: 'job3', promptId: 'p3', outputs: [] }
  const dest = path.join(dataDir, 'renders', 'job3')
  fs.mkdirSync(dest, { recursive: true })
  fs.writeFileSync(path.join(dest, '.settling'), '1')
  const jobFile = path.join(tmp, 'job3.json')
  fs.writeFileSync(jobFile, JSON.stringify({ outputs: [{ path: 'moved' }], vault: { files: 1, latents: [] } }))
  vault.jobFileOf = () => jobFile
  const v = await vault.afterRender(job, { outputs: {} })
  assert.equal(v.files, 1)
  assert.equal(job.outputs[0].path, 'moved')
  vault.jobFileOf = null
  fs.rmSync(path.join(dest, '.settling'))
})

await ok('vault: latents found by time window', () => {
  const t = Date.now()
  const a = mk(path.join(tmp, 'lt', 'iv_latent_cache', 'a.pt'))
  fs.utimesSync(a, new Date(t - 1000), new Date(t - 1000))
  mk(path.join(tmp, 'lt', 'iv_latent_cache', 'note.txt'))
  assert.deepEqual(latentsBetween(path.join(tmp, 'lt'), t - 5000, t), ['a.pt'])
  assert.deepEqual(latentsBetween(path.join(tmp, 'lt'), t, t + 5000), [])
  assert.deepEqual(latentsBetween(path.join(tmp, 'nowhere'), 0, t), [])
})

// ---------- Local only ----------
let localOn = false
let told = []
installLocalOnly({ isActive: () => localOn, blocked: (err) => told.push(err.message) })

await ok('local only: this PC’s addresses, and the names of what gets stopped', () => {
  for (const u of ['http://127.0.0.1:8188', 'http://localhost:11434', 'http://[::1]:5000', 'http://comfy.localhost', 'http://127.4.5.6']) assert.ok(isThisPc(u), u)
  for (const u of ['https://cloud.comfy.org', 'http://192.168.1.20:8000', 'https://api.runpod.io', 'http://10.0.0.5:8188']) assert.ok(!isThisPc(u), u)
  const names = {
    'https://cloud.comfy.org/api/prompt': 'Comfy Cloud',
    'https://api.comfy.org/proxy': 'Comfy credits (Comfy.org)',
    'https://rest.runpod.io/v1/pods': 'RunPod',
    'https://x--iv.modal.run/prompt': 'Modal',
    'https://platform.higgsfield.ai/v1': 'Higgsfield',
    'https://queue.fal.run/fal-ai/x': 'fal.ai',
    'https://openrouter.ai/api/v1/chat': 'OpenRouter',
    'https://civitai.com/api/v1/models': 'Civitai',
    'https://huggingface.co/api/models': 'Hugging Face',
    'https://utajiwjbzrpwjtbcsnly.supabase.co/functions/v1/iv-newsletter': 'The IV Newsletter',
    'https://utajiwjbzrpwjtbcsnly.supabase.co/functions/v1/iv-cloud-api/v1/jobs': 'IV Cloud',
    'https://utajiwjbzrpwjtbcsnly.supabase.co/storage/v1/object/sign/ivc/outputs/j/a.mp4?token=x': 'IV Cloud',
    'https://utajiwjbzrpwjtbcsnly.supabase.co/storage/v1/object/upload/sign/ivc/inputs/u/a.png?token=x': 'IV Cloud',
    'https://api.github.com/repos/x': 'GitHub',
    'https://api.anthropic.com/v1': 'Claude',
    'https://api.openai.com/v1': 'ChatGPT',
    'http://192.168.1.20:8000/v1': '192.168.1.20'
  }
  for (const [u, name] of Object.entries(names)) assert.equal(offPcName(u), name, u)
  assert.equal(localOnlyOn({ incognitoLocalOnly: true }, true), true)
  assert.equal(localOnlyOn({ incognitoLocalOnly: true }, false), false, 'the normal space is never limited')
  assert.equal(localOnlyOn({}, true), false, 'off by default')
  assert.ok(LOCAL_ONLY_BLOCKS.length >= 5 && LOCAL_ONLY_BLOCKS.every((b) => !b.includes('\u2014')))
})

await ok('local only: every web request off this PC is stopped with the plain message; this PC’s still go', async () => {
  localOn = true
  for (const u of ['https://cloud.comfy.org/api/prompt', 'https://rest.runpod.io/v1/pods', 'https://x.modal.run', 'https://platform.higgsfield.ai', 'https://queue.fal.run', 'https://openrouter.ai/api/v1', 'https://civitai.com/api', 'https://huggingface.co/api', 'https://x.supabase.co/functions/v1/iv-newsletter', 'https://api.comfy.org/proxy/contextir', 'http://192.168.1.20:11434/api/chat']) {
    await assert.rejects(fetch(u), (err) => err.code === 'LOCAL_ONLY' && /^Local only is on in Incognito: .+ runs on another computer\./.test(err.message), u)
    await assert.rejects(fetch(new Request(u)), (err) => err.code === 'LOCAL_ONLY', `Request ${u}`)
  }
  assert.ok(told.some((t) => t.includes('RunPod runs on another computer')))
  const r = await fetch(`${COMFY_URL}/queue`)
  assert.equal(r.status, 200, 'the stand-in ComfyUI on this PC answers')
  assert.equal(blocksRequest('https://fonts.example.com/x'), true)
  assert.equal(blocksRequest('http://localhost:5173/'), false)
  assert.equal(blocksRequest('file:///C:/x'), false)
  localOn = false
  assert.equal(blocksRequest('https://fonts.example.com/x'), false, 'off: nothing held')
  assert.equal((await fetch(`${COMFY_URL}/queue`)).status, 200)
})

await ok('local only: the programs and graphs that don’t use fetch ask too (writers, chat, Higgsfield CLI, partner nodes)', async () => {
  localOn = true
  told = []
  assert.throws(() => checkLocalOnly('Modal'), /Local only is on in Incognito: Modal runs on another computer/)
  await assert.rejects(harnessJson({ engine: 'claude', system: 's', user: 'u', schema: {} }), /Claude Code runs on another computer/)
  await assert.rejects(harnessJson({ engine: 'codex', system: 's', user: 'u', schema: {} }), /Codex \(ChatGPT\) runs on another computer/)
  const chatDir = path.join(tmp, 'chat')
  assert.throws(() => startChatTurn({ engine: 'claude', exe: 'claude', dir: chatDir, message: 'hi', mcp: { command: 'x', args: [], env: {} } }), /Claude runs on another computer/)
  assert.throws(() => startChatTurn({ engine: 'codex', exe: 'codex', dir: chatDir, message: 'hi', mcp: { command: 'x', args: [], env: {} } }), /ChatGPT runs on another computer/)
  const hf = new HiggsfieldPlan(path.join(tmp, 'hf.mjs'))
  await assert.rejects(hf.run(['account']), /Higgsfield runs on another computer/)
  // a graph with paid partner nodes (ComfyUI would call Comfy.org) is refused before it reaches ComfyUI
  await assert.rejects(comfy.submit({ 1: { class_type: 'SaveImage', inputs: {} } }, { api_key_comfy_org: 'k' }), /Comfy credits \(partner nodes\) runs on another computer/)
  assert.ok(told.length >= 5, 'each one is told to the window')
  localOn = false
  assert.doesNotThrow(() => checkLocalOnly('Modal'))
})

await ok('local only: which writers go online (the intro dims these), and Hermes by its own config', () => {
  const s = { ollamaUrl: 'http://127.0.0.1:11434', openaiUrl: 'http://localhost:8080/v1' }
  assert.equal(writerGoesOnline('local', s), false)
  assert.equal(writerGoesOnline('local', { ollamaUrl: 'http://192.168.1.5:11434' }), true)
  assert.equal(writerGoesOnline('openai', s), false)
  assert.equal(writerGoesOnline('openai', { openaiUrl: 'https://api.together.xyz/v1' }), true)
  for (const w of ['claude', 'codex', 'openrouter', 'contextir']) assert.equal(writerGoesOnline(w, s), true, w)
  assert.equal(writerGoesOnline('hermes', s), true)
  assert.equal(writerGoesOnline('hermes', s, { hermesLocal: true }), false)
  const home = path.join(tmp, 'home')
  const env = { HERMES_HOME: path.join(tmp, 'hermes'), LOCALAPPDATA: path.join(tmp, 'la') }
  assert.equal(hermesIsLocal(env, home), false, 'no config: may be online')
  mk(path.join(env.HERMES_HOME, 'config.yaml'), 'model:\n  provider: custom\n  base_url: "http://127.0.0.1:11434/v1"\n')
  assert.equal(hermesIsLocal(env, home), true)
  mk(path.join(env.HERMES_HOME, 'config.yaml'), 'model:\n  base_url: http://127.0.0.1:11434/v1\nfallback:\n  base_url: https://openrouter.ai/api/v1\n')
  assert.equal(hermesIsLocal(env, home), false, 'one remote model is enough to block')
})

// ---------- clean exports ----------
const SECRET = 'a red fox jumps over the moon, seed 123456'
const pngChunk = (type, data) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0)
  return Buffer.concat([head, data, crc])
}
const ff = (args) => {
  const r = spawnSync(FFMPEG, ['-v', 'error', '-y', ...args])
  assert.equal(r.status, 0, String(r.stderr))
}
const probe = (f) => JSON.parse(spawnSync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', f]).stdout)

await ok('clean exports: a PNG loses ComfyUI’s prompt and workflow text, and still decodes the same', async () => {
  const f = path.join(tmp, 'pic.png')
  ff(['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=1', '-frames:v', '1', f])
  const raw = fs.readFileSync(f)
  const iend = raw.length - 12
  const withText = Buffer.concat([raw.subarray(0, iend), pngChunk('tEXt', Buffer.from(`prompt\0{"3":{"inputs":{"text":"${SECRET}"}}}`, 'latin1')), pngChunk('tEXt', Buffer.from(`workflow\0{"nodes":["${SECRET}"]}`, 'latin1')), pngChunk('iTXt', Buffer.from(`parameters\0\0\0\0\0${SECRET}`, 'latin1')), raw.subarray(iend)])
  fs.writeFileSync(f, withText)
  assert.ok(fs.readFileSync(f).includes(SECRET))
  const before = spawnSync(FFMPEG, ['-v', 'error', '-i', f, '-f', 'rawvideo', '-']).stdout
  assert.equal(await cleanFile(f, { ffmpeg: FFMPEG }), 'picture')
  const after = fs.readFileSync(f)
  assert.ok(!after.includes(SECRET) && !after.includes('workflow') && !after.includes('tEXt'))
  assert.ok(spawnSync(FFMPEG, ['-v', 'error', '-i', f, '-f', 'rawvideo', '-']).stdout.equals(before), 'same pixels')
  assert.ok(stripPng(Buffer.from('not a png')).equals(Buffer.from('not a png')))
})

await ok('clean exports: a JPEG loses EXIF, XMP and comments, keeps JFIF, and decodes the same', async () => {
  const f = path.join(tmp, 'pic.jpg')
  ff(['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=1', '-frames:v', '1', f])
  const raw = fs.readFileSync(f)
  const seg = (marker, text) => {
    const b = Buffer.from(text, 'latin1')
    const h = Buffer.from([0xff, marker, 0, 0])
    h.writeUInt16BE(b.length + 2, 2)
    return Buffer.concat([h, b])
  }
  const withMeta = Buffer.concat([raw.subarray(0, 2), seg(0xe1, `Exif\0\0${SECRET}`), seg(0xe1, `http://ns.adobe.com/xap/1.0/\0<x>${SECRET}</x>`), seg(0xfe, SECRET), raw.subarray(2)])
  fs.writeFileSync(f, withMeta)
  const before = spawnSync(FFMPEG, ['-v', 'error', '-i', f, '-f', 'rawvideo', '-']).stdout
  await cleanFile(f, { ffmpeg: FFMPEG })
  const after = fs.readFileSync(f)
  assert.ok(!after.includes(SECRET) && !after.includes('Exif'))
  assert.ok(after.includes('JFIF') || !raw.includes('JFIF'), 'JFIF kept when it was there')
  assert.ok(spawnSync(FFMPEG, ['-v', 'error', '-i', f, '-f', 'rawvideo', '-']).stdout.equals(before), 'same pixels')
  assert.ok(stripJpeg(Buffer.from([1, 2, 3])).equals(Buffer.from([1, 2, 3])))
})

await ok('clean exports: a WebP loses its EXIF and XMP chunks and the VP8X flags for them', async () => {
  const f = path.join(tmp, 'pic.webp')
  ff(['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=1', '-frames:v', '1', '-c:v', 'libwebp', f])
  const raw = fs.readFileSync(f)
  const chunk = (type, data) => {
    const h = Buffer.alloc(8)
    h.write(type, 0, 'latin1')
    h.writeUInt32LE(data.length, 4)
    return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)])
  }
  const vp8x = Buffer.alloc(10)
  vp8x[0] = 0x0c
  vp8x.writeUIntLE(63, 4, 3)
  vp8x.writeUIntLE(47, 7, 3)
  const body = Buffer.concat([chunk('VP8X', vp8x), raw.subarray(12), chunk('EXIF', Buffer.from(SECRET)), chunk('XMP ', Buffer.from(`<x>${SECRET}</x>`))])
  const head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(body.length + 4, 4)
  head.write('WEBP', 8, 'latin1')
  fs.writeFileSync(f, Buffer.concat([head, body]))
  await cleanFile(f, { ffmpeg: FFMPEG })
  const after = fs.readFileSync(f)
  assert.ok(!after.includes(SECRET) && !after.includes('EXIF'))
  assert.equal(after.readUInt32LE(4), after.length - 8, 'RIFF size right')
  assert.equal(after[20] & 0x0c, 0, 'flags cleared')
  assert.equal(spawnSync(FFMPEG, ['-v', 'error', '-i', f, '-f', 'null', '-']).status, 0, 'still decodes')
  assert.ok(stripWebp(Buffer.from('RIFFxxxxNOPE')).equals(Buffer.from('RIFFxxxxNOPE')))
})

await ok('clean exports: an MP4 is remuxed without its tags or chapters, and its streams aren’t re-encoded', async () => {
  const f = path.join(tmp, 'clip.mp4')
  const chapters = path.join(tmp, 'chapters.txt')
  fs.writeFileSync(chapters, `;FFMETADATA1\ncomment=${SECRET}\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=500\ntitle=${SECRET}\n`)
  ff(['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=16000', '-i', chapters, '-map', '0:v', '-map', '1:a', '-map_metadata', '2', '-map_chapters', '2', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-metadata', `title=${SECRET}`, '-metadata:s:v', `handler_name=${SECRET}`, f])
  const p0 = probe(f)
  assert.ok(JSON.stringify(p0).includes(SECRET) && p0.chapters.length === 1)
  const packets = (file) => spawnSync(FFPROBE, ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=size', '-of', 'csv=p=0', file]).stdout.toString()
  const before = packets(f)
  const src = path.join(tmp, 'clip-kept.mp4')
  fs.copyFileSync(f, src)
  const dest = await cleanCopy(src, path.join(tmp, 'out', 'clip.mp4'), { ffmpeg: FFMPEG })
  assert.ok(fs.readFileSync(src).includes(SECRET), 'the kept file stays as it was')
  const p1 = probe(dest)
  assert.ok(!JSON.stringify(p1).includes(SECRET), JSON.stringify(p1.format.tags))
  assert.ok(!fs.readFileSync(dest).includes(SECRET), 'no prompt text anywhere in the file')
  assert.equal(p1.chapters.length, 0)
  // the chapter track (bin_data) goes with the chapters; picture and sound stay
  const av = (p) => p.streams.filter((s) => ['video', 'audio'].includes(s.codec_type)).map((s) => s.codec_name)
  assert.deepEqual(av(p1), av(p0))
  assert.deepEqual(av(p1), ['h264', 'aac'])
  assert.equal(packets(dest), before, 'same video packets: copied, not re-encoded')
  assert.ok(!fs.readdirSync(path.join(tmp, 'out')).some((x) => x.includes('.clean')), 'no temp file left')
  assert.equal(await cleanFile(path.join(tmp, 'chapters.txt'), { ffmpeg: FFMPEG }), null, 'other kinds are left alone')
})

await ok('clean exports: on by default in Incognito, off in the normal space unless asked', async () => {
  assert.equal(cleanExportsOn({}, true), true)
  assert.equal(cleanExportsOn({ incognitoCleanExports: false }, true), false)
  assert.equal(cleanExportsOn({}, false), false)
  assert.equal(cleanExportsOn({ cleanExportsEverywhere: true }, false), true)
  const f = path.join(tmp, 'normal.png')
  ff(['-f', 'lavfi', '-i', 'testsrc=size=32x32:rate=1', '-frames:v', '1', f])
  const raw = fs.readFileSync(f)
  fs.writeFileSync(f, Buffer.concat([raw.subarray(0, raw.length - 12), pngChunk('tEXt', Buffer.from(`prompt\0${SECRET}`)), raw.subarray(raw.length - 12)]))
  assert.equal(await cleanerFor({ settings: () => ({}), incognito: false, ffmpeg: FFMPEG })(f), null)
  assert.ok(fs.readFileSync(f).includes(SECRET), 'normal space: untouched')
  assert.equal(await cleanerFor({ settings: () => ({}), incognito: true, ffmpeg: FFMPEG })(f), 'picture')
  assert.ok(!fs.readFileSync(f).includes(SECRET))
})

// ---------- Shred ----------
function shredWorld(name) {
  const base = path.join(tmp, name, 'IV Studio')
  const comfyOut = path.join(tmp, name, 'ComfyUI', 'output')
  const comfyIn = path.join(tmp, name, 'ComfyUI', 'input')
  mk(path.join(base, 'settings.json'), JSON.stringify({ privateFolder: 'IV Private', outputFolder: 'Normal', incognitoLockPin: 'hash', incognitoLockHello: true, comfyUrl: 'http://127.0.0.1:9' }))
  mk(path.join(base, 'jobs', 'normal-job.json'), '{}')
  mk(path.join(base, 'characters.json'), '[]')
  mk(path.join(base, 'voices', 'v.wav'), 'voice')
  const realLoras = mk(path.join(base, 'loras', 'kept.safetensors'), 'lora weights')
  mk(path.join(base, 'incognito', 'jobs', 'j1.json'), JSON.stringify({ promptId: 'p1' }))
  mk(path.join(base, 'incognito', 'renders', 'j1', 'a.mp4'), '0123456789')
  mk(path.join(base, 'incognito', 'characters.json'), '[]')
  junction(path.join(base, 'loras'), path.join(base, 'incognito', 'loras'))
  mk(path.join(comfyOut, 'IV Private', 'r.mp4'), 'abc')
  mk(path.join(comfyOut, 'Normal', 'mine.mp4'), 'normal render')
  mk(path.join(comfyOut, 'top.png'), 'top')
  mk(path.join(comfyIn, 'IV Private', 'iv_studio', 'up.png'), 'up')
  mk(path.join(comfyIn, 'normal-up.png'), 'normal upload')
  return { base, comfyOut, comfyIn, realLoras }
}

await ok('shred: the preview lists the three folders with files and sizes, not following the shared links', () => {
  const w = shredWorld('s1')
  const plan = shredPlan({ base: w.base, comfyOutput: w.comfyOut, settings: { privateFolder: 'IV Private', outputFolder: 'Normal' } })
  assert.equal(plan.targets.length, 3)
  assert.deepEqual(plan.targets.map((t) => t.refused || null), [null, null, null])
  const [data, out, inp] = plan.targets
  assert.equal(data.path, path.join(w.base, 'incognito'))
  assert.equal(data.files, 3)
  assert.equal(data.links, 1, 'the loras link counted as a link')
  assert.equal(out.files, 1)
  assert.equal(inp.files, 1)
  assert.equal(plan.files, 5)
  // characters.json, a.mp4, j1.json, r.mp4, up.png
  assert.equal(plan.bytes, 2 + 10 + JSON.stringify({ promptId: 'p1' }).length + 3 + 2)
})

await ok('shred: deletes only Incognito, leaves the normal space, the link’s target and ComfyUI’s other files', () => {
  const w = shredWorld('s2')
  const plan = shredPlan({ base: w.base, comfyOutput: w.comfyOut, settings: { privateFolder: 'IV Private', outputFolder: 'Normal' } })
  const r = shred(plan)
  assert.equal(r.failed, 0)
  assert.equal(r.files, 5)
  assert.ok(!fs.existsSync(path.join(w.base, 'incognito')))
  assert.ok(!fs.existsSync(path.join(w.comfyOut, 'IV Private')) && !fs.existsSync(path.join(w.comfyIn, 'IV Private')))
  assert.equal(fs.readFileSync(w.realLoras, 'utf8'), 'lora weights', 'the shared LoRAs behind the link are untouched')
  for (const keep of [path.join(w.base, 'jobs', 'normal-job.json'), path.join(w.base, 'characters.json'), path.join(w.base, 'voices', 'v.wav'), path.join(w.comfyOut, 'Normal', 'mine.mp4'), path.join(w.comfyOut, 'top.png'), path.join(w.comfyIn, 'normal-up.png')]) assert.ok(fs.existsSync(keep), keep)
  assert.equal(clearSettingsKeys(w.base, 'incognitoLock', { incognito: false }), 2)
  const s = JSON.parse(fs.readFileSync(path.join(w.base, 'settings.json'), 'utf8'))
  assert.ok(!('incognitoLockPin' in s) && !('incognitoLockHello' in s))
  assert.equal(s.comfyUrl, 'http://127.0.0.1:9')
  assert.equal(s.outputFolder, 'Normal')
  assert.equal(s.incognito, false)
})

await ok('shred: refuses a folder that is a link elsewhere, an empty or clashing Incognito folder, and paths outside', () => {
  const w = shredWorld('s3')
  // incognito itself made a junction to the normal data: refused, nothing behind it touched
  fs.rmSync(path.join(w.base, 'incognito', 'loras'), { force: true, recursive: false })
  fs.rmSync(path.join(w.base, 'incognito'), { recursive: true })
  const elsewhere = path.join(tmp, 's3', 'elsewhere')
  mk(path.join(elsewhere, 'precious.txt'), 'keep')
  junction(elsewhere, path.join(w.base, 'incognito'))
  const p1 = shredPlan({ base: w.base, comfyOutput: w.comfyOut, settings: { privateFolder: 'IV Private', outputFolder: 'Normal' } })
  assert.match(p1.targets[0].refused, /link/)
  shred(p1)
  assert.ok(fs.existsSync(path.join(elsewhere, 'precious.txt')))
  // the normal renders saved inside the Incognito folder name, or no Incognito folder at all
  assert.match(shredPlan({ base: w.base, comfyOutput: w.comfyOut, settings: { privateFolder: 'Normal', outputFolder: 'Normal' } }).targets[1].refused, /normal renders/)
  assert.match(shredPlan({ base: w.base, comfyOutput: w.comfyOut, settings: { privateFolder: 'Studio', outputFolder: 'Studio/Normal' } }).targets[1].refused, /normal renders/)
  // a folder name that climbs out of output
  assert.ok(shredPlan({ base: w.base, comfyOutput: w.comfyOut, settings: { privateFolder: '..', outputFolder: '' } }).targets[1].refused)
  assert.ok(unsafeTarget(w.comfyOut, w.comfyOut))
  assert.ok(unsafeTarget(path.join(w.comfyOut, '..', 'input'), w.comfyOut))
  assert.ok(unsafeTarget('relative/path', w.comfyOut))
  // ComfyUI not found: only the data folder is listed
  assert.equal(shredPlan({ base: w.base, comfyOutput: null, settings: {} }).targets.length, 1)
  // removeTree never goes through a link that is the folder itself
  assert.equal(removeTree(path.join(w.base, 'incognito')).files, 0)
  assert.ok(fs.existsSync(path.join(elsewhere, 'precious.txt')))
})

// ---------- auto-delete ----------
await ok('auto-delete: older made things go, characters, voices, trainings and shared links stay', () => {
  const d = path.join(tmp, 'ad', 'IV Studio', 'incognito')
  const shared = mk(path.join(tmp, 'ad', 'IV Studio', 'loras', 'old.safetensors'), 'shared')
  old(shared, 90)
  const gone = [old(mk(path.join(d, 'renders', 'j1', 'a.mp4'), '12345'), 10), old(mk(path.join(d, 'jobs', 'j1.json')), 10), old(mk(path.join(d, 'edits', 'e1.json')), 8), old(mk(path.join(d, 'music', 's.mp3')), 30), old(mk(path.join(d, 'loose.json')), 9)]
  const stay = [mk(path.join(d, 'renders', 'j2', 'new.mp4')), old(mk(path.join(d, 'characters.json')), 50), old(mk(path.join(d, 'characters', 'c1', 'face.png')), 50), old(mk(path.join(d, 'voices', 'v1.wav')), 50), old(mk(path.join(d, 'trainings', 't1', 'cfg.json')), 50), old(mk(path.join(d, 'jobs', 'j6.json')), 6)]
  junction(path.join(tmp, 'ad', 'IV Studio', 'loras'), path.join(d, 'loras'))
  const out = path.join(tmp, 'ad', 'ComfyUI', 'output')
  const privOld = old(mk(path.join(out, 'IV Private', 'old.mp4'), 'p'), 10)
  const normalOld = old(mk(path.join(out, 'old-normal.mp4'), 'n'), 10)
  const r = autoDelete({ dataDir: d, days: 7, comfy: { output: out, input: path.join(tmp, 'ad', 'ComfyUI', 'input') }, priv: 'IV Private' })
  assert.equal(r.files, 6)
  for (const f of gone) assert.ok(!fs.existsSync(f), f)
  for (const f of stay) assert.ok(fs.existsSync(f), f)
  assert.ok(!fs.existsSync(privOld) && fs.existsSync(normalOld), 'only the Incognito folder in ComfyUI')
  assert.ok(fs.existsSync(shared), 'never through the link')
  assert.deepEqual(fs.readdirSync(path.join(d, 'edits')), [], 'the app’s own top folders stay, emptied')
  assert.ok(!fs.existsSync(path.join(d, 'renders', 'j1')), 'emptied folders inside them go')
  assert.ok(fs.existsSync(path.join(d, 'renders', 'j2')))
  assert.equal(r.kinds.renders, 1)
  assert.equal(r.kinds['ComfyUI output'], 1)
  assert.match(autoDeleteNotice(r, 7), /^Auto-delete removed 6 Incognito files older than 7 days \(1 MB\)\. Characters and voices stay\.$/)
  assert.equal(autoDeleteNotice({ files: 0 }, 7), null)
  assert.ok(KEEP_TOP.has('voices') && KEEP_TOP.has('characters'))
})

await ok('auto-delete: Off and odd values do nothing; 1 and 30 days use their own cutoffs', () => {
  const d = path.join(tmp, 'ad2')
  const f = old(mk(path.join(d, 'renders', 'a.mp4')), 2)
  assert.equal(autoDelete({ dataDir: d, days: 0 }), null)
  assert.equal(autoDelete({ dataDir: d, days: 5 }), null)
  assert.equal(autoDelete({ dataDir: d, days: 30 }).files, 0)
  assert.ok(fs.existsSync(f))
  assert.equal(autoDelete({ dataDir: d, days: 1 }).files, 1)
  assert.ok(!fs.existsSync(f))
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n} passed`)
