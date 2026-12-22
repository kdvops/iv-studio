// Spoken lines in Film it (GitHub #120 and #121, Eriktesla's Whisper measurements: H3 speaks 3.4 to 4.3 words a
// second, and seconds left empty around a short line get filled with the line said again or made-up words).
//   #120: the shot rules use H3's real pace; a shot with a recorded line is fitted toward it; a shot much longer than
//         its line with nothing to see is warned about; film prompts carry the short speech rule; a take that says
//         the line twice or adds words after it is marked and scored down; the cut ends a spoken shot just after its
//         line ("Cut after the line" too).
//   #121: a made-up role takes a voice sample or a Voices library voice; "Voice sample as reference" sends the
//         sample as <Audio 1> in References mode with nothing locked and the take's own sound kept; a locked
//         recording is padded with quiet to near the end of the shot; a line in another language than the sample
//         is warned about.
// No GPU, no ComfyUI, no Whisper: stand-ins for the studio, voices and edits. The padding is also run once for
// real with the bundled ffmpeg when it is there (a second of local CPU).
//   node test/film-speech.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fitSeconds, languageWarning, lineFitWarning, lineLanguage, lineModeOf, lineNeed, lineSeconds, padArgs, padTarget, visibleFill, withVoiceSample } from '../src/service/filmspeech.js'
import { heardScore, lineMatch, linePenalty, lineProblem, lineSpan, timedWords } from '../src/service/ranking.js'
import { LINE_PAD, MIN_SHOT, trimToLine } from '../src/service/editor.js'
import { FILM_SPEECH_RULE, systemPrompt } from '../src/service/prompter.js'
import { Productions, SHOT_RULES } from '../src/service/productions.js'
import { Reviewer } from '../src/service/review.js'
import { isProblem } from '../src/service/dailies.js'
import { planFinish, planPreviews } from '../src/service/plan.js'
import { buildPrompt, checkPrompt } from '../src/service/graph.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok  ', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.stack || err.message)
  }
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-film-speech-'))
const touch = (dir, name, body = 'x') => {
  const f = path.join(dir, name)
  fs.writeFileSync(f, body)
  return f
}

// ---------- #120 (1): H3's pace, fit to the line, the warning ----------
await ok('the shot rules use H3’s real pace: about 1 second per 3.5 words plus 1 second', () => {
  assert.match(SHOT_RULES, /1 second per 3\.5 words plus 1 second/)
  assert.doesNotMatch(SHOT_RULES, /2\.5 words/)
  assert.match(SHOT_RULES, /Spare seconds with nothing to see get filled/)
  // the reporter's Dutch line: 7 words, about 2 s at H3's pace, a 3 s shot
  assert.equal(lineSeconds('Ik heb het gevonden, kom snel kijken!'), 2)
  assert.equal(lineNeed('Ik heb het gevonden, kom snel kijken!'), 3)
  assert.equal(lineNeed('Nee.'), 3, 'never under 3 s')
  assert.equal(lineNeed(''), null)
  assert.equal(lineNeed('een twee drie vier vijf zes zeven acht negen tien elf twaalf dertien veertien vijftien zestien zeventien achttien negentien twintig eenentwintig'), 7)
})

await ok('a shot with a recorded line is fitted toward it, not only grown', () => {
  const talk = { action: 'Mara says it to him.', line: 'Ga weg.', voiceLine: { file: 'x.wav', duration: 1.0 } }
  assert.equal(fitSeconds({ ...talk, seconds: 8 }), 3, 'an 8 s shot for a 1 s line comes down to 3 s')
  assert.equal(fitSeconds({ ...talk, seconds: 2 }), 2, 'a shot already near the line keeps its length (at least the line plus half a second)')
  assert.equal(fitSeconds({ ...talk, seconds: 5, voiceLine: { file: 'x.wav', duration: 6.2 } }), 7, 'a longer recording still grows the shot')
  assert.equal(fitSeconds({ ...talk, seconds: 8, secondsBy: 'person' }), 8, 'a length the person set is kept')
  const busy = { ...talk, seconds: 8, action: 'Mara says it to him. A hologram map unfolds over the table between them.' }
  assert.ok(visibleFill(busy))
  assert.equal(fitSeconds(busy), 8, 'something visible fills the rest: kept')
  assert.equal(fitSeconds({ seconds: 6, line: 'Hallo.' }), 6, 'no recording: the shot as it is')
})

