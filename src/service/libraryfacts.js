// How each Library item was made, for the viewer's "How it was made" (MediaLibrary.jsx Details): facts as
// [label, value] rows, and the words it came from (prompt, negative prompt, lyrics) each with its own Copy.
// Shots, sequences and Replace renders get theirs from studio.js renderFacts; this covers pictures, songs, sounds
// and voice lines from their own saved records. Only what the record holds is shown: nothing is guessed.
import { familyOfModel, familySampler, familyScheduler, IMAGE_FAMILIES } from './images.js'
import { QUICK_ROLES } from './imagerefs.js'
import { roleOf } from './refcards.js'

const fileOnly = (f) => String(f).split(/[\\/]/).pop()
const isFile = (f) => /\.(safetensors|sft|gguf|ckpt|pt|pth)$/i.test(String(f || ''))
const loraWords = (loras) =>
  (loras || [])
    .filter((l) => l?.name)
    .map((l) => `${fileOnly(l.name).replace(/\.safetensors$/i, '')}${l.strength != null && l.strength !== 1 ? ` ${l.strength}` : ''}`)
    .join(', ')

function facts() {
  const rows = []
  const add = (k, v) => v != null && v !== '' && rows.push([k, String(v)])
  return [rows, add]
}

const PICTURE_ENGINES = { codex: 'ChatGPT, through your Codex', fal: 'Your fal.ai key', hfplan: 'Your Higgsfield plan', comfyapi: 'Comfy credits' }
const PICTURE_MODES = { generate: 'Made from words', edit: 'Edit of your pictures', reference: 'Made from your references', frame: 'A frame from a video', tool: 'Picture tool' }
// a reference's file, with who or what it was when its card said: "maya.png (Maya, person)"
const refWords = (r) =>
  r.refs
    .map((f, i) => {
      const c = r.cards?.[i]
      // the role in the quick pick's words (Person, Object, Place, Style), else the card's own (Outfit)
      const role = c?.role ? (QUICK_ROLES.find((q) => q.id === c.role) || roleOf('picture', c.role))?.label.toLowerCase() : ''
      const said = [c?.name, role].filter(Boolean).join(', ')
      return `${fileOnly(f)}${said ? ` (${said})` : ''}`
    })
    .join(', ')

// a picture set (images.js record); n: which picture of the set (0-based)
export function pictureFacts(r, n = 0) {
  const [rows, add] = facts()
  const local = !r.engine && r.mode !== 'frame' && r.mode !== 'tool'
  const fam = local ? IMAGE_FAMILIES.find((f) => f.id === r.family) || familyOfModel(String(r.model || '')) : null
  add('Model', r.familyLabel || null)
  add('Model file', local && isFile(r.model) ? fileOnly(r.model) : null)
  add('Kind', PICTURE_MODES[r.mode] || null)
  add('Made on', PICTURE_ENGINES[r.engine] || (local ? 'This PC' : null))
  add('Shape', r.mode === 'reference' && r.aspect ? r.aspect : null)
  add('Size', r.width && r.height ? `${r.width} × ${r.height}` : null)
  add('LoRAs', loraWords(r.loras) || null)
  add('Seed', r.seed != null ? r.seed : null)
  if ((r.count || 1) > 1) add('Picture', `${n + 1} of ${r.count}`)
  add('Steps', r.steps ?? null)
  add('CFG', r.cfg ?? null)
  // a sampler or scheduler not picked in More is the family's own
  add('Sampler', r.sampler || (fam ? familySampler(fam) : null))
  add('Scheduler', r.scheduler || (fam ? familyScheduler(fam) : null))
  add('Text encoder', r.textEncoder ? fileOnly(r.textEncoder) : null)
  add('VAE', r.vae ? fileOnly(r.vae) : null)
  add('Pictures used', r.mode === 'edit' && r.refs?.length ? refWords(r) : null)
  add('References', r.mode === 'reference' && r.refs?.length ? refWords(r) : null)
  return { facts: rows, prompt: r.prompt || null, negative: r.negative || null }
}

// a song (music.js record)
export function songFacts(s) {
  const [rows, add] = facts()
  add('Model', s.engine === 'minimax' ? 'MiniMax Music 3' : 'ACE-Step 1.5')
  add('Length', s.seconds ? `${s.seconds} s asked` : null)
  add('Seed', s.seed ?? null)
  add('Tempo', s.bpm ? `${s.bpm} BPM` : null)
  add('Key', s.key || null)
  add('Time signature', s.timesignature ? `${s.timesignature}/4` : null)
  add('Language', s.language || null)
  add('Instrumental', s.instrumental ? 'Yes' : null)
  add('Remix of', s.remix ? `${s.remix.sourceName || fileOnly(s.remix.source || '')}${s.remix.strength != null ? `, strength ${s.remix.strength}` : ''}` : null)
  return { facts: rows, prompt: s.caption || null, lyrics: s.lyrics || null }
}

// a sound (sounds.js record); kind: its kind's label
export function soundFacts(s, kind) {
  const [rows, add] = facts()
  add('Kind', kind || null)
  add('Length', s.seconds ? `${s.seconds} s asked` : null)
  add('Takes', s.takes || null)
  add('Seed', s.seed ?? null)
  return { facts: rows, prompt: s.description || null }
}

const VOICE_ENGINES = { voxcpm2: 'VoxCPM2' }

// a voice line (voices.js line)
export function lineFacts(l) {
  const [rows, add] = facts()
  add('Voice', l.voice || null)
  add('Engine', VOICE_ENGINES[l.engine] || l.engine || null)
  add('Seed', l.seed ?? null)
  return { facts: rows, prompt: l.text || null }
}
