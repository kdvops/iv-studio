// IV Cloud in the main process (plan Task S2): which address the app talks to, signing this PC in with a code the
// person approves on infinitevariance.ai (device sign-in), signing it out, what the window may see of it, and the
// rule that IV Cloud is used only when signed in. No Electron here, so test/ivcloud-main.mjs runs it with stand-ins;
// src/main/index.js passes in seal/unseal, the settings and the browser.
import fs from 'node:fs'
import path from 'node:path'
import { IVCLOUD_API, IvCloudApi } from '../service/ivcloud.js'
import { estimate, samples, shapeOf } from '../service/timing.js'
import { isThisPc } from '../service/localonly.js'

// A test copy never reaches the real IV Cloud: only an address given to it (IV_CLOUD_API_URL, a local stand-in),
// else one where nothing listens.
export const DEAD_IVCLOUD = 'http://127.0.0.1:9/functions/v1/iv-cloud-api/v1'
export function ivCloudBase({ testCopy = false, env = process.env } = {}) {
  return testCopy ? env.IV_CLOUD_API_URL || DEAD_IVCLOUD : IVCLOUD_API
}

// Renders go to IV Cloud: the cloud is picked and IV Cloud is its provider
export const onIvCloud = (s) => s?.target === 'cloud' && s?.cloudProvider === 'ivcloud'

// The cloud:use rule: IV Cloud only with a sign-in
export function checkIvCloudUse(s, target, unseal) {
  if (target === 'cloud' && s?.cloudProvider === 'ivcloud' && !unseal(s.ivCloudToken)) throw new Error('Sign in to IV Cloud first.')
}

// iv-studio://ivcloud/... links (the sign-in page's "back to IV Studio" button) only bring the window forward; they
// are never IV Workspace handoffs.
export const isIvCloudLink = (a) => typeof a === 'string' && /^iv-studio:\/\/ivcloud(\/|$|\?)/i.test(a)
export const withoutIvCloudLinks = (args) => (args || []).filter((a) => !isIvCloudLink(a))

// The sign-in page is opened in the browser only when it is IV's own https page (or a stand-in on this PC in a test copy)
function openable(url, testCopy) {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return true
    return testCopy && u.protocol === 'http:' && isThisPc(u)
  } catch {
    return false
  }
}

// Device sign-in: start, show the code and open the page, then ask every few seconds until the person approves it,
// the code runs out, or they cancel. Only one at a time.
//   makeApi(token): an IvCloudApi for the app's IV Cloud address
//   keysSafe(): whether the token can be stored encrypted; keyStoreMissing: the sentence when it can't
//   seal(text): encrypts; save(patch): writes the settings
//   openExternal(url): the browser; onCode({ userCode, verifyUrl, expiresIn }): to the window
export class IvCloudSignIn {
  constructor({ makeApi, keysSafe, keyStoreMissing = 'The token cannot be stored safely on this PC.', seal, save, openExternal, onCode, deviceName = 'IV Studio', testCopy = false, sleep = null, now = Date.now }) {
    Object.assign(this, { makeApi, keysSafe, keyStoreMissing, seal, save, openExternal, onCode, deviceName, testCopy, now })
    this.sleepImpl = sleep
    this.current = null
  }

  get running() {
    return !!this.current
  }

  // the code waiting now, for a window that opens or reloads mid-sign-in
  get code() {
    return this.current?.code || null
  }

  wait(run, ms) {
    if (this.sleepImpl) return this.sleepImpl(ms)
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms)
      run.wake = () => (clearTimeout(t), resolve())
    })
  }

  // -> { email } signed in; { cancelled: true }; { expired: true }
  async start() {
    if (!this.keysSafe()) throw Object.assign(new Error(this.keyStoreMissing), { code: 'KEY_STORE_MISSING' })
    if (this.current) throw new Error('IV Cloud sign-in is already waiting for the browser.')
    const run = { cancelled: false, wake: null, code: null }
    this.current = run
    try {
      const api = this.makeApi(null)
      const d = await api.deviceStart(this.deviceName)
      if (!d?.device_code || !d?.user_code) throw new Error("IV Cloud didn't give a sign-in code. Try again.")
      const expiresIn = Number(d.expires_in) > 0 ? Number(d.expires_in) : 600
      run.code = { userCode: d.user_code, verifyUrl: d.verify_url || null, expiresIn }
      this.onCode?.(run.code)
      if (d.verify_url && openable(d.verify_url, this.testCopy)) await Promise.resolve(this.openExternal?.(d.verify_url)).catch(() => {})
      let interval = Math.max(1, Number(d.interval) || 3) * 1000
      const until = this.now() + expiresIn * 1000
      let misses = 0
      for (;;) {
        await this.wait(run, interval)
        if (run.cancelled) return { cancelled: true }
        if (this.now() > until) return { expired: true }
        let r
        try {
          r = await api.deviceToken(d.device_code)
          misses = 0
        } catch (err) {
          // no answer (the network blinked): keep asking a few times; a real refusal stops here
          if (err.status || ++misses > 5) throw err
          continue
        }
        if (run.cancelled) {
          // approved just as the person cancelled: that token is signed out again, never kept
          if (r?.token) await this.makeApi(r.token).signOut().catch(() => {})
          return { cancelled: true }
        }
        if (r?.expired) return { expired: true }
        if (r?.pending) {
          if (r.slowDown) interval += 5000
          continue
        }
        if (!r?.token) throw new Error("IV Cloud didn't send a sign-in. Try again.")
        const email = r.email || null
        this.save({ ivCloudToken: this.seal(r.token), ivcloud: { email, signedInAt: new Date(this.now()).toISOString() } })
        return { email }
      }
    } finally {
      if (this.current === run) this.current = null
    }
  }

  cancel() {
    const run = this.current
    if (!run) return false
    run.cancelled = true
    run.wake?.()
    return true
  }
}

