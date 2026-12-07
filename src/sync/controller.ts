// Runs the sync engine in the background: triggers, auth, status store.
//
// Triggers: start, sign-in, `online`, app back in the foreground, an
// interval, local writes (debounced, via a live query on dirty rows), and
// syncNow(). Runs never overlap (one in-flight promise per controller plus a
// Web Lock across tabs); a request during a run schedules one more run.
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { liveQuery, type Subscription } from 'dexie'
import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { SYNCED_TABLES, type WorkoutDB } from '../db/db'
import { ensureMediaBlob, KV, prefetchImages, syncOnce, type SyncDeps, type SyncReport } from './engine'

export type SyncStatus = 'disabled' | 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error'

export interface SyncState {
  status: SyncStatus
  lastSyncedAt: string | null // ISO, last successful run
  pending: number // local changes not pushed yet
  error: string | null // plain-language message of the last failure
  email: string | null // signed-in account
  userId: string | null
}

export type SyncStore = UseBoundStore<StoreApi<SyncState>>

export function createSyncStore(): SyncStore {
  return create<SyncState>()(() => ({ status: 'disabled', lastSyncedAt: null, pending: 0, error: null, email: null, userId: null }))
}

export interface SyncControllerOptions {
  db: WorkoutDB
  client: SupabaseClient | null
  store: SyncStore
  intervalMs?: number // periodic sync while the app is open
  debounceMs?: number // delay after a local write
  /** Replaces the engine run (tests). */
  run?: (deps: SyncDeps, userId: string) => Promise<SyncReport>
  isOnline?: () => boolean
}

export interface AuthResult {
  error: string | null
  needsConfirmation?: boolean // sign-up: confirm the email before signing in
}

export interface SyncController {
  start(): void
  stop(): void
  /** Run a sync now (or right after the running one). Resolves when done; never throws. */
  syncNow(): Promise<void>
  /** Schedule a sync after `delayMs` (debounced). */
  requestSync(delayMs?: number): void
  signIn(email: string, password: string): Promise<AuthResult>
  signUp(email: string, password: string): Promise<AuthResult>
  /** Signs out on this device only; local data is kept. */
  signOut(): Promise<AuthResult>
  /** Download a media blob that exists only in Storage (no-op when local / not possible). */
  ensureMediaBlob(id: string): Promise<Blob | undefined>
}

const plainError = (err: unknown): string => {
  const msg = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err)
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return 'Could not reach the sync server. Check the connection.'
  if (/jwt|refresh token|not authenticated/i.test(msg)) return `Your session expired. Sign in again. (${msg})`
  return msg
}

