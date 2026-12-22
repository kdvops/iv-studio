import { useEffect, useState } from 'react'
import { fileUrl } from './edit/model'
import WizIcon from './WizIcons'

// A project's own files (Projects → Files, src/service/productions.js files/addFiles/useFile): pictures, videos and
// sounds added from this PC or the Library. Only the path is kept, so nothing is copied or moved. Click one to say
// what it's for: the cover, a cast face, a place, a prop, a commercial's product, the music, or a clip in the cut.
const P = () => window.ivstudio.productions
const GROUPS = [
  ['picture', 'Pictures'],
  ['video', 'Videos'],
  ['sound', 'Sounds']
]
const SOURCE = { pc: 'This PC', library: 'Library', render: 'Render' }
const base = (f) => String(f).split(/[\\/]/).pop()
// a Library item's name for a project file: its set, label and version, leaving out any part another one already says
export const libLabel = (i, set = i.setName) => {
  const parts = [set, i.label, i.variant && i.variant !== 'Picture 1' ? i.variant : null].filter(Boolean)
  const bare = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, '')
  return parts.filter((p, k) => !parts.some((q, j) => j !== k && bare(q).includes(bare(p)) && (bare(q) !== bare(p) || j < k))).join(' · ')
}
export const useWords = (u) => (u.as === 'cover' ? 'Cover' : u.as === 'face' ? `Cast · ${u.role}` : u.as === 'place' ? `Place · ${u.name}` : u.as === 'prop' ? `Prop · ${u.name}` : u.as === 'product' ? 'Product' : u.as === 'music' ? 'Music' : 'In the cut')

function Thumb({ f }) {
  if (f.missing) return <span className="pf-thumb pf-missing mono small">Missing</span>
  if (f.kind === 'picture') return <img className="pf-thumb" src={fileUrl(f.path)} alt="" loading="lazy" />
  if (f.kind === 'video') return <video className="pf-thumb" src={`${fileUrl(f.path)}#t=0.4`} muted preload="metadata" />
  return (
    <span className="pf-thumb pf-wave" aria-hidden="true">
      {[30, 60, 45, 80, 55, 35, 70, 50, 25, 65].map((h, i) => (
        <i key={i} style={{ height: `${h}%` }} />
      ))}
    </span>
  )
}

