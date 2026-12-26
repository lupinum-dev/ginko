// A change that comes back every year, and a name, on the platform (slice 4 of checkpoint 3): `entries.save` with
// `yearly` and `name`, a row that lives through the years (waits → holds → waits), its runs over three years on a mocked
// clock, the limits, the other doors, a request that holds both keys, and what the bundle serves. Next to
// dated-until.test.ts (slice 3), whose rules stay. Each test names the row of the paper's state table or its number.
import { dayStartIn, statusOf, valuesOn, type Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import * as bothHomes from '../../ginko/test/fixtures/both-homes-yearly'
import * as bothHomesHours from '../../ginko/test/fixtures/both-homes-hours'
import { bundleId, errorOf, kitchen, opId, people, renewSession, setRoles, setup } from './setup'

// Mail is the one thing mocked besides the clock. The table of number 1 is saved on this day, so the days of 2028 (a leap
// year) lie within a year.
const TODAY = bothHomes.savedOn
const NOW = Date.parse(`${TODAY}T10:00:00Z`)
/** The first minute of a day in the restaurant's zone. Sessions last 24 hours, so every write by a person happens today. */
const at = (day: string) => dayStartIn(day, 'Europe/Vienna')

type Money = { amount: number; currency?: string }
type Shown = { from: string; until?: string; name?: string; yearly?: true; data: Record<string, unknown> }
type Item = { id: string; data: { price: Money; onMenu?: boolean; veg?: string }; upcoming?: Shown[]; holding?: (Shown & { normal: Record<string, unknown> })[] }
type Proposed = { proposal: Id<'proposals'> }

/**
 * The restaurant on a fake clock: the menu's price may be read ahead; "Saisonpreis" asks both days, yearly and a name;
 * "Aktionspreis" asks both days only; "Heute nicht auf der Karte" is for today only.
 */
async function yearlySetup(opts: { withYes?: boolean } = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('GINKO_MAIL', 'outbox')
  vi.stubEnv('SITE_URL', 'https://ginko.test')
  const s = await setup()
  await s.t.run(async (ctx) => {
    const schema = (await ctx.db.get(s.site))!.schema as Schema
    const menu = schema.bricks.menu! as { timeline?: { public: string[] }; tasks: { id: string }[] }
    menu.timeline = { public: ['price'] }
    // The demo's own tasks of these ids (its "Saisongericht" sets onMenu) give way to the ones of this table.
    menu.tasks = menu.tasks.filter((task) => !['season', 'offer', 'offToday'].includes(task.id))
    menu.tasks.push(
      { id: 'season', label: 'Saisonpreis', kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } },
      { id: 'offer', label: 'Aktionspreis', kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask', until: 'ask' } },
      { id: 'offToday', label: 'Heute nicht auf der Karte', kind: 'edit', pick: true, fields: [], when: { from: '@today', until: '@today' }, set: { onMenu: false } },
    )
    await ctx.db.patch(s.site, { schema })
  })
  // withYes: "Saisonpreis" and "Aktionspreis" sit under withYes; "Heute nicht auf der Karte" stays alone.
  const asked = opts.withYes ? ['menu.season', 'menu.offer'] : []
  await setRoles(s, { kitchen: { alone: [...kitchen.alone, ...['menu.season', 'menu.offer'].filter((i) => !asked.includes(i)), 'menu.offToday'], withYes: [...kitchen.withYes, ...asked] } })
  const saibling = s.entries['menu-saibling']!
  const row = (id: Id<'entries'>) => s.t.run((ctx) => ctx.db.get(id))
  const dated = (entry: Id<'entries'>) => s.t.run((ctx) => ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).collect())
  const history = (entry: Id<'entries'>) => s.t.run((ctx) => ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry)).collect())
  const contentRev = async () => (await s.t.run((ctx) => ctx.db.get(s.site)))!.contentRev
  const bundleText = async () => (await s.t.fetch('/bundle/restaurant?format=4&locale=de')).text()
  const bundle = async () => JSON.parse(await bundleText()) as { bricks: { menu: { items: Item[] }; hours: { data: { week: unknown } } } }
  const item = async (entry: Id<'entries'>): Promise<Item | undefined> => {
    const id = await bundleId(s, entry)
    return (await bundle()).bricks.menu.items.find((i) => i.id === id)
  }
  const shownPrice = async (entry: Id<'entries'>) => (await item(entry))?.data.price.amount
  /** The entry as it is stored: what a yearly change must never touch (number 3). */
  const stored = async (entry: Id<'entries'>) => {
    const e = (await row(entry))!
    return { data: e.data, rev: e.rev, fieldRevs: e.fieldRevs, prints: e.prints }
  }
  /** The runs still planned for the dated changes: number 4 counts them. */
  const planned = () => s.t.run(async (ctx) => (await ctx.db.system.query('_scheduled_functions').collect())
    .filter((j) => j.name.startsWith('datedChanges:') && j.state.kind === 'pending')
    .map((j) => ({ name: j.name, at: j.scheduledTime, args: j.args[0] as { change: string } })))
  /** The owner gives the saibling a price (cents) for every year from `from` to `until`. */
  const season = (amount: number, from: string, until: string, extra: Record<string, unknown> = {}) =>
    s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: saibling, baseRev: 1, fields: { price: { amount } }, from, until, yearly: true, ...extra })
  /** The owner gives the saibling a price (cents) for one time. */
  const offer = (amount: number, from: string, until: string, extra: Record<string, unknown> = {}) =>
    s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: saibling, baseRev: 1, fields: { price: { amount } }, from, until, ...extra })
  const list = () => s.as.owner.query(api.datedChanges.list, { site: 'restaurant', entry: saibling })
  /** Moves the clock to `time` (never back) and lets the runs that came due finish. */
  const advanceTo = async (time: number) => {
    vi.advanceTimersByTime(Math.max(0, time - Date.now()))
    await s.t.finishInProgressScheduledFunctions()
  }
  return { ...s, saibling, row, dated, history, contentRev, bundleText, bundle, item, shownPrice, stored, planned, season, offer, list, advanceTo }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('a yearly save (state table: save, yearly on)', () => {
  // Row "days ahead". Wrong behaviour caught: the row loses `yearly` or the name, a field is written, or the page cannot
  // announce the days with the name.
  it('days ahead: a row with yearly and name, no field written, the page announces the days with both', async () => {
    const s = await yearlySetup()
    const before = await s.stored(s.saibling)
    await s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' })
    const [row] = await s.dated(s.saibling)
    expect(row).toMatchObject({ from: '2028-06-01', until: '2028-08-31', yearly: true, name: 'Sommer', fields: { price: { amount: 990 } } })
    expect(row!.holds).toBeUndefined()
    expect(await s.stored(s.saibling)).toEqual(before)
    expect((await s.item(s.saibling))?.upcoming).toEqual([{ from: '2028-06-01', until: '2028-08-31', name: 'Sommer', yearly: true, data: { price: { amount: 990, currency: 'EUR' } } }])
  })

  // Row "today inside the days (from in the past)" and decision 3. Wrong behaviour caught: a season whose days hold today
  // is refused (a start in the past, here the most it may lie back: one year) or waits a year; the page names the days of
  // its first year.
  it('today inside the days, from a year back: holds at once, the page names this year\'s days', async () => {
    const s = await yearlySetup()
    const before = await s.stored(s.saibling)
    const saved = await s.season(990, '2026-10-08', '2026-10-31', { name: 'Herbst' })
    expect((await s.dated(s.saibling))[0]!.holds).toEqual(expect.any(Number))
    expect(await s.stored(s.saibling)).toEqual(before)
    // Round N8: the history line and the answer name this year's days; the row keeps the typed ones.
    expect([(saved as { from?: string }).from, (saved as { until?: string }).until]).toEqual(['2027-10-08', '2027-10-31'])
    expect((await s.history(s.saibling)).at(-1)).toMatchObject({ kind: 'dated', msg: { params: { day: at('2027-10-08'), until: at('2027-10-31') } } })
    expect(await s.dated(s.saibling)).toMatchObject([{ from: '2026-10-08', until: '2026-10-31' }])
    expect(await s.item(s.saibling)).toMatchObject({
      data: { price: { amount: 990 } },
      holding: [{ from: '2027-10-08', until: '2027-10-31', name: 'Herbst', yearly: true, data: { price: { amount: 990, currency: 'EUR' } }, normal: { price: { amount: 1350, currency: 'EUR' } } }],
    })
  })

  // Row "both days in the past". Wrong behaviour caught: a season whose days have passed this year is refused, holds now,
  // or its start run is planned for a day that has passed (it would run at once).
  it('both days in the past: waits for next year, with its start run planned for next year\'s first day', async () => {
    const s = await yearlySetup()
    await s.season(990, '2027-06-01', '2027-08-31')
    const [row] = await s.dated(s.saibling)
    expect(row!.holds).toBeUndefined()
    expect(await s.planned()).toEqual([{ name: 'datedChanges:applyDue', at: at('2028-06-01'), args: expect.objectContaining({ change: row!._id }) }])
    expect(await s.shownPrice(s.saibling)).toBe(1350)
    expect((await s.item(s.saibling))?.upcoming).toEqual([{ from: '2028-06-01', until: '2028-08-31', yearly: true, data: { price: { amount: 990, currency: 'EUR' } } }])
  })

  // Row "a name only (not yearly)". Wrong behaviour caught: the name of a one-off change is dropped on the way to the page.
  it('a name without yearly: the row and the page carry the name', async () => {
    const s = await yearlySetup()
    await s.offer(700, TODAY, '2027-10-12', { name: 'Betriebsurlaub' })
    expect(await s.dated(s.saibling)).toMatchObject([{ name: 'Betriebsurlaub', holds: expect.any(Number) }])
    expect((await s.dated(s.saibling))[0]!.yearly).toBeUndefined()
    expect((await s.item(s.saibling))?.holding).toEqual([{ from: TODAY, until: '2027-10-12', name: 'Betriebsurlaub', data: { price: { amount: 700, currency: 'EUR' } }, normal: { price: { amount: 1350, currency: 'EUR' } } }])
  })

  // Limits of the paper. Wrong behaviour caught: a season one year long (it never ends, so it never starts again), one more
  // than a year back or ahead, a name that is empty or too long, or yearly or a name on a change without an end is stored.
  it.each<[string, Record<string, unknown>, string]>([
    ['yearly without an end', { from: '2028-06-01', yearly: true }, 'errors.yearlyNeedsUntil'],
    ['a name without an end', { from: '2028-06-01', name: 'Neu' }, 'errors.nameNeedsUntil'],
    ['yearly and one year long', { from: '2027-11-01', until: '2028-10-31', yearly: true }, 'errors.yearlyTooLong'],
    ['yearly on 29 February alone (round N2)', { from: '2028-02-29', until: '2028-02-29', yearly: true }, 'errors.yearlyLeapDay'],
    ['yearly from more than a year back', { from: '2026-10-07', until: '2026-10-31', yearly: true }, 'errors.dayTooFarBack'],
    ['yearly from more than a year ahead', { from: '2028-10-09', until: '2028-10-20', yearly: true }, 'errors.dayTooFarAhead'],
    ['a start in the past without yearly', { from: '2027-10-07', until: '2027-10-31' }, 'errors.dayBeforeToday'],
    ['a name of 61 characters', { from: '2028-06-01', until: '2028-06-10', name: 'x'.repeat(61) }, 'errors.nameLength'],
    ['an empty name', { from: '2028-06-01', until: '2028-06-10', name: '   ' }, 'errors.nameLength'],
    // Round O4: control characters and bidi marks would turn the notice and the history around.
    ['a name with a newline, a tab and NUL', { from: '2028-06-01', until: '2028-06-10', name: 'A\nB\tC\u0000D' }, 'errors.nameControl'],
    ['a name with a right-to-left override', { from: '2028-06-01', until: '2028-06-10', name: 'D\u202eevil' }, 'errors.nameControl'],
    // A name per language: the restaurant speaks de (main) and en.
    ['names per language without the main language', { from: '2028-06-01', until: '2028-06-10', name: { en: 'Summer' } }, 'errors.nameMain'],
    ['names per language in a language the site does not have', { from: '2028-06-01', until: '2028-06-10', name: { de: 'Sommer', fr: 'Été' } }, 'errors.nameMain'],
    ['a name in English of 61 characters', { from: '2028-06-01', until: '2028-06-10', name: { de: 'Sommer', en: 'x'.repeat(61) } }, 'errors.nameLength'],
  ])('refuses %s', async (_, args, key) => {
    const s = await yearlySetup()
    const before = await s.stored(s.saibling)
    expect(await errorOf(s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.saibling, baseRev: 1, fields: { price: { amount: 990 } }, ...args }))).toMatchObject({ key })
    expect(await s.dated(s.saibling)).toEqual([])
    expect(await s.stored(s.saibling)).toEqual(before)
  })

  // Wrong behaviour caught: a name is stored with the spaces around it, so the page shows " Sommer ".
  it('stores the name trimmed', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: '  Sommer ' })
    expect((await s.dated(s.saibling))[0]!.name).toBe('Sommer')
  })

  // A name per language (fix round 1). Wrong behaviour caught: a map is stored with spaces or an empty text, a map of the
  // main name alone is stored as a map (two forms of one value), the bundle gives English readers the German name
  // without saying so, or the Studio's list receives a map it cannot show.
  it('stores names per language, and a map of the main name alone as a string', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: { de: ' Sommer ', en: 'Summer' } })
    await s.offer(700, '2028-09-01', '2028-09-10', { name: { de: 'Herbst' } })
    expect((await s.dated(s.saibling)).map((r) => r.name)).toEqual([{ de: 'Sommer', en: 'Summer' }, 'Herbst'])
    expect((await s.list()).map((r) => r.name)).toEqual(['Sommer', 'Herbst'])
    const upcoming = async (locale: string) => {
      const id = await bundleId(s, s.saibling)
      const body = JSON.parse(await (await s.t.fetch(`/bundle/restaurant?format=4&locale=${locale}`)).text()) as { bricks: { menu: { items: (Item & { upcoming?: (Shown & { fallback?: string[] })[] })[] } } }
      return body.bricks.menu.items.find((i) => i.id === id)!.upcoming!.map((u) => [u.name, u.fallback])
    }
    expect(await upcoming('de')).toEqual([['Sommer', undefined], ['Herbst', undefined]])
    expect(await upcoming('en')).toEqual([['Summer', undefined], ['Herbst', ['name']]])
  })

  // The assistant's door saves one text, the Studio's sheet a map of its name lines. Wrong behaviour caught: a text from
  // the door drops the names in other languages; a map from the sheet keeps a language whose line was emptied.
  it('a string saved over names per language changes only the main name; a map replaces the whole name', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: { de: 'Sommer', en: 'Summer' } })
    const [row] = await s.dated(s.saibling)
    await s.season(990, '2028-06-01', '2028-08-31', { name: 'Hochsommer', change: row!._id })
    expect((await s.dated(s.saibling)).map((r) => r.name)).toEqual([{ de: 'Hochsommer', en: 'Summer' }])
    await s.season(990, '2028-06-01', '2028-08-31', { name: { de: 'Hochsommer' }, change: row!._id })
    expect((await s.dated(s.saibling)).map((r) => r.name)).toEqual(['Hochsommer'])
  })

  // The sheet loads every language's name of the row it edits. Wrong behaviour caught: the list gives the main text
  // only, so the sheet shows empty lines for names that are stored and a save drops them.
  it('the list gives the names per language of a row beside its main name, only when it has a map', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: { de: 'Sommer', en: 'Summer' } })
    await s.offer(700, '2028-09-01', '2028-09-10', { name: 'Herbst' })
    expect((await s.list()).map((r) => [r.name, r.names])).toEqual([['Sommer', { de: 'Sommer', en: 'Summer' }], ['Herbst', undefined]])
  })

  // Round O4, the other side. Wrong behaviour caught: the control check refuses letters of another script, emoji,
  // quotes or markup-like text.
  it('stores a name in Arabic, with emoji, quotes and <b>, as it is', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: 'رمضان 🎄 „x“ <b>' })
    expect((await s.dated(s.saibling))[0]!.name).toBe('رمضان 🎄 „x“ <b>')
  })
})

