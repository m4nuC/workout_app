import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight, Pencil, Trophy } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { getExercise, getSession, updateExercise, useMedia, useSetLogsForExercise } from '@/db'
import { formatDateShort, formatWeight } from '@/domain/format'
import { recordsFor, suggestMaxUpdate, type PersonalRecord } from '@/domain/records'
import type { Exercise, Session } from '@/domain/types'
import { Button, Chip, EmptyState, LinkButton, NumberStepper, Page } from '@/ui'
import { formatMetric, formatSetValues, groupLogsBySession, modeLabel } from './logic'
import { MediaGallery } from './MediaGallery'
import { ProgressChart } from './ProgressChart'
import { VideoLink } from './VideoLink'

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

const KIND_ORDER = ['heaviestWeight', 'best1RM', 'mostReps', 'longestHold', 'hardestGrade', 'bestTimeForDistance', 'longestDistanceForDuration', 'mostRepsAtWeight']

/** Records in a stable, useful order: headline ones first, then per weight/distance (largest first). */
function sortRecords(records: PersonalRecord[]): PersonalRecord[] {
  const param = (r: PersonalRecord) => Number(r.key.split(':')[1] ?? 0)
  return [...records].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || param(b) - param(a))
}

function MaxWeightCard({ exercise, suggestion }: { exercise: Exercise; suggestion: ReturnType<typeof suggestMaxUpdate> }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <NumberStepper
        label="Max weight (1RM)"
        unit="kg"
        value={exercise.maxWeightKg}
        step={exercise.loadIncrementKg || 2.5}
        min={0}
        onChange={(n) => void updateExercise(exercise.id, { maxWeightKg: n })}
      />
      <p className="text-sm text-muted">Load increment {formatWeight(exercise.loadIncrementKg)}. Workouts compute set weights from this max.</p>
      {suggestion && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2 p-3">
          <p className="text-sm">
            Your logs suggest <strong>{formatWeight(suggestion.proposedMaxKg)}</strong>
            <span className="text-muted">
              {' '}
              (from {formatWeight(suggestion.weightKg)} × {suggestion.reps})
            </span>
          </p>
          <Button variant="secondary" onClick={() => void updateExercise(exercise.id, { maxWeightKg: suggestion.proposedMaxKg })}>
            Use {formatWeight(suggestion.proposedMaxKg)}
          </Button>
        </div>
      )}
    </div>
  )
}

