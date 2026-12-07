import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { useExercisesById } from '@/db'
import { formatDateShort, formatDurationHuman, toDateKey } from '@/domain/format'
import type { Exercise, Session } from '@/domain/types'
import { format } from 'date-fns'
import { sessionCategories, sessionDurationSec } from './historyLogic'

const STATUS: Record<Session['status'], { label: string; cls: string }> = {
  done: { label: 'Done', cls: 'text-ok' },
  active: { label: 'In progress', cls: 'text-rest' },
  abandoned: { label: 'Abandoned', cls: 'text-warn' },
}

/** One session as a tappable row → /sessions/:id. */
export function SessionRow({ session, exercisesById }: { session: Session; exercisesById?: Record<string, Exercise | undefined> }) {
  const duration = sessionDurationSec(session)
  const categories = exercisesById ? sessionCategories(session.items, exercisesById) : []
  const day = toDateKey(session.startedAt)
  return (
    <Link
      to={`/sessions/${session.id}`}
      className="flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 transition hover:border-muted/60 active:bg-surface-2"
      data-testid="session-row"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{session.workoutName}</p>
        <p className="truncate text-sm text-muted">
          {formatDateShort(day)} · {format(new Date(session.startedAt), 'HH:mm')}
          {duration !== null && ` · ${formatDurationHuman(duration)}`}
          {categories.length > 0 && ` · ${categories.join(', ')}`}
        </p>
      </div>
      <span className={clsx('shrink-0 text-xs font-semibold', STATUS[session.status].cls)}>{STATUS[session.status].label}</span>
      <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
    </Link>
  )
}

/** Sessions (already sorted newest first), optionally grouped under month headings. */
export function SessionList({ sessions, groupByMonth = false }: { sessions: Session[]; groupByMonth?: boolean }) {
  const exercisesById = useExercisesById()
  if (!groupByMonth) {
    return (
      <div className="flex flex-col gap-2">
        {sessions.map((s) => (
          <SessionRow key={s.id} session={s} exercisesById={exercisesById} />
        ))}
      </div>
    )
  }
  const months: { label: string; sessions: Session[] }[] = []
  for (const s of sessions) {
    const label = format(new Date(s.startedAt), 'MMMM yyyy')
    const last = months[months.length - 1]
    if (last?.label === label) last.sessions.push(s)
    else months.push({ label, sessions: [s] })
  }
  return (
    <div className="flex flex-col gap-5">
      {months.map((m) => (
        <section key={m.label} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">
            {m.label} <span className="font-normal normal-case">· {m.sessions.length} {m.sessions.length === 1 ? 'session' : 'sessions'}</span>
          </h3>
          {m.sessions.map((s) => (
            <SessionRow key={s.id} session={s} exercisesById={exercisesById} />
          ))}
        </section>
      ))}
    </div>
  )
}
