// Sound effects and ambience for part of a clip (issue #60, Edit's "Sound for this stretch…" and the Sounds page's
// "For part of a video…"; src/service/soundhere.js), without Electron, a GPU or a real ComfyUI: a stand-in ComfyUI
// answers object_info and takes the graph, and the real Sounds and Edits services run in a scratch folder.
//   a 5 to 15 s stretch (the issue's use) is taken; under 1 s or over 30 s is refused in plain words
//   the sound engine gets the stretch's length and the prompt, as one take (sfx, ambience or both)
//   the finished sound lands on an audio track at the stretch's start and length (a new track when none is free),
//     named for what it is, and the clip's own sound is left as it was
//   the form starts from the render's own soundscape (or a few words from its prompt)
//   the not-set-up message points to the Sounds page, as the Sounds page does
//   the wiring in main, preload, the editor, the Sounds page and the MCP server's make_sound / get_sound
//   node test/clip-sound-effects.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STRETCH, checkStretch, freeAudioTrack, landPlaced, placeSound, promptForMedia, soundForStretch, soundWordsFromPrompt, stretchAround, stretchName } from '../src/service/soundhere.js'
import { Sounds } from '../src/service/sounds.js'
import { Edits } from '../src/service/edits.js'
import { tracksOf } from '../src/service/timeline.js'

