// "Write it for me" for pictures: a plain-words idea in, a prompt written the way the chosen picture model reads
// prompts out. Every model family has its own guide (resources/guides/images/<family>.md, distilled from the makers'
// own prompting guides; each names its sources), and every writer gets the whole guide: the local model in Ollama or
// on an OpenAI-compatible server, or the person's Claude, ChatGPT or Hermes (askWriter in filmcraft.js).
import fs from 'node:fs'
import path from 'node:path'
import { askWriter } from './filmcraft.js'
import { jpegOf } from './prompter.js'
import { noDashes } from './seedlint.js'
import { cardText } from './refcards.js'
import { referenceIdea, referenceLine } from './imagerefs.js'

// the families that get a guide (images.js IMAGE_FAMILIES, ChatGPT Images, fal.ai's models in fal.js and Nano Banana 3
// on the Higgsfield plan or Comfy credits in nanobanana3.js); the H3 still's guide is h3still.md. Models from one maker
// share its guide: both Nano Bananas read Google's, GPT Image on fal reads OpenAI's (with a note on what differs).
export const GUIDED = ['chatgpt', 'flux2', 'flux3', 'krea2', 'moss', 'qwen21', 'zimage', 'sdxl', 'h3image', 'h3', 'fal-nano-banana', 'fal-nano-banana-3', 'hf-nano-banana-3', 'comfy-nano-banana-3', 'fal-seedream', 'fal-flux3', 'fal-gpt-image', 'fal-ideogram']
const NANO_BANANA = ['fal-nano-banana', 'fal-nano-banana-3', 'hf-nano-banana-3', 'comfy-nano-banana-3']
const GUIDE_FILE = { h3: 'h3still', 'fal-seedream': 'seedream', 'fal-flux3': 'flux3pro', 'fal-gpt-image': 'chatgpt', 'fal-ideogram': 'ideogram', ...Object.fromEntries(NANO_BANANA.map((id) => [id, 'nanobanana'])) }
// what the shared guide gets wrong for this family
const FAMILY_NOTE = {
  'fal-gpt-image': 'This is GPT Image on fal.ai, paid on the person’s fal.ai key, not their ChatGPT plan. An edit here takes up to 16 pictures, the one to change first.',
  'fal-nano-banana': 'This is Nano Banana 2.1: an edit takes up to 10 pictures.'
}
// the families whose sampler uses a negative prompt (CFG above 1): the writer writes one only for these
export const NEGATIVE_FAMILIES = ['sdxl', 'moss']
const LABEL = { chatgpt: 'ChatGPT Images', flux2: 'FLUX.2 [klein]', flux3: 'Flux 3 Klein', krea2: 'Krea 2', moss: 'Moss', qwen21: 'Qwen Image 2.1', zimage: 'Z-Image Turbo', sdxl: 'SDXL', h3image: 'MiniMax H3 Image', h3: 'MiniMax H3 (a still frame)', 'fal-nano-banana': 'Nano Banana 2.1 (Google)', 'fal-nano-banana-3': 'Nano Banana 3 (Google)', 'hf-nano-banana-3': 'Nano Banana 3 (Google)', 'comfy-nano-banana-3': 'Nano Banana 3 (Google)', 'fal-seedream': 'Seedream 5.5 (ByteDance)', 'fal-flux3': 'FLUX 3 (Black Forest Labs)', 'fal-gpt-image': 'GPT Image 2.6 (OpenAI)', 'fal-ideogram': 'Ideogram 4.6' }
export const guideFile = (family) => `${GUIDE_FILE[family] || family}.md`

