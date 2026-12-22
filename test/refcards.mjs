// Who's who on references (2026-12-08): each reference's card (who or what, what to take, what they do) reaches
// every writer in its model's own words; an empty idea uses the cards; a guess never starts the local writer and
// never asks for more than a short look; a Place card keeps its place in H3's checker.
//   node test/refcards.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { cardFromGuess, cardSummary, cardText, hasCard, ideaFromCards, roleOf, rolesFor } from '../src/service/refcards.js'
import { guessCard, guessSchema } from '../src/service/refguess.js'
import { referenceCards } from '../src/service/prompter.js'
import { referenceLabels, seedanceSystem } from '../src/service/seedwriter.js'
import { cardLines } from '../src/service/imagewriter.js'
import { lintPrompt } from '../src/service/lint.js'

let passed = 0
let failed = 0
async function ok(name, fn) {
  try {
    await fn()
    passed++
    console.log(`ok   ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.stack || err.message}`)
  }
}

const MAYA = { name: 'Maya', role: 'person', does: 'rides past the café and waves.' }
const HARBOUR = { name: 'the harbour', role: 'place', does: '' }

await ok('a card says who it is, what to take and what they do, in plain words', () => {
  assert.equal(cardText('picture', MAYA), 'Maya (person): take their face, hair, build and clothes, not the picture’s background, light or framing. What they do in this shot: rides past the café and waves.')
  assert.equal(cardText('picture', HARBOUR), 'the harbour (place): take the place itself (the setting, the light and the mood), not any people in it.')
  assert.equal(cardText('picture', { name: '', role: 'outfit', does: '' }), '', 'an empty card says nothing')
  assert.equal(cardText('picture', null), '')
  assert.match(cardText('picture', { ...MAYA }, 'picture'), /in this picture:/)
  assert.equal(cardSummary('picture', MAYA), 'Maya · Person')
  assert.ok(hasCard({ does: 'waves' }) && !hasCard({ name: '  ' }))
})

await ok('each kind offers its own roles, and an unknown role falls back to the usual one', () => {
  assert.deepEqual(rolesFor('picture').map((r) => r.id), ['person', 'outfit', 'place', 'object', 'style'])
  assert.deepEqual(rolesFor('video').map((r) => r.id), ['motion', 'person', 'place', 'style'])
  assert.deepEqual(rolesFor('audio').map((r) => r.id), ['voice', 'music', 'sound'])
  assert.equal(roleOf('picture', 'nonsense').id, 'person')
  assert.equal(roleOf('video', undefined).id, 'motion')
  for (const roles of Object.values({ p: rolesFor('picture'), v: rolesFor('video'), a: rolesFor('audio') })) for (const r of roles) assert.ok(!/[—–]/.test(r.take), 'no long dashes')
})

await ok('an empty idea becomes the cards’ actions, with names put in front', () => {
  assert.equal(ideaFromCards([{ card: MAYA }, { card: { name: 'the dog', role: 'person', does: 'chases her' } }, { card: HARBOUR }]), 'Maya rides past the café and waves. The dog chases her.')
  assert.equal(ideaFromCards([{ card: { name: 'Maya', does: 'Maya laughs' } }]), 'Maya laughs.', 'the name is not said twice')
  assert.equal(ideaFromCards([{ card: { name: '', does: 'it rains' } }]), 'It rains.')
  assert.equal(ideaFromCards([]), '')
})

await ok('a guess is tidied: a short name, a role that kind can take, no action invented', () => {
  assert.deepEqual(cardFromGuess('picture', { name: 'It is a woman in a dark top.', role: 'person' }), { name: 'a woman in a dark top', role: 'person', does: '', auto: true })
  assert.equal(cardFromGuess('picture', { name: 'a dance', role: 'motion' }).role, 'person', 'pictures have no motion role')
  assert.deepEqual(guessSchema('video').properties.role.enum, ['motion', 'person', 'place', 'style'])
})

await ok('the first look never starts the local writer, and a writer that can’t see is not asked', async () => {
  let asked = 0
  const ask = async () => (asked++, { name: 'a ginger cat', role: 'object' })
  const frame = async () => 'jpeg'
  const off = async () => ({ running: false })
  const on = async () => ({ running: true })
  assert.equal(await guessCard({ writer: { engine: 'local' }, kind: 'picture', file: 'x.jpg', ask, frame, status: off, sees: async () => true }), null)
  assert.equal(await guessCard({ writer: { engine: 'local' }, kind: 'picture', file: 'x.jpg', ask, frame, status: on, sees: async () => false }), null)
  assert.equal(asked, 0)
  const card = await guessCard({ writer: { engine: 'local' }, kind: 'picture', file: 'x.jpg', ask, frame, status: on, sees: async () => true })
  assert.deepEqual(card, { name: 'a ginger cat', role: 'object', does: '', auto: true })
  // asked for (Fill this in): the local writer may have been started by the caller
  assert.ok(await guessCard({ writer: { engine: 'local' }, kind: 'picture', file: 'x.jpg', ask, frame, status: off, sees: async () => true, boot: true }))
  // Claude Code, Codex and Hermes always see; a sound needs no look at all
  let sent = null
  await guessCard({ writer: { engine: 'claude' }, kind: 'video', file: 'x.mp4', ask: async (w, req) => ((sent = req), { name: 'a spinning dancer', role: 'motion' }), frame: async ({ at }) => `frame@${at}`, status: off })
  assert.equal(sent.images[0].data, 'frame@0.3', 'a video is looked at through one frame')
  assert.ok(sent.maxTokens <= 200 && sent.user.includes('Read tool'))
  assert.deepEqual(await guessCard({ writer: { engine: 'claude' }, kind: 'audio', file: 'x.wav', ask: async () => assert.fail('no look'), frame, status: off }), { name: '', role: 'voice', does: '', auto: true })
})

