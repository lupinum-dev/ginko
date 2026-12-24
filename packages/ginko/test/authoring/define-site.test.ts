// The form a site is written in ('@lupinum/ginko': defineSite, single, collection, extend, f) and the stored form it
// produces. Wrong behaviour these tests catch is named on each test.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { checkSite } from '../../src/core/index.ts'
import type { BrickValue } from '../../src/core/infer.ts'
import { collection, defineSite, extend, f, single } from '../../src/index.ts'
import * as stored from '../../src/internal.ts'
import { feedRoutes, prerenderRoutes } from '../../src/nuxt/prerender.ts'
import * as patterns from '../../src/patterns/index.ts'

const base = { name: 'Halden Pumps', url: 'https://halden.example', timeZone: 'Europe/Vienna', currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] } } as const

const services = collection({ untranslated: 'fallback',
  listing: { title: 'title' },
  label: 'Leistungen',
  item: 'Leistung',
  fields: {
    title: f.text('Titel', { max: 80 }),
    slug: f.slug('Adresse', { from: 'title' }),
    until: f.date('Gilt bis', { optional: true }),
    price: f.money('Preis'),
  },
  timeline: { public: ['price'] },
  showUntil: { field: 'until', plusDays: 2, thenDelete: true },
  status: { show: 'ending' },
  tasks: ['add', 'edit', { id: 'price', label: 'Preis ändern', fields: ['price'], when: { from: 'ask' } }, { id: 'editAll', label: 'Alles ändern' }, 'remove'],
})

