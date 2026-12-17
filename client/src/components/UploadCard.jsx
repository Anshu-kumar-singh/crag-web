import { useRef, useState } from 'react'
import { FileText, UploadCloud, Check, Loader2, X } from 'lucide-react'
import { uploadPdfs } from '../api'

export default function UploadCard({ loaded, onLoaded }) {
  const inputRef = useRef(null)
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)

  const addFiles = (list) => {
    const pdfs = Array.from(list).filter((f) => f.name.toLowerCase().endsWith('.pdf'))
    setFiles((prev) => [...prev, ...pdfs])
  }

  const load = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await uploadPdfs(files)
      onLoaded(res.files)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-xl border border-line bg-card p-7">
      <p className="text-xs font-medium tracking-widest text-muted">01</p>
      <h2 className="mt-1 font-serif text-2xl font-semibold">Upload your PDFs</h2>
      <p className="mt-1 text-sm text-muted">They are split, embedded and stored in FAISS.</p>

      <div
        onClick={() => inputRef.current.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}
        className={`mt-6 cursor-pointer rounded-lg border border-dashed px-6 py-10 text-center transition ${
          drag ? 'border-ink bg-paper' : 'border-line bg-paper/60 hover:border-ink/40 hover:bg-paper'
        }`}
      >
        <UploadCloud size={22} className="mx-auto text-muted" strokeWidth={1.5} />
        <p className="mt-3 text-sm font-medium">Drop PDFs here or click to browse</p>
        <p className="mt-1 text-xs text-muted">You can add more than one file</p>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          multiple
          hidden
          onChange={(e) => addFiles(e.target.files)}
        />
      </div>

      {files.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
          {files.map((f, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <FileText size={16} className="shrink-0 text-muted" strokeWidth={1.5} />
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
              <button
                onClick={() => setFiles(files.filter((_, j) => j !== i))}
                className="text-muted transition hover:text-ink"
              >
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button onClick={load} disabled={!files.length || busy} className="btn-primary">
          {busy && <Loader2 size={16} className="animate-spin" />}
          {busy ? 'Processing…' : 'Load documents'}
        </button>
        {loaded.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-good">
            <Check size={16} /> {loaded.length} PDF(s) ready
          </span>
        )}
        {error && <span className="text-sm text-bad">{error}</span>}
      </div>
    </section>
  )
}