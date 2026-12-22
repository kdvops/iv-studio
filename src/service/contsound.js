// A Continue shot's source video, made safe for H3's sound join (Seed Hunter v3.6: "a mono source breaks the merge").
// H3's media loader hands a source with no sound back as nothing, and the graph then trims that nothing for the
// overlap (TrimAudioDuration) and the continued video: the render fails. A mono source is made stereo here too, so
// the overlap guide and the join always see two channels (H3's own takes are 32 kHz stereo; the rate is left alone,
// ComfyUI's AudioConcat matches rates itself). The picture is copied as it is (no re-encode); only the sound is made.
import path from 'node:path'

export const SILENCE_RATE = 48000

// What the source needs: null (fine as it is), 'silence' (no sound: add silence as long as it) or 'stereo' (one
// channel: make it two). info: probe() with audioChannels.
export function soundFix(info) {
  if (!info || info.kind !== 'video') return null
  if (!info.hasAudio) return 'silence'
  if (info.audioChannels === 1) return 'stereo'
  return null
}

// Where the fixed copy goes: next to IV Studio's other prepared media, named for the source and the fix.
export function soundFixPath(dir, file, fix) {
  const stem = path.basename(file).replace(/\.[^.]+$/, '')
  return path.join(dir, `${stem}_${fix === 'silence' ? 'silent' : 'stereo'}.mp4`)
}

// ffmpeg arguments for the copy: the picture copied, the sound silence (as long as the picture) or the source's own
// sound in two channels.
export function soundFixArgs({ file, out, fix }) {
  const sound = fix === 'silence' ? ['-f', 'lavfi', '-i', `anullsrc=r=${SILENCE_RATE}:cl=stereo`, '-map', '0:v:0', '-map', '1:a:0', '-shortest'] : ['-map', '0:v:0', '-map', '0:a:0']
  return ['-v', 'error', '-y', '-i', file, ...sound, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', out]
}