await ok('a shot more than about 2 s longer than its line with nothing to see gets a warning', () => {
  const talk = { action: 'Mara says it to him.', line: 'Ga weg.', seconds: 8, secondsBy: 'person', voiceLine: { file: 'x.wav', duration: 1.0 } }
  const w = lineFitWarning(talk)
  assert.match(w, /This shot is 8\s+s and its line takes about 1\.0\s+s/)
  assert.match(w, /shorten the shot to about 3\s+s/)
  assert.doesNotMatch(w, /\u2014/, 'no long dashes')
  assert.equal(lineFitWarning({ ...talk, action: 'Mara says it. Rain starts hammering the tin roof above them.' }), null, 'something to see: no warning')
  assert.equal(lineFitWarning({ ...talk, seconds: 3 }), null, 'a fitted shot: no warning')
  assert.equal(lineFitWarning({ action: 'Nobody talks.', seconds: 9 }), null, 'no line: no warning')
})

await ok('an unrecorded line is measured at H3’s pace for the warning', () => {
  const w = lineFitWarning({ action: 'He talks.', line: 'Wat doe jij hier?', seconds: 8 })
  assert.match(w, /its line takes about 1\.1\s+s/)
  assert.equal(lineFitWarning({ action: 'He talks.', line: 'Wat doe jij hier?', seconds: 3 }), null)
})

// ---------- #120 (2): the short speech rule in film prompts ----------
await ok('a film shot with a line gets the short form of the sequence speech rule', () => {
  const spoken = systemPrompt({ mode: 'text', seconds: 5, speech: true })
  assert.ok(spoken.includes(FILM_SPEECH_RULE))
  assert.match(FILM_SPEECH_RULE, /carries through the shot/)
  assert.match(FILM_SPEECH_RULE, /said once, word for word/)
  assert.ok(!systemPrompt({ mode: 'text', seconds: 5 }).includes(FILM_SPEECH_RULE), 'not without a line')
  const seq = systemPrompt({ mode: 'text', seconds: 5, sequence: true, speech: true })
  assert.ok(!seq.includes(FILM_SPEECH_RULE) && /talking carries through most of the shot/.test(seq), 'a sequence keeps its own full rule')
})

// ---------- #120 (3): line said twice, extra words after the line ----------
await ok('a take that says the line twice is marked and loses half its words score', () => {
  const m = lineMatch('Ga weg.', 'Ga weg. Ga weg.')
  assert.equal(m.twice, true)
  assert.equal(lineProblem(m), 'line said twice')
  assert.equal(linePenalty(m), 0.5)
  assert.equal(heardScore('Ga weg.', 'Ga weg. Ga weg.'), 0.5)
  assert.equal(heardScore('Ga weg.', 'Ga weg.'), 1)
  assert.ok(isProblem('line said twice') && isProblem('10 extra words after the line'), 'dailies lists them under Look at these first')
  const long = lineMatch('We vertrekken morgen vroeg naar de haven.', 'We vertrekken morgen vroeg naar de haven. We vertrekken morgen naar de haven.')
  assert.equal(long.twice, true, 'a long line said again with a word dropped still counts')
})

await ok('made-up words after the line are marked, with a real penalty that grows', () => {
  const m = lineMatch('We vertrekken morgen vroeg.', 'We vertrekken morgen vroeg. Ja, morgen vroeg, en dan gaan we naar huis toe.')
  assert.equal(m.twice, false)
  assert.equal(m.extra, 10)
  assert.equal(lineProblem(m), 'extra words after the line')
  assert.equal(heardScore('We vertrekken morgen vroeg.', 'We vertrekken morgen vroeg. Ja, morgen vroeg, en dan gaan we naar huis toe.'), 0.5)
  const few = lineMatch('We vertrekken morgen vroeg.', 'We vertrekken morgen vroeg, oké?')
  assert.equal(lineProblem(few), null, 'a word or two of slack is not a problem')
  assert.equal(linePenalty(lineMatch('We gaan.', 'We gaan nu echt meteen weg hier.')), 0.3, '5 extra words: 0.3')
  assert.equal(lineMatch('', 'anything'), null)
  // letters outside a to z are words too (an accented Dutch word used to vanish)
  assert.equal(heardScore('Één keer.', 'Één keer.'), 1)
})

