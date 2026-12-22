// Going into Incognito opens a themed intro (IncognitoIntro.jsx) in place of the plain confirm: what Incognito is, the
// IV eye closing, and the prompt writer picked right there (one setting, shared by both spaces). Leaving keeps the plain
// confirm. writers.js holds the writer list Settings and the intro share.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { WRITER_CHOICES, writerMissing } from '../src/renderer/src/writers.js'
import { PROMPT_WRITERS } from '../src/service/paths.js'

let n = 0
const ok = (name, fn) => (fn(), n++, console.log('ok ', name))
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const app = read('src/renderer/src/App.jsx')
const intro = read('src/renderer/src/components/IncognitoIntro.jsx')
const settingsUi = read('src/renderer/src/components/Settings.jsx')
const css = read('src/renderer/src/studio.css')

ok('the shared list has every writer the settings accept, in Settings’ order', () => {
  assert.deepEqual(WRITER_CHOICES.map(([id]) => id), ['local', 'claude', 'codex', 'hermes', 'openai', 'openrouter', 'contextir'])
  assert.deepEqual([...WRITER_CHOICES.map(([id]) => id)].sort(), [...PROMPT_WRITERS].sort())
  for (const c of WRITER_CHOICES) assert.equal(c.length, 4, `${c[0]}: name, line and the not-ready words`)
})

ok('what a writer still needs', () => {
  const none = {}
  assert.equal(writerMissing('local', none, null), false, 'local: not counted while the status loads')
  assert.equal(writerMissing('local', none, { installed: false }), true)
  assert.equal(writerMissing('local', none, { installed: true }), false)
  assert.equal(writerMissing('claude', none, { harnesses: { claude: { installed: true } } }), false)
  assert.equal(writerMissing('codex', none, { harnesses: {} }), true)
  assert.equal(writerMissing('hermes', none, null), false)
  assert.equal(writerMissing('contextir', none, null), true)
  assert.equal(writerMissing('contextir', { hasComfyKey: true }, null), false)
  assert.equal(writerMissing('openai', { openaiUrl: 'http://x' }, null), true, 'needs a model too')
  assert.equal(writerMissing('openai', { openaiUrl: 'http://x', openaiModel: 'm' }, null), false)
  assert.equal(writerMissing('openrouter', { hasOpenrouterKey: true }, null), true)
  assert.equal(writerMissing('openrouter', { hasOpenrouterKey: true, openrouterModel: 'm' }, null), false)
})

ok('Settings uses the shared list (the same choices in both places)', () => {
  assert.match(settingsUi, /import \{ WRITER_CHOICES, writerMissing \} from '\.\.\/writers'/)
  assert.match(settingsUi, /const missing = \(id\) => writerMissing\(id, settings, status\)/)
  assert.match(settingsUi, /const ENGINES = WRITER_CHOICES/)
})

ok('the switch into Incognito opens the intro; leaving keeps the plain confirm', () => {
  assert.match(app, /if \(!incognito\) return setIncogIntro\(true\)/)
  assert.match(app, /await ask\(\{ title: 'Leave Incognito\?'/)
  assert.doesNotMatch(app, /title: 'Go Incognito\?'/, 'the old plain confirm for going in is gone')
  assert.match(app, /<IncognitoIntro open=\{incogIntro\} onClose=\{\(\) => setIncogIntro\(false\)\} onGo=\{goIncognito\} \/>/)
})

ok('Go incognito saves a changed writer first, then restarts into Incognito', () => {
  const go = app.slice(app.indexOf('async function goIncognito'), app.indexOf('async function goIncognito') + 400)
  assert.ok(go.indexOf('settings.set({ promptEngine })') > 0 && go.indexOf('settings.set({ promptEngine })') < go.indexOf('incognito.set(true)'))
  assert.match(go, /if \(promptEngine\)/, 'only when it was changed')
  // with Keep everything on this PC ticked, a writer that goes online gives way to Local (incognito-data.mjs)
  assert.match(intro, /await onGo\(chosen && chosen !== current \? chosen : null, \{ localOnly \}\)/)
  assert.match(intro, /const chosen = offPc\(pick\) \? \(offPc\('local'\) \? pick : 'local'\) : pick/)
})

ok('the intro: says what Incognito is, shows the eye closing, picks a writer', () => {
  for (const s of ['Go incognito', 'Private', 'Comes along', 'Saved apart', 'AI model for your prompts', 'Not now', 'IV Studio restarts into Incognito.']) assert.ok(intro.includes(s), s)
  assert.match(intro, /src=\{eyeOpen\}/)
  assert.match(intro, /src=\{eyeClosed\}/)
  assert.match(intro, /role="radiogroup" aria-label="AI model for your prompts"/)
  assert.match(intro, /disabled=\{going \|\| away \|\| \(missing && id !== current\)\}/, 'a writer that isn’t ready can’t be picked, unless it’s the current one (nor one that goes online with Local only)')
  assert.match(intro, /e\.key === 'Escape' && !going/, 'Esc closes it')
  assert.match(intro, /role="dialog" aria-modal="true"/)
  assert.doesNotMatch(intro, /—/, 'no long dashes')
})

ok('the look: the eye closes, things arrive in turn, still with reduced motion, 44 px writer buttons', () => {
  assert.match(css, /\.incog-eye-open \{\s+animation: incog-drift[^;]*, incog-shut/)
  assert.match(css, /\.incog-eye-closed \{\s+opacity: 0;\s+animation: incog-drift[^;]*, incog-show/)
  assert.match(css, /animation: incog-in 0\.5s calc\(0\.4s \+ var\(--i, 0\) \* 0\.09s\)/)
  // the reduced-motion block that holds the intro's rules (other features add their own blocks after it)
  const reduced = css.split('@media (prefers-reduced-motion: reduce)').slice(1).filter((b) => b.includes('.incog-eye-open')).pop() || ''
  assert.match(reduced, /\.incog-eye-open \{\s+opacity: 0;/)
  assert.match(reduced, /animation: none !important/)
  assert.match(css, /\.incog-writer-pick \{[^}]*min-height: 52px/)
})

console.log(`${n} checks passed`)