describe('the same start and overlaps (state table)', () => {
  // Row "same start again", waits. Wrong behaviour caught: a second save of the same start makes a second row, or cannot
  // change the end, the name, yearly or the values.
  it('waits: the same start joins the row; end, name, yearly and values change', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' })
    const [row] = await s.dated(s.saibling)
    await s.offer(950, '2028-06-01', '2028-09-15', { name: 'Sommerkarte', change: row!._id })
    const rows = await s.dated(s.saibling)
    expect(rows).toMatchObject([{ _id: row!._id, from: '2028-06-01', until: '2028-09-15', name: 'Sommerkarte', fields: { price: { amount: 950 } } }])
    expect(rows[0]!.yearly).toBeUndefined()
  })

  // Row "same start again", holds. Wrong behaviour caught: switching yearly off while it holds passes (the paper keeps it:
  // "end only this year" is decision 2), or the end, name and values of a holding season cannot change; the new end does
  // not count for the next years.
  it('holds: end, name and values change for every year; yearly cannot be switched off', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31')
    const [row] = await s.dated(s.saibling)
    expect(await errorOf(s.offer(950, '2027-10-08', '2027-11-15', { change: row!._id }))).toMatchObject({ key: 'errors.yearlyWhileHolding' })
    await s.season(950, '2027-10-08', '2027-11-15', { name: 'Herbst', change: row!._id })
    expect(await s.list()).toMatchObject([{ id: row!._id, from: '2027-10-08', until: '2027-11-15', yearly: true, name: 'Herbst', holds: true }])
    expect(await s.shownPrice(s.saibling)).toBe(950)
    // One step per run: a run plans the next while the fake clock stands at the end of the step.
    await s.advanceTo(at('2027-11-16') + 1000)
    expect(await s.shownPrice(s.saibling)).toBe(1350)
    await s.advanceTo(at('2028-11-10') + 1000)
    expect(await s.shownPrice(s.saibling)).toBe(950)
    await s.advanceTo(at('2028-11-16') + 1000)
    expect(await s.shownPrice(s.saibling)).toBe(1350)
  })

  // Row "same start again" in a later year (lead's cell 1): the list gives a season the days of its current or next time,
  // and "Bearbeiten" sends them back with the row's id. Wrong behaviour caught: the second year's start is not taken for the
  // row's start, so the save makes a second row (two seasons on the same days) or is refused as a tie with itself; or
  // the edited row stops matching its days of the years after.
  it('a later year: a save with the listed days and the row\'s id edits that row; its days stay those of every year', async () => {
    const s = await yearlySetup()
    await s.season(990, '2027-11-01', '2027-11-30', { name: 'Herbst' })
    const [row] = await s.dated(s.saibling)
    await s.advanceTo(at('2027-11-01') + 1000)
    await s.advanceTo(at('2027-12-01') + 1000)
    await s.advanceTo(at('2028-10-15') + 1000)
    await renewSession(s.t, 'owner')
    const [listed] = await s.list()
    expect(listed).toMatchObject({ id: row!._id, from: '2028-11-01', until: '2028-11-30' })
    await s.season(950, listed!.from, listed!.until!, { name: 'Herbst', change: row!._id })
    const rows = await s.dated(s.saibling)
    expect(rows).toMatchObject([{ _id: row!._id, from: '2028-11-01', until: '2028-11-30', yearly: true, fields: { price: { amount: 950 } } }])
    const seen: [string, number][] = []
    for (const day of ['2028-10-31', '2028-11-01', '2028-11-30', '2028-12-01', '2029-10-31', '2029-11-01', '2029-12-01']) {
      await s.advanceTo(at(day) + 1000)
      seen.push([day, (await s.shownPrice(s.saibling))!])
    }
    expect(seen).toEqual([['2028-10-31', 1350], ['2028-11-01', 950], ['2028-11-30', 950], ['2028-12-01', 1350], ['2029-10-31', 1350], ['2029-11-01', 950], ['2029-12-01', 1350]])
    expect(await s.dated(s.saibling)).toHaveLength(1)
  })

  // Round N8 (suspected): "Bearbeiten" in a later year sends the listed days back; with nothing changed the press saves
  // nothing. Wrong behaviour caught: the stored first-year `until` is compared with this year's, so it saves again.
  it('a later year: "Bearbeiten" and a press with nothing changed saves nothing', async () => {
    const s = await yearlySetup()
    await s.season(990, '2027-11-01', '2027-11-30', { name: 'Herbst' })
    const [row] = await s.dated(s.saibling)
    await s.advanceTo(at('2027-11-01') + 1000)
    await s.advanceTo(at('2027-12-01') + 1000)
    await s.advanceTo(at('2028-10-15') + 1000)
    await renewSession(s.t, 'owner')
    const [listed] = await s.list()
    const lines = (await s.history(s.saibling)).length
    const answer = await s.season(990, listed!.from, listed!.until!, { name: 'Herbst', change: row!._id })
    expect(['dated' in (answer as object), (await s.history(s.saibling)).length]).toEqual([false, lines])
  })

  // Round N8 (lead's question): the no-change check and the start. Wrong behaviour caught: "Bearbeiten" on a waiting offer
  // with only a new start (same end, same values) answers "nothing changed" and the new start is lost.
  it('"Bearbeiten" on a waiting offer with only a new start is no "nothing changed"', async () => {
    const s = await yearlySetup()
    await s.offer(800, '2027-11-01', '2027-11-30')
    const [row] = await s.dated(s.saibling)
    const answer = await s.offer(800, '2027-11-05', '2027-11-30', { change: row!._id })
    // The named row is not the edited one (its start differs), so the new days make their own row; whether the old row
    // should stay is not decided here.
    expect(['dated' in (answer as object), (await s.dated(s.saibling)).some((r) => r.from === '2027-11-05')]).toEqual([true, true])
  })

  // Round N6: "Tage ändern" with only a new start keeps the end of the season's time of today, not its stored first end.
  // Wrong behaviour caught: in a later year the move is refused ("until before from": the first year's end) or ends on it.
  it('a later year: a move with only a new start keeps this time\'s end', async () => {
    const s = await yearlySetup()
    await s.season(990, '2027-11-01', '2027-11-30', { name: 'Herbst' })
    const [row] = await s.dated(s.saibling)
    await s.advanceTo(at('2027-11-01') + 1000)
    await s.advanceTo(at('2027-12-01') + 1000)
    await s.advanceTo(at('2028-10-15') + 1000)
    await renewSession(s.t, 'owner')
    await s.as.owner.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), change: row!._id, from: '2028-11-05' })
    expect(await s.dated(s.saibling)).toMatchObject([{ _id: row!._id, from: '2028-11-05', until: '2028-11-30', yearly: true }])
  })

  // Row "tie". Wrong behaviour caught: a one-off change that starts on the first day of the season's next time, or a second
  // season from the same month and day, is stored for the same field (which would win?).
  it('refuses a tie with the current time of a season and names it', async () => {
    const s = await yearlySetup()
    await s.season(990, '2027-06-01', '2027-08-31', { name: 'Sommer' })
    expect(await errorOf(s.offer(800, '2028-06-01', '2028-06-10'))).toMatchObject({ key: 'errors.datedSameStart' })
    expect(await errorOf(s.season(800, '2028-06-01', '2028-07-31'))).toMatchObject({ key: 'errors.datedSameStart' })
    expect(await s.dated(s.saibling)).toHaveLength(1)
  })

  // Row "a one-off change inside the yearly days". Wrong behaviour caught: the closure inside the season is refused, or
  // loses to the season although it starts later.
  it('a one-off change inside the yearly days: both saved; the later start shows on its days', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31')
    await s.offer(500, '2027-10-10', '2027-10-12', { name: 'Betriebsurlaub' })
    expect(await s.dated(s.saibling)).toHaveLength(2)
    await s.advanceTo(at('2027-10-10') + 1000)
    expect(await s.shownPrice(s.saibling)).toBe(500)
    await s.advanceTo(at('2027-10-13') + 1000)
    expect(await s.shownPrice(s.saibling)).toBe(990)
  })
})

