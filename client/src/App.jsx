import { useState } from 'react'
import { askQuestion } from './api'
import Sidebar from './components/Sidebar'
import UploadCard from './components/UploadCard'
import AskBox from './components/AskBox'
import Pipeline from './components/Pipeline'
import AnswerCard from './components/AnswerCard'
import CompareCard from './components/CompareCard'

const PIPELINE = ['Retrieve', 'Grade', 'Web search', 'Refine', 'Generate', 'Self-check']

export default function App() {
  const [loaded, setLoaded] = useState([])   // names of uploaded PDFs
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState([])     // live pipeline steps
  const [result, setResult] = useState(null) // current answer
  const [history, setHistory] = useState([]) // [{ query, result, steps }]
  const [error, setError] = useState('')

  const ask = async (query) => {
    setRunning(true)
    setError('')
    setResult(null)
    setSteps([])
    const collected = []
    try {
      const res = await askQuestion(query, (s) => {
        collected.push(s.label)
        setSteps([...collected])
      })
      setResult(res)
      // save to history (replace if the same question was asked before)
      setHistory((h) => [...h.filter((x) => x.query !== query), { query, result: res, steps: collected }])
    } catch (e) {
      setError(e.message)
    } finally {
      setRunning(false)
    }
  }

  // merge the comparison into the current result and into its history entry
  const onCompared = (cmp) => {
    const updated = { ...result, ...cmp }
    setResult(updated)
    setHistory((h) => h.map((x) => (x.query === updated.question ? { ...x, result: updated } : x)))
  }

  const openFromHistory = (h) => {
    setResult(h.result)
    setSteps(h.steps)
    setError('')
  }

  return (
    <div className="flex min-h-screen">
      <Sidebar history={history} activeQuery={result?.question} onSelect={openFromHistory} />

      <div className="min-w-0 flex-1">
        <div className="mx-auto max-w-2xl px-6 py-16">
          <header>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
              LangGraph · Groq · Tavily · FAISS
            </p>
            <h1 className="mt-3 font-serif text-5xl font-semibold tracking-tight">CRAG + Self-RAG</h1>
            <p className="mt-4 max-w-lg leading-relaxed text-muted">
              Upload your PDFs and ask a question. The agent grades its own retrieval, searches the
              web when your documents fall short, and checks its answer before showing it.
            </p>
            <p className="mt-5 text-sm text-ink/70">{PIPELINE.join('  →  ')}</p>
          </header>

          <main className="mt-12 space-y-5">
            <UploadCard loaded={loaded} onLoaded={setLoaded} />
            <AskBox disabled={loaded.length === 0} running={running} onAsk={ask} />

            {error && (
              <div className="rounded-xl border border-bad/30 bg-bad/5 p-4 text-sm text-bad">{error}</div>
            )}

            <Pipeline steps={steps} running={running} />
            {result && <AnswerCard result={result} />}
            {result && <CompareCard key={result.question} result={result} onCompared={onCompared} />}
          </main>
        </div>
      </div>
    </div>
  )
}