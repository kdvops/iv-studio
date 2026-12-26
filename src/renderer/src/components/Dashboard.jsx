import { useEffect, useMemo, useState, lazy, Suspense } from 'react'
import { fileUrl } from './edit/model'
import { media, poster } from '../media'
import { ART } from './Hero'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import { sendIdea } from './PromptWriter'
import { toSets, Viewer } from './MediaLibrary'
import { Poster, Rail } from './PosterRails'
import Loading from './Loading'
import { AgentPanel, useAgentRun } from './AgentRun'
import WhatsNew, { NewsChip } from './WhatsNew'
import { askAgent, useAgentName } from './ChatPanel'
import { ask } from './Confirm'
import { frameHuntBest, isRunning, watchRenders } from '../renders'
import { FlowCard, Group, RunsLegend, StartChips, WaitingCard, renderWords } from './PageKit'
import { shotRank } from './Library'
import { STEPS } from './Projects'
import { finalsWords, isFinal } from '../../../service/queuemath'
import { suggestions } from '../suggest'

// The home page (all-pages redesign, Matthew 2026-12-21 "lets build these into the new 1.3 update"): Waiting for you
// first (takes to pick, renders running, a project's next step, tonight's finals, each with one button, and nothing at
// all when nothing waits), then Start something as cards filtered by "I'm starting with", each saying what goes in,
// what comes out and what it runs on, then Recent and Your cast side by side as rows of posters (PosterRails.jsx).
// Start something: id (start(id)), name, page art, what it takes, in, out, runs (PageKit RUNS), its own runs words
const QUICK = [
  { id: 'shot', name: 'Shot', art: 'shots', starts: ['idea', 'picture', 'video', 'character'], input: 'An idea in words', output: 'A few previews to pick from', runs: 'mixed', runsLabel: 'H3 free, or online models', about: 'An idea in plain words becomes H3 previews. Start from a picture, your characters, or a video to carry on, and pick the take you like.' },
  { id: 'picture', name: 'Picture', art: 'library', starts: ['idea', 'picture', 'character'], input: 'Words, or a picture to edit', output: 'New pictures', runs: 'mixed', runsLabel: 'Free models, or online ones', about: 'Make or edit a picture with your image models, on this PC or online with the price shown first.' },
  { id: 'film', name: 'Short film', art: 'projects', starts: ['idea'], input: 'An idea or a script', output: 'Scenes, takes and a rough cut', runs: 'agent', runsLabel: 'Your agent writes, your PC renders', about: 'A script becomes shots, takes and a rough cut, scene by scene.' },
  { id: 'edit', name: 'Edit', art: 'edit', starts: ['video'], input: 'Your renders and a song', output: 'A cut on a timeline', runs: 'free', about: 'Your renders, music and titles on a timeline, exported as one film.' },
  { id: 'music', name: 'Song', art: 'music', starts: ['idea'], input: 'A mood or lyrics', output: 'A song or a score', runs: 'free', about: 'A song or a score, made on this PC.' },
  { id: 'line', name: 'Voice line', art: 'lines', starts: ['idea', 'character'], input: 'Words and a character', output: 'The line in their voice', runs: 'free', about: "Words in a character's own voice, made on this PC." },
  { id: 'character', name: 'Character', art: 'characters', starts: ['picture', 'character'], input: 'A face, or a few photos', output: 'An actor who looks the same in every shot', runs: 'mixed', runsLabel: 'Ready-made free, training paid', about: 'Design and train a recurring actor, or get Tess or Theo ready-made.' },
  { id: 'sizzle', name: 'Website film', art: 'sizzle', starts: ['website'], input: 'A web address', output: 'A promo film from the real site', runs: 'agent', runsLabel: 'Your agent plans, your PC renders', about: 'A web address becomes a promo film made from the real site.' }
]
const STARTS = [
  ['idea', 'An idea'],
  ['picture', 'A picture'],
  ['video', 'A video'],
  ['character', 'A character'],
  ['website', 'A website']
]
const DASH_RUNS = { free: 'Free on your PC', agent: 'Uses your Claude or ChatGPT', paid: 'Paid, price shown first', mixed: 'Your choice: free or paid' }
const WAIT_MAX = 4
// a film or commercial still going: touched in the last two weeks and not at its last step
const FRESH_DAYS = 14
const stillGoing = (p) => ['short', 'ad', undefined].includes(p.kind) && p.step !== 'watch' && Date.now() - new Date(p.updatedAt || 0).getTime() < FRESH_DAYS * 864e5
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

