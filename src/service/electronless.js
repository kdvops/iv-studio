/**
 * A stand-in for the slice of Electron that IV Studio uses when it runs headless inside a container.
 * The desktop app opens a window, mounts a native menu and asks the operating system for folders and
 * dialogs. None of that exists here, so every call returns a plausible empty value or answers with an
 * honest no instead of pretending a desktop is nearby. scripts/run-web.cjs hands this object to
 * require('electron') before the main process loads, which lets the same video production flow drive
 * a browser tab through the web bridge rather than a window.
 */
import Module from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const APP_ROOT = path.resolve(HERE, '..', '..')

const DEFAULT_WIDTH = 1600
const DEFAULT_HEIGHT = 1000

/** Read one field from package.json without letting a missing file break a headless start. */
function readPackageField(root, key, fallback) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    const value = parsed?.[key]
    return typeof value === 'string' && value ? value : fallback
  } catch {
    return fallback
  }
}

const NO_PAGE = 'IV Studio is serving a browser, so there is no window able to run page code.'
const NO_KEY_STORE =
  'IV Studio cannot encrypt a key here. Set IV_STUDIO_PASSPHRASE so the container can store keys.'
const noDesktop = (file) =>
  `IV Studio cannot open ${file} because it is running on a machine without a desktop session.`

const WRITABLE_FOLDERS = new Set(['appData', 'userData', 'logs'])

/**
 * Resolve the folder names Electron returns from app.getPath(). The layout mirrors what each
 * operating system would have used, built from the same environment variables Electron reads, so a
 * bind-mounted volume or a container home directory still lands where settings, jobs and logs live.
 */
function electronFolder(name, appName) {
  const home = os.homedir()
  const appData =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
      : process.platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : process.env.XDG_CONFIG_HOME || path.join(home, '.config')
  const folders = {
    home,
    appData,
    userData: path.join(appData, appName),
    videos: process.platform === 'darwin' ? path.join(home, 'Movies') : path.join(home, 'Videos'),
    documents: path.join(home, 'Documents'),
    downloads: path.join(home, 'Downloads'),
    pictures: path.join(home, 'Pictures'),
    music: path.join(home, 'Music'),
    desktop: path.join(home, 'Desktop'),
    temp: os.tmpdir(),
    sessionData: os.tmpdir(),
    exe: process.execPath,
    logs: path.join(appData, appName, 'logs')
  }
  if (Object.prototype.hasOwnProperty.call(folders, name)) return folders[name]
  throw new Error(`IV Studio has no folder named ${name} when it runs without Electron`)
}

/** Accept both Electron shapes of setBounds: one object, or four positional numbers. */
function readBounds(args) {
  const first = args[0]
  const source =
    first && typeof first === 'object'
      ? first
      : { x: args[0], y: args[1], width: args[2], height: args[3] }
  const values = ['x', 'y', 'width', 'height'].map((key) => source?.[key])
  if (values.some((value) => !Number.isFinite(value))) return null
  return { x: values[0], y: values[1], width: values[2], height: values[3] }
}

/**
 * The web page is the renderer now, so nothing is listening inside a window. Events the main
 * process pushes here are dropped on purpose: the browser already receives the same channel traffic
 * over its own event stream, and the few readers of getURL only use it to decide where to reload.
 */
class HeadlessWebContents {
  constructor() {
    this.address = ''
  }

  on() {
    return this
  }

  once() {
    return this
  }

  off() {
    return this
  }

  removeAllListeners() {
    return this
  }

  send() {}

  getURL() {
    return this.address
  }

  getZoomFactor() {
    return 1
  }

  setZoomFactor() {}

  setWindowOpenHandler() {}

  reload() {}

  capturePage() {
    return Promise.resolve({ toPNG: () => Buffer.alloc(0) })
  }

  executeJavaScript() {
    return Promise.reject(new Error(NO_PAGE))
  }
}

/**
 * A window that is not a window. The main process keeps one reference around, reads its bounds when
 * it wants to remember where the app sat, and pushes traffic into webContents. Those paths all keep
 * working; only the calls that would have painted pixels quietly do nothing.
 */
class HeadlessWindow {
  static open = new Set()

  constructor(options = {}) {
    const width = Number.isFinite(options.width) ? options.width : DEFAULT_WIDTH
    const height = Number.isFinite(options.height) ? options.height : DEFAULT_HEIGHT
    this.webContents = new HeadlessWebContents()
    this.windowTitle = typeof options.title === 'string' ? options.title : ''
    this.bounds = { x: 0, y: 0, width, height }
    this.gone = false
    this.pinned = false
    HeadlessWindow.open.add(this)
  }