export default function ProjectFiles({ v, notify, onChanged }) {
  const [files, setFiles] = useState(null)
  const [sel, setSel] = useState(null)
  const [picking, setPicking] = useState(false)
  const [over, setOver] = useState(false)
  const [newName, setNewName] = useState({ face: '', place: '', prop: '' })
  const load = () => P().files(v.id).then(setFiles, (err) => (notify(err.message), setFiles([])))
  useEffect(() => {
    load()
    const off = P().onChanged((u) => u.id === v.id && load())
    return off
  }, [v.id])
  const add = async (items) => {
    if (!items.length) return
    try {
      const r = await P().addFiles(v.id, items)
      notify(r.added.length ? `${r.added.length === 1 ? '1 file' : `${r.added.length} files`} added to ${v.name}.` : 'Those files are in this project already.', 'info')
      await load()
      onChanged?.()
      if (r.added[0]) setSel(r.added[0].id)
    } catch (err) {
      notify(err.message)
    }
  }
  const fromPc = async () => {
    const picked = await window.ivstudio.files.pick('media')
    await add((Array.isArray(picked) ? picked : picked ? [picked] : []).map((p) => ({ path: p.path || p, source: 'pc' })))
  }
  const drop = (e) => {
    e.preventDefault()
    setOver(false)
    const paths = [...(e.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)).filter(Boolean)
    add(paths.map((p) => ({ path: p, source: 'pc' })))
  }
  const use = async (f, how) => {
    try {
      await P().useFile(v.id, f.id, how)
      await load()
      onChanged?.()
      notify(`${base(f.path)}: ${useWords(how.as === 'face' ? { ...how, role: how.role.split(/\s+/)[0] } : how)}.`, 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  const takeOut = async (f) => {
    try {
      await P().removeFile(v.id, f.id)
      setSel(null)
      await load()
      onChanged?.()
    } catch (err) {
      notify(err.message)
    }
  }
  const list = files || []
  const chosen = list.find((f) => f.id === sel) || null
  const isFilm = v.kind === 'short' || v.kind === 'ad'
  const roles = (v.cast || []).filter((c) => !c.characterId).map((c) => c.as)
  const has = (f, as, extra = {}) => (f.uses || []).some((u) => u.as === as && Object.entries(extra).every(([k, x]) => String(u[k] || '').toLowerCase() === String(x || '').toLowerCase()))

  return (
    <div className="pf">
      <div className="pf-main">
        <div className={`pf-drop ${over ? 'over' : ''}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
          <div>
            <b>Drop pictures, videos or sounds here</b>
            <div className="small dim">They're added to this project. Nothing is moved or copied: the project keeps where each file is. Save as one file packs them all.</div>
          </div>
          <div className="pf-add">
            <button className="btn btn-small" onClick={() => setPicking(true)}>
              + From the Library
            </button>
            <button className="btn btn-small" onClick={fromPc}>
              + From this PC
            </button>
          </div>
        </div>
        {files === null && <p className="dim small">Loading the files…</p>}
        {files?.length === 0 && <p className="dim">No files yet. Add the pictures, clips and sounds this project uses, and they'll be one click away in every step.</p>}
        {GROUPS.map(([kind, title]) => {
          const xs = list.filter((f) => f.kind === kind)
          if (!xs.length) return null
          return (
            <section key={kind} className="pf-group" aria-label={title}>
              <div className="pf-ghead">
                <h3>{title}</h3>
                <span className="small dim">{xs.length}</span>
              </div>
              <div className="pf-tiles">
                {xs.map((f) => (
                  <button key={f.id} className={`pf-tile ${sel === f.id ? 'on' : ''}`} aria-pressed={sel === f.id} onClick={() => setSel(sel === f.id ? null : f.id)}>
                    <span className="pf-thumb-box">
                      <Thumb f={f} />
                      <span className="pf-src mono">{SOURCE[f.source] || 'This PC'}</span>
                    </span>
                    <span className="pf-name">{f.label}</span>
                    <span className="pf-uses">
                      {f.uses?.length ? (
                        f.uses.map((u, i) => (
                          <span key={i} className="pf-use on mono">
                            {useWords(u)}
                          </span>
                        ))
                      ) : (
                        <span className="pf-use mono">Not used yet</span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )
        })}
      </div>

      {chosen && (
        <aside className="pf-side" aria-label={`About ${chosen.label}`}>
          <span className="pf-side-thumb">
            {chosen.kind === 'video' && !chosen.missing ? <video src={fileUrl(chosen.path)} controls preload="metadata" /> : chosen.kind === 'sound' && !chosen.missing ? <audio src={fileUrl(chosen.path)} controls preload="metadata" /> : <Thumb f={chosen} />}
          </span>
          <div>
            <b className="pf-side-name">{chosen.label}</b>
            <div className="small dim">
              {SOURCE[chosen.source] || 'This PC'} · {base(chosen.path)}
            </div>
            {chosen.missing && <div className="small pink">This file was moved or deleted. Add it again from where it is now.</div>}
          </div>
          {!chosen.missing && (
            <>
              <div className="pf-side-head mono">Use it as</div>
              {chosen.kind === 'picture' && (
                <button className={`pf-opt ${has(chosen, 'cover') ? 'on' : ''}`} onClick={() => use(chosen, { as: 'cover' })}>
                  The project's cover {has(chosen, 'cover') && <small>✓ used</small>}
                </button>
              )}
              {chosen.kind === 'picture' && isFilm && (
                <div className="pf-opt-group">
                  <span className="small dim">A cast face</span>
                  {roles.map((r) => (
                    <button key={r} className={`pf-opt ${has(chosen, 'face', { role: r.split(/\s+/)[0] }) ? 'on' : ''}`} onClick={() => use(chosen, { as: 'face', role: r })}>
                      {r}'s face {has(chosen, 'face', { role: r.split(/\s+/)[0] }) && <small>✓ used</small>}
                    </button>
                  ))}
                  <form className="pf-new" onSubmit={(e) => (e.preventDefault(), newName.face.trim() && use(chosen, { as: 'face', role: newName.face.trim() }), setNewName({ ...newName, face: '' }))}>
                    <input value={newName.face} placeholder="Someone new (their name)" aria-label="New role's name" onChange={(e) => setNewName({ ...newName, face: e.target.value })} />
                    <button className="btn btn-small" disabled={!newName.face.trim()}>
                      Add
                    </button>
                  </form>
                </div>
              )}
              {chosen.kind === 'picture' &&
                isFilm &&
                [
                  ['place', 'A place', v.locations || []],
                  ['prop', 'A prop', v.props || []]
                ].map(([as, title, xs]) => (
                  <div key={as} className="pf-opt-group">
                    <span className="small dim">{title}</span>
                    {xs.map((x) => (
                      <button key={x.id} className={`pf-opt ${has(chosen, as, { id: x.id }) ? 'on' : ''}`} onClick={() => use(chosen, { as, [as === 'place' ? 'placeId' : 'propId']: x.id })}>
                        {x.name} {has(chosen, as, { id: x.id }) && <small>✓ used</small>}
                      </button>
                    ))}
                    <form className="pf-new" onSubmit={(e) => (e.preventDefault(), newName[as].trim() && use(chosen, { as, name: newName[as].trim() }), setNewName({ ...newName, [as]: '' }))}>
                      <input value={newName[as]} placeholder={as === 'place' ? 'A new place (its name)' : 'A new prop (its name)'} aria-label={`New ${as}'s name`} onChange={(e) => setNewName({ ...newName, [as]: e.target.value })} />
                      <button className="btn btn-small" disabled={!newName[as].trim()}>
                        Add
                      </button>
                    </form>
                  </div>
                ))}
              {chosen.kind === 'picture' && v.kind === 'ad' && (
                <button className={`pf-opt ${has(chosen, 'product') ? 'on' : ''}`} onClick={() => use(chosen, { as: 'product' })}>
                  The product {has(chosen, 'product') && <small>✓ used</small>}
                </button>
              )}
              {chosen.kind === 'sound' && (
                <button className={`pf-opt ${has(chosen, 'music') ? 'on' : ''}`} onClick={() => use(chosen, { as: 'music' })}>
                  The music under the cut {has(chosen, 'music') && <small>✓ used</small>}
                </button>
              )}
              <button className={`pf-opt ${has(chosen, 'cut') ? 'on' : ''}`} onClick={() => use(chosen, { as: 'cut' })}>
                In the cut's media, ready to drag in {has(chosen, 'cut') && <small>✓ used</small>}
              </button>
              {!isFilm && chosen.kind === 'picture' && <p className="small dim">Pick a kind for this project to use pictures as faces, places or props.</p>}
            </>
          )}
          <div className="pf-side-foot">
            {!chosen.missing && (
              <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(chosen.path).catch((err) => notify(err.message))}>
                Show in folder
              </button>
            )}
            <button className="btn btn-small" onClick={() => takeOut(chosen)}>
              Take out of project
            </button>
          </div>
          <p className="small dim">Taking it out keeps the file where it is, and keeps whatever it was used for.</p>
        </aside>
      )}
      {picking && <LibraryPicker name={v.name} have={list.map((f) => f.path)} onClose={() => setPicking(false)} onAdd={(items) => (setPicking(false), add(items))} />}
    </div>
  )
}

