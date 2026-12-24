// One entry per period on the platform (checkpoint 3, slice 5): rules 1 to 8 of the paper, numbers 2, 3 and 5, on a fake
// clock. The brick `weekly` of the restaurant repeats every week (Monday to Friday, `early: 'afterWorkdays'`); the cook
// holds "Mittagsmenü dieser Woche" (`weekly.thisWeek`). Each test names the rule, number or row of the state table.
import { dayStartIn, nextPeriod, runningPeriod, todayIn, type Repeats, type Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import * as bothHomes from '../../ginko/test/fixtures/both-homes-weekly'
import { approveSeen, errorOf, kitchen, opId, people, renewSession, setRoles, setup } from './setup'

/** Wednesday 25 November 2026, 11:00 in Vienna: the running week is 23 to 29 November, the next 30 November to 6 December. */
const NOW = Date.parse('2026-11-25T10:00:00Z')
const at = (day: string) => dayStartIn(day, 'Europe/Vienna')
const THIS = '2026-11-23'
const NEXT = '2026-11-30'

type Person = 'owner' | 'cook'
type Saved = { entry: Id<'entries'>; rev: number; change?: string; proposal?: Id<'proposals'> }
type Seen = { entry: Id<'entries'>; rev: number; lifeRev: number } | null

async function periodSetup(opts: { repeats?: Partial<Repeats>; withYes?: boolean; taskFields?: string[]; grants?: string[]; now?: number; status?: Record<string, unknown> } = {}) {
  vi.useFakeTimers()
  vi.setSystemTime(opts.now ?? NOW)
  vi.stubEnv('GINKO_MAIL', 'outbox')
  vi.stubEnv('SITE_URL', 'https://ginko.test')
  const s = await setup()
  const repeats: Repeats = { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: { daysBefore: 1, at: '17:00' }, ...opts.repeats }
  await s.t.run(async (ctx) => {
    const schema = (await ctx.db.get(s.site))!.schema as Schema
    schema.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }
    // The demo's lunch has `repeats` and its own reminder too; only `weekly` counts here.
    schema.bricks.lunch!.tasks = []
    Object.assign(schema.bricks.lunch!, { repeats: { ...(schema.bricks.lunch as { repeats: Repeats }).repeats, remind: false } })
    ;(schema.bricks as Record<string, unknown>).weekly = {
      kind: 'collection', label: 'Mittagsmenü',
      // One language for the test values: `dish: 'Gulasch'` instead of `{ de: 'Gulasch' }`.
      fields: { weekOf: { type: 'date', label: 'Woche ab' }, dish: { type: 'text', label: 'Gericht', max: 80, translate: false }, note: { type: 'text', label: 'Hinweis', max: 200, optional: true, translate: false } },
      listing: { title: 'weekOf' }, order: { field: 'weekOf', dir: 'desc' }, repeats, ...(opts.status ? { status: opts.status } : {}),
      tasks: [
        { id: 'thisWeek', label: 'Mittagsmenü dieser Woche', kind: 'period', period: 'current', ...(opts.taskFields ? { fields: opts.taskFields } : {}) },
        { id: 'nextWeek', label: 'Nächste Woche eintragen', kind: 'period', period: 'next' },
        { id: 'edit', label: 'Bearbeiten', kind: 'edit', fields: ['dish', 'note'] },
      ],
    }
    await ctx.db.patch(s.site, { schema })
  })
  // The cook's role: the kitchen items plus the period tasks; `opts.grants` replaces the kitchen items, `withYes` puts the period tasks under withYes.
  const base = opts.grants ? { alone: [], withYes: [] } : kitchen
  const items = opts.grants ?? ['weekly.thisWeek']
  await setRoles(s, { kitchen: opts.withYes ? { alone: base.alone, withYes: [...base.withYes, ...items] } : { alone: [...base.alone, ...items], withYes: base.withYes } })
  const rows = () => s.t.run(async (ctx) => (await ctx.db.query('entries').collect()).filter((e) => e.brick === 'weekly'))
  const live = async () => (await rows()).filter((e) => !e.deletedAt)
  const byStart = async (start: string) => (await live()).find((e) => (e.data as { weekOf?: string }).weekOf === start)
  const history = () => s.t.run(async (ctx) => (await ctx.db.query('changes').collect()).filter((c) => c.brick === 'weekly'))
  const outbox = () => s.t.run((ctx) => ctx.db.query('outbox').collect())
  const proposals = () => s.t.run(async (ctx) => (await ctx.db.query('proposals').collect()).filter((p) => p.brick === 'weekly'))
  /** The first day of the period a sheet of `task` shows when it opens now. */
  const shown = (task: 'thisWeek' | 'nextWeek') => {
    const week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] } as const
    const today = todayIn('Europe/Vienna')
    return (task === 'thisWeek' ? runningPeriod(repeats, week, today) : nextPeriod(repeats, week, today)).start
  }
  /**
   * A press on the primary button of a period task: the period the sheet showed (`period`, by default the one it shows
   * now) and what it saw (`seen`) go with the values.
   */
  const press = (person: Person, task: 'thisWeek' | 'nextWeek', fields: Record<string, unknown>, seen: Seen = null, period = shown(task)) =>
    s.as[person].mutation(api.entries.savePeriod, { site: 'restaurant', opId: opId(), task: `weekly.${task}`, period, fields, seen }) as Promise<Saved>
  /** The owner makes an entry in the full editor (live with `publish: {}`). */
  const create = (weekOf: string, dish = 'Gulasch', publish: boolean = true) =>
    s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'weekly', data: { weekOf, dish }, ...(publish ? { publish: {} } : {}) }) as Promise<{ entry: Id<'entries'> }>
  const seenOf = async (start: string): Promise<Seen> => { const e = await byStart(start); return e ? { entry: e._id, rev: e.rev, lifeRev: e.lifeRev } : null }
  /** Moves the clock to `time` (never back) and lets the runs that came due finish. */
  const advanceTo = async (time: number) => {
    vi.advanceTimersByTime(Math.max(0, time - Date.now()))
    await s.t.finishInProgressScheduledFunctions()
  }
  return { ...s, rows, live, byStart, history, outbox, proposals, shown, press, create, seenOf, advanceTo }
}
type S = Awaited<ReturnType<typeof periodSetup>>

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

