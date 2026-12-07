import clsx from 'clsx'
import { NavLink, Outlet } from 'react-router'
import { NAV_ITEMS } from './nav'

/** Shell for every route except /play/*: side nav on ≥ md, bottom nav on phones. */
export function AppLayout() {
  return (
    <div className="min-h-dvh md:flex">
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-1 border-r border-line bg-surface p-3 md:flex">
        <div className="px-3 pb-4 pt-2 text-lg font-bold tracking-tight">Workout</div>
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              clsx('flex min-h-11 items-center gap-3 rounded-xl px-3 font-semibold', isActive ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-surface-2 hover:text-fg')
            }
          >
            <Icon size={20} />
            {label}
          </NavLink>
        ))}
      </nav>

      <main className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <Outlet />
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) => clsx('flex h-16 flex-col items-center justify-center gap-1 text-xs font-semibold', isActive ? 'text-accent' : 'text-muted')}
          >
            <Icon size={24} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
