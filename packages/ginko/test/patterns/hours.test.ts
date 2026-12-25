// The "Heute" board and the hours table decide open or closed from one rule (`hoursOn`); a wrong order tells guests the
// house is open on a holiday. Slice 6: a closure and a season are dated changes of `closed` and `week`, read from the item
// of the bundle (`data`, `upcoming`, `holding`) through `valuesOn`.
import { readFileSync } from 'node:fs'
import { defineSite } from '@lupinum/ginko'
import { buildBundle, serializeSchema, type Change, type Holding, type Json, type Upcoming } from '@lupinum/ginko/internal'
import { describe, expect, it, vi } from 'vitest'
import { hours as hoursBrick } from '../../src/patterns/index.ts'
import {
  austrianHolidays, holidayOn, hoursOn, noticesOn, todayState, upcomingClosures, upcomingWeeks, weekOf,
  type DayHours, type Exception, type HoursContext, type HoursData, type HoursItem, type WeekHours,
} from '../../src/patterns/hours.ts'

/** Thursday. The item of each test is made for this day unless it says otherwise. */
const TODAY = '2026-10-08'

const full: DayHours = { closed: false, from1: '11:30', to1: '14:00', from2: '17:30', to2: '22:00' }
const weekWith = (overrides: WeekHours = {}): WeekHours =>
  Object.fromEntries((['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const).map((d) => [d, overrides[d] ?? (d === 'mo' ? { closed: true } : full)]))
const standard = weekWith({ su: { closed: false, from1: '11:30', to1: '15:00' } })
const winterWeek = weekWith({ su: { closed: true }, th: { closed: false, from1: '12:00', to1: '15:00' } })
const normalTimes = [{ from: '11:30', to: '14:00' }, { from: '17:30', to: '22:00' }]
const winterThursday = [{ from: '12:00', to: '15:00' }]

/** An item as a page gets it: today's values, the changes still ahead and those that hold today. */
const item = (data: Partial<HoursData> = {}, ahead: { upcoming?: Upcoming[]; holding?: Holding[] } = {}): HoursItem =>
  ({ data: { week: standard, closed: false, exceptions: [], ...data }, ...ahead })
const closure = (from: string, until: string, name?: string): Upcoming => ({ from, until, ...(name ? { name } : {}), data: { closed: true } })
const season = (from: string, until: string | undefined, week: WeekHours, extra: { name?: string; yearly?: true } = {}): Upcoming =>
  ({ from, ...(until ? { until } : {}), ...extra, data: { week } })
/** A closure that holds today: today's values hold it, `holding` names it with the normal value. */
const closedToday = (name?: string, from = TODAY, until = TODAY) => item({ closed: true }, { holding: [{ from, until, ...(name ? { name } : {}), data: { closed: true }, normal: { closed: false } }] })
const ctx = (hours: HoursItem, over: Partial<HoursContext> = {}): HoursContext => ({ hours, calendar: 'AT', ...over })

const early: Exception = { _id: 'e1', when: { from: '2026-12-24', to: '2026-12-24' }, reason: 'Heiligabend', from1: '11:00', to1: '14:00' }
const winter = season('2026-11-01', '2027-03-31', winterWeek, { name: 'Winterzeiten', yearly: true })

// Wrong behaviour caught: a restaurant that moves from the old package and changes only the import shows normal hours on
// Christmas Day, and nothing says why. Runs before the other tests: the warning comes once per process.
it('says once in the log that no calendar is given, when the owner has a rule for public holidays', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  hoursOn({ hours: item({ holidays: 'normal' }) }, TODAY)
  hoursOn({ hours: item(), calendar: 'none' }, TODAY)
  hoursOn({ hours: item(), country: 'FR' }, TODAY)
  expect(warn).not.toHaveBeenCalled()
  // `country` of a site that has none in ginko.config.ts is ''.
  todayState({ hours: item({ holidays: 'closed' }), country: '' }, TODAY)
  todayState({ hours: item() }, TODAY)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0]![0]).toContain("Pass `calendar: 'AT'` or `country`")
  warn.mockRestore()
})

