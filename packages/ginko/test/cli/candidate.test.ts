import { describe, expect, it } from 'vitest'
import { buildCandidate } from '../../src/cli/candidate.ts'
import type { ReleaseState } from '../../src/cli/model.ts'
import { collection, defineSite, f, migrationFingerprint, platformSchema, serializeSchema, single, type Fields, type SiteInput } from '../../src/core/index.ts'

/** The candidate as `plan()` builds it: with the platform schema of `site`. */
const candidateOf = (release: ReleaseState, site: SiteInput) => buildCandidate(release, site, platformSchema(serializeSchema(site)))

// Production has `menu.headline`. The new config adds `menu.title` (translatable) filled from it,
// retires `headline` in favour of `title`, and adds a plain `code` filled from the price.
const before = defineSite({
  site: 'cafe', name: 'Café', url: 'https://cafe.example', timeZone: 'Europe/Vienna',
  locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: {},
  bricks: {
    menu: collection({ untranslated: 'fallback', listing: { title: 'headline' }, label: 'Karte', fields: { headline: f.text('Überschrift', { max: 120 }), price: f.money('Preis') }, max: 20, order: 'manual' }),
  },
})

const after = defineSite({
  ...before,
  bricks: {
    menu: collection({ untranslated: 'fallback',
      listing: { title: 'title' },
      label: 'Karte',
      fields: {
        title: f.text('Titel', { max: 120 }),
        code: f.text('Code', { max: 40, translate: false }),
        headline: f.text('Überschrift', { max: 120 }),
        price: f.money('Preis'),
      },
      max: 20,
      order: 'manual',
    }),
  },
  retired: { 'menu.headline': { from: 'title' } },
  migrations: {
    '2026-11-menu-title': { brick: 'menu', fills: 'title', compute: (entry) => entry.headline },
    '2026-11-menu-code': { brick: 'menu', fills: 'code', compute: (entry) => `K${String((entry.price as { amount: number }).amount)}` },
  },
})

const state = (entries: ReleaseState['entries'], migrations: ReleaseState['migrations'] = []): ReleaseState => ({
  site: 'cafe',
  schema: serializeSchema(before),
  schemaRev: 1,
  contentRev: 1,
  migrations,
  entries,
})

const live = { id: 'live-soup', brick: 'menu', data: { headline: { de: 'Suppe', en: 'Soup' }, price: { amount: 500 } }, deletedAt: null }
const deleted = { id: 'old-cake', brick: 'menu', data: { headline: { de: 'Kuchen' }, price: { amount: 300 } }, deletedAt: 1_700_000_000_000 }

describe('buildCandidate: migrations over live and deleted entries (SPEC 5.1 step 4)', () => {
  it('writes the translatable target per locale and the plain target once, for live and deleted entries', async () => {
    const candidate = await candidateOf(state([live, deleted]), after)
    expect(candidate.writes).toEqual([
      { entry: 'live-soup', fields: { title: { de: 'Suppe', en: 'Soup' }, code: 'K500' } },
      { entry: 'old-cake', fields: { title: { de: 'Kuchen' }, code: 'K300' } },
    ])
    expect(candidate.problems.map((p) => p.message)).toEqual([])
    expect(candidate.changed.map((c) => c.id)).toEqual(['live-soup', 'old-cake'])
  })

  it('a required target without a main-language value is a problem, not a silent empty field', async () => {
    const onlyEnglish = { id: 'en-only', brick: 'menu', data: { headline: { en: 'Salad' }, price: { amount: 700 } }, deletedAt: null }
    const candidate = await candidateOf(state([onlyEnglish]), after)
    expect(candidate.problems.map((p) => p.message)).toContainEqual(expect.stringContaining('title.de'))
  })

  // Wrong behaviour caught (D115): the CLI refuses a release for a half-filled draft that the platform takes, or lets
  // an incomplete planned entry through.
  it.each([
    ['a draft without a time is checked as a draft (may be incomplete)', { state: 'draft' as const }, []],
    ['a planned draft is checked in full', { state: 'draft' as const, publishAt: 1_800_000_000_000 }, [expect.stringContaining('title.de')]],
  ])('%s', async (_, status, problems) => {
    const onlyEnglish = { id: 'en-only', brick: 'menu', data: { headline: { en: 'Salad' }, price: { amount: 700 } }, deletedAt: null, ...status }
    expect((await candidateOf(state([onlyEnglish]), after)).problems.map((p) => p.message)).toEqual(problems)
  })

  // Wrong behaviour caught (D108 rule 9): a planned draft whose `publishedOn` waits for its day blocks the release,
  // though the plan fills it; or the fill lets an online entry (also one in the trash) through with an empty day.
  it.each([
    ['a planned draft gets the plan\'s day', { state: 'draft' as const, publishAt: 1_800_000_000_000 }, null, []],
    ['an online entry stays strict', { state: 'live' as const }, null, [expect.stringContaining('news-1 (news), day')]],
    ['an online entry in the trash stays strict', { state: 'live' as const }, 1_700_000_000_000, [expect.stringContaining('news-1 (news), day')]],
  ])('an empty publishedOn: %s', async (_, status, deletedAt, problems) => {
    const news = (fields: Fields) => defineSite({ ...before, locales: ['de'], bricks: { news: collection({ label: 'News', listing: { title: 'title' }, publishedOn: 'day', fields: { title: f.text('Titel', { translate: false }), day: f.date('Tag'), ...fields }, max: 20, order: 'manual' }) } })
    const entry = { id: 'news-1', brick: 'news', data: { title: 'Neu' }, deletedAt, ...status }
    const release: ReleaseState = { ...state([entry]), schema: serializeSchema(news({})) }
    expect((await candidateOf(release, news({ note: f.text('Notiz', { optional: true, translate: false }) }))).problems.map((p) => p.message)).toEqual(problems)
  })

  it('a migration the platform already applied is not run again', async () => {
    const applied = { id: '2026-11-menu-title', brick: 'menu', fills: 'title', fingerprint: migrationFingerprint('menu', 'title', after.migrations['2026-11-menu-title']!.compute), schemaRev: 2 }
    const candidate = await candidateOf(state([live, deleted], [applied]), after)
    expect(candidate.writes).toEqual([{ entry: 'live-soup', fields: { code: 'K500' } }, { entry: 'old-cake', fields: { code: 'K300' } }])
  })

})

