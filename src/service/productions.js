import { harnessJson, isHarness } from './harness.js'
// Projects: a short film from script to rough cut. (Called "productions" in the code: a "project" already means
// one shot's renders, see Studio.createProject.) A production holds:
//   brief    name, logline, aspect, target length, look (style LoRAs, notes)
//   assets   cast (character presets, each with its voice), locations and props (descriptions, pictures)
//   script   screenplay text (plain or Fountain), parsed into scenes by screenplay.js
//   scenes   each with shots: what we see, the camera, who's in it, a spoken line, seconds and an H3 prompt.
//            Each shot renders as an ordinary IV Studio shot (shot.projectId), so it also shows in Shots.
//   sketches a still per shot for the storyboard (shot.sketch), made by Images and kept out of its gallery
//   cut      an Edit with every shot in script order (editId)
// step is where the person is in the Projects wizard (idea, story, cast, board, film, watch).
// Breaking the script down uses the local writer: one call per scene for the shot list, then one per shot
// for its H3 prompt. Rendering, picking and finishing are Studio's own.
import { withLine } from './lint.js'
import { needsPrevis, previsWords, stageFields } from './staging.js'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { probe } from './media.js'
import { ASPECTS } from './plan.js'
import { refName, untagged } from './imagewriter.js'
import { aliasList, autoPictureModels, firstMoment, looksAnimal, looksEnglish, sketchMegapixels, sketchMoment, sketchRefs, sketchStaging, shotProps, stillFraming } from './sketchplan.js'
import { SPEED_IDS, SPEEDS, applySpeed, finishFor, isSpeed } from './speed.js'
import { LTX, writeLtx } from './ltx.js'
import { DEFAULT_LOCAL_MODEL, jpegOf, localChat, localWriterModel, noMusic, unloadOllama, writeHarness, writeLocal } from './prompter.js'
import { askWriter, continuityCheck, writerSees, coverageRules, promptVariants, rewritePrompt, shotListCsv, shotListMarkdown } from './filmcraft.js'
import { parseScript, sceneText } from './screenplay.js'
import { applyOps, titleLines, tracksOf } from './timeline.js'
import { applyTrim, blackStretches, captionCues, colorGrades, EDITOR_ROUNDS, fitMusic, snapToBeats, tidyWatch, trimOf, trimToLine, watchBrief, watchFrames, WATCH_SCHEMA, WATCH_SYSTEM } from './editor.js'
import { barEnergy, barsOf, sectionsOf } from './musicvideo.js'
import { findBeats } from './reel.js'
import { FORMATS } from './edits.js'
import { spawn } from 'node:child_process'
import { canUse, LENGTH, NAMES, PAID, promptTarget, shotVideo } from './filmmodels.js'
import { referenceLabels, writeSeedance } from './seedwriter.js'
import { AD_BEATS, AD_RULES, adBrief, adLogline, adUser, BEAT_IDS, beatsOf, ctaLine, inventedClaims, PLATFORMS } from './adbrief.js'
import { fitSeconds, languageWarning, LINE_MODES, lineFitWarning, lineLanguage, lineModeOf, padArgs, padTarget, SAMPLE_SECONDS, spokenLength, withVoiceSample } from './filmspeech.js'
import { lineSpan } from './ranking.js'
import { familyOf } from './civitai.js'
import { pictureModel, showFor } from './bible.js'

const now = () => new Date().toISOString()
const id6 = () => randomUUID().slice(0, 6)
// a project file's kind by its extension (Projects → Files)
const FILE_KINDS = { picture: /\.(png|jpe?g|webp|bmp|gif)$/i, video: /\.(mp4|mov|webm|mkv|m4v)$/i, sound: /\.(wav|mp3|flac|m4a|ogg|aac)$/i }
export const fileKind = (file) => Object.keys(FILE_KINDS).find((k) => FILE_KINDS[k].test(String(file))) || null
const samePath = (a, b) => path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase()
// what a project file can be used for, and which kinds of file and project each takes (one: only one file at a time)
export const FILE_USES = {
  cover: { label: 'The cover', kinds: ['picture'], one: true },
  face: { label: 'A cast face', kinds: ['picture'], kindOf: ['short', 'ad'] },
  place: { label: 'A place', kinds: ['picture'], kindOf: ['short', 'ad'] },
  prop: { label: 'A prop', kinds: ['picture'], kindOf: ['short', 'ad'] },
  product: { label: 'The product', kinds: ['picture'], kindOf: ['ad'] },
  music: { label: 'The music', kinds: ['sound'], one: true },
  cut: { label: 'In the cut', kinds: ['video', 'picture', 'sound'] }
}
const first = (x) => String(x || '').split(/\s+/)[0].toLowerCase() // people match by first name
// the film's video model (MiniMax H3 by default, or LTX 2.5, GitHub #34) and each shot's own pick: filmmodels.js shotVideo
// a paid pick films through the queue (film-timeline plan phase F3, builders plan B3): queuePaid prices it and lines it
// up, and only the window's confirm gives it its OK. Film it here films the free shots.
const paidPick = (p, sh) => PAID.includes(shotVideo(p, sh).engine)
const PAID_LATER = (p, sh) => `This shot is picked for ${NAMES[shotVideo(p, sh).engine]}, a paid model: film it from Film it in the IV Studio window, which shows its price and asks for an OK first.`
// a shot's own seed when it has one, else a new one each time it's filmed
const shotSeed = (sh) => (Number.isInteger(sh?.seed) ? sh.seed : Math.floor(Math.random() * 1e9))
// a script's cue in capitals ("KEEPER") reads as a name ("Keeper")
const nameCase = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase()) : n)
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
// A film's or a shot's picture LoRAs as they're kept (GitHub #128): [{ name, strength, title?, family? }], each name
// once. family is what it was picked as; the LoRA's family on this PC (My LoRAs) decides when it's drawn with.
export function pictureLoraList(list) {
  const out = []
  for (const l of Array.isArray(list) ? list : []) {
    const name = String(l?.name || '').trim()
    if (!name || out.some((x) => x.name === name)) continue
    const s = Number(l.strength)
    out.push({ name, strength: Number.isFinite(s) ? Math.round(s * 100) / 100 : 1, ...(l.title ? { title: String(l.title) } : {}), ...(l.family ? { family: String(l.family) } : {}) })
  }
  return out
}
const sameLoras = (a, b) => JSON.stringify((a || []).map((l) => [l.name, l.strength])) === JSON.stringify((b || []).map((l) => [l.name, l.strength]))
const STEPS = ['idea', 'story', 'cast', 'board', 'film', 'watch']
const FORMAT_FOR = { '16:9': '1080p', '9:16': 'vertical', '1:1': 'square' }
const DONE = ['success', 'error', 'cancelled']
// Continue mode's previews open with the source's last 23 frames (its 22-frame overlap and one more; measured)
const CONTINUE_OVERLAP = 23 / 24
const SONG_RATE = 11025 // the music is read as mono at this rate for its beats (reel.js)
// the crew (agentic phases 1 to 3) as the feed names them, and the director's stages
export const CREW = { director: 'Director', art: 'Art department', reviewer: 'Take reviewer', editor: 'Editor', you: 'You' }
export const STAGE_WORDS = { starting: 'starting', look: 'the look', prompts: 'the prompts', film: 'filming', review: 'the reviews', retake: 'a retake', finish: 'finishing', cut: 'the edit', done: 'done', stopped: 'stopped' }
const FEED_MAX = 200
const ROUTE_RULES = `You are a film's director. The person who made the film gives you a note. Say which of your crew it is for:
- art: the look of the whole film: a place, a prop or product, what someone wears ("make the kiln brick", "Tess's apron should be rust").
- reviewer: what happens in one shot, so that shot is written and filmed again ("in shot 2 she should turn the bowl, not tilt it"). Give the shot's number.
- editor: the cut: which part of a take is used, which take, how long shots run, where it starts or ends ("end on her smile", "shorter").
Answer with JSON only: who, shot (its number, or 0), and why in one short sentence to the person.`
const ROUTE_SCHEMA = { type: 'object', properties: { who: { type: 'string', enum: ['art', 'reviewer', 'editor'] }, shot: { type: 'number' }, why: { type: 'string' } }, required: ['who', 'shot', 'why'] }

export const SHOT_RULES = `You are a film director breaking one scene of a screenplay into shots for an AI video model. Each shot is one continuous camera take of 3 to 10 seconds with native sound.
- Keep the scene's order. Cover its action within the seconds you are given for the scene: when there's more than fits, keep the moments that tell the story and every spoken line.
- Every line of dialogue appears in exactly one shot, word for word, and a shot has at most one speaker. A long speech can be split over shots, each with its own part.
- Open with a shot that shows where we are, then go closer when people talk or do something small.
- action: what we see, present tense, one or two concrete sentences: who, where, what they do and how. The first sentence is how the shot opens, as one moment. Name people by their names. No camera words here.
- A shot never cuts. Something like "close-up on her hand, then cut to a wide shot" is two shots: write them as two.
- staging: where each person is at the start of the shot by screen side (screen-left is the viewer's left, not the character's), which way they face, who they look at and how far apart they are, and where they move. With two people, keep the camera on one side of the line between them for the whole scene, so they stay on the same sides of the frame.
- camera: one shot size and the camera's movement (e.g. "Wide, slow push in", "Close-up, handheld"), never two sizes with an arrow. Choose the framing that shows the action: hands and the object for a small action, enough body and floor for a movement, the face for a reaction.
- ends: how the shot leaves things: where each person is and which way they face, where their hands and the important props are, who they look at and which way anyone is moving. The next shot starts from exactly that, unless the scene says otherwise.
- characters: the names of the people on screen (from the cast list, or as the script names them). Only people and animals who are really there: anyone or anything seen only on a screen, in a photo or on a broadcast (a face on a monitor, soldiers on the news, a rover on a display) is not a character; describe it in action instead.
- speaker and line: who speaks in this shot and their exact words, or "" for both.
- seconds: 3 to 10. H3 speaks fast: a spoken line needs about 1 second per 3.5 words plus 1 second. Give a shot with a line that, plus only the time something visible needs (something appearing, a walk, a reaction). Spare seconds with nothing to see get filled with the line said again or made-up words.
- Don't add lines, people, props or camera moves the script doesn't have. A quiet reaction can carry a moment.`
const SHOT_SCHEMA = {
  type: 'object',
  properties: {
    shots: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        // length limits keep a small local writer from running on in one field until its answer is cut off (#27)
        properties: { action: { type: 'string', maxLength: 500 }, staging: { type: 'string', maxLength: 500 }, camera: { type: 'string', maxLength: 160 }, characters: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 60 } }, speaker: { type: 'string', maxLength: 60 }, line: { type: 'string', maxLength: 800 }, seconds: { type: 'number' }, ends: { type: 'string', maxLength: 400 } },
        required: ['action', 'staging', 'camera', 'characters', 'speaker', 'line', 'seconds', 'ends']
      }
    }
  },
  required: ['shots']
}

// The shot schema for a stretch of this many seconds: no more shots than 3-second shots would fill, plus two (#27).
export function shotSchemaFor(seconds) {
  const s = structuredClone(SHOT_SCHEMA)
  s.properties.shots.maxItems = Math.max(3, Math.ceil(seconds / 3) + 2)
  return s
}

// A scene in parts of about `each` seconds for the shot planner, split between script elements (a line of dialogue
// or a paragraph of action is never cut), each with its share of the scene's seconds: [{ text, seconds }].
// A scene up to 1.25 parts long stays whole.
export function sceneParts(scene, seconds, each = 60) {
  const els = scene.elements || []
  const n = Math.min(els.length, Math.ceil(seconds / each))
  if (n <= 1 || seconds <= each * 1.25) return [{ text: sceneText(scene), seconds, elements: els }]
  const size = (e) => String(e.text || '').length + 20
  const total = els.reduce((t, e) => t + size(e), 0)
  const groups = [[]]
  let done = 0
  for (const e of els) {
    // start the next part once this one has its share (and there are parts left to fill)
    if (groups[groups.length - 1].length && groups.length < n && done >= (total * groups.length) / n) groups.push([])
    groups[groups.length - 1].push(e)
    done += size(e)
  }
  return groups.map((g, k) => ({
    text: sceneText({ heading: `${scene.heading}${k ? ' (continued)' : ''}`, elements: g }),
    seconds: Math.max(6, Math.round((seconds * g.reduce((t, e) => t + size(e), 0)) / total)),
    elements: g
  }))
}

// Words for matching a line: lower case, straight quotes, no punctuation.
const lineWords = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .trim()
// A shot's words hold a script line: all of it, or (for a writer that changed a word or two) at least 80% of its
// words in a shot line of about the same length.
function holds(have, want) {
  if (!have || !want) return false
  if (have.includes(want)) return true
  const w = want.split(' ')
  const h = new Set(have.split(' '))
  return w.length >= 4 && w.filter((x) => h.has(x)).length / w.length >= 0.8 && have.split(' ').length <= w.length * 1.5
}

// Every line of dialogue in `elements` (a scene's or a part's script) in some shot (GitHub #27: a small local writer
// leaves a few out). A line counts when a shot's line holds it, or when up to four shots in a row hold it between
// them (a speech split over shots). Lines are looked for from the shot of the line before, so a line said twice
// needs two shots. A line no shot holds gets a shot of its own after the shot of the line before it, with the
// action written just before it in the script. Returns { shots, added }.
export function keepLines(shots, elements = []) {
  const out = shots.map((s) => ({ ...s }))
  let added = 0
  let after = 0
  let action = ''
  let last = ''
  const used = new Set() // shots already matched to a line
  // the index of the shot (from `from` on) where `want` is said: in one shot's line, or across the lines of up to
  // four shots in a row that start with its first words; -1 when nowhere
  const findLine = (want, from, fresh = false) => {
    for (let j = from; j < out.length; j++) {
      if (fresh && used.has(j)) continue
      const first = lineWords(out[j].line)
      if (!first) continue
      if (holds(first, want)) return j
      if (!want.startsWith(first)) continue
      let joined = first
      for (let k = j + 1, n = 1; k < out.length && n < 4; k++) {
        if (!out[k].line) continue
        joined = `${joined} ${lineWords(out[k].line)}`
        n++
        if (holds(joined, want)) return k
      }
    }
    return -1
  }
  for (const e of elements) {
    if (e.type !== 'dialogue') {
      action = String(e.text || '').trim()
      continue
    }
    const want = lineWords(e.text)
    if (!want) continue
    // the same words again need the next shot; another line can share the shot of the one before
    const k = findLine(want, want === last ? after + 1 : after)
    last = want
    if (k >= 0) {
      used.add(k)
      after = k
      continue
    }
    // said earlier than expected (the writer moved it) in a shot no other line took: it's there, nothing to add
    const early = findLine(want, 0, true)
    if (early >= 0 && early < after) {
      used.add(early)
      continue
    }
    const prev = out.length ? out[Math.min(after, out.length - 1)] : null
    const words = String(e.text).split(/\s+/).filter(Boolean).length
    const shot = {
      action: action ? action.slice(0, 480) : `${e.who} speaks.`,
      staging: prev?.ends || prev?.staging || '',
      camera: 'Medium close-up, static',
      characters: [e.who],
      speaker: e.who,
      line: String(e.text).trim(),
      seconds: Math.min(10, Math.max(3, Math.round(words / 2.5 + 1))),
      ends: prev?.ends || ''
    }
    const pos = out.length ? Math.min(after + 1, out.length) : 0
    out.splice(pos, 0, shot)
    // the matched shots at or after pos moved down one
    for (const u of [...used].filter((u) => u >= pos).sort((a, b) => b - a)) (used.delete(u), used.add(u + 1))
    used.add(pos)
    after = pos
    added++
  }
  return { shots: out, added }
}

// withLine lives with the prompt checker now (Create's writers use it too)
export { withLine }

// A shot with no line says so, or H3 may give someone words ("Thank you.") of its own. Speaker tags go too.
// The film's look as words for the writers: the person's notes, the Lookbook's look language and the chosen
// cinematography (Slate's setups, kept on the look as { id, label, snippet }).
export function lookWords(look = {}) {
  return [look.notes, look.lookbook?.words, ...(look.setups || []).map((s) => s.snippet)]
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .join(' ')
}
const HISTORY = 20
// Keeps a shot's current prompt in its history (newest first, at most 20) before it changes.
function remember(sh, why) {
  if (!sh.prompt) return
  sh.history = [{ prompt: sh.prompt, why, at: new Date().toISOString() }, ...(sh.history || [])].slice(0, HISTORY)
}

export function withSilence(prompt) {
  if (/<d>/.test(prompt) || /nobody speaks/i.test(prompt)) return prompt
  const quiet = String(prompt).replace(/\s*\(S\d+\)/g, '')
  const said = 'Nobody speaks in this shot: no dialogue, only the sounds of the place.'
  const cut = quiet.search(/\n\s*\noverall_soundscape:/)
  return cut < 0 ? `${quiet.trimEnd()} ${said}` : `${quiet.slice(0, cut).trimEnd()} ${said}${quiet.slice(cut)}`
}

// How well a spoken take matches its line (0 to 1): its words found, in any order, against the longer of the two,
// so a dropped word and an added one ("Mine." heard as "Mine swept") both count against it.
export function wordMatch(line, heard) {
  const words = (t) => String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  const want = words(line)
  const got = words(heard)
  if (!want.length) return 1
  const total = Math.max(want.length, got.length)
  let n = 0
  for (const w of want) {
    const i = got.indexOf(w)
    if (i >= 0) (n++, got.splice(i, 1))
  }
  return n / total
}

const SCRIPT_RULES = `You write short films for an AI video model that films one 3 to 10 second shot at a time, with sound and spoken lines.
- Write the film the person describes, in plain, concrete, visual English. Show, don't explain.
- Keep the idea's own events, twist and ending exactly as given. Never swap them for a different or simpler story: if the idea says a puzzle is finished and then an extra piece turns up, the puzzle is finished and the piece is extra.
- Keep where people are and what they hold consistent from beat to beat: someone sitting on the floor doesn't push back a chair.
- Keep it small: few places, few people, simple physical actions the camera can see, short spoken lines.
- Use the cast's names for the people in it. Don't invent more than one extra person unless the idea needs them.
- Every scene happens in one place at one time. place is a short name ("Pottery studio"), time is DAY, NIGHT, MORNING or EVENING, inside is true for interiors, and looks is one sentence on what the place looks like (the room, the light, the colours).
- beats run in order. An action beat fills only action: one short sentence of what we see. A line beat fills speaker (a cast name), delivery (two or three words on how it's said, or "") and words: only what they say out loud, with no name, no quote marks and no "she says". Lines are short: one sentence.
- Write exactly the number of beats you are given, and end on a clear final image or line.
Example of three beats:
{"kind":"action","action":"Tess lifts a finished bowl off the wheel and turns it in the light.","speaker":"","delivery":"","words":""}
{"kind":"line","action":"","speaker":"Tess","delivery":"to herself","words":"That's the one."}
{"kind":"action","action":"She sets it on a shelf crowded with a dozen almost identical bowls.","speaker":"","delivery":"","words":""}`
// Lengths are capped so a small writer can't run one string on and on (Ollama holds it to the schema).
function scriptSchema(beats) {
  const str = (n) => ({ type: 'string', maxLength: n })
  return {
    type: 'object',
    properties: {
      title: str(60),
      scenes: {
        type: 'array',
        minItems: 1,
        maxItems: Math.max(1, Math.ceil(beats / 3)),
        items: {
          type: 'object',
          properties: {
            place: str(40),
            time: { type: 'string', enum: ['DAY', 'NIGHT', 'MORNING', 'EVENING'] },
            inside: { type: 'boolean' },
            looks: str(240),
            beats: { type: 'array', minItems: 1, maxItems: beats, items: { type: 'object', properties: { kind: { type: 'string', enum: ['action', 'line'] }, action: str(220), speaker: str(30), delivery: str(40), words: str(160) }, required: ['kind', 'action', 'speaker', 'delivery', 'words'] } }
          },
          required: ['place', 'time', 'inside', 'looks', 'beats']
        }
      }
    },
    required: ['title', 'scenes']
  }
}

