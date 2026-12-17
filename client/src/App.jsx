import { useState } from 'react'
import UploadCard from './components/UploadCard'

const PIPELINE = ['Retrieve', 'Grade', 'Web search', 'Refine', 'Generate', 'Self-check']

export default function App() {
  const [loaded, setLoaded] = useState([]) // names of uploaded PDFs

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <header>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">
          LangGraph · Groq · Tavily · FAISS
        </p>
        <h1 className="mt-3 font-serif text-5xl font-semibold tracking-tight">
          CRAG + Self-RAG
        </h1>
        <p className="mt-4 max-w-lg leading-relaxed text-muted">
          Upload your PDFs and ask a question. The agent grades its own retrieval, searches the web
          when your documents fall short, and checks its answer before showing it.
        </p>
        <p className="mt-5 text-sm text-ink/70">{PIPELINE.join('  →  ')}</p>
      </header>

      <main className="mt-12 space-y-5">
        <UploadCard loaded={loaded} onLoaded={setLoaded} />
      </main>
    </div>
  )
}