// One entry per week (`repeats`, checkpoint 3 slice 5): the restaurant's lunch as the cook and the owner enter it. The
// seed leaves this week and the next one empty, with last week as the newest entry (scripts/seed-local.ts).
import { expect, test, type Browser, type Page } from '@playwright/test'
import { STATE } from './global-setup'
import { openQuick, resetContent } from './local'

const SITE = 'http://localhost:3000'

test.beforeEach(() => resetContent())

const sheetOf = (page: Page) => page.getByRole('dialog')
const toast = (page: Page) => page.locator('[data-sonner-toast]')
const day = (page: Page, name: string) => sheetOf(page).locator('li', { has: page.getByRole('heading', { name }) })
/** The period line of the sheet: "Woche vom 30. Nov. bis 6. Dez.", never an ISO day or a week number. */
const PERIOD_LINE = /^Woche vom \d{1,2}\.( [A-ZÄÖÜa-zäöü]+\.?)? bis \d{1,2}\. [A-ZÄÖÜa-zäöü]+\.?$/

async function pageAs(browser: Browser, who: 'owner' | 'cook', viewport: { width: number; height: number } | null, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL, locale: 'de-DE', viewport: viewport ?? undefined, storageState: STATE[who] })
  return { context, page: await context.newPage() }
}

/** Types a dish on a day of the open sheet and answers "Noch richtig?" for its allergens. */
async function setDish(page: Page, weekday: string, dish: string) {
  await day(page, weekday).getByLabel('Gericht').fill(dish)
  await day(page, weekday).getByRole('button', { name: 'Ja, stimmt' }).click()
}

// Browser test 1. Wrong behaviour caught: the cook's sheet starts empty (or with a week number), the press goes online
// without the owner, or the yes does not put this week on the page.
test('1. the cook enters this week from last week\'s copy; the owner says yes; the page shows the week', async ({ browser, viewport, baseURL }) => {
  const cook = await pageAs(browser, 'cook', viewport, baseURL)
  await openQuick(cook.page)
  await cook.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  const sheet = sheetOf(cook.page)
  await expect(sheet.locator('[data-test="period-line"]')).toHaveText(PERIOD_LINE)
  await expect(sheet.locator('[data-test="period-copied"]')).toContainText('Übernommen von der Woche vom')
  await expect(day(cook.page, 'Montag').getByLabel('Gericht')).not.toHaveValue('')
  await setDish(cook.page, 'Dienstag', 'Rindsgulasch mit Semmelknödel')
  await sheet.getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
  await expect(toast(cook.page)).toContainText(/Die Woche vom .+ ist zur Freigabe gesendet\./)
  await cook.context.close()

  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  await owner.page.goto('/s/restaurant/review', { waitUntil: 'networkidle' })
  const row = owner.page.locator('main ul[aria-label] > li[data-proposal]').filter({ hasText: /Mittagsmenü/ }).first()
  const toggle = row.getByRole('button').first()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await owner.page.getByTestId('proposal-open').or(row).getByRole('button', { name: 'Freigeben', exact: true }).first().click()
  await expect(toast(owner.page)).toContainText('Freigegeben')
  await openQuick(owner.page)
  await expect(owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche ist online.')
  await owner.context.close()

  // The site shows the running week from the platform (the bundle on its next read).
  const site = await browser.newPage()
  await expect.poll(async () => { await site.goto(`${SITE}/mittagsmenue`); return site.getByText('Rindsgulasch mit Semmelknödel', { exact: true }).count() }, { timeout: 60_000 }).toBeGreaterThan(0)
  await site.close()
})

/** How often `text` is drawn on the site's lunch page (the page payload carries next week too, so the HTML is no proof). */
async function shownOnSite(browser: Browser, text: string) {
  const site = await browser.newPage()
  await site.goto(`${SITE}/mittagsmenue`)
  const count = await site.getByText(text, { exact: true }).count()
  await site.close()
  return count
}

// Browser test 2. Wrong behaviour caught: entering next week moves the running week on the page, or Today does not
// say that next week is entered.
test('2. the owner enters next week ahead; the running week on the page does not change', async ({ browser, viewport, baseURL }) => {
  const before = await shownOnSite(browser, 'Spargelcremesuppe mit Bärlauch')
  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  await openQuick(owner.page)
  await owner.page.getByRole('button', { name: 'Nächste Woche eintragen' }).click()
  const sheet = sheetOf(owner.page)
  await expect(sheet.locator('[data-test="period-line"]')).toHaveText(PERIOD_LINE)
  await setDish(owner.page, 'Montag', 'Spargelcremesuppe mit Bärlauch')
  await sheet.getByRole('button', { name: 'Für nächste Woche veröffentlichen', exact: true }).click()
  await expect(toast(owner.page)).toContainText(/Für die Woche vom .+ veröffentlicht\./)
  await expect(owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche fehlt noch. Nächste Woche ist eingetragen.')
  await owner.context.close()
  expect([before, await shownOnSite(browser, 'Spargelcremesuppe mit Bärlauch')]).toEqual([0, 0])
})

// Browser test 3. Wrong behaviour caught: two people pressing at once make two entries of one week, or the second
// person's typed values are lost.
test('3. two people enter the same week: one entry, and the second keeps the typed values in the conflict panel', async ({ browser, viewport, baseURL }) => {
  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  const cook = await pageAs(browser, 'cook', viewport, baseURL)
  await openQuick(owner.page)
  await openQuick(cook.page)
  await owner.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  await cook.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  await setDish(cook.page, 'Dienstag', 'Kaspressknödelsuppe')
  await sheetOf(owner.page).getByRole('button', { name: 'Für diese Woche veröffentlichen', exact: true }).click()
  await expect(toast(owner.page)).toContainText(/Für die Woche vom .+ veröffentlicht\./)
  await sheetOf(cook.page).getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
  await expect(sheetOf(cook.page).locator('[data-test="period-taken"]')).toHaveText(/hat diese Woche gerade eingetragen\.$/)
  await expect(day(cook.page, 'Dienstag').getByLabel('Gericht')).toHaveValue('Kaspressknödelsuppe')
  await expect(sheetOf(cook.page).getByRole('button', { name: 'Meine Eingaben behalten' })).toBeVisible()
  await expect(owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche ist online.')
  await owner.context.close()
  await cook.context.close()
})
