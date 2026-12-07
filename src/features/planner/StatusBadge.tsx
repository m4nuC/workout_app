import clsx from 'clsx'
import type { PlanStatus } from './planLogic'

export const STATUS_LABEL: Record<PlanStatus | 'skipped', string> = {
  planned: 'Planned',
  active: 'In progress',
  done: 'Done',
  missed: 'Missed',
  skipped: 'Skipped',
}

export const STATUS_TEXT: Record<PlanStatus | 'skipped', string> = {
  planned: 'text-accent',
  active: 'text-rest',
  done: 'text-ok',
  missed: 'text-danger',
  skipped: 'text-muted',
}

export const STATUS_BG: Record<PlanStatus | 'skipped', string> = {
  planned: 'bg-accent',
  active: 'bg-rest',
  done: 'bg-ok',
  missed: 'bg-danger',
  skipped: 'bg-muted/50',
}

export function StatusBadge({ status, className }: { status: PlanStatus | 'skipped'; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs font-semibold',
        STATUS_TEXT[status],
        className,
      )}
    >
      <span className={clsx('size-2 rounded-full', STATUS_BG[status])} aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  )
}
