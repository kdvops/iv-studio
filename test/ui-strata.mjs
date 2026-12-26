// Four window and writer fixes (2026-12-13), no GPU and no ComfyUI:
//   #108 the How it works card is placed again when the window or the card changes size, never past an edge, and a
//        long card scrolls instead of running off the bottom
//   #112 New music video shows why Cut it into scenes didn't work in the dialog, the button always comes back, the
//        app's messages sit above pop-ups, and a song file that isn't there says where it looked (a Cyrillic path
//        that is there reads as any other)
//   #115 Settings → Accessibility → Interface size: Automatic (as before), 100% or Compact, saved; with a fixed size
//        the page column may grow past 2600 px so the grids get more columns
//   #98  Unload before renders: before a render on this PC the OpenAI-compatible writer's server is asked
//        to unload, against stand-in servers: the right address, the key, the fallback route, busy, no answer, off;
//        and a render never waits long or fails because of it. The real Strata desktop host (404 on /v1/unload, its
//        web page on /unload), the Unload address and the GPU check are in test/writer-unload.mjs.
//   node test/ui-strata.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { MusicVideos } from '../src/service/musicvideo.js'
import { zoomFor, TEXT_SIZES, UI_SIZES } from '../src/service/uisize.js'
import { releaseWriterServer, llmConfig, setLlmSource } from '../src/service/llm.js'
import { Studio } from '../src/service/studio.js'
import { readSettings } from '../src/service/paths.js'

