// The container hands the same renderer to a browser (src/service/webbridge.js). The build points at
// ./assets, which only lines up on the root page, so reloading or bookmarking a nested route asked for
// /that/route/assets, found nothing and showed a blank screen. An address under /api/ is an interface
// too: a typo in it must answer JSON instead of handing back the app and letting a fetch swallow it.
// The token that opens this door belongs to IV Studio and must never travel to the ComfyUI behind it, and a
// shared link should trade that token for a cookie rather than leave it in the address bar for good.
//   node test/web-routes.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN = 'route-test-token'

// The package declares no module type, so node reads every .js as CommonJS while the sources here are
// ESM. A throwaway tree that declares the type is the cheapest way to run the real file, word for word.
function stageBridge() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-web-routes-'))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }))
  fs.mkdirSync(path.join(dir, 'service'))
  fs.mkdirSync(path.join(dir, 'shared'))
  for (const leaf of ['service/api.js', 'service/webbridge.js', 'shared/env-flag.js']) {
    fs.copyFileSync(path.join(root, 'src', leaf), path.join(dir, leaf))
  }
  return { file: path.join(dir, 'service', 'webbridge.js'), dir }
}

// A renderer small enough to read. The real build writes the same two kinds of relative names.
function fakeRenderer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-web-renderer-'))
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><html><head><link rel="stylesheet" href="./assets/app.css"></head>' +
      '<body><div id="root"></div><script type="module" crossorigin src="./assets/app.js"></script></body></html>'
  )
  fs.mkdirSync(path.join(dir, 'assets'))
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)')
  fs.writeFileSync(path.join(dir, 'assets', 'app.css'), 'body {}')
  return dir
}

