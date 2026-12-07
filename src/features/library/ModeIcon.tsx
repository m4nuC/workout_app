import { Activity, Dumbbell, Mountain, Repeat, Route, Timer } from 'lucide-react'
import type { TrackingMode } from '@/domain/types'

const ICONS = { weighted: Dumbbell, reps: Repeat, distance: Route, duration: Activity, hold: Timer, climb: Mountain } as const

export function ModeIcon({ mode, size = 20 }: { mode: TrackingMode; size?: number }) {
  const Icon = ICONS[mode] ?? Dumbbell
  return <Icon size={size} aria-hidden />
}
