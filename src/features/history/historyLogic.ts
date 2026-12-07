// Pure helpers for session history: grouping, totals, per-mode formatting.
import { formatDistance, formatDuration, formatPace, formatWeight, trimNumber } from '@/domain/format'
import { allBlocks } from '@/domain/workout'
import type { Exercise, Session, SetLog, SetValues, TrackingMode, WorkoutItem } from '@/domain/types'

export interface ExerciseLogGroup {
  exerciseId: string
  logs: SetLog[]
}

/** Logs grouped by exercise, groups in order of first appearance, logs by `order`. */
export function groupLogsByExercise(logs: SetLog[]): ExerciseLogGroup[] {
  const groups: ExerciseLogGroup[] = []
  for (const log of [...logs].filter((l) => !l.deletedAt).sort((a, b) => a.order - b.order)) {
    let g = groups.find((x) => x.exerciseId === log.exerciseId)
    if (!g) groups.push((g = { exerciseId: log.exerciseId, logs: [] }))
    g.logs.push(log)
  }
  return groups
}

/** Wall-clock duration (endedAt − startedAt) in seconds, null while running. */
export function sessionDurationSec(session: Pick<Session, 'startedAt' | 'endedAt'>): number | null {
  if (!session.endedAt) return null
  const ms = Date.parse(session.endedAt) - Date.parse(session.startedAt)
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null
}

/** Sum of logged work and rest time. */
export function workRestTotals(logs: SetLog[]): { workSec: number; restSec: number } {
  let workSec = 0
  let restSec = 0
  for (const l of logs) {
    if (l.deletedAt) continue
    workSec += l.workSec || 0
    restSec += l.restSec || 0
  }
  return { workSec, restSec }
}

/** Distinct exercise categories of a session's items (in order). */
export function sessionCategories(items: WorkoutItem[], exercisesById: Record<string, Exercise | undefined>, logs: SetLog[] = []): string[] {
  const ids = [...allBlocks(items).map((b) => b.exerciseId), ...logs.map((l) => l.exerciseId)]
  const out: string[] = []
  for (const id of ids) {
    const cat = exercisesById[id]?.category
    if (cat && !out.includes(cat)) out.push(cat)
  }
  return out
}

const has = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n)

/**
 * One-line summary of a set's values for its mode.
 * weighted "8 × 80 kg · RPE 8"; reps "12 reps"; distance "2 km in 8:00 (2:00 /500 m)";
 * duration "4:00 · 1.2 km · 50 kcal · 210 W · zone 2"; hold "0:45"; climb "6a · 3 attempts · sent".
 */
export function formatSetValues(mode: TrackingMode, v: SetValues): string {
  const parts: string[] = []
  switch (mode) {
    case 'weighted': {
      if (has(v.reps) && has(v.weightKg)) parts.push(`${v.reps} × ${formatWeight(v.weightKg)}`)
      else if (has(v.reps)) parts.push(`${v.reps} reps`)
      else if (has(v.weightKg)) parts.push(formatWeight(v.weightKg))
      if (has(v.rpe)) parts.push(`RPE ${trimNumber(v.rpe, 1)}`)
      break
    }
    case 'reps':
      if (has(v.reps)) parts.push(`${v.reps} reps`)
      break
    case 'distance': {
      const d = has(v.distanceM) ? formatDistance(v.distanceM) : null
      const t = has(v.durationSec) ? formatDuration(v.durationSec) : null
      // Pace per 500 m for short (rowing-style) distances, per km above 2 km.
      if (d && t) parts.push(`${d} in ${t} (${formatPace(v.durationSec!, v.distanceM!, v.distanceM! > 2000 ? 1000 : 500)})`)
      else if (d) parts.push(d)
      else if (t) parts.push(t)
      break
    }
    case 'duration':
      if (has(v.durationSec)) parts.push(formatDuration(v.durationSec))
      if (has(v.distanceM)) parts.push(formatDistance(v.distanceM))
      if (has(v.calories)) parts.push(`${trimNumber(v.calories, 0)} kcal`)
      if (has(v.avgWatts)) parts.push(`${trimNumber(v.avgWatts, 0)} W`)
      break
    case 'hold':
      if (has(v.durationSec)) parts.push(formatDuration(v.durationSec))
      break
    case 'climb':
      if (v.grade) parts.push(v.grade)
      if (has(v.attempts)) parts.push(`${v.attempts} ${v.attempts === 1 ? 'attempt' : 'attempts'}`)
      if (v.sent === true) parts.push('sent')
      else if (v.sent === false) parts.push('not sent')
      break
  }
  if (v.intensity) parts.push(v.intensity)
  return parts.length ? parts.join(' · ') : '–'
}

export type ActualField = 'reps' | 'weightKg' | 'rpe' | 'durationSec' | 'distanceM' | 'calories' | 'avgWatts' | 'grade' | 'attempts' | 'sent'

/** Fields of `actual` the user can edit for a mode (SPEC §2 "Recorded per set"). */
export function actualFields(mode: TrackingMode): ActualField[] {
  switch (mode) {
    case 'weighted':
      return ['reps', 'weightKg', 'rpe']
    case 'reps':
      return ['reps']
    case 'distance':
      return ['distanceM', 'durationSec']
    case 'duration':
      return ['durationSec', 'distanceM', 'calories', 'avgWatts']
    case 'hold':
      return ['durationSec']
    case 'climb':
      return ['grade', 'attempts', 'sent']
  }
}

/**
 * Merge edited fields into `actual`: `null` / '' / NaN removes a field, other
 * values replace it. Fields not in `changes` are kept.
 */
export function applyActualChanges(actual: SetValues, changes: Partial<Record<ActualField, number | string | boolean | null>>): SetValues {
  const out: Record<string, unknown> = { ...actual }
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === '' || (typeof value === 'number' && !Number.isFinite(value))) delete out[key]
    else out[key] = value
  }
  return out as SetValues
}
