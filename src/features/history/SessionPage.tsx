import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight, Play, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { format } from 'date-fns'
import { deleteSession, getSession, updateSession, useExercisesById, useSetLogsForSession } from '@/db'
import { formatDateLong, formatDateShort, formatDuration, formatDurationHuman, toDateKey } from '@/domain/format'
import type { SetLog } from '@/domain/types'
import { Button, ConfirmDialog, EmptyState, LinkButton, Page, TextArea } from '@/ui'
import { formatSetValues, groupLogsByExercise, sessionCategories, sessionDurationSec, workRestTotals } from './historyLogic'
import { LogEditSheet } from './LogEditSheet'

const STATUS_LABEL = { done: 'Done', active: 'In progress', abandoned: 'Abandoned' } as const
const SET_TYPE_LABEL = { warmup: 'Warm-up', work: 'Set', cooldown: 'Cool-down' } as const

/** /sessions/:sessionId — what happened, editable: logs, note; delete the session. */
export default function SessionPage() {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const session = useLiveQuery(async () => (await getSession(sessionId)) ?? null, [sessionId])
  const logs = useSetLogsForSession(sessionId)
  const exercisesById = useExercisesById()
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState<SetLog | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (session) setNote(session.note)
  }, [session?.id, session?.note])

  if (session === undefined) return <Page title="Session" back />
  if (session === null) {
    return (
      <Page title="Session" back="/calendar?tab=sessions">
        <EmptyState title="Session not found" message="It may have been deleted." action={<LinkButton to="/calendar?tab=sessions">All sessions</LinkButton>} />
      </Page>
    )
  }

  const day = toDateKey(session.startedAt)
  const duration = sessionDurationSec(session)
  const totals = workRestTotals(logs ?? [])
  const groups = groupLogsByExercise(logs ?? [])
  const categories = exercisesById ? sessionCategories(session.items, exercisesById, logs ?? []) : []
  const exerciseName = (id: string) => exercisesById?.[id]?.name ?? 'Unknown exercise'
  const editingLive = editing ? (logs?.find((l) => l.id === editing.id) ?? editing) : null

  const saveNote = async () => {
    if (note !== session.note) await updateSession(session.id, { note })
  }

  return (
    <Page title={session.workoutName} subtitle={formatDateLong(day)} back>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span
            className={clsx(
              'rounded-full border border-line px-2 py-0.5 font-semibold',
              session.status === 'done' ? 'text-ok' : session.status === 'active' ? 'text-rest' : 'text-warn',
            )}
          >
            {STATUS_LABEL[session.status]}
          </span>
          <span className="text-muted">Started {format(new Date(session.startedAt), 'HH:mm')}</span>
          {session.plannedDate && session.plannedDate !== day && <span className="text-muted">· planned for {formatDateShort(session.plannedDate)}</span>}
          {categories.length > 0 && <span className="text-muted">· {categories.join(', ')}</span>}
        </div>

        {session.status === 'active' && (
          <LinkButton to={`/play/${session.id}`} size="lg" block icon={<Play size={22} />}>
            Resume session
          </LinkButton>
        )}

        <dl className="grid grid-cols-3 gap-2" aria-label="Totals">
          <Stat label="Duration" value={duration !== null ? formatDurationHuman(duration) : '–'} />
          <Stat label="Work" value={formatDurationHuman(totals.workSec)} accent="text-accent" />
          <Stat label="Rest" value={formatDurationHuman(totals.restSec)} accent="text-rest" />
        </dl>

        <section aria-labelledby="exercises" className="flex flex-col gap-4">
          <h2 id="exercises" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Exercises
          </h2>
          {logs && groups.length === 0 && <p className="text-muted">No sets logged.</p>}
          {groups.map((g) => (
            <div key={g.exerciseId} className="rounded-2xl border border-line bg-surface" data-testid="exercise-group">
              <Link to={`/library/${g.exerciseId}`} className="flex min-h-12 items-center gap-2 border-b border-line px-4 py-2">
                <h3 className="min-w-0 flex-1 truncate text-lg font-semibold">{exerciseName(g.exerciseId)}</h3>
                <ChevronRight size={18} className="text-muted" aria-hidden="true" />
              </Link>
              <ol className="divide-y divide-line">
                {g.logs.map((log, i) => (
                  <li key={log.id}>
                    <button
                      type="button"
                      onClick={() => setEditing(log)}
                      className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2"
                      aria-label={`Edit ${exerciseName(g.exerciseId)} ${SET_TYPE_LABEL[log.setType].toLowerCase()} ${i + 1}`}
                      data-testid="set-log"
                    >
                      <span className="w-16 shrink-0 text-sm text-muted">
                        {SET_TYPE_LABEL[log.setType]} {i + 1}
                        {log.round > 1 && <span className="block text-xs">round {log.round}</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={clsx('block font-semibold', log.skipped && 'text-muted line-through')}>{formatSetValues(log.mode, log.actual)}</span>
                        <span className="block text-sm text-muted">Planned {formatSetValues(log.mode, log.planned)}</span>
                        {log.note && <span className="block truncate text-sm italic text-muted">{log.note}</span>}
                      </span>
                      <span className="shrink-0 text-right text-xs tabular-nums text-muted">
                        {log.skipped ? 'skipped' : formatDuration(log.workSec)}
                        {log.restSec != null && <span className="block text-rest">rest {formatDuration(log.restSec)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>

        <TextArea label="Session note" value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} placeholder="How did it go?" />

        <Button variant="ghost" className="self-start text-danger!" icon={<Trash2 size={18} />} onClick={() => setConfirmDelete(true)}>
          Delete session
        </Button>
      </div>

      <LogEditSheet
        log={editingLive}
        exercise={editingLive ? exercisesById?.[editingLive.exerciseId] : undefined}
        title={editingLive ? exerciseName(editingLive.exerciseId) : ''}
        onClose={() => setEditing(null)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this session?"
        message="The session and all its logged sets are removed. This cannot be undone."
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false)
          await deleteSession(session.id)
          navigate('/calendar?tab=sessions', { replace: true })
        }}
      />
    </Page>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className={clsx('text-base font-bold tabular-nums sm:text-lg', accent)}>{value}</dd>
    </div>
  )
}
