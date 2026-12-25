// The restaurant jobs of UI.md 9, as the owner (Wirtin) and the cook (Koch) do them, at 390 and 1440 px.
import { addDays, todayIn } from '@lupinum/ginko/internal'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { STATE } from './global-setup'
import { codeFor, onlinePrice, openQuick, resetContent, serverDir, todayTask } from './local'

const today = () => todayIn('Europe/Vienna')
const asOwner = { storageState: STATE.owner }
const asCook = { storageState: STATE.cook }
const SITE = 'http://localhost:3000'
// Made-up texts of slice 6's browser tests; the season's name is not the demo's own "Winterzeiten", so its line is ours.
const REASON = 'Geschlossene Gesellschaft'
const SEASON = 'Probezeiten'
const SEASON_EN = 'Trial hours'
const CLOSURE = 'Betriebsurlaub'
// The site formats German as its de-AT ("4. Jänner"). A sheet's button is matched by its form: its days are
// dated-until.spec's and dated-yearly.spec's job.
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString('de-AT', { ...o, timeZone: 'UTC' })
/** "26. November": a day on the site. */
const dayMonth = (day: string) => fmt(day, { day: 'numeric', month: 'long' })
/** Reloads the site until `check` passes: the local site reads the new bundle after the save. */
const onSite = (site: Page, check: () => Promise<void>) => expect(async () => {
  await site.goto(SITE)
  await check()
}).toPass({ timeout: 30_000 })

test.beforeEach(() => resetContent())

const notice = (page: Page, text: string) => page.locator('section', { has: page.getByRole('heading', { name: 'Hinweise' }) }).getByText(text, { exact: true })
const toast = (page: Page) => page.locator('[data-sonner-toast]').filter({ hasText: /Gespeichert|Veröffentlicht|Papierkorb|Rückgängig/ })

/** A renamed dish may need other allergens (askAgainWhen 'name'): the form asks, and "Ja, stimmt" answers it. */
async function confirmAllergens(page: Page) {
  const ask = page.getByText('Name geändert. Sind die Allergene noch richtig?')
  await expect(ask).toBeVisible()
  await page.getByRole('button', { name: 'Ja, stimmt' }).click()
  await expect(ask).toHaveCount(0)
}

/** Taps the pill of a choice option: its radio or checkbox is in the pill but not drawn (21bbb3d3). */
async function pick(scope: Locator, role: 'radio' | 'checkbox', name: string) {
  const input = scope.getByRole(role, { name, exact: true })
  await scope.locator('label').filter({ has: scope.page().getByRole(role, { name, exact: true }) }).click()
  await expect(input).toBeChecked()
}

/** Opens a Studio page from the navigation: on a phone the links after the first three are behind "Mehr". */
async function openNav(page: Page, name: string) {
  const link = page.getByRole('link', { name, exact: true }).filter({ visible: true })
  if (!(await link.count())) await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await link.click()
}

