// Integration test against a real Supabase stack (local `npx supabase start`
// with supabase/migrations applied). Skipped unless both env vars are set:
//   SUPABASE_IT_URL=http://127.0.0.1:54321 SUPABASE_IT_ANON_KEY=<anon key> npx vitest run src/sync/supabase.integration.test.ts
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WorkoutDB } from '../db/db'
import { insertRow, softDeleteRow, updateRow } from '../db/repo'
import { SEED_IDS, seedExercises, seedFirstWorkout, seedOverrides } from '../domain/seed'
import { countPending, ensureMediaBlob, mediaPath, pullTable, syncOnce } from './engine'

const url = process.env.SUPABASE_IT_URL
const anonKey = process.env.SUPABASE_IT_ANON_KEY

const newClient = () => createClient(url!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } })

async function signUp(client: SupabaseClient, email: string, password: string): Promise<string> {
  const { data, error } = await client.auth.signUp({ email, password })
  if (error) throw error
  if (!data.session) throw new Error('Sign-up returned no session: disable email confirmation for the test stack')
  return data.user!.id
}

async function signIn(client: SupabaseClient, email: string, password: string): Promise<string> {
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data.user.id
}

const tick = () => new Promise((r) => setTimeout(r, 5))

describe.skipIf(!url || !anonKey)('sync against a real Supabase stack', () => {
  const run = Date.now().toString(36)
  const email1 = `owner-${run}@example.com`
  const email2 = `other-${run}@example.com`
  const password = 'correct-horse-battery'
  let user1 = ''
  let user2 = ''
  const clientA = url ? newClient() : (null as never) // device A, user 1
  const clientB = url ? newClient() : (null as never) // device B, user 1
  const clientX = url ? newClient() : (null as never) // other account
  const dbs: WorkoutDB[] = []
  const device = async (name: string) => {
    const d = new WorkoutDB(`it-${name}-${run}`)
    await d.open()
    dbs.push(d)
    return d
  }
  const seed = async (d: WorkoutDB) => {
    await d.exercises.bulkPut(seedExercises)
    await d.workouts.bulkPut([seedFirstWorkout])
    await d.scheduleOverrides.bulkPut(seedOverrides)
  }

  beforeAll(async () => {
    user1 = await signUp(clientA, email1, password)
    expect(await signIn(clientB, email1, password)).toBe(user1)
    user2 = await signUp(clientX, email2, password)
  })
  afterAll(async () => {
    for (const d of dbs) {
      d.close()
      await d.delete()
    }
  })

  it('two devices of one account converge (seeds, edits, media, deletes, conflicts)', async () => {
    const a = await device('a')
    const b = await device('b')
    await seed(a)
    const squat = await insertRow(a.exercises, {
      name: 'Squat',
      category: 'Strength',
      mode: 'weighted',
      description: 'deep',
      tags: ['barbell'],
      videoUrl: null,
      maxWeightKg: 120.5,
      loadIncrementKg: 2.5,
      perSide: false,
    })
    const media = await insertRow(a.media, { exerciseId: squat.id, kind: 'image', mimeType: 'image/png', sortOrder: 0, storagePath: null })
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4, 5])
    await a.mediaBlobs.put({ id: media.id, blob: new Blob([bytes], { type: 'image/png' }) })
    await softDeleteRow(a.exercises, seedExercises[3].id)
    await insertRow(a.sessions, {
      workoutId: SEED_IDS.firstWorkout,
      workoutName: seedFirstWorkout.name,
      items: seedFirstWorkout.items,
      status: 'done',
      startedAt: '2026-12-07T08:00:00.000Z',
      endedAt: '2026-12-07T09:40:00.000Z',
      plannedDate: '2026-12-07',
      note: 'felt good',
      player: null,
    })
    await insertRow(a.scheduleRules, { workoutId: SEED_IDS.firstWorkout, weekdays: [1, 4], intervalWeeks: 1, startDate: '2026-12-07', endDate: null })

    const ra = await syncOnce({ db: a, client: clientA }, user1)
    expect(ra.failed).toEqual([])
    expect(ra.uploaded).toBe(1)
    expect(await countPending(a)).toBe(0)
    expect((await a.media.get(media.id))?.storagePath).toBe(mediaPath(user1, media.id))

    // Device B seeded on its own, then syncs: no duplicates, deleted seed stays deleted.
    await seed(b)
    const rb = await syncOnce({ db: b, client: clientB }, user1)
    expect(rb.failed).toEqual([])
    expect(await countPending(b)).toBe(0)
    const { count } = await clientB.from('exercises').select('*', { count: 'exact', head: true })
    expect(count).toBe(seedExercises.length + 1)
    expect((await b.exercises.get(seedExercises[3].id))?.deletedAt).not.toBeNull()
    expect(await b.exercises.get(squat.id)).toEqual({ ...squat, dirty: 0 })
    const session = (await b.sessions.toArray())[0]
    expect(session).toMatchObject({ startedAt: '2026-12-07T08:00:00.000Z', plannedDate: '2026-12-07', items: seedFirstWorkout.items })
    expect((await b.scheduleRules.toArray())[0]).toMatchObject({ weekdays: [1, 4], startDate: '2026-12-07', endDate: null })

    // Media download on demand.
    expect(await b.mediaBlobs.get(media.id)).toBeUndefined()
    const blob = await ensureMediaBlob({ db: b, client: clientB }, media.id)
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes)

    // Conflict: B edits first (older), A edits later (newer); B pushes last but loses.
    await updateRow(b.exercises, squat.id, { name: 'Squat (B, older)' })
    await tick()
    await updateRow(a.exercises, squat.id, { name: 'Squat (A, newer)' })
    await syncOnce({ db: a, client: clientA }, user1)
    await syncOnce({ db: b, client: clientB }, user1)
    expect((await b.exercises.get(squat.id))?.name).toBe('Squat (A, newer)')

    // Stale write slipping past the pull: the server trigger refuses it.
    await updateRow(b.exercises, squat.id, { name: 'stale' })
    const stale = (await b.exercises.get(squat.id))!
    await tick()
    await updateRow(a.exercises, squat.id, { name: 'fresh' })
    await syncOnce({ db: a, client: clientA }, user1)
    const { data: accepted } = await clientB
      .from('exercises')
      .upsert([{ user_id: user1, id: stale.id, created_at: stale.createdAt, updated_at: stale.updatedAt, deleted_at: null, name: 'stale', category: 'x', mode: 'weighted' }], { onConflict: 'user_id,id' })
      .select('id')
    expect(accepted).toEqual([])
    await syncOnce({ db: b, client: clientB }, user1)
    expect((await b.exercises.get(squat.id))?.name).toBe('fresh')
    expect((await b.exercises.get(squat.id))?.dirty).toBe(0)

    // Delete propagates, also to the storage object.
    await softDeleteRow(a.media, media.id)
    await syncOnce({ db: a, client: clientA }, user1)
    await syncOnce({ db: b, client: clientB }, user1)
    expect((await b.media.get(media.id))?.deletedAt).not.toBeNull()
    expect(await b.mediaBlobs.get(media.id)).toBeUndefined()
    const { error: gone } = await clientB.storage.from('media').download(mediaPath(user1, media.id))
    expect(gone).not.toBeNull()

    // A third device paginates in small pages and ends up identical.
    const c = await device('c')
    for (const name of ['exercises', 'workouts', 'sessions', 'scheduleRules', 'scheduleOverrides', 'media', 'setLogs'] as const) {
      await pullTable({ db: c, client: clientB, pageSize: 4 }, user1, name)
    }
    const strip = (rows: { id: string; dirty: number }[]) => rows.map(({ dirty: _d, ...r }) => r).sort((x, y) => x.id.localeCompare(y.id))
    expect(strip(await c.exercises.toArray())).toEqual(strip(await a.exercises.toArray()))
    expect(strip(await c.exercises.toArray())).toEqual(strip(await b.exercises.toArray()))
  })

  it('RLS isolates accounts; storage is limited to the own folder; anon sees nothing', async () => {
    // The other account cannot see user 1's rows.
    const { data: visible } = await clientX.from('exercises').select('id')
    expect(visible).toEqual([])
    // ...cannot write rows as user 1...
    const { error: forged } = await clientX
      .from('exercises')
      .insert({ user_id: user1, id: crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), name: 'x', mode: 'reps' })
    expect(forged?.message).toMatch(/row-level security/)
    // ...cannot touch user 1's storage folder.
    const { error: up } = await clientX.storage.from('media').upload(`${user1}/intruder`, new Blob(['x']), { upsert: true })
    expect(up).not.toBeNull()
    const { data: own, error: ownErr } = await clientX.storage.from('media').upload(`${user2}/mine`, new Blob(['x']), { upsert: true })
    expect(ownErr).toBeNull()
    expect(own?.path).toBe(`${user2}/mine`)

    // The other account syncs its own seeds with the same deterministic ids: no clash.
    const x = await device('x')
    await x.exercises.bulkPut(seedExercises)
    const r = await syncOnce({ db: x, client: clientX }, user2)
    expect(r.failed).toEqual([])
    expect(r.pushed).toBe(seedExercises.length)
    expect(await x.exercises.count()).toBe(seedExercises.length)

    // Anonymous: no rows.
    const anon = newClient()
    const { data: anonRows } = await anon.from('exercises').select('id')
    expect(anonRows ?? []).toEqual([])
  })
})
