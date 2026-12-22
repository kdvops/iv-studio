import { isHarness } from './harness.js'
// Writes Seedance 2.5, MAGI-2 and HappyWan prompts from a plain-words idea, with the same writers as H3 shots (the local model in
// Ollama, or the person's Claude Code or Codex), following IV Studio's bundled Seedance guide
// (resources/guides/seedance25: Matthew Hollis's playbook distilled from ByteDance/Dreamina's public guides).
// Claude Code and Codex get the whole guide; the local 8B model gets the core rules below.
import fs from 'node:fs'
import path from 'node:path'
import { harnessJson } from './harness.js'
import { jpegOf, localChat, localWriterModel } from './prompter.js'
import { lintSeedance, toSeedanceTags, noDashes, missingWords, requote } from './seedlint.js'

export const GUIDE_FILES = ['guide.md', 'task-templates.md', 'craft.md', 'transitions.md', 'limits.md']

export function loadSeedanceGuide(resourcesDir) {
  const dir = path.join(resourcesDir, 'guides', 'seedance25')
  return GUIDE_FILES.map((f) => {
    try {
      return `----- ${f} -----\n${fs.readFileSync(path.join(dir, f), 'utf8')}`
    } catch {
      return ''
    }
  })
    .filter(Boolean)
    .join('\n\n')
}

// The core of the guide, short enough for a small local model.
export const CORE_RULES = `Seedance (2.6 and 2.5) executes what is written, literally. Under-specified prompts fail, not the model.
- Formula: Subject + Action/Event + Scene & Environment + Visual Style + Camera Movement + Audio. Plain sentences, no field names.
- Every attached reference gets one line giving its role AND an exclusion, e.g. "@image1 defines Mara's face, hair and clothing. Do not use the image background." or "@video1 defines the camera path only. Do not use its people or place." or "@audio1 is Mara's voice."
- Bind each person, prop and place to its own reference, one line each. Never "@image1 to @image3 are the characters".
- One main change per stage. For anything longer than about 6 seconds, use stages or one-second ranges ("0-3 seconds: … End state: …"), consecutive and within the shot's length, each ending on a visible end state.
- Translate feelings into visible cues ("her shoulders drop, she looks at the floor"), and name the camera move plainly ("slow push in", "handheld, gentle sway").
- Spoken lines: name the language and the speaker, then the words in double quotes: Dialogue language: American English. Mara says quietly: "I thought you weren't coming." Short lines, few per shot.
- Hold consistency: number of people, clothing, who holds what, screen direction. Keep each subject one continuous instance.
- Control cutting: say "one continuous take" or name each cut. End with what you don't want, e.g. "No subtitles, no on-screen text, no background music."`

// MAGI-2 (Sand AI), from Sand AI's own prompt guide and prompt-writing skill (sand.ai/resource/magi-2-prompt-guide,
// github.com/SandAI-org/magi-skills magi2-prompt-guide-skill, read 2026-12-08), its API reference, and Higgsfield's
// MAGI-2 guide: reference notes first, an overview, then a timed plan covering the whole clip, sound always stated,
// a few locks at the end. MAGI-2 has no negative field; exclusions go in the words. IV Studio writes the references
// @image1 here and sends them as Sand AI writes them, @Image1 (magi.js, seedlint.js providerTags).
export const MAGI_RULES = `MAGI-2 follows a timed plan and reads long, detailed prompts well. Write it the way it plays, in this order:
- Reference lines first, one per attached reference in attach order (@image1, @video1, @audio1, numbered per kind): what it supplies, what to keep, and what to leave out or may change, e.g. "@image1: the woman. Keep her face, hair and coat. Leave out the background and her pose." Give each person and place one name and use it every time. If several pictures show one person, say which picture gives which feature.
- An overview in one or two sentences: who, where, what changes, how it ends, and the mood.
- The timeline. Each segment starts with a line holding only its time range ("0-3 seconds"), and the action goes on the next line. Cover 0 to the shot's full length with no gaps or overlaps. Each segment has one main action (the start, the contact, the result, with weight, speed and direction) and one camera job (where the camera is, how it moves, where it ends). Fit the action to the length: one movement up to 10 seconds, one or two linked actions for 10 to 15, three or four for 15 to 30.
- Write "One continuous take, no cuts." unless the idea asks for cuts; in one take, every change of view comes from camera or subject movement. If the idea asks for cuts, name each one at its time ("hard cut to a close-up of her hands").
- Feelings only as visible cues (brows, mouth, shoulders, breath), never as labels.
- Spoken lines go inside the segment where they are said: the speaker, how they say it, then the exact words in double quotes, in the language they are spoken in. About 8 to 16 words per 10 to 15 seconds. Add that their lips stay still outside their lines. Only the words the idea gives; if nobody speaks, write "No dialogue."
- Sound: the steady sound of the place once, then each sound at its moment, tied to what makes it, loudest first. Always say the music, or "No music."
- Then the rules for the whole clip: the light and the look, and the same people, clothing, props and counts throughout.
- End with a few things that must hold and only the exclusions that matter, e.g. "No subtitles, no on-screen text, no watermark."`

