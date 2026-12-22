// MAGI-2 (Sand AI) as a video engine for Create, on the person's Higgsfield API key (higgsfield.js). No ComfyUI and
// no GPU: each take is one request to Higgsfield, priced before it runs and confirmed in the window.
//
//   text       sand/magi-2/text-to-video        just the words
//              sand/magi-2/reference-to-video   ...when a character's pictures or a voice line come along
//   reference  sand/magi-2/reference-to-video   up to 10 pictures, 5 clips and 5 sounds
//   frames     sand/magi-2/image-to-video       a first frame, and optionally a last (no other references)
//
// Every take is 1080p, 4 to 30 seconds, at one of six shapes, with or without sound Higgsfield makes. Higgsfield's
// price (open.higgsfield.ai, 2026-11-24): USD 0.08 a second of requested video, sound included. MAGI-2 can't carry a
// clip on, so "Continue a video" isn't offered. A take is final as it is: there is no draft to finish.
//
// Prompts name references the way Create's Seedance shots do (@image1, @video1, @audio1, in the order they're
// attached), and a character's pictures get their job written in (bible.js seedanceRole).
import { seedanceRole, wordsFor } from './bible.js'
import { sizeOf, tagOf, withName } from './seedance.js'
import { providerTags } from './seedlint.js'

export const MAGI = 'magi2'
export const MAGI_LABEL = 'MAGI-2'
export const MAGI_MODES = ['text', 'reference', 'frames']
export const MAGI_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const MAGI_SECONDS = { min: 4, max: 30 }
export const MAGI_LIMITS = { picture: 10, video: 5, audio: 5 }
// each reference clip or sound is 2 to 30 seconds, and each kind adds up to 30 seconds at most
export const MAGI_REF_SECONDS = { min: 2, max: 30, total: 30 }
export const MAGI_USD_PER_SECOND = 0.08
// on the person's Higgsfield plan (higgsfieldcli.js): plan credits, read from the CLI before a run starts
export const MAGI_CREDITS_PER_SECOND = 2.5
// who pays: 'plan' (Higgsfield's CLI, signed in, plan credits), 'key' (a Higgsfield API key, dollars) or 'comfy'
// (the person's Comfy.org credits, through ComfyUI's MAGI-2 partner nodes: magiGraph)
export const MAGI_PAYERS = ['plan', 'key', 'comfy']
// ComfyUI's MAGI-2 partner nodes (comfy_api_nodes/nodes_magi.py) and their price per second of video (2026-11-29)
export const MAGI_NODES = { text: 'Magi2TextToVideoApi', frames: 'Magi2ImageToVideoApi', reference: 'Magi2ReferenceToVideoApi' }
export const MAGI_COMFY_USD_PER_SECOND = 0.1144
export const MAGI_TAKES = { min: 1, max: 3 }
export const ENDPOINTS = { text: 'sand/magi-2/text-to-video', frames: 'sand/magi-2/image-to-video', reference: 'sand/magi-2/reference-to-video' }
const PROMPT_MAX = 15000

const cents = (usd) => Math.round(usd * 100) / 100
export const magiPrice = (seconds, takes = 1) => cents(MAGI_USD_PER_SECOND * Math.round(seconds) * takes)
export const magiCredits = (seconds, takes = 1) => Math.round(MAGI_CREDITS_PER_SECOND * Math.round(seconds) * takes * 100) / 100

