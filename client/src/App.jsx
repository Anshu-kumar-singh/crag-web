import { useEffect, useRef, useState } from 'react'
import { BookOpen, Loader2 } from 'lucide-react'
import {
  askQuestion, clearToken, createThread, deleteThread, getThread, getToken, listThreads, me,
  renameThread, setCompareThread, uploadPdfs,
} from './api'
import AuthPage from './components/AuthPage'
import MemoryPanel from './components/MemoryPanel'
import Sidebar from './components/Sidebar'
import AskBox from './components/AskBox'
import AnswerCard from './components/AnswerCard'
import CompareCard from './components/CompareCard'
import GraphPanel from './components/GraphPanel'

export default function App() {
  const [user, setUser] = useState(undefined)    // undefined = checking, null = logged out
  const [files, setFiles] = useState([])          // PDF names of the open thread
  const [uploading, setUploading] = useState(false)
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [liveAnswer, setLiveAnswer] = useState('')  // answer text as it streams in
  const [threads, setThreads] = useState([])      // sidebar list
  const [activeId, setActiveId] = useState(null)  // open thread (null = new chat)
  const [messages, setMessages] = useState([])    // [{role, content, result}]
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState([])          // live step labels
  const [visited, setVisited] = useState([])      // live node names (for the graph)
  const [error, setError] = useState('')
  const bottomRef = useRef(null)
  // Typing effect: tokens arrive in bursts, so we reveal them at a steady pace (word-by-word feel)
  const target = useRef('')   // all text received so far
  const shown = useRef(0)     // how many characters are on screen
  const timer = useRef(null)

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
    setMemoryOpen(false)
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

  // keep the newest message / status line in view
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, steps, running, error, liveAnswer])

  const startTyper = () => {
    if (timer.current) return
    timer.current = setInterval(() => {
      const backlog = target.current.length - shown.current
      if (backlog <= 0) return
      shown.current += Math.max(2, Math.ceil(backlog / 10))  // speeds up when it falls behind
      setLiveAnswer(target.current.slice(0, shown.current))
    }, 30)
  }

  const stopTyper = () => {
    clearInterval(timer.current)
    timer.current = null
    target.current = ''
    shown.current = 0
    setLiveAnswer('')
  }

  // resolves once everything received has been shown on screen
  const drain = () =>
    new Promise((resolve) => {
      const t = setInterval(() => {
        if (shown.current >= target.current.length) { clearInterval(t); resolve() }
      }, 30)
    })

  const resetLive = () => { setSteps([]); setVisited([]); setLiveAnswer(''); setError('') }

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
    setLiveAnswer('')
    setMessages((m) => [...m, { role: 'user', content: query, result: null }])
    const labels = []
    const nodes = []
    let restart = true   // the next token starts a fresh answer (a new generate run)
    stopTyper()
    startTyper()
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
        if (s.node === 'generate' || s.node === 'generate_direct') restart = true
        setSteps([...labels])
        setVisited([...nodes])
      }, (t) => {
        if (restart) { target.current = ''; shown.current = 0; restart = false }
        target.current += t.text
      })
      await drain()   // let the last words finish appearing before the final card takes over
      setMessages((m) => [...m, { role: 'assistant', content: res.answer || '', result: res }])
    } catch (e) {
      fail(e)
    } finally {
      setRunning(false)
      stopTyper()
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

  // While the answer streams, show it in the SAME AnswerCard that will hold the final answer,
  // so nothing jumps or swaps when the checks finish.
  const items = running && liveAnswer
    ? [...messages, { role: 'assistant', content: liveAnswer, result: { answer: liveAnswer } }]
    : messages

  const lastAssistantIndex = messages.map((m) => m.role).lastIndexOf('assistant')

  if (user === undefined) return null  // still checking the saved login
  if (user === null) return <AuthPage onAuthed={setUser} />

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        user={user}
        onLogout={logout}
        onOpenMemory={() => setMemoryOpen(true)}
        threads={threads}
        activeId={activeId}
        onNew={newChat}
        onSelect={openThread}
        onRename={onRename}
        onDelete={onDelete}
      />

      <main className="flex-1 min-w-0 flex flex-col">
        {/* Conversation: scrolls */}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-6 py-8 space-y-6">
            {messages.length === 0 && !running && (
              <header className="pt-16 text-center">
                <div className="flex items-center justify-center gap-3">
                  <BookOpen className="text-ink" size={30} />
                  <h1 className="font-serif text-3xl font-semibold tracking-tight">CRAG + Self-RAG</h1>
                </div>
                <p className="mt-1 text-sm text-muted">LangGraph · Groq · Tavily · FAISS</p>
                <p className="mt-4 text-muted">
                  Attach PDFs and ask a question. The agent retrieves, grades its own retrieval, falls back
                  to web search if needed, and checks its own answer before showing it.
                </p>
              </header>
            )}

            {items.map((m, i) =>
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

            {/* One live status line; the full flow is shown in the graph panel */}
            {running && (
              <div className="flex items-center gap-2 text-sm text-muted">
                <Loader2 size={16} className="animate-spin" />
                {steps[steps.length - 1] || 'Starting…'}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm text-bad">{error}</div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Ask box: pinned to the bottom */}
        <div className="shrink-0 border-t border-line bg-paper">
          <div className="mx-auto max-w-3xl px-6 py-4">
            <AskBox
              files={files}
              uploading={uploading}
              running={running}
              onUpload={onUpload}
              onAsk={ask}
            />
          </div>
        </div>
      </main>

      {memoryOpen && <MemoryPanel onClose={() => setMemoryOpen(false)} onFail={fail} />}

      <div className="shrink-0 h-screen overflow-hidden">
        <GraphPanel visited={visited} running={running} finished={visited.length > 0 && !running} />
      </div>
    </div>
  )
}