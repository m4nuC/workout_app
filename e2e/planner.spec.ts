import { expect, test, type Page } from '@playwright/test'

// WP-D: Today, Calendar (+ day sheet overrides), Schedule rules, session history.
// "Today" is pinned to Monday 7 Dec 2026 (the seeded one-off date).

// PLANNER_DESKTOP=1 runs the same checks at desktop width (for review screenshots).
test.use({ viewport: process.env.PLANNER_DESKTOP ? { width: 1280, height: 860 } : { width: 390, height: 844 } })

const TODAY = new Date('2026-12-07T10:00:00')
const SEED_WORKOUT = 'Elliptical + Norwegian 4×4'
const ELLIPTICAL = '5eed0000-0000-4000-8000-000000000001'
const AIRBIKE = '5eed0000-0000-4000-8000-000000000002'
const SHOTS = process.env.SHOTS // optional folder for review screenshots

type RowObj = Record<string, unknown>

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function readStore(page: Page, store: string): Promise<RowObj[]> {
  return page.evaluate(
    (storeName) =>
      new Promise<RowObj[]>((resolve, reject) => {
        const req = indexedDB.open('workout-app')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction(storeName).objectStore(storeName).getAll()
          all.onsuccess = () => {
            idb.close()
            resolve(all.result as RowObj[])
          }
          all.onerror = () => reject(all.error)
        }
      }),
    store,
  )
}

/** Write rows straight into the app's IndexedDB (reload afterwards so live queries see them). */
async function putRows(page: Page, store: string, rows: RowObj[]): Promise<void> {
  await page.evaluate(
    ({ storeName, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('workout-app')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(storeName, 'readwrite')
          for (const r of rows) tx.objectStore(storeName).put(r)
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { storeName: store, rows },
  )
}

const meta = (id: string) => ({ id, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null, dirty: 1 })
const iso = (local: string) => new Date(local).toISOString()

const workoutRow = (id: string, name: string) => ({ ...meta(id), name, note: '', items: [] })

function sessionRow(id: string, values: RowObj = {}): RowObj {
  return {
    ...meta(id),
    workoutId: 'w-strength-a',
    workoutName: 'Strength A',
    items: [],
    status: 'done',
    startedAt: iso('2026-12-03T18:00:00'),
    endedAt: iso('2026-12-03T19:40:00'),
    plannedDate: '2026-12-03',
    note: '',
    player: null,
    ...values,
  }
}

function logRow(id: string, sessionId: string, order: number, values: RowObj): RowObj {
  return {
    ...meta(id),
    sessionId,
    exerciseId: ELLIPTICAL,
    blockId: 'b1',
    setId: `set-${id}`,
    round: 1,
    order,
    setType: 'work',
    mode: 'duration',
    planned: {},
    actual: {},
    workSec: 240,
    restSec: 180,
    startedAt: iso('2026-12-03T18:00:00'),
    completedAt: iso('2026-12-03T18:04:00'),
    skipped: false,
    note: '',
    ...values,
  }
}

/** Pin the clock, open the app, wait for the first-launch seed. */
async function openSeeded(page: Page) {
  await page.clock.setFixedTime(TODAY)
  await page.goto('/')
  await expect.poll(async () => (await readStore(page, 'workouts')).length).toBeGreaterThan(0)
}

const day = (page: Page, date: string) => page.locator(`[data-date="${date}"]`)

async function shot(page: Page, name: string) {
  if (!SHOTS) return
  await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()?.width}.png`, fullPage: true })
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

test('Today shows the seeded workout on 7 Dec and Start opens the player', async ({ page }) => {
  await openSeeded(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  const card = page.getByTestId('today-planned')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText(SEED_WORKOUT)
  await expect(card).toContainText('1 h 40 min')
  await shot(page, 'today')
  await noHorizontalScroll(page)

  await card.getByRole('button', { name: 'Start' }).click()
  await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
  const sessionId = page.url().split('/play/')[1]
  const sessions = await readStore(page, 'sessions')
  expect(sessions).toEqual([expect.objectContaining({ id: sessionId, status: 'active', plannedDate: '2026-12-07', workoutName: SEED_WORKOUT })])

  // Back home: resume banner + the plan shows in progress.
  await page.goto('/')
  await expect(page.getByRole('link', { name: `Resume ${SEED_WORKOUT}` })).toHaveAttribute('href', `/play/${sessionId}`)
  await expect(page.getByTestId('today-planned')).toContainText('In progress')
})

test('Today quick actions: empty session and another workout', async ({ page }) => {
  await openSeeded(page)
  await page.getByRole('button', { name: 'Start empty session' }).click()
  await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
  expect((await readStore(page, 'sessions'))[0]).toMatchObject({ workoutId: null, plannedDate: null })

  await page.goto('/')
  await page.getByRole('button', { name: 'Start another workout' }).click()
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${esc(SEED_WORKOUT)}`) }).click()
  await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
  expect(await readStore(page, 'sessions')).toHaveLength(2)
})

