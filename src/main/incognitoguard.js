// The Incognito guard on the app's side (the rules are in ../service/incognitoguard.js): while IV Studio is in
// Incognito, every window is hidden from screen capture, a lock screen asks for the PIN, a panic key hides the windows
// (or leaves), and Incognito leaves (or locks) when nobody has used IV Studio for a while. index.js creates it once,
// just before the main window, and asks it whether a call or a message may cross while locked.
//
// While locked the main window shows only the lock page (the renderer at ?guard=lock, a fresh page with nothing of
// Incognito in it); the chat's own window is closed; every call but the guard's own is refused and nothing but the
// guard's own events is sent. Unlocking loads the app's page again.
import { app, BrowserWindow, globalShortcut, systemPreferences } from 'electron'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { afterWrong, allowedWhileLocked, cleanHotkey, cleanIdle, hotkeyWords, idleAction, idleInput, idleStep, NOTICE_MS, PANIC_CHOICES, pinProblem, sendWhileLocked, shouldProtect, triesLeft, waitLeft, waitWords } from '../service/incognitoguard'
import { checkPin, hashPin, lockStillGuards, writeMarker } from '../service/incognitopin'

// ---------- Windows Hello (Touch ID on a Mac) ----------
// No native module: Windows PowerShell 5.1 (always there on Windows 10 and 11) loads the WinRT
// UserConsentVerifier and waits on it, started hidden. CheckAvailabilityAsync shows nothing; RequestVerificationAsync
// shows Windows' own Hello prompt (face, fingerprint or the Windows Hello PIN) and answers Verified, Canceled, ...
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const WINRT = `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$m = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Wait-Op($op, $type) { $t = $m.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$v = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
`
const HELLO_CHECK = `${WINRT}Write-Output ("IV:" + (Wait-Op ($v::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])))`
const HELLO_ASK = (why) => `${WINRT}Write-Output ("IV:" + (Wait-Op ($v::RequestVerificationAsync('${why.replace(/'/g, "''")}')) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])))`
function powershell(script, timeout) {
  return new Promise((resolve) => {
    execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout }, (err, out) => {
      const m = /IV:(\w+)/.exec(String(out || ''))
      resolve(m ? m[1] : err ? 'Failed' : 'Unknown')
    })
  })
}
export const HELLO_NAME = process.platform === 'darwin' ? 'Touch ID' : 'Windows Hello'
export function helloWords(result) {
  if (result === 'Canceled') return `${HELLO_NAME} was cancelled.`
  if (result === 'RetriesExhausted') return `Too many tries in ${HELLO_NAME}. Try again in a moment.`
  if (result === 'DeviceBusy') return `${HELLO_NAME} is busy. Try again.`
  if (['NotConfiguredForUser', 'DeviceNotPresent', 'DisabledByPolicy'].includes(result)) return `${HELLO_NAME} isn’t set up on this computer.`
  return `${HELLO_NAME} didn’t confirm it’s you.`
}

