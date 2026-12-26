import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { CLAUDE_MODELS, codexConfigured } from './harness.js'
import { priceShort } from './openrouter.js'

// The chat's model picker (ChatPanel.jsx ModelPicker): every model each agent can chat on, and the options each one
// really has. Claude Code takes --effort (low to max) on any model. Each Codex model lists its own efforts and speeds in
// Codex's models cache (the same list Codex's own picker shows). Hermes lists the models of every provider the person
// set up in it (hermesacp.js). Local AI is any model in the person's Ollama that can use tools. OpenRouter is any of its
// models that can, on the person's own key (openrouter.js).
// The chat's choices are kept apart from the prompt writer's (claudeModel, codexModel): settings.chatModels =
// { claude: { model, effort }, codex: { model, effort, speed }, hermes: { model }, openrouter: { model } }. Nothing chosen yet falls back to the writer's model,
// as the chat did before it had a picker.

export const EFFORT_LABELS = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' }
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
// IV Studio ran every Codex chat at medium before the picker: still the default
export const CODEX_DEFAULT_EFFORT = 'medium'
// "persistent" keeps a model working for hours; a chat turn stops at 45 minutes (agentchat.js TURN_LIMIT_MS)
const CODEX_SKIP_EFFORTS = new Set(['persistent'])

const codexHome = (env, home) => env.CODEX_HOME || path.join(home, '.codex')

// Codex's models, as its cache lists them, with the efforts and speeds each one takes. [] with no cache yet.
export function codexChatModels(env = process.env, home = os.homedir()) {
  let list = []
  try {
    const cache = JSON.parse(fs.readFileSync(path.join(codexHome(env, home), 'models_cache.json'), 'utf8'))
    list = (cache.models || []).filter((m) => m && m.slug && m.visibility !== 'hide')
  } catch {
    return []
  }
  return list.map((m) => ({
    id: m.slug,
    name: m.display_name || m.slug,
    efforts: (m.supported_reasoning_levels || [])
      .map((l) => (typeof l === 'string' ? { id: l } : { id: l.effort, about: l.description || '' }))
      .filter((l) => l.id && EFFORT_LABELS[l.id] && !CODEX_SKIP_EFFORTS.has(l.id))
      .map((l) => ({ ...l, name: EFFORT_LABELS[l.id] })),
    defaultEffort: m.default_reasoning_level || null,
    speeds: (m.service_tiers || []).filter((t) => t && t.id && t.name).map((t) => ({ id: t.id, name: t.name, about: t.description || '' }))
  }))
}

