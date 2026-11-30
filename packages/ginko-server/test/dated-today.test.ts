// Slice 6 Part B: the single `hours` on Today, on dated changes. Today's status and the reminder read the values of
// today (rule 6); `entries.ofBricks` sends the changes with an end that hold today, with their values, name and whether
// the person may lift them (rule 4); a today-only press whose fixed values hold today already is refused (rule 3). Each
// test names the row of the paper's state table (2026-11-26-cp3-slice6, "State table") it stands for. Next to
// dated-until.test.ts, whose rules for exceptions (runs, moves, stale yes) stay.
import { dayStartIn, type Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import de from '../i18n/de.json' with { type: 'json' }
import en from '../i18n/en.json' with { type: 'json' }
import { errorOf, kitchen, opId, people, setRoles, setup } from './setup'

// Thursday 8 October 2026, 12:00 in Vienna: the restaurant is open 11:30–14:00 and 17:30–22:00.
const NOW = Date.parse('2026-10-08T10:00:00Z')
const TODAY = '2026-10-08'
const at = (day: string) => dayStartIn(day, 'Europe/Vienna')
const OPEN_TODAY = { kind: 'rule', rule: 'opening-hours', today: { ranges: [['11:30', '14:00'], ['17:30', '22:00']] } }
const CLOSED_TODAY = { kind: 'rule', rule: 'opening-hours', today: { closed: true } }
/** A week of evenings only: the season "Herbstabende". */
const evenings = Object.fromEntries(['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((d) => [d, { closed: false, from1: '17:00', to1: '21:30' }]))

type Held = { id: string; from: string; until: string; name?: string; yearly?: true; values: Record<string, unknown>; lift?: { task?: string } }
type Proposed = { proposal: Id<'proposals'> }

/** The restaurant on a fake clock; the cook's role holds "Heute geschlossen" (`grants` adds more items, `approval` puts "Heute geschlossen" under withYes). */
async function todaySetup(opts: { grants?: string[]; approval?: boolean } = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('GINKO_MAIL', 'outbox')
  vi.stubEnv('SITE_URL', 'https://ginko.test')
  const s = await setup()
  const items = opts.grants ?? ['hours.closedToday']
  const yes = opts.approval ? items.filter((i) => i === 'hours.closedToday') : []
  await setRoles(s, { kitchen: { alone: [...kitchen.alone, ...items.filter((i) => !yes.includes(i))], withYes: [...kitchen.withYes, ...yes] } })
  const hours = s.entries.hours!
  const saibling = s.entries['menu-saibling']!
  const rows = (entry: Id<'entries'> = hours) => s.t.run((ctx) => ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).collect())
  const stored = async () => (await s.t.run((ctx) => ctx.db.get(hours)))!.data
  /** "Heute geschlossen", with a reason when given. */
  const press = (who: 'owner' | 'cook' = 'owner', name?: string) =>
    s.as[who].mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'hours.closedToday', entry: hours, baseRev: 1, fields: {}, from: TODAY, until: TODAY, ...(name ? { name } : {}) })
  /** "Urlaub oder Ruhetag eintragen" by the owner. */
  const closure = (from: string, until: string, name = 'Betriebsurlaub') =>
    s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'hours.closure', entry: hours, baseRev: 1, fields: {}, from, until, name })
  /** "Saisonzeiten eintragen" by the owner: evenings only, every year. */
  const season = (from: string, until: string) =>
    s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'hours.season', entry: hours, baseRev: 1, fields: { week: evenings }, from, until, yearly: true, name: 'Herbstabende' })
  const status = async (who: 'owner' | 'cook' = 'owner') => (await s.as[who].query(api.sites.today, { site: 'restaurant' })).find((x) => x.brick === 'hours')?.line
  const entryOf = async (who: 'owner' | 'cook', brick: string, id: Id<'entries'>, slim = false) =>
    (await s.as[who].query(api.entries.ofBricks, { site: 'restaurant', bricks: [brick], ...(slim ? { slim } : {}) })).find((e) => e._id === id) as { data: Record<string, unknown>; holding?: Held[]; changes?: { fields: string[] }[] } | undefined
  const holding = async (who: 'owner' | 'cook' = 'owner') => (await entryOf(who, 'hours', hours))?.holding ?? []
  const advanceTo = async (time: number) => {
    vi.advanceTimersByTime(time - Date.now())
    await s.t.finishInProgressScheduledFunctions()
  }
  return { ...s, hours, saibling, rows, stored, press, closure, season, status, entryOf, holding, advanceTo }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('B. a normal day, nothing holds', () => {
  // Wrong behaviour caught: the press writes the entry or a second row, Today's status still reads the normal week
  // (open) on a day the website says closed, the reason is lost, or the read sends no line for Today.
  it('the press writes 1 row; the status reads closed from the values of today; the read sends the change with its reason', async () => {
    const s = await todaySetup()
    const before = await s.stored()
    expect(await s.status()).toEqual(OPEN_TODAY)
    await s.press('owner', 'Krankheit')
    expect(await s.rows()).toMatchObject([{ from: TODAY, until: TODAY, name: 'Krankheit', fields: { closed: true }, holds: expect.any(Number) }])
    expect(await s.stored()).toEqual(before)
    expect(await s.status()).toEqual(CLOSED_TODAY)
    const [row] = await s.rows()
    expect(await s.holding()).toEqual([{ id: row!._id, from: TODAY, until: TODAY, name: 'Krankheit', values: { closed: true }, lift: {} }])
  })

  // Rule 3 (ruled general during Part B): the second press of the same day. Wrong behaviour caught: the second press
  // joins silently (the sheet closes as if it had done something), changes the reason of the first, or makes a row.
  it('a second press of the same day is refused with the sentence of rule 3; nothing is written', async () => {
    const s = await todaySetup()
    await s.press('cook', 'Krankheit')
    const [first] = await s.rows()
    expect(await errorOf(s.press('owner', 'Wasserrohrbruch'))).toMatchObject({ key: 'errors.alreadyToday' })
    expect(await errorOf(s.press('owner'))).toMatchObject({ key: 'errors.alreadyToday' })
    expect(await s.rows()).toEqual([first])
    expect([de.errors.alreadyToday, en.errors.alreadyToday]).toEqual(['Das ist für heute schon eingetragen.', 'This is already entered for today.'])
  })

  // Rule 3 is general: the same check serves "Gericht heute aus". Wrong behaviour caught: the rule knows `closed` only
  // (a trade word in the server), so a dish out today can be pressed out again.
  it('"Gericht heute aus" on a dish that is out today already is refused the same way', async () => {
    const s = await todaySetup()
    const out = () => s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.soldOut', entry: s.saibling, baseRev: 1, fields: {}, from: TODAY, until: TODAY })
    await out()
    expect(await errorOf(out())).toMatchObject({ key: 'errors.alreadyToday' })
    expect(await s.rows(s.saibling)).toHaveLength(1)
  })
})

