// Offline integration. The two-color sheet stands in for a provider response.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import binaries from 'ffmpeg-ffprobe-static'
import { Edits } from '../src/service/edits.js'
import { FrameRepair, layout } from '../src/service/framerepair.js'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-repair-'))
const edits = new Edits({ dataDir, ffmpeg: binaries.ffmpegPath, ffprobe: binaries.ffprobePath })
const repairs = new FrameRepair(edits, dataDir)
const file = path.join(dataDir, 'source.mp4')
const picture = path.join(dataDir, 'grid.png')
const run = args => edits.run(['-v', 'error', ...args])
const audio = f => run(['-i', f, '-map', '0:a', '-c', 'copy', '-f', 'adts', '-'])
const points = Array.from({ length: 9 }, (_, i) => ({ x: i % 2 ? .75 : .25, y: .5 }))
const request = { start: 2, points, size: 48 }
try {
  await run(['-f', 'lavfi', '-i', 'color=black:s=160x96:r=24000/1001', '-f', 'lavfi', '-i', 'sine=frequency=500',
    '-t', '0.54', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file])
  await run(['-f', 'lavfi', '-i', 'color=red:s=192x192,drawbox=x=128:y=128:w=64:h=64:color=blue:t=fill', '-frames:v', '1', picture])
  const original = fs.readFileSync(file)
  const info = await repairs.open({ file, from: .05, to: .52 })
  assert.equal(info.first, 2)
  assert.throws(() => layout(info, { ...request, start: 1 }))
  assert.throws(() => layout(info, { ...request, start: info.last }))
  assert.throws(() => layout(info, { ...request, size: 501 }))
  assert.throws(() => layout(info, { ...request, points: [{ x: NaN, y: 1 }] }))
  const {grid: partial} = await repairs.prepare(info.id, { ...request, start: info.last - 1, points: points.slice(0, 2) })
  assert.equal((await edits.probe(partial)).width, 1024)
  const {grid, neighbour} = await repairs.prepare(info.id, request)
  // the range starts the clip, so the clean frame is the one just after
  assert.equal(neighbour.side, 'after')
  assert.equal(neighbour.frame, 11)
  assert.equal((await edits.probe(neighbour.file)).width, 1024)
  assert.equal((await edits.probe(grid)).width, 1020)
  const images = { create: async options => options }
  const input = { grid, prompt: 'restore eyes' }
  await assert.rejects(repairs.redraw(info.id, input, images, true), /Local only/)
  await assert.rejects(repairs.redraw(info.id, { ...input, paid: true }, images, false), /Confirm/)
  const codex = await repairs.redraw(info.id, input, images, false)
  assert.equal(codex.model, 'chatgpt-images')
  assert.equal(codex.mode, 'edit')
  assert.equal(codex.count, 1)
  assert.deepEqual(codex.refs, [grid, neighbour.file])
  assert.match(codex.prompt, /Picture two is the same area of this video in the undamaged frame just after these frames/)
  const alone = await repairs.redraw(info.id, { ...input, neighbour: false }, images, false)
  assert.deepEqual(alone.refs, [grid])
  assert.doesNotMatch(alone.prompt, /Picture two/i)
  assert.equal(codex.spend, undefined)
  const nb = await repairs.redraw(info.id, { ...input, paid: true, reference: picture, credits: 1.25 }, images, false)
  assert.equal(nb.model, 'hf-nano-banana-3')
  assert.equal(nb.spend.approvedCredits, 1.25)
  assert.deepEqual(nb.refs, [grid, neighbour.file, picture])
  assert.match(nb.prompt, /picture three for appearance only/)
  const use = points.map((_, i) => i !== 3)
  await assert.rejects(repairs.apply(info.id, { grid: partial, picture, use }), /again/)
  await assert.rejects(repairs.apply(info.id, { grid, picture, use: [] }), /Choose/)
  const output = await repairs.apply(info.id, { grid, picture, use })
  assert.deepEqual(fs.readFileSync(file), original)
  assert.deepEqual(await audio(output.path), await audio(file))
  assert.equal(output.fps, 23.976)
  const pixels = await run(['-i', output.path, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
  const at = (n, x) => [...pixels.subarray(((n * 96 + 48) * 160 + x) * 3, ((n * 96 + 48) * 160 + x) * 3 + 3)]
  assert.equal(pixels.length, 13 * 160 * 96 * 3)
  for (let n = 0; n < 13; n++) {
    const x = n % 2 ? 120 : 40
    const rgb = at(n, x)
    if (use[n - 2]) {
      assert.ok(rgb[n === 10 ? 2 : 0] > 210, `wrong frame or cell at ${n}: ${rgb}`)
      assert.ok(at(n, x - 23)[n === 10 ? 2 : 0] < 110)
    } else assert.ok(Math.max(...rgb) < 12)
    assert.ok(Math.max(...at(n, 160 - x)) < 12)
  }
  const {grid: single, neighbour: beside} = await repairs.prepare(info.id, { ...request, points: points.slice(0, 1) })
  const one = await repairs.apply(info.id, { grid: single, picture, use: [true] })
  assert.equal(one.width, 160)
  repairs.close(info.id)
  assert.ok(!fs.existsSync(single) && fs.existsSync(grid))
  assert.ok(!fs.existsSync(beside.file) && fs.existsSync(neighbour.file), 'an unsent clean frame goes with its grid, a sent one stays')
  console.log('PASS: trims, bounds, partial grid, stale grid, one and nine cells, moving patches, feather, skipping, frame count, fractional fps, audio and source integrity')
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true })
}
