import { useLiveQuery } from 'dexie-react-hooks'
import type { RowData, Session, SetLog } from '../domain/types'
import { db } from './db'
import { getRow, insertRow, listRowsWhere, softDeleteRow, updateRow } from './repo'

export type SetLogInput = RowData<SetLog> & { id?: string }

export function addSetLog(input: SetLogInput): Promise<SetLog> {
  return insertRow(db.setLogs, input)
}

export function getSetLog(id: string): Promise<SetLog | undefined> {
  return getRow(db.setLogs, id)
}

export function updateSetLog(id: string, changes: Partial<RowData<SetLog>>): Promise<void> {
  return updateRow(db.setLogs, id, changes)
}

export function deleteSetLog(id: string): Promise<void> {
  return softDeleteRow(db.setLogs, id)
}

/** Logs of a session in timeline order. */
export async function listSetLogsForSession(sessionId: string): Promise<SetLog[]> {
  return (await listRowsWhere(db.setLogs, 'sessionId', sessionId)).sort((a, b) => a.order - b.order)
}

/** All logs of an exercise, newest first. */
export async function listSetLogsForExercise(exerciseId: string): Promise<SetLog[]> {
  return (await listRowsWhere(db.setLogs, 'exerciseId', exerciseId)).sort((a, b) => b.completedAt.localeCompare(a.completedAt))
}

export interface LastPerformance {
  session: Session
  logs: SetLog[] // that session's logs for the exercise, in order
}

/**
 * Most recent session (other than `excludeSessionId`) with at least one
 * non-skipped log of this exercise.
 */
export async function getLastPerformance(exerciseId: string, excludeSessionId?: string): Promise<LastPerformance | undefined> {
  const logs = (await listSetLogsForExercise(exerciseId)).filter((l) => l.sessionId !== excludeSessionId)
  for (const log of logs) {
    if (log.skipped) continue
    const session = await getRow(db.sessions, log.sessionId)
    if (!session) continue
    return {
      session,
      logs: logs.filter((l) => l.sessionId === session.id).sort((a, b) => a.order - b.order),
    }
  }
  return undefined
}

export function useSetLogsForSession(sessionId: string | null | undefined): SetLog[] | undefined {
  return useLiveQuery(() => (sessionId ? listSetLogsForSession(sessionId) : []), [sessionId])
}

export function useSetLogsForExercise(exerciseId: string | null | undefined): SetLog[] | undefined {
  return useLiveQuery(() => (exerciseId ? listSetLogsForExercise(exerciseId) : []), [exerciseId])
}

/** undefined while loading, null when the exercise was never done. */
export function useLastPerformance(exerciseId: string | null | undefined, excludeSessionId?: string): LastPerformance | null | undefined {
  return useLiveQuery(async () => (exerciseId ? ((await getLastPerformance(exerciseId, excludeSessionId)) ?? null) : null), [exerciseId, excludeSessionId])
}