// + From the Library: the Library's videos, pictures and sounds, searchable, several at once. They stay in the
// Library too: the project only points at them.
const LIB_KINDS = [
  ['all', 'Everything'],
  ['video', 'Videos'],
  ['image', 'Pictures'],
  ['music', 'Sounds']
]
export function LibraryPicker({ name, have = [], onClose, onAdd }) {
  const [items, setItems] = useState(null)
  const [kind, setKind] = useState('all')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState([])
  useEffect(() => {
    window.ivstudio.library
      .all()
      .then((xs) => setItems((xs || []).filter((i) => ['video', 'image', 'music', 'voice'].includes(i.type) && i.file?.path)))
      .catch(() => setItems([]))
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const typeOf = (i) => (i.type === 'voice' ? 'music' : i.type)
  const shown = (items || [])
    .filter((i) => kind === 'all' || typeOf(i) === kind)
    .filter((i) => !q.trim() || `${i.label} ${i.detail || ''} ${i.setName || ''} ${i.about || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, 60)
  const inProject = (i) => have.some((h) => h.toLowerCase() === i.file.path.toLowerCase())
  const toggle = (i) => setPicked(picked.includes(i.key) ? picked.filter((k) => k !== i.key) : [...picked, i.key])
  const label = (i) => libLabel(i)
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal pf-picker" role="dialog" aria-modal="true" aria-labelledby="pf-picker-title">
        <div className="modal-head">
          <h2 id="pf-picker-title">Add from the Library</h2>
          <span className="spacer" />
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="pf-picker-bar">
          <div className="pf-picker-chips" role="radiogroup" aria-label="Kind">
            {LIB_KINDS.map(([id, t]) => (
              <button key={id} role="radio" aria-checked={kind === id} className={`wf-chip ${kind === id ? 'on' : ''}`} onClick={() => setKind(id)}>
                {t}
              </button>
            ))}
          </div>
          <input className="pf-picker-search" value={q} placeholder="Search the Library" aria-label="Search the Library" onChange={(e) => setQ(e.target.value)} />
        </div>
        {items === null && <p className="dim small">Loading the Library…</p>}
        {items?.length === 0 && <p className="dim">The Library is empty. Make something first, or add files from this PC.</p>}
        <div className="pf-picker-tiles">
          {shown.map((i) => {
            const there = inProject(i)
            const on = picked.includes(i.key)
            return (
              <button key={i.key} className={`pf-tile ${on ? 'on' : ''}`} aria-pressed={on} disabled={there} onClick={() => toggle(i)} title={there ? 'In this project already' : label(i)}>
                <span className="pf-thumb-box">
                  {typeOf(i) === 'image' ? <img className="pf-thumb" src={fileUrl(i.file.path)} alt="" loading="lazy" /> : typeOf(i) === 'video' ? <video className="pf-thumb" src={`${fileUrl(i.file.path)}#t=0.4`} muted preload="metadata" /> : <span className="pf-thumb pf-wave"><WizIcon name="music" size={26} /></span>}
                  {there && <span className="pf-src mono">In it</span>}
                </span>
                <span className="pf-name">{label(i)}</span>
              </button>
            )
          })}
        </div>
        <div className="modal-foot">
          <span className="small dim">{picked.length ? `${picked.length} picked. They stay in the Library too.` : 'Pick one or more.'}</span>
          <span className="spacer" />
          <button className="btn btn-small" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-small btn-primary" disabled={!picked.length} onClick={() => onAdd((items || []).filter((i) => picked.includes(i.key)).map((i) => ({ path: i.file.path, source: 'library', label: label(i) })))}>
            {picked.length ? `Add ${picked.length} to ${name}` : 'Add'}
          </button>
        </div>
      </div>
    </div>
  )
}
