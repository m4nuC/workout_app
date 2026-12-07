// Device ownership: when sync is configured, the data on a device belongs to
// one signed-in account.
//   - No owner  → the app shows only the login screen (see app/AuthGate).
//   - Sign in   → this account owns the device; its data is pulled, and the
//                 starter data is created only if the account is still empty.
//   - Sign out  → local data is removed (it stays in the account).
// The owner is remembered locally (not derived from the live Supabase
// session) so the app keeps working offline at the gym.
import { create } from 'zustand'
import { db, SYNCED_TABLES } from '../db/db'
import { seedIfEmpty } from '../db/seed'
import { supabase, sync, syncEnabled, useSyncStore } from './index'
import type { AuthResult } from './controller'

const OWNER_KEY = 'workout.owner'

export interface Owner {
  id: string
  email: string | null
}

interface AccountState {
  owner: Owner | null
  /** False while we don't know yet whether a stored session exists. */
  ready: boolean
}

function readOwner(): Owner | null {
  try {
    const raw = localStorage.getItem(OWNER_KEY)
    const o = raw ? (JSON.parse(raw) as Owner) : null
    return o && typeof o.id === 'string' ? o : null
  } catch {
    return null
  }
}

function writeOwner(owner: Owner | null) {
  if (owner) localStorage.setItem(OWNER_KEY, JSON.stringify(owner))
  else localStorage.removeItem(OWNER_KEY)
  useAccount.setState({ owner })
}

export const useAccount = create<AccountState>()(() => ({ owner: null, ready: !syncEnabled }))

/** True when the app must show the login screen instead of its content. */
export const selectLocked = (s: AccountState) => syncEnabled && s.ready && !s.owner

/** Remove everything stored on this device (all tables, media files, settings, sync cursors). */
export async function clearLocalData(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) await table.clear()
  })
}

async function pendingCount(): Promise<number> {
  let n = 0
  for (const name of SYNCED_TABLES) n += await db.table(name).where('dirty').equals(1).count()
  return n
}

let started = false
/** Call once at app start, before rendering matters (src/main.tsx). No-op without Supabase. */
export function startAccount(): void {
  if (started || !syncEnabled || !supabase) return
  started = true

  const stored = readOwner()
  if (stored) useAccount.setState({ owner: stored, ready: true })
  else {
    // A device signed in before ownership existed: adopt its session.
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        const u = data.session?.user
        if (u && !readOwner()) writeOwner({ id: u.id, email: u.email ?? null })
      })
      .catch(() => undefined)
      .finally(() => useAccount.setState({ ready: true }))
  }

  useSyncStore.subscribe((s, prev) => {
    // Signed in: this account owns the device.
    if (s.userId && s.userId !== useAccount.getState().owner?.id) writeOwner({ id: s.userId, email: s.email })
    // After a successful sync we know what the account holds: create the
    // starter data only if it is still empty (it is then uploaded as the user's).
    if (s.userId && s.lastSyncedAt && s.lastSyncedAt !== prev.lastSyncedAt && !s.error) {
      void seedIfEmpty().catch((err) => console.error('Seeding failed', err))
    }
  })
}

/**
 * Sign in. If the device held another account's data, the sync engine removes
 * it before pulling this account's (engine.prepareForUser).
 */
export const signIn = (email: string, password: string): Promise<AuthResult> => sync.signIn(email, password)

export const signUp = (email: string, password: string): Promise<AuthResult> => sync.signUp(email, password)

export interface SignOutResult {
  done: boolean
  /** Changes that could not be uploaded; pass `force` to sign out anyway and lose them. */
  pending: number
}

/**
 * Sign out and remove this device's data. Tries to upload pending changes
 * first; if some remain, nothing happens unless `force` is set.
 */
export async function signOutAndClear(opts: { force?: boolean } = {}): Promise<SignOutResult> {
  await sync.syncNow()
  const pending = await pendingCount()
  if (pending > 0 && !opts.force) return { done: false, pending }
  await sync.signOut()
  await clearLocalData()
  writeOwner(null)
  return { done: true, pending }
}
