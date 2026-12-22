// Installs the ComfyUI node packs IV Studio uses (resources/models.json node_packs) into the person's own ComfyUI.
// IV Studio's own pack is copied from its resources; every other pack is downloaded at the version IV Studio is
// tested with (a GitHub commit or a Comfy Registry release), unpacked into custom_nodes and given its requirements
// with ComfyUI's own Python. A folder that's already there is never touched. ComfyUI loads new packs when it restarts.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { isLocalUrl } from './comfylauncher.js'

// ComfyUI already has these, built for its own CUDA; a pack's requirements must never replace them.
const KEEP = /^(torch|torchvision|torchaudio|xformers|triton|triton-windows)\b/i

// Which packs this ComfyUI needs: the ones with any node it doesn't have, leaving out packs for the other OS.
// optIn: packs marked "optIn" in models.json (deroping, a non-commercial licence) only when named here, so Install
// missing node packs never installs one the person hasn't agreed to (derope.js)
export function missingPacks(manifest, objectInfo, { linux = false, optIn = [] } = {}) {
  return manifest.node_packs.filter((p) => (!p.optIn || optIn.includes(p.optIn)) && !(linux && p.windowsOnly) && !(!linux && p.linuxOnly) && p.classes.some((c) => !objectInfo[c]))
}

// A pack that also needs files its own script downloads (DLSS 5's VE_CLI.exe runtime): is that runtime there?
// The pack looks in its runtime folder and in the runtime_dir its config.json names (or DLSS5_V15_RUNTIME_DIR,
// which only ComfyUI's own process can see), so IV Studio checks the same two places.
export function runtimeReady(packDir, runtime) {
  if (!runtime) return true
  if (fs.existsSync(path.join(packDir, runtime.folder || '', runtime.exe))) return true
  try {
    const dir = JSON.parse(fs.readFileSync(path.join(packDir, 'config.json'), 'utf8')).runtime_dir
    return !!dir && fs.existsSync(path.join(dir, runtime.exe))
  } catch {
    return false
  }
}

// Packs whose nodes ComfyUI has but whose runtime isn't downloaded yet (the folder is there, so missingPacks skips them).
export function packsNeedingRuntime(manifest, customNodes, { linux = false } = {}) {
  return manifest.node_packs.filter((p) => p.runtime && !(linux && p.windowsOnly) && !(!linux && p.linuxOnly) && fs.existsSync(path.join(customNodes, p.dir)) && !runtimeReady(path.join(customNodes, p.dir), p.runtime))
}

// IV Studio's own pack(s) where the copy in custom_nodes is older than the one IV Studio carries, even when every
// node loads (version 3 changed how the take cache reads the live preview, with no new nodes).
export function packsOutdated(manifest, customNodes) {
  return manifest.node_packs.filter((p) => p.bundled && p.version && fs.existsSync(path.join(customNodes, p.dir)) && packVersion(path.join(customNodes, p.dir)) < p.version)
}

// The Python that runs ComfyUI, next to it: the portable build's python_embeded, a venv, or ComfyUI Desktop's .venv.
export function findPython(comfyRoot, platform = process.platform) {
  const win = platform === 'win32'
  const names = win
    ? ['python_embeded/python.exe', '.venv/Scripts/python.exe', 'venv/Scripts/python.exe', 'env/Scripts/python.exe']
    : ['.venv/bin/python', 'venv/bin/python', 'env/bin/python']
  for (const dir of [comfyRoot, path.dirname(comfyRoot)]) for (const n of names) if (fs.existsSync(path.join(dir, n))) return path.join(dir, n)
  return null
}

// Where this ComfyUI keeps its node packs and which Python runs it. ComfyUI says where custom_nodes is
// (/internal/folder_paths); the ComfyUI folder picked in Settings is the fallback. Only a ComfyUI on this PC.
export async function comfyPlace(comfy, folder) {
  if (!isLocalUrl(comfy.url)) throw new Error('ComfyUI isn’t on this PC, so IV Studio can’t add node packs to it. Install them where that ComfyUI runs.')
  let customNodes = null
  try {
    const paths = await comfy.req('/internal/folder_paths', { timeout: 20000 })
    customNodes = (paths.custom_nodes || []).map((p) => (Array.isArray(p) ? p[0] : p)).find((p) => p && fs.existsSync(p)) || null
  } catch {}
  if (!customNodes && folder) customNodes = ['ComfyUI/custom_nodes', 'custom_nodes'].map((f) => path.join(folder, f)).find((f) => fs.existsSync(f)) || null
  if (!customNodes) throw new Error('IV Studio couldn’t find ComfyUI’s custom_nodes folder. Start ComfyUI, or pick your ComfyUI folder in Settings → ComfyUI.')
  return { customNodes, python: findPython(path.dirname(customNodes)) }
}

