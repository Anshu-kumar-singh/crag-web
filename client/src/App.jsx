import AnswerCard from './components/AnswerCard'
import { useState } from 'react'
import { askQuestion } from './api'
import UploadCard from './components/UploadCard'
import AskBox from './components/AskBox'
import Pipeline from './components/Pipeline'

const PIPELINE = ['Retrieve', 'Grade', 'Web search', 'Refine', 'Generate', 'Self-check']

export default function App() {
  const [loaded, setLoaded] = useState([])   // names of uploaded PDFs
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState([])     // live pipeline steps
  const [result, setResult] = useState(null) // final result from the server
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
        setSteps([...collected]) // new array so React re-renders
      })
      setResult(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
          LangGraph · Groq · Tavily · FAISS
        </p>
        <h1 className="mt-3 font-serif text-5xl font-semibold tracking-tight">CRAG + Self-RAG</h1>
        <p className="mt-4 max-w-lg leading-relaxed text-muted">
          Upload your PDFs and ask a question. The agent grades its own retrieval, searches the web
          when your documents fall short, and checks its answer before showing it.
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

        {/* Temporary plain answer. Step 7c replaces this with a proper answer card. */}
        {result && (
          <section className="rounded-xl border border-line bg-card p-7">
            <h2 className="font-serif text-xl font-semibold">Answer</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{result.answer}</p>
          </section>
        )}
      </main>
    </div>
  )
}