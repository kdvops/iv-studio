// The prompt writers a person can pick, shared by Settings → Prompt writer and the Incognito intro (IncognitoIntro.jsx):
// [id, name, line, what it says when it isn't ready]
export const WRITER_CHOICES = [
  ['local', 'Local', 'Free · your own Ollama', 'Not installed'],
  ['claude', 'Claude', 'Your Claude plan', 'Not installed'],
  ['codex', 'ChatGPT', 'Your ChatGPT plan', 'Not installed'],
  ['hermes', 'Hermes', 'Your own Hermes and its model', 'Not installed'],
  ['openai', 'OpenAI-compatible', 'Your own server or API', 'Needs setting up'],
  ['openrouter', 'OpenRouter', 'Gemini, Claude, GPT and more · your key', 'Needs a key'],
  ['contextir', 'Context IR', 'MiniMax · paid per prompt', 'Needs a key']
]

// Whether a writer still needs something before it can write: settings from settings.get(), status from
// prompts.status() (null while it loads: then only what the settings show is counted).
export function writerMissing(id, settings, status) {
  if (id === 'local') return !!status && !status.installed
  if (id === 'contextir') return !settings.hasComfyKey
  if (id === 'openai') return !settings.openaiUrl || !settings.openaiModel
  if (id === 'openrouter') return !settings.hasOpenrouterKey || !settings.openrouterModel
  return !!status && !status.harnesses?.[id]?.installed
}
