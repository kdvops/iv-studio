import { isHarness } from './harness.js'
// IV Studio service: the one place both the studio window and the MCP server go through.
// Projects, jobs and characters live as JSON in the data folder, so either process can pick up the
// other's work. ComfyUI does the rendering; this records what was asked, what ran and what came out.
import { randomUUID } from 'node:crypto'
import { checkCover } from './covers.js'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { speaks } from './softmouth.js'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { AMD_LOST_JOB } from './amdcrash.js'
import { Comfy, h3Kind, keepFiles } from './comfy.js'
import { IvCloudComfy } from './ivcloud.js'
import { probe } from './media.js'
import { fitForUpload } from './uploadfit.js'
import { newPartArgs, newPartPath, newPartSeconds, newPartStart } from './contonly.js'
import { soundFix, soundFixArgs, soundFixPath } from './contsound.js'
import { buildPrompt, checkPrompt } from './graph.js'
import { applyPatch, fitsH3TextEncoder, fitsH3Vae, planFinish, planPreviews, skipsDlss } from './plan.js'
import { DEROPE_CHECKPOINT, DEROPE_CLASSES, DEROPE_ID, DEROPE_LICENCE, deropeReady } from './derope.js'
import { applyFinishSpeed, applySpeed, withEnhancer, withPreviewSize } from './speed.js'
import { adaptGraph, capabilities, LIVE_NODE, withLivePreview, withLivePreviewAll } from './remote.js'
import { Cast, resolveMentions, withCast } from './cast.js'
import { h3Cast, h3CastProblem } from './castloras.js'
import { faceOf, h3Request, needsMove, normalize, pictureId, seedancePictures } from './bible.js'
import { contextIrGraph, fromContextIr, writeHarness, writeLocal, writeStoryLocal } from './prompter.js'
import { cleanSequenceLoras, MAX_REF_PICTURES, QUIET_TAKE, renderOutGraph, retakeGraph, SAVES, SEQUENCE_DEFAULTS, takeGraph, takeKindOf, takeReferences, takeScript, validateSequence } from './sequence.js'
import { checkSetup, comboOptions, fileBase, markNotUsed, modelFileMap, whyUnreached } from './setup.js'
import { comfyPlace, hasGit, installPacks, missingPacks, packsNeedingRuntime, packsOutdated, packsUntracked } from './nodepacks.js'
import { checkUpdates, copySnapshot, installPackRemote, managerInfo, MANAGER_PACK, packFolders, readRecord, reenable, restart, undo, update, writeRecord } from './comfyupdate.js'
import { comfyUp, isDesktopLauncher, isLocalUrl } from './comfylauncher.js'
import { finalFrom, finalGraph, graphProblems, modelsIn, NODES as SEEDANCE_NODES, planSeedance, tiersIn, SEEDANCE, SEEDANCE_HF, seedanceHfModel, seedanceLabel, hfNotYet, seedanceCliParams, seedanceGraph, seedanceMentions, sizeOf, takesFrom, FINAL_FROM_DRAFT } from './seedance.js'
import { checkSpend, infoFor, priceGraph } from './pricing.js'
import { writeSeedance } from './seedwriter.js'
import { cardText, hasCard } from './refcards.js'
import { REFINE_DEFAULTS, refineGraph } from './h3refine.js'
import { explainFailure } from './failures.js'
import { runFamily } from './bulkrules.js'
import { FACE_DETECTOR, FACE_NODES, FACE_STRENGTHS, FACE_TURBO, PLUS_NODES, faceRefineGraph } from './facerefine.js'
import { LTX, LTX_FILES, ltxGraph, ltxTakes, planLtx, writeLtx } from './ltx.js'
import { fillDefaults } from './nodeschema.js'
import { MAGI, MAGI_LABEL, MAGI_NODES, jobStatusOf, magiGraph, magiInput, magiQuote, planMagi, takeError, magiCliParams } from './magi.js'
import { download as hfDownload, Higgsfield } from './higgsfield.js'
import { Fal, falDownload, falVideoOf, seedanceFalFinalPrice, seedanceFalInput, seedanceFalPrice, SEEDANCE_FAL } from './fal.js'
import { HAPPYWAN, HAPPYWAN_HF, HAPPYWAN_LABEL, HAPPYWAN_NODES, HAPPYWAN_PAYERS, happyWanCliParams, happyWanComfyQuote, happyWanFalInput, happyWanGraph, happyWanQuote, planHappyWan } from './happywan.js'
import { ANIME_ENGINES, animeFfmpegArgs, animeFileOf, animeIdea, animeLook, animePrompt } from './anime.js'
import { KLING, KLING_HF, KLING_LABEL, KLING_PAYERS, klingCliParams, klingFalFinal, klingFalInput, klingFinalCliParams, klingFinalQuote, klingQuote, planKling } from './kling.js'
import { MUSE, MUSE_HF, MUSE_LABEL, MUSE_PAYERS, museCliParams, museFalInput, museQuote, planMuse } from './muse.js'
import { fromVolume } from './volumerescue.js'
import { noComfyCreditsOnIvCloud, noOwnLorasOnIvCloud, notOnIvCloud } from './ivcloudgates.js'

// A video run with no seed gets a new one each time (as pictures do); the run keeps the seed it used, so a take
// can be made again. 4242 was everyone's seed until 1.1.26, so every shot started from the same noise.
export const newSeed = () => Math.floor(Math.random() * 2 ** 31)
export const withSeed = (r) => (r.seed == null || r.seed === '' ? { ...r, seed: newSeed() } : r)

const SHOT_BOILERPLATE = [/^there is no (?:writing|text|lettering)/i, /^no (?:signs|text|labels|captions|writing|lettering)\b/i, /^(?:one|a single) (?:continuous|unbroken)\b/i, /^(?:filmed|shot) (?:on|with)\b/i, /^the camera\b/i, /^(?:handheld|static|locked[- ]off)\b/i]
// A new shot's name from its prompt: the first words of [Shot 1] (not "subject_definitions" or the frames line),
// without the style opener, with {char} as the character's first name.
export function shotName(prompt, character) {
  const text = String(prompt || '')
  // where the shot itself starts, not "(appears in [Shot 1])"
  const first = text.match(/(?:^|\n|description:)\s*\[Shot 1\]\s*([^\n]+)/)?.[1] ?? text.replace(/^[a-z_]+:\s*/gim, '')
  let s = first.replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'Someone').replace(/<[^>]+>|\s*\(S\d+\)/g, '').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 4; i++) s = s.replace(/^(?:3d\s+)?(?:live-action|cinematic|realistic|photorealistic|animated|documentary|film(?:ic)?|natural)[^,.;]*[,.;]\s*/i, '')
  // then the first sentence that says what happens, past the house rules ("There is no writing…", "One continuous
  // take", "Filmed on a smartphone", a sentence only about the camera)
  const sentences = s.split(/(?<=[.!?])\s+/).filter(Boolean)
  const said = sentences.find((x) => !SHOT_BOILERPLATE.some((rx) => rx.test(x)))
  if (said) s = said
  s = s.charAt(0).toUpperCase() + s.slice(1)
  return s.length > 40 ? `${s.slice(0, 40).replace(/\s+\S*$/, '')}…` : s || 'Untitled shot'
}

// the bundled ffprobe, outside the asar in a packaged app. A headless build (Docker) ships no bundled
// binaries, so IV_FFPROBE / IV_FFMPEG point at the system ones instead.
const unwrapAsar = (p) => p?.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
const FFPROBE = process.env.IV_FFPROBE || unwrapAsar(ffmpegStatic.ffprobePath)
const FFMPEG = process.env.IV_FFMPEG || unwrapAsar(ffmpegStatic.ffmpegPath)

const DEFAULT_CHARACTERS = [
  { id: 'tess', name: 'Tess Marlow', lora: 'MiniMax H3\\tess\\tess_mmh3-000040.safetensors', strength: 0.8, trigger: 't3ss4', voiceRefmod: 'characters/tess_audio', visualRefmod: 'characters/tess_visual' }
]
const PREVIEW_SAVES = { 1: '42', 2: '118', 3: '128' }
// The model family a job loads. Before a job, ComfyUI drops what a job of another family left loaded, so two
// big models never share the GPU (Z-Image or MiniMax Music next to H3 overflows a 24 GB card and 64 GB of RAM).
// Jobs of the same family keep their models: a finish reuses its preview's cached latent.
// Create -> Image jobs are 'picture:<family>' (see images.js), so switching image models unloads too.
// A turnaround sheet (turnaround.js) loads its own H3 with the five-view LoRA patched in; kept beside a shot's H3 it
// filled 64 GB of RAM and a 0.4 MP draft crawled for 10 minutes (2026-11-10), so it's a family of its own.
const FAMILIES = { music: 'music', sound: 'sound', still: 'image', enhance: 'seedvr2', cutout: 'sam', 'clipfx:reshoot': 'h3', turnaround: 'turnaround', ltx: 'ltx' }
// Clip effects (freefield.js) are their own families too: LTX-2.5 or Wan next to H3 would overflow the card.
const familyOf = (kind) => FAMILIES[kind] || (/^(picture|clipfx):/.test(String(kind)) ? String(kind) : 'h3')
// The UNETLoader each mode of the IV Studio workflow uses (Settings can swap its model).
// How hard the free finish's H3 pass works on a take it didn't make (h3refine.js). Likeness to Tess's face on a
// Seedance draft (2026-11-08): the draft 0.51-0.68; SeedVR2 1080p 0.52-0.64; H3 at 0.1 0.44-0.48, 0.2 0.38-0.44,
// 0.4 (H3's own finish strength) 0.12-0.27; DLSS 5 to 1080p (2.25x) 0.48-0.63 in 15 s, with a speckled skin
// texture. So SeedVR2 is the free finish's default, DLSS 5 the quick one, and H3 stays light.
export const REFINE_STRENGTH = { light: 0.1, medium: 0.2 }
// DLSS 5's look: its noise-reduction intensity (0-2) and style, as node inputs (or, short, for a job's record)
export const DLSS_STYLES = ['Default', 'Natural', 'Cinematic']
export function dlssLook({ strength = null, style = null } = {}, record = false) {
  const out = {}
  if (strength != null && Number.isFinite(Number(strength))) out[record ? 'strength' : 'NR Intensity'] = Math.min(2, Math.max(0, Math.round(Number(strength) * 100) / 100))
  if (style && DLSS_STYLES.includes(style)) out[record ? 'style' : 'NR Style'] = style
  return out
}
export const MODEL_NODES = { text: '101', frames: '201', reference: '301', continue: '601' }

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2))
  fs.renameSync(`${file}.tmp`, file)
}
const slug = (s) => (s || 'shot').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'shot'
const now = () => new Date().toISOString()
// a file in IV Studio's own data folder, as the window plays it (main's ivfile:// protocol; edit/model.js fileUrl)
const localFileUrl = (p) => `ivfile://local/?p=${encodeURIComponent(p)}`

// SeedVR2 models for Enhance, best first: what's in ComfyUI's SEEDVR2 folder decides.
const ENHANCE_MODELS = ['seedvr2_ema_3b_fp16.safetensors', 'seedvr2_ema_3b_fp8_e4m3fn.safetensors', 'seedvr2_ema_3b-Q8_0.gguf']
// Frames per SeedVR2 batch (4n+1) by output size, sized for a 24 GB card: 21 at 1440 spilled into shared memory
// (16 min for 5 s) and ran out of memory at 2160 after 41 min. Bigger outputs take smaller batches and, at 4K,
// swap half the DiT's blocks to the CPU.
export const seedvr2Batch = (resolution) =>
  resolution > 1440 ? { batch: 5, overlap: 1, swap: 16 } : resolution > 1080 ? { batch: 9, overlap: 2, swap: 0 } : { batch: 21, overlap: 3, swap: 0 }

// What the Library tells about one render (a shot's preview, final or enhanced copy), from its job and the jobs
// above it: facts as [label, value] rows for the viewer, a short line for its tile, the prompt as asked, and its
// size, length, model and the time it took for sorting and filtering. Nothing is guessed: a fact the job didn't
// record is left out.
// A job whose takes Higgsfield runs (refreshMagi, cancelMagi): MAGI-2 on the plan or a key, Seedance 2.5 on the plan.
// MAGI-2 on Comfy credits and Seedance on Comfy credits are ComfyUI jobs like any other.
// A job whose takes fal.ai runs (refreshFal, cancelFal): Seedance 2.5 on the person's fal key, takes and draft finishes.
// HappyWan (happywan.js) runs either way: on the plan through Higgsfield, on a fal key through fal, on Comfy credits
// through ComfyUI.
export const onFal = (job) => job.plan?.payer === 'fal'
// Kling 4.5 (kling.js) and Muse Video 2 (muse.js) run on the plan through Higgsfield or on a fal key through fal.
export const onHiggsfield = (job) => (job.plan?.engine === MAGI && job.plan.payer !== 'comfy') || ([SEEDANCE, HAPPYWAN, KLING, MUSE].includes(job.plan?.engine) && job.plan.payer === 'plan')
// where each online model's takes are kept in the data folder, and its name in messages
const ENGINE_FOLDER = { seedance: 'seedance', magi2: 'magi2', happywan: 'happywan', kling45: 'kling', muse2: 'muse' }
const ENGINE_LABEL = { seedance: 'Seedance 2.5', magi2: MAGI_LABEL, happywan: HAPPYWAN_LABEL, kling45: KLING_LABEL, muse2: MUSE_LABEL }
// The CLI's price doesn't depend on the references (checked 2026-11-29: Seedance 2.5 with or without a picture, and
// MAGI-2 with or without one, cost the same), so they're left out when asking it, as it would upload them. Not for a
// Seedance mode that needs them: Higgsfield refuses to price references (omni_reference) or Continue
// (video_extension) without its media, so those go as the take would.
const MEDIA_FLAGS = new Set(['--image-references', '--video-references', '--audio-references', '--start-image', '--end-image'])
// Muse Video 2's Continue (video_extend) goes with its clip too: its price may depend on it
const NEEDS_MEDIA = new Set(['omni_reference', 'video_extension', 'video_edit', 'video_extend'])
export function costParams(args) {
  const mode = args[args.indexOf('--mode') + 1]
  if (args.includes('--mode') && NEEDS_MEDIA.has(mode)) return [...args]
  const out = []
  for (let i = 0; i < args.length; i++) MEDIA_FLAGS.has(args[i]) ? i++ : out.push(args[i])
  return out
}

const fileOnly = (f) => String(f).split(/[\\/]/).pop()
const SPEED_WORDS = { quality: 'Quality', balanced: 'Balanced', fast: 'Fast' }
const WRITER_WORDS = { local: 'Local writer', openai: 'Your own server', openrouter: 'OpenRouter', claude: 'Claude Code', codex: 'Codex', hermes: 'Hermes', contextir: 'Context IR' }
export function renderFacts({ job, jobs = [], output = {}, request = {}, characters = [] }) {
  const up = (x) => jobs.find((y) => y.id === x?.parent)
  const run = job.kind === 'previews' ? job : job.kind === 'finish' ? up(job) : up(up(job))
  const fin = job.kind === 'finish' ? job : job.kind === 'enhance' ? up(job) : null
  const r = job.plan?.resolved || {}
  const rr = run?.plan?.resolved || {}
  const engine = job.plan?.engine || run?.plan?.engine || request.engine || 'h3'
  const seedance = engine === 'seedance'
  // a HappyWan or Muse Video 2 take is final as it comes, like MAGI-2's; a Kling 4.5 draft is finished at 1080p or kept
  const wan = engine === HAPPYWAN
  const kl = engine === KLING
  const mu = engine === MUSE
  const magi = engine === MAGI || wan || mu || kl
  const candidate = output.candidate || fin?.plan?.finish?.candidate || null
  const facts = []
  const add = (k, v) => v != null && v !== '' && facts.push([k, String(v)])
  const width = r.width || rr.width
  const height = r.height || rr.height
  const seconds = r.seconds || rr.seconds
  const fps = (job.kind === 'finish' && fin?.plan?.finish?.fps) || r.fps || rr.fps
  const model = seedance ? rr.model || 'Seedance 2.5' : wan ? rr.model || HAPPYWAN_LABEL : kl ? rr.model || KLING_LABEL : mu ? rr.model || MUSE_LABEL : magi ? MAGI_LABEL : engine === 'ltx' ? 'LTX 2.5' : 'MiniMax H3'
  const MODES = { text: 'Text', reference: 'References', frames: 'First / last frame', continue: 'Continue a video' }
  add('Model', model)
  add('Kind', MODES[request.mode] || request.mode)
  add('Size', width && height ? `${width} × ${height}` : null)
  add('Length', seconds ? `${Math.round(seconds * 10) / 10} s${fps ? ` at ${fps} fps` : ''}` : null)
  const ch = request.character && request.character !== 'none' ? characters.find((c) => c.id === request.character) : null
  add('Character', ch?.name || null)
  const loras = (request.extraLoras || []).filter((l) => l?.name).map((l) => `${String(l.name).split(/[\\/]/).pop().replace(/\.safetensors$/, '')}${l.strength != null && l.strength !== 1 ? ` ${l.strength}` : ''}`)
  add('LoRAs', loras.join(', ') || null)
  const refmods = (request.refmods || []).filter((x) => x?.name).map((x) => String(x.name).split(/[\\/]/).pop())
  add('RefMods', refmods.join(', ') || null)
  const seed = rr.seeds && candidate ? rr.seeds[candidate - 1] : null
  add('Seed', seed)
  if (!seedance && !magi && (request.steps || rr.steps)) add('Steps', request.steps || rr.steps)
  // how an H3 take was sampled and what it loaded (Create → Advanced, the speed preset), as the render asked for them;
  // empty text encoder and VAE mean the workflow's own. Paid models choose these on their side.
  if (engine === 'h3') {
    add('Sampler', request.sampler || null)
    add('Scheduler', request.scheduler || null)
    add('Model file', /\.(safetensors|sft|gguf)$/i.test(String(rr.model || '')) ? fileOnly(rr.model) : null)
    add('Text encoder', request.textEncoder ? fileOnly(request.textEncoder) : null)
    add('VAE', request.vae ? fileOnly(request.vae) : null)
    add('Speed', request.speed ? SPEED_WORDS[request.speed] || request.speed : null)
  }
  add('Prompt by', request.writtenBy ? WRITER_WORDS[request.writtenBy] || request.writtenBy : null)
  if (job.kind === 'previews') add('Take', candidate ? `Preview ${candidate} of ${rr.previews || '?'}` : null)
  // how it was finished, and enhanced
  const f = fin?.plan?.finish
  if (f) {
    if (kl && f.way === 'kling') add('Finish', `Kling 4.5 at 1080p, from the draft${f.upscale ? ' (draft upscale model)' : ''}`)
    else if (magi) add('Finish', 'The take, as it is')
    else if (seedance) add('Finish', f.way === 'seedance' ? 'Seedance 1080p' : f.way === 'take' ? 'The take, as it is' : f.refiner === 'h3' || f.refiner === 'h3seedvr2' ? `H3 at ${f.megapixels || 2} MP, strength ${f.strength ?? 'light'}${f.refiner === 'h3seedvr2' ? ', then SeedVR2' : ', then DLSS 5'}` : f.refiner === 'dlss' ? 'DLSS 5' : `SeedVR2 ${f.resolution || 1080}p`)
    else add('Finish', `${f.megapixels || 2} MP from preview ${f.candidate || 1}${f.enhancer === 'seedvr2' ? ', then SeedVR2' : f.enhancer === 'none' ? ', no enhancer' : f.upscale2x ? ', DLSS 5 and RTX 2×' : ', DLSS 5'}${f.dlssStrength != null ? ` (strength ${f.dlssStrength}${f.dlssStyle && f.dlssStyle !== 'Default' ? `, ${f.dlssStyle}` : ''})` : ''}${f.fps ? `, ${f.fps} fps` : ''}`)
  }
  const e = job.kind === 'enhance' ? job.plan?.enhance : null
  if (e?.engine === 'faces') add('Enhanced', `Faces refined${e.strength ? `, strength ${e.strength}` : ''}`)
  else if (e) add('Enhanced', e.engine === 'dlss' ? `DLSS 5 ${e.scale}×${e.strength != null ? `, strength ${e.strength}` : ''}${e.style && e.style !== 'Default' ? `, ${e.style}` : ''}` : `SeedVR2 ${e.resolution}p${e.detail ? `, detail ${e.detail}` : ''}`)
  if (job.seconds) add('Render time', job.seconds >= 90 ? `${Math.floor(job.seconds / 60)} min ${job.seconds % 60} s` : `${job.seconds} s`)
  const cost = job.plan?.cost
  add('Cost', cost?.credits != null && (magi || seedance) ? `${cost.credits} credits on your Higgsfield plan` : cost?.usd != null ? `$${cost.usd.toFixed(2)} ${cost.provider === 'higgsfield' ? 'on your Higgsfield key' : cost.provider === 'fal' ? 'on your fal.ai key' : 'of Comfy credits'}` : seedance || magi ? null : 'Free, on this PC')
  const prompt = run?.plan?.asked?.prompt || request.prompt || null
  const tile = [width && height ? `${width}×${height}` : null, seconds ? `${Math.round(seconds)} s` : null, seedance ? 'Seedance' : wan ? HAPPYWAN_LABEL : kl ? KLING_LABEL : mu ? MUSE_LABEL : magi ? 'MAGI-2' : 'H3'].filter(Boolean).join(' · ')
  return { facts, tile, prompt, model: seedance ? 'seedance' : wan ? HAPPYWAN : kl ? KLING : mu ? MUSE : magi ? MAGI : 'h3', width: width || null, height: height || null, duration: seconds || null, renderSeconds: job.seconds || null, cost: cost?.usd ?? null }
}

// Errors a node pack raises that a person can fix themselves, said in words, with the original kept after it.
export function explainRenderError(text) {
  if (/Could not find VE_CLI.exe/i.test(text))
    return `DLSS 5's runtime isn't downloaded in your ComfyUI, so the DLSS finish couldn't run. Open Settings → Setup and press Install missing node packs: it downloads the runtime (about 700 MB). Or finish this take with SeedVR2. (${text})`
  return text
}

// A finish ComfyUI called done that has no final video (settleJob, GitHub #145). refused: the nodes ComfyUI turned
// down when it was sent. "failed validation" is what failures.js knows it by.
export function noFinal(refused) {
  return refused
    ? `ComfyUI turned down part of this finish (it failed validation), so there is no final video. ${refused}`
    : 'ComfyUI said this finish was done, but it saved no final video. Its own window may say why.'
}

// A render ComfyUI forgot (refreshJob, lostByComfy); failures.js turns it into "ComfyUI lost this render".
// The AMD crash guard's waiting line (GitHub #94, Studio.holdForAmd): what a held render says, and what it says when the
// IV Studio that held it closed before sending it (Retry failed shots, or Make again, sends it).
export const AMD_WAITING = 'Waiting for ComfyUI to finish the render before it: the AMD crash guard sends one H3 render at a time and frees ComfyUI first.'
export const AMD_NOT_SENT = 'IV Studio closed before this render was sent to ComfyUI (the AMD crash guard was holding it until ComfyUI was free). Nothing was rendered: send it again.'
// whether a process (the app or IV Studio's MCP server, which share job records) is still running
const pidAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}
export const LOST_JOB = 'ComfyUI no longer has this render: it is in neither its queue nor its history. ComfyUI was most likely restarted, or its queue cleared, before the render finished. If ComfyUI had already saved a file, it is in ComfyUI’s output folder.'

// Whether a render still counts as being made, for the shot lists (Shots' Rendering group, the Dashboard's Waiting
// for you). A record left queued or running by a ComfyUI that was restarted or crashed stays that way until someone
// opens it (refreshJob marks it lost then), so after a day an unfinished render no longer counts, unless ComfyUI is
// executing it right now. Only what the lists show: the record itself is left as it is.
export const STALE_JOB_MS = 24 * 3600 * 1000
export function jobInFlight(job, nowMs = Date.now(), executing = null) {
  if (!job || ['success', 'error', 'cancelled'].includes(job.status)) return false
  if (executing && job.promptId === executing) return true
  const t = Date.parse(job.createdAt || '')
  return !Number.isFinite(t) || nowMs - t < STALE_JOB_MS
}

// GitHub #86 (Retry failed shots): the request that sends a failed hunt again exactly as it was asked: its words,
// pictures and clips (the files on this PC), character, voice line, size, steps, takes and the same seed. Like the
// window's Again (renders.js againRequest), which changes the seed; this one keeps it. H3 and LTX 2.5 only: null for a
// paid model's run (never sent again from here) and for a run that didn't keep what was asked.
const RETRY_KEEPS = ['aspect', 'megapixels', 'seconds', 'previews', 'steps', 'sampler', 'scheduler', 'overlapFrames', 'refmods', 'retention', 'extraLoras', 'photoSize', 'speed', 'continueFull', 'secondPass', 'writtenBy', 'textEncoder', 'vae', 'keyframes', 'seed']
export function retryRequest(job) {
  const q = job?.plan?.request
  const a = job?.plan?.asked
  if (job?.kind !== 'previews' || !q || !a) return null
  if (job.plan.engine && job.plan.engine !== LTX) return null
  const media = (a.media || []).map((m) => ({ kind: m.kind, file: m.file, ...(m.softMouth ? { softMouth: true } : {}) }))
  if (job.plan.engine === LTX) return { ...q, engine: LTX, prompt: a.prompt ?? q.prompt, mode: a.mode || q.mode, media, projectId: job.projectId }
  return {
    ...Object.fromEntries(RETRY_KEEPS.filter((k) => q[k] !== undefined && q[k] !== null).map((k) => [k, q[k]])),
    prompt: a.prompt ?? q.prompt,
    mode: a.mode || q.mode,
    character: a.character ?? q.character ?? 'none',
    ...(a.with?.length ? { with: a.with } : {}),
    media,
    voiceLine: a.voiceLine || null,
    projectId: job.projectId,
    ...(job.plan.autoFinish ? { autoFinish: (({ candidate, ...rest }) => rest)(job.plan.autoFinish) } : {})
  }
}

export class Studio {
  // models: { text, frames, reference, continue, take, retake } -> a UNET name per workflow (Settings).
  // ivCloud: an IvCloudApi (ivcloud.js); renders then go to IV Cloud instead of a ComfyUI.
  constructor({ dataDir, resourcesDir, comfyUrl, comfyToken = null, comfyApiKey = null, outputDir, models = null, ivCloud = null }) {
    this.models = models || {}
    this.dataDir = dataDir
    this.resourcesDir = resourcesDir
    this.template = JSON.parse(fs.readFileSync(path.join(resourcesDir, 'workflows', 'iv_studio_api.json'), 'utf8'))
    this.meta = JSON.parse(fs.readFileSync(path.join(resourcesDir, 'workflows', 'iv_studio_api.groups.json'), 'utf8'))
    this.manifest = JSON.parse(fs.readFileSync(path.join(resourcesDir, 'models.json'), 'utf8'))
    const clientId = `iv-studio-${randomUUID().slice(0, 8)}`
    this.comfy = ivCloud ? new IvCloudComfy(ivCloud, clientId) : new Comfy(comfyUrl, clientId, comfyToken, comfyApiKey)
    // IV Studio's own models (models.json) aren't the person's own LoRAs: on IV Cloud, one it lacks is IV Cloud's to say
    if (ivCloud) this.comfy.stockModels = new Set(this.manifest.models.flatMap((m) => [m.match, m.alt]).flat().filter(Boolean).map((f) => String(f).toLowerCase()))
    this.comfy.fileMapper = () => this.modelFiles()
    // a video over ComfyUI's 100 MB upload limit goes up as a smaller copy (GitHub #58)
    this.comfy.fitter = (file) => fitForUpload(file, { ffmpeg: FFMPEG, ffprobe: FFPROBE, dir: path.join(dataDir, 'media') })
    // the app sets this: () => true when Settings → ComfyUI → "Manage its ComfyUI remotely" is on, so a ComfyUI on
    // the network can also be managed through ComfyUI-Manager (node packs, model downloads) instead of this PC only
    this.remoteManage = null
    // the AMD crash guard (GitHub #94, amdcrash.js): the app and the MCP server set amdCrashGuard like freeAfterRender
    this.comfy.amdGuard = () => typeof this.amdCrashGuard === 'function' && !!this.amdCrashGuard()
    this.outputDir = outputDir || null
    this.progress = new Map() // promptId -> {value, max, node}
    this.live = new Map() // promptId -> the latest live preview step { image (data URL), step, total, take, at }
    this.partial = new Map() // promptId -> the outputs ComfyUI has sent so far ('executed'), for a hunt still running
    this.running = null // the prompt ComfyUI is executing now, from its websocket
    // H3 renders held back by the AMD crash guard until ComfyUI's queue is empty (holdForAmd, GitHub #94)
    this.amdLine = []
    this.amdPoll = 4000
    this.cast = new Cast({ dataDir, characters: () => this.characters(), facePicture: (c) => this.facePicture(c, resourcesDir) })
  }