// Signs this PC out: IV Cloud is told first (the token stops working), then the token and account leave the settings,
// and rendering goes back to This PC if it was on IV Cloud. The settings are cleared even when IV Cloud can't be
// reached (then the PC may still be listed on the account until signed out there).
// -> { revoked, switchedToLocal, note }
export async function ivCloudSignOut({ settings: s, unseal, makeApi, save }) {
  const token = unseal(s?.ivCloudToken)
  let revoked = false
  let note = null
  if (token) {
    try {
      await makeApi(token).signOut()
      revoked = true
    } catch (err) {
      // a token IV Cloud no longer takes is signed out already
      if (err.code === 'sign_in_required') revoked = true
      else note = `IV Cloud couldn't be reached, so this PC may still be listed on your account (${err.message}). It is signed out here.`
    }
  }
  const switchedToLocal = onIvCloud(s)
  save({ ivCloudToken: null, ivcloud: null, ...(switchedToLocal ? { target: 'local' } : {}) })
  return { revoked, switchedToLocal, note }
}

// IV Cloud prices a run from its seconds on an RTX 4090 (pricing.ts there); a 5090 takes about 0.7 of them.
const TIME_ON = { rtx5090: 0.7 }
// Real IV Cloud runs before this person has any of their own: three 5 s takes at 864x480 and 8 steps took 392 s on a
// 4090 (loading the models included), a 2 MP finish of one 210 s (2026-11-24; on a 5090, 294 s and 137 s, 2026-12-21).
// More work takes longer in step; the first part is loading, which doesn't grow.
export function referenceSeconds(shape) {
  if (shape?.kind === 'previews') return Math.round(120 + shape.work * 0.22)
  if (shape?.kind !== 'finish') return null
  const frames = Number(/\|(\d+)f$/.exec(shape.key || '')?.[1])
  const mp = Number.parseFloat(shape.how)
  if (!(frames > 0)) return null
  return Math.round(60 + (mp > 0 ? mp : 2) * frames * 0.6 * (/\+2x/.test(shape.how) ? 1.5 : 1))
}

// This person's finished IV Cloud jobs worth timing from (their own RunPod or Modal GPU says nothing about IV Cloud's),
// in RTX 4090 seconds, from the newest 200 in a data folder's jobs (timing.js samples)
export function readSamples(dir) {
  let jobs = []
  try {
    jobs = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
      .slice(0, 200)
      .map(({ f }) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
        } catch {
          return null
        }
      })
  } catch {}
  return samples(jobs.filter((j) => j?.ivcloudGpu).map((j) => ({ ...j, seconds: j.seconds / (TIME_ON[j.ivcloudGpu] ?? 1) })))
}

// IvCloudComfy's estimator: how long a job should take, from this person's own IV Cloud renders like it (timing.js), or
// from the reference runs above. null for kinds nobody has timed (IV Cloud then holds for its default).
export function ivCloudEstimator(history) {
  return (_graph, { plan } = {}) => {
    const shape = plan?.kind ? shapeOf({ kind: plan.kind, where: 'cloud', plan: plan.plan }) : null
    if (!shape) return null
    return estimate(shape, history() || [])?.seconds ?? referenceSeconds(shape)
  }
}

// An IvCloudApi at the app's address with this token (null: signed out)
export const ivCloudApi = (token, { testCopy = false, env = process.env } = {}) => new IvCloudApi({ base: ivCloudBase({ testCopy, env }), token: token || null })
// The IvCloudApi for a settings object (its token unsealed)
export const ivCloudApiFor = (s, { unseal, testCopy = false, env = process.env } = {}) => ivCloudApi(unseal(s?.ivCloudToken), { testCopy, env })
