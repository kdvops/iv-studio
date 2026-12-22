// The Incognito guard's rules (hide from screen capture, the lock, the panic key, leave when idle), shared by the app,
// the MCP server, the window and test/incognito-guard.mjs. Nothing here touches Node or Electron: the window imports it.
// The PIN's hashing lives in incognitopin.js (node:crypto); the Electron side in src/main/incognitoguard.js.

// The guard's settings, all in the normal settings file (paths.js DEFAULT_SETTINGS lists them too):
//   incognitoHide      every IV Studio window is hidden from screen capture while in Incognito (on unless turned off)
//   incognitoPin       the lock: a salted scrypt hash of the PIN (incognitopin.js), never the PIN; null = no lock
//   incognitoPinTries  wrong PINs in a row and when the next try is allowed ({ count, until })
//   incognitoHello     the lock screen also offers Windows Hello (Touch ID on a Mac) when the PC has it
//   incognitoHotkey    the panic key, an Electron accelerator ('Ctrl+Alt+H')
//   incognitoPanic     what it does: 'hide' the windows, or 'leave' Incognito
//   incognitoIdle      leave (or lock) after this many minutes with no input in IV Studio's windows; 0 = off
//   incognitoIdleDo    'leave', or 'lock' (only with a lock set)
//   incognitoOpen      { pid, at } while an unlocked Incognito app is running; the MCP server reads it (mcpLockedOut)
export const GUARD_DEFAULTS = { incognitoHide: true, incognitoPin: null, incognitoPinTries: null, incognitoHello: false, incognitoHotkey: 'Ctrl+Alt+H', incognitoPanic: 'hide', incognitoIdle: 0, incognitoIdleDo: 'leave', incognitoOpen: null }
export const GUARD_KEYS = Object.keys(GUARD_DEFAULTS)
// never sent to the window (only whether a PIN is set), and never written by it through settings:set
export const GUARD_PRIVATE = ['incognitoPin', 'incognitoPinTries', 'incognitoOpen']

// The settings as the window may see them: the hash, the tries and the open stamp left out.
export function publicGuard(s) {
  const out = { ...s }
  for (const k of GUARD_PRIVATE) delete out[k]
  out.hasIncognitoPin = !!s?.incognitoPin
  return out
}
// A settings:set patch from the window, with every guard key taken out (they change only through the guard's own calls).
export function withoutGuard(patch) {
  const out = { ...(patch || {}) }
  for (const k of GUARD_KEYS) delete out[k]
  return out
}