describe('defineSite writes the stored form', () => {
  const site = defineSite({
    ...base,
    locales: ['de', 'en', 'it'],
    bricks: { services, home: single({ label: 'Startseite', fields: { title: f.text('Titel') }, tasks: ['edit'] }) },
    pages: { home: '/', contact: { de: '/kontakt', en: '/contact' } },
    entries: { services: { de: '/leistungen/[slug]', en: '/services/[slug]', it: '/servizi/[slug]' } },
    studio: { id: 'halden', url: 'https://cms.example.com', bricks: ['services'] },
    texts: { en: { services: { label: 'Services', item: 'a service', tasks: { price: 'Change a price' } } } },
  })

  // Wrong: a brick outside `studio.bricks` is stored as a Studio brick, so the owner gets a form for content in files.
  it('stores where each brick lives, the id and the Studio address', () => {
    expect(site.site).toBe('halden')
    expect(site.platform).toBe('https://cms.example.com')
    expect(site.bricks.services.source).toBeUndefined()
    expect(site.bricks.home.source).toBe('files')
  })

  // Wrong: a path of another language is stored without its prefix, so two languages answer on one address.
  it('adds the language prefix to every path but the main language', () => {
    expect(site.pages).toEqual({ home: { de: '/', en: '/en', it: '/it' }, contact: { de: '/kontakt', en: '/en/contact' } })
    expect(site.bricks.services.route).toEqual({ de: '/leistungen/[slug]', en: '/en/services/[slug]', it: '/it/servizi/[slug]' })
    // The stored form wants the page of an entry in every language (`checkSite`); here it is a type error.
    // @ts-expect-error `it` has no path
    const missing = () => defineSite({ ...base, locales: ['de', 'it'], bricks: { services }, entries: { services: { de: '/leistungen/[slug]' } } })
    expect(typeof missing).toBe('function')
  })

  // Wrong: the standard edit form lets the owner change the address of an entry (links break), or an own task gets
  // fields it did not name.
  it('makes the standard tasks, without the address in "edit"', () => {
    expect(site.bricks.services.tasks).toEqual([
      { id: 'add', label: { de: 'Leistung hinzufügen', en: 'Add a service' }, kind: 'create' },
      { id: 'edit', label: { de: 'Leistung bearbeiten', en: 'Edit a service' }, kind: 'edit', pick: true, fields: ['title', 'until', 'price'] },
      { id: 'price', label: { de: 'Preis ändern', en: 'Change a price' }, kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask' } },
      { id: 'editAll', label: 'Alles ändern', kind: 'edit', pick: true, fields: ['title', 'until', 'price'] },
      { id: 'remove', label: { de: 'Leistung entfernen', en: 'Remove a service' }, kind: 'remove' },
    ])
    expect(site.bricks.home.tasks).toEqual([{ id: 'edit', label: 'Startseite bearbeiten', kind: 'edit', fields: ['title'] }])
  })

  // Wrong (D123): `when` is lost on the way to the stored model or back, so the form never asks from which day; or an
  // add task takes it without a word.
  it('stores when of an edit task, reads it back, and refuses it on an add task', () => {
    expect(defineSite({ ...base, locales: ['de'], bricks: { services: stored.defOf(site.bricks.services) }, entries: { services: '/leistungen/[slug]' } }).bricks.services.tasks?.[2]).toMatchObject({ id: 'price', when: { from: 'ask' } })
    const add = collection({ listing: { title: 'title' }, label: 'News', max: 5, order: 'manual', fields: { title: f.text('Titel') }, tasks: [{ id: 'add', when: { from: 'ask' } }] })
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { add } })).toThrow('add.tasks.add: when is only for an edit task.')
  })

  // Wrong (slice 2): a site file of before keeps `needsApproval`, the flag is dropped without a word, and staff
  // publish what used to wait for a yes.
  // Review R5. Wrong: a preset made from a stored brick of before (`defOf`) drops the flag without a word, and the
  // tasks it meant to wait for a yes go out directly.
  it('defOf stops on a stored task that still says needsApproval', () => {
    const old = { ...site.bricks.services, tasks: [{ id: 'add', label: 'Neu', kind: 'create', needsApproval: true }] }
    expect(() => stored.defOf(old as never)).toThrow('needsApproval is gone: whether a task waits for a yes comes from the roles. Remove needsApproval and list the task under withYes of a role in studio.roles.')
  })

  it('refuses needsApproval on a task and says where the rule is now', () => {
    const news = collection({ listing: { title: 'title' }, label: 'News', max: 5, order: 'manual', fields: { title: f.text('Titel') }, tasks: [{ id: 'add', needsApproval: true } as never] })
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { news } })).toThrow('news.tasks.add: needsApproval is gone: whether a task waits for a yes comes from the roles. Remove needsApproval and list the task under withYes of a role in studio.roles.')
  })

  // Wrong: a `timeline` of the wrong shape crashes with a TypeError, or loses its unknown keys and passes, instead of
  // the schema check naming what is wrong.
  it.each([
    ['without public', {}, "news.timeline.public must list field names, such as `['price']`."],
    ['public as one name', { public: 'price' }, "news.timeline.public must list field names, such as `['price']`."],
    ['an unknown key', { public: ['price'], until: ['price'] }, 'news.timeline: unknown property “until”.'],
  ])('names a timeline %s', (_, timeline, message) => {
    const news = collection({ listing: { title: 'title' }, label: 'News', max: 5, order: 'manual', fields: { title: f.text('Titel'), price: f.money('Preis') }, timeline: timeline as never })
    expect(checkSite(defineSite({ ...base, locales: ['de'], bricks: { news } }), statusRules).filter((p) => p.includes('timeline'))).toEqual([message])
  })

  // Wrong (D129): a site file that still has `planned` fails with "unknown key" or passes, and its author does not learn
  // that a price for a day is a dated change now.
  it('tells a brick with planned how to move to dated changes', () => {
    const old = { ...services, planned: { field: 'price', next: 'nextPrice', from: 'priceFrom' } }
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { services: old }, entries: { services: '/leistungen/[slug]' } } as never)).toThrow(
      "services.planned: a planned change is a dated change now: remove `planned` and its two fields, write `timeline: { public: ['<field>'] }` on the brick and `when: { from: 'ask' }` on the task that changes the field.",
    )
  })

  // Wrong: a default or a renamed key is stored under another name or value than the stored form reads.
  it('stores the defaults and the renamed keys in the stored form', () => {
    const { max, order, showUntil, status, label, timeline } = site.bricks.services
    expect({ max, order, showUntil, status, label, timeline }).toEqual({
      max: 500, order: 'manual', showUntil: { field: 'until', plusDays: 2, thenDelete: true }, status: { count: true }, label: { de: 'Leistungen', en: 'Services' }, timeline: { public: ['price'] },
    })
    expect(checkSite(site, statusRules)).toEqual([])
  })

  // Checked by `tsc`: an entry of a brick with a line in `entries` has `url`; one without has none.
  it('types the page of an entry', () => {
    const url = (value: BrickValue<(typeof site)['bricks']['services']>): string => value.items[0]!.url
    expect(typeof url).toBe('function')
  })
})

