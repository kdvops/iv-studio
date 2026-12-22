// Finals (GitHub #86, the overnight list): what "Run again tonight" and "Finish tonight" put in the queue's Finals.
// The list itself is the queue (queue.js, list 'finals'); its rules and words are in queuemath.js.
import { SPEEDS, isSpeed } from './speed.js'

// What a run keeps when it goes again tonight: everything it was asked, except its size, steps and takes, which come
// from the final-quality preset. The same seed, so the takes start from the same noise as the drafts.
const KEEPS = ['aspect', 'seconds', 'sampler', 'scheduler', 'overlapFrames', 'refmods', 'retention', 'extraLoras', 'photoSize', 'continueFull', 'secondPass', 'writtenBy', 'textEncoder', 'vae', 'keyframes', 'seed']
export const RERUN_SPEED = 'quality'

// The request that runs an H3 hunt again at a higher quality: its words, pictures, clips and voice line as asked (the
// files on this PC), its character and seed, in the same shot (projectId), with the preset's size, steps and takes
// written out (so a saved smaller first-render size doesn't shrink it). Null for anything but an H3 hunt that kept
// what it was asked (a paid model's run, LTX, an old run).
export function rerunRequest(job, speed = RERUN_SPEED) {
  const q = job?.plan?.request
  const a = job?.plan?.asked
  if (job?.kind !== 'previews' || !q || !a) return null
  if (job.plan.engine) return null
  const s = SPEEDS[isSpeed(speed) ? speed : RERUN_SPEED]
  const media = (a.media || []).map((m) => ({ kind: m.kind, file: m.file, ...(m.softMouth ? { softMouth: true } : {}) }))
  return {
    ...Object.fromEntries(KEEPS.filter((k) => q[k] !== undefined && q[k] !== null).map((k) => [k, q[k]])),
    prompt: a.prompt ?? q.prompt,
    mode: a.mode || q.mode,
    character: a.character ?? q.character ?? 'none',
    ...(a.with?.length ? { with: a.with } : {}),
    media,
    voiceLine: a.voiceLine || null,
    projectId: job.projectId,
    speed: isSpeed(speed) ? speed : RERUN_SPEED,
    megapixels: s.previewMp,
    steps: s.steps,
    previews: q.mode === 'continue' ? 1 : s.previews
  }
}

// Why a run can't go again tonight, in plain words, or null when it can
export function rerunBlock(job) {
  if (!job || job.kind !== 'previews') return 'Only a run of takes can go again tonight.'
  if (job.plan?.engine) return 'Only MiniMax H3 runs can go again tonight. Finish a take you like with Finish tonight instead.'
  if (!job.plan?.asked) return 'This run was made before IV Studio kept what a run was asked for: make it again from Create.'
  if (job.status !== 'success') return 'Let this run finish first.'
  return null
}

// A final's name in the tray: the run's name, and which take
export function finalLabel(job, { candidate = null, again = false } = {}) {
  const name = String(job?.name || 'A shot').replace(/_[a-z0-9]{6,}_r\d+$/i, '').replace(/[_-]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()) || 'A shot'
  return again ? `${name} · again` : `${name} · take ${candidate || 1}`
}
