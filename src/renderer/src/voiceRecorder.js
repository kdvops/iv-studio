// Recording what someone says, for IV Studio's own Whisper to write down: the chat's mic (ChatPanel.jsx) and voice
// typing (voiceTyping.js) both record here. The microphone, webm/opus in 250 ms pieces, at most two minutes; the
// microphone is let go as soon as the recording stops or is dropped.
import { useEffect, useRef, useState } from 'react'

// shorter than this is a click, not words (the main process refuses it too)
export const MIN_BYTES = 2000
export const MAX_SECS = 120

// What to say when the microphone can't be used (the chat's own wording, shared).
export function micErrorText(err) {
  const m = String(err?.message || err)
  return /denied|NotAllowed|Permission/i.test(m) ? 'IV Studio isn’t allowed to use the microphone. Allow it in Windows Settings → Privacy → Microphone, then try again.' : /NotFound|device/i.test(m) ? 'No microphone was found.' : m
}

// Starts recording. onTick(secs) about four times a second; onLimit() once at MAX_SECS (the caller stops it).
// Returns { type, stop(): Promise<Uint8Array>, drop() }. Throws what getUserMedia throws (see micErrorText).
export async function openRecorder({ onTick, onLimit, maxSecs = MAX_SECS } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
  let recorder
  try {
    recorder = new MediaRecorder(stream, { mimeType: type })
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop())
    throw err
  }
  const chunks = []
  recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data)
  const t0 = Date.now()
  let limited = false
  const tick = setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000)
    onTick?.(s)
    if (s >= maxSecs && !limited) {
      limited = true
      onLimit?.()
    }
  }, 250)
  const release = () => {
    clearInterval(tick)
    stream.getTracks().forEach((t) => t.stop())
  }
  recorder.start(250)
  return {
    type,
    stop: () =>
      new Promise((resolve, reject) => {
        if (recorder.state === 'inactive') return release(), resolve(new Uint8Array(0))
        recorder.onstop = async () => {
          release()
          try {
            resolve(new Uint8Array(await new Blob(chunks, { type }).arrayBuffer()))
          } catch (err) {
            reject(err)
          }
        }
        recorder.stop()
      }),
    drop: () => {
      recorder.onstop = null
      if (recorder.state !== 'inactive') recorder.stop()
      release()
    }
  }
}

// The chat's mic as a hook: idle | listening | hearing, the seconds so far, start / finish / cancel. hear(bytes) turns
// the recording into { text }; onWords(text) gets the words; notify(text) says what went wrong.
export function useVoiceRecorder({ hear, onWords, notify, onStart }) {
  const [state, setState] = useState('idle') // idle | listening | hearing
  const [secs, setSecs] = useState(0)
  const rec = useRef(null)
  useEffect(() => () => rec.current?.drop(), [])
  const finish = async () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    setState('hearing')
    try {
      const buf = await r.stop()
      const { text } = await hear(buf)
      if (text) await onWords(text)
      else notify?.('Nothing was heard. Check your microphone, then try again.')
    } catch (err) {
      notify?.(err.message)
    } finally {
      setState('idle')
    }
  }
  const cancel = () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    r.drop()
    setState('idle')
  }
  const start = async () => {
    if (state !== 'idle') return
    onStart?.()
    try {
      rec.current = await openRecorder({ onTick: setSecs, onLimit: () => finish() })
      setSecs(0)
      setState('listening')
    } catch (err) {
      rec.current = null
      notify?.(micErrorText(err))
      setState('idle')
    }
  }
  return { state, secs, start, finish, cancel }
}
