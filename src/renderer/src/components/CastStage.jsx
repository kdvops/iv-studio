import { useRef, useState } from 'react'
import { boxesFor, leftToRight } from '../../../service/castloras'
import { fileUrl } from './edit/model'

// Where each person stands, when several characters are in one picture or shot with their own LoRAs (castloras.js):
// the frame with a box per person, dragged to move and by its corner to resize; the arrow keys move a box and Shift
// with them resizes it. boxes null: side by side, in the order the prompt puts them. h3: the boxes hold for the whole
// clip and start edge to edge.
const STEP = 0.02
const LEAST = 0.12
const at = (n) => Math.min(1, Math.max(0, n))
const tidy = (b) => b.map((n) => Math.round(n * 1000) / 1000)
const moved = ([l, t, r, b], dx, dy) => {
  const x = Math.min(1 - r, Math.max(-l, dx))
  const y = Math.min(1 - b, Math.max(-t, dy))
  return [l + x, t + y, r + x, b + y]
}
const sized = ([l, t, r, b], dx, dy) => [l, t, at(Math.max(l + LEAST, r + dx)), at(Math.max(t + LEAST, b + dy))]

export default function CastStage({ people, prompt, ratio = 16 / 9, boxes, onChange, h3 = false }) {
  const frame = useRef(null)
  const drag = useRef(null)
  const [held, setHeld] = useState(null)
  const order = leftToRight(prompt, people.map((p, i) => ({ id: p.id, name: p.name, also: [p.trigger, ...(i ? [] : ['{char}'])].filter(Boolean) }))).map((p) => p.id)
  const list = boxesFor(order, boxes, { tight: h3 })
  const boxOf = (id) => list[order.indexOf(id)]
  const put = (id, box) => onChange({ ...Object.fromEntries(order.map((x, i) => [x, list[i]])), [id]: tidy(box) })

  const down = (e, id, how) => {
    if (e.button) return
    e.preventDefault()
    e.stopPropagation()
    const box = frame.current.getBoundingClientRect()
    drag.current = { id, how, x: e.clientX, y: e.clientY, w: box.width, h: box.height, from: boxOf(id) }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.closest('.cast-box').focus({ preventScroll: true })
    setHeld(id)
  }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    put(d.id, (d.how === 'size' ? sized : moved)(d.from, (e.clientX - d.x) / d.w, (e.clientY - d.y) / d.h))
  }
  const up = () => ((drag.current = null), setHeld(null))
  const key = (e, id) => {
    const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key]
    if (!by) return
    e.preventDefault()
    put(id, (e.shiftKey ? sized : moved)(boxOf(id), ...by))
  }

  return (
    <div className="cast-stage">
      <div className="cast-stage-head">
        <span className="create-label mono">Who stands where</span>
        {boxes && (
          <button className="link-btn mono small" onClick={() => onChange(null)}>
            Put them side by side
          </button>
        )}
      </div>
      <div ref={frame} className="cast-frame" style={{ aspectRatio: String(ratio), maxWidth: `min(100%, ${Math.round(260 * ratio)}px)` }}>
        {people.map((p, i) => {
          const [l, t, r, b] = boxOf(p.id)
          return (
            <div
              key={p.id}
              role="group"
              tabIndex={0}
              aria-label={`${p.name}: ${Math.round(l * 100)} to ${Math.round(r * 100)} percent across, ${Math.round(t * 100)} to ${Math.round(b * 100)} percent down. Arrow keys move, Shift and arrow keys resize.`}
              className={`cast-box c${i % 4} ${held === p.id ? 'held' : ''}`}
              style={{ left: `${l * 100}%`, top: `${t * 100}%`, width: `${(r - l) * 100}%`, height: `${(b - t) * 100}%` }}
              onPointerDown={(e) => down(e, p.id, 'move')}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onKeyDown={(e) => key(e, p.id)}
            >
              <span className="cast-box-face">{p.face ? <img src={fileUrl(p.face)} alt="" draggable={false} /> : p.name.slice(0, 1)}</span>
              <span className="cast-box-name">{p.name.split(/\s+/)[0]}</span>
              <span className="cast-box-how mono">{p.lora ? 'own LoRA' : 'words'}</span>
              <span className="cast-box-size" aria-hidden="true" onPointerDown={(e) => down(e, p.id, 'size')} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            </div>
          )
        })}
      </div>
      <p className="dim small">
        {h3
          ? 'Drag a box to where that person is. The boxes stay put for the whole clip, so keep everyone in their own part of the frame.'
          : 'Drag a box to roughly where that person is. Their body is found as the picture forms, so it doesn’t have to be exact.'}{' '}
        Name each person in the prompt and give each their own sentences.
      </p>
    </div>
  )
}
