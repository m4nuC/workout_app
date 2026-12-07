import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.PORT) || 5173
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
    command: 'npm run dev',
    url: baseURL,
    reuseExistingServer: true,
    env: { PORT: String(port) },
    timeout: 60_000,
  },
})
