// HappyWan (Alibaba's Wan model after Wan 3.0, out 2026-12-07; Matthew calls it Happy WAN) as a video engine for
// Create and Film it, beside MAGI-2 and Seedance 2.5. No GPU here: every take is made online, priced before it runs
// and confirmed in the window, on one of the person's own providers:
//
//   plan   Higgsfield's CLI on their Higgsfield plan (higgsfieldcli.js), job type happy_wan, plan credits
//   fal    their fal.ai key (fal.js): alibaba/happy-wan/text-to-video, image-to-video, reference-to-video
//   comfy  their Comfy.org credits, through ComfyUI's HappyWan partner nodes (comfy_api_nodes/nodes_wan.py,
//          HappyWanReferenceToVideoApi and HappyWanImageToVideoApi, merged into ComfyUI on 2026-12-07)
//
// Higgsfield's API docs don't list HappyWan (2026-12-08), so there is no Higgsfield API-key route, as for Seedance.
//
//   text       just the words (a character's pictures or a voice line make it a references take)
//   reference  up to 50 pictures, 10 clips and 10 sounds (each clip and sound 2 to 45 s, 45 s in all per kind)
//   frames     a first frame, and optionally a last (no other references)
//
// 480p, 720p or 1080p, 2 to 45 seconds, six shapes, with or without sound. A take is final as it is: there is no draft
// to finish. HappyWan can also edit and carry a clip on; IV Studio doesn't offer those yet (no Continue here).
//
// Prompts name references the way Create's Seedance and MAGI-2 shots do (@image1, @video1, @audio1, in the order they're
// attached). Alibaba's own wording is "Image 1", "Video 1", "Audio 1" (fal: "Image 1 is the first URL"; ComfyUI's node
// rewrites @Image1 to it), so wanPrompt writes them that way before a take goes out.
import { seedanceRole, wordsFor } from './bible.js'
import { sizeOf, tagOf, withName } from './seedance.js'

export const HAPPYWAN = 'happywan'
export const HAPPYWAN_LABEL = 'HappyWan'
export const HAPPYWAN_MODES = ['text', 'reference', 'frames']
export const HAPPYWAN_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const HAPPYWAN_SECONDS = { min: 2, max: 45 }
export const HAPPYWAN_LIMITS = { picture: 50, video: 10, audio: 10 }
export const HAPPYWAN_REF_SECONDS = { min: 2, max: 45, total: 45 }
export const HAPPYWAN_TIERS = ['480p', '720p', '1080p']
export const HAPPYWAN_TAKES = { min: 1, max: 3 }
// who pays: the person's Higgsfield plan, their fal.ai key, or their Comfy.org credits
export const HAPPYWAN_PAYERS = ['plan', 'fal', 'comfy']
const SHORT = { '480p': 480, '720p': 720, '1080p': 1080 }
const PROMPT_MAX = 25000

// Prices a second of video, by quality (2026-12-08). A run is quoted from these first; the plan route asks Higgsfield's
// CLI again just before it starts, and the Comfy route is priced by ComfyUI's own node (pricing.js).
// Higgsfield plan: `higgsfield generate cost happy_wan` (7.5 / 13.75 / 26.25 credits for 5 s; sound doesn't change it).
export const HAPPYWAN_CREDITS_PER_SECOND = { '480p': 1.5, '720p': 2.75, '1080p': 5.25 }
// fal.ai's list price (its llms.txt for each endpoint): reference clips are billed too, at the take's rate a second.
// fal runs a launch offer (half price until 2026-12-14); IV Studio quotes the list price, so a run never costs more
// than agreed.
export const HAPPYWAN_FAL_USD_PER_SECOND = { '480p': 0.05, '720p': 0.1, '1080p': 0.2 }
// ComfyUI's price badge for the standard HappyWan model (nodes_wan.py), for Film it's "about" before ComfyUI prices it
export const HAPPYWAN_COMFY_USD_PER_SECOND = { '480p': 0.0715, '720p': 0.143, '1080p': 0.286 }

