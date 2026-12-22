// The Incognito guard (incognitoguard.js, incognitopin.js, src/main/incognitoguard.js): the PIN kept only as a salted
// scrypt hash, the wait after wrong tries, leave-when-idle held off by busy work, the panic key's settings, which windows
// are hidden from capture, the settings' defaults, the hash kept from the window, and the MCP server's lock rule.
//   node test/incognito-guard.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterWrong, allowedWhileLocked, cleanHotkey, cleanIdle, FREE_TRIES, GUARD_DEFAULTS, GUARD_KEYS, GUARD_PRIVATE, hotkeyFromKey, hotkeyWords, idleAction, idleInput, idleStep, IDLE_MINUTES, LOCK_MARKER, MAX_WAIT_MS, mcpLockedOut, NOTICE_MS, pinProblem, pinStillGuards, publicGuard, sendWhileLocked, shouldProtect, triesLeft, waitLeft, waitWords, withoutGuard } from '../src/service/incognitoguard.js'
import { checkPin, hashPin, lockStillGuards, processAlive, readMarker, writeMarker } from '../src/service/incognitopin.js'
import { readSettings, writeSettings } from '../src/service/paths.js'

let n = 0
const ok = (name, fn) => (fn(), n++, console.log('ok ', name))
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ivguard-'))

// ---------- the PIN ----------
ok('a PIN is 4 to 12 numbers', () => {
  for (const p of ['1234', '000000', '123456789012']) assert.equal(pinProblem(p), null, p)
  for (const p of ['', '123', '1234567890123', '12a4', ' 1234', '12.4', null]) assert.ok(pinProblem(p), String(p))
})

ok('only a salted scrypt hash is kept, and it checks the PIN', () => {
  const rec = hashPin('4821')
  assert.equal(rec.kdf, 'scrypt')
  assert.ok(rec.N >= 16384 && rec.r && rec.p)
  assert.match(rec.salt, /^[0-9a-f]{32}$/)
  assert.match(rec.hash, /^[0-9a-f]{64}$/)
  // only these fields, none of them the PIN (the random hex salt and hash can contain the same digits by chance)
  assert.deepEqual(Object.keys(rec).sort(), ['N', 'hash', 'kdf', 'p', 'r', 'salt', 'space', 'v'])
  assert.ok(Object.values(rec).every((v) => String(v) !== '4821'), 'the PIN itself is nowhere in the record')
  assert.equal(checkPin('4821', rec), true)
  for (const wrong of ['4822', '48210', '1234', '', 'abcd', null]) assert.equal(checkPin(wrong, rec), false, String(wrong))
  const again = hashPin('4821')
  assert.notEqual(again.salt, rec.salt, 'a new salt every time')
  assert.notEqual(again.hash, rec.hash, 'so the same PIN never hashes the same')
  assert.equal(checkPin('4821', null), false)
  assert.equal(checkPin('4821', { ...rec, kdf: 'plain' }), false)
  assert.throws(() => hashPin('12'), /4 to 12/)
})

ok('changing the PIN keeps the lock tied to the same Incognito', () => {
  const a = hashPin('1111')
  const b = hashPin('2222', { space: a.space })
  assert.equal(b.space, a.space)
  assert.equal(checkPin('1111', b), false)
  assert.equal(checkPin('2222', b), true)
})

// ---------- wrong tries ----------
ok('the first wrong tries are free, then each waits longer, up to 15 minutes', () => {
  let t = null
  const now = 1_000_000
  for (let i = 1; i < FREE_TRIES; i++) {
    t = afterWrong(t, now)
    assert.equal(t.count, i)
    assert.equal(waitLeft(t, now), 0, `try ${i} needs no wait`)
  }
  assert.equal(triesLeft(t), 1)
  t = afterWrong(t, now)
  assert.equal(waitLeft(t, now), 30_000, 'the fifth wrong PIN waits 30 s')
  t = afterWrong(t, now)
  assert.equal(waitLeft(t, now), 60_000)
  t = afterWrong(t, now)
  assert.equal(waitLeft(t, now), 120_000)
  for (let i = 0; i < 20; i++) t = afterWrong(t, now)
  assert.equal(waitLeft(t, now), MAX_WAIT_MS, 'never more than 15 minutes')
  assert.equal(waitLeft(t, now + MAX_WAIT_MS), 0, 'and it runs out')
  assert.equal(waitLeft(null, now), 0)
  assert.equal(waitWords(25_000), '25 s')
  assert.equal(waitWords(120_000), '2 min')
})

