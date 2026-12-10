// "Geplant für einen Tag" (slice 4, B1): what the website will do by itself, for every member, with the steps the server
// allows each person.
import { dayStartIn, type Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { kitchen, opId, people, setRoles, setup } from './setup'

const NOW = Date.parse('2026-10-08T10:00:00Z')
const SITE = { site: 'restaurant' }

/** The restaurant on a fake clock, with a menu task that asks two days ("Aktionspreis") and one that is yearly ("Saisonpreis"). */
async function plannedSetup(opts: { withYes?: boolean } = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  const s = await setup()
  await s.t.run(async (ctx) => {
    const schema = (await ctx.db.get(s.site))!.schema as Schema
    const menu = schema.bricks.menu! as { timeline?: { public: string[] }; tasks: { id: string }[] }
    menu.timeline = { public: ['price'] }
    menu.tasks = menu.tasks.filter((task) => !['season', 'offer'].includes(task.id))
    menu.tasks.push(
      { id: 'season', label: 'Saisonpreis', kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } } as never,
      { id: 'offer', label: 'Aktionspreis', kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask', until: 'ask' } } as never,
    )
    await ctx.db.patch(s.site, { schema })
  })
  const dated = ['menu.season', 'menu.offer']
  await setRoles(s, { kitchen: opts.withYes ? { alone: kitchen.alone, withYes: [...kitchen.withYes, ...dated] } : { alone: [...kitchen.alone, ...dated], withYes: kitchen.withYes } })
  const list = (who: 'owner' | 'cook' = 'owner') => s.as[who].query(api.planned.list, SITE)
  return { ...s, list }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('planned.list', () => {
  // Wrong behaviour caught: a kind of plan is missing (a forgotten one fires), the rows are out of order, a person who is
  // not the owner sees less, or a clock time is lost.
  it('lists each kind of plan for every member, soonest first, a clock time only where there is one', async () => {
    const s = await plannedSetup()
    const save = (entry: string, fields: Record<string, unknown>, days: Record<string, unknown>) =>
      s.as.owner.mutation(api.entries.save, { ...SITE, opId: opId(), entry: s.entries[entry]!, baseRev: 1, fields, ...days })
    await save('menu-frittaten', { price: { amount: 590 } }, { from: '2026-10-12' })
    await save('menu-saibling', { price: { amount: 1290 } }, { from: '2026-10-15', until: '2026-10-20' })
    await save('menu-schnitzel', { price: { amount: 2490 } }, { from: '2026-12-01', until: '2027-02-28', yearly: true })
    const draft = await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'menu', data: { category: 'starters', name: { de: 'Kürbissuppe' }, price: { amount: 690 }, allergens: ['G'], veg: 'none' } }) as { entry: Id<'entries'> }
    const at = dayStartIn('2026-10-10', 'Europe/Vienna') + 11 * 3_600_000
    await s.as.owner.mutation(api.entries.publish, { ...SITE, opId: opId(), entry: draft.entry, lifeRev: 1, at })
    await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'notices', publish: {}, data: { text: { de: 'Ruhetag am Sonntag' }, until: '2026-10-12' } })

    const owner = await s.list()
    expect(owner.rows.map((r) => [r.day, r.kind, r.title, r.at ?? null, r.yearly ?? null])).toEqual(expect.arrayContaining([
      ['2026-10-10', 'online', 'Kürbissuppe', at, null],
      ['2026-10-12', 'starts', expect.any(String), null, null],
      ['2026-10-12', 'leaves', 'Ruhetag am Sonntag', null, null],
      ['2026-10-15', 'starts', expect.any(String), null, null],
      ['2026-10-20', 'ends', expect.any(String), null, null],
      ['2026-12-01', 'starts', expect.any(String), null, true],
      ['2027-02-28', 'ends', expect.any(String), null, true],
    ]))
    expect(owner.rows.map((r) => r.day)).toEqual(owner.rows.map((r) => r.day).toSorted())
    // An end or a leave is on its last day (the day the person typed) and, within a day, after what starts.
    expect(owner.rows.filter((r) => r.day === '2026-10-12').map((r) => r.kind)).toEqual(['starts', 'leaves'])
    expect(owner.rows.find((r) => r.kind === 'online')).toMatchObject({ by: { self: true } })
    expect(owner.capped).toBe(false)
    // Every member sees every plan; only the steps differ.
    expect((await s.list('cook')).rows.map((r) => r.key)).toEqual(owner.rows.map((r) => r.key))
  })

  // F3. Wrong behaviour caught: a week's end, the rhythm of a brick with `repeats`, shows as a plan every week ("verlässt
  // die Website nach diesem Tag"), while a notice with an end keeps its row.
  it('a live period entry makes no row', async () => {
    const s = await plannedSetup()
    expect((await s.t.run((ctx) => ctx.db.get(s.entries['week-2026-10-12']!)))!.state ?? 'live').toBe('live')
    await s.as.owner.mutation(api.entries.create, { ...SITE, opId: opId(), brick: 'notices', publish: {}, data: { text: { de: 'Ruhetag am Sonntag' }, until: '2026-10-12' } })
    const leaves = (await s.list()).rows.filter((r) => r.kind === 'leaves')
    expect([leaves.filter((r) => r.brick === 'lunch').length, leaves.some((r) => r.title === 'Ruhetag am Sonntag' && r.day === '2026-10-12')]).toEqual([0, true])
  })

  // Wrong behaviour caught: the list offers a step the server would refuse (a person who needs a yes moves someone
  // else's plan), or hides one the person may take; an end row offers a step (ruling 8: only "Eintrag öffnen").
  it.each([
    ['the owner', 'owner', false, { move: {}, cancel: {} }],
    ['a cook whose dated tasks are free', 'cook', false, { move: { task: 'menu.season' }, cancel: { task: 'menu.season' } }],
    ['a cook whose dated tasks wait for a yes', 'cook', true, {}],
  ] as const)('the start of the owner\'s exception, read by %s', async (_, who, withYes, steps) => {
    const s = await plannedSetup({ withYes })
    await s.as.owner.mutation(api.entries.save, { ...SITE, opId: opId(), entry: s.entries['menu-saibling']!, baseRev: 1, fields: { price: { amount: 1290 } }, from: '2026-10-15', until: '2026-10-20' })
    const rows = (await s.list(who)).rows.filter((r) => r.day === '2026-10-15' || r.day === '2026-10-20')
    expect(rows.map((r) => [r.kind, r.move ?? null, r.cancel ?? null])).toEqual([
      ['starts', steps.move ?? null, steps.cancel ?? null],
      ['ends', null, null],
    ])
  })

  // F4. Wrong behaviour caught: a row offers "Eintrag öffnen" to a person who cannot open the area (the cook lands on
  // "Diesen Bereich kannst du nicht bearbeiten"), or hides it from one who can.
  it('says per row whether the person may open the entry', async () => {
    const s = await plannedSetup()
    await s.as.owner.mutation(api.entries.save, { ...SITE, opId: opId(), task: 'hours.closedToday', entry: s.entries.hours!, baseRev: 1, fields: {}, from: '2026-10-08', until: '2026-10-08' })
    await s.as.owner.mutation(api.entries.save, { ...SITE, opId: opId(), entry: s.entries['menu-saibling']!, baseRev: 1, fields: { price: { amount: 1290 } }, from: '2026-10-15', until: '2026-10-20' })
    const openBy = async (who: 'owner' | 'cook') => [...new Set((await s.list(who)).rows.filter((r) => r.brick === 'hours' || r.brick === 'menu').map((r) => `${r.brick}:${r.open}`))].toSorted()
    expect([await openBy('cook'), await openBy('owner')]).toEqual([['hours:false', 'menu:true'], ['hours:true', 'menu:true']])
  })

  // Wrong behaviour caught: a site with very many plans reads them all on every change, or cuts them without saying so.
  // Round T7: "Nur meine" filtered after the cap, so the person's own plan behind 101 others was missing and the list
  // said it was cut.
  it('reads at most 100 planned publishes and says that it cut, after the filters', async () => {
    const s = await plannedSetup()
    const own = await s.t.run(async (ctx) => {
      const template = (await ctx.db.get(s.entries['menu-saibling']!))!
      const { _id, _creationTime, ...rest } = template
      for (let i = 0; i < 101; i++) await ctx.db.insert('entries', { ...rest, state: 'draft', publishAt: NOW + (i + 1) * 3_600_000, publishBy: people.cook })
      return ctx.db.insert('entries', { ...rest, state: 'draft', publishAt: NOW + 200 * 3_600_000, publishBy: people.owner })
    })
    const planned = await s.list()
    expect(planned.rows.filter((r) => r.kind === 'online')).toHaveLength(100)
    expect(planned).toMatchObject({ cap: 100, capped: true })
    const mine = await s.as.owner.query(api.planned.list, { ...SITE, mine: true })
    expect(mine.rows.map((r) => r.entry)).toEqual([own])
    expect(mine.capped).toBe(false)
  })
})
