// The editor (agentic co-creating, phase 2, Matthew 2026-12-01): makes a builder's cut the way an editor would,
// from what the take reviewer found and the film's one music track, then watches its own export and fixes it.
//   trims        each shot to its usable part: the reviewer's clean stretch, or off a problem that runs to the
//                take's end (a head leaving the frame) or sits at its start; a shot with a spoken line is trimmed
//                only to a clean stretch, so no words are cut
//   the beat     each cut moves (shorter only, by up to a third of a second) onto the nearest beat of the music
//   the music    fitted to the cut's length: a longer song fades out over its last bar; a shorter one loops from a
//                bar line back to a part, on the bar, with a short crossfade on A1/A2, so the beat never skips
//   colour       every shot's brightness and colour strength brought toward the film's middle, so Seedance, MAGI-2
//                and H3 shots sit together (a grade on the clip, drawn by the export and the preview)
//   captions     a vertical commercial's line split into short timed captions that fit the frame
//   its own look exports the cut, checks it (decodes cleanly, no black gaps, every title fits) and has the person's
//                writer look at frames from each cut; trims or another take, up to twice, before the person sees it
// Nothing here films or spends. The pure parts are tested without ffmpeg (test/editor.mjs).
import { captionLines } from './captions.js'

export const EDITOR_ROUNDS = 2 // fix rounds after the editor's own look, before the person sees the cut
export const MIN_SHOT = 1.5 // seconds: no trim leaves a shot shorter
const BEAT_TOL = 0.35 // seconds a cut may move (earlier only) to land on a beat
const VISUAL = new Set(['identity', 'wardrobe', 'logo', 'anatomy', 'contact', 'space', 'order', 'other'])
const r3 = (v) => Math.round(v * 1000) / 1000
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// a reviewer's problem in a few words: its first sentence, no end stop, at most 80 letters
const brief = (t, kind) => {
  const s = (String(t || '').match(/^[^.!?]*/)?.[0] || '').trim()
  return s ? (s.length > 80 ? `${s.slice(0, 77).replace(/\s+\S*$/, '')}...` : s) : kind
}

// The part of a take to use, from its review (review.js): { in, out, why }. duration: the take's length.
//   A clean stretch the reviewer named wins. Otherwise (and only for a shot without a spoken line) a visual problem
//   that runs to the end is cut off at its start, and one at the very start is cut off at its end, as long as at
//   least MIN_SHOT (and 40% of the take) is left.
export function trimOf(review, duration, { spoken = false } = {}) {
  const whole = { in: 0, out: r3(duration), why: null }
  if (!review || !(duration > 0)) return whole
  const keep = Math.min(duration, Math.max(MIN_SHOT, duration * 0.4))
  const fix = review.fix || {}
  if (fix.kind === 'clean_stretch' && fix.to > fix.from) {
    const a = clamp(Number(fix.from) || 0, 0, duration)
    const b = clamp(Number(fix.to) || 0, 0, duration)
    if (b - a >= keep - 0.001) return { in: r3(a), out: r3(b), why: `the reviewer's clean stretch, ${a.toFixed(1)} to ${b.toFixed(1)} s` }
  }
  if (spoken) return whole
  let a = 0
  let b = duration
  const why = []
  const issues = (review.issues || []).filter((x) => VISUAL.has(x.kind) && x.to > x.from)
  // the earliest problem that runs to the end decides the tail
  const tail = issues.filter((x) => x.to >= duration - 0.4 && x.from > 0.4).sort((p, q) => p.from - q.from)[0]
  if (tail && tail.from - a >= keep) {
    b = tail.from
    why.push(`cut off from ${tail.from.toFixed(1)} s (${brief(tail.what, tail.kind)})`)
  }
  const head = issues.filter((x) => x.from <= 0.4 && x.to < b - 0.4).sort((p, q) => q.to - p.to)[0]
  if (head && b - head.to >= keep) {
    a = head.to
    why.push(`starts at ${head.to.toFixed(1)} s (${brief(head.what, head.kind)})`)
  }
  return { in: r3(a), out: r3(b), why: why.length ? why.join('; ') : null }
}

