// The RSS handler of the site config's `feeds` (runtime/server/feed.ts), through the handler a feed address answers
// with. The entries come from a stubbed `getGinkoItems`; a platform text arrives as a reference, loaded by serverFetch.
import { expect, test, vi } from 'vitest'
import type { GinkoPublicConfig } from '../src/nuxt/runtime/shared.ts'

const config = { name: 'Example', url: 'https://example.org/', locales: ['en', 'de'], mainLocale: 'en', languages: { en: 'en-GB', de: 'de-AT' }, seo: {} } as unknown as GinkoPublicConfig
const tree = (summary: string) => ({ nodes: [['p', {}, summary], ['p', {}, 'More text.']], summary: [['p', {}, summary]] })

vi.mock('nuxt/server', () => ({
  createError: (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input),
  defineEventHandler: (handler: unknown) => handler,
  getRequestURL: (event: { path: string }) => new URL(event.path, 'https://example.org'),
  serverFetch: async (_event: unknown, ref: string) => new Response(JSON.stringify(ref === '/md/v2' ? tree('Faster   builds.') : { nodes: [] })),
  useRuntimeConfig: () => ({ public: { ginko: config } }),
}))
vi.mock('#ginko/feeds', () => ({ default: {
  '/news/rss.xml': { brick: 'posts', locale: 'en', title: 'title', date: 'date', description: 'description', authors: 'authors' },
  '/de/aktuelles/rss.xml': { brick: 'posts', locale: 'de', title: 'title', date: 'date', description: 'description', authors: 'authors' },
  '/changelog/rss.xml': { brick: 'changelog', locale: 'en', title: 'version', date: 'date', description: 'body' },
} }))
vi.mock('#ginko/schema', () => ({ default: { bricks: {
  posts: { kind: 'collection', label: { en: 'News', de: 'Aktuelles' }, listing: { title: 'title' }, fields: { title: { type: 'text' }, authors: { type: 'ref', to: 'people', multiple: true } } },
  people: { kind: 'collection', label: { en: 'People' }, listing: { title: 'name' }, fields: { name: { type: 'text' } } },
  changelog: { kind: 'collection', label: { en: 'Changelog' }, listing: { title: 'version' }, fields: {} },
} } }))
const items: Record<string, unknown[]> = {
  'posts:en': [
    { id: 'posts/hello', url: '/news/hello', data: { title: 'Hello', date: '2026-11-02', description: 'A first\npost.', authors: ['people/ada', 'people/gone'] } },
    { id: 'posts/note', data: { title: 'A note', date: '2026-11-01' } },
  ],
  'posts:de': [{ id: 'posts/hello', url: '/de/aktuelles/hallo', data: { title: 'Hallo', date: '2026-11-02', authors: ['people/ada'] } }],
  'people:en': [{ id: 'people/ada', data: { name: 'Ada' } }],
  'people:de': [{ id: 'people/ada', data: { name: 'Ada' } }],
  'changelog:en': [
    { id: 'changelog/v2-0-0', data: { version: '2.0.0', date: '2026-10-20', body: { ref: '/md/v2' } } },
    { id: 'changelog/v1-0-0', data: { version: '1.0.0', date: '2026-01-05', body: tree('First release.') } },
  ],
}
vi.mock('../src/nuxt/runtime/server/items.ts', () => ({ getGinkoItems: async (_event: unknown, brick: string, locale: string) => items[`${brick}:${locale}`] ?? [] }))

const { default: handler } = await import('../src/nuxt/runtime/server/feed.ts')
const get = async (path: string) => {
  const event = { path, res: { headers: new Headers() } }
  const xml = await (handler as unknown as (event: unknown) => Promise<string>)(event)
  return { xml, type: event.res.headers.get('content-type') }
}

// Wrong behaviour caught: a feed item without a link (an entry with no page), an author shown by id, a description
// that is not the post's text, or a channel without the brick's name in that language.
test('a posts feed: own page or the folder with the entry name, the text as description, authors by name', async () => {
  const { xml, type } = await get('/news/rss.xml')
  expect(type).toBe('application/rss+xml; charset=utf-8')
  expect(xml).toContain('<title>Example: News</title>')
  expect(xml).toContain('<link>https://example.org/news</link>')
  expect(xml).toContain('<description>Example: News</description>')
  expect(xml).toContain('<language>en-GB</language>')
  expect(xml).toContain('<link>https://example.org/news/hello</link>')
  expect(xml).toContain('<description>A first post.</description>')
  expect(xml).toContain('<dc:creator>Ada</dc:creator>')
  expect(xml).not.toContain('people/gone')
  expect(xml).toContain('<link>https://example.org/news#note</link>')
  const de = await get('/de/aktuelles/rss.xml')
  expect(de.xml).toContain('<title>Example: Aktuelles</title>')
  expect(de.xml).toContain('<link>https://example.org/de/aktuelles/hallo</link>')
  expect(de.xml).toContain('<language>de-AT</language>')
})

// Wrong behaviour caught: the changelog item titled with something other than its version, its whole text instead of
// the summary, a platform text (a reference) left out, `seo.description` ignored for the channel, or that one text
// (it is in the main language) as the description of a feed in another language.
test('a changelog feed: the version as title, the summary of tree and reference, seo.description for the channel', async () => {
  config.seo = { description: 'What changed.' }
  const { xml } = await get('/changelog/rss.xml')
  expect(xml).toContain('<description>What changed.</description>')
  expect((await get('/de/aktuelles/rss.xml')).xml).toContain('<description>Example: Aktuelles</description>')
  expect(xml).toContain('<title>2.0.0</title>')
  expect(xml).toContain('<link>https://example.org/changelog#v2-0-0</link>')
  expect(xml).toContain('<description>Faster builds.</description>')
  expect(xml).toContain('<description>First release.</description>')
  expect(xml).not.toContain('More text.')
  config.seo = {}
})

test('an address that is no feed answers 404', async () => {
  await expect(get('/other/rss.xml')).rejects.toMatchObject({ statusCode: 404 })
})
