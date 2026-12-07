import { BookOpen, CalendarDays, Dumbbell, House, Settings, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

/** Bottom nav (phone) / side nav (≥ md). */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Today', icon: House },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/workouts', label: 'Workouts', icon: Dumbbell },
  { to: '/library', label: 'Library', icon: BookOpen },
  { to: '/settings', label: 'Settings', icon: Settings },
]
