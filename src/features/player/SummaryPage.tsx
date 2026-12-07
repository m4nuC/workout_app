// /play/:sessionId/summary — totals, editable results, new records, proposals, note, Finish.
import { useLiveQuery } from 'dexie-react-hooks'
import { Pencil, TrendingUp, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { finishSession, getSession, listSetLogsForExercise, updateExercise, updateSession, useExercisesById, useSetLogsForSession } from '@/db'
import {
  detectNewRecords,
  formatDateShort,
  formatDistance,
  formatDuration,
  formatDurationHuman,
  formatWeight,
  suggestIncrement,
  suggestMaxUpdate,
  toDateKey,
  type PersonalRecord,
  type RowData,
  type Session,
  type SetLog,
} from '@/domain'
import { Button, Card, EmptyState, LinkButton, Page, Sheet, TextArea } from '@/ui'
import { formatResult } from './format'
import { totalElapsedMs } from './machine'
import { ResultForm } from './ResultForm'

function recordValue(r: PersonalRecord): string {
  switch (r.unit) {
    case 'kg':
      return formatWeight(r.value)
    case 'reps':
      return `${r.value} reps`
    case 's':
      return formatDuration(r.value)
    case 'm':
      return formatDistance(r.value)
    case 'grade':
      return r.display ?? String(r.value)
  }
}

function setLabel(log: SetLog, workIndex: number): string {
  if (log.setType === 'warmup') return 'Warm-up'
  if (log.setType === 'cooldown') return 'Cool-down'
  return `Set ${workIndex}${log.round > 1 ? ` (round ${log.round})` : ''}`
}

function sessionTotalSec(session: Session, nowMs: number): number {
  const p = session.player
  if (p?.startedAtMs) return totalElapsedMs(p, nowMs) / 1000
  const end = session.endedAt ? Date.parse(session.endedAt) : nowMs
  return Math.max(0, (end - Date.parse(session.startedAt)) / 1000)
}

export default function SummaryPage() {
  const { sessionId = '' } = useParams()
  const navigate = useNavigate()
  const session = useLiveQuery(async () => (await getSession(sessionId)) ?? null, [sessionId])
  const logs = useSetLogsForSession(sessionId)
  const exercisesById = useExercisesById()
  const exerciseIds = useMemo(() => [...new Set((logs ?? []).map((l) => l.exerciseId))], [logs])
  const startedAt = session?.startedAt
  const previousLogs = useLiveQuery(
    async () => {
      const all = (await Promise.all(exerciseIds.map((id) => listSetLogsForExercise(id)))).flat()
      return all.filter((l) => l.sessionId !== sessionId && (!startedAt || l.completedAt < startedAt))
    },
    [exerciseIds.join(','), sessionId, startedAt],
  )
  const [note, setNote] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [applied, setApplied] = useState<Record<string, number>>({})
  const [finishing, setFinishing] = useState(false)
  const [nowMs] = useState(() => Date.now())

  if (session === undefined || logs === undefined || !exercisesById) return <div className="h-dvh bg-bg" aria-busy="true" />
  if (session === null) {
    return (
      <Page title="Summary" back="/">
        <EmptyState title="Session not found" action={<LinkButton to="/">Home</LinkButton>} />
      </Page>
    )
  }

  const active = session.status === 'active'
  const finishedPlaying = session.player?.finishedAtMs != null
  const noteValue = note ?? session.note
  const counted = logs.filter((l) => !l.skipped)
  const workSec = counted.reduce((s, l) => s + l.workSec, 0)
  const restSec = logs.reduce((s, l) => s + (l.restSec ?? 0), 0)
  const totalSec = Math.round(sessionTotalSec(session, nowMs))

  const groups = exerciseIds.map((id) => ({ exerciseId: id, logs: logs.filter((l) => l.exerciseId === id) }))
  const newRecords = previousLogs ? detectNewRecords(logs, previousLogs) : []
  const proposals = groups.flatMap(({ exerciseId, logs: exLogs }) => {
    const ex = exercisesById[exerciseId]
    if (!ex || ex.mode !== 'weighted') return []
    return [
      {
        ex,
        max: suggestMaxUpdate(ex.maxWeightKg, exLogs, ex.loadIncrementKg),
        increment: suggestIncrement(exLogs, ex.loadIncrementKg),
      },
    ]
  })
  const editLog = editing ? logs.find((l) => l.id === editing) : undefined

  const saveNote = () => {
    if (note !== null && note !== session.note) void updateSession(session.id, { note })
  }
  const finish = async () => {
    setFinishing(true)
    const changes: Partial<RowData<Session>> = { note: noteValue }
    const fin = session.player?.finishedAtMs
    if (fin) changes.endedAt = new Date(fin).toISOString()
    await finishSession(session.id, changes)
    navigate('/')
  }

  return (
    <div className="min-h-dvh bg-bg pb-[env(safe-area-inset-bottom)]">
      <Page title="Summary" subtitle={`${session.workoutName} · ${formatDateShort(toDateKey(session.startedAt))}`} back={active ? `/play/${session.id}` : '/'}>
        <div className="flex flex-col gap-5">
          <section className="grid grid-cols-3 gap-3 text-center" aria-label="Totals">
            <Stat label="Total" value={formatDuration(totalSec)} testId="total-duration" />
            <Stat label="Work" value={formatDuration(workSec)} testId="work-time" />
            <Stat label="Rest" value={formatDuration(restSec)} testId="rest-time" />
          </section>
          <p className="-mt-2 text-center text-sm text-muted">
            {formatDurationHuman(totalSec)} · {counted.length} set{counted.length === 1 ? '' : 's'} done
            {logs.length > counted.length ? ` · ${logs.length - counted.length} skipped` : ''}
          </p>

          {newRecords.length > 0 && (
            <section className="flex flex-col gap-2" aria-label="New records">
              <h2 className="text-lg font-bold">New records</h2>
              {newRecords.map((r) => (
                <Card key={`${r.exerciseId}:${r.record.key}`}>
                  <div className="flex items-center gap-3">
                    <Trophy size={28} className="shrink-0 text-ok" />
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {exercisesById[r.exerciseId]?.name ?? 'Exercise'} · {r.record.label}
                      </p>
                      <p className="text-ok">
                        {recordValue(r.record)} <span className="text-muted">(was {recordValue(r.previous)})</span>
                      </p>
                    </div>
                  </div>
                </Card>
              ))}
            </section>
          )}

          {proposals.some((p) => p.max || p.increment || applied[p.ex.id]) && (
            <section className="flex flex-col gap-2" aria-label="Proposals">
              <h2 className="text-lg font-bold">Proposals</h2>
              {proposals.map(({ ex, max, increment }) => (
                <Card key={ex.id}>
                  <div className="flex flex-col gap-3">
                    <p className="flex items-center gap-2 font-semibold">
                      <TrendingUp size={20} className="text-accent" /> {ex.name}
                    </p>
                    {applied[ex.id] !== undefined ? (
                      <p className="text-ok">Max updated to {formatWeight(applied[ex.id])}.</p>
                    ) : (
                      max && (
                        <div className="flex items-center gap-3">
                          <p className="min-w-0 flex-1">
                            New max <span className="font-bold">{formatWeight(max.proposedMaxKg)}</span>
                            <span className="text-muted">
                              {' '}
                              (est. from {max.reps} × {formatWeight(max.weightKg)}; now {max.currentMaxKg != null ? formatWeight(max.currentMaxKg) : 'not set'})
                            </span>
                          </p>
                          <Button
                            onClick={() => {
                              void updateExercise(ex.id, { maxWeightKg: max.proposedMaxKg })
                              setApplied((a) => ({ ...a, [ex.id]: max.proposedMaxKg }))
                            }}
                          >
                            Apply
                          </Button>
                        </div>
                      )
                    )}
                    {increment && (
                      <p className="text-muted">
                        Every working set hit its reps: add <span className="font-semibold text-fg">+{formatWeight(increment)}</span> next time.
                      </p>
                    )}
                  </div>
                </Card>
              ))}
            </section>
          )}

          <section className="flex flex-col gap-3" aria-label="Results">
            <h2 className="text-lg font-bold">Results</h2>
            {groups.length === 0 && <p className="text-muted">No sets logged.</p>}
            {groups.map(({ exerciseId, logs: exLogs }) => {
              let w = 0
              return (
                <Card key={exerciseId}>
                  <h3 className="mb-1 text-lg font-semibold">{exercisesById[exerciseId]?.name ?? 'Unknown exercise'}</h3>
                  <ul className="flex flex-col divide-y divide-line">
                    {exLogs.map((log) => {
                      if (log.setType === 'work') w++
                      return (
                        <li key={log.id}>
                          <button type="button" onClick={() => setEditing(log.id)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left" aria-label={`Edit ${setLabel(log, w)}`}>
                            <span className="w-24 shrink-0 text-sm text-muted">{setLabel(log, w)}</span>
                            <span className={log.skipped ? 'flex-1 text-muted line-through' : 'flex-1 font-semibold'}>{log.skipped ? 'Skipped' : formatResult(log.mode, log.actual)}</span>
                            {log.restSec != null && <span className="text-sm tabular-nums text-muted">rest {formatDuration(log.restSec)}</span>}
                            <Pencil size={16} className="shrink-0 text-muted" />
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </Card>
              )
            })}
          </section>

          <TextArea label="Session note" value={noteValue} rows={3} placeholder="How did it go?" onChange={(e) => setNote(e.target.value)} onBlur={saveNote} />

          {active ? (
            <div className="flex flex-col gap-3">
              <Button size="xl" block onClick={() => void finish()} disabled={finishing}>
                Finish
              </Button>
              {!finishedPlaying && (
                <LinkButton to={`/play/${session.id}`} variant="secondary" size="lg" block>
                  Back to workout
                </LinkButton>
              )}
            </div>
          ) : (
            <LinkButton to="/" size="lg" block>
              Done
            </LinkButton>
          )}
        </div>
      </Page>

      <Sheet
        open={Boolean(editLog)}
        onClose={() => setEditing(null)}
        title={editLog ? `${exercisesById[editLog.exerciseId]?.name ?? 'Set'} — result` : ''}
        footer={
          <Button block size="lg" onClick={() => setEditing(null)}>
            Done
          </Button>
        }
      >
        {editLog && <ResultForm log={editLog} exercise={exercisesById[editLog.exerciseId]} />}
      </Sheet>
    </div>
  )
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-2 py-3">
      <div className="text-2xl font-bold tabular-nums" data-testid={testId}>
        {value}
      </div>
      <div className="text-sm text-muted">{label}</div>
    </div>
  )
}