test('recurring rule, overrides, edit from today, missed and done days', async ({ page }) => {
  await openSeeded(page)
  await putRows(page, 'workouts', [workoutRow('w-strength-a', 'Strength A'), workoutRow('w-strength-b', 'Strength B'), workoutRow('w-mobility', 'Mobility')])

  // --- Create Strength A every Mon + Thu, started 2 Nov (so there is a past).
  await page.goto('/')
  await page.getByRole('link', { name: 'Schedule' }).first().click()
  await expect(page).toHaveURL('/schedule')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('Workout').selectOption({ label: 'Strength A' })
  await editor.getByRole('button', { name: 'Mon', exact: true }).click()
  await editor.getByRole('button', { name: 'Thu', exact: true }).click()
  await editor.getByLabel('Start date').fill('2026-11-02')
  await shot(page, 'rule-editor')
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(editor).toHaveCount(0)
  const rule = page.getByTestId('rule')
  await expect(rule).toContainText('Strength A')
  await expect(rule).toContainText('Mon, Thu · every week')
  await shot(page, 'schedule')

  // --- Today: both planned today; next 7 days lists Thu 10 and Mon 14.
  await page.goto('/')
  await expect(page.getByTestId('today-planned')).toHaveCount(2)
  const next = page.getByRole('list', { name: 'Next 7 days' })
  await expect(next.getByRole('listitem')).toHaveText([/Thu 10 Dec\s*Strength A/, /Mon 14 Dec\s*Strength A/])

  // --- A completed session on Thu 3 Dec (fulfils that day).
  await putRows(page, 'sessions', [sessionRow('s-done')])

  // --- Calendar: planned / missed / done.
  await page.goto('/calendar')
  await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
  await expect(day(page, '2026-12-07')).toHaveAttribute('aria-label', /today.*Strength A: planned/)
  await expect(day(page, '2026-12-07')).toHaveAttribute('aria-label', new RegExp(`${esc(SEED_WORKOUT)}: planned`))
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-label', /Strength A: planned/)
  await expect(day(page, '2026-11-30')).toHaveAttribute('aria-label', /Strength A: missed/)
  await expect(day(page, '2026-12-03')).toHaveAttribute('aria-label', /Strength A: done/)
  await expect(day(page, '2026-12-08')).toHaveAttribute('aria-label', /^Tuesday 8 December 2026$/)
  await shot(page, 'calendar')
  await noHorizontalScroll(page)

  const sheet = page.getByRole('dialog')
  // Skip Thu 10.
  await day(page, '2026-12-10').click()
  await expect(sheet).toContainText('Thursday 10 December 2026')
  await shot(page, 'day-sheet')
  await sheet.getByRole('button', { name: 'Skip' }).click()
  await expect(sheet.getByRole('button', { name: 'Undo skip' })).toBeVisible()
  await shot(page, 'day-sheet-skipped')
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-label', /Strength A: skipped/)

  // Replace Mon 14 with Mobility.
  await day(page, '2026-12-14').click()
  await sheet.getByRole('button', { name: 'Replace' }).click()
  await page.getByRole('dialog', { name: 'Replace with…' }).getByRole('button', { name: /^Mobility/ }).click()
  await expect(sheet.getByTestId('planned-entry')).toContainText('Mobility')
  await expect(sheet.getByTestId('planned-entry')).toContainText('Replaced for this day')
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(day(page, '2026-12-14')).toHaveAttribute('aria-label', /Mobility: planned/)
  await expect(day(page, '2026-12-14')).not.toHaveAttribute('aria-label', /Strength A/)

  // Move Thu 17 → Sat 19.
  await day(page, '2026-12-17').click()
  await sheet.getByRole('button', { name: 'Move' }).click()
  await page.getByRole('dialog', { name: 'Move workout' }).getByLabel('New date').fill('2026-12-19')
  await page.getByRole('dialog', { name: 'Move workout' }).getByRole('button', { name: 'Move' }).click()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(day(page, '2026-12-17')).toHaveAttribute('aria-label', /Strength A: skipped/)
  await expect(day(page, '2026-12-19')).toHaveAttribute('aria-label', /Strength A: planned/)

  // Add a one-off on Wed 9, then undo the skip of the 10th from the sheet... and skip again.
  await day(page, '2026-12-09').click()
  await expect(sheet).toContainText('Nothing planned.')
  await sheet.getByRole('button', { name: 'Add workout' }).click()
  await page.getByRole('dialog', { name: 'Add a workout' }).getByRole('button', { name: /^Strength B/ }).click()
  await expect(sheet.getByTestId('planned-entry')).toContainText('One-off')
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(day(page, '2026-12-09')).toHaveAttribute('aria-label', /Strength B: planned/)
  await day(page, '2026-12-10').click()
  await sheet.getByRole('button', { name: 'Undo skip' }).click()
  await expect(sheet.getByTestId('planned-entry')).toContainText('Strength A')
  await sheet.getByRole('button', { name: 'Skip' }).click()
  await sheet.getByRole('button', { name: 'Close' }).click()

  const overrides = await readStore(page, 'scheduleOverrides')
  const live = overrides.filter((o) => o.deletedAt === null).map((o) => `${o.date} ${o.action} ${o.ruleId ? 'rule' : 'null'}`)
  expect(live.sort()).toEqual([
    '2026-12-07 add null', // seed
    '2026-12-09 add null',
    '2026-12-10 skip rule',
    '2026-12-14 replace rule',
    '2026-12-17 skip rule',
    '2026-12-19 add null',
  ])

  // --- Edit the rule from today: Strength A → Strength B.
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(editor).toContainText('Changes apply from today')
  await editor.getByLabel('Workout').selectOption({ label: 'Strength B' })
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Ended' }).getByTestId('rule')).toContainText('Strength A')
  await expect(page.getByRole('region', { name: 'Active' }).getByTestId('rule')).toContainText('Strength B')
  const rules = (await readStore(page, 'scheduleRules')).filter((r) => r.deletedAt === null)
  expect(rules.map((r) => [r.workoutId, r.startDate, r.endDate]).sort()).toEqual([
    ['w-strength-a', '2026-11-02', '2026-12-06'],
    ['w-strength-b', '2026-12-07', null],
  ])

  await page.goto('/calendar')
  // Past unchanged.
  await expect(day(page, '2026-11-30')).toHaveAttribute('aria-label', /Strength A: missed/)
  await expect(day(page, '2026-12-03')).toHaveAttribute('aria-label', /Strength A: done/)
  // Future follows the new rule; overrides still apply.
  await expect(day(page, '2026-12-07')).toHaveAttribute('aria-label', /Strength B: planned/)
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-label', /Strength B: skipped/)
  await expect(day(page, '2026-12-14')).toHaveAttribute('aria-label', /Mobility: planned/)
  await expect(day(page, '2026-12-17')).toHaveAttribute('aria-label', /Strength B: skipped/)
  await expect(day(page, '2026-12-21')).toHaveAttribute('aria-label', /Strength B: planned/)

  // Previous month (arrow): November is all past → missed, except nothing done.
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible()
  await expect(day(page, '2026-11-05')).toHaveAttribute('aria-label', /Strength A: missed/)
  await expect(day(page, '2026-11-01')).toHaveAttribute('aria-label', /^Sunday 1 November 2026$/)

  // Today page reflects the edit.
  await page.goto('/')
  await expect(page.getByTestId('today-planned').filter({ hasText: 'Strength B' })).toHaveCount(1)
  await expect(page.getByRole('list', { name: 'Next 7 days' }).getByRole('listitem')).toHaveText([/Wed 9 Dec\s*Strength B/, /Mon 14 Dec\s*Mobility/])
})