const run = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts })
    let out = ''
    p.stdout?.on('data', (d) => (out += d))
    p.stderr?.on('data', (d) => (out += d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(Object.assign(new Error(out.trim().split('\n').slice(-6).join('\n') || `exit ${code}`), { code }))))
  })

async function download(url, file) {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(600000) })
  if (!r.ok) throw new Error(`Download failed (${r.status}): ${url}`)
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()))
}

// Unpacks a zip or a tarball with ComfyUI's Python when there is one, else Windows' own tar (bsdtar reads zips).
// The format comes from the file's first bytes: the registry serves some zips named node.tar.gz.
async function unpack(archive, dest, python) {
  fs.mkdirSync(dest, { recursive: true })
  const zip = fs.readFileSync(archive).subarray(0, 2).toString('latin1') === 'PK'
  if (python) return run(python, ['-I', '-m', zip ? 'zipfile' : 'tarfile', '-e', archive, dest])
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  return run(tar, ['-xf', archive, '-C', dest])
}

// A GitHub archive holds one folder (<repo>-<commit>); a registry archive holds the pack's files directly.
function packRoot(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  if (entries.some((e) => e.isFile() && e.name === '__init__.py')) return dir
  const dirs = entries.filter((e) => e.isDirectory())
  return dirs.length === 1 && entries.length === 1 ? packRoot(path.join(dir, dirs[0].name)) : dir
}

// rename can't cross drives (the temp folder on C:, ComfyUI on another), so it copies then.
function move(from, to) {
  try {
    fs.renameSync(from, to)
  } catch (err) {
    if (err.code !== 'EXDEV' && err.code !== 'EPERM') throw err
    fs.cpSync(from, to, { recursive: true })
  }
}

const archiveUrl = (p) => (p.registry ? p.registry : `${p.git.replace(/\/$/, '').replace('https://github.com/', 'https://codeload.github.com/')}/zip/${p.commit}`)

// Its requirements, without the torch family ComfyUI already has, and without git+ lines when git isn't here.
export function requirementsFor(text, { git = true } = {}) {
  const kept = []
  const skipped = []
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (KEEP.test(line) || (!git && /^git\+/i.test(line))) skipped.push(line)
    else kept.push(line)
  }
  return { kept, skipped }
}

// The VERSION file IV Studio's own pack carries (0 when it has none: a copy from before versions).
export function packVersion(dir) {
  try {
    return Number(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim()) || 0
  } catch {
    return 0
  }
}
const GIT = process.platform === 'win32' ? 'git.exe' : 'git'
export const hasGit = () => run(GIT, ['--version']).then(() => true, () => false)

// ComfyUI-Manager calls a custom_nodes folder an "invalid installation" unless it has a .git folder (a git
// checkout) or a .tracking file (a Comfy Registry install): its node_package.py isValid (GitHub #130, the
// MiniMax H3 Context Loop pack IV Studio unpacked from a GitHub zip). So a pack IV Studio installs gets one of them.

// A Comfy Registry pack: the .tracking file Manager writes itself, the pack's files one per line (Manager reads the
// version from its pyproject.toml, and on an update removes the files listed here).
export function writeTracking(dir) {
  const files = []
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(r)
      else if (r !== '.tracking') files.push(r)
    }
  }
  walk('')
  fs.writeFileSync(path.join(dir, '.tracking'), files.sort().join('\n'), 'utf8')
  return files.length
}