/** Entries per week start among drafts, planned and online entries (not the trash): number 2 wants at most 1 each. */
const perPeriod = async (s: S) => {
  const count: Record<string, number> = {}
  for (const e of await s.live()) { const start = (e.data as { weekOf: string }).weekOf; count[start] = (count[start] ?? 0) + 1 }
  return Object.values(count).filter((n) => n > 1).length
}
const says = (error: unknown, key: string) => JSON.stringify(error).includes(key)

describe('rule 3: a period task works on its period only (state table, press)', () => {
  // States A and B, press. Wrong behaviour caught: the press makes no entry, makes it for another week, leaves it a draft.
  it.each([['thisWeek', THIS], ['nextWeek', NEXT]] as const)('%s with no entry makes one entry of its period, online', async (task, start) => {
    const s = await periodSetup({ grants: ['weekly.thisWeek', 'weekly.nextWeek'] })
    const saved = await s.press('cook', task, { dish: 'Gulasch' })
    const rows = await s.live()
    expect(rows.map((r) => [r._id, (r.data as { weekOf: string }).weekOf, r.state ?? 'live'])).toEqual([[saved.entry, start, 'live']])
  })

  // State D, press. Wrong behaviour caught: a second entry, or the change stays unpublished.
  it('with the online entry it saves that entry, online at once', async () => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch')
    await s.press('cook', 'thisWeek', { dish: 'Knödel' }, await s.seenOf(THIS))
    expect((await s.live()).map((r) => [(r.data as { dish: string }).dish, r.state ?? 'live'])).toEqual([['Knödel', 'live']])
  })

  // State C, press, and its column "offline meanwhile". Wrong behaviour caught: the draft is saved but stays off the page.
  it.each([['a draft', false]] as const)('with %s it saves and publishes that entry', async (_, publish) => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch', publish)
    await s.press('cook', 'thisWeek', { dish: 'Knödel' }, await s.seenOf(THIS))
    expect((await s.live()).map((r) => [(r.data as { dish: string }).dish, r.state ?? 'live'])).toEqual([['Knödel', 'live']])
  })

  // State D, its column "offline meanwhile" (P-4). Wrong behaviour caught: an unpublish moves no field rev, so the press
  // of a sheet that still showed the week online saved it and put it back online unseen.
  it('the entry was taken offline meanwhile: the press writes nothing and says who; a press that saw it offline saves and publishes', async () => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch')
    const seen = (await s.seenOf(THIS))!
    await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry: seen.entry, lifeRev: seen.lifeRev })
    const offline = (await s.byStart(THIS))!
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen))
    expect([error.code, says(error, 'errors.periodOffline'), error.details?.lifeRev, await s.byStart(THIS)]).toEqual(['CHANGED_SINCE', true, offline.lifeRev, offline])
    expect(error.details?.who).toMatchObject({ kind: 'member' })
    await s.press('cook', 'thisWeek', { dish: 'Knödel' }, { ...seen, lifeRev: offline.lifeRev })
    expect((await s.live()).map((r) => [(r.data as { dish: string }).dish, r.state ?? 'live'])).toEqual([['Knödel', 'live']])
  })

  // State C, its column "online meanwhile". Wrong behaviour caught: any other life state refuses the press, also the one
  // it wanted (the week online).
  it('a draft that went online meanwhile: the press saves it, no conflict', async () => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch', false)
    const seen = (await s.seenOf(THIS))!
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: seen.entry, lifeRev: seen.lifeRev })
    await s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen)
    expect((await s.live()).map((r) => [(r.data as { dish: string }).dish, r.state ?? 'live'])).toEqual([['Knödel', 'live']])
  })

  // State D through nextWeek: the owner corrects next week's menu. Wrong behaviour caught: the press writes the running
  // week, or makes a second entry of the coming one.
  it('nextWeek with the coming week\'s entry saves that entry and never touches the running one', async () => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch')
    await s.create(NEXT, 'Knödel')
    const running = (await s.byStart(THIS))!
    await s.press('owner', 'nextWeek', { dish: 'Schnitzel' }, await s.seenOf(NEXT))
    expect([(await s.live()).length, ((await s.byStart(NEXT))!.data as { dish: string }).dish, (await s.byStart(THIS))!.rev]).toEqual([2, 'Schnitzel', running.rev])
  })

  // Column "someone else made or saved the entry meanwhile" of A, and the event "the entry exists already". Wrong
  // behaviour caught: two people pressing in state A make two entries, or the second press overwrites the first.
  it('someone else made the entry meanwhile: the press writes nothing and says so', async () => {
    const s = await periodSetup()
    await s.press('owner', 'thisWeek', { dish: 'Gulasch' })
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, null))
    expect([error.code, says(error, 'errors.periodTaken'), (await s.live()).length, ((await s.live())[0]!.data as { dish: string }).dish]).toEqual(['CHANGED_SINCE', true, 1, 'Gulasch'])
    // The sheet says who: "{name} hat diese Woche gerade eingetragen."
    expect(error.details?.who).toMatchObject({ kind: 'member' })
  })

  // Column "someone else saved" of C and D. Wrong behaviour caught: a press with an old rev overwrites the newer values.
  it('someone else saved the entry meanwhile: the standard conflict, nothing written', async () => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch')
    const seen = await s.seenOf(THIS)
    await s.press('owner', 'thisWeek', { dish: 'Schnitzel' }, seen)
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen))
    expect([error.code, ((await s.byStart(THIS))!.data as { dish: string }).dish]).toEqual(['CHANGED_SINCE', 'Schnitzel'])
  })

  // Column "to the trash meanwhile" of C and D. Wrong behaviour caught: the press brings back a removed entry, or makes a
  // new one the person did not choose ("Neu eintragen" is a second press with `seen: null`).
  it('the entry went to the trash meanwhile: the press is refused; a second press with nothing seen makes a new one', async () => {
    const s = await periodSetup()
    await s.create(THIS, 'Gulasch')
    const seen = await s.seenOf(THIS)
    const row = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: row._id, lifeRev: row.lifeRev })
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen))
    expect([error.code, says(error, 'errors.periodEntryRemoved'), (await s.live()).length]).toEqual(['CHANGED_SINCE', true, 0])
    // "{name} hat den Eintrag dieser Woche entfernt."
    expect(error.details?.who).toMatchObject({ kind: 'member' })
    const again = await s.press('cook', 'thisWeek', { dish: 'Knödel' }, null)
    expect([(await s.live()).map((r) => r._id), (await s.rows()).length]).toEqual([[again.entry], 2])
  })

  // Another door, a part left out. Wrong behaviour caught: a direct call moves the week, writes a field the task does not
  // hold, or reaches an entry of another week by its id.
  it.each<[string, (s: S) => Promise<unknown>]>([
    ['another start in the fields', (s) => s.press('cook', 'thisWeek', { weekOf: NEXT, dish: 'Knödel' })],
    ['the start of this week in the fields', (s) => s.press('cook', 'thisWeek', { weekOf: THIS, dish: 'Knödel' })],
    ['an entry id of another period', async (s) => { await s.create(NEXT); return s.press('cook', 'thisWeek', { dish: 'Knödel' }, await s.seenOf(NEXT)) }],
  ])('refuses %s and writes nothing', async (_, call) => {
    const s = await periodSetup()
    const before = JSON.stringify((await s.live()).map((r) => [r._id, r.rev]))
    await errorOf(call(s))
    expect(await s.byStart(THIS)).toBeUndefined()
    expect(JSON.stringify((await s.live()).filter((r) => (r.data as { weekOf: string }).weekOf !== NEXT || before.includes(r._id)).map((r) => [r._id, r.rev]))).toBe(before)
  })

  it('refuses a field outside the task\'s fields', async () => {
    const s = await periodSetup({ taskFields: ['dish'] })
    expect(await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel', note: 'Mit Salat' }))).toMatchObject({ code: 'FORBIDDEN' })
    expect(await s.live()).toEqual([])
  })

  // The event "the period turns while the sheet is open". Wrong behaviour caught: a press after midnight on Monday saves
  // last week's sheet into the new week, or into the old entry.
  it('a press that saw last week\'s entry arrives after the week turned: refused, nothing written', async () => {
    const s = await periodSetup({ repeats: { early: 'never' } })
    await s.create(THIS, 'Gulasch')
    const seen = await s.seenOf(THIS)
    await s.advanceTo(at(NEXT) + 1000)
    await renewSession(s.t, 'cook')
    await renewSession(s.t, 'owner')
    const rev = (await s.byStart(THIS))!.rev
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen, THIS))
    expect([error.code, says(error, 'errors.periodTurned'), (await s.byStart(THIS))!.rev, await s.byStart(NEXT)]).toEqual(['CHANGED_SINCE', true, rev, undefined])
  })

  // Ruling P1 after Part A. `seen: null` does not say which week the sheet showed. Wrong behaviour caught: a sheet of
  // "Diese Woche" with no entry, opened on the last evening and pressed after the week turned (at midnight, or after the
  // last workday with the weekend rule), makes the new week's entry online with the values typed for the old one.
  it.each([
    ['never', 'at midnight on Monday', '2026-11-29T20:00:00Z', at(NEXT) + 1000],
    ['afterWorkdays', 'after the last workday (Saturday)', '2026-11-27T20:00:00Z', Date.parse('2026-11-28T08:00:00Z')],
  ] as const)('a press that saw no entry arrives after the week turned (early: %s, %s): refused, the new week has no entry', async (early, _when, opened, pressed) => {
    const s = await periodSetup({ repeats: { early } })
    await s.advanceTo(Date.parse(opened))
    const period = s.shown('thisWeek')
    await s.advanceTo(pressed)
    await renewSession(s.t, 'cook')
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, null, period))
    expect([period, s.shown('thisWeek'), error.code, says(error, 'errors.periodTurned'), await s.live()]).toEqual([THIS, NEXT, 'CHANGED_SINCE', true, []])
  })

  // Ruling P1 and P-13: the period is the first day of a week. Wrong behaviour caught: a call with something else (not a
  // day, or a day inside a week) reads as "the week turned"; the first day of another week still does.
  it.each([
    ['not a day', '23.11.2026', 'INVALID', 'errors.dayInvalid'],
    ['a day that is no first day of a week', '2026-11-25', 'INVALID', 'errors.dayInvalid'],
    ['the first day of another week', '2026-11-16', 'CHANGED_SINCE', 'errors.periodTurned'],
  ])('a press whose period is %s is refused as such, and nothing is written', async (_, period, code, key) => {
    const s = await periodSetup()
    const error = await errorOf(s.press('cook', 'thisWeek', { dish: 'Knödel' }, null, period))
    expect([error.code, says(error, key), await s.live()]).toEqual([code, true, []])
  })

  // Calendar day "midnight in the site's time zone, not in UTC". Wrong behaviour caught: the week turns at midnight UTC
  // (01:00 in Vienna), so a press at 00:30 on Monday in Vienna lands in the week that is over.
  it.each([['23:30 on Sunday in Vienna', '2026-11-29T22:30:00Z', THIS], ['00:30 on Monday in Vienna (23:30 UTC on Sunday)', '2026-11-29T23:30:00Z', NEXT]])('a press at %s', async (_, time, start) => {
    const s = await periodSetup({ repeats: { early: 'never' } })
    await s.advanceTo(Date.parse(time))
    await renewSession(s.t, 'cook')
    await s.press('cook', 'thisWeek', { dish: 'Knödel' })
    expect((await s.live()).map((r) => (r.data as { weekOf: string }).weekOf)).toEqual([start])
  })
})

