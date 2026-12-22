// Space (Settings → Space, src/service/space.js) on a scratch data folder and a made-up ComfyUI output folder, with
// IV Studio's own Studio: sizes by kind and by shot, the data folder's parts, links and junctions never followed, files
// of another tool in the same output folder never listed or cleared, a picked take and a file on an edit's timeline
// never offered, clearing a shot's previews moving exactly those files to a stand-in Recycle Bin and moving them to
// trashed in their job records (the Library stops showing them), files left behind by deleted shots found, and a cloud
// ComfyUI getting the this-PC-only message without being asked anything.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Studio } from '../src/service/studio.js'
import { Space, Stopped, measureTree, nameId, plainFileUnder, usesOf } from '../src/service/space.js'
import { trashTo } from '../src/service/bulkdelete.js'

let failed = 0
let passed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` -> ${extra}` : ''}`)
  if (ok) passed++
  else failed++
}
const RES = path.resolve('resources')
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ivspace-'))
const data = path.join(T, 'data')
const out = path.join(T, 'comfy', 'output')
const bin = path.join(T, 'trash')
const put = (file, bytes) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, Buffer.alloc(bytes, 1)), file)
const json = (file, v) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(v, null, 1)), file)
const DAY = 24 * 60 * 60 * 1000
const old = (file, days) => (fs.utimesSync(file, new Date(Date.now() - days * DAY), new Date(Date.now() - days * DAY)), file)
const junction = (target, link) => (fs.mkdirSync(target, { recursive: true }), fs.mkdirSync(path.dirname(link), { recursive: true }), fs.symlinkSync(target, link, 'junction'))

const studio = new Studio({ dataDir: data, resourcesDir: RES, comfyUrl: 'http://127.0.0.1:9' })
// a ComfyUI output file as collectOutputs records it
const file = (rel, bytes, extra = {}) => {
  const p = put(path.join(out, ...rel.split('/')), bytes)
  return { path: p, filename: path.basename(p), subfolder: path.dirname(rel), url: `http://127.0.0.1:9/view?filename=${path.basename(p)}`, ...extra }
}
const job = (fields) => studio.recordJob({ promptId: null, status: 'success', plan: {}, ...fields })

// Shot A: three takes, take 2 finished, the final enhanced
const A = studio.createProject('Lighthouse')
const an = `lighthouse_${A.id}_r1`
const a1 = job({ kind: 'previews', projectId: A.id, name: an, plan: { resolved: { previews: 3, seeds: [1, 2, 3] } }, outputs: [1, 2, 3].map((c) => ({ kind: 'preview', candidate: c, ...file(`H3/hunt/${an}_c${c}_00001_.mp4`, c * 1000) })) })
const af = job({ kind: 'finish', projectId: A.id, name: an, parent: a1.id, plan: { finish: { candidate: 2 } }, outputs: [{ kind: 'final', ...file(`H3/final/${an}_00001_.mp4`, 5000) }] })
job({ kind: 'enhance', projectId: A.id, name: an, parent: af.id, plan: { enhance: { engine: 'seedvr2', resolution: 1080 } }, outputs: [{ kind: 'final', ...file(`H3/enhanced/${an}_00001_enhanced_1080_00001_.mp4`, 7000) }] })

