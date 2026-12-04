import { describe, expect, it } from 'vitest'
import { docsRouteLink } from '../app/lib/docsPage'
import { docsCollections, docView } from '../shared/docsCollections'
import { layerRoutes, type PageLike } from '../shared/layerRoutes'
import docsSite from '../../../sites/docs/ginko.config.ts'

// Wrong behaviour caught: a site that embeds the docs got a second blog and changelog at /blog and /changelog (fixed
// addresses), next to its own pages or posts elsewhere.
/** A tree collection as `defineSite` stores it, at `route` in the main language. */
const tree = (route: string, more: object = {}) => ({ kind: 'collection', route: { en: route, de: route }, body: 'body', tree: { parent: 'parent' }, listing: { title: 'title' }, ...more })

describe('layerRoutes', () => {
  it('standalone docs site: blog and changelog at the addresses its bricks and pages name', () => {
    expect(layerRoutes(docsSite as never, [])).toMatchObject({ docs: [{ key: 'docs', base: '/docs' }], addresses: { blog: '/blog', changelog: '/changelog' }, blog: '/blog', changelog: '/changelog', noAddress: [] })
    expect(layerRoutes(docsSite as never, []).pages.map((p) => [p.name, p.path])).toEqual([['docs-slug', '/docs/:slug()'], ['docs', '/docs'], ['index', '/'], ['blog', '/blog'], ['blog-slug', '/blog/:slug()'], ['changelog', '/changelog']])
  })

  it('saas-like site: its own pages at the brick routes get no layer page and no feed', () => {
    const site = {
      locales: ['en', 'de'],
      pages: { news: { en: '/blog', de: '/de/blog' }, changelog: { en: '/changelog', de: '/de/neuerungen' } },
      bricks: { docs: tree('/help/[slug]'), posts: { route: { en: '/blog/[slug]' } }, changelog: {} },
    }
    // `/news` is `/blog` through the meta `@lupinum/ginko` sets, as it is on the final page list.
    // `home.vue` answers at `/` the same way, so the layer adds no start page either.
    const pages: PageLike[] = [{ path: '/news', meta: { i18n: { paths: { en: '/blog', de: '/de/blog' } } } }, { path: '/news/:slug()' }, { path: '/changelog' }, { path: '/home', meta: { i18n: { paths: { en: '/' } } } }]
    expect(layerRoutes(site, pages)).toEqual({
      docs: [{ key: 'docs', base: '/help' }],
      addresses: { blog: '/blog', changelog: '/changelog' },
      pages: [{ name: 'docs-slug', path: '/help/:slug()', file: 'doc.vue', meta: { docsBrick: 'docs' } }, { name: 'docs', path: '/help', file: 'docs.vue', meta: { docsBrick: 'docs' } }],
      noAddress: [],
    })
  })

  // Wrong behaviour caught: a second documentation in the site file gets no pages, gets the first one's route names (so
  // one replaces the other), or a page the site has itself at its address is replaced by the layer's.
  it('serves every tree collection with a text and an address, each with its own route names and key', () => {
    const site = { locales: ['en'], bricks: { docs: tree('/docs/[slug]'), posts: { route: { en: '/blog/[slug]' } }, handbook: tree('/handbook/[slug]'), people: { route: { en: '/people/[slug]' }, body: 'body' } } }
    const r = layerRoutes(site, [{ path: '/handbook' }])
    expect(r.docs).toEqual([{ key: 'docs', base: '/docs' }, { key: 'handbook', base: '/handbook' }])
    expect(r.pages.map((p) => [p.name, p.path, p.meta?.docsBrick])).toEqual([
      ['docs-slug', '/docs/:slug()', 'docs'], ['docs', '/docs', 'docs'], ['handbook-slug', '/handbook/:slug()', 'handbook'], ['index', '/', undefined], ['blog', '/blog', undefined], ['blog-slug', '/blog/:slug()', undefined],
    ])
  })

  // Wrong behaviour caught: a site that names its wiki brick `wissen` (German brick keys) gets no wiki pages, and its
  // `$wissen.<page>` links lead to the start page.
  // Wrong behaviour caught: a collection named `blog` shares the route names of the layer's blog, and one page silently
  // replaces the other.
  it.each(['index', 'blog', 'changelog'])('refuses a docs collection with the key %s', (key) => {
    const site = { locales: ['en'], bricks: { [key]: tree(`/${key}-docs/[slug]`) } }
    expect(() => layerRoutes(site, [])).toThrow(`The docs collection \`${key}\` cannot have this key: the layer uses \`index\`, \`blog\` and \`changelog\` for its own pages. Fix: rename the brick in \`bricks\` and \`entries\`, for example \`${key}Docs\`.`)
  })

  it('a docs brick under another key gets its pages and route links', () => {
    const site = { locales: ['de'], bricks: { wissen: tree('/wissen/[slug]', { route: { de: '/wissen/[slug]' } }) } }
    expect(layerRoutes(site, []).pages.map((p) => p.path)).toEqual(['/wissen/:slug()', '/wissen', '/'])
    const find = { doc: (key: string, ref: string) => (key === 'wissen' && ref === 'kosten' ? '/wissen/kosten' : undefined), page: () => undefined }
    expect([docsRouteLink('$wissen.kosten', find, ['wissen']), docsRouteLink('$docs.kosten', find, ['wissen'])]).toEqual(['/wissen/kosten', undefined])
  })

  it('posts at another route get the layer blog there, not at /blog', () => {
    const site = { locales: ['en'], bricks: { posts: { route: { en: '/news/[slug]' } } } }
    expect(layerRoutes(site, []).blog).toBe('/news')
  })

  it('a changelog brick without a route or pages.changelog gets no page and is reported', () => {
    const site = { locales: ['en'], bricks: { changelog: {} } }
    expect(layerRoutes(site, [])).toMatchObject({ addresses: {}, noAddress: ['changelog'] })
  })
})

// Wrong behaviour caught: a tree collection made by hand (other field names than docsCollection's) is served with
// empty titles, no text and no short names, because the pages read `title`, `body` and `navTitle` by fixed names.
it('reads a hand-made tree through the names of its model', () => {
  const wiki = { kind: 'collection', label: 'Wiki', route: { en: '/wiki/[slug]' }, body: 'text', listing: { title: 'name' }, tree: { parent: 'up', label: 'short', section: 'group' }, fields: { name: { type: 'text' }, path: { type: 'slug' } } }
  const [collection] = docsCollections({ wiki }, 'en')
  expect(collection).toEqual({ key: 'wiki', label: 'Wiki', base: '/wiki', names: { title: 'name', body: 'text', slug: 'path', section: 'group', tab: undefined, navTitle: 'short', badge: undefined } })
  expect(docView(collection!.names, { name: 'Setup', text: { md: 1 }, short: 'Start', group: 'Basics', path: 'setup', description: 'How to start.' }))
    .toEqual({ title: 'Setup', description: 'How to start.', body: { md: 1 }, slug: 'setup', navTitle: 'Start', section: 'Basics', tab: undefined, badge: undefined, icon: undefined })
})
