import { isHarness } from '../service/harness.js'
// IV Studio MCP server (stdio). Same service, data folder and job records as the studio window, so an agent
// and a person see the same projects and results. Run with the app's own binary:
//   ELECTRON_RUN_AS_NODE=1 "IV Studio.exe" <resources>/app.asar/out/main/mcp.js
import { ANIME_DRAWINGS, ANIME_LANGUAGES, ANIME_PALETTES, ANIME_STYLES, ANIME_TEMPOS } from '../service/anime.js'
import { SEEDANCE_26_ON, SEEDANCE_26_TIERS } from '../service/seedance.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { INSTRUCTIONS, readGuide } from '../service/agent'
import { agentGuard, chatAsk, READ_ONLY_TOOLS, startedJobId } from '../service/agentrun'
import { TOUR_PAGES, TOURS, placesToShow } from '../renderer/src/tours'
import { GUIDE_SOURCE, loadGuide } from '../service/h3guide'
import { blocking, lintPrompt } from '../service/lint'
import { cleanStretchFile, Ranker } from '../service/ranking'
import { exportInterchange } from '../service/interchange'
import { estimatePack } from '../service/projectfile'
import { cleanerFor } from '../service/cleanexport'
import { IncognitoVault } from '../service/incogvault'
import { installLocalOnly, localOnlyOn } from '../service/localonly'
import { ModelInstaller } from '../service/models'
import { DEROPE_ID, deropeAccepted } from '../service/derope'
import { upscalerPick } from '../service/remote'
import { RECOMMENDED, recommendedManifest, recommendedOnDisk } from '../service/recommended'
import { Turnarounds } from '../service/turnaround'
import { SoftMouth } from '../service/softmouth'
import { makeDailies } from '../service/dailies'
import { Reviewer } from '../service/review'
import { Previs } from '../service/previs'
import { setOllamaSource, unloadOllama } from '../service/prompter'
import { parseHeaders, releaseWriterServer, setLlmSource } from '../service/llm'
import { gpuFreeReader } from '../service/gpustat.js'
import { openrouterLlm } from '../service/openrouter'
import { LOOK_FIELDS, PROMPT_TOOLS, askWriter, loadSlate, lookbook, promptVariants, rewritePrompt, setupSnippets, withSetups } from '../service/filmcraft'
import { CAMERA_MOVES, lineCheck } from '../service/staging'
import { DIRECTING, DIRECTING_SOURCE } from '../service/directing'
import { menuMessage, START_MENU } from '../service/startmenu'
import { Edits, editLength, FORMATS, LOUDNESS } from '../service/edits'
import { EditGen, GEN_KINDS } from '../service/editgen'
import { Productions } from '../service/productions'
import { Reels } from '../service/reel'
import { MusicVideos, MV_ASPECTS, MV_CAST, MV_REF_KINDS, MV_REFS, MV_SCENE_REFS } from '../service/musicvideo'
import { Keyframes, KF_ASPECTS, KF_JOINS, KF_SOUNDS } from '../service/keyframes'
import { AC_EXTRAS, AC_STEPS, AnimalCams, BEATS, DISTANCES, GENRES, LOADS, MOVES, SPECIES, STATES } from '../service/animalcam'
import { KEYFRAME_MAX } from '../service/plan'
import { Cutouts } from '../service/cutout'
import { Reframes } from '../service/reframe'
import { MediaTools } from '../service/media'
import { applyFinishSpeed, applySaved, savedEnhancer, savedPreviewMp, savedSpeed, SPEED_IDS, SPEEDS } from '../service/speed'
import { comfyFolders, contentDir, dataLocation, readSettings, resourcesDir, videosFolderOf, writerOf, writeSettings } from '../service/paths'
import { MCP_LOCKED, mcpLockedOut } from '../service/incognitoguard'
import { processAlive } from '../service/incognitopin'
import { H3_TERMS_NEEDED, setH3Gate, termsAccepted } from '../service/terms'
import { ASPECTS, FRAME_GEN_FPS, MODES } from '../service/plan'
import { keepUndo, readActivity, record as activityRecord, whoOf } from '../service/activity'
import { RETAKE_MODES, SHOT_SECONDS } from '../service/sequence'
import { Studio } from '../service/studio'
import { getBalance } from '../service/comfyaccount'
import { infoFor, priceGraph, usdToCredits } from '../service/pricing'
import { decideSpend, spendDeskClient } from '../service/spending'
import { FAL_FAMILIES, falFamilyOf, falPicturePrice } from '../service/fal'
import { HiggsfieldPlan } from '../service/higgsfieldcli'
import { NB3_HF, nb3CliPriceParams } from '../service/nanobanana3'
import { captionEdit, clipAudio, peakDb, QUIET_DB } from '../service/captions'
import { listRecipes, removeRecipe, saveRecipe } from '../service/recipes'
import { Batches, batchReport, batchState, MAX_BATCH } from '../service/batches'
import { lintSeedance } from '../service/seedlint'
import { comfyUp, findLaunchers, isLocalUrl, launcherFor } from '../service/comfylauncher'
import { MODEL_GROUPS, recommend, scanHardware } from '../service/hardware'
import { comboOptions } from '../service/setup'
import { harnessStatus } from '../service/harness'
import { ollamaStatus } from '../service/prompter'
import { applyOps, clipEnd, clipLength, TRACK_ID, tracksOf, videoLayers } from '../service/timeline'
import { TALKS, TRAIN_GPUS, Trainings } from '../service/training'
import { Shinobi } from '../service/shinobi'
import { CharacterCatalog } from '../service/characters'
import { Replace, RESOLUTIONS } from '../service/replace'
import { Remake, REMAKE_KINDS } from '../service/remake'
import { rebuildHost, RemakeVoice, VoiceSwap } from '../service/remakevoice'
import { VOICE_ENGINES, Voices } from '../service/voices'
import { ACE_KEYS, monoDecoder, Music, MUSIC_DEFAULTS, MUSIC_ENGINES, REMIX } from '../service/music'
import { SOUND_KINDS, SOUND_LIMITS, Sounds } from '../service/sounds'
import { STRETCH, landPlaced, soundForStretch } from '../service/soundhere'
import { offeredFx, CLIP_FX, FreefieldApps } from '../service/freefield'
import { CODEX_FAMILY, IMAGE_ASPECTS, IMAGE_FAMILIES, Images } from '../service/images'
import { CODEX_MODEL } from '../service/codeximages'
import { RefMods } from '../service/refmods'
import { Civitai, LORA_FAMILIES, LORA_SORTS, LORA_TAGS } from '../service/civitai'
import { Comfy } from '../service/comfy'
import { DEFAULT_DAYS, Space } from '../service/space'
import { SCENE_KINDS, SIZZLE_FORMATS, Sizzles } from '../service/sizzle'
import { Reader } from '../service/reader'
import { KINDS as REBUILD_KINDS, Rebuilds, ROUTES as REBUILD_ROUTES, WHERE as REBUILD_WHERE } from '../service/rebuild'
import { faceOf, MODELS as BIBLE_MODELS, PICTURE_MODELS, ROLES, showFor } from '../service/bible'

// Settings in BASE; what's made in DATA (BASE\incognito while the app is in Incognito; see contentDir).
// The same data folder the app uses (paths.js): IV_STUDIO_DATA, the portable "data" folder beside IV Studio.exe,
// the folder it was moved to in Settings, or the default.
const LOCATION = dataLocation()
if (LOCATION.missing) {
  console.error(`IV Studio's data folder was moved to ${LOCATION.dir}, which isn't there. Connect its drive, or open IV Studio to choose.`)
  process.exit(1)
}
const BASE = LOCATION.dir
// MiniMax H3 only after the person has accepted its terms in the app (terms.js). An agent can't accept for them.
setH3Gate(async () => {
  if (!termsAccepted(readSettings(BASE))) throw new Error(H3_TERMS_NEEDED)
})
const INCOGNITO = !!readSettings(BASE).incognito
const DATA = contentDir(BASE)
// Local only in Incognito (Settings → Incognito, localonly.js): this server's web requests stay on this PC too
installLocalOnly({ isActive: () => localOnlyOn(readSettings(BASE), INCOGNITO) })
// the writer's Ollama: the address in Settings → Prompt writer, else OLLAMA_HOST, else this PC (prompter.js)
setOllamaSource(() => readSettings(BASE).ollamaUrl)
// the OpenAI-compatible writer (llm.js): address and model from Settings; its key and headers from this server's
// environment (IV_STUDIO_LLM_KEY or OPENAI_API_KEY, IV_STUDIO_LLM_HEADERS as "Name: value" lines), since only the app
// can unseal the ones saved in Settings. A server that needs no key works without them.
function openaiServerOf(s) {
  let headers = {}
  try {
    headers = parseHeaders(process.env.IV_STUDIO_LLM_HEADERS || '')
  } catch {}
  return { provider: s.promptEngine === 'openai' ? 'openai' : 'ollama', url: s.openaiUrl, model: s.openaiModel, vision: !!s.openaiVision, key: process.env.IV_STUDIO_LLM_KEY || process.env.OPENAI_API_KEY || '', headers, unload: !!s.openaiUnload }
}
setLlmSource(() => {
  const s = readSettings(BASE)
  // OpenRouter's key comes from this server's environment too (IV_STUDIO_OPENROUTER_KEY or OPENROUTER_API_KEY)
  if (s.promptEngine === 'openrouter') return openrouterLlm(s, process.env.IV_STUDIO_OPENROUTER_KEY || process.env.OPENROUTER_API_KEY || '')
  return openaiServerOf(s)
})
const studio = new Studio({ dataDir: DATA, resourcesDir: resourcesDir(), comfyUrl: readSettings(BASE).comfyUrl, models: readSettings(BASE).models })
// step pictures follow the window's Live preview switch
studio.livePreview = () => !!readSettings(BASE).livePreview
// ComfyUI lets go of its models and the run's memory after a render (Settings → Your PC → Free memory after a render)
studio.freeAfterRender = () => readSettings(BASE).freeAfterRender !== false
// ComfyUI frees its memory before each H3 render on Windows with an AMD card (Settings → Your PC → AMD crash guard, GitHub #94)
studio.amdCrashGuard = () => readSettings(BASE).amdCrashGuard !== false
studio.upscalerPick = () => upscalerPick(readSettings(BASE))
// Setup → Not used (GitHub #53): check_setup marks those items notUsed and leaves them out of toFix
studio.notUsed = () => readSettings(BASE).setupNotUsed || []
studio.previewSize = () => savedPreviewMp(readSettings(BASE))
// a finish that names no enhancer uses the person's usual one (GitHub #77)
studio.enhancerPrefs = () => {
  const s = readSettings(BASE)
  return { enhancer: savedEnhancer(s, process.platform), resolution: s.shotPrefs?.enhanceResolution ?? null }
}
// deroping only once the person turned it on in the window (its non-commercial licence, derope.js); agents can't
studio.optInOk = (name) => (name === DEROPE_ID ? deropeAccepted(readSettings(BASE)) : false)
// Incognito renders move out of ComfyUI's folders as they finish (Settings → Incognito, incogvault.js), here as in the app
if (INCOGNITO)
  studio.attachVault(
    new IncognitoVault({
      dataDir: DATA,
      comfy: () => studio.comfy,
      isActive: () => readSettings(BASE).incognitoVault !== false,
      privateFolder: () => readSettings(BASE).privateFolder,
      folder: () => readSettings(BASE).comfyFolder,
      cached: () => readSettings(BASE).comfyOutputDir,
      remember: (dir) => readSettings(BASE).comfyOutputDir !== dir && writeSettings({ comfyOutputDir: dir }, BASE)
    })
  )
const server = new McpServer({ name: 'iv-studio', version: '0.1.0' }, { instructions: INSTRUCTIONS })
// Codex runs only tools marked read-only when its approvals are off (issue #44): mark every tool that only looks
const registerTool = server.registerTool.bind(server)
// While IV Studio's Incognito is locked (or its app isn't running unlocked), no tool answers from Incognito's data, so an
// agent can't get what the lock screen keeps from a person (incognitoguard.js mcpLockedOut). Every tool comes through here.
const unlessLocked = (cb) => (...a) => (mcpLockedOut(readSettings(BASE), { incognito: INCOGNITO, alive: processAlive }) ? { isError: true, content: [{ type: 'text', text: MCP_LOCKED }] } : cb(...a))
server.registerTool = (name, config, cb) =>
  registerTool(name, READ_ONLY_TOOLS.test(name) ? { ...config, annotations: { readOnlyHint: true, ...config.annotations } } : config, unlessLocked(cb))
// Where the app puts downloads and exports (Electron's videos folder; this process has no Electron app).
const VIDEOS = () => videosFolderOf(readSettings(BASE), { incognito: INCOGNITO, dataDir: DATA, videos: path.join(process.env.USERPROFILE || os.homedir(), 'Videos') })
// Packaged, the ffmpeg binaries sit outside the asar archive.
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
// Clean exports (Settings → Incognito, cleanexport.js): no prompt or settings in files leaving Incognito
const cleanExport = cleanerFor({ settings: () => readSettings(BASE), incognito: INCOGNITO, ffmpeg: unpacked(ffmpegStatic.ffmpegPath) })

// MCP structured results must be objects, so lists go out as { items }.
const ok = (value) => {
  if (value?.image) return { content: [{ type: 'image', data: value.image, mimeType: 'image/png' }, { type: 'text', text: value.caption }] }
  const structured = value && typeof value === 'object' && !Array.isArray(value) ? value : { items: value }
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: structured }
}
const fail = (err) => ({ isError: true, content: [{ type: 'text', text: err.message }] })
// Started from IV Studio's Dashboard ("Let Claude Code make it", agentrun.js): no deleting, installing, training,
// Settings changes or spending, and the jobs it starts are written down so Stop can cancel them.
// A chat inside IV Studio (IV_STUDIO_AGENT_RUN=chat, agentchat.js) has every tool, but anything that deletes, costs
// money, installs or changes Settings (chatAsk) waits for the person's Allow: an ask file in IV_STUDIO_AGENT_ASK, which
// the app shows as a card, and the answer file it writes back.
const AGENT_CHAT = process.env.IV_STUDIO_AGENT_RUN === 'chat'
const AGENT_RUN = process.env.IV_STUDIO_AGENT_RUN === '1' || AGENT_CHAT
const AGENT_JOBS = process.env.IV_STUDIO_AGENT_JOBS || null
const AGENT_ASK = process.env.IV_STUDIO_AGENT_ASK || null
const ASK_WAIT_MS = Number(process.env.IV_STUDIO_AGENT_ASK_MS) || 10 * 60 * 1000
const agentStarted = new Set()
const shortArgs = (args) => Object.fromEntries(Object.entries(args || {}).map(([k, v]) => [k, typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}…` : v]))
async function askPerson(name, args, why) {
  if (!AGENT_ASK) throw new Error(`${why} There's no one to ask here, so it didn't run.`)
  fs.mkdirSync(AGENT_ASK, { recursive: true })
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const askFile = path.join(AGENT_ASK, `${id}.ask.json`)
  const answerFile = path.join(AGENT_ASK, `${id}.answer.json`)
  fs.writeFileSync(`${askFile}.tmp`, JSON.stringify({ id, tool: name, why, args: shortArgs(args), at: new Date().toISOString() }))
  fs.renameSync(`${askFile}.tmp`, askFile)
  const until = Date.now() + ASK_WAIT_MS
  try {
    while (Date.now() < until) {
      let answer = null
      try {
        answer = JSON.parse(fs.readFileSync(answerFile, 'utf8'))
      } catch {
        /* not answered yet */
      }
      if (answer) {
        if (answer.allow) return
        throw new Error(`The person chose Don't allow for ${name}, so it didn't run. Don't try it again unless they ask; tell them what you'd do instead.`)
      }
      await new Promise((r) => setTimeout(r, 400))
    }
    throw new Error(`The person didn't answer the Allow card for ${name}, so it didn't run.`)
  } finally {
    for (const f of [askFile, answerFile]) fs.rmSync(f, { force: true })
  }
}
// In a chat: the steps with a price IV Studio knows before they run (Seedance on Comfy.org credits). The app's spend
// desk (spending.js) says whether the person's spending limit covers it; if not, the Allow card shows the price. Either
// way the step then runs on IV Studio's own price as its confirm_cost, with the key the app lends, and is recorded.
const spendDesk = AGENT_CHAT ? spendDeskClient() : null
let chatKey = null
// Pictures on the person's Higgsfield plan or fal.ai key (2026-12-14), in IV Studio's own chat only: the app says
// which are set up for this turn. The Higgsfield route is the CLI the window uses, signed in in its own folder (no key
// comes here); the fal.ai key is lent by the spend desk after the person Allows the step. Every such picture asks
// first, with its price (cli.cost or IV Studio's fal price list), whatever the spending limit says: the limit is in
// Comfy.org credits. An outside agent never gets either route.
const CHAT_HF_CLI = AGENT_CHAT && spendDesk ? process.env.IV_STUDIO_CHAT_HF_CLI || '' : ''
const CHAT_FAL = !!(AGENT_CHAT && spendDesk && process.env.IV_STUDIO_CHAT_FAL === '1')
let chatFalKey = null
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`
async function pictureChatPrice(args) {
  const n = Math.max(1, Math.min(4, Math.round(Number(args.count) || 1)))
  if (args.model === 'hf-nano-banana-3') {
    const cli = studio.higgsfieldPlan?.()
    if (!cli) return null
    const aspect = IMAGE_ASPECTS[args.aspect] ? args.aspect : '1:1'
    const credits = Math.round((await cli.cost(nb3CliPriceParams({ aspect }), NB3_HF)) * n * 100) / 100
    return { paid: true, provider: 'higgsfield-plan', credits, why: `This makes ${plural(n, 'Nano Banana 3 picture')} on your Higgsfield plan: ${credits} credits.` }
  }
  const fam = falFamilyOf(args.model)
  if (fam && CHAT_FAL) {
    const p = falPicturePrice(fam, { count: n, refs: (args.refs || []).length, mode: args.mode || 'generate' })
    return { paid: true, provider: 'fal', usd: p.usd, about: !!p.about, why: `This makes ${plural(n, `${fam.label} picture`)} on your fal.ai key: ${p.about ? 'about ' : ''}$${p.usd.toFixed(2)}.` }
  }
  return null
}
async function chatPrice(name, args) {
  if (name === 'make_image') return pictureChatPrice(args)
  if (name === 'generate_previews' && args.engine === 'seedance') return studio.priceRender(args)
  if (name === 'finish_candidate' && args.jobId) {
    const source = studio.getJob(args.jobId)
    if (source.plan?.engine === 'seedance' && (args.way || (source.plan.resolved.draft ? 'seedance' : 'take')) === 'seedance') return studio.priceFinish({ jobId: args.jobId, way: 'seedance' })
  }
  return null
}
async function chatPaid(name, args, settings) {
  let price = null
  try {
    price = await chatPrice(name, args)
  } catch {
    // no price (ComfyUI down, a bad job): the card asks as before, and the tool itself reports the problem
    const why = chatAsk(name, args, { settings })
    if (why) await askPerson(name, args, why)
    return { args, spend: null }
  }
  if (!price?.paid) return null
  if (price.provider) {
    // a Higgsfield plan or fal.ai picture: always the Allow card with its price
    await askPerson(name, args, price.why)
    if (price.provider === 'fal') {
      chatFalKey = await spendDesk.key('fal').catch(() => null)
      if (!chatFalKey) throw new Error('IV Studio couldn’t lend the fal.ai key for this picture, so nothing was started. Ask the person to check Settings → Providers → fal.ai.')
    }
    const spend = { tool: name, provider: price.provider, credits: price.credits || 0, usd: price.usd || 0, about: !!price.about, auto: false }
    return { args: { ...args, spend: price.provider === 'fal' ? { approvedUsd: price.usd } : { approvedCredits: price.credits } }, spend }
  }
  const credits = usdToCredits(price.max)
  const step = { tool: name, credits, usd: price.max, unknown: price.unknown.length > 0 }
  let d = null
  if (spendDesk) d = await spendDesk.check(step).catch(() => null)
  if (!d?.auto) await askPerson(name, args, d?.why || decideSpend({ budget: { on: false }, credits, usd: price.max }).why)
  if (spendDesk && !process.env.COMFY_ORG_API_KEY) chatKey = await spendDesk.key().catch(() => null)
  return { args: { ...args, confirm_cost: Math.max(Number(args.confirm_cost) || 0, price.max) }, spend: { ...step, auto: !!d?.auto } }
}
const EDIT_CHANGERS = new Set(['edit_timeline', 'add_media', 'set_edit_settings', 'caption_edit'])
const EDIT_FIELDS = ['name', 'settings', 'media', 'clips', 'tracks', 'markers']
function editSnapshot(editId) {
  try {
    const e = edits.get(editId)
    return { editId, name: e.name, fields: Object.fromEntries(EDIT_FIELDS.map((k) => [k, e[k] ?? null])) }
  } catch {
    return null
  }
}
function writeUndo(tool, before) {
  try {
    const after = editSnapshot(before.editId)
    if (after && JSON.stringify(after.fields) === JSON.stringify(before.fields)) return
    fs.mkdirSync(AGENT_ASK, { recursive: true })
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const file = path.join(AGENT_ASK, `${id}.undo.json`)
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ id, tool, ...before, at: new Date().toISOString() }))
    fs.renameSync(`${file}.tmp`, file)
  } catch {
    /* an undo point is a help, not a reason to fail the change */
  }
}
// Every step an agent takes that changes, spends or fails goes into the activity log (activity.js), with who took it:
// the chat, a Dashboard idea, or the outside agent that connected (its MCP client name).
const who = () => whoOf({ env: process.env, client: server.server.getClientVersion?.() || null })
function logStep(name, args, { value = null, error = null, t0, spend = null, undo = null }) {
  try {
    activityRecord(DATA, { tool: name, args, value, error: error?.message || error || null, ms: Date.now() - t0, who: who(), spend, undo })
  } catch {
    /* never a reason for the step to fail */
  }
}
const tool = (name, description, shape, fn) =>
  server.registerTool(name, { description, inputSchema: shape }, async (args) => {
    const t0 = Date.now()
    let spendUsed = null
    let undoId = null
    try {
      // the app switched Incognito on or off after this server started: its data is somewhere else now
      const s = readSettings(BASE)
      // the folders the person picked in Settings, as they are now
      studio.comfy.folders = comfyFolders(s, INCOGNITO)
      if (!!s.incognito !== INCOGNITO) throw new Error(`IV Studio switched Incognito ${INCOGNITO ? 'off' : 'on'} since this MCP server started. Restart the server (reconnect the iv-studio MCP) to work in the ${INCOGNITO ? 'normal' : 'Incognito'} data.`)
      let spend = null
      if (AGENT_CHAT) {
        const paid = await chatPaid(name, args, s)
        if (paid) ({ args, spend } = paid)
        else {
          const why = chatAsk(name, args, { settings: s })
          if (why) await askPerson(name, args, why)
        }
      } else if (AGENT_RUN) {
        const refused = agentGuard(name, args, { settings: s, started: agentStarted })
        if (refused) throw new Error(refused)
      }
      // an edit the chat's agent changes: what it was before, so the chat can offer "Undo this change" even when
      // the edit isn't open (an open one also puts it on the editor's own Ctrl+Z)
      const before = EDIT_CHANGERS.has(name) && args.editId ? editSnapshot(args.editId) : null
      spendUsed = spend
      const value = await fn(args)
      if (before && AGENT_CHAT && AGENT_ASK) writeUndo(name, before)
      // the activity log's own undo point, for any agent's change to an edit
      if (before) {
        const after = editSnapshot(before.editId)
        if (!after || JSON.stringify(after.fields) !== JSON.stringify(before.fields)) undoId = keepUndo(DATA, before)
      }
      logStep(name, args, { value, t0, spend: spend && { credits: spend.credits, usd: spend.usd, ...(spend.provider ? { provider: spend.provider, about: spend.about } : {}) }, undo: undoId })
      // a paid step counts once it has started, whatever happens to the render after
      if (spend && spendDesk) await spendDesk.record(spend).catch(() => {})
      const started = AGENT_RUN && startedJobId(name, value)
      if (started && !agentStarted.has(started)) {
        agentStarted.add(started)
        if (AGENT_JOBS) fs.appendFileSync(AGENT_JOBS, `${started}\n`)
      }
      return ok(value)
    } catch (err) {
      logStep(name, args, { error: err, t0, spend: spendUsed && { credits: spendUsed.credits, usd: spendUsed.usd } })
      return fail(err)
    }
  })

const media = z
  .array(z.object({ kind: z.enum(['picture', 'video', 'audio']), file: z.string().describe('Absolute local path (uploaded to ComfyUI) or a name already in ComfyUI input'), softMouth: z.boolean().optional().describe('A video reference in References mode: blur the mouths in it first, so the new face doesn’t mouth its words. Ignored when the shot has a spoken line. Needs the face models and Shinobi’s Python (soften_mouth checks).') }))
  .optional()
  .describe('frames mode: 1-2 pictures (first, last). reference mode: pictures, videos, audio, named <Picture 1>, <Video 1>, <Audio 1> in the prompt. continue mode: 1 video.')
const SPEED_HELP = SPEED_IDS.map((id) => `${id}: ${SPEEDS[id].say}`).join(' ')
// an Anime scene's look (anime.js): the same for every scene of an anime
const anime = z
  .object({
    style: z.enum(ANIME_STYLES.map((x) => x.id)).default('tv-cel'),
    palette: z.enum(ANIME_PALETTES.map((x) => x.id)).default('auto'),
    drawings: z.union(ANIME_DRAWINGS.map((d) => z.literal(d.fps))).default(12),
    tempo: z.enum(ANIME_TEMPOS.map((x) => x.id)).default('auto'),
    language: z.enum(ANIME_LANGUAGES.map(([c]) => c)).default('auto'),
    sound: z.boolean().default(true)
  })
  .optional()
  .describe(`An anime scene's look, the same for every scene of one anime (online models only: engine seedance here). style: ${ANIME_STYLES.map((x) => `${x.id} (${x.about})`).join(', ')}. palette: ${ANIME_PALETTES.map((x) => x.id).join(', ')}. drawings: new drawings a second, ${ANIME_DRAWINGS.map((d) => `${d.fps} (${d.about})`).join(', ')}; each take is re-timed on this PC. tempo: ${ANIME_TEMPOS.map((x) => x.id).join(', ')}. language: the dialogue's. sound false drops the take's sound. The look is added to the prompt; write the prompt with write_prompt and the same anime.`)
const request = {
  anime,
  engine: z.enum(['h3', 'ltx', 'seedance']).default('h3').describe('h3: MiniMax H3 on this PC (free). ltx: LTX 2.5 on this PC (free, quicker, good for cartoons and animation; text or frames mode only, 2 to 20 s; no characters, LoRAs, RefMods or voice lines; write the prompt as one plain paragraph, write_prompt target ltx; a take is half size, finish_candidate makes it again with its seed and LTX\'s own 2x upscale). seedance: Seedance 2.5 through ComfyUI\'s partner nodes, on the person\'s Comfy.org credits (needs COMFY_ORG_API_KEY in this server\'s environment and confirm_cost; price it first with price_shot). Seedance takes no LoRAs, RefMods or sampler settings; a character comes in as their face picture.'),
  tier: z.enum(['draft', 'flash480', 'flash720', '720p', '1080p', ...(SEEDANCE_26_ON ? SEEDANCE_26_TIERS : [])]).optional().describe((SEEDANCE_26_ON ? 'seedance: s26_720 / s26_1080 / s26_4k (Seedance 2.6: final takes at 720p, 1080p or 4K; on a fal.ai key now, on the Higgsfield plan once Higgsfield\'s CLI lists it), ' : 'seedance: ') + 'flash480 / flash720 (Seedance 2.5 Flash, cheaper and quicker, its takes are finals; needs a ComfyUI newer than 0.45.0), draft (Seedance 2.5 480p, cheap, for hunting; finish the pick at 1080p with way seedance, or use it as it is with way take), 720p or 1080p (Seedance 2.5, final quality)'),
  audio: z.boolean().optional().describe('seedance: generate sound (default true)'),
  mode: z.enum(Object.keys(MODES)).default('text').describe('text, frames (first/last frame), reference (ref2va), continue (extend a video)'),
  prompt: z.string().describe('H3 prompt. Write {char} where the character trigger word goes, e.g. "{char} (S1) says: <d>[English] Hi.</d>". For seedance: plain sentences, references named @image1, @video1, @audio1 in attach order (write_prompt with target seedance writes them)'),
  character: z.string().default('tess').describe('Character preset id from list_characters, or "none"'),
  with: z.array(z.string()).optional().describe('H3: other character preset ids in the shot with the main one. In text mode, when everyone (up to 3) has an H3 LoRA, each LoRA stays on its own person: name each person in the prompt, say who is on the left and right, and give each their own sentences. Otherwise the others come along as their face pictures (the shot renders in References mode) and their names become @ mentions'),
  boxes: z.record(z.string(), z.array(z.number().min(0).max(1)).length(4)).optional().describe('H3 text mode with several characters: where each stands, { characterId: [left, top, right, bottom] } from 0 to 1. Leave out for side by side, in the order the prompt puts them. The boxes hold for the whole clip'),
  ownLoras: z.boolean().optional().describe('H3 with several characters: false brings the others in as their face pictures instead of their own LoRAs'),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  speed: z.enum(SPEED_IDS).optional().describe(`Speed preset (get_speeds), H3 only: sets megapixels, steps and previews when you leave them out, and the finish later. Default: the one saved in Settings → Your PC. ${SPEED_HELP}`),
  megapixels: z.number().min(0.1).max(2.5).optional().describe('Preview size; default from the speed preset (Quality 0.4). With secondPass false, the size every take is rendered at and kept (up to 2 MP).'),
  secondPass: z.boolean().optional().describe('H3: false renders each take once at megapixels (e.g. 2) with no MiniMax latent upscale after it; finish_candidate then keeps the take at its own size and runs only the enhancer. Default true (small takes, the finish draws the pick again at full size)'),
  seconds: z.number().min(1).max(30).default(5).describe('H3: 1-15. seedance: 4-30, whole seconds'),
  previews: z.number().int().min(1).max(3).optional().describe('How many takes; default from the speed preset (Quality 3)'),
  seed: z.number().int().min(0).optional().describe('Previews use seed, seed+1000, seed+2000. Leave it out for a new seed each run (the run keeps the one it used); give one to repeat a take.'),
  steps: z.number().int().min(4).max(20).optional().describe('Default from the speed preset: 8, or 4 on Fast and Low memory'),
  sampler: z.string().optional().describe('Preview sampler (list_samplers); default er_sde'),
  scheduler: z.string().optional().describe('Preview scheduler (list_samplers); default beta'),
  textEncoder: z.string().optional().describe("H3: the text encoder file, one of list_samplers' textEncoders (those in fits fit H3); leave out for the workflow's own"),
  vae: z.string().optional().describe("H3: the video VAE file, one of list_samplers' vaes (those in fits fit H3); leave out for the workflow's own. The finish decodes with the same one"),
  media,
  overlapFrames: z.number().int().optional().describe('continue mode: 5, 22, 39 or 56'),
  continueFull: z.boolean().optional().describe('continue mode (H3): true, the default here, hunts previews (1-3 takes) and finish_candidate then refines the picked take at the finish size and joins the source back on, so the final is the whole continued video; false makes one take, finished in one DLSS pass at preview size'),
  voiceLine: z.string().optional().describe('Absolute path to a voice recording; the previews lip-sync to it'),
  refmods: z.array(z.object({ name: z.string(), strength: z.number().min(0).max(1).optional(), copies: z.number().int().min(1).max(10).optional() })).optional(),
  retention: z.number().min(0).max(1).optional(),
  extraLoras: z.array(z.object({ name: z.string(), strength: z.number().optional() })).optional()
}
const finish = {
  candidate: z.number().int().min(1).max(3).default(1),
  speed: z.enum(SPEED_IDS).optional().describe("Speed preset for the finish's size and 2x; default: the shot's own preset, else the saved one"),
  megapixels: z.number().min(0.5).max(4).optional().describe('The pass size; default from the speed preset (Quality 2, the others 1)'),
  upscale2x: z.boolean().optional().describe('RTX 2x after DLSS (2 MP -> about 4K); default from the speed preset (on for Balanced, Fast, Low memory)'),
  fps: z.number().int().default(0).describe(`Frame generation: ${FRAME_GEN_FPS.join(', ')} (0 = off)`),
  audio: z.enum(['pass', 'preview', 'voice']).default('pass').describe('Final sound: the 2 MP pass, the picked preview (keeps a cloned voice), or the voice line itself'),
  rerollSeed: z.number().int().optional(),
  enhancer: z.enum(['dlss', 'seedvr2']).optional().describe('Default: the person’s usual enhancer (Settings → Your PC; SeedVR2 on a PC without an NVIDIA card on Windows). dlss: DLSS 5 in the finish (noise reduction, upscale2x, fps). seedvr2: the finish skips DLSS and SeedVR2 then restores detail to enhanceResolution (24 fps); follow the enhanceJob of the finish job with get_job'),
  enhanceResolution: z.union([z.literal(1080), z.literal(1440), z.literal(2160)]).optional().describe('seedvr2: the short side; default the saved one, else 1080'),
  dlssStrength: z.number().min(0).max(2).optional().describe("DLSS 5's strength (its noise reduction), 0-2; 0.8 is IV Studio's tested default. Higher adds contrast and skin texture; lower stays closest to the take"),
  dlssStyle: z.enum(['Default', 'Natural', 'Cinematic']).optional().describe("DLSS 5's look"),
  continueFinish: z.enum(['full', 'single']).optional().describe('A continue shot hunted with continueFull: full (default) refines the take at megapixels and joins the source back on; single finishes in one DLSS pass at preview size'),
  secondPass: z.boolean().optional().describe('false: no MiniMax latent upscale; the take is the final at its own size and only the enhancer runs. Default: how the shot was made (its secondPass), else true'),
  derope: z.boolean().optional().describe('H3 on this PC: derope the finish (cleans fast motion and faces far away; the take\'s own sound is kept). Only works once the person has turned deroping on in the window: its model is non-commercial (CC BY-NC 4.0), so don\'t use it for paid client work, ads or anything sold, and ask the person first')
}

