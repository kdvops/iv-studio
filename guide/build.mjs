// Builds the IV Studio Guide PDF from guide/guide.html (see guide/README.md).
//
//   node guide/build.mjs              writes resources/guide/IV Studio Guide.pdf (the copy the app ships and opens)
//   node guide/build.mjs --out x.pdf  writes it somewhere else
//
// It checks the source first (no long dashes, every picture there), lays the pages out in a hidden Electron window
// (paginate.js) and prints them with Electron's printToPDF. It stops when a block is too tall for a page.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const args = process.argv.slice(2)
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null
const out = path.resolve(outArg || path.join(root, 'resources', 'guide', 'IV Studio Guide.pdf'))

const fail = (msg) => {
  console.error(`guide: ${msg}`)
  process.exit(1)
}
const src = fs.readFileSync(path.join(here, 'guide.html'), 'utf8')
// house rule: no long dashes anywhere in the guide
for (const f of ['guide.html', 'guide.css']) {
  const text = fs.readFileSync(path.join(here, f), 'utf8')
  const at = text.indexOf(String.fromCharCode(0x2014))
  if (at >= 0) fail(`${f} has a long dash near: ${text.slice(Math.max(0, at - 40), at + 40)}`)
}
// every screenshot and picture it names is there
const missing = [...src.matchAll(/src="([^"]+)"/g)].map((m) => m[1]).filter((p) => !/^(data|https?):/.test(p) && !fs.existsSync(path.join(here, p)))
if (missing.length) fail(`missing pictures: ${missing.join(', ')}`)
const markersFile = path.join(here, 'shots', 'markers.json')
const markers = fs.existsSync(markersFile) ? fs.readFileSync(markersFile, 'utf8') : '{}'

const built = path.join(here, '_built.html')
const report = path.join(here, '_report.json')
fs.writeFileSync(built, src.replace('<!--MARKERS-->', `<script>window.MARKERS = ${markers.trim()}</script>`))
const tmpPdf = path.join(here, '_guide.pdf')
const electron = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const r = spawnSync(electron, [path.join(here, 'print.cjs'), built, tmpPdf, report], { env, stdio: 'inherit', timeout: 180000 })
const result = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')) : { error: `Electron ended without a report (exit ${r.status})` }
for (const f of [built, report]) fs.rmSync(f, { force: true })
if (result.error) fail(result.error)
if (result.tooTall.length) fail(`too tall for a page:\n  ${result.tooTall.join('\n  ')}`)
if (result.missingMarkers.length) console.warn(`guide: markers not found (shoot again?): ${result.missingMarkers.join(', ')}`)
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.renameSync(tmpPdf, out)
const mb = (fs.statSync(out).size / 1048576).toFixed(1)
console.log(`guide: ${result.pages} pages, ${mb} MB -> ${path.relative(root, out)}`)
for (const c of result.chapters) console.log(`  p${String(c.page).padStart(3)}  ${c.title}`)
