// The site preview (SPEC 8 "Vorschau"): the platform frames /__ginko/preview and sends a bundle by message.
import { readFileSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

const platform = 'http://localhost:3999'
const preview = (path: string, session: string) => `/__ginko/preview?path=${encodeURIComponent(path)}&locale=de&session=${session}`
const framed = (path: string, session: string, follow = false) => `${platform}/__parent?src=${encodeURIComponent(`http://localhost:3201${preview(path, session)}`)}${follow ? '&follow=1' : ''}`
const recorded = async (request: APIRequestContext, url: string) => (await (await request.get(`${platform}${url}`)).json()) as unknown[]
/** The frame's messages of one type, as the parent page recorded them. */
const sent = (request: APIRequestContext, type: string) => recorded(request, `/__control/messages?type=${type}`) as Promise<Record<string, unknown>[]>

// The preview shell speaks the owner's language (the browser's); these owners read German.
test.use({ locale: 'de-AT' })

test.beforeEach(async ({ request }) => { await request.get(`${platform}/__control?mode=ok`) })

test('shows the bundle the platform sends, and fetches none', async ({ page, request }) => {
  await page.goto(framed('/', 's-show'))
  await expect(page.frameLocator('#preview').locator('[data-test=notice]').first()).toHaveText('VORSCHAU')
  expect(await recorded(request, '/__control/requests')).toEqual([])
})

test('ignores a message that does not come from the platform', async ({ page }) => {
  await page.goto(preview('/', 's-foreign'))
  const bundle = JSON.parse(readFileSync(new URL('../contracts/restaurant/bundle.format4.de.json', import.meta.url), 'utf8'))
  // Posted from the page itself: the origin is the site, not the platform.
  await page.evaluate((data) => window.postMessage(data, '*'), { type: 'ginko:preview', session: 's-foreign', site: 'restaurant', locale: 'de', bundle })
  await expect(page.getByText('Vorschau lädt nicht')).toBeVisible({ timeout: 10_000 })
})

test.describe('an unsafe or unknown path shows the error text', () => {
  for (const path of ['//evil.com', '/../x', '/veranstaltungen/%2e%2e', '/veranstaltungen/%5c', '/veranstaltungen/%2f%2fevil.test']) {
    test(path, async ({ page }) => {
      await page.goto(preview(path, 's-path'))
      await expect(page.getByText('Diese Seite gibt es nicht.')).toBeVisible()
      await expect(page).toHaveURL(/\/__ginko\/preview\?/)
    })
  }
})

test('a link in the preview does not navigate and reports to the platform', async ({ page, request }) => {
  await page.goto(framed('/', 's-link'))
  const frame = page.frameLocator('#preview')
  await expect(frame.locator('[data-test=notice]').first()).toHaveText('VORSCHAU')
  await frame.locator('main').evaluate((main) => main.insertAdjacentHTML('beforeend', '<a href="/x" data-test="link">Link</a>'))
  await frame.locator('[data-test=link]').click()
  await expect.poll(() => recorded(request, '/__control/messages')).toEqual([{ type: 'ginko:navigate', session: 's-link', path: '/x' }])
  await expect(frame.locator('[data-test=link]')).toBeVisible()
})

test('a middle click on a link in the preview does not navigate and reports to the platform', async ({ page, request }) => {
  await page.goto(framed('/', 's-aux'))
  const frame = page.frameLocator('#preview')
  await expect(frame.locator('[data-test=notice]').first()).toHaveText('VORSCHAU')
  await frame.locator('main').evaluate((main) => main.insertAdjacentHTML('beforeend', '<a href="/x" data-test="link">Link</a>'))
  const cancelled = await frame.locator('[data-test=link]').evaluate((link) => !link.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true })))
  expect(cancelled).toBe(true)
  await expect.poll(() => recorded(request, '/__control/messages')).toEqual([{ type: 'ginko:navigate', session: 's-aux', path: '/x' }])
  await expect(frame.locator('[data-test=link]')).toBeVisible()
})

test('the preview is never cached and only the platform may frame it', async ({ request }) => {
  const response = await request.get(preview('/', 's-headers'))
  expect(response.headers()['cache-control']).toBe('no-store')
  expect(response.headers()['content-security-policy']).toBe('frame-ancestors http://localhost:3999')
})