// request: Create's form, as studio.js passes it (media as { kind, file }, voiceLine a file or null).
// own: the character's pictures from their bible, face first ({ file, role }); face: their face picture when there
// are none. durations: seconds of each video and sound reference, by file (from ffprobe), when known.
export function planMagi(request, characters = [], { face = null, pictures: own = null, durations = {} } = {}) {
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 1, seed: 4242, media: [], voiceLine: null, audio: true, ...request }
  r.payer = MAGI_PAYERS.includes(r.payer) ? r.payer : 'key'
  const errors = []
  if (r.mode === 'continue') errors.push("MAGI-2 can't carry a video on. Use H3 or Seedance for Continue a video.")
  else if (!MAGI_MODES.includes(r.mode)) errors.push(`Unknown mode "${r.mode}".`)
  if (!MAGI_RATIOS.includes(r.aspect)) errors.push(`MAGI-2 makes ${MAGI_RATIOS.join(', ')}.`)
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= MAGI_SECONDS.min && seconds <= MAGI_SECONDS.max)) errors.push(`MAGI-2 makes ${MAGI_SECONDS.min} to ${MAGI_SECONDS.max} seconds.`)
  if (!r.prompt?.trim() && (r.mode !== 'frames' || r.payer === 'comfy')) errors.push(r.mode === 'frames' ? 'MAGI-2 on Comfy credits needs a few words, even from a first frame.' : 'A prompt is required.')
  const character = r.character === 'none' || !r.character ? null : characters.find((c) => c.id === r.character)
  if (r.character && r.character !== 'none' && !character) errors.push(`Unknown character "${r.character}".`)

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const videos = r.media.filter((m) => m.kind === 'video').map((m) => m.file || m.path)
  const audios = r.media.filter((m) => m.kind === 'audio').map((m) => m.file || m.path)
  const notes = []
  // a character comes in as their pictures (face, three-quarter, full body...), after the person's own pictures
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && r.mode !== 'frames') {
    for (const p of theirs) {
      if (pictures.length >= MAGI_LIMITS.picture) break
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
  } else if (character && r.mode !== 'frames') notes.push(`${character.name} has no pictures, so MAGI-2 only reads ${wordsFor(character) ? 'their description' : 'the name'}.`)
  else if (character) notes.push('First / last frame takes no other pictures, so the character is only named.')
  if (r.voiceLine && r.mode !== 'frames') audios.push(r.voiceLine)
  else if (r.voiceLine) notes.push('First / last frame takes no sound, so the voice line is left out.')

  if (r.mode === 'frames' && (pictures.length < 1 || pictures.length > 2)) errors.push('First / last frame needs 1 picture (the first frame) or 2 (first and last).')
  if (r.mode === 'frames' && (videos.length || audios.length)) errors.push('First / last frame takes pictures only.')
  if (r.mode === 'reference' && !pictures.length && !videos.length && !audios.length) errors.push('References needs at least one picture, clip or sound (or a character with pictures).')
  for (const [kind, list] of [['picture', pictures], ['video', videos], ['audio', audios]]) if (list.length > MAGI_LIMITS[kind]) errors.push(`MAGI-2 takes at most ${MAGI_LIMITS[kind]} ${kind === 'audio' ? 'sound' : kind}s.`)
  for (const [kind, list] of [['clip', videos], ['sound', audios]]) {
    const known = list.map((f) => durations[f]).filter((d) => Number.isFinite(d))
    if (known.some((d) => d < MAGI_REF_SECONDS.min - 0.05 || d > MAGI_REF_SECONDS.max + 0.05)) errors.push(`Each reference ${kind} must be ${MAGI_REF_SECONDS.min} to ${MAGI_REF_SECONDS.max} seconds long.`)
    else if (known.reduce((a, b) => a + b, 0) > MAGI_REF_SECONDS.total + 0.05) errors.push(`The reference ${kind}s add up to more than ${MAGI_REF_SECONDS.total} seconds.`)
  }
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })

  // their pictures, their look in words and the voice line get their job written in when the prompt doesn't say it
  const who = character?.name?.split(/\s+/)[0] || 'The person'
  const roles = []
  for (const t of charTags) if (!r.prompt.includes(t.tag)) roles.push(seedanceRole(t.tag, t.role, who))
  const words = character ? wordsFor(character) : ''
  if (words && !r.prompt.includes(words)) roles.push(words)
  const voiceTag = r.voiceLine && r.mode !== 'frames' ? tagOf('audio', audios.length) : null
  if (voiceTag && !r.prompt.includes(voiceTag)) roles.push(`${voiceTag} is ${who}'s voice: ${who} says exactly these words, in this voice.`)
  const prompt = ((roles.length ? `${roles.join('\n')}\n\n` : '') + withName(r.prompt, character)).trim()
  if (prompt.length > PROMPT_MAX) throw new Error(`MAGI-2 takes a prompt of at most ${PROMPT_MAX} characters.`)

  const route = r.mode === 'frames' ? 'frames' : r.mode === 'reference' || pictures.length || videos.length || audios.length ? 'reference' : 'text'
  const previews = Math.min(MAGI_TAKES.max, Math.max(MAGI_TAKES.min, Math.round(Number(r.previews) || 1)))
  const seed = Number.isInteger(Number(r.seed)) ? Number(r.seed) : 4242
  const usd = magiPrice(seconds, previews)
  return {
    engine: MAGI,
    request: { ...r, seconds, prompt, character: r.character || 'none', previews, seed },
    endpoint: ENDPOINTS[route],
    route,
    refs: { pictures, videos, audios, faceTag: charTags[0]?.tag || null, characterTags: charTags.map((t) => t.tag) },
    notes,
    cost: { usd, perTake: magiPrice(seconds, 1), credits: magiCredits(seconds, previews), perTakeCredits: magiCredits(seconds, 1) },
    resolved: {
      ...sizeOf(1080, r.aspect),
      seconds,
      fps: 24,
      previews,
      model: MAGI_LABEL,
      seeds: Array.from({ length: previews }, (_, i) => (seed + i * 1000) % 4294967296),
      engine: MAGI
    }
  }
}