  // A character's face picture: its own, else the ready-made catalogue's (resources/characters).
  facePicture(ch, resourcesDir) {
    if (ch?.picture && fs.existsSync(ch.picture)) return ch.picture
    try {
      const dir = path.join(resourcesDir, 'characters')
      const ready = JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8')).characters.find((c) => c.id === ch?.id)
      const file = ready?.picture && path.join(dir, ready.picture)
      return file && fs.existsSync(file) ? file : null
    } catch {
      return null
    }
  }

  // ---------- characters ----------
  // Character bibles (bible.js). Reading never writes: an old characters.json (presets) is read as bibles, and
  // moved over the first time something saves, its original kept beside it (characters.v1-<time>.json); every old
  // field stays where the rest of IV Studio reads it.
  characters() {
    const list = readJson(path.join(this.dataDir, 'characters.json'), null)
    return (Array.isArray(list) ? list : DEFAULT_CHARACTERS).map(normalize)
  }
  saveCharacters(list) {
    const file = path.join(this.dataDir, 'characters.json')
    const stored = readJson(file, null)
    if (needsMove(stored)) fs.copyFileSync(file, path.join(this.dataDir, `characters.v1-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
    const out = list.map(normalize)
    writeJson(file, out)
    return out
  }
  // One character, changed (a bible patch) or new (no id). Returns the saved character.
  saveCharacter(patch) {
    const list = this.characters()
    if (!patch.id) {
      if (!String(patch.name || '').trim()) throw new Error('Give the character a name.')
      const id = `char${Date.now().toString(36)}`
      return this.saveCharacters([...list, { trigger: '', strength: 0.8, ...patch, id }]).find((c) => c.id === id)
    }
    if (!list.some((c) => c.id === patch.id)) throw new Error(`No character ${patch.id}.`)
    return this.saveCharacters(list.map((c) => (c.id === patch.id ? { ...c, ...patch } : c))).find((c) => c.id === patch.id)
  }
  // Pictures into a character's own folder in the data folder (characters/<id>/), so moving or deleting the
  // originals doesn't lose them. files: paths; role: one of bible.js ROLES for all of them (else 'face' for the first
  // picture of a character without one, 'other' after).
  addCharacterPictures(id, files, role = null) {
    const c = this.characters().find((x) => x.id === id)
    if (!c) throw new Error(`No character ${id}.`)
    const dir = path.join(this.dataDir, 'characters', id)
    fs.mkdirSync(dir, { recursive: true })
    const pictures = [...c.pictures]
    for (const f of files || []) {
      if (!f || !fs.existsSync(f)) throw new Error(`That picture isn't there: ${f}`)
      if (!/\.(png|jpe?g|webp|bmp)$/i.test(f)) throw new Error(`${path.basename(f)} isn't a picture IV Studio can use (PNG, JPEG, WebP).`)
      const pid = pictureId()
      const copy = path.join(dir, `${pid}${path.extname(f).toLowerCase()}`)
      fs.copyFileSync(f, copy)
      pictures.push({ id: pid, file: copy, role: role || (pictures.some((p) => p.role === 'face') ? 'other' : 'face') })
    }
    return this.saveCharacter({ id, pictures, picture: faceOf(pictures) })
  }
  // A picture out of a character (its copy in the character's folder goes too; pictures elsewhere are left alone).
  removeCharacterPicture(id, pid) {
    const c = this.characters().find((x) => x.id === id)
    if (!c) throw new Error(`No character ${id}.`)
    const p = c.pictures.find((x) => x.id === pid)
    if (!p) return c
    const pictures = c.pictures.filter((x) => x !== p)
    const saved = this.saveCharacter({ id, pictures, picture: faceOf(pictures) })
    if (path.resolve(path.dirname(p.file)).toLowerCase() === path.resolve(this.dataDir, 'characters', id).toLowerCase()) fs.rmSync(p.file, { force: true })
    return saved
  }
  // The request an H3 shot renders with, its character as the bible says (bible.js h3Request): a character without a
  // usable H3 LoRA or RefMod comes in through their picture, or by name. loras: ComfyUI's LoRA names, when known.
  h3Character(request, loras = null) {
    const characters = this.characters()
    const c = characters.find((x) => x.id === request.character)
    if (!c) return { request, notes: [] }
    const handle = this.cast.members().find((m) => m.kind === 'character' && m.id === c.id)?.handle || null
    const exists = loras ? (name) => loras.some((l) => l.replace(/\\/g, '/').toLowerCase() === String(name).replace(/\\/g, '/').toLowerCase()) : () => true
    return h3Request(request, characters, { handle, exists })
  }

  // Several characters in an H3 shot, each with their own LoRA on their own body (castloras.js), when everyone has one
  // and the shot is made from words; otherwise null and why, and the shot renders as it always did (the lead's LoRA,
  // the others as their face pictures). node: this ComfyUI has IVH3Cast.
  castShot(request, { loras = null, node = false } = {}) {
    if ((request.engine || 'h3') !== 'h3' || !request.with?.length) return { made: null, notes: [] }
    const characters = this.characters()
    const problem = h3CastProblem(request, characters, { exists: (n) => !loras || loras.some((l) => l.replace(/\\/g, '/').toLowerCase() === String(n).replace(/\\/g, '/').toLowerCase()), node })
    if (problem) return { made: null, notes: request.ownLoras === false ? [] : [{ level: 'info', message: `The characters share the shot without their own LoRAs each: ${problem}` }] }
    const made = h3Cast(request, characters)
    return { made, notes: [{ level: 'info', message: `Each with their own LoRA, left to right: ${made.order.map((x) => x.name.split(/\s+/)[0]).join(', ')}.` }] }
  }

  // ---------- projects ----------
  projectFile = (id) => path.join(this.dataDir, 'projects', `${id}.json`)
  listProjects() {
    const dir = path.join(this.dataDir, 'projects')
    if (!fs.existsSync(dir)) return []
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(dir, f), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }
  getProject(id) {
    const p = readJson(this.projectFile(id), null)
    if (!p) throw new Error(`No project ${id}`)
    return p
  }
  // sequenceId / trainingId / tool: the project holds a sequence's shots, a character training's renders or a
  // workflow's runs (tool 'replace'), and stays out of Shots.
  createProject(name, sequenceId = null, trainingId = null, tool = null) {
    const p = { id: randomUUID().slice(0, 8), name: name || 'Untitled shot', createdAt: now(), updatedAt: now(), jobs: [], sequenceId, ...(trainingId && { trainingId }), ...(tool && { tool }) }
    writeJson(this.projectFile(p.id), p)
    return p
  }
  touchProject(id, jobId) {
    const p = this.getProject(id)
    if (jobId && !p.jobs.includes(jobId)) p.jobs.push(jobId)
    p.updatedAt = now()
    writeJson(this.projectFile(id), p)
    return p
  }
  // A shot and its run history. The rendered videos stay in ComfyUI's output folder.
  deleteProject(id) {
    const p = this.getProject(id)
    for (const j of p.jobs) fs.rmSync(this.jobFile(j), { force: true })
    fs.rmSync(this.projectFile(id), { force: true })
    return true
  }
  // Runs of a shot (the Shot page's Select, then Delete): each run leaves the shot with the finishes and enhanced
  // copies made from it, as deleting a shot does; the videos stay where they are. Returns the job ids that went.
  deleteRuns(projectId, jobIds) {
    const p = this.getProject(projectId)
    const jobs = p.jobs.map((id) => readJson(this.jobFile(id), null)).filter(Boolean)
    const gone = runFamily(jobs, (jobIds || []).filter((id) => p.jobs.includes(id)))
    for (const id of gone) fs.rmSync(this.jobFile(id), { force: true })
    p.jobs = p.jobs.filter((id) => !gone.includes(id))
    p.updatedAt = now()
    writeJson(this.projectFile(projectId), p)
    return gone
  }
  // The cover the person picked for a shot (Shots' Continue row): a picture on this PC, or null for its take. A new
  // cover isn't work on the shot, so it keeps its place in the row.
  setProjectCover(id, file = null) {
    checkCover(file)
    const p = this.getProject(id)
    p.cover = file || null
    writeJson(this.projectFile(id), p)
    return p
  }
  renameProject(id, name) {
    const p = this.getProject(id)
    p.name = name
    writeJson(this.projectFile(id), p)
    return p
  }

  // ---------- setup ----------
  // The name this ComfyUI lists each model under (setup.js modelFileMap), read from just their loader nodes.
  async modelFiles() {
    const classes = [...new Set(this.manifest.models.flatMap((m) => [m.loader, m.altLoader].filter(Boolean).map((l) => l.split('.')[0])))]
    const info = Object.assign({}, ...(await Promise.all(classes.map((c) => this.comfy.objectInfo(c).catch(() => ({}))))))
    return modelFileMap(this.manifest, info, this.models)
  }

  // An unreachable ComfyUI still reports remote, so the title bar keeps its cloud badge and GPU meter.
  async checkSetup() {
    let result
    try {
      result = await checkSetup({ comfy: this.comfy, template: this.template, manifest: this.manifest, characters: this.characters(), chosen: this.models })
      this.comfy.fileMap = null
    } catch (err) {
      return { ready: false, items: [{ id: 'comfyui', label: 'ComfyUI', status: 'missing', detail: err.message }], remote: this.comfy.remote, hosted: this.comfy.hosted }
    }
    if (result.items[0]?.status === 'ok') result.caps = await this.capabilities(true).catch(() => null)
    // what the person marked as not used (settings' setupNotUsed, GitHub #53): set by whoever made this Studio
    markNotUsed(result, this.notUsed?.() || [])
    return { ...result, remote: this.comfy.remote, hosted: this.comfy.hosted }
  }

  // Adds the node packs this ComfyUI is missing (nodepacks.js), at the versions IV Studio is tested with. folder: the
  // ComfyUI folder picked in Settings, used when ComfyUI doesn't say where custom_nodes is. Restart ComfyUI afterwards.
  // optIn: opt-in packs to include (['derope'] once the person accepted its licence, derope.js); none otherwise
  async installNodePacks({ folder, onProgress, optIn = [] } = {}) {
    notOnIvCloud(this.comfy, 'Installing node packs')
    if (this.comfy.remote) throw new Error('Node packs for the cloud are installed by IV Studio’s cloud setup, not here.')
    // object_info says which nodes it has. Only a ComfyUI that isn't there is "start it": a busy one is told to wait,
    // and one on another port is named.
    let info
    try {
      info = await this.comfy.objectInfo()
    } catch (err) {
      const why = await whyUnreached(this.comfy, err)
      if (why.busy) throw new Error(err.message)
      if (why.address) throw new Error(`${why.detail} Set that address in Settings → ComfyUI, then press Install again.`)
      if (why.down) throw new Error(`Start ComfyUI first (${err.message}): IV Studio asks it which nodes it already has and where its custom_nodes folder is.`)
      throw new Error(`ComfyUI couldn’t list its nodes: ${err.message}`)
    }
    // only for which packs suit Linux; this ComfyUI is on this PC, so this PC's system stands in if it's slow to say
    const stats = await this.comfy.systemStats().catch(() => null)
    const os = stats?.system?.os || process.platform
    const linux = !['nt', 'win32'].includes(os)
    const { packs, why, place } = await this.packsToInstall(info, { folder, linux, optIn })
    if (!packs.length) return { results: [], restart: false }
    if (!place) {
      // a ComfyUI on the network (remote manage on): ComfyUI-Manager there installs each pack by git URL
      return await this.installPacksRemote(packs.map((p) => ({ pack: p, label: p.label, dir: p.dir })), onProgress)
    }
    const results = await installPacks(packs, { ...place, resourcesDir: this.resourcesDir, onProgress, repair: packs.filter((p) => why.get(p) === 'untracked').map((p) => p.dir) })
    return { customNodes: place.customNodes, python: place.python, results, restart: results.some((r) => r.status === 'installed' || (r.status === 'skipped' && !r.runtime)) }
  }

  // Which of IV Studio's node packs this ComfyUI needs, each with why: 'missing' (a node it hasn't got), 'runtime'
  // (DLSS 5's runtime not downloaded), 'older' (an older copy of IV Studio's own pack) or 'untracked' (ComfyUI-Manager
  // lists it as an invalid installation, GitHub #130). place: its custom_nodes and
  // Python (null when they can't be found and nothing is missing).
  async packsToInstall(info, { folder = null, linux = false, optIn = [] } = {}) {
    const why = new Map(missingPacks(this.manifest, info, { linux, optIn }).map((p) => [p, 'missing']))
    // a ComfyUI on the network (remote manage on): its folders aren't this PC's to inspect, so only what's missing
    // counts — ComfyUI-Manager there installs those by git URL; place stays null so callers branch on it
    if (!isLocalUrl(this.comfy.url) && this.remoteManage?.()) return { packs: [...why.keys()], why, place: null }
    // a pack whose nodes load but whose runtime was never downloaded (DLSS 5's VE_CLI.exe, GitHub #36)
    const place = await comfyPlace(this.comfy, folder).catch((err) => (why.size ? Promise.reject(err) : null))
    if (place) for (const p of packsNeedingRuntime(this.manifest, place.customNodes, { linux })) if (!why.has(p)) why.set(p, 'runtime')
    // and IV Studio's own pack when this ComfyUI has an older copy of it
    if (place) for (const p of packsOutdated(this.manifest, place.customNodes)) if (!why.has(p)) why.set(p, 'older')
    // and packs IV Studio installed before 1.2.8 that ComfyUI-Manager lists as invalid installations (GitHub #130)
    if (place) for (const p of packsUntracked(this.manifest, place.customNodes, { linux, git: await hasGit() })) if (!why.has(p)) why.set(p, 'untracked')
    return { packs: [...why.keys()], why, place }
  }

  // The same, for the updates check and Update all: leaves out packs the person marked Not used on Setup (GitHub
  // #53). [{ pack, label, dir, why }]; [] when ComfyUI can't say.
  async ivPacksNeeded({ folder = null } = {}) {
    let info
    try {
      info = await this.comfy.objectInfo()
    } catch {
      return { packs: [], place: null }
    }
    const stats = await this.comfy.systemStats().catch(() => null)
    const linux = !['nt', 'win32'].includes(stats?.system?.os || process.platform)
    const { packs, why, place } = await this.packsToInstall(info, { folder, linux }).catch(() => ({ packs: [], why: new Map(), place: null }))
    const notUsed = new Set(this.notUsed?.() || [])
    return { packs: packs.filter((p) => !notUsed.has(`pack:${p.label}`)).map((p) => ({ pack: p, label: p.label, dir: p.dir, why: why.get(p) })), place }
  }

  // ---------- updating ComfyUI, its node packs and ComfyUI-Manager (comfyupdate.js) ----------
  // A ComfyUI on this PC, or one on the network when remote manage is on (Settings → ComfyUI). The cloud is never
  // managed from here. launcher: the one IV Studio starts ComfyUI with (comfylauncher.js launcherFor), to tell
  // the ComfyUI Desktop app (which updates ComfyUI and Manager itself) from the rest.
  localOnly() {
    if (this.comfy.remote) throw new Error('Updates run on this PC’s ComfyUI only.')
    if (!isLocalUrl(this.comfy.url) && !this.remoteManage?.()) {
      throw new Error('Updates run on the PC that ComfyUI runs on. For a ComfyUI on your network, turn on Settings → ComfyUI → Manage its ComfyUI remotely — it needs ComfyUI-Manager installed there.')
    }
  }

  // A ComfyUI without ComfyUI-Manager answers { manager: { present: false } } (the window offers to install it).
  // ivPacks: IV Studio's own node packs this ComfyUI needs ([{ label, dir, why }]), which Update all adds too.
  async comfyUpdates({ launcher = null, folder = null } = {}) {
    this.localOnly()
    const desktop = isDesktopLauncher(launcher)
    const ivPacks = (await this.ivPacksNeeded({ folder })).packs.map(({ label, dir, why }) => ({ label, dir, why }))
    try {
      return { ...(await checkUpdates(this.comfy, { desktop })), ivPacks, last: readRecord(this.dataDir) }
    } catch (err) {
      if (err.code === 'missing') return { manager: { present: false, version: null, policy: null }, desktop, ivPacks, last: readRecord(this.dataDir) }
      throw err
    }
  }

  // Update all: snapshot, every pack and ComfyUI through Manager, then IV Studio's own node packs this ComfyUI needs
  // (ivPacks: false leaves them out), then one restart, and a record of what happened for Undo.
  // onProgress: { phase: 'snapshot' | 'updating' | 'packs' | 'restarting' | 'done', done, total, label }.
  // restartComfy: how to restart (the app passes its own Restart ComfyUI, which can fall back to the launcher);
  // without it, Manager's restart. Returns the record: results (Manager's, per pack) and ivPacks (IV Studio's).
  async updateComfy({ folder = null, launcher = null, onProgress = () => {}, ivPacks = true, restartComfy = null, listen } = {}) {
    this.localOnly()
    await this.beforeRender?.() // the voice engine gives its GPU back, as before a render
    // a ComfyUI on the network: its files aren't this PC's, so no folder checks, no local snapshot copy and no
    // enabled-pack scan — Manager there does the updating, and Undo restores through its API while ComfyUI is up
    const remote = !isLocalUrl(this.comfy.url) && !!this.remoteManage?.()
    const place = remote ? null : await comfyPlace(this.comfy, folder)
    const comfyRoot = place ? path.dirname(place.customNodes) : null
    const before = (await this.comfy.systemStats()).system?.comfyui_version || null
    // the packs switched on now: Undo switches back on any that Manager's restore switches off (comfyupdate.js reenable)
    const enabledPacks = place ? packFolders(place.customNodes) : []
    const { snapshot, results, reported } = await update(this.comfy, { desktop: isDesktopLauncher(launcher), onProgress, ...(listen ? { listen } : {}) })
    const record = { snapshot, snapshotCopy: place ? copySnapshot(this.dataDir, comfyRoot, snapshot) : null, comfyRoot, customNodes: place ? place.customNodes : null, enabledPacks, at: new Date().toISOString(), comfyuiBefore: before, comfyuiAfter: null, results, reported, ivPacks: [] }
    writeRecord(this.dataDir, record) // before the restart, so Undo works even if ComfyUI doesn't come back
    if (ivPacks) record.ivPacks = await this.installIvPacks({ folder, onProgress })
    writeRecord(this.dataDir, record)
    onProgress({ phase: 'restarting' })
    let version
    if (restartComfy) {
      await restartComfy()
      version = (await this.comfy.systemStats()).system?.comfyui_version || null
    } else version = (await restart(this.comfy)).version
    record.comfyuiAfter = version
    // Manager says success-stable-vX for ComfyUI even when it was on vX already
    const core = record.results.find((r) => r.pack === 'comfyui')
    if (core?.status === 'updated' && before && before === version) Object.assign(core, { status: 'current', message: null })
    writeRecord(this.dataDir, record)
    await this.capabilities(true).catch(() => null)
    onProgress({ phase: 'done' })
    return record
  }

  // Puts the last update's snapshot back and restarts ComfyUI, then switches back on the packs Manager's restore
  // switched off (plain folders a snapshot can't track, IV Studio's own pack among them) and restarts once more.
  // start: starts ComfyUI with the person's launcher (the app passes its own); without it, a ComfyUI that was down
  // reports startNeeded, and calling this again once ComfyUI is up finishes the job.
  async undoComfyUpdate({ folder = null, start = null, onProgress = () => {} } = {}) {
    this.localOnly()
    const record = readRecord(this.dataDir)
    if (!record?.snapshot) throw new Error('There’s no update to undo.')
    const isUp = await comfyUp(this.comfy.url, 2000)
    // a ComfyUI on the network: its folders aren't this PC's to look at — Undo goes through Manager's API while it's up
    const remote = !isLocalUrl(this.comfy.url) && !!this.remoteManage?.()
    let comfyRoot = record.comfyRoot || null
    if (isUp && !remote) comfyRoot = path.dirname((await comfyPlace(this.comfy, folder)).customNodes)
    else if (!remote && !comfyRoot && folder) comfyRoot = fs.existsSync(path.join(folder, 'ComfyUI')) ? path.join(folder, 'ComfyUI') : folder
    const customNodes = record.customNodes || (comfyRoot && path.join(comfyRoot, 'custom_nodes'))
    // after the restore ran: switch the packs back on, restart if any moved
    const finish = async (via) => {
      const reenabled = customNodes ? reenable(customNodes, record.enabledPacks || []) : []
      let version = (await this.comfy.systemStats()).system?.comfyui_version || null
      if (reenabled.length) {
        onProgress({ phase: 'restarting' })
        version = (await restart(this.comfy)).version
      }
      writeRecord(this.dataDir, { ...record, restorePending: false, undoneAt: new Date().toISOString() })
      await this.capabilities(true).catch(() => null)
      onProgress({ phase: 'done' })
      return { via, version, snapshot: record.snapshot, reenabled }
    }
    if (isUp && record.restorePending) return finish('file') // the restore ran when ComfyUI last started
    onProgress({ phase: 'restoring' })
    const { via } = await undo(this.comfy, record, { comfyRoot })
    if (via === 'api') {
      onProgress({ phase: 'restarting' })
      await restart(this.comfy)
      return finish(via)
    }
    writeRecord(this.dataDir, { ...record, restorePending: true })
    if (!start) return { via, startNeeded: true, snapshot: record.snapshot }
    onProgress({ phase: 'restarting' })
    await start()
    return finish(via)
  }

  // Update all's last step: IV Studio's node packs this ComfyUI needs (ivPacksNeeded), installed as Setup's Install
  // node packs does. Never throws: [{ pack, ok, status, message }] in the same shape as Manager's results.
  async installIvPacks({ folder = null, onProgress = () => {} } = {}) {
    const { packs, place } = await this.ivPacksNeeded({ folder })
    if (!packs.length) return []
    // a ComfyUI on the network (remote manage on): ComfyUI-Manager there installs each pack by git URL
    if (!place) {
      const { results } = await this.installPacksRemote(packs, onProgress)
      return results.map((r) => {
        const ok = r.status !== 'failed'
        return { pack: r.label, ok, status: ok ? 'added' : 'failed', message: r.detail || null }
      })
    }
    onProgress({ phase: 'packs', done: 0, total: packs.length })
    let done = 0
    const seen = new Set()
    try {
      const out = await installPacks(packs.map((p) => p.pack), {
        ...place,
        resourcesDir: this.resourcesDir,
        repair: packs.filter((p) => p.why === 'untracked').map((p) => p.dir),
        onProgress: (u) => {
          if (u?.dir && !seen.has(u.dir)) (seen.add(u.dir), onProgress({ phase: 'packs', done: done++, total: packs.length, label: packs.find((p) => p.dir === u.dir)?.label || u.dir }))
        }
      })
      return out.map((r) => {
        const label = packs.find((p) => p.dir === r.dir)?.label || r.label || r.dir
        const ok = r.status !== 'failed' && r.runtime !== 'failed'
        return { pack: label, ok, status: ok ? (r.status === 'installed' || r.runtime === 'installed' ? 'added' : r.status === 'repaired' ? 'repaired' : 'current') : 'failed', message: (r.runtime === 'failed' ? r.runtimeDetail : r.detail) || null }
      })
    } catch (err) {
      return [{ pack: 'IV Studio’s node packs', ok: false, status: 'failed', message: err.message }]
    }
  }

  // The same job as installPacks for a ComfyUI on the network: ComfyUI-Manager there installs each pack by git URL
  // (its default branch — no commit pin). Bundled packs ship inside IV Studio and can't be downloaded from here.
  // entries: [{ pack, label, dir }] from packsToInstall/ivPacksNeeded. Same shape as installNodePacks returns.
  async installPacksRemote(entries, onProgress = () => {}) {
    let installed = 0
    const results = []
    for (const { pack, label, dir } of entries) {
      onProgress({ dir, label, step: 'downloading', detail: 'ComfyUI-Manager is installing it on that PC' })
      const result = { dir, label }
      results.push(result)
      try {
        if (pack.bundled) {
          const local = path.join(this.resourcesDir, pack.bundled)
          Object.assign(result, { status: 'failed', detail: `${label} ships with IV Studio, so it can't be downloaded to another PC from here. Copy ${local} into that PC's custom_nodes folder, then restart ComfyUI.` })
        } else {
          const body = await installPackRemote(this.comfy, { url: pack.git || pack.url })
          Object.assign(result, { status: 'installed', detail: body?.message || 'ComfyUI-Manager installed it on that PC. Restart ComfyUI to load it.', requirements: null })
          installed++
        }
      } catch (err) {
        Object.assign(result, { status: 'failed', detail: err.message })
      }
      onProgress({ dir, label, step: result.status === 'failed' ? 'failed' : 'done', detail: result.detail })
    }
    return { customNodes: null, python: null, results, restart: installed > 0 }
  }

  // ComfyUI-Manager itself, for a ComfyUI that hasn't got it (it registers no nodes, so Setup's node check can't see it).
  // Only on this PC: installing Manager is what makes the other remote routes work, so it can't go through them.
  async installManager({ folder = null, onProgress } = {}) {
    this.localOnly()
    // Manager 4 is built into this ComfyUI and would switch off a Manager 3 folder: nothing to install (#94)
    const m = await managerInfo(this.comfy).catch(() => null)
    if (m?.v4) return { results: [{ pack: 'ComfyUI-Manager', status: 'present', ok: true, message: `ComfyUI-Manager ${m.version} is built into this ComfyUI.` }], restart: false, v4: true }
    if (!isLocalUrl(this.comfy.url)) {
      throw new Error('ComfyUI-Manager has to be installed on the PC that runs ComfyUI: IV Studio installs Manager through ComfyUI-Manager itself, and this ComfyUI is on another machine. On that PC, install ComfyUI-Manager (github.com/Comfy-Org/ComfyUI-Manager), then try again.')
    }
    const place = await comfyPlace(this.comfy, folder)
    const results = await installPacks([MANAGER_PACK], { ...place, resourcesDir: this.resourcesDir, onProgress })
    return { results, restart: results.some((r) => r.status === 'installed') }
  }

  // What the connected ComfyUI can do (Linux paths, DLSS or the cloud's upscale + RIFE); cached.
  async capabilities(refresh = false) {
    if (!this._caps || refresh) {
      const [info, stats] = await Promise.all([this.comfy.objectInfo(), this.comfy.systemStats()])
      this._caps = capabilities(info, stats)
    }
    return this._caps
  }

  // ---------- planning ----------
  // With @ mentions resolved as a render would (cast.js); notes says what they turned into.
  planRender(given, finish) {
    if (given.engine === SEEDANCE) return this.planSeedanceRender(given)
    if (given.engine === MAGI) return this.planMagiRender(given)
    if (given.engine === HAPPYWAN) return this.planHappyWanRender(given)
    if (given.engine === KLING || given.engine === MUSE) return this.planOnlineRender(given.engine, given)
    if (given.engine === LTX) {
      const p = planLtx({ ...given, prompt: given.prompt || 'x', ...(given.mode === 'frames' && !(given.media || []).length ? { mode: 'text' } : {}) })
      return { resolved: { ...p.resolved, model: 'LTX 2.5' }, groups: [], notes: [], mode: p.request.mode, engine: LTX, finish: { width: p.resolved.finalWidth, height: p.resolved.finalHeight, fps: p.resolved.fps, frames: p.resolved.frames, seconds: p.resolved.seconds } }
    }
    const members = this.cast.members()
    // a character without an H3 LoRA or RefMod comes in through their picture (bible.js)
    const sized = applySpeed(withPreviewSize(given, this.previewSize?.()))
    const own = this.castShot(sized, { node: this._caps?.h3Cast ?? true })
    const bible = own.made ? { request: own.made.request, notes: [] } : this.h3Character(sized)
    const { request, notes: said } = resolveMentions(withCast(bible.request, members), members)
    const notes = [...own.notes, ...bible.notes, ...said]
    const plan = planPreviews(request, this.characters())
    const out = { resolved: plan.resolved, groups: plan.groups, notes, mode: request.mode, ...(given.with?.length ? { ownLoras: !!own.made } : {}) }
    if (finish !== false) out.finish = planFinish(plan, this.usualEnhancer({ candidate: 1, ...(finish || {}) })).resolved
    return out
  }

  // Local files (absolute paths) are uploaded into ComfyUI's input folder; names already in input pass through.
  async stage(file, sub) {
    if (!file) return file
    if (/^[a-zA-Z]:[\\/]|^\//.test(file)) {
      if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`)
      return this.comfy.upload(file, sub)
    }
    return file
  }

  // characterOverride: a character that isn't a saved preset (a training's checkpoint under test).
  async generatePreviews(sent) {
    // an Anime scene (anime.js): the look goes into the prompt, and each take is re-timed to its drawings per second
    const input = this.withAnime(sent)
    if (input.engine === SEEDANCE) return this.seedancePreviews(input)
    if (input.engine === MAGI) return this.magiPreviews(input)
    if (input.engine === HAPPYWAN) return this.happyWanPreviews(input)
    if (input.engine === KLING || input.engine === MUSE) return this.onlinePreviews(input.engine, input)
    if (input.engine === LTX) return this.ltxPreviews(input)
    // autoFinish (Create's One final): the one take is finished as soon as it is done, with these finish settings
    const { projectId, projectName, characterOverride, members: extra = [], autoFinish, ...given } = input
    // a speed preset (speed.js) fills the preview size, steps and takes the request leaves out
    // and the saved first-render size (Settings → Your PC) where the request names none
    const asked = withSeed(applySpeed(withPreviewSize(given, this.previewSize?.())))
    // @ mentions (cast.js): the picked character's becomes {char}; anyone or anywhere else with a picture is attached.
    // extra: members only this shot can mention (a music video's references: people, products, places, things)
    const members = [...this.cast.members(), ...extra.filter((m) => m?.handle && m.picture)]
    // the character as the bible says (bible.js): without an H3 LoRA (one ComfyUI has) or RefMod, through their picture
    const known = characterOverride ? null : await this.loraNames().catch(() => null)
    const loras = known?.length ? known : null
    const own = characterOverride || !asked.with?.length ? { made: null, notes: [] } : this.castShot(asked, { loras, node: (await this.capabilities().catch(() => null))?.h3Cast })
    const bible = characterOverride ? { request: asked, notes: [] } : own.made ? { request: own.made.request, notes: [] } : this.h3Character(asked, loras)
    const { request, notes: said } = resolveMentions(withCast(bible.request, members), members)
    const notes = [...own.notes, ...bible.notes, ...said]
    const unknown = notes.filter((n) => n.level === 'error')
    if (unknown.length) throw new Error(unknown.map((n) => n.message).join(' '))
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(request.prompt, this.characters().find((c) => c.id === request.character)))
    const media = []
    // soft mouth (softmouth.js): a video reference's mouths blurred, so the new face doesn't mouth its words; only
    // when the shot has no spoken line
    const softMouth = (m) => m.kind === 'video' && m.softMouth && !speaks(request)
    if ((request.media || []).some(softMouth) && !this.softMouth) throw new Error('Soft mouth isn’t available here.')
    for (const m of request.media || []) {
      // H3's media loader refuses a video without sound when it's told to pair it (a previs, a silent clip)
      let local = softMouth(m) ? (await this.softMouth(m.file || m.path)).path : m.file || m.path
      // Continue's source (contsound.js): no sound gets silence and mono becomes stereo, or
      // H3's sound join fails
      if (request.mode === 'continue' && m.kind === 'video' && local && fs.existsSync(local)) local = await this.continueSource(local)
      const sound = m.kind === 'video' && (m.hasAudio === undefined || request.mode === 'continue') && local && fs.existsSync(local) ? { hasAudio: (await probe(FFPROBE, local).catch(() => null))?.hasAudio ?? true } : {}
      media.push({ ...m, ...sound, file: await this.stage(local, 'minimax_h3') })
    }
    const voiceLine = request.voiceLine ? await this.stage(request.voiceLine, 'iv_studio') : null
    const characters = characterOverride ? [...this.characters(), characterOverride] : this.characters()
    const plan = planPreviews({ ...request, media, voiceLine, ...(characterOverride && { character: characterOverride.id }) }, characters)
    await this.checkLoaders(plan.request)
    const unet = this.models[plan.request.mode]
    if (unet) plan.values[`${MODEL_NODES[plan.request.mode]}.unet_name`] = unet
    // the run keeps what was asked as written (mentions and all, media as local files), for "Edit and run again"
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path, ...(m.softMouth ? { softMouth: true } : {}) })), voiceLine: asked.voiceLine || null, ...(asked.with?.length ? { with: asked.with, ...(asked.boxes ? { boxes: asked.boxes } : {}), ...(asked.ownLoras === false ? { ownLoras: false } : {}) } : {}) }
    const run = project.jobs.length + 1
    const name = `${slug(project.name)}_${project.id}_r${run}`
    plan.values['80'] = name
    if (autoFinish) {
      if (plan.resolved.previews !== 1) throw new Error('One final makes one take; set previews to 1.')
      plan.autoFinish = { ...autoFinish, candidate: 1 }
    }
    return this.submit({ kind: 'previews', project, plan, name })
  }

  // A Continue source as H3's sound join needs it (contsound.js): the file itself, or a copy with silence or two
  // channels of sound. A copy that can't be made leaves the source as it was.
  async continueSource(file) {
    const info = await probe(FFPROBE, file).catch(() => null)
    const fix = soundFix(info)
    if (!fix) return file
    const dir = path.join(this.dataDir, 'media')
    fs.mkdirSync(dir, { recursive: true })
    const out = soundFixPath(dir, file, fix)
    if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(file).mtimeMs) return out
    const ok = await new Promise((resolve) => {
      const p = spawn(FFMPEG, soundFixArgs({ file, out, fix }), { windowsHide: true })
      p.on('error', () => resolve(false))
      p.on('close', (code) => resolve(code === 0))
    })
    return ok && fs.existsSync(out) ? out : file
  }

  // What a finish of this previews job would produce, without rendering.
  planFinishJob(jobId, finish) {
    const source = this.getJob(jobId)
    if (source.kind !== 'previews') throw new Error('Needs a previews job id.')
    if (source.plan?.engine === SEEDANCE) return this.seedanceFinishPlan(source, finish)
    if (source.plan?.engine === MAGI) return this.magiFinishPlan(source)
    if (source.plan?.engine === HAPPYWAN) return this.happyWanFinishPlan(source)
    if (source.plan?.engine === KLING || source.plan?.engine === MUSE) return this.onlineFinishPlan(source, finish)
    return planFinish(source.plan, this.usualEnhancer(finish)).resolved
  }

  // A finish that names no enhancer gets the person's usual one (savedEnhancer in speed.js, set by whoever made this
  // Studio as this.enhancerPrefs), so Film mode, agents and auto finishes no longer fall back to DLSS 5 on a PC
  // that can't run it (GitHub #77). Without the hook the finish keeps plan.js's own default.
  usualEnhancer(finish) {
    const p = this.enhancerPrefs?.()
    return p ? withEnhancer(finish, p.enhancer, { hosted: !!this.comfy.hosted, resolution: p.resolution }) : finish || {}
  }

  // fallbackSpeed: the saved preset, for a shot made without one; the shot's own preset wins
  // stopRest: the hunt is still making takes and the person wants this one now (Seed Hunter's "finish while it
  // hunts"): the hunt stops first, keeping the takes it made, so the finish goes next instead of after the rest
  async finishCandidate({ jobId, speed, fallbackSpeed, stopRest, ...given }) {
    const source = this.getJob(jobId, { refresh: false })
    if (source.kind !== 'previews') throw new Error('finish_candidate needs a previews job id.')
    if (stopRest && !['success', 'error', 'cancelled'].includes(source.status)) await this.cancelJob(source.id).catch(() => {})
    if (source.plan?.engine === SEEDANCE) return this.seedanceFinish(source, given)
    if (source.plan?.engine === MAGI) return this.magiFinish(source, given)
    if (source.plan?.engine === HAPPYWAN) return this.happyWanFinish(source, given)
    if (source.plan?.engine === KLING || source.plan?.engine === MUSE) return this.onlineFinish(source, given)
    if (source.plan?.engine === LTX) return this.ltxFinish(source, given)
    const caps = await this.capabilities()
    const finish = applyFinishSpeed(this.usualEnhancer(given), speed || source.plan.request?.speed || fallbackSpeed, caps)
    if (finish.fps && !caps.fps.includes(finish.fps)) throw new Error(`This ComfyUI can make ${caps.fps.filter(Boolean).join(', ') || 'no other'} fps.`)
    if (finish.upscale2x && !caps.upscale2x && !skipsDlss(finish)) throw new Error('This ComfyUI has no 2x upscaler.')
    if (finish.enhancer === 'seedvr2' && this.comfy.hosted) throw new Error('SeedVR2 runs on this PC\'s ComfyUI or your own cloud (RunPod, Modal), not on Comfy Cloud.')
    if (finish.derope) await this.deropeCheck()
    const plan = planFinish(source.plan, finish)
    plan.values['80'] = source.name
    return this.submit({ kind: 'finish', project: this.getProject(source.projectId), plan, name: source.name, parent: source.id, previewPlan: source.plan })
  }

  // ---------- Deroping (derope.js): opt-in, non-commercial ----------
  // What the window shows: accepted (the licence, settings.optIns via optInOk, set by the app and the MCP server),
  // and whether this ComfyUI has the pack's nodes and the model. Never throws.
  async deropeStatus() {
    const accepted = !!this.optInOk?.(DEROPE_ID)
    if (this.comfy.remote) return { accepted, remote: true, ready: false, missing: DEROPE_CLASSES, model: false, licence: DEROPE_LICENCE }
    const info = await this.comfy.objectInfo().catch(() => null)
    if (!info) return { accepted, down: true, ready: false, missing: DEROPE_CLASSES, model: false, licence: DEROPE_LICENCE }
    return { accepted, ...deropeReady(info), licence: DEROPE_LICENCE }
  }
  async deropeCheck() {
    if (this.comfy.remote) throw new Error('Deroping runs on this PC’s ComfyUI only.')
    if (!this.optInOk?.(DEROPE_ID)) throw Object.assign(new Error('Deroping is off. Turn it on in the finish (Deroping → Turn on), where IV Studio shows its non-commercial licence.'), { code: 'opt_in' })
    const s = await this.deropeStatus()
    if (s.missing.length) throw new Error(`ComfyUI hasn’t loaded the deroping nodes (${s.missing.join(', ')}). If you just turned deroping on, restart ComfyUI; it needs ComfyUI 0.48 or newer.`)
    if (!s.model) throw new Error(`Deroping needs ${DEROPE_CHECKPOINT} in models/h3_temporal_models. Its download is in Settings → Setup (Optional tools).`)
  }

  // ---------- LTX 2.5 (ltx.js): a second video model on this PC ----------
  // Takes are LTX's half-size pass; a finish runs take n again (same seed) and its upscale stage. The job records
  // engine 'ltx' so the window, the Library and Projects know which model made it.
  async ltxCheck() {
    notOnIvCloud(this.comfy, 'LTX 2.5')
    if (this.comfy.hosted) throw new Error('LTX 2.5 runs on this PC\'s ComfyUI or your own cloud, not on Comfy Cloud.')
    const info = await this.comfy.objectInfo().catch(() => ({}))
    if (!info.LTXVLatentUpsampler || !info.EmptyLTXVLatentVideo) throw new Error('This ComfyUI has no LTX 2.5 nodes. Update ComfyUI (Settings → Setup).')
    const listed = (node, input) => {
      const v = info[node]?.input?.required?.[input]
      return Array.isArray(v?.[0]) ? v[0] : v?.[1]?.options || []
    }
    const need = [['UNETLoader', 'unet_name', LTX_FILES.unet], ['CLIPLoader', 'clip_name', LTX_FILES.clip], ['VAELoader', 'vae_name', LTX_FILES.vae], ['VAELoader', 'vae_name', LTX_FILES.audioVae], ['LatentUpscaleModelLoader', 'model_name', LTX_FILES.upscaler]]
    const missing = need.filter(([n, i, f]) => !listed(n, i).some((x) => fileBase(x) === f)).map(([, , f]) => f)
    if (missing.length) throw new Error(`LTX 2.5 needs ${missing.join(', ')}. Download them in Settings → Setup (LTX 2.5 shots).`)
  }
  async ltxPreviews(input) {
    const { projectId, projectName, ...given } = input
    const asked = withSeed(given)
    const plan = planLtx(asked)
    await this.ltxCheck()
    const character = this.characters().find((c) => c.id === plan.request.character)
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(plan.request.prompt, character))
    const run = project.jobs.length + 1
    const name = `${slug(project.name)}_${project.id}_r${run}`
    const pics = []
    for (const f of plan.frames) pics.push(await this.comfy.upload(f, 'iv_studio/frames'))
    const graph = ltxGraph(plan, { stage: 'previews', name, pics })
    await this.makeRoom('ltx')
    const promptId = await this.comfy.submit(graph, { iv_studio: { kind: 'ltx', project: project.id, engine: LTX } })
    plan.asked = { prompt: asked.prompt, mode: plan.request.mode, media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), engine: LTX }
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId, plan: { ...plan, engine: LTX } })
  }
  async ltxFinish(source, { candidate = 1 } = {}) {
    if (!(source.outputs || []).some((o) => o.kind === 'preview' && o.candidate === Number(candidate))) throw new Error(`Take ${candidate} hasn't finished.`)
    await this.ltxCheck()
    const plan = { request: source.plan.request, resolved: source.plan.resolved }
    const name = `${source.name}_c${candidate}_final`
    const pics = []
    for (const f of source.plan.frames || []) pics.push(await this.comfy.upload(f, 'iv_studio/frames'))
    const graph = ltxGraph(plan, { stage: 'final', candidate: Number(candidate), name, pics })
    await this.makeRoom('ltx')
    const promptId = await this.comfy.submit(graph, { iv_studio: { kind: 'ltx', project: source.projectId, engine: LTX } })
    const r = source.plan.resolved
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name, parent: source.id, promptId, plan: { engine: LTX, finish: { candidate: Number(candidate), engine: LTX }, request: source.plan.request, resolved: { width: r.finalWidth, height: r.finalHeight, frames: r.frames, seconds: r.seconds, fps: r.fps } } })
  }