// A spoken shot cut to its line (GitHub #120): span is where the line is said in the take ({ start, end } from
// ranking.js lineSpan on its timed transcript). The shot ends pad seconds after the line's last word, and starts
// a little before the first one when the take runs in silent for longer than runIn; never under MIN_SHOT, and only
// trimmed, never longer than the take. Returns { in, out, why } or null (nothing worth trimming, or no span).
export const LINE_PAD = 0.35
export const LINE_RUN_IN = 1.5
export function trimToLine(span, duration, { pad = LINE_PAD, runIn = LINE_RUN_IN, from = 0, to = duration } = {}) {
  if (!span || !(duration > 0) || !(span.end > span.start)) return null
  let a = clamp(Number(from) || 0, 0, duration)
  let b = clamp(Number(to) || duration, a, duration)
  const why = []
  const end = Math.min(b, span.end + pad)
  if (end < b - 0.2 && end - a >= MIN_SHOT) {
    b = end
    why.push(`cut ${pad.toFixed(2).replace(/0$/, '')} s after the line`)
  }
  const lead = span.start - a
  if (lead > runIn) {
    const start = Math.max(a, span.start - 0.5)
    if (b - start >= MIN_SHOT) {
      a = start
      why.push(`starts just before the first word at ${span.start.toFixed(1)} s`)
    }
  }
  return why.length ? { in: r3(a), out: r3(b), why: why.join('; ') } : null
}

// The beat nearest t within [lo, hi], or null.
function nearest(beats, t, lo, hi) {
  let best = null
  for (const b of beats) if (b >= lo - 1e-6 && b <= hi + 1e-6 && (best == null || Math.abs(b - t) < Math.abs(best - t))) best = b
  return best
}

// Moves each cut onto a beat: segs [{ in, out, ... }] in cut order, beats on the timeline (s). A cut moves only
// earlier (the take is trimmed, never stretched past what was used), by up to tol, and never leaves a shot under
// minLen. A shot with a spoken line gives up at most 0.25 s. Returns the segs with out moved and onBeat set.
export function snapToBeats(segs, beats = [], { tol = BEAT_TOL, minLen = MIN_SHOT, lead = 0 } = {}) {
  let t = lead
  return segs.map((s) => {
    const len = s.out - s.in
    const end = t + len
    const lo = Math.max(t + Math.min(minLen, len), end - (s.spoken ? Math.min(0.25, tol) : tol))
    const b = beats.length ? nearest(beats, end, lo, end) : null
    const next = { ...s, onBeat: b != null }
    if (b != null) next.out = r3(s.in + (b - t))
    t += next.out - next.in
    return next
  })
}

// The song's beats from start to end of one stretch of it, placed on the timeline.
function beatsIn(beats, from, to, at) {
  return beats.filter((b) => b >= from - 1e-6 && b < to - 1e-6).map((b) => r3(at + (b - from)))
}

// The music fitted to a cut of `length` seconds. song: { duration, beats, bars, sections } (the song map).
// Returns { pieces: [{ track, start, in, out, fadeIn, fadeOut }], beats (on the timeline), looped (times it loops) }.
//   Longer than the cut: one piece, faded out over the last bar (up to 2 s). Shorter: it plays to its last bar line,
//   then carries on from the start of its second part (else its second bar) on the same beat, crossfaded on the
//   other music track, as often as the cut needs.
export function fitMusic(song, length, { xfade = 0.25 } = {}) {
  const D = Number(song?.duration) || 0
  if (!(D > 0) || !(length > 0)) return { pieces: [], beats: [], looped: 0 }
  const beats = song.beats || []
  const bars = (song.bars || []).filter((t) => t >= 0 && t < D)
  const bar = bars.length >= 2 ? bars[1] - bars[0] : 2
  const tailFade = (len) => r3(Math.max(0.3, Math.min(2, bar, len / 4)))
  if (D >= length - 0.01) {
    const out = r3(length)
    return { pieces: [{ track: 'A1', start: 0, in: 0, out, fadeIn: 0.3, fadeOut: tailFade(out) }], beats: beatsIn(beats, 0, out, 0), looped: 0 }
  }
  // where a pass ends (the last bar line with room for the crossfade) and where the next one picks up: the song's
  // second part, else its second bar, else its start, whichever still leaves a long loop (half the song or 4 s),
  // so a short song doesn't stutter one bar over and over
  const ends = bars.filter((t) => t <= D - xfade - 0.05)
  let cutAt = ends.at(-1)
  let resume = [song.sections?.[1]?.start, bars[1], 0].find((c) => c != null && cutAt != null && c < cutAt && cutAt - c >= Math.max(4, cutAt / 2)) ?? 0
  if (cutAt == null || cutAt - resume < 2) {
    // no usable bars: a plain loop from the start
    resume = 0
    cutAt = r3(D - xfade)
  }
  const pieces = []
  const timeline = []
  let t = 0
  let from = 0
  let k = 0
  while (t < length - 0.01 && k < 50) {
    const left = length - t
    const span = cutAt - from
    // the last pass may run on past the bar line into the song's own end
    const last = left <= D - from + 1e-6
    const out = last ? r3(from + left) : r3(Math.min(D, cutAt + xfade))
    pieces.push({ track: k % 2 ? 'A2' : 'A1', start: r3(t), in: r3(from), out, fadeIn: k ? xfade : 0.3, fadeOut: last ? tailFade(out - from) : xfade })
    timeline.push(...beatsIn(beats, from, last ? out : cutAt, t))
    if (last) break
    t += span
    from = resume
    k++
  }
  return { pieces, beats: timeline, looped: pieces.length - 1 }
}

