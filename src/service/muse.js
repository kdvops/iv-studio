// Muse Video 2.0 (Meta, 2026-12) as a video engine for Create, beside MAGI-2, Seedance 2.5, HappyWan and Kling 4.5. No
// GPU here: every take is made online, priced before it runs and confirmed in the window, on one of the person's own
// providers:
//
//   plan   Higgsfield's CLI on their Higgsfield plan (higgsfieldcli.js), job type muse_video_2_0, plan credits
//   fal    their fal.ai key (fal.js): meta/muse-video-2/text-to-video, reference-to-video, image-to-video and
//          continue-video
//
// Higgsfield's API docs don't list it, and no ComfyUI partner node was found (2026-12-17): no key or Comfy route.
//
//   text       just the words (a character's pictures or a voice line make it a references take)
//   reference  up to 20 pictures, 5 clips (plan only: each at least 4 s, 30 s in all) and 5 sounds
//   frames     a first frame (fal only: Higgsfield's Muse takes no start image; fal takes no last frame)
//   continue   one clip carried on (plan: mode video_extend; fal: continue-video). Only the new part comes back.
//
//   edit       one clip changed by the prompt, with pictures of who or what goes in (2026-12-18, for Replace → Swap
//              people, Matthew: "Muse 2 is really good at replacements"): plan mode video_edit, fal video-to-video.
//              Its sound comes from the clip. The take is as long as the clip (4 to 30 s); fal bills the clip's
//              seconds too, as it does for continue.
//
// Every take is 720p with sound Muse makes (no switch), 4 to 30 seconds, six shapes, no seed.
//
// Prompts name references the way Create's other online models do (@image1, @video1, @audio1 in attach order). fal's
// Muse pages write @Image1, @Video1, @Audio1; Higgsfield's catalog gives no form, so the same is sent there
// (seedlint.js providerTags 'at').
import { seedanceRole, wordsFor } from './bible.js'
import { sizeOf, tagOf, withName } from './seedance.js'
import { providerTags } from './seedlint.js'

export const MUSE = 'muse2'
export const MUSE_LABEL = 'Muse Video 2'
export const MUSE_MODES = ['text', 'reference', 'frames', 'continue', 'edit']
export const MUSE_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const MUSE_SECONDS = { min: 4, max: 30 }
export const MUSE_LIMITS = { picture: 20, video: 5, audio: 5 }
// reference clips: each at least 4 s, 30 s in all (Higgsfield's catalog); a clip to carry on, at least 4 s (fal uses
// its last 30 s)
export const MUSE_CLIP_SECONDS = { min: 4, total: 30 }
export const MUSE_TAKES = { min: 1, max: 3 }
export const MUSE_PAYERS = ['plan', 'fal']

// Prices (2026-12-17). Higgsfield plan, `higgsfield generate cost muse_video_2_0`: 1 credit a second (4, 10 and 30 for
// 4, 10 and 30 s); the plan route always asks the CLI again before it starts. fal's list price: $0.08 a second, and
// continue-video bills the clip's seconds too (up to its last 30).
export const MUSE_CREDITS_PER_SECOND = 1
export const MUSE_FAL_USD_PER_SECOND = 0.08

export const MUSE_HF = 'muse_video_2_0'
export const MUSE_FAL = { text: 'meta/muse-video-2/text-to-video', reference: 'meta/muse-video-2/reference-to-video', frames: 'meta/muse-video-2/image-to-video', continue: 'meta/muse-video-2/continue-video', edit: 'meta/muse-video-2/video-to-video' }

const hundredths = (n) => Math.round(n * 100) / 100

