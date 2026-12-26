// IV Cloud's one-time pop-up (src/service/cloudnews.js), the price estimate before a person has any IV Cloud renders of
// their own (src/main/ivcloudauth.js), and sending an old upload again (ivcloud.js). Stand-ins only: nothing is sent.
//   node test/cloudnews.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ivCloudEstimator, readSamples, referenceSeconds } from '../src/main/ivcloudauth.js'
import { cloudNewsToShow } from '../src/service/cloudnews.js'
import { IvCloudComfy } from '../src/service/ivcloud.js'
import { readSettings, writeSettings } from '../src/service/paths.js'
import { shapeOf } from '../src/service/timing.js'

let n = 0
const is = (a, b, m) => (assert.deepEqual(a, b, m), n++)
const base = { on: false, seen: null, onboarded: true, incognito: false, betaOpen: true, betaJoined: false, signedIn: false }
const show = (o) => cloudNewsToShow({ ...base, ...o })
is(show({}), 'soon', 'coming, once')
is(show({ seen: 'soon' }), null, 'never twice')
is(show({ onboarded: false }), null, 'not on the welcome wizard’s launch')
is(show({ incognito: true }), null, 'not in Incognito')
is(show({ betaJoined: true }), null, 'on the list already')
is(show({ betaOpen: false }), null, 'no list to join')
is(show({ on: true }), 'open')
is(show({ on: true, seen: 'soon' }), 'open', 'opening is news to someone who saw "coming"')
is(show({ on: true, betaJoined: true, betaOpen: false }), 'open')
is(show({ on: true, seen: 'open' }), null)
is(show({ on: true, signedIn: true }), null, 'signed in already')
is(show({ seen: 'open' }), null, 'never "coming" after "open"')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-cloudnews-'))
is(readSettings(tmp).cloudNews, null)
writeSettings({ cloudNews: 'soon' }, tmp)
is(readSettings(tmp).cloudNews, 'soon', 'kept, so it doesn’t come back')

// the two real runs: a hunt (392 s on a 4090) and its 2 MP finish (210 s)
const hunt = { kind: 'previews', plan: { request: { steps: 8 }, resolved: { width: 864, height: 480, frames: 124, previews: 3, fps: 24 } } }
const finish = { kind: 'finish', plan: { finish: { megapixels: 2 }, resolved: hunt.plan.resolved } }
const near = (a, b) => (assert.ok(Math.abs(a - b) <= b * 0.05, `${a} is near ${b}`), n++)
near(referenceSeconds(shapeOf(hunt)), 392)
near(referenceSeconds(shapeOf(finish)), 210)
is(referenceSeconds(null), null)
const guess = (job, history = []) => ivCloudEstimator(() => history)({}, { plan: { kind: job.kind, plan: job.plan } })
near(guess(hunt), 392)
is(guess({ kind: 'sequence', plan: {} }), null, 'nobody has timed one: IV Cloud’s default hold')

// a person's own runs: only IV Cloud's, a 5090's seconds counted as a 4090's
const jobs = path.join(tmp, 'jobs')
fs.mkdirSync(jobs)
const put = (id, o) => fs.writeFileSync(path.join(jobs, `${id}.json`), JSON.stringify({ id, ...hunt, where: 'cloud', status: 'success', finishedAt: '2026-12-21', ...o }))
put('a', { seconds: 294, ivcloudGpu: 'rtx5090' })
put('b', { seconds: 90 })
const mine = readSamples(jobs)
is(mine.length, 1, 'their own RunPod or Modal GPU isn’t IV Cloud')
near(guess(hunt, mine), 420)

// the GPU goes from IV Cloud's answer into the history entry studio.js keeps
const file = path.join(tmp, 'face.png')
fs.writeFileSync(file, 'x')
const sent = []
const api = { base: 'http://ivc.test', job: async (id) => ({ id, status: 'finished', gpu_class: 'rtx5090', started_at: '2026-12-21T00:00:00Z', finished_at: '2026-12-21T00:04:54Z', outputs: [] }), uploadFile: async (f) => (sent.push(f), { id: `up${sent.length}`, sha256: 'a' }) }
const comfy = new IvCloudComfy(api)
is((await comfy.history('j1')).j1.status.gpu, 'rtx5090')

// uploads: used again as they are, sent again once they may have been cleaned up
const saved = await comfy.upload(file)
const graph = { 1: { class_type: 'LoadImage', inputs: { image: saved } } }
await comfy.freshenUploads(graph)
is([sent.length, comfy.inputsFor(graph)], [1, [{ upload_id: 'up1', path: saved }]])
comfy.uploads.get(saved).at -= 6 * 86400e3
await comfy.freshenUploads(graph)
is([sent.length, comfy.inputsFor(graph)], [2, [{ upload_id: 'up2', path: saved }]], 'five days on: a new upload under the same name')
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`cloudnews: ${n} checks passed`)
