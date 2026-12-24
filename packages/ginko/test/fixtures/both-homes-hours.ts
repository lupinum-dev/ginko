// Number 1 of slice 6 (round Q-5): the opening hours in both homes. One `hours` single with a week, a closure for today
// only, a closure of some days, new hours for good and a yearly season across the turn of the year, read on `savedOn`.
// The file read (ginko-content) and the platform read (ginko-server) each build the bundle of that day; both must carry
// the same changes ahead (`ahead`) and give the same `valuesOn` answers (`days`).
import type { Change, Json } from '../../src/core/index.ts'

/** The day both homes build the bundle (a Friday); the platform saves the changes on it. */
export const savedOn = '2027-10-08'

/** A week open every day from `from` to 18:00: the Monday's first time names the week in the table. */
export const weekFrom = (from: string): Record<string, Json> =>
  Object.fromEntries(['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].map((d) => [d, { closed: false, from1: from, to1: '18:00' }]))

/** The stored values of the fields a change gives. */
export const stored: Record<string, Json> = { week: weekFrom('10:00'), closed: false }

export const changes: Change[] = [
  // "Heute geschlossen" with a reason.
  { from: savedOn, until: savedOn, name: 'Krankheit', set: { closed: true } },
  // "Urlaub oder Ruhetag eintragen".
  { from: '2027-10-20', until: '2027-10-22', name: 'Betriebsurlaub', set: { closed: true } },
  // "Neue Öffnungszeiten ab …": for good.
  { from: '2027-11-15', set: { week: weekFrom('11:00') } },
  // "Saisonzeiten eintragen", every year, over the turn of the year: it wins over the new hours on its days.
  { from: '2027-12-01', until: '2028-01-31', yearly: true, name: 'Winter', set: { week: weekFrom('12:00') } },
]

/** The changes of the bundle of `savedOn`: [list, from, until, name, yearly], holding first, then upcoming by day. */
export const ahead: [string, string, string | null, string | null, boolean][] = [
  ['holding', savedOn, savedOn, 'Krankheit', false],
  ['upcoming', '2027-10-20', '2027-10-22', 'Betriebsurlaub', false],
  ['upcoming', '2027-11-15', null, null, false],
  ['upcoming', '2027-12-01', '2028-01-31', 'Winter', true],
]

/** [day, closed, the closure's name or '', the Monday's first time] as `valuesOn` of the bundle of `savedOn` gives them. */
export const days: [string, boolean, string, string][] = [
  [savedOn, true, 'Krankheit', '10:00'],
  ['2027-10-09', false, '', '10:00'],
  ['2027-10-20', true, 'Betriebsurlaub', '10:00'],
  ['2027-10-22', true, 'Betriebsurlaub', '10:00'],
  ['2027-10-23', false, '', '10:00'],
  ['2027-11-14', false, '', '10:00'],
  ['2027-11-15', false, '', '11:00'],
  ['2027-12-01', false, '', '12:00'],
  ['2028-01-31', false, '', '12:00'],
  ['2028-02-01', false, '', '11:00'],
  ['2028-12-01', false, '', '12:00'],
  ['2029-01-31', false, '', '12:00'],
  ['2029-02-01', false, '', '11:00'],
]

/** What both homes compare: the changes of the item, and the `valuesOn` answers on the days of the table. */
export function answers(
  item: { upcoming?: readonly { from: string; until?: string; name?: string; yearly?: true }[]; holding?: readonly { from: string; until: string; name?: string; yearly?: true }[] },
  valuesOn: (day: string) => { data: { closed?: unknown; week?: unknown }; by: Record<string, { name?: string }> },
) {
  const row = (list: string) => (c: { from: string; until?: string; name?: string; yearly?: true }) =>
    [list, c.from, c.until ?? null, c.name ?? null, c.yearly === true] as [string, string, string | null, string | null, boolean]
  return {
    ahead: [...(item.holding ?? []).map(row('holding')), ...[...(item.upcoming ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1)).map(row('upcoming'))],
    days: days.map(([day]) => {
      const { data, by } = valuesOn(day)
      const monday = (data.week as Record<string, { from1?: string }> | undefined)?.mo?.from1 ?? ''
      return [day, data.closed === true, data.closed === true ? (by.closed?.name ?? '') : '', monday] as [string, boolean, string, string]
    }),
  }
}
