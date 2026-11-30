// The values of a day in a bundle. `valuesOn` answers the item's own day and later days: a change for good that came
// at or before the bundle's day is already in `data`, so a day before cannot take it back. `shownBundle` brings a bundle
// from a cache up to the reader's day with that one function, so a page and a server route read today's values.
import { describe, expect, it } from 'vitest'
import {
  addDays, buildBundle, collection, dataOn, defineSite, f, keptChanges, serializeSchema, shownBundle, single, valuesOn,
  type Bundle, type BundleItem, type Change, type DatedItem, type Json,
} from '../../src/core/index.ts'

const menu = collection({
  label: 'Karte',
  fields: { name: f.text('Name', { max: 40 }), price: f.money('Preis', { min: 0 }) },
  listing: { title: 'name' },
  max: 50,
  order: 'manual',
  timeline: { public: ['price'] },
})
const hours = single({
  label: 'Zeiten',
  fields: { week: f.number('Woche', { min: 0, max: 99, step: 1 }), closed: f.boolean('Geschlossen', { optional: true, default: false }) },
  timeline: { public: ['week', 'closed'] },
})
const plain = single({ label: 'Info', fields: { text: f.text('Text', { max: 40 }) } })
const schema = serializeSchema(defineSite({
  site: 'shop', name: 'Shop', url: 'https://shop.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, bricks: { menu, hours, plain },
}))
const money = (amount: number) => ({ amount })
const shown = (amount: number) => ({ amount, currency: 'EUR' })

/** The bundle built on `day` for a dish with a stored price of 900 and `changes`; the server has already written the changes for good that started by `day` into the entry. */
function builtOn(day: string, changes: Change[]): Bundle {
  const data: Record<string, Json> = { name: { de: 'Suppe' }, price: money(900) }
  return buildBundle({
    schema, requestedLocale: 'de', files: () => undefined, schemaRev: 1, contentRev: 1, generatedAt: `${day}T10:00:00Z`, today: day,
    entries: { menu: [{ id: 'd1', data: dataOn(data, changes.filter((c) => c.until === undefined), day), changes: keptChanges(changes, day) }] },
  })
}
const dish = (bundle: Bundle): BundleItem => {
  const brick = bundle.bricks.menu!
  return brick.kind === 'collection' ? brick.items[0]! : (undefined as never)
}

describe('valuesOn: the day before a change for good', () => {
  const DAY = '2026-06-16'
  // Names the limit: the one caller that asks a day before (yesterday's span past midnight) takes it from the new hours.
  it('a bundle built on the start day of a change for good already holds the new value, and asking the day before gives it too', () => {
    const item = dish(builtOn(DAY, [{ from: DAY, set: { price: money(950) } }]))
    expect(item.upcoming).toBeUndefined()
    expect(valuesOn(item, DAY).data.price).toEqual(shown(950))
    expect(valuesOn(item, addDays(DAY, -1)).data.price).toEqual(shown(950))
  })
})

describe('shownBundle: the values of the reader\'s day', () => {
  const D = '2026-06-15'
  const week = (t: string) => ({ mo: { closed: false, times: t } })
  type Raw = { data: Record<string, unknown>; upcoming?: unknown[]; holding?: unknown[] }
  const held = { from: D, until: '2026-06-20', data: { price: 700 }, normal: { price: 900 } }
  // [name, brick, item, day]; the item is what a bundle built on D holds.
  const cases: [string, 'menu' | 'hours' | 'plain', Raw, string][] = [
    ['a held change today', 'menu', { data: { price: 700 }, holding: [held] }, D],
    ['a waiting change', 'menu', { data: { price: 900 }, upcoming: [{ from: '2026-07-01', data: { price: 950 } }] }, D],
    ['a waiting change, day after it', 'menu', { data: { price: 900 }, upcoming: [{ from: '2026-07-01', data: { price: 950 } }] }, '2026-07-05'],
    ['a change for good that came since the bundle day', 'menu', { data: { price: 900 }, upcoming: [{ from: '2026-06-16', data: { price: 950 } }] }, '2026-06-17'],
    ['a yearly change that holds', 'hours', { data: { week: week('winter') }, upcoming: [{ from: '2025-12-01', until: '2026-01-31', yearly: true, name: 'Winter', data: { week: week('w') } }] }, '2026-12-10'],
    ['a yearly change that does not hold', 'hours', { data: { week: week('n') }, upcoming: [{ from: '2025-12-01', until: '2026-01-31', yearly: true, data: { week: week('w') } }] }, D],
    ['hours of a week', 'hours', { data: { week: week('09-17') } }, D],
    ['a closure', 'hours', { data: { week: week('09-17'), closed: true }, holding: [{ from: D, until: D, name: 'Krankheit', data: { closed: true }, normal: { closed: null } }] }, D],
    ['a brick without a timeline', 'plain', { data: { text: 'a' }, upcoming: [{ from: '2026-06-16', data: { text: 'b' } }] }, '2026-06-17'],
    ['a held change and a later one for the same field', 'menu', { data: { price: 700 }, holding: [held], upcoming: [{ from: '2026-06-18', data: { price: 800 } }] }, '2026-06-19'],
  ]
  const bundleOf = (brick: 'menu' | 'hours' | 'plain', item: Raw): Bundle => ({
    format: 3, site: 'shop', locale: 'de', mainLocale: 'de', generatedAt: `${D}T10:00:00Z`, schemaRev: 1, contentRev: 1,
    bricks: { [brick]: brick === 'menu' ? { kind: 'collection', items: [{ id: 'd1', fallback: [], ...item }] } : { kind: 'single', fallback: [], ...item } },
  } as unknown as Bundle)
  const itemOf = (bundle: Bundle, brick: string): Raw => {
    const value = bundle.bricks[brick]!
    return (value.kind === 'collection' ? value.items[0] : value) as unknown as Raw
  }

  it.each(cases)('%s: today\'s data, holding and upcoming kept, and a second pass changes nothing', (_, brick, item, day) => {
    const before = bundleOf(brick, item)
    const once = shownBundle(before, schema, day)
    const data = schema.bricks[brick]!.timeline ? valuesOn(item as DatedItem, day).data : item.data
    expect(itemOf(once, brick)).toEqual({ ...itemOf(before, brick), data })
    expect(shownBundle(once, schema, day)).toEqual(once)
  })

  it.each(cases.filter(([, brick]) => brick !== 'plain'))('%s: applied for today, a later day reads as from the bundle itself', (_, brick, item, day) => {
    const later = addDays(day, 9)
    const viaToday = shownBundle(shownBundle(bundleOf(brick, item), schema, day), schema, later)
    expect(viaToday).toEqual(shownBundle(bundleOf(brick, item), schema, later))
  })

  // Wrong behaviour caught: a page or server route from a cache, read on the day a price changes, shows yesterday's price.
  it('a bundle built the day before gives the price that starts today', () => {
    const stale = builtOn('2026-06-15', [{ from: '2026-06-16', set: { price: money(950) } }])
    expect(dish(stale).data.price).toEqual(shown(900))
    const today = shownBundle(stale, schema, '2026-06-16')
    expect(dish(today).data.price).toEqual(shown(950))
    expect(dish(today).upcoming).toEqual(dish(stale).upcoming)
    expect(dish(shownBundle(stale, schema, '2026-06-15')).data.price).toEqual(shown(900))
  })
})
