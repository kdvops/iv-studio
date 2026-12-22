// The node pack installer (src/service/nodepacks.js) without the network: which packs a ComfyUI needs, its
// Python, the requirements it may install, copying IV Studio's own pack, and leaving existing folders alone.
// GitHub #130: a pack it installs is one ComfyUI-Manager accepts (a .tracking file for a Comfy Registry pack, a git
// checkout of the pinned commit for a GitHub pack), tried on a local git repo and a local stand-in registry.
//   node test/nodepacks.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import http from 'node:http'
import { adoptGit, findPython, installPacks, missingPacks, packsNeedingRuntime, packsOutdated, packsUntracked, requirementsFor, runtimeReady, untracked, writeTracking } from '../src/service/nodepacks.js'
import { ivPacksText } from '../src/service/appupdate.js'
import { explainRenderError } from '../src/service/studio.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

await ok('every pack has a folder name, a pinned source and the feature it is for', () => {
  for (const p of manifest.node_packs) {
    assert.ok(p.dir && p.for && p.classes.length, p.label)
    assert.ok(p.bundled || p.registry || (p.git && /^[0-9a-f]{40}$/.test(p.commit)), `${p.label}: needs a registry release, a full commit or bundled`)
    if (p.registry) assert.match(p.registry, /^https:\/\/cdn\.comfy\.org\/[^/]+\/[^/]+\/\d+\.\d+\.\d+\/node\.(zip|tar\.gz)$/)
    if (p.bundled) assert.ok(fs.existsSync(path.join(ROOT, 'resources', p.bundled, '__init__.py')), p.bundled)
  }
  assert.equal(new Set(manifest.node_packs.map((p) => p.dir)).size, manifest.node_packs.length, 'folder names are unique')
})

await ok('missing packs: any absent node, and never the other OS’s pack', () => {
  const all = Object.fromEntries(manifest.node_packs.flatMap((p) => p.classes).map((c) => [c, {}]))
  assert.deepEqual(missingPacks(manifest, all), [])
  const noIv = { ...all }
  delete noIv.IVShotList
  assert.deepEqual(missingPacks(manifest, noIv).map((p) => p.dir), ['ComfyUI-IV-Studio'])
  const none = missingPacks(manifest, {}).map((p) => p.dir)
  assert.ok(none.includes('comfyui-dlss5-enhancer-v15') && !none.includes('comfyui-frame-interpolation'))
  const linux = missingPacks(manifest, {}, { linux: true }).map((p) => p.dir)
  assert.ok(!linux.includes('comfyui-dlss5-enhancer-v15') && linux.includes('comfyui-frame-interpolation'))
})