ok('the guard checks the wait before the PIN, and a right PIN clears the count (main side)', () => {
  const main = read('src/main/incognitoguard.js')
  const prove = main.slice(main.indexOf('function proveWithPin'), main.indexOf('function storePin'))
  assert.ok(prove.indexOf('waitLeft(') < prove.indexOf('checkPin('), 'a try during the wait is refused without checking')
  assert.match(prove, /checkPin\(pin, s\.incognitoPin\)\) return save\(\{ incognitoPinTries: null \}\)/)
  assert.match(prove, /afterWrong\(s\.incognitoPinTries\)/)
  assert.ok(!/console\.(log|error)\([^)]*pin/i.test(main), 'the PIN is never logged')
})

// ---------- the lock follows its Incognito ----------
ok('a lock whose Incognito folder is gone (shredded) guards nothing', () => {
  const dir = tmp()
  const inc = path.join(dir, 'incognito')
  const rec = hashPin('9090')
  assert.equal(lockStillGuards(inc, rec), false, 'no folder yet')
  writeMarker(inc, rec)
  assert.equal(readMarker(inc), rec.space)
  assert.ok(fs.existsSync(path.join(inc, LOCK_MARKER)))
  assert.equal(lockStillGuards(inc, rec), true)
  assert.equal(lockStillGuards(inc, hashPin('9090')), false, 'another lock’s record')
  fs.rmSync(inc, { recursive: true, force: true })
  assert.equal(lockStillGuards(inc, rec), false, 'shredded: the lock goes')
  assert.equal(pinStillGuards(null, rec.space), false)
})

// ---------- idle ----------
const MIN = 60_000
ok('leave when idle: off, then the notice after the minutes, then it acts 30 s later', () => {
  let s = { lastInput: 0, noticeAt: null }
  let r = idleStep(s, { now: 10 * MIN, minutes: 0 })
  assert.equal(r.action, 'none', 'off never acts')
  r = idleStep(s, { now: 4 * MIN, minutes: 5 })
  assert.equal(r.action, 'none')
  r = idleStep(r.state, { now: 5 * MIN, minutes: 5 })
  assert.equal(r.action, 'notice', 'five minutes with no input: the notice')
  r = idleStep(r.state, { now: 5 * MIN + NOTICE_MS - 1, minutes: 5 })
  assert.equal(r.action, 'none', 'the notice runs its 30 s')
  r = idleStep(r.state, { now: 5 * MIN + NOTICE_MS, minutes: 5 })
  assert.equal(r.action, 'act')
})

ok('input or Stay during the notice takes it down and starts the count again', () => {
  let r = idleStep({ lastInput: 0, noticeAt: null }, { now: 15 * MIN, minutes: 15 })
  assert.equal(r.action, 'notice')
  r = idleInput(r.state, 15 * MIN + 5000)
  assert.equal(r.action, 'cancel')
  r = idleStep(r.state, { now: 15 * MIN + NOTICE_MS + 10, minutes: 15 })
  assert.equal(r.action, 'none', 'nothing happens when the notice would have ended')
  r = idleStep(r.state, { now: 30 * MIN + 5000, minutes: 15 })
  assert.equal(r.action, 'notice', 'another 15 minutes from the input')
  assert.equal(idleInput({ lastInput: 0, noticeAt: null }, 1).action, 'none')
})

