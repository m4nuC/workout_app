// Weighted progression: compute every set's %/weight/reps from a scheme. SPEC §3.
import type { PlannedSet, ProgressionConfig, ProgressionScheme } from './types'
import { newId } from './workout'

export const PROGRESSION_SCHEMES: { id: ProgressionScheme; label: string }[] = [
  { id: 'flat', label: 'Flat' },
  { id: 'progressive', label: 'Progressive' },
  { id: 'degressive', label: 'Degressive' },
  { id: 'pyramid', label: 'Pyramid' },
  { id: 'custom', label: 'Custom' },
]

/** Warm-up sets: % of the first working set's weight, from 40 % up to 80 %. */
const WARMUP_START_PCT = 40
const WARMUP_END_PCT = 80
/** Warm-up reps fall linearly from 10 to 3. */
const WARMUP_START_REPS = 10
const WARMUP_END_REPS = 3

/** Defaults reproduce SPEC §3 (max 100 kg, 4 sets). */
export function defaultConfig(scheme: ProgressionScheme): ProgressionConfig {
  const base = { scheme, workSets: 4, warmupSets: 0 }
  switch (scheme) {
    case 'flat':
      return { ...base, startPct: 80, endPct: 80, startReps: 5, endReps: 5 }
    case 'progressive':
      return { ...base, startPct: 70, endPct: 85, startReps: 10, endReps: 4 }
    case 'degressive':
      return { ...base, startPct: 85, endPct: 70, startReps: 4, endReps: 10 }
    case 'pyramid':
      return { ...base, startPct: 70, endPct: 85, startReps: 8, endReps: 3 }
    case 'custom':
      return {
        ...base,
        startPct: 70,
        endPct: 85,
        startReps: 10,
        endReps: 4,
        custom: [
          { pct: 70, reps: 10 },
          { pct: 75, reps: 8 },
          { pct: 80, reps: 6 },
          { pct: 85, reps: 4 },
        ],
      }
  }
}

/** Round to the nearest multiple of the load increment (no rounding if increment ≤ 0). */
export function roundToIncrement(value: number, incrementKg: number): number {
  if (!(incrementKg > 0)) return value
  return Number((Math.round(value / incrementKg) * incrementKg).toFixed(3))
}

function lerp(a: number, b: number, i: number, n: number): number {
  return n <= 1 ? a : a + ((b - a) * i) / (n - 1)
}

/** Working sets as (% of max, reps) per scheme. */
export function workingTargets(config: ProgressionConfig): { pct: number; reps: number }[] {
  const n = Math.max(0, Math.floor(config.workSets))
  const ladder = Array.from({ length: n }, (_, i) => ({
    pct: lerp(config.startPct, config.endPct, i, n),
    reps: Math.round(lerp(config.startReps, config.endReps, i, n)),
  }))
  switch (config.scheme) {
    case 'flat':
      return Array.from({ length: n }, () => ({ pct: config.startPct, reps: config.startReps }))
    case 'progressive':
    case 'degressive':
      return ladder
    case 'pyramid': {
      // Ladder from start to top, then climb on even rungs and come back down on odd ones:
      // 70/75/80/85 → 70, 80, 85, 75.
      const up = ladder.filter((_, i) => i % 2 === 0)
      const down = ladder.filter((_, i) => i % 2 === 1).reverse()
      return [...up, ...down]
    }
    case 'custom':
      return (config.custom ?? []).map((c) => ({ pct: c.pct, reps: c.reps }))
  }
}

/**
 * Generate warm-up + working sets. Weights are rounded to the increment and
 * left undefined when the max is unknown. Sets from `previous` at the same
 * position (same type, same index within that type) keep their id; those
 * marked `overridden` are kept as they are. Previous cooldown sets are kept.
 */
export function generateSets(
  config: ProgressionConfig,
  maxWeightKg: number | null,
  incrementKg: number,
  previous: PlannedSet[] = [],
): PlannedSet[] {
  const work = workingTargets(config)
  const weightFor = (pct: number) =>
    maxWeightKg != null && maxWeightKg > 0 ? roundToIncrement((maxWeightKg * pct) / 100, incrementKg) : undefined

  const workSets: Omit<PlannedSet, 'id'>[] = work.map((t) => ({
    type: 'work',
    pctOfMax: round1(t.pct),
    reps: t.reps,
    weightKg: weightFor(t.pct),
  }))

  const warmupCount = Math.max(0, Math.floor(config.warmupSets))
  const firstPct = work[0]?.pct ?? config.startPct
  const firstWeight = weightFor(firstPct)
  const warmups: Omit<PlannedSet, 'id'>[] = Array.from({ length: warmupCount }, (_, i) => {
    const pctOfFirst = warmupCount === 1 ? 60 : lerp(WARMUP_START_PCT, WARMUP_END_PCT, i, warmupCount)
    const reps = warmupCount === 1 ? 8 : Math.round(lerp(WARMUP_START_REPS, WARMUP_END_REPS, i, warmupCount))
    return {
      type: 'warmup',
      pctOfMax: round1((firstPct * pctOfFirst) / 100),
      reps,
      weightKg: firstWeight !== undefined ? roundToIncrement((firstWeight * pctOfFirst) / 100, incrementKg) : undefined,
    }
  })

  const prevWarmups = previous.filter((s) => s.type === 'warmup')
  const prevWork = previous.filter((s) => s.type === 'work')
  const merge = (generated: Omit<PlannedSet, 'id'>[], prev: PlannedSet[]) =>
    generated.map((g, i): PlannedSet => {
      const p = prev[i]
      if (p?.overridden) return p
      return stripUndefined({ ...g, id: p?.id ?? newId() })
    })

  const prevCooldowns = previous.filter((s) => s.type === 'cooldown') // not generated: kept as is
  return [...merge(warmups, prevWarmups), ...merge(workSets, prevWork), ...prevCooldowns]
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
}
