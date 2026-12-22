// Pictures on the person's Higgsfield plan and fal.ai key from IV Studio's own chat (Matthew 2026-12-14: the chat said
// "IV Studio doesn't have Nano Banana 3" and "I can't reach Higgsfield from here"; "this should be possible in IV
// Studio"). The spend desk's new parts, then the whole path in the built MCP server, against a stand-in Higgsfield CLI
// (test/fixtures/hf-standin.mjs) and a stand-in fal.ai: nothing here reaches Higgsfield or fal.ai. ComfyUI is off,
// as it was when the chat said no.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { readLedger, spendDeskClient, spendWords, startSpendDesk } from '../src/service/spending.js'
import { spendText } from '../src/renderer/src/spend.js'
import { fileFor } from '../src/service/activity.js'

const here = path.dirname(fileURLToPath(import.meta.url))
let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-chatpaid-'))

// ---------- the words ----------
check('words: Higgsfield plan credits', spendWords({ provider: 'higgsfield-plan', credits: 1.25 }) === '1.25 credits on your Higgsfield plan', spendWords({ provider: 'higgsfield-plan', credits: 1.25 }))
check('words: fal.ai dollars', spendWords({ provider: 'fal', usd: 0.05, about: true }) === 'about $0.05 on your fal.ai key')
check('words: Comfy.org stays as it was', spendWords({ credits: 1200, usd: 5.69 }) === '1,200 credits ($5.69)')
check('words: the window says the same', ['higgsfield-plan', 'fal', undefined].every((p) => spendText({ provider: p, credits: 3, usd: 0.1 }) === spendWords({ provider: p, credits: 3, usd: 0.1 })))

// ---------- the spend desk ----------
const deskDir = path.join(tmp, 'desk')
let falLends = 0
const spends = []
const desk = startSpendDesk({ dataDir: deskDir, settings: () => ({}), key: () => 'comfy-key', falKey: () => (falLends++, 'falkey123:secret789'), balance: async () => 0, onSpend: (turn, entry) => spends.push(entry) })
const token = desk.issue({ chat: { id: 'c1' } })
const client = spendDeskClient({ IV_STUDIO_AGENT_APP: await desk.url, IV_STUDIO_AGENT_TOKEN: token })
check('desk: lends the fal.ai key to its own turn', (await client.key('fal')) === 'falkey123:secret789')
check('desk: the Comfy.org key is still its own', (await client.key()) === 'comfy-key')
const stranger = spendDeskClient({ IV_STUDIO_AGENT_APP: await desk.url, IV_STUDIO_AGENT_TOKEN: 'nope' })
check('desk: no fal.ai key for a wrong token', await stranger.key('fal').then(() => false, () => true))
await client.record({ tool: 'make_image', provider: 'higgsfield-plan', credits: 1.25 })
await client.record({ tool: 'make_image', provider: 'fal', usd: 0.05, about: true })
check('desk: Higgsfield and fal.ai pictures aren’t part of the Comfy.org limit', readLedger(deskDir).length === 0, JSON.stringify(readLedger(deskDir)))
check('desk: but they show in the chat, with who was paid', spends.map((e) => e.provider).join() === 'higgsfield-plan,fal' && spends[0].credits === 1.25 && spends[1].about === true, JSON.stringify(spends))
await client.record({ tool: 'generate_previews', credits: 120, usd: 0.57 })
check('desk: a Comfy.org step still counts', readLedger(deskDir).length === 1 && readLedger(deskDir)[0].credits === 120)
desk.revoke(token)
desk.close()

