// IV Studio switches turned on and off from the environment: a container reads its settings from .env, where
// leaving a line blank or writing 0 both mean "no". Reading a switch with `!!process.env.NAME` would take 0 as
// yes and mark the session cookie Secure over a plain http:// address, which locks a person out of their own
// app, so every switch that means yes or no is read here.
const OFF = new Set(['', '0', 'false', 'no', 'off'])
const ON = new Set(['1', 'true', 'yes', 'on'])

// Is this switch on? Reads process.env[name] unless the caller already has the value. Blank, 0, false, no and
// off answer no; 1, true, yes and on answer yes; any other word answers yes too, so an unexpected value
// behaves like a flag that was set. Nothing set at all falls back to `defaultValue`.
export function envFlag(name, defaultValue = false, value = undefined) {
  const raw = value !== undefined && value !== null ? value : name ? process.env[name] : undefined
  if (raw === undefined || raw === null) return defaultValue
  const text = String(raw).trim().toLowerCase()
  if (OFF.has(text)) return false
  if (ON.has(text)) return true
  return String(raw).trim() !== ''
}
