import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { useWorkouts } from '@/db'
import { addDaysToKey, formatDateShort } from '@/domain/format'
import type { ScheduleRule } from '@/domain/types'
import { Button, Field, Input, NumberStepper, Select, Sheet } from '@/ui'
import { applyRuleEdit, createRuleFromDraft } from './planActions'
import { validateRuleDraft, WEEKDAY_LABELS, type RuleDraft } from './planLogic'

export interface RuleEditorProps {
  open: boolean
  rule: ScheduleRule | null // null = create
  today: string
  onClose: () => void
}

/** Create / edit a recurring rule. Edits of a started rule apply from today on. */
export function RuleEditor({ open, rule, today, onClose }: RuleEditorProps) {
  const workouts = useWorkouts()
  const [draft, setDraft] = useState<RuleDraft>(() => initialDraft(rule, today))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(initialDraft(rule, today))
    setError(null)
    setSaving(false)
    // Reset only when the sheet opens for another rule (not on live row refreshes).
  }, [open, rule?.id, today])

  const started = !!rule && rule.startDate < today
  const set = (changes: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...changes }))
  const toggleDay = (day: number) =>
    set({ weekdays: draft.weekdays.includes(day) ? draft.weekdays.filter((d) => d !== day) : [...draft.weekdays, day].sort((a, b) => a - b) })

  const save = async () => {
    let problem = validateRuleDraft(draft)
    const yesterday = addDaysToKey(today, -1)
    if (!problem && started && draft.endDate && draft.endDate < yesterday) {
      problem = 'The end date cannot be in the past. Use Delete to remove the whole rule.'
    }
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    try {
      if (rule) await applyRuleEdit(rule.id, draft, today)
      else await createRuleFromDraft(draft)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.')
      setSaving(false)
    }
  }

  const options = [{ value: '', label: 'Choose a workout…' }, ...(workouts ?? []).map((w) => ({ value: w.id, label: w.name }))]
  if (draft.workoutId && workouts && !workouts.some((w) => w.id === draft.workoutId)) {
    options.push({ value: draft.workoutId, label: 'Deleted workout' })
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={rule ? 'Edit recurring workout' : 'New recurring workout'}
      footer={
        <>
          <Button variant="secondary" block onClick={onClose}>
            Cancel
          </Button>
          <Button block onClick={save} disabled={saving}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {started && (
          <p className="rounded-xl border border-line bg-surface-2 p-3 text-sm text-muted">
            Changes apply from today ({formatDateShort(today)}). Past days keep what was planned.
          </p>
        )}
        <Select label="Workout" value={draft.workoutId} onChange={(v) => set({ workoutId: v })} options={options} />

        <Field id="rule-weekdays" label="Weekdays">
          <div id="rule-weekdays" role="group" aria-label="Weekdays" className="grid grid-cols-7 gap-1">
            {WEEKDAY_LABELS.map((label, i) => {
              const day = i + 1
              const on = draft.weekdays.includes(day)
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(day)}
                  className={clsx(
                    'min-h-11 rounded-xl border text-sm font-semibold transition',
                    on ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface-2 text-fg',
                  )}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </Field>

        <NumberStepper label="Repeat every (weeks)" value={draft.intervalWeeks} min={1} max={12} unit="wk" onChange={(n) => set({ intervalWeeks: Math.max(1, Math.round(n)) })} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            type="date"
            label="Start date"
            value={draft.startDate}
            disabled={started}
            hint={started ? 'Started — kept for past days.' : undefined}
            onChange={(e) => set({ startDate: e.target.value })}
          />
          <div className="flex flex-col gap-1">
            <Input type="date" label="End date (optional)" value={draft.endDate ?? ''} onChange={(e) => set({ endDate: e.target.value || null })} />
            {draft.endDate && (
              <button type="button" className="self-start text-sm font-semibold text-accent" onClick={() => set({ endDate: null })}>
                No end date
              </button>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  )
}

function initialDraft(rule: ScheduleRule | null, today: string): RuleDraft {
  if (rule) {
    return { workoutId: rule.workoutId, weekdays: [...rule.weekdays], intervalWeeks: rule.intervalWeeks, startDate: rule.startDate, endDate: rule.endDate }
  }
  return { workoutId: '', weekdays: [], intervalWeeks: 1, startDate: today, endDate: null }
}
