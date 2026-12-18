import { useState } from 'react'
import { ArrowRight, Loader2 } from 'lucide-react'

export default function AskBox({ disabled, running, onAsk }) {
  const [q, setQ] = useState('')

  const submit = (e) => {
    e.preventDefault()
    if (q.trim() && !disabled && !running) onAsk(q.trim())
  }

  return (
    <section className="rounded-xl border border-line bg-card p-7">
      <p className="text-xs font-medium tracking-widest text-muted">02</p>
      <h2 className="mt-1 font-serif text-2xl font-semibold">Ask your question</h2>
      <p className="mt-1 text-sm text-muted">
        {disabled ? 'Load your PDFs first.' : 'The agent grades its own retrieval and checks its own answer.'}
      </p>

      <form onSubmit={submit} className="mt-5 flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          disabled={disabled || running}
          placeholder="e.g. Batch normalization vs layer normalization"
          className="flex-1 rounded-lg border border-line bg-paper/60 px-4 py-2.5 text-sm outline-none transition placeholder:text-muted/70 focus:border-ink disabled:opacity-50"
        />
        <button type="submit" disabled={disabled || running || !q.trim()} className="btn-primary">
          {running ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
          Ask
        </button>
      </form>
    </section>
  )
}