// Wrong behaviour caught: the Studio sends each draft into the same frame, which stays on the saved entry's address.
// A draft with another slug makes the entry miss; a fatal 404 there stuck until a navigation, so typing the slug back
// left the preview on the error page.
test('an entry whose draft slug changes and changes back shows again', async ({ page }) => {
  const path = '/veranstaltungen/weinabend-ebner'
  await page.goto(framed(path, 's-slug'))
  const frame = page.frameLocator('#preview')
  const heading = frame.getByRole('heading', { name: 'Weinabend mit Winzerin Lena Ebner' })
  await expect(heading).toBeVisible()

  // Posts the parent page's German bundle again with the event's draft slug, as the Studio's PreviewPane does.
  const sendDraft = (slug: string) => page.evaluate((s) => {
    // `bundles` is a top-level const of the parent page's script: a global lexical binding, read by indirect eval.
    const bundles = (0, eval)('bundles') as { de: { bricks: { events: { items: { id: string; urls: Record<string, string>; data: Record<string, unknown> }[] } } } }
    const bundle = structuredClone(bundles.de)
    const item = bundle.bricks.events.items.find((i) => i.id === 'events/weinabend-ebner')!
    item.data.slug = s
    item.urls.de = `/veranstaltungen/${s}`
    const frame = document.getElementById('preview') as HTMLIFrameElement
    frame.contentWindow!.postMessage({ type: 'ginko:preview', session: 's-slug', site: 'restaurant', locale: 'de', bundle }, new URL(frame.src).origin)
  }, slug)
  await sendDraft('weinabend-ebne')
  await expect(heading).toHaveCount(0)
  await sendDraft('weinabend-ebner')
  await expect(heading).toBeVisible()
  await expect(frame.getByText('Diese Seite gibt es nicht.')).toHaveCount(0)
})

// Slice 6, "Judged by" 3: the marks of the Studio's website view. The tests lay their own marked elements into the page
// as a site's template would write them (ids of the corpus bundle: menu items, an event, the single "hours", and one that
// is no entry) and assert on those (`[data-test^=m-]`): the restaurant's own `v-ginko` marks on the page (the hours on
// the start page) are outlined beside them.
const MARKED = '<div data-test="m-dish" data-ginko="menu/wiener-schnitzel-vom-kalb"><a href="/speisekarte" data-test="in-mark">Schnitzel</a></div>'
  + '<div data-test="m-hours" data-ginko="hours">Öffnungszeiten</div><div data-test="m-event" data-ginko="events/weinabend-ebner">Weinabend</div>'
  + '<div data-test="m-none" data-ginko="no-such-entry">Nichts</div>'

async function openMarked(page: Page, session: string, follow = false) {
  await page.goto(framed('/', session, follow))
  const frame = page.frameLocator('#preview')
  await expect(frame.locator('[data-test=notice]').first()).toHaveText('VORSCHAU')
  await frame.locator('main').evaluate((main, html) => main.insertAdjacentHTML('afterbegin', html), MARKED)
  return frame
}
const marks = (page: Page, payload: { on: boolean; bricks: string[]; selected?: string }) => page.evaluate((p) => (window as unknown as { marks: (p: unknown) => void }).marks(p), payload)

// Wrong behaviour caught: a mark is drawn for a brick the person has no task on, or for an id that is no entry; the
// marks stay after "off"; the Studio cannot tell that this site package draws marks, or how many it drew.
test('marks are outlined only for the bricks sent, and go with "off"', async ({ page, request }) => {
  const frame = await openMarked(page, 's-marks')
  expect((await sent(request, 'ginko:ready'))[0]).toMatchObject({ session: 's-marks', can: ['marks'] })
  await marks(page, { on: true, bricks: ['menu', 'hours'], selected: 'hours' })
  await expect(frame.locator('[data-test^=m-][data-ginko-on]')).toHaveCount(2)
  await expect(frame.locator('[data-test=m-dish]')).toHaveAttribute('tabindex', '0')
  await expect(frame.locator('[data-test=m-hours]')).toHaveAttribute('data-ginko-sel', '')
  await expect(frame.locator('[data-test=m-event]')).not.toHaveAttribute('data-ginko-on')
  await expect(frame.locator('[data-test=m-none]')).not.toHaveAttribute('data-ginko-on')
  // `ginko:at` counts every outline on the page, the page's own marks with the laid-in ones.
  const drawn = await frame.locator('[data-ginko-on]').count()
  expect(drawn).toBeGreaterThan(2)
  await expect.poll(async () => (await sent(request, 'ginko:at')).at(-1)).toMatchObject({ session: 's-marks', path: '/', marks: drawn })
  // A mark the page adds later (a list that grows) is outlined too.
  await frame.locator('main').evaluate((main) => main.insertAdjacentHTML('beforeend', '<p data-test="m-late" data-ginko="menu/kuerbisrisotto">Risotto</p>'))
  await expect(frame.locator('[data-test=m-late]')).toHaveAttribute('data-ginko-on', '')
  await marks(page, { on: false, bricks: [] })
  await expect(frame.locator('[data-ginko-on], [data-ginko-sel], [data-test^=m-][tabindex]')).toHaveCount(0)
})

