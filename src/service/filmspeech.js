// Spoken lines in Film it (GitHub #120 and #121, from Eriktesla's Whisper measurements on a Dutch film):
//   pace       H3 speaks fast, 3.4 to 4.3 words a second even for calm lines, so a line needs about 1 second per
//              3.5 words plus about 1 second. Time left over gets filled with the line said again or made-up words.
//   fit        a shot with a recorded line is fitted toward the line's length (it used to only grow), unless the
//              person set its length or something visible fills the rest; a shot more than about 2 s longer than
//              its line with nothing to see gets a warning
//   padding    a locked recording is padded with quiet room tone to near the end of the shot, which stopped H3
//              saying a short line again in the reporter's test
//   line mode  how a line is used: "locked" (the recording is locked into the sound from 0 s, as before) or
//              "sample" (the speaker's voice sample goes in as <Audio N>, the voice-timbre reference, the line stays
//              in the prompt, nothing is locked and the finish keeps the take's own sound)
//   language   a line whose <d>[Language] differs from the voice sample's language gets a warning (a Dutch sample
//              with an English line gave a garbled false start)
// The pure parts are tested in test/film-speech.mjs; productions.js does the filming.

export const H3_PACE = 3.5 // words a second
export const LINE_LEAD = 1 // seconds a line needs beyond its words
export const MIN_SHOT_SECONDS = 3
export const SPARE_WARN = 2.5 // seconds past the line's own length before a shot with nothing to see is warned about
export const LINE_MODES = ['locked', 'sample']
export const SAMPLE_SECONDS = { min: 5, max: 15 }

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
export const countWords = (line) => String(line || '').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
// How long H3 takes to say a line, in seconds (its words at H3's pace)
export const lineSeconds = (line) => +(countWords(line) / H3_PACE).toFixed(2)
// The shot length a line needs: its words at H3's pace plus about a second, at least MIN_SHOT_SECONDS
export const lineNeed = (line) => (countWords(line) ? clamp(Math.ceil(lineSeconds(line) + LINE_LEAD), MIN_SHOT_SECONDS, 15) : null)
// How long the shot's line runs: its recording's length, else H3's pace
export const spokenLength = (sh) => (sh?.voiceLine?.duration > 0 ? +Number(sh.voiceLine.duration).toFixed(2) : sh?.line ? lineSeconds(sh.line) : 0)