describe('number 3 and the bold rows: a person with other rights on an entry that exists', () => {
  // Number 3 (writes by a holder of only a period task to an entry outside its period = 0), row "the holder of only
  // thisWeek on the coming week's entry". Wrong behaviour caught: the task's grant opens another door to next week.
  it.each<[string, (s: S, e: { _id: Id<'entries'>; rev: number; lifeRev: number }) => Promise<unknown>]>([
    ['save', (s, e) => s.as.cook.mutation(api.entries.save, { site: 'restaurant', opId: opId(), task: 'weekly.thisWeek', entry: e._id, baseRev: e.rev, fields: { dish: 'Knödel' } })],
    ['publish', (s, e) => s.as.cook.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), task: 'weekly.thisWeek', entry: e._id, lifeRev: e.lifeRev })],
    ['remove', (s, e) => s.as.cook.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), task: 'weekly.thisWeek', entry: e._id, lifeRev: e.lifeRev })],
    ['the period task with its id', (s, e) => s.press('cook', 'thisWeek', { dish: 'Knödel' }, { entry: e._id, rev: e.rev, lifeRev: e.lifeRev })],
  ])('the holder of only thisWeek cannot %s next week\'s entry', async (_, call) => {
    const s = await periodSetup({ grants: ['weekly.thisWeek'] })
    await s.create(NEXT, 'Gulasch', false)
    const e = (await s.byStart(NEXT))!
    await errorOf(call(s, e))
    expect(await s.byStart(NEXT)).toMatchObject({ rev: e.rev, lifeRev: e.lifeRev, data: { dish: 'Gulasch' } })
  })

  it('the holder of only thisWeek cannot restore an entry of another week from the trash', async () => {
    const s = await periodSetup({ grants: ['weekly.thisWeek'] })
    await s.create(NEXT, 'Gulasch')
    const e = (await s.byStart(NEXT))!
    await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: e._id, lifeRev: e.lifeRev })
    expect(await errorOf(s.as.cook.mutation(api.entries.restore, { site: 'restaurant', opId: opId(), task: 'weekly.thisWeek', entry: e._id, lifeRev: e.lifeRev + 1 }))).toMatchObject({ code: 'FORBIDDEN' })
  })

  // Row "the holder of only nextWeek after the week turned". Wrong behaviour caught: the task still opens (and changes)
  // the entry it made last week, which is now the running week.
  it('the holder of only nextWeek after the week turned works on the new coming week; the running entry stays', async () => {
    const s = await periodSetup({ grants: ['weekly.nextWeek'] })
    const made = await s.press('cook', 'nextWeek', { dish: 'Gulasch' })
    await s.advanceTo(at('2026-11-28') + 1000)
    await renewSession(s.t, 'cook')
    const { rev, lifeRev } = (await s.byStart(NEXT))!
    await s.press('cook', 'nextWeek', { dish: 'Knödel' })
    expect([(await s.byStart(NEXT))!.rev, ((await s.byStart('2026-12-07'))!.data as { dish: string }).dish, made.entry]).toEqual([rev, 'Knödel', (await s.byStart(NEXT))!._id])
    expect(await errorOf(s.press('cook', 'nextWeek', { dish: 'Schnitzel' }, { entry: made.entry, rev, lifeRev }))).toMatchObject({ code: 'CHANGED_SINCE' })
  })
})

