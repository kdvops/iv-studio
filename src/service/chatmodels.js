import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CLAUDE_MODELS, codexConfigured } from './harness.js'

// The chat's model picker (ChatPanel.jsx ModelPicker): every model each agent can chat on, and the options each one
// really has. Claude Code takes --effort (low to max) on any model. Each Codex model lists its own efforts and speeds in
// Codex's models cache (the same list Codex's own picker shows). Hermes chats on the model set in Hermes. Local AI is
// any model in the person's Ollama.
// The chat's choices are kept apart from the prompt writer's (claudeModel, codexModel): settings.chatModels =
// { claude: { model, effort }, codex: { model, effort, speed } }. Nothing chosen yet falls back to the writer's model,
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

// Every model the picker shows, grouped by agent. installed: which agents are on this PC (chat:status).
// ollamaModels: names in the person's Ollama.
export function chatModelGroups({ installed = {}, ollamaModels = [], env = process.env, home = os.homedir() } = {}) {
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
  if (installed.hermes) groups.push({ engine: 'hermes', models: [{ id: '', name: 'Your Hermes model', efforts: [], defaultEffort: null, speeds: [], fixed: true }] })
  if (installed.local) groups.push({ engine: 'local', models: [{ id: '', name: 'Same as the prompt writer', efforts: [], defaultEffort: null, speeds: [] }, ...ollamaModels.map((n) => ({ id: n, name: n, efforts: [], defaultEffort: null, speeds: [] }))] })
  return groups
}

// What the chat runs on now for an agent: { model, effort, speed }. effort '' lets Claude Code use its own; Codex
// runs at medium unless another effort was picked.
export function chatChoice(settings = {}, engine) {
  const c = (settings.chatModels || {})[engine] || {}
  if (engine === 'claude') return { model: c.model ?? settings.claudeModel ?? '', effort: c.effort || '', speed: '' }
  if (engine === 'codex') return { model: c.model ?? settings.codexModel ?? '', effort: c.effort || CODEX_DEFAULT_EFFORT, speed: c.speed || '' }
  if (engine === 'local') return { model: settings.localChatModel || '', effort: '', speed: '' }
  return { model: settings.hermesModel || '', effort: '', speed: '' }
}

// A pick from the picker, checked against what that model really takes. Returns the settings patch to save.
// model: one of the group's ids. effort / speed: one the model lists, or '' for its default. Throws on anything else.
export function choicePatch(settings = {}, { engine, model = '', effort = '', speed = '' } = {}, groups = []) {
  const group = groups.find((g) => g.engine === engine)
  if (!group) throw new Error('That agent isn’t on this PC.')
  const m = group.models.find((x) => x.id === model)
  if (!m) throw new Error('That model isn’t available any more. Refresh models and pick again.')
  if (effort && !m.efforts.some((e) => e.id === effort)) throw new Error(`${m.name} doesn’t take that effort.`)
  if (speed && !m.speeds.some((s) => s.id === speed)) throw new Error(`${m.name} doesn’t have that speed.`)
  if (engine === 'local') return { localChatModel: model }
  if (engine === 'hermes') return {}
  const all = { ...(settings.chatModels || {}) }
  all[engine] = engine === 'claude' ? { model, effort } : { model, effort, speed }
  return { chatModels: all }
}

