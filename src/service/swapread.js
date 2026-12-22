// H3 edit's details (h3swap.js), read by the person's own prompt writer: it looks at the new person's picture and six
// frames across the source video (each labelled with its time) and answers in JSON: the new person's look, who in the
// video is replaced (by look and place), what they wear, the shot, anyone else in it, what happens second by second,
// and how it ends. The real test (2026-12-17) showed these words are what make H3 swap the person; without them it
// copies the video. The writer can be the local one (if its model sees pictures), Claude Code, Codex or Hermes, the
// same choice as Write it for me. Nothing here renders or spends: it only asks the writer.
import { askWriter, writerSees, writerName } from './filmcraft.js'
import { isHarness } from './harness.js'
import { jpegOf, ollamaStatus } from './prompter.js'
import { clean } from './h3swap.js'

export const FRAMES = 6

export const SWAP_READ_SYSTEM = `You help someone swap one person in a video for another person with the MiniMax H3 video model, keeping everything else in the video exactly.
You get the new person's picture first, then frames from the video in order, each with its time in seconds.
Describe only what you can see. Never guess anyone's real name, age in years, ethnicity or job. Plain words, no lists, no long dashes.
"look": the new person from the picture: hair (colour, length, style), face (eyes, brows, facial hair, skin), build. 12 to 35 words.
"lookShort": the new person in 4 to 9 words, starting with "a" (a young man with tousled ash-blond hair).
"replaced": who in the video is replaced, by look and place, starting with "the" (the dark-haired woman standing in the bus shelter). If the person asked about someone, use them.
"clothes": what that person wears in the video, 4 to 16 words (an olive-green jacket over a blue zip fleece).
"setting": the shot itself: framing, camera, place and light, 10 to 30 words.
"others": anyone else in the video, by look and place, or "none".
"beats": what the replaced person does, in time: 2 to 8 items, each { "seconds": the time it starts, "action": starting with a verb, 4 to 18 words, with no he, she, his or her, since someone else will do it (raises the left wrist and checks the watch, lifts the head) }. Start the first at 0. Only what the frames show.
"ending": the final pose and where they look, 4 to 16 words, starting with a verb or a place (facing the camera with a small tired smile).`

export const SWAP_READ_SCHEMA = {
  type: 'object',
  properties: {
    look: { type: 'string' },
    lookShort: { type: 'string' },
    replaced: { type: 'string' },
    clothes: { type: 'string' },
    setting: { type: 'string' },
    others: { type: 'string' },
    beats: { type: 'array', items: { type: 'object', properties: { seconds: { type: 'number' }, action: { type: 'string' } }, required: ['seconds', 'action'], additionalProperties: false } },
    ending: { type: 'string' }
  },
  required: ['look', 'lookShort', 'replaced', 'clothes', 'setting', 'others', 'beats', 'ending'],
  additionalProperties: false
}

// The times the frames are taken at: the middle of six equal stretches of the video
export const frameTimes = (duration, n = FRAMES) => {
  const d = Number(duration) > 0 ? Number(duration) : 5
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * d * 10) / n) / 10)
}

// The new person may not be the same sex as the one replaced, so the beats name no one: "lifts her head" -> "lifts the head"
export const neutral = (s) =>
  String(s || '')
    .replace(/^(she|he|they|the person)\s+/i, '')
    .replace(/\b(her|his|their)\b/gi, 'the')
    .replace(/\b(herself|himself|themselves)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()

// The writer's answer, made safe and tidy: plain words, no tags or long dashes, beats in order inside the video
export function tidyRead(out, duration) {
  const d = Number(duration) > 0 ? Number(duration) : 15
  const beats = (Array.isArray(out?.beats) ? out.beats : [])
    .map((b) => ({ seconds: Math.max(0, Math.min(d, Math.round(Number(b?.seconds) * 2) / 2 || 0)), action: neutral(clean(b?.action, 160)) }))
    .filter((b) => b.action)
    .sort((a, b) => a.seconds - b.seconds)
    .slice(0, 8)
  if (beats.length) beats[0].seconds = 0
  return {
    look: clean(out?.look, 300),
    lookShort: clean(out?.lookShort, 90),
    replaced: clean(out?.replaced, 160),
    clothes: clean(out?.clothes, 160),
    setting: clean(out?.setting, 260),
    others: clean(out?.others, 160) || 'none',
    beats,
    ending: neutral(clean(out?.ending, 160))
  }
}

// { writer, video, duration, picture, who } -> the details, or an Error saying why the writer couldn't look
export async function readSwap({ writer, video, duration, picture, who = '', cpu = false, ask = askWriter, frame = jpegOf, status = ollamaStatus, sees = writerSees }) {
  if (!video || !picture) throw new Error('Add the video and the picture first.')
  const w = writer?.engine === 'contextir' ? { engine: 'local' } : writer || { engine: 'local' }
  if (!isHarness(w.engine)) {
    if (!(await status()).running) throw new Error('The local writer isn’t running. Start it (Settings → Writer), or fill the boxes in by hand.')
    if (!(await sees(w))) throw new Error(`${writerName(w)} can’t look at pictures. Pick a writer that can (Settings → Writer), or fill the boxes in by hand.`)
  }
  const times = frameTimes(duration)
  const d = Number(duration) > 0 ? Number(duration) : 5
  const images = [{ name: 'new-person.jpg', data: await frame({ file: picture }) }]
  for (const [i, t] of times.entries()) images.push({ name: `frame-${i + 1}-at-${t}s.jpg`, data: await frame({ file: video, at: Math.min(0.99, t / d) }) })
  const user = `The first image is the new person's picture. The next ${times.length} images are frames from the video at ${times.map((t) => `${t} s`).join(', ')}; the video is ${Math.round(d * 10) / 10} s long.${clean(who) ? ` The person to replace: ${clean(who, 160)}.` : ''}${w.engine === 'claude' ? ' The images are files in your working folder: open each with the Read tool.' : ''}\n\nAnswer as JSON with look, lookShort, replaced, clothes, setting, others, beats and ending.`
  const out = await ask(w, { system: SWAP_READ_SYSTEM, user, schema: SWAP_READ_SCHEMA, cpu, temperature: 0.2, ctx: 16384, maxTokens: 900, images, timeoutMs: 240000 })
  const r = tidyRead(out, d)
  if (!r.look || !r.replaced) throw new Error(`${writerName(w)} didn’t describe them. Try again, or fill the boxes in by hand.`)
  return r
}
