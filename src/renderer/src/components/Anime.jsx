import { useEffect, useMemo, useState } from 'react'
import Stage from './Stage'
import { Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import { RunsDot } from './PageKit'
import ModelPicker from './ModelPicker'
import PromptWriter from './PromptWriter'
import { confirmSpend, useAccount } from './ComfyAccount'
import { openProviders, useHiggsfieldPlan } from './Providers'
import { modelOf, PROVIDERS, pickRoute, readyRoutes, routeLine, stillChecking } from '../providers'
import { renderPopupOn, startRender } from '../renders'
import { fileUrl } from './edit/model'
import { ANIME_DEFAULT_LOOK, ANIME_DRAWINGS, ANIME_ENGINES, ANIME_LANGUAGES, ANIME_PALETTES, ANIME_STYLES, ANIME_TEMPOS, animeLookLines } from '../../../service/anime'

// Anime (anime.js): one look for every scene, on the online models and whichever of their providers is set up.
// Kling 4.5 is the default, the model Higgsfield's Anime Studio draws with. A scene runs like any other paid take:
// priced first, confirmed once, its takes on the shot page, each take re-timed on this PC to the look's drawings per
// second.
// On the tool-page template (all-pages redesign, step 8): The look (the 8 pictured styles, the finer controls under
// More), The scene, Drawn by (the model picker, with each one's limits), What you get, and Your
// scene with the one button.

const KEEP = 'iv-anime'
// each style's sample picture (assets/anime/<style>.webp: the same original heroine drawn in that style, by Codex,
// docs/iv-studio-anime/art)
const STYLE_ART = Object.fromEntries(Object.entries(import.meta.glob('../assets/anime/*.webp', { eager: true, import: 'default' })).map(([f, url]) => [f.split('/').pop().replace('.webp', ''), url]))
// each model's lengths and how many pictures it takes
const LIMITS = { kling45: { min: 3, max: 45, pictures: 6 }, seedance: { min: 4, max: 30, pictures: 9 }, magi2: { min: 4, max: 30, pictures: 10 }, happywan: { min: 2, max: 45, pictures: 9 }, muse2: { min: 4, max: 30, pictures: 9 } }
const SHAPES = ['16:9', '9:16', '1:1']
const START = { look: ANIME_DEFAULT_LOOK, engine: 'kling45', payer: null, seconds: 8, aspect: '16:9', previews: 1, tier: 'draft', character: 'none', pictures: [], opening: false, prompt: '', projectName: '' }

function load() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEEP) || 'null')
    return kept ? { ...START, ...kept, look: { ...ANIME_DEFAULT_LOOK, ...(kept.look || {}) } } : START
  } catch {
    return START
  }
}