// The full how-to, as plain markdown (resources/agent-guide.md, also the Claude Code skill), or MiniMax's own H3
// prompt guide, which is downloaded from MiniMax rather than shipped (h3guide.js).
server.registerTool(
  'get_guide',
  {
    description: 'How to use IV Studio: rendering shots, writing H3 prompts, sequences, timeline edits, models, characters, and the house rules. Read it once before your first render or edit. topic "h3-prompts" returns MiniMax\'s own H3 prompt-writing guide (every mode, camera moves, speakers, sound): read it before writing an H3 prompt yourself. topic "directing" returns the directing method (reference map, staging and eyelines, action timeline, reviewing a take): follow it when you direct a scene.',
    inputSchema: { topic: z.enum(['iv-studio', 'h3-prompts', 'directing']).optional().describe('iv-studio (default), h3-prompts or directing') }
  },
  async ({ topic = 'iv-studio' }) => {
    if (topic === 'directing') return { content: [{ type: 'text', text: `${DIRECTING_SOURCE}. In IV Studio, the shot brief is a prompt plus its references; review_take does the review step on a rendered take.\n\n${DIRECTING}` }] }
    if (topic !== 'h3-prompts') return { content: [{ type: 'text', text: readGuide(resourcesDir()) }] }
    const guide = await loadGuide()
    if (!guide) throw new Error("MiniMax's H3 prompt guide couldn't be downloaded from GitHub. Check the internet connection and try again.")
    return { content: [{ type: 'text', text: `${GUIDE_SOURCE}. IV Studio's own notes (get_guide) still apply: {char} for the character, no face or voice for a LoRA character.\n\n${guide.base}\n\n${guide.ref}` }] }
  }
)
// The start menu: offered when a chat opens without a request (get_menu), and each entry as an MCP prompt, which
// clients like Claude Code list as slash commands.
server.registerTool('get_menu', { description: 'The start menu: what the person can make with IV Studio. Offer it as one multiple-choice question when a chat starts and they have not said what they want; each choice comes with what to do.', inputSchema: {} }, () => ({
  content: [{ type: 'text', text: JSON.stringify({ ask: 'What would you like to make?', choices: START_MENU.map(({ id, title, blurb, brief }) => ({ id, title, blurb, then: brief })), slashCommands: 'Also listed as prompts (slash commands) in apps that show MCP prompts.' }, null, 2) }]
}))
for (const entry of START_MENU)
  server.registerPrompt(entry.id, { title: entry.title, description: entry.blurb, argsSchema: Object.fromEntries(Object.entries(entry.args).map(([k, d]) => [k, z.string().optional().describe(d)])) }, (args) => ({
    messages: [{ role: 'user', content: { type: 'text', text: menuMessage(entry, args) } }]
  }))
server.registerPrompt('start', { title: 'Start here', description: 'Choose what to make with IV Studio from a short menu.' }, () => ({
  messages: [{ role: 'user', content: { type: 'text', text: `I'd like to make something with IV Studio. Show me the start menu (get_menu) as one multiple-choice question, then help me with what I pick.` } }]
}))
tool('check_setup', 'Report ComfyUI, GPU, node packs, models and characters, with fixes for anything missing. Items the person marked as not used in Setup come back with notUsed: true and are left out of toFix: don\'t press them to fix those.', {}, () => studio.checkSetup())
tool('install_node_packs', "Install the ComfyUI node packs check_setup reports missing into this PC's ComfyUI: IV Studio's own pack is copied, the others downloaded at the versions IV Studio is tested with (GitHub commit or Comfy Registry release) and given their requirements with ComfyUI's Python. Folders already in custom_nodes are left alone. ComfyUI must be running; restart it afterwards to load them.", {}, () => studio.installNodePacks({ folder: readSettings(BASE).comfyFolder || null }))
tool('check_comfy_updates', "What updating this PC's ComfyUI would change, through ComfyUI-Manager: ComfyUI's version against its newest stable release, the installed custom node packs that have updates (Manager included), Manager's version and update policy, ivPacks (IV Studio's own node packs this ComfyUI is missing or has an older copy of, which update_comfy adds too) and the last update (for undo_comfy_update). Changes nothing, but Manager fetches every pack's remote first, so it takes a minute or two. manager.present false: ComfyUI-Manager isn't installed.", {}, () => studio.comfyUpdates({ launcher: launcherFor(readSettings(BASE)) }))
tool('update_comfy', "Update this PC's ComfyUI through ComfyUI-Manager: saves a Manager snapshot, updates every custom node pack (ComfyUI-Manager included) to its newest version and ComfyUI to its newest stable release (or nightly, if Manager is set to that; the ComfyUI Desktop app updates ComfyUI itself), adds IV Studio's own node packs this ComfyUI needs (as install_node_packs does; ivPacks in the answer), then restarts ComfyUI once and waits for it. Refuses while ComfyUI is rendering or has jobs queued. Takes several minutes. Returns the snapshot, ComfyUI's version before and after and each pack's result; undo_comfy_update puts it all back. It changes the person's ComfyUI install: run it only when they ask.", {}, () => {
  const s = readSettings(BASE)
  return studio.updateComfy({ folder: s.comfyFolder || null, launcher: launcherFor(s) })
})
tool('undo_comfy_update', "Undo the last update_comfy (or Update all in Settings → ComfyUI updates): restores the snapshot it saved and restarts ComfyUI. Afterwards it switches back on any pack ComfyUI-Manager's restore switched off (plain folders a snapshot can't track, IV Studio's own pack among them) and restarts again; reenabled lists them. If ComfyUI isn't running, the snapshot is set to restore at its next start (startNeeded: true): start ComfyUI, then call this again to finish.", {}, () => studio.undoComfyUpdate({ folder: readSettings(BASE).comfyFolder || null }))
tool('list_characters', 'Characters (bibles): name, who they are, their H3 LoRA or RefMod, pictures, and per model (h3, seedance, and each open picture model: flux3, flux2, krea2, moss, qwen21, zimage, sdxl, h3image) what that model uses to show them (LoRA, RefMod, pictures or words). get_character has the whole bible.', {}, async () => {
  const loras = await studio.loraNames().catch(() => null)
  return studio.characters().map((c) => ({ ...c, models: whatModelsUse(c, loras?.length ? loras : null) }))
})
tool('list_projects', 'Projects in the IV Studio library, newest first.', {}, () => studio.listProjects())
tool('plan_render', 'Validate a request and resolve size, frames, duration, seeds and the finished size, without rendering.', { ...request, finish: z.object(finish).partial().optional() }, ({ finish: f, ...r }) => {
  const req = applySaved(r, readSettings(BASE))
  return studio.planRender(req, applyFinishSpeed(f || {}, req.speed))
})
tool('get_speeds', "The speed presets (Quality, Balanced, Fast, Low memory): what each sets for previews and the finish, what it trades, rough times measured on an RTX 4090, and which one is saved in Settings → Your PC (Check my PC picks it from the graphics card). Pass speed to generate_previews, plan_render or finish_candidate to use another. firstRenders: the preview size saved in Settings → Your PC → First renders (null: each page's own); it fills any render that names no megapixels, before the speed preset does.", {}, () => ({ saved: savedSpeed(readSettings(BASE)), firstRenders: savedPreviewMp(readSettings(BASE)), speeds: SPEED_IDS.map((id) => ({ id, ...SPEEDS[id] })) }))
// The prompt checker (src/service/lint.js) for a request: its context is the request's own mode, length and media.
const checkRequest = (r) => {
  const ch = r.character && r.character !== 'none' ? studio.characters().find((c) => c.id === r.character) : null
  return lintPrompt(r.prompt || '', { mode: r.mode, seconds: r.seconds, media: r.media || [], character: ch ? { name: ch.name, trigger: ch.trigger } : null, voiceLine: r.voiceLine })
}
// Overnight batches (batches.js): many variations of one idea queued at once on this PC, ranked as they finish, with
// a morning report in IV Studio's chat when all are done
const batches = new Batches({ dir: path.join(DATA, 'batches') })
const BATCH_REQUEST = z.object(request)
tool('start_batch', `Queue a batch of shots to render on this PC (H3, free) while the person is away, like "make 10 variations of this idea, three takes each, overnight". Write each variation as its own full H3 prompt (vary what they asked to vary: the action, the light, the camera, the place). All go in one project named name; each is checked by the prompt checker first, and nothing is queued if one has an error. Returns at once. IV Studio keeps the PC awake while it runs, ranks each shot's takes as they finish, and when all are done leaves a report in this chat with the best takes; the person needs nothing more from you tonight. At most ${MAX_BATCH} shots.`, {
  name: z.string().min(1).max(80).describe('The batch and its project, e.g. "Fox at dawn: 10 variations"'),
  shots: z.array(z.object({ prompt: z.string().min(1), label: z.string().max(80).optional().describe('A few words on what this variation tries'), seconds: z.number().min(1).max(15).optional(), aspect: z.enum(Object.keys(ASPECTS)).optional(), character: z.string().optional() })).min(1).max(MAX_BATCH),
  takes: z.number().int().min(1).max(3).default(3),
  character: z.string().default('none').describe('For every shot without its own: a character preset id, or none'),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  seconds: z.number().min(1).max(15).default(5),
  speed: z.enum(SPEED_IDS).optional()
}, async ({ name, shots, takes, character, aspect, seconds, speed }) => {
  const asks = shots.map((sh) => BATCH_REQUEST.parse({ engine: 'h3', mode: 'text', prompt: sh.prompt, character: sh.character || character, aspect: sh.aspect || aspect, seconds: sh.seconds || seconds, previews: takes, ...(speed && { speed }) }))
  const problems = asks.map((r, i) => ({ i: i + 1, errors: blocking(checkRequest(r)) })).filter((p) => p.errors.length)
  if (problems.length) throw new Error(`Nothing was queued. The prompt checker found: ${problems.map((p) => `shot ${p.i}: ${p.errors.map((f) => f.message).join(' | ')}`).join('; ')}`)
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  const jobs = []
  let projectId = null
  for (const [i, r] of asks.entries()) {
    const job = await studio.generatePreviews({ ...applySaved(r, readSettings(BASE)), ...(projectId ? { projectId } : { projectName: name }) })
    projectId = projectId || job.projectId
    jobs.push({ jobId: job.id, prompt: r.prompt, label: shots[i].label || null })
  }
  const b = batches.create({ name, chatId: process.env.IV_STUDIO_CHAT_ID || null, projectId, takes, jobs })
  return { batch: b.id, project: projectId, queued: jobs.length, takes, note: 'Queued. IV Studio keeps the PC awake, ranks the takes and reports here when every shot is done.' }
})
tool('get_batch', 'Where an overnight batch stands: each shot\'s status, and the report once it is done.', { batchId: z.string() }, ({ batchId }) => {
  const b = batches.get(batchId)
  const jobs = Object.fromEntries(b.jobs.map((j) => [j.jobId, (() => { try { return studio.getJob(j.jobId, { refresh: false }) } catch { return null } })()]))
  return { name: b.name, status: b.status, state: batchState(b, jobs), shots: b.jobs.map((j, i) => ({ shot: i + 1, label: j.label, status: jobs[j.jobId]?.status || 'gone' })), ...(b.status === 'reported' ? { report: batchReport(b, jobs) } : {}) }
})
tool('make_dailies', "An overnight batch's dailies: one reel of every take (the best of each shot first), each after a title card with its shot, take, seed and checks (words heard, likeness, cuts away mid-shot, first and last frames held, freezes), and notes.md saying what to look at first. Into Videos\IV Studio\Dailies. The app makes them by itself when a batch finishes; this makes them again, or for an older batch. Returns the folder, the reel and the notes.", { batchId: z.string() }, async ({ batchId }) => {
  const b = batches.get(batchId)
  const jobs = {}
  for (const j of b.jobs) {
    try {
      jobs[j.jobId] = studio.getJob(j.jobId, { refresh: false })
    } catch {
      jobs[j.jobId] = null
    }
  }
  return makeDailies({ batch: b, jobs, outDir: path.join(VIDEOS(), 'Dailies'), ffmpeg: edits.ffmpeg, font: path.join(resourcesDir(), 'fonts', 'BarlowCondensed-SemiBold.ttf'), localCopy: (o, dir) => studio.localCopy(o, dir), probe: (f) => edits.probe(f) })
})
tool('list_cast', 'Who and what a prompt can mention with @: character presets (@Tess: the picked character becomes {char}; anyone else with a face picture is attached as a reference) and places (@BusStop: attached as the place). A shot that mentions a member with a picture renders in References mode with the pictures attached, as <Subject N>.', {}, () => ({ items: studio.cast.members().map(({ handle, kind, name, picture, description, film }) => ({ mention: `@${handle}`, kind, name, hasPicture: !!picture, description, film })) }))
tool('save_place', 'Save a place to mention as @Name in any prompt: a name, a picture (an image file path) and a short description of the room or setting.', { name: z.string(), picture: z.string().describe('An image file path'), description: z.string().default(''), id: z.string().optional().describe('To change a saved place') }, (args) => studio.cast.savePlace(args))
tool('enhance_final', "Enhance a finished shot: engine seedvr2 (SeedVR2 3B restores detail and upscales to a short side of resolution, sound kept), dlss (DLSS 5 with the finish's own noise reduction, at scale 1 or 2) or faces (Refine faces: each face tracked, redrawn by H3 at full size against the shot's character, their face picture and LoRA, or the face picture given, and stitched back; best on wide shots with small faces; about 5 minutes for 5 seconds; needs the H3 FaceRefine node pack and face_yolov8m from Setup). A new job in the same shot; follow with get_job. On this PC's ComfyUI only. jobId is the finish job.", { jobId: z.string(), engine: z.enum(['seedvr2', 'dlss', 'faces']).default('seedvr2'), face: z.string().optional().describe('faces: a face picture to match instead of the character\'s (a path on this PC)'), resolution: z.union([z.literal(1080), z.literal(1440), z.literal(2160)]).default(1080).describe('seedvr2: the short side'), scale: z.union([z.literal(1), z.literal(2)]).default(1).describe('dlss: 1 cleans up at the same size, 2 doubles it'), strength: z.number().min(0).max(2).optional().describe("dlss: its strength (noise reduction), 0-2, default 0.8. faces: how much of the face H3 redraws, 0.2-0.6, default 0.4"), style: z.enum(['Default', 'Natural', 'Cinematic']).optional().describe('dlss: its look'), detail: z.number().min(0).max(1).optional().describe('seedvr2: how much it redraws (its latent noise), 0 restores faithfully (default); 0.1-0.3 smooths skin and can change faces') }, async (args) => (readSettings(BASE).target === 'cloud' || (await voices.release()), studio.enhanceFinal(args)))
tool('continuation_only', "Continuation only: cut the new part out of a continued shot's final (the overlap removed), saved next to it as <name>_new.mp4, so continuations can be laid end to end in an editor after the full source. jobId: the finish (or an enhanced copy of it) of a Continue shot finished as the whole video. This PC only.", { jobId: z.string() }, ({ jobId }) => studio.continuationOnly({ jobId }))
tool('check_prompt', "Check an H3 prompt before rendering: the prompt checker lists what H3 is likely to misread (wrong opening line for frames, cut times past the end, more lines than fit the time, quotes or names inside <d>, missing speaker IDs, references attached but never named, describing a LoRA character's face, filler words, too many camera moves). Each finding has a level (error blocks generate_previews unless force), a message and sometimes fix: the whole prompt mended.", { ...request }, (args) => ({ findings: checkRequest(args) }))
tool('generate_previews', 'Start preview candidates (takes). Returns a job at once; follow with get_job. The prompt checker runs first: errors stop it (fix them, or pass force: true when you mean it). engine seedance renders on the person\'s Comfy.org credits: get the price with price_shot, tell the person, and pass confirm_cost (at least the top of the price) only after they agree.', { ...request, projectId: z.string().optional(), projectName: z.string().optional(), force: z.boolean().default(false), confirm_cost: z.number().optional().describe('seedance: the dollars the person agreed to (price_shot\'s maxUsd)') }, async ({ force, confirm_cost, ...args }) => {
  if (args.engine === 'seedance') {
    const plan = studio.seedanceRequest(args)
    const errs = lintSeedance(plan.request.prompt, { mode: plan.request.mode, seconds: plan.resolved.seconds, refs: plan.refs }).filter((f) => f.level === 'error')
    if (errs.length && !force) throw new Error(`The Seedance prompt checker found: ${errs.map((f) => f.message).join(' | ')} Fix the prompt, or pass force: true.`)
    return studio.generatePreviews({ ...args, spend: await agreed(studio.priceRender(args), confirm_cost) })
  }
  const errors = args.engine === 'ltx' ? [] : blocking(checkRequest(args))
  if (errors.length && !force) throw new Error(`The prompt checker found ${errors.length} error${errors.length > 1 ? 's' : ''}: ${errors.map((f) => f.message).join(' | ')} Fix the prompt (check_prompt gives fixes), or pass force: true.`)
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  // a continue shot started here hunts takes and gets the full finish, like one made in the window
  if (args.mode === 'continue' && args.continueFull === undefined) args.continueFull = true
  return studio.generatePreviews(applySaved(args, readSettings(BASE)))
})
tool('finish_candidate', "Finish one preview candidate (2 MP pass, then DLSS 5 with optional RTX 2x and frame generation, or SeedVR2 with enhancer seedvr2) from its recorded settings. Reuses the candidate's saved latent. A Seedance take: way seedance (a draft only) renders it again at 1080p on the person's Comfy.org credits (price_shot with jobId gives the price; pass confirm_cost after they agree); way local finishes it free on this PC, with refiner seedvr2 (the default: SeedVR2 to resolution 1080 or 1440, keeps faces, about 4 minutes), dlss (DLSS 5 to the same size, about 15 s, adds a little skin texture) or h3 (H3 refines it at megapixels, strength light or medium, then DLSS 5; faces shift a little; useLora adds the character's LoRA); way take uses it as it is.", { jobId: z.string().describe('The previews job id'), ...finish, way: z.enum(['seedance', 'local', 'take']).optional().describe('Seedance takes only'), refiner: z.enum(['seedvr2', 'dlss', 'h3', 'h3seedvr2']).optional().describe('way local: seedvr2 (default, cleanest), dlss (DLSS 5, quickest), h3 (H3 pass then DLSS 5) or h3seedvr2 (H3 pass then SeedVR2 to resolution; follow the enhanceJob of the finish job)'), resolution: z.union([z.literal(1080), z.literal(1440)]).optional().describe('way local, seedvr2, dlss or h3seedvr2: the short side'), strength: z.union([z.enum(['light', 'medium']), z.number().min(0.05).max(0.5)]).optional().describe('way local, h3 or h3seedvr2: light (0.1), medium (0.2) or a number 0.05-0.5; above 0.2 faces change clearly'), detail: z.number().min(0).max(1).optional().describe('way local, seedvr2 or h3seedvr2: added detail, 0 (default) to about 0.3'), useLora: z.boolean().optional().describe('way local, h3'), stopRest: z.boolean().optional().describe('H3 takes: the hunt is still running and this take is wanted now; stop the hunt first (its finished takes are kept) so the finish runs next'), confirm_cost: z.number().optional() }, async ({ confirm_cost, ...args }) => {
  const source = studio.getJob(args.jobId)
  if (source.plan?.engine === 'seedance' && (args.way || (source.plan.resolved.draft ? 'seedance' : 'take')) === 'seedance') return studio.finishCandidate({ ...args, way: 'seedance', spend: await agreed(studio.priceFinish({ jobId: args.jobId, way: 'seedance' }), confirm_cost) })
  if (source.plan?.engine === 'seedance' && args.way === 'local') {
    const { refiner = 'seedvr2', resolution = 1080, ...rest } = args
    if (refiner.startsWith('h3') || readSettings(BASE).target !== 'cloud') await voices.release()
    return studio.finishCandidate({ ...rest, engine: refiner, resolution })
  }
  return studio.finishCandidate({ ...args, fallbackSpeed: savedSpeed(readSettings(BASE)) })
})
// What a Seedance shot, or finishing a Seedance draft, would cost on the person's Comfy.org credits.
tool('price_shot', "The price of a Seedance 2.5 render before it runs, from ComfyUI's own price for each take (211 credits = $1): pass the same fields as generate_previews (engine seedance), or jobId (and way seedance) for finishing a draft at 1080p. Tell the person the figure and get a yes before passing it as confirm_cost. H3 renders on this PC are free.", { ...request, prompt: z.string().default('x'), jobId: z.string().optional() }, async ({ jobId, ...args }) => {
  const p = jobId ? await studio.priceFinish({ jobId, way: 'seedance' }) : await studio.priceRender(args)
  return { paid: p.paid, label: p.label, minUsd: p.min, maxUsd: p.max, credits: p.credits, noPrice: p.unknown }
})
const sequenceFields = {
  name: z.string().optional(),
  method: z.enum(['take', 'shots']).optional().describe('take: every shot in one seamless render. shots: hunt and finish shot by shot, each continuing from the last.'),
  character: z.string().optional().describe('Character preset id, or "none"'),
  aspect: z.enum(Object.keys(ASPECTS)).optional(),
  megapixels: z.number().min(0.3).max(1.5).optional().describe('Render size of the sequence. 0.9 (1280x736 at 16:9) is the tested default.'),
  shotSeconds: z.number().refine((v) => SHOT_SECONDS.includes(v)).optional().describe(`Length of every shot: ${SHOT_SECONDS.join(' or ')} seconds`),
  steps: z.number().int().min(4).max(20).optional(),
  seed: z.number().int().min(0).optional(),
  takeKind: z.enum(['plain', 'refs']).optional().describe('take: plain = the fl2va model and the prompts as written (the default); refs = the ref2va model with references carried into every shot (needs at least one: the character face picture, refs.pictures, voiceRef or refs.selfVoice). get_sequence shows take.model and take.script, exactly what each shot sends.'),
  refs: z
    .object({ face: z.boolean().optional().describe("Carry the character's face picture (default true)"), pictures: z.array(z.string()).max(4).optional().describe('Absolute paths: more pictures of the one main person (not places or other people)'), selfVoice: z.boolean().optional().describe("No voice sample: pin shot 1's own voice for the later shots") })
    .optional()
    .describe('take with takeKind refs: what to carry into every shot'),
  startImage: z.string().nullable().optional().describe("take: absolute path to a picture shot 1 opens on (either kind)"),
  voiceRef: z.string().nullable().optional().describe('take with takeKind refs: absolute path to a voice sample the whole take keeps'),
  shots: z
    .array(z.object({ id: z.string().optional(), prompt: z.string(), idea: z.string().optional().describe('The plain-words idea the prompt was written from (kept for the window)'), mode: z.enum(['text', 'reference', 'frames']).optional(), media: media }))
    .optional()
    .describe("One prompt per shot. Each later shot should open holding the previous shot's closing arrangement for ~1 s, start any line straight away and let the talking carry through most of the shot, and end settled with ~1 s to spare. A shot with no line says the lips stay shut and what is heard instead. {char} = trigger word.")
}
tool('list_sequences', 'Sequences (several shots that play as one continuous video), newest first.', {}, () => studio.listSequences())
tool('get_sequence', 'A sequence with its shots, versions (takes, shot-by-shot result, retakes), render-outs, and take: the one take\'s kind (plain or refs), the model it renders on, its references and script (each shot exactly as it is sent).', { sequenceId: z.string() }, ({ sequenceId }) => studio.refreshSequence(sequenceId))
tool('save_sequence', 'Create a sequence (no sequenceId) or update its settings and shots.', { sequenceId: z.string().optional(), ...sequenceFields }, ({ sequenceId, ...patch }) =>
  sequenceId ? studio.saveSequence(sequenceId, patch) : studio.saveSequence(studio.createSequence().id, patch)
)
tool('render_take', 'Render every shot of a sequence as one seamless take. Adds a version; follow with get_job.', { sequenceId: z.string() }, ({ sequenceId }) => studio.renderTake(sequenceId))
tool('hunt_shot', 'Shot by shot: start previews for one shot (index from 0). Shot 1 gets 3 candidates; later shots continue from the previous finished shot.', { sequenceId: z.string(), index: z.number().int().min(0), seed: z.number().int().optional() }, ({ sequenceId, index, seed }) => studio.huntShot(sequenceId, index, { seed }))
tool('finish_shot', 'Shot by shot: finish the picked candidate of one shot at the sequence size.', { sequenceId: z.string(), index: z.number().int().min(0), candidate: z.number().int().min(1).max(3).default(1) }, ({ sequenceId, index, candidate }) => studio.finishShot(sequenceId, index, { candidate }))
tool('retake', 'Redo start..end seconds of a finished version and keep the rest. Adds a new version.', {
  sequenceId: z.string(),
  versionId: z.string().describe('From get_sequence versions, e.g. v1 or shots'),
  prompt: z.string().describe('What happens in that stretch, written like a shot prompt'),
  start: z.number().min(0),
  end: z.number().min(0.1),
  mode: z.enum(Object.keys(RETAKE_MODES)).default('both').describe('both: picture and sound. video: keep the performance (audio). audio: keep the picture.'),
  seed: z.number().int().optional()
}, ({ sequenceId, ...opts }) => studio.retakeSequence(sequenceId, opts))
tool('render_out', 'Finish a version: optional colour smoothing across the joins, then DLSS (scale 1 or 2, frame generation).', {
  sequenceId: z.string(),
  versionId: z.string(),
  normalize: z.boolean().default(false).describe('Smooth colour shifts at the joins (most useful for shot by shot)'),
  scale: z.number().int().min(1).max(2).default(1),
  fps: z.number().int().default(0).describe(`Frame generation: ${FRAME_GEN_FPS.join(', ')} (0 = off)`)
}, ({ sequenceId, ...opts }) => studio.renderOutSequence(sequenceId, opts))
tool('write_prompt', "Write a MiniMax H3 prompt from a plain-words idea, using the same writer as the app. engine (default: the choice in Settings → Prompt writer) local = the writer model chosen in Settings: Ollama, or an OpenAI-compatible server (llama.cpp, llama-swap, vLLM, LM Studio, LiteLLM, OpenAI) when Settings picks OpenAI-compatible, with its key in IV_STUDIO_LLM_KEY or OPENAI_API_KEY; claude / codex = the Claude Code or Codex installed on this PC, on its own login; contextir = MiniMax Context IR, paid per call, needs COMFY_ORG_API_KEY in the environment of this server. local, claude and codex follow MiniMax's H3 prompt guide; Context IR is MiniMax's own rewriter.", {
  idea: z.string(),
  mode: z.enum(Object.keys(MODES)).default('text'),
  seconds: z.number().min(1).max(15).default(5),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  character: z.string().default('tess').describe('Character preset id or "none"; the result uses {char} for it'),
  with: z.array(z.string()).optional().describe('Other character preset ids in the shot; the writer names them (pass the same list to generate_previews)'),
  media,
  sequence: z.boolean().default(false).describe('Write it as one shot of a continuous sequence (join rules)'),
  previous: z.string().optional().describe('sequence: the prompt of the previous shot'),
  engine: z.enum(['local', 'claude', 'codex', 'hermes', 'contextir']).optional().describe('Defaults to the choice in Settings → Prompt writer'),
  target: z.enum(['h3', 'ltx', 'seedance', 'magi2', 'happywan', 'kling45', 'muse2']).default('h3').describe('ltx: an LTX 2.5 prompt, one plain present-tense paragraph. seedance: a Seedance 2.5 prompt from IV Studio\'s Seedance guide. magi2: a MAGI-2 prompt (reference lines, an overview, then a timed plan). happywan: a HappyWan prompt (Alibaba\'s forms for shots, speech and sound). kling45: a Kling 4.5 prompt (director mode). muse2: a Meta Muse Video 2 prompt. The online models name references @image1, @video1, @audio1 (a character\'s face comes after your pictures); IV Studio sends them in each provider\'s own form.'),
  voiceLine: z.string().optional().describe('seedance, magi2, happywan: a voice recording that goes along as @audio'),
  anime: anime.describe('seedance, magi2, happywan, kling45, muse2: an anime scene; the writer weaves this look into the prompt')
}, ({ engine, target, ...request }) => {
  if (target !== 'h3') request = { ...request, engine: target }
  const s = readSettings(BASE)
  const chosen = engine || (s.promptEngine === 'contextir' && !process.env.COMFY_ORG_API_KEY ? 'local' : s.promptEngine || 'local')
  const w = writerOf({ ...s, promptEngine: chosen })
  return studio.writePrompt(request, { engine: w.engine, apiKey: process.env.COMFY_ORG_API_KEY || null, model: w.model }).then((prompt) => ({ prompt, engine: w.engine }))
})
// One step from an idea to previews (Local AI's main way to make a shot; any agent can use it): the writer chosen in
// Settings writes the H3 prompt, the checker's fixes are applied, and the previews start.
tool('make_shot', "One step from a plain-words idea to previews of a text shot: the prompt writer chosen in Settings writes the MiniMax H3 prompt, the prompt checker mends what it can, and the previews start on this PC. Returns the job (follow with get_job) and the shot's id. For shots from pictures, a first frame or a video to carry on, use write_prompt and generate_previews instead.", {
  idea: z.string().describe('What happens, in plain words, with any spoken line in quotes'),
  character: z.string().default('none').describe('A character id from list_characters, or "none"'),
  seconds: z.number().min(1).max(15).default(5),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  speed: z.enum(SPEED_IDS).optional().describe('quality, balanced, fast or low; leave it out for the one in Settings'),
  name: z.string().optional().describe("The shot's name; leave it out to name it from the prompt")
}, async ({ idea, character, seconds, aspect, speed, name }) => {
  const s = readSettings(BASE)
  if (character !== 'none' && !studio.characters().some((c) => c.id === character)) throw new Error(`There's no character "${character}". Use an id from list_characters, or "none".`)
  const chosen = s.promptEngine === 'contextir' && !process.env.COMFY_ORG_API_KEY ? 'local' : s.promptEngine || 'local'
  const w = writerOf({ ...s, promptEngine: chosen })
  const shot = { mode: 'text', seconds, aspect, character }
  let prompt = await studio.writePrompt({ ...shot, idea }, { engine: w.engine, apiKey: process.env.COMFY_ORG_API_KEY || null, model: w.model })
  // the checker's own fixes, one at a time, while they help
  for (let i = 0; i < 4; i++) {
    const fix = blocking(checkRequest({ ...shot, prompt })).find((f) => f.fix)
    if (!fix) break
    prompt = fix.fix
  }
  const errors = blocking(checkRequest({ ...shot, prompt }))
  if (errors.length) throw new Error(`The written prompt still has ${errors.length} problem${errors.length > 1 ? 's' : ''}: ${errors.map((f) => f.message).join(' | ')} Try once more, or describe the idea differently.`)
  if (s.target !== 'cloud') await voices.release()
  const job = await studio.generatePreviews(applySaved({ ...shot, prompt, ...(name ? { projectName: name } : {}), ...(speed ? { speed } : {}) }, s))
  return { ...job, prompt }
})
// GitHub #77: with a sequenceId the shots are written for that sequence's own shot length and character, so a 15 s
// sequence no longer gets 10 s shots because the agent left seconds out.
tool('write_shots_from_story', "Split a short story into sequence shots and write each one so they join as one continuous take (the writer chosen in Settings: local, Claude Code or Codex). Pass sequenceId to write for that sequence: its shot length (10 or 15 s) and character are used unless you give seconds or character.", {
  story: z.string(),
  shots: z.number().int().min(1).max(8).default(3),
  sequenceId: z.string().optional(),
  seconds: z.number().refine((v) => SHOT_SECONDS.includes(v), { message: `seconds must be ${SHOT_SECONDS.join(' or ')}` }).optional(),
  character: z.string().optional()
}, ({ sequenceId, ...args }) => {
  const seq = sequenceId ? studio.getSequence(sequenceId) : null
  const request = { ...args, seconds: args.seconds ?? seq?.shotSeconds ?? 10, character: args.character ?? seq?.character ?? 'tess' }
  const w = writerOf(readSettings(BASE))
  return studio.writeStory(request, isHarness(w.engine) ? w : { model: readSettings(BASE).ollamaModel }).then((shots) => ({ seconds: request.seconds, shots }))
})
// In an agent run from the Dashboard the agent has no way to wait, so get_job waits for it: up to 25 s while the job
// is still queued or running (a call every few seconds would spend the person's plan for nothing).
tool('get_job', AGENT_RUN ? 'Status, progress and outputs of a job. While it is still queued or running this waits up to 25 seconds for it to finish before answering, so just call it again until it is done.' : 'Status, progress and outputs of a job.', { jobId: z.string() }, async ({ jobId }) => {
  let job = await studio.refreshJob(jobId)
  const until = Date.now() + (AGENT_RUN ? 25000 : 0)
  while (['queued', 'running'].includes(job.status) && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000))
    job = await studio.refreshJob(jobId)
  }
  return job
})
tool('cancel_job', 'Cancel an IV Studio job (removes it from the queue or interrupts it if running); never touches other work.', { jobId: z.string() }, ({ jobId }) => studio.cancelJob(jobId))
tool('get_outputs', 'Playable outputs (paths and URLs) with the settings that made them, for a job or a whole project.', { jobId: z.string().optional(), projectId: z.string().optional() }, async ({ jobId, projectId }) => {
  if (jobId) {
    const j = await studio.refreshJob(jobId)
    return { job: j.id, status: j.status, resolved: j.plan.resolved, outputs: j.outputs }
  }
  if (projectId) return studio.listJobs(projectId).map((j) => ({ job: j.id, kind: j.kind, status: j.status, resolved: j.plan.resolved, outputs: j.outputs }))
  throw new Error('Give jobId or projectId.')
})

