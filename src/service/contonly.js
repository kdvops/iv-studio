// Continuation only (Seed Hunter v3.6's "continuation only" output): the new part of a continued video, with the
// overlap cut, so many continuations can be laid end to end in an editor after the full source without re-encoding a
// video that grows with every part.
//
// A continued finish is the source minus the overlap, then the take, which opens on the overlap frames it was
// anchored to (template nodes 613 + 28 / 40). So the new part is the final's last (take frames - overlap) frames:
// cut by time, which also holds for a DLSS 5 final at another frame rate.
import fs from 'node:fs'
import path from 'node:path'

export const H3_FPS = 24

// Seconds of new picture in a continued take: its frames (overlap included) less the overlap.
export function newPartSeconds({ frames, overlap, fps = H3_FPS }) {
  const f = Number(frames)
  const o = Number(overlap)
  if (!(f > 0) || !(o >= 0) || f <= o) return 0
  return (f - o) / fps
}

// Where the cut starts in the final (seconds), rounded to the final's own frames; null when there is nothing before
// it (not a continued video, or a final no longer than its new part).
export function newPartStart({ duration, seconds, fps = H3_FPS }) {
  const d = Number(duration)
  if (!(d > 0) || !(seconds > 0)) return null
  const at = Math.round((d - seconds) * fps) / fps
  return at > 0.5 / fps ? at : null
}

// A file next to the final: <name>_new.mp4, never over one already there.
export function newPartPath(file) {
  const dir = path.dirname(file)
  const stem = path.basename(file).replace(/\.[^.]+$/, '')
  for (let i = 1; ; i++) {
    const p = path.join(dir, `${stem}_new${i > 1 ? `-${i}` : ''}.mp4`)
    if (!fs.existsSync(p)) return p
  }
}

// ffmpeg arguments for the cut: an exact seek (decoding up to it), the picture re-encoded as the template saves it
// (H.264, CRF 17, yuv420p) and the sound as AAC, when there is sound.
export function newPartArgs({ file, out, start }) {
  return ['-v', 'error', '-y', '-i', file, '-ss', String(start), '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]
}
