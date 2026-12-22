import { useEffect, useState } from 'react'
import { fileUrl } from './edit/model'
import { AspectTiles } from './CreateKit'
import { Step, Choices, DropZone, Summary, SummaryDock, SummaryFrame, StageDrop, ToolFlow, WorkflowNeeds } from './FlowKit'
import { RunsDot } from './PageKit'
import Stage from './Stage'

// Reel: pictures (and clips) plus a song, cut to the song's beat with slow camera moves, as an edit
// (src/service/reel.js). The edit opens in Edit, ready to fine-tune and export.
// On the tool-page template (all-pages redesign, step 8): What you bring (the pictures in order and the song), How
// (the pace as three cards), What you get (shape and name), and Your reel with the one button. No Example card: Reel's
// example was dropped on purpose (Matthew, 2026-11-23; test/workflow-examples.mjs NO_EXAMPLE).
const PACES = [
  ['calm', 'Calm', 'About 3 s a picture.'],
  ['normal', 'Normal', 'About 2 s a picture.'],
  ['fast', 'Fast', 'About 1 s a picture.']
]
const FORMATS = { '16:9': '1080p', '9:16': 'vertical', '1:1': 'square' }
const IMAGE = /\.(png|jpe?g|webp|bmp)$/i
const VIDEO = /\.(mp4|mov|webm|mkv|m4v)$/i
const AUDIO = /\.(mp3|wav|flac|m4a|ogg|aac)$/i
const base = (p) => String(p).split(/[\\/]/).pop()