// Shot B: run 1 never finished (take 1 is on an edit's timeline), run 2's take 1 finished
const B = studio.createProject('Bus stop')
const b1n = `bus_stop_${B.id}_r1`
const b2n = `bus_stop_${B.id}_r2`
const b1 = job({ kind: 'previews', projectId: B.id, name: b1n, outputs: [1, 2].map((c) => ({ kind: 'preview', candidate: c, ...file(`H3/hunt/${b1n}_c${c}_00001_.mp4`, 100 * c) })) })
const b2 = job({ kind: 'previews', projectId: B.id, name: b2n, outputs: [1, 2].map((c) => ({ kind: 'preview', candidate: c, ...file(`H3/hunt/${b2n}_c${c}_00001_.mp4`, 10 * c) })) })
job({ kind: 'finish', projectId: B.id, name: b2n, parent: b2.id, plan: { finish: { candidate: 1 } }, outputs: [{ kind: 'final', ...file(`H3/final/${b2n}_00001_.mp4`, 500) }] })
const onTimeline = b1.outputs[0].path
json(path.join(data, 'edits', 'e1.json'), { id: 'e1', name: 'Trailer', media: { m1: { id: 'm1', path: onTimeline, kind: 'video' } }, clips: [{ id: 'c1', track: 'V1', media: 'm1', start: 0, in: 0, out: 2 }] })

// Shot C is rendering: nothing of it is offered
const C = studio.createProject('Still going')
const cn = `still_going_${C.id}_r1`
const c1 = job({ kind: 'previews', projectId: C.id, name: cn, outputs: [1, 2].map((c) => ({ kind: 'preview', candidate: c, ...file(`H3/hunt/${cn}_c${c}_00001_.mp4`, 50) })) })
job({ kind: 'finish', projectId: C.id, name: cn, parent: c1.id, status: 'running', plan: { finish: { candidate: 1 } } })

// Another tool's files in the same output folder, and files in IV Studio's folders it can't prove are its own
const theirs = [put(path.join(out, 'ComfyUI_00001_.png'), 40000), put(path.join(out, 'other_tool', 'clip_00001.mp4'), 40000), put(path.join(out, 'H3', 'hunt', 'my_own_workflow_00001_.mp4'), 40000), put(path.join(out, 'H3', 'hunt', 'notes_ZZZZZZZZ_r1.mp4'), 40000)].map((p) => old(p, 40))
// left behind by a deleted shot (deadbeef is no shot here), and one written a minute ago (a render may be settling)
const orphan = old(put(path.join(out, 'H3', 'hunt', `gone_deadbeef_r1_c1_00001_.mp4`), 9000), 3)
const freshOrphan = put(path.join(out, 'H3', 'final', `gone_deadbee0_r2_00001_.mp4`), 900)
// (the checks below run a month on, so "a minute ago" is a minute before that)
const later = Date.now() + 30 * DAY // a month on: every preview is older than 14 days
fs.utimesSync(freshOrphan, new Date(later - 60000), new Date(later - 60000))
// Incognito's own: its folder in ComfyUI's output and its data folder are never listed from the normal space
const privateOne = old(put(path.join(out, 'IV Private', 'H3', 'hunt', 'secret_deadbee1_r1_c1_00001_.mp4'), 800), 5)
put(path.join(data, 'incognito', 'renders', 'j1', 'x.mp4'), 6000)
// a junction inside IV Studio's own folder leading elsewhere: never walked, never cleared
junction(path.join(T, 'elsewhere'), path.join(out, 'H3', 'hunt', 'sneaky'))
const outside = old(put(path.join(T, 'elsewhere', `trap_cafebabe_r1_c1_00001_.mp4`), 30000), 5)
// a job output reached only through a junction: not counted, not cleared
junction(path.join(T, 'beyond'), path.join(out, 'H3', 'linked'))
const beyond = put(path.join(T, 'beyond', `${an}_c9_00001_.mp4`), 20000)
job({ kind: 'previews', projectId: A.id, name: `${an}x`, outputs: [{ kind: 'preview', candidate: 1, path: path.join(out, 'H3', 'linked', path.basename(beyond)), filename: path.basename(beyond), subfolder: 'H3/linked' }] })

// the data folder: a training, the voice engine, and a junction to a big folder (Incognito keeps such links)
put(path.join(data, 'trainings', 't1', 'still.png'), 3000)
put(path.join(data, 'voiceengine', 'python', 'lib.bin'), 4000)
junction(path.join(T, 'big'), path.join(data, 'shared'))
put(path.join(T, 'big', 'huge.bin'), 50000)