// ---------- stand-ins: Higgsfield's CLI and fal.ai ----------
const png = path.join(tmp, 'pic.png')
spawnSync(ffmpegStatic.ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=orange:s=256x256', '-frames:v', '1', png], { windowsHide: true })
const PNG = fs.readFileSync(png)
const FAL_KEY = 'falkey123:secret789'
const fal = { asked: [], reqs: new Map(), next: 1 }
const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString()
    const json = (code, v) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(v)))
    const u = new URL(req.url, 'http://x')
    if (u.pathname.startsWith('/image/') || u.pathname.startsWith('/img/')) return res.writeHead(200, { 'Content-Type': 'image/png' }), res.end(PNG)
    fal.asked.push({ method: req.method, path: u.pathname, auth: req.headers.authorization || null })
    if (req.headers.authorization !== `Key ${FAL_KEY}`) return json(401, { detail: 'Unauthorized' })
    const m = u.pathname.match(/^\/req\/([^/]+)(\/status)?$/)
    if (m) {
      const r = fal.reqs.get(m[1])
      if (m[2]) return json(200, { status: r.asks++ ? 'COMPLETED' : 'IN_PROGRESS' })
      return json(200, { images: Array.from({ length: r.input.num_images || 1 }, (_, i) => ({ url: `${base}/img/${m[1]}_${i}.png` })) })
    }
    if (req.method === 'POST') {
      const id = `r${fal.next++}`
      fal.reqs.set(id, { asks: 0, input: JSON.parse(body || '{}') })
      return json(200, { request_id: id, status_url: `${base}/req/${id}/status`, response_url: `${base}/req/${id}`, queue_position: 0 })
    }
    json(404, { detail: 'No route' })
  })
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const base = `http://127.0.0.1:${port}`
const stateFile = path.join(tmp, 'hf-state.json')
const hfState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))
const resetHf = (extra = {}) => fs.writeFileSync(stateFile, JSON.stringify({ calls: [], jobs: {}, next: 1, credits: 500, base, workspace: 'ws-1111-2222', ...extra }))
resetHf()
const STANDIN = path.resolve(here, 'fixtures', 'hf-standin.mjs')

// ---------- the chat's MCP server ----------
const data = path.join(tmp, 'data')
fs.mkdirSync(data, { recursive: true })
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ comfyUrl: 'http://127.0.0.1:9', ollamaUrl: 'http://127.0.0.1:9' }))
const askDir = path.join(data, 'asks')
const ledgerDir = path.join(data, 'ledger')
const chatSpends = []
let lent = 0
const chatDesk = startSpendDesk({ dataDir: ledgerDir, settings: () => ({}), key: () => null, falKey: () => (lent++, FAL_KEY), balance: async () => null, onSpend: (turn, entry) => chatSpends.push(entry) })
const electron = createRequire(import.meta.url)('electron')
const baseEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1', IV_STUDIO_DATA: data, COMFY_ORG_API_KEY: '', HF_STANDIN_STATE: stateFile, IV_STUDIO_FAL_QUEUE: base, IV_STUDIO_FAL_REST: base, IV_STUDIO_FAL_API: base }
delete baseEnv.IV_STUDIO_HIGGSFIELD_CLI
async function connect(env) {
  const c = new Client({ name: 'chat-paid', version: '1' })
  await c.connect(new StdioClientTransport({ command: electron, args: [path.resolve(here, '..', 'out', 'main', 'mcp.js')], env: { ...baseEnv, ...env } }))
  return { call: (name, args = {}) => c.callTool({ name, arguments: args }), close: () => c.close() }
}
const chat = await connect({ IV_STUDIO_AGENT_RUN: 'chat', IV_STUDIO_AGENT_ASK: askDir, IV_STUDIO_AGENT_ASK_MS: '6000', IV_STUDIO_AGENT_APP: await chatDesk.url, IV_STUDIO_AGENT_TOKEN: chatDesk.issue({ chat: { id: 'c2' } }), IV_STUDIO_CHAT_HF_CLI: STANDIN, IV_STUDIO_CHAT_FAL: '1', IV_STUDIO_AGENT_NAME: 'Hades in the chat' })
const asks = () => (fs.existsSync(askDir) ? fs.readdirSync(askDir).filter((n) => n.endsWith('.ask.json')) : [])
const answerNext = (allow) =>
  new Promise((resolve) => {
    const iv = setInterval(() => {
      const f = asks()[0]
      if (!f) return
      clearInterval(iv)
      const a = JSON.parse(fs.readFileSync(path.join(askDir, f), 'utf8'))
      fs.writeFileSync(path.join(askDir, `${a.id}.answer.json`), JSON.stringify({ allow }))
      resolve(a)
    }, 100)
  })
