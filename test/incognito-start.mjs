// IV Studio always opens in the normal space. Only the Incognito switch's own restart, carrying its one-use
// ticket, opens in Incognito (startIncognito in paths.js); anything else turns Incognito off in the settings.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { contentDir, INCOGNITO_ARG, INCOGNITO_TICKET_MS, incognitoArgs, newIncognitoTicket, readSettings, startIncognito, writeSettings } from '../src/service/paths.js'

let n = 0
const ok = (name, fn) => (fn(), n++, console.log('ok ', name))
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ivinc-'))
const exe = ['C:\\Program Files\\IV Studio\\IV Studio.exe']

// what the switch does: save the ticket, restart with it
const switchOn = (dir, now = Date.now()) => {
  const ticket = newIncognitoTicket(now)
  writeSettings({ incognito: true, incognitoTicket: ticket }, dir)
  return [...exe, ...incognitoArgs([], ticket)]
}

ok('a normal launch is normal', () => {
  const dir = tmp()
  assert.equal(startIncognito(dir, exe), false)
})

ok('left in Incognito last time: the next launch opens normally and turns it off', () => {
  const dir = tmp()
  writeSettings({ incognito: true }, dir) // how 1.2.6 and earlier left it
  assert.equal(startIncognito(dir, exe), false)
  assert.equal(readSettings(dir).incognito, false)
  assert.equal(contentDir(dir), dir, 'the MCP server reads the normal data too')
})

ok('the switch’s own restart opens in Incognito, once', () => {
  const dir = tmp()
  const argv = switchOn(dir)
  assert.equal(startIncognito(dir, argv), true)
  const s = readSettings(dir)
  assert.equal(s.incognito, true, 'stays on while this run is in Incognito')
  assert.equal(s.incognitoTicket, null, 'the ticket is used up')
  assert.equal(startIncognito(dir, argv), false, 'the same command line again (a copied shortcut) opens normally')
  assert.equal(readSettings(dir).incognito, false)
})

ok('opening IV Studio by hand right after switching, without the ticket, is normal', () => {
  const dir = tmp()
  switchOn(dir)
  assert.equal(startIncognito(dir, exe), false)
  assert.equal(readSettings(dir).incognitoTicket, null, 'and the unused ticket is gone')
})

ok('a made-up or stale ticket is refused', () => {
  const dir = tmp()
  switchOn(dir)
  assert.equal(startIncognito(dir, [...exe, INCOGNITO_ARG + 'a'.repeat(32)]), false)
  const old = tmp()
  const now = Date.now()
  const argv = switchOn(old, now - INCOGNITO_TICKET_MS - 1000)
  assert.equal(startIncognito(old, argv, { now }), false, 'a ticket older than two minutes')
  const blank = tmp()
  writeSettings({ incognito: true, incognitoTicket: { id: '', at: now } }, blank)
  assert.equal(startIncognito(blank, [...exe, INCOGNITO_ARG]), false, 'an empty ticket')
})

ok('a run that may not write (data folder missing) changes nothing', () => {
  const dir = tmp()
  writeSettings({ incognito: true }, dir)
  assert.equal(startIncognito(dir, exe, { write: false }), false)
  assert.equal(readSettings(dir).incognito, true)
})

ok('restart arguments keep the rest and carry only one ticket', () => {
  const t = newIncognitoTicket()
  assert.deepEqual(incognitoArgs(['.', INCOGNITO_ARG + 'old', '--x'], t), ['.', '--x', INCOGNITO_ARG + t.id])
  assert.deepEqual(incognitoArgs(['.', INCOGNITO_ARG + 'old'], null), ['.'])
  assert.notEqual(newIncognitoTicket().id, newIncognitoTicket().id)
})

ok('the window can’t switch Incognito or see the ticket through settings', () => {
  const src = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
  const set = src.slice(src.indexOf("handle('settings:set'"), src.indexOf("handle('settings:set'") + 600)
  assert.match(set, /incognito: _inc, incognitoTicket: _it/)
  const pub = src.slice(src.indexOf('const publicSettings'), src.indexOf('const publicSettings') + 400)
  assert.match(pub, /incognitoTicket: _it/)
  assert.match(src, /const INCOGNITO = startIncognito\(BASE, process\.argv/)
})

console.log(`${n} incognito start checks passed`)