describe('rule 3 is for a press that only fixes values (round Q-6)', () => {
  // Wrong behaviour caught: the owner who opens today's closure to give it another reason is refused with "already
  // entered for today", so a typo in the reason the website shows cannot be fixed.
  it('a save that edits the today-only change (a new reason) goes through and renames it', async () => {
    const s = await todaySetup()
    await s.press('owner', 'Krankheit')
    const [row] = await s.rows()
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'hours.closedToday', entry: s.hours, baseRev: 1, change: row!._id, fields: {}, from: TODAY, until: TODAY, name: 'Wasserrohrbruch' })
    expect(await s.rows()).toMatchObject([{ _id: row!._id, name: 'Wasserrohrbruch', fields: { closed: true } }])
  })

  // Wrong behaviour caught: a today-only task that asks fields besides its fixed values is refused because the fixed
  // ones hold already, so "other hours today" can never be entered on an open day.
  it('a today-only task that asks fields is not refused because its fixed values hold', async () => {
    const s = await todaySetup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      schema.bricks.hours!.tasks!.push({ id: 'todayHours', label: 'Heute andere Zeiten', kind: 'edit', fields: ['week'], set: { closed: false }, when: { from: '@today', until: '@today' } } as never)
      await ctx.db.patch(s.site, { schema })
      // `closed: false` stored, so the fixed value holds today.
      await ctx.db.patch(s.hours, { data: { ...((await ctx.db.get(s.hours))!.data as object), closed: false } })
    })
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'hours.todayHours', entry: s.hours, baseRev: 1, fields: { week: evenings }, from: TODAY, until: TODAY })
    expect(await s.rows()).toMatchObject([{ from: TODAY, until: TODAY, fields: { week: evenings } }])
  })
})

