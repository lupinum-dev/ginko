// One entry per period (`repeats`, checkpoint 3 slice 5): the one place a period is worked out (`core/periods.ts`), the
// schema checks of the key, the start of a period in `validate`, what a page gets (rule 5) and `current`/`next`.
// Each test names the rule, the number or the calendar day of the slice's paper it stands for.
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import {
  addDays, buildBundle, checkSchema, collection, defineSite, entryPeriod, f, isPeriodStart, nextPeriod, periodEntries, periodOf, runningPeriod,
  serializeSchema, shownOn, shownUntil, single, statusOf, validate, workWeekOf, weekInfo,
  type Repeats, type Schema, type SiteInput, type SiteWeek,
} from '../../src/core/index.ts'

const MON_FRI: SiteWeek = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }
const repeats = (over: Partial<Repeats> = {}): Repeats => ({ every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: { daysBefore: 1, at: '17:00' }, ...over })

/** Every day from `first` to `last`. */
const everyDay = (first: string, last: string) => {
  const out: string[] = []
  for (let day = first; day <= last; day = addDays(day, 1)) out.push(day)
  return out
}
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const
/** The weekday key of a day, by hand. */
const keyOf = (day: string) => DAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]!

describe('one function for a period (core/periods.ts)', () => {
  // Number 1. Six week settings, every day of 2026 to 2028, against the calendar read by hand: the period of a day is
  // the 7 days from the last first day of the week; the running one is it, or (early: afterWorkdays) the next one when
  // no workday of its week is left. Wrong behaviour caught: a day outside its period, a running period two weeks off,
  // or one that changes twice in a week (or not at all), for some setting or some turn of the year.
  it.each<[string, SiteWeek, Repeats['early']]>([
    ['Monday, Mon to Fri, after the workdays', MON_FRI, 'afterWorkdays'],
    ['Monday, Mon to Fri, never early', MON_FRI, 'never'],
    ['Sunday, Mon to Fri, after the workdays', { firstDay: 'su', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, 'afterWorkdays'],
    ['Monday, Tue to Sat, after the workdays', { firstDay: 'mo', workdays: ['tu', 'we', 'th', 'fr', 'sa'] }, 'afterWorkdays'],
    ['Monday, all seven days, after the workdays', { firstDay: 'mo', workdays: [...DAYS] }, 'afterWorkdays'],
    ['Sunday, all seven days, never early', { firstDay: 'su', workdays: [...DAYS] }, 'never'],
  ])('number 1: %s, every day of 2026 to 2028', (_, week, early) => {
    const r = repeats({ early })
    const order = [...DAYS.slice(DAYS.indexOf(week.firstDay)), ...DAYS.slice(0, DAYS.indexOf(week.firstDay))]
    const lastWorkday = Math.max(...week.workdays.map((d) => order.indexOf(d)))
    const wrong: string[] = []
    let changes: string[] = []
    let previous: string | undefined
    for (const day of everyDay('2026-01-01', '2028-12-31')) {
      const place = order.indexOf(keyOf(day))
      const start = addDays(day, -place)
      const calendar = { start, end: addDays(start, 6) }
      const running = early === 'afterWorkdays' && place > lastWorkday ? { start: addDays(start, 7), end: addDays(start, 13) } : calendar
      if (JSON.stringify(periodOf(week, day)) !== JSON.stringify(calendar)) wrong.push(`${day} periodOf`)
      if (JSON.stringify(runningPeriod(r, week, day)) !== JSON.stringify(running)) wrong.push(`${day} running`)
      if (JSON.stringify(nextPeriod(r, week, day)) !== JSON.stringify({ start: addDays(running.start, 7), end: addDays(running.end, 7) })) wrong.push(`${day} next`)
      if (previous !== undefined && running.start !== previous) changes.push(day)
      previous = running.start
    }
    expect(wrong.slice(0, 5)).toEqual([])
    // It changes on exactly one day per week: the days it changes lie 7 days apart.
    expect(changes.slice(1).filter((day, i) => addDays(changes[i]!, 7) !== day)).toEqual([])
    changes = []
  })

  // Keep: the weekend rule is written once (`workWeekOf`); the running period of `afterWorkdays` starts on its day.
  it('the running period with early: afterWorkdays starts on workWeekOf of the day', () => {
    const days = everyDay('2026-11-23', '2026-12-06')
    expect(days.filter((day) => runningPeriod(repeats(), MON_FRI, day).start !== workWeekOf(day, weekInfo(MON_FRI)))).toEqual([])
  })

  // The calendar days the paper names. Wrong behaviour caught: the weekend rule a day early or late, with `early` both
  // ways; a week across 31 December split in two; a seven-day week that jumps; a first day that is no workday.
  it.each<[string, SiteWeek, Repeats['early'], string, string]>([
    ['the last workday (Friday), after the workdays', MON_FRI, 'afterWorkdays', '2026-11-27', '2026-11-23'],
    ['the day after it (Saturday), after the workdays', MON_FRI, 'afterWorkdays', '2026-11-28', '2026-11-30'],
    ['the day after it (Saturday), never early', MON_FRI, 'never', '2026-11-28', '2026-11-23'],
    ['the first day of the week (Monday)', MON_FRI, 'afterWorkdays', '2026-11-30', '2026-11-30'],
    ['a week across 31 December, on 31 December', MON_FRI, 'afterWorkdays', '2026-12-31', '2026-12-28'],
    ['a week across 31 December, on 1 January', MON_FRI, 'afterWorkdays', '2027-01-01', '2026-12-28'],
    ['all seven days are workdays: Sunday stays in its week', { firstDay: 'mo', workdays: [...DAYS] }, 'afterWorkdays', '2026-11-29', '2026-11-23'],
    ['Tue to Sat, week from Monday: Sunday is the coming week', { firstDay: 'mo', workdays: ['tu', 'we', 'th', 'fr', 'sa'] }, 'afterWorkdays', '2026-11-29', '2026-11-30'],
    ['Tue to Sat, week from Monday: Monday (no workday) is its own week', { firstDay: 'mo', workdays: ['tu', 'we', 'th', 'fr', 'sa'] }, 'afterWorkdays', '2026-11-30', '2026-11-30'],
  ])('the running period on %s', (_, week, early, day, start) => {
    expect(runningPeriod(repeats({ early }), week, day)).toEqual({ start, end: addDays(start, 6) })
  })

  // "Contains": an entry belongs to the period that contains its start, so entries stay readable after a developer
  // changes `week.firstDay`. Wrong behaviour caught: an entry whose start is no longer a first day has no period.
  it.each<[string, SiteWeek, string, { start: string; end: string } | undefined]>([
    ['a Monday on a Monday-first site', MON_FRI, '2026-11-23', { start: '2026-11-23', end: '2026-11-29' }],
    ['the same Monday after the week moved to Sunday', { firstDay: 'su', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, '2026-11-23', { start: '2026-11-22', end: '2026-11-28' }],
    ['an entry without a start', MON_FRI, '', undefined],
  ])('entryPeriod: %s', (_, week, start, expected) => {
    expect(entryPeriod(repeats(), week, start ? { weekOf: start } : {})).toEqual(expected)
  })

  it.each([['2026-11-23', true], ['2026-11-25', false], ['2026-11-22', false]] as const)('isPeriodStart %s on a Monday-first site: %s', (day, expected) => {
    expect(isPeriodStart(MON_FRI, day)).toBe(expected)
  })
})

// A small restaurant: `lunch` repeats every week.
const lunchFields = { weekOf: f.date('Woche ab'), dish: f.text('Gericht', { max: 120 }), note: f.text('Hinweis', { max: 200, optional: true }) }
function site(over: Record<string, unknown> = {}, extra: SiteInput['bricks'] = {}): SiteInput {
  return defineSite({
    site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna',
    locales: ['de'], currency: 'EUR', week: MON_FRI, pages: { home: '/' },
    bricks: {
      lunch: collection({
        label: 'Mittagsmenü', fields: lunchFields, listing: { title: 'weekOf' }, order: { field: 'weekOf', dir: 'desc' },
        repeats: repeats(),
        tasks: [{ id: 'thisWeek', label: 'Mittagsmenü dieser Woche', period: 'current' }, { id: 'nextWeek', label: 'Nächste Woche eintragen', period: 'next' }],
        ...over,
      } as unknown as Parameters<typeof collection>[0]),
      ...extra,
    },
  })
}
const problemsOf = (input: SiteInput) => checkSchema(serializeSchema(input), statusRules)
const schemaOf = (input: SiteInput = site()): Schema => serializeSchema(input)

describe('the schema key repeats', () => {
  it('a collection with repeats and two period tasks passes; the tasks are stored with kind period', () => {
    expect(problemsOf(site())).toEqual([])
    expect(schemaOf().bricks.lunch!.tasks).toEqual([
      { id: 'thisWeek', label: 'Mittagsmenü dieser Woche', kind: 'period', period: 'current' },
      { id: 'nextWeek', label: 'Nächste Woche eintragen', kind: 'period', period: 'next' },
    ])
  })

  // Decision 1, rule 5 and "every key is required". Wrong behaviour caught: a month or a year is taken though nothing
  // reads it; a missing key falls back to a guess; `showUntil`, `max` or `tree` would decide an end beside the period.
  it.each<[string, Record<string, unknown>, string]>([
    ['every: month', { repeats: repeats({ every: 'month' as 'week' }) }, 'lunch.repeats.every: only “week” is built; “month” is not built yet.'],
    ['every: year', { repeats: repeats({ every: 'year' as 'week' }) }, 'lunch.repeats.every: only “week” is built; “year” is not built yet.'],
    ['a key left out', { repeats: { every: 'week', start: 'weekOf', early: 'never', copyLast: true, remind: false } }, 'lunch.repeats: every, start, early, copyLast, keep and remind are all required; “keep” is missing.'],
    ['a start that is no date field', { repeats: repeats({ start: 'dish' }) }, 'lunch.repeats.start: “dish” must name a required date field of this brick.'],
    ['a start that is optional', { fields: { ...lunchFields, weekOf: f.date('Woche ab', { optional: true }) } }, 'lunch.repeats.start: “weekOf” must name a required date field of this brick.'],
    ['another early', { repeats: repeats({ early: 'friday' as 'never' }) }, 'lunch.repeats.early must be “never” or “afterWorkdays”.'],
    ['copyLast not a switch', { repeats: repeats({ copyLast: 'yes' as unknown as boolean }) }, 'lunch.repeats.copyLast must be true or false.'],
    ['keep 0', { repeats: repeats({ keep: 0 }) }, 'lunch.repeats.keep must be a whole number from 1, or “all”.'],
    ['remind 7 days before', { repeats: repeats({ remind: { daysBefore: 7, at: '17:00' } }) }, 'lunch.repeats.remind must be false or { daysBefore: 1 to 6, at: “HH:00” }.'],
    ['remind at half past', { repeats: repeats({ remind: { daysBefore: 1, at: '17:30' } }) }, 'lunch.repeats.remind must be false or { daysBefore: 1 to 6, at: “HH:00” }.'],
    ['showUntil beside it', { showUntil: { field: 'weekOf', plusDays: 6 } }, 'lunch: a brick with repeats has no showUntil: an entry ends when its week is over.'],
    ['max beside it', { max: 3 }, 'lunch: a brick with repeats has no max: it holds one entry per week, and keep says how many stay.'],
    ['a period task with another period', { tasks: [{ id: 'lastWeek', label: 'Letzte Woche', period: 'last' }] }, 'lunch.lastWeek.period must be “current” or “next”.'],
    ['a period task that asks the start', { tasks: [{ id: 'thisWeek', label: 'Diese Woche', period: 'current', fields: ['weekOf', 'dish'] }] }, 'lunch.thisWeek.fields: “weekOf” is the start of the period; a period task never asks it.'],
  ])('refuses %s', (_, over, problem) => {
    expect(problemsOf(site(over))).toContain(problem)
  })

  it('refuses repeats on a single and a period task on a brick without repeats', () => {
    const plain = site({}, {
      today: single({ label: 'Heute', fields: { weekOf: f.date('Woche ab') }, repeats: repeats() } as Parameters<typeof single>[0]),
      events: collection({ label: 'Termine', fields: { name: f.text('Name', { max: 80 }) }, listing: { title: 'name' }, max: 20, order: 'manual', tasks: [{ id: 'thisWeek', label: 'Diese Woche', period: 'current' }] } as Parameters<typeof collection>[0]),
    })
    expect(problemsOf(plain)).toEqual(expect.arrayContaining(['today: repeats is only for collections.', 'events.thisWeek: a task with period needs repeats on its brick.']))
  })
})

describe('a write gives the first day of a period (validate)', () => {
  // Wrong behaviour caught: a week saved as a Wednesday is stored, and two entries could then fall into one period.
  it.each([['a Monday', '2026-11-23', []], ['a Wednesday', '2026-11-25', [['weekOf', 'NOT_PERIOD_START']]]] as const)('%s', async (_, weekOf, expected) => {
    const result = await validate(schemaOf(), 'lunch', { weekOf, dish: { de: 'Gulasch' } }, { mode: 'create' })
    expect(result.errors.map((e) => [e.path, e.code])).toEqual(expected)
  })
})

describe('what a page gets (rule 5, number 5)', () => {
  const entries = [
    { id: 'w47', data: { weekOf: '2026-11-16', dish: 'Knödel' } },
    { id: 'w48', data: { weekOf: '2026-11-23', dish: 'Gulasch' } },
    { id: 'w49', data: { weekOf: '2026-11-30', dish: 'Schnitzel' } },
  ]
  const bundleOn = (today: string) => buildBundle({ schema: schemaOf(), requestedLocale: 'de', files: () => undefined, schemaRev: 1, contentRev: 1, generatedAt: `${today}T10:00:00Z`, today, entries: { lunch: entries } })
  const ids = (today: string) => { const b = bundleOn(today).bricks.lunch!; return b.kind === 'collection' ? b.items.map((i) => i.id) : [] }

  // Rule 5. Wrong behaviour caught: last week's menu is still in what a page gets, or a week ends a day early.
  it.each([
    ['Wednesday of week 48', '2026-11-25', ['w49', 'w48']],
    ['Friday of week 48 (its last workday)', '2026-11-27', ['w49', 'w48']],
    // W-weekend: after the last workday the website shows the coming week, so the week that is over leaves.
    ['Saturday of week 48 (after its last workday)', '2026-11-28', ['w49']],
    ['Monday of week 49', '2026-11-30', ['w49']],
  ])('on %s the bundle carries the entries whose period is not over', (_, today, expected) => {
    expect(ids(today)).toEqual(expected)
  })

  // The one function behind `current` and `next` (the composable and both homes read it). Wrong behaviour caught: the
  // weekend rule is not applied (Saturday shows the week that is over as this week), or `next` is the running week.
  it.each([
    ['Wednesday', '2026-11-25', 'w48', 'w49'],
    ['Friday, the last workday', '2026-11-27', 'w48', 'w49'],
    ['Saturday, after the last workday', '2026-11-28', 'w49', undefined],
    ['Monday of week 49', '2026-11-30', 'w49', undefined],
  ])('periodEntries on %s: current and next', (_, today, current, next) => {
    const b = bundleOn(today).bricks.lunch!
    const items = b.kind === 'collection' ? b.items : []
    const got = periodEntries(repeats(), MON_FRI, today, items)
    expect([got.current?.id, got.next?.id]).toEqual([current, next])
  })
})

// W-weekend (D113: the status says what visitors see now). An entry of a `repeats` brick is shown until the running
// period passes it: with `early: 'never'` the last day of its period, with `early: 'afterWorkdays'` the last workday of
// its week. Wrong behaviour caught: on Saturday the website shows the coming week while the Studio calls the week that
// is over "Online", or the end moves for a brick without `early`, or for a week that does not start on Monday.
describe('the end of a week entry follows the running period (W-weekend)', () => {
  const brickOf = (early: Repeats['early'], week: SiteWeek) => serializeSchema({ ...site({ repeats: repeats({ early }) }), week }).bricks.lunch!
  const SU_TH: SiteWeek = { firstDay: 'su', workdays: ['su', 'mo', 'tu', 'we', 'th'] }
  const TU_SA: SiteWeek = { firstDay: 'mo', workdays: ['tu', 'we', 'th', 'fr', 'sa'] }
  const cell = (early: Repeats['early'], week: SiteWeek, a: string, b: string, today: string) => {
    const brick = brickOf(early, week)
    const A = { id: 'A', data: { weekOf: a } }
    const B = { id: 'B', data: { weekOf: b } }
    const r = repeats({ early })
    return [shownOn(brick, A.data, today, week), statusOf(brick, { data: A.data, state: 'live' }, today, week).now, periodEntries(r, week, today, [A, B]).current?.id]
  }

  it.each<[string, Repeats['early'], SiteWeek, string, string, string, [boolean, string, string]]>([
    ['Mon 23', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-23', [true, 'online', 'A']],
    ['Tue 24', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-24', [true, 'online', 'A']],
    ['Wed 25', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-25', [true, 'online', 'A']],
    ['Thu 26', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-26', [true, 'online', 'A']],
    ['Fri 27', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-27', [true, 'online', 'A']],
    ['Sat 28', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-28', [false, 'ended', 'B']],
    ['Sun 29', 'afterWorkdays', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-29', [false, 'ended', 'B']],
    ['Mon 23', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-23', [true, 'online', 'A']],
    ['Tue 24', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-24', [true, 'online', 'A']],
    ['Wed 25', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-25', [true, 'online', 'A']],
    ['Thu 26', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-26', [true, 'online', 'A']],
    ['Fri 27', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-27', [true, 'online', 'A']],
    ['Sat 28', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-28', [true, 'online', 'A']],
    ['Sun 29', 'never', MON_FRI, '2026-11-23', '2026-11-30', '2026-11-29', [true, 'online', 'A']],
    ['Sat 28, workdays tu–sa', 'afterWorkdays', TU_SA, '2026-11-23', '2026-11-30', '2026-11-28', [true, 'online', 'A']],
    ['Sun 29, workdays tu–sa', 'afterWorkdays', TU_SA, '2026-11-23', '2026-11-30', '2026-11-29', [false, 'ended', 'B']],
    ['Thu 26, week from Sunday, workdays su–th', 'afterWorkdays', SU_TH, '2026-11-22', '2026-11-29', '2026-11-26', [true, 'online', 'A']],
    ['Fri 27, week from Sunday, workdays su–th', 'afterWorkdays', SU_TH, '2026-11-22', '2026-11-29', '2026-11-27', [false, 'ended', 'B']],
    ['Sat 28, week from Sunday, workdays su–th', 'afterWorkdays', SU_TH, '2026-11-22', '2026-11-29', '2026-11-28', [false, 'ended', 'B']],
  ])('%s (early: %s): shown, status and current', (_, early, week, a, b, today, expected) => {
    expect(cell(early, week, a, b, today)).toEqual(expected)
  })

  // The day it ends: what a published bundle and a cached page compare `today` with (no boundary is scheduled).
  it('ends on Friday with afterWorkdays and on Sunday without', () => {
    expect([shownUntil(brickOf('afterWorkdays', MON_FRI), { weekOf: '2026-11-23' }, MON_FRI), shownUntil(brickOf('never', MON_FRI), { weekOf: '2026-11-23' }, MON_FRI)]).toEqual(['2026-11-27', '2026-11-29'])
  })

  // The start side stays: next week's published entry reads online (with its end) before it runs. Pinned as it reads.
  it.each([['Wednesday', '2026-11-25'], ['Saturday', '2026-11-28']])("next week's published entry on %s", (_, today) => {
    expect(statusOf(brickOf('afterWorkdays', MON_FRI), { data: { weekOf: '2026-11-30' }, state: 'live' }, today, MON_FRI)).toEqual({ now: 'online', waiting: [{ kind: 'ends', on: '2026-12-04' }] })
  })
})