// HappyWan (Alibaba), from Alibaba's HappyWan API reference and model page (reference naming, no negative field, no
// prompt rewriting), Alibaba's Wan 3.0 prompt guide (its predecessor: shots, dialogue, sound, exclusions) and fal's
// HappyWan guide (order: format, characters, look and camera, timed beats, sound, rules). Alibaba has published no
// guide for HappyWan itself (checked 2026-12-08). IV Studio writes @image1 here; happywan.js wanPrompt sends "Image 1".
export const HAPPYWAN_RULES = `HappyWan reads plain English sentences, does exactly what is written, and never rewrites the prompt. Write it in this order:
- First line: what kind of film it is and its look ("A live-action film on 35mm, warm dusk light."), then "One continuous shot, no cuts." unless the idea asks for cuts.
- References: name each attached one once, by kind and attach order (@image1, @video1, @audio1, numbered per kind), and give it one job, e.g. "The woman is @image1: use her face, hair and clothes, not the background." or "@audio1 is her voice." After that, call them by name.
- Characters: name each one once, with apparent age and the details that must not change (face, hair, clothes).
- Look and camera: the light, the lens and plain camera moves (fixed camera, slow push in, pull out, orbit, handheld follow).
- Action in the present tense, in the order it happens, each beat a visible change; feelings only as visible cues. For several beats, one line per beat with its time range ("0-4s: ...") running to the shot's full length; with cuts, put "Hard cut." between those lines.
- Speech: the speaker, a speaking verb with the tone and accent, a colon, then the exact words in double quotes: The woman says quietly, in American English: "I thought you weren't coming." One speaker per line. Only the words the idea gives; if nobody speaks, write "No dialogue."
- Sound effects and music in their own sentences, tied to what makes them. HappyWan adds music unless told: say the music, or "No background music."
- End with the rules: "Keep every character identical throughout. No subtitles, no captions, no on-screen text, no watermarks."`

// Kling 4.5 Preview (Kling): what its two providers document (2026-12-17): Higgsfield's catalog ("The prompt is
// required and names the N-th image as <<<image_N>>>, counted from 1"; references can't go with a start or end
// frame; prompt_mode director or precision) and fal's pages (a 22,000-character prompt, length read from the prompt
// when none is set). Neither explains the two prompt modes, so the two variants below are IV Studio's reading of the
// names: Director leaves Kling the staging, Precision spells every beat out. Kling has no negative field and no sound
// switch. IV Studio writes @image1 here; kling.js klingPrompt sends <<<image_1>>> (Higgsfield) or @image_1 (fal).
const KLING_BASE = `- References: name each attached picture once, in attach order (@image1, @image2 ... up to six), and give it one job, e.g. "@image1 is the woman: keep her face, hair and coat, not the background." After that, call them by name. Pictures only: Kling takes no clips or sounds.
- People: apparent age, build, hair and clothes, and the details that must not change. Feelings only as visible cues.
- Speech, if the idea has any: the speaker, how they say it, then the exact words in double quotes. Only the words the idea gives; if nobody speaks, write "No dialogue."
- Sound in its own sentence, tied to what makes it.
- End with the rules: "Keep every character identical throughout. No subtitles, no on-screen text, no watermark."`
export const KLING_RULES = {
  director: `Kling 4.5 in director mode stages the shot itself from a clear brief. Write it like a director's note, in this order:
- One line on the film and its look ("A live-action film on 35mm, cold morning light."), then the scene in two or three plain sentences: who, where, what happens and how it ends.
- The camera in plain words (fixed, slow push in, handheld follow, orbit), and whether it is one continuous take or has cuts.
${KLING_BASE}`,
  precision: `Kling 4.5 in precision mode follows the prompt literally. Spell out every beat, in this order:
- One line on the film and its look, then "One continuous shot, no cuts." unless the idea asks for cuts (then name each cut at its time).
- A timed plan covering the whole shot with no gaps: one line per beat with its time range ("0-3 seconds: ..."), each with one main action (its start, its weight and direction, its end state) and one camera job (where it is, how it moves, where it ends).
${KLING_BASE}`
}

