import { describe, expect, it } from 'vitest'
import { pageEntry, pageSingle, type Bundle, type BundleItem, type Schema } from '../../src/core/index.ts'

// A post names its author (single ref) and its tags (multiple ref), a list row names a person, a `rows` table names a
// person per day; people name a mentor (their own reference stays an id on a target).
const schema = {
  bricks: {
    posts: { kind: 'collection', route: { de: '/news/[slug]', en: '/en/news/[slug]' }, fields: {
      title: { type: 'text' }, note: { type: 'text', optional: true }, required: { type: 'text' }, link: { type: 'text', optional: true, format: 'url' },
      author: { type: 'ref', to: 'people' }, tags: { type: 'ref', to: 'people', multiple: true },
      credits: { type: 'list', of: { who: { type: 'ref', to: 'people' }, role: { type: 'text', optional: true } } },
      shifts: { type: 'rows', rows: ['mon', 'tue'], of: { who: { type: 'ref', to: 'people' } } },
    } },
    people: { kind: 'collection', route: { de: '/team/[slug]' }, fields: { name: { type: 'text' }, mentor: { type: 'ref', to: 'people' } } },
    about: { kind: 'single', fields: { lead: { type: 'longtext', optional: true }, contact: { type: 'ref', to: 'people' } } },
  },
} as unknown as Pick<Schema, 'bricks'>

const person = (slug: string, data: Record<string, unknown> = {}): BundleItem => ({ id: `people/${slug}`, data: { name: slug, ...data }, fallback: [], urls: { de: `/team/${slug}` } })
// Visible bundle: `people/draft` and `people/ended` are not in it, as in a build on a day after the entry's end.
const bundle = { locale: 'en', mainLocale: 'de', bricks: {
  people: { kind: 'collection', items: [person('anna', { mentor: 'people/ben' }), person('ben')] },
} } as unknown as Bundle
const ctx = { bundle, schema, tag: 'de-AT' }
const post = (data: Record<string, unknown>, fallback: string[] = []): BundleItem => ({ id: 'posts/p', data: { title: 'T', required: '', ...data }, fallback, urls: { de: '/news/p' }, source: 'content/posts/p.md', oldUrls: { de: ['/alt'] } })

describe('pageEntry', () => {
  // Wrong behaviour caught: a page gets an id where it reads an entry, an entry that is not shown, a target's own
  // references resolved again (a second level), or a cleared optional text as an empty string.
  it.each([
    ['single reference', { author: 'people/anna' }, (d: Record<string, any>) => [d.author.id, d.author.data.name, d.author.url], ['people/anna', 'anna', '/team/anna']],
    ['one level: the target keeps its own reference as an id', { author: 'people/anna' }, (d: Record<string, any>) => d.author.data.mentor, 'people/ben'],
    ['single reference to a draft or ended entry is absent', { author: 'people/draft' }, (d: Record<string, any>) => 'author' in d, false],
    ['single reference to a missing id is absent', { author: 'people/nobody' }, (d: Record<string, any>) => 'author' in d, false],
    ['multiple reference drops what is not shown, keeps order', { tags: ['people/ben', 'people/ended', 'people/anna'] }, (d: Record<string, any>) => d.tags.map((t: BundleItem) => t.id), ['people/ben', 'people/anna']],
    ['reference inside a list row', { credits: [{ _id: 'r1', who: 'people/ben', role: '' }] }, (d: Record<string, any>) => [d.credits[0]._id, d.credits[0].who.id, 'role' in d.credits[0]], ['r1', 'people/ben', false]],
    ['reference inside a rows table', { shifts: { mon: { who: 'people/anna' }, tue: { who: 'people/draft' } } }, (d: Record<string, any>) => [d.shifts.mon.who.id, 'who' in d.shifts.tue], ['people/anna', false]],
    ['optional text stored as "" is absent', { note: '' }, (d: Record<string, any>) => 'note' in d, false],
    ['optional formatted text stored as "" is absent', { link: '' }, (d: Record<string, any>) => 'link' in d, false],
    ['a required text keeps its value, also ""', { note: 'x' }, (d: Record<string, any>) => [d.note, d.required], ['x', '']],
  ])('%s', (_name, data, read, expected) => {
    expect(read(pageEntry(post(data), 'posts', ctx).data)).toEqual(expected)
  })

  it('names the texts shown in the main language in lang, gives url in the page language, keeps source, drops fallback and oldUrls', () => {
    const entry = pageEntry(post({}, ['title', 'credits.r1.role']), 'posts', ctx)
    // The post has no English page: it links to its main-language page, as `withUrl` did.
    expect(entry).toEqual({ id: 'posts/p', data: { title: 'T', required: '' }, lang: { title: 'de-AT', 'credits.r1.role': 'de-AT' }, urls: { de: '/news/p' }, url: '/news/p', source: 'content/posts/p.md' })
  })

  it('makes a single without kind, its brick key as id, and resolves its references', () => {
    const entry = pageSingle({ kind: 'single', data: { lead: '', contact: 'people/ben' }, fallback: ['lead'] } as never, 'about', ctx)
    expect(entry).toEqual({ id: 'about', data: { contact: expect.objectContaining({ id: 'people/ben', url: '/team/ben' }) }, lang: { lead: 'de-AT' } })
  })

  // Wrong behaviour caught: a change's name shown in the main language reaches the page without its language tag (the
  // page cannot mark it), or a name in the page's language is marked as German.
  it('turns the fallback of a change line into lang, only on the line that has one', () => {
    const upcoming = [{ from: '2026-12-01', until: '2026-12-24', name: 'Sommer', fallback: ['name'], data: {} }, { from: '2027-01-01', until: '2027-01-06', name: 'Winter break', data: {} }]
    const entry = pageSingle({ kind: 'single', data: {}, fallback: [], upcoming } as never, 'about', ctx)
    expect(entry.upcoming).toEqual([{ from: '2026-12-01', until: '2026-12-24', name: 'Sommer', lang: { name: 'de-AT' }, data: {} }, { from: '2027-01-01', until: '2027-01-06', name: 'Winter break', data: {} }])
  })
})
