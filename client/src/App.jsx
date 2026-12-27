import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import {
  askQuestion, createThread, deleteThread, getThread, listThreads, renameThread,
} from './api'
import Sidebar from './components/Sidebar'
import UploadCard from './components/UploadCard'
import AskBox from './components/AskBox'
import Pipeline from './components/Pipeline'
import AnswerCard from './components/AnswerCard'
import CompareCard from './components/CompareCard'
import GraphPanel from './components/GraphPanel'

export default function App() {
  const [loaded, setLoaded] = useState([])        // names of uploaded PDFs
  const [threads, setThreads] = useState([])      // sidebar list
  const [activeId, setActiveId] = useState(null)  // open thread (null = new chat)
  const [messages, setMessages] = useState([])    // [{role, content, result}]
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState([])          // live step labels
  const [visited, setVisited] = useState([])      // live node names (for the graph)
  const [error, setError] = useState('')

  const refreshThreads = async () => {
    try {
      setThreads(await listThreads())
    } catch (e) {
      setError(e.message)
    }
  }

  useEffect(() => { refreshThreads() }, [])

  const resetLive = () => { setSteps([]); setVisited([]); setError('') }

  const newChat = () => {
    setActiveId(null)
    setMessages([])
    resetLive()
  }

  const openThread = async (id) => {
    if (running) return
    try {
      const t = await getThread(id)
      setActiveId(id)
      setMessages(t.messages)
      resetLive()
    } catch (e) {
      setError(e.message)
    }
  }

  const onRename = async (t) => {
    const title = window.prompt('Rename chat', t.title)
    if (!title || !title.trim()) return
    try {
      await renameThread(t.id, title.trim())
      refreshThreads()
    } catch (e) {
      setError(e.message)
    }
  }

  const onDelete = async (t) => {
    if (!window.confirm(`Delete "${t.title}"?`)) return
    try {
      await deleteThread(t.id)
      if (t.id === activeId) newChat()
      refreshThreads()
    } catch (e) {
      setError(e.message)
    }
  }

  const ask = async (query) => {
    setRunning(true)
    setError('')
    setSteps([])
    setVisited([])
    setMessages((m) => [...m, { role: 'user', content: query, result: null }])
    const labels = []
    const nodes = []
    try {
      let id = activeId
      if (!id) {
        const t = await createThread()
        id = t.id
        setActiveId(id)
      }
      const res = await askQuestion(query, id, (s) => {
        labels.push(s.label)
        nodes.push(s.node)
        setSteps([...labels])
        setVisited([...nodes])
      })
      setMessages((m) => [...m, { role: 'assistant', content: res.answer || '', result: res }])
    } catch (e) {
      setError(e.message)
    } finally {
      setRunning(false)
      refreshThreads()
    }
  }

  // Compare result is merged into the latest answer (shown only, not saved to the database)
  const onCompared = (cmp) => {
    setMessages((m) => {
      const copy = [...m]
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i].role === 'assistant') {
          copy[i] = { ...copy[i], result: { ...copy[i].result, ...cmp } }
          break
        }
      }
      return copy
    })
  }

  const lastAssistantIndex = messages.map((m) => m.role).lastIndexOf('assistant')

  return (
    <div className="flex">
      <Sidebar
        threads={threads}
        activeId={activeId}
        onNew={newChat}
        onSelect={openThread}
        onRename={onRename}
        onDelete={onDelete}
      />

      <main className="flex-1 mx-auto max-w-3xl px-6 py-10 space-y-6">
        <header>
          <div className="flex items-center gap-3">
            <BookOpen className="text-ink" size={30} />
            <h1 className="font-serif text-3xl font-semibold tracking-tight">CRAG + Self-RAG</h1>
          </div>
          <p className="mt-1 text-sm text-muted">LangGraph · Groq · Tavily · FAISS</p>
          <p className="mt-3 text-muted">
            Upload PDFs and ask a question. The agent retrieves, grades its own retrieval, falls back to
            web search if needed, and checks its own answer before showing it.
          </p>
        </header>

        <UploadCard loaded={loaded} onLoaded={setLoaded} />

        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl bg-ink px-4 py-2.5 text-sm text-white whitespace-pre-wrap">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={i} className="space-y-4">
              <AnswerCard result={m.result} />
              {i === lastAssistantIndex && !running && (
                <CompareCard key={m.result.question} result={m.result} onCompared={onCompared} />
              )}
            </div>
          )
        )}

        <Pipeline steps={steps} running={running} />

        {error && (
          <div className="rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm text-bad">{error}</div>
        )}

        <AskBox disabled={loaded.length === 0} running={running} onAsk={ask} />
      </main>

      <GraphPanel visited={visited} running={running} finished={visited.length > 0 && !running} />
    </div>
  )
}