// ---------- projects and sequences ----------
tool('rename_project', 'Rename a project in the library.', { projectId: z.string(), name: z.string().min(1) }, ({ projectId, name }) => studio.renameProject(projectId, name))
tool('delete_project', "Delete a shot (project) and its run history. Its videos stay in ComfyUI's output folder. Ask the person first.", { projectId: z.string() }, ({ projectId }) => studio.deleteProject(projectId))
tool('delete_sequence', 'Delete a sequence and its record of versions. Rendered video files stay on disk. Ask the person first.', { sequenceId: z.string() }, ({ sequenceId }) => studio.deleteSequence(sequenceId))

// ---------- renders library ----------
tool('list_renders', 'Every IV Studio render (shot finals and previews, sequence versions and finals), newest first. Pass a key to add_media to put one on a timeline.', { limit: z.number().int().min(1).max(500).default(50) }, ({ limit }) =>
  studio.library().slice(0, limit).map(({ key, label, group, at, file }) => ({ key, label, group, at, path: file.path || null, url: file.url || null }))
)
// Settings → Space (space.js), read-only for agents: totals only, no clearing (the person clears from the page, which
// lists every file first and moves them to the Recycle Bin). A cloud ComfyUI is never asked; the report says so.
const space = new Space({ studio: () => studio, baseDir: BASE, settings: () => readSettings(BASE), incognito: INCOGNITO })
tool(
  'get_space',
  "Where IV Studio's disk space went on this PC, read-only: the data folder's parts (records, voices, character trainings, the voice engine, Shinobi...), IV Studio's renders by kind (previews, finals, enhanced copies, other) and by shot, files left behind by deleted shots and sequences, and what each of the Space page's clean-ups would free (old previews of finished shots, left-behind files, losing takes). Sizes in bytes. It clears nothing: to clear, the person uses Settings → Space, which lists every file first and moves them to the Recycle Bin. Renders on a cloud ComfyUI aren't counted (note says so). Walking a big folder can take a minute.",
  { days: z.number().int().min(1).max(3650).default(DEFAULT_DAYS).describe('How old a preview must be to count as an old preview of a finished shot') },
  async ({ days }) => {
    const r = await space.measure({ days })
    return { ...r, renders: { ...r.renders, shots: r.renders.shots.slice(0, 25) } }
  }
)

// ---------- edits (the timeline editor) ----------
const edits = new Edits({
  dataDir: DATA,
  ffmpeg: unpacked(ffmpegStatic.ffmpegPath),
  ffprobe: unpacked(ffmpegStatic.ffprobePath),
  fontFile: path.join(resourcesDir(), 'fonts', 'BarlowCondensed-SemiBold.ttf')
})
const mediaTools = new MediaTools({ dataDir: DATA, ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe })
tool('prepare_media', 'Crop a picture, or trim (and optionally crop) a video or a sound, before using it as a reference, frame, source video or voice line; fitH3 also resizes it to fit H3 as an input. The original stays as it is; returns the new file. For first/last frames, crop to the shot aspect: frames are stretched to the shot size. H3 video lengths are 17n+5 frames at 24 fps (73 = 3.04 s, 124 = 5.17 s).', {
  file: z.string().describe('Absolute path on this PC'),
  crop: z.object({ x: z.number().min(0), y: z.number().min(0), w: z.number().min(16), h: z.number().min(16) }).optional().describe('In source pixels'),
  start: z.number().min(0).optional().describe('Seconds'),
  end: z.number().optional().describe('Seconds'),
  fitH3: z.number().min(0.2).max(4).optional().describe("Megapixels (0.5, 1 or 2 are usual): resizes, after any crop, to about that size with both sides on H3's 32-pixel grid, keeping the shape; videos also become 24 fps. Use it when a source video or frame is an odd size (e.g. 1290x720).")
}, (args) => mediaTools.prepare(args))
const exporting = new Map() // edit id -> { state, progress, file, error, startedAt }

// An edit as an agent reads it: media by id, each track's clips in time order with the media name, the
// tracks' states (top to bottom, as the timeline shows them) and the markers.
function describe(e) {
  const list = tracksOf(e)
  const tracks = Object.fromEntries(
    list.map((t) => [
      t.id,
      e.clips
        .filter((c) => c.track === t.id)
        .sort((a, b) => a.start - b.start)
        .map((c) => ({ clip: c.id, ...(c.text ? { title: c.text } : { media: c.media, name: e.media[c.media]?.name }), start: c.start, end: +clipEnd(c).toFixed(3), in: c.in, out: c.out, fadeIn: c.fadeIn, fadeOut: c.fadeOut, ...(c.text ? {} : { volume: c.volume ?? 1, muted: !!c.muted }) }))
    ])
  )
  return { id: e.id, name: e.name, settings: e.settings, seconds: +editLength(e).toFixed(3), media: Object.values(e.media).map(({ id, name, kind, duration, width, height, hasAudio, path: p }) => ({ id, name, kind, duration, width, height, hasAudio, path: p })), tracks, trackList: list.map(({ id, kind, label, hidden, locked, muted, solo }) => ({ id, kind, label, hidden: !!hidden, locked: !!locked, muted: !!muted, solo: !!solo })), markers: e.markers || [], exports: e.exports || [] }
}

const LIVE = 'If the edit is open in the IV Studio window, it reloads there and the person can undo your change with Ctrl+Z.'
const LIVE_FILM = 'The person sees it on the Projects page.'
tool('list_edits', 'Edits (timelines in the Edit page), newest first.', {}, () => edits.list())
tool('get_edit', 'An edit: its media (with ids), each track\'s clips in order (clip ids, start/end on the timeline, in/out in the media, fades, volume), settings, markers and past exports. Tracks: a higher V track is drawn over a lower one (V2 over V1); T1 holds titles; A tracks are sound; add_track adds more. trackList gives each track\'s state: hidden tracks are left out of the picture, muted ones out of the sound (and when any track is soloed, only soloed tracks are heard), and locked tracks can\'t be changed. Video clips play their own sound too unless muted.', { editId: z.string() }, ({ editId }) => describe(edits.get(editId)))
tool('create_edit', 'Create an empty edit.', { name: z.string().default('Untitled edit'), format: z.enum(Object.keys(FORMATS)).default('1080p'), fps: z.number().int().min(12).max(60).default(24) }, ({ name, format, fps }) => {
  const e = edits.create(name)
  return describe(edits.save(e.id, { settings: { format, fps } }))
})
tool('set_edit_settings', `Rename an edit or change its export format (${Object.entries(FORMATS).map(([k, f]) => `${k} = ${f.label}`).join(', ')}), frame rate or loudness: web (the default) brings the sound to about -14 LUFS for phones and the web, tv to -23 LUFS, off leaves it as mixed. A film whose loud parts already touch the ceiling stops a little short rather than being crushed; each export records its loudness before and after. ${LIVE}`, {
  editId: z.string(),
  name: z.string().min(1).optional(),
  format: z.enum(Object.keys(FORMATS)).optional(),
  fps: z.number().int().min(12).max(60).optional(),
  loudness: z.enum(Object.keys(LOUDNESS)).optional()
}, ({ editId, name, format, fps, loudness }) => {
  const e = edits.get(editId)
  return describe(edits.save(editId, { name, settings: { ...e.settings, ...(format && { format }), ...(fps && { fps }), ...(loudness && { loudness }) } }))
})
tool('delete_edit', 'Delete an edit (the timeline only: its media files and exported videos stay). Ask the person first.', { editId: z.string() }, ({ editId }) => edits.remove(editId))
tool('add_media', `Add files to an edit's media bin: local video, picture or audio paths, and/or IV Studio renders by key (list_renders; cloud renders download to Videos\\IV Studio). Returns the new media ids. With append, each also goes on the end of V1 (video, pictures) or A1 (sound), in the order given. ${LIVE}`, {
  editId: z.string(),
  files: z.array(z.string()).optional().describe('Absolute paths on this PC'),
  renders: z.array(z.string()).optional().describe('Keys from list_renders'),
  append: z.boolean().default(false)
}, async ({ editId, files = [], renders = [], append }) => {
  const e = edits.get(editId)
  const lib = renders.length ? studio.library() : []
  const added = []
  for (const f of files) added.push(await edits.addMedia(f))
  for (const key of renders) {
    const item = lib.find((i) => i.key === key)
    if (!item) throw new Error(`No render ${key}. list_renders gives the keys.`)
    added.push(await edits.addMedia(await studio.localCopy(item.file, VIDEOS()), { type: 'iv', label: item.label }))
  }
  if (!added.length) throw new Error('Give files or renders.')
  const media = { ...e.media, ...Object.fromEntries(added.map((m) => [m.id, m])) }
  const { clips, results } = append ? applyOps({ ...e, media }, added.map((m) => ({ op: 'add_clip', media: m.id }))) : { clips: e.clips, results: [] }
  edits.save(editId, { media, clips })
  return { media: added.map(({ id, name, kind, duration, width, height, hasAudio }) => ({ id, name, kind, duration, width, height, hasAudio })), placed: results }
})

const trackId = z.string().regex(TRACK_ID, 'Tracks are T1, V1, V2, ... or A1, A2, ...')
const op = {
  add_clip: z.object({ op: z.literal('add_clip'), media: z.string().describe('Media id'), track: trackId.optional().describe('Default V1, or A1 for sound'), start: z.number().min(0).optional().describe('Timeline seconds; default = the end of that track'), in: z.number().min(0).optional().describe('Where in the media to start (default 0)'), out: z.number().optional().describe('Where in the media to stop (default its end; pictures 4 s)'), duration: z.number().optional().describe('Instead of out: how long the clip plays'), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional(), volume: z.number().min(0).max(4).optional(), muted: z.boolean().optional() }),
  add_title: z.object({ op: z.literal('add_title'), content: z.string(), start: z.number().min(0).default(0), duration: z.number().min(0.1).default(3), size: z.number().min(2).max(30).optional().describe('Text height as % of the frame (default 8)'), position: z.enum(['top', 'center', 'lower', 'bottom']).optional(), color: z.string().optional().describe('#rrggbb'), box: z.boolean().optional().describe('Dark box behind the text'), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional() }),
  insert_clip: z.object({ op: z.literal('insert_clip'), media: z.string().describe('Media id'), track: trackId.optional().describe('Default V1, or A1 for sound'), at: z.number().min(0).describe('Timeline seconds. Everything on that track from here on moves right to make room; a clip it lands in is cut in two'), in: z.number().min(0).optional().describe('Media in point (default 0)'), out: z.number().optional().describe('Media out point (default its end; pictures 4 s)'), duration: z.number().optional(), volume: z.number().min(0).max(4).optional() }),
  overwrite_clip: z.object({ op: z.literal('overwrite_clip'), media: z.string().describe('Media id'), track: trackId.optional().describe('Default V1, or A1 for sound'), at: z.number().min(0).describe('Timeline seconds. Replaces whatever is on that track for the clip\'s length; nothing moves'), in: z.number().min(0).optional(), out: z.number().optional(), duration: z.number().optional(), volume: z.number().min(0).max(4).optional() }),
  add_track: z.object({ op: z.literal('add_track'), kind: z.enum(['video', 'audio']), label: z.string().optional().describe('Default its id, e.g. V3') }),
  update_track: z.object({ op: z.literal('update_track'), track: trackId, label: z.string().optional(), hidden: z.boolean().optional().describe('Video and titles: leave it out of the picture'), muted: z.boolean().optional().describe('Leave its sound out'), solo: z.boolean().optional().describe('Hear only soloed tracks'), locked: z.boolean().optional().describe('Usually the person\'s call: a locked track refuses changes') }),
  remove_track: z.object({ op: z.literal('remove_track'), track: trackId.describe('An empty track (not V1, A1 or T1)') }),
  add_marker: z.object({ op: z.literal('add_marker'), at: z.number().min(0).describe('Timeline seconds'), label: z.string().optional(), color: z.string().optional().describe('#rrggbb') }),
  update_marker: z.object({ op: z.literal('update_marker'), marker: z.string(), at: z.number().min(0).optional(), label: z.string().optional(), color: z.string().optional() }),
  remove_marker: z.object({ op: z.literal('remove_marker'), marker: z.string() }),
  update_clip: z.object({ op: z.literal('update_clip'), clip: z.string(), track: trackId.optional(), start: z.number().min(0).optional().describe('Move it on the timeline'), in: z.number().min(0).optional().describe('Trim the head (media seconds)'), out: z.number().optional().describe('Trim the tail (media seconds)'), duration: z.number().optional(), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional(), volume: z.number().min(0).max(4).optional(), muted: z.boolean().optional(), content: z.string().optional().describe('Titles only, as are size, position, color, box'), size: z.number().optional(), position: z.enum(['top', 'center', 'lower', 'bottom']).optional(), color: z.string().optional(), box: z.boolean().optional() }),
  split_clip: z.object({ op: z.literal('split_clip'), clip: z.string(), at: z.number().describe('Timeline seconds, inside the clip') }),
  remove_clip: z.object({ op: z.literal('remove_clip'), clip: z.string(), ripple: z.boolean().default(false).describe('Close the gap: later clips on the same track move left') }),
  remove_media: z.object({ op: z.literal('remove_media'), media: z.string().describe('Takes it out of the bin with all its clips (the file stays)') }),
  clear: z.object({ op: z.literal('clear'), track: trackId.optional().describe('One track, or every clip on unlocked tracks when left out') })
}
tool('edit_timeline', `Change an edit's timeline with a list of operations, applied in order: add_clip, insert_clip and overwrite_clip (Premiere's insert and overwrite edits), add_title, update_clip (move, trim, change track, fades, volume, mute, title text), split_clip, remove_clip (optionally ripple), remove_media, clear, add_track / update_track (label, hide, mute, solo, lock) / remove_track, and add_marker / update_marker / remove_marker. Locked tracks refuse changes. All are checked first; if one fails, nothing changes. Returns what each did and the edit afterwards. ${LIVE}`, {
  editId: z.string(),
  ops: z.array(z.discriminatedUnion('op', Object.values(op))).min(1)
}, ({ editId, ops }) => {
  const e = edits.get(editId)
  const { clips, media, tracks, markers, results } = applyOps(e, ops)
  return { results, edit: describe(edits.save(editId, { clips, media, tracks, markers })) }
})
tool('caption_edit', `Put captions on an edit: Whisper (the voice engine) hears each clip with sound on the video tracks (or tracks), and the words go on as short title lines at the bottom (style: size, position, color, box), timed across each clip. Done again, it replaces its own captions and leaves the edit's other titles alone. Needs the voice engine (voice_status); about 2-5 s a clip. ${LIVE}`, {
  editId: z.string(),
  tracks: z.array(trackId).optional().describe('Which tracks to hear (default every video track); add an A track for a voiceover'),
  style: z.object({ size: z.number().min(2).max(30).optional(), position: z.enum(['top', 'center', 'lower', 'bottom']).optional(), color: z.string().optional(), box: z.boolean().optional() }).optional(),
  maxWords: z.number().int().min(2).max(14).default(7).describe('Most words on one line')
}, async ({ editId, tracks, style, maxWords }) => {
  if (!(await voices.status()).installed) throw new Error('Captions need the voice engine (its Whisper hears the words). Ask the person to press Set up voices on Audio > Voices, or run setup_voices with their OK.')
  const e = edits.get(editId)
  const hear = async (c, m) => {
    const wav = await clipAudio(edits.ffmpeg, m.path, c.in, clipLength(c))
    try {
      // silence or near it: nothing to hear (Whisper would make up a word)
      const peak = await peakDb(edits.ffmpeg, wav)
      if (peak !== null && peak < QUIET_DB) return ''
      return await voices.transcribe(wav)
    } finally {
      fs.rmSync(wav, { force: true })
    }
  }
  const { clips, heard, lines } = await captionEdit(e, hear, { tracks, style, maxWords })
  if (!lines) return { lines: 0, heard, note: heard.length ? 'Nothing was said in the clips heard.' : 'No clips with sound on those tracks.' }
  return { lines, heard, edit: describe(edits.save(editId, { clips })) }
})

tool('grab_frame', 'A picture of one moment, to check an edit or a render by eye: either an edit at a timeline time (the top visible video clip, without titles), any video file at a time, or a picture file (at 0) to see it.', {
  editId: z.string().optional(),
  file: z.string().optional().describe('Instead of editId: an absolute video or picture path'),
  at: z.number().min(0).describe('Seconds'),
  width: z.number().int().min(160).max(1920).default(640)
}, async ({ editId, file, at, width }) => {
  let src = file
  let t = at
  if (editId) {
    const e = edits.get(editId)
    const layers = videoLayers(tracksOf(e)).filter((t) => !t.hidden).reverse()
    const c = layers.flatMap((tr) => e.clips.filter((x) => x.track === tr.id && at >= x.start && at < clipEnd(x)))[0]
    if (!c) throw new Error(`Nothing on a visible video track at ${at} s.`)
    src = e.media[c.media].path
    t = e.media[c.media].kind === 'image' ? 0 : c.in + (at - c.start)
  }
  if (!src || !fs.existsSync(src)) throw new Error('Give editId or an existing file.')
  const png = await new Promise((resolve, reject) => {
    const p = spawn(edits.ffmpeg, ['-v', 'error', '-ss', t.toFixed(3), '-i', src, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { windowsHide: true })
    const out = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(`No frame at ${t.toFixed(2)} s in ${path.basename(src)}.`))))
  })
  return { image: png.toString('base64'), caption: `${path.basename(src)} at ${t.toFixed(2)} s` }
})

// ---------- Projects: a short film from script to rough cut (the app's Projects page; "films" here, because
// list_projects already means shots) ----------
const films = new Productions({ oneAtATime: () => !!readSettings(BASE).oneAtATime, dataDir: DATA, studio: () => studio, voices: () => voices, images: () => images, loras: () => civitai, previs: () => previs, catalog: () => catalog, edits, localCopy: (f) => studio.localCopy(f, VIDEOS()), model: () => readSettings(BASE).ollamaModel || undefined, writer: () => writerOf(readSettings(BASE)) })
const stageSchema = z
  .object({
    people: z.array(z.object({ name: z.string(), x: z.number(), y: z.number(), facing: z.number().describe('degrees on the floor: 0 into the room (away from a camera at the front), 90 to the room\'s right, 180 toward the front'), to: z.object({ x: z.number(), y: z.number() }).nullable().optional().describe('where they walk to'), lookAt: z.string().nullable().optional() })).max(4),
    camera: z.object({ x: z.number(), y: z.number(), facing: z.number(), lens: z.enum(['wide', 'normal', 'long']).default('normal'), move: z.enum(Object.keys(CAMERA_MOVES)).default('static'), height: z.enum(['eye', 'low', 'high']).default('eye') })
  })
  .describe('A staging board plan in metres on an 8 x 8 m floor centred on 0,0 (x to the right, y into the room; the camera usually at y -3 facing 0). Its words fill staging and camera unless those are given too.')
