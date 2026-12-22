// The queue's rules that need no files: lanes and their limits, which lane a run goes to, an OK's money, each item's
// own OK and the combined confirm's sums. Shared by the service (queue.js) and the window (RenderHub.jsx, Create.jsx).

export const MAX_OPEN = 30
export const OPEN = ['needs_ok', 'waiting', 'sending', 'sent']
export const IN_FLIGHT = ['sending', 'sent']
export const LANES = {
  comfyui: { name: 'ComfyUI', unit: 'runs' },
  'hf-plan': { name: 'Higgsfield plan', unit: 'takes' },
  'hf-key': { name: 'Higgsfield API key', unit: 'takes' },
  // fal.ai (fal.js): the person's own key, dollars; fal runs several requests at once per account
  fal: { name: 'fal.ai key', unit: 'takes' }
}
// Videos at once per Higgsfield plan (higgsfield.ai/pricing.md, "Last updated: 2026-11-29")
export const PLAN_VIDEOS = { free: 1, starter: 2, plus: 6, ultra: 8, team: 16, scale: 20 }
export const planLimit = (planType) => PLAN_VIDEOS[String(planType || '').toLowerCase()] || 1
// comfyTakes: Comfy partner-node requests at once; Comfy allows 1 to 40 by lifetime spend, 5 up to $100
export const DEFAULT_LIMITS = { comfyui: 1, 'hf-plan': 1, 'hf-key': 1, fal: 2, comfyTakes: 5 }

const ONLINE = ['magi2', 'seedance', 'happywan', 'kling45', 'muse2']
export const takesOf = (input) => (input?.mode === 'continue' ? 1 : Math.max(1, Math.round(Number(input?.previews) || 1)))
export const isOnline = (input) => ONLINE.includes(input?.engine)

// The lane a run goes to, from Create's form
export function laneOf(input = {}) {
  if (input.engine === 'magi2') return input.payer === 'plan' ? 'hf-plan' : input.payer === 'comfy' ? 'comfyui' : 'hf-key'
  if (input.engine === 'seedance') return input.payer === 'plan' ? 'hf-plan' : input.payer === 'fal' ? 'fal' : 'comfyui'
  if (input.engine === 'happywan') return input.payer === 'fal' ? 'fal' : input.payer === 'comfy' ? 'comfyui' : 'hf-plan'
  // Kling 4.5 and Muse Video 2: the Higgsfield plan or a fal.ai key
  if (input.engine === 'kling45' || input.engine === 'muse2') return input.payer === 'fal' ? 'fal' : 'hf-plan'
  return 'comfyui'
}

// Whether an OK is in the lane's money: credits for the plan, dollars for the rest.
export function spendFits(lane, spend) {
  if (!spend || typeof spend !== 'object') return false
  if (lane === 'hf-plan') return Number(spend.approvedCredits) > 0
  return Number(spend.approvedUsd) > 0
}

// An item's own OK from its own quoted price, as Create's confirm would give it (ComfyAccount.jsx confirmSpend).
export function okFor(item, { unknownOk = false } = {}) {
  const p = item?.price
  if (!item?.paid || !p) return null
  if (item.lane === 'hf-plan') return Number(p.credits) > 0 ? { approvedCredits: Number(p.credits), provider: 'higgsfield-plan' } : null
  if (item.lane === 'hf-key') return Number(p.max) > 0 ? { approvedUsd: Number(p.max), provider: 'higgsfield' } : null
  if (item.lane === 'fal') return Number(p.max) > 0 ? { approvedUsd: Number(p.max), provider: 'fal' } : null
  return Number(p.max) > 0 ? { approvedUsd: Number(p.max), ...(unknownOk ? { unknownOk: true } : {}) } : null
}

// The combined confirm's sums, each money apart: Comfy dollars, Higgsfield key dollars, fal.ai dollars, Higgsfield plan
// credits. Never
// added together or converted.
export function confirmTotals(items = []) {
  const round = (n) => Math.round(n * 1e4) / 1e4
  const t = { comfyUsd: 0, hfKeyUsd: 0, falUsd: 0, hfCredits: 0, free: 0, unknown: 0, items: 0 }
  for (const it of items) {
    t.items++
    if (!it.paid) {
      t.free++
      continue
    }
    if (it.price?.unknown?.length) t.unknown++
    if (it.lane === 'hf-plan') t.hfCredits += Number(it.price?.credits) || 0
    else if (it.lane === 'hf-key') t.hfKeyUsd += Number(it.price?.max) || 0
    else if (it.lane === 'fal') t.falUsd += Number(it.price?.max) || 0
    else t.comfyUsd += Number(it.price?.max) || 0
  }
  return { ...t, comfyUsd: round(t.comfyUsd), hfKeyUsd: round(t.hfKeyUsd), falUsd: round(t.falUsd), hfCredits: round(t.hfCredits) }
}

