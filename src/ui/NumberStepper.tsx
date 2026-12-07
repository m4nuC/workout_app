import clsx from 'clsx'
import { Minus, Plus } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Field, fieldClass } from './Input'

export interface NumberStepperProps {
  value: number | null // null shows an empty field
  onChange: (value: number) => void
  step?: number // default 1
  min?: number
  max?: number
  label?: ReactNode
  unit?: string // shown after the number, e.g. "kg"
  size?: 'md' | 'lg'
  disabled?: boolean
  id?: string
}

const clean = (n: number) => Number(n.toFixed(3))

/** − [ value ] + with a typeable centre field (commits on blur / Enter). */
export function NumberStepper({ value, onChange, step = 1, min, max, label, unit, size = 'md', disabled, id }: NumberStepperProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const [draft, setDraft] = useState(value == null ? '' : String(value))
  useEffect(() => setDraft(value == null ? '' : String(value)), [value])

  const clamp = (n: number) => clean(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)))
  const commit = () => {
    const n = parseFloat(draft.replace(',', '.'))
    if (Number.isFinite(n) && clamp(n) !== value) onChange(clamp(n))
    else setDraft(value == null ? '' : String(value))
  }
  const bump = (dir: 1 | -1) => onChange(clamp((value ?? min ?? 0) + dir * step))
  const btn = clsx(
    'inline-flex shrink-0 items-center justify-center rounded-xl bg-surface-2 border border-line text-fg disabled:opacity-40',
    size === 'md' ? 'size-11' : 'size-14',
  )

  return (
    <Field id={inputId} label={label}>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} aria-label="Decrease" disabled={disabled || (min !== undefined && (value ?? min) <= min)} onClick={() => bump(-1)}>
          <Minus size={20} />
        </button>
        <div className="relative min-w-0 flex-1">
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
            className={clsx(fieldClass, 'text-center font-semibold tabular-nums', size === 'lg' ? 'min-h-14 text-2xl' : 'text-lg', unit && 'pr-10')}
          />
          {unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{unit}</span>}
        </div>
        <button type="button" className={btn} aria-label="Increase" disabled={disabled || (max !== undefined && (value ?? 0) >= max)} onClick={() => bump(1)}>
          <Plus size={20} />
        </button>
      </div>
    </Field>
  )
}
