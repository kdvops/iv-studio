// The queue: many runs lined up at once, each on its own model and provider, started as their lanes have room, each
// landing in its own project like a run from Create (plan: docs/iv-studio-multi-queue/plan.md in the IVAI
// workspace). Items are kept on disk (queue/<id>.json), so closing the app loses nothing.
//
// Lanes, and how much each runs at once (phase 0 findings, 2026-11-29):
//   comfyui   the ComfyUI IV Studio is connected to (this PC, or the person's own cloud). It runs one prompt at a time,
//             and Comfy-credit runs (MAGI-2, Seedance on partner nodes) go through it too, so they wait behind H3.
//             The queue keeps one run there at a time and holds the rest, so a paid one is priced again only when it
//             is its turn. A Comfy-credit run may not have more takes than the account's partner-node limit.
//   hf-plan   Higgsfield's CLI on the person's plan: takes at once by plan (Ultra 8 videos); Higgsfield queues more.
//   hf-key    a Higgsfield API key: one take at a time until its limit is known.
//
// Money:
// - A paid item starts only with its own OK (item.spend), the same shape Create's confirm gives one run:
//   { approvedUsd } for Comfy credits or a Higgsfield key, { approvedCredits } for the Higgsfield plan. The queue never
//   makes or widens one; okFor() turns an item's own quoted price into it for the window's confirm. The engines check
//   it again at the price of the moment, as for any run.
// - Nothing is sent twice. An item is written 'sending' before the call. A failure that may have started the work
//   (err.sendState 'maybe', set by comfy.js, higgsfield.js and higgsfieldcli.js), or the app stopping mid-call, makes
//   it 'unsure': check the account, never sent again. Any other failure is 'failed'. Try again is a new item with a
//   new OK.
// - A price that went up since the OK ('spend_not_approved', 'needs_confirm': nothing was sent) puts that item back
//   to 'needs_ok'; the others carry on.
// - After a restart, paid items not yet sent wait for a new OK (keepOk: false, the plan's default for question 2).
// - IV Cloud out of credits, the account on hold or IV Cloud taking no renders (IV Cloud plan Task S5): nothing was
//   started, so that item and everything behind it stay waiting, and the lane holds with IV Cloud's sentence until
//   resume(lane), the same as a provider that signed out.
//
// Statuses: needs_ok · waiting · sending · sent · done · failed · unsure
//
// Finals (GitHub #86, the overnight list): items with list 'finals' wait for tonight's start time or Start now, then
// go one at a time and only while ComfyUI has nothing else to do (idle()), after the queue's own runs, so drafts made
// while they run go first. kind 'finish' finishes a picked take (finish(input), Studio.finishCandidate); kind
// 'previews' (the default) is a run (start). A free final on this PC that ComfyUI lost in a crash is sent again once,
// as it was; nothing paid is ever sent again. The schedule and tonight's run live in finals.state beside the items.
import fs from 'node:fs'
import path from 'node:path'
import { runUnattended } from './unattended.js'
import { MAX_OPEN, OPEN, IN_FLIGHT, LANES, DEFAULT_LIMITS, takesOf, isOnline, laneOf, spendFits, FINALS_DEFAULT, finalsSettings, finalsDue, finalsSummary, isFinal } from './queuemath.js'
export { MAX_OPEN, OPEN, IN_FLIGHT, LANES, PLAN_VIDEOS, planLimit, DEFAULT_LIMITS, takesOf, isOnline, laneOf, spendFits, okFor, confirmTotals } from './queuemath.js'
// codes an engine throws before anything is sent: the price wasn't agreed, or a provider isn't set up
const PRICE_CODES = ['spend_not_approved', 'needs_confirm']
const SETUP_CODES = ['no_cli', 'signed_out', 'no_workspace', 'no_key', 'insufficient_credits', 'account_suspended', 'jobs_paused', 'sign_in_required', 'ivcloud_budget']