describe('the runs over the years (state table: end run, start run)', () => {
  // Row "end run". Wrong behaviour caught: the end run drops the season (it never comes back), leaves it holding, writes
  // no history, keeps the website's old copy, or plans no next start.
  it('the end run keeps the row: holds cleared, a history line, the website told, the next start planned', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31', { name: 'Herbst' })
    const [row] = await s.dated(s.saibling)
    const rev = await s.contentRev()
    await s.advanceTo(at('2027-11-01') + 1000)
    const rows = await s.dated(s.saibling)
    expect(rows.map((r) => [r._id, r.holds])).toEqual([[row!._id, undefined]])
    expect(await s.shownPrice(s.saibling)).toBe(1350)
    expect(await s.contentRev()).toBe(rev + 1)
    expect((await s.history(s.saibling)).at(-1)).toMatchObject({ kind: 'datedEnded', actor: 'system', msg: { key: 'history.datedEndedYearly' } })
    expect(await s.planned()).toEqual([{ name: 'datedChanges:applyDue', at: at('2028-10-08'), args: expect.objectContaining({ change: row!._id }) }])
    expect((await s.item(s.saibling))?.upcoming).toEqual([{ from: '2028-10-08', until: '2028-10-31', name: 'Herbst', yearly: true, data: { price: { amount: 990, currency: 'EUR' } } }])
  })

  // Wrong behaviour caught: the start run of a later year checks its links for the first year, so a season that links to
  // a page published at that same minute stops with `link` when its job runs first (D106).
  it('the start run of a later year checks links for that year: a draft due at the same minute is online', async () => {
    const s = await yearlySetup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      const menu = schema.bricks.menu!
      menu.fields.more = { type: 'text', label: 'Mehr', format: 'link', optional: true }
      ;(menu.tasks!.find((task) => task.id === 'season') as { fields: string[] }).fields.push('more')
      await ctx.db.patch(s.site, { schema })
    })
    const { entry: target } = await s.as.owner.mutation(api.entries.create, {
      site: 'restaurant', opId: opId(), brick: 'events', data: { title: { de: 'Fest' }, when: { from: '2028-11-20', to: '2028-11-20' }, description: { de: 'Text' } },
    }) as { entry: Id<'entries'> }
    const slug = (await s.row(target))!.data.slug as Record<string, string>
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: target, lifeRev: 1, at: at('2028-10-01') })
    // Its days are over this year: it starts for the first time a year from now.
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.saibling, baseRev: 1, fields: { more: `$events.${slug.de}` }, from: '2027-10-01', until: '2027-10-05', yearly: true })
    const [row] = await s.dated(s.saibling)
    vi.setSystemTime(at('2028-10-01') + 1000)
    await s.t.mutation(internal.datedChanges.applyDue, { change: row!._id, from: '2028-10-01' })
    const [after] = await s.dated(s.saibling)
    expect([after!.holds, after!.stopped]).toEqual([expect.any(Number), undefined])
  })

  // Wrong behaviour caught: the start run of the next year does not come, comes without a check, or writes no history.
  it('the start run a year later lets it hold again, with a history line', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31', { name: 'Herbst' })
    await s.advanceTo(at('2028-10-08') - 60_000)
    expect(await s.shownPrice(s.saibling)).toBe(1350)
    await s.advanceTo(at('2028-10-08') + 1000)
    expect(await s.shownPrice(s.saibling)).toBe(990)
    expect((await s.history(s.saibling)).at(-1)).toMatchObject({ kind: 'datedStarted', actor: 'system', msg: { key: 'history.datedStartedYearly' } })
  })

  // Number 4. Wrong behaviour caught: each year makes a new row, or each run plans one more run, so rows or runs pile up.
  it('number 4: after three years of runs, exactly 1 row and 1 planned run', async () => {
    const s = await yearlySetup()
    await s.season(990, '2027-12-01', '2028-01-31', { name: 'Winter' })
    for (const day of ['2027-12-01', '2028-02-01', '2028-12-01', '2029-02-01', '2029-12-01', '2030-02-01', '2030-12-01']) {
      await s.advanceTo(at(day) + 1000)
      expect([day, await s.shownPrice(s.saibling)]).toEqual([day, day.endsWith('12-01') ? 990 : 1350])
    }
    const rows = await s.dated(s.saibling)
    expect(rows).toHaveLength(1)
    expect(await s.planned()).toEqual([{ name: 'datedChanges:endDue', at: at('2031-02-01'), args: expect.objectContaining({ change: rows[0]!._id }) }])
  })

  // Number 3. Wrong behaviour caught: a start or end run of some year writes the season's value into the entry (it would
  // stay after the end, or a normal edit would conflict with it).
  it('number 3: fields written into the entry by a yearly change over two full years: 0', async () => {
    const s = await yearlySetup()
    const before = await s.stored(s.saibling)
    await s.season(990, '2026-10-08', '2026-10-31')
    for (const day of ['2027-11-01', '2028-10-08', '2028-11-01', '2029-10-08', '2029-11-01']) {
      await s.advanceTo(at(day) + 1000)
      expect([day, await s.stored(s.saibling)]).toEqual([day, before])
    }
  })

  // Number 5 and row "start run a year later fails its checks". Wrong behaviour caught: a season that failed its checks
  // shows anyway, fails silently, or tries again by itself the next year. Round N9a: the same when the start that fails
  // comes after one full year that held (the row was used once, so a stop must not keep last year's state).
  it.each<[string, string[], string[]]>([
    ['the first start fails', [], ['2027-12-01', '2028-01-15', '2028-12-01', '2029-01-15']],
    ['a start fails after one full year held', ['2027-12-01', '2028-02-01'], ['2028-12-01', '2029-01-15', '2029-12-01', '2030-01-15']],
  ])('number 5: a stopped yearly row shows on 0 days, also the next year (%s)', async (_, held, after) => {
    const s = await yearlySetup()
    await s.season(990, '2027-12-01', '2028-01-31')
    const [row] = await s.dated(s.saibling)
    for (const day of held) {
      await s.advanceTo(at(day) + 1000)
      expect([day, await s.shownPrice(s.saibling)]).toEqual([day, day.endsWith('12-01') ? 990 : 1350])
    }
    await s.t.run((ctx) => ctx.db.patch(row!._id, { fields: { price: { amount: -5 } } }))
    for (const day of after) {
      await s.advanceTo(at(day) + 1000)
      expect([day, await s.shownPrice(s.saibling)]).toEqual([day, 1350])
    }
    expect((await s.dated(s.saibling))[0]).toMatchObject({ stopped: { reason: { code: 'invalid' } } })
    expect(await s.planned()).toEqual([])
    expect((await s.t.run((ctx) => ctx.db.query('outbox').collect())).map((m) => m.to)).toEqual(['wirtin@example.com'])
  })

  // Row "start run on an entry that is not online" (as slice 3), in a later year. Wrong behaviour caught: the season holds
  // again on an entry that went offline since its last time.
  it('a start run a year later on an entry that is not online stops the row', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31')
    await s.advanceTo(at('2027-11-01') + 1000)
    await s.t.run((ctx) => ctx.db.patch(s.saibling, { state: 'draft' }))
    await s.advanceTo(at('2028-10-08') + 1000)
    const [row] = await s.dated(s.saibling)
    expect([row!.holds, row!.stopped?.reason]).toEqual([undefined, { code: 'invalid', fields: ['price'], cause: { key: 'errors.exceptionNotOnline' } }])
    // Round N7: a month later the list still names the days of the time that failed, not next year's.
    await s.advanceTo(at('2028-11-08') + 1000)
    await renewSession(s.t, 'owner')
    expect(await s.list()).toMatchObject([{ id: row!._id, from: '2028-10-08', until: '2028-10-31', yearly: true, stopped: { reason: { code: 'invalid' } } }])
  })
})