describe('C. a today-only closure holds', () => {
  // Wrong behaviour caught: "Aufheben" leaves the closure on Today or the website, a stale second lift fails without
  // its sentence, or the line stays.
  it('"Aufheben" removes the row and the line; the status reads the hours of the day; a second lift is stale', async () => {
    const s = await todaySetup()
    await s.press('owner', 'Krankheit')
    const [row] = await s.rows()
    await s.as.cook.mutation(api.datedChanges.cancel, { site: 'restaurant', opId: opId(), task: 'hours.closedToday', change: row!._id })
    expect([await s.rows(), await s.holding(), await s.status()]).toEqual([[], [], OPEN_TODAY])
    expect(await errorOf(s.as.owner.mutation(api.datedChanges.cancel, { site: 'restaurant', opId: opId(), change: row!._id }))).toMatchObject({ key: 'errors.datedNotFound' })
  })

  // Column "Midnight". Wrong behaviour caught: Today keeps yesterday's closure until the end run has passed (the read
  // trusts the row instead of its days), so the owner reads "closed" on the next morning.
  it('after midnight the line and the closed status are gone, also before the end run', async () => {
    const s = await todaySetup()
    await s.press('owner', 'Krankheit')
    vi.setSystemTime(at('2026-10-09') + 60_000)
    expect(await s.holding()).toEqual([])
    expect(await s.status()).toEqual(OPEN_TODAY)
  })
})

describe('D. a closure of several days holds', () => {
  // Rule 3 and the line of a longer closure. Wrong behaviour caught: "Heute geschlossen" can be pressed on a day the
  // closure holds, or the line has no name or no end.
  it('the press is refused; the line names the closure with its end', async () => {
    const s = await todaySetup()
    await s.closure(TODAY, '2026-10-12')
    expect(await errorOf(s.press('owner'))).toMatchObject({ key: 'errors.alreadyToday' })
    expect(await s.holding()).toMatchObject([{ from: TODAY, until: '2026-10-12', name: 'Betriebsurlaub', values: { closed: true } }])
    expect(await s.status()).toEqual(CLOSED_TODAY)
  })

  // Rule 4: a task lifts only what it could have made. Wrong behaviour caught: the cook with only "Heute geschlossen" is
  // offered "Jetzt beenden" on the Betriebsurlaub (or may send it), a holder of `closure` or the owner is not, or the
  // offered lift names no task for staff (the cancel would be refused).
  it.each<[string, 'owner' | 'cook', string[], { task?: string } | undefined]>([
    ['the owner, without a task', 'owner', [], {}],
    ['staff with "Urlaub oder Ruhetag eintragen"', 'cook', ['hours.closure'], { task: 'hours.closure' }],
    ['staff with only "Heute geschlossen"', 'cook', ['hours.closedToday'], undefined],
    ['staff with no task on the hours: the line, no lift', 'cook', [], undefined],
  ])('who may lift: %s', async (_name, who, grants, lift) => {
    const s = await todaySetup({ grants })
    await s.closure(TODAY, '2026-10-12')
    const [held] = await s.holding(who)
    expect(held).toMatchObject({ name: 'Betriebsurlaub' })
    expect(held!.lift).toEqual(lift)
  })

  it('a today-only row may be lifted through "Heute geschlossen"; the read says so with the task', async () => {
    const s = await todaySetup()
    await s.press('owner')
    expect((await s.holding('cook'))[0]!.lift).toEqual({ task: 'hours.closedToday' })
  })
})

