import { useEffect, useState } from 'react'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import TileDelete from './TileDelete'
import { fileUrl } from './edit/model'
import Loading from './Loading'
import { media } from '../media'
import { CoverPicker, StartPicker } from './PosterRails'
import { FlowCard, Group, StartChips } from './PageKit'
import editBlank from '../assets/pages/edit.webp'
import editFilm from '../assets/pages/projects.webp'
import editShots from '../assets/pages/shots.webp'
import editSite from '../assets/workflows/sizzle.webp'

export { default as EditEditor } from './edit/Editor'

// Edit's list (all-pages redesign, step 9): Start an edit (a blank timeline, a film's cut, your shots end to end, a
// promo from a website) as cards with "I'm starting with" chips, then your edits as one list in two groups, In
// progress and Exported, each row with its length, what's on it, a strip of its timeline and one button. An edit's
// cover is the first picture or frame on its timeline unless the person picked one.
const EDIT_POSTERS = [
  { id: 'blank', name: 'A blank timeline', chip: 'Nothing yet', input: 'Nothing yet', output: 'An empty timeline', runs: 'free', about: 'Drop in shots, songs, lines and titles.', art: editBlank },
  { id: 'film', name: "From a film's cut", chip: "A film's cut", input: 'A project from Projects', output: 'Its cut, ready to fine-tune', runs: 'free', about: 'A film you made in Projects opens on its cut (the editor’s cut, or its rough cut, cut now if it has none).', art: editFilm },
  { id: 'shots', name: 'From your shots', chip: 'My shots', input: 'Shots you pick', output: 'Them end to end', runs: 'free', about: 'Pick shots; they go end to end on the timeline, in the order you pick them.', art: editShots },
  { id: 'site', name: 'A promo from your website', chip: 'A website', input: 'A web address', output: 'A promo film of it', runs: 'agent', runsLabel: 'Your agent plans it', about: 'Sizzle captures the site and your agent writes the storyboard. The film lands here as an edit.', art: editSite }
]
const len = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const when = (iso) => {
  const d = new Date(iso)
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// What's on an edit, in words: its video clips, sound and titles (from the edit itself once read, else the count)
function contents(e, full) {
  if (!full) return plural(e.clips, 'clip')
  const on = (k) => full.clips.filter((c) => String(c.track || '').startsWith(k)).length
  const parts = [plural(on('V'), 'clip'), on('A') && plural(on('A'), 'sound'), on('T') && plural(on('T'), 'title')].filter(Boolean)
  return parts.join(', ')
}

// A strip of the timeline: video clips over sound, each at its place and length
function Strip({ full, seconds }) {
  if (!full?.clips?.length || !seconds) return <span className="pk-edit-strip empty" aria-hidden="true" />
  const row = (k) =>
    full.clips
      .filter((c) => String(c.track || '').startsWith(k))
      .map((c, i) => {
        const left = Math.max(0, (c.start / seconds) * 100)
        const width = Math.max(0.6, (((c.out ?? 0) - (c.in ?? 0)) / (c.speed || 1) / seconds) * 100)
        return <i key={`${k}${i}`} style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }} />
      })
  return (
    <span className="pk-edit-strip" aria-hidden="true">
      <span className="pk-edit-strip-v">{row('V')}</span>
      <span className="pk-edit-strip-a">{row('A')}</span>
    </span>
  )
}

