import { useEffect, useRef, useState } from 'react'
import { media } from '../media'
import { ask } from './Confirm'
import StageBoard from './StageBoard'
import { needsPrevis } from '../../../service/staging'
import { fileUrl } from './edit/model'
import Hero from './Hero'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import Loading from './Loading'
import { dayGroup, groupBy, WHEN, inWhen, Chips, useMore, Groups } from './ShelfKit'
import { LoraPicker, LoraTray, loraTitle, useYours } from './Loras'
import { askAgent, useAgentName } from './ChatPanel'
import { CinemaChips, CinemaPicker, LookbookBox, PromptTools, useSlate } from './CraftKit'
import { SPEEDS } from '../../../service/speed'
import { FirstRenders, useFirstRenders } from './Speed'
import { track } from '../renders'
import { ToolWriter } from './PromptWriter'
import { useAccount } from './ComfyAccount'
import { useHiggsfieldPlan } from './Providers'
import WizIcon from './WizIcons'
import posterFilm from '../assets/pages/projects.webp'
import posterAd from '../assets/pages/effects.webp'
import posterMv from '../assets/workflows/musicvideo.webp'
import posterSite from '../assets/workflows/sizzle.webp'
import posterOpen from '../assets/pages/library.webp'
import { CoverPicker } from './PosterRails'
import { FiltersButton, FlowCard, Group, StartChips } from './PageKit'
import { MoreMenu } from './AudioKit'
import { confirmPaid } from '../paidConfirm'
import { useRenderPlace } from '../useRenderPlace'
import { clockWords } from '../../../service/queuemath'
import { AD_BEATS, AD_LENGTHS, adBrief, BEAT_IDS, beatsOf, CTAS, ctaLine, PLATFORMS } from '../../../service/adbrief'
import { autoPictureModels, faceKeepers, shotProps } from '../../../service/sketchplan'
import { applySuggestions, canUse, costWords, estimate as aboutPrice, filmMix, NAMES, PAID, PAYERS, priceWords, promptTarget, ROUTES, SHORT, shotVideo, suggest } from '../../../service/filmmodels'
import MicButton from './MicButton'
import ProjectFiles from './ProjectFiles'

