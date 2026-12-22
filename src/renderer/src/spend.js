// A paid step in words, for the chat and the activity log: Comfy.org credits (the spending limit's), Higgsfield plan
// credits or fal.ai dollars. Same words as spending.js spendWords.
export function spendText({ provider, credits = 0, usd = 0, about = false } = {}) {
  const n = (v) => Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (provider === 'higgsfield-plan') return `${n(credits)} credits on your Higgsfield plan`
  if (provider === 'fal') return `${about ? 'about ' : ''}$${Number(usd || 0).toFixed(2)} on your fal.ai key`
  return `${n(credits)} credits ($${Number(usd || 0).toFixed(2)})`
}
