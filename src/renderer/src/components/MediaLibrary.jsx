import { useEffect, useMemo, useRef, useState } from 'react'
import { useSelection } from '../selection'
import { media } from '../media'
import { libLabel } from './ProjectFiles'
import Stage from './Stage'
import Help from './Help'
import QuickBar from './AudioQuick'
import { fileUrl } from './edit/model'
import Loading from './Loading'
import { dayGroup, groupBy, WHEN, inWhen, Chips, Near, useMore, Groups } from './ShelfKit'
import { FiltersButton, Group, RunsLegend, StartChips, UseItPanel } from './PageKit'
import { askAgent, useAgentName } from './ChatPanel'
import { ask } from './Confirm'
import { deleteChoices, reuseKind } from '../libraryactions'
import { deleteMany, SelectBar, SelectButton, selectProps, Tick, useMultiSelect } from './MultiSelect'

// Everything made in IV Studio in one place: shot, sequence and Replace renders, Edit exports, pictures
// (Create -> Image), songs and voice lines. The takes of one shot (its previews and finals), of one sequence or of one edit are a single
// tile; clicking it opens a viewer that plays them big and steps through every version.
const FILTERS = [
  ['all', 'All'],
  ['video', 'Videos'],
  ['image', 'Images'],
  ['music', 'Music'],
  ['voice', 'Voice lines']
]
const src = (file) => (file.path ? fileUrl(file.path) : media(file.url))
// a provider's render not downloaded yet (providerlib.js): its small picture, and where its download is
const PROVIDER_STATE = { remote: 'Not downloaded', waiting: 'Waiting to download', downloading: 'Downloading…', failed: 'Download failed' }
const remoteWord = (item) => PROVIDER_STATE[item.provider?.status] || 'Not downloaded'
const download = (item, notify) => window.ivstudio.library.download(item.provider.key).catch((err) => notify?.(err.message))
const secs = (d) => (d ? (d >= 60 ? `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}` : `${Math.round(d)}s`) : null)
const day = (at) => (at ? new Date(at).toLocaleDateString() : '')

// Items grouped into sets (a shot, a sequence, an edit), best version first, newest set first.
export function toSets(items) {
  const map = new Map()
  for (const i of items) {
    const k = i.set || i.key
    if (!map.has(k)) map.set(k, { key: k, name: i.setName || i.label, group: i.group, type: i.type, items: [] })
    map.get(k).items.push(i)
  }
  const sets = [...map.values()]
  for (const s of sets) {
    s.items.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || String(b.at).localeCompare(String(a.at)))
    s.at = s.items.reduce((m, i) => (String(i.at) > m ? String(i.at) : m), '')
    s.cover = s.items[0]
  }
  return sets.sort((a, b) => b.at.localeCompare(a.at))
}

// Pictures and videos sit in a frame of their own shape, as big as the stage allows (see .viewer-frame).
function Player({ item }) {
  const [ar, setAr] = useState(null)
  useEffect(() => setAr(null), [item.key])
  const frame = (child) => (
    <div className="viewer-frame" style={{ '--ar': ar || 16 / 9, visibility: ar ? 'visible' : 'hidden' }}>
      {child}
    </div>
  )
  if (item.remote)
    return (
      <div className="viewer-remote">
        {item.provider?.thumb ? <img className="viewer-remote-pic" src={fileUrl(item.provider.thumb)} alt="" /> : <div className="viewer-sound-art mono">{item.type === 'music' || item.type === 'voice' ? '♪' : '▶'}</div>}
        <p className="mono small">{remoteWord(item)}{item.provider?.error ? `: ${item.provider.error}` : ''}</p>
      </div>
    )
  if (item.type === 'video') return frame(<video key={item.key} className="viewer-media" src={src(item.file)} controls autoPlay playsInline onLoadedMetadata={(e) => setAr(e.target.videoWidth / e.target.videoHeight || 16 / 9)} />)
  if (item.type === 'image') return frame(<img key={item.key} className="viewer-media" src={src(item.file)} alt={item.label} onLoad={(e) => setAr(e.target.naturalWidth / e.target.naturalHeight || 1)} />)
  return (
    <div className="viewer-sound">
      <div className="viewer-sound-art mono">{item.type === 'music' ? '♪' : '“ ”'}</div>
      {item.type === 'voice' && <p className="viewer-words">{item.label}</p>}
      <audio key={item.key} src={src(item.file)} controls autoPlay />
    </div>
  )
}