const settings = { outputFolder: '', privateFolder: 'IV Private', comfyOutputDir: '' }
let busy = []
const space = new Space({ studio: () => studio, baseDir: data, settings: () => settings, trash: trashTo(bin), busyJobs: () => busy, now: () => later })

// ---------- measuring ----------
const progress = []
const r = await space.measure({ days: 14, onProgress: (p) => progress.push(p) })
check('found ComfyUI’s output folder from the job records, without asking ComfyUI', path.resolve(r.output.root || '') === path.resolve(out), r.output.root)
check('this PC: no note', r.place === 'local' && r.note === null)
check('previews by kind: count and size', r.renders.kinds.preview.count === 9 && r.renders.kinds.preview.bytes === 1000 + 2000 + 3000 + 100 + 200 + 10 + 20 + 50 + 50, JSON.stringify(r.renders.kinds.preview))
check('finals and enhanced copies by kind', r.renders.kinds.final.count === 2 && r.renders.kinds.final.bytes === 5500 && r.renders.kinds.enhanced.count === 1 && r.renders.kinds.enhanced.bytes === 7000, JSON.stringify(r.renders.kinds))
const shotA = r.renders.shots.find((s) => s.id === A.id)
check('by shot: Lighthouse’s size and count', shotA?.bytes === 1000 + 2000 + 3000 + 5000 + 7000 && shotA.count === 5 && shotA.name === 'Lighthouse', JSON.stringify(shotA))
check('by shot: the biggest first', r.renders.shots[0].id === A.id)
check('by shot: what each could free', shotA.clearable.count === 2 && shotA.clearable.bytes === 4000, JSON.stringify(shotA.clearable))
check('a job output reached through a junction isn’t counted', !JSON.stringify(r).includes('c9_00001') && r.renders.total.count === 12, String(r.renders.total.count))
check('left behind: the old one counted, the fresh one not', r.renders.orphans.count === 1 && r.renders.orphans.bytes === 9000, JSON.stringify(r.renders.orphans))
const shared = r.data.parts.find((p) => p.id === 'shared')
check('data folder: a junction counts as a link, not what it leads to', shared && shared.bytes === 0 && shared.links === 1 && shared.linked && r.data.bytes < 50000, JSON.stringify(shared))
check('data folder: trainings and the voice engine', r.trainings.bytes === 3000 && r.trainings.label === 'Character trainings' && r.voiceEngine.bytes === 4000 && r.voiceEngine.label === 'Voice engine')
check('measuring said what it was doing', progress.length > 0 && progress[0].phase === 'renders')
check('clean-up totals', r.cleanups.losingTakes.count === 3 && r.cleanups.oldPreviews.count === 4 && r.cleanups.orphans.count === 1, JSON.stringify(r.cleanups))