// A grade for each shot from its picture: stats [{ y, sat } | null] (signalstats averages, 0-255). Each shot moves
// toward the film's middle (the median): brightness by up to 0.08, colour strength by 0.8x to 1.25x. Small
// differences are left alone. Returns [{ brightness, saturation } | null].
export function colorGrades(stats) {
  const ok = stats.filter((s) => s && s.y > 0)
  if (ok.length < 2) return stats.map(() => null)
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b)
    const m = s.length >> 1
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
  }
  const ty = median(ok.map((s) => s.y))
  const ts = median(ok.map((s) => s.sat))
  return stats.map((s) => {
    if (!s || !(s.y > 0)) return null
    const brightness = r3(clamp((ty - s.y) / 255, -0.08, 0.08))
    const saturation = s.sat > 1 ? r3(clamp(ts / s.sat, 0.8, 1.25)) : 1
    return Math.abs(brightness) < 0.012 && Math.abs(saturation - 1) < 0.05 ? null : { brightness, saturation }
  })
}

// A spoken line as captions over a shot: short lines, timed by their words, each fitting the frame.
export function captionCues(line, start, length, { maxWords = 5 } = {}) {
  return captionLines(line, start, length, { maxWords, minSeconds: 0.7 })
}

// ---------- the editor's look at its own export ----------
export const WATCH_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['good', 'fix'] },
    notes: { type: 'array', items: { type: 'string' }, maxItems: 6 },
    fixes: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: { shot: { type: 'number' }, kind: { type: 'string', enum: ['trim_head', 'trim_tail', 'other_take'] }, seconds: { type: 'number' }, why: { type: 'string' } },
        required: ['shot', 'kind', 'seconds', 'why']
      }
    }
  },
  required: ['verdict', 'notes', 'fixes']
}

export const WATCH_SYSTEM = `You are the film's editor, watching your own cut before the director sees it. You see frames from the exported cut: around every cut, the last frame of the shot going out and the first of the shot coming in, and one frame from the middle of each shot. Answer with JSON only, in the shape you are given. Write in plain English, briefly.
- Look for: a shot that starts or ends on a bad frame (a head or face leaving the frame, a mangled hand, a door or prop changing shape, a blink, a blur), a cut that jumps badly (the same person in a different place, clothes or prop between shots in one scene), and words on screen that run off the frame or cover a face.
- Fix only with what an editor can do: trim_head or trim_tail of one shot (seconds: how much to take off, 0.2 to 1.5), or other_take (use that shot's next best take; seconds 0). Shots are numbered in cut order from 1. Never ask to film again.
- Don't fix what's fine: a cut that reads clearly is good even if it isn't perfect. The beat of the music already decides where cuts fall, so only move a cut for a real problem.
- notes: what you checked and found, one short line each, the way you'd tell the director ("Shot 2 ends as her head leaves the frame: trimmed 0.6 s").
- verdict good with no fixes when nothing needs changing.`

