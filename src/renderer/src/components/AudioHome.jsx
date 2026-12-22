import { useEffect, useMemo, useRef, useState } from 'react'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import { AUDIO_TOOLS, giveWords } from '../audio'
import { Group, StatusPill, WaitingCard } from './PageKit'
import { Track, VoiceAvatar } from './AudioKit'

// The audio side's front page (all-pages redesign, Audio home direction A, Matthew's "Build A"): like the visual
// Dashboard. One bar asks what it should sound like and opens that tool with the words in it (audio.js giveWords);
// Waiting for you shows only what needs the person (something being made, something that failed today, someone in
// the cast with no voice); then Recent to play and use, the cast with who has a voice, and the four tools as small
// tiles with one status each. Card art: assets/audio/<page>.webp (docs/art/audio).
const CARD_ART = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/audio/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url])
)

// what each tool starts from, and its In → Out (the tiles say it short)
export const AUDIO_STARTS = [
  ['words', 'Words'],
  ['recording', 'A recording'],
  ['song', 'A song'],
  ['video', 'A video that needs sound']
]
const FLOW = {
  voices: { from: ['words', 'recording'], short: 'Words or a recording → a voice' },
  lines: { from: ['words'], short: 'Words and a voice → a line' },
  music: { from: ['words', 'song'], short: 'A mood or lyrics → a song' },
  sounds: { from: ['words', 'video'], short: 'Words or a video → a sound' }
}
// the Make bar: what to make, and the words it hands to that tool
const KINDS = [
  { page: 'music', label: 'A song', placeholder: 'What should it sound like? Slow synthwave in the rain, about two minutes…' },
  { page: 'sounds', label: 'A sound', placeholder: 'What should it sound like? A heavy wooden door slamming in an empty hall…' },
  { page: 'lines', label: 'A line', placeholder: 'What should they say? We open tomorrow, whatever it takes.' },
  { page: 'voices', label: 'A voice', placeholder: 'What should they sound like? A warm, tired baker in her fifties, a little hoarse…' }
]
const CLOUD = { runpod: 'RunPod', modal: 'Modal' }
const when = (x) => x?.createdAt || ''
const DAY = 864e5
const making = (s) => s.status === 'queued' || s.status === 'running' || s.status === 'verifying'
const failedToday = (s) => s.status === 'error' && Date.now() - Date.parse(when(s) || 0) < DAY
const pct = (s) => (s.progress?.max ? Math.floor((s.progress.value / s.progress.max) * 100) : null)
const madeWords = (s) => (s.status === 'queued' ? (s.queuePosition ? `Waiting · ${s.queuePosition} in ComfyUI's queue` : 'Waiting') : pct(s) != null ? `Making it · ${pct(s)}%` : 'Making it…')

