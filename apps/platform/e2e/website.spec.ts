// The website as a way in (slice 6, "Judged by" 1 and 4): the Studio's website view with the restaurant's marks, as the
// Wirtin and the cook use it on a desktop.
import { expect, test, type Page } from '@playwright/test'
import { STATE } from './global-setup'
import { onlinePrice, openQuick, resetContent, todayTask } from './local'

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'the website view with its side panel starts at 1024 px')
  resetContent()
})

const frameOf = (page: Page) => page.frameLocator('iframe[title="Vorschau der Website"]')
const panel = (page: Page) => page.locator('[data-test="website-panel"]')
/** The panel's task buttons, by their text (the close button has none). */
const panelTasks = (page: Page) => panel(page).locator('button[data-slot="button"]').filter({ hasText: /\S/ })

test.describe('Wirtin', () => {
  test.use({ storageState: STATE.owner })

  // Wrong behaviour caught: the price takes more steps from the dish on the website than the job's target (spec part 7:
  // 4 without a day), the click on the dish opens nothing or another entry or narrows the frame, or the frame keeps the old
  // price after the save.
  test('1. a price from a click on the dish takes 4 steps, and the frame shows the new price', async ({ page }) => {
    await openQuick(page)
    await page.getByRole('link', { name: 'Website', exact: true }).click()
    const site = frameOf(page)
    // The frame follows the site's own links; the address keeps the page.
    await site.getByRole('link', { name: 'Speisekarte', exact: true }).first().click()
    await expect(page).toHaveURL(/path=(%2F|\/)speisekarte/)
    const dish = site.locator('li.dish', { hasText: 'Wiener Schnitzel vom Kalb' })
    await expect(dish).toHaveAttribute('data-ginko-on', '')

    // The panel's place is there before the click: the click does not narrow the frame under the pointer.
    const frame = page.locator('iframe[title="Vorschau der Website"]')
    const before = (await frame.boundingBox())?.width
    let steps = 0
    const step = async (action: Promise<unknown>) => { await action; steps += 1 }
    await step(dish.click())
    await expect(panel(page)).toBeVisible()
    expect((await frame.boundingBox())?.width).toBe(before)
    await step(panelTasks(page).filter({ hasText: 'Preis ändern' }).click())
    const sheet = page.getByRole('dialog')
    await step(sheet.getByRole('textbox', { name: 'Preis', exact: true }).fill('22,50'))
    await step(sheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click())
    expect(steps).toBe(4)

    await expect(sheet).toHaveCount(0)
    await expect.poll(() => onlinePrice('Wiener Schnitzel vom Kalb')).toBe(2250)
    await expect(dish).toContainText('22,50')
    // The panel stays on the dish.
    await expect(panel(page).getByRole('heading', { name: 'Wiener Schnitzel vom Kalb' })).toBeVisible()
  })
})

test.describe('Koch', () => {
  test.use({ storageState: STATE.cook })

  // Wrong behaviour caught: the cook sees outlines on areas he cannot change (the contact in the footer), the panel offers
  // another role's task ("Gericht heute aus" is the service's), or his lunch week goes online without the owner's yes, or
  // goes to review while the panel goes on saying nothing waits.
  test('4. outlines and tasks are only his; the lunch week goes to review and the panel says so', async ({ page, browser }) => {
    // The running week has no lunch yet (seed): the Wirtin enters it, so the lunch page shows a week.
    const owner = await browser.newPage({ storageState: STATE.owner })
    await openQuick(owner)
    await todayTask(owner, 'Mittagsmenü dieser Woche').click()
    await owner.getByRole('dialog').getByRole('button', { name: 'Für diese Woche veröffentlichen', exact: true }).click()
    await expect(owner.locator('[data-sonner-toast]')).toContainText(/Die Woche vom .+ ist veröffentlicht\./)
    await owner.close()

    await page.goto('/s/restaurant/website?path=%2Fspeisekarte', { waitUntil: 'networkidle' })
    const site = frameOf(page)
    await expect(site.locator('li.dish[data-ginko-on]').first()).toBeVisible()
    await expect(site.locator('footer [data-ginko]')).toHaveCount(2)
    await expect(site.locator('footer [data-ginko-on]')).toHaveCount(0)
    await site.locator('li.dish', { hasText: 'Wiener Schnitzel vom Kalb' }).click()
    await expect(panelTasks(page)).toHaveText(['Gericht bearbeiten', 'Preis ändern', 'Gericht entfernen'])

    await page.goto('/s/restaurant/website?path=%2Fmittagsmenue', { waitUntil: 'networkidle' })
    const week = site.locator('[data-ginko-on]')
    await expect(week).toHaveCount(1)
    await expect(week.locator('[data-test="lunch"]').first()).toBeVisible()
    await week.click()
    await expect(panelTasks(page)).toHaveText(['Mittagsmenü dieser Woche'])
    await panelTasks(page).click()
    const sheet = page.getByRole('dialog')
    const tuesday = sheet.locator('li', { has: page.getByRole('heading', { name: 'Dienstag' }) })
    await tuesday.getByLabel('Gericht').fill('Probegericht der Küche')
    await tuesday.getByRole('button', { name: 'Ja, stimmt' }).click()
    await sheet.getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
    await expect(page.locator('[data-sonner-toast]')).toContainText(/Die Woche vom .+ ist gesendet und wartet auf ein Ja\./)
    await sheet.getByRole('button', { name: 'Schließen', exact: true }).click()
    await expect(panel(page).getByText('Änderungen warten auf ein Ja', { exact: true })).toBeVisible()
    // The website still shows the week the Wirtin put online.
    await expect(site.getByText('Probegericht der Küche')).toHaveCount(0)
  })
})