// the defaults: settings read from a folder with no settings.json
const DEFAULT_SETTINGS = readSettings(fs.mkdtempSync(path.join(os.tmpdir(), 'ivuistrata-defaults-')))
let failed = 0
let passed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  ok ? passed++ : failed++
}
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const tour = read('../src/renderer/src/components/Tour.jsx')
const mvJsx = read('../src/renderer/src/components/MusicVideo.jsx')
const settingsJsx = read('../src/renderer/src/components/Settings.jsx')
const a11y = read('../src/renderer/src/a11y.js')
const css = read('../src/renderer/src/studio.css')
const main = read('../src/main/index.js')
const mcp = read('../src/mcp/server.js')
const preload = read('../src/preload/index.js')
const rule = (sel) => {
  const i = css.search(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{`))
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i))
}
const zOf = (sel) => Number((rule(sel).match(/z-index:\s*(\d+)/) || [])[1])

// ---------- #108 the tour card ----------
check('#108 the card is placed again on a window resize and when its own size changes', /window\.addEventListener\('resize', again\)/.test(tour) && /new ResizeObserver\(again\)/.test(tour) && /\[rect, i, tour, seeking, fit\]/.test(tour))
check('#108 every placement is clamped to the window (below, above, beside, over, middle)', /pos = \{ \.\.\.pos, top: clampY\(pos\.top\), left: clampX\(pos\.left\) \}/.test(tour) && /top: clampY\(\(H - ch\) \/ 2\), left: clampX\(\(W - cw\) \/ 2\)/.test(tour))
check('#108 the card is never taller than the window, and a long step scrolls inside its body', /max-height: calc\(100vh - 24px\);/.test(rule('.tour-card')) && /max-width: min\(420px, calc\(100vw - 24px\)\);/.test(rule('.tour-card')) && /min-height: 0;\s*overflow-y: auto;/.test(rule('.tour-body')) && /flex: none;/.test(rule('.tour-foot')))

// ---------- #112 New music video ----------
const make = mvJsx.slice(mvJsx.indexOf('  async function make() {', mvJsx.indexOf('function MvGuide(')), mvJsx.indexOf("const [id, , icon] = MV_STEPS[step]"))
check('#112 make() resets making in finally and shows the reason in the dialog', /finally \{\s*setMaking\(false\)\s*\}/.test(make) && /setError\(why\)/.test(make) && !/notify\(/.test(make), make.slice(0, 200))
check('#112 the dialog shows the reason as an alert above its buttons', /\{error && \(\s*<p className="mv-guide-error small" role="alert">/.test(mvJsx))
check('#112 the page’s own ways to start hide while the guide is open', /musicvideo flow-page \$\{guide \? 'guide-open' : ''\}/.test(mvJsx) && /\.musicvideo\.guide-open \.mv-guide-start,\s*\.musicvideo\.guide-open \.mv-quick \{\s*visibility: hidden;/.test(css))
{
  const toast = zOf('.toast')
  const popups = ['.modal-backdrop', '.lora-picker-backdrop', '.viewer-backdrop', '.live-pip', '.lora-modal-backdrop', '.gen-backdrop', '.help-panel', '.welcome', '.loot', '.render-tray', '.ready-drops', '.cloud-prep']
  const over = popups.filter((s) => !(zOf(s) < toast))
  check(`#112 the app’s messages (z ${toast}) sit above every pop-up and below the guided tour (z ${zOf('.tour')})`, over.length === 0 && toast < zOf('.tour'), over.join(', '))
  check('#112 a long message wraps', /overflow-wrap: anywhere/.test(rule('.toast')))
}
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ivuistrata-'))
  const dir = path.join(tmp, 'Albums', 'Наваждение', 'Audio')
  fs.mkdirSync(dir, { recursive: true })
  const wav = path.join(dir, '01 - Не забыть.wav')
  const ff = ffmpegStatic.ffmpegPath
  const run = (args) => {
    const r = spawnSync(ff, args, { maxBuffer: 1 << 30 })
    if (r.status !== 0) throw new Error(String(r.stderr))
    return r.stdout
  }
  run(['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100:beep_factor=4', '-t', '40', wav])
  const mvs = new MusicVideos({ dataDir: tmp, studio: {}, edits: { run: async (a) => run(a) } })
  let made = null
  try {
    made = await mvs.create({ song: wav, songName: path.basename(wav), idea: '', cast: [{ character: 'nina-vel-v2', singer: true }] })
  } catch (err) {
    check('#112 a song on a Cyrillic path is read and cut into scenes', false, err.message)
  }
  if (made) check('#112 a song on a Cyrillic path is read and cut into scenes', made.scenes.length > 0 && made.song.file === wav && made.cast[0].singer === true, `${made.scenes.length} scenes`)
  const gone = path.join(dir, 'moved away.wav')
  let msg = ''
  try {
    await mvs.create({ song: gone, songName: 'moved away.wav' })
  } catch (err) {
    msg = err.message
  }
  check('#112 a song that isn’t there says where IV Studio looked', msg.includes(gone) && /Pick it again/.test(msg) && !/—/.test(msg), msg)
  let none = ''
  try {
    await mvs.create({})
  } catch (err) {
    none = err.message
  }
  check('#112 no song at all still says Pick a song.', none === 'Pick a song.', none)
  check('#112 neither wrote a record', mvs.list().length === 1)
  fs.rmSync(tmp, { recursive: true, force: true })
}

// ---------- #115 Interface size ----------
check('#115 Automatic is as before: 1600 x 1000 and the default 1380 x 900 at 100%, a 2560 x 1440 at 145%, capped at 150%', zoomFor({ w: 1600, h: 1000 }) === 1 && zoomFor({ w: 1380, h: 900 }) === 1 && zoomFor({ w: 2560, h: 1440 }) === 1.45 && zoomFor({ w: 3840, h: 2160 }) === 1.5)
check('#115 the 3440 x 1440 ultrawide (content 3440 x 1392): Automatic 140%, 100% holds it, Compact 85%', zoomFor({ w: 3440, h: 1392 }) === 1.4 && zoomFor({ w: 3440, h: 1392, uiSize: 'normal' }) === 1 && zoomFor({ w: 3440, h: 1392, uiSize: 'compact' }) === 0.85)
check('#115 Text size still scales on top', zoomFor({ w: 1600, h: 1000, textSize: 'larger' }) === 1.3 && zoomFor({ w: 3440, h: 1392, textSize: 'large', uiSize: 'normal' }) === 1.15 && zoomFor({ w: 3440, h: 1392, textSize: 'large', uiSize: 'compact' }) === 1)
check('#115 an unknown size or text size falls back to Automatic and Normal', zoomFor({ w: 3440, h: 1392, uiSize: 'huge', textSize: 'giant' }) === 1.4)
check('#115 sizes and the default', Object.keys(UI_SIZES).join() === 'auto,normal,compact' && Object.keys(TEXT_SIZES).join() === 'normal,large,larger' && DEFAULT_SETTINGS.uiSize === 'auto')
check('#115 the window uses it, refits when it changes, and only known sizes are kept', /const z = zoomFor\(\{ w, h, textSize, uiSize \}\)/.test(main) && /if \('uiSize' in safe && !\(safe\.uiSize in UI_SIZES\)\) delete safe\.uiSize/.test(main) && /if \('textSize' in safe \|\| 'uiSize' in safe\) refitZoom\(\)/.test(main))
check('#115 Settings → Accessibility has Interface size: Automatic, 100%, Compact', /label="Interface size"/.test(settingsJsx) && /\['auto', 'Automatic'\],\s*\['normal', '100%'\],\s*\['compact', 'Compact'\]/.test(settingsJsx) && /set\(\{ uiSize: id \}\)/.test(settingsJsx))
check('#115 a fixed size lets the page column grow to 3600 px; Automatic keeps 2600', /root\.classList\.toggle\('ui-sized', !!s\.uiSize && s\.uiSize !== 'auto'\)/.test(a11y) && /html\.ui-sized \.page > div \{\s*max-width: 3600px;/.test(css) && /^\.page > div \{\s*max-width: 2600px;\s*\}/m.test(css))
check('#115 Shots, Library and the storyboard grids fill the width (auto-fill), so a wider column means more columns', /repeat\(auto-fill, minmax\(250px, 1fr\)\)/.test(rule('.shelf-grid')) && /repeat\(auto-fill, minmax\(280px, 1fr\)\)/.test(rule('.lib-grid')) && /repeat\(auto-fill, minmax\(230px, 1fr\)\)/.test(rule('.wiz-panels')))

// ---------- #98 Unload before renders ----------
const seen = []
let mode = 'json'
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '', extra: req.headers['x-team'] || '', type: req.headers['content-type'] || '', body })
    const json = (code, v) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)))
    if (mode === 'hang') return // never answers
    if (mode === 'json') return req.url === '/v1/unload' && req.method === 'POST' ? json(200, { ok: true, unloaded: true }) : json(404, { error: 'not found' })
    if (mode === 'root') return req.url === '/unload' ? json(200, { ok: true }) : json(404, { error: 'not found' })
    if (mode === 'busy') return json(409, { error: 'a request is running' })
    if (mode === 'refuse') return json(401, { error: 'bad key' })
    json(404, { error: 'not found' })
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const cfg = (more = {}) => ({ provider: 'openai', url: `${base}/v1`, model: 'qwen', key: 'sk-test', headers: { 'X-Team': 'iv' }, unload: true, ...more })