// A GitHub pack unpacked at its pinned commit becomes a git checkout of that commit, as if Manager had cloned it:
// origin is its GitHub address, its default branch points at the commit and follows origin's, so Manager shows
// it as installed and can update it. The files stay exactly as unpacked (a mixed reset: only git's index is set).
// Throws when git can't reach GitHub or the commit isn't there; the caller then takes the .git folder away again.
export async function adoptGit(dir, { git: url, commit }, { git = GIT } = {}) {
  const g = (...args) => run(git, ['-C', dir, '-c', 'core.autocrlf=false', ...args], { timeout: 120000 })
  await g('init', '-q')
  await g('remote', 'add', 'origin', url)
  const head = await g('ls-remote', '--symref', 'origin', 'HEAD').catch(() => '')
  const branch = /ref:\s*refs\/heads\/(\S+)\s+HEAD/.exec(head)?.[1] || 'main'
  await g('fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`)
  const has = () => g('cat-file', '-e', `${commit}^{commit}`).then(() => true, () => false)
  if (!(await has())) await g('fetch', '-q', 'origin', commit)
  if (!(await has())) throw new Error(`commit ${commit.slice(0, 7)} isn’t on GitHub`)
  await g('update-ref', `refs/heads/${branch}`, commit)
  await g('symbolic-ref', 'HEAD', `refs/heads/${branch}`)
  await g('reset', '-q')
  await g('branch', '-q', '-u', `origin/${branch}`)
  return branch
}

// Runs the pack's own runtime script with ComfyUI's Python (DLSS 5's install.py downloads Merserk's Visual Enhancer
// release from GitHub, checks its SHA-256 and unpacks it into the pack's runtime folder). It can take a while.
async function fetchRuntime(p, target, python, result, say) {
  const rt = p.runtime
  if (!python) {
    Object.assign(result, { runtime: 'failed', runtimeDetail: `ComfyUI’s Python wasn’t found, so the ${rt.label} wasn’t downloaded. Run ${rt.script} in ${target} with ComfyUI’s Python.` })
    return
  }
  say('runtime', `Downloading the ${rt.label} (${rt.size})`)
  try {
    await run(python, ['-I', rt.script], { cwd: target, timeout: 45 * 60000 })
    if (!runtimeReady(target, rt)) throw new Error(`${rt.exe} still isn’t there after ${rt.script} ran.`)
    result.runtime = 'installed'
  } catch (err) {
    Object.assign(result, { runtime: 'failed', runtimeDetail: `The ${rt.label} didn’t download: ${err.message}` })
  }
}

// A pack folder ComfyUI-Manager lists as an invalid installation (GitHub #130): a real folder (not a link) with neither
// a git checkout (.git) nor a Comfy Registry record (.tracking). IV Studio unpacked packs from zips that way before 1.2.8.
export function untracked(dir) {
  try {
    if (fs.lstatSync(dir).isSymbolicLink() || !fs.statSync(dir).isDirectory()) return false
  } catch {
    return false
  }
  return !fs.existsSync(path.join(dir, '.git')) && !fs.existsSync(path.join(dir, '.tracking'))
}
// IV Studio's packs (not its own bundled one) that are in custom_nodes but that Manager lists as invalid, and that IV
// Studio can repair: a Registry pack always (its .tracking file), a GitHub pack only when git is here (a checkout).
export function packsUntracked(manifest, customNodes, { linux = false, git = false } = {}) {
  return manifest.node_packs.filter((p) => !p.bundled && (p.registry || (p.git && git)) && !(linux && p.windowsOnly) && !(!linux && p.linuxOnly) && untracked(path.join(customNodes, p.dir)))
}
// Gives a pack already in custom_nodes the record Manager looks for, without changing any of its files: the .tracking
// file a Registry install writes, or for a GitHub pack a git checkout of the commit IV Studio pinned (git reset --mixed
// leaves the files as they are; a copy that differs shows as changed in git). Throws when it can't; a half-made .git
// is taken away again.
export async function repairTracking(dir, p) {
  if (p.registry) return writeTracking(dir)
  try {
    return await adoptGit(dir, p)
  } catch (err) {
    fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true })
    throw err
  }
}

