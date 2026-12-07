// First-launch seeding (data lives in domain/seed.ts).
import { seedExercises, seedFirstWorkout, seedOverrides } from '../domain/seed'
import { DEFAULT_CATEGORIES } from '../domain/types'
import { db } from './db'

/**
 * Seed the starter exercises, the first workout and its one-off plan if the
 * database has never been seeded and holds no exercises. Idempotent
 * (deterministic ids, bulkPut). Returns true when it seeded.
 */
export async function seedIfEmpty(): Promise<boolean> {
  return db.transaction('rw', [db.exercises, db.workouts, db.scheduleOverrides, db.kv], async () => {
    if (await db.kv.get('seededAt')) return false
    const empty = (await db.exercises.count()) === 0
    if (empty) {
      await db.exercises.bulkPut(seedExercises)
      await db.workouts.bulkPut([seedFirstWorkout])
      await db.scheduleOverrides.bulkPut(seedOverrides)
      if (!(await db.kv.get('categories'))) await db.kv.put({ key: 'categories', value: DEFAULT_CATEGORIES })
    }
    await db.kv.put({ key: 'seededAt', value: new Date().toISOString() })
    return empty
  })
}
