// The platform stores entries, refs and links by Convex id and serves `<brick>/<name>` (checkpoint 5, D1):
// `servedBundle` with `storedIds` maps every place an entry id lands in a bundle.
import { describe, expect, it } from 'vitest'
import { collection, defineComponents, defineSite, f, serializeSchema, servedBundle, type Bundle, type BundleItem, type StoredEntry } from '../../src/core/index.ts'

const components = defineComponents({
  person: { kind: 'block', label: 'Person', describe: 'Zeigt eine Person.', props: { who: f.ref('Wer', { to: 'people' }) } },
})

const people = collection({
  label: 'Leute', listing: { title: 'title' }, max: 50, order: 'manual', route: { de: '/leute/[slug]' },
  fields: { title: f.text('Name'), slug: f.slug('Adresse', { from: 'title' }) },
})

const docs = collection({
  label: 'Doku', listing: { title: 'title' }, max: 50, order: 'manual', route: { de: '/doku/[slug]' }, tree: { parent: 'parent' },
  timeline: { public: ['contact'] },
  fields: {
    title: f.text('Titel'),
    slug: f.slug('Adresse', { from: 'title' }),
    parent: f.ref('Oben', { to: 'docs', optional: true }),
    contact: f.ref('Ansprechperson', { to: 'people', optional: true }),
    team: f.list('Team', { optional: true, max: 5, itemLabel: 'Person', fields: { who: f.ref('Wer', { to: 'people' }) } }),
    hours: f.rows('Dienst', { optional: true, rows: [{ key: 'mo', label: 'Montag' }], fields: { who: f.ref('Wer', { to: 'people' }) } }),
    more: f.text('Mehr', { format: 'link', optional: true }),
    body: f.markdown('Text', { profile: 'page', optional: true }),
  },
})

const schema = serializeSchema(defineSite({
  site: 'doku', name: 'Doku', url: 'https://doku.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, bricks: { people, docs }, components,
}))

const de = (text: string) => ({ de: text })
// Stored as the platform stores them: Convex ids (here `k…`), in refs and in links.
const entries: Record<string, StoredEntry[]> = {
  people: [{ id: 'k1anna', data: { title: de('Anna Beispiel'), slug: de('anna') } }],
  docs: [
    { id: 'k2start', order: 1, data: { title: de('Start'), slug: de('start') } },
    {
      id: 'k3faq', order: 2,
      data: {
        title: de('Fragen'), slug: de('fragen'), parent: 'k2start', contact: 'k1anna',
        team: [{ _id: 'r1', who: 'k1anna' }], hours: { mo: { who: 'k1anna' } }, more: '$people.k1anna',
        body: de('[Anna]($people.k1anna)\n\n::person{who="k1anna"}\n::'),
      },
      changes: [{ from: '2026-12-01', set: { contact: 'k1anna' } }],
    },
  ],
}
const storedIds = new Map([['k1anna', 'people/anna'], ['k2start', 'docs/start'], ['k3faq', 'docs/fragen']])

const served = (ids: ReadonlyMap<string, string>) => servedBundle({
  schema, requestedLocale: 'de', entries, files: () => undefined, schemaRev: 1, contentRev: 1, generatedAt: '2026-10-08T00:00:00.000Z', today: '2026-10-08',
  storedIds: ids,
})
const itemsOf = (bundle: Bundle, key: string): BundleItem[] => {
  const brick = bundle.bricks[key]
  return brick?.kind === 'collection' ? brick.items : []
}
const faqOf = (bundle: Bundle) => itemsOf(bundle, 'docs').find((i) => i.id === 'docs/fragen')!
const nodesOf = (value: unknown): unknown[] => (value as { nodes: unknown[] }).nodes

describe('servedBundle with storedIds: every entry id is the bundle id', () => {
  // Wrong behaviour caught in each row: the place keeps the Convex id, so a page, a ref lookup or a link finds nothing.
  it.each<[string, (b: Bundle) => unknown, unknown]>([
    ['the item ids', (b) => [...itemsOf(b, 'people'), ...itemsOf(b, 'docs')].map((i) => i.id), ['people/anna', 'docs/start', 'docs/fragen']],
    ['a ref field', (b) => faqOf(b).data.contact, 'people/anna'],
    ['the tree parent', (b) => faqOf(b).data.parent, 'docs/start'],
    ['a ref in a list row', (b) => (faqOf(b).data.team as { who: string }[])[0]!.who, 'people/anna'],
    ['a ref in rows', (b) => (faqOf(b).data.hours as Record<string, { who: string }>).mo!.who, 'people/anna'],
    ['a ref a page may read ahead', (b) => faqOf(b).upcoming?.[0]?.data.contact, 'people/anna'],
    ['a component prop of type ref', (b) => nodesOf(faqOf(b).data.body)[1], ['person', { who: 'people/anna' }]],
    ['a Markdown link by Convex id', (b) => nodesOf(faqOf(b).data.body)[0], ['p', {}, ['a', { href: '/leute/anna' }, 'Anna']]],
    ['a link text by Convex id', (b) => faqOf(b).data.more, '/leute/anna'],
  ])('%s', async (_place, read, expected) => {
    expect(read(await served(storedIds))).toEqual(expected)
  })
})

describe('what a link `$docs.weinabend` names', () => {
  // Wrong behaviour caught: an old stored id that is also a word (the contract corpus has `weinabend`) resolves through
  // another entry's slug, or a slug wins over the entry whose name it is. The order is the name, then the stored id,
  // then the slug (links.ts `find`).
  const named = { id: 'k5named', order: 1, data: { title: de('Weinabend'), slug: de('sommer') } }
  const stored = { id: 'weinabend', order: 2, data: { title: de('Herbst'), slug: de('herbst') } }
  const slugged = { id: 'k6slug', order: 3, data: { title: de('Fest'), slug: de('weinabend') } }
  const linker = { id: 'k9link', order: 4, data: { title: de('Links'), slug: de('links'), more: '$docs.weinabend' } }
  const ids = new Map([['k5named', 'docs/weinabend'], ['weinabend', 'docs/herbst'], ['k6slug', 'docs/fest'], ['k9link', 'docs/links']])
  it.each<[string, StoredEntry[], string]>([
    ['the entry named weinabend', [named, stored, slugged, linker], '/doku/sommer'],
    ['the entry named weinabend, also when the entry with that slug comes first', [{ ...slugged, order: 0 }, named, linker], '/doku/sommer'],
    ['else the entry stored as weinabend', [stored, slugged, linker], '/doku/herbst'],
    ['else the entry with the slug weinabend', [slugged, linker], '/doku/weinabend'],
  ])('%s', async (_case, docs, href) => {
    const bundle = await servedBundle({
      schema, requestedLocale: 'de', entries: { people: [], docs }, files: () => undefined, schemaRev: 1, contentRev: 1, generatedAt: '2026-10-08T00:00:00.000Z', today: '2026-10-08',
      storedIds: ids,
    })
    expect(itemsOf(bundle, 'docs').find((i) => i.id === 'docs/links')!.data.more).toBe(href)
  })
})
