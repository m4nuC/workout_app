// Cross-feature entry points (features never import each other).
import { useLiveQuery } from 'dexie-react-hooks'
import { generateSets } from '../domain/progression'
import type { Block, Session, WorkoutItem } from '../domain/types'
import { db } from './db'
import { getExercisesById } from './exercises'
import { insertRow, listRowsWhere } from './repo'
import { getWorkout } from './workouts'

/**
 * Create an active session and return its id; the caller navigates to
 * `/play/:id`. With a workoutId the session gets a frozen snapshot of the
 * workout (weighted blocks with a progression are regenerated from the
 * exercise's current max, keeping overridden sets). Without one it is an empty
 * ad-hoc session.
 */
export async function startSession(options: { workoutId?: string; plannedDate?: string } = {}): Promise<string> {
  let workoutName = 'Quick workout'
  let items: WorkoutItem[] = []
  if (options.workoutId) {
    const workout = await getWorkout(options.workoutId)
    if (!workout) throw new Error(`Workout ${options.workoutId} not found`)
    workoutName = workout.name
    const exercises = await getExercisesById()
    const refresh = (block: Block): Block => {
      const ex = exercises[block.exerciseId]
      if (!block.progression || !ex || ex.mode !== 'weighted') return block
      return { ...block, sets: generateSets(block.progression, ex.maxWeightKg, ex.loadIncrementKg, block.sets) }
    }
    items = structuredClone(workout.items).map((item) =>
      item.kind === 'group' ? { ...item, blocks: item.blocks.map(refresh) } : refresh(item),
    )
  }
  const session = await insertRow<Session>(db.sessions, {
    workoutId: options.workoutId ?? null,
    workoutName,
    items,
    status: 'active',
    startedAt: new Date().toISOString(),
    endedAt: null,
    plannedDate: options.plannedDate ?? null,
    note: '',
    player: null,
  })
  return session.id
}

/** The most recently started session still in progress, if any. */
export async function getActiveSession(): Promise<Session | undefined> {
  const active = await listRowsWhere(db.sessions, 'status', 'active')
  return active.sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
}

/** undefined while loading, null when no session is in progress. */
export function useActiveSession(): Session | null | undefined {
  return useLiveQuery(async () => (await getActiveSession()) ?? null, [])
}
