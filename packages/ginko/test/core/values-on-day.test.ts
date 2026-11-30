// The values of a day in a bundle. `valuesOn` answers the item's own day and later days: a change for good that came
// at or before the bundle's day is already in `data`, so a day before cannot take it back. `shownBundle` brings a bundle
// from a cache up to the reader's day with that one function, so a page and a server route read today's values.
import { describe, expect, it } from 'vitest'
import {
  addDays, buildBundle, collection, dataOn, defaultsFor, defineSite, f, keptChanges, serializeSchema, shownBundle, single, valuesOn,
  type Bundle, type BundleItem, type Change, type DatedItem, type Json, type Schema,
} from '../../src/core/index.ts'
import { hours as hoursPattern } from '../../src/patterns/functions.ts'
import { hoursOn, upcomingClosures, weekOf, type HoursItem } from '../../src/patterns/index.ts'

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

/**
 * The bundle of `site` built on `day` with one stored entry of `brick` (`data` and `changes`); the server has already
 * written the changes for good that started by `day` into the entry and dropped the changes that ended.
 */
function builtWith(site: Schema, brick: string, data: Record<string, Json>, changes: Change[], day: string): Bundle {
  return buildBundle({
    schema: site, requestedLocale: 'de', files: () => undefined, schemaRev: 1, contentRev: 1, generatedAt: `${day}T10:00:00Z`, today: day,
    entries: { [brick]: [{ id: 'd1', data: dataOn(data, changes.filter((c) => c.until === undefined), day), changes: keptChanges(changes, day) }] },
  })
}
/** The bundle built on `day` for a dish with a stored price of 900 and `changes`. */
const builtOn = (day: string, changes: Change[]): Bundle => builtWith(schema, 'menu', { name: { de: 'Suppe' }, price: money(900) }, changes, day)
/** The one item of `brick` in `bundle`: the dish of a collection, or the single itself. */
const itemIn = (bundle: Bundle, brick: string): unknown => {
  const value = bundle.bricks[brick]!
  return value.kind === 'collection' ? value.items[0] : value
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

  it.each(cases)('%s: today\'s data, the same item where nothing is dated, and a second pass changes nothing', (_, brick, item, day) => {
    const before = bundleOf(brick, item)
    const once = shownBundle(before, schema, day)
    const dated = schema.bricks[brick]!.timeline && (item.upcoming || item.holding)
    if (dated) expect(itemOf(once, brick).data).toEqual(valuesOn(item as DatedItem, day).data)
    else expect(itemOf(once, brick)).toBe(itemOf(before, brick))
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
    expect(dish(today).upcoming).toBeUndefined()
    expect(dish(shownBundle(stale, schema, '2026-06-15')).data.price).toEqual(shown(900))
  })
})

