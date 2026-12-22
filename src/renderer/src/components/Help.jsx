import { useEffect, useState } from 'react'
import { TOURS, TOUR_FOR_ART, toursSeen, startTour } from '../tours'

// A "?" circle beside a page's title (How it works): starts the page's guided tour (tours.js, Tour.jsx). It blinks
// once when the page opens, then stays still (Matthew: no blinking that keeps going). page: a TOURS key, or the
// banner's art, which maps to one.
export default function Help({ page, art, compact }) {
  const key = page || TOUR_FOR_ART[art]
  const [seen, setSeen] = useState(() => toursSeen().has(key))
  useEffect(() => {
    const on = () => setSeen(toursSeen().has(key))
    window.addEventListener('iv:tour-seen', on)
    return () => window.removeEventListener('iv:tour-seen', on)
  }, [key])
  if (!TOURS[key]) return null
  return (
    <button className={`help-btn ${seen ? '' : 'fresh'} ${compact ? 'compact' : ''}`} onClick={() => startTour(key)} title={`How it works: a quick walk through ${TOURS[key].title}`} aria-label={`How it works: a quick walk through ${TOURS[key].title}`}>
      <span className="help-q" aria-hidden="true">
        ?
      </span>
    </button>
  )
}
