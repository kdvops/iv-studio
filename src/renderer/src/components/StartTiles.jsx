// Create's first question, "What are you starting with?", as pictures (Matthew 2026-12-21: the row of small buttons
// wasn't obvious, and he didn't know IV Studio could paint over a part). Each tile's picture shows what it does to the
// same camper van; the line under the tiles says it in words. Art: assets/start/<art>.webp, made with ChatGPT Images.
const FILES = Object.fromEntries(Object.entries(import.meta.glob('../assets/start/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url]))

// groups: [{ label, tiles: [{ id, name, line, art }] }]
export default function StartTiles({ title, groups, value, onChange }) {
  const all = groups.flatMap((g) => g.tiles)
  const now = all.find((t) => t.id === value)
  // arrow keys walk the tiles, as a radio group does
  function keys(e) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = all[(all.findIndex((t) => t.id === value) + step + all.length) % all.length]
    onChange(next.id)
    e.currentTarget.querySelector(`[data-start="${next.id}"]`)?.focus()
  }
  return (
    <section className="start-tiles">
      <h2 className="start-title">{title}</h2>
      <div className="start-groups" role="radiogroup" aria-label={title} onKeyDown={keys}>
        {groups.map((g) => (
          <div key={g.label || 'all'} className="start-group" style={{ '--n': g.tiles.length }}>
            {g.label && <span className="start-label small">{g.label}</span>}
            <div className="start-row">
              {g.tiles.map((t) => (
                <button key={t.id} data-start={t.id} role="radio" aria-checked={t.id === value} tabIndex={t.id === value || (!now && t === all[0]) ? 0 : -1} className={`start-tile ${t.id === value ? 'on' : ''}`} title={t.line} onClick={() => t.id !== value && onChange(t.id)}>
                  <span className="start-art">{FILES[t.art] && <img src={FILES[t.art]} alt="" draggable={false} />}</span>
                  <span className="start-name">{t.name}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {now && (
        <p className="start-line" aria-live="polite">
          <b>{now.name}.</b> {now.line}
        </p>
      )}
    </section>
  )
}
