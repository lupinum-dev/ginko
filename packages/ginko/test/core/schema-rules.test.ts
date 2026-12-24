import { describe, expect, it } from 'vitest'
import { hours as hoursPattern, statusRules } from '@lupinum/ginko/patterns'
import restaurant from '../../../../sites/restaurant/ginko.config.ts'
import { plan } from '../../src/cli/plan.ts'
import { defineSite as defineWritten } from '../../src/index.ts'
import {
  buildBundle, checkSchema, checkSite, isShown, collection, defineComponents, defineSite, diffSchema, f, grantGroups, roleSummary, roleTasks, isCurrency, isLocale, labelOf, platformSchema, routeMoveProblems, serializeSchema, single, validate,
  type Fields, type RouteTemplate, type Schema, type SiteInput,
} from '../../src/core/index.ts'

// One regression test per finding of the break-it phase 9 (schema rules). Each fails without its fix.

const base = (): Schema => structuredClone(serializeSchema(restaurant))
const node = (s: Schema, path: string) => path.split('.').reduce<unknown>((cur, key) => (cur as Record<string, unknown>)[key], s) as Record<string, any>

const optional = { optional: true } as const
type Bricks = SiteInput['bricks']

/** A small site: one collection `menu` with a name and the given extra fields. */
function site(fields: Fields = {}, over: Partial<SiteInput> = {}): SiteInput {
  return defineSite({
    site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna',
    locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: { de: '/', en: '/en' } },
    bricks: { menu: collection({ listing: { title: 'name' }, untranslated: 'fallback', label: 'Karte', fields: { name: f.text('Name', { max: 120 }), ...fields }, max: 20, order: 'manual' }) },
    ...over,
  })
}
const problemsOf = (input: SiteInput) => checkSchema(serializeSchema(input), statusRules)

describe('1. number options must be finite', () => {
  it.each([
    ['seo.title', 'max'], ['hours.holidayNoticeDays', 'min'], ['hours.holidayNoticeDays', 'max'], ['hours.holidayNoticeDays', 'step'],
    ['menu.price', 'min'], ['menu.price', 'max'], ['hours.week', 'min'], ['hours.week', 'max'],
  ])('%s.%s as null (what JSON makes of NaN), NaN and Infinity', (path, key) => {
    for (const bad of [null, Number.NaN, Number.POSITIVE_INFINITY]) {
      const s = base()
      const [brick, name] = path.split('.')
      node(s, `bricks.${brick}.fields.${name}`)[key] = bad
      expect(checkSchema(s, statusRules), `${path}.${key} = ${bad}`).toContain(`${path}: ${key} must be a finite number.`)
    }
  })

  it('serializeSchema does not turn NaN or Infinity into a silent null', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const problems = problemsOf(site({ amount: f.number('Menge', { min: 0, max: bad, step: 1, ...optional }) }))
      expect(problems).toHaveLength(1)
      expect(problems[0]).toMatch(/^menu\.amount\.max: (NaN|Infinity) cannot be stored/)
    }
  })
})

describe('2. values lost in serializeSchema', () => {
  const loop: Record<string, unknown> = { a: 1 }
  loop.self = loop
  it.each([
    ['a function as default', { default: () => 'x' }, 'menu.note.default: a function'],
    ['a Symbol as default', { default: Symbol('x') }, 'menu.note.default: a symbol'],
    ['undefined as default', { default: undefined }, 'menu.note.default: undefined'],
    ['undefined in a field option', { max: undefined }, 'menu.note.max: undefined'],
    ['a BigInt as max', { max: 10n }, 'menu.note.max: a BigInt'],
    ['a circular default', { default: loop }, 'menu.note.default.self: a circular structure'],
  ])('%s is reported with its path', (_name, options, start) => {
    const problems = problemsOf(site({ note: f.text('Notiz', { ...optional, ...(options as object) }) }))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(`${start} cannot be stored`)
  })

  it('names the path of a lost value inside a list column', () => {
    const rows = f.list('Zeilen', { itemLabel: 'Zeile', fields: { c: f.text('C', { ...optional, default: (() => 1) as never }) }, max: 3 })
    expect(problemsOf(site({ rows }))[0]).toContain('menu.rows.c.default: a function cannot be stored')
  })

  // A computed key creates an own property, also for __proto__; it must reach checkSchema.
  it.each(['__proto__', 'prototype', 'constructor'])('a brick, field and list column named %s are refused, not dropped', (key) => {
    const text = f.text('X', optional)
    const brick = single({ label: 'X', fields: { t: f.text('T', optional) } })
    const column = f.list('Zeilen', { itemLabel: 'Zeile', fields: Object.fromEntries([[key, text]]), max: 3 })
    const cases: [string, SiteInput, string][] = [
      ['brick', site({}, { bricks: { ...site().bricks, ...Object.fromEntries([[key, brick]]) } as Bricks }), 'Invalid brick name'],
      ['field', site(Object.fromEntries([[key, text]])), 'invalid field name'],
      ['column', site({ rows: column }), 'invalid column name'],
    ]
    for (const [what, input, word] of cases) {
      const problems = checkSchema(serializeSchema(input), statusRules)
      expect(problems.join('\n'), `${what} ${key}`).toContain(`${word} “${key}”`)
    }
  })

  // Wrong behaviour caught: a brick named `page` or `file` would make `$page.menu` or `$file.<id>` in a text mean two things.
  it.each(['page', 'file'])('a brick named %s is refused: the name belongs to Markdown references', (key) => {
    const brick = single({ label: 'X', fields: { t: f.text('T', optional) } })
    const problems = checkSchema(serializeSchema(site({}, { bricks: { ...site().bricks, ...Object.fromEntries([[key, brick]]) } as Bricks })), statusRules)
    expect(problems.join('\n')).toContain(`The brick name “${key}” is reserved`)
  })
})

describe('3. the time zone must exist', () => {
  it.each([['Europe/Wien', false], ['Mars/Olympus', false], ['', false], ['Europe/Vienna', true], ['UTC', true]])('%s -> valid: %s', (timeZone, valid) => {
    expect(problemsOf(site({}, { timeZone })).some((p) => p.startsWith('Invalid time zone'))).toBe(!valid)
  })
})

