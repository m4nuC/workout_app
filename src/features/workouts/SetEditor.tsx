// Manual per-mode set editor (every mode; weighted blocks without progression).
import clsx from 'clsx'
import { Copy, Plus, Trash2 } from 'lucide-react'
import type { Block, PlannedSet, SetType, TrackingMode } from '@/domain'
import { Button, IconButton } from '@/ui'
import { addSet, duplicateSet, removeSet, updateSet } from './editorModel'
import { DurField, MiniSelect, NumField, TextField } from './fields'

export const SET_TYPES: { value: SetType; label: string }[] = [
  { value: 'warmup', label: 'Warm-up' },
  { value: 'work', label: 'Work' },
  { value: 'cooldown', label: 'Cool-down' },
]

export function SetEditor({ block, mode, onChange }: { block: Block; mode: TrackingMode; onChange: (b: Block) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-2">
        {block.sets.map((set, i) => (
          <SetRow
            key={set.id}
            label={`Set ${i + 1}`}
            set={set}
            mode={mode}
            canRemove={block.sets.length > 1}
            onChange={(changes) => onChange(updateSet(block, set.id, changes))}
            onDuplicate={() => onChange(duplicateSet(block, set.id))}
            onRemove={() => onChange(removeSet(block, set.id))}
          />
        ))}
      </ol>
      <Button variant="secondary" icon={<Plus size={18} />} onClick={() => onChange(addSet(block, mode))} className="self-start">
        Add set
      </Button>
    </div>
  )
}

function SetRow({
  label,
  set,
  mode,
  canRemove,
  onChange,
  onDuplicate,
  onRemove,
}: {
  label: string
  set: PlannedSet
  mode: TrackingMode
  canRemove: boolean
  onChange: (changes: Partial<PlannedSet>) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  return (
    <li data-testid="set-row" className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-bg/40 p-2">
      <span className="order-1 flex min-h-11 w-12 items-center text-sm font-semibold">{label.replace('Set ', '#')}</span>
      <MiniSelect ariaLabel={`${label} type`} value={set.type} options={SET_TYPES} onChange={(type) => onChange({ type })} className="order-1" />
      <div className="order-2 ml-auto flex md:order-4">
        <IconButton icon={<Copy size={18} />} label={`Duplicate ${label}`} onClick={onDuplicate} />
        <IconButton icon={<Trash2 size={18} />} label={`Remove ${label}`} variant="danger" disabled={!canRemove} onClick={onRemove} />
      </div>
      <div
        className={clsx(
          'order-3 grid min-w-0 basis-full grid-cols-2 gap-2 md:basis-0 md:flex-1',
          (mode === 'duration' || mode === 'distance') && 'md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
        )}
      >
        <ModeFields label={label} set={set} mode={mode} onChange={onChange} />
      </div>
    </li>
  )
}

function ModeFields({ label, set, mode, onChange }: { label: string; set: PlannedSet; mode: TrackingMode; onChange: (c: Partial<PlannedSet>) => void }) {
  const reps = <NumField label="Reps" ariaLabel={`${label} reps`} integer value={set.reps} onChange={(reps) => onChange({ reps })} />
  switch (mode) {
    case 'weighted':
      return (
        <>
          {reps}
          <NumField label="Weight" ariaLabel={`${label} weight`} unit="kg" value={set.weightKg} onChange={(weightKg) => onChange({ weightKg })} />
        </>
      )
    case 'reps':
      return reps
    case 'distance':
      return (
        <>
          <NumField label="Distance" ariaLabel={`${label} distance`} unit="m" integer value={set.distanceM} onChange={(distanceM) => onChange({ distanceM })} />
          <TextField label="Intensity" ariaLabel={`${label} intensity`} placeholder="e.g. steady" value={set.intensity} onChange={(intensity) => onChange({ intensity })} />
        </>
      )
    case 'duration':
      return (
        <>
          <DurField label="Duration" ariaLabel={`${label} duration`} value={set.durationSec} onChange={(durationSec) => onChange({ durationSec })} />
          <TextField label="Intensity" ariaLabel={`${label} intensity`} placeholder="e.g. zone 2" value={set.intensity} onChange={(intensity) => onChange({ intensity })} />
        </>
      )
    case 'hold':
      return <DurField label="Hold" ariaLabel={`${label} duration`} value={set.durationSec} onChange={(durationSec) => onChange({ durationSec })} />
    case 'climb':
      return (
        <>
          <TextField label="Grade" ariaLabel={`${label} grade`} placeholder="e.g. V4, 6b+" value={set.grade} onChange={(grade) => onChange({ grade })} />
          <NumField label="Attempts" ariaLabel={`${label} attempts`} integer value={set.attempts} onChange={(attempts) => onChange({ attempts })} />
        </>
      )
  }
}
