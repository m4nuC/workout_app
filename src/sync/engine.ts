// Sync engine: mirrors the synced Dexie tables ⇄ Supabase.
//
// One run (`syncOnce`):
//   1. pull every table: rows whose server `synced_at` is past the per-table
//      cursor (kv), keyset-paginated on (synced_at, id), applied with
//      last-write-wins on `updatedAt` (remote wins ties);
//   2. upload local media blobs that have no `storagePath` yet;
//   3. push dirty rows per table (upsert), then clear `dirty` only on rows that
//      did not change meanwhile. The server skips stale writes (older
//      updated_at, see the migration); such rows are re-fetched and applied.
//
// Writes made here go straight to Dexie: they never set `dirty` (except to
// push a new storagePath) and never touch `updatedAt`.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Table } from 'dexie'
import { SYNCED_TABLES, type SyncedTableName, type WorkoutDB } from '../db/db'
import type { Media, Row } from '../domain/types'
import { compareTimestamps, deepEqual, parseTimestampMs, REMOTE_TABLE, toLocal, toRemote, type RemoteRow, type TableRows } from './mapping'

export const MEDIA_BUCKET = 'media'

/** Re-read this much before the stored cursor (rows committed late by a concurrent transaction). */
export const PULL_OVERLAP_MS = 60_000

export interface SyncDeps {
  db: WorkoutDB
  client: SupabaseClient
  pageSize?: number // rows per pull request
  pushBatchSize?: number // rows per upsert request
}

export interface SyncReport {
  pulled: number // rows applied locally
  pushed: number // rows accepted by the server
  rejected: number // stale rows the server refused (remote version applied)
  uploaded: number // media blobs uploaded
  failed: { table: SyncedTableName; id: string; message: string }[]
}

export interface Cursor {
  ts: string // server synced_at, raw (µs precision kept)
  id: string
}

export const KV = {
  cursor: (table: SyncedTableName) => `sync.cursor.${table}`,
  userId: 'sync.userId',
  lastSyncedAt: 'sync.lastSyncedAt',
} as const

const table = <K extends SyncedTableName>(db: WorkoutDB, name: K) => db[name] as unknown as Table<TableRows[K], string>

export class SyncError extends Error {}

function fail(what: string, error: { message?: string } | null | undefined): never {
  throw new SyncError(`${what}: ${error?.message ?? 'unknown error'}`)
}

/** Storage path of a media blob: <user_id>/<media_id>. */
export const mediaPath = (userId: string, mediaId: string) => `${userId}/${mediaId}`

// ---------------------------------------------------------------------------
// Account bookkeeping
// ---------------------------------------------------------------------------

/**
 * Called before syncing as `userId`. Data on a device belongs to one account:
 * when the device was last synced with a different account, its rows, media
 * files and cursors are removed, so nothing leaks into the new account and
 * the new account's data is pulled from scratch. (Data created before any
 * account ever synced is kept and uploaded to the first account.)
 */
export async function prepareForUser(db: WorkoutDB, userId: string): Promise<void> {
  const previous = (await db.kv.get(KV.userId))?.value
  if (previous === userId) return
  await db.transaction('rw', [db.kv, db.mediaBlobs, ...SYNCED_TABLES.map((n) => db[n])], async () => {
    for (const name of SYNCED_TABLES) {
      await db.kv.delete(KV.cursor(name))
      if (previous) await table(db, name).clear()
    }
    if (previous) {
      await db.mediaBlobs.clear()
      await db.kv.delete('seededAt') // the new account gets starter data if it is empty
      await db.kv.delete(KV.lastSyncedAt)
    }
    await db.kv.put({ key: KV.userId, value: userId })
  })
}

// ---------------------------------------------------------------------------
// Pull
// ---------------------------------------------------------------------------

/** Apply remote rows to a local table with last-write-wins. Returns how many were written. */
export async function applyRemoteRows<K extends SyncedTableName>(db: WorkoutDB, name: K, remoteRows: Record<string, unknown>[]): Promise<number> {
  if (remoteRows.length === 0) return 0
  const t = table(db, name)
  const tables: Table[] = name === 'media' ? [t, db.mediaBlobs] : [t]
  return db.transaction('rw', tables, async () => {
    let written = 0
    const incoming = remoteRows.map((r) => toLocal(name, r))
    const existing = await t.bulkGet(incoming.map((r) => r.id))
    const toPut: TableRows[K][] = []
    incoming.forEach((remote, i) => {
      const local = existing[i]
      if (local) {
        const cmp = parseTimestampMs(remote.updatedAt) - parseTimestampMs(local.updatedAt)
        if (cmp < 0) return // local is newer (dirty or about to be): keep it
        if (local.dirty === 0 && deepEqual(local, remote)) return // nothing new
        // cmp >= 0: remote wins (ties included, so equal seed rows converge to the server copy)
      }
      toPut.push(remote)
    })
    if (toPut.length) {
      await t.bulkPut(toPut)
      written = toPut.length
      if (name === 'media') {
        const gone = (toPut as Media[]).filter((m) => m.deletedAt !== null).map((m) => m.id)
        if (gone.length) await db.mediaBlobs.bulkDelete(gone)
      }
    }
    return written
  })
}

