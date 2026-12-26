import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const TONE = {
  good: 'border-good/25 bg-good/10 text-good',
  warn: 'border-amber-300/60 bg-amber-50 text-amber-800',
  bad: 'border-bad/25 bg-bad/10 text-bad',
}

function Badge({ tone, children }) {
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONE[tone]}`}>
      {children}
    </span>
  )
}

const VERDICT = {
  CORRECT: ['good', 'Retrieval: correct'],
  AMBIGUOUS: ['warn', 'Retrieval: ambiguous'],
  INCORRECT: ['bad', 'Retrieval: incorrect'],
}
const SUPPORT = {
  fully_supported: ['good', 'Grounded'],
  partially_supported: ['warn', 'Partly grounded'],
  no_support: ['bad', 'Not grounded'],
}
const USEFUL = {
  useful: ['good', 'Useful'],
  not_useful: ['bad', 'Not useful'],
}

// The model sometimes writes <br> tags. Markdown shows them as raw text, so convert them:
// inside a table row keep everything on one line, elsewhere use a real line break.
function clean(text) {
  return (text || '')
    .split('\n')
    .map((line) =>
      line.trim().startsWith('|')
        ? line.replace(/<br\s*\/?>/gi, '; ')
        : line.replace(/<br\s*\/?>/gi, '\n'),
    )
    .join('\n')
}

export default function AnswerCard({ result }) {
  const verdict = VERDICT[result.verdict]
  const support = SUPPORT[result.issup]
  const useful = USEFUL[result.isuse]

  // unique "file · page" labels for the PDF chunks that were used
  const pdfPages = [
    ...new Set((result.pdf_sources || []).map((s) => `${s.source} · p.${(s.page ?? 0) + 1}`)),
  ]
  const webSources = result.sources || []

  return (
    <section className="rounded-xl border border-line bg-card p-7">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 font-serif text-2xl font-semibold">Answer</h2>
        {verdict && <Badge tone={verdict[0]}>{verdict[1]}</Badge>}
        {support && <Badge tone={support[0]}>{support[1]}</Badge>}
        {useful && <Badge tone={useful[0]}>{useful[1]}</Badge>}
      </div>

      <div className="prose-answer mt-5 text-[15px]">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{clean(result.answer)}</ReactMarkdown>
      </div>

      {(pdfPages.length > 0 || webSources.length > 0) && (
        <div className="mt-6 space-y-3 border-t border-line pt-5 text-sm">
          {pdfPages.length > 0 && (
            <p>
              <span className="font-medium">From your PDFs: </span>
              <span className="text-muted">{pdfPages.join('  ·  ')}</span>
            </p>
          )}
          {webSources.length > 0 && (
            <div>
              <p className="font-medium">From the web:</p>
              <ul className="mt-1 space-y-1">
                {webSources.map((s, i) => (
                  <li key={i}>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted underline decoration-line underline-offset-4 hover:text-ink"
                    >
                      {s.title || s.url}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <details className="mt-5 rounded-lg border border-line bg-paper/60 p-4 text-sm">
        <summary className="cursor-pointer font-medium">Pipeline details</summary>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-muted">
          <dt>Verdict</dt><dd>{result.verdict || '—'}</dd>
          <dt>Reason</dt><dd>{result.reason || '—'}</dd>
          <dt>Web query</dt><dd>{result.web_query || '—'}</dd>
          <dt>Grounded</dt><dd>{result.issup || '—'} (revisions: {result.retries ?? 0})</dd>
          <dt>Useful</dt><dd>{result.isuse || '—'}{result.use_reason ? `: ${result.use_reason}` : ''}</dd>
          <dt>Kept sentences</dt><dd>{result.kept_strips?.length ?? 0}</dd>
        </dl>
        {result.evidence?.length > 0 && (
          <div className="mt-4">
            <p className="mb-1 font-medium">Evidence quotes</p>
            <ul className="list-disc space-y-1 pl-5 text-muted">
              {result.evidence.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        )}
      </details>
    </section>
  )
}