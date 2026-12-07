import { beforeEach, describe, expect, it } from 'vitest'
import { getSession, listSetLogsForSession, startSession, createExercise, createWorkout, getExercisesById } from '@/db'
import { buildTimeline, newBlock, newPlannedSet } from '@/domain'
import { resetDb } from '@/test/db'
import { catchUp, reduce, startPlayer } from './machine'
import { persistPlayer } from './persist'

beforeEach(resetDb)

const T0 = Date.UTC(2026, 11, 7, 9, 0, 0)

async function setup() {
  const bike = await createExercise({ name: 'Bike', mode: 'duration' })
  const squat = await createExercise({ name: 'Squat', mode: 'weighted', maxWeightKg: 100 })
  const workout = await createWorkout({
    name: 'Mixed',
    items: [
      newBlock(bike.id, { sets: [newPlannedSet('work', { durationSec: 20 }), newPlannedSet('work', { durationSec: 20 })], restBetweenSetsSec: 10, restAfterSec: 30, activeRest: true, restIntensity: 'easy' }),
      newBlock(squat.id, { sets: [newPlannedSet('work', { reps: 5, weightKg: 80 })], restAfterSec: 0 }),
    ],
  })
  const sessionId = await startSession({ workoutId: workout.id })
  const session = (await getSession(sessionId))!
  const timeline = buildTimeline(session.items, await getExercisesById())
  return { sessionId, timeline, squat }
}

describe('persistPlayer', () => {
  it('writes the state and one SetLog per finished work step, filling restSec when the rest ends', async () => {
    const { sessionId, timeline } = await setup()
    const r = catchUp(startPlayer(T0), timeline, T0 + 55_000) // W 0–20, R 20–30, W 30–50, R(after) 50–80
    await persistPlayer(sessionId, r.state, r.effects, timeline)

    expect((await getSession(sessionId))!.player).toMatchObject({ stepIndex: 3, stepStartedAtMs: T0 + 50_000 })
    const logs = await listSetLogsForSession(sessionId)
    expect(logs.map((l) => [l.order, l.workSec, l.restSec, l.skipped, l.actual.durationSec])).toEqual([
      [0, 20, 10, false, 20],
      [2, 20, null, false, 20],
    ])
    expect(logs[0]).toMatchObject({ startedAt: new Date(T0).toISOString(), completedAt: new Date(T0 + 20_000).toISOString(), round: 1, setType: 'work', mode: 'duration' })
  })

  it('is idempotent: re-applying the same effects (reload race) does not duplicate logs', async () => {
    const { sessionId, timeline } = await setup()
    const r = catchUp(startPlayer(T0), timeline, T0 + 25_000)
    await persistPlayer(sessionId, r.state, r.effects, timeline)
    await persistPlayer(sessionId, r.state, r.effects, timeline)
    expect(await listSetLogsForSession(sessionId)).toHaveLength(1)
  })

  it('a redone set updates its log; bulk skips never overwrite a logged set', async () => {
    const { sessionId, timeline } = await setup()
    let r = catchUp(startPlayer(T0), timeline, T0 + 21_000)
    await persistPlayer(sessionId, r.state, r.effects, timeline)
    // Back to set 1, redo it partially, then skip the block from there.
    r = reduce(r.state, { type: 'previous' }, timeline, T0 + 22_000)
    await persistPlayer(sessionId, r.state, r.effects, timeline)
    r = reduce(r.state, { type: 'skipBlock' }, timeline, T0 + 27_000)
    await persistPlayer(sessionId, r.state, r.effects, timeline)
    const logs = await listSetLogsForSession(sessionId)
    expect(logs.map((l) => [l.order, l.skipped, l.workSec])).toEqual([
      [0, true, 5], // current set when skipping the block: marked skipped
      [2, true, 0],
    ])
    expect(timeline[r.state.stepIndex].mode).toBe('weighted')
  })
})
