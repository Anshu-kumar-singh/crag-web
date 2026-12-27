import { useRef, useState } from 'react'
import { FileText, Loader2, Upload } from 'lucide-react'

export default function UploadCard({ files, busy, onUpload }) {
  const input = useRef(null)
  const [drag, setDrag] = useState(false)

  const pick = (list) => {
    const pdfs = [...list].filter((f) => f.name.toLowerCase().endsWith('.pdf'))
    if (pdfs.length) onUpload(pdfs)
  }

  return (
    <section className="rounded-2xl border border-line bg-card p-5">
      <div
        onClick={() => !busy && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) pick(e.dataTransfer.files) }}
        className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition
          ${drag ? 'border-ink bg-paper' : 'border-line hover:bg-paper'}`}
      >
        {busy ? <Loader2 size={22} className="animate-spin text-muted" /> : <Upload size={22} className="text-muted" />}
        <p className="text-sm text-ink">
          {busy ? 'Reading and indexing your PDFs…' : files.length ? 'Add more PDFs to this chat' : 'Upload PDFs for this chat'}
        </p>
        <p className="text-xs text-muted">
          Drop files here or click to browse. Without PDFs, the agent answers from the web.
        </p>
        <input
          ref={input} type="file" accept="application/pdf,.pdf" multiple hidden
          onChange={(e) => { pick(e.target.files); e.target.value = '' }}
        />
      </div>

      {files.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {files.map((name) => (
            <li key={name} className="flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1 text-xs text-ink">
              <FileText size={12} className="text-muted" /> {name}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}