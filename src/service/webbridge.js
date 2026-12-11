// IV Studio’s web door: the same services its window calls, served over HTTP so a browser on another
// machine can run the whole video pipeline. A container runs IV Studio this way and points at a ComfyUI
// that lives elsewhere (docs/web-containers.md).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { Readable } from 'node:stream'
import { addSink, invokeChannel } from './api.js'
import { envFlag } from '../shared/env-flag.js'

// one call carries prompts and JSON, an upload carries a picture or a clip the user picked
const MAX_CALL = 64 * 1024 * 1024
const MAX_CALL_MB = MAX_CALL / 1048576
const MAX_UPLOAD = 512 * 1024 * 1024
const MAX_FORM = 64 * 1024
// a refusal travels on a connection the page may still be writing on: hanging up before its leftovers are
// swallowed throws the reset away together with the refusal, so the drain gets the longer budget and the
// hang up only the short one that follows it
const DRAIN_FOR = 15000
const HANG_UP_FOR = 3000
// an idle event stream gets a comment now and then so a proxy doesn’t close it
const PING_EVERY = 25000
const COOKIE = 'ivstudio_web'

// the media the desktop serves through ivfile://, and the types the renderer loads: kept in step with
// src/main/index.js on purpose, so the same file answers the same way behind either door
const MEDIA_FILE = /\.(mp4|mov|webm|mkv|m4v|wav|mp3|m4a|flac|ogg|aac|png|jpe?g|webp|bmp)$/i
const TYPE = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  map: 'application/json',
  webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  ico: 'image/x-icon',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp'
}
const typeOf = (file) => TYPE[file.split('.').pop().toLowerCase()] || 'application/octet-stream'

