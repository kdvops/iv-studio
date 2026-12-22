// Settings the code saves must be kept. writeSettings (paths.js) keeps only keys listed in DEFAULT_SETTINGS, so a key
// the code writes but never listed is dropped without a word: falKey until 1.2.4, and openrouterKey/openrouterModel/
// openrouterVision, comfyCloudKey/comfycloud, hfToken/hfTokenAt and hfPlanAdded until 1.2.6 (the OpenRouter writer
// could never be picked, the cloud's Hugging Face token never stayed). This reads every writeSettings({...}) in the
// app and every window settings.set({...}) and checks each top-level key is kept, then saves and reads them back for
// real in a scratch folder. It also checks the window can't write a key in plain text past its own sealed route.
//   node test/settings-kept.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readSettings, writeSettings } from '../src/service/paths.js'

let n = 0
let failed = 0
const ok = (name, fn) => {
  n++
  try {
    fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '\n ', err.message)
  }
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..')
const files = []
;(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f)
    if (fs.statSync(p).isDirectory()) walk(p)
    else if (/\.(js|jsx)$/.test(f)) files.push(p)
  }
})(path.join(root, 'src'))

// The top-level keys of the object literal that starts at text[i] ('{'): `key:`, `key,` shorthand and `[k]:` skipped,
// `...spread` skipped; nested braces, brackets, parens and strings are stepped over.
function topKeys(text, i) {
  const keys = []
  let depth = 0
  let token = ''
  let expectKey = true
  for (; i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'" || c === '`') {
      const q = c
      for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++
      continue
    }
    if ('{[('.includes(c)) {
      depth++
      if (depth > 1) expectKey = false
      continue
    }
    if ('}])'.includes(c)) {
      if (depth === 1 && expectKey && /^\w+$/.test(token.trim())) keys.push(token.trim())
      depth--
      if (depth === 0) return keys
      continue
    }
    if (depth !== 1) continue
    if (c === ':' && expectKey) {
      if (/^\w+$/.test(token.trim())) keys.push(token.trim())
      expectKey = false
      token = ''
    } else if (c === ',') {
      if (expectKey && /^\w+$/.test(token.trim())) keys.push(token.trim())
      expectKey = true
      token = ''
    } else if (expectKey) token += c
  }
  return keys
}

// keys the window sends that settings:set turns into another setting before saving (index.js)
const TRANSLATED = { enhancer: 'shotPrefs.enhancer (GitHub #77)' }
// keys a page's save() wraps inside one setting (Settings.jsx's chat budget: save({ on }) saves chatBudget.on)
const WRAPPED = { on: 'chatBudget', daily: 'chatBudget', perStep: 'chatBudget' }
const defaults = readSettings(fs.mkdtempSync(path.join(os.tmpdir(), 'iv-settings-defaults-')))
const written = new Map()
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8')
  for (const m of text.matchAll(/(?:\bwriteSettings|settings\.set|\bsave)\(\s*\{/g)) {
    // save( in the window is a page's own wrapper around settings.set; only files that call settings.set count
    if (m[0].startsWith('save') && !/settings\.set\(/.test(text)) continue
    for (const k of topKeys(text, m.index + m[0].length - 1)) {
      if (!written.has(k)) written.set(k, new Set())
      written.get(k).add(path.relative(root, f).replace(/\\/g, '/'))
    }
  }
}

ok('the scan finds the settings the code writes', () => {
  for (const k of ['comfyUrl', 'openrouterKey', 'openrouterModel', 'hfToken', 'comfyCloudKey', 'falKey']) assert.ok(written.has(k), `${k} not found by the scan`)
})

ok('every setting the code writes is kept (listed in DEFAULT_SETTINGS)', () => {
  const missing = [...written].filter(([k]) => !(k in defaults) && !(k in TRANSLATED) && !(k in WRAPPED)).map(([k, at]) => `${k} (${[...at].join(', ')})`)
  assert.deepEqual(missing, [])
})

ok('the 1.2.6 ones save and read back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-settings-kept-'))
  const patch = { openrouterKey: 'sealed:abc', openrouterModel: 'qwen/qwen3-vl', openrouterVision: true, comfyCloudKey: 'sealed:def', comfycloud: { survey: { reached: true }, checkedAt: '2026-12-11T00:00:00Z' }, hfToken: 'sealed:ghi', hfTokenAt: '2026-12-11T00:00:00Z', hfPlanAdded: true }
  writeSettings(patch, dir)
  const back = readSettings(dir)
  for (const [k, v] of Object.entries(patch)) assert.deepEqual(back[k], v, k)
  fs.rmSync(dir, { recursive: true, force: true })
})

ok("the window can't write a key in plain text (settings:set leaves every key and token out)", () => {
  const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8')
  const at = main.indexOf("handle('settings:set'")
  assert.ok(at > 0)
  const line = main.slice(at, main.indexOf('\n', main.indexOf('const {', at)))
  const secret = Object.keys(defaults).filter((k) => /(Key|Token|Headers)$/.test(k))
  const leftIn = secret.filter((k) => !new RegExp(`\\b${k}\\b`).test(line))
  assert.deepEqual(leftIn, [])
})

console.log(`${n - failed}/${n} passed`)
process.exit(failed ? 1 : 0)
