// GitHub #94, the rest of it: Film it already sends one shot at a time on an AMD card (amd-film-queue.mjs), but the
// other tools that send several H3 renders at once (Music video's and Keyframes' Render all, Rebuild, Sizzle, a
// training's checkpoint tests, and anything an agent starts back to back) still stacked them in ComfyUI's queue, where
// the AMD crash guard can't free ComfyUI between them. Now Studio itself holds an H3 render that would wait behind
// another in ComfyUI, and sends it once ComfyUI's queue is empty, so the guard frees before each one. NVIDIA, the guard
// turned off, the cloud and non-H3 work are unchanged. The real Studio against a stand-in ComfyUI: nothing renders,
// and no real AMD card was used.
//   node test/amd-hold-line.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { Studio, AMD_NOT_SENT } from '../src/service/studio.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

const STATS = {
  amd: { system: { os: 'win32', pytorch_version: '2.9.1+rocm7.2.1' }, devices: [{ name: 'cuda:0 AMD Radeon RX 7900 XTX : native', type: 'cuda' }] },
  nvidia: { system: { os: 'win32', pytorch_version: '2.9.1+cu130' }, devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 4090 : cudaMallocAsync', type: 'cuda' }] }
}

// ---------- the stand-in ComfyUI: keeps what it was sent and every /free, in order ----------
const comfy = { stats: STATS.amd, pending: [], extra: {}, last: null, log: [], n: 0 }
const body = (req) =>
  new Promise((done) => {
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => done(text))
  })
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/queue' && req.method === 'GET') return res.end(JSON.stringify({ queue_running: [], queue_pending: comfy.pending.map((p, i) => [i + 10, p, {}, comfy.extra[p] || {}]) }))
  if (u.pathname === '/prompt' && req.method === 'POST') {
    const sent = JSON.parse(await body(req))
    const id = `p-${++comfy.n}`
    comfy.extra[id] = sent.extra_data || {}
    comfy.last = id
    comfy.pending.push(id)
    comfy.log.push(`prompt:${id}:waiting ${comfy.pending.length - 1}`)
    return res.end(JSON.stringify({ prompt_id: id, number: comfy.n, node_errors: {} }))
  }
  if (u.pathname === '/queue' && req.method === 'POST') {
    const sent = JSON.parse(await body(req))
    comfy.pending = comfy.pending.filter((p) => !(sent.delete || []).includes(p))
    return res.end('{}')
  }
  if (u.pathname === '/free') {
    await body(req)
    comfy.log.push('free')
    return res.end('{}')
  }
  if (u.pathname === '/system_stats') return res.end(JSON.stringify(comfy.stats))
  if (u.pathname === '/history' && comfy.last) return res.end(JSON.stringify({ [comfy.last]: { prompt: [0, comfy.last, {}, comfy.extra[comfy.last]] } }))
  if (u.pathname.startsWith('/history')) return res.end('{}')
  await body(req)
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`

const make = ({ stats = STATS.amd, guard = true } = {}) => {
  comfy.stats = stats
  comfy.pending = []
  comfy.log = []
  comfy.last = null
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-amdline-'))
  const studio = new Studio({ dataDir: dir, resourcesDir: path.resolve('resources'), comfyUrl: url })
  studio.amdCrashGuard = () => guard
  studio.comfy.settleMs = 0
  studio.amdPoll = 1e9 // the test drives amdPump itself
  return { dir, studio }
}
const P = (n) => `integrated_multimodal_description:\n[Shot 1] Medium static shot: a dancer turns ${n}.\n\noverall_soundscape:\nRoom tone.\n\nnon_diegetic_music:\nN/A`
const take = (studio, n) => studio.generatePreviews({ projectName: `Line ${n}`, mode: 'text', prompt: P(n), character: 'none', aspect: '16:9', seconds: 5, previews: 2 })
const prompts = () => comfy.log.filter((l) => l.startsWith('prompt:'))

try {
  // ---------- before: what NVIDIA and the guard turned off still do ----------
  for (const [label, opts] of [
    ['NVIDIA', { stats: STATS.nvidia }],
    ['the guard turned off', { guard: false }]
  ]) {
    const { studio } = make(opts)
    const jobs = [await take(studio, 1), await take(studio, 2), await take(studio, 3)]
    check(`${label}: three takes go to ComfyUI at once, as before`, jobs.every((j) => j.promptId && !j.amdWaiting) && comfy.pending.length === 3 && !studio.amdLine.length, `${comfy.pending.length} in ComfyUI`)
  }

  // ---------- after: AMD with the guard on ----------
  {
    const { studio } = make()
    const a = await take(studio, 1)
    const b = await take(studio, 2)
    const c = await take(studio, 3)
    check('the first take goes straight to ComfyUI', !!a.promptId && !a.amdWaiting)
    check('the next two wait in IV Studio, not in ComfyUI', !b.promptId && b.amdWaiting && !c.promptId && c.amdWaiting && comfy.pending.length === 1 && studio.amdLine.length === 2, `${comfy.pending.length} in ComfyUI, ${studio.amdLine.length} held`)
    check('a held take says why it waits', /AMD crash guard/.test(b.note || ''), b.note)
    const rb = await studio.refreshJob(b.id)
    check('a held take reads as queued, first in line', rb.status === 'queued' && rb.queuePosition === 1, JSON.stringify([rb.status, rb.queuePosition]))
    const sidebar = (await studio.renderQueue()).items
    check('the sidebar queue lists ComfyUI\'s take and the two held ones, in order', sidebar.length === 3 && sidebar[0].promptId === a.promptId && sidebar[1].jobId === b.id && sidebar[2].jobId === c.id && sidebar[2].amdWaiting === 2, JSON.stringify(sidebar.map((i) => [i.promptId, i.jobId, i.amdWaiting])))
    await studio.amdPump()
    check('nothing more goes in while ComfyUI is busy', comfy.pending.length === 1 && studio.amdLine.length === 2)
    const x = await studio.cancelJob(c.id)
    check('cancelling a held take just takes it out of the line', x.result === 'removed from queue' && x.job.status === 'cancelled' && studio.amdLine.length === 1 && comfy.pending.length === 1, JSON.stringify(x.result))
    comfy.pending = [] // the first take finished
    comfy.log = []
    await studio.amdPump()
    const sentB = studio.getJob(b.id, { refresh: false })
    check('once ComfyUI is empty the next take goes in, into an empty queue', prompts().length === 1 && prompts()[0].endsWith('waiting 0') && sentB.promptId && !sentB.amdWaiting && !sentB.note, comfy.log.join(' '))
    check('ComfyUI was freed right before it (the guard did its job)', comfy.log[comfy.log.indexOf(prompts()[0]) - 1] === 'free', comfy.log.join(' '))
    const rb2 = await studio.refreshJob(b.id)
    check('from then on it is followed like any render in ComfyUI', rb2.status === 'queued' && rb2.promptId === sentB.promptId)
    comfy.pending = []
    await studio.amdPump()
    check('with the line empty its timer stops', !studio.amdLine.length && !studio.amdTimer)
  }

  // ---------- work that isn't an H3 render is never held ----------
  {
    const { studio } = make()
    await take(studio, 1)
    const still = await studio.submitGraph({ kind: 'still', graph: { 1: { class_type: 'SaveImage', inputs: { filename_prefix: 'x' } } }, name: 'a still', plan: { images: true, request: { prompt: 'x' } } })
    check('a picture goes to ComfyUI as before, even behind an H3 take', !!still.promptId && !still.amdWaiting && comfy.pending.length === 2)
  }

  // ---------- the IV Studio that held it closed before sending it ----------
  {
    const { studio } = make()
    await take(studio, 1)
    const b = await take(studio, 2)
    const dead = spawnSync(process.execPath, ['-e', 'process.pid'], { encoding: 'utf8' }).pid
    const other = new Studio({ dataDir: studio.dataDir, resourcesDir: path.resolve('resources'), comfyUrl: url })
    studio.updateJob(b.id, { amdOwner: process.ppid }) // a live process that is not this one
    const live = await other.refreshJob(b.id)
    check('another IV Studio (the app or its MCP server) still holding it: it stays queued', live.status === 'queued' && live.amdWaiting, live.status)
    studio.updateJob(b.id, { amdOwner: dead })
    const lost = await other.refreshJob(b.id)
    check('the one holding it has closed: it says it was never sent', lost.status === 'error' && lost.lost && lost.error === AMD_NOT_SENT, JSON.stringify([lost.status, lost.error]))
    check('and Retry failed shots may send it again (it is a free local take)', other.retryBlock(other.getJob(b.id, { refresh: false })) === null, other.retryBlock(other.getJob(b.id, { refresh: false })))
  }
} finally {
  server.close()
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
