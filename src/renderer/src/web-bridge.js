import { ivstudioShape } from '../../shared/api-shape.js'

// IV Studio opened in a browser. A desktop window gets window.ivstudio from the preload script; a browser page has no
// preload, so this puts the same object in place before React renders and carries every call to the main process over
// HTTP instead of Electron IPC. install() does nothing when the preload already got there first, so the same renderer
// build runs in both.

// The list of extensions the chat's paperclip takes is in src/service/agentchat.js; repeated here as a browser accept
// string because that file reads the disk and can't be bundled into a page.
const CHAT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'wav', 'mp3', 'flac', 'm4a', 'ogg', 'aac', 'txt', 'md', 'fountain', 'srt', 'vtt', 'json', 'csv']
const ACCEPT = {
  picture: 'image/png,image/jpeg,image/webp,image/bmp,image/gif',
  video: 'video/mp4,video/quicktime,video/webm,video/x-matroska',
  audio: 'audio/*',
  chat: CHAT_EXTENSIONS.map((ext) => '.' + ext).join(',')
}

// The bridge refuses an oversize upload before the browser starts sending it. Sending all the bytes and being
// answered at the end wastes the wait, and a browser that is still writing when the bridge closes the connection
// reports a network error instead of the reason, so name the file up front.
const MAX_UPLOAD = 512 * 1024 * 1024

async function asResult(res) {
  if (!res.ok) {
    // the bridge answers an oversize or malformed call with the reason in JSON, so show that reason and not
    // just the number that came back with it
    const detail = await res.json().catch(() => null)
    throw new Error(detail?.error || `IV Studio answered HTTP ${res.status}`)
  }
  return res.json()
}

function failure(r) {
  return Object.assign(new Error(r.error || 'IV Studio did not answer'), { errors: r.errors })
}

// Same contract as the preload: resolve with the value, or throw the service's message so the screen shows an error.
const call =
  (channel) =>
  async (...args) => {
    const r = await asResult(
      await fetch('/api/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, args })
      })
    )
    if (!r.ok) throw failure(r)
    return r.value
  }

// One event stream for the whole page, split out to each channel. A browser opening several tabs each gets its own, and
// the bridge drops a tab that has gone away the moment one of its callbacks throws.
const listeners = new Map()
let stream = null

function subscribe(channel, cb) {
  if (!stream) {
    stream = new EventSource('/api/events')
    stream.onmessage = (event) => {
      let msg = null
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      const set = listeners.get(msg.channel)
      if (set) for (const fn of [...set]) fn(msg.payload)
    }
  }
  let set = listeners.get(channel)
  if (!set) listeners.set(channel, (set = new Set()))
  set.add(cb)
  return () => set.delete(cb)
}

const on = (channel) => (cb) => subscribe(channel, cb)

// A browser keeps the real path of a file to itself, so webUtils.getPathForFile has no web answer. The bytes are
// uploaded into the data folder instead and every screen works with that copy, which is also what you want when IV
// Studio runs in a container and the file came from the laptop.
const uploadName = (file) => {
  const base = String(file?.name || 'file').replace(/^.*[\\/]/, '')
  const clean = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'file'
  // keep the tail, where the extension is, so two long names still land as two different readable files
  return clean.length > 160 ? `${clean.slice(0, 100)}-${clean.slice(-40)}` : clean
}

async function pathFor(file) {
  if (!file) return null
  if (Number(file.size) > MAX_UPLOAD) {
    throw new Error(`${uploadName(file)} is larger than the ${MAX_UPLOAD / 1048576} MB a browser can hand to IV Studio`)
  }
  const r = await asResult(await fetch(`/api/upload?name=${encodeURIComponent(uploadName(file))}`, { method: 'POST', body: file }))
  if (!r.ok) throw failure(r)
  return r.value
}

// The desktop's picker is a native dialog (main's files:pick). A page opens the browser's picker and uploads what the
// person chose, so a button and a drop target hand the screens the same thing: an array of paths, empty if nothing was
// chosen.
function pickFiles(kind) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    const finish = (run) => {
      input.remove()
      run()
    }
    input.type = 'file'
    input.multiple = kind === 'picture' || kind === 'chat'
    input.accept = ACCEPT[kind] || ''
    input.style.display = 'none'
    // a picker closed without choosing anything arrives as cancel, or as a change with nothing in it
    input.addEventListener('cancel', () => finish(() => resolve([])))
    input.addEventListener('change', async () => {
      const chosen = [...(input.files || [])]
      if (!chosen.length) return finish(() => resolve([]))
      try {
        const paths = await Promise.all(chosen.map(pathFor))
        finish(() => resolve(paths))
      } catch (err) {
        finish(() => reject(err))
      }
    })
    // some browsers only open the picker for an input that is in the page
    document.body.appendChild(input)
    input.click()
  })
}

export function install() {
  if (window.ivstudio) return
  const api = ivstudioShape(call, on, pathFor)
  // says which copy is running, for the About page and so fileurl.js can rewrite media URLs
  api.web = true
  api.files = { ...api.files, pick: pickFiles }
  // The container has no browser to open a link in, so the page opens it in a new tab itself (https only, as main does).
  api.links = {
    ...api.links,
    open: async (url) => {
      if (/^https:\/\//.test(String(url))) window.open(url, '_blank', 'noopener,noreferrer')
      return true
    }
  }
  window.ivstudio = api
}

// put in place as soon as main.jsx imports this module, which is before any screen is loaded - the same head start
// the preload script has on the desktop
install()

window.ivstudioWeb = { install }
