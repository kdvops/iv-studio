// Kling 4.5 Preview (Kling, 2026-12) as a video engine for Create, beside MAGI-2, Seedance 2.5 and HappyWan. No GPU
// here: every take is made online, priced before it runs and confirmed in the window, on one of the person's own
// providers:
//
//   plan   Higgsfield's CLI on their Higgsfield plan (higgsfieldcli.js), job type kling_4_5_preview, plan credits
//   fal    their fal.ai key (fal.js): kling/v4.5-preview/text-to-video, image-to-video and draft-to-video
//
// Kling 4.5 has two qualities, and that is how Matthew wants to use it (2026-12-17: "use the draft for hunting takes
// and then pick the one"): cheap 480p drafts to hunt with, then the picked draft finished at 1080p by its draft id
// (Higgsfield: draft_job_id; fal: draft_id, kept 14 days). A take can also go straight to 1080p, or a draft can be kept
// as it is (free). No ComfyUI route: no Kling 4.5 partner node was found (2026-12-17). Higgsfield's API docs don't
// list it either, so there is no Higgsfield API-key route.
//
//   text       just the words (on the plan a character's pictures make it a references take)
//   reference  up to 6 pictures, named <<<image_1>>> ... in the prompt (Higgsfield only: fal has no reference input)
//   frames     a first frame, and optionally a last (no other references)
//
// 3 to 45 seconds, seven shapes (auto included). No seed and no sound switch on either provider. Higgsfield also takes
// a prompt mode, director or precision (left to Kling unless picked), and one take per job (batch_size is 1 only).
//
// Prompts name references the way Create's other online models do (@image1 in attach order). Kling's own form is
// <<<image_1>>> on Higgsfield (its catalog: "names the N-th image as <<<image_N>>>, counted from 1"); fal's frames
// endpoint calls the frames @image_1 and @image_2. klingPrompt writes them that way before a take goes out.
import { seedanceRole, wordsFor } from './bible.js'
import { sizeOf, tagOf, withName } from './seedance.js'

export const KLING = 'kling45'
export const KLING_LABEL = 'Kling 4.5'
export const KLING_MODES = ['text', 'reference', 'frames']
export const KLING_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const KLING_SECONDS = { min: 3, max: 45 }
export const KLING_PICTURES = 6
// 'draft': a 480p draft to hunt with (finished later at 1080p); '1080p': a final straight away
export const KLING_TIERS = ['draft', '1080p']
export const KLING_TAKES = { min: 1, max: 3 }
export const KLING_PROMPT_MODES = ['director', 'precision']
export const KLING_PAYERS = ['plan', 'fal']
const PROMPT_MAX = 22000

// Prices a second of video (2026-12-17). The plan route always asks Higgsfield's CLI before it starts; these are what
// Create shows until it answers.
// Higgsfield plan, `higgsfield generate cost kling_4_5_preview`: a 480p draft 1 credit a second, 1080p 2.5. Finishing a
// draft at 1080p is priced by the CLI from the real draft only ("finalization uses the original draft parameters"),
// so it is never guessed: until a real draft is quoted, KLING_FINAL_CREDITS_PER_SECOND is only the "about" figure.
export const KLING_CREDITS_PER_SECOND = { draft: 1, '1080p': 2.5 }
export const KLING_FINAL_CREDITS_PER_SECOND = 2.5
// fal.ai's list price (each endpoint's llms.txt): $0.049 a second at 480p, $0.197 at 1080p, draft to 1080p $0.197
export const KLING_FAL_USD_PER_SECOND = { draft: 0.049, '1080p': 0.197 }
export const KLING_FAL_FINAL_USD_PER_SECOND = 0.197

export const KLING_HF = 'kling_4_5_preview'
// Higgsfield's only listed value for draft_upscale_model (hf model get, 2026-12-17). What it changes isn't documented,
// so IV Studio sends it only when asked to (klingFinalCliParams upscale: true).
export const KLING_HF_UPSCALE_MODEL = 'kling_4_5_preview'
export const KLING_FAL = { text: 'kling/v4.5-preview/text-to-video', frames: 'kling/v4.5-preview/image-to-video', final: 'kling/v4.5-preview/draft-to-video' }

