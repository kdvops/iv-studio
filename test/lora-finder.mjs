// Find LoRAs with AI (src/service/lorafinder.js): reading the writer's plan (bad JSON too), keeping LoRAs that fit the
// model, this PC's LoRAs first without repeats, reading the ranking, Local only, the Context IR question and the time
// limit. No writer, Civitai or Hugging Face is called: every search and answer here is a stand-in.
import assert from 'node:assert/strict'
import {
  LORA_KINDS,
  MAX_PICKS,
  NOT_SET_UP,
  PLAN_SCHEMA,
  RANK_SCHEMA,
  TIMEOUT_CODE,
  chooseWriter,
  findLoras,
  fits,
  fromCivitai,
  fromHf,
  hfFamily,
  matchInstalled,
  matchRecommended,
  mergeCandidates,
  parsePlan,
  parseRanking,
  planSystem,
  planUser,
  rankSystem,
  rankUser,
  readJson,
  searchHuggingFace,
  withTimeout,
  wordsFrom,
  writerTrouble
} from '../src/service/lorafinder.js'
import { writerGoesOnline } from '../src/service/localonly.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log('ok ', name))
const DASH = /\u2014/

// stand-ins
const civ = (id, name, baseModel, extra = {}) => ({ id, name, creator: 'maker', tags: ['style'], downloads: 1200, likes: 40, mature: false, version: { id: id * 10, name: 'v1', baseModel, trainedWords: [`${name.toLowerCase()} style`] }, file: { id: id * 100, name: `${name}.safetensors`, size: 150 * 1024 * 1024, sha256: `sha${id}` }, previews: [{ url: `https://x/${id}.jpeg`, type: 'image', mature: false }], installed: false, ...extra })
const mine = (name, family, extra = {}) => ({ name, file: `C:/loras/${name}`, size: 100 * 1024 * 1024, sha256: null, civitai: null, checked: null, family, prefs: {}, ...extra })
const YOURS = [
  mine('Styles/neon_city_h3.safetensors', 'h3', { sha256: 'sha7', civitai: { modelId: 7, name: 'Neon City', baseModel: 'MiniMax H3', trainedWords: ['neon city'] } }),
  mine('Styles/claymation_h3.safetensors', 'h3', { prefs: { triggers: ['clay figure'] } }),
  mine('Flux/anime80s_flux2.safetensors', 'flux2'),
  mine('Other/grain.safetensors', 'h3')
]
const REC = {
  list: [
    { id: 'rec-camera-motion', name: 'Camera Motion', author: 'Jojocodex', page: 'https://huggingface.co/Jojocodex/minimax-h3-Camera-Motion-lora', size: 155109680, trigger: 'camera motion', strength: 0.9, what: 'Camera moves H3 tends to skip: push-ins, orbits.', how: 'Start the prompt with camera motion.', use: 'shot' },
    { id: 'rec-turn', name: 'Turnaround', author: 'x', page: 'https://huggingface.co/x/turn', size: 1, trigger: '', what: 'neon turnaround sheets', how: '', use: 'turnaround' }
  ],
  onDisk: {}
}