// ---------- the PIN ----------
export const PIN_MIN = 4
export const PIN_MAX = 12
export function pinProblem(pin) {
  const p = String(pin ?? '')
  if (!/^\d*$/.test(p)) return 'Use numbers only.'
  if (p.length < PIN_MIN || p.length > PIN_MAX) return `Use ${PIN_MIN} to ${PIN_MAX} numbers.`
  return null
}
// Wrong PINs: the first few are free, then each one waits longer (30 s, 1 min, 2 min ... up to 15 min).
export const FREE_TRIES = 5
export const FIRST_WAIT_MS = 30 * 1000
export const MAX_WAIT_MS = 15 * 60 * 1000
export function waitLeft(tries, now = Date.now()) {
  return Math.max(0, (tries?.until || 0) - now)
}
export function afterWrong(tries, now = Date.now()) {
  const count = (tries?.count || 0) + 1
  const over = count - FREE_TRIES + 1
  const ms = over > 0 ? Math.min(FIRST_WAIT_MS * 2 ** (over - 1), MAX_WAIT_MS) : 0
  return { count, until: ms ? now + ms : 0 }
}
export function triesLeft(tries) {
  return Math.max(0, FREE_TRIES - (tries?.count || 0))
}
export function waitWords(ms) {
  const s = Math.ceil(ms / 1000)
  return s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`
}

// The lock guards one Incognito space: the PIN's record carries an id that's also written into the Incognito folder
// (LOCK_MARKER). When that folder is shredded or deleted, the marker goes with it and the lock has nothing left to
// guard, so it's removed (a forgotten PIN never shuts the person out of a new, empty Incognito).
export const LOCK_MARKER = '.iv-lock'
export function pinStillGuards(record, marker) {
  return !!record && typeof record.space === 'string' && String(marker || '').trim() === record.space
}

// ---------- hiding from screen capture ----------
export function shouldProtect(settings, incognito) {
  return !!incognito && settings?.incognitoHide !== false
}

// ---------- the panic key ----------
// Accelerators as Electron takes them: modifiers in a fixed order, then one key. At least one of Ctrl, Alt, Cmd or
// Super, so a plain letter (or Shift and a letter) is never taken from every other program.
const MOD_NAMES = { ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift', super: 'Super', win: 'Super', meta: 'Super', cmd: 'Cmd', command: 'Cmd', cmdorctrl: 'CmdOrCtrl', commandorcontrol: 'CmdOrCtrl' }
const MOD_ORDER = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift', 'Cmd', 'Super']
const NAMED = { space: 'Space', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert', up: 'Up', down: 'Down', left: 'Left', right: 'Right' }
function keyName(k) {
  const s = String(k || '').trim()
  if (/^[a-z0-9]$/i.test(s)) return s.toUpperCase()
  if (/^f([1-9]|1\d|2[0-4])$/i.test(s)) return s.toUpperCase()
  return NAMED[s.toLowerCase()] || null
}
export function cleanHotkey(text) {
  const parts = String(text || '')
    .split('+')
    .map((p) => p.trim())
  if (parts.length < 2 || parts.some((p) => !p)) return null
  const mods = new Set()
  let key = null
  for (const p of parts) {
    const m = MOD_NAMES[p.toLowerCase()]
    if (m) mods.add(m)
    else if (key || !(key = keyName(p))) return null
  }
  if (!key || ![...mods].some((m) => m !== 'Shift')) return null
  return [...MOD_ORDER.filter((m) => mods.has(m)), key].join('+')
}
// The key a person pressed in Settings (a KeyboardEvent's code and modifier flags) as an accelerator, or null while
// it's only modifiers or a key that can't be a panic key. The Windows key is Super; on a Mac, Command is Cmd.
const CODES = { Space: 'Space', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }
export function hotkeyFromKey(e, platform = 'win32') {
  const code = String(e?.code || '')
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : /^F\d{1,2}$/.test(code) ? code : CODES[code]
  if (!key) return null
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && (platform === 'darwin' ? 'Cmd' : 'Super')].filter(Boolean)
  return cleanHotkey([...mods, key].join('+'))
}
// How a key reads on screen: Ctrl+Alt+H, or the Mac's own signs
export function hotkeyWords(acc, platform = 'win32') {
  if (!acc) return 'None'
  if (platform !== 'darwin') return acc.replace('CmdOrCtrl', 'Ctrl').replace('Super', 'Win')
  return acc.replace('CmdOrCtrl', 'Cmd').replace('Ctrl', '⌃').replace('Alt', '⌥').replace('Shift', '⇧').replace('Cmd', '⌘').replace(/\+/g, '')
}
export const PANIC_CHOICES = ['hide', 'leave']

// ---------- leave when idle ----------
// Idle means no keyboard or mouse input in IV Studio's own windows (not the whole PC's: someone working in another
// program for an hour has still left Incognito open). Work IV Studio started (a render, training, export or download)
// holds the count at zero until it's done. Then a 30 second notice with Stay, then it leaves or locks.
export const IDLE_MINUTES = [0, 5, 15, 30, 60]
export const NOTICE_MS = 30 * 1000
export const cleanIdle = (v) => (IDLE_MINUTES.includes(Number(v)) ? Number(v) : 0)
export const idleAction = (s) => (s?.incognitoIdleDo === 'lock' && s?.incognitoPin ? 'lock' : 'leave')
// One tick: state { lastInput, noticeAt } and what to do now: 'none', 'notice' (show the notice), 'cancel' (take it
// down) or 'act' (leave or lock).
export function idleStep(state, { now = Date.now(), minutes = 0, busy = false, minuteMs = 60000, noticeMs = NOTICE_MS } = {}) {
  const had = state?.noticeAt != null
  if (!minutes || busy) return { state: { lastInput: now, noticeAt: null }, action: had ? 'cancel' : 'none' }
  if (had) return now - state.noticeAt >= noticeMs ? { state: { lastInput: now, noticeAt: null }, action: 'act' } : { state, action: 'none' }
  if (now - (state?.lastInput ?? now) >= minutes * minuteMs) return { state: { lastInput: state.lastInput, noticeAt: now }, action: 'notice' }
  return { state: { lastInput: state?.lastInput ?? now, noticeAt: null }, action: 'none' }
}
// Input in a window (or Stay): the count starts again and a notice comes down.
export function idleInput(state, now = Date.now()) {
  return { state: { lastInput: now, noticeAt: null }, action: state?.noticeAt != null ? 'cancel' : 'none' }
}

// ---------- while locked ----------
// The window can ask for nothing but the guard's own calls and the app's basics, so a locked window (or anything
// running in it) gets no Incognito content, and nothing is pushed to it but the guard's own events.
const OPEN_WHILE_LOCKED = new Set(['app:info', 'settings:get'])
export const allowedWhileLocked = (channel) => String(channel).startsWith('guard:') || OPEN_WHILE_LOCKED.has(channel)
export const sendWhileLocked = (channel) => String(channel).startsWith('guard:')

// ---------- the MCP server ----------
// With a lock set, an agent gets Incognito's data only while IV Studio is open in Incognito and unlocked: the app
// writes incognitoOpen { pid } on unlock and clears it on lock, leave and quit. A stamp whose app isn't running (a
// crash) counts as locked. Without a lock, nothing changes.
export const MCP_LOCKED = 'IV Studio’s Incognito is locked. Unlock it in the app, then try again.'
export function mcpLockedOut(settings, { incognito, alive = () => false } = {}) {
  if (!incognito || !settings?.incognitoPin) return false
  const open = settings.incognitoOpen
  return !(open && Number.isInteger(open.pid) && alive(open.pid))
}