// Only the words said out loud. The writer sometimes wraps a line as prose: Theo: "It's mine," he says.
const QUOTED = /["“]([^"“”]+)["”]/g
const SAYS = /\b(?:he|she|they|[A-Z][a-z]+)\s+(?:says|said|asks|asked|whispers|whispered|mutters|muttered|shouts|shouted|replies|replied|adds|added|calls|snaps)\b/
export function spokenWords(text) {
  let t = String(text || '').trim().replace(/^[A-Z][\w'.-]*(?: [A-Z][\w'.-]*)?\s*(?:\([^)]*\))?\s*:\s*/, '')
  const quoted = [...t.matchAll(QUOTED)].map((m) => m[1].trim().replace(/,$/, '.'))
  if (quoted.length && (/^["“]/.test(t) || SAYS.test(t.replace(QUOTED, '')))) t = quoted.join(' ')
  const single = t.match(/^['‘](.+)['’]$/)
  if (single) t = single[1]
  return t.replace(/^["“]|["”]$/g, '').trim()
}

// One beat from the writer, put right when it fills the wrong fields: the words in delivery, "Tess (quiet)" as the
// words, or a line with nobody saying anything. Takes the older { text, who, how } shape too.
export function beatOf(b) {
  let kind = b.kind === 'line' ? 'line' : 'action'
  let action = String(b.action ?? (kind === 'action' ? b.text : '') ?? '').trim()
  const speaker = String(b.speaker ?? b.who ?? '').trim()
  let delivery = String(b.delivery ?? b.how ?? '').trim().replace(/^\(|\)$/g, '').trim()
  let words = String(b.words ?? (kind === 'line' ? b.text : '') ?? '').trim()
  const first = speaker.split(/\s+/)[0].toLowerCase()
  if (words && first && new RegExp(`^${first.replace(/[^\w]/g, '')}\\b[^.!?]*$`, 'i').test(words.replace(/\([^)]*\)/g, '').trim()) && words.split(/\s+/).length <= 3) words = ''
  if (!words && delivery.split(/\s+/).length >= 3) [words, delivery] = [delivery, '']
  words = spokenWords(words)
  if (kind === 'line' && !words) kind = 'action'
  if (kind === 'action' && !action && words && speaker) kind = 'line'
  return kind === 'line' ? { kind, speaker, delivery, words } : { kind, action: action || words }
}

// A scene heading's place and time from the writer's, which can come as "Bus stop – rainy afternoon" + "AFTERNOON".
const TIMES = [
  ['NIGHT', /night|midnight|\b\d{1,2}\s*a\.?m\b|late/i],
  ['MORNING', /morning|dawn|sunrise/i],
  ['EVENING', /evening|dusk|sunset|twilight/i],
  ['DAY', /day|noon|afternoon/i]
]
export function heading(place, time) {
  const [name, ...rest] = String(place || 'Somewhere').split(/\s+[-–—]\s+/)
  const said = [time, ...rest].filter(Boolean).join(' ')
  return { place: name.trim() || 'Somewhere', time: TIMES.find(([, re]) => re.test(said))?.[0] || 'DAY' }
}

// The writer's film as screenplay text, which parseScript reads back.
export function scriptText(out) {
  const parts = out.title ? [`Title: ${out.title.trim()}`, ''] : []
  for (const sc of out.scenes || []) {
    const { place, time } = heading(sc.place, sc.time)
    parts.push(`${sc.inside === false ? 'EXT.' : 'INT.'} ${place.toUpperCase()} - ${time}`, '')
    for (const raw of sc.beats || []) {
      const b = beatOf(raw)
      if (b.kind === 'line' && b.speaker) parts.push(b.speaker.toUpperCase(), ...(b.delivery ? [`(${b.delivery})`] : []), b.words, '')
      else if (b.kind === 'line' || b.action) parts.push(b.kind === 'line' ? b.words : b.action, '')
    }
  }
  return parts.join('\n').trim() + '\n'
}

// A shot's text prompt as a Frames prompt: H3 opens on <Picture 1> (the shot's sketch) when the prompt says so.
const FIRST_FRAME = 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.'
// A film shot is one unbroken take, but writers still add "[Shot 2] At 00:03.000, close-up of ..." (and H3 then
// cuts; with a face picture attached it once cut to the picture itself). Later [Shot n] parts are folded into
// [Shot 1] as what happens next in the same take.
export function oneTake(prompt) {
  return String(prompt || '')
    .replace(/\s*\n\s*\[Shot (?:[2-9]|\d{2,})\]\s*(?:At \d{1,2}:\d{2}(?:\.\d+)?,?\s*)?/g, ' Then, in the same unbroken take, ')
    .replace(/unbroken take, (?:a |an )?(extreme close-up|close-up|medium close-up|medium shot|wide shot|full shot) (of|on)\b/gi, (_, size, w) => `unbroken take, the camera moves into a ${size.toLowerCase()} ${w}`)
    .replace(/unbroken take, (The|His|Her|He|She|They|Their|It|Its|A|An) /g, (_, w) => `unbroken take, ${w.toLowerCase()} `)
}

export function asFirstFrame(prompt) {
  const body = String(prompt || '').trim()
  return body.startsWith(FIRST_FRAME) ? body : `${FIRST_FRAME}\n\n${body}`
}

// A shot that opens on its sketch (<Picture 1>) and stays in the place's picture (<Picture 2>), for reference to video:
// the sketch fixes the first frame and the place carries its room, light and colours through the whole take.
// Anyone else on screen (people) comes as the next pictures: their face carries into the shot. With previs (the
// shot's staging board plan) its grey previs clip is <Video 1>, for the camera move and the blocking; sketch or
// room false leaves that picture out (and renumbers the rest).
// Written in the full-reference format of MiniMax's H3 guide; the text prompt's three fields become its last three.
// An outdoor scene's place picture is kept as a place: told "the room, its furniture", H3 opened outdoor shots on a
// furnished room (outside: EXT. scenes, see isOutside).
export const isOutside = (sc) => sc?.inside === false || /^\s*EXT\b/i.test(sc?.heading || '')

// things: [{ name }] whose picture follows the people's (a commercial's product photo), each kept exactly as it is
export function withRoom(prompt, { place, description, people = [], sketch = true, room = true, previs = null, outside = false, outfits = {}, things = [] }) {
  const body = String(prompt || '').trim().replace(`${FIRST_FRAME}\n\n`, '')
  const field = (name) => (body.match(new RegExp(`${name}:\\s*([\\s\\S]*?)(?=\\n\\s*\\n\\s*(?:overall_soundscape|non_diegetic_music):|$)`)) || [])[1]?.trim()
  const shots = (field('integrated_multimodal_description') ?? body).replace(/\s+(\[Shot \d+\])/g, '\n$1')
  const inShots = Array.from({ length: (shots.match(/\[Shot \d+\]/g) || ['']).length }, (_, i) => `[Shot ${i + 1}]`).join(', ')
  let k = 0
  const sk = sketch ? ++k : 0
  const rm = room ? ++k : 0
  const face = people.map(() => ++k)
  const thing = things.map(() => ++k)
  const subject = (i) => i + 1 + (room ? 1 : 0)
  const thingSubject = (i) => subject(people.length) + i
  const opens = [sk && `begins from <Picture ${sk}>`, rm && 'stays in <Subject 1> for the whole shot'].filter(Boolean).join(' and ')
  const where = [sk && `The shot begins from <Picture ${sk}>`, rm && `takes place in <Subject 1>, the place in <Picture ${rm}>, throughout`].filter(Boolean).join(' and ')
  return [
    'subject_definitions:',
    ...(sk ? [`<Picture ${sk}> is the first frame of [Shot 1], the storyboard sketch of this shot.`] : []),
    ...(rm ? [`<Subject 1> is the place in <Picture ${rm}>: ${place || 'the set'}${description ? `, ${description.replace(/[.\s]+$/, '')}` : ''}.`] : []),
    ...people.map((name, i) => `<Subject ${subject(i)}> is ${name}, the person in <Picture ${face[i]}>.`),
    ...things.map((t, i) => `<Subject ${thingSubject(i)}> is ${t.name}, the ${t.kind === 'prop' ? 'prop' : 'product'} in <Picture ${thing[i]}>.`),
    '',
    'summary:',
    `[${sk ? 'keyframe completion + ' : ''}reference generation] The target video ${opens || 'is one shot'}.${people.length ? ` ${people.map((name, i) => `${name} is <Subject ${subject(i)}>`).join(' and ')}.` : ''}${previs ? ' Its camera move and blocking follow <Video 1>.' : ''}`,
    '',
    'retention_analysis:',
    ...(sk ? [`<Picture ${sk}> ([Shot 1] first frame): fully_preserved - the shot begins from it at 0.00 seconds.`] : []),
    ...(rm ? [`<Subject 1> (appears in ${inShots}): fully_preserved - ${outside ? 'the place, its ground, plants and sky' : 'the room, its furniture'}, light and colours, wherever the camera looks; the framing is newly directed.`] : []),
    // (a drawn face is a studio portrait: H3 once cut to it whole, plain background and all)
    // with an outfit, the clothes are named and held; without one they follow the shot (GitHub #37)
    ...people.map((name, i) => {
      const o = String(outfits[first(name)] || '').replace(/[.\s]+$/, '')
      const kept = o ? `${name}'s face and hair, and ${name} wears ${o} throughout; pose, light and background follow the shot` : `${name}'s face and hair only; pose, clothes, light and background follow the shot`
      return `<Subject ${subject(i)}> (appears in ${inShots}): partially_preserved - ${kept}, and the picture itself never appears as a frame.`
    }),
    ...things.map((t, i) => `<Subject ${thingSubject(i)}> (appears in ${inShots}): fully_preserved - ${t.name} exactly as in the photo: its shape, colours, label and logo; how it's held, lit and placed follow the shot, and the photo itself never appears as a frame.`),
    ...(previs ? ['<Video 1> (camera movement and blocking): partially_preserved - its camera path, speed and framing, and where the people stand and walk; not its look.'] : []),
    '',
    'detailed_description:',
    ...[where && `${where}.`, previs && previsWords(previs, 1)].filter(Boolean),
    shots,
    '',
    `overall_soundscape:\n${field('overall_soundscape') || (outside ? 'The quiet sounds of the place.' : 'Quiet room tone.')}`,
    '',
    `non_diegetic_music:\n${field('non_diegetic_music') || 'N/A'}`
  ].join('\n')
}

// A shot prompt with its place's and props' names in English outside the spoken lines (GitHub #126): pairs
// [[original, English]]. Whole names only, in any case; the words inside <d>...</d> stay exactly as they are.
export function namesInEnglish(text, pairs = []) {
  const esc = (s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
  const use = pairs
    .filter(([a, b]) => String(a || '').trim().length > 2 && String(b || '').trim() && String(a).trim().toLowerCase() !== String(b).trim().toLowerCase())
    .sort((x, y) => y[0].length - x[0].length)
  if (!use.length) return String(text || '')
  // an English article just before the name goes when the English name brings its own ("in the Werkplaats")
  const re = new RegExp(`(?<![\\p{L}\\p{N}])((?:the|a|an)\\s+)?(${use.map(([a]) => esc(a)).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
  const to = (m, article = '', name) => {
    const en = use.find(([a]) => new RegExp(`^${esc(a)}$`, 'iu').test(name))?.[1].trim() ?? name
    const out = article && !/^(?:the|a|an)\s/i.test(en) ? `${article}${en}` : en
    return /^\p{Lu}/u.test(m) ? out.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : out
  }
  return String(text || '').split(/(<d>[\s\S]*?<\/d>)/).map((part, i) => (i % 2 ? part : part.replace(re, to))).join('')
}

// The writer's brief for putting a sketch's words into English (GitHub #118).
const ENGLISH_RULES = `You translate short texts from a film into plain English for a picture model.
"texts" is a list. Give back "english": exactly one entry per text, in the same order.
Keep the meaning and keep it short; add nothing. Keep people's names as they are. Translate the names of places and objects ("de fiets" is "the bike").
A text that is already English stays exactly as it is. An empty text stays empty.`

// A storyboard still's prompt: a film still of the shot's first moment, in the film's look.
// The pictures go in this order: faces, then things (a product, props), then the place (placeRef), each named the way
// the drawing family reads them (refName: <Picture 1> on MiniMax H3 Image, <image1> on Qwen Image 2.1, GitHub #118).
// others: people on screen with no picture in this sketch (over the model's limit), named in words, as are things
// with no picture (thingWords: [{ name, description }]).
// present: everyone in the shot (faces and others by default), for the closing "only people" line (GitHub #125);
// animals: the ones of them that are animals; aliases: { name: [other names the words use for them] }.
// The words (action, staging, camera) come in already cut to the shot's first moment with only the people in it
// (sketchplan.js sketchMoment, sketchStaging): sketchPlan does that.
// MiniMax H3 Image gets the prompt its own guide asks for (h3imagePrompt): when IV Studio's prompt named the people
// out of frame and asked for several moments, it drew strangers and doubles in one-person shots.
export function sketchPrompt(opts) {
  if (opts.family === 'h3image') return h3imagePrompt(opts)
  const { action, camera, place, time, description, look, faces = [], things = [], placeRef = false, others = [], thingWords = [], staging, outfits = [], family = null } = opts
  const total = faces.length + things.length + (placeRef ? 1 : 0)
  const ref = (i) => (untagged(family, total) ? 'the image' : refName(family, i))
  const moment = firstMoment(action)
  return [
    `Cinematic film still, ${camera ? `${bare(camera).replace(/^\w/, (c) => c.toLowerCase())} framing` : 'medium shot'}.`,
    faces.length ? `${faces.map((f, i) => `${f} is the person in ${ref(i + 1)}`).join('; ')}; keep their face.` : '',
    ...things.map((t, i) => `${cap(t.name)} looks exactly like ${ref(faces.length + i + 1)}.`),
    ...others.map((o) => `${o.name} is also in the shot${o.description ? `: ${bare(o.description)}` : ''}.`),
    ...thingWords.filter((t) => t.description).map((t) => `${cap(t.name)}: ${bare(t.description)}.`),
    ...outfits.map(([n, o]) => `${n} wears ${bare(o)}.`),
    moment ? `${bare(moment)}.` : '',
    staging ? `${bare(staging)}.` : '',
    place ? `${place}${time ? `, ${time.toLowerCase()}` : ''}${description ? `: ${bare(description)}` : ''}.` : '',
    placeRef ? `The place looks like ${ref(total)}.` : '',
    look ? `Look: ${look}.` : 'Natural light, realistic, shallow depth of field.',
    'The first moment of the shot only. Each person appears once.',
    onlyPeople(presentOf(opts), opts.animals),
    'One single frame: no split screen, no collage, no text, no captions, no borders, and no written words on screens, signs or paper.'
  ]
    .filter(Boolean)
    .join(' ')
}
const cap = (s) => String(s || '').replace(/^\w/, (c) => c.toUpperCase())
const bare = (s) => String(s || '').replace(/[.\s]+$/, '')
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const count = (n, one, many) => `${NUMBERS[n] || n} ${n === 1 ? one : many}`
const listed = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
// everyone in the shot once, by first name: present, else the faces and the others
function presentOf({ present = null, faces = [], others = [] }) {
  const seen = new Set()
  return (present || [...faces, ...others.map((o) => o.name)]).filter((n) => n && !seen.has(firstWord(n)) && seen.add(firstWord(n)))
}
const firstWord = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase()
// The closing fact about who is in the picture (GitHub #125): MiniMax's guide states exclusions as facts ("No
// additional people appear."). label: how each is called in the prompt (a name, or <Subject N> on H3 Image).
function onlyPeople(present, animals = [], label = (n) => n) {
  if (!present.length) return ''
  const isAnimal = (n) => (animals || []).some((a) => firstWord(a) === firstWord(n))
  const people = present.filter((n) => !isAnimal(n))
  const beasts = present.filter(isAnimal)
  const all = present.map(label)
  if (!beasts.length && people.length === 1) return `${all[0]} is the only person in the image; no additional people appear.`
  if (!beasts.length) return `Exactly ${count(people.length, 'person', 'people')} appear: ${listed(all)}. These are the only people in the image; no additional people appear, and each of them appears once.`
  if (!people.length) return `Exactly ${count(beasts.length, 'animal', 'animals')} ${beasts.length === 1 ? 'appears' : 'appear'}: ${listed(all)}. No people appear in the image, and no additional animals appear.`
  return `Exactly ${count(people.length, 'person', 'people')} and ${count(beasts.length, 'animal', 'animals')} appear: ${listed(all)}. These are the only people and animals in the image; no additional people or animals appear, and each of them appears once.`
}

// A sketch for MiniMax H3 Image, written the way its own guide reads an edit with reference pictures
// (resources/guides/images/h3image.md, from MiniMax's h3-image-prompt-writing skill; GitHub #125): each picture
// defined as a Subject, the overview opening with "The target image", a relationship for each Subject (what stays,
// what changes), one frozen moment, and the exclusions as facts with the number of people. The people with a face
// picture are called by their Subject everywhere, so no name is left for the model to draw as someone new.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function h3imagePrompt({ action, camera, place, time, description, look, faces = [], things = [], placeRef = false, others = [], thingWords = [], staging, outfits = [], present = null, animals = [], aliases = {} }) {
  const subjectOf = new Map()
  faces.forEach((f, i) => subjectOf.set(firstWord(f), `<Subject ${i + 1}>`))
  const thingSubject = (i) => `<Subject ${faces.length + i + 1}>`
  const placeSubject = `<Subject ${faces.length + things.length + 1}>`
  const placePicture = `<Picture ${faces.length + things.length + 1}>`
  // a face's names (its own, its role's and any other the words use) become its Subject: longest first
  // (a whole name in any case, "close-up van mila"; one word of a longer name only with its capital, so "Old Man"
  // never turns "an old workbench" into a Subject)
  const swaps = faces
    .flatMap((f, i) => [f, ...(aliases[f] || [])].flatMap((n) => {
      const whole = String(n || '').trim().replace(/\s+/g, ' ')
      const words = whole.split(' ').filter((w) => w.length >= 2 && w !== whole && !/^(?:the|a|an|de|het|een|mr|mrs|ms|dr)$/i.test(w))
      return [[whole, true], ...words.map((w) => [w, false])].map(([n, any]) => ({ n, any, s: `<Subject ${i + 1}>` }))
    }))
    .filter((x) => x.n)
    .sort((a, b) => b.n.length - a.n.length)
  const subjects = (text) => {
    let t = String(text || '')
    for (const { n, any, s } of swaps) t = t.replace(new RegExp(`(?:\\bthe\\s+)?(?<![\\p{L}\\p{N}<])${esc(n)}(?![\\p{L}\\p{N}>])`, 'giu'), (m) => (any || /^\p{Lu}/u.test(m.replace(/^the\s+/i, '')) ? s : m))
    return t.replace(/(<Subject \d+>)(?:\s+\1)+/g, '$1')
  }
  const who = presentOf({ present, faces, others })
  const label = (n) => subjectOf.get(firstWord(n)) || n
  // the framing: the camera's shot size ("a close-up of <Subject 1>"), with the people in it when it names nobody
  let frame = subjects(stillFraming(camera)) || 'medium shot'
  if (/^(?:wide|medium|medium wide|extreme wide|full|long)$/i.test(frame)) frame += ' shot'
  const inFrame = who.map(label)
  if (inFrame.length && !/<Subject \d+>|\b(?:of|on|with)\b/.test(frame)) frame += ` of ${listed(inFrame)}`
  const article = /^(?:a|an|the)\s/i.test(frame) ? '' : /^[aeiou]/i.test(frame) ? 'an ' : 'a '
  const setting = place ? `, set in ${place}${time ? `, ${time.toLowerCase()}` : ''}` : ''
  const outfit = new Map(outfits.map(([n, o]) => [firstWord(n), bare(o)]))
  const moment = firstMoment(action)
  return [
    ...faces.map((f, i) => `The person in <Picture ${i + 1}> is <Subject ${i + 1}>.`),
    ...things.map((t, i) => `${cap(t.name)} in <Picture ${faces.length + i + 1}> is ${thingSubject(i)}.`),
    placeRef ? `The surroundings in ${placePicture} are ${placeSubject}.` : '',
    `The target image is a cinematic film still: ${article}${frame}${setting}.`,
    ...faces.map((f, i) => `<Subject ${i + 1}> is partially preserved; the face, hair and identity remain, while the pose, framing and light change.${outfit.has(firstWord(f)) ? ` <Subject ${i + 1}> wears ${subjects(outfit.get(firstWord(f)))}.` : ''}`),
    ...things.map((t, i) => `${thingSubject(i)} is partially preserved; its shape, colours, materials${t.kind === 'product' ? ', label and logo' : ' and markings'} remain, while its position and light change${t.kind === 'product' ? '' : ' to fit the shot'}.`),
    placeRef ? `${placeSubject} serves as a weak reference for the surroundings: its materials, light and colours carry over, with freely adapted forms, and the viewpoint follows the shot.` : '',
    ...others.map((o) => `${o.name} is also in the image${o.description ? `: ${bare(o.description)}` : ''}.`),
    ...outfits.filter(([n]) => !subjectOf.has(firstWord(n))).map(([n, o]) => `${n} wears ${bare(o)}.`),
    ...thingWords.filter((t) => t.description).map((t) => `${cap(t.name)}: ${bare(t.description)}.`),
    moment ? `${subjects(bare(moment))}.` : '',
    staging ? `${subjects(bare(staging))}.` : '',
    place && description ? `${place}${time ? `, ${time.toLowerCase()}` : ''}: ${bare(description)}.` : '',
    look ? `Look: ${bare(look)}.` : 'Natural light, realistic, shallow depth of field.',
    'The image shows one frozen moment: the opening of the shot.',
    onlyPeople(who, animals, label),
    'One single frame: no split screen, no collage and no borders. The image contains no text, letters or numbers, and no written words on screens, signs or paper.'
  ]
    .filter(Boolean)
    .join(' ')
}

// Text cut to at most max characters at the end of a sentence (a place's look ended mid-sentence at a hard cut).
const sentences = (t, max) => (t.length <= max ? t : (t.slice(0, max).match(/^[\s\S]*[.!?](?=\s|$)/)?.[0] || t.slice(0, max)).trim())
// A prop on its own, for the look book: kept exactly in every shot that shows it.
export function propPrompt({ name, description, look }) {
  return [
    `Product photograph of ${name || 'the prop'}${description ? `: ${String(description).replace(/[.\s]+$/, '')}` : ''}.`,
    'Alone on a plain light grey background, centred, the whole object in view, soft even studio light.',
    look ? `Look: ${look}.` : 'Realistic.',
    'Only this one object: no people, no hands, no copies of it, no text, no labels, no logos. One single frame.'
  ]
    .filter(Boolean)
    .join(' ')
}
// The props that matter (the look book): the writer names them from the script, each with one fixed look.
export const PROPS_RULES = `You are the art department of a short film. From the script:
1. props: list the 1 to 4 physical objects that matter: ones the story turns on, or that appear in more than one shot. Not people, clothes, places, buildings or furniture. For each, give its name as the script calls it ("the blue bowl"), its look in one sentence: colour, material, shape, size and finish, so it can be made the same in every shot, and its other names: the other words the script uses for it, in the script's own language too ("bowl", "dish", "kom"), or an empty list. If no object matters, give an empty list.
2. places: for each place you are given, its look in one or two sentences, so it can be drawn once and kept the same in every shot: what kind of place it is, what is in it and where, the materials, the light and the weather at that time of day. No people, and no signs or lettering.
Use what the script says; where it says nothing, choose something plain that fits. Answer with JSON only.`
export const PROPS_SCHEMA = {
  type: 'object',
  properties: {
    props: { type: 'array', maxItems: 4, items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, aliases: { type: 'array', maxItems: 6, items: { type: 'string' } } }, required: ['name', 'description', 'aliases'] } },
    places: { type: 'array', maxItems: 12, items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name', 'description'] } }
  },
  required: ['props', 'places']
}
// The take the reviewer picks from its reviews (review.js) and the ranking: usable over usable with fixes over redo,
// fewer unmet problems, then the ranking's score. { n, verdict, allRedo } or null.
export function bestTake(reviews = {}, ranking = null) {
  const V = { usable: 3, usable_with_fixes: 2, redo: 0 }
  const list = Object.entries(reviews || {}).filter(([k, r]) => /^\d+$/.test(k) && r?.verdict)
  if (!list.length) return null
  const rank = (n) => Number(ranking?.takes?.find((t) => String(t.candidate) === String(n))?.score) || 0
  const score = ([n, r]) => (V[r.verdict] ?? 1) - 0.4 * (r.issues || []).filter((x) => x.unmet).length - 0.1 * (r.issues || []).length + 0.5 * rank(n)
  const [n, r] = list.sort((a, b) => score(b) - score(a))[0]
  return { n: Number(n), verdict: r.verdict, allRedo: list.every(([, x]) => x.verdict === 'redo') }
}

// The empty place, drawn once so every sketch there shares its room, light and colours.
export function placePrompt({ place, time, description, look }) {
  return [
    `Cinematic film still, wide establishing shot of ${place || 'the place'}${time ? `, ${time.toLowerCase()}` : ''}.`,
    description ? `${description}.` : '',
    'Nobody in it: an empty set, ready for the actors.',
    'No signs, no lettering and no words anywhere in the picture.',
    look ? `Look: ${look}.` : 'Natural light, realistic.',
    'One single frame: no split screen, no collage, no text, no captions, no borders.'
  ]
    .filter(Boolean)
    .join(' ')
}

// A made-up person's face, drawn once so they look the same in every sketch and shot.
export function facePrompt({ role, description, look, outfit }) {
  return [
    `Cinematic film still, head-and-shoulders portrait of ${role || 'a person'}${description ? `: ${String(description).replace(/[.\s]+$/, '')}` : ''}.`,
    'Facing the camera, a calm everyday expression, the whole face clear and evenly lit, a plain soft background.',
    outfit ? `Wearing ${String(outfit).replace(/[.\s]+$/, '')}.` : '',
    look ? `Look: ${look}.` : 'Natural light, realistic skin.',
    'One person only. One single frame: no split screen, no collage, no text, no captions, no borders.'
  ]
    .filter(Boolean)
    .join(' ')
}

// More views of a place from its photo, so a shot from another angle still finds the same room: the QMA camera
// angles LoRA on Qwen Image 2.1's edit (gribbliest/qwen-image-2.1-qma-camera-angles, Apache-2.0), with camera-only
// prompts as its card advises. Tested on a living room (2026-11-01): the quarter turn, the side and the wide view
// are real camera moves in the same room; its "back view" kept facing the windows, so there is no reverse.
// (Without the LoRA, Flux 3 Klein and Qwen 2.1 edits redrew the same view whatever the words said.)
export const ANGLES = {
  quarter: '<qma> front-right quarter view eye-level shot medium shot',
  side: '<qma> left side view eye-level shot medium shot',
  wide: '<qma> front view eye-level shot wide shot'
}
// Which picture of a place suits a shot: the wide view for a wide or establishing shot; for a camera turned away
// from the photo's direction on its staging board (or words like reverse, side, profile), the side view; for a slight
// turn (or over-the-shoulder, three-quarter), the quarter view; else the place's own photo.
export function placePicture(loc, sh = {}) {
  const has = (f) => f && fs.existsSync(f)
  const main = (loc?.pictures || []).find(has) || null
  // (an angle drawn from an older photo no longer matches the place)
  const view = (v) => (loc?.angles || []).find((a) => a.view === v && has(a.file) && (!a.from || a.from === main))?.file || null
  const words = sh.camera || ''
  const raw = sh.stage?.camera ? ((((Number(sh.stage.camera.facing) || 0) % 360) + 360) % 360) : null
  const turn = raw == null ? 0 : Math.min(raw, 360 - raw)
  if (/\b(wide|establishing|extreme long|long shot)\b/i.test(words)) return view('wide') || main
  if (turn > 70 || /\b(reverse|side|profile)\b/i.test(words)) return view('side') || main
  if (turn >= 20 || /\b(over the shoulder|over-the-shoulder|three-quarter|quarter)\b/i.test(words)) return view('quarter') || main
  return main
}

// An animatic's timing: each shot holds for its length (longer when its line runs longer), in script order.
export function animaticPlan(scenes) {
  let at = 0
  return scenes.flatMap((sc) =>
    sc.shots.map((sh, i) => {
      const seconds = +Math.max(sh.seconds || 5, sh.voiceLine?.duration ? sh.voiceLine.duration + 0.4 : 0).toFixed(2)
      const row = { shot: sh.id, scene: sc.heading, n: i + 1, at: +at.toFixed(2), seconds, sketch: sh.sketch && !sh.sketchStale ? sh.sketch : null, line: sh.line ? `${sh.speaker ? `${nameCase(sh.speaker)}: ` : ''}${sh.line}` : '', action: sh.action || '', voice: sh.voiceLine?.file || null }
      at += seconds
      return row
    })
  )
}

export class Productions {
  // studio: () => the current Studio. voices: () => the voice engine (or null). images: () => Images (sketches).
  // edits: Edits. localCopy(file): an output as a file on this PC. onChange(id): a production changed
  // (breakdown progress, renders). loras: () => the LoRAs on this PC (civitai.js), for the family of each picture LoRA.
  constructor({ dataDir, studio, voices = () => null, images = () => null, previs = () => null, catalog = () => null, edits, localCopy, onChange = () => {}, model = () => DEFAULT_LOCAL_MODEL, writer = () => ({ engine: 'local' }), capture = null, queue = () => null, reviewer = () => null, jobStarted = () => {}, oneAtATime = () => false, loras = () => null }) {
    this.dir = path.join(dataDir, 'productions')
    // the take reviewer (review.js) and what it and the look book are doing (agentic phase 1)
    this.reviewer = reviewer
    this.looking = new Set() // production ids whose look book is being made
    this.reviewing = new Set() // shot ids being reviewed
    this.editing = new Map() // production id -> { round, stage } while the editor cuts it (agentic phase 2)
    // the director (agentic phase 3): its timers, the films whose step is running, how often it looks, and who hears
    // of the jobs it starts (the window's list of jobs to watch)
    this.directors = new Map()
    this.directingBusy = new Set()
    this.directorEvery = 10000
    // One thing at a time (low memory, GitHub #77): Settings' switch, the turns in order, how many are thinking now
    // (main/index.js holds the queue's ComfyUI lane while any are), how often a turn asks ComfyUI if it is free, and
    // what lets the local model go afterwards (tests put stand-ins here)
    this.oneAtATime = oneAtATime
    this.turns = Promise.resolve()
    this.thinking = 0
    this.idleEvery = 3000
    this.unloadWriter = unloadOllama
    this.jobStarted = jobStarted
    this.studio = studio
    this.queue = queue // the queue (queue.js), for paid shots: queuePaid lines them up, the window OKs them
    this.voices = voices
    this.previs = previs // the staging board in motion (previs.js), for shots whose camera arcs
    this.images = images
    this.loras = loras
    this.catalog = catalog // the ready-made characters, for faces of presets that have none of their own
    this.edits = edits
    this.localCopy = localCopy
    this.onChange = onChange
    this.model = model // the local model, for scripts and storyboard plans
    this.writer = writer // the prompt writer chosen in Settings ({ engine, model }), for each shot's H3 prompt
    this.seedWriter = writeSeedance // MAGI-2 and Seedance shots' writer (seedwriter.js); tests put a stand-in here
    this.askWriter = askWriter // the writer for a commercial's script (filmcraft.js); tests put a stand-in here
    this.capture = capture // (url, outDir) -> a captured website (sitecapture.js), for a commercial's "Start from my website"
    this.running = new Map() // production id -> breakdown promise
    this.writing = new Set() // production ids whose script is being written
    this.filming = new Map() // production id -> { speaking: shot id or null, waiting: Set of shot ids } while lines are said
    this.retrying = new Set() // production ids whose failed shots are being sent again (retryFailed)
  }

  file = (id) => path.join(this.dir, `${id}.json`)
  list() {
    if (!fs.existsSync(this.dir)) return []
    return fs
      .readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(this.dir, f), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => {
        const shots = p.scenes.flatMap((s) => s.shots)
        // its cover: a storyboard sketch, else the look book's first place or prop picture (the Continue posters)
        const pic = (xs) => (xs || []).flatMap((x) => x.pictures || []).find((f) => f && fs.existsSync(f))
        // the one the person picked comes first
        const own = p.cover && fs.existsSync(p.cover) ? p.cover : null
        return { id: p.id, kind: p.kind === 'ad' ? 'ad' : p.kind === 'open' ? 'open' : 'short', files: (p.files || []).length, name: p.name, logline: p.logline, aspect: p.aspect, step: p.step || (shots.length ? 'board' : p.scenes.length ? 'cast' : 'idea'), scenes: p.scenes.length, shots: shots.length, cover: own || shots.find((s) => s.sketch)?.sketch || pic(p.locations) || pic(p.props) || null, coverPicked: !!own, editId: p.editId || null, editorCut: !!p.editor?.rounds?.length, updatedAt: p.updatedAt }
      })
  }
  get(id) {
    const p = readJson(this.file(id), null)
    if (!p) throw new Error(`No project ${id}`)
    return p
  }
  // keep: leave updatedAt as it was (a new cover isn't work on the film, so it doesn't move it up the Continue row)
  write(p, { keep = false } = {}) {
    if (!keep || !p.updatedAt) p.updatedAt = now()
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(`${this.file(p.id)}.tmp`, JSON.stringify(p, null, 2))
    fs.renameSync(`${this.file(p.id)}.tmp`, this.file(p.id))
    return p
  }
  // kind: 'short' (a short film) or 'ad' (a commercial, wizard plan W2: its brief in p.ad, adbrief.js)
  // kind 'open': an empty project, a folder of files with no steps yet; it picks a kind later (update { kind }) or never
  create({ kind = 'short', name, logline = '', aspect, targetSeconds, script = '', ad = null } = {}) {
    const isAd = kind === 'ad'
    const isOpen = kind === 'open'
    const brief = isAd ? adBrief(ad || {}) : null
    name = name || (isAd ? 'Untitled commercial' : isOpen ? 'Untitled project' : 'Untitled film')
    aspect = aspect || (isAd ? PLATFORMS[brief.platform].aspect : '16:9')
    targetSeconds = targetSeconds || (isAd ? 15 : 120)
    if (!ASPECTS[aspect]) throw new Error(`aspect must be ${Object.keys(ASPECTS).join(', ')}.`)
    const p = { id: randomUUID().slice(0, 8), kind: isAd ? 'ad' : isOpen ? 'open' : 'short', name, logline, aspect, targetSeconds, step: 'idea', createdAt: now(), cast: [], locations: [], props: [], look: { notes: '', loras: [] }, script: { text: script }, scenes: [], breakdown: null, editId: null, files: [], ...(isAd ? { ad: brief } : {}) }
    if (script) Object.assign(p, this.parsed(p, script))
    return this.write(p)
  }
  remove(id) {
    fs.rmSync(this.file(id), { force: true })
    return true
  }

  // The brief and the assets: any of name, logline, aspect, targetSeconds, look, cast, locations, props, step.
  update(id, patch) {
    const p = this.get(id)
    const oldOutfits = new Map((p.cast || []).map((c) => [first(c.as), String(c.outfit || '').trim()]))
    const oldAngles = new Map((p.locations || []).map((l) => [l.id, l.angles || []]))
    const oldVoices = new Map((p.cast || []).filter((c) => !c.characterId && c.voice).map((c) => [first(c.as), c.voice]))
    for (const k of ['name', 'logline', 'aspect', 'targetSeconds', 'look', 'cast', 'locations', 'props', 'step']) if (patch[k] !== undefined) p[k] = patch[k]
    // an empty project picks its kind once: a short film or a commercial (its files and name stay)
    if (patch.kind !== undefined && patch.kind !== p.kind) {
      if (p.kind !== 'open') throw new Error('Only an empty project can pick a kind.')
      if (!['short', 'ad'].includes(patch.kind)) throw new Error('kind must be short or ad.')
      p.kind = patch.kind
      p.step = 'idea'
      if (p.kind === 'ad') {
        p.ad = adBrief({})
        if (patch.aspect === undefined) p.aspect = PLATFORMS[p.ad.platform].aspect
        if (!patch.targetSeconds) p.targetSeconds = 15
      }
    }
    // a commercial's brief: product, call to action, where it runs, brand (adbrief.js). Where it runs sets the shape,
    // and the product's line is the idea the rest of the wizard reads.
    if (patch.ad !== undefined) {
      if (p.kind !== 'ad') throw new Error('Only a commercial has a product brief.')
      const before = adBrief(p.ad)
      p.ad = adBrief({ ...before, ...patch.ad, product: { ...before.product, ...(patch.ad.product || {}) }, cta: { ...before.cta, ...(patch.ad.cta || {}) }, brand: { ...before.brand, ...(patch.ad.brand || {}) } })
      if (patch.ad.platform && patch.aspect === undefined) p.aspect = PLATFORMS[p.ad.platform].aspect
      if (patch.logline === undefined) p.logline = adLogline(p.ad)
    }
    // the film's own models and speed (GitHub #34): picture: a picture family id or 'auto'; speed: a preset or null
    if (patch.settings !== undefined) {
      const s = { ...(p.settings || {}), ...(patch.settings || {}) }
      if (s.speed != null && !isSpeed(s.speed)) throw new Error(`speed must be one of ${SPEED_IDS.join(', ')}, or null for each shot's own.`)
      if (s.video != null && !['h3', 'ltx'].includes(s.video)) throw new Error('video must be h3 or ltx.')
      // spend: the most a film's paid suggestions may come to, per money (filmmodels.js applySuggestions); none: never applied
      const limit = (x) => (Number(x) > 0 ? Math.round(Number(x) * 100) / 100 : undefined)
      const spend = Object.fromEntries(['comfyUsd', 'hfCredits', 'hfKeyUsd', 'falUsd'].map((k) => [k, limit(s.spend?.[k])]).filter(([, x]) => x !== undefined))
      // pictureLoras: LoRAs for every picture drawn for the film (GitHub #128); a picked model of another family keeps
      // them on the list, they just aren't sent (pictureLoras())
      const loras = pictureLoraList(s.pictureLoras)
      const before = p.settings?.pictureLoras || []
      // pictureModel: one checkpoint of the picked family instead of its first (GitHub #128), for a fine-tune next to
      // the original. Only with a picked family; picking another family drops it unless the same change names one.
      const picture = typeof s.picture === 'string' && s.picture ? s.picture : 'auto'
      const famChanged = picture !== (p.settings?.picture || 'auto')
      const beforeModel = p.settings?.pictureModel || null
      // the window sends every setting back, so only a checkpoint that differs from the one before counts as given anew
      const givenNew = patch.settings?.pictureModel !== undefined && (patch.settings.pictureModel || null) !== beforeModel
      const pictureModel = picture !== 'auto' && (!famChanged || givenNew) && typeof s.pictureModel === 'string' && s.pictureModel.trim() ? s.pictureModel.trim() : null
      p.settings = { picture, speed: s.speed || null, video: s.video || 'h3', ...(Object.keys(spend).length ? { spend } : {}), ...(LINE_MODES.includes(s.lineMode) ? { lineMode: s.lineMode } : {}), ...(loras.length ? { pictureLoras: loras } : {}), ...(pictureModel ? { pictureModel } : {}) }
      // sketches drawn with the old list are older than the film now, as after an outfit change (a shot with its own list keeps its sketch)
      if (!sameLoras(before, loras)) for (const sc of p.scenes || []) for (const sh of sc.shots || []) if ((sh.sketch || sh.sketchSet) && !Array.isArray(sh.sketchLoras)) sh.sketchStale = true
      // and every sketch drawn with another checkpoint of the same family (a new family asks to redraw in the window)
      if (!famChanged && beforeModel !== pictureModel) for (const sc of p.scenes || []) for (const sh of sc.shots || []) if (sh.sketch || sh.sketchSet) sh.sketchStale = true
    }
    // the cut's one music track ({ file, name, volume } or null) and the crew's settings ({ review: false } turns the
    // take reviewer off for this film)
    if (patch.music !== undefined) p.music = patch.music?.file ? { file: String(patch.music.file), name: String(patch.music.name || path.basename(patch.music.file)), volume: Math.min(1, Math.max(0.05, Number(patch.music.volume) || 0.4)) } : null
    if (patch.crew !== undefined) p.crew = { ...(p.crew || {}), ...(patch.crew || {}) }
    if (!ASPECTS[p.aspect]) throw new Error(`aspect must be ${Object.keys(ASPECTS).join(', ')}.`)
    if (!STEPS.includes(p.step || 'idea')) throw new Error(`step must be ${STEPS.join(', ')}.`)
    // a place keeps its drawn angles when the new list doesn't give them
    // sketchEn: its words in English for sketches, kept until they change (GitHub #118)
    const enOf = (l) => (l.sketchEn?.key ? { sketchEn: l.sketchEn } : {})
    p.locations = (p.locations || []).map((l) => ({ id: l.id || id6(), name: l.name || 'Location', description: l.description || '', pictures: l.pictures || [], angles: l.angles || oldAngles.get(l.id) || [], ...enOf(l) }))
    // outfit: what they wear in this film, in every sketch and shot of them (GitHub #37)
    p.cast = (p.cast || []).map((c) => ({ ...(c.characterId ? { characterId: c.characterId, as: c.as } : { as: c.as, characterId: null, description: c.description || '', face: c.face || null }), ...(String(c.outfit || '').trim() ? { outfit: String(c.outfit).trim() } : {}), ...enOf(c) }))
    // aliases: the prop's other names, so a shot that calls the bike "bicycle" or "fiets" still finds it (GitHub #119)
    // someone the person took out (leaveOut) and then cast again is back in the film
    if (p.leftOut) p.leftOut = p.leftOut.filter((n) => !p.cast.some((c) => first(c.as) === first(n)))
    p.props = (p.props || []).map((l) => ({ id: l.id || id6(), name: l.name || 'Prop', description: l.description || '', pictures: l.pictures || [], ...(aliasList(l).length ? { aliases: aliasList(l) } : {}), ...enOf(l) }))
    // a changed outfit: their sketches redraw, and their shot prompts were written for the old clothes
    const changed = p.cast.filter((c) => (oldOutfits.get(first(c.as)) || '') !== (c.outfit || '')).map((c) => first(c.as))
    if (changed.length) this.markOutfitShots(p, changed)
    // a made-up role's voice (#121) stays with the role: { voiceId } from the Voices library, or { sample }; a cast
    // entry sent without voice keeps the one it had, voice: null takes it off
    p.cast = p.cast.map((c) => {
      if (c.characterId) return c
      const given = (patch.cast || []).find((x) => x && !x.characterId && first(x.as) === first(c.as))
      const v = given && 'voice' in given ? given.voice : oldVoices.get(first(c.as))
      return v && (v.voiceId || v.sample) ? { ...c, voice: { ...(v.voiceId ? { voiceId: String(v.voiceId) } : { sample: String(v.sample) }), name: String(v.name || ''), language: v.language || null, ...(v.seconds ? { seconds: Number(v.seconds) } : {}) } } : c
    })
    return this.write(p)
  }
  // Shots that show or hear these people (first names): their sketches marked to redraw, their prompts to write again.
  markOutfitShots(p, names) {
    const presetNames = (c) => [c.as, this.character(c.characterId)?.name].filter(Boolean).map(first)
    const all = new Set(p.cast.filter((c) => names.includes(first(c.as))).flatMap(presetNames))
    for (const sc of p.scenes || [])
      for (const sh of sc.shots || [])
        if ([sh.speaker, ...(sh.characters || []), this.character(sh.character)?.name].some((n) => n && all.has(first(n)))) {
          if (sh.sketch || sh.sketchSet) sh.sketchStale = true
          if (sh.prompt) sh.outfitStale = true
        }
  }
  // The shots written before an outfit changed (outfitStale), written again with it. Returns how many.
  // Also the shots written for the other video model (a film switched between H3 and LTX 2.5).
  async rewriteOutfitShots(id) {
    const p = this.get(id)
    const todo = p.scenes.flatMap((sc) => sc.shots.filter((sh) => sh.outfitStale || this.writtenForOther(p, sh)).map((sh) => [sc.id, sh.id]))
    const cpu = await this.studio().gpuBusy().catch(() => false)
    let n = 0
    for (const [sid, shid] of todo) if (await this.writeShotPrompt(id, sid, shid, { cpu }).then(() => true, () => false)) n++
    return { rewritten: n, of: todo.length }
  }

  // A shot whose prompt was written for the other video model: H3 reads sections and tags, LTX one paragraph.
  writtenForOther(p, sh) {
    return !!String(sh.prompt || '').trim() && (sh.promptFor || 'h3') !== promptTarget(p, sh)
  }

  // ---------- outfits (GitHub #37) ----------
  // Everyone in the film (who speaks, plus the cast), as names.
  roles(p) {
    const speakers = [...new Set((p.scenes || []).flatMap((s) => (s.elements || []).filter((e) => e.type === 'dialogue').map((e) => e.who)))]
    return [...speakers, ...(p.cast || []).filter((c) => !speakers.some((s) => first(s) === first(c.as))).map((c) => c.as)].filter(Boolean)
  }
  // The writer, as the film's costume designer, gives everyone one outfit for the film from the script, so the same
  // clothes are drawn in every sketch and filmed in every shot. Fills only empty outfits unless redo.
  async writeOutfits(id, { redo = false, cpu, note = '' } = {}) {
    let p = this.get(id)
    const roles = this.roles(p)
    const want = roles.filter((r) => redo || !this.outfitOf(p, r))
    if (!want.length) return { written: 0, outfits: [] }
    const who = roles.map((r) => {
      const c = p.cast.find((x) => first(x.as) === first(r))
      const ch = c?.characterId ? this.character(c.characterId) : null
      return `- ${r}${ch ? ` (played by ${ch.name}${ch.description ? `: ${ch.description}` : ''})` : c?.description ? `: ${c.description}` : ''}${this.outfitOf(p, r) && !want.includes(r) ? ` (already wears: ${this.outfitOf(p, r)})` : ''}`
    })
    const script = (p.scenes || []).map((s) => `${s.heading || s.location || ''}\n${sceneText(s)}`).join('\n\n').slice(0, 14000)
    const system = `You are a film's costume designer. For each person listed, write what they wear in this film in one line: the specific garments, their colours and materials, and anything they always carry or wear (glasses, a watch, a bag), from the script and what's known about them, so an AI video model draws exactly the same clothes in every shot. Concrete and visual, 8 to 24 words, no brand names, no other people's names, nothing about their face or body. Fit the story, the place, the weather and the time. If their clothes change during the script, describe what they wear first.`
    const user = [`Film: ${p.name}${p.logline ? `. ${p.logline}` : ''}`, lookWords(p.look) ? `Look: ${lookWords(p.look)}` : '', note ? `The director's note (follow it where it is about clothes): ${note}` : '', `People (write an outfit for: ${want.join(', ')}):`, ...who, '', `Script:\n${script}`].filter(Boolean).join('\n')
    const schema = { type: 'object', properties: { people: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', maxLength: 60 }, outfit: { type: 'string', maxLength: 240 } }, required: ['name', 'outfit'] } } }, required: ['people'] }
    const out = await askWriter(this.writer(), { system, user, schema, cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)), temperature: 0.4 })
    const got = new Map((out?.people || []).filter((x) => String(x?.outfit || '').trim()).map((x) => [first(x.name), String(x.outfit).trim().replace(/\s+/g, ' ')]))
    const written = []
    p = this.get(id)
    const cast = [...p.cast]
    for (const r of want) {
      const o = got.get(first(r))
      if (!o) continue
      const i = cast.findIndex((c) => first(c.as) === first(r))
      if (i >= 0) cast[i] = { ...cast[i], outfit: o }
      else cast.push({ as: r, characterId: null, description: '', face: null, outfit: o })
      written.push({ name: r, outfit: o })
    }
    if (written.length) this.update(id, { cast })
    return { written: written.length, outfits: written }
  }


  // ---------- script ----------
  // New script text: scenes are re-read from it. Scenes that already have shots keep them when their heading
  // is unchanged, so editing one scene doesn't throw away the others.
  setScript(id, text) {
    const p = this.get(id)
    return this.write(Object.assign(p, this.parsed(p, text)))
  }
  parsed(p, text) {
    const s = parseScript(text)
    const old = new Map((p.scenes || []).map((x) => [x.heading, x]))
    const scenes = s.scenes.map((sc) => {
      const prev = old.get(sc.heading)
      const same = prev && JSON.stringify(prev.elements) === JSON.stringify(sc.elements)
      return { id: prev?.id || id6(), heading: sc.heading, location: sc.location, time: sc.time, elements: sc.elements, shots: same ? prev.shots : [], stale: !!prev && !same && prev.shots.length > 0 }
    })
    // the cast: any speaker who matches a character preset joins it, and so does a preset named in the action
    const presets = this.studio().characters()
    const cast = [...(p.cast || [])]
    const firstName = (n) => n.split(/\s+/)[0].toLowerCase()
    for (const who of s.speakers) {
      const c = presets.find((x) => firstName(x.name) === firstName(who))
      if (c && !cast.some((x) => x.characterId === c.id)) cast.push({ characterId: c.id, as: who })
    }
    const action = s.scenes.flatMap((sc) => sc.elements.filter((e) => e.type === 'action').map((e) => e.text)).join('\n')
    // (only for a first script, so someone taken out of the cast stays out when the script is edited)
    for (const c of (p.scenes || []).length ? [] : presets) {
      const name = c.name.split(/\s+/)[0]
      if (name.length > 1 && !cast.some((x) => x.characterId === c.id) && new RegExp(`\\b${name.replace(/[^\w]/g, '')}\\b`).test(action)) cast.push({ characterId: c.id, as: name })
    }
    // locations from the headings
    const locations = [...(p.locations || [])]
    for (const sc of scenes) if (sc.location && !locations.some((l) => l.name.toLowerCase() === sc.location.toLowerCase())) locations.push({ id: id6(), name: sc.location, description: '', pictures: [] })
    // a commercial's script is checked for anything the person never said, on every save (adbrief.js inventedClaims)
    const claims = p.kind === 'ad' ? { claims: inventedClaims(text, p.ad) } : {}
    return { script: { text, updatedAt: now(), ...claims }, scenes, cast, locations, ...(s.title && (!p.name || p.name === 'Untitled film' || p.name === 'Untitled commercial') ? { name: s.title } : {}) }
  }

  // A first draft of the script from the idea (the logline, or idea), the cast and the target length, by the
  // local writer. It replaces the script, so the page asks before writing over one.
  async writeScript(id, opts = {}) {
    if (this.writing.has(id)) throw new Error('The script is already being written.')
    this.writing.add(id)
    this.onChange(id)
    try {
      return await this.draftScript(id, opts)
    } finally {
      this.writing.delete(id)
      this.onChange(id)
    }
  }
  async draftScript(id, { idea } = {}) {
    const p = this.get(id)
    if (p.kind === 'ad') return this.draftAd(p)
    const brief = String(idea || p.logline || '').trim()
    if (!brief) throw new Error('Say what the film is about first.')
    const castNames = p.cast.map((c) => this.character(c.characterId)?.name || c.as).filter(Boolean)
    const beats = Math.max(3, Math.round(p.targetSeconds / 4))
    const user = [
      `Idea: ${brief}`,
      p.name && p.name !== 'Untitled film' ? `Title: ${p.name}` : '',
      castNames.length ? `Cast: ${castNames.join(', ')}` : '',
      `Beats: exactly ${beats} in all, for about ${p.targetSeconds} seconds of film.`,
      lookWords(p.look) ? `Look: ${lookWords(p.look)}` : ''
    ]
      .filter(Boolean)
      .join('\n')
    const out = await askWriter(this.writer(), { system: SCRIPT_RULES, user, schema: scriptSchema(beats), cpu: await this.studio().gpuBusy().catch(() => false), temperature: 0.6 })
    if (p.name && p.name !== 'Untitled film') out.title = ''
    const q = this.setScript(id, scriptText(out))
    // the writer's one line on each place fills a place the person hasn't described yet
    const looks = new Map((out.scenes || []).filter((s) => s.place && s.looks?.trim()).map((s) => [String(s.place).trim().toLowerCase(), s.looks.trim()]))
    if (!q.locations.some((l) => !l.description && looks.has(l.name.toLowerCase()))) return q
    return this.write({ ...q, locations: q.locations.map((l) => (l.description ? l : { ...l, description: looks.get(l.name.toLowerCase()) || '' })) })
  }

  // A commercial's script: the ad writer's five parts from the brief, then a check that it says nothing the person
  // didn't (inventedClaims). One more try when it does; anything left is kept in script.claims and shown on the
  // Story step, never hidden.
  async draftAd(p) {
    const a = adBrief(p.ad)
    if (!a.product.name || !a.product.what) throw new Error('Say what you’re selling and what it does first.')
    const beats = Math.max(3, Math.min(15, Math.round(p.targetSeconds / 4)))
    const cpu = await this.studio().gpuBusy().catch(() => false)
    const ask = (extra = '') => this.askWriter(this.writer(), { system: AD_RULES, user: adUser(p, beats) + extra, schema: scriptSchema(beats), cpu, temperature: 0.5 })
    let out = await ask()
    let claims = inventedClaims(scriptText(out), a)
    if (claims.length) {
      try {
        const again = await ask(`\n\nYour last draft said things the person never told you: ${claims.map((c) => `"${c.words}" (${c.what})`).join(', ')}. Write it again without them.`)
        const left = inventedClaims(scriptText(again), a)
        if (left.length <= claims.length) (out = again), (claims = left)
      } catch {}
    }
    out.title = ''
    // setScript checks the final text again (and keeps what it finds in script.claims)
    return this.setScript(p.id, scriptText(out))
  }

  // A commercial's product in a shot: its photos (two at most) when the shot names the product, or the word product,
  // or it's the last shot (the call to action shows it). [{ name, file }]
  // The film's props a shot shows (sketchplan.js shotProps: its words name them, by the head of the name, a compound
  // like "mountainbike", or one of the prop's other names, prompt included; or the person added it on the shot):
  // [{ name, description, file }], file the prop's picture when it has one (the look book draws it).
  propsNamed(p, sh) {
    return shotProps(p.props, sh)
      .map((x) => ({ id: x.id, name: x.name, description: x.description || '', file: (x.pictures || []).find((f) => fs.existsSync(f)) || null }))
  }
  // A shot's things kept exactly as in their pictures: a commercial's product, then the props it names.
  thingsIn(p, sh) {
    return [...this.productIn(p, sh).map((x) => ({ ...x, kind: 'product' })), ...this.propsNamed(p, sh).filter((x) => x.file).map((x) => ({ ...x, kind: 'prop' }))]
  }
  productIn(p, sh) {
    if (p.kind !== 'ad') return []
    const a = adBrief(p.ad)
    const pics = a.product.pictures.filter((f) => fs.existsSync(f)).slice(0, 2)
    if (!pics.length || !a.product.name) return []
    const text = [sh.action, sh.staging, sh.camera, sh.ends, sh.line].filter(Boolean).join(' ').toLowerCase()
    const words = a.product.name.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
    const last = p.scenes.at(-1)?.shots.at(-1)?.id === sh.id
    const named = text.includes(a.product.name.toLowerCase()) || words.some((w) => new RegExp(`\\b${w.replace(/[^\w]/g, '')}\\b`).test(text)) || /\bproduct\b/.test(text)
    return named || last ? pics.map((file) => ({ name: a.product.name, file })) : []
  }

  // "Start from my website": the site is read (sitecapture.js, through the window) and fills the commercial's brief
  // and brand kit with the site's own words, pictures, logo and colours. Nothing is invented: the product's line is
  // the site's own description, and every field stays the person's to change.
  async fromWebsite(id, url) {
    const p = this.get(id)
    if (p.kind !== 'ad') throw new Error('Only a commercial starts from a website.')
    if (!this.capture) throw new Error('Reading a website needs the IV Studio window.')
    const site = await this.capture(url, path.join(this.dir, id, 'site'))
    const a = adBrief(p.ad)
    const host = (() => {
      try {
        return new URL(site.url || site.requested).hostname.replace(/^www\./, '')
      } catch {
        return ''
      }
    })()
    const name = String(site.siteName || site.title || host || '').split(/\s+[|\-–—]\s+/)[0].trim().slice(0, 80)
    const logo = (site.captures || []).find((c) => c.name === 'logo')?.file || null
    const hex = (c) => {
      const m = String(c || '').match(/^#([0-9a-f]{6})$/i) || String(c || '').match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i)
      if (m && m.length === 2) return `#${m[1]}`.toLowerCase()
      if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase()
      const rgb = String(c || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
      return rgb ? `#${rgb.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}` : null
    }
    const colors = [...new Set([site.themeColor, ...(site.colors || []).map((c) => (typeof c === 'string' ? c : c?.color || c?.value))].map(hex).filter(Boolean))].slice(0, 2)
    const font = (site.fonts || []).map((f) => String(typeof f === 'string' ? f : f?.family || '').split(',')[0].replace(/["']/g, '').trim()).find(Boolean) || a.brand.font
    const ad = {
      product: { name: a.product.name || name, what: a.product.what || String(site.description || '').trim().slice(0, 300), pictures: a.product.pictures.length ? a.product.pictures : (site.images || []).filter((i) => i.file && !/logo|icon|favicon/i.test(`${i.src || ''} ${i.alt || ''}`)).map((i) => i.file).slice(0, 4) },
      cta: { link: a.cta.link || host },
      brand: { logo: a.brand.logo || logo, colors: a.brand.colors.length ? a.brand.colors : colors, font: a.brand.font || font }
    }
    const q = this.update(id, { ad: { ...ad, site: undefined } })
    return this.write({ ...q, ad: { ...q.ad, site: { url: site.url || url, capturedAt: site.capturedAt || now() } } })
  }

  // A commercial's end card as a picture: the main brand colour with the logo (the call to action goes over it as a
  // real title in the edit). Made with ffmpeg; null when there's no ffmpeg.
  async endCardPicture(p) {
    if (!this.edits?.ffmpeg) return null
    const a = adBrief(p.ad)
    const [w, h] = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] }[p.aspect] || [1920, 1080]
    const dir = path.join(this.dir, p.id)
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, `endcard-${p.aspect.replace(':', 'x')}.png`)
    const c1 = (a.brand.colors[0] || '#f44859').replace('#', '0x')
    const logo = a.brand.logo && fs.existsSync(a.brand.logo) ? a.brand.logo : null
    const args = ['-y', '-f', 'lavfi', '-i', `color=c=${c1}:s=${w}x${h}:d=1`]
    if (logo) args.push('-i', logo, '-filter_complex', `[1:v]scale=w=${Math.round(w * 0.42)}:h=${Math.round(h * 0.28)}:force_original_aspect_ratio=decrease[l];[0:v][l]overlay=(W-w)/2:(H-h)/2-H*0.1`)
    args.push('-frames:v', '1', out)
    await this.edits.run(args)
    return out
  }

  // ---------- breakdown ----------
  // Breaks every scene without shots (or all of them, with redo) into shots and writes each shot's H3 prompt.
  // Runs in the background; progress is in production.breakdown. Returns at once.
  breakDown(id, { redo = false, sceneIds = null, sketch = false } = {}) {
    if (this.running.has(id)) throw new Error('This project is already being broken down.')
    const p = this.get(id)
    if (!p.scenes.length) throw new Error('Add the script first.')
    const todo = p.scenes.filter((s) => (sceneIds ? sceneIds.includes(s.id) : redo || !s.shots.length || s.stale)).map((s) => s.id)
    if (!todo.length) throw new Error('Every scene already has shots. Pass redo to break them down again.')
    p.breakdown = { state: 'running', scenes: todo.length, scenesDone: 0, shots: 0, shotsDone: 0, error: null, at: now() }
    this.write(p)
    this.onChange(id)
    const run = this.runBreakdown(id, todo, { sketch })
      .catch((err) => this.patch(id, (q) => (q.breakdown = { ...q.breakdown, state: 'error', error: err.message })))
      .finally(() => this.running.delete(id))
    this.running.set(id, run)
    return this.get(id)
  }
  patch(id, fn) {
    const p = this.get(id)
    fn(p)
    this.write(p)
    this.onChange(id)
    return p
  }
  // With sketch, the new shots' storyboard stills are queued before the breakdown counts as done.
  async runBreakdown(id, sceneIds, { sketch = false } = {}) {
    const cpu = await this.studio().gpuBusy().catch(() => false)
    // everyone gets an outfit before the first prompt is written (one the person typed is kept)
    await this.writeOutfits(id, { cpu }).catch(() => null)
    for (const sid of sceneIds) {
      const p = this.get(id)
      const sc = p.scenes.find((s) => s.id === sid)
      if (!sc) continue
      const castNames = p.cast.map((c) => this.character(c.characterId)?.name).filter(Boolean)
      const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
      // the scene's share of the film's length, by how much script it has
      const size = (s) => sceneText(s).length
      const share = Math.max(6, Math.round((p.targetSeconds * size(sc)) / Math.max(1, p.scenes.reduce((n, s) => n + size(s), 0))))
      const head = [`Film: ${p.name}${p.logline ? `. ${p.logline}` : ''}`, castNames.length ? `Cast: ${castNames.join(', ')}` : '', loc?.description ? `${loc.name}: ${loc.description}` : '', lookWords(p.look) ? `Look: ${lookWords(p.look)}` : '']
      // a coverage plan (Slate's): exactly its shots, in its order, each named by its slot
      const plan = sc.coverage?.shots?.length ? sc.coverage : null
      const people = [...new Set(p.cast.map((c) => this.character(c.characterId)?.name?.split(/\s+/)[0] || c.as).filter(Boolean))]
      // A long scene (a 5-minute film can be one scene of several minutes) is planned in parts of about a minute,
      // each carrying on from where the last ended, and each answer may hold only as many shots as its seconds
      // allow, so a small local writer can't loop until it's cut off. An answer cut off anyway keeps the shots it
      // finished, and the board says so (GitHub #27). A coverage plan is planned whole.
      const parts = plan ? [{ text: sceneText(sc), seconds: share }] : sceneParts(sc, share)
      const out = { shots: [], _cut: false }
      for (const [k, part] of parts.entries()) {
        const where = parts.length > 1 ? [`This is part ${k + 1} of ${parts.length} of the scene: plan the shots for this part only.`, out.shots.length ? `It opens as the previous part ended: ${out.shots[out.shots.length - 1].ends || out.shots[out.shots.length - 1].action}` : ''] : []
        const user = [...head, ...where, `Seconds for this ${parts.length > 1 ? 'part' : 'scene'}: about ${part.seconds} (${Math.max(1, Math.round(part.seconds / 6))} shots or so).`, `Scene:\n${part.text}`].filter(Boolean).join('\n')
        const schema = plan ? SHOT_SCHEMA : shotSchemaFor(part.seconds)
        const long = part.seconds > 60
        const got = await askWriter(this.writer(), { system: plan ? `${SHOT_RULES}\n\n${coverageRules(plan, { people })}` : SHOT_RULES, user, schema, cpu, ctx: long ? 24576 : 16384, maxTokens: long ? 14000 : 8000, salvage: true })
        const planned = (got.shots || []).filter((s) => s && String(s.action || '').trim())
        // every line of the part's script in a shot (a coverage plan keeps its own slots)
        const kept = plan ? { shots: planned, added: 0 } : keepLines(planned, part.elements)
        out.shots.push(...kept.shots)
        out.added = (out.added || 0) + kept.added
        if (got._cut) out._cut = true
      }
      if (plan) out.shots = out.shots.slice(0, plan.shots.length)
      const sceneNo = p.scenes.findIndex((s) => s.id === sid) + 1
      if (!out.shots.length) throw new Error(`The writer gave no shots for scene ${sceneNo}. Try again, or pick another writer in Settings → Prompt writer.`)
      const seenEnds = new Set()
      for (const s of out.shots) {
        const e = String(s.ends || '').trim().toLowerCase().replace(/\s+/g, ' ')
        if (e && seenEnds.has(e)) s.ends = ''
        else if (e) seenEnds.add(e)
      }
      const shots = (out.shots || []).map((s, k) => ({
        id: id6(),
        action: String(s.action || '').trim(),
        staging: String(s.staging || '').trim(),
        camera: String(s.camera || '').trim(),
        ends: String(s.ends || '').trim(),
        characters: (s.characters || []).map(String),
        // the writer sometimes copies a cue's "(to herself)" or "(V.O.)" into the name
        speaker: String(s.speaker || '').replace(/\s*\(.*?\)\s*/g, ' ').trim(),
        line: String(s.line || '').trim(),
        seconds: Math.min(10, Math.max(3, Math.round(Number(s.seconds) || 5))),
        prompt: '',
        character: this.mainCharacter(p, s),
        projectId: null,
        voiceLine: null,
        ...(plan?.shots[k] ? { slot: plan.shots[k].slot } : {})
      }))
      this.patch(id, (q) => {
        const t = q.scenes.find((s) => s.id === sid)
        if (t) Object.assign(t, { shots, stale: false })
        q.breakdown.scenesDone++
        q.breakdown.shots += shots.length
        if (out._cut) q.breakdown.cutScenes = [...(q.breakdown.cutScenes || []), sceneNo]
        if (out.added) q.breakdown.restoredLines = (q.breakdown.restoredLines || 0) + out.added
      })
      // a shot whose prompt can't be written is left to write again from its drawer; the rest carry on
      for (const sh of shots) {
        const failed = await this.writeShotPrompt(id, sid, sh.id, { cpu }).then(
          () => false,
          () => true
        )
        this.patch(id, (q) => {
          q.breakdown.shotsDone++
          if (failed) q.breakdown.promptErrors = (q.breakdown.promptErrors || 0) + 1
        })
      }
    }
    const sketchError = sketch ? await this.sketch(id).then(() => null, (err) => err.message) : null
    this.patch(id, (q) => (q.breakdown = { ...q.breakdown, state: 'done', sketchError, at: now() }))
  }

  character(cid) {
    return this.studio().characters().find((c) => c.id === cid) || null
  }
  // The people on screen in a shot who have a face picture: the shot's own character first, then anyone else it
  // names who is in the cast, then made-up people with a face (three at most: a shot of a man, his dog and a bird
  // drew the man from nothing with two; a sketch passes its picture model's own limit), as [{ ch, face, made }].
  onScreen(p, sh, most = 3) {
    const names = [...(sh.speaker ? [sh.speaker] : []), ...(sh.characters || [])]
    const ids = [sh.character, ...names.map((n) => p.cast.find((c) => c.characterId && (first(c.as) === first(n) || first(this.character(c.characterId)?.name) === first(n)))?.characterId)]
    const presets = [...new Set(ids.filter((x) => x && x !== 'none'))].map((cid) => ({ ch: this.character(cid), face: this.facePicture(this.character(cid)), made: false })).filter((x) => x.ch && x.face)
    const made = [...new Map(names.map((n) => this.madeUp(p, n)).filter((c) => c?.face && fs.existsSync(c.face)).map((c) => [first(c.as), c])).values()]
      .filter((c) => !presets.some((x) => first(x.ch.name) === first(c.as)))
      .map((c) => ({ ch: { id: `made:${first(c.as)}`, name: nameCase(c.as) }, face: c.face, made: true }))
    return [...presets, ...made].slice(0, most)
  }
  // The LoRAs a character in the shot carries for the picture model drawing it (bible.js models.<family>), and their
  // trigger words, when the shot shows that one character and no other: a face LoRA pulls every face in the picture
  // towards that person, so a shot of two keeps both by their face pictures, as before. have: the LoRA names ComfyUI
  // lists (null when unknown). -> { loras, trigger, name }
  characterLoras(p, sh, fam, have = null) {
    const none = { loras: [], trigger: '', name: null }
    if (!fam || !pictureModel(fam.id)) return none
    const idOf = (n) => p.cast.find((c) => c.characterId && (first(c.as) === first(n) || first(this.character(c.characterId)?.name) === first(n)))?.characterId
    const names = [sh.speaker, ...(sh.characters || [])].filter(Boolean)
    // everyone on screen: the shot's own character, cast roles a preset plays, and made-up roles
    const ids = [...new Set([sh.character, ...names.map(idOf)].filter((x) => x && x !== 'none'))]
    const madeUp = new Set(names.filter((n) => !idOf(n)).map(first))
    if (ids.length !== 1 || madeUp.size) return none
    const ch = this.character(ids[0])
    if (!ch) return none
    const same = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase()
    const s = showFor(fam.id, ch, { exists: (n) => !have || have.some((l) => same(l, n)) })
    return s.way === 'lora' ? { loras: s.loras, trigger: s.trigger || '', name: ch.name } : none
  }
  // A sketch of two to four characters who each have their own LoRA for the film's picture model, when that model can
  // keep every LoRA to its own person (castloras.js: Krea 2 and Moss, with Cast Canvas set up). -> their ids, or null
  sketchCast(p, sh, fam, have = null) {
    if (!fam?.cast?.ready) return null
    const idOf = (n) => p.cast.find((c) => c.characterId && (first(c.as) === first(n) || first(this.character(c.characterId)?.name) === first(n)))?.characterId
    const names = [sh.speaker, ...(sh.characters || [])].filter(Boolean)
    const ids = [...new Set([sh.character, ...names.map(idOf)].filter((x) => x && x !== 'none'))]
    if (ids.length < 2 || ids.length > fam.cast.max || names.some((n) => !idOf(n))) return null
    const same = (a, b) => String(a || '').replace(/\\/g, '/').toLowerCase() === String(b || '').replace(/\\/g, '/').toLowerCase()
    const all = ids.every((id) => this.character(id) && showFor(fam.id, this.character(id), { exists: (n) => !have || have.some((l) => same(l, n)) }).way === 'lora')
    return all ? ids : null
  }
  // A made-up person's cast entry (someone no character preset plays), or null.
  madeUp(p, name) {
    return (p.cast || []).find((c) => !c.characterId && first(c.as) === first(name)) || null
  }
  // The cast entries a shot shows or hears that have words a sketch uses (a made-up role's description, an outfit).
  castIn(p, sh) {
    const names = [sh.speaker, ...(sh.characters || [])].filter(Boolean).map(first)
    return (p.cast || []).filter((c) => (names.includes(first(c.as)) || (c.characterId && (c.characterId === sh.character || names.includes(first(this.character(c.characterId)?.name))))) && ((!c.characterId && c.description) || c.outfit))
  }
  // Who a sketch may name (GitHub #125): keep, the people in the shot (its speaker and characters, and its own
  // character preset), once each; others, everyone else the film names (cast roles, their presets' names, every
  // shot's people, roles taken out), whom the video's staging may place out of frame but a still must never name.
  shotPeople(p, sh) {
    const seen = new Set()
    const own = sh.character && sh.character !== 'none' ? this.character(sh.character)?.name : null
    const keep = [sh.speaker, ...(sh.characters || []), own].filter((n) => n && String(n).trim() && !seen.has(first(n)) && seen.add(first(n))).map((n) => nameCase(String(n).trim()))
    const presetName = (c) => (c.characterId ? this.character(c.characterId)?.name : null)
    // a cast entry in the shot by its role or its preset's name: both are the same person
    const inShot = (n) => seen.has(first(n)) || (p.cast || []).some((c) => [c.as, presetName(c)].some((x) => x && seen.has(first(x))) && [c.as, presetName(c)].some((x) => x && first(x) === first(n)))
    const all = [...(p.cast || []).flatMap((c) => [c.as, presetName(c)]), ...p.scenes.flatMap((sc) => sc.shots.flatMap((s) => [s.speaker, ...(s.characters || [])])), ...(p.leftOut || [])]
    const others = [...new Map(all.filter((n) => n && String(n).trim() && !inShot(n)).map((n) => [String(n).trim().toLowerCase(), String(n).trim()])).values()]
    const aka = (p.cast || []).filter((c) => [c.as, presetName(c)].some((x) => x && seen.has(first(x)))).flatMap((c) => [c.as, presetName(c)]).filter(Boolean)
    return { keep, others, aka: [...keep, ...aka] }
  }
  // A film shot's preview settings: the film's speed preset (Create's presets), else the app's default (the saved
  // first-render size, else 0.4 MP).
  speedFor(p) {
    return isSpeed(p?.settings?.speed) ? { speed: p.settings.speed } : {}
  }
  // What someone wears in this film (their cast entry's outfit, found by role or by the preset's name), or ''.
  outfitOf(p, name) {
    if (!name) return ''
    const c = (p.cast || []).find((x) => first(x.as) === first(name) || (x.characterId && first(this.character(x.characterId)?.name) === first(name)))
    return String(c?.outfit || '').trim()
  }
  // [name, outfit] for each named person who has one, without repeats.
  outfitsFor(p, names) {
    const seen = new Set()
    return names.filter(Boolean).map((n) => [n, this.outfitOf(p, n)]).filter(([n, o]) => o && !seen.has(first(n)) && seen.add(first(n)))
  }
  // Everyone a set of shots shows or hears who no character preset plays: the people to draw faces for.
  madeUpRoles(p, shots) {
    const presets = this.studio().characters()
    const played = (n) => p.cast.some((c) => c.characterId && (first(c.as) === first(n) || first(this.character(c.characterId)?.name) === first(n))) || presets.some((c) => first(c.name) === first(n))
    const roles = new Map()
    const out = (n) => (p.leftOut || []).some((x) => first(x) === first(n))
    for (const sh of shots) for (const n of [sh.speaker, ...(sh.characters || [])]) if (n && first(n).length > 1 && !played(n) && !out(n) && !roles.has(first(n))) roles.set(first(n), n)
    return [...roles.values()]
  }
  // A character's face picture: its own, else the ready-made catalogue's.
  facePicture(ch) {
    if (!ch) return null
    const own = ch.picture && fs.existsSync(ch.picture) ? ch.picture : null
    const ready = own ? null : this.catalog()?.entries?.().find((c) => c.id === ch.id)
    const file = own || (ready?.picture ? path.join(this.catalog().dir, ready.picture) : null)
    return file && fs.existsSync(file) ? file : null
  }
  // The shot's character preset: the speaker's, else the first person on screen who is in the cast.
  mainCharacter(p, s) {
    const match = (name) => p.cast.find((c) => {
      const ch = this.character(c.characterId)
      const first = (x) => String(x || '').split(/\s+/)[0].toLowerCase()
      return ch && (first(ch.name) === first(name) || first(c.as) === first(name))
    })
    const c = match(s.speaker) || (s.characters || []).map(match).find(Boolean)
    return c?.characterId || 'none'
  }

  // One shot's H3 prompt from its description, by the local writer (with the shot's character).
  async writeShotPrompt(id, sceneId, shotId, { cpu } = {}) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const sh = sc?.shots.find((s) => s.id === shotId)
    if (!sh) throw new Error('No such shot.')
    const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    const others = sh.characters.filter((n) => n.split(/\s+/)[0].toLowerCase() !== (this.character(sh.character)?.name || '').split(/\s+/)[0].toLowerCase())
    const before = sc.shots[sc.shots.findIndex((s) => s.id === shotId) - 1]
    const dot = (t) => String(t).trim().replace(/[.\s]+$/, '') + '.'
    // a made-up person's looks go in every shot of them, so the words agree with their drawn face
    const looks = [...new Set([sh.speaker, ...sh.characters].filter(Boolean))].map((n) => this.madeUp(p, n)).filter((c) => c?.description)
    const idea = [
      loc ? `${loc.name}${sc.time ? `, ${sc.time.toLowerCase()}` : ''}${loc.description ? `: ${loc.description}` : ''}.` : sc.heading,
      sh.continues && before ? 'This carries straight on from the previous shot as one unbroken take: no cut, the same camera.' : '',
      before?.ends ? `It opens as the previous shot ended: ${dot(before.ends)}` : '',
      looks.length ? looks.map((c) => `${c.as}: ${dot(c.description)}`).join(' ') : '',
      // what each person wears, the same in every shot of the film (the clothes changed from shot to shot, GitHub #37)
      ...this.outfitsFor(p, [sh.speaker, ...sh.characters, this.character(sh.character)?.name]).map(([n, o]) => `${n} wears ${o.replace(/[.\s]+$/, '')}, exactly the same as in every other shot.`),
      sh.action,
      sh.staging ? `Staging: ${dot(sh.staging)}` : '',
      sh.camera ? `Camera: ${sh.camera}.` : '',
      sh.ends ? `It ends with: ${dot(sh.ends)}` : '',
      others.length ? `Also in the shot: ${others.join(', ')}.` : '',
      ...this.propsNamed(p, sh).filter((x) => x.description).map((x) => `${x.name.replace(/^\w/, (c) => c.toUpperCase())} looks like this in every shot: ${dot(x.description)}`),
      sh.line ? `${sh.speaker || 'They'} says exactly these words: "${sh.line}"` : 'No one speaks.',
      lookWords(p.look) ? `Look: ${lookWords(p.look).replace(/[.\s]+$/, '')}.` : '',
      sh.setups?.length ? `Cinematography for this shot: ${sh.setups.map((x) => x.snippet.replace(/[.\s]+$/, '')).join('. ')}.` : '',
      'It is one continuous take with no cuts: write a single [Shot 1].'
    ]
      .filter(Boolean)
      .join(' ')
    const ch = this.character(sh.character)
    const w = this.writer()
    // a MAGI-2 or Seedance 2.5 shot: written in that model's own way (seedwriter.js: Seedance's bundled guide, or
    // MAGI-2's rules), with the character's face and the place's picture as named references. Which pictures, in which
    // order, is kept with the prompt (promptRefs), so filming attaches exactly those.
    const target = promptTarget(p, sh)
    if (PAID.includes(target)) {
      const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
      const place = placePicture(loc, sh)
      const things = this.thingsIn(p, sh)
      const product = things.filter((x) => x.kind === 'product')
      // each picture says what it is, so the writer is told the place is the place, the prop the prop, the product the product
      const media = [...(place && fs.existsSync(place) ? [{ kind: 'picture', file: place, what: `the place: ${loc?.name || 'where it happens'}` }] : []), ...things.map((x) => ({ kind: 'picture', file: x.file, what: x.kind === 'prop' ? `the prop: ${x.name}, kept exactly as in its picture` : `the product: ${x.name}, kept exactly as in the photo` }))]
      const face = ch ? this.facePicture(ch) : null
      const voiceLine = sh.voiceLine?.file && fs.existsSync(sh.voiceLine.file) ? sh.voiceLine.file : null
      const mode = media.length || face || voiceLine ? 'reference' : 'text'
      const refs = referenceLabels({ mode, media, face, character: ch, voiceLine })
      const engine = isHarness(w.engine) ? w.engine : 'local'
      const said = await this.seedWriter({
        engine,
        model: engine === 'local' ? this.model() : w.model,
        idea: idea.replace(' It is one continuous take with no cuts: write a single [Shot 1].', ['magi2', 'happywan', 'kling45', 'muse2'].includes(target) ? ' It is one continuous take with no cuts.' : ' It is one shot: one continuous take unless the action says to cut.') + (place ? ` The place's picture shows ${loc?.name || 'where it happens'}.` : '') + (product.length ? ` The product's photo shows ${product[0].name}: keep it exactly as it is.` : '') + ' No background music: the music is laid over the cut in the edit.',
        mode,
        seconds: Math.max(4, sh.seconds),
        character: ch,
        face,
        media,
        voiceLine,
        resourcesDir: this.studio().resourcesDir,
        cpu: engine === 'local' ? await this.studio().gpuBusy().catch(() => false) : false,
        target
      })
      this.patch(id, (q) => {
        const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
        if (t) (remember(t, 'written again'), (t.prompt = said), (t.promptFor = target), (t.promptRefs = refs.map(({ tag, kind, what, file }) => ({ tag, kind, what, file }))), delete t.outfitStale)
      })
      return said
    }
    // an LTX 2.5 shot (the film's model, or the shot's own pick): one plain paragraph in LTX's style, opening on the
    // shot's sketch when it has one (ltx.js)
    if (target === LTX) {
      const sketch = sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
      const said = await writeLtx({ writer: w, idea: idea.replace(' It is one continuous take with no cuts: write a single [Shot 1].', ' It is one continuous take with no cuts.'), mode: sketch ? 'frames' : 'text', seconds: sh.seconds, frames: sketch ? [sketch] : [], cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)) })
      this.patch(id, (q) => {
        const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
        if (t) (remember(t, 'written again'), (t.prompt = said), (t.promptFor = LTX), delete t.promptRefs, delete t.outfitStale)
      })
      return said
    }
    const written =
      isHarness(w.engine)
        ? await writeHarness({ engine: w.engine, model: w.model, idea, mode: 'text', seconds: fitSeconds(sh), character: ch, speech: !!sh.line })
        : await writeLocal({ idea, mode: 'text', seconds: fitSeconds(sh), character: ch, model: this.model(), cpu: cpu ?? (await this.studio().gpuBusy().catch(() => false)), speech: !!sh.line })
    const prompt = noMusic(oneTake(withLine(written, ch && first(ch.name) === first(sh.speaker) ? '{char}' : sh.speaker, sh.line)))
    this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
      if (t) (remember(t, 'written again'), (t.prompt = prompt), (t.promptFor = 'h3'), delete t.promptRefs, delete t.outfitStale)
    })
    return prompt
  }

  // ---------- film craft (filmcraft.js, after Sam Wasserman's Slate) ----------
  // A scene's coverage plan: { id, label, shots: [{ slot, size, angle, movement, intent, promptGuidance }] } from
  // Slate's list (the caller looks it up), or null for the planner's own choice. The scene's shots are planned again.
  setCoverage(id, sceneId, plan) {
    return this.patch(id, (p) => {
      const sc = p.scenes.find((s) => s.id === sceneId)
      if (!sc) throw new Error('No such scene.')
      sc.coverage = plan?.shots?.length ? { id: plan.id, label: plan.label, shots: plan.shots } : null
      if (sc.shots.length) sc.stale = true
    })
  }
  // The film's shot list: 'md' or 'csv'.
  shotList(id, format = 'md', { prompts } = {}) {
    const p = this.get(id)
    const q = { ...p, scenes: p.scenes.map((sc) => ({ ...sc, coverage: sc.coverage?.label || '' })) }
    return format === 'csv' ? shotListCsv(q, { prompts: prompts ?? true }) : shotListMarkdown(q, { prompts: !!prompts })
  }
  shotContext(p, sc, sh) {
    return { film: [p.name, p.logline].filter(Boolean).join('. '), scene: sc.heading || sc.location || '', look: lookWords(p.look), spec: [sh.slot, sh.camera, `${sh.seconds} s`].filter(Boolean).join(', ') }
  }
  // A director's note or one of Tighten, Enrich, Distill, Stronger shot, New angle on a shot's prompt, with the
  // person's writer. The old prompt goes into the shot's history (Undo). Returns { prompt, reply, missing }.
  async reworkShot(id, sceneId, shotId, { tool = 'note', note = '', keep = [] } = {}) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const sh = sc?.shots.find((s) => s.id === shotId)
    if (!sh) throw new Error('No such shot.')
    const r = await rewritePrompt(this.writer(), { prompt: sh.prompt, tool, note, context: { ...this.shotContext(p, sc, sh), keep }, cpu: await this.studio().gpuBusy().catch(() => false) })
    this.setShotPrompt(id, sceneId, shotId, r.prompt, tool === 'note' ? `note: ${note.slice(0, 60)}` : tool)
    return r
  }
  async shotVariants(id, sceneId, shotId) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    const sh = sc?.shots.find((s) => s.id === shotId)
    if (!sh) throw new Error('No such shot.')
    return promptVariants(this.writer(), { prompt: sh.prompt, context: this.shotContext(p, sc, sh), cpu: await this.studio().gpuBusy().catch(() => false) })
  }
  // A new prompt for a shot, the old one kept in its history; why says what made it.
  setShotPrompt(id, sceneId, shotId, prompt, why = 'edited') {
    return this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
      if (!t) throw new Error('No such shot.')
      if (String(prompt) === t.prompt) return
      remember(t, why)
      t.prompt = String(prompt)
    })
  }
  // Puts a prompt from the shot's history back (the current one goes into the history in its place).
  restoreShotPrompt(id, sceneId, shotId, index = 0) {
    return this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)?.shots.find((s) => s.id === shotId)
      const h = t?.history?.[index]
      if (!h) throw new Error('Nothing to go back to.')
      t.history.splice(index, 1)
      remember(t, 'before going back')
      t.prompt = h.prompt
    })
  }
  // A script supervisor's read of a scene's shots; kept on the scene as continuity { issues, at, writer }.
  async checkContinuity(id, sceneId) {
    const p = this.get(id)
    const sc = p.scenes.find((s) => s.id === sceneId)
    if (!sc) throw new Error('No such scene.')
    const i = p.scenes.indexOf(sc)
    const shots = sc.shots.map((sh, j) => ({ name: `${i + 1}.${j + 1}`, prompt: sh.prompt, action: sh.action, staging: sh.staging, ends: sh.ends }))
    // the shots' current sketches, as pictures (Claude Code and Codex see up to 12, the local writer 6)
    const sees = await writerSees(this.writer())
    const drawn = sees ? sc.shots.map((sh, j) => ({ shot: `${i + 1}.${j + 1}`, file: sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null })).filter((x) => x.file) : []
    const cap = isHarness(this.writer()?.engine) ? 12 : 6
    const sketches = []
    for (const x of drawn.slice(0, cap)) sketches.push({ shot: x.shot, data: await jpegOf({ file: x.file }) })
    const issues = await continuityCheck(this.writer(), { scene: sc.heading || sc.location || '', look: lookWords(p.look), shots, cpu: await this.studio().gpuBusy().catch(() => false), sketches })
    this.patch(id, (q) => {
      const t = q.scenes.find((s) => s.id === sceneId)
      if (t) t.continuity = { issues, at: now(), writer: this.writer()?.engine || 'local', sketches: sketches.length, sketchesDrawn: drawn.length }
    })
    return issues
  }

  // ---------- shots ----------
  // Change a shot (any of action, staging, camera, ends, characters, speaker, line, seconds, prompt, character), add one after
  // another (add: { after }), remove one, or move one (move: -1 | 1).
  editShot(id, sceneId, shotId, patch = {}) {
    return this.patch(id, (p) => {
      const sc = p.scenes.find((s) => s.id === sceneId)
      if (!sc) throw new Error('No such scene.')
      const i = sc.shots.findIndex((s) => s.id === shotId)
      if (patch.remove) {
        if (i < 0) throw new Error('No such shot.')
        sc.shots.splice(i, 1)
        return
      }
      if (patch.add) {
        const sh = { id: id6(), action: patch.action || '', staging: patch.staging || '', camera: patch.camera || '', ends: patch.ends || '', characters: patch.characters || [], speaker: patch.speaker || '', line: patch.line || '', seconds: patch.seconds || 5, prompt: patch.prompt || '', character: patch.character || 'none', projectId: null, voiceLine: null, ...(BEAT_IDS.includes(patch.beat) ? { beat: patch.beat } : {}) }
        // first: at the start of the scene (a commercial's new hook), else after shotId, else at the end
        sc.shots.splice(patch.first ? 0 : i < 0 ? sc.shots.length : i + 1, 0, sh)
        return
      }
      if (i < 0) throw new Error('No such shot.')
      if (patch.move) {
        const j = i + Math.sign(patch.move)
        if (j >= 0 && j < sc.shots.length) [sc.shots[i], sc.shots[j]] = [sc.shots[j], sc.shots[i]]
        return
      }
      const sh = sc.shots[i]
      // a sketch drawn before the action, staging or camera changed would start the shot from the old picture
      // (a seated pair stood up mid-take when the board had them standing), so it's set aside until redrawn
      const looks = ['action', 'staging', 'camera', 'stage', 'propsIn', 'propsOut'].some((k) => patch[k] !== undefined && JSON.stringify(patch[k]) !== JSON.stringify(sh[k] ?? null))
      if (looks && (sh.sketch || sh.sketchSet)) sh.sketchStale = true
      if (patch.prompt !== undefined && patch.prompt !== sh.prompt) remember(sh, patch.why || 'edited')
      // a length the person (or their agent) sets is theirs: Film it keeps it instead of fitting it to the line (#120)
      if (patch.seconds !== undefined && Number(patch.seconds) !== Number(sh.seconds)) sh.secondsBy = 'person'
      for (const k of ['action', 'staging', 'camera', 'ends', 'characters', 'speaker', 'line', 'seconds', 'prompt', 'character', 'stage', 'continues']) if (patch[k] !== undefined) sh[k] = patch[k]
      // props the person added to this shot or took off it, by name (GitHub #119), on top of the ones its words name
      for (const k of ['propsIn', 'propsOut']) if (patch[k] !== undefined) sh[k] = [...new Set((Array.isArray(patch[k]) ? patch[k] : []).map((n) => String(n || '').trim()).filter(Boolean))]
      // how this shot's line is used (#121): 'locked' recording, 'sample' as reference, null for the film's choice
      if (patch.lineMode !== undefined) {
        if (LINE_MODES.includes(patch.lineMode)) sh.lineMode = patch.lineMode
        else delete sh.lineMode
      }
      // a commercial's shot: which of the ad's five parts it is (adbrief.js AD_BEATS); null goes back to where it falls
      if (patch.beat !== undefined) {
        if (BEAT_IDS.includes(patch.beat)) sh.beat = patch.beat
        else delete sh.beat
      }
      // the shot's own cinematography (CraftKit's picker: film stock, lens, light, move, mood), on top of the film's look
      if (patch.setups !== undefined) {
        const setups = (Array.isArray(patch.setups) ? patch.setups : []).filter((x) => x && x.id && x.snippet).map((x) => ({ id: String(x.id), label: String(x.label || x.id), snippet: String(x.snippet) }))
        if (setups.length) sh.setups = setups
        else delete sh.setups
      }
      // the shot's own picture LoRAs for its sketch (GitHub #128): a list replaces the film's, [] draws it with none,
      // null goes back to the film's; a change sets the sketch aside until it's redrawn
      if (patch.sketchLoras !== undefined) {
        const own = Array.isArray(patch.sketchLoras) ? pictureLoraList(patch.sketchLoras) : null
        const was = Array.isArray(sh.sketchLoras) ? sh.sketchLoras : null
        if (own) sh.sketchLoras = own
        else delete sh.sketchLoras
        const diff = (own === null) !== (was === null) || (own && !sameLoras(own, was))
        if (diff && (sh.sketch || sh.sketchSet)) sh.sketchStale = true
      }
      // a seed of the shot's own: every Film it starts from it (null: a new one each time)
      if (patch.seed !== undefined) sh.seed = patch.seed === null || patch.seed === '' ? null : Math.max(0, Math.floor(Number(patch.seed)) || 0)
      if (sh.continues && i === 0) sh.continues = false // the first shot of a scene has nothing to carry on from
      // a staging board's plan becomes the shot's words, unless the words were given too
      if (patch.stage) {
        const f = stageFields(patch.stage)
        if (patch.staging === undefined) sh.staging = f.staging
        if (patch.camera === undefined) sh.camera = f.camera
      }
      if (patch.line !== undefined || patch.character !== undefined) sh.voiceLine = null
      sh.seconds = Math.min(15, Math.max(1, Number(sh.seconds) || 5))
      // "Filmed with" (filmmodels.js): null goes back to the film's model; a pick the shot can't use is refused, saying
      // why (providers are checked when it's filmed)
      if (patch.video !== undefined) {
        if (!patch.video || !patch.video.engine) delete sh.video
        else {
          const { engine, payer = null } = patch.video
          const ok = canUse(p, sc, sh, engine, payer)
          if (!ok.ok) throw new Error(ok.why)
          sh.video = { engine, payer: PAID.includes(engine) ? payer : null, by: patch.video.by === 'suggestion' ? 'suggestion' : 'person' }
        }
      }
    })
  }
  // Several shots' "Filmed with" at once (Use suggestions): [{ sceneId, shotId, video }]. Each is checked as editShot
  // checks one; a pick a shot can't use is skipped and said in skipped.
  setVideos(id, picks = []) {
    const skipped = []
    for (const pk of picks) {
      try {
        this.editShot(id, pk.sceneId, pk.shotId, { video: pk.video })
      } catch (err) {
        skipped.push({ shotId: pk.shotId, why: err.message })
      }
    }
    return { film: this.get(id), skipped }
  }
  find(p, shotId) {
    for (const sc of p.scenes) {
      const sh = sc.shots.find((s) => s.id === shotId)
      if (sh) return { sc, sh }
    }
    throw new Error(`No shot ${shotId}.`)
  }

  // The shot's line in its character's voice (for lip-sync): the file becomes the shot's voice line.
  // again: a new take with fresh seeds (the voice keeps a take per seed, so the same seed gives the same take).
  async speak(id, shotId, { again = false } = {}) {
    const p = this.get(id)
    const { sh } = this.find(p, shotId)
    if (!sh.line) throw new Error('This shot has no line to say.')
    const voiceId = this.voiceIdFor(p, sh)
    if (!voiceId) throw new Error('Give this character a voice on the Characters page first, or pick one from your voices on their card in Cast.')
    const v = this.voices()
    if (!v) throw new Error('Voices need IV Studio on this PC.')
    // the voice can drop a word from a short line, so each take is read back and said again (up to 3 seeds)
    // until every word is there; the most complete take is kept
    let best = null
    const from = again ? 3000 + Math.floor(Math.random() * 1e6) : null
    for (const seed of from == null ? [null, 1001, 2002] : [from, from + 1, from + 2]) {
      const line = await v.speak({ voiceId, text: sh.line, seed })
      const heard = await v.transcribe(line.file).catch(() => null)
      const score = heard == null ? 1 : wordMatch(sh.line, heard)
      if (!best || score > best.score) best = { line, score, heard }
      if (score >= 0.99) break
    }
    const { line } = best
    this.patch(id, (q) => (this.find(q, shotId).sh.voiceLine = { file: line.file, text: line.text, duration: line.duration, heard: best.heard }))
    return line
  }
  // A recording of the line (the person's own voice, an actor, a take from elsewhere) becomes the shot's voice
  // line, so the shot lip-syncs to it. Whisper reads it back when the voice engine is set up; a shot with no line
  // yet takes the words it heard.
  async useRecording(id, shotId, file) {
    if (!file || !fs.existsSync(file)) throw new Error('Pick a sound file.')
    const ffmpeg = this.edits?.ffmpeg
    if (!ffmpeg) throw new Error('Recordings need IV Studio on this PC.')
    const dir = path.join(this.dir, 'lines')
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, `${id}_${shotId}_${Date.now()}.wav`)
    await this.edits.run(['-y', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', out])
    const { duration } = await probe(this.edits.ffprobe, out)
    if (!duration || duration > 14.5) {
      fs.rmSync(out, { force: true })
      throw new Error(duration ? `The recording is ${duration.toFixed(1)} s; a shot holds 14 s at most. Trim it in the media editor first.` : 'That file has no sound.')
    }
    const heard = this.voices() ? await this.voices().transcribe(out).catch(() => null) : null
    const { sh } = this.find(this.get(id), shotId)
    const line = sh.line || String(heard || '').trim()
    const ch = this.character(sh.character)
    this.patch(id, (q) => {
      const t = this.find(q, shotId).sh
      t.voiceLine = { file: out, text: line, duration, heard, recorded: path.basename(file) }
      // a new line goes into the prompt's <d> too, so H3 mouths these words
      if (!sh.line && line) Object.assign(t, { line, prompt: t.prompt ? withLine(t.prompt, ch && (!t.speaker || first(ch.name) === first(t.speaker)) ? '{char}' : t.speaker || 'Someone', line) : t.prompt })
    })
    return { file: out, duration, heard, line }
  }

  // ---------- storyboard sketches ----------
  // A still per shot (all shots without one, or shotIds, or every shot with redo), so the board shows the film
  // before any video renders. With a face for the shot's character or a picture of the place, an editing model
  // (Flux.2 Klein, else Flux 3 Klein, or the film's own pick) keeps them in the film's frame; otherwise a generating
  // model draws it. redo with no shotIds redraws every sketch and keeps the plan, prompts and edits (GitHub #117).
  async sketch(id, { shotIds = null, redo = false } = {}) {
    let p = this.get(id)
    const { images, editor, drawer } = await this.pictureModels('Sketches', p)
    const todo = (sc) => sc.shots.filter((sh) => (shotIds ? shotIds.includes(sh.id) : redo || !(sh.sketch || sh.sketchSet)))
    const placeOf = (sc) => p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    // the words the sketches use, in English (GitHub #118): one writer call for what isn't English and isn't kept yet
    const items = []
    for (const sc of p.scenes)
      for (const sh of todo(sc)) {
        // the first moment and staging with only the people in the shot (GitHub #125), and the camera, in English
        const who = this.shotPeople(p, sh)
        items.push({ kind: 'shot', id: sh.id, src: [sketchMoment(sh.action, who), sketchStaging(sh.staging, who), sc.time, sh.camera] })
        const loc = placeOf(sc)
        if (loc) items.push({ kind: 'location', id: loc.id, src: [loc.name, loc.description] })
        for (const x of shotProps(p.props, sh)) items.push({ kind: 'prop', id: x.id, src: [x.name, x.description] })
        // a made-up role's description and everyone's outfit (kept on the cast entry, by its role)
        for (const c of this.castIn(p, sh)) items.push({ kind: 'cast', id: c.as, src: [c.characterId ? '' : c.description, c.outfit] })
      }
    const en = await this.sketchEnglish(id, items)
    p = this.get(id)
    const enPlace = (loc) => {
      const t = loc && en.get(`location:${loc.id}`)
      return loc && t ? { ...loc, name: t.texts[0] || loc.name, description: t.texts[1] } : loc
    }
    // a place with no photo gets one drawn first (it shows on Cast and places), or each sketch makes up its own room
    if (editor)
      for (const sc of p.scenes) {
        const loc = placeOf(sc)
        if (!loc || !todo(sc).length || loc.pictures.some((f) => fs.existsSync(f))) continue
        const file = await this.drawPlace(images, drawer, p, enPlace(loc), sc).catch(() => null)
        if (file) p = this.patch(id, (q) => (q.locations.find((l) => l.id === loc.id).pictures = [file]))
      }
    // so does everyone no character preset plays: one drawn face, kept in every sketch and shot of them
    // (a made-up keeper had a different face in each shot of "Last Watch")
    if (editor)
      for (const role of this.madeUpRoles(p, p.scenes.flatMap(todo))) {
        if (this.madeUp(p, role)?.face && fs.existsSync(this.madeUp(p, role).face)) continue
        await this.drawFace(id, role).catch(() => null)
        p = this.get(id)
      }
    const made = []
    const failed = []
    // the film's picture LoRAs, or the shot's own, in the family that draws it (GitHub #128), after the LoRA of a
    // character in the shot for that family (characterLoras)
    const lorasFor = await this.pictureLoras(p)
    const haveLoras = await Promise.resolve()
      .then(() => this.studio().loraNames?.() ?? null)
      .catch(() => null)
    for (const sc of p.scenes)
      for (const [i, sh] of sc.shots.entries()) {
        if (!todo(sc).includes(sh)) continue
        const loc = placeOf(sc)
        // the shot's own words, its place's and its props' in English where they were translated
        const st = en.get(`shot:${sh.id}`)
        const props = new Map()
        for (const x of shotProps(p.props, sh)) {
          const t = en.get(`prop:${x.id}`)
          if (t) props.set(x.name.toLowerCase(), { name: t.texts[0] || x.name, description: t.texts[1] })
        }
        const cast = new Map()
        for (const c of this.castIn(p, sh)) {
          const t = en.get(`cast:${c.as}`)
          if (t) cast.set(c.as, { description: t.texts[0], outfit: t.texts[1] })
        }
        const words = { moment: st?.texts[0], staging: st?.texts[1], time: st?.texts[2], camera: st?.texts[3], place: enPlace(loc), props, cast }
        const why = [st, en.get(`location:${loc?.id}`), ...shotProps(p.props, sh).map((x) => en.get(`prop:${x.id}`)), ...this.castIn(p, sh).map((c) => en.get(`cast:${c.as}`))].find((t) => t?.error)?.error
        const sketchEnNote = why ? `Drawn from the original words: they couldn’t be put into English (${why.replace(/[.\s]+$/, '')}).` : null
        // two characters or more with their own LoRAs for the film's model: drawn from words, each LoRA on its own person
        const castFam = [drawer, editor].find((f) => this.sketchCast(p, sh, f, haveLoras))
        const together = castFam ? this.sketchCast(p, sh, castFam, haveLoras) : null
        const plan = together ? this.sketchPlan(p, sc, sh, { editor: null, drawer: castFam, loc, words }) : this.sketchPlan(p, sc, sh, { editor, drawer, loc, words })
        // one shot that can't be drawn is marked and skipped; the others are still drawn (GitHub #116)
        try {
          const own = this.characterLoras(p, sh, plan.fam, haveLoras)
          const loras = [...own.loras, ...lorasFor(plan.fam, sh).filter((l) => !own.loras.some((x) => x.name === l.name))]
          const prompt = own.trigger && !plan.prompt.toLowerCase().includes(own.trigger.toLowerCase()) ? `${own.trigger}, ${plan.prompt}` : plan.prompt
          const rec = await images.create({ ...(together ? { character: together[0], with: together.slice(1) } : {}), mode: plan.refs.length ? 'edit' : 'generate', model: plan.fam.models[0], prompt, loras, aspect: p.aspect, megapixels: sketchMegapixels(plan.fam), count: 1, refs: plan.refs, keepAspect: true, name: `${p.name} · ${sc.location || 'scene'} · ${i + 1}`, tag: `film:${p.id}` })
          this.patch(id, (q) => Object.assign(this.find(q, sh.id).sh, { sketchSet: rec.id, sketch: null, sketchStale: false, sketchError: null, sketchEnNote, sketchLeftOut: plan.leftOut.length ? { names: plan.leftOut, family: plan.fam.label, max: plan.max } : null }))
          made.push({ shot: sh.id, set: rec.id })
        } catch (err) {
          this.patch(id, (q) => Object.assign(this.find(q, sh.id).sh, { sketchError: err.message, sketchEnNote }))
          failed.push(err.message)
        }
      }
    // nothing could be drawn: say why (each shot also keeps its own reason)
    if (!made.length && failed.length) throw new Error(failed[0])
    return made
  }
  // What one shot's sketch is drawn with and from: the family, the pictures within its limit (the place, the faces
  // that matter most with the speaker first, then the props and product kept exactly), and the prompt, which names
  // the pictures the family's way and the rest in words. -> { fam, refs, prompt, leftOut: names, max }
  // words: the shot's, its place's and its props' words in English (sketchEnglish); without them, its own words.
  sketchPlan(p, sc, sh, { editor, drawer, loc = null, words = null }) {
    const people = editor ? this.onScreen(p, sh, Infinity) : []
    const place = editor ? placePicture(loc, sh) : null
    const inEnglish = (t) => {
      const e = words?.props?.get(String(t.name || '').toLowerCase())
      return e ? { ...t, name: e.name, description: e.description ?? t.description } : t
    }
    const things = editor ? this.thingsIn(p, sh).map(inEnglish) : []
    const spot = words?.place || loc
    const max = editor ? editor.maxRefs || (editor.id === 'krea2' ? 1 : editor.id === 'qwen21' ? 3 : 6) : 0
    const pick = editor ? sketchRefs({ max, people: people.map((x) => ({ name: x.ch.name, face: x.face })), things, place, speaker: sh.speaker }) : { faces: [], things: [], place: null, leftOut: [], thingsLeftOut: [] }
    const refs = [...pick.faces.map((x) => x.face), ...pick.things.map((x) => x.file), ...(pick.place ? [pick.place] : [])]
    const fam = refs.length ? editor : drawer
    // a made-up role's description and outfits in English where they were translated (sketchEnglish)
    const castEn = (n) => words?.cast?.get((p.cast || []).find((x) => first(x.as) === first(n) || (x.characterId && first(this.character(x.characterId)?.name) === first(n)))?.as)
    const describe = (name) => (this.madeUp(p, name) ? castEn(name)?.description ?? this.madeUp(p, name).description ?? '' : '')
    const named = [...pick.faces, ...pick.leftOut].map((x) => x.name)
    // only the people in the shot, at its first moment (GitHub #125): cut again after the English, which keeps names
    const who = this.shotPeople(p, sh)
    const roleOf = (n) => (p.cast || []).find((x) => first(x.as) === first(n) || (x.characterId && first(this.character(x.characterId)?.name) === first(n)))
    const prompt = sketchPrompt({
      action: sketchMoment(words?.moment ?? sh.action, who),
      camera: words?.camera || sh.camera,
      place: spot?.name || sc.location,
      time: words?.time ?? sc.time,
      description: spot?.description,
      look: p.look?.notes,
      faces: pick.faces.map((x) => x.name),
      things: pick.things,
      placeRef: !!pick.place && refs.length > 0,
      others: pick.leftOut.map((x) => ({ name: x.name, description: describe(x.name) })),
      // a prop with no picture in this sketch (none drawn yet, or no room) is described in words
      thingWords: [...pick.thingsLeftOut, ...(editor ? [] : this.thingsIn(p, sh)), ...this.propsNamed(p, sh).filter((x) => !x.file)].map(inEnglish),
      staging: sketchStaging(words?.staging ?? sh.staging, who),
      outfits: this.outfitsFor(p, [...named, sh.speaker, ...(sh.characters || [])]).map(([n, o]) => [n, castEn(n)?.outfit || o]),
      family: refs.length ? fam.id : null,
      // everyone in the shot, for the closing "only people" line; the role and preset names a face goes by
      present: who.keep,
      animals: who.keep.filter((n) => looksAnimal(n, describe(n), castEn(n)?.description, roleOf(n)?.description)),
      aliases: Object.fromEntries(pick.faces.map((x) => [x.name, [roleOf(x.name)?.as, roleOf(x.name)?.characterId && this.character(roleOf(x.name).characterId)?.name].filter(Boolean)]))
    })
    return { fam, refs, prompt, leftOut: pick.leftOut.map((x) => x.name), max }
  }
  // A sketch's words in English (GitHub #118): picture models follow English best, and a Dutch film's words drew
  // Dutch text on screens. items: [{ kind: 'shot' | 'location' | 'prop' | 'cast', id, src: [texts] }] (a cast entry's id is its role). Words that already look
  // English cost nothing; the rest go to the film's writer in one call (a few at a time) and are kept on the shot,
  // place or prop as sketchEn { key, texts } until their words change, so Redraw every sketch asks again only for
  // what changed. Sketches use them, and a shot's video prompt uses its place's and props' (videoWords, GitHub #126);
  // the film's own words and its shots' saved H3 prompts stay as they are.
  // -> Map 'kind:id' -> { texts, error } (error: why they couldn't be put into English; texts are then the originals)
  async sketchEnglish(id, items) {
    const p = this.get(id)
    const holder = (q, it) => (it.kind === 'shot' ? this.find(q, it.id)?.sh : it.kind === 'cast' ? (q.cast || []).find((c) => c.as === it.id) : (it.kind === 'location' ? q.locations : q.props || []).find((x) => x.id === it.id))
    const out = new Map()
    const ask = []
    for (const it of items) {
      const k = `${it.kind}:${it.id}`
      if (out.has(k) || ask.some((a) => a.k === k)) continue
      const src = it.src.map((s) => String(s || '').trim())
      if (!src.some(Boolean) || looksEnglish(src.join('\n'))) {
        out.set(k, { texts: src, error: null })
        continue
      }
      const key = createHash('sha1').update(JSON.stringify(src)).digest('hex').slice(0, 16)
      const kept = holder(p, it)?.sketchEn
      if (kept?.key === key && kept.texts?.length === src.length) out.set(k, { texts: kept.texts, error: null })
      else ask.push({ it, k, src, key })
    }
    // a small local writer stays reliable with a few texts per call
    for (let i = 0; i < ask.length; ) {
      const batch = []
      for (let n = 0; i < ask.length && (!batch.length || n + ask[i].src.length <= 24); i++) (batch.push(ask[i]), (n += ask[i].src.length))
      try {
        const english = await this.toEnglish(batch.flatMap((a) => a.src))
        let j = 0
        const done = batch.map((a) => ({ ...a, texts: a.src.map((s) => ((t) => (s ? t || s : ''))(String(english[j++] || '').trim())) }))
        this.patch(id, (q) => {
          for (const a of done) {
            const h = holder(q, a.it)
            if (h) h.sketchEn = { key: a.key, texts: a.texts }
          }
        })
        for (const a of done) out.set(a.k, { texts: a.texts, error: null })
      } catch (err) {
        for (const a of batch) out.set(a.k, { texts: a.src, error: err?.message || String(err) })
      }
    }
    return out
  }
  // A shot's place and props in English for its video prompt (GitHub #126): a Dutch place description in the
  // subject definitions was read aloud as dialogue in a voice-sample shot, while everything else was English. The
  // same words as the sketches' (sketchEnglish: kept from the sketches, else asked once and kept; a writer that fails
  // leaves the original words). -> { place: { name, description } | null, propName(name), pairs: [[original, English]] }
  async videoWords(p, loc, sh) {
    const props = shotProps(p.props || [], sh).filter((x) => x.id)
    const items = [...(loc?.id ? [{ kind: 'location', id: loc.id, src: [loc.name, loc.description] }] : []), ...props.map((x) => ({ kind: 'prop', id: x.id, src: [x.name, x.description] }))]
    const en = items.length ? await this.sketchEnglish(p.id, items).catch(() => new Map()) : new Map()
    const said = (k) => en.get(k)?.texts
    const pl = loc?.id ? said(`location:${loc.id}`) : null
    const place = loc ? { name: pl?.[0] || loc.name, description: pl ? pl[1] || loc.description : loc.description } : null
    const names = new Map(props.map((x) => [String(x.name || '').toLowerCase(), said(`prop:${x.id}`)?.[0] || x.name]))
    return {
      place,
      propName: (n) => names.get(String(n || '').toLowerCase()) || n,
      pairs: [...(loc ? [[loc.name, place.name]] : []), ...props.map((x) => [x.name, names.get(String(x.name || '').toLowerCase())])]
    }
  }
  // Texts into English by the film's writer (the one its other writing steps use; never the paid Context IR, which
  // only rewrites H3 prompts: the local writer stands in). -> the texts in English, in the same order
  async toEnglish(texts) {
    const w = this.writer() || { engine: 'local' }
    const writer = w.engine === 'contextir' ? { engine: 'local' } : w
    const schema = { type: 'object', properties: { english: { type: 'array', items: { type: 'string' } } }, required: ['english'] }
    const out = await this.askWriter(writer, { system: ENGLISH_RULES, user: JSON.stringify({ texts }), schema, cpu: await this.studio().gpuBusy().catch(() => false), temperature: 0.1, timeoutMs: 180000 })
    if (!Array.isArray(out?.english) || out.english.length !== texts.length) throw new Error('The writer gave back a different number of texts')
    return out.english
  }
  // This PC's picture models: editor (Flux.2 or Flux 3 Klein, which keep a face, a place and the film's frame) and
  // drawer (any model that draws from words).
  // p: the film; its settings.picture picks the model (GitHub #34). An editing model draws every sketch that keeps
  // a face or a place; a model that only draws from words draws them from words (faces are then not kept).
  async pictureModels(what, p = null) {
    const images = this.images()
    if (!images) throw new Error(`${what} need IV Studio on this PC.`)
    const st = await images.status()
    if (st.error) throw new Error(st.error)
    const pick = p?.settings?.picture && p.settings.picture !== 'auto' ? p.settings.picture : null
    if (pick) {
      const fam = st.families.find((x) => x.id === pick)
      if (!fam) throw new Error(`The film's picture model "${pick}" isn't one IV Studio knows. Pick another in the film's settings.`)
      if (!fam.ready || !fam.models.length) throw new Error(`${fam.label || pick} isn't set up on this PC, and this film draws with it. Set it up in Settings → Setup, or pick another picture model in the film's settings.`)
      // the film's own checkpoint in that family (settings.pictureModel, GitHub #128) goes first, so every picture drawn
      // for the film (sketches, faces, places, the look book) uses it; one no longer on this PC falls back to the first
      const want = p.settings.pictureModel
      const chosen = want && fam.models.includes(want) ? { ...fam, models: [want, ...fam.models.filter((m) => m !== want)] } : fam
      return { images, editor: chosen.edit ? chosen : null, drawer: chosen, st, picked: chosen, modelMissing: want && !fam.models.includes(want) ? want : null }
    }
    const { editor, drawer } = autoPictureModels(st.families)
    if (!drawer) throw new Error(`${what} need a picture model. Set one up in Settings → Setup (Flux.2 Klein or Z-Image Turbo).`)
    return { images, editor, drawer, st }
  }
  // The film's picture LoRAs (GitHub #128) as a picker: (fam, shot?) -> the [{ name, strength }] to draw with in that
  // family. A shot with its own list (sh.sketchLoras; [] is none) uses it instead of the film's. A LoRA is made for
  // one picture model, so one of another family (the film's model changed after it was picked) stays on the list
  // but isn't sent, and nor is one ComfyUI no longer has. With a picked model, only pictures drawn with it get them:
  // the angles, drawn with Qwen Image 2.1 whatever the pick, get none for an H3 Image film, as the film's settings say.
  // The family is the one My LoRAs shows (the person's own choice, else Civitai's, else the file name); without that
  // list, the family it was picked as, else its name.
  async pictureLoras(p) {
    const lists = [p.settings?.pictureLoras, ...(p.scenes || []).flatMap((sc) => sc.shots.map((sh) => sh.sketchLoras))]
    const known = lists.some((l) => l?.length) ? await this.loraFamilies() : null
    const familyOfLora = (l) => (known ? known.get(l.name) : l.family || familyOf({ name: l.name }))
    const picked = p.settings?.picture && p.settings.picture !== 'auto' ? p.settings.picture : null
    return (fam, sh = null) => {
      if (!fam || (picked && fam.id !== picked)) return []
      const list = Array.isArray(sh?.sketchLoras) ? sh.sketchLoras : p.settings?.pictureLoras || []
      return list.filter((l) => l?.name && familyOfLora(l) === fam.id).map((l) => ({ name: l.name, strength: Number(l.strength ?? 1) }))
    }
  }
  // name -> family for every LoRA ComfyUI can load, as My LoRAs lists them; null when that list can't be read.
  async loraFamilies() {
    const lib = this.loras?.()
    const items = lib?.yours ? await lib.yours().catch(() => null) : null
    return items ? new Map(items.map((x) => [x.name, x.family])) : null
  }
  // Waits for a picture set (about 20 s) and returns its first file.
  async picture(images, rec, what) {
    for (const end = Date.now() + 600e3; Date.now() < end; await new Promise((r) => setTimeout(r, 2000))) {
      const r = await images.get(rec.id)
      if (r.files?.length) return r.files[0]
      if (['error', 'cancelled'].includes(r.status)) throw new Error(r.error || `The ${what} failed.`)
    }
    throw new Error(`The ${what} took too long.`)
  }
  // Draws the empty place in the film's frame and waits for it. Returns the picture file.
  async drawPlace(images, fam, p, loc, sc) {
    const loras = (await this.pictureLoras(p))(fam)
    const rec = await images.create({ mode: 'generate', model: fam.models[0], prompt: placePrompt({ place: loc.name, time: sc.time, description: loc.description, look: p.look?.notes }), loras, aspect: p.aspect, megapixels: sketchMegapixels(fam), count: 1, name: `${p.name} · ${loc.name}`, tag: `film:${p.id}` })
    return this.picture(images, rec, 'place picture')
  }
  // Draws a face for someone no character preset plays (from their description, if the person gave one) and keeps
  // it on their cast entry ({ as, characterId: null, description, face }). again: a new face.
  async drawFace(id, role, { again = false } = {}) {
    const p = this.get(id)
    const { images, drawer } = await this.pictureModels('Faces', p)
    const entry = this.madeUp(p, role) || { as: role, characterId: null, description: '', face: null }
    if (entry.face && fs.existsSync(entry.face) && !again) return entry
    // their description and outfit in English when the sketches put them into English (sketchEnglish keeps them on
    // the cast entry until the words change): a Dutch description went into the face's prompt as it was
    const src = [entry.description, entry.outfit].map((s) => String(s || '').trim())
    const kept = entry.sketchEn
    const en = kept?.key === createHash('sha1').update(JSON.stringify(src)).digest('hex').slice(0, 16) && kept.texts?.length === 2 ? kept.texts : src
    const loras = (await this.pictureLoras(p))(drawer)
    const rec = await images.create({ mode: 'generate', model: drawer.models[0], prompt: facePrompt({ role: entry.as, description: en[0] || src[0], look: p.look?.notes, outfit: en[1] || src[1] }), loras, aspect: '3:4', megapixels: sketchMegapixels(drawer), count: 1, seed: again ? Math.floor(Math.random() * 1e9) : null, name: `${p.name} · ${entry.as}`, tag: `film:${p.id}` })
    const face = await this.picture(images, rec, 'face')
    const q = this.patch(id, (x) => {
      const old = this.madeUp(x, role)
      if (old) old.face = face
      else x.cast.push({ ...entry, face })
      // their shots' sketches were drawn with the old face (or none)
      for (const sc of x.scenes) for (const sh of sc.shots) if ((sh.sketch || sh.sketchSet) && [sh.speaker, ...(sh.characters || [])].some((n) => first(n) === first(role))) sh.sketchStale = true
    })
    return this.madeUp(q, role)
  }
  // The person's own picture as a made-up role's face (concept art, a reference sheet, a photo of an actor who
  // agreed): copied into the film's faces/ folder and kept on their cast entry, like a drawn face. Their existing
  // sketches are marked to redraw.
  useFace(id, role, file) {
    if (!file || !fs.existsSync(file)) throw new Error('Pick a picture of their face.')
    if (!/\.(png|jpe?g|webp)$/i.test(file)) throw new Error('Use a PNG, JPEG or WebP picture.')
    const p = this.get(id)
    const entry = this.madeUp(p, role) || { as: role, characterId: null, description: '', face: null }
    const dir = path.join(this.dir, 'faces')
    fs.mkdirSync(dir, { recursive: true })
    const face = path.join(dir, `${id}_${first(entry.as).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'face'}_${Date.now()}_${id6()}${path.extname(file).toLowerCase()}`)
    fs.copyFileSync(file, face)
    const q = this.patch(id, (x) => {
      const old = this.madeUp(x, role)
      if (old) old.face = face
      else x.cast.push({ ...entry, face })
      for (const sc of x.scenes) for (const sh of sc.shots) if ((sh.sketch || sh.sketchSet) && [sh.speaker, ...(sh.characters || [])].some((n) => first(n) === first(role))) sh.sketchStale = true
    })
    return this.madeUp(q, role)
  }
  // Takes someone who doesn't speak out of the film (GitHub #116: the planner made up roles for a rover and soldiers
  // seen only on a screen, and a made-up role had no way out): their cast entry and drawn face go, they leave every
  // shot's on-screen list (so no face is drawn for them again), and those shots' sketches are marked to redraw.
  leaveOut(id, role) {
    const name = String(role || '').trim()
    if (!name) throw new Error('Say who to take out.')
    const p = this.get(id)
    const speaks = p.scenes.some((sc) => sc.elements?.some((e) => e.type === 'dialogue' && first(e.who) === first(name)) || sc.shots.some((sh) => first(sh.speaker) === first(name)))
    if (speaks) throw new Error(`${name} speaks in the film, so they stay in it. Pick who plays them instead.`)
    return this.patch(id, (q) => {
      q.cast = q.cast.filter((c) => first(c.as) !== first(name))
      q.leftOut = [...new Set([...(q.leftOut || []).filter((n) => first(n) !== first(name)), name])]
      for (const sc of q.scenes)
        for (const sh of sc.shots) {
          if (!(sh.characters || []).some((n) => first(n) === first(name))) continue
          sh.characters = sh.characters.filter((n) => first(n) !== first(name))
          if (sh.sketch || sh.sketchSet) sh.sketchStale = true
        }
    })
  }
  // More views of a place, drawn from its photo with the QMA camera angles LoRA (see ANGLES): quarter, side and wide.
  // Sketches and shots then take the view that suits their camera (placePicture).
  async drawAngles(id, locationId, { views = Object.keys(ANGLES) } = {}) {
    const { images, st } = await this.pictureModels('Angles')
    const qwen = st.families.find((f) => f.id === 'qwen21' && f.ready && f.edit && f.models.length)
    const info = await this.studio().comfy.objectInfo('LoraLoaderModelOnly').catch(() => null)
    const field = info?.LoraLoaderModelOnly?.input?.required?.lora_name
    const lora = (field?.[1]?.options || field?.[0] || []).find((n) => /qwen-image-2\.1-qma-camera-angles/i.test(n))
    if (!qwen || !lora) throw new Error('More angles need Qwen Image 2.1 and the QMA camera angles LoRA. Get them in Settings → Setup.')
    const model = qwen.models.find((m) => !/[-_]UC[-_]/i.test(m)) || qwen.models[0]
    const p = this.get(id)
    const loc = p.locations.find((l) => l.id === locationId)
    if (!loc) throw new Error('No such place.')
    const photo = loc.pictures.find((f) => fs.existsSync(f))
    if (!photo) throw new Error('Add or draw a photo of the place first; the angles are drawn from it.')
    const angles = []
    // the camera LoRA first, then the film's picture LoRAs when the film draws with Qwen Image 2.1 (GitHub #128): the
    // angles draw with Qwen whatever the film's picture model is, so another model's LoRAs aren't sent
    const loras = [{ name: lora, strength: 1 }, ...(await this.pictureLoras(p))(qwen).filter((l) => l.name !== lora)]
    // the LoRA card's settings: strength 1, 30 steps, CFG 3, about 1 MP (about 50 s a view on the 4090)
    for (const view of views.filter((v) => ANGLES[v])) {
      const rec = await images.create({ mode: 'edit', model, prompt: ANGLES[view], loras, refs: [photo], megapixels: 1, steps: 30, cfg: 3, count: 1, seed: 42, name: `${p.name} · ${loc.name} · ${view}`, tag: `film:${p.id}` })
      angles.push({ view, file: await this.picture(images, rec, `${view} view`), from: photo })
    }
    const q = this.patch(id, (x) => {
      const l = x.locations.find((y) => y.id === locationId)
      l.angles = [...(l.angles || []).filter((a) => !angles.some((b) => b.view === a.view)), ...angles]
    })
    return q.locations.find((l) => l.id === locationId)
  }
  // A shot's finished sketch becomes its picture (shot.sketch); a failed one is dropped so it can be redone.
  async refreshSketches(p) {
    const images = this.images()
    if (!images) return p
    for (const sc of p.scenes)
      for (const sh of sc.shots) {
        if (!sh.sketchSet || sh.sketch) continue
        const rec = await images.get(sh.sketchSet).catch(() => null)
        if (!rec || ['error', 'cancelled'].includes(rec.status)) {
          // the picture model's own error stays on the shot, so the board can say why it has no sketch
          const why = rec?.status === 'error' ? rec.error || 'The picture model stopped with an error.' : null
          this.patch(p.id, (q) => Object.assign(this.find(q, sh.id).sh, { sketchSet: null, ...(why ? { sketchError: why } : {}) }))
          sh.sketchSet = null
          if (why) sh.sketchError = why
        } else if (rec.files?.length) {
          this.patch(p.id, (q) => (this.find(q, sh.id).sh.sketch = rec.files[0]))
          sh.sketch = rec.files[0]
        } else sh.sketching = rec.status === 'running' ? 'drawing' : 'waiting'
      }
    return p
  }

  // Hunts previews for a shot (an ordinary IV Studio shot: it shows in Shots too).
  // With voice (the default), a line its character has a voice for is said first, so the shot lip-syncs to it;
  // if the voice engine can't, the shot renders with H3's own voice. With fromSketch (the default) a shot that
  // has a sketch opens exactly on it (Frames mode), so the film keeps the storyboard's framing and faces.
  async render(id, shotId, opts = {}) {
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    const { sh } = this.find(this.get(id), shotId)
    if (!sh.prompt.trim()) throw new Error('This shot has no prompt yet. Write it first.')
    if (paidPick(this.get(id), sh)) throw new Error(PAID_LATER(this.get(id), sh))
    return (await this.filmShots(id, [shotId], opts))[0]
  }
  // A line its character has a voice for is said first (voice), while the shot shows "Saying the line".
  // A shot whose line goes in as a voice sample (#121) locks nothing, so nothing is said first.
  needsLine(sh, voice = true, p = null) {
    if (p && lineModeOf(p, sh) === 'sample' && this.voiceSampleFor(p, sh)) return false
    return voice && !!sh.line && !sh.voiceLine && !!(p ? this.voiceIdFor(p, sh) : this.character(sh.character)?.voiceId) && !!this.voices()
  }
  // The Voices library voice that says a shot's line: its character's, else its made-up speaker's (#121).
  voiceIdFor(p, sh) {
    const own = this.character(sh.character)?.voiceId
    if (own) return own
    const v = sh.speaker ? this.madeUp(p, sh.speaker)?.voice : null
    return v?.voiceId || null
  }
  // The speaker's voice sample for the sample route (#121): a made-up role's own sample or picked voice, else their
  // character's voice. { file, language, name } or null.
  voiceSampleFor(p, sh) {
    if (!sh?.line) return null
    const role = sh.speaker ? this.madeUp(p, sh.speaker) : null
    if (role?.voice?.sample && fs.existsSync(role.voice.sample)) return { file: role.voice.sample, language: role.voice.language || null, name: role.voice.name || 'their sample' }
    const voiceId = role?.voice?.voiceId || this.character(sh.character)?.voiceId
    if (!voiceId) return null
    try {
      const v = this.voices()?.get(voiceId)
      if (v?.reference && fs.existsSync(v.reference)) return { file: v.reference, language: (role?.voice?.voiceId === voiceId && role.voice.language) || v.language || null, name: v.name }
    } catch {}
    return null
  }
  // What the board says about a shot's line (#120, #121): the seconds it films at, how the line is used, the voice
  // sample, and warnings (spare time with nothing to see; a sample in another language than the line).
  speechOf(p, sh) {
    if (!sh.line) return null
    const seconds = fitSeconds(sh)
    const mode = lineModeOf(p, sh)
    const sample = this.voiceSampleFor(p, sh)
    const warnings = [lineFitWarning(sh, seconds), mode === 'sample' && sample ? languageWarning(lineLanguage(sh.prompt), sample.language) : null].filter(Boolean)
    return { seconds, spoken: spokenLength(sh), mode, sample: sample ? { name: sample.name, language: sample.language } : null, ...(mode === 'sample' && !sample ? { noSample: true } : {}), warnings }
  }
  // A locked recording padded with quiet room tone to near the end of the shot (#121: a short line was said again in
  // the empty seconds after it). The padded copy sits beside the recording; the recording itself is untouched.
  // Without ffmpeg, or when it already nearly fills the shot, the recording as it is.
  async paddedLine(voiceLine, seconds) {
    const file = voiceLine?.file
    const target = padTarget(voiceLine?.duration, seconds)
    if (!file || !target || !this.edits?.ffmpeg || !fs.existsSync(file)) return file || null
    const out = file.replace(/\.wav$/i, '') + `_pad${String(target).replace('.', '_')}.wav`
    if (fs.existsSync(out)) return out
    try {
      await this.edits.run(padArgs(file, out, target))
      return fs.existsSync(out) ? out : file
    } catch {
      return file
    }
  }
  // A voice for a made-up role (#121), no LoRA or RefMod: a 5 to 15 s sample of how they sound (longer ones are cut
  // to 15 s). Whisper notes its language when the voice engine is set up, for the language check.
  async useVoiceSample(id, role, file) {
    const p = this.get(id)
    if (!this.madeUp(p, role)) throw new Error('Only a made-up role takes a voice sample here. A character from the Characters page uses its own voice.')
    if (!file || !fs.existsSync(file)) throw new Error('Pick a sound file.')
    if (!this.edits?.ffmpeg) throw new Error('Voice samples need IV Studio on this PC.')
    const dir = path.join(this.dir, 'voices')
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, `${id}_${first(role).replace(/[^\p{L}\p{N}]+/gu, '') || 'role'}_${Date.now()}.wav`)
    await this.edits.run(['-y', '-i', file, '-vn', '-t', String(SAMPLE_SECONDS.max), '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', out])
    const { duration } = await probe(this.edits.ffprobe, out)
    if (!duration || duration < SAMPLE_SECONDS.min - 0.5) {
      fs.rmSync(out, { force: true })
      throw new Error(duration ? `The sample is ${duration.toFixed(1)} s. A voice sample needs ${SAMPLE_SECONDS.min} to ${SAMPLE_SECONDS.max} s of them talking.` : 'That file has no sound.')
    }
    const timed = this.voices() ? await this.voices().transcribeTimed(out).catch(() => null) : null
    const voice = { sample: out, name: path.basename(file), language: timed?.language || null, seconds: +duration.toFixed(2) }
    this.patch(id, (q) => {
      const c = this.madeUp(q, role)
      if (c) c.voice = voice
    })
    return voice
  }
  // A voice from the Voices library for a made-up role (#121): it says their lines (Say the line) and is their
  // sample for "Voice sample as reference". voiceId null takes the role's voice off.
  pickVoice(id, role, voiceId) {
    const p = this.get(id)
    if (!this.madeUp(p, role)) throw new Error('Only a made-up role takes a voice here. A character from the Characters page uses its own voice.')
    let voice = null
    if (voiceId) {
      const v = this.voices()?.get(voiceId)
      if (!v) throw new Error('That voice is not in your voices.')
      voice = { voiceId: v.id || voiceId, name: v.name || 'Voice', language: v.language || null }
    }
    this.patch(id, (q) => {
      const c = this.madeUp(q, role)
      if (!c) return
      if (voice) c.voice = voice
      else delete c.voice
    })
    return voice
  }
  // Every line is said before any shot renders: a render stops the voice engine to free the GPU, so saying
  // and rendering in turn would load the voice models again for every shot. Until then the shots show as
  // speaking or queued, and a second Film it is refused.
  async filmShots(id, shotIds, { voice = true, ...opts } = {}) {
    const run = { speaking: null, waiting: new Set(shotIds) }
    this.filming.set(id, run)
    this.onChange(id)
    try {
      for (const shotId of shotIds) {
        // LTX 2.5 speaks the words in its prompt itself, so nothing is said first
        const q = this.get(id)
        const { sh: one } = this.find(q, shotId)
        if (shotVideo(q, one).engine === LTX || !this.needsLine(one, voice, q)) continue
        run.speaking = shotId
        this.onChange(id)
        await this.speak(id, shotId).catch(() => {}) // without the voice engine, H3 voices the line itself
      }
      run.speaking = null
      const jobs = []
      for (const shotId of shotIds) {
        jobs.push(await this.queueShot(id, shotId, opts))
        run.waiting.delete(shotId)
      }
      return jobs
    } finally {
      this.filming.delete(id)
      this.onChange(id)
    }
  }
  // Whether Film it's shots go to ComfyUI one at a time (GitHub #94): with the AMD crash guard on (Settings → Your PC,
  // this PC's ComfyUI on Windows with an AMD card). Sent together they all wait in ComfyUI's own queue, where the guard
  // can't free its memory between them, and ComfyUI crashed on the second (duder3d's log: the text encoder loaded again
  // straight after the last render, no unload between). The Shots page, one run at a time, didn't crash.
  async oneByOne() {
    try {
      return !!(await this.studio().comfy?.amdHolds?.())
    } catch {
      return false
    }
  }
  // A shot's previews, as Film it sends them. With the AMD crash guard on, the shot goes into the queue instead
  // (oneByOne): the queue sends one run to ComfyUI at a time, and the guard frees ComfyUI's memory before each.
  // Returns the job, or { queued, projectId, status: 'queued' } for a shot waiting in the queue.
  async queueShot(id, shotId, opts = {}) {
    const { input, filmed } = await this.shotRequest(id, shotId, opts)
    const queue = this.queue()
    if (queue && (await this.oneByOne())) {
      const p = this.get(id)
      const { sc, sh } = this.find(p, shotId)
      const item = queue.add(input, { label: this.storyLabel(p, sc, sh) })
      this.patch(id, (q) => Object.assign(this.find(q, shotId).sh, filmed, { queued: item.id }))
      Promise.resolve(queue.tick?.()).catch(() => {})
      return { queued: item.id, projectId: input.projectId, status: 'queued' }
    }
    const job = await this.studio().generatePreviews(input)
    this.patch(id, (q) => Object.assign(this.find(q, shotId).sh, filmed))
    return job
  }
  // What Film it sends for a shot (generatePreviews' input) and what the shot records once it's sent. The shot gets
  // its project (in Shots) here if it has none yet.
  async shotRequest(id, shotId, { previews, seed, fromSketch = true, room: useRoom = true, previs: usePrevis = true } = {}) {
    const studio = this.studio()
    const p = this.get(id)
    const { sc, sh } = this.find(p, shotId)
    let projectId = sh.projectId
    try {
      if (projectId) studio.getProject(projectId)
    } catch {
      projectId = null
    }
    if (!projectId) {
      const n = sc.shots.indexOf(sh) + 1
      const shot = studio.createProject(`${p.name} · ${sc.location || sc.heading} · ${n}`)
      projectId = shot.id
      this.patch(id, (q) => (this.find(q, shotId).sh.projectId = projectId))
    }
    if (paidPick(p, sh)) throw new Error(PAID_LATER(p, sh))
    // an LTX 2.5 shot (GitHub #34; the film's model or the shot's own pick): words, or the sketch as the first frame;
    // no LoRAs, faces or voice lines
    if (shotVideo(p, sh).engine === LTX) {
      const sketch = fromSketch && sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
      const spec = isSpeed(p.settings?.speed) ? SPEEDS[p.settings.speed] : null
      return {
        input: { projectId, engine: LTX, mode: sketch ? 'frames' : 'text', prompt: sh.prompt, media: sketch ? [{ kind: 'picture', file: sketch }] : [], character: 'none', aspect: p.aspect, seconds: sh.seconds, previews: previews ?? spec?.previews ?? 2, seed: seed ?? shotSeed(sh) },
        filmed: { filmedFrom: sketch ? 'sketch' : 'prompt', previs: null }
      }
    }
    // the place's and props' names in English outside the spoken lines, as in its subject definitions (GitHub #126)
    const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    const words = await this.videoWords(p, loc, sh)
    const said = namesInEnglish(noMusic(oneTake(sh.line ? sh.prompt : withSilence(sh.prompt))), words.pairs)
    previews = previews ?? (this.speedFor(p).speed ? undefined : 3)
    if (sh.continues) return this.continuedRequest(p, sc, sh, { projectId, said, previews, seed })
    // fitted toward its recorded line instead of only growing (#120: spare seconds get filled with extra words)
    const seconds = fitSeconds(sh)
    // the line as a voice sample (#121): the speaker's sample as <Audio 1>, nothing locked
    const sample = lineModeOf(p, sh) === 'sample' ? this.voiceSampleFor(p, sh) : null
    const sketch = fromSketch && sh.sketch && !sh.sketchStale && fs.existsSync(sh.sketch) ? sh.sketch : null
    // with a picture of the place too, reference to video keeps the room the same however the camera moves
    // with a look book the place's picture goes into every shot, sketch or not, so the place stays the same
    const room = useRoom && (sketch || p.lookbook?.at) ? placePicture(loc, sh) : null
    // a staged shot whose camera arcs films from its previs: H3 follows a previs's arc and barely arcs from words
    // (other moves and walks do as well from the staging words, and faster)
    const moving = usePrevis && needsPrevis(sh.stage)
    const clip = moving && this.previs() ? await this.previs().make({ stage: sh.stage, seconds, aspect: p.aspect, name: `${p.name} ${sc.shots.indexOf(sh) + 1}` }).catch(() => null) : null
    // the shot's character comes from its LoRA; anyone else in the cast on screen comes from their face picture, and
    // a made-up person's drawn face always comes along (References mode), or H3 makes up a new face each shot
    const faces = this.onScreen(p, sh).filter((x) => x.ch.id !== sh.character)
    // a commercial's product, when the shot shows it: its photo, kept exactly (productIn)
    const product = this.thingsIn(p, sh)
    const reference = room || clip || faces.some((x) => x.made) || product.length > 0 || !!sample
    const others = reference ? faces : []
    const roomed = reference ? withRoom(said, { place: words.place?.name, description: words.place?.description, people: others.map((x) => x.ch.name.split(/\s+/)[0]), outfits: Object.fromEntries(others.map((x) => [first(x.ch.name), this.outfitOf(p, x.ch.name)])), sketch: !!sketch, room: !!room, previs: clip ? sh.stage : null, outside: isOutside(sc), things: product.map((x) => ({ name: x.kind === 'prop' ? words.propName(x.name) : x.name, kind: x.kind })) }) : null
    // who speaks, as the prompt names them: a face's subject, else the shot's own character
    const spk = sample ? others.findIndex((x) => first(x.ch.name) === first(sh.speaker)) : -1
    const who = spk >= 0 ? `<Subject ${spk + 1 + (room ? 1 : 0)}>` : this.character(sh.character) && (!sh.speaker || first(this.character(sh.character).name) === first(sh.speaker)) ? '{char}' : nameCase(sh.speaker) || 'the speaker'
    const input = {
      projectId,
      mode: reference ? 'reference' : sketch ? 'frames' : 'text',
      prompt: reference ? (sample ? withVoiceSample(roomed, { who }) : roomed) : sketch ? asFirstFrame(said) : said,
      media: reference
        ? [...(sketch ? [{ kind: 'picture', file: sketch }] : []), ...(room ? [{ kind: 'picture', file: room }] : []), ...others.map((x) => ({ kind: 'picture', file: x.face })), ...product.map((x) => ({ kind: 'picture', file: x.file })), ...(clip ? [{ kind: 'video', file: clip.file, hasAudio: false }] : []), ...(sample ? [{ kind: 'audio', file: sample.file }] : [])]
        : sketch
          ? [{ kind: 'picture', file: sketch }]
          : [],
      character: sh.character || 'none',
      seconds,
      aspect: p.aspect,
      ...this.speedFor(p),
      previews,
      extraLoras: p.look?.loras || [],
      // a locked recording, padded with quiet room tone to near the end of the shot (#121); none with a sample
      voiceLine: sample ? null : sh.voiceLine?.file ? await this.paddedLine(sh.voiceLine, seconds) : null,
      seed: seed ?? shotSeed(sh)
    }
    return { input, filmed: { filmedFrom: sketch ? 'sketch' : 'prompt', previs: clip?.file || null, lineMode: sample ? 'sample' : sh.voiceLine?.file ? 'locked' : null } }
  }
  // A continuous shot carries straight on from the previous shot's take (its finished take, else the picked or first
  // preview) as one unbroken take: Continue mode from that take's last 4 seconds. Its takes open with a replay of
  // the previous take, which the cut leaves out (roughCut).
  async continuedRequest(p, sc, sh, { projectId, said, previews, seed }) {
    const n = sc.shots.indexOf(sh)
    const prev = sc.shots[n - 1]
    if (!prev) throw new Error('The first shot of a scene has nothing to carry on from.')
    const st = this.shotState(prev)
    const take = st.final || st.candidates?.find((c) => c.n === (st.picked || st.suggested || 1)) || st.candidates?.[0]
    if (!take) throw new Error(`Film shot ${n} first: shot ${n + 1} carries straight on from its take.`)
    const file = await this.localCopy(take)
    const info = await probe(this.edits.ffprobe, file)
    const dir = path.join(this.dir, 'continue')
    fs.mkdirSync(dir, { recursive: true })
    const src = path.join(dir, `${p.id}_${sh.id}_${Date.now()}.mp4`)
    const silent = info.hasAudio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
    await this.edits.run(['-y', '-ss', String(Math.max(0, info.duration - 4)), '-i', file, ...silent, '-map', '0:v:0', '-map', info.hasAudio ? '0:a:0' : '1:a:0', '-r', '24', '-c:v', 'libx264', '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-shortest', src])
    const cut = await probe(this.edits.ffprobe, src)
    const input = {
      projectId,
      mode: 'continue',
      prompt: said,
      character: sh.character || 'none',
      // Continue counts its 22-frame overlap inside the length (H3 stops at 15 s)
      seconds: Math.min(15, +(sh.seconds + CONTINUE_OVERLAP).toFixed(2)),
      overlapFrames: 22,
      aspect: p.aspect,
      ...this.speedFor(p),
      previews,
      extraLoras: p.look?.loras || [],
      seed: seed ?? shotSeed(sh),
      media: [{ kind: 'video', file: src, duration: cut.duration, width: cut.width, height: cut.height, hasAudio: true }]
    }
    return { input, filmed: { filmedFrom: 'continue', previs: null } }
  }

  // GitHub #35: a film shot opened in Create with everything Film it would send (mode, prompt with its references,
  // the sketch, the place, the faces, character, LoRAs, length, shape, speed, seed and voice line), so every one of
  // Create's controls can change it. Create renders into the shot's own project, so its takes are the film shot's
  // takes (Pick a take, the rough cut): nothing has to be sent back. Its line is said first, as Film it does.
  async createRequest(id, shotId, { voice = true, ...opts } = {}) {
    const { sh } = this.find(this.get(id), shotId)
    if (!String(sh.prompt || '').trim()) throw new Error('This shot has no prompt yet: write it first.')
    if (this.needsLine(sh, voice, this.get(id))) await this.speak(id, shotId).catch(() => {})
    const { input, filmed } = await this.shotRequest(id, shotId, opts)
    const p = this.get(id)
    const { sc, sh: cur } = this.find(p, shotId)
    this.patch(id, (q) => Object.assign(this.find(q, shotId).sh, filmed))
    const { projectId, ...request } = applySpeed(input)
    const project = this.studio().getProject(projectId)
    return {
      request: { ...request, prompt: input.prompt },
      asked: { prompt: input.prompt, mode: input.mode, media: (input.media || []).map((m) => ({ kind: m.kind, file: m.file })), voiceLine: input.voiceLine || null, engine: shotVideo(p, cur).engine === LTX ? LTX : 'h3' },
      projectId,
      projectName: project?.name || '',
      from: 'film',
      film: { id, name: p.name, scene: p.scenes.indexOf(sc) + 1, shot: sc.shots.indexOf(cur) + 1 }
    }
  }
  // ---------- paid shots through the queue (film-timeline plan phase F3, builders plan B3) ----------
  // What a paid shot sends: Create's request for MAGI-2 or Seedance 2.5 on the shot's payer. Its prompt is the one
  // written for that model (F2), with the pictures that prompt names (promptRefs: the place, the product) in the same
  // order; the engine adds the character's face and the voice line after them, as when it was written. One take: a
  // paid take is final as it is (the plan's default for open question 5). No project yet: the run makes the shot's
  // project when it starts (projectName), so a cancelled confirm leaves nothing behind.
  paidRequest(p, sc, sh) {
    const v = shotVideo(p, sh)
    const ok = canUse(p, sc, sh, v.engine, v.payer)
    if (!ok.ok) throw new Error(ok.why)
    if (!v.payer) throw new Error(`Pick how ${NAMES[v.engine]} is paid for first (${{ happywan: 'your Higgsfield plan, fal.ai or Comfy credits', kling45: 'your Higgsfield plan', muse2: 'your Higgsfield plan or fal.ai' }[v.engine] || 'Comfy credits or your Higgsfield plan'}).`)
    if (sh.continues && sc.shots.indexOf(sh) > 0) throw new Error(`Carrying a take on with ${NAMES[v.engine]} isn’t built yet: film this shot with MiniMax H3.`)
    if (!String(sh.prompt || '').trim()) throw new Error('This shot has no prompt yet. Write it first.')
    if (this.writtenForOther(p, sh)) throw new Error(`Its prompt was written for ${NAMES[sh.promptFor || 'h3']}: write it again for ${NAMES[v.engine]} first.`)
    const ch = this.character(sh.character)
    const face = ch ? this.facePicture(ch) : null
    const refs = sh.promptRefs || []
    const media = refs.filter((r) => r.kind === 'picture' && r.file && r.file !== face && fs.existsSync(r.file)).map((r) => ({ kind: 'picture', file: r.file }))
    const voiceLine = refs.some((r) => r.kind === 'audio') && sh.voiceLine?.file && fs.existsSync(sh.voiceLine.file) ? sh.voiceLine.file : null
    let projectId = sh.projectId || null
    try {
      if (projectId) this.studio().getProject(projectId)
    } catch {
      projectId = null
    }
    return {
      ...(projectId ? { projectId } : { projectName: `${p.name} · ${sc.location || sc.heading} · ${sc.shots.indexOf(sh) + 1}` }),
      engine: v.engine,
      payer: v.payer,
      mode: refs.length ? 'reference' : 'text',
      prompt: sh.prompt,
      media,
      character: sh.character || 'none',
      seconds: Math.min(LENGTH[v.engine]?.[1] || 30, Math.max(LENGTH[v.engine]?.[0] || 4, Math.ceil(Number(sh.seconds) || 5))),
      aspect: p.aspect,
      previews: 1,
      // Seedance at 720p: a final as it is (its 480p Draft needs a paid finish, and the plan makes 720p or 1080p)
      // HappyWan at 720p too (its middle quality; filmmodels.js prices it so)
      ...(v.engine === 'seedance' || v.engine === 'happywan' ? { tier: '720p' } : {}),
      // Kling 4.5 at 1080p: its 480p draft needs a paid finish, so a film shot takes the final straight away
      ...(v.engine === 'kling45' ? { tier: '1080p' } : {}),
      seed: shotSeed(sh),
      ...(voiceLine ? { voiceLine } : {})
    }
  }
  // A paid shot's name in the queue and the confirm: the film, the scene and the shot ("Kiln Club · Shot 1 · Hook" for
  // a commercial, whose shots go by the ad's five parts).
  storyLabel(p, sc, sh) {
    if (p.kind === 'ad') {
      const all = p.scenes.flatMap((s) => s.shots)
      const n = all.findIndex((x) => x.id === sh.id)
      const beat = AD_BEATS.find((b) => b.id === beatsOf(all, p.ad)[n])
      return `${p.name} · Shot ${n + 1}${beat ? ` · ${beat.name}` : ''}`
    }
    return `${p.name} · Scene ${p.scenes.indexOf(sc) + 1} · Shot ${sc.shots.indexOf(sh) + 1}`
  }
  // Film it's paid shots: each one priced and put in the queue, waiting for the window's OK (its combined confirm).
  // Nothing is sent or spent here. shotIds: those shots (filming one again); else every paid shot of the scene (or the
  // film) with a prompt, nothing filmed and not already queued. A shot that can't go is held, saying why.
  // Returns { items, held: [{ shotId, label, why }] }.
  async queuePaid(id, { sceneId = null, shotIds = null } = {}) {
    const queue = this.queue()
    if (!queue) throw new Error('The queue isn’t running, so paid shots can’t be lined up.')
    this.settleQueued(id)
    const p = this.get(id)
    const out = { items: [], held: [] }
    for (const sc of p.scenes) {
      if (sceneId && sc.id !== sceneId) continue
      for (const sh of sc.shots) {
        if (shotIds ? !shotIds.includes(sh.id) : !paidPick(p, sh) || !String(sh.prompt || '').trim() || this.shotState(sh).status !== 'ready') continue
        const label = this.storyLabel(p, sc, sh)
        const open = this.queuedState(sh)
        if (open && open.status === 'queued') {
          out.held.push({ shotId: sh.id, label, why: 'It is in the queue already.' })
          continue
        }
        if (shotIds && ['rendering', 'finishing'].includes(this.shotState(sh).status)) {
          out.held.push({ shotId: sh.id, label, why: 'It is being filmed.' })
          continue
        }
        try {
          if (!paidPick(p, sh)) throw new Error('It is picked for a free model: Film it films it on this PC.')
          const input = this.paidRequest(p, sc, sh)
          const price = await this.studio().priceRender(input)
          const item = queue.add(input, { price, label })
          this.patch(id, (q) => (this.find(q, sh.id).sh.queued = item.id))
          out.items.push(item)
        } catch (err) {
          out.held.push({ shotId: sh.id, label, why: err.message })
        }
      }
    }
    if (out.items.length) this.onChange(id)
    return out
  }
  // The queue item a shot waits on (sh.queued), or null once it's gone
  queuedItem(sh) {
    if (!sh?.queued) return null
    try {
      return this.queue()?.get(sh.queued) || null
    } catch {
      return null
    }
  }
  // A queued shot's state until its run starts: 'queued' (waiting for the OK, or its turn), or 'error' when it didn't
  // run or may have (check the account). Null once its run has started: the shot's own jobs say where it is.
  queuedState(sh) {
    const it = this.queuedItem(sh)
    if (!it || ['sent', 'done'].includes(it.status)) return null
    if (['failed', 'unsure'].includes(it.status)) return { status: 'error', error: it.error || 'It didn’t run.', queue: it.status }
    return { status: 'queued', queue: it.status, why: it.status === 'needs_ok' ? (it.error ? `Needs your OK again: ${it.error}` : 'Waiting for your OK') : it.status === 'sending' ? 'Starting…' : 'Waiting its turn' }
  }
  // Where each queued shot's run went: a started run's project becomes the shot's (its takes are the shot's takes), and
  // a run taken off the queue (or cancelled at the confirm) frees the shot to be filmed again.
  settleQueued(id) {
    const p = this.get(id)
    if (!this.queue()) return p
    const changes = []
    for (const sc of p.scenes)
      for (const sh of sc.shots) {
        if (!sh.queued) continue
        const it = this.queuedItem(sh)
        if (!it) changes.push([sh.id, { queued: null }])
        else if (['sent', 'done'].includes(it.status) || (it.projectId && it.projectId !== sh.projectId)) changes.push([sh.id, { projectId: it.projectId || sh.projectId, ...(['sent', 'done'].includes(it.status) ? { queued: null } : {}) }])
      }
    if (!changes.length) return p
    return this.patch(id, (q) => {
      for (const [shotId, ch] of changes) {
        const t = this.find(q, shotId).sh
        if (ch.projectId) t.projectId = ch.projectId
        if (ch.queued === null) delete t.queued
      }
    })
  }
  // A paid shot's one take lands finished: a MAGI-2 or Seedance take is final as it is, so it's recorded as the shot's
  // final (free, no render). Several takes wait for Pick a take.
  async paidFinals(p) {
    for (const sc of p.scenes)
      for (const sh of sc.shots) {
        if (!sh.projectId) continue
        const st = this.shotState(sh)
        if (st.status !== 'pick' || !PAID.includes(st.engine) || st.candidates.length !== 1) continue
        await this.studio()
          .finishCandidate({ jobId: st.previewsJob, candidate: Number(st.candidates[0].n) || 1, way: 'take' })
          .catch(() => {})
      }
  }

  // Previews for every shot in a scene (or, with no sceneId, the whole film) that has a prompt and nothing
  // rendered yet.
  async renderScene(id, sceneId, opts = {}) {
    const p = this.get(id)
    const scenes = sceneId ? p.scenes.filter((s) => s.id === sceneId) : p.scenes
    if (!scenes.length) throw new Error('No such scene.')
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    // a continuous shot waits until the shot before it has a take to carry on from
    const hasTake = (sh) => !!sh?.projectId && ['pick', 'finished', 'finishing'].includes(this.shotState(sh).status)
    // a shot picked for a paid model waits for the queue (phase F3): Film it leaves it for now; a shot already waiting
    // in the queue (oneByOne, GitHub #94) isn't sent twice
    this.settleQueued(id)
    const q = this.get(id)
    let ids = q.scenes.filter((sc) => scenes.some((s) => s.id === sc.id)).flatMap((sc) => sc.shots.filter((sh, i) => sh.prompt.trim() && this.neverSent(sh) && this.queuedState(sh)?.status !== 'queued' && !paidPick(q, sh) && (!sh.continues || hasTake(sc.shots[i - 1]))).map((sh) => sh.id))
    // with no queue (IV Studio's MCP server) and the AMD crash guard on, one shot now and the rest on the next call
    this.heldBack = 0
    if (ids.length > 1 && !this.queue() && (await this.oneByOne())) (this.heldBack = ids.length - 1), (ids = ids.slice(0, 1))
    return ids.length ? this.filmShots(id, ids, opts) : []
  }
  // A shot nothing was ever sent for: no project in Shots yet, or a project with no hunt in it (GitHub #86: ComfyUI
  // went down as Film it was sending it, or it was only opened in Create, so it has its project and nothing else; Film
  // it used to pass it over for good). A shot whose render failed or was stopped has a hunt, so it isn't one of these.
  neverSent(sh) {
    if (!sh.projectId) return true
    try {
      return !this.studio().listJobs(sh.projectId).some((j) => j.kind === 'previews')
    } catch {
      return true
    }
  }

  // ---------- Retry failed shots (GitHub #86) ----------
  // After a crash (the PC, or ComfyUI) every shot that was waiting or rendering fails at once, and Film it only films
  // shots never sent, so each one had to be opened and filmed again by hand. What Retry failed shots would do with a
  // shot: { kind: 'previews' | 'finish', jobId } when its newest hunt, or the finish of that hunt, failed and can be
  // sent again as it was (studio.retryBlock: known to have failed, on this PC, a free model); { held: why } when it
  // failed but is never sent again from here (a paid model, whose run may have been charged; a cloud GPU); null when
  // nothing failed: takes to pick with no failed finish, a finished shot, a render under way, a shot never sent, one
  // the person stopped. st: the shot's state when the caller has it (view).
  retryOf(p, sh, st = null) {
    const queued = this.queuedState(sh)
    // a free shot the queue couldn't send (oneByOne, GitHub #94) was never sent: Film it sends it again
    if (queued?.status === 'error' && !this.queuedItem(sh)?.paid) return null
    if (queued) return queued.status === 'error' ? { held: queued.queue === 'unsure' ? 'Its paid run may have gone through, so it isn’t sent again for you: check the account, then film it again from the shot.' : 'It is a paid shot, so it isn’t sent again for you: film it again from the shot, which shows its price first.' } : null
    if (!sh.projectId) return null
    st = st || this.shotState(sh)
    if (['rendering', 'finishing', 'finished'].includes(st.status)) return null
    const kind = st.finishStatus === 'error' && st.previewsStatus === 'success' ? 'finish' : st.previewsStatus === 'error' ? 'previews' : null
    if (!kind) return null
    const studio = this.studio()
    let job = null
    try {
      job = studio.getJob(kind === 'finish' ? st.finishJob : st.previewsJob, { refresh: false })
    } catch {
      return null
    }
    // a failed finish counts only for the hunt whose takes are showing
    if (kind === 'finish' && job.parent !== st.previewsJob) return null
    // a render Finals sent is Finals' to send again: it sends a lost free final again once by itself, and keeps Try
    // again in the render tray after that, so it is never sent twice from two places
    const final = this.finalOf(job.id)
    if (final) return ['failed', 'unsure'].includes(final.status) ? { held: 'It is on Finals, which has its own Try again in the render tray.' } : null
    if (paidPick(p, sh) && !PAID.includes(job.plan?.engine)) return { held: `It is picked for ${NAMES[shotVideo(p, sh).engine]} now, a paid model: film it again from the shot, which shows its price first.` }
    const why = typeof studio.retryBlock === 'function' ? studio.retryBlock(job) : 'This IV Studio can’t send a render again.'
    return why ? { held: why } : { kind, jobId: job.id }
  }
  // The Finals item (the overnight list, queue.js) that sent this render, or sent it before sending it again; null
  // when the render wasn't a final.
  finalOf(jobId) {
    try {
      return (this.queue()?.list() || []).find((it) => it.list === 'finals' && (it.jobId === jobId || it.resent?.jobId === jobId)) || null
    } catch {
      return null
    }
  }
  // Sends every failed shot of the scene (or, with no sceneId, the film) again as it was: the same prompt, pictures,
  // takes and seed for a hunt, the same take and settings for a finish. Shots with good takes, a render under way or
  // nothing sent yet are left alone, and a paid shot is never sent again from here. One shot's problem (a picture that
  // is gone) doesn't stop the others, but the same problem twice in a row does (ComfyUI isn't answering).
  // Returns { jobs, held: [{ shotId, label, why }] }.
  async retryFailed(id, sceneId = null) {
    if (this.filming.has(id)) throw new Error('This film is already being filmed. Wait for its lines to be said.')
    if (this.retrying.has(id)) throw new Error('Its failed shots are already being sent again.')
    this.settleQueued(id)
    const p = this.get(id)
    const scenes = sceneId ? p.scenes.filter((s) => s.id === sceneId) : p.scenes
    if (!scenes.length) throw new Error('No such scene.')
    const studio = this.studio()
    const out = { jobs: [], held: [] }
    this.retrying.add(id)
    this.onChange(id)
    try {
      let last = null
      let stopped = null
      for (const sc of scenes)
        for (const sh of sc.shots) {
          // ask ComfyUI about anything still open first: a render it lost is only known to have failed once it says so
          if (sh.projectId) for (const j of studio.listJobs(sh.projectId)) if (!DONE.includes(j.status)) await studio.refreshJob(j.id).catch(() => {})
          const r = this.retryOf(p, sh)
          if (!r) continue
          const label = this.storyLabel(p, sc, sh)
          if (r.held || stopped) {
            out.held.push({ shotId: sh.id, label, why: r.held || stopped })
            continue
          }
          try {
            // with the AMD crash guard on, into the queue so ComfyUI gets one at a time (oneByOne, GitHub #94)
            const queue = this.queue()
            if (queue && typeof studio.retryInput === 'function' && (await this.oneByOne())) {
              const { kind, input } = studio.retryInput(r.jobId)
              const item = queue.add(input, { kind, label })
              this.patch(id, (q) => (this.find(q, sh.id).sh.queued = item.id))
              out.jobs.push({ queued: item.id, projectId: sh.projectId, status: 'queued' })
              Promise.resolve(queue.tick?.()).catch(() => {})
            } else out.jobs.push(await studio.retryJob(r.jobId))
            last = null
          } catch (err) {
            out.held.push({ shotId: sh.id, label, why: err.message })
            if (last === err.message) stopped = err.message
            last = err.message
          }
        }
    } finally {
      this.retrying.delete(id)
      this.onChange(id)
    }
    return out
  }
  // Finishes preview n of the shot's latest hunt (2 MP; with the voice line as its sound when it has one).
  // Finishes at the film's speed preset when it has one (Balanced: 1 MP + RTX 2x), else 2 MP; megapixels and
  // upscale2x given win.
  async finish(id, shotId, candidate = 1, opts = {}) {
    const p = this.get(id)
    const { sh } = this.find(p, shotId)
    const st = this.shotState(sh)
    if (!st.previewsJob || st.previewsStatus !== 'success') throw new Error('Render its previews first.')
    // a MAGI-2 or Seedance take is final as it is: picking it records it, free and at once
    const job = await this.studio().finishCandidate(PAID.includes(st.engine) ? { jobId: st.previewsJob, candidate: Number(candidate), way: 'take' } : this.finishInput(p, sh, st, candidate, opts))
    this.onChange(id)
    return job
  }
  // What Finish sends for a free take of a shot: the film's speed preset's size (Balanced: 1 MP + RTX 2x), else 2 MP,
  // with the voice line as its sound when it has one. megapixels and upscale2x given win.
  finishInput(p, sh, st, candidate, { megapixels, upscale2x } = {}) {
    const f = isSpeed(p.settings?.speed) ? finishFor(p.settings.speed) : { megapixels: 2, upscale2x: false }
    // the recording is locked in again only when the take was made with it: a voice sample take keeps its own sound
    let locked = !!sh.voiceLine
    try {
      const req = this.studio().getJob(st.previewsJob, { refresh: false })?.plan?.request
      if (req) locked = !!req.voiceLine
    } catch {}
    return { jobId: st.previewsJob, candidate: Number(candidate), megapixels: megapixels ?? f.megapixels, upscale2x: upscale2x ?? f.upscale2x, fps: 0, audio: locked ? 'voice' : 'pass' }
  }
  // Film it's "Finish the picked takes tonight" (GitHub #86): for each shot whose takes wait for a pick (the whole
  // film, one scene, or one shot), exactly what Finish would send for its picked take (the take given, else the
  // reviewer's pick, else take 1), for Finals to run later. Nothing is sent here. Shots on a paid model are left out
  // (their take is final as it lands, at once and free), and so are shots still filming or already finished.
  finishTonight(id, { sceneId = null, shotId = null, candidate = null } = {}) {
    const p = this.get(id)
    const items = []
    const skipped = []
    p.scenes.forEach((sc, i) => {
      if (sceneId && sc.id !== sceneId) return
      sc.shots.forEach((sh, j) => {
        if (shotId && sh.id !== shotId) return
        const name = `${p.name} · scene ${i + 1} shot ${j + 1}`
        if (!sh.projectId) return shotId && skipped.push({ label: name, why: 'It hasn’t been filmed yet.' })
        const st = this.shotState(sh)
        if (st.status !== 'pick') return shotId && skipped.push({ label: name, why: st.status === 'finished' ? 'It is finished already.' : 'Its takes aren’t ready to pick.' })
        if (PAID.includes(st.engine)) return skipped.push({ label: name, why: `A ${NAMES[st.engine] || 'paid'} take is final as it lands: pick it in Film it.` })
        const n = Number(candidate || st.picked || st.suggested || 1)
        if (!st.candidates.some((c) => c.n === n)) return skipped.push({ label: name, why: `It has no take ${n}.` })
        items.push({ shotId: sh.id, take: n, label: `${name} · take ${n}`, input: this.finishInput(p, sh, st, n) })
      })
    })
    return { items, skipped }
  }

  // Where a shot is: its newest hunt and newest finish, read from the shot's jobs.
  shotState(sh) {
    if (!sh.projectId) return { status: sh.prompt ? 'ready' : 'draft' }
    const studio = this.studio()
    let jobs = []
    try {
      jobs = studio.listJobs(sh.projectId)
    } catch {
      return { status: sh.prompt ? 'ready' : 'draft' }
    }
    const last = (kind) => jobs.filter((j) => j.kind === kind).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
    const pv = last('previews')
    // a finish counts only for the newest hunt: new takes mean the shot is being redone, so an older finished take
    // (still in Shots) no longer stands for it in the cut or as what a one-take shot carries on from
    const fin = [last('finish')].find((f) => f && (!pv || f.parent === pv.id || String(f.createdAt) > String(pv.createdAt)))
    const out = { previewsJob: pv?.id || null, previewsStatus: pv?.status || null, finishJob: fin?.id || null, finishStatus: fin?.status || null, engine: pv?.plan?.engine || null }
    out.candidates = pv?.status === 'success' ? (pv.outputs || []).filter((o) => o.kind === 'preview').map((o) => ({ n: o.candidate, url: o.url, path: o.path })) : []
    const finalOut = fin?.status === 'success' ? (fin.outputs || []).find((o) => o.kind === 'final') || (fin.outputs || []).find((o) => /before_dlss$/.test(o.kind)) : null
    if (finalOut) out.final = { url: finalOut.url, path: finalOut.path }
    // an enhanced final (Refine faces, SeedVR2, DLSS 5) stands for the shot in the board and the cut: the newest one
    // that finished. One still running says so (Matthew 2026-11-30: the H3 shot needs face refinement and upscaling).
    if (finalOut) {
      const kids = jobs.filter((j) => j.kind === 'enhance' && j.parent === fin.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      const video = (j) => (j.outputs || []).find((o) => /\.(mp4|mov|webm|mkv)$/i.test(o.path || o.filename || ''))
      const done = kids.find((j) => j.status === 'success' && video(j))
      if (done) out.final = { url: video(done).url, path: video(done).path, enhanced: done.plan?.enhance?.engine || 'enhance', from: { url: finalOut.url, path: finalOut.path } }
      if (kids.some((j) => !DONE.includes(j.status))) out.enhancing = true
    }
    if (fin && fin.parent === pv?.id) out.picked = fin.plan?.finish?.candidate || null
    // the take reviewer's pick of this hunt, and each take's review (agentic phase 1)
    if (pv && sh.crew?.job === pv.id && sh.crew.best) out.suggested = sh.crew.best
    if (pv?.reviews) out.reviews = pv.reviews
    out.status = finalOut ? 'finished' : fin && !DONE.includes(fin.status) ? 'finishing' : pv && !DONE.includes(pv.status) ? 'rendering' : pv?.status === 'success' ? 'pick' : pv?.status === 'error' || fin?.status === 'error' ? 'error' : 'ready'
    out.error = fin?.status === 'error' ? fin.error : pv?.status === 'error' ? pv.error : null
    return out
  }
  // Moves unfinished jobs on (asks ComfyUI) and returns the production with each shot's state.
  async view(id) {
    this.settleQueued(id)
    const p = await this.refreshSketches(this.get(id))
    const studio = this.studio()
    for (const sc of p.scenes)
      for (const sh of sc.shots)
        if (sh.projectId)
          for (const j of studio.listJobs(sh.projectId))
            if (!DONE.includes(j.status)) await studio.refreshJob(j.id).catch(() => {})
    await this.paidFinals(p)
    this.crewTick(this.get(id))
    this.directorTick(this.get(id))
    const run = this.filming.get(id)
    // retry / retryHeld: what Retry failed shots would do with it (retryOf); unsent: nothing was ever sent for it, so
    // Film it still has it to film (neverSent)
    const stateOf = (sh) => {
      if (run?.speaking === sh.id) return { status: 'speaking' }
      if (run?.waiting.has(sh.id) && !sh.projectId) return { status: 'queued' }
      const queued = this.queuedState(sh)
      const st = queued || this.shotState(sh)
      const r = this.retryOf(p, sh, queued ? null : st)
      return { ...st, ...(r?.jobId ? { retry: r.kind } : r?.held ? { retryHeld: r.held } : {}), ...(!queued && st.status === 'ready' && !st.previewsJob ? { unsent: true } : {}) }
    }
    const scenes = p.scenes.map((sc) => ({ ...sc, shots: sc.shots.map((sh) => ({ ...sh, state: stateOf(sh), speech: this.speechOf(p, sh) })) }))
    const all = scenes.flatMap((s) => s.shots)
    const count = (st) => all.filter((s) => s.state.status === st).length
    return {
      ...p,
      step: p.step || (all.length ? 'board' : p.scenes.length ? 'cast' : 'idea'),
      writing: this.writing.has(id),
      looking: this.looking.has(id),
      reviewing: p.scenes.flatMap((sc) => sc.shots).filter((sh) => this.reviewing.has(sh.id)).map((sh) => sh.id),
      editing: this.editing.get(id) || null,
      filming: run ? { speaking: run.speaking, waiting: run.waiting.size } : null,
      retrying: this.retrying.has(id),
      scenes,
      totals: { shots: all.length, seconds: all.reduce((n, s) => n + s.seconds, 0), finished: count('finished'), pick: count('pick'), rendering: count('rendering') + count('finishing') + count('speaking') + count('queued'), speaking: count('speaking') + count('queued'), ready: count('ready'), draft: count('draft'), failed: all.filter((s) => s.state.retry).length, failedHeld: all.filter((s) => s.state.retryHeld).length, sketched: all.filter((s) => s.sketch).length, sketching: all.filter((s) => s.sketchSet && !s.sketch).length }
    }
  }

  // ---------- the crew (agentic co-creating, phase 1, Matthew 2026-11-30) ----------
  // The look book: every place the film uses gets its picture, the props that matter get a fixed look and a picture,
  // and everyone's outfit is written once. Every shot then carries them (shotRequest, writeShotPrompt), so the
  // kiln, the bowl and the clothes stay the same from shot to shot. redo: draw and name them again.
  async lookBook(id, { redo = false, note = '' } = {}) {
    if (this.looking.has(id)) throw new Error('The look book is already being made.')
    this.looking.add(id)
    this.onChange(id)
    const made = { places: 0, props: 0, outfits: 0 }
    try {
      let p = this.get(id)
      if (!p.scenes.length) throw new Error('Write the story first: the look book is made from it.')
      const { images, drawer } = await this.pictureModels('The look book', p)
      made.outfits = (await this.writeOutfits(id, { redo, note }).catch(() => ({ written: 0 }))).written || 0
      p = this.get(id)
      const cpu = await this.studio().gpuBusy().catch(() => false)
      // the props that matter, each with one look, and each place's look, written by the writer from the script
      // (a place with no words was drawn as whatever its name suggested: the real run's yard became a car park)
      const used = p.locations.filter((l) => p.scenes.some((sc) => (sc.location || '').toLowerCase() === l.name.toLowerCase()))
      if (redo || !(p.props || []).length || used.some((l) => !l.description)) {
        const shots = p.scenes.flatMap((sc) => sc.shots.map((sh) => sh.action)).filter(Boolean)
        const user = `${note ? `The director's note (follow it): ${note}\n\n` : ''}The script:\n${String(p.script?.text || '').slice(0, 12000)}${shots.length ? `\n\nThe shots:\n${shots.map((a) => `- ${a}`).join('\n')}` : ''}${used.length ? `\n\nThe places:\n${used.map((l) => `- ${l.name}${l.description ? ` (already: ${l.description})` : ''}`).join('\n')}` : ''}`
        const out = await this.askWriter(this.writer(), { system: PROPS_RULES, user, schema: PROPS_SCHEMA, cpu, temperature: 0.3 })
        const named = (out?.props || []).map((x) => ({ name: String(x.name || '').trim().slice(0, 60), description: String(x.description || '').trim().slice(0, 240), aliases: aliasList(x).map((a) => a.slice(0, 40)) })).filter((x) => x.name).slice(0, 4)
        const old = new Map((p.props || []).map((x) => [x.name.toLowerCase(), x]))
        const looks = new Map((out?.places || []).map((x) => [String(x.name || '').trim().toLowerCase(), sentences(String(x.description || '').trim(), 700)]))
        const newLook = (l) => (redo || !l.description) && looks.get(l.name.toLowerCase())
        // a place whose look is new is drawn again
        const locations = p.locations.map((l) => (newLook(l) ? { ...l, description: looks.get(l.name.toLowerCase()), pictures: [], angles: [] } : l))
        p = this.update(id, { ...((redo || !(p.props || []).length) && named.length ? { props: named.map((x) => ({ ...(old.get(x.name.toLowerCase()) || {}), ...x, ...(redo ? { pictures: [] } : {}) })) } : {}), locations })
      }
      // each place in the film's frame, empty
      for (const sc of p.scenes) {
        const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
        if (!loc || (!redo && loc.pictures.some((f) => fs.existsSync(f))) || made[`place:${loc.id}`]) continue
        const file = await this.drawPlace(images, drawer, p, loc, sc)
        p = this.patch(id, (q) => Object.assign(q.locations.find((l) => l.id === loc.id), { pictures: [file], angles: [] }))
        made[`place:${loc.id}`] = true
        made.places++
      }
      // each prop on its own, as a product photo, with the film's picture LoRAs (GitHub #128)
      const lorasFor = await this.pictureLoras(p)
      for (const prop of p.props || []) {
        if (prop.pictures.some((f) => fs.existsSync(f))) continue
        const rec = await images.create({ mode: 'generate', model: drawer.models[0], prompt: propPrompt({ name: prop.name, description: prop.description, look: p.look?.notes }), loras: lorasFor(drawer), aspect: p.aspect, megapixels: 0.5, count: 1, name: `${p.name} · ${prop.name}`, tag: `film:${p.id}` })
        const file = await this.picture(images, rec, 'prop picture')
        p = this.patch(id, (q) => (q.props.find((x) => x.id === prop.id).pictures = [file]))
        made.props++
      }
      this.patch(id, (q) => (q.lookbook = { at: now(), places: q.locations.filter((l) => l.pictures.some((f) => fs.existsSync(f))).length, props: (q.props || []).length }))
      const q = this.get(id)
      const drawn = [...q.locations.filter((l) => q.scenes.some((sc) => (sc.location || '').toLowerCase() === l.name.toLowerCase())).map((l) => l.name), ...(q.props || []).map((x) => x.name)]
      const dressed = q.cast.filter((c) => c.outfit).map((c) => c.as)
      this.note(id, 'art', `${redo ? 'Made the look again' : 'Made the look'}${note ? ' with your note' : ''}: ${drawn.join(', ') || 'no places or props'}${dressed.length ? `; ${dressed.join(' and ')} dressed once for the whole film` : ''}. Every shot carries them from now on.`)
      return { places: made.places, props: made.props, outfits: made.outfits }
    } catch (e) {
      this.patch(id, (q) => (q.lookbook = { ...(q.lookbook || {}), error: String(e.message || e), errorAt: now() }))
      this.note(id, 'art', `Couldn't make the look: ${e.message || e}`)
      throw e
    } finally {
      this.looking.delete(id)
      this.onChange(id)
    }
  }

  // What the reviewer checks a take against besides its prompt: who is on screen and what they wear, the place, and
  // exactly one of each prop and product the shot shows.
  crewNotes(p, sc, sh) {
    // first names as written, each once (first() lowercases)
    const seen = new Set()
    const people = [this.character(sh.character)?.name, sh.speaker, ...(sh.characters || [])].filter(Boolean).map((x) => String(x).trim().split(/\s+/)[0]).filter((x) => !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    const loc = p.locations.find((l) => l.name.toLowerCase() === (sc.location || '').toLowerCase())
    return [
      people.length ? `On screen: ${people.join(', ')}, and no one else in the foreground.` : '',
      ...this.outfitsFor(p, people).map(([n, o]) => `${n} wears ${String(o).replace(/[.\s]+$/, '')}.`),
      loc ? `The place: ${loc.name}${loc.description ? `, ${loc.description.replace(/[.\s]+$/, '')}` : ''}. It is the same place in every shot of the scene.` : '',
      ...this.propsNamed(p, sh).map((x) => `Exactly one ${x.name}${x.description ? `: ${x.description.replace(/[.\s]+$/, '')}` : ''}.`),
      ...this.productIn(p, sh).slice(0, 1).map((x) => `Exactly one ${x.name}, as in its photo: no copies of it around.`)
    ].filter(Boolean)
  }
  // The take reviewer on a shot's latest takes (review.js, on the person's own prompt writer): each take reviewed
  // against its prompt and the look book, then the best one picked (the cut uses it until the person picks).
  // force: review again takes already reviewed.
  async reviewShot(id, shotId, { force = false } = {}) {
    const r = this.reviewer()
    if (!r) throw new Error('The take reviewer needs IV Studio on this PC.')
    const p = this.get(id)
    const { sc, sh } = this.find(p, shotId)
    const st = this.shotState(sh)
    if (st.previewsStatus !== 'success' || !st.candidates?.length) throw new Error('Film it first: the reviewer looks at its takes.')
    const notes = this.crewNotes(p, sc, sh)
    const target = st.engine && st.engine !== 'h3' ? st.engine : 'h3'
    const had = this.studio().getJob(st.previewsJob, { refresh: false }).reviews || {}
    for (const c of st.candidates) if (force || !had[String(c.n)]) await r.review(st.previewsJob, c.n, { ...this.writer(), notes, target })
    const job = this.studio().getJob(st.previewsJob, { refresh: false })
    const best = bestTake(job.reviews, job.ranking)
    this.patch(id, (q) => (this.find(q, shotId).sh.crew = { job: st.previewsJob, ...(best ? { best: best.n, verdict: best.verdict, allRedo: best.allRedo } : {}), at: now() }))
    if (best) {
      const rv = job.reviews?.[String(best.n)] || {}
      const why = (rv.issues || []).find((x) => x.unmet)?.what || rv.fix?.why || ''
      const n = this.shotNumber(p, shotId)
      this.note(id, 'reviewer', best.allRedo ? `Shot ${n}: every take needs redoing. ${why}` : `Shot ${n}: take ${best.n} is the pick (${{ usable: 'usable', usable_with_fixes: 'usable with fixes', redo: 'redo' }[best.verdict] || best.verdict}).${why ? ` ${why}` : ''}`, { shotId })
    }
    return { best, reviews: job.reviews }
  }
  // ---------- one thing at a time (low memory, GitHub #77) ----------
  // Settings → Your PC → One thing at a time: on a PC with room for only one of them, the director's thinking (the
  // writer, the reviewer and the editor on a model on this PC) and ComfyUI's renders take turns instead of sharing
  // the memory. A turn waits until ComfyUI's queue is empty (the render going on finishes; nothing is cut short),
  // asks ComfyUI to let its models go, runs, then lets the local model go, and the renders carry on. While a turn
  // waits or thinks, the queue starts nothing on ComfyUI (main/index.js reads thinking). The director's own filming
  // also takes its place in the turns, films one free shot at a time and has it reviewed before the next. Only for
  // this PC's ComfyUI; a writer elsewhere (Claude, Codex, Hermes) needs no turn. think false: a place in the turns
  // with nothing to free (filming). here: the thinking is on this PC (the editor's watch always is).
  lowMemory() {
    try {
      return !!this.oneAtATime() && !this.studio().comfy?.remote
    } catch {
      return false
    }
  }
  async turn(fn, { think = true, here = this.writer()?.engine === 'local' } = {}) {
    if (!this.lowMemory() || (think && !here)) return fn()
    const before = this.turns
    let done
    this.turns = new Promise((r) => (done = r))
    await before.catch(() => {})
    try {
      if (!think) return await fn()
      this.thinking++
      try {
        await this.comfyIdle()
        await this.studio()
          .comfy.freeMemory()
          .catch(() => {})
        return await fn()
      } finally {
        this.thinking--
        await Promise.resolve(this.unloadWriter()).catch(() => {})
        // a writer on another server on this PC (LM Studio, llama-swap) keeps its model until it's asked (GitHub #77)
        await Promise.resolve(this.studio().releaseWriter?.({ now: true })).catch(() => {})
      }
    } finally {
      done()
    }
  }
  // until ComfyUI has nothing running or waiting (or doesn't answer: then there is nothing to wait for)
  async comfyIdle() {
    for (;;) {
      const q = await this.studio()
        .comfy.queue()
        .catch(() => null)
      if (!q || (!(q.queue_running || []).length && !(q.queue_pending || []).length)) return
      await new Promise((r) => setTimeout(r, this.idleEvery))
    }
  }

  // The reviewer moves on by itself (unless the film turns it off): one shot at a time, the first whose newest takes
  // aren't reviewed yet. A review that fails is kept on the shot (crew.error) and not tried again by itself.
  crewTick(p) {
    if (p.crew?.review === false || !this.reviewer() || this.reviewing.size) return
    for (const sc of p.scenes)
      for (const sh of sc.shots) {
        if (!sh.projectId) continue
        const st = this.shotState(sh)
        if (st.previewsStatus !== 'success' || !st.candidates?.length || sh.crew?.job === st.previewsJob) continue
        this.reviewing.add(sh.id)
        this.onChange(p.id)
        this.turn(() => this.reviewShot(p.id, sh.id))
          .catch((e) =>
            this.patch(p.id, (q) => {
              const t = q.scenes.flatMap((x) => x.shots).find((x) => x.id === sh.id)
              if (t) t.crew = { job: st.previewsJob, error: String(e.message || e), at: now() }
            })
          )
          .then(() => this.get(p.id).scenes.flatMap((x) => x.shots).find((x) => x.id === sh.id)?.crew?.error && this.note(p.id, 'reviewer', `Shot ${this.shotNumber(p, sh.id)}: couldn't review it: ${this.get(p.id).scenes.flatMap((x) => x.shots).find((x) => x.id === sh.id).crew.error}`, { shotId: sh.id }))
          .finally(() => (this.reviewing.delete(sh.id), this.onChange(p.id)))
        return
      }
  }

  // ---------- the director and the crew's notes (agentic co-creating, phase 3, Matthew 2026-11-30) ----------
  // The feed: what each crew member did and found, and what the person told them, newest last (p.feed, at most
  // FEED_MAX). who: director, art, reviewer, editor or you.
  note(id, who, text, extra = {}) {
    if (!String(text || '').trim()) return
    this.patch(id, (q) => (q.feed = [...(q.feed || []), { id: id6(), at: now(), who, text: String(text).trim().slice(0, 700), ...extra }].slice(-FEED_MAX)))
  }
  shotNumber(p, shotId) {
    return p.scenes.flatMap((sc) => sc.shots).findIndex((sh) => sh.id === shotId) + 1
  }

  // The director runs the crew in order, from wherever the film stands: the look, the shots' prompts, filming the free
  // shots on this PC (paid ones go to the queue and wait for the person's OK there, never past it), the reviews, one
  // free retake of a shot whose every take failed review, finishing the picked takes, then the editor. It moves on by
  // itself (watchDirector looks every directorEvery ms, and the window's own looks help) and says what it did in the
  // feed. Stop it at any time; what's made stays.
  direct(id) {
    const p = this.get(id)
    if (!p.scenes.some((sc) => sc.shots.length)) throw new Error('Plan the shots first: the director works from the storyboard.')
    if (p.director?.on) return p.director
    this.patch(id, (q) => (q.director = { on: true, stage: 'starting', waiting: null, startedAt: now(), retakes: q.director?.retakes || {} }))
    this.note(id, 'director', "I'm on it: the look, the prompts, the free shots filmed on this PC, the reviews, a free retake where every take failed, the picks finished, then the edit. Paid shots wait in the queue for your OK.")
    this.watchDirector(id)
    return this.get(id).director
  }
  stopDirecting(id, why = 'Stopped. Everything made so far stays.') {
    clearInterval(this.directors.get(id))
    this.directors.delete(id)
    if (!this.get(id).director?.on) return this.get(id).director || null
    this.patch(id, (q) => (q.director = { ...(q.director || {}), on: false, stage: 'stopped', waiting: null, stoppedAt: now() }))
    this.note(id, 'director', why)
    return this.get(id).director
  }
  watchDirector(id) {
    if (this.directors.has(id)) return
    const t = setInterval(() => this.view(id).catch(() => {}), this.directorEvery)
    t.unref?.()
    this.directors.set(id, t)
    this.view(id).catch(() => {})
  }
  // After a restart: films whose director was on carry on.
  resumeDirectors() {
    for (const f of this.list()) if (this.get(f.id).director?.on) this.watchDirector(f.id)
  }

  // What the director does next: { stage, run } (an action, whose answer is said in the feed), { stage, wait, say }
  // (waiting; say is said once when the wait starts), or { stage: 'done' }.
  directorStep(p) {
    const id = p.id
    const d = p.director || {}
    const shots = p.scenes.flatMap((sc) => sc.shots.map((sh) => ({ sc, sh, st: this.queuedState(sh) || this.shotState(sh), n: this.shotNumber(p, sh.id) })))
    const nums = (xs) => `${xs.length === 1 ? 'shot' : 'shots'} ${xs.map((x) => x.n).join(', ')}`
    const Nums = (xs) => nums(xs).replace(/^s/, 'S')
    // 1 the look book
    if (!p.lookbook?.at) return this.looking.has(id) ? { stage: 'look', wait: 'look' } : { stage: 'look', run: async () => (await this.turn(() => this.lookBook(id)), null) }
    // 2 every shot has its prompt
    const bare = shots.filter((x) => !String(x.sh.prompt || '').trim())
    if (bare.length)
      return {
        stage: 'prompts',
        run: async () => {
          await this.turn(async () => {
            for (const x of bare) await this.writeShotPrompt(id, x.sc.id, x.sh.id)
          })
          return `Wrote the ${bare.length === 1 ? 'prompt' : 'prompts'} for ${nums(bare)}.`
        }
      }
    // 3 filming: the free shots on this PC, the paid ones into the queue for the person's OK
    if (this.filming.has(id)) return { stage: 'film', wait: 'filming' }
    const low = this.lowMemory()
    const unreviewed = () => p.crew?.review !== false && this.reviewer() && (this.reviewing.size || shots.some((x) => x.st.previewsStatus === 'success' && x.sh.crew?.job !== x.st.previewsJob))
    const ready = shots.filter((x) => x.st.status === 'ready')
    // one thing at a time: the shot just filmed is reviewed before the next is filmed, and that one waits its turn
    if (low && ready.some((x) => !paidPick(p, x.sh)) && shots.some((x) => ['rendering', 'finishing', 'speaking'].includes(x.st.status))) return { stage: 'film', wait: 'one-at-a-time' }
    if (low && ready.some((x) => !paidPick(p, x.sh)) && unreviewed()) return { stage: 'review', wait: 'review' }
    if (ready.length)
      return {
        stage: 'film',
        run: async () => {
          const said = []
          const free = ready.filter((x) => !paidPick(p, x.sh)).slice(0, low ? 1 : undefined)
          const paid = ready.filter((x) => paidPick(p, x.sh))
          if (free.length) {
            for (const j of await this.turn(() => this.filmShots(id, free.map((x) => x.sh.id)), { think: false })) this.jobStarted(j)
            said.push(`Filming ${nums(free)} on this PC${low ? ', one at a time (One thing at a time is on)' : ''}.`)
          }
          if (paid.length) {
            const r = await this.queuePaid(id, { shotIds: paid.map((x) => x.sh.id) })
            const queued = paid.filter((x) => !r.held.some((h) => h.shotId === x.sh.id))
            if (queued.length) said.push(`${Nums(queued)} ${queued.length === 1 ? 'is a paid shot: it waits' : 'are paid shots: they wait'} in the queue for your OK, with the price shown first.`)
            for (const h of r.held) said.push(`${h.label}: ${h.why}`)
          }
          return said.join(' ')
        }
      }
    // waiting for renders, finishes and the person's OK on paid shots
    const busy = shots.filter((x) => ['rendering', 'finishing', 'speaking', 'queued'].includes(x.st.status) || x.st.enhancing)
    if (busy.length) {
      const asking = busy.filter((x) => x.st.queue === 'needs_ok')
      return { stage: busy.some((x) => x.st.status === 'finishing') ? 'finish' : 'film', wait: `busy:${busy.map((x) => `${x.sh.id}:${x.st.status}:${x.st.queue || ''}`).join(',')}`, say: asking.length ? `Waiting for your OK on ${nums(asking)} in the queue.` : null }
    }
    // 4 every take reviewed (the reviewer moves on by itself: crewTick)
    const filmed = shots.filter((x) => x.st.previewsStatus === 'success')
    if (p.crew?.review !== false && this.reviewer() && (this.reviewing.size || filmed.some((x) => x.sh.crew?.job !== x.st.previewsJob))) return { stage: 'review', wait: 'review' }
    // 5 one free retake for a shot whose every take failed review, its prompt written again from the reviewer's notes
    const redo = filmed.filter((x) => x.sh.crew?.job === x.st.previewsJob && x.sh.crew.allRedo && !x.st.final && !paidPick(p, x.sh) && !((d.retakes || {})[x.sh.id] >= 1))
    if (redo.length)
      return {
        stage: 'retake',
        run: async () => {
          await this.turn(async () => {
            for (const x of redo) {
              const rv = x.st.reviews?.[String(x.sh.crew.best)] || {}
              const note = [rv.fix?.why, ...(rv.issues || []).filter((i) => i.unmet).map((i) => i.what)].filter(Boolean).join(' ') || 'Every take failed review: make what the shot must show clearer.'
              await this.reworkShot(id, x.sc.id, x.sh.id, { tool: 'note', note })
              this.patch(id, (q) => (q.director.retakes = { ...(q.director.retakes || {}), [x.sh.id]: ((q.director.retakes || {})[x.sh.id] || 0) + 1 }))
            }
          })
          for (const j of await this.turn(() => this.filmShots(id, redo.map((x) => x.sh.id)), { think: false })) this.jobStarted(j)
          return `Every take of ${nums(redo)} failed review, so I had the prompt written again with the reviewer's notes and filmed it again on this PC (once).`
        }
      }
    // 6 the picks finished at full quality on this PC (a paid take is final as it lands)
    const unfinished = filmed.filter((x) => x.st.status === 'pick' && !paidPick(p, x.sh))
    if (unfinished.length)
      return {
        stage: 'finish',
        run: async () => {
          for (const x of unfinished) this.jobStarted(await this.finish(id, x.sh.id, x.st.picked || x.st.suggested || 1))
          return `Finishing ${nums(unfinished)} at full quality on this PC, each from its picked take.`
        }
      }
    // 7 the edit, then done
    if (this.editing.has(id)) return { stage: 'cut', wait: 'cut' }
    if (!shots.some((x) => x.st.final || x.st.candidates?.length)) return { stage: 'done', say: 'Nothing was filmed, so there is nothing to cut.' }
    return {
      stage: 'cut',
      run: async () => {
        const ed = await this.turn(() => this.editCut(id), { here: true })
        const left = shots.filter((x) => x.sh.crew?.allRedo && paidPick(p, x.sh))
        const missing = shots.filter((x) => !x.st.final && !x.st.candidates?.length)
        this.finishDirecting(id)
        return [`Done: the cut is ready on Watch (${ed.seconds.toFixed(1)} s).`, missing.length ? `${Nums(missing)} ${missing.length === 1 ? 'has' : 'have'} no take, so the cut leaves ${missing.length === 1 ? 'it' : 'them'} out.` : '', left.length ? `The reviewer rated ${nums(left)} redo; ${left.length === 1 ? 'it is a paid shot, so a reshoot is' : 'they are paid shots, so reshoots are'} your call.` : ''].filter(Boolean).join(' ')
      }
    }
  }
  finishDirecting(id) {
    clearInterval(this.directors.get(id))
    this.directors.delete(id)
    this.patch(id, (q) => (q.director = { ...(q.director || {}), on: false, stage: 'done', waiting: null, doneAt: now() }))
  }
  // One step of the director, when it's on and not in the middle of one. A failed step stops it and says why.
  directorTick(p) {
    if (!p.director?.on || this.directingBusy.has(p.id)) return
    const id = p.id
    let step
    try {
      step = this.directorStep(p)
    } catch (err) {
      return this.stopDirecting(id, `Stopped: ${err.message}`)
    }
    if (step.stage === 'done') {
      this.finishDirecting(id)
      if (step.say) this.note(id, 'director', step.say)
      return
    }
    if (step.wait) {
      if (p.director.waiting !== step.wait) {
        this.patch(id, (q) => Object.assign(q.director, { stage: step.stage, waiting: step.wait }))
        if (step.say && step.say !== p.director.said) {
          this.note(id, 'director', step.say)
          this.patch(id, (q) => (q.director.said = step.say))
        }
      }
      return
    }
    this.directingBusy.add(id)
    this.patch(id, (q) => Object.assign(q.director, { stage: step.stage, waiting: null }))
    Promise.resolve()
      .then(step.run)
      .then((said) => said && this.note(id, 'director', said))
      .catch((err) => this.stopDirecting(id, `Stopped at ${STAGE_WORDS[step.stage] || step.stage}: ${err.message || err}`))
      .finally(() => {
        this.directingBusy.delete(id)
        this.onChange(id)
      })
  }

  // The person talks to the crew: who is director (it picks who), art, reviewer or editor; shotId for the reviewer.
  //   art       the look made again with the note (places, props and clothes)
  //   reviewer  that shot's prompt written again with the note, then filmed again (free on this PC; a paid shot goes
  //             to the queue for the person's OK)
  //   editor    the cut made again with the note in its brief
  async ask(id, { who = 'director', text = '', shotId = null } = {}) {
    text = String(text || '').trim()
    if (!text) throw new Error('Say what you want changed.')
    if (!CREW[who] || who === 'you') throw new Error('Pick who it is for.')
    this.note(id, 'you', text, { to: who, ...(shotId && { shotId }) })
    let p = this.get(id)
    if (who === 'director') {
      const r = await this.route(p, text)
      who = r.who
      shotId = shotId || r.shotId
      this.note(id, 'director', `That's for the ${CREW[who].toLowerCase()}${shotId ? ` (shot ${this.shotNumber(p, shotId)})` : ''}: ${r.why || 'passing it on.'}`)
    }
    if (who === 'art') {
      await this.lookBook(id, { redo: true, note: text })
      p = this.get(id)
      const old = p.scenes.flatMap((sc) => sc.shots).filter((sh) => sh.projectId)
      if (old.length) this.note(id, 'director', `The look changed. ${old.length === 1 ? 'One filmed shot was' : `${old.length} filmed shots were`} made with the old one: film ${old.length === 1 ? 'it' : 'them'} again to use the new look.`)
      return { who }
    }
    if (who === 'reviewer') {
      const x = shotId && p.scenes.flatMap((sc) => sc.shots.map((sh) => ({ sc, sh }))).find((y) => y.sh.id === shotId)
      if (!x) throw new Error('Pick the shot the note is about.')
      const n = this.shotNumber(p, shotId)
      await this.reworkShot(id, x.sc.id, x.sh.id, { tool: 'note', note: text })
      if (this.filming.has(id)) {
        this.note(id, 'reviewer', `Shot ${n}: its prompt is written again with your note. Film it again once the shots being filmed now are done.`)
        return { who, shotId }
      }
      if (paidPick(p, x.sh)) {
        const r = await this.queuePaid(id, { shotIds: [shotId] })
        this.note(id, 'reviewer', r.items.length ? `Shot ${n}: its prompt is written again with your note, and it waits in the queue for your OK (a paid shot).` : `Shot ${n}: its prompt is written again with your note. ${r.held[0]?.why || ''}`)
        return { who, shotId }
      }
      for (const j of await this.filmShots(id, [shotId])) this.jobStarted(j)
      this.note(id, 'reviewer', `Shot ${n}: its prompt is written again with your note, and it's filming again on this PC. I'll review the new takes when they land.`)
      return { who, shotId }
    }
    // the editor
    await this.editCut(id, { note: text })
    return { who }
  }
  // The director's read of a note: which crew member it's for, and which shot.
  async route(p, text) {
    const shots = p.scenes.flatMap((sc) => sc.shots).map((sh, i) => `Shot ${i + 1}: ${sh.action}`)
    const out = await this.askWriter(this.writer(), { system: ROUTE_RULES, user: `The film's shots:\n${shots.join('\n')}\n\nThe note: ${text}`, schema: ROUTE_SCHEMA, cpu: await this.studio().gpuBusy().catch(() => false), temperature: 0.2 }).catch(() => null)
    const who = ['art', 'reviewer', 'editor'].includes(out?.who) ? out.who : 'editor'
    const all = p.scenes.flatMap((sc) => sc.shots)
    const sh = all[Math.round(Number(out?.shot || 0)) - 1]
    // a shot note with no shot named goes to the editor instead
    return who === 'reviewer' && !sh ? { who: 'editor', shotId: null, why: String(out?.why || '').trim() } : { who, shotId: who === 'reviewer' ? sh.id : null, why: String(out?.why || '').trim() }
  }

  // ---------- the cover (Matthew 2026-11-30: "of course we gotta let them pick the cover") ----------
  // What a film's cover can be: its storyboard sketches, its look book's places and props, and a frame from the
  // middle of each filmed shot's take (cut once into productions\covers\<id>, kept until the take changes).
  // [{ file, label, kind }]
  async coverChoices(id) {
    const v = await this.view(id)
    const out = []
    const add = (file, label, kind) => file && fs.existsSync(file) && !out.some((x) => x.file === file) && out.push({ file, label, kind })
    const shots = v.scenes.flatMap((sc) => sc.shots)
    const dir = path.join(this.dir, 'covers', id)
    for (const [i, sh] of shots.entries()) {
      const src = sh.state.final || (sh.state.candidates || []).find((c) => c.n === (sh.state.picked || sh.state.suggested || 1)) || sh.state.candidates?.[0]
      if (!src || !this.edits?.run) continue
      try {
        const file = await this.localCopy(src)
        const st = fs.statSync(file)
        const out1 = path.join(dir, `${sh.id}-${createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 10)}.jpg`)
        if (!fs.existsSync(out1)) {
          fs.mkdirSync(dir, { recursive: true })
          const len = (await this.mediaSeconds(file)) || 4
          await this.edits.run(['-v', 'error', '-y', '-ss', String(+(len / 2).toFixed(2)), '-i', file, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '3', out1])
        }
        add(out1, `Shot ${i + 1}: ${sh.action.slice(0, 50)}`, 'frame')
      } catch {
        // a take that can't be read gives no frame
      }
    }
    shots.forEach((sh, i) => add(sh.sketch, `Shot ${i + 1} sketch`, 'sketch'))
    for (const l of v.locations || []) for (const f of l.pictures || []) add(f, l.name, 'place')
    for (const x of v.props || []) for (const f of x.pictures || []) add(f, x.name, 'prop')
    return out
  }
  // file: a picture on this PC, or null for the automatic cover (a sketch, else the look book's first picture).
  setCover(id, file = null) {
    if (file != null) {
      if (!/\.(png|jpe?g|webp)$/i.test(String(file)) || !fs.existsSync(file)) throw new Error('Pick a picture (PNG, JPG or WebP) on this PC.')
    }
    const p = this.get(id)
    p.cover = file || null
    this.write(p, { keep: true })
    this.onChange(id)
    return p
  }

  // ---------- the project's own files ----------
  // Pictures, videos and sounds the person adds to a project from this PC or the Library (Projects → Files). Only
  // the path is kept, as Edit's media list does: nothing is copied or moved (Save as one file packs them). Each file
  // says where it came from and what it's used for; using one writes it into the film where that step reads it.
  // { id, path, kind: picture | video | sound, source: pc | library | render, label, addedAt, uses: [{ as, ... }] }
  files(id) {
    const p = this.get(id)
    return (p.files || []).map((f) => ({ ...f, missing: !fs.existsSync(f.path) }))
  }
  // items: paths, or { path, source, label }. A file already in the project is left as it is.
  addFiles(id, items = []) {
    const list = (Array.isArray(items) ? items : [items]).map((x) => (typeof x === 'string' ? { path: x } : x || {}))
    if (!list.length) throw new Error('Pick at least one file.')
    const added = []
    const q = this.patch(id, (p) => {
      p.files = p.files || []
      for (const x of list) {
        const file = String(x.path || '').trim()
        if (!file || !path.isAbsolute(file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`No file at ${file || '(none)'}.`)
        const kind = fileKind(file)
        if (!kind) throw new Error(`${path.basename(file)} isn't a picture, video or sound file.`)
        if (p.files.some((f) => samePath(f.path, file))) continue
        const f = { id: id6(), path: file, kind, source: ['pc', 'library', 'render'].includes(x.source) ? x.source : 'pc', label: String(x.label || path.basename(file)).slice(0, 120), addedAt: now(), uses: [] }
        p.files.push(f)
        added.push(f)
      }
    })
    return { added, files: q.files }
  }
  // Takes a file out of the project. The file stays where it is, and whatever it was used for keeps it.
  removeFile(id, fileId) {
    let gone = null
    this.patch(id, (p) => {
      gone = (p.files || []).find((f) => f.id === fileId)
      if (!gone) throw new Error('That file isn’t in this project.')
      p.files = p.files.filter((f) => f.id !== fileId)
    })
    return gone
  }
  // What a file is used for (FILE_USES). as: cover | face (role) | place (placeId or name) | prop (propId or name) |
  // product (a commercial's) | music | cut (into the cut's media, ready to drag onto the timeline).
  async useFile(id, fileId, { as, role, placeId, name, propId } = {}) {
    const p0 = this.get(id)
    const f = (p0.files || []).find((x) => x.id === fileId)
    if (!f) throw new Error('That file isn’t in this project.')
    if (!fs.existsSync(f.path)) throw new Error(`${path.basename(f.path)} is missing: it was moved or deleted.`)
    const fit = FILE_USES[as]
    if (!fit) throw new Error(`as must be ${Object.keys(FILE_USES).join(', ')}.`)
    if (!fit.kinds.includes(f.kind)) throw new Error(`A ${f.kind} can't be used as ${fit.label.toLowerCase()}.`)
    if (fit.kindOf && !fit.kindOf.includes(p0.kind || 'short')) throw new Error(`${fit.label} is only for ${fit.kindOf.includes('short') ? 'a film or a commercial: pick a kind first' : 'a commercial'}.`)
    let use = { as }
    if (as === 'cover') this.setCover(id, f.path)
    else if (as === 'face') {
      if (!String(role || '').trim()) throw new Error('Say whose face it is.')
      const c = (p0.cast || []).find((x) => first(x.as) === first(role))
      if (c?.characterId) throw new Error(`${first(role)} is one of your characters, who has a face already.`)
      this.useFace(id, role, f.path)
      use = { as, role: String(role).trim().split(/\s+/)[0] }
    } else if (as === 'place' || as === 'prop') {
      const key = as === 'place' ? 'locations' : 'props'
      const wanted = as === 'place' ? placeId : propId
      let target = null
      this.patch(id, (p) => {
        p[key] = p[key] || []
        target = p[key].find((x) => x.id === wanted) || (name && p[key].find((x) => x.name.toLowerCase() === String(name).trim().toLowerCase()))
        if (!target) {
          if (!String(name || '').trim()) throw new Error(`Pick a ${as} or give a new one a name.`)
          target = { id: id6(), name: String(name).trim().slice(0, 80), description: '', pictures: [] }
          p[key].push(target)
        }
        target.pictures = [...(target.pictures || []).filter((x) => !samePath(x, f.path)), f.path]
        for (const sc of p.scenes || []) for (const sh of sc.shots || []) if ((sh.sketch || sh.sketchSet) && (as === 'prop' || sc.location?.toLowerCase() === target.name.toLowerCase())) sh.sketchStale = true
      })
      use = { as, id: target.id, name: target.name }
    } else if (as === 'product') {
      this.patch(id, (p) => {
        const a = adBrief(p.ad)
        if (a.product.pictures.length >= 8 && !a.product.pictures.some((x) => samePath(x, f.path))) throw new Error('A product takes up to 8 pictures.')
        p.ad = adBrief({ ...a, product: { ...a.product, pictures: [...a.product.pictures.filter((x) => !samePath(x, f.path)), f.path] } })
      })
    } else if (as === 'music') {
      this.patch(id, (p) => (p.music = { file: f.path, name: f.label || path.basename(f.path), volume: p.music?.volume ?? 0.4 }))
    } else if (as === 'cut') {
      let e = null
      try {
        e = p0.editId ? this.edits.get(p0.editId) : null
      } catch {
        e = null
      }
      if (!e) e = this.edits.create(`${p0.name} · cut`)
      if (!Object.values(e.media || {}).some((m) => samePath(m.path, f.path))) {
        const m = await this.edits.addMedia(f.path, { type: 'file', label: f.label, production: id })
        e = this.edits.get(e.id)
        e.media = { ...(e.media || {}), [m.id]: m }
        this.edits.write(e)
      }
      this.patch(id, (p) => (p.editId = e.id))
      use = { as, editId: e.id }
    }
    const q = this.patch(id, (p) => {
      const x = (p.files || []).find((y) => y.id === fileId)
      if (!x) return
      const same = (u) => u.as === use.as && (use.as === 'face' ? first(u.role) === first(use.role) : use.as === 'place' || use.as === 'prop' ? u.id === use.id : true)
      // one cover, one song: the file that was it before stops being it
      if (FILE_USES[as].one) for (const y of p.files) y.uses = (y.uses || []).filter((u) => u.as !== as)
      x.uses = [...(x.uses || []).filter((u) => !same(u)), { ...use, at: now() }]
    })
    return (q.files || []).find((x) => x.id === fileId)
  }

  // ---------- the cut ----------
  // Each shot's part of the cut, in script order: { shotId, label, line, file, in, out, duration, n, final,
  // continued }. The finished take, else the picked, the reviewer's or the first preview (takes: shot id -> a
  // preview's number, to use that take instead). A continuous shot opens with a replay of the previous take: its
  // previews repeat the last 23 frames, its finished take ("continued") the whole 4 s source. Either way the new
  // footage is the preview's length less those 23 frames, so the part starts that far from the end.
  async mediaSeconds(file) {
    return (await probe(this.edits.ffprobe, file).catch(() => null))?.duration || null
  }
  async cutParts(v, missing = [], takes = {}) {
    const parts = []
    for (const sc of v.scenes)
      for (const sh of sc.shots) {
        const st = sh.state
        const n = takes[sh.id]
        const src = (n == null && st.final) || (st.candidates?.length ? st.candidates.find((c) => c.n === (n ?? (st.picked || st.suggested || 1))) || st.candidates[0] : null)
        if (!src) {
          missing.push({ scene: sc.heading, shot: sh.id, status: st.status })
          continue
        }
        const file = await this.localCopy(src)
        const duration = await this.mediaSeconds(file)
        let from = 0
        if (sh.filmedFrom === 'continue' && st.candidates?.length && duration) {
          const pv = await this.mediaSeconds(await this.localCopy(st.candidates[0]))
          const fresh = pv ? pv - CONTINUE_OVERLAP : 0
          if (fresh > 0.5 && fresh < duration) from = +(duration - fresh).toFixed(3)
        }
        const final = n == null && !!st.final
        parts.push({ shotId: sh.id, label: `${sc.location || sc.heading} · ${sh.action.slice(0, 40)}`, line: String(sh.line || '').trim(), file, in: from, out: duration, duration, n: final ? st.picked || null : src.n ?? null, final, continued: sh.filmedFrom === 'continue' })
      }
    return parts
  }

  // Every shot in script order on V1 of the project's edit (made the first time; V1 is replaced on a rebuild,
  // other tracks stay). plan (the editor's, editCut): { parts: [{ ...cutParts' part, in, out, grade }], music:
  // fitMusic's pieces } in place of each whole take and one music clip. Returns { editId, placed, missing, seconds }.
  async roughCut(id, plan = null) {
    const v = await this.view(id)
    let e
    try {
      e = v.editId ? this.edits.get(v.editId) : null
    } catch {
      e = null
    }
    if (!e) e = this.edits.create(`${v.name} · rough cut`)
    e.settings = { ...e.settings, format: FORMAT_FOR[v.aspect] || '1080p', fps: 24 }
    const media = { ...e.media }
    // V1 is rebuilt; so are the titles the cut put there before (a commercial's captions and call to action), and
    // its music (one clip, or the editor's looped pieces), not anyone's own
    const ours = new Set(e.cutTitles || [])
    const music0 = new Set([].concat(e.cutMusic || []))
    const ops = [...e.clips.filter((c) => c.track === 'V1' || (c.track === 'T1' && ours.has(c.id)) || music0.has(c.id)).map((c) => ({ op: 'remove_clip', clip: c.id }))]
    const missing = []
    let at = 0
    let placed = 0
    const vertical = v.aspect === '9:16'
    const addMedia = async (file, meta) => {
      let m = Object.values(media).find((x) => x.path === file)
      if (!m) {
        m = await this.edits.addMedia(file, meta)
        media[m.id] = m
      }
      return m
    }
    for (const s of plan?.parts || (await this.toLines(await this.cutParts(v, missing)))) {
      const m = await addMedia(s.file, { type: 'iv', label: s.label, production: v.id })
      const from = s.in || 0
      const out = Math.min(s.out ?? m.duration, m.duration || Infinity)
      ops.push({ op: 'add_clip', media: m.id, track: 'V1', start: +at.toFixed(3), in: from, out, ...(s.grade && { grade: s.grade }) })
      // a vertical commercial's spoken lines as captions, above the apps' buttons (most watch with the sound off),
      // in short timed lines that fit the frame (one long line ran off both sides, 2026-11-30)
      if (v.kind === 'ad' && vertical && s.line) for (const c of captionCues(s.line, +at.toFixed(3), +(out - from).toFixed(3))) ops.push({ op: 'add_title', content: c.content, start: c.start, duration: c.duration, size: 5, position: 'lower', color: '#ffffff', box: true, fadeIn: 0.1, fadeOut: 0.1 })
      at += out - from
      placed++
    }
    // a commercial ends on its end card: the brand colour and logo, with the call to action as real text over it
    if (v.kind === 'ad' && placed) {
      const a = adBrief(v.ad)
      const card = await this.endCardPicture(v).catch(() => null)
      if (card) {
        const cm = await addMedia(card, { type: 'iv', label: 'End card', production: v.id })
        ops.push({ op: 'add_clip', media: cm.id, track: 'V1', start: +at.toFixed(3), out: 3, fadeIn: 0.25 })
      }
      const color = a.brand.colors[1] || '#f4ecdc'
      if (!a.brand.logo && a.product.name) ops.push({ op: 'add_title', content: a.product.name, start: +at.toFixed(3), duration: 3, size: 10, position: 'center', color, fadeIn: 0.3, fadeOut: 0 })
      const cta = ctaLine(a)
      if (cta) ops.push({ op: 'add_title', content: cta, start: +(at + 0.3).toFixed(3), duration: 2.7, size: vertical ? 5 : 6, position: vertical ? 'lower' : 'bottom', color, fadeIn: 0.3, fadeOut: 0 })
      at += 3
    }
    // one music track under the whole cut (agentic phase 1): the film's music on A1, under the shots' own sound,
    // faded out at the end. The shots have no music of their own (noMusic). The editor's plan fits it to the cut's
    // length (fitMusic): a shorter song loops on its bar lines, crossfaded between A1 and A2.
    let tracks = tracksOf(e)
    if (v.music?.file && fs.existsSync(v.music.file) && at > 0) {
      const mm = await addMedia(v.music.file, { type: 'music', label: v.music.name || 'Music', production: v.id })
      const volume = v.music.volume ?? 0.4
      const pieces = plan?.music?.pieces?.length ? plan.music.pieces : [{ track: 'A1', start: 0, in: 0, out: +Math.min(mm.duration || at, at).toFixed(3), fadeIn: 0.3, fadeOut: null }]
      for (const pc of pieces) {
        if (!tracks.some((t) => t.id === pc.track)) {
          ops.push({ op: 'add_track', kind: 'audio' })
          tracks = [...tracks, { id: pc.track, kind: 'audio' }]
        }
        const len = pc.out - pc.in
        ops.push({ op: 'add_clip', media: mm.id, track: pc.track, start: pc.start, in: pc.in, out: +Math.min(pc.out, mm.duration || pc.out).toFixed(3), volume, fadeIn: Math.min(pc.fadeIn, len / 2), fadeOut: +(pc.fadeOut ?? Math.min(2, len / 4)).toFixed(3) })
      }
    }
    const r = applyOps({ ...e, media }, ops)
    const music = r.results.filter((x) => x.op === 'add_clip' && String(r.clips.find((c) => c.id === x.clip)?.track || '').startsWith('A')).map((x) => x.clip)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers, cutTitles: r.results.filter((x) => x.op === 'add_title').map((x) => x.clip), cutMusic: music, cutBy: plan ? 'editor' : 'rough' })
    this.edits.write(e)
    this.patch(id, (q) => (q.editId = e.id))
    // each shot's clip on V1, in cut order (Cut after the line finds its shot by it)
    const clips = r.results.filter((x) => x.op === 'add_clip' && x.track === 'V1').slice(0, placed).map((x) => x.clip)
    return { editId: e.id, placed, missing, seconds: +at.toFixed(2), clips }
  }
  // Where a spoken part's line is said in its take (#120), from Whisper's timed transcript (transcribeTimed), kept
  // per file so a take is read once. null without the voice engine, a line, or when too little of it was heard.
  async lineSpanOf(p) {
    if (!p?.line || !p.file || !this.voices() || !fs.existsSync(p.file)) return null
    this.lineTimes ||= new Map()
    const key = `${p.file}|${fs.statSync(p.file).mtimeMs}`
    if (!this.lineTimes.has(key)) this.lineTimes.set(key, await this.voices().transcribeTimed(p.file).catch(() => null))
    const timed = this.lineTimes.get(key)
    return timed?.segments?.length ? lineSpan(timed.segments, p.line) : null
  }
  // A spoken part cut a few tenths of a second after its last scripted word, and in before its first one after a
  // long silent run-in (#120: H3 fills the end of a take with the line again or made-up words). A continued shot
  // keeps its part as it is. ends: false keeps the start.
  async toLine(p, { start = true } = {}) {
    if (!p.line || p.continued || !(p.duration > 0)) return p
    const t = trimToLine(await this.lineSpanOf(p), p.duration, { from: p.in, to: p.out, ...(start ? {} : { runIn: Infinity }) })
    return t ? { ...p, in: t.in, out: t.out, why: [p.why, t.why].filter(Boolean).join('; '), toLine: true } : p
  }
  async toLines(parts) {
    const out = []
    for (const p of parts) out.push(await this.toLine(p))
    return out
  }
  // "Cut after the line" on a shot of the editor's cut (#120): its clip ends a few tenths of a second after the
  // line's last word, the shots after it move up, and the cut is exported again for Watch.
  async cutAfterLine(id, shotId) {
    const p = this.get(id)
    const ed = p.editor
    const i = (ed?.shots || []).findIndex((s) => s.shotId === shotId)
    if (i < 0 || !ed.editId) throw new Error('Let the editor cut the film first.')
    const { sh } = this.find(p, shotId)
    if (!String(sh.line || '').trim()) throw new Error('This shot has no line.')
    const e = this.edits.get(ed.editId)
    const clip = e.clips.find((c) => c.id === ed.shots[i].clip) || e.clips.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)[i]
    const m = clip && e.media[clip.media]
    if (!m) throw new Error('The shot is not on the cut any more. Cut it again.')
    const span = await this.lineSpanOf({ file: m.path, line: String(sh.line).trim() })
    if (!span) throw new Error(this.voices() ? 'The line could not be heard clearly in this take, so the cut stays as it is.' : 'Hearing the line needs the voice engine (Voices page).')
    const t = trimToLine(span, m.duration || clip.out, { from: clip.in, to: clip.out, runIn: Infinity })
    if (!t) throw new Error('The shot already ends just after its line.')
    const cut = +(clip.out - t.out).toFixed(3)
    const end = clip.start + (clip.out - clip.in)
    const ours = new Set(e.cutTitles || [])
    const ops = [{ op: 'update_clip', clip: clip.id, out: t.out }]
    // the shots after it (and the cut's own titles) move up; the cut's music ends with the shots
    for (const c of e.clips) if (c.id !== clip.id && (c.track === 'V1' || ours.has(c.id)) && c.start >= end - 0.001) ops.push({ op: 'update_clip', clip: c.id, start: +Math.max(0, c.start - cut).toFixed(3) })
    const length = Math.max(...e.clips.filter((c) => c.track === 'V1').map((c) => c.start + c.out - c.in)) - cut
    for (const c of e.clips) if ([].concat(e.cutMusic || []).includes(c.id) && c.start + c.out - c.in > length + 0.001) ops.push({ op: 'update_clip', clip: c.id, out: +Math.max(c.in + 0.5, c.out - (c.start + c.out - c.in - length)).toFixed(3) })
    const r = applyOps(e, ops)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers })
    this.edits.write(e)
    const dir = path.join(this.dir, 'cuts', id, `line-${Date.now()}`)
    const file = await this.edits.export(e.id, dir).catch(() => null)
    this.patch(id, (q) => {
      const s = q.editor?.shots?.[i]
      if (!s) return
      Object.assign(s, { out: t.out, why: [s.why, t.why].filter(Boolean).join('; '), toLine: true })
      q.editor.seconds = +(q.editor.seconds - cut).toFixed(2)
      if (file) q.editor.file = file
    })
    return { cut, out: t.out, file }
  }

  // ---------- the editor (agentic co-creating, phase 2, Matthew 2026-12-01) ----------
  // The film's music as a map: { duration, bpm, beats (only when the beat is clear), bars, sections }.
  async songMap(file) {
    const pcm = await this.edits.run(['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SONG_RATE), '-f', 'f32le', 'pipe:1'])
    const samples = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.byteLength - (pcm.byteLength % 4))))
    const duration = +(samples.length / SONG_RATE).toFixed(3)
    const beat = findBeats(samples, SONG_RATE)
    const bars = barsOf({ ...beat, duration })
    const sections = sectionsOf({ bars, energy: barEnergy(samples, SONG_RATE, bars, duration), duration })
    return { duration, bpm: Math.round(beat.bpm || 0), clear: beat.strength >= 0.3, beats: beat.strength >= 0.3 ? beat.beats : [], bars, sections }
  }

  // A stretch of a video's picture, measured: { y, sat } (average brightness and colour strength, 0-255), from two
  // small frames a second.
  async pictureStats(file, from, len) {
    const out = String(await this.edits.run(['-v', 'error', '-ss', String(Math.max(0, from)), '-t', String(Math.max(0.3, len)), '-i', file, '-an', '-vf', 'fps=2,scale=160:-2,signalstats,metadata=print:file=-', '-f', 'null', '-']))
    const avg = (key) => {
      const xs = [...out.matchAll(new RegExp(`lavfi\\.signalstats\\.${key}=([\\d.]+)`, 'g'))].map((m) => Number(m[1]))
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
    }
    const y = avg('YAVG')
    return y == null ? null : { y: +y.toFixed(2), sat: +(avg('SATAVG') || 0).toFixed(2) }
  }

  // The editor's own checks on its export: decodes without errors, no black stretch inside the shots, every title
  // fits the frame (at most 3 lines), and how loud it came out.
  async checkExport(file, editId, shotsEnd) {
    const ff = (args) =>
      new Promise((resolve) => {
        const p = spawn(this.edits.ffmpeg, args, { windowsHide: true })
        let out = ''
        let err = ''
        p.stdout.on('data', (d) => (out += d))
        p.stderr.on('data', (d) => (err += d))
        p.on('error', () => resolve({ out, err: 'ffmpeg did not start' }))
        p.on('close', () => resolve({ out, err }))
      })
    const decode = await ff(['-v', 'error', '-i', file, '-f', 'null', '-'])
    const errors = decode.err.trim() ? decode.err.trim().split('\n').length : 0
    const looked = await ff(['-v', 'error', '-i', file, '-an', '-vf', 'fps=8,scale=96:-2,signalstats,metadata=print:file=-', '-f', 'null', '-'])
    const ys = []
    let t = null
    for (const line of looked.out.split('\n')) {
      const pt = /pts_time:([\d.]+)/.exec(line)
      if (pt) t = Number(pt[1])
      const y = /lavfi\.signalstats\.YAVG=([\d.]+)/.exec(line)
      if (y && t != null) ys.push({ t, y: Number(y[1]) })
    }
    const black = blackStretches(ys, { to: shotsEnd - 0.1 })
    const e = this.edits.get(editId)
    const { width: W, height: H } = FORMATS[e.settings.format] || FORMATS['1080p']
    const titles = e.clips.filter((c) => c.track === 'T1' && c.text?.content)
    const lines = titles.map((c) => titleLines(c.text.content, c.text.size, W, H).length)
    return { errors, black, titles: titles.length, wrapped: lines.filter((n) => n > 1).length, tooTall: lines.filter((n) => n > 3).length, loudness: e.exports?.at(-1)?.loudness || null, ok: !errors && !black.length && !lines.some((n) => n > 3) }
  }

  // The editor watches its own export: frames around every cut and from each shot's middle go to the person's
  // writer (it needs eyes), which says what to trim or which take to swap. Returns tidyWatch's { verdict, notes, fixes }.
  async watchCut(file, parts, { endCard = 0, round = 0, note = '' } = {}) {
    const frames = watchFrames(parts, { endCard })
    const images = []
    for (const [i, f] of frames.entries()) {
      const data = await this.edits.run(['-v', 'error', '-ss', String(f.at), '-i', file, '-frames:v', '1', '-vf', 'scale=640:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1']).catch(() => null)
      if (data?.length) images.push({ name: `frame-${i + 1}-${f.label.replace(/[^a-z0-9]+/gi, '-')}-at-${f.at}s.jpg`, data: data.toString('base64'), label: `${f.label} (${f.at} s)` })
    }
    if (!images.length) throw new Error("Couldn't read frames from the cut.")
    const cuts = []
    let t = 0
    for (const p of parts.slice(0, -1)) cuts.push((t += p.out - p.in))
    const length = parts.reduce((n, p) => n + p.out - p.in, 0) + endCard
    const brief = watchBrief({ shots: parts.map((p) => ({ label: p.label, seconds: p.out - p.in, trim: p.why, line: p.line, others: !!p.others })), cuts, length, round, note })
    const list = images.map((im) => `${im.name}: ${im.label}`).join('\n')
    const { engine, model } = this.writer()
    let data
    if (isHarness(engine)) {
      const user = `${brief}\n\nFrames from the cut, in order:\n${list}${engine === 'claude' ? '\nOpen each frame with the Read tool before you answer.' : ''}\n\nAnswer with the JSON object only.`
      data = await harnessJson({ engine, model, system: WATCH_SYSTEM, user, schema: WATCH_SCHEMA, images })
    } else {
      const { name } = await localWriterModel(model || this.model(), { needsEyes: 'watch the cut' })
      data = await localChat({ model: name, system: WATCH_SYSTEM, schema: WATCH_SCHEMA, temperature: 0.3, ctx: 16384, cpu: await this.studio().gpuBusy().catch(() => false), timeoutMs: 900000, messages: [{ role: 'user', content: `${brief}\n\nThe images attached are frames from the cut, in order:\n${list}`, images: images.map((im) => im.data) }] })
    }
    return tidyWatch(data, parts.length, { canSwap: parts.map((p) => !!p.others) })
  }

  // The editor cuts the film (Matthew 2026-12-01, "start building phase 2"): each shot trimmed to its usable part
  // from the reviewer's notes, cuts moved onto the music's beats, the music fitted to the cut's length, every shot's
  // colour matched, captions that fit; then it exports, checks and watches the export, and fixes it (trims or
  // another take) up to EDITOR_ROUNDS times before the person sees it. Nothing films or spends. The cut is the
  // film's edit (editId); the export is kept in the app data (productions\cuts\<id>) and on the film as editor.
  async editCut(id, { note = '' } = {}) {
    if (this.editing.has(id)) throw new Error('The editor is already cutting this film.')
    const state = { round: 0, stage: 'planning' }
    this.editing.set(id, state)
    this.onChange(id)
    try {
      const ed = await this.runEditor(id, state, note)
      const last = ed.rounds.at(-1)
      const onBeat = ed.music?.clearBeat ? ed.shots.filter((x, i) => i < ed.shots.length - 1 && x.onBeat).length : null
      this.note(id, 'editor', `${note ? 'Cut it again with your note' : 'Cut it'}: ${ed.seconds.toFixed(1)} s${onBeat != null ? `, ${onBeat} of ${Math.max(0, ed.shots.length - 1)} cuts on the beat` : ''}, after ${ed.rounds.length === 1 ? 'one look' : `${ed.rounds.length} looks`}.${ed.rounds.flatMap((r) => r.applied).length ? ` Fixed: ${ed.rounds.flatMap((r) => r.applied).join('; ')}.` : ''}${last.notes.length ? ` ${[...new Set(note ? [last.notes[0], last.notes.at(-1)] : last.notes.slice(-2))].join(' ')}` : ''}`)
      return ed
    } catch (err) {
      this.patch(id, (q) => (q.editor = { ...(q.editor || {}), error: String(err.message || err), at: now() }))
      this.note(id, 'editor', `Couldn't cut it: ${err.message || err}`)
      throw err
    } finally {
      this.editing.delete(id)
      this.onChange(id)
    }
  }

  async runEditor(id, state, note = '') {
    const step = (stage, round = state.round) => {
      Object.assign(state, { stage, round })
      this.onChange(id)
    }
    const v = await this.view(id)
    const shotOf = Object.fromEntries(v.scenes.flatMap((sc) => sc.shots.map((sh) => [sh.id, sh])))
    const missing = []
    const takes = {}
    const tried = {} // shot id -> the takes the cut has used, so a swap never goes back to one the editor left
    // each shot's part, trimmed from its review (a continuous shot keeps its start; its review timed the replay too)
    const partOf = (p) => {
      const sh = shotOf[p.shotId]
      const review = p.continued || !p.duration ? null : p.n != null ? sh.state.reviews?.[String(p.n)] : null
      const t = trimOf(review, p.duration || 0, { spoken: !!p.line })
      const a = Math.max(p.in, t.in)
      const b = t.out > a + 0.5 ? t.out : p.out
      return { ...p, in: a, out: b, why: t.why }
    }
    // spoken parts then end just after their line (#120), from the trimmed part
    let parts = await this.toLines((await this.cutParts(v, missing)).map(partOf))
    for (const p of parts) tried[p.shotId] = new Set([p.n])
    // whether a shot has a take the cut hasn't used (a finished or paid take is the only one)
    const others = (ps) => ps.map((p) => ({ ...p, others: !p.final && (shotOf[p.shotId].state.candidates || []).some((c) => !tried[p.shotId].has(c.n)) }))
    if (!parts.length) throw new Error('Film the shots first: the editor cuts what was filmed.')
    const endCard = v.kind === 'ad' ? 3 : 0
    const total = (ps) => ps.reduce((n, p) => n + p.out - p.in, 0) + endCard
    // the music, and the cuts on its beats
    const song = v.music?.file && fs.existsSync(v.music.file) ? await this.songMap(v.music.file).catch(() => null) : null
    const onBeats = (ps) => (song?.beats.length ? snapToBeats(ps, fitMusic(song, total(ps)).beats) : ps.map((p) => ({ ...p, onBeat: false })))
    // colour: every shot toward the film's middle
    const grade = async (ps) => {
      step('grading')
      const stats = []
      for (const p of ps) stats.push(await this.pictureStats(p.file, p.in, p.out - p.in).catch(() => null))
      const g = colorGrades(stats)
      return ps.map((p, i) => ({ ...p, grade: g[i] }))
    }
    parts = await grade(onBeats(parts))
    const dir = path.join(this.dir, 'cuts', id)
    fs.rmSync(dir, { recursive: true, force: true })
    const rounds = []
    let cut = null
    for (let round = 0; round <= EDITOR_ROUNDS; round++) {
      step('cutting', round)
      const music = song ? fitMusic(song, total(parts)) : null
      cut = await this.roughCut(id, { parts, music })
      parts = parts.map((p, k) => ({ ...p, clip: cut.clips?.[k] || null }))
      step('exporting', round)
      const file = await this.edits.export(cut.editId, dir)
      step('checking', round)
      const checks = await this.checkExport(file, cut.editId, total(parts) - endCard)
      step('watching', round)
      const look = await this.watchCut(file, (parts = others(parts)), { endCard, round, note }).catch((err) => ({ verdict: 'good', notes: [`The editor couldn't watch the cut: ${err.message}`], fixes: [], failed: true }))
      const r = { file, seconds: cut.seconds, checks, notes: look.notes, fixes: look.fixes, applied: [], skipped: [...(look.skipped || [])], ...(look.failed && { failed: true }) }
      rounds.push(r)
      if (round === EDITOR_ROUNDS || !look.fixes.length) break
      // the fixes: trims, or the shot's next best take (only a shot not finished yet: its finish is the take)
      let swapped = false
      for (const f of look.fixes) {
        const i = f.shot - 1
        const p = parts[i]
        if (f.kind === 'other_take') {
          const st = shotOf[p.shotId].state
          const order = Object.entries(st.reviews || {})
            .map(([n, rv]) => ({ n: Number(n), rank: { usable: 0, usable_with_fixes: 1, redo: 2 }[rv.verdict] ?? 3 }))
            .filter((x) => !tried[p.shotId].has(x.n) && st.candidates?.some((c) => c.n === x.n))
            .sort((a, b) => a.rank - b.rank)
          if (p.final || !order.length) {
            r.skipped.push(`Shot ${f.shot}: no other take to use`)
            continue
          }
          takes[p.shotId] = order[0].n
          tried[p.shotId].add(order[0].n)
          const fresh = (await this.cutParts(v, [], takes)).find((x) => x.shotId === p.shotId)
          if (!fresh) continue
          parts[i] = await this.toLine(partOf(fresh))
          swapped = true
          r.applied.push(`Shot ${f.shot}: take ${order[0].n} instead of take ${p.n}`)
        } else {
          const t = applyTrim(p, f)
          if (!t) {
            r.skipped.push(`Shot ${f.shot}: too short to trim further`)
            continue
          }
          parts[i] = { ...t, why: [p.why, `${f.kind === 'trim_head' ? 'start' : 'end'} trimmed ${(f.kind === 'trim_head' ? t.in - p.in : p.out - t.out).toFixed(2)} s by the editor`].filter(Boolean).join('; ') }
          r.applied.push(`Shot ${f.shot}: ${f.kind === 'trim_head' ? 'start' : 'end'} trimmed ${(f.kind === 'trim_head' ? t.in - p.in : p.out - t.out).toFixed(2)} s`)
        }
      }
      if (!r.applied.length) break
      parts = onBeats(parts)
      if (swapped) parts = await grade(parts)
    }
    const editor = {
      at: now(),
      ...(note && { note }),
      editId: cut.editId,
      file: rounds.at(-1).file,
      seconds: rounds.at(-1).seconds,
      rounds,
      missing,
      music: song ? { name: v.music.name || path.basename(v.music.file), bpm: song.bpm, clearBeat: song.clear, looped: fitMusic(song, total(parts)).looped, songSeconds: song.duration } : null,
      shots: parts.map((p) => ({ shotId: p.shotId, n: p.n, final: p.final, in: p.in, out: p.out, take: p.duration, why: p.why, onBeat: !!p.onBeat, grade: p.grade || null, clip: p.clip || null, ...(p.line ? { spoken: true } : {}), ...(p.toLine ? { toLine: true } : {}) }))
    }
    this.patch(id, (q) => (q.editor = editor))
    return editor
  }

  // ---------- the animatic ----------
  // The storyboard played as a film before anything is filmed: each sketch held for its shot's length with a slow
  // push-in, the shot's line in its voice where it has one (said first with voice, when the voice engine is set up),
  // and the words on screen. A shot with no sketch shows its action on a dark card. Saved in the app data's
  // productions\animatics and kept on the production as animatic { file, seconds, shots, at }.
  async animatic(id, { voice = false } = {}) {
    if (!this.edits?.ffmpeg) throw new Error('The animatic needs IV Studio on this PC.')
    if (voice) for (const sc of this.get(id).scenes) for (const sh of sc.shots) if (this.needsLine(sh, true, this.get(id))) await this.speak(id, sh.id).catch(() => {})
    const p = this.get(id)
    const plan = animaticPlan(p.scenes)
    if (!plan.length) throw new Error('Plan the storyboard first.')
    const [w, h] = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960] }[p.aspect] || [1280, 720]
    const dir = path.join(this.dir, 'animatics', p.id)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    const font = String(this.edits.fontFile || '').replace(/\\/g, '/').replace(/:/g, '\\:')
    const parts = []
    for (const [k, s] of plan.entries()) {
      const out = path.join(dir, `${String(k).padStart(3, '0')}.mp4`)
      const frames = Math.round(s.seconds * 24)
      // words on screen go through text files, so quotes and colons need no escaping
      const words = path.join(dir, `${k}.txt`)
      fs.writeFileSync(words, wrap(s.line || (s.sketch ? '' : s.action), Math.round(w / 26)))
      const label = path.join(dir, `${k}l.txt`)
      fs.writeFileSync(label, `${s.n}`)
      const text = (file, size, y, box) => `drawtext=fontfile='${font}':textfile='${file.replace(/\\/g, '/').replace(/:/g, '\\:')}':fontsize=${size}:fontcolor=white:x=(w-text_w)/2:y=${y}:line_spacing=6${box ? ':box=1:boxcolor=black@0.55:boxborderw=14' : ''}`
      const picture = s.sketch && fs.existsSync(s.sketch) ? ['-loop', '1', '-i', s.sketch] : ['-f', 'lavfi', '-i', `color=c=0x15171c:s=${w}x${h}:r=24`]
      const sound = s.voice && fs.existsSync(s.voice) ? ['-i', s.voice] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
      const push = s.sketch ? `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},zoompan=z='min(1+0.06*on/${frames},1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=24,` : ''
      const vf = `${push}${text(label, Math.round(h / 24), 'h/30', true).replace(':x=(w-text_w)/2', ':x=w/40')},${text(words, Math.round(h / (s.sketch ? 22 : 16)), s.sketch ? 'h-text_h-h/14' : '(h-text_h)/2', !!s.sketch)},format=yuv420p`
      await this.edits.run(['-y', ...picture, ...sound, '-filter_complex', `[0:v]${vf}[v];[1:a]aresample=48000,apad[a]`, '-map', '[v]', '-map', '[a]', '-t', String(s.seconds), '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ac', '2', '-ar', '48000', out])
      parts.push(out)
    }
    const list = path.join(dir, 'parts.txt')
    fs.writeFileSync(list, parts.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'))
    const file = path.join(this.dir, 'animatics', `${p.id}.mp4`)
    await this.edits.run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', file])
    fs.rmSync(dir, { recursive: true, force: true })
    const seconds = +plan.reduce((n, s) => n + s.seconds, 0).toFixed(2)
    const animatic = { file, seconds, shots: plan.length, sketched: plan.filter((s) => s.sketch).length, voiced: plan.filter((s) => s.voice).length, at: now() }
    this.patch(id, (q) => (q.animatic = animatic))
    return { ...animatic, plan }
  }
}

// Words broken into lines of about n characters, for text drawn on the animatic.
function wrap(text, n) {
  const lines = []
  let line = ''
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > n) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  return lines.join('\n')
}