  static getAllWindows() {
    return [...HeadlessWindow.open]
  }

  static getFocusedWindow() {
    return HeadlessWindow.open.values().next().value || null
  }

  on() {
    return this
  }

  once() {
    return this
  }

  off() {
    return this
  }

  removeAllListeners() {
    return this
  }

  show() {
    return this
  }

  hide() {
    return this
  }

  focus() {
    return this
  }

  blur() {
    return this
  }

  restore() {
    return this
  }

  minimize() {
    return this
  }

  maximize() {
    return this
  }

  unmaximize() {
    return this
  }

  close() {
    this.gone = true
    HeadlessWindow.open.delete(this)
    return false
  }

  destroy() {
    this.gone = true
    HeadlessWindow.open.delete(this)
  }

  isDestroyed() {
    return this.gone
  }

  isFocused() {
    return true
  }

  isVisible() {
    return !this.gone
  }

  isMinimized() {
    return false
  }

  isMaximized() {
    return false
  }

  isFullScreen() {
    return false
  }

  setAlwaysOnTop(flag) {
    this.pinned = Boolean(flag)
    return this
  }

  isAlwaysOnTop() {
    return this.pinned
  }

  setFullScreen() {
    return this
  }

  setBounds(...args) {
    const next = readBounds(args)
    if (next) this.bounds = next
    return this
  }

  getBounds() {
    return { ...this.bounds }
  }

  getSize() {
    return [this.bounds.width, this.bounds.height]
  }

  setSize(width, height) {
    if (Number.isFinite(width)) this.bounds.width = width
    if (Number.isFinite(height)) this.bounds.height = height
    return this
  }

  getContentSize() {
    return this.getSize()
  }

  setContentSize(width, height) {
    return this.setSize(width, height)
  }

  setTitle(title) {
    this.windowTitle = String(title)
  }

  getTitle() {
    return this.windowTitle
  }

  setTitleBarOverlay() {
    return this
  }

  setWindowButtonPosition() {
    return this
  }

  removeMenu() {}

  setProgressBar() {}

  setMenu() {}

  async loadFile(file, options = {}) {
    const hash = typeof options.hash === 'string' && options.hash ? `#${options.hash}` : ''
    this.webContents.address = `file://${String(file)}${hash}`
  }

  async loadURL(url) {
    this.webContents.address = String(url)
  }
}

/**
 * Build the replacement module. Everything a container genuinely needs keeps working: folders come
 * from the environment, the app version comes from package.json, and the shutdown handlers the app
 * registers on will-quit are collected so a container stop can still close logs and release voices.
 * Everything a container cannot do says no, and says it in a way an operator can read in the log.
 */