describe('E and F. a closure waits, a season holds', () => {
  // Row E and "only those that hold": no future value leaves for Today. Wrong behaviour caught: a closure that waits stops
  // the press of today, shows as Today's line, or its values reach the entry Today reads.
  it('E: a waiting closure does not stop the press, is not in the line, and its values do not leave', async () => {
    const s = await todaySetup()
    await s.closure('2026-10-20', '2026-10-25')
    const entry = await s.entryOf('owner', 'hours', s.hours)
    expect([entry?.holding, entry?.data.closed, entry?.changes?.map((c) => c.fields)]).toEqual([undefined, undefined, [['closed']]])
    await s.press('owner')
    expect((await s.holding()).map((h) => [h.from, h.until])).toEqual([[TODAY, TODAY]])
    expect(await s.rows()).toHaveLength(2)
  })

  // Row F and rule 1. Wrong behaviour caught: the status reads the normal week while a season holds, a season stops the
  // press, or the season's hours win over "Heute geschlossen".
  it('F: the status reads the season\'s hours; the press is as in B and closed wins', async () => {
    const s = await todaySetup()
    await s.season('2026-10-01', '2026-10-31')
    expect(await s.status()).toEqual({ kind: 'rule', rule: 'opening-hours', today: { ranges: [['17:00', '21:30']] } })
    expect(await s.holding()).toMatchObject([{ from: '2026-10-01', until: '2026-10-31', yearly: true, name: 'Herbstabende', values: { week: evenings }, lift: {} }])
    await s.press('owner', 'Krankheit')
    expect(await s.status()).toEqual(CLOSED_TODAY)
    expect((await s.holding()).map((h) => h.name)).toEqual(['Herbstabende', 'Krankheit'])
  })
})

describe('G. the person needs a yes', () => {
  // Wrong behaviour caught: the request already closes the website or Today, or a yes after midnight closes the next day.
  it('the press makes a request; Today and the page do not change; the yes after midnight is stale', async () => {
    const s = await todaySetup({ approval: true })
    const sent = await s.press('cook', 'Krankheit') as unknown as Proposed
    expect(sent.proposal).toBeDefined()
    expect([await s.rows(), await s.holding(), await s.status()]).toEqual([[], [], OPEN_TODAY])
    await s.advanceTo(at('2026-10-09') + 3600_000)
    expect(await s.as.owner.mutation(api.proposals.approve, { proposal: sent.proposal })).toMatchObject({ status: 'stale' })
    expect(await s.rows()).toEqual([])
  })
})

describe('the row badge of a collection (Today, rows of a collection)', () => {
  // Wrong behaviour caught: the slim entries of Schnell ändern carry no holding values, so a dish out today shows no
  // badge "Aus" on its row.
  it('the slim entry of a dish out today carries the change that holds', async () => {
    const s = await todaySetup()
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.soldOut', entry: s.saibling, baseRev: 1, fields: {}, from: TODAY, until: TODAY })
    expect((await s.entryOf('owner', 'menu', s.saibling, true))?.holding).toMatchObject([{ from: TODAY, until: TODAY, values: { soldOut: true } }])
  })
})

// V2 of the slice 6 review: the website panel reads one entry (`entries.get`, `entries.single`) and needs the same
// `holding` as Today's `entries.ofBricks` to leave out a "today only" task that is done and offer "Aufheben". Wrong
// behaviour caught: the two reads send no `holding` (the panel offers "Gericht heute aus" on a dish that is out and the
// server refuses the save), or another shape, or a `lift` for a person who may not lift the change.
describe('entries.get and entries.single send the holding of entries.ofBricks', () => {
  it.each<['owner' | 'cook', { task?: string } | undefined]>([['owner', {}], ['cook', undefined]])('entries.get, a dish out today, for the %s', async (who, lift) => {
    const s = await todaySetup({ grants: [] })
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'menu.soldOut', entry: s.saibling, baseRev: 1, fields: {}, from: TODAY, until: TODAY })
    const listed = (await s.entryOf(who, 'menu', s.saibling))?.holding
    const got = (await s.as[who].query(api.entries.get, { site: 'restaurant', entry: s.saibling }) as { holding?: Held[] } | null)?.holding
    expect([got, got?.[0]?.values, got?.[0]?.lift]).toEqual([listed, { soldOut: true }, lift])
  })

  it.each<['owner' | 'cook', { task?: string } | undefined]>([['owner', {}], ['cook', undefined]])('entries.single, the hours closed today, for the %s', async (who, lift) => {
    const s = await todaySetup({ grants: [] })
    await s.press('owner')
    const got = (await s.as[who].query(api.entries.single, { site: 'restaurant', brick: 'hours' }) as { holding?: Held[] } | null)?.holding
    expect([got, got?.[0]?.values, got?.[0]?.lift]).toEqual([await s.holding(who), { closed: true }, lift])
  })
})
