import { beforeEach, describe, expect, it } from 'vitest'
import { defaultConfig } from '../domain/progression'
import { allBlocks, newBlock, newGroup, newPlannedSet } from '../domain/workout'
import { resetDb } from '../test/db'
import { getActiveSession, startSession } from './actions'
import { db } from './db'
import { createExercise, updateExercise } from './exercises'
import { getCategories, getKv, setKv } from './kv'
import { addMedia, deleteMedia, getMediaBlob, listMedia } from './media'
import { createOverride, createRule, deleteRule, listOccurrences, listOverrides } from './schedule'
import { deleteSession, finishSession, getSession, listSessions, updateSession } from './sessions'
import { addSetLog, getLastPerformance, listSetLogsForExercise, listSetLogsForSession, type SetLogInput } from './setLogs'
import { createWorkout, deleteWorkout, duplicateWorkout, getWorkout, listWorkouts, saveWorkout } from './workouts'

beforeEach(resetDb)

const logInput = (values: Partial<SetLogInput>): SetLogInput => ({
  sessionId: 's',
  exerciseId: 'e',
  blockId: 'b',
  setId: 'x',
  round: 1,
  order: 0,
  setType: 'work',
  mode: 'weighted',
  planned: {},
  actual: {},
  workSec: 30,
  restSec: null,
  startedAt: '2026-12-01T10:00:00.000Z',
  completedAt: '2026-12-01T10:00:30.000Z',
  skipped: false,
  note: '',
  ...values,
})

describe('workouts', () => {
  it('create, save, list, delete', async () => {
    const w = await createWorkout({ name: 'Strength A' })
    expect(w).toMatchObject({ note: '', items: [], dirty: 1 })
    await saveWorkout({ ...w, items: [newBlock('ex')] })
    expect((await getWorkout(w.id))?.items).toHaveLength(1)
    expect((await listWorkouts()).map((x) => x.name)).toEqual(['Strength A'])
    await deleteWorkout(w.id)
    expect(await listWorkouts()).toEqual([])
  })

  it('duplicate copies with fresh ids', async () => {
    const block = newBlock('ex', { sets: [newPlannedSet('work', { reps: 5 })] })
    const w = await createWorkout({ name: 'A', note: 'n', items: [block, newGroup({ blocks: [newBlock('ex2')] })] })
    const copy = await duplicateWorkout(w.id)
    expect(copy).toMatchObject({ name: 'A (copy)', note: 'n' })
    expect(copy.id).not.toBe(w.id)
    const [orig, dup] = [allBlocks(w.items), allBlocks(copy.items)]
    expect(dup.map((b) => b.exerciseId)).toEqual(orig.map((b) => b.exerciseId))
    expect(dup[0].id).not.toBe(orig[0].id)
    expect(dup[0].sets[0].id).not.toBe(orig[0].sets[0].id)
    expect(copy.items[1].id).not.toBe(w.items[1].id)
  })
})

describe('sessions + actions', () => {
  it('startSession snapshots the workout (template unchanged) and is the active session', async () => {
    const w = await createWorkout({ name: 'Bike', items: [newBlock('ex', { sets: [newPlannedSet('work', { durationSec: 60 })] })] })
    const id = await startSession({ workoutId: w.id, plannedDate: '2026-12-07' })
    const s = await getSession(id)
    expect(s).toMatchObject({ workoutId: w.id, workoutName: 'Bike', status: 'active', endedAt: null, plannedDate: '2026-12-07', note: '', player: null })
    expect(s?.items).toEqual(w.items)
    await updateSession(id, { items: [] })
    expect((await getWorkout(w.id))?.items).toHaveLength(1)
    expect((await getActiveSession())?.id).toBe(id)
  })

  it('startSession without workout creates an empty ad-hoc session', async () => {
    const s = await getSession(await startSession())
    expect(s).toMatchObject({ workoutId: null, items: [], status: 'active', plannedDate: null })
  })

  it('startSession regenerates weighted progression sets from the current max, keeping overrides', async () => {
    const ex = await createExercise({ name: 'Squat', mode: 'weighted', maxWeightKg: 100 })
    const sets = [
      newPlannedSet('work', { reps: 10, weightKg: 70 }),
      newPlannedSet('work', { reps: 8, weightKg: 77.5, overridden: true }),
      newPlannedSet('work', { reps: 6, weightKg: 80 }),
      newPlannedSet('work', { reps: 4, weightKg: 85 }),
    ]
    const w = await createWorkout({ name: 'S', items: [newBlock(ex.id, { sets, progression: defaultConfig('progressive') })] })
    await updateExercise(ex.id, { maxWeightKg: 110 })
    const s = await getSession(await startSession({ workoutId: w.id }))
    const got = allBlocks(s!.items)[0].sets
    expect(got.map((x) => x.weightKg)).toEqual([77.5, 77.5, 87.5, 92.5])
    expect(got.map((x) => x.id)).toEqual(sets.map((x) => x.id))
  })

  it('startSession rejects an unknown workout', async () => {
    await expect(startSession({ workoutId: 'nope' })).rejects.toThrow()
  })

  it('getActiveSession returns the latest active; finishing clears it', async () => {
    const a = await startSession()
    await new Promise((r) => setTimeout(r, 5))
    const b = await startSession()
    expect((await getActiveSession())?.id).toBe(b)
    await finishSession(b)
    expect((await getActiveSession())?.id).toBe(a)
    const done = await getSession(b)
    expect(done).toMatchObject({ status: 'done', player: null })
    expect(done?.endedAt).not.toBeNull()
    await finishSession(a, { status: 'abandoned' })
    expect(await getActiveSession()).toBeUndefined()
  })

  it('listSessions filters by local start date range, newest first', async () => {
    const mk = (startedAt: string) =>
      db.sessions.add({ id: startedAt, createdAt: startedAt, updatedAt: startedAt, deletedAt: null, dirty: 1, workoutId: null, workoutName: 'x', items: [], status: 'done', startedAt, endedAt: startedAt, plannedDate: null, note: '', player: null })
    await mk(new Date(2026, 11, 1, 12).toISOString())
    await mk(new Date(2026, 11, 5, 12).toISOString())
    await mk(new Date(2026, 11, 9, 12).toISOString())
    expect((await listSessions()).length).toBe(3)
    const inRange = await listSessions({ from: '2026-12-02', to: '2026-12-09' })
    expect(inRange.map((s) => new Date(s.startedAt).getDate())).toEqual([9, 5])
  })

  it('deleteSession soft-deletes the session and its logs', async () => {
    const id = await startSession()
    await addSetLog(logInput({ sessionId: id }))
    await deleteSession(id)
    expect(await getSession(id)).toBeUndefined()
    expect(await listSetLogsForSession(id)).toEqual([])
    expect((await db.setLogs.toArray())[0].deletedAt).not.toBeNull()
  })
})