await ok('the writer prompts ask for JSON, name the model and use no long dashes', () => {
  assert.match(planSystem('h3'), /MiniMax H3, a video model/)
  assert.match(planSystem('flux2'), /Flux\.2 Klein 9B, a picture model/)
  assert.match(rankSystem('h3'), new RegExp(`at most ${MAX_PICKS}`))
  for (const s of [planSystem('h3'), rankSystem('sdxl'), planUser({ request: 'rainy neon city', context: 'A woman walks home.' })]) assert.doesNotMatch(s, DASH)
  assert.deepEqual(PLAN_SCHEMA.properties.kind.enum, LORA_KINDS)
  assert.deepEqual(RANK_SCHEMA.required, ['picks'])
  assert.match(planUser({ request: 'neon', context: 'A woman in rain' }), /What they're making now: A woman in rain/)
  assert.doesNotMatch(planUser({ request: 'neon', context: 'neon' }), /making now/)
})

await ok('a plan is read from clean JSON, a fenced reply and words around it', () => {
  const p = parsePlan('{"kind":"style","words":["neon city","cyberpunk","rain"],"look":"Wet streets lit by neon signs."}', { request: 'rainy neon city', family: 'h3' })
  assert.deepEqual(p, { kind: 'style', words: ['neon city', 'cyberpunk', 'rain'], look: 'Wet streets lit by neon signs.', family: 'h3', planned: true })
  const fenced = parsePlan('<think>hmm</think>\n```json\n{"kind":"Look","words":"80s anime, retro anime, cel shading","look":"Old TV anime \u2014 hand-drawn."}\n```', { request: '80s anime look', family: 'sdxl' })
  assert.equal(fenced.kind, 'style')
  assert.deepEqual(fenced.words, ['80s anime', 'retro anime', 'cel shading'])
  assert.doesNotMatch(fenced.look, DASH)
  assert.equal(fenced.family, 'sdxl')
  const chatty = parsePlan('Sure! Here it is: {"kind":"character","words":["claymation","clay figure","stop motion lora","\\"clay\\""],"look":"Looks like clay."} Hope that helps', { request: 'x' })
  assert.equal(chatty.kind, 'character')
  assert.deepEqual(chatty.words, ['claymation', 'clay figure', 'stop motion', 'clay'])
})

await ok('a bad or empty plan falls back to the person’s own words', () => {
  for (const bad of ['not json at all', '{"kind": "style", "words": [', '', null, '[1,2]']) {
    const p = parsePlan(bad, { request: 'make her look like a claymation figure', family: 'h3' })
    assert.equal(p.planned, false, String(bad))
    assert.deepEqual(p.words, ['claymation figure', 'claymation', 'figure'])
    assert.equal(p.kind, 'other')
  }
  // a plan with no usable words keeps its kind but searches the request
  const noWords = parsePlan({ kind: 'motion', words: ['', 'LoRA', 'MiniMax H3'], look: 'x' }, { request: 'fast spinning dance' })
  assert.equal(noWords.kind, 'motion')
  assert.equal(noWords.planned, false)
  assert.deepEqual(noWords.words, ['fast spinning', 'fast', 'spinning', 'dance'].slice(0, 4))
  assert.equal(parsePlan({ kind: 'banana', words: ['a', 'b', 'c', 'd', 'e', 'a'] }).words.length, 4)
  assert.equal(parsePlan({ kind: 'banana', words: ['x'] }).kind, 'other')
  assert.deepEqual(wordsFrom('80s anime look'), ['80s anime', '80s', 'anime'])
  assert.equal(readJson('nope'), null)
})

await ok('only LoRAs that fit the model stay (Civitai base model, Hugging Face name and tags)', () => {
  assert.equal(fromCivitai(civ(1, 'A', 'MiniMax H3')).family, 'h3')
  assert.equal(fromCivitai(civ(2, 'B', 'SDXL 1.0')).family, 'sdxl')
  assert.equal(fromCivitai(civ(3, 'C', 'Pony')).family, 'sdxl')
  assert.equal(fromCivitai(civ(4, 'D', 'Something Else')).family, null)
  assert.equal(hfFamily({ id: 'someone/neon-city', tags: ['lora', 'base_model:adapter:MiniMaxAI/MiniMax-H3'] }), 'h3')
  assert.equal(hfFamily({ id: 'someone/clay-flux2-klein-lora', tags: ['lora'] }), 'flux2')
  assert.equal(hfFamily({ id: 'someone/mystery', tags: ['lora'] }), null)
  const merged = mergeCandidates({ civitai: [civ(1, 'A', 'MiniMax H3'), civ(2, 'B', 'SDXL 1.0'), civ(4, 'D', 'Something Else')].map(fromCivitai), family: 'h3' })
  assert.deepEqual(merged.map((c) => c.name), ['A'])
  assert.ok(fits(merged[0], 'h3') && !fits(merged[0], 'sdxl'))
})

await ok('this PC’s LoRAs come first, matched by name and trigger words, for the model only', () => {
  const m = matchInstalled(YOURS, ['clay figure', 'claymation'], 'h3')
  assert.equal(m[0].lora, 'Styles/claymation_h3.safetensors')
  assert.equal(m[0].matched, true)
  assert.ok(m.every((c) => c.family === 'h3'))
  assert.ok(!m.some((c) => c.lora.startsWith('Flux/')))
  assert.equal(m.filter((c) => c.matched).length, 1)
  assert.equal(m.length, 3) // the rest of H3's LoRAs fill in for the writer, unmatched
  const n2 = matchInstalled(YOURS, ['neon city'], 'h3')
  assert.equal(n2[0].name, 'Neon City')
  assert.deepEqual(n2[0].triggers, ['neon city'])
})

await ok('each LoRA once: Civitai and Recommended ones already on this PC go to the installed card', () => {
  const installed = matchInstalled([...YOURS, mine('MiniMax H3/Recommended/camera_motion_h3_lora_v1_3000_pruned.safetensors', 'h3')], ['neon city', 'camera motion'], 'h3')
  const onDisk = { 'rec-camera-motion': 'MiniMax H3\\Recommended\\camera_motion_h3_lora_v1_3000_pruned.safetensors' }
  const rec = matchRecommended(REC.list, onDisk, ['camera motion', 'neon'])
  assert.deepEqual(rec.map((c) => c.recId), ['rec-camera-motion']) // turnaround LoRAs never come up for shots
  const civitai = [civ(7, 'Neon City', 'MiniMax H3'), civ(8, 'Neon Signs', 'MiniMax H3', { file: { size: 1, sha256: 'sha7' } }), civ(9, 'Rain', 'MiniMax H3'), civ(9, 'Rain', 'MiniMax H3')].map(fromCivitai)
  const hf = [fromHf({ id: 'Jojocodex/minimax-h3-Camera-Motion-lora', tags: ['lora'] }), fromHf({ id: 'a/neon-h3-lora', tags: ['lora'], downloads: 5 })]
  const all = mergeCandidates({ installed, recommended: rec, civitai, hf, family: 'h3' })
  const keys = all.map((c) => c.key)
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(all[0].source, 'yours')
  assert.ok(!keys.includes('civitai:7'), 'same Civitai model as an installed LoRA')
  assert.ok(!keys.includes('civitai:8'), 'same SHA-256 as an installed LoRA')
  assert.ok(!keys.includes('rec:rec-camera-motion'), 'the Recommended file is installed')
  assert.ok(!keys.includes('hf:Jojocodex/minimax-h3-Camera-Motion-lora'), 'Hugging Face repo that is on the Recommended shelf')
  assert.ok(keys.includes('civitai:9') && keys.includes('hf:a/neon-h3-lora'))
  const firstOnline = all.findIndex((c) => c.source !== 'yours')
  assert.ok(all.slice(firstOnline).every((c) => c.source !== 'yours'))
})

await ok('the ranking is read by id, number or name; unknown and repeated picks are dropped', () => {
  const pool = ['A', 'B', 'C', 'D'].map((name, i) => ({ id: `c${i + 1}`, name, key: name }))
  const r = parseRanking('{"picks":[{"id":"c3","why":"Neon \u2014 wet streets."},{"id":"C3","why":"again"},{"id":"zz","why":"made up"},{"id":2,"why":"Second."},{"id":"D","why":"By name."}]}', pool)
  assert.equal(r.ranked, true)
  assert.deepEqual(r.order.map((x) => x.c.name), ['C', 'B', 'D'])
  assert.doesNotMatch(r.order[0].why, DASH)
  assert.equal(parseRanking([{ id: 'c1' }], pool).order[0].why, '')
  assert.equal(parseRanking('garbage', pool).ranked, false)
  assert.equal(parseRanking('{"picks":[{"id":"c9"}]}', pool).ranked, false)
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `c${i + 1}`, name: `n${i}`, key: `k${i}` }))
  assert.equal(parseRanking({ picks: many.map((c) => ({ id: c.id, why: 'x' })) }, many).order.length, MAX_PICKS)
  const user = rankUser({ request: 'neon', plan: { look: 'Neon signs.' }, candidates: [{ id: 'c1', source: 'yours', name: 'Neon City', tags: [], triggers: ['neon city'], downloads: 0, likes: 0, about: '' }, { id: 'c2', source: 'civitai', name: 'Rain', tags: ['style'], triggers: [], downloads: 12000, likes: 300, about: '' }] })
  assert.match(user, /c1: On this PC \| Neon City \| trigger words: neon city/)
  assert.match(user, /c2: Civitai \| Rain \| tags: style \| 12k downloads, 300 likes/)
})

