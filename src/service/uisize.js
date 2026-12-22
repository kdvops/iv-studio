// How big the window's interface is drawn (Electron's zoom factor), from the window's size and Settings →
// Accessibility. Pages are laid out for about 1600 x 1000. Automatic grows the interface with a bigger window (like
// browser zoom, so the layout's own breakpoints still apply), to 150% at most, so a full-screen window on a large
// monitor isn't a small laptop-sized layout in one corner. On a very wide screen (GitHub #115, 3440 x 1440) the
// height decides and everything goes to about 140%, so Interface size can hold it at 100% or make it smaller (85%),
// and the pages' grids then fit more columns. Text size scales on top of either.

// Settings → Accessibility → Text size: the whole window scales, like browser zoom
export const TEXT_SIZES = { normal: 1, large: 1.15, larger: 1.3 }
// Settings → Accessibility → Interface size: null grows with the window (the default, as before)
export const UI_SIZES = { auto: null, normal: 1, compact: 0.85 }

// The zoom factor for a window of w x h (content size, in screen pixels), in steps of 5%.
export function zoomFor({ w, h, textSize = 'normal', uiSize = 'auto' } = {}) {
  const fixed = UI_SIZES[uiSize] ?? null
  const base = fixed ?? Math.min(1.5, Math.max(1, Math.min(w / 1600, h / 1000)))
  const scale = TEXT_SIZES[textSize] || 1
  return Math.round(base * scale * 20) / 20
}
