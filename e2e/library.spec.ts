import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

/** Write rows straight into an object store of the app's IndexedDB. */
async function putRows(page: Page, store: string, rows: Record<string, unknown>[]): Promise<void> {
  await page.evaluate(
    ([storeName, items]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('workout-app')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(storeName, 'readwrite')
          for (const item of items) tx.objectStore(storeName).put(item)
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    [store, rows] as const,
  )
}

/** Size of every stored media blob of an exercise (decoded in the page). */
async function storedImageSizes(page: Page, exerciseId: string): Promise<{ type: string; width: number; height: number }[]> {
  return page.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('workout-app')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(['media', 'mediaBlobs'])
          const media = tx.objectStore('media').getAll()
          media.onsuccess = () => {
            const rows = (media.result as { id: string; exerciseId: string; deletedAt: string | null }[]).filter((m) => m.exerciseId === id && !m.deletedAt)
            const blobs = tx.objectStore('mediaBlobs').getAll()
            blobs.onsuccess = async () => {
              idb.close()
              const byId = new Map((blobs.result as { id: string; blob: Blob }[]).map((b) => [b.id, b.blob]))
              const out = []
              for (const row of rows) {
                const blob = byId.get(row.id)!
                const bmp = await createImageBitmap(blob)
                out.push({ type: blob.type, width: bmp.width, height: bmp.height })
              }
              resolve(out)
            }
          }
        }
      }),
    exerciseId,
  )
}

/** A large PNG (2400 × 1200) drawn in the page, returned as bytes. */
async function bigPng(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 2400
    c.height = 1200
    const ctx = c.getContext('2d')!
    const g = ctx.createLinearGradient(0, 0, 2400, 1200)
    g.addColorStop(0, '#b6f23a')
    g.addColorStop(1, '#4cc3ff')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 2400, 1200)
    ctx.fillStyle = '#0b0d10'
    ctx.font = 'bold 200px sans-serif'
    ctx.fillText('SQUAT', 700, 700)
    return c.toDataURL('image/png').split(',')[1]
  })
  return Buffer.from(b64, 'base64')
}

const row = (id: string, at: string) => ({ id, createdAt: at, updatedAt: at, deletedAt: null, dirty: 0 })

function seededHistory(exerciseId: string) {
  const days = [
    { id: 'e2e-lib-s1', day: '2026-11-02', sets: [[40, 8], [42.5, 8], [45, 6]] },
    { id: 'e2e-lib-s2', day: '2026-11-09', sets: [[42.5, 8], [45, 8], [47.5, 6]] },
    { id: 'e2e-lib-s3', day: '2026-11-16', sets: [[45, 8], [47.5, 8], [50, 6]] },
  ]
  const sessions = days.map((d, i) => ({
    ...row(d.id, `${d.day}T18:00:00.000Z`),
    workoutId: null,
    workoutName: `Legs ${i + 1}`,
    items: [],
    status: 'done',
    startedAt: `${d.day}T18:00:00.000Z`,
    endedAt: `${d.day}T19:00:00.000Z`,
    plannedDate: null,
    note: '',
    player: null,
  }))
  const logs = days.flatMap((d) => [
    {
      ...row(`${d.id}-w`, `${d.day}T18:05:00.000Z`),
      sessionId: d.id,
      exerciseId,
      blockId: 'b',
      setId: `${d.id}-w`,
      round: 1,
      order: 0,
      setType: 'warmup',
      mode: 'weighted',
      planned: { reps: 10, weightKg: 20 },
      actual: { reps: 10, weightKg: 20 },
      workSec: 30,
      restSec: 60,
      startedAt: `${d.day}T18:04:00.000Z`,
      completedAt: `${d.day}T18:05:00.000Z`,
      skipped: false,
      note: '',
    },
    ...d.sets.map(([kg, reps], i) => ({
      ...row(`${d.id}-${i}`, `${d.day}T18:1${i}:00.000Z`),
      sessionId: d.id,
      exerciseId,
      blockId: 'b',
      setId: `${d.id}-${i}`,
      round: 1,
      order: i + 1,
      setType: 'work',
      mode: 'weighted',
      planned: { reps, weightKg: kg },
      actual: { reps, weightKg: kg, rpe: 8 },
      workSec: 40,
      restSec: 90,
      startedAt: `${d.day}T18:1${i}:00.000Z`,
      completedAt: `${d.day}T18:1${i}:30.000Z`,
      skipped: false,
      note: '',
    })),
  ])
  return { sessions, logs }
}

