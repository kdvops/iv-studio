// A picture for each picture model (assets/models/<id>.webp), so the model picker is easy to run your eye down
// (Matthew 2026-12-21: "lets get cover art from each of these models actually instead of faking it"). MADE lists the
// ones the model itself painted: the local ones on an RTX 4090 with IV Studio's own settings, the online ones on the
// Higgsfield plan. Flux.2 Klein's is still a drawn stand-in, and says so.
const FILES = Object.fromEntries(Object.entries(import.meta.glob('./assets/models/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url]))
const MADE = {
  chatgpt: 'ChatGPT Images',
  flux3: 'Flux 3 Klein',
  krea2: 'Krea 2',
  moss: 'Moss',
  qwen21: 'Qwen Image 2.1',
  zimage: 'Z-Image Turbo',
  sdxl: 'SDXL',
  h3image: 'MiniMax H3 Image',
  h3: 'MiniMax H3',
  'nano-banana-3': 'Nano Banana 3',
  'fal-nano-banana': 'Nano Banana 2.1',
  'fal-seedream': 'Seedream 5.5',
  'fal-flux3': 'FLUX 3',
  'fal-gpt-image': 'GPT Image 2.6',
  'fal-ideogram': 'Ideogram 4.6'
}
export const modelCover = (id) => {
  const key = /nano-banana-3$/.test(id) ? 'nano-banana-3' : id
  const picture = FILES[key]
  return picture ? { picture, what: MADE[key] ? `Made with ${MADE[key]}` : 'Drawn stand-in, not a result from this model' } : null
}
