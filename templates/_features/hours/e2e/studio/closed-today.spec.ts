// Gate 7 job (spec TEMPLATES.md §5, restaurant: "closed today / holiday, weekly, phone at the pass"): the owner closes
// today with a reason, the Studio's hours line says so, and the site's today line ("Closed today" and the reason) does
// too. The closure is lifted at the end, so the other specs of the run see a normal day. Not synced into a template;
// run by `pnpm templates test <name> --platform`.
import { expect, test } from '@playwright/test'
import { job, studio } from '../../../../../scripts/templates/e2e/studio.ts'

// The template's names for this job come from "closedToday": { task, todayLine, path } in
// templates/_studio/<template>/jobs.json: the label of the hours brick's closed-today task, the site's words for "closed
// today" (i18n/hours, now.closed) and a page that shows the today line.
const CLOSED = job('closedToday', ['task', 'todayLine', 'path'])

test('the owner closes today with a reason, and the site says so', async ({ page }) => {
  const reason = `Gate seven private party ${Date.now()}`
  await page.goto(`/s/${studio.site}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: CLOSED.task, exact: true }).click()
  const sheet = page.getByRole('dialog')
  // A press for today only: no day to pick, one optional reason, one button.
  await expect(sheet.locator('[data-test="today-only"]')).toBeVisible()
  await sheet.locator('#sheet-name').fill(reason)
  await sheet.getByRole('button', { name: 'Für heute veröffentlichen' }).click()
  await expect(sheet).toHaveCount(0)
  // Today's line on the Studio names the closure and its reason.
  const line = page.locator('[data-test="dated-today"]').filter({ hasText: reason })
  await expect(line).toBeVisible()

  // Wrong behaviour caught: the site still says "open" (the today line reads the closure from the bundle).
  // The i18n messages of the first page are inline in every page's HTML, so the words are read from the rendered line.
  // The site opens in its own tab, so the Studio stays on this page for the clean-up below.
  const site = await page.context().newPage()
  await expect(async () => {
    await site.goto(`${studio.siteUrl}${CLOSED.path}`)
    const now = site.locator('[data-hours-now]').filter({ hasText: reason }).first()
    await expect(now).toContainText(CLOSED.todayLine, { timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
  await site.close()

  await line.getByRole('button', { name: 'Aufheben' }).click()
  await expect(line).toHaveCount(0)
})