await ok('the review marks a repeat or extra words even when the frames look fine, and never calls it usable', () => {
  const reviewer = new Reviewer({ studio: () => null })
  const data = { verdict: 'usable', works: ['the light'], issues: [], fix: { kind: 'revise_prompt', why: 'x' }, revised_prompt: '' }
  const prompt = 'integrated_multimodal_description: [Shot 1] Mara speaks. <d>[Dutch] Ga weg.</d>'
  const twice = reviewer.tidy(data, { prompt, req: { mode: 'text', seconds: 5 }, character: null, heard: 'Ga weg. Ga weg.' })
  assert.equal(twice.verdict, 'usable_with_fixes')
  assert.equal(twice.issues[0].kind, 'words')
  assert.match(twice.issues[0].what, /^Line said twice/)
  assert.equal(twice.issues[0].unmet, true)
  const extra = reviewer.tidy(data, { prompt, req: { mode: 'text', seconds: 5 }, character: null, heard: 'Ga weg. En kom nooit meer terug naar dit huis.' })
  assert.match(extra.issues[0].what, /^Extra words after the line: 8 words/)
  const clean = reviewer.tidy(data, { prompt, req: { mode: 'text', seconds: 5 }, character: null, heard: 'Ga weg.' })
  assert.equal(clean.verdict, 'usable')
  assert.equal(clean.issues.length, 0)
  const unheard = reviewer.tidy(data, { prompt, req: { mode: 'text', seconds: 5 }, character: null, heard: null })
  assert.equal(unheard.issues.length, 0, 'not heard: nothing guessed')
})

// ---------- #120 (4): the cut ends just after the line ----------
const segs = [
  { start: 0.4, end: 1.2, text: 'Ga weg.' },
  { start: 1.6, end: 4.6, text: 'Ga weg, en kom nooit meer terug.' }
]
await ok('timed words share their segment’s time, and the line is found in them', () => {
  const t = timedWords(segs)
  assert.equal(t.length, 9)
  assert.deepEqual(t[0], { word: 'ga', start: 0.4, end: 0.8 })
  const span = lineSpan(segs, 'Ga weg.')
  assert.deepEqual({ start: span.start, end: span.end, twice: span.twice }, { start: 0.4, end: 1.2, twice: true })
  assert.equal(lineSpan(segs, 'Iets heel anders gezegd.'), null, 'not heard: no span')
})

await ok('a spoken shot is cut a few tenths of a second after its last scripted word, never under the shortest shot', () => {
  const t = trimToLine({ start: 0.4, end: 2.0 }, 5)
  assert.deepEqual(t, { in: 0, out: +(2.0 + LINE_PAD).toFixed(3), why: 'cut 0.35 s after the line' })
  assert.equal(MIN_SHOT, 1.5)
  assert.equal(trimToLine({ start: 0.2, end: 0.6 }, 5), null, 'a cut that would leave under 1.5 s is not made')
})

await ok('a take that runs in silent starts just before the first word, and an already tight shot is left alone', () => {
  const t = trimToLine({ start: 2.6, end: 4.0 }, 5)
  assert.equal(t.in, 2.1)
  assert.equal(t.out, 4.35)
  assert.match(t.why, /starts just before the first word at 2\.6 s/)
  assert.equal(trimToLine({ start: 0.3, end: 4.8 }, 5), null, 'the line runs to the end: nothing to cut')
  assert.equal(trimToLine({ start: 2.6, end: 4.0 }, 5, { runIn: Infinity }).in, 0, 'Cut after the line keeps the start')
  assert.equal(trimToLine(null, 5), null)
  const inside = trimToLine({ start: 0.5, end: 2 }, 5, { from: 0, to: 3 })
  assert.equal(inside.out, 2.35, 'inside a part the reviewer already trimmed')
})