const json = (r) => {
  try {
    return JSON.parse(r.content?.[0]?.text)
  } catch {
    return null
  }
}
const waitDone = async (c, id) => {
  for (let i = 0; i < 60; i++) {
    const s = json(await c.call('get_image', { imageId: id }))
    if (['success', 'error', 'cancelled'].includes(s?.status)) return s
    await new Promise((r) => setTimeout(r, 1000))
  }
  return null
}

// what the chat sees, with ComfyUI off
const st = json(await chat.call('list_image_models'))
const fam = (id) => st?.families?.find((f) => f.id === id)
check('chat: Nano Banana 3 on the Higgsfield plan is listed and ready, ComfyUI off', fam('hf-nano-banana-3')?.ready === true && fam('hf-nano-banana-3')?.engine === 'hfplan', JSON.stringify(st?.families?.map((f) => [f.id, f.ready])))
check('chat: the fal.ai models are ready (key saved, lent per step)', ['fal-nano-banana', 'fal-nano-banana-3', 'fal-seedream'].every((id) => fam(id)?.ready === true))
check('chat: looking costs nothing and asks nothing', asks().length === 0 && hfState().created === undefined && lent === 0)

// Nano Banana 3 on the Higgsfield plan: Don't allow
const prompt = 'A small orange-and-white corgi sprinting toward the camera through a tall cornfield at dusk, a glowing flying saucer behind it.'
let [a, r] = await Promise.all([answerNext(false), chat.call('make_image', { model: 'hf-nano-banana-3', prompt, aspect: '16:9' })])
check('plan: the Allow card says the exact credits from Higgsfield’s own price', a.why === 'This makes 1 Nano Banana 3 picture on your Higgsfield plan: 1.25 credits.', a.why)
check('plan: Don’t allow, nothing is started or charged', r.isError && !hfState().created && hfState().credits === 500, r.content?.[0]?.text)

