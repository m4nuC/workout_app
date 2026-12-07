import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

// Optional screenshots for manual review: PLAYER_SHOTS=/some/dir npx playwright test e2e/player.spec.ts
const SHOTS = process.env.PLAYER_SHOTS
async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

type Rec = Record<string, unknown>

/**
 * Run a function in the page with the app's own modules (Vite serves the
 * sources, so this is the same code the app runs). `db` = '@/db', `domain` = '@/domain'.
 */
async function inApp<T, A = undefined>(page: Page, fn: string, arg?: A): Promise<T> {
  return page.evaluate(
    async ({ fn, arg }) => {
      const dbPath = '/src/db/index.ts'
      const domainPath = '/src/domain/index.ts'
      const db = await import(/* @vite-ignore */ dbPath)
      const domain = await import(/* @vite-ignore */ domainPath)
      const f = new Function('db', 'domain', 'arg', `return (${fn})(db, domain, arg)`)
      return f(db, domain, arg)
    },
    { fn, arg },
  ) as Promise<T>
}

async function sessionLogs(page: Page, sessionId: string): Promise<Rec[]> {
  return inApp<Rec[], string>(page, `async (db, _d, id) => db.listSetLogsForSession(id)`, sessionId)
}

async function boot(page: Page) {
  await page.clock.install({ time: new Date('2026-12-07T09:00:00') })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  // Wait for the first-launch seed (the seeded workout exists).
  await expect.poll(() => inApp<number>(page, `async (db) => (await db.listWorkouts()).length`)).toBeGreaterThan(0)
}

const timer = (page: Page) => page.getByTestId('big-timer')

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

test('short auto-advancing interval workout runs untouched to the summary and logs every set', async ({ page }) => {
  await boot(page)
  const sessionId = await inApp<string>(
    page,
    `async (db, domain) => {
      const ex = await db.createExercise({ name: 'Test Bike', mode: 'duration' })
      const w = await db.createWorkout({ name: 'Mini intervals', items: [
        domain.newBlock(ex.id, {
          sets: [1, 2, 3].map(() => domain.newPlannedSet('work', { durationSec: 3, intensity: 'Hard' })),
          restBetweenSetsSec: 2, restAfterSec: 0, activeRest: true, restIntensity: 'Easy spin',
        }),
      ] })
      return db.startSession({ workoutId: w.id })
    }`,
  )

  await page.goto(`/play/${sessionId}`)
  await expect(page.getByRole('heading', { name: 'Mini intervals' })).toBeVisible()
  await page.getByRole('button', { name: 'Start' }).click()

  const work = page.getByTestId('work-view')
  await expect(work).toContainText('Test Bike')
  await expect(work).toContainText('Set 1 of 3')
  await expect(work).toContainText('Hard')
  await expect(page.getByRole('button', { name: 'Done' })).toHaveCount(0) // auto step: no Done
  await shot(page, '1-work-auto')

  // Untouched: rests and sets follow each other by themselves.
  const rest = page.getByTestId('rest-view')
  await expect(rest).toBeVisible({ timeout: 6000 })
  await expect(rest).toContainText('Active rest')
  await expect(rest).toContainText('Easy spin')
  await expect(rest).toContainText('Next set starts automatically')
  await shot(page, '1-rest-auto')
  await expect(work).toContainText('Set 2 of 3', { timeout: 6000 })

  await expect(page).toHaveURL(new RegExp(`/play/${sessionId}/summary$`), { timeout: 20_000 })
  await expect(page.getByRole('heading', { level: 1, name: 'Summary' })).toBeVisible()

  const logs = await sessionLogs(page, sessionId)
  expect(logs.map((l) => [l.order, l.workSec, l.restSec, l.skipped, (l.actual as Rec).durationSec])).toEqual([
    [0, 3, 2, false, 3],
    [2, 3, 2, false, 3],
    [4, 3, null, false, 3],
  ])
  await expect(page.getByTestId('work-time')).toHaveText('0:09')
  await expect(page.getByTestId('rest-time')).toHaveText('0:04')
  await shot(page, '1-summary')
})