test.describe('Wirtin', () => {
  test.use(asOwner)

  test('1. "Heute ausgebucht" takes two taps, shows in the list, and Rückgängig takes it back', async ({ page }) => {
    await openQuick(page)
    const before = await notice(page, 'Heute sind wir ausgebucht.').count()
    await todayTask(page, 'Heute ausgebucht').click()
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(toast(page)).toContainText('Veröffentlicht. Auf der Website in etwa einer Minute.')
    await expect(notice(page, 'Heute sind wir ausgebucht.')).toHaveCount(before + 1)
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click()
    await expect(notice(page, 'Heute sind wir ausgebucht.')).toHaveCount(before)
  })

  // Round Q-20. Wrong behaviour caught: on a phone with a touch screen a task button keeps a fixed height (or one line),
  // so a label of two or three lines spills out of it or is cut.
  test('Today at 360 px on a touch screen: every button of the hours card holds its label', async ({ browser }) => {
    const context = await browser.newContext({ ...asOwner, baseURL: 'http://localhost:3100', locale: 'de-DE', viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    await openQuick(page)
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const buttons = page.locator('section[aria-labelledby="b-hours"]').getByRole('button')
    await expect(buttons.first()).toBeVisible()
    const cut = await buttons.evaluateAll((all) => all.filter((b) => b.scrollHeight > b.clientHeight || b.scrollWidth > b.clientWidth).map((b) => b.textContent?.trim()))
    expect(cut).toEqual([])
    await context.close()
  })

  // Browser test 1 of slice 6. Wrong behaviour caught: the press asked for days, the reason did not reach the page or
  // Today, or "Aufheben" left the page closed.
  test('2. "Heute geschlossen" with a reason: one press closes the page with the reason, Today shows the line, Aufheben brings the hours back', async ({ page, browser }) => {
    const site = await browser.newPage()
    await site.goto(SITE)
    const hoursToday = await site.locator('.hours tr.today td').textContent()

    await openQuick(page)
    await todayTask(page, 'Heute geschlossen').click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.locator('[data-test="today-only"]')).toBeVisible()
    await expect(sheet.locator('#sheet-starts-on')).toHaveCount(0)
    await sheet.getByLabel('Grund').fill(REASON)
    await sheet.getByRole('button', { name: 'Für heute veröffentlichen' }).click()
    await expect(sheet).toHaveCount(0)
    const line = page.locator('[data-test="dated-today"]').filter({ hasText: REASON })
    await expect(line.locator('[data-test="dated-today-text"]')).toHaveText(`Heute geschlossen · ${REASON}`)
    await onSite(site, async () => {
      await expect(site.locator('[data-test=status] [data-test=note]')).toHaveText(REASON)
    })

    await line.getByRole('button', { name: 'Aufheben' }).click()
    await expect(line).toHaveCount(0)
    await expect(todayTask(page, 'Heute geschlossen')).toBeVisible()
    await onSite(site, async () => {
      await expect(site.getByText(REASON)).toHaveCount(0)
      await expect(site.locator('.hours tr.today td')).toHaveText(hoursToday!)
    })
    await site.close()
  })

  // Browser test 2 of slice 6. Wrong behaviour caught: a season that starts later changed today's hours, was not
  // announced, or lost its name or days on the page; the name typed for English is not what the English page shows, or
  // it is marked as German there.
  test('28. a season with a name, every year: the page names it with its days and its hours, today keeps its hours', async ({ page, browser }) => {
    const [from, until] = [addDays(today(), 20), addDays(today(), 60)]
    const site = await browser.newPage()
    await site.goto(SITE)
    const hoursToday = await site.locator('.hours tr.today td').textContent()

    await openQuick(page)
    await todayTask(page, 'Saisonzeiten eintragen').click()
    const sheet = page.getByRole('dialog')
    await sheet.locator('#sheet-starts-on').fill(from)
    await sheet.locator('#sheet-until').fill(until)
    await sheet.locator('#sheet-yearly').click()
    await sheet.locator('#sheet-name').fill(SEASON)
    await sheet.locator('#sheet-name-en').fill(SEASON_EN)
    await sheet.locator('[data-row="sa"]').getByRole('textbox', { name: /^Schließt um/ }).fill('20:45')
    await sheet.getByRole('button', { name: /^Jedes Jahr .+ bis .+ veröffentlichen$/ }).click()
    await expect(sheet).toHaveCount(0)

    await onSite(site, async () => {
      const plan = site.locator('.hours .plan').filter({ hasText: SEASON })
      await expect(plan.locator('h3')).toContainText(dayMonth(from))
      await expect(plan.locator('h3')).toContainText(dayMonth(until))
      await expect(plan.locator('tr', { hasText: 'Samstag' })).toContainText('20:45')
    })
    await expect(site.locator('.hours tr.today td')).toHaveText(hoursToday!)
    await site.goto(`${SITE}/en`)
    const name = site.locator('.hours .plan h3 span', { hasText: SEASON_EN })
    await expect(name).toHaveText(SEASON_EN)
    await expect(name).not.toHaveAttribute('lang')
    await site.close()
  })

  // Browser test 3 of slice 6. Wrong behaviour caught: a closure for days ahead closed the page today, showed a line on
  // Today before its first day, or was not announced.
  test('29. a closure for days ahead: the page announces it, Today shows no line before its first day', async ({ page, browser }) => {
    const [from, until] = [addDays(today(), 5), addDays(today(), 7)]
    const site = await browser.newPage()
    await site.goto(SITE)
    const hoursToday = await site.locator('.hours tr.today td').textContent()

    await openQuick(page)
    await todayTask(page, 'Urlaub oder Ruhetag eintragen').click()
    const sheet = page.getByRole('dialog')
    await sheet.locator('#sheet-starts-on').fill(from)
    await sheet.locator('#sheet-until').fill(until)
    await sheet.locator('#sheet-name').fill(CLOSURE)
    await sheet.getByRole('button', { name: /^Für .+ bis .+ veröffentlichen$/ }).click()
    await expect(sheet).toHaveCount(0)

    await onSite(site, async () => {
      await expect(site.locator('.board .closure').filter({ hasText: `(${CLOSURE})` })).toContainText(dayMonth(until))
    })
    await expect(site.locator('.hours tr.today td')).toHaveText(hoursToday!)
    await expect(page.locator('[data-test="dated-today"]').filter({ hasText: CLOSURE })).toHaveCount(0)
    await site.close()
  })

  test('3. this week\'s lunch starts from last week, and a changed dish asks for its allergens', async ({ page }) => {
    await openQuick(page)
    await todayTask(page, 'Mittagsmenü dieser Woche').click()
    const sheet = page.getByRole('dialog')
    // The period task names its week by its days and never asks for it.
    await expect(sheet.locator('[data-test="period-line"]')).toHaveText(/^Woche vom /)
    await expect(sheet.locator('input[type="date"]')).toHaveCount(0)
    const tuesday = sheet.locator('li', { has: page.getByRole('heading', { name: 'Dienstag' }) })
    await tuesday.getByLabel('Gericht').fill('Rindsgulasch mit Semmelknödel')
    await expect(tuesday.getByText('Sind die Allergene noch richtig?')).toBeVisible()
    await sheet.getByRole('button', { name: 'Für diese Woche veröffentlichen', exact: true }).click()
    await expect(sheet.getByText(/Bitte bestätige bei „Dienstag“/)).toBeVisible()
    await tuesday.getByRole('button', { name: 'Ja, stimmt' }).click()
    await sheet.getByRole('button', { name: 'Für diese Woche veröffentlichen', exact: true }).click()
    await expect(page.locator('[data-sonner-toast]')).toContainText(/Die Woche vom .+ ist veröffentlicht\./)
    await expect(page.locator('section[aria-labelledby="b-lunch"] [data-test="status"]')).toHaveText('Diese Woche ist online.')
  })

  test('6. a new dish needs its allergens; "Keine" is a valid answer', async ({ page }) => {
    await openQuick(page)
    await todayTask(page, 'Gericht hinzufügen').click()
    const sheet = page.getByRole('dialog')
    await pick(sheet, 'radio', 'Hauptspeisen')
    await sheet.getByLabel('Name').fill('Ofengemüse')
    await sheet.getByLabel('Preis', { exact: true }).fill('13,50')
    await pick(sheet, 'radio', 'vegan')
    await sheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(sheet.getByText('„Allergene“ fehlt.')).toBeVisible()
    await pick(sheet, 'checkbox', 'Keine')
    await sheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(toast(page)).toContainText('Veröffentlicht')
  })

  test('7. a double tap on Veröffentlichen creates one notice', async ({ page }) => {
    await openQuick(page)
    const before = await notice(page, 'Heute sind wir ausgebucht.').count()
    await todayTask(page, 'Heute ausgebucht').click()
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).dblclick()
    await expect(toast(page)).toContainText('Veröffentlicht')
    await page.waitForTimeout(1000)
    await expect(notice(page, 'Heute sind wir ausgebucht.')).toHaveCount(before + 1)
  })

  test('10. Alles bearbeiten: a new event; the preview shows its unsaved title', async ({ page }) => {
    await page.goto('/s/restaurant/all/events/new', { waitUntil: 'networkidle' })
    await page.getByLabel('Titel').fill('Kürbisabend für Freunde')
    await page.getByLabel('von').fill(addDays(today(), 10))
    await page.getByRole('button', { name: 'Vorschau', exact: true }).click()
    const preview = page.frameLocator('iframe[title="Vorschau der Website"]')
    await expect(preview.getByText('Kürbisabend für Freunde').first()).toBeVisible({ timeout: 20_000 })
  })

  test('25. the size line of the save bar is a live region before it says anything', async ({ page }) => {
    await page.goto('/s/restaurant/all/events/new', { waitUntil: 'networkidle' })
    // Screen readers announce only changes inside a live region that is already in the accessibility tree.
    const sizeLine = page.locator('.bar [aria-live="polite"]')
    await expect(sizeLine).toHaveText('')
    await expect(sizeLine).not.toHaveCSS('display', 'none')
  })

  // Wrong behaviour caught: after a text style the focus went back to the style button, and the next typed words were lost.
  test('26. after "Unterüberschrift" typing goes on in the text', async ({ page }) => {
    await page.goto('/s/restaurant/all/events/new', { waitUntil: 'networkidle' })
    const text = page.getByRole('textbox', { name: 'Beschreibung' })
    await text.click()
    await page.keyboard.type('Gemütlicher Abend')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Blocktyp' }).click()
    // The text has the focus in the same moment as the choice, not a frame later: on a busy machine the first typed
    // letters went into the menu's filter field ("ogramm").
    const focusedAtOnce = await page.getByRole('option', { name: 'Unterüberschrift' }).evaluate((option) => {
      ;(option as HTMLElement).click()
      return Boolean(document.activeElement?.closest('[contenteditable=true]'))
    })
    expect(focusedAtOnce, 'the text has the focus right after the choice').toBe(true)
    await page.keyboard.type('Programm')
    await expect(text.getByRole('heading', { name: 'Programm' })).toBeVisible()
  })

  test('13. she changes the phone number herself; a number with letters is refused', async ({ page }) => {
    await page.goto('/s/restaurant/all', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Adresse und Kontakt', exact: true }).first().click()
    const phone = page.getByLabel('Telefon')
    await phone.fill('0662 abc')
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(page.getByText('„Telefon“ hat kein gültiges Format.')).toBeVisible()
    await phone.fill('+43 662 123 456')
    await page.getByRole('button', { name: 'Vorschau', exact: true }).click()
    const preview = page.frameLocator('iframe[title="Vorschau der Website"]')
    await expect(preview.locator('footer a[href="tel:+43662123456"]')).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(toast(page)).toContainText('Gespeichert')
  })

  // Wrong behaviour caught (romi-1, J1, P4): a quick-task sheet is a modal <dialog> in the browser's top layer, and the
  // text style list and the link box opened in <body> beneath it, unseen and not clickable; on a phone the typed web
  // address replaced the selected words. And (romi-2, J5): Escape that closed a list also asked "Änderungen verwerfen?".
  test('26. "Veranstaltung hinzufügen": the text style list and the link box open inside the sheet, and Escape closes them first', async ({ page }) => {
    await openQuick(page)
    await todayTask(page, 'Veranstaltung hinzufügen').click()
    const sheet = page.locator('dialog[open]')
    await sheet.getByLabel('Titel').fill('Kürbisabend')
    const text = sheet.getByRole('textbox', { name: 'Beschreibung', exact: true })
    await text.click()
    await page.keyboard.type('Gemütlicher Abend')
    await page.keyboard.press('Enter')

    await sheet.getByRole('button', { name: 'Blocktyp' }).click()
    await sheet.getByRole('option', { name: 'Unterüberschrift', exact: true }).click()
    await expect(text.locator('h3')).toHaveCount(1)

    await text.getByText('Gemütlicher Abend').selectText()
    // Wrong behaviour caught: the menu above a selection in the first line covered the toolbar, so its Link button took
    // no click. Wait for that menu (its own Link button) before using the toolbar.
    await expect(sheet.getByRole('button', { name: 'Link', exact: true })).toHaveCount(2)
    await sheet.getByRole('toolbar', { name: 'Formatierung' }).getByRole('button', { name: 'Link', exact: true }).click()
    const address = sheet.getByLabel('Seite oder Webadresse')
    await expect(address).toBeFocused()
    await address.fill('example.org')
    await sheet.getByRole('button', { name: 'Übernehmen' }).click()
    await expect(text.getByRole('link', { name: 'Gemütlicher Abend' })).toBeVisible()

    // The title is typed, so closing the sheet would ask; closing a list or the link box must not.
    await sheet.getByRole('button', { name: 'Blocktyp' }).click()
    await expect(sheet.getByRole('listbox')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await sheet.getByRole('toolbar', { name: 'Formatierung' }).getByRole('button', { name: 'Link', exact: true }).click()
    await expect(address).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(address).toHaveCount(0)
    await expect(page.getByText('Änderungen verwerfen?')).toHaveCount(0)

    await page.keyboard.press('Escape')
    await expect(sheet.getByText('Änderungen verwerfen?')).toBeVisible()
    await sheet.getByRole('button', { name: 'Weiter bearbeiten' }).click()
    await expect(sheet.getByText('Änderungen verwerfen?')).toHaveCount(0)
    await expect(sheet.getByLabel('Titel')).toHaveValue('Kürbisabend')
  })

  // Wrong behaviour caught (WS-6): a long reason widened its card past the sheet, which then scrolled sideways and cut
  // off the arrows, the remove button and the edge of "Grund".
  test('27. a long reason in "Andere Zeiten an einzelnen Tagen" keeps the row inside the sheet', async ({ page }) => {
    await openQuick(page)
    await page.getByRole('button', { name: 'Andere Zeiten an einzelnen Tagen', exact: true }).click()
    const sheet = page.locator('dialog[open]')
    await sheet.getByRole('button', { name: 'Andere Zeiten hinzufügen' }).click()
    const row = sheet.locator('[data-row]').last()
    await row.getByLabel('Grund').fill('Betriebsurlaub – die Küche bleibt bis zum 17. November geschlossen, ab dem 18. November sind wir mit der neuen Herbstkarte, dem Mittagstisch und den Abenden auf der Terrasse wieder für euch da.')
    const remove = row.getByRole('button', { name: /entfernen$/ })
    await expect(remove).toBeVisible()
    const [sheetBox, removeBox] = await Promise.all([sheet.boundingBox(), remove.boundingBox()])
    expect(removeBox!.x + removeBox!.width).toBeLessThanOrEqual(sheetBox!.x + sheetBox!.width)
    expect(await row.locator('h3').evaluate((title) => title.scrollWidth > title.clientWidth)).toBe(true)
  })

  // Slice 5, judged by 3. Wrong behaviour caught: a plan can only be cancelled in Changes or in the entry, so Today shows
  // "Als Nächstes" without a way to stop it; or "Plan aufheben" puts the notice online instead of keeping it a draft.
  test('31. a plan is cancelled from Today in two steps: open Today, "Plan aufheben"; it stays a draft', async ({ page }) => {
    const text = 'Neue Mittagskarte ab Montag'
    await openQuick(page)
    await todayTask(page, 'Hinweis hinzufügen').click()
    const sheet = page.getByRole('dialog')
    await sheet.getByLabel('Text').fill(text)
    await sheet.getByRole('button', { name: 'Später veröffentlichen', exact: true }).click()
    await sheet.getByLabel('Datum und Uhrzeit', { exact: true }).fill(`${addDays(today(), 2)}T12:00`)
    await sheet.getByRole('button', { name: 'Planen', exact: true }).click()
    await expect(sheet).toHaveCount(0)

    // Step 1: Today. Step 2: "Plan aufheben" in the plan's row of "Als Nächstes".
    await openQuick(page)
    const next = page.getByRole('region', { name: 'Als Nächstes', exact: true })
    const row = next.locator('li[data-planned]').filter({ hasText: text })
    await expect(row).toContainText('geht online')
    await row.getByRole('button', { name: 'Plan aufheben', exact: true }).click()
    await expect(row).toHaveCount(0)
    // Still a draft: the drafts line counts it, and the site never showed it.
    await expect(page.locator('[data-test=own-drafts] p')).toHaveText('Noch nicht online: 1 Entwurf')
    await page.goto(SITE)
    await expect(page.getByText(text, { exact: true })).toHaveCount(0)
  })
})

test.describe('Unterwegs (break-it 9)', () => {
  test.use(asOwner)

  test('14. the back button with typed input in a sheet asks first and keeps the input', async ({ page }) => {
    // Arrive by a click inside the app (not a fresh load), so Back is an in-app navigation.
    await page.goto('/s/restaurant/changes', { waitUntil: 'networkidle' })
    // The views are in the rail (wide) or the tab bar (phone); only one of them is visible.
    await page.getByRole('navigation', { name: 'Ansichten' }).getByRole('link', { name: 'Heute' }).click()
    await todayTask(page, 'Hinweis hinzufügen').click()
    await page.getByRole('dialog').getByLabel('Text').fill('Küche ab 18 Uhr')
    const asked = page.waitForEvent('dialog').then(async (d) => { await d.dismiss(); return d.message() })
    // The guard cancels the navigation, so goBack never settles on a load: do not wait for it.
    void page.goBack().catch(() => undefined)
    expect(await asked).toContain('noch nicht gespeichert')
    await expect(page.getByRole('dialog').getByLabel('Text')).toHaveValue('Küche ab 18 Uhr')
  })

  // Wrong behaviour caught: a lost network left "Speichert …" for up to a minute (Convex notices only when its socket
  // closes, and setOffline keeps it open) with no word that the input is kept.
  test('15. without network the sheet says the save waits and the input is kept; closing it says the save goes on', async ({ page, context }) => {
    await openQuick(page)
    await todayTask(page, 'Hinweis hinzufügen').click()
    const sheet = page.getByRole('dialog')
    await sheet.getByLabel('Text').fill('Offline gespeichert')
    await context.setOffline(true)
    await sheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(sheet.getByRole('button', { name: 'Wartet auf Verbindung …' })).toBeVisible()
    await expect(sheet.getByRole('status').filter({ hasText: 'Lass diese Seite offen' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Abbrechen' }).click()
    await expect(page.getByText('Speichern läuft weiter.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Verwerfen' })).toHaveCount(0)
    await context.setOffline(false)
    await expect(notice(page, 'Offline gespeichert')).toHaveCount(1, { timeout: 30_000 })
  })

  test('16. a negative price is named as such and blocks saving', async ({ page }) => {
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    await page.getByLabel('Preis', { exact: true }).fill('-1')
    await expect(page.getByText('Ein Preis kann nicht negativ sein.')).toBeVisible()
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(page.getByText('„Preis“ fehlt.')).toHaveCount(0)
  })

  // Wrong behaviour caught: on a phone the buttons squeeze a removed entry's title to a few letters, so nobody can tell
  // which entry "Jetzt löschen" deletes for good.
  test('25. on a phone a removed entry keeps its title on the full width, with the buttons below', async ({ page }) => {
    test.skip(page.viewportSize()!.width >= 640, 'The row stays on one line from 640 px.')
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    // The entry's own "Mehr", not the tab bar's "Mehr" at the bottom of a phone.
    await page.getByRole('main').getByRole('button', { name: 'Mehr', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Eintrag entfernen' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Entfernen' }).click()
    await expect(page.locator('[data-sonner-toast]')).toContainText('„Wiener Schnitzel vom Kalb“ liegt jetzt im Papierkorb. In etwa einer Minute nicht mehr auf der Website.')

    await page.goto('/s/restaurant/all?removed', { waitUntil: 'networkidle' })
    const row = page.getByRole('listitem').filter({ hasText: 'Wiener Schnitzel vom Kalb' })
    const title = row.getByText('Wiener Schnitzel vom Kalb', { exact: true })
    await expect(title).toBeVisible()
    const [rowBox, titleBox, buttonBox] = await Promise.all([row.boundingBox(), title.boundingBox(), row.getByRole('button', { name: 'Wiederherstellen' }).boundingBox()])
    // The title gets the row's width (less its padding), and the buttons start below the title and the date line.
    expect(titleBox!.width).toBeGreaterThan(rowBox!.width - 40)
    expect(buttonBox!.y).toBeGreaterThan(titleBox!.y + titleBox!.height)
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  })

  test('23. after a reload the typed name comes back with "Wiederherstellen"', async ({ page }) => {
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Schnitzel mit Preiselbeeren')
    // The local copy is written after a short pause in typing.
    await page.waitForTimeout(1000)
    // The browser's own leave question: leaving there keeps the local copy.
    page.once('dialog', (d) => d.accept())
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Wiener Schnitzel vom Kalb')
    await page.getByRole('button', { name: 'Wiederherstellen', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Schnitzel mit Preiselbeeren')
  })
})

test.describe('Übersetzen (Phase 11)', () => {
  test.use(asOwner)

  test('17. a changed German dish asks to check its English translation, and "Englisch stimmt noch" confirms it', async ({ page }) => {
    // The week before last (newest first): its Monday has an English text (contracts/restaurant/data.json).
    await page.goto('/s/restaurant/all/lunch', { waitUntil: 'networkidle' })
    // A row's first link is its title (the action and translation links also name the week).
    await page.locator('main ol > li').nth(1).getByRole('link').first().click()
    const monday = page.locator('li', { has: page.getByRole('heading', { name: 'Montag' }) })
    await monday.getByLabel('Gericht').fill('Kürbiscremesuppe mit Kernöl und Croutons')
    await monday.getByRole('button', { name: 'Ja, stimmt' }).click()
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(page.getByText('Gespeichert, noch nicht online', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Englisch' }).click()
    await expect(monday.getByText('Deutsch geändert seit Übersetzung')).toBeVisible()
    await expect(monday.getByText('Kürbiscremesuppe mit Kernöl und Croutons')).toBeVisible()
    await monday.getByRole('button', { name: 'Englisch stimmt noch' }).click()
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(page.getByText('Gespeichert, noch nicht online', { exact: true })).toBeVisible()
    await expect(monday.getByText('Deutsch geändert seit Übersetzung')).toHaveCount(0)
  })
})

test.describe('Übersetzen in Listen (Astra 11)', () => {
  test.use(asOwner)

  // Wrong behaviour caught (WD-4, F6): a quick task stored German only, so the English site showed the German reason;
  // the English view could also remove or add rows, which belong to the main language.
  test('18. an English reason typed in the "Andere Zeiten an einzelnen Tagen" sheet is saved next to the German one', async ({ page }) => {
    // Its own row on a day to come: the sheet hides past days, so a fixed date in the demo data would end this test.
    const german = 'Winterferien'
    const open = page.getByRole('button', { name: 'Andere Zeiten an einzelnen Tagen', exact: true })
    const sheet = page.locator('dialog[open]')
    const added = sheet.locator('[data-row]').last()
    await openQuick(page)
    await open.click()
    await sheet.getByRole('button', { name: 'Andere Zeiten hinzufügen' }).click()
    await added.getByLabel('von', { exact: true }).fill(addDays(today(), 20))
    await added.getByLabel('Grund').fill(german)
    await sheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(toast(page)).toContainText('Veröffentlicht')

    await openQuick(page)
    await open.click()
    await expect(added.getByLabel('Grund')).toHaveValue(german)
    await sheet.getByRole('button', { name: 'Englisch' }).click()
    await expect(added.getByRole('button', { name: /entfernen$/ })).toHaveCount(0)
    await added.getByLabel('Grund').fill('Winter holidays')
    await sheet.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(toast(page)).toContainText('Veröffentlicht')

    await page.goto('/s/restaurant/all/hours', { waitUntil: 'networkidle' })
    const row = page.getByRole('group', { name: 'Andere Zeiten an einzelnen Tagen' }).locator('[data-row]').last()
    await expect(row.getByLabel('Grund')).toHaveValue(german)
    await page.getByRole('button', { name: 'Englisch' }).click()
    await expect(row.getByLabel('Grund')).toHaveValue('Winter holidays')
  })
})

test.describe('Koch', () => {
  test.use(asCook)

  // Browser test 5 of slice 6: the cook holds no `hours.closedToday`, so Today offers no "Heute geschlossen".
  // Slice 3: Team is for every member; for him it is his role and what it may do.
  test('5. sees only his tasks: no "Heute geschlossen"; Team shows his role', async ({ page }) => {
    await openQuick(page)
    await expect(todayTask(page, 'Preis ändern')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Heute geschlossen' })).toHaveCount(0)
    await openNav(page, 'Team')
    await expect(page.getByRole('heading', { name: 'Deine Rolle: Küche' })).toBeVisible()
  })

  // Wrong behaviour caught (I1): "Meine Eingaben behalten" saved at once, or closed the sheet with his price unsaved.
  test('4. changes a price found by search; a parallel change by the Wirtin shows as a conflict, and his kept input waits for his press', async ({ page, browser }) => {
    await openQuick(page)
    await todayTask(page, 'Preis ändern').click()
    await page.getByRole('searchbox').fill('schnitz')
    await page.getByRole('button', { name: 'Wiener Schnitzel vom Kalb' }).click()
    const price = page.getByRole('dialog').getByRole('textbox', { name: 'Preis', exact: true })
    await expect(price).toHaveValue('21,90')
    // Typed key by key, as on a phone: a comma must not wipe the field (walkthrough Koch).
    await price.fill('')
    await price.pressSequentially('22,50')
    await expect(price).toHaveValue('22,50')

    // Meanwhile the Wirtin changes the same price on her phone.
    const owner = await browser.newPage({ storageState: STATE.owner, viewport: { width: 390, height: 844 } })
    await openQuick(owner)
    await todayTask(owner, 'Preis ändern').click()
    await owner.getByRole('searchbox').fill('schnitz')
    await owner.getByRole('button', { name: 'Wiener Schnitzel vom Kalb' }).click()
    await owner.getByRole('dialog').getByRole('textbox', { name: 'Preis', exact: true }).fill('23')
    await owner.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await expect(toast(owner)).toContainText('Veröffentlicht')
    await owner.close()

    // His typed price stays; publishing now shows both values.
    await expect(price).toHaveValue('22,50')
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    const conflict = page.getByRole('dialog').getByRole('alert')
    // The cook sees the owner as "Ein Mitglied", the way History names her for staff.
    await expect(conflict).toContainText('Ein Mitglied hat inzwischen Preis geändert.')
    await expect(conflict).toContainText('23,00')
    await expect(conflict).toContainText('22,50')
    // An answer to the conflict only puts his input back in the form (I1): the sheet stays open and says so, nothing
    // is saved, and the price online is still the Wirtin's.
    await conflict.getByRole('button', { name: 'Meine Eingaben behalten' }).click()
    const sheet = page.getByRole('dialog')
    const merged = sheet.getByText('Deine Eingaben stehen im Formular. Sie sind noch nicht gespeichert.')
    await expect(merged).toBeVisible()
    await expect(merged).toBeFocused()
    await expect(price).toHaveValue('22,50')
    expect(onlinePrice('Wiener Schnitzel vom Kalb')).toBe(2300)
    // The primary button says what it does, and a press does it.
    const primary = sheet.getByRole('button', { name: 'Veröffentlichen', exact: true })
    await primary.click()
    await expect(toast(page)).toContainText('Veröffentlicht')
    await expect.poll(() => onlinePrice('Wiener Schnitzel vom Kalb')).toBe(2250)
  })
})

test.describe('Gleichzeitig (Astra phase 8)', () => {
  test.use(asOwner)

  test('11. an open form shows what someone else saved meanwhile, in fields not yet touched', async ({ page, browser }) => {
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    const price = page.getByRole('textbox', { name: 'Preis', exact: true })
    await expect(price).toHaveValue('21,90')

    const cook = await browser.newPage({ storageState: STATE.cook, viewport: { width: 390, height: 844 } })
    await openQuick(cook)
    await todayTask(cook, 'Preis ändern').click()
    await cook.getByRole('searchbox').fill('schnitz')
    await cook.getByRole('button', { name: 'Wiener Schnitzel vom Kalb' }).click()
    await cook.getByRole('dialog').getByRole('textbox', { name: 'Preis', exact: true }).fill('24')
    await cook.getByRole('button', { name: 'Speichern' }).click()
    await expect(toast(cook)).toContainText('Gespeichert')
    await cook.close()

    await expect(price).toHaveValue('24,00')
  })

  test('12. "Meine Eingaben speichern" sends only her change and keeps what the other saved', async ({ page, browser }) => {
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    const name = page.getByRole('textbox', { name: 'Name' })
    await name.fill('Wiener Schnitzel vom Kalb, klassisch')
    await confirmAllergens(page)

    // The cook changes the same name and the description at once.
    const cook = await browser.newPage({ storageState: STATE.cook, viewport: { width: 1440, height: 900 } })
    await cook.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await cook.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    await cook.getByRole('textbox', { name: 'Name' }).fill('Kalbsschnitzel')
    await confirmAllergens(cook)
    await cook.getByRole('textbox', { name: 'Beschreibung' }).fill('Mit Petersilienerdäpfeln')
    await cook.getByRole('button', { name: 'Speichern' }).click()
    await expect(toast(cook)).toContainText('Gespeichert')
    await cook.close()

    await page.getByRole('button', { name: 'Speichern' }).click()
    await page.getByRole('button', { name: 'Meine Eingaben speichern' }).click()
    await expect(toast(page)).toContainText('Gespeichert')
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Wiener Schnitzel vom Kalb, klassisch')
    await expect(page.getByRole('textbox', { name: 'Beschreibung' })).toHaveValue('Mit Petersilienerdäpfeln')
  })

  test('21. "Neuen Stand übernehmen" takes the other value only for the conflicting field and keeps her other input', async ({ page, browser }) => {
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Schnitzel der Wirtin')
    await confirmAllergens(page)
    await page.getByRole('textbox', { name: 'Beschreibung' }).fill('Mit Erdäpfelsalat')

    const cook = await browser.newPage({ storageState: STATE.cook, viewport: { width: 1440, height: 900 } })
    await cook.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await cook.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    await cook.getByRole('textbox', { name: 'Name' }).fill('Schnitzel des Kochs')
    await confirmAllergens(cook)
    await cook.getByRole('button', { name: 'Speichern' }).click()
    await expect(toast(cook)).toContainText('Gespeichert')
    await cook.close()

    await page.getByRole('button', { name: 'Speichern' }).click()
    await page.getByRole('button', { name: 'Neuen Stand übernehmen' }).click()
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Schnitzel des Kochs')
    await expect(page.getByRole('textbox', { name: 'Beschreibung' })).toHaveValue('Mit Erdäpfelsalat')
  })

  test('22. someone removes the entry she is editing; her input stays and "Wiederherstellen und speichern" saves it', async ({ page, browser }) => {
    await page.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    const description = page.getByRole('textbox', { name: 'Beschreibung' })
    await description.fill('Mit Erdäpfelsalat')

    const other = await browser.newPage({ storageState: STATE.owner, viewport: { width: 1440, height: 900 } })
    await other.goto('/s/restaurant/all/menu', { waitUntil: 'networkidle' })
    await other.getByRole('link', { name: 'Wiener Schnitzel vom Kalb', exact: true }).click()
    await other.getByRole('button', { name: 'Mehr' }).click()
    await other.getByRole('menuitem', { name: 'Eintrag entfernen' }).click()
    await other.getByRole('dialog').getByRole('button', { name: 'Entfernen' }).click()
    await expect(other.locator('[data-sonner-toast]')).toContainText('im Papierkorb')
    await other.close()

    await expect(page.getByRole('alert').filter({ hasText: 'Jemand hat diesen Eintrag entfernt.' })).toContainText('Jemand hat diesen Eintrag entfernt. Deine Änderungen sind noch da.')
    await expect(description).toHaveValue('Mit Erdäpfelsalat')
    await page.getByRole('button', { name: 'Wiederherstellen und speichern' }).click()
    await expect(toast(page)).toContainText('Gespeichert')
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByRole('textbox', { name: 'Beschreibung' })).toHaveValue('Mit Erdäpfelsalat')
  })

  test('24. both add a row to the same list; the conflict names both rows and "Beides behalten" saves both', async ({ page, browser }) => {
    const exceptions = (p: Page) => p.getByRole('group', { name: 'Andere Zeiten an einzelnen Tagen' })
    const addException = async (p: Page, reason: string, from: string) => {
      await exceptions(p).getByRole('button', { name: 'Andere Zeiten hinzufügen' }).click()
      const row = exceptions(p).locator('[data-row]').last()
      await row.getByLabel('von', { exact: true }).fill(from)
      await row.getByLabel('Grund').fill(reason)
    }
    await page.goto('/s/restaurant/all/hours', { waitUntil: 'networkidle' })
    await addException(page, 'Kaspressknödel-Fest', addDays(today(), 30))

    const other = await browser.newPage({ storageState: STATE.owner, viewport: { width: 1440, height: 900 } })
    await other.goto('/s/restaurant/all/hours', { waitUntil: 'networkidle' })
    await addException(other, 'Frittatensuppen-Tag', addDays(today(), 40))
    await other.getByRole('button', { name: 'Speichern', exact: true }).click()
    await expect(toast(other)).toContainText('Gespeichert')
    await other.close()

    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    const panel = page.getByRole('alert').filter({ hasText: /inzwischen/i })
    await expect(panel).toContainText('Du hast „Kaspressknödel-Fest“ hinzugefügt')
    await expect(panel).toContainText('„Frittatensuppen-Tag“ hinzugefügt')
    await page.getByRole('button', { name: 'Beides behalten' }).click()
    await expect(toast(page)).toContainText('Gespeichert')
    await page.reload({ waitUntil: 'networkidle' })
    const reasons = exceptions(page).getByLabel('Grund')
    await expect(reasons.nth(-2)).toHaveValue('Frittatensuppen-Tag')
    await expect(reasons.last()).toHaveValue('Kaspressknödel-Fest')
  })
})

test.describe('Anmelden und Einladung', () => {
  // Better Auth limits code mails per minute; sign-in looks the same at both widths, so it runs once.
  test.skip(({ viewport }) => (viewport?.width ?? 0) > 500, 'sign-in runs at phone width only')

  // Every Studio page is protected by default (convex.auth.routes 'protected'); /login and the invite page opt out.
  // The invite page is public (3f7a05a4): it explains the invite before sign-in; an unknown one says so, signed out too.
  test('an anonymous visitor of a Studio page is sent to the sign-in, with the way back', async ({ page }) => {
    for (const path of ['/', '/s/restaurant/team']) {
      await page.goto(path, { waitUntil: 'networkidle' })
      await expect(page).toHaveURL((url) => url.pathname === '/login' && url.searchParams.get('redirect') === path)
    }
    await page.goto('/invite/any-token', { waitUntil: 'networkidle' })
    await expect(page).toHaveURL((url) => url.pathname === '/invite/any-token')
    await expect(page.getByText('Diese Einladung ist abgelaufen oder schon benutzt. Bitte frag nach einer neuen.')).toBeVisible()
  })

  test('8. a wrong code is refused with a clear message', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'networkidle' })
    await page.getByLabel('E-Mail-Adresse').fill('wirtin@example.test')
    await page.getByRole('button', { name: 'Code senden' }).click()
    await page.getByLabel('Code').waitFor()
    const real = codeFor('wirtin@example.test')
    await page.getByLabel('Code').fill(real === '00000000' ? '11111111' : '00000000')
    await page.getByRole('button', { name: 'Anmelden' }).click()
    await expect(page.getByText('Der Code stimmt nicht oder ist abgelaufen.')).toBeVisible()
  })

  // Wrong behaviour caught: an invited person gets no tasks or the wrong ones (the role is lost on the way, or the
  // invite page names another role); (slice 3) the mail or the page does not say what waits for a yes, the name typed on
  // the invitation page is lost (L2), or the person's Team page does not say who gives the yes.
  test('9. a new staff member reads what the role may do, accepts the invite and lands on their tasks', async ({ page, browser }, info) => {
    const email = `neu-${info.project.name}-${Date.now()}@example.test`
    const newName = `Neue Kraft ${info.project.name}`
    const owner = await browser.newPage({ storageState: STATE.owner })
    // The owner has a name, so the new person's Team page names who gives the yes. The seed gives nobody a name.
    const ownerName = async (name: string) => {
      await owner.goto('/account', { waitUntil: 'networkidle' })
      // "Speichern" shows only for a changed name.
      if ((await owner.getByLabel('Dein Name').inputValue()) === name) return
      await owner.getByLabel('Dein Name').fill(name)
      await owner.getByRole('button', { name: 'Speichern', exact: true }).click()
      await expect(owner.locator('[data-sonner-toast]').filter({ hasText: 'Name gespeichert.' })).toBeVisible()
    }
    await ownerName('Wirtin Linde')
    try {
      await owner.goto('/s/restaurant/team', { waitUntil: 'networkidle' })
      await owner.getByRole('button', { name: 'Einladen' }).click()
      await owner.getByLabel('E-Mail-Adresse').fill(email)
      // The form is the address and one role (slice 2); with several roles it starts with none (slice 3), so the spec names it.
      await owner.getByLabel('Rolle', { exact: true }).selectOption({ label: 'Küche' })
      await owner.getByRole('button', { name: 'Einladung senden' }).click()
      await expect(owner.getByText(email).first()).toBeVisible()

      const { execFileSync } = await import('node:child_process')
      const mails = execFileSync('npx', ['convex', 'data', 'outbox', '--limit', '30', '--order', 'desc', '--format', 'jsonLines'], { cwd: serverDir, encoding: 'utf8' })
      const mail = mails.trim().split('\n').map((l) => JSON.parse(l) as { to: string; text: string }).find((m) => m.to === email)!.text
      const link = mail.match(/(http\S+\/invite\/\S+)/)![1]!
      // The mail names the role, then what it does alone and what waits for an owner's yes.
      expect(mail).toContain('dieser Website.\n\nDeine Rolle: Küche.\n\nDas darfst du allein\n- Speisekarte: Gericht bearbeiten, Preis ändern, Gericht hinzufügen, Gericht entfernen\n\nDas darfst du mit dem Ja eines Inhabers\n- Mittagsmenü: Mittagsmenü dieser Woche, Nächste Woche eintragen\n\n')

      // Signed out, the link shows the invite and starts the sign-in with the invited address, then comes back (3f7a05a4).
      await page.goto(link, { waitUntil: 'networkidle' })
      await expect(page.getByText('Gasthaus zur Linde lädt dich ein. Deine Rolle: Küche.')).toBeVisible()
      const summary = page.locator('[data-test="role-summary"]')
      await expect(summary.locator('p')).toHaveText(['Das darfst du allein', 'Das darfst du mit dem Ja eines Inhabers'])
      await expect(summary.locator('li')).toHaveText(['Speisekarte: Gericht bearbeiten, Preis ändern, Gericht hinzufügen, Gericht entfernen', 'Mittagsmenü: Mittagsmenü dieser Woche, Nächste Woche eintragen'])
      const invitePath = new URL(link).pathname
      await page.getByRole('button', { name: 'Anmelden' }).click()
      await expect(page).toHaveURL((url) => url.pathname === '/login' && url.searchParams.get('redirect') === invitePath)
      await expect(page.getByLabel('E-Mail-Adresse')).toHaveValue(email)
      await page.getByRole('button', { name: 'Code senden' }).click()
      await page.getByLabel('Code').waitFor()
      await page.getByLabel('Code').fill(codeFor(email))
      await page.getByRole('button', { name: 'Anmelden' }).click()
      await page.waitForURL((url) => url.pathname === invitePath)
      await page.getByLabel('Dein Name').fill(newName)
      await page.getByRole('button', { name: 'Einladung annehmen' }).click()
      await page.waitForURL(/\/s\/restaurant$/)
      // The kitchen's tasks and only those: the price and the lunch week, no "Heute geschlossen" (hours).
      await expect(todayTask(page, 'Preis ändern')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Heute geschlossen' })).toHaveCount(0)
      // The lunch week waits for a yes: the press sends it to the owners instead of putting it online.
      await todayTask(page, 'Mittagsmenü dieser Woche').click()
      const sheet = page.getByRole('dialog')
      const tuesday = sheet.locator('li', { has: page.getByRole('heading', { name: 'Dienstag' }) })
      await tuesday.getByLabel('Gericht').fill('Rindsgulasch mit Semmelknödel')
      await tuesday.getByRole('button', { name: 'Ja, stimmt' }).click()
      await sheet.getByRole('button', { name: 'Für diese Woche zur Prüfung senden', exact: true }).click()
      await expect(page.locator('[data-sonner-toast]')).toContainText(/Die Woche vom .+ ist gesendet und wartet auf ein Ja\./)
      // The sheet stays open and says the week waits; it closes on "Schließen".
      await sheet.getByRole('button', { name: 'Schließen', exact: true }).click()
      await expect(sheet).toHaveCount(0)
      // Team is in the navigation for every member: the role, and who gives the yes.
      await openNav(page, 'Team')
      await expect(page.getByRole('heading', { name: 'Deine Rolle: Küche' })).toBeVisible()
      await expect(page.getByText('Ein Ja kommt von: Wirtin Linde', { exact: true })).toBeVisible()

      // The owner's Team row names the person by the name typed on the invitation page, not by the address.
      await owner.goto('/s/restaurant/team', { waitUntil: 'networkidle' })
      await expect(owner.getByRole('button', { name: new RegExp(`^${newName}`) })).toBeVisible()
    } finally {
      await ownerName('')
      await owner.close()
    }
  })
})

// Slice 3: an owner decides in a person's panel on Team whether that person's AI key waits for a yes.
test.describe('Team und KI', () => {
  test.use(asOwner)

  // Wrong behaviour caught: the switch goes off without asking, the question does not say whose rights the key then
  // has, or the focus is lost on the way (L4).
  test('30. the owner lets the cook\'s AI key act without a yes; the question names the cook', async ({ page, browser }, info) => {
    const label = `Testassistent ${info.project.name} ${Date.now()}`
    const cook = await browser.newPage({ storageState: STATE.cook })
    await cook.goto('/s/restaurant/ai', { waitUntil: 'networkidle' })
    await cook.getByLabel('Für welchen Assistenten?').fill(label)
    await cook.getByRole('button', { name: 'Schlüssel erstellen' }).click()
    await expect(cook.getByText(label).first()).toBeVisible()
    await cook.close()

    await page.goto('/s/restaurant/team', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /^koch@example\.test/ }).click()
    const panel = page.getByRole('dialog')
    await expect(panel.getByRole('heading', { name: 'KI-Assistenten von koch@example.test' })).toBeVisible()
    const row = panel.getByRole('listitem').filter({ hasText: label })
    const control = row.getByRole('switch', { name: 'Änderungen warten auf ein Ja' })
    await control.click()
    await expect(row.getByText(`Dann darf „${label}“, was koch@example.test darf. Was koch@example.test nur mit Ja darf, wartet weiter.`)).toBeVisible()
    await expect(control).toHaveAttribute('aria-checked', 'true')
    await expect(row.getByRole('button', { name: 'Abbrechen' })).toBeFocused()
    await row.getByRole('button', { name: 'Ohne Ja erlauben' }).click()
    await expect(control).toHaveAttribute('aria-checked', 'false')
    await expect(control).toBeFocused()

    // The key goes, so the cook's keys do not pile up over runs: "Widerrufen", then "Widerrufen" in the question.
    await row.getByRole('button', { name: 'Widerrufen' }).click()
    await row.getByRole('button', { name: 'Widerrufen' }).click()
    await expect(panel.getByText(label)).toHaveCount(0)
  })
})
