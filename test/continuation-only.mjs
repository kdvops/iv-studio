// Continuation only (contonly.js, Studio.continuationOnly): the new part of a continued final, the overlap cut.
// A stand-in final is made with ffmpeg the way the template joins one (source minus overlap, then the take, which
// opens on the overlap frames): red source frames, blue overlap frames, green new frames, with sound. The cut must
// hold only the green frames, every one of them, with sound; and only a continued shot's full finish may be cut.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { newPartArgs, newPartPath, newPartSeconds, newPartStart } from '../src/service/contonly.js'

const { Studio } = await import('../src/service/studio.js')
const FFMPEG = ffmpegStatic.ffmpegPath
const FFPROBE = ffmpegStatic.ffprobePath

let passed = 0
let failed = 0
const check = (name, ok, more = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-contonly-'))

// ---------- the sums ----------
check('new part of a 121-frame take with a 22-frame overlap: 99 frames at 24 fps', Math.abs(newPartSeconds({ frames: 121, overlap: 22 }) - 99 / 24) < 1e-9)
check('nothing new when the take is no longer than the overlap', newPartSeconds({ frames: 22, overlap: 22 }) === 0 && newPartSeconds({ frames: null, overlap: 22 }) === 0)
check('the cut starts that far from the end, on a frame', newPartStart({ duration: 10, seconds: 99 / 24 }) === Math.round((10 - 99 / 24) * 24) / 24)
check('a final no longer than its new part has nothing to cut', newPartStart({ duration: 4, seconds: 4 }) === null && newPartStart({ duration: 0, seconds: 1 }) === null)
const exists = path.join(tmp, 'shot_00001.mp4')
fs.writeFileSync(exists, '')
fs.writeFileSync(path.join(tmp, 'shot_00001_new.mp4'), '')
check('the cut goes next to the final and never over a file already there', newPartPath(exists) === path.join(tmp, 'shot_00001_new-2.mp4'))
check('exact seek after the input, H.264 CRF 17, sound kept when there is some', (() => {
  const a = newPartArgs({ file: 'in.mp4', out: 'out.mp4', start: 1.5 })
  return a.indexOf('-ss') > a.indexOf('-i') && a.includes('libx264') && a.includes('0:a?') && a[a.length - 1] === 'out.mp4'
})())

// ---------- a stand-in continued final, cut for real ----------
const N = 72 // source frames
const OV = 22 // overlap
const L = 73 // take frames, overlap included
const final = path.join(tmp, 'H3', 'final', 'tess_bus_c1_00001.mp4')
fs.mkdirSync(path.dirname(final), { recursive: true })
const seg = (color, frames) => `color=c=${color}:s=320x192:r=24:d=${frames / 24}`
const mk = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', seg('red', N - OV), '-f', 'lavfi', '-i', seg('blue', OV), '-f', 'lavfi', '-i', seg('green', L - OV), '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${(N - OV + L) / 24}`, '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', final])
check('the stand-in final was made', mk.status === 0, String(mk.stderr))

// Studio.continuationOnly on stand-in jobs: a Continue shot's previews job, its full finish, an enhanced copy
const jobs = {
  take: { id: 'take', kind: 'previews', status: 'done', plan: { request: { mode: 'continue', overlapFrames: OV, continueFull: true }, resolved: { frames: L } } },
  fin: { id: 'fin', kind: 'finish', status: 'done', parent: 'take', plan: { resolved: { continued: true } }, outputs: [{ kind: 'final', path: final }] },
  enh: { id: 'enh', kind: 'enhance', status: 'done', parent: 'fin', outputs: [{ kind: 'final', path: final }] },
  single: { id: 'single', kind: 'finish', status: 'done', parent: 'take', plan: { resolved: {} }, outputs: [{ kind: 'final', path: final }] },
  plain: { id: 'plain', kind: 'finish', status: 'done', parent: 'ptake', plan: { resolved: {} }, outputs: [{ kind: 'final', path: final }] },
  ptake: { id: 'ptake', kind: 'previews', status: 'done', plan: { request: { mode: 'text' }, resolved: { frames: L } } },
  busy: { id: 'busy', kind: 'finish', status: 'running', parent: 'take', plan: { resolved: { continued: true } }, outputs: [] }
}
const self = {
  getJob: (id) => {
    if (!jobs[id]) throw new Error(`No job ${id}`)
    return jobs[id]
  },
  comfy: { remote: false, viewUrl: ({ filename, subfolder }) => `http://127.0.0.1:8188/view?filename=${filename}&subfolder=${subfolder}` },
  fileFromPath: Studio.prototype.fileFromPath
}
const cut = (id) => Studio.prototype.continuationOnly.call(self, { jobId: id })
const throws = async (fn, re) => {
  try {
    await fn()
    return false
  } catch (err) {
    return re.test(err.message)
  }
}

const r = await cut('fin')
check('the new part is saved next to the final as _new.mp4', r.path === path.join(path.dirname(final), 'tess_bus_c1_00001_new.mp4') && fs.existsSync(r.path) && r.kind === 'video', r.path)
check('it says how long the new part is', Math.abs(r.seconds - (L - OV) / 24) < 0.01, String(r.seconds))
const info = JSON.parse(spawnSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames', '-of', 'json', r.path]).stdout)
const vframes = Number(info.streams.find((s) => s.codec_type === 'video')?.nb_read_frames)
check(`exactly the new frames: ${L - OV}`, vframes === L - OV, String(vframes))
check('with its sound', info.streams.some((s) => s.codec_type === 'audio'))
// the colour of a frame: its middle pixel, as RGB
const px = (file, at) => {
  const o = spawnSync(FFMPEG, ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=2:2:160:96', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' }).stdout
  return [...o.subarray(0, 3)]
}
const isGreen = ([R, G, B]) => G > 100 && R < 60 && B < 60
const first = px(r.path, 0)
const last = px(r.path, (L - OV - 1) / 24)
check('its first frame is new (green), not the overlap (blue) or the source (red)', isGreen(first), JSON.stringify(first))
check('and so is its last', isGreen(last), JSON.stringify(last))

const r2 = await cut('enh')
check('an enhanced copy of the finish can be cut too (a second cut gets its own name)', fs.existsSync(r2.path) && /_new-2\.mp4$/.test(r2.path), r2.path)
check('a continued shot finished in one pass (no whole video) is refused', await throws(() => cut('single'), /whole video/))
check('a shot that is not a continuation is refused', await throws(() => cut('plain'), /whole video/))
check('a preview take is refused', await throws(() => cut('take'), /finished version/))
check('an unfinished finish is refused', await throws(() => cut('busy'), /isn’t finished/))
self.comfy.remote = true
jobs.gone = { ...jobs.fin, id: 'gone', outputs: [{ kind: 'final', path: path.join(tmp, 'missing.mp4') }] }
check('on the cloud (no file here) it says so', await throws(() => cut('gone'), /made on this PC/))

// ---------- the window and agents ----------
const shot = fs.readFileSync(new URL('../src/renderer/src/components/Shot.jsx', import.meta.url), 'utf8')
check('the version card offers New part only for continued finals on this PC', /f\.plan\?\.resolved\?\.continued && \(/.test(shot) && shot.includes("render.continuationOnly({ jobId: v.job.id })"))
const mcp = fs.readFileSync(new URL('../src/mcp/server.js', import.meta.url), 'utf8')
check('agents have continuation_only', mcp.includes("tool('continuation_only'"))

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
