import { useEffect, useRef, useState } from 'react'
import { SetCard, SetField, SetSwitch, Pill } from './SettingsKit'
import { ComfyAccountFields, comfyPill, useAccount } from './ComfyAccount'
import { ask } from './Confirm'
import { MODELS, PROVIDERS, PROVIDER_ORDER } from '../providers'

// Settings → Providers (Matthew 2026-11-30: "providers that can be added from the list with a plus and then they set
// it up and save it and can edit it from there with a popup (new api key, re-sign in)"): the providers set up so far
// as a list, each with Edit (a pop-up: a new key, sign in again, remove), and + Add provider, which picks one and
// opens its setup in the same pop-up. Keys are sealed in the main process; the window only learns whether one is
// saved. A change here tells Create and the writers (iv:providers). Create's "Add a provider" and Prompt writer's
// "Add OpenRouter" open a provider's setup straight away (iv:add-provider).

const changed = () => window.dispatchEvent(new Event('iv:providers'))

// Opens Settings at Providers; with which, opens that provider's setup (or its Edit when it's already set up).
export function openProviders(go, which = null) {
  go('settings')
  setTimeout(() => {
    // Settings shows its topics as rows: open this one (it scrolls to it), then its setup
    window.dispatchEvent(new CustomEvent('iv:set-open', { detail: 'providers' }))
    if (which) window.dispatchEvent(new CustomEvent('iv:add-provider', { detail: which }))
  }, 400)
}

// What a provider runs, in a few words (from the model list, plus the prompt writer for OpenRouter).
export function runsOf(id) {
  const models = MODELS.filter((m) => m.routes.some((r) => r.provider === id)).map((m) => m.name)
  const extra = PROVIDERS[id]?.runsToo || []
  return [...models, ...extra].join(', ')
}

// The status of Higgsfield's CLI: { installed, signedIn, credits, plan }, read when Settings opens and after a sign-in.
export function useHiggsfieldPlan(on = true) {
  const [plan, setPlan] = useState(null)
  const read = () => window.ivstudio.settings.higgsfieldPlan().then(setPlan, () => setPlan({ installed: false, signedIn: false }))
  useEffect(() => {
    if (!on) return
    read()
    window.addEventListener('iv:providers', read)
    return () => window.removeEventListener('iv:providers', read)
  }, [on])
  return [plan, setPlan, read]
}

