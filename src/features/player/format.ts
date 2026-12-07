// Display helpers for planned targets and recorded results (player + summary).
import { formatDistance, formatDuration, formatWeight, trimNumber, type SetValues, type Step, type TrackingMode } from '@/domain'

/** Planned target, e.g. "5 × 100 kg", "4:00", "2 km", "30 s per side", "6a · 3 attempts". */
export function formatTarget(mode: TrackingMode, v: SetValues, perSide = false): string {
  switch (mode) {
    case 'weighted':
      if (v.reps != null && v.weightKg != null) return `${v.reps} × ${formatWeight(v.weightKg)}`
      if (v.reps != null) return `${v.reps} reps`
      return v.weightKg != null ? formatWeight(v.weightKg) : 'Free'
    case 'reps':
      return v.reps != null ? `${v.reps} reps` : 'Max reps'
    case 'distance':
      return v.distanceM != null ? formatDistance(v.distanceM) : 'Distance'
    case 'duration':
      return v.durationSec != null ? formatDuration(v.durationSec) : 'Open'
    case 'hold':
      return `${v.durationSec != null ? formatDuration(v.durationSec) : 'Hold'}${perSide ? ' per side' : ''}`
    case 'climb': {
      const parts = [v.grade, v.attempts != null ? `${v.attempts} attempt${v.attempts === 1 ? '' : 's'}` : undefined].filter(Boolean)
      return parts.length ? parts.join(' · ') : 'Climb'
    }
  }
}

/** Recorded result, compact, e.g. "5 × 100 kg @8", "8:12 · 2 km", "3.2 km · 250 W". */
export function formatResult(mode: TrackingMode, v: SetValues): string {
  switch (mode) {
    case 'weighted': {
      const base = formatTarget('weighted', v)
      return v.rpe != null ? `${base} @${v.rpe}` : base
    }
    case 'reps':
      return v.reps != null ? `${v.reps} reps` : '–'
    case 'distance': {
      const parts = [v.durationSec != null ? formatDuration(v.durationSec) : undefined, v.distanceM != null ? formatDistance(v.distanceM) : undefined]
      return parts.filter(Boolean).join(' · ') || '–'
    }
    case 'duration': {
      const parts = [
        v.durationSec != null ? formatDuration(v.durationSec) : undefined,
        v.distanceM != null ? formatDistance(v.distanceM) : undefined,
        v.calories != null ? `${trimNumber(v.calories, 0)} kcal` : undefined,
        v.avgWatts != null ? `${trimNumber(v.avgWatts, 0)} W` : undefined,
      ]
      return parts.filter(Boolean).join(' · ') || '–'
    }
    case 'hold':
      return `${v.durationSec != null ? formatDuration(v.durationSec) : '–'}${v.completed === false ? ' (not completed)' : ''}`
    case 'climb': {
      const parts = [v.grade, v.attempts != null ? `${v.attempts} att.` : undefined, v.sent ? 'sent' : v.sent === false ? 'not sent' : undefined]
      return parts.filter(Boolean).join(' · ') || '–'
    }
  }
}

export function setTypeLabel(type: Step['setType']): string | null {
  return type === 'warmup' ? 'Warm-up' : type === 'cooldown' ? 'Cool-down' : null
}

/** "Set 2 of 4 · Round 1 of 3" */
export function setPosition(step: Step): string {
  const set = `Set ${step.setNumber} of ${step.setCount}`
  return step.rounds > 1 ? `${set} · Round ${step.round} of ${step.rounds}` : set
}
