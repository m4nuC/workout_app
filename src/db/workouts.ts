import { useLiveQuery } from 'dexie-react-hooks'
import type { RowData, Workout } from '../domain/types'
import { cloneItems } from '../domain/workout'
import { db } from './db'
import { getRow, insertRow, listRows, putRow, softDeleteRow, updateRow } from './repo'

export type WorkoutInput = Partial<RowData<Workout>> & { name: string; id?: string }

export async function listWorkouts(): Promise<Workout[]> {
  return (await listRows(db.workouts)).sort((a, b) => a.name.localeCompare(b.name))
}

export function getWorkout(id: string | null | undefined): Promise<Workout | undefined> {
  return getRow(db.workouts, id)
}

export function createWorkout(input: WorkoutInput): Promise<Workout> {
  return insertRow(db.workouts, { note: '', items: [], ...input })
}

export function updateWorkout(id: string, changes: Partial<RowData<Workout>>): Promise<void> {
  return updateRow(db.workouts, id, changes)
}

/** Save a whole workout (e.g. editor autosave). */
export function saveWorkout(workout: Workout): Promise<Workout> {
  return putRow(db.workouts, workout)
}

/** Copy with fresh ids for groups/blocks/sets; name gets " (copy)". */
export async function duplicateWorkout(id: string): Promise<Workout> {
  const source = await getWorkout(id)
  if (!source) throw new Error(`Workout ${id} not found`)
  return createWorkout({ name: `${source.name} (copy)`, note: source.note, items: cloneItems(source.items) })
}

export function deleteWorkout(id: string): Promise<void> {
  return softDeleteRow(db.workouts, id)
}

export function useWorkouts(): Workout[] | undefined {
  return useLiveQuery(listWorkouts, [])
}

export function useWorkout(id: string | null | undefined): Workout | undefined {
  return useLiveQuery(() => getWorkout(id), [id])
}
