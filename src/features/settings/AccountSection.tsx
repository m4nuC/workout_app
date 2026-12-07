import { formatDistanceToNow } from 'date-fns'
import { CloudOff, LogOut, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Card, ConfirmDialog } from '../../ui'
import { sync, useSyncStore, type SyncStatus } from '../../sync'
import { signOutAndClear } from '../../sync/account'
import { AuthForm } from './AuthForm'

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
  // null = closed; number = unsynced changes that would be lost (0 = none).
  const [confirm, setConfirm] = useState<number | null>(null)
  const [leaving, setLeaving] = useState(false)

  async function leave(force: boolean) {
    setLeaving(true)
    try {
      const res = await signOutAndClear({ force })
      if (res.done) window.location.assign('/')
      else setConfirm(res.pending)
    } finally {
      setLeaving(false)
    }
  }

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
        <p className="text-muted">Your session ended. Sign in again to resume syncing; changes made meanwhile are kept on this device and uploaded then.</p>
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
        <Button variant="secondary" icon={<LogOut size={18} />} onClick={() => setConfirm(0)} disabled={leaving}>
          Sign out
        </Button>
      </div>
      <p className="text-sm text-muted">Signing out removes your data from this device. It stays in your account and comes back when you sign in.</p>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? 'Unsynced changes will be lost' : 'Sign out?'}
        message={
          confirm
            ? `${confirm} change${confirm === 1 ? '' : 's'} on this device could not be uploaded. Signing out now deletes ${confirm === 1 ? 'it' : 'them'} for good. Cancel and use "Sync now" once you are online to keep ${confirm === 1 ? 'it' : 'them'}.`
            : 'Your data is removed from this device. It stays in your account and is downloaded again when you sign in.'
        }
        confirmLabel={confirm ? 'Sign out and lose changes' : 'Sign out'}
        danger
        onConfirm={() => void leave(confirm !== null && confirm > 0)}
        onCancel={() => setConfirm(null)}
      />
    </Card>
  )
}