await ok('H3: the cards go to the writer in <Picture N> labels, with names and actions to keep', () => {
  const text = referenceCards([{ kind: 'picture', card: MAYA }, { kind: 'picture', card: HARBOUR }, { kind: 'audio', card: { name: 'Maya’s voice', role: 'voice' } }, { kind: 'picture' }])
  assert.match(text, /<Picture 1>: Maya \(person\): take their face/)
  assert.match(text, /<Picture 2>: the harbour \(place\): take the place itself/)
  assert.match(text, /<Audio 1>: Maya’s voice \(voice\): take the voice/)
  assert.ok(!/<Picture 3>/.test(text), 'a picture with no card is left to the writer')
  assert.match(text, /own <Subject N>/)
  assert.equal(referenceCards([{ kind: 'picture' }]), '', 'no cards, nothing added')
})

await ok('Seedance, MAGI-2 and HappyWan: each @image line carries the card, and the card’s names are allowed', () => {
  const media = [{ kind: 'picture', file: 'a.jpg', what: cardText('picture', MAYA) }, { kind: 'picture', file: 'b.jpg', what: cardText('picture', HARBOUR) }]
  const labels = referenceLabels({ mode: 'reference', media })
  assert.equal(labels[0].tag, '@image1')
  assert.match(labels[0].what, /^Maya \(person\)/)
  for (const target of ['seedance', 'magi2', 'happywan']) {
    const sys = seedanceSystem({ mode: 'reference', seconds: 5, labels, target })
    assert.match(sys, /@image1: Maya \(person\): take their face/)
    assert.match(sys, /@image2: the harbour \(place\)/)
    assert.match(sys, /person’s own words for each reference/)
    assert.match(sys, /as the idea or their reference does/)
  }
  const plain = seedanceSystem({ mode: 'reference', seconds: 5, labels: referenceLabels({ mode: 'reference', media: [{ kind: 'picture', file: 'a.jpg' }] }) })
  assert.ok(!/own words/.test(plain), 'no cards, the usual rules')
})

await ok('picture edits: each card in the model’s own picture names', () => {
  assert.match(cardLines('qwen21', 2, [MAYA, { name: 'the red jacket', role: 'outfit' }]), /<image1>: Maya \(person\)[^\n]*in this picture: rides past[\s\S]*<image2>: the red jacket \(outfit\): take only the clothes/)
  assert.match(cardLines('fal-nano-banana-3', 2, [null, HARBOUR]), /^What each picture[\s\S]*\nthe second image: the harbour/)
  assert.match(cardLines('h3image', 1, [MAYA]), /<Picture 1>: Maya/)
  assert.match(cardLines('fal-seedream', 1, [HARBOUR]), /\nThe image: the harbour/, 'one picture on Seedream is "the image"')
  assert.equal(cardLines('qwen21', 2, [null, null]), '')
})

await ok('H3’s checker: a person’s picture may not keep its place, but a Place card may', () => {
  const prompt = ['subject_definitions:', '<Subject 1> is the woman in <Picture 1>.', '', 'summary:', '[reference generation] The woman walks.', '', 'retention_analysis:', '<Subject 1> (appears in [Shot 1]): fully_preserved - face, hair, outfit and the harbour background', '', 'detailed_description:', '[Shot 1] <Subject 1> walks along the harbour.', '', 'overall_soundscape: Waves.', '', 'non_diegetic_music: None.'].join('\n')
  const ctx = (card) => ({ mode: 'reference', seconds: 5, media: [{ kind: 'picture', file: 'a.jpg', card }] })
  assert.ok(lintPrompt(prompt, ctx(undefined)).some((f) => f.code === 'reference-keeps-place'))
  assert.ok(!lintPrompt(prompt, ctx({ name: 'the harbour', role: 'place' })).some((f) => f.code === 'reference-keeps-place'))
})

await ok('Create and Images show the flip card in reference and edit mode, and the writers get the cards', () => {
  const read = (f) => fs.readFileSync(path.resolve(f), 'utf8')
  const create = read('src/renderer/src/components/Create.jsx')
  assert.match(create, /form\.mode === 'reference' \? RefCard : MediaTile/)
  assert.match(create, /card: m\.card/)
  const images = read('src/renderer/src/components/Images.jsx')
  assert.match(images, /<RefCard/)
  assert.match(read('src/renderer/src/components/PromptWriter.jsx'), /ideaFromCards\(context\.media/)
  const card = read('src/renderer/src/components/RefCard.jsx')
  assert.match(card, /inert=\{flipped\}/, 'the hidden side leaves the tab order')
  assert.match(card, /Escape/, 'Esc flips it back')
  assert.match(read('src/renderer/src/studio.css'), /prefers-reduced-motion: reduce\)\s*\{\s*\.ref-card-inner/)
  assert.match(read('src/main/index.js'), /handle\('prompts:refcard'/)
  assert.match(read('src/preload/index.js'), /refcard: call\('prompts:refcard'\)/)
})

console.log(failed ? `${failed} of ${passed + failed} failed` : `${passed} of ${passed} passed`)
process.exit(failed ? 1 : 0)
