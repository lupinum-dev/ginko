// A renamed page file must not silently break links and the sitemap (module.ts warns at build), and each page must answer
// at the address ginko.config.ts gives it in every language.
import { describe, expect, test } from 'vitest'
import type { Schema } from '../src/internal.ts'
import { pagePaths, unservedPaths } from '../src/nuxt/pages.ts'

const schema = {
  locales: ['de', 'en'],
  pages: { home: { de: '/', en: '/en' }, menu: { de: '/speisekarte', en: '/en/menu' } },
  bricks: { events: { kind: 'collection', route: { de: '/veranstaltungen/[slug]', en: '/en/events/[slug]' } } },
} as unknown as Pick<Schema, 'locales' | 'pages' | 'bricks'>

describe('unservedPaths', () => {
  test('nothing to warn when every page and route has a Nuxt page', () => {
    const pages = [{ path: '/' }, { path: '/en' }, { path: '/speisekarte' }, { path: '/en/menu' }, { path: '/veranstaltungen/:slug()' }, { path: '/en/events/:slug()' }]
    expect(unservedPaths(schema, pages)).toEqual([])
  })

  test('a catch-all page serves everything', () => {
    expect(unservedPaths(schema, [{ path: '/:slug(.*)*' }])).toEqual([])
  })

  test('names the page and the route without a Nuxt page', () => {
    const pages = [{ path: '/' }, { path: '/en' }, { path: '/speisekarte' }, { path: '/veranstaltungen/:slug()' }]
    expect(unservedPaths(schema, pages)).toEqual([
      'pages.menu.en: no page at “/en/menu”. Fix: create the page or change the path in ginko.config.ts.',
      'events.route.en: no page at “/en/events/[slug]”. Fix: create the page (for example pages/…/[slug].vue) or change the route.',
    ])
  })

  test('a route for a language the site does not have needs no page', () => {
    const pages = [{ path: '/' }, { path: '/speisekarte' }, { path: '/veranstaltungen/:slug()' }]
    expect(unservedPaths({ ...schema, locales: ['de'] }, pages)).toEqual([])
  })
})

describe('pagePaths', () => {
  const site = {
    locales: ['en', 'de', 'it'],
    pages: { menu: { en: '/menu', de: '/de/speisekarte', it: '/it/menu' }, print: { en: '/menu/print', de: '/de/speisekarte/drucken', it: '/it/menu/stampa' }, home: { en: '/', de: '/de', it: '/it' } },
    bricks: { legal: { kind: 'collection', route: { en: '/legal/[slug]', de: '/de/rechtliches/[slug]', it: '/it/legale/[slug]' } } },
  } as unknown as Pick<Schema, 'locales' | 'pages' | 'bricks'>

  // Wrong behaviour caught: a page answers at its English file path in German (/de/menu) while links and the sitemap use
  // /de/speisekarte, or a nested page without a line of its own loses its parent's word.
  test.each([
    ['a page that is a key of `pages`', '/menu', { en: '/menu', de: '/speisekarte', it: '/menu' }],
    ['a nested page with a line of its own', '/menu/print', { en: '/menu/print', de: '/speisekarte/drucken', it: '/menu/stampa' }],
    ['a page of a brick route', '/legal/[slug]', { en: '/legal/[slug]', de: '/rechtliches/[slug]', it: '/legale/[slug]' }],
    ['a nested page below a key of `pages`', '/menu/extra', { en: '/menu/extra', de: '/speisekarte/extra', it: '/menu/extra' }],
  ])('%s', (_name, file, expected) => {
    expect(pagePaths(site, file)).toEqual(expected)
  })

  test('leaves a page with no configured address alone', () => {
    expect(pagePaths(site, '/about')).toBeUndefined()
  })
})
