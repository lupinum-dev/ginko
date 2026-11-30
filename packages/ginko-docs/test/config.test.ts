import { defineSite } from '@lupinum/ginko'
import { serializeSchema, validate } from '@lupinum/ginko/internal'
import { expect, it } from 'vitest'
import { blogCollections, changelogCollection, docsCollection, docsHome } from '../src/config.ts'

// Wrong behaviour caught: a docs site in the site file's form gets other page addresses than `docsCollection({ locales })`
// gave (`/de/docs/…` for a second language), or the blog loses the English labels docs sites store.
it('gives the docs and the blog their addresses per language from entries, with the English blog labels', () => {
  const site = defineSite({
    name: 'Docs', url: 'https://docs.example', timeZone: 'Europe/Vienna', currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, locales: ['en', 'de'],
    entries: { docs: '/docs/[slug]', posts: '/blog/[slug]' },
    bricks: { home: docsHome(), docs: docsCollection(), ...blogCollections(), changelog: changelogCollection() },
  })
  expect([site.bricks.docs.route, site.bricks.posts.route]).toEqual([{ en: '/docs/[slug]', de: '/de/docs/[slug]' }, { en: '/blog/[slug]', de: '/de/blog/[slug]' }])
  expect([site.bricks.posts.label, site.bricks.authors.label, site.bricks.changelog.label]).toEqual(['Posts', 'Authors', 'Changelog'])
})

// Wrong behaviour caught: editors of a site without tabs see developer fields (Tab, Badge, a raw icon name).
it('leaves out Tab, Badge and Icon with navExtras: false, and keeps them by default', () => {
  const fields = (navExtras?: boolean) => Object.keys(docsCollection({ navExtras }).fields)
  expect(fields()).toEqual(expect.arrayContaining(['tab', 'badge', 'icon', 'navTitle', 'section', 'parent']))
  expect(fields(false).filter((k) => ['tab', 'badge', 'icon'].includes(k))).toEqual([])
})

// Wrong behaviour caught: a second documentation (`handbook: docsCollection()`) has a "Parent page" field that offers
// the pages of `docs`, or the site must repeat the key in the pattern's options.
it('points the parent page of each docs collection at its own brick', () => {
  const site = defineSite({
    name: 'Docs', url: 'https://docs.example', timeZone: 'Europe/Vienna', currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo'] }, locales: ['en'],
    entries: { docs: '/docs/[slug]', handbook: '/handbook/[slug]' },
    bricks: { docs: docsCollection(), handbook: docsCollection({ label: 'Handbook' }) },
  })
  expect([site.bricks.docs.fields.parent.to, site.bricks.handbook.fields.parent.to]).toEqual(['docs', 'handbook'])
})

// Wrong behaviour caught: the page icon and a start page feature's icon take any text (an owner types „Buch“ and the
// page shows nothing), or the docs layer's own `docs:` logos are refused.
it('takes an icon name in the page icon and the feature icon, with the docs logos', async () => {
  const schema = serializeSchema(defineSite({
    name: 'Docs', url: 'https://docs.example', timeZone: 'Europe/Vienna', currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo'] }, locales: ['en'],
    entries: { docs: '/docs/[slug]' },
    bricks: { home: docsHome(), docs: docsCollection() },
  }))
  // Only the icon's issues: the rest of each made-up entry is left out on purpose.
  const codes = async (brick: string, data: unknown) => (await validate(schema, brick, data, { mode: 'create' })).errors.filter((i) => i.path.endsWith('icon')).map((i) => [i.path, i.code])
  const page = (icon: string) => ({ icon })
  const home = (icon: string) => ({ features: [{ _id: 'feature001', icon }] })
  expect(await codes('docs', page('Buch'))).toEqual([['icon', 'FORMAT']])
  expect(await codes('docs', page('lucide:book-open'))).toEqual([])
  expect(await codes('docs', page('docs:github'))).toEqual([])
  expect(await codes('home', home('Buch'))).toEqual([['features.feature001.icon', 'FORMAT']])
  expect(await codes('home', home('docs:github'))).toEqual([])
})
