// All calls to the FastAPI server live here.

// Turns a failed response into a readable message.
async function errorMessage(res, fallback) {
  try {
    const data = await res.json()
    return data.detail || fallback
  } catch {
    // empty or non-JSON reply: usually the server isn't running
    return 'Cannot reach the server. Is uvicorn running on port 8000?'
  }
}

export async function uploadPdfs(files) {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  const res = await fetch('/api/upload', { method: 'POST', body: form })
  if (!res.ok) throw new Error(await errorMessage(res, 'Upload failed'))
  return res.json()
}

// Runs the pipeline. Calls onStep(data) live as each graph node finishes,
// and resolves with the final result object.
export async function askQuestion(query, onStep) {
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  })
  if (!res.ok) throw new Error(await errorMessage(res, 'Request failed'))

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    // each SSE message ends with a blank line
    const messages = buffer.split('\n\n')
    buffer = messages.pop() // keep the unfinished tail for the next chunk

    for (const msg of messages) {
      const event = /^event: (.*)$/m.exec(msg)?.[1]
      const dataLine = /^data: (.*)$/m.exec(msg)?.[1]
      const data = dataLine ? JSON.parse(dataLine) : {}
      if (event === 'step') onStep(data)
      else if (event === 'result') result = data
      else if (event === 'error') throw new Error(data.message)
    }
  }
  return result
}

// Runs plain RAG on the same question and asks an LLM judge which answer is better.
export async function compareAnswers(question, answer) {
  const res = await fetch('/api/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, answer }),
  })
  if (!res.ok) throw new Error(await errorMessage(res, 'Compare failed'))
  return res.json()
}