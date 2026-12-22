// Stills for tiles (src/service/posters.js): made once, a few at a time, kept in memory only, never for a cloud.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { onDisk, Posters, posterable } from '../src/service/posters.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok  ', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message.split('\n')[0])
  }
}
const tick = () => new Promise((r) => setTimeout(r, 5))

await ok('only videos have one', () => {
  assert.ok(posterable('?filename=a_00001_.mp4&type=output'))
  for (const s of ['?filename=a.png', '?filename=a.wav', '']) assert.ok(!posterable(s), s)
})
await ok('made once: asking twice at once, and again later, runs ffmpeg once', async () => {
  let runs = 0
  const p = new Posters({ grab: async () => (runs++, await tick(), Buffer.from('x')) })
  const [a, b] = await Promise.all([p.get('v'), p.get('v')])
  assert.equal(a, b)
  await p.get('v')
  assert.equal(runs, 1)
})
await ok('never more than four at a time, and all get done', async () => {
  let now = 0
  let most = 0
  const p = new Posters({ grab: async () => (most = Math.max(most, ++now), await tick(), now--, Buffer.from('x')) })
  assert.ok((await Promise.all(Array.from({ length: 20 }, (_, i) => p.get(`v${i}`)))).every(Boolean))
  assert.equal(most, 4)
  assert.equal(p.busy, 0)
})
await ok('one that fails is tried again, and doesn’t block the rest', async () => {
  let runs = 0
  const p = new Posters({ atOnce: 1, grab: async (v) => { if (v === 'bad' && ++runs === 1) throw new Error('no'); return Buffer.from('x') } })
  const [bad, good] = await Promise.all([p.get('bad'), p.get('good')])
  assert.equal(bad, null)
  assert.ok(good && (await p.get('bad')))
})
await ok('keeps the newest looked at, up to its limit', async () => {
  const p = new Posters({ max: 2, grab: async () => Buffer.from('x') })
  for (const v of ['a', 'b', 'a', 'c']) await p.get(v)
  assert.deepEqual([...p.kept.keys()], ['a', 'c'])
})
await ok('a real clip over http: a JPEG 640 wide, also from one shorter than a third of a second', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-posters-'))
  for (const [f, s] of [['long', 1], ['short', 0.1]]) execFileSync(ffmpegStatic.ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=1280x720:rate=24:duration=${s}`, '-pix_fmt', 'yuv420p', path.join(dir, `${f}.mp4`)])
  // byte ranges, as ComfyUI's /view answers them
  const srv = http.createServer((q, r) => {
    const all = fs.readFileSync(path.join(dir, path.basename(q.url)))
    const from = Number(/bytes=(\d+)-/.exec(q.headers.range || '')?.[1] || 0)
    r.writeHead(q.headers.range ? 206 : 200, { 'Accept-Ranges': 'bytes', 'Content-Length': all.length - from, ...(q.headers.range && { 'Content-Range': `bytes ${from}-${all.length - 1}/${all.length}` }) })
    r.end(all.subarray(from))
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const p = new Posters({ ffmpeg: ffmpegStatic.ffmpegPath })
  const before = fs.readdirSync(dir).length
  for (const f of ['long', 'short']) {
    const jpg = await p.get(`http://127.0.0.1:${srv.address().port}/${f}.mp4`)
    assert.ok(jpg && jpg[0] === 0xff && jpg[1] === 0xd8, f)
  }
  assert.equal(fs.readdirSync(dir).length, before, 'nothing written')
  srv.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
await ok('read from the output folder when it’s there, and from nowhere outside it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-out-'))
  const out = path.join(dir, 'output')
  fs.mkdirSync(path.join(out, 'iv_studio'), { recursive: true })
  for (const f of ['output/iv_studio/a.mp4', 'secret.mp4']) fs.writeFileSync(path.join(dir, f), 'x')
  assert.equal(onDisk(out, '?filename=a.mp4&subfolder=iv_studio&type=output'), path.join(out, 'iv_studio', 'a.mp4'))
  for (const s of ['?filename=b.mp4&type=output', '?filename=../secret.mp4&type=output', '?filename=secret.mp4&subfolder=..&type=output', `?filename=${encodeURIComponent(path.join(dir, 'secret.mp4'))}`, '?filename=a.mp4&subfolder=iv_studio&type=temp', '?type=output']) assert.equal(onDisk(out, s), null, s)
  assert.equal(onDisk(null, '?filename=a.mp4'), null)
  fs.rmSync(dir, { recursive: true, force: true })
})
await ok('the window asks this PC’s ComfyUI only: no IV Cloud, no cloud address, no key on a command line', () => {
  const main = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
  const part = main.slice(main.indexOf("u.hostname === 'poster'"), main.indexOf("u.hostname !== 'view'"))
  assert.match(part, /studio\.comfy\.ivCloud \|\| studio\.comfy\.remote \|\| !isLocalComfy\(studio\.comfy\.url\)/)
  assert.doesNotMatch(part, /headers\(/)
})

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