test('library: create → edit → upload image → exercise page with history and chart → delete', async ({ page }) => {
  const name = `Goblet Squat ${Date.now()}`

  // --- list, search, filters (seeded starter set)
  await page.goto('/library')
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()
  const list = page.getByRole('list', { name: 'Exercises' })
  await expect(list.getByRole('link', { name: /Back Squat/ })).toBeVisible()
  await expect(list.getByRole('link', { name: /Back Squat/ })).toContainText('Weighted')
  await page.getByRole('searchbox', { name: 'Search exercises' }).fill('plank')
  await expect(list.getByRole('link')).toHaveCount(2) // Plank, Side Plank
  await page.getByRole('button', { name: 'Clear search' }).click()
  await page.getByRole('group', { name: 'Category filter' }).getByRole('button', { name: 'Climbing' }).click()
  await expect(list.getByRole('link')).toHaveCount(2) // Boulder, Route
  await page.getByRole('group', { name: 'Category filter' }).getByRole('button', { name: 'All' }).click()
  await page.getByRole('group', { name: 'Tag filter' }).getByRole('button', { name: 'barbell' }).click()
  await expect(list.getByRole('link')).toHaveCount(4)
  await page.getByRole('group', { name: 'Tag filter' }).getByRole('button', { name: 'barbell' }).click()

  // --- create
  await page.getByRole('link', { name: 'New' }).click()
  await expect(page).toHaveURL('/library/new/edit')
  await page.getByRole('button', { name: 'Create exercise' }).click()
  await expect(page.getByText('Give the exercise a name.')).toBeVisible()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Category').selectOption('Strength')
  await page.getByLabel('Tracking mode').selectOption('reps')
  await expect(page.getByLabel('Max weight (1RM)')).toHaveCount(0)
  await page.getByLabel('Tracking mode').selectOption('hold')
  await expect(page.getByRole('switch', { name: /Per side/ })).toBeVisible()
  await page.getByLabel('Tracking mode').selectOption('weighted')
  await page.getByLabel('Max weight (1RM)').fill('40')
  await page.getByLabel('Max weight (1RM)').press('Enter')
  await page.getByLabel('Description').fill('Hold the bell at the chest, sit between the hips.')
  await page.getByLabel('Add tag').fill('kettlebell')
  await page.getByLabel('Add tag').press('Enter')
  await expect(page.getByLabel('Tags')).toContainText('kettlebell')
  await page.getByLabel('Video link').fill('https://youtu.be/dQw4w9WgXcQ')
  await expect(page.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Create exercise' }).click()

  await expect(page).toHaveURL(/\/library\/[0-9a-f-]{36}$/)
  const exerciseId = page.url().split('/').pop()!
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByText('Strength · Weighted')).toBeVisible()
  await expect(page.getByLabel('Max weight (1RM)')).toHaveValue('40')
  await expect(page.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toHaveCount(1)

  // --- edit
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(page).toHaveURL(`/library/${exerciseId}/edit`)
  await expect(page.getByLabel('Name')).toHaveValue(name)
  await page.getByLabel('Name').fill(`${name} Heavy`)
  await page.getByLabel('Load increment').fill('2')
  await page.getByLabel('Load increment').press('Enter')

  // --- upload an image (2400 × 1200 → stored ≤ 1600 px)
  await page.getByTestId('media-file-input').setInputFiles({ name: 'squat.png', mimeType: 'image/png', buffer: await bigPng(page) })
  await expect(page.getByTestId('media-item')).toHaveCount(1)
  await expect(page.getByTestId('media-item').locator('img')).toBeVisible()
  const sizes = await storedImageSizes(page, exerciseId)
  expect(sizes).toEqual([{ type: 'image/png', width: 1600, height: 800 }])

  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(`/library/${exerciseId}`)
  await expect(page.getByRole('heading', { level: 1, name: `${name} Heavy` })).toBeVisible()
  await expect(page.getByTestId('media-gallery').locator('img')).toHaveCount(1)
  await expect(page.getByText('Load increment 2 kg')).toBeVisible()

  // --- seeded history → records, chart, history list
  const { sessions, logs } = seededHistory(exerciseId)
  await putRows(page, 'sessions', sessions)
  await putRows(page, 'setLogs', logs)
  await page.reload()

  const records = page.getByRole('region', { name: 'Personal records' })
  await expect(records.getByText('Heaviest weight')).toBeVisible()
  await expect(records.getByRole('link', { name: /Heaviest weight/ })).toContainText('50 kg')
  await expect(records.getByRole('link', { name: /Heaviest weight/ })).toHaveAttribute('href', '/sessions/e2e-lib-s3')

  const chart = page.getByTestId('progress-chart')
  await expect(chart.locator('svg.recharts-surface')).toBeVisible()
  await expect(chart.locator('.recharts-line-dot, .recharts-line-dots circle')).toHaveCount(3)
  await expect(chart).toHaveAttribute('aria-label', /Top set weight over 3 sessions, latest 50 kg/)
  await page.getByRole('tab', { name: 'Est. 1RM' }).click()
  await expect(chart).toHaveAttribute('aria-label', /Est\. 1RM over 3 sessions/)

  const history = page.getByRole('list', { name: 'Past performances' })
  const groups = history.locator(':scope > li')
  await expect(groups).toHaveCount(3)
  await expect(groups.first()).toContainText('Legs 3')
  await expect(groups.first()).toContainText('50 kg × 6')
  await expect(groups.first()).toContainText('Warm-up')
  await expect(groups.last()).toContainText('Legs 1')
  await expect(groups.first().getByRole('link')).toHaveAttribute('href', '/sessions/e2e-lib-s3')

  // --- quick max-weight edit (suggestion from logs: 50 × 6 → 60 kg)
  await expect(page.getByLabel('Max weight (1RM)')).toHaveValue('40')
  await page.getByRole('button', { name: 'Use 60 kg' }).click()
  await expect(page.getByLabel('Max weight (1RM)')).toHaveValue('60')
  await page.getByRole('button', { name: 'Increase' }).click()
  await expect(page.getByLabel('Max weight (1RM)')).toHaveValue('62')

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)

  // --- delete
  await page.getByRole('link', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Delete exercise' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page).toHaveURL('/library')
  await page.getByRole('searchbox', { name: 'Search exercises' }).fill('Goblet')
  await expect(page.getByText('No exercise matches')).toBeVisible()
  expect(await storedImageSizes(page, exerciseId)).toEqual([])
})