// pass the request when its body was never read: the answer goes out first and the socket follows after, or the
// page waits on bytes that never arrive and reads a dropped connection instead of the error meant for it.
// saying goodbye out loud matters just as much: a page that is never told the socket is leaving keeps it in
// its pool of open connections, and the next request is written onto one already on its way out
function json(res, status, value, request) {
  const body = Buffer.from(JSON.stringify(value))
  const headers = { 'Content-Type': 'application/json', 'Content-Length': String(body.length), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  if (request) headers.Connection = 'close'
  res.writeHead(status, headers)
  if (!request) return res.end(body)
  res.end(body, () => closeAfterDrain(request))
}

// an upstream body nobody pipes has to be let go, or the connection to ComfyUI is held open for nothing
function dropBody(response) {
  const released = response && response.body ? response.body.cancel() : null
  if (released) released.catch(() => {})
}

// a socket torn down while the page still has bytes in flight reads back as a dropped connection, and a
// reset is worse still: it throws away even the answer that got there first and is only waiting to be
// read. So let the leftovers drain, half close with a goodbye the page can finish reading, and only take
// the socket away a while after that goodbye was already on its way. The drain budget has to outlast
// whoever is still writing: a page sending a refused body is slow to finish, and a goodbye sent before it
// does is a reset that takes the refusal with it
function closeAfterDrain(request, drainFor = DRAIN_FOR, hangUpFor = HANG_UP_FOR) {
  const socket = request && request.socket ? request.socket : null
  if (!socket || socket.destroyed) return
  let saidGoodbye = false
  const sayGoodbye = () => {
    if (saidGoodbye || socket.destroyed) return
    saidGoodbye = true
    try {
      socket.end()
    } catch {}
    const guard = setTimeout(() => {
      try {
        socket.destroy()
      } catch {}
    }, hangUpFor)
    guard.unref()
  }
  if (request.readableEnded) return sayGoodbye()
  const timer = setTimeout(sayGoodbye, drainFor)
  timer.unref()
  request.once('end', sayGoodbye)
  request.once('error', sayGoodbye)
  request.resume()
}

// a stat that answers null instead of throwing, because a file can leave between the check and the read
function statOf(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

function html(res, status, markup) {
  const body = Buffer.from(markup)
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': String(body.length), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(body)
}

const digest = (text) => crypto.createHash('sha256').update(String(text)).digest()

// a token can arrive in a cookie, the query string or a header; compare digests so a miss says nothing
function same(got, want) {
  const list = (Array.isArray(got) ? got : [got]).filter((item) => typeof item === 'string' && item.length)
  const target = digest(want)
  return list.some((item) => {
    const mine = digest(item)
    return mine.length === target.length && crypto.timingSafeEqual(mine, target)
  })
}

// after the first visit the browser carries the token itself, so a plain video tag works with no query string
function cookieToken(req) {
  const header = String(req.headers.cookie || '')
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at < 0 || part.slice(0, at).trim() !== COOKIE) continue
    const value = part.slice(at + 1).trim()
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  return null
}

function allowed(req, url, secret) {
  const bearer = /^bearer\s+(.*)$/i.exec(String(req.headers.authorization || ''))
  return same([cookieToken(req), url.searchParams.get('token'), bearer ? bearer[1] : null, req.headers['x-ivstudio-token']], secret)
}

// the one page someone without a token sees: the address is reachable, what’s behind it isn’t
function tokenPage(wrong) {
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>IV Studio</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #100c0e; color: #efe9ea; font: 15px/1.5 system-ui, sans-serif; }
  form { width: min(380px, 88vw); display: grid; gap: 12px; }
  h1 { margin: 0; font-size: 20px; letter-spacing: 0.02em; }
  p { margin: 0; color: #b8aeb0; }
  input { padding: 10px 12px; border: 1px solid #4a3f43; border-radius: 10px; background: #191315; color: #efe9ea; font: inherit; }
  button { padding: 10px 12px; border: 0; border-radius: 10px; background: #c8443f; color: #fff; font: inherit; cursor: pointer; }
  .bad { color: #f0a7a4; }
</style>
<body>
  <form method="post" action="/api/token">
    <h1>IV Studio</h1>
    <p>Enter this IV Studio’s access token to open it.</p>
    ${wrong ? '<p class="bad">That token doesn’t match.</p>' : ''}
    <input name="token" type="password" autocomplete="current-password" autofocus />
    <button type="submit">Open</button>
  </form>
</body>
</html>`
}

// bytes=100-200, bytes=100- and bytes=-500; anything else, or a start past the end, means the whole file
function rangeOf(header, size) {
  const found = /bytes=(\d*)-(\d*)/.exec(String(header || ''))
  if (!found || (!found[1] && !found[2])) return null
  const start = found[1] ? Number(found[1]) : Math.max(0, size - Number(found[2]))
  const end = found[1] && found[2] ? Math.min(Number(found[2]), size - 1) : size - 1
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) return null
  return { start, end }
}

// ivfile://local/?p=<path> on the desktop is /ivfile/local/?p=<path> here. No CORS on purpose: the page
// comes from this same server, so it is same-origin, and a token in a query string stays off the wire.
function serveLocal(req, res, url) {
  const file = String(url.searchParams.get('p') || '')
  const missing = () => json(res, 404, { ok: false, error: 'IV Studio cannot find that file' })
  if (!file || !MEDIA_FILE.test(file)) return missing()
  let size = 0
  try {
    const info = fs.statSync(file)
    if (!info.isFile()) return missing()
    size = info.size
  } catch {
    return missing()
  }
  const range = rangeOf(req.headers.range, size)
  const headers = { 'Content-Type': typeOf(file), 'Accept-Ranges': 'bytes' }
  if (range) {
    headers['Content-Length'] = String(range.end - range.start + 1)
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`
    res.writeHead(206, headers)
  } else {
    headers['Content-Length'] = String(size)
    res.writeHead(200, headers)
  }
  if (req.method === 'HEAD') return res.end()
  const stream = fs.createReadStream(file, range ? { start: range.start, end: range.end } : {})
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

// ivmedia://view?filename=... on the desktop is /ivmedia/view?filename=... here: the bytes come from
// whichever ComfyUI this IV Studio is pointed at, which behind a container is another machine.
async function serveView(req, res, url, getComfy) {
  if (url.pathname.split('/').filter(Boolean)[1] !== 'view') {
    return json(res, 404, { ok: false, error: `IV Studio has nothing at ${url.pathname}` })
  }
  const comfy = typeof getComfy === 'function' ? getComfy() : null
  if (!comfy || !comfy.url) return json(res, 503, { ok: false, error: 'IV Studio is not pointed at a ComfyUI yet' })
  const wanted = req.headers.range ? { Range: String(req.headers.range) } : {}
  const headers = typeof comfy.headers === 'function' ? comfy.headers(wanted) : wanted
  // this server's token belongs to this server: the ComfyUI across the room never needs to see it, and it is
  // not part of a /view address, so the request to ComfyUI goes out with the token taken back out
  const query = new URLSearchParams(url.searchParams)
  query.delete('token')
  const suffix = query.toString()
  let upstream = null
  try {
    upstream = await fetch(`${comfy.url}/view${suffix ? `?${suffix}` : ''}`, { headers })
  } catch (err) {
    return json(res, 502, { ok: false, error: `ComfyUI did not answer: ${err.message}` })
  }
  if (!upstream.ok && upstream.status !== 206) {
    dropBody(upstream)
    return json(res, 502, { ok: false, error: `ComfyUI answered ${upstream.status}` })
  }
  const forward = {}
  for (const key of ['content-type', 'content-length', 'content-encoding', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(key)
    if (value) forward[key] = value
  }
  res.writeHead(upstream.status, forward)
  if (req.method === 'HEAD') {
    dropBody(upstream)
    return res.end()
  }
  if (!upstream.body) return res.end()
  const stream = Readable.fromWeb(upstream.body)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

// one stream per open page: everything the desktop windows hear, the browser hears too
function eventStream(req, res, live) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  res.write(': open\n\n')
  live.add(res)
  const beat = setInterval(() => res.write(': ping\n\n'), PING_EVERY)
  beat.unref()
  // a sink that throws is dropped by the api, which is how a page that went away frees its stream
  const stop = addSink((channel, payload) => {
    if (res.destroyed || res.writableEnded) throw new Error('the page is gone')
    res.write(`data: ${JSON.stringify({ channel, payload })}\n\n`)
  })
  req.on('close', () => {
    clearInterval(beat)
    live.delete(res)
    stop()
    res.end()
  })
}

// a browser has no file paths, so a picked file is posted here and lands in the data dir, where the rest
// of IV Studio reads it like any other file on this machine
function safeName(given) {
  const keep = String(given || '')
    .replace(/^.*[\\/]/, '')
    .split('')
    .filter((char) => char.codePointAt(0) >= 32 && !'[<>:"/\\|?*]'.includes(char))
    .join('')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 180)
    .trim()
  return keep || 'upload'
}

// never overwrite: a second upload with the same name gets -2, -3, ... before the extension
function uniquePath(dir, name) {
  const stem = name.replace(/\.[^.]+$/, '')
  const ext = name.slice(stem.length)
  const first = path.join(dir, name)
  if (!fs.existsSync(first)) return first
  for (let n = 2; n < 10000; n += 1) {
    const next = path.join(dir, `${stem}-${n}${ext}`)
    if (!fs.existsSync(next)) return next
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`)
}

async function saveUpload(req, res, url, uploads) {
  const temp = path.join(uploads, `.${crypto.randomBytes(9).toString('hex')}.part`)
  const out = fs.createWriteStream(temp)
  let written = 0
  let problem = null
  await new Promise((done) => {
    const fail = (err) => {
      if (problem) return
      problem = err || new Error('the upload stopped')
      // the rest of the file is still coming and the half written temp file is going away. Unhook the file
      // and keep reading the rest into nowhere: pausing instead of dropping stalls the socket, and a socket
      // that closes with a mouthful of body still unread in the kernel discards the answer waiting below,
      // so the page reads a dead network instead of the reason meant for it
      req.unpipe(out)
      req.removeAllListeners('data')
      req.on('data', () => {})
      out.destroy()
      done()
    }
    out.on('error', fail)
    req.on('error', fail)
    req.on('data', (chunk) => {
      written += chunk.length
      if (written > MAX_UPLOAD) fail(new Error('too large'))
    })
    req.pipe(out)
    out.on('finish', done)
  })
  if (problem) {
    fs.rmSync(temp, { force: true })
    // the answer goes out on the connection the file is still arriving on, so it has to be announced as
    // the last word on that connection: a socket that dies quietly leaves the page reading a dead network
    // instead of the reason its upload was refused
    if (problem.message === 'too large') {
      return json(res, 413, { ok: false, error: 'That file is too large to upload' }, req)
    }
    return json(res, 500, { ok: false, error: `IV Studio could not save the upload: ${problem.message}` }, req)
  }
  const target = uniquePath(uploads, safeName(url.searchParams.get('name')))
  fs.renameSync(temp, target)
  json(res, 200, { ok: true, value: target })
}

function readRaw(req, limit) {
  return new Promise((done, fail) => {
    const parts = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        // drop the rest, never pause and never destroy: the caller still has an answer to send, and both a
        // destroyed request and a paused socket take that answer with it. Pausing is the sneakier of the
        // two, because the stream looks healthy while the unread body rots in the kernel and the closing
        // connection throws away the bytes already written. Dropping keeps the socket reading, so the
        // answer gets out and the leftover body drains. The mark tells the caller which failure deserves
        // a real message.
        req.removeAllListeners('data')
        req.on('data', () => {})
        parts.length = 0
        return fail(Object.assign(new Error('too large'), { tooLarge: true }))
      }
      parts.push(chunk)
    })
    req.on('error', fail)
    req.on('end', () => done(Buffer.concat(parts)))
  })
}

// the built renderer, with the usual single-page fallback: a name with no extension is a route, not a file
function staticFile(root, pathname) {
  let wanted = pathname
  try {
    wanted = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const inside = path.relative(root, path.join(root, wanted.replace(/^\/+/, '')))
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return path.join(root, 'index.html')
  const full = path.join(root, inside)
  try {
    if (fs.statSync(full).isDirectory()) return path.join(full, 'index.html')
    return full
  } catch {
    return path.extname(full) ? null : path.join(root, 'index.html')
  }
}

// the built renderer points at ./assets, which only resolves on the root page; a reload deeper in
// the app would ask for /that/route/assets and find nothing, so hand out asset names from the root
function shellHtml(file) {
  return fs.readFileSync(file, 'utf8').replace(/"\.\//g, '"/').replace(/'\.\//g, "'/")
}

function serveShell(req, res, body) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  })
  if (req.method === 'HEAD') return res.end()
  res.end(body)
}

function serveStatic(req, res, file, size) {
  const fingerprinted = file.split(path.sep).includes('assets')
  res.writeHead(200, {
    'Content-Type': typeOf(file),
    'Content-Length': String(size),
    'Cache-Control': fingerprinted ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  })
  if (req.method === 'HEAD') return res.end()
  const stream = fs.createReadStream(file)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

// the file that keeps the token this data folder makes for itself
const TOKEN_FILE = '.web-token'

// The token that opens the web door, kept for the next start. A container is restarted, rebuilt and moved
// between machines, and each of those would print a fresh token for someone to copy again, so a token IV
// Studio makes for itself is written into the data folder and read back: the volume that saves the work
// saves the token with it. A token someone pinned in IV_STUDIO_WEB_TOKEN is theirs to change and is never
// written down, and a folder that cannot be written to still serves this run.
function webToken(dataDir, given) {
  const pinned = String(given || process.env.IV_STUDIO_WEB_TOKEN || '').trim()
  if (pinned) return pinned
  const file = dataDir ? path.join(String(dataDir), TOKEN_FILE) : ''
  if (file) {
    try {
      const saved = fs.readFileSync(file, 'utf8').trim()
      if (/^[A-Za-z0-9_-]{16,256}$/.test(saved)) return saved
    } catch {}
  }
  const fresh = crypto.randomBytes(24).toString('base64url')
  if (!file) return fresh
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const body = fresh + '\n'
    if (process.platform === 'win32') fs.writeFileSync(file, body, 'utf8')
    else fs.writeFileSync(file, body, { encoding: 'utf8', mode: 0o600 })
  } catch {
    console.log(`IV Studio could not save its web token at ${file}, so a new one is made at every start.`)
  }
  return fresh
}

// Open the web door. The desktop starts it only when IV_STUDIO_WEB is set; a container sets it and gives
// away the whole app in a browser. Answers with the port it really bound and the token to hand to people.
export async function startWebBridge({ rendererDir, dataDir, getComfy = null, version = '', token = null, port = null, host = null, secureCookie = null } = {}) {
  const index = rendererDir ? path.join(rendererDir, 'index.html') : ''
  if (!fs.existsSync(index || '')) {
    throw new Error(`IV Studio has no renderer to serve at ${index || '(nowhere)'} - build it first with npm run build`)
  }
  const shell = Buffer.from(shellHtml(index), 'utf8')
  const uploads = path.join(dataDir, 'web-uploads')
  fs.mkdirSync(uploads, { recursive: true })
  const secret = webToken(dataDir, token)
  const bindHost = host || process.env.IV_STUDIO_WEB_HOST || '127.0.0.1'
  const given = port ?? process.env.IV_STUDIO_WEB_PORT
  const bindPort = given === '' || given === null || given === undefined ? 4188 : Number(given)
  const wantSecure = secureCookie ?? envFlag('IV_STUDIO_WEB_SECURE_COOKIE')
  // one cookie, built one way: the token page and a shared deep link hand out exactly the same thing
  const cookieFlags = ['Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=31536000']
  if (wantSecure) cookieFlags.push('Secure')
  const cookieHeader = () => `${COOKIE}=${encodeURIComponent(secret)}; ${cookieFlags.join('; ')}`
  const live = new Set()

  async function route(req, res) {
    const url = new URL(req.url, 'http://ivstudio.local')
    if (url.pathname === '/healthz') return json(res, 200, { ok: true, version })

    // the token page posts here, because typing an address into a browser cannot set a cookie
    if (url.pathname === '/api/token' && req.method === 'POST') {
      // a token form is tiny, so a huge one is a mistake to answer rather than an unhandled 500
      let raw = ''
      try {
        raw = String(await readRaw(req, MAX_FORM))
      } catch {
        return json(res, 400, { ok: false, error: 'That form was too large to read' }, req)
      }
      const form = new URLSearchParams(raw)
      if (!same(form.get('token'), secret)) return html(res, 401, tokenPage(true))
      res.writeHead(303, { Location: '/', 'Set-Cookie': cookieHeader() })
      return res.end()
    }

    // a link with the token in it is how a deep address gets shared, but the token would then live in the
    // address bar, the history and every request the page makes after that. A page load trades it for the
    // cookie once and keeps only the page in the bar. Deliberately only a navigation: a video tag or a
    // fetch that repeats the token is not a page load, and bouncing it would break the picture
    if (req.method === 'GET' && !cookieToken(req) && /text\/html/.test(String(req.headers.accept || '')) && same(url.searchParams.get('token'), secret)) {
      const rest = new URLSearchParams(url.searchParams)
      rest.delete('token')
      const tail = rest.toString()
      res.writeHead(303, { Location: `${url.pathname}${tail ? `?${tail}` : ''}`, 'Set-Cookie': cookieHeader() })
      return res.end()
    }

    if (!allowed(req, url, secret)) {
      // a person arriving gets the token page; a script gets an answer it can read
      if (req.method === 'GET' && /text\/html/.test(String(req.headers.accept || ''))) return html(res, 401, tokenPage(false))
      return json(res, 401, { ok: false, error: 'IV Studio needs its token: open its address in a browser and enter it once' })
    }

    if (url.pathname === '/api/events') return eventStream(req, res, live)

    if (url.pathname === '/api/call' && req.method === 'POST') {
      let body = null
      try {
        body = JSON.parse(String(await readRaw(req, MAX_CALL)))
      } catch (err) {
        // a call refused part way through still has a body arriving, so its refusal has to be announced
        // as the last word on that connection. One that arrived in full and simply was not JSON has
        // nothing left to read, and keeping its socket is what the page's next request expects
        if (err && err.tooLarge) {
          return json(res, 413, { ok: false, error: `A call over ${MAX_CALL_MB} MB is too large for IV Studio` }, req)
        }
        return json(res, 400, { ok: false, error: 'The call was not valid JSON' })
      }
      return json(res, 200, await invokeChannel(String(body?.channel || ''), Array.isArray(body?.args) ? body.args : []))
    }

    if (url.pathname === '/api/upload' && req.method === 'POST') return saveUpload(req, res, url, uploads)

    // an address under /api/ is an interface, not a page: a typo must not quietly look like the app
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return json(res, 404, { ok: false, error: `IV Studio has no web route at ${url.pathname}` })
    }

    const reads = req.method === 'GET' || req.method === 'HEAD'
    if (reads && url.pathname.startsWith('/ivfile/')) return serveLocal(req, res, url)
    if (reads && url.pathname.startsWith('/ivmedia/')) return serveView(req, res, url, getComfy)
    if (reads) {
      const file = staticFile(rendererDir, url.pathname)
      if (file === index) return serveShell(req, res, shell)
      const info = statOf(file)
      if (info && info.isFile()) return serveStatic(req, res, file, info.size)
    }
    return json(res, 404, { ok: false, error: `IV Studio has nothing at ${url.pathname}` })
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch((err) => {
      if (res.headersSent) return res.destroy()
      json(res, 500, { ok: false, error: `IV Studio could not answer: ${err.message}` })
    })
  })

  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(bindPort, bindHost, () => {
      server.removeListener('error', fail)
      done()
    })
  }).catch((err) => {
    if (err && err.code === 'EADDRINUSE') throw new Error(`Port ${bindPort} is already in use, so IV Studio cannot open its web door`)
    throw err
  })

  const shown = bindHost === '0.0.0.0' || bindHost === '::' ? '127.0.0.1' : bindHost
  console.log(`IV Studio is listening for a browser on http://${shown}:${bindPort}`)
  console.log(`IV Studio web token: ${secret}`)

  return {
    server,
    port: Number(server.address()?.port) || bindPort,
    token: secret,
    close() {
      for (const stream of live) stream.end()
      live.clear()
      server.close()
    }
  }
}

