import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../db/db'
import { createExercise, deleteExercise, updateExercise } from '../../db/exercises'
import { seedIfEmpty } from '../../db/seed'
import { SEED_IDS, SEED_WORKOUT_NAME } from '../../domain/seed'
import { resetDb } from '../../test/db'
import { makeLog } from '../../test/factories'
import { buildExport, buildSetLogsCsv, CSV_COLUMNS, importExport, ImportError, parseExport } from './backup'

beforeEach(resetDb)

describe('JSON export / import', () => {
  it('exports every table (deleted rows included, no dirty flag) with the seeded workout', async () => {
    await seedIfEmpty()
    const ex = await createExercise({ name: 'Temp', mode: 'reps' })
    await deleteExercise(ex.id)
    const file = await buildExport()
    expect(file.format).toBe('workout-app-export')
    expect(file.tables.workouts.map((w) => w.name)).toContain(SEED_WORKOUT_NAME)
    expect(file.tables.exercises.find((e) => e.id === ex.id)?.deletedAt).not.toBeNull()
    expect(file.tables.exercises[0]).not.toHaveProperty('dirty')
    expect(Object.keys(file.tables).sort()).toEqual(['exercises', 'media', 'scheduleOverrides', 'scheduleRules', 'sessions', 'setLogs', 'workouts'])
  })

  it('round-trips into an empty database and marks rows dirty', async () => {
    await seedIfEmpty()
    const text = JSON.stringify(await buildExport())
    await resetDb()
    const result = await importExport(parseExport(text))
    expect(result.added).toBeGreaterThan(10)
    expect(result.updated + result.skipped).toBe(0)
    const w = await db.workouts.get(SEED_IDS.firstWorkout)
    expect(w?.name).toBe(SEED_WORKOUT_NAME)
    expect(w?.dirty).toBe(1)
    // Importing the same file again changes nothing.
    const again = await importExport(parseExport(text))
    expect(again.added + again.updated).toBe(0)
  })

  it('merges by id: newest updatedAt wins in both directions', async () => {
    const a = await createExercise({ name: 'Old name', mode: 'reps' })
    const b = await createExercise({ name: 'Mine is newer', mode: 'reps' })
    const file = await buildExport()
    const exported = file.tables.exercises
    const later = new Date(Date.now() + 60_000).toISOString()
    exported.find((e) => e.id === a.id)!.name = 'Imported newer'
    exported.find((e) => e.id === a.id)!.updatedAt = later
    exported.find((e) => e.id === b.id)!.name = 'Imported older'
    exported.find((e) => e.id === b.id)!.updatedAt = '2020-01-01T00:00:00.000Z'
    await updateExercise(b.id, { name: 'Mine is newer' })

    const result = await importExport(parseExport(JSON.stringify(file)))
    expect(result).toEqual({ added: 0, updated: 1, skipped: 1 })
    expect((await db.exercises.get(a.id))?.name).toBe('Imported newer')
    expect((await db.exercises.get(a.id))?.updatedAt).toBe(later)
    expect((await db.exercises.get(b.id))?.name).toBe('Mine is newer')
  })

  it('rejects files that are not exports', () => {
    expect(() => parseExport('nope')).toThrow(ImportError)
    expect(() => parseExport('{"hello":1}')).toThrow(/not a Workout export/)
    expect(() => parseExport(JSON.stringify({ format: 'workout-app-export', version: 1, tables: { exercises: [{ name: 'x' }] } }))).toThrow(/no valid id/)
  })
})

describe('CSV export', () => {
  it('joins set logs with exercise and session names, skips deleted, escapes cells', async () => {
    await seedIfEmpty()
    await db.sessions.bulkPut([
      { id: 's1', createdAt: '', updatedAt: '', deletedAt: null, dirty: 0, workoutId: null, workoutName: 'Leg day, "heavy"', items: [], status: 'done', startedAt: '2026-12-07T09:00:00.000Z', endedAt: null, plannedDate: null, note: '', player: null },
      { id: 's2', createdAt: '', updatedAt: '', deletedAt: '2026-12-08T00:00:00.000Z', dirty: 0, workoutId: null, workoutName: 'Deleted', items: [], status: 'done', startedAt: '2026-12-08T09:00:00.000Z', endedAt: null, plannedDate: null, note: '', player: null },
    ])
    await db.setLogs.bulkPut([
      makeLog({ id: 'l2', sessionId: 's1', exerciseId: SEED_IDS.airbike, order: 2, mode: 'duration', planned: { durationSec: 240 }, actual: { distanceM: 1000, calories: 60 }, note: 'tough\nlast set' }),
      makeLog({ id: 'l1', sessionId: 's1', exerciseId: SEED_IDS.elliptical, order: 1, mode: 'duration' }),
      makeLog({ id: 'l3', sessionId: 's2', exerciseId: SEED_IDS.airbike }),
      makeLog({ id: 'l4', sessionId: 's1', exerciseId: SEED_IDS.airbike, deletedAt: '2026-12-07T10:00:00.000Z' }),
    ])
    const csv = await buildSetLogsCsv()
    const lines = csv.trimEnd().split('\r\n')
    expect(lines[0]).toBe(CSV_COLUMNS.join(','))
    expect(csv).toContain('2026-12-07,"Leg day, ""heavy""",Elliptical,duration')
    expect(csv).toContain('"tough\nlast set"')
    expect(csv).not.toContain('Deleted')
    expect(csv).not.toContain(',l4\r\n')
    const header = lines[0].split(',')
    // order respected: l1 before l2
    expect(csv.indexOf(',l1\r\n')).toBeLessThan(csv.indexOf(',l2\r\n'))
    expect(header).toContain('actual_distance_m')
  })
})
