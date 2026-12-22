// Who's who for references (2026-12-08): each reference in Create's reference mode (and each picture in an edit)
// carries a small card the person fills in, or IV Studio fills in from the picture: who or what it is, what to take
// from it, and what they do in the shot. Every prompt writer gets the cards, so the prompt names each reference in
// its model's own way with its job and its action, and the idea can be one short line.
// Plain data and words only: the window (Create, Images) and the writers both use it.
// card: { name, role, does, auto }. auto: true while it is IV Studio's guess and nobody has changed it.

// What can be taken from a reference, by its kind. take: the words the writer is given.
export const ROLES = {
  picture: [
    { id: 'person', label: 'Person', take: 'their face, hair, build and clothes, not the picture’s background, light or framing' },
    { id: 'outfit', label: 'Outfit', take: 'only the clothes and accessories, not the face or the background' },
    { id: 'place', label: 'Place', take: 'the place itself (the setting, the light and the mood), not any people in it' },
    { id: 'object', label: 'Object', take: 'only this object, exactly as it looks' },
    { id: 'style', label: 'Style', take: 'only the look (colours, light, texture and style), not what is in it' }
  ],
  video: [
    { id: 'motion', label: 'Moves', take: 'only the movement and the camera, not the people or the place' },
    { id: 'person', label: 'Person', take: 'the person in it (face, hair, build and clothes), not the clip’s background' },
    { id: 'place', label: 'Place', take: 'the place in it, not any people in it' },
    { id: 'style', label: 'Style', take: 'only the look (colours, light and style)' }
  ],
  audio: [
    { id: 'voice', label: 'Voice', take: 'the voice: how they sound' },
    { id: 'music', label: 'Music', take: 'the music, as the shot’s soundtrack' },
    { id: 'sound', label: 'Sound', take: 'the sound effect or the room sound' }
  ]
}
export const DEFAULT_ROLE = { picture: 'person', video: 'motion', audio: 'voice' }
export const rolesFor = (kind) => ROLES[kind] || []
export const roleOf = (kind, id) => rolesFor(kind).find((r) => r.id === id) || rolesFor(kind).find((r) => r.id === DEFAULT_ROLE[kind]) || null

const clean = (s, max = 160) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max)
// a card is worth telling the writer about once it says who or what, or what they do
export const hasCard = (card) => !!(card && (clean(card.name) || clean(card.does)))

// The words a writer gets for one reference: "Maya, a person: take their face, hair, build and clothes, not the
// picture's background, light or framing. What they do in this shot: rides past the café and waves."
export function cardText(kind, card, where = 'shot') {
  if (!hasCard(card)) return ''
  const role = roleOf(kind, card.role)
  const name = clean(card.name, 80)
  const head = name ? `${name}${role ? ` (${role.label.toLowerCase()})` : ''}` : role ? role.label.toLowerCase() : 'this reference'
  const does = clean(card.does, 240).replace(/[.!?]+$/, '')
  return [`${head}: take ${role ? role.take : 'what it shows'}.`, does ? `What ${role?.id === 'person' ? 'they do' : 'it does'} in this ${where}: ${does}.` : ''].filter(Boolean).join(' ')
}

// The idea, when the person wrote none but said on the cards what everyone does: "Maya rides past the café and waves."
export function ideaFromCards(items = []) {
  return items
    .filter((m) => clean(m.card?.does))
    .map((m) => {
      const does = clean(m.card.does, 240).replace(/[.!?]+$/, '')
      const name = clean(m.card.name, 80)
      const starts = name && does.toLowerCase().startsWith(name.toLowerCase())
      const said = name && !starts ? `${name} ${does[0].toLowerCase()}${does.slice(1)}` : does
      return `${said[0].toUpperCase()}${said.slice(1)}.`
    })
    .join(' ')
}

// What the card shows on its front, in a few words: "Maya · Person"
export const cardSummary = (kind, card) => [clean(card?.name, 40), hasCard(card) ? roleOf(kind, card?.role)?.label : ''].filter(Boolean).join(' · ')

// Tidies a guess from the writer into a card: a short name, a role this kind can take, nothing it can't know.
export function cardFromGuess(kind, guess) {
  const role = rolesFor(kind).some((r) => r.id === guess?.role) ? guess.role : DEFAULT_ROLE[kind]
  const name = clean(guess?.name, 60).replace(/^(this is|it is|it's)\s+/i, '').replace(/[.]+$/, '')
  return { name, role, does: '', auto: true }
}