const shotPatch = { stage: stageSchema.optional(), action: z.string().optional(), staging: z.string().optional().describe('Who stands where by screen side at the start, facing, eyelines, distance, movement'), camera: z.string().optional(), ends: z.string().optional().describe('How the shot leaves things: positions, facing, hands and props, gaze, direction of travel; the next shot opens on it'), characters: z.array(z.string()).optional(), speaker: z.string().optional(), line: z.string().optional(), seconds: z.number().min(1).max(15).optional(), prompt: z.string().optional(), character: z.string().optional().describe('Character preset id or none'), continues: z.boolean().optional().describe("Film on from the end of the previous shot's take as one unbroken take (Continue mode); film and pick the previous shot first"), seed: z.number().int().min(0).nullable().optional().describe('The shot keeps this seed: filming it again gives the same takes. null: a new one each time'), lineMode: z.enum(['locked', 'sample']).nullable().optional().describe("How the shot's line is used: locked (its recording is locked into the sound, the default), sample (the speaker's voice sample goes in as <Audio 1>, the line stays in the prompt and nothing is locked), null for the film's choice (settings.lineMode)"), sketchLoras: z.array(z.object({ name: z.string(), strength: z.number().default(1) })).nullable().optional().describe("This shot's own picture LoRAs for its sketch, instead of the film's settings.pictureLoras: [] draws it with none, null goes back to the film's. A change marks its sketch to redraw") }
tool('list_films', 'Film, commercial and empty projects (the app\'s Projects page): kind (short, ad or open), name, logline, aspect, scenes, shots and how many files each holds.', {}, () => ({ items: films.list() }))
// a project's own files (Projects → Files): what the person added from this PC or the Library, and what each is for
tool('list_project_files', "A project's own files (the Files tab): pictures, videos and sounds added from this PC or the Library, each with id, path, kind (picture, video, sound), source (pc, library, render), label, missing (moved or deleted) and uses (cover, face with role, place or prop with id and name, product, music, cut).", { filmId: z.string() }, ({ filmId }) => ({ files: films.files(filmId) }))
tool('add_project_files', "Add files to a project's Files tab: absolute paths on this PC (a picture, video or sound each, for example from list_renders or the Library). Only the path is kept; nothing is copied or moved. A file already in the project is skipped. To start a project that is only a folder of files, create_film with kind open.", { filmId: z.string(), files: z.array(z.object({ path: z.string(), label: z.string().optional(), source: z.enum(['pc', 'library', 'render']).optional() })).min(1).max(50) }, ({ filmId, files }) => films.addFiles(filmId, files))
tool('use_project_file', "Use one of a project's files: as cover (a picture), face (a picture, for the made-up role named in role; copied into the film as its face), place or prop (a picture, for placeId/propId, or a new one called name), product (a commercial's product picture), music (a sound under the cut) or cut (into the cut's media, ready to drag onto the timeline in Edit). Ask the person before changing a face, place or the music they chose.", { filmId: z.string(), fileId: z.string(), as: z.enum(['cover', 'face', 'place', 'prop', 'product', 'music', 'cut']), role: z.string().optional(), placeId: z.string().optional(), propId: z.string().optional(), name: z.string().optional() }, ({ filmId, fileId, ...use }) => films.useFile(filmId, fileId, use))
tool('remove_project_file', "Take a file off a project's Files tab. The file stays where it is, and whatever it was used for keeps it.", { filmId: z.string(), fileId: z.string() }, ({ filmId, fileId }) => films.removeFile(filmId, fileId))
tool('create_film', `Start a short-film project. script (optional) is screenplay text: a scene starts with a heading like "INT. POTTERY STUDIO - DAY", a name in capitals on its own line with words under it is dialogue, other paragraphs are action. ${LIVE_FILM}`, {
  name: z.string().default('Untitled film'),
  logline: z.string().default(''),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  targetSeconds: z.number().min(10).max(3600).default(120),
  script: z.string().optional(),
  kind: z.enum(['short', 'open']).default('short').describe('open: an empty project, a folder of files (add_project_files) that becomes a film or commercial later with update_film kind')
}, ({ kind, ...args }) => films.create({ ...args, kind, ...(kind === 'open' && args.name === 'Untitled film' ? { name: 'Untitled project' } : {}) }))
tool('get_film', 'A short-film project with its brief, cast, locations, props, look, scenes and every shot (what we see, camera, speaker and line, seconds, prompt, character) and where each shot is: state.status draft, ready, rendering, pick (previews to choose from, in state.candidates), finishing, finished (state.final) or error. Totals add it up.', { filmId: z.string() }, ({ filmId }) => films.view(filmId))
tool('update_film', `Change a film's brief or assets: name, logline, aspect, targetSeconds, look {notes, loras:[{name, strength}]}, cast [{characterId, as, outfit}] (a made-up person no preset plays is {characterId: null, as, description, face, outfit}; outfit is what they wear in every sketch and shot of the film, and changing it marks their sketches to redraw and their prompts to write again), locations and props [{name, description, pictures:[paths]}]. Lists replace the old ones whole. ${LIVE_FILM}`, {
  filmId: z.string(),
  name: z.string().optional(),
  logline: z.string().optional(),
  aspect: z.enum(Object.keys(ASPECTS)).optional(),
  targetSeconds: z.number().min(10).max(3600).optional(),
  step: z.enum(['idea', 'story', 'cast', 'board', 'film', 'watch']).optional().describe('The wizard step the person sees'),
  kind: z.enum(['short', 'ad']).optional().describe('Only for an empty project (kind open): make it a short film or a commercial; its files stay'),
  look: z.object({ notes: z.string().optional(), loras: z.array(z.object({ name: z.string(), strength: z.number() })).optional() }).optional(),
  cast: z.array(z.object({ characterId: z.string().nullable(), as: z.string().optional(), description: z.string().optional(), face: z.string().nullable().optional(), outfit: z.string().optional().describe('What they wear in this film: garments, colours, materials') })).optional(),
  locations: z.array(z.object({ id: z.string().optional(), name: z.string(), description: z.string().optional(), pictures: z.array(z.string()).optional() })).optional(),
  props: z.array(z.object({ name: z.string(), description: z.string().optional(), pictures: z.array(z.string()).optional() })).optional(),
  settings: z.object({ picture: z.string().optional().describe("The picture family that draws this film's sketches, places and faces (list_image_models ids), or auto"), speed: z.enum(['quality', 'balanced', 'fast', 'low']).nullable().optional().describe("Create's speed preset for every shot's previews and finish; null keeps 0.4 MP previews and a 2 MP finish"), video: z.enum(['h3', 'ltx']).optional().describe('The video model that films every shot: h3 (MiniMax H3, the default) or ltx (LTX 2.5: quicker, for animation; films from each shot\'s sketch; prompts must be written again for it: write_film_outfits rewritePrompts, or write_film_shot_prompt per shot)'), pictureModel: z.string().nullable().optional().describe("One checkpoint of the picked picture family (list_image_models lists each family's models) instead of its first, for example a fine-tune next to the original. Needs settings.picture set to that family; null goes back to the first. Changing it marks drawn sketches to redraw"), pictureLoras: z.array(z.object({ name: z.string(), strength: z.number().default(1) })).optional().describe("LoRAs for every picture drawn for the film: shot sketches, made-up faces, places and their angles, the look book's props (list_my_loras names; use the person's favourite strength). Only LoRAs of the picture model's family are sent; others stay on the list unsent. Changing it marks drawn sketches to redraw. [] clears it") }).optional().describe("The film's own models (picture family and checkpoint), speed and picture LoRAs.")
}, ({ filmId, ...patch }) => films.update(filmId, patch))
tool('set_film_script', `Replace a film's script (screenplay text, see create_film). Scenes are read from it; scenes that didn't change keep their shots, changed ones are marked stale. Speakers who share a first name with a character preset join the cast, and the scene headings add locations. ${LIVE_FILM}`, { filmId: z.string(), script: z.string().min(1) }, ({ filmId, script }) => films.setScript(filmId, script))
tool('write_film_script', `Draft a film's script with the writer chosen in Settings → Prompt writer from its idea (idea, else the film's logline), its cast and its target length. It replaces the script, so ask before writing over one the person wrote. Takes a minute or two. ${LIVE_FILM}`, { filmId: z.string(), idea: z.string().optional() }, ({ filmId, idea }) => films.writeScript(filmId, { idea }))
tool('sketch_film_shots', "Draw a storyboard still for each shot without one (or shotIds, or every shot with redo), on this PC's picture models: about 15-30 s a shot, free. A shot's character face and its place's picture are kept when an editing model is set up. get_film shows each shot's sketch once drawn.", { filmId: z.string(), shotIds: z.array(z.string()).optional(), redo: z.boolean().default(false) }, async ({ filmId, ...opts }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return { items: await films.sketch(filmId, opts) }
})
tool('break_down_film', 'Break the script into shots with the writer chosen in Settings → Prompt writer (scenes with a coverage plan get exactly its shots): each scene becomes 3-10 s shots (what we see, camera, who is on screen, at most one speaker and their exact words), then each shot gets its H3 prompt. Runs in the background (minutes); get_film shows breakdown progress. By default only scenes without shots, or stale ones; redo does every scene. sketch (on by default) then draws each new shot\'s storyboard still, as the Projects page does. Show the person the board and get their OK before rendering: renders take GPU time.', {
  filmId: z.string(),
  redo: z.boolean().default(false),
  sceneIds: z.array(z.string()).optional(),
  sketch: z.boolean().default(true)
}, ({ filmId, ...opts }) => films.breakDown(filmId, opts))
// ---------- film craft (filmcraft.js, after Sam Wasserman's Slate) ----------
const slate = () => loadSlate(resourcesDir())
const writerNow = () => writerOf(readSettings(BASE))
const busy = () => studio.gpuBusy().catch(() => false)
tool('list_cinematography', 'The Cinematography picker\'s setups: 165 ready phrases in 12 groups (photo, cinematic and commercial styles, film stocks, lenses, lighting setups, camera rigs, single-shot moves, mood, depth layers, frames within the frame, realism), and 12 coverage plans for a scene. Use setup ids with add_cinematography, plan ids with set_scene_coverage.', {
  group: z.string().optional().describe('Only this group id, e.g. film-stocks, lighting-setups, camera')
}, ({ group }) => ({
  setups: slate().setups.filter((g) => !group || g.id === group).map((g) => ({ id: g.id, label: g.label, items: g.items.map((i) => ({ id: i.id, label: i.label, snippet: i.snippet })) })),
  plans: group ? [] : slate().plans.map((p) => ({ id: p.id, label: p.label, description: p.description, shots: p.shots.map((x) => `${x.slot}: ${x.size}, ${x.angle}, ${x.movement}`) }))
}))
tool('add_cinematography', 'Add cinematography setups (ids from list_cinematography) to a prompt: each setup\'s phrase goes at the end of the description, once. Returns the new prompt.', {
  prompt: z.string(),
  setups: z.array(z.string()).min(1)
}, ({ prompt, setups }) => {
  const picked = setupSnippets(slate(), setups)
  if (!picked.length) throw new Error('None of those setup ids exist. See list_cinematography.')
  return { prompt: withSetups(prompt, picked), added: picked.map((x) => x.label) }
})
tool('rework_prompt', `Rewrite an H3 prompt with the writer chosen in Settings → Prompt writer: tool ${Object.entries(PROMPT_TOOLS).map(([k, v]) => `${k} (${v.what})`).join(', ')}, or note with a director's note in plain words. Sections, spoken lines and labels are kept; missing lists anything the rewrite dropped. For a Projects shot use rework_film_shot instead (it keeps a history).`, {
  prompt: z.string(),
  tool: z.enum(['note', ...Object.keys(PROMPT_TOOLS)]).default('note'),
  note: z.string().optional(),
  keep: z.array(z.string()).optional().describe('Words that must stay exactly as they are')
}, async ({ prompt, tool: t, note = '', keep = [] }) => rewritePrompt(writerNow(), { prompt, tool: t, note, context: { keep }, cpu: await busy() }))
tool('prompt_variants', 'Three versions of an H3 prompt, each weighting the shot differently (composition, light, motion or mood), with the writer chosen in Settings. Same subject, lines and continuity: good for hunting side by side.', {
  prompt: z.string()
}, async ({ prompt }) => ({ variants: await promptVariants(writerNow(), { prompt, cpu: await busy() }) }))
tool('make_lookbook', `Turn a film, series, director or cinematographer (or a described look) into look language with no names in it: ${LOOK_FIELDS.map(([, l]) => l.toLowerCase()).join(', ')}, and one paragraph (words) for prompts. With filmId it becomes that film's Lookbook, used in every shot it writes.`, {
  source: z.string(),
  filmId: z.string().optional()
}, async ({ source, filmId }) => {
  const look = await lookbook(writerNow(), { source, cpu: await busy() })
  if (filmId) films.update(filmId, { look: { ...(films.get(filmId).look || {}), lookbook: look } })
  return look
})
tool('set_film_cinematography', "Set a film's cinematography: setup ids from list_cinematography, used in every shot prompt it writes (with its look notes and Lookbook). An empty list clears it.", {
  filmId: z.string(),
  setups: z.array(z.string())
}, ({ filmId, setups }) => films.update(filmId, { look: { ...(films.get(filmId).look || {}), setups: setupSnippets(slate(), setups).map((x) => ({ id: x.id, label: x.label, snippet: x.snippet })) } }))
tool('set_scene_coverage', "Cover a film's scene with one of the coverage plans (plan ids from list_cinematography): the storyboard planner then makes exactly the plan's shots, in its order, each named by its slot (Master, OTS A...). plan: '' for the planner's own choice. The scene is marked to plan again (break_down_film).", {
  filmId: z.string(),
  sceneId: z.string(),
  plan: z.string()
}, ({ filmId, sceneId, plan }) => {
  const found = plan ? slate().plans.find((p) => p.id === plan) : null
  if (plan && !found) throw new Error(`No coverage plan "${plan}". See list_cinematography.`)
  return films.setCoverage(filmId, sceneId, found)
})
tool('rework_film_shot', `A director's note (tool note) or ${Object.keys(PROMPT_TOOLS).join(', ')} on a Projects shot's prompt, with the writer chosen in Settings. The old prompt goes into the shot's history (restore_film_shot_prompt puts it back).`, {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string(),
  tool: z.enum(['note', ...Object.keys(PROMPT_TOOLS)]).default('note'),
  note: z.string().optional(),
  keep: z.array(z.string()).optional()
}, ({ filmId, sceneId, shotId, tool: t, note = '', keep = [] }) => films.reworkShot(filmId, sceneId, shotId, { tool: t, note, keep }))
tool('film_shot_request', "Everything Film it would send for a Projects shot (generatePreviews' input: mode, prompt with its references, the sketch, place and face pictures, character, LoRAs, length, shape, speed, seed and voice line), without rendering. Change any of it and pass it to generate_previews with the same projectId: the takes are the film shot's takes (the storyboard, Pick a take, the rough cut). The window's Open in Create does the same. Says the shot's line first when its character has a voice.", { filmId: z.string(), shotId: z.string() }, ({ filmId, shotId }) => films.createRequest(filmId, shotId))
tool('film_shot_variants', "Three variants of a Projects shot's prompt (not applied: pass one to edit_film_shot's prompt to use it; the old prompt goes into the shot's history).", {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string()
}, async ({ filmId, sceneId, shotId }) => ({ variants: await films.shotVariants(filmId, sceneId, shotId) }))
tool('restore_film_shot_prompt', "Put back a prompt from a Projects shot's history (index 0 is the newest); the current one goes into the history.", {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string(),
  index: z.number().int().min(0).default(0)
}, ({ filmId, sceneId, shotId, index }) => films.restoreShotPrompt(filmId, sceneId, shotId, index))
tool('write_film_outfits', "The writer chosen in Settings, as the film's costume designer, gives everyone in the cast one outfit for the film from the script (garments, colours, materials), so the same clothes are drawn in every sketch and filmed in every shot. Fills only empty outfits unless redo. The storyboard does this by itself before writing prompts. With rewritePrompts, shots written before an outfit changed are written again with it (about a minute each with the local writer).", {
  filmId: z.string(),
  redo: z.boolean().default(false),
  rewritePrompts: z.boolean().default(false)
}, async ({ filmId, redo, rewritePrompts }) => ({ ...(await films.writeOutfits(filmId, { redo })), ...(rewritePrompts ? await films.rewriteOutfitShots(filmId) : {}) }))
tool('check_film_continuity', "A script supervisor's read of one scene's shot prompts, with the writer chosen in Settings: a person's look or wardrobe, props, light, time of day, weather, place, screen sides and eyelines, and where each shot ends against where the next begins. When the writer sees pictures it also looks at the shots' storyboard sketches (a changed shirt, a phone facing the wrong way, someone inside a table). Returns issues with a concrete fix each; kept on the scene.", {
  filmId: z.string(),
  sceneId: z.string()
}, async ({ filmId, sceneId }) => ({ issues: await films.checkContinuity(filmId, sceneId) }))
tool('export_shot_list', "A film's shot list: md (Markdown, a table per scene) or csv (one row per shot, for a spreadsheet; with each prompt). Returns the text.", {
  filmId: z.string(),
  format: z.enum(['md', 'csv']).default('md'),
  prompts: z.boolean().optional().describe('Include each shot prompt (csv has them unless false)')
}, ({ filmId, format, prompts }) => ({ text: films.shotList(filmId, format, { prompts }) }))
tool('estimate_project_file', "What saving a film as one .ivproject file would hold, without saving it: about how big it is, the files that go in (chosen finals, the edit's media, sketches, faces, place pictures, music; takes and voices only when asked), the LoRAs and models it needs by name (never packed) and anything left out. Saving and opening a project file are done in the IV Studio window (Projects), so the person picks where it goes and what it carries.", {
  filmId: z.string(),
  previews: z.boolean().optional().describe('Also each shot\'s newest takes'),
  voices: z.boolean().optional().describe('Also its voices and spoken lines (a voice is someone\'s own)')
}, ({ filmId, previews, voices }) => estimatePack(filmId, { dataDir: DATA, films, edits }, { previews: !!previews, voices: !!voices }))
tool('edit_film_shot', `Change a shot (any of action, staging, camera, ends, characters, speaker, line, seconds, prompt, character, stage), add one after it (add: true, with the new shot's fields), remove it (remove: true) or move it within its scene (move: -1 or 1). stage is the staging board's plan: its exact screen-side words become staging and camera, and lineWarnings says when two people swap sides from the scene's previous staged shot. After changing what happens, write_film_shot_prompt rewrites its prompt. A change to action, staging, camera or stage marks an existing sketch sketchStale: filming starts without it until sketch_film_shots redraws it. ${LIVE_FILM}`, {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string().optional().describe('Omit with add to add at the end of the scene'),
  add: z.boolean().optional(),
  remove: z.boolean().optional(),
  move: z.number().int().min(-1).max(1).optional(),
  ...shotPatch
}, async ({ filmId, sceneId, shotId, ...patch }) => {
  const out = await films.editShot(filmId, sceneId, shotId || null, patch)
  if (!patch.stage || !shotId) return out
  const shots = films.get(filmId).scenes.find((s) => s.id === sceneId)?.shots || []
  const before = shots.slice(0, shots.findIndex((s) => s.id === shotId)).reverse().find((s) => s.stage)
  return { ...out, lineWarnings: lineCheck(before?.stage, patch.stage) }
})
tool('write_film_shot_prompt', 'Write (or rewrite) one shot\'s H3 prompt from its description with the writer chosen in Settings (the old prompt goes into the shot history).', { filmId: z.string(), sceneId: z.string(), shotId: z.string() }, async ({ filmId, sceneId, shotId }) => ({ prompt: await films.writeShotPrompt(filmId, sceneId, shotId) }))
tool('speak_film_line', 'Say a shot\'s line in its character\'s voice; the shot then lip-syncs to it when rendered, and its finish uses that sound. Each take is read back with Whisper and said again (up to 3 seeds) until every word is there; heard is what Whisper heard. again: a new take with fresh seeds, then film new takes to use it. The character needs a voice (Characters page).', { filmId: z.string(), shotId: z.string(), again: z.boolean().default(false) }, async ({ filmId, shotId, again }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  await films.speak(filmId, shotId, { again })
  const { sh } = films.find(films.get(filmId), shotId)
  return { file: sh.voiceLine.file, duration: sh.voiceLine.duration, heard: sh.voiceLine.heard ?? null }
})
tool('render_film_shot', 'Hunt previews for one shot (3 by default; an ordinary IV Studio shot, so it also shows in Shots). A shot with a storyboard sketch opens exactly on it (fromSketch: false films from the prompt alone). When its place has a picture (sketching draws one for every place without a photo), it films in Reference mode: the sketch is the first frame, the place picture keeps the room the same however the camera moves, and other cast characters on screen come from their face pictures (room: false uses Frames mode, the sketch alone). Every line is said before any shot renders; a shot with no line is told nobody speaks. A line its character has a voice for is said in that voice first, so the shot lip-syncs to it (voice: false skips that). Poll get_film or get_job; when its status is pick, show the person the takes and finish_film_shot the one they choose.', { filmId: z.string(), shotId: z.string(), previews: z.number().int().min(1).max(3).default(3), seed: z.number().int().optional(), voice: z.boolean().default(true), fromSketch: z.boolean().default(true).describe("Open on the shot's storyboard sketch when it has one"), room: z.boolean().default(true).describe("With a picture of the place, keep the room the same (Reference mode)"), previs: z.boolean().default(true).describe("A staged shot whose camera arcs films from its previs (<Video 1>); other moves film from the staging words") }, async ({ filmId, shotId, ...opts }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return films.render(filmId, shotId, opts)
})
tool('render_film_scene', 'Hunt previews for every shot in a scene (or, without sceneId, the whole film) that has a prompt and nothing rendered yet. Ask the person first: each shot is minutes of GPU time.', { filmId: z.string(), sceneId: z.string().optional(), previews: z.number().int().min(1).max(3).default(3), fromSketch: z.boolean().default(true), room: z.boolean().default(true), previs: z.boolean().default(true) }, async ({ filmId, sceneId, ...opts }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  const items = await films.renderScene(filmId, sceneId, opts)
  // the AMD crash guard (GitHub #94): one shot at a time here, so ComfyUI can be freed before each
  return films.heldBack ? { items, note: `The AMD crash guard is on, so one shot goes to ComfyUI at a time. ${films.heldBack} more shot${films.heldBack === 1 ? ' waits' : 's wait'}: call render_film_scene again when this one has finished.` } : { items }
})
tool('finish_film_shot', 'Finish take n of a shot\'s latest previews at 2 MP (with its spoken line as the sound when it has one).', { filmId: z.string(), shotId: z.string(), candidate: z.number().int().min(1).max(3), megapixels: z.number().min(0.5).max(4).default(2), upscale2x: z.boolean().default(false) }, ({ filmId, shotId, candidate, ...opts }) => films.finish(filmId, shotId, candidate, opts))
tool('make_animatic', `The storyboard as a film before anything is filmed: each sketch held for its shot's length with a slow push-in, the shot's spoken line where it has one, and the words on screen (a shot with no sketch shows its action on a dark card). A few seconds on this PC, free. voice: first say every line whose character has a voice (the voice engine, about 5-40 s a line). Returns the file, its length and how many shots have sketches and spoken lines; show it to the person before filming. ${LIVE_FILM}`, { filmId: z.string(), voice: z.boolean().default(false) }, ({ filmId, voice }) => films.animatic(filmId, { voice }))
tool('draw_film_face', `Draw a face for someone in the film no character preset plays (a made-up role, by the name the script uses), from their description in the cast when it has one. It is kept on their cast entry, and every sketch and shot of them uses it (their shots film in References mode with the face), so they look the same throughout. Sketching draws one for every such speaker without a face; again: a new face. Their existing sketches are marked to redraw. About 20 s on this PC. ${LIVE_FILM}`, { filmId: z.string(), role: z.string(), again: z.boolean().default(false) }, async ({ filmId, role, again }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return films.drawFace(filmId, role, { again })
})
tool('use_film_face', `Use the person's own picture (a file on this PC: concept art, a reference sheet) as the face of someone in the film no character preset plays, instead of a drawn one. Crop it to their face and hair first (prepare_media) when the picture shows more. It is kept on their cast entry like a drawn face, and every sketch and shot of them uses it. Their existing sketches are marked to redraw. ${LIVE_FILM}`, { filmId: z.string(), role: z.string(), file: z.string() }, ({ filmId, role, file }) => films.useFace(filmId, role, file))
tool('draw_place_angles', `Draw more views of a film's place from its photo with the QMA camera angles LoRA on Qwen Image 2.1's edit (both from Settings → Setup): quarter (a quarter turn), side (from the side) and wide (from further back). There is no true reverse: the LoRA's back view keeps facing the same way. Sketches and shots then pick the view that suits their camera: wide for wide or establishing shots, side for a staged camera turned well away or words like reverse or profile, quarter for a slight turn or over-the-shoulder. About 50 s a view on this PC, free. ${LIVE_FILM}`, { filmId: z.string(), locationId: z.string(), views: z.array(z.enum(['quarter', 'side', 'wide'])).optional() }, async ({ filmId, locationId, views }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return films.drawAngles(filmId, locationId, views ? { views } : {})
})
tool('use_film_recording', `Use a recording (any sound file: the person's own voice, an actor, a take from elsewhere) as a shot's line, so the shot lip-syncs to it and its finish uses it; 14 s at most. Whisper reads it back when voices are set up (heard); a shot with no line yet takes the words heard, into its prompt too. Film new takes to use it. ${LIVE_FILM}`, { filmId: z.string(), shotId: z.string(), file: z.string() }, ({ filmId, shotId, file }) => films.useRecording(filmId, shotId, file))
tool('build_rough_cut', `Put every shot of a film in script order on V1 of its edit (made the first time): the finished take, else the picked or first preview. Rebuilding replaces V1 only. Returns the edit id, how many shots went in, and which are missing; get_edit and export_edit take it from there. ${LIVE}`, { filmId: z.string() }, ({ filmId }) => films.roughCut(filmId))

// New footage from inside an edit: the same Extend, Fill/Bridge and Retake as the editor's right-click menu.
const editgen = new EditGen({ edits, studio: () => studio, localCopy: (f) => studio.localCopy(f, VIDEOS()) })
const genView = (editId) => editgen.advance(editId).then(() => ({ items: editgen.view(editId) }))
tool('generate_in_edit', `Make new footage on an edit's timeline with H3, the way the editor's right-click menu does. kind extend: carry clip on for seconds (5, 10 or 15) from its last frames (Continue a video); it is finished by itself and inserted after the clip. kind bridge: a new shot from clip's last frame to next's first frame (inserted between them, seconds long), or fill gap {track, from, to} (up to 15 s, over the gap); it makes 3 previews, then call pick_generation. kind retake: render from..to (timeline seconds inside clip) again, mode both (picture and sound), video (keep the performance) or audio (keep the picture); it replaces that stretch. Each takes GPU minutes; follow with list_generations every 20-30 s. The prompt is an H3 prompt ({char} for the character); write_prompt can write it. ${LIVE}`, {
  editId: z.string(),
  kind: z.enum(GEN_KINDS),
  prompt: z.string().min(1),
  clip: z.string().optional().describe('extend, retake, bridge: the clip id (get_edit)'),
  next: z.string().optional().describe('bridge: the clip right after it'),
  gap: z.object({ track: z.string(), from: z.number(), to: z.number() }).optional().describe('bridge: fill this gap instead'),
  seconds: z.number().optional().describe('extend: 5, 10 or 15; bridge between clips: its length (default 3)'),
  overlap: z.number().int().optional().describe('extend: how many of the clip\'s last frames Continue carries into the join, 5, 22 (default), 39 or 56. More keeps the motion smoother through the join; fewer lets the new part change more. At 15 s the overlap comes out of the new part.'),
  from: z.number().optional().describe('retake: start, timeline seconds'),
  to: z.number().optional().describe('retake: end, timeline seconds'),
  mode: z.enum(Object.keys(RETAKE_MODES)).optional(),
  character: z.string().default('none').describe('A character preset id, or none'),
  seed: z.number().int().optional()
}, async ({ editId, ...spec }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return editgen.start(editId, spec)
})
tool('list_generations', 'The new footage an edit is making (generate_in_edit), each moved on first: rendering (with step progress), pick (a bridge waiting for pick_generation, with its candidates), finishing, done (placedClip is the clip on the timeline), error or cancelled.', { editId: z.string() }, ({ editId }) => genView(editId))
tool('pick_generation', `Pick which of a bridge's previews to finish (candidate 1-3, from list_generations). It is finished at 2 MP and lands on the timeline. ${LIVE}`, { editId: z.string(), genId: z.string(), candidate: z.number().int().min(1).max(3) }, async ({ editId, genId, candidate }) => {
  await editgen.pick(editId, genId, candidate)
  return genView(editId)
})
tool('cancel_generation', 'Stop a generation (only ones you started, or the person asked you to) and remove its placeholder.', { editId: z.string(), genId: z.string() }, async ({ editId, genId }) => ({ removed: await editgen.cancel(editId, genId) }))