function HiggsfieldPlanFields({ plan, setPlan, read, notify }) {
  const [busy, setBusy] = useState(false)
  async function signIn() {
    setBusy(true)
    try {
      const a = await window.ivstudio.settings.higgsfieldPlanLogin()
      setPlan({ installed: true, ...a })
      notify(a?.signedIn ? 'Signed in to Higgsfield.' : 'The sign-in didn’t finish. Try again.', a?.signedIn ? 'info' : undefined)
      changed()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  if (!plan) return <p className="dim small">Checking…</p>
  if (!plan.installed)
    return (
      <SetField label="Higgsfield’s CLI" hint="It needs Node.js. IV Studio finds it once it’s installed; then sign in here.">
        <div className="set-inline">
          <code>npm install -g @higgsfield/cli</code>
          <button className="link-btn" onClick={() => window.ivstudio.settings.openHiggsfieldCli()}>
            About Higgsfield’s CLI
          </button>
          <button className="btn btn-small" onClick={read}>
            Check again
          </button>
        </div>
      </SetField>
    )
  return (
    <SetField label="Account" hint={plan.signedIn ? 'Sign in again to switch accounts or after Higgsfield signs you out. The sign-in opens in your browser.' : 'The sign-in opens in your browser. IV Studio never sees your password.'}>
      <div className="set-inline">
        {plan.signedIn && <Pill tone="ok">Signed in{plan.plan ? ` · ${plan.plan}` : ''}</Pill>}
        {plan.signedIn && Number.isFinite(plan.credits) && (
          <span className="account-balance">
            <b>{Math.floor(plan.credits).toLocaleString()} credits</b>
          </span>
        )}
        <button className={`btn btn-small ${plan.signedIn ? '' : 'btn-primary'}`} disabled={busy} onClick={signIn}>
          {busy ? 'Finish signing in in your browser…' : plan.signedIn ? 'Sign in again' : 'Sign in to Higgsfield'}
        </button>
        {plan.signedIn && (
          <button className="btn btn-small" onClick={read}>
            Check again
          </button>
        )}
      </div>
    </SetField>
  )
}

// "Bring my renders into the Library" for one provider (providerlib.js): renders made on the provider's own site,
// app or MCP show in the Library with a Download button; with auto on, the ones made from then on download by themselves.
export function ProviderLibraryFields({ id, name, notify }) {
  const [st, setSt] = useState(null)
  useEffect(() => {
    window.ivstudio.library.providers().then(setSt, () => {})
    return window.ivstudio.library.onProviders(setSt)
  }, [])
  const mine = st?.sources?.[id]
  if (!mine) return null
  const set = (patch) => window.ivstudio.library.setProvider(id, patch).then(setSt, (err) => notify(err.message))
  const when = mine.lastSync ? new Date(mine.lastSync).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null
  return (
    <SetField label="Library" hint={`Videos, pictures and sounds you make on ${name}’s website, app or MCP show in your Library, newest 100 first, then each new one as you make it. Listing and downloading cost nothing. Renders IV Studio made are already there.`}>
      <SetSwitch checked={mine.on} onChange={(on) => set({ on })}>
        Show my {name} renders in the Library
      </SetSwitch>
      <SetSwitch checked={mine.auto} disabled={!mine.on} onChange={(auto) => set({ auto })}>
        Download new ones automatically
      </SetSwitch>
      {mine.on && (
        <p className="set-hint">
          {mine.error ? <span className="pink">{mine.error} </span> : when ? `${mine.count} in the Library, ${mine.saved} downloaded. Checked at ${when}. ` : 'Checking… '}
          {mine.auto ? 'New renders download by themselves; older ones have a Download button in the Library.' : 'Each one has a Download button in the Library.'}
        </p>
      )}
    </SetField>
  )
}

// A key for one provider: paste and Save (checked by the main process first), or, once saved, Replace and Remove.
function KeyFields({ label, saved, placeholder, onSave, help, removeWarning }) {
  const [key, setKey] = useState('')
  const [replacing, setReplacing] = useState(!saved)
  const [saving, setSaving] = useState(false)
  const input = useRef(null)
  useEffect(() => setReplacing(!saved), [saved])
  useEffect(() => {
    if (replacing) setTimeout(() => input.current?.focus(), 50)
  }, [replacing])
  async function save(k) {
    setSaving(true)
    try {
      await onSave(k)
      setKey('')
    } finally {
      setSaving(false)
    }
  }
  async function remove() {
    if (await ask({ title: `Remove this ${label.toLowerCase()}?`, message: removeWarning || 'Models that run on it stop being offered until a key is added again.', confirm: 'Remove', danger: true })) save('')
  }
  return (
    <SetField label={label}>
      {saved && !replacing ? (
        <div className="set-inline">
          <Pill tone="ok">Saved · encrypted on this PC</Pill>
          <button className="btn btn-small" onClick={() => setReplacing(true)}>
            New key
          </button>
          <button className="link-btn" onClick={remove}>
            Remove
          </button>
        </div>
      ) : (
        <>
          <div className="set-inline grow">
            <input ref={input} type="password" value={key} placeholder={placeholder} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key.trim() && !saving && save(key)} autoComplete="off" spellCheck={false} aria-label={label} />
            <button className="btn btn-small btn-primary" disabled={!key.trim() || saving} onClick={() => save(key)}>
              {saving ? 'Checking…' : 'Save'}
            </button>
            {saved && (
              <button className="btn btn-small" onClick={() => setReplacing(false)}>
                Keep the old one
              </button>
            )}
          </div>
          {help && <p className="set-hint">{help}</p>}
        </>
      )}
    </SetField>
  )
}

const link = (text, fn) => (
  <button className="link-btn" onClick={fn}>
    {text}
  </button>
)

// The setup and edit fields for one provider, as the pop-up shows them.
function ProviderFields({ id, settings, setSettings, notify, plan, setPlan, readPlan, orAccount }) {
  const keySaved = (fn, ok) => async (k) => {
    try {
      const st = await fn(k)
      setSettings(st)
      if (k) notify(ok(st), 'info')
      changed()
    } catch (err) {
      notify(err.message)
      throw err
    }
  }
  if (id === 'comfy') return <ComfyAccountFields notify={notify} />
  if (id === 'hf-plan')
    return (
      <>
        <HiggsfieldPlanFields plan={plan} setPlan={setPlan} read={readPlan} notify={notify} />
        {plan?.signedIn && <ProviderLibraryFields id="hf-plan" name="Higgsfield" notify={notify} />}
      </>
    )
  if (id === 'hf-key')
    return (
      <KeyFields
        label="Higgsfield API key"
        saved={settings.hasHiggsfieldKey}
        placeholder="KEY_ID:KEY_SECRET"
        onSave={keySaved(window.ivstudio.settings.setHiggsfieldKey, (st) => (st?.higgsfieldChecked === false ? 'Saved. Higgsfield didn’t answer, so the key isn’t checked yet.' : 'Higgsfield key saved and checked.'))}
        help={
          <>
            Make one on {link('open.higgsfield.ai → API keys', () => window.ivstudio.settings.openHiggsfieldKeys())} (pay as you go, separate from a Higgsfield plan). Paste the whole key, both parts with the colon. It stays on this PC and goes only to Higgsfield.
          </>
        }
      />
    )
  if (id === 'fal')
    return (
      <KeyFields
        label="fal.ai API key"
        saved={settings.hasFalKey}
        placeholder="key_id:key_secret"
        onSave={keySaved(window.ivstudio.settings.setFalKey, (st) => (st?.falChecked === false ? 'Saved. fal.ai didn’t answer, so the key isn’t checked yet.' : 'fal.ai key saved and checked.'))}
        help={
          <>
            Make one on {link('fal.ai → Dashboard → Keys', () => window.ivstudio.settings.openFalKeys())}. Every picture and video is billed by fal to your own account, at fal’s price, shown before each run. It stays on this PC and goes only to fal.
          </>
        }
      />
    )
  if (id === 'openrouter')
    return (
      <>
        <KeyFields
          label="OpenRouter API key"
          saved={settings.hasOpenrouterKey}
          placeholder="sk-or-v1-…"
          removeWarning="The OpenRouter prompt writer stops working, and Settings switches the writer back to the free local one."
          onSave={keySaved(window.ivstudio.settings.setOpenrouterKey, (st) => (st?.openrouterChecked === false ? 'Saved. OpenRouter didn’t answer, so the key isn’t checked yet.' : 'OpenRouter key saved and checked.'))}
          help={
            <>
              Make one on {link('openrouter.ai → Keys', () => window.ivstudio.settings.openOpenrouterKeys())}. Writing is billed by OpenRouter to your credits, per token. Then pick the model in Prompt writer → OpenRouter.
            </>
          }
        />
        {settings.hasOpenrouterKey && orAccount?.ok && (
          <SetField label="Account">
            <div className="set-inline">
              {orAccount.label && <span className="mono small">{orAccount.label}</span>}
              {orAccount.usage != null && <span className="account-balance">${orAccount.usage.toFixed(2)} used</span>}
              {orAccount.remaining != null && <span className="account-balance">${orAccount.remaining.toFixed(2)} left on this key</span>}
            </div>
          </SetField>
        )}
        {settings.hasOpenrouterKey && (
          <SetField label="Writer">
            <div className="set-inline">
              {settings.promptEngine === 'openrouter' ? <Pill tone="ok">Writing your prompts{settings.openrouterModel ? ` · ${settings.openrouterModel}` : ''}</Pill> : <span className="dim small">Not the prompt writer yet.</span>}
              <button className="btn btn-small" onClick={() => document.getElementById('set-writer')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                Prompt writer
              </button>
            </div>
          </SetField>
        )}
      </>
    )
  return null
}

// One provider's status pill.
function statusPill(id, settings, account, plan) {
  if (id === 'comfy') return comfyPill(account)
  if (id === 'hf-plan') return !plan ? <Pill>Checking</Pill> : plan.signedIn ? <Pill tone="ok">Signed in</Pill> : <Pill tone="warn">{plan.installed ? 'Signed out' : 'CLI not installed'}</Pill>
  const saved = id === 'hf-key' ? settings.hasHiggsfieldKey : id === 'fal' ? settings.hasFalKey : id === 'openrouter' ? settings.hasOpenrouterKey : false
  return saved ? <Pill tone="ok">Key saved</Pill> : <Pill>No key</Pill>
}

function Popup({ title, kicker, onClose, children, foot }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal prov-modal" role="dialog" aria-modal="true" aria-labelledby="prov-modal-title">
        <div className="modal-head">
          <div>
            {kicker && <p className="mono label">{kicker}</p>}
            <h2 id="prov-modal-title">{title}</h2>
          </div>
          <span className="spacer" />
          <button className="icon-btn prov-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
        <div className="modal-foot">
          {foot}
          <span className="spacer" />
          <button className="btn btn-small" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

export function ProvidersCard({ n, settings, setSettings, notify }) {
  const account = useAccount()
  const [plan, setPlan, readPlan] = useHiggsfieldPlan()
  const [orAccount, setOrAccount] = useState(null)
  // the pop-up: { mode: 'pick' } (+ Add provider), { mode: 'setup', id } or { mode: 'edit', id }
  const [pop, setPop] = useState(null)
  const status = { account, hfPlan: plan, hfKey: settings.hasHiggsfieldKey, falKey: settings.hasFalKey, orKey: settings.hasOpenrouterKey }
  // a provider is on the list once it's set up; the Higgsfield plan also while its CLI is installed but signed out,
  // so "Sign in again" is one click away
  const added = (id) => PROVIDERS[id].ready(status) || (id === 'hf-plan' && plan?.installed && plan?.signedIn === false && settings.hfPlanAdded)
  const list = PROVIDER_ORDER.filter(added)
  const rest = PROVIDER_ORDER.filter((id) => !added(id))
  useEffect(() => {
    if (!settings.hasOpenrouterKey) {
      setOrAccount(null)
      return
    }
    window.ivstudio.settings.openrouterAccount().then(setOrAccount, () => setOrAccount(null))
  }, [settings.hasOpenrouterKey])
  // Create's "Add a provider" and Prompt writer ask for one provider by name
  useEffect(() => {
    const onAdd = (e) => e.detail && PROVIDERS[e.detail] && setPop({ mode: added(e.detail) ? 'edit' : 'setup', id: e.detail })
    window.addEventListener('iv:add-provider', onAdd)
    return () => window.removeEventListener('iv:add-provider', onAdd)
  })
  // a provider just set up closes its setup pop-up by itself
  const wasReady = useRef(null)
  useEffect(() => {
    if (pop?.mode !== 'setup') {
      wasReady.current = null
      return
    }
    const now = PROVIDERS[pop.id].ready(status)
    if (wasReady.current === false && now) {
      notify(`${PROVIDERS[pop.id].name} is set up.`, 'info')
      if (pop.id === 'hf-plan') window.ivstudio.settings.set({ hfPlanAdded: true }).catch(() => {})
      setPop(null)
    }
    wasReady.current = now
  })
  const fields = (id) => <ProviderFields id={id} settings={settings} setSettings={setSettings} notify={notify} plan={plan} setPlan={setPlan} readPlan={readPlan} orAccount={orAccount} />
  return (
    <SetCard
      id="providers"
      n={n}
      title="Providers"
      sub="Where paid models run and who bills them, and the keys for the OpenRouter writer. Add the ones you use: Create offers each model only on the providers set up here, and shows the price and asks before every paid run. MiniMax H3 and LTX 2.5 run on this PC and need none."
      aside={<Pill tone={list.length ? 'ok' : ''}>{list.length ? `${list.length} set up` : 'None yet'}</Pill>}
    >
      {list.length > 0 ? (
        <ul className="prov-list">
          {list.map((id) => (
            <li key={id} className="prov-row" id={`prov-${id}`}>
              <span className={`prov-mark prov-mark-${id}`} aria-hidden="true">
                {PROVIDERS[id].mark}
              </span>
              <div className="prov-words">
                <b>{PROVIDERS[id].name}</b>
                <span className="small dim">Runs {runsOf(id)}</span>
              </div>
              {statusPill(id, settings, account, plan)}
              <button className="btn btn-small" onClick={() => setPop({ mode: 'edit', id })} aria-label={`Edit ${PROVIDERS[id].name}`}>
                Edit
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dim small prov-empty">No providers yet. Add one to run MAGI-2, Seedance 2.5 and the other online models, or to write with OpenRouter.</p>
      )}
      {rest.length > 0 && (
        <button className="btn prov-add" onClick={() => setPop({ mode: 'pick' })}>
          <span aria-hidden="true">+</span> Add provider
        </button>
      )}

      {pop?.mode === 'pick' && (
        <Popup title="Add a provider" kicker="Providers" onClose={() => setPop(null)}>
          <div className="prov-pick">
            {rest.map((id) => (
              <button key={id} className="prov-pick-card" onClick={() => setPop({ mode: 'setup', id })}>
                <span className={`prov-mark prov-mark-${id}`} aria-hidden="true">
                  {PROVIDERS[id].mark}
                </span>
                <b>{PROVIDERS[id].name}</b>
                <span className="small">{PROVIDERS[id].what}</span>
                <span className="small dim">Runs {runsOf(id)}</span>
              </button>
            ))}
          </div>
        </Popup>
      )}
      {(pop?.mode === 'setup' || pop?.mode === 'edit') && (
        <Popup
          title={PROVIDERS[pop.id].name}
          kicker={pop.mode === 'setup' ? 'Set up a provider' : 'Edit provider'}
          onClose={() => setPop(null)}
          foot={
            pop.mode === 'setup' && (
              <button className="link-btn" onClick={() => setPop({ mode: 'pick' })}>
                ← Other providers
              </button>
            )
          }
        >
          <p className="small">
            {PROVIDERS[pop.id].what} Runs {runsOf(pop.id)}.
          </p>
          {fields(pop.id)}
        </Popup>
      )}
    </SetCard>
  )
}
