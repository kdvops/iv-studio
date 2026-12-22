import { useEffect, useRef, useState } from 'react'
import { Step } from './FlowKit'
import { fileUrl } from './edit/model'
import { beatsText, MUSE_SWAP_SECONDS, museSwapReady, museSwapRun, parseBeats, swapReady, swapRun, swapSeconds, SWAP_MAX_SECONDS } from '../../../service/h3swap'

// Replace → Swap people → H3 edit (Seed Hunter's way, service/h3swap.js): the video and the new person go into Create
// as a reference shot with the swap prompt written. H3 only swaps the person when the prompt describes both people and
// what happens in time (the real test), so step 3 has the person's writer look at the picture and the video and fill
// that in (swapread.js); every box can be changed. Hunting, picking and finishing (2 MP, deroping) happen in Create.
const EMPTY = { look: '', lookShort: '', replaced: '', clothes: '', setting: '', others: 'none', beats: '', ending: '' }

// engine 'muse2': the same steps for Replace → Muse 2 edit (h3swap.js museSwapRun): Create opens on Muse Video 2's
// Edit a clip, where the price is shown before anything is spent.
// from: the first step's number (after Replace's How to swap). onAction gets the page's one button ({ label, disabled,
// onClick, who }), Set up the shot in Create, for Replace's Your result card and the bar under narrow windows.
export default function H3Swap({ video, notify, toCreate, engine = 'h3', from = 2, onAction }) {
  const muse = engine === 'muse2'
  const [faces, setFaces] = useState([])
  const [person, setPerson] = useState(null) // { picture, name }
  const [d, setD] = useState(EMPTY)
  const [keepClothes, setKeepClothes] = useState(true)
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    window.ivstudio.remake.faces().then(setFaces, () => {})
  }, [])
  // a new video or person: what the writer said about the old ones no longer fits
  useEffect(() => setD((x) => ({ ...EMPTY, replaced: x.replaced })), [video?.path, person?.picture])
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value })
  const length = video?.section?.length || video?.info?.duration

  // a clip from the editor ("Remake this clip") is a stretch of a longer video: cut that stretch out first
  async function source() {
    if (!video.section?.length) return video
    const res = await window.ivstudio.media.prepare({ file: video.path, start: video.section.start, end: video.section.start + video.section.length })
    return { kind: 'video', path: res.path, info: res }
  }
  async function read() {
    setReading(true)
    try {
      const v = await source()
      const r = await window.ivstudio.replace.readSwap({ video: v.path, duration: v.info?.duration, picture: person.picture, who: d.replaced })
      setD({ ...r, beats: beatsText(r.beats) })
    } catch (err) {
      notify(err.message)
    } finally {
      setReading(false)
    }
  }
  const details = { ...d, name: person?.name || '', beats: parseBeats(d.beats), keepClothes }
  const ready = muse ? museSwapReady(details) : swapReady(details)
  async function go() {
    setBusy(true)
    try {
      toCreate((muse ? museSwapRun : swapRun)({ video: await source(), picture: person.picture, ...details }))
    } catch (err) {
      notify(err.message)
      setBusy(false)
    }
  }

  // the one button, on Replace's Your result
  const act = { label: busy ? 'Cutting the clip…' : !video ? 'Add the video first' : !person ? 'Pick who goes in' : !ready.ready ? 'Fill in the boxes first' : 'Set up the shot in Create →', disabled: !video || !person || !ready.ready || busy }
  const goRef = useRef(null)
  goRef.current = go
  const who = person?.name || ''
  useEffect(() => {
    onAction?.({ label: act.label, disabled: act.disabled, onClick: () => goRef.current?.(), who })
  }, [act.label, act.disabled, who])
  useEffect(() => () => onAction?.(null), [])

  return (
    <>
      <Step n={from} title="Who goes in" sub="One person: your character, or a picture of who should appear.">
        <div className="media-actions">
          <button
            className="btn btn-small"
            onClick={async () => {
              const [file] = await window.ivstudio.files.pick('picture')
              if (file) setPerson({ picture: file, name: '' })
            }}
          >
            + Picture
          </button>
          {faces.map((f) => (
            <button key={f.id} className={`btn btn-small ${person?.picture === f.picture ? 'on' : ''}`} onClick={() => setPerson({ picture: f.picture, name: f.name })}>
              {f.name}
            </button>
          ))}
        </div>
        {person && (
          <div className="media-tiles">
            <div className="media-tile">
              <div className="media-thumb">
                <img src={fileUrl(person.picture)} alt="" />
              </div>
              <input className="small" value={person.name} placeholder="their name (optional)" onChange={(e) => setPerson({ ...person, name: e.target.value })} />
              <button className="media-remove" aria-label="Remove" onClick={() => setPerson(null)}>
                ×
              </button>
            </div>
          </div>
        )}
      </Step>
      <Step
        n={from + 1}
        title="Describe it"
        sub={muse ? 'Muse follows plain words: say who they replace. The rest helps it keep the moves and timing; your writer can look at the picture and the video and fill it in; change anything.' : 'H3 only swaps the person when the prompt says what the new person looks like, who they replace and what happens, second by second. Your writer can look at the picture and the video and fill this in; change anything.'}
        right={
          <button className="btn btn-small" disabled={!video || !person || reading} onClick={read}>
            {reading ? 'Looking…' : 'Look at the video and the picture'}
          </button>
        }
      >
        <div className="swap-fields">
          <label className="field">
            <span className="small">Their look (from the picture)</span>
            <textarea rows={2} value={d.look} placeholder="tousled ash-blond hair over the forehead, blue-grey eyes, light blond stubble, slim build" onChange={set('look')} />
          </label>
          <label className="field">
            <span className="small">Who they replace</span>
            <input value={d.replaced} placeholder="the dark-haired woman standing in the bus shelter" onChange={set('replaced')} />
          </label>
          <label className="field">
            <span className="small">What that person wears in the video</span>
            <input value={d.clothes} placeholder="an olive-green jacket over a blue zip fleece" onChange={set('clothes')} />
          </label>
          <label className="soft-mouth small">
            <input type="checkbox" checked={keepClothes} onChange={(e) => setKeepClothes(e.target.checked)} />
            Keep those clothes (only the face, hair and build change)
          </label>
          <label className="field">
            <span className="small">The shot</span>
            <input value={d.setting} placeholder="a static medium shot in a rain-streaked bus shelter at night, streetlights behind the glass" onChange={set('setting')} />
          </label>
          <label className="field">
            <span className="small">What happens (one line each: seconds, then what they do)</span>
            <textarea rows={4} value={d.beats} placeholder={'0 s: looks down and speaks quietly\n1 s: raises the left wrist and checks the watch\n3 s: looks up at the camera with a wry smile'} onChange={set('beats')} />
          </label>
          <label className="field">
            <span className="small">How it ends</span>
            <input value={d.ending} placeholder="facing the camera with a small tired smile" onChange={set('ending')} />
          </label>
          <label className="field">
            <span className="small">Anyone else in the video</span>
            <input value={d.others} placeholder="none" onChange={set('others')} />
          </label>
        </div>
      </Step>
      <Step n={from + 2} title="Then, in Create" sub={muse ? 'Opens Create on Muse Video 2’s Edit a clip, with the video as @video1, the person as @image1 and the edit written from the boxes above. Create shows the price on your Higgsfield plan or fal.ai key before anything is spent.' : 'Opens Create with the video as <Video 1>, the person as <Picture 1> and the swap prompt written from the boxes above. Hunt takes there, pick one and finish it like any shot: the 2 MP pass, deroping, DLSS 5. The video’s own sound stays.'}>
        {muse ? length > MUSE_SWAP_SECONDS.max && <p className="small pink">The video is {Math.round(length)} s; Muse edits up to {MUSE_SWAP_SECONDS.max} s. Trim it above first.</p> : length > SWAP_MAX_SECONDS && <p className="small pink">The video is {Math.round(length)} s; H3 makes up to {SWAP_MAX_SECONDS} s, so the shot is the first {swapSeconds(length)} s. Trim it above to pick another part.</p>}
        {video && person && !ready.ready && <p className="small dim">Still to fill in: {ready.missing.join(', ')}. {muse ? '' : 'Without them H3 tends to give the video back unchanged.'}</p>}
        {busy ? <p className="small dim">Cutting the clip…</p> : <p className="small dim">{!video ? 'Add the video first.' : 'Press Set up the shot in Create when the boxes are filled in.'}</p>}
      </Step>
    </>
  )
}
