import { useEffect, useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { addMemory, clearMemories, deleteMemory, listMemories } from '../api'

export default function MemoryPanel({ onClose, onFail }) {
  const [facts, setFacts] = useState(null)   // null = loading
  const [text, setText] = useState('')
  const [error, setError] = useState('')

  const run = async (fn) => {
    setError('')
    try {
      setFacts(await fn())
    } catch (e) {
      if (e.status === 401) onFail(e)
      else setError(e.message)
    }
  }

  useEffect(() => { run(listMemories) }, [])

  const add = async (e) => {
    e.preventDefault()
    if (!text.trim()) return
    await run(() => addMemory(text.trim()))
    setText('')
  }

  const remove = (id) => run(async () => { await deleteMemory(id); return listMemories() })
  const clearAll = () => {
    if (window.confirm('Delete everything I remember about you?')) {
      run(async () => { await clearMemories(); return [] })
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-line bg-card p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold">What I remember about you</h2>
            <p className="mt-1 text-sm text-muted">
              Facts you tell me (like your name or goals) are saved and used in every chat. Delete any you
              don't want kept.
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded text-muted hover:text-ink hover:bg-paper">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={add} className="mt-5 flex gap-2">
          <input
            value={text} onChange={(e) => setText(e.target.value)} maxLength={200}
            placeholder="Add something, e.g. I prefer short answers"
            className="flex-1 rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink outline-none focus:border-ink"
          />
          <button type="submit" className="btn-primary">Add</button>
        </form>

        {error && <p className="mt-3 text-sm text-bad">{error}</p>}

        <div className="mt-4 max-h-72 overflow-y-auto">
          {facts === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : facts.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing yet. Say something like "my name is …" in a chat and it will show up here.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {facts.map((f) => (
                <li key={f.id} className="group flex items-start justify-between gap-3 rounded-lg bg-paper px-3 py-2 text-sm text-ink">
                  <span>{f.fact}</span>
                  <button
                    onClick={() => remove(f.id)} title="Delete"
                    className="shrink-0 p-1 rounded text-muted hover:text-bad"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {facts && facts.length > 0 && (
          <button onClick={clearAll} className="mt-4 text-xs text-muted underline hover:text-bad">
            Clear all
          </button>
        )}
      </div>
    </div>
  )
}