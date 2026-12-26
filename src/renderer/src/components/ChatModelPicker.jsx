import { Fragment, useEffect, useRef, useState } from 'react'

// The chat's model picker (src/service/chatmodels.js): the model in the message box, opening a list of every model
// each agent on this PC can chat on, grouped by the plan it runs on, with a search box. A model's arrow opens its own
// options, only the ones it really has: Claude's effort, each ChatGPT model's own efforts and speeds. A new model keeps
// the conversation going; another agent starts a new chat (onEngine). Hermes and OpenRouter can have hundreds: a long
// group shows a few and opens in place, and the search looks through all of them.
const GROUPS = {
  claude: { name: 'Claude', plan: 'your Claude plan' },
  codex: { name: 'ChatGPT', plan: 'your ChatGPT plan' },
  hermes: { name: 'Hermes', plan: 'every model set up in your Hermes' },
  local: { name: 'Local AI', plan: 'your Ollama, free and private' },
  openrouter: { name: 'OpenRouter', plan: 'your own key, price in / out per million tokens' }
}
// a longer group than this opens on request, starting with FEW
const LONG = 14
const FEW = 4
// how many rows a search shows from one group
const FOUND = 40
const EFFORT = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' }

const badgesOf = (choice, model) => {
  const out = []
  if (choice?.speed) out.push(['fast', (model?.speeds.find((s) => s.id === choice.speed)?.name || 'Fast').toUpperCase()])
  if (choice?.effort) out.push(['effort', (EFFORT[choice.effort] || choice.effort).toUpperCase()])
  return out
}
const Badges = ({ list }) =>
  list.map(([kind, t]) => (
    <span key={kind} className={`cmp-badge ${kind}`}>
      {t}
    </span>
  ))
// the name on the button: short, without "Your ... default (...)"
const shortName = (engine, model, localDefault) => {
  if (!model) return GROUPS[engine]?.name || ''
  if (engine === 'local' && !model.id) return localDefault || 'Local AI'
  if (!model.id) return engine === 'hermes' ? 'Hermes' : `${GROUPS[engine].name} default`
  return model.name
}
const hasOptions = (m) => m && (m.efforts.length > 0 || m.speeds.length > 0)

