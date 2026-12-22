// Sound for a stretch of an edit (issue #60): right-click a clip in Edit, pick a stretch of it (1 to 30 s; the issue's
// 5 to 15 s fits inside), describe its sound effects, its ambience or both, and Stable Audio 3 makes it on this PC's ComfyUI
// (sounds.js). When it's done it lands on an audio track at that spot, cut to that length; the clip's own sound is
// never touched. Plain functions here so tests can check them without Electron.
//
//   stretchAround(clip, at)       the stretch the dialog opens with: 5 s around where the person clicked, from the clip
//   checkStretch(from, to)        the stretch as numbers, or an error a person can read
//   stretchName({ kind, words, from }) what the sound is called on the timeline: "Ambience: rain on a roof (at 12.0 s)"
//   soundWordsFromPrompt(prompt)  what a render's own prompt says it sounds like, to start the form from
//   promptForMedia(items, media)  the prompt of the IV Studio render a clip's file came from (studio.library items)
//   freeAudioTrack(edit, from, to) the first audio track with nothing on it there (A2 and up first, then A1, else a new one)
//   placeSound(edit, media, place) the clip that puts a finished sound there
//   soundForStretch(deps, opts)   asks the sound engine for it, made to the stretch's length
//   landPlaced({ sounds, edits }, id) puts a finished sound on its edit once (the window's main process and the MCP server)

import { clipEnd, tracksOf, nextTrackId } from './timeline.js'
import { sections } from './lint.js'

export const STRETCH = { min: 1, max: 30, start: 5 }
export const STRETCH_KINDS = ['sfx', 'ambience', 'both']
export const STRETCH_KIND_WORDS = { sfx: 'Sound effects', ambience: 'Ambience', both: 'Effects and ambience' }

const r2 = (n) => Math.round(n * 100) / 100

// 5 s around the click, inside the clip (all of a shorter clip)
export function stretchAround(clip, at) {
  const start = clip.start
  const end = clipEnd(clip)
  const len = Math.min(STRETCH.start, end - start)
  const from = Math.max(start, Math.min(at - len / 2, end - len))
  return { from: r2(from), to: r2(from + len) }
}

export function checkStretch(from, to) {
  const a = Number(from)
  const b = Number(to)
  if (from === '' || to === '' || from == null || to == null || !Number.isFinite(a) || !Number.isFinite(b) || a < 0) throw new Error('Give the stretch as two times in seconds.')
  const len = r2(b - a)
  if (len < STRETCH.min) throw new Error(`The stretch needs to be at least ${STRETCH.min} s. This one is ${Math.max(0, len)} s.`)
  if (len > STRETCH.max) throw new Error(`A stretch can be up to ${STRETCH.max} s. This one is ${len} s. Make a longer sound on the Sounds page.`)
  return { from: r2(a), to: r2(b), length: len }
}

// The name the timeline shows on the clip and the Sounds page lists it under, so it reads as what it is
export function stretchName({ kind = 'sfx', words = '', from = 0 } = {}) {
  const short = String(words).replace(/\s+/g, ' ').trim().split(/[.;\n]/)[0].replace(/,\s*$/, '').slice(0, 40).trim()
  return `${STRETCH_KIND_WORDS[kind] || STRETCH_KIND_WORDS.sfx}${short ? `: ${short.charAt(0).toLowerCase() + short.slice(1)}` : ''} (at ${Number(from).toFixed(1)} s)`
}

// An H3 prompt's overall_soundscape is already a sound description (ambience and action sounds, no music or
// dialogue), so it fills the description as it is. A prompt without one (Seedance, MAGI-2, an old render) gives a
// few words about what happens instead, for the person's writer to turn into a sound ("Write it for me").
const NA = /^n\/?a\.?$/i
const tidy = (t) =>
  String(t || '')
    .replace(/<d>[\s\S]*?<\/d>/gi, '') // spoken lines are the clip's own sound, not an effect
    .replace(/\[Shot \d+\]/gi, '')
    .replace(/<(Picture|Video|Audio) \d+>/gi, 'it')
    .replace(/\{char\}/gi, 'the character')
    .replace(/^.*(?:target video|reference pictures align).*$/gim, '') // the alignment lines of frames and references
    .replace(/\s+/g, ' ')
    .trim()
