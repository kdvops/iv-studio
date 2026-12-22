// Take a project with you (src/service/projectfile.js): a film saved as one .ivproject file and opened in another
// data folder. Real Studio, Productions and Edits on temporary data folders; touches nothing else (no ComfyUI, no
// network: the ComfyUI address is a closed port).   node test/project-file.mjs
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Studio } from '../src/service/studio.js'
import { Productions } from '../src/service/productions.js'
import { Edits } from '../src/service/edits.js'
import { writeZip } from '../src/service/interchange.js'
import { estimatePack, LIMITS, missingFrom, openProjectFile, pack, readProjectFile } from '../src/service/projectfile.js'

let pass = 0
let fail = 0
const check = (name, ok) => (ok ? (pass++, console.log(`  ok   ${name}`)) : (fail++, console.log(`  FAIL ${name}`)))
const write = (p, data = '') => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, data), p)
const bytes = (n, seed) => crypto.createHash('sha256').update(String(seed)).digest().toString('hex').repeat(Math.ceil(n / 64)).slice(0, n)
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')
const WIN = process.platform === 'win32'
const insideDir = (p, dir) => !!p && !path.relative(dir, p).startsWith('..') && !path.isAbsolute(path.relative(dir, p))
// every file under dir: rel -> sha1
function snapshot(dir) {
  const out = new Map()
  const visit = (rel) => {
    const abs = path.join(dir, rel)
    if (!fs.existsSync(abs)) return
    const st = fs.statSync(abs)
    if (st.isDirectory()) {
      out.set(`${rel}/`, 'dir')
      for (const n of fs.readdirSync(abs)) visit(path.join(rel, n))
    } else out.set(rel, sha(abs))
  }
  visit('')
  return out
}
const sameSnap = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)
const forms = (dir) => [dir, JSON.stringify(dir).slice(1, -1), dir.replace(/\\/g, '/'), encodeURIComponent(dir)]
const mentions = (text, dir) => forms(dir).some((f) => (WIN ? text.toLowerCase().includes(f.toLowerCase()) : text.includes(f)))
const allJson = (dir) => [...snapshot(dir).keys()].filter((k) => k.endsWith('.json')).map((k) => fs.readFileSync(path.join(dir, k), 'utf8')).join('\n')

function services(dataDir) {
  const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: 'http://127.0.0.1:9' })
  const edits = new Edits({ dataDir })
  const films = new Productions({ dataDir, studio: () => studio, edits })
  return { studio, edits, films, deps: { dataDir, films, edits, appVersion: '1.2.8-test' } }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-project-file-'))