// Wrong behaviour caught: a click on a mark also follows the link inside it, reports nothing, or reports the outer
// element of nested marks; the keyboard cannot reach what the mouse can.
test('a click on a mark reports its id and follows no link; Enter does the same', async ({ page, request }) => {
  const frame = await openMarked(page, 's-click', true)
  await marks(page, { on: true, bricks: ['menu', 'hours'] })
  await frame.locator('[data-test=m-hours]').evaluate((hours) => hours.insertAdjacentHTML('beforeend', '<span data-test="m-inner" data-ginko="menu/gebeizter-saibling">Saibling</span>'))
  await frame.locator('[data-test=in-mark]').click()
  await frame.locator('[data-test=m-inner]').click()
  await frame.locator('[data-test=m-hours]').focus()
  await frame.locator('[data-test=m-hours]').press('Enter')
  await expect.poll(async () => (await sent(request, 'ginko:mark')).map((m) => m.id)).toEqual(['menu/wiener-schnitzel-vom-kalb', 'menu/gebeizter-saibling', 'hours'])
  expect(await sent(request, 'ginko:navigate')).toEqual([])
  await expect(frame.locator('[data-test=m-dish]')).toBeVisible()
})

// Wrong behaviour caught: in the website view a link reloads the frame (the Studio sends the whole bundle again) or
// stays put; the Studio does not learn where the frame is; a link into another language shows a page without its bundle.
test('with follow, a link changes the page without a reload and ginko:at reports it; another language is reported', async ({ page, request }) => {
  const frame = await openMarked(page, 's-follow', true)
  await frame.locator('main').evaluate((main) => {
    ;(window as unknown as { stay: boolean }).stay = true
    main.insertAdjacentHTML('beforeend', '<a href="/en/menu" data-test="to-en">English</a>')
  })
  await frame.locator('[data-test=in-mark]').click()
  await expect(frame.getByRole('heading', { level: 1 })).toHaveText('Speisekarte')
  expect(await frame.locator('body').evaluate(() => (window as unknown as { stay?: boolean }).stay)).toBe(true)
  await expect.poll(async () => (await sent(request, 'ginko:at')).at(-1)).toMatchObject({ session: 's-follow', path: '/speisekarte' })
  // Back: the frame reports it too. The English link stays (the layout's `main` outlives the route).
  await page.frameLocator('#preview').locator('body').evaluate(() => history.back())
  await expect.poll(async () => (await sent(request, 'ginko:at')).at(-1)).toMatchObject({ path: '/' })
  await frame.locator('[data-test=to-en]').click()
  await expect.poll(() => sent(request, 'ginko:navigate')).toEqual([{ type: 'ginko:navigate', session: 's-follow', path: '/en/menu' }])
})

// Wrong behaviour caught: a page script (or another frame) draws marks or fakes the Studio by posting ginko:marks.
test('ginko:marks from another source does nothing', async ({ page }) => {
  const frame = await openMarked(page, 's-forged')
  await frame.locator('body').evaluate(() => window.postMessage({ type: 'ginko:marks', session: 's-forged', site: 'restaurant', on: true, bricks: ['menu', 'hours'] }, '*'))
  await page.waitForTimeout(300)
  await expect(frame.locator('[data-ginko-on]')).toHaveCount(0)
})