const cents = (usd) => Math.round(usd * 1000) / 1000
const hundredths = (n) => Math.round(n * 100) / 100
const money = (usd) => Math.round(usd * 100) / 100

// @image1 -> <<<image_1>>> (Higgsfield) or @image_1 (fal's frames endpoint). Only pictures: Kling takes no clips or sounds.
export function klingPrompt(prompt, payer = 'plan') {
  return String(prompt || '').replace(/@image_?(\d+)\b/gi, (_, d) => (payer === 'fal' ? `@image_${d}` : `<<<image_${d}>>>`))
}

// request: Create's form, as studio.js passes it (media as { kind, file }). tier: 'draft' or '1080p'. own: the
// character's pictures from their bible, face first ({ file, role }); face: their face picture when there are none.
export function planKling(request, characters = [], { face = null, pictures: own = null } = {}) {
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 1, seed: 4242, media: [], voiceLine: null, tier: 'draft', promptMode: null, ...request }
  r.payer = KLING_PAYERS.includes(r.payer) ? r.payer : 'plan'
  const errors = []
  if (request.payer === 'key') errors.push('Higgsfield’s API doesn’t offer Kling 4.5 yet. Use your Higgsfield plan or your fal.ai key.')
  if (request.payer === 'comfy') errors.push('Kling 4.5 isn’t on Comfy credits yet. Use your Higgsfield plan or your fal.ai key.')
  if (r.mode === 'continue') errors.push('Kling 4.5 can’t carry a clip on. Use H3 or Seedance for Continue a video.')
  else if (!KLING_MODES.includes(r.mode)) errors.push(`Unknown mode "${r.mode}".`)
  if (!KLING_TIERS.includes(r.tier)) errors.push('Kling 4.5 makes 480p drafts or 1080p takes.')
  if (!KLING_RATIOS.includes(r.aspect)) errors.push(`Kling 4.5 makes ${KLING_RATIOS.join(', ')}.`)
  if (r.promptMode && !KLING_PROMPT_MODES.includes(r.promptMode)) errors.push('The prompt mode is director or precision.')
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= KLING_SECONDS.min && seconds <= KLING_SECONDS.max)) errors.push(`Kling 4.5 makes ${KLING_SECONDS.min} to ${KLING_SECONDS.max} seconds.`)
  if (!r.prompt?.trim()) errors.push('A prompt is required.')
  const character = r.character === 'none' || !r.character ? null : characters.find((c) => c.id === r.character)
  if (r.character && r.character !== 'none' && !character) errors.push(`Unknown character "${r.character}".`)
  const fal = r.payer === 'fal'

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const others = r.media.filter((m) => m.kind !== 'picture')
  const notes = []
  if (others.length) errors.push('Kling 4.5 takes pictures only, no clips or sounds.')
  if (r.voiceLine) notes.push('Kling 4.5 takes no sound, so the voice line is left out.')
  if (fal && r.mode === 'reference') errors.push('On fal.ai Kling 4.5 starts from words or a first / last frame. References run on your Higgsfield plan.')
  if (fal && r.promptMode) notes.push('The prompt mode is a Higgsfield setting; fal.ai leaves it to Kling.')
  // a character comes in as their pictures on the plan, exactly as the other online models take them
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && r.mode !== 'frames' && !fal) {
    for (const p of theirs) {
      if (pictures.length >= KLING_PICTURES) break
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
  } else if (character && r.mode !== 'frames') notes.push(`${character.name} ${fal ? 'can’t come along as pictures on fal.ai' : 'has no pictures'}, so Kling 4.5 only reads ${wordsFor(character) ? 'their description' : 'the name'}.`)
  else if (character) notes.push('First / last frame takes no other pictures, so the character is only named.')

  if (r.mode === 'frames' && (pictures.length < 1 || pictures.length > 2)) errors.push('First / last frame needs 1 picture (the first frame) or 2 (first and last).')
  if (r.mode === 'reference' && !pictures.length) errors.push('References needs at least one picture (or a character with pictures).')
  if (r.mode !== 'frames' && pictures.length > KLING_PICTURES) errors.push(`Kling 4.5 takes at most ${KLING_PICTURES} reference pictures.`)
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })

  const who = character?.name?.split(/\s+/)[0] || 'The person'
  const roles = []
  for (const t of charTags) if (!r.prompt.includes(t.tag)) roles.push(seedanceRole(t.tag, t.role, who))
  const words = character ? wordsFor(character) : ''
  if (words && !r.prompt.includes(words)) roles.push(words)
  const prompt = ((roles.length ? `${roles.join('\n')}\n\n` : '') + withName(r.prompt, character)).trim()
  if (prompt.length > PROMPT_MAX) throw new Error(`Kling 4.5 takes a prompt of at most ${PROMPT_MAX} characters.`)

  const route = r.mode === 'frames' ? 'frames' : pictures.length ? 'reference' : 'text'
  const previews = Math.min(KLING_TAKES.max, Math.max(KLING_TAKES.min, Math.round(Number(r.previews) || 1)))
  const seed = Number.isInteger(Number(r.seed)) ? Number(r.seed) : 4242
  const draft = r.tier === 'draft'
  return {
    engine: KLING,
    request: { ...r, seconds, prompt, character: r.character || 'none', previews, seed, promptMode: fal ? null : r.promptMode || null },
    route,
    refs: { pictures, videos: [], audios: [], faceTag: charTags[0]?.tag || null, characterTags: charTags.map((t) => t.tag) },
    notes,
    cost: klingCost(r.tier, seconds, previews),
    resolved: {
      ...sizeOf(draft ? 480 : 1080, r.aspect),
      seconds,
      fps: 24,
      previews,
      tier: r.tier,
      draft,
      model: draft ? `${KLING_LABEL} draft 480p` : `${KLING_LABEL} 1080p`,
      // Kling takes no seed; these only number the takes, like HappyWan's
      seeds: Array.from({ length: previews }, (_, i) => (seed + i * 1000) % 2147483647),
      engine: KLING
    }
  }
}