describe('shownBundle: a bundle brought up to a later day is the bundle built on that day', () => {
  const price = (amount: number) => ({ price: money(amount) })
  const dish = { name: { de: 'Suppe' }, price: money(900) }
  const off = (from: string, until: string, amount: number): Change => ({ from, until, set: price(amount) })
  // [name, brick, stored data, changes, days]: every pair of days B <= T is checked. The changes set public fields only,
  // the fields a bundle knows ahead.
  const rows: [string, 'menu' | 'hours', Record<string, Json>, Change[], string[]][] = [
    ['a change for good between B and T', 'menu', dish, [{ from: '2026-07-03', set: price(950) }], ['2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04']],
    ['an exception waiting at B and at T', 'menu', dish, [off('2026-07-10', '2026-07-12', 700)], ['2026-07-01', '2026-07-05', '2026-07-09']],
    ['an exception that holds at B and at T', 'menu', dish, [off('2026-07-10', '2026-07-12', 700)], ['2026-07-10', '2026-07-11', '2026-07-12']],
    ['an exception that holds at B and ended before T', 'menu', dish, [off('2026-07-10', '2026-07-12', 700)], ['2026-07-11', '2026-07-12', '2026-07-13', '2026-07-20']],
    ['an exception that starts after B and holds at T', 'menu', dish, [off('2026-07-10', '2026-07-12', 700)], ['2026-07-01', '2026-07-09', '2026-07-10', '2026-07-12']],
    ['an exception that starts after B and ended before T', 'menu', dish, [off('2026-07-10', '2026-07-12', 700)], ['2026-07-09', '2026-07-13']],
    ['two exceptions over one field, the later start ends first', 'menu', dish, [off('2026-07-10', '2026-07-20', 700), off('2026-07-12', '2026-07-14', 600)], ['2026-07-09', '2026-07-10', '2026-07-12', '2026-07-14', '2026-07-15', '2026-07-20', '2026-07-21']],
    ['two exceptions over one field, the earlier start ends first', 'menu', dish, [off('2026-07-10', '2026-07-13', 700), off('2026-07-12', '2026-07-16', 600)], ['2026-07-09', '2026-07-11', '2026-07-12', '2026-07-13', '2026-07-14', '2026-07-16', '2026-07-17']],
    ['a yearly exception from 29 February', 'hours', { week: 1 }, [{ from: '2024-02-29', until: '2024-03-10', yearly: true, name: 'Frühling', set: { week: 2 } }],
      ['2026-02-27', '2026-03-01', '2026-03-10', '2026-03-11', '2027-03-01', '2027-03-11', '2028-02-28', '2028-02-29', '2028-03-10']],
    ['a yearly exception to 29 February', 'hours', { week: 1 }, [{ from: '2024-02-20', until: '2024-02-29', yearly: true, set: { week: 2 } }],
      ['2026-02-19', '2026-02-20', '2026-02-28', '2026-03-01', '2027-02-28', '2028-02-28', '2028-02-29', '2028-03-01']],
    ['a yearly closure over the turn of the year, on a field without a normal value', 'hours', { week: 1 }, [{ from: '2025-12-24', until: '2026-01-06', yearly: true, set: { closed: true } }],
      ['2026-12-23', '2026-12-24', '2027-01-01', '2027-01-06', '2027-01-07', '2027-12-24']],
    ['a cleared field in a change and in normal', 'hours', { week: 1, closed: true },
      [{ from: '2026-07-01', until: '2026-07-03', set: { closed: null } }, { from: '2026-07-10', set: { closed: null } }, { from: '2026-07-20', until: '2026-07-22', set: { closed: true, week: 3 } }],
      ['2026-06-30', '2026-07-01', '2026-07-03', '2026-07-04', '2026-07-10', '2026-07-20', '2026-07-23']],
    ['a change for good and an exception on the same field, apart', 'menu', dish, [off('2026-07-01', '2026-07-05', 700), { from: '2026-07-10', set: price(950) }],
      ['2026-06-30', '2026-07-01', '2026-07-05', '2026-07-06', '2026-07-10', '2026-07-11']],
  ]

  // Wrong behaviour caught: a bundle from a cache or a file site's build keeps the `holding` and `upcoming` of its own
  // day, so a change that started since is in `data` with nothing to take it back after its end.
  it.each(rows)('%s', (_, brick, data, changes, days) => {
    for (const b of days) {
      for (const t of days.filter((day) => day >= b)) {
        const brought = itemIn(shownBundle(builtWith(schema, brick, data, changes, b), schema, t), brick)
        expect({ b, t, item: brought }).toStrictEqual({ b, t, item: itemIn(builtWith(schema, brick, data, changes, t), brick) })
      }
    }
  })

  // The limit: the bundle has a change for good that starts under an exception on its field from the day the field shows
  // it (6 July), not from its own day (3 July). Brought up to a day inside the exception, it gives the same values on
  // every day as a new bundle, but names the old normal value and the change still ahead.
  it('a change for good that starts while an exception holds its field: the same values on every day', () => {
    const changes = [off('2026-07-01', '2026-07-05', 700), { from: '2026-07-03', set: price(950) }]
    const days = ['2026-06-30', '2026-07-01', '2026-07-03', '2026-07-05', '2026-07-06']
    for (const b of days) {
      for (const t of days.filter((day) => day >= b)) {
        const brought = itemIn(shownBundle(builtWith(schema, 'menu', dish, changes, b), schema, t), 'menu') as BundleItem
        const built = itemIn(builtWith(schema, 'menu', dish, changes, t), 'menu') as BundleItem
        expect({ b, t, data: brought.data }).toStrictEqual({ b, t, data: built.data })
        // `data` only: `by` names the change of 6 July in the brought-up form and nothing in the new one.
        for (let day = t; day <= '2026-07-06'; day = addDays(day, 1)) {
          expect({ b, t, day, data: valuesOn(brought, day).data }).toStrictEqual({ b, t, day, data: valuesOn(built, day).data })
        }
      }
    }
    expect(itemIn(shownBundle(builtWith(schema, 'menu', dish, changes, '2026-06-30'), schema, '2026-07-03'), 'menu')).toStrictEqual({
      id: 'd1', fallback: [], data: { name: 'Suppe', price: shown(700) },
      holding: [{ from: '2026-07-01', until: '2026-07-05', data: { price: shown(700) }, normal: { price: shown(900) } }],
      upcoming: [{ from: '2026-07-06', data: { price: shown(950) } }],
    })
  })
})

describe('shownBundle: a closure that started after the bundle was built', () => {
  const site = serializeSchema(defineSite({
    site: 'shop', name: 'Shop', url: 'https://shop.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR',
    week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, bricks: { hours: hoursPattern() },
  }))
  const open = { closed: false, from1: '09:00', to1: '17:00' }
  const data = { ...defaultsFor(site.bricks.hours!.fields, site.week), week: { mo: open, tu: open, we: open, th: open, fr: open, sa: open, su: open } }
  const closure: Change = { from: '2026-12-24', until: '2026-12-26', name: 'Betriebsurlaub', set: { closed: true } }

  // Wrong behaviour caught (the P0): a file site built on 7 December reads on 24 December that it stays closed from the
  // 27th on, in the day's hours, the week view and the closures ahead.
  it('a site built on 7 December, read on 24 December: closed from the 24th to the 26th only', () => {
    const shown = shownBundle(builtWith(site, 'hours', data, [closure], '2026-12-07'), site, '2026-12-24')
    const ctx = { hours: itemIn(shown, 'hours') as HoursItem }
    expect(['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-27'].map((day) => [day, hoursOn(ctx, day).closed])).toEqual([
      ['2026-12-23', false], ['2026-12-24', true], ['2026-12-26', true], ['2026-12-27', false],
    ])
    expect(weekOf(ctx, '2026-12-28').filter((day) => day.closed)).toEqual([])
    expect(upcomingClosures(ctx, '2026-12-24', 90)).toEqual([])
  })
})