describe('numbers 1 (state table: both homes)', () => {
  // Number 1: the platform read against the table both homes share (the file read: ginko-content/test/changes.test.ts).
  it('the platform read gives the values of the table on every day', async () => {
    const s = await yearlySetup()
    await s.t.run(async (ctx) => {
      const e = (await ctx.db.get(s.saibling))!
      await ctx.db.patch(s.saibling, { data: { ...(e.data as object), ...bothHomes.stored } })
    })
    for (const c of bothHomes.changes) {
      await s.as.owner.mutation(api.entries.save, {
        site: 'restaurant', opId: opId(), entry: s.saibling, baseRev: 1, fields: c.set, from: c.from,
        ...(c.until ? { until: c.until } : {}), ...(c.yearly ? { yearly: true } : {}), ...(c.name ? { name: c.name } : {}),
      })
    }
    const seen: [string, number, boolean][] = []
    for (const [day] of bothHomes.days) {
      await s.advanceTo(at(day) + 1000)
      const shown = await s.item(s.saibling)
      seen.push([day, shown!.data.price.amount, shown!.data.onMenu ?? true])
    }
    expect(seen).toEqual(bothHomes.days)
  })

  // Number 1 of slice 6, the platform home (the file home: ginko-content/test/changes.test.ts). Wrong behaviour caught:
  // the platform's bundle carries a closure, new hours or a yearly season in another form than a file's, so a page
  // answers a day differently by where the site keeps its content.
  it('the hours of both homes: the platform bundle of the day gives the table', async () => {
    const s = await yearlySetup()
    const hours = s.entries.hours!
    await s.advanceTo(at(bothHomesHours.savedOn) + 10 * 3600 * 1000)
    await renewSession(s.t, 'owner')
    await s.t.run(async (ctx) => {
      const e = (await ctx.db.get(hours))!
      await ctx.db.patch(hours, { data: { ...(e.data as object), ...bothHomesHours.stored } })
    })
    const baseRev = (await s.row(hours))!.rev
    for (const c of bothHomesHours.changes) {
      await s.as.owner.mutation(api.entries.save, {
        site: 'restaurant', opId: opId(), entry: hours, baseRev, fields: c.set, from: c.from,
        ...(c.until ? { until: c.until } : {}), ...(c.yearly ? { yearly: true } : {}), ...(c.name ? { name: c.name } : {}),
      })
    }
    const item = (await s.bundle()).bricks.hours as unknown as Parameters<typeof valuesOn>[0] & Parameters<typeof bothHomesHours.answers>[0]
    expect(bothHomesHours.answers(item, (day) => valuesOn(item, day) as never)).toEqual({ ahead: bothHomesHours.ahead, days: bothHomesHours.days })
  })

  // The paper's proof of a rows field. Wrong behaviour caught: the summer week of the opening hours does not come back the
  // next year, or stays after its end.
  it('a yearly change of a rows field (the week) holds every year and ends every year', async () => {
    const s = await yearlySetup()
    const hours = s.entries.hours!
    const normal = ((await s.row(hours))!.data as { week: Record<string, unknown> }).week
    const summer = { ...normal, mo: { closed: false, from1: '10:00', to1: '23:00' } }
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: hours, baseRev: 1, fields: { week: summer }, from: '2028-06-01', until: '2028-08-31', yearly: true, name: 'Sommer' })
    for (const [day, week] of [['2028-06-01', summer], ['2028-09-01', normal], ['2029-06-01', summer], ['2029-09-01', normal]] as const) {
      await s.advanceTo(at(day) + 1000)
      expect([day, (await s.bundle()).bricks.hours.data.week]).toEqual([day, week])
    }
  })
})

