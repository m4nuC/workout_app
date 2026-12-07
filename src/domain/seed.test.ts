import { describe, expect, it } from 'vitest'
import { occurrences } from './schedule'
import { SEED_IDS, SEED_ONE_OFF_DATE, SEED_WORKOUT_NAME, seedExercises, seedFirstWorkout, seedOverrides } from './seed'
import { allBlocks } from './workout'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('seed', () => {
  it('has unique, valid, deterministic uuids', () => {
    const ids = [...seedExercises.map((e) => e.id), seedFirstWorkout.id, ...seedOverrides.map((o) => o.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => UUID.test(id))).toBe(true)
    expect(SEED_IDS.firstWorkout).toBe('5eed0001-0000-4000-8000-000000000001')
  })

  it('starter exercises include Elliptical and Airbike (duration) and cover every mode', () => {
    const elliptical = seedExercises.find((e) => e.id === SEED_IDS.elliptical)
    expect(elliptical).toMatchObject({ name: 'Elliptical', mode: 'duration', deletedAt: null })
    expect(seedExercises.find((e) => e.id === SEED_IDS.airbike)?.mode).toBe('duration')
    expect(new Set(seedExercises.map((e) => e.mode))).toEqual(new Set(['weighted', 'reps', 'distance', 'duration', 'hold', 'climb']))
    expect(seedExercises.every((e) => e.loadIncrementKg === 2.5 && Array.isArray(e.tags))).toBe(true)
  })

  it('first workout matches SPEC §8', () => {
    expect(seedFirstWorkout.name).toBe(SEED_WORKOUT_NAME)
    const blocks = allBlocks(seedFirstWorkout.items)
    expect(blocks.map((b) => [b.exerciseId, b.sets.length, b.sets[0].durationSec, b.sets[0].intensity])).toEqual([
      [SEED_IDS.elliptical, 1, 3600, 'Easy, zone 2'],
      [SEED_IDS.airbike, 1, 600, 'Easy, building'],
      [SEED_IDS.airbike, 4, 240, '85–95 % HRmax'],
      [SEED_IDS.airbike, 1, 300, 'Easy'],
    ])
    expect(blocks[2]).toMatchObject({ restBetweenSetsSec: 180, activeRest: true, restIntensity: 'Easy pedalling' })
    const setIds = blocks.flatMap((b) => b.sets.map((s) => s.id))
    expect(new Set(setIds).size).toBe(setIds.length)
  })

  it('plans the first workout once on 2026-12-07', () => {
    const occ = occurrences([], seedOverrides, '2026-12-01', '2026-12-31')
    expect(occ).toEqual([{ date: SEED_ONE_OFF_DATE, workoutId: SEED_IDS.firstWorkout, ruleId: null, overrideId: SEED_IDS.firstWorkoutOneOff }])
  })
})
