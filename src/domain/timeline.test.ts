import { describe, expect, it } from 'vitest'
import { seedExercises, seedFirstWorkout } from './seed'
import { buildTimeline, estimateDurationSec, MIN_REP_SET_SEC, SEC_PER_REP } from './timeline'
import type { Block, Exercise, Group, PlannedSet } from './types'

const ex = (id: string, mode: Exercise['mode'], name = id) => ({ [id]: { name, mode } })
const exercises = {
  ...ex('squat', 'weighted', 'Squat'),
  ...ex('pullup', 'reps', 'Pull-up'),
  ...ex('bike', 'duration', 'Bike'),
  ...ex('plank', 'hold', 'Plank'),
  ...ex('row', 'distance', 'Row'),
}

let n = 0
const set = (values: Partial<PlannedSet> = {}): PlannedSet => ({ id: `set${++n}`, type: 'work', ...values })
const block = (id: string, exerciseId: string, values: Partial<Block> = {}): Block => ({
  kind: 'block',
  id,
  exerciseId,
  note: '',
  sets: [set({ reps: 5 })],
  restBetweenSetsSec: 0,
  restAfterSec: 0,
  activeRest: false,
  restIntensity: '',
  progression: null,
  ...values,
})
const group = (values: Partial<Group> & { blocks: Block[] }): Group => ({
  kind: 'group',
  id: 'g1',
  name: 'Superset',
  rounds: 3,
  restBetweenRoundsSec: 0,
  ...values,
})
const shape = (steps: ReturnType<typeof buildTimeline>) =>
  steps.map((s) => (s.kind === 'work' ? `${s.blockId}:${s.setNumber}/r${s.round}` : `rest(${s.restKind},${s.durationSec})`))

describe('buildTimeline — plain blocks', () => {
  it('puts rest between sets and after the block, none at the very end', () => {
    const steps = buildTimeline(
      [
        block('A', 'squat', { sets: [set({ reps: 5 }), set({ reps: 5 }), set({ reps: 5 })], restBetweenSetsSec: 120, restAfterSec: 180 }),
        block('B', 'pullup', { sets: [set({ reps: 8 }), set({ reps: 8 })], restBetweenSetsSec: 90, restAfterSec: 60 }),
      ],
      exercises,
    )
    expect(shape(steps)).toEqual([
      'A:1/r1',
      'rest(betweenSets,120)',
      'A:2/r1',
      'rest(betweenSets,120)',
      'A:3/r1',
      'rest(afterBlock,180)',
      'B:1/r1',
      'rest(betweenSets,90)',
      'B:2/r1',
    ])
    expect(steps.map((s) => s.index)).toEqual(steps.map((_, i) => i))
  })

  it('omits zero-second rests', () => {
    const steps = buildTimeline([block('A', 'squat', { sets: [set(), set()], restBetweenSetsSec: 0, restAfterSec: 0 }), block('B', 'squat')], exercises)
    expect(shape(steps)).toEqual(['A:1/r1', 'A:2/r1', 'B:1/r1'])
  })

  it('fills work step fields from the exercise and planned set', () => {
    const [work, rest] = buildTimeline(
      [block('A', 'squat', { sets: [set({ id: 's1', type: 'warmup', reps: 10, weightKg: 40, pctOfMax: 40 }), set()], restBetweenSetsSec: 60 })],
      exercises,
    )
    expect(work).toMatchObject({
      kind: 'work',
      label: 'Squat',
      mode: 'weighted',
      setType: 'warmup',
      setNumber: 1,
      setCount: 2,
      round: 1,
      rounds: 1,
      planned: { reps: 10, weightKg: 40 },
      auto: false,
    })
    expect(work.planned).not.toHaveProperty('pctOfMax')
    expect(rest).toMatchObject({ kind: 'rest', label: 'Rest', setId: 's1', blockId: 'A', exerciseId: 'squat', auto: false })
  })

  it('marks active rest with its intensity label', () => {
    const steps = buildTimeline(
      [block('A', 'bike', { sets: [set({ durationSec: 60 }), set({ durationSec: 60 })], restBetweenSetsSec: 30, activeRest: true, restIntensity: 'easy pedalling' })],
      exercises,
    )
    expect(steps[1]).toMatchObject({ kind: 'rest', active: true, intensity: 'easy pedalling', label: 'Active rest' })
  })

  it('handles an unknown exercise and an empty workout', () => {
    expect(buildTimeline([], exercises)).toEqual([])
    const [step] = buildTimeline([block('A', 'missing', { sets: [set({ durationSec: 30 })] })], exercises)
    expect(step).toMatchObject({ label: 'Unknown exercise', mode: 'duration', auto: true })
  })
})