// Projects: a short film made step by step (src/service/productions.js). The list of films, and one film as a
// six-step wizard: Idea, Story, Cast and places, Storyboard, Film it, Watch. The storyboard is the heart of it:
// every shot is a panel with a sketch, its action and its line, and the same board fills in with takes.
const P = () => window.ivstudio.productions
// each step's icon in its tab (WizIcons.jsx)
const STEP_ICONS = { idea: 'idea', story: 'story', cast: 'cast', board: 'board', film: 'clapper', watch: 'play' }
export const STEPS = [
  ['idea', 'Idea'],
  ['story', 'Story'],
  ['cast', 'Cast and places'],
  ['board', 'Storyboard'],
  ['film', 'Film it'],
  ['watch', 'Watch']
]
const FORMATS = [
  ['16:9', 'Widescreen', 'YouTube, TV, a big screen'],
  ['9:16', 'Vertical', 'TikTok, Reels, Shorts'],
  ['1:1', 'Square', 'Feeds and posts']
]
const LENGTHS = [
  [30, '30 seconds'],
  [60, '1 minute'],
  [120, '2 minutes'],
  [300, '5 minutes']
]
const LOOKS = [
  ['Natural', 'natural light, realistic colours, soft film grain'],
  ['Cinematic', 'anamorphic widescreen look, dramatic contrast, rich colour grade, shallow depth of field'],
  ['Vintage 16 mm', '16 mm film, heavy grain, faded warm colours, soft focus'],
  ['Noir', 'black and white, hard shadows, high contrast'],
  ['Dreamy', 'soft haze, pastel colours, glowing backlight'],
  ['Animated', 'stylised 3D animation, bright saturated colours, soft shapes']
]
const ANGLE_NAMES = { quarter: 'Turned a little', side: 'From the side', wide: 'Wider' }
const CAMERAS = ['Wide shot, static', 'Medium shot, static', 'Close-up, static', 'Wide shot, slow push in', 'Medium shot, handheld', 'Close-up, slow push in', 'Tracking shot following them', 'Over the shoulder']
const FILM_STATE = {
  draft: ['Not planned', ''],
  ready: ['Not filmed yet', ''],
  speaking: ['Saying the line…', 'busy'],
  queued: ['Waiting to film', 'busy'],
  rendering: ['Filming…', 'busy'],
  pick: ['Pick a take', 'pick'],
  finishing: ['Finishing…', 'busy'],
  finished: ['Done', 'ok'],
  error: ['Failed', 'bad']
}
const EXAMPLE = `Title: One More Try

INT. POTTERY STUDIO - DAY

Rain taps the skylight. TESS, clay to the elbows, lifts a finished bowl off the wheel and turns it in the light.

TESS
(to herself)
That's the one.

She sets it on a shelf crowded with a dozen almost identical bowls, and laughs.

EXT. STREET OUTSIDE THE STUDIO - DAY

Tess runs through the rain to her car, the bowl wrapped in a towel against her chest.

TESS
Don't you dare break.
`
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const src = (o) => (o?.path ? fileUrl(o.path) : media(o?.url))
const first = (x) => String(x || '').split(/\s+/)[0].toLowerCase()
// a name in capitals, as a script's cue writes it, the way people read it: "MR. WHISKERS" -> "Mr. Whiskers"
const nice = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : n)
const ratio = (aspect) => aspect.replace(':', ' / ')
// "Show me everything" (Matthew, 2026-11-30): every question of a step on one page, as before. Off (the default), the
// first pass asks one question per screen. Remembered on this PC.
const EVERY_KEY = 'iv.projects.everything'
function useEverything() {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(EVERY_KEY) === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    const f = (e) => setOn(!!e.detail)
    window.addEventListener('iv:everything', f)
    return () => window.removeEventListener('iv:everything', f)
  }, [])
  const set = (x) => {
    setOn(x)
    try {
      localStorage.setItem(EVERY_KEY, x ? '1' : '0')
    } catch {}
    window.dispatchEvent(new CustomEvent('iv:everything', { detail: x }))
  }
  return [on, set]
}
// One question at a time: parts [{ key, node, ready }] (ready false keeps Next off). Back and Next walk them; the last
// Next is done(). With everything on, all of them at once with the step's usual foot.
function Asked({ parts, back, done, doneLabel, everything, hint }) {
  const [i, setI] = useState(0)
  const [dir, setDir] = useState(1)
  const shown = parts.filter(Boolean)
  if (everything)
    return (
      <>
        {shown.map((p) => (
          <div key={p.key} className="wiz-ask-all">
            {p.icon && (
              <span className="wiz-ask-icon small">
                <WizIcon name={p.icon} size={20} />
              </span>
            )}
            {p.node}
          </div>
        ))}
        <Foot back={back} next={done} label={doneLabel} disabled={shown.some((p) => p.ready === false)} hint={hint} />
      </>
    )
  const at = Math.min(i, shown.length - 1)
  const p = shown[at]
  const last = at === shown.length - 1
  const goTo = (n) => (setDir(n > at ? 1 : -1), setI(n))
  return (
    <>
      <div className="wiz-ask-progress" role="progressbar" aria-valuemin={1} aria-valuemax={shown.length} aria-valuenow={at + 1} aria-label="Questions">
        <span style={{ width: `${((at + 1) / shown.length) * 100}%` }} />
      </div>
      <div key={p.key} className={`wiz-ask ${dir > 0 ? 'fwd' : 'back'}`}>
        {p.icon && (
          <span className="wiz-ask-icon">
            <WizIcon name={p.icon} size={28} />
          </span>
        )}
        {p.node}
      </div>
      <div className="wiz-foot wiz-ask-foot">
        <button className="btn" disabled={!at && !back} onClick={() => (at ? goTo(at - 1) : back?.())}>
          ‹ Back
        </button>
        <span className="shot-dots" role="img" aria-label={`Question ${at + 1} of ${shown.length}`}>
          {shown.map((x, k) => (
            <span key={x.key} className={k === at ? 'on' : ''} />
          ))}
        </span>
        <button className="btn btn-primary wiz-next" disabled={p.ready === false} onClick={() => (last ? done() : goTo(at + 1))}>
          {last ? doneLabel : 'Next'} ›
        </button>
      </div>
    </>
  )
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
// A shot whose takes wait for a pick, on a free model: Finish the picked takes tonight can line it up in Finals
const pickable = (sh) => sh.state?.status === 'pick' && !PAID.includes(sh.state?.engine)
// What Finish the picked takes tonight did, in a line: { added, already, skipped, finals } from productions:finishTonight
function tonightWords(r) {
  if (!r) return null
  const when = r.finals?.on ? `They run tonight at ${clockWords(r.finals.at)}, after any drafts.` : 'Set a time or press Start now in the renders tray.'
  const first = r.skipped?.[0]
  return [
    r.added ? `${plural(r.added, 'take')} added to Finals. ${when}` : r.already ? '' : 'Nothing was added to Finals.',
    r.already ? `${plural(r.already, 'shot')} ${r.already === 1 ? 'was' : 'were'} in Finals already.` : '',
    first ? `Left out: ${first.label} (${first.why.replace(/.$/, '')})${r.skipped.length > 1 ? ` and ${r.skipped.length - 1} more` : ''}.` : ''
  ]
    .filter(Boolean)
    .join(' ')
}
// about how long a hunt takes on a 4090: ~14 s of GPU per second of preview
const estimate = (shots, previews) => Math.max(1, Math.round(shots.reduce((n, s) => n + s.seconds, 0) * previews * 14 / 60))

// faces for characters: their own picture, or the ready-made catalogue's
function useFaces() {
  const [ready, setReady] = useState([])
  useEffect(() => {
    window.ivstudio.characters.catalog().then(setReady, () => {})
  }, [])
  return (ch) => ch && (ch.picture || ready.find((r) => r.id === ch.id)?.picture)
}

// ---------- the list ----------
// Where a film is: the wizard's steps, gathered into four stages for the filter.
const STAGES = [
  ['writing', 'Writing', ['idea', 'story']],
  ['planning', 'Planning', ['cast', 'board']],
  ['filming', 'Filming', ['film']],
  ['done', 'Watching', ['watch']]
]
const SORT_FILMS = [
  ['new', 'Newest'],
  ['old', 'Oldest'],
  ['name', 'Name'],
  ['shots', 'Most shots']
]

// "What are you making?" (wizard plan W1): three cards. A short film opens the film wizard; a music video opens the music
// video page and a commercial starts from your website (Website sizzle) until they move into this wizard (W2, W3).
const KINDS = [
  { id: 'film', name: 'Short film', sub: 'An idea or a script, scene by scene.', icon: 'film' },
  { id: 'ad', name: 'Commercial', sub: 'Your product, your message, a call to action.', icon: 'ad' },
  { id: 'mv', name: 'Music video', sub: 'A song, cut into scenes on the beat.', icon: 'music', action: 'Pick a song' },
  { id: 'open', name: 'Empty project', sub: 'A folder for any idea. Add files now, pick a kind later.', icon: 'folder', action: 'Make it' }
]
// Every kind of project in one list (Projects redesign, 2026-12-20): what each is called on its card, its chip, and
// how far along it is as a share of its steps (a bar on the card).
const KIND_LABEL = { short: 'Short film', ad: 'Commercial', mv: 'Music video', site: 'Website promo', open: 'Open project' }
const KIND_CHIPS = [
  ['short', 'Films'],
  ['ad', 'Commercials'],
  ['mv', 'Music videos'],
  ['site', 'Promos'],
  ['open', 'Open']
]
const progressOf = (p) => (p.kind === 'open' ? 0 : p.kind === 'mv' ? (p.final || p.editId ? 1 : p.seconds ? 0.5 : 0.15) : p.kind === 'site' ? (p.final ? 1 : p.scenes ? 0.6 : 0.2) : (STEPS.findIndex(([id]) => id === (p.step || 'idea')) + 1) / STEPS.length)
function NewProject({ busy, onFilm, onAd, onOpen, go, onClose }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const pick = (k) => (k.id === 'film' ? onFilm() : k.id === 'ad' ? onAd() : k.id === 'open' ? onOpen() : (onClose(), go('musicvideo'), setTimeout(() => window.dispatchEvent(new CustomEvent('iv:mv-guide')), 250)))
  return (
    <div className="modal-backdrop shot-pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shot-pop proj-new" role="dialog" aria-modal="true" aria-label="What are you making?">
        <div className="shot-pop-head">
          <h2 className="wiz-q">What are you making?</h2>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="proj-kinds">
          {KINDS.map((k, n) => (
            <button key={k.id} type="button" className={`proj-kind proj-kind-${k.id}`} style={{ '--n': n }} disabled={busy && k.id !== 'mv'} onClick={() => pick(k)}>
              <span className="proj-kind-icon" aria-hidden="true">
                <WizIcon name={k.icon} size={26} />
              </span>
              <span className="proj-kind-name">{k.name}</span>
              <span className="small proj-kind-sub">{k.sub}</span>
              {k.soon && <span className="small dim proj-kind-soon">{k.soon}</span>}
              <span className="mono small proj-kind-go">{k.action || 'Start'} ›</span>
            </button>
          ))}
        </div>
        <p className="small proj-kinds-more">
          <span className="dim">Have a website?</span>{' '}
          <button className="link-btn mono small" onClick={() => (onClose(), go('sizzle'))}>
            Make a promo from it ›
          </button>
        </p>
      </div>
    </div>
  )
}

// Start something: each kind of project, plus a promo from a website, as the page kit's cards. Under them every project
// in one list, newest first (1.3 polish: the old Start new and Continue rows showed the same projects twice). A cover is
// picked by itself (a sketch, else the look book), and Change the cover on a project's menu picks another.
const POSTERS = [
  { id: 'film', name: 'Short film', input: 'An idea or a script', output: 'A film, scene by scene', art: posterFilm },
  { id: 'ad', name: 'Commercial', input: 'Your product and message', output: 'An ad with a call to action', art: posterAd },
  { id: 'mv', name: 'Music video', input: 'A song', output: 'Scenes cut on the beat', art: posterMv },
  { id: 'site', name: 'From your website', input: 'Your site’s address', output: 'A promo film', art: posterSite },
  { id: 'open', name: 'Empty project', input: 'Any files you have', output: 'A folder to build in', art: posterOpen }
]
const POSTER_ART = { film: posterFilm, ad: posterAd, mv: posterMv, site: posterSite }
// Save as one file (src/service/projectfile.js): what goes in, about how big it is, and the two ticks. A film can
// carry real people's faces and voices, so the dialog says so, and voices go in only when ticked.
const fileSize = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
function SaveFileDialog({ film, notify, onClose }) {
  const [opts, setOpts] = useState({ previews: false, voices: false })
  const [est, setEst] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    setEst(null)
    window.ivstudio.projectFile.estimate(film.id, opts).then(
      (e) => live && setEst(e),
      (err) => live && (notify(err.message), onClose())
    )
    return () => (live = false)
  }, [opts.previews, opts.voices])
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [busy])
  async function save() {
    setBusy(true)
    try {
      const r = await window.ivstudio.projectFile.save(film.id, opts)
      if (!r) return setBusy(false)
      notify(`Saved as one file: ${r.file}`, 'info')
      onClose()
    } catch (err) {
      notify(err.message)
      setBusy(false)
    }
  }
  const c = est?.contents
  return (
    <div className="modal-backdrop shot-pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="shot-pop proj-file" role="dialog" aria-modal="true" aria-label="Save as one file">
        <div className="shot-pop-head">
          <h2 className="wiz-q">Save “{film.name}” as one file</h2>
          <button className="lora-chip-x" aria-label="Close" disabled={busy} onClick={onClose}>
            ×
          </button>
        </div>
        <p className="small dim">Back up this film in one .ivproject file, or open it on your other PC. LoRAs and models aren’t packed: the file lists them, and IV Studio says which ones are missing when you open it.</p>
        {!est ? (
          <Loading label="Adding it up" />
        ) : (
          <>
            <p className="mono proj-file-size">
              About {est.size} · {plural(est.files.length, 'file')}
            </p>
            <p className="small">
              {[plural(c.scenes, 'scene'), plural(c.shots, 'shot'), c.renders ? plural(c.renders, 'final') : 'no finals yet', c.characters && plural(c.characters, 'character'), c.edit && 'the edit', c.voices && plural(c.voices, 'voice')].filter(Boolean).join(' · ')}
            </p>
            {est.files.length > 0 && (
              <ul className="proj-file-list small">
                {est.files.map((f) => (
                  <li key={f.name}>
                    <span>{f.what}</span>
                    <span className="dim mono">{fileSize(f.bytes)}</span>
                  </li>
                ))}
              </ul>
            )}
            {est.notes.length > 0 && (
              <ul className="proj-file-notes small dim">
                {est.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </>
        )}
        <label className="proj-file-tick small">
          <input type="checkbox" checked={opts.previews} disabled={busy} onChange={(e) => setOpts({ ...opts, previews: e.target.checked })} />
          Add the takes too (each shot’s newest previews; bigger)
        </label>
        <label className="proj-file-tick small">
          <input type="checkbox" checked={opts.voices} disabled={busy} onChange={(e) => setOpts({ ...opts, voices: e.target.checked })} />
          Add voices and spoken lines
        </label>
        {opts.voices && <p className="small proj-file-warn">A voice is someone’s own. Only add it if it’s yours, made up, or they agreed to it.</p>}
        <p className="small dim">This file can carry real people’s faces{opts.voices ? ' and voices' : ''}. Only give it to people who should have them.</p>
        <div className="modal-foot">
          <span className="spacer" />
          <button className="btn btn-small" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-small btn-primary" disabled={busy || !est} onClick={save}>
            {busy ? 'Saving…' : 'Save…'}
          </button>
        </div>
      </div>
    </div>
  )
}

// What opening a project file says: what came in, anything renamed, and the LoRAs this PC is missing.
function openedWords(r) {
  const miss = r.missing ? [...r.missing.loras.map((l) => l.name), ...r.missing.refmods] : null
  return [
    `${plural(r.shots, 'shot')}, ${plural(r.files, 'file')}${r.characters.length ? `, ${plural(r.characters.length, 'character')}` : ''}${r.voices ? `, ${plural(r.voices, 'voice')}` : ''}.`,
    ...r.notes,
    miss === null ? (r.needs.loras.length || r.needs.refmods.length ? 'ComfyUI didn’t answer, so IV Studio couldn’t check which LoRAs this PC has.' : '') : miss.length ? `This PC is missing: ${miss.join(', ')}. Get LoRAs from the LoRAs page; Setup gets the models.` : r.needs.loras.length ? 'This PC has every LoRA it uses.' : ''
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function ProjectsList({ notify, openProject, openSizzle, go }) {
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [q, setQ] = useState('')
  const agent = useAgentName()
  const [kind, setKind] = useState('all')
  const [period, setPeriod] = useState('any')
  const [shape, setShape] = useState('all')
  const [sort, setSort] = useState('new')
  const [saving, setSaving] = useState(null) // the film being saved as one file
  const [covering, setCovering] = useState(null) // the project whose cover is being picked
  // films and commercials, and the music videos, which open their own builder (wizard plan B1)
  // and the website promos (Sizzle), which open on their own page too: every kind in one list
  const load = () =>
    Promise.all([P().list(), window.ivstudio.musicVideos.list().catch(() => []), window.ivstudio.sizzle.list().catch(() => [])]).then(
      ([films, mvs, sites]) => setItems([...films, ...mvs.map((m) => ({ ...m, kind: 'mv', logline: m.idea })), ...sites.map((s) => ({ id: s.id, kind: 'site', name: s.name, logline: s.url, url: s.url, cover: s.cover, scenes: s.scenes, final: s.final, aspect: '16:9', updatedAt: s.updatedAt }))].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))),
      (err) => (notify(err.message), setItems([]))
    )
  // a music video opens in its own builder (Workflows → Music video), on that video
  const openMv = (id) => (go('musicvideo'), setTimeout(() => window.dispatchEvent(new CustomEvent('iv:open-item', { detail: { page: 'musicvideo', id } })), 250))
  const openAny = (p) => (p.kind === 'mv' ? openMv(p.id) : p.kind === 'site' ? openSizzle(p.id) : openProject(p.id))
  useEffect(() => {
    load()
  }, [])
  async function create(kind = 'short') {
    setBusy(true)
    try {
      const p = await P().create(kind === 'ad' ? { kind: 'ad' } : kind === 'open' ? { kind: 'open', aspect: '16:9', targetSeconds: 60 } : { name: 'Untitled film', aspect: '16:9', targetSeconds: 60 })
      openProject(p.id)
    } catch (err) {
      notify(err.message)
      setBusy(false)
    }
  }
  // Open a project file: always a new film (projectfile.js), then where to go
  async function openFile() {
    try {
      const r = await window.ivstudio.projectFile.open()
      if (!r) return
      load()
      if (await ask({ kicker: 'Project file', title: `Opened “${r.name}”`, message: openedWords(r), confirm: 'Open it', cancel: 'Stay here' })) openProject(r.filmId)
    } catch (err) {
      notify(err.message)
    }
  }
  async function remove(p) {
    if (!(await ask({ title: `Delete "${p.name}"?`, message: 'The project goes. Its shots stay in Shots and the Library, and its edit stays in Edit.', confirm: 'Delete it' }))) return
    await (p.kind === 'mv' ? window.ivstudio.musicVideos.remove(p.id) : p.kind === 'site' ? window.ivstudio.sizzle.delete(p.id) : P().delete(p.id)).catch((err) => notify(err.message))
    load()
  }
  const startNew = (k) => (k === 'film' ? create() : k === 'ad' ? create('ad') : k === 'open' ? create('open') : k === 'site' ? go('sizzle') : (go('musicvideo'), setTimeout(() => window.dispatchEvent(new CustomEvent('iv:mv-guide')), 250)))
  const label = Object.fromEntries(STEPS)
  const all = items || []
  const now = Date.now()
  const tests = {
    kind: (p) => kind === 'all' || (p.kind || 'short') === kind,
    period: (p) => inWhen(period, p.updatedAt, now),
    shape: (p) => shape === 'all' || p.aspect === shape,
    q: (p) => !q.trim() || `${p.name} ${p.logline || ''}`.toLowerCase().includes(q.trim().toLowerCase())
  }
  const passing = (except) => all.filter((p) => Object.entries(tests).every(([k, t]) => k === except || t(p)))
  const count = (except, fn) => passing(except).filter(fn).length
  let shown = passing()
  if (sort === 'old') shown = [...shown].reverse()
  if (sort === 'name') shown = [...shown].sort((x, y) => x.name.localeCompare(y.name))
  if (sort === 'shots') shown = [...shown].sort((x, y) => (y.shots || 0) - (x.shots || 0))
  const groups = sort === 'new' || sort === 'old' ? groupBy(shown, (p) => dayGroup(p.updatedAt, now)) : [[sort === 'name' ? 'A to Z' : 'Most shots first', shown]]
  const [limit, more] = useMore(shown.length, 24, `${q}|${kind}|${period}|${shape}|${sort}`)
  const shapes = [...new Set(all.map((p) => p.aspect).filter(Boolean))]

  return (
    <div className="projects shelf-page">
      <Stage compact effect="spotlight" art="projects" title="Projects" kicker="Everything you're making">
        <QuickBar search label="Search projects" placeholder="Search your projects" value={q} onChange={setQ} results=".shelf-tools" found={shown.length} noun="project" alt={{ label: '+ New', onClick: () => setChoosing(true), disabled: busy }} />
      </Stage>
      {choosing && <NewProject busy={busy} onFilm={() => (setChoosing(false), create())} onAd={() => (setChoosing(false), create('ad'))} onOpen={() => (setChoosing(false), create('open'))} go={go} onClose={() => setChoosing(false)} />}
      <Group id="projects-start" title="Start something" className="proj-start" more={['Open a project file', openFile]}>
        <div className="wf-cards look-posters look-five">
          {POSTERS.map((k) => (
            <FlowCard key={k.id} id={`proj-${k.id}`} art={k.art} name={k.name} input={k.input} output={k.output} runs="mixed" runsLabel="Free, or paid online" onOpen={() => !busy && startNew(k.id)} />
          ))}
        </div>
        {agent && (
          <button className="btn proj-ask" onClick={() => askAgent({ text: 'Let’s make a short film together, one step at a time. It’s about ' })} title={`${agent} walks it through script, cast, storyboard, shots and rough cut, and stops for your OK at each step`}>
            Make a film with {agent}
          </button>
        )}
      </Group>
      <Group id="projects-yours" title="Your projects" count={items ? all.length : null} className="proj-yours">
      <div className="shelf-tools pk-tools">
        <StartChips
          label="Show"
          value={kind}
          onChange={setKind}
          chips={[['all', 'Everything', count('kind', () => true)], ...KIND_CHIPS.map(([id, name]) => [id, name, count('kind', (p) => (p.kind || 'short') === id)])].filter(([id, , n]) => id === 'all' || n > 0 || kind === id)}
        />
        {all.length > 0 && (
          <div className="pk-bar">
            <FiltersButton id="projects" shown={shown.length} total={all.length} onClear={() => (setPeriod('any'), setShape('all'))} active={[period !== 'any' && WHEN.find(([w]) => w === period)[1], shape !== 'all' && shape].filter(Boolean)}>
              <Chips label="When" value={period} onChange={setPeriod} options={WHEN.map(([id, name]) => [id, name, id === 'any' ? undefined : count('period', (p) => inWhen(id, p.updatedAt, now))])} />
              {shapes.length > 1 && <Chips label="Shape" value={shape} onChange={setShape} options={[['all', 'Any'], ...shapes.map((x) => [x, x, count('shape', (p) => p.aspect === x)])]} />}
            </FiltersButton>
            <label className="pk-sort">
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
                {SORT_FILMS.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
      {items === null && <Loading label="Loading your projects" />}
      {items?.length === 0 && (
        <div className="shelf-blank">
          <p>Nothing here yet. Start from an idea, a script, a song or your website.</p>
          <button className="btn btn-primary" disabled={busy} onClick={() => setChoosing(true)}>
            Start something
          </button>
        </div>
      )}
      {items?.length > 0 && shown.length === 0 && <p className="dim">No projects match.</p>}
      <Groups
        groups={groups}
        limit={limit}
        render={(p) => (
          <div key={p.id} className="proj-card" role="button" tabIndex={0} onClick={() => openAny(p)} onKeyDown={(e) => e.key === 'Enter' && openAny(p)}>
            <div className="proj-card-cover">
              {p.cover ? <img src={fileUrl(p.cover)} alt="" loading="lazy" /> : POSTER_ART[p.kind === 'short' || !p.kind ? 'film' : p.kind] ? <img className="proj-card-stock" src={POSTER_ART[p.kind === 'short' || !p.kind ? 'film' : p.kind]} alt="" loading="lazy" /> : ['mv', 'open', 'site'].includes(p.kind) ? <span className="proj-card-icon"><WizIcon name={p.kind === 'mv' ? 'music' : p.kind === 'site' ? 'screen' : 'folder'} size={34} /></span> : <span className="mono small dim">{p.aspect}</span>}
              <span className={`proj-card-kind mono proj-kind-${p.kind || 'short'}`}>
                <i className={`proj-dot proj-dot-${p.kind || 'short'}`} aria-hidden="true" />
                {KIND_LABEL[p.kind || 'short']}
              </span>
            </div>
            <span className="proj-card-name">{p.name}</span>
            {p.logline && <span className="small dim proj-card-logline">{p.logline}</span>}
            <span className="proj-card-bar" aria-hidden="true">
              <i style={{ width: `${Math.round(progressOf(p) * 100)}%` }} />
            </span>
            <span className="proj-card-foot mono small">
              <span className="proj-step-pill">{p.kind === 'mv' ? `♪ ${clock(p.seconds || 0)}` : p.kind === 'site' ? (p.final ? 'Film ready' : p.scenes ? plural(p.scenes, 'scene') : 'Reading the site') : p.kind === 'open' ? 'Open' : `${STEPS.findIndex(([id]) => id === p.step) + 1} · ${label[p.step] || 'Idea'}`}</span>
              <span className="dim">{p.kind === 'site' ? '' : p.kind === 'mv' ? (p.scenes ? plural(p.scenes, 'scene') : 'just started') : p.files ? plural(p.files, 'file') : p.shots ? plural(p.shots, 'shot') : ''}</span>
              <span className="proj-card-more" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <MoreMenu
                  label={`More for ${p.name}`}
                  items={[
                    p.kind !== 'site' && { label: 'Change the cover', onClick: () => setCovering(p) },
                    p.kind !== 'mv' && p.kind !== 'site' && { label: 'Save as one file', onClick: () => setSaving(p) },
                    { label: 'Delete', danger: true, onClick: () => remove(p) }
                  ]}
                />
              </span>
            </span>
          </div>
        )}
      />
      {more}
      </Group>
      {covering && (
        <CoverPicker
          name={covering.name}
          picked={covering.coverPicked}
          current={covering.cover}
          load={() => (covering.kind === 'mv' ? Promise.resolve([]) : P().coverChoices(covering.id))}
          save={(file) => (covering.kind === 'mv' ? window.ivstudio.musicVideos.save(covering.id, { cover: file }) : P().setCover(covering.id, file))}
          empty={covering.kind === 'mv' ? 'Pick a picture from this PC.' : 'Nothing filmed or drawn yet: pick a picture from this PC, or film a shot first.'}
          notify={notify}
          onSaved={load}
          onClose={() => setCovering(null)}
        />
      )}
      {saving && <SaveFileDialog film={saving} notify={notify} onClose={() => setSaving(null)} />}
    </div>
  )
}

// ---------- one film ----------
export function ProjectPage({ productionId, notify, go, openShot, openEdit, characters, filmShotToCreate }) {
  const [v, setV] = useState(null)
  const top = useRef(null)
  const timer = useRef(null)
  const [everything, setEverything] = useEverything()
  // a finished Idea or Cast step, reopened from its tab as a pop-up of its questions (wizard plan W1)
  const [reopen, setReopen] = useState(null)
  const [saving, setSaving] = useState(false) // Save as one file
  // Steps (the kind's own wizard) or Files (the project's own pictures, clips and sounds, ProjectFiles.jsx)
  const [tab, setTab] = useState('steps')
  const load = () => P().get(productionId).then(setV, (err) => notify(err.message))
  useEffect(() => {
    load()
    const off = P().onChanged((u) => u.id === productionId && load())
    return () => (off(), clearTimeout(timer.current))
  }, [productionId])
  // while anything is being written, planned, sketched or filmed, look again every few seconds
  useEffect(() => {
    clearTimeout(timer.current)
    if (v && (v.writing || v.filming || v.editing || v.director?.on || v.looking || v.reviewing?.length || v.breakdown?.state === 'running' || v.totals.rendering > 0 || v.totals.sketching > 0)) timer.current = setTimeout(load, 4000)
  }, [v])
  if (!v) return null
  if (v.kind === 'open') return <OpenProject v={v} setV={setV} notify={notify} go={go} load={load} saving={saving} setSaving={setSaving} />
  const act = async (fn, ok) => {
    try {
      const r = await fn()
      const said = typeof ok === 'function' ? ok(r) : ok
      if (said) notify(said, 'info')
      await load()
      return r
    } catch (err) {
      notify(err.message)
    }
  }
  const setStep = (step) => {
    setV((cur) => ({ ...cur, step })) // from the newest film: a save just before (Story's Next) has reloaded it
    P().update(v.id, { step }).catch(() => {})
    top.current?.scrollIntoView({ block: 'start' })
  }
  const at = STEPS.findIndex(([id]) => id === v.step)
  const ctx = { v, setV, act, load, notify, go, openShot, openEdit, characters, setStep, filmShotToCreate, everything }
  const t = v.totals
  const filmed = t.finished + t.pick
  // each tab says what was chosen there
  const status = {
    idea: v.logline ? `${clock(v.targetSeconds)} · ${v.kind === 'ad' ? PLATFORMS[adBrief(v.ad).platform].short : FORMATS.find(([a]) => a === v.aspect)?.[1] || v.aspect}` : '',
    story: v.scenes.length ? plural(v.scenes.length, 'scene') : '',
    cast: v.cast.length || v.locations.length ? [v.cast.length && `${v.cast.length} cast`, v.locations.length && plural(v.locations.length, 'place')].filter(Boolean).join(' · ') : '',
    board: t.shots ? plural(t.shots, 'panel') : '',
    film: t.shots && filmed ? `${filmed} of ${t.shots}` : '',
    watch: v.editId ? 'cut' : ''
  }
  return (
    <div className="project" ref={top}>
      <Hero art="projects" help="project" back={{ label: 'All projects', onClick: () => go('projects') }} kicker={`${v.kind === 'ad' ? `Commercial · ${PLATFORMS[adBrief(v.ad).platform].name}` : 'Short film'} · ${v.aspect} · ${t.shots ? `${clock(t.seconds)} planned · ` : ''}${clock(v.targetSeconds)} goal`}>
        <input className="shot-name hero-title-input" value={v.name} aria-label="Film title" onChange={(e) => setV({ ...v, name: e.target.value })} onBlur={(e) => act(() => P().update(v.id, { name: e.target.value.trim() || 'Untitled film' }))} />
      </Hero>
      <div className="proj-tabs" role="tablist" aria-label="Project">
        <button role="tab" aria-selected={tab === 'steps'} className={`proj-tab ${tab === 'steps' ? 'on' : ''}`} onClick={() => setTab('steps')}>
          Steps <span className="proj-tab-n mono">{at + 1} of {STEPS.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'files'} className={`proj-tab ${tab === 'files' ? 'on' : ''}`} onClick={() => setTab('files')}>
          Files <span className="proj-tab-n mono">{(v.files || []).length}</span>
        </button>
      </div>
      {tab === 'files' && <ProjectFiles v={v} notify={notify} onChanged={load} />}
      {tab === 'steps' && (
        <>
      <nav className="wiz-steps" aria-label="Steps">
        {STEPS.map(([id, label], i) => (
          <button key={id} className={`wiz-step-btn ${i === at ? 'on' : i < at ? 'done' : ''}`} aria-current={i === at ? 'step' : undefined} title={!everything && i < at && REOPEN[id] ? `Change ${label.toLowerCase()} without leaving this step` : undefined} onClick={() => (!everything && i < at && REOPEN[id] ? setReopen(id) : setStep(id))}>
            <span className="wiz-step-n" aria-label={i < at ? 'done' : `step ${i + 1}`}>
              <WizIcon name={i < at ? 'check' : STEP_ICONS[id]} size={16} />
            </span>
            <span className="wiz-step-text">
              <span className="wiz-step-label">{label}</span>
              <span className="wiz-step-status mono">{status[id] || ' '}</span>
            </span>
          </button>
        ))}
      </nav>
      <p className="wiz-step-now">
        <span aria-hidden="true">
          Step {at + 1} of {STEPS.length} · {STEPS[at]?.[1]}
        </span>
        <select className="wiz-step-pick" value={v.step} onChange={(e) => setStep(e.target.value)} aria-label="Go to a step">
          {STEPS.map(([id, label], i) => (
            <option key={id} value={id}>
              {i + 1} · {label}
            </option>
          ))}
        </select>
      </p>
      <div className="wiz-mode proj-mode-row">
        <button type="button" role="switch" aria-checked={everything} className={`wiz-switch small ${everything ? 'on' : ''}`} onClick={() => setEverything(!everything)} title="Every question of a step on one page, instead of one at a time">
          <span className="wiz-switch-knob" aria-hidden="true" />
          Show me everything
        </button>
        <button type="button" className="link-btn mono small" title="Back up this film in one file, or open it on another PC" onClick={() => setSaving(true)}>
          Save as one file
        </button>
      </div>
      {v.step === 'idea' && (v.kind === 'ad' ? <AdIdea key={`ad${everything}${v.ad?.site?.capturedAt || ''}`} {...ctx} /> : <Idea key={`idea${everything}`} {...ctx} />)}
      {v.step === 'story' && <Story {...ctx} />}
      {v.step === 'cast' && <Cast key={`cast${everything}`} {...ctx} />}
      {v.step === 'board' && <Board {...ctx} mode="board" />}
      {v.step === 'film' && <Board {...ctx} mode="film" />}
      {v.step === 'watch' && <Watch {...ctx} />}
        </>
      )}
      {reopen && (
        <StepPop title={(v.kind === 'ad' ? REOPEN_AD : REOPEN)[reopen]} onClose={() => setReopen(null)} onWhole={() => (setReopen(null), setStep(reopen))}>
          {reopen === 'idea' ? v.kind === 'ad' ? <AdIdea {...ctx} onDone={() => setReopen(null)} /> : <Idea {...ctx} onDone={() => setReopen(null)} /> : <Cast {...ctx} onDone={() => setReopen(null)} />}
        </StepPop>
      )}
      {saving && <SaveFileDialog film={v} notify={notify} onClose={() => setSaving(false)} />}
    </div>
  )
}

// An empty project (kind 'open'): a name, its files, and a kind to pick when the idea is ready. Picking one keeps
// the files and opens that kind's first step.
function OpenProject({ v, setV, notify, go, load, saving, setSaving }) {
  const pick = async (kind) => {
    try {
      await P().update(v.id, { kind })
      await load()
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <div className="project">
      <Hero art="projects" help="project" back={{ label: 'All projects', onClick: () => go('projects') }} kicker={`Open project · ${plural((v.files || []).length, 'file')}`}>
        <input className="shot-name hero-title-input" value={v.name} aria-label="Project name" onChange={(e) => setV({ ...v, name: e.target.value })} onBlur={(e) => P().update(v.id, { name: e.target.value.trim() || 'Untitled project' }).catch((err) => notify(err.message))} />
      </Hero>
      <div className="proj-open-kind">
        <div>
          <b>When the idea is ready, make it a film or a commercial.</b>
          <div className="small dim">Its files come with it, and the steps start at Idea. Until then it's a folder for pictures, clips and sounds.</div>
        </div>
        <div className="proj-open-kind-btns">
          <button className="btn btn-small" onClick={() => pick('short')}>
            <WizIcon name="film" size={16} /> Make it a short film
          </button>
          <button className="btn btn-small" onClick={() => pick('ad')}>
            <WizIcon name="ad" size={16} /> Make it a commercial
          </button>
          <button type="button" className="link-btn mono small" onClick={() => setSaving(true)}>
            Save as one file
          </button>
        </div>
      </div>
      <ProjectFiles v={v} notify={notify} onChanged={load} />
      {saving && <SaveFileDialog film={v} notify={notify} onClose={() => setSaving(false)} />}
    </div>
  )
}

function Foot({ back, next, label, disabled, hint, busy }) {
  return (
    <div className="wiz-foot">
      {back ? (
        <button className="btn" onClick={back}>
          ‹ Back
        </button>
      ) : (
        <span />
      )}
      <span className="small dim wiz-foot-hint">{hint}</span>
      {next && (
        <button className="btn btn-primary wiz-next" disabled={disabled || busy} onClick={next}>
          {busy ? 'Saving…' : label} ›
        </button>
      )}
    </div>
  )
}

// The steps a finished tab reopens as a pop-up, and its title
const REOPEN = { idea: 'Your idea', cast: 'Cast and places' }
const REOPEN_AD = { idea: 'Your product', cast: 'Cast, places and brand' }
function StepPop({ title, onClose, onWhole, children }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop shot-pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shot-pop step-pop" role="dialog" aria-modal="true" aria-label={title}>
        <div className="shot-pop-head">
          <span className="wiz-scene-n">{title}</span>
          <span className="shot-pop-tools">
            <button className="link-btn mono small" onClick={onWhole}>
              Open the whole step
            </button>
            <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </span>
        </div>
        {children}
      </div>
    </div>
  )
}

// ---------- 1 · Idea ----------
// What it's about, where people watch it, how long: one question per screen on the first pass.
function Idea({ v, act, setStep, everything, onDone }) {
  const [logline, setLogline] = useState(v.logline || '')
  const save = (patch) => act(() => P().update(v.id, patch))
  const next = async () => {
    if (logline !== v.logline) await save({ logline })
    if (onDone) onDone()
    else setStep('story')
  }
  const parts = [
    {
      key: 'about',
      icon: 'idea',
      ready: !!logline.trim(),
      node: (
        <>
          <h2 className="wiz-q">What's your film about?</h2>
          <p className="wiz-help">A sentence or two. You can change it later.</p>
          <textarea className="wiz-big" rows={3} value={logline} autoFocus={!everything} placeholder="For example: a potter who can never stop at one more bowl." onChange={(e) => setLogline(e.target.value)} onBlur={() => logline !== v.logline && save({ logline })} />
          <MicButton />
        </>
      )
    },
    {
      key: 'where',
      icon: 'screen',
      node: (
        <>
          <h2 className="wiz-q">Where will people watch it?</h2>
          <div className="wiz-choices">
            {FORMATS.map(([a, label, sub], n) => (
              <button key={a} className={`wiz-choice ${v.aspect === a ? 'on' : ''}`} style={{ '--n': n }} onClick={() => save({ aspect: a })}>
                {v.aspect === a && (
                  <span className="wiz-choice-check">
                    <WizIcon name="check" size={16} />
                  </span>
                )}
                <span className="wiz-frame-box">
                  <span className={`wiz-frame ${a === '16:9' ? '' : 'tall'}`} style={{ aspectRatio: ratio(a) }} />
                </span>
                <span className="wiz-choice-name">{label}</span>
                <span className="small dim">{sub}</span>
              </button>
            ))}
          </div>
        </>
      )
    },
    {
      key: 'long',
      icon: 'clock',
      node: (
        <>
          <h2 className="wiz-q">How long?</h2>
          <div className="wiz-pills">
            {LENGTHS.map(([sec, l]) => (
              <button key={sec} className={v.targetSeconds === sec ? 'on' : ''} onClick={() => save({ targetSeconds: sec })}>
                {l}
              </button>
            ))}
          </div>
          <p className="wiz-help">About 8 to 12 shots a minute. Short films come out best.</p>
        </>
      )
    }
  ]
  return (
    <section className="wiz-page">
      <Asked parts={parts} done={next} doneLabel={onDone ? 'Done' : 'Next: the story'} everything={everything && !onDone} hint={logline.trim() ? '' : 'Say what it’s about to go on.'} />
    </section>
  )
}

// A commercial's brief, one question per screen (wizard plan W2): what you're selling (with its pictures), what
// people should do after, where it runs, how long. The product's line becomes the idea the writer reads.
function AdIdea({ v, act, setStep, everything, onDone }) {
  const a = adBrief(v.ad)
  const [name, setName] = useState(a.product.name)
  const [what, setWhat] = useState(a.product.what)
  const [words, setWords] = useState(a.cta.words)
  const [link, setLink] = useState(a.cta.link)
  const saveAd = (ad, ok) => act(() => P().update(v.id, { ad }), ok)
  const keepText = () => (name !== a.product.name || what !== a.product.what || words !== a.cta.words || link !== a.cta.link ? saveAd({ product: { name, what }, cta: { words, link } }) : null)
  const addPictures = async () => {
    const files = await window.ivstudio.files.pick('picture')
    const list = (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
    if (list.length) saveAd({ product: { pictures: [...a.product.pictures, ...list.filter((x) => !a.product.pictures.includes(x))].slice(0, 8) } })
  }
  const next = async () => {
    await keepText()
    if (onDone) onDone()
    else setStep('story')
  }
  // "Start from my website": the site's own name, words, pictures, logo and colours fill what's still empty
  const [site, setSite] = useState(a.site?.url || '')
  const [reading, setReading] = useState(false)
  const readSite = async () => {
    if (!site.trim()) return
    setReading(true)
    await act(() => P().fromWebsite(v.id, site.trim()), (q) => `Read ${q?.ad?.site?.url || 'your website'}. Check every word: it’s what the site says.`)
    setReading(false)
  }
  const parts = [
    {
      key: 'product',
      icon: 'tag',
      ready: !!name.trim() && !!what.trim(),
      node: (
        <>
          <h2 className="wiz-q">What are you selling?</h2>
          <div className="ad-site">
            <WizIcon name="screen" size={18} />
            <input value={site} placeholder="Have a website? Paste its address" aria-label="Your website" onChange={(e) => setSite(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && readSite()} />
            <button className="btn btn-small" disabled={!site.trim() || reading} onClick={readSite}>
              {reading ? 'Reading it…' : 'Fill it in from my site'}
            </button>
          </div>
          <input className="wiz-big-line" value={name} autoFocus={!everything} placeholder="Its name, e.g. Kiln Club" aria-label="Product name" onChange={(e) => setName(e.target.value)} onBlur={keepText} />
          <textarea className="wiz-big" rows={2} value={what} placeholder="What it is, in a line: pottery classes for beginners in Leeds" aria-label="What it is" onChange={(e) => setWhat(e.target.value)} onBlur={keepText} />
          <div className="ad-pictures">
            {a.product.pictures.map((f) => (
              <figure key={f} className="ad-picture">
                <img src={fileUrl(f)} alt="" />
                <button className="lora-chip-x" aria-label="Take this picture out" onClick={() => saveAd({ product: { pictures: a.product.pictures.filter((x) => x !== f) } })}>
                  ×
                </button>
              </figure>
            ))}
            {a.product.pictures.length < 8 && (
              <button type="button" className="ad-picture ad-picture-add" onClick={addPictures}>
                <WizIcon name="tag" size={20} />
                <span className="small">Add product photos</span>
              </button>
            )}
          </div>
          <p className="wiz-help">Real photos of the product keep it looking like itself in every shot. Only what you write here is said about it.</p>
        </>
      )
    },
    {
      key: 'cta',
      icon: 'pointer',
      ready: !!words.trim() || !!link.trim(),
      node: (
        <>
          <h2 className="wiz-q">What should people do after?</h2>
          <div className="wiz-pills">
            {Object.entries(CTAS).map(([id, c]) => (
              <button key={id} className={a.cta.action === id ? 'on' : ''} onClick={() => (setWords(c.words || words), saveAd({ cta: { action: id, words: c.words || words } }))}>
                {c.name}
              </button>
            ))}
          </div>
          <div className="ad-cta">
            <input value={words} placeholder="The words, e.g. Book a class at" aria-label="Call to action words" onChange={(e) => setWords(e.target.value)} onBlur={keepText} />
            <input value={link} placeholder="kilnclub.co.uk" aria-label="Link" onChange={(e) => setLink(e.target.value)} onBlur={keepText} />
          </div>
          {(words.trim() || link.trim()) && (
            <p className="ad-cta-preview">
              <span className="dim small">Said and shown at the end:</span> <b>{[words, link].filter((x) => x.trim()).join(' ')}</b>
            </p>
          )}
        </>
      )
    },
    {
      key: 'where',
      icon: 'screen',
      node: (
        <>
          <h2 className="wiz-q">Where will it run?</h2>
          <div className="wiz-choices ad-platforms">
            {Object.entries(PLATFORMS).map(([id, pl], n) => (
              <button key={id} className={`wiz-choice ${a.platform === id ? 'on' : ''}`} style={{ '--n': n }} onClick={() => saveAd({ platform: id })}>
                {a.platform === id && (
                  <span className="wiz-choice-check">
                    <WizIcon name="check" size={16} />
                  </span>
                )}
                <span className="wiz-frame-box">
                  <span className={`wiz-frame ${pl.aspect === '16:9' ? '' : 'tall'}`} style={{ aspectRatio: ratio(pl.aspect) }} />
                </span>
                <span className="wiz-choice-name">{pl.name}</span>
                <span className="small dim">{pl.sub}</span>
              </button>
            ))}
          </div>
        </>
      )
    },
    {
      key: 'long',
      icon: 'clock',
      node: (
        <>
          <h2 className="wiz-q">How long?</h2>
          <div className="wiz-pills">
            {AD_LENGTHS.map((sec) => (
              <button key={sec} className={v.targetSeconds === sec ? 'on' : ''} onClick={() => act(() => P().update(v.id, { targetSeconds: sec }))}>
                {sec} seconds
              </button>
            ))}
          </div>
          <p className="wiz-help">{v.targetSeconds <= 6 ? 'A bumper: one shot and the end card.' : v.targetSeconds <= 15 ? 'Three or four shots and the end card. The usual length for Reels and TikTok.' : 'Room for a small story, then the end card.'}</p>
        </>
      )
    }
  ]
  return (
    <section className="wiz-page">
      <Asked parts={parts} done={next} doneLabel={onDone ? 'Done' : 'Next: the ad'} everything={everything && !onDone} hint={name.trim() && what.trim() ? '' : 'Say what you’re selling to go on.'} />
    </section>
  )
}

// ---------- 2 · Story ----------
function Story({ v, act, notify, setStep }) {
  const [text, setText] = useState(v.script?.text || '')
  const [editing, setEditing] = useState(!!v.script?.text)
  const [saving, setSaving] = useState(false)
  const file = useRef(null)
  useEffect(() => {
    // a script written by the writer (or an agent) replaces what's shown
    if (v.writing) return
    setText(v.script?.text || '')
    if (v.script?.text) setEditing(true)
  }, [v.script?.text, v.writing])
  const dirty = text !== (v.script?.text || '')
  const write = async () => {
    if (!v.logline?.trim()) return notify('Say what the film is about on the Idea step first.')
    if (text.trim() && !(await ask({ title: 'Write a new script?', message: 'The writer starts again from your idea and replaces the script here.', confirm: 'Write a new one' }))) return
    act(() => P().writeScript(v.id), 'Your script is ready. Read it through and change anything you like.')
    setEditing(true)
  }
  const pickFile = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => (setText(String(r.result)), setEditing(true))
    r.readAsText(f)
    e.target.value = ''
  }
  const save = async () => {
    if (!dirty) return v
    setSaving(true)
    const p = await act(() => P().setScript(v.id, text))
    setSaving(false)
    return p
  }
  const next = async () => {
    if (await save()) setStep('cast')
  }
  const lines = v.scenes.reduce((n, s) => n + s.elements.filter((e) => e.type === 'dialogue').length, 0)
  const input = <input ref={file} type="file" accept=".txt,.fountain,.text,.md" hidden onChange={pickFile} />
  const ad = v.kind === 'ad'
  if (v.writing)
    return (
      <section className="wiz-page">
        <div className="wiz-working">
          <span className="wiz-spinner" aria-hidden="true" />
          <h2 className="wiz-q">{ad ? 'Writing your ad…' : 'Writing your script…'}</h2>
          <p className="wiz-help">The writer on this PC turns your idea into scenes and lines. It takes a minute or two.</p>
        </div>
      </section>
    )
  if (!editing)
    return (
      <section className="wiz-page">
        <h2 className="wiz-q">{ad ? 'How do you want to start the ad?' : 'How do you want to start the story?'}</h2>
        <p className="wiz-help">Whichever you pick, you can read and change every word.</p>
        <div className="wiz-choices three">
          <button className="wiz-choice big" onClick={write}>
            <span className="wiz-choice-icon" aria-hidden="true">
              ✦
            </span>
            <span className="wiz-choice-name">Write it for me</span>
            <span className="small dim">{ad ? `Hook, moment, product, payoff, call to action: about ${v.targetSeconds} seconds, using only what you told us.` : `A first draft from your idea, about ${LENGTHS.find(([s]) => s === v.targetSeconds)?.[1] || clock(v.targetSeconds)} long.`}</span>
          </button>
          <button className="wiz-choice big" onClick={() => setEditing(true)}>
            <span className="wiz-choice-icon" aria-hidden="true">
              ✎
            </span>
            <span className="wiz-choice-name">I'll write it</span>
            <span className="small dim">Plain words are fine. No screenplay rules needed.</span>
          </button>
          <button className="wiz-choice big" onClick={() => file.current.click()}>
            <span className="wiz-choice-icon" aria-hidden="true">
              ⇪
            </span>
            <span className="wiz-choice-name">I have a script</span>
            <span className="small dim">Bring in a .txt or .fountain file.</span>
          </button>
        </div>
        {input}
        <Foot back={() => setStep('idea')} />
      </section>
    )
  return (
    <section className="wiz-page">
      {ad && v.script?.claims?.length > 0 && (
        <div className="ad-claims" role="alert">
          <WizIcon name="pointer" size={18} />
          <span className="small">
            The script says things you didn’t tell us: {v.script.claims.map((c) => `“${c.words}” (${c.what})`).join(', ')}. Take them out unless they’re true and you can stand behind them.
          </span>
        </div>
      )}
      {ad && ctaLine(v.ad) && (
        <p className="small dim ad-cta-note">
          Ends on: <b>{ctaLine(v.ad)}</b>
        </p>
      )}
      <div className="wiz-head">
        <h2 className="wiz-q">{ad ? 'Your ad' : 'Your story'}</h2>
        <span className="wiz-tools">
          <ToolWriter tool="films" notify={notify} />
          <button className="link-btn mono small" onClick={write}>
            ✦ Write it for me
          </button>
          <button className="link-btn mono small" onClick={() => file.current.click()}>
            Bring in a file
          </button>
          {!text.trim() && (
            <button className="link-btn mono small" onClick={() => setText(EXAMPLE)}>
              Show me an example
            </button>
          )}
        </span>
      </div>
      {input}
      <div className="wiz-script">
        <textarea className="wiz-paper" rows={20} value={text} spellCheck placeholder={'In the kitchen, at night. Tess stares at the toaster.\n\nTESS\nToast is done.'} onChange={(e) => setText(e.target.value)} onBlur={save} />
        <MicButton />
        <aside className="wiz-tip">
          <p className="mono label">How to write it</p>
          <p className="small">Write what we see and hear, in order.</p>
          <p className="small">
            When someone talks, put their name in capitals on its own line, and what they say on the line under it:
          </p>
          <pre className="wiz-tip-eg">{'TESS\nToast is done.'}</pre>
          <p className="small">
            A new place starts with a line like <code>INT. KITCHEN - NIGHT</code> (inside) or <code>EXT. BEACH - DAY</code> (outside).
          </p>
        </aside>
      </div>
      <Foot back={() => setStep('idea')} next={next} label="Next: cast and places" disabled={!text.trim()} busy={saving} hint={v.scenes.length ? `${plural(v.scenes.length, 'scene')} · ${plural(lines, 'spoken line')}` : ''} />
    </section>
  )
}

// ---------- 3 · Cast and places ----------
function Cast({ v, act, characters, notify, go, setStep, everything, onDone }) {
  const face = useFaces()
  const [picking, setPicking] = useState(false)
  const [look, setLook] = useState(v.look?.notes || '')
  const [cinema, setCinema] = useState(false)
  const slate = useSlate()
  const save = (patch, ok) => act(() => P().update(v.id, patch), ok)
  const saveLook = (patch) => save({ look: { ...v.look, ...patch } })
  // everyone who speaks in the script, plus anyone cast who doesn't
  const speakers = [...new Set(v.scenes.flatMap((s) => s.elements.filter((e) => e.type === 'dialogue').map((e) => e.who)))]
  const roles = [...speakers, ...v.cast.filter((c) => !speakers.some((s) => first(s) === first(c.as))).map((c) => c.as)]
  const playedBy = (role) => v.cast.find((c) => first(c.as) === first(role))
  const madeUp = (role) => v.cast.find((c) => !c.characterId && first(c.as) === first(role))
  // a speaker no character plays gets a face drawn for this film (kept with its description); anyone else is taken out
  // of the film: their cast entry, face and place in every shot go, so no face is drawn for them again (GitHub #116)
  const castRole = (role, characterId) => {
    if (characterId === 'out' || (!characterId && !speakers.includes(role))) return act(() => P().leaveOut(v.id, role), `${role} is out of the film. Their shots' sketches are marked to redraw.`)
    const old = madeUp(role)
    // their outfit stays with the role whoever plays it
    const wears = playedBy(role)?.outfit ? { outfit: playedBy(role).outfit } : {}
    const drawn = { as: role, characterId: null, description: old?.description || '', face: old?.face || null, ...wears }
    save({ cast: [...v.cast.filter((c) => first(c.as) !== first(role)), ...(characterId ? [{ characterId, as: role, ...wears }] : speakers.includes(role) ? [drawn] : [])] })
  }
  // what someone wears in this film: in every sketch and shot of them (the clothes changed from shot to shot, GitHub #37)
  const setOutfit = (role, outfit) => {
    const c = playedBy(role)
    const entry = c ? { ...c, outfit } : { as: role, characterId: null, description: '', face: null, outfit }
    save({ cast: [...v.cast.filter((x) => first(x.as) !== first(role)), entry] }, outfit ? `${role}'s outfit is saved. Their sketches are marked to redraw.` : undefined)
  }
  const outfitStale = v.scenes.flatMap((s) => s.shots).filter((sh) => sh.outfitStale).length
  const setMade = (role, patch) => save({ cast: [...v.cast.filter((c) => first(c.as) !== first(role)), { as: role, characterId: null, description: '', face: null, ...madeUp(role), ...patch }] })
  const [drawing, setDrawing] = useState('')
  const draw = (key, fn, ok) => async () => (setDrawing(key), await act(fn, ok), setDrawing(''))
  // a made-up role's voice (GitHub #121): one of your voices, or a 5 to 15 s sample of them talking
  const [voiceList, setVoiceList] = useState([])
  useEffect(() => {
    window.ivstudio.voices.list().then((x) => setVoiceList(Array.isArray(x) ? x : []), () => {})
  }, [])
  const voiceSample = (role) => async () => {
    const files = await window.ivstudio.files.pick('audio')
    const file = (Array.isArray(files) ? files : [files]).filter(Boolean)[0]
    if (!file) return
    setDrawing(`voice:${role}`)
    await act(() => P().useVoiceSample(v.id, role, file.path || file), (r) => `${role} has a voice sample now (${r.seconds.toFixed(0)} s${r.language ? `, ${r.language}` : ''}). Pick "Voice sample as reference" in the film's settings to film with it.`)
    setDrawing('')
  }
  const extras = characters.filter((c) => !v.cast.some((x) => x.characterId === c.id))
  const pictureFor = async (i) => {
    const files = await window.ivstudio.files.pick('picture')
    const list = (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
    if (list.length) save({ locations: v.locations.map((x, j) => (j === i ? { ...x, pictures: [list[0], ...x.pictures.filter((p) => p !== list[0])] } : x)) })
  }
  const setPlace = (i, patch) => save({ locations: v.locations.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
  // the person's own picture as a made-up role's face, instead of a drawn one
  const facePicture = async (role) => {
    const files = await window.ivstudio.files.pick('picture')
    const file = (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)[0]
    if (file) act(() => P().useFace(v.id, role, file), `${role} has your picture as their face. Their sketches are marked to redraw.`)
  }
  // someone who appears but never speaks (an animal, a passer-by): a made-up role so they can have a face too
  const [extra, setExtra] = useState('')
  const addExtra = () => {
    const name = extra.trim()
    if (!name || roles.some((r) => first(r) === first(name))) return setExtra('')
    save({ cast: [...v.cast, { as: name, characterId: null, description: '', face: null }] }, `${name} is in the cast.`)
    setExtra('')
  }
  const outfitsBar = (note) =>
    roles.length > 0 && (
        <div className="wiz-outfits">
          {note && <span className="small dim">An outfit keeps the same clothes in every sketch and shot. The storyboard writes any that are empty.</span>}
          <button className="btn btn-small" disabled={!!drawing} onClick={draw('outfits', () => P().writeOutfits(v.id, { redo: false }), 'Outfits written from the script.')}>
            {drawing === 'outfits' ? 'Writing…' : 'Write outfits from the script'}
          </button>
          {outfitStale > 0 && (
            <span className="wiz-outfits-stale small">
              {outfitStale === 1 ? 'One shot was' : `${outfitStale} shots were`} written before an outfit changed.{' '}
              <button className="link-btn mono small" disabled={!!drawing} onClick={draw('rewrite', () => P().rewriteOutfitShots(v.id), 'Their prompts are written with the new outfits.')}>
                {drawing === 'rewrite' ? 'Writing…' : 'Write their prompts again'}
              </button>
            </span>
          )}
        </div>
      )
  const preset = LOOKS.find(([, t]) => t === look)
  // on to the storyboard: with no shots yet, planning and sketching start by themselves (wizard plan W1); the board
  // shows them coming in, and says so if the writer couldn't
  const toBoard = async () => {
    const empty = v.scenes.length > 0 && v.scenes.every((sc) => !sc.shots.length) && v.breakdown?.state !== 'running'
    setStep('board')
    if (empty) act(() => P().breakDown(v.id, { sketch: true }), 'Planning your storyboard. Each panel gets a sketch as it’s planned.')
  }
  // who plays each role (and, with everything on, what they wear)
  const roleCards = (withOutfit) => (
    <div className="wiz-cast">
      {roles.map((role) => {
          const c = playedBy(role)
          const ch = characters.find((x) => x.id === c?.characterId)
          const made = ch ? null : madeUp(role)
          const pic = face(ch) || made?.face
          return (
            <div key={role} className={`wiz-role ${ch || made?.face ? 'on' : ''}`}>
              <div className="wiz-role-face">{pic ? <img src={fileUrl(pic)} alt="" /> : <span>{role.slice(0, 1)}</span>}</div>
              <span className="wiz-role-name">{role}</span>
              <select value={c?.characterId || ''} onChange={(e) => castRole(role, e.target.value)} aria-label={`Who plays ${role}`}>
                <option value="">{speakers.includes(role) || made ? 'Made up for this film' : 'Not in it'}</option>
                {made && !speakers.includes(role) && <option value="out">Not in it</option>}
                {characters.map((x) => (
                  <option key={x.id} value={x.id}>
                    Played by {x.name}
                  </option>
                ))}
              </select>
              {ch && !ch.voiceId && <span className="mono small dim">No voice yet: H3 gives them one.</span>}
              {!ch && (speakers.includes(role) || made) && (
                <>
                  <textarea rows={2} key={`d${made?.description || ''}`} defaultValue={made?.description || ''} placeholder="What do they look like? Age, face, hair." aria-label={`What ${role} looks like`} onBlur={(e) => e.target.value !== (made?.description || '') && setMade(role, { description: e.target.value })} />
                  <MicButton />
                  <span className="wiz-role-acts">
                    <button className="link-btn mono small" disabled={!!drawing} onClick={draw(role, () => P().drawFace(v.id, role, { again: !!made?.face }), `${role}'s face is drawn. Their sketches are marked to redraw.`)}>
                      {drawing === role ? 'Drawing…' : made?.face ? 'Draw a new face' : 'Draw their face now'}
                    </button>
                    <button className="link-btn mono small" disabled={!!drawing} onClick={() => facePicture(role)}>
                      Use a picture
                    </button>
                  </span>
                  {!made?.face && drawing !== role && <span className="mono small dim">Or it's drawn when the storyboard is sketched. A picture of just their face works best.</span>}
                  <span className="wiz-role-acts" title="How they sound, without training anything. A voice from your Voices page also says their lines; a sample is used as a voice reference when the film uses voice samples.">
                    <select value={made?.voice?.voiceId || (made?.voice?.sample ? 'sample' : '')} onChange={(e) => e.target.value !== 'sample' && act(() => P().pickVoice(v.id, role, e.target.value || null), e.target.value ? `${role} speaks in that voice now.` : `${role} has no voice: H3 gives them one.`)} aria-label={`${role}'s voice`}>
                      <option value="">Voice: H3 picks one</option>
                      {made?.voice?.sample && <option value="sample">Voice: their sample ({made.voice.name || 'sound file'})</option>}
                      {voiceList.map((x) => (
                        <option key={x.id} value={x.id}>
                          Voice: {x.name}
                        </option>
                      ))}
                    </select>
                    <button className="link-btn mono small" disabled={!!drawing} onClick={voiceSample(role)}>
                      {drawing === `voice:${role}` ? 'Reading it…' : made?.voice?.sample ? 'Use another sample' : '♪ Add a voice sample'}
                    </button>
                  </span>
                </>
              )}
              {withOutfit && (ch || speakers.includes(role) || made) && (
                <label className="wiz-role-outfit">
                  <span className="mono small dim">Wears</span>
                  <textarea rows={2} key={`o${c?.outfit || ''}`} defaultValue={c?.outfit || ''} placeholder="e.g. a green shirt, grey jeans" aria-label={`What ${role} wears`} onBlur={(e) => e.target.value.trim() !== (c?.outfit || '') && setOutfit(role, e.target.value.trim())} />
                </label>
              )}
            </div>
          )
        })}
      </div>
  )
  const wears = roles.filter((role) => {
    const c = playedBy(role)
    return characters.some((x) => x.id === c?.characterId) || speakers.includes(role) || madeUp(role)
  })
  const parts = [
    {
      key: 'who',
      icon: 'cast',
      node: (
        <>
          <h2 className="wiz-q">Who's in it?</h2>
          <p className="wiz-help">
            A character keeps the same face and voice in every shot. Make new ones on the{' '}
            <button className="link-btn" onClick={() => go('characters')}>
              Characters page
            </button>
            .
          </p>
          {!roles.length && <p className="dim small">No one speaks in the script yet. Add anyone who appears below.</p>}
          {everything && outfitsBar(true)}
          {roleCards(everything)}
      <div className="wiz-extras">
        <span className="small dim">Someone who doesn't speak:</span>
        <input className="wiz-extra-name" value={extra} placeholder="A name, e.g. Bramble the dog" aria-label="Someone who doesn't speak" onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addExtra()} />
        <button className="btn btn-small" disabled={!extra.trim()} onClick={addExtra}>
          Add
        </button>
      </div>
      {extras.length > 0 && (
        <div className="wiz-extras">
          <span className="small dim">Add someone else:</span>
          {extras.map((c) => (
            <button key={c.id} className="wiz-extra" onClick={() => save({ cast: [...v.cast, { characterId: c.id, as: c.name.split(' ')[0] }] })}>
              <span className="wiz-extra-face">{face(c) ? <img src={fileUrl(face(c))} alt="" /> : c.name.slice(0, 1)}</span>
              {c.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}
        </>
      )
    },
    !everything &&
      wears.length > 0 && {
        key: 'wear',
        icon: 'wear',
        node: (
          <>
            <h2 className="wiz-q">What do they wear?</h2>
            <p className="wiz-help">The same clothes in every shot. Leave one empty and the storyboard writes it.</p>
            {outfitsBar(false)}
            <div className="wiz-wear">
              {wears.map((role) => {
                const c = playedBy(role)
                const ch = characters.find((x) => x.id === c?.characterId)
                const pic = face(ch) || madeUp(role)?.face
                return (
                  <label key={role} className="wiz-wear-row">
                    <span className="wiz-role-face small-face">{pic ? <img src={fileUrl(pic)} alt="" /> : <span>{role.slice(0, 1)}</span>}</span>
                    <span className="wiz-role-name">{role}</span>
                    <textarea rows={2} key={`o${c?.outfit || ''}`} defaultValue={c?.outfit || ''} placeholder="e.g. a green shirt, grey jeans" aria-label={`What ${role} wears`} onBlur={(e) => e.target.value.trim() !== (c?.outfit || '') && setOutfit(role, e.target.value.trim())} />
                  </label>
                )
              })}
            </div>
          </>
        )
      },
    {
      key: 'where',
      icon: 'place',
      node: (
        <>
          <h2 className="wiz-q">Where does it happen?</h2>
          <p className="wiz-help">Describe each place or add a photo. No photo? One is drawn for you.</p>
      <div className="wiz-places">
        {v.locations.map((l, i) => (
          <div key={l.id} className="wiz-place">
            <button className="wiz-place-pic" style={{ aspectRatio: ratio(v.aspect) }} onClick={() => pictureFor(i)} title={l.pictures[0] ? 'Change the photo' : 'Add a photo'}>
              {l.pictures[0] ? <img src={fileUrl(l.pictures[0])} alt="" /> : <span className="small dim">+ Add a photo</span>}
            </button>
            <input className="wiz-place-name" defaultValue={l.name} aria-label="Place name" onBlur={(e) => e.target.value !== l.name && setPlace(i, { name: e.target.value })} />
            <textarea rows={3} defaultValue={l.description} placeholder="What does it look like? The room, the light, the colours." onBlur={(e) => e.target.value !== l.description && setPlace(i, { description: e.target.value })} />
            <MicButton />
            <span className="wiz-place-foot">
              {l.pictures[0] && (
                <button className="link-btn mono small" onClick={() => setPlace(i, { pictures: [] })}>
                  Remove photo
                </button>
              )}
              <button className="link-btn mono small" onClick={() => save({ locations: v.locations.filter((_, j) => j !== i) })}>
                Remove place
              </button>
            </span>
            {l.pictures[0] && (
              <div className="wiz-angles">
                {(l.angles || [])
                  .filter((a) => ANGLE_NAMES[a.view] && (!a.from || a.from === l.pictures[0]))
                  .map((a) => (
                    <figure key={a.view} title={ANGLE_NAMES[a.view]}>
                      <img src={fileUrl(a.file)} alt="" style={{ aspectRatio: ratio(v.aspect) }} />
                      <figcaption className="mono small dim">{ANGLE_NAMES[a.view]}</figcaption>
                    </figure>
                  ))}
                <button className="link-btn mono small" disabled={!!drawing} title="The same place from a quarter turn, from the side and from further back, so shots from other angles keep the room (about a minute each)" onClick={draw(l.id, () => P().drawAngles(v.id, l.id), 'More angles drawn. Turned and wide shots use them.')}>
                  {drawing === l.id ? 'Drawing the angles…' : (l.angles || []).some((a) => ANGLE_NAMES[a.view] && (!a.from || a.from === l.pictures[0])) ? 'Draw the angles again' : '+ More angles'}
                </button>
              </div>
            )}
          </div>
        ))}
        <button className="wiz-place wiz-place-add" onClick={() => save({ locations: [...v.locations, { name: 'New place', description: '', pictures: [] }] })}>
          + Add a place
        </button>
      </div>
        </>
      )
    },
    {
      key: 'look',
      icon: 'look',
      node: (
        <>
          <h2 className="wiz-q">What should it look like?</h2>
      <div className="wiz-pills">
        {LOOKS.map(([name, notes]) => (
          <button key={name} className={look === notes ? 'on' : ''} onClick={() => (setLook(notes), save({ look: { ...v.look, notes } }))}>
            {name}
          </button>
        ))}
      </div>
      <textarea className="wiz-look" rows={2} value={look} placeholder="Or say it in your own words: 35 mm film, warm lamp light, muted greens." onChange={(e) => setLook(e.target.value)} onBlur={() => look !== (v.look?.notes || '') && save({ look: { ...v.look, notes: look } })} />
      {!preset && look && <p className="mono small dim">Your own look.</p>}
      <div className="lora-tray">
        {(v.look?.loras || []).map((l, i) => (
          <div key={l.name} className="lora-chip">
            <div className="lora-chip-body">
              <span className="lora-chip-name" title={l.name}>
                {l.title || l.name.split(/[\\/]/).pop()}
              </span>
              <div className="lora-chip-strength">
                <input type="range" min={0} max={1.5} step={0.05} defaultValue={l.strength} onMouseUp={(e) => save({ look: { ...v.look, loras: v.look.loras.map((x, j) => (j === i ? { ...x, strength: Number(e.target.value) } : x)) } })} />
                <span className="mono small">{Number(l.strength).toFixed(2)}</span>
              </div>
            </div>
            <button className="lora-chip-x" aria-label="Remove" onClick={() => save({ look: { ...v.look, loras: v.look.loras.filter((_, j) => j !== i) } })}>
              ×
            </button>
          </div>
        ))}
        <button className="lora-add" onClick={() => setPicking(true)}>
          + Style LoRA
        </button>
      </div>
      {picking && <LoraPicker notify={notify} go={go} onClose={() => setPicking(false)} onPick={(l) => (setPicking(false), save({ look: { ...v.look, loras: [...(v.look?.loras || []), { name: l.name, strength: 0.8, title: l.title }] } }))} />}
      <div className="wiz-craft" data-tour="film-cinema">
        <h3 className="wiz-q-small">Cinematography</h3>
        <p className="small dim">Film stock, lenses, light and camera for the whole film. Each goes into every shot's prompt.</p>
        <CinemaChips value={v.look?.setups || []} onChange={(setups) => saveLook({ setups })} onOpen={() => setCinema(true)} label={v.look?.setups?.length ? 'Add more' : 'Choose the cinematography'} />
      </div>
      {cinema && <CinemaPicker value={v.look?.setups || []} onChange={(setups) => saveLook({ setups })} onClose={() => setCinema(false)} />}
      <div className="wiz-craft" data-tour="film-lookbook">
        <h3 className="wiz-q-small">Lookbook</h3>
        <p className="small dim">Name a film, a director or a cinematographer, or describe the look. It becomes look language for every shot, with no names in it.</p>
        <LookbookBox value={v.look?.lookbook || null} onChange={(lookbook) => saveLook({ lookbook })} writer={slate?.writer} />
      </div>

      <details className="wiz-more">
        <summary className="mono small">Props (optional)</summary>
        <p className="small dim">Things that matter to the story, like a car or a ring. Their description and picture go into every shot that names them.</p>
        <div className="wiz-places">
          {v.props.map((x, i) => (
            <div key={x.id} className="wiz-place">
              <input className="wiz-place-name" defaultValue={x.name} onBlur={(e) => e.target.value !== x.name && save({ props: v.props.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
              <textarea rows={2} defaultValue={x.description} placeholder="What it looks like." onBlur={(e) => e.target.value !== x.description && save({ props: v.props.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)) })} />
              <input defaultValue={(x.aliases || []).join(', ')} placeholder="Other names, e.g. bicycle, fiets" aria-label={`Other names for ${x.name}`} title="Other words the script uses for it, so every shot that says them shows this prop" onBlur={(e) => e.target.value !== (x.aliases || []).join(', ') && save({ props: v.props.map((y, j) => (j === i ? { ...y, aliases: e.target.value } : y)) })} />
              <button className="link-btn mono small" onClick={() => save({ props: v.props.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          ))}
          <button className="wiz-place wiz-place-add" onClick={() => save({ props: [...v.props, { name: 'Prop', description: '', pictures: [] }] })}>
            + Add a prop
          </button>
        </div>
      </details>
        </>
      )
    }
  ]
  if (v.kind === 'ad') parts.push({ key: 'brand', icon: 'brand', node: <BrandKit v={v} act={act} /> })
  return (
    <section className="wiz-page">
      <Asked parts={parts} back={onDone ? undefined : () => setStep('story')} done={onDone || toBoard} doneLabel={onDone ? 'Done' : 'Next: the storyboard'} everything={everything && !onDone} />
    </section>
  )
}

// A commercial's brand kit (wizard plan W2; Matthew: only commercials have one, each its own): the logo, two colours
// and a font for the end card. The end card sets them as real text and the real logo, never generated lettering.
const BRAND_FONTS = ['Inter', 'Montserrat', 'Poppins', 'Playfair Display', 'Bebas Neue', 'DM Sans', 'Georgia']
function BrandKit({ v, act }) {
  const b = adBrief(v.ad).brand
  const saveBrand = (brand, ok) => act(() => P().update(v.id, { ad: { brand } }), ok)
  const pickLogo = async () => {
    const files = await window.ivstudio.files.pick('picture')
    const f = (Array.isArray(files) ? files : files ? [files] : []).map((x) => x.path || x)[0]
    if (f) saveBrand({ logo: f }, 'Your logo is saved for the end card.')
  }
  const colors = [b.colors[0] || '#f44859', b.colors[1] || '#f4ecdc']
  const setColor = (i, c) => saveBrand({ colors: colors.map((x, j) => (j === i ? c : x)) })
  const cta = ctaLine(v.ad)
  return (
    <>
      <h2 className="wiz-q">Your brand</h2>
      <p className="wiz-help">For the end card: your logo, your colours and the call to action, set as real text.</p>
      <div className="brand-kit">
        <div className="brand-fields">
          <button type="button" className="ad-brand-logo" onClick={pickLogo}>
            {b.logo ? <img src={fileUrl(b.logo)} alt="Your logo" /> : <span className="small">+ Your logo</span>}
          </button>
          <div className="brand-colors">
            {colors.map((c, i) => (
              <label key={i} className="brand-color">
                <input type="color" value={c} aria-label={i ? 'Second colour' : 'Main colour'} onChange={(e) => setColor(i, e.target.value)} />
                <span className="mono small">{c}</span>
              </label>
            ))}
          </div>
          <label className="brand-font">
            <span className="dim small">Font</span>
            <select value={b.font || 'Inter'} onChange={(e) => saveBrand({ font: e.target.value })} aria-label="Font">
              {BRAND_FONTS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={`brand-card ${v.aspect === '16:9' ? 'wide' : v.aspect === '1:1' ? 'square' : 'tall'}`} style={{ '--c1': colors[0], '--c2': colors[1], fontFamily: `${b.font || 'Inter'}, sans-serif` }} aria-label="The end card, as it will look">
          {b.logo ? <img src={fileUrl(b.logo)} alt="" /> : <span className="brand-card-name">{adBrief(v.ad).product.name || 'Your brand'}</span>}
          {cta && <span className="brand-card-cta">{cta}</span>}
        </div>
      </div>
    </>
  )
}

// ---------- the film's own models and speed (GitHub #34) ----------
// Draw with: the picture model for sketches, places and faces (an editing one keeps faces and the place).
// Speed: Create's presets for the previews and the finish; "Each shot's own" keeps 0.4 MP previews and a 2 MP finish.
// Which paid providers are set up (Settings → Providers), for "Filmed with" and the suggestions: ready(payer).
function useFilmProviders() {
  const account = useAccount()
  const [hfPlan] = useHiggsfieldPlan(true)
  const [hfKey, setHfKey] = useState(null)
  const [falKey, setFalKey] = useState(null)
  useEffect(() => {
    let live = true
    const read = () => window.ivstudio.settings.get().then((st) => live && (setHfKey(!!st?.hasHiggsfieldKey), setFalKey(!!st?.hasFalKey)), () => live && (setHfKey(false), setFalKey(false)))
    read()
    window.addEventListener('iv:providers', read)
    return () => ((live = false), window.removeEventListener('iv:providers', read))
  }, [])
  const ok = { comfy: !!account?.hasKey, plan: !!hfPlan?.signedIn, key: !!hfKey, fal: !!falKey }
  return (payer) => !!ok[payer]
}

// A shot's model on its panel: "H3", "LTX", "Seedance · plan" (filmmodels.js shotVideo)
function ModelBadge({ v, sh }) {
  const m = shotVideo(v, sh)
  const paid = PAID.includes(m.engine)
  const price = paid && m.payer ? aboutPrice(m.engine, m.payer, sh.seconds) : null
  const title = `Filmed with ${NAMES[m.engine]}${paid ? ` on ${PAYERS[m.payer] || 'a provider'}, ${priceWords(price)}` : ', free'}${m.by === 'film' ? ' (the film’s model)' : m.by === 'suggestion' ? ' (suggested)' : ''}`
  return (
    <span className={`wiz-panel-model mono ${paid ? 'paid' : ''} ${m.by === 'film' ? 'film' : ''}`} title={title}>
      {SHORT[m.engine]}
      {paid && m.payer ? ` · ${m.payer === 'plan' ? 'plan' : m.payer === 'comfy' ? 'Comfy' : 'key'}` : ''}
    </span>
  )
}

// The film's mix of models and what its paid shots come to, with "Use suggestions" (film-timeline plan F1). Paid
// suggestions are used only inside this film's spend limits; nothing here films or spends.
function FilmModels({ v, act, ready }) {
  const [held, setHeld] = useState(null)
  const mix = filmMix(v)
  const counts = Object.entries(mix.counts).map(([e, n]) => `${n} ${SHORT[e]}`).join(' · ')
  const cost = costWords(mix.cost)
  async function use() {
    const r = applySuggestions(v, { ready })
    setHeld(r.held)
    if (!r.picks.length) return act(() => Promise.resolve(null), r.held.length ? null : 'Every shot already has its suggested model.')
    await act(() => P().setVideos(v.id, r.picks), (x) => `${plural(r.picks.length - (x?.skipped?.length || 0), 'shot')} now on ${r.picks.length === 1 ? 'its' : 'their'} suggested model.`)
  }
  async function reset() {
    const picks = v.scenes.flatMap((sc) => sc.shots.filter((sh) => sh.video).map((sh) => ({ sceneId: sc.id, shotId: sh.id, video: null })))
    setHeld(null)
    await act(() => P().setVideos(v.id, picks), 'Every shot is on the film’s model again.')
  }
  const any = v.scenes.some((sc) => sc.shots.some((sh) => sh.video))
  // shots whose prompt was written for another model than they're picked for: each model gets its own prompt
  const stale = v.scenes.flatMap((sc) => sc.shots).filter((sh) => String(sh.prompt || '').trim() && (sh.promptFor || 'h3') !== promptTarget(v, sh))
  const [writing, setWriting] = useState(false)
  return (
    <div className="wiz-models">
      <span className="small">
        <span className="dim">Filmed with</span> {counts || 'no shots yet'}
        {cost ? <span className="dim"> · paid shots {cost}</span> : ''}
      </span>
      <button className="btn btn-small" title="Each shot gets the model that suits it: MiniMax H3 unless it clearly needs more. Paid ones only inside this film’s spend limits. Nothing is filmed or spent." onClick={use}>
        ✦ Use suggestions
      </button>
      {any && (
        <button className="link-btn mono small" title="Every shot goes back to the film’s own model" onClick={reset}>
          All on the film’s model
        </button>
      )}
      {stale.length > 0 && (
        <span className="small wiz-models-stale">
          {stale.length === 1 ? 'One prompt is' : `${stale.length} prompts are`} written for another model.{' '}
          <button className="link-btn mono small" disabled={writing} onClick={async () => (setWriting(true), await act(() => P().rewriteOutfitShots(v.id), (r) => (r && r.rewritten < r.of ? `Wrote ${r.rewritten} of ${r.of}. The writer couldn’t do the rest: check Settings → Prompt writer, then try again.` : `${plural(r?.rewritten ?? stale.length, 'prompt')} written for ${r?.rewritten === 1 ? 'its' : 'their'} model.`)), setWriting(false))}>
            {writing ? 'Writing…' : 'Write them for their model'}
          </button>
        </span>
      )}
      {held?.length > 0 && (
        <span className="small wiz-models-held">
          {plural(held.length, 'paid suggestion')} not used: {[...new Set(held.map((h) => h.why))].join(' ')}
        </span>
      )}
    </div>
  )
}

// The crew (agentic co-creating, phase 1): the art department's places, props and outfits, kept the same in every
// shot; the cut's one music track; and the take reviewer, which watches every take as it lands on the person's own
// prompt writer and picks the best one. Nothing here films or spends.
const VERDICT = { usable: ['Usable', 'ok'], usable_with_fixes: ['Usable with fixes', 'warn'], redo: ['Redo', 'bad'] }
// The director (agentic co-creating, phase 3): runs the crew in order from wherever the film stands, and the crew's
// notes: what each did and found, and what the person told them. The person talks to the crew here: the director
// passes a note on to whoever it is for, or the person picks.
const CREW_WHO = { director: 'Director', art: 'Art department', reviewer: 'Take reviewer', editor: 'Editor', you: 'You' }
const DIRECTOR_STAGE = { starting: 'Starting', look: 'Making the look', prompts: 'Writing the prompts', film: 'Filming', review: 'Reviewing the takes', retake: 'Filming a retake', finish: 'Finishing the picks', cut: 'Cutting' }
const TELL_HINT = { director: 'e.g. "make the kiln brick" or "end on her smile"', art: 'e.g. "make her apron rust"', reviewer: 'e.g. "she turns the bowl slowly, she doesn\'t tilt it"', editor: 'e.g. "end on her smile"' }
function DirectorRow({ v, act }) {
  const d = v.director || {}
  const asking = String(d.waiting || '').includes(':needs_ok')
  const status = d.on ? `${DIRECTOR_STAGE[d.stage] || 'Working'}${asking ? ': waiting for your OK in the queue' : '…'}` : d.stage === 'done' ? 'Done: the cut is on Watch' : d.stage === 'stopped' ? 'Stopped' : 'Not started'
  return (
    <div className="crew-row crew-director">
      <div className="crew-role">
        <b>Director</b>
        <span className="small dim">Runs the crew in order, from the look to the cut. Paid shots wait for your OK.</span>
      </div>
      <div className="crew-book">
        <span className={`mono small ${d.on ? 'busy' : 'dim'}`}>{status}</span>
      </div>
      <div className="crew-act">
        {d.on ? (
          <button className="btn btn-small" onClick={() => act(() => P().stopDirecting(v.id), 'The director stopped. Everything made so far stays.')}>
            Stop
          </button>
        ) : (
          <button className="btn btn-small btn-primary" onClick={() => act(() => P().direct(v.id), 'The director is on it. Its notes show under the crew.')} title="Makes the look, writes the prompts, films the free shots on this PC, has every take reviewed, retakes a failed shot once, finishes the picks and cuts it. Paid shots go to the queue and wait for your OK.">
            {d.stage === 'done' || d.stage === 'stopped' ? '▶ Direct it again' : '▶ Direct it'}
          </button>
        )}
      </div>
    </div>
  )
}
function CrewFeed({ v, act }) {
  const [who, setWho] = useState('director')
  const [shot, setShot] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [all, setAll] = useState(false)
  const shots = v.scenes.flatMap((s) => s.shots)
  const feed = v.feed || []
  const shown = all ? feed : feed.slice(-8)
  const when = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const send = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    const r = await act(() => P().ask(v.id, { who, text, shotId: who === 'reviewer' ? shot || shots[0]?.id || null : null }), null)
    if (r) setText('')
    setSending(false)
  }
  return (
    <div className="crew-feed">
      <div className="crew-feed-head">
        <b>Crew notes</b>
        {feed.length > 8 && (
          <button className="btn btn-small" onClick={() => setAll(!all)}>
            {all ? 'Show the latest' : `Show all ${feed.length}`}
          </button>
        )}
      </div>
      {feed.length ? (
        <ol className="crew-feed-list" aria-live="polite">
          {shown.map((f) => (
            <li key={f.id} className={`crew-say ${f.who}`}>
              <span className="crew-say-who mono">
                {CREW_WHO[f.who] || f.who}
                {f.to ? ` to ${CREW_WHO[f.to] || f.to}` : ''}
              </span>
              <span className="crew-say-text">{f.text}</span>
              <time className="mono small dim">{when(f.at)}</time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="small dim">What the crew does and finds shows here. Tell them what to change below.</p>
      )}
      <div className="crew-tell">
        <select className="crew-select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who the note is for">
          <option value="director">Director (passes it on)</option>
          <option value="art">Art department</option>
          <option value="reviewer">Take reviewer (one shot)</option>
          <option value="editor">Editor</option>
        </select>
        {who === 'reviewer' && (
          <select className="crew-select" value={shot || shots[0]?.id || ''} onChange={(e) => setShot(e.target.value)} aria-label="Which shot">
            {shots.map((s, i) => (
              <option key={s.id} value={s.id}>
                Shot {i + 1}
              </option>
            ))}
          </select>
        )}
        <input className="crew-tell-text" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder={TELL_HINT[who]} aria-label="Your note to the crew" />
        <button className="btn btn-small btn-primary" disabled={sending || !text.trim()} onClick={send}>
          {sending ? 'Working…' : 'Tell them'}
        </button>
      </div>
    </div>
  )
}

function CrewCard({ v, act, onWatch }) {
  const [songs, setSongs] = useState([])
  useEffect(() => {
    let live = true
    window.ivstudio.music
      .list()
      .then((l) => live && setSongs((l || []).filter((s) => s.file && s.status === 'success')), () => {})
    return () => {
      live = false
    }
  }, [])
  const shots = v.scenes.flatMap((s) => s.shots)
  const used = new Set(v.scenes.map((sc) => (sc.location || '').toLowerCase()))
  const places = (v.locations || []).filter((l) => used.has(l.name.toLowerCase()))
  const pic = (x) => (x.pictures || [])[0] || null
  const outfits = (v.cast || []).filter((c) => c.outfit)
  const book = v.lookbook || {}
  const reviewOn = v.crew?.review !== false
  const filmed = shots.filter((s) => s.state?.previewsStatus === 'success')
  const reviewed = filmed.filter((s) => s.crew?.job && s.crew.job === s.state.previewsJob && !s.crew.error)
  const failed = filmed.filter((s) => s.crew?.job === s.state.previewsJob && s.crew.error)
  const n = (id) => shots.findIndex((s) => s.id === id) + 1
  const make = (redo) => act(() => P().lookBook(v.id, { redo }), (r) => (r ? `The art department drew ${plural(r.places, 'place')} and ${plural(r.props, 'prop')}${r.outfits ? `, and dressed ${r.outfits} ${r.outfits === 1 ? 'person' : 'people'}` : ''}. Every shot now carries them.` : null))
  const setMusic = (file) => {
    const s = songs.find((x) => x.file === file)
    return act(() => P().update(v.id, { music: s ? { file: s.file, name: s.name, volume: v.music?.volume ?? 0.4 } : null }), s ? `The cut's music: ${s.name}. It plays under the whole cut.` : 'The cut has no music track.')
  }
  return (
    <section className="crew-card" aria-label="The crew">
      <div className="crew-head">
        <span className="crew-icon">
          <WizIcon name="spark" size={18} />
        </span>
        <div>
          <h3>The crew</h3>
          <p className="small dim">They work on your own prompt writer and picture models. The director films only free shots on this PC; anything paid waits for your OK.</p>
        </div>
      </div>
      <DirectorRow v={v} act={act} />
      <div className="crew-row">
        <div className="crew-role">
          <b>Art department</b>
          <span className="small dim">Places, props and clothes, the same in every shot</span>
        </div>
        <div className="crew-book">
          {places.map((l) => (
            <figure key={l.id} className="crew-thumb" title={l.description || l.name}>
              {pic(l) ? <img src={fileUrl(pic(l))} alt="" /> : <span className="crew-thumb-empty" />}
              <figcaption className="mono">{l.name}</figcaption>
            </figure>
          ))}
          {(v.props || []).map((x) => (
            <figure key={x.id} className="crew-thumb prop" title={x.description || x.name}>
              {pic(x) ? <img src={fileUrl(pic(x))} alt="" /> : <span className="crew-thumb-empty" />}
              <figcaption className="mono">{x.name}</figcaption>
            </figure>
          ))}
          {outfits.length > 0 && (
            <ul className="crew-outfits small">
              {outfits.map((c) => (
                <li key={c.as}>
                  <b>{c.as}</b> {c.outfit}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="crew-act">
          {v.looking ? (
            <span className="mono small busy">Drawing…</span>
          ) : (
            <button className={`btn btn-small ${book.at ? '' : 'btn-primary'}`} onClick={() => make(!!book.at)} title="Draws each place and the props that matter, and writes everyone's clothes once. Free, on this PC.">
              {book.at ? 'Make it again' : '✦ Make the look'}
            </button>
          )}
          {book.error && !v.looking && <span className="small pink">{book.error}</span>}
        </div>
      </div>
      <div className="crew-row">
        <div className="crew-role">
          <b>Music</b>
          <span className="small dim">One track under the whole cut; the shots have none of their own</span>
        </div>
        <div className="crew-book">
          <select className="crew-select" value={v.music?.file || ''} onChange={(e) => setMusic(e.target.value)} aria-label="The cut's music">
            <option value="">No music</option>
            {songs.map((s) => (
              <option key={s.id} value={s.file}>
                {s.name}
              </option>
            ))}
          </select>
          {!songs.length && <span className="small dim">Make a song on Audio → Music, then pick it here.</span>}
        </div>
      </div>
      <div className="crew-row">
        <div className="crew-role">
          <b>Take reviewer</b>
          <span className="small dim">Watches every take and picks the best</span>
        </div>
        <div className="crew-book">
          <label className="wiz-check small">
            <input type="checkbox" checked={reviewOn} onChange={(e) => act(() => P().update(v.id, { crew: { review: e.target.checked } }), e.target.checked ? 'The reviewer watches every take as it lands.' : 'The reviewer is off for this film.')} /> Review every take as it lands
          </label>
          <span className="mono small dim">
            {v.reviewing?.length ? `Reviewing shot ${n(v.reviewing[0])}…` : filmed.length ? `${reviewed.length} of ${plural(filmed.length, 'filmed shot')} reviewed` : 'No takes yet'}
          </span>
          {failed.length > 0 && <span className="small pink">Shot {n(failed[0].id)}: {failed[0].crew.error}</span>}
        </div>
      </div>
      <EditorCard v={v} act={act} compact onWatch={onWatch} />
      <CrewFeed v={v} act={act} />
    </section>
  )
}

// The editor (agentic co-creating, phase 2): trims each shot to its best part from the reviewer's notes, cuts on the
// music's beat, fits the music to the cut's length, matches the colour, keeps captions in the frame, then watches its
// own export and fixes it up to twice. Free; nothing is filmed. compact: the crew card's one-line row.
const EDIT_STAGE = { planning: 'Reading the takes', grading: 'Matching the colour', cutting: 'Cutting', exporting: 'Exporting the cut', checking: 'Checking the export', watching: 'Watching its own cut' }
const EDIT_LOOKS = 3 // the editor's first cut and up to two fixes
// The editor's cut no longer matches the takes (a new take was picked or finished since).
function editorStale(v, ed) {
  if (!ed?.shots) return false
  const now = v.scenes.flatMap((s) => s.shots).filter((sh) => sh.state?.final || sh.state?.candidates?.length)
  if (now.length !== ed.shots.length) return true
  return ed.shots.some((x) => {
    const st = now.find((sh) => sh.id === x.shotId)?.state
    if (!st) return true
    if (x.final) return !st.final
    return !!st.final || (st.picked || st.suggested || 1) !== x.n
  })
}
function editorLines(ed) {
  const out = []
  const trimmed = ed.shots.filter((s) => s.why)
  trimmed.forEach((s) => out.push(`Shot ${ed.shots.indexOf(s) + 1}: ${s.why}.`))
  if (ed.music) {
    const cuts = Math.max(0, ed.shots.length - 1)
    if (ed.music.clearBeat) out.push(`${ed.shots.filter((s, i) => i < cuts && s.onBeat).length} of ${plural(cuts, 'cut')} on the beat of ${ed.music.name} (${ed.music.bpm} BPM).`)
    else out.push(`${ed.music.name} has no clear beat, so the cuts stay where the shots end.`)
    out.push(ed.music.looped ? `The song (${ed.music.songSeconds.toFixed(0)} s) carries on ${ed.music.looped === 1 ? 'once' : `${ed.music.looped} times`} from a later bar to cover the cut, on the beat.` : 'The song fades out over its last bar.')
  }
  const graded = ed.shots.filter((s) => s.grade).length
  if (graded) out.push(`${plural(graded, 'shot')}' colour matched to the rest.`)
  return out
}
function EditorCard({ v, act, compact = false, onWatch }) {
  const ed = v.editor || {}
  const [cutting, setCutting] = useState('')
  const done = ed.rounds?.length ? ed : null
  // a shot's number on the board (the whole film, as the crew counts them), not its place in the cut
  const filmNo = (id) => v.scenes.flatMap((sc) => sc.shots).findIndex((x) => x.id === id) + 1
  const stale = done && editorStale(v, done)
  const busy = v.editing
  const run = () => act(() => P().editCut(v.id), (r) => (r ? `The editor's cut is ready: ${r.seconds.toFixed(1)} s, after ${plural(r.rounds.length, 'look')}.` : null))
  const last = done?.rounds.at(-1)
  const status = busy ? `${EDIT_STAGE[busy.stage] || 'Working'}… (look ${busy.round + 1} of ${EDIT_LOOKS})` : done ? `${done.seconds.toFixed(1)} s cut · ${plural(done.rounds.length, 'look')}${stale ? ' · the takes changed since' : ''}` : 'Not cut yet'
  const button = busy ? null : (
    <button className={`btn btn-small ${done && !stale ? '' : 'btn-primary'}`} onClick={run} title="Trims each shot to its best part, cuts on the beat, fits the music, matches the colour, then watches its own cut and fixes it. Free, on this PC and your prompt writer.">
      {done ? 'Cut it again' : '✦ Let the editor cut it'}
    </button>
  )
  if (compact)
    return (
      <div className="crew-row">
        <div className="crew-role">
          <b>Editor</b>
          <span className="small dim">Trims, cuts on the beat, fits the music, matches the colour, checks its own cut</span>
        </div>
        <div className="crew-book">
          <span className={`mono small ${busy ? 'busy' : 'dim'}`}>{status}</span>
          {ed.error && !busy && <span className="small pink">{ed.error}</span>}
        </div>
        <div className="crew-act">
          {button}
          {done && onWatch && (
            <button className="btn btn-small" onClick={onWatch}>
              Watch it
            </button>
          )}
        </div>
      </div>
    )
  return (
    <section className="ed-card" aria-label="The editor">
      <div className="ed-head">
        <span className="crew-icon">
          <WizIcon name="spark" size={18} />
        </span>
        <div>
          <h3>The editor</h3>
          <p className="small dim">Trims each shot to its best part, cuts on the beat, fits the music, matches the colour and keeps words in the frame. Then it watches its own cut and fixes it, up to twice, before you see it. Free; nothing is filmed.</p>
        </div>
        <div className="ed-act">
          {busy ? <span className="mono small busy">{status}</span> : button}
        </div>
      </div>
      {ed.error && !busy && <p className="small pink">{ed.error}</p>}
      {done && (
        <div className="ed-body">
          {stale && <p className="small warn-text">A take changed since this cut. Cut it again to use it.</p>}
          <ul className="ed-lines small">
            {editorLines(done).map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
          {!busy && done.shots.some((s) => s.spoken && !s.toLine) && (
            <p className="small ed-line-cuts">
              <span className="dim">Ends a few tenths of a second after the line, so nothing extra is heard: </span>
              {done.shots.map((s) =>
                s.spoken && !s.toLine ? (
                  <button key={s.shotId} className="link-btn mono small" disabled={cutting === s.shotId} onClick={async () => (setCutting(s.shotId), await act(() => P().cutAfterLine(v.id, s.shotId), (r) => `Shot ${filmNo(s.shotId)} now ends ${r.cut.toFixed(1)} s sooner, just after its line.`), setCutting(''))}>
                    {cutting === s.shotId ? 'Cutting…' : `Cut shot ${filmNo(s.shotId)} after the line`}
                  </button>
                ) : null
              )}
            </p>
          )}
          <ol className="ed-looks small">
            {done.rounds.map((r, i) => (
              <li key={i}>
                <b className="mono">Look {i + 1}</b>
                {r.notes.length ? ` ${r.notes.join(' ')}` : r.failed ? '' : ' Nothing to fix.'}
                {r.applied.length > 0 && <span className="ed-fixed"> Fixed: {r.applied.join('; ')}.</span>}
                {r.skipped?.length > 0 && <span className="dim"> Couldn't: {r.skipped.join('; ')}.</span>}
              </li>
            ))}
          </ol>
          <p className={`small ${last.checks.ok ? 'dim' : 'pink'}`}>
            {last.checks.ok
              ? `The export plays through cleanly, with no black gaps${last.checks.titles ? `, and every title fits the frame${last.checks.wrapped ? ` (${plural(last.checks.wrapped, 'title')} on two lines)` : ''}` : ''}.`
              : [last.checks.errors && `${plural(last.checks.errors, 'decoding error')}`, last.checks.black.length && `black from ${last.checks.black[0].from} s`, last.checks.tooTall && `${plural(last.checks.tooTall, 'title')} too long for the frame`].filter(Boolean).join(' · ')}
          </p>
        </div>
      )}
    </section>
  )
}

// This PC's picture models (images.status), for Draw with and the storyboard's notes on it.
function usePictureFamilies() {
  const [fams, setFams] = useState(null)
  useEffect(() => {
    let live = true
    window.ivstudio.images.status().then((s) => live && setFams(s?.families || []), () => live && setFams([]))
    return () => {
      live = false
    }
  }, [])
  return fams
}
// The model a film's sketches are drawn with: its Draw with pick, else "Best on this PC" (productions.js
// pictureModels). keepsFaces: it edits, so each person's face and the place are kept. Null until the models are read.
function sketchModel(v, fams) {
  if (!fams) return null
  const id = v.settings?.picture && v.settings.picture !== 'auto' ? v.settings.picture : null
  if (id) {
    const fam = fams.find((f) => f.id === id && f.ready && f.models?.length) || null
    return { fam, keepsFaces: !!fam?.edit, auto: false }
  }
  const { editor, drawer } = autoPictureModels(fams)
  return { fam: editor || drawer, keepsFaces: !!editor, auto: true }
}

// a checkpoint's file name without its folder or extension, for the film's Checkpoint pick (GitHub #128)
const modelFileName = (m) => String(m || '').split(/[\\/]/).pop().replace(/\.(safetensors|gguf|ckpt|pt|pth|bin)$/i, '')

function FilmSettings({ v, act, notify, go }) {
  const fams = usePictureFamilies()
  // the app-wide first-render size (Settings → Your PC → First renders) beats a preset's preview size
  const [firstMp] = useFirstRenders()
  const s = v.settings || {}
  const save = (patch, ok) => act(() => P().update(v.id, { settings: { ...s, ...patch } }), ok)
  const picked = fams?.find((f) => f.id === s.picture)
  // "Best on this PC" names what it really draws with (it said Flux Klein when none was set up, GitHub #114)
  const auto = sketchModel({ settings: {} }, fams)
  const autoLabel = !auto ? 'Best on this PC' : !auto.fam ? 'Best on this PC (none set up yet)' : `Best on this PC (${auto.fam.label}${auto.keepsFaces ? '' : ', from words: faces not kept'})`
  // with sketches on the board, a new model offers to redraw them all (GitHub #117)
  const drawn = v.scenes.flatMap((x) => x.shots).filter((sh) => sh.sketch || sh.sketchSet).length
  const pickPicture = async (id) => {
    await save({ picture: id }, drawn ? null : 'Saved. New sketches are drawn with it.')
    const fam = id === 'auto' ? auto?.fam : fams?.find((f) => f.id === id)
    if (drawn && (await ask({ title: drawn === 1 ? 'Redraw the sketch?' : `Redraw all ${drawn} sketches?`, message: `${drawn === 1 ? 'It is' : 'They are'} drawn again with ${fam?.label || 'the new model'}. Your shots, prompts and edits stay as they are.`, confirm: 'Redraw them', cancel: 'Not now' })))
      act(() => P().sketch(v.id, { redo: true }), (r) => `Redrawing ${r.length === 1 ? 'one sketch' : `${r.length} sketches`}.`)
  }
  // shots whose prompt was written for the other video model (productions.js writtenForOther)
  const other = v.scenes.flatMap((x) => x.shots).filter((sh) => String(sh.prompt || '').trim() && (sh.promptFor || 'h3') !== promptTarget(v, sh)).length
  const spend = s.spend || {}
  const setSpend = (k, x) => save({ spend: { ...spend, [k]: x === '' ? null : Number(x) } }, x === '' ? 'Limit taken off: paid suggestions for it aren’t used.' : 'Saved. Paid suggestions stay inside it.')
  const [rewriting, setRewriting] = useState(false)
  return (
    <div className="wiz-settings">
      <label className="small" title="The picture model that draws this film's sketches, places and made-up faces. One that edits keeps each person's face and the place in every sketch.">
        <span className="dim">Draw with</span>
        <select value={s.picture || 'auto'} onChange={(e) => pickPicture(e.target.value)} aria-label="Picture model for sketches">
          <option value="auto">{autoLabel}</option>
          {(fams || []).filter((f) => f.ready && f.models?.length).map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}{f.edit ? '' : ' (from words: faces not kept)'}
            </option>
          ))}
          {s.picture && s.picture !== 'auto' && fams && !picked?.ready && <option value={s.picture}>{picked?.label || s.picture} (not set up)</option>}
        </select>
      </label>
      {picked?.ready && (picked.models?.length > 1 || (s.pictureModel && !picked.models?.includes(s.pictureModel))) && (
        <label className="small" title="Which of this picture model's checkpoints draws the film's pictures, for example a fine-tune next to the original.">
          <span className="dim">Checkpoint</span>
          <select
            value={s.pictureModel || picked.models[0]}
            onChange={(e) => save({ pictureModel: e.target.value === picked.models[0] ? null : e.target.value }, drawn ? 'Saved. Drawn sketches are marked to redraw with it.' : 'Saved. New pictures for this film are drawn with it.')}
            aria-label="Checkpoint for this film's pictures"
          >
            {picked.models.map((m, i) => (
              <option key={m} value={m}>
                {modelFileName(m)}{i === 0 ? ' (first)' : ''}
              </option>
            ))}
            {s.pictureModel && !picked.models.includes(s.pictureModel) && <option value={s.pictureModel}>{modelFileName(s.pictureModel)} (not on this PC: the first is used)</option>}
          </select>
        </label>
      )}
      <div className="wiz-pic-loras" title="LoRAs for every picture drawn for this film: shot sketches, made-up faces, places and their angles, and the look book. Only LoRAs made for the picture model are used.">
        <span className="small dim">Picture LoRAs</span>
        <PictureLoraTray
          loras={s.pictureLoras || []}
          fam={sketchModel(v, fams)?.fam || null}
          auto={!!sketchModel(v, fams)?.auto}
          fams={fams}
          notify={notify}
          go={go}
          removeTitle="Take it off the film's pictures"
          onChange={(pictureLoras) => save({ pictureLoras }, drawn ? 'Saved. Drawn sketches are marked to redraw with them.' : 'Saved. New pictures for this film are drawn with them.')}
        />
      </div>
      <label className="small" title="Preview size, steps and the finish for every shot of this film: Create's speed presets">
        <span className="dim">Speed</span>
        <select value={s.speed || ''} onChange={(e) => save({ speed: e.target.value || null }, 'Saved. It applies to the next takes you film.')} aria-label="Speed for this film">
          <option value="">Each shot: {firstMp || 0.4} MP, finish 2 MP</option>
          {Object.entries(SPEEDS).map(([id, x]) => (
            <option key={id} value={id}>
              {x.label}: {firstMp || x.previewMp} MP, {x.steps} steps, finish {x.finalMp} MP{x.upscale2x ? ' + 2×' : ''}
            </option>
          ))}
        </select>
      </label>
      <FirstRenders compact label="First takes" />
      <label className="small" title="The video model that films every shot. MiniMax H3 follows the prompt closely and keeps characters with their LoRAs and faces; LTX 2.5 is quicker and suits cartoons and animation, keeping people the same through each shot's sketch.">
        <span className="dim">Video</span>
        <select value={s.video || 'h3'} onChange={(e) => save({ video: e.target.value }, e.target.value === 'ltx' ? 'LTX 2.5 films this film now. Write the prompts again for it (Cast and places, or each shot).' : 'MiniMax H3 films this film now.')} aria-label="Video model for this film">
          <option value="h3">MiniMax H3</option>
          <option value="ltx">LTX 2.5 (quicker, for animation)</option>
        </select>
      </label>
      <label className="small" title="Locked recording: each line is said first (or recorded) and locked into the shot's sound, as before. Voice sample as reference: the speaker's voice sample guides how they sound, H3 says the line from the prompt with nothing locked, and the take keeps its own sound. Each shot can choose for itself.">
        <span className="dim">Spoken lines</span>
        <select value={s.lineMode || 'locked'} onChange={(e) => save({ lineMode: e.target.value }, e.target.value === 'sample' ? 'Lines film with voice samples now. Give each made-up role a sample on their card in Cast.' : 'Lines film as locked recordings.')} aria-label="How this film's spoken lines are used">
          <option value="locked">Locked recording</option>
          <option value="sample">Voice sample as reference</option>
        </select>
      </label>
      {other > 0 && (
        <span className="small wiz-settings-stale">
          {other === 1 ? 'One shot was' : `${other} shots were`} written for another video model.{' '}
          <button className="link-btn mono small" disabled={rewriting} onClick={async () => (setRewriting(true), await act(() => P().rewriteOutfitShots(v.id), 'Prompts written for this film’s video model.'), setRewriting(false))}>
            {rewriting ? 'Writing…' : 'Write them again'}
          </button>
        </span>
      )}
      <span className="wiz-spend small" title="The most this film’s paid suggestions may come to, per money. Nothing is spent here: each paid shot still asks before it runs.">
        <span className="dim">Paid suggestions up to</span>
        <label>
          $<input type="number" min="0" step="0.5" inputMode="decimal" defaultValue={spend.comfyUsd ?? ''} placeholder="none" aria-label="Comfy credits limit in dollars" onBlur={(e) => String(spend.comfyUsd ?? '') !== e.target.value && setSpend('comfyUsd', e.target.value)} /> Comfy credits
        </label>
        <label>
          <input type="number" min="0" step="5" inputMode="numeric" defaultValue={spend.hfCredits ?? ''} placeholder="none" aria-label="Higgsfield plan credits limit" onBlur={(e) => String(spend.hfCredits ?? '') !== e.target.value && setSpend('hfCredits', e.target.value)} /> Higgsfield credits
        </label>
        <label>
          $<input type="number" min="0" step="0.5" inputMode="decimal" defaultValue={spend.hfKeyUsd ?? ''} placeholder="none" aria-label="Higgsfield key limit in dollars" onBlur={(e) => String(spend.hfKeyUsd ?? '') !== e.target.value && setSpend('hfKeyUsd', e.target.value)} /> Higgsfield key
        </label>
        <label>
          $<input type="number" min="0" step="0.5" inputMode="decimal" defaultValue={spend.falUsd ?? ''} placeholder="none" aria-label="fal.ai key limit in dollars" onBlur={(e) => String(spend.falUsd ?? '') !== e.target.value && setSpend('falUsd', e.target.value)} /> fal.ai key
        </label>
      </span>
    </div>
  )
}

// ---------- picture LoRAs (GitHub #128) ----------
// A film's (or one shot's) picture LoRAs: picked from the person's LoRAs of the picture model's family, each at its
// favourite strength to start, and sent with every picture drawn for the film. One of another family (the model
// changed after it was picked) or one no longer on this PC stays on the list and is said not to be sent, rather than
// dropped without a word. With Best on this PC (auto) each picture uses the LoRAs of the model that draws it, so one of
// another family is said to be used only there. A strength is saved once the slider rests, not on every step.
function PictureLoraTray({ loras, onChange, fam, auto = false, fams, notify, go, removeTitle }) {
  const [yours, , reloadYours] = useYours()
  const [picking, setPicking] = useState(false)
  const [list, setList] = useState(loras)
  const timer = useRef(null)
  useEffect(() => setList(loras), [JSON.stringify(loras)])
  useEffect(() => () => clearTimeout(timer.current), [])
  const change = (next, now = true) => {
    setList(next)
    clearTimeout(timer.current)
    if (now) onChange(next)
    else timer.current = setTimeout(() => onChange(next), 600)
  }
  const info = (name) => yours?.find((x) => x.name === name)
  const label = (id) => fams?.find((f) => f.id === id)?.label || id
  // only once My LoRAs has answered: before that nothing is said
  const off = yours && fam ? list.map((l) => ({ l, family: info(l.name)?.family ?? null, here: !!info(l.name) })).filter((x) => !x.here || x.family !== fam.id) : []
  const elsewhere = auto ? off.filter((x) => x.here && x.family) : []
  const unsent = off.filter((x) => !elsewhere.includes(x))
  const nameOf = (l) => info(l.name)?.civitai?.name || l.title || loraTitle(l.name)
  function add({ name, title }) {
    setPicking(false)
    if (list.some((l) => l.name === name)) return notify?.(`${title || loraTitle(name)} is already on.`, 'info')
    const x = info(name)
    change([...list, { name, strength: x?.prefs?.strength ?? 1, ...(title ? { title } : {}), family: x?.family || fam?.id }])
  }
  return (
    <div className="pic-loras">
      <LoraTray loras={list} onChange={(next) => change(next, next.length !== list.length || next.some((l, i) => l.name !== list[i]?.name))} items={yours} reload={reloadYours} notify={notify} go={go} removeTitle={removeTitle} addDisabled={!fam} onAdd={() => setPicking(true)} />
      {fams && !fam && <p className="small dim">Set up the picture model first: picture LoRAs are made for one model.</p>}
      {fam && !list.length && <p className="small dim">None yet. Add LoRAs made for {fam.label}.</p>}
      {unsent.length > 0 && (
        <p className="small pic-loras-off">
          Not sent:{' '}
          {unsent.map((x) => `${nameOf(x.l)} (${!x.here ? 'not on this PC' : x.family ? `for ${label(x.family)}` : 'model not known: set it on My LoRAs'})`).join(', ')}. This film draws with {fam.label}; they stay here for when it draws with their model again.
        </p>
      )}
      {elsewhere.length > 0 && (
        <p className="small dim">
          Used only on pictures their own model draws: {elsewhere.map((x) => `${nameOf(x.l)} (${label(x.family)})`).join(', ')}. Best on this PC draws sketches with {fam.label}.
        </p>
      )}
      {picking && fam && <LoraPicker family={fam.id} notify={notify} go={go} onClose={() => setPicking(false)} onPick={add} />}
    </div>
  )
}

// One shot's picture LoRAs for its sketch: the film's, none, or its own list.
// "Its own" with nothing to start from shows an empty tray, saved once a LoRA is added; taking the last one off
// leaves the shot with none (an empty list), not back on the film's.
function ShotPictureLoras({ v, sh, fam, auto, fams, notify, go, edit }) {
  const film = v.settings?.pictureLoras || []
  const saved = !Array.isArray(sh.sketchLoras) ? 'film' : sh.sketchLoras.length ? 'own' : 'none'
  const [mode, setMode] = useState(saved)
  useEffect(() => setMode(saved), [sh.id, saved])
  const pick = (m) => {
    setMode(m)
    const seed = sh.sketchLoras?.length ? sh.sketchLoras : film
    if (m === 'film') edit({ sketchLoras: null }, false)
    else if (m === 'none') edit({ sketchLoras: [] }, false)
    else if (seed.length) edit({ sketchLoras: seed }, false)
  }
  return (
    <div className="shot-pop-loras" title="The picture LoRAs this shot's sketch is drawn with. Its own list replaces the film's for this shot only.">
      <label className="small">
        <span className="mono small dim">Picture LoRAs</span>
        <select value={mode} onChange={(e) => pick(e.target.value)} aria-label="Picture LoRAs for this shot's sketch">
          <option value="film">The film's{film.length ? ` (${film.length})` : ': none'}</option>
          <option value="none">None for this shot</option>
          <option value="own">Its own</option>
        </select>
      </label>
      {mode === 'own' && <PictureLoraTray loras={sh.sketchLoras || []} fam={fam} auto={auto} fams={fams} notify={notify} go={go} removeTitle="Take it off this shot's sketch" onChange={(sketchLoras) => edit({ sketchLoras }, false)} />}
    </div>
  )
}

// ---------- a commercial's builder: the ad's five parts as lanes (builders plan B2) ----------
// Each lane holds its shots in film order; drag a shot to another lane, or add one where it's needed. The end card is
// the last tile. Beside the lanes, the picked shot in the platform's frame with its safe zones, and the ad's length
// filling up against its goal.
function AdLanes({ v, act, characters, face, film, setStep, onOpen, onTakes }) {
  const shots = v.scenes.flatMap((sc) => sc.shots.map((sh) => ({ sc, sh })))
  const beats = beatsOf(shots.map((x) => x.sh), v.ad)
  const a = adBrief(v.ad)
  const [sel, setSel] = useState(0)
  const [safe, setSafe] = useState(v.aspect === '9:16')
  const [over, setOver] = useState(null)
  const [brand, setBrand] = useState(false)
  const cur = shots[Math.min(sel, shots.length - 1)]
  const total = shots.reduce((n, x) => n + x.sh.seconds, 0) + 3
  const scale = Math.max(total, v.targetSeconds)
  const vertical = v.aspect === '9:16'
  const open = (x) => (film && x.sh.state.status === 'pick' ? onTakes(x.sh.id) : onOpen(x.sc.id, x.sh.id))
  // a new shot in a lane: after the last shot of that lane or an earlier one, else at the very start
  async function addTo(beat) {
    const order = BEAT_IDS.indexOf(beat)
    let after = null
    for (let k = shots.length - 1; k >= 0; k--)
      if (BEAT_IDS.indexOf(beats[k]) <= order) {
        after = shots[k]
        break
      }
    const sc = after?.sc || v.scenes[0]
    const before = new Set(v.scenes.flatMap((x) => x.shots.map((y) => y.id)))
    const q = await act(() => P().editShot(v.id, sc.id, after?.sh.id || null, { add: true, first: !after, action: '', seconds: beat === 'hook' ? 3 : 4, beat }))
    const made = q?.scenes.find((x) => x.id === sc.id)?.shots.find((y) => !before.has(y.id))
    if (made) onOpen(sc.id, made.id)
  }
  const drop = (beat) => (e) => {
    e.preventDefault()
    setOver(null)
    const id = e.dataTransfer.getData('text/iv-shot')
    const x = shots.find((y) => y.sh.id === id)
    if (x && beats[shots.indexOf(x)] !== beat) act(() => P().editShot(v.id, x.sc.id, x.sh.id, { beat }), `Moved to ${AD_BEATS.find((b) => b.id === beat).name}.`)
  }
  const take = cur && film && (cur.sh.state.final || cur.sh.state.candidates?.[0])
  return (
    <div className="ad-builder">
      <div className="ad-length" aria-label={`${Math.round(total)} seconds of ${v.targetSeconds}`}>
        <div className="ad-length-bar">
          {shots.map((x, k) => (
            <span key={x.sh.id} className={`ad-length-seg b-${beats[k]} ${k === sel ? 'on' : ''}`} style={{ width: `${(x.sh.seconds / scale) * 100}%` }} title={`${k + 1} · ${AD_BEATS.find((b) => b.id === beats[k]).name} · ${x.sh.seconds} s`} />
          ))}
          <span className="ad-length-seg end" style={{ width: `${(3 / scale) * 100}%` }} title="End card · 3 s" />
          <span className="ad-length-goal" style={{ left: `${(v.targetSeconds / scale) * 100}%` }} />
        </div>
        <span className={`small ${total > v.targetSeconds + 0.5 ? 'pink' : 'dim'}`}>
          {Math.round(total * 10) / 10} s of {v.targetSeconds} s{total > v.targetSeconds + 0.5 ? ': trim a shot or two' : ''} · end card 3 s
        </span>
      </div>
      <div className="ad-builder-main">
        <div className="ad-lanes">
          {AD_BEATS.map((bt, n) => {
            const mine = shots.map((x, k) => ({ ...x, k })).filter((x) => beats[x.k] === bt.id)
            return (
              <section key={bt.id} className={`ad-lane b-${bt.id} ${over === bt.id ? 'over' : ''}`} style={{ '--n': n }} onDragOver={(e) => (e.preventDefault(), over !== bt.id && setOver(bt.id))} onDragLeave={() => setOver(null)} onDrop={drop(bt.id)} aria-label={bt.name}>
                <header className="ad-lane-head">
                  <span className="ad-lane-icon">
                    <WizIcon name={bt.icon} size={18} />
                  </span>
                  <span>
                    <b>{bt.name}</b>
                    <span className="small dim">{bt.sub}</span>
                  </span>
                </header>
                {mine.map((x) => (
                  <div key={x.sh.id} className={`ad-shot ${x.k === sel ? 'sel' : ''}`} draggable onDragStart={(e) => e.dataTransfer.setData('text/iv-shot', x.sh.id)} onMouseEnter={() => setSel(x.k)} onFocus={() => setSel(x.k)}>
                    <Panel v={v} sh={x.sh} n={x.k + 1} film={film} ch={characters.find((c) => c.id === x.sh.character)} face={face} onClick={() => (setSel(x.k), open(x))} />
                  </div>
                ))}
                <button type="button" className="ad-lane-add" onClick={() => addTo(bt.id)}>
                  + {mine.length ? 'Another' : 'A shot'}
                </button>
              </section>
            )
          })}
          <button type="button" className="ad-endcard" onClick={() => setBrand(true)} title="Your brand: logo, colours, font">
            <span className="mono small dim">End card · 3 s</span>
            <span className={`brand-card mini ${vertical ? 'tall' : v.aspect === '1:1' ? 'square' : 'wide'}`} style={{ '--c1': a.brand.colors[0] || '#f44859', '--c2': a.brand.colors[1] || '#f4ecdc', fontFamily: `${a.brand.font || 'Inter'}, sans-serif` }}>
              {a.brand.logo ? <img src={fileUrl(a.brand.logo)} alt="" /> : <span className="brand-card-name">{a.product.name || 'Your brand'}</span>}
              {ctaLine(v.ad) && <span className="brand-card-cta">{ctaLine(v.ad)}</span>}
            </span>
          </button>
        </div>
        <aside className="ad-preview">
          <div className={`ad-phone ${vertical ? 'tall' : v.aspect === '1:1' ? 'square' : 'wide'}`}>
            <div className="ad-phone-screen" style={{ aspectRatio: ratio(v.aspect) }}>
              {take ? <video key={take.path || take.url} src={src(take)} muted loop autoPlay playsInline /> : cur?.sh.sketch ? <img src={fileUrl(cur.sh.sketch)} alt="" /> : <span className="small dim ad-phone-words">{cur?.sh.action || 'Add a shot to see it here.'}</span>}
              {safe && vertical && (
                <span className="wiz-safe ad-phone-safe" aria-hidden="true">
                  <span className="wiz-safe-top" />
                  <span className="wiz-safe-side" />
                  <span className="wiz-safe-bottom" />
                </span>
              )}
            </div>
          </div>
          {cur && (
            <p className="small ad-preview-says">
              <b>
                {sel + 1} · {AD_BEATS.find((b) => b.id === beats[sel]).name}
              </b>{' '}
              <span className="dim">· {cur.sh.seconds} s · {PLATFORMS[a.platform].name}</span>
            </p>
          )}
          <div className="ad-preview-acts">
            <button className="lora-chip-x" aria-label="Previous shot" disabled={sel <= 0} onClick={() => setSel(sel - 1)}>
              ‹
            </button>
            <button className="lora-chip-x" aria-label="Next shot" disabled={sel >= shots.length - 1} onClick={() => setSel(sel + 1)}>
              ›
            </button>
            {vertical && (
              <button className={`wiz-switch small ${safe ? 'on' : ''}`} role="switch" aria-checked={safe} onClick={() => setSafe(!safe)}>
                <span className="wiz-switch-knob" aria-hidden="true" />
                Safe zones
              </button>
            )}
          </div>
        </aside>
      </div>
      {brand && (
        <StepPop title="Your brand" onClose={() => setBrand(false)} onWhole={() => (setBrand(false), setStep('cast'))}>
          <BrandKit v={v} act={act} />
        </StepPop>
      )}
    </div>
  )
}

// ---------- 4 · Storyboard and 5 · Film it: one board of panels ----------
function Board({ v, act, characters, openShot, setStep, mode, filmShotToCreate, everything, notify, go }) {
  const [open, setOpen] = useState(null) // { sceneId, shotId } in the drawer
  const [takes, setTakes] = useState(null) // shot id whose takes are being picked
  // takes per shot, remembered on this PC
  const [previews, setPreviewCount] = useState(() => {
    try {
      return Number(localStorage.getItem('iv.filmTakes')) === 2 ? 2 : 3
    } catch {
      return 3
    }
  })
  const setPreviews = (n) => {
    setPreviewCount(n)
    try {
      localStorage.setItem('iv.filmTakes', String(n))
    } catch {}
  }
  const [fromSketch, setFromSketch] = useState(true)
  const face = useFaces()
  const b = v.breakdown
  const t = v.totals
  const planning = b?.state === 'running'
  const all = v.scenes.flatMap((s) => s.shots)
  const stale = v.scenes.filter((s) => s.stale || !s.shots.length)
  const unsketched = all.filter((s) => !s.sketch && !s.sketchSet).length
  // sketches: the ones drawn (to redraw them all, GitHub #117), the ones that couldn't be drawn and why, and the ones
  // with more people than the picture model takes, drawn partly from words (GitHub #116)
  const drawn = all.filter((s) => s.sketch || s.sketchSet).length
  const notDrawn = all.filter((s) => s.sketchError && !s.sketch && !s.sketchSet)
  const crowded = all.filter((s) => s.sketchLeftOut?.names?.length && (s.sketch || s.sketchSet))
  const fams = usePictureFamilies()
  const drawing = sketchModel(v, fams)
  const keepers = faceKeepers(fams || [])
  const roomier = crowded.length ? keepers.find((f) => (f.maxRefs || 0) > (crowded[0].sketchLeftOut.max || 0)) || null : null
  const hasFaces = v.cast.some((c) => c.characterId || c.face)
  const redrawAll = async () =>
    (await ask({ title: drawn === 1 ? 'Redraw the sketch?' : `Redraw all ${drawn} sketches?`, message: `Each panel gets a new sketch${drawing?.fam ? ` from ${drawing.fam.label}` : ''}. Your shots, prompts and edits stay as they are.`, confirm: 'Redraw them' })) &&
    act(() => P().sketch(v.id, { redo: true }), (r) => `Redrawing ${r.length === 1 ? 'one sketch' : `${r.length} sketches`}.`)
  const plan = () => act(() => P().breakDown(v.id, { sketch: true }), 'Planning the shots. Each panel gets a sketch when its shot is planned.')
  const ready = useFilmProviders()
  // a shot picked for a paid model films through the queue (builders plan B3): Film it prices it and asks once
  const paidLater = all.filter((s) => s.prompt && !s.projectId && PAID.includes(shotVideo(v, s).engine) && s.state?.status === 'ready')
  // (a free shot with a project but nothing ever sent for it still counts: GitHub #86)
  const toFilm = all.filter((s) => s.prompt && (!s.projectId || s.state?.unsent) && !PAID.includes(shotVideo(v, s).engine))
  const toGo = toFilm.length + paidLater.length
  // GitHub #86: shots whose render failed (a crash loses every one that was waiting) and can be sent again as they
  // were, and those that failed but are never sent again from here (a paid model, a cloud GPU)
  const failed = all.filter((s) => s.state?.retry)
  const failedHeld = all.filter((s) => s.state?.retryHeld)
  const retryFailed = (sceneId = null) =>
    act(
      async () => {
        const r = await track(P().retryFailed(v.id, sceneId), { open: { page: 'project', id: v.id }, what: 'shot' })
        const sent = r?.jobs?.length || 0
        const held = r?.held || []
        const said = [sent ? `Filming ${plural(sent, 'failed shot')} again, as ${sent === 1 ? 'it was' : 'they were'}` : '', held.length ? `${held.length === 1 ? held[0].label : plural(held.length, 'shot')} left as ${held.length === 1 ? 'it is' : 'they are'}: ${held[0].why.replace(/\.$/, '')}` : '']
        return `${said.filter(Boolean).join('. ') || 'No failed shots to film again'}.`
      },
      (said) => said
    )
  // shots whose takes wait for a pick: their picked takes (the reviewer's, else take 1) can be finished tonight
  const toFinish = all.filter(pickable)
  const finishTonight = (sceneId = null) => act(() => P().finishTonight(v.id, { sceneId }), tonightWords)
  // Film it (a scene, or the whole film): the paid shots are priced and lined up first, with one confirm for them all;
  // then the free ones film on this PC. Cancel films nothing.
  const filmIt = (sceneId = null) =>
    act(
      async () => {
        const inScene = (s) => !sceneId || v.scenes.find((x) => x.id === sceneId)?.shots.some((y) => y.id === s.id)
        const free = toFilm.filter(inScene)
        const paid = paidLater.some(inScene) ? await P().queuePaid(v.id, { sceneId }) : { items: [], held: [] }
        if (paid.items.length && !(await confirmPaid(paid.items, { free: free.length, held: paid.held }))) return 'Nothing was filmed.'
        const jobs = free.length ? await track(P().renderScene(v.id, sceneId, { previews, fromSketch }), { open: { page: 'project', id: v.id }, what: 'shot' }) : []
        // with the AMD crash guard on they wait in the queue and go to ComfyUI one at a time (GitHub #94)
        const lined = (jobs || []).filter((j) => j?.queued).length
        const said = [jobs?.length > lined ? `Filming ${plural(jobs.length - lined, 'shot')} on this PC` : '', lined ? `${plural(lined, 'shot')} lined up in the queue, one at a time for your AMD card (the render tray)` : '', paid.items.length ? `${plural(paid.items.length, 'paid shot')} lined up in the queue (the render tray)` : '', !paid.items.length && paid.held.length ? `${paid.held[0].label}: ${paid.held[0].why.replace(/\.$/, '')}` : '']
        return `${said.filter(Boolean).join('. ') || 'Nothing to film'}.`
      },
      (said) => said
    )
  const shotAt = open && v.scenes.find((s) => s.id === open.sceneId)?.shots.find((s) => s.id === open.shotId)
  const takesShot = takes && all.find((s) => s.id === takes)
  const film = mode === 'film'
  // the animatic: { making } while it's built, then { file, seconds, ... } in a player
  const [animatic, setAnimatic] = useState(null)
  const playAnimatic = async (voice) => {
    setAnimatic({ making: true, voice })
    const r = await act(() => P().animatic(v.id, { voice }))
    setAnimatic(r?.file ? { ...r, open: true } : null)
  }
  const unvoiced = all.filter((s) => s.line && !s.voiceLine && characters.find((c) => c.id === s.character)?.voiceId).length

  if (!v.scenes.length)
    return (
      <section className="wiz-page">
        <div className="wiz-working">
          <h2 className="wiz-q">The story comes first</h2>
          <p className="wiz-help">The storyboard is made from your script.</p>
          <button className="btn btn-primary" onClick={() => setStep('story')}>
            Go to the story
          </button>
        </div>
      </section>
    )
  if (!all.length && !planning)
    return (
      <section className="wiz-page">
        <div className="wiz-board-empty">
          <div className="wiz-ghosts" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} style={{ aspectRatio: ratio(v.aspect) }} />
            ))}
          </div>
          <h2 className="wiz-q">Turn the script into a storyboard</h2>
          <p className="wiz-help">IV Studio reads your script and plans every shot: what we see, the camera and who speaks. Then it sketches each panel, so you can see the film before you make it. Planning uses your prompt writer (Settings → Prompt writer) and takes a minute or two.</p>
          {b?.state === 'error' && <p className="small pink">The last try stopped: {b.error}</p>}
          <button className="btn btn-primary wiz-next" onClick={plan}>
            ✦ Plan my storyboard
          </button>
        </div>
        <Foot back={() => setStep('cast')} />
      </section>
    )
  return (
    <section className="wiz-page wide">
      {film ? (
        <div className="wiz-banner">
          <div>
            <h2 className="wiz-q">Film it</h2>
            <p className="wiz-help">
              Each shot is filmed {previews} ways{fromSketch && t.sketched ? ', starting from its sketch' : ''}. Pick the take you like best and it's finished in full quality. A character with a voice speaks their lines in it, once voices are set up on Audio → Voices.
            </p>
            {/* GitHub #86: why the count of failed shots can be more than Retry sends */}
            {failedHeld.length > 0 && (
              <p className="small dim wiz-retry-held">
                {failedHeld.length === 1 ? 'One failed shot is left as it is.' : `${failedHeld.length} failed shots are left as they are.`} {failedHeld[0].state.retryHeld}
              </p>
            )}
          </div>
          <div className="wiz-banner-act">
            <span className="mono small dim">
              {v.filming ? `Saying the lines first · ${plural(v.filming.waiting, 'shot')} to go` : `${t.finished} done · ${t.pick} to pick · ${t.rendering} filming${failed.length + failedHeld.length ? ` · ${failed.length + failedHeld.length} failed` : ''}`}
            </span>
            {t.sketched > 0 && (
              <label className="wiz-check small" title="Each shot opens exactly on its storyboard sketch, so the film keeps its framing and faces">
                <input type="checkbox" checked={fromSketch} onChange={(e) => setFromSketch(e.target.checked)} /> Start each shot from its sketch
              </label>
            )}
            <div className="segmented" title="Takes per shot">
              {[2, 3].map((n) => (
                <button key={n} className={previews === n ? 'on' : ''} onClick={() => setPreviews(n)}>
                  {n} takes
                </button>
              ))}
            </div>
            {/* GitHub #86: after a crash, every shot whose render failed goes again in one click, as it was sent */}
            {failed.length > 0 && (
              <button
                className={`btn ${toGo ? '' : 'btn-primary'} wiz-retry-failed`}
                disabled={!!v.filming || !!v.retrying}
                title="Films each failed shot again exactly as it was sent: the same prompt, pictures, takes and seed. Shots with takes, shots being filmed and paid shots are left alone."
                onClick={() => retryFailed(null)}
              >
                {v.retrying ? 'Sending them again…' : `Retry the ${plural(failed.length, 'failed shot')}`}
              </button>
            )}
            {(toGo > 0 || !failed.length) && (
              <button className="btn btn-primary" disabled={!toGo || !!v.filming} onClick={() => filmIt(null)}>
                {v.filming ? 'Getting the shots ready…' : toGo ? `Film ${toGo === all.length ? 'every shot' : `the ${plural(toGo, 'shot')} left`}${toFilm.length ? ` · about ${estimate(toFilm, previews)} min` : ''}${paidLater.length ? ` · ${paidLater.length} paid` : ''}` : failedHeld.length ? 'Nothing more to film' : 'Every shot is filmed'}
              </button>
            )}
            {toFinish.length > 0 && (
              <button className="btn film-tonight" onClick={() => finishTonight(null)} title="Each shot's picked take (the reviewer's pick, else take 1) goes on Finals in the render tray, to finish in full quality tonight or when you press Start now. Nothing renders yet.">
                Finish the {plural(toFinish.length, 'picked take')} tonight
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="wiz-banner">
          <div>
            <h2 className="wiz-q">Your storyboard</h2>
            <p className="wiz-help">Click a panel to change what happens, the camera or the line. Happy with it? Go on and film it.</p>
          </div>
          <div className="wiz-banner-act">
            {planning ? (
              <span className="mono small busy">
                Planning scene {Math.min(b.scenesDone + 1, b.scenes)} of {b.scenes} · prompts {b.shotsDone} of {b.shots}
              </span>
            ) : (
              <>
                {t.sketching > 0 && <span className="mono small busy">Sketching {plural(t.sketching, 'panel')}…</span>}
                <button className="btn btn-small" disabled={!!animatic?.making || !all.length} title="The sketches played in order with the lines, before anything is filmed" onClick={() => playAnimatic(false)}>
                  {animatic?.making ? 'Making the animatic…' : '▶ Play the animatic'}
                </button>
                {stale.length > 0 && (
                  <button className="btn btn-small btn-primary" onClick={plan}>
                    Plan the {plural(stale.length, 'changed scene')}
                  </button>
                )}
                {unsketched > 0 && !t.sketching && (
                  <button className="btn btn-small" onClick={() => act(() => P().sketch(v.id), (r) => `Sketching ${plural(r.length, 'panel')}.`)}>
                    Sketch {unsketched === all.length ? 'every panel' : `the ${plural(unsketched, 'panel')} left`}
                  </button>
                )}
                {drawn > 0 && !t.sketching && (
                  <button className="btn btn-small wiz-redraw" title="New sketches for every panel, with the model in Draw with. The shots, prompts and your edits stay as they are." onClick={redrawAll}>
                    Redraw every sketch
                  </button>
                )}
                <span className="wiz-shotlist" data-tour="film-shotlist">
                  <button className="link-btn mono small" title="The shot list as a Markdown document, a table per scene" onClick={() => act(() => P().shotList(v.id, 'md'), (f) => (f ? `Shot list saved: ${f}` : null))}>
                    Shot list
                  </button>
                  <button className="link-btn mono small" title="One row per shot, with its prompt, for a spreadsheet" onClick={() => act(() => P().shotList(v.id, 'csv'), (f) => (f ? `Shot list saved: ${f}` : null))}>
                    CSV
                  </button>
                </span>
                <button
                  className="link-btn mono small"
                  onClick={async () => (await ask({ title: 'Plan it all again?', message: 'Every scene gets new shots, prompts and sketches. Anything you filmed stays in Shots and the Library.', confirm: 'Plan it again' })) && act(() => P().breakDown(v.id, { redo: true, sketch: true }))}
                >
                  Plan it all again
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {everything ? (
        <FilmSettings v={v} act={act} notify={notify} go={go} />
      ) : (
        <details className="wiz-more wiz-more-settings">
          <summary className="mono small">More settings</summary>
          <FilmSettings v={v} act={act} notify={notify} go={go} />
        </details>
      )}
      <FilmModels v={v} act={act} ready={ready} />
      <CrewCard v={v} act={act} onWatch={() => setStep('watch')} />
      {film && paidLater.length > 0 && <p className="small dim">{paidLater.length === 1 ? 'One shot is' : `${paidLater.length} shots are`} picked for a paid model. Film it shows {paidLater.length === 1 ? 'its price' : 'their prices'} first, in one confirm, then {paidLater.length === 1 ? 'it films' : 'they film'} through the queue: one take each, final as it is.</p>}
      {b?.sketchError && !film && <p className="small pink">Sketches: {b.sketchError}</p>}
      {!film && notDrawn.length > 0 && (
        <p className="small pink">
          {notDrawn.length === 1 ? 'One panel' : `${notDrawn.length} panels`} couldn’t be sketched: {notDrawn[0].sketchError} The other panels were still drawn.
        </p>
      )}
      {!film && crowded.length > 0 && (
        <p className="small dim">
          {crowded.length === 1 ? 'One shot has' : `${crowded.length} shots have`} more people than {crowded[0].sketchLeftOut.family} takes pictures of, so the rest are drawn from words.
          {roomier && roomier.label !== crowded[0].sketchLeftOut.family && ` ${roomier.label} takes up to ${roomier.maxRefs}: pick it in Draw with.`}
        </p>
      )}
      {!film && drawing && !drawing.keepsFaces && hasFaces && (
        <p className="small dim">
          {keepers.length ? `Sketches are drawn from words, so faces aren’t kept. ${keepers[0].label} keeps them: pick it in Draw with.` : 'No picture model on this PC keeps faces: sketches are drawn from words.'}
        </p>
      )}
      {b?.state === 'done' && !film && b.cutScenes?.length > 0 && (
        <p className="small pink">
          The writer’s answer for scene {b.cutScenes.join(', ')} was cut short, so it may be missing its last moments. Check it, or{' '}
          <button className="link-btn small" onClick={() => act(() => P().breakDown(v.id, { sceneIds: b.cutScenes.map((n) => v.scenes[n - 1]?.id).filter(Boolean), sketch: true }))}>
            plan {b.cutScenes.length === 1 ? 'it' : 'them'} again
          </button>
          .
        </p>
      )}
      {b?.state === 'done' && !film && b.promptErrors > 0 && (
        <p className="small pink">{b.promptErrors === 1 ? 'One shot has' : `${b.promptErrors} shots have`} no prompt yet: the writer’s answer couldn’t be read. Open the shot and press Write the prompt.</p>
      )}
      {b?.state === 'done' && !film && b.restoredLines > 0 && (
        <p className="small dim">
          The writer left out {b.restoredLines === 1 ? 'one line' : `${b.restoredLines} lines`} of your script, so {b.restoredLines === 1 ? 'it has a shot' : 'they have shots'} of {b.restoredLines === 1 ? 'its' : 'their'} own, in a plain medium close-up. Open {b.restoredLines === 1 ? 'it' : 'them'} to change the camera or the action.
        </p>
      )}
      {v.kind === 'ad' && v.scenes.length > 0 && <AdLanes v={v} act={act} characters={characters} face={face} film={film} setStep={setStep} onOpen={(sceneId, shotId) => setOpen({ sceneId, shotId })} onTakes={(id) => setTakes(id)} />}
      {v.kind !== 'ad' && v.scenes.map((sc, k) => (
        <div key={sc.id} className="wiz-scene">
          <div className="wiz-scene-head">
            <span className="wiz-scene-n">Scene {k + 1}</span>
            <span className="wiz-scene-place">
              {sc.location || sc.heading}
              {sc.time ? ` · ${sc.time.toLowerCase()}` : ''}
            </span>
            <span className="mono small dim">{clock(sc.shots.reduce((n, s) => n + s.seconds, 0))}</span>
            {sc.stale && <span className="mono small pink">script changed</span>}
            {film && sc.shots.some((s) => s.prompt && (PAID.includes(shotVideo(v, s).engine) ? !s.projectId && s.state?.status === 'ready' : !s.projectId || s.state?.unsent)) && (
              <button className="link-btn mono small" onClick={() => filmIt(sc.id)}>
                Film this scene
              </button>
            )}
            {film && sc.shots.some((s) => s.state?.retry) && (
              <button className="link-btn mono small" disabled={!!v.filming || !!v.retrying} title="Films this scene’s failed shots again exactly as they were sent" onClick={() => retryFailed(sc.id)}>
                Retry failed
              </button>
            )}
            {film && sc.shots.some(pickable) && (
              <button className="link-btn mono small" onClick={() => finishTonight(sc.id)} title="This scene's picked takes go on Finals, to finish tonight">
                Finish picks tonight
              </button>
            )}
          </div>
          {!film && <SceneTools v={v} sc={sc} k={k} act={act} planning={planning} />}
          <div className="wiz-panels">
            {sc.shots.map((sh, i) => (
              <Panel
                key={sh.id}
                v={v}
                sh={sh}
                n={i + 1}
                film={film}
                ch={characters.find((c) => c.id === sh.character)}
                face={face}
                onClick={() => (film && sh.state.status === 'pick' ? setTakes(sh.id) : setOpen({ sceneId: sc.id, shotId: sh.id }))}
              />
            ))}
            {!film && !planning && (
              <button
                className="wiz-panel wiz-panel-add"
                style={{ '--ratio': ratio(v.aspect) }}
                onClick={async () => {
                  const p = await act(() => P().editShot(v.id, sc.id, sc.shots.at(-1)?.id || null, { add: true, action: '', seconds: 5 }))
                  const added = p?.scenes.find((s) => s.id === sc.id)?.shots.at(-1)
                  if (added) setOpen({ sceneId: sc.id, shotId: added.id })
                }}
              >
                <span className="wiz-panel-frame">+</span>
                <span className="small dim">Add a shot</span>
              </button>
            )}
            {planning && !sc.shots.length && <div className="wiz-panel wiz-panel-ghost" style={{ '--ratio': ratio(v.aspect) }} />}
          </div>
        </div>
      ))}
      {film ? (
        <Foot back={() => setStep('board')} next={() => setStep('watch')} label="Next: watch it" disabled={!t.finished && !t.pick} hint={!t.finished && !t.pick ? 'Film a shot to watch it.' : ''} />
      ) : (
        <Foot back={() => setStep('cast')} next={() => setStep('film')} label="Next: film it" disabled={planning || !all.some((s) => s.prompt)} />
      )}
      {shotAt && <ShotDrawer v={v} fams={fams} notify={notify} go={go} sceneId={open.sceneId} sh={shotAt} act={act} ready={ready} characters={characters} face={face} openShot={openShot} toCreate={filmShotToCreate} film={film} previews={previews} fromSketch={fromSketch} onTakes={() => (setOpen(null), setTakes(shotAt.id))} onClose={() => setOpen(null)} />}
      {takesShot && <Takes v={v} sh={takesShot} act={act} onClose={() => setTakes(null)} onOpen={() => (setTakes(null), setOpen({ sceneId: v.scenes.find((s) => s.shots.some((x) => x.id === takesShot.id)).id, shotId: takesShot.id }))} />}
      {(animatic?.open || (animatic?.making && animatic.voice)) && <Animatic v={v} a={animatic} unvoiced={unvoiced} onVoice={() => playAnimatic(true)} onClose={() => setAnimatic(null)} />}
    </section>
  )
}

// A scene's coverage plan (Slate's twelve, by Sam Wasserman) and its continuity check.
function SceneTools({ v, sc, k, act, planning }) {
  const slate = useSlate()
  const [checking, setChecking] = useState(false)
  const c = sc.continuity
  const check = async () => {
    setChecking(true)
    await act(() => P().continuity(v.id, sc.id), (issues) => (issues?.length ? `${issues.length} continuity ${issues.length === 1 ? 'note' : 'notes'} on scene ${k + 1}.` : `Scene ${k + 1} reads clean.`))
    setChecking(false)
  }
  const plan = slate?.plans.find((p) => p.id === sc.coverage?.id)
  return (
    <>
      <div className="wiz-scene-tools">
        <label className="small dim" title={plan ? plan.description : 'How the scene is covered: the planner\'s own choice, or one of the coverage plans. Changing it plans the scene again.'}>
          Coverage{' '}
          <select value={sc.coverage?.id || ''} disabled={planning || !slate} aria-label={`Coverage for scene ${k + 1}`} onChange={(e) => act(() => P().coverage(v.id, sc.id, e.target.value || null), e.target.value ? 'Coverage set. Plan the changed scene to get its shots.' : 'Coverage set back to the planner\'s choice.')}>
            <option value="">The planner's choice</option>
            {['Shot Coverage', 'Angle Coverage', 'Story'].map((g) => (
              <optgroup key={g} label={g}>
                {(slate?.plans || [])
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} · {p.shots.length} shots
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="link-btn mono small" disabled={checking || planning || sc.shots.filter((s) => s.prompt).length < 2} title="A script supervisor's read of the scene's shots: looks, wardrobe, props, light, time of day, screen sides and how each shot ends against the next" onClick={check}>
          {checking ? 'Checking continuity…' : 'Check continuity'}
        </button>
      </div>
      {c && (
        <div className="wiz-continuity">
          {c.issues.length ? (
            c.issues.map((x, i) => (
              <div key={i} className="wiz-continuity-row">
                <span className={`mono small ${x.severity === 'error' ? 'pink' : 'dim'}`}>{x.severity === 'error' ? 'Fix' : 'Check'}</span>
                <span className="mono small dim">{x.shots.length ? `Shot ${x.shots.join(', ')}` : ''}</span>
                <span className="small">
                  {x.issue} <span className="dim">{x.fix}</span>
                </span>
              </div>
            ))
          ) : (
            <p className="small dim">Continuity reads clean.</p>
          )}
        </div>
      )}
    </>
  )
}

// The animatic in a player: the storyboard as a film, with the lines, before anything is filmed.
function Animatic({ v, a, unvoiced, onVoice, onClose }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wiz-animatic" role="dialog" aria-label="Animatic">
        <div className="modal-head">
          <h3>The animatic · {clock(a.seconds || 0)}</h3>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {a.making ? (
          <p className="mono small busy">Saying the lines in your characters' voices, then making the animatic…</p>
        ) : (
          <video key={`${a.file}${a.at}`} src={`${fileUrl(a.file)}&t=${encodeURIComponent(a.at)}`} controls autoPlay style={{ aspectRatio: ratio(v.aspect) }} />
        )}
        <div className="modal-foot">
          <span className="small dim">
            {a.making ? '' : `${plural(a.shots || 0, 'shot')}, ${a.sketched} with sketches, ${a.voiced} with spoken lines. Too slow or too long? Change shot lengths on the board, then play it again.`}
          </span>
          {!a.making && unvoiced > 0 && (
            <button className="btn btn-small" onClick={onVoice}>
              Say the {plural(unvoiced, 'line')} in their voices
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Panel({ v, sh, n, film, ch, face, onClick }) {
  const st = sh.state
  const [stateLabel, tone] = FILM_STATE[st.status] || FILM_STATE.draft
  // a paid shot in the queue says where it stands (waiting for your OK, or its turn)
  const label = st.status === 'queued' && st.why ? st.why : stateLabel
  const video = film && (st.final || (st.candidates?.length ? st.candidates.find((c) => c.n === (st.picked || st.suggested)) || st.candidates[0] : null))
  // the take reviewer: reviewing now, its pick, or every take needs redoing
  // (a one-take shot, or a finished one, shows the verdict; a shot with takes to pick, the reviewer's pick)
  const verdictChip = { usable: ['✓ Usable', 'ok'], usable_with_fixes: ['⚠ Fixes', 'warn'], redo: ['⚠ Redo', 'bad'] }
  const reviewed = sh.crew?.job && sh.crew.job === st.previewsJob && sh.crew.best
  const crew = !film ? null : v.reviewing?.includes(sh.id) ? ['Reviewing…', 'busy'] : !reviewed ? null : st.status === 'pick' && (st.candidates?.length || 0) > 1 ? (sh.crew.allRedo ? ['⚠ Redo', 'bad'] : [`★ Take ${sh.crew.best}`, sh.crew.verdict === 'usable' ? 'ok' : 'warn']) : ['pick', 'finished'].includes(st.status) ? verdictChip[sh.crew.verdict] || null : null
  return (
    <button className={`wiz-panel ${film ? `film ${st.status}` : ''}`} style={{ '--ratio': ratio(v.aspect) }} onClick={onClick}>
      <span className="wiz-panel-frame">
        {video ? (
          <video src={src(video)} muted loop playsInline preload="metadata" poster={sh.sketch ? fileUrl(sh.sketch) : undefined} onMouseEnter={(e) => e.target.play().catch(() => {})} onMouseLeave={(e) => e.target.pause()} />
        ) : sh.sketch ? (
          <img src={fileUrl(sh.sketch)} alt="" />
        ) : (
          <span className="wiz-panel-blank mono small" title={sh.sketchError || undefined}>{sh.sketchSet ? 'Sketching…' : sh.sketchError ? 'Couldn’t sketch it' : sh.prompt ? 'No sketch yet' : v.breakdown?.state === 'running' ? 'Planning…' : 'No prompt yet'}</span>
        )}
        <span className="wiz-panel-n">{n}</span>
        {sh.slot && <span className="wiz-panel-slot wiz-panel-cont">{sh.slot}</span>}
        <span className="wiz-panel-secs mono">{sh.seconds}s</span>
        <ModelBadge v={v} sh={sh} />
        {sh.continues && (
          <span className="wiz-panel-cont mono" title="Carries straight on from the shot before, as one unbroken take">
            ↳ one take
          </span>
        )}
        {ch && face(ch) && <img className="wiz-panel-face" src={fileUrl(face(ch))} alt={ch.name} title={ch.name} />}
        {film && <span className={`wiz-panel-state ${tone}`}>{st.status === 'pick' ? `${label} · ${st.candidates.length}` : label}</span>}
        {crew && (
          <span className={`crew-chip mono ${crew[1]}`} title="The take reviewer">
            {crew[0]}
          </span>
        )}
      </span>
      <span className="wiz-panel-action">{sh.action || <span className="dim">Say what happens.</span>}</span>
      {sh.line && (
        <span className="wiz-panel-line">
          <b>{nice(sh.speaker) || 'Someone'}:</b> “{sh.line}”
        </span>
      )}
    </button>
  )
}

// "Filmed with" in the shot pop-up: a card for each model, the suggested one marked, a paid one's provider under it, and
// one line saying why it's suggested. Picking films nothing and spends nothing.
const MODEL_CARDS = ['h3', 'ltx', 'magi2', 'seedance', 'happywan', 'kling45', 'muse2']
// canUse's reason, in three or four words for a greyed card
const shortWhy = (why = '') => (/continue/i.test(why) ? 'Can’t carry a take on' : /set up|provider/i.test(why) ? 'Add a provider first' : /or longer/i.test(why) ? 'Needs 4 s or more' : /up to/i.test(why) ? 'Too long for it' : 'Not for this shot')
function ShotModel({ v, sc, sh, ready, edit, act, sceneId }) {
  const cur = shotVideo(v, sh)
  const g = suggest(v, sc, sh, { ready })
  // "reason: Model, price on provider" → the reason
  const reason = g.why.includes(': ') ? g.why.slice(0, g.why.lastIndexOf(': ')) : g.why
  const [writing, setWriting] = useState(false)
  const rewrite = String(sh.prompt || '').trim() && (sh.promptFor || 'h3') !== promptTarget(v, sh)
  // a paid card picks the provider it's on, else the suggested one, else the first that's set up
  const payerFor = (engine) => (cur.engine === engine && cur.payer) || (g.engine === engine && g.payer) || ROUTES[engine].find((p) => ready(p)) || ROUTES[engine][0]
  const pick = (engine, payer = null) => edit({ video: { engine, payer: PAID.includes(engine) ? payer || payerFor(engine) : null } })
  // where a model with no per-take price runs: this PC (free) or the cloud GPU (billed by the second), #113
  const place = useRenderPlace()
  return (
    <div className="shot-models-step">
      <div className="shot-models" role="radiogroup" aria-label="Video model for this shot">
        {MODEL_CARDS.map((engine) => {
          const paid = PAID.includes(engine)
          const payer = paid ? payerFor(engine) : null
          const ok = canUse(v, sc, sh, engine, null, { ready })
          const on = cur.engine === engine
          const price = paid ? aboutPrice(engine, payer, sh.seconds) : null
          return (
            <button key={engine} type="button" role="radio" aria-checked={on} disabled={!ok.ok} title={ok.why || ok.warn || ''} className={`shot-model ${on ? 'on' : ''} ${paid ? 'paid' : ''} ${g.engine === engine ? 'suggested' : ''}`} onClick={() => !on && pick(engine, payer)}>
              {g.engine === engine && <span className="shot-model-tag mono">✦ Suggested</span>}
              <span className="shot-model-name">{NAMES[engine]}</span>
              <span className="shot-model-sub small" title={!ok.ok || paid ? undefined : place.title}>{!ok.ok ? shortWhy(ok.why) : paid ? priceWords(price) : place.label}</span>
            </button>
          )
        })}
      </div>
      {PAID.includes(cur.engine) && (
        <div className="shot-model-payers" role="radiogroup" aria-label="Pays with">
          {ROUTES[cur.engine].map((p) => {
            const ok = ready(p) && canUse(v, sc, sh, cur.engine, p).ok
            return (
              <button key={p} type="button" role="radio" aria-checked={cur.payer === p} disabled={!ok} className={`shot-payer small ${cur.payer === p ? 'on' : ''}`} onClick={() => cur.payer !== p && edit({ video: { engine: cur.engine, payer: p } })}>
                {PAYERS[p]} · {priceWords(aboutPrice(cur.engine, p, sh.seconds))}
              </button>
            )
          })}
        </div>
      )}
      <p className="small shot-model-why">
        <span className="shot-model-spark">✦</span> {reason.charAt(0).toUpperCase() + reason.slice(1)}.{' '}
        {(g.engine !== cur.engine || (g.payer && g.payer !== cur.payer)) && (
          <button className="link-btn mono small" onClick={() => edit({ video: { engine: g.engine, payer: g.payer, by: 'suggestion' } })}>
            Use {NAMES[g.engine]}
          </button>
        )}
      </p>
      {PAID.includes(cur.engine) && <p className="small dim">One take, final as it is. Film it shows its price first, and it films through the queue once you OK it.</p>}
      {rewrite && (
        <p className="small">
          <button className="link-btn mono small" disabled={writing} onClick={async () => (setWriting(true), await act(() => P().writePrompt(v.id, sceneId, sh.id), `Prompt written for ${NAMES[promptTarget(v, sh)]}.`), setWriting(false))}>
            {writing ? 'Writing…' : `Write the prompt for ${NAMES[promptTarget(v, sh)]}`}
          </button>
        </p>
      )}
    </div>
  )
}

// A shot, opened from the board: a pop-up in five short steps (What happens, Who's in it, Camera, Filmed with,
// Fine-tune), one question at a time, with its sketch or take on top and its actions beside it.
const SHOT_ICONS = { what: 'idea', who: 'cast', camera: 'camera', model: 'models', fine: 'tune' }
const SHOT_STEPS = [
  ['what', 'What happens'],
  ['who', 'Who’s in it'],
  ['camera', 'Camera'],
  ['model', 'Filmed with'],
  ['fine', 'Fine-tune']
]
function ShotDrawer({ v, fams, notify, go, sceneId, sh, act, ready, characters, face, openShot, toCreate, film, previews, fromSketch, onTakes, onClose }) {
  const [changed, setChanged] = useState(false)
  const slate = useSlate()
  const [working, setWorking] = useState('')
  const sc = v.scenes.find((s) => s.id === sceneId)
  const i = sc.shots.findIndex((s) => s.id === sh.id)
  const edit = (patch, text = true) => (text && setChanged(true), act(() => P().editShot(v.id, sceneId, sh.id, patch)))
  // the props this shot shows (its words name them, or the person added them), and a click to add or take one off
  // (GitHub #119): the choice is kept on the shot, so a missed match is easy to fix
  const inShot = shotProps(v.props, sh)
  const toggleProp = (name, on) => {
    const without = (list) => (list || []).filter((n) => n.toLowerCase() !== name.toLowerCase())
    edit({ propsIn: on ? without(sh.propsIn) : [...without(sh.propsIn), name], propsOut: on ? [...without(sh.propsOut), name] : without(sh.propsOut) }, false)
  }
  const st = sh.state
  const named = [...new Set([...v.cast.map((c) => c.as), ...sc.elements.filter((e) => e.type === 'dialogue').map((e) => e.who)])]
  // the writer may give the speaker in another case ("TESS"): show it as the script's name
  const speaker = sh.speaker ? named.find((s) => first(s) === first(sh.speaker)) || sh.speaker : ''
  const speakers = speaker && !named.includes(speaker) ? [...named, speaker] : named
  const busy = (what, fn) => async () => (setWorking(what), await fn(), setWorking(''))
  // the staging board, and the scene's last staged shot before this one (for the line between two people)
  const [board, setBoard] = useState(!!sh.stage)
  const before = sc.shots.slice(0, i).reverse().find((s) => s.stage)?.stage || null
  const [step, setStepAt] = useState(0)
  const [cinema, setCinema] = useState(false)
  const [dir, setDir] = useState(1)
  const goStep = (k) => {
    const n = Math.max(0, Math.min(SHOT_STEPS.length - 1, k))
    setDir(n >= step ? 1 : -1)
    setStepAt(n)
  }
  const last = SHOT_STEPS.length - 1
  const paidNow = PAID.includes(shotVideo(v, sh).engine)
  // a commercial's shot: its lane (adbrief.js beatsOf)
  const adShots = v.kind === 'ad' ? v.scenes.flatMap((x) => x.shots) : []
  const adBeat = v.kind === 'ad' ? beatsOf(adShots, v.ad)[adShots.findIndex((x) => x.id === sh.id)] : null
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const voiceOf = characters.find((c) => c.id === sh.character)
  const body = {
    what: (
      <>
        {v.kind === 'ad' && (
          <div className="wiz-field">
            <span className="shot-q">Which part of the ad?</span>
            <span className="shot-chips">
              {AD_BEATS.map((bt) => (
                <button key={bt.id} type="button" className={`shot-chip small ad-beat-chip b-${bt.id} ${adBeat === bt.id ? 'on' : ''}`} onClick={() => adBeat !== bt.id && edit({ beat: bt.id }, false)}>
                  {bt.name}
                </button>
              ))}
            </span>
          </div>
        )}
        <label className="wiz-field">
          <span className="shot-q">What do we see?</span>
          <textarea rows={4} defaultValue={sh.action} placeholder="Tess lifts the bowl off the wheel and turns it in the light." onBlur={(e) => e.target.value !== sh.action && edit({ action: e.target.value })} />
          <MicButton />
        </label>
        <label className="wiz-field">
          <span className="shot-q">How does it end?</span>
          <span className="shot-hint small">The next shot starts here.</span>
          <textarea rows={2} defaultValue={sh.ends || ''} placeholder="Tess holds the bowl in both hands, now looking at Theo." onBlur={(e) => e.target.value !== (sh.ends || '') && edit({ ends: e.target.value })} />
        </label>
      </>
    ),
    who: (
      <>
        <label className="wiz-field">
          <span className="shot-q">Who’s the character?</span>
          <select value={sh.character || 'none'} onChange={(e) => edit({ character: e.target.value })}>
            <option value="none">No preset (anyone made up keeps their drawn face)</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="wiz-field">
          <span className="shot-q">Does anyone speak?</span>
          <select value={speaker} onChange={(e) => edit({ speaker: e.target.value, ...(e.target.value ? {} : { line: '' }) })}>
            <option value="">No one</option>
            {speakers.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        {speaker && (
          <label className="wiz-field shot-grow">
            <span className="shot-hint small">What {speaker} says, word for word</span>
            <input defaultValue={sh.line} placeholder="Exact words" onBlur={(e) => e.target.value !== sh.line && edit({ line: e.target.value })} />
          </label>
        )}
        {sh.voiceLine && (
          <div className="wiz-field shot-grow">
            <span className="shot-hint small">{sh.voiceLine.recorded ? `Recorded (${sh.voiceLine.recorded})` : `In ${voiceOf?.name.split(' ')[0] || 'their'}'s voice`}</span>
            <audio key={sh.voiceLine.file} src={fileUrl(sh.voiceLine.file)} controls preload="none" />
            <span className="wiz-line-again">
              {sh.voiceLine.heard != null && <span className="mono small dim">Heard: “{sh.voiceLine.heard}”</span>}
              {voiceOf?.voiceId && (
                <button className="link-btn mono small" disabled={!!working} onClick={busy('speak', () => act(() => P().speak(v.id, sh.id, { again: true }), 'A new take of the line. Film new takes to use it.'))}>
                  {working === 'speak' ? 'Saying it…' : sh.voiceLine.recorded ? 'Use their voice instead' : 'Say it again'}
                </button>
              )}
            </span>
          </div>
        )}
        {(speaker || sh.line) && (
          <span className="wiz-line-again">
            <button
              className="link-btn mono small"
              disabled={!!working}
              title="A recording of the line (your own voice, an actor, a take from elsewhere). The shot lip-syncs to it."
              onClick={busy('record', async () => {
                const files = await window.ivstudio.files.pick('audio')
                const file = (Array.isArray(files) ? files : [files]).filter(Boolean)[0]
                if (file) await act(() => P().useRecording(v.id, sh.id, file.path || file), (r) => `The recording is the line${r?.heard ? `: heard “${r.heard}”` : ''}. Film new takes to use it.`)
              })}
            >
              {working === 'record' ? 'Reading the recording…' : sh.voiceLine?.recorded ? 'Use another recording' : '♪ Use a recording of the line'}
            </button>
          </span>
        )}
        {sh.line && sh.speech && (
          <div className="wiz-field shot-grow">
            <label className="small" title="Locked recording: the line's recording is locked into the sound and the shot lip-syncs to it. Voice sample as reference: the speaker's voice sample guides how they sound, H3 says the line from the prompt, and the take keeps its own sound.">
              <span className="dim">The line </span>
              <select value={sh.lineMode || ''} onChange={(e) => edit({ lineMode: e.target.value || null })} aria-label="How this shot's line is used">
                <option value="">As the film says ({(v.settings?.lineMode || 'locked') === 'sample' ? 'voice sample' : 'locked recording'})</option>
                <option value="locked">Locked recording</option>
                <option value="sample">Voice sample as reference</option>
              </select>
            </label>
            {sh.speech.noSample && <span className="small warn-text">{speaker || 'The speaker'} has no voice sample yet, so this shot films as before. Give them one on their card in Cast.</span>}
            {sh.speech.warnings.map((w) => (
              <span key={w} className="small warn-text">
                {w}
              </span>
            ))}
          </div>
        )}
        <div className="wiz-field">
          <span className="wiz-field-head">
            <span className="shot-q">Where do they stand?</span>
            <button className={`link-btn mono small ${board ? 'pink' : ''}`} onClick={() => setBoard(!board)}>
              {board ? 'Hide the board' : sh.stage ? 'Open the board' : 'Draw it on a board'}
            </button>
          </span>
          {board && <StageBoard stage={sh.stage} names={named} start={sh.characters} before={before} onChange={(stage) => edit({ stage })} />}
          {board && needsPrevis(sh.stage) && <span className="shot-hint small">The camera arcs, so H3 follows a grey previs of the move.</span>}
          <textarea key={`st${sh.staging}`} rows={2} defaultValue={sh.staging || ''} placeholder="Tess screen-left at the wheel, facing right." onBlur={(e) => e.target.value !== (sh.staging || '') && edit({ staging: e.target.value })} />
        </div>
      </>
    ),
    camera: (
      <>
        <div className="wiz-field">
          <span className="shot-q">How does the camera see it?</span>
          <span className="shot-chips">
            {CAMERAS.map((c) => (
              <button key={c} type="button" className={`shot-chip small ${sh.camera === c ? 'on' : ''}`} onClick={() => sh.camera !== c && edit({ camera: c })}>
                {c}
              </button>
            ))}
          </span>
          <input key={`cam${sh.camera}`} defaultValue={sh.camera} placeholder="Or say it in your own words" aria-label="Camera" onBlur={(e) => e.target.value !== sh.camera && edit({ camera: e.target.value })} />
        </div>
        <div className="wiz-field">
          <span className="shot-q">Any cinematography for this shot?</span>
          <span className="shot-hint small">{v.look?.setups?.length ? `On top of the film’s look: ${v.look.setups.map((x) => x.label).join(', ')}.` : 'Film stock, lens, light, a move or a mood, each with a picture.'}</span>
          <CinemaChips value={sh.setups || []} onChange={(setups) => edit({ setups })} onOpen={() => setCinema(true)} label={sh.setups?.length ? 'Add more' : 'Choose it'} />
        </div>
        <label className="wiz-field">
          <span className="shot-q">
            How long? <span className="mono shot-secs">{sh.seconds} s</span>
          </span>
          <input type="range" min={3} max={10} step={1} defaultValue={sh.seconds} onMouseUp={(e) => Number(e.target.value) !== sh.seconds && edit({ seconds: Number(e.target.value) }, false)} onKeyUp={(e) => Number(e.target.value) !== sh.seconds && edit({ seconds: Number(e.target.value) }, false)} onTouchEnd={(e) => Number(e.target.value) !== sh.seconds && edit({ seconds: Number(e.target.value) }, false)} />
        </label>
        {i > 0 && (
          <label className="wiz-check shot-toggle" title="This shot films on from the end of the shot before it, as one unbroken take: no cut. Film and pick the shot before first.">
            <input type="checkbox" checked={!!sh.continues} onChange={(e) => edit({ continues: e.target.checked }, false)} /> Carry straight on from shot {i}, no cut
          </label>
        )}
      </>
    ),
    model: <ShotModel v={v} sc={sc} sh={sh} ready={ready} edit={(patch) => edit(patch, false)} act={act} sceneId={sceneId} />,
    fine: (
      <>
        <div className="wiz-field">
          <span className="shot-q">The prompt</span>
          <textarea className="prompt" rows={8} defaultValue={sh.prompt} key={sh.prompt} onBlur={(e) => e.target.value !== sh.prompt && edit({ prompt: e.target.value }, false)} />
          <MicButton />
          <PromptTools
            prompt={sh.prompt}
            writer={slate?.writer}
            disabled={!!working}
            run={({ tool, note }) => act(() => P().rework(v.id, sceneId, sh.id, { tool, note }))}
            variants={() => P().variants(v.id, sceneId, sh.id)}
            onUse={(prompt, why) => act(() => P().setPrompt(v.id, sceneId, sh.id, prompt, why))}
            history={sh.history || []}
            onRestore={(index) => act(() => P().restorePrompt(v.id, sceneId, sh.id, index), 'The earlier prompt is back.')}
          />
        </div>
        <div className="shot-fine-row">
          <label className="wiz-field wiz-seed" title="The same seed films the same takes again. Empty: a new one each time.">
            <span className="shot-hint small">Seed</span>
            <input type="number" min={0} key={`seed${sh.seed ?? ''}`} defaultValue={sh.seed ?? ''} placeholder="New each time" onBlur={(e) => String(e.target.value) !== String(sh.seed ?? '') && edit({ seed: e.target.value === '' ? null : Number(e.target.value) }, false)} />
          </label>
          {/* GitHub #35: every one of Create's controls for this shot; its takes come back here */}
          {sh.prompt && toCreate && !['rendering', 'finishing'].includes(st.status) && (
            <button
              className="btn btn-small wiz-to-create"
              disabled={!!working}
              title="Opens Create with everything Film it would use. Change anything there; the takes come back to this storyboard."
              onClick={busy('create', async () => {
                const r = await act(() => P().createRequest(v.id, sh.id, { previews, fromSketch }))
                if (r?.projectId) toCreate(r)
              })}
            >
              {working === 'create' ? 'Getting it ready…' : 'Open in Create'}
            </button>
          )}
        </div>
      </>
    )
  }
  return (
    <div className="modal-backdrop shot-pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shot-pop" role="dialog" aria-modal="true" aria-label={`Scene ${v.scenes.indexOf(sc) + 1}, shot ${i + 1}`}>
        <div className="shot-pop-head">
          <span className="wiz-scene-n">
            Scene {v.scenes.indexOf(sc) + 1} · Shot {i + 1}
          </span>
          <span className="shot-pop-tools">
            <button className="lora-chip-x" aria-label="Move this shot earlier" title="Earlier" disabled={i === 0} onClick={() => edit({ move: -1 }, false)}>
              ‹
            </button>
            <button className="lora-chip-x" aria-label="Move this shot later" title="Later" disabled={i === sc.shots.length - 1} onClick={() => edit({ move: 1 }, false)}>
              ›
            </button>
            <button className="link-btn mono small pink" onClick={async () => (await ask({ title: 'Remove this shot?', message: 'Anything filmed for it stays in Shots and the Library.', confirm: 'Remove it' })) && (await edit({ remove: true }, false), onClose())}>
              Remove
            </button>
            <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </span>
        </div>
        <div className="shot-pop-top">
          <div className="shot-pop-frame" style={{ aspectRatio: ratio(v.aspect) }}>
            {film && st.final ? <video src={src(st.final)} controls preload="metadata" /> : sh.sketch ? <img src={fileUrl(sh.sketch)} alt="" /> : <span className="mono small dim">{sh.sketchSet ? 'Sketching…' : 'No sketch yet'}</span>}
            <ModelBadge v={v} sh={sh} />
          </div>
          <div className="shot-pop-acts">
            {film ? (
              <>
                {sh.prompt && !['rendering', 'finishing', 'queued'].includes(st.status) && !paidNow && (
                  <button className="btn btn-small btn-primary" onClick={() => act(() => track(P().render(v.id, sh.id, { previews, fromSketch }), { open: { page: 'project', id: v.id }, what: 'shot' }), `Filming ${previews} takes.`)}>
                    {sh.projectId ? 'Film new takes' : 'Film this shot'}
                  </button>
                )}
                {paidNow && sh.prompt && !['rendering', 'finishing', 'queued'].includes(st.status) && (
                  <button
                    className="btn btn-small btn-primary"
                    onClick={() =>
                      act(
                        async () => {
                          const r = await P().queuePaid(v.id, { shotIds: [sh.id] })
                          if (!r.items.length) throw new Error(r.held[0]?.why || 'It couldn’t be lined up.')
                          return (await confirmPaid(r.items)) ? 'Lined up in the queue: it films when its turn comes (the render tray).' : 'Nothing was filmed.'
                        },
                        (said) => said
                      )
                    }
                  >
                    {sh.projectId ? 'Film it again · paid' : 'Film this shot · paid'}
                  </button>
                )}
                {st.status === 'queued' && st.why && <span className="small dim">In the queue: {st.why.charAt(0).toLowerCase() + st.why.slice(1)}.</span>}
                {st.candidates?.length > 0 && (
                  <button className="btn btn-small" onClick={onTakes}>
                    See the takes
                  </button>
                )}
                {sh.projectId && (
                  <button className="link-btn mono small" onClick={() => openShot(sh.projectId)}>
                    Open in Shots ›
                  </button>
                )}
              </>
            ) : (
              <>
                <button className="btn btn-small" disabled={!!working || !sh.action} onClick={busy('sketch', () => act(() => P().sketch(v.id, { shotIds: [sh.id] }), 'Sketching the panel.'))}>
                  {sh.sketch ? 'Redraw the sketch' : 'Sketch it'}
                </button>
                <button className="btn btn-small" disabled={!!working || !sh.action} onClick={busy('prompt', () => act(() => P().writePrompt(v.id, sceneId, sh.id), 'Prompt rewritten.'))}>
                  {working === 'prompt' ? 'Writing…' : sh.prompt ? 'Rewrite the prompt' : 'Write the prompt'}
                </button>
              </>
            )}
            {st.error && <p className="small pink">{st.error}</p>}
            {!film && sh.sketchError && !sh.sketch && !sh.sketchSet && <p className="small pink">Not sketched: {sh.sketchError}</p>}
            {!film && sh.sketchEnNote && <p className="small dim">{sh.sketchEnNote}</p>}
            {!film && sh.sketchLeftOut?.names?.length > 0 && (
              <p className="small dim">
                Drawn from words: {sh.sketchLeftOut.names.join(', ')}. {sh.sketchLeftOut.family} takes {sh.sketchLeftOut.max} {sh.sketchLeftOut.max === 1 ? 'picture' : 'pictures'}.
              </p>
            )}
            {!film && <ShotPictureLoras v={v} sh={sh} fam={sketchModel(v, fams)?.fam || null} auto={!!sketchModel(v, fams)?.auto} fams={fams} notify={notify} go={go} edit={edit} />}
            {(v.props || []).length > 0 && (
              <div className="shot-pop-props" title="The props this shot shows: their pictures go into its sketch and its shot. Click one to add it or take it off.">
                <span className="mono small dim">Props</span>
                {v.props.map((x) => {
                  const on = inShot.some((y) => y.name === x.name)
                  return (
                    <button key={x.id || x.name} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggleProp(x.name, on)}>
                      {x.name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
        {(changed || sh.sketchStale) && (
          <div className="wiz-drawer-note shot-pop-note">
            <span className="small">{sh.sketchStale ? 'The sketch is older than the shot. Update both?' : 'You changed the shot. Update its prompt and sketch?'}</span>
            <button
              className="btn btn-small btn-primary"
              disabled={!!working}
              onClick={busy('update', async () => {
                await act(() => P().writePrompt(v.id, sceneId, sh.id))
                await act(() => P().sketch(v.id, { shotIds: [sh.id] }))
                setChanged(false)
              })}
            >
              {working === 'update' ? 'Updating…' : 'Update them'}
            </button>
          </div>
        )}
        <nav className="shot-steps" role="tablist" aria-label="Steps">
          {SHOT_STEPS.map(([id, label], k) => (
            <button key={id} type="button" role="tab" aria-selected={k === step} className={`shot-step ${k === step ? 'on' : ''} ${k < step ? 'done' : ''}`} onClick={() => goStep(k)}>
              <span className="shot-step-n" aria-label={k < step ? 'done' : `step ${k + 1}`}>
                <WizIcon name={k < step ? 'check' : SHOT_ICONS[id]} size={14} />
              </span>
              <span className="shot-step-label">{label}</span>
            </button>
          ))}
        </nav>
        <span className="shot-step-now" aria-hidden="true">
          {step + 1} · {SHOT_STEPS[step][1]}
        </span>
        <div key={step} className={`shot-pop-body ${dir > 0 ? 'fwd' : 'back'}`} role="tabpanel" aria-label={SHOT_STEPS[step][1]}>
          {body[SHOT_STEPS[step][0]]}
        </div>
        {cinema && <CinemaPicker value={sh.setups || []} onChange={(setups) => edit({ setups })} onClose={() => setCinema(false)} />}
        <div className="shot-pop-foot">
          <button className="btn btn-small" disabled={step === 0} onClick={() => goStep(step - 1)}>
            ‹ Back
          </button>
          <span className="shot-dots" aria-hidden="true">
            {SHOT_STEPS.map(([id], k) => (
              <span key={id} className={k === step ? 'on' : ''} />
            ))}
          </span>
          {step < last ? (
            <button className="btn btn-small btn-primary" onClick={() => goStep(step + 1)}>
              Next: {SHOT_STEPS[step + 1][1]} ›
            </button>
          ) : (
            <button className="btn btn-small btn-primary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// A shot's takes side by side; picking one finishes it at 2 MP.
function Takes({ v, sh, act, onClose, onOpen }) {
  const st = sh.state
  const [busy, setBusy] = useState(false)
  const reviewingNow = v.reviewing?.includes(sh.id)
  const sceneId = v.scenes.find((s) => s.shots.some((x) => x.id === sh.id))?.id
  // the reviewer's problems, as one note for the writer, when its pick still needs fixing
  const reviews = Object.entries(st.reviews || {}).filter(([k]) => /^\d+$/.test(k))
  const best = st.reviews?.[String(st.suggested)]
  const notes = best && best.verdict !== 'usable' ? [...new Set(reviews.flatMap(([, r]) => (r.issues || []).filter((x) => x.unmet).map((x) => x.what)))].slice(0, 5).join(' ') : ''
  const fixWhy = best?.fix?.why || ''
  const rewrite = async () => {
    setBusy(true)
    await act(() => P().rework(v.id, sceneId, sh.id, { tool: 'note', note: `Fix what the take reviewer found: ${notes} ${fixWhy}`.trim() }), 'The prompt was written again with the reviewer’s notes. Film it again to see.')
    setBusy(false)
  }
  const reviewAgain = async () => {
    setBusy(true)
    await act(() => P().review(v.id, sh.id), (r) => (r?.best ? `The reviewer picks take ${r.best.n}.` : 'Reviewed.'))
    setBusy(false)
  }
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wiz-takes" role="dialog" aria-label="Pick a take">
        <div className="modal-head">
          <h2>Pick a take</h2>
          <span className="small dim">{sh.action}</span>
        </div>
        <div className="wiz-takes-row">
          {(st.candidates || []).map((c) => {
            const r = st.reviews?.[String(c.n)]
            const [word, tone] = r ? VERDICT[r.verdict] || VERDICT.usable_with_fixes : []
            return (
              <figure key={c.n} className={`${st.picked === c.n ? 'on' : ''} ${st.suggested === c.n ? 'crew-pick' : ''}`}>
                {st.suggested === c.n && <span className="crew-pick-tag mono">★ The reviewer’s pick</span>}
                <video src={src(c)} controls loop playsInline preload="metadata" style={{ aspectRatio: ratio(v.aspect) }} />
                {r && (
                  <div className="crew-verdict">
                    <span className={`crew-badge ${tone}`}>{word}</span>
                    {(r.issues || []).slice(0, 3).map((x, k) => (
                      <p key={k} className="small">
                        <span className="mono dim">
                          {x.from}–{x.to}s
                        </span>{' '}
                        {x.what}
                      </p>
                    ))}
                    {!r.issues?.length && r.works?.[0] && <p className="small dim">{r.works[0]}</p>}
                  </div>
                )}
                <button className="btn btn-primary" disabled={st.status === 'finishing'} onClick={() => act(() => track(P().finish(v.id, sh.id, c.n), { open: { page: 'project', id: v.id }, what: 'shot' }), `Finishing take ${c.n} in full quality.`).then(onClose)}>
                  Use take {c.n}
                </button>
                {!PAID.includes(st.engine) && (
                  <button className="btn btn-small film-tonight" disabled={st.status === 'finishing'} title="Finish this take in full quality tonight (Finals in the render tray). Nothing renders yet." onClick={() => act(() => P().finishTonight(v.id, { shotId: sh.id, candidate: c.n }), tonightWords).then(onClose)}>
                    Finish tonight
                  </button>
                )}
              </figure>
            )
          })}
        </div>
        {notes && (
          <div className="crew-notes">
            <span className="small">
              <b>The reviewer:</b> {sh.crew?.allRedo ? 'none of these takes is right.' : 'the takes have problems worth fixing.'} {fixWhy}
            </span>
            <button className="btn btn-small" disabled={busy} onClick={rewrite}>
              {busy ? 'Writing…' : '✦ Write it again with these notes'}
            </button>
          </div>
        )}
        <div className="modal-foot">
          <span className="small dim">{st.reviews ? 'The reviewer looked at each take against its prompt and the art department’s look.' : 'None of them right? Open the shot to change it, say the line again or film new takes.'}</span>
          <span className="wiz-takes-acts">
            {st.candidates?.length > 0 && (
              <button className="btn" disabled={busy || reviewingNow} onClick={reviewAgain}>
                {reviewingNow ? 'Reviewing…' : st.reviews ? 'Review again' : 'Review the takes'}
              </button>
            )}
            <button className="btn" onClick={onOpen}>
              Open the shot
            </button>
            <button className="btn" onClick={onClose}>
              Close
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}

// ---------- 6 · Watch ----------
function Watch({ v, act, openEdit, setStep, notify }) {
  // a vertical commercial: where TikTok, Reels and Shorts cover the picture with their own buttons and captions
  const vertical = v.kind === 'ad' && v.aspect === '9:16'
  const [safe, setSafe] = useState(false)
  const shots = v.scenes.flatMap((s) => s.shots)
  const pieces = shots.map((sh) => {
    const st = sh.state
    const take = st.final || (st.candidates?.length ? st.candidates.find((c) => c.n === (st.picked || st.suggested)) || st.candidates[0] : null)
    return { sh, take, final: !!st.final }
  })
  const playable = pieces.filter((p) => p.take)
  const [at, setAt] = useState(0)
  const [exporting, setExporting] = useState(false)
  const cur = playable[at]
  const previewsOnly = playable.filter((p) => !p.final).length
  // the editor's cut, when there is one and the takes haven't changed since, is the film: saving and fine-tuning use
  // it as it is instead of putting the whole takes back end to end
  const ed = v.editor?.rounds?.length && !editorStale(v, v.editor) ? v.editor : null
  const [show, setShow] = useState('editor')
  const cut = () => (ed ? Promise.resolve({ editId: ed.editId }) : act(() => P().roughCut(v.id)))
  async function exportFilm() {
    setExporting(true)
    try {
      const r = ed ? { editId: ed.editId } : await P().roughCut(v.id)
      const file = await window.ivstudio.edits.export(r.editId)
      notify(`Saved ${file}`, 'info')
      window.ivstudio.files.reveal(file).catch(() => {})
    } catch (err) {
      notify(err.message)
    }
    setExporting(false)
  }
  if (!playable.length)
    return (
      <section className="wiz-page">
        <div className="wiz-working">
          <h2 className="wiz-q">Nothing filmed yet</h2>
          <p className="wiz-help">Film a few shots and they play here in order.</p>
          <button className="btn btn-primary" onClick={() => setStep('film')}>
            Go to Film it
          </button>
        </div>
      </section>
    )
  const edView = ed && show === 'editor'
  return (
    <section className="wiz-page wide">
      <EditorCard v={v} act={act} />
      {ed && (
        <div className="segmented ed-switch" role="tablist" aria-label="What plays">
          <button role="tab" aria-selected={show === 'editor'} className={show === 'editor' ? 'on' : ''} onClick={() => setShow('editor')}>
            The editor's cut
          </button>
          <button role="tab" aria-selected={show === 'takes'} className={show === 'takes' ? 'on' : ''} onClick={() => setShow('takes')}>
            The takes in order
          </button>
        </div>
      )}
      <div className="wiz-watch" style={{ '--ratio': ratio(v.aspect) }}>
        {edView ? (
          <video key={ed.file} className="wiz-watch-video" src={fileUrl(ed.file)} controls playsInline />
        ) : (
          <video key={cur.take.path || cur.take.url} className="wiz-watch-video" src={src(cur.take)} autoPlay={at > 0} controls playsInline onEnded={() => at + 1 < playable.length && setAt(at + 1)} />
        )}
        {safe && (
          <span className="wiz-safe" aria-hidden="true">
            <span className="wiz-safe-top" />
            <span className="wiz-safe-side" />
            <span className="wiz-safe-bottom" />
          </span>
        )}
      </div>
      <div className="wiz-strip">
        {pieces.map((p) => {
          const k = playable.indexOf(p)
          return (
            <button key={p.sh.id} className={`wiz-strip-cell ${k === at ? 'on' : ''} ${p.take ? (p.final ? 'final' : 'preview') : 'missing'}`} style={{ flexGrow: p.sh.seconds }} disabled={!p.take} onClick={() => setAt(k)} title={p.sh.action}>
              {p.sh.sketch && <img src={fileUrl(p.sh.sketch)} alt="" />}
            </button>
          )
        })}
      </div>
      <p className="mono small dim">
        {playable.length} of {plural(shots.length, 'shot')} filmed · {clock(playable.reduce((n, p) => n + p.sh.seconds, 0))}
        {previewsOnly > 0 ? ` · ${plural(previewsOnly, 'shot')} still a quick preview: pick its take on Film it to finish it` : ''}
      </p>
      <div className="wiz-watch-acts">
        {vertical && (
          <button className={`wiz-switch small ${safe ? 'on' : ''}`} role="switch" aria-checked={safe} onClick={() => setSafe(!safe)} title="Where TikTok, Reels and Shorts put their buttons and captions: keep faces, the product and words out of the shaded parts">
            <span className="wiz-switch-knob" aria-hidden="true" />
            Safe zones
          </button>
        )}
        <button className="btn btn-primary" disabled={exporting} onClick={exportFilm}>
          {exporting ? 'Saving the film…' : 'Save the film as a video'}
        </button>
        <button
          className="btn"
          onClick={async () => {
            const r = await cut()
            if (r?.editId) openEdit(r.editId)
          }}
        >
          Fine-tune in the editor
        </button>
        <span className="small dim">The editor is where you add music, titles and trims.</span>
      </div>
      <Foot back={() => setStep('film')} />
    </section>
  )
}
