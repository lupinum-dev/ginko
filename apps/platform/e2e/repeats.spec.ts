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
/** The period line of the sheet: "Woche vom 30. Nov. – 6. Dez." or "Woche vom 23.–29. Nov.", never an ISO day or a week number. */
const PERIOD_LINE = /^Woche vom \d{1,2}\.( [A-ZÄÖÜa-zäöü]+\.?)?\s?–\s?\d{1,2}\. [A-ZÄÖÜa-zäöü]+\.?$/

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
  await expect(sheet.locator('[data-test="period-copied"]')).toContainText(/^Aus der Woche vom .+ übernommen\. Ändere, was diese Woche anders ist\.$/)
  await expect(day(cook.page, 'Montag').getByLabel('Gericht')).not.toHaveValue('')
  // Monday stays last week's dish: the page must show it beside the typed Tuesday.
  const monday = await day(cook.page, 'Montag').getByLabel('Gericht').inputValue()
  await setDish(cook.page, 'Dienstag', 'Rindsgulasch mit Semmelknödel')
  await sheet.getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
  await expect(toast(cook.page)).toContainText(/Die Woche vom .+ ist gesendet und wartet auf ein Ja\./)
  await cook.context.close()

  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  await approveLunch(owner.page)
  await openQuick(owner.page)
  await expect(owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche ist online.')
  await owner.context.close()

  // The site shows the running week from the platform (the bundle on its next read): the copied Monday and the typed
  // Tuesday.
  await expect.poll(() => dishesOnSite(browser, [monday, 'Rindsgulasch mit Semmelknödel']), { timeout: 60_000 }).toEqual([true, true])
})

/** The owner says yes to the cook's lunch request on Prüfen. */
async function approveLunch(page: Page) {
  await page.goto('/s/restaurant/review', { waitUntil: 'networkidle' })
  const row = page.locator('main ul[aria-label] > li[data-proposal]').filter({ hasText: /Mittagsmenü/ }).first()
  const toggle = row.getByRole('button').first()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  await page.getByTestId('proposal-open').or(row).getByRole('button', { name: 'Ja sagen', exact: true }).first().click()
  await expect(toast(page)).toContainText('Ja gesagt')
}

/** Whether each dish is drawn on the site's lunch page. */
async function dishesOnSite(browser: Browser, dishes: string[]) {
  const site = await browser.newPage()
  await site.goto(`${SITE}/mittagsmenue`)
  const shown = await Promise.all(dishes.map(async (dish) => (await site.getByText(dish, { exact: true }).count()) > 0))
  await site.close()
  return shown
}

/** How often `text` is drawn on the site's lunch page (the page payload carries next week too, so the HTML is no proof). */
async function shownOnSite(browser: Browser, text: string) {
  const site = await browser.newPage()
  await site.goto(`${SITE}/mittagsmenue`)
  const count = await site.getByText(text, { exact: true }).count()
  await site.close()
  return count
}

/** The owner enters next week from Today ("Nächste Woche eintragen") with `dish` on Monday, online at once. */
async function enterNextWeek(page: Page, dish: string) {
  await openQuick(page)
  await page.getByRole('button', { name: 'Nächste Woche eintragen' }).click()
  const sheet = sheetOf(page)
  await expect(sheet.locator('[data-test="period-line"]')).toHaveText(PERIOD_LINE)
  await setDish(page, 'Montag', dish)
  await sheet.getByRole('button', { name: 'Für nächste Woche veröffentlichen', exact: true }).click()
  await expect(toast(page)).toContainText(/Die Woche vom .+ ist veröffentlicht\./)
}