const guides = new Map()
export function loadImageGuide(resourcesDir, family) {
  if (!GUIDED.includes(family)) throw new Error(`There's no prompt guide for "${family}" yet.`)
  const file = path.join(resourcesDir, 'guides', 'images', guideFile(family))
  if (!guides.has(file)) {
    let text = ''
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      throw new Error(`IV Studio's prompt guide for ${LABEL[family]} is missing (${guideFile(family)}). Reinstall IV Studio.`)
    }
    // the sources line is for people, not the writer
    guides.set(file, text.replace(/^Source:[\s\S]*?(?=\n##|\n\n)/m, '').trim())
  }
  return guides.get(file)
}

// SDXL fine-tunes read different prompts: Pony wants its score tags, Illustrious and NoobAI want Danbooru tags.
export function sdxlStyle(model = '') {
  const m = String(model).toLowerCase()
  if (/pony/.test(m)) return 'pony'
  if (/illustrious|noobai|\bnoob/.test(m)) return 'illustrious'
  return 'plain'
}

// How the model names the reference pictures in an edit, so the writer uses the model's own words.
// (Qwen Image 2.1: <image1>, <image2> from two pictures up, per Qwen's own prompt enhancer; H3 Image: <Picture 1>;
// Nano Banana: "the first image", per Google's guide; Seedream: "Image 1", per BytePlus; FLUX and ChatGPT: "image 1".)
// One picture on Qwen, Krea 2, Nano Banana or Seedream gets no name at all: "the image".
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth']
export function refName(family, i) {
  if (family === 'h3image') return `<Picture ${i}>`
  if (family === 'qwen21') return `<image${i}>`
  if (NANO_BANANA.includes(family)) return `the ${ORDINAL[i - 1] || `number ${i}`} image`
  if (family === 'fal-seedream') return `Image ${i}`
  return `image ${i}`
}
export const untagged = (family, refs) => refs === 1 && ['qwen21', 'krea2', 'fal-seedream', ...NANO_BANANA].includes(family)

export function schemaFor(family) {
  const props = { prompt: { type: 'string', description: 'The whole prompt, ready to paste.' } }
  if (NEGATIVE_FAMILIES.includes(family)) props.negative = { type: 'string', description: 'The negative prompt for this picture.' }
  return { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false }
}

// { family, model, mode, aspect, refs: n, triggers: [], current, full guide } -> the writer's instructions
export function imageSystem({ family, model = '', mode = 'generate', aspect = '1:1', refs = 0, triggers = [], guide }) {
  const style = family === 'sdxl' ? sdxlStyle(model) : null
  const edit = mode === 'edit'
  const reference = mode === 'reference'
  const names = Array.from({ length: refs }, (_, i) => refName(family, i + 1))
  return [
    `You write prompts for ${LABEL[family]}${model ? ` (the checkpoint is ${String(model).split(/[\\/]/).pop()})` : ''}. Answer with JSON: ${NEGATIVE_FAMILIES.includes(family) ? '{ prompt, negative }' : '{ prompt }'}.`,
    `Follow this guide for ${LABEL[family]} exactly:\n\n${guide}`,
    FAMILY_NOTE[family] || '',
    style === 'pony' ? 'This checkpoint is a Pony Diffusion fine-tune: use the Pony conventions from the guide (its score tags first).' : style === 'illustrious' ? 'This checkpoint is an Illustrious or NoobAI fine-tune: use the Danbooru-tag conventions from the guide.' : style === 'plain' ? 'This checkpoint is a general SDXL model: use the plain SDXL conventions from the guide, not Pony or Danbooru tags.' : '',
    reference
      ? `This is a NEW picture made from ${refs === 1 ? 'one reference picture' : `${refs} reference pictures`}${untagged(family, refs) ? ': call it "the image", with no number or tag' : refs ? `, in this order: ${names.join(', ')}. Name the pictures exactly like that` : ''}. It is not an edit of the first picture: describe the finished new scene, and bring each reference in for what it is (a person, an object, a place or a look), named the model's way, for example "the woman from ${names[0] || 'image 1'} wearing the jacket from ${names[1] || 'image 2'}, in the room from ${names[2] || 'image 3'}, in the look of ${names[3] || 'image 4'}". Take from each picture only its part, never its framing, and never describe the shape of any reference.`
      : edit
        ? `This is an EDIT of ${refs === 1 ? 'one picture' : `${refs} pictures`}${untagged(family, refs) ? ': call it "the image", with no number or tag' : refs ? `, in this order: ${names.join(', ')}. Name the pictures exactly like that` : ''}. Write the instruction the way the guide says this model reads edits: what changes, and what stays.`
        : 'This is a NEW picture from words only.',
    `The picture's shape is ${aspect}; size, steps, seed and the shape itself are set outside the prompt: never write them, and never write settings, parameters or weights the guide doesn't use.`,
    triggers.length ? `LoRA trigger words, keep them exactly as written, at the very start of the prompt: ${triggers.join(', ')}.` : '',
    'Keep everything the person asked for: every subject, count, name, colour and any words to show. Add only what makes the picture clearer (framing, light, texture, medium); never invent new people, logos or story. Words printed in the picture are only the ones the person gave, exactly as given: never add slogans, opening hours, prices or taglines. Use commas and full stops, not dashes. Write in English unless the person asks for words in another language inside the picture. No markdown, no headings, no notes to the reader.'
  ]
    .filter(Boolean)
    .join('\n\n')
}

// Tidy what came back: no quotes round the whole thing, no "Prompt:" label, the trigger words kept at the start.
export function cleanImagePrompt(text, triggers = []) {
  let p = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  p = p.replace(/^```[a-z]*\s*|\s*```$/g, '').replace(/^(positive )?prompt\s*:\s*/i, '').trim()
  if (/^"[\s\S]*"$/.test(p) && !p.slice(1, -1).includes('"')) p = p.slice(1, -1).trim()
  const missing = triggers.filter((w) => w && !p.toLowerCase().includes(String(w).toLowerCase()))
  p = noDashes(p)
  if (missing.length) p = `${missing.join(', ')}, ${p}`
  return p
}

// The person's own word on each picture to edit (its card on Images, refcards.js), named the model's way.
export function cardLines(family, n, cards = []) {
  const lines = Array.from({ length: n }, (_, i) => {
    const said = cardText('picture', cards[i], 'picture')
    return said ? `${untagged(family, n) ? 'The image' : refName(family, i + 1)}: ${said}` : ''
  }).filter(Boolean)
  return lines.length ? `What each picture is, in the person's own words (follow them, and take from each picture only what is listed):\n${lines.join('\n')}` : ''
}

// Reference (imagerefs.js): what each reference is for, from its card, role and all, named the model's way.
export function referenceLines(family, n, cards = []) {
  const lines = Array.from({ length: n }, (_, i) => {
    const said = referenceLine(cards[i])
    return said ? `${untagged(family, n) ? 'The image' : refName(family, i + 1)}: ${said}` : ''
  }).filter(Boolean)
  return lines.length ? `What each reference is, in the person's own words (use each only for this, and bring every one in):\n${lines.join('\n')}` : ''
}

// request: { family, model, mode (generate | edit | reference), aspect, idea, current, refs: [files], cards: [card|null],
// triggers }. writer: { engine, model }. Reference with no idea: the idea comes from the cards (imagerefs.js).
// -> { prompt, negative? }
export async function writeImagePrompt({ writer, family, model = '', mode = 'generate', aspect = '1:1', idea, current = '', refs = [], cards = [], triggers = [], resourcesDir, cpu = false }) {
  const reference = mode === 'reference'
  if (reference && !String(idea || '').trim() && !String(current || '').trim()) idea = referenceIdea(cards)
  if (!String(idea || '').trim() && !String(current || '').trim()) throw new Error(reference ? 'Say what the new picture shows, or say on the cards who or what each picture is.' : 'Describe the picture first.')
  const guide = loadImageGuide(resourcesDir, family)
  const edit = mode === 'edit' || reference
  const files = edit ? refs.filter((f) => f && fs.existsSync(f)).slice(0, 6) : []
  const images = []
  for (const [i, f] of files.entries()) {
    try {
      images.push({ name: `picture-${i + 1}.jpg`, data: await jpegOf({ file: f }) })
    } catch {}
  }
  const system = imageSystem({ family, model, mode, aspect, refs: edit ? refs.length : 0, triggers, guide })
  const user = [
    String(idea || '').trim() ? `The idea: ${String(idea).trim()}` : '',
    String(current || '').trim() ? `${String(idea || '').trim() ? 'The prompt so far (keep what still fits the idea)' : 'Rewrite this prompt for this model, keeping what it shows'}: ${String(current).trim()}` : '',
    images.length ? `The ${images.length === 1 ? 'picture' : 'pictures'} ${reference ? 'to make it from' : 'to edit'} ${images.length === 1 ? 'is' : 'are'} attached${writer?.engine === 'claude' ? ' as image files in your working folder: open each with the Read tool' : ''}${untagged(family, refs.length) ? '' : `, in order (${images.map((_, i) => refName(family, i + 1)).join(', ')})`}. Look at them and write only what is true of them.` : '',
    reference ? referenceLines(family, refs.length, cards) : edit ? cardLines(family, refs.length, cards) : '',
    `Answer as JSON: ${NEGATIVE_FAMILIES.includes(family) ? '{ "prompt": "...", "negative": "..." }' : '{ "prompt": "..." }'}.`
  ]
    .filter(Boolean)
    .join('\n\n')
  const ask = (extra = '') => askWriter(writer, { system, user: user + extra, schema: schemaFor(family), cpu, temperature: 0.6, ctx: 16384, images })
  let out = await ask()
  let prompt = cleanImagePrompt(out?.prompt, triggers)
  if (!prompt) throw new Error('The writer gave no prompt back. Try again.')
  // one more try when an edit doesn't name its pictures the model's way (a small local writer left out <Picture 1>,
  // 2026-12-08); the second answer is kept only when it names more of them
  const unnamed = (p) => (edit && !untagged(family, refs.length) ? Array.from({ length: refs.length }, (_, i) => refName(family, i + 1)).filter((n) => !p.toLowerCase().includes(n.toLowerCase())) : [])
  const missing = unnamed(prompt)
  if (missing.length) {
    try {
      const next = await ask(`\n\nYour previous prompt:\n${prompt}\n\nName the pictures exactly as ${LABEL[family]} reads them: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing. Answer again.`)
      const again = cleanImagePrompt(next?.prompt, triggers)
      if (again && unnamed(again).length < missing.length) [out, prompt] = [next, again]
    } catch {}
    // H3 Image ties the edit to its picture only through <Picture 1>: with one picture, say it plainly when the
    // writer still hasn't (the local writer described the target and never named it, twice, 2026-12-08)
    if (family === 'h3image' && !reference && refs.length === 1 && unnamed(prompt).length) prompt = `The scene in <Picture 1> is <Subject 1>. ${prompt}`
  }
  return NEGATIVE_FAMILIES.includes(family) ? { prompt, negative: String(out?.negative || '').trim() } : { prompt }
}
