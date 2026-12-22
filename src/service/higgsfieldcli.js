// MAGI-2 on the person's Higgsfield plan: Higgsfield's own CLI (@higgsfield/cli, the `hf` binary), signed in with
// their Higgsfield account in their browser. A take costs plan credits (2.5 a second for MAGI-2, read from the CLI
// before anything runs), not dollars on an API key. No AI sits between the button and the render.
//
//   hf account status --json                 { credits, subscription_plan_type, email }   (email is dropped here)
//   hf generate cost magi_2 <params> --json  { credits }                                    (free)
//   hf generate create magi_2 <params> --json   the started job(s): an id per take
//   hf generate get <id> --json              { id, status, result_url, ... }
//   hf auth login                            browser sign-in (OAuth with PKCE); the token stays in ~/.config/higgsfield
//
// Params go as --name value; media flags (--start-image, --end-image, --image-references, --video-references,
// --audio-references) take a local file (the CLI uploads it) and repeat for several. The CLI can't cancel a job.
// A value starting with @ is read by the CLI as a JSON file (`--prompt @file`), so a prompt like "@image1 is the
// place..." would fail: the prompt always goes as a file holding it as a JSON string (which also keeps long prompts
// off the command line).
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkLocalOnly } from './localonly.js'

const WIN = process.platform === 'win32'
export const PLAN_PAGE = 'https://higgsfield.ai/pricing'
export const CLI_PAGE = 'https://github.com/higgsfield-ai/cli'
export const CLI_INSTALL = 'npm install -g @higgsfield/cli'

// Where Higgsfield's CLI is: IV_STUDIO_HIGGSFIELD_CLI (a stand-in for tests, or a path the person chose), npm's global
// folder (the binary itself, not npm's .cmd wrapper), Homebrew and the install script's folders, then PATH.
export function findHiggsfieldCli(env = process.env) {
  if (env.IV_STUDIO_HIGGSFIELD_CLI) return fs.existsSync(env.IV_STUDIO_HIGGSFIELD_CLI) ? env.IV_STUDIO_HIGGSFIELD_CLI : null
  const home = os.homedir()
  const bin = WIN ? 'hf.exe' : 'hf'
  const spots = [
    WIN ? path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm', 'node_modules', '@higgsfield', 'cli', 'vendor', bin) : null,
    !WIN ? '/opt/homebrew/bin/higgsfield' : null,
    !WIN ? '/usr/local/bin/higgsfield' : null,
    !WIN ? path.join(home, '.local', 'bin', 'higgsfield') : null,
    !WIN ? '/usr/local/lib/node_modules/@higgsfield/cli/vendor/hf' : null,
    !WIN ? '/opt/homebrew/lib/node_modules/@higgsfield/cli/vendor/hf' : null
  ].filter(Boolean)
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const name of WIN ? ['hf.exe', 'higgsfield.exe'] : ['higgsfield', 'hf']) spots.push(path.join(dir, name))
  }
  return spots.find((p) => {
    try {
      return fs.statSync(p).isFile()
    } catch {
      return false
    }
  }) || null
}