describe('one entry per period in the written form (repeats)', () => {
  const repeats = { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false } as const
  const lunch = collection({ untranslated: 'fallback', label: 'Mittag', listing: { title: 'weekOf' }, repeats,
    fields: { weekOf: f.date('Woche ab'), dish: f.text('Gericht') },
    tasks: [{ id: 'thisWeek', label: 'Diese Woche', period: 'current', fields: ['dish'] }, 'edit'] })
  const site = defineSite({ ...base, locales: ['de'], bricks: { lunch, services }, entries: { services: '/leistungen/[slug]' } })

  // Wrong: the period task is stored as a standard task (the server would let it save any entry), or the brick gets the
  // default `max` that `repeats` forbids.
  it('stores the period task with its kind and no max', () => {
    const { repeats: stored, max, tasks } = site.bricks.lunch
    expect({ stored, max, task: tasks?.[0] }).toEqual({ stored: repeats, max: undefined, task: { id: 'thisWeek', label: 'Diese Woche', kind: 'period', period: 'current', fields: ['dish'] } })
    expect(checkSite(site, statusRules)).toEqual([])
  })

  // Checked by `tsc`: a page reads `current` and `next` of a brick with `repeats`, and of no other brick.
  it('types current and next', () => {
    const dish = (value: BrickValue<(typeof site)['bricks']['lunch']>) => [value.current?.data.dish, value.next?.id]
    // @ts-expect-error a brick without `repeats` has no current entry
    const none = (value: BrickValue<(typeof site)['bricks']['services']>) => value.current
    expect([typeof dish, typeof none]).toEqual(['function', 'function'])
  })
})

describe('the labels of the standard tasks', () => {
  const labelsOf = (locales: readonly [string, ...string[]], item: Parameters<typeof collection>[0]['item'], texts = {}) =>
    defineSite({ ...base, locales, texts, bricks: { faq: collection({ untranslated: 'fallback', listing: { title: 'question' }, label: 'FAQ', item, fields: { question: f.text('Frage') }, tasks: ['add', 'edit', 'remove'] }) } })
      .bricks.faq.tasks!.map((task) => task.label)

  // Wrong: Ginko changes the words the developer wrote (an added article, a lowered letter), so a label reads
  // "Add a the menu" or "Add faq", and the rule differs by language.
  it.each([
    [['en'], 'an event', {}, ['Add an event', 'Edit an event', 'Remove an event']],
    [['en'], 'the FAQ', {}, ['Add the FAQ', 'Edit the FAQ', 'Remove the FAQ']],
    [['en'], undefined, {}, ['Add an entry', 'Edit an entry', 'Remove an entry']],
    [['de'], undefined, {}, ['Eintrag hinzufügen', 'Eintrag bearbeiten', 'Eintrag entfernen']],
    [['de', 'fr', 'es'], 'Frage', { fr: { faq: { item: 'une question' } }, es: { faq: { item: 'una pregunta' } } }, [
      { de: 'Frage hinzufügen', fr: 'Ajouter une question', es: 'Añadir una pregunta' },
      { de: 'Frage bearbeiten', fr: 'Modifier une question', es: 'Editar una pregunta' },
      { de: 'Frage entfernen', fr: 'Retirer une question', es: 'Eliminar una pregunta' },
    ]],
    // A text for the task in the label file replaces the made label.
    [['de', 'fr'], 'Frage', { fr: { faq: { item: 'une question', tasks: { add: 'Poser une question' } } } }, [
      { de: 'Frage hinzufügen', fr: 'Poser une question' }, { de: 'Frage bearbeiten', fr: 'Modifier une question' }, { de: 'Frage entfernen', fr: 'Retirer une question' },
    ]],
    // A language Ginko has no words for gets no made text: the Studio shows the main language, not a mix of two.
    [['de', 'it'], 'Frage', { it: { faq: { item: 'domanda' } } }, [{ de: 'Frage hinzufügen' }, { de: 'Frage bearbeiten' }, { de: 'Frage entfernen' }]],
  ] as const)('%j with item %j', (locales, item, texts, expected) => {
    expect(labelsOf(locales, item, texts)).toEqual(expected)
  })

  // Wrong: a single has no way to say its words, so English reads "Edit Home page".
  it('names the task of a single with its `item`, else with its label', () => {
    const home = (item?: string) => defineSite({ ...base, locales: ['en'], bricks: { home: single({ label: 'Home page', item, fields: { title: f.text('Title') }, tasks: ['edit'] }) } }).bricks.home.tasks![0]!.label
    expect(home('the home page')).toBe('Edit the home page')
    expect(home()).toBe('Edit Home page')
  })
})