let n = 0
async function ok(name, fn) {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

const staged = stageBridge()
const { startWebBridge } = await import(pathToFileURL(staged.file).href)
const rendererDir = fakeRenderer()
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-web-data-'))

// A ComfyUI in another room: it answers /view and remembers the address it was asked for, so a check can
// read whether anything that belongs to IV Studio travelled with the request.
let comfyAsked = ''
const comfy = http.createServer((req, res) => {
  comfyAsked = String(req.url)
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': '5' })
  res.end('MEDIA')
})
await new Promise((resolve) => comfy.listen(0, '127.0.0.1', resolve))
const comfyBase = `http://127.0.0.1:${comfy.address().port}`

const bridge = await startWebBridge({
  rendererDir,
  dataDir,
  getComfy: () => ({ url: comfyBase, headers: (extra) => extra }),
  token: TOKEN,
  port: 0,
  host: '127.0.0.1',
  secureCookie: false
})
const base = `http://127.0.0.1:${bridge.port}`

const withToken = (route) => `${route}${route.includes('?') ? '&' : '?'}token=${TOKEN}`
const page = async (route) => {
  const res = await fetch(base + withToken(route))
  return { res, text: await res.text() }
}

try {
  await ok('health answers before the token', async () => {
    const res = await fetch(base + '/healthz')
    assert.equal(res.status, 200)
    assert.equal((await res.json()).ok, true)
  })

  await ok('the root page hands out names from the root', async () => {
    const { res, text } = await page('/')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /text\/html/)
    assert.ok(!text.includes('./assets'), 'the shell must not keep relative asset names')
    assert.ok(text.includes('/assets/app.js') && text.includes('/assets/app.css'), text)
  })

  await ok('a nested route gets the shell instead of nothing', async () => {
    const deep = await page('/editor/productions')
    assert.equal(deep.res.status, 200)
    assert.equal(deep.res.headers.get('cache-control'), 'no-cache')
    assert.ok(!deep.text.includes('./assets'), 'a deep page must be root-relative too')
    assert.equal(deep.text, (await page('/')).text, 'every route hands out one shell')
  })

  await ok('every name the shell hands out really loads', async () => {
    const { text } = await page('/editor')
    const names = [...text.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1])
    assert.ok(names.length >= 2, 'the shell should still name its assets')
    for (const name of names) {
      const res = await fetch(base + withToken(name))
      assert.equal(res.status, 200, `${name} is missing`)
      assert.doesNotMatch(res.headers.get('content-type'), /text\/html/, `${name} answered the page`)
    }
  })

  await ok('HEAD of a deep route sends headers and no body', async () => {
    const res = await fetch(base + withToken('/editor'), { method: 'HEAD' })
    assert.equal(res.status, 200)
    assert.ok(Number(res.headers.get('content-length')) > 0, 'a length should be given')
    assert.equal(await res.text(), '')
  })

  await ok('a typo under /api/ answers JSON, not the app', async () => {
    for (const route of ['/api', '/api/call', '/api/events2', '/api/call/x']) {
      const { res, text } = await page(route)
      assert.equal(res.status, 404, `${route} answered ${res.status}`)
      assert.match(res.headers.get('content-type'), /application\/json/, route)
      assert.equal(JSON.parse(text).ok, false, route)
    }
  })

  await ok('a missing token is a 401 before the route is read', async () => {
    const res = await fetch(base + '/api/nope')
    assert.equal(res.status, 401)
  })

  await ok('a climb out of the renderer stays inside it', async () => {
    const { res, text } = await page('/assets/%2e%2e/%2e%2e/%2e%2e/etc/passwd')
    assert.equal(res.status, 200)
    assert.ok(!text.includes('root:'), 'the shell was handed out, never the file')
    assert.ok(text.includes('/assets/app.js'))
  })

  await ok('a named asset that does not exist is a 404', async () => {
    const res = await fetch(base + withToken('/assets/absent-9d2f.js'))
    assert.equal(res.status, 404)
  })

  await ok('the token stays home when a picture comes from ComfyUI', async () => {
    const res = await fetch(base + withToken('/ivmedia/view?filename=shot.mp4'))
    assert.equal(res.status, 200)
    assert.equal(await res.text(), 'MEDIA')
    assert.ok(comfyAsked.includes('filename=shot.mp4'), `ComfyUI lost the file: ${comfyAsked}`)
    assert.ok(!comfyAsked.includes('token='), `ComfyUI was handed a token: ${comfyAsked}`)
    assert.ok(!comfyAsked.includes(TOKEN), `ComfyUI was handed the token: ${comfyAsked}`)
  })

  await ok('a video tag that repeats the token is not bounced', async () => {
    const res = await fetch(base + withToken('/ivmedia/view?filename=shot.mp4'), { headers: { Accept: 'video/mp4,*/*' } })
    assert.equal(res.status, 200, 'a media request is not a page load and must not redirect')
  })

  await ok('a shared link trades its token for a cookie once', async () => {
    const res = await fetch(`${base}/editor?token=${TOKEN}`, { redirect: 'manual', headers: { Accept: 'text/html' } })
    assert.equal(res.status, 303, 'a page load hands the token back as a cookie')
    assert.equal(res.headers.get('location'), '/editor', 'the token leaves the address')
    const handed = String(res.headers.get('set-cookie') || '')
    assert.match(handed, /^ivstudio_web=/, `no cookie was handed out: ${handed}`)
    const next = await fetch(base + '/editor', { headers: { Accept: 'text/html', cookie: handed.split(';')[0] } })
    assert.equal(next.status, 200, 'the cookie alone should open the page')
    assert.ok((await next.text()).includes('/assets/app.js'), 'the cookie should still reach the shell')
  })
  await ok('a token with no owner is kept for the next start', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-web-token-'))
    const open = () => startWebBridge({ rendererDir, dataDir: dir, port: 0, host: '127.0.0.1', secureCookie: false })
    try {
      const first = await open()
      const kept = fs.readFileSync(path.join(dir, '.web-token'), 'utf8').trim()
      assert.equal(kept, first.token, 'the token in the data folder must be the one in use')
      first.close()
      first.server.closeAllConnections?.()
      const second = await open()
      assert.equal(second.token, first.token, 'the next start reads the same token back')
      second.close()
      second.server.closeAllConnections?.()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  await ok('a token someone pinned is not written down', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-web-pinned-'))
    const pinned = 'a-token-someone-pinned'
    process.env.IV_STUDIO_WEB_TOKEN = pinned
    try {
      const started = await startWebBridge({ rendererDir, dataDir: dir, port: 0, host: '127.0.0.1', secureCookie: false })
      assert.equal(started.token, pinned, 'the pinned token opens the door')
      assert.ok(!fs.existsSync(path.join(dir, '.web-token')), 'a pinned token stays in the environment, not the data folder')
      started.close()
      started.server.closeAllConnections?.()
    } finally {
      delete process.env.IV_STUDIO_WEB_TOKEN
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
} finally {
  bridge.close()
  comfy.closeAllConnections?.()
  comfy.close()
  bridge.server.closeAllConnections?.()
  for (const dir of [staged.dir, rendererDir, dataDir]) fs.rmSync(dir, { recursive: true, force: true })
}

console.log(`${n} web route checks passed`)