import { defineConfig, devices } from '@playwright/test'

// Own port, away from `npm run dev` (5173), so tests never reuse a dev server
// that has Supabase configured through .env.local.
const port = Number(process.env.PORT) || 5199
const baseURL = `http://localhost:${port}`

export default defineConfig({
  testDir: './e2e',
  // Fails fast if the reused server on PORT is another app (see file).
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 390, height: 844 },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    // --bypass-lock: allowed next to a running `npm run dev` of this project.
    command: 'npx vite --bypass-lock --strictPort',
    url: baseURL,
    reuseExistingServer: true,
    // Empty Supabase vars override .env.local: tests run the local-only app (no login).
    env: { PORT: String(port), VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    timeout: 60_000,
  },
})
