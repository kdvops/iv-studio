// GitHub #86: after a crash (the PC, or ComfyUI) Film it skipped every shot whose render was lost, so each one had to
// be opened and filmed again by hand. Film it only films shots nothing was ever sent for; a shot ComfyUI lost has a
// hunt (failed), so it was passed over. Now Retry failed shots sends each failed shot again exactly as it was (same
// prompt, pictures, takes and seed; a failed finish with the same take and settings), leaves shots with takes, shots
// being filmed and shots the person stopped alone, and never sends a paid shot again. The real Studio and Productions
// against a stand-in ComfyUI: nothing renders.
//   node test/retry-failed.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Studio, LOST_JOB, retryRequest } from '../src/service/studio.js'
import { Productions } from '../src/service/productions.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}

// ---------- the stand-in ComfyUI: a queue that keeps what it was sent, and a history the cases fill ----------
const comfy = { running: [], pending: [], history: {}, sent: [], n: 0, refuse: null }
const body = (req) =>
  new Promise((done) => {
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => done(text))
  })
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/queue' && req.method === 'GET') return res.end(JSON.stringify({ queue_running: comfy.running.map((p, i) => [i, p, {}, {}]), queue_pending: comfy.pending.map((p, i) => [i + 10, p, {}, {}]) }))
  if (u.pathname === '/prompt' && req.method === 'POST') {
    const sent = JSON.parse(await body(req))
    if (comfy.refuse) {
      res.statusCode = 500
      return res.end(JSON.stringify({ error: { message: comfy.refuse } }))
    }
    const id = `p-${++comfy.n}`
    comfy.sent.push({ id, prompt: sent.prompt })
    comfy.pending.push(id)
    return res.end(JSON.stringify({ prompt_id: id, number: comfy.n, node_errors: {} }))
  }
  if (u.pathname === '/upload/image') {
    await body(req)
    return res.end(JSON.stringify({ name: `up_${++comfy.n}.png`, subfolder: 'iv_studio', type: 'input' }))
  }
  if (u.pathname === '/system_stats') return res.end(JSON.stringify({ system: { os: 'nt' }, devices: [] }))
  const m = u.pathname.match(/^\/history\/(.+)$/)
  if (m) {
    const id = decodeURIComponent(m[1])
    return res.end(JSON.stringify(comfy.history[id] ? { [id]: comfy.history[id] } : {}))
  }
  await body(req)
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`
// ComfyUI restarts: it forgets its queue, and its history of anything that hadn't finished
const restart = () => {
  comfy.running = []
  comfy.pending = []
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-retry-'))
const studio = new Studio({ dataDir: dir, resourcesDir: path.resolve('resources'), comfyUrl: url })
const films = new Productions({ dataDir: dir, studio: () => studio })
const saved = (id) => JSON.parse(fs.readFileSync(studio.jobFile(id), 'utf8'))
const jobsOf = (sh) => studio.getProject(sh.projectId).jobs.map(saved)
const P = (n) => `integrated_multimodal_description:\n[Shot 1] Medium static shot: a lighthouse keeper climbs stair ${n}.\n\noverall_soundscape:\nWind.\n\nnon_diegetic_music:\nN/A`
// a film of n free shots with prompts, no character and no voice
const film = (name, n) => {
  let p = films.create({ name })
  p = films.setScript(p.id, 'INT. LIGHTHOUSE - NIGHT\n\nThe keeper climbs.\n')
  const sid = p.scenes[0].id
  for (let i = 1; i <= n; i++) p = films.editShot(p.id, sid, p.scenes[0].shots.at(-1)?.id || null, { add: true, action: `The keeper climbs stair ${i}.`, seconds: 5, prompt: P(i) })
  p = films.patch(p.id, (q) => q.scenes[0].shots.forEach((t) => ((t.character = ''), (t.line = ''))))
  return { id: p.id, sid }
}
const shotsOf = (id) => films.get(id).scenes[0].shots
const stateOf = async (id) => (await films.view(id)).scenes[0].shots.map((s) => s.state)
// a hunt that finished with takes, as ComfyUI's history would have settled it
const succeed = (jobId, takes = 2) => {
  const j = saved(jobId)
  comfy.pending = comfy.pending.filter((x) => x !== j.promptId)
  studio.updateJob(jobId, { status: 'success', finishedAt: new Date().toISOString(), outputs: Array.from({ length: takes }, (_, k) => ({ kind: 'preview', candidate: k + 1, url: `${url}/view?filename=t${k + 1}.mp4`, path: null, filename: `t${k + 1}.mp4` })) })
}

try {
  // ---------- the report: Film it, a crash, and Film it has nothing left to film ----------
  const a = film('The Lighthouse', 4)
  const first = await films.renderScene(a.id, null, { previews: 2, seed: 777, fromSketch: false })
  check('Film it sends all four shots to ComfyUI', first.length === 4 && comfy.pending.length === 4, `${first.length} jobs, ${comfy.pending.length} pending`)
  succeed(first[0].id)
  restart()
  let st = await stateOf(a.id)
  check('the shot that finished has its takes; the three ComfyUI lost are failed', st.map((s) => s.status).join() === 'pick,error,error,error', st.map((s) => s.status).join())
  check('each lost shot says ComfyUI lost it', st.slice(1).every((s) => s.error === LOST_JOB))
  check('the lost shots can be sent again; the one with takes has nothing to retry', st.map((s) => s.retry || '-').join() === '-,previews,previews,previews', JSON.stringify(st.map((s) => s.retry)))
  let v = await films.view(a.id)
  check('the film counts three failed shots', v.totals.failed === 3 && v.totals.failedHeld === 0, JSON.stringify(v.totals))
  check('none of them counts as never sent', st.every((s) => !s.unsent))
  const before = comfy.sent.length
  const again = await films.renderScene(a.id, null, { previews: 2 })
  check('the cause: Film it films nothing, because each lost shot already has a hunt', again.length === 0 && comfy.sent.length === before)

  // by hand, one shot at a time, it did work (the report's "manually click each shot and click render")
  const hand = await films.render(a.id, shotsOf(a.id)[1].id, { previews: 2, fromSketch: false })
  check('filming one lost shot by hand works', hand.status === 'queued' && comfy.sent.length === before + 1)

  // ---------- the fix ----------
  const r = await films.retryFailed(a.id)
  check('Retry failed shots sends the two still failed, and nothing else', r.jobs.length === 2 && r.held.length === 0 && comfy.sent.length === before + 3, JSON.stringify({ jobs: r.jobs.length, held: r.held }))
  const [s1, s2, s3, s4] = shotsOf(a.id)
  check('the shot with takes got no new render', jobsOf(s1).length === 1)
  check('the shot filmed by hand got no second one', jobsOf(s2).length === 2)
  for (const [k, sh] of [[3, s3], [4, s4]]) {
    const [old, now] = jobsOf(sh)
    const same = (o) => JSON.stringify(Object.fromEntries(Object.entries(o.plan.values).filter(([key]) => key !== '80')))
    check(`shot ${k} goes again as it was: the same prompt, size, takes and seed`, now.status === 'queued' && now.id !== old.id && same(old) === same(now) && now.plan.request.seed === 777 && now.plan.resolved.previews === 2 && now.plan.request.prompt === old.plan.request.prompt, JSON.stringify({ seed: now.plan.request.seed, previews: now.plan.resolved.previews }))
    check(`shot ${k}'s failed render stays in its history`, old.status === 'error' && old.lost === true)
  }
  st = await stateOf(a.id)
  check('they are filming again, and nothing is left failed', st.map((s) => s.status).join() === 'pick,rendering,rendering,rendering' && st.every((s) => !s.retry), st.map((s) => s.status).join())
  const none = await films.retryFailed(a.id)
  check('a second click sends nothing more', none.jobs.length === 0 && none.held.length === 0 && comfy.sent.length === before + 3)

  // a later edit to the shot doesn't change what Retry sends: it is the failed render, as it was
  restart()
  await stateOf(a.id)
  films.patch(a.id, (q) => (q.scenes[0].shots[2].prompt = P('NEW')))
  const asWas = await films.retryFailed(a.id, a.sid)
  const sentAgain = saved(asWas.jobs.find((j) => j.projectId === s3.projectId).id)
  check('a scene’s failed shots go again from Retry failed on the scene', asWas.jobs.length === 3)
  check('Retry sends the render that failed, not the shot as edited since', /stair 3\./.test(sentAgain.plan.request.prompt) && !/NEW/.test(sentAgain.plan.request.prompt))

  // ---------- what is left alone ----------
  // a hunt the person stopped is not a failure; one still waiting in ComfyUI is under way
  const b = film('Left Alone', 3)
  const sent = await films.renderScene(b.id, null, { previews: 3, fromSketch: false })
  studio.updateJob(sent[0].id, { status: 'cancelled' })
  comfy.pending = comfy.pending.filter((x) => x !== saved(sent[0].id).promptId)
  const mark = comfy.sent.length
  let left = await films.retryFailed(b.id)
  st = await stateOf(b.id)
  check('a stopped hunt and hunts still waiting are not retried', left.jobs.length === 0 && left.held.length === 0 && comfy.sent.length === mark && st.map((s) => s.status).join() === 'ready,rendering,rendering', st.map((s) => s.status).join())
  check('a stopped hunt is not "never sent" either: Film it leaves it', !st[0].unsent && (await films.renderScene(b.id, null, {})).length === 0)

  // ComfyUI not answering: nothing is known to have failed, so nothing is sent
  const c = film('Unknown', 2)
  await films.renderScene(c.id, null, { previews: 2, fromSketch: false })
  const cJobs = shotsOf(c.id).map((sh) => jobsOf(sh)[0])
  const real = studio.comfy.url
  studio.comfy.url = 'http://127.0.0.1:9'
  left = await films.retryFailed(c.id)
  check('with ComfyUI not answering, a render whose outcome is unknown is not sent again', left.jobs.length === 0 && cJobs.every((j) => saved(j.id).status === 'queued'))
  studio.comfy.url = real

  // ---------- paid shots are never sent again from here ----------
  restart()
  await stateOf(c.id)
  const [c1, c2] = shotsOf(c.id)
  // a lost MAGI-2 run on Comfy credits: ComfyUI may have charged it before it went down
  const paid = jobsOf(c1)[0]
  studio.updateJob(paid.id, { plan: { ...paid.plan, engine: 'magi2', payer: 'comfy' } })
  // a render that ran on a cloud GPU
  studio.updateJob(jobsOf(c2)[0].id, { where: 'cloud' })
  st = await stateOf(c.id)
  check('a failed paid run and a failed cloud run are held, with the reason', st.every((s) => s.status === 'error' && !s.retry) && /paid model/.test(st[0].retryHeld) && /cloud GPU/.test(st[1].retryHeld), JSON.stringify(st.map((s) => s.retryHeld)))
  const m2 = comfy.sent.length
  left = await films.retryFailed(c.id)
  check('Retry failed shots sends neither, and says which and why', left.jobs.length === 0 && comfy.sent.length === m2 && left.held.length === 2 && left.held[0].label === 'Unknown · Scene 1 · Shot 1' && /check the account/.test(left.held[0].why), JSON.stringify(left.held))
  check('the request for a paid run is never built', retryRequest(saved(paid.id)) === null)
  await studio.retryJob(paid.id).then(
    () => check('asking for the paid run directly is refused', false),
    (err) => check('asking for the paid run directly is refused', /paid model/.test(err.message), err.message)
  )
  // a shot since picked for a paid model keeps its failed free render where it is
  const d = film('Now Paid', 1)
  await films.renderScene(d.id, null, { previews: 2, fromSketch: false })
  restart()
  await stateOf(d.id)
  films.patch(d.id, (q) => (q.scenes[0].shots[0].video = { engine: 'seedance', payer: 'plan', by: 'person' }))
  st = await stateOf(d.id)
  check('a shot now picked for a paid model is held', !st[0].retry && /paid model/.test(st[0].retryHeld || ''), JSON.stringify(st[0]))

  // ---------- a failed finish goes again with the same take and settings ----------
  const e = film('The Finish', 1)
  const [hunt] = await films.renderScene(e.id, null, { previews: 3, seed: 31, fromSketch: false })
  succeed(hunt.id, 3)
  const fin = await films.finish(e.id, shotsOf(e.id)[0].id, 2, { megapixels: 1, upscale2x: false })
  restart()
  st = await stateOf(e.id)
  check('a lost finish leaves the takes to pick, and can be sent again', st[0].status === 'pick' && st[0].retry === 'finish' && st[0].finishStatus === 'error', JSON.stringify({ status: st[0].status, retry: st[0].retry }))
  const fr = await films.retryFailed(e.id)
  const fnew = fr.jobs[0] && saved(fr.jobs[0].id)
  const fold = saved(fin.id)
  check('the finish goes again: the same take, size and enhancer, from the same takes', fr.jobs.length === 1 && fnew.kind === 'finish' && fnew.parent === hunt.id && fnew.plan.finish.candidate === 2 && fnew.plan.finish.megapixels === 1 && JSON.stringify(fnew.plan.finish) === JSON.stringify(fold.plan.finish), JSON.stringify(fnew?.plan?.finish))
  check('no new takes were hunted for it', jobsOf(shotsOf(e.id)[0]).filter((j) => j.kind === 'previews').length === 1)
  st = await stateOf(e.id)
  check('the shot is finishing again', st[0].status === 'finishing' && !st[0].retry)

  // ---------- a lost final on Finals is Finals' to send again (it does that once by itself): never sent twice ----------
  const k = film('The Final', 1)
  const [kh] = await films.renderScene(k.id, null, { previews: 2, seed: 5, fromSketch: false })
  succeed(kh.id)
  const kf = await films.finish(k.id, shotsOf(k.id)[0].id, 1, { megapixels: 1, upscale2x: false })
  const item = { id: 'qfinal1', list: 'finals', kind: 'finish', status: 'sent', jobId: kf.id, resent: null }
  films.queue = () => ({
    list: () => [item],
    get: () => {
      throw new Error('No such queue item.')
    },
  })
  restart()
  st = await stateOf(k.id)
  check('a final ComfyUI lost while on Finals is left to Finals', st[0].finishStatus === 'error' && !st[0].retry && !st[0].retryHeld, JSON.stringify(st[0]))
  Object.assign(item, { status: 'waiting', jobId: null, resent: { jobId: kf.id } })
  const k0 = comfy.sent.length
  const kr = await films.retryFailed(k.id)
  check('Retry failed sends nothing while Finals sends it again', kr.jobs.length === 0 && kr.held.length === 0 && comfy.sent.length === k0, JSON.stringify(kr))
  Object.assign(item, { status: 'failed', jobId: kf.id, resent: { jobId: 'older' } })
  st = await stateOf(k.id)
  check('once Finals gives up on it, the shot points to Finals’ own Try again', !st[0].retry && /Finals/.test(st[0].retryHeld || ''), JSON.stringify(st[0]))
  films.queue = () => null

  // ---------- a shot Film it had started on when ComfyUI went down: a project, and nothing sent ----------
  const f = film('Half Sent', 3)
  comfy.refuse = 'ComfyUI is going down'
  const m3 = comfy.sent.length
  await films.renderScene(f.id, null, { previews: 2, fromSketch: false }).then(
    () => check('Film it stops when ComfyUI refuses the first shot', false),
    () => check('Film it stops when ComfyUI refuses the first shot', comfy.sent.length === m3)
  )
  comfy.refuse = null
  st = await stateOf(f.id)
  const [f1] = shotsOf(f.id)
  check('the first shot has its project and nothing sent: it still counts as left to film', !!f1.projectId && st[0].status === 'ready' && st[0].unsent === true && st.every((s) => s.unsent))
  const rest = await films.renderScene(f.id, null, { previews: 2, fromSketch: false })
  check('Film it now films all three, the half-sent one too (it used to be passed over for good)', rest.length === 3 && rest[0].projectId === f1.projectId)

  // ---------- one shot's problem doesn't stop the others; ComfyUI refusing everything does ----------
  restart()
  await stateOf(f.id)
  const pic = path.join(dir, 'gone.png')
  const [g1] = shotsOf(f.id)
  const g1job = jobsOf(g1)[0]
  studio.updateJob(g1job.id, { plan: { ...g1job.plan, asked: { ...g1job.plan.asked, mode: 'frames', media: [{ kind: 'picture', file: pic }] } } })
  const mixed = await films.retryFailed(f.id)
  check('a shot whose picture is gone is held; the other two still go', mixed.jobs.length === 2 && mixed.held.length === 1 && /gone\.png/.test(mixed.held[0].why), JSON.stringify(mixed.held))
  restart()
  await stateOf(f.id)
  comfy.refuse = 'ComfyUI is going down'
  const m4 = comfy.sent.length
  const down = await films.retryFailed(f.id)
  check('when ComfyUI refuses, nothing is sent and every shot says why', down.jobs.length === 0 && down.held.length === 3 && comfy.sent.length === m4, JSON.stringify(down.held.map((h) => h.why)))
  comfy.refuse = null

  check('no em dashes in the words', ![...mixed.held, ...down.held, ...left.held].some((h) => /—/.test(h.why)) && !/—/.test(st.map((s) => s.retryHeld || '').join('')))
} catch (err) {
  failed++
  console.log(`FAIL threw: ${err.stack || err.message}`)
} finally {
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
