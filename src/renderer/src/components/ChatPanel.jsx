import { useEffect, useRef, useState } from 'react'
import { AgentRows, useAgentSetup } from './AgentSetup'
import ActivityLog from './ActivityLog'
import { selectionFor } from '../selection'
import { chatLines } from '../chatText'
import { mediaUrl } from '../fileurl'
import { useVoiceRecorder } from '../voiceRecorder'
import Help from './Help'
import { spendText } from '../spend'
import ChatModelPicker from './ChatModelPicker'

const fileUrl = (p) => mediaUrl(`ivfile://local/?p=${encodeURIComponent(p)}`)
const tokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n || 0))
// a chat's cost on OpenRouter: small sums need their cents' fractions
const dollars = (n = 0) => (n > 0 && n < 0.01 ? `$${n.toFixed(4)}` : `$${(n || 0).toFixed(2)}`)
const timeOf = (at) => (at ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '')

// The chat with the person's own Claude Code, Codex or Hermes (src/service/agentchat.js): a panel down the right side, over
// whatever page is open. Every IV Studio tool; anything that deletes, costs money, installs or changes Settings shows
// an Allow card first.
const NAMES = { claude: 'Claude', codex: 'ChatGPT', hermes: 'Hermes', local: 'Local AI', openrouter: 'OpenRouter' }
// whose plan or models a chat runs on
const PLAN = { claude: 'Claude', codex: 'ChatGPT', hermes: 'Hermes', local: 'Ollama', openrouter: 'OpenRouter' }
const RENDER = { queued: 'waiting', running: 'rendering', success: 'done', error: 'failed', cancelled: 'cancelled', unknown: '' }
const KIND = { previews: 'Previews', finish: 'Finish', enhance: 'Enhance' }
const IDEAS = ['Make a 5 second shot of a fox crossing a frozen lake at dawn', 'Which of my shots aren’t finished yet?', 'Make 10 takes of my last idea overnight', 'What can you do in IV Studio?']
// what to suggest on a page that's about one thing
const PAGE_IDEAS = {
  edit: ['Tighten the middle', 'Add a calm song under it', 'Put captions on', 'Export it as an MP4'],
  projects: ['Let’s make a short film together, one step at a time', 'Which of my films aren’t finished?', 'Start a music video from a song', 'What can you do in IV Studio?'],
  project: ['Take this film to a rough cut, one step at a time', 'Write the script for this film', 'Sketch the shots for this film', 'What’s left to do on this film?'],
  home: ['Make 10 variations of my last idea overnight, three takes each', 'Make a 5 second shot of a fox crossing a frozen lake at dawn', 'Which of my shots aren’t finished yet?', 'What can you do in IV Studio?']
}
export const ideasFor = (page) => PAGE_IDEAS[page] || IDEAS
// a small picture on each starter, by what it asks for
const IDEA_ICONS = [
  [/overnight|variations|takes of/i, 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  [/finished|left to do|which of/i, 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'],
  [/song|music/i, 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
  [/caption|script|write/i, 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4'],
  [/shot|film|cut|sketch|export|tighten/i, 'M3 5h18v14H3zM7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4'],
  [/./, 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6']
]
const ideaIcon = (t) => IDEA_ICONS.find(([re]) => re.test(t))[1]
// The parameters on an Allow card, in words: "previews" → "Previews", "confirm_cost" → "Confirm cost"
const argName = (k) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
// Steps in a row fold into one line (StepsLine)
function foldSteps(entries) {
  const out = []
  entries.forEach((e, i) => {
    const last = out[out.length - 1]
    if (e.kind === 'step' && last?.kind === 'steps') last.items.push(e)
    else out.push(e.kind === 'step' ? { kind: 'steps', items: [e], key: i } : { ...e, key: i })
  })
  return out
}
const AGENT_SIDE = new Set(['agent', 'steps', 'ask', 'undo', 'spent', 'problem', 'compact', 'report'])

// Anywhere in the app can hand the chat a question (App.jsx listens for iv:ask and opens the panel): about is what
// it's about (a run, a failed render, a picture), shown above the message box and sent with the message; send: send
// it at once (a button that says what it asks, like "Ask Claude Code to fix it"), or leave it typed for the person.
export const askAgent = ({ text = '', about = null, send = false } = {}) => window.dispatchEvent(new CustomEvent('iv:ask', { detail: { text, about, send } }))

// The agent a button can name ("Ask Claude Code ..."), or null when neither is installed (the button then doesn't
// show). One look per window, shared by every button on the page.
let agentLook = null
export function useAgentName() {
  const [name, setName] = useState(null)
  useEffect(() => {
    let live = true
    if (!agentLook) agentLook = window.ivstudio.chat.status().then((s) => (NAMES[s.chat?.engine || s.preferred] ? s.agentName || NAMES[s.chat?.engine || s.preferred] : null), () => null)
    agentLook.then((n) => live && setName(n))
    // look again after a while: one may have been installed since
    const t = setTimeout(() => (agentLook = null), 15000)
    return () => ((live = false), clearTimeout(t))
  }, [])
  return name
}

export function useChat() {
  const [status, setStatus] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => window.ivstudio.chat.status().then((s) => live && setStatus(s), () => {})
    load()
    const off = window.ivstudio.chat.onChange((chat) => live && setStatus((s) => (s ? { ...s, chat } : s)))
    return () => ((live = false), off())
  }, [])
  const reload = () => window.ivstudio.chat.status().then(setStatus, () => {})
  return [status, reload]
}

export function ChatButton({ open, popped = false, busy, onClick }) {
  return (
    <button className={`chat-open mono ${open ? 'on' : ''}`} onClick={onClick} aria-expanded={open} title={popped ? 'The chat is in its own window: bring it forward' : open ? 'Close the chat' : 'Chat with your Claude, ChatGPT or Hermes'}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5h16v11H9l-5 4z" />
      </svg>
      <span className="chat-open-label">Chat</span>
      {busy && <span className="chat-open-dot" aria-label="working" />}
    </button>
  )
}

// a dropped or picked file, by its kind (agentchat.js attachmentOf decides for the agent; this is for the chips)
const FILE_KIND = [
  ['picture', /\.(png|jpe?g|webp|bmp|gif)$/i, '▣'],
  ['video', /\.(mp4|mov|webm|mkv|avi|m4v)$/i, '▶'],
  ['sound', /\.(wav|mp3|flac|m4a|ogg|aac)$/i, '♪'],
  ['text', /\.(txt|md|fountain|srt|vtt|json|csv)$/i, '¶']
]
const fileOf = (p) => {
  const k = FILE_KIND.find(([, re]) => re.test(p))
  return k ? { path: p, name: p.split(/[\\/]/).pop(), kind: k[0], icon: k[2] } : null
}
const FileChip = ({ f, onRemove }) => (
  <span className={`chat-file ${f.kind}`} title={f.path}>
    <span aria-hidden="true">{f.icon || FILE_KIND.find(([k]) => k === f.kind)?.[2]}</span>
    <span className="chat-file-name">{f.name}</span>
    {onRemove && (
      <button className="lora-chip-x" aria-label={`Take ${f.name} off`} onClick={onRemove}>
        ×
      </button>
    )}
  </span>
)

// the agent's markdown shown as formatting (chatText.js), built from React elements, never HTML
const Parts = ({ parts }) =>
  parts.map((p, i) => (p.b ? <strong key={i}>{p.t}</strong> : p.i ? <em key={i}>{p.t}</em> : p.code ? <code key={i} className="ct-code">{p.t}</code> : <span key={i}>{p.t}</span>))

function ChatText({ text }) {
  return (
    <div className="chat-text md">
      {chatLines(text).map((l, i) =>
        l.kind === 'rule' ? (
          <hr key={i} className="ct-rule" />
        ) : l.kind === 'head' ? (
          <div key={i} className="ct-head">
            <Parts parts={l.parts} />
          </div>
        ) : l.kind === 'bullet' ? (
          <div key={i} className="ct-bullet" style={l.indent ? { marginLeft: Math.min(l.indent, 8) * 6 } : undefined}>
            <span className="ct-mark">{l.mark}</span>
            <span>
              <Parts parts={l.parts} />
            </span>
          </div>
        ) : l.parts.length ? (
          <div key={i}>
            <Parts parts={l.parts} />
          </div>
        ) : (
          <div key={i} className="ct-gap" />
        )
      )}
    </div>
  )
}

// Copy on each of the agent's replies (GitHub #66): the whole reply as written, Markdown and all, for another
// assistant or a document.
function CopyReply({ text }) {
  const [done, setDone] = useState(false)
  if (!text) return null
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => (setDone(true), setTimeout(() => setDone(false), 1500)),
      () => {}
    )
  return (
    <button type="button" className={`chat-copy mono ${done ? 'done' : ''}`} onClick={copy} aria-label="Copy this reply" title="Copy this reply, with its Markdown">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        {done ? <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M5.5 5.5V3.2c0-.4.3-.7.7-.7h6.6c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7h-2.3M3.2 5.5h6.6c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7H3.2c-.4 0-.7-.3-.7-.7V6.2c0-.4.3-.7.7-.7z" fill="none" stroke="currentColor" strokeWidth="1.3" />}
      </svg>
      {done ? 'Copied' : 'Copy'}
    </button>
  )
}

function Entry({ e, onAnswer, onUndo, onOpenShot, agentName, userName, first }) {
  if (e.kind === 'you')
    return (
      <div className="chat-row you">
        {first && userName && <span className="chat-name chat-name-you mono">{userName}</span>}
        <div className="chat-bubble you">
          {e.files?.length > 0 && (
            <div className="chat-files">
              {e.files.map((f) => (
                <FileChip key={f.path} f={f} />
              ))}
            </div>
          )}
          <span className="chat-text">{e.text}</span>
          {e.at && <span className="chat-time mono">{timeOf(e.at)}</span>}
        </div>
      </div>
    )
  // the agent's words: plain text under its name (TurnHead), not in a box
  if (e.kind === 'agent')
    return (
      <div className="chat-row agent">
        <div className="chat-bubble agent" title={e.at ? timeOf(e.at) : undefined}>
          <ChatText text={e.text} />
          <CopyReply text={e.text} />
        </div>
      </div>
    )
  if (e.kind === 'steps') return <StepsLine items={e.items} />
  // the agent summarised the conversation to make room in its context window (agentrun.js parseLine 'compact')
  if (e.kind === 'compact')
    return (
      <div className="chat-divider mono small" role="note">
        <span>
          Earlier messages were summarized to make room{e.before ? ` (${tokens(e.before)} tokens before)` : ''}
        </span>
      </div>
    )
  if (e.kind === 'problem') return <div className="chat-problem small" role="alert">{e.text}</div>
  // an overnight batch's morning report (batches.js): what rendered, and the best takes to open
  if (e.kind === 'report')
    return (
      <div className="chat-report" role="group" aria-label={`Overnight batch ${e.title}`}>
        <div className="chat-report-title mono small">Overnight batch · {e.title}</div>
        <p className="small">{e.text}</p>
        {e.picks?.length > 0 && (
          <div className="chat-report-picks">
            {e.picks.map((p) => (
              <button key={`${p.jobId}-${p.candidate}`} className="btn btn-small" disabled={!p.projectId} onClick={() => onOpenShot?.(p.projectId)}>
                {p.label}
              </button>
            ))}
          </div>
        )}
        <Dailies entry={e} />
      </div>
    )
  // an edit the agent changed: put it back as it was
  if (e.kind === 'undo')
    return (
      <div className="chat-undo mono small">
        <span>Changed “{e.name}”</span>
        {e.done ? (
          <span className="dim">· undone</span>
        ) : (
          <button className="link-btn mono small" onClick={() => onUndo?.(e.id)}>
            Undo this change
          </button>
        )}
      </div>
    )
  // a paid step that started (spending.js): under the limit, or Allowed on its card
  if (e.kind === 'spent')
    return (
      <div className="chat-spent mono small">
        Spent {spendText(e)}{e.auto ? ', under your limit' : ', Allowed'}
        {e.today && <span className="dim"> · {e.today}</span>}
      </div>
    )
  if (e.kind === 'step')
    return (
      <div className={`chat-step mono small ${e.error ? 'err' : ''}`} title={e.error || undefined}>
        <span aria-hidden="true">{e.error ? '!' : '✓'}</span> {e.label}
        {e.count > 1 && <span className="dim"> ×{e.count}</span>}
        {e.error && <span className="chat-step-why">{e.error}</span>}
      </div>
    )
  if (e.kind === 'ask') {
    const args = Object.entries(e.args || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')
    return (
      <div className={`chat-ask ${e.answer ? 'answered' : ''}`} role={e.answer ? undefined : 'group'} aria-label={`Allow ${agentName}: ${e.label}?`}>
        <div className="chat-ask-top">
          <div className="chat-ask-title">Allow {agentName} to go ahead?</div>
          <div className="chat-ask-what">{e.label}</div>
          <p className="chat-ask-why small">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5.5M12 16.5h.01" />
            </svg>
            <span>{e.why}</span>
          </p>
        </div>
        {args.length > 0 && (
          <dl className="chat-ask-args small">
            {args.slice(0, 6).map(([k, v]) => (
              <div key={k}>
                <dt>{argName(k)}</dt>
                <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        )}
        {e.answer ? (
          <p className="small chat-ask-answer">{e.answer === 'allow' ? '✓ Allowed' : e.answer === 'deny' ? 'Not allowed' : 'Not answered'}</p>
        ) : (
          <div className="chat-ask-btns">
            <button className="btn btn-primary chat-ask-yes" onClick={() => onAnswer(e.id, true)}>
              Allow
            </button>
            <button className="btn chat-ask-no" onClick={() => onAnswer(e.id, false)}>
              Don’t allow
            </button>
          </div>
        )}
      </div>
    )
  }
  return null
}

// The steps the agent took in a row, as one line that opens: "Checked your setup, wrote the prompt". A step that
// went wrong shows the line open, with why.
function StepsLine({ items }) {
  const bad = items.some((s) => s.error)
  const [open, setOpen] = useState(bad)
  const words = items.map((s, i) => (i ? s.label.charAt(0).toLowerCase() + s.label.slice(1) : s.label))
  const said = items.length > 3 ? `${words.slice(0, 2).join(', ')} and ${items.length - 2} more` : words.join(', ')
  return (
    <div className={`chat-steps ${bad ? 'err' : ''} ${open ? 'open' : ''}`}>
      <button className="chat-steps-line small" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Hide the steps' : 'Show each step'}>
        {/* the pill is drawn inside a 44 px tall button */}
        <span className="chat-steps-pill">
          <span className="chat-steps-tick" aria-hidden="true">
            {bad ? '!' : '✓'}
          </span>
          <span className="chat-steps-said">{said}</span>
          <span className="chat-steps-chev" aria-hidden="true">
            ›
          </span>
        </span>
      </button>
      {open && (
        <ul className="chat-steps-list small">
          {items.map((s, i) => (
            <li key={i} className={`chat-step ${s.error ? 'err' : ''}`}>
              <span aria-hidden="true">{s.error ? '!' : '✓'}</span> {s.label}
              {s.count > 1 && <span className="dim"> ×{s.count}</span>}
              {s.error && <span className="chat-step-why">{s.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Who's talking, once at the start of each of the agent's turns: its first letter, its name and the time
const TurnHead = ({ name, at }) => (
  <div className="chat-turn-head">
    <span className="chat-av" aria-hidden="true">
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
    <span className="chat-turn-name">{name}</span>
    {at && <span className="chat-turn-time">{timeOf(at)}</span>}
  </div>
)

// How full the agent's context window is (agentchat.js applyUsage), and the chat's usage when clicked. Claude Code's
// figure is exact; Codex's is estimated from its per-turn totals. A plan's own 5-hour and weekly limits aren't given to
// apps, so they aren't here.
// The History tab: every saved conversation (the newest 20), newest first, with its agent, and New chat at the top.
function when(at) {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const days = Math.floor((Date.now() - d.getTime()) / 86400000)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (days < 1 && new Date().toDateString() === d.toDateString()) return `Today, ${time}`
  if (days < 2) return `Yesterday, ${time}`
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
function ChatList({ chats, current, busy, canStart, onOpen, onNew }) {
  return (
    <div className="chat-body chat-list">
      <div className="chat-list-top">
        <p className="small dim">{chats.length ? 'Your conversations, newest first. Open one to carry on where you left off.' : 'No conversations yet. They show up here once you send a message.'}</p>
        {canStart && (
          <button className="btn btn-small" disabled={busy} onClick={onNew} title="Start a new conversation">
            New chat
          </button>
        )}
      </div>
      {chats.length > 0 && (
        <ul className="chat-list-items">
          {chats.map((c) => (
            <li key={c.id}>
              <button className={`chat-list-item agent-${c.engine} ${c.id === current ? 'on' : ''}`} disabled={busy && c.id !== current} onClick={() => onOpen(c.id)} aria-current={c.id === current ? 'true' : undefined}>
                <span className="chat-list-title">{c.title || 'Untitled'}</span>
                <span className="chat-list-meta mono small">
                  <span className="chat-list-dot" aria-hidden="true" /> {NAMES[c.engine] || c.name}
                  <span className="dim"> · {when(c.updatedAt)}</span>
                  {c.id === current && <span className="chat-list-now"> · Open now</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ContextMeter({ usage, engine }) {
  const [open, setOpen] = useState(false)
  if (!usage || (!usage.context && !usage.turns)) return null
  const pct = usage.context && usage.window ? Math.min(100, Math.round((100 * usage.context) / usage.window)) : null
  const tone = pct == null ? '' : pct >= 90 ? 'full' : pct >= 70 ? 'warn' : ''
  const plan = PLAN[engine] || 'ChatGPT'
  const said = usage.context
    ? `${usage.approx ? 'About ' : ''}${tokens(usage.context)}${usage.window ? ` of ${tokens(usage.window)}` : ''} tokens in ${NAMES[engine] || 'the agent'}’s working memory${usage.approx ? ' (estimated)' : ''}.`
    : 'Not measured yet.'
  return (
    <>
      <button className={`chat-context ${tone}`} onClick={() => setOpen(!open)} aria-expanded={open} title={`${said} When it fills, the agent summarizes earlier messages to make room. Click for this chat’s usage.`}>
        <span className="chat-context-bar" aria-hidden="true">
          <span style={{ width: `${pct ?? 0}%` }} />
        </span>
        <span className="mono">{pct != null ? `${usage.approx ? '~' : ''}${pct}%` : tokens(usage.context || 0)}</span>
      </button>
      {open && (
        <div className="chat-usage small" role="note">
          <p>
            {said}
            {pct != null && pct >= 85 ? ' It will summarize soon; a New chat starts fresh.' : ''}
          </p>
          <p>
            This chat: {tokens(usage.input)} tokens read ({tokens(usage.cached)} from cache), {tokens(usage.output)} written, over {usage.turns} {usage.turns === 1 ? 'turn' : 'turns'}.
            {engine === 'local' ? ' It runs in Ollama on this PC: free, and nothing leaves your computer.' : engine === 'hermes' ? ' It runs on your Hermes, on the plan or key of the model you picked.' : engine === 'openrouter' ? ` It has cost ${dollars(usage.apiUsd)} on your OpenRouter key.` : usage.apiUsd > 0 ? ` At API prices about $${usage.apiUsd.toFixed(2)}; on your ${plan} plan you aren’t charged per token.` : ` It runs on your ${plan} plan.`}
          </p>
          {engine === 'openrouter' && <p className="dim">See every charge and your balance at openrouter.ai/activity.</p>}
          {engine !== 'local' && engine !== 'openrouter' && <p className="dim">Your plan’s 5-hour and weekly limits aren’t shared with other apps; see them in {engine === 'claude' ? 'Claude (Settings → Usage)' : engine === 'hermes' ? 'Hermes (hermes status)' : 'ChatGPT'}.</p>}
        </div>
      )}
    </>
  )
}

// Read aloud: on or off and which voice, kept on this PC (the chat's own choice, not the app's settings)
const SPEAK_KEY = 'iv.chatSpeak'
// the small print under the message box, once closed with its ×, stays closed on this PC
const FOOT_KEY = 'iv.chatFootHidden'
const footHidden = () => {
  try {
    return localStorage.getItem(FOOT_KEY) === '1'
  } catch {
    return false
  }
}
const readSpeak = () => {
  try {
    return { on: false, voiceId: null, ...JSON.parse(localStorage.getItem(SPEAK_KEY) || '{}') }
  } catch {
    return { on: false, voiceId: null }
  }
}

// The mic: press to talk, press send when done (or Esc to drop it). IV Studio's own Whisper writes it down
// (chat:hear); talking while the agent works stops its turn and sends the new words.
// The recording itself is shared with voice typing (voiceRecorder.js).
const useTalk = (opts) => useVoiceRecorder({ ...opts, hear: (buf) => window.ivstudio.chat.hear(buf) })

export default function ChatPanel({ status, reload, onClose, context, go, notify, ask, clearAsk, openShot, openRef, popped = false }) {
  const setup = useAgentSetup()
  const [tab, setTab] = useState('chat')
  const [text, setText] = useState('')
  const [about, setAbout] = useState(null)
  const [files, setFiles] = useState([])
  const [dropping, setDropping] = useState(false)
  const [engine, setEngine] = useState(null)
  const [speak, setSpeakState] = useState(readSpeak)
  const [voices, setVoices] = useState(null)
  const [pinned, setPinned] = useState(false)
  const [noFoot, setNoFoot] = useState(footHidden)
  const hideFoot = () => {
    setNoFoot(true)
    try {
      localStorage.setItem(FOOT_KEY, '1')
    } catch {}
  }
  const setSpeak = (patch) =>
    setSpeakState((s) => {
      const next = { ...s, ...patch }
      try {
        localStorage.setItem(SPEAK_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  // files dropped on the panel or picked with the paperclip: up to 10, of the kinds the agent can use
  const addFiles = (paths) => {
    const add = (paths || []).map(fileOf)
    const skipped = add.filter((f) => !f).length
    if (skipped) notify?.('Only pictures, videos, sound and text files (scripts, notes) can go in the chat.')
    setFiles((now) => [...now, ...add.filter((f) => f && !now.some((x) => x.path === f.path))].slice(0, 10))
  }
  const bodyRef = useRef(null)
  const inputRef = useRef(null)
  const audioRef = useRef(null)
  const chat = status?.chat
  const installed = status?.installed || {}
  const pick = chat?.engine || (engine && installed[engine] ? engine : status?.preferred)
  // what the agent is called: the name the person gave it (Settings → Your agent), else its app's name
  const call = (e) => status?.agentName || NAMES[e]
  const busy = !!chat?.busy
  const act = (fn) => async (...a) => {
    try {
      await fn(...a)
    } catch (err) {
      notify?.(err.message)
    }
  }
  // follow the conversation as it grows
  const count = chat?.entries?.length || 0
  const lastText = chat?.entries?.[count - 1]?.text
  useEffect(() => {
    const b = bodyRef.current
    if (b) b.scrollTop = b.scrollHeight
  }, [count, lastText, busy, chat?.id, tab])
  useEffect(() => {
    inputRef.current?.focus()
  }, [chat?.id])
  // the message box grows with what's typed, up to about six lines
  useEffect(() => {
    const t = inputRef.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`
  }, [text])
  // newly installed from the rows here: look again
  const agentsReady = `${!!setup?.claude?.installed}${!!setup?.codex?.installed}`
  useEffect(() => {
    reload?.()
  }, [agentsReady])
  // the voices to read replies in (Audio → Voices), once Read aloud is on
  useEffect(() => {
    if (speak.on && !voices) window.ivstudio.voices.list().then(setVoices, () => setVoices([]))
  }, [speak.on])

  // reading: 'making' while the voice is made (the first one loads the voice model, up to a few minutes on a busy
  // PC), 'playing' while it plays. readTurn drops a read that's finished after a newer message was sent.
  const [reading, setReading] = useState(null)
  const readTurn = useRef(0)
  const stopSpeaking = () => {
    readTurn.current += 1
    const a = audioRef.current
    audioRef.current = null
    if (a) a.pause()
    setReading(null)
  }
  // with the chat in its own window, the main window's page and selection come from there (App.jsx chat:setContext)
  const contextNow = () => (popped ? null : { ...(context || {}), selection: selectionFor(context?.page) })
  const sendWords = async (t, aboutNow = about, withFiles = files) => {
    stopSpeaking()
    setText('')
    setAbout(null)
    setFiles([])
    await window.ivstudio.chat.send({ text: aboutNow ? `About ${aboutNow}:\n${t}` : t, context: contextNow(), engine: pick, files: withFiles.map((f) => f.path) })
  }
  const send = act(async (words, aboutNow = about) => {
    const t = (words ?? text).trim()
    if ((!t && !files.length) || busy) return
    await sendWords(t, aboutNow)
  })
  // spoken words: sent at once; if the agent is mid-answer, its turn stops first (renders it started keep going)
  const busyRef = useRef(busy)
  busyRef.current = busy
  const textRef = useRef(text)
  textRef.current = text
  const talk = useTalk({
    notify,
    onStart: () => stopSpeaking(),
    onWords: async (words) => {
      const typed = textRef.current.trim()
      if (busyRef.current) await window.ivstudio.chat.stop({ keepRenders: true })
      await sendWords(typed ? `${typed} ${words}` : words)
    }
  })
  // Read aloud: when a turn ends, its words are read in the chosen voice (chat:say); a render on the graphics card
  // skips it, with a note
  const wasBusy = useRef(busy)
  useEffect(() => {
    const ended = wasBusy.current && !busy
    wasBusy.current = busy
    if (!ended || !speak.on || !chat?.entries?.length) return
    const lastYou = chat.entries.map((e) => e.kind).lastIndexOf('you')
    const said = chat.entries
      .slice(lastYou + 1)
      .filter((e) => e.kind === 'agent')
      .map((e) => e.text)
      .join(' ')
    if (!said.trim()) return
    const mine = (readTurn.current += 1)
    setReading('making')
    window.ivstudio.chat
      .say({ text: said, voiceId: speak.voiceId })
      .then((r) => {
        if (readTurn.current !== mine) return
        if (r?.skipped) {
          setReading(null)
          return notify?.(r.skipped, 'info')
        }
        const a = new Audio(fileUrl(r.file))
        audioRef.current = a
        a.onended = () => audioRef.current === a && setReading(null)
        setReading('playing')
        a.play().catch(() => setReading(null))
      })
      .catch((err) => {
        if (readTurn.current === mine) setReading(null)
        notify?.(err.message)
      })
  }, [busy])
  useEffect(() => () => stopSpeaking(), [])

  // a question handed over from elsewhere in the app (askAgent): sent at once when it says so and the agent is free,
  // otherwise left in the box with what it's about
  useEffect(() => {
    if (!ask || !status) return
    clearAsk?.()
    setTab('chat')
    if (ask.send && pick && !busy && ask.text) send(ask.text, ask.about)
    else {
      setAbout(ask.about || null)
      if (ask.text) setText(ask.text)
      if (ask.send && busy) notify?.(`${call(pick)} is still answering. Your question is ready in the box; send it when it's done.`)
      inputRef.current?.focus()
    }
  }, [ask, !!status])
  const fresh = act(async (e) => {
    await window.ivstudio.chat.new(e || pick)
    reload?.()
  })
  const openChat = act(async (id) => {
    await window.ivstudio.chat.open(id)
    reload?.()
  })
  const answer = act((id, allow) => window.ivstudio.chat.answer({ id, allow }))
  const undo = act((id) => window.ivstudio.chat.undo(id))
  const stop = act(async () => {
    stopSpeaking()
    await window.ivstudio.chat.stop()
  })
  const popOut = act(() => window.ivstudio.chat.popout())
  const dock = act(() => window.ivstudio.chat.dock())
  const pin = act(async () => setPinned(await window.ivstudio.chat.pin(!pinned)))
  const mmss = `${Math.floor(talk.secs / 60)}:${String(talk.secs % 60).padStart(2, '0')}`
  const sendIcon = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12l14-7-5 14-2-6z" />
    </svg>
  )

  return (
    <aside
      className={`chat-panel ${dropping ? 'dropping' : ''} ${popped ? 'popped' : ''} agent-${pick || 'none'}`}
      aria-label="Chat"
      onKeyDown={(ev) => {
        if (talk.state === 'listening' && ev.key === 'Escape') {
          ev.preventDefault()
          talk.cancel()
        }
      }}
      onDragOver={(ev) => {
        if (!pick || ![...(ev.dataTransfer?.types || [])].includes('Files')) return
        ev.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(ev) => !ev.currentTarget.contains(ev.relatedTarget) && setDropping(false)}
      onDrop={async (ev) => {
        if (!pick) return
        ev.preventDefault()
        setDropping(false)
        const dropped = await Promise.all([...(ev.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)))
        addFiles(dropped.filter(Boolean))
      }}
    >
      <header className="chat-head">
        <h2>Chat</h2>
        <span className="spacer" />
        {pick && (
          <button className="chat-icon chat-new-icon" disabled={busy || !chat?.entries?.length} onClick={async () => (await fresh(), setTab('chat'))} title="Start a new chat" aria-label="Start a new chat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" />
            </svg>
          </button>
        )}
        <div className="chat-tabs" role="tablist" aria-label="Chat, history or activity">
          <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            Chat
          </button>
          <button role="tab" aria-selected={tab === 'chats'} className={`chat-tab-chats ${tab === 'chats' ? 'on' : ''}`} onClick={() => setTab('chats')} title="Your earlier conversations">
            History
          </button>
          <button role="tab" aria-selected={tab === 'activity'} className={`chat-tab-activity ${tab === 'activity' ? 'on' : ''}`} onClick={() => setTab('activity')} title="Everything agents did in IV Studio">
            Activity
          </button>
        </div>
        <Help page="chat" compact />
        {pick && tab === 'chat' && (
          <button
            className={`chat-icon chat-speak ${speak.on ? 'on' : ''}`}
            onClick={() => {
              if (speak.on) stopSpeaking()
              setSpeak({ on: !speak.on })
            }}
            aria-pressed={speak.on}
            title={speak.on ? 'Reading replies aloud: click to stop' : 'Read replies aloud'}
            aria-label="Read replies aloud"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              {speak.on ? <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" /> : <path d="M17 9l5 6M22 9l-5 6" />}
            </svg>
          </button>
        )}
        {popped ? (
          <>
            <button className={`chat-icon ${pinned ? 'on' : ''}`} onClick={pin} aria-pressed={pinned} title={pinned ? 'Stop keeping the chat on top' : 'Keep the chat on top of other windows'} aria-label="Keep on top">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" />
              </svg>
            </button>
            <button className="chat-icon chat-dock" onClick={dock} title="Put the chat back in the app" aria-label="Put the chat back in the app">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 4h18v16H3zM15 4v16M11 9l-3 3 3 3" />
              </svg>
            </button>
          </>
        ) : (
          <>
            <button className="chat-icon chat-popout" onClick={popOut} title="Open the chat in its own window" aria-label="Open the chat in its own window">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
              </svg>
            </button>
            <button className="chat-icon" aria-label="Close the chat" title="Close the chat" onClick={onClose}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </>
        )}
      </header>

      {tab === 'activity' ? (
        <ActivityLog notify={notify} openRef={openRef} />
      ) : tab === 'chats' ? (
        <ChatList
          chats={status?.chats || []}
          current={chat?.id}
          busy={busy}
          canStart={!!pick}
          onOpen={async (id) => {
            if (id !== chat?.id) await openChat(id)
            setTab('chat')
          }}
          onNew={async () => {
            await fresh()
            setTab('chat')
          }}
        />
      ) : (
        <>
          {/* reading aloud: what's happening and the voice, only while it's on (the agent and model are in the message box) */}
          {(reading || (speak.on && voices?.length > 0)) && (
          <div className="chat-subhead">
            {reading && (
              <button className="chat-reading mono small" onClick={stopSpeaking} title="Stop reading aloud">
                <span className="agent-dot live" aria-hidden="true" /> {reading === 'making' ? 'Getting the voice ready…' : 'Reading aloud'} ×
              </button>
            )}
            {speak.on && voices?.length > 0 && (
              <select className="chat-voice-pick small" value={speak.voiceId || voices[0].id} onChange={(ev) => setSpeak({ voiceId: ev.target.value })} aria-label="Voice that reads replies" title="The voice that reads replies">
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          )}
          {chat?.spending?.label && (
            <div className="chat-today mono small" title="The chat's spending limit (Settings → Agents)">
              {chat.spending.label}
            </div>
          )}

          {!pick ? (
            <div className="chat-body chat-setup">
              <p className="small">The chat uses your own Claude, ChatGPT or Hermes, on your own plan, Local AI on your own Ollama, free on this PC, or any OpenRouter model on your own key (Settings → Providers). Install one here, or sign in if you already have it. For Hermes, install it from hermes-agent.nousresearch.com; for Local AI, Ollama from ollama.com. IV Studio finds them.</p>
              <AgentRows setup={setup} notify={notify} />
            </div>
          ) : (
            <>
              <div className="chat-body" ref={bodyRef} aria-live="polite">
                {!chat?.entries?.length ? (
                  <div className="chat-empty">
                    <span className="chat-av big" aria-hidden="true">
                      {call(pick).trim().charAt(0).toUpperCase()}
                    </span>
                    <h3 className="chat-hello">{status?.userName ? `Hi ${status.userName}. What are we making?` : 'What are we making?'}</h3>
                    <p className="small">
                      Ask {call(pick)} about IV Studio or your projects, or tell it what to make. Type, or press the mic and talk. It can do anything IV Studio does, and it knows what you’re looking at.
                      {pick === 'local' || pick === 'openrouter' ? ` ${NAMES[pick]} has IV Studio’s everyday tools; Claude, ChatGPT or Hermes can do more.` : ''}
                    </p>
                    <div className="chat-ideas">
                      {ideasFor(context?.page).map((i) => (
                        <button key={i} className="chat-idea small" onClick={() => (setText(i), inputRef.current?.focus())}>
                          <span className="chat-idea-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24">
                              <path d={ideaIcon(i)} />
                            </svg>
                          </span>
                          <span>{i}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  foldSteps(chat.entries).map((e, i, all) => {
                    const name = call(chat.engine) || 'Agent'
                    // the agent's name and the time once, where its turn starts
                    const starts = AGENT_SIDE.has(e.kind) && !AGENT_SIDE.has(all[i - 1]?.kind)
                    const at = starts ? all.slice(i).find((x) => x.kind === 'agent')?.at : null
                    return (
                      <div key={e.key} className={`chat-item ${AGENT_SIDE.has(e.kind) ? 'side-agent' : ''}`}>
                        {starts && <TurnHead name={name} at={at} />}
                        <Entry e={e} onAnswer={answer} onUndo={undo} onOpenShot={openShot} agentName={name} userName={status?.userName} first={e.kind !== all[i - 1]?.kind} />
                      </div>
                    )
                  })
                )}
                {busy && (
                  <div className="chat-row agent chat-working">
                    {!AGENT_SIDE.has(chat.entries[chat.entries.length - 1]?.kind) && <TurnHead name={call(chat.engine) || 'Agent'} />}
                    <div className="chat-bubble agent chat-typing" aria-label={`${chat.name} is working`}>
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                )}
              </div>
              {chat?.renders?.length > 0 && (
                <div className="chat-renders">
                  {chat.renders.map((r) => (
                    <div key={r.id} className="chat-render small">
                      <span className="mono">{KIND[r.kind] || r.kind || 'Render'}</span>
                      <span className="dim">{RENDER[r.status] || r.status}</span>
                      {r.status === 'running' && r.progress != null && (
                        <span className="agent-bar" aria-label={`${r.progress}%`}>
                          <span style={{ width: `${r.progress}%` }} />
                        </span>
                      )}
                    </div>
                  ))}
                  <button className="link-btn small" onClick={() => (popped ? openRef?.('shots') : go?.('library'))}>
                    Open Shots →
                  </button>
                </div>
              )}
              <div className="chat-dock-area">
                {about && (
                  <div className="chat-about small">
                    <span className="dim">About</span> <span className="chat-about-what">{about}</span>
                    <button className="lora-chip-x" aria-label="Not about this any more" onClick={() => setAbout(null)}>
                      ×
                    </button>
                  </div>
                )}
                {files.length > 0 && (
                  <div className="chat-files chat-files-ready">
                    {files.map((f) => (
                      <FileChip key={f.path} f={f} onRemove={() => setFiles((now) => now.filter((x) => x.path !== f.path))} />
                    ))}
                  </div>
                )}
                <div className={`chat-composer ${talk.state !== 'idle' ? 'talking' : ''}`}>
                  {talk.state === 'listening' ? (
                    <div className="chat-listening" role="status">
                      <span className="chat-rec-dot" aria-hidden="true" />
                      <span className="mono small">Listening · {mmss}</span>
                      <span className="dim small chat-listening-hint">{busy ? 'Sending stops the current answer' : 'Press send when you’re done'}</span>
                      <button className="chat-icon" onClick={talk.cancel} title="Don’t send this (Esc)" aria-label="Don’t send this">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </div>
                  ) : talk.state === 'hearing' ? (
                    <div className="chat-listening" role="status">
                      <span className="agent-dot live" aria-hidden="true" />
                      <span className="small">Writing down what you said…</span>
                    </div>
                  ) : (
                    <>
                      <textarea
                        ref={inputRef}
                        rows={1}
                        value={text}
                        placeholder={`Message ${call(pick)}…`}
                        aria-label={`Message ${call(pick)}`}
                        onChange={(ev) => setText(ev.target.value)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                            ev.preventDefault()
                            send()
                          }
                        }}
                      />
                      <div className="chat-composer-row">
                      <button className="chat-icon chat-attach" disabled={busy || files.length >= 10} onClick={act(async () => addFiles(await window.ivstudio.files.pick('chat')))} title="Add pictures, videos, sound or a script (or drop them on the chat)" aria-label="Add files">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
                        </svg>
                      </button>
                      {/* the agent and model this chat runs on, and their options (ChatModelPicker.jsx) */}
                      <ChatModelPicker
                        engine={pick}
                        hasChat={!!chat?.entries?.length}
                        busy={busy}
                        notify={notify}
                        onEngine={(e) => (chat ? fresh(e) : setEngine(e))}
                        openSettings={(at) => go?.('settings', at)}
                        inline={popped}
                      />
                      <ContextMeter usage={chat?.usage} engine={chat?.engine || pick} />
                      <span className="spacer" />
                      <button className="chat-icon chat-mic" onClick={talk.start} title={busy ? 'Talk: what you say stops the current answer and goes in next' : 'Press and talk'} aria-label="Talk">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
                        </svg>
                      </button>
                      {busy ? (
                        <button className="chat-send-round stop" onClick={stop} title="Stop the answer (and the renders it started)" aria-label="Stop">
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <rect x="7" y="7" width="10" height="10" rx="1.5" />
                          </svg>
                        </button>
                      ) : (
                        <button className="chat-send-round" disabled={!text.trim() && !files.length} onClick={() => send()} title="Send (Enter)" aria-label="Send">
                          {sendIcon}
                        </button>
                      )}
                      </div>
                    </>
                  )}
                  {talk.state === 'listening' && (
                    <button className="chat-send-round" onClick={talk.finish} title="Send what you said" aria-label="Send what you said">
                      {sendIcon}
                    </button>
                  )}
                </div>
                {/* the small print, with an × that closes it for good on this PC */}
                {!noFoot && (
                <div className="chat-foot small dim">
                  <svg className="chat-foot-shield" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" />
                  </svg>
                  <p>
                  {pick === 'local' ? `Local AI, on ${status?.localModel || 'your Ollama model'} in Ollama on this PC: free and private. It has IV Studio’s everyday tools; Claude, ChatGPT or Hermes can do more. It asks before it deletes, spends money or changes a setting.` : pick === 'hermes' ? 'Your own Hermes, on its default model or the one you pick here. It uses IV Studio’s tools only, and asks before it deletes, spends money or changes a setting.' : pick === 'openrouter' ? 'Your own OpenRouter key: each message is paid at the model’s price. It has IV Studio’s everyday tools, and asks before it deletes, spends money on a render or changes a setting.' : `Your own ${NAMES[pick]}, on your ${PLAN[pick]} plan. It asks before it deletes, spends money or changes a setting.`}
                  </p>
                  <button className="chat-foot-x" onClick={hideFoot} aria-label="Hide this note" title="Hide this note">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M7 7l10 10M17 7L7 17" />
                    </svg>
                  </button>
                </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </aside>
  )
}

// A batch's dailies (dailies.js): the reel of every take with its title card, and notes on what to look at first.
// Reports from before dailies existed can make them here.
function Dailies({ entry }) {
  const [d, setD] = useState(entry.dailies || null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const make = async () => {
    setBusy(true)
    setErr(null)
    try {
      setD(await window.ivstudio.batches.dailies(entry.batchId))
    } catch (x) {
      setErr(x.message)
    } finally {
      setBusy(false)
    }
  }
  const open = (f) => window.ivstudio.files.open(f).catch((x) => setErr(x.message))
  return (
    <div className="chat-report-dailies">
      {d?.reel && (
        <button className="btn btn-small btn-primary" onClick={() => open(d.reel)} title="Every take, the best of each shot first, each after a card with its seed and checks">
          ▶ Watch the dailies
        </button>
      )}
      {d?.notes && (
        <button className="btn btn-small" onClick={() => open(d.notes)} title="What to look at first, and every take with its checks">
          Read the notes
        </button>
      )}
      {!d && entry.batchId && (
        <button className="btn btn-small" disabled={busy} onClick={make}>
          {busy ? 'Making the dailies…' : 'Make the dailies'}
        </button>
      )}
      {err && <span className="small pink">{err}</span>}
    </div>
  )
}