await ok('Context IR is never called: the person is asked once, then the local writer helps', () => {
  const ask = chooseWriter({ engine: 'contextir', writer: { engine: 'contextir' } })
  assert.equal(ask.ask, 'contextir')
  assert.match(ask.message, /paid per prompt/)
  assert.doesNotMatch(ask.message, DASH)
  const yes = chooseWriter({ engine: 'contextir', writer: { engine: 'contextir' }, contextIrOk: true, localWriter: { engine: 'local', model: 'qwen' } })
  assert.deepEqual(yes.writer, { engine: 'local', model: 'qwen' })
  assert.match(yes.note, /local writer/)
  const lo = chooseWriter({ engine: 'contextir', contextIrOk: true, localOnly: true, localWriter: null })
  assert.equal(lo.writer, null)
})

await ok('Local only: an online writer gives way to a local one, or to no ranking; a local writer stays', () => {
  const s = { promptEngine: 'claude' }
  const online = writerGoesOnline('claude', s)
  const swap = chooseWriter({ engine: 'claude', writer: { engine: 'claude' }, online, localOnly: true, localWriter: { engine: 'local', model: 'q' }, writerName: 'Claude Code' })
  assert.deepEqual(swap.writer, { engine: 'local', model: 'q' })
  assert.match(swap.note, /Claude Code runs on another computer/)
  const none = chooseWriter({ engine: 'claude', writer: { engine: 'claude' }, online, localOnly: true, localWriter: null, writerName: 'Claude Code' })
  assert.equal(none.writer, null)
  assert.match(none.note, /aren’t ranked/)
  const here = { engine: 'local', provider: 'openai', model: 'm' }
  assert.equal(chooseWriter({ engine: 'openai', writer: here, online: writerGoesOnline('openai', { openaiUrl: 'http://127.0.0.1:9400/v1' }), localOnly: true }).writer, here)
  assert.equal(chooseWriter({ engine: 'claude', writer: { engine: 'claude' }, online, localOnly: false }).writer.engine, 'claude')
})

