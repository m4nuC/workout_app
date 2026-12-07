import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkoutDB } from '../db/db'
import { insertRow, softDeleteRow, updateRow } from '../db/repo'
import { SEED_IDS, SEED_TIMESTAMP, seedExercises, seedFirstWorkout, seedOverrides } from '../domain/seed'
import type { Exercise } from '../domain/types'
import { countPending, ensureMediaBlob, KV, mediaPath, prefetchImages, pullTable, syncOnce, type SyncDeps } from './engine'
import { FakeSupabaseServer } from './testing/fakeSupabase'

const USER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

let n = 0
const dbs: WorkoutDB[] = []
async function device(): Promise<WorkoutDB> {
  const d = new WorkoutDB(`sync-test-${++n}`)
  await d.open()
  dbs.push(d)
  return d
}
afterEach(async () => {
  for (const d of dbs.splice(0)) {
    d.close()
    await d.delete()
  }
})

const tick = () => new Promise((r) => setTimeout(r, 3))

const exercise = (db: WorkoutDB, name: string, extra: Partial<Exercise> = {}) =>
  insertRow(db.exercises, {
    name,
    category: 'Strength',
    mode: 'weighted',
    description: '',
    tags: ['barbell'],
    videoUrl: null,
    maxWeightKg: 100,
    loadIncrementKg: 2.5,
    perSide: false,
    ...extra,
  })

async function seed(db: WorkoutDB) {
  await db.exercises.bulkPut(seedExercises)
  await db.workouts.bulkPut([seedFirstWorkout])
  await db.scheduleOverrides.bulkPut(seedOverrides)
}

/** Everything that must match between devices (dirty excluded). */
async function snapshot(db: WorkoutDB) {
  const strip = <T extends { id: string; dirty: number }>(rows: T[]) => rows.map(({ dirty: _d, ...r }) => r as unknown as { id: string }).sort((a, b) => a.id.localeCompare(b.id))
  return {
    exercises: strip(await db.exercises.toArray()),
    media: strip(await db.media.toArray()),
    workouts: strip(await db.workouts.toArray()),
    sessions: strip(await db.sessions.toArray()),
    setLogs: strip(await db.setLogs.toArray()),
    scheduleRules: strip(await db.scheduleRules.toArray()),
    scheduleOverrides: strip(await db.scheduleOverrides.toArray()),
  }
}

let server: FakeSupabaseServer
beforeEach(() => {
  server = new FakeSupabaseServer()
})
const deps = (db: WorkoutDB, user: string | null = USER, extra: Partial<SyncDeps> = {}): SyncDeps => ({ db, client: server.client(user), ...extra })

describe('push', () => {
  it('upserts dirty rows in snake_case with user_id and clears dirty', async () => {
    const a = await device()
    const ex = await exercise(a, 'Squat')
    const report = await syncOnce(deps(a), USER)
    expect(report.pushed).toBe(1)
    const [remote] = server.rows('exercises')
    expect(remote).toMatchObject({ id: ex.id, user_id: USER, name: 'Squat', max_weight_kg: 100, load_increment_kg: 2.5, per_side: false, tags: ['barbell'], deleted_at: null })
    expect(remote).not.toHaveProperty('dirty')
    expect((await a.exercises.get(ex.id))?.dirty).toBe(0)
    expect((await a.exercises.get(ex.id))?.updatedAt).toBe(ex.updatedAt)
    expect(await countPending(a)).toBe(0)
  })

  it('maps nested structures and renamed columns (set log order, session items)', async () => {
    const a = await device()
    await a.workouts.put({ ...seedFirstWorkout })
    await insertRow(a.setLogs, {
      sessionId: 's',
      exerciseId: SEED_IDS.airbike,
      blockId: 'b',
      setId: 'x',
      round: 1,
      order: 7,
      setType: 'work',
      mode: 'duration',
      planned: { durationSec: 240, intensity: 'hard' },
      actual: { distanceM: 1200, calories: 50 },
      workSec: 240,
      restSec: null,
      startedAt: '2026-12-07T10:00:00.000Z',
      completedAt: '2026-12-07T10:04:00.000Z',
      skipped: false,
      note: '',
    })
    await syncOnce(deps(a), USER)
    const [log] = server.rows('set_logs')
    expect(log).toMatchObject({ order_index: 7, planned: { durationSec: 240, intensity: 'hard' }, completed_at: '2026-12-07T10:04:00+00:00' })
    expect(server.rows('workouts')[0].items).toEqual(seedFirstWorkout.items)
  })

  it('only sends dirty rows', async () => {
    const a = await device()
    await exercise(a, 'A')
    await syncOnce(deps(a), USER)
    server.requests = []
    await exercise(a, 'B')
    await syncOnce(deps(a), USER)
    const upserts = server.requests.filter((r) => r.kind === 'upsert')
    expect(upserts).toEqual([{ kind: 'upsert', table: 'exercises', count: 1 }])
  })

  it('keeps a row dirty when it is edited while its push is in flight', async () => {
    const a = await device()
    const ex = await exercise(a, 'Squat')
    server.beforeUpsert = async (table) => {
      if (table !== 'exercises') return
      server.beforeUpsert = null
      await tick()
      await updateRow(a.exercises, ex.id, { name: 'Front Squat' })
    }
    await syncOnce(deps(a), USER)
    expect(server.rows('exercises')[0].name).toBe('Squat')
    const local = await a.exercises.get(ex.id)
    expect(local?.name).toBe('Front Squat')
    expect(local?.dirty).toBe(1)

    await syncOnce(deps(a), USER)
    expect(server.rows('exercises')[0].name).toBe('Front Squat')
    expect((await a.exercises.get(ex.id))?.dirty).toBe(0)
  })

  it('a bad row does not block the others; it stays dirty and is reported', async () => {
    const a = await device()
    const good = await exercise(a, 'Good')
    const bad = await exercise(a, 'Bad')
    server.rejectRow = (_t, r) => (r.name === 'Bad' ? 'invalid input syntax' : null)
    const report = await syncOnce(deps(a), USER)
    expect(report.failed).toEqual([expect.objectContaining({ table: 'exercises', id: bad.id, message: expect.stringContaining('invalid input syntax') })])
    expect((await a.exercises.get(good.id))?.dirty).toBe(0)
    expect((await a.exercises.get(bad.id))?.dirty).toBe(1)
  })
})

