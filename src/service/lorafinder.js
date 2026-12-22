// Find LoRAs with AI: the person says what they want in plain words ("80s anime look", "rainy neon city"), or uses
// what they're making in Create, and their own prompt writer (Settings → Prompt writer) helps find LoRAs for it.
//   1. plan: one writer call turns the request into the kind of LoRA, a few search words and a one-line look.
//   2. search: the LoRAs on this PC first (by name, Civitai name and trigger words), then Civitai (civitai.js search,
//      which already follows "Show mature LoRAs"), Hugging Face's public model search and, for H3, the Recommended
//      shelf. Everything is kept to LoRAs that fit the model the person renders with (civitai.js LORA_FAMILIES).
//   3. rank: one writer call puts the best ones first with one line each on why it fits. It sees only names, tags,
//      trigger words, downloads, likes and short notes: never a file it would have to download.
// Each writer call has a time limit. A writer that isn't set up stops the search with a message that points to
// Settings → Prompt writer; a slow one is skipped (the request's own words are searched, or results stay in search
// order). Context IR is paid per prompt and only writes H3 prompts, so it is never called here: the person is asked
// once whether to use the free local writer instead. In Incognito with Local only on, online searches are skipped
// and an online writer is swapped for a local one when one is set up, otherwise the matches are shown unranked.
// Nothing here downloads anything: Download stays the LoRAs page's own flow, behind its own click.
import { LORA_FAMILIES, familyById, familyOf } from './civitai.js'
import { noDashes } from './seedlint.js'

export const LORA_KINDS = ['style', 'character', 'concept', 'motion', 'lighting', 'camera', 'other']
export const PLAN_MS = 90000
export const RANK_MS = 90000
export const MAX_INSTALLED = 8
export const MAX_RANKED = 16
export const MAX_PICKS = 8
export const MAX_UNRANKED = 12
export const TIMEOUT_CODE = 'LORAFIND_TIMEOUT'

// ---------- the writer's two jobs ----------
export const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: LORA_KINDS },
    words: { type: 'array', items: { type: 'string' } },
    look: { type: 'string' }
  },
  required: ['kind', 'words', 'look']
}
export const RANK_SCHEMA = {
  type: 'object',
  properties: { picks: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, why: { type: 'string' } }, required: ['id', 'why'] } } },
  required: ['picks']
}

const modelLine = (family) => {
  const f = familyById(family)
  return f ? `${f.label}, a ${f.kind === 'video' ? 'video' : 'picture'} model` : 'the model they render with'
}

export function planSystem(family) {
  return `You help someone find LoRAs for ${modelLine(family)}. A LoRA is a small add-on file that gives the model a style, a character, a concept, a kind of motion, a lighting look or a camera move.
Turn their request into a search plan. Answer with JSON only, in the shape you are given:
- kind: the one kind of LoRA that would do it: style, character, concept, motion, lighting, camera or other.
- words: one to four short search phrases, one to three words each, the way LoRA names and tags on Civitai and Hugging Face say it, most likely first. Plain English. Leave out model names and the word LoRA.
- look: one short sentence that says what a good LoRA for this does.
Never name a real person. Don't use long dashes.`
}

export function planUser({ request, context }) {
  const lines = [`Request: ${String(request || '').trim()}`]
  if (context && String(context).trim() && String(context).trim() !== String(request || '').trim()) lines.push(`What they're making now: ${String(context).trim().slice(0, 1200)}`)
  return lines.join('\n')
}

export function rankSystem(family) {
  return `You pick LoRAs for someone using ${modelLine(family)}. You get their request, what a good LoRA would do, and a list of LoRAs found for it: where each is from, its name, tags, trigger words, downloads and likes, and a short note. Judge only from what the list says.
Answer with JSON only, in the shape you are given: picks, best first, at most ${MAX_PICKS}. Each pick is { id, why }: id exactly as the list gives it, and why one plain sentence of under 20 words that says why it fits the request.
Leave out LoRAs that don't fit. When two fit about as well, put the one already on this PC first. Don't use long dashes.`
}

