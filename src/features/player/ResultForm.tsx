// Result of one set, per tracking mode, prefilled from the plan (SPEC §2, §6).
// Every change is written straight to the SetLog (read-modify-write in a
// transaction so quick successive edits never overwrite each other).
import { db, getSetLog, updateSetLog } from '@/db'
import type { Exercise, SetLog, SetValues } from '@/domain'
import { Button, DurationInput, Input, NumberStepper, Select, Switch } from '@/ui'

export async function patchActual(logId: string, patch: Partial<SetValues>): Promise<void> {
  await db.transaction('rw', db.setLogs, async () => {
    const cur = await getSetLog(logId)
    if (!cur) return
    const actual: SetValues = { ...cur.actual, ...patch }
    for (const k of Object.keys(actual) as (keyof SetValues)[]) if (actual[k] === undefined) delete actual[k]
    await updateSetLog(logId, { actual })
  })
}

export async function markDone(log: SetLog): Promise<void> {
  await updateSetLog(log.id, { skipped: false, actual: { ...log.planned, ...log.actual } })
}

const RPE_OPTIONS = [{ value: '', label: '—' }, ...Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))]

/** Steppers need ~180 px each: one column in phone cards, two where there is room. */
export function ResultForm(props: { log: SetLog; exercise?: Exercise }) {
  return (
    <div className="@container">
      <ResultFields {...props} />
    </div>
  )
}

function ResultFields({ log, exercise }: { log: SetLog; exercise?: Exercise }) {
  const a = log.actual
  const set = (patch: Partial<SetValues>) => void patchActual(log.id, patch)

  if (log.skipped) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-muted">This set was skipped.</p>
        <Button variant="secondary" onClick={() => void markDone(log)}>
          Log it as done
        </Button>
      </div>
    )
  }

  switch (log.mode) {
    case 'weighted':
      return (
        <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
          <NumberStepper label="Reps" value={a.reps ?? null} min={0} onChange={(reps) => set({ reps })} />
          <NumberStepper label="Weight (kg)" value={a.weightKg ?? null} min={0} step={exercise?.loadIncrementKg || 2.5} onChange={(weightKg) => set({ weightKg })} />
          <div className="col-span-full">
            <Select label="RPE (optional)" value={a.rpe != null ? String(a.rpe) : ''} options={RPE_OPTIONS} onChange={(v) => set({ rpe: v ? Number(v) : undefined })} />
          </div>
        </div>
      )
    case 'reps':
      return <NumberStepper label="Reps" size="lg" value={a.reps ?? null} min={0} onChange={(reps) => set({ reps })} />
    case 'distance':
      return (
        <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
          <DurationInput label="Time" value={a.durationSec ?? null} onChange={(s) => set({ durationSec: s ?? undefined })} />
          <NumberStepper label="Distance (m)" value={a.distanceM ?? null} min={0} step={100} onChange={(distanceM) => set({ distanceM })} />
        </div>
      )
    case 'duration':
      return (
        <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
          <NumberStepper label="Distance (m)" value={a.distanceM ?? null} min={0} step={100} onChange={(distanceM) => set({ distanceM })} />
          <NumberStepper label="Avg watts" value={a.avgWatts ?? null} min={0} step={5} onChange={(avgWatts) => set({ avgWatts })} />
          <NumberStepper label="Calories (kcal)" value={a.calories ?? null} min={0} step={5} onChange={(calories) => set({ calories })} />
          <DurationInput label="Time" value={a.durationSec ?? null} onChange={(s) => set({ durationSec: s ?? undefined })} />
        </div>
      )
    case 'hold':
      return (
        <div className="flex flex-col gap-3">
          <Switch label="Completed" checked={a.completed !== false} onChange={(completed) => set({ completed })} />
          <DurationInput label="Held for" value={a.durationSec ?? null} onChange={(s) => set({ durationSec: s ?? undefined })} />
        </div>
      )
    case 'climb':
      return (
        <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
          <Input label="Grade" defaultValue={a.grade ?? ''} key={`${log.id}:${a.grade ?? ''}`} onBlur={(e) => e.target.value.trim() !== (a.grade ?? '') && set({ grade: e.target.value.trim() || undefined })} />
          <NumberStepper label="Attempts" value={a.attempts ?? null} min={1} onChange={(attempts) => set({ attempts })} />
          <div className="col-span-full">
            <Switch label="Sent" checked={Boolean(a.sent)} onChange={(sent) => set({ sent })} />
          </div>
        </div>
      )
  }
}
