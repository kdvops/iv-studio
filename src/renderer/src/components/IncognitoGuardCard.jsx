import { useEffect, useState } from 'react'
import { SetCard, SetField, SetSwitch, Pill } from './SettingsKit'
import { hotkeyFromKey, hotkeyWords, IDLE_MINUTES } from '../../../service/incognitoguard'
import './IncognitoGuard.css'

// Settings → Incognito lock: hiding from screen capture, the lock (a PIN, plus Windows Hello where the PC has it), the
// panic key and leaving when idle (src/main/incognitoguard.js). Everything here acts only in Incognito, but can be
// set up from either space. The window never sees the PIN's hash; changing or removing the lock needs the PIN.
const IDLE_LABEL = { 0: 'Off', 5: '5 min', 15: '15 min', 30: '30 min', 60: '1 hour' }

function Segmented({ label, value, choices, onPick, disabled }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {choices.map(([id, text]) => (
        <button key={id} role="radio" aria-checked={value === id} className={value === id ? 'on' : ''} disabled={disabled} onClick={() => onPick(id)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export default function IncognitoGuardCard({ n, notify, info }) {
  const g = window.ivstudio.guard
  const platform = info?.platform || 'win32'
  const [st, setSt] = useState(null)
  const [form, setForm] = useState(null) // 'set' | 'change' | 'remove' | 'forgot'
  const [cur, setCur] = useState('')
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [working, setWorking] = useState(false)
  const [listening, setListening] = useState(false)

  const refresh = () => g.status().then(setSt, () => {})
  useEffect(() => {
    refresh()
    return g.onChange(refresh)
  }, [])

  // a new panic key: the next keys pressed (Esc cancels)
  useEffect(() => {
    if (!listening) return
    const onKey = (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setListening(false)
      const acc = hotkeyFromKey(e, platform)
      if (!acc) return
      setListening(false)
      save({ incognitoHotkey: acc }, `Panic key: ${hotkeyWords(acc, platform)}.`)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [listening])

  if (!st) return null
  const hello = st.hello || {}
  const digits = (v) => v.replace(/\D/g, '').slice(0, 12)
  const close = () => (setForm(null), setCur(''), setPin(''), setAgain(''))

  async function save(patch, said) {
    try {
      setSt(await g.setOptions(patch))
      if (said) notify(said, 'info')
    } catch (err) {
      notify(err.message)
      refresh()
    }
  }
  async function act(fn, said) {
    setWorking(true)
    try {
      setSt(await fn())
      close()
      notify(said, 'info')
    } catch (err) {
      notify(err.message)
      refresh()
    } finally {
      setWorking(false)
    }
  }
  const same = () => (pin === again ? true : (notify('The two PINs aren’t the same.'), false))
  const submit = (e) => {
    e.preventDefault()
    if (form === 'set' && same()) act(() => g.setPin({ pin }), 'Lock set. Incognito asks for this PIN from now on.')
    if (form === 'change' && same()) act(() => g.setPin({ pin, current: cur }), 'PIN changed.')
    if (form === 'remove') act(() => g.removePin({ current: cur }), 'Lock removed.')
    if (form === 'forgot' && same()) act(() => g.resetPin(pin), 'New PIN set.')
  }
  const pinInput = (value, set, placeholder, auto) => <input type="password" inputMode="numeric" autoComplete="off" placeholder={placeholder} aria-label={placeholder} value={value} autoFocus={auto} disabled={working} onChange={(e) => set(digits(e.target.value))} />

  return (
    <SetCard
      id="incoglock"
      n={n}
      title="Incognito lock"
      sub="Keep Incognito to yourself: hide it from screen shares, lock it with a PIN, hide it in a hurry, and leave it when you walk away. These act only in Incognito."
      aside={st.incognito ? <Pill tone="warn">{st.protected ? 'In Incognito, hidden from capture' : 'In Incognito now'}</Pill> : st.hasPin ? <Pill tone="ok">PIN set</Pill> : null}
      foot="The lock covers IV Studio, not the files: anyone signed in to this Windows account can still open the Incognito folder in the data folder."
    >
      <SetField label="Screen sharing" hint="Screen shares, recordings (OBS too) and screenshots show a black box where IV Studio is. So do tools that take pictures of your screen, like an AI agent looking at your desktop. The normal space isn’t hidden.">
        <SetSwitch checked={st.hide} onChange={(v) => save({ incognitoHide: v })}>
          Hide IV Studio from screen capture while in Incognito
        </SetSwitch>
      </SetField>

      <SetField label="Lock" hint="IV Studio asks for the PIN before showing anything in Incognito: when it opens, after the panic key and after the idle lock. 4 to 12 numbers. Only a scrambled copy (a salted hash) is kept, never the PIN.">
        {!form && (
          <div className="set-inline">
            {!st.hasPin ? (
              <button className="btn btn-small" onClick={() => setForm('set')}>
                Set a PIN…
              </button>
            ) : (
              <>
                <button className="btn btn-small" onClick={() => setForm('change')}>
                  Change PIN…
                </button>
                <button className="btn btn-small" onClick={() => setForm('remove')}>
                  Remove lock…
                </button>
                <button className="link-btn" onClick={() => setForm('forgot')}>
                  Forgot it?
                </button>
              </>
            )}
          </div>
        )}
        {form && (
          <form className="guard-form" onSubmit={submit}>
            {form === 'forgot' && !hello.available ? (
              <p className="small set-plain">Without the PIN the lock can’t be changed or removed. To start again, use Shred Incognito: it deletes everything made in Incognito, and the lock with it.</p>
            ) : (
              <>
                {form === 'forgot' && <p className="small set-plain">Type a new PIN, then confirm it’s you with {hello.name}.</p>}
                {(form === 'change' || form === 'remove') && pinInput(cur, setCur, 'Current PIN', true)}
                {form !== 'remove' && pinInput(pin, setPin, 'New PIN', form === 'set' || form === 'forgot')}
                {form !== 'remove' && pinInput(again, setAgain, 'New PIN again')}
              </>
            )}
            <div className="set-actions">
              <button type="button" className="link-btn" onClick={close}>
                Cancel
              </button>
              {form === 'remove' && hello.available && (
                <button type="button" className="btn btn-small" disabled={working} onClick={() => act(() => g.removePin({ hello: true }), 'Lock removed.')}>
                  Use {hello.name} instead
                </button>
              )}
              {!(form === 'forgot' && !hello.available) && (
                <button type="submit" className="btn btn-small btn-primary" disabled={working || (form === 'remove' ? cur.length < 4 : pin.length < 4 || !again || (form === 'change' && cur.length < 4))}>
                  {form === 'set' ? 'Set PIN' : form === 'change' ? 'Change PIN' : form === 'remove' ? 'Remove lock' : `Confirm with ${hello.name}`}
                </button>
              )}
            </div>
          </form>
        )}
      </SetField>

      {st.hasPin && (
        <SetField label={hello.name} hint={hello.available ? `The lock screen also offers ${hello.name} (face, fingerprint or its own PIN). The PIN always works too.` : `${hello.name} isn’t set up on this computer, so the PIN is the way in.`}>
          <SetSwitch checked={hello.on} disabled={!hello.available} onChange={(v) => save({ incognitoHello: v })}>
            Unlock with {hello.name}
          </SetSwitch>
        </SetField>
      )}

      <SetField label="Panic key" hint="Works anywhere on your computer while Incognito is open. Press it again, or open IV Studio again, to bring it back." warn={st.incognito && st.hotkeyError ? st.hotkeyError : null}>
        <div className="set-inline">
          <span className={`guard-key ${listening ? 'listening' : ''}`} aria-live="polite">
            {listening ? 'Press the new keys…' : hotkeyWords(st.hotkey, platform)}
          </span>
          <button className="btn btn-small" onClick={() => setListening(!listening)}>
            {listening ? 'Cancel' : 'Change…'}
          </button>
        </div>
      </SetField>

      <SetField label="Panic key does" hint={st.panic === 'leave' ? 'Goes straight back to the normal space, no questions. If something is still running, it hides the windows instead.' : `Hides every IV Studio window at once and mutes it; renders keep going.${st.hasPin ? ' With the lock set, it locks too.' : ''}`}>
        <Segmented
          label="Panic key does"
          value={st.panic}
          choices={[
            ['hide', 'Hide'],
            ['leave', 'Leave Incognito']
          ]}
          onPick={(v) => save({ incognitoPanic: v })}
        />
      </SetField>

      <SetField label="Leave when idle" hint="Counts only time with no typing or mouse in IV Studio’s windows. Never while a render, training, export or download is running: it waits for that to finish, then counts again. A 30 second notice with Stay comes first.">
        <Segmented label="Leave when idle" value={st.idle} choices={IDLE_MINUTES.map((m) => [m, IDLE_LABEL[m]])} onPick={(v) => save({ incognitoIdle: v })} />
      </SetField>

      {st.idle > 0 && st.hasPin && (
        <SetField label="When idle" hint={st.idleDo === 'lock' ? 'Locks Incognito; your PIN opens it again.' : 'Restarts IV Studio into the normal space.'}>
          <Segmented
            label="When idle"
            value={st.idleDo}
            choices={[
              ['leave', 'Leave Incognito'],
              ['lock', 'Lock']
            ]}
            onPick={(v) => save({ incognitoIdleDo: v })}
          />
        </SetField>
      )}
    </SetCard>
  )
}
