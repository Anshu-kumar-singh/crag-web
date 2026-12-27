// All calls to the FastAPI backend live here.

async function errorMessage(res, fallback) {
  try {
    const body = await res.json()
    return body.detail || fallback
  } catch {
    return 'Cannot reach the server. Is uvicorn running on port 8000?'
  }
}

async function request(url, options, fallback) {
  let res
  try {
    res = await fetch(url, options)
  } catch {
    throw new Error('Cannot reach the server. Is uvicorn running on port 8000?')
  }
  if (!res.ok) throw new Error(await errorMessage(res, fallback))
  return res.json()
}

const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export function uploadPdfs(files) {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  return request('/api/upload', { method: 'POST', body: form }, 'Upload failed')
}

// Runs the pipeline and calls onStep({node,label}) live as each graph node finishes.
// Resolves with the final result object.
export async function askQuestion(query, threadId, onStep) {
  let res
  try {
    res = await fetch('/api/ask', json('POST', { query, thread_id: threadId }))
  } catch {
    throw new Error('Cannot reach the server. Is uvicorn running on port 8000?')
  }
  if (!res.ok) throw new Error(await errorMessage(res, 'Request failed'))

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    // SSE messages are separated by a blank line
    const messages = buffer.split('\n\n')
    buffer = messages.pop()

    for (const msg of messages) {
      const event = /^event: (.*)$/m.exec(msg)?.[1]
      const data = JSON.parse(/^data: (.*)$/m.exec(msg)?.[1] || '{}')
      if (event === 'step') onStep(data)
      else if (event === 'result') result = data
      else if (event === 'error') throw new Error(data.message)
    }
  }
  return result
}

export function compareAnswers(question, answer) {
  return request('/api/compare', json('POST', { question, answer }), 'Compare failed')
}

// ---------- Threads ----------
export const listThreads = () => request('/api/threads', {}, 'Could not load chats')
export const createThread = () => request('/api/threads', { method: 'POST' }, 'Could not create chat')
export const getThread = (id) => request(`/api/threads/${id}`, {}, 'Could not open chat')
export const renameThread = (id, title) =>
  request(`/api/threads/${id}`, json('PATCH', { title }), 'Could not rename chat')
export const deleteThread = (id) =>
  request(`/api/threads/${id}`, { method: 'DELETE' }, 'Could not delete chat')