export class Queue {
  // start(input) -> the job a run makes (Studio.generatePreviews); refresh(jobId) -> that job now (Studio.refreshJob).
  // limits() -> { comfyui, 'hf-plan', 'hf-key', comfyTakes } over DEFAULT_LIMITS. ready(lane) -> null, or why that
  // lane can't start anything now (ComfyUI not running, signed out...). onChange(list) after every change.
  // finish(input) -> the job a finish makes (Studio.finishCandidate), for Finals. idle() -> true while ComfyUI has
  // nothing running or waiting (Finals wait otherwise). onFinalsDone(summary) once tonight's run has nothing left.
  constructor({ dir, start, finish = null, refresh, limits = () => ({}), ready = () => null, idle = () => true, onChange = null, onFinalsDone = null, keepOk = false, clock = () => new Date() }) {
    Object.assign(this, { dir, start, finish, refresh, limits, ready, idle, onChange, onFinalsDone, keepOk, clock })
    this.held = {} // lane -> why a provider stopped it (signed out...), until resume(lane)
    this.ticking = null
    fs.mkdirSync(dir, { recursive: true })
    this.recover()
  }

  file = (id) => path.join(this.dir, `${id}.json`)
  now = () => this.clock().toISOString()

  save(item, { quiet = false } = {}) {
    fs.writeFileSync(`${this.file(item.id)}.tmp`, JSON.stringify(item, null, 1))
    fs.renameSync(`${this.file(item.id)}.tmp`, this.file(item.id))
    if (!quiet) this.changed()
    return item
  }
  changed() {
    try {
      this.onChange?.(this.list())
    } catch {}
  }

