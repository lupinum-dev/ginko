// Every label comes in German and English, so an English café owner sees English and an Austrian one German; the Austrian demo must keep its schema (`pnpm check:contracts`).
import { defineSite, extend } from '@lupinum/ginko'
import { checkSchema, serializeSchema } from '@lupinum/ginko/internal'
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { allergensEU, events, isLunchPlaceholder, gallery, hours, lunch, menu, notices } from '../../src/patterns/index.ts'

const siteWith = (bricks: Record<string, any>) =>
  defineSite({ studio: { id: 'cafe', bricks: 'all' }, name: 'Café', url: 'https://cafe.example', timeZone: 'Asia/Singapore', locales: ['en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, bricks })

describe('labels', () => {
  it('brick, field, task and option labels come in German and English, whatever the site locales are', () => {
    const schema = JSON.stringify(serializeSchema(siteWith({ hours: hours({ for: 'restaurant' }), lunch: lunch(), menu: menu() })))
    expect(schema).toContain('{"de":"Öffnungszeiten","en":"Opening hours"}')
    expect(schema).toContain('{"de":"Heute geschlossen","en":"Closed today"}')
    expect(schema).toContain('{"de":"Mittagsmenü","en":"Lunch menu"}')
    expect(schema).toContain('{"de":"Wochenplan","en":"Weekly hours"}')
    expect(schema).toContain('{"de":"Preis ändern","en":"Change a price"}')
  })
  it('the next-week task has both languages', () => {
    expect(JSON.stringify(serializeSchema(siteWith({ lunch: lunch() })))).toContain('{"de":"Nächste Woche eintragen","en":"Enter next week"}')
  })
  // Wrong behaviour caught: an English site stores the German placeholder, or a German one the English text.
  it('prefilled texts keep the site locales only', () => {
    const english = JSON.stringify(serializeSchema(siteWith({ lunch: lunch(), notices: notices({ for: 'restaurant' }) })))
    expect(english).toContain('{"en":"To be announced"}')
    expect(english).toContain('{"en":"We are fully booked today."}')
    expect(english).not.toContain('Wird noch bekannt gegeben')
    const german = JSON.stringify(serializeSchema({ ...siteWith({ lunch: lunch(), notices: notices({ for: 'restaurant' }) }), locales: ['de'] }))
    expect(german).toContain('{"de":"Heute sind wir ausgebucht."}')
    expect(german).not.toContain('To be announced')
    // A main locale the bricks have no text for: the prefilled texts are left out, not stored without the main language,
    // even when the site has both of the bricks' languages as well.
    const swiss = serializeSchema({ ...siteWith({ lunch: lunch(), notices: notices({ for: 'restaurant' }) }), locales: ['fr', 'de', 'en'], timeZone: 'Europe/Zurich' })
    expect(swiss.bricks.lunch!.fields.days!.default).toBeUndefined()
    expect(checkSchema(swiss, statusRules)).toEqual([])
  })
  it('a Spanish site built from the restaurant bricks passes checkSchema (labels fall back to English)', () => {
    const site = defineSite({
      studio: { id: 'cafe', bricks: 'all' }, name: 'Café', url: 'https://cafe.example', timeZone: 'Europe/Madrid', locales: ['es'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
      bricks: { hours: hours({ for: 'restaurant' }), notices: notices({ for: 'restaurant' }), lunch: lunch(), menu: menu(), events: events({ for: 'restaurant' }), gallery: gallery() },
      entries: { events: '/eventos/[slug]' },
    })
    expect(checkSchema(serializeSchema(site), statusRules)).toEqual([])
  })
})

// Wrong behaviour caught (slice 2): a site file of before keeps `lunch({ needsApproval: true })`, the option is ignored,
// and the kitchen's weeks go online without the owner's yes.
it('lunch({ needsApproval }) stops and says to write the yes in a role', () => {
  expect(() => lunch({ needsApproval: true } as never)).toThrow("lunch({ needsApproval }) is gone: whether a week waits for a yes comes from the roles. Remove the option and write withYes: ['lunch'] in a role of studio.roles.")
})

describe('allergens', () => {
  const fieldsOf = (bricks: Record<string, any>) => JSON.stringify(serializeSchema(siteWith(bricks)))
  it('"none" leaves the field out of menu and lunch, and the schema is valid', () => {
    const site = siteWith({ menu: menu({ allergens: 'none' }), lunch: lunch({ allergens: 'none' }), notices: notices({ for: 'restaurant' }) })
    expect(JSON.stringify(serializeSchema(site))).not.toMatch(/llergen/)
    expect(checkSchema(serializeSchema(site), statusRules)).toEqual([])
  })
  it('a custom list replaces the EU codes', () => {
    const json = fieldsOf({ menu: menu({ allergens: [{ value: 'nut', label: 'Nuts' }] }) })
    expect(json).toContain('"Nuts"')
    expect(json).not.toContain('Gluten')
  })
  // Wrong behaviour caught: an edited dish keeps its old allergens without anyone being asked.
  it('lunch and menu allergens are asked again when the dish changes', () => {
    const schema = serializeSchema(siteWith({ menu: menu(), lunch: lunch(), notices: notices({ for: 'restaurant' }) }))
    expect((schema.bricks.lunch!.fields.days as any).of.allergens.askAgainWhen).toBe('dish')
    expect((schema.bricks.menu!.fields.allergens as any).askAgainWhen).toBe('name')
  })
  it('the default keeps the 14 EU codes', () => {
    expect(fieldsOf({ menu: menu() })).toContain('{"de":"B Krebstiere","en":"B Crustaceans"}')
    expect(fieldsOf({ menu: menu() })).toContain('A Gluten')
    expect(allergensEU).toHaveLength(14)
  })
})

describe('patterns', () => {
  // Wrong behaviour caught: a restaurant brick is a stored brick again, so `extend` refuses it and a site cannot add a preview.
  it('extend changes a restaurant brick, and the rest of the brick stays as it was', () => {
    const plain = serializeSchema(siteWith({ menu: menu() })).bricks.menu!
    const extended = serializeSchema(siteWith({ menu: extend(menu(), { preview: 'menu' }) })).bricks.menu!
    expect(extended).toEqual({ ...plain, preview: 'menu' })
  })
  // Wrong behaviour caught: a brick the site keeps in files is stored as a platform brick (or the other way round).
  it('studio.bricks says where a restaurant brick lives', () => {
    const site = defineSite({ studio: { id: 'cafe', bricks: ['menu'] }, name: 'Café', url: 'https://cafe.example', timeZone: 'Asia/Singapore', locales: ['en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, bricks: { menu: menu(), gallery: gallery() } })
    expect([site.bricks.menu.source, site.bricks.gallery.source]).toEqual([undefined, 'files'])
  })
})

// Slice 6: a closure, a season and "Gericht heute aus" are dated changes. Wrong behaviour caught: the hours keep a second
// list or a date field for closing, a season needs the plans brick, a closure cannot carry its reason, or the dish keeps a
// date that must be cleared by hand.
describe('the hours brick (slice 6)', () => {
  const stored = () => serializeSchema(siteWith({ hours: hours({ for: 'restaurant' }) })).bricks.hours!
  const tasks = () => (stored().tasks ?? []).map((t) => ({ id: t.id, label: (t as { label?: { de?: string } }).label?.de, fields: (t as { fields?: string[] }).fields, set: (t as { set?: object }).set, when: (t as { when?: object }).when }))

  it('closed is a switch that may be missing and is off by default; week and closed are public in the timeline', () => {
    const brick = stored()
    expect(brick.fields.closed).toMatchObject({ type: 'boolean', optional: true, default: false })
    expect(brick.timeline).toEqual({ public: ['week', 'closed'] })
    expect(brick.status).toEqual({ rule: 'opening-hours' })
    expect(Object.keys(brick.fields)).toEqual(['week', 'closed', 'exceptions', 'holidayNoticeDays', 'holidays'])
    expect(brick.fields.exceptions).toHaveProperty('of.reason')
    expect(brick.fields.exceptions).not.toHaveProperty('of.closed')
  })

  it('has the tasks of the paper, in order, and the ids of today kept', () => {
    expect(tasks()).toEqual([
      { id: 'closedToday', label: 'Heute geschlossen', fields: [], set: { closed: true }, when: { from: '@today', until: '@today', name: 'ask' } },
      { id: 'closure', label: 'Urlaub oder Ruhetag eintragen', fields: [], set: { closed: true }, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } },
      { id: 'season', label: 'Saisonzeiten eintragen', fields: ['week'], set: undefined, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } },
      { id: 'newHours', label: 'Neue Öffnungszeiten ab …', fields: ['week'], set: undefined, when: { from: 'ask' } },
      { id: 'holiday', label: 'Andere Zeiten an einzelnen Tagen', fields: ['exceptions', 'holidayNoticeDays'], set: undefined, when: undefined },
      { id: 'holidaySetting', label: 'Öffnungszeiten an Feiertagen', fields: ['holidays'], set: undefined, when: undefined },
    ])
    // English: a closure is not a "holiday" (in English that is the public holiday of the other task); new hours keep
    // the label Today already shows.
    const en = (id: string) => ((stored().tasks ?? []).find((t) => t.id === id) as { label?: { en?: string } } | undefined)?.label?.en
    expect([en('closure'), en('newHours')]).toEqual(['Enter closed days', 'New opening hours from …'])
  })

  it('passes checkSchema', () => {
    expect(checkSchema(serializeSchema(siteWith({ hours: hours({ for: 'restaurant' }) })), statusRules)).toEqual([])
  })
})

describe('the menu brick (slice 6)', () => {
  const stored = () => serializeSchema(siteWith({ menu: menu() })).bricks.menu!
  const task = (id: string) => (stored().tasks ?? []).find((t) => t.id === id)

  // Round Q-2. Wrong behaviour caught: "Gericht heute aus" never reaches the bundle's changes, so a page built yesterday
  // still shows yesterday's dish as out today.
  it('soldOut is a switch that may be missing and is off by default; the timeline has price and soldOut', () => {
    const brick = stored()
    expect(brick.fields.soldOut).toMatchObject({ type: 'boolean', optional: true, default: false })
    expect(brick.timeline).toEqual({ public: ['price', 'soldOut'] })
  })

  it('"Gericht heute aus" sets soldOut for today only; the seasonal dish is part of the brick', () => {
    expect(task('soldOut')).toMatchObject({ kind: 'edit', pick: true, fields: [], set: { soldOut: true }, when: { from: '@today', until: '@today' }, label: { de: 'Gericht heute aus' } })
    expect(task('soldOut')).not.toHaveProperty('prefill')
    expect(task('season')).toMatchObject({ kind: 'edit', pick: true, fields: [], set: { onMenu: true }, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' }, label: { de: 'Saisongericht' } })
    expect(checkSchema(serializeSchema(siteWith({ menu: menu() })), statusRules)).toEqual([])
  })

  // Wrong behaviour caught: a site that adds a task beside the brick's own needs a cast (the demo had one), so a wrong
  // field name in the added task is not caught. The added task's fields are typed; this test fails to compile without it.
  it('extend takes the brick\'s tasks and an added one without a cast', () => {
    const dishes = menu()
    const extended = extend(dishes, {
      tasks: [...(dishes.tasks ?? []), { id: 'offer', label: { de: 'Aktionspreis', en: 'Special price' }, fields: ['price'], when: { from: 'ask', until: 'ask' } }],
    })
    expect((serializeSchema(siteWith({ menu: extended })).bricks.menu!.tasks ?? []).map((t) => t.id)).toEqual([...(stored().tasks ?? []).map((t) => t.id), 'offer'])
  })
})

// Wrong behaviour caught: a fresh site's placeholder day shows an allergen line ("no allergens") for a dish nobody has named.
describe('isLunchPlaceholder', () => {
  it('is true for the placeholder in both languages and false for a real dish', () => {
    expect(isLunchPlaceholder('Wird noch bekannt gegeben')).toBe(true)
    expect(isLunchPlaceholder('To be announced')).toBe(true)
    expect(isLunchPlaceholder('Kürbissuppe')).toBe(false)
    expect(isLunchPlaceholder(undefined)).toBe(false)
  })
})
