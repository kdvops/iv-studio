// Two Seed Hunter v3.6 pieces for 1.2.8:
// 1. Finish this one while the hunt runs: a running hunt's takes show as ComfyUI saves each one ('executed'), and a
//    finish can stop the rest first (stopRest), keeping the takes already made.
// 2. Continue from a silent or mono source (contsound.js): silence or a second channel is added, the picture copied.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { soundFix, soundFixArgs, soundFixPath } from '../src/service/contsound.js'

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-huntsound-'))
const streams = (file) => JSON.parse(spawnSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,channels,nb_read_frames', '-of', 'json', file]).stdout).streams

// ---------- 2. Continue's source sound ----------
check('no sound: silence is added', soundFix({ kind: 'video', hasAudio: false }) === 'silence')
check('one channel: made stereo', soundFix({ kind: 'video', hasAudio: true, audioChannels: 1 }) === 'stereo')
check('stereo at H3’s own 32 kHz: left alone (no needless re-encode)', soundFix({ kind: 'video', hasAudio: true, audioChannels: 2, audioRate: 32000 }) === null)
check('not a video: left alone', soundFix({ kind: 'image' }) === null && soundFix(null) === null)
check('the copy is named for the fix', soundFixPath('d', 'C:/x/take_00001.mp4', 'silence') === path.join('d', 'take_00001_silent.mp4') && soundFixPath('d', 'a.mov', 'stereo') === path.join('d', 'a_stereo.mp4'))
check('the picture is copied, never re-encoded', (() => {
  const a = soundFixArgs({ file: 'in.mp4', out: 'o.mp4', fix: 'silence' })
  return a[a.indexOf('-c:v') + 1] === 'copy' && a.includes('-shortest') && a[a.indexOf('-ac') + 1] === '2'
})())

const make = (name, extra) => {
  const f = path.join(tmp, name)
  spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=320x192:r=24:d=2', ...extra, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-shortest', f])
  return f
}
const silent = make('silent.mp4', [])
const mono = make('mono.mp4', ['-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100:duration=2', '-ac', '1', '-c:a', 'aac'])
const stereo = make('stereo.mp4', ['-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=32000:duration=2', '-ac', '2', '-c:a', 'aac'])
const self = { dataDir: path.join(tmp, 'data') }
const fixedSilent = await Studio.prototype.continueSource.call(self, silent)
const s1 = streams(fixedSilent)
check('a silent source becomes a copy with stereo sound', fixedSilent !== silent && s1.some((s) => s.codec_type === 'audio' && Number(s.channels) === 2), fixedSilent)
check('… with every frame of the picture', Number(s1.find((s) => s.codec_type === 'video')?.nb_read_frames) === 48, JSON.stringify(s1))
const fixedMono = await Studio.prototype.continueSource.call(self, mono)
check('a mono source becomes stereo', fixedMono !== mono && streams(fixedMono).some((s) => s.codec_type === 'audio' && Number(s.channels) === 2), fixedMono)
check('a stereo source is used as it is', (await Studio.prototype.continueSource.call(self, stereo)) === stereo)
const again = fs.statSync(fixedMono).mtimeMs
await Studio.prototype.continueSource.call(self, mono)
check('the same source twice reuses its copy', fs.statSync(fixedMono).mtimeMs === again)
check('a file ffmpeg can’t read is left as it was', (await Studio.prototype.continueSource.call(self, path.join(tmp, 'missing.mp4'))) === path.join(tmp, 'missing.mp4'))
const studioSrc = fs.readFileSync(new URL('../src/service/studio.js', import.meta.url), 'utf8')
check('only a Continue shot’s source video is changed', /request\.mode === 'continue' && m\.kind === 'video' && local && fs\.existsSync\(local\)\) local = await this\.continueSource\(local\)/.test(studioSrc))

// ---------- 1. Finish while it hunts ----------
const hunt = { id: 'hunt', kind: 'previews', status: 'running', promptId: 'p1', plan: { resolved: { previews: 3, seeds: [11, 12, 13] } }, outputs: [] }
const vid = (name) => ({ gifs: [{ filename: `${name}-audio.mp4`, subfolder: 'H3/hunt', type: 'output', fullpath: `F:/out/H3/hunt/${name}-audio.mp4` }] })
const runningSelf = {
  getJob: () => hunt,
  comfy: { history: async () => ({}), queue: async () => ({ queue_running: [[0, 'p1']], queue_pending: [] }), viewUrl: (f) => `http://127.0.0.1:8188/view?filename=${f.filename}` },
  progress: new Map([['p1', { value: 3, max: 8 }]]),
  partial: new Map(),
  collectOutputs: Studio.prototype.collectOutputs,
  fileFromPath: Studio.prototype.fileFromPath,
  publicJob: Studio.prototype.publicJob
}
let r = await Studio.prototype.refreshJob.call(runningSelf, 'hunt')
check('a hunt with no take saved yet shows none', r.status === 'running' && r.outputs.length === 0)
runningSelf.partial.set('p1', { 42: vid('take1'), 999: { text: ['not a take'] } })
r = await Studio.prototype.refreshJob.call(runningSelf, 'hunt')
check('take 1 shows as soon as it is saved, while the hunt runs', r.status === 'running' && r.outputs.length === 1 && r.outputs[0].candidate === 1 && r.outputs[0].seed === 11 && /take1-audio/.test(r.outputs[0].path), JSON.stringify(r.outputs))
runningSelf.partial.set('p1', { ...runningSelf.partial.get('p1'), 118: vid('take2') })
r = await Studio.prototype.refreshJob.call(runningSelf, 'hunt')
check('then take 2', r.outputs.map((o) => o.candidate).join() === '1,2')
check('the takes shown so far are not written to the job file', hunt.outputs.length === 0)
check('a finish job (not a hunt) never gets takes from this', (() => {
  const src = studioSrc.match(/const partial = job\.kind === 'previews' && this\.partial\.get\(job\.promptId\)/)
  return !!src
})())
check('ComfyUI’s per-node "executed" messages fill it', /msg\.type === 'executed' && d\.prompt_id && d\.node && d\.output\) this\.partial\.set/.test(studioSrc))
check('and a settled job lets them go', /job\.outputs = this\.collectOutputs\(job, h\.outputs \|\| \{\}\)\n\s+this\.partial\.delete\(job\.promptId\)/.test(studioSrc.replace(/\r\n/g, '\n')))
const main = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
check('the window is told when a take is saved', /msg\.type === 'executed' \|\|/.test(main))

