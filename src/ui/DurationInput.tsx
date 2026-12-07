import clsx from 'clsx'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { formatDuration, parseDuration } from '../domain/format'
import { Field, fieldClass } from './Input'

export interface DurationInputProps {
  value: number | null // seconds
  onChange: (seconds: number | null) => void // null when cleared
  label?: ReactNode
  hint?: ReactNode
  placeholder?: string
  disabled?: boolean
  id?: string
  className?: string
}

/**
 * Seconds edited as "mm:ss" (also accepts "h:mm:ss", and a plain number = minutes).
 * Commits on blur / Enter; invalid text reverts.
 */
export function DurationInput({ value, onChange, label, hint, placeholder = 'mm:ss', disabled, id, className }: DurationInputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const shown = value == null ? '' : formatDuration(value)
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])

  const commit = () => {
    if (draft.trim() === '') {
      if (value !== null) onChange(null)
      return
    }
    const sec = parseDuration(draft)
    if (sec === null) setDraft(shown)
    else if (sec !== value) onChange(sec)
    else setDraft(shown)
  }

  return (
    <Field id={inputId} label={label} hint={hint}>
      <input
        id={inputId}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        disabled={disabled}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        className={clsx(fieldClass, 'tabular-nums', className)}
      />
    </Field>
  )
}
