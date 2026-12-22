// Projects as a step-by-step wizard (wizard plan W1, docs in IVAI docs/iv-studio-film-models/wizard-plan.md): what
// the window's code promises, read from its source (the real pages are checked in a test copy's window). Nothing is
// rendered, filmed or spent. node test/wizard.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'

let n = 0
let failed = 0
function ok(name, fn) {
  n++
  try {
    fn()
    console.log(`ok ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.message}`)
  }
}
const src = fs.readFileSync(new URL('../src/renderer/src/components/Projects.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const css = fs.readFileSync(new URL('../src/renderer/src/studio.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const fnBody = (name) => {
  const a = src.indexOf(`function ${name}(`)
  assert.ok(a >= 0, `${name} is there`)
  const b = src.indexOf('\nfunction ', a + 10)
  const c = src.indexOf('\nexport function ', a + 10)
  return src.slice(a, Math.min(...[b, c].filter((x) => x > 0)))
}

ok('What are you making?: a short film and a commercial open the wizard; a music video opens its maker; a website makes a promo', () => {
  const kinds = src.slice(src.indexOf('const KINDS = ['), src.indexOf('function NewProject('))
  assert.deepEqual([...kinds.matchAll(/id: '(\w+)', name: '([^']+)'/g)].map((m) => [m[1], m[2]]), [['film', 'Short film'], ['ad', 'Commercial'], ['mv', 'Music video'], ['open', 'Empty project']])
  assert.match(fnBody('NewProject'), /k\.id === 'film' \? onFilm\(\) : k\.id === 'ad' \? onAd\(\) : k\.id === 'open' \? onOpen\(\) : \(onClose\(\), go\('musicvideo'\), setTimeout\(\(\) => window\.dispatchEvent\(new CustomEvent\('iv:mv-guide'\)\), 250\)\)/)
  assert.match(fnBody('NewProject'), /onClick=\{\(\) => \(onClose\(\), go\('sizzle'\)\)\}/)
  assert.match(src, /alt=\{\{ label: '\+ New', onClick: \(\) => setChoosing\(true\)/)
  assert.match(src, /kicker="Everything you're making"/)
})

ok('one question per screen: Idea asks about, where and how long; Cast asks who, what they wear, where and the look', () => {
  const idea = fnBody('Idea')
  assert.deepEqual([...idea.matchAll(/key: '(\w+)'/g)].map((m) => m[1]), ['about', 'where', 'long'])
  assert.match(idea, /ready: !!logline\.trim\(\)/, 'Next waits until it says what it’s about')
  assert.match(idea, /<Asked parts=\{parts\} done=\{next\} doneLabel=\{onDone \? 'Done' : 'Next: the story'\} everything=\{everything && !onDone\}/)
  const cast = fnBody('Cast')
  assert.deepEqual([...cast.matchAll(/key: '(\w+)'/g)].map((m) => m[1]), ['who', 'wear', 'where', 'look', 'brand'])
  assert.match(cast, /if \(v\.kind === 'ad'\) parts\.push\(\{ key: 'brand'/, 'the brand kit is a commercial’s only')
  assert.match(cast, /!everything &&\n\s+wears\.length > 0 && \{\n\s+key: 'wear'/, 'the outfits get their own screen only on the first pass')
  assert.match(cast, /\{roleCards\(everything\)\}/, 'with everything on, each role card has its outfit as before')
})

ok('Asked walks the questions with Back and Next and their slide; everything shows them all with the step’s usual foot', () => {
  const asked = fnBody('Asked')
  assert.match(asked, /if \(everything\)\n\s+return \(/)
  assert.match(asked, /<Foot back=\{back\} next=\{done\} label=\{doneLabel\}/)
  assert.match(asked, /className=\{`wiz-ask \$\{dir > 0 \? 'fwd' : 'back'\}`\}/)
  assert.match(asked, /onClick=\{\(\) => \(last \? done\(\) : goTo\(at \+ 1\)\)\}/)
  assert.match(css, /\.wiz-ask\.fwd \{\n\s+animation: shot-step-fwd/)
  assert.match(css, /\.rm \.wiz-ask,\n\.rm \.proj-kind \{\n\s+animation: none;/)
})

ok('Show me everything is one switch, remembered on this PC, and the film’s settings sit behind More settings without it', () => {
  assert.match(src, /const EVERY_KEY = 'iv\.projects\.everything'/)
  assert.match(src, /role="switch" aria-checked=\{everything\}/)
  assert.match(fnBody('Board'), /\{everything \? \(\n\s+<FilmSettings v=\{v\} act=\{act\}[^/]*\/>\n\s+\) : \(\n\s+<details className="wiz-more wiz-more-settings">/)
})

ok('a finished Idea or Cast tab reopens its questions in a pop-up; leaving Cast with no shots plans and sketches by itself', () => {
  assert.match(src, /const REOPEN = \{ idea: 'Your idea', cast: 'Cast and places' \}/)
  assert.match(src, /onClick=\{\(\) => \(!everything && i < at && REOPEN\[id\] \? setReopen\(id\) : setStep\(id\)\)\}/)
  assert.match(src, /reopen === 'idea' \? v\.kind === 'ad' \? <AdIdea \{\.\.\.ctx\} onDone=\{\(\) => setReopen\(null\)\} \/> : <Idea \{\.\.\.ctx\} onDone=\{\(\) => setReopen\(null\)\} \/> : <Cast \{\.\.\.ctx\} onDone=\{\(\) => setReopen\(null\)\} \/>/)
  const cast = fnBody('Cast')
  assert.match(cast, /const empty = v\.scenes\.length > 0 && v\.scenes\.every\(\(sc\) => !sc\.shots\.length\) && v\.breakdown\?\.state !== 'running'/)
  assert.match(cast, /if \(empty\) act\(\(\) => P\(\)\.breakDown\(v\.id, \{ sketch: true \}\)/)
  assert.match(cast, /done=\{onDone \|\| toBoard\}/)
})

ok('phones: the step tabs are numbers with the step named under them, and one Step menu on the narrowest', () => {
  assert.match(src, /<select className="wiz-step-pick" value=\{v\.step\} onChange=\{\(e\) => setStep\(e\.target\.value\)\} aria-label="Go to a step">/)
  assert.match(css, /@media \(max-width: 480px\) \{\n\s+\.wiz-steps \{\n\s+display: none;/)
  assert.match(css, /\.wiz-step-pick \{\n\s+display: block;\n\s+width: 100%;\n\s+min-height: 44px;/)
})

ok('every icon the wizard asks for is drawn, and every motion stops with Reduce motion', () => {
  const icons = fs.readFileSync(new URL('../src/renderer/src/components/WizIcons.jsx', import.meta.url), 'utf8')
  const drawn = new Set([...icons.matchAll(/^  (\w+): [(<]/gm)].map((m) => m[1]))
  const asked = [...src.matchAll(/icon: '(\w+)'/g), ...src.matchAll(/name="(\w+)"/g)].map((m) => m[1]).filter((x) => !['check'].includes(x) || true)
  const maps = [...src.matchAll(/(?:STEP_ICONS|SHOT_ICONS) = \{([^}]+)\}/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]))
  const want = [...new Set([...asked, ...maps, 'check'])].filter((x) => !/^(viewport|description)$/.test(x))
  const missing = want.filter((x) => !drawn.has(x) && /^[a-z]+$/.test(x) && x.length > 2 && !['button', 'switch', 'tab', 'tablist', 'dialog', 'img', 'list', 'radio', 'radiogroup', 'progressbar', 'tabpanel'].includes(x))
  assert.deepEqual(missing, [], `icons asked for but not drawn: ${missing.join(', ')}`)
  for (const a of ['wiz-badge-in', 'wi-draw', 'wiz-pop', 'wiz-glow']) assert.match(css, new RegExp(`@keyframes ${a} \{`))
  assert.match(css, /\.rm \.wiz-ask-icon,\n\.rm \.wiz-ask-icon svg,/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n\s+\.wiz-ask-icon,\n\s+\.wiz-ask-icon svg,/)
})

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