// ---------- for the window ----------
const money = (n) => `$${(Math.round(Number(n) * 100) / 100).toFixed(2)}`
const creditWords = (n) => `${Number(n) % 1 ? Number(n).toFixed(1) : Number(n)} credits`
// Where a run goes, in words
export function whereWords(item) {
  if (item.lane === 'hf-plan') return 'Higgsfield plan'
  if (item.lane === 'hf-key') return 'Higgsfield key'
  if (item.lane === 'fal') return 'fal.ai key'
  return isOnline(item.input) ? 'Comfy credits' : 'This PC'
}
export const MODEL_NAMES = { h3: 'MiniMax H3', magi2: 'MAGI-2', seedance: 'Seedance 2.5', happywan: 'HappyWan', kling45: 'Kling 4.5', muse2: 'Muse Video 2', ltx: 'LTX 2.5' }
export const modelWords = (item) => MODEL_NAMES[item.input?.engine] || 'MiniMax H3'
// Its price in its own money: "35 credits", "up to $0.57", "Free"
export function priceWords(item) {
  if (!item.paid) return 'Free'
  const p = item.price || {}
  if (item.lane === 'hf-plan') return Number(p.credits) > 0 ? creditWords(p.credits) : 'Price not known yet'
  return Number(p.max) > 0 ? `${item.lane === 'comfyui' ? 'up to ' : ''}${money(p.max)}` : 'Price not known yet'
}
// An H3 run on this PC that is starting while the window asks for MiniMax H3's terms (asked once, before the first
// H3 render) is waiting on that answer, not stuck. ctx.termsAsking: the window has the terms box open.
export const waitsOnTerms = (item, ctx = {}) => !!ctx.termsAsking && item.status === 'sending' && item.lane === 'comfyui' && !isOnline(item.input) && item.input?.engine !== 'ltx'
export const TERMS_WAIT = 'Waiting for you to agree to MiniMax H3’s terms (the box in this window)'
// Where it stands, in a few words
export function statusWords(item, ctx = {}) {
  if (waitsOnTerms(item, ctx)) return TERMS_WAIT
  switch (item.status) {
    case 'needs_ok':
      return item.error ? `Needs your OK again: ${item.error}` : 'Waiting for your OK'
    case 'waiting':
      return 'Waiting its turn'
    case 'sending':
      return 'Starting…'
    case 'sent':
      return 'Started'
    case 'done':
      return 'Done'
    case 'unsure':
      return 'Not sure it started: check your account before trying again'
    default:
      return 'Didn’t run'
  }
}
// Its tag's colour in the tray: ok (done, green), busy (going, the accent), ask (waiting on the person, amber),
// idle (waiting its turn, plain), bad (didn't run or not sure, red). Finished is never red.
export function statusTone(item, ctx = {}) {
  if (waitsOnTerms(item, ctx)) return 'ask'
  switch (item.status) {
    case 'done':
      return 'ok'
    case 'sending':
    case 'sent':
      return 'busy'
    case 'needs_ok':
      return 'ask'
    case 'waiting':
      return 'idle'
    default:
      return 'bad'
  }
}
// The same for a render's stage
export const stageTone = (stage) => (stage === 'done' ? 'ok' : stage === 'failed' ? 'bad' : stage === 'running' || stage === 'finishing' ? 'busy' : 'idle')