describe('moving and removing (state table: Tage ändern, Änderung aufheben)', () => {
  // Row "Tage ändern", waits. Wrong behaviour caught: a move drops `yearly`, or skips the limits of a season.
  it('a waiting season moves both days and stays yearly', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31')
    const [row] = await s.dated(s.saibling)
    await s.as.owner.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), change: row!._id, from: '2028-06-15', until: '2028-09-15' })
    expect(await s.dated(s.saibling)).toMatchObject([{ from: '2028-06-15', until: '2028-09-15', yearly: true }])
    expect(await errorOf(s.as.owner.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), change: row!._id, from: '2028-06-15', until: '2029-06-15' }))).toMatchObject({ key: 'errors.yearlyTooLong' })
  })

  // Row "Tage ändern", holds. Wrong behaviour caught: the start of a holding season moves, or the new end counts only for
  // this year.
  it('a holding season moves only its end, and the new end counts for every year', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31')
    const [row] = await s.dated(s.saibling)
    const move = (from: string, until: string) => s.as.owner.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), change: row!._id, from, until })
    expect(await errorOf(move('2027-10-02', '2027-11-15'))).toMatchObject({ key: 'errors.holdingFromFixed' })
    await move('2027-10-08', '2027-11-15')
    await s.advanceTo(at('2027-11-16') + 1000)
    expect((await s.item(s.saibling))?.upcoming).toEqual([{ from: '2028-10-08', until: '2028-11-15', yearly: true, data: { price: { amount: 990, currency: 'EUR' } } }])
  })

  // Row "Änderung aufheben", holds, and decision 2. Wrong behaviour caught: removing a holding season only ends this
  // year's time (it comes back), leaves it on the website until a later refresh, or keeps its planned run.
  it('"Änderung aufheben" on a holding season drops it for good: the page shows the normal value at once', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31')
    const [row] = await s.dated(s.saibling)
    const rev = await s.contentRev()
    await s.as.owner.mutation(api.datedChanges.cancel, { site: 'restaurant', opId: opId(), change: row!._id })
    expect(await s.dated(s.saibling)).toEqual([])
    expect(await s.planned()).toEqual([])
    expect(await s.shownPrice(s.saibling)).toBe(1350)
    expect(await s.contentRev()).toBe(rev + 1)
    // Round N8: the history says it does not come back every year any more; a waiting season's line says the same.
    expect((await s.history(s.saibling)).at(-1)).toMatchObject({ kind: 'datedCancelled', msg: { key: 'history.datedEndedYearlyNow', params: { what: { de: 'Preis' } } } })
    await s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' })
    const [waiting] = await s.dated(s.saibling)
    await s.as.owner.mutation(api.datedChanges.cancel, { site: 'restaurant', opId: opId(), change: waiting!._id })
    expect((await s.history(s.saibling)).at(-1)).toMatchObject({ kind: 'datedCancelled', msg: { key: 'history.datedCancelledYearly', params: { what: 'Sommer' } } })
  })

  // What the editor shows. Wrong behaviour caught: the list names the days of the first year, so the notice says "bis
  // 31. Okt. 2026" in 2027, or loses the name and yearly.
  it('the list names the days of the current or next time, with yearly and the name', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31', { name: 'Herbst' })
    await s.season(900, '2027-06-01', '2027-08-31')
    expect((await s.list()).map((r) => [r.from, r.until, r.yearly, r.name ?? null, r.holds])).toEqual([
      ['2027-10-08', '2027-10-31', true, 'Herbst', true],
      ['2028-06-01', '2028-08-31', true, null, false],
    ])
  })

  // Round O3, the platform's half (statusOf's own table is in core). Wrong behaviour caught: the editor's entry drops
  // `yearly`, so a season whose first days lie back reads as an ended one-off change and the pill loses it, or a holding
  // season reads as coming.
  it('the editor\'s status names a season\'s next time and leaves out one that holds', async () => {
    const s = await yearlySetup()
    await s.season(990, '2026-10-08', '2026-10-31', { name: 'Herbst' })
    await s.season(900, '2026-12-01', '2027-01-06')
    const entry = (await s.as.owner.query(api.entries.get, { site: 'restaurant', entry: s.saibling }))!
    const schema = (await s.t.run((ctx) => ctx.db.get(s.site)))!.schema as Schema
    expect(statusOf(schema.bricks.menu!, { data: entry.data, state: 'live', changes: entry.changes }, TODAY, schema.week).waiting)
      .toEqual([{ kind: 'change', from: '2027-12-01', until: '2028-01-06', yearly: true, fields: ['price'], by: people.owner }])
  })

  // Round O2: the history says "jedes Jahr" and names a named change. Wrong behaviour caught: a yearly save reads like a
  // one-off change, three saves that stop and restart a season read the same, or a named change is listed by its fields.
  it.each<[string, (s: Awaited<ReturnType<typeof yearlySetup>>) => Promise<unknown>, string]>([
    ['a yearly, named save', (s) => s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' }), '„Gebeizter Saibling“: Sommer jedes Jahr vom 1. Juni bis 31. August'],
    ['a yearly save without a name', (s) => s.season(990, '2028-06-01', '2028-08-31'), '„Gebeizter Saibling“: Preis jedes Jahr vom 1. Juni bis 31. August'],
    ['a named one-off save', (s) => s.offer(700, '2027-11-01', '2027-11-05', { name: 'Probewoche' }), '„Gebeizter Saibling“: Probewoche vom 1. November bis 5. November'],
    ['a one-off save without a name', (s) => s.offer(700, '2027-11-01', '2027-11-05'), '„Gebeizter Saibling“: Preis vom 1. November bis 5. November'],
    ['"Tage ändern" on a season', async (s) => {
      await s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' })
      await s.as.owner.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), change: (await s.dated(s.saibling))[0]!._id, from: '2028-06-02', until: '2028-08-30' })
    }, '„Gebeizter Saibling“: Sommer gilt jetzt jedes Jahr vom 2. Juni bis 30. August'],
    ['"Tage ändern" on a named one-off change', async (s) => {
      await s.offer(700, '2027-11-01', '2027-11-05', { name: 'Probewoche' })
      await s.as.owner.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), change: (await s.dated(s.saibling))[0]!._id, from: '2027-11-02', until: '2027-11-06' })
    }, '„Gebeizter Saibling“: befristete Änderung (Probewoche) gilt jetzt vom 2. November bis 6. November'],
  ])('the history line of %s', async (_case, step, sentence) => {
    const s = await yearlySetup()
    await step(s)
    expect((await s.history(s.saibling)).at(-1)!.sentence).toBe(sentence)
  })

  // Round O1: the editor's "sonst …" is the value the page reads. Wrong behaviour caught: a dish without a stored
  // `onMenu` reads "sonst leer" although the page shows it (the field's default is true), so the owner believes a
  // season on a dish that is on the menu anyway changes something.
  it.each<[string, Record<string, unknown>, boolean, Record<string, unknown>]>([
    ['a missing value reads as the field\'s default', { onMenu: false }, true, { onMenu: true }],
    ['a stored value reads as stored', { price: { amount: 990 } }, true, { price: { amount: 1350 } }],
    ['no default and no value reads as empty', { onMenu: false }, false, { onMenu: null }],
  ])('the list\'s normal value: %s', async (_case, fields, withDefault, normal) => {
    const s = await yearlySetup()
    if (!withDefault) await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      delete (schema.bricks.menu!.fields.onMenu as { default?: unknown }).default
      await ctx.db.patch(s.site, { schema })
    })
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.saibling, baseRev: 1, fields, from: '2028-06-01', until: '2028-08-31' })
    expect((await s.list()).map((r) => r.normal)).toEqual([normal])
  })
})