await ok('requirements keep ComfyUI’s torch and skip git+ lines without git', () => {
  const text = '# comment\ntorch\ntorchvision>=0.20\nnumpy\n\nxformers\nopencv-python\ngit+https://github.com/facebookresearch/sam2\n'
  assert.deepEqual(requirementsFor(text), { kept: ['numpy', 'opencv-python', 'git+https://github.com/facebookresearch/sam2'], skipped: ['torch', 'torchvision>=0.20', 'xformers'] })
  assert.deepEqual(requirementsFor(text, { git: false }).kept, ['numpy', 'opencv-python'])
})

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-nodes-test-'))
try {
  await ok('ComfyUI’s Python: the portable build, a venv in ComfyUI or beside it', () => {
    const portable = path.join(tmp, 'portable')
    fs.mkdirSync(path.join(portable, 'ComfyUI'), { recursive: true })
    fs.mkdirSync(path.join(portable, 'python_embeded'))
    fs.writeFileSync(path.join(portable, 'python_embeded', 'python.exe'), '')
    assert.equal(findPython(path.join(portable, 'ComfyUI'), 'win32'), path.join(portable, 'python_embeded', 'python.exe'))
    const venv = path.join(tmp, 'venv', 'ComfyUI')
    fs.mkdirSync(path.join(venv, '.venv', 'bin'), { recursive: true })
    fs.writeFileSync(path.join(venv, '.venv', 'bin', 'python'), '')
    assert.equal(findPython(venv, 'linux'), path.join(venv, '.venv', 'bin', 'python'))
    assert.equal(findPython(path.join(tmp, 'nothing'), 'win32'), null)
  })

  await ok('IV Studio’s own pack is copied in; a folder already there is left alone', async () => {
    const customNodes = path.join(tmp, 'custom_nodes')
    fs.mkdirSync(path.join(customNodes, 'rgthree-comfy'), { recursive: true })
    fs.writeFileSync(path.join(customNodes, 'rgthree-comfy', 'mine.txt'), 'keep me')
    const packs = manifest.node_packs.filter((p) => p.dir === 'ComfyUI-IV-Studio' || p.dir === 'rgthree-comfy')
    const steps = []
    const results = await installPacks(packs, { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources'), onProgress: (u) => steps.push(`${u.dir}:${u.step}`) })
    assert.deepEqual(results.map((r) => [r.dir, r.status]), [['rgthree-comfy', 'skipped'], ['ComfyUI-IV-Studio', 'installed']].sort((a, b) => packs.findIndex((p) => p.dir === a[0]) - packs.findIndex((p) => p.dir === b[0])))
    assert.ok(fs.existsSync(path.join(customNodes, 'ComfyUI-IV-Studio', '__init__.py')))
    assert.equal(fs.readFileSync(path.join(customNodes, 'rgthree-comfy', 'mine.txt'), 'utf8'), 'keep me')
    assert.ok(steps.includes('ComfyUI-IV-Studio:done') && steps.includes('rgthree-comfy:skipped'))
  })

  // GitHub #36: the DLSS pack's nodes load without its runtime, and every DLSS finish then fails
  const dlss = manifest.node_packs.find((p) => p.dir === 'comfyui-dlss5-enhancer-v15')
  await ok('the DLSS runtime counts in its folder or where config.json points, and a pack without it is found', () => {
    assert.equal(dlss.runtime.exe, 'VE_CLI.exe')
    const customNodes = path.join(tmp, 'rt', 'custom_nodes')
    const dir = path.join(customNodes, dlss.dir)
    fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true })
    assert.equal(runtimeReady(dir, dlss.runtime), false)
    assert.deepEqual(packsNeedingRuntime(manifest, customNodes).map((p) => p.dir), [dlss.dir])
    assert.deepEqual(packsNeedingRuntime(manifest, customNodes, { linux: true }), [], 'DLSS is Windows only')
    const elsewhere = path.join(tmp, 'rt', 'Visual Enhancer')
    fs.mkdirSync(elsewhere, { recursive: true })
    fs.writeFileSync(path.join(elsewhere, 'VE_CLI.exe'), '')
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ runtime_dir: elsewhere }))
    assert.equal(runtimeReady(dir, dlss.runtime), true)
    fs.rmSync(path.join(dir, 'config.json'))
    fs.writeFileSync(path.join(dir, 'runtime', 'VE_CLI.exe'), '')
    assert.equal(runtimeReady(dir, dlss.runtime), true)
    assert.deepEqual(packsNeedingRuntime(manifest, customNodes), [])
  })

  const py = ['python3', 'python'].find((c) => spawnSync(c, ['-c', 'print(1)'], { encoding: 'utf8' }).stdout?.trim() === '1')
  await ok(`a pack already there still gets its runtime script run${py ? '' : ' (skipped: no Python here)'}`, async () => {
    if (!py) return
    const customNodes = path.join(tmp, 'rt2', 'custom_nodes')
    const dir = path.join(customNodes, dlss.dir)
    fs.mkdirSync(dir, { recursive: true })
    // a stand-in for the pack's install.py: makes runtime/VE_CLI.exe the way the real one does after its download
    fs.writeFileSync(path.join(dir, 'install.py'), "import os\nos.makedirs('runtime', exist_ok=True)\nopen(os.path.join('runtime','VE_CLI.exe'),'w').close()\n")
    const steps = []
    const [r] = await installPacks([dlss], { customNodes, python: py, resourcesDir: path.join(ROOT, 'resources'), onProgress: (u) => steps.push(u.step) })
    assert.equal(r.status, 'skipped')
    assert.equal(r.runtime, 'installed')
    assert.ok(steps.includes('runtime'))
    assert.ok(fs.existsSync(path.join(dir, 'runtime', 'VE_CLI.exe')))
    // without ComfyUI's Python it says how to do it by hand
    fs.rmSync(path.join(dir, 'runtime'), { recursive: true })
    const [r2] = await installPacks([dlss], { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources') })
    assert.equal(r2.runtime, 'failed')
    assert.match(r2.runtimeDetail, /install\.py/)
  })

  await ok("an older copy of IV Studio's own pack is updated even when every node loads", async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
    const own = manifest.node_packs.find((p) => p.dir === 'ComfyUI-IV-Studio')
    const customNodes = path.join(tmp, 'outdated')
    const dir = path.join(customNodes, own.dir)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'VERSION'), String(own.version - 1))
    fs.writeFileSync(path.join(dir, '__init__.py'), '# old')
    assert.deepEqual(packsOutdated(manifest, customNodes).map((p) => p.dir), ['ComfyUI-IV-Studio'])
    const [r] = await installPacks([own], { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources') })
    assert.equal(r.status, 'installed')
    assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(), String(own.version))
    assert.match(fs.readFileSync(path.join(dir, '__init__.py'), 'utf8'), /SEE_THROUGH/)
    assert.deepEqual(packsOutdated(manifest, customNodes), [])
  })

  // ---------- GitHub #130: ComfyUI-Manager calls a folder without .git or .tracking an invalid installation ----------
  await ok('a Comfy Registry pack gets the .tracking file Manager writes, its files one per line', () => {
    const dir = path.join(tmp, 'tracked')
    fs.mkdirSync(path.join(dir, 'nodes'), { recursive: true })
    fs.writeFileSync(path.join(dir, '__init__.py'), '')
    fs.writeFileSync(path.join(dir, 'pyproject.toml'), '[project]\nname = "x"\nversion = "1.0.0"\n')
    fs.writeFileSync(path.join(dir, 'nodes', 'a.py'), '')
    assert.equal(writeTracking(dir), 3)
    assert.equal(fs.readFileSync(path.join(dir, '.tracking'), 'utf8'), '__init__.py\nnodes/a.py\npyproject.toml')
    assert.equal(writeTracking(dir), 3, 'the file never lists itself')
  })

  const gitOk = spawnSync('git', ['--version']).status === 0
  const git = (cwd, ...args) => {
    const r = spawnSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim()
  }
  await ok('a GitHub pack becomes a git checkout of its pinned commit, files untouched, following origin', async () => {
    if (!gitOk) return console.log('      (no git here: skipped)')
    // the pack's "GitHub": a pinned commit, and a newer one on main after it
    const origin = path.join(tmp, 'origin-repo')
    fs.mkdirSync(origin)
    git(origin, 'init', '-q', '-b', 'main')
    fs.writeFileSync(path.join(origin, '__init__.py'), 'NODE_CLASS_MAPPINGS = {}\n')
    fs.mkdirSync(path.join(origin, 'nodes'))
    fs.writeFileSync(path.join(origin, 'nodes', 'loop.py'), 'x = 1\n')
    git(origin, 'add', '-A')
    git(origin, 'commit', '-q', '-m', 'pinned')
    const pinned = git(origin, 'rev-parse', 'HEAD')
    fs.writeFileSync(path.join(origin, 'nodes', 'loop.py'), 'x = 2\n')
    git(origin, 'commit', '-q', '-am', 'newer')
    // the pack as IV Studio unpacks it from the pinned commit's zip
    const dir = path.join(tmp, 'custom_nodes_git', 'ComfyUI-Loop')
    fs.mkdirSync(path.join(dir, 'nodes'), { recursive: true })
    fs.writeFileSync(path.join(dir, '__init__.py'), 'NODE_CLASS_MAPPINGS = {}\n')
    fs.writeFileSync(path.join(dir, 'nodes', 'loop.py'), 'x = 1\n')
    const branch = await adoptGit(dir, { git: origin, commit: pinned })
    assert.equal(branch, 'main')
    assert.equal(git(dir, 'rev-parse', 'HEAD'), pinned, 'at the pinned commit, not the newer one')
    assert.equal(git(dir, 'symbolic-ref', '--short', 'HEAD'), 'main', 'on its default branch, as a clone is')
    assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'main@{upstream}'), 'origin/main', 'following origin, so Manager can update it')
    assert.equal(git(dir, 'remote', 'get-url', 'origin'), origin, 'origin is its address (Manager matches the pack by it)')
    assert.equal(git(dir, 'status', '--porcelain'), '', 'the unpacked files are exactly the commit')
    assert.equal(fs.readFileSync(path.join(dir, 'nodes', 'loop.py'), 'utf8'), 'x = 1\n', 'and were not changed')
    // a commit that isn't there throws (installPacks then takes the .git away and says so)
    const bad = path.join(tmp, 'custom_nodes_git', 'ComfyUI-Bad')
    fs.mkdirSync(bad)
    await assert.rejects(adoptGit(bad, { git: origin, commit: '0'.repeat(40) }))
    await assert.rejects(adoptGit(bad, { git: origin, commit: pinned }, { git: 'no-such-git-here' }), 'no git: throws')
  })

  await ok('installPacks gives a downloaded Comfy Registry pack its .tracking file', async () => {
    const src = path.join(tmp, 'registry-src')
    fs.mkdirSync(src)
    fs.writeFileSync(path.join(src, '__init__.py'), 'NODE_CLASS_MAPPINGS = {}\n')
    fs.writeFileSync(path.join(src, 'pyproject.toml'), '[project]\nname = "comfyui-loop"\nversion = "1.2.3"\n')
    const archive = path.join(tmp, 'node.tar.gz')
    const tarBin = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
    assert.equal(spawnSync(tarBin, ['-czf', archive, '-C', src, '__init__.py', 'pyproject.toml']).status, 0)
    const server = http.createServer((req, res) => res.end(fs.readFileSync(archive)))
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    try {
      const customNodes = path.join(tmp, 'custom_nodes_registry')
      fs.mkdirSync(customNodes)
      const pack = { dir: 'comfyui-loop', label: 'Loop', registry: `http://127.0.0.1:${server.address().port}/loop/1.2.3/node.tar.gz`, classes: ['Loop'] }
      const [r] = await installPacks([pack], { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources') })
      assert.equal(r.status, 'installed', r.detail)
      assert.equal(r.manager, undefined, 'nothing to warn about')
      assert.equal(fs.readFileSync(path.join(customNodes, 'comfyui-loop', '.tracking'), 'utf8'), '__init__.py\npyproject.toml')
    } finally {
      server.close()
    }
  })

  await ok('packs IV Studio installed before 1.2.8 are found and repaired in place, files unchanged (#130)', async () => {
    const customNodes = path.join(tmp, 'custom_nodes_old')
    // a Registry pack and a GitHub pack unpacked from zips, a pack Manager installed (.tracking), a git clone, a link
    const make = (dir, files) => {
      fs.mkdirSync(path.join(customNodes, dir), { recursive: true })
      for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(customNodes, dir, f), t)
    }
    make('comfyui-minimaxh3-contex-loop', { '__init__.py': 'A = 1\n', 'pyproject.toml': '[project]\nname = "comfyui-minimaxh3-contex-loop"\nversion = "0.7.3"\n' })
    make('ComfyUI-Old-Git', { '__init__.py': 'x = 1\n' })
    make('ComfyUI-Tracked', { '__init__.py': '', '.tracking': '__init__.py' })
    make('ComfyUI-Cloned', { '__init__.py': '' })
    fs.mkdirSync(path.join(customNodes, 'ComfyUI-Cloned', '.git'))
    make('IV-Own', { '__init__.py': '' })
    assert.equal(untracked(path.join(customNodes, 'comfyui-minimaxh3-contex-loop')), true)
    assert.equal(untracked(path.join(customNodes, 'ComfyUI-Tracked')), false, 'Manager’s own install is fine')
    assert.equal(untracked(path.join(customNodes, 'ComfyUI-Cloned')), false, 'a git clone is fine')
    assert.equal(untracked(path.join(customNodes, 'Not-There')), false)
    // the GitHub pack's pinned commit, in a local repo standing in for GitHub
    const origin = path.join(tmp, 'origin-old')
    fs.mkdirSync(origin)
    const git = (cwd, ...a) => spawnSync('git', ['-C', cwd, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8' }).stdout.trim()
    git(origin, 'init', '-q', '-b', 'main')
    fs.writeFileSync(path.join(origin, '__init__.py'), 'x = 1\n')
    git(origin, 'add', '-A')
    git(origin, 'commit', '-q', '-m', 'pinned')
    const pinned = git(origin, 'rev-parse', 'HEAD')
    const manifest = {
      node_packs: [
        { dir: 'comfyui-minimaxh3-contex-loop', label: 'Context Loop', registry: 'https://cdn.comfy.org/x/0.7.3/node.zip', classes: ['L'] },
        { dir: 'ComfyUI-Old-Git', label: 'Old Git', git: origin, commit: pinned, classes: ['G'] },
        { dir: 'ComfyUI-Tracked', label: 'Tracked', registry: 'https://cdn.comfy.org/y/1/node.zip', classes: ['T'] },
        { dir: 'ComfyUI-Cloned', label: 'Cloned', git: origin, commit: pinned, classes: ['C'] },
        { dir: 'IV-Own', label: 'IV Studio', bundled: 'comfy_nodes/iv', version: 3, classes: ['I'] }
      ]
    }
    assert.deepEqual(packsUntracked(manifest, customNodes, { git: true }).map((p) => p.label), ['Context Loop', 'Old Git'], 'only the two unpacked ones; never IV Studio’s own')
    assert.deepEqual(packsUntracked(manifest, customNodes, { git: false }).map((p) => p.label), ['Context Loop'], 'without git a GitHub pack can’t be repaired, so it isn’t offered')
    const before = fs.readFileSync(path.join(customNodes, 'comfyui-minimaxh3-contex-loop', '__init__.py'), 'utf8')
    const offered = packsUntracked(manifest, customNodes, { git: true })
    const untouched = await installPacks(offered, { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources') })
    assert.deepEqual(untouched.map((r) => r.status), ['skipped', 'skipped'], 'only the folders Setup offers to repair are changed')
    assert.equal(untracked(path.join(customNodes, 'comfyui-minimaxh3-contex-loop')), true)
    const results = await installPacks(offered, { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources'), repair: offered.map((p) => p.dir) })
    assert.deepEqual(results.map((r) => r.status), ['repaired', 'repaired'], JSON.stringify(results))
    assert.equal(fs.readFileSync(path.join(customNodes, 'comfyui-minimaxh3-contex-loop', '.tracking'), 'utf8'), '__init__.py\npyproject.toml', 'Manager’s record, as its own install writes it')
    assert.equal(fs.readFileSync(path.join(customNodes, 'comfyui-minimaxh3-contex-loop', '__init__.py'), 'utf8'), before, 'its files unchanged')
    assert.equal(git(path.join(customNodes, 'ComfyUI-Old-Git'), 'rev-parse', 'HEAD'), pinned, 'the GitHub pack is now a checkout of its pinned commit')
    assert.equal(git(path.join(customNodes, 'ComfyUI-Old-Git'), 'status', '--porcelain'), '', 'with its files exactly as they were')
    assert.deepEqual(packsUntracked(manifest, customNodes, { git: true }), [], 'nothing left to repair, so it isn’t offered again')
    // the update pop-up's sentence for them
    assert.equal(ivPacksText([{ why: 'untracked' }]), 'IV Studio fixes 1 node pack ComfyUI-Manager lists as invalid.')
    assert.equal(ivPacksText([{ why: 'missing' }, { why: 'untracked' }, { why: 'untracked' }]), 'IV Studio adds 1 node pack it needs and fixes 2 node packs ComfyUI-Manager lists as invalid.')
  })

  await ok('the VE_CLI.exe render error says what to press', () => {
    const raw = "DLSS5_Enhance_Video: Could not find VE_CLI.exe. Searched: [WindowsPath('D:/x/runtime')]. Run install_runtime.py or set DLSS5_V15_RUNTIME_DIR."
    assert.match(explainRenderError(raw), /Install missing node packs/)
    assert.ok(explainRenderError(raw).includes(raw))
    assert.equal(explainRenderError('KSampler: out of memory'), 'KSampler: out of memory')
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(`\n${n} checks passed`)
