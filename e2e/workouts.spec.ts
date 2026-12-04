import { expect, test } from '@playwright/test'
import { THEMES, accessibilityViolations, createTestUser, signInAs, useTheme } from './support.ts'

for (const theme of THEMES) {
  test(`Workouts adds via subpage, edits inside exercise, and deletes suggested program with warning, ${theme} theme`, async ({
    page,
  }, testInfo) => {
    const user = await createTestUser(`workouts-${theme}-${testInfo.project.name}`)
    const exerciseName = `Bench press ${theme}`
    await signInAs(page, user.session)
    await useTheme(page, theme)

    await page.goto('/workouts')
    await expect(page.getByRole('heading', { level: 1, name: 'Workouts' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Suggested for your goal' })).toBeVisible()

    // Navigate to the Add workout subpage from the empty-state card button.
    await page.getByRole('link', { name: 'Add or import workout' }).click()
    await expect(page).toHaveURL(/\/workouts\/add$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Add workout' })).toBeVisible()

    await page.getByRole('button', { name: 'Mon', exact: true }).click()
    await page.getByLabel('Exercise name').first().fill(exerciseName)
    await page.getByLabel('Sets').first().fill('3')
    await page.getByLabel('Reps').first().fill('8-10')
    await page.getByLabel('Notes').first().fill('60 kg')
    await page.getByRole('button', { name: 'Save workout' }).click()

    await expect(page).toHaveURL(/\/workouts$/)
    const plan = page.getByRole('region', { name: 'Your Active Workout Plan' })
    await expect(plan.getByText(exerciseName)).toBeVisible()
    await expect(plan.getByText(/3 sets × 8-10 reps · 60 kg/)).toBeVisible()
    await expect(plan.getByRole('button', { name: 'Delete Workout Plan' })).toBeVisible()

    const blocking = await accessibilityViolations(page)
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([])

    // Tap the custom exercise row to open it and remove it from inside the edit page.
    await plan.getByRole('link', { name: new RegExp(exerciseName) }).click()
    await expect(page).toHaveURL(/\/workouts\/edit\//)
    await expect(page.getByRole('heading', { level: 1, name: 'Edit exercise' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove exercise' }).click()
    await expect(page).toHaveURL(/\/workouts$/)
    await expect(plan.getByText(exerciseName)).toHaveCount(0)

    // Using the suggested plan hides the suggestion and disables per-row edit/delete.
    await page.getByRole('button', { name: 'Use suggested plan' }).click()
    await expect(page.getByRole('heading', { name: 'Suggested for your goal' })).toHaveCount(0)
    await expect(plan.getByRole('link')).toHaveCount(0)

    // Deleting the suggested program shows a science-based warning dialog and restores the suggestion.
    await plan.getByRole('button', { name: 'Delete Workout Plan' }).click()
    await expect(page.getByRole('heading', { name: 'Delete workout program?' })).toBeVisible()
    await expect(page.getByText(/science-backed guidelines for your goal/)).toBeVisible()
    await page.getByRole('button', { name: 'Delete program' }).click()
    await expect(page.getByRole('heading', { name: 'Suggested for your goal' })).toBeVisible()
  })
}