// Has Codex fetch its model list again: its app server answers model/list and writes the models cache read above, so a
// model that came out today shows without opening Codex first. Nothing is sent to a model. True when it answered.
export function refreshCodexModels(exe, { env = process.env, timeoutMs = 15000, spawnFn = spawn } = {}) {
  return new Promise((resolve) => {
    const shell = process.platform === 'win32' && /\.cmd$/i.test(exe)
    let child
    try {
      child = spawnFn(shell ? `"${exe}"` : exe, ['app-server'], { env, shell, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    } catch {
      return resolve(false)
    }
    let buf = ''
    const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`)
    const done = (ok) => {
      clearTimeout(timer)
      resolve(ok)
      // a moment to write its cache, then its input closes and it leaves
      setTimeout(() => {
        try {
          child.stdin.end()
        } catch {}
        setTimeout(() => child.exitCode == null && child.kill(), 2000).unref?.()
      }, 300)
    }
    const timer = setTimeout(() => done(false), timeoutMs)
    child.on('error', () => done(false))
    child.on('close', () => done(false))
    child.stdin.on('error', () => {})
    child.stdout.on('data', (d) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        let m = null
        try {
          m = JSON.parse(line)
        } catch {
          continue
        }
        if (m.id === 1) (send({ method: 'initialized' }), send({ id: 2, method: 'model/list', params: { limit: 100 } }))
        else if (m.id === 2) done(!m.error)
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'iv-studio', title: 'IV Studio', version: '1' } } })
  })
}
// When Codex last wrote its list, or 0
export function codexModelsAt(env = process.env, home = os.homedir()) {
  try {
    return fs.statSync(path.join(codexHome(env, home), 'models_cache.json')).mtimeMs
  } catch {
    return 0
  }
}

// The person's Hermes list, kept in the data folder (it takes Hermes up to half a minute to answer): { at, current, models }
const hermesFile = (dir) => path.join(dir, 'hermes-models.json')
export function readHermesModels(dir) {
  try {
    const h = JSON.parse(fs.readFileSync(hermesFile(dir), 'utf8'))
    return Array.isArray(h.models) ? { at: h.at || 0, current: h.current || '', models: h.models } : null
  } catch {
    return null
  }
}
export function saveHermesModels(dir, { current, models = [] }, now = Date.now()) {
  if (!models.length) return readHermesModels(dir)
  const next = { at: now, current: current ?? readHermesModels(dir)?.current ?? '', models }
  fs.writeFileSync(hermesFile(dir), JSON.stringify(next))
  return next
}

const plain = { efforts: [], defaultEffort: null, speeds: [] }
// Every model the picker shows, grouped by agent. installed: which agents are on this PC (chat:status).
// ollamaModels: names in the person's Ollama, or { name, tools } (tools false: it can't work IV Studio, shown but off).
// hermes: readHermesModels(). openrouter: { hasKey, models } (chatModelsOf); without a key the group only asks for one.
export function chatModelGroups({ installed = {}, ollamaModels = [], hermes = null, openrouter = null, env = process.env, home = os.homedir() } = {}) {
  const groups = []
  const claudeEfforts = CLAUDE_EFFORTS.map((id) => ({ id, name: EFFORT_LABELS[id] }))
  if (installed.claude)
    groups.push({
      engine: 'claude',
      models: CLAUDE_MODELS.map((m) => ({ id: m.id, name: m.id ? m.name.replace(/^Claude /, '') : 'Your Claude default', efforts: claudeEfforts, defaultEffort: null, speeds: [] }))
    })
  if (installed.codex) {
    const configured = codexConfigured(env, home)
    const models = codexChatModels(env, home)
    const fallback = models.find((m) => m.id === configured)
    groups.push({
      engine: 'codex',
      models: [{ id: '', name: configured ? `Your ChatGPT default (${configured})` : 'Your ChatGPT default', efforts: fallback?.efforts || [], defaultEffort: fallback?.defaultEffort || null, speeds: fallback?.speeds || [] }, ...models]
    })
  }
  if (installed.hermes) {
    const now = hermes?.models.find((m) => m.id === hermes.current)
    groups.push({ engine: 'hermes', models: [{ id: '', name: now ? `Your Hermes default (${now.name})` : 'Your Hermes default', ...plain }, ...(hermes?.models || []).map((m) => ({ ...m, ...plain }))] })
  }
  if (installed.local)
    groups.push({
      engine: 'local',
      models: [{ id: '', name: 'Same as the prompt writer', ...plain }, ...ollamaModels.map((m) => (typeof m === 'string' ? { name: m } : m)).map((m) => ({ id: m.name, name: m.name, ...plain, ...(m.tools === false ? { off: 'Can’t use IV Studio’s tools' } : {}) }))]
    })
  if (openrouter)
    groups.push({
      engine: 'openrouter',
      needsKey: !openrouter.hasKey,
      models: openrouter.hasKey
        ? (openrouter.models || []).map((m) => {
            const [by, ...rest] = String(m.name).split(': ')
            return { id: m.id, name: rest.length ? rest.join(': ') : m.name, by: rest.length ? by : '', price: priceShort(m), ...plain }
          })
        : []
    })
  return groups
}

// What the chat runs on now for an agent: { model, effort, speed }. effort '' lets Claude Code use its own; Codex
// runs at medium unless another effort was picked.
export function chatChoice(settings = {}, engine) {
  const c = (settings.chatModels || {})[engine] || {}
  if (engine === 'claude') return { model: c.model ?? settings.claudeModel ?? '', effort: c.effort || '', speed: '' }
  if (engine === 'codex') return { model: c.model ?? settings.codexModel ?? '', effort: c.effort || CODEX_DEFAULT_EFFORT, speed: c.speed || '' }
  if (engine === 'local') return { model: settings.localChatModel || '', effort: '', speed: '' }
  if (engine === 'openrouter') return { model: c.model ?? settings.openrouterModel ?? '', effort: '', speed: '' }
  return { model: c.model ?? settings.hermesModel ?? '', effort: '', speed: '' }
}

// A pick from the picker, checked against what that model really takes. Returns the settings patch to save.
// model: one of the group's ids. effort / speed: one the model lists, or '' for its default. Throws on anything else.
export function choicePatch(settings = {}, { engine, model = '', effort = '', speed = '' } = {}, groups = []) {
  const group = groups.find((g) => g.engine === engine)
  if (!group) throw new Error('That agent isn’t on this PC.')
  const m = group.models.find((x) => x.id === model)
  if (!m) throw new Error('That model isn’t available any more. Refresh models and pick again.')
  if (m.off) throw new Error(`${m.name} can’t use IV Studio’s tools, so it can’t run the chat.`)
  if (effort && !m.efforts.some((e) => e.id === effort)) throw new Error(`${m.name} doesn’t take that effort.`)
  if (speed && !m.speeds.some((s) => s.id === speed)) throw new Error(`${m.name} doesn’t have that speed.`)
  if (engine === 'local') return { localChatModel: model }
  const all = { ...(settings.chatModels || {}) }
  all[engine] = engine === 'claude' ? { model, effort } : engine === 'codex' ? { model, effort, speed } : { model }
  return { chatModels: all }
}

