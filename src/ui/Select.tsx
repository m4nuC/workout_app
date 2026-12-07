import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Field, fieldClass } from './Input'

export interface SelectOption<V extends string = string> {
  value: V
  label: string
}

export interface SelectProps<V extends string = string> {
  value: V
  onChange: (value: V) => void
  options: SelectOption<V>[]
  label?: ReactNode
  disabled?: boolean
  id?: string
  className?: string
}

export function Select<V extends string = string>({ value, onChange, options, label, disabled, id, className }: SelectProps<V>) {
  const autoId = useId()
  const inputId = id ?? autoId
  return (
    <Field id={inputId} label={label}>
      <div className="relative">
        <select
          id={inputId}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value as V)}
          className={clsx(fieldClass, 'appearance-none pr-10', className)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
      </div>
    </Field>
  )
}
