/**
 * Start IV Studio with no window: the browser is the interface. The renderer must be built first
 * (npm run build); this file hands require('electron') a headless stand-in and then boots the
 * unmodified main process, which opens its web door. Everything the desktop app does with a mouse
 * still works over that door; the few things that truly need a desktop answer honestly instead.
 *
 *   npm run web            build the renderer, then serve it
 *   npm run web:start      serve what is already built
 *
 * IV_STUDIO_WEB_HOST decides where the door listens (0.0.0.0 here, so a proxy or another machine can
 * reach it), IV_STUDIO_WEB_PORT its port (4188 by default) and IV_STUDIO_WEB_TOKEN the token; without
 * a pinned token a fresh one is printed in the log at every start.
 */
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

// node:sqlite backs the memory store, and it only exists from Node 22 onwards, with 24 the
// version this app is built and tested on. An older runtime reaches a require it cannot satisfy, so
// say which version arrived instead of leaving that require to fail.
const [nodeMajor] = process.versions.node.split('.').map(Number)
if (nodeMajor < 24) {
  console.error(`IV Studio needs Node 24 or newer for node:sqlite - this one is ${process.versions.node}`)
  process.exit(1)
}

const ROOT = path.resolve(__dirname, '..')
const MAIN = path.join(ROOT, 'out', 'main', 'index.js')
const RENDERER = path.join(ROOT, 'out', 'renderer', 'index.html')
const STUB = path.join(ROOT, 'src', 'service', 'electronless.js')

// A container is the reason this exists, so the door defaults to an address a proxy can reach. Set
// IV_STUDIO_WEB_HOST=127.0.0.1 to keep it on this machine only.
if (!process.env.IV_STUDIO_WEB) process.env.IV_STUDIO_WEB = '1'
if (!process.env.IV_STUDIO_WEB_HOST) process.env.IV_STUDIO_WEB_HOST = '0.0.0.0'
if (!process.env.IV_STUDIO_DATA) console.log('IV_STUDIO_DATA is not set, so IV Studio keeps its data in the usual folder for this user.')

// A bind mount keeps the owner the folder has on the host, and the container image runs as uid 1000,
// so the first write inside /data can fail with a permission error that mentions neither fact. Ask
// for the folder up front, while the reason is still obvious.
if (process.env.IV_STUDIO_DATA) {
  try {
    fs.mkdirSync(process.env.IV_STUDIO_DATA, { recursive: true })
    fs.accessSync(process.env.IV_STUDIO_DATA, fs.constants.W_OK)
  } catch (error) {
    console.error(
      `IV Studio cannot write to IV_STUDIO_DATA at ${process.env.IV_STUDIO_DATA} (${error && error.code ? error.code : error}). In a container the app runs as uid 1000, so a bind mount needs chown 1000:1000 on the folder.`
    )
    process.exit(1)
  }
}

for (const [what, file] of [['the main process', MAIN], ['the browser pages', RENDERER]]) {
  if (!fs.existsSync(file)) {
    console.error(`IV Studio cannot find ${what} at ${file} - build it first with npm run build`)
    process.exit(1)
  }
}

const start = async () => {
  const { installElectronStub, installSystemMediaTools } = await import(pathToFileURL(STUB).href)
  const stub = installElectronStub()

  // A container installs ffmpeg with its own package manager and skips the download the bundled package
  // would run. Point at the system copy; with neither copy on disk, say so once instead of failing later.
  const mediaTools = installSystemMediaTools()
  const bundledFfmpeg = require('ffmpeg-ffprobe-static').ffmpegPath
  if (!mediaTools && (!bundledFfmpeg || !fs.existsSync(bundledFfmpeg)))
    console.warn('IV Studio found no ffmpeg. Install it and set IV_FFMPEG and IV_FFPROBE, or cutting and mixing will fail.')

  // docker stop sends SIGTERM: run the same will-quit handlers the desktop app counts on (closing the
  // activity log, releasing voices), then leave with a code a container runtime reads as a clean stop.
  let closing = false
  const stop = async (signal) => {
    if (closing) return
    closing = true
    console.log(`IV Studio is closing after ${signal}`)
    await stub.runWillQuit()
    process.exit(0)
  }
  process.on('SIGTERM', () => {
    void stop('SIGTERM')
  })
  process.on('SIGINT', () => {
    void stop('SIGINT')
  })

  require('../out/main/index.js')
}

start().catch((error) => {
  console.error(`IV Studio could not start for a browser: ${error?.stack || error}`)
  process.exit(1)
})
