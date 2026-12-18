export default function Sidebar({ history, activeQuery, onSelect, onClear }) {
  return (
    <aside className="hidden w-64 shrink-0 border-r border-line bg-card/60 p-5 md:block">
      <div className="sticky top-8">
        <h2 className="text-xs font-medium uppercase tracking-[0.18em] text-muted">Past questions</h2>

        {history.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No past questions yet.</p>
        ) : (
          <>
            <ul className="mt-4 space-y-1">
              {[...history].reverse().map((h) => (
                <li key={h.query}>
                  <button
                    onClick={() => onSelect(h)}
                    className={`w-full truncate rounded-lg px-3 py-2 text-left text-sm transition ${
                      h.query === activeQuery
                        ? 'bg-paper font-medium text-ink'
                        : 'text-muted hover:bg-paper hover:text-ink'
                    }`}
                  >
                    {h.query}
                  </button>
                </li>
              ))}
            </ul>

            <button
              onClick={onClear}
              className="mt-4 text-xs text-muted underline underline-offset-4 hover:text-ink"
            >
              Clear history
            </button>
          </>
        )}
      </div>
    </aside>
  )
}