import { expect, test, type Page } from '@playwright/test'

// WP-B Builder. Run: PORT=5182 npx playwright test e2e/workouts.spec.ts
// Set SHOTS_DIR=/some/dir to also save screenshots there.

test.use({ viewport: { width: 390, height: 844 } })

const SEED_NAME = 'Elliptical + Norwegian 4×4'

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR
  await page.screenshot({ path: dir ? `${dir}/${name}.png` : test.info().outputPath(`${name}.png`), fullPage: true })
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

async function newWorkout(page: Page, name: string) {
  await page.goto('/workouts')
  await page.getByRole('link', { name: 'New', exact: true }).click()
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/)
  await page.getByLabel('Name', { exact: true }).fill(name)
}

async function addExercise(page: Page, exercise: string) {
  await page.getByRole('button', { name: 'Add exercise' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: new RegExp(`^${exercise}`) }).click()
  await expect(dialog).toHaveCount(0)
}

const block = (page: Page, exercise: string) => page.getByTestId('block').filter({ has: page.getByTestId('block-name').getByText(exercise, { exact: true }) })

async function waitSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved')
}

test('seeded "Elliptical + Norwegian 4×4" opens and shows ≈1 h 40', async ({ page }) => {
  await page.goto('/workouts')
  const card = page.getByTestId('workout-card').filter({ hasText: SEED_NAME })
  await expect(card.getByTestId('workout-estimate')).toHaveText('≈ 1 h 40 min')
  await expect(card).toContainText('4 blocks · Elliptical, Airbike')
  await noHorizontalScroll(page)
  await shot(page, 'phone-list')

  await card.getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1, name: SEED_NAME })).toBeVisible()
  await expect(page.getByTestId('estimate')).toHaveText('≈ 1 h 40 min')
  await expect(page.getByTestId('block')).toHaveCount(4)
  await expect(page.getByTestId('block-summary').nth(2)).toContainText('4 × 4:00 · 85–95 % HRmax')

  // Expand the 4×4 block: active rest with its label.
  await page.getByTestId('block').nth(2).getByRole('button', { name: /Airbike/ }).click()
  await expect(page.getByRole('switch', { name: 'Active rest' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByLabel('Active rest intensity')).toHaveValue('Easy pedalling')
  await expect(page.getByLabel('Between sets')).toHaveValue('3:00')
  await noHorizontalScroll(page)
  await shot(page, 'phone-editor-seed')
})

test('strength workout: progressive scheme from a 100 kg max, override persists', async ({ page }) => {
  await newWorkout(page, 'Strength A')
  await addExercise(page, 'Back Squat')

  // No max yet: clear message + inline max input that updates the exercise.
  await expect(page.getByText('has no max weight yet')).toBeVisible()
  await page.getByLabel('Max weight (1RM, kg)').fill('100')
  await page.getByRole('button', { name: 'Save max' }).click()
  await expect(page.getByText('has no max weight yet')).toHaveCount(0)
  await expect(page.getByText(/Max\s*100 kg/)).toBeVisible()

  await page.getByLabel('Scheme').selectOption('progressive')
  await expect(page.getByTestId('computed-row')).toHaveCount(4)
  const weights = ['70', '75', '80', '85']
  const reps = ['10', '8', '6', '4']
  for (let i = 0; i < 4; i++) {
    await expect(page.getByLabel(`Set ${i + 1} weight`)).toHaveValue(weights[i])
    await expect(page.getByLabel(`Set ${i + 1} reps`)).toHaveValue(reps[i])
  }
  await expect(block(page, 'Back Squat').getByTestId('block-summary')).toHaveText('Progressive · 4 sets · 70–85 kg')

  // Override set 2.
  await page.getByLabel('Set 2 weight').fill('77.5')
  await page.getByLabel('Set 2 weight').press('Enter')
  await expect(page.getByRole('button', { name: 'Reset Set 2' })).toBeVisible()
  await expect(page.getByTestId('computed-row').nth(1)).toContainText('edited')
  await noHorizontalScroll(page)
  await shot(page, 'phone-progression')
  await waitSaved(page)

  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Strength A' })).toBeVisible()
  await block(page, 'Back Squat').getByRole('button', { name: /Back Squat/ }).click()
  await expect(page.getByLabel('Scheme')).toHaveValue('progressive')
  await expect(page.getByLabel('Set 1 weight')).toHaveValue('70')
  await expect(page.getByLabel('Set 2 weight')).toHaveValue('77.5')
  await expect(page.getByLabel('Set 3 weight')).toHaveValue('80')
  await expect(page.getByLabel('Set 4 weight')).toHaveValue('85')
  await expect(page.getByRole('button', { name: 'Reset Set 2' })).toBeVisible()

  // Warm-ups are generated below the first working set; the override survives.
  await page.getByLabel('Warm-up sets').fill('2')
  await page.getByLabel('Warm-up sets').press('Enter')
  await expect(page.getByTestId('computed-row')).toHaveCount(6)
  await expect(page.getByLabel('Warm-up 1 weight')).toHaveValue('27.5')
  await expect(page.getByLabel('Set 2 weight')).toHaveValue('77.5')

  // Reset brings back the computed value.
  await page.getByRole('button', { name: 'Reset Set 2' }).click()
  await expect(page.getByLabel('Set 2 weight')).toHaveValue('75')
  await waitSaved(page)
})