// request: Create's form, as studio.js passes it (media as { kind, file }, voiceLine a file or null). own: the
// character's pictures, face first; face: their face picture when there are none. durations: seconds of each clip and
// sound, by file (from ffprobe), when known.
export function planMuse(request, characters = [], { face = null, pictures: own = null, durations = {} } = {}) {
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 1, seed: 4242, media: [], voiceLine: null, ...request }
  r.payer = MUSE_PAYERS.includes(r.payer) ? r.payer : 'plan'
  const fal = r.payer === 'fal'
  const errors = []
  if (request.payer === 'key') errors.push('Higgsfield’s API doesn’t offer Muse Video 2 yet. Use your Higgsfield plan or your fal.ai key.')
  if (request.payer === 'comfy') errors.push('Muse Video 2 isn’t on Comfy credits yet. Use your Higgsfield plan or your fal.ai key.')
  if (!MUSE_MODES.includes(r.mode)) errors.push(`Unknown mode "${r.mode}".`)
  if (r.mode === 'frames' && !fal) errors.push('Muse Video 2 on the Higgsfield plan takes no first frame. Use References, or a fal.ai key for First frame.')
  if (!MUSE_RATIOS.includes(r.aspect)) errors.push(`Muse Video 2 makes ${MUSE_RATIOS.join(', ')}.`)
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= MUSE_SECONDS.min && seconds <= MUSE_SECONDS.max)) errors.push(`Muse Video 2 makes ${MUSE_SECONDS.min} to ${MUSE_SECONDS.max} seconds.`)
  if (!r.prompt?.trim()) errors.push('A prompt is required.')
  const character = r.character === 'none' || !r.character ? null : characters.find((c) => c.id === r.character)
  if (r.character && r.character !== 'none' && !character) errors.push(`Unknown character "${r.character}".`)

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const videos = r.media.filter((m) => m.kind === 'video').map((m) => m.file || m.path)
  const audios = r.media.filter((m) => m.kind === 'audio').map((m) => m.file || m.path)
  const notes = []
  // a character comes in as their pictures, except in a first frame or a carried-on clip
  const alone = r.mode === 'frames' || r.mode === 'continue'
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && !alone) {
    for (const p of theirs) {
      if (pictures.length >= MUSE_LIMITS.picture) break
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
  } else if (character && !alone) notes.push(`${character.name} has no pictures, so Muse Video 2 only reads ${wordsFor(character) ? 'their description' : 'the name'}.`)
  else if (character) notes.push(`${r.mode === 'frames' ? 'First frame' : 'Continue a video'} takes no other pictures, so the character is only named.`)
  if (r.voiceLine && !alone) audios.push(r.voiceLine)
  else if (r.voiceLine) notes.push(`${r.mode === 'frames' ? 'First frame' : 'Continue a video'} takes no sound, so the voice line is left out.`)

  if (r.mode === 'frames' && pictures.length !== 1) errors.push('First frame needs exactly 1 picture (Muse Video 2 takes no last frame).')
  if (r.mode === 'frames' && (videos.length || audios.length)) errors.push('First frame takes a picture only.')
  if (r.mode === 'continue' && (videos.length !== 1 || pictures.length || audios.length)) errors.push('Continue a video takes exactly one clip and nothing else.')
  if (r.mode === 'edit' && videos.length !== 1) errors.push('Edit a clip takes exactly one clip.')
  if (r.mode === 'edit' && audios.length) errors.push('Edit a clip keeps the clip’s own sound, so it takes no other sounds.')
  if (r.mode === 'reference' && !pictures.length && !videos.length && !audios.length) errors.push('References needs at least one picture, clip or sound (or a character with pictures).')
  if (r.mode === 'reference' && fal && videos.length) errors.push('On fal.ai Muse Video 2 takes pictures and sounds as references. Reference clips run on your Higgsfield plan.')
  if (r.mode !== 'continue' && r.mode !== 'edit') for (const [kind, list] of [['picture', pictures], ['video', videos], ['audio', audios]]) if (list.length > MUSE_LIMITS[kind]) errors.push(`Muse Video 2 takes at most ${MUSE_LIMITS[kind]} ${kind === 'audio' ? 'sound' : kind === 'video' ? 'clip' : kind}s.`)
  const known = videos.map((f) => durations[f]).filter((d) => Number.isFinite(d))
  if (known.some((d) => d < MUSE_CLIP_SECONDS.min - 0.05)) errors.push(`Each clip must be at least ${MUSE_CLIP_SECONDS.min} seconds long.`)
  else if (r.mode === 'edit' && known[0] > MUSE_CLIP_SECONDS.total + 0.05) errors.push(`Muse Video 2 edits clips up to ${MUSE_CLIP_SECONDS.total} seconds long; trim it first.`)
  else if (r.mode === 'reference' && known.reduce((a, b) => a + b, 0) > MUSE_CLIP_SECONDS.total + 0.05) errors.push(`The reference clips add up to more than ${MUSE_CLIP_SECONDS.total} seconds.`)
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })

  const who = character?.name?.split(/\s+/)[0] || 'The person'
  const roles = []
  for (const t of charTags) if (!r.prompt.includes(t.tag)) roles.push(seedanceRole(t.tag, t.role, who))
  const words = character ? wordsFor(character) : ''
  if (words && !r.prompt.includes(words)) roles.push(words)
  const voiceTag = r.voiceLine && !alone ? tagOf('audio', audios.length) : null
  if (voiceTag && !r.prompt.includes(voiceTag)) roles.push(`${voiceTag} is ${who}'s voice: ${who} says exactly these words, in this voice.`)
  const prompt = ((roles.length ? `${roles.join('\n')}\n\n` : '') + withName(r.prompt, character)).trim()

  const route = r.mode === 'frames' ? 'frames' : r.mode === 'continue' ? 'continue' : r.mode === 'edit' ? 'edit' : r.mode === 'reference' || pictures.length || videos.length || audios.length ? 'reference' : 'text'
  // Continue makes one take, as Seedance's does
  const previews = route === 'continue' || route === 'edit' ? 1 : Math.min(MUSE_TAKES.max, Math.max(MUSE_TAKES.min, Math.round(Number(r.previews) || 1)))
  const seed = Number.isInteger(Number(r.seed)) ? Number(r.seed) : 4242
  return {
    engine: MUSE,
    request: { ...r, seconds, prompt, character: r.character || 'none', previews, seed },
    route,
    refs: { pictures, videos, audios, faceTag: charTags[0]?.tag || null, characterTags: charTags.map((t) => t.tag) },
    notes,
    cost: museCost(seconds, previews),
    resolved: {
      ...sizeOf(720, r.aspect),
      seconds,
      fps: 24,
      previews,
      tier: '720p',
      model: `${MUSE_LABEL} 720p`,
      // Muse takes no seed; these only number the takes
      seeds: Array.from({ length: previews }, (_, i) => (seed + i * 1000) % 2147483647),
      engine: MUSE
    }
  }
}

