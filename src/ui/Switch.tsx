import clsx from 'clsx'
import type { ReactNode } from 'react'

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  disabled?: boolean
}

/** On/off toggle with its label; the whole row is the tap target. */
export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center justify-between gap-3 text-left disabled:opacity-40"
    >
      <span>{label}</span>
      <span className={clsx('relative h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-accent' : 'bg-line')}>
        <span className={clsx('absolute top-1 size-5 rounded-full transition-all', checked ? 'left-6 bg-accent-fg' : 'left-1 bg-fg')} />
      </span>
    </button>
  )
}