describe('label files', () => {
  const contact = single({
    label: 'Kontakt',
    fields: {
      street: f.text('Straße', { group: 'Adresse' }),
      city: f.text('Ort', { group: 'Adresse', hint: 'Mit Postleitzahl.' }),
      kind: f.choice('Art', { options: [{ value: 'shop', label: 'Laden' }, { value: 'office', label: 'Büro' }] }),
      facts: f.list('Fakten', { itemLabel: 'Fakt', fields: { text: f.text('Text') } }),
    },
  })

  // Wrong: a group heading must be translated once per field, or a translated text lands on the wrong part of a field.
  it('gives every text its other languages, a group heading once per brick', () => {
    const site = defineSite({
      ...base, locales: ['de', 'en'], bricks: { contact },
      texts: { en: { contact: { label: 'Contact', groups: { Adresse: 'Address' }, fields: {
        street: 'Street', city: { label: 'City', hint: 'With postcode.' }, kind: { label: 'Kind', options: { shop: 'Shop', office: 'Office' } },
        facts: { label: 'Facts', itemLabel: 'Fact', fields: { text: 'Text' } },
      } } } },
    })
    const { street, city, kind, facts } = site.bricks.contact.fields
    expect(street).toMatchObject({ label: { de: 'Straße', en: 'Street' }, group: { de: 'Adresse', en: 'Address' } })
    expect(city).toMatchObject({ label: { de: 'Ort', en: 'City' }, group: { de: 'Adresse', en: 'Address' }, hint: { de: 'Mit Postleitzahl.', en: 'With postcode.' } })
    expect(kind.options).toEqual([{ value: 'shop', label: { de: 'Laden', en: 'Shop' } }, { value: 'office', label: { de: 'Büro', en: 'Office' } }])
    expect(facts).toMatchObject({ label: { de: 'Fakten', en: 'Facts' }, itemLabel: { de: 'Fakt', en: 'Fact' }, of: { text: { label: { de: 'Text', en: 'Text' } } }, max: 50 })
  })

  // Wrong: a renamed field leaves its old translation behind without a word, and the Studio shows German to an
  // English editor.
  it('stops on a key that names nothing', () => {
    expect(() => defineSite({
      ...base, locales: ['de', 'en'], bricks: { contact },
      texts: { en: { contact: { groups: { Anschrift: 'Address' }, fields: { zip: 'Postcode', kind: { options: { cafe: 'Café' } } }, tasks: { edit: 'Edit' } }, team: { label: 'Team' } } },
    })).toThrow([
      'ginko.config.ts:',
      '- i18n/studio/en.json: team names no brick.',
      '- i18n/studio/en.json: contact.tasks.edit names no task.',
      '- i18n/studio/en.json: contact.zip names no field.',
      '- i18n/studio/en.json: contact.kind.options.cafe names no option.',
      '- i18n/studio/en.json: contact.groups.Anschrift names no group heading.',
    ].join('\n'))
  })
})

