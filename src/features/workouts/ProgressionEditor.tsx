// Weighted progression: scheme config + live table of computed sets with per-set overrides. SPEC §3.
import clsx from 'clsx'
import { AlertTriangle, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { PROGRESSION_SCHEMES, formatWeight, trimNumber, type Block, type PlannedSet, type ProgressionConfig, type ProgressionScheme } from '@/domain'
import { Button, IconButton, Input, NumberStepper, Select } from '@/ui'
import { changeScheme, overrideSet, resetOverride, resizeCustom, setProgression, type ExerciseLite } from './editorModel'
import { NumField } from './fields'

export function ProgressionEditor({
  block,
  exercise,
  onChange,
  onSetMax,
}: {
  block: Block
  exercise: ExerciseLite | undefined
  onChange: (b: Block) => void
  onSetMax: (kg: number) => void
}) {
  const config = block.progression!
  const apply = (next: ProgressionConfig) => onChange(setProgression(block, next, exercise))
  const patch = (changes: Partial<ProgressionConfig>) => apply({ ...config, ...changes })
  const isPyramid = config.scheme === 'pyramid'

  return (
    <div className="flex flex-col gap-4">
      <MaxWeight exercise={exercise} onSetMax={onSetMax} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="col-span-2 md:col-span-1">
          <Select<ProgressionScheme>
            label="Scheme"
            value={config.scheme}
            options={PROGRESSION_SCHEMES.map((s) => ({ value: s.id, label: s.label }))}
            onChange={(scheme) => apply(changeScheme(config, scheme))}
          />
        </div>
        <NumberStepper
          label="Working sets"
          value={config.workSets}
          min={1}
          max={20}
          onChange={(n) => apply(config.scheme === 'custom' ? resizeCustom(config, n) : { ...config, workSets: n })}
        />
        <NumberStepper label="Warm-up sets" value={config.warmupSets} min={0} max={10} onChange={(n) => patch({ warmupSets: n })} />
      </div>

      {config.scheme === 'flat' ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <NumField label="% of max" unit="%" value={config.startPct} onChange={(v) => v !== undefined && patch({ startPct: v, endPct: v })} />
          <NumField label="Reps" integer value={config.startReps} onChange={(v) => v !== undefined && patch({ startReps: v, endReps: v })} />
        </div>
      ) : config.scheme !== 'custom' ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <NumField label="Start %" unit="%" value={config.startPct} onChange={(v) => v !== undefined && patch({ startPct: v })} />
          <NumField label={isPyramid ? 'Top %' : 'End %'} unit="%" value={config.endPct} onChange={(v) => v !== undefined && patch({ endPct: v })} />
          <NumField label="Start reps" integer value={config.startReps} onChange={(v) => v !== undefined && patch({ startReps: v })} />
          <NumField label={isPyramid ? 'Top reps' : 'End reps'} integer value={config.endReps} onChange={(v) => v !== undefined && patch({ endReps: v })} />
        </div>
      ) : (
        <CustomRows config={config} onChange={apply} />
      )}

      <ComputedTable block={block} exercise={exercise} onChange={onChange} />
    </div>
  )
}

function MaxWeight({ exercise, onSetMax }: { exercise: ExerciseLite | undefined; onSetMax: (kg: number) => void }) {
  const max = exercise?.maxWeightKg ?? null
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(max != null ? String(max) : '')
  const value = parseFloat(text.replace(',', '.'))
  const valid = Number.isFinite(value) && value > 0
  const save = () => {
    if (!valid) return
    onSetMax(Number(value.toFixed(3)))
    setEditing(false)
  }
  const form = (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <Input label="Max weight (1RM, kg)" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className="w-32" />
      <Button type="submit" disabled={!valid}>
        Save max
      </Button>
    </form>
  )
  if (max == null)
    return (
      <div role="status" className="flex flex-col gap-3 rounded-xl border border-warn/50 bg-warn/10 p-3">
        <p className="flex gap-2 text-sm">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" />
          <span>
            <strong>{exercise?.name ?? 'This exercise'}</strong> has no max weight yet, so weights can't be computed. Set it here (it updates the exercise).
          </span>
        </p>
        {exercise && form}
      </div>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
      <span>
        Max <strong className="text-fg">{formatWeight(max)}</strong> · rounded to {trimNumber(exercise?.loadIncrementKg ?? 2.5, 2)} kg
      </span>
      {editing ? (
        form
      ) : (
        <Button
          variant="ghost"
          onClick={() => {
            setText(String(max))
            setEditing(true)
          }}
        >
          Change max
        </Button>
      )}
    </div>
  )
}

