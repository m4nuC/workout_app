import clsx from 'clsx'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'

export interface ChipProps {
  children: ReactNode
  selected?: boolean
  onClick?: () => void // makes it a toggle/filter chip
  onRemove?: () => void // shows an × (e.g. tag editor)
  className?: string
}

export function Chip({ children, selected, onClick, onRemove, className }: ChipProps) {
  const cls = clsx(
    'inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-sm font-medium',
    selected ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface-2 text-fg',
    className,
  )
  const content = (
    <>
      {children}
      {onRemove && (
        <span
          role="button"
          tabIndex={0}
          aria-label="Remove"
          className="-mr-1 inline-flex size-7 items-center justify-center rounded-full hover:bg-black/20"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          onKeyDown={(e) => e.key === 'Enter' && onRemove()}
        >
          <X size={14} />
        </span>
      )}
    </>
  )
  return onClick ? (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cls}>
      {content}
    </button>
  ) : (
    <span className={cls}>{content}</span>
  )
}