describe('a config or a brick in the form of 0.18', () => {
  // Wrong: a site of 0.18 gets a type error wall or a silent wrong model instead of what to change.
  it('stops and names the new keys', () => {
    const old = { ...base, site: 'halden', locales: ['de'], pages: {}, bricks: {} }
    expect(() => defineSite(old as never)).toThrow(/form of Ginko 0\.18[\s\S]*`studio: \{ id, url, bricks \}`/)
  })

  it('names the new place of a moved key', () => {
    const brick = collection({ untranslated: 'hide', listing: { title: 'title' }, label: 'News', fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }) }, ...({ source: 'files', route: { de: '/news/[slug]' }, status: { age: 'date' }, tasks: [{ id: 'write', label: 'Schreiben', kind: 'create' }] } as object) })
    expect(() => defineSite({ ...base, locales: ['de', 'en'], bricks: { news: brick }, entries: { news: '/news/[slug]' }, pages: { news: { de: '/news', en: '/en/news' } } })).toThrow([
      'ginko.config.ts:',
      '- news.source: where a brick lives is `studio.bricks` in the site file.',
      '- news.route: the address of an entry is `entries` in the site file.',
      '- news.tasks.write: write `kind: \'add\'`.',
      '- news.status: write `{ show: … }`, such as `{ show: \'next\', field: \'when\' }`.',
      '- pages.news.en: write the path without the language prefix (“/news”). Ginko adds “/en”.',
    ].join('\n'))
  })

  // Wrong: a brick of the stored form (Ginko 0.18, an old preset) passes without the checks of the written form, or
  // stops without saying what to write instead.
  it('refuses a brick made with the stored-form builders and names the way', () => {
    const news = stored.collection({ untranslated: 'fallback', label: 'News', listing: { title: 'title' }, max: 20, order: 'manual', fields: { title: stored.f.text('Titel'), slug: stored.f.slug('Adresse', { from: 'title' }) } })
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { news } as never, entries: { news: '/news/[slug]' } as never })).toThrow(
      "- bricks.news is a brick of the stored form (Ginko 0.18). Take its pattern from '@lupinum/ginko/patterns' or from the preset, or write it with `single` or `collection` of '@lupinum/ginko'.",
    )
  })

  // Wrong: `bricks: { faq: undefined }` (a conditional spread) throws a bare TypeError, or a string is called a brick
  // of the stored form.
  it('says that a value that is no object is not a brick', () => {
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { faq: undefined, news: 'news' } as never })).toThrow([
      'ginko.config.ts:',
      '- bricks.faq is not a brick. Write it with single(...) or collection(...), or call a pattern.',
      '- bricks.news is not a brick. Write it with single(...) or collection(...), or call a pattern.',
    ].join('\n'))
  })
})

describe('what the site file must say', () => {
  const news = collection({ untranslated: 'fallback', listing: { title: 'title' }, label: 'News', fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }) }, tasks: [{ id: 'write', label: 'Schreiben', kind: 'add' }] })

  // Wrong: a forgotten line in `entries` gives a site without the pages of its entries, and no message.
  it('asks for the page of a brick with an address field, or `null` for none', () => {
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { news } })).toThrow('- entries: “news” has an address field but no line here. Write `news: \'/news/[slug]\'` for a page per entry, or `news: null` for none.')
    const site = defineSite({ ...base, locales: ['de'], bricks: { news }, entries: { news: null } })
    expect(site.bricks.news.route).toBeUndefined()
    expect(site.bricks.news.tasks).toEqual([{ id: 'write', label: 'Schreiben', kind: 'create' }])
  })

  // Wrong: a second tree made by the same pattern (a second documentation) keeps a parent field that points at the
  // first brick, so the site must repeat its key in the pattern's options, or the Studio offers the other brick's pages.
  it('points a tree parent written with OWN_BRICK at its own brick, and still refuses one that names another brick', () => {
    const tree = (to: string) => collection({ untranslated: 'fallback', label: 'Pages', listing: { title: 'title' }, tree: { parent: 'parent' }, fields: { title: f.text('Title'), parent: f.ref('Parent', { to, optional: true }) } })
    const site = defineSite({ ...base, locales: ['en'], bricks: { guide: tree(stored.OWN_BRICK), handbook: tree(stored.OWN_BRICK) } })
    expect([site.bricks.guide.fields.parent.to, site.bricks.handbook.fields.parent.to]).toEqual(['guide', 'handbook'])
    const wrong = defineSite({ ...base, locales: ['en'], bricks: { guide: tree(stored.OWN_BRICK), handbook: tree('guide') } })
    expect(checkSite(wrong, statusRules)).toContainEqual(expect.stringContaining('handbook.tree.parent'))
  })

  // Wrong: a ready-made brick given without its call stops with "Cannot convert undefined or null to object".
  it('names a brick function that was not called', () => {
    const notices = () => news
    expect(() => defineSite({ ...base, locales: ['de'], bricks: { notices } as never })).toThrow('- bricks.notices is a function. Call it: `notices: notices()`.')
    expect(() => extend(notices as never, {})).toThrow(/is a function\. Call it/)
  })
})

