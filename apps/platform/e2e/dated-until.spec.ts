// A change with an end (slice 3): "Aktionspreis" for some days as the owner sets it, and "Gericht heute aus" for today
// as service staff press it (slice 6), at 390 and 1440 px. What the website shows is read from the local bundle (`shownDish`); the stored entry
// (`onlinePrice`) keeps the normal value, because an exception is never written into the entry.
// The start and end runs on a later day are covered by the server tests (dated-until.test.ts): no clock override here.
import { addDays, todayIn } from '@lupinum/ginko/internal'
import { expect, test, type Page } from '@playwright/test'
import { STATE } from './global-setup'
import { onlinePrice, openQuick, resetContent, shownDish, storedDish, todayTask } from './local'

const DISH = 'Kürbisrisotto'
const SITE = 'http://localhost:3000'
const today = () => todayIn('Europe/Vienna')
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString('de', { ...o, timeZone: 'UTC' })
// The year only for a day outside the site's current year, as the Studio writes it (when.ts yearUnless): "2. Jan. 2027".
const yearUnless = (day: string) => (day.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' } as const)
/** "26. Nov.": the days in the button and the hint. */
const short = (day: string) => fmt(day, { day: 'numeric', month: 'short', ...yearUnless(day) })
/** "So., 6. Dez.": the days of a notice. */
const withDay = (day: string) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short', ...yearUnless(day) })
const euro = (cents: number) => `${(cents / 100).toLocaleString('de', { minimumFractionDigits: 2 })} €`
const shownPrice = () => shownDish(DISH)?.data.price?.amount

test.use({ storageState: STATE.owner })
test.beforeEach(() => resetContent())

const toast = (page: Page) => page.locator('[data-sonner-toast]').filter({ hasText: /Gespeichert|Veröffentlicht/ })

/** Opens a quick task for the dish and returns the sheet. */
async function openTask(page: Page, task: string) {
  await openQuick(page)
  await todayTask(page, task).click()
  await page.getByRole('searchbox').fill('risotto')
  await page.getByRole('button', { name: DISH }).click()
  return page.getByRole('dialog')
}

/** Types an offer price with both days; an empty `from` leaves "Gilt ab" empty (today). */
async function typeOffer(page: Page, price: string, from: string, until: string) {
  const sheet = await openTask(page, 'Aktionspreis')
  await sheet.getByRole('textbox', { name: 'Preis', exact: true }).fill(price)
  if (from) await sheet.locator('#sheet-starts-on').fill(from)
  await sheet.locator('#sheet-until').fill(until)
  return sheet
}

// Wrong behaviour caught: an offer for later days went online at once, was saved without its end (so the price would
// change for good), or the button and the notice do not name both days.
test('an offer from tomorrow waits: the button names both days, the website keeps the normal price', async ({ page }) => {
  const normal = onlinePrice(DISH)!
  const [from, until] = [addDays(today(), 1), addDays(today(), 30)]
  const sheet = await typeOffer(page, '9,90', from, until)
  await sheet.getByRole('button', { name: `Für ${short(from)} bis ${short(until)} veröffentlichen` }).click()
  await expect(toast(page)).toBeVisible()
  await expect(sheet).toHaveCount(0)
  expect([onlinePrice(DISH), shownPrice()]).toEqual([normal, normal])

  await openTask(page, 'Aktionspreis')
  await expect(page.locator('[data-test="dated-waiting"]')).toHaveText([`Von ${withDay(from)} bis ${withDay(until)}: Preis 9,90 €`])
})

// Wrong behaviour caught: an offer from today waited for a run that never comes, or was written into the entry, so the
// normal price is lost and does not come back after the end; the normal price sheet hides that the website shows another.
test('an offer from today shows at once, the entry keeps its price, and the price sheet says what the website shows', async ({ page }) => {
  const normal = onlinePrice(DISH)!
  const until = addDays(today(), 30)
  const sheet = await typeOffer(page, '9,90', '', until)
  await sheet.getByRole('button', { name: `Bis ${short(until)} veröffentlichen` }).click()
  await expect(toast(page)).toBeVisible()
  await expect.poll(shownPrice).toBe(990)
  expect(onlinePrice(DISH)).toBe(normal)

  const price = await openTask(page, 'Preis ändern')
  await expect(price.getByRole('textbox', { name: 'Preis', exact: true })).toHaveValue(euro(normal).replace(' €', ''))
  await expect(price.locator('[data-test="covered-hint"]')).toHaveText(`Die Website zeigt bis ${short(until)} 9,90 €.`)
  await expect(price.locator('[data-test="dated-waiting"]')).toHaveText([`Bis ${withDay(until)} zeigt die Website: Preis 9,90 € (sonst ${euro(normal)})`])
})

// Wrong behaviour caught: "Jetzt beenden" ended nothing, ended it without asking, or left the offer price on the website.
test('"Jetzt beenden" in Alles bearbeiten asks first, then the normal price is back on the website', async ({ page }) => {
  const normal = onlinePrice(DISH)!
  const until = addDays(today(), 30)
  await (await typeOffer(page, '9,90', '', until)).getByRole('button', { name: `Bis ${short(until)} veröffentlichen` }).click()
  await expect.poll(shownPrice).toBe(990)

  await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: DISH, exact: true }).click()
  const notices = page.locator('[data-test="dated-notices"]')
  await expect(notices).toContainText(`Bis ${withDay(until)} zeigt die Website: Preis 9,90 € (sonst ${euro(normal)})`)
  await notices.getByRole('button', { name: 'Jetzt beenden' }).click()
  await expect(notices.getByRole('alert')).toBeVisible()
  expect(shownPrice()).toBe(990)
  await notices.getByRole('button', { name: 'Jetzt beenden' }).click()
  await expect(notices).toHaveCount(0)
  await expect.poll(shownPrice).toBe(normal)
  expect(onlinePrice(DISH)).toBe(normal)
})