describe('hoursOn: the order of one day', () => {
  it.each<[string, HoursItem, string, object]>([
    // 5. The week.
    ['the week on a Thursday', item(), TODAY, { closed: false, times: normalTimes, source: 'week' }],
    ['the weekly rest day', item(), '2026-10-05', { closed: true, source: 'week' }],
    // 2. A closure: a dated change of `closed`, its name is the reason.
    ['a closure for today only, with its name', closedToday('Krankheit'), TODAY, { closed: true, times: [], reason: 'Krankheit', source: 'closure' }],
    ['a closure for today only, without a name', closedToday(), TODAY, { closed: true, source: 'closure' }],
    // The read at 00:00 in the site's zone: the item of yesterday, read for the new day.
    ['the day after a today-only closure: open again', closedToday('Krankheit'), '2026-10-09', { closed: false, times: normalTimes, source: 'week' }],
    ['a closure whose last day is today: closed today', closedToday('Urlaub', '2026-10-06', TODAY), TODAY, { closed: true, reason: 'Urlaub', source: 'closure' }],
    ['a closure whose last day is today: open tomorrow', closedToday('Urlaub', '2026-10-06', TODAY), '2026-10-09', { closed: false, source: 'week' }],
    ['a closure that starts tomorrow: open today', item({}, { upcoming: [closure('2026-10-09', '2026-10-10', 'Betriebsurlaub')] }), TODAY, { closed: false, source: 'week' }],
    ['a closure that starts tomorrow: closed tomorrow', item({}, { upcoming: [closure('2026-10-09', '2026-10-10', 'Betriebsurlaub')] }), '2026-10-09', { closed: true, reason: 'Betriebsurlaub', source: 'closure' }],
    ['closed as the normal value: closed until switched back', item({ closed: true }), '2027-05-06', { closed: true, source: 'closure' }],
    // 1. A closure wins over everything of that day.
    ['a closure wins over other hours, a holiday and a season', item({ exceptions: [{ _id: 'e5', when: { from: '2026-10-26', to: '2026-10-26' }, reason: 'x', from1: '09:00', to1: '10:00' }] }, { upcoming: [closure('2026-10-26', '2026-10-26', 'Hochzeit'), season('2026-10-01', undefined, winterWeek)] }), '2026-10-26', { closed: true, reason: 'Hochzeit', source: 'closure' }],
    ['a closure over a public holiday', item({}, { upcoming: [closure('2026-12-24', '2026-12-26', 'Weihnachten')] }), '2026-12-25', { closed: true, reason: 'Weihnachten', source: 'closure' }],
    // 3. Other hours on single days (the list).
    ['other hours beat a holiday', item({ exceptions: [{ _id: 'e2', when: { from: '2026-12-25', to: '2026-12-25' }, reason: 'Weihnachten', from1: '12:00', to1: '15:00' }] }), '2026-12-25', { closed: false, times: winterThursday, source: 'exception', reason: 'Weihnachten', field: 'exceptions.e2.reason' }],
    ['other hours inside a season: closes early on 24.12.', item({ exceptions: [early] }, { upcoming: [winter] }), '2026-12-24', { closed: false, times: [{ from: '11:00', to: '14:00' }], source: 'exception', reason: 'Heiligabend' }],
    ['an item of the list without times does nothing', item({ exceptions: [{ _id: 'e4', when: { from: TODAY, to: TODAY }, reason: 'x' }] }), TODAY, { closed: false, times: normalTimes, source: 'week' }],
    // 4. A public holiday, by the setting.
    ['a holiday uses the Sunday row', item(), '2026-10-26', { closed: false, times: [{ from: '11:30', to: '15:00' }], source: 'holiday', holiday: { de: 'Nationalfeiertag', en: 'Austrian National Day' } }],
    ['a holiday inside a season uses the season\'s Sunday row', item({}, { upcoming: [winter] }), '2026-12-08', { closed: true, source: 'holiday', holiday: { en: 'Immaculate Conception' } }],
    ['holiday setting closed', item({ holidays: 'closed' }), '2026-10-26', { closed: true, source: 'holiday' }],
    ['holiday setting normal: the weekday\'s row', item({ holidays: 'normal' }), '2026-10-26', { closed: true, source: 'week' }],
    ['a holiday beats the season\'s weekday', item({}, { upcoming: [winter] }), '2027-01-06', { closed: true, source: 'holiday', holiday: { en: 'Epiphany' } }],
    // 5. A season: a dated change of `week`.
    ['a season gives the week', item({}, { upcoming: [winter] }), '2026-11-05', { closed: false, times: winterThursday, source: 'season' }],
    ['a season across 31 December, read in January', item({}, { upcoming: [winter] }), '2027-01-14', { closed: false, times: winterThursday, source: 'season' }],
    ['a yearly season in a later year', item({}, { upcoming: [winter] }), '2028-02-10', { closed: false, times: winterThursday, source: 'season' }],
    ['a yearly season is off in summer', item({}, { upcoming: [winter] }), '2027-07-08', { closed: false, times: normalTimes, source: 'week' }],
    ['a yearly season that holds today, read in its next year', item({ week: winterWeek }, { holding: [{ ...winter, from: '2026-10-01', until: '2027-03-31', data: { week: winterWeek }, normal: { week: standard } }] }), '2027-11-04', { closed: false, times: winterThursday, source: 'season' }],
    ['new hours for good from a day', item({}, { upcoming: [season('2026-11-02', undefined, weekWith({ th: { closed: false, from1: '10:00', to1: '12:00' } }))] }), '2031-03-06', { closed: false, times: [{ from: '10:00', to: '12:00' }], source: 'week' }],
    // Ruling A-1: new hours for good that have come are the normal week, not a season (a day inside a season reads 'season', rows above).
    ['the first day of a season the day after another ends (last day)', item({}, { upcoming: [season('2026-11-01', '2026-11-30', winterWeek), season('2026-12-01', '2027-01-31', weekWith({ th: { closed: true } }))] }), '2026-11-26', { closed: false, times: winterThursday, source: 'season' }],
    ['the first day of a season the day after another ends (first day)', item({}, { upcoming: [season('2026-11-01', '2026-11-30', winterWeek), season('2026-12-01', '2027-01-31', weekWith({ th: { closed: true } }))] }), '2026-12-03', { closed: true, source: 'season' }],
    ['two seasons overlap: the later start wins', item({}, { upcoming: [winter, season('2026-11-02', '2026-12-15', weekWith({ th: { closed: false, from1: '10:00', to1: '12:00' } }))] }), '2026-11-05', { closed: false, times: [{ from: '10:00', to: '12:00' }], source: 'season' }],
    // A yearly season of an earlier first year inside a newer one: its time starts later, so it wins on its days (not the
    // one with the later typed first day).
    ['an older yearly season inside a newer one: its time starts later and wins', item({}, { upcoming: [season('2027-05-01', '2027-09-30', weekWith({ th: { closed: true } })), season('2027-06-01', '2027-08-31', winterWeek, { yearly: true })] }), '2027-07-01', { closed: false, times: winterThursday, source: 'season' }],
  ])('%s', (_name, hours, day, expected) => {
    expect(hoursOn(ctx(hours), day)).toMatchObject(expected)
  })

  it('a holiday rule carries no reason, only the names in both languages', () => {
    expect(hoursOn(ctx(item()), '2026-10-26')).not.toHaveProperty('reason')
  })

  it('weekOf gives seven days from Monday with the season applied', () => {
    const days = weekOf(ctx(item({}, { upcoming: [winter] })), '2026-11-02')
    expect(days.map((d) => d.date)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'])
    expect(days[3]).toMatchObject({ weekday: 'th', source: 'season', times: winterThursday })
    expect(days[6]).toMatchObject({ weekday: 'su', closed: true })
  })

  // Round Q-1. Wrong behaviour caught: a day before the item's day reads that day's values, so after "Heute geschlossen"
  // on a Wednesday the lunch week shows Monday and Tuesday closed with the reason.
  it('the lunch week from Monday after a closure for Wednesday only: Monday and Tuesday keep their hours', () => {
    const wednesday = '2026-10-07'
    const hours = item({ week: weekWith({ mo: full }), closed: true }, { holding: [{ from: wednesday, until: wednesday, name: 'Krankheit', data: { closed: true }, normal: { closed: false } }] })
    const days = weekOf(ctx(hours), '2026-10-05').slice(0, 4)
    expect(days.map((d) => [d.date, d.closed, d.reason])).toEqual([
      ['2026-10-05', false, undefined], ['2026-10-06', false, undefined], [wednesday, true, 'Krankheit'], ['2026-10-08', false, undefined],
    ])
  })

  // Round Q-1. Wrong behaviour caught: closed today hides yesterday's span past midnight (yesterday read as closed too),
  // so the page says "closed" at 01:00 while the bar is still open.
  it('closed today, yesterday open past midnight: yesterday keeps its late span', () => {
    const late = weekWith({ we: { closed: false, from1: '18:00', to1: '02:00' } })
    const hours = item({ week: late, closed: true }, { holding: [{ from: TODAY, until: TODAY, data: { closed: true }, normal: { closed: false } }] })
    expect(hoursOn(ctx(hours), '2026-10-07')).toMatchObject({ closed: false, times: [{ from: '18:00', to: '02:00' }], source: 'week' })
  })
})

describe('todayState', () => {
  it.each<[string, HoursItem, string, object]>([
    ['a normal Thursday is open with both times', item(), TODAY, { kind: 'open', times: normalTimes }],
    ['Monday is the weekly rest day', item(), '2026-10-05', { kind: 'restDay' }],
    ['closed today, with the reason', closedToday('Hochzeit'), TODAY, { kind: 'closed', reason: 'Hochzeit' }],
    ['closed today, without a reason', closedToday(), TODAY, { kind: 'closed' }],
    ['the item of yesterday read today: yesterday\'s closure no longer counts', closedToday('Hochzeit', '2026-10-07', '2026-10-07'), TODAY, { kind: 'open', times: normalTimes }],
    ['a closure over New Year covers a Thursday inside it', item({}, { upcoming: [closure('2026-12-22', '2027-01-06', 'Betriebsurlaub')] }), '2026-12-31', { kind: 'closed', reason: 'Betriebsurlaub' }],
    ['other hours of the day, with the reason and its field', item({ exceptions: [early] }), '2026-12-24', { kind: 'open', times: [{ from: '11:00', to: '14:00' }], reason: 'Heiligabend', field: 'exceptions.e1.reason' }],
    ['a closed holiday reports its names', item({ holidays: 'closed' }), '2026-10-26', { kind: 'holiday', holiday: { de: 'Nationalfeiertag', en: 'Austrian National Day' } }],
    ['a season', item({}, { upcoming: [winter] }), '2026-11-05', { kind: 'open', times: winterThursday }],
    // Wrong behaviour caught: a closure's name shown in the main language on an English page loses its language tag.
    ['closed today, the name in the main language', item({ closed: true }, { holding: [{ from: TODAY, until: TODAY, name: 'Hochzeit', lang: { name: 'de-AT' }, data: { closed: true }, normal: { closed: false } }] }), TODAY, { kind: 'closed', reason: 'Hochzeit', lang: { reason: 'de-AT' } }],
  ])('%s', (_name, hours, day, expected) => {
    expect(todayState(ctx(hours), day)).toEqual(expected)
  })
})

// Wrong behaviour caught: under "Heute geschlossen" the board still said "Heute sind wir ausgebucht." (a notice that ends today).
describe('noticesOn', () => {
  const notices = (today: string) => [{ id: 'n-today', data: { until: today } }, { id: 'n-later', data: { until: '2026-10-20' } }, { id: 'n-open', data: {} }]
  it.each<[string, HoursItem, string, string[]]>([
    ['closed today: the notice that ends today goes', closedToday(), TODAY, ['n-later', 'n-open']],
    ['an open day keeps every notice', item(), TODAY, ['n-today', 'n-later', 'n-open']],
    ['a closure of several days over today counts the same', closedToday('Urlaub', '2026-10-07', '2026-10-09'), TODAY, ['n-later', 'n-open']],
    ['a closure on another day hides nothing today', item({}, { upcoming: [closure('2026-10-09', '2026-10-09')] }), TODAY, ['n-today', 'n-later', 'n-open']],
    ['a rest day hides nothing', item(), '2026-10-05', ['n-today', 'n-later', 'n-open']],
  ])('%s', (_name, hours, day, expected) => {
    expect(noticesOn(notices(day), ctx(hours, { calendar: 'none' }), day).map((n) => n.id)).toEqual(expected)
  })
})

describe('upcomingClosures', () => {
  const later = closure('2026-12-22', '2027-01-06', 'Betriebsurlaub')
  const tomorrow = closure('2026-10-09', '2026-10-09', 'Hochzeit')
  it.each<[string, HoursItem, string, number, object[]]>([
    ['a closure within the notice days, with its name and days', item({}, { upcoming: [tomorrow, later] }), TODAY, 14, [{ _id: 'closure-2026-10-09', when: { from: '2026-10-09', to: '2026-10-09' }, closed: true, reason: 'Hochzeit' }]],
    ['beyond the notice days it is not listed yet', item({}, { upcoming: [later] }), TODAY, 14, []],
    ['a closure that holds today is today\'s state, not listed', closedToday('Krankheit'), TODAY, 14, []],
    ['a closure without a name has no reason', item({}, { upcoming: [closure('2026-10-12', '2026-10-13')] }), TODAY, 14, [{ _id: 'closure-2026-10-12', when: { from: '2026-10-12', to: '2026-10-13' }, closed: true }]],
    ['a yearly closure names its next days', item({}, { upcoming: [{ ...closure('2026-12-24', '2026-12-26', 'Weihnachten'), yearly: true }] }), '2026-12-15', 14, [{ _id: 'closure-2026-12-24', when: { from: '2026-12-24', to: '2026-12-26' }, closed: true, reason: 'Weihnachten', yearly: true }]],
    ['a change of the week is not a closure', item({}, { upcoming: [winter] }), TODAY, 30, []],
    ['a name in the main language keeps its tag', item({}, { upcoming: [{ ...tomorrow, lang: { name: 'de-AT' } }] }), TODAY, 14, [{ _id: 'closure-2026-10-09', when: { from: '2026-10-09', to: '2026-10-09' }, closed: true, reason: 'Hochzeit', lang: { reason: 'de-AT' } }]],
  ])('%s', (_name, hours, day, days, expected) => {
    expect(upcomingClosures(ctx(hours, { calendar: 'none' }), day, days)).toEqual(expected)
  })

  // Wrong behaviour caught: the list of closures names a holiday on the weekly rest day (26 October 2026, a Monday),
  // which closes nothing a guest could have come on.
  it('adds holidays on which the house is closed, except on its rest day', () => {
    expect(upcomingClosures(ctx(item({ holidays: 'closed' }, { upcoming: [later] })), '2026-10-12', 20).map((e) => e._id)).toEqual(['holiday-2026-11-01'])
  })
  it('does not list holidays on which the house opens like on Sunday', () => {
    expect(upcomingClosures(ctx(item()), '2026-10-12', 20)).toEqual([])
  })
  // Wrong behaviour caught: the rest-day check reads the normal week instead of the season of that day (Immaculate
  // Conception, Tuesday 8 December 2026).
  it.each([
    ['the season closes that weekday: the holiday adds nothing', weekWith({ tu: { closed: true } }), standard, []],
    ['the season opens that weekday although the normal week closes it: the holiday is listed', standard, weekWith({ tu: { closed: true } }), ['holiday-2026-12-08']],
  ])('%s', (_name, seasonWeek, normalWeek, expected) => {
    const hours = item({ week: normalWeek, holidays: 'closed' }, { upcoming: [season('2026-11-01', '2027-03-31', seasonWeek, { yearly: true })] })
    expect(upcomingClosures(ctx(hours), '2026-12-01', 10).map((e) => e._id)).toEqual(expected)
  })
})

describe('upcomingWeeks', () => {
  // Wrong behaviour caught: the site heads a coming season with its start only, ends it at the start of a later season
  // (the paper: `ends` is the change's own last day), or lists a season that already holds.
  it.each<[string, HoursItem, string, number, object[]]>([
    ['a yearly season across New Year', item({}, { upcoming: [winter] }), '2026-10-15', 120, [{ starts: '2026-11-01', ends: '2027-03-31', name: 'Winterzeiten', yearly: true, week: winterWeek }]],
    ['new hours for good have no end', item({}, { upcoming: [season('2026-11-01', undefined, winterWeek)] }), '2026-10-15', 120, [{ starts: '2026-11-01', week: winterWeek }]],
    ['beyond the days it is not listed', item({}, { upcoming: [winter] }), TODAY, 14, []],
    ['a season that holds is not listed', item({ week: winterWeek }, { holding: [{ ...winter, until: '2027-03-31', data: { week: winterWeek }, normal: { week: standard } }] }), '2026-11-05', 120, []],
    ['two seasons in the order of their starts; the first keeps its own end', item({}, { upcoming: [season('2026-12-01', '2026-12-31', standard), season('2026-11-01', '2026-12-15', winterWeek)] }), TODAY, 120, [{ starts: '2026-11-01', ends: '2026-12-15', week: winterWeek }, { starts: '2026-12-01', ends: '2026-12-31', week: standard }]],
    ['a closure is not a week', item({}, { upcoming: [closure('2026-10-12', '2026-10-13')] }), TODAY, 120, []],
  ])('%s', (_name, hours, day, days, expected) => {
    expect(upcomingWeeks(hours, day, days)).toEqual(expected)
  })
})

describe('austrianHolidays', () => {
  it.each([
    [2026, ['2026-01-01', '2026-01-06', '2026-04-06', '2026-05-01', '2026-05-14', '2026-05-25', '2026-06-04', '2026-08-15', '2026-10-26', '2026-11-01', '2026-12-08', '2026-12-25', '2026-12-26']],
    [2027, ['2027-01-01', '2027-01-06', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17', '2027-05-27', '2027-08-15', '2027-10-26', '2027-11-01', '2027-12-08', '2027-12-25', '2027-12-26']],
  ])('%i', (year, dates) => {
    expect(austrianHolidays(year).map((h) => h.date)).toEqual(dates)
  })
  it('has German and English names', () => {
    expect(holidayOn('2026-04-06', 'AT')).toEqual({ date: '2026-04-06', de: 'Ostermontag', en: 'Easter Monday' })
  })
})

// Number 2 of the paper: the demo's hours did not change. The fixture was written before slice 6 from the old `hoursOn` on
// the demo's content (the hours with three exceptions and the yearly winter plan), one run per stretch of equal days,
// 2026 to 2028. Here the same content as dated changes (the paper's table): the winter plan is a yearly change of `week`,
// the two closing exceptions are changes of `closed` with their reasons as names, Heiligabend stays in the list. Read
// from 1 January 2026, so that no day of the table lies before the day of the bundle. Differences: 0.
describe('number 2: the demo\'s hours, 2026 to 2028', () => {
  const runs = JSON.parse(readFileSync(new URL('./fixtures/demo-hours-2026-2028.json', import.meta.url), 'utf8')) as { from: string; until: string; closed: boolean; times: string; reason?: string }[]
  const days = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const
  const row = (closed: boolean, ...times: string[]) => ({ closed, ...(times[0] ? { from1: times[0], to1: times[1] } : {}), ...(times[2] ? { from2: times[2], to2: times[3] } : {}) })
  const demoWeek = Object.fromEntries(days.map((d) => [d, d === 'mo' ? row(true) : d === 'sa' ? row(false, '11:30', '22:00') : d === 'su' ? row(false, '11:30', '15:00') : row(false, '11:30', '14:00', '17:30', '22:00')]))
  const winterDemo = Object.fromEntries(days.map((d) => [d, d === 'mo' || d === 'su' ? row(true) : d === 'sa' ? row(false, '11:30', '22:00') : row(false, '17:00', '21:30')]))
  const stored: Record<string, Json> = {
    week: demoWeek, closed: false, holidayNoticeDays: 14, holidays: 'sunday',
    exceptions: [{ _id: 'exHeilAb01', when: { from: '2026-12-24', to: '2026-12-24' }, reason: { de: 'Heiligabend' }, from1: '11:00', to1: '14:00' }],
  }
  const changes: Change[] = [
    { from: '2026-11-01', until: '2027-03-31', yearly: true, name: 'Winterzeiten', set: { week: winterDemo } },
    { from: '2026-10-26', until: '2026-10-26', name: 'Nationalfeiertag', set: { closed: true } },
    { from: '2026-12-27', until: '2027-01-06', name: 'Betriebsurlaub Winter', set: { closed: true } },
  ]

  it('the new hoursOn on the converted content gives the same table', () => {
    const site = defineSite({
      name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna', locales: ['de'], currency: 'EUR', country: 'AT',
      week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, bricks: { hours: hoursBrick({ for: 'restaurant' }) },
    })
    const today = '2026-01-01'
    const bundle = buildBundle({ schema: serializeSchema(site), requestedLocale: 'de', files: () => undefined, schemaRev: 1, contentRev: 1, generatedAt: `${today}T10:00:00Z`, today, entries: { hours: [{ id: 'hours', data: stored, changes }] } })
    const hours = bundle.bricks.hours as unknown as HoursItem
    const differences: string[] = []
    let checked = 0
    for (const run of runs) {
      for (let day = run.from; day <= run.until; day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
        const rule = hoursOn({ hours, calendar: 'AT' }, day)
        const got = { closed: rule.closed, times: rule.times.map((s) => `${s.from}-${s.to}`).join(','), ...(rule.reason ? { reason: rule.reason } : {}) }
        const want = { closed: run.closed, times: run.times, ...(run.reason ? { reason: run.reason } : {}) }
        if (JSON.stringify(got) !== JSON.stringify(want)) differences.push(`${day} ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`)
        checked++
      }
    }
    expect(checked).toBe(1096)
    expect(differences).toEqual([])
  })
})
