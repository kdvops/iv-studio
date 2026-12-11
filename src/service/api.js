// The services IV Studio offers its windows, kept apart from how a window reaches them. A desktop window calls a
// channel over Electron IPC; a browser calls the same channel over HTTP (src/service/webbridge.js). Everything in
// the main process registers here once, so both get identical behaviour and identical error messages.

const services = new Map()
const sinks = new Set()

// Register one service. Re-registering a channel replaces it, the same way ipcMain.handle does.
export function registerChannel(channel, fn) {
  services.set(channel, fn)
}

export function channelNames() {
  return [...services.keys()]
}

// Run a service and wrap the answer the way the window expects it: ok with a value, or not ok with the message
// to show. Nothing here may throw, or a browser tab sees an unhandled rejection instead of an error card.
export async function invokeChannel(channel, args = []) {
  const fn = services.get(channel)
  if (!fn) return { ok: false, error: `IV Studio has no service for ${channel}` }
  try {
    return { ok: true, value: await fn(...args) }
  } catch (err) {
    return { ok: false, error: err.message, errors: err.errors }
  }
}

// Send an event to every window listening. A sink that throws (a browser tab that just closed) is dropped by us and
// never stops the others hearing.
export function broadcast(channel, payload) {
  for (const sink of [...sinks]) {
    try {
      sink(channel, payload)
    } catch {
      sinks.delete(sink)
    }
  }
}

// Start listening for events. Returns the function that stops.
export function addSink(sink) {
  sinks.add(sink)
  return () => sinks.delete(sink)
}
