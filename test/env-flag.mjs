// Switches read from the environment (src/shared/env-flag.js): the words that mean no, the words that mean
// yes, and the value a caller passes by hand, which has to win over the environment. Changes nothing on disk.
//   node test/env-flag.mjs
import assert from 'node:assert/strict'
import { envFlag } from '../src/shared/env-flag.js'

let n = 0
const ok = (name, fn) => { fn(); n++; console.log(`ok  ${name}`) }

// The bug this test exists for: a .env line that says no must not turn the flag on.
ok('a switch that says no is off', () => {
  for (const value of ['0', 'false', 'no', 'off', '', 'OFF', ' 0 ', 'False']) {
    process.env.IV_TEST_FLAG = value
    assert.equal(envFlag('IV_TEST_FLAG'), false, `${JSON.stringify(value)} should be off`)
  }
})

ok('a switch that says yes is on', () => {
  for (const value of ['1', 'true', 'yes', 'on', 'TRUE', ' On ']) {
    process.env.IV_TEST_FLAG = value
    assert.equal(envFlag('IV_TEST_FLAG'), true, `${JSON.stringify(value)} should be on`)
  }
})

ok('a switch nobody wrote about falls back', () => {
  delete process.env.IV_TEST_FLAG
  assert.equal(envFlag('IV_TEST_FLAG'), false)
  assert.equal(envFlag('IV_TEST_FLAG', true), true)
})

ok('an unexpected word behaves like a flag that was set', () => {
  process.env.IV_TEST_FLAG = 'secure-cookie-please'
  assert.equal(envFlag('IV_TEST_FLAG'), true)
})

// The web door passes the caller value by hand, and that value has to beat the environment.
ok('a value given by hand wins over the environment', () => {
  process.env.IV_TEST_FLAG = '1'
  assert.equal(envFlag('IV_TEST_FLAG', false, false), false)
  assert.equal(envFlag('IV_TEST_FLAG', false, true), true)
  delete process.env.IV_TEST_FLAG
  assert.equal(envFlag('IV_TEST_FLAG', false, undefined), false)
  assert.equal(envFlag('IV_TEST_FLAG', true, null), true)
})

delete process.env.IV_TEST_FLAG
console.log(`all ${n} env-flag checks passed`)
