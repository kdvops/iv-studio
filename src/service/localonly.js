// Local only (Settings → Incognito, and the Incognito intro's "Keep everything on this PC"): while IV Studio is in
// Incognito with it on, nothing IV Studio does sends a prompt, a picture or a file to another computer.
//
// It's decided in one place per process: installLocalOnly() wraps the process's fetch (every web request the main
// process and the MCP server make goes through it: cloud ComfyUI, RunPod, Modal, Comfy Cloud, fal.ai, Higgsfield's API,
// OpenRouter, an OpenAI-compatible server or Ollama somewhere else, Civitai and Hugging Face searches and downloads,
// the newsletter). Only this PC's own addresses (localhost, 127.x, ::1) pass. The things that
// don't go through fetch ask checkLocalOnly() themselves: the prompt writers and chat agents that run as programs
// (Claude Code, Codex, Hermes), Higgsfield's own CLI, ComfyUI graphs with paid partner nodes (ComfyUI would make that
// call, not IV Studio) and the app's own update check. The window's web requests are held by the main process too
// (localonly guard on its session). Blocked steps throw a plain message that names what was stopped.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Hosts that count as this PC
export function isThisPc(url) {
  try {
    const u = typeof url === 'string' ? new URL(url) : url
    const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h) || h === '0.0.0.0'
  } catch {
    return false
  }
}

// What a blocked address is, in the words the app uses for it
const NAMES = [
  [/(^|\.)cloud\.comfy\.org$/, 'Comfy Cloud'],
  [/(^|\.)comfy\.org$/, 'Comfy credits (Comfy.org)'],
  [/(^|\.)runpod\.(io|net|ai)$/, 'RunPod'],
  [/(^|\.)modal\.(run|com)$/, 'Modal'],
  [/higgsfield/, 'Higgsfield'],
  [/(^|\.)fal\.(run|ai|media)$/, 'fal.ai'],
  [/(^|\.)openrouter\.ai$/, 'OpenRouter'],
  [/(^|\.)civitai\.com$/, 'Civitai'],
  [/(^|\.)(huggingface\.co|hf\.co)$/, 'Hugging Face'],
  [/(^|\.)supabase\.co$|infinitevariance/, 'The IV Newsletter'],
  [/(^|\.)(github\.com|githubusercontent\.com)$/, 'GitHub'],
  [/(^|\.)anthropic\.com$/, 'Claude'],
  [/(^|\.)openai\.com$/, 'ChatGPT'],
  [/(^|\.)minimax/, 'MiniMax']
]
// IV Cloud shares its host with the newsletter (the IVAI project on Supabase): its API (iv-cloud-*) and the signed
// links of its storage bucket (ivc) are told apart by the path
const IV_CLOUD_PATH = /^\/functions\/v1\/iv-cloud-|^\/storage\/v1\/object\/(?:upload\/)?(?:sign|public|authenticated)\/ivc\//
export function offPcName(url) {
  try {
    const u = typeof url === 'string' ? new URL(url) : url
    const h = u.hostname.toLowerCase()
    if (/(^|\.)supabase\.co$/.test(h) && IV_CLOUD_PATH.test(u.pathname)) return 'IV Cloud'
    return NAMES.find(([rx]) => rx.test(h))?.[1] || h
  } catch {
    return String(url)
  }
}

export const LOCAL_ONLY_CODE = 'LOCAL_ONLY'
export function localOnlyMessage(what) {
  return `Local only is on in Incognito: ${what} runs on another computer. Turn Local only off in Settings → Incognito to use it.`
}
export function localOnlyError(what) {
  return Object.assign(new Error(localOnlyMessage(what)), { code: LOCAL_ONLY_CODE, localOnly: true, what })
}

// Whether Local only is in force: Incognito is on in this run and the setting is on
export const localOnlyOn = (settings, incognito) => !!incognito && !!settings?.incognitoLocalOnly

let active = () => false
let onBlocked = null
// Throws the plain message when Local only is on. what: the thing that would leave this PC ("Claude Code").
export function checkLocalOnly(what) {
  if (!active()) return
  const err = localOnlyError(what)
  try {
    onBlocked?.(err)
  } catch {}
  throw err
}
export const localOnlyActive = () => !!active()

// The writers and chat engines that send prompts off this PC, for the intro's dimming and the main process's checks.
// openai: only when its address is this PC. hermes: only when Hermes' own config points its model at this PC.
export function writerGoesOnline(engine, settings = {}, { hermesLocal = false } = {}) {
  if (engine === 'local') return !!settings.ollamaUrl && !isThisPc(settings.ollamaUrl)
  if (engine === 'openai') return !isThisPc(settings.openaiUrl || '')
  if (engine === 'hermes') return !hermesLocal
  return ['claude', 'codex', 'openrouter', 'contextir'].includes(engine)
}

// Hermes writes on the model set in Hermes itself. It counts as this PC only when its config.yaml names a base_url and
// every one it names is this PC (a local Ollama or llama.cpp). Unreadable or unset: it may be online, so it's blocked.
export function hermesIsLocal(env = process.env, home = os.homedir()) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const files = [env.HERMES_HOME && path.join(env.HERMES_HOME, 'config.yaml'), path.join(local, 'hermes', 'config.yaml'), path.join(home, '.hermes', 'config.yaml')].filter(Boolean)
  for (const f of files) {
    let text
    try {
      text = fs.readFileSync(f, 'utf8')
    } catch {
      continue
    }
    const urls = [...text.matchAll(/^\s*base_url\s*:\s*["']?([^"'\s#]+)/gim)].map((m) => m[1])
    return urls.length > 0 && urls.every((u) => isThisPc(u))
  }
  return false
}

// Exactly what Local only stops, for Settings and the notes (kept in step with the checks above)
export const LOCAL_ONLY_BLOCKS = [
  'Cloud renders: RunPod, Modal and Comfy Cloud',
  'Paid models: Higgsfield (API and plan), fal.ai, Comfy credits and partner nodes',
  'Online prompt writers and chat: Claude, ChatGPT (Codex), OpenRouter, Context IR, Hermes unless its model is on this PC, and an OpenAI-compatible server or Ollama that isn’t on this PC',
  'A ComfyUI on another computer',
  'Civitai and Hugging Face searches and downloads',
  'The newsletter and IV Studio’s own update check'
]

// The guard for this process. isActive: () => whether Local only is in force right now (read at each request, so a
// switch in Settings applies at once). blocked: (err) => told about each blocked step (the main process shows it).
export function installLocalOnly({ isActive, blocked = null } = {}) {
  active = typeof isActive === 'function' ? isActive : () => false
  onBlocked = blocked
  const real = globalThis.fetch?.__ivReal || globalThis.fetch
  if (!real) return
  const guarded = (input, init) => {
    if (active()) {
      let url = null
      try {
        url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input?.url)
      } catch {}
      if (url && /^(https?|wss?):$/.test(url.protocol) && !isThisPc(url)) {
        const err = localOnlyError(offPcName(url))
        try {
          onBlocked?.(err)
        } catch {}
        return Promise.reject(err)
      }
    }
    return real(input, init)
  }
  guarded.__ivReal = real
  globalThis.fetch = guarded
}

// For a session's webRequest (the window): whether a request must be cancelled
export function blocksRequest(url) {
  if (!active()) return false
  try {
    const u = new URL(url)
    return /^(https?|wss?):$/.test(u.protocol) && !isThisPc(u)
  } catch {
    return false
  }
}