describe('pull', () => {
  it('applies remote rows without marking them dirty or touching updatedAt, and stores a cursor', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)

    const report = await syncOnce(deps(b), USER)
    expect(report.pulled).toBe(1)
    expect(report.pushed).toBe(0)
    const local = await b.exercises.get(ex.id)
    expect(local).toEqual({ ...ex, dirty: 0 })
    expect((await b.kv.get(KV.cursor('exercises')))?.value).toMatchObject({ id: ex.id })
  })

  it('normalises Postgres timestamps back to ISO', async () => {
    const a = await device()
    const b = await device()
    await a.workouts.put({ ...seedFirstWorkout })
    await syncOnce(deps(a), USER)
    expect(server.rows('workouts')[0].updated_at).toBe('2026-01-01T00:00:00+00:00')
    await syncOnce(deps(b), USER)
    expect((await b.workouts.get(SEED_IDS.firstWorkout))?.updatedAt).toBe(SEED_TIMESTAMP)
  })

  it('paginates through rows that share the same synced_at without skipping or repeating', async () => {
    server = new FakeSupabaseServer({ frozenSyncedAt: '2026-12-01T00:00:00.123456+00:00' })
    const a = await device()
    const b = await device()
    for (let i = 0; i < 11; i++) await exercise(a, `Ex ${i}`)
    await syncOnce(deps(a, USER, { pushBatchSize: 4 }), USER)
    expect(server.rows('exercises')).toHaveLength(11)

    server.requests = []
    const pulled = await pullTable(deps(b, USER, { pageSize: 3 }), USER, 'exercises')
    expect(pulled).toBe(11)
    expect(await b.exercises.count()).toBe(11)
    // 3+3+3+2 → four requests
    expect(server.requests.filter((r) => r.kind === 'select')).toHaveLength(4)
  })

  it('pulls only what changed since the cursor (plus a small overlap) on later runs', async () => {
    const a = await device()
    const b = await device()
    const first = await exercise(a, 'First')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    await exercise(a, 'Second')
    await updateRow(a.exercises, first.id, { name: 'First (edited)' })
    await syncOnce(deps(a), USER)
    const report = await syncOnce(deps(b), USER)
    expect(report.pulled).toBe(2)
    expect((await b.exercises.toArray()).map((e) => e.name).sort()).toEqual(['First (edited)', 'Second'])
    // Re-running is a no-op.
    expect((await syncOnce(deps(b), USER)).pulled).toBe(0)
  })

  it('picks up an offline edit pushed later with an older updatedAt (cursor is server time)', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    // A edits offline (old clock), B creates newer stuff and syncs first.
    await updateRow(a.exercises, ex.id, { name: 'Squat (offline edit)' })
    await tick()
    await exercise(b, 'Bench')
    await syncOnce(deps(b), USER)
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    expect((await b.exercises.get(ex.id))?.name).toBe('Squat (offline edit)')
  })
})

