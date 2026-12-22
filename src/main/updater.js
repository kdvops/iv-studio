// IV Studio updates itself from GitHub Releases (latest.yml is published next to the installer), the same
// way IV Downloader does: it checks on launch and every six hours, downloads a new version in the
// background, and installs it when the person clicks "Restart to update" or quits the app.
// IV_STUDIO_UPDATE_FEED (a URL with a latest.yml) points a test copy at a local feed; such a copy never
// installs on quit, so a test can't replace the installed app.
import { app, shell } from 'electron'
import electronUpdater from 'electron-updater'
import { dataLocation } from '../service/paths'
import { notesOf } from '../service/appupdate'
import { initMacUpdater } from './macupdater'
import { initPortableUpdater } from './portableupdater'

const { autoUpdater } = electronUpdater
const SIX_HOURS = 6 * 60 * 60 * 1000
const TEST_FEED = process.env.IV_STUDIO_UPDATE_FEED
// macOS's own updater installs only into an app signed with an Apple Developer ID, so a Mac copy uses IV Studio's
// own (macupdater.js): the same download in the background and one-click install, swapping the app bundle itself.
// The portable copy (a "data" folder beside IV Studio.exe, see paths.js) has its own too (portableupdater.js): the
// installer would put a second copy in Program Files, so it downloads the new portable zip into its data folder and
// swaps the program files in place, keeping the data folder.
export const PORTABLE = dataLocation().source === 'portable'
export const MANUAL = false
const MAC = process.platform === 'darwin' && !PORTABLE
const WIN_PORTABLE = PORTABLE && process.platform === 'win32'
const RELEASES = 'https://github.com/hollisorg/iv-studio/releases/latest'

let state = { status: 'idle', version: app.getVersion(), available: null, percent: null, error: null, checkedAt: null, manual: MANUAL, portable: PORTABLE, mac: MAC, why: null }
export const updateState = () => state

// allowed: () => false while nothing may leave this PC (Local only in Incognito, localonly.js): no check is made
export function initUpdater(onChange, { allowed = null } = {}) {
  const set = (patch) => {
    state = { ...state, ...patch }
    onChange(state)
  }

  // Development builds have no app-update.yml; only packaged builds check. IV_STUDIO_FAKE_UPDATE (a version, test
  // copies only) shows that version as downloaded, so a test can drive the update pop-up; installing it does nothing.
  if (!app.isPackaged) {
    const fake = process.env.IV_STUDIO_FAKE_UPDATE
    if (fake) {
      set({ status: 'ready', available: fake, percent: 100, notes: 'A test update. Nothing installs.' })
      return { check: async () => state, install: () => (set({ fakeInstalled: (state.fakeInstalled || 0) + 1 }), true) }
    }
    set({ status: 'dev' })
    return { check: async () => state, install: () => false }
  }

  if (MAC) return initMacUpdater({ set, get: () => state, testFeed: TEST_FEED })
  if (WIN_PORTABLE) return initPortableUpdater({ set, get: () => state, testFeed: TEST_FEED })

  if (TEST_FEED) autoUpdater.setFeedURL({ provider: 'generic', url: TEST_FEED })
  autoUpdater.autoDownload = !MANUAL
  autoUpdater.autoInstallOnAppQuit = !TEST_FEED && !MANUAL

  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: null }))
  autoUpdater.on('update-not-available', () => set({ status: 'current', available: null, checkedAt: new Date().toISOString() }))
  autoUpdater.on('update-available', (info) => set({ status: MANUAL ? 'available' : 'downloading', available: info.version, percent: MANUAL ? null : 0, checkedAt: new Date().toISOString() }))
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: p.percent }))
  autoUpdater.on('update-downloaded', (info) => {
    set({ status: 'ready', available: info.version, percent: 100, notes: notesOf(info.releaseNotes) })
    // the Linux CI's update check (scripts/ci-linux.sh): a test copy on a local feed installs and reopens at once
    if (TEST_FEED && process.env.IV_STUDIO_UPDATE_SELFTEST === '1') setTimeout(() => autoUpdater.quitAndInstall(true, true), 500)
  })
  autoUpdater.on('error', (err) => {
    const message = String(err?.message || err)
    // With no published release yet (drafts only), GitHub has no "latest" to report.
    if (/Unable to find latest version/i.test(message)) return set({ status: 'current', error: null })
    set({ status: 'error', error: message.split('\n')[0] })
  })

  const check = async () => {
    if (state.status === 'downloading' || state.status === 'ready') return state
    if (allowed && !allowed()) return state
    try {
      await autoUpdater.checkForUpdates()
    } catch {
      /* reported through the error event */
    }
    return state
  }
  setTimeout(check, 10_000)
  setInterval(check, SIX_HOURS)

  return {
    check,
    // Silent install, then IV Studio opens again on the new version.
    install: () => {
      if (MANUAL) {
        if (state.status !== 'available') return false
        shell.openExternal(RELEASES)
        return true
      }
      if (state.status !== 'ready') return false
      autoUpdater.quitAndInstall(true, true)
      return true
    }
  }
}
