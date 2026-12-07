import { useLastPerformance } from '@/db'
import { formatDateShort, toDateKey, type Exercise, type SetValues, type Step } from '@/domain'
import { NumberStepper } from '@/ui'
import { formatResult } from './format'

/** "Last time (Mon 30 Nov): 5 × 100 kg, 5 × 100 kg, …" */
export function LastTime({ step, sessionId }: { step: Step; sessionId: string }) {
  const last = useLastPerformance(step.exerciseId, sessionId)
  if (last === undefined) return null
  if (last === null) return <p className="text-base text-muted">First time doing this exercise</p>
  const done = last.logs.filter((l) => !l.skipped)
  const shown = done.slice(0, 6).map((l) => formatResult(l.mode, l.actual))
  return (
    <p className="text-base text-muted" data-testid="last-time">
      <span className="font-semibold text-fg">Last time</span> ({formatDateShort(toDateKey(last.session.startedAt))}): {shown.join(', ')}
      {done.length > shown.length ? ', …' : ''}
    </p>
  )
}

/** Live weight / reps of a weighted set before doing it. */
export function TargetAdjust({ target, exercise, onChange }: { target: SetValues; exercise?: Exercise; onChange: (values: SetValues) => void }) {
  return (
    <div className="w-full @container">
      <div className="grid grid-cols-1 gap-3 text-left @sm:grid-cols-2">
      <NumberStepper label="Weight (kg)" value={target.weightKg ?? null} min={0} step={exercise?.loadIncrementKg || 2.5} onChange={(weightKg) => onChange({ weightKg })} />
      <NumberStepper label="Reps" value={target.reps ?? null} min={0} onChange={(reps) => onChange({ reps })} />
      </div>
    </div>
  )
}