// ---------- #121 (3): a locked recording padded with quiet ----------
await ok('a locked recording is padded to half a second before the end of the shot', () => {
  assert.equal(padTarget(1.0, 5), 4.5, 'the reporter’s 1 s line in a 5 s shot')
  assert.equal(padTarget(4.3, 5), null, 'already near the end')
  assert.equal(padTarget(0, 5), null)
  const args = padArgs('in.wav', 'out.wav', 4.5)
  assert.ok(args.join(' ').includes('apad=whole_dur=4.5'))
  assert.ok(args.join(' ').includes('anoisesrc=color=brown'), 'quiet room tone, not dead digital silence')
  assert.deepEqual(args.slice(-1), ['out.wav'])
})

const ffmpeg = path.resolve('node_modules/ffmpeg-ffprobe-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
await ok('the padding runs for real with the bundled ffmpeg (skipped without it)', () => {
  if (!fs.existsSync(ffmpeg)) return console.log('      (no bundled ffmpeg here: skipped)')
  const dir = tmp()
  const src = path.join(dir, 'line.wav')
  spawnSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1', '-ac', '1', '-ar', '48000', src])
  const out = path.join(dir, 'line_pad.wav')
  const r = spawnSync(ffmpeg, padArgs(src, out, 4.5))
  assert.equal(r.status, 0, String(r.stderr))
  const probe = spawnSync(ffmpeg, ['-i', out, '-f', 'null', '-'], { encoding: 'utf8' })
  const d = /Duration: 00:00:(\d+\.\d+)/.exec(probe.stderr)?.[1]
  assert.ok(Math.abs(Number(d) - 4.5) < 0.05, `padded to ${d} s`)
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---------- #121 (2), (1), (4): the voice sample route, a made-up role's voice, the language check ----------
const filmWith = ({ lineMode, sample = true, voiceLine = null, seconds = 5, voices = null, edits = null, getJob = null } = {}) => {
  const dir = tmp()
  const sampleFile = touch(dir, 'mara-sample.wav')
  const studio = { characters: () => [], createProject: (name) => ({ id: 'proj1', name }), getProject: (pid) => ({ id: pid, name: 'x' }), listJobs: () => [], getJob: getJob || (() => null), facePicture: () => null }
  const films = new Productions({ dataDir: dir, studio: () => studio, voices: () => voices, edits })
  const p = films.create({ name: 'Haven', aspect: '16:9' })
  films.patch(p.id, (q) => {
    q.cast = [{ as: 'MARA', characterId: null, description: 'a woman in her forties', face: null, ...(sample ? { voice: { sample: sampleFile, name: 'mara.wav', language: 'nl', seconds: 9 } } : {}) }]
    q.scenes = [{ id: 's1', heading: 'INT. HAVEN - NIGHT', location: 'Haven', shots: [{ id: 'a', action: 'Mara says it to him.', characters: ['MARA'], speaker: 'MARA', line: 'Ga weg.', seconds, prompt: 'integrated_multimodal_description: [Shot 1] Mara speaks. <d>[Dutch] Ga weg.</d>', character: 'none', seed: 5, voiceLine }] }]
    if (lineMode) q.settings = { ...(q.settings || {}), lineMode }
  })
  return { dir, films, id: p.id, sampleFile }
}

await ok('"Voice sample as reference": the sample goes in as <Audio 1>, the line stays in the prompt, nothing is locked', async () => {
  const { dir, films, id, sampleFile } = filmWith({ lineMode: 'sample', voiceLine: { file: 'C:/x/line.wav', duration: 1 } })
  const { input, filmed } = await films.shotRequest(id, 'a', { fromSketch: false, room: false, previs: false })
  assert.equal(input.mode, 'reference')
  assert.equal(input.voiceLine, null, 'nothing locked')
  assert.deepEqual(input.media.at(-1), { kind: 'audio', file: sampleFile })
  assert.match(input.prompt, /<Audio 1> is the voice-timbre reference for Mara \(S1\)/)
  assert.match(input.prompt, /<Audio 1>: reference - the voice timbre of Mara only/)
  assert.match(input.prompt, /<d>\[Dutch\] Ga weg\.<\/d>/, 'the line stays in the prompt')
  assert.equal(filmed.lineMode, 'sample')
  assert.equal(films.needsLine(films.find(films.get(id), 'a').sh, true, films.get(id)), false, 'no line is said first')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a shot can choose for itself, and without a sample it films as before', async () => {
  const a = filmWith({ lineMode: 'sample', voiceLine: { file: 'C:/x/line.wav', duration: 4.6 } })
  a.films.editShot(a.id, 's1', 'a', { lineMode: 'locked' })
  assert.equal(lineModeOf(a.films.get(a.id), a.films.find(a.films.get(a.id), 'a').sh), 'locked')
  const locked = await a.films.shotRequest(a.id, 'a', { fromSketch: false, room: false, previs: false })
  assert.equal(locked.input.voiceLine, 'C:/x/line.wav')
  assert.ok(!locked.input.media?.some((m) => m.kind === 'audio'))
  a.films.editShot(a.id, 's1', 'a', { lineMode: null })
  assert.equal(a.films.find(a.films.get(a.id), 'a').sh.lineMode, undefined, 'null goes back to the film’s choice')
  fs.rmSync(a.dir, { recursive: true, force: true })
  const b = filmWith({ lineMode: 'sample', sample: false, voiceLine: { file: 'C:/x/line.wav', duration: 4.6 } })
  const plain = await b.films.shotRequest(b.id, 'a', { fromSketch: false, room: false, previs: false })
  assert.equal(plain.input.voiceLine, 'C:/x/line.wav', 'no sample: locked as before')
  assert.equal(b.films.speechOf(b.films.get(b.id), b.films.find(b.films.get(b.id), 'a').sh).noSample, true)
  fs.rmSync(b.dir, { recursive: true, force: true })
})

await ok('a locked recording goes out padded, and fitted to the line', async () => {
  const runs = []
  const edits = { ffmpeg: 'ffmpeg', run: async (args) => (runs.push(args), fs.writeFileSync(args.at(-1), 'padded')) }
  const { dir, films, id } = filmWith({ seconds: 8, edits })
  const line = touch(dir, 'line.wav')
  films.patch(id, (q) => (q.scenes[0].shots[0].voiceLine = { file: line, duration: 1.0 }))
  const { input, filmed } = await films.shotRequest(id, 'a', { fromSketch: false, room: false, previs: false })
  assert.equal(input.seconds, 3, 'an 8 s shot for a 1 s line films at 3 s')
  assert.equal(input.voiceLine, line.replace(/\.wav$/, '_pad2_5.wav'), 'padded to 2.5 s for a 3 s shot')
  assert.ok(runs[0].join(' ').includes('apad=whole_dur=2.5'))
  assert.equal(filmed.lineMode, 'locked')
  await films.shotRequest(id, 'a', { fromSketch: false, room: false, previs: false })
  assert.equal(runs.length, 1, 'the padded copy is made once')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('finishing a voice sample take keeps its own sound; a locked take keeps its recording', () => {
  const st = { previewsJob: 'j1' }
  const sampleTake = filmWith({ getJob: () => ({ plan: { request: { voiceLine: null } } }), voiceLine: { file: 'x.wav', duration: 1 } })
  const p1 = sampleTake.films.get(sampleTake.id)
  assert.equal(sampleTake.films.finishInput(p1, sampleTake.films.find(p1, 'a').sh, st, 1).audio, 'pass')
  fs.rmSync(sampleTake.dir, { recursive: true, force: true })
  const lockedTake = filmWith({ getJob: () => ({ plan: { request: { voiceLine: 'iv_studio/x.wav' } } }), voiceLine: { file: 'x.wav', duration: 1 } })
  const p2 = lockedTake.films.get(lockedTake.id)
  assert.equal(lockedTake.films.finishInput(p2, lockedTake.films.find(p2, 'a').sh, st, 1).audio, 'voice')
  fs.rmSync(lockedTake.dir, { recursive: true, force: true })
})

await ok('a made-up role keeps its voice when the cast is saved without it, and can take one from the Voices library', () => {
  const library = { get: (vid) => (vid === 'v1' ? { id: 'v1', name: 'Warm alto', reference: 'ref.wav' } : null) }
  const { dir, films, id, sampleFile } = filmWith({ voices: library })
  films.update(id, { cast: [{ as: 'MARA', characterId: null, description: 'older now', face: null }] })
  assert.equal(films.get(id).cast[0].voice.sample, sampleFile, 'kept')
  assert.equal(films.get(id).cast[0].description, 'older now')
  films.pickVoice(id, 'Mara', 'v1')
  assert.deepEqual(films.get(id).cast[0].voice, { voiceId: 'v1', name: 'Warm alto', language: null })
  assert.equal(films.voiceIdFor(films.get(id), films.find(films.get(id), 'a').sh), 'v1', 'Say the line uses it')
  assert.throws(() => films.pickVoice(id, 'Mara', 'nope'), /not in your voices/)
  assert.throws(() => films.pickVoice(id, 'Nobody', 'v1'), /Only a made-up role/)
  films.update(id, { cast: [{ as: 'MARA', characterId: null, description: '', face: null, voice: null }] })
  assert.equal(films.get(id).cast[0].voice, undefined, 'voice: null takes it off')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a voice sample is 5 to 15 s (longer ones cut to 15 s) and its language is noted; real ffmpeg when bundled', async () => {
  const library = { transcribeTimed: async () => ({ segments: [], language: 'nl', duration: 9 }) }
  const ffprobe = ffmpeg.replace(/ffmpeg(\.exe)?$/, (m, x) => `ffprobe${x || ''}`)
  const edits = { ffmpeg, ffprobe, run: async (args) => spawnSync(ffmpeg, args) }
  const { dir, films, id } = filmWith({ sample: false, voices: library, edits })
  const src = touch(dir, 'mara-talks.m4a')
  await assert.rejects(films.useVoiceSample(id, 'Nobody', src), /Only a made-up role/)
  await assert.rejects(films.useVoiceSample(id, 'Mara', path.join(dir, 'missing.wav')), /Pick a sound file/)
  if (!fs.existsSync(ffmpeg) || !fs.existsSync(ffprobe)) return console.log('      (no bundled ffmpeg here: the length checks were skipped)')
  const tone = (s) => {
    const f = path.join(dir, `tone${s}.wav`)
    spawnSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=200:duration=${s}`, f])
    return f
  }
  await assert.rejects(films.useVoiceSample(id, 'Mara', tone(3)), /The sample is 3\.0 s\. A voice sample needs 5 to 15 s/)
  const v = await films.useVoiceSample(id, 'Mara', tone(9))
  assert.equal(v.language, 'nl')
  assert.equal(v.seconds, 9)
  assert.equal(films.get(id).cast[0].voice.sample, v.sample)
  const long = await films.useVoiceSample(id, 'Mara', tone(20))
  assert.equal(long.seconds, 15, 'cut to 15 s')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the language check warns only when both languages are known and differ', async () => {
  assert.equal(lineLanguage('[Shot 1] <d>[Dutch] Ga weg.</d>'), 'nl')
  assert.equal(lineLanguage('[Shot 1] <d>Ga weg.</d>'), null)
  assert.match(languageWarning('English', 'nl'), /The line is in English but the voice sample is in Dutch/)
  assert.equal(languageWarning('Dutch', 'nl'), null)
  assert.equal(languageWarning(null, 'nl'), null)
  assert.equal(languageWarning('Klingon', 'nl'), null, 'unknown: no guess')
  const { dir, films, id } = filmWith({ lineMode: 'sample' })
  films.patch(id, (q) => (q.scenes[0].shots[0].prompt = '[Shot 1] Mara speaks. <d>[English] Go away.</d>'))
  const sp = films.speechOf(films.get(id), films.find(films.get(id), 'a').sh)
  assert.equal(sp.mode, 'sample')
  assert.ok(sp.warnings.some((w) => /in English but the voice sample is in Dutch/.test(w)))
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('withVoiceSample writes the voice-timbre role into a full-reference prompt once', () => {
  const base = 'subject_definitions:\n<Subject 1> is the place in <Picture 1>.\n\nsummary:\n[reference generation] A night scene.\n\nretention_analysis:\n<Subject 1>: fully_preserved - the room\n\ndetailed_description:\n[Shot 1] Mara speaks. <d>[Dutch] Ga weg.</d>'
  const once = withVoiceSample(base, { who: 'Mara' })
  assert.match(once, /subject_definitions:\n<Audio 1> is the voice-timbre reference for Mara \(S1\)/)
  assert.match(once, /\[reference generation \+ audio reference\]/)
  assert.match(once, /retention_analysis:\n<Subject 1>: fully_preserved - the room\n<Audio 1>: reference - the voice timbre of Mara only/)
  assert.equal(withVoiceSample(once, { who: 'Mara' }), once, 'not twice')
})

// ---------- the graph: the sample route is the existing reference-mode audio, no voice group ----------
const template = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.json', 'utf8'))
const meta = JSON.parse(fs.readFileSync('resources/workflows/iv_studio_api.groups.json', 'utf8'))
await ok('parity: the voice sample route builds the template’s reference graph with the sample as audio and no locked voice', () => {
  const plan = planPreviews({ mode: 'reference', prompt: '<Audio 1> is the voice-timbre reference for Mara (S1). [Shot 1] <d>[Dutch] Ga weg.</d>', character: 'none', seconds: 3, media: [{ kind: 'picture', file: 'minimax_h3/face.png' }, { kind: 'audio', file: 'minimax_h3/mara.wav' }] }, [])
  assert.ok(!plan.groups.includes('voice'), 'no locked voice group')
  assert.equal(plan.values['801.audio'], undefined)
  const g = buildPrompt(template, meta, plan.groups, plan.values)
  assert.deepEqual(checkPrompt(g), [])
  const state = Object.entries(plan.values).find(([k]) => k.endsWith('.media_state'))
  const items = JSON.parse(state[1])
  assert.equal(items.length, 2)
  assert.equal(items[1].has_audio, true, 'the sample goes in as reference audio')
  assert.ok(!Object.values(g).some((node) => node.class_type === 'LTXVConcatAVLatent' && JSON.stringify(node.inputs).includes('801')), 'nothing locked into the sound')
  const fin = planFinish(plan, { candidate: 1, audio: 'pass' })
  assert.ok(!fin.groups.includes('audio_voice'), 'the finish keeps the take’s own sound')
  assert.deepEqual(checkPrompt(buildPrompt(template, meta, fin.groups, fin.values)), [])
  // a shot with no face, place or sketch: the sample alone takes it into References mode
  const alone = planPreviews({ mode: 'reference', prompt: '<Audio 1> is the voice-timbre reference for Mara (S1). [Shot 1] <d>[Dutch] Ga weg.</d>', character: 'none', seconds: 3, media: [{ kind: 'audio', file: 'minimax_h3/mara.wav' }] }, [])
  assert.ok(!alone.groups.includes('voice'))
  assert.deepEqual(checkPrompt(buildPrompt(template, meta, alone.groups, alone.values)), [])
})

await ok('parity: the locked route still builds with the voice group and the recording', () => {
  const plan = planPreviews({ mode: 'text', prompt: '[Shot 1] <d>[Dutch] Ga weg.</d>', character: 'none', seconds: 3, voiceLine: 'iv_studio/line_pad2_5.wav' }, [])
  assert.ok(plan.groups.includes('voice'))
  assert.equal(plan.values['801.audio'], 'iv_studio/line_pad2_5.wav')
  assert.deepEqual(checkPrompt(buildPrompt(template, meta, plan.groups, plan.values)), [])
  const fin = planFinish(plan, { candidate: 1, audio: 'voice' })
  assert.ok(fin.groups.includes('audio_voice'))
  assert.deepEqual(checkPrompt(buildPrompt(template, meta, fin.groups, fin.values)), [])
})

console.log(failed ? `${failed} of ${n} failed` : `${n} checks passed`)
process.exit(failed ? 1 : 0)