  // ---------- MAGI-2 (magi.js) on the person's Higgsfield API key (higgsfield.js): no ComfyUI ----------
  // higgsfieldKey: () => the key, set by the window's main process only (the MCP server has none, so a chat can't
  // spend it). Each take is one Higgsfield request; refreshJob asks Higgsfield about them and keeps each finished
  // video in the data folder's magi2 folder.
  higgsfield() {
    return (this._hf ||= new Higgsfield(() => this.higgsfieldKey?.() || null))
  }
  // higgsfieldCli: () => a HiggsfieldPlan (higgsfieldcli.js) or null, set by the window's main process only: the plan
  // route, on the person's own Higgsfield sign-in. Like the key, the MCP server has none.
  higgsfieldPlan() {
    return this.higgsfieldCli?.() || null
  }
  // falKey: () => the person's fal.ai key, set by the window's main process only (the MCP server has none, so a chat
  // can't spend it). Seedance 2.5 and Create's fal pictures run on it (fal.js).
  fal() {
    return (this._fal ||= new Fal(() => this.falKey?.() || null))
  }

  magiRequest(asked, durations = {}) {
    const { request, notes } = seedanceMentions(asked, this.cast.members())
    const unknown = notes.filter((n) => n.level === 'error')
    if (unknown.length) throw new Error(unknown.map((n) => n.message).join(' '))
    const character = request.character && request.character !== 'none' ? this.characters().find((c) => c.id === request.character) : null
    const own = character ? seedancePictures(character).filter((p) => fs.existsSync(p.file)) : []
    const plan = planMagi(request, this.characters(), { face: character ? this.facePicture(character, this.resourcesDir) : null, pictures: own, durations })
    plan.notes = [...notes.map((n) => n.message), ...plan.notes]
    return plan
  }

  planMagiRender(asked) {
    const plan = this.magiRequest({ ...asked, prompt: asked.prompt || 'x' })
    const { request, resolved } = plan
    return { resolved, groups: [], notes: plan.notes.map((message) => ({ level: 'warning', message })), mode: request.mode, engine: MAGI, finish: { width: resolved.width, height: resolved.height, seconds: resolved.seconds, fps: 24, way: 'take', engine: MAGI }, cost: plan.cost }
  }