describe('rules 1 and 2, number 2: at most one entry per period, the start is fixed', () => {
  // Number 2: every door of rule 1. Wrong behaviour caught: some door lets a second entry of one week through.
  // Each row names the refusal that stops it: rule 1's own sentence, or an earlier one of that door.
  it.each<[string, (s: S) => Promise<unknown>, string]>([
    ['create with the start of a taken period', async (s) => { await s.create(THIS); return s.create(THIS, 'Knödel', false) }, 'errors.periodTaken'],
    ['create as a draft beside a draft', async (s) => { await s.create(THIS, 'Gulasch', false); return s.create(THIS, 'Knödel', false) }, 'errors.periodTaken'],
    ['restore while the period got a new entry', async (s) => {
      await s.create(THIS)
      const e = (await s.byStart(THIS))!
      await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: e._id, lifeRev: e.lifeRev })
      await s.create(THIS, 'Knödel')
      return s.as.owner.mutation(api.entries.restore, { site: 'restaurant', opId: opId(), entry: e._id, lifeRev: e.lifeRev + 1 })
    }, 'errors.periodTaken'],
    // A history door. A revert writes only fields a later change touched, and no change touches the start (rule 2), so it
    // cannot move a week; what is left is a revert of an entry removed while its period got a new entry.
    ['revert of an entry that was removed while the period got a new entry', async (s) => {
      await s.create(THIS)
      const e = (await s.byStart(THIS))!
      const made = (await s.history()).at(-1)!
      await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: e._id, baseRev: e.rev, fields: { dish: 'Knödel' }, publish: true })
      const now = (await s.byStart(THIS))!
      await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: now._id, lifeRev: now.lifeRev })
      await s.create(THIS, 'Schnitzel')
      return s.as.owner.mutation(api.entries.revert, { site: 'restaurant', opId: opId(), entry: e._id, change: made._id })
    }, 'errors.entryDeletedRestoreFirst'],
    // The other history door: undo of a save of an entry that was removed while the period got a new entry.
    ['undo of a save after the entry was removed and the period got a new entry', async (s) => {
      await s.create(THIS)
      const e = (await s.byStart(THIS))!
      await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: e._id, baseRev: e.rev, fields: { dish: 'Knödel' }, publish: true })
      const saved = (await s.history()).at(-1)!
      const now = (await s.byStart(THIS))!
      await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: now._id, lifeRev: now.lifeRev })
      await s.create(THIS, 'Schnitzel')
      return s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: saved._id })
    }, 'errors.entryDeletedSince'],
    // A removal is not undoable at all (SPEC 4.2): that door refuses before rule 1 is asked; `restore` is the way back.
    ['undo of the removal while the period got a new entry', async (s) => {
      await s.create(THIS)
      const e = (await s.byStart(THIS))!
      await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: e._id, lifeRev: e.lifeRev })
      const removal = (await s.history()).at(-1)!
      await s.create(THIS, 'Knödel')
      return s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: removal._id })
    }, 'errors.changeNotUndoable'],
    ['the yes to a request made while the period was free', async (s) => {
      await setRoles(s, { kitchen: { withYes: ['weekly.thisWeek'] } })
      const asked = await s.press('cook', 'thisWeek', { dish: 'Knödel' })
      await s.create(THIS)
      return s.as.owner.mutation(api.proposals.approve, { proposal: asked.proposal! })
    }, 'errors.periodTaken'],
    ['the import with two entries of one period', (s) => s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [], entries: [
        { id: 'a', brick: 'weekly', kind: 'item', order: 1, prints: {}, rev: 1, data: { weekOf: THIS, dish: 'Gulasch' } },
        { id: 'b', brick: 'weekly', kind: 'item', order: 2, prints: {}, rev: 1, data: { weekOf: THIS, dish: 'Knödel' } },
      ],
    }), 'errors.importPeriodTaken'],
  ])('%s', async (_, call, key) => {
    const s = await periodSetup()
    vi.stubEnv('GINKO_LOCAL', '1')
    const result = await call(s).then((r) => r, (e: unknown) => e)
    expect([await perPeriod(s), says(result, key)]).toEqual([0, true])
  })

  // P-14. Wrong behaviour caught: Duplicate copies the week, so the copy is refused as a second entry of that week.
  it('Duplicate of a week makes a draft without a week, with the other values', async () => {
    const s = await periodSetup()
    const { entry } = await s.create(THIS, 'Gulasch')
    const copy = await s.as.owner.mutation(api.entries.duplicate, { site: 'restaurant', opId: opId(), entry }) as { entry: Id<'entries'> }
    const row = (await s.rows()).find((r) => r._id === copy.entry)!
    expect([row.state, row.data]).toEqual(['draft', { dish: 'Gulasch' }])
  })

  // P-15. Wrong behaviour caught: undo takes the week off an entry whose start a save set (the entry leaves its period),
  // and a revert to a version before the start is refused as a whole instead of doing the rest.
  it.each<[string, (s: S, entry: Id<'entries'>, made: string, saved: string) => Promise<unknown>]>([
    ['undo of the save that set it', (s, _entry, _made, saved) => s.as.owner.mutation(api.entries.undo, { site: 'restaurant', opId: opId(), change: saved })],
    ['a revert to the version before it', (s, entry, made) => s.as.owner.mutation(api.entries.revert, { site: 'restaurant', opId: opId(), entry, change: made })],
  ])('%s keeps the start and changes the rest', async (_, back) => {
    const s = await periodSetup()
    const { entry } = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'weekly', data: { dish: 'Gulasch' } }) as { entry: Id<'entries'> }
    const made = (await s.history()).at(-1)!._id
    const draft = (await s.rows()).find((r) => r._id === entry)!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry, baseRev: draft.rev, fields: { weekOf: THIS, dish: 'Knödel' } })
    const saved = (await s.history()).at(-1)!._id
    await back(s, entry, made, saved)
    expect((await s.rows()).find((r) => r._id === entry)!.data).toEqual({ weekOf: THIS, dish: 'Gulasch' })
  })

  // Rule 1 counts drafts, planned and online entries, not the trash. Wrong behaviour caught: a week in the trash blocks it.
  it('an entry in the trash does not take its period', async () => {
    const s = await periodSetup()
    await s.create(THIS)
    const e = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: e._id, lifeRev: e.lifeRev })
    await s.create(THIS, 'Knödel')
    expect((await s.live()).length).toBe(1)
  })

  // Another door: a create with a day that is no period start.
  it('refuses a create whose start is no first day of a week', async () => {
    const s = await periodSetup()
    expect(says(await errorOf(s.create('2026-11-25')), 'NOT_PERIOD_START')).toBe(true)
    expect(await s.live()).toEqual([])
  })

  // Rule 2. Wrong behaviour caught: an editor save, a revert to another version or a dated change moves an entry's week.
  it.each<[string, (s: S, e: { _id: Id<'entries'>; rev: number }) => Promise<unknown>]>([
    ['a save of the start', (s, e) => s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: e._id, baseRev: e.rev, fields: { weekOf: NEXT } })],
    ['a dated change of the start', (s, e) => s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: e._id, baseRev: e.rev, fields: { weekOf: NEXT }, from: '2026-11-27' })],
  ])('refuses %s', async (_, call) => {
    const s = await periodSetup()
    await s.create(THIS)
    const e = (await s.byStart(THIS))!
    const error = await errorOf(call(s, e))
    expect([says(error, 'errors.periodStartFixed'), (await s.byStart(THIS))!.rev]).toEqual([true, e.rev])
  })

  // Row "a dated change on a field of a period entry": works as for every entry (slices 3 and 4 behave as now).
  it('a dated change of another field works as on every entry', async () => {
    const s = await periodSetup()
    await s.create(THIS)
    const e = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: e._id, baseRev: e.rev, fields: { dish: 'Knödel' }, from: '2026-11-27' })
    expect(await s.t.run(async (ctx) => (await ctx.db.query('datedChanges').collect()).filter((r) => r.entry === e._id).length)).toBe(1)
  })
})

