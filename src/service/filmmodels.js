// A film shot's video model ("Filmed with", film-timeline plan phase F1): which models a shot can use, a suggested one
// with a one-line reason, a rough price, and spend limits. No files and no imports, so the service (productions.js),
// the window (Projects.jsx) and the tests (test/film-models.mjs) read the same rules.
//
// A shot's pick is sh.video = { engine, payer, by } (by: 'person' or 'suggestion'); none means the film's own model
// (settings.video, H3 unless the film is set to LTX). Paid models are suggested, never started: in F1 Film it films
// H3 and LTX shots and leaves paid picks for the queue (phase F3). Suggestions lean free (open question 6): H3 unless a
// shot clearly needs more.

export const FREE = ['h3', 'ltx']
// Kling 4.5 and Muse Video 2 too (2026-12-18, Matthew: "all the models should have their own prompt structure that's
// automatic inside of IV Studio"): Film writes their prompts in their own forms (seedwriter.js) and films them like the
// others. Kling runs on the Higgsfield plan here (on fal.ai it takes no reference pictures, and a film shot carries its
// cast and place as pictures), at 1080p so the take is final; Muse on the plan or fal.ai, at its 720p.
export const PAID = ['magi2', 'seedance', 'happywan', 'kling45', 'muse2']
export const NAMES = { h3: 'MiniMax H3', ltx: 'LTX 2.5', magi2: 'MAGI-2', seedance: 'Seedance 2.5', happywan: 'HappyWan', kling45: 'Kling 4.5', muse2: 'Muse Video 2' }
export const SHORT = { h3: 'H3', ltx: 'LTX', magi2: 'MAGI-2', seedance: 'Seedance', happywan: 'HappyWan', kling45: 'Kling', muse2: 'Muse' }
export const PAYERS = { comfy: 'Comfy credits', plan: 'Higgsfield plan', key: 'Higgsfield key', fal: 'fal.ai key' }
// the routes each paid model has (renderer/providers.js MODELS), in the order a suggestion prefers them
export const ROUTES = { magi2: ['plan', 'comfy', 'key'], seedance: ['plan', 'comfy', 'fal'], happywan: ['plan', 'fal', 'comfy'], kling45: ['plan'], muse2: ['plan', 'fal'] }
const PROVIDER_OF = { comfy: 'comfy', plan: 'hf-plan', key: 'hf-key', fal: 'fal' }
// the length each model makes (Create: H3 1-15 s, LTX 2-20 s, MAGI-2 and Seedance 4-30 s, HappyWan 2-45 s); a film
// shot is 1-15 s today
export const LENGTH = { h3: [1, 15], ltx: [2, 20], magi2: [4, 30], seedance: [4, 30], happywan: [2, 45], kling45: [3, 45], muse2: [4, 30] }

// A rough price a second for one take, to suggest and to keep inside a spend limit. The exact price is quoted when the
// shot is filmed (the queue's confirm, phase F3); these are "about". Sources: Higgsfield's CLI prices read 2026-11-29
// (Seedance 7 credits a second at 720p, MAGI-2 2.5), ComfyUI's MAGI-2 node ($0.1144 a second), ComfyUI's Seedance price
// in Create on 2026-11-30 (about $0.74 for 5 s at 720p), Create's Higgsfield key line ($0.08 a second for MAGI-2).
export const RATE = {
  'magi2:plan': { credits: 2.5 },
  'magi2:comfy': { usd: 0.1144 },
  'magi2:key': { usd: 0.08 },
  'seedance:plan': { credits: 7 },
  'seedance:comfy': { usd: 0.148 },
  // fal's Seedance 2.5 at 480p Draft, $0.2205 a second (fal.js); the builders hunt with Drafts
  'seedance:fal': { usd: 0.2205 },
  // HappyWan at 720p, the quality a film shot asks for (happywan.js, 2026-12-08): Higgsfield's CLI 2.75 credits a
  // second, fal's list price $0.10, ComfyUI's node $0.143
  'happywan:plan': { credits: 2.75 },
  'happywan:fal': { usd: 0.1 },
  'happywan:comfy': { usd: 0.143 },
  // Kling 4.5 at 1080p on the plan, 2.5 credits a second (kling.js); Muse Video 2 at 720p, 1 credit a second on the
  // plan, $0.08 on fal (muse.js), 2026-12-17
  'kling45:plan': { credits: 2.5 },
  'muse2:plan': { credits: 1 },
  'muse2:fal': { usd: 0.08 }
}
// which money a payer spends: Comfy credits and a Higgsfield key are dollars, the plan is credits
export const MONEY = { comfy: 'comfyUsd', key: 'hfKeyUsd', plan: 'hfCredits', fal: 'falUsd' }

