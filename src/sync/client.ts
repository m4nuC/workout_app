// Supabase client from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
// null when either is missing: the app then runs local-only (sync disabled).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim()

export const supabaseUrl = url || null

export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: {
          persistSession: true, // session kept in localStorage across reloads / app restarts
          autoRefreshToken: true,
          detectSessionInUrl: true, // email confirmation links land back in the app
          storageKey: 'workout-auth',
        },
      })
    : null