ok('busy work holds the count at zero, takes a notice down, and the count starts when it ends', () => {
  let r = idleStep({ lastInput: 0, noticeAt: null }, { now: 60 * MIN, minutes: 5, busy: true })
  assert.equal(r.action, 'none', 'an hour idle, but a render is running: nothing')
  r = idleStep(r.state, { now: 90 * MIN, minutes: 5, busy: true })
  assert.equal(r.action, 'none')
  r = idleStep(r.state, { now: 90 * MIN + 1, minutes: 5 })
  assert.equal(r.action, 'none', 'the render ended: counting from now')
  r = idleStep(r.state, { now: 95 * MIN, minutes: 5 })
  assert.equal(r.action, 'notice')
  r = idleStep(r.state, { now: 95 * MIN + 1000, minutes: 5, busy: true })
  assert.equal(r.action, 'cancel', 'work started during the notice: it comes down')
  r = idleStep(r.state, { now: 95 * MIN + NOTICE_MS + 1000, minutes: 5, busy: true })
  assert.equal(r.action, 'none', 'and never acts while it runs')
})

ok('a test copy can make the minute shorter', () => {
  const r = idleStep({ lastInput: 0, noticeAt: null }, { now: 1500, minutes: 5, minuteMs: 300 })
  assert.equal(r.action, 'notice')
  assert.equal(idleStep(r.state, { now: 1500 + 2000, minutes: 5, minuteMs: 300, noticeMs: 2000 }).action, 'act')
})

ok('idle choices and what idle does', () => {
  assert.deepEqual(IDLE_MINUTES, [0, 5, 15, 30, 60])
  assert.equal(cleanIdle(15), 15)
  assert.equal(cleanIdle('30'), 30)
  for (const v of [7, -1, 'x', null, undefined, 1e9]) assert.equal(cleanIdle(v), 0, String(v))
  assert.equal(idleAction({}), 'leave')
  assert.equal(idleAction({ incognitoIdleDo: 'lock' }), 'leave', 'no lock set: lock means leave')
  assert.equal(idleAction({ incognitoIdleDo: 'lock', incognitoPin: hashPin('1234') }), 'lock')
})

