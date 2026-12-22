// The training queue (GitHub #86): more than one LoRA training lined up, run one after another, the way Finals runs
// renders (finals.js, queue.js). Each entry is one training's Start (or Train more) with its recipe and where it
// trains; the queue starts the next when nothing else is training, here or in the cloud.
// Money: a paid entry (RunPod or Modal) shows its price and gets its own OK when it is added (the window's confirm,
// the same one Start training shows). The queue never makes or widens an OK:
// - it starts a paid entry only with an OK given since IV Studio started (this session), for at least the price it
//   has when it starts; a set that grew, or a dearer GPU, puts it back to waiting for an OK;
// - after a restart every paid entry not yet started waits for a new OK;
// - nothing that started is ever started again for you: a failed or stopped run stays in the list with its reason.
// Each run starts its own GPU in the cloud (the RunPod volume and Modal storage keep the H3 files, so a later run skips
// that download); the queue doesn't hand one pod from run to run.
// Statuses: needs_ok · waiting · running · done · failed · stopped
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const TRAIN_RUNNING = ['preparing', 'models', 'uploading', 'training']
const OPEN = ['needs_ok', 'waiting', 'running']
const CENTS = 0.005 // a price within half a cent of the OK is the OK

const now = () => new Date().toISOString()
const money = (n) => `$${(Math.round(Number(n) * 100) / 100).toFixed(2)}`

// The words for an entry's status in the list
export function queueStatusWords(e) {
  switch (e.status) {
    case 'needs_ok':
      return e.note ? `Needs your OK: ${e.note}` : 'Waiting for your OK'
    case 'waiting':
      return 'Waiting its turn'
    case 'running':
      return e.started ? 'Training' : 'Starting…'
    case 'done':
      return 'Done'
    case 'stopped':
      return 'Stopped'
    default:
      return e.error ? `Didn’t finish: ${e.error}` : 'Didn’t finish'
  }
}
// Its price in words: "Free" on this PC, "about $3.40" in the cloud (and the cap, when there is one)
export function queuePriceWords(e) {
  if (!e.paid) return 'Free'
  const cap = e.options?.budget
  return `about ${money(e.price?.dollars || 0)}${cap && e.price?.dollars > cap ? `, capped at ${money(cap)}` : ''}`
}

