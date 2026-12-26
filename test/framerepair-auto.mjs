// Local detection, pose reuse and redrawing. No models, network or GPU needed.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import binaries from 'ffmpeg-ffprobe-static'
import { Edits } from '../src/service/edits.js'
import { FrameRepair, neighbourOf } from '../src/service/framerepair.js'
import { inspectAnatomy, mergeSuggestions, poseMap, quickDetector, suggestion } from '../src/service/repairscan.js'

const info = { width: 320, height: 180 }
const blank = () => Buffer.alloc(64 * 64, 80)
const patch = blank()
for (let y = 24; y < 40; y++) patch.fill(243, y * 64 + 24, y * 64 + 40)
function scan(...frames) {
  const detector = quickDetector(info, 64, 64)
  frames.forEach((frame, n) => detector.push(frame, n + 30))
  return detector.finish().suggestions
}
assert.equal(scan(blank(), blank(), blank()).length, 0)
assert.equal(scan(blank(), blank(), patch, patch, patch).length, 0, 'Do not flag a clean cut')
assert.equal(scan(blank(), patch, blank())[0].start, 31)
assert.equal(scan(blank(), blank(), patch, patch, blank(), blank())[0].count, 2)
const textured = blank()
for (let i = 0; i < 4096; i += 2) textured[i] = 112
assert.equal(scan(textured, blank(), textured)[0].kind, 'Detail loss')
const defect = { part: 'hand', defect: 'merged fingertips', bbox_2d: [400, 400, 600, 600] }
const hit = suggestion(defect, { start: 10, count: 3 }, info)
assert.deepEqual([hit.x, hit.y, hit.size], [.5, .5, 90])
assert.equal(suggestion({ ...defect, bbox_2d: [0, 0, 1001, 90] }, {}, info), null)
assert.equal(mergeSuggestions([hit, { ...hit, start: 13, count: 5 }])[0].count, 8)
assert.equal(mergeSuggestions([hit, { ...hit, start: 13, count: 7 }]).length, 2)
await assert.rejects(inspectAnatomy('https://example.org','vision',null), /local vision/)
await assert.rejects(inspectAnatomy('http://localhost','model:cloud',null), /local vision/)
const bytes = 96 * 96 * 3
const staticPatch = Buffer.alloc(bytes, 70)
const move = Buffer.from(staticPatch)
move.fill(233, 0, 40)
const boxes = [{ x: 1, y: 1 }, { x: 1, y: 1 }]
assert.deepEqual(poseMap(Buffer.concat([staticPatch, move]), boxes), [0, 1])
assert.deepEqual(poseMap(Buffer.concat([staticPatch, staticPatch]), [boxes[0], { x: 2, y: 1 }]), [0, 1])
// the clean frame next to the damage: before first, after when the damage starts the clip, never another shot, never a
// frame the scan flagged too
const grey = v => Buffer.alloc(4096, v)
const range = { start: 5, count: 2, first: 0, last: 9 }
const near = { 4: grey(90), 5: grey(95), 6: grey(96), 7: grey(92) }
assert.deepEqual(neighbourOf(range, near), { frame: 4, side: 'before' })
assert.deepEqual(neighbourOf({ ...range, first: 5 }, near), { frame: 7, side: 'after' })
assert.deepEqual(neighbourOf(range, near, [{ start: 3, count: 2 }]), { frame: 7, side: 'after' })
assert.deepEqual(neighbourOf(range, { ...near, 4: grey(220) }), { frame: 7, side: 'after' }, 'a cut before the damage')
assert.deepEqual(neighbourOf(range, { ...near, 5: grey(0), 6: grey(0) }), { frame: 4, side: 'before' }, 'a black flash')
assert.equal(neighbourOf(range, { ...near, 4: grey(220), 7: grey(5) }), null, 'a shot that is only the damage')
assert.equal(neighbourOf({ start: 0, count: 1, first: 0, last: 0 }, { 0: grey(9) }), null)
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-auto-'))
const edits = new Edits({ dataDir, ffmpeg: binaries.ffmpegPath, ffprobe: binaries.ffprobePath })
const repairs = new FrameRepair(edits, dataDir)
const file = path.join(dataDir, 'source.mp4')
const picture = path.join(dataDir, 'grid.png')
const run = args => edits.run(['-v', 'error', ...args])
try {
  await run(['-f','lavfi','-i','color=black:s=160x96:r=24','-vf',
    "drawbox=x=40:y=8:w=80:h=80:color=white:t=fill:enable='between(n,7,10)+eq(n,14)'",'-frames:v','19','-c:v','libx264',file])
  const s = await repairs.open({ file, from: 2/24, to: 18/24 })
  let state = repairs.scan(s.id)
  while (state.running) { await wait(40); state = repairs.progress(s.id) }
  assert.equal(state.done, 16)
  assert.ok(state.results.some(h => h.start === 14))
  assert.throws(() => repairs.scan(s.id, { mode: 'vision', start: 1, count: 9 }), /range/)
  const provider = { studio: { higgsfieldPlan: () => ({ cost: async () => .5 }) } }
  assert.equal(await repairs.quote(s.id, provider, false), .5)
  await assert.rejects(repairs.quote(s.id, provider, true), /Local only/)
  const req = { start: 2, size: 48, points: Array(9).fill({ x: .5, y: .5 }) }
  const manual = await repairs.prepare(s.id, { ...req, autoReuse: false })
  assert.equal(manual.representatives.length, 9)
  const plan = await repairs.prepare(s.id, req)
  assert.deepEqual(plan.representatives, [2, 6])
  assert.deepEqual(plan.cells, [0,0,0,0,0,1,1,1,1])
  const sheet = await run(['-i',plan.grid,'-vf','scale=2:2:flags=area,format=gray','-f','rawvideo','pipe:1'])
  assert.ok(sheet[0] < 10 && sheet[1] > 240 && sheet[2] > 240 && sheet[3] > 240)
  await run(['-f','lavfi','-i','color=red:s=192x192,drawbox=x=96:y=0:w=96:h=96:color=blue:t=fill','-frames:v','1',picture])
  for (const paid of [true, false]) {
    const request = await repairs.redraw(s.id, { grid: plan.grid, prompt: 'repair', paid, credits: paid ? .5 : null }, { create: async v => v }, false)
    assert.equal(request.count, 1)
    assert.equal(request.model, paid ? 'hf-nano-banana-3' : 'chatgpt-images')
    assert.deepEqual(request.refs, [plan.grid])
  }
  // Nano Banana 3 through each provider: quoted first, then sent with that exact price as the agreed spend
  const stand = { studio: { higgsfieldPlan: () => ({ cost: async () => 1.25 }), falKey: () => 'k', partnerKey: () => 'k', comfy: { objectInfo: async () => ({ GeminiNanoBanana3: {} }) } } }
  assert.deepEqual(await repairs.quoteFor(s.id, stand, false, 'hf'), { engine: 'hf', credits: 1.25 })
  const fq = await repairs.quoteFor(s.id, stand, false, 'fal', 2)
  assert.ok(fq.engine === 'fal' && fq.usd > 0)
  const cq = await repairs.quoteFor(s.id, stand, false, 'comfy')
  assert.ok(cq.engine === 'comfy' && cq.usd > 0 && cq.about)
  await assert.rejects(repairs.quoteFor(s.id, stand, true, 'fal'), /Local only/)
  await assert.rejects(repairs.quoteFor(s.id, stand, false, 'codex'), /provider/)
  await assert.rejects(repairs.quoteFor(s.id, { studio: {} }, false, 'fal'), /fal\.ai key/)
  await assert.rejects(repairs.quoteFor(s.id, { studio: { partnerKey: () => 'k', comfy: { objectInfo: async () => ({}) } } }, false, 'comfy'), /no Nano Banana 3 node/)
  for (const [engine, model, spend] of [['fal', 'fal-nano-banana-3', { approvedUsd: fq.usd }], ['comfy', 'comfy-nano-banana-3', { approvedUsd: cq.usd }], ['hf', 'hf-nano-banana-3', { provider: 'higgsfield-plan', approvedCredits: 1.25 }], ['codex', 'chatgpt-images', undefined]]) {
    const r = await repairs.redraw(s.id, { grid: plan.grid, prompt: 'repair', engine, credits: engine === 'hf' ? 1.25 : null, usd: spend?.approvedUsd ?? null }, { create: async v => v }, false)
    assert.equal(r.model, model)
    assert.deepEqual(r.spend, spend)
  }
  await assert.rejects(repairs.redraw(s.id, { grid: plan.grid, prompt: 'repair', engine: 'fal' }, { create: async v => v }, false), /price first/)
  const output = await repairs.apply(s.id, { grid: plan.grid, picture, use: req.points.map((_, i) => i !== 3) })
  const pixels = await run(['-i',output.path,'-vf','crop=2:2:80:48,format=rgb24','-f','rawvideo','pipe:1'])
  for (let i = 2; i < 11; i++) {
    const [r, , b] = pixels.subarray(i * 12)
    if (i === 5) assert.ok(r < 10 && b < 10)
    else assert.ok(i < 7 ? r > 225 && b < 20 : b > 225 && r < 20)
  }
  const single = await repairs.prepare(s.id, { ...req, points: req.points.slice(0,5) })
  assert.equal(single.representatives.length, 1)
  repairs.scan(s.id)
  repairs.stop(s.id)
  while (repairs.progress(s.id).running) await wait(40)
  assert.equal(repairs.progress(s.id).stopped, true)
  repairs.close(s.id)
  assert.throws(() => repairs.progress(s.id), /Reopen/)
  console.log('PASS: cuts, transient glitches and blur, anatomy boxes, local-only guard, quote, both providers, Nano Banana 3 on fal.ai and Comfy credits, pose mapping, skipped frames, padding, cancel and close.')
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true })
}