  list() {
    let names = []
    try {
      names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json'))
    } catch {}
    return names
      .map((n) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'))
        } catch {
          return null
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.order - b.order)
  }
  get(id) {
    if (!/^q[a-z0-9]+$/i.test(String(id || ''))) throw new Error('No such queue item.')
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8'))
    } catch {
      throw new Error('No such queue item.')
    }
  }
  open = () => this.list().filter((i) => OPEN.includes(i.status))
  // busy: the PC stays awake. A final waiting counts only while Finals have a time set or are running.
  busy = () => {
    const f = this.finals()
    return this.open().some((i) => i.status !== 'needs_ok' && (!isFinal(i) || IN_FLIGHT.includes(i.status) || f.on || !!f.run))
  }

  // ---------- Finals: the schedule and tonight's run ----------
  finalsFile = () => path.join(this.dir, 'finals.state')
  // { on, at, run: { startedAt, by, paused } | null, lastFired, lastRun: { at, finished, failed, text } | null }
  finals() {
    try {
      const s = JSON.parse(fs.readFileSync(this.finalsFile(), 'utf8'))
      return { ...FINALS_DEFAULT, run: null, lastFired: null, lastRun: null, ...s, ...finalsSettings(s) }
    } catch {
      return { ...FINALS_DEFAULT, run: null, lastFired: null, lastRun: null }
    }
  }
  saveFinals(patch, { quiet = false } = {}) {
    const next = { ...this.finals(), ...patch }
    fs.writeFileSync(`${this.finalsFile()}.tmp`, JSON.stringify(next, null, 1))
    fs.renameSync(`${this.finalsFile()}.tmp`, this.finalsFile())
    if (!quiet) this.changed()
    return next
  }
  // The start time ({ on, at: 'HH:MM' }), from the tray
  setFinals(s = {}) {
    return this.saveFinals(finalsSettings({ ...this.finals(), ...s }))
  }
  // Start now (by 'now') or the start time (by 'time'): Finals run until none is left waiting
  startFinals(by = 'now') {
    if (!this.list().some((i) => isFinal(i) && i.status === 'waiting')) throw new Error('No finals are waiting.')
    return this.saveFinals({ run: { startedAt: this.now(), by, paused: false } })
  }
  // Pause: nothing more is sent (the one rendering finishes). Start now carries on.
  pauseFinals() {
    const f = this.finals()
    return f.run ? this.saveFinals({ run: { ...f.run, paused: true } }) : f
  }
  finalsRunning = () => {
    const r = this.finals().run
    return !!r && !r.paused
  }
  // The start time fires once per night; tonight's run ends when no final is waiting or going (one waiting for an OK
  // can't run unattended, so it doesn't keep the run open).
  finalsClock() {
    const f = this.finals()
    const finals = this.list().filter(isFinal)
    if (!f.run) {
      const due = finalsDue(f, this.clock())
      if (due && finals.some((i) => i.status === 'waiting')) this.saveFinals({ run: { startedAt: this.now(), by: 'time', paused: false }, lastFired: due.toISOString() })
      else if (due) this.saveFinals({ lastFired: due.toISOString() }, { quiet: true })
      return
    }
    if (f.run.paused) return
    if (finals.some((i) => ['waiting', 'sending', 'sent'].includes(i.status))) return
    const sum = finalsSummary(finals, f.run.startedAt)
    this.saveFinals({ run: null, lastRun: { at: this.now(), ...sum } })
    try {
      this.onFinalsDone?.(sum)
    } catch {}
  }

  // After a restart: a call that was going out may have started (unsure); a paid item's OK is asked for again.
  recover() {
    for (const it of this.list()) {
      if (it.status === 'sending') this.save({ ...it, status: 'unsure', error: 'IV Studio stopped while sending this, so it may have started. Check your provider’s account before trying again.' }, { quiet: true })
      else if (it.status === 'waiting' && it.paid && !this.keepOk) this.save({ ...it, status: 'needs_ok', spend: null, note: 'IV Studio was restarted: confirm the price again.' }, { quiet: true })
    }
  }

  // input: Create's form for one run (engine, payer, prompt, previews, projectId or projectName...), without its OK.
  // price: the quote it had when added ({ paid, max, credits, label, unknown }). spend: its OK, if already agreed.
  // list: 'now' (the queue) or 'finals' (tonight). kind: 'previews' (a run) or 'finish' (input: { jobId, candidate, ...
  // the Finish panel's settings }, always on ComfyUI; paid only as a Seedance 1080p finish, way 'seedance').
  add(input, { price = null, spend = null, label = null, list = 'now', kind = 'previews' } = {}) {
    if (!input || typeof input !== 'object') throw new Error('Nothing to queue.')
    if (!['now', 'finals'].includes(list) || !['previews', 'finish'].includes(kind)) throw new Error('Nothing to queue.')
    const finals = list === 'finals'
    if (this.open().filter((i) => isFinal(i) === finals).length >= MAX_OPEN) throw new Error(finals ? `Finals hold ${MAX_OPEN} at most. Let some run first.` : `The queue holds ${MAX_OPEN} runs at most. Let some finish first.`)
    const { spend: _ignored, ...clean } = input
    if (kind === 'finish') {
      if (!clean.jobId) throw new Error('Pick a take to finish first.')
      const same = this.open().find((i) => i.kind === 'finish' && i.input.jobId === clean.jobId && Number(i.input.candidate || 1) === Number(clean.candidate || 1))
      if (same) throw new Error(isFinal(same) ? 'That take is in Finals already.' : 'That take is in the queue already.')
    }
    const lane = kind === 'finish' ? 'comfyui' : laneOf(clean)
    const paid = kind === 'finish' ? clean.way === 'seedance' || !!price?.paid : isOnline(clean) || !!price?.paid
    const takes = kind === 'finish' ? 1 : takesOf(clean)
    const lim = { ...DEFAULT_LIMITS, ...this.limits() }
    if (price?.unknown?.length) throw new Error(`${price.unknown.join(', ')} shows no price, so this run can’t wait in the queue. Start it with Make, which asks about that first.`)
    if (kind === 'previews' && lane === 'comfyui' && isOnline(clean) && takes > lim.comfyTakes)
      throw new Error(`This run has ${takes} takes, more than your Comfy account runs at once (${lim.comfyTakes}). Make fewer takes, or raise the limit in Settings → Providers.`)
    const at = this.clock()
    // after everything already queued, even when added within the same millisecond
    const last = this.list().reduce((m, i) => Math.max(m, i.order), 0)
    const item = {
      id: `q${at.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      order: Math.max(at.getTime(), last + 1),
      label: String(label || clean.prompt || 'Queued run').replace(/\s+/g, ' ').trim().slice(0, 120),
      list,
      kind,
      input: clean,
      lane,
      paid,
      takes,
      price: price ? { paid: !!price.paid, max: price.max ?? null, credits: price.credits ?? null, label: price.label || null, unknown: price.unknown || [] } : null,
      spend: null,
      status: paid ? 'needs_ok' : 'waiting',
      jobId: null,
      projectId: clean.projectId || null,
      error: null,
      note: null,
      createdAt: at.toISOString()
    }
    if (paid && spend) Object.assign(item, this.okOrThrow(item, spend))
    return this.save(item)
  }

  okOrThrow(item, spend) {
    if (!spendFits(item.lane, spend)) throw new Error(item.lane === 'hf-plan' ? 'A Higgsfield plan run is agreed in credits.' : 'This run is agreed in dollars.')
    return { spend: { ...spend }, status: 'waiting', okAt: this.now(), note: null, error: null }
  }

  // The window's OK for one item (from okFor and the combined confirm). Only before it is sent.
  approve(id, spend) {
    const it = this.get(id)
    if (!it.paid) return it
    if (!['needs_ok', 'waiting'].includes(it.status)) throw new Error('That run has already gone.')
    return this.save({ ...it, ...this.okOrThrow(it, spend) })
  }

  // Off the list. A run already sent stays until it finishes (Stop it from the render tray).
  remove(id) {
    const it = this.get(id)
    if (IN_FLIGHT.includes(it.status)) throw new Error('That run has started: stop it from the render tray instead.')
    fs.rmSync(this.file(id), { force: true })
    this.changed()
  }

  // A final that didn't run, back on the list by the person's hand (Try again in the tray): free ones wait for the
  // next run, paid ones wait for a new OK. Sending it again by hand also allows one more resend after a crash.
  again(id) {
    const it = this.get(id)
    if (!isFinal(it)) throw new Error('Only a final can go again from here.')
    if (it.status !== 'failed') throw new Error('Only a final that didn’t run can go again.')
    const back = { status: it.paid ? 'needs_ok' : 'waiting', spend: null, okAt: null, jobId: null, sentAt: null, doneAt: null, error: null, resent: null, note: null }
    return this.save({ ...it, ...back })
  }

  // Up (-1) or down (+1) among the items still waiting in its lane.
  move(id, by) {
    const it = this.get(id)
    const peers = this.list().filter((x) => x.lane === it.lane && isFinal(x) === isFinal(it) && ['needs_ok', 'waiting'].includes(x.status))
    const i = peers.findIndex((x) => x.id === id)
    const j = i + Math.sign(by)
    if (i < 0 || j < 0 || j >= peers.length) return it
    const other = peers[j]
    this.save({ ...other, order: it.order }, { quiet: true })
    return this.save({ ...it, order: other.order })
  }

  // A provider is set up again (signed in, key added): its lane may start things again.
  resume(lane) {
    delete this.held[lane]
    this.changed()
  }

  // What each lane is doing: { lane: { inFlight, limit, waiting, held } }
  lanes() {
    const lim = { ...DEFAULT_LIMITS, ...this.limits() }
    const items = this.list()
    const out = {}
    for (const lane of Object.keys(LANES)) {
      const mine = items.filter((i) => i.lane === lane)
      out[lane] = { inFlight: this.used(mine), limit: lim[lane], waiting: mine.filter((i) => i.status === 'waiting' && !isFinal(i)).length, held: this.held[lane] || this.ready(lane) || null }
    }
    return out
  }
  used(items) {
    return items.filter((i) => IN_FLIGHT.includes(i.status)).reduce((n, i) => n + (LANES[i.lane].unit === 'takes' ? i.takes : 1), 0)
  }

  // Starts what fits, lane by lane, in order. Returns the ids it started. One tick at a time.
  tick() {
    this.ticking ||= this.run().finally(() => (this.ticking = null))
    return this.ticking
  }
  async run() {
    const started = []
    const lim = { ...DEFAULT_LIMITS, ...this.limits() }
    this.finalsClock()
    const tonight = this.finalsRunning()
    for (const lane of Object.keys(LANES)) {
      if (this.held[lane] || this.ready(lane)) continue
      let inFlight = this.used(this.list().filter((i) => i.lane === lane))
      // the queue's own runs first, then Finals (only while tonight's run is on)
      const waiting = this.list().filter((i) => i.lane === lane && i.status === 'waiting')
      for (const it of [...waiting.filter((i) => !isFinal(i)), ...(tonight ? waiting.filter(isFinal) : [])]) {
        const need = LANES[lane].unit === 'takes' ? it.takes : 1
        // in order: one too big for the room left waits, and so does everything behind it (alone it may go)
        if (inFlight > 0 && inFlight + need > lim[lane]) break
        // a final on ComfyUI goes only into an empty ComfyUI: anything else there (a draft, anyone's work) goes first
        if (isFinal(it) && lane === 'comfyui' && (inFlight > 0 || !(await this.idle()))) break
        const r = await this.send(it)
        if (r === 'held') break
        if (r === 'sent') (inFlight += need), started.push(it.id)
      }
    }
    return started
  }

  async send(item) {
    if (item.paid && !spendFits(item.lane, item.spend)) {
      this.save({ ...item, status: 'needs_ok', spend: null })
      return 'needs_ok'
    }
    let it = this.save({ ...item, status: 'sending', sentAt: this.now() })
    try {
      const go = () => (it.kind === 'finish' ? this.finish : this.start)({ ...it.input, ...(it.paid ? { spend: it.spend } : {}) })
      // tonight's Finals run with nobody watching: IV Cloud then goes only inside the spending limit (unattended.js)
      const job = await (isFinal(it) ? runUnattended('finals', go) : go())
      this.save({ ...it, status: 'sent', jobId: job.id, projectId: job.projectId || it.projectId, error: null })
      return 'sent'
    } catch (err) {
      const message = String(err?.message || err).slice(0, 600)
      if (err?.sendState === 'maybe') {
        this.save({ ...it, status: 'unsure', error: `${message} It may have started anyway: check your provider’s account before trying again.` })
        return 'unsure'
      }
      if (PRICE_CODES.includes(err?.code)) {
        this.save({ ...it, status: 'needs_ok', spend: null, error: message })
        return 'needs_ok'
      }
      if (SETUP_CODES.includes(err?.code)) {
        this.held[it.lane] = message
        this.save({ ...it, status: 'waiting', sentAt: null, error: message })
        return 'held'
      }
      this.save({ ...it, status: 'failed', error: message, doneAt: this.now() })
      return 'failed'
    }
  }

  // Asks after every sent run; a finished one is done or failed (never sent again).
  async refreshAll() {
    for (const it of this.list().filter((i) => i.status === 'sent')) {
      let job
      try {
        job = await this.refresh(it.jobId)
      } catch (err) {
        if (/^No job |no such|not found|deleted/i.test(err?.message || '')) this.save({ ...it, status: 'failed', error: 'Its run was deleted.', doneAt: this.now() })
        continue
      }
      if (job?.status === 'error' && job.lost && this.resendable(it, job)) {
        this.save({ ...it, status: 'waiting', jobId: null, sentAt: null, resent: { at: this.now(), jobId: it.jobId }, note: 'ComfyUI lost it (most likely a crash), so it goes again once, exactly as it was.' })
        continue
      }
      if (job?.status === 'success') this.save({ ...it, status: 'done', charged: job.plan?.cost || null, note: job.note || (it.resent ? null : it.note) || null, doneAt: this.now() })
      else if (['error', 'cancelled'].includes(job?.status)) this.save({ ...it, status: 'failed', error: job.error || (job.status === 'cancelled' ? 'Stopped.' : 'It didn’t render.'), charged: job.plan?.cost || null, note: it.resent && job.lost ? 'ComfyUI lost it again after it was sent again once, so it waits for you: press Try again in the morning.' : it.note || null, doneAt: this.now() })
    }
  }

  // A final ComfyUI lost goes again once by itself, as it was (Matthew, 2026-12-08): only Finals, only free, only on
  // this PC, only lost (a real error such as running out of memory waits for the morning), and only once.
  resendable(it, job) {
    return isFinal(it) && !it.paid && !it.resent && it.lane === 'comfyui' && (job.where || 'local') === 'local' && !['magi2', 'seedance'].includes(job.plan?.engine)
  }
}
