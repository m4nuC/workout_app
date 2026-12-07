import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

// Tracing off: with retain-on-failure traces, Playwright 1.65 intermittently
// fails at context close (ENOENT on its trace recording) in tests that download.
test.use({ viewport: { width: 390, height: 844 }, trace: 'off' })

const SEED_WORKOUT = 'Elliptical + Norwegian 4×4'
const SEED_WORKOUT_ID = '5eed0001-0000-4000-8000-000000000001'

/** Read every row of an object store of the app's IndexedDB. */
async function readStore(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    (storeName) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const req = indexedDB.open('workout-app')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          if (!idb.objectStoreNames.contains(storeName)) {
            idb.close()
            return resolve([])
          }
          const all = idb.transaction(storeName).objectStore(storeName).getAll()
          all.onsuccess = () => {
            idb.close()
            resolve(all.result as Record<string, unknown>[])
          }
          all.onerror = () => reject(all.error)
        }
      }),
    store,
  )
}

async function openSettings(page: Page) {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  // Wait for the first-launch seed.
  await expect.poll(async () => (await readStore(page, 'workouts')).length).toBeGreaterThan(0)
}

async function exportJson(page: Page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export JSON' }).click()])
  expect(download.suggestedFilename()).toMatch(/^workout-export-\d{4}-\d{2}-\d{2}\.json$/)
  return JSON.parse(await readFile(await download.path(), 'utf8'))
}

test('settings renders with sync disabled when no Supabase env is set', async ({ page }) => {
  await openSettings(page)
  await expect(page.getByTestId('sync-status')).toHaveText('Sync off')
  await expect(page.getByText('Sync is not configured in this build')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Preferences' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Data' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'About' })).toBeVisible()
  await expect(page.getByTestId('build-id')).toHaveText('dev')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('sound toggle persists across reloads', async ({ page }) => {
  await openSettings(page)
  const toggle = page.getByRole('switch', { name: /Sound cues/ })
  await expect(toggle).toHaveAttribute('aria-checked', 'true') // default on
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await expect(page.getByRole('switch', { name: /Sound cues/ })).toHaveAttribute('aria-checked', 'false')
  const kv = await readStore(page, 'kv')
  expect(kv).toEqual(expect.arrayContaining([{ key: 'sound', value: false }, { key: 'soundEnabled', value: false }]))
  await page.getByRole('switch', { name: /Sound cues/ }).click()
  await expect(page.getByRole('switch', { name: /Sound cues/ })).toHaveAttribute('aria-checked', 'true')
})

test('export downloads valid JSON containing the seeded workout; CSV downloads too', async ({ page }) => {
  await openSettings(page)
  const data = await exportJson(page)
  expect(data.format).toBe('workout-app-export')
  expect(data.tables.workouts.map((w: { name: string }) => w.name)).toContain(SEED_WORKOUT)
  expect(data.tables.exercises.map((e: { name: string }) => e.name)).toEqual(expect.arrayContaining(['Elliptical', 'Airbike']))

  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export set logs/ }).click()])
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)
  expect((await readFile(await csv.path(), 'utf8')).split('\r\n')[0]).toMatch(/^session_date,session,exercise,/)
})

test('import round-trips an export and merges newer rows', async ({ page }) => {
  await openSettings(page)
  const data = await exportJson(page)

  // Same file back: nothing changes.
  await page.getByTestId('import-file').setInputFiles({ name: 'same.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await expect(page.getByRole('status')).toContainText('Nothing to import')

  // Edited file: the seeded workout renamed later + one new exercise.
  const later = new Date(Date.now() + 60_000).toISOString()
  const workout = data.tables.workouts.find((w: { id: string }) => w.id === SEED_WORKOUT_ID)
  workout.name = 'Imported workout'
  workout.updatedAt = later
  data.tables.exercises.push({ ...data.tables.exercises[0], id: '0b0e7c6e-6f4c-4d5f-9b8a-000000000001', name: 'Imported exercise', updatedAt: later })
  await page.getByTestId('import-file').setInputFiles({ name: 'edited.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await expect(page.getByRole('status')).toContainText('Imported 1 new and 1 updated items')

  const workouts = await readStore(page, 'workouts')
  expect(workouts.find((w) => w.id === SEED_WORKOUT_ID)).toMatchObject({ name: 'Imported workout', updatedAt: later, dirty: 1 })
  expect((await readStore(page, 'exercises')).map((e) => e.name)).toContain('Imported exercise')

  // Export again: the import shows up.
  const again = await exportJson(page)
  expect(again.tables.workouts.map((w: { name: string }) => w.name)).toContain('Imported workout')

  // Not an export file: plain error.
  await page.getByTestId('import-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') })
  await expect(page.getByRole('alert')).toContainText('not a Workout export')
})
