import { useMemo } from 'react'
import { useOccurrences, useOverrides, useRules, useSessions, useWorkouts } from '@/db'
import type { Workout } from '@/domain/types'
import { addDaysToKey } from '@/domain/format'
import { buildDays, skippedOccurrences, type DayInfo, type SkippedOccurrence } from './planLogic'

/** Live workouts by id (undefined while loading). */
export function useWorkoutsById(): Record<string, Workout> | undefined {
  const workouts = useWorkouts()
  return useMemo(() => (workouts ? Object.fromEntries(workouts.map((w) => [w.id, w])) : undefined), [workouts])
}

export function workoutName(workouts: Record<string, Workout> | undefined, id: string | null): string {
  if (!id) return 'Workout'
  return workouts?.[id]?.name ?? 'Deleted workout'
}

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDaysToKey(d, 1)) out.push(d)
  return out
}

export interface PlanRange {
  days: Record<string, DayInfo>
  skipped: SkippedOccurrence[]
}

/** Planned / done / missed info for every day in [from, to], live. */
export function usePlanRange(from: string, to: string, today: string): PlanRange | undefined {
  const occ = useOccurrences(from, to)
  const sessions = useSessions()
  const rules = useRules()
  const overrides = useOverrides({ from, to })
  return useMemo(() => {
    if (!occ || !sessions || !rules || !overrides) return undefined
    return {
      days: buildDays(datesBetween(from, to), occ, sessions, today),
      skipped: skippedOccurrences(rules, overrides, from, to),
    }
  }, [occ, sessions, rules, overrides, from, to, today])
}
