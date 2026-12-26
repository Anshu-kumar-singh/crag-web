export default function GraphPanel() {
  return (
    <aside className="hidden w-[360px] shrink-0 border-l border-line bg-card/60 p-6 xl:block">
      <div className="sticky top-8">
        <h2 className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
          How the agent works
        </h2>

        <a
          href="/graph.png"
          target="_blank"
          rel="noreferrer"
          className="mt-4 block overflow-hidden rounded-lg border border-line bg-white transition hover:border-ink/40"
          title="Open full size"
        >
          <img src="/graph.png" alt="LangGraph pipeline diagram" className="w-full" />
        </a>

        <ul className="mt-4 space-y-1.5 text-xs leading-relaxed text-muted">
          <li>Solid arrows are fixed steps. Dotted arrows are decisions.</li>
          <li>Weak retrieval sends the agent to <span className="text-ink">web search</span>.</li>
          <li>An answer that isn't grounded is <span className="text-ink">revised</span> and checked again.</li>
          <li>Click the diagram to open it full size.</li>
        </ul>
      </div>
    </aside>
  )
}