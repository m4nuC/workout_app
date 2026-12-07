import type { ReactNode } from 'react'

export interface EmptyStateProps {
  title: ReactNode
  message?: ReactNode
  icon?: ReactNode
  action?: ReactNode // e.g. a <Button>
}

export function EmptyState({ title, message, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      {icon && <div className="text-muted">{icon}</div>}
      <p className="text-lg font-semibold">{title}</p>
      {message && <p className="max-w-sm text-muted">{message}</p>}
      {action}
    </div>
  )
}