  // spend: the window's confirm ({ approvedUsd }); a run costing more than was agreed doesn't start.
  async magiPreviews(input) {
    const { projectId, projectName, spend, ...given } = input
    const asked = withSeed(given)
    const onPlan = asked.payer === 'plan'
    const onComfy = asked.payer === 'comfy'
    if (onPlan && !this.higgsfieldPlan()) throw Object.assign(new Error('MAGI-2 on your Higgsfield plan needs Higgsfield’s CLI, signed in: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
    if (onComfy) noComfyCreditsOnIvCloud(this.comfy)
    if (onComfy && !this.partnerKey?.()) throw new Error('MAGI-2 on Comfy credits needs your Comfy.org API key: Settings → Providers → Comfy account.')
    if (!onPlan && !onComfy && !this.higgsfieldKey?.()) throw new Error('MAGI-2 runs on your Higgsfield API key: add it in Settings → Providers → Higgsfield API key (from open.higgsfield.ai → API keys).')
    // the length of each reference clip and sound, which Higgsfield limits (2 to 30 s, 30 s in all)
    const durations = {}
    for (const m of [...(asked.media || []).filter((x) => x.kind !== 'picture'), ...(asked.voiceLine ? [{ file: asked.voiceLine }] : [])]) {
      const f = m.file || m.path
      if (f && fs.existsSync(f)) durations[f] = (await probe(FFPROBE, f).catch(() => null))?.duration ?? undefined
    }
    const plan = this.magiRequest(asked, durations)
    if (onPlan) return this.magiPlanPreviews(plan, asked, { projectId, projectName, spend })
    if (onComfy) return this.magiComfyPreviews(plan, asked, { projectId, projectName, spend })
    if (!(Number(spend?.approvedUsd) + 1e-9 >= plan.cost.usd)) throw Object.assign(new Error(`MAGI-2 costs $${plan.cost.usd.toFixed(2)} on your Higgsfield key, and that hasn't been agreed. Start it from Create, which asks first.`), { code: 'spend_not_approved' })
    const character = this.characters().find((c) => c.id === plan.request.character)
    // an existing shot is checked first; a new one is made only once Higgsfield has taken a take (no empty shots)
    if (projectId) this.getProject(projectId)
    const hf = this.higgsfield()
    // the references go up once and every take names them
    const urls = { pictures: [], videos: [], audios: [] }
    for (const k of ['pictures', 'videos', 'audios']) for (const f of plan.refs[k]) urls[k].push(await hf.upload(f))
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: MAGI, audio: asked.audio }
    // takes start one after another (Higgsfield runs one MAGI-2 request at a time per account and queues the rest);
    // a take that won't start is recorded as failed, the takes already started keep going
    const takes = []
    for (let n = 1; n <= plan.resolved.previews; n++) {
      try {
        takes.push({ candidate: n, requestId: await hf.submit(plan.endpoint, magiInput(plan, n, urls)), status: 'queued', seed: plan.resolved.seeds[n - 1] })
      } catch (err) {
        if (!takes.length) throw err
        takes.push({ candidate: n, requestId: null, status: 'failed', error: err.message, seed: plan.resolved.seeds[n - 1] })
      }
    }
    const started = takes.filter((t) => t.requestId).length
    const cost = { usd: Math.round(plan.cost.perTake * started * 100) / 100, provider: 'higgsfield' }
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const name = `${slug(project.name)}_${project.id}_r${project.jobs.length + 1}`
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId: null, plan: { engine: MAGI, endpoint: plan.endpoint, route: plan.route, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes, takes, cost } })
  }

  // The plan route: Higgsfield's CLI prices the take first (free), and the run starts only if the window agreed to at
  // least that many credits. Each take is one CLI job; the CLI uploads local references itself.
  async magiPlanPreviews(plan, asked, { projectId, projectName, spend }) {
    const cli = this.higgsfieldPlan()
    const approved = Number(spend?.approvedCredits)
    if (!(approved + 1e-9 >= plan.cost.credits)) throw Object.assign(new Error(`MAGI-2 costs ${plan.cost.credits} credits on your Higgsfield plan, and that hasn't been agreed. Start it from Create, which asks first.`), { code: 'spend_not_approved' })
    const perTake = await cli.cost(costParams(magiCliParams(plan, 1)))
    if (perTake * plan.resolved.previews > approved + 1e-9) throw Object.assign(new Error(`Higgsfield now asks ${perTake * plan.resolved.previews} credits for this, more than the ${approved} agreed. Nothing was started; check the price and try again.`), { code: 'spend_not_approved' })
    const character = this.characters().find((c) => c.id === plan.request.character)
    if (projectId) this.getProject(projectId)
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: MAGI, audio: asked.audio, payer: 'plan' }
    const takes = []
    for (let n = 1; n <= plan.resolved.previews; n++) {
      try {
        takes.push({ candidate: n, requestId: await cli.create(magiCliParams(plan, n)), status: 'queued', seed: plan.resolved.seeds[n - 1] })
      } catch (err) {
        if (!takes.length) throw err
        takes.push({ candidate: n, requestId: null, status: 'failed', error: err.message, seed: plan.resolved.seeds[n - 1] })
      }
    }
    const started = takes.filter((t) => t.requestId).length
    const cost = { credits: Math.round(perTake * started * 100) / 100, provider: 'higgsfield-plan' }
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const name = `${slug(project.name)}_${project.id}_r${project.jobs.length + 1}`
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId: null, plan: { engine: MAGI, payer: 'plan', route: plan.route, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes, takes, cost } })
  }

  // The Comfy route: ComfyUI's MAGI-2 partner nodes on the person's Comfy.org credits. Priced by ComfyUI and confirmed
  // in the window like Seedance (Comfy.submit refuses a run costing more than was agreed); the takes come back from
  // ComfyUI like Seedance's and are final as they are.
  async magiComfyPreviews(plan, asked, { projectId, projectName, spend }) {
    const key = this.partnerKey()
    const character = this.characters().find((c) => c.id === plan.request.character)
    // the price is agreed before anything is made: a refused run leaves no empty shot (Comfy.submit checks it again)
    const quote = await this.magiBuild(plan, 'price', { stage: false })
    checkSpend(await priceGraph(quote.graph, quote.info), spend)
    if (projectId) this.getProject(projectId)
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const name = `${slug(project.name)}_${project.id}_r${project.jobs.length + 1}`
    const { graph } = await this.magiBuild(plan, name)
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: MAGI, audio: asked.audio, payer: 'comfy' }
    const promptId = await this.comfy.submit(graph, { api_key_comfy_org: key, iv_studio: { kind: 'previews', project: project.id, engine: MAGI } }, { spend })
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId, plan: { engine: MAGI, payer: 'comfy', route: plan.route, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes, cost: this.comfy.lastPrice || null } })
  }

  // MAGI-2's graph, with the references staged into ComfyUI (or, to price it, only named).
  async magiBuild(plan, name, { stage = true } = {}) {
    const put = (f) => (stage ? this.stage(f, 'magi2') : Promise.resolve(path.basename(f || '')))
    const staged = { pictures: [], videos: [], audios: [] }
    for (const k of Object.keys(staged)) for (const f of plan.refs[k]) staged[k].push(await put(f))
    const cls = MAGI_NODES[plan.route]
    const info = await infoFor(this.comfy, { a: { class_type: cls }, b: { class_type: 'SaveVideo' }, d: { class_type: 'LoadImage' }, e: { class_type: 'LoadVideo' }, f: { class_type: 'LoadAudio' } })
    if (!info[cls]) throw new Error('This ComfyUI has no MAGI-2 nodes. MAGI-2 on Comfy credits needs a newer ComfyUI (Settings → Setup → Updates).')
    const graph = magiGraph(plan, staged, info, name, fillDefaults)
    if (stage) {
      const problems = graphProblems(graph, info)
      if (problems.length) throw new Error(`Internal graph error: ${problems.join('; ')}`)
    }
    return { graph, info }
  }

  // ---------- Anime (anime.js): one look for every scene, on every online model and provider ----------
  // The look checked and worded into the prompt (once). Only the online models: Kling 4.5, Seedance 2.5, MAGI-2,
  // HappyWan and Muse Video 2.
  withAnime(input) {
    if (!input?.anime) return input
    if (!ANIME_ENGINES.includes(input.engine)) throw new Error('Anime scenes run on Kling 4.5, Seedance 2.5, MAGI-2, HappyWan or Muse Video 2.')
    const look = animeLook(input.anime)
    return { ...input, anime: look, ...(input.prompt ? { prompt: animePrompt(input.prompt, look) } : {}) }
  }

  // An anime job's look: its own request's, or (a finish) the job it finishes.
  animeOf(job) {
    const own = job?.plan?.request?.anime || job?.plan?.anime
    if (own) return own
    if (job?.parent) {
      try {
        return this.getJob(job.parent)?.plan?.request?.anime || null
      } catch {
        return null
      }
    }
    return null
  }

  // A take re-timed to the look's drawings per second (and its sound kept or dropped) on this PC: x.mp4 -> x_anime.mp4
  // beside it, the original kept. Returns the file to show; the original when there's nothing to do or ffmpeg fails.
  async animeTake(file, look) {
    if (!look || !file) return file
    const out = animeFileOf(file)
    const args = animeFfmpegArgs(file, out, look)
    if (!args) return file
    if (fs.existsSync(out)) return out
    try {
      await new Promise((done, fail) => {
        const p = spawn(FFMPEG, args, { windowsHide: true })
        let err = ''
        p.stderr.on('data', (d) => (err += d))
        p.on('error', fail)
        p.on('close', (code) => (code === 0 ? done() : fail(new Error(err.trim().split('\n').pop() || String(code)))))
      })
      return out
    } catch (err) {
      fs.rmSync(out, { force: true })
      // the take stays as the model made it; the anime look is only missing its held drawings
      void err
      return file
    }
  }

  // A ComfyUI job's takes and final, re-timed (Seedance 2.5, MAGI-2 and HappyWan on Comfy credits, kept locally first).
  async animeOutputs(job) {
    const look = this.animeOf(job)
    for (const o of job.outputs || []) {
      if (!['preview', 'final'].includes(o.kind) || !o.path || o.animeFrom || !fs.existsSync(o.path)) continue
      const file = await this.animeTake(o.path, look)
      if (file !== o.path) Object.assign(o, { animeFrom: o.path, path: file, filename: path.basename(file), url: localFileUrl(file) })
    }
  }

  // Asks Higgsfield about each take still going; a finished one is downloaded into the data folder. MAGI-2 on the
  // plan or a key, and Seedance 2.5 on the plan, run this way (onHiggsfield).
  async refreshMagi(job) {
    const onPlan = (job.plan.payer || job.plan.request?.payer) === 'plan'
    const hf = onPlan ? this.higgsfieldPlan() : this.higgsfield()
    if (!hf) return this.publicJob({ ...job, note: 'Higgsfield’s CLI isn’t set up here, so these takes can’t be checked yet (Settings → Providers).' })
    const takes = job.plan.takes || []
    let note = null
    for (const t of takes) {
      if (!t.requestId || ['completed', 'failed', 'nsfw', 'cancelled'].includes(t.status)) continue
      try {
        const s = onPlan ? await hf.get(t.requestId) : await hf.status(t.requestId)
        t.status = s.status
        if (s.error) t.error = String(s.error).slice(0, 500)
        if (s.status === 'completed') {
          if (!s.videoUrl) throw new Error('Higgsfield finished the take but gave no video address.')
          const file = path.join(this.dataDir, ENGINE_FOLDER[job.plan.engine] || 'magi2', `${job.name}_${job.kind === 'finish' ? 'final' : `c${t.candidate}`}.mp4`)
          if (!fs.existsSync(file)) await hfDownload(s.videoUrl, file)
          t.file = await this.animeTake(file, this.animeOf(job))
        }
      } catch (err) {
        // a take that finished but didn't download is asked about again next time
        if (t.status === 'completed' && !t.file) t.status = 'in_progress'
        note = err.message
      }
    }
    const status = jobStatusOf(takes)
    const out = { ...job, plan: { ...job.plan, takes }, status }
    // a Kling 4.5 draft's Higgsfield job id is what finishes it at 1080p (draft_job_id); a finish job's take is the final
    const draftOf = (t) => (job.plan.engine === KLING && job.plan.resolved?.draft ? { draftTaskId: t.requestId } : {})
    out.outputs =
      job.kind === 'finish'
        ? takes.filter((t) => t.file).map((t) => ({ kind: 'final', path: t.file, filename: path.basename(t.file), url: localFileUrl(t.file) }))
        : takes.filter((t) => t.file).map((t) => ({ kind: 'preview', candidate: t.candidate, seed: t.seed, path: t.file, filename: path.basename(t.file), url: localFileUrl(t.file), ...draftOf(t) }))
    if (['success', 'error', 'cancelled'].includes(status)) {
      out.finishedAt = now()
      out.seconds = Math.max(1, Math.round((Date.parse(out.finishedAt) - Date.parse(job.createdAt)) / 1000))
      const problems = takes.map((t) => takeError(t, ENGINE_LABEL[job.plan.engine] || MAGI_LABEL)).filter(Boolean)
      if (problems.length) out[status === 'success' ? 'note' : 'error'] = problems.join(' ')
    }
    writeJson(this.jobFile(job.id), out)
    return this.publicJob(note && !['success', 'error', 'cancelled'].includes(status) ? { ...out, note } : out)
  }

  // Higgsfield cancels a take only while it waits in its queue; one already rendering finishes (and is charged).
  async cancelMagi(job) {
    // Higgsfield's CLI has no cancel: a take on the plan finishes and is charged
    if ((job.plan.payer || job.plan.request?.payer) === 'plan') return { job: await this.refreshMagi(job).catch(() => this.publicJob(job)), result: 'Higgsfield’s CLI can’t stop a take: it finishes on your plan' }
    const hf = this.higgsfield()
    let stopped = 0
    let going = 0
    for (const t of job.plan.takes || []) {
      if (!t.requestId || !['queued', 'in_progress'].includes(t.status)) continue
      if (t.status === 'queued' && (await hf.cancel(t.requestId))) (t.status = 'cancelled'), stopped++
      else going++
    }
    job.status = jobStatusOf(job.plan.takes || [])
    if (job.status === 'cancelled') job.finishedAt = now()
    writeJson(this.jobFile(job.id), job)
    const result = !going ? 'removed from queue' : stopped ? `cancelled ${stopped}; ${going} already rendering will finish` : 'already rendering: Higgsfield finishes it'
    return { job: going ? await this.refreshMagi(job).catch(() => this.publicJob(job)) : this.publicJob(job), result }
  }

  magiFinishPlan(source) {
    const r = source.plan.resolved
    return { width: r.width, height: r.height, seconds: r.seconds, fps: 24, way: 'take', engine: MAGI }
  }

  // A MAGI-2 take is final as it is (1080p): "finishing" it records it as the shot's final, free and at once.
  async magiFinish(source, { candidate = 1 } = {}) {
    const take = (source.outputs || []).find((o) => o.kind === 'preview' && o.candidate === Number(candidate))
    if (!take) throw new Error(`Take ${candidate} hasn't finished.`)
    const final = { ...take, kind: 'final' }
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name: source.name, parent: source.id, promptId: null, status: 'success', outputs: [final], plan: { engine: MAGI, finish: { candidate: Number(candidate), way: 'take' }, request: source.plan.request, resolved: this.magiFinishPlan(source) } })
  }

  // ---------- HappyWan (happywan.js): on the person's Higgsfield plan, fal.ai key or Comfy credits ----------
  // No key reaches the MCP server (higgsfieldCli, falKey and partnerKey are set by the window's main process), so a
  // chat can't start or pay for a HappyWan take. Every route is priced first and starts only within what the window's
  // confirm agreed to; nothing is ever sent again on its own (a retry could be a second charge).
  happyWanRequest(asked, durations = {}) {
    const { request, notes } = seedanceMentions(asked, this.cast.members())
    const unknown = notes.filter((n) => n.level === 'error')
    if (unknown.length) throw new Error(unknown.map((n) => n.message).join(' '))
    const character = request.character && request.character !== 'none' ? this.characters().find((c) => c.id === request.character) : null
    const own = character ? seedancePictures(character).filter((p) => fs.existsSync(p.file)) : []
    const plan = planHappyWan(request, this.characters(), { face: character ? this.facePicture(character, this.resourcesDir) : null, pictures: own, durations })
    plan.notes = [...notes.map((n) => n.message), ...plan.notes]
    return plan
  }

  planHappyWanRender(asked) {
    const plan = this.happyWanRequest({ ...asked, prompt: asked.prompt || 'x' })
    const { request, resolved } = plan
    return { resolved, groups: [], notes: plan.notes.map((message) => ({ level: 'warning', message })), mode: request.mode, engine: HAPPYWAN, finish: { width: resolved.width, height: resolved.height, seconds: resolved.seconds, fps: 24, way: 'take', engine: HAPPYWAN }, cost: plan.cost }
  }

  // The seconds of each reference clip and sound, by file (HappyWan takes 2 to 45 s each, 45 s in all per kind).
  async refDurations(asked) {
    const durations = {}
    for (const m of [...(asked.media || []).filter((x) => x.kind !== 'picture'), ...(asked.voiceLine ? [{ file: asked.voiceLine }] : [])]) {
      const f = m.file || m.path
      if (f && fs.existsSync(f)) durations[f] = (await probe(FFPROBE, f).catch(() => null))?.duration ?? undefined
    }
    return durations
  }

  // What Higgsfield's CLI is asked to price: without pictures and sounds (they don't change its price, and asking
  // with them would upload them), but with reference clips, which may.
  happyWanPriceArgs(plan) {
    const args = happyWanCliParams(plan)
    return plan.refs.videos.length ? args : costParams(args)
  }

  // Create's price line and the confirm: Higgsfield's CLI price on the plan, fal's list price on a fal key, ComfyUI's
  // own price on Comfy credits.
  async happyWanPrice(asked) {
    const plan = this.happyWanRequest({ ...asked, prompt: asked.prompt || 'x' })
    if (plan.request.payer === 'plan') {
      const cli = this.higgsfieldPlan()
      if (!cli) throw Object.assign(new Error('Sign in to Higgsfield first: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
      return happyWanQuote(plan, { perTakeCredits: await cli.cost(this.happyWanPriceArgs(plan), HAPPYWAN_HF) })
    }
    if (plan.request.payer === 'fal') return happyWanQuote(plan, { refSeconds: await this.refClipSeconds(plan) })
    const { graph, info } = await this.happyWanBuild(plan, 'price', { stage: false })
    // with reference clips ComfyUI shows only a rate: the price is worked out from it here (happywan.js)
    return plan.refs.videos.length ? happyWanComfyQuote(plan, await this.refClipSeconds(plan)) : priceGraph(graph, info)
  }

  // spend: the window's confirm ({ approvedCredits } on the plan, { approvedUsd } on fal and Comfy credits).
  async happyWanPreviews(input) {
    const { projectId, projectName, spend, ...given } = input
    const asked = withSeed(given)
    const payer = HAPPYWAN_PAYERS.includes(asked.payer) ? asked.payer : asked.payer === 'key' ? 'key' : 'plan'
    if (payer === 'plan' && !this.higgsfieldPlan()) throw Object.assign(new Error('HappyWan on your Higgsfield plan needs Higgsfield’s CLI, signed in: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
    if (payer === 'fal' && !this.falKey?.()) throw Object.assign(new Error('HappyWan on fal.ai needs your fal.ai key: Settings → Providers → + Add provider → fal.ai.'), { code: 'no_key' })
    if (payer === 'comfy') noComfyCreditsOnIvCloud(this.comfy)
    if (payer === 'comfy' && !this.partnerKey?.()) throw new Error('HappyWan on Comfy credits needs your Comfy.org API key: Settings → Providers → Comfy account.')
    const plan = this.happyWanRequest({ ...asked, payer }, await this.refDurations(asked))
    const { previews } = plan.resolved
    const character = this.characters().find((c) => c.id === plan.request.character)
    // an existing shot is checked first; a new one is made only once a take has started (no empty shots)
    if (projectId) this.getProject(projectId)
    const project = () => (projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character)))
    const nameOf = (p) => `${slug(p.name)}_${p.id}_r${p.jobs.length + 1}`
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: HAPPYWAN, tier: plan.request.tier, audio: asked.audio, payer }
    const kept = { engine: HAPPYWAN, payer, route: plan.route, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes }
    // takes start one after another; a take that won't start is recorded as failed, the ones already started go on
    const startTakes = async (start) => {
      const takes = []
      for (let n = 1; n <= previews; n++) {
        try {
          takes.push({ candidate: n, ...(await start(n)), status: 'queued', seed: plan.resolved.seeds[n - 1] })
        } catch (err) {
          if (!takes.length) throw err
          takes.push({ candidate: n, requestId: null, status: 'failed', error: err.message, seed: plan.resolved.seeds[n - 1] })
        }
      }
      return takes
    }

    if (payer === 'plan') {
      // Higgsfield's own price, asked again now (free): the run starts only within the credits agreed
      const cli = this.higgsfieldPlan()
      const approved = Number(spend?.approvedCredits)
      const perTake = await cli.cost(this.happyWanPriceArgs(plan), HAPPYWAN_HF)
      const total = Math.round(perTake * previews * 100) / 100
      if (!(approved + 1e-9 >= total)) throw Object.assign(new Error(`HappyWan costs ${total} credits on your Higgsfield plan${Number.isFinite(approved) ? `, more than the ${approved} agreed` : ', and that hasn’t been agreed'}. Nothing was started; start it from Create, which asks first.`), { code: 'spend_not_approved' })
      const takes = await startTakes(async () => ({ requestId: await cli.create(happyWanCliParams(plan), HAPPYWAN_HF) }))
      const started = takes.filter((t) => t.requestId).length
      const p = project()
      return this.recordJob({ kind: 'previews', projectId: p.id, name: nameOf(p), promptId: null, plan: { ...kept, takes, cost: { credits: Math.round(perTake * started * 100) / 100, provider: 'higgsfield-plan' } } })
    }

    if (payer === 'fal') {
      const quote = happyWanQuote(plan, { refSeconds: await this.refClipSeconds(plan) })
      if (!(Number(spend?.approvedUsd) + 1e-9 >= quote.max)) throw Object.assign(new Error(`HappyWan costs $${quote.max.toFixed(2)} on your fal.ai key, and that hasn't been agreed. Start it from Create, which asks first.`), { code: 'spend_not_approved' })
      const fal = this.fal()
      // the references go up once and every take names them
      const urls = { pictures: [], videos: [], audios: [] }
      for (const k of ['pictures', 'videos', 'audios']) for (const f of plan.refs[k]) urls[k].push(await fal.upload(f))
      const { endpoint, input } = happyWanFalInput(plan, urls)
      const takes = await startTakes(async () => ({ endpoint, ...(await fal.submit(endpoint, input)) }))
      const started = takes.filter((t) => t.requestId).length
      const p = project()
      return this.recordJob({ kind: 'previews', projectId: p.id, name: nameOf(p), promptId: null, plan: { ...kept, takes, cost: { usd: Math.round(quote.perTake * started * 100) / 100, provider: 'fal' } } })
    }

    if (payer === 'comfy') {
      // ComfyUI's HappyWan partner nodes: priced by ComfyUI and agreed before anything is made (Comfy.submit checks
      // it again); the takes come back from ComfyUI like MAGI-2's
      const key = this.partnerKey()
      const quote = await this.happyWanBuild(plan, 'price', { stage: false })
      // with reference clips ComfyUI's price is only a rate: the take starts only within the price worked out from it
      // (ComfyUI is then told that rate was seen and agreed); without, ComfyUI's own price, as for every partner node
      const clipQuote = plan.refs.videos.length ? happyWanComfyQuote(plan, await this.refClipSeconds(plan)) : null
      if (clipQuote && !(Number(spend?.approvedUsd) + 0.005 >= clipQuote.max)) throw Object.assign(new Error(`HappyWan with reference clips costs ${clipQuote.label.replace(' on your Comfy credits', '')} on your Comfy credits; only $${(Number(spend?.approvedUsd) || 0).toFixed(2)} was agreed to.`), { code: 'needs_confirm', price: clipQuote })
      if (!clipQuote) checkSpend(await priceGraph(quote.graph, quote.info), spend)
      const agreed = clipQuote ? { ...spend, unknownOk: true } : spend
      const p = project()
      const name = nameOf(p)
      const { graph } = await this.happyWanBuild(plan, name)
      const promptId = await this.comfy.submit(graph, { api_key_comfy_org: key, iv_studio: { kind: 'previews', project: p.id, engine: HAPPYWAN } }, { spend: agreed })
      return this.recordJob({ kind: 'previews', projectId: p.id, name, promptId, plan: { ...kept, cost: clipQuote ? { usd: clipQuote.max, label: clipQuote.label, rate: false } : this.comfy.lastPrice || null } })
    }
    throw new Error('Higgsfield’s API doesn’t offer HappyWan yet. Use your Higgsfield plan, your fal.ai key or your Comfy account.')
  }

  // HappyWan's graph, with the references staged into ComfyUI (or, to price it, only named).
  async happyWanBuild(plan, name, { stage = true } = {}) {
    const put = (f) => (stage ? this.stage(f, 'happywan') : Promise.resolve(path.basename(f || '')))
    const staged = { pictures: [], videos: [], audios: [] }
    for (const k of Object.keys(staged)) for (const f of plan.refs[k]) staged[k].push(await put(f))
    const cls = HAPPYWAN_NODES[plan.route]
    const info = await infoFor(this.comfy, { a: { class_type: cls }, b: { class_type: 'SaveVideo' }, d: { class_type: 'LoadImage' }, e: { class_type: 'LoadVideo' }, f: { class_type: 'LoadAudio' } })
    if (!info[cls]) throw new Error('This ComfyUI has no HappyWan nodes yet. HappyWan on Comfy credits needs a ComfyUI from 7 December 2026 or newer (Settings → ComfyUI updates).')
    const graph = happyWanGraph(plan, staged, info, name, fillDefaults)
    if (stage) {
      const problems = graphProblems(graph, info)
      if (problems.length) throw new Error(`Internal graph error: ${problems.join('; ')}`)
    }
    return { graph, info }
  }

  happyWanFinishPlan(source) {
    const r = source.plan.resolved
    return { width: r.width, height: r.height, seconds: r.seconds, fps: 24, way: 'take', engine: HAPPYWAN }
  }

  // A HappyWan take is final as it is: "finishing" it records it as the shot's final, free and at once.
  async happyWanFinish(source, { candidate = 1 } = {}) {
    const take = (source.outputs || []).find((o) => o.kind === 'preview' && o.candidate === Number(candidate))
    if (!take) throw new Error(`Take ${candidate} hasn't finished.`)
    const final = { ...take, kind: 'final' }
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name: source.name, parent: source.id, promptId: null, status: 'success', outputs: [final], plan: { engine: HAPPYWAN, finish: { candidate: Number(candidate), way: 'take' }, request: source.plan.request, resolved: this.happyWanFinishPlan(source) } })
  }

  // ---------- Kling 4.5 (kling.js) and Muse Video 2 (muse.js): on the person's Higgsfield plan or fal.ai key ----------
  // The same rules as HappyWan: no key reaches the MCP server, every route is priced first and starts only within what
  // the window's confirm agreed to, and nothing is ever sent again on its own (a retry could be a second charge).
  // Kling hunts with 480p drafts; the picked draft is finished at 1080p by its draft id (klingFinish), a paid finish
  // with its own price and confirm, like Seedance's Draft to Final.
  onlineRequest(engine, asked, durations = {}) {
    const { request, notes } = seedanceMentions(asked, this.cast.members())
    const unknown = notes.filter((n) => n.level === 'error')
    if (unknown.length) throw new Error(unknown.map((n) => n.message).join(' '))
    const character = request.character && request.character !== 'none' ? this.characters().find((c) => c.id === request.character) : null
    const own = character ? seedancePictures(character).filter((p) => fs.existsSync(p.file)) : []
    const opts = { face: character ? this.facePicture(character, this.resourcesDir) : null, pictures: own, durations }
    const plan = engine === KLING ? planKling(request, this.characters(), opts) : planMuse(request, this.characters(), opts)
    plan.notes = [...notes.map((n) => n.message), ...plan.notes]
    return plan
  }

  planOnlineRender(engine, asked) {
    const plan = this.onlineRequest(engine, { ...asked, prompt: asked.prompt || 'x' })
    const { request, resolved } = plan
    const finish = engine === KLING && resolved.draft ? { ...sizeOf(1080, request.aspect), seconds: resolved.seconds, fps: 24, way: 'kling', engine } : { width: resolved.width, height: resolved.height, seconds: resolved.seconds, fps: 24, way: 'take', engine }
    return { resolved, groups: [], notes: plan.notes.map((message) => ({ level: 'warning', message })), mode: request.mode, engine, finish, cost: plan.cost }
  }

  // What Higgsfield's CLI is asked to price: without pictures and sounds (they don't change its price, and asking with
  // them would upload them); a Muse Continue goes with its clip (costParams keeps video_extend's media).
  onlineCli(plan) {
    return plan.engine === KLING ? { hf: KLING_HF, args: klingCliParams(plan) } : { hf: MUSE_HF, args: museCliParams(plan) }
  }

  // The seconds of a Muse Continue clip (fal bills it), 0 for anything else
  async museClipSeconds(plan) {
    return plan.engine === MUSE && (plan.route === 'continue' || plan.route === 'edit') ? (await probe(FFPROBE, plan.refs.videos[0]).catch(() => null))?.duration || 0 : 0
  }

  onlineQuote(plan, given) {
    return plan.engine === KLING ? klingQuote(plan, given) : museQuote(plan, given)
  }

  // Create's price line and the confirm: Higgsfield's CLI price on the plan, fal's list price on a fal key.
  async onlinePrice(engine, asked) {
    const plan = this.onlineRequest(engine, { ...asked, prompt: asked.prompt || 'x' })
    if (plan.request.payer === 'plan') {
      const cli = this.higgsfieldPlan()
      if (!cli) throw Object.assign(new Error('Sign in to Higgsfield first: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
      const { hf, args } = this.onlineCli(plan)
      return this.onlineQuote(plan, { perTakeCredits: await cli.cost(costParams(args), hf) })
    }
    return this.onlineQuote(plan, { clipSeconds: await this.museClipSeconds(plan) })
  }

  // spend: the window's confirm ({ approvedCredits } on the plan, { approvedUsd } on fal).
  async onlinePreviews(engine, input) {
    const label = engine === KLING ? KLING_LABEL : MUSE_LABEL
    const payers = engine === KLING ? KLING_PAYERS : MUSE_PAYERS
    const { projectId, projectName, spend, ...given } = input
    const asked = withSeed(given)
    if (asked.payer && !payers.includes(asked.payer)) this.onlineRequest(engine, asked) // says why (no API key or Comfy route)
    const payer = payers.includes(asked.payer) ? asked.payer : 'plan'
    if (payer === 'plan' && !this.higgsfieldPlan()) throw Object.assign(new Error(`${label} on your Higgsfield plan needs Higgsfield’s CLI, signed in: Settings → Providers → Higgsfield plan.`), { code: 'no_cli' })
    if (payer === 'fal' && !this.falKey?.()) throw Object.assign(new Error(`${label} on fal.ai needs your fal.ai key: Settings → Providers → + Add provider → fal.ai.`), { code: 'no_key' })
    const plan = this.onlineRequest(engine, { ...asked, payer }, await this.refDurations(asked))
    const { previews } = plan.resolved
    const character = this.characters().find((c) => c.id === plan.request.character)
    // an existing shot is checked first; a new one is made only once a take has started (no empty shots)
    if (projectId) this.getProject(projectId)
    const project = () => (projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character)))
    const nameOf = (p) => `${slug(p.name)}_${p.id}_r${p.jobs.length + 1}`
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine, tier: plan.request.tier, promptMode: plan.request.promptMode || undefined, payer }
    const kept = { engine, payer, route: plan.route, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes }
    // takes start one after another; a take that won't start is recorded as failed, the ones already started go on
    const startTakes = async (start) => {
      const takes = []
      for (let n = 1; n <= previews; n++) {
        try {
          takes.push({ candidate: n, ...(await start(n)), status: 'queued', seed: plan.resolved.seeds[n - 1] })
        } catch (err) {
          if (!takes.length) throw err
          takes.push({ candidate: n, requestId: null, status: 'failed', error: err.message, seed: plan.resolved.seeds[n - 1] })
        }
      }
      return takes
    }

    if (payer === 'plan') {
      // Higgsfield's own price, asked again now (free): the run starts only within the credits agreed
      const cli = this.higgsfieldPlan()
      const { hf, args } = this.onlineCli(plan)
      const approved = Number(spend?.approvedCredits)
      const perTake = await cli.cost(costParams(args), hf)
      const total = Math.round(perTake * previews * 100) / 100
      if (!(approved + 1e-9 >= total)) throw Object.assign(new Error(`${label} costs ${total} credits on your Higgsfield plan${Number.isFinite(approved) ? `, more than the ${approved} agreed` : ', and that hasn’t been agreed'}. Nothing was started; start it from Create, which asks first.`), { code: 'spend_not_approved' })
      // Kling: one job a take (Higgsfield's batch_size is 1 only); its job id is the draft id a 1080p finish needs
      const takes = await startTakes(async () => ({ requestId: await cli.create(args, hf) }))
      const started = takes.filter((t) => t.requestId).length
      const p = project()
      return this.recordJob({ kind: 'previews', projectId: p.id, name: nameOf(p), promptId: null, plan: { ...kept, takes, cost: { credits: Math.round(perTake * started * 100) / 100, provider: 'higgsfield-plan' } } })
    }

    const quote = this.onlineQuote(plan, { clipSeconds: await this.museClipSeconds(plan) })
    if (!(Number(spend?.approvedUsd) + 1e-9 >= quote.max)) throw Object.assign(new Error(`${label} costs $${quote.max.toFixed(2)} on your fal.ai key, and that hasn't been agreed. Start it from Create, which asks first.`), { code: 'spend_not_approved' })
    const fal = this.fal()
    // the references go up once and every take names them
    const urls = { pictures: [], videos: [], audios: [] }
    for (const k of ['pictures', 'videos', 'audios']) for (const f of plan.refs[k]) urls[k].push(await fal.upload(f))
    const { endpoint, input: body } = engine === KLING ? klingFalInput(plan, urls) : museFalInput(plan, urls)
    const takes = await startTakes(async () => ({ endpoint, ...(await fal.submit(endpoint, body)) }))
    const started = takes.filter((t) => t.requestId).length
    const p = project()
    return this.recordJob({ kind: 'previews', projectId: p.id, name: nameOf(p), promptId: null, plan: { ...kept, takes, cost: { usd: Math.round(quote.perTake * started * 100) / 100, provider: 'fal' } } })
  }

  // Kling: way 'kling' finishes a draft at 1080p (paid); way 'take' keeps the take as it is (free). Muse: the take.
  onlineFinishPlan(source, finish = {}) {
    const { resolved: r, request, engine } = source.plan
    const way = engine === KLING && r.draft ? finish.way || 'kling' : 'take'
    if (way === 'kling') return { ...sizeOf(1080, request.aspect), seconds: r.seconds, fps: 24, way, engine }
    return { width: r.width, height: r.height, seconds: r.seconds, fps: 24, way: 'take', engine }
  }

  // What finishing a Kling draft at 1080p costs: fal's list price, or Higgsfield's CLI price for this very draft
  // (free to ask; it refuses to price a draft it doesn't have, so the plan's price is never a guess).
  async klingFinalPrice(source, { candidate = 1, upscale = false } = {}) {
    if (source.plan.payer === 'fal') return klingFinalQuote(source)
    const take = (source.outputs || []).find((o) => o.kind === 'preview' && o.candidate === Number(candidate))
    if (!take?.draftTaskId) throw new Error(`Take ${candidate} has no finished draft yet.`)
    const cli = this.higgsfieldPlan()
    if (!cli) throw Object.assign(new Error('This draft was made on your Higgsfield plan: sign in again in Settings → Providers → Higgsfield plan to finish it.'), { code: 'no_cli' })
    return klingFinalQuote(source, { credits: await cli.cost(klingFinalCliParams(take.draftTaskId, { upscale }), KLING_HF) })
  }

  // Finishing a Kling 4.5 or Muse Video 2 take. A Kling draft goes to 1080p by its draft id, on the provider it was
  // made on, within what the window agreed; the draft stays in the shot as its take and the 1080p video is the final.
  async onlineFinish(source, { candidate = 1, way, spend, upscale = false } = {}) {
    const engine = source.plan.engine
    const take = (source.outputs || []).find((o) => o.kind === 'preview' && o.candidate === Number(candidate))
    if (!take) throw new Error(`Take ${candidate} hasn't finished.`)
    const resolved = this.onlineFinishPlan(source, { way })
    if (resolved.way === 'take') {
      const final = { ...take, kind: 'final' }
      delete final.candidate
      return this.recordJob({ kind: 'finish', projectId: source.projectId, name: source.name, parent: source.id, promptId: null, status: 'success', outputs: [final], plan: { engine, finish: { candidate: Number(candidate), way: 'take' }, request: source.plan.request, resolved } })
    }
    if (!take.draftTaskId) throw new Error('That take has no draft id, so Kling 4.5 can’t finish it. Use it as it is, or make it again.')
    const quote = await this.klingFinalPrice(source, { candidate, upscale })
    const name = `${source.name}_c${candidate}`
    const finish = { candidate: Number(candidate), way: 'kling', ...(upscale ? { upscale: true } : {}) }
    if (source.plan.payer === 'fal') {
      // fal's draft-to-video, on the same fal account the draft was made on (fal keeps a draft 14 days)
      if (!this.falKey?.()) throw new Error('This draft was made on fal.ai: add your fal.ai key in Settings → Providers to finish it.')
      if (!(Number(spend?.approvedUsd) + 1e-9 >= quote.max)) throw Object.assign(new Error(`Finishing it at 1080p costs $${quote.max.toFixed(2)} on your fal.ai key, and that hasn't been agreed.`), { code: 'spend_not_approved' })
      const { endpoint, input } = klingFalFinal(take.draftTaskId)
      const sent = await this.fal().submit(endpoint, input)
      const takes = [{ candidate: Number(candidate), endpoint, ...sent, status: 'queued' }]
      return this.recordJob({ kind: 'finish', projectId: source.projectId, name, parent: source.id, promptId: null, plan: { engine, payer: 'fal', finish, request: source.plan.request, resolved, takes, cost: { usd: quote.max, provider: 'fal' } } })
    }
    if (!(Number(spend?.approvedCredits) + 1e-9 >= quote.credits)) throw Object.assign(new Error(`Finishing it at 1080p costs ${quote.credits} credits on your Higgsfield plan, and that hasn’t been agreed.`), { code: 'spend_not_approved' })
    const requestId = await this.higgsfieldPlan().create(klingFinalCliParams(take.draftTaskId, { upscale }), KLING_HF)
    const takes = [{ candidate: Number(candidate), requestId, status: 'queued' }]
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name, parent: source.id, promptId: null, plan: { engine, payer: 'plan', finish, request: source.plan.request, resolved, takes, cost: { credits: quote.credits, provider: 'higgsfield-plan' } } })
  }

  // ---------- Seedance 2.5 (seedance.js): the same shots on ComfyUI's ByteDance partner nodes ----------
  // partnerKey: () => the person's Comfy.org API key (the app's sealed key, or the MCP server's environment).
  seedanceRequest(asked) {
    const { request, notes } = seedanceMentions(asked, this.cast.members())
    const unknown = notes.filter((n) => n.level === 'error')
    if (unknown.length) throw new Error(unknown.map((n) => n.message).join(' '))
    const character = request.character && request.character !== 'none' ? this.characters().find((c) => c.id === request.character) : null
    // the character's pictures from their bible (bible.js): face, three-quarter and full body first
    const own = character ? seedancePictures(character).filter((p) => fs.existsSync(p.file)) : []
    const plan = planSeedance(request, this.characters(), { face: character ? this.facePicture(character, this.resourcesDir) : null, pictures: own })
    plan.notes = [...notes.map((n) => n.message), ...plan.notes]
    return plan
  }

  // The Seedance qualities this ComfyUI can make (seedance.js SEEDANCE_TIERS keys), e.g. Flash only after 0.45.0.
  async seedanceTiers() {
    const info = await infoFor(this.comfy, { a: { class_type: SEEDANCE_NODES.text } }).catch(() => null)
    return info?.[SEEDANCE_NODES.text] ? tiersIn(info) : []
  }

  planSeedanceRender(asked) {
    const plan = this.seedanceRequest({ ...asked, prompt: asked.prompt || 'x' })
    const { resolved, request } = plan
    const finish = resolved.draft ? { ...sizeOf(FINAL_FROM_DRAFT.short, request.aspect), seconds: resolved.seconds, fps: 24 } : { width: resolved.width, height: resolved.height, seconds: resolved.seconds, fps: 24 }
    return { resolved, groups: [], notes: plan.notes.map((message) => ({ level: 'warning', message })), mode: request.mode, engine: SEEDANCE, finish }
  }

  // The graph for a request, with the references staged into ComfyUI (or, to price it, only named).
  async seedanceBuild(plan, name, { stage = true } = {}) {
    const put = (f) => (stage ? this.stage(f, 'seedance') : Promise.resolve(path.basename(f || '')))
    const staged = { pictures: [], videos: [], audios: [] }
    for (const k of Object.keys(staged)) for (const f of plan.refs[k]) staged[k].push(await put(f))
    const probe = { a: { class_type: plan.node.cls }, b: { class_type: 'SaveVideo' }, c: { class_type: 'PreviewAny' }, d: { class_type: 'LoadImage' }, e: { class_type: 'LoadVideo' }, f: { class_type: 'LoadAudio' } }
    const info = await infoFor(this.comfy, probe)
    if (!info[plan.node.cls]) throw new Error(`This ComfyUI has no ${plan.node.cls}. Seedance 2.5 needs ComfyUI 0.44 or newer (Settings → Setup → Updates).`)
    const offered = modelsIn({ [SEEDANCE_NODES.text]: info[plan.node.cls] })
    if (offered.length && !offered.includes(plan.resolved.model)) throw new Error(`This ComfyUI doesn't have ${plan.resolved.model} yet. It comes with a newer ComfyUI (Settings → Setup → Updates).`)
    const graph = seedanceGraph(plan, staged, info, name)
    if (stage) {
      const problems = graphProblems(graph, info)
      if (problems.length) throw new Error(`Internal graph error: ${problems.join('; ')}`)
    }
    return { graph, info }
  }

  // What a Seedance request (Create's form) would cost: { paid, min, max, credits, label, nodes, unknown }.
  async priceRender(given) {
    const asked = this.withAnime(given)
    if (asked.engine === HAPPYWAN) return this.happyWanPrice(asked)
    if (asked.engine === KLING || asked.engine === MUSE) return this.onlinePrice(asked.engine, asked)
    if (asked.engine === MAGI) {
      const plan = this.magiRequest({ ...asked, prompt: asked.prompt || 'x' })
      if (plan.request.payer !== 'comfy') return magiQuote(plan)
      const { graph, info } = await this.magiBuild(plan, 'price', { stage: false })
      return priceGraph(graph, info)
    }
    if (asked.engine !== SEEDANCE) return { paid: false, label: 'Free on this PC', min: 0, max: 0, nodes: [], unknown: [] }
    const plan = this.seedanceRequest({ ...asked, prompt: asked.prompt || 'x' })
    if (plan.request.payer === 'fal') return this.seedanceFalQuote(plan)
    if (plan.request.payer === 'plan') {
      // Higgsfield's own price, from its CLI (free to ask)
      const cli = this.higgsfieldPlan()
      if (!cli) throw Object.assign(new Error('Sign in to Higgsfield first: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
      const perTake = await cli.cost(costParams(seedanceCliParams(plan)), seedanceHfModel(plan)).catch((e) => { throw hfNotYet(e, plan.request.tier) })
      const { previews, seconds, model } = plan.resolved
      const credits = Math.round(perTake * previews * 100) / 100
      const words = `${credits % 1 ? credits.toFixed(1) : credits} credits`
      return { paid: true, provider: 'higgsfield-plan', model: seedanceLabel(plan.request.tier), credits, perTake, min: 0, max: 0, label: `${words} on your Higgsfield plan`, nodes: [{ title: `${model} · ${plan.request.tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`, credits }], unknown: [] }
    }
    const { graph, info } = await this.seedanceBuild(plan, 'price', { stage: false })
    return priceGraph(graph, info)
  }

  // What finishing a take would cost: Draft to Final for a draft, nothing for a take used as it is.
  // A Kling 4.5 draft: Draft to 1080p (way 'kling', the default for a draft), priced for the take picked.
  async priceFinish({ jobId, way = 'seedance', candidate = 1, upscale = false }) {
    const source = this.getJob(jobId)
    if (source.plan?.engine === KLING) {
      if (!source.plan.resolved.draft || !['kling', 'seedance'].includes(way)) return { paid: false, label: 'Free', min: 0, max: 0, nodes: [], unknown: [] }
      return this.klingFinalPrice(source, { candidate, upscale })
    }
    if (source.plan?.engine !== SEEDANCE || !source.plan.resolved.draft || way !== 'seedance') return { paid: false, label: 'Free', min: 0, max: 0, nodes: [], unknown: [] }
    if (source.plan.payer === 'fal') {
      const usd = seedanceFalFinalPrice(source.plan.resolved.seconds)
      return { paid: true, provider: 'fal', min: usd, max: usd, likelyUsd: usd, label: `$${usd.toFixed(2)} on your fal.ai key`, nodes: [{ title: `Seedance 2.5 · draft to 1080p · ${source.plan.resolved.seconds} s`, min: usd, max: usd }], unknown: [] }
    }
    const graph = finalGraph('x', null, 'price')
    const price = await priceGraph(graph, await infoFor(this.comfy, graph))
    // ComfyUI prices Draft to Final as one flat range (any length); a 1080p Seedance 2.5 take of this draft's length
    // and shape is the likely figure, shown beside it (the OK still has to cover the top of ComfyUI's range)
    try {
      const { request, resolved } = source.plan
      const like = { t: { class_type: SEEDANCE_NODES.text, inputs: { model: 'Seedance 2.5', 'model.resolution': '1080p', 'model.ratio': request.aspect, 'model.duration': resolved.seconds, 'model.generate_audio': request.audio !== false } } }
      const likely = await priceGraph(like, await infoFor(this.comfy, like))
      if (likely.paid && !likely.unknown.length) price.likelyUsd = likely.max
    } catch {}
    return price
  }

  async seedancePreviews(input) {
    const { projectId, projectName, spend, ...given } = input
    const asked = withSeed(given)
    const plan = this.seedanceRequest(asked)
    if (asked.payer === 'plan') return this.seedancePlanPreviews(plan, asked, { projectId, projectName, spend })
    if (asked.payer === 'fal') return this.seedanceFalPreviews(plan, asked, { projectId, projectName, spend })
    noComfyCreditsOnIvCloud(this.comfy)
    const key = this.partnerKey?.()
    if (!key) throw new Error('Seedance runs on your Comfy.org credits: add your Comfy.org API key in Settings → Providers → Comfy account.')
    const character = this.characters().find((c) => c.id === plan.request.character)
    // named from the prompt as written (the role lines IV Studio adds in front would name every shot "@image1 defines…")
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const run = project.jobs.length + 1
    const name = `${slug(project.name)}_${project.id}_r${run}`
    const { graph } = await this.seedanceBuild(plan, name)
    plan.asked = { prompt: asked.prompt, mode: asked.mode, media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: SEEDANCE, tier: asked.tier, audio: asked.audio }
    const promptId = await this.comfy.submit(graph, { api_key_comfy_org: key, iv_studio: { kind: 'previews', project: project.id, engine: SEEDANCE } }, { spend })
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId, plan: { ...plan, engine: SEEDANCE, cost: this.comfy.lastPrice || null } })
  }

  // Seedance 2.5 on the person's Higgsfield plan, through Higgsfield's CLI (seedance.js seedanceCliParams): priced by
  // the CLI first (free), started only when the window agreed to at least that many credits, one CLI job per take;
  // the takes come back like MAGI-2's (refreshMagi) and are 720p or 1080p finals.
  async seedancePlanPreviews(plan, asked, { projectId, projectName, spend }) {
    const cli = this.higgsfieldPlan()
    if (!cli) throw Object.assign(new Error('Seedance 2.5 on your Higgsfield plan needs Higgsfield’s CLI, signed in: Settings → Providers → Higgsfield plan.'), { code: 'no_cli' })
    const approved = Number(spend?.approvedCredits)
    const perTake = await cli.cost(costParams(seedanceCliParams(plan)), seedanceHfModel(plan)).catch((e) => { throw hfNotYet(e, plan.request.tier) })
    const total = Math.round(perTake * plan.resolved.previews * 100) / 100
    if (!(approved + 1e-9 >= total)) throw Object.assign(new Error(`${seedanceLabel(plan.request.tier)} costs ${total} credits on your Higgsfield plan${Number.isFinite(approved) ? `, more than the ${approved} agreed` : ', and that hasn’t been agreed'}. Nothing was started; start it from Create, which asks first.`), { code: 'spend_not_approved' })
    const character = this.characters().find((c) => c.id === plan.request.character)
    if (projectId) this.getProject(projectId)
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: SEEDANCE, tier: asked.tier, audio: asked.audio, payer: 'plan' }
    const takes = []
    for (let n = 1; n <= plan.resolved.previews; n++) {
      try {
        takes.push({ candidate: n, requestId: await cli.create(seedanceCliParams(plan), seedanceHfModel(plan)), status: 'queued', seed: plan.resolved.seeds[n - 1] })
      } catch (err) {
        if (!takes.length) throw err
        takes.push({ candidate: n, requestId: null, status: 'failed', error: err.message, seed: plan.resolved.seeds[n - 1] })
      }
    }
    const started = takes.filter((t) => t.requestId).length
    const cost = { credits: Math.round(perTake * started * 100) / 100, provider: 'higgsfield-plan' }
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const name = `${slug(project.name)}_${project.id}_r${project.jobs.length + 1}`
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId: null, plan: { engine: SEEDANCE, payer: 'plan', node: plan.node, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes, takes, cost } })
  }

  // ---------- Seedance 2.5 on the person's fal.ai key (fal.js) ----------
  // The reference clips' seconds, which fal bills too (at a lower rate).
  async refClipSeconds(plan) {
    let s = 0
    for (const f of plan.refs.videos) s += (await probe(FFPROBE, f).catch(() => null))?.duration || 0
    return s
  }
  async seedanceFalQuote(plan) {
    const { usd, about } = seedanceFalPrice(plan, await this.refClipSeconds(plan))
    const { previews, seconds } = plan.resolved
    const words = `${about ? 'about ' : ''}$${usd.toFixed(2)} on your fal.ai key`
    return { paid: true, provider: 'fal', model: 'Seedance 2.5', min: usd, max: usd, about, label: words, nodes: [{ title: `Seedance 2.5 · ${plan.request.tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`, min: usd, max: usd }], unknown: [] }
  }

  // fal's price is its published one (fal.js), shown in Create first; the run starts only when the window agreed to
  // at least that many dollars. The references go up to fal once; each take is its own fal request. A Draft take
  // brings back fal's draft id, which finishes it at 1080p later (seedanceFinish).
  async seedanceFalPreviews(plan, asked, { projectId, projectName, spend }) {
    if (!this.falKey?.()) throw Object.assign(new Error('Seedance 2.5 on fal.ai needs your fal.ai key: Settings → Providers → + Add provider → fal.ai.'), { code: 'no_key' })
    const price = seedanceFalPrice(plan, await this.refClipSeconds(plan))
    if (!(Number(spend?.approvedUsd) + 1e-9 >= price.usd)) throw Object.assign(new Error(`Seedance 2.5 costs $${price.usd.toFixed(2)} on your fal.ai key, and that hasn't been agreed. Start it from Create, which asks first.`), { code: 'spend_not_approved' })
    const character = this.characters().find((c) => c.id === plan.request.character)
    if (projectId) this.getProject(projectId)
    const fal = this.fal()
    const urls = { pictures: [], videos: [], audios: [] }
    for (const k of ['pictures', 'videos', 'audios']) for (const f of plan.refs[k]) urls[k].push(await fal.upload(f))
    plan.asked = { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: SEEDANCE, tier: asked.tier, audio: asked.audio, payer: 'fal' }
    const takes = []
    for (let n = 1; n <= plan.resolved.previews; n++) {
      const { endpoint, input } = seedanceFalInput(plan, n, urls)
      try {
        takes.push({ candidate: n, endpoint, ...(await fal.submit(endpoint, input)), status: 'queued', seed: plan.resolved.seeds[n - 1] })
      } catch (err) {
        if (!takes.length) throw err
        takes.push({ candidate: n, endpoint, requestId: null, status: 'failed', error: err.message, seed: plan.resolved.seeds[n - 1] })
      }
    }
    const started = takes.filter((t) => t.requestId).length
    // the agreed total for the takes that started (each take's share of it, unrounded, so it matches the quote)
    const cost = { usd: Math.round(((price.usd * started) / plan.resolved.previews) * 100) / 100, provider: 'fal', about: price.about }
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const name = `${slug(project.name)}_${project.id}_r${project.jobs.length + 1}`
    return this.recordJob({ kind: 'previews', projectId: project.id, name, promptId: null, plan: { engine: SEEDANCE, payer: 'fal', node: plan.node, request: plan.request, resolved: plan.resolved, refs: plan.refs, asked: plan.asked, notes: plan.notes, takes, cost } })
  }

  // Asks fal about each take still going; a finished one is downloaded into the data folder's seedance folder, with
  // its draft id kept for the 1080p finish.
  async refreshFal(job) {
    const fal = this.fal()
    const takes = job.plan.takes || []
    let note = null
    for (const t of takes) {
      if (!t.requestId || ['completed', 'failed', 'cancelled'].includes(t.status)) continue
      try {
        const s = await fal.status(t)
        t.status = s.status
        if (s.error) t.error = String(s.error).slice(0, 500)
        if (s.status === 'completed') {
          const v = falVideoOf(s.result)
          if (!v.url) throw new Error('fal.ai finished the take but gave no video address.')
          const file = path.join(this.dataDir, ENGINE_FOLDER[job.plan.engine] || 'seedance', `${job.name}_${job.kind === 'finish' ? 'final' : `c${t.candidate}`}.mp4`)
          if (!fs.existsSync(file)) await falDownload(v.url, file)
          t.file = await this.animeTake(file, this.animeOf(job))
          if (v.draftId) t.draftId = v.draftId
        }
      } catch (err) {
        if (t.status === 'completed' && !t.file) t.status = 'in_progress'
        note = err.message
      }
    }
    const status = jobStatusOf(takes)
    const out = { ...job, plan: { ...job.plan, takes }, status }
    out.outputs =
      job.kind === 'finish'
        ? takes.filter((t) => t.file).map((t) => ({ kind: 'final', path: t.file, filename: path.basename(t.file), url: localFileUrl(t.file) }))
        : takes.filter((t) => t.file).map((t) => ({ kind: 'preview', candidate: t.candidate, seed: t.seed, path: t.file, filename: path.basename(t.file), url: localFileUrl(t.file), draftTaskId: t.draftId || null }))
    if (['success', 'error', 'cancelled'].includes(status)) {
      out.finishedAt = now()
      out.seconds = Math.max(1, Math.round((Date.parse(out.finishedAt) - Date.parse(job.createdAt)) / 1000))
      const problems = takes.map((t) => (t.status === 'failed' ? `Take ${t.candidate}: ${ENGINE_LABEL[job.plan.engine] || 'Seedance 2.5'} on fal.ai failed${t.error ? ` (${t.error.slice(0, 300)})` : ''}.` : t.status === 'cancelled' ? `Take ${t.candidate}: cancelled.` : null)).filter(Boolean)
      if (problems.length) out[status === 'success' ? 'note' : 'error'] = problems.join(' ')
    }
    writeJson(this.jobFile(job.id), out)
    return this.publicJob(note && !['success', 'error', 'cancelled'].includes(status) ? { ...out, note } : out)
  }

  // fal takes a take off its queue while it waits; one already rendering may still finish (and be billed).
  async cancelFal(job) {
    const fal = this.fal()
    let stopped = 0
    let going = 0
    for (const t of job.plan.takes || []) {
      if (!t.requestId || !['queued', 'in_progress'].includes(t.status)) continue
      if (await fal.cancel(t)) (t.status = 'cancelled'), stopped++
      else going++
    }
    job.status = jobStatusOf(job.plan.takes || [])
    if (job.status === 'cancelled') job.finishedAt = now()
    writeJson(this.jobFile(job.id), job)
    const result = !going ? 'removed from queue' : stopped ? `cancelled ${stopped}; ${going} already rendering may finish` : 'already rendering: fal.ai may finish it'
    return { job: going ? await this.refreshFal(job).catch(() => this.publicJob(job)) : this.publicJob(job), result }
  }

  seedanceFinishPlan(source, finish = {}) {
    const { resolved, request } = source.plan
    const way = finish.way || (resolved.draft ? 'seedance' : 'take')
    if (way === 'seedance' && resolved.draft) return { ...sizeOf(FINAL_FROM_DRAFT.short, request.aspect), seconds: resolved.seconds, fps: 24, way, engine: SEEDANCE }
    if (way === 'local' && (finish.engine === 'h3' || finish.engine === 'h3seedvr2')) {
      const then = finish.engine === 'h3seedvr2' ? 'seedvr2' : 'dlss'
      const r = refineGraph(this.template, { source: { path: 'x', width: resolved.width, height: resolved.height, frames: resolved.frames }, prompt: 'x', name: 'x', ...this.refineOptions({ ...finish, then }) }).resolved
      if (then === 'dlss') return { ...r, way, engine: SEEDANCE, refiner: 'h3' }
      // H3's pass, then SeedVR2 to a short side of `resolution`
      const short = [1080, 1440].includes(finish.resolution) ? finish.resolution : 1080
      const k = short / Math.min(r.width, r.height)
      return { ...r, width: Math.round((r.width * k) / 2) * 2, height: Math.round((r.height * k) / 2) * 2, h3Width: r.width, h3Height: r.height, way, engine: SEEDANCE, refiner: 'h3seedvr2' }
    }
    if (way === 'local') {
      // SeedVR2 to a short side of `resolution` (1080 or 1440)
      const short = [1080, 1440].includes(finish.resolution) ? finish.resolution : 1080
      const k = short / Math.min(resolved.width, resolved.height)
      return { width: Math.round((resolved.width * k) / 2) * 2, height: Math.round((resolved.height * k) / 2) * 2, seconds: resolved.seconds, fps: 24, way, engine: SEEDANCE, refiner: finish.engine === 'dlss' ? 'dlss' : 'seedvr2' }
    }
    return { width: resolved.width, height: resolved.height, seconds: resolved.seconds, fps: 24, way: 'take', engine: SEEDANCE }
  }

  // Finishing a Seedance take. way 'seedance' (a draft only): Draft to Final at 1080p, paid. way 'take': the take
  // itself becomes the shot's final as it is, at once and free (Enhance can then run DLSS 5 or SeedVR2 on it here).
  async seedanceFinish(source, { candidate = 1, way, spend, ...finishOpts } = {}) {
    const take = (source.outputs || []).find((o) => o.kind === 'preview' && o.candidate === candidate)
    if (!take) throw new Error(`Take ${candidate} hasn't finished.`)
    const resolved = this.seedanceFinishPlan(source, { way, ...finishOpts })
    if (resolved.way === 'take') {
      const final = { ...take, kind: 'final' }
      delete final.candidate
      return this.recordJob({ kind: 'finish', projectId: source.projectId, name: source.name, parent: source.id, promptId: null, status: 'success', outputs: [final], plan: { engine: SEEDANCE, finish: { candidate, way: 'take' }, request: source.plan.request, resolved } })
    }
    if (resolved.way === 'local' && (finishOpts.engine === 'h3' || finishOpts.engine === 'h3seedvr2')) return this.refineTake(source, take, { candidate, ...finishOpts, then: finishOpts.engine === 'h3seedvr2' ? 'seedvr2' : 'dlss' })
    if (resolved.way === 'local') {
      // the free finish's default: the take becomes the final, and SeedVR2 (or, quicker, DLSS 5) brings it to 1080p
      // or 1440p on this PC
      if (this.comfy.hosted) throw new Error('The free finish runs on this PC\'s ComfyUI or your own cloud. Use Seedance 1080p, or keep the take as it is.')
      if ((this.comfy.ownCloud || this.comfy.ivCloud) && resolved.refiner === 'dlss') throw new Error('DLSS 5 runs on Windows PCs only. In the cloud, finish with SeedVR2, Seedance 1080p, or keep the take as it is.')
      const final = { ...take, kind: 'final' }
      delete final.candidate
      const short = Math.min(resolved.width, resolved.height)
      const job = this.recordJob({ kind: 'finish', projectId: source.projectId, name: source.name, parent: source.id, promptId: null, status: 'success', outputs: [final], plan: { engine: SEEDANCE, finish: { candidate, way: 'local', refiner: resolved.refiner, resolution: short }, request: source.plan.request, resolved: { width: source.plan.resolved.width, height: source.plan.resolved.height, seconds: resolved.seconds, fps: 24 } } })
      const takeShort = Math.min(source.plan.resolved.width, source.plan.resolved.height)
      const enhance = resolved.refiner === 'dlss' ? await this.enhanceFinal({ jobId: job.id, engine: 'dlss', scale: Math.round((short / takeShort) * 100) / 100, strength: finishOpts.dlssStrength, style: finishOpts.dlssStyle }) : await this.enhanceFinal({ jobId: job.id, engine: 'seedvr2', resolution: short, detail: finishOpts.detail })
      return this.updateJob(job.id, { enhanceJob: enhance.id })
    }
    if (!take.draftTaskId) throw new Error("That take has no draft task id, so Seedance can't finish it. Use it as it is, or make it again.")
    if (source.plan.payer === 'fal') {
      // fal's draft/complete, on the same fal account the draft was made on (fal keeps a draft 14 days)
      if (!this.falKey?.()) throw new Error('This draft was made on fal.ai: add your fal.ai key in Settings → Providers to finish it.')
      const usd = seedanceFalFinalPrice(source.plan.resolved.seconds)
      if (!(Number(spend?.approvedUsd) + 1e-9 >= usd)) throw Object.assign(new Error(`Finishing it at 1080p costs $${usd.toFixed(2)} on your fal.ai key, and that hasn't been agreed.`), { code: 'spend_not_approved' })
      const name = `${source.name}_c${candidate}`
      const sent = await this.fal().submit(SEEDANCE_FAL.final, { draft_id: take.draftTaskId, resolution: '1080p' })
      const takes = [{ candidate, endpoint: SEEDANCE_FAL.final, ...sent, status: 'queued' }]
      return this.recordJob({ kind: 'finish', projectId: source.projectId, name, parent: source.id, promptId: null, plan: { engine: SEEDANCE, payer: 'fal', finish: { candidate, way: 'seedance' }, request: source.plan.request, resolved, takes, cost: { usd, provider: 'fal' } } })
    }
    noComfyCreditsOnIvCloud(this.comfy)
    const key = this.partnerKey?.()
    if (!key) throw new Error('Seedance runs on your Comfy.org credits: add your Comfy.org API key in Settings → Providers → Comfy account.')
    const name = `${source.name}_c${candidate}`
    const info = await infoFor(this.comfy, finalGraph('x', null, name))
    if (!info[SEEDANCE_NODES.final]) throw new Error('This ComfyUI has no Seedance 2.5 Draft to Final node. Update ComfyUI (Settings → Setup → Updates).')
    const graph = finalGraph(take.draftTaskId, info, name)
    const promptId = await this.comfy.submit(graph, { api_key_comfy_org: key, iv_studio: { kind: 'finish', project: source.projectId, engine: SEEDANCE } }, { spend })
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name, parent: source.id, promptId, plan: { engine: SEEDANCE, finish: { candidate, way: 'seedance' }, request: source.plan.request, resolved, cost: this.comfy.lastPrice || null } })
  }

  // The free finish on this PC for any take that isn't H3's own (h3refine.js): H3 refines it at the finish size at
  // a light strength, then DLSS 5. strength: 'light' keeps the face Seedance made; 'medium' adds more of H3's detail
  // and changes faces more. character: the shot's character LoRA joins the pass when asked (useLora).
  // strength: 'light', 'medium', or a number from 0.05 to 0.5. dlssStrength / dlssStyle: DLSS 5 after it.
  // then: 'dlss' (DLSS 5 in the same graph) or 'seedvr2' (no DLSS; SeedVR2 runs as its own job once H3 is done)
  refineOptions({ megapixels = REFINE_DEFAULTS.megapixels, strength = 'light', upscale2x = false, dlssStrength = null, dlssStyle = null, then = 'dlss' } = {}) {
    if (![1, 1.5, 2].includes(megapixels)) throw new Error('The finish size is 1, 1.5 or 2 MP.')
    const denoise = typeof strength === 'number' ? Math.min(0.5, Math.max(0.05, strength)) : REFINE_STRENGTH[strength] ?? REFINE_STRENGTH.light
    if (then === 'seedvr2') return { megapixels, denoise, upscale2x: false, dlss: false }
    return { megapixels, denoise, upscale2x: !!upscale2x, dlss: dlssLook({ strength: dlssStrength, style: dlssStyle }) }
  }

  async refineTake(source, take, { candidate, megapixels, strength, upscale2x, useLora = false, dlssStrength = null, dlssStyle = null, then = 'dlss', resolution = 1080, detail = 0 } = {}) {
    if (this.comfy.remote) throw new Error('The H3 pass runs on this PC\'s ComfyUI. In the cloud, finish with SeedVR2 or Seedance 1080p, or keep the take as it is.')
    if (!take.path || !fs.existsSync(take.path)) throw new Error('That take isn\'t on this PC yet.')
    const caps = await this.capabilities()
    if (then === 'dlss' && !caps.dlss) throw new Error('The free finish needs DLSS 5 in ComfyUI (Settings → Setup).')
    const info = await probe(FFPROBE, take.path)
    const frames = Math.round((info.duration || source.plan.resolved.seconds) * (info.fps || 24))
    const request = source.plan.request
    const character = request.character && request.character !== 'none' ? this.characters().find((c) => c.id === request.character) : null
    const name = `${source.name}_c${candidate}_h3`
    let silence = null
    if (!info.hasAudio) silence = await this.stage(await this.silentWav(frames / 24), 'iv_studio')
    const { graph, resolved } = refineGraph(this.template, {
      source: { path: take.path, width: info.width, height: info.height, frames, fps: 24 },
      prompt: source.plan.asked?.prompt || request.prompt,
      character: useLora && character?.lora ? character : null,
      trigger: useLora && character?.trigger ? character.trigger : '',
      name,
      seed: (request.seed || 4242) + 444,
      unet: this.models?.text || null,
      silence,
      ...this.refineOptions({ megapixels, strength, upscale2x, dlssStrength, dlssStyle, then })
    })
    const seedvr2 = then === 'seedvr2' ? { enhancer: 'seedvr2', enhanceResolution: [1080, 1440].includes(resolution) ? resolution : 1080, ...(detail ? { enhanceDetail: Math.min(1, Math.max(0, Number(detail) || 0)) } : {}) } : {}
    await this.makeRoom('finish')
    const promptId = await this.comfy.submit(graph, { iv_studio: { kind: 'finish', project: source.projectId, engine: SEEDANCE } })
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name, parent: source.id, promptId, plan: { engine: SEEDANCE, finish: { candidate, way: 'local', refiner: then === 'seedvr2' ? 'h3seedvr2' : 'h3', megapixels, strength, upscale2x: then === 'dlss' && !!upscale2x, useLora: !!(useLora && character?.lora), ...(then === 'dlss' && dlssStrength != null ? { dlssStrength } : {}), ...seedvr2 }, request, resolved: { ...resolved, way: 'local' } } })
  }

  // A silent WAV of `seconds`, for a take without sound (made once per length, in the data folder).
  async silentWav(seconds) {
    const file = path.join(this.dataDir, 'seedance', `silence_${Math.ceil(seconds * 10)}.wav`)
    if (fs.existsSync(file)) return file
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const ffmpeg = FFMPEG
    await new Promise((resolve, reject) => {
      const p = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(Math.ceil(seconds * 10) / 10), file], { windowsHide: true })
      p.on('error', reject)
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Could not make a silent track.'))))
    })
    return file
  }

  // Saves a job record (as submitGraph does for H3 graphs) and returns it as the window sees it.
  recordJob({ kind, projectId, name, promptId, plan, parent = null, status = 'queued', outputs = [] }) {
    const job = { id: randomUUID().slice(0, 12), kind, projectId, sequenceId: null, parent, name, promptId, status, createdAt: now(), where: this.comfy.remote ? 'cloud' : 'local', server: this.comfy.url, plan, outputs, ...(status === 'success' ? { finishedAt: now() } : {}), ...(promptId && this.comfy.lastSaves?.promptId === promptId ? { saves: this.comfy.lastSaves.saves } : {}), ...this.refusedBy(promptId) }
    writeJson(this.jobFile(job.id), job)
    if (projectId) this.touchProject(projectId, job.id)
    return this.publicJob(job)
  }

  // Seedance's SaveVideo reports no file path, so its videos are copied into the data folder's seedance folder
  // (also from a remote ComfyUI), where the editor, Enhance and the Library can use them.
  async keepLocal(job, folder = 'seedance') {
    const dir = path.join(this.dataDir, folder)
    for (const o of job.outputs) {
      if (o.path && fs.existsSync(o.path)) continue
      try {
        o.path = await this.localCopy(o, dir)
      } catch {}
    }
  }

  async submit({ kind, project, plan, name, parent, previewPlan }) {
    let prompt = applyPatch(buildPrompt(this.template, this.meta, plan.groups, plan.values), plan.patch)
    // a text encoder or VAE picked in Create → Advanced (a finish carries the take's) stays as picked
    keepFiles(prompt, [['2', 'clip_name'], ['3', 'vae_name']].filter(([id, input]) => `${id}.${input}` in (plan.values || {})))
    // live previews of each step (remote.js), on this PC only: the cloud has no websocket to send them over
    // (a finish shows its 2 MP pass, a little larger)
    if (['previews', 'finish'].includes(kind) && this.livePreviewOn() && !this.comfy.remote && (await this.capabilities()).livePreview) {
      prompt = withLivePreview(prompt, kind === 'finish' ? { guiders: ['14', '26'], size: 640 } : {})
    }
    return this.submitGraph({ kind, graph: prompt, projectId: project.id, plan, name, parent, previewPlan })
  }

  // Before a render on this PC: IV Studio's own GPU users stop (beforeRender, set by the app and the MCP
  // server: the voice engine), and ComfyUI unloads if the job before this one, IV Studio's or anyone's, was
  // another model family. ComfyUI applies the unload between prompts, never inside one.
  // releaseWriter (set by the app and the MCP server): a writer server that holds the GPU lets go first, when the
  // person turned on Unload before renders (llm.js releaseWriterServer, GitHub #98). It never throws and gives up
  // after a few seconds, so a server that says no or isn't there never stops the render.
  async makeRoom(kind) {
    if (this.comfy.remote) return
    await this.beforeRender?.()
    if (this.releaseWriter) this.lastWriterRelease = await Promise.resolve(this.releaseWriter()).catch((err) => ({ ok: false, error: err?.message }))
    if ((await this.lastFamily().catch(() => null)) !== familyOf(kind)) await this.comfy.freeMemory().catch(() => {})
    this.sentFamily = familyOf(kind)
  }

  // Incognito's vault (incogvault.js), set by the app and the MCP server: uploads are remembered and put back as needed
  attachVault(vault) {
    this.vault = vault || null
    if (!vault) return
    vault.jobFileOf = (id) => this.jobFile(id)
    this.comfy.onUpload = (name, sub, file) => vault.trackUpload(name, sub, file)
    this.comfy.beforeSend = (prompt) => (vault.restaging ? null : vault.restage(prompt))
  }
  // The family of the last job queued on ComfyUI, or of the last one it ran; 'other' for work that isn't IV Studio's.
  async lastFamily() {
    const q = await this.comfy.queue()
    const queued = [...q.queue_running, ...q.queue_pending].sort((a, b) => a[0] - b[0]).at(-1)
    const last = queued || Object.values(await this.comfy.req('/history?max_items=1'))[0]?.prompt
    // Incognito takes each render out of the history once it's done: the last family IV Studio sent stands in
    if (!last) return this.vault?.on() ? this.sentFamily || null : null
    const kind = last[3]?.iv_studio?.kind
    return kind ? familyOf(kind) : 'other'
  }

  // Whether renders carry step pictures: the window's Live preview switch (settings.livePreview), read at each
  // render so the app and the MCP server follow it. They cost the GPU a little each step, so it's off by default.
  // livePreview may be a boolean or a function; without one (tests, older callers) they're on, as before.
  livePreviewOn() {
    return typeof this.livePreview === 'function' ? !!this.livePreview() : this.livePreview !== false
  }

  // Queues any graph and records it as a job. Sequence graphs carry plan.saves so their outputs can be read.
  // apiKey + spend: a graph with Comfy.org partner nodes (a picture on Comfy credits), priced and checked by Comfy.submit
  async submitGraph({ kind, graph: built, projectId = null, sequenceId = null, plan, name, parent, previewPlan, apiKey = null, spend = null }) {
    const caps = await this.capabilities()
    // a finish SeedVR2 will enhance, or one with no enhancer, skips DLSS 5 (remote.js swaps its node for a plain
    // save, as on the cloud)
    // the latent upscaler (Settings → Your PC; the app and the MCP server set upscalerPick from settings)
    const upscaler = typeof this.upscalerPick === 'function' ? this.upscalerPick() : null
    let graph = adaptGraph(built, skipsDlss(plan?.finish) ? { ...caps, dlss: false, upscale2x: false, rife: false } : caps, { upscaleSize: plan?.resolved?.upscaleSize, upscaler })
    // step pictures for the live preview from every kind of render that samples (shot hunts and finishes already
    // carry them), on this PC only: the cloud has no websocket to send them over
    if (this.livePreviewOn() && !this.comfy.remote && caps.previewNode) graph = withLivePreviewAll(graph, { tinyVaes: caps.tinyVaes, size: String(kind).startsWith('picture') ? 640 : 448 })
    const problems = checkPrompt(graph)
    if (problems.length) throw new Error(`Internal graph error: ${problems.join('; ')}`)
    // previewOff: the Live preview switch was off when this was queued, so the live panel can say why it has no
    // step pictures (they're decided when a render starts; turning the switch on later doesn't add them)
    const extra = { ...(apiKey ? { api_key_comfy_org: apiKey } : {}), iv_studio: { kind, project: projectId, sequence: sequenceId, ...(this.livePreviewOn() ? {} : { previewOff: true }) } }
    // the AMD crash guard (GitHub #94): an H3 render that would wait behind another in ComfyUI is held here instead,
    // so the guard can free ComfyUI before it (holdForAmd). Its job is written now, so every tool can follow it.
    const held = await this.amdHolds(graph)
    const promptId = held ? null : await this.sendNow({ kind, graph, extra, spend, parent, plan })
    const job = {
      id: randomUUID().slice(0, 12),
      kind,
      projectId,
      sequenceId,
      parent: parent || null,
      name,
      promptId,
      status: 'queued',
      createdAt: now(),
      where: this.comfy.remote ? 'cloud' : 'local',
      // the ComfyUI it went to: only that one can say it lost the job (refreshJob)
      server: this.comfy.url,
      plan: kind === 'previews' ? plan : { ...plan, preview: undefined },
      previewPlan: previewPlan || undefined,
      outputs: [],
      ...this.refusedBy(promptId),
      ...(held ? { amdWaiting: true, amdOwner: process.pid, note: AMD_WAITING } : {})
    }
    writeJson(this.jobFile(job.id), job)
    if (projectId) this.touchProject(projectId, job.id)
    if (held) this.holdForAmd(job.id, { kind, graph, extra, spend, parent })
    return this.publicJob(job)
  }

  // The nodes ComfyUI refused in a graph it still took (comfy.js lastRefused), as the job keeps them; {} when none
  refusedBy(promptId) {
    const r = this.comfy.lastRefused
    return promptId && r?.promptId === promptId ? { refused: r.text } : {}
  }

  // What submitGraph does to send a render: room on the GPU first, a finish's latents back from Incognito, then ComfyUI.
  async sendNow({ kind, graph, extra, spend, parent, plan = null }) {
    await this.makeRoom(kind)
    // Incognito (incogvault.js): a finish reads its take's latents from ComfyUI's output, so they go back first
    if (parent && this.vault) await this.vault.restoreFor(readJson(this.jobFile(parent), null)).catch(() => {})
    // IV Cloud also gets the job's plan, to estimate how long it takes (the credits it holds)
    if (this.comfy.ivCloud) return this.comfy.submit(graph, extra, { spend, plan: { kind, plan } })
    return this.comfy.submit(graph, extra, spend ? { spend } : undefined)
  }

  // ---------- The AMD crash guard's waiting line (GitHub #94) ----------
  // ComfyUI crashes on AMD cards under Windows when one H3 render loads straight after another, and the guard frees
  // ComfyUI only while its queue is empty. Tools that send several renders at once (Film it, Music video's and
  // Keyframes' render all, Rebuild, Sizzle, checkpoint tests) would stack them in ComfyUI's queue. With the guard on,
  // an H3 render that would wait behind anything in ComfyUI waits here instead, and goes in once the queue is empty.
  async amdHolds(graph) {
    if (!h3Kind(graph) || !(await this.comfy.amdHolds?.())) return false
    if (this.amdLine.length) return true
    const q = await this.comfy.queue().catch(() => null)
    return !!q && (q.queue_running.length > 0 || q.queue_pending.length > 0)
  }
  holdForAmd(jobId, send) {
    this.amdLine.push({ jobId, ...send })
    this.amdTimer ||= setInterval(() => this.amdPump().catch(() => {}), this.amdPoll)
    this.amdTimer.unref?.()
  }
  // Sends the first held render once ComfyUI has nothing running or waiting. One at a time, in the order they came.
  async amdPump() {
    if (this.amdPumping) return
    this.amdPumping = true
    try {
      if (!this.amdLine.length) {
        clearInterval(this.amdTimer)
        this.amdTimer = null
        return
      }
      const q = await this.comfy.queue().catch(() => null)
      if (!q || q.queue_running.length || q.queue_pending.length) return
      const item = this.amdLine.shift()
      const job = readJson(this.jobFile(item.jobId), null)
      if (!job || job.status !== 'queued' || !job.amdWaiting) return
      try {
        job.promptId = await this.sendNow(item)
        Object.assign(job, { amdWaiting: undefined, amdOwner: undefined, note: undefined, sentAt: now(), ...this.refusedBy(job.promptId) })
      } catch (err) {
        Object.assign(job, { status: 'error', error: String(err?.message || err).slice(0, 1200), amdWaiting: undefined, finishedAt: now() })
      }
      writeJson(this.jobFile(job.id), job)
    } finally {
      this.amdPumping = false
    }
  }
  // A held job as refreshJob sees it: still waiting here (or in the other IV Studio process that holds it), or lost
  // when the process that held it has closed. Returns the public job.
  amdWaitingJob(job) {
    const pos = this.amdLine.findIndex((x) => x.jobId === job.id)
    if (pos >= 0) return this.publicJob({ ...job, queuePosition: pos + 1 })
    if (job.amdOwner && job.amdOwner !== process.pid && pidAlive(job.amdOwner)) return this.publicJob(job)
    Object.assign(job, { status: 'error', lost: true, error: AMD_NOT_SENT, amdWaiting: undefined, finishedAt: now() })
    writeJson(this.jobFile(job.id), job)
    return this.publicJob(job)
  }

  // ---------- Enhance: SeedVR2 over a finished video ----------
  // A final (or any finished video of a shot) through SeedVR2 3B (numz's ComfyUI-SeedVR2_VideoUpscaler, Apache-2.0)
  // to a short side of `resolution`, with its sound kept, as a new job of kind enhance in the same shot. On this PC or
  // the person's own cloud (SeedVR2 is downloaded there the first time); DLSS 5 on Windows PCs only.
  // engine dlss: DLSS 5 with the finish's own settings (noise reduction Default 0.8), at scale 1 or 2.
  // strength (DLSS 5): its noise reduction, 0-2 (the finish uses 0.8); style: Default, Natural or Cinematic.
  // detail (SeedVR2): its latent noise, 0-1 (0 restores faithfully; more lets it invent detail).
  // Continuation only (contonly.js): the new part of a continued shot's final (or of an enhanced copy of it), the
  // overlap cut, saved next to it as <name>_new.mp4. Only a continued video's full finish has one; this PC only.
  async continuationOnly({ jobId }) {
    const job = this.getJob(jobId)
    const fin = job.kind === 'enhance' ? this.getJob(job.parent) : job
    if (fin.kind !== 'finish') throw new Error('Pick a finished version of a continued shot.')
    const take = fin.parent ? this.getJob(fin.parent) : null
    const r = take?.plan?.request
    if (r?.mode !== 'continue' || !fin.plan?.resolved?.continued) throw new Error('Only a continued shot finished as the whole video has a new part to cut.')
    if (job.status !== 'done') throw new Error('That version isn’t finished yet.')
    const out = (job.outputs || []).find((o) => o.kind === 'final')
    if (!out?.path || !fs.existsSync(out.path)) throw new Error(this.comfy.remote ? 'Continuation only works on finals made on this PC.' : 'That final’s file isn’t on this PC any more.')
    const seconds = newPartSeconds({ frames: take.plan.resolved?.frames, overlap: r.overlapFrames })
    const info = await probe(FFPROBE, out.path)
    const start = newPartStart({ duration: info.duration, seconds, fps: info.fps || 24 })
    if (start == null) throw new Error('This final has nothing before its new part to cut.')
    const file = newPartPath(out.path)
    await new Promise((done, fail) => {
      const p = spawn(FFMPEG, newPartArgs({ file: out.path, out: file, start }), { windowsHide: true })
      let err = ''
      p.stderr.on('data', (d) => (err += d))
      p.on('error', fail)
      p.on('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg couldn’t cut the new part: ${err.trim().split('\n').pop() || code}`))))
    })
    return { ...this.fileFromPath(file, 'video'), seconds: Math.round(seconds * 100) / 100, start }
  }

  async enhanceFinal({ jobId, engine = 'seedvr2', resolution = 1080, scale = 1, strength = null, style = null, detail = 0, face = null }) {
    if (this.comfy.hosted) throw new Error('Enhance runs on this PC\'s ComfyUI or your own cloud (RunPod, Modal).')
    const source = this.getJob(jobId)
    const out = source.outputs.find((o) => o.kind === 'final') || source.outputs.find((o) => o.kind === 'master')
    const here = !!(out?.path && fs.existsSync(out.path))
    // in the person's own cloud a render made there is read where it is (its output name); others are uploaded.
    // IV Cloud: a render made there is brought here first, then sent up with the job (videoSource)
    if (!here && !((this.comfy.ownCloud || this.comfy.ivCloud) && out?.url)) throw new Error('That render has no finished video on this PC to enhance.')
    if (engine === 'dlss') {
      if (this.comfy.ownCloud || this.comfy.ivCloud) throw new Error('DLSS 5 runs on Windows PCs only. In the cloud, enhance with SeedVR2.')
      return this.enhanceDlss(source, out, scale, { strength, style })
    }
    if (engine === 'faces') {
      notOnIvCloud(this.comfy, 'Refine faces')
      return this.enhanceFaces(source, out, { strength, face })
    }
    const noise = Math.min(1, Math.max(0, Number(detail) || 0))
    const info = await this.comfy.objectInfo('SeedVR2LoadDiTModel').catch(() => null)
    const dits = info?.SeedVR2LoadDiTModel?.input?.required?.model?.[1]?.options || info?.SeedVR2LoadDiTModel?.input?.required?.model?.[0] || []
    if (!info?.SeedVR2LoadDiTModel) throw new Error('SeedVR2 isn\'t installed in ComfyUI (ComfyUI-SeedVR2_VideoUpscaler).')
    const dit = ENHANCE_MODELS.find((m) => dits.includes(m)) || dits[0]
    const fps = source.plan?.resolved?.fps || 24
    const name = `${path.basename(out.path || out.filename || 'final').replace(/\.[^.]+$/, '').replace(/-audio$/, '')}_enhanced_${resolution}`
    const { batch, overlap, swap } = seedvr2Batch(resolution)
    const src = await this.videoSource((this.comfy.ownCloud && out.url) || this.comfy.ivCloud ? out : out.path)
    const graph = {
      load: { class_type: src.cls, inputs: { video: src.video, force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1, format: 'AnimateDiff' } },
      dit: { class_type: 'SeedVR2LoadDiTModel', inputs: { model: dit, device: 'cuda:0', blocks_to_swap: swap, offload_device: 'cpu', cache_model: false, attention_mode: 'sdpa' } },
      vae: { class_type: 'SeedVR2LoadVAEModel', inputs: { model: 'ema_vae_fp16.safetensors', device: 'cuda:0', encode_tiled: true, decode_tiled: true, offload_device: 'cpu', cache_model: false } },
      up: { class_type: 'SeedVR2VideoUpscaler', inputs: { image: ['load', 0], dit: ['dit', 0], vae: ['vae', 0], seed: 42, resolution, max_resolution: 0, batch_size: batch, uniform_batch_size: false, color_correction: 'lab', temporal_overlap: overlap, offload_device: 'cpu', ...(noise ? { latent_noise_scale: noise } : {}) } },
      save: { class_type: 'VHS_VideoCombine', inputs: { images: ['up', 0], audio: ['load', 2], frame_rate: fps, loop_count: 0, filename_prefix: `H3/enhanced/${name}`, format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 16, save_metadata: true, trim_to_audio: false, pingpong: false, save_output: true } }
    }
    const project = source.projectId ? this.getProject(source.projectId) : null
    return this.submitGraph({ kind: 'enhance', graph, projectId: project?.id || null, plan: { enhance: { engine: 'seedvr2', resolution, model: dit, from: out.path || out.url, ...(noise ? { detail: noise } : {}) }, resolved: { ...source.plan?.resolved, fps } }, name, parent: source.id })
  }

  // What a take was asked for: its own request, else its parent's (a finish's is its hunt's; an enhance's, its finish's).
  requestOf(job) {
    let j = job
    for (let k = 0; k < 4 && j; k++) {
      if (j.plan?.request) return j.plan.request
      try {
        j = j.parent ? this.getJob(j.parent, { refresh: false }) : null
      } catch {
        j = null
      }
    }
    return {}
  }

  // Refine faces (facerefine.js): the face tracked, redrawn by H3 against the shot's character (their face picture and
  // LoRA), or the face picture given, and stitched back. strength: H3's denoise for small faces (0.3 light to 0.55).
  async enhanceFaces(source, out, { strength = null, face = null } = {}) {
    const info = await this.comfy.objectInfo().catch(() => ({}))
    if (FACE_NODES.some((n) => !info[n])) throw new Error('Refine faces needs the H3 FaceRefine node pack: press Install missing node packs in Settings → Setup, then restart ComfyUI.')
    const det = info.H3FaceTrackCrop.input.required.detector
    const detectors = Array.isArray(det?.[0]) ? det[0] : det?.[1]?.options || []
    if (!detectors.some((d) => fileBase(d) === FACE_DETECTOR)) throw new Error(`Refine faces needs the ${FACE_DETECTOR} face finder: download it in Settings → Setup (Refine faces).`)
    const loras = info.LoraLoaderModelOnly?.input?.required?.lora_name
    const loraList = Array.isArray(loras?.[0]) ? loras[0] : loras?.[1]?.options || []
    if (!loraList.some((l) => fileBase(l) === FACE_TURBO)) throw new Error('Refine faces needs the H3 ref2v turbo LoRA (8 steps, 768p): download it in Settings → Setup (Refine faces).')
    // a finish (or an enhance of one) keeps no request of its own: the character is its hunt's (2026-11-30, a final's
    // Refine faces ran with no face picture and no LoRA)
    const request = this.requestOf(source)
    const character = this.characters().find((c) => c.id === request.character) || null
    const pic = face && fs.existsSync(face) ? face : character ? this.facePicture(character, this.resourcesDir) : null
    const faceName = pic ? await this.comfy.upload(pic, 'iv_studio/faces') : null
    const lora = character?.lora ? { name: character.lora, strength: Math.min(1, character.strength ?? 0.8) } : null
    const s = Number(strength) > 0 ? Math.min(0.8, Math.max(0.1, Number(strength))) : FACE_STRENGTHS.normal
    const fps = source.plan?.resolved?.fps || 24
    const name = `${path.basename(out.path || 'final').replace(/\.[^.]+$/, '').replace(/-audio$/, '')}_faces`
    const src = await this.videoSource(this.comfy.ownCloud && out.url ? out : out.path)
    // FaceRefine Plus's finish when its nodes are here (facerefine.js), else the plain stitch
    const plus = PLUS_NODES.every((n) => info[n])
    const graph = faceRefineGraph({ video: src, face: faceName, lora, strength: s, who: character?.name?.split(/\s+/)[0] || '', fps, prefix: `H3/enhanced/${name}`, plus })
    const project = source.projectId ? this.getProject(source.projectId) : null
    return this.submitGraph({ kind: 'enhance', graph, projectId: project?.id || null, plan: { enhance: { engine: 'faces', finish: plus ? 'plus' : 'stitch', strength: s, face: pic, character: character?.id || null, lora: lora?.name || null, from: out.path || out.url }, resolved: source.plan?.resolved }, name, parent: source.id })
  }

  async enhanceDlss(source, out, scale, { strength = null, style = null } = {}) {
    if (!(await this.capabilities()).dlss) throw new Error('DLSS 5 isn\'t installed in ComfyUI.')
    const name = `${path.basename(out.path).replace(/\.[^.]+$/, '').replace(/-audio$/, '')}_dlss_${scale}x`
    const t = this.template['50'].inputs
    // DLSS 5 only reads videos inside ComfyUI's input or output folders, and ComfyUI doesn't say where those are. A
    // video in IV Studio's own data folder (a Seedance take) is first saved into ComfyUI's output by VHS (which reports
    // the path), near-lossless, and DLSS reads that copy.
    const outside = path.resolve(out.path).toLowerCase().startsWith(path.resolve(this.dataDir).toLowerCase())
    const fps = source.plan?.resolved?.fps || 24
    const graph = {
      ...(outside
        ? {
            load: { class_type: 'VHS_LoadVideoPath', inputs: { video: out.path, force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1, format: 'AnimateDiff' } },
            copy: { class_type: 'VHS_VideoCombine', inputs: { images: ['load', 0], audio: ['load', 2], frame_rate: fps, loop_count: 0, filename_prefix: `H3/enhanced/source_${name}`, format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 10, save_metadata: false, trim_to_audio: false, pingpong: false, save_output: true } },
            pick: { class_type: 'VHS_SelectFilename', inputs: { filenames: ['copy', 0], index: -1 } }
          }
        : {}),
      dlss: { class_type: 'DLSS5_Enhance_Video', inputs: { ...t, 'Video Path': outside ? ['pick', 0] : out.path, Scale: scale, 'Target FPS': 0, 'Filename Prefix': name, 'Output Directory': 'H3/enhanced', 'Input FPS': fps, ...dlssLook({ strength, style }) } },
      out: { class_type: 'PreviewAny', inputs: { source: ['dlss', 0] } }
    }
    const project = source.projectId ? this.getProject(source.projectId) : null
    return this.submitGraph({ kind: 'enhance', graph, projectId: project?.id || null, plan: { enhance: { engine: 'dlss', scale, from: out.path, ...dlssLook({ strength, style }, true) }, resolved: source.plan?.resolved }, name, parent: source.id })
  }

  // ---------- renders, files and models (shared by the window and the MCP server) ----------
  // An output as a file on this PC: its own path when local, else downloaded from the (cloud)
  // ComfyUI into dir under the same name.
  // A video for a graph's video loader: on this PC's ComfyUI, its path (VHS_LoadVideoPath). On the person's own cloud,
  // a render already there by its output name ("sub/name.mp4 [output]", VHS_LoadVideo reads ComfyUI's folders), or this
  // PC's file uploaded into ComfyUI's input. file: a path, or an output ({path, url}).
  async videoSource(file) {
    const p = typeof file === 'string' ? file : file?.path
    // IV Cloud reads only what goes up with the job: this PC's file, or a render of its own brought here first
    if (this.comfy.ivCloud) return { cls: 'VHS_LoadVideo', video: await this.comfy.upload(await this.localCopy(file, path.join(this.dataDir, 'ivcloud', 'sources')), 'iv_studio/sources') }
    if (!this.comfy.ownCloud) return { cls: 'VHS_LoadVideoPath', video: p }
    if (typeof file === 'object' && file?.url) {
      const q = new URL(file.url).searchParams
      const sub = q.get('subfolder')
      return { cls: 'VHS_LoadVideo', video: `${sub ? `${sub}/` : ''}${q.get('filename')} [${q.get('type') || 'output'}]` }
    }
    if (!p || !fs.existsSync(p)) throw new Error('That video isn\'t on this PC.')
    return { cls: 'VHS_LoadVideo', video: await this.comfy.upload(p, 'iv_studio/sources') }
  }

  async localCopy(file, dir) {
    const p = typeof file === 'string' ? file : file?.path
    if (p && fs.existsSync(p)) return p
    if (!file?.url) throw new Error('That file is not on this PC.')
    const u = new URL(file.url)
    const dest = path.join(dir, u.searchParams.get('filename'))
    if (!fs.existsSync(dest)) {
      // IV Cloud: through a fresh signed link (ivcloud.js fetchView), never with the sign-in token
      const res = this.comfy.ivCloud ? await this.comfy.fetchView(u.search) : await fetch(`${this.comfy.url}/view${u.search}`, { headers: this.comfy.headers() })
      if (!res.ok) throw new Error(`Download failed (${res.status}).`)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(`${dest}.part`, Buffer.from(await res.arrayBuffer()))
      fs.renameSync(`${dest}.part`, dest)
    }
    return dest
  }

  // Every IV Studio render, newest first: shot finals and previews, sequence versions and finals.
  library() {
    const items = []
    const chars = this.characters()
    for (const p of this.listProjects()) {
      if (p.trainingId) continue // a character training's test renders
      // a deleted sequence's shot renders (GitHub #41): its sequence is gone, so they'd open a blank page
      if (p.sequenceId && !fs.existsSync(this.sequenceFile(p.sequenceId))) continue
      const jobs = this.listJobs(p.id)
      // a shot hunted more than once numbers its runs, so two takes never share the label "Preview 1"
      const byAge = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt))
      const runs = new Map(jobs.filter((j) => j.kind === 'previews').sort(byAge).map((j, i) => [j.id, i + 1]))
      // several finishes of one run read Final, Final 2...; an enhanced final keeps its finish's name plus how
      const finishes = new Map()
      for (const j of jobs.filter((x) => x.kind === 'finish').sort(byAge)) {
        const n = jobs.filter((x) => x.kind === 'finish' && x.parent === j.parent && byAge(x, j) < 0).length + 1
        finishes.set(j.id, { run: j.parent, name: n > 1 ? `Final ${n}` : 'Final' })
      }
      const enhanced = (e) => (e?.engine === 'faces' ? 'Faces refined' : e?.engine === 'dlss' ? `DLSS 5 ${e.scale}×` : `SeedVR2 ${e?.resolution || ''}p`)
      for (const j of jobs) {
        // what was asked for (a finish or an enhance asks through its run), for the Library's filters
        const up = (x) => jobs.find((y) => y.id === x?.parent)
        const req = j.plan?.request || up(j)?.plan?.request || up(up(j))?.plan?.request || {}
        for (const o of j.outputs || []) {
          if (!['final', 'preview'].includes(o.kind)) continue
          // a finish whose cached latent was dropped renders its preview again: the run already shows that take
          if (o.kind === 'preview' && j.kind !== 'previews' && runs.has(j.parent)) continue
          // set: the shot (or the sequence a shot render belongs to), so its takes show as one tile
          const fin = finishes.get(j.kind === 'enhance' ? j.parent : j.id)
          const runRaw = runs.size > 1 && runs.get(j.kind === 'previews' ? j.id : fin?.run ?? j.parent)
          const run = runRaw || 0
          const name = o.kind !== 'final' ? `Preview ${o.candidate}` : j.kind === 'enhance' ? `${fin?.name || 'Final'} · ${enhanced(j.plan?.enhance)}` : fin?.name || 'Final'
          const variant = `${run ? `Run ${run} · ` : ''}${name}`
          const about = renderFacts({ job: j, jobs, output: o, request: req, characters: chars })
          items.push({ ...about, key: `${j.id}:${o.kind}:${o.candidate || ''}`, label: `${p.name} · ${variant.toLowerCase()}`, group: p.tool === 'replace' ? 'Replace' : p.sequenceId ? 'Sequence shots' : 'Shots', at: j.finishedAt || j.createdAt, file: { path: o.path, url: o.url, filename: o.filename }, set: p.sequenceId ? `sequence:${p.sequenceId}` : `project:${p.id}`, setName: p.name.replace(/ \(sequence\)$/, ''), variant: p.sequenceId ? `Shot ${variant.toLowerCase()}` : variant, rank: (o.kind === 'final' ? 0 : 10 + (o.candidate || 0)) + (run ? (runs.size - run) * 100 : 0), projectId: p.sequenceId ? null : p.id, sequenceId: p.sequenceId || null, jobId: j.id, mode: req.mode || null, character: req.character || null, aspect: req.aspect || null })
        }
      }
    }
    for (const sq of this.listSequences()) {
      const v = this.sequenceView(sq.id)
      const set = { set: `sequence:${sq.id}`, setName: sq.name, sequenceId: sq.id, projectId: null }
      for (const x of v.versions) if (x.file) items.push({ key: `${sq.id}:${x.id}`, label: `${sq.name} · ${x.label}`, group: 'Sequences', at: x.createdAt, file: x.file, ...set, variant: x.label, rank: 5 })
      for (const r of v.renders) if (r.file) items.push({ key: `${sq.id}:r:${r.id}`, label: `${sq.name} · final`, group: 'Sequences', at: r.createdAt, file: r.file, ...set, variant: 'Final', rank: 0 })
    }
    const seen = new Set() // a finish job lists its picked preview again
    const out = items.filter((i) => !seen.has(i.file.path || i.file.url) && seen.add(i.file.path || i.file.url)).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    const named = new Map() // the same version made twice (a SeedVR2 run repeated) reads "… (2)" for the newer one
    for (const i of [...out].reverse()) {
      const k = `${i.set}|${i.variant}`
      const n = (named.get(k) || 0) + 1
      named.set(k, n)
      if (n > 1) Object.assign(i, { variant: `${i.variant} (${n})`, label: `${i.label} (${n})` })
    }
    return out
  }

  // H3 models the ComfyUI can load, and each workflow's default (Settings -> Models).
  async h3Models() {
    const all = comboOptions(await this.comfy.objectInfo('UNETLoader'), 'UNETLoader', 'unet_name') || []
    const t = this.template
    // a default names the file as this ComfyUI lists it (top of the folder or in a subfolder; GitHub #29)
    const listed = (n) => all.find((o) => fileBase(o) === fileBase(n)) || n
    return {
      models: all.filter((n) => /h3|minimax/i.test(n)),
      defaults: Object.fromEntries(Object.entries({ text: t['101'].inputs.unet_name, frames: t['201'].inputs.unet_name, reference: t['301'].inputs.unet_name, continue: t['601'].inputs.unet_name, takePlain: t['201'].inputs.unet_name, take: t['301'].inputs.unet_name, retake: t['301'].inputs.unet_name }).map(([k, v]) => [k, listed(v)]))
    }
  }

  // The text encoders and VAEs this ComfyUI can load (Create → Advanced, list_samplers): every file, the ones that fit
  // H3 marked, and the workflow's own as this ComfyUI lists it.
  async h3Loaders() {
    const [c, v] = await Promise.all([this.comfy.objectInfo('CLIPLoader'), this.comfy.objectInfo('VAELoader')])
    const textEncoders = comboOptions(c, 'CLIPLoader', 'clip_name') || []
    const vaes = comboOptions(v, 'VAELoader', 'vae_name') || []
    const t = this.template
    // the default is the file a render really gets: the version Settings → Setup chose (Comfy.submit swaps it in), as
    // this ComfyUI lists it
    const files = (await this.comfy.filesFor?.().catch(() => null)) || {}
    const listed = (all, n) => {
      const to = files[n] ?? files[fileBase(n)] ?? n
      return all.find((o) => fileBase(o) === fileBase(to)) || to
    }
    return {
      textEncoders,
      vaes,
      fits: { textEncoders: textEncoders.filter(fitsH3TextEncoder), vaes: vaes.filter(fitsH3Vae) },
      defaults: { textEncoder: listed(textEncoders, t['2'].inputs.clip_name), vae: listed(vaes, t['3'].inputs.vae_name) }
    }
  }
  // A text encoder or VAE picked for a shot must be one this ComfyUI has (when it answers; the render says otherwise)
  async checkLoaders({ textEncoder, vae } = {}) {
    if (!textEncoder && !vae) return
    const l = await this.h3Loaders().catch(() => null)
    if (!l) return
    if (textEncoder && l.textEncoders.length && !l.textEncoders.includes(textEncoder)) throw new Error(`This ComfyUI has no text encoder "${textEncoder}". Pick one from the list (Advanced → Text encoder).`)
    if (vae && l.vaes.length && !l.vaes.includes(vae)) throw new Error(`This ComfyUI has no VAE "${vae}". Pick one from the list (Advanced → VAE).`)
  }

  // LoRA names ComfyUI lists, and the loras folder new character LoRAs go in: the one already holding
  // "MiniMax H3" (ComfyUI may list its install's own folder first, ahead of a shared one).
  async loraNames() {
    return comboOptions(await this.comfy.objectInfo('LoraLoaderModelOnly'), 'LoraLoaderModelOnly', 'lora_name') || []
  }
  async loraRoot() {
    noOwnLorasOnIvCloud(this.comfy)
    const folders = (await fetch(`${this.comfy.url}/experiment/models`, { headers: this.comfy.headers() }).then((r) => r.json())).find((f) => f.name === 'loras')?.folders || []
    const real = folders.filter((f) => fs.existsSync(f))
    const root = real.find((f) => fs.existsSync(path.join(f, 'MiniMax H3'))) || real[0]
    if (!root) throw new Error("Couldn't find this ComfyUI's loras folder (character downloads need a ComfyUI on this PC).")
    return root
  }

  // Character LoRAs and RefMods the ComfyUI can load (for new characters and refmods in a request).
  async choices() {
    const refmod = this.template['1101'].class_type
    const [l, r] = await Promise.all([this.comfy.objectInfo('LoraLoaderModelOnly'), this.comfy.objectInfo(refmod)])
    return { loras: comboOptions(l, 'LoraLoaderModelOnly', 'lora_name') || [], refmods: (comboOptions(r, refmod, 'mod_1') || []).filter((n) => n !== '(none)') }
  }

  // ---------- prompt writer ----------
  // request: {idea, mode, seconds, aspect, character, media, sequence, previous}. engine: local | claude | codex |
  // contextir; model: the local model, or the Claude Code or Codex model ('' for the person's own default).
  async writePrompt(request, { engine = 'local', apiKey = null, model } = {}) {
    let { idea, character: charId = 'none', mode = 'text', seconds = 5, aspect = '16:9', media = [], sequence = false, previous = null } = request
    if (!idea?.trim()) throw new Error('Describe the idea first.')
    // a Seedance 2.5 shot: its own guide and reference names (seedwriter.js); Context IR is H3's own rewriter
    // an LTX 2.5 shot: one plain paragraph in LTX's own style (ltx.js)
    if (request.engine === LTX) return writeLtx({ writer: { engine: engine === 'contextir' ? 'local' : engine, model: engine === 'contextir' ? undefined : model }, idea, mode, seconds, frames: mode === 'frames' ? media.map((m) => m.file || m.path).filter(Boolean) : [], cpu: engine === 'local' && (await this.gpuBusy()) })
    // a MAGI-2 shot (magi.js) takes plain sentences and @image1 references too: the same writer with MAGI-2's own rules
    // a HappyWan shot (happywan.js) too, with HappyWan's own rules (Alibaba's naming, Wan's dialogue and shot forms)
    // Kling 4.5 (kling.js) and Muse Video 2 (muse.js) too, each with its own rules; Kling's by its prompt mode
    if ([SEEDANCE, MAGI, HAPPYWAN, KLING, MUSE].includes(request.engine)) {
      const character = charId === 'none' ? null : this.characters().find((c) => c.id === charId) || null
      const files = media.map((m) => ({ kind: m.kind, file: m.file || m.path, ...(mode === 'reference' && hasCard(m.card) ? { what: cardText(m.kind, m.card) } : {}) }))
      // an Anime scene: the writer is told the look and weaves it into the model's own form; the look is checked after
      const look = request.anime ? animeLook(request.anime) : null
      if (look) idea = animeIdea(idea, look)
      const written = await writeSeedance({ engine: engine === 'contextir' ? 'local' : engine, model: engine === 'contextir' ? undefined : model, idea, mode, seconds, character, face: character ? this.facePicture(character, this.resourcesDir) : null, media: files, voiceLine: request.voiceLine || null, resourcesDir: this.resourcesDir, cpu: engine === 'local' && (await this.gpuBusy()), target: request.engine === MAGI ? 'magi2' : request.engine === HAPPYWAN ? 'happywan' : request.engine === KLING ? 'kling45' : request.engine === MUSE ? 'muse2' : 'seedance', variant: request.engine === KLING ? request.promptMode || 'director' : null })
      return look && typeof written === 'string' ? animePrompt(written, look) : written
    }
    const character = charId === 'none' ? null : this.characters().find((c) => c.id === charId) || null
    const files = media.map((m) => ({ kind: m.kind, file: m.file || m.path, ...(mode === 'reference' && hasCard(m.card) ? { card: m.card } : {}) }))
    // the others picked in "Who's in it" (GitHub #30): the writer names them, and the render attaches their faces
    const also = (request.with || []).filter((id) => id !== charId).map((id) => this.characters().find((c) => c.id === id)?.name).filter(Boolean)
    if (also.length) idea = `${idea.trim()}\n\nAlso in the shot: ${also.join(', ')}. Name them by first name; never describe their face, hair or voice (their pictures carry those).`
    if (engine === 'local') return writeLocal({ idea, mode, seconds, character, sequence, previous, media: files, model, cpu: await this.gpuBusy() })
    if (isHarness(engine)) return writeHarness({ engine, model, idea, mode, seconds, character, sequence, previous, media: files })
    if (engine !== 'contextir') throw new Error(`Unknown writer "${engine}".`)
    if (!apiKey) throw new Error('MiniMax Context IR needs a Comfy.org API key. Add it in Settings → Prompt writer.')
    noComfyCreditsOnIvCloud(this.comfy)
    const staged = []
    for (const m of files) staged.push({ kind: m.kind, name: await this.stage(m.file, 'iv_studio') })
    const graph = contextIrGraph({ idea, mode, seconds, aspect, character, media: staged, sequence })
    // Choosing Context IR in Settings (which shows its price, a few cents a prompt) is the OK for each prompt.
    const promptId = await this.comfy.submit(graph, { api_key_comfy_org: apiKey, iv_studio: { kind: 'write_prompt' } }, { front: true, spend: { approvedUsd: 0.25 } })
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      const h = (await this.comfy.history(promptId))[promptId]
      if (!h) continue
      const err = h.status?.messages?.find((m) => m[0] === 'execution_error')
      if (err) throw new Error(`Context IR: ${err[1].exception_message}`.slice(0, 600))
      const text = h.outputs?.out?.text?.[0]
      if (!text) throw new Error('Context IR returned no prompt.')
      return fromContextIr(text, character)
    }
    throw new Error('Context IR took too long. Try again.')
  }

  // engine: local, claude or codex (Context IR writes one shot at a time, so a story falls back to local).
  async writeStory({ story, shots = 3, seconds = 10, character: charId = 'none' }, { engine = 'local', model } = {}) {
    if (!story?.trim()) throw new Error('Write the story first.')
    const character = charId === 'none' ? null : this.characters().find((c) => c.id === charId) || null
    const harness = isHarness(engine)
    return writeStoryLocal({ story, shots: Math.min(8, Math.max(1, shots)), seconds, character, engine: harness ? engine : 'local', model, cpu: harness ? false : await this.gpuBusy() })
  }

  // True while ComfyUI is rendering; the local writer then stays on the CPU so it can't take H3's VRAM.
  async gpuBusy() {
    try {
      return (await this.comfy.queue()).queue_running.length > 0
    } catch {
      return false
    }
  }

  // ---------- sequences ----------
  // A sequence is a list of shots that plays as one video. Each render (a whole take, the last shot of a
  // shot-by-shot chain, or a retake) is a version; a render-out finishes one version with DLSS.
  sequenceFile = (id) => path.join(this.dataDir, 'sequences', `${id}.json`)
  listSequences() {
    const dir = path.join(this.dataDir, 'sequences')
    if (!fs.existsSync(dir)) return []
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(dir, f), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => ({ id: s.id, name: s.name, method: s.method, shots: s.shots.length, versions: s.versions.length, renders: s.renders.length, updatedAt: s.updatedAt }))
  }
  getSequence(id) {
    const s = readJson(this.sequenceFile(id), null)
    if (!s) throw new Error(`No sequence ${id}`)
    return s
  }
  writeSequence(s) {
    s.updatedAt = now()
    writeJson(this.sequenceFile(s.id), s)
    return s
  }
  createSequence(init = {}) {
    // a new sequence has its own seed (every shot of it shares it, so takes can be made again), not everyone's 4242
    const s = { ...SEQUENCE_DEFAULTS, seed: newSeed(), name: 'Untitled sequence', shots: [{ id: randomUUID().slice(0, 6), prompt: '', mode: 'text', media: [] }], ...init, id: randomUUID().slice(0, 8), createdAt: now(), projectId: null, shotJobs: {}, versions: [], renders: [], jobs: [] }
    return this.writeSequence(s)
  }
  // Edits name, settings and shots. Renders already made stay; shot-by-shot shots go stale when their inputs change.
  saveSequence(id, patch) {
    const s = this.getSequence(id)
    const allowed = ['name', 'method', 'character', 'aspect', 'megapixels', 'shotSeconds', 'steps', 'seed', 'voiceRef', 'shots', 'loras', 'takeKind', 'refs', 'startImage', 'story']
    for (const k of allowed) if (k in (patch || {})) s[k] = patch[k]
    s.loras = cleanSequenceLoras(s.loras)
    if ('takeKind' in (patch || {})) s.takeKind = patch.takeKind === 'refs' ? 'refs' : 'plain'
    if (s.refs) s.refs = { face: s.refs.face !== false, pictures: (Array.isArray(s.refs.pictures) ? s.refs.pictures : []).filter((p) => typeof p === 'string' && p).slice(0, MAX_REF_PICTURES), selfVoice: !!s.refs.selfVoice }
    if (typeof s.story !== 'string') delete s.story
    // a shot keeps the writer's idea (GitHub #40), so it is there when you come back
    s.shots = s.shots.map((sh) => ({ id: sh.id || randomUUID().slice(0, 6), prompt: sh.prompt || '', mode: sh.mode || 'text', media: sh.media || [], ...(typeof sh.idea === 'string' && sh.idea ? { idea: sh.idea } : {}) }))
    return this.writeSequence(s)
  }
  // Deletes the sequence, its renders' records and its shot-by-shot shots' project, as deleting a shot does
  // (GitHub #41: they stayed in the Library and Dashboard). The video files themselves stay where they are.
  deleteSequence(id) {
    const s = readJson(this.sequenceFile(id), null)
    if (s) {
      for (const j of s.jobs || []) fs.rmSync(this.jobFile(j), { force: true })
      if (s.projectId && fs.existsSync(this.projectFile(s.projectId))) this.deleteProject(s.projectId)
    }
    fs.rmSync(this.sequenceFile(id), { force: true })
    return true
  }

  // The sequence plus everything derived from its jobs: version files, shot-by-shot state, render-outs.
  sequenceView(id) {
    const s = this.getSequence(id)
    const job = (jid) => (jid ? readJson(this.jobFile(jid), null) : null)
    const out = (j, kind) => j?.outputs?.find((o) => o.kind === kind) || null

    // Shot by shot: a shot is fresh when its finish succeeded from the inputs it has now,
    // including the previous shot's video.
    const shots = []
    let prevRaw = null
    for (const [i, sh] of s.shots.entries()) {
      const rec = s.shotJobs[sh.id] || {}
      const pj = job(rec.previews)
      const fj = job(rec.finish)
      const raw = out(fj, i === 0 ? 'before_dlss' : 'continued_before_dlss')
      const key = this.shotKey(s, i, prevRaw)
      const fresh = !!(raw && rec.key === key)
      shots.push({ id: sh.id, previews: pj ? this.publicJob(pj) : null, finish: fj ? this.publicJob(fj) : null, raw, fresh, stale: !!rec.key && rec.key !== key, ready: i === 0 || !!prevRaw })
      prevRaw = fresh ? raw.path : null
    }

    const versions = s.versions.map((v) => {
      const j = job(v.jobId)
      return { ...v, job: j ? this.publicJob(j) : null, file: out(j, 'master') }
    })
    if (prevRaw && shots.length) versions.unshift({ id: 'shots', kind: 'shots', label: 'Shot by shot', createdAt: shots.at(-1).finish?.createdAt, job: shots.at(-1).finish, file: shots.at(-1).raw })
    const renders = s.renders.map((r) => {
      const j = job(r.jobId)
      return { ...r, job: j ? this.publicJob(j) : null, file: out(j, 'final') }
    })
    let take = null
    try {
      const t = this.takeSetup(s)
      take = { kind: t.kind, model: t.model, face: t.face, references: t.refs, script: t.script }
    } catch {}
    return { sequence: s, shots, versions, renders, take }
  }

  // sequenceView after asking ComfyUI about any of the sequence's jobs that haven't finished.
  async refreshSequence(id) {
    for (const jid of this.getSequence(id).jobs) {
      const j = readJson(this.jobFile(jid), null)
      if (j && !['success', 'error', 'cancelled'].includes(j.status)) await this.refreshJob(jid).catch(() => {})
    }
    return this.sequenceView(id)
  }

  shotKey(s, i, prevRaw) {
    const sh = s.shots[i]
    const parts = [sh.prompt, sh.mode, sh.media, s.character, s.aspect, s.megapixels, s.shotSeconds, s.steps, i ? prevRaw : null]
    // LoRAs only count once a sequence has some, so shots rendered before sequences had LoRAs stay fresh
    if (s.loras?.length) parts.push(s.loras.map((l) => [l.name, l.strength]))
    return JSON.stringify(parts)
  }

  sequenceCharacter(s) {
    return validateSequence(s, this.characters())
  }
  sequenceJob(s, j) {
    s.jobs.push(j.id)
    this.writeSequence(s)
    return j
  }

  // A one take is plain (fl2va, the prompts as written) or with references (ref2va, the references carried into
  // every shot); GitHub #38. What it uses and sends, for the sequence page and get_sequence.
  takeSetup(s) {
    const kind = takeKindOf(s)
    const character = s.character === 'none' ? null : this.characters().find((c) => c.id === s.character) || null
    const face = character ? this.facePicture(character, this.resourcesDir) : null
    const refs = kind === 'refs' ? takeReferences(s, face && fs.existsSync(face) ? face : null) : null
    const t = this.template
    const model = kind === 'refs' ? this.models.take || t['301'].inputs.unet_name : this.models.takePlain || t['201'].inputs.unet_name
    return { kind, model, refs, face: face && fs.existsSync(face) ? face : null, script: takeScript(s, refs) }
  }

  async renderTake(id) {
    const s = this.getSequence(id)
    const setup = this.takeSetup(s)
    const character = validateSequence(s, this.characters(), { face: setup.face })
    const n = s.versions.length + 1
    const name = `${slug(s.name)}_${s.id}_v${n}`
    const refs = setup.refs ? { pictures: [], voice: setup.refs.voice ? await this.stage(setup.refs.voice, 'iv_studio') : null, selfVoice: setup.refs.selfVoice } : null
    for (const p of setup.refs?.pictures || []) refs.pictures.push(await this.stage(p, 'iv_studio'))
    const startImage = s.startImage ? await this.stage(s.startImage, 'iv_studio') : null
    const { graph, resolved } = takeGraph({ template: this.template, seq: s, character, name, unet: setup.model, refs, startImage })
    // a quiet shot with a voice sample needs IV Studio's own take node; without it the voice would leak into that shot
    if (graph.take.class_type === QUIET_TAKE) {
      const info = await this.comfy.objectInfo(QUIET_TAKE).catch(() => ({}))
      if (!info?.[QUIET_TAKE]) throw new Error("A shot with no spoken line needs IV Studio's quiet-shot node, so the voice sample stays off it. Press Install missing node packs in Settings → Setup, then restart ComfyUI. Or give every shot a line.")
    }
    const j = await this.submitGraph({ kind: 'take', graph, sequenceId: s.id, name, plan: { saves: SAVES, resolved: { ...resolved, takeKind: setup.kind, model: setup.model, references: setup.refs ? { pictures: setup.refs.pictures.length, voice: !!setup.refs.voice, selfVoice: setup.refs.selfVoice } : null, startImage: !!startImage } } })
    s.versions.push({ id: `v${n}`, kind: 'take', takeKind: setup.kind, label: `Take ${s.versions.filter((v) => v.kind === 'take').length + 1}${setup.kind === 'refs' ? ' · with references' : ''}`, jobId: j.id, createdAt: j.createdAt, seed: s.seed })
    return this.sequenceJob(s, j)
  }

  versionPath(id, versionId) {
    const v = this.sequenceView(id).versions.find((x) => x.id === versionId)
    if (!v?.file?.path) throw new Error(`Version ${versionId} has no finished video yet.`)
    return { v, path: v.file.path }
  }

  // A retake of any video file (the editor's Retake): the graph Sequences use, at their defaults. The file must
  // be on the PC that runs ComfyUI.
  async retakeFile({ name, sourcePath, start, end, mode = 'both', prompt, character = 'none', seed }) {
    if (this.comfy.hosted) throw new Error('Retake in the editor runs on this PC\'s ComfyUI or your own cloud (RunPod, Modal).')
    if (!(end > start)) throw new Error('The retake must end after it starts.')
    const ch = character === 'none' ? null : this.characters().find((c) => c.id === character) || null
    const base = `${slug(name)}_${randomUUID().slice(0, 6)}`
    // the person's own cloud reads the clip from ComfyUI's input folder (uploaded), not from this PC's path
    const src = await this.videoSource(sourcePath)
    const { graph } = retakeGraph({ template: this.template, seq: { ...SEQUENCE_DEFAULTS }, character: ch, name: base, sourcePath: src.video, prompt, start, end, mode, seed: seed ?? newSeed(), unet: this.models.retake })
    graph.src.class_type = src.cls
    return this.submitGraph({ kind: 'retake', graph, name: base, plan: { saves: SAVES, resolved: { start, end, mode } } })
  }

  async retakeSequence(id, { versionId, prompt, start, end, mode = 'both', seed }) {
    const s = this.getSequence(id)
    const character = this.sequenceCharacter(s)
    if (!prompt?.trim()) throw new Error('Describe what should happen in the retake.')
    if (!(end > start)) throw new Error('The retake must end after it starts.')
    const { v, path: sourcePath } = this.versionPath(id, versionId)
    const n = s.versions.length + 1
    const name = `${slug(s.name)}_${s.id}_v${n}`
    const { graph } = retakeGraph({ template: this.template, seq: s, character, name, sourcePath, prompt, start, end, mode, seed: seed ?? s.seed + n, unet: this.models.retake })
    const j = await this.submitGraph({ kind: 'retake', graph, sequenceId: s.id, name, plan: { saves: SAVES, resolved: { start, end, mode } } })
    s.versions.push({ id: `v${n}`, kind: 'retake', label: `Retake of ${v.label}, ${start}–${end} s`, jobId: j.id, createdAt: j.createdAt, source: versionId, start, end, mode, prompt })
    return this.sequenceJob(s, j)
  }

  async renderOutSequence(id, { versionId, normalize = false, scale = 1, fps = 0 }) {
    const s = this.getSequence(id)
    const { path: sourcePath } = this.versionPath(id, versionId)
    const name = `${slug(s.name)}_${s.id}_${versionId}_final`
    const { graph } = renderOutGraph({ template: this.template, name, sourcePath, normalize, scale, fps })
    const j = await this.submitGraph({ kind: 'renderout', graph, sequenceId: s.id, name, plan: { saves: SAVES, resolved: { normalize, scale, fps } } })
    s.renders.push({ id: j.id, versionId, jobId: j.id, createdAt: j.createdAt, normalize, scale, fps })
    return this.sequenceJob(s, j)
  }

  // Shot by shot: shot 1 is hunted like any shot; every later shot continues from the previous shot's video.
  async huntShot(id, index, { seed } = {}) {
    const s = this.getSequence(id)
    this.sequenceCharacter(s)
    const view = this.sequenceView(id)
    const sh = s.shots[index]
    if (!sh) throw new Error(`No shot ${index + 1}.`)
    const prev = index > 0 ? view.shots[index - 1] : null
    if (prev && !prev.fresh) throw new Error(`Finish shot ${index} first; shot ${index + 1} continues from it.`)
    if (!s.projectId) s.projectId = this.createProject(`${s.name} (sequence)`, s.id).id
    const base = { prompt: sh.prompt, character: s.character, aspect: s.aspect, seconds: s.shotSeconds, steps: s.steps, seed: seed ?? s.seed + index * 100, extraLoras: s.loras || [] }
    const request = prev
      ? { ...base, mode: 'continue', media: [{ kind: 'video', file: prev.raw.path }], megapixels: s.megapixels, overlapFrames: 22 }
      : { ...base, mode: sh.mode || 'text', media: sh.media || [], previews: 3 }
    const j = await this.generatePreviews({ projectId: s.projectId, ...request })
    s.shotJobs[sh.id] = { previews: j.id, finish: null, key: this.shotKey(s, index, prev?.raw?.path || null) }
    return this.sequenceJob(s, j)
  }

  async finishShot(id, index, { candidate = 1 } = {}) {
    const s = this.getSequence(id)
    const sh = s.shots[index]
    const rec = s.shotJobs[sh?.id]
    if (!rec?.previews) throw new Error(`Hunt shot ${index + 1} first.`)
    const j = await this.finishCandidate({ jobId: rec.previews, candidate, megapixels: Math.max(0.5, s.megapixels), audio: 'pass', fps: 0, upscale2x: false })
    rec.finish = j.id
    return this.sequenceJob(s, j)
  }

  // The shot-by-shot runs of a sequence live in its own project. For each of that project's preview runs: the shot
  // it belongs to (linked), or the shot it could be linked to (a run made from the project's page with "Edit and run
  // again" before those edits went through the sequence), or why it can't be.
  sequenceRunsOf(projectId) {
    const project = this.getProject(projectId)
    if (!project.sequenceId) return null
    let s
    try {
      s = this.getSequence(project.sequenceId)
    } catch {
      return null
    }
    const view = this.sequenceView(s.id)
    const runs = {}
    for (const jid of project.jobs) {
      const j = readJson(this.jobFile(jid), null)
      if (j?.kind !== 'previews') continue
      const linked = s.shots.findIndex((sh) => s.shotJobs[sh.id]?.previews === jid)
      if (linked >= 0) {
        runs[jid] = { index: linked, linked: true }
        continue
      }
      const req = j.plan?.request || {}
      let index = -1
      if (req.mode !== 'continue') index = 0
      else {
        const src = req.media?.[0]?.file
        index = view.shots.findIndex((x, i) => i > 0 && view.shots[i - 1].fresh && view.shots[i - 1].raw?.path === src)
      }
      const problem = index < 0 ? 'It continues from a shot that has changed since, so it no longer fits the sequence.' : this.shotRunMismatch(s, index, j)
      runs[jid] = { index, linked: false, ...(problem && { problem }) }
    }
    return { sequenceId: s.id, sequenceName: s.name, method: s.method, runs }
  }

  // Why a preview run can't stand as shot `index` of a sequence (its settings differ), or null.
  shotRunMismatch(s, index, j) {
    if (j.status !== 'success') return 'It has not finished rendering.'
    const req = j.plan?.request || {}
    const diff = []
    if ((req.character || 'none') !== (s.character || 'none')) diff.push('character')
    if (req.aspect !== s.aspect) diff.push('frame shape')
    if (Number(req.seconds) !== Number(s.shotSeconds)) diff.push('shot length')
    if (Number(req.steps) !== Number(s.steps)) diff.push('steps')
    if (index > 0 && req.mode !== 'continue') diff.push('mode (later shots continue the one before)')
    if (index === 0 && req.mode === 'continue') diff.push('mode (the first shot starts fresh)')
    if (index > 0 && Number(req.megapixels) !== Number(s.megapixels)) diff.push('size')
    if (JSON.stringify((req.extraLoras || []).map((l) => [l.name, l.strength])) !== JSON.stringify((s.loras || []).map((l) => [l.name, l.strength]))) diff.push('LoRAs')
    return diff.length ? `Its ${diff.join(', ')} differ${diff.length === 1 ? 's' : ''} from the sequence's.` : null
  }

  // Makes a preview run of the sequence's project shot `index`: the shot takes the run's prompt (and, for shot 1,
  // its mode and pictures), and the run's latest good finish, if any, becomes the shot's finish.
  linkShotRun(id, { jobId, index }) {
    const s = this.getSequence(id)
    const sh = s.shots[index]
    if (!sh) throw new Error(`No shot ${index + 1}.`)
    const j = readJson(this.jobFile(jobId), null)
    if (!j || j.kind !== 'previews' || !s.projectId || j.projectId !== s.projectId) throw new Error("That run isn't one of this sequence's.")
    const view = this.sequenceView(id)
    const req = j.plan?.request || {}
    if (index > 0) {
      const prev = view.shots[index - 1]
      if (!prev.fresh || prev.raw?.path !== req.media?.[0]?.file) throw new Error(`That run doesn't continue from shot ${index}'s current video.`)
    }
    const problem = this.shotRunMismatch(s, index, j)
    if (problem) throw new Error(`That run can't be shot ${index + 1}. ${problem}`)
    const asked = j.plan?.asked || {}
    sh.prompt = asked.prompt ?? req.prompt
    if (index === 0) {
      sh.mode = asked.mode || req.mode || 'text'
      sh.media = (asked.media || req.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path }))
    }
    const rawKind = index === 0 ? 'before_dlss' : 'continued_before_dlss'
    const finishes = this.getProject(s.projectId)
      .jobs.map((fid) => readJson(this.jobFile(fid), null))
      .filter((f) => f?.kind === 'finish' && f.parent === jobId && f.status === 'success' && f.outputs?.some((o) => o.kind === rawKind))
    s.shotJobs[sh.id] = { previews: jobId, finish: finishes.at(-1)?.id || null, key: this.shotKey(s, index, index > 0 ? view.shots[index - 1].raw.path : null) }
    this.writeSequence(s)
    return this.sequenceView(id)
  }

  // ---------- jobs ----------
  jobFile = (id) => path.join(this.dataDir, 'jobs', `${id}.json`)

  getJob(id, { refresh = true } = {}) {
    const job = readJson(this.jobFile(id), null)
    if (!job) throw new Error(`No job ${id}`)
    return refresh ? job : job
  }
  // The newest render that failed in the last `withinMs` (30 minutes), for the chat's context: its name, kind,
  // how long ago, and the reason in words (failures.js) or ComfyUI's own first line. Looks at the 40 newest jobs.
  recentProblem({ withinMs = 30 * 60 * 1000, now = Date.now() } = {}) {
    const dir = path.join(this.dataDir, 'jobs')
    if (!fs.existsSync(dir)) return null
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .filter((x) => x.t > now - withinMs)
      .sort((a, b) => b.t - a.t)
      .slice(0, 40)
    for (const { f, t } of files) {
      const job = readJson(path.join(dir, f), null)
      if (job?.status !== 'error') continue
      const ex = explainFailure(job.error, { where: job.where, kind: job.kind })
      return { jobId: job.id, name: job.name || null, kind: job.kind || null, minutesAgo: Math.max(0, Math.round((now - t) / 60000)), reason: ex?.title || String(job.error || 'it failed').split('\n')[0].slice(0, 200) }
    }
    return null
  }
  // Adds fields to a saved job (its take ranking); returns the job as the window sees it.
  updateJob(id, patch) {
    const job = { ...this.getJob(id), ...patch }
    writeJson(this.jobFile(id), job)
    return this.publicJob(job)
  }

  async refreshJob(id) {
    const job = this.getJob(id)
    if (['success', 'error', 'cancelled'].includes(job.status)) return this.publicJob(job)
    if (job.amdWaiting) return this.amdWaitingJob(job)
    if (onFal(job)) return this.refreshFal(job)
    if (onHiggsfield(job)) return this.refreshMagi(job)
    let h
    try {
      h = (await this.comfy.history(job.promptId))[job.promptId]
    } catch (err) {
      return this.publicJob({ ...job, note: err.message })
    }
    if (h) return this.settleJob(job, h)
    const q = await this.comfy.queue()
    if (q.queue_running.some((i) => i[1] === job.promptId)) job.status = 'running'
    else {
      const pos = q.queue_pending.findIndex((i) => i[1] === job.promptId)
      // its ComfyUI forgot it (a new cloud pod or container), but its files may be on the volume (volumerescue.js)
      if (pos < 0) {
        const found = await this.fromVolumeFor(job)
        if (found) return this.settleJob(job, found)
      }
      if (pos < 0 && (await this.lostByComfy(job))) return this.publicJob(job)
      if (pos < 0 && job.lostCheck) return this.refreshJob(id) // it finished between the two questions
      job.status = pos >= 0 ? 'queued' : job.status
      job.queuePosition = pos >= 0 ? pos + 1 + q.queue_running.length : undefined
    }
    // a hunt still running: the takes it has saved so far, so the window can show and finish them now
    const partial = job.kind === 'previews' && this.partial.get(job.promptId)
    const sofar = partial ? this.collectOutputs(job, partial).filter((o) => o.kind === 'preview') : []
    return this.publicJob({ ...job, progress: this.progress.get(job.promptId), ...(sofar.length ? { outputs: sofar } : {}) })
  }

  // A finished render, from ComfyUI's history entry for it (or one rebuilt from the files it saved: fromVolumeFor).
  async settleJob(job, h) {
    const msgs = h.status?.messages || []
    const err = msgs.find((m) => m[0] === 'execution_error')
    const interrupted = msgs.find((m) => m[0] === 'execution_interrupted')
    job.status = err ? 'error' : interrupted ? 'cancelled' : h.status?.status_str === 'success' ? 'success' : 'error'
    if (err) job.error = explainRenderError(`${err[1].node_type}: ${err[1].exception_message}`).slice(0, 1200)
    const t = msgs.filter((m) => ['execution_start', 'execution_success', 'execution_error'].includes(m[0])).map((m) => m[1].timestamp)
    if (t.length > 1) job.seconds = Math.round((t.at(-1) - t[0]) / 1000)
    // which of IV Cloud's GPUs did it (ivcloud.js history), so its time can be compared (ivcloudauth.js)
    if (h.status?.gpu) job.ivcloudGpu = h.status.gpu
    job.outputs = this.collectOutputs(job, h.outputs || {})
    this.partial.delete(job.promptId)
    // a finish that made no final isn't ready, whatever ComfyUI calls it (GitHub #145)
    if (job.kind === 'finish' && job.status === 'success' && !job.outputs.some((o) => o.kind === 'final')) {
      job.status = 'error'
      job.error = noFinal(job.refused)
    }
    if (job.plan?.engine === SEEDANCE) await this.keepLocal(job)
    if (job.plan?.engine === MAGI) await this.keepLocal(job, 'magi2')
    if (job.plan?.engine === HAPPYWAN) await this.keepLocal(job, 'happywan')
    // an Anime scene on Comfy credits: its takes and final re-timed to the look's drawings per second (anime.js)
    if (this.animeOf(job) && job.status === 'success') await this.animeOutputs(job)
    // Incognito (incogvault.js): its files move out of ComfyUI's folders into the Incognito data folder
    if (this.vault) await this.vault.afterRender(job, h).catch((err) => (job.vaultError = err.message))
    job.finishedAt = now()
    writeJson(this.jobFile(job.id), job)
    // and once that's written, ComfyUI forgets the prompt
    if (this.vault) await this.vault.forget(job)
    // One final (Create): the one take's finish starts as soon as the take is done
    if (job.kind === 'previews' && job.status === 'success' && job.plan?.autoFinish && !job.autoFinishJob && !job.autoFinishError) {
      try {
        const f = await this.finishCandidate({ jobId: job.id, ...job.plan.autoFinish })
        job.autoFinishJob = f.id
      } catch (err) {
        job.autoFinishError = err.message
      }
      writeJson(this.jobFile(job.id), job)
    }
    // a finish whose enhancer is SeedVR2: its enhance step starts as soon as the finish is done
    if (job.kind === 'finish' && job.status === 'success' && job.plan?.finish?.enhancer === 'seedvr2' && !job.enhanceJob) {
      try {
        const e = await this.enhanceFinal({ jobId: job.id, engine: 'seedvr2', resolution: job.plan.finish.enhanceResolution, detail: job.plan.finish.enhanceDetail || 0 })
        job.enhanceJob = e.id
      } catch (err) {
        job.enhanceError = err.message
      }
      writeJson(this.jobFile(job.id), job)
    }
    await this.freeAfterRun(job)
    // Incognito: what was put back in ComfyUI for this render goes again once ComfyUI is idle
    this.vault?.cleanup().catch(() => {})
    return this.publicJob(job)
  }

  // After a render ComfyUI keeps its models loaded and the run's in-between results in memory: the next render starts
  // sooner, but gigabytes of RAM and graphics memory stay held until then (Matthew, 2026-12-03: "it holds on to RAM
  // after a run"). With Free memory after a render on (settings.freeAfterRender, on unless turned off; the app and the
  // MCP server set freeAfterRender like livePreview), ComfyUI lets them go once its queue is empty, so never while a
  // finish or SeedVR2 step this render started, or anyone's next job, waits. Only this PC's ComfyUI. Without
  // freeAfterRender (tests, older callers) nothing changes. Returns true when it asked ComfyUI to free.
  async freeAfterRun(job) {
    if (typeof this.freeAfterRender !== 'function' || !this.freeAfterRender()) return false
    if (this.comfy.remote || (job.where || 'local') !== 'local') return false
    try {
      const q = await this.comfy.queue()
      if (q.queue_running.length || q.queue_pending.length) return false
      await this.comfy.freeMemory()
      return true
    } catch {
      return false
    }
  }

  // A cloud render ComfyUI no longer knows (its history went with the old pod or container): its saved files, looked
  // for on the volume by the names its graph gave them (job.saves, from comfy.js submit), as a history entry, or
  // null. Only on the person's own cloud: this PC's ComfyUI keeps its files where they always were, and Comfy Cloud
  // isn't ComfyUI's queue. Never wakes a sleeping GPU (Comfy.lookFile has no waker).
  async fromVolumeFor(job) {
    if (job.where !== 'cloud' || !this.comfy.remote || this.comfy.hosted || !job.saves?.length) return null
    const outputs = await fromVolume(job.saves, (f) => this.comfy.lookFile(f), { since: job.createdAt }).catch(() => null)
    if (!outputs) return null
    job.note = 'Found on your cloud storage: ComfyUI had restarted, so it no longer listed this render.'
    job.rescued = true
    return { status: { status_str: 'success', messages: [] }, outputs }
  }

  // A job that is neither in ComfyUI's queue nor in its history: ComfyUI restarted (or its queue was cleared) before
  // it finished, and a restart forgets both, so it would stay "queued" for good. It's marked failed with a plain
  // reason (failures.js 'lost'), so the pages offer Try again. Only the ComfyUI the job went to can say so: a job sent
  // to another address (the person switched ComfyUI, or a cloud GPU since) is left alone, and so is Comfy Cloud,
  // whose queue isn't ComfyUI's. History is asked a second time first, in case the job finished between the history
  // and queue answers (then job.lostCheck sends refreshJob round again). Returns true when it marked the job lost.
  async lostByComfy(job) {
    if (!job.promptId || this.comfy.hosted) return false
    if ((job.where || 'local') !== (this.comfy.remote ? 'cloud' : 'local')) return false
    if (job.server && job.server !== this.comfy.url) return false
    const again = (await this.comfy.history(job.promptId).catch(() => null))?.[job.promptId]
    if (again) {
      job.lostCheck = true
      return false
    }
    // another process (the app or the MCP server) settled it meanwhile and ComfyUI already forgot it (Incognito)
    const disk = readJson(this.jobFile(job.id), null)
    if (disk && ['success', 'error', 'cancelled'].includes(disk.status)) {
      Object.assign(job, disk)
      return true
    }
    job.status = 'error'
    job.lost = true
    // on this PC's ComfyUI on Windows with an AMD card, most likely ComfyUI's known crash (GitHub #94, amdcrash.js)
    job.error = (job.where || 'local') === 'local' && (await this.comfy.rocmWindows().catch(() => false)) ? AMD_LOST_JOB : LOST_JOB
    job.finishedAt = now()
    writeJson(this.jobFile(job.id), job)
    return true
  }

  // ---------- Retry a failed render as it was (GitHub #86) ----------
  // Why this job must not be sent again from here, in plain words, or null when it can be. Only a render that is known
  // to have failed (status error: ComfyUI said so, or lost it), made on this PC with a free model (H3 or LTX 2.5),
  // while this PC's ComfyUI is the one in use. A paid model's run is never sent again from here: it may have been
  // charged, so the person checks the account and films it again themselves. One still waiting, stopped by the person
  // or finished is not a failure.
  retryBlock(job) {
    if (!job || job.status !== 'error') return 'Only a render that failed can be sent again.'
    if (!['previews', 'finish'].includes(job.kind)) return 'Only a shot’s takes or its finish can be sent again.'
    if (job.plan?.engine && job.plan.engine !== LTX) return 'It was made with a paid model, so it isn’t sent again for you: check the account, then film it again from the shot.'
    if ((job.where || 'local') !== 'local') return 'It ran on a cloud GPU, so it isn’t sent again for you: film it again from the shot.'
    if (this.comfy.remote) return 'It ran on this PC, and IV Studio is using a cloud GPU now: switch back to this PC, or film it again from the shot.'
    if (job.kind === 'previews') return retryRequest(job) ? null : 'It was made before IV Studio kept what a render was asked for: film it again from the shot.'
    const source = job.parent ? readJson(this.jobFile(job.parent), null) : null
    if (!source || source.kind !== 'previews' || source.status !== 'success') return 'The takes it was finishing are gone: film the shot again.'
    if (!job.plan?.finish?.candidate) return 'It doesn’t say which take it was finishing: pick the take again.'
    return null
  }
  // Sends a failed render again exactly as it was: a hunt with its words, pictures, takes and seed (retryRequest), a
  // finish with the same take and finish settings. A new job in the same shot; the failed one stays in its history.
  async retryJob(id) {
    const { kind, input } = this.retryInput(id)
    return kind === 'finish' ? this.finishCandidate(input) : this.generatePreviews(input)
  }
  // What retryJob sends, for the queue to send instead (Film it with the AMD crash guard on, GitHub #94):
  // { kind: 'previews' | 'finish', input }. Throws when it can't be sent again (retryBlock).
  retryInput(id) {
    const job = this.getJob(id, { refresh: false })
    const why = this.retryBlock(job)
    if (why) throw new Error(why)
    return job.kind === 'finish' ? { kind: 'finish', input: { jobId: job.parent, ...job.plan.finish } } : { kind: 'previews', input: retryRequest(job) }
  }

  async cancelJob(id) {
    const job = this.getJob(id)
    if (['success', 'error', 'cancelled'].includes(job.status)) return { job: this.publicJob(job), result: 'already finished' }
    // held by the AMD crash guard and not sent yet: it just leaves the line
    if (job.amdWaiting && this.amdLine.some((x) => x.jobId === id)) {
      this.amdLine = this.amdLine.filter((x) => x.jobId !== id)
      Object.assign(job, { status: 'cancelled', amdWaiting: undefined, finishedAt: now() })
      writeJson(this.jobFile(job.id), job)
      return { job: this.publicJob(job), result: 'removed from queue' }
    }
    if (onFal(job)) return this.cancelFal(job)
    if (onHiggsfield(job)) return this.cancelMagi(job)
    const result = await this.comfy.cancel(job.promptId)
    if (result === 'removed from queue') {
      job.status = 'cancelled'
      writeJson(this.jobFile(job.id), job)
      this.vault?.cleanup().catch(() => {})
    }
    // not in the queue: it finished meanwhile, or ComfyUI lost it (a restart), which refreshJob settles
    if (result === 'not queued') return { job: await this.refreshJob(id).catch(() => this.publicJob(job)), result }
    return { job: this.publicJob(job), result }
  }

  collectOutputs(job, outputs) {
    const list = []
    const file = (f, kind, extra = {}) => ({ kind, path: f.fullpath || null, url: this.comfy.viewUrl(f), filename: f.filename, subfolder: f.subfolder, ...extra })
    const videoOf = (o) => (o?.gifs || []).filter((f) => /\.mp4$/i.test(f.filename)).sort((a, b) => /-audio/.test(b.filename) - /-audio/.test(a.filename))[0]
    if (job.plan?.engine === MAGI || job.plan?.engine === HAPPYWAN) {
      // MAGI-2 or HappyWan on Comfy credits (magi.js magiGraph, happywan.js happyWanGraph): take n saved by save<n>,
      // final as it is
      if (job.kind === 'previews') for (const t of takesFrom(outputs, job.plan.resolved.previews)) list.push(file(t.file, 'preview', { candidate: t.candidate, seed: job.plan.resolved.seeds[t.candidate - 1] }))
      return list
    }
    if (job.plan?.engine === SEEDANCE) {
      // Seedance 2.5 (seedance.js): its takes, each with the draft task id a 1080p finish needs, or the final
      if (job.kind === 'previews') for (const t of takesFrom(outputs, job.plan.resolved.previews)) list.push(file(t.file, 'preview', { candidate: t.candidate, seed: job.plan.resolved.seeds[t.candidate - 1], draftTaskId: t.draftTaskId }))
      else if (job.plan.finish?.way === 'local') {
        // the free finish on this PC (h3refine.js): H3's pass saved by VHS, then the path DLSS 5 answers with
        const v = videoOf(outputs.save)
        const p = outputs.out?.text?.[0]
        if (v) list.push(file(v, p ? 'before_dlss' : 'final'))
        if (p) list.push(this.fileFromPath(p, 'final'))
      } else {
        const f = finalFrom(outputs)
        if (f) list.push(file(f, 'final'))
      }
      return list
    }
    if (job.plan?.engine === LTX) {
      // LTX 2.5 (ltx.js): take n saved by save<n>, a final by save
      if (job.kind === 'previews') for (const t of ltxTakes(outputs, job.plan.resolved.previews)) list.push(file(t.file, 'preview', { candidate: t.candidate, seed: job.plan.resolved.seeds[t.candidate - 1] }))
      else {
        const v = videoOf(outputs.save)
        if (v) list.push(file(v, 'final'))
      }
      return list
    }
    if (job.plan?.replace) {
      // OpenJutsu's workflows: the final video (Context Loop assembly or VHS), plus mask and "who is who" previews
      const fin = job.plan.replace.finalNode
      for (const [nid, out] of Object.entries(outputs)) {
        for (const f of [...(out.gifs || []), ...(out.videos || []), ...(out.video || [])]) if (/\.(mp4|webm|mov)$/i.test(f.filename)) list.push(file(f, nid === fin ? 'final' : 'video'))
        // a path, or (Context Loop 0.7.x) a sentence about it: "assembled 2 generated clips with ffmpeg; hard cuts -> F:\...\x.mp4; generated audio -> ..."
        for (const t of out.text || []) {
          const p = typeof t === 'string' && (t.match(/->\s*([^;]+?\.(?:mp4|webm|mov))\s*(?:;|$)/i)?.[1] || (/\.(mp4|webm|mov)$/i.test(t.trim()) ? t.trim() : null))
          if (p) list.push(this.fileFromPath(p, nid === fin ? 'final' : 'video'))
        }
        for (const img of out.images || []) {
          if (/\.(png|jpe?g|webp)$/i.test(img.filename)) list.push(file(img, 'image'))
          // core SaveVideo (Remake) lists its video under images; a LoadVideo's preview of the source is an input
          else if (/\.(mp4|webm|mov)$/i.test(img.filename) && img.type !== 'input') list.push(file(img, nid === fin ? 'final' : 'video'))
        }
      }
      return list
    }
    if (job.plan?.clipfx) {
      // a Freefield app (freefield.js): every saved video or picture, with the node that saved it
      for (const [nid, out] of Object.entries(outputs)) {
        for (const f of [...(out.gifs || []), ...(out.videos || []), ...(out.images || [])]) {
          if (f.type === 'input' || f.type === 'temp') continue
          if (/\.(mp4|webm|mov|mkv)$/i.test(f.filename)) list.push(file(f, 'video', { node: nid }))
          else if (/\.(png|jpe?g|webp)$/i.test(f.filename)) list.push(file(f, 'image', { node: nid }))
        }
      }
      return list
    }
    if (job.plan?.cutout) {
      // a cut-out's mask (cutout.js): a picture from SaveImage, or the mask video
      const o = outputs.mask
      const img = (o?.images || [])[0]
      const vid = (o?.gifs || []).find((f) => /\.mp4$/i.test(f.filename))
      if (img || vid) list.push(file(img || vid, 'mask'))
      return list
    }
    if (job.plan?.reframe) {
      // a reframed shot (reframe.js): the saved video with its sound
      const v = videoOf(outputs.save)
      if (v) list.push(file(v, 'final'))
      return list
    }
    if (job.plan?.enhance) {
      // Enhance: SeedVR2's saved video (with its sound), or the path DLSS 5 answers with
      const v = (o) => (o?.gifs || []).filter((f) => /\.mp4$/i.test(f.filename)).sort((a, b) => /-audio/.test(b.filename) - /-audio/.test(a.filename))[0]
      const saved = v(outputs.save)
      if (saved) list.push(file(saved, 'final'))
      const p = outputs.out?.text?.[0]
      if (p) list.push(this.fileFromPath(p, 'final'))
      return list
    }
    if (job.plan?.music || job.plan?.sound) {
      // a song (Music) or a sound (Sounds): the SaveAudio outputs
      for (const nid of Object.keys(outputs).sort()) for (const a of outputs[nid].audio || []) list.push(file(a, 'audio'))
      return list
    }
    if (job.plan?.images) {
      // a picture graph (character design stills): every SaveImage output, in node order
      for (const nid of Object.keys(outputs).sort()) for (const img of outputs[nid].images || []) list.push(file(img, 'image'))
      return list
    }
    if (job.plan?.saves) {
      const master = videoOf(outputs[SAVES.master])
      if (master) list.push(file(master, 'master'))
      const p = outputs[SAVES.final]?.text?.[0]
      if (p) list.push(this.fileFromPath(p, 'final'))
      return list
    }
    for (const [k, nid] of Object.entries(PREVIEW_SAVES)) {
      const v = videoOf(outputs[nid])
      if (v) list.push(file(v, 'preview', { candidate: Number(k), seed: job.kind === 'previews' ? job.plan.resolved.seeds[k - 1] : undefined }))
    }
    const twoMp = videoOf(outputs['30'])
    if (twoMp) list.push(file(twoMp, 'before_dlss'))
    const cont = videoOf(outputs['619'])
    if (cont) list.push(file(cont, 'continued_before_dlss'))
    for (const nid of ['51', '704']) {
      const p = outputs[nid]?.text?.[0]
      if (p) list.push(this.fileFromPath(p, 'final'))
    }
    return list
  }

  fileFromPath(p, kind) {
    const norm = p.replace(/\\/g, '/')
    const m = norm.match(/\/output\/(.*)\/([^/]+)$/)
    const subfolder = m ? m[1] : ''
    const filename = m ? m[2] : norm.split('/').pop()
    return { kind, path: p, filename, subfolder, url: this.comfy.viewUrl({ filename, subfolder, type: 'output' }) }
  }

  publicJob(job) {
    const { previewPlan, ...rest } = job
    // a failed job also says what went wrong in plain words (failures.js); job.error stays as ComfyUI wrote it
    const explain = job.status === 'error' && job.error ? explainFailure(job.error, { where: job.where, kind: job.kind }) : null
    // the request goes out whole: the shot page shows its prompt in full; cost: what a paid run was charged (the queue
    // and the Library read it)
    return { ...rest, ...(explain ? { explain } : {}), plan: { resolved: job.plan?.resolved, request: job.plan?.request, finish: job.plan?.finish, asked: job.plan?.asked, enhance: job.plan?.enhance, engine: job.plan?.engine, payer: job.plan?.payer, refs: job.plan?.refs, autoFinish: job.plan?.autoFinish, cost: job.plan?.cost } }
  }

  listJobs(projectId) {
    const ids = projectId ? this.getProject(projectId).jobs : []
    return ids.map((id) => readJson(this.jobFile(id), null)).filter(Boolean).map((j) => this.publicJob(j))
  }

  // The render queue in the sidebar: everything running or waiting on ComfyUI, IV Studio's own work named from
  // its job records (with live step progress from the websocket), anyone else's as "other". A cloud ComfyUI is
  // only asked while IV Studio has a job in flight, so the queue never keeps a cloud GPU awake.
  async renderQueue() {
    const known = this.queueIndex()
    if (this.comfy.remote && ![...known.values()].some((j) => j.open)) return { items: [] }
    const q = await this.comfy.queue()
    const seen = new Set()
    const items = [
      ...q.queue_running.map((i) => ['running', i]),
      ...[...q.queue_pending].sort((a, b) => a[0] - b[0]).map((i) => ['queued', i])
    ].map(([state, i], n) => {
      const promptId = i[1]
      const ours = i[3]?.iv_studio
      const job = known.get(promptId)
      seen.add(promptId)
      if (state === 'running' && !this.runningSince.has(promptId)) this.runningSince.set(promptId, Date.now())
      return {
        promptId,
        state,
        position: n + 1,
        ours: !!ours,
        // whether this prompt sends step pictures (withLivePreview or withLivePreviewAll added its node): not in
        // the cloud, and not without KJNodes' preview node on this PC
        live: !!i[2]?.[LIVE_NODE],
        // why not: 'switch' (Live preview was off when it was queued), 'cloud', or null (no KJNodes, or nothing samples)
        liveWhy: i[2]?.[LIVE_NODE] ? null : ours?.previewOff ? 'switch' : this.comfy.remote ? 'cloud' : null,
        jobId: job?.id || null,
        kind: job?.kind || ours?.kind || null,
        name: job?.name || null,
        projectId: job?.projectId || ours?.project || null,
        sequenceId: job?.sequenceId || ours?.sequence || null,
        startedAt: state === 'running' ? this.runningSince.get(promptId) : null,
        progress: state === 'running' ? this.progress.get(promptId) || null : null
      }
    })
    for (const id of this.runningSince.keys()) if (!seen.has(id)) this.runningSince.delete(id)
    // renders the AMD crash guard holds until ComfyUI is free (holdForAmd), after everything in ComfyUI
    for (const [n, h] of this.amdLine.entries()) {
      const job = readJson(this.jobFile(h.jobId), null)
      if (job?.amdWaiting) items.push({ promptId: null, state: 'queued', position: items.length + 1, ours: true, live: false, liveWhy: null, jobId: job.id, kind: job.kind, name: job.name, projectId: job.projectId || null, sequenceId: job.sequenceId || null, startedAt: null, progress: null, amdWaiting: n + 1 })
    }
    return { items }
  }

  // promptId -> the job's name, kind and links, from the job files; only files written since the last look are read.
  queueIndex() {
    this.jobIndex ||= new Map()
    this.runningSince ||= new Map()
    const dir = path.join(this.dataDir, 'jobs')
    const since = this.jobIndexAt || 0
    this.jobIndexAt = Date.now()
    let files = []
    try {
      files = fs.readdirSync(dir)
    } catch {
      return this.jobIndex
    }
    for (const f of files) {
      const file = path.join(dir, f)
      try {
        if (fs.statSync(file).mtimeMs < since - 2000) continue
        const j = readJson(file, null)
        if (j?.promptId) this.jobIndex.set(j.promptId, { id: j.id, name: j.name, kind: j.kind, projectId: j.projectId, sequenceId: j.sequenceId, open: !['success', 'error', 'cancelled'].includes(j.status) })
      } catch {}
    }
    return this.jobIndex
  }

  // Cancels a queue item IV Studio started: through its job when there is one, else by prompt id.
  async cancelQueued(promptId) {
    const job = this.queueIndex().get(promptId)
    if (job?.id) return this.cancelJob(job.id)
    return this.comfy.cancel(promptId)
  }

  // Live progress from ComfyUI's websocket (the studio window keeps one open; the MCP server polls). ComfyUI sends
  // step progress only to the client id that queued the prompt, so this listens as that same id.
  // A render an agent started through the MCP server is queued under that server's client id, and the MCP server
  // polls instead of listening, so its step pictures would go nowhere. While such a render of this data folder runs,
  // the window also listens as its client (a guest socket) and shows the pictures like its own.
  watch(onEvent) {
    // A cloud ComfyUI shuts down when idle; an open websocket would keep it (and its bill) running.
    if (this.comfy.remote) return () => {}
    let ws
    let stopped = false
    const guests = new Map() // client id -> websocket
    const open = (clientId) => new WebSocket(`${this.comfy.url.replace(/^http/, 'ws')}/ws?clientId=${encodeURIComponent(clientId)}`)
    const connect = () => {
      if (stopped) return
      try {
        ws = open(this.comfy.clientId)
      } catch {
        return setTimeout(connect, 3000)
      }
      ws.onmessage = (ev) => handle(ev)
      ws.onclose = () => setTimeout(connect, 3000)
      ws.onerror = () => {}
    }
    const scanGuests = async () => {
      if (stopped) return
      try {
        const q = await this.comfy.queue()
        const known = this.queueIndex()
        const want = new Map() // client id -> its running prompt
        for (const item of q.queue_running || []) {
          const client = item[3]?.client_id
          if (client && client !== this.comfy.clientId && /^iv-studio-/.test(client) && known.has(item[1])) want.set(client, item[1])
        }
        for (const [client, promptId] of want) {
          if (guests.has(client)) continue
          // joining mid-render misses ComfyUI's 'executing' message, so the running prompt comes from the queue
          if (!this.running) this.running = promptId
          try {
            const g = open(client)
            g.onmessage = (ev) => handle(ev)
            g.onclose = () => guests.get(client) === g && guests.delete(client)
            g.onerror = () => {}
            guests.set(client, g)
          } catch {}
        }
        for (const [client, g] of guests) if (!want.has(client)) (guests.delete(client), g.close())
      } catch {}
      if (!stopped) setTimeout(scanGuests, 2000)
    }
    const handle = (ev) => {
      if (typeof ev.data !== 'string') return
        let msg
        try {
          msg = JSON.parse(ev.data)
        } catch {
          return
        }
        const d = msg.data || {}
        if (msg.type === 'progress' && d.prompt_id) this.progress.set(d.prompt_id, { value: d.value, max: d.max, node: d.node })
        if (msg.type === 'executing' && d.prompt_id) this.running = d.node == null ? null : d.prompt_id
        if (msg.type === 'executing' && d.prompt_id && d.node == null) (this.progress.delete(d.prompt_id), this.live.delete(d.prompt_id))
        // a node's saved files while the render runs: a hunt's takes show (and can be finished) as each one is made
        if (msg.type === 'executed' && d.prompt_id && d.node && d.output) this.partial.set(d.prompt_id, { ...(this.partial.get(d.prompt_id) || {}), [d.node]: d.output })
        // a live preview step (remote.js withLivePreview): it carries no prompt id, so it belongs to the running one;
        // its step count starting again means the next preview take has begun
        if (msg.type === 'kj_preview_override' && d.image && this.running) {
          const prev = this.live.get(this.running)
          const take = !prev ? 1 : d.step < prev.step ? prev.take + 1 : prev.take
          const live = { promptId: this.running, image: `data:${d.mime || 'image/jpeg'};base64,${d.image}`, step: d.step, total: d.total, take, at: Date.now() }
          this.live.set(this.running, live)
          msg = { type: 'iv_live', data: live }
        }
      onEvent?.(msg)
    }
    connect()
    scanGuests()
    return () => {
      stopped = true
      ws?.close()
      for (const g of guests.values()) g.close()
      guests.clear()
    }
  }
}