// What's waiting on you. Reads only what Shots, Projects, the renders and the queue already know.
function Waiting({ openShot, openProject, go }) {
  const [shots, setShots] = useState([])
  const [films, setFilms] = useState([])
  const [renders, setRenders] = useState([])
  const [queue, setQueue] = useState({ items: [], finals: null })
  const running = renders.filter(isRunning)
  const busy = running.length
  useEffect(() => watchRenders(setRenders), [])
  // shots again whenever the number rendering changes: a finished render is a take to pick
  useEffect(() => {
    window.ivstudio.projects.list().then(setShots, () => {})
  }, [busy])
  useEffect(() => {
    window.ivstudio.productions.list().then(setFilms, () => {})
    const q = window.ivstudio.runQueue
    if (!q) return
    q.list().then(setQueue, () => {})
    return q.onUpdate((next) => setQueue(next))
  }, [])
  const label = Object.fromEntries(STEPS)
  const finals = queue.items.filter((i) => isFinal(i) && ['needs_ok', 'waiting'].includes(i.status))
  const runningShots = new Set(running.map((r) => r.projectId).filter(Boolean))
  const cards = [
    ...shots
      .filter((p) => shotRank(p) === 0)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .map((p) => ({ key: `shot:${p.id}`, status: 'pick', video: p.cover && !p.coverPicture ? media(p.cover) : null, still: p.coverPicture ? null : poster(p.cover), picture: p.coverPicture ? fileUrl(p.coverPicture) : null, name: p.name, sub: p.previews > 1 ? plural(p.previews, 'take') : null, action: 'Pick a take', onOpen: () => openShot(p.id) })),
    ...running.map((r) => ({
      key: `render:${r.key}`,
      status: 'run',
      picture: ART.create,
      name: r.name || 'Your render',
      sub: renderWords(r.state),
      action: r.projectId ? 'Watch it' : 'Open the tray',
      onOpen: () => (r.projectId ? openShot(r.projectId) : window.dispatchEvent(new CustomEvent('iv:open-tray')))
    })),
    ...films
      .filter(stillGoing)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, 2)
      .map((p) => {
        const at = Math.max(0, STEPS.findIndex(([id]) => id === (p.step || 'idea')))
        return { key: `film:${p.id}`, status: 'next', picture: p.cover ? fileUrl(p.cover) : ART.projects, name: p.name, sub: `${p.kind === 'ad' ? 'Commercial' : 'Short film'} · ${label[p.step] || 'Idea'}, step ${at + 1} of ${STEPS.length}`, action: 'Continue', onOpen: () => openProject(p.id) }
      }),
    ...(finals.length ? [{ key: 'finals', status: 'tonight', statusWords: `Finals tonight · ${finals.length}`, picture: ART.shots, name: 'Overnight list', sub: finalsWords(queue.finals || {}, queue.items), action: 'Open the list', onOpen: () => window.dispatchEvent(new CustomEvent('iv:open-tray')) }] : [])
  ].filter((c) => !(c.status === 'pick' && runningShots.has(c.key.slice(5))))
  if (!cards.length) return null
  // one row: up to two places for a render, the overnight list or a film (one film, while takes wait), the rest for the
  // newest takes to pick
  const picks = cards.filter((c) => c.status === 'pick')
  const room = Math.max(1, WAIT_MAX - picks.length)
  const next = cards.filter((c) => c.status === 'next').slice(0, room)
  const chosen = [...cards.filter((c) => !['pick', 'next'].includes(c.status)), ...next].slice(0, Math.max(2, room))
  const others = cards.filter((c) => chosen.includes(c)) // a render, then a film, then tonight's list
  const row = [...picks.slice(0, WAIT_MAX - others.length), ...others]
  return (
    <Group id="dash-waiting" title="Waiting for you" more={picks.length > row.filter((c) => c.status === 'pick').length ? [`All ${picks.length} to pick`, () => go('library')] : null} className="dash-waiting">
      <div className="pk-waiting">
        {row.map(({ key, ...c }) => (
          <WaitingCard key={key} {...c} />
        ))}
      </div>
    </Group>
  )
}

