// Add an exercise on the fly: pick it, then set sets / target / rest
// (prefilled from the last time it was done) → a new block for the session.
import { useEffect, useRef, useState } from 'react'
import { getLastPerformance } from '@/db'
import { newBlock, newPlannedSet, roundToIncrement, type Block, type Exercise, type SetValues, type TrackingMode } from '@/domain'
import { Button, DurationInput, ExercisePicker, Input, NumberStepper, Sheet } from '@/ui'

const DEFAULT_REST: Record<TrackingMode, number> = { weighted: 120, reps: 90, distance: 120, duration: 60, hold: 30, climb: 180 }
const DEFAULT_SETS: Record<TrackingMode, number> = { weighted: 3, reps: 3, distance: 1, duration: 1, hold: 3, climb: 3 }

function defaultTarget(ex: Exercise): SetValues {
  switch (ex.mode) {
    case 'weighted':
      return { reps: 8, weightKg: ex.maxWeightKg ? roundToIncrement(ex.maxWeightKg * 0.7, ex.loadIncrementKg || 2.5) : 20 }
    case 'reps':
      return { reps: 10 }
    case 'distance':
      return { distanceM: 1000 }
    case 'duration':
      return { durationSec: 600 }
    case 'hold':
      return { durationSec: 30 }
    case 'climb':
      return { attempts: 3 }
  }
}

/** Keep only the planned fields that make sense for the mode. */
function targetFrom(mode: TrackingMode, v: SetValues): SetValues {
  const keys: Record<TrackingMode, (keyof SetValues)[]> = {
    weighted: ['reps', 'weightKg'],
    reps: ['reps'],
    distance: ['distanceM'],
    duration: ['durationSec'],
    hold: ['durationSec'],
    climb: ['grade', 'attempts'],
  }
  return Object.fromEntries(keys[mode].filter((k) => v[k] !== undefined).map((k) => [k, v[k]]))
}

function ConfigureSheet({ exercise, onCancel, onAdd }: { exercise: Exercise; onCancel: () => void; onAdd: (block: Block) => void }) {
  const mode = exercise.mode
  const [sets, setSets] = useState(DEFAULT_SETS[mode])
  const [target, setTarget] = useState<SetValues>(() => defaultTarget(exercise))
  const [rest, setRest] = useState<number | null>(DEFAULT_REST[mode])

  // Prefill from the last time (first non-skipped set).
  useEffect(() => {
    let cancelled = false
    void getLastPerformance(exercise.id).then((last) => {
      const log = last?.logs.find((l) => !l.skipped && l.setType !== 'warmup')
      if (cancelled || !last || !log) return
      const t = targetFrom(mode, { ...log.planned, ...log.actual })
      if (Object.keys(t).length) setTarget((cur) => ({ ...cur, ...t }))
      const count = last.logs.filter((l) => l.setType !== 'warmup').length
      if (count > 0) setSets(Math.min(count, 10))
      if (log.restSec != null && log.restSec > 0) setRest(Math.round(log.restSec / 15) * 15)
    })
    return () => {
      cancelled = true
    }
  }, [exercise.id, mode])

  const patch = (p: SetValues) => setTarget((cur) => ({ ...cur, ...p }))
  const add = () => {
    const values = targetFrom(mode, target)
    const r = rest ?? 0
    onAdd(
      newBlock(exercise.id, {
        sets: Array.from({ length: sets }, () => newPlannedSet('work', values)),
        restBetweenSetsSec: r,
        restAfterSec: r,
      }),
    )
  }

  return (
    <Sheet
      open
      onClose={onCancel}
      title={`Add ${exercise.name}`}
      footer={
        <>
          <Button variant="secondary" block size="lg" onClick={onCancel}>
            Cancel
          </Button>
          <Button block size="lg" onClick={add}>
            Add
          </Button>
        </>
      }
    >
      <div className="@container">
      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
        <NumberStepper label="Sets" value={sets} min={1} max={20} onChange={setSets} />
        <DurationInput label="Rest between sets" value={rest} onChange={setRest} />
        {mode === 'weighted' && (
          <>
            <NumberStepper label="Reps" value={target.reps ?? null} min={1} onChange={(reps) => patch({ reps })} />
            <NumberStepper label="Weight (kg)" value={target.weightKg ?? null} min={0} step={exercise.loadIncrementKg || 2.5} onChange={(weightKg) => patch({ weightKg })} />
          </>
        )}
        {mode === 'reps' && <NumberStepper label="Reps" value={target.reps ?? null} min={1} onChange={(reps) => patch({ reps })} />}
        {mode === 'distance' && <NumberStepper label="Distance (m)" value={target.distanceM ?? null} min={0} step={100} onChange={(distanceM) => patch({ distanceM })} />}
        {(mode === 'duration' || mode === 'hold') && (
          <DurationInput label={mode === 'hold' ? 'Hold' : 'Duration'} value={target.durationSec ?? null} onChange={(s) => patch({ durationSec: s ?? undefined })} />
        )}
        {mode === 'climb' && (
          <>
            <Input label="Grade" value={target.grade ?? ''} onChange={(e) => patch({ grade: e.target.value || undefined })} />
            <NumberStepper label="Attempts" value={target.attempts ?? null} min={1} onChange={(attempts) => patch({ attempts })} />
          </>
        )}
      </div>
      </div>
    </Sheet>
  )
}

/** ExercisePicker → configure sheet → onAdd(block). */
export function AddExercise({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (block: Block) => void }) {
  const [picked, setPicked] = useState<Exercise | null>(null)
  const pickedRef = useRef<Exercise | null>(null)
  useEffect(() => {
    if (!open) {
      pickedRef.current = null
      setPicked(null)
    }
  }, [open])

  return (
    <>
      <ExercisePicker
        open={open && !picked}
        title="Add exercise"
        onPick={(e) => {
          pickedRef.current = e
          setPicked(e)
        }}
        onClose={() => {
          if (!pickedRef.current) onClose()
        }}
      />
      {open && picked && (
        <ConfigureSheet
          key={picked.id}
          exercise={picked}
          onCancel={onClose}
          onAdd={(block) => {
            onAdd(block)
            onClose()
          }}
        />
      )}
    </>
  )
}