// The brief for the writer's look: which frame is which.
export function watchBrief({ shots, cuts, length, round, note = '' }) {
  // other_take only where there is one (a finished or paid take is the only one: Morning Kiln's first look asked
  // to swap the paid Seedance shot, 2026-12-01)
  const lines = shots.map((s, i) => `Shot ${i + 1}: ${s.label} (${s.seconds.toFixed(1)} s${s.trim ? `, ${s.trim}` : ''}${s.line ? `, says: "${s.line}"` : ''}; ${s.others ? 'another take can be used' : 'no other take'})`)
  const asked = note ? `\nThe director's note for this cut: "${note}". Follow it with trims or another take where you can. Your first note answers it: what you did, or why you couldn't.` : ''
  return `The cut is ${length.toFixed(1)} seconds, ${shots.length} shot${shots.length === 1 ? '' : 's'}${cuts.length ? `, cut at ${cuts.map((c) => `${c.toFixed(2)} s`).join(', ')}` : ''}. This is look ${round + 1}.${asked}\n${lines.join('\n')}`
}

// The writer's answer tidied: fixes kept to real shots and sane amounts.
// canSwap: per shot, whether another take can be used; a swap asked for one that can't is kept in skipped with why.
export function tidyWatch(data, shotCount, { canSwap = null } = {}) {
  const skipped = []
  const fixes = (data?.fixes || [])
    .map((f) => ({ shot: Math.round(Number(f.shot)), kind: f.kind, seconds: f.kind === 'other_take' ? 0 : +clamp(Number(f.seconds) || 0, 0, 1.5).toFixed(2), why: String(f.why || '').trim() }))
    .filter((f) => f.shot >= 1 && f.shot <= shotCount && ['trim_head', 'trim_tail', 'other_take'].includes(f.kind) && (f.kind === 'other_take' || f.seconds >= 0.1))
    .filter((f) => {
      if (f.kind !== 'other_take' || !canSwap || canSwap[f.shot - 1]) return true
      skipped.push(`Shot ${f.shot}: no other take to use (${f.why || 'asked for another take'})`)
      return false
    })
    .slice(0, 4)
  return { verdict: fixes.length ? 'fix' : 'good', notes: (data?.notes || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 6), fixes, skipped }
}

// A fix on one shot's part: { in, out } trimmed, never under MIN_SHOT. Returns the new part, or null (can't).
export function applyTrim(seg, fix) {
  const len = seg.out - seg.in
  const room = Math.max(0, len - MIN_SHOT)
  const s = Math.min(fix.seconds, room)
  if (s < 0.05) return null
  return fix.kind === 'trim_head' ? { ...seg, in: r3(seg.in + s) } : { ...seg, out: r3(seg.out - s) }
}

// What the frames are: around each cut and the middle of each shot. Returns [{ at, label }] (timeline seconds).
export function watchFrames(segs, { lead = 0, endCard = 0 } = {}) {
  const frames = []
  let t = lead
  segs.forEach((s, i) => {
    const len = s.out - s.in
    frames.push({ at: r3(t + len / 2), label: `shot ${i + 1}, middle` })
    if (i < segs.length - 1 || endCard) {
      frames.push({ at: r3(Math.max(t, t + len - 0.08)), label: `shot ${i + 1}, last frame` })
      frames.push({ at: r3(t + len + 0.08), label: i < segs.length - 1 ? `shot ${i + 2}, first frame` : 'end card, first frame' })
    } else {
      // the film's last frame, so the editor can judge how it ends ("end on her smile", 2026-11-30)
      frames.push({ at: r3(Math.max(t, t + len - 0.08)), label: `shot ${i + 1}, the film's last frame` })
    }
    t += len
  })
  return frames
}

// The machine checks on an export: ffmpeg's errors, and black stretches (YAVG under 16 for 0.3 s or more) inside
// the shots. ys: [{ t, y }] sampled through the film.
export function blackStretches(ys, { from = 0.15, to = Infinity, min = 0.3 } = {}) {
  const out = []
  let start = null
  let prev = null
  for (const s of ys) {
    const dark = s.y < 16 && s.t >= from && s.t <= to
    if (dark && start == null) start = s.t
    if (!dark && start != null) {
      if (prev.t - start >= min - 1e-6) out.push({ from: r3(start), to: r3(prev.t) })
      start = null
    }
    prev = s
  }
  if (start != null && prev && prev.t - start >= min - 1e-6) out.push({ from: r3(start), to: r3(prev.t) })
  return out
}
