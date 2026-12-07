import { Info } from 'lucide-react'
import type { Exercise, PlayerState, Step } from '@/domain'
import { BigTimer } from './BigTimer'
import { formatTarget, setPosition, setTypeLabel } from './format'
import { effectiveTarget, stepElapsedMs, stepRemainingSec } from './machine'
import { LastTime, TargetAdjust } from './parts'

export interface WorkViewProps {
  step: Step
  state: PlayerState
  now: number
  exercise?: Exercise
  sessionId: string
  onOpenExercise: () => void
  onAdjust: (values: { weightKg?: number; reps?: number }) => void
}

/** Current set: name, set n of N, target, intensity, countdown or stopwatch, last time. */
export function WorkView({ step, state, now, exercise, sessionId, onOpenExercise, onAdjust }: WorkViewProps) {
  const target = effectiveTarget(state, step)
  const remaining = stepRemainingSec(state, step, now)
  const paused = state.pausedAtMs != null
  const typeLabel = setTypeLabel(step.setType)
  // A timed set's target is the countdown itself; don't repeat it.
  const showTarget = !(step.auto && (step.mode === 'duration' || step.mode === 'hold') && !exercise?.perSide)

  return (
    <div className="flex flex-col items-center gap-3 px-4 py-4 text-center" data-testid="work-view">
      {typeLabel && <span className="rounded-full bg-warn/15 px-3 py-1 text-sm font-bold uppercase tracking-wide text-warn">{typeLabel}</span>}
      <button type="button" onClick={onOpenExercise} className="inline-flex max-w-full items-center gap-2 text-3xl font-bold leading-tight" aria-label={`${step.label}, show description`}>
        <span className="truncate">{step.label}</span>
        <Info size={24} className="shrink-0 text-muted" />
      </button>
      <p className="text-xl text-muted">{setPosition(step)}</p>
      {showTarget && (
        <p className="text-3xl font-bold" data-testid="target">
          {formatTarget(step.mode, target, exercise?.perSide)}
        </p>
      )}
      {step.intensity && <p className="text-2xl font-semibold text-accent">{step.intensity}</p>}

      <div className="py-2">
        {remaining !== null ? (
          <BigTimer seconds={Math.ceil(remaining)} tone={paused ? 'paused' : 'work'} label="Time remaining" />
        ) : (
          <BigTimer seconds={Math.floor(stepElapsedMs(state, now) / 1000)} tone={paused ? 'paused' : 'work'} label="Set time" />
        )}
        <p className="mt-1 text-sm uppercase tracking-wide text-muted">{remaining !== null ? 'remaining' : 'elapsed'}</p>
      </div>

      {step.mode === 'weighted' && <TargetAdjust target={target} exercise={exercise} onChange={onAdjust} />}
      <LastTime step={step} sessionId={sessionId} />
    </div>
  )
}