async function readCursor(db: WorkoutDB, name: SyncedTableName): Promise<Cursor | null> {
  return ((await db.kv.get(KV.cursor(name)))?.value as Cursor | undefined) ?? null
}

/** Pull one table. Returns the number of rows applied locally. */
export async function pullTable(deps: SyncDeps, userId: string, name: SyncedTableName): Promise<number> {
  const { db, client } = deps
  const pageSize = deps.pageSize ?? 500
  const stored = await readCursor(db, name)
  let after: Cursor | null = null
  // Start a little before the stored cursor (see PULL_OVERLAP_MS); then exact keyset paging.
  const since = stored ? new Date(parseTimestampMs(stored.ts) - PULL_OVERLAP_MS).toISOString() : null
  let applied = 0
  let best = stored
  for (;;) {
    let q = client.from(REMOTE_TABLE[name]).select('*').eq('user_id', userId)
    if (after) q = q.or(`synced_at.gt."${after.ts}",and(synced_at.eq."${after.ts}",id.gt."${after.id}")`)
    else if (since) q = q.gte('synced_at', since)
    const { data, error } = await q.order('synced_at', { ascending: true }).order('id', { ascending: true }).limit(pageSize)
    if (error) fail(`Pull ${name}`, error)
    const rows = (data ?? []) as RemoteRow[]
    applied += await applyRemoteRows(db, name, rows)
    if (rows.length > 0) {
      const last = rows[rows.length - 1]
      after = { ts: String(last.synced_at), id: last.id }
      if (!best || compareTimestamps(after.ts, best.ts) > 0 || (compareTimestamps(after.ts, best.ts) === 0 && after.id > best.id)) {
        best = after
        await db.kv.put({ key: KV.cursor(name), value: best })
      }
    }
    if (rows.length < pageSize) break
  }
  return applied
}

// ---------------------------------------------------------------------------
// Media blobs
// ---------------------------------------------------------------------------

/**
 * Upload local blobs of live media rows that have no storagePath yet, then set
 * storagePath (dirty=1 so the next push sends it; updatedAt untouched).
 */
export async function uploadMedia(deps: SyncDeps, userId: string): Promise<{ uploaded: number; failed: SyncReport['failed'] }> {
  const { db, client } = deps
  const candidates = await db.media.filter((m) => m.deletedAt === null && !m.storagePath).toArray()
  let uploaded = 0
  const failed: SyncReport['failed'] = []
  for (const media of candidates) {
    const blob = (await db.mediaBlobs.get(media.id))?.blob
    if (!blob) continue // not on this device
    const path = mediaPath(userId, media.id)
    const { error } = await client.storage.from(MEDIA_BUCKET).upload(path, blob, { upsert: true, contentType: media.mimeType || blob.type || undefined })
    if (error) {
      failed.push({ table: 'media', id: media.id, message: `Upload failed: ${error.message}` })
      continue
    }
    await db.transaction('rw', db.media, async () => {
      const current = await db.media.get(media.id)
      if (current && current.deletedAt === null && !current.storagePath) await db.media.update(media.id, { storagePath: path, dirty: 1 })
    })
    uploaded++
  }
  return { uploaded, failed }
}

/** Remove storage objects of media rows that are deleted (best effort; called before pushing them). */
async function removeDeletedMediaObjects(deps: SyncDeps, rows: Media[]): Promise<void> {
  const paths = rows.filter((m) => m.deletedAt !== null && m.storagePath).map((m) => m.storagePath as string)
  if (paths.length) await deps.client.storage.from(MEDIA_BUCKET).remove(paths)
}

const inflight = new Map<string, Promise<Blob | undefined>>()

/**
 * Make sure the blob of a media row is stored locally: when the row has a
 * storagePath but no local blob, download it. Concurrent calls share one
 * download. Returns the blob, or undefined (no row / nothing uploaded / error).
 */