// stopRest: the hunt is stopped before the finish is planned
const order = []
const finishSelf = (status) => ({
  getJob: () => ({ ...hunt, status }),
  cancelJob: async (id) => order.push(`cancel ${id}`),
  capabilities: async () => {
    order.push('finish')
    throw new Error('stop here')
  }
})
await Studio.prototype.finishCandidate.call(finishSelf('running'), { jobId: 'hunt', candidate: 1, stopRest: true }).catch(() => {})
check('Stop them now: the hunt stops first, then the finish', order.join(' > ') === 'cancel hunt > finish', order.join(' > '))
order.length = 0
await Studio.prototype.finishCandidate.call(finishSelf('running'), { jobId: 'hunt', candidate: 1 }).catch(() => {})
check('Let them finish: the hunt goes on', order.join(' > ') === 'finish', order.join(' > '))
order.length = 0
await Studio.prototype.finishCandidate.call(finishSelf('success'), { jobId: 'hunt', candidate: 1, stopRest: true }).catch(() => {})
check('a hunt already done is never cancelled', order.join(' > ') === 'finish', order.join(' > '))

const shot = fs.readFileSync(new URL('../src/renderer/src/components/Shot.jsx', import.meta.url), 'utf8')
check('the finish asks about the other takes only while a hunt of more than one take runs', /const hunting = !DONE\.includes\(job\.status\) && \(job\.plan\.resolved\?\.previews \|\| 1\) > 1/.test(shot) && shot.includes('Let them finish') && shot.includes('Stop them now'))
check('Stop them now sends stopRest', shot.includes('...(hunting && stopRest ? { stopRest: true } : {})'))
const mcp = fs.readFileSync(new URL('../src/mcp/server.js', import.meta.url), 'utf8')
check('agents can stop the rest too', /stopRest: z\.boolean\(\)\.optional\(\)/.test(mcp))

// ---------- 3. Continue's own steps ----------
const { applySpeed, speedOf, CONTINUE_STEPS } = await import('../src/service/speed.js')
const { planPreviews } = await import('../src/service/plan.js')
check('Continue’s default is 6 steps', CONTINUE_STEPS === 6)
check('an 8-step preset gives a Continue 6', applySpeed({ mode: 'continue', prompt: 'x' }, 'quality').steps === 6 && applySpeed({ mode: 'continue', prompt: 'x', speed: 'balanced' }).steps === 6)
check('a 4-step preset stays at 4', applySpeed({ mode: 'continue', prompt: 'x', speed: 'fast' }).steps === 4)
check('other shots keep the preset’s 8', applySpeed({ mode: 'text', prompt: 'x' }, 'quality').steps === 8)
check('steps set by hand are never changed', applySpeed({ mode: 'continue', prompt: 'x', steps: 8 }, 'quality').steps === 8)
const cplan = (extra) => planPreviews({ mode: 'continue', prompt: 'He walks on.', character: 'none', overlapFrames: 22, media: [{ kind: 'video', file: 'a.mp4' }], ...extra }, [])
check('a Continue plan with no steps samples 6', cplan({}).values['503'] === 6, JSON.stringify(cplan({}).values['503']))
check('a Continue plan with steps 8 samples 8 (a sequence’s own steps)', cplan({ steps: 8 }).values['503'] === 8)
check('a text shot’s default stays 8', planPreviews({ mode: 'text', prompt: 'x', character: 'none' }, []).values['503'] === 8)
check('Create reads a Continue form at 6 steps as its preset, not Custom', speedOf({ megapixels: 0.4, steps: 6, previews: 3, continue: true }) === 'quality' && speedOf({ megapixels: 0.4, steps: 6, previews: 3 }) === null)
const create = fs.readFileSync(new URL('../src/renderer/src/components/Create.jsx', import.meta.url), 'utf8')
check('picking Continue in Create moves Standard 8 to 6, and back on leaving', create.includes("mode === 'continue' && f.mode !== 'continue' && f.steps === 8 ? { steps: CONTINUE_STEPS }") && create.includes("f.mode === 'continue' && f.steps === CONTINUE_STEPS ? { steps: 8 }") && create.includes('set({ ...withModeSteps(form, mode), mode, media: [] })'))
check('Create’s Quality shows a Continue choice only in Continue', create.includes("[CONTINUE_STEPS, 'Continue',") && create.includes('qualityFor(form.mode).map'))

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