await ok('writer troubles are told apart: slow, not set up, blocked, other', () => {
  assert.equal(writerTrouble({ code: TIMEOUT_CODE, message: 'x' }).kind, 'slow')
  assert.equal(writerTrouble(new Error('The OpenAI-compatible writer has no address. Enter it in Settings → Prompt writer.')).kind, 'notset')
  assert.equal(writerTrouble(new Error("The writer model q isn't in Ollama yet. Install it in Settings → Prompt writer.")).kind, 'notset')
  assert.equal(writerTrouble({ localOnly: true, message: 'Local only' }).kind, 'blocked')
  assert.equal(writerTrouble(new Error('boom')).kind, 'failed')
})

await ok('the time limit gives up with its own code, and a quick answer passes', async () => {
  assert.equal(await withTimeout(Promise.resolve(5), 50), 5)
  await assert.rejects(withTimeout(new Promise(() => {}), 30, 'Hermes'), (e) => e.code === TIMEOUT_CODE && /Hermes took longer than 0 seconds/.test(e.message))
})

await ok('Hugging Face search: LoRAs only, single words, the model’s repos only, mature ones only when allowed', async () => {
  const asked = []
  const fetchFn = async (url) => {
    asked.push(url)
    return {
      ok: true,
      json: async () => [
        { id: 'a/neon-h3-lora', tags: ['lora', 'license:apache-2.0'], downloads: 50, likes: 3 },
        { id: 'b/neon-sdxl-lora', tags: ['lora'], downloads: 90 },
        { id: 'c/neon-h3-spicy', tags: ['lora', 'not-for-all-audiences'] },
        { id: 'd/private-h3', private: true, tags: [] }
      ]
    }
  }
  const got = await searchHuggingFace({ words: ['neon city', 'rain'], family: 'h3', fetchFn })
  assert.equal(asked.length, 2)
  assert.ok(asked.every((u) => u.startsWith('https://huggingface.co/api/models?') && u.includes('filter=lora')))
  assert.match(asked[0], /search=neon/)
  assert.match(asked[1], /search=city/)
  assert.deepEqual(got.map((c) => c.key), ['hf:a/neon-h3-lora'])
  assert.deepEqual(got[0].tags, [])
  assert.equal(got[0].url, 'https://huggingface.co/a/neon-h3-lora')
  assert.deepEqual((await searchHuggingFace({ words: ['neon'], family: 'h3', mature: true, fetchFn })).map((c) => c.key), ['hf:a/neon-h3-lora', 'hf:c/neon-h3-spicy'])
  await assert.rejects(searchHuggingFace({ words: ['neon'], fetchFn: async () => ({ ok: false, status: 503 }) }), /503/)
})