function CustomRows({ config, onChange }: { config: ProgressionConfig; onChange: (c: ProgressionConfig) => void }) {
  const rows = config.custom ?? []
  const setRow = (i: number, changes: Partial<{ pct: number; reps: number }>) =>
    onChange({ ...config, custom: rows.map((r, j) => (j === i ? { ...r, ...changes } : r)) })
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-muted">Custom sets (% of max × reps)</p>
      <ol className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={i} className="flex items-end gap-2">
            <span className="flex min-h-11 w-10 items-center text-sm font-semibold">#{i + 1}</span>
            <NumField label="%" ariaLabel={`Custom set ${i + 1} percent`} unit="%" value={r.pct} onChange={(v) => v !== undefined && setRow(i, { pct: v })} className="flex-1" />
            <NumField label="Reps" ariaLabel={`Custom set ${i + 1} reps`} integer value={r.reps} onChange={(v) => v !== undefined && setRow(i, { reps: v })} className="flex-1" />
            <IconButton
              icon={<Trash2 size={18} />}
              label={`Remove custom set ${i + 1}`}
              variant="danger"
              disabled={rows.length <= 1}
              onClick={() => onChange({ ...config, custom: rows.filter((_, j) => j !== i) })}
            />
          </li>
        ))}
      </ol>
      <Button variant="secondary" icon={<Plus size={18} />} className="self-start" onClick={() => onChange(resizeCustom(config, rows.length + 1))}>
        Add set
      </Button>
    </div>
  )
}

function rowLabels(sets: PlannedSet[]): string[] {
  const counts = { warmup: 0, work: 0, cooldown: 0 }
  return sets.map((s) => {
    counts[s.type]++
    return s.type === 'warmup' ? `Warm-up ${counts.warmup}` : s.type === 'cooldown' ? `Cool-down ${counts.cooldown}` : `Set ${counts.work}`
  })
}

function ComputedTable({ block, exercise, onChange }: { block: Block; exercise: ExerciseLite | undefined; onChange: (b: Block) => void }) {
  const labels = rowLabels(block.sets)
  const grid = 'grid grid-cols-[4.5rem_3.5rem_minmax(0,1fr)_minmax(0,0.8fr)_2.75rem] items-center gap-2'
  return (
    <div className="flex flex-col gap-1" data-testid="computed-sets">
      <div className={clsx(grid, 'text-xs font-medium text-muted')}>
        <span>Set</span>
        <span>% max</span>
        <span>Weight (kg)</span>
        <span>Reps</span>
        <span className="sr-only">Reset</span>
      </div>
      {block.sets.map((set, i) => {
        const label = labels[i]
        return (
          <div key={set.id} data-testid="computed-row" className={clsx(grid, 'rounded-lg', set.type !== 'work' && 'text-muted')}>
            <span className="flex flex-col text-sm font-semibold leading-tight">
              {label.replace('Warm-up', 'W-up').replace('Cool-down', 'C-down')}
              {set.overridden && <span className="text-xs font-medium text-warn">edited</span>}
            </span>
            <span className="text-sm tabular-nums">{set.pctOfMax !== undefined ? `${trimNumber(set.pctOfMax, 1)}%` : '–'}</span>
            <NumField
              label="Weight"
              hideLabel
              ariaLabel={`${label} weight`}
              value={set.weightKg}
              onChange={(weightKg) => onChange(overrideSet(block, set.id, { weightKg }))}
            />
            <NumField label="Reps" hideLabel ariaLabel={`${label} reps`} integer value={set.reps} onChange={(reps) => onChange(overrideSet(block, set.id, { reps }))} />
            {set.overridden ? (
              <IconButton icon={<RotateCcw size={18} />} label={`Reset ${label}`} onClick={() => onChange(resetOverride(block, set.id, exercise))} />
            ) : (
              <span />
            )}
          </div>
        )
      })}
      <p className="pt-1 text-xs text-muted">Edit any weight or reps to override it; overridden sets are kept when the scheme or max changes.</p>
    </div>
  )
}
