// OpenRouter as a prompt writer (Matthew 2026-11-30: "openrouter for AI LLMs"; also GitHub #54, Gemini as a writer):
// one key from openrouter.ai reaches hundreds of models (Gemini, Claude, GPT, Qwen, Llama...) through OpenAI's chat
// API, so it writes through llm.js exactly like the OpenAI-compatible writer, with OpenRouter's address filled in.
// Settings → Providers holds the key (sealed by the app); Settings → Prompt writer → OpenRouter picks the model.
// Prices are OpenRouter's, per token, billed to the person's OpenRouter credits.

export const OPENROUTER_API = 'https://openrouter.ai/api/v1'
export const OPENROUTER_KEYS_PAGE = 'https://openrouter.ai/settings/keys'
// OpenRouter's app attribution headers (optional): they name IV Studio on the person's activity page
export const OPENROUTER_HEADERS = { 'HTTP-Referer': 'https://infinitevariance.ai/studio', 'X-Title': 'IV Studio' }

// The writer config llm.js reads (provider 'openai': OpenRouter speaks that API). key: the unsealed key.
export function openrouterLlm(settings = {}, key = '') {
  return { provider: 'openai', url: OPENROUTER_API, model: String(settings.openrouterModel || '').trim(), vision: !!settings.openrouterVision, key: String(key || '').trim(), headers: OPENROUTER_HEADERS }
}

const errorOf = async (r) => {
  const t = await r.text().catch(() => '')
  try {
    const j = JSON.parse(t)
    return String(j.error?.message || j.message || t).slice(0, 200)
  } catch {
    return t.slice(0, 200)
  }
}

// Checks a key without spending: GET /key answers with the key's label, limit and usage. A refused key throws with
// code 'bad_key'; no answer throws with code 'offline'.
export async function checkOpenrouterKey(key, { fetchFn = fetch, timeoutMs = 8000 } = {}) {
  const k = String(key || '').trim()
  if (!k) throw Object.assign(new Error('Paste your OpenRouter key first.'), { code: 'bad_key' })
  let r
  try {
    r = await fetchFn(`${OPENROUTER_API}/key`, { headers: { authorization: `Bearer ${k}`, ...OPENROUTER_HEADERS }, signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    throw Object.assign(new Error('OpenRouter didn’t answer. Check your connection.'), { code: 'offline' })
  }
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`OpenRouter refused that key: ${await errorOf(r)}`), { code: 'bad_key' })
  if (!r.ok) throw Object.assign(new Error(`OpenRouter answered ${r.status}: ${await errorOf(r)}`), { code: 'offline' })
  const d = (await r.json().catch(() => ({})))?.data || {}
  const num = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : null)
  return { label: d.label || null, limit: num(d.limit), remaining: num(d.limit_remaining), usage: num(d.usage), free: !!d.is_free_tier }
}

// The models OpenRouter offers for writing (text out), newest-named first within each maker, as
// [{ id, name, vision, context, inPrice, outPrice }] (USD per million tokens). The list is public: no key needed.
export async function openrouterModels({ fetchFn = fetch, timeoutMs = 10000 } = {}) {
  let r
  try {
    r = await fetchFn(`${OPENROUTER_API}/models`, { headers: OPENROUTER_HEADERS, signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    throw new Error('OpenRouter didn’t answer. Check your connection.')
  }
  if (!r.ok) throw new Error(`OpenRouter answered ${r.status}: ${await errorOf(r)}`)
  const list = (await r.json().catch(() => ({})))?.data || []
  return modelsOf(list)
}

export function modelsOf(list = []) {
  const perM = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e6 * 1000) / 1000 : null)
  return list
    .filter((m) => m?.id && (m.architecture?.output_modalities || ['text']).includes('text'))
    .map((m) => ({
      id: m.id,
      name: m.name || m.id,
      vision: (m.architecture?.input_modalities || []).includes('image'),
      tools: (m.supported_parameters || []).includes('tools'),
      created: Number(m.created) || 0,
      context: m.context_length || null,
      inPrice: perM(m.pricing?.prompt),
      outPrice: perM(m.pricing?.completion)
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

// The ones the chat can run on: they take tools (the chat works IV Studio through them) and answer straight away (batch
// ones answer hours later). Newest first.
export const chatModelsOf = (models = []) => models.filter((m) => m.tools && !/:batch$/.test(m.id)).sort((a, b) => b.created - a.created)

// The same in a row: "$4 / $20" (in / out per million tokens), "Free", or ''
export function priceShort(m) {
  const w = priceWords(m)
  return w.replace(' in / ', ' / ').replace(' out per million tokens', '')
}

// A model's price in words: "$0.30 / $2.50 per million tokens", "Free", or '' when unknown.
export function priceWords(m) {
  if (!m || m.inPrice == null || m.outPrice == null) return ''
  if (m.inPrice === 0 && m.outPrice === 0) return 'Free'
  const d = (v) => `$${v < 1 ? v.toFixed(2) : v.toFixed(2).replace(/\.00$/, '')}`
  return `${d(m.inPrice)} in / ${d(m.outPrice)} out per million tokens`
}