ok('the main side counts input in IV Studio’s own windows, not the whole PC', () => {
  const main = read('src/main/incognitoguard.js')
  assert.match(main, /webContents\.on\('input-event'/)
  assert.ok(!/getSystemIdleTime/.test(main), 'powerMonitor.getSystemIdleTime is the whole PC’s idle time')
  const index = read('src/main/index.js')
  const busy = index.slice(index.indexOf('guard = createGuard('), index.indexOf('createWindow()', index.indexOf('guard = createGuard(')))
  for (const w of ['busy()', 'pending.size', 'trainings?.active', 'trainQueue.busy()']) assert.ok(busy.includes(w), `busy counts ${w}`)
})

// ---------- the panic key ----------
ok('panic key settings: cleaned to one accelerator, with Ctrl, Alt, Cmd or the Windows key', () => {
  assert.equal(cleanHotkey('Ctrl+Alt+H'), 'Ctrl+Alt+H')
  assert.equal(cleanHotkey('alt + ctrl + h'), 'Ctrl+Alt+H', 'any order and case')
  assert.equal(cleanHotkey('Control+Shift+F12'), 'Ctrl+Shift+F12')
  assert.equal(cleanHotkey('Win+Q'), 'Super+Q')
  assert.equal(cleanHotkey('Command+Option+P'), 'Alt+Cmd+P')
  assert.equal(cleanHotkey('CmdOrCtrl+Alt+7'), 'CmdOrCtrl+Alt+7')
  assert.equal(cleanHotkey('Ctrl+Alt+Space'), 'Ctrl+Alt+Space')
  for (const bad of ['H', 'Shift+H', 'Ctrl+Alt', 'Ctrl+H+J', 'Ctrl+Alt+Delete', 'Ctrl++', '', null, 'Ctrl+Alt+F25', 'Ctrl+Alt+Enter']) assert.equal(cleanHotkey(bad), null, String(bad))
  assert.equal(GUARD_DEFAULTS.incognitoHotkey, 'Ctrl+Alt+H')
})

ok('a key pressed in Settings becomes the accelerator', () => {
  const k = (code, m = {}) => hotkeyFromKey({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m })
  assert.equal(k('KeyJ', { ctrlKey: true, altKey: true }), 'Ctrl+Alt+J')
  assert.equal(k('Digit4', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+4')
  assert.equal(k('F9', { altKey: true }), 'Alt+F9')
  assert.equal(k('ArrowUp', { ctrlKey: true, altKey: true }), 'Ctrl+Alt+Up')
  assert.equal(k('KeyP', { metaKey: true }), 'Super+P')
  assert.equal(hotkeyFromKey({ code: 'KeyP', metaKey: true }, 'darwin'), 'Cmd+P')
  assert.equal(k('ControlLeft', { ctrlKey: true }), null, 'only a modifier so far')
  assert.equal(k('KeyH'), null, 'no modifier')
  assert.equal(k('KeyH', { shiftKey: true }), null, 'Shift alone')
  assert.equal(hotkeyWords('Ctrl+Alt+H'), 'Ctrl+Alt+H')
  assert.equal(hotkeyWords('Super+Q'), 'Win+Q')
  assert.equal(hotkeyWords('Ctrl+Alt+H', 'darwin'), '⌃⌥H')
  assert.equal(hotkeyWords(null), 'None')
})

ok('the panic key is registered only in Incognito, says when it is taken, and is let go on quit', () => {
  const main = read('src/main/incognitoguard.js')
  const reg = main.slice(main.indexOf('function registerHotkey'), main.indexOf('function keyFree'))
  assert.match(reg, /if \(!incognito\) return/)
  assert.match(reg, /globalShortcut\.register\(acc, panic\)/)
  assert.match(reg, /is taken by another program/)
  assert.match(main, /app\.on\('will-quit'[\s\S]{0,120}globalShortcut\.unregister\(hotkey\.key\)/)
  const panic = main.slice(main.indexOf('function panic'), main.indexOf('function registerHotkey'))
  assert.match(panic, /if \(hidden\) return reveal\(\)/, 'pressed again: back')
  assert.match(panic, /incognitoPanic === 'leave' && !isBusy\(\)/, 'leave only when nothing is running, else hide')
  assert.match(read('src/main/index.js'), /'second-instance'[\s\S]{0,200}guard\?\.reveal\(\)/, 'opening IV Studio again brings it back')
})

// ---------- hiding from screen capture ----------
ok('which windows get content protection: every window, only in Incognito, unless turned off', () => {
  assert.equal(shouldProtect({}, true), true, 'on by default in Incognito')
  assert.equal(shouldProtect({ incognitoHide: true }, true), true)
  assert.equal(shouldProtect({ incognitoHide: false }, true), false)
  assert.equal(shouldProtect({ incognitoHide: true }, false), false, 'the normal space is never hidden')
  assert.equal(shouldProtect(GUARD_DEFAULTS, true), true)
  const main = read('src/main/incognitoguard.js')
  assert.match(main, /if \(incognito\)\s+app\.on\('browser-window-created'/, 'every window IV Studio opens in Incognito, as it opens')
  assert.match(main, /setContentProtection\(shouldProtect\(settings\(\), incognito\)\)/)
  const index = read('src/main/index.js')
  assert.ok(index.indexOf('guard = createGuard(') < index.indexOf('createWindow()', index.indexOf('guard = createGuard(')), 'the guard is made before the main window')
})

// ---------- settings ----------
ok('the guard’s settings are kept, with their defaults', () => {
  const dir = tmp()
  const s = readSettings(dir)
  for (const [k, v] of Object.entries(GUARD_DEFAULTS)) assert.deepEqual(s[k], v, k)
  assert.equal(s.incognitoHide, true, 'hiding from capture is on by default')
  assert.equal(s.incognitoIdle, 0, 'leave when idle is off by default')
  assert.equal(s.incognitoPanic, 'hide')
  const rec = hashPin('5555')
  writeSettings({ incognitoPin: rec, incognitoHotkey: 'Ctrl+Alt+J', incognitoIdle: 15, incognitoIdleDo: 'lock', incognitoHello: true, incognitoOpen: { pid: 1, at: 'x' }, incognitoPinTries: { count: 2, until: 0 } }, dir)
  const back = readSettings(dir)
  assert.deepEqual(back.incognitoPin, rec)
  assert.equal(back.incognitoHotkey, 'Ctrl+Alt+J')
  assert.equal(back.incognitoIdle, 15)
  assert.equal(checkPin('5555', back.incognitoPin), true)
})

ok('the window never gets the hash, the tries or the open stamp, and can’t write any guard key', () => {
  const s = { comfyUrl: 'x', ...GUARD_DEFAULTS, incognitoPin: hashPin('1234'), incognitoPinTries: { count: 1 }, incognitoOpen: { pid: 2 } }
  const pub = publicGuard(s)
  for (const k of GUARD_PRIVATE) assert.ok(!(k in pub), k)
  assert.equal(pub.hasIncognitoPin, true)
  assert.equal(pub.incognitoHotkey, 'Ctrl+Alt+H', 'the plain options are fine to show')
  assert.equal(publicGuard({}).hasIncognitoPin, false)
  assert.deepEqual(withoutGuard({ accent: 'red', incognitoPin: 'x', incognitoHide: false, incognitoOpen: {} }), { accent: 'red' })
  const index = read('src/main/index.js')
  const pub2 = index.slice(index.indexOf('const publicSettings'), index.indexOf('const comfyKey'))
  assert.match(pub2, /return publicGuard\(\{ \.\.\.rest/, 'settings:get and everything else built on publicSettings')
  const set = index.slice(index.indexOf("handle('settings:set'"), index.indexOf("if ('openaiUrl' in safe)"))
  assert.match(set, /for \(const k of GUARD_KEYS\) delete safe\[k\]/, 'settings:set drops guard keys')
  assert.deepEqual(GUARD_KEYS, Object.keys(GUARD_DEFAULTS))
})

// ---------- while locked ----------
ok('while locked the window may only ask the guard (and the app basics), and hears only the guard', () => {
  for (const c of ['guard:status', 'guard:unlock', 'guard:leave', 'guard:resetPin', 'app:info', 'settings:get']) assert.equal(allowedWhileLocked(c), true, c)
  for (const c of ['projects:list', 'library:list', 'chat:send', 'incognito:set', 'edits:get', 'files:reveal', 'settings:set', 'images:list']) assert.equal(allowedWhileLocked(c), false, c)
  assert.equal(sendWhileLocked('guard:notice'), true)
  for (const c of ['jobs:update', 'chat:changed', 'edits:changed', 'library:describe']) assert.equal(sendWhileLocked(c), false, c)
  const index = read('src/main/index.js')
  assert.match(index, /function send\(channel, payload\) \{\s+\/\/[^\n]*\s+if \(guard\?\.sendBlocked\(channel\)\) return/)
  assert.match(index, /ipcMain\.handle\(channel, async \(_e, \.\.\.args\) => \{\s+\/\/[^\n]*\s+if \(guard\?\.blocks\(channel\)\)/)
})

ok('the lock page is its own page: nothing of the app is loaded behind it', () => {
  const index = read('src/main/index.js')
  assert.match(index, /loadPage\(win, !!guard\?\.locked\)/, 'a locked start opens on the lock page')
  assert.match(index, /\?guard=lock/)
  assert.match(index, /query: \{ guard: 'lock' \}/)
  const entry = read('src/renderer/src/main.jsx')
  assert.match(entry, /lockOnly \? <IncognitoLock \/> : <App \/>/, 'the lock page never mounts the app')
  const lock = read('src/renderer/src/components/IncognitoLock.jsx')
  assert.match(lock, /eye-closed\.webp/, 'the closed eye art')
  assert.match(lock, /Back to the normal space/)
  assert.ok(!/backdrop-filter|blur\(/.test(read('src/renderer/src/components/IncognitoGuard.css')), 'no blurred page under it')
  const main = read('src/main/incognitoguard.js')
  const lockFn = main.slice(main.indexOf('function lock()'), main.indexOf('function opened()'))
  assert.match(lockFn, /c\.destroy\(\)/, 'the chat’s own window closes')
  assert.match(lockFn, /loadPage\(w, true\)/)
  assert.match(lockFn, /clearOpen\(\)/, 'and the MCP server is told')
})

// ---------- the MCP server ----------
ok('the MCP server: Incognito with a lock answers only while the app is open and unlocked', () => {
  const pin = hashPin('1234')
  const alive = (pid) => pid === 42
  assert.equal(mcpLockedOut({ incognitoPin: pin, incognitoOpen: { pid: 42 } }, { incognito: true, alive }), false, 'unlocked app running')
  assert.equal(mcpLockedOut({ incognitoPin: pin, incognitoOpen: null }, { incognito: true, alive }), true, 'locked')
  assert.equal(mcpLockedOut({ incognitoPin: pin, incognitoOpen: { pid: 7 } }, { incognito: true, alive }), true, 'the app that unlocked it is gone (a crash)')
  assert.equal(mcpLockedOut({ incognitoPin: pin, incognitoOpen: { pid: 'x' } }, { incognito: true, alive: () => true }), true)
  assert.equal(mcpLockedOut({ incognitoPin: null, incognitoOpen: null }, { incognito: true, alive }), false, 'no lock: as before')
  assert.equal(mcpLockedOut({ incognitoPin: pin, incognitoOpen: null }, { incognito: false, alive }), false, 'the normal space is never locked')
  assert.equal(processAlive(process.pid), true)
  assert.equal(processAlive(2 ** 30), false)
  const server = read('src/mcp/server.js')
  assert.match(server, /registerTool\(name, READ_ONLY_TOOLS\.test\(name\)[^\n]*unlessLocked\(cb\)\)/, 'every tool goes through the check')
  assert.match(server, /mcpLockedOut\(readSettings\(BASE\), \{ incognito: INCOGNITO, alive: processAlive \}\)/, 'read fresh on every call')
})

// ---------- copy ----------
ok('no long dashes in the guard’s words', () => {
  for (const f of ['src/service/incognitoguard.js', 'src/main/incognitoguard.js', 'src/renderer/src/components/IncognitoLock.jsx', 'src/renderer/src/components/IncognitoGuardCard.jsx']) assert.ok(!read(f).includes('\u2014'), f)
})

// Shred Incognito (incogshred.js, from the data branch) is the way back in when the PIN is forgotten: it must clear this
// branch's own lock settings, which are named incognitoPin and so on, not incognitoLock*.
ok('Shred clears the lock’s own settings and sees the lock', () => {
  const main = read('src/main/incognitodata.js')
  assert.match(main, /lock: !!raw\.incognitoPin \|\|/)
  const call = main.slice(main.indexOf("clearSettingsKeys(BASE, 'incognitoLock'"), main.indexOf("clearSettingsKeys(BASE, 'incognitoLock'") + 260)
  for (const k of ['incognitoPin: null', 'incognitoPinTries: null', 'incognitoHello: false', 'incognitoOpen: null']) assert.ok(call.includes(k), k)
  for (const k of GUARD_PRIVATE) assert.ok(call.includes(`${k}:`) || !/Pin|Hello|Open/.test(k), `Shred leaves ${k}`)
})

ok('a locked Incognito asks whether Windows Hello is there as soon as it opens', () => {
  assert.match(read('src/main/incognitoguard.js'), /if \(locked\) setTimeout\(\(\) => helloState\(\)\.catch\(\(\) => \{\}\), 0\)/)
})

ok('a page change the lock page cancelled is tried once more, and an old retry never wins', () => {
  const main = read('src/main/index.js')
  assert.match(main, /function loadPage\(w, lock, again = true\)/)
  assert.match(main, /lastPage\.get\(w\) !== !!lock/)
  assert.match(main, /loadPage\(w, lock, false\)/)
})
ok('the window buttons stop above the title bar line', () => {
  const main = read('src/main/index.js')
  assert.equal((main.match(/titleBarOverlay: \{ color: BG, symbolColor: '#f1ede5', height: 39 \}/g) || []).length, 2)
  assert.match(main, /height: Math\.round\(39 \* z\)/)
})

ok('the panic key hides minimized windows too, mutes them all and always brings the main window back', () => {
  const g = read('src/main/incognitoguard.js')
  assert.match(g, /hidden = all\.filter\(\(w\) => w\.isVisible\(\) \|\| w\.isMinimized\(\)\)/)
  assert.match(g, /if \(m && !m\.isDestroyed\(\) && !hidden\.includes\(m\)\) hidden\.push\(m\)/)
  assert.match(g, /for \(const w of all\) w\.webContents\.setAudioMuted\(true\)/)
})

console.log(`${n}/${n} passed`)
