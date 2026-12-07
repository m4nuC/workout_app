import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

/** Read every row of an object store of the app's IndexedDB. */
async function readStore(page: import('@playwright/test').Page, store: string): Promise<Record<string, unknown>[]> {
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

test('bottom nav reaches every top-level page on a phone', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true })
  await expect(nav).toHaveCount(1)

  for (const [label, path] of [
    ['Calendar', '/calendar'],
    ['Workouts', '/workouts'],
    ['Library', '/library'],
    ['Settings', '/settings'],
    ['Today', '/'],
  ] as const) {
    await nav.getByRole('link', { name: label }).click()
    await expect(page).toHaveURL(path)
    await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible()
    await expect(nav.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page')
  }

  // No horizontal scroll at 390 px.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('player routes render full screen without nav', async ({ page }) => {
  await page.goto('/play/some-session')
  await expect(page.getByRole('heading', { level: 1, name: 'Player' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
})

test('first launch seeds "Elliptical + Norwegian 4×4" into IndexedDB', async ({ page }) => {
  await page.goto('/')
  await expect
    .poll(async () => (await readStore(page, 'workouts')).map((w) => w.name))
    .toContain('Elliptical + Norwegian 4×4')
  const exercises = (await readStore(page, 'exercises')).map((e) => e.name)
  expect(exercises).toEqual(expect.arrayContaining(['Elliptical', 'Airbike']))
  const overrides = await readStore(page, 'scheduleOverrides')
  expect(overrides).toEqual([expect.objectContaining({ date: '2026-12-07', action: 'add', ruleId: null })])
})
