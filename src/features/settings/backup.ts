// Data export (JSON of every synced table, CSV of set logs) and JSON import.
import { db as defaultDb, SYNCED_TABLES, type SyncedTableName, type WorkoutDB } from '../../db/db'
import { DEFAULT_CATEGORIES, type Row, type SetValues } from '../../domain/types'

export const EXPORT_FORMAT = 'workout-app-export'
export const EXPORT_VERSION = 1

export interface ExportFile {
  format: typeof EXPORT_FORMAT
  version: number
  exportedAt: string
  /** Every row, soft-deleted ones included (so deletions survive a round trip). `dirty` is dropped. */
  tables: Record<SyncedTableName, Record<string, unknown>[]>
  /** Local settings worth keeping. */
  settings: { categories?: unknown }
}

export async function buildExport(db: WorkoutDB = defaultDb): Promise<ExportFile> {
  const tables = {} as ExportFile['tables']
  for (const name of SYNCED_TABLES) {
    const rows = (await db.table(name).toArray()) as Row[]
    tables[name] = rows.map(({ dirty: _dirty, ...rest }) => rest)
  }
  const categories = (await db.kv.get('categories'))?.value
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: new Date().toISOString(), tables, settings: categories ? { categories } : {} }
}

// ---------------------------------------------------------------------------
// CSV of set logs
// ---------------------------------------------------------------------------

const VALUE_KEYS: (keyof SetValues)[] = ['reps', 'weightKg', 'durationSec', 'distanceM', 'calories', 'avgWatts', 'intensity', 'grade', 'attempts', 'sent', 'rpe']
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())

export const CSV_COLUMNS = [
  'session_date',
  'session',
  'exercise',
  'mode',
  'set_type',
  'round',
  'order',
  ...VALUE_KEYS.map((k) => `planned_${snake(k)}`),
  ...VALUE_KEYS.map((k) => `actual_${snake(k)}`),
  'work_sec',
  'rest_sec',
  'skipped',
  'note',
  'started_at',
  'completed_at',
  'session_id',
  'exercise_id',
  'set_log_id',
]

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  const s = String(v)
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Live set logs of live sessions, joined with exercise and session names; oldest first. */
export async function buildSetLogsCsv(db: WorkoutDB = defaultDb): Promise<string> {
  const [logs, sessions, exercises] = await Promise.all([db.setLogs.toArray(), db.sessions.toArray(), db.exercises.toArray()])
  const sessionById = new Map(sessions.map((s) => [s.id, s]))
  const exerciseById = new Map(exercises.map((e) => [e.id, e]))
  const rows = logs
    .filter((l) => l.deletedAt === null && sessionById.get(l.sessionId)?.deletedAt === null)
    .sort((a, b) => {
      const sa = sessionById.get(a.sessionId)!.startedAt
      const sb = sessionById.get(b.sessionId)!.startedAt
      return sa !== sb ? (sa < sb ? -1 : 1) : a.order - b.order
    })
  const lines = [CSV_COLUMNS.join(',')]
  for (const l of rows) {
    const s = sessionById.get(l.sessionId)!
    const cells: unknown[] = [
      s.startedAt.slice(0, 10),
      s.workoutName,
      exerciseById.get(l.exerciseId)?.name ?? 'Unknown exercise',
      l.mode,
      l.setType,
      l.round,
      l.order,
      ...VALUE_KEYS.map((k) => l.planned?.[k]),
      ...VALUE_KEYS.map((k) => l.actual?.[k]),
      l.workSec,
      l.restSec,
      l.skipped,
      l.note,
      l.startedAt,
      l.completedAt,
      l.sessionId,
      l.exerciseId,
      l.id,
    ]
    lines.push(cells.map(csvCell).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface ImportResult {
  added: number
  updated: number
  skipped: number // local copy is as new or newer
}

export class ImportError extends Error {}

function isRowLike(v: unknown): v is Row {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return typeof r.id === 'string' && r.id !== '' && typeof r.updatedAt === 'string' && !Number.isNaN(Date.parse(r.updatedAt))
}

/** Validate a parsed export file; throws ImportError with a plain message. */
export function parseExport(text: string): ExportFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new ImportError('This file is not valid JSON.')
  }
  const file = data as Partial<ExportFile>
  if (!file || typeof file !== 'object' || file.format !== EXPORT_FORMAT || typeof file.tables !== 'object' || !file.tables) {
    throw new ImportError('This is not a Workout export file.')
  }
  if (typeof file.version !== 'number' || file.version > EXPORT_VERSION) {
    throw new ImportError('This export was made by a newer version of the app.')
  }
  for (const name of SYNCED_TABLES) {
    const rows = file.tables[name]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) throw new ImportError(`Table "${name}" is malformed.`)
    const bad = rows.findIndex((r) => !isRowLike(r))
    if (bad >= 0) throw new ImportError(`Row ${bad + 1} of "${name}" has no valid id / updatedAt.`)
  }
  return file as ExportFile
}

/**
 * Merge an export into the local database by id: a row is written when it is
 * new or its updatedAt is newer than the local copy. Written rows are marked
 * dirty (updatedAt kept) so sync pushes them.
 */
export async function importExport(file: ExportFile, db: WorkoutDB = defaultDb): Promise<ImportResult> {
  const result: ImportResult = { added: 0, updated: 0, skipped: 0 }
  await db.transaction('rw', [...SYNCED_TABLES.map((n) => db.table(n)), db.kv], async () => {
    for (const name of SYNCED_TABLES) {
      const incoming = (file.tables[name] ?? []) as unknown as Row[]
      if (!incoming.length) continue
      const t = db.table<Row, string>(name)
      const existing = await t.bulkGet(incoming.map((r) => r.id))
      const toPut: Row[] = []
      incoming.forEach((row, i) => {
        const local = existing[i]
        if (local && Date.parse(local.updatedAt) >= Date.parse(row.updatedAt)) {
          result.skipped++
          return
        }
        if (local) result.updated++
        else result.added++
        toPut.push({ ...row, createdAt: row.createdAt ?? row.updatedAt, deletedAt: row.deletedAt ?? null, dirty: 1 })
      })
      if (toPut.length) await t.bulkPut(toPut)
    }
    const categories = file.settings?.categories
    if (Array.isArray(categories) && categories.every((c) => typeof c === 'string')) {
      const current = ((await db.kv.get('categories'))?.value as string[] | undefined) ?? DEFAULT_CATEGORIES
      const merged = [...current, ...categories.filter((c) => !current.includes(c))]
      await db.kv.put({ key: 'categories', value: merged })
    }
  })
  return result
}

/** Trigger a browser download of a text file. */
export function downloadText(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
