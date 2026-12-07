import { beforeEach, describe, expect, it } from 'vitest'
import { SEED_IDS, SEED_WORKOUT_NAME } from '../domain/seed'
import { resetDb } from '../test/db'
import { db } from './db'
import { createExercise, listExercises } from './exercises'
import { getKv } from './kv'
import { listOccurrences } from './schedule'
import { seedIfEmpty } from './seed'
import { getWorkout, listWorkouts } from './workouts'

beforeEach(resetDb)

describe('seedIfEmpty', () => {
  it('seeds starter exercises, the first workout and its one-off plan', async () => {
    expect(await seedIfEmpty()).toBe(true)
    expect((await listExercises()).map((e) => e.name)).toContain('Elliptical')
    expect((await getWorkout(SEED_IDS.firstWorkout))?.name).toBe(SEED_WORKOUT_NAME)
    expect(await listOccurrences('2026-12-07', '2026-12-07')).toEqual([
      { date: '2026-12-07', workoutId: SEED_IDS.firstWorkout, ruleId: null, overrideId: SEED_IDS.firstWorkoutOneOff },
    ])
    expect(await getKv('seededAt')).toBeTypeOf('string')
    expect(await getKv('categories')).toContain('Climbing')
  })

  it('runs only once, even if the user deletes everything afterwards', async () => {
    await seedIfEmpty()
    await db.workouts.clear()
    await db.exercises.clear()
    expect(await seedIfEmpty()).toBe(false)
    expect(await listWorkouts()).toEqual([])
  })

  it('does not seed a database that already has exercises (e.g. pulled by sync)', async () => {
    await createExercise({ name: 'Mine', mode: 'reps' })
    expect(await seedIfEmpty()).toBe(false)
    expect(await listWorkouts()).toEqual([])
  })

  it('is safe to call concurrently', async () => {
    await Promise.all([seedIfEmpty(), seedIfEmpty()])
    expect(await listWorkouts()).toHaveLength(1)
  })
})
