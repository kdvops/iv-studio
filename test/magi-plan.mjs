// MAGI-2 on the person's Higgsfield plan, through Higgsfield's CLI (src/service/higgsfieldcli.js, magi.js, Studio's
// magi2 engine with payer 'plan'), against a stand-in CLI (test/fixtures/hf-standin.mjs): nothing here reaches
// Higgsfield or spends anything.
//   node test/magi-plan.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log(`ok  ${name}`))

// the result videos come from a local server, like Higgsfield's CDN
const server = http.createServer((req, res) => (req.url.startsWith('/video/') ? (res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('plan mp4 bytes')) : (res.writeHead(404), res.end())))
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-magi-plan-'))
// its own temp folder, so prompt files of tests running beside this one aren't counted as left behind
const ownTemp = path.join(tmp, 'temp')
fs.mkdirSync(ownTemp)
for (const k of ['TEMP', 'TMP', 'TMPDIR']) process.env[k] = ownTemp
const stateFile = path.join(tmp, 'hf-state.json')
const reset = (extra = {}) => fs.writeFileSync(stateFile, JSON.stringify({ calls: [], jobs: {}, next: 1, credits: 2225.58, base: `http://127.0.0.1:${port}`, workspace: 'ws-1111-2222', ...extra }))
const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))
const patchState = (p) => fs.writeFileSync(stateFile, JSON.stringify({ ...state(), ...p }))
reset()
process.env.HF_STANDIN_STATE = stateFile
const STANDIN = path.resolve('test/fixtures/hf-standin.mjs')

const { MAGI, magiCliParams, magiQuote, planMagi, magiCredits } = await import('../src/service/magi.js')
const { HiggsfieldPlan, cliProblem, findHiggsfieldCli, jobIdsOf, takeStateOf } = await import('../src/service/higgsfieldcli.js')
const { Studio, renderFacts } = await import('../src/service/studio.js')

// ---- the plan, priced in credits ----
await ok('on the plan MAGI-2 is priced in credits: 2.5 a second per take', () => {
  const p = planMagi({ prompt: 'A storm', seconds: 5, payer: 'plan' })
  assert.equal(p.request.payer, 'plan')
  assert.equal(p.cost.credits, 12.5)
  const q = magiQuote(p)
  assert.equal(q.provider, 'higgsfield-plan')
  assert.equal(q.credits, 12.5)
  assert.equal(q.label, '12.5 credits on your Higgsfield plan')
  assert.equal(magiQuote(planMagi({ prompt: 'x', seconds: 30, previews: 3, payer: 'plan' })).credits, 225)
  assert.equal(magiCredits(10), 25)
  assert.equal(planMagi({ prompt: 'x' }).request.payer, 'key', 'without a payer the key route stays')
  assert.equal(magiQuote(planMagi({ prompt: 'x', seconds: 5 })).provider, 'higgsfield')
})

await ok('CLI params: text, first/last frame, and repeated reference flags', () => {
  const t = magiCliParams(planMagi({ prompt: 'A storm', seconds: 6, aspect: '9:16', seed: 7, audio: false, payer: 'plan' }), 1)
  assert.deepEqual(t, ['--prompt', 'A storm', '--duration', '6', '--aspect-ratio', '9:16', '--resolution', '1080p', '--generate-audio', 'false', '--seed', '7'])
  const f = magiCliParams(planMagi({ mode: 'frames', prompt: 'x', media: [{ kind: 'picture', file: 'a.png' }, { kind: 'picture', file: 'b.png' }], payer: 'plan' }), 1)
  assert.deepEqual(f.slice(-4), ['--start-image', 'a.png', '--end-image', 'b.png'])
  const r = magiCliParams(planMagi({ mode: 'reference', prompt: '@image1 @image2', media: [{ kind: 'picture', file: 'a.png' }, { kind: 'picture', file: 'b.png' }], previews: 2, payer: 'plan' }), 2)
  assert.deepEqual(r.filter((x, i) => r[i - 1] === '--image-references'), ['a.png', 'b.png'])
  assert.equal(r[r.indexOf('--seed') + 1], String(4242 + 1000), 'take 2 gets its own seed')
})

