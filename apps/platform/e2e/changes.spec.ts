// Änderungen (slice 4, B2 and the findings of the lead's look): what the component tests cannot show, in the browser.
import { expect, test, type Browser } from '@playwright/test'
import { STATE } from './global-setup'
import { openQuick, resetContent } from './local'

test.beforeEach(() => resetContent())

async function pageAs(browser: Browser, who: 'owner' | 'cook', viewport: { width: number; height: number }, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL, locale: 'de-DE', viewport, storageState: STATE[who] })
  return { context, page: await context.newPage() }
}

/** The cook sends this week's lunch (all five days, copied from last week) for a yes. */
async function cookAsksLunch(browser: Browser, baseURL: string | undefined) {
  const cook = await pageAs(browser, 'cook', { width: 1440, height: 900 }, baseURL)
  await openQuick(cook.page)
  await cook.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  await cook.page.getByRole('dialog').getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
  await expect(cook.page.locator('[data-sonner-toast]')).toContainText(/ist gesendet und wartet auf ein Ja\./)
  await cook.context.close()
}

// F5. Wrong behaviour caught: the detail of a five-day week is taller than the window, so "Ja sagen" is below the fold
// and the page has to scroll as well as the diff. 1280 is a width between 1100 and 1439.
test('F5: at 1440x900 and 1280x720 the yes of a long request is in view without a page scroll', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'the list with the detail beside it starts at 1100px')
  await cookAsksLunch(browser, baseURL)
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    const owner = await pageAs(browser, 'owner', viewport, baseURL)
    await owner.page.goto('/s/restaurant/changes', { waitUntil: 'networkidle' })
    const yes = owner.page.getByTestId('proposal-open').getByRole('button', { name: 'Ja sagen', exact: true })
    await expect(yes).toBeVisible()
    const box = (await yes.boundingBox())!
    expect({ scrollY: await owner.page.evaluate(() => window.scrollY), inView: box.y >= 0 && box.y + box.height <= viewport.height }, `${viewport.width}x${viewport.height}`).toEqual({ scrollY: 0, inView: true })
    await owner.context.close()
  }
})
