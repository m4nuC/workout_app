import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

const SHOTS = process.env.JOURNEY_SHOTS

// Cross-feature walkthrough of the first workout: Today → Player → Summary →
// Today (done) → Session page → Library history.
test('first workout end to end across features', async ({ page }) => {
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
  }
  await page.clock.install({ time: new Date('2026-12-07T09:00:00') })
  await page.goto('/')
  await expect(page.getByText('Elliptical + Norwegian 4×4').first()).toBeVisible()
  await shot('1-today')

  await page.getByRole('button', { name: /^Start/ }).first().click()
  await expect(page).toHaveURL(/\/play\/[0-9a-f-]+$/)
  const sessionId = page.url().split('/').pop()!
  await shot('2-player-intro')
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByTestId('work-view')).toContainText('Elliptical')
  await shot('3-work')

  await page.clock.fastForward('01:15:00')
  await expect(page.getByTestId('rest-view')).toContainText('Easy pedalling')
  await shot('4-rest')

  await page.clock.fastForward('30:00')
  await expect(page).toHaveURL(/\/summary$/)
  await expect(page.getByTestId('total-duration')).toHaveText('1:40:00')
  await shot('5-summary')
  await page.getByRole('button', { name: /^Finish/ }).click()

  // Back on Today: the planned workout is done.
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(page.getByText(/Done/).first()).toBeVisible()
  await shot('6-today-done')

  // Calendar shows the day; session page shows the logs.
  await page.goto('/calendar')
  await shot('7-calendar')
  await page.goto(`/sessions/${sessionId}`)
  await expect(page.getByText('Airbike').first()).toBeVisible()
  await expect(page.getByText('Elliptical').first()).toBeVisible()
  await shot('8-session')

  // Library: the Airbike page lists this session in its history.
  await page.goto('/library')
  await page.getByText('Airbike').first().click()
  await expect(page.getByText('Elliptical + Norwegian 4×4').first()).toBeVisible()
  await shot('9-exercise')
})
