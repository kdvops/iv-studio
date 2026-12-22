// Captions for the LoRA maker (GitHub #86): IV Studio's local writer (Ollama, or the OpenAI-compatible server, when it
// can see pictures) looks at each training picture or clip and writes its caption. Only the local writer: never a
// paid one. What a caption says follows the kind of LoRA:
//   character  what is in the picture except the person's face, hair, skin and body: clothes, pose, place, framing,
//              light. Whatever the caption leaves out binds to the trigger word, so the face does.
//   style      what is in the picture with no word about its look (Fizgig's own Style caption task, 9.3.2:
//              "Describe the image with zero references to the image style, just the factual contents of what is
//              depicted"), so the trigger word carries the style.
// Every caption starts with the trigger word (and, for a character, who they are), as the trainer reads it.
// No Node imports: the window reads needsCaption and captionStart too.

const NO_PREAMBLE = "Begin directly with what is seen. Never open with 'This image shows', 'The image depicts', 'In this picture' or anything like it."
export const CAPTION_SYSTEM = {
  character: `You write training captions for a character LoRA. You are shown one picture, or frames from one video, of the same person.
Write one factual sentence of at most 40 words, in this order: what the person is doing and how much of them is seen (close-up, chest-up, waist-up, full body, from behind); their pose; every piece of clothing with its colours; anything they hold; the place and its main objects; the light.
Never describe the person's face, hair, eyes, skin, age, body shape or ethnicity, and never guess a name: those belong to the trigger word. Call them "the person".
${NO_PREAMBLE} No style or quality words. Answer with JSON only: {"caption": "..."}.`,
  style: `You write training captions for a style LoRA. You are shown one picture, or frames from one video, in the style being learned.
Describe it with zero references to its style, just the factual contents of what is depicted: the subject and what it is doing, the framing, the place and its main objects, the time of day. One sentence of at most 40 words.
Never name the medium, the art style, the colours of the look, the brushwork, the grain, the lighting style, an artist or a film. Never guess a name.
${NO_PREAMBLE} Answer with JSON only: {"caption": "..."}.`
}
export const CAPTION_SCHEMA = { type: 'object', properties: { caption: { type: 'string' } }, required: ['caption'] }

// words that describe the person themselves: a character caption drops any part that uses them (the writer is told
// not to, and this makes sure)
const PERSON = /\b(face|faces|facial|hair|haired|hairstyle|bangs|fringe|ponytail|braid(?:s|ed)?|curls|curly|beard|bearded|moustache|mustache|stubble|eyes?|eyebrows?|eyelashes|lips|freckles?|skin|complexion|wrinkles?|blond(?:e)?|brunette|redhead|ginger|bald|ethnic(?:ity)?|caucasian|asian|african|latina?|slim|slender|petite|muscular|chubby|young|elderly|aged? \d+|\d+[- ]year[- ]old|in (?:his|her|their) (?:twenties|thirties|forties|fifties|sixties|seventies))\b/i
const PREAMBLES = [/^\s*(?:in )?(?:this|the) (?:image|picture|photo(?:graph)?|frame|video|still)s?\s*(?:shows|depicts|features|contains|captures|presents|is of)?\s*[:,]?\s*/i, /^\s*(?:here )?we see\s*/i]
// "with short brown hair", "who has green eyes": the part about the person goes, the rest of the clause stays
const WITH_PERSON = /\s*\b(?:with|who has|having|has)\s+[^,;.]*?\b(?:hair|beard|eyes|freckles|skin|stubble|moustache|mustache|complexion)\b/gi

const clean = (s) =>
  String(s || '')
    .replace(/[\u2014\u2013]/g, ', ') // no long dashes in anything a person reads
    .replace(/["\u201c\u201d]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/,\s*,/g, ',')
    .trim()

// The start every caption of this training has: the trigger word, then who they are for a character.
export const captionStart = (t) => (t.kind === 'style' || !String(t.who || '').trim() ? t.trigger : `${t.trigger}, ${String(t.who).trim()}`)

// A writer's answer made into a training caption: no preamble, no long dashes, for a character nothing about the
// person themselves, at most about 60 words, and the trigger (and who) in front.
export function tidyCaption(text, t) {
  let s = clean(typeof text === 'object' && text ? text.caption : text)
  for (const re of PREAMBLES) s = s.replace(re, '')
  if (t.kind !== 'style') {
    s = s.replace(/^(?:a|the) (?:person|man|woman|character)\b\s*,?\s*/i, '').replace(WITH_PERSON, '')
    // drop each clause that still describes the person; keep the rest in order
    s = s
      .split(/(?<=[,;.])\s+/)
      .filter((part) => !PERSON.test(part))
      .join(' ')
  }
  s = clean(s).replace(/^[,.;:\s]+|[,;:\s]+$/g, '')
  const words = s.split(' ')
  if (words.length > 60) s = `${words.slice(0, 60).join(' ').replace(/[,;:]$/, '')}`
  s = s.replace(/\.$/, '')
  if (s) s = s[0].toLowerCase() + s.slice(1)
  if (!s) throw new Error('The writer gave no caption.')
  return `${captionStart(t)}, ${s}`
}

// Whether an item still has only the start every caption gets (nothing of its own): those are the gaps the writer fills.
export function needsCaption(item, t) {
  const c = String(item?.caption || '').trim()
  const start = captionStart(t)
  if (!c) return true
  const rest = c.startsWith(start) ? c.slice(start.length) : c.startsWith(t.trigger) ? c.slice(t.trigger.length) : c
  return !rest.replace(/[\s,.;:]+/g, '')
}

// The pictures and clips a caption is written for: the kept stills and clips that have a file.
export function captionItems(t, { itemIds = null, only = 'missing' } = {}) {
  const items = [
    ...t.stills.filter((s) => s.file && (s.pick != null || s.source === 'upload')).map((s) => ({ kind: 'still', item: s })),
    ...t.clips.filter((c) => c.file && c.keep !== false).map((c) => ({ kind: 'clip', item: c }))
  ]
  if (itemIds) return items.filter((x) => itemIds.includes(x.item.id))
  return only === 'all' ? items : items.filter((x) => needsCaption(x.item, t))
}

// Writes one caption: frames from the file, the local writer's answer, tidied. file: a path on this PC.
// writer: { name, vision } (localWriterModel); chat: localChat; frames(file) -> base64 JPEGs.
export async function writeCaption({ file, t, writer, chat, frames, signal = null }) {
  if (!writer?.vision) throw Object.assign(new Error(`${writer?.name || 'The local writer'} can't see pictures, so it can't write captions. Choose a model that can see in Settings → Prompt writer, or write them yourself.`), { writer: true })
  const images = await frames(file)
  if (!images?.length) throw new Error(`No picture could be read from ${String(file).split(/[\\/]/).pop()}.`)
  const what = /\.(mp4|mov|webm|mkv|m4v)$/i.test(String(file)) || images.length > 1 ? `${images.length} frames from one video, in order.` : 'One picture.'
  const answer = await chat({
    model: writer.name,
    system: CAPTION_SYSTEM[t.kind === 'style' ? 'style' : 'character'],
    schema: CAPTION_SCHEMA,
    temperature: 0.2,
    ctx: 8192,
    maxTokens: 300,
    timeoutMs: 180000,
    signal,
    messages: [{ role: 'user', content: `${what} Write its caption.`, images }]
  })
  return tidyCaption(answer, t)
}