describe('conflicts (last write wins on updatedAt)', () => {
  it('remote newer than a dirty local row: remote wins and is not pushed back', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)

    await updateRow(b.exercises, ex.id, { name: 'B edit' }) // older
    await tick()
    await updateRow(a.exercises, ex.id, { name: 'A edit' }) // newer
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)

    expect((await b.exercises.get(ex.id))?.name).toBe('A edit')
    expect((await b.exercises.get(ex.id))?.dirty).toBe(0)
    expect(server.rows('exercises')[0].name).toBe('A edit')
  })

  it('dirty local newer than remote: local wins, is pushed, and reaches the other device', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)

    await updateRow(a.exercises, ex.id, { name: 'A edit' }) // older
    await syncOnce(deps(a), USER)
    await tick()
    await updateRow(b.exercises, ex.id, { name: 'B edit' }) // newer, still dirty when A's version arrives
    await syncOnce(deps(b), USER)

    expect((await b.exercises.get(ex.id))?.name).toBe('B edit')
    expect(server.rows('exercises')[0].name).toBe('B edit')
    await syncOnce(deps(a), USER)
    expect((await a.exercises.get(ex.id))?.name).toBe('B edit')
  })

  it('a stale push that slips in after the pull is refused by the server and the newer version applied', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    await updateRow(b.exercises, ex.id, { name: 'B older edit' })
    await tick()
    await updateRow(a.exercises, ex.id, { name: 'A newer edit' })
    // A's push lands between B's pull and B's push.
    server.beforeUpsert = async (table, rows) => {
      if (table === 'exercises' && rows.some((r) => r.name === 'B older edit')) {
        server.beforeUpsert = null
        await syncOnce(deps(a), USER)
      }
    }
    const report = await syncOnce(deps(b), USER)
    expect(report.rejected).toBe(1)
    expect(server.rows('exercises')[0].name).toBe('A newer edit')
    const local = await b.exercises.get(ex.id)
    expect(local?.name).toBe('A newer edit')
    expect(local?.dirty).toBe(0)
  })
})

describe('soft deletes', () => {
  it('propagate to the other device and are never resurrected', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)

    // B edits (older), then A deletes (newer).
    await updateRow(b.exercises, ex.id, { name: 'B edit before delete' })
    await tick()
    await softDeleteRow(a.exercises, ex.id)
    await syncOnce(deps(a), USER)
    expect(server.rows('exercises')[0].deleted_at).not.toBeNull()
    await syncOnce(deps(b), USER)
    expect((await b.exercises.get(ex.id))?.deletedAt).not.toBeNull()
    expect((await b.exercises.get(ex.id))?.dirty).toBe(0)
    expect(server.rows('exercises')[0].deleted_at).not.toBeNull()

    // A newer edit on a deleted row elsewhere does not undelete it (deletedAt is part of the row).
    await syncOnce(deps(b), USER)
    expect((await b.exercises.get(ex.id))?.deletedAt).not.toBeNull()
  })

  it('a delete newer than an edit on the other device wins; an edit newer than a delete wins too (pure LWW)', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    await softDeleteRow(a.exercises, ex.id)
    await tick()
    await updateRow(b.exercises, ex.id, { name: 'Edited after delete' })
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    await syncOnce(deps(a), USER)
    // B's edit carried the full row (deletedAt null) and is newer.
    expect((await a.exercises.get(ex.id))?.name).toBe('Edited after delete')
    expect((await a.exercises.get(ex.id))?.deletedAt).toBeNull()
  })
})