// Muse Video 2.0 (Meta), from fal's Muse Video 2 pages (references named @Image1, @Video1, @Audio1 in the order sent;
// dialogue in quotes with the speaker named; continue-video describes only what happens next) and Higgsfield's catalog
// (native audio; video references for style, motion or a person). Meta has published no prompt guide (2026-12-17).
// IV Studio writes @image1 here; muse.js sends @Image1.
export const MUSE_RULES = `Muse Video 2 reads plain English and makes the sound with the picture. Write it in this order:
- One line on the film and its look ("A handheld documentary shot, warm dusk light."), then "One continuous shot, no cuts." unless the idea asks for cuts.
- References: name each attached one once, by kind and attach order (@image1, @video1, @audio1, numbered per kind), and give it one job with what to leave out, e.g. "@image1 is the man: keep his face and jacket, not the background." or "@video1 gives the camera move only." or "@audio1 is his voice." After that, call them by name.
- People: apparent age and the details that must not change. Feelings only as visible cues.
- The action in the present tense, in the order it happens, each beat a visible change; for several beats, one line per beat with its time range ("0-4 seconds: ...") running to the shot's full length.
- Speech: name the speaker, how they say it, then the exact words in double quotes. Only the words the idea gives; if nobody speaks, write "No dialogue."
- Sound: the place's steady sound, then each sound at its moment, tied to what makes it. Say the music, or "No background music."
- End with the rules: "Keep every character identical throughout. No subtitles, no on-screen text, no watermark."`

const MODE_RULES = {
  text: 'Text to video: no references unless listed below. Describe the people fully (age, build, hair, clothes).',
  reference: 'Reference to video: a NEW scene. A person’s picture gives the person, not their background; the idea gives the place unless a picture of a place is given for it.',
  frames: 'First / last frame: @image1 is the exact first frame (the video opens on it); @image2, if given, is the exact last frame. Describe the motion between them and say the first line plainly: "The input images are the first and last frames: @image1 … @image2 …".',
  edit: 'Edit: @video1 is the clip to change. Say exactly what changes (who is swapped in from which picture, what is restyled, added or taken out) and that everything else in @video1 stays as it is: the camera, framing, cuts, setting, light, every movement and its timing, and the sound. Then describe the edited clip beat by beat, in the clip’s own timing.',
  continue: 'Extend: @video1 is the clip to carry on. Start with "Extend @video1 forward:" then describe only the new seconds, picking up exactly where the clip ends (same people, place, light, motion trend and sound).'
}
// MAGI-2 and HappyWan take first and last frames in a mode of their own, with no other references and no names for them
const FRAMES_UNNAMED = 'First / last frame: the attached first frame (and last frame, if given) already sets the people, place, light and framing. Never name them (no @image lines, no reference lines). Start from the first frame’s own framing and describe only what moves, what stays still, the camera and the sound; anything that leaves the shot leaves by a real exit. With a last frame, end exactly on it.'

const TARGETS = {
  // Seedance 2.6 (2026-12-18) takes the same prompt forms, references and timed beats as 2.5
  seedance: { name: 'ByteDance Seedance 2.6 / 2.5', rules: CORE_RULES },
  magi2: { name: 'Sand AI MAGI-2', rules: MAGI_RULES },
  happywan: { name: 'Alibaba HappyWan', rules: HAPPYWAN_RULES },
  kling45: { name: 'Kling 4.5', rules: KLING_RULES.director, variants: KLING_RULES },
  muse2: { name: 'Meta Muse Video 2', rules: MUSE_RULES }
}

const SCHEMA = {
  type: 'object',
  properties: {
    direction: { type: 'string', description: 'One or two sentences: what the shot is for and where everyone is on screen. Not part of the prompt.' },
    prompt: { type: 'string', description: 'The whole video prompt.' }
  },
  required: ['direction', 'prompt'],
  additionalProperties: false
}
// The local writer answers with the prompt only: a small model (Qwen3-VL 8B, 2026-12-08) wrote the whole scene into
// "direction" and left "prompt" with just the reference line.
const LOCAL_SCHEMA = {
  type: 'object',
  properties: { prompt: { type: 'string', description: 'The whole video prompt: the reference lines, then the people, the place, the action, the camera and the sound, with any spoken words in double quotes.' } },
  required: ['prompt'],
  additionalProperties: false
}

