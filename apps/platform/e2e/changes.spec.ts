// Änderungen (slice 4, B2 and the findings of the lead's look): what the component tests cannot show, in the browser.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { STATE } from './global-setup'
import { addDays, todayIn } from '@lupinum/ginko/internal'
import { agentCall, agentKeyFor, dishId, openQuick, resetContent } from './local'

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

const toast = (page: Page) => page.locator('[data-sonner-toast]')
const NOTHING_WAITS = 'Nichts wartet auf ein Ja.'

/** The owner's changes page at the width where the list and the detail stand side by side. */
async function ownerOnChanges(browser: Browser, baseURL: string | undefined, query = '') {
  const owner = await pageAs(browser, 'owner', { width: 1440, height: 900 }, baseURL)
  await owner.page.goto(`/s/restaurant/changes${query}`, { waitUntil: 'networkidle' })
  return owner
}

/** The cook asks for a price through the agent door, as "show me first" (a request that waits for a yes). Returns the dish. */
async function cookAgentAsksPrice(dish = 'Frittatensuppe') {
  const token = agentKeyFor('koch@example.test')
  const done = await agentCall(token, 'task_menu_price', { entry: dishId(dish), price: 7.5, propose: true })
  expect(done, done.text.join(' ')).toMatchObject({ isError: false })
  return dish
}

// Wrong behaviour caught: the asker's row of a request whose draft was changed meanwhile looks like any waiting request,
// with no word that it will never be answered with a yes and no way to correct it.
test('a request that no longer fits shows its asker "Passt nicht mehr" and a way to correct it', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'the list with the detail beside it starts at 1100px')
  await cookAsksLunch(browser, baseURL)
  const owner = await ownerOnChanges(browser, baseURL)
  await owner.page.getByTestId('proposal-open').getByRole('link', { name: 'Eintrag öffnen' }).click()
  await owner.page.waitForURL(/\/all\/lunch\//)
  await owner.page.getByRole('button', { name: 'Mehr' }).click()
  await owner.page.getByRole('menuitem', { name: 'Eintrag entfernen …' }).click()
  await owner.page.getByRole('dialog').getByRole('button', { name: 'Entfernen', exact: true }).click()
  await owner.page.waitForURL((url) => !/\/all\/lunch\/./.test(url.pathname))
  await owner.context.close()

  const cook = await pageAs(browser, 'cook', { width: 1440, height: 900 }, baseURL)
  await cook.page.goto('/s/restaurant/changes', { waitUntil: 'networkidle' })
  const row = cook.page.locator('li[data-proposal]')
  await expect(row).toHaveCount(1)
  const id = await row.getAttribute('id')
  await expect(row.getByText('Passt nicht mehr')).toBeVisible()
  await expect(cook.page.getByRole('link', { name: 'Korrigieren' })).toHaveAttribute('href', new RegExp(`reopen=${id}`))
  await cook.context.close()
})

// Wrong behaviour caught: after a no the asker sees nothing of it on Changes, or the owner still sees the request waiting.
test('a rejected request leaves the owner\'s queue and shows its asker the reason and "Korrigieren"', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'the list with the detail beside it starts at 1100px')
  const sentence = `Nein wegen ${Date.now().toString(36)}`
  await cookAsksLunch(browser, baseURL)
  const owner = await ownerOnChanges(browser, baseURL)
  const pane = owner.page.getByTestId('proposal-open')
  await pane.getByRole('button', { name: 'Nein sagen…' }).click()
  await pane.getByRole('textbox', { name: 'Warum? Das sieht, wer die Änderung angefragt hat.' }).fill(sentence)
  await pane.getByRole('button', { name: 'Nein sagen', exact: true }).click()
  await expect(toast(owner.page)).toContainText('Nein gesagt.')
  await expect(owner.page.getByText(NOTHING_WAITS)).toBeVisible()
  await owner.context.close()

  const cook = await pageAs(browser, 'cook', { width: 1440, height: 900 }, baseURL)
  await cook.page.goto('/s/restaurant/changes', { waitUntil: 'networkidle' })
  const row = cook.page.locator('li[data-rejected]')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(new RegExp(`hat Nein gesagt: „${sentence}“`))
  await expect(row.getByRole('link', { name: 'Korrigieren' })).toBeVisible()
  await cook.context.close()
})

// Wrong behaviour caught: "Über KI" shows the requests of people too, or hides the one an assistant sent.
test('"Über KI" shows only the request an assistant sent; "Alle" shows both', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'the list with the detail beside it starts at 1100px')
  await cookAsksLunch(browser, baseURL)
  await cookAgentAsksPrice()
  const owner = await ownerOnChanges(browser, baseURL)
  const rows = owner.page.locator('li[data-proposal]')
  const filter = owner.page.getByLabel('Filter')
  await expect(rows).toHaveCount(2)
  await filter.getByText('Über KI', { exact: true }).click()
  await expect(filter.locator('[data-state=on]')).toHaveText('Über KI')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Frittatensuppe')
  await expect(rows.first()).not.toContainText('Mittag')
  await filter.getByText('Alle', { exact: true }).click()
  await expect(rows).toHaveCount(2)
  await owner.context.close()
})