// clipSeconds: the clip carried on (fal bills up to its last 30 s too)
export function museCost(seconds, takes = 1, clipSeconds = 0) {
  const s = Math.round(seconds)
  const perTakeCredits = hundredths(MUSE_CREDITS_PER_SECOND * s)
  const perTake = hundredths(MUSE_FAL_USD_PER_SECOND * (s + Math.min(MUSE_CLIP_SECONDS.total, clipSeconds || 0)))
  return { credits: hundredths(perTakeCredits * takes), perTakeCredits, usd: hundredths(perTake * takes), perTake }
}

// One take for Higgsfield's CLI (the plan route). No resolution, sound or seed flags: Higgsfield's Muse takes none.
export function museCliParams(plan) {
  const { request: q, resolved, refs } = plan
  const a = ['--prompt', providerTags(q.prompt, 'at'), '--duration', String(resolved.seconds), '--aspect-ratio', q.aspect]
  if (plan.route === 'continue') a.push('--mode', 'video_extend', '--video-references', refs.videos[0])
  else if (plan.route === 'edit') {
    a.push('--mode', 'video_edit', '--video-references', refs.videos[0])
    for (const f of refs.pictures) a.push('--image-references', f)
  } else if (plan.route === 'reference') {
    for (const f of refs.pictures) a.push('--image-references', f)
    for (const f of refs.videos) a.push('--video-references', f)
    for (const f of refs.audios) a.push('--audio-references', f)
  }
  return a
}

// The endpoint and input for one take on fal. urls: the references' fal addresses, { pictures, videos, audios }.
export function museFalInput(plan, urls = { pictures: [], videos: [], audios: [] }) {
  const { request: q, resolved } = plan
  const base = { prompt: providerTags(q.prompt, 'at'), duration: resolved.seconds, resolution: '720p' }
  if (plan.route === 'frames') return { endpoint: MUSE_FAL.frames, input: { ...base, image_url: urls.pictures[0] } }
  if (plan.route === 'continue') return { endpoint: MUSE_FAL.continue, input: { ...base, aspect_ratio: q.aspect, video_url: urls.videos[0] } }
  if (plan.route === 'edit') return { endpoint: MUSE_FAL.edit, input: { ...base, aspect_ratio: q.aspect, video_urls: [urls.videos[0]], ...(urls.pictures?.length ? { reference_image_urls: urls.pictures } : {}) } }
  if (plan.route === 'reference') {
    if (urls.videos?.length) throw new Error('On fal.ai Muse Video 2 takes pictures and sounds as references. Reference clips run on your Higgsfield plan.')
    const input = { ...base, aspect_ratio: q.aspect }
    if (urls.pictures?.length) input.reference_image_urls = urls.pictures
    if (urls.audios?.length) input.reference_audio_urls = urls.audios
    return { endpoint: MUSE_FAL.reference, input }
  }
  return { endpoint: MUSE_FAL.text, input: { ...base, aspect_ratio: q.aspect } }
}

// What Create shows and the window confirms. perTakeCredits: Higgsfield's own price for one take, when asked.
// clipSeconds: the clip carried on (fal bills it).
export function museQuote(plan, { perTakeCredits = null, clipSeconds = 0 } = {}) {
  const { previews, seconds } = plan.resolved
  const title = `${MUSE_LABEL} · 720p · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}${plan.route === 'continue' ? ', carrying a clip on' : plan.route === 'edit' ? ', editing a clip' : ''}`
  const clipped = plan.route === 'continue' || plan.route === 'edit'
  if (plan.request.payer === 'plan') {
    const per = Number.isFinite(perTakeCredits) ? perTakeCredits : plan.cost.perTakeCredits
    const credits = hundredths(per * previews)
    return { paid: true, provider: 'higgsfield-plan', model: MUSE_LABEL, credits, perTake: per, min: 0, max: 0, label: `${credits} credits on your Higgsfield plan`, nodes: [{ title, credits }], unknown: [] }
  }
  const unknownClip = clipped && !(clipSeconds > 0)
  // a clip whose length can't be read is counted at fal's 30 s cap, so the price agreed is never too low
  const c = museCost(seconds, previews, clipped ? (unknownClip ? MUSE_CLIP_SECONDS.total : clipSeconds) : 0)
  return { paid: true, provider: 'fal', model: MUSE_LABEL, min: c.usd, max: c.usd, perTake: c.perTake, about: unknownClip, label: `${unknownClip ? 'up to ' : ''}$${c.usd.toFixed(2)} on your fal.ai key`, nodes: [{ title, min: c.usd, max: c.usd }], unknown: [] }
}