describe('4. locales and currency', () => {
  // Any canonical language tag is a content language; the tag is the key of the stored content and the URL segment.
  it.each([
    ['de', true], ['it', true], ['es', true], ['pt-BR', true], ['zh-Hant', true], ['de-AT', true],
    ['EN-us', false], ['DE', false], ['de_AT', false], ['d', false], ['de-at', false], ['', false], ['not a tag', false],
  ])('locale "%s" -> valid: %s', (locale, valid) => {
    const problems = problemsOf(site({}, { locales: ['de', locale] as never, pages: {} }))
    expect(problems.some((p) => p.startsWith('Invalid locale')), problems.join()).toBe(!valid)
    expect(isLocale(locale)).toBe(valid)
  })

  it('accepts es and pt-BR as site languages and caps a site at 20', () => {
    expect(problemsOf(site({}, { locales: ['es', 'pt-BR'], pages: {} }))).toEqual([])
    const many = Array.from({ length: 21 }, (_, i) => `x${String.fromCharCode(97 + i)}`.slice(1) + 'a')
    expect(problemsOf(site({}, { locales: many as never, pages: {} }))).toContain('Too many locales (at most 20).')
  })

  // Any ISO-4217 code the runtime knows; a made-up or lower-case code is refused.
  it.each([['EUR', true], ['CHF', true], ['USD', true], ['JPY', true], ['SGD', true], ['eur', false], ['XYZ', false], ['EURO', false], ['', false]])('currency "%s" -> valid: %s', (currency, valid) => {
    expect(problemsOf(site({}, { currency: currency as never })).some((p) => p.startsWith('Invalid currency'))).toBe(!valid)
    expect(problemsOf(site({ price: f.money('Preis', { ...optional, currency: currency as never }) })).some((p) => p.includes('currency must be an ISO 4217 code'))).toBe(!valid)
    expect(isCurrency(currency)).toBe(valid)
  })
  // The site url builds canonical URLs and the sitemap; `new URL` on a bad value threw at runtime.
  it.each([
    ['https://linde.example', true], ['http://localhost:3000', true], ['https://linde.example/de/', true],
    ['linde.example', false], ['/linde', false], ['ftp://linde.example', false], ['mailto:a@linde.example', false], ['', false],
    ['https://linde.example/?a#b', false], ['https://u:p@linde.example', false], ['https://linde.example?', false], ['https://linde.example#', false],
  ])('url "%s" -> valid: %s', (url, valid) => {
    expect(problemsOf(site({}, { url })).some((p) => p.startsWith('Invalid site url'))).toBe(!valid)
  })

  // `languages` is part of the schema, so the platform checks it as well as checkSite.
  it.each([
    [{ de: 'de-AT', en: 'en-GB' }, []],
    [{ fr: 'fr-FR' }, ['languages: locale “fr” is not in locales.']],
    [{ de: 'de_AT' }, ['languages.de: invalid language “de_AT” (expected a canonical language tag such as “de-AT” or “en-US”).']],
  ])('languages %j', (languages, expected) => {
    expect(checkSite(site({}, { languages }), statusRules)).toEqual(expected)
  })

  it.each([
    ['#1e4032', []], ['#fff', []],
    ['rgb(4,120,87)', ['seo.color: invalid colour “rgb(4,120,87)” (expected “#rrggbb” or “#rgb”).']],
    ['#047857ff', ['seo.color: invalid colour “#047857ff” (expected “#rrggbb” or “#rgb”).']],
  ])('seo.color %s', (color, expected) => {
    expect(checkSite(site({}, { seo: { color } }), statusRules)).toEqual(expected)
  })

  // Wrong behaviour caught: a platform with a path or plain http would send every content request to a wrong address,
  // or over an unencrypted connection; the site would answer 503 only after deploy.
  it.each([
    ['https://cms.example.com', []], ['https://cms.example.com/', []], ['http://localhost:3100', []],
    ['https://cms.example.com/s/linde', ['platform: invalid address “https://cms.example.com/s/linde” (expected the Studio\'s https:// origin, such as “https://cms.example.com”; http:// only for localhost).']],
    ['http://cms.example.com', ['platform: invalid address “http://cms.example.com” (expected the Studio\'s https:// origin, such as “https://cms.example.com”; http:// only for localhost).']],
  ])('platform %s', (platform, expected) => {
    expect(checkSite(site({}, { platform }), statusRules)).toEqual(expected)
  })

  // Wrong behaviour caught: a typo in seo.noindex keeps the page in the sitemap and in search, without a word.
  it.each([
    [['home'], []],
    [['thanks'], ['seo.noindex: “thanks” is not a key of pages.']],
  ])('seo.noindex %j', (noindex, expected) => {
    expect(checkSite(site({}, { seo: { noindex } }), statusRules)).toEqual(expected)
  })
})

describe('4b. translatable labels', () => {
  const main = 'de'
  it.each([
    ['a string is the main language in every locale', 'Karte', 'en', 'Karte'],
    ['the asked language', { de: 'Karte', en: 'Menu' }, 'en', 'Menu'],
    ['falls back to the main language', { de: 'Karte', en: 'Menu' }, 'fr', 'Karte'],
    ['falls back to English when the main language is absent', { fr: 'Carte', en: 'Menu' }, 'es', 'Menu'],
    ['falls back to the first without main language and English', { fr: 'Carte', it: 'Carta' }, 'es', 'Carte'],
  ] as const)('labelOf: %s', (_name, label, locale, expected) => {
    expect(labelOf(label, locale, main)).toBe(expected)
  })

  const withLabel = (label: unknown) => problemsOf(site({ price: f.money(label as never, optional) }))
  it('a record with the main language or English is valid, as are old strings', () => {
    expect(withLabel({ de: 'Preis', en: 'Price' })).toEqual([])
    expect(withLabel({ en: 'Price' })).toEqual([])
    expect(withLabel('Preis')).toEqual([])
  })
  it.each([
    ['a record without the main language and English', { fr: 'Prix' }, 'menu.price.label: label needs a text in the main language “de” or in English.'],
    ['a non-canonical language tag', { de: 'Preis', 'EN-us': 'Price' }, 'menu.price.label: label has the invalid language “EN-us”.'],
    ['a text that is not a string', { de: 1 }, 'menu.price.label: label needs a text for each language.'],
  ])('rejects %s', (_name, label, problem) => {
    expect(withLabel(label)).toContain(problem)
  })
  it('checks labels of bricks, options and tasks too', () => {
    const input = site({ kind: f.choice('Art', { options: [{ value: 'a', label: { fr: 'A' } }] }) }, {
      bricks: { menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: { fr: 'Menu' }, fields: { name: f.text('Name') }, max: 5, order: 'manual', tasks: [{ id: 'new', kind: 'create', label: { fr: 'Nouveau' } }] }) },
    })
    expect(problemsOf(input)).toEqual(['menu.label: label needs a text in the main language “de” or in English.', 'menu.new.label: label needs a text in the main language “de” or in English.'])
  })
  it('the German issue text names a record label by the main language', async () => {
    const s = serializeSchema(site({ price: f.money({ de: 'Preis', en: 'Price' }) }))
    const result = await validate(s, 'menu', { name: { de: 'Suppe' } }, { mode: 'create' })
    expect(result.errors.map((e) => e.message)).toEqual(['„Preis“ fehlt.'])
  })
  it('a changed label is a harmless text change', () => {
    const before = serializeSchema(site())
    const after = structuredClone(before)
    after.bricks.menu!.label = { de: 'Karte', en: 'Menu' }
    expect(diffSchema(before, after).rejected).toEqual([])
    expect(diffSchema(before, after).changes.map((c) => c.kind)).toEqual(['text'])
  })
})

describe('5. money options stay within SPEC 2.2', () => {
  it.each([
    ['min -1', { min: -1 }, 'menu.price: min cannot be negative.'],
    ['max 100000001', { max: 100_000_001 }, 'menu.price: max at most 100000000 cents.'],
    ['min above max', { min: 500, max: 100 }, 'menu.price: min/max is invalid.'],
  ])('%s is refused', (_name, options, problem) => {
    expect(problemsOf(site({ price: f.money('Preis', { ...optional, ...options }) }))).toEqual([problem])
  })

  it('min 0 and max 100000000 are fine', () => {
    expect(problemsOf(site({ price: f.money('Preis', { ...optional, min: 0, max: 100_000_000 }) }))).toEqual([])
  })
})

describe('6. routes and pages', () => {
  const news = (de: string, en = '/en/news/[slug]') => collection({ untranslated: 'hide',
    listing: { title: 'title' },
    // Invalid routes on purpose: the schema check must report what the type would reject.
    label: 'News', fields: { title: f.text('Titel', { max: 80 }), slug: f.slug('Adresse', { from: 'title' }) }, max: 5, order: 'manual', route: { de, en } as Record<string, RouteTemplate>,
  })
  const withBricks = (bricks: Bricks) => site({}, { bricks: { ...site().bricks, ...bricks } })

  it.each([['/../[slug]'], ['/a//[slug]'], ['/a/[slug]?x=1'], ['/a/[slug]#top']])('route %s is refused', (route) => {
    expect(problemsOf(withBricks({ news: news(route) })).join('\n')).toContain('news: route for “de” must not contain')
  })

  it('two collections with the same route pattern in one locale are refused', () => {
    expect(problemsOf(withBricks({ news: news('/n/[slug]', '/en/a/[slug]'), blog: news('/n/[slug]', '/en/b/[slug]') })))
      .toEqual(['blog: route “/n/[slug]” for “de” is also used by “news”.'])
  })

  it('different patterns, or the same pattern in different locales, are fine', () => {
    expect(problemsOf(withBricks({ news: news('/n/[slug]', '/en/n/[slug]'), blog: news('/b/[slug]', '/en/b/[slug]') }))).toEqual([])
  })

  it.each([['/x?y'], ['/a/../b'], ['//evil.example'], ['/a#b']])('page %s is refused', (page) => {
    expect(problemsOf(site({}, { pages: { home: { de: '/', en: '/en' }, x: { de: page } } })).join('\n')).toContain(`pages.x.de: page “${page}” must start with “/”`)
  })

  it('one path for two pages in one locale is refused, the same path in two locales is fine', () => {
    expect(problemsOf(site({}, { pages: { home: { de: '/' }, start: { de: '/' } } }))).toEqual(['pages.start.de: page “/” is already used by “home”.'])
    expect(problemsOf(site({}, { pages: { karte: { de: '/karte', en: '/karte' } } }))).toEqual([])
  })

  it('a page in a locale the site does not have is refused', () => {
    expect(problemsOf(site({}, { pages: { home: { de: '/', fr: '/fr' } } }))).toEqual(['pages.home: locale “fr” is not in locales.'])
  })
})