// labels: [{ tag, what, file, at? }] for every reference, in attach order. A media item may say what it is (m.what:
// a film's place, a commercial's product); otherwise a picture or video is the person's.
export function referenceLabels({ mode, media = [], face = null, character = null, voiceLine = null }) {
  const out = []
  const n = { picture: 0, video: 0, audio: 0 }
  const who = character?.name?.split(/\s+/)[0]
  for (const m of media) {
    if (!(m.kind in n)) continue
    const k = ++n[m.kind]
    const file = m.file || m.path
    const tag = `@${m.kind === 'picture' ? 'image' : m.kind}${k}`
    const what = mode === 'frames' && m.kind === 'picture' ? (k === 1 ? 'the first frame' : 'the last frame') : mode === 'continue' && m.kind === 'video' ? 'the clip to carry on' : m.what || `the person's ${m.kind}`
    out.push({ tag, kind: m.kind, what, file })
  }
  if (face && mode !== 'frames') out.push({ tag: `@image${++n.picture}`, kind: 'picture', what: `${who || 'the character'}'s face (a portrait of them)`, file: face })
  if (voiceLine && mode !== 'frames') out.push({ tag: `@audio${++n.audio}`, kind: 'audio', what: `${who || 'the character'}'s voice line: the words they say, in their voice`, file: voiceLine })
  return out
}

// target: 'seedance' (ByteDance Seedance 2.5, with its bundled guide), 'magi2' (Sand AI MAGI-2, MAGI_RULES) or
// 'happywan' (Alibaba HappyWan, HAPPYWAN_RULES). References are written @image1, @video1, @audio1 for all three.
// variant: Kling 4.5's prompt mode (director or precision), for its rules; other targets have one set.
export function seedanceSystem({ mode = 'text', seconds = 5, character = null, labels = [], full = null, target = 'seedance', local = false, variant = null }) {
  const who = character?.name?.split(/\s+/)[0]
  const t = TARGETS[target] || TARGETS.seedance
  const seedance = t === TARGETS.seedance
  const unnamedFrames = !seedance && mode === 'frames'
  const named = unnamedFrames ? [] : labels
  // a reference card's words (refcards.js cardText) all say "take ..."
  const carded = named.some((l) => /: take /.test(l.what))
  return [
    `You write prompts for ${t.name} video generation. Answer with JSON: ${local ? '{ prompt }, the whole prompt in that one field' : '{ direction, prompt }'}.`,
    seedance && full ? `IV Studio's Seedance 2.5 guide (follow it; write references as @image1, @video1, @audio1, as below: IV Studio turns them into each provider's own form when the take goes out):\n\n${full}` : t.variants?.[variant] || t.rules,
    `This shot: ${seconds} seconds. ${unnamedFrames ? FRAMES_UNNAMED : MODE_RULES[mode] || MODE_RULES.text} ${seedance ? 'Size and length are set outside the prompt: don’t write them.' : `The shape is set outside the prompt; any time ranges run from 0 to ${seconds} seconds.`}`,
    named.length ? `Attached references, in order (name each one in the prompt with its role and exclusion):\n${named.map((l) => `${l.tag}: ${l.what}`).join('\n')}${carded ? '\nThese are the person’s own words for each reference: follow them over your own reading of the pictures, call each one by the name given, and write what each one does into the action, in order.' : ''}` : unnamedFrames ? '' : 'No references are attached: do not write @image, @video or @audio.',
    who ? `The character is ${who}: write their name, never "{char}". ${named.some((l) => /face/.test(l.what)) ? 'Their face comes from their reference; describe their clothes and actions, not their face.' : ''}` : '',
    `Names in these rules are examples only. Name people as the idea${carded ? ' or their reference' : ''} does, or by what they are (the fisherman, the man), never with a name ${carded ? 'neither gives' : 'the idea doesn’t give'}.`,
    'Write in English, except spoken words, which stay in the language they are spoken in. Use commas and full stops, not dashes. No markdown, no notes to the reader.'
  ]
    .filter(Boolean)
    .join('\n\n')
}

