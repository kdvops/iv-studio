// Select, then Delete (Library, Shots, Create → Image's pictures, a shot's runs): the rules the window and the main
// process (bulkdelete.js) both keep, and the words they say. Plain functions, no files: the window imports it too.

// From this many, or when anything picked is used by an edit, a film or a sequence, the person types the number (or
// DELETE) to confirm; below it a Delete N button does, with Cancel focused first.
export const TYPE_FROM = 20
export const typedConfirm = ({ count = 0, inUse = 0 } = {}) => count >= TYPE_FROM || inUse > 0
export const typedOk = (text, count) => {
  const t = String(text ?? '').trim()
  return t !== '' && (t === String(count) || t.toUpperCase() === 'DELETE')
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// A run and everything made from it (its finishes, and their enhanced copies), as job ids: what goes with a run.
export function runFamily(jobs, ids) {
  const gone = new Set(ids || [])
  for (let grew = true; grew; ) {
    grew = false
    for (const j of jobs || []) if (j?.parent && gone.has(j.parent) && !gone.has(j.id)) (gone.add(j.id), (grew = true))
  }
  return [...gone]
}

// "Fox, Rain and 3 more"
export function namesOf(list, max = 3) {
  const names = (list || []).map((x) => `“${x}”`)
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || ''
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`
}

// Why some were left out, counted: "2 rendering, 1 waiting in Finals"
export function whyCounts(skipped) {
  const by = new Map()
  for (const s of skipped || []) by.set(s.why, (by.get(s.why) || 0) + 1)
  return [...by].map(([why, n]) => `${n} ${why}`).join(', ')
}

// The toast once it's done: what went, what was left out and why, what failed
export function doneMessage({ removed = [], skipped = [], failed = [], trashed = 0 } = {}) {
  const parts = []
  parts.push(removed.length ? `Deleted ${removed.length}.` : 'Nothing was deleted.')
  if (trashed) parts.push(`${plural(trashed, 'file')} went to the Recycle Bin.`)
  if (skipped.length) parts.push(`Left out ${skipped.length}: ${whyCounts(skipped)}.`)
  if (failed.length) parts.push(`${failed.length} couldn’t be deleted: ${failed.slice(0, 2).map((f) => `“${f.name}”: ${String(f.error || 'it failed').replace(/\.$/, '')}`).join('; ')}${failed.length > 2 ? `; and ${failed.length - 2} more` : ''}.`)
  return parts.join(' ')
}
