// GitHub #86, the LoRA maker's three extras: captions written per picture by the local writer, a Style kind next to
// the character kind (Fizgig's style recipe), and a training queue that runs trainings one after another and never
// runs a paid one without its own OK. No GPU, no writer, no RunPod: a stand-in writer and stand-in trainings.
//   node test/lora-extras.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { captionItems, captionStart, needsCaption, tidyCaption, writeCaption, CAPTION_SYSTEM } from '../src/service/loracaptions.js'
import { Trainings, optsFor, setTooSmall, trainOptions, trainScript, TRAIN_PRESETS } from '../src/service/training.js'
import { TrainQueue, queuePriceWords, queueStatusWords } from '../src/service/trainqueue.js'

let failed = 0
let passed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (ok) passed++
  else failed++
}
const throws = async (fn, re) => {
  try {
    await fn()
    return false
  } catch (err) {
    return re.test(err.message)
  }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-lora-extras-'))
const pic = (name) => {
  const f = path.join(tmp, name)
  fs.writeFileSync(f, 'not really a picture')
  return { path: f }
}

// ---------- captions: the pure part ----------
const ch = { kind: 'character', trigger: 'zxq_mara', who: 'a woman in her thirties' }
const st = { kind: 'style', trigger: 'zxq_noir', who: '' }
check('a character caption starts with the trigger and who', captionStart(ch) === 'zxq_mara, a woman in her thirties')
check('a style caption starts with the trigger only', captionStart(st) === 'zxq_noir')
check(
  'the character writer is told to leave the face out',
  /never/i.test(CAPTION_SYSTEM.character) && /face/i.test(CAPTION_SYSTEM.character)
)
check('the style writer is told to leave the style out (Fizgig)', /zero references to its style/i.test(CAPTION_SYSTEM.style))
{
  const c = tidyCaption('This image shows a woman with long red hair sitting at a café table, holding a cup of coffee \u2014 rain on the window.', ch)
  check('preamble, the person and their hair are taken out', c.startsWith('zxq_mara, a woman in her thirties, ') && !/hair|this image|woman with/i.test(c.slice(30)), c)
  check('no long dashes in a tidied caption', !/[\u2014–]/.test(c), c)
}
{
  const c = tidyCaption('A rainy city street at night, neon signs reflecting in puddles, a man in a coat crossing.', st)
  check('a style caption keeps the people in the scene', c === 'zxq_noir, a rainy city street at night, neon signs reflecting in puddles, a man in a coat crossing', c)
}
check('an empty answer is an error', await throws(() => tidyCaption('   ', ch), /no caption/i))
{
  const t = {
    ...ch,
    stills: [
      { id: 's1', file: pic('a.png'), caption: 'zxq_mara, a woman in her thirties', source: 'upload' },
      { id: 's2', file: pic('b.png'), caption: 'zxq_mara, a woman in her thirties, sitting on a bench in a park', source: 'upload' },
      { id: 's3', file: null, caption: '' }
    ],
    clips: [
      { id: 'c1', file: pic('c.mp4'), caption: '', keep: true, source: 'upload' },
      { id: 'c2', file: pic('d.mp4'), caption: '', keep: false, source: 'upload' }
    ]
  }
  check('a caption that is only the start needs writing', needsCaption(t.stills[0], t) && !needsCaption(t.stills[1], t))
  const missing = captionItems(t, { only: 'missing' }).map((x) => x.item.id)
  check('missing: kept pictures and clips with a file and no caption of their own', missing.join() === 's1,c1', missing.join())
  check('all: every kept item with a file', captionItems(t, { only: 'all' }).length === 3)
  check('by id: just that one, written or not', captionItems(t, { itemIds: ['s2'] }).map((x) => x.item.id).join() === 's2')
}
{
  // writeCaption: pictures go as they are, a clip as frames, and a writer that can't see says so
  const sent = []
  const chat = async ({ system, messages }) => (sent.push({ system, images: messages[0].images }), { caption: 'A man reading a newspaper on a train.' })
  const frames = async (file) => (/\.mp4$/.test(file) ? ['f1', 'f2', 'f3'] : ['f1'])
  const writer = { name: 'qwen3-vl:8b', vision: true }
  const c1 = await writeCaption({ file: pic('e.png').path, t: st, writer, chat, frames })
  check('a picture is sent as one image, with the style system', sent[0].images.length === 1 && sent[0].system === CAPTION_SYSTEM.style && c1 === 'zxq_noir, a man reading a newspaper on a train', c1)
  await writeCaption({ file: pic('f.mp4').path, t: st, writer, chat, frames })
  check('a clip is sent as its frames', sent[1].images.join() === 'f1,f2,f3')
  const blind = await writeCaption({ file: pic('g.png').path, t: st, writer: { name: 'llama3', vision: false }, chat, frames }).catch((e) => e)
  check('a writer that can’t see stops with a plain reason', blind.writer === true && /can.t see pictures/.test(blind.message), blind.message)
}

// ---------- captions through Trainings, on a scratch data folder ----------
const data = path.join(tmp, 'data')
const studio = {
  loraRoot: async () => path.join(tmp, 'loras'),
  localCopy: async (file) => file.path,
  createProject: (name) => ({ id: `p-${name.length}` }),
  generatePreviews: async (input) => (studio.sent.push(input), { id: `job${studio.sent.length}` }),
  sent: []
}
const prefs = []
let calls = 0
const tr = new Trainings({
  dataDir: data,
  resourcesDir: tmp,
  studio,
  onLog: () => {},
  captioner: {
    writer: async () => ({ name: 'qwen3-vl:8b', vision: true }),
    chat: async () => {
      calls++
      if (calls === 2) throw new Error('The writer timed out.')
      return { caption: `A quiet harbour with boats, take ${calls}.` }
    },
    frames: async () => ['f']
  },
  setLoraPrefs: async (name, patch) => prefs.push({ name, patch })
})
{
  const t = tr.create({ name: 'Mara', who: 'a woman in her thirties' })
  const up = (id, file, caption) => ({ id, file, caption, source: 'upload', pick: null })
  tr.save(t.id, { consent: true })
  const rec = tr.get(t.id)
  rec.stills = [up('a', pic('h.png'), 'zxq, x'), up('b', pic('i.png'), ''), up('c', pic('j.png'), '')]
  rec.stills.forEach((s) => (s.caption = captionStart(rec)))
  rec.stills[2].caption = `${captionStart(rec)}, already written by hand`
  tr.write(rec)
  const r = await tr.writeCaptions(t.id, { only: 'missing' })
  check('writes the missing ones, keeps going past a failure', r.captions.written === 1 && r.captions.failed.length === 1 && /timed out/.test(r.captions.failed[0].error), JSON.stringify(r.captions))
  const after = tr.get(t.id)
  check('a written caption is saved with who wrote it', after.stills[0].caption.startsWith(`${captionStart(after)}, a quiet harbour`) && after.stills[0].captionBy === 'qwen3-vl:8b', after.stills[0].caption)
  check('a hand-written caption is left alone', after.stills[2].caption.endsWith('already written by hand'))
  tr.setCaption(t.id, 'still', 'b', 'my own words')
  check('a caption typed in is marked as yours', tr.get(t.id).stills[1].captionBy === 'you')
  const ds = await tr.buildDataset(t.id).catch((e) => e)
  // buildDataset writes each caption as the .txt beside its picture, the file Fizgig reads
  const txt = ds?.dir ? fs.readdirSync(ds.dir).filter((f) => f.endsWith('.txt')) : []
  const one = txt.length ? fs.readFileSync(path.join(ds.dir, txt[0]), 'utf8') : ''
  check('the dataset has a caption file beside each picture', txt.length === 3 && one.startsWith(tr.get(t.id).trigger), ds?.message || `${txt.length} txt`)
  const none = new Trainings({ dataDir: data, resourcesDir: tmp, studio, onLog: () => {} })
  check('without a writer, captions say so', await throws(() => none.writeCaptions(t.id), /local writer/))
}

// ---------- style: the recipe, the set, where it lands, how it is picked ----------
{
  const o = optsFor({ kind: 'style' }, { preset: 'thorough', learn: 'look', mode: 'whole' })
  check('a style always trains on the style recipe', o.kind === 'style' && o.preset === 'style' && TRAIN_PRESETS.style.rank === 8)
  check('a character can’t pick the style recipe by accident', optsFor({}, { preset: 'style' }).preset !== 'style' && trainOptions({ preset: 'quick' }).kind === 'character')
  const sc = trainScript({ name: 'n', epochs: 40, saveEvery: 2, options: o })
  const cs = trainScript({ name: 'n', epochs: 40, saveEvery: 2, options: optsFor({}, {}) })
  check('a style turns off the clips’ sharp-face stills (Fizgig’s style preset)', /clip_still_as_photo=0/.test(sc) && /clip_still_as_photo=1/.test(cs))
  check('a style trains at rank 8 on the Default blocks', /network_dim 8\b/.test(sc) && /20-49/.test(sc), sc.match(/network_dim \d+|train_blocks \S+|audio_blocks=\S+/g)?.join(' '))
  check('a style needs 8 pictures or clips, no face', setTooSmall('style', { stills: 0, clips: 0, items: 7 }) && !setTooSmall('style', { stills: 8, clips: 0, items: 8 }))
  check('a character still needs 4 stills and 8 items', !!setTooSmall('character', { stills: 3, clips: 9, items: 12 }) && !setTooSmall('character', { stills: 4, clips: 4, items: 8 }))

  const s = tr.create({ name: 'Rainy Noir', kind: 'style' })
  check('a style is made with no person', s.kind === 'style' && s.who === '' && tr.list().find((x) => x.id === s.id)?.kind === 'style')
  check('a style asks for the right to train on the pictures', await throws(() => tr.addStills(s.id, ''), /right to train/))
  const dir = await tr.loraDir(tr.get(s.id))
  check('a style lands under MiniMax H3\\Styles', dir.rel === 'MiniMax H3\\Styles\\rainy-noir' || /MiniMax H3\\Styles\\/.test(dir.rel), dir.rel)
  const rec = tr.get(s.id)
  rec.checkpoints = [{ epoch: 30, lora: 'MiniMax H3\\Styles\\rainy-noir\\rainy-noir_e30.safetensors' }]
  tr.write(rec)
  await tr.testCheckpoints(s.id, {})
  const sent = studio.sent.at(-1)
  check('a style is tested as an extra LoRA, its trigger leading, no character', sent.extraLoras?.[0]?.name === rec.checkpoints[0].lora && !sent.characterOverride && sent.prompt.includes(`[Shot 1] ${rec.trigger}.`))
  check('a style has no likeness score', await throws(() => tr.scoreCheckpoints(s.id), /no face/))
  const done = await tr.adopt(s.id, 30)
  check('picking one puts it in the LoRA tray with its trigger', prefs[0]?.name === rec.checkpoints[0].lora && prefs[0].patch.family === 'h3' && prefs[0].patch.autoTrigger && prefs[0].patch.triggers[0] === rec.trigger)
  check('and the style is done, no character made', done.styleLora === rec.checkpoints[0].lora && !done.characterId && tr.list().find((x) => x.id === s.id).step === 'done')
}

// ---------- the training queue, with stand-in trainings ----------
// one look of the queue, and the start it began (a start isn't waited for inside tick)
const look = async (q) => {
  q.starting = null
  await q.tick()
  await q.starting
}
function fakeTrainings() {
  const recs = {
    a: { id: 'a', name: 'Mara', kind: 'character', train: null },
    b: { id: 'b', name: 'Noir', kind: 'style', train: null },
    c: { id: 'c', name: 'Tess', kind: 'character', train: null }
  }
  const f = {
    recs,
    runs: new Map(),
    started: [],
    price: { a: 0, b: 3.2, c: 1.5 },
    where: { a: 'local', b: 'runpod', c: 'modal' },
    localRunning: () => false,
    get: (id) => {
      if (!recs[id]) throw new Error('gone')
      return recs[id]
    },
    list: () => Object.values(recs).map((t) => ({ id: t.id, state: t.train?.state || null })),
    estimateFor: (t) => ({ where: f.where[t.id], gpu: 'RTX 4090', dollars: f.price[t.id], minutes: 40, steps: 1500, items: 20, options: {} }),
    startTraining: async (id, run) => {
      f.started.push({ id, run })
      recs[id].train = { state: 'training', startedAt: new Date().toISOString() }
    },
    checkTraining: async () => {}
  }
  return f
}
{
  const qdir = path.join(tmp, 'q1')
  const f = fakeTrainings()
  const q = new TrainQueue({ dir: qdir, trainings: f, session: 's1' })
  const a = q.add('a', { gpu: 'local' })
  const b = q.add('b', { gpu: 'RTX 4090' }, { ok: { dollars: 3.2 } })
  const c = q.add('c', { gpu: 'H100' })
  check('a free run waits its turn; a paid one with its OK too', a.status === 'waiting' && b.status === 'waiting' && b.ok.session === 's1')
  check('a paid run added without an OK waits for one', c.status === 'needs_ok')
  check('the same training can’t be queued twice', await throws(() => q.add('a'), /already/))
  check('the price is shown in words', queuePriceWords(b) === 'about $3.20' && queuePriceWords(a) === 'Free')
  check('so is the status', queueStatusWords(c) === 'Waiting for your OK')

  q.move(c.id, -1)
  check('move up', q.view().items.map((e) => e.trainingId).join() === 'a,c,b')
  q.move(c.id, 1)
  check('move down', q.view().items.map((e) => e.trainingId).join() === 'a,b,c')

  await look(q)
  check('the first one starts', f.started.length === 1 && f.started[0].id === 'a' && q.view().items[0].status === 'running')
  await look(q)
  check('one at a time: nothing else starts while it trains', f.started.length === 1)
  check('one that is training can’t be removed from the list', await throws(() => q.remove(q.view().items[0].id), /training now/))
  f.recs.a.train.state = 'done'
  await look(q)
  check('when it ends, the next one starts (the paid one with its OK)', q.view().items[0].status === 'done' && f.started.length === 2 && f.started[1].id === 'b')
  f.recs.b.train.state = 'failed'
  f.recs.b.train.error = 'out of memory'
  await look(q)
  check('a paid run never starts without its OK', f.started.length === 2 && q.view().items[2].status === 'needs_ok')
  check('a failed run keeps its reason and is not started again', q.view().items[1].status === 'failed' && /out of memory/.test(q.view().items[1].statusWords))
  q.approve(c.id, 1.0)
  check('an OK below the price is not an OK', q.find(c.id).status === 'needs_ok' && /\$1\.50/.test(q.find(c.id).note))
  q.approve(c.id, 1.5)
  await look(q)
  check('with its OK it runs', f.started.length === 3 && f.started[2].id === 'c')
  f.recs.c.train.state = 'stopped'
  await look(q)
  check('a stopped run is marked stopped', q.find(c.id).status === 'stopped')
  q.clearDone()
  check('clear finished empties the list', q.view().items.length === 0)
}
{
  // the price goes up after the OK, and a restart: both ask again
  const qdir = path.join(tmp, 'q2')
  const f = fakeTrainings()
  const q = new TrainQueue({ dir: qdir, trainings: f, session: 's1' })
  const b = q.add('b', {}, { ok: { dollars: 3.2 } })
  f.price.b = 4.1
  await look(q)
  check('a price that went up since the OK asks again', f.started.length === 0 && q.find(b.id).status === 'needs_ok' && /4\.10/.test(q.find(b.id).note))
  q.approve(b.id, 4.1)
  const q2 = new TrainQueue({ dir: qdir, trainings: f, session: 's2' })
  const e = q2.view().items[0]
  check('after a restart a paid run waits for a new OK', e.status === 'needs_ok' && e.ok === null && /restarted/.test(e.note))
  await look(q2)
  check('and nothing starts', f.started.length === 0)
}
{
  // pause, something else training, a deleted training, a start that fails
  const f = fakeTrainings()
  const q = new TrainQueue({ dir: path.join(tmp, 'q3'), trainings: f, session: 's1' })
  q.add('a')
  q.pause(true)
  await look(q)
  check('paused: nothing starts', f.started.length === 0)
  q.pause(false)
  f.recs.c.train = { state: 'training' } // started by hand, not from the queue
  await look(q)
  check('waits while another training runs', f.started.length === 0)
  f.recs.c.train = { state: 'done' }
  f.startTraining = async () => {
    throw new Error('The set is too small to learn a style.')
  }
  await look(q)
  check('a start that fails is marked failed with its reason', q.view().items[0].status === 'failed' && /too small/.test(q.view().items[0].error))
  q.remove(q.view().items[0].id)
  q.add('b', {}, { ok: { dollars: 3.2 } })
  delete f.recs.b
  await look(q)
  check('a deleted training fails its entry instead of starting', q.view().items[0].status === 'failed')
  check('the queue is saved to disk', JSON.parse(fs.readFileSync(path.join(tmp, 'q3', 'queue.json'), 'utf8')).items.length === 1)
}

{
  // an older run's "done" never ends a new entry; one IV Studio closed on before it began isn't started again
  const qdir = path.join(tmp, 'q4')
  const f = fakeTrainings()
  f.recs.a.train = { state: 'done', startedAt: '2026-01-01T00:00:00.000Z' }
  let release
  f.startTraining = (id) => new Promise((r) => (release = () => ((f.recs[id].train = { state: 'training', startedAt: new Date().toISOString() }), r())))
  const q = new TrainQueue({ dir: qdir, trainings: f, session: 's1' })
  q.add('a', { more: 20 })
  q.starting = null
  await q.tick()
  await q.follow(q.view().items[0] && q.state.items[0])
  check('an older run’s done doesn’t end the entry while it starts', q.state.items[0].status === 'running' && q.view().items[0].statusWords === 'Starting…')
  await q.tick()
  check('and nothing else starts meanwhile', q.state.items.filter((e) => e.status === 'running').length === 1)
  const q2 = new TrainQueue({ dir: qdir, trainings: f, session: 's2' })
  check('closed before it began: failed with a reason, not started again', q2.state.items[0].status === 'failed' && /closed before it started/.test(q2.state.items[0].error))
  release()
  await q.starting
  check('once it begins it shows as training', q.view().items[0].statusWords === 'Training')
}

// GitHub #134: Train more on a run trained on this PC, queued with Queue it (which passes only the budget), was
// priced and queued on Modal · H200. The real estimateFor and TrainQueue, with the set's stills stood in.
{
  const real = { keptStills: () => Array.from({ length: 12 }, (_, i) => `s${i}.png`), get: (id) => recs134[id] }
  const recs134 = {
    pc: { id: 'pc', name: 'Theo', kind: 'character', clips: [], train: { state: 'done', where: 'local', gpu: 'local', name: 'theo_pc_1', run: 1, epochs: 40, options: { where: 'local', preset: 'standard', learn: 'look', budget: null } } },
    rp: { id: 'rp', name: 'Tess', kind: 'character', clips: [], train: { state: 'done', where: 'runpod', gpu: 'NVIDIA A100 80GB PCIe', name: 'tess_rp_1', run: 1, epochs: 40, options: { where: 'runpod', preset: 'standard', learn: 'look', budget: 5 } } }
  }
  const est = (id, options, gpu = 'H200') => Trainings.prototype.estimateFor.call(real, recs134[id], { gpu, more: 20, options })
  const a = est('pc', { budget: null })
  check('#134 Train more on a PC-trained run stays on this PC (Queue it passes only the budget)', a.options.where === 'local' && a.gpu !== 'H200', JSON.stringify({ where: a.options.where, gpu: a.gpu }))
  check('#134 it is free', !(a.dollars > 0), String(a.dollars))
  const b = est('rp', { budget: 8 }, 'H200')
  check('#134 a RunPod run stays on RunPod, on its own card, with the new budget', b.options.where === 'runpod' && b.gpu === 'NVIDIA A100 80GB PCIe' && b.options.budget === 8, JSON.stringify({ where: b.options.where, gpu: b.gpu, budget: b.options.budget }))
  check('#134 no budget given keeps the run\'s own', est('rp', {}).options.budget === 5)
  const first = Trainings.prototype.estimateFor.call(real, { ...recs134.pc, train: null }, { gpu: 'H200', options: { where: 'modal', preset: 'standard', learn: 'look' } })
  check('#134 a first run still goes where it is asked', first.options.where === 'modal' && first.gpu === 'H200')
  const fq = { get: (id) => recs134[id], estimateFor: (t, run) => Trainings.prototype.estimateFor.call(real, t, run), list: () => [], runs: new Map(), localRunning: () => false, startTraining: async () => {}, checkTraining: async () => {} }
  const q = new TrainQueue({ dir: path.join(tmp, 'q134'), trainings: fq, session: 's1' })
  const e = q.add('pc', { gpu: 'H200', more: 20, options: { budget: null } })
  check('#134 Queue it lines it up on this PC, free, with no OK needed', e.where === 'local' && e.paid === false && e.status === 'waiting', JSON.stringify({ where: e.where, gpu: e.gpu, paid: e.paid, status: e.status }))
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
