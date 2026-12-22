import { useEffect, useState } from 'react'
import { ask } from './Confirm'
import { SetField, Pill } from './SettingsKit'

// The person's Comfy.org account: credits that ComfyUI's paid partner nodes (Seedance, Kling, Veo…) spend.
// The key lives encrypted in the main process; the window only sees whether one is saved and the balance.

const KEYS_PAGE = 'https://platform.comfy.org/profile/api-keys'
const CREDITS_PAGE = 'https://platform.comfy.org/profile/credits'
const open = (url) => window.ivstudio.links.open(url)
export const credits = (n) => `${Math.round(n).toLocaleString('en-US')} credits`
export const dollars = (usd) => `$${usd.toFixed(2)}`

// The account state, kept current from the main process: { hasKey, balance, error, checking }.
export function useAccount() {
  const [account, setAccount] = useState(null)
  useEffect(() => {
    window.ivstudio.account.state().then(setAccount)
    return window.ivstudio.account.onState(setAccount)
  }, [])
  return account
}

// Title bar: "Comfy · 12,340 credits". Hidden with no key. A click reads the balance again.
export function BalanceChip() {
  const a = useAccount()
  if (!a?.hasKey) return null
  const b = a.balance
  const label = a.checking && !b ? 'checking…' : b ? credits(b.credits) : 'balance ?'
  const title = b ? `Comfy.org credits: ${credits(b.credits)} (${dollars(b.usd)}). Paid partner nodes spend these. Click to check again.` : a.error || 'Comfy.org credits. Click to check again.'
  return (
    <button className={`balance-chip mono ${a.error && !b ? 'warn' : ''} ${a.checking ? 'busy' : ''}`} title={title} onClick={() => window.ivstudio.account.refresh()}>
      <span className="balance-dot" />
      <span className="balance-pre">Comfy · </span>
      {label}
    </button>
  )
}

// Settings → Providers → Comfy account: the key and the balance (Providers.jsx puts them in its card).
export function ComfyAccountFields({ notify }) {
  const a = useAccount()
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try {
      await window.ivstudio.account.setKey(key)
      setKey('')
      window.dispatchEvent(new Event('iv:providers'))
    } catch (err) {
      notify(err.message)
    } finally {
      setSaving(false)
    }
  }
  async function remove() {
    if (!(await ask({ title: 'Remove the Comfy.org key?', message: 'Paid partner nodes and the Context IR writer stop working until you add a key again. Your credits stay on your Comfy.org account.', confirm: 'Remove', danger: true }))) return
    await window.ivstudio.account.clearKey()
    window.dispatchEvent(new Event('iv:providers'))
  }
  const b = a?.balance
  return (
    <>
      <SetField label="API key">
        {a?.hasKey ? (
          <div className="set-inline">
            <Pill tone="ok">Saved · encrypted on this PC</Pill>
            <button className="link-btn" onClick={remove}>
              Remove
            </button>
          </div>
        ) : (
          <>
            <div className="set-inline grow">
              <input type="password" value={key} placeholder="Comfy.org API key (comfyui-…)" onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key.trim() && save()} autoComplete="off" />
              <button className="btn btn-small" disabled={!key.trim() || saving} onClick={save}>
                {saving ? 'Checking…' : 'Save'}
              </button>
            </div>
            <p className="set-hint">
              Make one on{' '}
              <button className="link-btn" onClick={() => open(KEYS_PAGE)}>
                platform.comfy.org
              </button>{' '}
              (API keys). IV Studio checks it with Comfy.org before keeping it, and it never leaves this PC except to Comfy.org.
            </p>
          </>
        )}
      </SetField>
      {a?.hasKey && (
        <SetField
          label="Balance"
          hint={b ? `${b.pendingUsd > 0 ? `${dollars(b.pendingUsd)} of runs still being charged. ` : ''}Checked ${new Date(b.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. It updates after each paid run.` : null}
          warn={a.error || (b && b.usd <= 0 ? 'No credits on this Comfy.org account. Paid nodes won’t run until you add some.' : null)}
        >
          <div className="set-inline">
            {b ? (
              <span className="account-balance">
                <b>{credits(b.credits)}</b> <span className="dim">{dollars(b.usd)}</span>
              </span>
            ) : (
              <span className="dim">{a.checking ? 'Checking…' : 'Not known yet'}</span>
            )}
            <button className="btn btn-small" disabled={a.checking} onClick={() => window.ivstudio.account.refresh()}>
              Check again
            </button>
            <button className="link-btn" onClick={() => open(CREDITS_PAGE)}>
              Add credits
            </button>
          </div>
        </SetField>
      )}
    </>
  )
}

// The status pill for the Comfy account's row in Providers.
export function comfyPill(a) {
  const b = a?.balance
  return !a ? null : !a.hasKey ? <Pill>No key</Pill> : b ? <Pill tone="ok">{credits(b.credits)}</Pill> : a.error ? <Pill tone="warn">Not checked</Pill> : <Pill>Checking</Pill>
}

