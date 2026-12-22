// What a storyboard sketch is drawn with and from (productions.js sketch()), kept free of Node so the window can use it
// too: the picture model "Best on this PC" picks, the sketch's size, which pictures go in within the model's limit, the
// props a shot shows, and the shot's first moment.

// "Best on this PC" for sketches, places and faces (productions.js pictureModels): editor keeps faces and the place
// (Flux.2 Klein, else Flux 3 Klein), drawer draws from words. families: images.status().families.
export const AUTO_EDITORS = ['flux2', 'flux3']
export const AUTO_DRAWERS = ['flux2', 'zimage', 'flux3', 'krea2', 'qwen21', 'moss']
export function autoPictureModels(families = []) {
  const ready = (ids, edit) => ids.map((f) => families.find((x) => x.id === f && x.ready && x.models?.length && (!edit || x.edit))).find(Boolean) || null
  return { editor: ready(AUTO_EDITORS, true), drawer: ready(AUTO_DRAWERS, false) }
}
// The families on this PC that keep faces in a sketch (an editing model on ComfyUI, free: not ChatGPT, fal.ai or Nano
// Banana, which have an engine of their own), most room for pictures first, for the board's hints.
export const faceKeepers = (families = []) => families.filter((f) => !f.engine && f.ready && f.models?.length && f.edit).sort((a, b) => (b.maxRefs || 0) - (a.maxRefs || 0))

// A sketch's size: 0.5 MP, or more for a family that needs it (images.js sketchMp: Qwen Image 2.1 drew two stacked
// panels in a 9:16 frame at 0.5 MP, GitHub #114). A family with its own sizes (MiniMax H3 Image, 4 MP and up) and the
// ones that pick their own size (ChatGPT, fal.ai) are sized by Images.create.
export const SKETCH_MP = 0.5
export const sketchMegapixels = (fam) => Math.max(SKETCH_MP, Number(fam?.sketchMp) || 0)

// The pictures a sketch takes within the model's limit (GitHub #116): the place when there's room for it and a face,
// the faces of the people who matter most (the speaker first, then the shot's own order), then the things kept exactly
// (a product, props). The rest are named in words. max: the family's maxRefs.
// people: [{ name, face }], things: [{ name, file }], place: a picture or null, speaker: a name.
// -> { faces, things, place, leftOut: people not drawn from a picture, thingsLeftOut }
const firstName = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase()
export function sketchRefs({ max, people = [], things = [], place = null, speaker = '' }) {
  let room = Math.max(1, Number(max) || 6)
  const order = [...people].sort((a, b) => (speaker && firstName(b.name) === firstName(speaker) ? 1 : 0) - (speaker && firstName(a.name) === firstName(speaker) ? 1 : 0))
  // with room for one picture only, a face or a thing wins over the place
  const usePlace = !!place && (room >= 2 || (!order.length && !things.length))
  if (usePlace) room--
  const faces = order.slice(0, room)
  room -= faces.length
  const kept = things.slice(0, room)
  return { faces, things: kept, place: usePlace ? place : null, leftOut: order.slice(faces.length), thingsLeftOut: things.slice(kept.length) }
}

// Does a shot's text name this prop? (GitHub #119: only the last word of the name was matched, in English, so
// "bicycle", "mountainbike" and Dutch "fiets" missed "the mountain bike".) It matches the name's last word (its head:
// "bike" in "the mountain bike") with an s or es, a word that ends in it ("mountainbike"), the whole name with or
// without spaces, and any other name the prop has (prop.aliases: "bicycle, fiets"). Other words of the name are not
// matched alone: "mountain" would put the bike in every shot of a mountain.
const clean = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim()
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const ARTICLES = new Set(['the', 'a', 'an', 'de', 'het', 'een', 'der', 'die', 'das', 'le', 'la', 'les', 'el', 'los', 'las'])
// a prop's other names as the person typed them (a list, or one line with commas)
export const aliasList = (prop) => [...new Set((Array.isArray(prop?.aliases) ? prop.aliases : String(prop?.aliases || '').split(/[,;\n]/)).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 12)
export const propAliases = (prop) => aliasList(prop).map(clean).filter((a) => a.length > 1)
export function propMatches(prop, text) {
  const t = ` ${clean(text)} `
  if (!t.trim()) return false
  const words = clean(prop?.name).split(' ').filter((w) => w && !ARTICLES.has(w))
  const head = [...words].reverse().find((w) => w.length > 2)
  // a word, letter-bounded (\b doesn't know accented letters)
  const word = (w) => new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, 'u')
  if (head && word(`${esc(head)}(e?s)?`).test(t)) return true
  if (head && head.length >= 4 && word(`[\\p{L}]+${esc(head)}(e?s)?`).test(t)) return true
  if (words.length > 1 && word(`${words.map(esc).join('[\\s-]?')}(e?s)?`).test(t)) return true
  return propAliases(prop).some((a) => word(`${a.split(' ').map(esc).join('[\\s-]?')}(e?s)?`).test(t))
}