// What the CLI said, in words, with a code the window can act on.
export function cliProblem(text, exitCode) {
  const t = String(text || '').replace(/\u001b\[[0-9;]*m/g, '').trim()
  const said = (t.match(/Error:\s*(.+)/) || [])[1]?.trim() || t.split('\n').filter(Boolean).pop() || `exit ${exitCode}`
  const err = (message, code) => Object.assign(new Error(message), { code })
  if (/not authenticated|session expired|auth login|unauthori[sz]ed/i.test(t)) return err('Sign in to Higgsfield again (Settings → Providers → Higgsfield plan). The CLI’s sign-in has run out.', 'signed_out')
  if (/no workspace selected/i.test(t)) return err('Higgsfield’s CLI has no workspace picked yet. Sign in again from IV Studio and it picks yours.', 'no_workspace')
  if (/insufficient|not enough credits|out of credits|top up|balance/i.test(t)) return err(`Higgsfield says there aren’t enough credits on your plan for this (${said}).`, 'no_credit')
  if (/model[_ ]unavailable|not available|disabled|not ready/i.test(t)) return err(`Higgsfield says this model isn’t available right now (${said}). No take was started.`, 'model_unavailable')
  if (/no such host|dial tcp|timeout|connection refused|network/i.test(t)) return err(`Couldn’t reach Higgsfield (${said}).`, 'offline')
  return err(`Higgsfield’s CLI said: ${said}`, 'cli')
}

// The first job id in whatever create printed: an object, an array, or { jobs: [...] }.
export function jobIdsOf(out) {
  const list = Array.isArray(out) ? out : Array.isArray(out?.jobs) ? out.jobs : Array.isArray(out?.job_ids) ? out.job_ids.map((id) => ({ id })) : out ? [out] : []
  return list.map((j) => (typeof j === 'string' ? j : j?.id || j?.job_id || j?.request_id)).filter((id) => typeof id === 'string' && id.length >= 8)
}

// A CLI job, as studio.js's MAGI-2 takes see it: queued / in_progress / completed / failed / nsfw / cancelled.
export function takeStateOf(job) {
  const raw = String(job?.status || '').toLowerCase()
  const status = ['completed', 'failed', 'nsfw', 'cancelled'].includes(raw) ? raw : raw === 'canceled' ? 'cancelled' : /fail|error/.test(raw) ? 'failed' : /queue|pending|wait/.test(raw) || !raw ? 'queued' : 'in_progress'
  const error = job?.error || job?.failure_reason || job?.message || null
  return { status, videoUrl: job?.result_url || job?.results?.[0]?.url || null, error: status === 'failed' || status === 'nsfw' ? error : null }
}

// Swaps --prompt's text for @<file> (a JSON string in a temp file); returns the args and a cleanup.
export function promptAsFile(args, dir = os.tmpdir()) {
  const i = args.indexOf('--prompt')
  if (i < 0 || i + 1 >= args.length) return { args, cleanup: () => {} }
  const folder = fs.mkdtempSync(path.join(dir, 'iv-hf-'))
  const file = path.join(folder, 'prompt.json')
  fs.writeFileSync(file, JSON.stringify(String(args[i + 1])), 'utf8')
  const out = [...args]
  out[i + 1] = `@${file}`
  return { args: out, cleanup: () => fs.rmSync(folder, { recursive: true, force: true }) }
}

export class HiggsfieldPlan {
  constructor(exe, { timeout = 120000, env = process.env } = {}) {
    this.exe = exe
    this.timeout = timeout
    this.env = env
  }

  // A stand-in script (tests) runs under this Node/Electron; the real CLI runs as itself.
  command(args) {
    if (/\.(mjs|cjs|js)$/i.test(this.exe)) return { file: process.execPath, args: [this.exe, ...args], env: { ELECTRON_RUN_AS_NODE: '1' } }
    return { file: this.exe, args, env: {} }
  }

  run(given, { json = true, timeout = this.timeout } = {}) {
    // Local only in Incognito (localonly.js): the CLI talks to Higgsfield's servers
    try {
      checkLocalOnly('Higgsfield')
    } catch (err) {
      return Promise.reject(err)
    }
    const { args, cleanup } = promptAsFile(given)
    const c = this.command([...args, ...(json ? ['--json'] : []), '--no-color'])
    return new Promise((resolve, reject) => {
      // stdin closed at once (2026-12-18): with no --prompt (finishing a Kling draft by its id) the CLI reads the prompt
      // from stdin, and an open pipe left it waiting until the timeout. Nothing IV Studio sends needs stdin.
      const child = execFile(c.file, c.args, { env: { ...this.env, ...c.env, NO_COLOR: '1', HIGGSFIELD_INSTALL_METHOD: 'iv-studio' }, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
        cleanup()
        const text = `${stdout || ''}\n${stderr || ''}`
        if (err) return reject(err.code === 'ENOENT' ? Object.assign(new Error('Higgsfield’s CLI isn’t installed.'), { code: 'no_cli' }) : err.killed ? Object.assign(new Error('Higgsfield’s CLI didn’t answer in time.'), { code: 'offline' }) : cliProblem(text, err.code))
        if (/^\s*Error:/m.test(stdout || '') && !/^\s*[[{]/.test(stdout || '')) return reject(cliProblem(text, 0))
        if (!json) return resolve(stdout)
        try {
          resolve(JSON.parse(String(stdout).slice(String(stdout).search(/[[{]/))))
        } catch {
          reject(cliProblem(text || 'an answer that isn’t JSON', 0))
        }
      })
      child.stdin?.end()
    })
  }

  // { signedIn, credits, plan } without the account's email; a CLI that isn't signed in answers signedIn:false.
  async account() {
    try {
      const a = await this.run(['account', 'status'], { timeout: 30000 })
      return { signedIn: true, credits: Number(a?.credits ?? NaN), plan: a?.subscription_plan_type || null }
    } catch (err) {
      if (err.code === 'signed_out' || err.code === 'no_workspace') return { signedIn: false, credits: null, plan: null, problem: err.code }
      throw err
    }
  }

  // After the browser sign-in the CLI has no workspace picked: pick the person's own (the one they own, else the only one).
  async pickWorkspace() {
    const list = await this.run(['workspace', 'list'], { timeout: 30000 })
    if (!Array.isArray(list) || !list.length) return null
    if (list.some((w) => w.is_selected)) return list.find((w) => w.is_selected).id
    const mine = list.filter((w) => w.user_role === 'owner')
    const pick = mine.length === 1 ? mine[0] : list.length === 1 ? list[0] : null
    if (!pick) return null
    await this.run(['workspace', 'set', pick.id], { json: false, timeout: 30000 })
    return pick.id
  }

  // Opens the browser sign-in and waits for it (up to 10 minutes).
  login() {
    try {
      checkLocalOnly('Higgsfield')
    } catch (err) {
      return Promise.reject(err)
    }
    const c = this.command(['auth', 'login'])
    return new Promise((resolve, reject) => {
      const p = spawn(c.file, c.args, { env: { ...this.env, ...c.env, NO_COLOR: '1' }, windowsHide: true })
      let text = ''
      p.stdout.on('data', (d) => (text += d))
      p.stderr.on('data', (d) => (text += d))
      const t = setTimeout(() => (p.kill(), reject(Object.assign(new Error('The Higgsfield sign-in wasn’t finished in the browser.'), { code: 'signed_out' }))), 600000)
      p.on('error', (err) => (clearTimeout(t), reject(err.code === 'ENOENT' ? Object.assign(new Error('Higgsfield’s CLI isn’t installed.'), { code: 'no_cli' }) : err)))
      p.on('close', (code) => (clearTimeout(t), code === 0 ? resolve(true) : reject(cliProblem(text, code))))
    })
  }

  // model: Higgsfield's job type (magi_2, or seedance_2_5 for Seedance 2.5)
  async cost(params, model = 'magi_2') {
    const r = await this.run(['generate', 'cost', model, ...params], { timeout: 60000 })
    const credits = Number(r?.credits)
    if (!Number.isFinite(credits)) throw new Error('Higgsfield’s CLI gave no price.')
    return credits
  }

  // No retries: a second try could be a second charge. Returns the job id. A failure other than "not signed in" may
  // still have started the job (the CLI timed out, or printed no id): err.sendState = 'maybe', so nobody sends it
  // again (queue.js).
  async create(params, model = 'magi_2') {
    const out = await this.run(['generate', 'create', model, ...params], { timeout: 600000 }).catch((err) => {
      if (!['signed_out', 'no_workspace', 'no_cli', 'no_credit', 'model_unavailable'].includes(err.code)) err.sendState = 'maybe'
      throw err
    })
    const ids = jobIdsOf(out)
    if (!ids.length) throw Object.assign(new Error('Higgsfield’s CLI didn’t say which job it started. Check your Higgsfield library before trying again.'), { sendState: 'maybe' })
    return ids[0]
  }

  async get(id) {
    return takeStateOf(await this.run(['generate', 'get', id], { timeout: 60000 }))
  }
}
