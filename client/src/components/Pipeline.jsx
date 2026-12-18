import { Check, Loader2 } from 'lucide-react'

// Shows each graph node as it finishes. While the request runs, a spinner row sits at the end.
export default function Pipeline({ steps, running }) {
  if (!steps.length && !running) return null
  return (
    <section className="rounded-xl border border-line bg-card p-7">
      <h2 className="font-serif text-xl font-semibold">Pipeline</h2>
      <ol className="mt-4 space-y-2.5">
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-2.5 text-sm">
            <Check size={15} className="shrink-0 text-good" />
            <span>{s}</span>
          </li>
        ))}
        {running && (
          <li className="flex items-center gap-2.5 text-sm text-muted">
            <Loader2 size={15} className="shrink-0 animate-spin" />
            <span>Working…</span>
          </li>
        )}
      </ol>
    </section>
  )
}