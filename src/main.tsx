import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { seedIfEmpty } from '@/db/seed'
import './index.css'

import { startSync } from '@/sync'

// First launch: starter exercises + the first workout (no-op afterwards).
// Then background sync with Supabase (disabled when not configured).
seedIfEmpty()
  .catch((err) => console.error('Seeding failed', err))
  .finally(() => startSync())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
