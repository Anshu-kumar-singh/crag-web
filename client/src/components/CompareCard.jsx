import { useState } from 'react'
import { Loader2, Scale } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { compareAnswers } from '../api'

const WINNER = { rag: 'Plain RAG', crag_self_rag: 'CRAG + Self-RAG', tie: 'Tie' }

export default function CompareCard({ result, onCompared }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    setBusy(true)
    setError('')
    try {
      onCompared(await compareAnswers(result.question, result.answer))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-xl border border-line bg-card p-7">
      <p className="text-xs font-medium tracking-widest text-muted">03</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-2xl font-semibold">Compare vs plain RAG</h2>
        {!result.rag_answer && (
          <button
            onClick={run}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3.5 py-2 text-sm font-medium transition hover:bg-paper disabled:opacity-50"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Scale size={15} />}
            {busy ? 'Comparing…' : 'Run comparison'}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        Plain RAG is retrieve + generate only, with no grading, web fallback or self-check.
      </p>

      {error && <p className="mt-4 text-sm text-bad">{error}</p>}

      {result.rag_answer && (
        <div className="mt-5 space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium">Plain RAG answer</p>
            <div className="prose-answer text-sm text-muted">
              <ReactMarkdown>{result.rag_answer}</ReactMarkdown>
            </div>
          </div>
          <div className="rounded-lg border border-ink/15 bg-paper p-4 text-sm">
            <span className="font-semibold">Better: {WINNER[result.better]}</span>
            <span className="text-muted"> — {result.comparison_reason}</span>
          </div>
        </div>
      )}
    </section>
  )
}