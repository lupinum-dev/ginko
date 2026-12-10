// Number 5 of slice 5 (one entry per period): three weekly lunch entries and, for days around two turns of the week,
// which entry a page reads as `current` and `next`. The file read (ginko-content), the platform read (ginko-server) and
// the core read are all tested against this one table. Monday-first site, Monday to Friday, `early: 'afterWorkdays'`.
import type { Repeats } from '../../src/core/index.ts'

export const repeats = { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: { daysBefore: 1, at: '17:00' } } as const satisfies Repeats

/** The entries, by id, with the first day of their week and their dish. All online. */
export const entries = [
  { id: 'w47', weekOf: '2026-11-16', dish: 'Knödel' },
  { id: 'w48', weekOf: '2026-11-23', dish: 'Gulasch' },
  { id: 'w50', weekOf: '2026-12-07', dish: 'Schnitzel' },
]

/** [day, id of `current`, id of `next`]; `null` where the period has no entry. */
export const days: [string, string | null, string | null][] = [
  ['2026-11-20', 'w47', 'w48'],
  ['2026-11-22', 'w48', null],
  ['2026-11-23', 'w48', null],
  ['2026-11-27', 'w48', null],
  ['2026-11-28', null, 'w50'],
  ['2026-11-30', null, 'w50'],
  ['2026-12-05', 'w50', null],
  ['2026-12-07', 'w50', null],
]