await ok('the CLI’s answers in words: signed out, no credits, model unavailable', () => {
  assert.equal(cliProblem('Error: Not authenticated').code, 'signed_out')
  assert.equal(cliProblem('Error: Session expired').code, 'signed_out')
  assert.equal(cliProblem('Error: No workspace selected.\nHint: Run: hf workspace set <id>').code, 'no_workspace')
  assert.equal(cliProblem('Error: insufficient credits').code, 'no_credit')
  assert.equal(cliProblem('Error: model_unavailable').code, 'model_unavailable')
  assert.match(cliProblem('Error: duration: Input should be greater than or equal to 4').message, /duration: Input should be/)
  assert.deepEqual(jobIdsOf([{ id: 'job-0001-aaaa' }]), ['job-0001-aaaa'])
  assert.deepEqual(jobIdsOf({ id: 'job-0002-aaaa' }), ['job-0002-aaaa'])
  assert.deepEqual(jobIdsOf({ jobs: [{ job_id: 'job-0003-aaaa' }] }), ['job-0003-aaaa'])
  assert.deepEqual(takeStateOf({ status: 'completed', result_url: 'u' }), { status: 'completed', videoUrl: 'u', error: null })
  assert.equal(takeStateOf({ status: 'processing' }).status, 'in_progress')
  assert.equal(takeStateOf({ status: 'canceled' }).status, 'cancelled')
})

await ok('the CLI is found where npm, Homebrew or the env var put it', () => {
  assert.equal(findHiggsfieldCli({ IV_STUDIO_HIGGSFIELD_CLI: STANDIN }), STANDIN)
  assert.equal(findHiggsfieldCli({ IV_STUDIO_HIGGSFIELD_CLI: path.join(tmp, 'missing.exe') }), null)
  const bin = path.join(tmp, 'bin')
  fs.mkdirSync(bin)
  const exe = path.join(bin, process.platform === 'win32' ? 'hf.exe' : 'higgsfield')
  fs.writeFileSync(exe, '')
  assert.equal(findHiggsfieldCli({ PATH: bin, APPDATA: path.join(tmp, 'none') }), exe)
})

await ok('account: signed in with credits, never the email; signed out says so', async () => {
  const cli = new HiggsfieldPlan(STANDIN)
  const a = await cli.account()
  assert.deepEqual(a, { signedIn: true, credits: 2225.58, plan: 'ultra' })
  patchState({ signedOut: true })
  assert.deepEqual(await cli.account(), { signedIn: false, credits: null, plan: null, problem: 'signed_out' })
  await cli.login()
  assert.equal((await cli.account()).signedIn, true)
  patchState({ workspace: null })
  assert.equal(await cli.pickWorkspace(), 'ws-1111-2222', 'picks the one workspace the person owns')
})

// ---- the engine in Studio, on the plan ----
const dataDir = path.join(tmp, 'data')
fs.mkdirSync(dataDir)
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: 'http://127.0.0.1:9' })
const pic = path.join(tmp, 'place.png')
fs.writeFileSync(pic, 'png bytes')
const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)

await ok('without the CLI the plan route says where to set it up, and the key isn’t needed for it', async () => {
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 12.5 } }), (e) => e.code === 'no_cli' && /Settings → Providers/.test(e.message))
})
studio.higgsfieldCli = () => new HiggsfieldPlan(STANDIN)

await ok('a plan run that hasn’t been agreed never reaches the CLI; nor does one Higgsfield now prices higher', async () => {
  reset()
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 5 }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedUsd: 99 } }), (e) => e.code === 'spend_not_approved', 'dollars agreed for the key don’t pay the plan')
  assert.equal(state().calls.length, 0)
  patchState({ pricePerSecond: 3 })
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 12.5 } }), (e) => e.code === 'spend_not_approved' && /15/.test(e.message))
  assert.deepEqual(state().calls.map((c) => c.slice(0, 2).join(' ')), ['generate cost'], 'priced, never created')
  assert.equal(shots(), 0)
})

await ok('priceRender quotes the plan in credits without the CLI', async () => {
  const q = await studio.priceRender({ engine: MAGI, payer: 'plan', prompt: '', seconds: 10, previews: 2 })
  assert.equal(q.credits, 50)
  assert.equal(q.provider, 'higgsfield-plan')
})