// Allow
;[a, r] = await Promise.all([answerNext(true), chat.call('make_image', { model: 'hf-nano-banana-3', prompt, aspect: '16:9', count: 2 })])
check('plan: two pictures, priced as two', a.why === 'This makes 2 Nano Banana 3 pictures on your Higgsfield plan: 2.5 credits.', a.why)
const set = json(r)
check('plan: Allow starts it on the plan', !r.isError && set?.engine === 'hfplan' && set?.cost?.credits === 2.5, r.content?.[0]?.text)
let done = await waitDone(chat, set?.id)
check('plan: both pictures come back into IV Studio', done?.status === 'success' && done.files?.length === 2 && done.files.every((f) => fs.existsSync(f)), JSON.stringify(done))
check('plan: two jobs on Higgsfield, nothing sent twice', hfState().created?.length === 2 && hfState().created.every((c) => c.model === 'nano_banana_3'), JSON.stringify(hfState().created))
check('plan: shown in the chat as Higgsfield credits, not in the Comfy.org limit', chatSpends.at(-1)?.provider === 'higgsfield-plan' && chatSpends.at(-1)?.credits === 2.5 && readLedger(ledgerDir).length === 0, JSON.stringify(chatSpends))
const log = fs.readFileSync(fileFor(data, new Date().toISOString()), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const step = log.filter((e) => e.tool === 'make_image' && !e.error).at(-1)
check('plan: the activity log says who was paid', step?.spend?.provider === 'higgsfield-plan' && step?.spend?.credits === 2.5, JSON.stringify(step?.spend))
check('plan: the fal.ai key was never lent for it', lent === 0)

// fal.ai: Don't allow
;[a, r] = await Promise.all([answerNext(false), chat.call('make_image', { model: 'fal-nano-banana', prompt, aspect: '1:1' })])
check('fal: the Allow card says the price on the fal.ai key', /^This makes 1 Nano Banana 2\.1 picture on your fal\.ai key: (about )?\$\d+\.\d\d\.$/.test(a.why), a.why)
check('fal: Don’t allow, the key isn’t lent and fal.ai hears nothing', r.isError && lent === 0 && fal.asked.length === 0, r.content?.[0]?.text)
// Allow
;[a, r] = await Promise.all([answerNext(true), chat.call('make_image', { model: 'fal-nano-banana', prompt, aspect: '1:1' })])
const fset = json(r)
check('fal: Allow lends the key once and starts it', !r.isError && fset?.engine === 'fal' && lent === 1, r.content?.[0]?.text)
done = await waitDone(chat, fset?.id)
check('fal: the picture comes back into IV Studio', done?.status === 'success' && done.files?.length === 1 && fs.existsSync(done.files[0]), JSON.stringify(done))
check('fal: fal.ai got the person’s key', fal.asked.length > 0 && fal.asked.every((q) => q.auth === `Key ${FAL_KEY}`))
check('fal: shown as fal.ai dollars', chatSpends.at(-1)?.provider === 'fal' && chatSpends.at(-1)?.usd > 0)
const inData = fs.readdirSync(data, { recursive: true }).map((f) => { try { return fs.readFileSync(path.join(data, f), 'utf8') } catch { return '' } }).join('\n')
check('fal: the key is never written to the data folder', !inData.includes('secret789'))

// signed out of Higgsfield: no card, the CLI's own words
resetHf({ signedOut: true })
r = await chat.call('make_image', { model: 'hf-nano-banana-3', prompt })
check('plan: signed out, no card and a clear way back', r.isError && asks().length === 0 && /Sign in to Higgsfield again/.test(r.content?.[0]?.text), r.content?.[0]?.text)
await chat.close()

// a chat with no Higgsfield CLI and no fal.ai key: neither is listed, and the chat says where to set it up
const bare = await connect({ IV_STUDIO_AGENT_RUN: 'chat', IV_STUDIO_AGENT_ASK: askDir, IV_STUDIO_AGENT_ASK_MS: '3000', IV_STUDIO_AGENT_APP: await chatDesk.url, IV_STUDIO_AGENT_TOKEN: chatDesk.issue({ chat: { id: 'c3' } }), IV_STUDIO_CHAT_HF_CLI: '', IV_STUDIO_CHAT_FAL: '' })
const st2 = json(await bare.call('list_image_models'))
check('not set up: no Higgsfield route, fal.ai not ready', !st2.families.some((f) => f.id === 'hf-nano-banana-3') && st2.families.find((f) => f.id === 'fal-nano-banana')?.ready === false)
r = await bare.call('make_image', { model: 'hf-nano-banana-3', prompt })
check('not set up: Higgsfield says where to sign in', r.isError && /Settings → Providers → Higgsfield plan/.test(r.content?.[0]?.text), r.content?.[0]?.text)
await bare.close()

// an outside agent (not IV Studio's chat), even with the flags: never either route, and it can't agree a price itself
resetHf()
const outside = await connect({ IV_STUDIO_CHAT_HF_CLI: STANDIN, IV_STUDIO_CHAT_FAL: '1' })
const st3 = json(await outside.call('list_image_models'))
check('outside: no Higgsfield route, fal.ai not ready', !st3.families.some((f) => f.id === 'hf-nano-banana-3') && st3.families.find((f) => f.id === 'fal-nano-banana')?.ready === false)
r = await outside.call('make_image', { model: 'hf-nano-banana-3', prompt, spend: { approvedCredits: 99 } })
check('outside: a spend it passes itself is ignored, nothing starts', r.isError && !hfState().created, r.content?.[0]?.text)
await outside.close()

// what the chat is told
const desc = fs.readFileSync(path.resolve(here, '..', 'out', 'main', 'mcp.js'), 'utf8')
check('words: list_image_models tells the chat about both routes and where to set them up', desc.includes('Nano Banana 3 on their Higgsfield plan (model \\"hf-nano-banana-3\\"') || desc.includes('Nano Banana 3 on their Higgsfield plan (model "hf-nano-banana-3"'))
const { chatPrompt } = await import('../src/service/agentchat.js')
check('words: the chat’s own prompt says to check list_image_models before saying no', /Check it before saying a model or provider isn't available/.test(chatPrompt()))

chatDesk.close()
server.close()
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
