// All calls to the FastAPI server live here.

export async function uploadPdfs(files) {
  const form = new FormData()
  files.forEach((f) => form.append('files', f)) // 'files' must match the parameter name in api.py
  const res = await fetch('/api/upload', { method: 'POST', body: form })
  if (!res.ok) throw new Error((await res.json()).detail || 'Upload failed')
  return res.json()
}