describe('setLogs', () => {
  it('lists by session in order and by exercise newest first', async () => {
    await addSetLog(logInput({ sessionId: 's1', order: 2, completedAt: '2026-12-01T10:02:00Z' }))
    await addSetLog(logInput({ sessionId: 's1', order: 1, completedAt: '2026-12-01T10:01:00Z' }))
    await addSetLog(logInput({ sessionId: 's2', order: 1, completedAt: '2026-12-03T10:00:00Z' }))
    expect((await listSetLogsForSession('s1')).map((l) => l.order)).toEqual([1, 2])
    expect((await listSetLogsForExercise('e')).map((l) => l.sessionId)).toEqual(['s2', 's1', 's1'])
  })

  it('getLastPerformance: most recent other session with a non-skipped log', async () => {
    const older = await startSession()
    const newer = await startSession()
    const current = await startSession()
    await addSetLog(logInput({ sessionId: older, order: 2, completedAt: '2026-12-01T10:02:00Z', actual: { reps: 5 } }))
    await addSetLog(logInput({ sessionId: older, order: 1, completedAt: '2026-12-01T10:01:00Z', actual: { reps: 6 } }))
    await addSetLog(logInput({ sessionId: newer, completedAt: '2026-12-03T10:00:00Z', skipped: true }))
    await addSetLog(logInput({ sessionId: current, completedAt: '2026-12-05T10:00:00Z' }))
    const last = await getLastPerformance('e', current)
    expect(last?.session.id).toBe(older)
    expect(last?.logs.map((l) => l.actual.reps)).toEqual([6, 5])
    expect(await getLastPerformance('other')).toBeUndefined()
  })
})

describe('schedule', () => {
  it('listOccurrences combines rules and overrides', async () => {
    const rule = await createRule({ workoutId: 'A', weekdays: [1], intervalWeeks: 1, startDate: '2026-12-07', endDate: null })
    await createOverride({ date: '2026-12-14', ruleId: rule.id, action: 'replace', workoutId: 'B' })
    await createOverride({ date: '2026-12-09', ruleId: null, action: 'add', workoutId: 'C' })
    const occ = await listOccurrences('2026-12-07', '2026-12-14')
    expect(occ.map((o) => [o.date, o.workoutId])).toEqual([
      ['2026-12-07', 'A'],
      ['2026-12-09', 'C'],
      ['2026-12-14', 'B'],
    ])
    expect((await listOverrides({ from: '2026-12-10' })).map((o) => o.date)).toEqual(['2026-12-14'])
    await deleteRule(rule.id)
    expect((await listOccurrences('2026-12-07', '2026-12-14')).map((o) => o.workoutId)).toEqual(['C'])
  })
})

describe('kv', () => {
  it('gets/sets typed values; categories default', async () => {
    expect(await getKv('soundEnabled')).toBeUndefined()
    await setKv('soundEnabled', false)
    expect(await getKv('soundEnabled')).toBe(false)
    expect(await getCategories()).toContain('Strength')
    await setKv('categories', ['Mine'])
    expect(await getCategories()).toEqual(['Mine'])
  })
})

describe('media', () => {
  it('stores the blob locally and orders rows', async () => {
    const a = await addMedia('ex', new Blob(['img'], { type: 'image/jpeg' }))
    const b = await addMedia('ex', new Blob(['vid'], { type: 'video/mp4' }))
    expect(a).toMatchObject({ kind: 'image', mimeType: 'image/jpeg', sortOrder: 0, storagePath: null, dirty: 1 })
    expect(b).toMatchObject({ kind: 'video', sortOrder: 1 })
    expect((await listMedia('ex')).map((m) => m.id)).toEqual([a.id, b.id])
    const blob = await getMediaBlob(a.id)
    expect(blob?.size).toBe(3)
    await deleteMedia(a.id)
    expect((await listMedia('ex')).map((m) => m.id)).toEqual([b.id])
    expect(await getMediaBlob(a.id)).toBeUndefined()
  })
})
