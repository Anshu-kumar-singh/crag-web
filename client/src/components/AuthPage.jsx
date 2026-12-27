import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { login, setToken, signup } from '../api'

export default function AuthPage({ onAuthed }) {
  const [mode, setMode] = useState('login') // 'login' | 'signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const fn = mode === 'login' ? login : signup
      const { token, user } = await fn(email, password)
      setToken(token)
      onAuthed(user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const input =
    'w-full rounded-lg border border-line bg-card px-3 py-2.5 text-sm text-ink outline-none focus:border-ink'

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-3 mb-1">
          <BookOpen className="text-ink" size={28} />
          <h1 className="font-serif text-3xl font-semibold tracking-tight">CRAG + Self-RAG</h1>
        </div>
        <p className="text-sm text-muted mb-6">
          {mode === 'login' ? 'Log in to see your chats.' : 'Create an account to save your chats.'}
        </p>

        <form onSubmit={submit} className="rounded-2xl border border-line bg-card p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Email</label>
            <input
              type="email" required autoComplete="email" className={input}
              value={email} onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Password</label>
            <input
              type="password" required minLength={8} className={input}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password} onChange={(e) => setPassword(e.target.value)}
            />
            {mode === 'signup' && (
              <p className="mt-1 text-xs text-muted">At least 8 characters.</p>
            )}
          </div>

          {error && <p className="text-sm text-bad">{error}</p>}

          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-muted">
          {mode === 'login' ? 'No account yet?' : 'Already have an account?'}{' '}
          <button
            type="button"
            onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError('') }}
            className="text-ink underline"
          >
            {mode === 'login' ? 'Sign up' : 'Log in'}
          </button>
        </p>
      </div>
    </div>
  )
}