test('seeded "Elliptical + Norwegian 4×4": clock fast-forward, reload resumes at the right step and time, summary at the end', async ({ page }) => {
  await boot(page)
  const sessionId = await inApp<string>(page, `async (db, domain) => db.startSession({ workoutId: domain.SEED_IDS.firstWorkout })`)

  await page.goto(`/play/${sessionId}`)
  await expect(page.getByText('about 1 h 40 min')).toBeVisible()
  await page.getByRole('button', { name: 'Start' }).click()

  const work = page.getByTestId('work-view')
  await expect(work).toContainText('Elliptical')
  await expect(work).toContainText('Easy, zone 2')
  await expect(timer(page)).toHaveText(/^(1:00:00|59:5\d)$/)

  // 30 min on the elliptical.
  await page.clock.fastForward('30:00')
  await expect(timer(page)).toHaveText(/^(30:00|29:5\d)$/)
  await shot(page, '2-work-elliptical')

  // Reload mid-way: same step, same time left.
  await page.reload()
  await expect(work).toContainText('Elliptical')
  await expect(timer(page)).toHaveText(/^(30:00|29:5\d)$/)

  // +45 min → 75 min: elliptical (60) + warm-up (10) + interval 1 (4) done, 1 min into the first active rest.
  await page.clock.fastForward('45:00')
  const rest = page.getByTestId('rest-view')
  await expect(rest).toContainText('Active rest')
  await expect(rest).toContainText('Easy pedalling')
  await expect(rest).toContainText('Next set starts automatically')
  await expect(timer(page)).toHaveText(/^(2:00|1:5\d)$/)
  await expect(rest.getByTestId('next-name')).toContainText('Airbike')
  await expect(rest).toContainText('Set 2 of 4')
  await expect(page.getByTestId('total-elapsed')).toHaveText(/^1:15:0\d$/)
  // Result form of interval 1 is there (duration mode: distance / watts / calories / time).
  await expect(rest.getByLabel('Avg watts')).toBeVisible()
  await noHorizontalScroll(page)
  await shot(page, '2-rest-active')

  // Another reload in the rest: still there, still counting.
  await page.reload()
  await expect(rest).toContainText('Active rest')
  await expect(timer(page)).toHaveText(/^(2:00|1:5\d)$/)

  // Past the end (100 min total) → summary by itself.
  await page.clock.fastForward('30:00')
  await expect(page).toHaveURL(new RegExp(`/play/${sessionId}/summary$`))

  const logs = await sessionLogs(page, sessionId)
  expect(logs.map((l) => [l.workSec, l.restSec, l.skipped, l.setType])).toEqual([
    [3600, null, false, 'work'],
    [600, null, false, 'warmup'],
    [240, 180, false, 'work'],
    [240, 180, false, 'work'],
    [240, 180, false, 'work'],
    [240, null, false, 'work'],
    [300, null, false, 'cooldown'],
  ])
  // Timestamps reflect when each step really ended, not when we came back.
  const t = (iso: unknown) => new Date(iso as string).getTime()
  expect((t(logs[1].completedAt) - t(logs[0].startedAt)) / 60_000).toBeCloseTo(70, 3)
  await expect(page.getByTestId('total-duration')).toHaveText('1:40:00')
  await expect(page.getByTestId('work-time')).toHaveText('1:31:00')
  await expect(page.getByTestId('rest-time')).toHaveText('9:00')

  // Results typed at the end (the phone stayed on the console).
  await page.getByRole('button', { name: /Edit Set 1/ }).first().click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Distance (m)').fill('9500')
  await sheet.getByLabel('Distance (m)').press('Enter')
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('region', { name: 'Results' })).toContainText('9.5 km')
  await shot(page, '2-summary')
})