// A run's name in the tray when no shot name was given: the prompt as a person reads it. H3's section names,
// [Shot N] labels, {char}, (S1) and the reference role line come out (2026-11-30: an unnamed H3 run read
// "integrated_multimodal_description: [Shot 1] A white stone…").
export function runLabel(prompt, { name, character } = {}) {
  if (String(name || '').trim()) return String(name).trim()
  const t = String(prompt || '')
    .split(/\n\s*(?:overall_soundscape|non_diegetic_music|subject_definitions|summary|retention_analysis)\s*:/i)[0]
    .replace(/^\s*(?:integrated_multimodal_description|detailed_description)\s*:\s*/i, '')
    .replace(/\[Shot \d+\]\s*/gi, '')
    .replace(/@image\d+ defines[^.]*\.\s*(?:Do not use the image background\.\s*)?/gi, '')
    .replace(/\{char\}/g, character || 'The character')
    .replace(/\s*\(S\d+\)/g, '')
    .replace(/<\/?d>/g, '"')
  return shortLabel(t, 80) || 'A run'
}

// A run's name for the confirm: whole words, about 60 characters
export function shortLabel(label, max = 60) {
  const t = String(label || '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : max).replace(/[,.;:]$/, '')}…`
}

// The combined confirm for the paid runs waiting for an OK (Start all): one row per run with its own price, a total
// per money (never added across), and what each balance allows. balances: { comfyUsd, hfCredits } when known. A money
// whose total is more than its balance is left out: those runs keep waiting, and the confirm says so.
// Returns { title, message, details: [[label, value]], approve: [{ id, spend }], held: [id], confirm }.
export function confirmPlan(items = [], balances = {}) {
  const waiting = items.filter((i) => i.paid && i.status === 'needs_ok' && okFor(i))
  const blocks = [
    { name: 'Comfy credits', lane: 'comfyui', total: (xs) => confirmTotals(xs).comfyUsd, words: (n) => `up to ${money(n)}`, balance: balances.comfyUsd, left: (b) => `${money(b)} left` },
    { name: 'Higgsfield plan', lane: 'hf-plan', total: (xs) => confirmTotals(xs).hfCredits, words: creditWords, balance: balances.hfCredits, left: (b) => `${Math.floor(b).toLocaleString('en-US')} credits left` },
    { name: 'Higgsfield key', lane: 'hf-key', total: (xs) => confirmTotals(xs).hfKeyUsd, words: money, balance: null, left: null },
    { name: 'fal.ai key', lane: 'fal', total: (xs) => confirmTotals(xs).falUsd, words: money, balance: null, left: null }
  ]
    .map((b) => ({ ...b, items: waiting.filter((i) => i.lane === b.lane) }))
    .filter((b) => b.items.length)
  const details = []
  const approve = []
  const held = []
  const totals = []
  let k = 0
  for (const b of blocks) {
    const total = b.total(b.items)
    const known = Number.isFinite(b.balance)
    const short = known && b.balance < total
    for (const it of b.items) details.push([`${++k} · ${modelWords(it)}`, `${shortLabel(it.label)} · ${it.takes} take${it.takes > 1 ? 's' : ''} · ${priceWords(it)}`])
    details.push([`${b.name}`, `${b.words(total)} in all${known ? ` (${b.left(b.balance)})` : ''}${short ? ': not enough, these stay waiting' : ''}`])
    if (short) held.push(...b.items.map((i) => i.id))
    else {
      approve.push(...b.items.map((i) => ({ id: i.id, spend: okFor(i) })))
      totals.push(b.words(total))
    }
  }
  const title = totals.length ? `Start ${approve.length} paid run${approve.length === 1 ? '' : 's'}?` : 'Not enough left to start these'
  const message = [
    'Each run is agreed at its own price, and IV Studio checks it again just before it starts: a run whose price went up stops and asks again. Comfy credits, Higgsfield and fal.ai are counted apart.',
    'A take that has started can’t be stopped on Higgsfield’s plan. A run that fails is never sent again by itself.'
  ].join('\n')
  return { title, message, details, approve, held, confirm: totals.length ? `Start all · ${totals.join(' + ')}` : 'OK' }
}

// ---------- Finals: the overnight list (GitHub #86, docs/iv-studio-overnight-queue/plan.md in the IVAI workspace) ----
// Drafts run the moment they are made; Finals wait for tonight (a start time) or Start now, then go one at a time and
// only while ComfyUI has nothing else to do, so drafting while they run is fine: a draft goes first.
export const FINALS_DEFAULT = { on: false, at: '01:00' }
// how long after the start time a missed start still fires (the app opened late, or came back after a crash)
export const FINALS_WINDOW_H = 6
export const isFinal = (item) => item?.list === 'finals'
const cleanAt = (at) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(at || '')) ? String(at) : FINALS_DEFAULT.at)
export const finalsSettings = (s = {}) => ({ on: !!s.on, at: cleanAt(s.at) })

