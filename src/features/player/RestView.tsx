import type { Exercise, PlayerState, SetLog, Step } from '@/domain'
import { Button, Card } from '@/ui'
import { BigTimer } from './BigTimer'
import { formatTarget, setPosition, setTypeLabel } from './format'
import { effectiveTarget, stepRemainingSec } from './machine'
import { TargetAdjust } from './parts'
import { ResultForm } from './ResultForm'

export interface RestViewProps {
  step: Step
  next?: Step
  state: PlayerState
  now: number
  log?: SetLog // the set just finished
  exercisesById: Record<string, Exercise>
  onAdjustRest: (deltaSec: number) => void
  onAdjustNext: (values: { weightKg?: number; reps?: number }) => void
}

/** Rest countdown (red overrun), ±15 s, next-set preview, result form of the set just done. */
export function RestView({ step, next, state, now, log, exercisesById, onAdjustRest, onAdjustNext }: RestViewProps) {
  const remaining = stepRemainingSec(state, step, now) ?? 0
  const paused = state.pausedAtMs != null
  const overrun = !step.auto && remaining <= 0
  const nextEx = next ? exercisesById[next.exerciseId] : undefined
  const nextTarget = next ? effectiveTarget(state, next) : undefined
  const doneEx = exercisesById[step.exerciseId]

  return (
    <div className="flex flex-col gap-4 px-4 py-4" data-testid="rest-view">
      <section className="flex flex-col items-center gap-2 text-center">
        <p className="text-3xl font-bold text-rest">{step.label}</p>
        {step.intensity && <p className="text-2xl font-semibold">{step.intensity}</p>}
        <div className="py-1">
          {overrun ? (
            <BigTimer seconds={Math.floor(-remaining)} prefix="+" tone={paused ? 'paused' : 'overrun'} label="Rest overrun" />
          ) : (
            <BigTimer seconds={Math.ceil(remaining)} tone={paused ? 'paused' : 'rest'} label="Rest remaining" />
          )}
        </div>
        <p className={overrun ? 'font-semibold text-danger' : 'text-sm text-muted'}>
          {overrun ? 'Rest is over — go!' : step.auto ? 'Next set starts automatically' : 'Rest'}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={() => onAdjustRest(-15)}>
          −15 s
        </Button>
        <Button variant="secondary" size="lg" onClick={() => onAdjustRest(15)}>
          +15 s
        </Button>
      </div>

      <Card>
        <div className="flex flex-col gap-2">
        {next && next.kind === 'work' && nextTarget ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">Next</p>
            <p className="text-2xl font-bold" data-testid="next-name">
              {next.label}
              {setTypeLabel(next.setType) && <span className="ml-2 text-base font-semibold text-warn">{setTypeLabel(next.setType)}</span>}
            </p>
            <p className="text-lg text-muted">
              {setPosition(next)} · <span className="font-semibold text-fg">{formatTarget(next.mode, nextTarget, nextEx?.perSide)}</span>
              {next.intensity ? ` · ${next.intensity}` : ''}
            </p>
            {next.mode === 'weighted' && <TargetAdjust target={nextTarget} exercise={nextEx} onChange={onAdjustNext} />}
          </>
        ) : (
          <p className="text-lg text-muted">Last rest — the workout ends after it.</p>
        )}
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-3">
        <p className="text-lg font-semibold">
          Result · {doneEx?.name ?? 'Set'} — set {step.setNumber}
          {step.rounds > 1 ? `, round ${step.round}` : ''}
        </p>
        <div data-testid="result-form">{log ? <ResultForm log={log} exercise={doneEx} /> : <p className="text-muted">Saving…</p>}</div>
        </div>
      </Card>
    </div>
  )
}
