// The contract corpus (contracts/<site>/bundle.*.json) shows the sites as they were on CORPUS_DAY, its `generatedAt`.
// The fake platform moves every date in it by the days from then to today, and the specs that check a date move it the
// same way, so dated content stays where it was on that day: an event eight days ahead stays eight days ahead.
// The move is in days, not weeks, so weekdays are not kept: a Thursday of the corpus can fall on any weekday now.
import { addDays, todayIn } from '../packages/ginko/src/core/time.ts'

export const CORPUS_DAY = '2026-10-08'
const DAY_MS = 24 * 60 * 60 * 1000

/** The days from the corpus day to today in the sites' time zone. */
export const corpusShift = () => Math.round((Date.parse(todayIn('Europe/Vienna')) - Date.parse(CORPUS_DAY)) / DAY_MS)

/** A day of the corpus, moved to the same place relative to today. */
export const shiftedDay = (day) => addDays(day, corpusShift())

/** Every value that is a day or a time ("2026-10-16", "2026-10-16T19:00", "2026-10-08T06:00:00.000Z"), moved by `days`. */
export function shiftDates(value, days) {
  if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ? addDays(value.slice(0, 10), days) + value.slice(10) : value
  if (Array.isArray(value)) return value.map((inner) => shiftDates(inner, days))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shiftDates(inner, days)]))
}