// ---------- what each clean-up lists ----------
const names = async (list, opts) => (await space.plan(list, { days: 14, ...opts })).items.map((i) => i.name)
const losing = await names('losingTakes')
const oldOnes = await names('oldPreviews')
const left = await names('orphans')
const every = [...losing, ...oldOnes, ...left]
check('losing takes: not the picked one', losing.length === 3 && !losing.some((n) => n.includes(`${an}_c2_`)) && losing.includes(path.basename(b2.outputs[1].path)), losing.join(', '))
check('old previews of finished shots, never the picked take', oldOnes.length === 4 && oldOnes.includes(path.basename(b1.outputs[1].path)) && !oldOnes.some((n) => n.includes(`${an}_c2_`)), oldOnes.join(', '))
check('a file on an edit’s timeline is never offered', !every.includes(path.basename(onTimeline)))
check('another tool’s files in the same output folder are never listed', !theirs.some((t) => every.includes(path.basename(t))))
check('a shot that is rendering offers nothing', !every.some((n) => n.includes(C.id)))
check('left behind: only the file of a deleted shot', left.length === 1 && left[0] === path.basename(orphan) && !left.includes(path.basename(freshOrphan)), left.join(', '))
check('the normal space never lists Incognito’s files or counts its folder', !every.includes(path.basename(privateOne)) && !r.data.parts.some((p) => p.id === 'incognito'))
const incog = new Space({ studio: () => new Studio({ dataDir: path.join(data, 'incognito'), resourcesDir: RES, comfyUrl: 'http://127.0.0.1:9' }), baseDir: data, settings: () => settings, incognito: true, findRoot: async () => out, now: () => later })
const incogLeft = (await incog.plan('orphans')).items.map((i) => i.name)
check('Incognito lists only its own folder’s left-behind files', incogLeft.length === 1 && incogLeft[0] === path.basename(privateOne), incogLeft.join(', '))
check('a junction inside IV Studio’s folder is never followed', !every.includes(path.basename(outside)) && fs.existsSync(outside))
const fresh14 = new Space({ studio: () => studio, baseDir: data, settings: () => settings, now: () => Date.now() })
check('old previews: nothing newer than the days picked', (await fresh14.plan('oldPreviews', { days: 14 })).count === 0)
busy = [b2.id]
check('a run waiting in the queue is left out', !(await names('losingTakes')).includes(path.basename(b2.outputs[1].path)))
busy = []
const plan = await space.plan('project', { projectId: A.id, days: 14 })
check('one shot’s list says the count and size before anything happens', plan.count === 2 && plan.bytes === 4000 && plan.items.every((i) => i.where.startsWith('ComfyUI output/H3/hunt/') && i.shot === 'Lighthouse'), JSON.stringify(plan.items.map((i) => i.where)))
check('the window is never told a full path', !JSON.stringify(plan).toLowerCase().includes(path.basename(T).toLowerCase()))

// ---------- clearing ----------
const before = fs.readdirSync(path.join(out, 'H3', 'hunt')).length
const nothing = await space.clear('project', { projectId: A.id, days: 14, keys: ['o:0123456789abcdef', 'j:nope:x'] })
check('keys that aren’t on the fresh list move nothing', nothing.moved === 0 && nothing.skipped === 2 && fs.readdirSync(path.join(out, 'H3', 'hunt')).length === before && !fs.existsSync(bin))
const done = await space.clear('project', { projectId: A.id, days: 14, keys: plan.items.map((i) => i.key) })
const binned = fs.existsSync(bin) ? fs.readdirSync(bin).sort() : []
check('clearing a shot moves exactly its two losing takes to the Recycle Bin', done.moved === 2 && done.bytes === 4000 && binned.join('|') === [`${an}_c1_00001_.mp4`, `${an}_c3_00001_.mp4`].join('|'), binned.join(', '))
check('the picked take, the final and the enhanced copy stay', fs.existsSync(a1.outputs[1].path) && fs.existsSync(af.outputs[0].path) && !fs.existsSync(a1.outputs[0].path))
const rec = JSON.parse(fs.readFileSync(studio.jobFile(a1.id), 'utf8'))
check('the record keeps what went under trashed, with when', rec.outputs.length === 1 && rec.outputs[0].candidate === 2 && rec.trashed?.length === 2 && rec.trashed.every((o) => o.trashedAt && [1, 3].includes(o.candidate)), JSON.stringify(rec.trashed?.map((o) => o.candidate)))
const lib = studio.library().map((i) => i.file.path)
check('the Library stops showing the cleared takes and still has the rest', !lib.includes(a1.outputs[0].path) && !lib.includes(a1.outputs[2].path) && lib.includes(a1.outputs[1].path) && lib.includes(af.outputs[0].path) && lib.every((p) => !p || fs.existsSync(p) || p.includes('linked')))
check('another tool’s files are all still there', theirs.every((t) => fs.existsSync(t)))
const again = await space.plan('project', { projectId: A.id, days: 14 })
check('cleared once, nothing left to clear for that shot', again.count === 0)

