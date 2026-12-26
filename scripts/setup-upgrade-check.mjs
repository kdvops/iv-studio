// Installs one version with its real Setup.exe, puts a person's files in the install folder, updates it with another
// Setup.exe and checks they are all still there: for one user, and (as administrator) for all users.
//   node scripts/setup-upgrade-check.mjs <product name> <old Setup.exe> <new Setup.exe>
// It installs and uninstalls the product, so "IV Studio" itself only runs on GitHub's disposable machines
// (.github/workflows/windows.yml). Other names are for trying this script out (installer-keeps-data-selftest.mjs's
// test product).
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const [name, oldSetup, newSetup] = process.argv.slice(2)
if (!name || !oldSetup || !newSetup) throw new Error('Usage: setup-upgrade-check.mjs <product name> <old Setup.exe> <new Setup.exe>')
const disposable = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
if (!/^IV Update Test/.test(name) && !disposable) throw new Error(`${name} is only installed on GitHub's disposable machines: this would replace the copy on this PC.`)
const admin = spawnSync('net', ['session'], { stdio: 'ignore' }).status === 0

const run = (exe, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(path.resolve(exe), args, { stdio: 'ignore', windowsVerbatimArguments: true })
    const t = setTimeout(() => (p.kill(), reject(new Error(`${path.basename(exe)} ${args.join(' ')} didn't finish in 5 minutes`))), 300_000)
    p.on('error', reject).on('exit', (code) => (clearTimeout(t), resolve(code)))
  })
const write = (p, s) => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, s))
const MINE = ['My studio/projects/p1/project.json', 'My studio/settings.json', 'IV Studio/media/face.png', 'data/projects/p2.json', 'ComfyUI/main.py', 'notes.txt']

let failed = 0
const check = (what, ok, more = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${more}`}`)
}

async function tryMode(mode, dir) {
  const kept = `${dir} (kept while updating)`
  const asar = () => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'resources', 'app.asar'))).digest('hex')
  const lost = () => MINE.filter((f) => !fs.existsSync(path.join(dir, f)) || fs.readFileSync(path.join(dir, f), 'utf8') !== `mine ${f}`).join(', ')
  const uninstall = async () => {
    const un = path.join(dir, `Uninstall ${name}.exe`)
    return fs.existsSync(un) ? run(un, ['/S', `_?=${dir}`]) : null
  }
  if (fs.existsSync(dir)) throw new Error(`${dir} is already there.`)
  for (const [how, args] of [['updating itself', ['--updated', '/S']], ['running Setup.exe', ['/S', `/${mode}`]]]) {
    const code = await run(oldSetup, ['/S', `/${mode}`])
    if (code !== 0 || !fs.existsSync(path.join(dir, `${name}.exe`))) throw new Error(`the old version didn't install in ${dir} (exit ${code})`)
    const before = asar()
    for (const f of MINE) write(path.join(dir, f), `mine ${f}`)
    const up = await run(newSetup, args)
    check(`${mode}, ${how}: the update finished`, up === 0, `exit ${up}`)
    check(`${mode}, ${how}: it is the new version`, fs.existsSync(path.join(dir, `${name}.exe`)) && asar() !== before, 'the program files are the old ones')
    check(`${mode}, ${how}: every file is still there`, !lost(), `lost ${lost()}`)
    check(`${mode}, ${how}: nothing is left set aside`, !fs.existsSync(kept), kept)
    await uninstall()
    check(`${mode}, ${how}: uninstalling removes the program and leaves the files`, !fs.existsSync(path.join(dir, `${name}.exe`)) && !lost(), `lost ${lost()}`)
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

await tryMode('currentuser', path.join(process.env.LOCALAPPDATA, 'Programs', name))
if (admin) await tryMode('allusers', path.join(process.env.ProgramFiles, name))
else if (disposable) check('all users', false, 'this machine isn\u2019t an administrator')
else console.log('skip allusers: not an administrator')
process.exit(failed ? 1 : 0)
