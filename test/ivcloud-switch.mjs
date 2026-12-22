// IV Cloud is switched off for IV Studio 1.3 (Matthew: "Hide the IV Cloud card for now"; its server functions and
// /studio-signin page aren't live yet). ivcloudswitch.js: off, the window offers nothing of IV Cloud, the provider
// switch and its sign-in refuse it, and a saved choice of it reads as Modal on this PC. IV_STUDIO_IVCLOUD=1 turns it
// on for one run. Nothing here talks to IV Cloud.
//   node test/ivcloud-switch.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { IV_CLOUD_ON } from '../src/service/ivcloudswitch.js'
import { readSettings } from '../src/service/paths.js'

let failed = 0
const check = (name, ok, more = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !more ? '' : `: ${more}`}`)
  if (!ok) failed++
}
const src = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const sw = src('src/service/ivcloudswitch.js')
check('the switch is off in the code', /^const ON = false$/m.test(sw))
check('so IV Cloud is off in this run', process.env.IV_STUDIO_IVCLOUD === '1' || IV_CLOUD_ON === false)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ivcloud-switch-'))
const save = (s) => fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(s))
save({ cloudProvider: 'ivcloud', target: 'cloud', ivCloudToken: 'sealed' })
let s = readSettings(dir)
check('a saved IV Cloud choice reads as Modal', s.cloudProvider === 'modal', s.cloudProvider)
check('and renders on this PC', s.target === 'local', s.target)
check('its saved sign-in is left where it is', s.ivCloudToken === 'sealed')
save({ cloudProvider: 'ivcloud', target: 'local' })
check('on this PC stays on this PC', readSettings(dir).target === 'local')
save({ cloudProvider: 'runpod', target: 'cloud' })
s = readSettings(dir)
check('RunPod in the cloud is untouched', s.cloudProvider === 'runpod' && s.target === 'cloud')
save({ cloudProvider: 'comfycloud', target: 'cloud' })
check('Comfy Cloud is untouched', readSettings(dir).cloudProvider === 'comfycloud')

// IV_STUDIO_IVCLOUD=1: on for that run, the saved choice kept
save({ cloudProvider: 'ivcloud', target: 'cloud' })
const probe = `import { readSettings } from ${JSON.stringify(new URL('../src/service/paths.js', import.meta.url).href)}; import { IV_CLOUD_ON } from ${JSON.stringify(new URL('../src/service/ivcloudswitch.js', import.meta.url).href)}; const s = readSettings(${JSON.stringify(dir)}); console.log(JSON.stringify({ on: IV_CLOUD_ON, p: s.cloudProvider, t: s.target }))`
const on = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', probe], { env: { ...process.env, IV_STUDIO_IVCLOUD: '1' }, encoding: 'utf8' }).trim().split('\n').pop())
check('IV_STUDIO_IVCLOUD=1 turns it on for that run', on.on === true)
check('and keeps the saved IV Cloud choice', on.p === 'ivcloud' && on.t === 'cloud', JSON.stringify(on))
fs.rmSync(dir, { recursive: true, force: true })

const main = src('src/main/index.js')
check('main imports the switch', /import \{ IV_CLOUD_ON \} from '\.\.\/service\/ivcloudswitch\.js'/.test(main))
check('the provider switch refuses IV Cloud while off', /if \(p === 'ivcloud' && !IV_CLOUD_ON\) throw new Error/.test(main))
const signIn = main.slice(main.indexOf("handle('cloud:ivcloudSignIn'"), main.indexOf("handle('cloud:ivcloudCancelSignIn'"))
check('IV Cloud sign-in refuses before opening any page', /if \(!IV_CLOUD_ON\) throw new Error/.test(signIn) && signIn.indexOf('IV_CLOUD_ON') < signIn.indexOf('ivCloudSignIn.start'))
check('cloud:status tells the window', /ivcloudOn: IV_CLOUD_ON,/.test(main))

const page = src('src/renderer/src/components/Cloud.jsx')
check('the Cloud page lists IV Cloud only when on', /PROVIDERS\.filter\(\(p\) => p\.id !== 'ivcloud' \|\| st\.ivcloudOn\)\.map/.test(page))
check('with its old line back when off', page.includes("'All three use your own account. You pay them, not IV Studio.'"))
// the top bar's IV Cloud credits follow the main process: usage.ivCloud is only true on IV Cloud, which readSettings rules out while off
check('the top bar shows IV Cloud credits only on IV Cloud', /if \(usage\.ivCloud\) return <IvCloudMeter/.test(page) && /if \(provider\(\) === 'ivcloud'\) return \{ gpu: 'IV Cloud'/.test(main))
check('Settings → Top bar names IV Cloud only when on', /\$\{IV_CLOUD_ON \? ' On IV Cloud: the credits you have left\.' : ''\}/.test(src('src/renderer/src/topbar.js')))

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