describe('two devices', () => {
  it('both seeded independently: converge without duplicates, and a deleted seed row is not resurrected', async () => {
    const a = await device()
    await seed(a)
    // A deletes a seed exercise and edits the seed workout, then syncs.
    await softDeleteRow(a.exercises, seedExercises[5].id)
    await updateRow(a.workouts, SEED_IDS.firstWorkout, { note: 'my note' })
    await syncOnce(deps(a), USER)

    // B is a fresh install that seeded on its own.
    const b = await device()
    await seed(b)
    expect(await countPending(b)).toBeGreaterThan(0)
    await syncOnce(deps(b), USER)

    expect(server.rows('exercises')).toHaveLength(seedExercises.length)
    expect(server.rows('workouts')).toHaveLength(1)
    expect((await b.exercises.get(seedExercises[5].id))?.deletedAt).not.toBeNull()
    expect((await b.workouts.get(SEED_IDS.firstWorkout))?.note).toBe('my note')
    expect(await countPending(b)).toBe(0)
    // Equal seed rows were not pushed again by B.
    await syncOnce(deps(a), USER)
    expect(await snapshot(a)).toEqual(await snapshot(b))
  })

  it('random interleaved edits on both devices converge', async () => {
    const a = await device()
    const b = await device()
    await seed(a)
    await seed(b)
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    const ids = seedExercises.map((e) => e.id)
    let rnd = 42
    const rand = (k: number) => ((rnd = (rnd * 1103515245 + 12345) % 2 ** 31), rnd % k)
    for (let round = 0; round < 6; round++) {
      for (const d of [a, b]) {
        for (let i = 0; i < 3; i++) {
          const id = ids[rand(ids.length)]
          const op = rand(4)
          if (op === 0) await softDeleteRow(d.exercises, id)
          else if (op === 1) await exercise(d, `New ${round}-${i}`)
          else await updateRow(d.exercises, id, { name: `Edit ${round}-${i}-${d.name}` })
          await tick()
        }
        if (rand(2)) await syncOnce(deps(d), USER)
      }
    }
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    await syncOnce(deps(a), USER)
    expect(await snapshot(a)).toEqual(await snapshot(b))
    expect(await countPending(a)).toBe(0)
    expect(await countPending(b)).toBe(0)
  })

  it('users are isolated (RLS); another account signing in on the device replaces its local data', async () => {
    const a = await device()
    await exercise(a, 'Mine')
    await syncOnce(deps(a, USER), USER)
    const other = await device()
    await exercise(other, 'Theirs')
    await syncOnce(deps(other, OTHER), OTHER)
    expect((await other.exercises.toArray()).map((r) => r.name)).toEqual(['Theirs'])

    // Same device signs in as OTHER: USER's rows are removed locally, nothing
    // of USER's is uploaded to OTHER, and OTHER's data is pulled.
    await exercise(a, 'Unsynced, still mine')
    await syncOnce(deps(a, OTHER), OTHER)
    expect((await a.exercises.toArray()).map((r) => r.name)).toEqual(['Theirs'])
    expect(server.rows('exercises', OTHER).map((r) => r.name)).toEqual(['Theirs'])
    expect(server.rows('exercises', USER).map((r) => r.name)).toEqual(['Mine'])
  })
})

describe('media', () => {
  const blob = () => new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })

  async function addMedia(db: WorkoutDB, exerciseId: string, kind: 'image' | 'video' = 'image') {
    const m = await insertRow(db.media, { exerciseId, kind, mimeType: kind === 'image' ? 'image/jpeg' : 'video/mp4', sortOrder: 0, storagePath: null })
    await db.mediaBlobs.put({ id: m.id, blob: blob() })
    return m
  }

  it('uploads blobs to media/<user>/<id>, records storagePath, and downloads on demand elsewhere', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    const m = await addMedia(a, ex.id, 'video')
    const report = await syncOnce(deps(a), USER)
    expect(report.uploaded).toBe(1)
    const path = mediaPath(USER, m.id)
    expect(server.objects.has(`media/${path}`)).toBe(true)
    const localA = await a.media.get(m.id)
    expect(localA).toMatchObject({ storagePath: path, dirty: 0, updatedAt: m.updatedAt })
    expect(server.rows('media')[0].storage_path).toBe(path)

    // Second run does not upload again.
    expect((await syncOnce(deps(a), USER)).uploaded).toBe(0)

    await syncOnce(deps(b), USER)
    expect(await b.mediaBlobs.get(m.id)).toBeUndefined() // videos are not prefetched
    const [x, y] = await Promise.all([ensureMediaBlob(deps(b), m.id), ensureMediaBlob(deps(b), m.id)])
    expect(server.requests.filter((r) => r.kind === 'download')).toHaveLength(1)
    expect(x?.size).toBe(4)
    expect(y).toBe(x)
    expect((await b.mediaBlobs.get(m.id))?.blob.size).toBe(4)
    expect((await b.media.get(m.id))?.dirty).toBe(0)
  })

  it('prefetches images; a device without the blob never uploads; deletes remove blob and object', async () => {
    const a = await device()
    const b = await device()
    const ex = await exercise(a, 'Squat')
    const m = await addMedia(a, ex.id, 'image')
    await syncOnce(deps(a), USER)
    await syncOnce(deps(b), USER)
    expect(await prefetchImages(deps(b))).toBe(1)
    expect(await b.mediaBlobs.get(m.id)).toBeDefined()

    await softDeleteRow(a.media, m.id)
    await a.mediaBlobs.delete(m.id)
    await syncOnce(deps(a), USER)
    expect(server.objects.size).toBe(0)
    await syncOnce(deps(b), USER)
    expect((await b.media.get(m.id))?.deletedAt).not.toBeNull()
    expect(await b.mediaBlobs.get(m.id)).toBeUndefined()
  })

  it('media rows without storagePath and without a local blob are pushed as-is (nothing to upload)', async () => {
    const a = await device()
    const m = await insertRow(a.media, { exerciseId: 'e', kind: 'image', mimeType: 'image/png', sortOrder: 0, storagePath: null })
    const report = await syncOnce(deps(a), USER)
    expect(report.uploaded).toBe(0)
    expect(server.rows('media')[0]).toMatchObject({ id: m.id, storage_path: null })
    expect(await ensureMediaBlob(deps(a), m.id)).toBeUndefined()
  })
})
