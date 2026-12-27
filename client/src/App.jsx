import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import {
  askQuestion, clearToken, createThread, deleteThread, getThread, getToken, listThreads, me,
  renameThread, setCompareThread, uploadPdfs,
} from './api'
import AuthPage from './components/AuthPage'
import Sidebar from './components/Sidebar'
import UploadCard from './components/UploadCard'
import AskBox from './components/AskBox'
import Pipeline from './components/Pipeline'
import AnswerCard from './components/AnswerCard'
import CompareCard from './components/CompareCard'
import GraphPanel from './components/GraphPanel'

export default function App() {
  const [user, setUser] = useState(undefined)    // undefined = checking, null = logged out
  const [files, setFiles] = useState([])          // PDF names of the open thread
  const [uploading, setUploading] = useState(false)
  const [threads, setThreads] = useState([])      // sidebar list
  const [activeId, setActiveId] = useState(null)  // open thread (null = new chat)
  const [messages, setMessages] = useState([])    // [{role, content, result}]
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState([])          // live step labels
  const [visited, setVisited] = useState([])      // live node names (for the graph)
  const [error, setError] = useState('')

  // On first load: if we have a saved token, ask the server who we are
  useEffect(() => {
    if (!getToken()) { setUser(null); return }
    me().then(setUser).catch(() => { clearToken(); setUser(null) })
  }, [])

  const logout = () => {
    clearToken()
    setUser(null)
    setThreads([])
    setActiveId(null)
    setMessages([])
    setFiles([])
    setSteps([])
    setVisited([])
    setError('')
  }

  // Every API error goes through here: an expired login (401) sends you back to the login page
  const fail = (e) => {
    if (e.status === 401) logout()
    else setError(e.message)
  }

  const refreshThreads = async () => {
    try {
      setThreads(await listThreads())
    } catch (e) {
      fail(e)
    }
  }

  useEffect(() => { if (user) refreshThreads() }, [user])
  useEffect(() => { setCompareThread(activeId) }, [activeId])

  const resetLive = () => { setSteps([]); setVisited([]); setError('') }

  const newChat = () => {
    setActiveId(null)
    setMessages([])
    setFiles([])
    resetLive()
  }

  const openThread = async (id) => {
    if (running) return
    try {
      const t = await getThread(id)
      setActiveId(id)
      setMessages(t.messages)
      setFiles(t.files || [])
      resetLive()
    } catch (e) {
      fail(e)
    }
  }

  const onRename = async (t) => {
    const title = window.prompt('Rename chat', t.title)
    if (!title || !title.trim()) return
    try {
      await renameThread(t.id, title.trim())
      refreshThreads()
    } catch (e) {
      fail(e)
    }
  }

  const onDelete = async (t) => {
    if (!window.confirm(`Delete "${t.title}"?`)) return
    try {
      await deleteThread(t.id)
      if (t.id === activeId) newChat()
      refreshThreads()
    } catch (e) {
      fail(e)
    }
  }

  // Uploading in a brand-new chat creates the thread first, so the PDFs have somewhere to live
  const onUpload = async (list) => {
    setUploading(true)
    setError('')
    try {
      let id = activeId
      if (!id) {
        const t = await createThread()
        id = t.id
        setActiveId(id)
      }
      const res = await uploadPdfs(id, list)
      setFiles(res.files)
      refreshThreads()
    } catch (e) {
      fail(e)
    } finally {
      setUploading(false)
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
      fail(e)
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

  if (user === undefined) return null  // still checking the saved login
  if (user === null) return <AuthPage onAuthed={setUser} />

  return (
    <div className="flex">
      <Sidebar
        user={user}
        onLogout={logout}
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

        <UploadCard files={files} busy={uploading} onUpload={onUpload} />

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

        <AskBox disabled={uploading} running={running} onAsk={ask} />
      </main>

      <GraphPanel visited={visited} running={running} finished={visited.length > 0 && !running} />
    </div>
  )
}