// The changelog feature on the built template (gate 3): every release of content/changelog/ is on the changelog page,
// newest first, each language has a feed with the same releases in the same order, and a "latest changes" section on
// the home page starts with the newest release.
import { expect, open, site, test } from '../../../../scripts/templates/e2e/helpers.ts'

/** The anchors of the online main-language releases of each template's samples, newest first: each release's entry
 *  name (its file name, `v4-6-0.md` → `v4-6-0`), never a value made from its version. */
const RELEASES: Partial<Record<string, string[]>> = {
  saas: ['v4-6-0', 'v4-5-0', 'v4-4-1', 'v4-4-0', 'v4-3-0'],
}
const releases = RELEASES[site.name] ?? []

/** The changelog page of the main language: the first link of the header that leads to a page with releases. */
async function changelogPage(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/')
  for (const href of await page.locator('header nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) {
    await open(page, href)
    if (await page.locator('main [data-release]').count()) return href
  }
  throw new Error('no page in the header lists the releases')
}

test('the changelog lists every release, newest first, and each language has a feed with the same releases', async ({ page, request }) => {
  test.skip(!releases.length, 'no releases in the samples')
  const href = await changelogPage(page)
  // Wrong behaviour caught: a release missing, the list in file order instead of newest first, or a release anchored by
  // its version instead of its entry's name.
  expect(await page.locator('main [data-release]').evaluateAll((items) => items.map((item) => item.id)), 'releases on the page').toEqual(releases)
  // A one-language site has no language links: it checks its own feed.
  const alts = await page.locator('header a[hreflang]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!))
  for (const alt of alts.length ? alts : [href]) {
    await open(page, alt)
    const ids = await page.locator('main [data-release]').evaluateAll((items) => items.map((item) => item.id))
    const feedPath = await page.locator('link[type="application/rss+xml"]').getAttribute('href')
    const response = await request.get(feedPath!)
    expect(response.status(), `${feedPath}`).toBe(200)
    expect(response.headers()['content-type']).toContain('application/rss+xml')
    const xml = await response.text()
    // Wrong behaviour caught: a feed of another language, or releases the page does not show.
    const items = [...xml.matchAll(/<guid isPermaLink="true">[^<#]+#([^<]+)<\/guid>/g)].map((m) => m[1])
    expect(items, `${feedPath} items`).toEqual(ids)
  }
})

test('the home page shows the newest release first', async ({ page }) => {
  test.skip(!releases.length, 'no releases in the samples')
  const changelog = await changelogPage(page)
  await open(page, '/')
  const links = page.locator(`main a[href^="${changelog}#"]`)
  test.skip(!(await links.count()), 'the home page has no latest changes')
  // Wrong behaviour caught: the oldest release (file order) shown as the latest change.
  await expect(links.first()).toHaveAttribute('href', `${changelog}#${releases[0]}`)
})