// Round N1: one rule for an existing row, decided on the row that is written (found by `change` or by the same days).
// Wrong behaviour caught: a task without `yearly` joins a season by its days and switches it off (writeDated cleared
// yearly and the name), moves it, or a holding row changes `yearly` either way; or a task without `name` cannot touch a
// named row, or drops its name.
describe('the rights on an existing row (round N1)', () => {
  type S = Awaited<ReturnType<typeof yearlySetup>>
  const save = (s: S, args: Record<string, unknown>, who: 'owner' | 'cook' = 'cook') =>
    s.as[who].mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.saibling, baseRev: 1, fields: { price: { amount: 950 } }, ...args })
  const move = (s: S, change: Id<'datedChanges'>, from: string, until: string) =>
    s.as.cook.mutation(api.datedChanges.setDay, { site: 'restaurant', opId: opId(), task: 'menu.offer', change, from, until })
  const waitingSeason = (s: S) => s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' })
  const holdingSeason = (s: S) => s.season(990, '2026-10-08', '2026-10-31')
  const namedOneOff = (s: S) => s.offer(700, '2027-11-01', '2027-11-05', { name: 'Probewoche' })
  it.each<[string, (s: S) => Promise<unknown>, (s: S, id: Id<'datedChanges'>) => Promise<unknown>, string | undefined]>([
    ['a task without yearly, the same days, a waiting season', waitingSeason, (s) => save(s, { task: 'menu.offer', from: '2028-06-01', until: '2028-08-31' }), 'errors.taskCannotYearly'],
    ['a task without yearly, the same days, a holding season', holdingSeason, (s) => save(s, { task: 'menu.offer', from: TODAY, until: '2027-10-31' }), 'errors.taskCannotYearly'],
    ['the owner, the same days, a holding season, yearly left out', holdingSeason, (s) => save(s, { from: TODAY, until: '2027-10-31' }, 'owner'), 'errors.yearlyWhileHolding'],
    ['yearly on a holding one-off change', (s) => s.offer(700, TODAY, '2027-10-12'), (s, id) => save(s, { from: TODAY, until: '2027-10-12', yearly: true, change: id }, 'owner'), 'errors.yearlyOnWhileHolding'],
    ['a task without name edits a named one-off change', namedOneOff, (s, id) => save(s, { task: 'menu.offer', from: '2027-11-01', until: '2027-11-05', change: id }), undefined],
    ['a move through a task without name, a named row', namedOneOff, (s, id) => move(s, id, '2027-11-02', '2027-11-06'), undefined],
    ['a move through a task without yearly, a season', waitingSeason, (s, id) => move(s, id, '2028-06-02', '2028-08-31'), 'errors.taskCannotYearly'],
  ])('%s', async (_case, make, step, key) => {
    const s = await yearlySetup()
    await make(s)
    const [before] = await s.dated(s.saibling)
    if (key) {
      expect(await errorOf(step(s, before!._id))).toMatchObject({ key })
      expect(await s.dated(s.saibling)).toEqual([before])
      return
    }
    await step(s, before!._id)
    expect(await s.dated(s.saibling)).toMatchObject([{ _id: before!._id, name: before!.name }])
  })
})

