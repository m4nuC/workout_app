import { ArrowRightLeft, CalendarClock, Play, Plus, SkipForward, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button, Input, LinkButton, Sheet, WorkoutPicker } from '@/ui'
import { addDaysToKey, formatDateLong, formatDateShort } from '@/domain/format'
import type { Occurrence, Workout } from '@/domain/types'
import { SessionRow } from '../history/SessionList'
import { addOneOff, moveOccurrence, replaceOccurrence, skipOccurrence, undoOverride } from './planActions'
import type { DayInfo, PlannedEntry, SkippedOccurrence } from './planLogic'
import { StatusBadge } from './StatusBadge'
import { workoutName } from './usePlanner'
import { useStart } from './useStart'

export interface DaySheetProps {
  date: string | null
  today: string
  info: DayInfo | undefined
  skipped: SkippedOccurrence[]
  workouts: Record<string, Workout> | undefined
  onClose: () => void
}

type Picker = { kind: 'replace'; occ: Occurrence } | { kind: 'add' } | null

/** Tap a calendar day: its plan with override actions, and its sessions. */
export function DaySheet({ date, today, info, skipped, workouts, onClose }: DaySheetProps) {
  const [picker, setPicker] = useState<Picker>(null)
  const [moving, setMoving] = useState<Occurrence | null>(null)
  const [moveTo, setMoveTo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { start, busy, error: startError } = useStart()

  useEffect(() => {
    setMoving(null)
    setPicker(null)
    setError(null)
  }, [date])

  if (!date) return null

  const run = async (fn: () => Promise<void>) => {
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }

  const name = (id: string | null) => workoutName(workouts, id)
  const planned = info?.planned ?? []
  const sessions = info?.sessions ?? []

  if (moving) {
    return (
      <Sheet
        open
        onClose={() => setMoving(null)}
        title="Move workout"
        footer={
          <>
            <Button variant="secondary" block onClick={() => setMoving(null)}>
              Cancel
            </Button>
            <Button
              block
              disabled={!moveTo || moveTo === moving.date}
              onClick={() =>
                run(async () => {
                  await moveOccurrence(moving, moveTo)
                  setMoving(null)
                })
              }
            >
              Move
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p>
            Move <strong>{name(moving.workoutId)}</strong> from {formatDateShort(moving.date)} to:
          </p>
          <Input type="date" label="New date" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} />
          {error && <p className="text-danger">{error}</p>}
        </div>
      </Sheet>
    )
  }

  return (
    <>
      <Sheet
        open={!picker}
        onClose={onClose}
        title={formatDateLong(date) + (date === today ? ' · Today' : '')}
        footer={
          <Button variant="secondary" block icon={<Plus size={20} />} onClick={() => setPicker({ kind: 'add' })}>
            Add workout
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <section aria-label="Planned" className="flex flex-col gap-3">
            {planned.length === 0 && skipped.length === 0 && <p className="text-muted">Nothing planned.</p>}
            {planned.map((entry, i) => (
              <PlannedCard
                key={`${entry.occurrence.ruleId ?? entry.occurrence.overrideId}-${i}`}
                entry={entry}
                today={today}
                name={name(entry.occurrence.workoutId)}
                busy={busy}
                onStart={() => start({ workoutId: entry.occurrence.workoutId, plannedDate: entry.occurrence.date })}
                onSkip={() => run(() => skipOccurrence(entry.occurrence))}
                onReplace={() => setPicker({ kind: 'replace', occ: entry.occurrence })}
                onMove={() => {
                  setMoveTo(addDaysToKey(entry.occurrence.date, 1))
                  setMoving(entry.occurrence)
                }}
                onUndoReplace={() => entry.occurrence.overrideId && run(() => undoOverride(entry.occurrence.overrideId!))}
                startable={workouts ? !!workouts[entry.occurrence.workoutId] : true}
              />
            ))}
            {skipped.map((s) => (
              <div key={`${s.overrideId}-${s.ruleId}`} className="flex items-center gap-3 rounded-2xl border border-dashed border-line p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-muted line-through">{name(s.workoutId)}</p>
                  <StatusBadge status="skipped" className="mt-1" />
                </div>
                <Button variant="ghost" icon={<Undo2 size={18} />} onClick={() => run(() => undoOverride(s.overrideId))}>
                  Undo skip
                </Button>
              </div>
            ))}
            {(error || startError) && <p className="text-danger">{error || startError}</p>}
          </section>

          {sessions.length > 0 && (
            <section aria-label="Sessions" className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Sessions</h3>
              {sessions.map((s) => (
                <SessionRow key={s.id} session={s} />
              ))}
            </section>
          )}
        </div>
      </Sheet>
      <WorkoutPicker
        open={!!picker}
        title={picker?.kind === 'replace' ? 'Replace with…' : 'Add a workout'}
        onClose={() => setPicker(null)}
        onPick={(w) => {
          const p = picker
          if (!p) return
          void run(() => (p.kind === 'replace' ? replaceOccurrence(p.occ, w.id) : addOneOff(date, w.id)))
        }}
      />
    </>
  )
}

interface PlannedCardProps {
  entry: PlannedEntry
  today: string
  name: string
  busy: boolean
  startable: boolean
  onStart: () => void
  onSkip: () => void
  onReplace: () => void
  onMove: () => void
  onUndoReplace: () => void
}

function PlannedCard({ entry, today, name, busy, startable, onStart, onSkip, onReplace, onMove, onUndoReplace }: PlannedCardProps) {
  const { occurrence: occ, status, session } = entry
  const oneOff = occ.ruleId === null
  const replaced = occ.ruleId !== null && occ.overrideId !== null
  const open = status === 'planned' || status === 'missed'
  return (
    <div className="rounded-2xl border border-line bg-surface-2/40 p-3" data-testid="planned-entry">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{name}</p>
          <p className="text-sm text-muted">{oneOff ? 'One-off' : replaced ? 'Replaced for this day' : 'Recurring'}</p>
        </div>
        <StatusBadge status={status} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {open && occ.date === today && (
          <Button icon={<Play size={18} />} onClick={onStart} disabled={busy || !startable}>
            Start
          </Button>
        )}
        {session && status === 'active' && (
          <LinkButton to={`/play/${session.id}`} icon={<Play size={18} />}>
            Resume
          </LinkButton>
        )}
        {session && (
          <LinkButton variant="secondary" to={`/sessions/${session.id}`}>
            View session
          </LinkButton>
        )}
        {open && (
          <>
            <Button variant="secondary" icon={<SkipForward size={18} />} onClick={onSkip}>
              {oneOff ? 'Remove' : 'Skip'}
            </Button>
            <Button variant="secondary" icon={<ArrowRightLeft size={18} />} onClick={onReplace}>
              Replace
            </Button>
            <Button variant="secondary" icon={<CalendarClock size={18} />} onClick={onMove}>
              Move
            </Button>
          </>
        )}
        {replaced && open && (
          <Button variant="ghost" icon={<Undo2 size={18} />} onClick={onUndoReplace}>
            Undo replace
          </Button>
        )}
      </div>
      {!startable && open && occ.date === today && (
        <p className="mt-2 text-sm text-muted">
          This workout no longer exists. <Link className="underline" to="/workouts">Workouts</Link>
        </p>
      )}
    </div>
  )
}