const RECENT = 12
// Recent's sounds have no picture: their page's art stands in
const SOUND_ART = { music: 'music', voice: 'lines' }
const TYPE_WORD = { video: 'Video', image: 'Picture', music: 'Song', voice: 'Voice line' }
const fileSrc = (file) => (file.path ? fileUrl(file.path) : media(file.url))
const secs = (d) => (d ? (d >= 60 ? `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}` : `${Math.round(d)}s`) : null)
const day = (at) => (at ? new Date(at).toLocaleDateString() : '')

// Your recipes (recipes.js): requests that worked in the chat, saved by its agent when you asked ("save this as a
// recipe"). A click sends it to the chat again; × takes the button away.
function Recipes({ notify }) {
  const [list, setList] = useState([])
  const agent = useAgentName()
  useEffect(() => {
    window.ivstudio.recipes.list().then(setList, () => {})
    return window.ivstudio.recipes.onChange(setList)
  }, [])
  if (!list.length) return null
  async function remove(r) {
    if (!(await ask({ title: `Remove “${r.name}”?`, message: 'The button goes from the Dashboard. You can ask the chat to save it again.', confirm: 'Remove it' }))) return
    try {
      setList(await window.ivstudio.recipes.remove(r.id))
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <div className="dash-recipes">
      <p className="mono small dim">Your recipes{agent ? ` · ${agent} makes them again` : ''}</p>
      <div className="recipe-row">
        {list.map((r) => (
          <span key={r.id} className="recipe">
            <button className="recipe-go" disabled={!agent} title={agent ? r.instruction : 'Install Claude or ChatGPT to use recipes'} onClick={() => askAgent({ text: r.instruction, about: `the recipe “${r.name}”`, send: true })}>
              <span className="recipe-name">{r.name}</span>
              {r.note && <span className="small dim">{r.note}</span>}
            </button>
            <button className="lora-chip-x recipe-x" aria-label={`Remove the recipe ${r.name}`} onClick={() => remove(r)}>
              ×
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}

// the game only loads when someone presses Play
const FrameHunt = lazy(() => import('./FrameHunt'))

// While something renders: Frame Hunt, with your best, a click away
function WhileYouWait() {
  const [running, setRunning] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [best, setBest] = useState(frameHuntBest)
  useEffect(() => watchRenders((list) => setRunning(list.filter(isRunning).length)), [])
  useEffect(() => {
    if (!playing) setBest(frameHuntBest())
  }, [playing])
  useEffect(() => {
    if (!playing) return
    const key = (e) => e.key === 'Escape' && setPlaying(false)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [playing])
  if (!running && !playing) return null
  return (
    <>
      <div className="while-you-wait">
        <span className="mono while-you-wait-kicker">{running ? `${running} rendering · while you wait` : 'While you wait'}</span>
        <span className="while-you-wait-name">Frame Hunt</span>
        <span className="mono small dim">{best.score ? `Your best: ${best.score} · level ${best.level}` : 'No best yet'}</span>
        <button className="btn btn-small btn-primary" onClick={() => setPlaying(true)}>
          ▶ Play
        </button>
      </div>
      {playing && (
        <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setPlaying(false)}>
          <div className="modal render-popup" role="dialog" aria-modal="true" aria-label="Frame Hunt">
            <div className="modal-head">
              <span className="mono render-popup-kicker">While you wait</span>
              <span className="spacer" />
              <button className="lora-chip-x" aria-label="Close" onClick={() => setPlaying(false)}>
                ×
              </button>
            </div>
            <Suspense fallback={<p className="small dim">Loading the game…</p>}>
              <FrameHunt />
            </Suspense>
          </div>
        </div>
      )}
    </>
  )
}

export default function Dashboard(ctx) {
  const { characters, start, startShotWith, go, notify, info, setup, openShot, openProject } = ctx
  const [idea, setIdea] = useState('')
  const [from, setFrom] = useState('any')
  // a Mac has no NVIDIA GPU for H3: until the cloud is on, say where shots render
  const macLocal = info?.platform === 'darwin' && setup && !setup.remote
  const [items, setItems] = useState(null)
  const [edits, setEdits] = useState([])
  const [voices, setVoices] = useState([])
  const [work, setWork] = useState(null) // the shots' cast and the projects, for the box's ideas
  const [ready, setReady] = useState([])
  const [open, setOpen] = useState(null)
  const [newsOpen, setNewsOpen] = useState(false)
  // the person's own Claude Code or Codex can make the idea here instead (AgentRun.jsx)
  const agent = useAgentRun()
  const agentBusy = agent?.run?.status === 'running'
  const letAgent = async () => {
    try {
      await window.ivstudio.agentRun.start(idea)
      setIdea('')
    } catch (err) {
      notify(err.message)
    }
  }
  useEffect(() => {
    window.ivstudio.library.all().then(setItems, (err) => (notify(err.message), setItems([])))
    window.ivstudio.edits.list().then(setEdits, () => {})
    window.ivstudio.voices.list().then(setVoices, () => {})
    window.ivstudio.characters.catalog().then(setReady, () => {})
    Promise.all([window.ivstudio.projects.list(), window.ivstudio.productions.list()]).then(([shots, films]) => setWork({ shots, films }), () => setWork({}))
  }, [])
  // what the empty box types: from the cast and the projects on this PC (suggest.js), nothing personal in Incognito
  const ideas = useMemo(() => (work ? suggestions({ characters: characters || [], ...work, incognito: !!info?.incognito }) : null), [work, characters, info?.incognito])
  const sets = items ? toSets(items).slice(0, RECENT) : []
  const face = (c) => c.picture || ready.find((r) => r.id === c.id)?.picture
  const voiceOf = (c) => voices.find((v) => v.id === c.voiceId)
  const startChips = [['any', 'Anything', QUICK.length], ...STARTS.map(([id, text]) => [id, text, QUICK.filter((q) => q.starts.includes(id)).length])]

  return (
    <div className="dashboard">
      <Stage effect="pulse" art="eye" title="What if?" kicker="Infinite Variance Studio" help="home">
        {/* straight into Create, where the prompt writer turns the words into a shot (PromptWriter sendIdea) */}
        <QuickBar
          label="What do you want to make?"
          placeholder="What do you want to make? A fox crossing a frozen lake at dawn…"
          value={idea}
          onChange={setIdea}
          typing={ideas}
          onTry={(s) => (s.film ? openProject(s.film) : setIdea(s.text))}
          goLabel="Make it"
          disabled={!idea.trim()}
          onGo={() => (start('shot'), sendIdea(idea, true), setIdea(''))}
          after={
            agent?.pick && (
              <button
                className="btn agent-go"
                disabled={!idea.trim() || agentBusy || agent.cloud}
                title={agent.cloud ? `${agent.name} only renders on this PC: switch Cloud to This PC to use it` : agentBusy ? `${agent.name} is still working on the last idea` : `${agent.name} writes the prompt and renders the previews here, on this PC`}
                onClick={letAgent}
              >
                Let {agent.name} make it
              </button>
            )
          }
        />
      </Stage>
      <AgentPanel run={agent?.run} go={go} onStop={() => window.ivstudio.agentRun.stop().catch((err) => notify(err.message))} onDismiss={() => window.ivstudio.agentRun.dismiss().catch(() => {})} />
      {/* once after an update: a small button that opens what this version brought (news.js, WhatsNew.jsx); all of
          it stays on Settings → Updates */}
      <NewsChip news={ctx.news} onOpen={() => setNewsOpen(true)} onDismiss={ctx.dismissNews} />
      <WhileYouWait />
      {newsOpen && ctx.news && <WhatsNew news={ctx.news} go={go} onClose={() => (setNewsOpen(false), ctx.dismissNews())} />}
      {macLocal && (
        <p className="notice">
          On a Mac, shots render in the cloud: MiniMax H3 needs an NVIDIA graphics card. Set up your own RunPod or Modal account, or Comfy Cloud, and IV Studio sends the work there.{' '}
          <button className="link-btn" onClick={() => go('cloud')}>
            Set up the cloud →
          </button>
        </p>
      )}

      <Waiting openShot={openShot} openProject={openProject} go={go} />

      <Group id="dash-start" title="Start something" sub="Pick what you have. Each card says what goes in, what comes out and what it runs on." className="dash-start-group">
        <StartChips chips={startChips} value={from} onChange={setFrom} />
        <RunsLegend runs={DASH_RUNS} />
        <div className={`wf-cards ${from === 'any' ? 'look-bento' : 'look-rows'}`}>
          {QUICK.filter((q) => from === 'any' || q.starts.includes(from)).map((q) => (
            <FlowCard key={q.id} id={`dash-${q.id}`} art={ART[q.art]} name={q.name} input={q.input} output={q.output} runs={q.runs} runsLabel={q.runsLabel || DASH_RUNS[q.runs]} about={q.about} onOpen={() => start(q.id)} />
          ))}
        </div>
      </Group>

      <div className="proj-rails dash-rails">
        <Recipes notify={notify} />

        <div className="dash-two">
        <Rail label="Recent" className="dash-recent" more={['Everything in the Library', () => go('media')]}>
          {items === null && <Loading label="Loading your renders" />}
          {items && sets.length === 0 && <p className="dim dash-rail-empty">Nothing made yet. Start with a shot or a picture above.</p>}
          {sets.map((s, n) => {
            const c = s.cover
            const count = s.items.length
            return (
              <Poster
                key={s.key}
                n={n}
                video={c.type === 'video' ? fileSrc(c.file) : null}
                art={c.type === 'image' ? fileSrc(c.file) : SOUND_ART[c.type] ? ART[SOUND_ART[c.type]] : null}
                cover={c.type === 'image'}
                plus={[s.group || TYPE_WORD[c.type], count > 1 && `${count} ${c.type === 'image' ? 'pictures' : 'versions'}`].filter(Boolean).join(' · ')}
                name={s.name}
                sub={[c.tile || [c.detail, secs(c.duration)].filter(Boolean).join(' · ') || c.variant, day(s.at)].filter(Boolean).join(' · ')}
                title={s.name}
                onClick={() => setOpen([n, 0])}
              />
            )
          })}
        </Rail>
        {open && sets[open[0]] && <Viewer sets={sets} at={open} setAt={setOpen} onClose={() => setOpen(null)} onDeleted={() => (setOpen(null), notify('Deleted.', 'ok'), window.ivstudio.library.all().then(setItems, () => {}))} edits={edits} {...ctx} />}

        <Rail label="Your cast" className="dash-cast" more={['All characters', () => go('characters')]}>
          {characters.map((c, n) => {
            const v = voiceOf(c)
            return (
              <Poster
                key={c.id}
                n={n}
                art={face(c) ? fileUrl(face(c)) : ART.characters}
                cover={!!face(c)}
                aspect="3:4"
                plus={v ? `Voice · ${v.name}` : 'No voice yet'}
                name={c.name}
                sub="New shot with them"
                title={`A new shot with ${c.name}`}
                onClick={() => startShotWith(c.id)}
                corner={v ? { label: 'Say a line', icon: 'tune', onClick: () => start('line') } : null}
              />
            )
          })}
          <Poster n={characters.length} kind="new" art={ART.characters} icon="cast" plus="+ New" name="A character" sub={characters.length ? 'Design or train another actor.' : 'Get Tess or Theo, or train your own.'} onClick={() => start('character')} />
        </Rail>
        </div>
      </div>
    </div>
  )
}