// a stand-in writer: answers the plan and the ranking calls, and records what it was asked
function standInWriter({ plan, rank, delay = 0, fail = null } = {}) {
  const calls = []
  const ask = async (req) => {
    calls.push(req)
    if (delay) await new Promise((r) => setTimeout(r, delay))
    if (fail) throw fail
    if (req.schema === PLAN_SCHEMA) return plan ?? { kind: 'style', words: ['neon city', 'rain'], look: 'Wet neon streets.' }
    return rank ? rank(req) : { picks: [...req.user.matchAll(/^(c\d+):/gm)].reverse().map((m) => ({ id: m[1], why: `Fits because ${m[1]}.` })) }
  }
  return { ask, calls }
}
const sources = () => {
  const called = { civitai: [], hf: 0, rec: 0 }
  return {
    called,
    yours: async () => YOURS,
    searchCivitai: async (o) => (called.civitai.push(o), { items: [civ(9, 'Rain', 'MiniMax H3'), civ(7, 'Neon City', 'MiniMax H3'), civ(2, 'SDXL Neon', 'SDXL 1.0')] }),
    searchHf: async () => (called.hf++, [fromHf({ id: 'a/neon-h3-lora', tags: ['lora'] })]),
    recommended: async () => (called.rec++, REC)
  }
}