describe('7. duplicate locales and the order of checkSchema and diffSchema', () => {
  it('reports a duplicate locale as a duplicate', () => {
    expect(problemsOf(site({}, { locales: ['de', 'de'], pages: {} }))).toEqual(['Locale “de” is listed twice.'])
  })

  it('plan() reports the broken schema, not the removed language that diffSchema would invent', async () => {
    const state = { site: 'linde', schema: serializeSchema(site()), schemaRev: 1, contentRev: 1, migrations: [], entries: [] }
    const result = await plan(state, site({}, { locales: ['de', 'de'], pages: {} }))
    expect(result.rejected).toEqual([])
    expect(result.candidate?.problems).toContainEqual({ code: 'model.duplicate', message: 'Locale “de” is listed twice.' })
  })
})

describe('8. diffSchema', () => {
  it('a changed time zone is refused', () => {
    const next = base()
    next.timeZone = 'Europe/Berlin'
    expect(diffSchema(base(), next).rejected.map((r) => [r.kind, r.message])).toEqual([['timeZone', 'Zeitzone kann nicht geändert werden.']])
  })

  // Astra 9: sites:bootstrap stores an empty Vienna/EUR/de schema; the first release must set its own.
  it('a site without bricks takes time zone, currency and languages from its first release', () => {
    const empty = { ...base(), bricks: {}, timeZone: 'Europe/Vienna', currency: 'EUR' as const, locales: ['de'] as Schema['locales'] }
    const next = { ...base(), timeZone: 'Europe/London', currency: 'CHF' as const, locales: ['en', 'de'] as Schema['locales'] }
    expect(diffSchema(empty, next).rejected).toEqual([])
  })

  // Allowed values are min + k * step. A smaller min moves that grid unless the shift is whole steps.
  it.each([
    [5, 0, 1, true], [0, -5, 1, true], [10, 4, 2, true], [10, 5, 2, false], [0, -1, 2, false], [0, -0.3, 0.1, true], [1, 0.5, 1, false],
  ])('number min %s -> %s with step %s is allowed: %s', (before, after, step, allowedChange) => {
    const prod = base()
    delete node(prod, 'bricks.hours.fields.holidayNoticeDays').default
    Object.assign(node(prod, 'bricks.hours.fields.holidayNoticeDays'), { min: before, step, max: 100 })
    const next = structuredClone(prod)
    node(next, 'bricks.hours.fields.holidayNoticeDays').min = after
    expect(diffSchema(prod, next).rejected.map((r) => r.kind)).toEqual(allowedChange ? [] : ['minOffGrid'])
  })

  describe('a new language on a site with routes', () => {
    const withIt = (route: Record<string, string>): Schema => {
      const next = base()
      next.locales = ['de', 'en', 'it']
      node(next, 'bricks.events').route = route
      return next
    }
    const old = () => ({ ...node(base(), 'bricks.events.route') }) as Record<string, string>

    it('may add the route of the new language', () => {
      const { rejected, changes } = diffSchema(base(), withIt({ ...old(), it: '/it/eventi/[slug]' }))
      expect(rejected).toEqual([])
      expect(changes.map((c) => c.kind)).toContain('routeAdded')
    })

    it.each([
      ['adds a route for a language that is not new', (r: Record<string, string>) => ({ ...r, fr: '/fr/e/[slug]', it: '/it/e/[slug]' }), 'routeChanged'],
      ['drops the route of an existing language', (r: Record<string, string>) => ({ de: r.de!, it: '/it/e/[slug]' }), 'routeRemoved'],
    ])('still refuses a release that %s', (_name, change, kind) => {
      expect(diffSchema(base(), withIt(change(old()))).rejected.map((r) => r.kind)).toEqual([kind])
    })
  })

  describe('a collection moves to another address (D192)', () => {
    const moved = (): Schema => {
      const next = base()
      node(next, 'bricks.events.route').de = '/termine/[slug]'
      return next
    }

    it('names the move as a change, per language', () => {
      const { rejected, changes } = diffSchema(base(), moved())
      expect(rejected).toEqual([])
      expect(changes.filter((c) => c.kind === 'routeMoved').map((c) => c.message)).toEqual(['Adressen ziehen von /veranstaltungen/[slug] nach /termine/[slug] um.'])
    })

    // Wrong behaviour caught: a release that leaves every old address of the collection dead or sends it to another
    // page; or one whose new pages never show, because a rule (of an earlier move the other way) answers before them.
    const rule = { from: '/veranstaltungen/:slug', to: '/termine/:slug' }
    it.each<[string, { from: string; to: string }[], string[]]>([
      ['no rule', [], ['routeNotRedirected']],
      ['a rule that carries the slug over', [rule], []],
      ['a rule with another parameter name and a slash at the end', [{ from: '/veranstaltungen/:page', to: '/termine/:page/' }], []],
      ['a rule that sends every old address to one page', [{ from: '/veranstaltungen/:slug', to: '/termine' }], ['routeNotRedirected']],
      ['a rule that an earlier rule hides', [{ from: '/veranstaltungen/*', to: '/' }, rule], ['routeNotRedirected']],
      ['the rule of an earlier move back, which makes a circle', [rule, { from: '/termine/:slug', to: '/veranstaltungen/:slug' }], ['routeRedirected']],
      ['a rule that sends the new addresses to one page', [rule, { from: '/termine/*', to: '/' }], ['routeRedirected']],
    ])('asks what the redirects do for the move: %s', (_name, redirects, kinds) => {
      const found = routeMoveProblems(base(), moved(), redirects)
      expect(found.map((r) => r.kind)).toEqual(kinds)
      for (const r of found) expect(r.fix?.trim()).toBeTruthy()
      if (kinds[0] === 'routeNotRedirected') expect(found[0]!.snippet).toContain("{ from: '/veranstaltungen/:slug', to: '/termine/:slug' },")
    })

    it('plan() refuses the move until the site file has the redirect', async () => {
      const state = { site: 'restaurant', schema: serializeSchema(restaurant), schemaRev: 1, contentRev: 1, migrations: [], entries: [] }
      const events = restaurant.bricks.events
      const input = { ...restaurant, bricks: { ...restaurant.bricks, events: { ...events, route: { ...events.route, de: '/termine/[slug]' } } } } as unknown as SiteInput
      expect((await plan(state, input)).rejected.map((r) => r.kind)).toEqual(['routeNotRedirected'])
      const withRule = await plan(state, { ...input, redirects: [{ from: '/veranstaltungen/:slug', to: '/termine/:slug' }] })
      expect(withRule.rejected).toEqual([])
      expect(withRule.candidate?.problems).toEqual([])
    })
  })

  it('plan() accepts a new language together with its routes', async () => {
    const state = { site: 'restaurant', schema: serializeSchema(restaurant), schemaRev: 1, contentRev: 1, migrations: [], entries: [] }
    const events = restaurant.bricks.events
    const input = {
      ...restaurant, locales: ['de', 'en', 'it'], pages: { ...restaurant.pages, home: { ...restaurant.pages.home, it: '/it' } },
      bricks: { ...restaurant.bricks, events: { ...events, route: { ...events.route, it: '/it/eventi/[slug]' } } },
    } as unknown as SiteInput
    const result = await plan(state, input)
    expect(result.rejected).toEqual([])
    expect(result.candidate?.problems).toEqual([])
  })
})

