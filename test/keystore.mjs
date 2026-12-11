// Keys at rest (src/service/keystore.js): the desktop path that keeps using safeStorage, the container path that
// seals with a passphrase, and the honest answer when there is neither. Changes nothing outside temporary folders.
//   node test/keystore.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createKeyStore } from '../src/service/keystore.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-keystore-'))

// A stand-in for Electron’s safeStorage that encrypts nothing: it only has to hand back what it was given.
const desktopStore = () => ({
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'system',
  encryptString: (text) => Buffer.from(text, 'utf8'),
  decryptString: (buf) => buf.toString('utf8')
})

const KEY = 'sk-super-secret-key-1234'

await ok('a desktop key goes through safeStorage', async () => {
  const store = createKeyStore({ dataDir: tmp(), safeStorage: desktopStore(), passphrase: '' })
  const enc = store.seal(KEY)
  assert.equal(enc, Buffer.from(KEY, 'utf8').toString('base64'))
  assert.equal(store.unseal(enc), KEY)
  assert.equal(store.backend(), 'system')
  assert.equal(store.keysSafe(), true)
})

await ok('a desktop value keeps its old shape, with no v1 in front', async () => {
  const store = createKeyStore({ dataDir: tmp(), safeStorage: desktopStore(), passphrase: 'unused' })
  assert.equal(store.seal(KEY).startsWith('v1.'), false)
})

await ok('a passphrase seals and opens a key', async () => {
  const store = createKeyStore({ dataDir: tmp(), safeStorage: null, passphrase: 'correct horse' })
  const enc = store.seal(KEY)
  assert.equal(enc.startsWith('v1.'), true)
  assert.equal(store.backend(), 'passphrase')
  assert.equal(store.unseal(enc), KEY)
  assert.equal(enc.includes('super-secret'), false)
})

await ok('two runs of one folder open each other’s keys', async () => {
  const dir = tmp()
  const first = createKeyStore({ dataDir: dir, passphrase: 'same words' })
  const enc = first.seal(KEY)
  assert.equal(fs.existsSync(path.join(dir, '.keystore-salt')), true)
  assert.equal(createKeyStore({ dataDir: dir, passphrase: 'same words' }).unseal(enc), KEY)
})

await ok('a wrong passphrase opens nothing', async () => {
  const dir = tmp()
  const enc = createKeyStore({ dataDir: dir, passphrase: 'first words' }).seal(KEY)
  assert.equal(createKeyStore({ dataDir: dir, passphrase: 'second words' }).unseal(enc), null)
})

// GCM notices every change, so a hand-edited settings.json answers’the same way a wrong passphrase does.
await ok('an edited key is refused rather than handed back wrong', async () => {
  const store = createKeyStore({ dataDir: tmp(), passphrase: 'a passphrase' })
  const [prefix, iv, tag, body] = store.seal(KEY).split('.')
  const flip = (text) => (text[0] === 'A' ? 'B' : 'A') + text.slice(1)
  assert.equal(store.unseal([prefix, iv, tag, flip(body)].join('.')), null)
  assert.equal(store.unseal([prefix, iv, flip(tag), body].join('.')), null)
  assert.equal(store.unseal('v1.'), null)
  assert.equal(store.unseal('v1.anything.here.at-all'), null)
})

await ok('with neither a system key nor a passphrase nothing is stored', async () => {
  const store = createKeyStore({ dataDir: tmp(), safeStorage: null, passphrase: '' })
  assert.equal(store.seal(KEY), null)
  assert.equal(store.unseal('whatever-was-in-settings'), null)
  assert.equal(store.keysSafe(), false)
  assert.equal(store.backend(), 'none')
})

await ok('an empty key is never sealed', async () => {
  const store = createKeyStore({ dataDir: tmp(), passphrase: 'a passphrase' })
  assert.equal(store.seal(''), null)
  assert.equal(store.seal(null), null)
  assert.equal(store.unseal(''), null)
  assert.equal(store.unseal(null), null)
})