seen.length = 0
let r = await releaseWriterServer(cfg())
check('#98 a server with /v1/unload: POST <address>/unload, i.e. /v1/unload, with the key and extra headers, no body', r.ok && seen.length === 1 && seen[0].method === 'POST' && seen[0].url === '/v1/unload' && seen[0].auth === 'Bearer sk-test' && seen[0].extra === 'iv' && seen[0].type === 'application/json' && seen[0].body === '', JSON.stringify({ r, seen }))
seen.length = 0
r = await releaseWriterServer(cfg({ url: `${base.replace('http://', '')}` }))
check('#98 a bare host:port address gets /v1 like writing does', r.ok && seen[0]?.url === '/v1/unload', JSON.stringify(seen))
seen.length = 0
mode = 'root'
r = await releaseWriterServer(cfg())
check('#98 no /v1/unload route: the server root’s /unload', r.ok && seen.map((s) => s.url).join() === '/v1/unload,/unload' && r.url === `${base}/unload`, JSON.stringify({ r, seen }))
seen.length = 0
mode = 'busy'
r = await releaseWriterServer(cfg())
check('#98 busy (409): not unloaded, says so, no second try', !r.ok && r.status === 409 && /busy/.test(r.error) && seen.length === 1, JSON.stringify(r))
seen.length = 0
mode = 'refuse'
r = await releaseWriterServer(cfg())
check('#98 a refused key: not unloaded, the server’s words kept', !r.ok && r.status === 401 && /bad key/.test(r.error) && seen.length === 1, JSON.stringify(r))
seen.length = 0
mode = 'hang'
let t0 = Date.now()
r = await releaseWriterServer(cfg(), { timeoutMs: 400 })
check('#98 no answer: gives up after its time limit and says so', !r.ok && /didn’t unload within/.test(r.error) && Date.now() - t0 < 2500, `${Date.now() - t0} ms ${JSON.stringify(r)}`)
seen.length = 0
mode = 'json'
r = await releaseWriterServer(cfg({ unload: false }))
check('#98 off (the default): nothing is asked', r.skipped && seen.length === 0 && DEFAULT_SETTINGS.openaiUnload === false)
r = await releaseWriterServer(cfg({ url: '' }))
check('#98 no address: nothing is asked', r.skipped && seen.length === 0)
r = await releaseWriterServer({ ...cfg(), url: `http://127.0.0.1:9/v1` }, { timeoutMs: 2000 })
check('#98 nothing listening: not unloaded, never throws', !r.ok && /Nothing answered/.test(r.error), JSON.stringify(r))
setLlmSource(() => cfg())
check('#98 llmConfig carries the switch', llmConfig().unload === true)
setLlmSource(() => cfg({ unload: false }))
check('#98 llmConfig carries the switch off', llmConfig().unload === false)