test('Norwegian 4×4 preset fills an airbike block in one tap', async ({ page }) => {
  await newWorkout(page, 'Intervals')
  await addExercise(page, 'Airbike')
  await expect(page.getByTestId('set-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Norwegian 4×4' }).click()
  await expect(page.getByTestId('set-row')).toHaveCount(4)
  await expect(page.getByLabel('Set 4 duration')).toHaveValue('4:00')
  await expect(page.getByLabel('Set 1 intensity')).toHaveValue('85–95 % HRmax')
  await expect(page.getByLabel('Between sets')).toHaveValue('3:00')
  await expect(page.getByRole('switch', { name: 'Active rest' })).toHaveAttribute('aria-checked', 'true')
  await expect(block(page, 'Airbike').getByTestId('block-summary')).toContainText('4 × 4:00 · 85–95 % HRmax')
  // 4 × 4 min + 3 × 3 min rest
  await expect(page.getByTestId('estimate')).toHaveText('≈ 25 min')
  await noHorizontalScroll(page)
  await shot(page, 'phone-preset')
})

test('group two blocks into a superset, edit rounds and a grouped block, ungroup', async ({ page }) => {
  await newWorkout(page, 'Core circuit')
  await addExercise(page, 'Push-up')
  await addExercise(page, 'Plank')
  await expect(page.getByTestId('block')).toHaveCount(2)

  await block(page, 'Push-up').getByRole('button', { name: /Push-up/ }).click()
  await page.getByRole('button', { name: 'Group with next' }).click()
  const group = page.getByTestId('group')
  await expect(group).toHaveCount(1)
  await expect(group.getByTestId('group-name')).toHaveText('Superset')
  await expect(group.getByTestId('block')).toHaveCount(2)

  // Group settings: rounds + rest between rounds.
  await group.getByRole('button', { name: 'Increase' }).click()
  await expect(group).toContainText('4 rounds')
  await page.getByRole('button', { name: 'Circuit' }).click()
  await expect(group.getByTestId('group-name')).toHaveText('Circuit')

  // A block inside the group stays editable.
  await block(page, 'Plank').getByRole('button', { name: /Plank/ }).click()
  await expect(page.getByRole('button', { name: 'Remove from group' })).toBeVisible()
  await page.getByLabel('Set 1 duration').fill('0:45')
  await page.getByLabel('Set 1 duration').press('Enter')
  await expect(block(page, 'Plank').getByTestId('block-summary')).toHaveText('0:45, 0:30, 0:30')
  await noHorizontalScroll(page)
  await shot(page, 'phone-group')
  await waitSaved(page)

  await page.reload()
  await expect(page.getByTestId('group').getByTestId('block')).toHaveCount(2)
  await expect(page.getByTestId('group')).toContainText('4 rounds')
  await block(page, 'Plank').getByRole('button', { name: /Plank/ }).click()
  await expect(page.getByLabel('Set 1 duration')).toHaveValue('0:45')
  await page.getByTestId('group').getByRole('button', { name: /Circuit/ }).click()
  await page.getByRole('button', { name: 'Ungroup' }).click()
  await expect(page.getByTestId('group')).toHaveCount(0)
  await expect(page.getByTestId('block')).toHaveCount(2)

  // Move down as the drag fallback.
  await block(page, 'Push-up').getByRole('button', { name: /Push-up/ }).click()
  await page.getByRole('button', { name: 'Move down' }).click()
  await expect(page.getByTestId('block-name').first()).toHaveText('Plank')
})

test('drag the grip to reorder blocks', async ({ page }) => {
  await page.goto('/workouts')
  await page.getByTestId('workout-card').filter({ hasText: SEED_NAME }).getByRole('link').click()
  const names = page.getByTestId('block-name')
  await expect(names).toHaveCount(4)
  await expect(names.first()).toHaveText('Elliptical')
  const from = await page.getByRole('button', { name: 'Drag to reorder' }).first().boundingBox()
  const to = await page.getByTestId('block').nth(3).boundingBox()
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2 + ((to!.y + to!.height - from!.y) * i) / 12)
  await page.mouse.up()
  await expect(names.last()).toHaveText('Elliptical')
  await expect(names.first()).toHaveText('Airbike · Warm-up')
  await waitSaved(page)
  await page.reload()
  await expect(names.last()).toHaveText('Elliptical')
})

test('duplicate and delete a workout', async ({ page }) => {
  await page.goto('/workouts')
  const cards = page.getByTestId('workout-card')
  await expect(cards.filter({ hasText: SEED_NAME })).toHaveCount(1)
  await page.getByRole('button', { name: `Duplicate ${SEED_NAME}` }).click()
  const copy = cards.filter({ hasText: `${SEED_NAME} (copy)` })
  await expect(copy).toHaveCount(1)
  await expect(copy.getByTestId('workout-estimate')).toHaveText('≈ 1 h 40 min')

  await page.getByRole('button', { name: `Delete ${SEED_NAME} (copy)` }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete workout?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(copy).toHaveCount(0)
  await expect(cards.filter({ hasText: SEED_NAME })).toHaveCount(1)
})

test('Start creates a session and opens the player', async ({ page }) => {
  await page.goto('/workouts')
  await page.getByRole('button', { name: `Start ${SEED_NAME}` }).click()
  await expect(page).toHaveURL(/\/play\/[0-9a-f-]{36}$/)
})

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 860 } })

  test('editor uses a side panel for the selected block', async ({ page }) => {
    await page.goto('/workouts')
    await shot(page, 'desktop-list')
    await page.getByTestId('workout-card').filter({ hasText: SEED_NAME }).getByRole('link').click()
    const panel = page.getByRole('complementary', { name: 'Selected item' })
    await expect(panel.getByRole('heading', { name: 'Elliptical' })).toBeVisible()
    await page.getByTestId('block').nth(2).getByRole('button', { name: /Airbike/ }).click()
    await expect(panel.getByLabel('Active rest intensity')).toHaveValue('Easy pedalling')
    await noHorizontalScroll(page)
    await shot(page, 'desktop-editor')
  })
})
