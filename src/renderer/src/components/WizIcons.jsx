// The Projects wizard's icons (Matthew, 2026-11-30: "add icons and animations… I want this to be really premium").
// One 24 px line set in the app's thin-stroke style, drawn here so they match each other and need no download.
// <WizIcon name="film" /> takes currentColor; a few have parts the CSS animates (.wi-spark, .wi-beam, .wi-note).
const PATHS = {
  // kinds
  film: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 9h18M3 15h18M7 5v4M12 5v4M17 5v4M7 15v4M12 15v4M17 15v4" />
    </>
  ),
  ad: (
    <>
      <path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1Z" />
      <path className="wi-beam" d="M16 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle className="wi-note" cx="17.5" cy="16" r="2.5" />
    </>
  ),
  // questions
  idea: (
    <>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" />
      <path className="wi-spark" d="M12 6.5v2M9.2 7.6l1 1M14.8 7.6l-1 1" />
    </>
  ),
  screen: (
    <>
      <rect x="2.5" y="5" width="13" height="9" rx="1.5" />
      <rect x="17.5" y="6" width="4" height="8" rx="1" />
      <path d="M6 18h6M9 14v4" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="13" r="8" />
      <path className="wi-hand" d="M12 9v4l2.5 2" />
      <path d="M10 2h4" />
    </>
  ),
  story: (
    <>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  cast: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M16.5 14.6c2.3.3 3.9 2 4.5 4.4" />
    </>
  ),
  wear: (
    <>
      <path d="M8 4 4 6.5 5.5 11 7.5 10v10h9V10l2 1 1.5-4.5L16 4c-.6 1.4-2.2 2.4-4 2.4S8.6 5.4 8 4Z" />
    </>
  ),
  place: (
    <>
      <path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  look: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path className="wi-iris" d="M12 3.5 14.6 9M20.5 12h-6.1M16.2 19.4 13 14.2M7.8 19.4 11 14.2M3.5 12h6.1M7.8 4.6 11 9.8" />
    </>
  ),
  // steps
  folder: (
    <>
      <path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <path d="M3 11h18" />
    </>
  ),
  board: (
    <>
      <rect x="3" y="4" width="8" height="7" rx="1" />
      <rect x="13" y="4" width="8" height="7" rx="1" />
      <rect x="3" y="13" width="8" height="7" rx="1" />
      <rect x="13" y="13" width="8" height="7" rx="1" />
    </>
  ),
  clapper: (
    <>
      <path d="M3 10h18v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9Z" />
      <path className="wi-clap" d="M3 10 4.2 5.6 19.5 3.4 20.4 7.6 3 10Z" />
      <path d="M8 4.9 9.8 8.8M13 4.2 14.8 8.1" />
    </>
  ),
  play: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l6-3.5-6-3.5Z" />
    </>
  ),
  // the shot pop-up
  camera: (
    <>
      <rect x="2.5" y="7" width="13" height="10" rx="2" />
      <path d="m15.5 10.5 6-3v9l-6-3" />
    </>
  ),
  models: (
    <>
      <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
    </>
  ),
  tune: (
    <>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12.2V4a1 1 0 0 1 1-1h8.2a1 1 0 0 1 .7.3l7.8 7.8a1 1 0 0 1 0 1.4l-8.2 8.2a1 1 0 0 1-1.4 0l-7.8-7.8a1 1 0 0 1-.3-.7Z" />
      <circle className="wi-spark" cx="7.5" cy="7.5" r="1.4" />
    </>
  ),
  pointer: (
    <>
      <path d="M9 3.5v10.2l2.6-2.4 2 4.9 2.2-.9-2-4.8 3.6-.2L9 3.5Z" />
      <path className="wi-beam" d="M4 8h2M5 4.5l1.5 1.3M5 11.5l1.5-1.3" />
    </>
  ),
  brand: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.4-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6h1.9A4.9 4.9 0 0 0 21 10.5C21 6.4 17 3 12 3Z" />
      <circle cx="7.5" cy="11" r="1.2" />
      <circle cx="10" cy="7" r="1.2" />
      <circle cx="15" cy="7.2" r="1.2" />
    </>
  ),
  check: <path d="m5 12.5 4.2 4.2L19 7" />,
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
  // the paid confirm (PaidConfirm.jsx): money, and a shot that wasn't lined up
  coin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M14.6 9.2c-.5-.8-1.5-1.3-2.6-1.3-1.5 0-2.6.8-2.6 2s1.2 1.7 2.6 2 2.6.9 2.6 2.1-1.1 2-2.6 2c-1.2 0-2.2-.5-2.7-1.4M12 6.4v1.5M12 16.1v1.5" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 4.2 2.9 17.4c-.7 1.3.2 2.8 1.7 2.8h14.8c1.5 0 2.4-1.5 1.7-2.8L13.7 4.2c-.7-1.3-2.7-1.3-3.4 0Z" />
      <path d="M12 9.5v4.2M12 16.6v.2" />
    </>
  )
}

export default function WizIcon({ name, size = 24, className = '' }) {
  const p = PATHS[name]
  if (!p) return null
  return (
    <svg className={`wiz-icon wi-${name} ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {p}
    </svg>
  )
}

export const WIZ_ICON_NAMES = Object.keys(PATHS)
