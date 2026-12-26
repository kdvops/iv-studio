import { useEffect, useRef, useState } from 'react'
import SetupProgress, { useSetupProgress } from './SetupProgress'
import ModalAccount from './ModalAccount'
import Stage from './Stage'
import { ask } from './Confirm'
import { BetaJoin, useUsage } from './Privacy'
import { ChoiceCard, Group, InOut, StepBox } from './PageKit'

// On IV Cloud it shows the credits left instead (IvCloudMeter): no GPU of the person's runs between renders.
// The title-bar meter while rendering in the cloud: GPU time and its estimated cost since IV Studio opened,
// ticking while a GPU is up. Modal is asked every 30 s which containers run; each one counts from its own
// start until it was last seen. Clicking it opens the Cloud page (Shut down GPU is there).
const seen = new Map() // container id -> { start, last }, kept while the window is open
const clock = (s) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(Math.floor(s % 60)).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
// showCost: false (Settings → Top bar → Cloud cost) keeps the GPU time and leaves out the money
export function CloudMeter({ onOpen, showCost = true }) {
  const [usage, setUsage] = useState(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    let live = true
    const poll = () =>
      window.ivstudio.cloud
        .usage()
        .then((u) => {
          if (!live) return
          const t = Date.now()
          for (const c of u.running) seen.set(c.id, { start: c.startedAt || t, last: t })
          setUsage(u)
        })
        .catch(() => {})
    poll()
    const p = setInterval(poll, 30000)
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      live = false
      clearInterval(p)
      clearInterval(tick)
    }
  }, [])
  if (!usage) return null
  if (usage.ivCloud) return <IvCloudMeter onOpen={onOpen} />
  if (usage.hosted)
    return (
      <button className="mono cloud-meter" onClick={onOpen} title="Rendering on Comfy Cloud: each run is billed to your Comfy account, and nothing runs between renders. Click for the Cloud page.">
        <span className="cloud-meter-dot" />
        Comfy Cloud · billed per run
      </button>
    )
  const on = usage.running.length > 0
  const ids = new Set(usage.running.map((c) => c.id))
  const seconds = [...seen].reduce((sum, [id, c]) => sum + Math.max(0, ((ids.has(id) ? now : c.last) - c.start) / 1000), 0)
  const cost = (seconds / 3600) * usage.perHour
  return (
    <button className={`mono cloud-meter ${on ? 'on' : ''}`} onClick={onOpen} title={showCost ? `Cloud GPU time and estimated cost since IV Studio opened (${usage.gpu} at $${usage.perHour.toFixed(2)} an hour, billed by the second). Click for the Cloud page.` : `Cloud GPU time since IV Studio opened (${usage.gpu}). Click for the Cloud page.`}>
      <span className="cloud-meter-dot" />
      {on ? 'GPU on' : 'GPU off'} · {clock(seconds)}
      {showCost && ` · $${cost.toFixed(2)}`}
    </button>
  )
}

// "IV Cloud · 1,240 credits": read from IV Cloud's /me when it shows, every minute, after each render ends (a
// finished job gives back what it didn't use) and whenever the Cloud page reads the account (iv:ivcloud-credits).
function IvCloudMeter({ onOpen }) {
  const [bal, setBal] = useState(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let live = true
    let soon = null
    const read = () =>
      window.ivstudio.cloud
        .ivcloudAccount()
        .then((a) => live && (setBal(a?.me?.balance || null), setErr(false)))
        .catch(() => live && setErr(true))
    read()
    const t = setInterval(read, 60000)
    const fromPage = (e) => e.detail && setBal(e.detail)
    window.addEventListener('iv:ivcloud-credits', fromPage)
    // a render that ended (or a job that was cancelled) changes what's held and what's left: read again shortly after
    const off = window.ivstudio.jobs.onUpdate?.((job) => {
      if (!['success', 'error', 'cancelled'].includes(job?.status)) return
      clearTimeout(soon)
      soon = setTimeout(read, 1500)
    })
    return () => {
      live = false
      clearInterval(t)
      clearTimeout(soon)
      window.removeEventListener('iv:ivcloud-credits', fromPage)
      off?.()
    }
  }, [])
  const available = Number(bal?.available)
  const held = Number(bal?.held) || 0
  const known = bal && Number.isFinite(available)
  return (
    <button
      className={`mono cloud-meter ${held > 0 ? 'on' : ''}`}
      onClick={onOpen}
      title={known ? `Rendering on IV Cloud: ${creditsWord(available)} left${held > 0 ? `, ${creditsWord(held)} held for renders running now (what a render doesn’t use comes back)` : ''}. Click for the Cloud page.` : 'Rendering on IV Cloud. Click for the Cloud page.'}
    >
      <span className="cloud-meter-dot" />
      IV Cloud · {known ? creditsWord(available) : err ? 'credits unknown' : '…'}
    </button>
  )
}

// Shuts the cloud GPU down now, on top of the idle timer. On the Cloud page.
export function ShutDownGpu({ notify, className = 'btn btn-small' }) {
  const [stopping, setStopping] = useState(false)
  async function stop() {
    const ok = await ask({
      title: 'Shut down the cloud GPU?',
      message: 'The cloud stops it now, so billing stops now too. A render running in the cloud is lost. The next render wakes the GPU again (about 1–3 minutes on Modal, 2–5 on RunPod).',
      confirm: 'Shut down GPU'
    })
    if (!ok) return
    setStopping(true)
    try {
      const { stopped } = await window.ivstudio.cloud.stop()
      notify(stopped ? 'Cloud GPU shut down. Billing has stopped.' : 'The cloud GPU was already off.')
    } catch (err) {
      notify(err.message)
    } finally {
      setStopping(false)
    }
  }
  return (
    <button className={className} disabled={stopping} onClick={stop} title="Stop the cloud GPU now instead of waiting for it to idle off">
      {stopping ? 'Shutting down…' : 'Shut down GPU'}
    </button>
  )
}

