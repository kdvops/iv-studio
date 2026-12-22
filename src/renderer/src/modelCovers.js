// A cover photo for each picture model (assets/models/<id>.webp), so the model picker is easy to run your eye down
// (Matthew 2026-12-21). They are cover art made with ChatGPT Images, not results from the models, and say so.
// Nano Banana 3 has one id per way to pay for it and one cover.
const FILES = Object.fromEntries(Object.entries(import.meta.glob('./assets/models/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url]))
export const modelCover = (id) => {
  const picture = FILES[/nano-banana-3$/.test(id) ? 'nano-banana-3' : id]
  return picture ? { picture, what: id === 'chatgpt' ? 'Made with ChatGPT Images' : 'Cover art, not a result from this model' } : null
}
