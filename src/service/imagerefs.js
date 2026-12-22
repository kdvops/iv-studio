// Edit / Reference on the Images page (2026-12-13, Matthew: "for images, there's more than just edit. It should be
// edit/reference, because some models like Qwen and Flux can take references"). Edit changes picture 1, and the result
// keeps picture 1's shape. Reference makes a NEW picture from every picture added (a person, an object, a place, a
// look) in the shape and size the person picks, never picture 1's.
// Plain data and words only: the window (Images), the service (images.js, fal.js) and the writer all use it.
import { cardText, hasCard, ideaFromCards, roleOf } from './refcards.js'

// What each family does with references, and how the new picture's size is set without picture 1:
//   max     the most references it takes in Reference (Edit keeps its own limit, images.js maxRefs)
//   size    how the chosen shape and size reach the model
//   names   how the prompt names the references (imagewriter.js refName)
// Families not listed here make pictures from words only, or always follow picture 1 (see REFERENCE_NO).
export const REFERENCE_FAMILIES = {
  flux2: { max: 6, size: 'An empty Flux.2 latent at the chosen width and height; every reference goes in as a reference latent.', names: 'image 1, image 2' },
  flux3: { max: 6, size: 'An empty Flux.2 latent at the chosen width and height; the references go in through ReferenceMultiLatent.', names: 'image 1, image 2' },
  krea2: { max: 2, mp: 2, size: 'An empty latent at the chosen width and height (up to 2 MP); the Krea 2 edit nodes fit each reference to it (fit mode). Two references: the place first, then the person.', names: 'image 1, image 2' },
  qwen21: { max: 3, size: 'An empty latent at the chosen width and height instead of the encoder’s latent in picture 1’s shape.', names: '<image1>, <image2>' },
  h3image: { max: 16, size: 'MiniMax H3 Image conditioning at the chosen width and height (4 to 16 MP).', names: '<Picture 1>, <Picture 2>' },
  chatgpt: { max: 4, size: 'The shape is asked for in the instruction, then the picture is cropped to it exactly. ChatGPT picks the size.', names: 'image 1, image 2' },
  'fal-nano-banana': { max: 10, size: 'aspect_ratio set to the chosen shape (Edit sends auto).', names: 'the first image, the second image' },
  'fal-nano-banana-3': { max: 14, size: 'aspect_ratio set to the chosen shape (Edit sends auto).', names: 'the first image, the second image' },
  'fal-seedream': { max: 10, size: 'image_size as width and height at about 4 MP (its 2K) in the chosen shape.', names: 'Image 1, Image 2' },
  'fal-flux3': { max: 10, size: 'aspect_ratio set to the chosen shape, at 1k (Edit sends auto).', names: 'image 1, image 2' },
  'fal-gpt-image': { max: 16, size: 'image_size as width and height at about 1 MP in the chosen shape.', names: 'image 1, image 2' },
  'hf-nano-banana-3': { max: 14, size: 'The CLI’s --aspect-ratio set to the chosen shape.', names: 'the first image, the second image' },
  'comfy-nano-banana-3': { max: 14, size: 'The node’s aspect ratio set to the chosen shape.', names: 'the first image, the second image' }
}
// Why the others can't, said on their tile.
export const REFERENCE_NO = {
  moss: 'Moss makes new pictures from words only.',
  zimage: 'Z-Image Turbo makes new pictures from words only.',
  sdxl: 'SDXL makes new pictures from words only.',
  h3: 'An H3 still comes from words and your H3 character LoRAs.',
  'fal-ideogram': 'Ideogram takes no pictures, only words.'
}

// A family as the window sees it (images.js status), with what it does in Reference added:
// reference (it can now), canReference (once it's set up), referenceMax, referenceNote.
export function withReference(f) {
  const r = REFERENCE_FAMILIES[f.id]
  if (!r) return { ...f, reference: false, canReference: false, referenceMax: 0, referenceNote: REFERENCE_NO[f.id] || `${f.label} can’t make a picture from references.` }
  // the same parts as its Edit (Krea 2's edit LoRA and nodes, Flux 3's ReferenceMultiLatent, a fal.ai key...)
  const ready = !!f.ready && !!f.edit
  return { ...f, reference: ready, canReference: f.canEdit !== false, referenceMax: r.max, referenceMp: r.mp || null, referenceNote: ready ? null : f.editNote || null }
}

// The most pictures a family takes in this mode.
export const maxRefsFor = (fam, mode) => (mode === 'reference' ? fam?.referenceMax || REFERENCE_FAMILIES[fam?.id]?.max || 0 : fam?.maxRefs || 6)

// The modes that take pictures.
export const takesRefs = (mode) => mode === 'edit' || mode === 'reference'

// The quick role pick on each reference card: four of refcards.js picture roles, in the words Matthew used.
export const QUICK_ROLES = [
  { id: 'person', label: 'Person' },
  { id: 'object', label: 'Object' },
  { id: 'place', label: 'Place' },
  { id: 'style', label: 'Style' }
]
// a card that tells the writer something: a name, an action, or a role picked
export const saysSomething = (card) => !!(card && (hasCard(card) || card.role))

// A card as one line for the writer, role and all, even when only the role was picked: "a place: take the place
// itself (the setting, the light and the mood), not any people in it."
export function referenceLine(card) {
  if (!card) return ''
  if (hasCard(card)) return cardText('picture', card, 'picture')
  if (!card.role) return ''
  const role = roleOf('picture', card.role)
  return role ? `a ${role.label.toLowerCase()}: take ${role.take}.` : ''
}

// The idea, when the person wrote none: what the cards say everyone does, or else who is in it.
export function referenceIdea(cards = []) {
  const said = ideaFromCards(cards.map((card) => ({ card })).filter((m) => m.card))
  if (said) return said
  const named = cards.filter((c) => c && String(c.name || '').trim()).map((c) => String(c.name).trim())
  if (named.length) return `A new picture with ${named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named[0]}.`
  return cards.some((c) => c?.role) ? 'A new picture made from these references, each used for its role.' : ''
}

// Cards as the service keeps them: one per reference, in order, as a role word ('place') or a card object.
export function cardsFor(refs = [], cards = []) {
  const list = Array.isArray(cards) ? cards : refs.map((r) => cards?.[r] || null)
  return refs.map((_, i) => {
    const c = list[i]
    if (!c) return null
    if (typeof c === 'string') return roleOf('picture', c)?.id === c ? { name: '', role: c, does: '' } : null
    const out = { name: String(c.name || '').trim().slice(0, 60), role: roleOf('picture', c.role)?.id === c.role ? c.role : null, does: String(c.does || '').trim().slice(0, 240) }
    return out.name || out.role || out.does ? out : null
  })
}

// The price of a paid set: { usd, perPicture, about }. A picture made with references (Edit or Reference) costs the
// model's edit price plus what each reference adds (fal.js families' editPrice and editPerRef).
export function picturePrice(fam, { count = 1, refs = 0, mode = 'generate' } = {}) {
  const withRefs = takesRefs(mode)
  const each = (withRefs ? fam.editPrice || fam.price : fam.price) + (withRefs ? (fam.editPerRef || 0) * refs : 0)
  return { usd: Math.round(each * count * 100) / 100, perPicture: Math.round(each * 100) / 100, about: !!fam.about }
}