// Something visible fills the shot besides the talking: a sentence of its action that isn't about speaking ("A
// hologram map appears over the table."). The reporter's clean shots were the ones where something happened around
// the line.
const TALK = /\b(?:say|says|said|saying|ask|asks|asked|tell|tells|told|talk|talks|speak|speaks|reply|replies|answer|answers|whisper|whispers|shout|shouts|call|calls|mutter|mutters|line|words?)\b|["“”]/i
export function visibleFill(sh) {
  const parts = String(sh?.action || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 3)
  return parts.some((s) => !TALK.test(s))
}

// The seconds a film shot is filmed at. A shot with a recorded line is never shorter than the recording plus half a
// second; it is fitted toward the line (its length plus a second, at least 3 s) unless the person set its length
// themselves (secondsBy 'person') or something visible fills the rest, which keep the shot's own length.
export function fitSeconds(sh) {
  const s = clamp(Number(sh?.seconds) || 5, 1, 15)
  const d = Number(sh?.voiceLine?.duration)
  if (!(d > 0)) return s
  const least = Math.min(15, Math.ceil(d + 0.5))
  if (sh.secondsBy === 'person' || visibleFill(sh)) return Math.max(s, least)
  return Math.max(least, Math.min(s, clamp(Math.ceil(d + LINE_LEAD), MIN_SHOT_SECONDS, 15)))
}

// A warning for the shot (or null): more than about 2 s longer than its line with nothing visible to fill it.
export function lineFitWarning(sh, seconds = fitSeconds(sh)) {
  if (!sh?.line || visibleFill(sh)) return null
  const spoken = spokenLength(sh)
  const spare = seconds - spoken
  if (!(spoken > 0) || spare <= SPARE_WARN) return null
  return `This shot is ${seconds} s and its line takes about ${spoken.toFixed(1)} s. H3 fills spare time with extra words: shorten the shot to about ${Math.max(MIN_SHOT_SECONDS, Math.ceil(spoken + LINE_LEAD))} s, or add something that happens around the line.`
}

// How a shot's line is used: the shot's own choice, else the film's, else a locked recording (as before).
export const lineModeOf = (p, sh) => (LINE_MODES.includes(sh?.lineMode) ? sh.lineMode : LINE_MODES.includes(p?.settings?.lineMode) ? p.settings.lineMode : 'locked')

// Padding a locked recording: the length to pad it to (near the end of the shot), or null when it already nearly
// fills the shot. The reporter's 1 s line padded to 4.5 s in a 5 s shot was said once in both takes.
export function padTarget(duration, seconds) {
  const d = Number(duration)
  const target = +(Number(seconds) - 0.5).toFixed(2)
  if (!(d > 0) || !(target > 0) || d >= target - 0.3) return null
  return target
}
// ffmpeg arguments for the padded copy: the recording, then very quiet room tone (brown noise) to target seconds,
// mono 48 kHz like a recording the film keeps. Digital silence would lock a dead quiet into the shot's sound.
export function padArgs(file, out, target) {
  return ['-y', '-v', 'error', '-i', file, '-f', 'lavfi', '-i', `anoisesrc=color=brown:amplitude=0.0015:sample_rate=48000:duration=${target}`, '-filter_complex', `[0:a]aformat=sample_rates=48000:channel_layouts=mono,apad=whole_dur=${target}[v];[1:a]aformat=sample_rates=48000:channel_layouts=mono[n];[v][n]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`, '-map', '[a]', '-t', String(target), '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', out]
}

// ---------- language ----------
// Whisper's language codes and the names H3's <d>[Language] tags use, for the languages people film in most.
const LANGS = { en: 'english', nl: 'dutch', de: 'german', fr: 'french', es: 'spanish', it: 'italian', pt: 'portuguese', pl: 'polish', sv: 'swedish', da: 'danish', no: 'norwegian', fi: 'finnish', ja: 'japanese', zh: 'chinese', ko: 'korean', ru: 'russian', tr: 'turkish', ar: 'arabic', hi: 'hindi' }
const NAMES = Object.fromEntries(Object.entries(LANGS).map(([k, v]) => [v, k]))
// A language as a two-letter code ('Dutch', 'nl', 'nederlands' -> 'nl'), or null when unknown.
export function langCode(x) {
  const t = String(x || '').trim().toLowerCase()
  if (!t) return null
  if (LANGS[t]) return t
  if (NAMES[t]) return NAMES[t]
  if (t === 'nederlands' || t === 'flemish') return 'nl'
  if (t === 'deutsch') return 'de'
  return null
}
export const langName = (code) => (LANGS[code] ? LANGS[code][0].toUpperCase() + LANGS[code].slice(1) : code)
// The language a shot's prompt says its line is in: its first <d>[Language] tag.
export const lineLanguage = (prompt) => langCode(/<d>\s*\[([^\]]+)\]/.exec(String(prompt || ''))?.[1])
// A warning when the line and the voice sample are in different languages (both known), else null.
export function languageWarning(lineLang, sampleLang) {
  const a = langCode(lineLang)
  const b = langCode(sampleLang)
  if (!a || !b || a === b) return null
  return `The line is in ${langName(a)} but the voice sample is in ${langName(b)}. H3 can start with a garbled false start: use a sample in ${langName(a)}, or leave the sample off this shot and describe the voice in words.`
}

// The reference-mode words for a voice sample: <Audio n> named as the voice-timbre reference for who speaks, in the
// full-reference format withRoom writes (its subject definitions, summary and retention). The line itself stays in
// the shot's <d> tag, and nothing is locked.
export function withVoiceSample(prompt, { who = 'the speaker', n = 1 } = {}) {
  const tag = `<Audio ${n}>`
  let text = String(prompt || '')
  if (text.includes(`${tag} is the voice-timbre reference`)) return text
  const define = `${tag} is the voice-timbre reference for ${who} (S1): ${who} speaks the line in that voice.`
  const keep = `${tag}: reference - the voice timbre of ${who} only; the words come from the line in this prompt, said once.`
  text = /subject_definitions:\n/.test(text) ? text.replace(/subject_definitions:\n/, `subject_definitions:\n${define}\n`) : `subject_definitions:\n${define}\n\n${text}`
  text = text.replace(/(summary:\n\[)([^\]]*)\]/, (m, a, b) => (/audio reference/.test(b) ? m : `${a}${b} + audio reference]`))
  text = /retention_analysis:\n/.test(text) ? text.replace(/(retention_analysis:\n(?:.+\n)*)/, (m) => `${m}${keep}\n`) : text
  return text
}
