import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../test/db'
import { db } from './db'
import { createExercise, deleteExercise, getExercise, getExercisesById, listExercises, updateExercise } from './exercises'
import { getRow, listRows, listRowsWhere } from './repo'

beforeEach(resetDb)

describe('repo helpers (through exercises)', () => {
  it('insert stamps uuid, timestamps, deletedAt null, dirty 1 and applies defaults', async () => {
    const ex = await createExercise({ name: 'Squat', mode: 'weighted' })
    expect(ex.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(ex).toMatchObject({ deletedAt: null, dirty: 1, category: 'Other', loadIncrementKg: 2.5, tags: [], perSide: false, maxWeightKg: null, videoUrl: null })
    expect(ex.createdAt).toBe(ex.updatedAt)
    expect(await db.exercises.get(ex.id)).toEqual(ex)
  })

  it('update stamps updatedAt and dirty again', async () => {
    const ex = await createExercise({ name: 'Squat', mode: 'weighted' })
    await db.exercises.update(ex.id, { dirty: 0 }) // as if synced
    await new Promise((r) => setTimeout(r, 5))
    await updateExercise(ex.id, { maxWeightKg: 120 })
    const saved = await getExercise(ex.id)
    expect(saved?.maxWeightKg).toBe(120)
    expect(saved?.dirty).toBe(1)
    expect(saved!.updatedAt > ex.updatedAt).toBe(true)
    expect(saved!.createdAt).toBe(ex.createdAt)
  })

  it('update of a missing row throws', async () => {
    await expect(updateExercise('nope', { name: 'x' })).rejects.toThrow(/not found/)
  })

  it('soft delete keeps the row but hides it from every read', async () => {
    const a = await createExercise({ name: 'A', mode: 'reps' })
    const b = await createExercise({ name: 'B', mode: 'reps' })
    await db.exercises.update(a.id, { dirty: 0 })
    await deleteExercise(a.id)
    const raw = await db.exercises.get(a.id)
    expect(raw?.deletedAt).not.toBeNull()
    expect(raw?.dirty).toBe(1)
    expect(await getExercise(a.id)).toBeUndefined()
    expect((await listExercises()).map((e) => e.id)).toEqual([b.id])
    expect(Object.keys(await getExercisesById())).toEqual([b.id])
    expect(await getRow(db.exercises, a.id)).toBeUndefined()
    expect((await listRows(db.exercises)).length).toBe(1)
    expect((await listRowsWhere(db.exercises, 'mode', 'reps')).length).toBe(1)
  })

  it('getRow handles empty ids; lists are sorted by name', async () => {
    expect(await getExercise(undefined)).toBeUndefined()
    await createExercise({ name: 'Zercher', mode: 'weighted' })
    await createExercise({ name: 'Bench', mode: 'weighted' })
    expect((await listExercises()).map((e) => e.name)).toEqual(['Bench', 'Zercher'])
  })
})
