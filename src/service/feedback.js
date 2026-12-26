// Feedback, main-process side: a bug, an idea or a kind word, sent to IV Studio's maker by email. Nothing is sent until the
// person writes something and presses Send, and only what the window showed them goes: their words, the kind, IV Studio's
// version and system, their email if they typed one (so they can be answered), and the scrubbed problem report
// (report.js) if they left it ticked. It goes to one place, the iv-app-feedback function, which holds the address the
// mail goes to; no key and no address lives in the app. Test copies send to a local stand-in (src/main/index.js).
export const FEEDBACK_URL = 'https://utajiwjbzrpwjtbcsnly.supabase.co/functions/v1/iv-app-feedback'
export const FEEDBACK_KINDS = ['bug', 'idea', 'love', 'other']
export const FEEDBACK_MAX = 4000
export const REPORT_MAX = 60000
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function createFeedback({ app, version, platform, url = FEEDBACK_URL, fetch: call = globalThis.fetch, timeoutMs = 20000 }) {
  let busy = false
  return {
    // Returns { ok: true } or { ok: false, error, field? }; never throws, so the words typed stay in the window.
    async send({ kind, message, email } = {}, report = null) {
      const words = String(message || '').trim()
      const from = String(email || '').trim()
      if (words.length < 3) return { ok: false, field: 'message', error: 'Write a few words first.' }
      if (words.length > FEEDBACK_MAX) return { ok: false, field: 'message', error: `That’s ${words.length.toLocaleString('en-US')} characters. Up to ${FEEDBACK_MAX.toLocaleString('en-US')} fit.` }
      if (from && (from.length > 254 || !EMAIL.test(from))) return { ok: false, field: 'email', error: 'That email address doesn’t look right. Fix it, or leave it empty.' }
      if (busy) return { ok: false, error: 'Already sending. One moment.' }
      busy = true
      try {
        const res = await call(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-IV-App': app },
          body: JSON.stringify({
            app,
            app_version: version,
            platform,
            kind: FEEDBACK_KINDS.includes(kind) ? kind : 'other',
            message: words,
            ...(from ? { email: from } : {}),
            ...(report ? { report: String(report).slice(0, REPORT_MAX) } : {})
          }),
          signal: AbortSignal.timeout(timeoutMs)
        })
        const body = await res.json().catch(() => ({}))
        if (res.ok && body.ok) return { ok: true }
        if (res.status === 400 && body.error) return { ok: false, field: body.field, error: body.error }
        if ((res.status === 429 || res.status === 503) && body.error) return { ok: false, error: body.error }
        return { ok: false, error: 'It didn’t go through. Your words are still here: try again in a little while.' }
      } catch {
        return { ok: false, error: 'Couldn’t reach us. Your words are still here: check your connection and try again.' }
      } finally {
        busy = false
      }
    }
  }
}