test('weighted block: Done → rest → edit result → overrun → next set → summary with a record', async ({ page }) => {
  await boot(page)
  const { sessionId } = await inApp<{ sessionId: string }>(
    page,
    `async (db, domain) => {
      const ex = await db.createExercise({ name: 'Test Bench', mode: 'weighted', maxWeightKg: 100, loadIncrementKg: 2.5 })
      // A previous session: 5 × 80 kg.
      const prev = await db.startSession()
      await db.addSetLog({ sessionId: prev, exerciseId: ex.id, blockId: 'old', setId: 'old', round: 1, order: 0, setType: 'work', mode: 'weighted',
        planned: { reps: 5, weightKg: 80 }, actual: { reps: 5, weightKg: 80 }, workSec: 30, restSec: 90,
        startedAt: '2026-12-01T09:00:00.000Z', completedAt: '2026-12-01T09:00:30.000Z', skipped: false, note: '' })
      await db.finishSession(prev, { startedAt: '2026-12-01T09:00:00.000Z', endedAt: '2026-12-01T10:00:00.000Z' })
      const w = await db.createWorkout({ name: 'Bench day', items: [
        domain.newBlock(ex.id, { sets: [1, 2].map(() => domain.newPlannedSet('work', { reps: 5, weightKg: 85 })), restBetweenSetsSec: 60, restAfterSec: 0 }),
      ] })
      return { sessionId: await db.startSession({ workoutId: w.id }) }
    }`,
  )

  await page.goto(`/play/${sessionId}`)
  await page.getByRole('button', { name: 'Start' }).click()
  const work = page.getByTestId('work-view')
  await expect(work).toContainText('Test Bench')
  await expect(work).toContainText('Set 1 of 2')
  await expect(page.getByTestId('target')).toHaveText('5 × 85 kg')
  await expect(page.getByTestId('last-time')).toContainText('5 × 80 kg')
  await expect(timer(page)).toHaveText('0:00') // stopwatch
  await page.clock.fastForward('00:25')
  await expect(timer(page)).toHaveText(/^0:2\d$/)
  await noHorizontalScroll(page)
  await shot(page, '3-work-weighted')

  // Pause freezes the clocks; resume continues where it stopped.
  const elapsedBefore = await page.getByTestId('total-elapsed').textContent()
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByRole('status')).toHaveText('Paused')
  const frozen = await timer(page).textContent()
  await page.clock.fastForward('02:00')
  await expect(timer(page)).toHaveText(frozen!)
  await expect(page.getByTestId('total-elapsed')).toHaveText(elapsedBefore!)
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByRole('status')).toHaveCount(0)

  // Exercise name → description sheet.
  await page.getByRole('button', { name: /Test Bench, show description/ }).click()
  await expect(page.getByRole('dialog', { name: 'Test Bench' })).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  await page.getByRole('button', { name: 'Done' }).click()

  // Rest: countdown from 1:00, result form prefilled with the plan.
  const rest = page.getByTestId('rest-view')
  await expect(rest).toContainText('Rest')
  await expect(timer(page)).toHaveText(/^(1:00|0:5\d)$/)
  const result = page.getByTestId('result-form')
  await expect(result.getByLabel('Reps')).toHaveValue('5')
  await expect(result.getByLabel('Weight (kg)')).toHaveValue('85')
  // Corrections: 6 reps at 87.5 kg, RPE 9.
  await result.getByLabel('Reps').fill('6')
  await result.getByLabel('Reps').press('Enter')
  await result.getByLabel('Weight (kg)').fill('87,5')
  await result.getByLabel('Weight (kg)').press('Enter')
  await result.getByLabel('RPE (optional)').selectOption('9')
  // +15 s / −15 s.
  await rest.getByRole('button', { name: '+15 s' }).click()
  await expect(timer(page)).toHaveText(/^(1:15|1:1\d)$/)
  await rest.getByRole('button', { name: '−15 s' }).click()
  await expect(timer(page)).toHaveText(/^(1:00|0:5\d)$/)
  // Next set adjusted live: 82.5 kg.
  await rest.getByRole('button', { name: 'Decrease' }).first().click() // Weight stepper of the next-set preview
  await expect(rest).toContainText('5 × 82.5 kg')
  await expect(rest.getByLabel('Weight (kg)').first()).toHaveValue('82.5')
  await shot(page, '3-rest-weighted')

  // Overrun: counts up in red.
  await page.clock.fastForward('01:30')
  await expect(timer(page)).toHaveText(/^\+0:3\d$/)
  await expect(timer(page)).toHaveClass(/text-danger/)
  await expect(rest).toContainText('Rest is over')
  await shot(page, '3-rest-overrun')

  await page.getByRole('button', { name: 'Skip rest' }).click()
  await expect(work).toContainText('Set 2 of 2')
  await expect(page.getByTestId('target')).toHaveText('5 × 82.5 kg')
  await page.clock.fastForward('00:20')
  await page.getByRole('button', { name: 'Done' }).click()

  // Last set done → summary.
  await expect(page).toHaveURL(new RegExp(`/play/${sessionId}/summary$`))
  const logs = await sessionLogs(page, sessionId)
  expect(logs).toHaveLength(2)
  expect(logs[0].actual).toEqual({ reps: 6, weightKg: 87.5, rpe: 9 })
  expect(logs[0].planned).toEqual({ reps: 5, weightKg: 85 })
  expect(logs[0].restSec as number).toBeGreaterThanOrEqual(90)
  expect(logs[0].restSec as number).toBeLessThan(95)
  expect(logs[1].actual).toEqual({ reps: 5, weightKg: 82.5 })

  const records = page.getByRole('region', { name: 'New records' })
  await expect(records).toContainText('Heaviest weight')
  await expect(records).toContainText('87.5 kg')
  await expect(records).toContainText('was 80 kg')
  const proposals = page.getByRole('region', { name: 'Proposals' })
  await expect(proposals).toContainText('New max 105 kg')
  await shot(page, '3-summary')
  await proposals.getByRole('button', { name: 'Apply' }).click()
  await expect(proposals).toContainText('Max updated to 105 kg')
  await expect.poll(() => inApp<number>(page, `async (db) => (await db.listExercises()).find((e) => e.name === 'Test Bench').maxWeightKg`)).toBe(105)

  await page.getByLabel('Session note').fill('Felt strong')
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page).toHaveURL(/\/$/)
  const session = await inApp<Rec, string>(page, `async (db, _d, id) => db.getSession(id)`, sessionId)
  expect(session).toMatchObject({ status: 'done', note: 'Felt strong', player: null })

  // A done session opens on its summary.
  await page.goto(`/play/${sessionId}`)
  await expect(page).toHaveURL(new RegExp(`/play/${sessionId}/summary$`))
})

