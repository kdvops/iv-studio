// The person's prompt writer looks at one reference and suggests its card (refcards.js): a short "who or what" and
// what to take from it. "What they do" stays the person's: a picture can't say what happens in the shot.
// A guess made when a reference is added never starts anything (no local writer is booted for it): when the local
// writer is off, or can't see pictures, it answers null and the card waits for the person or for "Fill this in".
import { askWriter, writerSees } from './filmcraft.js'
import { isHarness } from './harness.js'
import { jpegOf, ollamaStatus } from './prompter.js'
import { DEFAULT_ROLE, cardFromGuess, rolesFor } from './refcards.js'

export const GUESS_SYSTEM = `You help someone new to video making label a reference they attached to a shot.
Look at the picture and answer with JSON: "name" is who or what it shows in 2 to 6 plain words, by how it looks (a woman in a dark top, a ginger cat, a harbour with coloured houses, a red sports car). Never guess a person's real name, age in years, ethnicity or job. "role" is what the shot most likely takes from it.`

export function guessSchema(kind) {
  return {
    type: 'object',
    properties: { name: { type: 'string', description: 'Who or what it shows, 2 to 6 plain words.' }, role: { type: 'string', enum: rolesFor(kind).map((r) => r.id) } },
    required: ['name', 'role'],
    additionalProperties: false
  }
}

// { writer: { engine, model }, kind, file, boot } -> card or null. boot: true when the person asked ("Fill this in"),
// so a local writer that's off may be started by the caller first.
export async function guessCard({ writer, kind, file, cpu = false, boot = false, ask = askWriter, frame = jpegOf, status = ollamaStatus, sees = writerSees }) {
  if (kind === 'audio') return { name: '', role: DEFAULT_ROLE.audio, does: '', auto: true }
  if (!rolesFor(kind).length || !file) return null
  const w = writer?.engine === 'contextir' ? { engine: 'local' } : writer || { engine: 'local' }
  if (!isHarness(w.engine)) {
    if (!boot && !(await status()).running) return null
    if (!(await sees(w))) return null
  }
  const data = await frame({ file, at: kind === 'video' ? 0.3 : undefined })
  const roles = rolesFor(kind).map((r) => `${r.id}: take ${r.take}`).join('\n')
  const user = `This is a ${kind === 'video' ? 'frame from a video clip' : 'picture'} attached as a reference${w.engine === 'claude' ? ' (the image file in your working folder: open it with the Read tool)' : ''}.\nRoles it can have:\n${roles}\n\nAnswer as JSON: { "name": "...", "role": "..." }.`
  const out = await ask(w, { system: GUESS_SYSTEM, user, schema: guessSchema(kind), cpu, temperature: 0.2, ctx: 4096, maxTokens: 200, images: [{ name: 'reference.jpg', data }], timeoutMs: 120000 })
  const card = cardFromGuess(kind, out)
  return card.name ? card : null
}
