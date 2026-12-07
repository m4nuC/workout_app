import { useLiveQuery } from 'dexie-react-hooks'
import type { Exercise, RowData, TrackingMode } from '../domain/types'
import { db } from './db'
import { getRow, insertRow, listRows, softDeleteRow, updateRow } from './repo'

export type ExerciseInput = Partial<RowData<Exercise>> & { name: string; mode: TrackingMode; id?: string }

/** Defaults for a new exercise (category Other, increment 2.5 kg, …). */
export function exerciseDefaults(input: ExerciseInput): RowData<Exercise> & { id?: string } {
  return {
    category: 'Other',
    description: '',
    tags: [],
    videoUrl: null,
    maxWeightKg: null,
    loadIncrementKg: 2.5,
    perSide: false,
    ...input,
  }
}

const byName = (a: Exercise, b: Exercise) => a.name.localeCompare(b.name)

export async function listExercises(): Promise<Exercise[]> {
  return (await listRows(db.exercises)).sort(byName)
}

export function getExercise(id: string | null | undefined): Promise<Exercise | undefined> {
  return getRow(db.exercises, id)
}

export function createExercise(input: ExerciseInput): Promise<Exercise> {
  return insertRow(db.exercises, exerciseDefaults(input))
}

export function updateExercise(id: string, changes: Partial<RowData<Exercise>>): Promise<void> {
  return updateRow(db.exercises, id, changes)
}

export function deleteExercise(id: string): Promise<void> {
  return softDeleteRow(db.exercises, id)
}

/** All exercises keyed by id (live ones). Handy for buildTimeline(). */
export async function getExercisesById(): Promise<Record<string, Exercise>> {
  return Object.fromEntries((await listRows(db.exercises)).map((e) => [e.id, e]))
}

// Hooks return undefined while loading.
export function useExercises(): Exercise[] | undefined {
  return useLiveQuery(listExercises, [])
}

export function useExercise(id: string | null | undefined): Exercise | undefined {
  return useLiveQuery(() => getExercise(id), [id])
}

export function useExercisesById(): Record<string, Exercise> | undefined {
  return useLiveQuery(getExercisesById, [])
}
