import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// The answer as it is being written. The finished card replaces it once the checks pass.
export default function LiveAnswer({ text }) {
  const clean = text.replace(/<br\s*\/?>/gi, '\n')
  return (
    <section className="rounded-2xl border border-line bg-card p-5">
      <div className="prose-answer">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{clean}</ReactMarkdown>
      </div>
      <p className="mt-3 text-xs text-muted">Draft: still being checked against the sources…</p>
    </section>
  )
}