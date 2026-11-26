// Today's hours line for the Studio (SPEC templates 7.1). Wrong behaviour caught: the owner reads "open" on a day the
// website says "closed" (a closure, a holiday), the line uses the server's date instead of the site's, or it guesses
// when it cannot know (a holiday calendar in the site's code, no stored calendar on a holiday, broken data), and a holiday
// is told apart from the owner's own closure text.
import { describe, expect, it } from 'vitest'
import { hoursLine, type HoursLineContext } from '../../src/patterns/index.ts'

const days = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const
const week = Object.fromEntries(days.map((day) => [day, day === 'mo'
  ? { closed: true }
  : { closed: false, from1: '11:30', to1: '14:00', from2: '17:30', to2: '22:00' }]))
const winter = Object.fromEntries(Object.entries(week).map(([day, d]) => [day, d.closed ? d : { ...d, from1: '17:00', to1: '21:30', from2: undefined, to2: undefined }]))
const without = (gone: string) => Object.fromEntries(Object.entries(week).filter(([day]) => day !== gone))
const hours = (over: Record<string, unknown> = {}) => ({ week, exceptions: [], holidays: 'closed', ...over })
const at = (iso: string, over: Partial<HoursLineContext> = {}): HoursLineContext => ({ timeZone: 'Europe/Vienna', now: new Date(iso), ...over })
const both = [['11:30', '14:00'], ['17:30', '22:00']]

describe('hoursLine', () => {
  it.each([
    ['Tuesday morning', hours(), at('2026-10-13T08:00:00Z'), { state: 'open', ranges: both }],
    // 22:30 UTC on Monday is 00:30 on Tuesday in Vienna: the site's day counts.
    ['just after midnight in Vienna', hours(), at('2026-10-12T22:30:00Z'), { state: 'open', ranges: both }],
    ['Monday, the rest day', hours(), at('2026-10-12T21:30:00Z'), { state: 'closed' }],
    // Slice 6: a closure is a dated change of `closed`; today's values hold it.
    ['closed today', hours({ closed: true }), at('2026-10-13T08:00:00Z'), { state: 'closed' }],
    // Round Q-3. Wrong behaviour caught: the closure's reason (the name of its change, not in the values) is lost, or a
    // rest day takes a reason it does not have.
    ['closed today, with the name of the closure', hours({ closed: true }), at('2026-10-13T08:00:00Z', { reason: 'Wasserrohrbruch' }), { state: 'closed', reason: 'Wasserrohrbruch' }],
    ['the rest day takes no reason', hours(), at('2026-10-12T21:30:00Z', { reason: 'Wasserrohrbruch' }), { state: 'closed' }],
    ['other hours of the day', hours({ exceptions: [{ _id: 'x1', when: { from: '2026-10-13', to: '2026-10-13' }, reason: 'Feier', from1: '11:00', to1: '15:00' }] }), at('2026-10-13T08:00:00Z'), { state: 'open', ranges: [['11:00', '15:00']] }],
    // 1 Nov 2026 (a Sunday) is All Saints' Day in Austria.
    ['a public holiday, closed', hours(), at('2026-11-01T08:00:00Z', { holidays: 'AT' }), { state: 'closed', holiday: { de: 'Allerheiligen', en: 'All Saints’ Day' } }],
    ['the same day with no public holidays', hours(), at('2026-11-01T08:00:00Z', { holidays: 'none' }), { state: 'open', ranges: both }],
    // No stored calendar: a gastro site released before `country` still closes on Austrian holidays, a site of the hours pattern does not.
    ['the same day, no calendar stored', hours(), at('2026-11-01T08:00:00Z'), { state: 'unknown', calendar: true }],
    ['no row for that day, no calendar stored', hours({ week: without('su') }), at('2026-11-01T08:00:00Z'), { state: 'unknown' }],
    ['the same day, no calendar stored, open on holidays', hours({ holidays: 'normal' }), at('2026-11-01T08:00:00Z'), { state: 'open', ranges: both }],
    ['a closure on that day, no calendar stored', hours({ closed: true }), at('2026-11-01T08:00:00Z'), { state: 'closed' }],
    ['a calendar in code could decide', hours(), at('2026-11-01T08:00:00Z', { holidays: 'custom' }), { state: 'unknown', calendar: true }],
    ['a calendar in code, no row for today', hours({ week: without('tu') }), at('2026-10-13T08:00:00Z', { holidays: 'custom' }), { state: 'unknown' }],
    ['a closure decides before any calendar', hours({ closed: true }), at('2026-11-01T08:00:00Z', { holidays: 'custom' }), { state: 'closed' }],
    ['a season that holds today: today\'s values carry its week', hours({ week: winter }), at('2026-11-03T08:00:00Z'), { state: 'open', ranges: [['17:00', '21:30']] }],
    ['open without times', hours({ week: Object.fromEntries(days.map((day) => [day, { closed: false }])) }), at('2026-10-13T08:00:00Z'), { state: 'unknown' }],
    ['no row for today', hours({ week: without('tu') }), at('2026-10-13T08:00:00Z'), { state: 'unknown' }],
    ['not hours at all', null, at('2026-10-13T08:00:00Z'), { state: 'unknown' }],
    ['a week that is no object of days', { week: 'mo-fr' }, at('2026-10-13T08:00:00Z'), { state: 'unknown' }],
  ])('%s', (_, data, ctx, line) => {
    expect(hoursLine(data, ctx)).toEqual(line)
  })
})