const op = await space.plan('orphans')
const gone = await space.clear('orphans', { keys: op.items.map((i) => i.key) })
check('files left behind by a deleted shot go to the Recycle Bin', gone.moved === 1 && !fs.existsSync(orphan) && fs.readdirSync(bin).includes(path.basename(orphan)) && fs.existsSync(freshOrphan))

// a file the Recycle Bin refuses: said, and its record left as it was
const failing = new Space({ studio: () => studio, baseDir: data, settings: () => settings, trash: async () => { throw new Error('in use by another program') }, now: () => later })
const lp = await failing.plan('losingTakes')
const failedRun = await failing.clear('losingTakes', { keys: lp.items.map((i) => i.key) })
const rb2 = JSON.parse(fs.readFileSync(studio.jobFile(b2.id), 'utf8'))
check('a file that can’t move is reported and its record kept', failedRun.moved === 0 && failedRun.failed.length === lp.count && /another program/.test(failedRun.failed[0]?.error || '') && rb2.outputs.length === 2 && !rb2.trashed)
check('without a Recycle Bin nothing is cleared', await new Space({ studio: () => studio, baseDir: data, settings: () => settings }).clear('orphans', { keys: [] }).then(() => false, (e) => /isn’t available/.test(e.message)))

// ---------- a cloud ComfyUI ----------
const cloudStudio = new Studio({ dataDir: data, resourcesDir: RES, comfyUrl: 'https://pod.example.invalid', comfyToken: 'scratch-token' })
let asked = 0
cloudStudio.comfy.req = async () => (asked++, {})
const cloud = await new Space({ studio: () => cloudStudio, baseDir: data, settings: () => ({ ...settings, target: 'cloud' }), now: () => later }).measure()
check('a cloud ComfyUI: the page says it covers this PC only', cloud.place === 'cloud' && /this PC only/.test(cloud.note || ''), cloud.note)
check('a cloud ComfyUI is never asked anything', asked === 0)
const lan = await new Space({ studio: () => new Studio({ dataDir: data, resourcesDir: RES, comfyUrl: 'http://192.168.1.50:8188' }), baseDir: data, settings: () => settings, findRoot: async () => null, now: () => later }).measure()
check('ComfyUI on another computer: says only what this PC can reach counts', lan.place === 'other' && /another computer/.test(lan.note || '') && /this PC only/.test(lan.note || ''))

// ---------- the pieces ----------
check('nameId: the last shot id in a render’s name', nameId(`a_${A.id}_r1_c1_00001_.mp4`) === A.id && nameId('x_deadbeef_v2_final.mp4') === 'deadbeef' && nameId('ComfyUI_00001_.png') === null)
const u = usesOf([{ value: { a: `ivfile://local/?p=${encodeURIComponent('C:\\x\\y.mp4')}`, b: 'http://127.0.0.1:8188/view?filename=z_00001_.mp4&subfolder=H3', c: 'abcdef123456' } }, { value: { jobs: ['zzzzzzzz9999'] }, ids: false }])
check('usesOf: ivfile and ComfyUI addresses, ids only where they count', u.names.has('y.mp4') && u.names.has('z_00001_.mp4') && u.ids.has('abcdef123456') && !u.ids.has('zzzzzzzz9999'))
check('plainFileUnder: refuses a path through a junction', (await plainFileUnder(path.join(out, 'H3', 'hunt', 'sneaky', path.basename(outside)), out)) === null && !!(await plainFileUnder(a1.outputs[1].path, out)))
const stop = { stopped: true }
check('measuring can be stopped', await measureTree(data, { signal: stop }).then(() => false, (e) => e instanceof Stopped))

fs.rmSync(T, { recursive: true, force: true, maxRetries: 3 })
console.log(failed ? `${failed} failed, ${passed} passed` : `all ${passed} passed`)
process.exit(failed ? 1 : 0)
