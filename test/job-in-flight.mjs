// A render left "queued" or "running" by a ComfyUI that was restarted or crashed stays that way in its record until
// someone opens it (refreshJob marks it lost then). Old-vs-new on real data found 66 such renders from October and
// November, so Shots put 55 shots under Rendering ("Running now") while nothing ran, and Library delete refused them
// as rendering. jobInFlight: an unfinished render counts for a day, or while ComfyUI is executing it; the record
// itself is left as it is.
//   node test/job-in-flight.mjs
import fs from 'node:fs'
import { jobInFlight, STALE_JOB_MS } from '../src/service/studio.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

const now = Date.parse('2026-12-21T20:00:00Z')
const at = (ms) => new Date(now - ms).toISOString()
const job = (status, age, promptId = 'p1') => ({ status, createdAt: at(age), promptId })

check('a stale record is a day', STALE_JOB_MS === 24 * 3600 * 1000)
check('a render queued a minute ago is in flight', jobInFlight(job('queued', 60e3), now))
check('a render running for 23 hours is in flight', jobInFlight(job('running', 23 * 3600e3), now))
check('a render queued since November is not', !jobInFlight({ status: 'queued', createdAt: '2026-11-25T18:41:26.513Z', promptId: 'x' }, now))
check('a render queued 25 hours ago is not', !jobInFlight(job('queued', 25 * 3600e3), now))
check('an old one ComfyUI is executing right now is', jobInFlight(job('running', 30 * 3600e3, 'live'), now, 'live'))
check('another prompt executing does not make an old one count', !jobInFlight(job('queued', 30 * 3600e3, 'old'), now, 'live'))
for (const s of ['success', 'error', 'cancelled']) check(`a ${s} render is never in flight, even fresh or executing`, !jobInFlight(job(s, 1e3, 'live'), now, 'live'))
check('a record with no time keeps counting (as before)', jobInFlight({ status: 'queued' }, now))
check('a held AMD render made just now counts', jobInFlight({ status: 'queued', amdWaiting: true, createdAt: at(5e3) }, now))
check('no job is not in flight', !jobInFlight(null, now))

// where it is used: the shot list (Shots' Rendering group and the Dashboard read it) and Library delete's guard
const main = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
check('main imports jobInFlight', /import \{ Studio, jobInFlight \} from '\.\.\/service\/studio'/.test(main))
const list = main.slice(main.indexOf("handle('projects:list'"), main.indexOf("handle('sequences:list'"))
check('projects:list marks a shot running only by jobInFlight', /running: jobs\.some\(\(j\) => jobInFlight\(j, Date\.now\(\), studio\.running\)\)/.test(list))
check('projects:list no longer counts every unfinished record', !/running: jobs\.some\(\(j\) => !\['success'/.test(list))
const del = main.slice(main.indexOf("handle('library:delete'"), main.indexOf("handle('library:delete'") + 1500)
check('Library delete only refuses a shot whose render is in flight', /const busy = \(jobs\) => jobs\.some\(\(j\) => j && \['queued', 'running'\]\.includes\(j\.status\) && jobInFlight\(j, Date\.now\(\), studio\.running\)\)/.test(del))

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