export function soundWordsFromPrompt(prompt) {
  const text = String(prompt || '')
  if (!text.trim()) return null
  const s = sections(text)
  const scape = tidy(s.overall_soundscape)
  if (scape && !NA.test(scape)) return { description: scape, from: 'soundscape' }
  const body = tidy(s.integrated_multimodal_description || s.detailed_description || s._head)
  if (!body) return null
  const idea = body.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 240).trim()
  return idea ? { idea, from: 'prompt' } : null
}

// Windows paths compare without case and either slash
const samePath = (a, b) => !!a && !!b && String(a).replace(/\\/g, '/').toLowerCase() === String(b).replace(/\\/g, '/').toLowerCase()
// A clip's file, or the file an effect, reframe or cut-out was made from (its media's source.from)
export function promptForMedia(items, media) {
  for (const f of [media?.path, media?.source?.from]) {
    const hit = f && (items || []).find((i) => i.prompt && samePath(i.file?.path, f))
    if (hit) return hit.prompt
  }
  return null
}

const overlaps = (c, from, to) => c.start < to - 1e-3 && clipEnd(c) > from + 1e-3

export function freeAudioTrack(edit, from, to) {
  const tracks = tracksOf(edit)
  const audio = tracks.filter((t) => t.kind === 'audio').sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
  // A1 usually holds the song or the lines, so sounds go on A2 and up first
  const order = [...audio.filter((t) => t.id !== 'A1'), ...audio.filter((t) => t.id === 'A1')]
  const free = order.find((t) => !t.locked && !(edit.clips || []).some((c) => c.track === t.id && overlaps(c, from, to)))
  return free ? free.id : nextTrackId(tracks, 'audio')
}

// place: { at, length, soundId }. An ambience fades in and out; an effect starts on the frame; both together fade in
// a little, so an effect right at the start still lands.
const FADES = { sfx: [0, 0.05], ambience: [0.5, 0.5], both: [0.2, 0.5] }
export function placeSound(edit, media, { at, length, soundId, kind = 'sfx' }) {
  const len = Math.min(length, media.duration || length)
  const track = freeAudioTrack(edit, at, at + len)
  const [fadeIn, fadeOut] = FADES[kind] || FADES.sfx
  const clip = { id: `snd${soundId}`, track, media: media.id, start: r2(at), in: 0, out: r2(len), fadeIn, fadeOut, volume: 1, muted: false }
  return { clip, clips: [...(edit.clips || []).filter((c) => c.id !== clip.id), clip] }
}

// The sound for a stretch, asked of the sound engine (sounds.js create) as one take the stretch's length, with where
// it lands kept on its record. kind both is one sound with the place's bed and what happens over it, kept as an
// ambience on the Sounds page. release: frees the voice engine's GPU first, where there is one (the window, the MCP).
export async function soundForStretch({ sounds, edits, release }, { editId, from, to, description, kind = 'sfx', name, seed } = {}) {
  if (!STRETCH_KINDS.includes(kind)) throw new Error('Pick sound effects, ambience or both.')
  edits.get(editId)
  const { from: at, length } = checkStretch(from, to)
  const title = stretchName({ kind, words: String(name || '').trim() || description, from: at })
  await release?.()
  return sounds.create({ description, kind: kind === 'both' ? 'ambience' : kind, seconds: length, takes: 1, seed, name: title, place: { editId, at, length, kind } })
}

// A finished sound onto the edit it was asked for, once: { sound, clip?, media? }. A sound that stopped notes why
// on its record. The IV Studio window watches its own (main/index.js); the MCP server lands them from get_sound.
export async function landPlaced({ sounds, edits }, id) {
  const s = await sounds.get(id)
  if (!s.place || s.place.landed || s.place.error) return { sound: s }
  if (['error', 'cancelled'].includes(s.status)) return { sound: sounds.setPlace(id, { error: s.error || 'It stopped.' }) }
  const f = s.files?.[0]
  if (s.status !== 'success' || !f) return { sound: s }
  try {
    const e = edits.get(s.place.editId)
    const media = { ...(await edits.addMedia(f.file, { type: 'sound', label: s.name, soundId: s.id })), name: s.name, label: s.name }
    const { clip, clips } = placeSound(e, media, { ...s.place, soundId: s.id, kind: s.place.kind || s.kind })
    edits.save(e.id, { media: { ...e.media, [media.id]: media }, clips })
    return { sound: sounds.setPlace(id, { landed: clip.id, track: clip.track }), clip, media }
  } catch (err) {
    return { sound: sounds.setPlace(id, { error: err.message }) }
  }
}
