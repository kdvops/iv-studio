// A stand-in for Higgsfield's CLI (`hf`), for test/magi-plan.mjs: answers like hf 1.2.2 does, keeps its state in
// HF_STANDIN_STATE (a JSON file) and records every call. Nothing here reaches Higgsfield.
import fs from 'node:fs'

const file = process.env.HF_STANDIN_STATE
const st = JSON.parse(fs.readFileSync(file, 'utf8'))
const args = process.argv.slice(2).filter((a) => a !== '--json' && a !== '--no-color')
st.calls.push([...args])
const save = () => fs.writeFileSync(file, JSON.stringify(st))
const out = (v) => (save(), process.stdout.write(JSON.stringify(v, null, 2) + '\n'), process.exit(0))
const fail = (msg) => (save(), process.stderr.write(`Error: ${msg}\n`), process.exit(1))
const flag = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}

// like hf: a value starting with @ is a JSON file to read ("Failed to read ..." when it isn't a file)
for (let i = 0; i < args.length; i++) {
  if (!String(args[i]).startsWith('@') || !String(args[i - 1] || '').startsWith('--')) continue
  const f = args[i].slice(1)
  if (!fs.existsSync(f)) fail(`Failed to read ${f}.`)
  try {
    args[i] = JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    fail(`Invalid JSON in ${f}.`)
  }
  if (args[i - 1] === '--prompt') st.prompts = [...(st.prompts || []), args[i]]
}
const [a, b, c] = args
// like hf 1.2.2 (found 2026-12-18): generate cost/create without --prompt read the prompt from stdin, so an open pipe
// leaves it waiting (finishing a Kling draft by its id sends no prompt)
if (a === 'generate' && (b === 'cost' || b === 'create') && !args.includes('--prompt')) {
  try {
    fs.readFileSync(0)
  } catch {}
}
if (st.signedOut && !(a === 'auth' && b === 'login')) fail('Not authenticated. Run: hf auth login')
if (a === 'auth' && b === 'login') {
  st.signedOut = false
  save()
  process.stdout.write('Successfully authenticated.\n')
  process.exit(0)
}
if (a === 'workspace' && b === 'list') out([{ id: 'ws-1111-2222', name: null, plan_type: 'ultra', credits: st.credits, is_selected: !!st.workspace, user_role: 'owner' }])
if (a === 'workspace' && b === 'set') (st.workspace = c), save(), process.stdout.write(`Selected workspace: ${c}\n`), process.exit(0)
if (a === 'account' && b === 'status') out({ credits: st.credits, email: 'someone@example.com', subscription_plan_type: 'ultra' })
// Seedance 2.5 (seedance_2_5): Higgsfield's prices on 2026-11-29, 7 credits a second at 720p and 16 at 1080p
const SEEDANCE_RATE = { '480p': 3, '720p': 7, '1080p': 16, '4k': 32 }
// HappyWan (happy_wan): Higgsfield's `generate cost` answers on 2026-12-08, 1.5 / 2.75 / 5.25 credits a second
const HAPPYWAN_RATE = { '480p': 1.5, '720p': 2.75, '1080p': 5.25 }
// Nano Banana 3 (nano_banana_3): a picture, priced by resolution (`generate cost` on 2026-12-08: 1.25 credits at 1k)
const NB3_RATE = { '1k': 1.25, '2k': 1.75, '4k': 3.5, '8k': 11 }
// Kling 4.5 Preview (kling_4_5_preview), `generate cost` on 2026-12-17: 1 credit a second for a 480p draft, 2.5 at 1080p.
// Finishing a draft (--draft-job-id) is priced from the draft's own length; the real CLI refuses to price a draft it
// doesn't have, so this stand-in does too, and refuses --duration or a 480p/draft finish like the real one.
const KLING_RATE = { '480p': 1, '1080p': 2.5 }
const klingPrice = () => {
  const d = flag('draft-job-id')
  if (d) {
    if (args.includes('--duration')) fail('finalization uses the original draft parameters')
    if (flag('draft') === 'true' || flag('resolution') === '480p') fail('finalization requires 1080p and cannot be a draft')
    const owned = st.jobs[d]
    if (!owned || owned.model !== 'kling_4_5_preview') fail(`Completed Kling 4.5 Preview draft not found: ${d}`)
    const seconds = Number(owned.seconds || 5)
    return KLING_RATE['1080p'] * seconds
  }
  if (Number(flag('batch-size') || 1) !== 1) fail('batch_size: must be 1')
  const s = Number(flag('duration') || 10)
  if (!(s >= 3 && s <= 45)) fail('duration: must be between 3 and 45')
  return (flag('draft') === 'true' ? 1 : KLING_RATE[flag('resolution') || '1080p']) * s
}
// Muse Video 2.0 (muse_video_2_0), `generate cost` on 2026-12-17: 1 credit a second, 4 to 30 s; no resolution flag
const musePrice = () => {
  if (args.includes('--resolution')) fail('Unknown params: resolution')
  const s = Number(flag('duration') || 5)
  if (!(s >= 4 && s <= 30)) fail('duration: must be between 4 and 30')
  const vids = args.filter((x) => x === '--video-references').length
  const others = args.filter((x) => /^--(image-references|audio-references)$/.test(x)).length
  if (flag('mode') === 'video_extend' && (vids !== 1 || others)) fail('video_extend requires exactly one video and nothing else')
  return s
}
const priceOf = (model) => model === 'kling_4_5_preview' ? klingPrice() : model === 'muse_video_2_0' ? musePrice() : model === 'nano_banana_3' ? NB3_RATE[flag('resolution') || '1k'] : (model === 'seedance_2_5' ? (st.seedanceRate ?? SEEDANCE_RATE)[flag('resolution') || '720p'] : model === 'happy_wan' ? (st.happyWanRate ?? HAPPYWAN_RATE)[flag('resolution') || '720p'] : st.pricePerSecond ?? 2.5) * Number(flag('duration') || 5)
const MODELS = ['magi_2', 'seedance_2_5', 'happy_wan', 'nano_banana_3', 'kling_4_5_preview', 'muse_video_2_0']
if (a === 'generate' && b === 'cost' && MODELS.includes(c)) {
  // like the real CLI (2026-11-29): Seedance's references and Continue modes can't be priced without their media
  const media = args.filter((x) => /^--(start-image|end-image|image-references|video-references|audio-references)$/.test(x)).length
  if (['omni_reference', 'video_extension', 'video_extend'].includes(flag('mode')) && !media) fail(`mode '${flag('mode')}' requires at least one reference media item`)
  st.pricedWithMedia = (st.pricedWithMedia || 0) + (media ? 1 : 0)
  out({ credits: priceOf(c) })
}
if (a === 'generate' && b === 'create' && MODELS.includes(c)) {
  if (st.refuse) fail(st.refuse)
  for (const k of ['start-image', 'end-image', 'image-references', 'video-references', 'audio-references']) {
    args.forEach((x, i) => {
      if (x === `--${k}` && !fs.existsSync(args[i + 1])) fail(`Media "${args[i + 1]}" is neither a UUID nor an existing file path.`)
    })
  }
  const id = `job-${String(st.next++).padStart(4, '0')}-aaaa-bbbb`
  const price = priceOf(c)
  st.jobs[id] = { asks: 0, model: c, plan: st.plan || ['queued', 'in_progress', 'completed'], seconds: Number(flag('duration') || 5) }
  st.credits -= price
  st.created = [...(st.created || []), { model: c, args: [...args] }]
  // the job started (and was charged) but the CLI never said so: a timeout, a crash (queue.js must not send it again)
  if (st.createThenFail) fail(st.createThenFail)
  out([{ id, job_type: c, status: 'queued' }])
}
// like hf 1.2.2 (2026-12-09): the newest jobs of the workspace, any model; a size over 100 is refused (no paging)
if (a === 'generate' && b === 'list') {
  if (Number(flag('size') || 20) > 100) fail('query.size: Input should be less than or equal to 100')
  out((st.list || []).slice(0, Number(flag('size') || 20)))
}
if (a === 'generate' && b === 'get') {
  const j = st.jobs[c]
  if (!j) fail('job not found')
  // oneAtATime (MAGI-2 on Higgsfield, seen 2026-11-27): a take waits queued while an earlier one of the same model is still going
  const going = (id) => { const o = st.jobs[id]; return o.plan[Math.min(o.asks, o.plan.length) - 1] }
  const earlier = Object.keys(st.jobs).filter((id) => id < c && st.jobs[id].model === j.model && !['completed', 'failed'].includes(going(id)))
  const status = st.oneAtATime && earlier.length ? 'queued' : j.plan[Math.min(j.asks++, j.plan.length - 1)]
  out({ id: c, job_type: j.model, status, result_url: status === 'completed' ? (j.model === 'nano_banana_3' ? `${st.base}/image/${c}.png` : `${st.base}/video/${c}.mp4`) : null })
}
fail(`unknown command: ${args.join(' ')}`)