let jobId
await ok('takes start through the CLI: priced first, one create per take, references as local files', async () => {
  reset()
  const job = await studio.generatePreviews({ engine: MAGI, payer: 'plan', mode: 'reference', prompt: '@image1 is the place. A storm rolls in.', seconds: 5, previews: 2, seed: 11, media: [{ kind: 'picture', file: pic }], spend: { approvedCredits: 25 } })
  jobId = job.id
  assert.equal(job.plan.request.payer, 'plan')
  assert.equal(job.status, 'queued')
  const calls = state().calls
  assert.deepEqual(calls.map((c) => c.slice(0, 3).join(' ')), ['generate cost magi_2', 'generate create magi_2', 'generate create magi_2'])
  assert.equal(calls[1][calls[1].indexOf('--image-references') + 1], pic)
  assert.deepEqual([calls[1][calls[1].indexOf('--seed') + 1], calls[2][calls[2].indexOf('--seed') + 1]], ['11', '1011'])
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'jobs', `${job.id}.json`), 'utf8'))
  assert.deepEqual(saved.plan.cost, { credits: 25, provider: 'higgsfield-plan' })
  assert.ok(!JSON.stringify(saved).includes('someone@example.com'), 'the account email is never kept')
})

await ok('refresh asks the CLI, then downloads each finished take into the data folder', async () => {
  let j = await studio.refreshJob(jobId)
  assert.equal(j.status, 'queued')
  j = await studio.refreshJob(jobId)
  assert.equal(j.status, 'running')
  j = await studio.refreshJob(jobId)
  assert.equal(j.status, 'success')
  assert.equal(j.outputs.length, 2)
  for (const o of j.outputs) assert.equal(fs.readFileSync(o.path, 'utf8'), 'plan mp4 bytes')
  assert.ok(state().calls.every((c) => c[0] !== 'generate' || c[1] !== 'create' || c.length > 3))
})

await ok('a take kept as the final is free, and the Library counts the plan’s credits', async () => {
  const before = state().calls.length
  const fin = await studio.finishCandidate({ jobId, candidate: 1 })
  assert.equal(fin.status, 'success')
  assert.equal(state().calls.length, before, 'nothing asked of Higgsfield')
  const source = studio.getJob(jobId)
  const facts = renderFacts({ job: source, jobs: [source], request: source.plan.request })
  assert.deepEqual(facts.facts.find(([k]) => k === 'Cost'), ['Cost', '25 credits on your Higgsfield plan'])
})

await ok('a prompt that starts with @image1 reaches the CLI whole (as a JSON file the CLI reads), and the file is removed', async () => {
  reset()
  const prompt = '@image1 is the place. A boat crosses, "quoted", 100% and émigré.'
  const tmpBefore = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('iv-hf-')).length
  await studio.generatePreviews({ engine: MAGI, payer: 'plan', mode: 'reference', prompt, seconds: 5, media: [{ kind: 'picture', file: pic }], spend: { approvedCredits: 12.5 } })
  const st = state()
  // written @image1 in IV Studio, sent the way Sand AI writes it (@Image1)
  const sent = prompt.replace('@image1', '@Image1')
  assert.deepEqual(st.prompts, [sent, sent], 'cost and create both got the prompt as written, references in Sand AI\'s form')
  assert.ok(st.calls.every((c) => !c.includes(sent) && !c.includes(prompt)), 'the prompt never goes on the command line')
  assert.equal(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('iv-hf-')).length, tmpBefore, 'no prompt files left behind')
})

await ok('cancel says plainly that a plan take can’t be stopped', async () => {
  reset({ plan: ['queued'] })
  const j = await studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 4, spend: { approvedCredits: 10 } })
  const { result } = await studio.cancelJob(j.id)
  assert.match(result, /can’t stop a take/)
})

await ok('a refused first take leaves no shot; a signed-out CLI says to sign in', async () => {
  reset({ refuse: 'insufficient credits' })
  const before = shots()
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 12.5 } }), (e) => e.code === 'no_credit')
  assert.equal(shots(), before)
  reset({ signedOut: true })
  await assert.rejects(studio.generatePreviews({ engine: MAGI, payer: 'plan', prompt: 'x', seconds: 5, spend: { approvedCredits: 12.5 } }), (e) => e.code === 'signed_out' && /Sign in/.test(e.message))
  assert.equal(shots(), before)
})

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n${n} passed`)