function EditRow({ e, full, openEdit, notify, onCover, reload }) {
  const [more, setMore] = useState(false)
  const exported = e.exports > 0
  const last = full?.exports?.at(-1)
  const showFile = async () => {
    try {
      const f = last?.file || (await window.ivstudio.edits.get(e.id)).exports?.at(-1)?.file
      if (!f) throw new Error('This edit’s export isn’t there any more.')
      await window.ivstudio.files.reveal(f)
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <div className={`pk-edit-row ${exported ? 'exported' : ''}`}>
      <button className="pk-edit-media" onClick={() => openEdit(e.id)} aria-label={`Open ${e.name}`}>
        {e.cover ? e.cover.kind === 'picture' ? <img src={fileUrl(e.cover.path)} alt="" loading="lazy" /> : <video src={`${fileUrl(e.cover.path)}#t=${(e.cover.at || 0) + 0.3}`} muted preload="metadata" /> : <span className="shelf-empty mono">Empty timeline</span>}
        {e.format && <span className="pk-edit-format mono">{e.format}</span>}
      </button>
      <div className="pk-edit-body">
        <h3 className="pk-edit-name">{e.name}</h3>
        <p className="pk-edit-meta small dim">
          {len(e.seconds)} · {contents(e, full)} · {exported ? `exported ${last ? when(last.at) : plural(e.exports, 'time')}${last?.format ? ` · ${last.format}` : ''}` : `changed ${when(e.updatedAt)}`}
        </p>
        <Strip full={full} seconds={e.seconds} />
      </div>
      <div className="pk-edit-actions">
        {exported ? (
          <button className="btn" onClick={showFile}>
            Show file
          </button>
        ) : (
          <button className="btn btn-primary" onClick={() => openEdit(e.id)}>
            Open
          </button>
        )}
        <button className="btn pk-edit-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Less' : 'More'}
        </button>
      </div>
      {more && (
        <div className="pk-edit-extra">
          {exported && (
            <button className="btn" onClick={() => openEdit(e.id)}>
              Open it
            </button>
          )}
          <button className="btn" onClick={onCover}>
            Change the cover
          </button>
          <span className="pk-edit-delete">
            <TileDelete name={e.name} keeps="Its media files and exported videos stay on disk." notify={notify} onDelete={async () => (await window.ivstudio.edits.delete(e.id), reload())} />
            <span className="small dim">Delete</span>
          </span>
        </div>
      )}
    </div>
  )
}

function EditRails({ list, create, openEdit, go, notify, reload, q }) {
  const [covering, setCovering] = useState(null)
  const [picking, setPicking] = useState(null) // { kind: 'film' | 'shots', items }
  const [startWith, setStartWith] = useState('all')
  const [full, setFull] = useState({}) // id -> the edit itself, read for its strip, contents and last export
  useEffect(() => {
    if (!list?.length) return
    let live = true
    ;(async () => {
      for (const e of list.slice(0, 40)) {
        const v = await window.ivstudio.edits.get(e.id).catch(() => null)
        if (!live) return
        if (v) setFull((f) => ({ ...f, [e.id]: v }))
      }
    })()
    return () => {
      live = false
    }
  }, [list])
  const pick = async (kind) => {
    setPicking({ kind, items: null })
    try {
      if (kind === 'film') {
        const films = await window.ivstudio.productions.list()
        setPicking({ kind, items: films.map((p) => ({ id: p.id, name: p.name, art: p.cover ? fileUrl(p.cover) : null, sub: p.editorCut ? "The editor's cut" : p.editId ? 'Its rough cut' : 'Cut it now' })) })
      } else {
        const shots = (await window.ivstudio.projects.list()).filter((p) => p.finals || p.previews)
        setPicking({ kind, items: shots.map((p) => ({ id: p.id, name: p.name, video: p.cover ? media(p.cover) : null })) })
      }
    } catch (err) {
      notify(err.message)
      setPicking(null)
    }
  }
  const startFrom = async (ids) => {
    const kind = picking.kind
    setPicking(null)
    try {
      if (kind === 'film') {
        const p = (await window.ivstudio.productions.list()).find((x) => x.id === ids[0])
        openEdit(p.editId || (await window.ivstudio.productions.roughCut(p.id)).editId)
      } else openEdit((await window.ivstudio.edits.fromShots(ids, 'Untitled edit')).id)
    } catch (err) {
      notify(err.message)
    }
  }
  const start = (k) => (k === 'blank' ? create() : k === 'site' ? go('sizzle') : pick(k))
  const shown = (list || []).filter((e) => !q.trim() || e.name.toLowerCase().includes(q.trim().toLowerCase()))
  const going = shown.filter((e) => !e.exports)
  const done = shown.filter((e) => e.exports > 0)
  const row = (e) => <EditRow key={e.id} e={e} full={full[e.id]} openEdit={openEdit} notify={notify} onCover={() => setCovering(e)} reload={reload} />
  return (
    <>
      <Group id="edit-start" title="Start an edit" sub="Pick what you have. All four open the same timeline." className="pk-edit-start">
        <StartChips value={startWith} onChange={setStartWith} chips={[['all', 'Anything', EDIT_POSTERS.length], ...EDIT_POSTERS.map((k) => [k.id, k.chip])]} />
        <div className="wf-cards look-rows">
          {EDIT_POSTERS.filter((k) => startWith === 'all' || k.id === startWith).map((k) => (
            <FlowCard key={k.id} id={`edit-${k.id}`} art={k.art} name={k.name} input={k.input} output={k.output} runs={k.runs} runsLabel={k.runsLabel} about={k.about} onOpen={() => start(k.id)} />
          ))}
        </div>
      </Group>
      {list === null && <Loading label="Loading your edits" />}
      {list?.length === 0 && <p className="dim pk-edit-none">No edits yet. Start one above, then drop your shots, songs and lines onto its timeline.</p>}
      {list?.length > 0 && shown.length === 0 && <p className="dim pk-edit-none">No edits match.</p>}
      {going.length > 0 && (
        <Group id="edit-going" title="In progress" sub="Edits you haven’t exported yet, newest first." count={going.length} className="pk-edit-going">
          <div className="pk-edit-rows">{going.map(row)}</div>
        </Group>
      )}
      {done.length > 0 && (
        <Group id="edit-done" title="Exported" sub="Finished films. Open one to change it and export again." count={done.length} className="pk-edit-done">
          <div className="pk-edit-rows">{done.map(row)}</div>
        </Group>
      )}
      {covering && (
        <CoverPicker
          name={covering.name}
          picked={covering.coverPicked}
          current={covering.cover?.path}
          load={() => window.ivstudio.edits.coverChoices(covering.id)}
          save={(file) => window.ivstudio.edits.setCover(covering.id, file)}
          empty="The timeline is empty: pick a picture from this PC, or add clips first."
          notify={notify}
          onSaved={reload}
          onClose={() => setCovering(null)}
        />
      )}
      {picking && (
        <StartPicker
          title={picking.kind === 'film' ? "Which film's cut?" : 'Which shots?'}
          items={picking.items}
          many={picking.kind === 'shots'}
          goLabel="Make the edit"
          empty={picking.kind === 'film' ? 'No films yet: start one on Projects.' : 'No shots with takes yet: make one on Create.'}
          onPick={startFrom}
          onClose={() => setPicking(null)}
        />
      )}
    </>
  )
}

export function EditList({ openEdit, notify, go }) {
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const reload = () => window.ivstudio.edits.list().then(setList)
  useEffect(() => {
    reload()
  }, [])
  async function create() {
    try {
      openEdit((await window.ivstudio.edits.create('Untitled edit')).id)
    } catch (err) {
      notify(err.message)
    }
  }
  const found = (list || []).filter((e) => !q.trim() || e.name.toLowerCase().includes(q.trim().toLowerCase())).length
  return (
    <div className="edits shelf-page pk-edits">
      <Stage compact effect="snip" art="edit" title="Edit" kicker="Cut your shots, songs and lines together">
        <QuickBar search label="Search edits" placeholder="Search your edits" value={q} onChange={setQ} results=".pk-edit-going, .pk-edit-done" found={found} noun="edit" alt={{ label: '+ New edit', onClick: create }} />
      </Stage>
      <EditRails list={list} create={create} openEdit={openEdit} go={go} notify={notify} reload={reload} q={q} />
    </div>
  )
}