// The moment a sketch shows: the action up to where a second step starts (GitHub #118: a whole sequence, "pulls the
// tent flat, clips on the panniers, gets on the bike and rides off", was drawn by MiniMax H3 Image as copies of the same
// person). The first sentence, cut before "then" and the like (in the languages films are often planned in).
const NEXT = /\s*(?:,\s*|\s+)(?:and\s+then|then|afterwards|after that|before|finally|en\s+dan|daarna|vervolgens|dann|danach|puis|ensuite|luego|después|despues)\s+/i
// A list of steps in English present tense ("pulls the tent flat, clips on the panniers, gets on the bike") is cut
// after its first step: a part after a comma that starts with a verb ending in s.
const NOT_VERBS = new Set(['his', 'hers', 'its', 'was', 'has', 'yes', 'this', 'thus', 'plus', 'less', 'across', 'perhaps', 'always', 'towards', 'besides', 'unless', 'whereas', 'sometimes', 'nervous', 'various', 'famous', 'serious', 'glass', 'grass', 'dress'])
export function firstMoment(action) {
  const a = String(action || '').replace(/\s+/g, ' ').trim()
  if (!a) return ''
  const sentence = (a.match(/^.{12,}?[.!?](?=\s+\S)/)?.[0] || a).trim()
  const cut = momentOf(sentence)
  return cut.length >= 12 ? cut : sentence
}
// One sentence cut to its first step: before "then" and the like, and an English list of steps after its first.
function momentOf(sentence) {
  let cut = sentence.split(NEXT)[0].replace(/[\s,;:]+$/, '').trim()
  const parts = cut.split(/,\s+/)
  const lead = (parts[1] || '').split(' ')[0]
  if (parts.length >= 2 && /^[a-z]{3,}s$/.test(lead) && !NOT_VERBS.has(lead)) cut = parts[0]
  return cut
}