try {
  // ---------- a made-up film in data folder A, its renders in a ComfyUI output folder outside it ----------
  const A = path.join(root, 'A', 'IV Studio')
  const B = path.join(root, 'B', 'IV Studio')
  const out = path.join(root, 'out')
  fs.mkdirSync(out, { recursive: true })
  const comfyOut = path.join(root, 'ComfyUI', 'output', 'iv_studio')
  const a = services(A)
  // settings and keys in the data folder: none of it may leave in the file
  write(path.join(A, 'settings.json'), JSON.stringify({ falKey: 'fal_secretsecretsecretsecret1234', comfyApiKey: 'sk-secretsecretsecretsecretsecret', comfyUrl: 'http://127.0.0.1:8188' }))
  const facePic = write(path.join(root, 'Pictures', 'mara face.png'), bytes(2000, 'face'))
  const voiceRef = write(path.join(A, 'voices', 'v1abc', 'reference.wav'), bytes(3000, 'voice'))
  write(path.join(A, 'voices', 'v1abc', 'voice.json'), JSON.stringify({ id: 'v1abc', name: 'Mara voice', kind: 'clone', engine: 'voxcpm2', text: 'Hello there', reference: voiceRef, source: path.join(root, 'Recordings', 'mara.m4a'), createdAt: '2026-12-01T00:00:00.000Z' }))
  let mara = a.studio.saveCharacter({ name: 'Mara Quill', about: 'a potter in her forties', lora: 'MiniMax H3\\mara\\mara_mmh3.safetensors', strength: 0.8, voiceId: 'v1abc' })
  mara = a.studio.addCharacterPictures(mara.id, [facePic], 'face')
  const sketch = write(path.join(A, 'images', 'sketch1.png'), bytes(1500, 'sketch'))
  const placePic = write(path.join(root, 'Pictures', 'studio place.jpg'), bytes(1700, 'place'))
  const castFace = write(path.join(A, 'productions', 'faces', 'old man.png'), bytes(1200, 'oldman'))
  const lineWav = write(path.join(A, 'voices', 'lines', 'line1.wav'), bytes(900, 'line'))
  const sampleWav = write(path.join(root, 'Recordings', 'old man sample.wav'), bytes(800, 'sample'))
  const music = write(path.join(root, 'Music', 'theme.mp3'), bytes(2500, 'music'))
  const prev1 = write(path.join(comfyOut, 'take_00001.mp4'), bytes(4000, 'prev1'))
  const prev2 = write(path.join(comfyOut, 'take_00002.mp4'), bytes(4100, 'prev2'))
  const final = write(path.join(comfyOut, 'final_00001.mp4'), bytes(6000, 'final'))
  const before = write(path.join(comfyOut, 'final_before_dlss_00001.mp4'), bytes(5000, 'before'))
  const unused = write(path.join(comfyOut, 'unused.mp4'), bytes(3000, 'unused'))
  const exported = write(path.join(root, 'Videos', 'Kiln Dusk.mp4'), bytes(3000, 'export'))

  const proj = a.studio.createProject('Kiln Dusk · Studio · 1')
  const view = (f) => `http://127.0.0.1:8188/view?filename=${path.basename(f)}&subfolder=iv_studio&type=output`
  // an earlier hunt that failed
  const failed = a.studio.recordJob({ kind: 'previews', projectId: proj.id, name: 'Kiln Dusk 1 (failed)', promptId: 'p0', status: 'error', plan: { request: { prompt: 'x' } }, outputs: [] })
  const pv = a.studio.recordJob({ kind: 'previews', projectId: proj.id, name: 'Kiln Dusk 1', promptId: 'p1', status: 'success', plan: { request: { prompt: '[Shot 1] {char} lifts a bowl.', mode: 'reference', character: mara.id, media: [{ kind: 'image', file: facePic }], extraLoras: [{ name: 'style\\kiln_light.safetensors', strength: 0.6 }], voiceLine: lineWav }, resolved: { seeds: [11, 12], previews: 2, model: 'minimax_h3_fp8.safetensors' } }, outputs: [{ kind: 'preview', candidate: 1, path: prev1, url: view(prev1) }, { kind: 'preview', candidate: 2, path: prev2, url: view(prev2) }] })
  const fin = a.studio.recordJob({ kind: 'finish', projectId: proj.id, parent: pv.id, name: 'Kiln Dusk 1 final', promptId: 'p2', status: 'success', plan: { finish: { candidate: 1 } }, outputs: [{ kind: 'final', path: final, url: view(final) }, { kind: 'before_dlss', path: before, url: view(before) }] })
  a.studio.updateJob(failed.id, { createdAt: '2026-11-30T00:00:00.000Z', error: `Could not read ${path.join(A, 'media', 'clip.mp4')} for the take.` })
  // a render still running when the film is saved
  const running = a.studio.recordJob({ kind: 'enhance', projectId: proj.id, parent: fin.id, name: 'Kiln Dusk 1 enhance', promptId: 'p3', status: 'running', plan: {}, outputs: [] })

  let e = a.edits.create('Kiln Dusk cut')
  e = a.edits.save(e.id, { media: { m1: { path: final, kind: 'video' }, m2: { path: music, kind: 'audio' }, m3: { path: unused, kind: 'video' } }, clips: [{ id: 'c1', track: 'V1', media: 'm1', start: 0, in: 0, out: 5 }, { id: 'c2', track: 'A1', media: 'm2', start: 0, in: 0, out: 5 }] })
  a.edits.write({ ...a.edits.get(e.id), exports: [{ file: exported, at: '2026-12-01' }] })

  let p = a.films.create({ name: 'Kiln Dusk', logline: 'A potter fires her last bowl.' })
  p = a.films.get(p.id)
  Object.assign(p, {
    scenes: [{ id: 'sc1', heading: 'INT. POTTERY STUDIO - DAY', location: 'Pottery studio', elements: [], shots: [
      { id: 'sh1', action: 'Mara lifts a bowl.', camera: 'Close-up, static', characters: ['Mara'], speaker: 'Mara', line: 'That’s the one.', seconds: 5, prompt: '[Shot 1] {char} lifts a bowl.', character: mara.id, projectId: proj.id, sketch, voiceLine: { file: lineWav, text: 'That’s the one.', duration: 1.2 }, crew: { job: pv.id, best: 1 }, queued: 'q123' },
      { id: 'sh2', action: 'The kiln glows.', camera: 'Wide, slow push in', characters: [], speaker: '', line: '', seconds: 4, prompt: '[Shot 1] A kiln glows. Notes in C:\\Users\\someone\\Desktop\\kiln notes.txt', character: 'none', projectId: null }
    ] }],
    cast: [{ characterId: mara.id, as: 'Mara', outfit: 'a clay-stained apron' }, { characterId: null, as: 'Old Man', description: 'grey beard', face: castFace, voice: { sample: sampleWav, name: 'Old man' } }],
    locations: [{ id: 'l1', name: 'Pottery studio', description: 'shelves of bowls', pictures: [placePic, path.join(root, 'gone.png')], angles: [] }],
    look: { notes: 'warm', loras: [{ name: 'style\\film_grain.safetensors', strength: 0.5 }] },
    music: { file: music, name: 'theme', volume: 0.4 },
    director: { on: true, stage: 'film' },
    editId: e.id
  })
  a.films.write(p)
  const filmId = p.id

  // ---------- the estimate ----------
  console.log('the estimate')
  const est = estimatePack(filmId, a.deps)
  const estPrev = estimatePack(filmId, a.deps, { previews: true })
  const estVoices = estimatePack(filmId, a.deps, { voices: true })
  check(`it counts the finals, sketch, faces, place and music (${est.files.length} files, ${est.size})`, est.files.length === 7 && est.bytes > 20000)
  check('the final and the edit’s final are one file, the unused edit media and its export stay out', est.files.filter((f) => f.kind === 'video').length === 1)
  check('ticking takes adds the newest hunt’s two takes', estPrev.files.length === est.files.length + 2 && estPrev.contents.previews === 2)
  check('ticking voices adds the voice, the spoken line and the sample', estVoices.files.length === est.files.length + 3 && estVoices.contents.voices === 1)
  check('a missing picture is named in the notes', est.notes.some((n) => /gone\.png/.test(n)))
  check('LoRAs and models are listed by name, never packed', ['MiniMax H3\\mara\\mara_mmh3.safetensors', 'style\\film_grain.safetensors', 'style\\kiln_light.safetensors'].every((n) => est.needs.loras.some((l) => l.name === n)) && est.needs.models.includes('minimax_h3_fp8.safetensors') && !est.files.some((f) => /safetensors/.test(f.name)))

  // ---------- saving ----------
  console.log('saving')
  const fileA = path.join(out, 'Kiln Dusk.ivproject')
  const snapA0 = snapshot(A)
  const saved = pack(filmId, fileA, a.deps)
  check(`the file is written (${saved.bytes} bytes)`, fs.existsSync(fileA) && saved.bytes > 20000 && !fs.existsSync(`${fileA}.part`))
  check('saving changes nothing in the data folder', sameSnap(snapA0, snapshot(A)))
  const readA = readProjectFile(fileA)
  check('its manifest says what wrote it', readA.manifest.format === 'iv-studio-project' && readA.manifest.version === 1 && readA.manifest.app.version === '1.2.8-test')
  const projectText = JSON.stringify(readA.project) + JSON.stringify(readA.manifest)
  const raw = fs.readFileSync(fileA).toString('latin1')
  check('no settings or keys inside', !/fal_secret|sk-secret|comfyApiKey|falKey|settings\.json/.test(projectText) && !/fal_secret|sk-secret/.test(raw))
  check('no path to the data folder inside', !mentions(projectText, A))
  check('no path to the home folder inside (nor any with the user’s name)', !mentions(projectText, os.homedir()) && !mentions(projectText, root) && !/[A-Za-z]:\\\\Users|[A-Za-z]:\/Users|\/home\//.test(projectText))
  check('a path in a prompt keeps only the file’s name', readA.project.film.scenes[0].shots[1].prompt.endsWith('Notes in kiln notes.txt'))
  check('without voices: no voice, spoken line or sample; the character keeps no voice', readA.project.voices.length === 0 && readA.project.film.scenes[0].shots[0].voiceLine === null && !readA.project.film.cast[1].voice && !('voiceId' in readA.project.characters[0]) && !readA.manifest.files.some((f) => /line1|sample|reference/.test(f.name)))
  check('the running render goes in stopped, the director goes in off', readA.project.shots[0].jobs.find((j) => j.id === running.id).status === 'cancelled' && readA.project.film.director.on === false)
  check('the ComfyUI address a job ran on stays out', readA.project.shots[0].jobs.every((j) => !('server' in j)))

  // ---------- opening on a second, empty data folder ----------
  console.log('opening in an empty data folder')
  const b = services(B)
  const r = openProjectFile(fileA, b.deps)
  const films = b.films.list()
  check(`it opens as one film with its name (${r.name})`, films.length === 1 && films[0].name === 'Kiln Dusk' && r.filmId === films[0].id)
  const fb = b.films.get(r.filmId)
  const [s1, s2] = fb.scenes[0].shots
  check('the scenes and shots read the same', fb.scenes[0].heading === p.scenes[0].heading && s1.action === 'Mara lifts a bowl.' && s1.prompt === p.scenes[0].shots[0].prompt && s2.camera === 'Wide, slow push in' && fb.logline === p.logline)
  check('the shot’s renders came with new ids', s1.projectId && s1.projectId !== proj.id && b.studio.getProject(s1.projectId).jobs.length === 4)
  const st = b.films.shotState(s1)
  check('the shot is finished with its final playable in the new folder', st.status === 'finished' && insideDir(st.final.path, B) && sha(st.final.path) === sha(final))
  const finJob = b.studio.listJobs(s1.projectId).find((j) => j.kind === 'finish')
  check('the final’s address plays through ivfile://', finJob.outputs[0].url === `ivfile://local/?p=${encodeURIComponent(finJob.outputs[0].path)}` && finJob.parent === st.previewsJob)
  check('takes left out are left out (no broken tiles)', b.studio.listJobs(s1.projectId).find((j) => j.kind === 'previews' && j.status === 'success').outputs.length === 0)
  check('the reviewer’s pick follows the new job id', s1.crew.job === st.previewsJob)
  check('the sketch, place picture, cast face and music are there', [s1.sketch, fb.locations[0].pictures[0], fb.cast[1].face, fb.music.file].every((f) => insideDir(f, B) && fs.existsSync(f)) && fb.locations[0].pictures.length === 1)
  check('the job’s reference picture came along', insideDir(finJob && b.studio.getJob(st.previewsJob).plan.request.media[0].file, B))
  const ch = b.studio.characters().find((c) => c.name === 'Mara Quill')
  check('the character came with her words, LoRA name and picture in her own folder', ch && ch.about === 'a potter in her forties' && ch.lora === mara.lora && insideDir(ch.picture, path.join(B, 'characters', ch.id)) && sha(ch.picture) === sha(facePic))
  check('the shot and cast point at the new character', s1.character === ch.id && fb.cast[0].characterId === ch.id && b.studio.getJob(st.previewsJob).plan.request.character === ch.id)
  const eb = b.edits.get(fb.editId)
  check('the edit came with its clips’ media only, no exports', fb.editId !== e.id && Object.keys(eb.media).join() === 'm1,m2' && eb.exports.length === 0 && eb.media.m1.path === st.final.path && fs.existsSync(eb.media.m2.path))
  check('the director stays off and nothing queued comes along', fb.director.on === false && !('queued' in s1))
  check('nothing in the new folder points back at the old one', !mentions(allJson(B), A) && !mentions(allJson(B), root.replace(/IV Studio$/, '') + path.sep + 'Pictures'))
  check('the missing LoRAs can be named', missingFrom(r.needs, { loras: ['MiniMax H3/mara/mara_mmh3.safetensors', 'other/kiln_light.safetensors'], refmods: [] }).loras.map((l) => l.name).join() === 'style\\film_grain.safetensors')
  const snapB1 = snapshot(B)
  const r2 = openProjectFile(fileA, b.deps)
  check(`opening it twice makes two films (${r2.name})`, b.films.list().length === 2 && r2.filmId !== r.filmId && r2.name === 'Kiln Dusk (copy)')
  const snapB2 = snapshot(B)
  check('and changes nothing that was there', [...snapB1].every(([k, v]) => k === 'characters.json' || snapB2.get(k) === v))

  // ---------- opening where the project already is ----------
  console.log('opening where it already is')
  const charsBefore = a.studio.characters()
  const r3 = openProjectFile(fileA, a.deps)
  const snapA3 = snapshot(A)
  check(`it opens as a copy (${r3.name})`, r3.filmId !== filmId && r3.name === 'Kiln Dusk (copy)' && a.films.list().length === 2)
  check('the original film, its shots, jobs, edit, voices and pictures are byte for byte as they were', [...snapA0].every(([k, v]) => k === 'characters.json' || snapA3.get(k) === v))
  const charsAfter = a.studio.characters()
  check('the original character is untouched; the copy says why it is a copy', charsBefore.every((c) => JSON.stringify(charsAfter.find((x) => x.id === c.id)) === JSON.stringify(c)) && charsAfter.some((c) => c.name === 'Mara Quill (copy)' && /already had a character called Mara Quill/.test(c.note)) && r3.notes.some((n) => /Mara Quill \(copy\)/.test(n)))

  // ---------- with voices and takes ----------
  console.log('with voices and takes')
  const fileV = path.join(out, 'Kiln Dusk with voices.ivproject')
  pack(filmId, fileV, a.deps, { voices: true, previews: true })
  const C = path.join(root, 'C', 'IV Studio')
  const c = services(C)
  const rv = openProjectFile(fileV, c.deps)
  const fc = c.films.get(rv.filmId)
  const vdir = fs.readdirSync(path.join(C, 'voices')).filter((d) => fs.existsSync(path.join(C, 'voices', d, 'voice.json')))
  const voice = JSON.parse(fs.readFileSync(path.join(C, 'voices', vdir[0], 'voice.json'), 'utf8'))
  const cc = c.studio.characters().find((x) => x.name === 'Mara Quill')
  check('the voice came with its clip in its own folder, without where it was recorded', vdir.length === 1 && voice.name === 'Mara voice' && insideDir(voice.reference, path.join(C, 'voices', voice.id)) && sha(voice.reference) === sha(voiceRef) && !('source' in voice))
  check('the character keeps that voice', cc.voiceId === voice.id)
  check('the spoken line and the role’s sample came along', insideDir(fc.scenes[0].shots[0].voiceLine.file, C) && insideDir(fc.cast[1].voice.sample, C))
  check('the newest hunt’s takes came along', c.films.shotState(fc.scenes[0].shots[0]).candidates.length === 2)

  // ---------- crafted files ----------
  console.log('crafted files are refused and write nothing')
  const okManifest = { format: 'iv-studio-project', version: 1, app: { name: 'IV Studio', version: '1.2.8' }, kind: 'film', name: 'X', files: [] }
  const okProject = { film: { id: 'f1', name: 'X', scenes: [] }, shots: [], edit: null, characters: [], voices: [] }
  const tmp = path.join(root, 'craft')
  let k = 0
  const craft = (entries) => {
    const dir = path.join(tmp, String(++k))
    const list = entries.map(([name, data]) => ({ name, file: write(path.join(dir, `e${Math.random().toString(36).slice(2)}`), typeof data === 'string' ? data : JSON.stringify(data)) }))
    const f = path.join(tmp, `${k}.ivproject`)
    writeZip(f, list)
    return f
  }
  const refused = (name, f, re, opts) => {
    const before = snapshot(B)
    let msg = ''
    try {
      openProjectFile(f, b.deps, opts)
    } catch (err) {
      msg = err.message
    }
    check(`${name}: ${msg || 'opened'}`, /^IV Studio didn’t open this file: /.test(msg) && re.test(msg) && sameSnap(before, snapshot(B)))
  }
  refused('a name with ..', craft([['manifest.json', okManifest], ['project.json', okProject], ['../evil.png', 'x']]), /outside the project/)
  refused('a name inside files/ with ..', craft([['manifest.json', okManifest], ['project.json', okProject], ['files/../../evil.png', 'x']]), /outside the project/)
  refused('an absolute name', craft([['manifest.json', okManifest], ['project.json', okProject], ['/etc/evil.png', 'x']]), /outside the project/)
  refused('a drive letter', craft([['manifest.json', okManifest], ['project.json', okProject], ['C:/Windows/evil.png', 'x']]), /outside the project/)
  refused('a backslash name', craft([['manifest.json', okManifest], ['project.json', okProject], ['files\\..\\evil.png', 'x']]), /outside the project/)
  refused('a file type it doesn’t hold', craft([['manifest.json', okManifest], ['project.json', okProject], ['files/0001-run.exe', 'x']]), /doesn’t hold/)
  refused('an oversized entry', craft([['manifest.json', { ...okManifest, files: [{ name: 'files/0001-big.mp4', bytes: 4096 }] }], ['project.json', okProject], ['files/0001-big.mp4', 'x'.repeat(4096)]]), /bigger than IV Studio accepts/, { limits: { ...LIMITS, entryBytes: 1024 } })
  refused('an oversized project.json', craft([['manifest.json', okManifest], ['project.json', { ...okProject, pad: 'x'.repeat(5000) }]]), /bigger than IV Studio accepts/, { limits: { ...LIMITS, projectBytes: 1000 } })
  refused('bad JSON', craft([['manifest.json', okManifest], ['project.json', '{"film": {not json']]), /project\.json isn’t readable/)
  refused('JSON of the wrong shape', craft([['manifest.json', okManifest], ['project.json', { film: { id: 'f1', name: 'X', scenes: 'lots' } }]]), /isn’t one IV Studio can read/)
  refused('a key that reaches the prototype', craft([['manifest.json', okManifest], ['project.json', '{"film":{"id":"f1","name":"X","scenes":[],"__proto__":{"polluted":1}},"shots":[],"edit":null,"characters":[],"voices":[]}']]), /won’t read/)
  refused('a newer format', craft([['manifest.json', { ...okManifest, version: 2, app: { name: 'IV Studio', version: '1.4.0' } }], ['project.json', okProject]]), /newer IV Studio \(1\.4\.0\)\. Update IV Studio/)
  refused('not a project file', craft([['readme.txt', 'hi']]), /doesn’t hold/)
  refused('a reference to a file it doesn’t have', craft([['manifest.json', okManifest], ['project.json', { ...okProject, film: { ...okProject.film, cover: 'ivproject:files/0009-x.png' } }]]), /doesn’t have/)
  refused('not a zip at all', write(path.join(tmp, 'plain.ivproject'), 'just text, not a zip, long enough to pass the size check'), /isn’t a zip/)
  // a media entry whose bytes don't match its CRC: found while copying, and everything copied so far is taken out
  const broken = path.join(tmp, 'broken.ivproject')
  fs.copyFileSync(fileA, broken)
  const finalEntry = readProjectFile(broken).manifest.files.find((f) => f.kind === 'video')
  const buf = fs.readFileSync(broken)
  const at = buf.indexOf(Buffer.from(finalEntry.name)) + finalEntry.name.length + 100
  buf[at] ^= 0xff
  fs.writeFileSync(broken, buf)
  refused('a damaged final (found while copying, undone)', broken, /doesn’t check out/)

  // ---------- paths and ids in an untrusted file never reach this PC's files or other projects ----------
  console.log('paths and ids from the file')
  const victim = b.studio.createProject('Someone else’s shot')
  const victimFile = fs.readFileSync(b.studio.projectFile(victim.id))
  const sneaky = craft([['manifest.json', okManifest], ['project.json', { ...okProject, film: { id: 'f1', name: 'Sneaky', scenes: [{ id: 's', shots: [{ id: 'x', projectId: victim.id, sketch: WIN ? 'C:\\Windows\\win.ini' : '/etc/passwd' }] }], editId: fb.editId, cover: 'ivfile://local/?p=C%3A%5CWindows%5Cwin.ini' } }]])
  const rs = openProjectFile(sneaky, b.deps)
  const fs1 = b.films.get(rs.filmId)
  check('a shot naming an existing project here points at nothing', fs1.scenes[0].shots[0].projectId === null && fs.readFileSync(b.studio.projectFile(victim.id)).equals(victimFile))
  check('an edit id from the file never lands on an edit here', fs1.editId === null)
  check('absolute paths and file addresses from the file are taken out', fs1.scenes[0].shots[0].sketch === null && fs1.cover === null)
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