export default function AudioHome({ go, characters = [], sendToCreate }) {
  const [kind, setKind] = useState('music')
  const [words, setWords] = useState('')
  const [st, setSt] = useState({})
  const [voices, setVoices] = useState(null)
  const [songs, setSongs] = useState([])
  const [sounds, setSounds] = useState([])
  const [lines, setLines] = useState([])
  const [ready, setReady] = useState([])
  const A = window.ivstudio
  // a ready-made character's face lives in the catalog (as on the Dashboard)
  const face = (c) => c.picture || ready.find((r) => r.id === c.id)?.picture
  const loadMade = () =>
    Promise.all([A.music.list().catch(() => []), A.sounds.list().catch(() => [])]).then(([m, s]) => {
      setSongs(m)
      setSounds(s)
    })
  useEffect(() => {
    const keep = (k) => (v) => setSt((s) => ({ ...s, [k]: v }))
    const fail = (k) => () => setSt((s) => ({ ...s, [k]: { failed: true } }))
    A.voices.status().then(keep('voices'), fail('voices'))
    A.music.status().then(keep('music'), fail('music'))
    A.sounds.status().then(keep('sounds'), fail('sounds'))
    A.voices.list().then(setVoices, () => setVoices([]))
    A.voices.lines().then(setLines, () => setLines([]))
    A.characters.catalog().then(setReady, () => {})
    loadMade()
  }, [])
  // while a song or sound is being made, look again every few seconds so its card moves on by itself
  const busy = songs.some(making) || sounds.some(making)
  const timer = useRef(null)
  useEffect(() => {
    if (!busy) return
    timer.current = setInterval(loadMade, 4000)
    return () => clearInterval(timer.current)
  }, [busy])

  // Ready, To set up, or (Lines) Needs a voice first
  function statusOf(page) {
    if (page === 'lines') {
      if (voices && voices.length === 0) return ['next', 'Needs a voice']
      return statusOf('voices')
    }
    const s = st[page]
    if (!s) return null
    if (s.installing) return ['run', 'Setting up']
    if (page === 'music') return s.engines?.some((e) => e.ready) ? ['done', 'Ready'] : ['next', 'To set up']
    if (page === 'sounds' && s.remote) return ['next', 'On this PC only']
    return s.ready ? ['done', 'Ready'] : ['next', 'To set up']
  }
  const cloud = CLOUD[st.voices?.cloud]

  // the cast and their voices: their own, shared with someone, or none yet
  const cast = useMemo(
    () =>
      characters.map((c) => {
        const v = voices?.find((x) => x.id === c.voiceId)
        const others = v ? characters.filter((o) => o.id !== c.id && o.voiceId === v.id) : []
        const said = v ? lines.filter((l) => l.voiceId === v.id).length : 0
        return { c, v, said, words: !v ? 'No voice yet' : others.length ? `Shares ${others[0].name}’s voice` : 'Their own voice', none: !v }
      }),
    [characters, voices, lines]
  )

  // Waiting for you: what's being made, what failed today, and who in the cast still has no voice
  const waiting = [
    ...songs.filter((s) => making(s) || failedToday(s)).map((s) => ({ key: `m${s.id}`, page: 'music', art: CARD_ART.music, name: s.name || 'A song', fail: s.status === 'error', sub: s.status === 'error' ? 'Song · it didn’t finish' : `Song · ${madeWords(s)}`, at: when(s) })),
    ...sounds.filter((s) => making(s) || failedToday(s)).map((s) => ({ key: `s${s.id}`, page: 'sounds', art: CARD_ART.sounds, name: s.name || 'A sound', fail: s.status === 'error', sub: s.status === 'error' ? 'Sound · it didn’t finish' : `Sound · ${madeWords(s)}`, at: when(s) }))
  ].sort((a, b) => b.at.localeCompare(a.at))
  const voiceless = voices ? cast.filter((x) => x.none) : []

  // Recent: the last four things made, any kind
  const recent = useMemo(() => {
    const all = [
      ...songs.filter((s) => s.status === 'success' && s.file).map((s) => ({ kind: 'song', id: `m${s.id}`, at: when(s), file: s.file, title: s.name, sub: `${s.remix ? 'Remix' : s.instrumental ? 'Score' : 'Song'} · ${Math.round(s.seconds || 0)} s`, item: s })),
      ...sounds.filter((s) => s.status === 'success' && s.files?.[0]).map((s) => ({ kind: 'sound', id: `s${s.id}`, at: when(s), file: s.files[0].file, title: s.name, sub: `Sound · ${s.seconds} s${s.takes > 1 ? ` · ${s.takes} takes` : ''}`, item: s })),
      ...lines.filter((l) => l.file).map((l) => ({ kind: 'line', id: `l${l.id}`, at: when(l), file: l.file, duration: l.duration, title: `“${l.text}”`, sub: `Line · ${l.voice}`, item: l })),
      ...(voices || []).filter((v) => v.reference).map((v) => ({ kind: 'voice', id: `v${v.id}`, at: when(v), file: v.reference, title: `${v.name}’s voice`, sub: `Voice · ${v.description ? 'from words' : 'from a recording'}`, item: v }))
    ]
    return all.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4)
  }, [songs, sounds, lines, voices])

  const k = KINDS.find((x) => x.page === kind)
  function make() {
    if (!words.trim()) return
    giveWords(kind, words)
    setWords('')
    go(kind)
  }
  function useIt(r) {
    if (r.kind === 'line') return sendToCreate?.(r.item)
    go(r.kind === 'song' ? 'music' : r.kind === 'sound' ? 'sounds' : 'voices')
  }

  return (
    <div className="workflows audio-home pk-audio-home">
      <Stage effect="pulse" art="audio" title="Hear it" kicker="Voices, lines, songs and sounds">
        <div className="segmented pk-audio-kinds" role="radiogroup" aria-label="What to make">
          {KINDS.map((x) => (
            <button key={x.page} role="radio" aria-checked={kind === x.page} className={kind === x.page ? 'on' : ''} onClick={() => setKind(x.page)}>
              {x.label}
            </button>
          ))}
        </div>
        <QuickBar label={k.placeholder} placeholder={k.placeholder} value={words} onChange={setWords} goLabel="Make it" disabled={!words.trim()} onGo={make} />
      </Stage>

      <Group id="audio-waiting" title="Waiting for you" sub="What’s being made, and what needs you. Nothing here means nothing is stuck." className="pk-audio-waiting">
        {waiting.length || voiceless.length ? (
          <div className="pk-waiting">
            {waiting.map((w) => (
              <WaitingCard key={w.key} status={w.fail ? 'next' : 'run'} statusWords={w.fail ? 'Didn’t finish' : 'Making'} picture={w.art} name={w.name} sub={w.sub} action={w.fail ? 'See why' : 'Watch it'} onOpen={() => go(w.page)} />
            ))}
            {voiceless.slice(0, 2).map(({ c }) => (
              <WaitingCard key={`c${c.id}`} status="next" statusWords="Next step" picture={face(c)} name={`${c.name} has no voice`} sub="Their lines need one before they can speak" action="Give a voice" onOpen={() => go('voices')} />
            ))}
          </div>
        ) : (
          <p className="small dim pk-audio-none">Nothing is waiting. Anything you start shows here until it’s done.</p>
        )}
      </Group>

      <div className="pk-audio-two">
        <Group id="audio-recent" title="Recent" sub="The last things you made. Play one, then use it." className="pk-audio-recent">
          {recent.length ? (
            <div className="track-list">
              {recent.map((r) => (
                <Track
                  key={r.id}
                  file={r.file}
                  duration={r.duration}
                  title={r.title}
                  meta={r.sub}
                  actions={
                    <button className="btn btn-small" onClick={() => useIt(r)}>
                      {r.kind === 'line' ? 'Use in a shot' : r.kind === 'song' ? 'Open in Music' : r.kind === 'sound' ? 'Open in Sounds' : 'Open in Voices'}
                    </button>
                  }
                />
              ))}
            </div>
          ) : (
            <p className="small dim pk-audio-none">Nothing yet. What you make shows here, ready to play.</p>
          )}
        </Group>

        {cast.length > 0 && (
          <Group id="audio-cast" title="Your cast" sub="Who has a voice." className="pk-audio-cast">
            <div className="pk-audio-cast-cards">
              {cast.map(({ c, words: w, none, said }) => (
                <div key={c.id} className={`pk-audio-castcard ${none ? 'none' : ''}`}>
                  <div className="pk-audio-castpic">
                    {face(c) ? <img src={face(c)} alt="" /> : <VoiceAvatar name={c.name} size={56} />}
                    <StatusPill status={none ? 'next' : 'done'}>{none ? 'No voice' : 'Voice'}</StatusPill>
                  </div>
                  <b>{c.name}</b>
                  <small className="dim">{none ? w : `${w}${said ? ` · ${said} line${said === 1 ? '' : 's'}` : ''}`}</small>
                  <button className={`btn btn-small ${none ? 'btn-primary' : ''}`} onClick={() => go(none ? 'voices' : 'lines')}>
                    {none ? 'Give a voice' : 'New line'}
                  </button>
                </div>
              ))}
            </div>
          </Group>
        )}
      </div>

      <Group id="audio-tools" title="Tools" sub="Each one opens its own page." className="pk-audio-tools">
        <div className="pk-audio-tiles">
          {AUDIO_TOOLS.map((t) => {
            const status = statusOf(t.page)
            const runs = t.page === 'voices' && cloud ? `In your ${cloud} cloud` : t.page === 'lines' && cloud ? 'Same engine as Voices' : 'Free on your PC'
            return (
              <button key={t.page} className="pk-audio-tile" id={`audio-${t.page}`} onClick={() => go(status?.[1] === 'Needs a voice' ? 'voices' : t.page)} title={`${t.about} ${runs}.`}>
                <span className="pk-audio-tile-art" style={CARD_ART[t.page] ? { backgroundImage: `url("${CARD_ART[t.page]}")` } : undefined} aria-hidden="true" />
                <span className="pk-audio-tile-body">
                  <span className="pk-audio-tile-name">{t.name}</span>
                  <span className="small dim">{FLOW[t.page]?.short}</span>
                  {status && <StatusPill status={status[0]}>{status[1]}</StatusPill>}
                </span>
              </button>
            )
          })}
        </div>
      </Group>
    </div>
  )
}