const SOURCE_WORDS = { yours: 'On this PC', recommended: 'Recommended (tested with H3)', civitai: 'Civitai', hf: 'Hugging Face' }
const K = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n || 0))
// One line per LoRA for the ranking call. Each LoRA gets a short id (c1, c2...) that the answer must give back.
export function rankUser({ request, plan, candidates }) {
  const rows = candidates.map((c) => {
    const bits = [`${c.id}: ${SOURCE_WORDS[c.source] || c.source}`, c.name]
    if (c.tags?.length) bits.push(`tags: ${c.tags.slice(0, 6).join(', ')}`)
    if (c.triggers?.length) bits.push(`trigger words: ${c.triggers.slice(0, 4).join(', ')}`)
    if (c.downloads || c.likes) bits.push(`${K(c.downloads)} downloads, ${K(c.likes)} likes`)
    if (c.about) bits.push(c.about.slice(0, 200))
    return bits.join(' | ')
  })
  return [`Request: ${String(request || '').trim()}`, plan?.look ? `A good LoRA: ${plan.look}` : '', '', 'LoRAs found:', ...rows].filter((x, i) => x || i === 2).join('\n')
}

// ---------- reading the writer's answers ----------
// The JSON object in a reply: code fences, <think> blocks and words around it are dropped. null when there's none.
export function readJson(raw) {
  if (raw && typeof raw === 'object') return raw
  const t = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, '')
  try {
    return JSON.parse(t)
  } catch {}
  const a = t.indexOf('{')
  const b = t.lastIndexOf('}')
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(t.slice(a, b + 1))
    } catch {}
  }
  return null
}

const STOP = new Set('a an the and or of for to in on with without into onto like look looks looking make makes making made her his their them they it its this that these those some any more less very really just me my i we our you your want wants need needs please lora loras style kind sort type thing things something feel feeling vibe give gives get be is are was were as at by from up out'.split(' '))
// Search phrases from the person's own words, when there's no plan: the first meaningful words, alone and as a pair.
export function wordsFrom(text) {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 2 && !STOP.has(w))
  const out = []
  const add = (w) => w && !out.includes(w) && out.push(w)
  if (tokens.length >= 2) add(tokens.slice(0, 2).join(' '))
  tokens.slice(0, 3).forEach(add)
  return out.slice(0, 4)
}