// The model a shot is filmed with: its own pick, else the film's.
export function shotVideo(film, sh) {
  const e = sh?.video?.engine
  if (e && NAMES[e]) return { engine: e, payer: PAID.includes(e) ? sh.video.payer || null : null, by: sh.video.by || 'person' }
  return { engine: film?.settings?.video === 'ltx' ? 'ltx' : 'h3', payer: null, by: 'film' }
}
// The model its prompt is written for: its own (phase F2, Matthew: "each model has to have different prompts").
export const promptTarget = (film, sh) => shotVideo(film, sh).engine

// About what one take costs: { credits } or { usd }, or null for a free model.
export function estimate(engine, payer, seconds = 5, takes = 1) {
  const r = RATE[`${engine}:${payer}`]
  if (!r) return null
  // a paid take is made in whole seconds, rounded up so it covers the shot (what the builders send)
  const s = Math.max(LENGTH[engine]?.[0] || 1, Math.ceil(Number(seconds) || 5)) * Math.max(1, takes)
  return r.credits != null ? { credits: Math.round(r.credits * s * 10) / 10 } : { usd: Math.round(r.usd * s * 1000) / 1000 }
}
export function priceWords(p) {
  if (!p) return 'free'
  if (p.credits != null) return `about ${p.credits % 1 ? p.credits.toFixed(1) : p.credits} credits`
  return `about $${p.usd.toFixed(2)}`
}

// Whether a shot can be filmed with a model: { ok, why } (why says what to do instead), plus warn for a pick that works
// with a catch. ready(payer): whether that provider is set up (the window knows; the service passes nothing and
// checks only what the shot itself allows).
export function canUse(film, sc, sh, engine, payer = null, { ready } = {}) {
  const name = NAMES[engine]
  if (!name) return { ok: false, why: 'Not a video model IV Studio knows.' }
  const i = sc?.shots ? sc.shots.findIndex((s) => s.id === sh.id) : -1
  const continues = !!sh.continues && i !== 0
  if (continues && engine === 'magi2') return { ok: false, why: 'This shot carries straight on from the last one, and MAGI-2 can’t continue a take. Use MiniMax H3, or Seedance 2.5 on your Higgsfield plan.' }
  if (continues && engine === 'seedance' && payer && payer !== 'plan') return { ok: false, why: 'Seedance 2.5 carries a take on only on your Higgsfield plan.' }
  if (continues && engine === 'ltx') return { ok: false, why: 'This shot carries straight on from the last one, and LTX 2.5 can’t continue a take. Use MiniMax H3.' }
  if (continues && (engine === 'kling45' || engine === 'muse2')) return { ok: false, why: `This shot carries straight on from the last one, and IV Studio can’t continue a take with ${name} in Film yet. Use MiniMax H3, or Seedance 2.5 on your Higgsfield plan.` }
  if (continues && engine === 'happywan') return { ok: false, why: 'This shot carries straight on from the last one, and IV Studio can’t continue a take with HappyWan yet. Use MiniMax H3, or Seedance 2.5 on your Higgsfield plan.' }
  const [min, max] = LENGTH[engine]
  const secs = Number(sh.seconds) || 5
  if (secs < min) return { ok: false, why: `${name} makes shots of ${min} s or longer; this one is ${secs} s.` }
  if (secs > max) return { ok: false, why: `${name} makes shots up to ${max} s; this one is ${secs} s.` }
  if (PAID.includes(engine)) {
    if (payer && !ROUTES[engine].includes(payer)) return { ok: false, why: `${name} doesn’t run on ${PAYERS[payer] || payer}.` }
    if (ready && !ROUTES[engine].some((p) => ready(p))) return { ok: false, why: `${name} needs a provider: add ${ROUTES[engine].map((p) => PAYERS[p]).join(' or ')} in Settings → Providers.` }
    if (ready && payer && !ready(payer)) return { ok: false, why: `${PAYERS[payer]} isn’t set up: add it in Settings → Providers.` }
  }
  const warn = engine === 'ltx' && sh.character && sh.character !== 'none' ? 'LTX 2.5 has no characters: it keeps the person only through the shot’s sketch.' : null
  return { ok: true, why: null, warn }
}