export function createElectronStub({ root = APP_ROOT, log = console } = {}) {
  const appName = readPackageField(root, 'name', 'iv-studio')
  const folders = new Map()
  const willQuit = []
  const activeBlockers = new Set()
  let blockerId = 0

  const report = (message) => {
    const push = typeof log?.warn === 'function' ? log.warn : log?.log
    if (typeof push === 'function') push.call(log, message)
  }

  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
    workArea: { x: 0, y: 0, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
    scaleFactor: 1
  }

  const app = {
    isPackaged: false,
    getAppPath: () => root,
    getName: () => appName,
    getVersion: () => readPackageField(root, 'version', '0.0.0'),
    getPath(name) {
      const target = folders.get(name) || electronFolder(name, appName)
      if (WRITABLE_FOLDERS.has(name)) {
        try {
          fs.mkdirSync(target, { recursive: true })
        } catch (error) {
          report(`IV Studio could not create ${target}: ${error?.message || error}`)
        }
      }
      return target
    },
    setPath(name, value) {
      if (typeof name === 'string' && typeof value === 'string' && value) {
        folders.set(name, path.resolve(value))
      }
    },
    whenReady: () => Promise.resolve(),
    on(event, handler) {
      if (event === 'will-quit' && typeof handler === 'function') willQuit.push(handler)
      return app
    },
    once(event, handler) {
      return app.on(event, handler)
    },
    off() {
      return app
    },
    removeAllListeners() {
      return app
    },
    emit() {
      return false
    },
    requestSingleInstanceLock() {
      return true
    },
    hasSingleInstanceLock() {
      return true
    },
    releaseSingleInstanceLock() {},
    setAsDefaultProtocolClient() {
      return false
    },
    isDefaultProtocolClient() {
      return false
    },
    getGPUInfo() {
      return Promise.resolve(null)
    },
    relaunch() {},
    quit() {
      process.exit(0)
    },
    exit(code = 0) {
      process.exit(code)
    }
  }

  const dialog = {
    async showOpenDialog() {
      return { canceled: true, filePaths: [] }
    },
    async showSaveDialog() {
      return { canceled: true, filePath: '' }
    },
    async showMessageBox() {
      return { response: 1 }
    },
    showMessageBoxSync() {
      return 1
    },
    showErrorBox() {
      return false
    }
  }

  const shell = {
    async openExternal(url) {
      report(`IV Studio would open ${url} - paste it into a browser, this container has none.`)
    },
    async openPath(file) {
      return noDesktop(file)
    },
    showItemInFolder() {},
    readShortcutLink() {
      return null
    }
  }

  const Menu = {
    setApplicationMenu() {},
    getApplicationMenu() {
      return null
    },
    buildFromTemplate(template = []) {
      return { items: Array.isArray(template) ? template : [], popup() {}, close() {} }
    }
  }

  const clipboard = {
    writeText() {},
    readText() {
      return ''
    },
    clear() {}
  }

  const screen = {
    getAllDisplays: () => [display],
    getPrimaryDisplay: () => display,
    getDisplayMatching: () => display
  }

  const ipcMain = {
    handle() {},
    handleOnce() {},
    on() {},
    once() {},
    removeHandler() {}
  }

  class Notification {
    static isSupported() {
      return false
    }

    constructor(options = {}) {
      this.options = options
    }

    show() {}

    close() {}

    on() {
      return this
    }
  }

  const powerSaveBlocker = {
    start() {
      blockerId += 1
      activeBlockers.add(blockerId)
      return blockerId
    },
    stop(id) {
      activeBlockers.delete(id)
    },
    isStarted(id) {
      return activeBlockers.has(id)
    }
  }

  const protocol = {
    registerSchemesAsPrivileged() {},
    handle() {},
    unhandle() {}
  }

  const safeStorage = {
    isEncryptionAvailable() {
      return false
    },
    getSelectedStorageBackend() {
      return 'basic_text'
    },
    encryptString() {
      throw new Error(NO_KEY_STORE)
    },
    decryptString() {
      throw new Error(NO_KEY_STORE)
    }
  }

  const electron = {
    app,
    BrowserWindow: HeadlessWindow,
    clipboard,
    dialog,
    ipcMain,
    Menu,
    Notification,
    powerSaveBlocker,
    protocol,
    safeStorage,
    screen,
    shell
  }

  let quitDone = false

  /** Run the will-quit handlers the app registered, once, so docker stop can shut down cleanly. */
  const runWillQuit = async () => {
    if (quitDone) return
    quitDone = true
    for (const handler of willQuit) {
      try {
        await handler()
      } catch (error) {
        report(`IV Studio could not finish a shutdown step: ${error?.message || error}`)
      }
    }
  }

  return { electron, runWillQuit }
}

/**
 * Point require('electron') at the stub before the main process is loaded. Exactly one module asks
 * for Electron, so guarding the module loader once is enough to make the whole app run headless.
 */
export function installElectronStub({ root = APP_ROOT, log = console } = {}) {
  // A machine with no desktop session has no keyring to borrow a key from, so the keystore stops offering the
  // operating system as the answer and asks for IV_STUDIO_PASSPHRASE instead.
  process.env.IV_STUDIO_HEADLESS = '1'
  const stub = createElectronStub({ root, log })
  const load = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return stub.electron
    return load.call(this, request, parent, isMain)
  }
  return stub
}

/**
 * Point the bundled ffmpeg package at system binaries. A container image installs ffmpeg with its own
 * package manager and skips the download that package runs at install time, so every module that asks
 * it for a path gets the same answer src/service/studio.js already gives: IV_FFMPEG and IV_FFPROBE win
 * when both are set. Returns the pair it wired, or null when it has nothing to point at.
 */
export function installSystemMediaTools() {
  const ffmpeg = String(process.env.IV_FFMPEG || '').trim()
  const ffprobe = String(process.env.IV_FFPROBE || '').trim()
  if (!ffmpeg || !ffprobe) return null
  const binaries = { ffmpegPath: ffmpeg, ffprobePath: ffprobe }
  const load = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'ffmpeg-ffprobe-static') return binaries
    return load.call(this, request, parent, isMain)
  }
  return binaries
}
