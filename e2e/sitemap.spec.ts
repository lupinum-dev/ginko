// The sitemap of the restaurant site against the platform contract (SPEC 8 "Sitemap").
// The expected URL count comes from contracts/restaurant, its dates moved to today as the fake platform moves them
// (e2e/corpus.mjs), with the core's own visibility rule: 14 static pages + 3 event URLs, martinigans is German only.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { shownOn, todayIn, type Bundle, type Schema } from '../packages/ginko/src/internal.ts'
import { corpusShift, shiftDates } from './corpus.mjs'

const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../contracts/restaurant/${file}`, import.meta.url), 'utf8')) as T
const schema = read<Schema>('schema.json')
const today = todayIn(schema.timeZone)
const expectedUrls = schema.locales.reduce((n, locale) => {
  const bundle = shiftDates(read<Bundle>(`bundle.format3.${locale}.json`), corpusShift()) as Bundle
  const pages = Object.values(schema.pages).filter((paths) => paths[locale]).length
  const items = Object.entries(bundle.bricks).flatMap(([key, brick]) =>
    brick.kind === 'collection' ? brick.items.filter((i) => i.urls?.[locale] && shownOn(schema.bricks[key]!, i.data, today)) : [])
  return n + pages + items.length
}, 0)

const platform = 'http://localhost:3999'
const site = 'https://ginko-demo-restaurant.vercel.app'
test.afterEach(async ({ request }) => { await request.get(`${platform}/__control?mode=ok`) })

test('lists the static pages and the visible entries, with alternates', async ({ request }) => {
  const response = await request.get('/sitemap.xml')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toBe('application/xml; charset=utf-8')
  expect(response.headers()['x-ginko-rev']).toMatch(/^\d+\.\d+$/)
  const xml = await response.text()
  expect(xml.match(/<url>/g)).toHaveLength(expectedUrls)
  expect(xml).not.toContain('sommerfest')
  // weinabend (eight days after the corpus day) is translated: its alternates link both locales.
  expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="de-AT" href="${site}/veranstaltungen/weinabend-ebner"/>`)
  expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="en-GB" href="${site}/en/events/wine-evening-ebner"/>`)
  // martinigans (34 days after it) is German only: listed in German, no English URL.
  expect(xml).toContain(`<loc>${site}/veranstaltungen/martini-gansl</loc>`)
  expect(xml).not.toContain('/en/events/martini-gansl')
})

test('a platform failure is a 503, never an empty sitemap', async ({ request }) => {
  await request.get(`${platform}/__control?mode=503`)
  const response = await request.get('/sitemap.xml')
  expect(response.status()).toBe(503)
})