const reframes = new Reframes({ dataDir: DATA, studio: () => studio, edits, images: () => images })
tool('reframe', `Put a video or picture in a new frame shape (9:16, 1:1, 4:5 or 16:9) by drawing what lies beyond its edges instead of cropping: it is kept as it is in the middle and the bars are filled. Video: MiniMax H3's masked edit on this PC (the original picture and sound are held; up to 15 s; a few minutes for 5 s); about tells H3 what the shot shows. Picture: Qwen Image 2.1 with the outpaint LoRA, the original pasted back (about 30 s). zoom above 1 crops into it first, so less is drawn. Returns the file and how much of the frame was drawn (filled). Free, local; check the result before using it.`, {
  file: z.string(),
  shape: z.enum(['9:16', '1:1', '4:5', '16:9']).default('9:16'),
  about: z.string().default('').describe('What it shows, in a sentence'),
  zoom: z.number().min(1).max(2).default(1),
  seed: z.number().int().default(42)
}, async (args) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return /\.(png|jpe?g|webp|bmp)$/i.test(args.file) ? reframes.makePicture(args) : reframes.make(args)
})
const cutouts = new Cutouts({ dataDir: DATA, studio: () => studio, edits })
// ---------- Clip effects and Workflows -> Effects: Freefield's apps (freefield.js) on this PC's ComfyUI ----------
const clipfx = new FreefieldApps({ resourcesDir: resourcesDir(), dataDir: DATA, studio: () => studio })
tool('effects_list', `The video and photo effects IV Studio can run: ${offeredFx().map((k) => [k, CLIP_FX[k]]).map(([k, v]) => `${k} (${v.label.toLowerCase()}; takes a ${v.media})`).join(', ')}. Give fx to get one effect's inputs (ids, types, options with their values, limits, defaults) and whether this ComfyUI can run it (missing node packs or models).`, { fx: z.enum(offeredFx()).optional() }, async ({ fx }) => (fx ? { ...clipfx.meta(fx), status: await clipfx.status(fx) } : { items: offeredFx().map((k) => ({ fx: k, ...CLIP_FX[k] })), status: await clipfx.statusAll() }))
tool('run_effect', 'Run one effect on this PC (free, local; a few minutes) and wait for it. file: a video (dub, cleanplate, night, water, hdr, removebg, smooth) or a picture (effects, morph, transitions; transitions also takes last). values: the effect’s own inputs by id (effects_list fx=...), select inputs by their option value. Returns the result files (the first is the main video; a matte or a warp guide may follow). Put a result on an edit with add_media.', {
  fx: z.enum(offeredFx()),
  file: z.string().describe('Absolute path of the clip or picture'),
  last: z.string().optional().describe('transitions: absolute path of the last frame'),
  values: z.record(z.any()).optional(),
  camera: z.object({ hfov: z.number().min(0).max(120).optional(), vertical_shift: z.number().min(-1).max(1).optional(), depth_ratio: z.number().min(1).max(20).optional(), keep_source_aim: z.boolean().optional(), smooth_depth: z.boolean().optional() }).optional().describe('reshoot only: the camera warp settings. hfov 0 (the default) reads the lens from the clip.'),
  size: z.number().optional().describe('reshoot only: picture size in megapixels, 0.35 (default; fits 5 s in 64 GB of RAM) or 0.5 (sharper, needs much more memory)'),
  name: z.string().optional()
}, async ({ fx, file, last, values, camera, size, name }) => (readSettings(BASE).target === 'cloud' || (await voices.release()), clipfx.run({ fx, file, last, values: values || {}, camera: camera || null, size: size ?? null, name })))
tool('list_effect_runs', 'Effects run so far, newest first: effect, source, values, status and result files.', {}, () => ({ items: clipfx.runs() }))
tool('cut_out', `Cut out who or what you name from a picture or video (SAM 3.1 on this PC's ComfyUI, free): what stays is found in every frame and the rest turns see-through. Returns a PNG (pictures) or a WebM with a see-through background and the video's sound, plus coverage (how much of the frame stays). About 15 s for a picture and 30 s for a 5 s clip. Put it on a track above other footage (add_media, then edit_timeline); export_edit keeps it see-through. Use plain words ("person", "dog", "bird"): a fancier name ("bluebird") can catch someone else while the thing is off screen, and when it leaves the frame the track can jump to something nearby, so check the frames. Fails when nothing matching is found: try other words.`, {
  file: z.string().describe('A picture or video on this PC'),
  what: z.string().default('person').describe('Who or what stays: "person", "the woman", "the dog", "the red car"'),
  soften: z.number().min(0).max(6).default(1.2).describe('Edge softness in pixels')
}, async (args) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  return cutouts.make(args)
})
const reels = new Reels({ dataDir: DATA, edits })
tool('make_reel', `Make a reel: pictures (and video clips), in order, cut to a song's beat with a slow move on each picture (push in, drift, pull out), as a new edit with the song on A1 fading out at the end. The beat is found from the song itself (tempo and bar-aligned cuts; a song without a clear pulse is cut evenly). pace: calm (about 3 s a picture), normal (about 2 s) or fast (about 1 s), always a whole number of beats. format: 1080p, vertical or square. It ends with the pictures or the song (or length), whichever comes first; returns the edit id, its length, the BPM found, and how many pictures fit. Seconds on this PC, free; then get_edit, edit_timeline and export_edit. ${LIVE}`, {
  items: z.array(z.string()).min(1).describe('Picture or video files, in order'),
  song: z.string().describe('A sound file (a song from list_music has a file)'),
  pace: z.enum(['calm', 'normal', 'fast']).default('normal'),
  format: z.enum(['1080p', 'vertical', 'square']).default('1080p'),
  length: z.number().min(3).optional().describe('At most this many seconds'),
  name: z.string().default('Reel')
}, (args) => reels.make(args))
// Music video (musicvideo.js): a song cut into scenes on its bars, each an H3 shot on its own stretch of the song
const musicVideos = new MusicVideos({ dataDir: DATA, studio, edits })
// the music video as an agent needs it: the bar lines left out, each scene's jobs as id, status and takes
const mvOut = (v) => ({
  ...v,
  sceneJobs: undefined,
  jobs: undefined,
  song: { ...v.song, bars: `${v.song.bars?.length || 0} bars` },
  scenes: v.scenes.map((s, index) => ({
    index,
    id: s.id,
    start: s.start,
    end: s.end,
    seconds: s.seconds,
    part: s.part,
    prompt: s.prompt,
    cast: s.cast,
    sings: s.sings,
    refs: s.refs,
    media: s.media,
    previews: s.state.previews && { id: s.state.previews.id, status: s.state.previews.status, takes: (s.state.previews.outputs || []).filter((o) => o.kind === 'preview').map((o) => ({ candidate: o.candidate, path: o.path })) },
    finish: s.state.finish && { id: s.state.finish.id, status: s.state.finish.status },
    clip: s.state.clip?.path || null,
    finished: s.state.fresh,
    changed: s.state.changed
  }))
})
const mvWriter = (request) => {
  const s = readSettings(BASE)
  const chosen = s.promptEngine === 'contextir' && !process.env.COMFY_ORG_API_KEY ? 'local' : s.promptEngine || 'local'
  const w = writerOf({ ...s, promptEngine: chosen })
  return studio.writePrompt(request, { engine: w.engine, apiKey: process.env.COMFY_ORG_API_KEY || null, model: w.model })
}
const castShape = z.array(z.object({ character: z.string().describe('A character id from list_characters'), part: z.string().optional().describe('Their part: lead singer, drums, dancer...'), singer: z.boolean().optional().describe('The one who sings (one at most)') })).max(MV_CAST)
tool('list_music_videos', 'The music videos (Workflows → Music video): id, name, song, length and scene count.', {}, () => musicVideos.list())
tool('create_music_video', "Start a music video from a song: IV Studio reads its beat, bars and parts and plans scenes of 2 to 15 s on its bar lines, covering the whole song. Then: set the cast and idea (set_music_video), write the scenes' prompts (write_music_video_prompts, or set them yourself), hunt takes (render_music_video), finish the picked take of each scene (finish_music_video_scene), and put it together (assemble_music_video). Each scene sings or plays along to its own stretch of the song (the song is its voice line), so the singer's mouth follows the words; everyone else's mouth stays closed. Renders run on this PC's ComfyUI, free.", {
  song: z.string().describe('A sound file on this PC (a song from list_music has a file)'),
  name: z.string().optional(),
  idea: z.string().optional().describe('A sentence or two about the whole video; the writer uses it for every scene'),
  aspect: z.enum(MV_ASPECTS).default('16:9'),
  cast: castShape.optional()
}, async ({ song, name, idea = '', aspect, cast = [] }) => mvOut(musicVideos.view((await musicVideos.create({ song, name, idea, aspect, cast })).id)))
tool('get_music_video', 'A music video with its song map and every scene: its time span, part, prompt, who is in it, whether it sings, its takes and whether it is finished (finished: false and changed: true means it was edited since it was rendered).', { id: z.string() }, async ({ id }) => mvOut(await musicVideos.refresh(id)))
tool('set_music_video', `Change a music video. Any of: name, idea, aspect, cast (up to ${MV_CAST}: who, their part, one singer); addRefs: references to add (up to ${MV_REFS}: a picture of a person, product, place or thing, with a name and a few words; H3 keeps its look, a product its label); updateRefs, removeRefs (ref ids); scene: { index, prompt, cast (cast indexes in it; null = everyone), sings, refs (ref ids in it, up to ${MV_SCENE_REFS}; they go to H3 as reference pictures and the prompt may name them as @handle), pictures (a first-frame picture; it can't be combined with refs) }; cut: { op split|merge|move, index, steps } (split scene index on the bar nearest its middle, merge it with the next, or move the cut after it by steps bars, negative = earlier); replan: true reads the song again and plans every scene from scratch (prompts and renders of the current scenes are dropped from the plan). Scenes always cover the whole song, 2 to 15 s each.`, {
  id: z.string(),
  name: z.string().optional(),
  idea: z.string().optional(),
  aspect: z.enum(MV_ASPECTS).optional(),
  cast: castShape.optional(),
  addRefs: z.array(z.object({ picture: z.string().describe('A picture file on this PC'), name: z.string().optional(), kind: z.enum(MV_REF_KINDS).default('thing'), description: z.string().optional() })).max(MV_REFS).optional(),
  updateRefs: z.array(z.object({ id: z.string(), name: z.string().optional(), kind: z.enum(MV_REF_KINDS).optional(), description: z.string().optional() })).optional(),
  removeRefs: z.array(z.string()).optional(),
  scene: z.object({ index: z.number().int().min(0), prompt: z.string().optional(), cast: z.array(z.number().int().min(0)).nullable().optional(), sings: z.boolean().optional(), refs: z.array(z.string()).max(MV_SCENE_REFS).optional(), pictures: z.array(z.string()).max(1).optional() }).optional(),
  cut: z.object({ op: z.enum(['split', 'merge', 'move']), index: z.number().int().min(0), steps: z.number().int().optional() }).optional(),
  replan: z.boolean().optional()
}, async ({ id, scene, cut, replan, addRefs, updateRefs, removeRefs, ...patch }) => {
  if (replan) await musicVideos.map(id, { replan: true })
  for (const r of addRefs || []) musicVideos.addRef(id, r)
  for (const { id: refId, ...r } of updateRefs || []) musicVideos.updateRef(id, refId, r)
  for (const refId of removeRefs || []) musicVideos.removeRef(id, refId)
  if (Object.keys(patch).length) musicVideos.save(id, patch)
  if (cut) musicVideos.edit(id, cut)
  if (scene) {
    const { index, pictures, ...fields } = scene
    musicVideos.edit(id, { op: 'set', index, ...fields, ...(pictures ? { media: pictures.map((file) => ({ kind: 'picture', file })) } : {}) })
  }
  return mvOut(musicVideos.view(id))
})
tool('write_music_video_prompts', "Write the H3 prompts of a music video's scenes with the writer chosen in Settings → Prompt writer: each from a brief of the video's idea, the scene's place in the song, who is in it and who sings. By default every scene without a prompt; scenes: indexes to (re)write; overwrite: rewrite every scene.", {
  id: z.string(),
  scenes: z.array(z.number().int().min(0)).optional(),
  overwrite: z.boolean().default(false)
}, async ({ id, scenes, overwrite }) => {
  const r = await musicVideos.writePrompts(id, { only: scenes || null, overwrite }, mvWriter)
  return { written: r.written, video: mvOut(r.video) }
})
tool('render_music_video', "Hunt takes for a music video's scenes on this PC's ComfyUI (free): each scene with its prompt, its lead character (the singer when they sing in it), the others in it as references, and its stretch of the song as the voice line. scenes: indexes (default: every scene with a prompt that isn't finished). One scene returns its job (poll get_job); several return the jobs started. Then finish_music_video_scene with the take you pick.", {
  id: z.string(),
  scenes: z.array(z.number().int().min(0)).optional(),
  seed: z.number().int().optional(),
  speed: z.string().optional().describe('A speed preset (get_speeds)')
}, async ({ id, scenes, ...opts }) => {
  if (scenes?.length === 1) return musicVideos.hunt(id, scenes[0], opts)
  return musicVideos.huntAll(id, { only: scenes || null, ...opts })
})
tool('finish_music_video_scene', "Finish a music video scene's picked take (candidate 1-3 from its previews), keeping its stretch of the song as the sound. Returns the job; poll get_job.", {
  id: z.string(),
  scene: z.number().int().min(0),
  candidate: z.number().int().min(1).default(1),
  speed: z.string().optional()
}, ({ id, scene, candidate, speed }) => musicVideos.finish(id, scene, { candidate, speed }))
tool('assemble_music_video', 'Put a music video together as a new edit: the finished scenes on V1 at their place in the song (their own sound muted), the song on A1. Scenes not finished are left as gaps and listed in missing. Export it with export_edit.', {
  id: z.string(),
  name: z.string().optional()
}, ({ id, name }) => musicVideos.assemble(id, { name }))
// Keyframes (keyframes.js): pictures in order become one video moving from each to the next
const keyframes = new Keyframes({ dataDir: DATA, studio, edits })
const kfOut = (v) => ({
  ...v,
  jobs: undefined,
  jobLog: undefined,
  moveSet: undefined,
  moves: v.moves.map((m) => ({
    index: m.index,
    key: m.key,
    from: m.from.id,
    to: m.to.id,
    seconds: m.seconds,
    line: m.line,
    loopBack: m.loopBack,
    ...(m.state ? { previews: m.state.previews && { id: m.state.previews.id, status: m.state.previews.status, takes: (m.state.previews.outputs || []).filter((o) => o.kind === 'preview').map((o) => ({ candidate: o.candidate, path: o.path })) }, finish: m.state.finish && { id: m.state.finish.id, status: m.state.finish.status }, clip: m.state.clip?.path || null, finished: m.state.fresh, changed: m.state.changed, ready: m.state.ready } : {})
  })),
  take: v.take && { seconds: v.take.seconds, positions: v.take.positions, previews: v.take.state.previews && { id: v.take.state.previews.id, status: v.take.state.previews.status, takes: (v.take.state.previews.outputs || []).filter((o) => o.kind === 'preview').map((o) => ({ candidate: o.candidate, path: o.path })) }, finish: v.take.state.finish && { id: v.take.state.finish.id, status: v.take.state.finish.status }, clip: v.take.state.clip?.path || null, finished: v.take.state.fresh, changed: v.take.state.changed }
})
tool('list_keyframes', 'The keyframes videos (Workflows → Keyframes): id, name, how many pictures, whether it loops.', {}, () => keyframes.list())
tool('create_keyframes', `Make one video from pictures in order: it moves from each picture to the next, and with loop back to the first. How it renders (join): onetake (up to ${KEYFRAME_MAX} pictures in one H3 shot of up to 15 s, no joins), carried (a chain: each move continues the one before and ends on its picture, so the motion carries across), plain (each move its own shot, joined in Edit), or auto (one take when it fits, else carried). Then render_keyframes (hunt), finish_keyframes (finish the picked take), and assemble_keyframes. Renders run on this PC's ComfyUI, free.`, {
  pictures: z.array(z.string()).min(2).describe('Picture files on this PC, in order'),
  name: z.string().optional(),
  idea: z.string().optional().describe('A sentence or two for the whole video: the setting, the motion, the camera'),
  join: z.enum(KF_JOINS).default('auto'),
  loop: z.boolean().default(false),
  pace: z.number().min(2).max(15).default(4).describe('Seconds each move takes, unless a move sets its own'),
  aspect: z.enum(KF_ASPECTS).default('16:9'),
  song: z.string().optional().describe('A sound file to play over it (its moves\' own sound is muted)')
}, ({ song, ...args }) => {
  const k = keyframes.create({ ...args, ...(song ? { song: { file: song } } : {}) })
  return keyframes.refresh(k.id).then(kfOut)
})
tool('get_keyframes', 'A keyframes video: its pictures, how it renders (mode), each move (or the one take) with its takes and whether it is finished, and the total length.', { id: z.string() }, async ({ id }) => kfOut(await keyframes.refresh(id)))
tool('set_keyframes', 'Change a keyframes video. Any of: name, idea, join, loop, pace, aspect, sound (song, h3 = their own sound, silent), song (a sound file, or "" for none); addPictures (files), removePictures (picture ids), order (every picture id in the new order); move: { key (from get_keyframes), seconds, line }.', {
  id: z.string(),
  name: z.string().optional(),
  idea: z.string().optional(),
  join: z.enum(KF_JOINS).optional(),
  loop: z.boolean().optional(),
  pace: z.number().min(2).max(15).optional(),
  aspect: z.enum(KF_ASPECTS).optional(),
  sound: z.enum(KF_SOUNDS).optional(),
  song: z.string().optional(),
  addPictures: z.array(z.string()).optional(),
  removePictures: z.array(z.string()).optional(),
  order: z.array(z.string()).optional(),
  move: z.object({ key: z.string(), seconds: z.number().min(2).max(15).nullable().optional(), line: z.string().optional() }).optional()
}, async ({ id, song, addPictures, removePictures, order, ...patch }) => {
  if (addPictures?.length) keyframes.addPictures(id, addPictures)
  for (const p of removePictures || []) keyframes.removePicture(id, p)
  if (order) keyframes.reorder(id, order)
  if (song !== undefined) keyframes.setSong(id, song ? { file: song } : null)
  if (Object.keys(patch).length) keyframes.save(id, patch)
  return kfOut(await keyframes.refresh(id))
})
tool('render_keyframes', 'Hunt takes on this PC (free). move: the move to hunt (ignored for a one take). all: true hunts everything that can start now (a carried chain only its next move, since each continues the one before). Returns the job, or the jobs started.', {
  id: z.string(),
  move: z.number().int().min(0).default(0),
  all: z.boolean().default(false),
  seed: z.number().int().optional(),
  speed: z.string().optional()
}, ({ id, move, all, ...opts }) => (all ? keyframes.huntAll(id, opts) : keyframes.hunt(id, move, opts)))
tool('finish_keyframes', 'Finish the picked take (candidate 1-3) of a move, or of the one take. A carried chain finishes each move at its own size so the next can continue from it. Returns the job; poll get_job.', {
  id: z.string(),
  move: z.number().int().min(0).default(0),
  candidate: z.number().int().min(1).default(1),
  speed: z.string().optional()
}, ({ id, move, candidate, speed }) => keyframes.finish(id, move, { candidate, speed }))
tool('assemble_keyframes', 'Put a finished keyframes video in a new edit: the video on V1, and the song on A1 if it has one. Export it with export_edit.', { id: z.string(), name: z.string().optional() }, ({ id, name }) => keyframes.assemble(id, { name }))
// Animal Cam (animalcam.js): animal videos that look filmed on a phone, as the window's seven-step wizard
const animalCams = new AnimalCams({ dataDir: DATA, studio, edits, images: () => images, ask: async (req) => askWriter(writerNow(), { ...req, cpu: await busy() }) })
const acOut = (v) => ({
  ...v,
  jobLog: undefined,
  take: undefined,
  state: { previews: v.state.previews && { id: v.state.previews.id, status: v.state.previews.status, takes: (v.state.previews.outputs || []).filter((o) => o.kind === 'preview').map((o) => ({ candidate: o.candidate, path: o.path })) }, finish: v.state.finish && { id: v.state.finish.id, status: v.state.finish.status }, clip: v.state.clip?.path || null, finished: v.state.fresh, changed: v.state.changed },
  check: { misses: v.check.misses, items: v.check.items.map((x) => ({ key: x.key, label: x.label, ok: x.ok, step: AC_STEPS[x.step], why: x.why || undefined })) }
})
const acParts = {
  name: z.string().optional(),
  genre: z.enum(Object.keys(GENRES)).optional().describe(`Sets defaults for the place, light and sound where they're empty: ${Object.entries(GENRES).map(([k, g]) => `${k} (${g.label})`).join(', ')}`),
  idea: z.string().optional(),
  seconds: z.union([z.literal(5), z.literal(10), z.literal(15)]).optional(),
  animal: z.object({ name: z.string().optional(), species: z.enum(Object.keys(SPECIES)).optional(), characterId: z.string().nullable().optional().describe('A character to use: its H3 LoRA, or its picture'), describe: z.string().optional().describe('The animal in words, for a sheet made without a photo'), outfit: z.array(z.string()).optional().describe('Everything it wears, one item each'), cm: z.number().nullable().optional().describe('Real size: shoulder height in cm (standing height for a bird)'), state: z.enum(Object.keys(STATES)).optional() }).optional(),
  filmer: z.object({ distance: z.enum(Object.keys(DISTANCES)).optional(), side: z.string().optional().describe('Where the filmer stands, like "on the machine’s right side"'), facing: z.string().optional().describe('Which way the animal faces: frame left or frame right'), move: z.enum(Object.keys(MOVES)).optional(), trigger: z.string().optional().describe('What in the scene causes the special move'), at: z.number().nullable().optional() }).optional(),
  scene: z.object({ place: z.string().optional(), floor: z.string().optional(), light: z.string().optional(), time: z.string().optional(), anchor: z.string().optional().describe('The size anchor: the animal against something in the shot'), extras: z.array(z.object({ who: z.string(), task: z.string().describe('One task, no "and"'), thing: z.string() })).max(AC_EXTRAS).optional(), bystander: z.string().optional().describe('Someone in frame who doesn’t care'), reactor: z.string().optional(), reactAt: z.number().nullable().optional() }).optional(),
  action: z.object({ what: z.string().optional(), equipment: z.string().optional(), paws: z.string().optional(), object: z.string().optional().describe('What the object does back'), load: z.enum(Object.keys(LOADS)).optional() }).optional(),
  beats: z.object(Object.fromEntries(Object.keys(BEATS).map((k) => [k, z.string().optional()]))).optional().describe('The timed beats (get_animal_cam gives their times). Write what is seen and heard, positively: H3 shows every noun'),
  sound: z.object({ hook: z.string().optional(), hookAt: z.number().optional(), room: z.string().optional(), animal: z.string().optional().describe('Its one sound with kind and pitch, like "a short low strained meow"'), animalAt: z.number().nullable().optional(), random: z.string().optional(), randomAt: z.number().nullable().optional(), more: z.array(z.string()).optional(), breathing: z.boolean().optional() }).optional(),
  phone: z.boolean().optional().describe('Make the edit from a phone-style 1080x1920 file (default on)')
}
tool('list_animal_cams', 'The Animal Cam clips (Workflows → Animal Cam): animal videos that look filmed on a phone.', {}, () => animalCams.list())
tool('create_animal_cam', 'Start an Animal Cam clip: an animal video that looks like ordinary phone footage, rendered by H3 on this PC (free), vertical 9:16, 5, 10 or 15 s. Then set_animal_cam (or make_animal_sheet and draft_animal_beats), check_animal_cam, render_animal_cam, finish_animal_cam and assemble_animal_cam. The animal needs a reference sheet (sheet: a picture file) or a character.', { ...acParts, sheet: z.string().optional().describe('A reference sheet picture of the animal'), photo: z.string().optional().describe('A photo of the animal, to make a sheet from') }, async ({ sheet, photo, ...args }) => {
  const c = animalCams.create(args)
  animalCams.save(c.id, args)
  if (photo) animalCams.setPhoto(c.id, photo)
  if (sheet) animalCams.setSheet(c.id, sheet)
  return acOut(await animalCams.refresh(c.id))
})
tool('get_animal_cam', 'An Animal Cam clip: every step, the beat times on H3’s real length, the checklist, its takes and whether it is finished.', { id: z.string() }, async ({ id }) => acOut(await animalCams.refresh(id)))
tool('set_animal_cam', 'Change an Animal Cam clip: any part (animal, filmer, scene, action, beats, sound) is merged into what is there. sheet / photo: a picture file ("" takes it off).', { id: z.string(), ...acParts, sheet: z.string().optional(), photo: z.string().optional() }, async ({ id, sheet, photo, ...patch }) => {
  if (Object.keys(patch).length) animalCams.save(id, patch)
  if (photo !== undefined) animalCams.setPhoto(id, photo || null)
  if (sheet !== undefined) animalCams.setSheet(id, sheet || null)
  return acOut(await animalCams.refresh(id))
})
tool('make_animal_sheet', 'Make reference sheets of the animal with a picture model: an edit of its photo, or from its description. model: a checkpoint from list_image_models that can edit (or ChatGPT Images). Poll get_animal_cam: the pictures appear under sheets; pick one with set_animal_cam sheet.', { id: z.string(), model: z.string(), count: z.number().int().min(1).max(4).default(2) }, async ({ id, model, count }) => (await animalCams.makeSheet(id, { model, count }), acOut(await animalCams.refresh(id))))
tool('draft_animal_beats', 'The prompt writer (Settings) drafts the timed beats, a hook sound and the animal’s sound from the other steps. overwrite: replace beats already written.', { id: z.string(), overwrite: z.boolean().default(false) }, async ({ id, overwrite }) => (await animalCams.draftBeats(id, { overwrite }), acOut(await animalCams.refresh(id))))
tool('check_animal_cam', 'The checklist for an Animal Cam clip, with what to change for each miss, and the H3 prompt it would render.', { id: z.string() }, ({ id }) => animalCams.check(id))
tool('render_animal_cam', 'Hunt takes on this PC (free). A checklist miss stops it unless anyway is true. Returns the job; poll get_job.', { id: z.string(), anyway: z.boolean().default(false), seed: z.number().int().optional(), speed: z.string().optional() }, ({ id, ...opts }) => animalCams.hunt(id, opts))
tool('finish_animal_cam', 'Finish the picked take (candidate 1-3). Returns the job; poll get_job.', { id: z.string(), candidate: z.number().int().min(1).default(1), speed: z.string().optional() }, ({ id, candidate, speed }) => animalCams.finish(id, { candidate, speed }))
tool('assemble_animal_cam', 'Put the finished clip in a new vertical edit (as a phone-style 1080x1920 file unless phone is off). Export it with export_edit.', { id: z.string(), name: z.string().optional() }, ({ id, name }) => animalCams.assemble(id, { name }))
tool('export_edit', `Render the whole edit to one MP4 (H.264 + AAC) in Videos\\IV Studio\\Edits, or outDir. Returns at once; follow with get_edit_export. The export runs inside this MCP server, so it stops if the server stops.`, {
  editId: z.string(),
  outDir: z.string().optional()
}, ({ editId, outDir }) => {
  if (exporting.get(editId)?.state === 'running') throw new Error('This edit is already exporting.')
  const e = edits.get(editId)
  if (!e.clips.length) throw new Error('The timeline is empty.')
  const st = { state: 'running', progress: 0, file: null, error: null, startedAt: new Date().toISOString(), seconds: +editLength(e).toFixed(2) }
  exporting.set(editId, st)
  edits
    .export(editId, outDir || path.join(VIDEOS(), 'Edits'), (p) => (st.progress = +p.toFixed(3)))
    .then(async (f) => (await cleanExport(f), Object.assign(st, { state: 'done', progress: 1, file: f })))
    .catch((err) => Object.assign(st, { state: /cancel/i.test(err.message) ? 'cancelled' : 'failed', error: err.message }))
  return st
})
tool('export_edit_for_editors', "Hand an edit to a real editor: writes the timeline as FCP 7 XML (Premiere Pro and DaVinci Resolve import it), FCPXML 1.10 (Resolve, Final Cut Pro) and a CMX3600 EDL of V1, with every file it uses copied into a Media folder beside them and the folder zipped to send (zip false to skip). Carries every track, clip timing and trims, pictures, clip volume, hidden, muted and locked tracks, markers, and titles (as markers, and as text in the FCPXML). Fades and title styling don't carry over. Into Videos\IV Studio\Edits, or outDir.", { editId: z.string(), outDir: z.string().optional(), zip: z.boolean().optional() }, ({ editId, outDir, zip }) =>
  exportInterchange(edits.get(editId), outDir || path.join(VIDEOS(), 'Edits'), { zip: zip !== false, clean: cleanExport })
)
tool('get_edit_export', 'Progress of an export started with export_edit (state running, done, failed or cancelled; file when done).', { editId: z.string() }, ({ editId }) => {
  const st = exporting.get(editId)
  if (!st) throw new Error('No export started for this edit from this MCP server. Past exports are in get_edit.')
  return st
})
tool('cancel_edit_export', 'Stop an export started with export_edit.', { editId: z.string() }, ({ editId }) => ({ cancelled: edits.cancelExport(editId) }))

// ---------- character training ----------
// ---------- Shinobi: the agent-driven editor (OpenKatana engine) ----------
const shinobi = new Shinobi({ dataDir: DATA, resourcesDir: resourcesDir(), ffmpegDir: path.dirname(edits.ffmpeg) })
// soft mouth (softmouth.js): a reference video's mouths blurred, for shots with no spoken line
const softMouth = new SoftMouth({ dataDir: DATA, ffmpeg: edits.ffmpeg, shinobi: () => shinobi, resourcesDir: resourcesDir() })
studio.softMouth = (file) => softMouth.make(file)
tool('soften_mouth', "A copy of a video with every person's mouth and jaw blurred (InsightFace's face detector finds them each frame), so when it's a References-mode <Video N> the new face doesn't mouth the words spoken in it. Use only for shots with no spoken line. generate_previews does it by itself for media marked softMouth. Needs Shinobi's Python and the face models; without them it says what to set up.", { file: z.string() }, ({ file }) => softMouth.make(file))
// Pictures a Shinobi tool made (preview frames, contact sheets), as small JPEGs for the agent to look at.
async function picturesOf(result, max = 4) {
  const paths = []
  const walk = (v) => {
    if (paths.length >= max) return
    if (typeof v === 'string' && /\.(png|jpe?g)$/i.test(v) && fs.existsSync(v)) paths.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(result)
  const out = []
  for (const p of paths) {
    const jpg = path.join(os.tmpdir(), `shinobi-${path.basename(p)}-${Date.now()}.jpg`)
    await new Promise((res) => spawn(edits.ffmpeg, ['-v', 'error', '-y', '-i', p, '-vf', 'scale=768:-2', '-q:v', '4', jpg], { windowsHide: true }).on('close', res))
    if (fs.existsSync(jpg)) out.push({ type: 'image', data: fs.readFileSync(jpg).toString('base64'), mimeType: 'image/jpeg' }), fs.rmSync(jpg, { force: true })
  }
  return out
}
tool('shinobi_status', "Is Shinobi (IV Studio's agent-driven editor) set up on this PC, which browser it renders with, and its projects folder.", {}, () => ({ ...shinobi.status(), projects: shinobi.status().installed ? shinobi.projects() : [] }))
tool('shinobi_setup', "Install Shinobi's engine into IV Studio's folder (about 440 MB, under a minute; nothing else on the PC changes). Ask the person first.", {}, () => shinobi.install())
tool('shinobi_tools', 'Every Shinobi tool with its parameters: media inspection, timeline authoring, beat analysis, captions, effects, 3D, rendering and review. Call them with the shinobi tool. Start with read_guide (agent, timeline, effects).', {}, () => shinobi.tools())
server.registerTool('shinobi', {
  description: "Call one Shinobi tool (see shinobi_tools) with its arguments. Projects live in IV Studio's Shinobi workspace and show on the Shinobi page. Typical flow: create_project, import_media (any IV Studio render path or file), preview_source, save_timeline (with the revision from get_project), preview_timeline, start_render, get_render. Preview pictures come back as images. Never call paid or hosted model tools without the person's OK.",
  inputSchema: { tool: z.string(), arguments: z.record(z.any()).default({}) }
}, async ({ tool: name, arguments: args }) => {
  try {
    const result = await shinobi.call(name, args)
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }, ...(await picturesOf(result))] }
  } catch (err) {
    return fail(err)
  }
})
tool('shinobi_project', "A Shinobi project as IV Studio sees it: media with file paths, the saved edit's length and shape, renders with their video files, and the person's brief.", { projectId: z.string() }, ({ projectId }) => {
  const p = shinobi.project(projectId)
  const brief = path.join(p.dir, 'iv-brief.md')
  return { ...p, brief: fs.existsSync(brief) ? fs.readFileSync(brief, 'utf8') : '' }
})

const trainings = new Trainings({ dataDir: DATA, resourcesDir: resourcesDir(), studio, ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe, shinobi })
// A training with each render's state; pictures and clips as file paths/URLs rather than the raw jobs.
async function trainingView(id) {
  const t = await trainings.refresh(id)
  const out = (jobId, kind) => {
    const j = t.jobs[jobId]
    const o = j?.outputs?.find((x) => x.kind === kind)
    return { jobId, status: j?.status, ...(o && { path: o.path, url: o.url }), ...(j?.error && { error: j.error }) }
  }
  return {
    id: t.id,
    name: t.name,
    trigger: t.trigger,
    who: t.who,
    faceText: t.faceText,
    consent: t.consent,
    face: t.face,
    faceCandidates: t.faceCandidates.map((c, i) => ({ index: i, seed: c.seed, ...out(c.jobId, 'image') })),
    stills: t.stills.map((s) => ({ id: s.id, source: s.source, caption: s.caption, pick: s.pick, inSet: !!s.file, candidates: s.candidates.map((c, i) => ({ index: i, ...out(c.jobId, 'image') })) })),
    clips: t.clips.map((c) => ({ id: c.id, source: c.source, caption: c.caption, keep: c.keep, file: c.file?.path || null, ...(c.jobId && { render: out(c.jobId, 'preview') }) })),
    voice: t.voice?.path || null,
    estimate: t.estimate,
    train: t.train,
    checkpoints: t.checkpoints,
    tests: t.tests.map((x) => ({ epoch: x.epoch, ...out(x.jobId, 'preview') })),
    characterId: t.characterId
  }
}
const firstOutput = async (id, jobId, kind) => {
  const t = await trainings.refresh(id)
  const o = t.jobs[jobId]?.outputs?.find((x) => x.kind === kind)
  if (!o) throw new Error('That render has not finished yet; check get_character_training.')
  return { path: o.path, url: o.url, filename: o.filename }
}
const TRAIN_HOW = 'Steps: create_character_training -> design_faces -> pick_face -> design_scenes -> pick_still (each scene) -> make_training_clips -> estimate_training -> start_training (paid, ask first) -> get_character_training until done -> test_checkpoints -> score_checkpoints -> adopt_checkpoint. Look at the pictures by reading their files, and clips with grab_frame.'
tool('list_character_trainings', `Characters being designed or trained (the Characters page). ${TRAIN_HOW}`, {}, () => trainings.list())
tool('get_character_training', 'A character training: face candidates, scene stills, clips (with render status and files), the cost estimate, training progress, checkpoints and tests.', { trainingId: z.string() }, ({ trainingId }) => trainingView(trainingId))
tool('create_character_training', `Start designing a new invented character. ${TRAIN_HOW}`, {
  name: z.string().min(1),
  who: z.string().default('a woman in her thirties').describe('Kind of person, e.g. "a man in his fifties" (no face details here)'),
  kind: z.enum(['character', 'style']).default('character').describe('style: a style LoRA from the person\'s own pictures (add_training_files, then start_training); no face or clips steps')
}, (args) => trainingView(trainings.create(args).id))
tool('update_character_training', 'Change the name, trigger word (3-12 letters/numbers, made up), who, face description, consent (true only if the person confirmed their pictures/clips are of an invented person or someone who agreed), or the voice sample path.', {
  trainingId: z.string(),
  name: z.string().optional(),
  trigger: z.string().optional(),
  who: z.string().optional(),
  faceText: z.string().optional(),
  consent: z.boolean().optional(),
  voice: z.string().nullable().optional().describe('Absolute path to a clean recording of the designed voice, or null')
}, ({ trainingId, voice, ...patch }) => trainingView(trainings.save(trainingId, { ...patch, ...(voice !== undefined && { voice: voice ? { path: voice } : null }) }).id))
tool('design_faces', 'Render four face candidates on this PC (Z-Image Turbo, a few seconds each) from the face description: age, face shape, eyes, skin, hair.', { trainingId: z.string(), faceText: z.string().optional() }, ({ trainingId, faceText }) => trainings.designFaces(trainingId, { faceText }).then(() => trainingView(trainingId)))
tool('pick_face', 'Choose one face candidate (by index from get_character_training) once it has rendered.', { trainingId: z.string(), index: z.number().int().min(0) }, async ({ trainingId, index }) => {
  const c = trainings.get(trainingId).faceCandidates[index]
  if (!c) throw new Error('No face candidate with that index.')
  trainings.pickFace(trainingId, { jobId: c.jobId, file: await firstOutput(trainingId, c.jobId, 'image') })
  return trainingView(trainingId)
})
tool('design_scenes', 'Render the picked face in eight scenes (four candidates each), for the training stills. Pick the closest to the face in each; weak stills teach the LoRA a blend.', { trainingId: z.string() }, ({ trainingId }) => trainings.designScenes(trainingId).then(() => trainingView(trainingId)))
tool('pick_still', 'Keep one candidate of a scene in the training set (index), or leave the scene out (null). reroll: two more candidates instead.', {
  trainingId: z.string(),
  stillId: z.string(),
  index: z.number().int().min(0).nullable().optional(),
  reroll: z.boolean().optional()
}, async ({ trainingId, stillId, index, reroll }) => {
  if (reroll) await trainings.rerollStill(trainingId, stillId)
  else {
    const s = trainings.get(trainingId).stills.find((x) => x.id === stillId)
    if (!s) throw new Error('No still with that id.')
    trainings.pickStill(trainingId, stillId, index == null ? { pick: null } : { pick: index, file: await firstOutput(trainingId, s.candidates[index]?.jobId, 'image') })
  }
  return trainingView(trainingId)
})
tool('make_training_clips', 'Render talking clips (H3 reference-to-video from the picked face, one kept still and the voice sample, about 1.5 minutes each on this PC). lines: replace the default lines, one per clip. redo: clip ids to render again instead (new seed), for clips where the face drifts.', {
  trainingId: z.string(),
  lines: z.array(z.string()).max(TALKS.length).optional(),
  redo: z.array(z.string()).optional()
}, ({ trainingId, lines, redo }) => (redo?.length ? trainings.remakeClips(trainingId, redo) : trainings.makeClips(trainingId, { talks: lines ? lines.map((line, k) => ({ ...TALKS[k], line })) : TALKS })).then(() => trainingView(trainingId)))
tool('set_training_item', 'Edit a still or clip caption (trigger first, then clothes, place, action, framing, any line; never the face or voice), keep or drop a clip, or remove an uploaded item.', {
  trainingId: z.string(),
  kind: z.enum(['still', 'clip']),
  itemId: z.string(),
  caption: z.string().optional(),
  keep: z.boolean().optional(),
  remove: z.boolean().optional()
}, ({ trainingId, kind, itemId, caption, keep, remove }) => {
  if (remove) trainings.removeItem(trainingId, kind, itemId)
  if (caption !== undefined) trainings.setCaption(trainingId, kind, itemId, caption)
  if (keep !== undefined && kind === 'clip') trainings.keepClip(trainingId, itemId, keep)
  return trainingView(trainingId)
})
tool('add_training_files', "Add the person's own pictures or clips (needs consent: true first). Long clips are cut into 5 s pieces on the H3 frame grid when the set is built.", {
  trainingId: z.string(),
  kind: z.enum(['still', 'clip']),
  files: z.array(z.string()).min(1),
  caption: z.string().default('').describe('Clothes, place, framing; never the face')
}, ({ trainingId, kind, files, caption }) => trainingView((kind === 'still' ? trainings.addStills(trainingId, files, caption) : trainings.addClips(trainingId, files, caption)).id))
tool('estimate_training', 'Steps, minutes and dollars of a training run (Modal, RunPod or this PC by options.where), before starting it, for the given recipe (options) or for Train more (more). Also returns each preset\'s minutes and dollars, the rank and about how many checkpoints it saves, and capped (true when the budget will stop it early).', {
  trainingId: z.string(),
  gpu: z.string().optional().describe('Modal: B200, H200, H100. RunPod: its GPU name (e.g. NVIDIA L40S). This PC: leave out'),
  epochs: z.number().int().min(10).max(200).optional().describe("Leave out for the preset's own"),
  options: z
    .object({
      where: z.enum(['modal', 'runpod', 'local']).optional().describe("modal or runpod: the person's own account, billed. local: this PC, free (the trainer installed, the H3 files in ComfyUI). RunPod training starts only from the app window, which holds the key"),
      precision: z.enum(['auto', 'int8']).optional().describe("The trainer's base: auto (fits the card; may use 4-bit on 24 GB) or int8 (accurate, the cloud's)"),
      preset: z.enum(['quick', 'standard', 'thorough']).optional().describe('quick: rank 8, short (the Fast recipe). standard: what Tess and Theo used. thorough: half as long again'),
      learn: z.enum(['look', 'look_voice']).optional().describe('look: stills only (no clips, cheaper). look_voice: stills and talking clips (the voice too)'),
      detail: z.enum(['normal', 'fine']).optional().describe('fine: about 0.5 MP instead of 0.25 MP, for small details (scars, tattoos); about twice the cost'),
      mode: z.enum(['likeness', 'whole']).optional().describe("likeness: H3's identity blocks 20-49 (the default). whole: 6-49 (more blocks), the whole look"),
      checkpoints: z.union([z.literal(10), z.literal(20), z.literal(40)]).optional().describe('About how many checkpoints to save for comparing'),
      rank: z.union([z.literal(8), z.literal(16), z.literal(32)]).optional().describe("Overrides the preset's rank"),
      seed: z.number().int().min(0).optional(),
      captionDropout: z.union([z.literal(0), z.literal(0.05), z.literal(0.1)]).optional(),
      cleanEnd: z.union([z.literal(60), z.literal(8)]).optional().describe('60: likeness and style (default). 8: weighted to movement'),
      budget: z.number().min(0.5).max(500).optional().describe('Dollars: training stops itself there (even with IV Studio closed); the checkpoints saved so far stay')
    })
    .optional(),
  more: z.number().int().min(5).max(120).optional().describe('Train more: this many extra epochs on the last finished or stopped run, from its last saved state (same recipe)'),
}, ({ trainingId, ...opts }) => trainings.estimateFor(trainings.get(trainingId), opts))
tool('start_training', "Train the character LoRA: on this PC (options.where local, free; confirm_cost 0), or on the person's own Modal account (signed in on the Cloud page; RunPod only from the app window). The cloud costs real money: run estimate_training, tell the person the minutes and dollars, and only call this after they say yes, passing confirm_cost with that dollar figure. Runs in the background; poll get_character_training (train.state, train.progress).", {
  trainingId: z.string(),
  gpu: z.string().optional().describe('Modal: B200, H200, H100. RunPod: its GPU name (e.g. NVIDIA L40S). This PC: leave out'),
  epochs: z.number().int().min(10).max(200).optional(),
  options: z
    .object({
      preset: z.enum(['quick', 'standard', 'thorough']).optional().describe('quick: rank 8, short (the Fast recipe). standard: what Tess and Theo used. thorough: half as long again'),
      learn: z.enum(['look', 'look_voice']).optional().describe('look: stills only (no clips, cheaper). look_voice: stills and talking clips (the voice too)'),
      detail: z.enum(['normal', 'fine']).optional().describe('fine: about 0.5 MP instead of 0.25 MP, for small details (scars, tattoos); about twice the cost'),
      mode: z.enum(['likeness', 'whole']).optional().describe("likeness: H3's identity blocks 20-49 (the default). whole: 6-49 (more blocks), the whole look"),
      checkpoints: z.union([z.literal(10), z.literal(20), z.literal(40)]).optional().describe('About how many checkpoints to save for comparing'),
      rank: z.union([z.literal(8), z.literal(16), z.literal(32)]).optional().describe("Overrides the preset's rank"),
      seed: z.number().int().min(0).optional(),
      captionDropout: z.union([z.literal(0), z.literal(0.05), z.literal(0.1)]).optional(),
      cleanEnd: z.union([z.literal(60), z.literal(8)]).optional().describe('60: likeness and style (default). 8: weighted to movement'),
      budget: z.number().min(0.5).max(500).optional().describe('Dollars: training stops itself there (even with IV Studio closed); the checkpoints saved so far stay')
    })
    .optional(),
  more: z.number().int().min(5).max(120).optional().describe('Train more: this many extra epochs on the last finished or stopped run, from its last saved state (same recipe)'),
  confirm_cost: z.number().describe('The estimated dollars the person agreed to (or the budget, when one is set and lower)')
}, async ({ trainingId, gpu, epochs, options, more, confirm_cost }) => {
  const est = trainings.estimateFor(trainings.get(trainingId), { gpu, epochs, options, more })
  const agreed = est.options.budget ? Math.min(est.dollars, est.options.budget) : est.dollars
  if (confirm_cost < agreed - 0.01) throw new Error(`The estimate is $${agreed}; ask the person to agree to that first.`)
  await trainings.startTraining(trainingId, { gpu, epochs, options, more })
  return trainingView(trainingId)
})
tool('stop_training', 'Stop a training run on Modal (billing stops; saved epochs stay). Ask the person first.', { trainingId: z.string() }, ({ trainingId }) => trainings.stopTraining(trainingId).then(() => trainingView(trainingId)))
tool('test_checkpoints', "After training: download the chosen epochs into ComfyUI's loras folder and render the same talking shot and seed with each, to compare by eye. Late epochs often look best.", {
  trainingId: z.string(),
  epochs: z.array(z.number().int()).min(1).max(6),
  prompt: z.string().optional().describe('Text-mode H3 prompt with {char}; default a talking close-up')
}, async ({ trainingId, epochs, prompt }) => {
  if (!trainings.get(trainingId).checkpoints.length) await trainings.listCheckpoints(trainingId)
  await trainings.fetchCheckpoints(trainingId, epochs)
  await trainings.testCheckpoints(trainingId, { epochs, prompt })
  return trainingView(trainingId)
})
tool('rank_likeness', 'Score every scene candidate and clip against the picked face with InsightFace ArcFace (0.6+ the same person, 0.4-0.6 a family resemblance, under 0.4 someone else); pick: keep the closest candidate of each scene. Needs the face models (the person downloads them on the Characters page; non-commercial licence).', {
  trainingId: z.string(),
  pick: z.boolean().default(false)
}, ({ trainingId, pick }) => trainings.rank(trainingId, { pick }))
tool('score_checkpoints', 'After test_checkpoints has rendered: scores each tested checkpoint for likeness to the picked face (InsightFace, three frames each) and marks the best (bestEpoch). Free and local. A guide: look at the tests too.', { trainingId: z.string() }, async ({ trainingId }) => {
  const t = await trainings.scoreCheckpoints(trainingId)
  return { bestEpoch: t.bestEpoch, scores: t.tests.map((x) => ({ epoch: x.epoch, score: x.score ?? null })) }
})
tool('adopt_checkpoint', 'Save the chosen epoch as a character preset (strength 0.8), ready for every render.', { trainingId: z.string(), epoch: z.number().int() }, async ({ trainingId, epoch }) => trainingView((await trainings.adopt(trainingId, epoch)).id))