describe('buildTimeline — groups with rounds', () => {
  const superset = group({
    rounds: 3,
    restBetweenRoundsSec: 120,
    blocks: [block('A1', 'squat', { restAfterSec: 15 }), block('A2', 'pullup', { restAfterSec: 240 })],
  })

  it('repeats the blocks per round with rest between rounds and after the group', () => {
    const steps = buildTimeline([superset, block('C', 'plank', { sets: [set({ durationSec: 30 })] })], exercises)
    expect(shape(steps)).toEqual([
      'A1:1/r1',
      'rest(afterBlock,15)',
      'A2:1/r1',
      'rest(betweenRounds,120)',
      'A1:1/r2',
      'rest(afterBlock,15)',
      'A2:1/r2',
      'rest(betweenRounds,120)',
      'A1:1/r3',
      'rest(afterBlock,15)',
      'A2:1/r3',
      'rest(afterBlock,240)',
      'C:1/r1',
    ])
    expect(steps.filter((s) => s.kind === 'work').every((s) => s.blockId === 'C' || s.rounds === 3)).toBe(true)
    expect(steps.find((s) => s.restKind === 'betweenRounds')?.label).toBe('Rest between rounds')
  })

  it('runs all sets of each block inside a round, with rest between sets', () => {
    const g = group({ rounds: 2, restBetweenRoundsSec: 60, blocks: [block('A', 'squat', { sets: [set(), set()], restBetweenSetsSec: 30, restAfterSec: 10 })] })
    expect(shape(buildTimeline([g], exercises))).toEqual([
      'A:1/r1',
      'rest(betweenSets,30)',
      'A:2/r1',
      'rest(betweenRounds,60)',
      'A:1/r2',
      'rest(betweenSets,30)',
      'A:2/r2',
    ])
  })

  it('treats rounds < 1 as one round', () => {
    expect(shape(buildTimeline([group({ rounds: 0, blocks: [block('A', 'squat')] })], exercises))).toEqual(['A:1/r1'])
  })
})

describe('buildTimeline — auto flags', () => {
  it('work is auto only for duration/hold sets with a duration', () => {
    const steps = buildTimeline(
      [
        block('bike', 'bike', { sets: [set({ durationSec: 60 })] }),
        block('bikeNoTime', 'bike', { sets: [set({ distanceM: 1000 })] }),
        block('plank', 'plank', { sets: [set({ durationSec: 45 })] }),
        block('row', 'row', { sets: [set({ distanceM: 2000, durationSec: 480 })] }),
        block('squat', 'squat', { sets: [set({ reps: 5 })] }),
      ],
      exercises,
    )
    expect(steps.map((s) => [s.blockId, s.auto])).toEqual([
      ['bike', true],
      ['bikeNoTime', false],
      ['plank', true],
      ['row', false],
      ['squat', false],
    ])
  })

  it('rest is auto when the next work step is auto (any rest kind)', () => {
    const steps = buildTimeline(
      [
        block('A', 'bike', { sets: [set({ durationSec: 60 }), set({ durationSec: 60 })], restBetweenSetsSec: 30, restAfterSec: 60 }),
        block('B', 'squat', { sets: [set({ reps: 5 })], restAfterSec: 90 }),
        group({ rounds: 2, restBetweenRoundsSec: 45, blocks: [block('P', 'plank', { sets: [set({ durationSec: 30 })], restAfterSec: 20 })] }),
      ],
      exercises,
    )
    const rests = steps.filter((s) => s.kind === 'rest').map((s) => [s.restKind, s.auto])
    expect(rests).toEqual([
      ['betweenSets', true], // → bike (auto)
      ['afterBlock', false], // → squat (not auto)
      ['afterBlock', true], // → plank (auto)
      ['betweenRounds', true], // → plank round 2 (auto)
    ])
  })

  it('seeded "Elliptical + Norwegian 4×4" flattens into a fully auto-advancing timeline', () => {
    const byId = Object.fromEntries(seedExercises.map((e) => [e.id, e]))
    const steps = buildTimeline(seedFirstWorkout.items, byId)
    expect(steps.map((s) => (s.kind === 'work' ? `${s.label} ${s.durationSec}` : `rest ${s.durationSec}`))).toEqual([
      'Elliptical 3600',
      'Airbike 600',
      'Airbike 240',
      'rest 180',
      'Airbike 240',
      'rest 180',
      'Airbike 240',
      'rest 180',
      'Airbike 240',
      'Airbike 300',
    ])
    expect(steps.every((s) => s.auto)).toBe(true)
    expect(steps.filter((s) => s.kind === 'rest').every((s) => s.active && s.intensity === 'Easy pedalling')).toBe(true)
    expect(steps[0].intensity).toBe('Easy, zone 2')
    expect(steps[2].intensity).toBe('85–95 % HRmax')
    expect(estimateDurationSec(seedFirstWorkout.items, byId)).toBe(100 * 60) // ~1 h 40
  })
})

describe('estimateDurationSec', () => {
  it('sums work targets and rests, estimating rep sets', () => {
    const items = [
      block('A', 'squat', { sets: [set({ reps: 5 }), set({ reps: 12 })], restBetweenSetsSec: 120, restAfterSec: 60 }),
      block('B', 'bike', { sets: [set({ durationSec: 600 })] }),
    ]
    expect(estimateDurationSec(items, exercises)).toBe(MIN_REP_SET_SEC + 12 * SEC_PER_REP + 120 + 60 + 600)
  })
  it('multiplies group content by rounds', () => {
    const g = group({ rounds: 3, restBetweenRoundsSec: 60, blocks: [block('P', 'plank', { sets: [set({ durationSec: 30 })] })] })
    expect(estimateDurationSec([g], exercises)).toBe(3 * 30 + 2 * 60)
  })
})