describe('rules 4 to 6: a request, due and a stale yes', () => {
  // State E, press, and F1. Wrong behaviour caught: each press of the cook adds a request, so the owner says yes to old
  // values; a press on the week the first press made as a draft asks again, so "gesendet" restarts; or the yes lays the
  // first press's values over the draft the cook saved since.
  it('a second press on the draft week saves the draft and keeps the waiting request', async () => {
    const s = await periodSetup({ withYes: true })
    const first = await s.press('cook', 'thisWeek', { dish: 'Gulasch' })
    const asked = (await s.proposals()).find((p) => p.status === 'open')!
    const again = await s.press('cook', 'thisWeek', { dish: 'Knödel' }, await s.seenOf(THIS))
    const open = (await s.proposals()).filter((p) => p.status === 'open')
    const week = (await s.byStart(THIS))!
    expect([first.proposal !== undefined, again.proposal ?? null, open.map((p) => [p._id, p.op, p.createdAt]), (week.data as { dish: string }).dish, week.state])
      .toEqual([true, null, [[asked._id, 'publish', asked.createdAt]], 'Knödel', 'draft'])
    await approveSeen(s, asked._id)
    expect((await s.live()).map((r) => [(r.data as { dish: string }).dish, r.state ?? 'live'])).toEqual([['Knödel', 'live']])
  })

  // F1 with A5. Wrong behaviour caught: a press on a draft week the owner planned leaves two open requests (the plan
  // turned into the cook's request, and the older request to publish at once), so a yes to the older one skips the plan.
  it('a press on a planned draft week leaves one open request: the plan, for its time', async () => {
    const s = await periodSetup({ withYes: true })
    await s.press('cook', 'thisWeek', { dish: 'Gulasch' })
    const week = (await s.byStart(THIS))!
    const at = Date.now() + 86_400_000
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: week._id, lifeRev: week.lifeRev, at })
    const again = await s.press('cook', 'thisWeek', { dish: 'Knödel' }, await s.seenOf(THIS))
    const open = (await s.proposals()).filter((p) => p.status === 'open')
    expect([(again as { planWaits?: number }).planWaits, open.map((p) => [p.op, (p.args as { at?: number }).at ?? null])]).toEqual([at, [['publish', at]]])
  })

  // F1 × A5. Wrong behaviour caught: a press with nothing changed on a planned draft week asks to publish it now, beside
  // the plan, though there is nothing to ask.
  it('a press with nothing changed on a planned draft week makes no request', async () => {
    const s = await periodSetup({ withYes: true })
    await s.press('cook', 'thisWeek', { dish: 'Gulasch' })
    const week = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: week._id, lifeRev: week.lifeRev, at: Date.now() + 86_400_000 })
    await s.press('cook', 'thisWeek', {}, await s.seenOf(THIS))
    expect((await s.proposals()).filter((p) => p.status === 'open')).toEqual([])
  })

  // State E, the yes after the week was taken offline (P-4). Wrong behaviour caught: the yes is refused like a press,
  // though the person who says yes decides; or the request stores another shape of what the sheet saw.
  it('the yes to a request on an online week that went offline since saves and publishes it', async () => {
    const s = await periodSetup({ withYes: true })
    await s.create(THIS, 'Gulasch')
    const seen = (await s.seenOf(THIS))!
    const asked = await s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen)
    expect((await s.proposals())[0]!.args).toMatchObject({ seen })
    await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry: seen.entry, lifeRev: seen.lifeRev })
    await approveSeen(s, asked.proposal!)
    expect((await s.live()).map((r) => [(r.data as { dish: string }).dish, r.state ?? 'live'])).toEqual([['Knödel', 'live']])
  })

  // Wrong behaviour caught: the yes saves the press's values into the draft week, then the publish refuses the week; the
  // request is stale, but the draft is changed.
  it('a yes whose publish is refused leaves the draft week and the counters as they were', async () => {
    const s = await periodSetup({ withYes: true })
    await s.create(THIS, 'Gulasch')
    const seen = (await s.seenOf(THIS))!
    const asked = await s.press('cook', 'thisWeek', { note: 'Nur mittags' }, seen)
    await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry: seen.entry, lifeRev: seen.lifeRev })
    // A draft may lack its dish; the week cannot go online without one.
    const week = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: week._id, baseRev: week.rev, fields: { dish: null } })
    const state = async () => ({ rows: await s.rows(), history: await s.history(), site: await s.t.run((ctx) => ctx.db.get(s.site)), ops: await s.t.run((ctx) => ctx.db.query('ops').collect()) })
    const before = await state()
    expect(await approveSeen(s, asked.proposal!)).toMatchObject({ status: 'stale', reasonMsg: { key: 'history.staleRefused' } })
    expect((await s.proposals())[0]!.status).toBe('stale')
    expect(await state()).toEqual(before)
  })

  // Slice 4, A1. Wrong behaviour caught: the yes to a press on a week that is a draft publishes fields the press did not
  // send and the owner never saw (a note added after the detail loaded).
  it('the yes to a press on a draft week is for the week the owner looked at, its other fields included', async () => {
    const s = await periodSetup({ withYes: true })
    await s.create(THIS, 'Gulasch')
    const seen = (await s.seenOf(THIS))!
    const asked = await s.press('cook', 'thisWeek', { dish: 'Knödel' }, seen)
    await s.as.owner.mutation(api.entries.unpublish, { site: 'restaurant', opId: opId(), entry: seen.entry, lifeRev: seen.lifeRev })
    const looked = await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal: asked.proposal! })
    const week = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: week._id, baseRev: week.rev, fields: { note: 'Nur mittags' } })
    expect((await errorOf(s.as.owner.mutation(api.proposals.approve, { proposal: asked.proposal!, seen: looked.seen! }))).code).toBe('CHANGED_SINCE')
    expect((await s.as.owner.query(api.proposals.get, { site: 'restaurant', proposal: asked.proposal! })).diff.find((d) => d.field === 'note')?.after).toBe('Nur mittags')
    await approveSeen(s, asked.proposal!)
    expect((await s.live()).map((r) => { const d = r.data as { dish: string; note?: string }; return [d.dish, d.note, r.state ?? 'live'] })).toEqual([['Knödel', 'Nur mittags', 'live']])
  })

  // State E, open. Wrong behaviour caught: the sheet of a period task finds no waiting request (it has no entry to ask
  // by), or finds another person's, so the cook sees someone else's values as his own.
  it('ownFor by task and period gives the person\'s own open request for that period, never another person\'s', async () => {
    const s = await periodSetup({ withYes: true })
    const own = (person: Person, period: string) => s.as[person].query(api.proposals.ownFor, { site: 'restaurant', task: 'weekly.thisWeek', period })
    const asked = await s.press('cook', 'thisWeek', { dish: 'Gulasch' })
    // The press made the week as a draft, which holds the values: the request is to publish it (F1).
    expect(await own('cook', THIS)).toMatchObject({ proposal: asked.proposal, status: 'open', task: 'weekly.thisWeek', op: 'publish', fields: {} })
    expect([await own('owner', THIS), await own('cook', NEXT)]).toEqual([null, null])
  })

  // The call's shape (lead ruling for B3). Wrong behaviour caught: a call with both or neither answers something.
  it('ownFor takes exactly one of { entry } or { task, period }; every other shape is refused', async () => {
    const s = await periodSetup({ withYes: true })
    const entry = (await s.create(THIS)).entry
    const shapes = [{}, { entry, task: 'weekly.thisWeek', period: THIS }, { entry, period: THIS }, { task: 'weekly.thisWeek' }, { period: THIS }, { task: 'weekly.thisWeek', period: '23.11.2026' }]
    const codes = await Promise.all(shapes.map(async (shape) => (await errorOf(s.as.cook.query(api.proposals.ownFor, { site: 'restaurant', ...shape }))).code))
    expect(codes).toEqual(shapes.map(() => 'INVALID'))
  })

  // Rule 6. Wrong behaviour caught: a yes after the week is over puts last week's menu online as an entry.
  it('the yes after the period is over changes nothing and marks the request stale', async () => {
    const s = await periodSetup({ withYes: true })
    const asked = await s.press('cook', 'thisWeek', { dish: 'Gulasch' })
    await s.advanceTo(at('2026-12-01') + 1000)
    await renewSession(s.t, 'owner')
    await approveSeen(s, asked.proposal!).catch((e: unknown) => e)
    expect([(await s.live()).filter((e) => e.state !== 'draft').length, (await s.proposals())[0]!.status]).toEqual([0, 'stale'])
  })

  // Rule 6, the history line a person reads (round O follow-up 4). Wrong behaviour caught: the stale request names the
  // week by ISO days ("vom 2026-11-23 bis 2026-11-29"). A press makes its week as a draft now (A2c); an open request to
  // add a week from before that still exists (internals/migrations.md), and the week can get an entry meanwhile.
  it('the yes to an older request whose week got an entry meanwhile is stale, and its reason names the week by its days', async () => {
    const s = await periodSetup({ withYes: true })
    const asked = { proposal: await s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'create', brick: 'weekly', args: { site: 'restaurant', opId: 'old-press', task: 'weekly.thisWeek', period: THIS, fields: { dish: 'Gulasch' } }, base: {},
      sentence: 'Woche anlegen', author: 'u-koch', via: 'ui', status: 'open', createdAt: Date.now(),
    })) }
    await s.create(THIS, 'Knödel')
    await s.as.owner.mutation(api.proposals.approve, { proposal: asked.proposal }).catch((e: unknown) => e)
    const row = (await s.proposals())[0]!
    expect([row.status, row.reason]).toEqual(['stale', 'Für die Woche vom 23. Nov. bis 29. Nov. gibt es schon einen Eintrag. Bitte stell die Anfrage neu.'])
  })

  // Rule 4 on the platform's Today: due while the running week has no online entry; not for the cook whose request waits,
  // and not for the owner who can say yes to it (slice 5, F1: the request row says it, a due row would say it twice).
  it('Today: due without an online entry of the running week; entered with one; not due while a request for it waits', async () => {
    const s = await periodSetup({ withYes: true })
    const dueFor = async (person: Person) => {
      const today = await s.as[person].query(api.sites.today, { site: 'restaurant' }) as { brick: string; due: boolean }[]
      return today.find((x) => x.brick === 'weekly')?.due ?? false
    }
    expect(await dueFor('owner')).toBe(true)
    await s.press('cook', 'thisWeek', { dish: 'Gulasch' })
    expect([await dueFor('cook'), await dueFor('owner')]).toEqual([false, false])
    const week = (await s.byStart(THIS))!
    await s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: week._id, lifeRev: week.lifeRev })
    expect(await dueFor('owner')).toBe(false)
  })

  // Slice 5 review R1. Wrong behaviour caught: a request to REMOVE the running week's draft counts as a request to put
  // it online, so the owner's due row goes away while the week is still missing on the website.
  it('Today: a request to remove the running week\'s draft leaves the week due for the owner', async () => {
    const s = await periodSetup({ withYes: true })
    const draft = await s.create(THIS, 'Gulasch', false)
    await s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'remove', brick: 'weekly', entry: draft.entry, args: { site: 'restaurant', opId: 'remove-press', entry: draft.entry }, base: {},
      sentence: 'Woche löschen', author: 'u-koch', via: 'ui', status: 'open', createdAt: Date.now(),
    }))
    const today = await s.as.owner.query(api.sites.today, { site: 'restaurant' }) as { brick: string; due: boolean }[]
    expect(today.find((x) => x.brick === 'weekly')?.due).toBe(true)
  })
})