// The JSON body for take n (1-based). urls: the public addresses of the plan's references, in its order:
// { pictures, videos, audios } (higgsfield.js upload).
export function magiInput(plan, n = 1, urls = { pictures: [], videos: [], audios: [] }) {
  const { request: q, resolved } = plan
  const base = { duration: resolved.seconds, resolution: '1080p', aspect_ratio: q.aspect, generate_audio: q.audio !== false, seed: resolved.seeds[n - 1] }
  if (q.prompt) base.prompt = providerTags(q.prompt, 'at')
  if (plan.route === 'frames') return { ...base, image_url: urls.pictures[0], ...(urls.pictures[1] ? { end_image_url: urls.pictures[1] } : {}) }
  if (plan.route === 'reference') return { ...base, ...(urls.pictures?.length ? { image_urls: urls.pictures } : {}), ...(urls.videos?.length ? { video_urls: urls.videos } : {}), ...(urls.audios?.length ? { audio_urls: urls.audios } : {}) }
  return base
}

// The same take for Higgsfield's CLI (the plan route): --name value params, local files for media (the CLI uploads
// them), repeated flags for several references.
export function magiCliParams(plan, n = 1) {
  const { request: q, resolved, refs } = plan
  const a = ['--prompt', providerTags(q.prompt, 'at') || ' ', '--duration', String(resolved.seconds), '--aspect-ratio', q.aspect, '--resolution', '1080p', '--generate-audio', q.audio !== false ? 'true' : 'false', '--seed', String(resolved.seeds[n - 1])]
  if (plan.route === 'frames') {
    a.push('--start-image', refs.pictures[0])
    if (refs.pictures[1]) a.push('--end-image', refs.pictures[1])
  } else if (plan.route === 'reference') {
    for (const f of refs.pictures) a.push('--image-references', f)
    for (const f of refs.videos) a.push('--video-references', f)
    for (const f of refs.audios) a.push('--audio-references', f)
  }
  return a
}