await ok('the whole search: one plan call, this PC first, Civitai and Hugging Face for the model, one ranking call', async () => {
  const w = standInWriter()
  const src = sources()
  const steps = []
  const r = await findLoras({ request: 'rainy neon city', context: 'A woman walks home.', family: 'h3', ask: w.ask, ...src, onStep: (s) => steps.push(s.step) })
  assert.equal(w.calls.length, 2)
  assert.equal(w.calls[0].schema, PLAN_SCHEMA)
  assert.match(w.calls[0].user, /Request: rainy neon city\nWhat they're making now: A woman walks home\./)
  assert.equal(w.calls[1].schema, RANK_SCHEMA)
  assert.doesNotMatch(w.calls[1].user, /https?:\/\//, 'the writer sees no links or files to fetch')
  assert.deepEqual(src.called.civitai.map((o) => o.query), ['neon city', 'rain'])
  assert.ok(src.called.civitai.every((o) => o.family === 'h3'))
  assert.equal(src.called.hf, 1)
  assert.deepEqual(steps, ['plan', 'search', 'rank', 'done'])
  assert.equal(r.ranked, true)
  assert.ok(r.results.length > 0 && r.results.length <= MAX_PICKS)
  assert.ok(r.results.every((c) => c.family === 'h3' && c.why))
  assert.ok(!r.results.some((c) => c.key === 'civitai:7'), 'the installed Neon City stands for its Civitai page')
  assert.ok(!r.results.some((c) => c.key === 'civitai:2'), 'SDXL LoRA left out of an H3 search')
  assert.deepEqual(r.plan.words, ['neon city', 'rain'])
  assert.equal(r.counts.yours, 1)
  assert.ok(r.results.every((c) => !('id' in c) && !('score' in c)))
})

await ok('using what Create is making: the context is the request', async () => {
  const w = standInWriter()
  await findLoras({ request: '', context: 'A clay figure dances in a kitchen.', family: 'h3', ask: w.ask, ...sources() })
  assert.match(w.calls[0].user, /^Request: A clay figure dances in a kitchen\.$/)
  await assert.rejects(findLoras({ request: '  ', context: '', ask: w.ask, ...sources() }), /Say what you’re after/)
})

await ok('Local only: no online search at all, this PC’s LoRAs ranked by the local writer, and it says so', async () => {
  const w = standInWriter({ plan: { kind: 'character', words: ['claymation'], look: 'Clay.' } })
  const src = sources()
  const r = await findLoras({ request: 'make her look like a claymation figure', family: 'h3', ask: w.ask, localOnly: true, ...src })
  assert.deepEqual(src.called, { civitai: [], hf: 0, rec: 0 })
  assert.ok(r.results.every((c) => c.source === 'yours'))
  assert.ok(r.notes.some((x) => /Online search is off in Local only/.test(x)))
  assert.equal(w.calls.length, 2)
  // without a writer to use: the matches on this PC, unranked
  const plain = await findLoras({ request: 'claymation figure', family: 'h3', ask: null, localOnly: true, ...src, notes: ['no writer'] })
  assert.equal(plain.ranked, false)
  assert.deepEqual(plain.results.map((c) => c.lora), ['Styles/claymation_h3.safetensors'])
  assert.equal(plain.results[0].why, '')
  assert.ok(plain.notes.includes('no writer'))
})

await ok('a writer that isn’t set up stops the search with the Settings message; nothing is searched', async () => {
  const w = standInWriter({ fail: new Error('The OpenAI-compatible writer has no address. Enter it in Settings → Prompt writer.') })
  const src = sources()
  const r = await findLoras({ request: 'neon', family: 'h3', ask: w.ask, ...src })
  assert.equal(r.error.kind, 'notset')
  assert.equal(r.error.message, NOT_SET_UP)
  assert.match(r.error.detail, /no address/)
  assert.deepEqual(src.called.civitai, [])
  assert.doesNotMatch(NOT_SET_UP, DASH)
})

await ok('a slow writer: the plan falls back to the request’s words, the ranking to search order', async () => {
  const slow = standInWriter({ delay: 200 })
  const r = await findLoras({ request: 'rainy neon city', family: 'h3', ask: slow.ask, ...sources(), planMs: 30, rankMs: 30 })
  assert.equal(r.plan.planned, false)
  assert.deepEqual(r.plan.words, ['rainy neon', 'rainy', 'neon', 'city'])
  assert.equal(r.ranked, false)
  assert.ok(r.notes.some((x) => /took longer than/.test(x) && /searched your own words/.test(x)))
  assert.ok(r.notes.some((x) => /search order/.test(x)))
  assert.ok(r.results.length > 0)
  assert.equal(r.results[0].source, 'yours')
  // only the ranking is slow
  let calls = 0
  const half = async (req) => (calls++, req.schema === PLAN_SCHEMA ? { kind: 'style', words: ['neon city'], look: 'x' } : new Promise(() => {}))
  const r2 = await findLoras({ request: 'neon', family: 'h3', ask: half, ...sources(), rankMs: 30 })
  assert.equal(r2.plan.planned, true)
  assert.equal(r2.ranked, false)
  assert.equal(calls, 2)
})

await ok('an unreadable ranking or plan keeps going; Civitai and Hugging Face failures are noted', async () => {
  const w = standInWriter({ plan: 'not json', rank: () => 'also not json' })
  const src = { ...sources(), searchCivitai: async () => Promise.reject(new Error('Civitai answered 500.')), searchHf: async () => Promise.reject(new Error('Hugging Face answered 503.')) }
  const r = await findLoras({ request: 'neon city', family: 'h3', ask: w.ask, ...src })
  assert.ok(r.notes.some((x) => /plan couldn’t be read/.test(x)))
  assert.ok(r.notes.some((x) => /ranking couldn’t be read/.test(x)))
  assert.ok(r.notes.some((x) => /Civitai didn’t answer: Civitai answered 500\./.test(x)))
  assert.ok(r.notes.some((x) => /Hugging Face didn’t answer/.test(x)))
  assert.ok(r.results.length > 0)
  for (const x of r.notes) assert.doesNotMatch(x, DASH)
})

await ok('picture models: the Recommended shelf (H3 only) isn’t searched, and only that model’s LoRAs come back', async () => {
  const w = standInWriter({ plan: { kind: 'style', words: ['anime80s'], look: 'x' } })
  const src = sources()
  const r = await findLoras({ request: '80s anime look', family: 'flux2', ask: w.ask, ...src })
  assert.equal(src.called.rec, 0)
  assert.ok(r.results.every((c) => c.family === 'flux2'))
  assert.deepEqual(r.results.map((c) => c.lora), ['Flux/anime80s_flux2.safetensors'])
})

console.log(`\n${n} passed`)