export default function ExercisePage() {
  const { exerciseId = '' } = useParams()
  const exercise = useLiveQuery(async () => (await getExercise(exerciseId)) ?? null, [exerciseId])
  const media = useMedia(exerciseId)
  const allLogs = useSetLogsForExercise(exerciseId)
  const [historyShown, setHistoryShown] = useState(8)
  const [allRecords, setAllRecords] = useState(false)

  const logs = useMemo(() => allLogs ?? [], [allLogs])
  const modeLogs = useMemo(() => (exercise ? logs.filter((l) => l.mode === exercise.mode) : []), [logs, exercise])
  const records = useMemo(() => (exercise ? sortRecords(recordsFor(exercise.mode, modeLogs)) : []), [exercise, modeLogs])
  const history = useMemo(() => groupLogsBySession(logs), [logs])
  const sessionIds = history.map((g) => g.sessionId).join(',')
  const sessions = useLiveQuery(
    async () => {
      const ids = sessionIds ? sessionIds.split(',') : []
      const rows = await Promise.all(ids.map((id) => getSession(id)))
      return new Map(rows.filter((s): s is Session => !!s).map((s) => [s.id, s]))
    },
    [sessionIds],
    new Map<string, Session>(),
  )

  if (exercise === null)
    return (
      <Page title="Exercise not found" back="/library">
        <EmptyState title="This exercise does not exist" message="It may have been deleted." action={<LinkButton to="/library">Back to library</LinkButton>} />
      </Page>
    )
  if (exercise === undefined) return <Page title="Exercise" back="/library" />

  const suggestion = exercise.mode === 'weighted' ? suggestMaxUpdate(exercise.maxWeightKg, modeLogs, exercise.loadIncrementKg || 2.5) : null
  const shownRecords = allRecords ? records : records.slice(0, 5)
  const mediaItems = (media ?? []).map((m) => ({ id: m.id, kind: m.kind }))

  return (
    <Page
      title={exercise.name}
      subtitle={`${exercise.category} · ${modeLabel(exercise.mode)}${exercise.mode === 'hold' && exercise.perSide ? ' · per side' : ''}`}
      back="/library"
      actions={<LinkButton to={`/library/${exercise.id}/edit`} variant="secondary" icon={<Pencil size={18} />} aria-label="Edit exercise">Edit</LinkButton>}
    >
      <div className="flex flex-col gap-6">
        {(mediaItems.length > 0 || exercise.videoUrl || exercise.description || exercise.tags.length > 0) && (
          <div className="flex flex-col gap-3">
            <MediaGallery items={mediaItems} />
            <VideoLink url={exercise.videoUrl} title={exercise.name} />
            {exercise.description && <p className="whitespace-pre-line leading-relaxed">{exercise.description}</p>}
            {exercise.tags.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {exercise.tags.map((t) => (
                  <Link key={t} to={`/library?tag=${encodeURIComponent(t)}`}>
                    <Chip className="min-h-8 text-xs">{t}</Chip>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {exercise.mode === 'weighted' && <MaxWeightCard exercise={exercise} suggestion={suggestion} />}

        <Section title="Personal records">
          {records.length === 0 ? (
            <p className="text-muted">No records yet. They appear after your first logged session.</p>
          ) : (
            <>
              <ul className="grid gap-2 sm:grid-cols-2">
                {shownRecords.map((r) => (
                  <li key={r.key}>
                    <Link to={`/sessions/${r.sessionId}`} className="flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-2 hover:border-muted/60">
                      <Trophy size={20} className="shrink-0 text-ok" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-muted">{r.label}</p>
                        <p className="text-lg font-semibold tabular-nums">{r.unit === 'grade' ? r.display : formatMetric(r.value, r.unit)}</p>
                      </div>
                      <span className="shrink-0 text-sm text-muted">{formatDateShort(r.date)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {records.length > 5 && (
                <button type="button" className="min-h-11 self-start font-semibold text-accent" onClick={() => setAllRecords(!allRecords)}>
                  {allRecords ? 'Show fewer' : `Show all ${records.length} records`}
                </button>
              )}
            </>
          )}
        </Section>

        <Section title="Progress">
          {modeLogs.length === 0 ? <p className="text-muted">Log this exercise in a workout to see your progress.</p> : <ProgressChart mode={exercise.mode} logs={modeLogs} />}
        </Section>

        <Section title="History" aside={history.length > 0 ? <span className="text-sm text-muted">{history.length} {history.length === 1 ? 'session' : 'sessions'}</span> : undefined}>
          {history.length === 0 ? (
            <p className="text-muted">Not done yet.</p>
          ) : (
            <>
              <ol className="flex flex-col gap-3" aria-label="Past performances">
                {history.slice(0, historyShown).map((g) => {
                  const session = sessions.get(g.sessionId)
                  let workIndex = 0
                  return (
                    <li key={g.sessionId} className="overflow-hidden rounded-2xl border border-line bg-surface">
                      <Link to={`/sessions/${g.sessionId}`} className="flex min-h-12 items-center gap-2 border-b border-line px-4 py-2 hover:bg-surface-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{formatDateShort(g.date)}</p>
                          <p className="truncate text-sm text-muted">{session?.workoutName ?? 'Session'}</p>
                        </div>
                        <ChevronRight size={20} className="shrink-0 text-muted" aria-hidden />
                      </Link>
                      <ul className="divide-y divide-line/60 px-4">
                        {g.logs.map((l) => {
                          const label = l.setType === 'warmup' ? 'Warm-up' : l.setType === 'cooldown' ? 'Cool-down' : `Set ${++workIndex}`
                          return (
                            <li key={l.id} className="flex items-baseline gap-3 py-2 text-sm">
                              <span className="w-20 shrink-0 text-muted">{label}</span>
                              <span className={l.skipped ? 'text-muted line-through' : 'font-medium tabular-nums'}>
                                {l.skipped ? 'Skipped' : formatSetValues(l.mode, l.actual)}
                              </span>
                              {l.note && <span className="min-w-0 truncate text-muted">“{l.note}”</span>}
                            </li>
                          )
                        })}
                      </ul>
                    </li>
                  )
                })}
              </ol>
              {history.length > historyShown && (
                <Button variant="secondary" block onClick={() => setHistoryShown((n) => n + 10)}>
                  Show older sessions
                </Button>
              )}
            </>
          )}
        </Section>
      </div>
    </Page>
  )
}
