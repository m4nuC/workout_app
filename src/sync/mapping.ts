// Row mappers: Dexie (camelCase) ⇄ Postgres (snake_case).
// Column lists are explicit (and checked for exhaustiveness by the types) so
// that only known columns are ever sent to PostgREST.
import type { SyncedTableName } from '../db/db'
import type { Exercise, Media, Row, RowData, ScheduleOverride, ScheduleRule, Session, SetLog, Workout } from '../domain/types'

export interface TableRows {
  exercises: Exercise
  media: Media
  workouts: Workout
  sessions: Session
  setLogs: SetLog
  scheduleRules: ScheduleRule
  scheduleOverrides: ScheduleOverride
}

/** Postgres table name for each Dexie table. */
export const REMOTE_TABLE: Record<SyncedTableName, string> = {
  exercises: 'exercises',
  media: 'media',
  workouts: 'workouts',
  sessions: 'sessions',
  setLogs: 'set_logs',
  scheduleRules: 'schedule_rules',
  scheduleOverrides: 'schedule_overrides',
}

type FieldMap<T extends Row> = Record<keyof RowData<T>, string>

const ROW_FIELDS = {
  id: 'id',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  deletedAt: 'deleted_at',
} as const

const FIELDS: { [K in SyncedTableName]: FieldMap<TableRows[K]> } = {
  exercises: {
    name: 'name',
    category: 'category',
    mode: 'mode',
    description: 'description',
    tags: 'tags',
    videoUrl: 'video_url',
    maxWeightKg: 'max_weight_kg',
    loadIncrementKg: 'load_increment_kg',
    perSide: 'per_side',
  },
  media: {
    exerciseId: 'exercise_id',
    kind: 'kind',
    mimeType: 'mime_type',
    sortOrder: 'sort_order',
    storagePath: 'storage_path',
  },
  workouts: { name: 'name', note: 'note', items: 'items' },
  sessions: {
    workoutId: 'workout_id',
    workoutName: 'workout_name',
    items: 'items',
    status: 'status',
    startedAt: 'started_at',
    endedAt: 'ended_at',
    plannedDate: 'planned_date',
    note: 'note',
    player: 'player',
  },
  setLogs: {
    sessionId: 'session_id',
    exerciseId: 'exercise_id',
    blockId: 'block_id',
    setId: 'set_id',
    round: 'round',
    order: 'order_index',
    setType: 'set_type',
    mode: 'mode',
    planned: 'planned',
    actual: 'actual',
    workSec: 'work_sec',
    restSec: 'rest_sec',
    startedAt: 'started_at',
    completedAt: 'completed_at',
    skipped: 'skipped',
    note: 'note',
  },
  scheduleRules: {
    workoutId: 'workout_id',
    weekdays: 'weekdays',
    intervalWeeks: 'interval_weeks',
    startDate: 'start_date',
    endDate: 'end_date',
  },
  scheduleOverrides: { date: 'date', ruleId: 'rule_id', action: 'action', workoutId: 'workout_id' },
}

/** timestamptz columns: Postgres returns them as "…+00:00" with µs; normalised back to toISOString(). */
const TIMESTAMP_FIELDS: Partial<Record<SyncedTableName, string[]>> = {
  sessions: ['startedAt', 'endedAt'],
  setLogs: ['startedAt', 'completedAt'],
}

export type RemoteRow = Record<string, unknown> & { id: string; updated_at: string; synced_at?: string; user_id?: string }

function pairs(table: SyncedTableName): [string, string][] {
  return [...Object.entries(ROW_FIELDS), ...Object.entries(FIELDS[table] as Record<string, string>)]
}

/** Local row → remote row (adds user_id, drops `dirty`). */
export function toRemote<K extends SyncedTableName>(table: K, row: TableRows[K], userId: string): RemoteRow {
  const out: Record<string, unknown> = { user_id: userId }
  const src = row as unknown as Record<string, unknown>
  for (const [camel, snake] of pairs(table)) out[snake] = src[camel] === undefined ? null : src[camel]
  return out as RemoteRow
}

/** Remote row → local row (dirty 0, timestamps normalised, server-only columns dropped). */
export function toLocal<K extends SyncedTableName>(table: K, remote: Record<string, unknown>): TableRows[K] {
  const out: Record<string, unknown> = {}
  for (const [camel, snake] of pairs(table)) out[camel] = remote[snake] === undefined ? null : remote[snake]
  for (const f of ['createdAt', 'updatedAt', 'deletedAt', ...(TIMESTAMP_FIELDS[table] ?? [])]) out[f] = normalizeTimestamp(out[f])
  out.dirty = 0
  return out as unknown as TableRows[K]
}

/** "2026-01-01T00:00:00+00:00" → "2026-01-01T00:00:00.000Z"; null / unparsable values are returned unchanged. */
export function normalizeTimestamp(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const ms = parseTimestampMs(value)
  return Number.isNaN(ms) ? value : new Date(ms).toISOString()
}

/** Parse an ISO / Postgres timestamp to epoch ms (sub-ms digits dropped). NaN if invalid. */
export function parseTimestampMs(value: string): number {
  // Trim fractional seconds to 3 digits: not every JS engine accepts µs.
  return Date.parse(value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'))
}

/**
 * Compare two server timestamps exactly (µs precision kept, any offset).
 * Returns <0, 0, >0.
 */
export function compareTimestamps(a: string, b: string): number {
  const key = (s: string): [number, number] => {
    const frac = /\.(\d+)/.exec(s)?.[1] ?? ''
    const micro = Number((frac + '000000').slice(3, 6))
    return [parseTimestampMs(s), micro]
  }
  const [am, au] = key(a)
  const [bm, bu] = key(b)
  return am !== bm ? am - bm : au - bu
}

/** Order-insensitive deep equality for JSON-like values; `undefined` properties count as absent. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const bArr = b as unknown[]
    return a.length === bArr.length && a.every((v, i) => deepEqual(v, bArr[i]))
  }
  const ao = a as Record<string, unknown>
  const bo = b as Record<string, unknown>
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)])
  for (const k of keys) {
    if (ao[k] === undefined && bo[k] === undefined) continue
    if (!deepEqual(ao[k], bo[k])) return false
  }
  return true
}