// Wrong behaviour caught: a link to a newer request opens the oldest one, or a link to a decided one shows nothing at all.
test('?request= opens that request in the detail, and says so when it was answered meanwhile', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'the list with the detail beside it starts at 1100px')
  await cookAsksLunch(browser, baseURL)
  await cookAgentAsksPrice()
  const first = await ownerOnChanges(browser, baseURL)
  const ids = await first.page.locator('li[data-proposal]').evaluateAll((rows) => rows.map((r) => r.id))
  await first.context.close()
  expect(ids).toHaveLength(2)
  const newer = ids.at(-1)!

  const owner = await ownerOnChanges(browser, baseURL, `?request=${newer}`)
  await expect(owner.page.locator(`[id="${newer}"] [aria-current=true]`)).toHaveCount(1)
  await expect(owner.page.locator(`[id="${ids[0]}"] [aria-current=true]`)).toHaveCount(0)
  await expect(owner.page.getByTestId('proposal-open')).toContainText('Frittatensuppe')

  const pane = owner.page.getByTestId('proposal-open')
  await pane.getByRole('button', { name: 'Nein sagen…' }).click()
  await pane.getByRole('textbox', { name: 'Warum? Das sieht, wer die Änderung angefragt hat.' }).fill('Nicht jetzt.')
  await pane.getByRole('button', { name: 'Nein sagen', exact: true }).click()
  await expect(toast(owner.page)).toContainText('Nein gesagt.')
  await owner.page.goto(`/s/restaurant/changes?request=${newer}`, { waitUntil: 'networkidle' })
  await expect(owner.page.getByText('Diese Anfrage wurde schon beantwortet oder zurückgenommen.')).toBeVisible()
  await owner.context.close()
})

// Wrong behaviour caught: more plans than the page may list are cut silently, so nobody knows the list is not complete.
test('with more than 100 planned rows the page says it shows only the next 100', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough for the cap line')
  resetContent({ brick: 'menu', count: 110, from: 'menu-schnitzel' })
  const owner = await ownerOnChanges(browser, baseURL)
  const planned = owner.page.getByRole('region', { name: 'Geplant für einen Tag' })
  await expect(planned.getByText('Es werden nur die nächsten 100 gezeigt.')).toBeVisible()
  await planned.getByRole('button', { name: /^Alle \d+ zeigen$/ }).click()
  await expect(planned.locator('li[data-planned]')).toHaveCount(100)
  await owner.context.close()
})

// Wrong behaviour caught: the cook changes a planned draft week and nothing says the plan now waits for a yes again, so the
// cook believes it goes online at its time; or the owner is left with two requests for the same week.
test('a cook who saves a planned draft week is told the plan waits for a yes again, and one request is left', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough for the toast')
  await cookAsksLunch(browser, baseURL)
  const owner = await ownerOnChanges(browser, baseURL)
  await owner.page.getByTestId('proposal-open').getByRole('link', { name: 'Eintrag öffnen' }).click()
  await owner.page.waitForURL(/\/all\/lunch\//)
  await owner.page.getByRole('button', { name: 'Veröffentlichen …' }).first().click()
  await owner.page.getByLabel('An einem Tag …').click()
  await owner.page.getByLabel('Datum und Uhrzeit').fill(`${addDays(todayIn('Europe/Vienna'), 2)}T12:00`)
  await owner.page.getByRole('button', { name: 'Planen', exact: true }).click()
  await expect(toast(owner.page).first()).toBeVisible()
  await owner.context.close()

  const cook = await pageAs(browser, 'cook', { width: 1440, height: 900 }, baseURL)
  await openQuick(cook.page)
  await cook.page.getByRole('button', { name: 'Mittagsmenü dieser Woche' }).click()
  const sheet = cook.page.getByRole('dialog')
  await expect(sheet.getByText('Lädt …')).toHaveCount(0)
  await sheet.getByRole('textbox', { name: 'Hinweis' }).fill('Heute mit Salat.')
  await sheet.locator('#sheet-primary').click()
  await expect(toast(cook.page)).toContainText(/Gespeichert\. Weil du den Entwurf geändert hast, wartet der Plan für .+ wieder auf ein Ja\./)
  await cook.context.close()

  const again = await ownerOnChanges(browser, baseURL)
  const rows = again.page.locator('li[data-proposal]')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('geplant für')
  await again.context.close()
})

// Round T10. Wrong behaviour caught: the page reads the address once, so the navigation's link from `?filter=mine` keeps
// "Nur meine" selected while the address says all rows.
test('the filter follows the address: the navigation\'s link from ?filter=mine shows all rows again', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough for the address')
  const owner = await ownerOnChanges(browser, baseURL, '?filter=mine')
  const filter = owner.page.getByLabel('Filter')
  await expect(filter.locator('[data-state=on]')).toHaveText('Nur meine')
  await owner.page.getByRole('link', { name: /^Änderungen/ }).first().click()
  await expect(owner.page).toHaveURL(/\/s\/restaurant\/changes$/)
  await expect(filter.locator('[data-state=on]')).toHaveText('Alle')
  await owner.context.close()
})

// Wrong behaviour caught: a bookmark or mail link to the old Review or History page lands on a missing page, or loses its
// query (the entry filter, a request).
test('the old /review and /history addresses land on /changes and keep their query', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough for a redirect')
  const owner = await pageAs(browser, 'owner', { width: 1440, height: 900 }, baseURL)
  await owner.page.goto('/s/restaurant/review?x=1', { waitUntil: 'networkidle' })
  await expect(owner.page).toHaveURL(/\/s\/restaurant\/changes\?x=1$/)
  const id = dishId('Kürbisrisotto')
  await owner.page.goto(`/s/restaurant/history?entry=${id}`, { waitUntil: 'networkidle' })
  await expect(owner.page).toHaveURL(new RegExp(`/s/restaurant/changes\\?entry=${id}`))
  await expect(owner.page.getByRole('heading', { level: 1 })).toContainText('Kürbisrisotto')
  await owner.context.close()
})