// What a shot asks of a video model, from its own fields. Plain-word signals, the same every time.
const CAMERA = /\b(track(s|ing)?|arc(s|ing)?|orbit(s|ing)?|circl(es|ing)|handheld|whip[- ]?pan|crane|dolly|follow(s|ing)?|chase(s|d)?|steadicam|swoop(s|ing)?|fly(ing)? (over|through)|rushes|pushes in fast)\b/i
const ACTION = /\b(run(s|ning)?|sprint(s|ing)?|chas(e|es|ing)|fight(s|ing)?|punch(es|ing)?|kick(s|ing)?|jump(s|ing)?|leap(s|ing)?|danc(e|es|ing)|throw(s|ing)?|crash(es|ing)?|explod(e|es|ing)|explosion|spin(s|ning)?|spark(s|ing)?|pour(s|ing)?|tumbl(e|es|ing)|fall(s|ing)|race(s|ing)?|grab(s|bing)?|swing(s|ing)?|flip(s|ping)?|slam(s|ming)?|smash(es|ing)?|catch(es|ing)?|lift(s|ing)?)\b/gi
const CUTS = /\b(cut to|cuts to|then cut|smash cut|match cut|close-up:|wide:|insert:)/gi

export function signals(film, sc, sh) {
  const text = [sh.action, sh.staging, sh.camera, sh.ends].filter(Boolean).join(' ')
  const camera = CAMERA.test(text) || (sh.stage?.camera && sh.stage.camera !== 'static' && sh.stage.camera !== 'still')
  const actions = [...new Set((text.match(ACTION) || []).map((w) => w.toLowerCase()))]
  const people = new Set([...(sh.characters || []), sh.speaker, sh.character && sh.character !== 'none' ? sh.character : null].filter(Boolean).map((n) => String(n).split(/\s+/)[0].toLowerCase())).size
  const cuts = (text.match(CUTS) || []).length
  const i = sc?.shots ? sc.shots.findIndex((s) => s.id === sh.id) : -1
  return { camera: !!camera, actions, people, cuts, talks: !!String(sh.line || '').trim(), continues: !!sh.continues && i !== 0, seconds: Number(sh.seconds) || 5, animation: film?.settings?.video === 'ltx' }
}