export class TrainQueue {
  // trainings: the Trainings service (get, estimateFor, startTraining, checkTraining, list, runs, localRunning).
  // session: who gave an OK; a new one each time IV Studio starts. clock: for tests.
  constructor({ dir, trainings, onChange = () => {}, session = randomUUID(), clock = () => new Date(), checkEveryMs = 60000 }) {
    this.file = path.join(dir, 'queue.json')
    Object.assign(this, { trainings, onChange, session, clock, checkEveryMs })
    this.state = this.read()
    this.ticking = false
    this.checkedAt = 0
    this.pending = null // the entry whose startTraining hasn't answered yet
    // after a restart: a paid entry's OK was for the last session, so it is asked for again; one IV Studio closed on
    // before its training began is not started again for you
    let changed = false
    for (const e of this.state.items) {
      if (e.status === 'running' && !this.began(e)) {
        Object.assign(e, { status: 'failed', error: 'IV Studio closed before it started. Add it again to run it.', doneAt: now() })
        changed = true
      }
    }
    for (const e of this.state.items)
      if (e.paid && ['waiting', 'needs_ok'].includes(e.status) && e.ok?.session !== this.session) {
        Object.assign(e, { status: 'needs_ok', ok: null, note: e.status === 'waiting' ? 'IV Studio was restarted: confirm the price again.' : e.note })
        changed = true
      }
    if (changed) this.save()
  }
  read() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return { paused: !!s.paused, items: Array.isArray(s.items) ? s.items : [] }
    } catch {
      return { paused: false, items: [] }
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.state, null, 1))
    fs.renameSync(`${this.file}.tmp`, this.file)
    this.onChange(this.view())
  }
  view() {
    return { paused: this.state.paused, items: this.state.items.map((e) => ({ ...e, statusWords: queueStatusWords(e), priceWords: queuePriceWords(e) })) }
  }
  find(id) {
    const e = this.state.items.find((x) => x.id === id)
    if (!e) throw new Error('That training isn’t in the queue any more.')
    return e
  }
  // What the run would cost now, from its training's set and recipe as they are
  quote(trainingId, { gpu, epochs, options, more } = {}) {
    const t = this.trainings.get(trainingId)
    const est = this.trainings.estimateFor(t, { gpu, epochs, options, more })
    return { t, est, paid: est.where !== 'local' }
  }

  // Adds one training's run. ok: { dollars } the price the person just OK'd in the window's confirm (paid runs only);
  // without it, or below the price now, a paid run waits for its OK.
  add(trainingId, run = {}, { ok = null } = {}) {
    if (this.state.items.some((e) => e.trainingId === trainingId && OPEN.includes(e.status))) throw new Error('That training is in the queue already.')
    const { t, est, paid } = this.quote(trainingId, run)
    if (!run.more && est.items != null && est.items < 1) throw new Error('Add some pictures to the set first.')
    const okFits = paid && ok && Number(ok.dollars) + CENTS >= est.dollars
    const e = {
      id: randomUUID().slice(0, 8),
      trainingId,
      name: t.name,
      kind: t.kind || 'character',
      run: { gpu: run.gpu || est.gpu, epochs: run.epochs || null, options: { ...(run.options || {}) }, more: run.more || null },
      where: est.where,
      gpu: est.gpu,
      options: est.options,
      paid,
      price: { dollars: est.dollars, minutes: est.minutes, steps: est.steps },
      status: !paid || okFits ? 'waiting' : 'needs_ok',
      ok: okFits ? { dollars: Number(ok.dollars), at: now(), session: this.session } : null,
      note: paid && ok && !okFits ? `the price is now ${money(est.dollars)}` : null,
      addedAt: now(),
      startedAt: null,
      doneAt: null,
      error: null
    }
    this.state.items.push(e)
    this.save()
    return e
  }
  // The window's OK for one paid entry, from its confirm with the price shown. Only before it starts.
  approve(id, dollars) {
    const e = this.find(id)
    if (!['needs_ok', 'waiting'].includes(e.status)) throw new Error('That training has already started.')
    const { est } = this.quote(e.trainingId, e.run)
    e.price = { dollars: est.dollars, minutes: est.minutes, steps: est.steps }
    if (!e.paid) return this.update(e, { status: 'waiting', note: null })
    if (!(Number(dollars) + CENTS >= est.dollars)) return this.update(e, { status: 'needs_ok', ok: null, note: `the price is now ${money(est.dollars)}` })
    return this.update(e, { status: 'waiting', ok: { dollars: Number(dollars), at: now(), session: this.session }, note: null })
  }
  update(e, patch) {
    Object.assign(e, patch)
    this.save()
    return e
  }
  // Up (-1) or down (+1) among the entries that haven't started
  move(id, dir) {
    const items = this.state.items
    const i = items.findIndex((x) => x.id === id)
    if (i < 0) throw new Error('That training isn’t in the queue any more.')
    const movable = (x) => ['needs_ok', 'waiting'].includes(x.status)
    if (!movable(items[i])) throw new Error('That training has already started.')
    let j = i + (dir < 0 ? -1 : 1)
    while (j >= 0 && j < items.length && !movable(items[j])) j += dir < 0 ? -1 : 1
    if (j < 0 || j >= items.length) return this.view()
    ;[items[i], items[j]] = [items[j], items[i]]
    this.save()
    return this.view()
  }
  // Takes an entry off the list. One that is training keeps training: stop it from its own page.
  remove(id) {
    const e = this.find(id)
    if (e.status === 'running') throw new Error('That one is training now. Stop it from its own page first.')
    this.state.items = this.state.items.filter((x) => x.id !== id)
    this.save()
    return this.view()
  }
  // Finished entries off the list
  clearDone() {
    this.state.items = this.state.items.filter((x) => OPEN.includes(x.status))
    this.save()
    return this.view()
  }
  pause(paused = true) {
    this.state.paused = !!paused
    this.save()
    return this.view()
  }

  // Anything training now, here or in the cloud (a run IV Studio started before a restart included)
  busy() {
    if (this.pending || this.state.items.some((x) => x.status === 'running')) return true
    const tr = this.trainings
    if (tr.runs?.size || tr.localRunning?.()) return true
    return tr.list().some((t) => TRAIN_RUNNING.includes(t.state))
  }

  // One look: follow the running entry to its end, then start the next waiting one when nothing else trains.
  async tick() {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const e of this.state.items.filter((x) => x.status === 'running')) await this.follow(e)
      if (this.state.paused || this.busy()) return
      const next = this.state.items.find((x) => x.status === 'waiting')
      if (next) this.starting = this.start(next) // not waited for here (tests wait on this.starting)
    } finally {
      this.ticking = false
    }
  }
  // A running entry: its training's state says how it ended. Now and then the training is checked (its log read
  // again), the way its page does, so a run that ended while IV Studio was closed is seen.
  // Whether the entry's training began (its run's start time is the entry's or later), so an older run's "done"
  // never ends the entry.
  began(e) {
    try {
      const t = this.trainings.get(e.trainingId).train
      return !!(t?.startedAt && e.startedAt && t.startedAt >= e.startedAt)
    } catch {
      return false
    }
  }
  async follow(e) {
    let t
    try {
      t = this.trainings.get(e.trainingId)
    } catch {
      return this.update(e, { status: 'failed', error: 'Its training was deleted.', doneAt: now() })
    }
    if (!this.began(e)) return // still starting
    if (!e.started) this.update(e, { started: true })
    const st = t.train?.state
    if (TRAIN_RUNNING.includes(st) && this.clock().getTime() - this.checkedAt > this.checkEveryMs) {
      this.checkedAt = this.clock().getTime()
      await this.trainings.checkTraining?.(e.trainingId).catch(() => {})
      t = this.trainings.get(e.trainingId)
    }
    const end = t.train?.state
    if (end === 'done') this.update(e, { status: 'done', doneAt: now(), error: null })
    else if (end === 'failed') this.update(e, { status: 'failed', doneAt: now(), error: t.train.error || null })
    else if (end === 'stopped') this.update(e, { status: 'stopped', doneAt: now() })
  }
  async start(e) {
    // the price as it is now; a paid run needs this session's OK for at least that
    let quote
    try {
      quote = this.quote(e.trainingId, e.run)
    } catch (err) {
      return this.update(e, { status: 'failed', error: err.message, doneAt: now() })
    }
    const { est } = quote
    e.price = { dollars: est.dollars, minutes: est.minutes, steps: est.steps }
    if (e.paid !== quote.paid) e.paid = quote.paid
    if (e.paid) {
      if (e.ok?.session !== this.session) return this.update(e, { status: 'needs_ok', ok: null, note: 'IV Studio was restarted: confirm the price again.' })
      if (!(Number(e.ok.dollars) + CENTS >= est.dollars)) return this.update(e, { status: 'needs_ok', ok: null, note: `the price went up to ${money(est.dollars)}` })
    }
    // Started, not waited for: a cloud start (a pod, the uploads) takes minutes, and the queue follows the training's
    // own state from here.
    this.update(e, { status: 'running', started: false, startedAt: now(), note: null })
    this.pending = e.id
    const run = { gpu: e.run.gpu, epochs: e.run.epochs || undefined, options: e.run.options, more: e.run.more || undefined }
    return Promise.resolve()
      .then(() => this.trainings.startTraining(e.trainingId, run))
      .then(
        () => this.follow(e),
        (err) => this.update(e, { status: 'failed', error: String(err.message || err).split('\n')[0], doneAt: now() })
      )
      .finally(() => {
        if (this.pending === e.id) this.pending = null
      })
  }
}
