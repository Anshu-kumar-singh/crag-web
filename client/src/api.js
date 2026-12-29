// All calls to the FastAPI backend live here.

const TOKEN_KEY = 'crag-token'

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export function setToken(t) {
  try { localStorage.setItem(TOKEN_KEY, t) } catch { /* ignore */ }
}
export function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
}

const NO_SERVER = 'Cannot reach the server. Is uvicorn running on port 8000?'

function withAuth(options = {}) {
  const token = getToken()
  const headers = { ...(options.headers || {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  return { ...options, headers }
}

async function failure(res, fallback) {
  let msg = NO_SERVER
  try {
    msg = (await res.json()).detail || fallback
  } catch { /* body was not JSON */ }
  const err = new Error(msg)
  err.status = res.status   // App.jsx logs the user out on 401
  return err
}

async function request(url, options, fallback) {
  let res
  try {
    res = await fetch(url, withAuth(options))
  } catch {
    throw new Error(NO_SERVER)
  }
  if (!res.ok) throw await failure(res, fallback)
  return res.json()
}

const json = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// ---------- Auth ----------
export const signup = (email, password) =>
  request('/api/auth/signup', json('POST', { email, password }), 'Sign up failed')
export const login = (email, password) =>
  request('/api/auth/login', json('POST', { email, password }), 'Login failed')
export const me = () => request('/api/auth/me', {}, 'Not logged in')

// ---------- PDFs / questions ----------
// PDFs belong to one chat thread
export function uploadPdfs(threadId, files) {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  return request(`/api/threads/${threadId}/upload`, { method: 'POST', body: form }, 'Upload failed')
}

// Runs the pipeline. Calls onStep({node,label}) as each graph node finishes and
// onToken({node,text}) for every piece of the answer as it is written.
// Resolves with the final result object.
export async function askQuestion(query, threadId, onStep, onToken) {
  let res
  try {
    res = await fetch('/api/ask', withAuth(json('POST', { query, thread_id: threadId })))
  } catch {
    throw new Error(NO_SERVER)
  }
  if (!res.ok) throw await failure(res, 'Request failed')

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
      else if (event === 'token') onToken?.(data)
      else if (event === 'result') result = data
      else if (event === 'error') throw new Error(data.message)
    }
  }
  return result
}

// App.jsx tells us which thread is open, so Compare uses that thread's PDFs
let compareThreadId = null
export const setCompareThread = (id) => { compareThreadId = id }

export function compareAnswers(question, answer) {
  return request(
    '/api/compare',
    json('POST', { question, answer, thread_id: compareThreadId }),
    'Compare failed'
  )
}

// ---------- Threads ----------
export const listThreads = () => request('/api/threads', {}, 'Could not load chats')
export const createThread = () => request('/api/threads', { method: 'POST' }, 'Could not create chat')
export const getThread = (id) => request(`/api/threads/${id}`, {}, 'Could not open chat')
export const renameThread = (id, title) =>
  request(`/api/threads/${id}`, json('PATCH', { title }), 'Could not rename chat')
export const deleteThread = (id) =>
  request(`/api/threads/${id}`, { method: 'DELETE' }, 'Could not delete chat')

// ---------- Long-term memory ----------
export const listMemories = () => request('/api/memories', {}, 'Could not load memory')
export const addMemory = (fact) =>
  request('/api/memories', json('POST', { fact }), 'Could not save memory')
export const deleteMemory = (id) =>
  request(`/api/memories/${id}`, { method: 'DELETE' }, 'Could not delete memory')
export const clearMemories = () =>
  request('/api/memories', { method: 'DELETE' }, 'Could not clear memory')