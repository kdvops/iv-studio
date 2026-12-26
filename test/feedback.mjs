// Send feedback (src/service/feedback.js, Feedback.jsx): what goes, what never goes, and what happens when it can't. A
// stand-in server only; nothing reaches the live one. Also the confirm box over an open viewer (GitHub #156).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import { createFeedback, FEEDBACK_MAX, FEEDBACK_URL, REPORT_MAX } from '../src/service/feedback.js'

let passed = 0
const ok = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`ok   ${name}`)
  } catch (err) {
    console.log(`FAIL ${name}: ${err.message}`)
    process.exitCode = 1
  }
}
const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const got = []
let answer = [200, { ok: true }]
let hold = null
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', async () => {
    got.push({ headers: req.headers, body: JSON.parse(body) })
    if (hold) await hold
    res.writeHead(answer[0], { 'content-type': 'application/json' })
    res.end(typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1]))
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const make = (more = {}) => createFeedback({ app: 'iv-studio', version: '1.3.1', platform: 'win32 10', url: `http://127.0.0.1:${server.address().port}/`, ...more })

await ok('sends the words, the kind and the version, and nothing it wasn’t given', async () => {
  assert.deepEqual(await make().send({ kind: 'idea', message: '  A bigger preview  ', email: '' }), { ok: true })
  assert.deepEqual(got[0].body, { app: 'iv-studio', app_version: '1.3.1', platform: 'win32 10', kind: 'idea', message: 'A bigger preview' })
  assert.equal(got[0].headers['x-iv-app'], 'iv-studio')
  assert.equal(got[0].headers.origin, undefined)
})
await ok('an email and the report go only when they are given', async () => {
  await make().send({ kind: 'bug', message: 'It stops', email: ' ada@example.com ' }, 'x'.repeat(REPORT_MAX + 50))
  assert.equal(got.at(-1).body.email, 'ada@example.com')
  assert.equal(got.at(-1).body.report.length, REPORT_MAX)
})
await ok('empty, too long and a bad address are caught here, before anything is sent', async () => {
  const n = got.length
  assert.equal((await make().send({ message: ' ' })).field, 'message')
  assert.equal((await make().send({ message: 'x'.repeat(FEEDBACK_MAX + 1) })).field, 'message')
  assert.equal((await make().send({ message: 'hello', email: 'nope' })).field, 'email')
  assert.equal(got.length, n)
})
await ok('a server that says no, a broken answer and no server at all: plain words, never a throw', async () => {
  answer = [429, { error: 'That’s a lot of messages.' }]
  assert.equal((await make().send({ message: 'hello' })).error, 'That’s a lot of messages.')
  answer = [500, '<html>']
  assert.match((await make().send({ message: 'hello' })).error, /still here/)
  answer = [200, '<html>']
  assert.equal((await make().send({ message: 'hello' })).ok, false)
  answer = [200, { ok: true }]
  assert.match((await make({ url: 'http://127.0.0.1:9/' }).send({ message: 'hello' })).error, /Couldn’t reach us/)
})
await ok('two presses send it once', async () => {
  let go
  hold = new Promise((r) => (go = r))
  const n = got.length
  const f = make()
  const first = f.send({ message: 'hello' })
  assert.match((await f.send({ message: 'hello' })).error, /Already sending/)
  go()
  assert.equal((await first).ok, true)
  hold = null
  assert.equal(got.length, n + 1)
})
server.close()

await ok('the app: a test copy never uses the live address, Local only sends nothing, the report is the one shown', () => {
  const main = src('src/main/index.js')
  assert.match(main, /url: TEST_COPY \? process\.env\.IV_FEEDBACK_URL \|\| 'http:\/\/127\.0\.0\.1:9\/iv-app-feedback' : undefined/)
  assert.match(main, /handle\('feedback:send'[\s\S]{0,140}if \(incogData\.localOnly\(\)\) return \{ ok: false/)
  assert.match(main, /withReport \? lastReport : null/)
  assert.match(src('src/preload/index.js'), /feedback: \{ send: call\('feedback:send'\) \}/)
  assert.match(FEEDBACK_URL, /^https:\/\//)
})
await ok('no address of ours is in the app’s code', () => {
  for (const f of ['src/service/feedback.js', 'src/renderer/src/components/Feedback.jsx']) assert.doesNotMatch(src(f), /[\w.]+@[\w-]+\.(com|ai)\b/)
})
await ok('it opens from the sidebar, Settings → About and Report a problem', () => {
  assert.match(src('src/renderer/src/App.jsx'), /nav-feedback" onClick=\{\(\) => openFeedback\(\)\}/)
  assert.match(src('src/renderer/src/App.jsx'), /<FeedbackHost \/>/)
  assert.match(src('src/renderer/src/components/Settings.jsx'), /about-feedback" onClick=\{\(\) => openFeedback\(\)\}/)
  assert.match(src('src/renderer/src/components/ReportProblem.jsx'), /openFeedback\(\{ kind: 'bug', failure, leaveOutModels: noModels \}\)/)
})
await ok('#156 the confirm box opens in front of every viewer, and its keys stay its own', () => {
  const css = src('src/renderer/src/studio.css')
  assert.match(css, /\.modal-backdrop:has\(> \.confirm\),\s*\.modal-backdrop\.paid-backdrop \{\s*z-index: 130;/)
  const ui = src('src/renderer/src/components/Confirm.jsx')
  assert.match(ui, /addEventListener\('keydown', onKey, true\)/)
  assert.match(ui, /e\.key === 'Escape'\) \(e\.preventDefault\(\), e\.stopPropagation\(\), answer\(false\)\)/)
})
console.log(`${passed} passed`)
