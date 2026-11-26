import { hoursLine, hoursOn, type HoursItem } from '@lupinum/ginko/patterns'
import { describe, expect, it } from 'vitest'
import { hoursNow, withReason } from '../../templates/_features/hours/app/utils/hours.ts'

const open = (ranges: [string, string][]) => ({ state: 'open', ranges }) as unknown as Parameters<typeof hoursNow>[0]
const closed = { state: 'closed' } as unknown as Parameters<typeof hoursNow>[0]

// The "open now" line of the hours feature (templates/_features/hours), which bars and local businesses reuse.
describe('hoursNow', () => {
  // Wrong behaviour caught: after midnight, the rest of yesterday's span (Sat 18:00–02:00) was not seen, so at 01:00
  // on Sunday the line said "Closed today" or "Opens today at …" while the place was open.
  it.each([
    ['01:00 after a span past midnight, today closed', '01:00', closed, [{ from: '18:00', to: '02:00' }], { kind: 'open', until: '02:00' }],
    ['01:00 after a span past midnight, today opening later', '01:00', open([['18:00', '02:00']]), [{ from: '18:00', to: '02:00' }], { kind: 'open', until: '02:00' }],
    ['03:00, yesterday’s span is over', '03:00', open([['18:00', '02:00']]), [{ from: '18:00', to: '02:00' }], { kind: 'later', at: '18:00', again: false }],
    ['01:00 after a span that ended before midnight', '01:00', closed, [{ from: '11:30', to: '22:00' }], { kind: 'closed', reason: undefined, holiday: undefined }],
  ])('%s', (_, clock, line, yesterday, expected) => {
    expect(hoursNow(line, clock, 'en', yesterday)).toEqual(expected)
  })
})

// Wrong behaviour caught: on a day the owner pressed "Heute geschlossen" with a reason, the line said "Closed today"
// without it: the hours line reads today's values only, and the reason is the name of the change that holds.
describe('withReason', () => {
  const week = { mo: { closed: false, from1: '11:30', to1: '22:00' } }
  const at = { timeZone: 'Europe/Vienna', now: new Date('2026-10-05T10:00:00Z'), holidays: 'none' as const }
  const line = (item: HoursItem) => withReason(hoursLine(item.data, at), hoursOn({ hours: item, today: '2026-10-05', calendar: 'none' }, '2026-10-05'))
  it.each([
    ['a closure today names its reason', { data: { week, exceptions: [], closed: true }, holding: [{ from: '2026-10-05', until: '2026-10-05', name: 'Wasserrohrbruch', data: { closed: true }, normal: { closed: null } }] }, { kind: 'closed', reason: 'Wasserrohrbruch', holiday: undefined }],
    ['a closure today without a name has no reason', { data: { week, exceptions: [], closed: true }, holding: [{ from: '2026-10-05', until: '2026-10-05', data: { closed: true }, normal: { closed: null } }] }, { kind: 'closed', reason: undefined, holiday: undefined }],
    ['an open day stays open', { data: { week, exceptions: [] } }, { kind: 'later', at: '11:30', again: false }],
  ] as const)('%s', (_, item, expected) => {
    expect(hoursNow(line(item as unknown as HoursItem), '10:00', 'en')).toEqual(expected)
  })
})
