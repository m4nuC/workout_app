import clsx from 'clsx'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { ButtonVariant } from './Button'

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: ReactNode
  label: string // accessible name (aria-label + tooltip)
  variant?: ButtonVariant
  size?: 'md' | 'lg'
}

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg',
  secondary: 'bg-surface-2 text-fg border border-line',
  ghost: 'text-fg hover:bg-surface-2',
  danger: 'text-danger hover:bg-danger/15',
}

export function IconButton({ icon, label, variant = 'ghost', size = 'md', className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-xl transition disabled:pointer-events-none disabled:opacity-40',
        size === 'md' ? 'size-11' : 'size-14',
        variants[variant],
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  )
}
