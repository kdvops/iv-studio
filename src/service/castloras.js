// Several characters in one picture or shot, each with their own LoRA kept to their own body.
//
// Loaded the normal way, a face LoRA changes the whole frame, so two of them blend both people into one. Here each
// person has a box, the words that are about them, and (H3) the part of the clip they speak in; their LoRA acts there
// and nowhere else.
//   Krea 2 and Moss: Cast Canvas from ComfyUI-AusBoss (MIT), pinned in models.json. It finds each body as the picture
//   forms (SAM 3.1), so a box only has to be roughly right.
//   MiniMax H3: IV Studio's own IVH3Cast (ComfyUI-IV-Studio 6, h3_cast.py). The boxes stay put for the whole clip.
// Pure (no files, no ComfyUI), so the window uses it too.
import { showFor } from './bible.js'

export const CAST_NODES = { krea2: 'AUSBOSS_NODES_CastCanvasKrea2', moss: 'AUSBOSS_NODES_CastCanvasMoss' }
// said wherever a model that can still mix people up is used: on Moss one person's LoRA style reached the other in two of
// three test pictures (Dec 24, 2026)
export const CAST_NOTES = { moss: 'Several people on Moss is experimental: one person’s style can spread to the others. Krea 2 keeps them apart better.' }
export const H3_CAST_NODE = 'IVH3Cast'
export const PICTURE_CAST_MAX = 4
export const H3_CAST_MAX = 3
// the ids IVH3Cast gets in the H3 graph
const H3_NODE_ID = '1010'

const clean = (s) => (typeof s === 'string' ? s.trim() : '')
const firstOf = (c) => clean(c?.name).split(/\s+/)[0] || ''
const slash = (s) => String(s || '').replace(/\\/g, '/').toLowerCase()
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const round = (n) => Math.round(n * 1000) / 1000
export const namesOf = (people) => {
  const n = people.map((c) => firstOf(c))
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] || ''
}

// ---------- boxes: [left, top, right, bottom], shares of the frame from 0 to 1 ----------
// Side by side in the order given: columns of the same width. Pictures leave a little air round each person; H3's
// columns touch, so nobody's shoulder is left without their LoRA.
export function defaultBoxes(n, { tight = false } = {}) {
  return Array.from({ length: n }, (_, i) => (tight ? [round(i / n), 0, round((i + 1) / n), 1] : [round(i / n + 0.03), 0.12, round((i + 1) / n - 0.03), 1]))
}
export function validBox(b) {
  if (!Array.isArray(b) || b.length !== 4) return null
  const [l, t, r, d] = b.map(Number)
  if (![l, t, r, d].every(Number.isFinite)) return null
  const at = (x) => Math.min(1, Math.max(0, x))
  const box = [at(l), at(t), at(r), at(d)].map(round)
  return box[2] - box[0] >= 0.05 && box[3] - box[1] >= 0.05 ? box : null
}
// boxes: { characterId: box }. People without one get their column. ids: everyone, left to right.
export function boxesFor(ids, boxes = null, opts = {}) {
  const def = defaultBoxes(ids.length, opts)
  return ids.map((id, i) => validBox(boxes?.[id]) || def[i])
}

