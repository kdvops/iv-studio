// What the Dashboard's "What if?" box types while it's empty (Matthew 2026-12-21): ideas made from what the person has
// been working on. Within reason: it only uses the names they gave their characters and projects and the time of year,
// worked out on this PC. It never repeats a prompt, a shot's name (those start as the prompt's first words) or a file's
// name, and says nothing personal in Incognito.
export const STARTERS = [
  'A fox crossing a frozen lake at dawn',
  'A lighthouse keeper lights the lamp as a storm rolls in',
  'A tiny robot waters the last plant on a rooftop',
  'An old train pulls into a station covered in vines'
]
const SOLO = [
  '{a} runs for the last train in the rain',
  '{a} opens a door that wasn’t there yesterday',
  '{a} walks through a night market, neon on wet streets',
  '{a} finds a letter with their own name on it',
  '{a} dances alone in an empty diner',
  '{a} looks up as the city lights go out'
]
const PAIR = ['{a} and {b} argue over a map in a tiny car', '{a} and {b} meet again after ten years', '{a} teaches {b} to skate', '{a} and {b} share the last slice of pizza on a rooftop']
const SEASON = {
  winter: ['{a} catches the first snow of the year', 'A snow globe where the village is alive'],
  spring: ['{a} cycles under falling blossom', 'A garden wakes up in fast motion'],
  summer: ['{a} jumps into the sea at sunset', 'An ice cream van chased across the dunes'],
  autumn: ['{a} kicks through a street full of leaves', 'A scarecrow turns its head at dusk']
}
const seasonOf = (month) => ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][month]
const first = (name) => String(name || '').trim().split(/\s+/)[0]
const UNTITLED = /^(untitled|new |my (film|project))/i
const RECENT_DAYS = 45

// { characters: [{ id, name }], shots: [{ character, updatedAt }], films: [{ id, name, kind, step, updatedAt }], incognito,
// now } → up to six [{ text, film? }], the most relevant first; film: the project it's about (Try it opens it).
export function suggestions({ characters = [], shots = [], films = [], incognito = false, now = new Date() } = {}) {
  if (incognito) return STARTERS.map((text) => ({ text }))
  const day = Math.floor(now.getTime() / 864e5)
  const pick = (list, k = 0) => list[(day + k) % list.length]
  const fresh = (x) => now.getTime() - new Date(x.updatedAt || 0).getTime() < RECENT_DAYS * 864e5
  // the cast, whoever was in a shot most recently first
  const used = new Map()
  for (const s of shots) if (s.character && s.character !== 'none' && (used.get(s.character) || '') < String(s.updatedAt || '')) used.set(s.character, String(s.updatedAt || ''))
  const cast = characters.filter((c) => first(c.name)).sort((x, y) => (used.get(y.id) || '').localeCompare(used.get(x.id) || ''))
  const [a, b] = cast.map((c) => first(c.name))
  const fill = (t) => t.replace('{a}', a).replace('{b}', b)
  const film = films.filter((f) => f.step !== 'watch' && f.name && !UNTITLED.test(f.name) && fresh(f)).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0]
  const season = SEASON[seasonOf(now.getMonth())]
  const out = [
    film && { text: `Pick up ${film.name} where you left off`, film: film.id },
    a && { text: fill(pick(SOLO)) },
    a && b && a !== b && { text: fill(pick(PAIR)) },
    { text: a ? fill(season[0]) : season[1] },
    a && { text: fill(pick(SOLO, 3)) },
    { text: pick(STARTERS) },
    ...(a ? [] : STARTERS.filter((t) => t !== pick(STARTERS)).map((text) => ({ text })))
  ].filter(Boolean)
  return out.slice(0, 6)
}