async function shown(labels) {
  const out = []
  for (const l of labels) {
    if (!l.file || !fs.existsSync(l.file) || l.kind === 'audio') continue
    try {
      out.push({ label: `${l.tag} (${l.what})`, data: await jpegOf({ file: l.file, at: l.kind === 'video' ? (l.what.includes('carry on') ? 'end' : 0.3) : undefined }) })
    } catch {}
    if (out.length >= 6) break
  }
  return out
}

const parse = (text) => {
  try {
    return JSON.parse(String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, ''))
  } catch {
    throw new Error('The writer returned something unreadable. Try again.')
  }
}

// { engine: local | claude | codex, model, idea, mode, seconds, character, face, media, voiceLine, resourcesDir, cpu,
// target: seedance | magi2 | happywan | kling45 | muse2, variant: Kling's prompt mode } -> the prompt. One more try when the checker finds an error in the first draft.
export async function writeSeedance({ engine = 'local', model, idea, mode = 'text', seconds = 5, character = null, face = null, media = [], voiceLine = null, resourcesDir, cpu = false, target = 'seedance', variant = null }) {
  if (!idea?.trim()) throw new Error('Describe the idea first.')
  const labels = referenceLabels({ mode, media, face, character, voiceLine })
  const full = engine === 'local' || target !== 'seedance' ? null : loadSeedanceGuide(resourcesDir)
  const system = seedanceSystem({ mode, seconds, character, labels, full, target, local: !isHarness(engine), variant })
  const pictures = await shown(labels)
  const look = pictures.length ? `\n\nThe images ${engine === 'claude' ? 'in your working folder' : 'attached'} show the references, in this order:\n${pictures.map((p, i) => `Image ${i + 1}: ${p.label}`).join('\n')}\nWrite what you actually see (people, clothes, objects, place) into their reference lines.${engine === 'claude' ? ' Open each with the Read tool first.' : ''}` : ''
  const user = `Idea: ${idea.replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person')}${look}\n\nAnswer with the JSON object only.`
  const refs = { pictures: labels.filter((l) => l.kind === 'picture'), videos: labels.filter((l) => l.kind === 'video'), audios: labels.filter((l) => l.kind === 'audio') }

  let ask
  if (isHarness(engine)) {
    const images = pictures.map((p, i) => ({ ...p, name: `reference-${i + 1}.jpg` }))
    ask = (extra = '') => harnessJson({ engine, model, system, user: user + extra, schema: SCHEMA, images })
  } else {
    const info = await localWriterModel(model)
    ask = async (extra = '') => {
      const message = { role: 'user', content: user + extra, ...(info.vision && pictures.length ? { images: pictures.map((p) => p.data) } : {}) }
      return parse(await localChat({ model: info.name, system, messages: [message], schema: LOCAL_SCHEMA, temperature: 0.6, ctx: 12288, maxTokens: 3000, cpu, raw: true }))
    }
  }
  const said = idea.replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person')
  const clean = (p) => requote(noDashes(toSeedanceTags(String(p || '').trim())).replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person'), said)
  // the checker's errors, plus the writer's own slips the checker can't see: a spoken line dropped, or a prompt that
  // is little more than its reference lines (a small local writer did both, 2026-12-08; real prompts run 60+ words)
  const problems = (p) => {
    const out = lintSeedance(p, { mode, seconds, refs, model: target }).filter((f) => f.level === 'error' || f.code === 'ref-unused' || f.code === 'frame-named')
    const lost = missingWords(p, said)
    if (lost.length) out.push({ level: 'error', code: 'words-lost', message: `Keep the spoken words exactly as given, in double quotes: ${lost.map((w) => `"${w}"`).join(', ')}.` })
    if (p.split(/\s+/).filter(Boolean).length < 30) out.push({ level: 'error', code: 'no-story', message: 'Beyond the reference lines, write what happens: the action, the place, the camera and the sound.' })
    return out
  }
  let prompt = clean((await ask()).prompt)
  const errors = problems(prompt)
  if (errors.length) {
    try {
      const again = clean((await ask(`\n\nYour previous prompt:\n${prompt}\n\nFix these and answer again:\n${errors.map((e) => `- ${e.message}`).join('\n')}`)).prompt)
      if (problems(again).filter((e) => e.level === 'error').length <= errors.filter((e) => e.level === 'error').length) prompt = again
    } catch {}
  }
  return prompt
}