// What the takes cost on the plan (credits) and on fal (dollars).
export function klingCost(tier, seconds, takes = 1) {
  const s = Math.round(seconds)
  const perTakeCredits = hundredths(KLING_CREDITS_PER_SECOND[tier] * s)
  const perTake = cents(KLING_FAL_USD_PER_SECOND[tier] * s)
  return { credits: hundredths(perTakeCredits * takes), perTakeCredits, usd: money(perTake * takes), perTake }
}
// Finishing one draft at 1080p: fal's list price; on the plan only an "about" until the CLI prices the real draft.
export const klingFinalUsd = (seconds) => money(KLING_FAL_FINAL_USD_PER_SECOND * Math.round(seconds))
export const klingFinalCreditsAbout = (seconds) => hundredths(KLING_FINAL_CREDITS_PER_SECOND * Math.round(seconds))

// One take for Higgsfield's CLI (the plan route): a draft asks for 480p and draft true, a final for 1080p. Local files
// for media (the CLI uploads them), repeated --image-references for several.
export function klingCliParams(plan) {
  const { request: q, resolved, refs } = plan
  const a = ['--prompt', klingPrompt(q.prompt, 'plan'), '--duration', String(resolved.seconds), '--resolution', resolved.draft ? '480p' : '1080p', '--draft', resolved.draft ? 'true' : 'false']
  if (q.promptMode) a.push('--prompt-mode', q.promptMode)
  if (plan.route === 'frames') {
    // the frame decides the shape (references can't go with start_image/end_image)
    a.push('--aspect-ratio', 'auto', '--start-image', refs.pictures[0])
    if (refs.pictures[1]) a.push('--end-image', refs.pictures[1])
  } else {
    a.push('--aspect-ratio', q.aspect)
    if (plan.route === 'reference') for (const f of refs.pictures) a.push('--image-references', f)
  }
  return a
}