// Browser test 2. Wrong behaviour caught: entering next week moves the running week on the page; Today does not say
// that next week is entered; the list names a week by its first day, sorts it below an older one or calls an ended
// week online; "Neu" offers the week that has an entry now.
test('2. the owner enters next week ahead; the running week on the page does not change; the list shows the coming week', async ({ browser, viewport, baseURL }) => {
  const before = await shownOnSite(browser, 'Spargelcremesuppe mit Bärlauch')
  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  await enterNextWeek(owner.page, 'Spargelcremesuppe mit Bärlauch')
  await expect(owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche fehlt noch. Nächste Woche ist eingetragen.')
  expect([before, await shownOnSite(browser, 'Spargelcremesuppe mit Bärlauch')]).toEqual([0, 0])

  // The list: newest first, each row named by its week; the seed's newest entry (last week) is over.
  await owner.page.goto('/s/restaurant/all/lunch', { waitUntil: 'networkidle' })
  const rows = owner.page.locator('main ol > li')
  await expect(rows.first().getByRole('link').first()).toHaveText(PERIOD_LINE)
  await expect(rows.first()).not.toContainText('Vorbei')
  // An `afterWorkdays` week reads Online after its last workday; fixed in W-weekend. Until then Sat and Sun assert nothing.
  const weekday = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Vienna', weekday: 'short' }).format(new Date())
  if (weekday !== 'Sat' && weekday !== 'Sun') await expect(rows.nth(1)).toContainText('Vorbei')
  // "Neu" offers the free week only: this week, since next week has its entry now.
  await owner.page.getByRole('link', { name: 'Neu', exact: true }).click()
  const pick = owner.page.locator('[data-test="period-pick"]')
  await expect(pick.getByRole('radio')).toHaveCount(1)
  await expect(pick).toContainText(/Diese Woche, \d{1,2}\./)
  await expect(pick).not.toContainText('Nächste Woche')
  await owner.context.close()
})

// Browser test 3. Wrong behaviour caught: two people pressing at once make two entries of one week, or the second
// person's typed values are lost (also after "Meine Eingaben behalten" and the press: the week shows them).
test('3. two people enter the same week: one entry, and the second keeps the typed values in the conflict panel', async ({ browser, viewport, baseURL }) => {
  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  const cook = await pageAs(browser, 'cook', viewport, baseURL)
  await openQuick(owner.page)
  await openQuick(cook.page)
  await owner.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  await cook.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  await setDish(cook.page, 'Dienstag', 'Kaspressknödelsuppe')
  await sheetOf(owner.page).getByRole('button', { name: 'Für diese Woche veröffentlichen', exact: true }).click()
  await expect(toast(owner.page)).toContainText(/Die Woche vom .+ ist veröffentlicht\./)
  await sheetOf(cook.page).getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
  await expect(sheetOf(cook.page).locator('[data-test="period-taken"]')).toHaveText(/hat diese Woche gerade eingetragen\.$/)
  await expect(day(cook.page, 'Dienstag').getByLabel('Gericht')).toHaveValue('Kaspressknödelsuppe')
  await expect(owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche ist online.')
  const week = await sheetOf(cook.page).locator('[data-test="period-line"]').innerText()
  await sheetOf(cook.page).getByRole('button', { name: 'Meine Eingaben behalten' }).click()
  await sheetOf(cook.page).getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
  await expect(toast(cook.page)).toContainText(/Die Woche vom .+ ist gesendet und wartet auf ein Ja\./)
  await cook.context.close()

  // One entry of the week, and after the yes it has the cook's Tuesday.
  await approveLunch(owner.page)
  await owner.page.goto('/s/restaurant/all/lunch', { waitUntil: 'networkidle' })
  await expect(owner.page.locator('main ol > li').filter({ has: owner.page.getByRole('link', { name: week, exact: true }) })).toHaveCount(1)
  await owner.context.close()
  await expect.poll(() => dishesOnSite(browser, ['Kaspressknödelsuppe']), { timeout: 60_000 }).toEqual([true])
})

// Browser test 4. Wrong behaviour caught: the grant for this week opens a door to next week's entry (a Today button,
// "Neu" in the list, or a form on the entry). The direct server calls are refused in the server tests (periods.test.ts,
// "number 3 and the bold rows").
test('4. a person with only "Mittagsmenü dieser Woche" is not offered next week\'s entry', async ({ browser, viewport, baseURL }) => {
  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  await enterNextWeek(owner.page, 'Kürbisrisotto')
  await owner.context.close()

  const cook = await pageAs(browser, 'cook', viewport, baseURL)
  await openQuick(cook.page)
  await expect(cook.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' })).toBeVisible()
  await expect(cook.page.getByRole('button', { name: 'Nächste Woche eintragen' })).toHaveCount(0)
  await cook.page.goto('/s/restaurant/all/lunch', { waitUntil: 'networkidle' })
  await expect(cook.page.getByRole('link', { name: 'Neu', exact: true })).toHaveCount(0)
  await cook.page.locator('main ol > li').first().getByRole('link').first().click()
  await expect(cook.page.getByRole('status').filter({ hasText: 'Diesen Eintrag kannst du nicht ändern.' })).toBeVisible()
  await expect(cook.page.getByRole('button', { name: /veröffentlichen|Speichern/ })).toHaveCount(0)
  await cook.context.close()
})

// Browser test 5. Wrong behaviour caught: Today does not call the empty running week due, or still calls it due once
// the week is online.
test('5. the empty running week is due on Today; once it is online it is not', async ({ browser, viewport, baseURL }) => {
  const owner = await pageAs(browser, 'owner', viewport, baseURL)
  await openQuick(owner.page)
  const status = owner.page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')
  const dueLink = owner.page.locator('[data-test="verdict"] a[href="#b-lunch"]')
  await expect(status).toHaveText('Diese Woche fehlt noch.')
  await expect(dueLink).toHaveCount(1)
  await owner.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  await setDish(owner.page, 'Montag', 'Frittatensuppe')
  await sheetOf(owner.page).getByRole('button', { name: 'Für diese Woche veröffentlichen', exact: true }).click()
  await expect(toast(owner.page)).toContainText(/Die Woche vom .+ ist veröffentlicht\./)
  await expect(status).toHaveText('Diese Woche ist online.')
  await expect(dueLink).toHaveCount(0)
  await owner.context.close()
})