export default function Anime({ characters = [], notify, openShot, go }) {
  const [form, setForm] = useState(load)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const setLook = (patch) => setForm((f) => ({ ...f, look: { ...f.look, ...patch } }))
  useEffect(() => {
    const { prompt, ...rest } = form
    localStorage.setItem(KEEP, JSON.stringify({ ...rest, prompt }))
  }, [form])

  // the providers set up in Settings → Providers, as Create reads them
  const account = useAccount()
  const [hfKey, setHfKey] = useState(null)
  const [falKey, setFalKey] = useState(null)
  useEffect(() => {
    let live = true
    const read = () => window.ivstudio.settings.get().then((st) => live && (setHfKey(!!st?.hasHiggsfieldKey), setFalKey(!!st?.hasFalKey)), () => live && (setHfKey(false), setFalKey(false)))
    read()
    window.addEventListener('iv:providers', read)
    return () => ((live = false), window.removeEventListener('iv:providers', read))
  }, [])
  const [hfPlan] = useHiggsfieldPlan(true)
  const status = { account, hfPlan, hfKey, falKey }
  const route = pickRoute(form.engine, status, form.payer)
  const routes = readyRoutes(form.engine, status)
  const checking = stillChecking(form.engine, status)
  const payer = route?.payer || null
  const lim = LIMITS[form.engine]

  // a model's own limits: its lengths, its pictures, and the qualities its provider makes
  useEffect(() => {
    const seconds = Math.min(lim.max, Math.max(lim.min, Math.round(form.seconds)))
    const pictures = form.pictures.slice(0, lim.pictures)
    const tier = form.engine === 'kling45' ? (['draft', '1080p'].includes(form.tier) ? form.tier : 'draft') : form.engine === 'seedance' ? (payer === 'plan' ? (['720p', '1080p'].includes(form.tier) ? form.tier : '720p') : ['draft', '720p', '1080p'].includes(form.tier) ? form.tier : 'draft') : form.tier
    if (seconds !== form.seconds || pictures.length !== form.pictures.length || tier !== form.tier) set({ seconds, pictures, tier })
  }, [form.engine, payer])

  const mode = form.pictures.length && form.opening && form.pictures.length <= 2 ? 'frames' : form.pictures.length ? 'reference' : 'text'
  const media = form.pictures.map((file) => ({ kind: 'picture', file }))
  const request = useMemo(
    () => ({
      engine: form.engine,
      mode,
      prompt: form.prompt,
      seconds: form.seconds,
      aspect: form.aspect,
      previews: form.previews,
      character: form.character,
      media,
      payer: payer || undefined,
      ...(['kling45', 'seedance'].includes(form.engine) ? { tier: form.tier } : {}),
      anime: form.look
    }),
    [form, mode, payer]
  )

  const [busy, setBusy] = useState(false)
  async function addPictures() {
    const files = await window.ivstudio.files.pick('picture')
    if (files?.length) set({ pictures: [...form.pictures, ...files].slice(0, lim.pictures) })
  }
  async function hunt() {
    if (!form.prompt.trim()) return notify('Write the scene first (or let Write it for me write it).')
    setBusy(true)
    try {
      const price = await window.ivstudio.render.price(request)
      const spend = await confirmSpend(price, { what: `${form.previews} anime take${form.previews > 1 ? 's' : ''} on ${modelOf(form.engine).name}` })
      if (!spend) return
      const job = await window.ivstudio.render.previews({ ...request, projectName: form.projectName.trim() || undefined, spend })
      openShot(job.projectId)
      startRender({ kind: 'video', job, projectId: job.projectId, name: form.projectName.trim() || null })
      if (!renderPopupOn()) notify('Anime takes started. They appear on the shot page as they finish.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  const char = characters.find((c) => c.id === form.character)
  const drawing = ANIME_DRAWINGS.find((d) => d.fps === Number(form.look.drawings))
  const style = ANIME_STYLES.find((x) => x.id === form.look.style)
  const palette = ANIME_PALETTES.find((x) => x.id === form.look.palette)
  const tempo = ANIME_TEMPOS.find((x) => x.id === form.look.tempo)
  const language = ANIME_LANGUAGES.find(([c]) => c === form.look.language)
  const engineModels = ANIME_ENGINES.map((id) => {
    const m = modelOf(id)
    const l = LIMITS[id]
    const none = !readyRoutes(id, status).length && !stillChecking(id, status)
    return {
      id,
      name: m.name,
      tag: id === START.engine ? 'Default' : null,
      line: `${l.min} to ${l.max} s, up to ${l.pictures} pictures`,
      good: m.good,
      group: 'online',
      runs: 'paid',
      cost: none ? 'Price first, needs a provider' : 'Price shown first',
      sample: id === 'kling45' ? { file: 'anime.mp4', what: 'A real anime scene from this page, drawn on Kling 4.5.' } : m.sample,
      facts: [
        ['Length', `${l.min} to ${l.max} s`],
        ['Pictures', `Up to ${l.pictures}`],
        ['Quality', id === 'kling45' ? 'Cheap 480p drafts; finish the one you like at 1080p' : m.note],
        ['Runs on', routeLine(id, status)]
      ],
      unset: none,
      setup: () => (
        <p className="small">
          Add one in Settings, then come back.{' '}
          <button className="btn btn-small btn-primary" onClick={() => openProviders(go)}>
            Add a provider
          </button>
        </p>
      )
    }
  })
  const takes = `${form.previews} take${form.previews > 1 ? 's' : ''}`
  const quality = ['kling45', 'seedance'].includes(form.engine) ? (form.tier === 'draft' ? 'Draft · 480p' : form.tier) : null
  const facts = [
    ['Look', style?.name || form.look.style],
    ['Drawn by', modelOf(form.engine).name],
    ['On', route ? PROVIDERS[route.provider].short : checking ? 'Checking…' : 'Add a provider'],
    ['Price', 'Shown before it runs'],
    ['Then', form.engine === 'kling45' && form.tier === 'draft' ? 'Finish the one you like at 1080p' : 'Pick a take on the shot page']
  ]
  const inout = {
    input: [style?.name || 'A look', char ? char.name : null, form.pictures.length ? `${form.pictures.length} picture${form.pictures.length > 1 ? 's' : ''}` : null].filter(Boolean).join(', '),
    output: `${takes}, ${form.seconds} s, ${form.aspect}${quality ? `, ${quality}` : ''}`
  }
  const action = {
    label: busy ? 'Pricing…' : !route ? (checking ? 'Checking your providers…' : 'Add a provider first') : !form.prompt.trim() ? 'Write the scene first' : `Make ${takes}`,
    disabled: busy || !route || !form.prompt.trim(),
    onClick: hunt
  }
  return (
    <div className="anime-page create-v2 flow-page">
      <Stage compact effect="petals" art="anime" help="anime" title="Anime" kicker="Hand-drawn scenes, one look for the whole story" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="A look and a scene in words" output="Drawn scenes that all match" runs="paid" runsLabel="Online models on your own providers, price shown first" />
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="The look" sub="Pick it once. Every scene uses it." done={style?.name || false}>
            <div className="anime-styles" role="radiogroup" aria-label="Style">
              {ANIME_STYLES.map((s) => (
                <button key={s.id} role="radio" aria-checked={form.look.style === s.id} className={`anime-style ${form.look.style === s.id ? 'on' : ''}`} onClick={() => setLook({ style: s.id })}>
                  <span className="anime-style-pic" aria-hidden="true">{STYLE_ART[s.id] ? <img src={STYLE_ART[s.id]} alt="" loading="lazy" /> : null}</span>
                  <span className="anime-style-text">
                    <span className="anime-style-name">{s.name}</span>
                    <span className="small dim">{s.about}</span>
                  </span>
                </button>
              ))}
            </div>
            <details className="pk-fold anime-finer">
              <summary>
                <b>The look, finer</b>{' '}
                <span className="dim">
                  · {palette?.name || form.look.palette}, {drawing?.name || form.look.drawings} drawings a second, {tempo?.name || form.look.tempo} tempo, dialogue {language ? language[1].toLowerCase() : form.look.language}, {form.look.sound !== false ? 'sound kept' : 'no sound'}
                </span>
              </summary>
              <div className="pk-fold-body">
                <div className="create-grid">
                  <div className="create-field">
                    <span className="create-label mono">Palette</span>
                    <div className="segmented wrap">
                      {ANIME_PALETTES.map((p) => (
                        <button key={p.id} className={`anime-palette ${form.look.palette === p.id ? 'on' : ''}`} onClick={() => setLook({ palette: p.id })}>
                          {p.colors?.length ? (
                            <span className="anime-swatches" aria-hidden="true">
                              {p.colors.map((c) => (
                                <i key={c} style={{ background: c }} />
                              ))}
                            </span>
                          ) : null}
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="create-field">
                    <span className="create-label mono">Drawings per second</span>
                    <div className="segmented">
                      {ANIME_DRAWINGS.map((d) => (
                        <button key={d.fps} className={Number(form.look.drawings) === d.fps ? 'on' : ''} onClick={() => setLook({ drawings: d.fps })} title={d.about}>
                          {d.name}
                        </button>
                      ))}
                    </div>
                    <div className="anime-fps-demo" aria-hidden="true">
                      <i key={form.look.drawings} style={{ animationTimingFunction: `steps(${Number(form.look.drawings)}, end)` }} />
                    </div>
                    <span className="dim small">{drawing?.about}. Applied on your PC after each take, free.</span>
                  </div>
                  <div className="create-field">
                    <span className="create-label mono">Tempo</span>
                    <div className="segmented wrap">
                      {ANIME_TEMPOS.map((t) => (
                        <button key={t.id} className={form.look.tempo === t.id ? 'on' : ''} onClick={() => setLook({ tempo: t.id })}>
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="create-field">
                    <label className="create-label mono" htmlFor="anime-lang">
                      Dialogue in
                    </label>
                    <select id="anime-lang" value={form.look.language} onChange={(e) => setLook({ language: e.target.value })}>
                      {ANIME_LANGUAGES.map(([c, name]) => (
                        <option key={c} value={c}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <label className="anime-check small">
                      <input type="checkbox" checked={form.look.sound !== false} onChange={(e) => setLook({ sound: e.target.checked })} /> Keep the sound
                    </label>
                  </div>
                </div>
                <details className="anime-words small dim">
                  <summary>What every scene’s prompt says about the look</summary>
                  <p>{animeLookLines(form.look)}</p>
                </details>
              </div>
            </details>
          </Step>

          <Step n={2} title="The scene" sub="Who’s in it and what happens. The look is added when it goes." done={form.prompt.trim() ? 'Written' : false}>
            <div className="create-field">
              <span className="create-label mono">Who’s in it</span>
              <div className="segmented wrap">
                <button className={form.character === 'none' ? 'on' : ''} onClick={() => set({ character: 'none' })}>
                  Nobody saved
                </button>
                {characters.map((c) => (
                  <button key={c.id} className={form.character === c.id ? 'on' : ''} onClick={() => set({ character: c.id })}>
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="create-field">
              <span className="create-label mono">
                Pictures <span className="dim">· up to {lim.pictures} for {modelOf(form.engine).name}</span>
              </span>
              <div className="anime-pictures">
                {form.pictures.map((f) => (
                  <span key={f} className="anime-picture">
                    <img src={fileUrl(f)} alt="" />
                    <button className="link-btn small" aria-label="Remove picture" onClick={() => set({ pictures: form.pictures.filter((x) => x !== f) })}>
                      ×
                    </button>
                  </span>
                ))}
                {form.pictures.length < lim.pictures && (
                  <button className="btn btn-small" onClick={addPictures}>
                    + Add pictures
                  </button>
                )}
              </div>
              {form.pictures.length > 0 && form.pictures.length <= 2 && (
                <label className="anime-check small">
                  <input type="checkbox" checked={form.opening} onChange={(e) => set({ opening: e.target.checked })} /> Open on the first picture{form.pictures.length === 2 ? ' and end on the second' : ''}
                </label>
              )}
              <span className="dim small">{mode === 'frames' ? 'The scene opens on that frame, redrawn in the look.' : form.pictures.length ? 'Characters, things or places to draw in the look.' : 'Optional: characters, things or places to draw in the look.'}</span>
            </div>

            <PromptWriter
              keep="anime:writer"
              context={{ engine: form.engine, mode, seconds: form.seconds, aspect: form.aspect, character: form.character, with: [], media, voiceLine: null, anime: form.look }}
              current={form.prompt}
              names={char ? [char.name, 'Someone'] : ['Someone', ...characters.map((c) => c.name)]}
              onWritten={(prompt) => set({ prompt })}
              notify={notify}
              go={go}
            />
            <label className="create-label mono" htmlFor="anime-prompt">
              The scene’s prompt <span className="dim">· the look is added when it goes</span>
            </label>
            <textarea id="anime-prompt" className="anime-prompt" rows={6} value={form.prompt} placeholder="What happens, the camera, and any lines in quotes" onChange={(e) => set({ prompt: e.target.value })} />
            <div className="create-field">
              <label className="create-label mono" htmlFor="anime-name">
                Shot name <span className="dim">· optional</span>
              </label>
              <input id="anime-name" value={form.projectName} placeholder="e.g. Rooftop chase, scene 1" onChange={(e) => set({ projectName: e.target.value })} />
            </div>
          </Step>

          <Step n={3} title="Drawn by" sub="An online model. You see the price before it runs.">
            <ModelPicker title="Who draws it" models={engineModels} value={form.engine} onPick={(id) => set({ engine: id, payer: null })} />
            {routes.length > 1 && (
              <div className="create-field">
                <span className="create-label mono">On</span>
                <div className="segmented">
                  {routes.map((r) => (
                    <button key={r.payer} className={payer === r.payer ? 'on' : ''} onClick={() => set({ payer: r.payer })}>
                      {PROVIDERS[r.provider].short}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!route && !checking ? (
              <p className="small">
                {modelOf(form.engine).name} needs a provider. <button className="link-btn" onClick={() => openProviders(go)}>Add a provider</button>
              </p>
            ) : (
              <p className="small dim">On your Higgsfield plan, a fal.ai key or Comfy credits, where each model is offered.</p>
            )}
          </Step>

          <Step n={4} title="What you get">
            <div className="create-grid">
              <div className="create-field">
                <label className="create-label mono" htmlFor="anime-seconds">
                  Length · {lim.min} to {lim.max} s
                </label>
                <input id="anime-seconds" type="number" min={lim.min} max={lim.max} value={form.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })} onBlur={() => set({ seconds: Math.min(lim.max, Math.max(lim.min, Math.round(form.seconds) || lim.min)) })} />
              </div>
              <div className="create-field">
                <span className="create-label mono">Shape</span>
                <div className="segmented">
                  {SHAPES.map((a) => (
                    <button key={a} className={form.aspect === a ? 'on' : ''} onClick={() => set({ aspect: a })}>
                      {a}
                    </button>
                  ))}
                </div>
              </div>
              {form.engine === 'kling45' && (
                <div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    <button className={form.tier === 'draft' ? 'on' : ''} onClick={() => set({ tier: 'draft' })}>
                      Draft · 480p
                    </button>
                    <button className={form.tier === '1080p' ? 'on' : ''} onClick={() => set({ tier: '1080p' })}>
                      1080p
                    </button>
                  </div>
                  <span className="dim small">{form.tier === 'draft' ? 'Cheap drafts to pick from; finish the one you like at 1080p on the shot page.' : 'A final straight away.'}</span>
                </div>
              )}
              {form.engine === 'seedance' && (
                <div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {(payer === 'plan' ? ['720p', '1080p'] : ['draft', '720p', '1080p']).map((t) => (
                      <button key={t} className={form.tier === t ? 'on' : ''} onClick={() => set({ tier: t })}>
                        {t === 'draft' ? 'Draft · 480p' : t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="create-field">
                <span className="create-label mono">Takes</span>
                <div className="segmented">
                  {[1, 2, 3].map((n) => (
                    <button key={n} className={form.previews === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="anime-run dim small">The price shows before anything is spent. The takes land on the shot page, where you pick one and finish it.</p>
          </Step>
        </div>

        <Summary label="Your scene" kind={style?.name} inout={inout} frame={<SummaryFrame aspect={form.aspect} src={STYLE_ART[form.look.style] || null} tag={modelOf(form.engine).name} />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}
