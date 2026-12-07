import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { seedIfEmpty } from '@/db/seed'
import './index.css'

import { startSync, syncEnabled } from '@/sync'
import { startAccount } from '@/sync/account'

// Without Supabase the app is local-only: starter data is created on first
// launch. With Supabase, nothing is created or shown before sign-in; the
// starter data is added to the account after its first sync (sync/account.ts).
if (syncEnabled) {
  startAccount()
  startSync()
} else {
  seedIfEmpty()
    .catch((err) => console.error('Seeding failed', err))
    .finally(() => startSync())
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