// ---------- Replace (OpenJutsu's workflows) ----------
const replace = new Replace({ studio, resourcesDir: resourcesDir(), dataDir: DATA, ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe })
const REPLACE_MODES = ['person', 'people', 'people_maxq', 'object', 'mask', 'faces', 'colours']
tool('replace_check', 'What this ComfyUI still needs for a Replace mode (node packs with links, models to download on the Setup page).', { mode: z.enum(REPLACE_MODES).default('person') }, ({ mode }) => replace.check(mode))
tool('replace_video', `The old Replace engine (masks). For swapping people and changing the scene use remake_paint and remake_render instead; use this for faces and colours. Swap people or objects in a video; the camera, cuts, motion and soundtrack stay. Modes: person (one picture replaces the main person; settings.role says who, optional), people (1-4 pictures, settings.roles one per picture), people_maxq (exactly 2, one pass per person, better likeness), object (settings.mode change|remove|background, settings.target what SAM tracks such as "hair", settings.changeTo what it becomes, or a picture), mask (a quick preview of what would be redrawn; run it first), faces (redraw small faces from one picture, settings.style photo|mouth), colours (settings.detail -1..1). The video needs a soundtrack. Only use invented characters or people who agreed. Returns a job: poll get_job; the result is the output with kind final.`, {
  mode: z.enum(REPLACE_MODES),
  video: z.string().describe('Absolute path of the source video (prepare_media can trim it first)'),
  pictures: z.array(z.string()).default([]).describe('Absolute paths of character or object pictures'),
  characterId: z.string().optional().describe('person mode: a character preset whose LoRA joins the run'),
  start: z.number().min(0).default(0).describe('Seconds into the video'),
  length: z.number().min(0).default(0).describe('Seconds to use; 0 = to the end'),
  settings: z.object({
    resolution: z.enum(RESOLUTIONS).optional(),
    motion: z.union([z.literal(512), z.literal(768), z.literal(1376)]).optional().describe('Motion reference size; 512 (default) fits a 24 GB card'),
    clipSeconds: z.number().min(2.5).max(15).optional(),
    seed: z.number().int().min(0).optional(),
    margin: z.enum(['tight', 'normal', 'loose']).optional(),
    hatFix: z.boolean().optional(),
    noLipSync: z.boolean().optional(),
    role: z.string().optional(),
    roles: z.array(z.string()).optional(),
    mode: z.enum(['change', 'remove', 'background']).optional(),
    target: z.string().optional(),
    changeTo: z.string().optional(),
    style: z.enum(['photo', 'mouth']).optional(),
    detail: z.number().min(-1).max(1).optional()
  }).default({})
}, ({ characterId, start, length, ...input }) => replace.run({ ...input, section: { start, length }, character: characterId ? studio.characters().find((c) => c.id === characterId) : null }))
// Remake (remake.js): the engine for swapping people and changing the scene. The picture tools join below (images).
const remake = new Remake({ studio, images: null, dataDir: DATA, resourcesDir: resourcesDir(), ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe, writer: () => writerOf(readSettings(BASE)) })
replace.remake = remake
tool('remake_paint', `Remake, step 1 of 2: swap people (kind swap) or change the scene (kind change: remove or add things, weather, light, setting, style) in up to 14 s of video; the camera, motion, timing and soundtrack stay. Prepares the source on Remake's canvas, picks a frame per shot and paints each the way the result should look (Qwen Image 2.1 edit, local and free), and returns the session with each keyframe's source frame and painted picture. LOOK at the painted pictures before remake_render: they decide the result. Repaint one with only: [frame], or set your own with remake_use_picture. swap needs picture (the face of who goes in; list_cast or a character's picture) and who (whom they replace, in words). change needs ask (the change, in plain words). Only use invented characters or people who agreed.`, {
  kind: z.enum(REMAKE_KINDS),
  video: z.string().optional().describe('Absolute path of the source video (a new session)'),
  session: z.string().optional().describe('An existing session id, to repaint'),
  start: z.number().min(0).default(0),
  length: z.number().min(0).default(0).describe('Seconds to use; 0 = to the end (14.3 s at most)'),
  ask: z.string().optional(),
  who: z.string().optional(),
  picture: z.string().optional(),
  name: z.string().optional().describe('swap: the name of who goes in'),
  character: z.string().optional().describe('swap: a character id (list_characters) instead of picture: their face, name and saved voice'),
  voiceId: z.string().nullable().optional().describe('swap: the voice who goes in speaks with (list_voices); defaults to the character\'s saved voice'),
  voice: z.enum(['swap', 'keep']).optional().describe('swap: "swap" (default when a voice is known) says the source\'s words in the new voice; "keep" keeps the original voice'),
  only: z.array(z.number().int()).optional().describe('repaint only these keyframe frame numbers')
}, async ({ kind, video, session, start, length, only, character, voiceId, voice, ...input }) => {
  const s = session ? remake.get(session) : await remake.prepare({ video, kind, section: { start, length } })
  if (kind === 'swap' && character) {
    const c = studio.characters().find((x) => x.id === character)
    if (!c) throw new Error(`No character ${character}.`)
    input.picture ||= studio.facePicture(c, resourcesDir())
    if (!input.picture) throw new Error(`${c.name} has no picture yet.`)
    input.name ||= c.name
    if (voiceId === undefined) voiceId = c.voiceId || null
  }
  if (kind === 'swap' && input.picture) input.people = [{ picture: input.picture, name: input.name || '', who: input.who || '', description: input.description || '', voiceId: voice === 'keep' ? null : voiceId || null }]
  if (kind === 'swap' && voiceId && voice !== 'keep') voices.get(voiceId)
  return remake.paint(s.id, { ...input, only: only || null })
})
tool('remake_voice', `Replace's voice swap, between remake_paint and remake_render: the person who goes in says the source's own words, at the same moments, in their saved voice (a character's voice, or voiceId given to remake_paint). Splits the voice from the room sound (when the voice splitter is set up; otherwise the room sound dips under the new voice), hears the words and their times with Whisper, works out who says each line, says each of the swapped person's lines in their voice fitted to its time, mixes the track and has Whisper hear each new line back. Returns every line (start, end, words, who, swapped, fit warning, what was heard back and how well it matched) and the track's path: show the person the words and the track before rendering. Change a line with phrases: [{ index, text?, swap?, again? }] (again: say it with a new seed). remake_render then has H3 say these words in the voice (the default when Replace's nodes can), or lays the track on with h3voice false. Needs the voice engine (voice_status); about a minute.`, {
  session: z.string(),
  phrases: z.array(z.object({ index: z.number().int(), text: z.string().optional(), swap: z.boolean().optional(), again: z.boolean().optional() })).optional(),
  rehear: z.boolean().default(false).describe('hear the words again from the source')
}, async ({ session, phrases, rehear }) => {
  let s
  if (phrases?.length) {
    for (const p of phrases) {
      const cur = remake.get(session)
      if (!cur.voice?.phrases) await remake.voice.hear(session)
      s = await remake.voice.setPhrase(session, p.index, p)
    }
  } else s = await remake.voice.make(session, { rehear })
  const v = s.voice
  return { session: s.id, mode: v.mode === 'split' ? 'room sound kept' : 'room sound dips under the new voice (the voice splitter is not set up)', language: v.language, track: v.track, people: v.people, lines: v.phrases.map((p, index) => ({ index, start: p.start, end: p.end, words: p.text, who: p.person != null ? v.people?.[p.person]?.name || `person ${p.person + 1}` : 'not swapped', swapped: !!p.swap, at: p.at, stretch: p.tempo, warn: p.warn, heardBack: p.heard, match: p.match })) }
})
tool('remake_use_picture', "Set your own picture as a Remake keyframe (it is fitted to the canvas).", { session: z.string(), frame: z.number().int(), picture: z.string() }, ({ session, frame, picture }) => remake.usePicture(session, frame, picture))
tool('remake_render', `Remake, step 2 of 2: writes the six-section prompt with the person's prompt writer (from the source frames and the painted ones, following the model's own prompt guide) unless prompt is given, then renders takes (1-3, a few minutes each on a 24 GB card). Returns jobs: poll get_job, or replace_history for the result trimmed back to the source's length and shape.`, {
  session: z.string(),
  takes: z.number().int().min(1).max(3).default(1),
  seed: z.number().int().min(0).optional(),
  prompt: z.string().optional().describe('Your own six-section prompt (subject_definitions, summary, retention_analysis, detailed_description, overall_soundscape, non_diegetic_music)'),
  characterId: z.string().optional().describe('swap: a character preset whose LoRA joins the run'),
  voice: z.boolean().default(true).describe('swap: use the voice swap\'s track (remake_voice) when a voice was chosen; made first if needed'),
  h3voice: z.boolean().optional().describe('swap: H3 speaks the lines itself in the voice (the clip as <Audio 1>, the words in the prompt), so the lips follow the new voice. Left out: on when Replace’s nodes can do it (the person preferred it), else the voice track. false: the voice track (remake_voice) laid on instead')
}, async ({ session, prompt, characterId, ...opts }) => {
  if (prompt) remake.setPrompt(session, prompt)
  return remake.render(session, { ...opts, character: characterId ? studio.characters().find((c) => c.id === characterId) : null })
})
tool('replace_history', 'Past Replace runs, newest first, with their status and result videos.', {}, async () => (await replace.history()).map((j) => ({ job: j.id, name: j.projectName, status: j.status, mode: j.plan?.replace?.mode, error: j.error, outputs: j.outputs })))

// ---------- models and characters ----------
const WORKFLOWS = ['text', 'frames', 'reference', 'continue', 'takePlain', 'take', 'retake']
tool('list_h3_models', 'H3 models the ComfyUI can load, each workflow\'s built-in default, and the model chosen in Settings for each (text, frames, reference, continue, takePlain = Sequences one take, plain, take = Sequences one take with references, retake). Some models suit realism, others animation.', {}, async () => {
  const { models, defaults } = await studio.h3Models()
  return { models, defaults, chosen: readSettings(BASE).models || {} }
})
tool('set_workflow_model', 'Choose the H3 model one workflow uses (Settings -> Models). model null = back to the default. Applies to this MCP server at once and to the app window from its next render.', {
  workflow: z.enum(WORKFLOWS),
  model: z.string().nullable()
}, async ({ workflow, model }) => {
  if (model) {
    const { models } = await studio.h3Models()
    if (!models.includes(model)) throw new Error(`ComfyUI has no H3 model "${model}". list_h3_models shows them.`)
  }
  const next = { ...(readSettings(BASE).models || {}) }
  if (model) next[workflow] = model
  else delete next[workflow]
  studio.models = writeSettings({ models: next }, BASE).models
  return { chosen: studio.models }
})
tool('list_choices', 'Character LoRAs and RefMods the ComfyUI can load (for save_character and the refmods of a request).', {}, () => studio.choices())
tool('save_character', 'Add a character, or update one by id. A character is a bible (bible.js): name, who they are (about), their look and manner in words, their voice, pictures (add_character_pictures) and what each model uses: an H3 LoRA (lora from list_choices, with its trigger word; more H3 LoRAs in h3Loras) or a RefMod, and their own LoRAs for any open picture model (pictureLoras: make_image and film sketches load them when that model draws them). A new character needs a name and at least one of: a LoRA with its trigger, a RefMod, or a look in words (add pictures right after). Each model then picks what it can use (get_character shows it). Only invented characters, or real people who agreed to it.', {
  id: z.string().regex(/^[a-z0-9_-]{2,32}$/).describe('Short id, e.g. "tess"'),
  name: z.string().min(1).optional(),
  about: z.string().optional().describe('One line: who they are, e.g. "a jazz singer in her thirties"'),
  look: z.string().optional().describe('Their look in words, written for prompts: face, hair, skin, build, marks'),
  manner: z.string().optional().describe('How they move and talk'),
  voiceNote: z.string().optional().describe('Their voice in words, e.g. "soft Bristol West Country voice"'),
  refmod: z.string().optional().describe('A RefMod from list_choices refmods, e.g. "characters/maya_ab12cd", for a RefMod character (no LoRA or trigger needed)'),
  lora: z.string().optional().describe('Their main H3 LoRA (list_choices loras)'),
  strength: z.number().min(0).max(1.5).optional(),
  trigger: z.string().min(2).optional().describe('The trigger word the LoRA was trained on; prompts write {char} for it'),
  h3Loras: z.array(z.object({ name: z.string(), strength: z.number().min(0).max(1.5).default(0.8) })).optional().describe('More H3 LoRAs loaded with the main one (a style, an outfit), replacing the list'),
  pictureLoras: z
    .record(z.enum(PICTURE_MODELS.map((m) => m.id)), z.array(z.object({ name: z.string(), strength: z.number().min(0).max(1.5).default(0.8), trigger: z.string().optional().describe('The word(s) the LoRA was trained on') })))
    .optional()
    .describe("The character's LoRAs for open picture models, by model (flux3, flux2, krea2, moss, qwen21, zimage, sdxl, h3image): each replaces that model's list, [] takes them off. Names from list_loras for that family"),
  pictureRoles: z.record(z.enum(ROLES)).optional().describe('Picture id -> role (face, three-quarter, profile, full body, expression, outfit, other); ids from get_character'),
  voiceRefmod: z.string().nullable().optional(),
  visualRefmod: z.string().nullable().optional(),
  voiceId: z.string().nullable().optional().describe('A voice from list_voices: the voice speak_line uses for this character; null for none')
}, async ({ id, h3Loras, pictureLoras, pictureRoles, ...fields }) => {
  if (fields.voiceId) voices.get(fields.voiceId)
  if (fields.voiceId === null) fields.voiceDeclined = true
  const list = studio.characters()
  const old = list.find((c) => c.id === id)
  const next = { ...(old || { strength: 0.8, trigger: '' }), id, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) }
  if (!next.name) throw new Error('A new character needs a name.')
  if (!old && !(next.lora && next.trigger) && !next.refmod && !next.look && !next.about) throw new Error('A new character needs a LoRA with its trigger word, a RefMod, or their look in words (then add pictures with add_character_pictures).')
  if (next.lora && !next.trigger) throw new Error('A LoRA needs its trigger word.')
  const { loras, refmods } = fields.refmod || fields.lora || h3Loras || pictureLoras ? await studio.choices() : { loras: [], refmods: [] }
  const has = (l) => loras.some((x) => x.replace(/\\/g, '/') === l.replace(/\\/g, '/'))
  if (fields.refmod && !refmods.includes(fields.refmod)) throw new Error(`ComfyUI has no RefMod "${fields.refmod}". list_choices shows them.`)
  if (fields.lora && !has(fields.lora)) throw new Error(`ComfyUI has no LoRA "${fields.lora}". list_choices shows them.`)
  for (const l of h3Loras || []) if (!has(l.name)) throw new Error(`ComfyUI has no LoRA "${l.name}". list_choices shows them.`)
  if (h3Loras) next.models = { ...(next.models || {}), h3: { ...(next.models?.h3 || {}), loras: h3Loras } }
  for (const [fam, list] of Object.entries(pictureLoras || {})) {
    for (const l of list) if (!has(l.name)) throw new Error(`ComfyUI has no LoRA "${l.name}". list_loras shows them.`)
    next.models = { ...(next.models || {}), [fam]: { ...(next.models?.[fam] || {}), loras: list.map((l) => ({ name: l.name, strength: l.strength, trigger: l.trigger || '' })) } }
  }
  if (pictureRoles) {
    for (const pid of Object.keys(pictureRoles)) if (!(next.pictures || []).some((p) => p.id === pid)) throw new Error(`${next.name} has no picture ${pid} (get_character lists them).`)
    next.pictures = (next.pictures || []).map((p) => (pictureRoles[p.id] ? { ...p, role: pictureRoles[p.id] } : p))
    next.picture = faceOf(next.pictures)
  }
  const saved = studio.saveCharacters(old ? list.map((c) => (c.id === id ? next : c)) : [...list, next]).find((c) => c.id === id)
  return { ...saved, models: whatModelsUse(saved, loras.length ? loras : null) }
})
// What each model uses of a character (bible.js showFor), with whether their LoRA is in ComfyUI when that's known.
const whatModelsUse = (c, loras) => {
  const exists = loras ? (n) => loras.some((l) => l.replace(/\\/g, '/').toLowerCase() === String(n).replace(/\\/g, '/').toLowerCase()) : () => true
  const row = (label, s) => ({ model: label, uses: s.way, label: s.label, ...(s.loras && s.way === 'lora' ? { loras: s.loras, ...(s.trigger ? { trigger: s.trigger } : {}) } : {}), pictures: (s.pictures || []).map((p) => ({ file: p.file, role: p.role })), words: s.words || null, note: s.note || null })
  return Object.fromEntries([...Object.entries(BIBLE_MODELS).map(([k, m]) => [k, row(m.label, showFor(m.engines[0], c, { exists }))]), ...PICTURE_MODELS.map((m) => [m.id, row(m.label, showFor(m.id, c, { exists }))])])
}
tool('get_character', "One character's whole bible: who they are, their look and manner in words, voice, pictures (with ids and roles) and, per model, what that model uses to show them (H3: its LoRA or RefMod, else their face picture as a reference, else words; Seedance 2.5 and Flash: up to 3 pictures, face, three-quarter and full body first, plus their look in words).", { id: z.string() }, async ({ id }) => {
  const c = studio.characters().find((x) => x.id === id)
  if (!c) throw new Error(`No character ${id}. list_characters shows them.`)
  const loras = await studio.loraNames().catch(() => null)
  return { ...c, models: whatModelsUse(c, loras?.length ? loras : null) }
})
tool('add_character_pictures', "Add pictures of a character to their bible (copied into IV Studio's data folder). role sets the role of all of them (face, three-quarter, profile, full body, expression, outfit, other); left out, the first picture of a character without a face picture is their face. Seedance uses them as references; H3 uses the face picture when the character has no H3 LoRA. Only invented characters, or real people who agreed to it.", {
  id: z.string(),
  files: z.array(z.string()).min(1).max(30).describe('Image file paths (PNG, JPEG, WebP)'),
  role: z.enum(ROLES).optional()
}, ({ id, files, role }) => studio.addCharacterPictures(id, files, role || null))
tool('remove_character_picture', "Take a picture out of a character's bible (picture id from get_character). Ask the person first.", { id: z.string(), pictureId: z.string() }, ({ id, pictureId }) => studio.removeCharacterPicture(id, pictureId))
// RefMod characters: made from pictures (and a voice clip) on this PC's ComfyUI, in seconds (refmods.js)
const refmodMaker = new RefMods({ studio, dataDir: DATA })
tool('make_refmod_character', "Make a character from pictures as a RefMod (no training): 1 to 6 clear pictures of one person (the first becomes their face) and, optionally, a voice clip of up to 15 seconds. Runs on this PC's ComfyUI (about 15 seconds a picture, free) with the ComfyUI-MiniMaxH3Mod pack, saves models/refmods/characters/<name>.safetensors and adds the character; Create shots then use it with {char} for its name. Only the person's own pictures, an invented person, or someone who agreed to it: pass consent true only when the person said so.", {
  name: z.string().min(1).describe('The character name, e.g. "Maya Ortiz"'),
  pictures: z.array(z.string()).min(1).max(6).describe('Paths to pictures of the person on this PC; the first is their face'),
  audio: z.string().optional().describe('Path to a clip of them talking, up to 15 seconds'),
  who: z.string().optional().describe('A few words on who they are, e.g. "a woman in her thirties"'),
  consent: z.boolean().describe('True only when the person confirmed these are their own pictures, an invented person, or someone who agreed')
}, (args) => refmodMaker.make(args))
// ---------- Audio: voices and spoken lines (IV Studio's own engine: VoxCPM2 and Whisper) ----------
const voices = new Voices({ dataDir: DATA, resourcesDir: resourcesDir(), ffmpeg: edits.ffmpeg, comfy: studio.comfy })
// Take ranking (ranking.js): the same scores the window shows, saved on the job
const ranker = new Ranker({ studio: () => studio, voices: () => voices, shinobi: () => shinobi, ffmpeg: edits.ffmpeg, dataDir: DATA })
tool('rank_takes', "Rank a finished previews job's takes: each is scored on hearing every spoken line (Whisper, when the prompt has lines and voices are set up), looking like the picked character (InsightFace, when the face models are set up), not freezing, and sharpness against the others; the best is marked with its reasons. The app ranks runs on its own as they finish; get_job then shows ranking. Pass picked to record the person's choice, which teaches the weights.", { jobId: z.string(), picked: z.number().int().min(1).max(3).optional().describe("The take the person chose, to learn from") }, async ({ jobId, picked }) => {
  const job = studio.getJob(jobId)
  const ranking = job.ranking || (await ranker.rank(jobId))
  if (!ranking) throw new Error('Only a finished previews job with its takes on this PC can be ranked.')
  return { ranking, ...(picked ? { weights: ranker.learn(jobId, picked) } : {}) }
})
tool('use_clean_stretch', "A take that cuts away mid-shot (rank_takes reports raw.cuts and the longest stretch without one, raw.clean): save that stretch as its own video, frame-exact. forContinue cuts it down to H3's 17n+5 frame grid, ready as the source of a Continue shot (generate_previews mode continue). Returns the file; add it to an edit with add_media. Only hard cuts are caught, not slow dissolves.", { jobId: z.string(), candidate: z.number().int().min(1).max(3), forContinue: z.boolean().optional() }, async ({ jobId, candidate, forContinue }) =>
  cleanStretchFile({ studio, mediaTools, dir: path.join(DATA, 'clean'), jobId, candidate, forContinue: !!forContinue })
)
const reviewer = new Reviewer({ studio: () => studio, voices: () => voices, ffmpeg: edits.ffmpeg })
const previs = new Previs({ resourcesDir: resourcesDir(), dataDir: DATA, browser: () => shinobi.browser(), ffmpeg: edits.ffmpeg })
tool('make_previs', "Draw a staging board plan in motion: a grey previs clip (plain mannequins and boxes) of the camera's move and the walks, about 3 s on this PC. H3 follows a previs's arc round people, which it barely does from words. Put the clip in generate_previews' media as a video in reference mode, and put words (it names <Video 1>; renumber it if other videos come first) into the prompt. Only worth it for an arc: a push, pull, track, pan or walk did as well or better from the staging words alone in tests, and renders 1.6-3.5x faster.", { stage: stageSchema, seconds: z.number().min(1).max(15).default(5), aspect: z.enum(Object.keys(ASPECTS)).default('16:9') }, ({ stage, seconds, aspect }) => previs.make({ stage, seconds, aspect }))
tool('review_take', "Review one take against its prompt, as a director would: the person's prompt writer (Claude Code, Codex, or the local vision model) looks at frames from the take and names each problem with the seconds it happens in (identity, wardrobe, anatomy, contact, staging, order, feeling, words), says what works, and picks one fix: none, revise_prompt (with revisedPrompt, already through the checker), change_reference, split_action, clean_stretch (with from and to) or edit. Saved on the job as reviews. jobId is a previews job (with candidate) or a finish job. Then, for revise_prompt, render revisedPrompt with generate_previews into the same projectId.", { jobId: z.string(), candidate: z.number().int().min(1).max(3).optional().describe('The take, for a previews job') }, async ({ jobId, candidate }) => {
  const job = studio.getJob(jobId, { refresh: false })
  return reviewer.review(jobId, job.kind === 'finish' ? 0 : candidate || 1, writerOf(readSettings(BASE)))
})
process.on('exit', () => voices.release())
studio.beforeRender = () => voices.release()
// Unload before renders (GitHub #98): the OpenAI-compatible writer's server lets its model go, if the person asked.
// The Unload address comes from Settings; its own key from this server's environment (IV_STUDIO_UNLOAD_KEY), since
// only the app can unseal the one saved in Settings. The unload is checked against this PC's free GPU memory.
const unloadGpuFree = gpuFreeReader({ comfy: () => studio.comfy })
studio.releaseWriter = ({ now = false } = {}) => {
  const w = { ...openaiServerOf(readSettings(BASE)), unloadUrl: readSettings(BASE).openaiUnloadUrl || '', unloadKey: process.env.IV_STUDIO_UNLOAD_KEY || '' }
  return releaseWriterServer({ ...w, unload: w.unload || (now && w.provider === 'openai') }, { gpuFree: unloadGpuFree, onlyHere: now && !w.unload })
}
// Seedance and other partner nodes run on the key in this server's environment (the app keeps its own sealed); in
// IV Studio's chat, the key the app lends for a paid step (chatPaid)
studio.partnerKey = () => process.env.COMFY_ORG_API_KEY || chatKey || null
// in IV Studio's chat: the Higgsfield plan and fal.ai picture routes the app set up for this turn (chatPaid)
if (CHAT_HF_CLI) studio.higgsfieldCli = () => new HiggsfieldPlan(CHAT_HF_CLI)
if (CHAT_FAL) {
  studio.falKey = () => chatFalKey
  studio.falReady = () => true
}
tool('voice_status', `Whether IV Studio's voice engine is set up (${VOICE_ENGINES.map((e) => `${e.label}: ${e.note}`).join(' ')} Whisper large-v3 turbo, MIT, reads the words in recordings). installed false: ask the person to press Set up voices on Audio > Voices, or run setup_voices with their OK.`, {}, () => voices.status())
tool('setup_voices', "Set up IV Studio's voice engine once: a Python environment with PyTorch and VoxCPM, plus the VoxCPM2 and Whisper models, about 12 GB of free downloads into IV Studio's data folder (roughly 5-15 minutes). Ask the person first. Returns when done.", {}, () => voices.setup())
tool('list_voices', 'Every saved voice: id, name, kind (designed, clone, ready), engine, seed, reference recording and its words, and which characters use it.', {}, async () => {
  await catalog.attachVoices().catch(() => {})
  const chars = studio.characters()
  return { items: voices.list().map((v) => ({ ...v, characters: chars.filter((c) => c.voiceId === v.id).map((c) => c.id) })) }
})
tool('design_voice', 'Make 1-4 candidate voices from a description (VoxCPM2 voice design, about 25 s each). Returns their files: listen or let the person listen, then save one with create_voice (kind designed, same seed and description). Only invented voices.', {
  description: z.string().min(10).describe('Age, accent, pitch, manner, recording: e.g. "A man in his sixties from Cork, gravelly and slow, close and natural"'),
  text: z.string().optional().describe('What the candidates say (optional)'),
  seed: z.number().int().default(1),
  count: z.number().int().min(1).max(4).default(3)
}, async (a) => ({ items: await voices.design(a) }))
tool('create_voice', 'Save a voice from a recording: a design_voice candidate (kind designed) or a recording of one person talking (kind clone; only their own voice, an invented one, or someone who agreed: set consent true only when the person has confirmed that). The first 20 s become the reference; text is its words (read by Whisper when left out).', {
  name: z.string().min(1),
  file: z.string().describe('A local wav, mp3, flac, m4a or ogg'),
  kind: z.enum(['designed', 'clone']).default('designed'),
  text: z.string().optional(),
  description: z.string().optional(),
  seed: z.number().int().nullable().optional(),
  consent: z.boolean().default(false)
}, (a) => voices.create(a))
tool('update_voice', 'Rename a voice or change its default seed, words or description.', { id: z.string(), name: z.string().optional(), seed: z.number().int().nullable().optional(), text: z.string().optional(), description: z.string().optional() }, ({ id, ...patch }) => voices.update(id, patch))
tool('delete_voice', 'Delete a voice and the lines spoken in it; characters using it lose their voice. Ask the person first.', { id: z.string() }, ({ id }) => {
  const r = voices.delete(id)
  studio.saveCharacters(studio.characters().map((c) => (c.voiceId === id ? { ...c, voiceId: null } : c)))
  return r
})
tool('speak_line', `Say a line in a voice (or a character's voice) and get a WAV: use it as voiceLine in generate_previews so H3 lip-syncs to it, with the same words inside the prompt's <d>[English] …</d>. About 5 s a line once the engine is warm (the first after a pause loads the model, about 25 s); the same words, voice and seed come back from the cache.`, {
  text: z.string().min(1).max(600),
  voiceId: z.string().optional(),
  character: z.string().optional().describe('A character id with a voice (save_character voiceId); used when voiceId is left out'),
  seed: z.number().int().optional(),
  control: z.string().max(200).optional().describe('How to say it, in plain words ("whispering, out of breath"). With a control the voice is copied from its recording alone (VoxCPM2 cannot continue the recording and take a control at once). Leave out to say it as recorded'),
  cfg: z.number().min(1).max(3).optional().describe('How closely it keeps to the voice and the words, 1.0 to 3.0 (2.0 if left out)'),
  steps: z.number().int().min(4).max(30).optional().describe('VoxCPM2 steps, 4 to 30 (10 if left out): more is slower and can be cleaner')
}, ({ text, voiceId, character, seed, control, cfg, steps }) => {
  const id = voiceId || studio.characters().find((c) => c.id === character)?.voiceId
  if (!id) throw new Error(character ? `${character} has no voice yet: give them one with save_character voiceId.` : 'Give voiceId or character.')
  return voices.speak({ voiceId: id, text, seed, control, cfg, steps })
})
tool('list_lines', 'Lines spoken so far, newest first (optionally for one voice): text, file, duration, seed.', { voiceId: z.string().optional() }, ({ voiceId }) => ({ items: voices.lines(voiceId) }))
tool('delete_line', 'Delete a spoken line and its file.', { id: z.string() }, ({ id }) => voices.deleteLine(id))
tool('release_voice_engine', 'Stop the voice engine so its GPU memory goes back to ComfyUI (IV Studio also does this before a render, and ten minutes after the last line).', {}, async () => (await voices.release(), { released: true }))

