// Gate 7 job (spec TEMPLATES.md §5, local-business: "closed / holiday, monthly, phone"; must never: "wrong hours"): the
// owner enters a closure of three days next week in "Urlaub oder Ruhetag eintragen" with a reason, and the contact page
// lists it among the closures ahead. The closure is cancelled at the end, so the other specs of the run see the usual
// hours. Run by `pnpm templates test local-business --platform`.
import { expect, test } from '@playwright/test'
import { job, studio } from '../../../scripts/templates/e2e/studio.ts'

// The practice's names for this job come from "closure": { task, path } in jobs.json: the label of the hours brick's
// closure task and a page that lists the closures ahead (HoursTable).
const CLOSURE = job('closure', ['task', 'path'])
const DAY = 86_400_000
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)

test('the owner enters a closure with a reason, and the contact page lists it', async ({ page }) => {
  const reason = `Gate seven training ${Date.now()}`
  // Next week: inside the 90 days the site announces, and never today, so the today line of the other specs stays.
  const [from, until] = [day(8), day(10)]
  await page.goto(`/s/${studio.site}`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: CLOSURE.task, exact: true }).click()
  const sheet = page.getByRole('dialog')
  await sheet.locator('#sheet-starts-on').fill(from)
  await sheet.locator('#sheet-until').fill(until)
  await sheet.locator('#sheet-name').fill(reason)
  await sheet.getByRole('button', { name: /^Für .+ bis .+ veröffentlichen$/ }).click()
  await expect(sheet).toHaveCount(0)

  try {
    // Wrong behaviour caught: a closure the owner entered that the site does not announce, so patients come to a
    // closed door (the list of closures ahead reads the closure from the bundle).
    await expect(async () => {
      await page.goto(`${studio.siteUrl}${CLOSURE.path}`)
      const line = page.getByRole('listitem').filter({ hasText: reason })
      await expect(line).toBeVisible({ timeout: 2_000 })
      // The dates of the closure, not just the reason: the line starts with them, the first day among them.
      await expect(line.locator('span').first()).toContainText(String(Number(from.slice(8))), { timeout: 2_000 })
    }).toPass({ timeout: 60_000 })
  } finally {
    // Undo: the waiting closure is cancelled in the entry's notices.
    await page.goto(`/s/${studio.site}/all/hours`, { waitUntil: 'networkidle' })
    const notice = page.locator('[data-test="dated-notices"] > *').filter({ hasText: reason })
    await notice.getByRole('button', { name: 'Änderung aufheben' }).click()
    await notice.getByRole('button', { name: 'Änderung aufheben' }).click()
    await expect(notice).toHaveCount(0)
  }
})