describe('9. value rules (F12)', () => {
  const errorsAt = async (brick: string, field: string, value: unknown) =>
    (await validate(base(), brick, { [field]: value }, { mode: 'patch', changed: new Set([field]) })).errors.filter((e) => e.path === field)

  it.each([['-----', false], ['+43 12', false], ['(((12)))', false], ['12345', true], ['+43 1 234 567', true]])('phone "%s" valid: %s', async (phone, valid) => {
    expect((await errorsAt('contact', 'phone', phone)).length === 0).toBe(valid)
  })

  it.each([['0000-01-01', false], ['1899-12-31', false], ['2200-01-01', false], ['9999-12-31', false], ['1900-01-01', true], ['2199-12-31', true], ['2026-10-09', true]])('date "%s" valid: %s', async (date, valid) => {
    expect((await errorsAt('notices', 'until', date)).length === 0).toBe(valid)
  })

  it('an optional formatted text stored as "" is left out of the bundle', () => {
    const contact = (email: string) => buildBundle({
      schema: base(), requestedLocale: 'de', files: () => undefined, schemaRev: 1, contentRev: 1,
      generatedAt: '2026-10-09T00:00:00.000Z', today: '2026-10-09',
      entries: { contact: [{ id: 'c1', data: { phone: '+43 1 234 567', email } }] },
    }).bricks.contact
    expect(contact('')).toEqual({ kind: 'single', data: { phone: '+43 1 234 567' }, fallback: [] })
    expect(contact('a@b.example')).toMatchObject({ data: { email: 'a@b.example' } })
  })
})

// Phase 13 (CONTENT.md): file bricks and their markdown field.
describe('file bricks', () => {
  const md = { body: f.markdown('Text') }
  const files = (fields: Fields, source?: 'files', body?: string) => site({}, { bricks: { docs: collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'Doku', source, body: body as never, fields: { title: f.text('Titel'), ...fields }, max: 50, order: 'manual' }) } })
  const list = (cell: Fields[string]) => ({ rows: f.list('Zeilen', { itemLabel: 'Zeile', fields: { cell }, max: 5 }) })

  it.each([
    ['body naming a text field', files(md, 'files', 'title'), 'docs.body: “title” is not a markdown field of this brick.'],
    ['markdown in a list of a file brick', files(list(f.markdown('Zelle')), 'files'), 'docs: in file bricks, markdown is only allowed as the text of the file, not in a list or a rows field.'],
  ])('%s is refused', (_, input, problem) => {
    expect(problemsOf(input)).toContain(problem)
  })

  // Wrong behaviour caught: the old rule "markdown only in file bricks" comes back and blocks editable Markdown in the platform.
  it.each([
    ['one markdown field in a file brick, named by body', files(md, 'files', 'body')],
    // A Markdown field beside the body is a block text in the front matter (D172).
    ['two markdown fields in a file brick', files({ ...md, intro: f.markdown('Intro') }, 'files', 'body')],
    ['a markdown field of a file brick without body', files(md, 'files')],
    ['markdown in a platform brick', files(md)],
    ['markdown in a list of a platform brick', files(list(f.markdown('Zelle')))],
  ])('%s is fine', (_, input) => {
    expect(problemsOf(input)).toEqual([])
  })

  // Wrong behaviour caught: a platform brick pointing at a file brick passed the check, and the platform later said
  // "docs does not exist" (found on rolfing).
  it.each([
    ['a ref field', { related: f.ref('Seite', { to: 'docs', optional: true }) }, 'notes.related'],
    ['a ref in a list row', { links: f.list('Links', { itemLabel: 'Link', fields: { page: f.ref('Seite', { to: 'docs' }) }, max: 5 }) }, 'notes.links.page'],
  ])('%s from a platform brick to a file brick is refused', (_, fields, path) => {
    const input = site({}, { bricks: {
      docs: collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'Doku', source: 'files', fields: { title: f.text('Titel'), ...md }, max: 50, order: 'manual' }),
      notes: collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'Notizen', fields: { title: f.text('Titel'), ...fields }, max: 50, order: 'manual' }),
    } })
    expect(problemsOf(input)).toContain(`${path}: points at “docs”, which comes from files; a brick on the platform can only point at platform bricks. Keep “docs” on the platform or move “notes” to files.`)
  })

  it('the platform never sees a file brick', async () => {
    const input = site({}, { bricks: { ...site().bricks, docs: collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'Doku', source: 'files', fields: { title: f.text('Titel'), ...md }, max: 50, order: 'manual' }) } })
    expect(Object.keys(platformSchema(serializeSchema(input)).bricks)).toEqual(['menu'])
    const state = { site: 'linde', schema: serializeSchema(site()), schemaRev: 1, contentRev: 1, migrations: [], entries: [] }
    expect((await plan(state, input)).schema.bricks.docs).toBeUndefined()
  })
})

describe('text field limits', () => {
  const field = (over: Record<string, unknown>) => site({ name: { ...f.text('Name'), ...over } as Fields[string] })

  it('an address may be longer than prose', () => {
    expect(problemsOf(field({ format: 'url', max: 2000 }))).toEqual([])
    expect(problemsOf(field({ max: 501 }))).toContain('menu.name: max at most 500.')
    expect(problemsOf(field({ format: 'url', max: 2001 }))).toContain('menu.name: max at most 2000.')
  })
})

describe('markdown field rules', () => {
  const field = (over: Record<string, unknown>) => site({ body: { ...f.markdown('Text'), ...over } as Fields[string] })

  it.each([
    ['an unknown profile', { profile: 'huge' }, 'menu.body: profile must be inline, basic, rich, page.'],
    ['a max above 500000', { max: 500001 }, 'menu.body: max at most 500000.'],
    ['a default', { default: { de: 'Hallo' } }, 'menu.body: markdown cannot have a default.'],
  ])('%s is refused', (_, over, problem) => {
    expect(problemsOf(field(over))).toContain(problem)
  })

  it.each([{ profile: 'inline' }, { profile: 'page', max: 500000 }, {}])('%j is fine', (over) => {
    expect(problemsOf(field(over))).toEqual([])
  })

  it('a value is a Markdown string, not a parsed tree', async () => {
    const schema = serializeSchema(field({}))
    const check = async (body: unknown) => (await validate(schema, 'menu', { name: { de: 'A' }, body: { de: body } }, { mode: 'create' })).errors.map((i) => i.code)
    expect(await check('## Hallo')).toEqual([])
    expect(await check({ nodes: [['p', {}, 'Hallo']] })).toEqual(['TYPE'])
  })
})