// The pop-up: one version big, every version of the set underneath, and the next or previous set a click
// (or an arrow key) away.
export function Viewer({ sets, at, setAt, onClose, onDeleted, edits, notify, sendToCreate, pictureToShot, openEdit, openShot, openSequence, reuseInCreate }) {
  const [si, ii] = at
  const set = sets[si]
  const item = set?.items[ii]
  const [target, setTarget] = useState('')
  // Add to a project (Projects → Files): films, commercials and empty projects, newest first, or a new empty project
  const [projects, setProjects] = useState([])
  const [into, setInto] = useState('')
  useEffect(() => {
    window.ivstudio.productions
      .list()
      .then((xs) => setProjects(xs || []))
      .catch(() => {})
  }, [])
  // for the chat: what's open in the viewer (selection.js)
  useSelection('viewer', item ? { open: `${set?.setName || item.label}${item.variant ? `, ${item.variant}` : ''} in the Library viewer`, kind: item.type, ...(item.file?.path ? { file: item.file.path } : {}) } : null, [item?.key])
  // the person's own Claude Code or Codex (ChatPanel.jsx): the chat opens with this item attached
  const agent = useAgentName()
  // every version of every set, in order, for the arrow keys
  const flat = useMemo(() => sets.flatMap((s, a) => s.items.map((_, b) => [a, b])), [sets])
  const pos = flat.findIndex(([a, b]) => a === si && b === ii)
  const step = (d) => {
    const next = flat[pos + d]
    if (next) setAt(next)
  }
  const stepSet = (d) => sets[si + d] && setAt([si + d, 0])
  useEffect(() => {
    const key = (e) => {
      if (e.target.tagName === 'SELECT') return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') (e.preventDefault(), step(1))
      else if (e.key === 'ArrowLeft') (e.preventDefault(), step(-1))
      else if (e.key === 'ArrowDown') (e.preventDefault(), stepSet(1))
      else if (e.key === 'ArrowUp') (e.preventDefault(), stepSet(-1))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!item) return null
  async function toEdit() {
    try {
      openEdit((await window.ivstudio.library.toEdit(item, target || null)).id)
    } catch (err) {
      notify(err.message)
    }
  }
  async function toProject() {
    try {
      const id = into || (await window.ivstudio.productions.create({ kind: 'open', name: set?.setName || item.label || 'Untitled project', aspect: '16:9', targetSeconds: 60 })).id
      const label = libLabel(item, set?.setName)
      const r = await window.ivstudio.productions.addFiles(id, [{ path: item.file.path, source: 'library', label }])
      const name = projects.find((p) => p.id === id)?.name || set?.setName || 'a new project'
      notify(r.added.length ? `Added to ${name}. It's on that project's Files tab.` : `It's in ${name} already.`, 'info')
      if (!into) window.ivstudio.productions.list().then(setProjects, () => {})
    } catch (err) {
      notify(err.message)
    }
  }
  const KIND_WORD = { video: 'video', image: 'picture', music: 'song', voice: 'voice line', sound: 'sound' }
  const askAbout = () => {
    const ids = [item.projectId && `shot id ${item.projectId}`, item.sequenceId && `sequence id ${item.sequenceId}`, item.jobId && `job ${item.jobId}`].filter(Boolean)
    onClose()
    askAgent({ about: `the ${KIND_WORD[item.type] || 'item'} “${set.name}”${item.variant ? ` (${item.variant})` : ''}: ${item.file.path}${ids.length ? `; ${ids.join(', ')}` : ''}` })
  }
  const sound = item.type !== 'video' && item.type !== 'image'
  // a provider's render: Download while it isn't here; Remove from Library either way (nothing changes on the provider)
  const removeProvider = async () => {
    const saved = !item.remote
    const ok = await ask({ title: 'Remove from your Library?', message: saved ? `The downloaded copy on this PC is deleted. It stays in your ${item.provider.name} account.` : `It stays in your ${item.provider.name} account.`, confirm: 'Remove', danger: saved })
    if (!ok) return
    onClose()
    window.ivstudio.library.hide(item.provider.key).catch((err) => notify(err.message))
  }
  const meta = [item.detail, secs(item.duration), new Date(item.at).toLocaleString()].filter(Boolean)
  // Delete (library:delete): this version, or the whole tile, as the kind allows; asks first and says what stays
  const deletes = onDeleted && !item.provider ? deleteChoices(item, set) : []
  // Use these settings / Re-roll (App.jsx reuseInCreate): Create opens with how this was made
  const reuse = reuseInCreate && reuseKind(item)
  const again = (reroll) => (onClose(), reuseInCreate(item, { reroll }).catch((err) => notify(err.message)))
  const remove = async (d) => {
    if (!(await ask({ title: d.title, message: d.message, confirm: 'Delete', danger: true }))) return
    try {
      await window.ivstudio.library.delete({ key: item.key, all: !!d.all })
      onDeleted(d)
    } catch (err) {
      notify(err.message)
    }
  }
  // the one main thing to do next: pictures and sounds go into a shot; a render opens its shot or sequence
  const primary = item.remote
    ? ['remote', 'failed'].includes(item.provider?.status) && { label: item.provider?.status === 'failed' ? 'Try the download again' : 'Download', run: () => download(item, notify) }
    : item.type === 'image'
    ? { label: 'Use in a shot', run: () => (onClose(), pictureToShot(item.file.path)) }
    : sound
      ? { label: 'Use in a shot', run: () => sendToCreate({ kind: item.type === 'music' ? 'music' : 'line', file: item.file.path, text: item.type === 'voice' ? item.label : '', name: set.name }) }
      : item.projectId
        ? { label: 'Open shot', run: () => openShot(item.projectId) }
        : item.sequenceId
          ? { label: 'Open sequence', run: () => openSequence(item.sequenceId) }
          : null
  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div className="viewer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={set.name}>
        <div className={`viewer-stage ${sound ? 'is-sound' : ''}`}>
          <Player item={item} />
          <button className="viewer-nav prev" disabled={pos <= 0} onClick={() => step(-1)} aria-label="Previous">
            ‹
          </button>
          <button className="viewer-nav next" disabled={pos >= flat.length - 1} onClick={() => step(1)} aria-label="Next">
            ›
          </button>
        </div>
        <aside className="viewer-side">
          <div className="viewer-head">
            <span className="mono small dim">
              {set.group} · {pos + 1} of {flat.length}
            </span>
            <span className="viewer-head-end">
              <Help page="viewer" compact />
              <button className="viewer-close" onClick={onClose} aria-label="Close" title="Close (Esc)">
                ×
              </button>
            </span>
          </div>
          <h2 className="viewer-name">{set.name}</h2>
          <div className="viewer-meta">
            <span className="viewer-variant">{item.variant || item.label}</span>
            {meta.length > 0 && <span className="mono small dim">{meta.join(' · ')}</span>}
          </div>
          <Details item={item} notify={notify} />
          {set.items.length > 1 && (
            <div className="viewer-versions">
              <span className="mono small dim">{set.items.length} versions</span>
              <div className="viewer-strip">
                {set.items.map((x, k) => (
                  <button key={x.key} className={`viewer-thumb ${k === ii ? 'on' : ''}`} onClick={() => setAt([si, k])} aria-current={k === ii ? 'true' : undefined}>
                    <span className="viewer-thumb-pic">
                      {x.type === 'video' ? <video src={`${src(x.file)}#t=0.3`} muted preload="metadata" /> : x.type === 'image' ? <img src={src(x.file)} alt="" loading="lazy" /> : <span className="viewer-thumb-sound">{x.type === 'music' ? '♪' : '“ ”'}</span>}
                    </span>
                    <span className="viewer-thumb-text">
                      <span className="viewer-thumb-label">{x.variant || x.label}</span>
                      {(x.detail || x.duration) && <span className="mono small dim">{[x.detail, secs(x.duration)].filter(Boolean).join(' · ')}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="viewer-actions">
            {primary && (
              <button className="btn btn-primary" onClick={primary.run}>
                {primary.label}
              </button>
            )}
            {reuse && (
              <div className="viewer-reuse">
                <button className="btn" onClick={() => again(false)} title="Open Create with everything this was made with, the same seed too">
                  Use these settings
                </button>
                <button className="btn" onClick={() => again(true)} title="Open Create with everything this was made with and a new seed">
                  Re-roll
                </button>
              </div>
            )}
            {item.projectId && primary?.label === 'Use in a shot' && (
              <button className="btn" onClick={() => openShot(item.projectId)}>
                Open shot
              </button>
            )}
            {item.sequenceId && primary?.label !== 'Open sequence' && (
              <button className="btn" onClick={() => openSequence(item.sequenceId)}>
                Open sequence
              </button>
            )}
            {item.remote && !primary && <span className="mono small dim">{remoteWord(item)}</span>}
            {!item.remote && (
            <div className="viewer-to-edit">
              <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Which edit">
                <option value="">A new edit</option>
                {edits.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
              <button className="btn" onClick={toEdit}>
                Add to edit
              </button>
            </div>
            )}
            {!item.remote && (
              <div className="viewer-to-edit viewer-to-project">
                <select value={into} onChange={(e) => setInto(e.target.value)} aria-label="Which project">
                  <option value="">A new project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button className="btn" onClick={toProject}>
                  Add to project
                </button>
              </div>
            )}
            {agent && !item.remote && (
              <button className="btn viewer-ask" onClick={askAbout} title={`Ask ${agent} about this in the chat`}>
                Ask {agent} about this
              </button>
            )}
            {!item.remote && (
              <button className="link-btn mono viewer-reveal" onClick={() => window.ivstudio.files.reveal(item.file).catch((err) => notify(err.message))}>
                Show file
              </button>
            )}
            {item.provider && (
              <button className="link-btn mono viewer-reveal" onClick={removeProvider}>
                Remove from Library
              </button>
            )}
            {deletes.map((d) => (
              <button key={d.label} className="link-btn mono viewer-reveal viewer-delete" onClick={() => remove(d)}>
                {d.label}
              </button>
            ))}
          </div>
          <span className="mono small dim viewer-keys">← → versions · ↑ ↓ next · Esc</span>
        </aside>
      </div>
    </div>
  )
}

// How a version was made: the render's facts (model, size, length, seed, finish, render time, cost...) and the
// prompt it came from, with Copy. Folded or open as last left (localStorage iv.viewerDetails).
function Details({ item, notify }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem('iv.viewerDetails') !== 'closed'
    } catch {
      return true
    }
  })
  const [full, setFull] = useState('')
  useEffect(() => setFull(''), [item.key])
  const facts = item.facts || []
  // the words it was made from: the prompt (a song's style), what to keep out, a song's lyrics
  const texts = [
    ['Prompt', item.type === 'music' && item.lyrics !== undefined ? 'Style' : 'Prompt', item.prompt],
    ['Negative', 'Negative prompt', item.negative],
    ['Lyrics', 'Lyrics', item.lyrics]
  ].filter(([, , t]) => t)
  if (!facts.length && !texts.length && !item.about) return null
  const flip = () => {
    setOpen(!open)
    try {
      localStorage.setItem('iv.viewerDetails', open ? 'closed' : 'open')
    } catch {}
  }
  const copyText = (text, what) => navigator.clipboard.writeText(text).then(() => notify?.(`${what} copied.`, 'ok'), () => notify?.(`Couldn’t copy the ${what.toLowerCase()}.`))
  // everything at once, as plain lines, to keep or to make it again
  const all = [...facts.map(([k, v]) => `${k}: ${v}`), ...texts.map(([, label, t]) => `${label}:\n${t}`)].join('\n')
  return (
    <div className="viewer-details">
      <div className="viewer-details-bar">
        <button className="viewer-details-head mono small" onClick={flip} aria-expanded={open}>
          <span>{open ? '▾' : '▸'}</span> How it was made
        </button>
        {(facts.length > 0 || texts.length > 0) && (
          <button className="link-btn mono small" onClick={() => copyText(all, 'Settings')} title="Copy every setting and the prompt as text">
            Copy all
          </button>
        )}
      </div>
      {open && (
        <>
          {item.about && (
            <div className="viewer-about">
              <span className="mono small dim">What’s in it</span>
              <p className="small">{item.about.sentence}</p>
              <span className="viewer-tags">
                {item.about.tags.map((t) => (
                  <span key={t} className="chip small">
                    {t}
                  </span>
                ))}
              </span>
            </div>
          )}
          {facts.length > 0 && (
            <dl className="viewer-facts">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="mono small dim">{k}</dt>
                  <dd className="words-exact">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {texts.map(([id, label, t]) => (
            <div key={id} className="viewer-prompt">
              <div className="viewer-prompt-head">
                <span className="mono small dim">{label}</span>
                <button className="link-btn mono small" onClick={() => copyText(t, label)}>
                  Copy
                </button>
              </div>
              <p className={`words-exact ${full === id ? 'full' : ''}`}>{t}</p>
              {t.length > 220 && (
                <button className="link-btn mono small" onClick={() => setFull(full === id ? '' : id)}>
                  {full === id ? 'Show less' : 'Show all'}
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

// ms: Select mode (MultiSelect.jsx), when the page has it: the tile is a checkbox then
// onPick (the redesigned Library): a click picks the tile for the Use it panel and a double click opens the viewer;
// without it a click opens the viewer. The dot says what made it (free here, paid online, synced from a provider).
export function Tile({ set, onOpen, onPick, picked = false, ms = null }) {
  const c = set.cover
  const ref = useRef(null)
  const count = set.items.length
  return (
    <button className={`lib-item lib-tile lib-k-${kindOf(c)} ${c.type !== 'video' && c.type !== 'image' && !c.provider?.thumb ? 'lib-sound' : ''} ${picked ? 'picked' : ''}`} aria-pressed={onPick && !ms?.on ? picked : undefined} onClick={onPick || onOpen} onDoubleClick={onPick ? onOpen : undefined} onMouseEnter={() => ref.current?.play?.().catch(() => {})} onMouseLeave={() => ref.current?.pause?.()} {...(ms ? selectProps(ms, set.key, set.name) : {})}>
      {ms && <Tick ms={ms} on={ms.has(set.key)} />}
      {c.remote ? (
        c.provider?.thumb ? (
          <div className="tile-media">
            <img src={fileUrl(c.provider.thumb)} alt="" loading="lazy" />
          </div>
        ) : (
          <div className="lib-wave mono">{c.type === 'music' || c.type === 'voice' ? '♪' : '▶'}</div>
        )
      ) : c.type === 'video' ? (
        <div className="tile-media">
          <Near className="shelf-near">
            <video ref={ref} src={`${src(c.file)}#t=0.3`} muted loop playsInline preload="metadata" />
          </Near>
          <span className="lib-play" aria-hidden="true">
            ▶
          </span>
        </div>
      ) : c.type === 'image' ? (
        <div className="tile-media">
          <img src={src(c.file)} alt="" loading="lazy" />
        </div>
      ) : (
        <div className="lib-wave mono">{c.type === 'music' ? '♪' : '“'}</div>
      )}
      {c.remote && <span className={`lib-remote mono ${c.provider?.status || ''}`}>{remoteWord(c)}</span>}
      {count > 1 && <span className="lib-count mono">{count} {c.type === 'image' ? 'pictures' : 'versions'}</span>}
      {c.model && <span className={`lib-model mono ${c.model}`}>{c.model === 'seedance' ? 'Seedance' : 'H3'}</span>}
      <span className="tile-body">
        <span className="tile-name" title={set.name}>
          {set.name}
        </span>
        <span className="tile-info small">{c.tile || [c.detail, secs(c.duration)].filter(Boolean).join(' · ') || c.variant}</span>
        <span className="dim small tile-where">
          <span>{[set.group, day(set.at)].filter(Boolean).join(' · ')}</span>
          {onPick && <i className={`wf-dot wf-dot-${runsOfSet(set)} lib-dot`} title={LIB_RUNS[runsOfSet(set)]} aria-hidden="true" />}
        </span>
      </span>
    </button>
  )
}

// What you're looking for (the redesign's chips): sounds are songs from Audio > Sounds, so they get their own kind
const KINDS = [
  ['all', 'Everything'],
  ['video', 'Videos', 'Shots, finals and workflow results.'],
  ['image', 'Pictures', 'Made, edited, or drawn for a film.'],
  ['music', 'Songs', 'From Audio > Music.'],
  ['voice', 'Voice lines', 'Your characters saying their lines.'],
  ['sound', 'Sounds', 'Sound effects and ambience.']
]
const kindOf = (x) => (x.type === 'music' && x.group === 'Sounds' ? 'sound' : x.type)
const LIB_RUNS = { free: 'Made free on your PC', paid: 'Made online, paid', synced: 'Synced from your provider' }
const runsOfSet = (x) => (x.cover.provider ? 'synced' : x.items.some((i) => (i.model && i.model !== 'h3') || i.cost > 0) ? 'paid' : 'free')
const PER_GROUP = 8
const PICTURES = 7 // one large and six small fill the mosaic's two rows
const IN_WORDS = { text: 'Words', reference: 'Pictures of who and where', frames: 'A picture', continue: 'A video' }

// The Use it panel for the picked tile: what it is, then what to do next. The same next steps as the viewer (open its
// shot, put it in an edit, add it to a project, make it again), plus carry a video on and change who's in it.
function UseIt({ set, ctx, onOpen }) {
  const [projects, setProjects] = useState(null)
  const [into, setInto] = useState('')
  const [adding, setAdding] = useState(false)
  useEffect(() => setAdding(false), [set?.key])
  if (!set) return <UseItPanel empty="Click something to see what you can do with it. Double-click opens it big." />
  const item = set.cover
  const { notify } = ctx
  const kind = kindOf(set)
  const file = item.file?.path
  const sound = kind !== 'video' && kind !== 'image'
  const runs = runsOfSet(set)
  const pic = item.remote ? (item.provider?.thumb ? <img src={fileUrl(item.provider.thumb)} alt="" /> : null) : kind === 'video' ? <video src={`${src(item.file)}#t=0.3`} muted playsInline preload="metadata" /> : kind === 'image' ? <img src={src(item.file)} alt="" /> : <span className="lib-wave mono">{kind === 'voice' ? '“ ”' : '♪'}</span>
  const toEdit = async () => {
    try {
      ctx.openEdit((await window.ivstudio.library.toEdit(item, null)).id)
    } catch (err) {
      notify(err.message)
    }
  }
  const toProject = async () => {
    try {
      const id = into || (await window.ivstudio.productions.create({ kind: 'open', name: set.name || 'Untitled project', aspect: '16:9', targetSeconds: 60 })).id
      const r = await window.ivstudio.productions.addFiles(id, [{ path: file, source: 'library', label: libLabel(item, set.name) }])
      const name = projects?.find((p) => p.id === id)?.name || set.name || 'a new project'
      notify(r.added.length ? `Added to ${name}. It's on that project's Files tab.` : `It's in ${name} already.`, 'info')
      setAdding(false)
    } catch (err) {
      notify(err.message)
    }
  }
  const openAdd = () => {
    setAdding(!adding)
    if (!projects) window.ivstudio.productions.list().then((l) => setProjects(l || []), () => setProjects([]))
  }
  const reuse = ctx.reuseInCreate && reuseKind(item)
  const actions = item.remote
    ? ['remote', 'failed'].includes(item.provider?.status) ? [{ label: item.provider?.status === 'failed' ? 'Try the download again' : 'Download it', hint: item.provider?.name, onClick: () => download(item, notify) }] : []
    : [
        kind === 'image' && { label: 'Use it in a shot', hint: 'first frame', onClick: () => ctx.pictureToShot(file) },
        sound && { label: 'Use it in a shot', hint: kind === 'voice' ? 'the line' : 'the sound', onClick: () => ctx.sendToCreate({ kind: item.type === 'music' ? 'music' : 'line', file, text: item.type === 'voice' ? item.label : '', name: set.name }) },
        item.projectId && { label: 'Open its shot', hint: 'takes and finals', onClick: () => ctx.openShot(item.projectId) },
        !item.projectId && item.sequenceId && { label: 'Open its sequence', onClick: () => ctx.openSequence(item.sequenceId) },
        (kind === 'video' || kind === 'image' || sound) && { label: 'Put it in an edit', hint: 'a new edit', onClick: toEdit },
        kind === 'video' && ctx.shotFromVersion && { label: 'Carry it on', hint: 'a new shot', onClick: () => ctx.shotFromVersion({ plan: { request: {} } }, 'continue', file) },
        file && { label: 'Add to a project', hint: 'pick one', onClick: openAdd },
        reuse && { label: 'Make it again', hint: 'same settings', onClick: () => ctx.reuseInCreate(item, { reroll: false }).catch((err) => notify(err.message)) },
        kind === 'video' && ctx.remakeClip && { label: 'Change who’s in it', hint: 'Replace', onClick: () => ctx.remakeClip({ path: file, section: { start: 0, length: Math.min(item.duration || 14.3, 14.3) }, kind: 'swap' }) }
      ].filter(Boolean)
  const versions = set.items.length
  return (
    <UseItPanel
      media={pic}
      name={set.name}
      input={IN_WORDS[item.mode] || set.group}
      output={item.tile || [item.detail, secs(item.duration)].filter(Boolean).join(' · ') || item.variant}
      runs={runs}
      runsLabel={item.model ? (item.model === 'seedance' ? 'Seedance' : item.model === 'h3' ? 'MiniMax H3 on this PC' : item.model) : LIB_RUNS[runs]}
      meta={[versions > 1 && `${versions} ${kind === 'image' ? 'pictures' : 'versions'}`, day(set.at)].filter(Boolean).join(' · ')}
      actions={actions}
      foot={
        <>
          <button className="btn" onClick={onOpen}>
            How it was made
          </button>
          {file && !item.remote && (
            <button className="btn" onClick={() => window.ivstudio.files.reveal(item.file).catch((err) => notify(err.message))}>
              Show file
            </button>
          )}
        </>
      }
    >
      {adding && (
        <div className="pk-useit-add">
          <select value={into} onChange={(e) => setInto(e.target.value)} aria-label="Which project">
            <option value="">A new empty project</option>
            {(projects || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" onClick={toProject}>
            Add
          </button>
        </div>
      )}
    </UseItPanel>
  )
}

const MODES = [
  ['text', 'Text'],
  ['reference', 'References'],
  ['frames', 'Frames'],
  ['continue', 'Continue']
]
const SORTS = [
  ['new', 'Newest'],
  ['old', 'Oldest'],
  ['name', 'Name'],
  ['versions', 'Most versions'],
  ['longest', 'Longest']
]

// How far the Library's search-by-content has got (describe.js): "142 of 300 described, more while nothing renders".
function DescribeStatus() {
  const [st, setSt] = useState(null)
  useEffect(() => {
    window.ivstudio.library.describeStatus().then(setSt, () => {})
    return window.ivstudio.library.onDescribe(setSt)
  }, [])
  if (!st?.total) return null
  if (!st.enabled) return <p className="small dim describe-status">Search by what’s in a file is off (Settings → Prompt writer).</p>
  return (
    <p className="small dim describe-status" title="Your prompt writer looks at each new video and picture while nothing renders, so search finds “red car” or “beach at night”. It stops as soon as a render starts.">
      {st.described === st.total ? `Search knows what’s in all ${st.total} videos and pictures.` : `Search knows what’s in ${st.described} of ${st.total} videos and pictures${st.running ? '; looking at one now' : '; more while nothing renders'}.`}
      {st.error && <span className="pink"> {st.error}</span>}
    </p>
  )
}

// Renders from a provider not downloaded yet: how many, Download all, and Check now (Settings → Providers turns it on).
function ProviderBar({ prov, items, notify }) {
  const [checking, setChecking] = useState(false)
  const on = Object.entries(prov?.sources || {}).filter(([, x]) => x.on)
  if (!on.length || !items) return null
  const check = () => (setChecking(true), window.ivstudio.library.syncProviders().catch((err) => notify(err.message)).finally(() => setChecking(false)))
  return (
    <div className="provider-bar">
      {on.map(([id, x]) => {
        const left = items.filter((i) => i.remote && i.provider?.source === id && ['remote', 'failed'].includes(i.provider.status)).length
        const busy = items.filter((i) => i.remote && i.provider?.source === id && ['waiting', 'downloading'].includes(i.provider.status)).length
        return (
          <p key={id} className="small">
            <b>From {x.name}:</b> {x.error ? <span className="pink">{x.error}</span> : <span>{`${x.count} render${x.count === 1 ? '' : 's'}, ${x.saved} downloaded${busy ? `, ${busy} downloading` : ''}.`}</span>}
            {left > 0 && (
              <button className="btn btn-small" onClick={() => window.ivstudio.library.download({ all: id }).catch((err) => notify(err.message))}>
                Download all {left}
              </button>
            )}
          </p>
        )
      })}
      <button className="link-btn mono small" disabled={checking} onClick={check}>
        {checking ? 'Checking…' : 'Check now'}
      </button>
    </div>
  )
}

export default function MediaLibrary(ctx) {
  const characters = ctx.characters || []
  const [items, setItems] = useState(null)
  const [edits, setEdits] = useState([])
  const [open, setOpen] = useState(null) // [set index, version index]
  const [filter, setFilter] = useState(() => {
    try {
      return localStorage.getItem('iv.libraryFilter') || 'all'
    } catch {
      return 'all'
    }
  })
  const [q, setQ] = useState('')
  const [period, setPeriod] = useState('any')
  const [from, setFrom] = useState('all')
  const [mode, setMode] = useState('all')
  const [who, setWho] = useState('all')
  const [shape, setShape] = useState('all')
  const [model, setModel] = useState('all')
  const [sort, setSort] = useState('new')
  useEffect(() => {
    window.ivstudio.library.all().then(setItems, (err) => (ctx.notify(err.message), setItems([])))
    window.ivstudio.edits.list().then(setEdits, () => {})
  }, [])
  const deleted = () => (setOpen(null), ctx.notify?.('Deleted.', 'ok'), window.ivstudio.library.all().then(setItems, () => {}))
  // a provider's renders (providerlib.js): the list again whenever a sync or a download changes something
  const [prov, setProv] = useState(null)
  useEffect(() => {
    let t = null
    window.ivstudio.library.providers().then(setProv, () => {})
    const off = window.ivstudio.library.onProviders((st) => {
      setProv(st)
      clearTimeout(t)
      t = setTimeout(() => window.ivstudio.library.all().then(setItems, () => {}), 400)
    })
    return () => (off(), clearTimeout(t))
  }, [])
  const pick = (f) => {
    setFilter(f)
    try {
      localStorage.setItem('iv.libraryFilter', f)
    } catch {}
  }
  const allSets = useMemo(() => toSets(items || []), [items])
  const now = Date.now()
  // who's in a shot: one of your characters, nobody, or a character that's since gone
  const whoOf = (set) => {
    const c = set.cover.character
    return !c ? null : c === 'none' || characters.some((x) => x.id === c) ? c : 'other'
  }
  const nameOf = (id) => (id === 'none' ? 'Nobody' : id === 'other' ? 'Someone else' : characters.find((c) => c.id === id)?.name?.split(' ')[0] || id)
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  // each filter's own test, so a row's counts show what the other filters leave
  const tests = {
    type: (x) => filter === 'all' || kindOf(x) === filter,
    period: (x) => inWhen(period, x.at, now),
    from: (x) => from === 'all' || x.group === from,
    mode: (x) => mode === 'all' || x.cover.mode === mode,
    who: (x) => who === 'all' || whoOf(x) === who,
    shape: (x) => shape === 'all' || x.cover.aspect === shape,
    model: (x) => model === 'all' || x.items.some((i) => i.model === model),
    // words in a name, a detail, the prompt a render was made from, or what's in it (describe.js)
    q: (x) => words.every((w) => `${x.name} ${x.group} ${x.items.map((i) => `${i.label} ${i.detail || ''} ${i.prompt || ''} ${i.about ? `${i.about.sentence} ${i.about.tags.join(' ')}` : ''}`).join(' ')}`.toLowerCase().includes(w))
  }
  const passing = (except) => allSets.filter((x) => Object.entries(tests).every(([k, t]) => k === except || t(x)))
  const count = (except, fn) => passing(except).filter(fn).length
  const key = `${q}|${filter}|${period}|${from}|${mode}|${who}|${shape}|${model}|${sort}`
  const sets = useMemo(() => {
    let list = passing()
    if (sort === 'old') list = [...list].reverse()
    if (sort === 'name') list = [...list].sort((x, y) => x.name.localeCompare(y.name))
    if (sort === 'versions') list = [...list].sort((x, y) => y.items.length - x.items.length)
    if (sort === 'longest') list = [...list].sort((x, y) => (y.cover.duration || 0) - (x.cover.duration || 0))
    return list.map((x, i) => ({ ...x, idx: i }))
  }, [allSets, key])
  const groups = sort === 'new' || sort === 'old' ? groupBy(sets, (x) => dayGroup(x.at, now)) : [[sort === 'name' ? 'A to Z' : sort === 'longest' ? 'Longest first' : 'Most versions first', sets]]
  const [limit, more] = useMore(sets.length, 36, key)
  // Select, then Delete (MultiSelect.jsx): a tile at a time, a Shift range, or every tile that matches
  const ms = useMultiSelect(useMemo(() => sets.map((x) => x.key), [sets]))
  const [deleting, setDeleting] = useState(false)
  const deletePicked = async () => {
    await deleteMany(ms.keys(), { notify: ctx.notify, onStart: () => setDeleting(true), after: () => (ms.stop(), window.ivstudio.library.all().then(setItems, () => {})) })
    setDeleting(false)
  }
  const sources = [...new Set(allSets.map((x) => x.group))]
  const people = [...new Set(allSets.map(whoOf).filter(Boolean))]
  const shapes = [...new Set(allSets.map((x) => x.cover.aspect).filter(Boolean))]
  const models = [...new Set(allSets.flatMap((x) => x.items.map((i) => i.model)).filter(Boolean))]
  const clear = () => (setPeriod('any'), setFrom('all'), setMode('all'), setWho('all'), setShape('all'), setModel('all'))
  const active = [period !== 'any' && WHEN.find(([w]) => w === period)[1], from !== 'all' && from, mode !== 'all' && MODES.find(([m]) => m === mode)?.[1], who !== 'all' && nameOf(who), shape !== 'all' && shape, model !== 'all' && (model === 'seedance' ? 'Seedance' : 'H3')].filter(Boolean)

  // the tile picked for the Use it panel: the first one until you click another
  const [pickedKey, setPickedKey] = useState(null)
  const picked = sets.find((x) => x.key === pickedKey) || sets[0] || null
  const open1 = (x) => setOpen([x.idx, 0])
  const tile = (x) => <Tile key={x.key} set={x} ms={ms} picked={picked?.key === x.key} onPick={() => setPickedKey(x.key)} onOpen={() => open1(x)} />
  // Everything: a group per kind, newest first, with See all; one kind: by day as before
  const kinds = KINDS.filter(([id]) => id !== 'all').map(([id, title, sub]) => [id, title, sub, sets.filter((x) => kindOf(x) === id)]).filter(([, , , list]) => list.length)

  return (
    <div className={`media-library pk-page ${ms.on ? 'ms-picking' : ''}`}>
      <Stage compact effect="photos" art="library" title="Library" kicker="Everything you've made">
        <QuickBar search label="Search the Library" placeholder="Search everything: videos, pictures, songs, lines, even prompts" value={q} onChange={setQ} results=".shelf-tools" found={sets.length} />
      </Stage>
      <div className="shelf-tools pk-tools">
        <StartChips label="I'm looking for" value={filter} onChange={pick} chips={KINDS.map(([id, label]) => [id, label, items ? count('type', (x) => id === 'all' || kindOf(x) === id) : null])} />
        <div className="pk-bar">
          {allSets.length > 0 && (
            <FiltersButton id="library" active={active} onClear={clear} shown={sets.length} total={allSets.length}>
              <Chips label="When" value={period} onChange={setPeriod} options={WHEN.map(([id, label]) => [id, label, id === 'any' ? undefined : count('period', (x) => inWhen(id, x.at, now))])} />
              {sources.length > 1 && <Chips label="From" value={from} onChange={setFrom} options={[['all', 'Anywhere'], ...sources.map((g) => [g, g, count('from', (x) => x.group === g)])]} />}
              {allSets.some((x) => x.cover.mode) && <Chips label="Kind" value={mode} onChange={setMode} options={[['all', 'Any'], ...MODES.map(([id, label]) => [id, label, count('mode', (x) => x.cover.mode === id)])]} />}
              {people.length > 1 && <Chips label="Who" value={who} onChange={setWho} options={[['all', 'Anyone'], ...people.map((id) => [id, nameOf(id), count('who', (x) => whoOf(x) === id)])]} />}
              {shapes.length > 1 && <Chips label="Shape" value={shape} onChange={setShape} options={[['all', 'Any'], ...shapes.map((x) => [x, x, count('shape', (y) => y.cover.aspect === x)])]} />}
              {models.length > 1 && <Chips label="Model" value={model} onChange={setModel} options={[['all', 'Any'], ...models.map((m) => [m, m === 'seedance' ? 'Seedance' : 'MiniMax H3', count('model', (y) => y.items.some((i) => i.model === m))])]} />}
            </FiltersButton>
          )}
          <label className="pk-sort">
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              {SORTS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <SelectButton ms={ms} disabled={!sets.length} />
        </div>
        <RunsLegend runs={prov && Object.values(prov.sources || {}).some((x) => x.on) ? LIB_RUNS : { free: LIB_RUNS.free, paid: LIB_RUNS.paid }} />
      </div>
      <DescribeStatus />
      {items === null && <Loading label="Loading your library" />}
      {items && sets.length === 0 && (
        <p className="dim">
          {items.length ? (
            <>
              Nothing matches.{' '}
              <button className="link-btn" onClick={() => (clear(), setQ(''), pick('all'))}>
                Show everything
              </button>
            </>
          ) : (
            'Nothing made yet. Make a shot on Create, or a song on Audio > Music.'
          )}
        </p>
      )}
      {sets.length > 0 && (
        <div className="pk-lib">
          <div className="pk-lib-main">
            {filter === 'all' && sort === 'new'
              ? kinds.map(([id, title, sub, list]) => (
                  <Group key={id} id={`lib-${id}`} title={title} sub={sub} count={list.length} more={list.length > (id === 'image' ? PICTURES : PER_GROUP) ? [`See all ${list.length}`, () => pick(id)] : null}>
                    <div className={`lib-grid lib-grid-${id}`}>{list.slice(0, id === 'image' ? PICTURES : PER_GROUP).map(tile)}</div>
                  </Group>
                ))
              : (
                  <>
                    <Groups groups={groups} limit={limit} gridClass={`lib-grid lib-grid-${filter}`} render={tile} />
                    {more}
                  </>
                )}
            <ProviderBar prov={prov} items={items} notify={ctx.notify} />
          </div>
          <UseIt set={picked} ctx={ctx} onOpen={() => picked && open1(picked)} />
        </div>
      )}
      <SelectBar ms={ms} matching={sets.length} shown={filter === 'all' && sort === 'new' ? kinds.reduce((n, [id, , , l]) => n + Math.min(id === 'image' ? PICTURES : PER_GROUP, l.length), 0) : Math.min(limit, sets.length)} onDelete={deletePicked} busy={deleting} />
      {open && sets[open[0]] && <Viewer sets={sets} at={open} setAt={setOpen} onClose={() => setOpen(null)} onDeleted={deleted} edits={edits} {...ctx} />}
    </div>
  )
}
