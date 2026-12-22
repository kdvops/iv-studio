// "Booting up Your Local AI" (2026-12-08): the local writer's Ollama starts when Write my prompt needs it. A start
// already under way is shared (it used to fail the next write with "IV Studio started it a moment ago"), a slow start
// is waited for (the old 15 s gave up on a cold PC), a start that never comes up is said plainly and not retried at
// once, and bootLocalWriter says whether the writer model is installed and already in memory.
// A stand-in Ollama on a free port plays the server; nothing real is started.
//   node test/local-boot.mjs
import assert from 'node:assert/strict'
import http from 'node:http'

let n = 0
let failed = 0
async function ok(name, fn) {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}

// a stand-in Ollama: /api/tags lists the installed models, /api/ps the ones in memory
const state = { models: ['writer:8b'], loaded: [] }
let server = null
const port = await new Promise((resolve) => {
  const probe = http.createServer()
  probe.listen(0, '127.0.0.1', () => {
    const p = probe.address().port
    probe.close(() => resolve(p))
  })
})
function up() {
  if (server) return
  server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: state.models.map((name) => ({ name, size: 1 })) }))
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: state.loaded.map((name) => ({ name })) }))
    res.statusCode = 404
    res.end('{}')
  })
  server.listen(port, '127.0.0.1')
}
const down = () => new Promise((r) => (server ? server.close(() => ((server = null), r())) : r()))

process.env.OLLAMA_HOST = `127.0.0.1:${port}`
const { bootLocalWriter, ensureOllama, ollamaLoaded, ollamaStartDue, OLLAMA_BOOT_MS } = await import('../src/service/prompter.js')
const exe = 'ollama-stand-in'

await ok('a start may take most of a minute and a half (a cold PC took longer than the old 15 s)', () => {
  assert.ok(OLLAMA_BOOT_MS >= 60000)
})

await ok('Ollama already running: nothing is started', async () => {
  up()
  let starts = 0
  assert.equal(await ensureOllama({ exe, start: () => starts++ }), true)
  assert.equal(starts, 0)
  await down()
})

await ok('two writes while Ollama starts share the one start, and both go ahead once it answers', async () => {
  let starts = 0
  const start = () => (starts++, setTimeout(up, 1500))
  const [a, b] = await Promise.all([ensureOllama({ exe, start, waitMs: 8000 }), ensureOllama({ exe, start, waitMs: 8000 })])
  assert.equal(a, true)
  assert.equal(b, true)
  assert.equal(starts, 1)
  await down()
})

await ok('a slow start is waited for instead of failing', async () => {
  const t = Date.now()
  assert.equal(await ensureOllama({ exe, start: () => setTimeout(up, 3000), waitMs: 8000 }), true)
  assert.ok(Date.now() - t >= 2500, 'it waited')
  await down()
})

await ok('bootLocalWriter: the writer model is installed but not yet in memory, after a start', async () => {
  state.loaded = []
  const r = await bootLocalWriter('writer:8b', { exe, start: () => setTimeout(up, 500), waitMs: 5000 })
  assert.deepEqual(r, { managed: true, started: true, model: 'writer:8b', loaded: false })
})

await ok('bootLocalWriter: Ollama running with the model in memory', async () => {
  state.loaded = ['writer:8b']
  const r = await bootLocalWriter('writer:8b', { exe, start: () => assert.fail('started again') })
  assert.deepEqual(r, { managed: true, started: false, model: 'writer:8b', loaded: true })
  assert.deepEqual(await ollamaLoaded(), ['writer:8b'])
})

await ok('bootLocalWriter: a writer model that isn’t installed says where to install it', async () => {
  await assert.rejects(bootLocalWriter('missing:1b', { exe }), /missing:1b isn't in Ollama yet\. Install it in Settings → Prompt writer\./)
  await down()
})

await ok('a start that never comes up says so plainly, and the next write isn’t a second start straight away', async () => {
  let starts = 0
  await assert.rejects(ensureOllama({ exe, start: () => starts++, waitMs: 1200 }), /Ollama didn’t start within 1 seconds\. Open Ollama yourself, then try again\./)
  await assert.rejects(ensureOllama({ exe, start: () => starts++, waitMs: 1200 }), /Ollama didn’t start a moment ago\. Open Ollama yourself, or try again in a couple of minutes\./)
  assert.equal(starts, 1)
  assert.equal(ollamaStartDue(Date.now() + 3 * 60 * 1000), true, 'tried again after a couple of minutes')
})

await ok('Ollama not answering: nothing is in memory', async () => {
  assert.deepEqual(await ollamaLoaded(), [])
})

await ok('no em dashes in what the person reads', async () => {
  const fs = await import('node:fs')
  const src = fs.readFileSync(new URL('../src/service/prompter.js', import.meta.url), 'utf8')
  const ui = fs.readFileSync(new URL('../src/renderer/src/components/PromptWriter.jsx', import.meta.url), 'utf8')
  for (const s of [src.slice(src.indexOf('export async function ensureOllama'), src.indexOf('export async function bootLocalWriter') + 900), ui.slice(ui.indexOf('export function useLocalBoot'), ui.indexOf('export const writerName'))]) assert.ok(!s.includes('—'))
  assert.ok(ui.includes('Booting up Your Local AI'))
})

await down()
console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
