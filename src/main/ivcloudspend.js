// IV Cloud's price before each render (IV Cloud plan Task S5, decision D5): IvCloudComfy.submit asks here once it has
// IV Cloud's price for the run. A render the person starts asks the window ("About N credits (up to H held, the rest
// comes back). You have A.", Render or Cancel). A run nobody is watching (tonight's Finals) can't ask anyone, so it
// goes only inside the spending limit (Settings → Agents, spending.js decideSpend with IV Cloud's credits) and is
// written in the day's record; past the limit, or with the limit off, it stops and its lane holds with the reason.
// No Electron here, so test/ivcloud-spend.mjs runs it with stand-ins.
import { addSpend, budgetOf, decideSpend, readLedger, spentToday } from '../service/spending.js'
import { unattended } from '../service/unattended.js'

// Runs inside runUnattended(...) (unattended.js) are ones nobody is watching (the queue's Finals)
export { runUnattended } from '../service/unattended.js'

// "About N": the most any of IV Cloud's GPUs would charge for the estimate (never more than what's held)
export function aboutCredits(price) {
  const hold = Number(price?.hold_credits)
  const each = (price?.by_gpu || []).map((g) => Number(g?.credits)).filter((c) => Number.isFinite(c) && c > 0)
  const top = each.length ? Math.max(...each) : hold
  return Number.isFinite(hold) ? Math.min(top, hold) : top
}

// The code an unattended run stops with: the queue holds its lane (queue.js SETUP_CODES), nothing was sent
export const BUDGET_CODE = 'ivcloud_budget'

//   me(): IV Cloud's /me (for the balance; a failure means "couldn't read it")
//   ask(details): the window's answer, true or false (index.js askWindow, cloud:ask with kind 'ivcloud-price')
//   settings(): IV Studio's settings now (the spending limit); dataDir: where spending.json lives
// Returns askSpend({ price, estimateSeconds, label, kind }) -> { approvedCredits } or throws.
export function ivCloudAsker({ me, ask, settings, dataDir, now = () => new Date(), store = unattended }) {
  return async ({ price, estimateSeconds = null, label = null, kind = null } = {}) => {
    const hold = Number(price?.hold_credits)
    let available = null
    try {
      const a = Number((await me())?.balance?.available)
      available = Number.isFinite(a) ? a : null
    } catch {
      available = null
    }
    if (store.getStore()) {
      const budget = budgetOf(settings())
      const spent = spentToday(readLedger(dataDir), now(), 'ivcloud')
      const d = decideSpend({ budget, spent, credits: hold, provider: 'ivcloud', balance: available })
      if (!d.auto) {
        const why = budget.on ? d.why : `${d.why} Runs nobody is watching (tonight’s Finals) go on IV Cloud only inside a spending limit: turn one on in Settings → Agents, or start them yourself.`
        throw Object.assign(new Error(why), { code: BUDGET_CODE, price })
      }
      addSpend(dataDir, { tool: `ivcloud:${kind || 'render'}`, provider: 'ivcloud', credits: hold, auto: true }, now())
      return { approvedCredits: hold, auto: true }
    }
    const ok = await ask({ kind: 'ivcloud-price', credits: aboutCredits(price), hold, available, seconds: estimateSeconds, label })
    if (!ok) throw Object.assign(new Error('Not rendered: the IV Cloud price wasn’t confirmed.'), { code: 'cancelled' })
    return { approvedCredits: hold }
  }
}