// ---------- whose words are whose ----------
const PRONOUN = /^["'(\s]*(?:then|and|now|so|but|as|while)?\s*(?:she|he|they|her|his|their)\b/i
const LINE = /<d>[\s\S]*?(?:<\/d>|$)/g
// what a person is called in a prompt: full name, first name, @handle, their trigger, and {char} for the lead
const callsOf = (p) => [...new Set([p.name, clean(p.name).split(/\s+/)[0], ...(p.also || [])].map(clean).filter(Boolean))].sort((a, b) => b.length - a.length)
const callRe = (p, flags = 'i') => {
  const calls = callsOf(p).map((x) => (/^\{.*\}$/.test(x) ? escapeRe(x) : `@?${escapeRe(x)}(?![\\p{L}\\p{N}_])`))
  return new RegExp(`(?<![\\p{L}\\p{N}_<])(?:${calls.join('|')})`, `${flags}u`)
}

// A prompt cut into sentences, each with the one person it's about (null: the scene, or more than one person).
// people: [{ id, name, also }]. Spoken lines (<d>...</d>) never end a sentence and never name anyone.
// -> [{ text, start, end, id, who: [ids named], lines: [{ id, letters }] }]
export function sentencesOf(prompt, people) {
  const text = String(prompt || '')
  const masked = text.replace(LINE, (m) => '\u0001'.repeat(m.length))
  const out = []
  // a spoken line ends its sentence when a new one starts after it: a capital, or a person (triggers are lower case)
  const calls = people.map((p) => callRe(p).source).join('|')
  const ends = new RegExp(`[.!?]+["')\\]\u0001]*(?=\\s|$)|\u0001(?=\\s+(?:\\p{Lu}${calls ? `|${calls}` : ''}))|\\n+|$`, 'gu')
  let from = 0
  let last = null
  for (const m of masked.matchAll(ends)) {
    const to = m.index + m[0].length
    if (to <= from && to < masked.length) continue
    // a field name, [Shot 1] or a gap in front belongs to nobody
    const lead = /^(?:\s+|[a-z_]+:(?=\s)|\[[^\]]{1,24}\])*/.exec(masked.slice(from, to))[0].length
    const [start, end] = [from + lead, from + masked.slice(from, to).trimEnd().length]
    from = to
    if (end <= start) continue
    const part = masked.slice(start, end)
    const named = people.map((p) => ({ id: p.id, at: part.search(callRe(p)) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)
    const who = named.map((x) => x.id)
    const id = who.length === 1 ? who[0] : !who.length && last && (PRONOUN.test(part) || /^\u0001/.test(part)) ? last : null
    if (who.length) last = who.length === 1 ? who[0] : null
    // each spoken line: the last person named before it in the sentence, else whose sentence it is
    const lines = [...text.slice(start, end).matchAll(LINE)].map((l) => {
      const before = people
        .map((p) => ({ id: p.id, at: Math.max(-1, ...[...part.slice(0, l.index).matchAll(callRe(p, 'gi'))].map((x) => x.index)) }))
        .filter((x) => x.at >= 0)
        .sort((a, b) => b.at - a.at)[0]
      return { id: before?.id || id, letters: l[0].replace(/<\/?d>|\[[^\]]*\]/g, '').trim().length || 1 }
    })
    out.push({ text: text.slice(start, end), start, end, id, who, lines })
  }
  return out
}

// People in the order the prompt puts them, left to right ("Jet sits on the right"); anyone it doesn't place keeps
// their turn.
export function leftToRight(prompt, people) {
  const side = new Map()
  for (const s of sentencesOf(prompt, people)) {
    if (!s.id || side.has(s.id)) continue
    const m = /\b(?:on|at|to|from|in)\s+the\s+(?:far\s+)?(left|right|middle|cent(?:er|re))\b/i.exec(s.text.replace(LINE, ''))
    if (m) side.set(s.id, { left: 0, right: 2 }[m[1].toLowerCase()] ?? 1)
  }
  // with two people, knowing one side gives the other
  if (people.length === 2 && side.size === 1) {
    const other = people.find((p) => !side.has(p.id))
    const known = [...side.values()][0]
    if (known !== 1) side.set(other.id, 2 - known)
  }
  if (side.size < people.length) return people
  return people.map((p, i) => ({ p, i })).sort((a, b) => side.get(a.p.id) - side.get(b.p.id) || a.i - b.i).map((x) => x.p)
}

// "on the left", from where their box sits among the others
export function sideOf(box, all) {
  const mid = (b) => (b[0] + b[2]) / 2
  const order = [...all].sort((a, b) => mid(a) - mid(b))
  const i = order.indexOf(box)
  if (all.length < 2) return ''
  return i === 0 ? 'on the left' : i === all.length - 1 ? 'on the right' : all.length === 3 ? 'in the middle' : `${['', 'second', 'third'][i] || 'next'} from the left`
}

// ---------- pictures: Krea 2 and Moss ----------
// The Cast Canvas inputs for a set: { scene, canvas (JSON), people: [{ id, name, way, box }] }.
// characters: the bibles, lead first; boxes: { id: box }; exists: is this LoRA in ComfyUI.
export function pictureCast({ family, prompt, characters, boxes = null, exists = () => true, width = 1, height = 1 }) {
  const shown = new Map(characters.map((c) => [c.id, showFor(family, c, { exists, canRef: false })]))
  const lead = characters[0]
  const people = characters.map((c) => ({ id: c.id, name: c.name, also: [shown.get(c.id).trigger, ...(c === lead ? ['{char}'] : [])] }))
  const order = leftToRight(prompt, people).map((p) => p.id)
  const at = boxesFor(order, boxes)
  const parts = sentencesOf(prompt, people)
  const rename = (text, toName) => people.reduce((t, p) => t.replace(callRe(p, 'gi'), toName(p)), text)
  const list = order.map((id, i) => {
    const c = characters.find((x) => x.id === id)
    const s = shown.get(id)
    const first = firstOf(c)
    // with a LoRA the trigger carries the look, so only who they are goes in words; without one, all of it does
    const about = s.way === 'lora' ? clean(c.about) : clean([clean(c.about), clean(c.look)].filter(Boolean).join('; '))
    const intro = `${s.way === 'lora' && s.trigger ? `${s.trigger}, ` : ''}${about || first}`.replace(/[.\s]+$/, '')
    const own = parts.filter((x) => x.id === id).map((x) => rename(x.text, (p) => firstOf(characters.find((y) => y.id === p.id))))
    const [l, t, r, b] = at[i]
    return { id, name: c.name, way: s.way, note: s.note || null, box: at[i], entry: { id, kind: 'person', caption: [`${intro}.`, ...own].join(' '), x: l, y: t, w: round(r - l), h: round(b - t), loras: s.way === 'lora' ? s.loras.map((x) => ({ name: x.name, strength: x.strength, on: true })) : [] } }
  })
  const scene = parts.filter((x) => !x.id).map((x) => rename(x.text, (p) => firstOf(characters.find((y) => y.id === p.id)))).join(' ')
  return { scene: scene || `${namesOf(characters)} together.`, canvas: JSON.stringify({ boxes: list.map((x) => x.entry) }), people: list.map(({ entry, ...x }) => x) }
}

// ---------- MiniMax H3 ----------
// Why this shot can't give everyone their own LoRA (a sentence), or null when it can. A shot that can't renders as it
// always did: the lead's LoRA, the others as their face pictures.
export function h3CastProblem(request, characters, { exists = () => true, node = true } = {}) {
  const ids = [request.character, ...(request.with || [])].filter((x) => x && x !== 'none')
  const people = [...new Set(ids)].map((id) => characters.find((c) => c.id === id)).filter(Boolean)
  if (people.length < 2) return 'It takes two characters or more.'
  if (request.ownLoras === false) return 'Own LoRAs is off for this shot.'
  if (people.length > H3_CAST_MAX) return `H3 keeps up to ${H3_CAST_MAX} characters apart by their LoRAs.`
  const without = people.filter((c) => !c.lora || !exists(c.lora))
  if (without.length) return `${namesOf(without)} ${without.length > 1 ? 'have' : 'has'} no H3 LoRA in ComfyUI.`
  if ((request.mode || 'text') !== 'text' || request.media?.length) return 'It works from words only: a shot with pictures or videos can’t use it yet.'
  if (request.refmods?.length) return 'RefMods can’t be used with it yet.'
  if (request.voiceLine) return 'A voice line can’t be used with it yet.'
  if (!node) return 'It needs the newest IV Studio nodes in ComfyUI (Settings → Setup → Install missing node packs).'
  return null
}

// When each person speaks, as shares of the clip: the spoken lines in order, each as long as its words. One speaker
// has the whole clip; nobody's sound is anyone's when nobody speaks.
export function speakingTimes(parts, ids) {
  const lines = parts.flatMap((s) => s.lines).filter((l) => ids.includes(l.id))
  const speakers = new Set(lines.map((l) => l.id))
  const out = new Map(ids.map((id) => [id, []]))
  if (speakers.size === 1) out.set(lines[0].id, [[0, 1]])
  if (speakers.size < 2) return out
  const total = lines.reduce((n, l) => n + l.letters, 0)
  let at = 0
  for (const l of lines) {
    const to = at + l.letters / total
    const mine = out.get(l.id)
    const prev = mine[mine.length - 1]
    if (prev && Math.abs(prev[1] - round(at)) < 0.002) prev[1] = round(to)
    else mine.push([round(at), round(to)])
    at = to
  }
  return out
}

// The request H3 renders and what IVH3Cast needs. The prompt names everyone by their trigger word, and says where
// each person is, because that's how the picture ends up matching the boxes.
// -> { request, cast: { people, feather }, order: [{ id, name, box }] }
export function h3Cast(request, characters) {
  const ids = [...new Set([request.character, ...(request.with || [])].filter((x) => x && x !== 'none'))]
  const chars = ids.map((id) => characters.find((c) => c.id === id))
  const people = chars.map((c, i) => ({ id: c.id, name: c.name, also: [clean(c.trigger), ...(i ? [] : ['{char}'])] }))
  const order = leftToRight(request.prompt, people).map((p) => p.id)
  const at = boxesFor(order, request.boxes, { tight: true })
  const called = (id) => {
    const c = chars.find((x) => x.id === id)
    return clean(c.trigger) || firstOf(c)
  }
  // names outside the spoken lines become trigger words
  const outside = (text, change) => {
    let out = ''
    let from = 0
    for (const m of text.matchAll(LINE)) {
      out += change(text.slice(from, m.index)) + m[0]
      from = m.index + m[0].length
    }
    return out + change(text.slice(from))
  }
  let prompt = outside(String(request.prompt || ''), (t) => people.reduce((x, p) => x.replace(callRe(p, 'gi'), called(p.id)), t))
  const now = people.map((p) => ({ id: p.id, name: called(p.id), also: [] }))
  // anyone whose side the prompt doesn't say gets a sentence with it, and with who they are
  const placed = new Set(sentencesOf(prompt, now).filter((s) => s.id && /\b(?:left|right|middle|cent(?:er|re))\b/i.test(s.text.replace(LINE, ''))).map((s) => s.id))
  const add = order
    .filter((id) => !placed.has(id))
    .map((id) => {
      const c = chars.find((x) => x.id === id)
      const side = sideOf(at[order.indexOf(id)], at)
      const about = clean(c.about).replace(/[.\s]+$/, '')
      return `${side[0].toUpperCase()}${side.slice(1)} of the picture is ${called(id)}${about ? `, ${about}` : ''}.`.replace('from the left of the picture', 'from the left')
    })
  if (add.length) {
    const spot = prompt.indexOf('[Shot 1]')
    prompt = spot >= 0 ? `${prompt.slice(0, spot + 8)} ${add.join(' ')}${prompt.slice(spot + 8)}` : `${add.join(' ')} ${prompt.trim()}`
  }
  const parts = sentencesOf(prompt, now)
  const times = speakingTimes(parts, order)
  // a sentence said twice is told apart by its turn
  const nth = (s) => {
    let n = 0
    for (let i = prompt.indexOf(s.text); i >= 0 && i < s.start; i = prompt.indexOf(s.text, i + 1)) n++
    return n
  }
  const cast = order.map((id, i) => {
    const c = chars.find((x) => x.id === id)
    return {
      name: firstOf(c),
      loras: [{ name: c.lora, strength: c.strength }, ...(c.models?.h3?.loras || [])].map(({ name, strength }) => ({ name, strength })),
      words: parts.filter((s) => s.id === id).map((s) => ({ text: s.text, nth: nth(s) })),
      box: at[i],
      times: times.get(id)
    }
  })
  const { with: _with, boxes: _boxes, ownLoras: _own, ...rest } = request
  return {
    request: { ...rest, prompt, character: 'none', castLoras: { people: cast, feather: 0.06 } },
    order: order.map((id, i) => ({ id, name: chars.find((x) => x.id === id).name, box: at[i] }))
  }
}

// What a plan with castLoras adds to H3's graph (plan.js): IVH3Cast between the shot's own LoRAs (410) and the
// attention nodes (7, 8), reading the prompt H3 itself gets (903).
export function h3CastPatch(cast) {
  return {
    values: { '7.model': [H3_NODE_ID, 0] },
    patch: { [H3_NODE_ID]: { add: true, class_type: H3_CAST_NODE, inputs: { model: ['410', 0], clip: ['2', 0], prompt: ['903', 0], people: JSON.stringify(cast.people), feather: cast.feather } } }
  }
}

// Every LoRA file a cast loads, for checks that read a graph (ivcloudgates.js).
export function castLoraNames(inputs) {
  try {
    if (typeof inputs?.people === 'string') return JSON.parse(inputs.people).flatMap((p) => (p.loras || []).map((l) => l.name))
    if (typeof inputs?.canvas === 'string') return (JSON.parse(inputs.canvas).boxes || []).flatMap((b) => (b.loras || []).filter((l) => l.on !== false).map((l) => l.name))
  } catch {}
  return []
}
export const sameLora = (a, b) => !!a && slash(a) === slash(b)