export default function ChatModelPicker({ engine, hasChat, busy, onEngine, notify, openSettings, inline = false }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState('')
  const [sub, setSub] = useState(null) // `${engine}:${id}` whose options are open
  const [subAt, setSubAt] = useState({ top: 0 })
  const [wide, setWide] = useState(() => new Set()) // long groups opened in full
  const boxRef = useRef(null)
  const popRef = useRef(null)
  const searchRef = useRef(null)
  const [refreshing, setRefreshing] = useState(false)
  const load = (refresh = false) =>
    window.ivstudio.chat.models({ refresh }).then(setData, (err) => {
      setData((d) => d || { groups: [], choices: {} })
      notify?.(err.message)
    })
  useEffect(() => {
    load()
    // Hermes answers in its own time: the list fills in when it has
    const off = window.ivstudio.chat.onModels?.(() => load())
    // a key saved in Settings adds OpenRouter's models
    const saved = () => load()
    window.addEventListener('iv:settings', saved)
    return () => (off?.(), window.removeEventListener('iv:settings', saved))
  }, [])
  useEffect(() => {
    if (!open) return
    setQuery('')
    setSub(null)
    setWide(new Set())
    setTimeout(() => {
      searchRef.current?.focus()
      // opened at the model in use, however far down it is
      popRef.current?.querySelector('.cmp-row.on')?.scrollIntoView({ block: 'center' })
    }, 0)
    const away = (ev) => !boxRef.current?.contains(ev.target) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const groups = data?.groups || []
  const choices = data?.choices || {}
  const group = groups.find((g) => g.engine === engine)
  const choice = choices[engine]
  const current = group?.models.find((m) => m.id === (choice?.model || '')) || null
  if (!engine) return null

  // a pick: the model, with the effort and speed asked for, or else what it has now if the model takes them
  const choose = async (eng, m, { effort, speed } = {}) => {
    const was = choices[eng] || {}
    const pick = {
      engine: eng,
      model: m.id,
      effort: effort ?? (m.efforts.some((e) => e.id === was.effort) ? was.effort : ''),
      speed: speed ?? (m.speeds.some((s) => s.id === was.speed) ? was.speed : '')
    }
    try {
      const saved = await window.ivstudio.chat.setModel(pick)
      setData((d) => ({ ...d, choices: { ...d.choices, [eng]: saved } }))
      if (eng !== engine) onEngine?.(eng)
    } catch (err) {
      notify?.(err.message)
    }
  }

  const q = query.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  const shown = groups
    .filter((g) => !only || g.engine === only)
    .map((g) => ({ ...g, models: g.models.filter((m) => !q || words.every((w) => `${m.name} ${m.by || ''} ${m.id} ${GROUPS[g.engine].name}`.toLowerCase().includes(w))) }))
    .filter((g) => g.models.length || (g.needsKey && !q))
    .map((g) => {
      // a long group: the one in use and the first few, until it's opened; a search shows its best few dozen
      const c = choices[g.engine] || {}
      const all = g.models
      if (q) return { ...g, models: all.slice(0, FOUND), more: Math.max(0, all.length - FOUND) }
      if (all.length <= LONG || wide.has(g.engine)) return { ...g, sorted: true }
      const few = all.slice(0, FEW)
      const mine = c.model && !few.some((m) => m.id === c.model) ? all.find((m) => m.id === c.model) : null
      return { ...g, models: mine ? [...few, mine] : few, total: all.length }
    })

  const options = (g, m) => {
    const c = choices[g.engine] || {}
    const on = g.engine === engine && (c.model || '') === m.id
    const effortNow = on ? c.effort : ''
    const speedNow = on ? c.speed : ''
    const one = m.speeds.length === 1 ? m.speeds[0] : null
    return (
      <div className={`cmp-sub ${inline ? 'inline' : ''}`} role="group" aria-label={`${m.name} options`}>
        {m.speeds.length > 0 && (
          <>
            <div className="cmp-sub-h">{one ? 'Options' : 'Speed'}</div>
            {one ? (
              <button className="cmp-sub-row" role="switch" aria-checked={speedNow === one.id} onClick={() => choose(g.engine, m, { speed: speedNow === one.id ? '' : one.id })}>
                <span>
                  {one.name}
                  {one.about && <small>{one.about}</small>}
                </span>
                <span className={`cmp-toggle ${speedNow === one.id ? 'on' : ''}`} aria-hidden="true" />
              </button>
            ) : (
              [{ id: '', name: 'Standard', about: '' }, ...m.speeds].map((s) => (
                <button key={s.id || 'std'} className={`cmp-sub-row ${on && speedNow === s.id ? 'on' : ''}`} role="menuitemradio" aria-checked={on && speedNow === s.id} onClick={() => choose(g.engine, m, { speed: s.id })}>
                  <span>
                    {s.name}
                    {s.about && <small>{s.about}</small>}
                  </span>
                  {on && speedNow === s.id && <span aria-hidden="true">✓</span>}
                </button>
              ))
            )}
          </>
        )}
        {m.efforts.length > 0 && (
          <>
            {m.speeds.length > 0 && <hr />}
            <div className="cmp-sub-h">Effort</div>
            {(g.engine === 'claude' ? [{ id: '', name: 'Claude’s default' }, ...m.efforts] : m.efforts).map((e) => {
              const picked = on ? (effortNow || '') === e.id : false
              return (
                <button key={e.id || 'default'} className={`cmp-sub-row ${picked ? 'on' : ''}`} role="menuitemradio" aria-checked={picked} title={e.about || undefined} onClick={() => choose(g.engine, m, { effort: e.id })}>
                  <span>{e.name}</span>
                  {picked && <span aria-hidden="true">✓</span>}
                </button>
              )
            })}
          </>
        )}
        {g.engine !== engine && hasChat && (
          <>
            <hr />
            <div className="cmp-sub-note">Starts a new chat with {GROUPS[g.engine].name}</div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className={`cmp ${open ? 'open' : ''}`} ref={boxRef} onKeyDown={(ev) => ev.key === 'Escape' && open && (ev.stopPropagation(), sub ? setSub(null) : setOpen(false))}>
      <button className={`cmp-button agent-${engine}`} onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} title="Pick the agent and model this chat runs on">
        <span className="cmp-dot" aria-hidden="true" />
        <span className="cmp-name">{shortName(engine, current, data?.localDefault)}</span>
        <Badges list={badgesOf(choice, current)} />
        <span className="cmp-caret" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div className="cmp-pop" ref={popRef} role="dialog" aria-label="Pick a model">
          <div className="cmp-top">
            <label className="cmp-search">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" />
              </svg>
              <input ref={searchRef} value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder="Search models" aria-label="Search models" />
            </label>
            {groups.length > 1 && (
              <select className="cmp-only" value={only} onChange={(ev) => setOnly(ev.target.value)} aria-label="Which agent">
                <option value="">All</option>
                {groups.map((g) => (
                  <option key={g.engine} value={g.engine}>
                    {GROUPS[g.engine].name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="cmp-list">
            {!data && <p className="cmp-empty small dim">Looking for models…</p>}
            {data && !shown.length && <p className="cmp-empty small dim">{q ? 'No model by that name.' : 'No agents on this PC yet.'}</p>}
            {shown.map((g) => (
              <div key={g.engine} className={`cmp-group agent-${g.engine}`} role="group" aria-label={GROUPS[g.engine].name}>
                <div className="cmp-group-h">
                  {GROUPS[g.engine].name} <em>· {GROUPS[g.engine].plan}</em>
                </div>
                {g.needsKey && (
                  <div className="cmp-key">
                    <span className="small dim">One key reaches hundreds of models. Each message costs what that model charges.</span>
                    <button className="btn btn-small" onClick={() => (setOpen(false), openSettings?.('providers'))}>
                      Add a key
                    </button>
                  </div>
                )}
                {g.models.map((m, i) => {
                  // opened in full, a group with several makers says whose each run of models is
                  const head = g.sorted && g.engine === 'hermes' && m.by && m.by !== g.models[i - 1]?.by ? m.by : ''
                  const key = `${g.engine}:${m.id}`
                  const c = choices[g.engine] || {}
                  const on = g.engine === engine && (c.model || '') === m.id
                  const switching = g.engine !== engine && busy
                  return (
                    <Fragment key={key}>
                    {head && <div className="cmp-by">{head}</div>}
                    <div className={`cmp-item ${sub === key ? 'subbed' : ''}`}>
                      <div className={`cmp-row ${on ? 'on' : ''}`}>
                        <button
                          className="cmp-pick"
                          disabled={switching || !!m.off}
                          title={m.off ? `${m.name}: ${m.off}` : switching ? 'Wait for the answer to finish, or stop it, to change agents' : g.engine !== engine && hasChat ? `Starts a new chat with ${GROUPS[g.engine].name}` : undefined}
                          onClick={async () => {
                            await choose(g.engine, m)
                            setOpen(false)
                          }}
                        >
                          <span className="cmp-dot" aria-hidden="true" />
                          <span className={`cmp-row-name ${m.id ? '' : 'dim'}`}>{g.engine === 'local' && !m.id && data?.localDefault ? `${m.name} (${data.localDefault})` : m.name}</span>
                          {(m.off || m.price || (m.by && !head && !g.sorted)) && <span className="cmp-row-side">{m.off || m.price || m.by}</span>}
                          {on && <Badges list={badgesOf(c, m)} />}
                          {on && (
                            <span className="cmp-check" aria-label="in use">
                              ✓
                            </span>
                          )}
                        </button>
                        {hasOptions(m) && (
                          <button
                            className="cmp-more"
                            disabled={switching}
                            aria-expanded={sub === key}
                            aria-label={`${m.name} options`}
                            title="Options"
                            onClick={(ev) => {
                              // beside the list, level with its row (the list scrolls, so it can't hold it)
                              const row = ev.currentTarget.closest('.cmp-row').getBoundingClientRect()
                              const pop = popRef.current?.getBoundingClientRect()
                              // level with its row when it fits below; else it ends at the list's foot and grows upward,
                              // so it stays in the window
                              const room = window.innerHeight - row.top - 12
                              setSubAt(!pop || room >= 480 ? { top: Math.max(0, row.top - (pop?.top || 0)) } : { bottom: 0, '--sub-max': `${Math.round(pop.bottom - 12)}px` })
                              setSub(sub === key ? null : key)
                            }}
                          >
                            ›
                          </button>
                        )}
                      </div>
                      {inline && sub === key && options(g, m)}
                    </div>
                    </Fragment>
                  )
                })}
                {g.total > 0 && (
                  <button className="cmp-all" onClick={() => setWide((s) => new Set(s).add(g.engine))}>
                    Show all {g.total} {GROUPS[g.engine].name} models
                  </button>
                )}
                {g.more > 0 && <p className="cmp-note small dim">{g.more} more match. Keep typing to narrow it.</p>}
                {g.engine === 'hermes' && data?.listing?.hermes && <p className="cmp-note small dim">Asking Hermes for its models. This can take half a minute.</p>}
                {g.engine === 'hermes' && !data?.listing?.hermes && data?.errors?.hermes && <p className="cmp-note small dim">Hermes didn’t list its models: {data.errors.hermes}</p>}
                {g.engine === 'openrouter' && !g.needsKey && !q && data?.errors?.openrouter && <p className="cmp-note small dim">{data.errors.openrouter}</p>}
              </div>
            ))}
          </div>
          {!inline &&
            sub &&
            (() => {
              const g = groups.find((x) => sub.startsWith(`${x.engine}:`))
              const m = g?.models.find((x) => `${g.engine}:${x.id}` === sub)
              return m ? <div style={subAt} className="cmp-sub-at">{options(g, m)}</div> : null
            })()}
          <div className="cmp-foot">
            <button
              className="cmp-foot-row"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true)
                await load(true)
                setRefreshing(false)
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />
              </svg>
              {refreshing ? 'Refreshing…' : 'Refresh models'}
            </button>
            {openSettings && (
              <button className="cmp-foot-row" onClick={() => (setOpen(false), openSettings())}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
                </svg>
                Agent settings…
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