// Installs the packs (each { id or dir, ... } from missingPacks). onProgress gets { dir, label, step, detail }.
// Returns one result per pack: installed, skipped (folder already there), repaired or failed, and whether its
// requirements went in. repair: the dirs (from packsUntracked, which Setup shows) to give Manager's record; any other
// folder already there is left alone.
export async function installPacks(packs, { customNodes, python, resourcesDir, onProgress = () => {}, repair = [] }) {
  const results = []
  const git = await hasGit()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-nodes-'))
  try {
    for (const p of packs) {
      const target = path.join(customNodes, p.dir)
      const say = (step, detail) => onProgress({ dir: p.dir, label: p.label, step, detail })
      const result = { dir: p.dir, label: p.label }
      results.push(result)
      // IV Studio's own pack is the one folder it updates in place, when the copy it carries is newer
      if (fs.existsSync(target) && p.bundled && p.version && packVersion(target) < p.version) {
        try {
          say('copying', `Updating to version ${p.version}`)
          fs.cpSync(path.join(resourcesDir, p.bundled), target, { recursive: true, force: true, filter: (x) => !x.includes('__pycache__') })
          Object.assign(result, { status: 'installed', detail: `Updated to version ${p.version}` })
          say('done', result.detail)
        } catch (err) {
          Object.assign(result, { status: 'failed', detail: err.message })
          say('failed', err.message)
        }
        continue
      }
      // one IV Studio installed before 1.2.8 that Manager lists as invalid: Manager's record goes in, nothing else changes
      if (repair.includes(p.dir) && fs.existsSync(target) && !p.bundled && (p.registry || (p.git && git)) && untracked(target)) {
        try {
          say('tracking')
          await repairTracking(target, p)
          Object.assign(result, { status: 'repaired', detail: 'ComfyUI-Manager now lists it as installed. Its files weren’t changed.' })
          say('done', result.detail)
        } catch (err) {
          Object.assign(result, { status: 'failed', detail: `It still works, but ComfyUI-Manager still lists it as an invalid installation: ${err.message}` })
          say('failed', result.detail)
        }
        continue
      }
      if (fs.existsSync(target)) {
        Object.assign(result, { status: 'skipped', detail: `Already in custom_nodes (${p.dir}), so it was left alone. ComfyUI loads it when it restarts.` })
        if (p.runtime && !runtimeReady(target, p.runtime)) {
          await fetchRuntime(p, target, python, result, say)
          if (result.runtime === 'installed') result.detail = `The ${p.runtime.label} was downloaded, so DLSS finishes work now.`
        }
        say(result.runtime === 'failed' ? 'failed' : 'skipped', result.runtime === 'failed' ? result.runtimeDetail : result.detail)
        continue
      }
      try {
        if (p.bundled) {
          say('copying')
          fs.cpSync(path.join(resourcesDir, p.bundled), target, { recursive: true, filter: (s) => !s.includes('__pycache__') })
        } else {
          say('downloading', p.registry ? `Comfy Registry ${p.registry.split('/').slice(-2, -1)[0]}` : `GitHub ${p.commit.slice(0, 7)}`)
          const archive = path.join(tmp, `${p.dir}${(p.registry || '').endsWith('.tar.gz') ? '.tar.gz' : '.zip'}`)
          await download(archiveUrl(p), archive)
          say('unpacking')
          const out = path.join(tmp, `${p.dir}-files`)
          await unpack(archive, out, python)
          move(packRoot(out), target)
          // so ComfyUI-Manager lists it as installed, not as an invalid installation (GitHub #130)
          if (p.registry) writeTracking(target)
          else if (git)
            try {
              say('git', p.commit.slice(0, 7))
              await adoptGit(target, p)
            } catch (err) {
              fs.rmSync(path.join(target, '.git'), { recursive: true, force: true })
              result.manager = `It works, but ComfyUI-Manager lists it as an invalid installation: it couldn’t be made a git checkout (${err.message}).`
            }
          else result.manager = 'It works, but ComfyUI-Manager lists it as an invalid installation, because git isn’t installed on this PC.'
        }
        result.status = 'installed'
        const reqFile = path.join(target, 'requirements.txt')
        if (fs.existsSync(reqFile)) {
          const { kept, skipped } = requirementsFor(fs.readFileSync(reqFile, 'utf8'), { git })
          result.skippedRequirements = skipped
          if (kept.length && !python) result.requirements = 'ComfyUI’s Python wasn’t found, so its requirements weren’t installed. Install them with ComfyUI’s Python, or with ComfyUI-Manager.'
          else if (kept.length) {
            say('requirements', kept.join(', '))
            const list = path.join(tmp, `${p.dir}-requirements.txt`)
            fs.writeFileSync(list, kept.join('\n'))
            try {
              await run(python, ['-m', 'pip', 'install', '-r', list, '--disable-pip-version-check', '--no-warn-script-location'], { cwd: target })
              result.requirements = 'installed'
            } catch (err) {
              result.requirements = `pip couldn’t install all of them: ${err.message}`
            }
          }
        }
        if (p.runtime && !runtimeReady(target, p.runtime)) await fetchRuntime(p, target, python, result, say)
        say('done', result.runtime === 'failed' ? result.runtimeDetail : result.requirements && result.requirements !== 'installed' ? result.requirements : result.manager)
      } catch (err) {
        fs.rmSync(target, { recursive: true, force: true })
        Object.assign(result, { status: 'failed', detail: err.message })
        say('failed', err.message)
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return results
}
