import { useState, type FormEvent } from 'react'
import { Button, Input, Tabs } from '../../ui'
import { supabaseUrl } from '../../sync'
import { signIn, signUp } from '../../sync/account'

export function AuthForm() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMessage(null)
    if (!email.trim() || !password) return setMessage({ kind: 'error', text: 'Enter your email and password.' })
    if (mode === 'signup' && password.length < 6) return setMessage({ kind: 'error', text: 'Use a password of at least 6 characters.' })
    setBusy(true)
    try {
      const res = mode === 'signin' ? await signIn(email, password) : await signUp(email, password)
      if (res.error) setMessage({ kind: 'error', text: res.error })
      else if (res.needsConfirmation) setMessage({ kind: 'info', text: 'Account created. Open the confirmation link sent to your email, then sign in here.' })
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <Tabs
        tabs={[
          { value: 'signin', label: 'Sign in' },
          { value: 'signup', label: 'Create account' },
        ]}
        value={mode}
        onChange={(v) => {
          setMode(v)
          setMessage(null)
        }}
      />
      <Input label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <Input
        label="Password"
        type="password"
        autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'text-danger' : 'text-ok'}>
          {message.text}
        </p>
      )}
      <Button type="submit" disabled={busy} block>
        {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
      </Button>
      {supabaseUrl && <p className="truncate text-xs text-muted">Server: {new URL(supabaseUrl).host}</p>}
    </form>
  )
}
