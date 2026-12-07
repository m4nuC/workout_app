import clsx from 'clsx'

export interface TabsProps<V extends string = string> {
  tabs: { value: V; label: string }[]
  value: V
  onChange: (value: V) => void
  className?: string
}

/** Segmented control. */
export function Tabs<V extends string = string>({ tabs, value, onChange, className }: TabsProps<V>) {
  return (
    <div role="tablist" className={clsx('flex gap-1 rounded-xl bg-surface-2 p-1', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={clsx(
            'min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold transition',
            t.value === value ? 'bg-accent text-accent-fg' : 'text-muted hover:text-fg',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
