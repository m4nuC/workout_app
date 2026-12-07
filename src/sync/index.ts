// Public entry of the sync module (WP-E).
//   startSync()     — call once at app start (src/main.tsx)
//   useSyncStore    — status / lastSyncedAt / pending / error / email
//   sync.syncNow(), sync.signIn(), sync.signUp(), sync.signOut()
//   ensureMediaBlob(id) — download a media blob that only exists in Storage
import { db } from '../db/db'
import { setMissingMediaBlobFetcher } from '../db/media'
import { supabase } from './client'
import { createSyncController, createSyncStore } from './controller'

export type { SyncState, SyncStatus, AuthResult } from './controller'
export { supabase, supabaseUrl } from './client'

export const useSyncStore = createSyncStore()

export const sync = createSyncController({ db, client: supabase, store: useSyncStore })

export const syncEnabled = supabase !== null

/** Download a media blob on demand (no-op when local, signed out, offline, or sync disabled). */
export const ensureMediaBlob = (id: string) => sync.ensureMediaBlob(id)

let started = false
export function startSync(): void {
  if (started) return
  started = true
  setMissingMediaBlobFetcher(ensureMediaBlob)
  sync.start()
}