describe('the Studio list (paper, "List")', () => {
  // Wrong behaviour caught: the rows lack their start, so the Studio cannot name a row by its week or mark an ended
  // week "vorbei" (its statusOf reads the row's `dates`), and an older week sorts above a newer one.
  it('lists newest first, and every row carries its start', async () => {
    const s = await periodSetup()
    await s.create('2026-11-16')
    await s.create(NEXT)
    await s.create(THIS)
    const page = await s.as.owner.query(api.entries.list, { site: 'restaurant', brick: 'weekly', limit: 10 }) as { rows: { dates: Record<string, unknown> }[] }
    expect(page.rows.map((r) => r.dates.weekOf)).toEqual([NEXT, THIS, '2026-11-16'])
  })
})

describe('rule 7: kept (the daily retention run)', () => {
  // Wrong behaviour caught: old weeks stay forever, or a week is removed while it is still within `keep`.
  // Today (25 November) the past weeks are 16 November (one back), 9 November (two back) and 2 November (three back).
  it.each<[string, Repeats['keep'], string[]]>([
    ['keep 2', 2, ['2026-11-02']],
    ['keep all', 'all', []],
  ])('%s: weeks that ended more than keep periods ago go to the trash, with a history line', async (_, keep, trashed) => {
    const s = await periodSetup({ repeats: { keep } })
    for (const start of ['2026-11-02', '2026-11-09', '2026-11-16', THIS]) await s.create(start)
    await s.t.mutation(internal.retention.daily, {})
    expect((await s.rows()).filter((e) => e.deletedAt).map((e) => (e.data as { weekOf: string }).weekOf)).toEqual(trashed)
    if (trashed.length) expect((await s.history()).at(-1)).toMatchObject({ actor: 'system', msg: { key: 'history.periodKept' } })
  })
})