describe('buildCandidate: the entry budget (SPEC 3)', () => {
  // Wrong behaviour caught: one large entry blocks every release, also one that does not touch it or that only touches
  // it in the trash, which counts apart.
  it('counts only the live entries the release writes, and only when they grow', async () => {
    const notes = (fields: Fields) => defineSite({ ...before, bricks: { notes: collection({ untranslated: 'fallback', label: 'Notizen', listing: { title: 'title' }, fields: { title: f.text('Titel', { optional: true }), ...fields }, max: 20, order: 'manual' }) } })
    const text = f.markdown('Text', { max: 500_000, translate: false })
    const stored = notes({ text })
    const big = (id: string, deletedAt: number | null) => ({ id, brick: 'notes', data: { text: 'x'.repeat(495_000) }, deletedAt })
    const entries = [big('big-live', null), big('big-removed', 1_700_000_000_000)]
    const of = (site: SiteInput) => buildCandidate({ ...state(entries), schema: serializeSchema(stored) }, site, platformSchema(serializeSchema(site)))

    // A new single brick leaves the notes untouched.
    expect((await of(defineSite({ ...stored, bricks: { ...stored.bricks, hours: single({ label: 'Zeiten', fields: { text: f.text('Text', { max: 120, optional: true }) } }) } }))).problems.map((p) => p.message)).toEqual([])
    // A new field with a default writes into both; only the live one must fit.
    expect((await of(notes({ text, tag: f.text('Tag', { max: 40, translate: false, default: 'neu' }) }))).problems.map((p) => p.message))
      .toEqual(['Entry big-live (notes) would be 484 KiB after the release; the limit is 480 KiB.'])
  })
})

describe('buildCandidate: the entry limit (SPEC 5.2)', () => {
  it('counts live entries and a new single against the 2000 entry limit', async () => {
    const withHours = defineSite({ ...before, bricks: { ...before.bricks, hours: single({ label: 'Öffnungszeiten', fields: { text: f.text('Text', { max: 120, optional: true }) } }) } })
    const full = Array.from({ length: 2000 }, (_, index) => ({ id: `soup-${index}`, brick: 'menu', data: { headline: { de: 'Suppe' }, price: { amount: 500 } }, deletedAt: null }))
    const candidate = await candidateOf(state(full), withHours)
    expect(candidate.created.map((single) => single.brick)).toEqual(['hours'])
    expect(candidate.problems.map((p) => p.message)).toContainEqual(expect.stringContaining('2000'))
  })
})

describe('buildCandidate: entries the release would leave invalid (break-it 9)', () => {
  it('a plain required target that the migration leaves empty is a problem', async () => {
    const empty = defineSite({ ...after, migrations: { ...after.migrations, '2026-11-menu-code': { brick: 'menu', fills: 'code', compute: () => undefined } } })
    const candidate = await candidateOf(state([{ id: 'e1', brick: 'menu', data: { headline: { de: 'Suppe' }, price: { amount: 450 } }, deletedAt: null }]), empty)
    expect(candidate.problems.some((p) => p.message.includes('e1') && p.message.includes('Code'))).toBe(true)
  })
})

describe('buildCandidate: problem codes', () => {
  it('a Markdown problem of an entry carries the Markdown key, not the wrapper', async () => {
    const news = (fields: Fields) => defineSite({ ...before, bricks: { news: collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'News', max: 10, order: 'manual', fields }) } })
    const stored = news({ title: f.text('Titel'), body: f.markdown('Text') })
    const site = news({ title: f.text('Titel'), body: f.markdown('Text'), teaser: f.text('Teaser', { optional: true }) })
    const entry = { id: 'n1', brick: 'news', data: { title: { de: 'Neu' }, body: { de: 'Erste Zeile.\n\n::note\nOhne Ende.' } }, deletedAt: null }
    const candidate = await candidateOf({ ...state([entry]), schema: serializeSchema(stored) }, site)
    expect(candidate.problems.map((p) => p.code)).toEqual(['markdown.componentNotClosed', 'markdown.tagNotInProfile'])
  })
})

describe('buildCandidate: site options outside the schema', () => {
  // Wrong behaviour caught: release skips the `languages` check that build and `ginko check` run, and stores the default week.
  it('an invalid language tag is a problem', async () => {
    const candidate = await candidateOf(state([]), defineSite({ ...before, languages: { de: 'de_AT' } }))
    expect(candidate.problems.map((p) => p.message)).toContain('languages.de: invalid language “de_AT” (expected a canonical language tag such as “de-AT” or “en-US”).')
  })
})
