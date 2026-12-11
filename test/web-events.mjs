// The browser door (src/service/webbridge.js) hears an event only once it has passed through broadcast(), so a
// handler that posts straight to win.webContents keeps that event inside the desktop window and a browser in a
// container never sees it (chat:docked, app:open and chat:ask were all lost that way). This test keeps both
// mistakes from coming back: an event the renderer contract promises must be emitted through the shared path,
// and the only window posting left in the main process is the desktop sink that feeds those windows.
//   node test/web-events.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8')

let n = 0
const ok = (name, fn) => { fn(); n++; console.log(`ok  ${name}`) }

// on... in the renderer contract (src/shared/api-shape.js) is a channel the main process owes the interface.
function promisedChannels() {
  const channels = new Set()
  for (const match of read('src/shared/api-shape.js').matchAll(/:\s*on\(\s*'([^']+)'/g)) channels.add(match[1])
  return [...channels]
}

ok('the renderer contract promises a good-sized list of events', () => {
  const channels = promisedChannels()
  assert.ok(channels.length > 40, `expected the contract to list its events, saw ${channels.length}`)
  assert.equal(new Set(channels).size, channels.length, 'a channel should be promised once')
})

// An emit written as send('a:b') or broadcast('a:b') reaches every sink, desktop window and browser alike.
ok('every promised event is emitted through the shared path', () => {
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const leaf = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(leaf)
      else if (/\.[cm]?js$/.test(entry.name)) files.push(leaf)
    }
  }
  walk('src')
  const lost = promisedChannels().filter((channel) => {
    const posted = new RegExp(`(^|[^.\\w$])(?:send|broadcast)\\(\\s*'${channel}'`)
    return !files.some((file) => posted.test(read(file)))
  })
  assert.deepEqual(lost, [], `${lost.join(', ')} never reach the sinks`)
})

// The sink is the one place allowed to write to a window: it is what turns one broadcast into the copy each
// desktop window hears. Anywhere else it means the event skipped the sinks, and the browser with them.
ok('the main process posts to windows only in the desktop sink', () => {
  const main = read('src/main/index.js')
  const sink = main.search(/^addSink\(\(channel, payload\) => \{$/m)
  assert.ok(sink > 0, 'the desktop sink should be registered in the main process')
  const closed = main.indexOf('\n})', sink)
  assert.ok(closed > sink, 'the desktop sink should close like any other sink')
  const outside = main.slice(0, sink) + main.slice(closed)
  assert.ok(!/webContents\s*\.\s*send\s*\(/.test(outside), 'an event was posted to a window instead of broadcast')
})

ok('the desktop sink still carries every event to both windows', () => {
  const main = read('src/main/index.js')
  const block = main.slice(main.search(/^addSink\(\(channel, payload\) => \{$/m))
  assert.match(block, /^.{0,400}?win\.webContents\.send\(channel, payload\)/s, 'the main window should stay fed')
  assert.match(block, /^.{0,400}?chatWin\.webContents\.send\(channel, payload\)/s, 'the chat window should stay fed')
})

console.log(`all ${n} web-event checks passed`)