describe('extend', () => {
  const jobs = collection({ untranslated: 'fallback',
    listing: { title: 'title' },
    label: 'Stellen', item: 'Stelle',
    fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }), until: f.date('Bewerbung bis', { optional: true }) },
    showUntil: 'until', status: { show: 'ending' }, tasks: ['add', 'edit', 'remove'],
  })

  // Wrong: a changed ready-made brick loses a stored name of the original (a release refuses that), or a new task
  // cannot name the added field.
  it('adds fields and replaces label, tasks and the Today line', () => {
    const own = extend(jobs, {
      label: 'Jobs',
      fields: { team: f.text('Team', { optional: true }) },
      tasks: ['add', { id: 'team', label: 'Team ändern', fields: ['team'] }],
      status: { show: 'missing', field: 'team' },
    })
    const site = defineSite({ ...base, locales: ['de'], bricks: { jobs: own }, entries: { jobs: '/jobs/[slug]' } })
    expect(Object.keys(site.bricks.jobs.fields)).toEqual(['title', 'slug', 'until', 'team'])
    expect(site.bricks.jobs).toMatchObject({ label: 'Jobs', status: { missing: 'team' }, showUntil: { field: 'until' } })
    expect(site.bricks.jobs.tasks!.map((task) => task.id)).toEqual(['add', 'team'])
    // The original is not changed.
    expect(Object.keys(jobs.fields)).toEqual(['title', 'slug', 'until'])
    // @ts-expect-error a task of the changed brick names a field that neither the brick nor the change has
    extend(jobs, { tasks: [{ id: 'x', label: 'X', fields: ['salary'] }] })
  })

  // Wrong: a site cannot change what a pattern states about its list rows or a missing translation (basics `people`
  // sets `untranslated` from `route`), so it keeps the pattern's choice or has to copy the whole brick.
  it('replaces listing and untranslated of a collection', () => {
    const own = extend(jobs, { listing: { title: 'title', detail: 'until' }, untranslated: 'hide' })
    const site = defineSite({ ...base, locales: ['de', 'en'], bricks: { jobs: own }, entries: { jobs: '/jobs/[slug]' } })
    expect(site.bricks.jobs).toMatchObject({ listing: { title: 'title', detail: 'until' }, untranslated: 'hide' })
    // @ts-expect-error listing.title names a field the brick does not have
    extend(jobs, { listing: { title: 'salary' } })
  })

  it('refuses to replace a field, and a brick that was not made with this entry', () => {
    expect(() => extend(jobs, { fields: { title: f.longtext('Titel') } })).toThrow('extend: the brick already has the field title.')
    const old = stored.single({ label: 'Alt', fields: { title: stored.f.text('Titel') } })
    expect(() => extend(old as never, {})).toThrow(/made with `single` or `collection`/)
  })
})

describe('the id of a site without a Studio', () => {
  // Wrong behaviour caught: the id from the name keeps hyphens at its ends, or starts with a digit (K2, no regex there).
  it.each([
    ['Halden Pumps', 'halden-pumps'],
    ['  -Café Linde!- ', 'cafe-linde'],
    ['1. FC Linde', 'site-1-fc-linde'],
  ])('%j is %j', (name, expected) => {
    expect(defineSite({ ...base, name, locales: ['de'], bricks: {} }).site).toBe(expected)
  })
})

describe('roles in the site file (slice 2)', () => {
  const site = (roles: Record<string, unknown>) => defineSite({
    ...base,
    locales: ['de', 'en'],
    bricks: { services },
    pages: { home: '/' },
    entries: { services: '/leistungen/[slug]' },
    studio: { id: 'halden', bricks: 'all', roles: roles as never },
  })

  // Wrong behaviour caught: `studio.roles` is dropped with the rest of `studio`, so the stored model has no roles and
  // every person with a role can do nothing.
  it('stores the roles of `studio` with both lists', () => {
    const written = site({ office: { label: 'Büro', alone: ['services'], withYes: ['services.editAll'] }, guest: { label: 'Gast' } })
    expect(stored.serializeSchema(written).roles).toEqual({ office: { label: 'Büro', alone: ['services'], withYes: ['services.editAll'] }, guest: { label: 'Gast', alone: [], withYes: [] } })
    expect(checkSite(written, statusRules).filter((p) => p.startsWith('roles'))).toEqual([])
  })

  // Wrong behaviour caught: a role that names a brick the site does not have passes the type check and the build.
  it('names a brick of the site only', () => {
    // @ts-expect-error `drinks` is no brick of this site.
    defineSite({ ...base, locales: ['de'], bricks: { services }, pages: { home: '/' }, entries: { services: '/l/[slug]' }, studio: { id: 'halden', bricks: 'all', roles: { office: { label: 'Büro', alone: ['drinks'] } } } })
    expect(checkSite(site({ office: { label: 'Büro', alone: ['drinks'] } }), statusRules)).toContain('roles.office.alone: “drinks” names no brick.')
  })
})

