// Create's model picker and Settings → Providers (src/renderer/src/providers.js): MiniMax H3 first and the default,
// the other models in More models, each offering only the routes whose provider is set up, "Add a provider" when none
// is, and every online model carrying the person's characters the way Seedance 2.5 does.  node test/providers.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { characterLine, hasRoute, modelOf, MODELS, MORE_MODELS, PROVIDERS, pickRoute, providersFor, readyRoutes, routeLine, stillChecking } from '../src/renderer/src/providers.js'
import { planMagi, MAGI_PAYERS } from '../src/service/magi.js'
import { planSeedance } from '../src/service/seedance.js'
import { seedancePictures } from '../src/service/bible.js'

let n = 0
let failed = 0
const ok = (name, fn) => {
  n++
  try {
    fn()
    console.log('ok', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}
const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')

const none = { account: { hasKey: false }, hfPlan: { installed: false, signedIn: false }, hfKey: false }
const all = { account: { hasKey: true }, hfPlan: { installed: true, signedIn: true, credits: 500 }, hfKey: true }
const unknown = { account: null, hfPlan: null, hfKey: null }

ok('MiniMax H3 is first, the default, and not in More models', () => {
  assert.equal(MODELS[0].id, 'h3')
  assert.equal(modelOf('nope').id, 'h3')
  assert.ok(!MORE_MODELS.some((m) => m.id === 'h3'))
  assert.deepEqual(MORE_MODELS.map((m) => m.id).sort(), ['happywan', 'kling45', 'ltx', 'magi2', 'muse2', 'seedance'])
})

ok('every route names a known provider and a payer; local models have none', () => {
  for (const m of MODELS) {
    if (m.local) assert.equal(m.routes.length, 0, m.id)
    else assert.ok(m.routes.length > 0, m.id)
    for (const r of m.routes) {
      assert.ok(PROVIDERS[r.provider], `${m.id}: ${r.provider}`)
      assert.ok(r.payer, m.id)
    }
  }
  // MAGI-2's payers are the ones the service reads
  assert.deepEqual(modelOf('magi2').routes.map((r) => r.payer), MAGI_PAYERS)
})

ok('every online model carries characters as their pictures, like Seedance', () => {
  for (const m of MODELS.filter((x) => !x.local)) assert.equal(m.characters, 'pictures', m.id)
  assert.match(characterLine('magi2'), /Carries your characters/)
  assert.match(characterLine('seedance'), /Carries your characters/)
})

ok('only the routes set up are offered', () => {
  assert.deepEqual(readyRoutes('magi2', none), [])
  assert.deepEqual(readyRoutes('magi2', { ...none, hfKey: true }).map((r) => r.payer), ['key'])
  assert.deepEqual(readyRoutes('magi2', all).map((r) => r.payer), ['plan', 'key', 'comfy'])
  assert.deepEqual(readyRoutes('magi2', { ...none, account: { hasKey: true } }).map((r) => r.payer), ['comfy'])
  assert.deepEqual(readyRoutes('seedance', all).map((r) => r.provider), ['comfy', 'hf-plan'])
  assert.deepEqual(readyRoutes('seedance', { ...none, hfPlan: { signedIn: true } }).map((r) => r.payer), ['plan'])
  assert.deepEqual(readyRoutes('seedance', none), [])
})

ok('both online models run on either provider; Seedance has no API-key route', () => {
  for (const id of ['magi2', 'seedance']) {
    const providers = modelOf(id).routes.map((r) => r.provider)
    assert.ok(providers.includes('comfy'), `${id} on Comfy`)
    assert.ok(providers.includes('hf-plan'), `${id} on Higgsfield`)
  }
  assert.ok(!modelOf('seedance').routes.some((r) => r.provider === 'hf-key'))
})

ok('the route asked for wins when set up, else the first that is, else none', () => {
  assert.equal(pickRoute('magi2', all, 'key').payer, 'key')
  assert.equal(pickRoute('magi2', all, null).payer, 'plan')
  assert.equal(pickRoute('magi2', { ...none, hfKey: true }, 'plan').payer, 'key')
  assert.equal(pickRoute('magi2', none, 'plan'), null)
})

ok('local models always run; a paid one with no provider needs one', () => {
  assert.ok(hasRoute('h3', none))
  assert.ok(hasRoute('ltx', none))
  assert.ok(!hasRoute('magi2', none))
  assert.ok(!hasRoute('seedance', none))
  assert.ok(hasRoute('seedance', all))
})

ok('while providers are still being read it says so, not "Add a provider"', () => {
  assert.ok(stillChecking('magi2', unknown))
  assert.match(routeLine('magi2', unknown), /Checking/)
  assert.ok(!stillChecking('magi2', none))
  assert.ok(!stillChecking('magi2', { ...unknown, hfKey: true }))
  assert.match(routeLine('magi2', none), /^Add a provider · My Higgsfield plan, Higgsfield API key or Comfy credits$/)
  assert.match(routeLine('magi2', all), /^Ready · My Higgsfield plan, Higgsfield API key or Comfy credits$/)
  assert.match(routeLine('seedance', all), /^Ready · Comfy credits or My Higgsfield plan$/)
  assert.match(routeLine('seedance', { ...none, account: { hasKey: true } }), /^Ready · Comfy credits$/)
  assert.match(routeLine('ltx', none), /^Ready · on this PC/)
})

ok('"Add a provider" lists every provider the model runs on', () => {
  assert.deepEqual(providersFor('magi2').map((p) => p.id), ['hf-plan', 'hf-key', 'comfy'])
  assert.deepEqual(providersFor('seedance').map((p) => p.id), ['comfy', 'hf-plan', 'fal'])
  assert.deepEqual(providersFor('h3'), [])
})

// The same character, the same request: MAGI-2 and Seedance bring them in the same way
const tess = {
  id: 'tess',
  name: 'Tess Hart',
  about: 'a woman in her thirties',
  look: 'shoulder-length auburn hair, freckles',
  pictures: [
    { file: 'C:/c/tess-body.png', role: 'full body' },
    { file: 'C:/c/tess-face.png', role: 'face' },
    { file: 'C:/c/tess-34.png', role: 'three-quarter' }
  ]
}
const own = seedancePictures(tess)
const ask = (mode, media = []) => ({ mode, prompt: 'Tess walks into the lighthouse and looks up.', character: 'tess', seconds: 5, aspect: '16:9', media })

ok('MAGI-2 carries a character exactly like Seedance: pictures, roles and look', () => {
  for (const [mode, media] of [
    ['text', []],
    ['reference', [{ kind: 'picture', file: 'C:/m/place.png' }]]
  ]) {
    const m = planMagi(ask(mode, media), [tess], { pictures: own })
    const s = planSeedance(ask(mode, media), [tess], { pictures: own })
    assert.deepEqual(m.refs.pictures, s.refs.pictures, mode)
    assert.equal(m.request.prompt, s.request.prompt, mode)
    assert.ok(m.refs.pictures.includes('C:/c/tess-face.png'), mode)
    assert.match(m.request.prompt, /defines Tess's face/, mode)
    assert.match(m.request.prompt, /auburn hair/, mode)
  }
})

ok('first / last frame only names the character, on both', () => {
  const media = [{ kind: 'picture', file: 'C:/m/first.png' }]
  const m = planMagi(ask('frames', media), [tess], { pictures: own })
  const s = planSeedance(ask('frames', media), [tess], { pictures: own })
  assert.deepEqual(m.refs.pictures, ['C:/m/first.png'])
  assert.deepEqual(s.refs.pictures, ['C:/m/first.png'])
  assert.ok(m.notes.some((x) => /only named/.test(x)))
})

ok('Create: the model picker, Add a provider, no Higgsfield sign-in boxes', () => {
  const c = src('../src/renderer/src/components/Create.jsx')
  assert.match(c, /<ModelPicker\s/)
  assert.match(c, /pickerModels/)
  assert.match(c, /Add a provider/)
  assert.match(c, /readyRoutes\(form\.engine/)
  assert.doesNotMatch(c, /const ENGINES/)
  assert.doesNotMatch(c, /HiggsfieldPlanBox|HiggsfieldKeyBox/)
})

ok('Settings: one Providers section in place of Comfy account and Higgsfield', () => {
  const s = src('../src/renderer/src/components/Settings.jsx')
  assert.match(s, /\['providers', 'Providers'[,\]]/)
  assert.doesNotMatch(s, /\['account', 'Comfy account'\]|\['higgsfield', 'Higgsfield'\]/)
  assert.match(s, /<ProvidersCard/)
  const p = src('../src/renderer/src/components/Providers.jsx')
  // a list of the ones set up, + Add provider, and a pop-up with each provider's own fields (2026-11-30)
  for (const id of Object.keys(PROVIDERS)) assert.match(p, new RegExp(`id === '${id}'`), id)
  assert.match(src('../src/renderer/src/components/Failure.jsx'), /iv:add-provider', \{ detail: 'comfy' \}/)
  assert.match(src('../src/renderer/src/tours.js'), /#set-providers/)
})

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