describe('rule 8: the reminder', () => {
  /** Sunday 29 November 2026, 17:00 in Vienna: one day before the coming week (30 November). */
  const SUNDAY_17 = Date.parse('2026-11-29T16:00:00Z')

  // Wrong behaviour caught: no mail for an empty coming week, a mail though it is entered or planned, mail at another
  // hour, to people without the task, or twice.
  it('mails the owner and the holders of a period task once, when the coming week has no entry', async () => {
    const s = await periodSetup()
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 - 60 * 60 * 1000 })).toEqual({ sent: 0 })
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 })).toEqual({ sent: 2 })
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 + 5 * 60 * 1000 })).toEqual({ sent: 0 })
    expect((await s.outbox()).map((m) => m.to).sort()).toEqual(['koch@example.com', 'wirtin@example.com'])
  })

  it.each<[string, (s: S) => Promise<unknown>]>([
    ['the coming week is online', (s) => s.create(NEXT)],
    ['the coming week is planned to go online by its start', (s) => s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'weekly', data: { weekOf: NEXT, dish: 'Gulasch' }, publish: { at: at(NEXT) } })],
  ])('sends nothing when %s', async (_, enter) => {
    const s = await periodSetup()
    await enter(s)
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 })).toEqual({ sent: 0 })
  })

  // The day and the hour are the site's, not UTC's. Wrong behaviour caught: the mail goes at 17:00 UTC (18:00 in Vienna),
  // at any hour of the right day, or at 17:00 of another day.
  it.each([
    ['the right day at 16:00', SUNDAY_17 - 60 * 60 * 1000],
    ['the right day at 18:00 (17:00 UTC)', SUNDAY_17 + 60 * 60 * 1000],
    ['the right hour on Saturday', SUNDAY_17 - 24 * 60 * 60 * 1000],
    ['the right hour on Monday', SUNDAY_17 + 24 * 60 * 60 * 1000],
  ])('sends nothing at %s', async (_, now) => {
    const s = await periodSetup()
    expect(await s.t.mutation(internal.reminders.sweep, { now })).toEqual({ sent: 0 })
  })

  // Wrong behaviour caught: the reminder mailed the asker whose own request for the coming week waits, and the owner who
  // has that request to decide, as if nobody had acted (Today's line does not). A request for another week changes nothing.
  it.each([
    { name: 'for the coming week', period: NEXT, sent: 0 },
    { name: 'for the running week', period: THIS, sent: 2 },
  ])('a waiting request $name: $sent mails', async ({ period, sent }) => {
    const s = await periodSetup({ withYes: true, grants: ['weekly.thisWeek', 'weekly.nextWeek'] })
    expect(await s.press('cook', period === NEXT ? 'nextWeek' : 'thisWeek', { dish: 'Gulasch' })).toMatchObject({ proposal: expect.any(String) })
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 })).toEqual({ sent })
  })

  // Wrong behaviour caught: a brick with `repeats` and a status line that is due for its own reason (a week without a
  // note) was skipped for the asker and the owner too, as if only the missing period were due. They still get that line.
  it('a waiting request for the missing period does not hide a line that is due for another reason', async () => {
    const s = await periodSetup({ withYes: true, grants: ['weekly.thisWeek', 'weekly.nextWeek'], status: { missing: 'note' } })
    await s.create(THIS)
    expect(await s.press('cook', 'nextWeek', { dish: 'Gulasch' })).toMatchObject({ proposal: expect.any(String) })
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 })).toEqual({ sent: 2 })
    const lines = (await s.outbox()).map((m) => (m.text as string).split('\n').filter((l) => l.includes('Mittagsmenü')))
    expect(lines.every((l) => l.length === 1 && !l[0]!.includes('Woche'))).toBe(true)
  })

  // Wrong behaviour caught: on the day the clock jumps from 02:00 to 03:00 (Sunday 29 March 2026 in Vienna) a reminder
  // set for 02:00 never went out, because no sweep ever saw the hour 2.
  it('a reminder for an hour the clock skips goes out one hour late, once', async () => {
    const s = await periodSetup({ now: Date.parse('2026-03-20T10:00:00Z'), repeats: { remind: { daysBefore: 1, at: '02:00' } } })
    // 01:30 in Vienna (CET), then 03:00 (CEST): the hour 02 never happens.
    expect(await s.t.mutation(internal.reminders.sweep, { now: Date.parse('2026-03-29T00:30:00Z') })).toEqual({ sent: 0 })
    expect(await s.t.mutation(internal.reminders.sweep, { now: Date.parse('2026-03-29T01:00:00Z') })).toEqual({ sent: 2 })
    expect(await s.t.mutation(internal.reminders.sweep, { now: Date.parse('2026-03-29T01:30:00Z') })).toEqual({ sent: 0 })
    expect(await s.t.mutation(internal.reminders.sweep, { now: Date.parse('2026-03-29T02:00:00Z') })).toEqual({ sent: 0 })
  })

  it('sends nothing with remind: false', async () => {
    const s = await periodSetup({ repeats: { remind: false } })
    expect(await s.t.mutation(internal.reminders.sweep, { now: SUNDAY_17 })).toEqual({ sent: 0 })
  })
})

describe('number 5: the platform reads current and next like a file site', () => {
  it('on every day of the table', async () => {
    // The clock starts on the first day of the table: moving it back after setup would end the sessions.
    const s = await periodSetup({ now: Date.parse('2026-11-20T10:00:00Z') })
    for (const e of bothHomes.entries) await s.create(e.weekOf, e.dish)
    const { periodEntries } = await import('@lupinum/ginko/internal')
    const seen: [string, string | null, string | null][] = []
    for (const [day] of bothHomes.days) {
      await s.advanceTo(at(day) + 1000)
      const bundle = JSON.parse(await (await s.t.fetch('/bundle/restaurant?format=4&locale=de')).text()) as { bricks: { weekly: { items: { data: { weekOf: string } }[] } } }
      const got = periodEntries(bothHomes.repeats, { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, day, bundle.bricks.weekly.items)
      const name = (item: { data: { weekOf: string } } | undefined) => bothHomes.entries.find((e) => e.weekOf === item?.data.weekOf)?.id ?? null
      seen.push([day, name(got.current), name(got.next)])
    }
    expect(seen).toEqual(bothHomes.days)
  })
})