describe('feeds', () => {
  const blog = { ...base, locales: ['en', 'de'], bricks: { posts: patterns.posts({ authors: 'authors' }), authors: patterns.authors(), changelog: patterns.changelog(), services }, entries: { posts: '/news/[slug]', services: null } } as const

  // Wrong behaviour caught: a feed served without the language prefix, or a feed that a static build never writes.
  it('resolves each language’s address with its prefix, and a static build prerenders it', () => {
    const site = defineSite({ ...blog, pages: { home: '/' }, feeds: { posts: { en: '/news/rss.xml', de: '/aktuelles/rss.xml' }, changelog: '/changelog/rss.xml' } })
    expect(feedRoutes(site)).toEqual({
      '/news/rss.xml': { brick: 'posts', locale: 'en', title: 'title', date: 'date', description: 'description', authors: 'authors' },
      '/de/aktuelles/rss.xml': { brick: 'posts', locale: 'de', title: 'title', date: 'date', description: 'description', authors: 'authors' },
      '/changelog/rss.xml': { brick: 'changelog', locale: 'en', title: 'version', date: 'date', description: 'body' },
      '/de/changelog/rss.xml': { brick: 'changelog', locale: 'de', title: 'version', date: 'date', description: 'body' },
    })
    const schema = { locales: ['en', 'de'], pages: {} } as unknown as Parameters<typeof prerenderRoutes>[0]
    const off = { robots: false, sitemap: false, llms: false, llmsFull: false, markdown: false }
    expect(prerenderRoutes(schema, {}, [], off, Object.keys(feedRoutes(site)))).toEqual(expect.arrayContaining(['/news/rss.xml', '/de/aktuelles/rss.xml', '/changelog/rss.xml', '/de/changelog/rss.xml']))
  })

  // Wrong behaviour caught: a feed of a collection that says nothing about its items builds and serves empty titles.
  it('refuses a feed of a collection without `feed`, as a type error and at build', () => {
    // @ts-expect-error `services` has no `feed`
    expect(() => defineSite({ ...blog, feeds: { services: '/services/rss.xml' } })).toThrow('feeds.services: the brick has no `feed`.')
  })

  // Wrong behaviour caught: an entry without a date is served with `<pubDate>Invalid Date</pubDate>`.
  it('refuses a feed whose date field is optional', () => {
    const notes = collection({ label: 'Notes', item: 'Note', listing: { title: 'title' }, fields: { title: f.text('Title'), day: f.date('Day', { optional: true }) }, feed: { title: 'title', date: 'day' } })
    expect(() => defineSite({ ...blog, bricks: { ...blog.bricks, notes }, feeds: { notes: '/notes/rss.xml' } })).toThrow('notes.feed.date: “day” is optional, and every item of a feed needs a date.')
  })

  // Wrong behaviour caught: `feed` or `feeds` stored, so a release diff, the platform or a contract would carry them.
  it('stores neither `feeds` nor `feed`, here or in a published contract', () => {
    const site = defineSite({ ...blog, pages: { home: '/' }, feeds: { posts: '/news/rss.xml', changelog: '/changelog/rss.xml' } })
    const keysOf = (value: unknown): string[] => (value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)]) : [])
    expect(keysOf(stored.serializeSchema(site)).filter((k) => k === 'feed' || k === 'feeds')).toEqual([])
    const contracts = join(import.meta.dirname, '../../../../contracts')
    for (const name of readdirSync(contracts)) {
      const schema = JSON.parse(readFileSync(join(contracts, name, 'schema.json'), 'utf8')) as unknown
      expect(keysOf(schema).filter((k) => k === 'feed' || k === 'feeds'), name).toEqual([])
    }
  })

  // Wrong behaviour caught: a site config written without defineSite that says `feeds` or `feed` loses them silently.
  it('refuses `feeds` and `feed` in a config written without defineSite', () => {
    const site = defineSite({ ...blog, pages: { home: '/' } })
    expect(checkSite({ ...site, feeds: { posts: '/news/rss.xml' } } as never, statusRules)).toContain('feeds.posts: write `feeds` in defineSite of @lupinum/ginko, which resolves it; a site config without defineSite has no feeds.')
    const posts = { ...site.bricks.posts, feed: { title: 'title', date: 'date' } }
    expect(checkSite({ ...site, bricks: { ...site.bricks, posts } } as never, statusRules)).toContain('posts: unknown property “feed”.')
  })
})
