import { useLiveQuery } from 'dexie-react-hooks'
import { toDateKey } from '../domain/format'
import type { RowData, Session } from '../domain/types'
import { db } from './db'
import { getRow, listRows, nowIso, putRow, softDeleteRow, updateRow } from './repo'

/** Inclusive local-date range, 'YYYY-MM-DD'. Either bound may be omitted. */
export interface DateRange {
  from?: string
  to?: string
}

/** Sessions (newest first), optionally limited to a range of local start dates. */
export async function listSessions(range: DateRange = {}): Promise<Session[]> {
  const rows = await listRows(db.sessions)
  return rows
    .filter((s) => {
      const day = toDateKey(s.startedAt)
      return (!range.from || day >= range.from) && (!range.to || day <= range.to)
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

export function getSession(id: string | null | undefined): Promise<Session | undefined> {
  return getRow(db.sessions, id)
}

export function updateSession(id: string, changes: Partial<RowData<Session>>): Promise<void> {
  return updateRow(db.sessions, id, changes)
}

export function saveSession(session: Session): Promise<Session> {
  return putRow(db.sessions, session)
}

/** Mark done: endedAt=now (unless given), player state cleared. */
export function finishSession(id: string, changes: Partial<RowData<Session>> = {}): Promise<void> {
  return updateRow(db.sessions, id, { status: 'done', endedAt: nowIso(), player: null, ...changes })
}

/** Soft-delete the session and all its set logs. */
export async function deleteSession(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.setLogs, async () => {
    await softDeleteRow(db.sessions, id)
    const logs = await db.setLogs.where('sessionId').equals(id).toArray()
    for (const log of logs) if (log.deletedAt === null) await softDeleteRow(db.setLogs, log.id)
  })
}

export function useSessions(range: DateRange = {}): Session[] | undefined {
  return useLiveQuery(() => listSessions(range), [range.from, range.to])
}

export function useSession(id: string | null | undefined): Session | undefined {
  return useLiveQuery(() => getSession(id), [id])
}
