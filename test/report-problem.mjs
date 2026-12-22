// Report a problem (src/service/report.js): the text file a person can read and attach to a GitHub issue. Checks what
// it holds (versions, the graphics card, ComfyUI, node packs, models, the last failed render and both explanations) and,
// above all, what it never holds: addresses, keys, tokens, prompts, character and project names, the user name and home
// folder. Stand-in ComfyUI only: nothing renders, nothing is sent anywhere.
//   node test/report-problem.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Comfy } from '../src/service/comfy.js'
import { Studio } from '../src/service/studio.js'
import { buildReport, failedJob, folderVersion, jobSettings, LEFT_OUT, makeReport, osName, privateValues, reportFileName, scrub } from '../src/service/report.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}
const GB = 1024 ** 3
const HOME = os.homedir()
let USER = ''
try {
  USER = os.userInfo().username
} catch {}
const lacks = (text, s) => !String(text).toLowerCase().includes(String(s).toLowerCase())

// ---------- 1. scrub() on its own ----------
{
  const home = 'C:\\Users\\Zed Testperson'
  const o = { home, user: 'zedtest', secrets: ['comfyui-0a1b2c3d4e5f6a7b8c9d', 'Lighthouse at dusk with gulls'] }
  const t = (s) => scrub(s, o)
  check('an address goes, query string and all', t('ComfyUI is not running at http://192.168.1.44:8188/prompt?token=abc') === 'ComfyUI is not running at <address>', t('ComfyUI is not running at http://192.168.1.44:8188/prompt?token=abc'))
  check('a bare IP address and port go', lacks(t('connect ECONNREFUSED 10.0.0.5:8188'), '10.0.0.5'))
  check('a cloud tunnel host goes', lacks(t('abc123-8188.proxy.runpod.net did not answer'), 'runpod.net'))
  check('localhost and its port go', lacks(t('localhost:8188 refused'), '8188'))
  check('a key saved in settings goes, wherever it shows up', lacks(t('X-API-Key: comfyui-0a1b2c3d4e5f6a7b8c9d was refused'), '0a1b2c3d'))
  check('key-shaped strings go (OpenAI, Hugging Face, GitHub, JWT)', ['sk-proj-AbCdEf1234567890ZYXwvu', 'hf_AbCdEfGhIjKlMnOpQrStUv', 'ghp_abcdefghijklmnopqrstuvwxyz0123', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlLXNpZ25hdHVyZQ'].every((k) => lacks(t(`error: ${k} rejected`), k)))
  check('a 32-character hex key goes (Civitai)', lacks(t('key 0123456789abcdef0123456789abcdef'), '0123456789abcdef0123'))
  check('a random token goes', lacks(t('session Zq8xT2mN9pL4vR7wK1yB5cD3 expired'), 'Zq8xT2mN9pL4vR7wK1yB5cD3'))
  check('Bearer and key=value go, the label stays', /Bearer <redacted>/.test(t('Authorization: Bearer abcDEF123456789xyz')) && /api_key=<redacted>/.test(t('api_key=hunter2hunter2')) && /password: <redacted>/.test(t('password: hunter2')))
  check('the home folder becomes <home>, however it is written', t(`${home}\\ComfyUI\\models`) === '<home>\\ComfyUI\\models' && t('c:/users/zed testperson/ComfyUI') === '<home>/ComfyUI' && t('C:\\\\Users\\\\Zed Testperson\\\\x.json') === '<home>\\\\x.json')
  check('someone else’s user folder loses its name, spaces and all', t('D: and C:\\Users\\Jo Smith\\Documents\\a.png') === 'D: and C:\\Users\\<user>\\Documents\\a.png', t('C:\\Users\\Jo Smith\\Documents\\a.png'))
  check('a Mac or Linux home loses its name', t('at /Users/jsmith/ComfyUI and /home/jsmith/x') === 'at /Users/<user>/ComfyUI and /home/<user>/x')
  check('the account name on its own goes', t('owner zedtest, group users') === 'owner <user>, group users')
  check('a prompt (saved as private) goes', lacks(t("CLIPTextEncode: text 'Lighthouse at dusk with gulls' too long"), 'Lighthouse at dusk'))
  check('an e-mail address goes', lacks(t('contact jo@example.com'), 'jo@example.com'))
  check('model file names, versions and words stay', t('minimax_h3_fl2va_pruned_int8_convrot.safetensors, ComfyUI 0.49.1, PyTorch 2.12.1+cu130, driver 581.57') === 'minimax_h3_fl2va_pruned_int8_convrot.safetensors, ComfyUI 0.49.1, PyTorch 2.12.1+cu130, driver 581.57')
  check('ordinary words around a short private word stay ("Max" in MiniMax)', scrub('MiniMax H3 and Max', { secrets: ['Max'] }) === 'MiniMax H3 and <left out>')
  check('nothing in, nothing out', scrub(null) === '' && scrub(undefined) === '')
}

// ---------- 2. privateValues() and the settings of a render ----------
{
  const settings = { comfyUrl: 'http://10.1.2.3:8188', comfyApiKey: 'comfyui-sealed', userName: 'Zed Testperson', agentName: 'Hades', openaiHeaders: { 'X-Thing': 'header-secret' }, hardware: { gpus: [{ name: 'NVIDIA GeForce RTX 4090' }] }, speed: 'low', amdCrashGuard: true, cloud: { url: 'https://my-app.modal.run' } }
  const v = privateValues({ settings })
  check('keys, addresses, names and headers from settings are private', ['http://10.1.2.3:8188', '10.1.2.3:8188', 'comfyui-sealed', 'Zed Testperson', 'Hades', 'header-secret', 'https://my-app.modal.run'].every((x) => v.includes(x)), JSON.stringify(v))
  check('IV Studio’s own records are not (the graphics card a saved scan names, a speed preset)', !v.includes('NVIDIA GeForce RTX 4090') && !v.includes('low'))
  const job = { name: 'Lighthouse test', plan: { engine: 'h3', request: { mode: 'frames', prompt: 'A keeper walks the cliffs. The gulls circle overhead in the wind.', character: 'zephyrine', voiceLine: 'Hello there, keeper', media: [{ kind: 'image', file: 'iv_studio/beach.png' }], seed: 42, megapixels: 0.4, sampler: 'euler', textEncoder: 'qwen3vl_32b.safetensors' }, resolved: { width: 832, height: 480, frames: 121, seeds: [42, 1042], model: 'H3' } } }
  const jv = privateValues({ job })
  check('everything typed for a render is private (prompt, its sentences, voice line, file names, job name)', ['A keeper walks the cliffs. The gulls circle overhead in the wind.', 'The gulls circle overhead in the wind', 'Hello there, keeper', 'iv_studio/beach.png', 'Lighthouse test', 'zephyrine'].every((x) => jv.includes(x)), JSON.stringify(jv))
  check('choices from a list are not (mode, sampler, the kind of a picture)', !jv.includes('frames') && !jv.includes('euler') && !jv.includes('image'))
  const s = jobSettings(job)
  const shown = Object.fromEntries(s.lines)
  check('the settings shown are choices and numbers', shown.mode === 'frames' && shown.seed === '42' && shown.megapixels === '0.4' && shown.sampler === 'euler' && shown['made: width'] === '832' && shown['made: seeds'] === '42, 1042' && shown.engine === 'h3', JSON.stringify(s.lines))
  check('pictures are counted, never named', shown.media === '1 (1 image)')
  check('the prompt, character and voice line are said to be there, never what they are', s.has.join() === 'a character,a voice line,a prompt' && !JSON.stringify(s.lines).includes('keeper') && !JSON.stringify(s.lines).includes('zephyrine'))
  check('with model names left out, a picked text encoder is too', Object.fromEntries(jobSettings(job, { models: false }).lines).textEncoder === '(model name left out)')
  const odd = jobSettings({ plan: { request: { mode: 'frames; rm -rf', sampler: 'a much longer sentence that someone typed into a field by hand here', newField: 'typed words' } } })
  check('a choice that doesn’t look like one, or a field nobody allowed, stays out', !odd.lines.some(([k]) => k === 'mode' || k === 'sampler' || k === 'newField') && odd.hidden.includes('newField'), JSON.stringify(odd))
}

// ---------- 3. small parts ----------
check('Windows 11 is named from its build', osName({ platform: 'win32', release: '10.0.26300', arch: 'x64' }) === 'Windows 11 (10.0.26300), x64')
check('Windows 10 too', osName({ platform: 'win32', release: '10.0.19045' }).startsWith('Windows 10'))
check('a Mac by its Darwin version', osName({ platform: 'darwin', release: '24.1.0', arch: 'arm64' }) === 'macOS 15, arm64')
check('the file name says only the date', /^IV Studio problem report \d{4}-\d{2}-\d{2}\.txt$/.test(reportFileName()))
check('the top of the file says what was left out', buildReport({}).split('\n').slice(0, 5).includes(LEFT_OUT))

// ---------- 4. a whole report from a stand-in ComfyUI ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-report-'))
const customNodes = path.join(root, 'custom_nodes')
const pack = (name, files) => {
  fs.mkdirSync(path.join(customNodes, name, '.git'), { recursive: true })
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(customNodes, name, f)), { recursive: true })
    fs.writeFileSync(path.join(customNodes, name, f), text)
  }
}
pack('ComfyUI-MiniMaxH3Mod', { 'pyproject.toml': '[project]\nname = "comfyui-minimaxh3mod"\nversion = "1.4.2"\n' })
pack('ComfyUI-IV-Studio', { VERSION: '3\n' })
pack('some-git-pack', { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': 'abcdef0123456789abcdef0123456789abcdef01\n' })
fs.mkdirSync(path.join(customNodes, '.disabled', 'ComfyUI-Old-Pack'), { recursive: true })
fs.writeFileSync(path.join(customNodes, 'single_node.py'), '# a one-file node\n')

const STATS = {
  system: { os: 'nt', ram_total: 64 * GB, comfyui_version: '0.49.1', python_version: '3.12.10 (tags/v3.12.10:0cc8128, Apr  8 2025) [MSC v.1943 64 bit (AMD64)]', pytorch_version: '2.12.1+cu130', embedded_python: true, argv: ['main.py', '--listen', '0.0.0.0', '--output-directory', `${HOME}\\Videos\\out`] },
  devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 4090 : cudaMallocAsync', type: 'cuda', vram_total: 24 * GB, vram_free: 20 * GB }]
}
const combo = (list) => ({ input: { required: { x: [list] } } })
const OBJECT_INFO = {
  UNETLoader: { input: { required: { unet_name: [['Minimax H3\\minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'my_secret_finetune_v3.safetensors']] } } },
  VAELoader: { input: { required: { vae_name: [['minimax_h3_video_vae_int8_convrot.safetensors']] } } },
  MiniMaxH3RefModsLoader: combo(['(none)']),
  MiniMaxH3RefModApply: combo([]),
  LoraLoaderModelOnly: { input: { required: { lora_name: [['zephyrine_v2.safetensors']] } } }
}
const stand = { log: [] }
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  const u = new URL(req.url, 'http://x')
  stand.log.push(u.pathname)
  if (u.pathname === '/system_stats') return res.end(JSON.stringify(STATS))
  if (u.pathname === '/object_info') return res.end(JSON.stringify(OBJECT_INFO))
  const one = u.pathname.match(/^\/object_info\/(.+)$/)
  if (one) return res.end(JSON.stringify(OBJECT_INFO[decodeURIComponent(one[1])] ? { [one[1]]: OBJECT_INFO[decodeURIComponent(one[1])] } : {}))
  if (u.pathname === '/internal/folder_paths') return res.end(JSON.stringify({ custom_nodes: [[customNodes]] }))
  if (u.pathname === '/queue') return res.end(JSON.stringify({ queue_running: [], queue_pending: [] }))
  res.end('{}')
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const url = `http://127.0.0.1:${port}`
// a port where nothing listens: open one, then close it
const deadPort = await new Promise((r) => {
  const s = http.createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port
    s.close(() => r(p))
  })
})

const HARDWARE = { os: { platform: 'win32', release: '10.0.26300', arch: 'x64' }, cpu: { model: 'AMD Ryzen 9 7950X 16-Core Processor', threads: 32 }, ram: 64 * GB, gpus: [{ name: 'NVIDIA GeForce RTX 4090', vram: 24 * GB, driver: '581.57' }] }
const KEYS = { comfyApiKey: 'comfyui-9f8e7d6c5b4a39281706', civitaiKey: '0123456789abcdef0123456789abcdef', falKey: 'fal-3c1e:5b9a0f7e2d4c6b8a1e3f5d7c9b0a2e4f', hfToken: 'hf_QwErTyUiOpAsDfGhJkLzXcVb' }
const SETTINGS = { comfyUrl: url, ...KEYS, userName: 'Zed Testperson', agentName: 'Hades', openaiUrl: 'https://llm.zed-private.example.net/v1', hardware: { gpus: [{ name: 'NVIDIA GeForce RTX 4090' }] } }
const PROMPT = 'A lighthouse keeper named Zephyrine Quillfeather walks along the cliffs at dusk. Gulls wheel overhead as the lamp comes on.'
const ERROR = [
  `ComfyUI /prompt 400: Prompt outputs failed validation: CLIPTextEncode #6: text '${PROMPT.slice(0, 60)}...'`,
  `UNETLoader #1: Value not in list: unet_name: '${HOME}\\ComfyUI\\models\\diffusion_models\\minimax_h3_ref2va.safetensors' not in ['my_secret_finetune_v3.safetensors']`,
  `while sending to ${url}/prompt?client_id=iv-studio with Authorization: Bearer abcDEF123456789xyzQRS and token=sk-proj-AbCdEf1234567890ZYXwvu`,
  `copied from C:\\Users\\Jo Smith\\Pictures\\ref.png; contact zed@example.com; key ${KEYS.civitaiKey}`
].join('\n')
// every string that must never reach the file
const NEVER = [url, `:${port}`, '127.0.0.1', ...Object.values(KEYS), '9f8e7d6c5b4a', 'Zed Testperson', 'Hades', 'zed-private', 'Zephyrine', 'Quillfeather', 'zephyrine_v2', 'zqfperson', 'lighthouse keeper', 'Gulls wheel', 'Cliff Walk project', 'Lighthouse take 3', 'abcDEF123456789xyzQRS', 'sk-proj-AbCdEf', 'Jo Smith', 'zed@example.com', 'beach_ref.png', '--listen', '0.0.0.0', 'Videos\\out', 'gate-token-123', 'cloud-api-key-456']
const leaks = (text) => NEVER.filter((s) => !lacks(text, s)).concat(!lacks(text, HOME) ? ['the home folder'] : []).concat(USER.length >= 3 && new RegExp(`(?<![A-Za-z0-9])${USER}(?![A-Za-z0-9])`, 'i').test(text) ? ['the user name'] : [])

const dataDir = path.join(root, 'data')
fs.mkdirSync(dataDir, { recursive: true })
try {
  fs.writeFileSync(path.join(dataDir, 'characters.json'), JSON.stringify([{ id: 'zephyrine', name: 'Zephyrine Quillfeather', trigger: 'zqfperson', lora: 'zephyrine_v2.safetensors', strength: 1 }]))
  const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: url })
  const project = studio.createProject('Cliff Walk project')
  const request = { mode: 'frames', prompt: PROMPT, character: 'zephyrine', voiceLine: 'The lamp is lit, Zephyrine.', media: [{ kind: 'image', file: 'iv_studio/beach_ref.png' }, { kind: 'image', file: 'iv_studio/beach_ref2.png' }], seed: 1234, seconds: 5, megapixels: 0.4, previews: 2, sampler: 'euler', scheduler: 'simple', steps: 8, secondPass: true }
  const failedRec = studio.recordJob({ kind: 'previews', projectId: project.id, name: 'Lighthouse take 3', promptId: 'p-1', plan: { engine: 'h3', request, resolved: { width: 832, height: 480, frames: 121, seconds: 5.042, fps: 24, previews: 2, model: 'H3', seeds: [1234, 2234] } } })
  const jobFile = studio.jobFile(failedRec.id)
  fs.writeFileSync(jobFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(jobFile, 'utf8')), status: 'error', error: ERROR, finishedAt: '2026-12-16T10:05:00.000Z' }))
  // a newer job that went fine: the newest failed one is still found
  const okRec = studio.recordJob({ kind: 'finish', projectId: project.id, name: 'fine', promptId: 'p-2', plan: { request: {} }, status: 'success' })
  check('the newest failed render is found among others', failedJob(dataDir)?.id === failedRec.id && failedJob(dataDir, okRec.id)?.id === okRec.id)
  check('a job id that is a path is never read', failedJob(dataDir, '../../secrets')?.id === failedRec.id)

  const { text } = await makeReport({ studio, settings: SETTINGS, hardware: HARDWARE, app: { version: '1.2.8' }, failure: { jobId: failedRec.id } })
  if (process.env.SHOW_REPORT) console.log(text)
  const has = (s) => text.includes(s)
  check('it names IV Studio’s version', has('Version: 1.2.8'))
  check('the system, processor, memory and graphics card', has('System: Windows 11 (10.0.26300), x64') && has('Processor: AMD Ryzen 9 7950X') && has('Memory: 64 GB') && has('Graphics: NVIDIA GeForce RTX 4090, 24 GB, driver 581.57'))
  check('ComfyUI runs on this PC, with its version, Python and PyTorch', has('Where: on this PC') && has('Version: 0.49.1') && has('Python: 3.12.10') && has('PyTorch: 2.12.1+cu130') && has('Runs on: Windows'))
  check('ComfyUI’s own view of the card', has('Device: NVIDIA GeForce RTX 4090, cuda, 24 GB total, 20 GB free'))
  check('the node packs IV Studio uses, with what Setup says', has('- ComfyUI-MiniMaxH3Mod (RefMods): ok') && /- Fantastic MiniMaxH3 PromptBuilder \(media loader\): missing/.test(text))
  check('everything in custom_nodes with its version, never its folder', has('- ComfyUI-MiniMaxH3Mod: version 1.4.2') && has('- ComfyUI-IV-Studio: version 3') && has('- some-git-pack: git abcdef012345') && has('- ComfyUI-Old-Pack (switched off)') && has('- single_node.py: single file') && lacks(text, customNodes))
  check('the models present by file name, and what is missing', has('- MiniMax H3 fl2va (int8): Minimax H3\\minimax_h3_fl2va_pruned_int8_convrot.safetensors') && /Missing \(needed for shots\): [1-9]/.test(text) && has('- MiniMax H3 ref2va (int8): not found'))
  check('the failed render’s kind, when, and its settings', has('Kind: previews') && has('Ended: 2026-12-16T10:05:00.000Z') && has('  mode: frames') && has('  seed: 1234') && has('  made: width: 832') && has('  media: 2 (2 images)'))
  check('it says a prompt, character and voice line were there and left out', has('It had: a character, a voice line, a prompt (left out)'))
  check('IV Studio’s explanation', has('IV Studio said: A model file is missing') && has('The render asked for a model or LoRA'))
  check('ComfyUI’s original message, scrubbed', has('ComfyUI’s original message:') && has('Value not in list: unet_name') && has('<home>\\ComfyUI\\models') && has('Bearer <redacted>') && has('C:\\Users\\<user>\\Pictures'))
  const leaked = leaks(text)
  check('nothing private reaches the file: address, keys, tokens, prompt, character, project and user names, home folder, e-mail', !leaked.length, leaked.join(' | '))
  check('no long dashes in the file', !/[—–]/.test(text))
  const promptWords = PROMPT.split(/\s+/)
  const runs = promptWords.slice(0, -2).map((_, i) => promptWords.slice(i, i + 3).join(' ')).filter((w) => w.length >= 12)
  check('no three words in a row from the prompt, even from a message that cut it short', runs.every((w) => lacks(text, w)), runs.filter((w) => !lacks(text, w)).join(' | '))

  // leave out model names
  const quiet = (await makeReport({ studio, settings: SETTINGS, hardware: HARDWARE, app: { version: '1.2.8' }, failure: { jobId: failedRec.id }, leaveOutModels: true })).text
  check('with model names left out, no model file is named in the models list', lacks(quiet, 'minimax_h3_fl2va_pruned') && quiet.includes('Model file names left out') && /Present: \d/.test(quiet))

  // a box whose render isn't in the jobs folder (another kind of record) still reports its message and explanation
  const loose = (await makeReport({ studio, settings: SETTINGS, hardware: HARDWARE, app: { version: '1.2.8' }, failure: { jobId: 'not-a-job', kind: 'image', error: `CUDA error: out of memory at ${url}` } })).text
  check('a failure box without a saved job: its kind, message and explanation', loose.includes('Kind: image') && loose.includes('IV Studio said: Your graphics card ran out of memory') && loose.includes('CUDA error: out of memory at <address>') && !leaks(loose).length, leaks(loose).join(' | '))

  // ---------- 5. a cloud ComfyUI says cloud, never its address ----------
  studio.comfy = new Comfy(url, 'report-test', null, 'cloud-api-key-456')
  stand.log = []
  const hosted = (await makeReport({ studio, settings: SETTINGS, hardware: HARDWARE, app: { version: '1.2.8' } })).text
  check('Comfy Cloud is named as Comfy Cloud, and asked (it costs nothing)', hosted.includes('Where: Comfy Cloud') && hosted.includes('Answered: yes') && stand.log.includes('/system_stats'))
  check('its address, port and API key never appear', !leaks(hosted).length, leaks(hosted).join(' | '))
  check('a cloud’s custom_nodes are not listed (they aren’t on this PC)', !hosted.includes('Everything in custom_nodes'))

  studio.comfy = new Comfy(url, 'report-test', 'gate-token-123')
  stand.log = []
  const own = (await makeReport({ studio, settings: { ...SETTINGS, cloudToken: 'gate-token-123' }, hardware: HARDWARE, app: { version: '1.2.8' } })).text
  check('the person’s own cloud GPU is named as theirs, and not woken to ask', own.includes('Where: your own cloud GPU') && own.includes('Asked: no.') && stand.log.length === 0, stand.log.join(','))
  check('and its address and gate token never appear', !leaks(own).length, leaks(own).join(' | '))
  check('it still has the failed render and its explanation', own.includes('Kind: previews') && own.includes('IV Studio said: A model file is missing'))

  // ---------- 6. no ComfyUI running ----------
  studio.comfy = new Comfy(`http://127.0.0.1:${deadPort}`)
  const down = (await makeReport({ studio, settings: { ...SETTINGS, comfyUrl: `http://127.0.0.1:${deadPort}` }, hardware: HARDWARE, app: { version: '1.2.8' } })).text
  check('with no ComfyUI, the report still says what IV Studio knows', down.includes('Version: 1.2.8') && down.includes('Graphics: NVIDIA GeForce RTX 4090') && down.includes('Where: on this PC') && /Answered: no\. ComfyUI is not running at <address>/.test(down), down.split('\n').filter((l) => /Answered/.test(l)).join())
  check('and the last failed render with both explanations', down.includes('Kind: previews') && down.includes('IV Studio said: A model file is missing') && down.includes('Value not in list'))
  check('and nothing private', !leaks(down).length && lacks(down, String(deadPort)), leaks(down).join(' | '))

  // no hardware scan and no failed render at all
  const empty = path.join(root, 'empty')
  fs.mkdirSync(empty)
  const bare = new Studio({ dataDir: empty, resourcesDir: path.resolve('resources'), comfyUrl: `http://127.0.0.1:${deadPort}` })
  const none = (await makeReport({ studio: bare, app: { version: '1.2.8' } })).text
  check('without a scan or any failed render it still makes a report', none.includes('== Last failed render ==\nNone found.') && none.includes('System: ') && !leaks(none).length, leaks(none).join(' | '))

  // ---------- 7. folder versions ----------
  check('a folder with no version says so', folderVersion(path.join(customNodes, '.disabled', 'ComfyUI-Old-Pack')) === null)

  // ---------- 8. the window ----------
  const failureJsx = fs.readFileSync(path.resolve('src/renderer/src/components/Failure.jsx'), 'utf8')
  const settingsJsx = fs.readFileSync(path.resolve('src/renderer/src/components/Settings.jsx'), 'utf8')
  const dialogJsx = fs.readFileSync(path.resolve('src/renderer/src/components/ReportProblem.jsx'), 'utf8')
  const preload = fs.readFileSync(path.resolve('src/preload/index.js'), 'utf8')
  const main = fs.readFileSync(path.resolve('src/main/index.js'), 'utf8')
  check('every failed-render box has Report a problem, explained or not', (failureJsx.match(/\{reportBtn\}/g) || []).length === 2 && /<ReportProblem failure=/.test(failureJsx))
  check('Settings → About has it too', /label="Report a problem"/.test(settingsJsx) && /<ReportProblem onClose/.test(settingsJsx))
  check('the dialog shows the text first, with Save file, Copy and Open GitHub issues', /<pre className="report-text/.test(dialogJsx) && /Save file/.test(dialogJsx) && /\bCopy\b/.test(dialogJsx) && /Open GitHub issues/.test(dialogJsx) && /Leave out model names/.test(dialogJsx))
  check('the window can reach it', /report: \{ make: call\('report:make'\), save: call\('report:save'\), copy: call\('report:copy'\), openIssues: call\('report:openIssues'\) \}/.test(preload))
  check('save and copy use the text the person saw, kept in main', /handle\('report:save'[\s\S]{0,400}writeFileSync\(r\.filePath, lastReport\)/.test(main) && /clipboard\.writeText\(lastReport\)/.test(main))
  check('nothing is sent: the only network call is the browser opening GitHub’s new-issue page', !/fetch\(|https?\.request/.test(fs.readFileSync(path.resolve('src/service/report.js'), 'utf8')) && /shell\.openExternal\(REPORT_ISSUES_URL\)/.test(main))
  const words = [dialogJsx.match(/<p className="small report-lead">([\s\S]*?)<\/p>/)?.[1], (/label="Report a problem"\s+hint="([^"]+)"/.exec(settingsJsx) || [])[1], LEFT_OUT].join(' ')
  check('no long dashes in the words', words.length > 200 && !/[—–]/.test(words))
} finally {
  server.close()
  fs.rmSync(root, { recursive: true, force: true })
}

console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