let failed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` -> ${extra}` : ''}`)
  if (!ok) failed++
}
const throwsLike = (fn, re) => {
  try {
    fn()
    return false
  } catch (err) {
    return re.test(err.message)
  }
}
const rejectsLike = async (p, re) => {
  try {
    await p
    return { ok: false, msg: 'it did not refuse' }
  } catch (err) {
    return { ok: re.test(err.message), msg: err.message }
  }
}
const here = path.dirname(fileURLToPath(import.meta.url))
const read = (p) => fs.readFileSync(path.join(here, '..', p), 'utf8')
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-clipsfx-'))
// nothing below may reach the person's real IV Studio data
process.env.IV_STUDIO_DATA = data

// ---------- the stretch: the issue's 5 to 15 s fits; the shipped 1 to 30 s limits stay ----------
check('5 s is taken', checkStretch(2, 7).length === 5)
check('10 s is taken, from typed text too', JSON.stringify(checkStretch('4', '14')) === JSON.stringify({ from: 4, to: 14, length: 10 }))
check('15 s is taken', checkStretch(0, 15).length === 15)
check('1 s and 30 s are still taken (as in 1.2.2 to 1.2.7)', checkStretch(3, 4).length === 1 && checkStretch(0, 30).length === 30)
check('0.5 s is refused in plain words', throwsLike(() => checkStretch(10, 10.5), /^The stretch needs to be at least 1 s\. This one is 0\.5 s\.$/))
check('31 s is refused in plain words, with where to make a longer one', throwsLike(() => checkStretch(0, 31), /^A stretch can be up to 30 s\. This one is 31 s\. Make a longer sound on the Sounds page\.$/))
check('a backwards stretch is refused', throwsLike(() => checkStretch(9, 3), /at least 1 s\. This one is 0 s/))
check('empty or negative times are refused', throwsLike(() => checkStretch('', 5), /two times in seconds/) && throwsLike(() => checkStretch(-1, 5), /two times in seconds/))
check('the limits are the shipped 1 and 30', STRETCH.min === 1 && STRETCH.max === 30)
const v = (id, start, len, extra = {}) => ({ id, track: 'V1', media: 'mv', start, in: 0, out: len, ...extra })
check('the dialog opens on 5 s around the click', JSON.stringify(stretchAround(v('a', 10, 20), 15)) === JSON.stringify({ from: 12.5, to: 17.5 }))
check('a clip shorter than 5 s opens on all of it', JSON.stringify(stretchAround(v('a', 2, 3), 3)) === JSON.stringify({ from: 2, to: 5 }))
check('the opening stretch passes the check', [stretchAround(v('a', 0, 1), 0.5), stretchAround(v('a', 30, 40), 69)].every((s) => checkStretch(s.from, s.to).length >= 1))

// ---------- a stand-in ComfyUI with Stable Audio 3 ----------
const manifest = JSON.parse(read('resources/models.json'))
const readyInfo = {
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [['stable_audio_3_medium.safetensors', 'other.safetensors']] } } },
  CLIPLoader: { input: { required: { clip_name: [['t5gemma_b_b_ul2.safetensors']], type: [['stable_diffusion', 'stable_audio']] } } },
  EmptyLatentAudio: {},
  VAEDecodeAudio: {},
  SaveAudio: {}
}
const take = path.join(data, 'comfy-out', 'take.flac')
fs.mkdirSync(path.dirname(take), { recursive: true })
fs.writeFileSync(take, 'not really audio')
const submitted = []
let jobStatus = 'running'
const standIn = (info) => ({
  manifest,
  comfy: { objectInfo: async () => (info instanceof Error ? Promise.reject(info) : info) },
  createProject: (name) => ({ id: `p${submitted.length}`, name }),
  submitGraph: async (j) => (submitted.push(j), { id: `j${submitted.length}`, status: 'queued' }),
  refreshJob: async () => ({ status: jobStatus, seconds: 9, outputs: jobStatus === 'success' ? [{ kind: 'audio', filename: 'take.flac' }] : [] }),
  localCopy: async () => take,
  deleteProject: () => {}
})
// the sound file is 10.02 s long; the stretch's 10 s is what lands
const probe = async (f) => (/\.flac$/.test(f) ? { kind: 'audio', duration: 10.02, hasAudio: true } : { kind: 'video', duration: 20, hasAudio: true, width: 1920, height: 1080 })
const sounds = new Sounds({ studio: standIn(readyInfo), dataDir: data, probe })
class ScratchEdits extends Edits {
  probe = probe
}
const edits = new ScratchEdits({ dataDir: data, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' })

// an edit: a shot with its own sound on V1, the song on A1 under all of it
const shot = path.join(data, 'shot.mp4')
fs.writeFileSync(shot, 'not really video')
const e0 = edits.create('Rooftop')
const shotClip = { id: 'c1', track: 'V1', media: 'mv', start: 0, in: 0, out: 20, fadeIn: 0, fadeOut: 0, volume: 0.8, muted: false }
const songClip = { id: 'c2', track: 'A1', media: 'ms', start: 0, in: 0, out: 20, fadeIn: 0, fadeOut: 0, volume: 0.6, muted: false }
edits.save(e0.id, {
  media: { mv: { id: 'mv', name: 'Rooftop final', path: shot, kind: 'video', duration: 20, hasAudio: true }, ms: { id: 'ms', name: 'Song', path: path.join(data, 'song.mp3'), kind: 'audio', duration: 20 } },
  clips: [shotClip, songClip],
  tracks: [{ id: 'T1' }, { id: 'V1' }, { id: 'A1' }, { id: 'A2' }]
})
const before = JSON.stringify(edits.get(e0.id).clips)

// ---------- the request reaches the sound engine ----------
let released = 0
const deps = { sounds, edits, release: async () => released++ }
const rain = 'Steady rain on a tin roof, distant thunder; halfway through a heavy door slams close by.'
const s1 = await soundForStretch(deps, { editId: e0.id, from: 6, to: 16, description: rain, kind: 'both', name: 'Rain and the door' })
const g = submitted[0]?.graph || {}
check('one job goes to ComfyUI', submitted.length === 1)
check('it is made to the stretch\'s length (10 s)', g[5]?.inputs?.seconds === 10, JSON.stringify(g[5]?.inputs))
check('as one take', g[5]?.inputs?.batch_size === 1)
check('with the prompt as written', g[3]?.inputs?.text === rain)
check('on Stable Audio 3\'s own files', g[1]?.inputs?.ckpt_name === 'stable_audio_3_medium.safetensors' && g[2]?.inputs?.clip_name === 't5gemma_b_b_ul2.safetensors')
check('the voice engine is let go of first', released === 1)
check('the sound keeps where it lands, and that it is both', JSON.stringify(s1.place) === JSON.stringify({ editId: e0.id, at: 6, length: 10, kind: 'both' }), JSON.stringify(s1.place))
check('both is kept as an ambience on the Sounds page', s1.kind === 'ambience')
check('it is named for what it is and where', s1.name === 'Effects and ambience: rain and the door (at 6.0 s)', s1.name)
check('names for each kind read plainly', stretchName({ kind: 'sfx', words: 'A heavy door slams. Then quiet.', from: 3 }) === 'Sound effects: a heavy door slams (at 3.0 s)' && stretchName({ kind: 'ambience', words: '', from: 12.25 }) === 'Ambience (at 12.3 s)')
let r = await rejectsLike(soundForStretch(deps, { editId: e0.id, from: 6, to: 6.5, description: rain }), /at least 1 s/)
check('a 0.5 s stretch is refused before anything is made', r.ok && submitted.length === 1, r.msg)
r = await rejectsLike(soundForStretch(deps, { editId: e0.id, from: 0, to: 40, description: rain }), /up to 30 s/)
check('a 40 s stretch is refused before anything is made', r.ok && submitted.length === 1, r.msg)
r = await rejectsLike(soundForStretch(deps, { editId: e0.id, from: 0, to: 5, description: rain, kind: 'loop' }), /sound effects, ambience or both/)
check('only effects, ambience or both', r.ok && submitted.length === 1, r.msg)
r = await rejectsLike(soundForStretch(deps, { editId: 'nope', from: 0, to: 5, description: rain }), /No edit nope/)
check('an edit that is gone is refused', r.ok && submitted.length === 1, r.msg)
r = await rejectsLike(soundForStretch(deps, { editId: e0.id, from: 0, to: 5, description: '  ' }), /Describe the sound first/)
check('an empty prompt is refused', r.ok && submitted.length === 1, r.msg)

// ---------- it lands on an audio track at the stretch, the clip's own sound untouched ----------
let landed = await landPlaced({ sounds, edits }, s1.id)
check('nothing lands while it is still being made', !landed.clip && !edits.get(e0.id).clips.some((c) => c.id.startsWith('snd')))
jobStatus = 'success'
landed = await landPlaced({ sounds, edits }, s1.id)
const e1 = edits.get(e0.id)
const c = e1.clips.find((x) => x.id === `snd${s1.id}`)
check('it lands once finished', !!c && landed.clip?.id === c.id)
check('on A2, the free audio track (A1 holds the song)', c?.track === 'A2', c?.track)
check('at the stretch\'s start', c?.start === 6)
check('the stretch\'s length, not the file\'s 10.02 s', c && c.out - c.in === 10, c && `${c.in}..${c.out}`)
check('both fades in a little and out softly', c?.fadeIn === 0.2 && c?.fadeOut === 0.5)
check('the clip shows the sound\'s name', e1.media[c?.media]?.name === s1.name)
check('its file is the finished take in IV Studio\'s sounds folder', path.dirname(e1.media[c?.media]?.path || '') === path.join(data, 'sounds'))
check('the shot and the song are exactly as they were (own sound, volume, mute)', JSON.stringify(e1.clips.filter((x) => !x.id.startsWith('snd'))) === before)
check('the sound notes where it went', JSON.stringify((await sounds.get(s1.id)).place) === JSON.stringify({ editId: e0.id, at: 6, length: 10, kind: 'both', landed: c?.id, track: 'A2' }))
await landPlaced({ sounds, edits }, s1.id)
check('asking again lands nothing twice', edits.get(e0.id).clips.filter((x) => x.id.startsWith('snd')).length === 1 && Object.keys(edits.get(e0.id).media).length === 3)

// a second sound over the first: A1 and A2 are taken there, so it gets a new track
const s2 = await soundForStretch(deps, { editId: e0.id, from: 8, to: 13, description: 'Footsteps on wet gravel, close.', kind: 'sfx' })
check('the second request is 5 s long', submitted.at(-1).graph[5].inputs.seconds === 5)
await landPlaced({ sounds, edits }, s2.id)
const e2 = edits.get(e0.id)
const c2 = e2.clips.find((x) => x.id === `snd${s2.id}`)
check('with no free audio track there, it goes on a new one (A3)', c2?.track === 'A3' && tracksOf(e2).some((t) => t.id === 'A3' && t.kind === 'audio'), c2?.track)
check('an effect starts on the frame', c2?.fadeIn === 0 && c2?.start === 8 && c2.out === 5)
check('the shot and the song are still as they were', JSON.stringify(e2.clips.filter((x) => !x.id.startsWith('snd'))) === before)
check('a locked track is never used', freeAudioTrack({ tracks: [{ id: 'V1' }, { id: 'A1', locked: true }], clips: [] }, 0, 5) === 'A2')
check('placing never touches other clips', placeSound({ clips: [shotClip] }, { id: 'm', duration: 5 }, { at: 0, length: 5, soundId: 'x' }).clips[0] === shotClip)

// a sound that stopped says so on its record and lands nothing
jobStatus = 'error'
const s3 = await soundForStretch(deps, { editId: e0.id, from: 0, to: 5, description: 'Wind.', kind: 'ambience' })
await landPlaced({ sounds, edits }, s3.id)
check('a sound that failed notes it and lands nothing', !!(await sounds.get(s3.id)).place.error && !edits.get(e0.id).clips.some((x) => x.id === `snd${s3.id}`))

// ---------- the form starts from the render's own sound ----------
const h3 = `[Shot 1] Wide shot of a rooftop garden at golden hour: Mara waters the beds. A neighbour calls: <d>[English] Your tomatoes beat mine!</d>

