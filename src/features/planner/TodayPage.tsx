import { CalendarDays, CalendarRange, CheckCircle2, Dumbbell, Play, Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useActiveSession, useExercisesById, useSessions } from '@/db'
import { addDaysToKey, formatDateLong, formatDateShort, formatDurationHuman, todayKey } from '@/domain/format'
import { estimateDurationSec } from '@/domain/timeline'
import { Button, Card, LinkButton, Page, WorkoutPicker } from '@/ui'
import { SessionList } from '../history/SessionList'
import type { PlannedEntry } from './planLogic'
import { StatusBadge } from './StatusBadge'
import { datesBetween, usePlanRange, useWorkoutsById, workoutName } from './usePlanner'
import { useStart } from './useStart'

/** `/` — today's plan, resume banner, the next 7 days, quick start, recent sessions. */
export default function TodayPage() {
  const today = todayKey()
  const until = addDaysToKey(today, 7)
  const plan = usePlanRange(today, until, today)
  const workouts = useWorkoutsById()
  const exercisesById = useExercisesById()
  const active = useActiveSession()
  const sessions = useSessions()
  const { start, busy, error } = useStart()
  const [picking, setPicking] = useState(false)

  const todays = plan?.days[today]?.planned ?? []
  const upcoming = datesBetween(addDaysToKey(today, 1), until).flatMap((d) => plan?.days[d]?.planned ?? [])
  const recent = (sessions ?? []).filter((s) => s.status !== 'active').slice(0, 5)

  const estimate = (workoutId: string) => {
    const w = workouts?.[workoutId]
    if (!w || !exercisesById || w.items.length === 0) return null
    return formatDurationHuman(estimateDurationSec(w.items, exercisesById))
  }

  return (
    <Page
      title="Today"
      subtitle={formatDateLong(today)}
      actions={
        <LinkButton to="/schedule" variant="ghost" icon={<CalendarRange size={20} />}>
          Schedule
        </LinkButton>
      }
    >
      <div className="flex flex-col gap-6">
        {active && (
          <Link
            to={`/play/${active.id}`}
            className="flex min-h-16 items-center gap-3 rounded-2xl bg-rest px-4 py-3 font-semibold text-black"
            aria-label={`Resume ${active.workoutName}`}
          >
            <RotateCcw size={24} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium opacity-80">Session in progress</span>
              <span className="block truncate text-lg">{active.workoutName}</span>
            </span>
            <span className="rounded-xl bg-black/15 px-3 py-2">Resume</span>
          </Link>
        )}

        <section aria-labelledby="today-plan" className="flex flex-col gap-3">
          <h2 id="today-plan" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Planned today
          </h2>
          {plan && todays.length === 0 && (
            <Card>
              <p className="font-semibold">Nothing planned today.</p>
              <p className="text-sm text-muted">Rest day — or start any workout below.</p>
            </Card>
          )}
          {todays.map((entry, i) => (
            <TodayCard
              key={i}
              entry={entry}
              name={workoutName(workouts, entry.occurrence.workoutId)}
              estimate={estimate(entry.occurrence.workoutId)}
              exists={workouts ? !!workouts[entry.occurrence.workoutId] : true}
              busy={busy}
              onStart={() => start({ workoutId: entry.occurrence.workoutId, plannedDate: today })}
            />
          ))}
          {error && <p className="text-danger">{error}</p>}
        </section>

        <section aria-labelledby="next-days" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 id="next-days" className="text-sm font-semibold uppercase tracking-wide text-muted">
              Next 7 days
            </h2>
            <Link to="/calendar" className="text-sm font-semibold text-accent">
              Calendar
            </Link>
          </div>
          {plan && upcoming.length === 0 && <p className="text-muted">Nothing planned this week.</p>}
          {upcoming.length > 0 && (
            <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface" aria-label="Next 7 days">
              {upcoming.map((e, i) => (
                <li key={i}>
                  <Link
                    to={`/calendar?month=${e.occurrence.date.slice(0, 7)}&day=${e.occurrence.date}`}
                    className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2"
                  >
                    <span className="w-24 shrink-0 text-sm font-semibold text-muted">{formatDateShort(e.occurrence.date)}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{workoutName(workouts, e.occurrence.workoutId)}</span>
                    {e.status !== 'planned' && <StatusBadge status={e.status} />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="quick" className="flex flex-col gap-2">
          <h2 id="quick" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Quick start
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" size="lg" icon={<Dumbbell size={20} />} onClick={() => setPicking(true)} disabled={busy}>
              Start another workout
            </Button>
            <Button variant="secondary" size="lg" icon={<Plus size={20} />} onClick={() => start({})} disabled={busy}>
              Start empty session
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton to="/calendar" variant="ghost" icon={<CalendarDays size={18} />}>
              Calendar
            </LinkButton>
            <LinkButton to="/schedule" variant="ghost" icon={<CalendarRange size={18} />}>
              Recurring schedule
            </LinkButton>
          </div>
        </section>

        <section aria-labelledby="recent" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 id="recent" className="text-sm font-semibold uppercase tracking-wide text-muted">
              Recent sessions
            </h2>
            <Link to="/calendar?tab=sessions" className="text-sm font-semibold text-accent">
              All sessions
            </Link>
          </div>
          {sessions && recent.length === 0 ? <p className="text-muted">No sessions yet.</p> : <SessionList sessions={recent} />}
        </section>
      </div>

      <WorkoutPicker open={picking} onClose={() => setPicking(false)} title="Start a workout" onPick={(w) => start({ workoutId: w.id })} />
    </Page>
  )
}

interface TodayCardProps {
  entry: PlannedEntry
  name: string
  estimate: string | null
  exists: boolean
  busy: boolean
  onStart: () => void
}

function TodayCard({ entry, name, estimate, exists, busy, onStart }: TodayCardProps) {
  const { status, session } = entry
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4" data-testid="today-planned">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xl font-bold">{name}</p>
          <p className="text-sm text-muted">
            {entry.occurrence.ruleId ? 'Recurring' : 'One-off'}
            {estimate && ` · ~${estimate}`}
          </p>
        </div>
        {status !== 'planned' && <StatusBadge status={status} />}
      </div>
      {status === 'done' && session ? (
        <LinkButton to={`/sessions/${session.id}`} variant="secondary" size="lg" block icon={<CheckCircle2 size={22} className="text-ok" />}>
          Done — view session
        </LinkButton>
      ) : status === 'active' && session ? (
        <LinkButton to={`/play/${session.id}`} size="lg" block icon={<Play size={22} />}>
          Resume
        </LinkButton>
      ) : (
        <Button size="xl" block icon={<Play size={28} />} onClick={onStart} disabled={busy || !exists}>
          Start
        </Button>
      )}
      {!exists && <p className="text-sm text-muted">This workout was deleted.</p>}
    </div>
  )
}
