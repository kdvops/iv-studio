// The Incognito lock's PIN (incognitoguard.js has the rules): only a salted scrypt hash is kept, in the normal
// settings, never the PIN itself, and never in a log. Checking takes the same time whether it's right or wrong.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { LOCK_MARKER, pinProblem, pinStillGuards } from './incognitoguard.js'

// scrypt's cost: about 50 ms here, so guessing all 4-digit PINs from a copied settings file isn't free, and the
// wait after wrong tries (incognitoguard.js afterWrong) covers guessing at the lock screen.
const COST = { N: 16384, r: 8, p: 1 }
const LEN = 32

export function hashPin(pin, { salt = crypto.randomBytes(16), space = crypto.randomBytes(12).toString('hex') } = {}) {
  const why = pinProblem(pin)
  if (why) throw new Error(why)
  const hash = crypto.scryptSync(String(pin), salt, LEN, { ...COST, maxmem: 64 * 1024 * 1024 })
  return { v: 1, kdf: 'scrypt', ...COST, salt: Buffer.from(salt).toString('hex'), hash: hash.toString('hex'), space }
}

export function checkPin(pin, record) {
  if (!record || record.kdf !== 'scrypt' || typeof record.salt !== 'string' || typeof record.hash !== 'string') return false
  if (pinProblem(pin)) return false
  const want = Buffer.from(record.hash, 'hex')
  const got = crypto.scryptSync(String(pin), Buffer.from(record.salt, 'hex'), want.length || LEN, { N: record.N || COST.N, r: record.r || COST.r, p: record.p || COST.p, maxmem: 64 * 1024 * 1024 })
  return want.length === got.length && crypto.timingSafeEqual(want, got)
}

// The marker in the Incognito folder that ties the lock to it (incognitoguard.js LOCK_MARKER).
export function writeMarker(incognitoFolder, record) {
  fs.mkdirSync(incognitoFolder, { recursive: true })
  fs.writeFileSync(path.join(incognitoFolder, LOCK_MARKER), record.space)
}
export function readMarker(incognitoFolder) {
  try {
    return fs.readFileSync(path.join(incognitoFolder, LOCK_MARKER), 'utf8')
  } catch {
    return null
  }
}
export function lockStillGuards(incognitoFolder, record) {
  return pinStillGuards(record, readMarker(incognitoFolder))
}

// Is a process still running (the MCP server asks about the app that wrote incognitoOpen)? EPERM: it is, but not ours.
export function processAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}