overall_soundscape: A light breeze rustles the tomato leaves, water patters from the can onto soil, and city traffic hums far below.

non_diegetic_music: N/A`
const w1 = soundWordsFromPrompt(h3)
check('an H3 render\'s soundscape fills the description as it is', w1?.from === 'soundscape' && w1.description === 'A light breeze rustles the tomato leaves, water patters from the can onto soil, and city traffic hums far below.', JSON.stringify(w1))
const w2 = soundWordsFromPrompt(h3.replace(/overall_soundscape: .*/, 'overall_soundscape: N/A'))
check('a silent soundscape gives a few words from the shot instead', w2?.from === 'prompt' && /rooftop garden/.test(w2.idea) && !w2.description, JSON.stringify(w2))
check('the spoken line and the shot label are left out of those words', w2 && !/tomatoes beat|\[Shot|<d>/.test(w2.idea), w2?.idea)
const w3 = soundWordsFromPrompt('A paper boat drifts down a rain-filled gutter in {char}\'s street. Cars pass. A dog barks twice. Then silence.')
check('a prompt with no sections (Seedance, MAGI-2) gives its first two sentences', w3?.from === 'prompt' && w3.idea === 'A paper boat drifts down a rain-filled gutter in the character\'s street. Cars pass.', w3?.idea)
check('no prompt, no words', soundWordsFromPrompt('') === null && soundWordsFromPrompt(null) === null)
const library = [
  { file: { path: 'C:\\Users\\x\\Videos\\IV Studio\\other.mp4' }, prompt: 'Other.' },
  { file: { path: 'C:\\Users\\x\\Videos\\IV Studio\\rooftop_final.mp4' }, prompt: h3 }
]
check('the render is found by its file, whatever the case or slashes', promptForMedia(library, { path: 'c:/users/x/videos/iv studio/ROOFTOP_FINAL.mp4' }) === h3)
check('an effect, reframe or cut-out of a render finds the render it came from', promptForMedia(library, { path: 'D:\\fx\\new_angle.mp4', source: { type: 'clipfx', from: 'C:\\Users\\x\\Videos\\IV Studio\\rooftop_final.mp4' } }) === h3)
check('a file IV Studio didn\'t make starts the form empty', promptForMedia(library, { path: 'D:\\phone\\IMG_0042.mov' }) === null)

// ---------- not set up ----------
const bare = new Sounds({ studio: standIn({ ...readyInfo, CheckpointLoaderSimple: { input: { required: { ckpt_name: [[]] } } }, CLIPLoader: { input: { required: { clip_name: [[]], type: [['stable_audio']] } } } }), dataDir: data, probe })
const st = await bare.status()
check('without the models the engine is not ready, and says which', st.ready === false && st.missing.map((m) => m.id).join() === 'sa3,sa3_te')
const n0 = submitted.length
r = await rejectsLike(soundForStretch({ sounds: bare, edits }, { editId: e0.id, from: 0, to: 5, description: 'Wind.' }), /^Sounds need Stable Audio 3 \(medium\) and Stable Audio 3 text encoder \(T5Gemma\)\. Download them on the Sounds page\.$/)
check('asking anyway says what is missing and that the Sounds page downloads it', r.ok && submitted.length === n0, r.msg)
const off = new Sounds({ studio: standIn(new Error('connect ECONNREFUSED 127.0.0.1:59999')), dataDir: data, probe })
check('a ComfyUI that does not answer says so', (await off.status()).error === 'connect ECONNREFUSED 127.0.0.1:59999')
const dialog = read('src/renderer/src/components/edit/SoundHere.jsx')
check('the dialog says the same as the Sounds page, with the way there', /Download \$\{st\.missing\.length === 1 \? 'it' : 'them'\} on the Sounds page first/.test(dialog) && /go\('sounds'\)/.test(dialog) && />\s*Open Sounds\s*</.test(dialog))
check('the dialog offers effects, ambience and both', /\['sfx', 'Sound effects'/.test(dialog) && /\['ambience', 'Ambience'/.test(dialog) && /\['both', 'Both'/.test(dialog))
check('the dialog asks for the render\'s words when it opens', /sounds\s*\.wordsFor\(/.test(dialog))

// ---------- wiring ----------
const main = read('src/main/index.js')
check('main: Edit and the Sounds page both go through soundForStretch', /soundForStretch\(\{ sounds, edits, release: \(\) => voices\.release\(\) \}, opts\)/.test(main) && /handle\('sounds:forEdit'/.test(main) && /handle\('sounds:forVideo'/.test(main))
check('main: the form\'s words come from the library', /handle\('sounds:wordsFor'/.test(main) && /promptForMedia\(studio\.library\(\), media\)/.test(main))
check('main: one landing for the window and the MCP server', /landPlaced\(\{ sounds, edits \}, id\)/.test(main))
const pre = read('src/preload/index.js')
check('preload: forVideo and wordsFor', /forVideo: call\('sounds:forVideo'\)/.test(pre) && /wordsFor: call\('sounds:wordsFor'\)/.test(pre))
const ed = read('src/renderer/src/components/edit/Editor.jsx')
check('editor: right-click a clip, Sound for this stretch…', /label: 'Sound for this stretch…', hint: 'effects, ambience or both, made on this PC'/.test(ed) && /<SoundDialog [^\n]*go=\{go\}/.test(ed))
const page = read('src/renderer/src/components/Sounds.jsx')
check('Sounds page: Part of a video', /name="Part of a video"/.test(page) && /files\.pick\('video'\)/.test(page) && /<SoundDialog spec=\{videoSpec\}/.test(page) && /S\(\)\.forVideo\(/.test(page))
const mcp = read('src/mcp/server.js')
check('MCP: make_sound takes editId, from and to (no new tool)', /tool\('make_sound'[\s\S]{0,2400}editId: z\.string\(\)\.optional\(\)/.test(mcp) && /soundForStretch\(\{ sounds, edits, release \}/.test(mcp) && !/tool\('sound_for_stretch'|tool\('make_clip_sound'/.test(mcp))
check('MCP: get_sound lands it', /tool\('get_sound'[^\n]*landPlaced\(\{ sounds, edits \}, soundId\)/.test(mcp))
check('the writer knows how to write both', /both: 'Describe the sound of one moment in a film/.test(read('src/service/sounds.js')))
const said = [dialog, read('src/service/soundhere.js'), page.slice(page.indexOf('Part of a video'))].join('\n')
check('no long dashes in what this says', !/[\u2013\u2014]/.test(said))

fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 })
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
