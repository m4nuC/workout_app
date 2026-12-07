import clsx from 'clsx'
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { IconButton } from './IconButton'

export interface PageHeaderProps {
  title: ReactNode
  subtitle?: ReactNode
  back?: string | boolean // path for a back link, or true for history back
  actions?: ReactNode // right-aligned buttons
}

/** Sticky page title bar. */
export function PageHeader({ title, subtitle, back, actions }: PageHeaderProps) {
  const navigate = useNavigate()
  const backCls = 'inline-flex size-11 shrink-0 items-center justify-center rounded-xl hover:bg-surface-2'
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className={clsx('mx-auto flex min-h-14 max-w-5xl items-center gap-2 px-2', !back && 'pl-4')}>
        {typeof back === 'string' ? (
          <Link to={back} aria-label="Back" className={backCls}>
            <ChevronLeft size={24} />
          </Link>
        ) : back ? (
          <IconButton icon={<ChevronLeft size={24} />} label="Back" onClick={() => navigate(-1)} />
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold">{title}</h1>
          {subtitle && <p className="truncate text-sm text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
    </header>
  )
}

export interface PageProps extends PageHeaderProps {
  children?: ReactNode
  wide?: boolean // max-w-5xl instead of max-w-3xl (calendar, editor)
}

/** PageHeader + padded, centred content column. */
export function Page({ children, wide, ...header }: PageProps) {
  return (
    <>
      <PageHeader {...header} />
      <div className={clsx('mx-auto w-full px-4 py-4', wide ? 'max-w-5xl' : 'max-w-3xl')}>{children}</div>
    </>
  )
}
