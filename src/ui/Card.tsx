import clsx from 'clsx'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

export interface CardProps {
  children: ReactNode
  to?: string // renders a router Link
  onClick?: () => void // renders a button
  className?: string
}

const base = 'block w-full rounded-2xl border border-line bg-surface p-4 text-left'
const interactive = 'transition hover:border-muted/60 active:bg-surface-2'

export function Card({ children, to, onClick, className }: CardProps) {
  if (to)
    return (
      <Link to={to} className={clsx(base, interactive, className)}>
        {children}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={clsx(base, interactive, className)}>
        {children}
      </button>
    )
  return <div className={clsx(base, className)}>{children}</div>
}