export function createGuard({ base, incognitoFolder, incognito, testCopy = false, canWrite = true, readSettings, writeSettings, mainWindow, chatWindow, loadPage, leave, busy, handle, send = null }) {
  const settings = () => readSettings(base)
  const save = (patch) => {
    if (!canWrite) return
    try {
      writeSettings(patch, base)
    } catch {}
  }
  // A test copy can speed up the idle count and stand in for Hello (never the real prompt in a test copy unless asked).
  const testing = testCopy && process.env.IV_STUDIO_GUARD_TEST === '1'
  const minuteMs = (testing && Number(process.env.IV_STUDIO_GUARD_MINUTE_MS)) || 60000
  const noticeMs = (testing && Number(process.env.IV_STUDIO_GUARD_NOTICE_MS)) || NOTICE_MS

  // A lock whose Incognito folder was shredded or deleted guards nothing: it goes (incognitoguard.js LOCK_MARKER).
  if (canWrite && settings().incognitoPin && !lockStillGuards(incognitoFolder, settings().incognitoPin)) save({ incognitoPin: null, incognitoPinTries: null })

  let locked = incognito && !!settings().incognitoPin
  let hidden = null // the windows the panic key hid, until it's pressed again
  let idle = { lastInput: Date.now(), noticeAt: null }
  let hotkey = { key: null, error: null }
  let asking = false // a Hello prompt is up

  // the unlocked Incognito app's stamp, which the MCP server reads (incognitoguard.js mcpLockedOut)
  const stampOpen = () => incognito && save({ incognitoOpen: { pid: process.pid, at: new Date().toISOString() } })
  const clearOpen = () => settings().incognitoOpen && save({ incognitoOpen: null })
  if (incognito && !locked) stampOpen()
  else clearOpen()

  // the app's send() when it gives one, so a browser in a container hears the guard's events too; otherwise
  // the guard talks to the windows itself, the way it always has
  // the app's send when it gives one (index.js sends through the sinks, so a browser in a container hears the
  // guard's events too); without it the guard talks to the windows itself, the way it always has
  const tell = (channel, payload) => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload)
  }
  const emitGuard = (channel, payload) => (send ? send(channel, payload) : tell(channel, payload))
  const changed = () => send ? send('guard:changed', null) : tell('guard:changed', null)

  // ---------- Hello ----------
  let helloCheck = null
  function helloState() {
    if (testing && process.env.IV_STUDIO_HELLO_AVAILABLE) return Promise.resolve({ available: process.env.IV_STUDIO_HELLO_AVAILABLE === '1', result: 'TestCopy' })
    if (!helloCheck) {
      if (process.platform === 'win32') helloCheck = powershell(HELLO_CHECK, 20000).then((r) => ({ available: r === 'Available', result: r }))
      else if (process.platform === 'darwin') helloCheck = Promise.resolve({ available: !!systemPreferences.canPromptTouchID?.(), result: 'TouchID' })
      else helloCheck = Promise.resolve({ available: false, result: 'Unsupported' })
      // a failed check is asked again next time (a PowerShell that was slow to start)
      helloCheck.then((h) => !h.available && h.result === 'Failed' && (helloCheck = null))
    }
    return helloCheck
  }
  // Starting the hidden PowerShell can take 20 s or more on a busy PC, so a locked Incognito asks Windows whether Hello
  // is there as soon as it opens: by the time someone presses Confirm or Unlock with Windows Hello, the answer is in.
  if (locked) setTimeout(() => helloState().catch(() => {}), 0)
  async function helloVerify(why) {
    if (asking) throw new Error(`${HELLO_NAME} is already asking.`)
    if (!(await helloState()).available) throw new Error(`${HELLO_NAME} isn’t set up on this computer.`)
    asking = true
    try {
      let r
      if (testing && process.env.IV_STUDIO_HELLO_STANDIN) r = process.env.IV_STUDIO_HELLO_STANDIN
      else if (process.platform === 'darwin') r = await systemPreferences.promptTouchID(why).then(() => 'Verified', () => 'Canceled')
      else r = await powershell(HELLO_ASK(why), 120000)
      if (r !== 'Verified') throw new Error(helloWords(r))
    } finally {
      asking = false
    }
  }

  // ---------- hiding from screen capture ----------
  const protect = (w) => {
    try {
      if (!w.isDestroyed()) w.setContentProtection(shouldProtect(settings(), incognito))
    } catch {}
  }
  const protectAll = () => incognito && BrowserWindow.getAllWindows().forEach(protect)

  // ---------- idle ----------
  const isBusy = () => {
    try {
      return busy().length > 0
    } catch {
      return false
    }
  }
  function activity() {
    const r = idleInput(idle)
    idle = r.state
    if (r.action === 'cancel') send('guard:notice', { show: false })
  }
  const INPUT = /^(mouseDown|mouseUp|mouseMove|mouseWheel|rawKeyDown|keyDown|keyUp|char|touch|gesture)/
  if (incognito)
    app.on('browser-window-created', (_e, w) => {
      protect(w)
      w.webContents.on('input-event', (_ev, input) => INPUT.test(input?.type || '') && activity())
    })
  function tick() {
    const s = settings()
    const minutes = cleanIdle(s.incognitoIdle)
    const what = idleAction(s)
    // already locked: locking again does nothing; leaving still can
    const r = idleStep(idle, { now: Date.now(), minutes: locked && what === 'lock' ? 0 : minutes, busy: isBusy(), minuteMs, noticeMs })
    idle = r.state
    if (r.action === 'notice') send('guard:notice', { show: true, seconds: Math.round(noticeMs / 1000), action: what })
    else if (r.action === 'cancel') send('guard:notice', { show: false })
    else if (r.action === 'act') {
      send('guard:notice', { show: false })
      if (what === 'lock') lock()
      else
        leave().catch(() => {
          idle = { lastInput: Date.now(), noticeAt: null }
        })
    }
  }
  if (incognito) setInterval(tick, Math.max(250, Math.min(2000, Math.round(minuteMs / 8)))).unref?.()

  // ---------- lock ----------
  function lock() {
    if (!incognito || !settings().incognitoPin) return false
    if (locked) return true
    locked = true
    clearOpen()
    const c = chatWindow()
    if (c && !c.isDestroyed()) c.destroy()
    const w = mainWindow()
    if (w && !w.isDestroyed()) loadPage(w, true)
    return true
  }
  function opened() {
    save({ incognitoPinTries: null })
    locked = false
    idle = { lastInput: Date.now(), noticeAt: null }
    stampOpen()
    const w = mainWindow()
    if (w && !w.isDestroyed()) loadPage(w, false)
  }
  // The PIN, with the wait after wrong tries; used by the lock screen and by Settings to change or remove the lock.
  function proveWithPin(pin) {
    const s = settings()
    if (!s.incognitoPin) throw new Error('There’s no lock set.')
    const left = waitLeft(s.incognitoPinTries)
    if (left) throw new Error(`Too many wrong PINs. Try again in ${waitWords(left)}.`)
    if (checkPin(pin, s.incognitoPin)) return save({ incognitoPinTries: null })
    const t = afterWrong(s.incognitoPinTries)
    save({ incognitoPinTries: t })
    const more = triesLeft(t)
    throw new Error(t.until ? `That isn’t the PIN. Try again in ${waitWords(t.until - Date.now())}.` : more <= 2 ? `That isn’t the PIN. ${more} more ${more === 1 ? 'try' : 'tries'} before a short wait.` : 'That isn’t the PIN.')
  }
  function storePin(pin) {
    const why = pinProblem(pin)
    if (why) throw new Error(why)
    const old = settings().incognitoPin
    const record = hashPin(pin, old?.space ? { space: old.space } : undefined)
    writeMarker(incognitoFolder, record)
    save({ incognitoPin: record, incognitoPinTries: null })
    if (incognito && !locked) stampOpen()
  }

  // ---------- panic ----------
  // Every window is muted; the ones on screen or minimized are hidden and come back on the next press. The main
  // window always comes back, even if it was already out of sight when the key was pressed.
  function hideAll() {
    const all = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
    hidden = all.filter((w) => w.isVisible() || w.isMinimized())
    const m = mainWindow()
    if (m && !m.isDestroyed() && !hidden.includes(m)) hidden.push(m)
    for (const w of all) w.webContents.setAudioMuted(true)
    for (const w of hidden) w.hide()
  }
  function reveal() {
    if (!hidden) return false
    const was = hidden
    hidden = null
    for (const w of was)
      if (!w.isDestroyed()) {
        w.show()
      }
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.setAudioMuted(false)
    const m = mainWindow()
    if (m && !m.isDestroyed()) m.focus()
    return true
  }
  function panic() {
    if (!incognito) return
    if (hidden) return reveal()
    const s = settings()
    hideAll()
    // Leave: straight back to the normal space; with something still running it can't restart, so it hides instead
    if (s.incognitoPanic === 'leave' && !isBusy()) return leave().catch(() => s.incognitoPin && lock())
    if (s.incognitoPin) lock()
  }
  function registerHotkey() {
    if (!incognito) return
    if (hotkey.key)
      try {
        globalShortcut.unregister(hotkey.key)
      } catch {}
    const acc = cleanHotkey(settings().incognitoHotkey)
    let ok = false
    try {
      ok = !!acc && globalShortcut.register(acc, panic)
    } catch {}
    hotkey = ok ? { key: acc, error: null } : { key: null, error: acc ? `${hotkeyWords(acc, process.platform)} is taken by another program, so the panic key is off. Pick another key in Settings → Incognito lock.` : null }
  }
  // Is a key free? Registering it says so (false: another program has it); let go straight after.
  function keyFree(acc) {
    if (acc === hotkey.key) return true
    try {
      if (!globalShortcut.register(acc, () => {})) return false
      globalShortcut.unregister(acc)
      return true
    } catch {
      return false
    }
  }
  registerHotkey()
  app.on('will-quit', () => {
    if (hotkey.key)
      try {
        globalShortcut.unregister(hotkey.key)
      } catch {}
    clearOpen()
  })

  // ---------- what the window can ask ----------
  async function status() {
    const s = settings()
    const h = await helloState()
    return {
      incognito,
      locked,
      hidden: !!hidden,
      hasPin: !!s.incognitoPin,
      hide: s.incognitoHide !== false,
      protected: shouldProtect(s, incognito),
      hello: { name: HELLO_NAME, available: h.available, on: !!s.incognitoHello && h.available },
      hotkey: cleanHotkey(s.incognitoHotkey),
      hotkeyOn: !!hotkey.key,
      hotkeyError: hotkey.error,
      panic: PANIC_CHOICES.includes(s.incognitoPanic) ? s.incognitoPanic : 'hide',
      idle: cleanIdle(s.incognitoIdle),
      idleDo: s.incognitoIdleDo === 'lock' ? 'lock' : 'leave',
      wait: waitLeft(s.incognitoPinTries),
      triesLeft: triesLeft(s.incognitoPinTries),
      busy: (() => {
        try {
          return busy()
        } catch {
          return []
        }
      })()
    }
  }
  handle('guard:status', status)
  handle('guard:unlock', async (pin) => {
    if (!locked) return status()
    proveWithPin(String(pin ?? ''))
    opened()
    return status()
  })
  handle('guard:hello', async () => {
    if (!locked) return status()
    if (!settings().incognitoHello) throw new Error(`${HELLO_NAME} isn’t turned on for the lock.`)
    await helloVerify('Unlock Incognito in IV Studio')
    opened()
    return status()
  })
  // Forgot the PIN: a new one, once Hello (the Windows account's own check) confirms it's the person.
  handle('guard:resetPin', async (pin) => {
    const why = pinProblem(pin)
    if (why) throw new Error(why)
    await helloVerify('Set a new Incognito PIN in IV Studio')
    storePin(String(pin))
    if (locked) opened()
    changed()
    return status()
  })
  // Set or change the PIN: changing needs the current one.
  handle('guard:setPin', async ({ pin, current } = {}) => {
    if (settings().incognitoPin) proveWithPin(String(current ?? ''))
    storePin(String(pin ?? ''))
    changed()
    return status()
  })
  // Remove the lock: with the current PIN, or Hello.
  handle('guard:removePin', async ({ current, hello } = {}) => {
    if (!settings().incognitoPin) return status()
    if (hello) await helloVerify('Remove the Incognito lock in IV Studio')
    else proveWithPin(String(current ?? ''))
    save({ incognitoPin: null, incognitoPinTries: null, incognitoHello: false })
    changed()
    return status()
  })
  // The lock screen's Back to the normal space: no PIN needed (the normal space shows nothing private).
  handle('guard:leave', () => leave())
  handle('guard:stay', () => (activity(), true))
  handle('guard:setOptions', async (patch = {}) => {
    const s = settings()
    const next = {}
    if ('incognitoHide' in patch) next.incognitoHide = patch.incognitoHide !== false
    if ('incognitoHello' in patch) {
      if (patch.incognitoHello && !(await helloState()).available) throw new Error(`${HELLO_NAME} isn’t set up on this computer.`)
      if (patch.incognitoHello && !s.incognitoPin) throw new Error('Set a PIN first.')
      next.incognitoHello = !!patch.incognitoHello
    }
    if ('incognitoHotkey' in patch) {
      const acc = cleanHotkey(patch.incognitoHotkey)
      if (!acc) throw new Error('Use Ctrl, Alt or the Windows key with a letter, a number or F1 to F24.')
      if (!keyFree(acc)) throw new Error(`${hotkeyWords(acc, process.platform)} is taken by another program. Pick another key.`)
      next.incognitoHotkey = acc
    }
    if ('incognitoPanic' in patch) next.incognitoPanic = PANIC_CHOICES.includes(patch.incognitoPanic) ? patch.incognitoPanic : 'hide'
    if ('incognitoIdle' in patch) next.incognitoIdle = cleanIdle(patch.incognitoIdle)
    if ('incognitoIdleDo' in patch) next.incognitoIdleDo = patch.incognitoIdleDo === 'lock' ? 'lock' : 'leave'
    save(next)
    if ('incognitoHide' in next) protectAll()
    if ('incognitoHotkey' in next) registerHotkey()
    if ('incognitoIdle' in next || 'incognitoIdleDo' in next) idle = { lastInput: Date.now(), noticeAt: null }
    changed()
    return status()
  })
  // A test copy started with IV_STUDIO_GUARD_TEST=1 can press the panic key (a key sent through the page never reaches
  // a global shortcut) and read what the windows are doing.
  if (testing)
    handle('guard:test', (what) => {
      if (what === 'panic') return panic(), { hidden: !!hidden, locked }
      if (what === 'windows') return BrowserWindow.getAllWindows().map((w) => ({ title: w.getTitle(), visible: w.isVisible(), protected: w.isContentProtected(), muted: w.webContents.isAudioMuted(), url: w.webContents.getURL().replace(/^.*?(\?|#|$)/, '$1') }))
      if (what === 'hotkey') return { key: hotkey.key, registered: !!hotkey.key && globalShortcut.isRegistered(hotkey.key) }
      if (what === 'stamp') return settings().incognitoOpen
      return null
    })

  return {
    get locked() {
      return locked
    },
    blocks: (channel) => locked && !allowedWhileLocked(channel),
    sendBlocked: (channel) => locked && !sendWhileLocked(channel),
    reveal,
    lock,
    panic
  }
}