// The model to suggest for a shot: { engine, payer, why, price } (payer and price null for a free one).
// ready(payer) says which providers are set up (none: every paid suggestion falls back to free, saying why).
export function suggest(film, sc, sh, { ready = () => false } = {}) {
  const s = signals(film, sc, sh)
  const free = s.animation ? 'ltx' : 'h3'
  const who = sh.speaker ? String(sh.speaker).split(/\s+/)[0] : 'Someone'
  if (s.continues) return { engine: 'h3', payer: null, why: 'carries straight on from the last take: MiniMax H3 continues it, free', price: null }
  if (s.talks) return { engine: free, payer: null, why: s.animation ? `${nice(who)} speaks: LTX 2.5 says the words itself, free` : `${nice(who)} speaks: MiniMax H3 keeps their face and voice, free`, price: null }
  const motion = (s.camera ? 1 : 0) + Math.min(2, s.actions.length)
  let engine = null
  let why = ''
  const parts = [s.camera ? 'a moving camera' : '', s.actions.length ? `action (${s.actions.slice(0, 2).join(', ')})` : '']
  if (s.cuts > 0 || motion >= 3 || (s.people >= 3 && motion >= 1)) {
    engine = 'seedance'
    why = and([s.cuts > 0 ? `${s.cuts === 1 ? 'a cut' : `${s.cuts} cuts`} inside the shot` : s.people >= 3 ? `${s.people} people moving` : 'lots of movement', ...parts])
  } else if (motion >= 2) {
    engine = 'magi2'
    why = and(parts)
  }
  if (!engine) return { engine: free, payer: null, why: s.animation ? 'the film is animation and the shot is simple: LTX 2.5, free' : `${s.people > 1 ? `${s.people} people, ` : s.people === 1 ? 'one person, ' : ''}${s.camera ? 'a simple camera move' : 'a still or slow camera'}: MiniMax H3, free`, price: null }
  const payer = ROUTES[engine].find((p) => ready(p)) || null
  if (!payer) return { engine: free, payer: null, why: `${why}: ${NAMES[engine]} would suit it, but no provider for it is set up, so ${NAMES[free]}, free`, price: null, wanted: engine }
  const ok = canUse(film, sc, sh, engine, payer, { ready })
  if (!ok.ok) return { engine: free, payer: null, why: `${why}, but ${ok.why.replace(/\.$/, '')}: ${NAMES[free]}, free`, price: null, wanted: engine }
  const price = estimate(engine, payer, s.seconds)
  return { engine, payer, why: `${why}: ${NAMES[engine]}, ${priceWords(price)} on ${PAYERS[payer]}`, price }
}
// "a", "a and b", "a, b and c"
const and = (xs) => {
  const w = xs.filter(Boolean)
  return w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : w[0] || ''
}
const nice = (n) => String(n || '').charAt(0).toUpperCase() + String(n || '').slice(1).toLowerCase()

// "Use suggestions": the picks to make, in story order. Picks a person made stay. A free suggestion is always used; a
// paid one only inside the film's spend limit for its money (settings.spend: { comfyUsd, hfCredits, hfKeyUsd });
// with no limit for that money it's shown, not used (plan: "No limit set means no paid suggestion is ever applied").
// Returns { picks: [{ sceneId, shotId, video }], held: [{ shotId, why }], spent: { comfyUsd, hfCredits, hfKeyUsd } }.
export function applySuggestions(film, { ready = () => false, sceneId = null } = {}) {
  const limits = film?.settings?.spend || {}
  const spent = { comfyUsd: 0, hfCredits: 0, hfKeyUsd: 0, falUsd: 0 }
  // what the film's paid picks already come to (a person's own, or ones used before), counted against the limits
  for (const sc of film?.scenes || [])
    for (const sh of sc.shots || []) {
      const v = shotVideo(film, sh)
      if (PAID.includes(v.engine) && v.by === 'person' && v.payer) add(spent, v.payer, estimate(v.engine, v.payer, sh.seconds))
    }
  const picks = []
  const held = []
  for (const sc of film?.scenes || []) {
    if (sceneId && sc.id !== sceneId) continue
    for (const sh of sc.shots || []) {
      if (sh.video?.by === 'person') continue
      const g = suggest(film, sc, sh, { ready })
      const video = { engine: g.engine, payer: g.payer, by: 'suggestion' }
      if (PAID.includes(g.engine)) {
        const key = MONEY[g.payer]
        const limit = Number(limits[key])
        const cost = g.price?.credits ?? g.price?.usd ?? 0
        if (!(limit > 0)) {
          held.push({ sceneId: sc.id, shotId: sh.id, why: `No spend limit for ${PAYERS[g.payer]}: set one in this film’s settings to use paid suggestions.` })
          continue
        }
        if (spent[key] + cost > limit + 1e-9) {
          held.push({ sceneId: sc.id, shotId: sh.id, why: `${NAMES[g.engine]} would go over this film’s ${PAYERS[g.payer]} limit.` })
          continue
        }
        spent[key] = Math.round((spent[key] + cost) * 1000) / 1000
      }
      const cur = shotVideo(film, sh)
      if (cur.engine !== video.engine || (cur.payer || null) !== (video.payer || null) || cur.by !== 'suggestion') picks.push({ sceneId: sc.id, shotId: sh.id, video })
    }
  }
  return { picks, held, spent }
}
function add(spent, payer, p) {
  if (!p) return
  const key = MONEY[payer]
  spent[key] = Math.round((spent[key] + (p.credits ?? p.usd ?? 0)) * 1000) / 1000
}

