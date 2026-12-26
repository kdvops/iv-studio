// Updates never delete what a person keeps inside IV Studio's own program folder: the folder pickers refuse it
// (datafolder.js inProgram, comfyinstall.js checkFolder), the portable swap moves only program files
// (portableupdate.js, run for real by PowerShell on Windows), files an installer left set aside come back, and the
// installer's list of program files is the same one. The installer itself: scripts/installer-keeps-data-selftest.mjs.
//   node test/update-keeps-data.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkFolder } from '../src/service/comfyinstall.js'
import { KEPT_SUFFIX, chooseTarget, forgetPointer, inProgram, movableEntries, programReason, recoverKept, warnOnce, writePointer } from '../src/service/datafolder.js'
import { dataLocation, programDir } from '../src/service/paths.js'
import { PROGRAM_NAMES, installScript } from '../src/service/portableupdate.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}
const WIN = process.platform === 'win32'
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'iv-keeps-')))
const write = (p, s = 'x') => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, s))
const program = path.join(tmp, 'Programs', 'IV Studio')
const def = path.join(tmp, 'AppData', 'IV Studio')
write(path.join(program, 'IV Studio.exe'))
write(path.join(def, 'settings.json'), '{}')

await ok('the program folder is the one the exe is in; a dev copy has none', () => {
  assert.equal(programDir({ execPath: path.join(program, 'IV Studio.exe') }), program)
  assert.equal(programDir({ execPath: '/Applications/IV Studio.app/Contents/MacOS/IV Studio' }), '/Applications/IV Studio.app')
  assert.equal(programDir({ execPath: path.join(tmp, 'electron.exe') }), null)
})

await ok('Move refuses the program folder and anything in it', () => {
  const opts = { from: def, defaultDir: def, program }
  for (const p of [program, path.join(program, 'My studio'), path.join(program, 'data'), path.join(program, 'resources', 'x')]) assert.throws(() => chooseTarget(p, opts), { message: programReason(program) }, p)
  assert.equal(chooseTarget(path.join(tmp, 'Elsewhere'), opts), path.join(tmp, 'Elsewhere'))
  // a name that only starts the same is another folder
  assert.equal(chooseTarget(`${program} data`, opts), `${program} data`)
  // a dev copy has no program folder
  assert.equal(chooseTarget(path.join(program, 'My studio'), { from: def, defaultDir: def }), path.join(program, 'My studio'))
})

await ok('a link that leads into the program folder counts', () => {
  const link = path.join(tmp, 'link')
  fs.symlinkSync(program, link, WIN ? 'junction' : 'dir')
  assert.ok(inProgram(path.join(link, 'new'), program))
  fs.unlinkSync(link)
})

await ok('a portable copy’s data folder is allowed, its other folders aren’t', () => {
  const data = path.join(program, 'data')
  assert.equal(inProgram(path.join(data, 'videos'), program, { except: data }), false)
  assert.equal(inProgram(path.join(program, 'videos'), program, { except: data }), true)
  assert.equal(inProgram(path.join(program, 'videos'), null), false)
})

await ok('Get ComfyUI refuses it too', () => {
  const refuse = (p) => (inProgram(p, program) ? programReason(program) : null)
  assert.equal(checkFolder(path.join(program, 'ComfyUI'), { refuse, freeOf: () => 1e12 }), programReason(program))
  assert.equal(checkFolder(path.join(tmp, 'ComfyUI'), { refuse, freeOf: () => 1e12 }), null)
})

await ok('files an installer left set aside come back, but not while it may still be running', () => {
  const dir = path.join(program, 'My studio', 'IV')
  const kept = program + KEPT_SUFFIX
  write(path.join(kept, 'My studio', 'IV', 'projects', 'p.json'))
  write(path.join(kept, 'notes.txt'))
  assert.equal(recoverKept(dir), false, 'a fresh one is left alone')
  const later = Date.now() + 5 * 60 * 1000
  assert.equal(recoverKept(dir, { now: later }), true)
  assert.ok(fs.existsSync(path.join(dir, 'projects', 'p.json')))
  assert.ok(fs.existsSync(path.join(kept, 'notes.txt')), 'what it wasn’t asked for stays for the installer')
  assert.equal(recoverKept(dir, { now: later }), false, 'nothing to do when it’s there')
  assert.equal(recoverKept(path.join(tmp, 'gone', 'x'), { now: later }), false)
  fs.rmSync(kept, { recursive: true })
})

await ok('the warning is said once, and a lost folder can be let go of', () => {
  const dir = path.join(program, 'My studio')
  writePointer(def, { to: dir, from: def, entries: ['settings.json'] })
  assert.equal(warnOnce(def), true)
  assert.equal(warnOnce(def), false)
  const where = () => dataLocation({ env: { APPDATA: path.dirname(def) }, execPath: path.join(program, 'IV Studio.exe'), platform: 'win32' })
  assert.equal(where().dir, dir)
  forgetPointer(def)
  assert.equal(where().source, 'default')
  assert.deepEqual(movableEntries(def), ['settings.json'], 'the old pointer isn’t taken for data')
})

await ok('the installer knows the same program files and the same folder name', () => {
  const nsh = fs.readFileSync(new URL('../build/installer.nsh', import.meta.url), 'utf8')
  const names = [...nsh.matchAll(/StrCmp \$ivName "([^"]+)" whoseDone/g)].map((m) => m[1]).filter((x) => !/^\.\.?$/.test(x))
  const own = names.map((x) => (x === '${APP_EXECUTABLE_FILENAME}' ? 'IV Studio.exe' : x === '${UNINSTALL_FILENAME}' ? 'Uninstall IV Studio.exe' : x))
  assert.deepEqual(own.sort(), [...PROGRAM_NAMES].sort())
  assert.match(nsh, new RegExp(`IV_KEPT_SUFFIX "${KEPT_SUFFIX.replace(/[()]/g, '\\$&')}"`))
})

if (WIN)
  await ok('the real swap script updates the program and leaves everything else', () => {
    const app = path.join(tmp, "Pat's portable")
    const work = path.join(app, 'data', 'updates')
    const staged = path.join(work, 'new-2')
    const files = ['IV Studio.exe', 'resources/app.asar', 'locales/en-US.pak', 'ffmpeg.dll', 'resources.pak', 'icudtl.dat']
    for (const f of files) write(path.join(app, f), 'old'), write(path.join(staged, f), 'new')
    write(path.join(app, 'retired.dll'), 'old') // the new version no longer has it
    write(path.join(staged, 'brand-new.bin'), 'new')
    const mine = ['data/projects/p.json', 'My studio/projects/p.json', 'ComfyUI/main.py', 'odd.dll/mine.txt', 'notes.txt']
    for (const f of mine) write(path.join(app, f), 'mine')
    const script = path.join(work, 'install.ps1')
    fs.writeFileSync(script, installScript({ pid: 99999999, appDir: app, staged, log: path.join(work, 'update.log'), relaunch: false }))
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    assert.match(fs.readFileSync(path.join(work, 'update.log'), 'utf8'), /installed/)
    for (const f of [...files, 'brand-new.bin']) assert.equal(fs.readFileSync(path.join(app, f), 'utf8'), 'new', f)
    for (const f of mine) assert.equal(fs.readFileSync(path.join(app, f), 'utf8'), 'mine', f)
    assert.ok(!fs.existsSync(path.join(app, 'retired.dll')), 'an old program file is gone')
    assert.deepEqual(fs.readdirSync(work).sort(), ['install.ps1', 'update.log'])
  })

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
