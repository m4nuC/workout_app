import { afterEach, describe, expect, it } from 'vitest'
import { WorkoutDB } from '../db/db'
import { insertRow } from '../db/repo'
import type { Exercise, RowData } from '../domain/types'
import { createSyncController, createSyncStore, type SyncController, type SyncControllerOptions } from './controller'
import type { SyncReport } from './engine'
import { FakeSupabaseServer } from './testing/fakeSupabase'

const exerciseData = (name: string): RowData<Exercise> => ({
  name,
  category: 'Other',
  mode: 'reps',
  description: '',
  tags: [],
  videoUrl: null,
  maxWeightKg: null,
  loadIncrementKg: 2.5,
  perSide: false,
})

const emptyReport = (): SyncReport => ({ pulled: 0, pushed: 0, rejected: 0, uploaded: 0, failed: [] })

async function waitFor(cond: () => boolean | Promise<boolean>, ms = 2000) {
  const end = Date.now() + ms
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('waitFor timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}

let n = 0
const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const f of cleanup.splice(0)) await f()
})

async function setup(opts: Partial<SyncControllerOptions> & { signedInAs?: string | null } = {}) {
  const db = new WorkoutDB(`controller-test-${++n}`)
  await db.open()
  const server = new FakeSupabaseServer()
  server.users.set('me@example.com', { id: '11111111-1111-4111-8111-111111111111', password: 'secret1' })
  const client = opts.client === null ? null : (opts.client ?? server.client(opts.signedInAs ?? null))
  const store = createSyncStore()
  const controller: SyncController = createSyncController({ db, client, store, debounceMs: 20, intervalMs: 60_000, ...opts })
  cleanup.push(async () => {
    controller.stop()
    db.close()
    await db.delete()
  })
  return { db, server, store, controller }
}

describe('sync controller', () => {
  it('is disabled without a Supabase client but still counts local changes', async () => {
    const { db, store, controller } = await setup({ client: null })
    controller.start()
    await insertRow(db.exercises, exerciseData('Squat'))
    await waitFor(() => store.getState().pending === 1)
    expect(store.getState().status).toBe('disabled')
    await controller.syncNow() // no-op
    expect(store.getState().lastSyncedAt).toBeNull()
  })

  it('signed out → sign in → syncs; sign out keeps local data', async () => {
    const { db, server, store, controller } = await setup()
    await insertRow(db.exercises, exerciseData('Squat'))
    controller.start()
    await waitFor(() => store.getState().status === 'signed-out')

    expect((await controller.signIn('me@example.com', 'wrong')).error).toMatch(/invalid/i)
    expect((await controller.signIn('me@example.com', 'secret1')).error).toBeNull()
    await waitFor(() => store.getState().status === 'idle' && store.getState().lastSyncedAt !== null)
    expect(store.getState().email).toBe('me@example.com')
    expect(store.getState().pending).toBe(0)
    expect(server.rows('exercises').map((r) => r.name)).toEqual(['Squat'])

    await controller.signOut()
    expect(store.getState().status).toBe('signed-out')
    expect(await db.exercises.count()).toBe(1)
  })

  it('sign up creates the account and syncs', async () => {
    const { server, store, controller } = await setup()
    controller.start()
    await waitFor(() => store.getState().status === 'signed-out')
    expect(await controller.signUp('new@example.com', 'secret2')).toEqual({ error: null })
    await waitFor(() => store.getState().status === 'idle')
    expect(server.users.has('new@example.com')).toBe(true)
  })

  it('never runs two syncs at once; a request during a run queues exactly one more', async () => {
    let active = 0
    let maxActive = 0
    let runs = 0
    const run = async () => {
      runs++
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((r) => setTimeout(r, 30))
      active--
      return emptyReport()
    }
    const { store, controller } = await setup({ signedInAs: '11111111-1111-4111-8111-111111111111', run })
    controller.start()
    await waitFor(() => store.getState().userId !== null)
    await waitFor(() => runs >= 1) // sign-in trigger
    await waitFor(() => store.getState().status === 'idle')
    runs = 0
    await Promise.all([controller.syncNow(), controller.syncNow(), controller.syncNow(), controller.syncNow()])
    expect(maxActive).toBe(1)
    expect(runs).toBe(2)
  })

  it('syncs (debounced) after local writes', async () => {
    let runs = 0
    const { db, store, controller } = await setup({
      signedInAs: '11111111-1111-4111-8111-111111111111',
      run: async () => {
        runs++
        return emptyReport()
      },
    })
    controller.start()
    await waitFor(() => store.getState().status === 'idle' && runs >= 1)
    runs = 0
    await insertRow(db.exercises, exerciseData('A'))
    await insertRow(db.exercises, exerciseData('B'))
    await waitFor(() => runs >= 1)
    await new Promise((r) => setTimeout(r, 60))
    expect(runs).toBe(1)
  })

  it('reports errors plainly and recovers on the next successful run', async () => {
    let fail = true
    const { store, controller } = await setup({
      signedInAs: '11111111-1111-4111-8111-111111111111',
      run: async () => {
        if (fail) throw new TypeError('Failed to fetch')
        return emptyReport()
      },
    })
    controller.start()
    await waitFor(() => store.getState().status === 'error')
    expect(store.getState().error).toMatch(/could not reach/i)
    fail = false
    await controller.syncNow()
    expect(store.getState().status).toBe('idle')
    expect(store.getState().error).toBeNull()
  })

  it('reports rows that failed to push', async () => {
    const { store, controller } = await setup({
      signedInAs: '11111111-1111-4111-8111-111111111111',
      run: async () => ({ ...emptyReport(), failed: [{ table: 'exercises', id: 'x', message: 'Push exercises: invalid input' }] }),
    })
    controller.start()
    await waitFor(() => store.getState().status === 'error')
    expect(store.getState().error).toBe('1 change could not be synced: Push exercises: invalid input')
  })

  it('does not sync while offline', async () => {
    let runs = 0
    const { store, controller } = await setup({
      signedInAs: '11111111-1111-4111-8111-111111111111',
      isOnline: () => false,
      run: async () => {
        runs++
        return emptyReport()
      },
    })
    controller.start()
    await waitFor(() => store.getState().status === 'offline')
    await controller.syncNow()
    expect(runs).toBe(0)
  })
})