const KIND_SYNONYMS = { look: 'style', aesthetic: 'style', art: 'style', person: 'character', face: 'character', subject: 'character', movement: 'motion', action: 'motion', light: 'lighting', lights: 'lighting', mood: 'lighting', cam: 'camera', shot: 'camera', idea: 'concept', effect: 'concept' }
const familyNames = LORA_FAMILIES.flatMap((f) => [f.label, ...f.bases]).map((s) => s.toLowerCase())
function cleanPhrase(p) {
  let s = String(p || '')
    .replace(/["“”'‘’`]/g, '')
    .replace(/\b(loras?|lycoris|safetensors)\b/gi, ' ')
    .replace(/[\u2013\u2014]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  for (const n of familyNames) if (n.length > 2 && s.toLowerCase() === n) s = ''
  return s.slice(0, 40).trim()
}

// The writer's plan, checked: { kind, words, look, family, planned }. planned false: the reply couldn't be read, so
// the person's own words are searched instead. family is always the model the person renders with.
export function parsePlan(raw, { request = '', family = 'h3' } = {}) {
  const j = readJson(raw)
  const fallback = () => ({ kind: 'other', words: wordsFrom(request), look: '', family, planned: false })
  if (!j || typeof j !== 'object' || Array.isArray(j)) return fallback()
  let kind = String(j.kind || j.type || '').toLowerCase().trim()
  kind = KIND_SYNONYMS[kind] || kind
  if (!LORA_KINDS.includes(kind)) kind = 'other'
  let list = j.words ?? j.search ?? j.keywords ?? j.queries ?? []
  if (typeof list === 'string') list = list.split(/[,;\n]/)
  if (!Array.isArray(list)) list = []
  const words = []
  for (const w of list) {
    const c = cleanPhrase(typeof w === 'string' ? w : w?.text || w?.word || '')
    if (c && !words.some((x) => x.toLowerCase() === c.toLowerCase())) words.push(c)
    if (words.length >= 4) break
  }
  if (!words.length) return { ...fallback(), kind, look: noDashes(String(j.look || '')).trim().slice(0, 160) }
  return { kind, words, look: noDashes(String(j.look || j.summary || '')).trim().slice(0, 160), family, planned: true }
}

// The writer's ranking, checked against the list it was given: [{ c, why }] best first, at most MAX_PICKS. Unknown or
// repeated ids are dropped; a bare number n means c<n>. ranked false: nothing usable came back.
export function parseRanking(raw, candidates = []) {
  const j = readJson(raw)
  const picks = Array.isArray(j) ? j : Array.isArray(j?.picks) ? j.picks : Array.isArray(j?.ranking) ? j.ranking : Array.isArray(j?.results) ? j.results : []
  const byId = new Map(candidates.map((c) => [String(c.id).toLowerCase(), c]))
  const byName = new Map(candidates.map((c) => [String(c.name).toLowerCase(), c]))
  const order = []
  const seen = new Set()
  for (const p of picks) {
    const rawId = typeof p === 'string' || typeof p === 'number' ? p : p?.id ?? p?.key
    let id = String(rawId ?? '').trim().toLowerCase()
    if (/^\d+$/.test(id)) id = `c${id}`
    const c = byId.get(id) || byName.get(id) || (p?.name ? byName.get(String(p.name).toLowerCase()) : null)
    if (!c || seen.has(c.id)) continue
    seen.add(c.id)
    const why = noDashes(String((typeof p === 'object' && (p.why || p.reason)) || '').replace(/\s+/g, ' ')).trim().slice(0, 200)
    order.push({ c, why })
    if (order.length >= MAX_PICKS) break
  }
  return { order, ranked: order.length > 0 }
}

// ---------- fitting the model ----------
// Which family a Hugging Face repo is for: its name and its base_model tags, read with the same patterns as files.
export function hfFamily(hit) {
  const base = (hit?.tags || []).filter((t) => /^base_model:/i.test(t)).map((t) => t.replace(/^base_model:(adapter:|finetune:|merge:|quantized:)?/i, ''))
  return familyOf({ name: [hit?.id || hit?.modelId || '', ...base].join(' ') })
}
export const fits = (candidate, family) => !!candidate && candidate.family === family

// ---------- candidates: one shape for every source ----------
const titleOf = (name) => String(name).split(/[\\/]/).pop().replace(/\.safetensors$/i, '').replace(/[_]+/g, ' ')
const norm = (s) => String(s || '').toLowerCase().replace(/[_\-./\\]+/g, ' ')
const baseName = (s) => String(s || '').replace(/\\/g, '/').split('/').pop().toLowerCase()

export function fromInstalled(x) {
  return {
    key: `mine:${x.name}`,
    source: 'yours',
    installed: true,
    lora: x.name,
    name: x.civitai?.name || titleOf(x.name),
    family: x.family || null,
    baseModel: x.civitai?.baseModel || familyById(x.family)?.label || null,
    triggers: x.prefs?.triggers || x.civitai?.trainedWords || [],
    tags: [],
    size: x.size || null,
    downloads: 0,
    likes: 0,
    preview: x.prefs?.picture ? { file: x.prefs.picture, type: 'image' } : x.civitai?.preview || null,
    mature: !!x.civitai?.mature,
    modelId: x.civitai?.modelId || null,
    sha256: x.sha256 || null,
    about: x.civitai?.version ? `version ${x.civitai.version}` : ''
  }
}
export function fromCivitai(m) {
  return {
    key: `civitai:${m.id}`,
    source: 'civitai',
    installed: !!m.installed,
    lora: null,
    name: m.name,
    creator: m.creator || null,
    family: familyOf({ civitai: { baseModel: m.version?.baseModel } }),
    baseModel: m.version?.baseModel || null,
    triggers: m.version?.trainedWords || [],
    tags: m.tags || [],
    size: m.file?.size || null,
    downloads: m.downloads || 0,
    likes: m.likes || 0,
    preview: m.previews?.[0] || null,
    mature: !!(m.mature || m.previews?.[0]?.mature),
    modelId: m.id,
    versionId: m.version?.id || null,
    sha256: m.file?.sha256 || null,
    about: ''
  }
}
export function fromRecommended(r, onDisk = {}) {
  return {
    key: `rec:${r.id}`,
    source: 'recommended',
    installed: !!onDisk[r.id],
    lora: onDisk[r.id] || null,
    recId: r.id,
    name: r.name,
    creator: r.author,
    family: 'h3',
    baseModel: 'MiniMax H3',
    triggers: r.trigger ? [r.trigger] : [],
    tags: [],
    size: r.size || null,
    downloads: 0,
    likes: 0,
    preview: null,
    mature: false,
    url: r.page,
    strength: r.strength,
    about: `${r.what} ${r.how}`.trim()
  }
}
const HF_HIDE_TAG = /^(base_model:|license:|region:|arxiv:|doi:|dataset:|endpoints_compatible|autotrain|safetensors$|diffusers$|lora$|template:)/i
export function fromHf(hit) {
  const id = hit.id || hit.modelId
  const base = (hit.tags || []).find((t) => /^base_model:/i.test(t))
  return {
    key: `hf:${id}`,
    source: 'hf',
    installed: false,
    lora: null,
    name: titleOf(id.split('/').pop()).replace(/-/g, ' '),
    creator: id.split('/')[0],
    family: hfFamily(hit),
    baseModel: base ? base.replace(/^base_model:(adapter:|finetune:|merge:|quantized:)?/i, '') : null,
    triggers: [],
    tags: (hit.tags || []).filter((t) => !HF_HIDE_TAG.test(t)).slice(0, 6),
    size: null,
    downloads: hit.downloads || 0,
    likes: hit.likes || 0,
    preview: null,
    mature: (hit.tags || []).includes('not-for-all-audiences'),
    url: `https://huggingface.co/${id}`,
    about: ''
  }
}

// How well a LoRA's words match the search: a whole phrase counts 3, each word of it 1 (at the start of a word, so
// "rain" doesn't find "grain").
export function wordScore(hay, words = []) {
  const h = ` ${norm(hay)} `
  let score = 0
  for (const phrase of words) {
    const p = norm(phrase).trim()
    if (!p) continue
    if (h.includes(` ${p}`)) score += 3
    for (const w of p.split(/\s+/)) if (w.length >= 3 && !STOP.has(w) && h.includes(` ${w}`)) score += 1
  }
  return score
}

// The LoRAs on this PC for this model, best word match first. The rest of the model's LoRAs fill the list up to
// MAX_INSTALLED (matched: false), so the writer can still pick one whose name doesn't say it; without a writer
// only the matched ones are shown.
export function matchInstalled(items = [], words = [], family = 'h3') {
  const mine = items.filter((x) => x.family === family).map((x) => {
    const c = fromInstalled(x)
    const score = wordScore(`${x.name} ${c.name} ${c.triggers.join(' ')}`, words)
    return { ...c, score, matched: score > 0 }
  })
  const matched = mine.filter((c) => c.matched).sort((a, b) => b.score - a.score)
  const rest = mine.filter((c) => !c.matched)
  return [...matched, ...rest].slice(0, MAX_INSTALLED)
}

export function matchRecommended(list = [], onDisk = {}, words = []) {
  return list
    .filter((r) => r.use !== 'turnaround')
    .map((r) => ({ ...fromRecommended(r, onDisk), score: wordScore(`${r.name} ${r.what} ${r.how} ${r.trigger || ''}`, words) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
}

// Installed first, then Recommended, Civitai and Hugging Face, each LoRA once: a Civitai or Recommended LoRA that's
// already on this PC (same SHA-256, Civitai model or file name) is left to the installed card. Only LoRAs that fit
// the model stay.
export function mergeCandidates({ installed = [], recommended = [], civitai = [], hf = [], family = 'h3' }) {
  const out = []
  const keys = new Set()
  const shas = new Set()
  const models = new Set()
  const files = new Set()
  const push = (c) => {
    if (!fits(c, family) || keys.has(c.key)) return
    keys.add(c.key)
    out.push(c)
  }
  for (const c of installed) {
    if (c.sha256) shas.add(c.sha256.toLowerCase())
    if (c.modelId) models.add(Number(c.modelId))
    files.add(baseName(c.lora))
    push(c)
  }
  for (const c of recommended) if (!(c.lora && files.has(baseName(c.lora)))) push(c)
  const recRepos = new Set(recommended.map((c) => String(c.url || '').replace(/^https:\/\/huggingface\.co\//, '').toLowerCase()))
  for (const c of civitai) {
    if ((c.sha256 && shas.has(c.sha256.toLowerCase())) || models.has(Number(c.modelId))) continue
    push(c)
  }
  for (const c of hf) if (!recRepos.has(c.key.slice(3).toLowerCase())) push(c)
  return out
}

// ---------- the writer: which one, and what went wrong ----------
// engine: Settings' promptEngine. writer: writerOf(settings). online: whether that writer leaves this PC
// (localonly.js writerGoesOnline). contextIrOk: the person said yes to using the local writer instead of Context IR.
// localWriter: the local writer when one is set up on this PC (Local only's stand-in), else null.
export function chooseWriter({ engine = 'local', writer = null, online = false, localOnly = false, contextIrOk = false, localWriter = null, writerName = 'your prompt writer' } = {}) {
  if (engine === 'contextir') {
    if (!contextIrOk) return { ask: 'contextir', message: 'Your prompt writer is Context IR. It’s paid per prompt and only writes H3 prompts, so it can’t pick LoRAs. Use your free local writer for this instead?' }
    if (localOnly && !localWriter) return { writer: null, note: 'Local only is on and no local writer is set up, so these aren’t ranked.' }
    return { writer: localWriter || { engine: 'local' }, note: 'Context IR only writes H3 prompts, so your local writer is helping instead.' }
  }
  if (localOnly && online) {
    if (localWriter) return { writer: localWriter, note: `${writerName} runs on another computer, so your local writer is helping while Local only is on.` }
    return { writer: null, note: `${writerName} runs on another computer and Local only is on, so these aren’t ranked. Set up a local writer in Settings → Prompt writer to have them ranked here.` }
  }
  return { writer }
}

// What went wrong with a writer call, in words for the card: slow, notset (point at Settings → Prompt writer),
// blocked (Local only) or failed.
export function writerTrouble(err) {
  const msg = String(err?.message || err || '')
  if (err?.code === TIMEOUT_CODE) return { kind: 'slow', message: msg }
  if (err?.localOnly) return { kind: 'blocked', message: msg }
  if (/Prompt writer|isn.t in Ollama|has no address|Choose the model|not installed|isn.t installed|Nothing answered|couldn.t start|can.t start|not found|ENOENT|sign in|log in|logged in|signed in|no such file/i.test(msg)) return { kind: 'notset', message: msg }
  return { kind: 'failed', message: msg }
}
export const NOT_SET_UP = 'Your prompt writer isn’t set up yet, so it can’t help find LoRAs. Set one up in Settings → Prompt writer.'

// A promise that gives up after ms with a TIMEOUT_CODE error (the writer's own request is left to finish).
export function withTimeout(promise, ms, what = 'Your prompt writer') {
  let t
  const timer = new Promise((_, reject) => {
    t = setTimeout(() => reject(Object.assign(new Error(`${what} took longer than ${Math.round(ms / 1000)} seconds.`), { code: TIMEOUT_CODE })), ms)
  })
  return Promise.race([promise, timer]).finally(() => clearTimeout(t))
}

// ---------- Hugging Face's public model search (no account) ----------
export const HF_API = 'https://huggingface.co/api/models'
export async function searchHuggingFace({ words = [], family = 'h3', mature = false, fetchFn = fetch, limit = 20, timeoutMs = 20000 } = {}) {
  // Hugging Face matches the search inside repo names, so single words find more than phrases
  const terms = []
  for (const p of words) for (const w of norm(p).split(/\s+/)) if (w.length >= 3 && !STOP.has(w) && !terms.includes(w)) terms.push(w)
  const seen = new Map()
  for (const term of terms.slice(0, 2)) {
    const q = new URLSearchParams({ search: term, filter: 'lora', sort: 'downloads', direction: '-1', limit: String(limit) })
    const res = await fetchFn(`${HF_API}?${q}`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw new Error(`Hugging Face answered ${res.status}.`)
    const hits = await res.json()
    for (const h of Array.isArray(hits) ? hits : []) {
      const id = h.id || h.modelId
      if (!id || h.private || seen.has(id)) continue
      const c = fromHf(h)
      if (c.mature && !mature) continue
      if (c.family !== family) continue
      seen.set(id, c)
    }
  }
  return [...seen.values()]
}

// ---------- the whole search ----------
// ask: ({ system, user, schema, timeoutMs }) => the writer's answer, or null when there's no writer to use.
// yours: () => civitai.yours(). searchCivitai: ({ query, family, limit }) => civitai.search's page.
// searchHf: ({ words, family }) => candidates. recommended: () => { list, onDisk }.
// onStep: ({ step, ... }) for the card's progress line. Returns { plan, results, notes, ranked, error }.
export async function findLoras({ request = '', context = '', family = 'h3', ask = null, writerLabel = 'Your prompt writer', yours, searchCivitai, searchHf, recommended, localOnly = false, planMs = PLAN_MS, rankMs = RANK_MS, onStep = () => {}, notes: given = [] } = {}) {
  const text = String(request || '').trim() || String(context || '').trim()
  if (!text) throw new Error('Say what you’re after first: a look, a place, a kind of motion…')
  if (!familyById(family)) throw new Error(`Unknown model family "${family}".`)
  const notes = [...given]
  const label = writerLabel

  // 1. the plan
  let plan
  if (ask) {
    onStep({ step: 'plan' })
    try {
      plan = parsePlan(await withTimeout(ask({ system: planSystem(family), user: planUser({ request: text, context: request ? context : '' }), schema: PLAN_SCHEMA, timeoutMs: planMs }), planMs, label), { request: text, family })
      if (!plan.planned) notes.push('The writer’s plan couldn’t be read, so IV Studio searched your own words.')
    } catch (err) {
      const t = writerTrouble(err)
      if (t.kind === 'notset') return { plan: null, results: [], notes, ranked: false, error: { kind: 'notset', message: NOT_SET_UP, detail: t.message } }
      plan = parsePlan(null, { request: text, family })
      notes.push(t.kind === 'slow' ? `${t.message} IV Studio searched your own words instead.` : `The writer couldn’t plan it (${t.message}), so IV Studio searched your own words.`)
    }
  } else plan = parsePlan(null, { request: text, family })

  // 2. the search: this PC first, then online
  onStep({ step: 'search', words: plan.words })
  const mine = matchInstalled(await Promise.resolve(yours?.()).catch(() => []) || [], plan.words, family)
  let rec = []
  let civ = []
  let hf = []
  if (localOnly) notes.push('Online search is off in Local only, so only the LoRAs on this PC were searched.')
  else {
    const jobs = []
    if (family === 'h3' && recommended)
      jobs.push(
        Promise.resolve(recommended())
          .then((d) => (rec = matchRecommended(d?.list || [], d?.onDisk || {}, plan.words)))
          .catch(() => {})
      )
    if (searchCivitai)
      jobs.push(
        Promise.allSettled(plan.words.slice(0, 2).map((query) => searchCivitai({ query, family, limit: 12 }))).then((pages) => {
          const failed = pages.find((p) => p.status === 'rejected')
          if (failed && pages.every((p) => p.status === 'rejected')) notes.push(`Civitai didn’t answer: ${failed.reason?.message || failed.reason}`)
          const seen = new Set()
          for (const p of pages) for (const m of p.value?.items || []) if (!seen.has(m.id)) (seen.add(m.id), civ.push(fromCivitai(m)))
        })
      )
    if (searchHf)
      jobs.push(
        Promise.resolve(searchHf({ words: plan.words, family }))
          .then((list) => (hf = list || []))
          .catch((err) => notes.push(`Hugging Face didn’t answer: ${err.message}`))
      )
    await Promise.all(jobs)
  }
  const all = mergeCandidates({ installed: mine, recommended: rec, civitai: civ, hf, family })
  const shown = all.filter((c) => c.source !== 'yours' || c.matched)

  // 3. the ranking
  const pool = all.slice(0, MAX_RANKED).map((c, i) => ({ ...c, id: `c${i + 1}` }))
  let results = []
  let ranked = false
  if (ask && pool.length) {
    onStep({ step: 'rank', count: pool.length })
    try {
      const r = parseRanking(await withTimeout(ask({ system: rankSystem(family), user: rankUser({ request: text, plan, candidates: pool }), schema: RANK_SCHEMA, timeoutMs: rankMs }), rankMs, label), pool)
      ranked = r.ranked
      if (ranked) results = r.order.map(({ c, why }) => ({ ...c, why }))
      else notes.push('The writer’s ranking couldn’t be read, so these are in search order.')
    } catch (err) {
      const t = writerTrouble(err)
      notes.push(t.kind === 'slow' ? `${t.message} These are in search order.` : `The writer couldn’t rank them (${t.message}), so these are in search order.`)
    }
  }
  if (!ranked) results = shown.slice(0, MAX_UNRANKED).map((c) => ({ ...c, why: '' }))
  results = results.map(({ score, matched, id, ...c }) => c)
  onStep({ step: 'done' })
  return { plan, results, notes, ranked, counts: { yours: mine.filter((c) => c.matched).length, recommended: rec.length, civitai: civ.filter((c) => fits(c, family)).length, hf: hf.length } }
}
