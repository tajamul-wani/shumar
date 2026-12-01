import { expect, test } from '@playwright/test'
import { THEMES, accessibilityViolations, readTestUsers, signInAs, useTheme } from './support.ts'

for (const theme of THEMES) {
  test(`Workouts shows suggestions, adds and removes exercises, ${theme} theme`, async ({
    page,
  }, testInfo) => {
    const exerciseName = `Bench press ${theme} ${testInfo.project.name}`
    await signInAs(page, readTestUsers().a.session)
    await useTheme(page, theme)

    await page.goto('/workouts')
    await expect(page.getByRole('heading', { level: 1, name: 'Workouts' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Suggested for your goal' })).toBeVisible()

    await page.getByLabel('Day').fill('Day 1')
    await page.getByLabel('Exercise').fill(exerciseName)
    await page.getByLabel('Sets').fill('3')
    await page.getByLabel('Reps').fill('8-10')
    await page.getByLabel('Notes').fill('60 kg')
    await page.getByRole('button', { name: 'Add exercise' }).click()

    const plan = page.getByRole('region', { name: 'Your workout plan' })
    await expect(plan.getByText(exerciseName)).toBeVisible()
    await expect(plan.getByText(/3 sets × 8-10 · 60 kg/).first()).toBeVisible()

    const blocking = await accessibilityViolations(page)
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([])

    await plan.getByRole('button', { name: `Remove ${exerciseName}` }).click()
    await expect(plan.getByText(exerciseName)).toHaveCount(0)
  })
}