// Studio.makeRoom: the step before every render on this PC
{
  const order = []
  const fake = (remote, releaseWriter) => ({ comfy: { remote, freeMemory: async () => order.push('free') }, beforeRender: async () => order.push('before'), releaseWriter, lastFamily: async () => 'other' })
  const room = (self, kind = 'previews') => Studio.prototype.makeRoom.call(self, kind)
  let self = fake(false, async () => (order.push('writer'), { ok: true }))
  await room(self)
  check('#98 a render on this PC: the voice engine, then the writer server, then ComfyUI’s unload', order.join() === 'before,writer,free' && self.lastWriterRelease?.ok, order.join())
  order.length = 0
  self = fake(true, async () => (order.push('writer'), { ok: true }))
  await room(self)
  check('#98 a render in the cloud asks nothing', order.length === 0, order.join())
  order.length = 0
  self = fake(false, async () => {
    throw new Error('boom')
  })
  await room(self)
  check('#98 a writer release that throws never stops the render', order.join() === 'before,free' && self.lastWriterRelease?.ok === false, order.join())
  order.length = 0
  mode = 'hang'
  self = fake(false, () => releaseWriterServer(cfg(), { timeoutMs: 400 }))
  t0 = Date.now()
  await room(self)
  check('#98 a server that doesn’t answer holds the render up only for the time limit', order.join() === 'before,free' && Date.now() - t0 < 2500 && self.lastWriterRelease?.ok === false, `${Date.now() - t0} ms`)
  mode = 'json'
  order.length = 0
  self = fake(false, undefined)
  await room(self)
  check('#98 no release set (older callers): as before', order.join() === 'before,free')
}
check('#98 the app and the MCP server both set it, from the saved switch', /studio\.releaseWriter = \(\{ now = false \} = \{\}\) => \{\s*const w = writerUnloadOf\(readSettings\(BASE\)\)/.test(main) && /studio\.releaseWriter = \(\{ now = false \} = \{\}\) => \{\s*const w = \{ \.\.\.openaiServerOf\(readSettings\(BASE\)\)/.test(mcp) && /unload: !!s\.openaiUnload/.test(main) && /unload: !!s\.openaiUnload/.test(mcp))
check('#98 the switch is kept as true or false, and Unload now runs the same call', /if \('openaiUnload' in safe\) safe\.openaiUnload = !!safe\.openaiUnload/.test(main) && /handle\('prompts:openaiUnload'/.test(main) && /openaiUnload: call\('prompts:openaiUnload'\)/.test(preload))
check('#98 Settings → Prompt writer → OpenAI-compatible has the switch and Unload now', /label="Unload before renders"/.test(settingsJsx) && /save\(\{ openaiUnload: on \}\)/.test(settingsJsx) && /window\.ivstudio\.prompts\.openaiUnload\(\)/.test(settingsJsx))
server.close()

// no long dashes in what this work added for people to read
const added = [tour, mvJsx, settingsJsx].join('\n')
const lines = added.split('\n').filter((l) => /Unload before renders|Interface size|mv-guide-error|can’t find the song|Unload now|Didn’t unload|Compact/.test(l))
check('no long dashes in the new words', lines.length > 3 && !lines.some((l) => /—/.test(l)))

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
