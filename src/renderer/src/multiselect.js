// Select mode's picking (MultiSelect.jsx): click toggles one, Shift+click takes the range from the last one clicked,
// Select all (or Ctrl+A) takes everything that matches the page's filter and search. order is the list as the page
// sorts it, every match, including tiles further down that haven't loaded yet: Select all means all that match, and
// the bar says so. Plain functions, so the test can check them.

export function toggleKey(sel, key) {
  const s = new Set(sel)
  s.has(key) ? s.delete(key) : s.add(key)
  return s
}

// the keys from a to b in the page's order, both ends in
export function rangeKeys(order, a, b) {
  const i = order.indexOf(a)
  const j = order.indexOf(b)
  if (i < 0 || j < 0) return [b].filter((k) => order.includes(k))
  const [lo, hi] = i < j ? [i, j] : [j, i]
  return order.slice(lo, hi + 1)
}

// One click in Select mode: { sel, anchor } after it. Shift adds the range from the anchor (which stays put, so a
// second Shift+click grows or moves the range from the same place); a plain click toggles and moves the anchor.
export function clickSelect({ sel = new Set(), anchor = null } = {}, key, order, { shift = false } = {}) {
  if (shift && anchor != null && order.includes(anchor)) {
    const s = new Set(sel)
    for (const k of rangeKeys(order, anchor, key)) s.add(k)
    return { sel: s, anchor }
  }
  return { sel: toggleKey(sel, key), anchor: key }
}

export const selectAll = (order) => new Set(order)

// what's still picked once the filter or the list changes: only what still matches
export function pruneTo(sel, order) {
  const keep = new Set(order)
  const s = new Set([...sel].filter((k) => keep.has(k)))
  return s.size === sel.size ? sel : s
}

// The bar's words. matching: everything the filter and search leave; shown: how many tiles are on the page so far.
export function selectWords(n, { matching = 0, shown = matching } = {}) {
  const more = matching > shown
  return {
    count: n === 0 ? 'Nothing selected' : n === matching && more ? `All ${matching} selected` : `${n} selected`,
    hint: n === matching && more ? `including ${matching - shown} further down` : '',
    all: more ? `Select all ${matching}` : 'Select all',
    allTitle: more ? `Every one that matches the filter and search, ${matching - shown} of them not on the screen yet` : 'Every one that matches the filter and search'
  }
}

// Ctrl+A belongs to a text box while one has the focus
export const typingIn = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '') || !!el.isContentEditable)
