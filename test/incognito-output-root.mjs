// Incognito finds ComfyUI's real output folder when ComfyUI was started with --output-directory (found in the real
// test round of 2026-12-13: a portable ComfyUI started with --output-directory elsewhere has its own empty output folder
// beside custom_nodes, so the custom_nodes guess named the wrong folder; Incognito pictures stayed in the real output
// folder and Shred looked in the wrong place). Scratch folders and a stand-in ComfyUI client only.
//   node test/incognito-output-root.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findOutputRoot, outputFromArgv } from '../src/service/incogvault.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log(`ok  ${name}`))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-incog-root-'))
const dir = (...p) => (fs.mkdirSync(path.join(tmp, ...p), { recursive: true }), path.join(tmp, ...p))
// the portable install: its custom_nodes with an empty output folder beside it
const portableNodes = dir('portable', 'ComfyUI', 'custom_nodes')
const portableOut = dir('portable', 'ComfyUI', 'output')
// where it really saves (--output-directory) and a --base-directory install
const realOut = dir('real', 'ComfyUI', 'output')
const baseDir = dir('base')
const baseOut = dir('base', 'output')
const comfy = (argv, { stats = true } = {}) => ({
  req: async (p) => {
    if (p === '/system_stats') {
      if (!stats) throw new Error('404')
      return { system: { os: 'nt', argv } }
    }
    if (p === '/internal/folder_paths') return { custom_nodes: [[portableNodes, []]] }
    throw new Error(`unexpected ${p}`)
  }
})

try {
  await ok('outputFromArgv reads --output-directory in both forms, then --base-directory', () => {
    assert.equal(outputFromArgv(['ComfyUI\\main.py', '--output-directory', realOut]), path.normalize(realOut))
    assert.equal(outputFromArgv(['main.py', `--output-directory=${realOut}`]), path.normalize(realOut))
    assert.equal(outputFromArgv(['main.py', '--base-directory', baseDir]), path.join(baseDir, 'output'))
    assert.equal(outputFromArgv(['main.py', '--base-directory', baseDir, '--output-directory', realOut]), path.normalize(realOut))
  })
  await ok('outputFromArgv ignores relative paths, a missing value and no argv', () => {
    assert.equal(outputFromArgv(['main.py', '--output-directory', 'output']), null)
    assert.equal(outputFromArgv(['main.py', '--output-directory']), null)
    assert.equal(outputFromArgv(['main.py', '--listen']), null)
    assert.equal(outputFromArgv(undefined), null)
  })
  await ok('started with --output-directory: that folder, not the empty one beside custom_nodes', async () => {
    const argv = ['ComfyUI\\main.py', '--async-offload', '1', '--output-directory', realOut, '--input-directory', path.join(tmp, 'real', 'ComfyUI', 'input')]
    assert.equal(await findOutputRoot({ comfy: comfy(argv) }), path.normalize(realOut))
  })
  await ok('the argv beats a cached folder from before (a wrong guess kept in settings)', async () => {
    assert.equal(await findOutputRoot({ comfy: comfy(['main.py', '--output-directory', realOut]), cached: portableOut }), path.normalize(realOut))
  })
  await ok('--base-directory: its output folder', async () => {
    assert.equal(await findOutputRoot({ comfy: comfy(['main.py', '--base-directory', baseDir]) }), baseOut)
  })
  await ok('a saved file’s full path still wins', async () => {
    const hint = { fullpath: path.join(baseOut, 'sub', 'a.png'), subfolder: 'sub', filename: 'a.png' }
    assert.equal(await findOutputRoot({ comfy: comfy(['main.py', '--output-directory', realOut]), hints: [hint] }), baseOut)
  })
  await ok('no flag, a folder that is not there, or no /system_stats: as before (cached, then beside custom_nodes)', async () => {
    assert.equal(await findOutputRoot({ comfy: comfy(['main.py']) }), portableOut)
    assert.equal(await findOutputRoot({ comfy: comfy(['main.py', '--output-directory', path.join(tmp, 'gone')]) }), portableOut)
    assert.equal(await findOutputRoot({ comfy: comfy([], { stats: false }), cached: realOut }), realOut)
    assert.equal(await findOutputRoot({ comfy: comfy([], { stats: false }) }), portableOut)
  })
  await ok('ComfyUI not reachable: the cache, then the Settings folder', async () => {
    const down = { req: async () => Promise.reject(new Error('down')) }
    assert.equal(await findOutputRoot({ comfy: down, cached: realOut }), realOut)
    assert.equal(await findOutputRoot({ comfy: down, folder: path.join(tmp, 'portable', 'ComfyUI') }), portableOut)
  })
  console.log(`\n${n} passed`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
