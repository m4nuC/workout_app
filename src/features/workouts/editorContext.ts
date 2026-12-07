import { createContext, useContext } from 'react'
import type { Block, TrackingMode, WorkoutItem } from '@/domain'
import type { ExerciseMap } from './editorModel'

export interface EditorApi {
  items: WorkoutItem[]
  exercises: ExerciseMap
  /** Apply a pure update to the workout's items (autosaved). */
  setItems: (fn: (items: WorkoutItem[]) => WorkoutItem[]) => void
  selectedId: string | null
  select: (id: string | null) => void
  /** Desktop layout: editor in a side panel instead of inline. */
  desktop: boolean
  /** Update an exercise's max weight (the exercise row, not the workout). */
  setMax: (exerciseId: string, kg: number) => void
}

export const EditorContext = createContext<EditorApi | null>(null)

export function useEditor(): EditorApi {
  const api = useContext(EditorContext)
  if (!api) throw new Error('useEditor outside EditorContext')
  return api
}

/** Tracking mode of a block: its exercise's, or inferred from the sets when the exercise is gone. */
export function modeOf(block: Block, exercises: ExerciseMap): TrackingMode {
  const ex = exercises[block.exerciseId]
  if (ex) return ex.mode
  if (block.progression) return 'weighted'
  const s = block.sets[0]
  if (!s) return 'reps'
  if (s.weightKg !== undefined) return 'weighted'
  if (s.distanceM !== undefined) return 'distance'
  if (s.durationSec !== undefined) return 'duration'
  if (s.grade !== undefined || s.attempts !== undefined) return 'climb'
  return 'reps'
}

export const exerciseName = (block: Block, exercises: ExerciseMap) => exercises[block.exerciseId]?.name ?? 'Unknown exercise'
