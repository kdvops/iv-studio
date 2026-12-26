// The Dashboard box's typed ideas (src/renderer/src/suggest.js): made from the cast and the projects, never from a
// prompt, a shot's name or a file, and nothing personal in Incognito.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { STARTERS, suggestions } from '../src/renderer/src/suggest.js'
const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
let n = 0
const ok = (name, f) => (f(), n++, console.log('ok  ', name))
const now = new Date('2026-12-21T12:00:00Z')
const characters = [{ id: 't', name: 'Tess Marlow' }, { id: 'o', name: 'Theo Lindqvist' }, { id: 'm', name: 'Mara Ellison' }]
const shots = [
  { name: 'SECRETPROMPT glossy…', character: 'o', updatedAt: '2026-12-20T00:00:00Z', cover: { file: 'SECRETFILE.mp4' } },
  { name: 'SECRETPROMPT dream…', character: 'none', updatedAt: '2026-12-21T00:00:00Z' }
]
const film = (x) => ({ id: 'f1', name: 'Desert Drive', kind: 'short', step: 'board', logline: 'SECRETPROMPT', updatedAt: '2026-12-19T00:00:00Z', ...x })
const text = (o) => suggestions({ characters, shots, films: [film()], now, ...o }).map((s) => s.text)

ok('the project comes first, and carries its id', () => {
  const [a] = suggestions({ characters, shots, films: [film()], now })
  assert.deepEqual(a, { text: 'Pick up Desert Drive where you left off', film: 'f1' })
})
ok('whoever was in a shot last leads', () => assert.match(text()[1], /^Theo /))
ok('first names only, two people together once', () => {
  const all = text().join('\n')
  assert.ok(!/Lindqvist|Marlow/.test(all))
  assert.ok(text().some((t) => /Theo.*(Tess|Mara)/.test(t)))
})
ok('never a prompt, a shot’s name, a logline or a file', () => assert.ok(!/SECRET/.test(text().join(' '))))
ok('Incognito: only the stock ideas', () => assert.deepEqual(text({ incognito: true }), STARTERS))
ok('a finished, old or untitled project isn’t offered', () => {
  for (const x of [{ step: 'watch' }, { updatedAt: '2026-09-01T00:00:00Z' }, { name: 'Untitled commercial' }, { name: '' }]) assert.ok(!text({ films: [film(x)] }).join(' ').includes('Pick up'))
})
ok('a new person gets stock ideas, no gaps', () => {
  const t = suggestions({ now }).map((s) => s.text)
  assert.ok(t.length >= 4 && t.every((x) => x && !/[{}]|undefined/.test(x)))
})
ok('no gaps and no repeats, any day of the year, with one character or three', () => {
  for (let d = 0; d < 366; d++)
    for (const cast of [characters, characters.slice(0, 1), []]) {
      const t = suggestions({ characters: cast, shots, films: [], now: new Date(Date.UTC(2026, 0, 1 + d, 12)) }).map((s) => s.text)
      assert.ok(t.every((x) => !/[{}]|undefined|\u2014/.test(x)), t.join('|'))
      assert.equal(new Set(t).size, t.length, t.join('|'))
      assert.ok(t.every((x) => x.length <= 64), t.join('|'))
    }
})
ok('wired: the Dashboard gives them to the box, and Incognito is passed on', () => {
  const dash = src('../src/renderer/src/components/Dashboard.jsx')
  assert.match(dash, /suggestions\(\{ characters: characters \|\| \[\], \.\.\.work, incognito: !!info\?\.incognito \}\)/)
  assert.match(dash, /typing=\{ideas\}/)
  assert.match(src('../src/renderer/src/components/AudioQuick.jsx'), /reducedMotion\(\)/)
})
ok('the writer picker: every writer has its words, and Settings is open cards again', () => {
  const w = src('../src/renderer/src/writers.js')
  for (const id of ['local', 'claude', 'codex', 'hermes', 'openai', 'openrouter', 'contextir']) assert.match(w, new RegExp(`  ${id}: \\{ line:`))
  assert.match(src('../src/renderer/src/components/PromptWriter.jsx'), /<WriterPicker writers=/)
  assert.ok(!/set-row|SetRows/.test(src('../src/renderer/src/components/Settings.jsx')))
})
console.log(`${n} passed`)