describe('task keys on the server (state table: another door)', () => {
  // Rule from slice 3: decide by the task, not by which arguments came along. Wrong behaviour caught: staff make a
  // one-off offer come back every year, or give it a name, through a task that does not ask for it; a season task saves
  // without its end.
  it.each<[string, string, Record<string, unknown>, string]>([
    ['yearly through a task that does not ask for it', 'menu.offer', { from: '2028-06-01', until: '2028-08-31', yearly: true }, 'errors.taskCannotYearly'],
    ['a name through a task that does not ask for it', 'menu.offer', { from: '2028-06-01', until: '2028-08-31', name: 'Sommer' }, 'errors.taskCannotName'],
    ['a name through a today-only task', 'menu.offToday', { fields: {}, from: TODAY, until: TODAY, name: 'Heute' }, 'errors.taskCannotName'],
    ['yearly without its end through the season task', 'menu.season', { from: '2028-06-01', yearly: true }, 'errors.taskNeedsDays'],
  ])('refuses %s', async (_, task, args, key) => {
    const s = await yearlySetup()
    const before = await s.stored(s.saibling)
    expect(await errorOf(s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task, entry: s.saibling, baseRev: 1, fields: { price: { amount: 990 } }, ...args }))).toMatchObject({ key })
    expect(await s.dated(s.saibling)).toEqual([])
    expect(await s.stored(s.saibling)).toEqual(before)
  })

  it('the season task saves yearly and a name', async () => {
    const s = await yearlySetup()
    await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.season', entry: s.saibling, baseRev: 1, fields: { price: { amount: 990 } }, from: '2028-06-01', until: '2028-08-31', yearly: true, name: 'Sommer' })
    expect(await s.dated(s.saibling)).toMatchObject([{ yearly: true, name: 'Sommer', by: people.cook }])
  })
})