// The start time tonight's run belongs to: today's at, or yesterday's when now is before today's (a 23:00 start seen
// at 01:00). Local time.
export function finalsStart(at, now = new Date()) {
  const [h, m] = cleanAt(at).split(':').map(Number)
  const t = new Date(now)
  t.setHours(h, m, 0, 0)
  if (t > now) t.setDate(t.getDate() - 1)
  return t
}
// Whether tonight's start has come and hasn't fired yet: the time is on, now is within FINALS_WINDOW_H hours after it,
// and that start isn't the one already fired (lastFired, an ISO time).
export function finalsDue(state = {}, now = new Date()) {
  const s = finalsSettings(state)
  if (!s.on) return null
  const start = finalsStart(s.at, now)
  if (now - start >= FINALS_WINDOW_H * 3600 * 1000) return null
  if (state.lastFired && new Date(state.lastFired).getTime() >= start.getTime()) return null
  return start
}
// "1:00", "23:30"
export const clockWords = (at) => {
  const [h, m] = cleanAt(at).split(':').map(Number)
  return `${h}:${String(m).padStart(2, '0')}`
}
// The Finals heading in the tray: where the list stands
export function finalsWords(state = {}, items = []) {
  const waiting = items.filter((i) => isFinal(i) && i.status === 'waiting').length
  if (state.run) return state.run.paused ? 'Paused' : 'Running now: one at a time, your drafts go first'
  if (!waiting) return state.on ? `Set for ${clockWords(state.at)}` : 'Nothing waiting'
  return state.on ? `${waiting} waiting for ${clockWords(state.at)} tonight` : `${waiting} waiting: set a time or press Start now`
}
// A final's settings in words: "Take 2 · 2 MP · SeedVR2", "Again at Quality · 3 takes"
export function finalWords(item) {
  const i = item?.input || {}
  if (item?.kind === 'finish') {
    if (i.way === 'seedance') return `Take ${i.candidate || 1} · Seedance 1080p`
    if (i.way === 'local') return `Take ${i.candidate || 1} · ${i.engine === 'dlss' ? 'DLSS 5' : i.engine === 'h3' || i.engine === 'h3seedvr2' ? 'H3 refine' : 'SeedVR2'}${i.resolution ? ` ${i.resolution}p` : ''}`
    const size = i.secondPass === false ? 'its own size' : `${i.megapixels || 2} MP${i.upscale2x ? ' + 2x' : ''}`
    const after = i.enhancer && i.enhancer !== 'none' ? ` · ${{ seedvr2: 'SeedVR2', dlss: 'DLSS 5' }[i.enhancer] || i.enhancer}` : ''
    return `Take ${i.candidate || 1} · ${size}${after}`
  }
  const speed = { quality: 'Quality', balanced: 'Balanced', fast: 'Fast', low: 'Low memory' }[i.speed] || 'final quality'
  return `Again at ${speed} · ${takesOf(i)} take${takesOf(i) > 1 ? 's' : ''}`
}
// Where a final stands, in a few words (statusWords for the rest)
export function finalStatusWords(item, state = {}) {
  if (item.status === 'waiting') return state.run && !state.run.paused ? 'Next, once ComfyUI is free' : 'Waiting for tonight'
  if (item.status === 'needs_ok') return item.error ? `Needs your OK again: ${item.error}` : 'Needs your OK before it can run tonight'
  if (item.status === 'done' && item.resent) return 'Done (sent again once after a crash)'
  return statusWords(item)
}
// The morning summary of one run: { finished, failed, text }
export function finalsSummary(items = [], since = null) {
  const mine = items.filter((i) => isFinal(i) && i.doneAt && (!since || i.doneAt >= since))
  const finished = mine.filter((i) => i.status === 'done')
  const failed = mine.filter((i) => ['failed', 'unsure'].includes(i.status))
  const text = !mine.length
    ? 'Finals: nothing ran.'
    : `Finals done: ${finished.length} finished${failed.length ? `, ${failed.length} didn’t (${failed.map((i) => `${shortLabel(i.label, 40)}: ${shortLabel(i.error || 'it didn’t render', 60)}`).join('; ')})` : ''}.`
  return { finished: finished.length, failed: failed.length, text }
}