// Finishing a completed draft at 1080p on the plan. Higgsfield refuses anything that changes the draft ("finalization
// uses the original draft parameters": no duration, no draft flag) and anything but 1080p ("requires 1080p and cannot
// be a draft"), so only the draft's id and 1080p go (checked with the CLI's free cost on 2026-12-17).
export function klingFinalCliParams(draftJobId, { upscale = false } = {}) {
  if (!draftJobId) throw new Error('That take has no draft id, so Kling 4.5 can’t finish it.')
  return ['--draft-job-id', String(draftJobId), '--resolution', '1080p', ...(upscale ? ['--draft-upscale-model', KLING_HF_UPSCALE_MODEL] : [])]
}

// The endpoint and input for one take on fal. urls: the frames' fal addresses, { pictures }.
export function klingFalInput(plan, urls = { pictures: [] }) {
  const { request: q, resolved } = plan
  const base = { prompt: klingPrompt(q.prompt, 'fal'), duration: resolved.seconds, resolution: resolved.draft ? '480p' : '1080p' }
  if (plan.route === 'frames') return { endpoint: KLING_FAL.frames, input: { ...base, start_image_url: urls.pictures[0], ...(urls.pictures[1] ? { end_image_url: urls.pictures[1] } : {}) } }
  if (plan.route === 'reference') throw new Error('On fal.ai Kling 4.5 starts from words or a first / last frame. References run on your Higgsfield plan.')
  return { endpoint: KLING_FAL.text, input: { ...base, aspect_ratio: q.aspect } }
}
// fal's draft to 1080p (the same fal account, within 14 days)
export const klingFalFinal = (draftId) => ({ endpoint: KLING_FAL.final, input: { draft_id: String(draftId) } })

// What Create shows and the window confirms (the same shape as the other online models' quotes). perTakeCredits:
// Higgsfield's own price for one take, when asked.
export function klingQuote(plan, { perTakeCredits = null } = {}) {
  const { previews, seconds, draft } = plan.resolved
  const title = `${KLING_LABEL} · ${draft ? 'draft 480p' : '1080p'} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`
  if (plan.request.payer === 'plan') {
    const per = Number.isFinite(perTakeCredits) ? perTakeCredits : plan.cost.perTakeCredits
    const credits = hundredths(per * previews)
    return { paid: true, provider: 'higgsfield-plan', model: KLING_LABEL, credits, perTake: per, min: 0, max: 0, label: `${credits} credits on your Higgsfield plan`, nodes: [{ title, credits }], unknown: [] }
  }
  const c = plan.cost
  return { paid: true, provider: 'fal', model: KLING_LABEL, min: c.usd, max: c.usd, perTake: c.perTake, label: `$${c.usd.toFixed(2)} on your fal.ai key`, nodes: [{ title, min: c.usd, max: c.usd }], unknown: [] }
}

// What finishing one draft at 1080p costs, for the confirm. credits: the CLI's own price for this draft (plan).
export function klingFinalQuote(source, { credits = null } = {}) {
  const { seconds } = source.plan.resolved
  const title = `${KLING_LABEL} · draft to 1080p · ${seconds} s`
  if ((source.plan.payer || source.plan.request?.payer) === 'fal') {
    const usd = klingFinalUsd(seconds)
    return { paid: true, provider: 'fal', model: KLING_LABEL, min: usd, max: usd, likelyUsd: usd, label: `$${usd.toFixed(2)} on your fal.ai key`, nodes: [{ title, min: usd, max: usd }], unknown: [] }
  }
  if (!Number.isFinite(credits)) throw new Error('Higgsfield’s CLI gave no price for finishing this draft.')
  return { paid: true, provider: 'higgsfield-plan', model: KLING_LABEL, credits: hundredths(credits), perTake: hundredths(credits), min: 0, max: 0, label: `${hundredths(credits)} credits on your Higgsfield plan`, nodes: [{ title, credits: hundredths(credits) }], unknown: [] }
}