test('completed session on the calendar; session page edits a log and deletes the session', async ({ page }) => {
  await openSeeded(page)
  await putRows(page, 'workouts', [workoutRow('w-strength-a', 'Strength A')])
  await putRows(page, 'sessions', [sessionRow('s-1', { workoutName: 'Cardio day', plannedDate: null })])
  await putRows(page, 'setLogs', [
    logRow('l-1', 's-1', 1, { planned: { durationSec: 3600, intensity: 'Easy, zone 2' }, actual: { durationSec: 3600, distanceM: 8000 }, workSec: 3600, restSec: 0 }),
    logRow('l-2', 's-1', 2, { exerciseId: AIRBIKE, planned: { durationSec: 240 }, actual: { durationSec: 240, avgWatts: 250 }, workSec: 240, restSec: 180 }),
    logRow('l-3', 's-1', 3, { exerciseId: AIRBIKE, planned: { durationSec: 240 }, actual: { durationSec: 240 }, workSec: 240, restSec: null }),
  ])

  await page.goto('/calendar')
  await expect(day(page, '2026-12-03')).toHaveAttribute('aria-label', /Cardio day: done/)
  await day(page, '2026-12-03').click()
  await page.getByRole('dialog').getByRole('link', { name: /Cardio day/ }).click()
  await expect(page).toHaveURL('/sessions/s-1')

  await expect(page.getByRole('heading', { level: 1, name: 'Cardio day' })).toBeVisible()
  await expect(page.getByText('Thursday 3 December 2026')).toBeVisible()
  const totals = page.getByRole('definition')
  await expect(totals).toHaveText(['1 h 40 min', '1 h 8 min', '3 min'])
  const groups = page.getByTestId('exercise-group')
  await expect(groups).toHaveCount(2)
  await expect(groups.nth(0)).toContainText('Elliptical')
  await expect(groups.nth(0)).toContainText('1:00:00 · 8 km')
  await expect(groups.nth(0)).toContainText('Planned 1:00:00 · Easy, zone 2')
  await expect(groups.nth(1)).toContainText('Airbike')
  await expect(groups.nth(1).getByTestId('set-log')).toHaveCount(2)
  await shot(page, 'session')
  await noHorizontalScroll(page)

  // Edit the elliptical log: distance 8000 → 9000, calories 600.
  await groups.nth(0).getByTestId('set-log').click()
  const sheet = page.getByRole('dialog', { name: 'Elliptical' })
  await sheet.getByLabel('Distance (m)').fill('9000')
  await sheet.getByLabel('Calories (kcal)').fill('600')
  await shot(page, 'log-edit')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(groups.nth(0)).toContainText('1:00:00 · 9 km · 600 kcal')
  const log1 = (await readStore(page, 'setLogs')).find((l) => l.id === 'l-1')
  expect(log1).toMatchObject({ actual: { durationSec: 3600, distanceM: 9000, calories: 600 }, dirty: 1 })

  // Delete one Airbike log.
  await groups.nth(1).getByTestId('set-log').nth(1).click()
  await page.getByRole('dialog', { name: 'Airbike' }).getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: 'Delete this set?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(groups.nth(1).getByTestId('set-log')).toHaveCount(1)

  // Note.
  await page.getByLabel('Session note').fill('Felt strong')
  await page.getByLabel('Session note').blur()
  await expect.poll(async () => (await readStore(page, 'sessions')).find((s) => s.id === 's-1')?.note).toBe('Felt strong')

  // Delete the session.
  await page.getByRole('button', { name: 'Delete session' }).click()
  await page.getByRole('dialog', { name: 'Delete this session?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(page).toHaveURL('/calendar?tab=sessions')
  await expect(page.getByText('No sessions yet')).toBeVisible()
  const s = (await readStore(page, 'sessions')).find((x) => x.id === 's-1')
  expect(s?.deletedAt).not.toBeNull()
  expect((await readStore(page, 'setLogs')).every((l) => l.deletedAt !== null)).toBe(true)
})

test('sessions list tab shows history newest first', async ({ page }) => {
  await openSeeded(page)
  await putRows(page, 'sessions', [
    sessionRow('s-old', { workoutName: 'Older', startedAt: iso('2026-11-20T08:00:00'), endedAt: iso('2026-11-20T09:00:00'), plannedDate: null }),
    sessionRow('s-new', { workoutName: 'Newer', startedAt: iso('2026-12-05T08:00:00'), endedAt: iso('2026-12-05T08:45:00'), plannedDate: null }),
  ])
  await page.goto('/')
  await expect(page.getByTestId('session-row')).toHaveText([/Newer.*Sat 5 Dec.*45 min/, /Older.*Fri 20 Nov.*1 h/])
  await page.getByRole('link', { name: 'All sessions' }).click()
  await expect(page).toHaveURL('/calendar?tab=sessions')
  await expect(page.getByRole('tab', { name: 'Sessions' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('session-row')).toHaveText([/Newer/, /Older/])
  await expect(page.getByRole('heading', { name: /December 2026/ })).toBeVisible()
  await shot(page, 'sessions-list')
  await page.getByTestId('session-row').first().click()
  await expect(page).toHaveURL('/sessions/s-new')
})

async function dragDay(page: Page, from: string, to: string) {
  const a = (await day(page, from).boundingBox())!
  const b = (await day(page, to).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
}

test('calendar drag and drop moves a planned workout to another day', async ({ page }) => {
  await openSeeded(page)
  await page.goto('/calendar')
  const planned = new RegExp(`${SEED_WORKOUT.replace(/[+]/g, '\\+')}: planned`)
  await expect(day(page, '2026-12-07')).toHaveAttribute('aria-label', planned)

  // Drag Mon 7 → Thu 10.
  await dragDay(page, '2026-12-07', '2026-12-10')
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-label', planned)
  await expect(day(page, '2026-12-07')).not.toHaveAttribute('aria-label', planned)
  await expect(page.getByRole('dialog')).toHaveCount(0) // a drag does not open the day sheet

  // Dropping on a past day does nothing.
  await dragDay(page, '2026-12-10', '2026-12-02')
  await expect(day(page, '2026-12-10')).toHaveAttribute('aria-label', planned)
  await expect(day(page, '2026-12-02')).not.toHaveAttribute('aria-label', planned)

  // A plain click still opens the day sheet (dnd-kit swallows clicks for ~50 ms after a drag).
  await page.waitForTimeout(300)
  await day(page, '2026-12-10').click()
  await expect(page.getByRole('dialog')).toContainText(SEED_WORKOUT)
  await shot(page, 'calendar-dragged')
})
