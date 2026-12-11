import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { ivstudioShape } from '../shared/api-shape.js'

// Every call resolves to its value or throws the service's error message.
const call =
  (channel) =>
  async (...args) => {
    const r = await ipcRenderer.invoke(channel, ...args)
    if (!r.ok) throw Object.assign(new Error(r.error), { errors: r.errors })
    return r.value
  }
const on = (channel) => (cb) => {
  const listener = (_e, payload) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

// The API itself lives in src/shared/api-shape.js so the browser copy (src/renderer/src/web-bridge.js) exposes the
// exact same surface over HTTP. Adding a service in one place gives it to both.
contextBridge.exposeInMainWorld('ivstudio', ivstudioShape(call, on, (file) => webUtils.getPathForFile(file)))