export function ensureMediaBlob(deps: Pick<SyncDeps, 'db' | 'client'>, mediaId: string): Promise<Blob | undefined> {
  const key = `${deps.db.name}:${mediaId}`
  const running = inflight.get(key)
  if (running) return running
  const p = (async () => {
    const { db, client } = deps
    const local = await db.mediaBlobs.get(mediaId)
    if (local) return local.blob
    const media = await db.media.get(mediaId)
    if (!media || media.deletedAt !== null || !media.storagePath) return undefined
    const { data, error } = await client.storage.from(MEDIA_BUCKET).download(media.storagePath)
    if (error || !data) return undefined
    const blob = data.type || !media.mimeType ? data : new Blob([data], { type: media.mimeType })
    // Row may have been deleted while downloading.
    return db.transaction('rw', db.media, db.mediaBlobs, async () => {
      const current = await db.media.get(mediaId)
      if (!current || current.deletedAt !== null) return undefined
      await db.mediaBlobs.put({ id: mediaId, blob })
      return blob
    })
  })().finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

/** Download missing image blobs (small, needed offline at the gym). Videos stay on-demand. */
export async function prefetchImages(deps: Pick<SyncDeps, 'db' | 'client'>): Promise<number> {
  const rows = await deps.db.media.filter((m) => m.deletedAt === null && !!m.storagePath && m.kind === 'image').toArray()
  const have = new Set(await deps.db.mediaBlobs.toCollection().primaryKeys())
  let n = 0
  for (const m of rows) {
    if (have.has(m.id)) continue
    if (await ensureMediaBlob(deps, m.id)) n++
  }
  return n
}

// ---------------------------------------------------------------------------
// Push
// ---------------------------------------------------------------------------

/** Push the dirty rows of one table. */
export async function pushTable(deps: SyncDeps, userId: string, name: SyncedTableName): Promise<Pick<SyncReport, 'pushed' | 'rejected' | 'failed'>> {
  const { db, client } = deps
  const batchSize = deps.pushBatchSize ?? 200
  const t = table(db, name)
  const dirty = (await t.where('dirty').equals(1).toArray()) as Row[]
  const result: Pick<SyncReport, 'pushed' | 'rejected' | 'failed'> = { pushed: 0, rejected: 0, failed: [] }
  for (let i = 0; i < dirty.length; i += batchSize) {
    const batch = dirty.slice(i, i + batchSize)
    if (name === 'media') await removeDeletedMediaObjects(deps, batch as Media[]).catch(() => undefined)
    let accepted: Set<string>
    try {
      accepted = await upsert(deps, name, batch, userId)
    } catch (err) {
      // One bad row must not block the rest: retry the batch row by row.
      if (batch.length === 1) {
        result.failed.push({ table: name, id: batch[0].id, message: (err as Error).message })
        continue
      }
      accepted = new Set()
      for (const row of batch) {
        try {
          for (const id of await upsert(deps, name, [row], userId)) accepted.add(id)
        } catch (e) {
          result.failed.push({ table: name, id: row.id, message: (e as Error).message })
        }
      }
    }
    const failedIds = new Set(result.failed.map((f) => f.id))
    const rejected = batch.filter((r) => !accepted.has(r.id) && !failedIds.has(r.id))
    // Clear dirty only where the row is exactly what we sent (not edited meanwhile).
    await db.transaction('rw', t, async () => {
      const current = await t.bulkGet(batch.filter((r) => accepted.has(r.id)).map((r) => r.id))
      const clean = current.filter((c): c is TableRows[typeof name] => !!c && c.dirty === 1 && deepEqual(c, batch.find((b) => b.id === c.id)))
      if (clean.length) await t.bulkPut(clean.map((c) => ({ ...c, dirty: 0 })))
    })
    result.pushed += accepted.size
    if (rejected.length) {
      // Server holds a newer version (stale write skipped): fetch and apply it.
      result.rejected += rejected.length
      const { data, error } = await client
        .from(REMOTE_TABLE[name])
        .select('*')
        .eq('user_id', userId)
        .in(
          'id',
          rejected.map((r) => r.id),
        )
      if (error) fail(`Fetch ${name}`, error)
      await applyRemoteRows(db, name, data ?? [])
    }
  }
  return result
}

async function upsert(deps: SyncDeps, name: SyncedTableName, rows: Row[], userId: string): Promise<Set<string>> {
  const payload = rows.map((r) => toRemote(name, r as never, userId))
  const { data, error } = await deps.client.from(REMOTE_TABLE[name]).upsert(payload, { onConflict: 'user_id,id' }).select('id')
  if (error) fail(`Push ${name}`, error)
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id))
}

// ---------------------------------------------------------------------------
// One full run
// ---------------------------------------------------------------------------

export async function syncOnce(deps: SyncDeps, userId: string): Promise<SyncReport> {
  await prepareForUser(deps.db, userId)
  const report: SyncReport = { pulled: 0, pushed: 0, rejected: 0, uploaded: 0, failed: [] }
  for (const name of SYNCED_TABLES) report.pulled += await pullTable(deps, userId, name)
  const media = await uploadMedia(deps, userId)
  report.uploaded = media.uploaded
  report.failed.push(...media.failed)
  for (const name of SYNCED_TABLES) {
    const r = await pushTable(deps, userId, name)
    report.pushed += r.pushed
    report.rejected += r.rejected
    report.failed.push(...r.failed)
  }
  await deps.db.kv.put({ key: KV.lastSyncedAt, value: new Date().toISOString() })
  return report
}

/** Number of rows waiting to be pushed, across all synced tables. */
export async function countPending(db: WorkoutDB): Promise<number> {
  let n = 0
  for (const name of SYNCED_TABLES) n += await table(db, name).where('dirty').equals(1).count()
  return n
}
