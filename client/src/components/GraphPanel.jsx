const W = 100
const H = 30

// centre (x, y) of each node, laid out like your LangGraph diagram
const NODES = {
  decide_retrieval: [210, 62],
  generate_direct: [75, 118],
  retrieve: [210, 118],
  eval_each_doc: [210, 174],
  rewrite_query: [75, 174],
  web_search: [75, 230],
  refine: [210, 230],
  generate: [210, 286],
  is_sup: [210, 342],
  revise_answer: [75, 342],
  accept_answer: [210, 398],
  is_use: [210, 454],
}

// [path, dashed]. Dashed = a conditional route (the agent decides).
const EDGES = [
  ['M210,24 V47'],                          // start -> decide_retrieval
  ['M210,77 V103', true],                   // decide_retrieval -> retrieve
  ['M160,62 H75 V103', true],               // decide_retrieval -> generate_direct
  ['M25,118 H10 V510 H183'],                // generate_direct -> end
  ['M210,133 V159'],                        // retrieve -> eval_each_doc
  ['M160,174 H125', true],                  // eval_each_doc -> rewrite_query
  ['M210,189 V215', true],                  // eval_each_doc -> refine
  ['M75,189 V215'],                         // rewrite_query -> web_search
  ['M125,230 H160'],                        // web_search -> refine
  ['M210,245 V271'],                        // refine -> generate
  ['M210,301 V327'],                        // generate -> is_sup
  ['M160,336 H125', true],                  // is_sup -> revise_answer
  ['M125,348 H160'],                        // revise_answer -> is_sup
  ['M210,357 V383', true],                  // is_sup -> accept_answer
  ['M210,413 V439'],                        // accept_answer -> is_use
  ['M210,469 V500', true],                  // is_use -> end
  ['M160,454 H142 V174 H125', true],        // is_use -> rewrite_query (not useful)
]

function Node({ id, x, y, w, h, state }) {
  const dark = state !== 'idle'
  return (
    <g className={state === 'active' ? 'node-active' : undefined}>
      <rect
        x={x - w / 2}
        y={y - h / 2}
        width={w}
        height={h}
        rx={h > 20 ? 8 : h / 2}
        fill={dark ? '#1c1b19' : '#ffffff'}
        stroke={state === 'active' ? '#2f7d4f' : dark ? '#1c1b19' : '#e3e1db'}
        strokeWidth={state === 'active' ? 2 : 1}
      />
      <text x={x} y={y + 3.5} textAnchor="middle" fontSize="10.5" fill={dark ? '#ffffff' : '#6e6b64'}>
        {id}
      </text>
    </g>
  )
}

// visited: node names in the order they finished. running: is the agent still working.
// finished: did we get a final result.
export default function GraphPanel({ visited, running, finished }) {
  const active = running ? visited[visited.length - 1] : null
  const stateOf = (id) => (id === active ? 'active' : visited.includes(id) ? 'visited' : 'idle')

  return (
    <aside className="hidden w-[360px] shrink-0 border-l border-line bg-card/60 p-6 xl:block">
      <div className="sticky top-8">
        <h2 className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
          How the agent works
        </h2>

        <div className="mt-4 rounded-lg border border-line bg-white p-3">
          <svg viewBox="0 0 272 530" className="w-full" role="img" aria-label="Agent pipeline diagram">
            <defs>
              <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#9a968d" />
              </marker>
            </defs>

            {EDGES.map(([d, dashed], i) => (
              <path
                key={i}
                d={d}
                fill="none"
                stroke="#b9b5ab"
                strokeWidth="1.2"
                strokeDasharray={dashed ? '3 3' : undefined}
                markerEnd="url(#arrow)"
              />
            ))}

            {Object.entries(NODES).map(([id, [x, y]]) => (
              <Node key={id} id={id} x={x} y={y} w={W} h={H} state={stateOf(id)} />
            ))}

            <Node id="start" x={210} y={14} w={54} h={20} state={visited.length > 0 ? 'visited' : 'idle'} />
            <Node id="end" x={210} y={510} w={54} h={20} state={finished ? 'visited' : 'idle'} />
          </svg>
        </div>

        <ul className="mt-4 space-y-1.5 text-xs leading-relaxed text-muted">
          <li>Dark boxes are steps the agent has taken. The green glow is the latest one.</li>
          <li>Dotted arrows are decisions. Solid arrows are fixed steps.</li>
          <li>Weak retrieval sends the agent to <span className="text-ink">web search</span>.</li>
          <li>An ungrounded answer is <span className="text-ink">revised</span> and checked again.</li>
        </ul>
      </div>
    </aside>
  )
}