// Browser test 4 of slice 6, as service staff who hold only "Gericht heute aus". Wrong behaviour caught: the press asked
// for days or a second confirmation, wrote "out" into the entry (so the dish stays out tomorrow), did not mark the dish
// on the page, offered the dish again for the same press, or left a wrong tap in place ("Aufheben" in the list).
test.describe('Service', () => {
  test.use({ storageState: STATE.service })

  test('"Gericht heute aus": pick the dish, one press, the page marks it, the entry stays as it was; "Aufheben" in the list lifts it', async ({ page, browser }) => {
    const sheet = await openTask(page, 'Gericht heute aus')
    await expect(sheet.locator('#sheet-starts-on')).toHaveCount(0)
    await expect(sheet.locator('#sheet-until')).toHaveCount(0)
    await expect(sheet.locator('[data-test="today-only"]')).toBeVisible()
    await sheet.getByRole('button', { name: 'Für heute veröffentlichen' }).click()
    await expect(sheet).toHaveCount(0)
    await expect.poll(() => shownDish(DISH)?.data.soldOut).toBe(true)
    expect(storedDish(DISH)?.soldOut ?? false).toBe(false)

    const site = await browser.newPage()
    await expect(async () => {
      await site.goto(`${SITE}/speisekarte`)
      await expect(site.locator('.dish', { hasText: DISH }).locator('[data-test="sold-out"]')).toBeVisible()
    }).toPass({ timeout: 30_000 })
    await site.close()

    // Rule 3: the same press is not offered again for this dish today; rule 4: the one who made it may lift it. The
    // keyboard path: Tab from the search reaches "Aufheben", Enter presses it once.
    await openQuick(page)
    await todayTask(page, 'Gericht heute aus').click()
    await page.getByRole('searchbox').fill('risotto')
    // The dish's pick button (its name with the price); "<dish>: aufheben" is not one.
    const offered = page.locator('button[data-entry]', { hasText: DISH })
    await expect(page.locator('[data-test="pick-done"]', { hasText: DISH })).toBeVisible()
    await expect(offered).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: `${DISH}: aufheben` })).toBeFocused()
    await page.keyboard.press('Enter')
    // The row is offered again and has the focus; the website shows the dish as usual.
    await expect(offered).toBeFocused()
    await expect.poll(() => shownDish(DISH)?.data.soldOut ?? false).toBe(false)
    const after = await browser.newPage()
    await expect(async () => {
      await after.goto(`${SITE}/speisekarte`)
      await expect(after.locator('.dish', { hasText: DISH })).toBeVisible()
      await expect(after.locator('.dish', { hasText: DISH }).locator('[data-test="sold-out"]')).toHaveCount(0)
    }).toPass({ timeout: 30_000 })
    await after.close()
  })
})

// Wrong behaviour caught (number 5): the answer to a conflict saved the offer, or saved it without a day; after the
// answer the button no longer names both days.
test('a conflict while typing an offer: the answer writes nothing and the button still names both days', async ({ page, browser }) => {
  const [from, until] = [addDays(today(), 2), addDays(today(), 30)]
  const sheet = await typeOffer(page, '9,90', from, until)

  // Meanwhile the owner changes the normal price on her phone.
  const other = await browser.newPage({ storageState: STATE.owner, viewport: { width: 390, height: 844 } })
  const priceSheet = await openTask(other, 'Preis ändern')
  await priceSheet.getByRole('textbox', { name: 'Preis', exact: true }).fill('23')
  await priceSheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
  await expect(toast(other)).toContainText('Veröffentlicht')
  await other.close()

  const primary = `Für ${short(from)} bis ${short(until)} veröffentlichen`
  await sheet.getByRole('button', { name: primary }).click()
  const conflict = sheet.getByRole('alert')
  await expect(conflict).toContainText('23,00')
  await expect(conflict).toContainText('9,90')
  await conflict.getByRole('button', { name: 'Meine Eingaben behalten' }).click()
  await expect(sheet.getByText('Deine Eingaben stehen im Formular. Sie sind noch nicht gespeichert.')).toBeVisible()
  await expect(sheet.getByRole('button', { name: primary })).toBeVisible()
  expect([onlinePrice(DISH), shownPrice()]).toEqual([2300, 2300])
  await expect(sheet.locator('[data-test="dated-waiting"]')).toHaveCount(0)
})