// ---------- Audio: music (MiniMax Music 3 and ACE-Step 1.5 on this PC's ComfyUI) ----------
const music = new Music({ studio, dataDir: DATA, probe: (f) => edits.probe(f), decode: monoDecoder((a) => edits.run(a)) })
tool('music_status', `Whether this PC's ComfyUI can make music, per engine: ${MUSIC_ENGINES.map((e) => `${e.id} = ${e.label} (${e.note}; ${e.licence})`).join(' ')} Lists missing models; the person downloads them on Audio > Music.`, {}, () => music.status())
tool('make_music', 'Make a song or an instrumental on this PC (free, local). Returns the song at once; follow with get_music until status is success, then use its file: add_media (files) puts it on an edit, generate_previews voiceLine makes a character sing to it (trim it with prepare_media first). MiniMax takes a few minutes per song; ACE-Step seconds.', {
  engine: z.enum(MUSIC_ENGINES.map((e) => e.id)).default(MUSIC_DEFAULTS.engine),
  caption: z.string().describe('The style: genre, mood, instruments, the voice and how it sings, tempo, how the song builds.'),
  lyrics: z.string().optional().describe('Lyrics with section tags on their own lines: [Intro], [Verse], [Chorus], [Bridge], [Instrumental], [Outro]. Leave out for an instrumental.'),
  instrumental: z.boolean().default(false),
  seconds: z.number().min(5).max(600).default(MUSIC_DEFAULTS.seconds).describe('minimax: up to 300, a limit; it sets the length from the lyrics (two short sections give about 15 s). ace: up to 600, exact.'),
  name: z.string().optional(),
  seed: z.number().int().min(0).optional(),
  bpm: z.number().int().min(30).max(300).optional().describe('ace only'),
  key: z.enum(ACE_KEYS).optional().describe('ace only, e.g. "E minor"'),
  timesignature: z.enum(['2', '3', '4', '6']).optional().describe('ace only: beats per bar'),
  language: z.string().optional().describe('ace only: lyrics language code, e.g. en, es, ja')
}, async (args) => (readSettings(BASE).target === 'cloud' || (await voices.release()), music.create(Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)))))
tool('remix_music', `Remix a song on this PC (free, local, ACE-Step 1.5 Turbo, seconds): it redraws the song in a new style. Give a sound file (source) or a finished song (songId), 5 s to ${REMIX.maxSeconds / 60} min. strength is how much is redrawn: ${REMIX.presets.map((p) => `${p.strength} ${p.label.toLowerCase()} (${p.note.toLowerCase()})`).join(', ')}; ${REMIX.default} unless the person asks otherwise. Tempo and key are read from the song (the key is a guess) unless given. Works best on instrumentals: singing can come back garbled. Only remix music the person has the rights to. Returns the song at once; follow with get_music.`, {
  source: z.string().optional().describe('A sound file on this PC (mp3, wav, flac, m4a, aac, ogg, opus)'),
  songId: z.string().optional().describe('Or a finished song from list_music'),
  caption: z.string().describe('The new style: genre, mood, instruments, tempo.'),
  strength: z.number().min(REMIX.min).max(REMIX.max).default(REMIX.default),
  name: z.string().optional().describe('Defaults to "<song> (remix)"'),
  seed: z.number().int().min(0).optional(),
  bpm: z.number().int().min(30).max(300).optional().describe('The song\'s tempo, if known'),
  key: z.enum(ACE_KEYS).optional().describe('The song\'s key, if known, e.g. "E minor"'),
  timesignature: z.enum(['2', '3', '4', '6']).optional(),
  language: z.string().optional()
}, async (args) => (readSettings(BASE).target === 'cloud' || (await voices.release()), music.remix(Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)))))
tool('read_song', "A song's length, tempo (BPM) and a guess at its key, read on this PC. Give a sound file or a songId.", { source: z.string().optional(), songId: z.string().optional() }, (args) => music.analyse(args))
tool('list_music', 'Every song made in IV Studio, newest first, with status, file (once finished), length, engine, style, lyrics, seed, and remix (the song and strength it came from) for remixes.', {}, () => music.list())
tool('get_music', 'One song, brought up to date: status (queued, running, success, error), progress, and its file once finished.', { songId: z.string() }, ({ songId }) => music.get(songId))

// ---------- Audio: sounds (Stable Audio 3 on this PC's ComfyUI) ----------
const sounds = new Sounds({ studio, dataDir: DATA, probe: (f) => edits.probe(f) })
tool('sound_status', "Whether this PC's ComfyUI can make sounds: its two models and nodes. The person downloads missing ones on Audio > Sounds.", {}, () => sounds.status())
tool('write_sound', 'Turn a few words into a full sound description and a length, with the person\'s prompt writer (Settings).', { idea: z.string(), kind: z.enum(SOUND_KINDS.map((k) => k.id)).default('sfx') }, (args) => sounds.write(args))
tool('make_sound', `Make a sound effect, ambience, one-shot or short music loop on this PC (free, local). Kinds: ${SOUND_KINDS.map((k) => `${k.id} (${k.label.toLowerCase()}, about ${k.seconds} s)`).join(', ')}. Describe the source, material, space and how it moves over time. takes makes 1-${SOUND_LIMITS.takes} variations at once. Returns the sound at once; follow with get_sound until status is success, then each take's file goes on an edit with add_media (A2 under the music). For part of an edit (the editor's Sound for this stretch): give editId, from and to (timeline seconds, a stretch of ${STRETCH.min} to ${STRETCH.max} s) and kind sfx, ambience or both; it is made to the stretch's length as one take, and get_sound puts it on a free audio track at from once it's finished (a new track if none is free; the clips' own sound is never changed). An H3 clip's prompt holds its overall_soundscape, a good start for the description. ${LIVE}`, {
  description: z.string(),
  kind: z.enum([...SOUND_KINDS.map((k) => k.id), 'both']).default('sfx').describe('both: effects and ambience in one sound, only with editId'),
  seconds: z.number().min(SOUND_LIMITS.min).max(SOUND_LIMITS.max).optional(),
  takes: z.number().int().min(1).max(SOUND_LIMITS.takes).default(1),
  name: z.string().optional(),
  seed: z.number().int().min(0).optional(),
  editId: z.string().optional().describe('Make it for part of this edit (get_edit)'),
  from: z.number().optional().describe('With editId: where the stretch starts, timeline seconds'),
  to: z.number().optional().describe('With editId: where it ends')
}, async ({ editId, from, to, ...args }) => {
  const release = () => (readSettings(BASE).target === 'cloud' ? null : voices.release())
  const opts = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined))
  // the same as the editor's Sound for this stretch (main/index.js soundForEdit); get_sound lands it
  if (editId != null) return soundForStretch({ sounds, edits, release }, { ...opts, editId, from, to })
  if (opts.kind === 'both') throw new Error('kind both is for part of an edit: give editId, from and to, or make the effect and the ambience as two sounds.')
  await release()
  return sounds.create(opts)
})
tool('list_sounds', 'Every sound made in IV Studio, newest first: status, kind, description, length, seed and its takes (files) once finished.', {}, async () => ({ items: await sounds.list() }))
tool('get_sound', 'One sound, brought up to date: status, progress, and its takes (files) once finished. A sound made for part of an edit lands on its audio track here once finished (place.landed is the clip id, place.track its track).', { soundId: z.string() }, async ({ soundId }) => (await landPlaced({ sounds, edits }, soundId)).sound)
tool('delete_sound', 'Delete a sound and its files (a sound still being made is stopped).', { soundId: z.string() }, ({ soundId }) => sounds.delete(soundId))
tool('cancel_music', 'Stop a song that is still being made. Never touches other ComfyUI work.', { songId: z.string() }, ({ songId }) => music.cancel(songId))
tool('rename_music', 'Rename a song.', { songId: z.string(), name: z.string().min(1) }, ({ songId, name }) => music.rename(songId, name))
tool('delete_music', "Delete a song and its file in IV Studio's music folder (ComfyUI's own output copy stays). Ask the person first.", { songId: z.string() }, ({ songId }) => music.delete(songId))