// ---------- who a sketch may name (GitHub #125) ----------
// The video's staging names people who are out of frame ("looks at Joris, a meter to her right and out of frame"),
// and H3 Image drew them as strangers. A sketch names only the people in its shot: a sentence (or a part of one after
// a comma) that names anyone else in the film, or says something is out of frame, is left out, and so is everything
// after the first step of each sentence. Without a writer this is all there is, so it errs on leaving words out.
const OUT_OF_FRAME = /(?<![\p{L}])(?:out of (?:the )?(?:frame|shot|view|picture)|off[- ]?(?:screen|camera|frame)|outside (?:the )?frame|not in (?:the )?(?:frame|shot)|(?:buiten|uit) (?:het )?beeld|niet in (?:het )?beeld|au(?:ß|ss)erhalb des bild(?:e|es)?|nicht im bild|hors (?:champ|cadre)|fuera de (?:cuadro|plano|campo)|fuori (?:campo|quadro)|fora de (?:quadro|campo))(?![\p{L}])/iu
const SKIP_WORDS = new Set([...ARTICLES, 'and', 'van', 'von', 'del', 'mr', 'mrs', 'ms', 'dr', 'the'])
// A name as words to look for: the whole name in any case, and each capitalised word of it (3 letters or more) when
// it is written with a capital in the text ("Fien" for "Grandma Fien"), except words the people in the shot share.
function nameFinders(names, keep = []) {
  const kept = new Set(keep.flatMap((n) => String(n || '').toLowerCase().split(/\s+/)))
  const finders = []
  for (const raw of names) {
    const n = String(raw || '').trim().replace(/\s+/g, ' ')
    if (n.length < 2) continue
    finders.push(new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, 'iu'))
    for (const w of n.split(' ')) {
      const lw = w.toLowerCase()
      if (w.length < 3 || SKIP_WORDS.has(lw) || kept.has(lw) || lw === n.toLowerCase()) continue
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?![\\p{L}\\p{N}])`, 'giu')
      finders.push({ test: (t) => [...String(t).matchAll(re)].some((m) => m[0][0] !== m[0][0].toLowerCase()) })
    }
  }
  return finders
}
const names = (text, finders) => finders.some((f) => f.test(text))
// Sentences, with "Dr." and the like kept whole; a semicolon ends one too (each part stands on its own).
const ABBR = /(?:^|\s)(?:dr|mr|mrs|ms|st|prof|mt|jr|sr|vs|no)\.$/i
function sentencesOf(text) {
  const out = []
  let cur = ''
  for (const piece of String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?;])\s+/)) {
    cur = cur ? `${cur} ${piece}` : piece
    if (!ABBR.test(cur)) (out.push(cur), (cur = ''))
  }
  if (cur) out.push(cur)
  return out.map((s) => s.replace(/[\s.!?;,:]+$/, '').trim()).filter(Boolean)
}
// text without the people who aren't in the shot. others: names of the film's people who aren't in it; keep: the names
// of the ones who are (aka: every name they go by, when there are more). A sentence whose first part names someone else is left out whole (the rest hangs on it); a later
// part after a comma is left out on its own. moment: cut each sentence to its first step too.
export function withoutOthers(text, { others = [], keep = [], aka = null, moment = true } = {}) {
  const finders = nameFinders(others, aka || keep)
  const kept = []
  for (const s of sentencesOf(text)) {
    const cut = moment ? momentOf(s) : s
    const parts = cut.split(/,\s+/)
    const bad = (x) => OUT_OF_FRAME.test(x) || names(x, finders)
    if (bad(parts[0])) continue
    const good = parts.filter((x) => !bad(x)).join(', ').replace(/[\s,;:]+$/, '').trim()
    if (good) kept.push(good)
  }
  return kept.map((s) => `${s}.`).join(' ')
}
// The shot's opening moment without anyone else: its first step, and if that names someone out of the shot ("Mila
// looks at Joris"), the words that point at them are taken out ("Mila looks"); if they are still named, nothing.
const TOWARD = '(?:at|to|towards?|with|beside|next to|behind|near|from|across from|opposite|naar|met|bij|tegen|zu|mit|à|avec|vers|a|con|hacia)'
export function sketchMoment(action, { others = [], keep = [], aka = null } = {}) {
  const m = firstMoment(action)
  const clean = withoutOthers(m, { others, keep, aka, moment: false })
  if (clean || !m) return clean
  let t = m
  for (const raw of others) {
    const words = [String(raw || '').trim(), ...String(raw || '').split(/\s+/).filter((w) => w.length >= 3 && !SKIP_WORDS.has(w.toLowerCase()))]
    for (const w of words.filter(Boolean)) t = t.replace(new RegExp(`\\s+${TOWARD}\\s+(?:(?:the|a|an|de|het|een|der|die|das|le|la|les|el|los|las)\\s+)?${esc(w)}(?![\\p{L}\\p{N}])`, 'giu'), '')
  }
  return withoutOthers(t, { others, keep, aka, moment: false })
}
// A staging for a still: the opening of each sentence, the people in the shot only.
export const sketchStaging = (staging, { others = [], keep = [], aka = null } = {}) => withoutOthers(staging, { others, keep, aka, moment: true })

// The framing a still asks for, from the shot's camera ("Close-up, handheld" -> "a close-up"): its shot size, without
// the camera's movement.
const SIZE = /(?<![\p{L}])(?:extreme close[- ]?up|medium close[- ]?up|close[- ]?up|medium (?:wide )?shot|medium wide|medium full shot|medium|cowboy shot|full shot|long shot|extreme wide(?: shot)?|wide(?: shot)?|establishing shot|over[- ]the[- ]shoulder(?: shot)?|two[- ]shot|insert(?: shot)?|point[- ]of[- ]view(?: shot)?|pov(?: shot)?|top[- ]down(?: shot)?|bird'?s[- ]eye view|low[- ]angle(?: shot)?|high[- ]angle(?: shot)?)(?![\p{L}])/iu
const MOVES = /(?<![\p{L}])(?:static|still|locked[- ]off|handheld|hand-held|slow|slowly|fast|push(?:es|ing)? in|pull(?:s|ing)? (?:out|back)|dolly|tracking|track(?:s|ing)?|pan(?:s|ning)?|tilt(?:s|ing)?|zoom(?:s|ing)?|crane|steadicam|gimbal|drift(?:s|ing)?|orbit(?:s|ing)?|arc(?:s|ing)?|follow(?:s|ing)?|moving|moves?|camera)(?![\p{L}])/iu
export function stillFraming(camera) {
  const c = String(camera || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '')
  if (!c) return ''
  const parts = c.split(/\s*[,;]\s*|\s+(?:->|→|=>)\s+/).filter(Boolean)
  const sized = parts.find((x) => SIZE.test(x) && !MOVES.test(x.replace(SIZE, '')))
  const said = sized || parts.find((x) => !MOVES.test(x)) || c.match(SIZE)?.[0] || ''
  return said.replace(/^\w/, (x) => x.toLowerCase())
}

// Animals in a shot are counted apart from people in the sketch's "only people" line.
const ANIMAL = /(?<![\p{L}])(?:dog|puppy|cat|kitten|horse|pony|bird|parrot|crow|raven|owl|cow|sheep|goat|pig|fox|wolf|bear|deer|rabbit|hare|mouse|rat|hamster|fish|dolphin|whale|lion|tiger|elephant|monkey|ape|chicken|duck|goose|swan|squirrel|hond|kat|paard|vogel)s?(?![\p{L}])/iu
export const looksAnimal = (...texts) => texts.some((t) => ANIMAL.test(String(t || '')))

// The film's props a shot shows: the ones its words name (action, staging, camera, how it ends, the line and its
// prompt), plus any the person added on the shot (sh.propsIn), minus any they took off (sh.propsOut), by name.
// props: the film's props; returns them in the film's order.
const same = (a, b) => clean(a) === clean(b)
export function shotProps(props = [], sh = {}) {
  const text = [sh.action, sh.staging, sh.camera, sh.ends, sh.line, sh.prompt].filter(Boolean).join(' ')
  const has = (list, x) => (list || []).some((n) => same(n, x.name))
  return (props || []).filter((x) => x?.name && !has(sh.propsOut, x) && (has(sh.propsIn, x) || propMatches(x, text)))
}

// Whether a sketch's words are already English, so English never costs a writer call (GitHub #118). A cheap guess
// from little words: letters outside the Latin alphabet, or more Dutch, German, French, Spanish, Italian or
// Portuguese little words than English ones, mean it isn't. Words both use ("in", "over", "door") count for neither;
// text with no little words at all (a name, "NIGHT") counts as English.
const EN_WORDS = new Set('the a an and of to on at with his her their its is are was were he she it they them from into onto by for that this then but not out up down through behind toward towards looks stands sits walks holds turns'.split(' '))
const OTHER_WORDS = new Set('de het een en van naar op met zijn haar hij zij ze niet die dat dit maar ook bij uit voor achter langs kijkt staat zit loopt houdt der das und ein eine einen auf sich ist nicht dem des zum zur sie er es le la les un une et des du est sur avec dans pour il elle ils au aux el los las y una con por del se su al lo gli che nel della è um uma não em para'.split(' '))
export function looksEnglish(text) {
  const t = String(text || '')
  if (/[^\P{L}\p{Script=Latin}]/u.test(t)) return false
  let en = 0
  let other = 0
  for (const w of t.toLowerCase().match(/\p{L}+/gu) || []) {
    if (EN_WORDS.has(w)) en++
    else if (OTHER_WORDS.has(w)) other++
  }
  return other === 0 || (en > 0 && other <= en)
}
