/**
 * Where a key lives while IV Studio is closed.
 *
 * A desktop already keeps a secret for the signed-in person: DPAPI on Windows, the Keychain on macOS, a keyring on
 * Linux. Electron hands that out as safeStorage, and IV Studio has always used it and nothing else. A container has
 * nobody signed in: there is no user key to borrow, and Electron’s own Linux fallback ('basic_text') seals with a
 * password built into Chromium, which no thief has to respect. In there a key is sealed with AES-256-GCM under a key
 * stretched from IV_STUDIO_PASSPHRASE, the one secret the person controls.
 *
 * With neither a system key nor a passphrase nothing is written and nothing is pretended: keysSafe() answers false and
 * every screen that would store a key says why instead.
 *
 * settings.json keeps its shape. A desktop secret stays the plain base64 safeStorage produces, a passphrase secret
 * starts with 'v1.', so one file can hold both kinds and either machine reads the half it understands.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// What to do about a missing key store, in the words each screen has always shown.
const MISSING = {
  win32: 'Windows encryption is not available, so the key cannot be stored safely.',
  darwin: 'The macOS Keychain is not available to IV Studio, so the key cannot be stored safely.',
  linux: 'No system keyring (GNOME Keyring or KWallet) is available, so the key cannot be stored safely.'
}
const MISSING_HEADLESS = 'No passphrase (IV_STUDIO_PASSPHRASE) is set, so the key cannot be stored safely.'

const PREFIX = 'v1.'
const SALT_BYTES = 16
const KEY_BYTES = 32

// Electron’s Linux fallback is a password built into Chromium, so secrets behind it are readable by anyone. Count
// it as no encryption, which is exactly what it is.
const fakeDesktop = (storage) => process.platform === 'linux' && storage.getSelectedStorageBackend?.() === 'basic_text'

// True when the operating system offers a key that only this person can get.
const hasDesktopSecret = (storage) => {
  if (!storage || typeof storage.isEncryptionAvailable !== 'function') return false
  if (fakeDesktop(storage)) return false
  try {
    return !!storage.isEncryptionAvailable()
  } catch {
    return false
  }
}

/**
 * Build the key store for one data folder.
 *
 * dataDir holds '.keystore-salt', created the first time a passphrase is used and never rotated: the same passphrase
 * has to keep opening the same file after a restart. safeStorage is passed in rather than imported so this file runs
 * in a test and in a container with no Electron at all. headless only changes what a missing store is called: a
 * container has no keyring to name, so it is told to set a passphrase.
 */
export function createKeyStore({ dataDir, safeStorage = null, passphrase = process.env.IV_STUDIO_PASSPHRASE, headless = false } = {}) {
  const secret = String(passphrase || '')
  // Asked again for every key, the way the old inline check was: a keyring on a desktop can appear after IV Studio
  // has started, and a container never has one at all.
  const desktop = () => hasDesktopSecret(safeStorage)
  const saltFile = path.join(String(dataDir || ''), '.keystore-salt')
  let warned = false
  let cached = null

  // The salt on disk, made and saved once. A folder that cannot be written to still works for this run, and says so
  // once: after a restart those sealed keys are gone, which is worth a line in the log.
  const saltOf = () => {
    try {
      const saved = fs.readFileSync(saltFile, 'utf8').trim()
      if (/^[0-9a-f]{32,}$/i.test(saved)) return Buffer.from(saved, 'hex')
    } catch {}
    const fresh = crypto.randomBytes(SALT_BYTES)
    try {
      fs.mkdirSync(path.dirname(saltFile), { recursive: true })
      const body = fresh.toString('hex') + '\n'
      if (process.platform === 'win32') fs.writeFileSync(saltFile, body, 'utf8')
      else fs.writeFileSync(saltFile, body, { encoding: 'utf8', mode: 0o600 })
    } catch {
      if (!warned) {
        warned = true
        console.log(`IV Studio could not save its key salt at ${saltFile}, so a sealed key lasts only this run.`)
      }
    }
    return fresh
  }

  // Stretch the passphrase at most once per value. scrypt is slow on purpose, so it is worth remembering the answer.
  const keyOf = () => {
    if (!secret) return null
    if (cached && cached.passphrase === secret) return cached.key
    const key = crypto.scryptSync(secret, saltOf(), KEY_BYTES, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
    cached = { passphrase: secret, key }
    return key
  }

  // Open a 'v1.' value. A wrong passphrase, an edited file or a changed tag all end the same way: no answer, which is
  // what every caller already does when a key was never stored.
  const openSealed = (rest) => {
    const key = keyOf()
    if (!key) return null
    try {
      const [iv, tag, body] = String(rest).split('.')
      if (!iv || !tag || !body) return null
      const open = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
      open.setAuthTag(Buffer.from(tag, 'base64url'))
      return Buffer.concat([open.update(Buffer.from(body, 'base64url')), open.final()]).toString('utf8')
    } catch {
      return null
    }
  }

  // Turn a key into text safe to keep in settings.json. The desktop path throws the way it always has, because the
  // screen that asked for the key has to report it; the passphrase path answers null when there is no passphrase.
  const seal = (text) => {
    if (!text) return null
    if (desktop()) return safeStorage.encryptString(String(text)).toString('base64')
    const key = keyOf()
    if (!key) return null
    const iv = crypto.randomBytes(12)
    const box = crypto.createCipheriv('aes-256-gcm', key, iv)
    const plain = Buffer.from(String(text), 'utf8')
    const body = Buffer.concat([box.update(plain), box.final()])
    return `${PREFIX}${iv.toString('base64url')}.${box.getAuthTag().toString('base64url')}.${body.toString('base64url')}`
  }

  // The other half. A value sealed by a different kind of machine cannot be opened here, and answering null is the
  // honest way to say that: the person is asked for the key again rather than handed garbage.
  const unseal = (enc) => {
    if (!enc) return null
    const text = String(enc)
    if (text.startsWith(PREFIX)) return openSealed(text.slice(PREFIX.length))
    if (!desktop()) return null
    try {
      return safeStorage.decryptString(Buffer.from(text, 'base64'))
    } catch {
      return null
    }
  }

  return {
    seal,
    unseal,
    keysSafe: () => desktop() || !!secret,
    KEY_STORE_MISSING: !desktop() && headless && !secret ? MISSING_HEADLESS : MISSING[process.platform] || MISSING.linux,
    // Which door this store is using, for the log and for the tests: 'system', 'passphrase' or 'none'.
    backend: () => (desktop() ? 'system' : secret ? 'passphrase' : 'none')
  }
}