test('ad-hoc empty session: add an exercise on the fly, do it, finish', async ({ page }) => {
  await boot(page)
  const sessionId = await inApp<string>(page, `async (db) => db.startSession()`)

  await page.goto(`/play/${sessionId}`)
  await expect(page.getByText('No exercises yet')).toBeVisible()
  await shot(page, '4-empty')
  await page.getByRole('button', { name: 'Add exercise' }).click()
  await page.getByLabel('Search exercises').fill('push')
  await page.getByRole('button', { name: /Push-up/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Add Push-up' })
  await expect(sheet).toBeVisible()
  await sheet.getByLabel('Sets', { exact: true }).fill('2')
  await sheet.getByLabel('Sets', { exact: true }).press('Enter')
  await sheet.getByLabel('Reps', { exact: true }).fill('12')
  await sheet.getByLabel('Reps', { exact: true }).press('Enter')
  await sheet.getByRole('button', { name: 'Add', exact: true }).click()

  const work = page.getByTestId('work-view')
  await expect(work).toContainText('Push-up')
  await expect(work).toContainText('Set 1 of 2')
  await expect(page.getByTestId('target')).toHaveText('12 reps')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('rest-view')).toBeVisible()
  await expect(page.getByTestId('result-form').getByLabel('Reps')).toHaveValue('12')
  await page.getByRole('button', { name: 'Skip rest' }).click()
  await expect(work).toContainText('Set 2 of 2')
  await page.getByRole('button', { name: 'Done' }).click()

  // Ad-hoc: stays on the player so another exercise can be added.
  await expect(page.getByText('All sets done')).toBeVisible()
  await page.getByRole('button', { name: 'Add exercise' }).click()
  await page.getByLabel('Search exercises').fill('plank')
  await page.getByRole('button', { name: /^Plank/ }).click()
  await page.getByRole('dialog', { name: 'Add Plank' }).getByRole('button', { name: 'Add', exact: true }).click()
  await expect(work).toContainText('Plank')
  await expect(work).toContainText('Set 1 of 3')

  // End early from the menu.
  await page.getByRole('button', { name: 'Workout menu' }).click()
  await page.getByRole('button', { name: 'End workout' }).click()
  await page.getByRole('dialog', { name: 'End workout?' }).getByRole('button', { name: 'End workout' }).click()
  await expect(page).toHaveURL(new RegExp(`/play/${sessionId}/summary$`))

  const results = page.getByRole('region', { name: 'Results' })
  await expect(results).toContainText('Push-up')
  await expect(results).toContainText('12 reps')
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page).toHaveURL(/\/$/)

  const session = await inApp<Rec, string>(page, `async (db, _d, id) => db.getSession(id)`, sessionId)
  expect(session.status).toBe('done')
  expect((session.items as Rec[]).length).toBe(2)
  const logs = await sessionLogs(page, sessionId)
  expect(logs.filter((l) => !l.skipped).map((l) => (l.actual as Rec).reps)).toEqual([12, 12])
})
