// The real installer flow, end to end, on a throwaway product: does an update keep the folders a person has inside the
// install folder? electron-builder builds small installers for "IV Update Test" (its own app ID, no shortcuts, a tiny
// stand-in program) with build/installer.nsh, and they install, update and uninstall in a temporary folder. It never
// builds, runs or changes IV Studio itself. Windows only.
//   node scripts/installer-keeps-data-selftest.mjs [an older installer.nsh, to show updates from that version]
// The checks run side by side, each its own process with its own test product and folder (about a minute).
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'win32') throw new Error('Windows only.')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const { build, Platform, Arch } = require('electron-builder')
const base = require('../package.json').build
const older = process.argv[2] || ''
const LANES = 9 // one a check
const lane = Number(process.env.IV_LANE || 0)
if (!lane) {
  const results = await Promise.all(
    Array.from({ length: LANES }, (_, i) => new Promise((resolve) => {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), older], { env: { ...process.env, IV_LANE: String(i + 1) } })
      let out = ''
      p.stdout.on('data', (d) => (out += d))
      p.stderr.on('data', (d) => (out += d))
      p.on('exit', (code) => (console.log(code && !/^FAIL/m.test(out) ? out.slice(-3000) : out.split(/\r?\n/).filter((l) => /^(ok  |FAIL|left)/.test(l)).join('\n')), resolve(code)))
    }))
  )
  process.exit(results.some(Boolean) ? 1 : 0)
}
const NAME = `IV Update Test ${lane}`
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-installer-'))
const install = path.join(tmp, "Pat's apps", NAME)
const kept = `${install} (kept while updating)`
const write = (p, s) => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, s))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function installer(version, nsh) {
  const dir = path.join(tmp, `build-${version}`)
  fs.cpSync(path.join(root, 'build'), path.join(dir, 'build'), { recursive: true })
  // the "couldn't be moved" message has no silent answer in the real installer; here nobody is there to press OK
  const text = fs.readFileSync(nsh, 'utf8').replace(/(MessageBox MB_OK\|MB_ICONEXCLAMATION "IV Studio wasn't updated[^\n]*?")(\r?\n)/, '$1 /SD IDOK$2')
  fs.writeFileSync(path.join(dir, 'build', 'installer.nsh'), text)
  write(path.join(dir, 'package.json'), JSON.stringify({ name: `iv-update-test-${lane}`, version, description: 'test', author: 'test' }))
  const app = path.join(dir, 'app')
  fs.mkdirSync(app)
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'where.exe'), path.join(app, `${NAME}.exe`))
  for (const f of ['resources/app.asar', 'locales/en-US.pak', 'ffmpeg.dll', 'icudtl.dat', 'LICENSE.electron.txt']) write(path.join(app, f), version)
  await build({
    projectDir: dir,
    prepackaged: app,
    publish: 'never',
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    config: { appId: `ai.infinitevariance.updatetest${lane}`, productName: NAME, electronVersion: '44.9.1', directories: { output: 'out', buildResources: 'build' }, win: { icon: base.win.icon }, nsis: { ...base.nsis, createDesktopShortcut: false, createStartMenuShortcut: false, shortcutName: NAME, uninstallDisplayName: NAME, artifactName: 'IV-Update-Test-Setup.exe' } }
  })
  return path.join(dir, 'out', 'IV-Update-Test-Setup.exe')
}

const run = (exe, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(exe, args, { stdio: 'ignore', windowsVerbatimArguments: true })
    const t = setTimeout(() => (p.kill(), reject(new Error(`${path.basename(exe)} didn't finish`))), 60_000)
    p.on('error', reject).on('exit', (code) => (clearTimeout(t), resolve(code)))
  })
const fresh = (setup) => run(setup, ['/S', `/D=${install}`])
const update = (setup) => run(setup, ['--updated', '/S']) // as electron-updater starts it
async function uninstall() {
  const un = path.join(install, `Uninstall ${NAME}.exe`)
  if (fs.existsSync(un)) await run(un, ['/S', `_?=${install}`])
}

const outside = path.join(tmp, 'outside')
const MINE = ['My studio/projects/p1/project.json', 'My studio/settings.json', 'IV Studio/media/face.png', 'data/projects/p2.json', 'ComfyUI/main.py', 'odd.dll/mine.txt', 'notes.txt']
function mine() {
  write(path.join(outside, 'model.bin'), 'big')
  for (const f of MINE) write(path.join(install, f), `mine ${f}`)
  fs.symlinkSync(outside, path.join(install, 'My studio', 'link'), 'junction')
}
const lost = () => [...MINE.filter((f) => !fs.existsSync(path.join(install, f)) || fs.readFileSync(path.join(install, f), 'utf8') !== `mine ${f}`), ...(fs.existsSync(path.join(install, 'My studio', 'link', 'model.bin')) ? [] : ['link'])]
const version = () => (fs.existsSync(path.join(install, 'resources', 'app.asar')) ? fs.readFileSync(path.join(install, 'resources', 'app.asar'), 'utf8') : null)
const keptAll = (v) => {
  assert.equal(lost().join(', '), '')
  assert.equal(version(), v, 'program version')
  assert.ok(!fs.existsSync(kept), 'nothing left set aside')
  assert.ok(fs.existsSync(path.join(outside, 'model.bin')), 'a linked folder is untouched')
}