// Asks before a paid run. price: from account.price(graph). Resolves with the spend OK to pass along
// ({ approvedUsd, unknownOk }), or null when the person says no. Free graphs pass straight through.
export async function confirmSpend(price, { what = 'this run' } = {}) {
  if (!price?.paid) return { approvedUsd: 0 }
  // MAGI-2 or Seedance 2.5 on the person's Higgsfield plan (magi.js magiQuote, studio.js priceRender): plan credits,
  // through Higgsfield's CLI
  if (price.provider === 'higgsfield-plan') {
    const plan = await window.ivstudio.settings.higgsfieldPlan().catch(() => null)
    // to the hundredth, as Higgsfield prices it (13.75, not 13.8)
    const words = (n) => `${Number(n.toFixed(2))} credits`
    const short = Number.isFinite(plan?.credits) && plan.credits < price.credits
    const message = [`This runs ${price.model || 'MAGI-2'} on your Higgsfield plan (${what}), through Higgsfield’s own CLI. ${price.model ? 'The price is Higgsfield’s own, asked just now.' : 'It uses 2.5 credits a second of video, sound included.'}`, 'IV Studio asks Higgsfield for the price again just before it starts, and stops if it went up. A take can’t be stopped once it has started.'].join('\n')
    const details = [...price.nodes.map((nd) => [nd.title, words(nd.credits)]), ['Total', price.label], ['Your plan', Number.isFinite(plan?.credits) ? `${Math.floor(plan.credits).toLocaleString()} credits${short ? ', not enough' : ''}` : 'not known']]
    const yes = await ask({ kicker: 'Plan credits', title: `Spend ${words(price.credits)} on Higgsfield?`, message, details, confirm: `Run it · ${words(price.credits)}` })
    return yes ? { approvedCredits: price.credits, provider: 'higgsfield-plan' } : null
  }
  // MAGI-2 on the person's Higgsfield API key (magi.js magiQuote): Higgsfield's own fixed price, billed by Higgsfield
  if (price.provider === 'higgsfield') {
    const message = [`This runs MAGI-2 on your Higgsfield API key (${what}). Higgsfield bills it: $0.08 a second of video, sound included.`, 'A take that fails or that Higgsfield’s moderation stops isn’t charged. A take already rendering can’t be stopped.'].join('\n')
    const details = [...price.nodes.map((nd) => [nd.title, dollars(nd.max)]), ['Total', price.label], ['Your balance', 'see open.higgsfield.ai']]
    const yes = await ask({ kicker: 'Paid run', title: `Spend ${dollars(price.max)} on Higgsfield?`, message, details, confirm: `Run it · ${dollars(price.max)}` })
    return yes ? { approvedUsd: price.max, provider: 'higgsfield' } : null
  }
  // Seedance 2.5 on the person's fal.ai key (fal.js): fal's published price, billed by fal
  if (price.provider === 'fal') {
    const message = [`This runs ${price.model || 'Seedance 2.5'} on your fal.ai key (${what}). fal bills it at its own published price${price.about ? '; with reference clips the clips’ own seconds are billed too, so it’s about this' : ''}.`, 'fal can take a take off its queue while it waits; one already rendering may finish and be billed.'].join('\n')
    const details = [...price.nodes.map((nd) => [nd.title, dollars(nd.max)]), ['Total', price.label], ['Your balance', 'see fal.ai → Billing']]
    const yes = await ask({ kicker: 'Paid run', title: `Spend ${price.about ? 'about ' : ''}${dollars(price.max)} on fal.ai?`, message, details, confirm: `Run it · ${dollars(price.max)}` })
    return yes ? { approvedUsd: price.max, provider: 'fal' } : null
  }
  const a = await window.ivstudio.account.state()
  const cost = (nd) => (nd.unknown ? (nd.text ? `${nd.text}, total not known` : 'no price shown') : nd.min === nd.max ? `about ${dollars(nd.max)}` : `${dollars(nd.min)} to ${dollars(nd.max)}`)
  const range = price.max - price.min > 0.005
  const short = a?.balance && a.balance.usd < price.max
  const message = [
    `This runs paid Comfy.org nodes (${what}). The prices are ComfyUI's own.`,
    range ? `The final price depends on how the run goes, so you agree to at most ${dollars(price.max)}.` : '',
    price.unknown.length ? 'Some nodes don’t show a fixed price, so the total may be higher.' : ''
  ]
    .filter(Boolean)
    .join('\n')
  const details = [
    ...price.nodes.map((nd) => [nd.title, cost(nd)]),
    ['Total', price.label],
    ['Your balance', a?.balance ? `${credits(a.balance.credits)} (${dollars(a.balance.usd)})${short ? ', which may not be enough' : ''}` : 'not known']
  ]
  const yes = await ask({ kicker: 'Paid run', title: `Spend up to ${dollars(price.max)}?`, message, details, confirm: `Run it · up to ${dollars(price.max)}` })
  return yes ? { approvedUsd: price.max, unknownOk: price.unknown.length > 0 } : null
}

// Test copies only: lets a test show the confirm for a graph without a run button (window.ivTestSpend(graph)).
window.ivstudio?.app?.info?.().then?.((i) => {
  if (i?.testCopy) window.ivTestSpend = async (graph) => confirmSpend(await window.ivstudio.account.price(graph), { what: 'a test' })
})