// The cloud services, as cards on the Cloud page.
const PROVIDERS = [
  { id: 'ivcloud', label: 'IV Cloud', line: 'No setup. Sign in and render on IV’s GPUs with IV credits.' },
  { id: 'runpod', label: 'RunPod', line: 'Your own account. Billed by the second while the GPU is up.' },
  { id: 'modal', label: 'Modal', line: 'Your own account. Billed by the second while the GPU is up.' },
  { id: 'comfycloud', label: 'Comfy Cloud', line: 'Comfy’s own ComfyUI. Billed per run; only Comfy’s nodes and models.' }
]

const IDLE = [
  [180, '3 min'],
  [300, '5 min'],
  [600, '10 min'],
  [1200, '20 min']
]

// Models beyond H3 come into the person's cloud storage the first time a feature needs them (the app asks first).
// Some are behind a licence on Hugging Face (Flux.2 Klein 9B, Flux 3 Klein, the LTX effects): those need the
// person's own Hugging Face token, after they accept the licence there.
function CloudModelsStep({ st, busy, run, notify, refresh }) {
  const [token, setToken] = useState('')
  async function save(k) {
    await run(k ? 'Checking the token' : 'Removing the token', async () => {
      const r = await window.ivstudio.cloud.hfToken(k)
      setToken('')
      if (k) notify(`Hugging Face token saved (encrypted on this PC)${r?.name ? ` for ${r.name}` : ''}.`)
    })
    refresh()
  }
  return (
    <div className="cloud-models">
      <h3 className="pk-subhead">
        Models for everything else <span className={`mono small ${st.hasHfToken ? 'cloud-ok' : 'dim'}`}>{st.hasHfToken ? '● Hugging Face token saved' : 'Optional'}</span>
      </h3>
      <div>
        <p className="small dim">
          Setup puts H3’s models in your cloud storage. Pictures, music, sounds, Replace, Effects and SeedVR2 bring their own models the first time you use them there: IV Studio says how big they are and asks before downloading. A few are behind a licence on Hugging Face (Flux.2 Klein 9B, Flux 3 Klein and the LTX effects). To use those in the cloud, accept each licence on its Hugging Face page, then add a Read token from huggingface.co → Settings → Access Tokens.
        </p>
        {st.hasHfToken ? (
          <p className="small">
            A Hugging Face token is saved (encrypted on this PC). It’s used only to download those files into your own cloud storage.{' '}
            <button className="link-btn" disabled={!!busy} onClick={() => save('')}>
              Remove it
            </button>
          </p>
        ) : (
          <div className="key-form">
            <input type="password" placeholder="hf_…" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Hugging Face token" />
            <button className="btn btn-small" disabled={!!busy || !token.trim()} onClick={() => save(token.trim())}>
              Save token
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// The GPUs as cards: the first three and the picked one, the rest behind "N more GPUs". A note that starts with
// "Recommended:" becomes the card's tag.
function GpuCards({ gpus, gpu, setGpu, priceNote }) {
  const [all, setAll] = useState(false)
  const shown = all ? gpus : gpus.filter((g, i) => i < 3 || g.id === gpu)
  const more = gpus.length - shown.length
  return (
    <>
      <div className="pk-choices cloud-gpus-pk">
        {shown.map((g) => {
          const rec = /^Recommended:\s*/.test(g.note || '')
          return (
            <ChoiceCard
              key={g.id}
              name={g.label}
              tag={g.inStock === false ? 'Busy now' : rec ? 'Recommended' : g.inStock ? 'Free now' : ''}
              line={(g.note || '').replace(/^Recommended:\s*/, '').replace(/^./, (c) => c.toUpperCase())}
              runs="paid"
              runsLabel={`$${g.perHour.toFixed(2)} an hour`}
              on={gpu === g.id}
              onClick={() => setGpu(g.id)}
            />
          )
        })}
      </div>
      <div className="row cloud-gpus-more">
        {(more > 0 || all) && (
          <button className="btn btn-small" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Fewer GPUs' : `${more} more GPU${more === 1 ? '' : 's'}`}
          </button>
        )}
        {priceNote && <span className="small dim">{priceNote}</span>}
      </div>
    </>
  )
}

function ShutOff({ idle, setIdle }) {
  return (
    <div className="row cloud-shutoff">
      <span className="row-label">Shut down after</span>
      <div className="segmented" role="radiogroup" aria-label="Shut down after">
        {IDLE.map(([s, label]) => (
          <button key={s} role="radio" aria-checked={idle === s} className={idle === s ? 'on' : ''} onClick={() => setIdle(s)}>
            {label}
          </button>
        ))}
      </div>
      <span className="small dim">of nothing to do. Billing stops; your files stay.</span>
    </div>
  )
}

// A saved key: "Key saved" and Change, which opens the form again (a new key replaces it; Remove takes it away).
function KeyRow({ label, placeholder, saved, savedWords, busy, onSave, children }) {
  const [key, setKey] = useState('')
  const [open, setOpen] = useState(false)
  if (saved && !open)
    return (
      <div className="row cloud-key-row">
        <span className="small">{savedWords || 'Key saved, encrypted on this PC'}</span>
        <button className="btn btn-small" disabled={!!busy} onClick={() => setOpen(true)}>
          Change
        </button>
      </div>
    )
  return (
    <>
      <div className="key-form">
        <input type="password" value={key} placeholder={placeholder} aria-label={label} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
        <button className="btn btn-small" disabled={!!busy || !key.trim()} onClick={() => onSave(key.trim()).then(() => (setKey(''), setOpen(false)))}>
          Save
        </button>
        {saved && (
          <>
            <button className="btn btn-small" disabled={!!busy} onClick={() => setOpen(false)}>
              Keep the old one
            </button>
            <button className="link-btn" disabled={!!busy} onClick={() => onSave('').then(() => setOpen(false))}>
              Remove it
            </button>
          </>
        )}
      </div>
      {children}
    </>
  )
}

// RunPod: the person's API key, a GPU and shut-off time, then Set up (volume, install, models, characters).
function RunPodSteps({ st, busy, run, notify, refresh, links, gpus, gpu, setGpu, idle, setIdle }) {
  const rp = st.runpod || {}
  async function saveKey(k) {
    await run(k ? 'Checking the key' : 'Removing the key', async () => {
      await window.ivstudio.cloud.runpodKey(k)
      if (k) notify('RunPod key saved (encrypted on this PC).')
    })
    refresh()
  }
  return (
    <>
      <StepBox n={1} title="Your RunPod account" sub="Your API key, kept encrypted on this PC." done={!!rp.hasKey}>
        <KeyRow label="RunPod API key" placeholder="RunPod API key (rpa_…)" saved={!!rp.hasKey} busy={busy} onSave={saveKey}>
          <p className="small dim">
            New to RunPod?{' '}
            <button className="link-btn" onClick={() => window.ivstudio.links.open(links?.runpodSignup || 'https://www.runpod.io')}>
              Create an account
            </button>{' '}
            and add some credit, then make a read/write key on{' '}
            <button className="link-btn" onClick={() => window.ivstudio.links.open('https://console.runpod.io/user/settings')}>
              Settings → API Keys
            </button>
            . IV Studio uses it only for your own storage and pods.
            {links?.runpodSignup && <span className="cloud-support"> New accounts made through this link get a one-time RunPod credit of $5 to $500 after adding their first $10, and it supports IV Studio at no extra cost to you.</span>}
          </p>
        </KeyRow>
      </StepBox>

      <StepBox n={2} title="Which GPU" sub="By the second, only while it’s up." done={!!rp.ready}>
        <GpuCards gpus={gpus} gpu={gpu} setGpu={setGpu} priceNote={rp.hasKey ? '' : 'RunPod’s list prices; the live price shows once your key is in.'} />
        <ShutOff idle={idle} setIdle={setIdle} />
      </StepBox>

      <StepBox n={3} title="Set it up" sub="Once. ComfyUI, the node packs and H3’s models go into your own cloud storage." done={!!rp.ready}>
        <div className="row cloud-setup-row">
          <button className="btn btn-primary" disabled={!!busy || !rp.hasKey || st.target === 'cloud'} onClick={() => run('Setting up RunPod', () => window.ivstudio.cloud.runpodSetUp({ gpu, idleSeconds: idle }))}>
            {rp.ready ? 'Set up again' : 'Set up RunPod'}
          </button>
          <span className="small dim">About 60 GB of models into a 100 GB volume. The first time takes 20 to 40 minutes of GPU. RunPod bills the volume while it exists, about $9 to $14 a month.</span>
        </div>
        {rp.volumeId && (
          <p className="mono small dim">
            {gpus.find((g) => g.id === rp.gpu)?.label || rp.gpu} · shuts down after {Math.round((rp.idleSeconds || 300) / 60)} min · volume {rp.volumeId} in {rp.dataCenter}
          </p>
        )}
      </StepBox>
    </>
  )
}

// Comfy Cloud: Comfy's hosted ComfyUI. A key, then a check of what IV Studio can do there (it can't take node packs).
function ComfyCloudSteps({ st, busy, run, notify, refresh, links }) {
  const cc = st.comfycloud || {}
  const survey = cc.survey
  async function saveKey(k) {
    await run(k ? 'Checking the key' : 'Removing the key', async () => {
      await window.ivstudio.cloud.comfyCloudKey(k)
      if (k) {
        notify('Comfy API key saved (encrypted on this PC). Checking what works there…')
        await window.ivstudio.cloud.comfyCloudCheck()
      }
    })
    refresh()
  }
  const mark = (ok) => <span className={`cc-mark ${ok ? 'ok' : 'no'}`}>{ok ? '✓' : '–'}</span>
  return (
    <>
      <StepBox n={1} title="Your Comfy account" sub="A Comfy API key, kept encrypted on this PC. Comfy Cloud’s API needs a paid Comfy Cloud plan." done={!!cc.hasKey}>
        <KeyRow
          label="Comfy API key"
          placeholder="Comfy API key (comfyui-…)"
          saved={!!cc.hasKey && !!cc.ownKey}
          savedWords={cc.ownKey ? undefined : 'Using the Comfy.org key you saved for the prompt writer'}
          busy={busy}
          onSave={saveKey}
        >
          {cc.hasKey && !cc.ownKey && <p className="small dim">Using the Comfy.org key you saved for the prompt writer. Save one here to use another.</p>}
          <p className="small dim">
            New to Comfy Cloud?{' '}
            <button className="link-btn" onClick={() => window.ivstudio.links.open(links?.comfyCloudSignup || 'https://www.comfy.org')}>
              Create an account
            </button>{' '}
            and pick a{' '}
            <button className="link-btn" onClick={() => window.ivstudio.links.open('https://www.comfy.org/cloud/pricing')}>
              paid plan
            </button>
            , then{' '}
            <button className="link-btn" onClick={() => window.ivstudio.links.open('https://platform.comfy.org/profile/api-keys')}>
              make an API key
            </button>
            .
            {links?.comfyCloudSignup && <span className="cloud-support"> This is IV Studio’s referral link: signing up through it supports the app.</span>}
          </p>
        </KeyRow>
      </StepBox>
      <StepBox n={2} title="What works there" sub="Comfy Cloud runs its own nodes and models; you can’t add node packs. Asking is free." done={!!survey}>
        <div className="row">
          <button className="btn btn-small" disabled={!!busy || !cc.hasKey} onClick={() => run('Asking Comfy Cloud', () => window.ivstudio.cloud.comfyCloudCheck())}>
            {survey ? 'Check again' : 'Check what works'}
          </button>
          {survey && <span className="mono small dim">Checked {new Date(cc.checkedAt).toLocaleString()}</span>}
        </div>
        {survey && (
          <div className="cc-survey">
            <div className="cc-row">
              {mark(survey.shots.ready)}
              <span>
                <b>Shots</b> <span className="small dim">{survey.shots.note}</span>
              </span>
            </div>
            <div className="cc-row">
              {mark(survey.pictures.some((p) => p.ready))}
              <span>
                <b>Pictures</b> <span className="small dim">{survey.pictures.map((p) => `${p.label}: ${p.note}`).join(' · ')}</span>
              </span>
            </div>
            <div className="cc-row">
              {mark(survey.music.some((m) => m.ready))}
              <span>
                <b>Music</b> <span className="small dim">{survey.music.map((m) => `${m.label}: ${m.note}`).join(' · ')}</span>
              </span>
            </div>
          </div>
        )}
      </StepBox>
    </>
  )
}

// IV Cloud's figures, shared with the top bar's meter (CloudMeter): about 40 credits a 5-second shot today
export const IVCLOUD_SHOT_CREDITS = 40
export const creditsWord = (n) => `${Math.max(0, Math.round(Number(n) || 0)).toLocaleString()} credit${Math.round(Number(n) || 0) === 1 ? '' : 's'}`
const dollars = (cents) => `$${(Number(cents || 0) / 100).toFixed(Number(cents || 0) % 100 ? 2 : 0)}`
// the code reads XXXX-XXXX however IV Cloud sends it
const codeLook = (c) => {
  const s = String(c || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : String(c || '')
}

// IV Cloud: IV's own GPUs. Sign in with a code approved in the browser (no keys to copy), then credits: the plans
// through Stripe's checkout, or beta credits while checkout is closed (plan decision D4). The token never reaches
// the window; it only learns signed in or not, the email and the account's figures.
function IvCloudSteps({ st, busy, run, notify, refresh }) {
  const ic = st.ivcloud || {}
  const [code, setCode] = useState(ic.code || null)
  const [waiting, setWaiting] = useState(false)
  const [acct, setAcct] = useState(null)
  const [acctErr, setAcctErr] = useState(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => window.ivstudio.cloud.onIvcloudCode((c) => setCode(c)), [])
  // a sign-in that was already waiting when this page opened (the window reloaded mid-sign-in)
  useEffect(() => {
    if (ic.code) setCode(ic.code)
  }, [ic.code?.userCode])
  useEffect(() => {
    if (!ic.signingIn || waiting) return
    const t = setInterval(refresh, 3000)
    return () => clearInterval(t)
  }, [ic.signingIn, waiting])
  const loadAccount = () => {
    setLoading(true)
    return window.ivstudio.cloud
      .ivcloudAccount()
      .then((a) => {
        setAcct(a)
        setAcctErr(null)
        window.dispatchEvent(new CustomEvent('iv:ivcloud-credits', { detail: a?.me?.balance || null }))
      })
      .catch((err) => setAcctErr(err?.message || String(err)))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    if (ic.signedIn) loadAccount()
    else setAcct(null)
  }, [ic.signedIn, ic.email])

  async function signIn() {
    setWaiting(true)
    setCode(null)
    try {
      const r = await window.ivstudio.cloud.ivcloudSignIn()
      if (r?.email !== undefined) notify(`Signed in to IV Cloud${r.email ? ` as ${r.email}` : ''}.`)
      else if (r?.expired) notify('That code ran out. Sign in again for a new one.')
    } catch (err) {
      notify(err.message)
    } finally {
      setWaiting(false)
      setCode(null)
      refresh()
    }
  }
  async function signOut() {
    const ok = await ask({
      title: 'Sign out of IV Cloud on this PC?',
      message: st.target === 'cloud' && st.provider === 'ivcloud' ? 'Renders switch back to this PC. Your credits stay on your account; sign in again any time.' : 'Your credits stay on your account; sign in again any time.',
      confirm: 'Sign out'
    })
    if (!ok) return
    await run('Signing out', async () => {
      const r = await window.ivstudio.cloud.ivcloudSignOut()
      notify(r?.note || 'Signed out of IV Cloud on this PC.')
      window.dispatchEvent(new CustomEvent('iv:cloud-changed'))
    })
  }

  const me = acct?.me || null
  const bal = me?.balance || {}
  const available = Number(bal.available) || 0
  const held = Number(bal.held) || 0
  const plans = acct?.plans?.plans || []
  const subs = plans.filter((p) => p.kind !== 'topup')
  const topups = plans.filter((p) => p.kind === 'topup')
  const checkoutOpen = !!me?.checkout_enabled
  const plan = plans.find((p) => p.id === me?.plan)
  const pending = waiting || ic.signingIn

  return (
    <>
      <StepBox n={1} title="IV Cloud account" done={!!ic.signedIn}>
        {ic.signedIn ? (
          <div className="ivc-account">
            <p className="small">
              Signed in{ic.email ? (
                <>
                  {' '}
                  as <b>{ic.email}</b>
                </>
              ) : null}
              {plan ? ` · ${plan.name} plan` : me?.plan ? ` · ${me.plan} plan` : ''}.{' '}
              <button className="link-btn" disabled={!!busy} onClick={signOut}>
                Sign out
              </button>
            </p>
            {acctErr ? (
              <p className="small">
                IV Cloud couldn’t be reached: {acctErr}{' '}
                <button className="link-btn" onClick={loadAccount}>
                  Try again
                </button>
              </p>
            ) : me ? (
              <div className="ivc-credits">
                <span className="ivc-credits-big mono">{creditsWord(available)}</span>
                <span className="small dim">
                  {held > 0 ? `${creditsWord(held)} held for renders running now · ` : ''}about {Math.floor(available / IVCLOUD_SHOT_CREDITS).toLocaleString()} shots of 5 seconds{' '}
                  <button className="link-btn" disabled={loading} onClick={loadAccount}>
                    {loading ? 'Checking…' : 'Check again'}
                  </button>
                </span>
                {me.suspended && <span className="small">This account is paused, so renders won’t start. Reply to your IV Cloud email to sort it out.</span>}
              </div>
            ) : (
              <p className="small dim">Reading your credits…</p>
            )}
          </div>
        ) : pending ? (
          <div className="ivc-signin">
            {code?.userCode ? (
              <>
                <span className="mono ivc-code" aria-label={`Sign-in code ${codeLook(code.userCode)}`}>
                  {codeLook(code.userCode)}
                </span>
                <p className="small">Approve it in the browser tab that just opened. The code works for {Math.round((code.expiresIn || 600) / 60)} minutes.</p>
              </>
            ) : (
              <p className="small dim">Getting a code…</p>
            )}
            <div className="ivc-row">
              {code?.verifyUrl && (
                <button className="btn btn-small" onClick={() => window.ivstudio.links.open(code.verifyUrl)}>
                  Open the page again
                </button>
              )}
              <button className="btn btn-small" onClick={() => window.ivstudio.cloud.ivcloudCancelSignIn().finally(refresh)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="ivc-signin">
            <p className="small dim">No setup and no keys. IV Studio shows a code, you approve it on infinitevariance.ai in your browser, and this PC is signed in.</p>
            <button className="btn btn-primary" disabled={!!busy} onClick={signIn}>
              Sign in
            </button>
          </div>
        )}
      </StepBox>
      {ic.signedIn && me && (
        <StepBox n={2} title="Credits" sub="A render holds its credits before it starts and gives back what it didn’t use." done={available > 0}>
          {checkoutOpen ? (
            <>
              <p className="small dim">Plans add credits every month; a top-up adds them once.</p>
              <div className="ivc-plans">
                {[...subs, ...topups].map((p) => (
                  <button key={p.id} className={`cloud-choice small-choice ${me.plan === p.id ? 'on' : ''}`} disabled={!!busy || me.plan === p.id} aria-pressed={me.plan === p.id} onClick={() => run('Opening checkout', () => window.ivstudio.cloud.ivcloudCheckout(p.id))}>
                    <span className="cloud-choice-top">
                      <span className="cloud-choice-name">{p.name}</span>
                      {me.plan === p.id && <span className="mono cloud-ok cloud-ready">Yours</span>}
                    </span>
                    <span className="mono small">
                      {dollars(p.price_cents)}
                      {p.kind === 'topup' ? ' once' : ' a month'}
                    </span>
                    <span className="small dim">
                      {creditsWord(p.credits)} · about {Math.floor((Number(p.credits) || 0) / IVCLOUD_SHOT_CREDITS)} shots
                    </span>
                  </button>
                ))}
              </div>
              {me.subscription && (
                <button className="btn btn-small" disabled={!!busy} onClick={() => run('Opening billing', () => window.ivstudio.cloud.ivcloudPortal())}>
                  Manage billing
                </button>
              )}
              <p className="small dim">Checkout and billing open on Stripe in your browser. Credits show here a moment after you pay (Check again above).</p>
            </>
          ) : (
            <p className="small">
              <b>Beta credits from Matthew.</b> <span className="dim">IV Cloud is in a closed beta, so there is nothing to buy yet: Matthew adds credits to beta accounts by hand.</span>
            </p>
          )}
        </StepBox>
      )}
    </>
  )
}

// What each service does, how it bills and what it needs (the cards under Where in the cloud)
const SERVICE = {
  ivcloud: { tag: 'No setup', line: 'Shots, pictures, Sequences and Keyframes on IV’s GPUs', need: 'Needs only a sign-in on infinitevariance.ai' },
  runpod: { tag: 'Most like a PC', line: 'Nearly everything works as on your PC', need: 'Needs a RunPod account' },
  modal: { line: 'Nearly everything works as on your PC', need: 'Needs a Modal account and its cloud tools' },
  comfycloud: { line: 'Only Comfy’s own nodes and models', need: 'Needs a Comfy account on a paid plan' }
}

// Cloud mode on IV Cloud, the user's own Modal or RunPod account, or on Comfy Cloud: pick one, set it up, then switch.
export default function Cloud({ notify, recheck, setup, info }) {
  const [beta, setBeta] = useUsage()
  const [st, setSt] = useState(null)
  const [gpu, setGpu] = useState('L40S')
  const [idle, setIdle] = useState(300)
  const [rpGpus, setRpGpus] = useState(null)
  const [rpGpu, setRpGpu] = useState(null)
  const [rpIdle, setRpIdle] = useState(null)
  const [busy, setBusy] = useState(null)
  const [log, setLog] = useState([])
  const [wake, setWake] = useState(null)
  const [failed, setFailed] = useState(null)
  const logEl = useRef(null)

  const progress = useSetupProgress(st?.setup)
  // a failed status read shows its message and Try again (it used to leave the page blank)
  const refresh = () =>
    window.ivstudio.cloud
      .status()
      .then((s) => {
        setSt(s)
        setFailed(null)
        if (s.cloud?.gpu) setGpu(s.cloud.gpu)
        if (s.cloud?.idleSeconds) setIdle(s.cloud.idleSeconds)
        setRpGpus((g) => g || s.runpodGpus.map((x) => ({ ...x, inStock: null })))
        setRpGpu((g) => g || s.runpod?.gpu || s.runpodGpus[0].id)
        setRpIdle((i) => i || s.runpod?.idleSeconds || 300)
      })
      .catch((err) => setFailed(err?.message || String(err)))

  // the cloud wizard changed things
  useEffect(() => {
    const again = () => refresh()
    window.addEventListener('iv:cloud-changed', again)
    return () => window.removeEventListener('iv:cloud-changed', again)
  }, [])
  useEffect(() => {
    refresh()
    return window.ivstudio.cloud.onLog((line) => setLog((l) => [...l.slice(-400), line]))
  }, [])
  useEffect(() => {
    logEl.current?.scrollTo(0, logEl.current.scrollHeight)
  }, [log])
  // RunPod's live prices and stock, once a key is in
  const rpHasKey = !!st?.runpod?.hasKey
  useEffect(() => {
    if (rpHasKey) window.ivstudio.cloud.runpodCatalog().then(setRpGpus).catch(() => {})
  }, [rpHasKey])

  async function run(label, fn) {
    setBusy(label)
    try {
      await fn()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
      refresh()
    }
  }

  async function setUp() {
    setLog([])
    await run('Setting up', () => window.ivstudio.cloud.setUp({ gpu, idleSeconds: idle }))
  }

  async function use(target) {
    await run(target === 'cloud' ? 'Waking the cloud GPU' : 'Switching', async () => {
      await window.ivstudio.cloud.use(target)
      // cards that say where a render runs (Free · this PC, Cloud GPU) read it again (#113)
      window.dispatchEvent(new CustomEvent('iv:cloud-changed'))
      if (target === 'cloud') {
        setWake('waking')
        const w = await window.ivstudio.cloud.wake()
        setWake(`${st.provider === 'comfycloud' ? 'Comfy Cloud' : st.provider === 'ivcloud' ? 'IV Cloud' : 'Cloud GPU'} ready${w.gpu ? ` (${w.gpu.replace(/^cuda:\d+ /, '').replace(/ : \w+$/, '')})` : ''} in ${w.seconds} s.`)
      } else setWake(null)
      await recheck()
    })
  }

  if (!st)
    return (
      <div className="cloud">
        <Stage effect="dream" art="cloud" title="Cloud" kicker="Your own GPU · by the second" compact />
        {failed ? (
          <section className="group">
            <div className="group-body">
              <p className="small">The Cloud page couldn’t load: {failed}</p>
              <button className="btn btn-small" onClick={() => (setFailed(null), refresh())}>
                Try again
              </button>
            </div>
          </section>
        ) : (
          <p className="small dim">Loading…</p>
        )}
      </div>
    )
  const runpod = st.provider === 'runpod'
  const comfyCloud = st.provider === 'comfycloud'
  const ivCloud = st.provider === 'ivcloud'
  const service = PROVIDERS.find((p) => p.id === (st.provider || 'modal'))
  const readyOf = (id) => (id === 'ivcloud' ? !!st.ivcloud?.signedIn : id === 'comfycloud' ? !!st.comfycloud?.hasKey : id === 'runpod' ? !!st.runpod?.ready : !!(st.cloud?.url && st.cloud?.modelsAt))
  const setUpDone = readyOf(st.provider || 'modal')
  const onCloud = st.target === 'cloud'
  const gpuList = runpod ? rpGpus || st.runpodGpus : st.gpus
  const pickedGpu = runpod ? rpGpu : gpu
  const idleNow = runpod ? rpIdle || 300 : idle
  const chosen = gpuList.find((g) => g.id === pickedGpu)
  const cheapest = (list) => Math.min(...list.map((g) => g.perHour)).toFixed(2)
  const status = busy ? `${busy}…` : onCloud ? (wake && wake !== 'waking' ? wake : `Rendering on ${service.label}`) : 'Rendering on this PC'
  // the one button on Your cloud: set it up, switch to it, or (on it) shut the GPU down
  const canSetUp = comfyCloud || ivCloud ? false : runpod ? !!st.runpod?.hasKey && !onCloud : !!st.workspace
  const setUpNow = (again = null) => {
    if (!runpod) return setUp()
    if (again) setRpGpu(again)
    return run('Setting up RunPod', () => window.ivstudio.cloud.runpodSetUp({ gpu: again || rpGpu, idleSeconds: rpIdle || 300 }))
  }

  return (
    <div className="cloud cloud-pk">
      <Stage effect="dream" art="cloud" title="Cloud" kicker="Your own GPU · by the second" compact>
        {/* where renders go: the page's one Render on switch */}
        <div className="stage-panel stage-cloud pk-renderon">
          <div className="pk-renderon-pick" role="radiogroup" aria-label="Render on">
            <button role="radio" aria-checked={!onCloud} className={!onCloud ? 'on' : ''} disabled={!!busy} onClick={() => !onCloud || use('local')}>
              <b>
                <i className="wf-dot wf-dot-free" aria-hidden="true" /> This PC
              </b>
              <small>Free</small>
            </button>
            <button role="radio" aria-checked={onCloud} className={onCloud ? 'on' : ''} disabled={!!busy || !setUpDone} title={setUpDone ? '' : ivCloud ? 'Sign in to IV Cloud below first' : 'Set a cloud service up below first'} onClick={() => onCloud || use('cloud')}>
              <b>
                <i className="wf-dot wf-dot-paid" aria-hidden="true" /> The cloud
              </b>
              <small>{setUpDone ? `${service.label}, ready` : ivCloud ? 'Sign in below first' : 'Set it up below first'}</small>
            </button>
          </div>
          <span className="stage-cloud-status mono small" aria-live="polite">
            {status}
          </span>
          {setUpDone && !comfyCloud && !ivCloud && <ShutDownGpu notify={notify} className="btn btn-small cloud-stop" />}
        </div>
      </Stage>

      {/* the hosted cloud beta's waitlist (Privacy.jsx); only there while a signup address exists */}
      {beta?.betaOpen && !st.ivcloudOn && (
        <section className="block cloud-beta">
          <strong className="cloud-beta-title">Rather not set anything up? IV Cloud is coming.</strong>
          <BetaJoin status={beta} setStatus={setBeta} notify={notify} />
        </section>
      )}

      <Group id="cloud-where" className="cloud-where" title="Where in the cloud" sub={st.ivcloudOn ? 'IV Cloud runs on IV credits with nothing to set up. The other three use your own account, and you pay them.' : 'All three use your own account. You pay them, not IV Studio.'} more={['Guided setup', () => window.dispatchEvent(new CustomEvent('iv:cloud-wizard'))]}>
        <div className="pk-choices cloud-services">
          {PROVIDERS.filter((p) => p.id !== 'ivcloud' || st.ivcloudOn).map((p) => (
            <ChoiceCard
              key={p.id}
              name={p.label}
              tag={readyOf(p.id) ? 'Ready' : SERVICE[p.id].tag}
              line={SERVICE[p.id].line}
              need={SERVICE[p.id].need}
              runs="paid"
              runsLabel={p.id === 'ivcloud' ? `IV credits, about ${IVCLOUD_SHOT_CREDITS} a 5-second shot` : p.id === 'comfycloud' ? 'Billed per run' : p.id === 'runpod' ? `From $${cheapest(st.runpodGpus)} an hour, by the second while the GPU is up` : `From $${cheapest(st.gpus)} an hour, by the second while the GPU is up`}
              on={(st.provider || 'modal') === p.id}
              why={onCloud && (st.provider || 'modal') !== p.id ? 'Switch Render on to This PC to change it' : undefined}
              onClick={() => (st.provider || 'modal') === p.id || run('Switching', () => window.ivstudio.cloud.provider(p.id))}
            />
          ))}
        </div>
      </Group>

      <div className="cloud-work">
        <div className="cloud-steps">
          {ivCloud && <IvCloudSteps st={st} busy={busy} run={run} notify={notify} refresh={refresh} />}
          {comfyCloud && <ComfyCloudSteps st={st} busy={busy} run={run} notify={notify} refresh={refresh} links={info?.links} />}
          {runpod && <RunPodSteps st={st} busy={busy} run={run} notify={notify} refresh={refresh} links={info?.links} gpus={gpuList} gpu={rpGpu} setGpu={setRpGpu} idle={rpIdle || 300} setIdle={setRpIdle} />}
          {!runpod && !comfyCloud && !ivCloud && (
            <>
              <StepBox n={1} title="Cloud tools" sub="A private copy of Modal’s client in IV Studio’s own folder (about 100 MB). Nothing else on your PC changes." done={st.toolkit}>
                {!st.toolkit && (
                  <button className="btn btn-small" disabled={!!busy} onClick={() => run('Installing', () => window.ivstudio.cloud.install())}>
                    Install the cloud tools
                  </button>
                )}
                {st.toolkitUpdate && (
                  <p className="small">
                    Modal’s client {st.toolkitVersion || ''} updates to {st.toolkitUpdate} by itself before the next setup or render (about a minute).{' '}
                    <button className="link-btn" disabled={!!busy} onClick={() => run('Updating the cloud tools', () => window.ivstudio.cloud.install())}>
                      Update now
                    </button>
                  </p>
                )}
              </StepBox>

              <StepBox n={2} title="Your Modal account" sub="Signed in through your browser." done={!!st.workspace}>
                <ModalAccount st={st} busy={busy} run={run} info={info} notify={notify} onChanged={refresh} />
              </StepBox>

              <StepBox n={3} title="Which GPU" sub="By the second, only while it’s up. Storage for the models is free on Modal (first 1 TiB)." done={!!st.cloud?.url}>
                <GpuCards gpus={st.gpus} gpu={gpu} setGpu={setGpu} />
                <ShutOff idle={idle} setIdle={setIdle} />
              </StepBox>

              <StepBox n={4} title="Set it up" sub="Once. ComfyUI, the node packs and H3’s models go into your own cloud storage." done={setUpDone}>
                <div className="row cloud-setup-row">
                  <button className="btn btn-primary" disabled={!!busy || !st.workspace} onClick={setUp}>
                    {setUpDone ? 'Set up again' : 'Set up the cloud'}
                  </button>
                  <span className="small dim">About 60 GB of models, 20 to 40 minutes the first time, a few cents of CPU time. Run it again after changing GPU or adding characters.</span>
                </div>
                {st.cloud?.url && (
                  <p className="mono small dim">
                    {st.cloud.gpu} · shuts down after {Math.round(st.cloud.idleSeconds / 60)} min · {st.cloud.workspace}
                  </p>
                )}
              </StepBox>
            </>
          )}

          {progress && progress.provider === (st.provider || 'modal') && (!progress.finishedAt || Date.now() - progress.finishedAt < 30 * 60 * 1000) ? (
            <SetupProgress progress={progress} log={log} onSetUp={canSetUp ? setUpNow : null} busy={!!busy} />
          ) : (
            (log.length > 0 || busy) && (
              <pre className="code cloud-log" ref={logEl}>
                {log.join('\n') || 'Starting…'}
              </pre>
            )
          )}

          {/* the long words, the Hugging Face token and the shut-off details, folded away */}
          <details className="pk-fold cloud-more">
            <summary>
              <b>More</b> <span className="dim">· what’s different in the cloud{comfyCloud || ivCloud ? '' : ', models for everything else, a Hugging Face token'}</span>
            </summary>
            <div className="pk-fold-body">
              <h3 className="pk-subhead">What’s different in the cloud</h3>
              <p className="small dim">
                On Comfy Cloud, what works depends on the nodes and models Comfy offers there (What works there lists it); pictures and music use ComfyUI’s own nodes. On Modal and RunPod, nearly everything works as on a PC: shots, sequences, pictures and picture tools, Projects sketches, character design, music, sounds, Cut out, Reframe, Replace, Effects, SeedVR2 and voices (set them up once on the Voices page). Each feature’s models are downloaded into your cloud storage the first time you use it, after IV Studio asks. The final DLSS clean-up only runs on Windows, so cloud finals use a 2× AI upscale (Real-ESRGAN) and frame interpolation (RIFE, 48/72/120 fps), or SeedVR2. Live step pictures, Replace’s old engine and New angle stay on PCs. Finished videos download to Videos\IV Studio when you open them.
              </p>
              {ivCloud && (
                <p className="small dim">
                  On IV Cloud, shots (hunts and every finish), pictures, Sequences, Keyframes and Film it run on IV’s GPUs. Your own LoRAs and RefMods don’t run there yet, and IV Studio says so before you start. Every render asks first, with its price in credits; a render holds its credits and gives back what it didn’t use.
                </p>
              )}
              {!comfyCloud && !ivCloud && (
                <p className="small dim">
                  {runpod
                    ? `With nothing to do for the time you picked, the pod deletes itself and GPU billing stops; your volume keeps ComfyUI, the models and every render. If your GPU is taken when a render needs one, IV Studio starts the next H3-ready GPU free in your volume's data center. The next render wakes it again (about 2 to 5 minutes).`
                    : `With nothing to do for the time you picked, the GPU switches off and billing stops. Shut down GPU switches it off at once; the top bar's meter shows its time and cost. The next render wakes it again (about 1 to 3 minutes).`}
                </p>
              )}
              {!comfyCloud && !ivCloud && <CloudModelsStep st={st} busy={busy} run={run} notify={notify} refresh={refresh} />}
            </div>
          </details>
        </div>

        {/* Your cloud: what it adds up to, and the one button that's next. Pinned while the steps scroll. */}
        <aside className="pk-yours cloud-yours" aria-label="Your cloud">
          <h4>Your cloud</h4>
          <InOut input="The renders you’d make here" output={ivCloud ? 'The same, on IV’s GPUs' : comfyCloud ? 'The ones Comfy’s nodes can run' : 'The same, on a rented GPU'} />
          <dl className="pk-facts small">
            <dt>Service</dt>
            <dd>{service.label}</dd>
            {ivCloud ? (
              <>
                <dt>Billing</dt>
                <dd>IV credits, priced before each render</dd>
                <dt>A shot</dt>
                <dd>5 s: about {IVCLOUD_SHOT_CREDITS} credits</dd>
              </>
            ) : comfyCloud ? (
              <>
                <dt>Billing</dt>
                <dd>Per run, on your Comfy plan</dd>
              </>
            ) : (
              <>
                <dt>GPU</dt>
                <dd>{chosen ? `${chosen.label.split(' ·')[0]} · $${chosen.perHour.toFixed(2)} an hour` : 'Pick one'}</dd>
                <dt>A shot</dt>
                <dd>{chosen ? `10 s at 2 MP: 3 to 5 min of GPU, about $${((chosen.perHour * 4) / 60).toFixed(2)}` : '…'}</dd>
                <dt>Idle</dt>
                <dd>Off after {Math.round(idleNow / 60)} min</dd>
              </>
            )}
            <dt>Now</dt>
            <dd>{onCloud ? 'Rendering here' : setUpDone ? 'Ready, not in use' : 'Not set up yet'}</dd>
          </dl>
          {!setUpDone && ivCloud ? (
            <span className="small dim">Sign in to IV Cloud first (step 1). Then switch Render on to The cloud.</span>
          ) : !setUpDone && !comfyCloud ? (
            <>
              <button className="btn btn-primary pk-yours-go" disabled={!!busy || !canSetUp} onClick={() => setUpNow()}>
                {runpod ? 'Set up RunPod' : 'Set up the cloud'}
              </button>
              <span className="small dim">{canSetUp ? 'Then switch Render on to The cloud.' : runpod ? 'Save your RunPod key first (step 1).' : 'Sign in to Modal first (step 2).'}</span>
            </>
          ) : !onCloud ? (
            <>
              <button className="btn btn-primary pk-yours-go" disabled={!!busy || !setUpDone} onClick={() => use('cloud')}>
                Render on the cloud
              </button>
              <span className="small dim">{setUpDone ? 'You can switch back to This PC whenever you like.' : 'Save your Comfy key first (step 1).'}</span>
            </>
          ) : (
            <>
              {!comfyCloud && !ivCloud && <ShutDownGpu notify={notify} className="btn pk-yours-go" />}
              <button className="btn btn-small" disabled={!!busy} onClick={() => use('local')}>
                Back to This PC
              </button>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
