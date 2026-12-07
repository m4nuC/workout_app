// Compact inputs for dense set rows (the UI kit's steppers are too wide for
// several per row on a phone). All commit on blur / Enter.
import clsx from 'clsx'
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatDuration, parseDuration } from '@/domain'
import { fieldClass } from '@/ui'

interface BaseProps {
  label: ReactNode // visible label
  ariaLabel?: string // accessible name when the visible label is ambiguous (e.g. "Set 2 reps")
  className?: string
  hideLabel?: boolean
}

function Wrap({ id, label, hideLabel, className, children }: { id: string; label: ReactNode; hideLabel?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={clsx('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className={clsx('text-xs font-medium text-muted', hideLabel && 'sr-only')}>
        {label}
      </label>
      {children}
    </div>
  )
}

const enterBlurs = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur()
}

/** Number field: empty = undefined. */
export function NumField({
  value,
  onChange,
  unit,
  min = 0,
  integer,
  ...base
}: BaseProps & { value: number | undefined; onChange: (v: number | undefined) => void; unit?: string; min?: number; integer?: boolean }) {
  const id = useId()
  const shown = value === undefined ? '' : String(value)
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])
  const commit = () => {
    const t = draft.trim().replace(',', '.')
    if (t === '') {
      if (value !== undefined) onChange(undefined)
      return
    }
    let n = parseFloat(t)
    if (!Number.isFinite(n)) return setDraft(shown)
    n = Math.max(min, integer ? Math.round(n) : Number(n.toFixed(3)))
    if (n !== value) onChange(n)
    else setDraft(shown)
  }
  return (
    <Wrap id={id} label={base.label} hideLabel={base.hideLabel} className={base.className}>
      <div className="relative">
        <input
          id={id}
          aria-label={base.ariaLabel}
          type="text"
          inputMode={integer ? 'numeric' : 'decimal'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={enterBlurs}
          className={clsx(fieldClass, 'px-2 tabular-nums', unit && 'pr-9')}
        />
        {unit && <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-sm text-muted">{unit}</span>}
      </div>
    </Wrap>
  )
}

/** Duration as m:ss / h:mm:ss (a plain number = minutes). Empty = undefined. */
export function DurField({ value, onChange, ...base }: BaseProps & { value: number | undefined; onChange: (sec: number | undefined) => void }) {
  const id = useId()
  const shown = value === undefined ? '' : formatDuration(value)
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])
  const commit = () => {
    if (draft.trim() === '') {
      if (value !== undefined) onChange(undefined)
      return
    }
    const sec = parseDuration(draft)
    if (sec === null || sec === value) setDraft(shown)
    else onChange(sec)
  }
  return (
    <Wrap id={id} label={base.label} hideLabel={base.hideLabel} className={base.className}>
      <input
        id={id}
        aria-label={base.ariaLabel}
        type="text"
        inputMode="numeric"
        placeholder="mm:ss"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={enterBlurs}
        className={clsx(fieldClass, 'px-2 tabular-nums')}
      />
    </Wrap>
  )
}

/** Free text (intensity label, grade). Empty = undefined. Commits on blur. */
export function TextField({
  value,
  onChange,
  placeholder,
  ...base
}: BaseProps & { value: string | undefined; onChange: (v: string | undefined) => void; placeholder?: string }) {
  const id = useId()
  const [draft, setDraft] = useState(value ?? '')
  useEffect(() => setDraft(value ?? ''), [value])
  const commit = () => {
    const t = draft.trim()
    const next = t === '' ? undefined : t
    if (next !== value) onChange(next)
  }
  return (
    <Wrap id={id} label={base.label} hideLabel={base.hideLabel} className={base.className}>
      <input
        id={id}
        aria-label={base.ariaLabel}
        type="text"
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={enterBlurs}
        className={clsx(fieldClass, 'px-2')}
      />
    </Wrap>
  )
}

/** Small native select. */
export function MiniSelect<V extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: V
  onChange: (v: V) => void
  options: { value: V; label: string }[]
  ariaLabel: string
  className?: string
}) {
  return (
    <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value as V)} className={clsx(fieldClass.replace('w-full', ''), 'w-auto pl-2 pr-1', className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

/** Matches a CSS media query (re-renders on change). */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return matches
}