// The same takes as a ComfyUI graph, for the person's Comfy.org credits: one MAGI-2 partner node per take, each with
// its own SaveVideo (save<n>, read back by seedance.js takesFrom). staged: the names ComfyUI knows the references by
// (in its input folder), in the plan's order: { pictures, videos, audios }. info: /object_info for the classes used;
// fill: nodeschema.js fillDefaults. References are named @image1, @video1, @audio1 in the prompt, in this order.
export function magiGraph(plan, staged, info, name, fill = (def, inputs) => inputs) {
  const { request: q, resolved } = plan
  const cls = MAGI_NODES[plan.route]
  const g = {}
  const ids = { pictures: [], videos: [], audios: [] }
  staged.pictures.forEach((f, i) => ((g[`img${i + 1}`] = { class_type: 'LoadImage', inputs: { image: f }, _meta: { title: `@image${i + 1}` } }), ids.pictures.push(`img${i + 1}`)))
  staged.videos.forEach((f, i) => ((g[`vid${i + 1}`] = { class_type: 'LoadVideo', inputs: { file: f }, _meta: { title: `@video${i + 1}` } }), ids.videos.push(`vid${i + 1}`)))
  staged.audios.forEach((f, i) => ((g[`aud${i + 1}`] = { class_type: 'LoadAudio', inputs: { audio: f }, _meta: { title: `@audio${i + 1}` } }), ids.audios.push(`aud${i + 1}`)))
  for (let k = 1; k <= resolved.previews; k++) {
    const inputs = { prompt: providerTags(q.prompt, 'at'), duration: resolved.seconds, aspect_ratio: q.aspect, resolution: '1080p', generate_audio: q.audio !== false, seed: resolved.seeds[k - 1] % 4294967296 }
    if (plan.route === 'frames') {
      inputs.first_frame = [ids.pictures[0], 0]
      if (ids.pictures[1]) inputs.last_frame = [ids.pictures[1], 0]
    }
    if (plan.route === 'reference') {
      ids.pictures.forEach((id, i) => (inputs[`reference_images.image_${i + 1}`] = [id, 0]))
      ids.videos.forEach((id, i) => (inputs[`reference_videos.video_${i + 1}`] = [id, 0]))
      ids.audios.forEach((id, i) => (inputs[`reference_audios.audio_${i + 1}`] = [id, 0]))
    }
    g[`take${k}`] = { class_type: cls, inputs: info?.[cls] ? fill(info[cls], inputs) : inputs, _meta: { title: `${MAGI_LABEL} take ${k}` } }
    const save = { video: [`take${k}`, 0], filename_prefix: `IV Studio/magi2/${name}_take${k}`, format: 'mp4', 'format.codec': 'h264' }
    g[`save${k}`] = { class_type: 'SaveVideo', inputs: info?.SaveVideo ? fill(info.SaveVideo, save) : save, _meta: { title: 'save' } }
  }
  return g
}

// What Create shows and the window confirms: the same shape as pricing.js's ComfyUI prices, with the provider named.
export function magiQuote(plan) {
  const { previews, seconds } = plan.resolved
  if (plan.request.payer === 'plan') {
    const credits = plan.cost.credits
    const words = `${credits % 1 ? credits.toFixed(1) : credits} credits`
    return { paid: true, provider: 'higgsfield-plan', credits, min: 0, max: 0, label: `${words} on your Higgsfield plan`, nodes: [{ title: `MAGI-2 · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`, credits }], unknown: [] }
  }
  const usd = plan.cost.usd
  return {
    paid: true,
    provider: 'higgsfield',
    min: usd,
    max: usd,
    label: `$${usd.toFixed(2)} on your Higgsfield key`,
    nodes: [{ title: `MAGI-2 · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`, min: usd, max: usd }],
    unknown: []
  }
}

// Higgsfield's request states, as an IV Studio job sees them.
export function jobStatusOf(takes) {
  const s = takes.map((t) => t.status)
  if (s.every((x) => ['completed', 'failed', 'nsfw', 'cancelled'].includes(x))) return s.includes('completed') ? 'success' : s.every((x) => x === 'cancelled') ? 'cancelled' : 'error'
  return s.some((x) => x === 'in_progress' || x === 'completed') ? 'running' : 'queued'
}
export function takeError(t, label = MAGI_LABEL) {
  if (t.status === 'nsfw') return `Take ${t.candidate}: Higgsfield's moderation stopped it (no charge).`
  if (t.status === 'failed') return `Take ${t.candidate}: ${label} failed${t.error ? ` (${String(t.error).slice(0, 300)})` : ''} (no charge).`
  if (t.status === 'cancelled') return `Take ${t.candidate}: cancelled.`
  return null
}
