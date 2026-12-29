// Live diagram of the LangGraph agent. Dark boxes = steps taken, green glow = latest step.

const W = 92   // node width
const H = 26   // node height
const R = 204  // x centre of the right column
const L = 80   // x centre of the left column

const NODES = {
  decide_retrieval: { x: R, y: 72, label: 'decide_retrieval' },
  retrieve:         { x: R, y: 123, label: 'retrieve' },
  eval_each_doc:    { x: R, y: 174, label: 'eval_each_doc' },
  refine:           { x: R, y: 225, label: 'refine' },
  generate:         { x: R, y: 277, label: 'generate' },
  is_sup:           { x: R, y: 328, label: 'is_sup' },
  accept_answer:    { x: R, y: 380, label: 'accept_answer' },
  is_use:           { x: R, y: 431, label: 'is_use' },
  generate_direct:  { x: L, y: 123, label: 'generate_direct' },
  rewrite_query:    { x: L, y: 174, label: 'rewrite_query' },
  web_search:       { x: L, y: 225, label: 'web_search' },
  revise_answer:    { x: L, y: 328, label: 'revise_answer' },
}

// d = path, dashed = a decision (conditional edge), arrow = arrowhead at the end
const EDGES = [
  { d: `M${R} 36 V59`, arrow: true },
  { d: `M${R - W / 2} 72 H${L} V110`, dashed: true, arrow: true },
  { d: `M${R} 85 V110`, dashed: true, arrow: true },
  { d: `M${R} 136 V161`, arrow: true },
  { d: `M${R} 187 V212`, dashed: true, arrow: true },
  { d: `M${R - W / 2} 174 H${L + W / 2}`, dashed: true, arrow: true },
  { d: `M${L} 187 V212`, arrow: true },
  { d: `M${L + W / 2} 225 H${R - W / 2}`, arrow: true },
  { d: `M${R} 238 V264`, arrow: true },
  { d: `M${R} 290 V315`, arrow: true },
  { d: `M${R - W / 2} 322 H${L + W / 2}`, dashed: true, arrow: true },
  { d: `M${L + W / 2} 334 H${R - W / 2}`, arrow: true },
  { d: `M${R} 341 V367`, dashed: true, arrow: true },
  { d: `M${R} 393 V418`, arrow: true },
  { d: `M${R} 444 V473`, dashed: true, arrow: true },
  { d: `M${R - W / 2} 431 H140 V174`, dashed: true },
  { d: `M${L - W / 2} 123 H21 V483 H${R - 25}`, arrow: true },
]

const INK = '#1c1b19'

function Pill({ x, y, label, dark }) {
  return (
    <g>
      <rect
        x={x - 25} y={y - 10} width={50} height={20} rx={10}
        fill={dark ? INK : '#fff'} stroke={dark ? INK : '#d6d3cb'}
      />
      <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={600} fill={dark ? '#fff' : INK}>
        {label}
      </text>
    </g>
  )
}

function Node({ name, visited, active }) {
  const n = NODES[name]
  return (
    <g className={active ? 'node-active' : ''}>
      <rect
        x={n.x - W / 2} y={n.y - H / 2} width={W} height={H} rx={8}
        fill={visited ? INK : '#fff'}
        stroke={active ? '#2f7d4f' : visited ? INK : '#d6d3cb'}
        strokeWidth={active ? 2 : 1}
      />
      <text
        x={n.x} y={n.y + 3.5} textAnchor="middle"
        fontSize={10} fontWeight={600}
        fill={visited ? '#fff' : INK}
      >
        {n.label}
      </text>
    </g>
  )
}

export default function GraphPanel({ visited = [], running, finished }) {
  const seen = new Set(visited)
  const last = visited[visited.length - 1]
  const started = running || visited.length > 0

  return (
    <aside className="hidden xl:flex w-[440px] h-screen flex-col border-l border-line bg-paper px-5 py-5">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted">
        How the agent works
      </h2>

      {/* The diagram takes the free height and scales to fit, so the panel never scrolls */}
      <div className="flex-1 min-h-0 rounded-2xl border border-line bg-card p-2">
        <svg className="h-full w-full" viewBox="0 8 272 492" preserveAspectRatio="xMidYMid meet">
          <defs>
            <marker id="arrowhead" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0 0 L8 4 L0 8 z" fill="#8d8a82" />
            </marker>
          </defs>

          {EDGES.map((e, i) => (
            <path
              key={i} d={e.d} fill="none" stroke="#8d8a82" strokeWidth={1.1}
              strokeDasharray={e.dashed ? '3 3' : undefined}
              markerEnd={e.arrow ? 'url(#arrowhead)' : undefined}
            />
          ))}

          <Pill x={R} y={26} label="start" dark={started} />
          {Object.keys(NODES).map((name) => (
            <Node
              key={name} name={name}
              visited={seen.has(name)}
              active={running && name === last}
            />
          ))}
          <Pill x={R} y={483} label="end" dark={finished} />
        </svg>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-muted">
        Dark boxes are steps the agent has taken. The green glow is the latest one. Dotted arrows are
        decisions; solid arrows are fixed steps.
      </p>
    </aside>
  )
}