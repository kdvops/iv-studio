// The main process's side of Settings → Incognito: renders kept out of ComfyUI (incogvault.js), Local only
// (localonly.js), clean exports (cleanexport.js), Shred Incognito and auto-delete (incogshred.js).
// index.js makes one with incognitoData(...) and calls setup() once the app is ready.
import fs from 'node:fs'
import path from 'node:path'
import { session } from 'electron'
import { IncognitoVault, findOutputRoot, siblingRoots } from '../service/incogvault'
import { LOCAL_ONLY_BLOCKS, blocksRequest, hermesIsLocal, installLocalOnly, localOnlyOn, writerGoesOnline } from '../service/localonly'
import { cleanCopy, cleanExportsOn, cleanerFor } from '../service/cleanexport'
import { AUTO_DELETE_DAYS, SHRED_WORD, autoDelete, autoDeleteNotice, clearSettingsKeys, shred, shredPlan } from '../service/incogshred'

const PICTURE_OR_MEDIA = /\.(png|jpe?g|webp|mp4|m4v|mov|mkv|webm|avi|mp3|m4a|aac|wav|flac|ogg|opus)$/i
const MARKER = 'incognito-shred.json'
const mb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.max(b ? 1 : 0, Math.round(b / 1024))} KB`)

export function incognitoData({ BASE, DATA, INCOGNITO, readSettings, writeSettings, handle, send, studio, ffmpeg, videosDir, busy, restartNormal }) {
  const settings = () => readSettings(BASE)
  const localOnly = () => localOnlyOn(settings(), INCOGNITO)
  const cleanExport = cleanerFor({ settings, incognito: INCOGNITO, ffmpeg })
  let notice = null
  const tell = (text) => {
    if (!text) return
    notice = text
    send('incogdata:notice', text)
  }
  const remember = (dir) => {
    try {
      if (dir && settings().comfyOutputDir !== dir) writeSettings({ comfyOutputDir: dir }, BASE)
    } catch {}
  }
  // ComfyUI's output folder on this PC, without waiting long: from the last render, the cache, ComfyUI or Settings
  const outputRoot = async () => {
    const s = settings()
    const comfy = studio()?.comfy
    const local = comfy && !comfy.remote
    const r = await findOutputRoot({ comfy: local ? comfy : { req: () => Promise.reject(new Error('remote')) }, cached: s.comfyOutputDir, folder: s.comfyFolder })
    if (r) remember(r)
    return r
  }

  const vaultFor = (getStudio) =>
    new IncognitoVault({
      dataDir: DATA,
      comfy: () => getStudio().comfy,
      isActive: () => INCOGNITO && settings().incognitoVault !== false,
      privateFolder: () => settings().privateFolder,
      folder: () => settings().comfyFolder,
      cached: () => settings().comfyOutputDir,
      remember
    })

  // Show in folder from Incognito (or everywhere, when asked): a clean copy is shown, the kept file stays as it is
  async function revealable(p) {
    if (!p || !PICTURE_OR_MEDIA.test(p) || !cleanExportsOn(settings(), INCOGNITO)) return p
    const dest = path.join(videosDir(), 'Clean copies', path.basename(p))
    if (path.resolve(dest).toLowerCase() === path.resolve(p).toLowerCase()) return p
    return cleanCopy(p, dest, { ffmpeg })
  }

  async function plan() {
    const p = shredPlan({ base: BASE, comfyOutput: await outputRoot().catch(() => null), settings: settings() })
    const raw = (() => {
      try {
        return JSON.parse(fs.readFileSync(path.join(BASE, 'settings.json'), 'utf8'))
      } catch {
        return {}
      }
    })()
    return { ...p, lock: !!raw.incognitoPin || Object.keys(raw).some((k) => k.startsWith('incognitoLock')), inIncognito: INCOGNITO, word: SHRED_WORD }
  }

  // Everything Incognito: ComfyUI's history of its prompts, what the vault put back, the folders, the lock settings
  async function doShred() {
    const comfy = studio()?.comfy
    const jobsDir = path.join(BASE, 'incognito', 'jobs')
    if (comfy && !comfy.remote && fs.existsSync(jobsDir)) {
      const ids = fs.readdirSync(jobsDir).flatMap((f) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(jobsDir, f), 'utf8')).promptId || []
        } catch {
          return []
        }
      })
      await comfy.deleteHistory(ids).catch(() => {})
    }
    const vault = INCOGNITO ? studio()?.vault : new IncognitoVault({ dataDir: path.join(BASE, 'incognito'), comfy: () => studio()?.comfy, isActive: () => true, privateFolder: () => settings().privateFolder, cached: () => settings().comfyOutputDir, folder: () => settings().comfyFolder })
    await vault?.sweep().catch(() => {})
    const r = shred(await plan())
    // the Incognito lock (incognitoguard.js): its PIN hash, wrong tries, Windows Hello choice and open marker
    clearSettingsKeys(BASE, 'incognitoLock', { incognito: false, incognitoTicket: null, incognitoPin: null, incognitoPinTries: null, incognitoHello: false, incognitoOpen: null })
    return r
  }

  function setup() {
    // Local only: every web request of this process (fetch) and of the window (its session)
    installLocalOnly({ isActive: localOnly, blocked: (err) => send('incogdata:blocked', err.message) })
    try {
      session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => cb({ cancel: blocksRequest(d.url) }))
    } catch {}

    handle('incogdata:status', () => {
      const s = settings()
      const hermesLocal = hermesIsLocal()
      return {
        incognito: INCOGNITO,
        localOnly: localOnly(),
        settings: { incognitoVault: s.incognitoVault !== false, incognitoLocalOnly: !!s.incognitoLocalOnly, incognitoCleanExports: s.incognitoCleanExports !== false, cleanExportsEverywhere: !!s.cleanExportsEverywhere, incognitoAutoDelete: s.incognitoAutoDelete || 0 },
        rendersDir: path.join(BASE, 'incognito', 'renders'),
        privateFolder: s.privateFolder,
        blocks: LOCAL_ONLY_BLOCKS,
        online: Object.fromEntries(['local', 'claude', 'codex', 'hermes', 'openai', 'openrouter', 'contextir'].map((w) => [w, writerGoesOnline(w, s, { hermesLocal })])),
        autoDeleteDays: AUTO_DELETE_DAYS
      }
    })
    handle('incogdata:notice', () => {
      const n = notice
      notice = null
      return n
    })
    handle('incogdata:shredPlan', () => plan())
    handle('incogdata:shred', async (word) => {
      if (String(word || '').trim() !== SHRED_WORD) throw new Error(`Type ${SHRED_WORD} to shred Incognito.`)
      const waits = busy()
      if (waits.length) throw new Error(`Shred when it's done: ${waits.join(' and ')}.`)
      const r = await doShred()
      const said = `Shredded ${r.files} file${r.files === 1 ? '' : 's'} (${mb(r.bytes)}).`
      if (INCOGNITO) {
        // what this run still held is finished at the next start, in the normal space
        try {
          fs.writeFileSync(path.join(BASE, MARKER), JSON.stringify({ at: new Date().toISOString(), said }))
        } catch {}
        setTimeout(restartNormal, 300)
        return { ...r, said, restarting: true }
      }
      return { ...r, said }
    })

    // started after a Shred from inside Incognito: whatever was still held then goes now
    const marker = path.join(BASE, MARKER)
    if (!INCOGNITO && fs.existsSync(marker)) {
      ;(async () => {
        let said = ''
        try {
          said = JSON.parse(fs.readFileSync(marker, 'utf8')).said || ''
        } catch {}
        const r = await doShred().catch(() => null)
        fs.rmSync(marker, { force: true })
        tell(`Incognito was shredded. ${said}${r?.failed ? ` ${r.failed} file${r.failed === 1 ? '' : 's'} couldn’t be removed.` : ''}`.trim())
      })()
    }
    // auto-delete at each start of Incognito
    const days = Number(settings().incognitoAutoDelete) || 0
    if (INCOGNITO && days) {
      ;(async () => {
        const out = await outputRoot().catch(() => null)
        const r = autoDelete({ dataDir: DATA, days, comfy: siblingRoots(out), priv: settings().privateFolder })
        tell(autoDeleteNotice(r, days))
      })()
    }
  }

  return { outputRoot, setup, vaultFor, cleanExport, revealable, localOnly }
}