let failed = 0
let nth = 0
const ok = async (name, fn) => {
  if (++nth !== lane) return
  await uninstall()
  for (const d of [install, kept]) {
    if (fs.existsSync(path.join(d, 'My studio', 'link'))) fs.rmdirSync(path.join(d, 'My studio', 'link'))
    fs.rmSync(d, { recursive: true, force: true })
  }
  const at = Date.now()
  try {
    await fn()
    console.log(`ok   ${name} (${((Date.now() - at) / 1000).toFixed(1)} s)`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name}: ${err.message}`)
  }
}

try {
  const nsh = path.join(root, 'build', 'installer.nsh')
  const setups = (...versions) => Promise.all(versions.map((v) => installer(v, v.startsWith('1.') ? older : nsh)))
  const first = older ? '1.0.0' : '2.0.0'

  if (!older) nth = 2 // the two that need the older installer
  else {
    await ok('the older installer alone does delete them (the bug)', async () => {
      const [v1, v1b] = await setups('1.0.0', '1.0.1')
      await fresh(v1), mine()
      await update(v1b)
      assert.equal(version(), '1.0.1')
      assert.ok(lost().length >= MINE.length, `still there: ${MINE.length - lost().length}`)
      assert.ok(!fs.existsSync(path.join(outside, 'model.bin')), 'files behind a link outside the install folder survived')
    })
    await ok('the first update from the older version keeps them', async () => {
      const [v1, v2] = await setups('1.0.0', '2.0.0')
      await fresh(v1), mine()
      assert.equal(await update(v2), 0)
      keptAll('2.0.0')
    })
  }
  await ok('an update keeps them', async () => {
    const [v2, v3] = await setups('2.0.0', '3.0.0')
    await fresh(v2), mine()
    assert.equal(await update(v3), 0)
    keptAll('3.0.0')
  })
  await ok('running Setup.exe by hand keeps them', async () => {
    const [v2, v3] = await setups('2.0.0', '3.0.0')
    await fresh(v2), mine()
    assert.equal(await run(v3, ['/S']), 0)
    keptAll('3.0.0')
  })
  await ok('with nothing of the person’s there, an update leaves only the program', async () => {
    const [from, v3] = await setups(first, '3.0.0')
    await fresh(from)
    const before = fs.readdirSync(install).sort()
    assert.equal(await update(v3), 0)
    assert.equal(version(), '3.0.0')
    assert.deepEqual(fs.readdirSync(install).sort(), before)
    assert.ok(!fs.existsSync(kept))
  })
  await ok('a file in use for two seconds: it waits, then updates', async () => {
    const [from, v3] = await setups(first, '3.0.0')
    await fresh(from), mine()
    const fd = fs.openSync(path.join(install, 'My studio', 'settings.json'), 'r+')
    const going = update(v3)
    await sleep(2000)
    fs.closeSync(fd)
    assert.equal(await going, 0)
    keptAll('3.0.0')
  })
  await ok('a file that stays in use: nothing is removed and it stops', async () => {
    const [from, v3] = await setups(first, '3.0.0')
    await fresh(from), mine()
    const fd = fs.openSync(path.join(install, 'My studio', 'settings.json'), 'r+')
    try {
      assert.equal(await update(v3), 2)
      keptAll(first)
    } finally {
      fs.closeSync(fd)
    }
  })
  await ok('files set aside by an installer that was cut off come back', async () => {
    const [v2, v3] = await setups('2.0.0', '3.0.0')
    await fresh(v2), mine()
    fs.mkdirSync(kept)
    for (const n of ['My studio', 'ComfyUI', 'notes.txt']) fs.renameSync(path.join(install, n), path.join(kept, n))
    assert.equal(await update(v3), 0)
    keptAll('3.0.0')
  })
  await ok('uninstalling keeps them and removes the program', async () => {
    const [v2] = await setups('2.0.0')
    await fresh(v2), mine()
    await uninstall()
    keptAll(null)
    assert.ok(!fs.existsSync(path.join(install, `${NAME}.exe`)))
  })
} finally {
  await uninstall().catch(() => {})
  const link = path.join(install, 'My studio', 'link')
  if (fs.existsSync(link)) fs.rmdirSync(link)
  if (process.env.KEEP) console.log(tmp)
  else fs.rmSync(tmp, { recursive: true, force: true })
  // the installer keeps a copy of itself for the next update; nothing else is in there
  fs.rmSync(path.join(process.env.LOCALAPPDATA, `iv-update-test-${lane}-updater`), { recursive: true, force: true })
  // the test product's own registry entries go with its uninstaller (reg answers 1 when it finds none)
  const found = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/f', NAME, '/d'], { encoding: 'utf8' })
  if (found.status === 0) console.log(`left in the registry:\n${found.stdout}`)
}
process.exit(failed ? 1 : 0)