// The film's mix and what its paid picks come to, for the board: { counts: { h3: 3, seedance: 1 }, cost: { hfCredits: 35 } }
export function filmMix(film) {
  const counts = {}
  const cost = {}
  for (const sc of film?.scenes || [])
    for (const sh of sc.shots || []) {
      const v = shotVideo(film, sh)
      counts[v.engine] = (counts[v.engine] || 0) + 1
      const p = v.payer ? estimate(v.engine, v.payer, sh.seconds) : null
      if (p) cost[MONEY[v.payer]] = Math.round(((cost[MONEY[v.payer]] || 0) + (p.credits ?? p.usd)) * 1000) / 1000
    }
  return { counts, cost }
}
export function costWords(cost = {}) {
  return [cost.comfyUsd ? `about $${cost.comfyUsd.toFixed(2)} of Comfy credits` : '', cost.hfKeyUsd ? `about $${cost.hfKeyUsd.toFixed(2)} on your Higgsfield key` : '', cost.falUsd ? `about $${cost.falUsd.toFixed(2)} on your fal.ai key` : '', cost.hfCredits ? `about ${Math.round(cost.hfCredits * 10) / 10} Higgsfield credits` : ''].filter(Boolean).join(' + ')
}

export const providerOf = (payer) => PROVIDER_OF[payer]

// A music video's scene (musicvideo.js) read as a shot, so the same rules apply: its length, its own pick, and what
// its prompt says happens. A music video's own model is MiniMax H3.
export const MV_FILM = { settings: { video: 'h3' } }
export function sceneShot(scene) {
  return { id: scene.id, action: String(scene.prompt || ''), staging: '', camera: '', ends: '', characters: [], speaker: '', line: '', seconds: Math.round((Number(scene.end) - Number(scene.start)) * 100) / 100, character: 'none', continues: false, video: scene.video || null }
}
// What to film a scene with. Someone singing: MiniMax H3, which lip-syncs to the song (any model can still be picked).
// Otherwise the shot rules, from what its prompt says happens. singer: the singer's first name when they sing here.
export function suggestScene(scene, { ready = () => false, singer = null } = {}) {
  const sh = sceneShot(scene)
  if (singer) return { engine: 'h3', payer: null, why: `${singer} sings along to the song: MiniMax H3 lip-syncs to it, free`, price: null }
  return suggest(MV_FILM, { shots: [sh] }, sh, { ready })
}
export const sceneVideo = (scene) => shotVideo(MV_FILM, sceneShot(scene))
export const sceneCanUse = (scene, engine, payer, opts) => canUse(MV_FILM, { shots: [sceneShot(scene)] }, sceneShot(scene), engine, payer, opts)