describe('a request that holds yearly and a name (state table: the person needs a yes)', () => {
  // Wrong behaviour caught: the request loses yearly or the name (the yes makes a one-off change), or a yes after this
  // year's end is refused as stale although the season comes back.
  it('the request holds days, yearly and name; a yes after this year\'s end makes a row that waits for next year', async () => {
    const s = await yearlySetup({ withYes: true })
    // Its days end today; the yes comes after midnight (sessions last 24 hours, so not later).
    const sent = await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.season', entry: s.saibling, baseRev: 1, fields: { price: { amount: 990 } }, from: '2027-10-01', until: TODAY, yearly: true, name: 'Kürbiswochen' }) as unknown as Proposed
    expect(await s.as.cook.query(api.proposals.ownFor, { site: 'restaurant', entry: s.saibling })).toMatchObject({ from: '2027-10-01', until: TODAY, yearly: true, name: 'Kürbiswochen' })
    await s.advanceTo(at('2027-10-09') + 3600_000)
    expect((await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal: sent.proposal }))?.conflictMsg).toBeNull()
    expect(await s.as.owner.mutation(api.proposals.approve, { proposal: sent.proposal })).not.toMatchObject({ status: 'stale' })
    expect(await s.dated(s.saibling)).toMatchObject([{ yearly: true, name: 'Kürbiswochen', by: people.cook }])
    expect((await s.item(s.saibling))?.upcoming).toMatchObject([{ from: '2028-10-01', until: '2028-10-08', yearly: true, name: 'Kürbiswochen' }])
  })

  // Wrong behaviour caught: a request of the sheet's name lines loses the other languages, or reopens without them.
  it('a request holds the names per language, reopens with them, and the yes stores them', async () => {
    const s = await yearlySetup({ withYes: true })
    const name = { de: 'Kürbiswochen', en: 'Pumpkin weeks' }
    const sent = await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.season', entry: s.saibling, baseRev: 1, fields: { price: { amount: 990 } }, from: '2028-10-01', until: '2028-10-08', yearly: true, name }) as unknown as Proposed
    expect(await s.as.cook.query(api.proposals.ownFor, { site: 'restaurant', entry: s.saibling })).toMatchObject({ name: 'Kürbiswochen', names: name })
    await s.as.owner.mutation(api.proposals.approve, { proposal: sent.proposal })
    expect((await s.dated(s.saibling)).map((r) => r.name)).toEqual([name])
  })

  // Round N5: "a year back" is checked when the request is sent, not at the yes. Wrong behaviour caught: a request that
  // starts exactly a year back (allowed when sent) is refused at a yes two days later, and nobody can fix its day.
  it('a request from exactly a year back: the yes two days later saves it', async () => {
    const s = await yearlySetup({ withYes: true })
    const yearBack = `${Number(TODAY.slice(0, 4)) - 1}${TODAY.slice(4)}`
    const sent = await s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.season', entry: s.saibling, baseRev: 1, fields: { price: { amount: 990 } }, from: yearBack, until: '2026-10-31', yearly: true }) as unknown as Proposed
    await s.advanceTo(NOW + 2 * 86_400_000)
    await renewSession(s.t, 'owner')
    await renewSession(s.t, 'cook')
    expect(await s.as.owner.mutation(api.proposals.approve, { proposal: sent.proposal })).not.toMatchObject({ status: 'stale' })
    expect(await s.dated(s.saibling)).toMatchObject([{ from: yearBack, until: '2026-10-31', yearly: true, by: people.cook }])
  })
})

describe('the bundle and export (state table: export, import, file form)', () => {
  // Keep: the platform read without a yearly row on the page gives byte for byte what it gave before. Wrong behaviour
  // caught: a waiting season of a field outside timeline.public changes what a page gets.
  it('a waiting season of a private field leaves the bundle as it was, byte for byte', async () => {
    const s = await yearlySetup()
    const before = await s.bundleText()
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.saibling, baseRev: 1, fields: { veg: 'vegan' }, from: '2028-06-01', until: '2028-08-31', yearly: true, name: 'Sommer' })
    expect(await s.bundleText()).toBe(before)
  })

  // Wrong behaviour caught: a backup loses yearly or the name (the season would come back as a one-off change), or an
  // import drops a season whose first time has passed.
  it('a backup carries yearly and name; an import holds a season whose days are today and plans one that has passed', async () => {
    const s = await yearlySetup()
    await s.season(990, '2028-06-01', '2028-08-31', { name: 'Sommer' })
    const snapshot = await s.t.query(internal.backup.snapshot, { site: s.site })
    expect(snapshot.entries.find((e) => e.id === s.saibling)).toMatchObject({ changes: [{ from: '2028-06-01', until: '2028-08-31', yearly: true, name: 'Sommer', set: { price: { amount: 990 } } }] })

    vi.stubEnv('GINKO_LOCAL', '1')
    const dish = { category: 'starters', name: { de: 'Forelle' }, price: { amount: 1200 }, allergens: ['D'], veg: 'none' }
    await s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [],
      entries: [{ id: 'm1', brick: 'menu', kind: 'item', order: 99, prints: {}, rev: 1, data: dish, changes: [
        { from: '2026-10-01', until: '2026-10-31', yearly: true, name: 'Herbst', set: { price: { amount: 1000 } } },
        { from: '2027-06-01', until: '2027-08-31', yearly: true, set: { price: { amount: 1100 } } },
        { from: '2027-09-01', until: '2027-09-30', set: { price: { amount: 900 } } },
      ] }],
    })
    const menu = await s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'menu')).collect())
    const trout = menu.find((e) => (e.data as { name: { de: string } }).name.de === 'Forelle')!
    const rows = await s.dated(trout._id)
    expect(rows.map((r) => [r.from, r.yearly ?? false, r.name ?? null, r.holds !== undefined])).toEqual([['2026-10-01', true, 'Herbst', true], ['2027-06-01', true, null, false]])
    expect(await s.shownPrice(trout._id)).toBe(1000)
  })
})
