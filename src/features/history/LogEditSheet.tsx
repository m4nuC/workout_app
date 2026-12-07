import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { deleteSetLog, updateSetLog } from '@/db'
import type { Exercise, SetLog } from '@/domain/types'
import { Button, ConfirmDialog, DurationInput, Input, NumberStepper, Sheet, Switch, TextArea } from '@/ui'
import { actualFields, applyActualChanges, formatSetValues, type ActualField } from './historyLogic'

const TEXT_NUMBER_FIELDS: ActualField[] = ['rpe', 'distanceM', 'calories', 'avgWatts', 'attempts']

type Draft = Partial<Record<ActualField, number | string | boolean | null>>

const LABELS: Record<ActualField, string> = {
  reps: 'Reps',
  weightKg: 'Weight',
  rpe: 'RPE (1–10)',
  durationSec: 'Time',
  distanceM: 'Distance (m)',
  calories: 'Calories (kcal)',
  avgWatts: 'Average watts',
  grade: 'Grade',
  attempts: 'Attempts',
  sent: 'Sent',
}

export interface LogEditSheetProps {
  log: SetLog | null
  exercise: Exercise | undefined
  title: string
  onClose: () => void
}

/** Edit the actual values of one set log (per tracking mode), or delete it. */
export function LogEditSheet({ log, exercise, title, onClose }: LogEditSheetProps) {
  const [draft, setDraft] = useState<Draft>({})
  const [text, setText] = useState<Partial<Record<ActualField, string>>>({}) // free numeric fields, parsed on save
  const [workSec, setWorkSec] = useState<number | null>(null)
  const [restSec, setRestSec] = useState<number | null>(null)
  const [skipped, setSkipped] = useState(false)
  const [note, setNote] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!log) return
    const d: Draft = {}
    const t: Partial<Record<ActualField, string>> = {}
    for (const f of actualFields(log.mode)) {
      d[f] = (log.actual[f] as Draft[ActualField]) ?? null
      t[f] = log.actual[f] == null ? '' : String(log.actual[f])
    }
    setDraft(d)
    setText(t)
    setWorkSec(log.workSec)
    setRestSec(log.restSec)
    setSkipped(log.skipped)
    setNote(log.note)
    setError(null)
    // Reset only when another log is opened (not on live row refreshes).
  }, [log?.id])

  if (!log) return null
  const set = (f: ActualField, v: number | string | boolean | null) => setDraft((d) => ({ ...d, [f]: v }))

  const save = async () => {
    const changes: Draft = { ...draft }
    for (const f of TEXT_NUMBER_FIELDS) {
      if (!(f in text)) continue
      const raw = (text[f] ?? '').replace(',', '.').trim()
      const n = raw === '' ? null : Number(raw)
      if (n !== null && !(Number.isFinite(n) && n >= 0)) {
        setError(`${LABELS[f]}: enter a number.`)
        return
      }
      changes[f] = n
    }
    try {
      await updateSetLog(log.id, {
        actual: applyActualChanges(log.actual, changes),
        workSec: workSec ?? 0,
        restSec,
        skipped,
        note,
      })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
    }
  }

  const numberInput = (f: ActualField) => (
    <Input
      key={f}
      label={LABELS[f]}
      inputMode="decimal"
      value={text[f] ?? ''}
      onChange={(e) => setText((t) => ({ ...t, [f]: e.target.value }))}
    />
  )

  const field = (f: ActualField) => {
    switch (f) {
      case 'reps':
        return <NumberStepper key={f} label={LABELS[f]} value={(draft.reps as number | null) ?? null} min={0} onChange={(n) => set('reps', n)} />
      case 'weightKg':
        return (
          <NumberStepper
            key={f}
            label={LABELS[f]}
            unit="kg"
            value={(draft.weightKg as number | null) ?? null}
            min={0}
            step={exercise?.loadIncrementKg || 2.5}
            onChange={(n) => set('weightKg', n)}
          />
        )
      case 'durationSec':
        return <DurationInput key={f} label={LABELS[f]} value={(draft.durationSec as number | null) ?? null} onChange={(s) => set('durationSec', s)} />
      case 'grade':
        return <Input key={f} label={LABELS[f]} value={(draft.grade as string | null) ?? ''} onChange={(e) => set('grade', e.target.value)} />
      case 'sent':
        return <Switch key={f} label={LABELS[f]} checked={draft.sent === true} onChange={(c) => set('sent', c)} />
      default:
        return numberInput(f)
    }
  }

  return (
    <>
      <Sheet
        open={!confirmDelete}
        onClose={onClose}
        title={title}
        footer={
          <>
            <Button variant="ghost" className="text-danger!" icon={<Trash2 size={18} />} onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
            <Button block onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Planned: <span className="text-fg">{formatSetValues(log.mode, log.planned)}</span>
          </p>
          {actualFields(log.mode).map(field)}
          <div className="grid grid-cols-2 gap-3">
            <DurationInput label="Work time" value={workSec} onChange={setWorkSec} />
            <DurationInput label="Rest after" value={restSec} onChange={setRestSec} />
          </div>
          <Switch label="Skipped" checked={skipped} onChange={setSkipped} />
          <TextArea label="Note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && <p className="text-danger">{error}</p>}
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this set?"
        message="The logged values are removed from this session and from your records."
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false)
          await deleteSetLog(log.id)
          onClose()
        }}
      />
    </>
  )
}
