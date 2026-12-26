// The container's .env can pin where IV Studio looks for ComfyUI and which LLM writes and chats.
// An env value wins at every start: Settings still shows and edits the field, but the next start puts
// the env's value back. Leave a variable unset to let Settings decide. Unknown engine values are
// ignored (not pinned), so a typo degrades to the Settings choice instead of breaking the app.
//
// Secrets are NOT pinned here: the keys (IV_STUDIO_LLM_KEY / OPENAI_API_KEY /
// IV_STUDIO_OPENROUTER_KEY / COMFY_ORG_API_KEY / CIVITAI_API_KEY) are read where they are used.
export const ENV_SETTINGS = [
  ['IV_STUDIO_COMFY_URL', 'comfyUrl'], // the ComfyUI server address (default: http://127.0.0.1:8188)
  ['IV_STUDIO_CHAT_ENGINE', 'chatEngine'], // chat: claude | codex | hermes | local | openrouter
  ['IV_STUDIO_PROMPT_ENGINE', 'promptEngine'], // prompt writer: local | openai | openrouter | claude | codex | hermes | contextir
  ['IV_STUDIO_OPENAI_URL', 'openaiUrl'], // the OpenAI-compatible writer address (llama.cpp, vLLM, LM Studio, LiteLLM…)
  ['IV_STUDIO_OPENAI_MODEL', 'openaiModel'],
  ['IV_STUDIO_OLLAMA_URL', 'ollamaUrl'],
  ['IV_STUDIO_OLLAMA_MODEL', 'ollamaModel'],
  ['IV_STUDIO_OPENROUTER_MODEL', 'openrouterModel'],
  ['IV_STUDIO_CLAUDE_MODEL', 'claudeModel'],
  ['IV_STUDIO_CODEX_MODEL', 'codexModel'],
  ['IV_STUDIO_HERMES_MODEL', 'hermesModel'],
]
const ENGINES = {
  chatEngine: ['claude', 'codex', 'hermes', 'local', 'openrouter'],
  promptEngine: ['local', 'openai', 'openrouter', 'claude', 'codex', 'hermes', 'contextir'],
}
export function applyEnvSettings(settings) {
  let changed = false
  const out = { ...settings }
  for (const [env, field] of ENV_SETTINGS) {
    const v = (process.env[env] || '').trim()
    if (!v) continue
    const allowed = ENGINES[field]
    if (allowed && !allowed.includes(v)) continue
    if (out[field] !== v) { out[field] = v; changed = true }
  }
  return { settings: out, changed }
}
