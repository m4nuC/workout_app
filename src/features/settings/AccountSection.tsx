import { formatDistanceToNow } from 'date-fns'
import { CloudOff, LogOut, RefreshCw } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Button, Card, Input, Tabs } from '../../ui'
import { sync, supabaseUrl, useSyncStore, type SyncStatus } from '../../sync'

const STATUS_LABEL: Record<SyncStatus, string> = {
  disabled: 'Sync off',
  'signed-out': 'Signed out',
  idle: 'Up to date',
  syncing: 'Syncing…',
  offline: 'Offline',
  error: 'Sync error',
}

const STATUS_CLASS: Record<SyncStatus, string> = {
  disabled: 'bg-surface-2 text-muted',
  'signed-out': 'bg-surface-2 text-muted',
  idle: 'bg-ok/15 text-ok',
  syncing: 'bg-rest/15 text-rest',
  offline: 'bg-warn/15 text-warn',
  error: 'bg-danger/15 text-danger',
}

export function StatusBadge({ status }: { status: SyncStatus }) {
  return (
    <span data-testid="sync-status" className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${STATUS_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  )
}

/** Re-render periodically so "2 minutes ago" stays fresh. */
function useNow(ms = 30_000) {
  const [, setN] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}

export function AccountSection() {
  const { status, email, lastSyncedAt, pending, error } = useSyncStore()
  useNow()

  if (status === 'disabled') {
    return (
      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Account & sync</h2>
          <StatusBadge status={status} />
        </div>
        <p className="flex gap-2 text-muted">
          <CloudOff size={20} className="mt-0.5 shrink-0" />
          <span>
            Sync is not configured in this build, so everything stays on this device. To sync between devices, set <code className="text-fg">VITE_SUPABASE_URL</code> and{' '}
            <code className="text-fg">VITE_SUPABASE_ANON_KEY</code> (see the README).
          </span>
        </p>
      </Card>
    )
  }

  if (status === 'signed-out' || !email) {
    return (
      <Card className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Account & sync</h2>
          <StatusBadge status={status} />
        </div>
        <p className="text-muted">Sign in to back up your data and sync it between your phone and computer. Your data on this device stays here either way.</p>
        <AuthForm />
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Account & sync</h2>
        <StatusBadge status={status} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted">Account</dt>
        <dd className="min-w-0 truncate" data-testid="sync-email">
          {email}
        </dd>
        <dt className="text-muted">Last synced</dt>
        <dd data-testid="sync-last">{lastSyncedAt ? `${formatDistanceToNow(new Date(lastSyncedAt), { addSuffix: true })}` : 'Never'}</dd>
        <dt className="text-muted">Pending</dt>
        <dd data-testid="sync-pending">{pending === 0 ? 'No local changes' : `${pending} change${pending === 1 ? '' : 's'} to upload`}</dd>
      </dl>
      {status === 'offline' && <p className="text-warn">You are offline. Changes are saved on this device and will sync when you are back online.</p>}
      {error && status !== 'syncing' && (
        <p role="alert" className="rounded-xl bg-danger/10 p-3 text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button icon={<RefreshCw size={18} className={status === 'syncing' ? 'animate-spin' : undefined} />} onClick={() => void sync.syncNow()} disabled={status === 'syncing' || status === 'offline'}>
          Sync now
        </Button>
        <Button variant="secondary" icon={<LogOut size={18} />} onClick={() => void sync.signOut()}>
          Sign out
        </Button>
      </div>
      <p className="text-sm text-muted">Signing out keeps all data on this device.</p>
    </Card>
  )
}

function AuthForm() {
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
      const res = mode === 'signin' ? await sync.signIn(email, password) : await sync.signUp(email, password)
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
