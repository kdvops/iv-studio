// The "How it works" tours: every tour a page asks for exists, and every step reads well.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOURS, TOUR_FOR_ART, TOUR_PAGES } from '../src/renderer/src/tours.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const comps = path.join(here, '../src/renderer/src/components')
let failed = 0
const check = (name, fn) => {
  try {
    fn()
    console.log(`ok  ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name}: ${err.message}`)
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

check('every tour has steps with a title and words', () => {
  for (const [id, t] of Object.entries(TOURS)) {
    assert(t.title && t.steps.length, `${id} is empty`)
    for (const s of t.steps) {
      assert(s.title && s.text, `${id} has a step without a title or words`)
      assert(s.text.length <= 260, `${id}: "${s.title}" runs long`)
      assert(!/[—]/.test(s.title + s.text), `${id}: "${s.title}" has an em dash`)
      for (const sel of [].concat(s.at || [])) assert(typeof sel === 'string' && sel.trim() && (sel.match(/\(/g) || []).length === (sel.match(/\)/g) || []).length, `${id}: bad selector ${sel}`)
    }
  }
})

check('every banner art points at a tour', () => {
  for (const [art, id] of Object.entries(TOUR_FOR_ART)) assert(TOURS[id], `${art} -> ${id} is missing`)
})

check('every tour a page asks for exists', () => {
  const files = fs.readdirSync(comps, { recursive: true }).filter((f) => f.endsWith('.jsx'))
  let asked = 0
  for (const f of files) {
    const src = fs.readFileSync(path.join(comps, f), 'utf8')
    for (const m of src.matchAll(/<Hero\b[^>]*\bhelp="([a-z-]+)"|<Help\b[^>]*\bpage="([a-z-]+)"/g)) {
      const id = m[1] || m[2]
      asked++
      assert(TOURS[id], `${f} asks for "${id}"`)
    }
    for (const m of src.matchAll(/<Hero\b[^>]*\bart="([a-z-]+)"/g)) assert(TOUR_FOR_ART[m[1]] || /help=/.test(m[0]) || m[1] === 'music', `${f}: art "${m[1]}" has no tour`)
  }
  assert(asked >= 8, `only ${asked} pages name a tour`)
})

// A renamed class or step heading silently drops a step, so every class and heading a tour names must still be
// in the window's code.
check('every class and step heading a tour points at is still in the code', () => {
  const src = fs
    .readdirSync(path.join(here, '../src/renderer/src'), { recursive: true })
    .filter((f) => /\.(jsx|js)$/.test(f) && !f.endsWith('tours.js'))
    .map((f) => fs.readFileSync(path.join(here, '../src/renderer/src', f), 'utf8'))
    .join('\n')
  const missing = []
  for (const [id, t] of Object.entries(TOURS))
    for (const s of t.steps)
      for (const sel of [].concat(s.at || [])) {
        if (sel.startsWith('step:')) {
          const h = sel.slice(5)
          if (!src.includes(`"${h}"`) && !src.includes(`'${h}'`)) missing.push(`${id}: heading "${h}"`)
          continue
        }
        for (const [, cls] of sel.matchAll(/\.([a-zA-Z][\w-]*)/g)) if (!new RegExp(`[\\s"'\`]${cls}[\\s"'\`]`).test(src)) missing.push(`${id}: .${cls}`)
      }
  assert(!missing.length, missing.join(', '))
})

// Every place in the app a person can land on, the component that draws it and the tour its "?" starts. A new page in
// App.jsx's page switch must be added here with a tour; the checks below hold each part of it.
const INVENTORY = [
  ['home', 'Dashboard.jsx', 'home'],
  ['create', 'Create.jsx', 'create'],
  ['create (image)', 'Images.jsx', 'image'],
  ['loras', 'Loras.jsx', 'loras'],
  ['audio', 'AudioHome.jsx', 'audio'],
  ['voices', 'Voices.jsx', 'voices'],
  ['lines', 'Voices.jsx', 'lines'],
  ['music', 'Music.jsx', 'music'],
  ['sounds', 'Sounds.jsx', 'sounds'],
  ['media', 'MediaLibrary.jsx', 'library'],
  ['media (viewer)', 'MediaLibrary.jsx', 'viewer'],
  ['library', 'Library.jsx', 'shots'],
  ['shot', 'Shot.jsx', 'shot'],
  ['projects', 'Projects.jsx', 'projects'],
  ['project', 'Projects.jsx', 'project'],
  ['sequences', 'Sequences.jsx', 'sequences'],
  ['sequence', 'Sequences.jsx', 'sequence'],
  ['edits', 'Edit.jsx', 'edits'],
  ['edit', 'edit/Editor.jsx', 'editor'],
  ['workflows', 'Workflows.jsx', 'workflows'],
  ['anime', 'Anime.jsx', 'anime'],
  ['replace', 'Replace.jsx', 'replace'],
  ['reel', 'Reel.jsx', 'reel'],
  ['framerepair', 'FrameRepairPage.jsx', 'framerepair'],
  ['musicvideo', 'MusicVideo.jsx', 'musicvideo'],
  ['musicvideo (one open)', 'MusicVideo.jsx', 'musicvideo-project'],
  ['keyframes', 'Keyframes.jsx', 'keyframes'],
  ['keyframes (one open)', 'Keyframes.jsx', 'keyframes-project'],
  ['animalcam', 'AnimalCam.jsx', 'animalcam'],
  ['animalcam (one open)', 'AnimalCam.jsx', 'animalcam-project'],
  ['effects', 'Effects.jsx', 'effects'],
  ['shinobi', 'Shinobi.jsx', 'shinobi'],
  ['shinobi-film', 'Shinobi.jsx', 'shinobi-film'],
  ['sizzle', 'Sizzle.jsx', 'sizzle'],
  ['sizzle-project', 'Sizzle.jsx', 'sizzle-project'],
  ['rebuild', 'Rebuild.jsx', 'rebuild'],
  ['rebuild-project', 'Rebuild.jsx', 'rebuild-project'],
  ['characters', 'Characters.jsx', 'characters'],
  ['characters (bible)', 'CharacterProfile.jsx', 'character-profile'],
  ['character', 'Characters.jsx', 'character'],
  ['setup', 'Setup.jsx', 'setup'],
  ['space', 'Space.jsx', 'space'],
  ['cloud', 'Cloud.jsx', 'cloud'],
  ['settings', 'Settings.jsx', 'settings'],
  ['render tray', 'RenderHub.jsx', 'tray'],
  ['incognito intro', 'IncognitoIntro.jsx', 'incognito'],
  ['chat', 'ChatPanel.jsx', 'chat']
]
// tours started from somewhere other than a page's "?": the whole-app tour from Settings, About
const OTHER_STARTS = { full: ['Settings.jsx', "startTour('full')"] }
const read = (f) => fs.readFileSync(path.join(comps, f), 'utf8')
// the tours a component's "?" buttons can start: help= on a banner, page= on Help, or a banner's art
const asksFor = (src) => {
  const ids = new Set()
  for (const m of src.matchAll(/<(?:Hero|Stage|Help)\b[^>]*?\b(?:help|page)="([a-z-]+)"/gs)) ids.add(m[1])
  for (const m of src.matchAll(/<(?:Hero|Stage)\b([^>]*?)>/gs)) {
    const art = m[1].match(/\bart="([a-z-]+)"/)?.[1]
    if (art && !/\bhelp=/.test(m[1]) && TOUR_FOR_ART[art]) ids.add(TOUR_FOR_ART[art])
  }
  return ids
}

check('every page in App.jsx is in the inventory', () => {
  const app = fs.readFileSync(path.join(here, '../src/renderer/src/App.jsx'), 'utf8')
  const pages = [...new Set([...app.matchAll(/page === '([a-z-]+)' &&/g)].map((m) => m[1]))]
  assert(pages.length >= 30, `only ${pages.length} pages found in App.jsx`)
  const listed = new Set(INVENTORY.map(([v]) => v.split(' ')[0]))
  const missing = pages.filter((p) => !listed.has(p))
  assert(!missing.length, `not in the inventory: ${missing.join(', ')}`)
})

check('every place in the inventory has a tour, and its component asks for it', () => {
  const bad = []
  for (const [view, file, id] of INVENTORY) {
    if (!TOURS[id]) bad.push(`${view}: no tour "${id}"`)
    else if (!asksFor(read(file)).has(id)) bad.push(`${view}: ${file} has no "?" for "${id}"`)
  }
  assert(!bad.length, bad.join('; '))
})

check('every tour can be started from somewhere', () => {
  const reachable = new Set([...INVENTORY.map(([, , id]) => id), ...Object.values(TOUR_FOR_ART)])
  for (const [id, [file, call]] of Object.entries(OTHER_STARTS)) {
    assert(read(file).includes(call), `${file} no longer starts "${id}"`)
    reachable.add(id)
  }
  const orphans = Object.keys(TOURS).filter((id) => !reachable.has(id))
  assert(!orphans.length, `no "?" starts: ${orphans.join(', ')}`)
})

check('tours stay short, with clear step titles', () => {
  // the tours added for the pages that had none are 3 to 7 steps; the older pages may run longer
  const NEW = ['viewer', 'tray', 'incognito', 'character-profile', 'chat', 'keyframes', 'keyframes-project', 'musicvideo', 'musicvideo-project', 'anime', 'animalcam', 'animalcam-project']
  const MAX = { settings: 24, full: 16, create: 16 }
  for (const [id, t] of Object.entries(TOURS)) {
    const n = t.steps.length
    if (NEW.includes(id)) assert(n >= 3 && n <= 7, `${id} has ${n} steps (3 to 7)`)
    assert(n >= 2 && n <= (MAX[id] || 14), `${id} has ${n} steps`)
    const titles = t.steps.map((s) => s.title)
    assert(new Set(titles).size === titles.length, `${id} repeats a step title`)
    for (const s of t.steps) {
      assert(s.title.length <= 40, `${id}: title "${s.title}" is long`)
      assert(!/[\u2014\u2013]/.test(s.title + s.text + t.title), `${id}: "${s.title}" has a long dash`)
      assert(!/\s{2,}/.test(s.text), `${id}: "${s.title}" has a double space`)
      assert(/[.?!:)’'"]$/.test(s.text.trim()), `${id}: "${s.title}" doesn't end a sentence`)
    }
    // a tour that only goes on other pages (go) can't start from a "?" on one
    assert(id === 'full' || t.steps.some((s) => !s.go), `${id} has only go steps`)
  }
})

check('every place the chat can show is a tour on a real page', () => {
  const app = fs.readFileSync(path.join(here, '../src/renderer/src/App.jsx'), 'utf8')
  const pages = new Set([...app.matchAll(/page === '([a-z-]+)'/g)].map((m) => m[1]))
  for (const [id, place] of Object.entries(TOUR_PAGES)) {
    assert(TOURS[id], `TOUR_PAGES.${id} has no tour`)
    assert(pages.has(place.page), `TOUR_PAGES.${id} goes to unknown page ${place.page}`)
    assert(TOURS[id].steps.some((s) => s.at), `TOUR_PAGES.${id} has nothing to light up`)
  }
})

check('a part in the title bar is lit on the bar, not just under it', () => {
  const tour = read('Tour.jsx')
  assert(!/Math\.max\([a-z]+\.top, 48\)/.test(tour), 'the light still has a fixed 48 px floor')
  assert(/const inBar = \(el\) => !!el\.closest\(BAR\)/.test(tour) && /const BAR = 'header\.titlebar'/.test(tour), 'no title-bar test')
  assert((tour.match(/floorOf\(el(, [rb])?\)/g) || []).length >= 2, 'the light and its follower must both use floorOf')
  assert(/!inBar\(el\) && \(r\.top < floor|if \(inBar\(el\)\) return/.test(tour), 'a title-bar part must not scroll the page')
})

check('a part out of view (a cut-short scroll, under the foot dock, out of its box) is brought in', () => {
  const tour = read('Tour.jsx')
  assert(/const away = \(el, r, floor\) =>/.test(tour), 'no out-of-view test')
  assert(/if \(!away\(el, b, f\)\) return\r?\n\s*bring\(el, b, f, 'auto'\)/.test(tour) && /if \(away\(el, c, g\)\) nudge\(el, c, g\)/.test(tour), 'a part still out of view after the smooth scroll must be brought in at once')
  // a bar along the window's foot (Create's dock) is not a bar to light under: a part beneath it is scrolled up
  assert(/\? \{ top: b\.bottom \} : \{ low: true \}/.test(tour) && /coverInfo\(el, r\)\.low/.test(tour), 'the foot dock must not count as a top bar')
  assert(/const clipped = \(el, r\) =>/.test(tour), 'a part scrolled out of its own box (the tray list) must count as out of view')
})

check('the card fits its words: 320 to 420 px, its body scrolls, its buttons are 44 px', () => {
  const css = fs.readFileSync(path.join(here, '../src/renderer/src/studio.css'), 'utf8')
  const rule = (sel) => css.match(new RegExp(`\\n${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] || ''
  assert(/min-width: min\(320px, calc\(100vw - 24px\)\)/.test(rule('.tour-card')) && /max-width: min\(420px, calc\(100vw - 24px\)\)/.test(rule('.tour-card')), 'card width')
  assert(/max-height: calc\(100vh - 24px\)/.test(rule('.tour-card')), 'card height')
  assert(/overflow-y: auto/.test(rule('.tour-body')) && /min-height: 0/.test(rule('.tour-body')), 'body scrolls')
  assert(/min-height: 44px/.test(rule('.tour-foot-btns .btn')) && /height: 44px/.test(rule('.tour-x')) && /min-height: 44px/.test(rule('.tour-quiet')), '44 px targets')
  assert(/:root\.rm \.tour-card\.ready/.test(css) && /prefers-reduced-motion[^@]*\.tour-body/.test(css), 'no motion under reduced motion')
  const tour = read('Tour.jsx')
  assert(/document\.fonts\?\.ready/.test(tour) && /getBoundingClientRect\(\)\s*const cw = box\.width/.test(tour.replace(/\r/g, '')), 'the card must be measured at its real size after fonts load')
})

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
