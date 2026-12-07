// Flatten a workout (blocks, groups, rounds) into the ordered steps the player runs.
import type { Block, Exercise, PlannedSet, Step, TrackingMode, WorkoutItem } from './types'
import { plannedToValues } from './workout'

export type ExercisesById = Record<string, Pick<Exercise, 'name' | 'mode'> | undefined>

/** Rough work-time estimates for sets without a fixed duration (seconds). */
export const SEC_PER_REP = 4
export const MIN_REP_SET_SEC = 30
export const SEC_PER_METER = 0.3 // ≈ 2:30 /500 m
export const CLIMB_ATTEMPT_SEC = 120

const AUTO_MODES: TrackingMode[] = ['duration', 'hold']

/**
 * Rules:
 * - Plain block: each set is a work step; `restBetweenSetsSec` between its sets,
 *   `restAfterSec` after its last set (never after the last step of the workout).
 * - Group: for each round, each block's sets in order. Inside a round the
 *   rest after a block is its `restAfterSec`, except after the last block of
 *   the round where `restBetweenRoundsSec` is used instead; after the final
 *   round the last block's `restAfterSec` is the rest after the group.
 * - Rests of 0 s produce no step.
 * - Work is `auto` for duration/hold sets with a durationSec; a rest is `auto`
 *   when the next work step is auto.
 */
export function buildTimeline(items: WorkoutItem[], exercisesById: ExercisesById): Step[] {
  type Draft = Omit<Step, 'index' | 'auto'> & { auto?: boolean }
  const steps: Draft[] = []

  const pushBlock = (block: Block, round: number, rounds: number, restAfterBlockSec: number, restKindAfter: Step['restKind']) => {
    const exercise = exercisesById[block.exerciseId]
    block.sets.forEach((set, i) => {
      const mode = exercise?.mode ?? inferMode(set)
      const base = {
        blockId: block.id,
        setId: set.id,
        round,
        rounds,
        exerciseId: block.exerciseId,
        mode,
        setType: set.type,
        setNumber: i + 1,
        setCount: block.sets.length,
        planned: plannedToValues(set),
      }
      steps.push({
        ...base,
        kind: 'work',
        durationSec: set.durationSec,
        auto: AUTO_MODES.includes(mode) && (set.durationSec ?? 0) > 0,
        intensity: set.intensity,
        label: exercise?.name ?? 'Unknown exercise',
      })
      const isLast = i === block.sets.length - 1
      const restSec = isLast ? restAfterBlockSec : block.restBetweenSetsSec
      if (restSec > 0) {
        const betweenRounds = isLast && restKindAfter === 'betweenRounds'
        const active = !betweenRounds && block.activeRest
        steps.push({
          ...base,
          kind: 'rest',
          restKind: isLast ? restKindAfter : 'betweenSets',
          durationSec: restSec,
          active,
          intensity: active ? block.restIntensity || undefined : undefined,
          label: betweenRounds ? 'Rest between rounds' : active ? 'Active rest' : 'Rest',
        })
      }
    })
  }

  for (const item of items) {
    if (item.kind === 'block') {
      pushBlock(item, 1, 1, item.restAfterSec, 'afterBlock')
      continue
    }
    const rounds = Math.max(1, Math.floor(item.rounds))
    for (let r = 1; r <= rounds; r++) {
      item.blocks.forEach((block, b) => {
        const lastInRound = b === item.blocks.length - 1
        if (lastInRound && r < rounds) pushBlock(block, r, rounds, item.restBetweenRoundsSec, 'betweenRounds')
        else pushBlock(block, r, rounds, block.restAfterSec, 'afterBlock')
      })
    }
  }

  // No trailing rest at the end of the workout.
  while (steps.length > 0 && steps[steps.length - 1].kind === 'rest') steps.pop()

  // A rest auto-advances when the next work step is auto.
  return steps.map((s, index): Step => {
    const next = steps[index + 1]
    const auto = s.kind === 'work' ? Boolean(s.auto) : Boolean(next && next.kind === 'work' && next.auto)
    return stripUndefined({ ...s, index, auto })
  })
}

/** Planned work seconds for one step (estimates for rep/distance/climb sets). */
export function estimateStepSec(step: Step): number {
  if (step.kind === 'rest') return step.durationSec ?? 0
  return estimateWorkSec(step.mode, step.planned)
}

export function estimateWorkSec(mode: TrackingMode, planned: Pick<PlannedSet, 'reps' | 'durationSec' | 'distanceM' | 'attempts'>): number {
  if (planned.durationSec && planned.durationSec > 0) return planned.durationSec
  switch (mode) {
    case 'weighted':
    case 'reps':
      return Math.max(MIN_REP_SET_SEC, (planned.reps ?? 0) * SEC_PER_REP)
    case 'distance':
      return Math.round((planned.distanceM ?? 0) * SEC_PER_METER)
    case 'climb':
      return Math.max(1, planned.attempts ?? 1) * CLIMB_ATTEMPT_SEC
    case 'duration':
    case 'hold':
      return 0
  }
}

/** Estimated total duration: work targets + rests (rep sets use an estimate). */
export function estimateDurationSec(items: WorkoutItem[], exercisesById: ExercisesById): number {
  return buildTimeline(items, exercisesById).reduce((sum, step) => sum + estimateStepSec(step), 0)
}

function inferMode(set: PlannedSet): TrackingMode {
  if (set.weightKg !== undefined) return 'weighted'
  if (set.distanceM !== undefined) return 'distance'
  if (set.durationSec !== undefined) return 'duration'
  if (set.grade !== undefined) return 'climb'
  return 'reps'
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
}