export function createSyncController(opts: SyncControllerOptions): SyncController {
  const { db, client, store } = opts
  const intervalMs = opts.intervalMs ?? 60_000
  const debounceMs = opts.debounceMs ?? 2_000
  const run = opts.run ?? syncOnce
  const isOnline = opts.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false)

  let started = false
  let running: Promise<void> | null = null
  let again = false
  let busy = false
  let debounce: ReturnType<typeof setTimeout> | null = null
  let interval: ReturnType<typeof setInterval> | null = null
  let dirtySub: Subscription | null = null
  let authUnsub: (() => void) | null = null
  let lastSignature = ''
  const cleanups: (() => void)[] = []

  const set = (patch: Partial<SyncState>) => {
    store.setState(patch)
    store.setState({ status: deriveStatus() })
  }

  function deriveStatus(): SyncStatus {
    const s = store.getState()
    if (!client) return 'disabled'
    if (!s.userId) return 'signed-out'
    if (busy) return 'syncing'
    if (!isOnline()) return 'offline'
    if (s.error) return 'error'
    return 'idle'
  }

  async function runLoop(): Promise<void> {
    do {
      again = false
      const userId = store.getState().userId
      if (!client || !userId || !isOnline()) break
      busy = true
      set({})
      const deps: SyncDeps = { db, client }
      try {
        const exec = async () => run(deps, userId)
        const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
        const report = locks ? await locks.request('workout-sync', exec) : await exec()
        const failed = report.failed
        set({
          lastSyncedAt: new Date().toISOString(),
          error: failed.length ? `${failed.length} change${failed.length === 1 ? '' : 's'} could not be synced: ${failed[0].message}` : null,
        })
        void prefetchImages(deps).catch(() => undefined)
      } catch (err) {
        set({ error: plainError(err) })
      } finally {
        busy = false
        set({})
      }
    } while (again)
  }

  function syncNow(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = runLoop().finally(() => {
      running = null
    })
    return running
  }

  function requestSync(delayMs = debounceMs) {
    if (!client) return
    if (debounce) clearTimeout(debounce)
    debounce = setTimeout(() => {
      debounce = null
      void syncNow()
    }, delayMs)
  }

  function applySession(session: Session | null) {
    const userId = session?.user.id ?? null
    const email = session?.user.email ?? null
    const prev = store.getState().userId
    set({ userId, email, error: userId === prev ? store.getState().error : null })
    if (userId && userId !== prev) requestSync(0)
  }

  function watchPending() {
    // Fires on every write to a synced table. Signature = count + newest dirty
    // updatedAt, so an edit of an already-dirty row still schedules a sync;
    // sync's own writes only lower the count and do not reschedule.
    const observable = liveQuery(async () => {
      let count = 0
      let newest = ''
      for (const name of SYNCED_TABLES) {
        const rows = await db.table(name).where('dirty').equals(1).toArray()
        count += rows.length
        for (const r of rows as { updatedAt: string }[]) if (r.updatedAt > newest) newest = r.updatedAt
      }
      return { count, signature: `${count}|${newest}` }
    })
    dirtySub = observable.subscribe({
      next: ({ count, signature }) => {
        const changed = signature !== lastSignature
        lastSignature = signature
        set({ pending: count })
        if (changed && count > 0) requestSync()
      },
      error: (err) => console.error('Pending-changes query failed', err),
    })
  }

  function listen(target: EventTarget | undefined, type: string, fn: () => void) {
    if (!target) return
    target.addEventListener(type, fn)
    cleanups.push(() => target.removeEventListener(type, fn))
  }

  return {
    start() {
      if (started) return
      started = true
      void db.kv.get(KV.lastSyncedAt).then((e) => {
        if (e && !store.getState().lastSyncedAt) set({ lastSyncedAt: String(e.value) })
      })
      watchPending()
      if (!client) {
        set({})
        return
      }
      set({})
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        // Do not call Supabase from inside this callback (supabase-js deadlock note): defer.
        setTimeout(() => applySession(session), 0)
      })
      authUnsub = () => data.subscription.unsubscribe()
      void client.auth.getSession().then(({ data: d }) => applySession(d.session))

      const win = typeof window !== 'undefined' ? window : undefined
      listen(win, 'online', () => {
        set({})
        requestSync(0)
      })
      listen(win, 'offline', () => set({}))
      listen(typeof document !== 'undefined' ? document : undefined, 'visibilitychange', () => {
        if (document.visibilityState === 'visible') requestSync(0)
      })
      interval = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void syncNow()
      }, intervalMs)
    },

    stop() {
      started = false
      if (debounce) clearTimeout(debounce)
      if (interval) clearInterval(interval)
      dirtySub?.unsubscribe()
      authUnsub?.()
      cleanups.splice(0).forEach((f) => f())
      debounce = interval = dirtySub = authUnsub = null
    },

    syncNow,
    requestSync,

    async signIn(email, password) {
      if (!client) return { error: 'Sync is not configured.' }
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password })
      if (error) return { error: error.message }
      applySession(data.session)
      return { error: null }
    },

    async signUp(email, password) {
      if (!client) return { error: 'Sync is not configured.' }
      const { data, error } = await client.auth.signUp({ email: email.trim(), password })
      if (error) return { error: error.message }
      if (!data.session) return { error: null, needsConfirmation: true }
      applySession(data.session)
      return { error: null }
    },

    async signOut() {
      if (!client) return { error: null }
      const { error } = await client.auth.signOut({ scope: 'local' })
      applySession(null)
      return { error: error ? error.message : null }
    },

    async ensureMediaBlob(id) {
      if (!client || !store.getState().userId || !isOnline()) return undefined
      try {
        return await ensureMediaBlob({ db, client }, id)
      } catch {
        return undefined
      }
    },
  }
}
