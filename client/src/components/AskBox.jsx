import { useRef, useState } from 'react'
import { ArrowUp, FileText, Loader2, Paperclip } from 'lucide-react'

export default function AskBox({ files, uploading, running, onUpload, onAsk }) {
  const [text, setText] = useState('')
  const [drag, setDrag] = useState(false)
  const fileInput = useRef(null)
  const area = useRef(null)
  const busy = running || uploading

  const pick = (list) => {
    const pdfs = [...list].filter((f) => f.name.toLowerCase().endsWith('.pdf'))
    if (pdfs.length) onUpload(pdfs)
  }

  const resize = () => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }

  const send = () => {
    const q = text.trim()
    if (!q || busy) return
    setText('')
    requestAnimationFrame(resize)
    onAsk(q)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  return (
    <div>
      {(files.length > 0 || uploading) && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {files.map((name) => (
            <li
              key={name}
              className="flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1 text-xs text-ink"
            >
              <FileText size={12} className="text-muted" /> {name}
            </li>
          ))}
          {uploading && (
            <li className="flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1 text-xs text-muted">
              <Loader2 size={12} className="animate-spin" /> Reading your PDFs…
            </li>
          )}
        </ul>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) pick(e.dataTransfer.files) }}
        className={`flex items-end gap-2 rounded-2xl border bg-card p-2 transition
          ${drag ? 'border-ink' : 'border-line focus-within:border-ink'}`}
      >
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
          title="Attach PDFs"
          className="shrink-0 rounded-lg p-2 text-muted hover:bg-paper hover:text-ink disabled:opacity-40"
        >
          <Paperclip size={18} />
        </button>
        <input
          ref={fileInput} type="file" accept="application/pdf,.pdf" multiple hidden
          onChange={(e) => { pick(e.target.files); e.target.value = '' }}
        />

        <textarea
          ref={area}
          rows={1}
          value={text}
          onChange={(e) => { setText(e.target.value); resize() }}
          onKeyDown={onKeyDown}
          placeholder={files.length ? 'Ask about your PDFs…' : 'Ask anything, or attach PDFs to ask about them…'}
          className="flex-1 resize-none bg-transparent px-1 py-2 text-sm text-ink outline-none placeholder:text-muted"
        />

        <button
          type="button"
          onClick={send}
          disabled={busy || !text.trim()}
          title="Send"
          className="shrink-0 rounded-lg bg-ink p-2 text-white disabled:opacity-30"
        >
          {running ? <Loader2 size={18} className="animate-spin" /> : <ArrowUp size={18} />}
        </button>
      </div>
      <p className="mt-2 text-center text-xs text-muted">Enter to send · Shift+Enter for a new line</p>
    </div>
  )
}