// ---------- Create -> Image: pictures from the person's own image models on this PC ----------
const images = new Images({ studio, dataDir: DATA })
remake.images = images
remake.faces = shinobi
remake.voice = new RemakeVoice({ remake, voices: () => voices, shinobi: () => shinobi, ffmpeg: edits.ffmpeg, resourcesDir: resourcesDir() })
tool('list_samplers', "The samplers and schedulers this ComfyUI offers for a shot's previews (generate_previews sampler and scheduler), and the text encoders and VAEs it can load (generate_previews textEncoder and vae; fits lists the ones made for H3, defaults the workflow's own). IV Studio's tested defaults are er_sde and beta; the 2 MP finish keeps its own refine settings.", {}, async () => {
  const [k, b, l] = await Promise.all([studio.comfy.objectInfo('KSamplerSelect'), studio.comfy.objectInfo('BasicScheduler'), studio.h3Loaders()])
  return { samplers: comboOptions(k, 'KSamplerSelect', 'sampler_name') || [], schedulers: comboOptions(b, 'BasicScheduler', 'scheduler') || [], textEncoders: l.textEncoders, vaes: l.vaes, fits: l.fits, defaults: { sampler: 'er_sde', scheduler: 'beta', textEncoder: l.defaults.textEncoder, vae: l.defaults.vae } }
})
tool('scan_hardware', "Check this PC, as the welcome wizard does: graphics card (NVIDIA through nvidia-smi), memory, processor, free space on each drive, and what's installed (ComfyUI, Ollama, Claude Code, Codex, voices, cloud, models). Returns the parts and recommendations: a tier (top, all, most, some, cloud) with a plain verdict, verdicts per part, tips, the way of working (local, both, cloud), suggested shot defaults (previewMp, quality, finalMp, enhancer) and which model groups are worth downloading (the person downloads them in the app: Settings → Check my PC, or Setup). Changes nothing; nothing leaves the PC. Non-NVIDIA cards are only seen in the app's own wizard.", {}, async () => {
  const s = readSettings(BASE)
  const running = await comfyUp(s.comfyUrl).catch(() => false)
  const setup = running ? await studio.checkSetup().catch(() => null) : null
  const ollama = await ollamaStatus().catch(() => null)
  const harness = harnessStatus()
  const launchers = findLaunchers()
  const ids = new Set(MODEL_GROUPS.flatMap((g) => g.ids))
  const installs = {
    comfyRunning: !!running,
    comfyFound: !!(running || s.comfyFolder || launchers.length),
    ollama: !!(ollama?.running || ollama?.installed),
    claude: !!harness.claude.installed,
    codex: !!harness.codex.installed,
    voices: !!voices.engine?.installed?.(),
    cloud: !!(s.cloud || s.runpod),
    modelsKnown: !!setup,
    modelsPresent: (setup?.items || []).filter((i) => i.kind === 'model' && i.status === 'ok').map((i) => i.model),
    modelSizes: Object.fromEntries((studio.manifest?.models || []).filter((m) => ids.has(m.id)).map((m) => [m.id, m.size || 0]))
  }
  let modelsFolder = null
  if (running) {
    try {
      const paths = await studio.comfy.req('/internal/folder_paths', { timeout: 5000 })
      modelsFolder = (paths.diffusion_models || paths.checkpoints || []).map((p) => (Array.isArray(p) ? p[0] : p)).find((p) => p && fs.existsSync(p)) || null
    } catch {}
  }
  const scan = await scanHardware({ installs, comfyFolder: modelsFolder || s.comfyFolder || (launchers[0] ? path.dirname(launchers[0].path) : '') })
  return { scan, recommendations: recommend(scan) }
})
// A paid render goes ahead only with the person's OK for at least its price (agents pass it as confirm_cost).
async function agreed(pricePromise, confirm) {
  const p = await pricePromise
  if (!p.paid) return { approvedUsd: 0 }
  if (typeof confirm !== 'number') throw new Error(`This costs ${p.label} on the person's Comfy.org credits. Tell them, and pass confirm_cost: ${Math.ceil(p.max * 100) / 100} once they agree.`)
  if (confirm < p.max - 0.005) throw new Error(`This costs up to $${p.max.toFixed(2)} (${p.label}); confirm_cost ${confirm} is less. Ask the person to agree to the full figure.`)
  return { approvedUsd: confirm, unknownOk: p.unknown.length > 0 }
}
// The Comfy.org account: this server reads COMFY_ORG_API_KEY from its environment (the app keeps its own key encrypted).
tool('comfy_balance', "The person's Comfy.org credit balance: what ComfyUI's paid partner nodes (Seedance, Kling, Veo and others) spend. Returns credits and dollars (211 credits = $1). Needs COMFY_ORG_API_KEY in this server's environment; the IV Studio window shows the same balance in its title bar.", {}, async () => {
  if (!process.env.COMFY_ORG_API_KEY) throw new Error('This server has no COMFY_ORG_API_KEY in its environment. The person can see their balance in the IV Studio window (title bar, or Settings → Providers), or add the key to this server’s environment.')
  const b = await getBalance(process.env.COMFY_ORG_API_KEY)
  return { credits: b.credits, usd: Math.round(b.usd * 100) / 100, newCustomer: b.newCustomer, checkedAt: b.at }
})
tool('price_workflow', "What a ComfyUI graph in API form would cost on the person's Comfy.org credits, before running it: each paid partner node's price from its own price formula, the total (a range when the price depends on how the run goes) and nodes that show no price. Free graphs say so. Pass the graph itself or a path to its .json. Prices are ComfyUI's own; tell the person the figure and get their OK before anything paid runs.", { graph: z.record(z.any()).optional().describe('An API-form graph: { "<id>": { class_type, inputs } }'), path: z.string().optional().describe('Or a path to an API-form .json file') }, async ({ graph, path: file }) => {
  const g = graph || (file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null)
  if (!g || typeof g !== 'object') throw new Error('Pass graph or path.')
  if (Array.isArray(g.nodes)) throw new Error('This is a workflow saved from ComfyUI’s window (UI form). Save it with Export (API), or pass the API form.')
  const p = await priceGraph(g, await infoFor(studio.comfy, g))
  return { paid: p.paid, label: p.label, minUsd: p.min, maxUsd: p.max, credits: p.credits, nodes: p.nodes.map(({ id, class: cls, title, min, max, unknown, why }) => ({ id, class: cls, title, ...(unknown ? { unknown: true, why } : { minUsd: min, maxUsd: max }) })), noPrice: p.unknown }
})
tool('free_memory', "Clear the GPU and RAM now: ComfyUI unloads its models (between prompts; a running render keeps its memory until it finishes), this server's voice engine stops and the prompt writer's Ollama models unload. The next job loads what it needs. Use it when the person asks, or before a big job on a crowded GPU.", {}, async () => {
  await studio.comfy.freeMemory()
  await voices.release()
  const ollama = await unloadOllama().catch(() => [])
  const q = await studio.comfy.queue().catch(() => null)
  return { comfyui: 'asked to unload', voiceEngine: 'stopped', ollama, renderRunning: !!q?.queue_running?.length }
})
// "Show me where" from IV Studio's own chat: the app goes to a page and lights up one part of it, as a tour does
// (tours.js). The server writes a show file into the chat's folder; the app's chat (agentchat.js) passes it on.
tool('list_places', "Places in IV Studio you can show the person with show_in_app: each page's parts, as where (the page), spot (the part) and what's there. Use it to answer \"where do I...\" questions.", {}, () => ({ items: placesToShow() }))
tool('show_in_app', "Take the person to a place in IV Studio and light it up, the way a page's tour does, with your words beside it (say: one or two short sentences on what to do there). where and spot come from list_places. Works in IV Studio's own chat.", { where: z.enum(Object.keys(TOUR_PAGES)), spot: z.string().optional(), say: z.string().max(300).optional() }, ({ where, spot: asked, say }) => {
  // the spot as listed, else one that matches loosely (any case, or the words inside it); none: the page's first part
  const steps = TOURS[where].steps.filter((s) => s.at)
  const want = String(asked || '').trim().toLowerCase()
  const step = !want ? steps[0] : steps.find((s) => s.title.toLowerCase() === want) || steps.find((s) => s.title.toLowerCase().includes(want) || want.includes(s.title.toLowerCase()))
  if (!step) throw new Error(`There's no "${asked}" on ${TOURS[where].title}. Its spots: ${steps.map((s) => `"${s.title}"`).join(', ')}. Or leave spot out to show the page.`)
  const spot = step.title
  if (!AGENT_CHAT || !AGENT_ASK) throw new Error("show_in_app works in IV Studio's own chat, where the app can move. Tell the person the page and what to click instead.")
  fs.mkdirSync(AGENT_ASK, { recursive: true })
  const file = path.join(AGENT_ASK, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.show.json`)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ where, spot, say: say || null }))
  fs.renameSync(`${file}.tmp`, file)
  return { shown: true, page: TOURS[where].title, spot }
})
// Recipes (recipes.js): one-click buttons on the Dashboard that send a saved request to IV Studio's chat
tool('save_recipe', "Save something that worked as a recipe: a button on IV Studio's Dashboard that asks the chat for it again with one click. Only when the person asks (\"save this as a recipe\"). name: the button's few words. instruction: the request in full, as the person would type it, written so it works on its own another day: say \"my latest finished shot\" or \"the open edit\", never ids, and include the settings that made it work (length, shape, style, speed). The same name replaces an older recipe.", {
  name: z.string().min(1).max(60),
  instruction: z.string().min(10).max(2000),
  note: z.string().max(200).optional().describe('One line under the button: what it makes')
}, (args) => saveRecipe(BASE, args))
tool('list_recipes', 'The recipes on the Dashboard: name, instruction, note.', {}, () => ({ items: listRecipes(BASE) }))
tool('delete_recipe', 'Remove a recipe from the Dashboard. Ask the person first.', { id: z.string() }, ({ id }) => removeRecipe(BASE, id))
tool('list_image_models', `The image models on this PC's ComfyUI, by family: ${IMAGE_FAMILIES.map((f) => f.label).join(', ')}; plus ${CODEX_FAMILY.label} (family chatgpt, model "${CODEX_MODEL}"), made by ChatGPT through the person's own Codex on their ChatGPT plan, ready when Codex is installed and signed in, even with ComfyUI off. In IV Studio's own chat it also lists the paid picture routes the person has set up: Nano Banana 3 on their Higgsfield plan (model "hf-nano-banana-3", priced in Higgsfield plan credits) when Higgsfield's CLI is on this PC, and the fal.ai models on their fal.ai key (${FAL_FAMILIES.map((f) => `${f.label} "${f.id}"`).join(', ')}; priced in dollars) when a fal.ai key is saved. A route that isn't listed isn't set up yet: tell the person to set it up in Settings → Providers in the IV Studio window, never that IV Studio can't do it. Each family lists its checkpoints (pass one as make_image model), whether it is ready (and what's missing), whether it can edit, whether it can make a new picture from references (reference, referenceMax, referenceNote when it can't), its licence, its sizes (megapixels it works at) and, where the maker gives them, tips for writing its prompt: follow a family's tips when you write for it.`, {}, () => images.status())
tool('make_image', "Make pictures on this PC (free, local), or with ChatGPT through the person's Codex (model \"chatgpt-images\": their ChatGPT plan, no ComfyUI, about half a minute a picture; up to 4 refs; no LoRAs, seed, steps or size, and aspect is the shape). mode generate: from the prompt. mode edit: change refs (local picture paths) with the prompt as the instruction; the result keeps the first picture's shape; only families with edit true can. mode reference: a NEW picture made from refs (each one a person, an object, a place or a look; say which in roles), in the aspect and megapixels asked for, whatever the pictures' own shapes; only families with reference true can, up to their referenceMax pictures; name the pictures in the prompt the family's way (MiniMax H3 Image <Picture 1>, Qwen Image 2.1 <image1>, Nano Banana \"the first image\", Seedream \"Image 1\", the others \"image 1\"). loras: the family's LoRAs (list_loras, model-only). Paid routes (IV Studio's chat only, when list_image_models lists them): \"hf-nano-banana-3\" on the person's Higgsfield plan and the fal.ai models (fal-...) on their fal.ai key; each shows the person an Allow card with its exact price first, and runs only if they Allow it (don't ask them in words as well). Returns the set at once; follow with get_image until status is success (stay with it: a ChatGPT, Higgsfield or fal.ai set stops if the chat's turn ends first), then use its files (use one as a shot's first frame: generate_previews mode frames with a media picture).", {
  mode: z.enum(['generate', 'edit', 'reference']).default('generate'),
  model: z.string().describe('A checkpoint from list_image_models, "chatgpt-images" for ChatGPT Images, or (in IV Studio\'s chat, when listed) "hf-nano-banana-3" for Nano Banana 3 on the person\'s Higgsfield plan or a fal.ai model\'s id (fal-...) on their fal.ai key'),
  prompt: z.string().describe('generate: describe the picture. edit: what to change, and what to keep. reference: the new picture, bringing each reference in by its name.'),
  negative: z.string().optional(),
  refs: z.array(z.string()).optional().describe('edit: absolute paths of the pictures to edit (Qwen Image 2.1: up to 3; Krea 2: 1; Flux: up to 6; MiniMax H3 Image: up to 16, called <Picture 1>, <Picture 2>... in the prompt). reference: absolute paths of the reference pictures (list_image_models referenceMax per family; Krea 2 takes 2, the place first)'),
  roles: z.array(z.enum(['person', 'object', 'place', 'style', 'outfit'])).optional().describe('reference: what each picture in refs is, in the same order (person, object, place, style or outfit); kept with the set'),
  loras: z.array(z.object({ name: z.string(), strength: z.number().min(0).max(2).default(1) })).optional(),
  aspect: z.enum(Object.keys(IMAGE_ASPECTS)).default('1:1').describe("generate and reference: the picture's shape. edit keeps the first picture's shape"),
  megapixels: z.number().min(0.25).max(20).default(1).describe('Most families 0.25 to 4; MiniMax H3 Image 4 to 16 (best at 16, weak below 4)'),
  count: z.number().int().min(1).max(4).default(1),
  seed: z.number().int().min(0).optional(),
  steps: z.number().int().min(1).max(100).optional().describe("Leave out for the family's own setting"),
  cfg: z.number().min(0).max(20).optional(),
  sampler: z.string().optional().describe("One of list_image_models' samplers; leave out for the family's own (its sampler field)"),
  scheduler: z.string().optional().describe("One of list_image_models' schedulers; leave out for the family's own"),
  textEncoder: z.string().optional().describe("One of list_image_models' textEncoders (the family's fits.textEncoders are made for it); leave out for the family's own (its te field). Not for SDXL"),
  vae: z.string().optional().describe("One of list_image_models' vaes (the family's fits.vaes are made for it); leave out for the family's own (its vae field)"),
  character: z.string().optional().describe("A character's id (list_characters): the model loads that character's own LoRAs for it (get_character models.<family>) and {char} in the prompt becomes their trigger word and name. With no LoRA for this model, a family that can make a picture from references is shown their face picture (a generate becomes a reference), else their look in words. Cloud models get their name and look in words"),
  with: z.array(z.string()).max(3).optional().describe('generate on Krea 2 or Moss: more characters in the picture with that one, each with their own LoRA on their own body (list_image_models: cast.ready says whether this ComfyUI can, cast.need what it lacks). On Moss it is experimental: one person\'s style can spread to the others, so prefer Krea 2 when both are ready. Name each person in the prompt and give each their own sentences'),
  boxes: z.record(z.string(), z.array(z.number().min(0).max(1)).length(4)).optional().describe('With several characters: where each is, { characterId: [left, top, right, bottom] } from 0 to 1. Leave out for side by side, in the order the prompt puts them'),
  name: z.string().optional()
}, async ({ roles, ...args }) => (readSettings(BASE).target === 'cloud' || (await voices.release()), images.create({ ...Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)), ...(roles?.length ? { cards: roles } : {}) })))
tool('picture_tools_status', 'Which one-step picture tools this PC\'s ComfyUI can run (inpaint, relight, removebg, upscale, depth) and what each still needs; also the relight presets and depth outputs.', {}, () => images.toolsStatus())
tool('picture_tool', 'Run a one-step tool on a picture on this PC (free, local); the result joins the picture gallery (follow with get_image). inpaint: mask is a picture, white where to change, and prompt says what that part becomes; a close-up of it is redrawn and blended back, so the rest stays pixel for pixel. model picks the picture model (picture_tools_status lists the ready ones; leave out for the best one) and way is change (it sees what is there and alters it) or fill (the part is wiped first: something new there, or to take something out). relight: light is one of the relight presets\' words (picture_tools_status), with optional direction, quality, brightness, color (their words too) and details (Qwen Image Edit 2509 + Relight LoRA). removebg: the subject on transparency, a PNG (BiRefNet). upscale: scale 2 or 4 with restored detail (SeedVR2). depth: output depth_colored, depth, normal_opengl or normal_directx (MoGe-2).', {
  tool: z.enum(['inpaint', 'relight', 'removebg', 'upscale', 'depth']),
  image: z.string().describe('Absolute path of the picture'),
  mask: z.string().optional().describe('inpaint: absolute path of the mask picture, white where to change'),
  prompt: z.string().optional().describe('inpaint: what the painted part becomes'),
  model: z.enum(['flux3', 'qwen21', 'flux2', 'krea2', 'h3image']).optional().describe('inpaint: which picture model; leave out for the best ready one'),
  way: z.enum(['change', 'fill']).optional().describe('inpaint: change what is there (default), or fill the part with something new'),
  light: z.string().optional(),
  direction: z.string().optional(),
  quality: z.string().optional(),
  brightness: z.string().optional(),
  color: z.string().optional(),
  details: z.string().optional(),
  scale: z.union([z.literal(2), z.literal(4)]).optional(),
  output: z.enum(['depth_colored', 'depth', 'normal_opengl', 'normal_directx']).optional(),
  seed: z.number().int().min(0).optional(),
  name: z.string().optional()
}, async (args) => (readSettings(BASE).target === 'cloud' || (await voices.release()), images.tool(Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)))))
tool('list_activity', "What agents have done in IV Studio: every step that changed something, spent money or failed, newest first, from the chat inside IV Studio, Dashboard ideas and outside agents (Claude Desktop, Codex, Claude Code, Hermes). Each has who did it, the step, what it was about, the ids it touched (jobId, projectId, editId…), whether it worked and any spend. Looking things up isn't logged. Use it to answer \"what did you do\" or \"what changed\".", { days: z.number().int().min(1).max(30).default(2), who: z.enum(['chat', 'idea', 'outside']).optional().describe('Only the chat, Dashboard ideas, or outside agents'), problems: z.boolean().default(false).describe('Only failed steps'), limit: z.number().int().min(1).max(300).default(60) }, ({ days, who: kind, problems, limit }) => ({ items: readActivity(DATA, { days, who: kind || null, problems, limit }) }))
tool('last_frame', "Save the exact last frame of a video (a finished version's file from get_job, or any local video) as a picture in IV Studio's Library (Images). Returns the picture set; files[0] is the PNG. Use it as the first frame of a new shot (generate_previews mode frames, media picture) or edit it with make_image mode edit. To carry the motion on instead, use generate_previews mode continue with the video as its media.", { file: z.string().describe('Absolute path to the video'), name: z.string().optional() }, ({ file, name }) => images.lastFrame({ file, name }))
tool('list_images', 'Every picture set made in IV Studio, newest first, with status, files (once finished), model, prompt and seed.', {}, () => images.list())
tool('get_image', 'One picture set, brought up to date: status (queued, running, success, error), progress, and its files once finished.', { imageId: z.string() }, ({ imageId }) => images.get(imageId))
tool('cancel_image', 'Stop a picture set that is still being made. Never touches other ComfyUI work.', { imageId: z.string() }, ({ imageId }) => images.cancel(imageId))
tool('delete_image', "Delete a picture set and its files in IV Studio's images folder (ComfyUI's own output copies stay). Ask the person first.", { imageId: z.string() }, ({ imageId }) => images.delete(imageId))

// ---------- Website sizzle: a web address in, a promo film out ----------
const sizzles = new Sizzles({ dataDir: DATA, studio, music, voices, trainings, shinobi })
// A capture as a small JPEG for the agent to look at; screens can be tiled into one contact sheet.
async function sizzlePicture(files, { width = 960, tile = null, aspect = 16 / 9 } = {}) {
  const out = path.join(os.tmpdir(), `sizzle-${process.pid}-${Date.now()}.jpg`)
  const args = ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f])]
  if (tile && files.length > 1) {
    // same-size screens, in rows of tile[0]
    const h = Math.round(width / aspect / 2) * 2
    const scaled = files.map((_, k) => `[${k}]scale=${width}:${h}[v${k}]`).join(';')
    const layout = files.map((_, k) => `${(k % tile[0]) * width}_${Math.floor(k / tile[0]) * h}`).join('|')
    args.push('-filter_complex', `${scaled};${files.map((_, k) => `[v${k}]`).join('')}xstack=inputs=${files.length}:layout=${layout}:fill=black`)
  } else args.push('-vf', `scale=${width}:-2`)
  args.push('-frames:v', '1', '-q:v', '4', out)
  await edits.run(args)
  const data = fs.readFileSync(out).toString('base64')
  fs.rmSync(out, { force: true })
  return { type: 'image', data, mimeType: 'image/jpeg' }
}
const sizzleTool = (name, description, shape, fn) =>
  server.registerTool(name, { description, inputSchema: shape }, async (args) => {
    const t0 = Date.now()
    try {
      const { pictures = [], ...value } = await fn(args)
      logStep(name, args, { value, t0 })
      return { content: [...pictures, { type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value }
    } catch (err) {
      logStep(name, args, { error: err, t0 })
      return fail(err)
    }
  })
const sizzleSummary = (s) => {
  const { site, ...rest } = s
  return { ...rest, site: site && { url: site.url, title: site.title, description: site.description, headings: site.headings, ctas: site.ctas, nav: site.nav, paragraphs: site.paragraphs, colors: site.colors, fonts: site.fonts, captures: site.captures.map(({ name, width, height, what, file }) => ({ name, width, height, what, file })), images: site.images.map((im, k) => ({ name: `image-${k + 1}`, file: im.file, alt: im.alt, width: im.width, height: im.height })) } }
}
sizzleTool('sizzle_capture', `Website sizzle, step 1: capture a website for a promo film. Opens the address in this PC's Edge or Chrome (headless) and saves real screenshots (hero, one per screen down the page, the phone layout, the logo), the copy that's on the page, its colours and fonts, and its biggest pictures. Returns the sizzle and pictures of the captures to look at. Then write the storyboard (save_sizzle_plan). Takes about 30-60 s. Formats: ${Object.keys(SIZZLE_FORMATS).join(', ')}.`, {
  url: z.string().describe('The website, e.g. https://example.com'),
  name: z.string().optional(),
  format: z.enum(Object.keys(SIZZLE_FORMATS)).default('16:9')
}, async ({ url, name, format }) => {
  const s = await sizzles.create({ url, name, format })
  const cap = (n) => s.site.captures.find((c) => c.name === n)?.file
  const screens = s.site.captures.filter((c) => c.name === 'hero' || c.name.startsWith('screen-')).map((c) => c.file)
  const pictures = [await sizzlePicture([cap('hero')], { width: 960 }), await sizzlePicture(screens, { width: 480, tile: [4, Math.ceil(screens.length / 4)] }), await sizzlePicture([cap('mobile')], { width: 390 })]
  if (cap('logo')) pictures.push(await sizzlePicture([cap('logo')], { width: 480 }))
  return { pictures, ...sizzleSummary(s) }
})
sizzleTool('view_sizzle_capture', 'One capture of a sizzle (hero, screen-N, mobile, logo or image-N) as a picture, to look at before choosing it for a screen scene.', { sizzleId: z.string(), name: z.string(), width: z.number().int().min(240).max(1600).default(960) }, async ({ sizzleId, name, width }) => {
  const s = sizzles.get(sizzleId)
  const file = s.site.captures.find((c) => c.name === name)?.file || s.site.images[Number(String(name).split('-')[1]) - 1]?.file
  if (!file || !fs.existsSync(file)) throw new Error(`No capture ${name}.`)
  return { pictures: [await sizzlePicture([file], { width })], name, file }
})
tool('list_sizzles', 'Website sizzles, newest first: site, status (planning, approved, rendering, ready, editing), scenes and the finished film once Shinobi has rendered it.', {}, () => ({ items: sizzles.list() }))
tool('get_sizzle', 'A sizzle, brought up to date: the site capture, the storyboard, each scene\'s piece (status, file), the music and voice-over, and the Shinobi film. Call it to move rendering along: a finished H3 preview is finished at 1 MP here.', { sizzleId: z.string() }, async ({ sizzleId }) => sizzleSummary(await sizzles.refresh(sizzleId)))
tool('save_sizzle_plan', `Website sizzle, step 2: the storyboard. Scenes play in order: h3 (an H3 shot from prompt, ${'3-8 or 10'} s; character "none" or a preset), image (a Z-Image picture from prompt, shown with camera motion), screen (one of the site's captures, e.g. hero, screen-3, mobile, image-2) and title (words on screen, from the site's own copy). music: {engine minimax|ace, caption, lyrics?, instrumental?}. voiceover (optional): {voiceId, lines}. Saving resets approval. Then show the person the storyboard and wait for their OK.`, {
  sizzleId: z.string(),
  plan: z.object({
    scenes: z.array(z.object({ id: z.string().optional(), kind: z.enum(SCENE_KINDS), seconds: z.number(), prompt: z.string().optional(), character: z.string().optional(), capture: z.string().optional(), text: z.string().optional(), note: z.string().optional() })).min(2),
    music: z.object({ engine: z.enum(['minimax', 'ace']).default('minimax'), caption: z.string(), lyrics: z.string().optional(), instrumental: z.boolean().optional(), seconds: z.number().optional() }),
    voiceover: z.object({ voiceId: z.string(), lines: z.array(z.string()) }).optional(),
    notes: z.string().optional()
  })
}, ({ sizzleId, plan }) => sizzleSummary(sizzles.savePlan(sizzleId, plan)))
tool('approve_sizzle_plan', 'Record that the person approved the storyboard. Only call this after they said yes to it (or approve it on the Sizzle page themselves).', { sizzleId: z.string() }, ({ sizzleId }) => sizzleSummary(sizzles.approve(sizzleId)))
tool('make_sizzle_assets', 'Website sizzle, step 3: make the pieces on this PC from the approved storyboard: the voice-over, Z-Image pictures, the music, and one H3 preview per shot (each finished at 1 MP once its preview is done). Free and local, but it takes the GPU for a while (about 3-5 min per H3 shot). Poll get_sizzle until status is ready.', { sizzleId: z.string() }, async ({ sizzleId }) => sizzleSummary(await sizzles.makeAssets(sizzleId)))
tool('sizzle_to_shinobi', "Website sizzle, step 4: put every piece (shots, pictures, the site's screens and logo, music, voice-over) into a Shinobi project with a brief (iv-brief.md: the site's copy, colours, fonts, the storyboard and how to cut it). Use it to cut from scratch with the shinobi tools (read_guide agent and timeline first); sizzle_first_cut does this and cuts a first version for you.", { sizzleId: z.string() }, async ({ sizzleId }) => {
  const r = await sizzles.toShinobi(sizzleId)
  return { ...sizzleSummary(r), shinobi: r.shinobi, brief: r.brief }
})
sizzleTool('sizzle_first_cut', "Website sizzle, step 5: IV Studio cuts the film itself from the approved storyboard and saves it as the Shinobi project's timeline: cuts on the music's beat, the site's screens with slow push-ins, two-tone titles in the site's colours (Barlow Condensed), and an end card on the logo, the main button's words and the web address, ending where the music ends. Returns a frame from every scene to look at. render: true renders it too (about 2-3 min; get_sizzle shows the film when it's done). Then refine it with the shinobi tools if anything needs work; cutting again replaces the timeline.", { sizzleId: z.string(), render: z.boolean().default(false).describe('Render the film as well') }, async ({ sizzleId, render }) => {
  const r = await sizzles.firstCut(sizzleId, { render })
  const f = SIZZLE_FORMATS[r.format]
  const frames = (r.cut.previews || []).filter((x) => fs.existsSync(x))
  const pictures = frames.length ? [await sizzlePicture(frames, { width: f.width >= f.height ? 480 : 270, tile: [4, Math.ceil(frames.length / 4)], aspect: f.width / f.height })] : []
  return { pictures, ...sizzleSummary(r), shinobi: r.shinobi, warnings: r.warnings }
})
tool('delete_sizzle', 'Delete a sizzle and its capture (renders, songs and the Shinobi film stay). Ask the person first.', { sizzleId: z.string() }, ({ sizzleId }) => sizzles.remove(sizzleId))

// ---------- Rebuild: a video taken apart and rebuilt ----------
const reader = new Reader({ ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe, run: (a) => edits.run(a), runErr: (a) => edits.runErr(a), beatsOf: (f) => reels.beatsOf(f), voices })
const rebuilds = new Rebuilds({ dataDir: DATA, reader, studio, images, remake, edits, writer: () => writerOf(readSettings(BASE)), lint: lintPrompt })
rebuilds.voice = new VoiceSwap({ host: rebuildHost(rebuilds), voices: () => voices, shinobi: () => shinobi, ffmpeg: edits.ffmpeg, resourcesDir: resourcesDir() })
// what the agent needs to see of a rebuild: everything but the music's beat list
const rebuildSummary = (r) => {
  const v = rebuilds.view(r)
  return { ...v, music: v.music && { bpm: v.music.bpm, strength: v.music.strength, beats: v.music.beats.length } }
}
const rebuildCaption = { text: z.string(), from: z.number().describe('seconds into the shot'), to: z.number().describe('seconds into the shot'), where: z.enum(REBUILD_WHERE) }
const rebuildSwap = z.object({
  ask: z.string().describe('What changes, in plain words: "Make her a man in a grey suit", "Put the mug on a beach"'),
  picture: z.string().optional().describe('A picture of what goes in (a face, a product), on this PC'),
  character: z.string().optional().describe('A character id (list_characters) who goes in: their face picture, name and saved voice'),
  voiceId: z.string().optional().describe('The voice who goes in speaks with (list_voices); the same words, at the same moments. Left out: the original voice stays, unless character brings one'),
  name: z.string().optional().describe('The name of who goes in, for the prompts')
})
// a swap as the agent gives it, with a character filled in: their face, name and saved voice
const rebuildSwapOf = (swap) => {
  if (!swap) return swap
  const { character, ...rest } = swap
  if (!character) return rest
  const c = studio.characters().find((x) => x.id === character)
  if (!c) throw new Error(`No character ${character}.`)
  return { ...rest, picture: rest.picture || studio.facePicture(c, resourcesDir()) || undefined, name: rest.name || c.name, voiceId: rest.voiceId || c.voiceId || undefined }
}
sizzleTool('rebuild_read', `Rebuild, step 1: read a video into shots, to make it again on this PC. Only for video the person made or has the right to rework: ask them, and pass rights: true only when they confirm (for someone else's video, describe it in words and don't rebuild it). Up to 2 minutes long. Finds the cuts, takes each shot's first, middle and last frame and a contact sheet, notes when captions come and go (top and bottom bands), the music's tempo, loudness and pauses, and the words when the voice engine is set up. Returns the shots and a sheet of every shot's middle frame. Then look at each shot (view_rebuild_shot) and say what it is (save_rebuild_reading), or pass writer: true to have the writer from Settings read them (local, Claude Code or Codex; never the paid one). Takes about a second per second of video.`, {
  file: z.string().describe('The video, on this PC'),
  name: z.string().optional(),
  rights: z.boolean().default(false).describe('true only when the person confirms they made the video or may rework it'),
  swap: rebuildSwap.optional().describe('What changes in the remake, when the person already said'),
  writer: z.boolean().default(false).describe('Have the writer from Settings read every shot too')
}, async ({ file, name, rights, swap, writer }) => {
  let r = await rebuilds.read({ file, name, rights, swap: rebuildSwapOf(swap) || null })
  if (writer) r = await rebuilds.readWithWriter(r.id)
  const mids = r.shots.map((s) => s.middle)
  const pictures = [await sizzlePicture(mids, { width: r.source.width >= r.source.height ? 240 : 160, tile: [6, Math.ceil(mids.length / 6)], aspect: r.source.width / r.source.height })]
  return { pictures, ...rebuildSummary(r) }
})
sizzleTool('view_rebuild_shot', 'One shot of a rebuild to look at: its contact sheet (first, middle and last frame) and its first and last frames, with what the reader measured (times, caption-band changes, words) and its reading.', { rebuildId: z.string(), index: z.number().int().min(1) }, async ({ rebuildId, index }) => {
  const r = rebuilds.get(rebuildId)
  const s = rebuilds.view(r).shots.find((x) => x.index === index)
  if (!s) throw new Error(`There's no shot ${index}; the shots run 1 to ${r.shots.length}.`)
  const aspect = r.source.width / r.source.height
  const pictures = [await sizzlePicture([s.sheet], { width: 960 }), await sizzlePicture([s.first, s.last], { width: aspect >= 1 ? 480 : 270, tile: [2, 1], aspect })]
  return { pictures, rebuildId, ...s }
})
tool('save_rebuild_reading', `Rebuild, step 2: say what each shot is, after looking at it. kind: ${REBUILD_KINDS.join(', ')} (unsure when you can't tell; it stays original footage unless the person says otherwise). why: the signs. description: in English and concretely, subject, clothes, place, framing and the motion start to end (it becomes the H3 prompt). captions: every piece of writing on the picture, word for word, with from/to in seconds into the shot and where. stickers, camera, light. Shots can be saved a few at a time.`, {
  rebuildId: z.string(),
  shots: z.array(z.object({ index: z.number().int().min(1), kind: z.enum(REBUILD_KINDS), why: z.string().default(''), description: z.string().default(''), captions: z.array(z.object(rebuildCaption)).default([]), stickers: z.array(z.string()).default([]), camera: z.string().default(''), light: z.string().default('') }))
}, ({ rebuildId, shots }) => rebuildSummary(rebuilds.saveReading(rebuildId, shots)))
tool('save_rebuild_plan', `Rebuild, step 3: the plan, one route per shot. h3: render it again with H3 in frames mode, from a prompt that opens with the frames line the shot's h3 field calls for (first and last frame when useLast, else first frame only) and says "There is no writing anywhere in the picture." (check_prompt with mode frames first). Shots under about 4.1 s render 5.17 s from the first frame (write the action to start at once) and are trimmed to fit; shots over about 18 s can't be one take, so keep them. still: the first frame with a slow push. keep: the original footage. own: the person's own clip (file). replace: keep it here and remake it on the Replace page (up to 14 s). swap: what changes, for the frames. Saving resets both approvals. Then show the person the plan with the GPU time (about 3-5 min per H3 shot) and wait for their OK.`, {
  rebuildId: z.string(),
  plan: z.object({
    swap: rebuildSwap.nullable().optional().describe('null: no swap. Left out: the one given to rebuild_read.'),
    shots: z.array(z.object({ index: z.number().int().min(1), route: z.enum(REBUILD_ROUTES), prompt: z.string().optional(), character: z.string().optional().describe('none, or a character preset id; write {char} in the prompt'), file: z.string().optional().describe('own: the clip'), note: z.string().optional() })),
    notes: z.string().optional()
  })
}, ({ rebuildId, plan }) => rebuildSummary(rebuilds.savePlan(rebuildId, plan.swap === undefined ? plan : { ...plan, swap: rebuildSwapOf(plan.swap) })))
tool('rebuild_voice', `Rebuild's voice swap, after the plan (before make_rebuild_shots, which makes it itself when it's missing): the person painted in says the source's own words, at the same moments, in their saved voice (the plan's swap.voiceId, or set voiceId here; null keeps the original voice). Splits the voice from the room sound when the voice splitter is set up (otherwise the room dips under the new lines), hears the words and their times with Whisper across the whole video, works out who says each line, says each of the swapped person's lines in their voice fitted to its time, mixes the track and has Whisper hear each new line back. Each remade shot is then rendered with its piece of the voices so the lips follow it, and rebuild_first_cut puts the track on A1. Returns every line (start, end, words, swapped, fit warning, heard back) and the track: show the person before rendering. Change a line with phrases: [{ index, text?, swap?, again? }]. Speech only: a sung source keeps its singing (say so). Needs the voice engine (voice_status); about a minute for a 30 s video.`, {
  rebuildId: z.string(),
  voiceId: z.string().nullable().optional().describe('Set the swap\'s voice first (null: keep the original voice)'),
  name: z.string().optional(),
  phrases: z.array(z.object({ index: z.number().int(), text: z.string().optional(), swap: z.boolean().optional(), again: z.boolean().optional() })).optional(),
  rehear: z.boolean().default(false)
}, async ({ rebuildId, voiceId, name, phrases, rehear }) => {
  if (voiceId !== undefined) {
    if (voiceId) voices.get(voiceId)
    rebuilds.setSwapVoice(rebuildId, { voiceId, name })
  }
  let r = rebuilds.get(rebuildId)
  if (!rebuilds.voice.wanted(r)) return { rebuildId, voice: null, note: 'The swap has no voice: the original voice stays. Give voiceId (list_voices) to swap it.' }
  if (phrases?.length) for (const p of phrases) r = await rebuilds.setPhrase(rebuildId, p.index, p)
  else r = await rebuilds.makeVoice(rebuildId, { rehear })
  const v = r.voice
  return { rebuildId, mode: v.mode === 'split' ? 'room sound kept' : 'room sound dips under the new voice (the voice splitter is not set up)', language: v.language, track: v.track, lines: v.phrases.map((p, index) => ({ index, start: p.start, end: p.end, words: p.text, swapped: !!p.swap, at: p.at, stretch: p.tempo, warn: p.warn, heardBack: p.heard, match: p.match })) }
})
tool('approve_rebuild_plan', 'Record that the person approved the rebuild plan. Only call this after they said yes to it.', { rebuildId: z.string() }, ({ rebuildId }) => rebuildSummary(rebuilds.approvePlan(rebuildId)))
sizzleTool('make_rebuild_frames', "Rebuild, step 4: the frames each H3 shot starts (and ends) on. Writing is painted out (H3 copies any it sees) and the swap painted in, with the picture editor on this PC (Qwen Image 2.1, Flux.2 or Flux 3 Klein), both ends with one seed. A shot with no writing and no swap keeps its own frames. Free and local; about 30-60 s a frame. Needs the plan's OK. Returns before/after pictures: look at them, show the person, and wait for their OK. only: just these shots again.", { rebuildId: z.string(), only: z.array(z.number().int().min(1)).optional() }, async ({ rebuildId, only }) => {
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  const r = await rebuilds.makeFrames(rebuildId, { only: only || null })
  const aspect = r.source.width / r.source.height
  const pictures = []
  for (const [index, f] of Object.entries(r.frames)) {
    if (only && !only.includes(Number(index))) continue
    const files = [f.original.first, f.first, ...(f.last ? [f.original.last, f.last] : [])]
    pictures.push(await sizzlePicture(files, { width: aspect >= 1 ? 360 : 200, tile: [files.length, 1], aspect }))
  }
  return { pictures, ...rebuildSummary(r) }
})
tool('approve_rebuild_frames', 'Record that the person approved the frames. Only call this after they looked at them and said yes.', { rebuildId: z.string() }, ({ rebuildId }) => rebuildSummary(rebuilds.approveFrames(rebuildId)))
tool('make_rebuild_shots', "Rebuild, step 5: render the H3 shots from the approved frames: two previews each (three with a swap). Free and local, but it takes the GPU for a while (about 2-3 min per shot). Poll get_rebuild; when a shot's take says pick, look at its previews (grab_frame) and pass picks: [{index, candidate}] here; each picked preview is finished at 1 MP. A failed shot renders again when this is called again.", { rebuildId: z.string(), picks: z.array(z.object({ index: z.number().int().min(1), candidate: z.number().int().min(1).max(3) })).optional() }, async ({ rebuildId, picks }) => {
  for (const p of picks || []) rebuilds.pick(rebuildId, p.index, p.candidate)
  if (readSettings(BASE).target !== 'cloud') await voices.release()
  await rebuilds.makeShots(rebuildId)
  return rebuildSummary(await rebuilds.refresh(rebuildId))
})
tool('rebuild_first_cut', "Rebuild, step 6: put every shot back in its slot in an IV Studio Edit: new takes retimed into their slots (V1, their own sound muted), kept shots as the original footage, stills with a slow push, the captions as titles (T1) and, on A1, the new voice track when the swap has a voice (rebuild_voice), else the original sound as a guide. Returns the edit's id (get_edit, edit_timeline and export_edit work on it), what's still original and warnings: pass them on (a guide sound has to be replaced before they publish; shots not remade where the new voice talks).", { rebuildId: z.string() }, ({ rebuildId }) => rebuilds.firstCut(rebuildId))
tool('get_rebuild', "A rebuild, brought up to date: its shots with their readings, routes and H3 lengths, the plan and approvals, each H3 shot's frames and take (previews, pick, finish, final file), and the edit. Call it to move rendering along.", { rebuildId: z.string() }, async ({ rebuildId }) => rebuildSummary(await rebuilds.refresh(rebuildId)))
tool('list_rebuilds', 'Rebuilds, newest first: name, status (reading, planning, approved, frames, rendering, ready, editing), shots and length.', {}, () => ({ items: rebuilds.list() }))
tool('delete_rebuild', 'Delete a rebuild and its frames, takes and cut pieces (renders in Shots and the Edit stay). Ask the person first.', { rebuildId: z.string() }, ({ rebuildId }) => rebuilds.remove(rebuildId))

// ---------- LoRAs: Civitai's H3 LoRAs and the ones on this PC ----------
// Downloads use CIVITAI_API_KEY from this server's environment (the app keeps its own key encrypted).
// Mature LoRAs only when the person has turned them on in the app (Settings > Civitai).
const civitai = new Civitai({ dataDir: DATA, comfy: new Comfy(readSettings(BASE).comfyUrl), key: () => process.env.CIVITAI_API_KEY || null, mature: () => !!readSettings(BASE).civitaiMature })
const FAMILY_IDS = LORA_FAMILIES.map((f) => f.id)
const FAMILY_HELP = LORA_FAMILIES.map((f) => `${f.id} (${f.label}: ${f.uses})`).join('; ')
tool('search_loras', `Search Civitai for LoRAs for one of IV Studio's model families (styles, looks, motion, speed): ${FAMILY_HELP}; or all. Defaults to MiniMax H3. Returns cards: name, file size, downloads, trigger words, preview clip URLs and whether it's installed. tag: ${LORA_TAGS.filter(([t]) => t).map(([t]) => t).join(', ')}. Real-person LoRAs are never returned; mature ones only if the person turned them on in the app.`, {
  query: z.string().optional(),
  tag: z.string().optional(),
  sort: z.enum(LORA_SORTS).default(LORA_SORTS[0]),
  cursor: z.string().optional().describe('next from the previous page'),
  limit: z.number().int().min(1).max(50).default(12),
  family: z.enum([...FAMILY_IDS, 'all']).default('h3')
}, (a) => civitai.search(a))
tool('get_lora', 'One Civitai LoRA in full: versions (each with its file, trigger words and preview clips), licence (commercial use, credit) and the maker’s notes.', { modelId: z.number().int() }, ({ modelId }) => civitai.model(modelId))
tool('download_lora', 'Download a Civitai LoRA version into ComfyUI’s loras folder (Civitai/<model>/ for H3, Civitai/<family>/<model>/ for the others), checked against Civitai’s SHA-256. Needs CIVITAI_API_KEY in this server’s environment; ask the person first, and check the licence (get_lora) for commercial work. Returns the LoRA name (use it in generate_previews extraLoras for H3, make_image loras for picture families), its family and its trigger words.', { modelId: z.number().int(), versionId: z.number().int().optional() }, (a) => civitai.download(a))
// Settings — ComfyUI — Manage its ComfyUI remotely: a ComfyUI on another of the person’s own PCs that has
// ComfyUI-Manager installed, which downloads its models there. Same rule the app uses (main/index.js), and never for a
// cloud ComfyUI.
const remoteManageOn = () => { const s = readSettings(BASE); return s.target !== 'cloud' && s.comfyRemoteManage === true && !isLocalUrl(s.comfyUrl) }

// the Recommended shelf: tested H3 LoRAs, pinned to one file and checked by SHA-256 (recommended.js)
let recInstaller = null
const recNames = () => new Comfy(readSettings(BASE).comfyUrl).objectInfo('LoraLoaderModelOnly').then((i) => i.LoraLoaderModelOnly?.input?.required?.lora_name?.[0] || [], () => [])
tool('recommended_loras', "The LoRAs page's Recommended shelf: tested MiniMax H3 LoRAs with what each does, the modes it works in, how to prompt it, its trigger word, suggested strength, licence and maker's page, and whether it's already in this PC's ComfyUI (onDisk: its name for generate_previews extraLoras). Turnaround is for make_turnaround only; it breaks motion in a normal shot.", {}, async () => {
  const onDisk = recommendedOnDisk(await recNames())
  return { items: RECOMMENDED.map((r) => ({ ...r, onDisk: onDisk[r.id] || null, download: recInstaller?.status()?.[r.id] || null })) }
})
tool('download_recommended_lora', "Download one Recommended LoRA (recommended_loras id) into this PC's ComfyUI, loras/MiniMax H3/Recommended, checked against its pinned SHA-256. Ask the person first. Returns at once; call recommended_loras to follow it.", { id: z.string() }, ({ id }) => {
  recInstaller ||= new ModelInstaller({ comfy: new Comfy(readSettings(BASE).comfyUrl), manifest: recommendedManifest(), remoteManage: remoteManageOn })
  return recInstaller.enqueue([id])[id]
})
const turnarounds = new Turnarounds({ dataDir: DATA, studio: () => studio })
tool('make_turnaround', "A turnaround sheet: five views of a character turning around, from their face picture (characterId) or any picture of them, with matlod's Turnaround LoRA and the H3 Contact Sheet nodes (turnaround_status says if both are here). size is per view: 512 (about a minute on a 4090), 768 or 1024. strength defaults to 1.3, which turns front, three-quarter, profile; 1 barely turns. Each sheet gets a new seed unless one is given; some seeds roll the camera sideways instead of turning, so look at the views and make another if it tilts. Waits for the render and returns the five view files and a strip.", { characterId: z.string().optional(), picture: z.string().optional(), size: z.number().int().optional(), seed: z.number().int().optional(), strength: z.number().min(0.5).max(1.6).optional() }, ({ characterId, picture, size, seed, strength }) => turnarounds.make({ characterId, picture, size, seed, strength }))
tool('turnaround_status', 'Whether turnaround sheets can be made here: the H3 Contact Sheet nodes (install_node_packs, then restart ComfyUI) and the Turnaround LoRA (download_recommended_lora rec-turnaround). Also lists the sheets made, for a character when characterId is given.', { characterId: z.string().optional() }, async ({ characterId }) => ({ ...(await turnarounds.status()), sheets: turnarounds.list(characterId || null) }))
tool('list_my_loras', `The LoRAs ComfyUI can load, with what IV Studio knows about each: its model family (${FAMILY_IDS.join(', ')}, or null when unknown), Civitai name, trigger words, preview, and the person’s favourite and default strength. family narrows the list; h3Only is the old switch for family h3.`, { family: z.enum([...FAMILY_IDS, 'all']).optional(), h3Only: z.boolean().optional() }, async ({ family, h3Only }) => {
  const want = family || (h3Only === false ? 'all' : 'h3')
  return { items: (await civitai.yours()).filter((x) => want === 'all' || x.family === want) }
})
tool('set_lora_family', `Say which model family an installed LoRA is for, when IV Studio guessed wrong or couldn't tell (family null puts it back to the guess). One of: ${FAMILY_IDS.join(', ')}.`, { name: z.string(), family: z.enum(FAMILY_IDS).nullable() }, ({ name, family }) => civitai.setPrefs(name, { family }))
tool('identify_lora', 'Find an installed LoRA on Civitai by its file’s SHA-256 (name from list_my_loras): its Civitai name, base model, trigger words and a preview. Takes a few seconds per GB.', { name: z.string() }, ({ name }) => civitai.identify(name))

const catalog = new CharacterCatalog({ studio, voices, resourcesDir: resourcesDir() })
tool('list_ready_characters', "IV Studio's ready-made characters (Tess, Theo…): who they are, their face picture's path, and whether they're downloaded and usable.", {}, () => catalog.list())
tool('install_ready_character', 'Download a ready-made character (its LoRA, about 150 MB, into ComfyUI) and add it as a character preset.', { id: z.string() }, async ({ id }) => (await catalog.install(id)).find((c) => c.id === id))
tool('delete_character', 'Remove a character preset (the LoRA file stays). Ask the person first.', { id: z.string() }, ({ id }) => {
  const list = studio.characters()
  if (!list.some((c) => c.id === id)) throw new Error(`No character ${id}.`)
  return studio.saveCharacters(list.filter((c) => c.id !== id))
})

server.connect(new StdioServerTransport()).catch((err) => {
  console.error('IV Studio MCP server failed to start:', err)
  process.exit(1)
})