export default function Reel({ notify, openEdit, go }) {
  const [items, setItems] = useState([])
  const [songs, setSongs] = useState([])
  const [song, setSong] = useState(null) // { file, name }
  const [pace, setPace] = useState('normal')
  const [aspect, setAspect] = useState('16:9')
  const [name, setName] = useState('')
  const [making, setMaking] = useState(false)
  useEffect(() => {
    window.ivstudio.music
      .list()
      .then((l) => setSongs((l || []).filter((s) => s.status === 'success' && s.file)))
      .catch(() => {})
  }, [])
  const pick = async (kind) => {
    const files = await window.ivstudio.files.pick(kind)
    return (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
  }
  const addItems = async (kind) => setItems([...items, ...(await pick(kind))])
  // dropped files: pictures and clips join the reel; a sound file becomes the song
  const dropped = (paths) => {
    setItems((list) => [...list, ...paths.filter((p) => IMAGE.test(p) || VIDEO.test(p))])
    const s = paths.find((p) => AUDIO.test(p))
    if (s) setSong({ file: s, name: base(s) })
  }
  const move = (i, d) => {
    const next = [...items]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    setItems(next)
  }
  async function make() {
    setMaking(true)
    try {
      const r = await window.ivstudio.reels.make({ name: name.trim() || 'Reel', items, song: song.file, pace, format: FORMATS[aspect] })
      notify(`${r.used} pictures cut to ${r.bpm ? `${r.bpm} BPM` : 'an even pace'} in ${r.seconds.toFixed(1)} s${r.left ? `; ${r.left} didn't fit the song` : ''}. Export it from Edit.`, 'info')
      openEdit(r.editId)
    } catch (err) {
      notify(err.message)
    } finally {
      setMaking(false)
    }
  }
  const own = song && !songs.some((s) => s.file === song.file)
  const action = {
    label: making ? 'Finding the beat…' : items.length && song ? `Make the reel` : !items.length ? 'Add pictures first' : 'Pick a song',
    disabled: !items.length || !song || making,
    onClick: make
  }
  const paceName = PACES.find(([id]) => id === pace)[1]
  const facts = [
    ['Pictures', items.length ? `${items.length} in order` : 'none yet'],
    ['Song', song ? song.name : 'none yet'],
    ['Beat', 'Read from the song'],
    ['Runs on', <RunsDot runs="free" label="This PC, free" />],
    ['Then', 'Fine-tune and export it in Edit']
  ]
  const inout = {
    input: [items.length ? `${items.length} picture${items.length === 1 ? '' : 's'}` : 'Pictures', song ? song.name : 'a song'].join(', '),
    output: `A ${aspect} edit at ${paceName} pace`
  }

  return (
    <div className="reel-page create-v2 flow-page">
      <Stage compact effect="beat" art="music" title="Reel" kicker="Pictures and a song, cut to the beat" help="reel" back={{ label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="Pictures and a song" output="A cut on the beat, as an edit" runs="free" />
        <StageDrop onFiles={dropped}>
          <span className="stage-drop-text">{items.length || song ? `${items.length} picture${items.length === 1 ? '' : 's'}${song ? ` · ♪ ${song.name}` : ''}` : 'Drop pictures and a song here'}</span>
          <button className="btn btn-small" onClick={() => addItems('picture')}>
            + Pictures
          </button>
          <button
            className="btn btn-small"
            onClick={async () => {
              const [f] = await pick('audio')
              if (f) setSong({ file: f, name: base(f) })
            }}
          >
            + A song
          </button>
        </StageDrop>
        <WorkflowNeeds page="reel" />
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="What you bring" done={items.length && song ? 'Added' : false} sub="Pictures in the order they play (clips work too), and a song.">
            <h3 className="reel-sub">The pictures</h3>
            <DropZone onFiles={dropped} filled={items.length > 0} empty="Drop pictures or clips here">
              {items.length > 0 && (
                <div className="reel-items">
                  {items.map((f, i) => (
                    <figure key={`${f}${i}`} className="reel-item">
                      {IMAGE.test(f) ? <img src={fileUrl(f)} alt="" /> : <video src={`${fileUrl(f)}#t=0.3`} muted preload="metadata" />}
                      <span className="reel-n mono">{i + 1}</span>
                      <figcaption className="mono small">
                        <button className="link-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Earlier">
                          ‹
                        </button>
                        <button className="link-btn" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Later">
                          ›
                        </button>
                        <button className="link-btn" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove">
                          ×
                        </button>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
              <div className="media-actions">
                <button className="btn btn-small" onClick={() => addItems('picture')}>
                  + Pictures
                </button>
                <button className="btn btn-small" onClick={() => addItems('video')}>
                  + A clip
                </button>
                {items.length > 0 && (
                  <button className="link-btn mono small" onClick={() => setItems([])}>
                    Clear
                  </button>
                )}
              </div>
            </DropZone>
            <h3 className="reel-sub">The song</h3>
            <p className="small dim">Reel finds the song’s beat by itself. Songs you make on Audio → Music show here.</p>
            <SongPick songs={songs} value={song?.file} onPick={(s) => setSong({ file: s.file, name: s.name })} />
            <div className="media-actions flow-left">
              <button
                className="btn btn-small"
                onClick={async () => {
                  const [f] = await pick('audio')
                  if (f) setSong({ file: f, name: base(f) })
                }}
              >
                {own ? `♪ ${song.name}` : '+ A sound file from this PC'}
              </button>
            </div>
          </Step>

          <Step n={2} title="How" sub="The pace. Each picture holds a whole number of beats near it, and the cuts keep to the song’s bars.">
            <Choices label="Pace" options={PACES} value={pace} onChange={setPace} className="flow-three" />
          </Step>

          <Step n={3} title="What you get" sub="It lands in Edit as an ordinary edit: trim, reorder, add titles and export it there.">
            <AspectTiles aspects={Object.keys(FORMATS)} value={aspect} onChange={setAspect} />
            <label className="create-field">
              <span className="create-label mono">Name</span>
              <input value={name} placeholder="Reel" onChange={(e) => setName(e.target.value)} />
            </label>
            <p className="small dim">A song without a clear beat is cut evenly. The reel ends with the pictures or the song, whichever comes first.</p>
          </Step>
        </div>

        <Summary label="Your reel" kind={paceName} inout={inout} frame={<SummaryFrame aspect={aspect} src={items[0] && fileUrl(items[0])} video={items[0] && !IMAGE.test(items[0])} tag={items.length ? `${items.length} picture${items.length === 1 ? '' : 's'}` : null} />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}

// Your songs as a short scrolling list with a search, so a long shelf of them doesn't take over the page
function SongPick({ songs, value, onPick }) {
  const [q, setQ] = useState('')
  const words = q.trim().toLowerCase()
  const shown = words ? songs.filter((s) => s.name.toLowerCase().includes(words)) : songs
  if (!songs.length) return <p className="small dim">No songs yet. Make one on Audio → Music, or use a sound file from this PC.</p>
  return (
    <div className="reel-pick">
      {songs.length > 6 && <input type="search" value={q} placeholder={`Search your ${songs.length} songs`} aria-label="Search your songs" onChange={(e) => setQ(e.target.value)} />}
      <div className="reel-pick-list" role="radiogroup" aria-label="Song">
        {shown.map((s) => (
          <button key={s.file} role="radio" aria-checked={value === s.file} className={`reel-pick-row ${value === s.file ? 'on' : ''}`} onClick={() => onPick(s)}>
            <span>{s.name}</span>
            <span className="small dim">{Math.round(s.duration || s.seconds || 0)} s</span>
          </button>
        ))}
        {!shown.length && <p className="small dim">No songs match “{q}”.</p>}
      </div>
    </div>
  )
}
