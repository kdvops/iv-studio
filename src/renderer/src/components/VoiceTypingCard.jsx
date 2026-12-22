import { useEffect, useState } from 'react'
import { SetCard, SetField, SetSwitch, Pill } from './SettingsKit'
import { COMBOS } from '../voiceTyping'
import { VT_LANGUAGES } from '../../../service/voicelangs.js'
import { openVoices } from './VoiceTyping'

// Settings → Voice typing (voiceTyping.js): the talk-in-any-box keys, which keys, and the language Whisper listens for.
export default function VoiceTypingCard({ n, settings, setSettings, notify }) {
  const [engine, setEngine] = useState(null)
  useEffect(() => {
    window.ivstudio.voicetype.status().then(setEngine, () => {})
  }, [])
  const set = async (patch) => {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch (err) {
      notify(err.message)
    }
  }
  const on = settings.voiceTypeHotkey !== false
  const combo = COMBOS[settings.voiceTypeCombo] ? settings.voiceTypeCombo : 'ctrl+win'
  const language = VT_LANGUAGES.some(([c]) => c === settings.voiceTypeLanguage) ? settings.voiceTypeLanguage : 'auto'
  return (
    <SetCard
      id="voicetyping"
      n={n}
      title="Voice typing"
      sub="Talk instead of typing: press the small mic in a box, or hold the keys below in any box. IV Studio’s own speech engine writes it down on this PC; nothing you say leaves your computer."
      aside={engine && (engine.installed ? <Pill tone="ok">Ready</Pill> : <Pill tone="warn">Needs voices</Pill>)}
    >
      {engine && !engine.installed && (
        <SetField label="Speech engine" hint="Voice typing uses Whisper, which comes with IV Studio’s voices (about 12 GB, once, free). Until then, the mic and the keys say how to set it up.">
          <button className="btn btn-small" onClick={openVoices}>
            Set up voices
          </button>
        </SetField>
      )}
      <SetField label="Talk in any box" hint={`Click in a box, then hold ${COMBOS[combo].label} while you talk and let go to put the words in. A quick tap starts it; tap again to stop. Works in IV Studio’s own windows only.`}>
        <SetSwitch checked={on} onChange={(v) => set({ voiceTypeHotkey: v })}>
          {on ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Keys" hint="If Windows opens the Start menu when you let go of Ctrl+Win, pick one of the others.">
        <div className="segmented" role="radiogroup" aria-label="Keys for voice typing">
          {Object.values(COMBOS).map((c) => (
            <button key={c.id} role="radio" aria-checked={combo === c.id} className={combo === c.id ? 'on' : ''} disabled={!on} onClick={() => set({ voiceTypeCombo: c.id })}>
              {c.label}
            </button>
          ))}
        </div>
      </SetField>
      <SetField label="Language" hint="Automatic hears which language you speak. Pick yours if it guesses wrong, or if you mostly say short things.">
        <select value={language} onChange={(e) => set({ voiceTypeLanguage: e.target.value })} aria-label="Voice typing language">
          {VT_LANGUAGES.map(([c, label]) => (
            <option key={c} value={c}>
              {label}
            </option>
          ))}
        </select>
      </SetField>
    </SetCard>
  )
}