// Wrong behaviour caught: a site whose config (or stored schema, from 0.12 or older) still says `drafts` cannot be
// checked or released after the option was removed (SPEC 15: every collection keeps changes until published).
describe('drafts, no option since 0.13', () => {
  const menu = { ...collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', fields: { name: f.text('Name', { max: 120 }) }, max: 20, order: 'manual' }), drafts: false }
  it('a config that still says drafts passes the check, and its schema leaves the key out', () => {
    const input = site({}, { bricks: { menu: menu as never } })
    expect(problemsOf(input)).toEqual([])
    expect(serializeSchema(input).bricks.menu).not.toHaveProperty('drafts')
  })

  it('a stored schema with drafts passes checkSchema', () => {
    const stored = serializeSchema(site({}, { bricks: { menu: menu as never } }))
    ;(stored.bricks.menu as { drafts?: boolean }).drafts = false
    expect(checkSchema(stored, statusRules)).toEqual([])
  })
})

describe('week tokens', () => {
  const withPrefill = (prefill: Record<string, unknown>) => site({}, {
    bricks: { lunch: single({ label: 'Mittag', fields: { weekOf: f.date('Woche'), handle: f.text('Instagram', { translate: false, max: 40 }) }, tasks: [{ id: 'w', label: 'Woche', kind: 'edit', fields: ['weekOf'], prefill: prefill as never }] }) },
  })
  // Wrong behaviour caught: a mistyped token or a token on a text field is stored as literal text, so the form starts
  // with an empty date or a date in a text; a plain text starting with @ (a handle) is refused as an unknown token.
  it.each([
    [{ handle: '@linde' }, []],
    [{ weekOf: '@thisWeek' }, ['lunch.w.prefill.weekOf: unknown token “@thisWeek” (known: @today).']],
    [{ weekOf: 'tomorrow' }, ['lunch.w.prefill.weekOf: “Woche” is not a valid date.']],
    [{ handle: '@today' }, ['lunch.w.prefill.handle: “@today” needs a date field.']],
    [{ nope: 'x' }, ['lunch.w.prefill.nope: the field is missing.']],
  ])('prefill %j', (prefill, problems) => {
    expect(problemsOf(withPrefill(prefill))).toEqual(problems)
  })

  // Wrong behaviour caught: the week is not stored on the schema, so server, Studio and site disagree about the first day.
  it('stores the week as the site states it, and none when it states none', () => {
    expect(serializeSchema(site({}, { week: { firstDay: 'su', workdays: ['su', 'mo', 'tu', 'we', 'th', 'fr'] } })).week).toEqual({ firstDay: 'su', workdays: ['su', 'mo', 'tu', 'we', 'th', 'fr'] })
    expect('week' in serializeSchema(site({}, { week: undefined }))).toBe(false)
  })
})

describe('defaults in the stored form', () => {
  const stored = (fields: Fields, tasks?: unknown) => serializeSchema(site({}, { bricks: { menu: collection({ untranslated: 'fallback', label: 'Karte', listing: { title: Object.keys(fields)[0]! }, fields, max: 20, order: 'manual', tasks: tasks as never }) } })).bricks.menu!
  // Wrong behaviour caught: a plain default of a translatable field is stored as a string and fails the release check,
  // or a preset's `{ de, en }` text keeps locales the site does not have.
  it.each([
    ['a plain text is the main language', f.text('Name', { default: 'Linde' }), { de: 'Linde' }],
    ['texts per language keep the site locales', f.text('Name', { default: { de: 'Linde', en: 'Linden', fr: 'Tilleul' } }), { de: 'Linde', en: 'Linden' }],
    ['a text of other languages only is left out', f.text('Name', { default: { fr: 'Tilleul' } }), undefined],
    ['a text of the site locales without the main language is left out', f.text('Name', { default: { en: 'Linden' } }), undefined],
    ['a text that is not translated stays plain', f.text('Ort', { translate: false, default: 'Salzburg' }), 'Salzburg'],
    ['list rows store their texts per language', f.list('Tage', { itemLabel: 'Tag', max: 2, fields: { dish: f.text('Gericht') }, default: [{ _id: 'r000000001', dish: 'Suppe' }] }), [{ _id: 'r000000001', dish: { de: 'Suppe' } }]],
    ['a list with a row of other languages only is left out', f.list('Tage', { itemLabel: 'Tag', max: 2, fields: { dish: f.text('Gericht') }, default: [{ _id: 'r000000001', dish: { fr: 'Soupe' } }] }), undefined],
  ])('%s', (_name, field, expected) => {
    expect(stored({ field }).fields.field!.default).toEqual(expected)
  })

  it('stores prefilled texts the same way and keeps tokens', () => {
    const task = { id: 'add', label: 'Neu', kind: 'create', prefill: { name: { de: 'Ausgebucht', en: 'Booked out', it: 'Esaurito' }, day: '@today' } }
    expect(stored({ name: f.text('Name'), day: f.date('Tag') }, [task]).tasks![0]).toMatchObject({ prefill: { name: { de: 'Ausgebucht', en: 'Booked out' }, day: '@today' } })
  })

  // Wrong behaviour caught: a component prop's plain default was stored as written and failed the release check.
  it('stores component prop defaults the same way', () => {
    const components = defineComponents({ box: { kind: 'block', label: 'Box', describe: 'Box', props: { title: f.text('T', { optional: true, default: 'Hallo' }) } } })
    const input = site({}, { components })
    expect(serializeSchema(input).components!.box!.props.title!.default).toEqual({ de: 'Hallo' })
    expect(checkSite(input, statusRules)).toEqual([])
  })
})

describe('brick describe', () => {
  // Wrong behaviour caught: a per-language describe without the main language shows an empty text in the Studio.
  it('is checked like a label', () => {
    const input = site({}, { bricks: { menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', describe: { fr: 'Carte' }, fields: { name: f.text('Name', { max: 120 }) }, max: 20, order: 'manual' }) } })
    expect(problemsOf(input)).toEqual(['menu.describe: label needs a text in the main language “de” or in English.'])
  })
})

describe('showUntil', () => {
  const withShowUntil = (showUntil: unknown) => site({}, {
    bricks: { menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', fields: { name: f.text('Name', { max: 120 }), until: f.date('Bis', optional), when: f.daterange('Wann', optional) }, max: 20, order: 'manual', showUntil: showUntil as never }) },
  })
  // Wrong behaviour caught: an option name of the old `visible` shape is stored and every entry shows for ever.
  it.each([
    [{ field: 'until', plusDays: 6, thenDelete: true }, []],
    [{ field: 'when' }, []],
    [{ mode: 'until', field: 'until' }, ['menu.showUntil: unknown property “mode”.']],
    [{ field: 'until', days: 6 }, ['menu.showUntil: unknown property “days”.']],
    [{ field: 'name' }, ['menu.showUntil needs a date or daterange field.']],
    [{ field: 'until', plusDays: -1 }, ['menu.showUntil: plusDays must be a whole number from 0.']],
    [{ field: 'until', thenDelete: 'yes' }, ['menu.showUntil: thenDelete must be true or false.']],
    ['until', ['menu: showUntil must be an object { field, plusDays?, thenDelete? }.']],
  ])('%j', (showUntil, problems) => {
    expect(problemsOf(withShowUntil(showUntil))).toEqual(problems)
  })
})

describe('the weekly names before repeats', () => {
  // Wrong behaviour caught: a stored schema that still plans weeks the old way gets only "unknown key" or "unknown
  // token" (or passes), and the site owner does not learn that the weeks are one collection with `repeats` now.
  const soldOut = (schema: Schema) => node(schema, 'bricks.menu').tasks.find((t: { id: string }) => t.id === 'soldOut')
  it.each([
    ['the token @workWeek', (schema: Schema) => { soldOut(schema).prefill = { outOn: '@workWeek' } },
      "menu.soldOut.prefill.outOn: the token “@workWeek” is gone. Make the brick a collection with `repeats: { every: 'week', start: 'outOn', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }` and write this task as `{ id: 'soldOut', label, period: 'current' }`."],
    ['the token @nextWorkWeek', (schema: Schema) => { soldOut(schema).prefill = { outOn: '@nextWorkWeek' } },
      "menu.soldOut.prefill.outOn: the token “@nextWorkWeek” is gone. Make the brick a collection with `repeats: { every: 'week', start: 'outOn', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }` and write this task as `{ id: 'soldOut', label, period: 'next' }`."],
    ['plans', (schema: Schema) => { node(schema, 'bricks.menu').plans = { brick: 'hours', field: 'outOn' } },
      "menu.plans: a brick that plans the weeks of another is gone. Keep every week in one collection with `repeats: { every: 'week', start: '<date field>', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }` and the tasks `{ id: 'thisWeek', label, period: 'current' }` and `{ id: 'nextWeek', label, period: 'next' }`; remove plans and the single it planned."],
  ])('%s names the way to repeats', (_name, change, expected) => {
    const schema = base()
    change(schema)
    expect(checkSchema(schema, statusRules)).toEqual([expected])
  })
})

describe('status.plans, gone in slice 6', () => {
  const withHours = () => serializeSchema(defineWritten({
    name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, bricks: { hours: hoursPattern() },
  }))
  const statusProblems = (status: object) => {
    const schema = withHours()
    ;(schema.bricks.hours as { status: object }).status = status
    return checkSchema(schema, statusRules).filter((p) => p.includes('status'))
  }
  // Wrong behaviour caught: a stored model that still names hour plans gets "unknown key" (or passes), and the site does
  // not learn that a season is a dated change of the week now.
  it.each([
    ['the rule alone passes', { rule: 'opening-hours' }, []],
    ['plans names the way to a dated change of the week', { rule: 'opening-hours', plans: 'menu' }, [
      "hours: status.plans is gone: a season is a dated change of the week. Remove `plans` and the plans brick; write `timeline: { public: ['week', 'closed'] }` on the brick and a task with `when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' }`.",
    ]],
    ['another key names the one form left', { rule: 'opening-hours', other: 1 }, ["hours: status must be { rule: '<name>' }. Known rules: opening-hours."]],
  ])('%s', (_, status, expected) => {
    expect(statusProblems(status)).toEqual(expected)
  })
})

describe('planned, a brick key before dated changes', () => {
  // Wrong behaviour caught: a stored schema that still has `planned` gets only "unknown key" (or passes), and the site
  // owner does not learn that the field's plan now is a dated change with `timeline` and `when`.
  it('names the way to dated changes', () => {
    const schema = base()
    Object.assign(schema.bricks.menu!, { planned: { field: 'price', next: 'nextPrice', from: 'priceFrom' } })
    expect(checkSchema(schema, statusRules)).toEqual([
      "menu.planned: a planned change is a dated change now. Remove planned and its two fields, and write `timeline: { public: ['<field>'] }` on the brick and `when: { from: 'ask' }` on the task that changes the field.",
    ])
  })
})

describe('retired settings (slice 2)', () => {
  const withTasks = (over: Partial<SiteInput> = {}) => site({}, {
    bricks: { menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', fields: { name: f.text('Name', { max: 120 }) }, max: 20, order: 'manual', tasks: [{ id: 'add', label: 'Gericht hinzufügen', kind: 'create' }] }) },
    ...over,
  })

  it('the agents text stays out of the stored model', () => {
    const schema = serializeSchema(withTasks({ agents: { description: 'Karte' } }))
    expect('agents' in schema).toBe(false)
    expect(checkSchema(schema, statusRules)).toEqual([])
  })

  // Wrong behaviour caught: a new model from an older package still marks a task with needsApproval; the server ignores
  // the flag, and staff publish what the author meant to wait for a yes.
  it('a new model (an older package) that marks a task with needsApproval is refused with where the rule is now', () => {
    const old = serializeSchema(withTasks())
    Object.assign(old.bricks.menu!.tasks![0]!, { needsApproval: true })
    expect(checkSchema(old, statusRules)).toEqual(['menu.add: needsApproval is gone: whether a task waits for a yes comes from the roles. Remove needsApproval and list the task under withYes of a role in studio.roles.'])
  })

  // Ruling 8 (D145): the switch is on each assistant key. Wrong behaviour caught: a site file that still sets
  // agents.review is accepted, and its author believes every assistant write waits for a yes.
  it('the site file and a new model (an older package) refuse agents.review and say where the switch is now', () => {
    const gone = 'agents.review is gone: each assistant key has its own switch in the Studio, and a new key waits for a yes. Remove agents.review.'
    expect(checkSite(withTasks({ agents: { review: true } } as Partial<SiteInput>), statusRules)).toEqual([gone])
    const old = serializeSchema(site()) as Schema & { agents?: unknown }
    old.agents = { review: true }
    expect(checkSchema(old, statusRules)).toEqual([gone])
  })
})

describe('ref fields (SPEC 2.2)', () => {
  const withRef = (field: Record<string, unknown>) => {
    const s = base()
    node(s, 'bricks.menu.fields').side = { type: 'ref', label: 'Beilage', optional: true, ...field }
    return checkSchema(s, statusRules)
  }

  // Wrong behaviour caught: a ref to a missing brick or a single brick is released, so no entry could ever be picked.
  it.each([
    ['a collection brick', { to: 'menu' }, []],
    ['an unknown brick', { to: 'nope' }, ['menu.side: to must name a collection (“nope” does not exist).']],
    ['a single brick', { to: 'contact' }, ['menu.side: to must name a collection (“contact” is a single).']],
    ['max without multiple', { to: 'menu', max: 2 }, ['menu.side: max needs multiple.']],
    ['max 0', { to: 'menu', multiple: true, max: 0 }, ['menu.side: max must be greater than 0.']],
    ['multiple with max', { to: 'menu', multiple: true, max: 2 }, []],
  ])('ref to %s', (_name, field, expected) => {
    expect(withRef(field)).toEqual(expected)
  })
})

describe('showWhen', () => {
  it.each([
    [{ field: 'closed', not: true }, { closed: true }, false],
    [{ field: 'closed', not: true }, {}, true],
    [{ field: 'closed', is: true }, {}, false],
    [{ field: 'kind', is: 'event' }, { kind: 'event' }, true],
  ] as const)('%j with %j → %s', (showWhen, siblings, shown) => {
    expect(isShown(f.time('Von', { showWhen }), siblings)).toBe(shown)
  })
  it.each([
    [{ field: 'nope', is: true }, 'menu.from.showWhen: “nope” is not another field next to this one.'],
    [{ field: 'from', is: true }, 'menu.from.showWhen: “from” is not another field next to this one.'],
    [{ field: 'closed' }, 'menu.from.showWhen: needs `field` and one of `is` or `not`.'],
  ])('rejects %j', (showWhen, problem) => {
    const problems = problemsOf(site({ closed: f.boolean('Zu'), from: f.time('Von', { optional: true, showWhen: showWhen as never }) })); expect(problems, JSON.stringify(problems)).toContain(problem)
  })
})

describe('askAgainWhen', () => {
  const opts = [{ value: 'a', label: 'A' }]
  it.each([
    ['a missing field', 'nope'],
    ['itself', 'tags'],
    ['a non-text field', 'count'],
  ])('rejects %s', (_name, target) => {
    const problems = problemsOf(site({ count: f.number('Zahl', { min: 0, max: 9, step: 1 }), tags: f.choices('Tags', { options: opts, askAgainWhen: target }) }))
    expect(problems, JSON.stringify(problems)).toContain('menu.tags.askAgainWhen: must name a text field next to it.')
  })
  it('accepts a text sibling, also inside a list row', () => {
    const row = { dish: f.text('Gericht', { max: 100 }), tags: f.choices('Tags', { options: opts, askAgainWhen: 'dish' }) }
    expect(problemsOf(site({ note: f.longtext('Notiz'), tags: f.choices('Tags', { options: opts, askAgainWhen: 'note' }), rows: f.list('Zeilen', { itemLabel: 'Zeile', min: 0, max: 3, fields: row }) }))).toEqual([])
  })
  it('rejects a list-row target that is a field of the brick, not of the row', () => {
    const row = { tags: f.choices('Tags', { options: opts, askAgainWhen: 'name' }) }
    expect(problemsOf(site({ rows: f.list('Zeilen', { itemLabel: 'Zeile', min: 0, max: 3, fields: row }) }))).toContain('menu.rows.tags.askAgainWhen: must name a text field next to it.')
  })
})

describe('group and layout (display only)', () => {
  it('serializeSchema keeps them and the schema stays valid', () => {
    const input = site({ note: f.longtext('Notiz', { group: { de: 'Mehr', en: 'More' } }) }, {
      bricks: { menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', layout: 'tabs', fields: { name: f.text('Name', { group: 'Basis' }) }, max: 20, order: 'manual' }) },
    })
    const schema = serializeSchema(input)
    expect(schema.bricks.menu).toMatchObject({ layout: 'tabs', fields: { name: { group: 'Basis' } } })
    expect(checkSchema(schema, statusRules)).toEqual([])
  })
  it.each([
    ['empty group', { group: '' }, 'menu.note.group: label is empty.'],
    ['blank group in every language', { group: { de: ' ', en: '' } }, 'menu.note.group: label needs a text for each language.'],
    ['group that is a number', { group: 3 }, 'menu.note.group: label must be a text or an object with one text per language.'],
  ])('rejects %s', (_name, extra, problem) => {
    const problems = problemsOf(site({ note: f.longtext('Notiz', extra as never) })); expect(problems, JSON.stringify(problems)).toContain(problem)
  })
  it('rejects an unknown layout', () => {
    const input = site({}, { bricks: { menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', layout: 'columns' as never, fields: { name: f.text('Name') }, max: 20, order: 'manual' }) } })
    expect(problemsOf(input)).toContain('menu: layout must be “sections” or “tabs”.')
  })
})

describe('grants by area (SPEC 2.7)', () => {
  // Wrong behaviour caught: the Team page or the invite mail lists a right of a removed area or task as granted,
  // or lists areas in the order the owner ticked them instead of the site's.
  it('lists live bricks in schema order with their granted tasks, and drops grants of a retired brick or a removed task', () => {
    const schema = base()
    schema.bricks.events!.retired = true
    const groups = grantGroups(schema, ['menu.add', 'events.add', 'notices.add', 'menu.price', 'menu.gone', 'nobrick.add'])
    expect(groups.map((g) => [g.brick, labelOf(g.label, 'de', 'de'), g.tasks.map((t) => labelOf(t, 'de', 'de'))])).toEqual([
      ['notices', 'Hinweise', ['Hinweis hinzufügen']],
      ['menu', 'Speisekarte', ['Preis ändern', 'Gericht hinzufügen']],
    ])
  })
})

describe('roles (slice 2)', () => {
  /** The restaurant's stored model with these roles, written as they are stored (both lists always present). */
  const withRoles = (roles: Record<string, unknown>) => ({ ...base(), roles } as Schema)
  const role = (alone: string[] = [], withYes: string[] = []) => ({ label: 'Küche', alone, withYes })

  // Wrong behaviour caught: a role that names a brick or task the site does not have (a typo, a renamed task) is
  // stored and silently gives nothing; a reserved key would collide with the fixed roles; an item in both lists
  // leaves open whether it waits for a yes.
  it.each<[string, Record<string, unknown>, string[]]>([
    ['a brick and its tasks', { kitchen: role(['menu', 'lunch.thisWeek'], ['menu.price']) }, []],
    ['a role with no item (may only look)', { guest: role() }, []],
    ['an unknown brick', { kitchen: role(['drinks']) }, ['roles.kitchen.alone: “drinks” names no brick.']],
    ['an unknown task', { kitchen: role([], ['menu.wine']) }, ['roles.kitchen.withYes: “menu.wine” names no task of the brick “menu”.']],
    ['a task of an unknown brick', { kitchen: role(['drinks.add']) }, ['roles.kitchen.alone: “drinks.add” names no brick.']],
    ['three parts', { kitchen: role(['menu.price.x']) }, ['roles.kitchen.alone: “menu.price.x” is neither a brick nor a task (write “brick” or “brick.task”).']],
    // Ruling 17: the author thinks the role may change the contact details, but a brick with no task gives nothing.
    ['a brick with no task', { kitchen: role(['contact']) }, ['roles.kitchen.alone: “contact” has no task, so the role gets nothing there; give the brick a task, or remove the item.']],
    ['the same item in both lists', { kitchen: role(['menu.price'], ['menu.price']) }, ['roles.kitchen: “menu.price” is in alone and in withYes; keep it in one list.']],
    ['an item twice in one list', { kitchen: role(['menu', 'menu']) }, ['roles.kitchen.alone: “menu” is listed twice.']],
    ['the key owner', { owner: role() }, ['roles: “owner” is a fixed role; choose another key.']],
    ['the key admin', { admin: role() }, ['roles: “admin” is a fixed role; choose another key.']],
    ['the key staff', { staff: role() }, ['roles: “staff” is a fixed role; choose another key.']],
    ['an invalid key', { 'Küche': role() }, ['Invalid role name “Küche”.']],
    ['a missing label', { kitchen: { alone: [], withYes: [] } }, ['roles.kitchen.label: label must be a text or an object with one text per language.']],
    ['an unknown property', { kitchen: { ...role(), may: [] } }, ['roles.kitchen: unknown property “may”.']],
    ['a list that is no list', { kitchen: { label: 'Küche', alone: 'menu', withYes: [] } }, ['roles.kitchen.alone must be a list of “brick” or “brick.task”.']],
  ])('%s', (_, roles, problems) => {
    expect(checkSchema(withRoles(roles), statusRules)).toEqual(problems)
  })

  // Review R1. Wrong behaviour caught: the platform model keeps role items on bricks that live in files, so a site whose
  // roles name such bricks is refused at its first push; or it drops a role that is left with no item, or an item on a
  // Studio brick.
  it('the platform model leaves out the items on bricks that live in files, in both forms, and keeps every role', () => {
    const schema = withRoles({ kitchen: role(['menu', 'lunch.thisWeek'], ['menu.price']), service: role(['menu.soldOut']) })
    schema.bricks.menu!.source = 'files'
    expect(platformSchema(schema).roles).toEqual({ kitchen: role(['lunch.thisWeek']), service: role() })
    expect(checkSchema(platformSchema(schema), statusRules)).toEqual([])
  })

  // Wrong behaviour caught: a role written without one of its lists is stored with a hole the server must guess; a
  // site without roles gets a `roles` key and so a changed contract.
  it('stores both lists of every role, and no key for a site without roles', () => {
    const menu = collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', fields: { name: f.text('Name') }, max: 20, order: 'manual', tasks: [{ id: 'add', label: 'Neu', kind: 'create' }] })
    const schema = serializeSchema(site({}, { bricks: { menu }, roles: { kitchen: { label: 'Küche', alone: ['menu'] }, guest: { label: { de: 'Gast', en: 'Guest' } } } }))
    expect(schema.roles).toEqual({ kitchen: { label: 'Küche', alone: ['menu'], withYes: [] }, guest: { label: { de: 'Gast', en: 'Guest' }, alone: [], withYes: [] } })
    expect(checkSchema(schema, statusRules)).toEqual([])
    expect('roles' in serializeSchema(site())).toBe(false)
  })

  // Wrong behaviour caught: a release that adds, removes or changes a role is refused as an unknown change, or goes
  // through without a line in the plan.
  it('a change of roles is allowed, with one line per role in the plan', () => {
    const prod = withRoles({ kitchen: role(['menu']), service: role(['menu.soldOut']) })
    const next = withRoles({ kitchen: role(['menu'], ['lunch']), host: role(['notices']) })
    const diff = diffSchema(prod, next)
    expect(diff.rejected).toEqual([])
    expect(diff.changes.filter((c) => c.kind === 'roles').map((c) => [c.path, c.message])).toEqual([
      ['roles.kitchen', 'Rolle „kitchen“ geändert.'],
      ['roles.service', 'Rolle „service“ entfernt.'],
      ['roles.host', 'Rolle „host“ hinzugefügt.'],
    ])
  })

  // Wrong behaviour caught: a `brick.task` item does not win over its `brick` item, so "the menu alone, the price
  // with a yes" lets the price go out directly (or the reverse makes every menu task wait); a task added to a brick
  // later is not covered by the brick item; a retired brick or an unknown key still gives tasks (fail open).
  it.each<[string, Record<string, unknown>, string, string[], string[]]>([
    ['a brick gives every task of it', { kitchen: role(['lunch']) }, 'kitchen', ['lunch.thisWeek', 'lunch.nextWeek'], []],
    ['a task item alone', { service: role(['menu.soldOut']) }, 'service', ['menu.soldOut'], []],
    ['the brick alone, one task with a yes', { kitchen: role(['menu'], ['menu.price']) }, 'kitchen',
      ['menu.soldOut', 'menu.edit', 'menu.price', 'menu.season', 'menu.add', 'menu.remove', 'menu.offer'], ['menu.price']],
    ['the brick with a yes, one task alone', { kitchen: role(['menu.soldOut'], ['menu']) }, 'kitchen',
      ['menu.soldOut', 'menu.edit', 'menu.price', 'menu.season', 'menu.add', 'menu.remove', 'menu.offer'], ['menu.edit', 'menu.price', 'menu.season', 'menu.add', 'menu.remove', 'menu.offer']],
    ['a role with no item', { guest: role() }, 'guest', [], []],
    ['a key the model does not have', { kitchen: role(['menu']) }, 'staff', [], []],
    ['owner is no role key', { kitchen: role(['menu']) }, 'owner', [], []],
    ['a retired brick gives nothing', { kitchen: role(['events', 'notices.add']) }, 'kitchen', ['notices.add'], []],
  ])('roleTasks: %s', (_, roles, key, held, withYes) => {
    const schema = withRoles(roles)
    schema.bricks.events!.retired = true
    expect(roleTasks(schema, key)).toEqual({ held, withYes })
  })

  it('roleTasks of a model without roles gives nothing', () => {
    const model = base()
    delete model.roles
    expect(roleTasks(model, 'kitchen')).toEqual({ held: [], withYes: [] })
  })

  // Wrong behaviour caught: the screens say "alone" for a task that waits for a yes (or the reverse), a brick held
  // whole hides its tasks behind its label, or a key without a role reads as if it held something.
  it.each<[string, Record<string, unknown>, string, string[], string[]]>([
    ['a brick alone, one of its tasks with a yes', { kitchen: role(['menu'], ['menu.price']) }, 'kitchen',
      ['Speisekarte: Gericht heute aus, Gericht bearbeiten, Saisongericht, Gericht hinzufügen, Gericht entfernen, Aktionspreis'], ['Speisekarte: Preis ändern']],
    ['a brick with a yes prints every task', { kitchen: role([], ['lunch']) }, 'kitchen', [], ['Mittagsmenü: Mittagsmenü dieser Woche, Nächste Woche eintragen']],
    ['two bricks alone, in schema order', { kitchen: role(['lunch', 'notices.add']) }, 'kitchen', ['Hinweise: Hinweis hinzufügen', 'Mittagsmenü: Mittagsmenü dieser Woche, Nächste Woche eintragen'], []],
    ['a key the model does not have', { kitchen: role(['menu']) }, 'staff', [], []],
  ])('roleSummary: %s', (_, roles, key, alone, withYes) => {
    const de = (label: unknown) => (typeof label === 'string' ? label : (label as { de: string }).de)
    const lines = (groups: ReturnType<typeof roleSummary>['alone']) => groups.map((g) => `${de(g.label)}: ${g.tasks.map(de).join(', ')}`)
    const summary = roleSummary(withRoles(roles), key)
    expect([lines(summary.alone), lines(summary.withYes)]).toEqual([alone, withYes])
  })
})

describe('create task fields', () => {
  const dish = (fields: unknown, prefill?: unknown) => site({}, {
    bricks: {
      menu: collection({ untranslated: 'fallback',
        listing: { title: 'name' },
        label: 'Karte', max: 20, order: 'manual',
        fields: { name: f.text('Name', { max: 120 }), price: f.money('Preis'), slug: f.slug('Adresse', { from: 'name' }), onMenu: f.boolean('Auf der Karte', { optional: true, default: true }), note: f.text('Hinweis', { max: 20, optional: true }), old: f.text('Alt', { max: 20, optional: true }) },
        tasks: [{ id: 'add', label: 'Gericht hinzufügen', kind: 'create', fields: fields as never, ...(prefill ? { prefill: prefill as never } : {}) }],
      }),
    },
  })

  // Wrong behaviour caught: a create task that names a field the brick lacks, or skips a required field that has no
  // default, ships and every new entry then fails to save.
  it.each([
    ['a valid list', ['name', 'price'], undefined, []],
    ['an optional field left out', ['name', 'price', 'note'], undefined, []],
    ['an unknown field', ['name', 'price', 'nope'], undefined, ['menu.add.fields: “nope” is not a field of this brick.']],
    ['a required field left out', ['name'], undefined, ['menu.add.fields: “price” is required and has no default, so the task must ask for it.']],
    ['the slug', ['name', 'price', 'slug'], undefined, ['menu.add.fields: “slug” is the address and is made from “name”, so the task cannot ask for it.']],
    ['a required field that the prefill sets', ['name'], { price: { amount: 500 } }, []],
  ])('%s', (_name, fields, prefill, expected) => {
    expect(problemsOf(dish(fields, prefill))).toEqual(expected)
  })
})

describe('status (Today page status line)', () => {
  const set = (brick: string, status: unknown) => (s: Schema) => { node(s, `bricks.${brick}`).status = status }
  // Wrong behaviour caught: a status naming a missing, retired or wrongly typed field passes the release check and the
  // Today page computes nothing (or throws) for it; or a valid status is refused.
  it.each<[string, (s: Schema) => void, string[]]>([
    ['next on a daterange', set('events', { next: 'when' }), []],
    ['age on a daterange', set('events', { age: 'when' }), []],
    ['missing on an optional field without a default', set('events', { missing: 'image' }), []],
    ['count on a collection with visible until', set('notices', { count: true }), []],
    ['the opening-hours rule on the hours single', set('hours', { rule: 'opening-hours' }), []],
    ['a rule Ginko does not know', set('hours', { rule: 'opening-times' }), ['hours: status.rule “opening-times” is no rule Ginko knows. Known rules: opening-hours.']],
    ['the old stored shape', set('hours', { hours: true }), ["hours: status must be { rule: '<name>' }. Known rules: opening-hours."]],
    ['a link of another form', set('hours', { rule: 1 }), ["hours: status must be { rule: '<name>' }. Known rules: opening-hours."]],
    ['next on a missing field', set('events', { next: 'date' }), ['events: status.next names “date”, which is not a field of the brick.']],
    ['age on a text field', set('events', { age: 'title' }), ['events: status.age needs a date or daterange field, “title” is a text field.']],
    ['missing on a required field', set('events', { missing: 'title' }), ['events: status.missing needs an optional field without a default, “title” is not.']],
    ['missing on an optional field with a default', (s) => { node(s, 'bricks.events.fields.soldOut').default = false; set('events', { missing: 'soldOut' })(s) }, ['events: status.missing needs an optional field without a default, “soldOut” is not.']],
    ['count without showUntil', set('menu', { count: true }), ['menu: status { count: true } needs showUntil.']],
    ['count that is not true', set('notices', { count: 1 }), ['notices: status.count must be true.']],
    ['two kinds at once', set('events', { next: 'when', age: 'when' }), ['events: status must be { next }, { count: true }, { missing } or { age }.']],
    ['a rule on a collection', set('events', { rule: 'opening-hours' }), ['events: status must be { next }, { count: true }, { missing } or { age }.']],
    ['next on a single', set('hours', { next: 'week' }), ["hours: status must be { rule: '<name>' }. Known rules: opening-hours."]],
    ['the rule on a single without its fields', set('contact', { rule: 'opening-hours' }), [['week', 'a rows field of weekdays'], ['closed', 'a boolean field'], ['exceptions', 'a list field'], ['holidays', 'a choice field']].map(([name, need]) => `contact: status.rule “opening-hours” needs the live field “${name}” (${need}).`)],
    ['the rule with closed of another type', (s) => { node(s, 'bricks.hours.fields.closed').type = 'text'; set('hours', { rule: 'opening-hours' })(s) }, ['hours: status.rule “opening-hours” needs the live field “closed” (a boolean field).']],
  ])('%s', (_name, mutate, expected) => {
    const s = base()
    mutate(s)
    const problems = checkSchema(s, statusRules).filter((p) => p.includes('status'))
    expect(problems).toEqual(expected)
  })

  // Wrong behaviour caught: the site config refuses a status the stored schema accepts, or loses it in serializeSchema.
  it('collection() and single() carry the status into the stored schema', () => {
    const input = site({ until: f.date('Bis', optional) }, {
      bricks: {
        menu: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'Karte', fields: { name: f.text('Name'), until: f.date('Bis', optional) }, max: 20, order: 'manual', showUntil: { field: 'until' }, status: { count: true } }),
      },
    })
    expect(serializeSchema(input).bricks.menu!.status).toEqual({ count: true })
    expect(problemsOf(input)).toEqual([])
  })
})