export const HAPPYWAN_HF = 'happy_wan'
export const HAPPYWAN_FAL = { text: 'alibaba/happy-wan/text-to-video', frames: 'alibaba/happy-wan/image-to-video', reference: 'alibaba/happy-wan/reference-to-video' }
// ComfyUI's partner nodes: words alone go through the reference node with nothing attached (its task "auto")
export const HAPPYWAN_NODES = { text: 'HappyWanReferenceToVideoApi', reference: 'HappyWanReferenceToVideoApi', frames: 'HappyWanImageToVideoApi' }
export const HAPPYWAN_COMFY_MODEL = 'happywan'

const cents = (usd) => Math.round(usd * 100) / 100
const tenths = (n) => Math.round(n * 100) / 100

// @image1 -> "Image 1" (Alibaba's own names for the references, numbered per kind in attach order)
export const wanPrompt = (prompt) => String(prompt || '').replace(/@(image|video|audio)(\d+)\b/gi, (_, k, d) => `${k[0].toUpperCase()}${k.slice(1).toLowerCase()} ${d}`)

// request: Create's form, as studio.js passes it (media as { kind, file }, voiceLine a file or null). tier: 480p,
// 720p or 1080p. own: the character's pictures from their bible, face first ({ file, role }); face: their face picture
// when there are none. durations: seconds of each video and sound reference, by file (from ffprobe), when known.
export function planHappyWan(request, characters = [], { face = null, pictures: own = null, durations = {} } = {}) {
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 1, seed: 4242, media: [], voiceLine: null, audio: true, tier: '720p', ...request }
  r.payer = HAPPYWAN_PAYERS.includes(r.payer) ? r.payer : 'plan'
  const errors = []
  if (request.payer === 'key') errors.push('Higgsfield’s API doesn’t offer HappyWan yet. Use your Higgsfield plan, your fal.ai key or your Comfy account.')
  if (r.mode === 'continue') errors.push('IV Studio doesn’t carry a clip on with HappyWan yet. Use H3 or Seedance for Continue a video.')
  else if (!HAPPYWAN_MODES.includes(r.mode)) errors.push(`Unknown mode "${r.mode}".`)
  if (!HAPPYWAN_TIERS.includes(r.tier)) errors.push(`HappyWan makes ${HAPPYWAN_TIERS.join(', ')}.`)
  if (!HAPPYWAN_RATIOS.includes(r.aspect)) errors.push(`HappyWan makes ${HAPPYWAN_RATIOS.join(', ')}.`)
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= HAPPYWAN_SECONDS.min && seconds <= HAPPYWAN_SECONDS.max)) errors.push(`HappyWan makes ${HAPPYWAN_SECONDS.min} to ${HAPPYWAN_SECONDS.max} seconds.`)
  if (!r.prompt?.trim()) errors.push('A prompt is required.')
  const character = r.character === 'none' || !r.character ? null : characters.find((c) => c.id === r.character)
  if (r.character && r.character !== 'none' && !character) errors.push(`Unknown character "${r.character}".`)

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const videos = r.media.filter((m) => m.kind === 'video').map((m) => m.file || m.path)
  const audios = r.media.filter((m) => m.kind === 'audio').map((m) => m.file || m.path)
  const notes = []
  // a character comes in as their pictures (face, three-quarter, full body...), after the person's own pictures,
  // exactly as Seedance 2.5 and MAGI-2 take them (providers.js: characters 'pictures')
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && r.mode !== 'frames') {
    for (const p of theirs) {
      if (pictures.length >= HAPPYWAN_LIMITS.picture) break
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
  } else if (character && r.mode !== 'frames') notes.push(`${character.name} has no pictures, so HappyWan only reads ${wordsFor(character) ? 'their description' : 'the name'}.`)
  else if (character) notes.push('First / last frame takes no other pictures, so the character is only named.')
  if (r.voiceLine && r.mode !== 'frames') audios.push(r.voiceLine)
  else if (r.voiceLine) notes.push('First / last frame takes no sound, so the voice line is left out.')

  if (r.mode === 'frames' && (pictures.length < 1 || pictures.length > 2)) errors.push('First / last frame needs 1 picture (the first frame) or 2 (first and last).')
  if (r.mode === 'frames' && (videos.length || audios.length)) errors.push('First / last frame takes pictures only.')
  if (r.mode === 'reference' && !pictures.length && !videos.length && !audios.length) errors.push('References needs at least one picture, clip or sound (or a character with pictures).')
  for (const [kind, list] of [['picture', pictures], ['video', videos], ['audio', audios]]) if (list.length > HAPPYWAN_LIMITS[kind]) errors.push(`HappyWan takes at most ${HAPPYWAN_LIMITS[kind]} ${kind === 'audio' ? 'sound' : kind}s.`)
  for (const [kind, list] of [['clip', videos], ['sound', audios]]) {
    const known = list.map((f) => durations[f]).filter((d) => Number.isFinite(d))
    if (known.some((d) => d < HAPPYWAN_REF_SECONDS.min - 0.05 || d > HAPPYWAN_REF_SECONDS.max + 0.05)) errors.push(`Each reference ${kind} must be ${HAPPYWAN_REF_SECONDS.min} to ${HAPPYWAN_REF_SECONDS.max} seconds long.`)
    else if (known.reduce((a, b) => a + b, 0) > HAPPYWAN_REF_SECONDS.total + 0.05) errors.push(`The reference ${kind}s add up to more than ${HAPPYWAN_REF_SECONDS.total} seconds.`)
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
  if (prompt.length > PROMPT_MAX) throw new Error(`HappyWan takes a prompt of at most ${PROMPT_MAX} characters.`)

  const route = r.mode === 'frames' ? 'frames' : r.mode === 'reference' || pictures.length || videos.length || audios.length ? 'reference' : 'text'
  const previews = Math.min(HAPPYWAN_TAKES.max, Math.max(HAPPYWAN_TAKES.min, Math.round(Number(r.previews) || 1)))
  const seed = Number.isInteger(Number(r.seed)) ? Number(r.seed) : 4242
  return {
    engine: HAPPYWAN,
    request: { ...r, seconds, prompt, character: r.character || 'none', previews, seed },
    route,
    refs: { pictures, videos, audios, faceTag: charTags[0]?.tag || null, characterTags: charTags.map((t) => t.tag) },
    notes,
    cost: happyWanCost(r.tier, seconds, previews),
    resolved: {
      ...sizeOf(SHORT[r.tier], r.aspect),
      seconds,
      fps: 24,
      previews,
      tier: r.tier,
      model: `${HAPPYWAN_LABEL} ${r.tier}`,
      seeds: Array.from({ length: previews }, (_, i) => (seed + i * 1000) % 2147483647),
      engine: HAPPYWAN
    }
  }
}

// What the takes cost on the plan (credits) and on fal (dollars, without reference clips); Comfy is priced by ComfyUI.
// refSeconds: the reference clips' seconds in all, which fal bills too.
export function happyWanCost(tier, seconds, takes = 1, refSeconds = 0) {
  const s = Math.round(seconds)
  const credits = tenths(HAPPYWAN_CREDITS_PER_SECOND[tier] * s)
  const usd = cents(HAPPYWAN_FAL_USD_PER_SECOND[tier] * (s + Math.min(HAPPYWAN_REF_SECONDS.total, refSeconds || 0)))
  return { credits: tenths(credits * takes), perTakeCredits: credits, usd: cents(usd * takes), perTake: usd }
}

// The same take for Higgsfield's CLI (the plan route): --name value params, local files for media (the CLI uploads
// them), repeated flags for several references. Higgsfield's HappyWan has no seed.
export function happyWanCliParams(plan) {
  const { request: q, resolved, refs } = plan
  const a = ['--prompt', wanPrompt(q.prompt), '--duration', String(resolved.seconds), '--resolution', q.tier, '--generate-audio', q.audio !== false ? 'true' : 'false']
  if (plan.route === 'frames') {
    // a frame decides the shape (Higgsfield: start_image/end_image can't be combined with references)
    a.push('--aspect-ratio', 'auto', '--start-image', refs.pictures[0])
    if (refs.pictures[1]) a.push('--end-image', refs.pictures[1])
  } else {
    a.push('--aspect-ratio', q.aspect)
    if (plan.route === 'reference') {
      for (const f of refs.pictures) a.push('--image-references', f)
      for (const f of refs.videos) a.push('--video-references', f)
      for (const f of refs.audios) a.push('--audio-references', f)
    }
  }
  return a
}

// The endpoint and input for one take on fal (the same for every take: fal's HappyWan has no seed). urls: the
// references' fal addresses, in the plan's order: { pictures, videos, audios }.
export function happyWanFalInput(plan, urls = { pictures: [], videos: [], audios: [] }) {
  const { request: q, resolved } = plan
  const base = { prompt: wanPrompt(q.prompt), resolution: q.tier, duration: resolved.seconds, audio: q.audio !== false }
  if (plan.route === 'frames') return { endpoint: HAPPYWAN_FAL.frames, input: { ...base, aspect_ratio: 'adaptive', start_image_url: urls.pictures[0], ...(urls.pictures[1] ? { end_image_url: urls.pictures[1] } : {}) } }
  if (plan.route === 'reference') {
    const input = { ...base, aspect_ratio: q.aspect }
    if (urls.pictures?.length) input.reference_image_urls = urls.pictures
    if (urls.videos?.length) input.reference_video_urls = urls.videos
    if (urls.audios?.length) input.reference_audio_urls = urls.audios
    return { endpoint: HAPPYWAN_FAL.reference, input }
  }
  return { endpoint: HAPPYWAN_FAL.text, input: { ...base, aspect_ratio: q.aspect } }
}

// The same takes as a ComfyUI graph, for the person's Comfy.org credits: one HappyWan partner node per take, each with
// its own SaveVideo (save<n>, read back by seedance.js takesFrom). staged: the names ComfyUI knows the references by
// (in its input folder), in the plan's order: { pictures, videos, audios }. info: /object_info for the classes used;
// fill: nodeschema.js fillDefaults.
export function happyWanGraph(plan, staged, info, name, fill = (def, inputs) => inputs) {
  const { request: q, resolved } = plan
  const cls = HAPPYWAN_NODES[plan.route]
  const g = {}
  const ids = { pictures: [], videos: [], audios: [] }
  staged.pictures.forEach((f, i) => ((g[`img${i + 1}`] = { class_type: 'LoadImage', inputs: { image: f }, _meta: { title: `Image ${i + 1}` } }), ids.pictures.push(`img${i + 1}`)))
  staged.videos.forEach((f, i) => ((g[`vid${i + 1}`] = { class_type: 'LoadVideo', inputs: { file: f }, _meta: { title: `Video ${i + 1}` } }), ids.videos.push(`vid${i + 1}`)))
  staged.audios.forEach((f, i) => ((g[`aud${i + 1}`] = { class_type: 'LoadAudio', inputs: { audio: f }, _meta: { title: `Audio ${i + 1}` } }), ids.audios.push(`aud${i + 1}`)))
  for (let k = 1; k <= resolved.previews; k++) {
    const inputs = {
      model: HAPPYWAN_COMFY_MODEL,
      'model.prompt': wanPrompt(q.prompt),
      'model.resolution': q.tier.toUpperCase(),
      'model.ratio': plan.route === 'frames' ? 'adaptive' : q.aspect,
      'model.duration': String(resolved.seconds),
      'model.audio': q.audio !== false,
      'model.seed': resolved.seeds[k - 1] % 2147483647,
      'model.watermark': false
    }
    if (plan.route === 'frames') {
      inputs['model.first_frame'] = [ids.pictures[0], 0]
      if (ids.pictures[1]) inputs['model.last_frame'] = [ids.pictures[1], 0]
    }
    if (plan.route === 'reference') {
      ids.pictures.forEach((id, i) => (inputs[`model.reference_images.image${i + 1}`] = [id, 0]))
      ids.videos.forEach((id, i) => (inputs[`model.reference_videos.video${i + 1}`] = [id, 0]))
      ids.audios.forEach((id, i) => (inputs[`model.reference_audios.audio${i + 1}`] = [id, 0]))
    }
    g[`take${k}`] = { class_type: cls, inputs: info?.[cls] ? fill(info[cls], inputs) : inputs, _meta: { title: `${HAPPYWAN_LABEL} take ${k}` } }
    const save = { video: [`take${k}`, 0], filename_prefix: `IV Studio/happywan/${name}_take${k}`, format: 'mp4', 'format.codec': 'h264' }
    g[`save${k}`] = { class_type: 'SaveVideo', inputs: info?.SaveVideo ? fill(info.SaveVideo, save) : save, _meta: { title: 'save' } }
  }
  return g
}

// ComfyUI's HappyWan price badge gives only a rate ("$0.143/second") once a reference clip is connected, since the
// clip's own seconds are billed too. Then the price is worked out here from the same rates: at least the take's own
// seconds, at most those plus the clips' (all 45 s when their length can't be read), for every take. The same shape
// as pricing.js's ComfyUI prices, so Create's Comfy confirm shows it.
export function happyWanComfyQuote(plan, refSeconds = 0) {
  const { previews, seconds, tier } = plan.resolved
  const rate = HAPPYWAN_COMFY_USD_PER_SECOND[tier]
  const clips = refSeconds > 0 ? Math.min(HAPPYWAN_REF_SECONDS.total, refSeconds) : HAPPYWAN_REF_SECONDS.total
  const min = cents(rate * seconds * previews)
  const max = cents(rate * (seconds + clips) * previews)
  const title = `${HAPPYWAN_LABEL} · ${tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}, plus reference clips`
  return { paid: true, model: HAPPYWAN_LABEL, min, max, about: true, rate, unknown: [], nodes: [{ title, min, max }], label: `up to $${max.toFixed(2)} on your Comfy credits (reference clips are billed by the second too)` }
}

// What Create shows and the window confirms on the plan and on fal (the same shape as pricing.js's ComfyUI prices,
// with the provider named). perTakeCredits: Higgsfield's own price for one take, when asked. refSeconds: reference
// clips' seconds (fal bills them).
export function happyWanQuote(plan, { perTakeCredits = null, refSeconds = 0 } = {}) {
  const { previews, seconds, tier } = plan.resolved
  const title = `${HAPPYWAN_LABEL} · ${tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`
  if (plan.request.payer === 'plan') {
    const per = Number.isFinite(perTakeCredits) ? perTakeCredits : plan.cost.perTakeCredits
    const credits = tenths(per * previews)
    return { paid: true, provider: 'higgsfield-plan', model: HAPPYWAN_LABEL, credits, perTake: per, min: 0, max: 0, label: `${String(credits)} credits on your Higgsfield plan`, nodes: [{ title, credits }], unknown: [] }
  }
  const c = happyWanCost(tier, seconds, previews, refSeconds)
  const about = plan.refs.videos.length > 0 && !refSeconds
  return { paid: true, provider: 'fal', model: HAPPYWAN_LABEL, min: c.usd, max: c.usd, perTake: c.perTake, about, label: `${about ? 'about ' : ''}$${c.usd.toFixed(2)} on your fal.ai key`, nodes: [{ title, min: c.usd, max: c.usd }], unknown: [] }
}