await ok('a missing key store names this machine', async () => {
  const store = createKeyStore({ dataDir: tmp(), safeStorage: null, passphrase: '' })
  const who = { win32: 'Windows', darwin: 'Keychain' }[process.platform] || 'keyring'
  assert.equal(store.KEY_STORE_MISSING.includes(who), true)
})

await ok('a container with no passphrase is told to set one', async () => {
  const store = createKeyStore({ dataDir: tmp(), safeStorage: null, passphrase: '', headless: true })
  assert.equal(store.keysSafe(), false)
  assert.equal(store.KEY_STORE_MISSING, 'No passphrase (IV_STUDIO_PASSPHRASE) is set, so the key cannot be stored safely.')
})

// Electron falls back to a password built into Chromium on a Linux desktop with no keyring. Anyone can read past it,
// so IV Studio has to treat it as the no store it is.
﻿await ok('Electron’s Linux basic_text fallback is not encryption', async () => {
  const previous = process.platform
  try {
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    const fallback = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => 'basic_text',
      encryptString: (text) => Buffer.from(text, 'utf8'),
      decryptString: (buf) => buf.toString('utf8')
    }
    const store = createKeyStore({ dataDir: tmp(), safeStorage: fallback, passphrase: '' })
    assert.equal(store.seal(KEY), null)
    assert.equal(store.keysSafe(), false)
    assert.equal(store.backend(), 'none')
    const keyring = { ...fallback, getSelectedStorageBackend: () => 'gnome-libsecret' }
    assert.equal(createKeyStore({ dataDir: tmp(), safeStorage: keyring, passphrase: '' }).backend(), 'system')
  } finally {
    Object.defineProperty(process, 'platform', { value: previous, configurable: true })
  }
})

// The two kinds of machine keep two kinds of value, and neither can read the other’s half of the file.
await ok('a desktop value does not open in a container', async () => {
  const dir = tmp()
  const enc = createKeyStore({ dataDir: dir, safeStorage: desktopStore(), passphrase: '' }).seal(KEY)
  const container = createKeyStore({ dataDir: dir, safeStorage: null, passphrase: 'a passphrase' })
  assert.equal(container.unseal(enc), null)
  assert.equal(container.backend(), 'passphrase')
})

await ok('a desktop run leaves no salt file behind', async () => {
  const dir = tmp()
  createKeyStore({ dataDir: dir, safeStorage: desktopStore(), passphrase: '' }).seal(KEY)
  assert.equal(fs.existsSync(path.join(dir, '.keystore-salt')), false)
})

await ok('a corrupt salt is replaced instead of trusted', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, '.keystore-salt'), 'not hex at all')
  const store = createKeyStore({ dataDir: dir, passphrase: 'a passphrase' })
  assert.equal(store.unseal(store.seal(KEY)), KEY)
  assert.match(fs.readFileSync(path.join(dir, '.keystore-salt'), 'utf8').trim(), /^[0-9a-f]{32}$/)
})

﻿
// The check stays live: a desktop that unlocks its keyring after IV Studio has started can store a key without a
// restart, which is exactly what the inline check it replaced used to do.
await ok('a keyring that appears later is noticed', async () => {
  const unlocked = { available: false }
  const storage = {
    isEncryptionAvailable: () => unlocked.available,
    getSelectedStorageBackend: () => 'system',
    encryptString: (text) => Buffer.from(text, 'utf8'),
    decryptString: (buf) => buf.toString('utf8')
  }
  const store = createKeyStore({ dataDir: tmp(), safeStorage: storage, passphrase: '' })
  assert.equal(store.keysSafe(), false)
  unlocked.available = true
  assert.equal(store.keysSafe(), true)
  assert.equal(store.unseal(store.seal(KEY)), KEY)
})
console.log(`\n${n} checks passed`)
