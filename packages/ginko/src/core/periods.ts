// One entry per period (`repeats`, checkpoint 3 slice 5): the one place a period is worked out. The server, the Studio,
// the page composable and `ginko check` all ask these functions; the weekend rule itself stays in `workWeekOf`.
import { addDays, lastWorkdayOf, startOfWeek, weekInfo, workWeekOf, type SiteWeek } from './time.ts'

/**
 * A collection that holds at most one entry per period. Every key is required: `every` the length of a period (only
 * `'week'`, from the site's `week.firstDay`); `start` the required date field that holds the first day of an entry's
 * period; `early: 'afterWorkdays'` makes the coming week the running one after the last workday of the site's week;
 * `copyLast` starts the form of a missing period from the newest earlier entry; `keep` how many past periods stay (older
 * entries go to the trash by the daily run); `remind` when the mail goes out if the coming period has no entry.
 */
export interface Repeats {
  every: 'week'
  start: string
  early: 'never' | 'afterWorkdays'
  copyLast: boolean
  keep: number | 'all'
  remind: { daysBefore: number; at: string } | false
}

/** The days of a period, both inclusive. */
export interface Period { start: string; end: string }

const weekFrom = (start: string): Period => ({ start, end: addDays(start, 6) })

/** The calendar week of the site that contains `day`. */
export function periodOf(week: SiteWeek, day: string): Period {
  return weekFrom(startOfWeek(day, weekInfo(week)))
}

/** Whether `day` is the first day of a period: the only start a write may give. */
export const isPeriodStart = (week: SiteWeek, day: string): boolean => periodOf(week, day).start === day

/**
 * The period that runs on `today`: its calendar week, or with `early: 'afterWorkdays'` the coming one once the last
 * workday of the week has passed (`workWeekOf`, the one weekend rule).
 */
export function runningPeriod(repeats: Pick<Repeats, 'early'>, week: SiteWeek, today: string): Period {
  return repeats.early === 'afterWorkdays' ? weekFrom(workWeekOf(today, weekInfo(week))) : periodOf(week, today)
}

/** The period after the running one. */
export function nextPeriod(repeats: Pick<Repeats, 'early'>, week: SiteWeek, today: string): Period {
  return weekFrom(addDays(runningPeriod(repeats, week, today).start, 7))
}

/**
 * The period an entry belongs to: the one that contains its start value, so an entry stays readable after a developer
 * changes `week.firstDay`. Undefined without a start.
 */
export function entryPeriod(repeats: Pick<Repeats, 'start'>, week: SiteWeek, data: Record<string, unknown>): Period | undefined {
  const start = data[repeats.start]
  return typeof start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start) ? periodOf(week, start) : undefined
}

/**
 * The last day an entry is shown: until the running period passes it (W-weekend; D113, the status says what visitors see
 * now). That is the last day of its period, or with `early: 'afterWorkdays'` the last workday of its week, after which
 * the coming week runs (`runningPeriod`). Undefined without a start.
 */
export function entryEnd(repeats: Pick<Repeats, 'start' | 'early'>, week: SiteWeek, data: Record<string, unknown>): string | undefined {
  const period = entryPeriod(repeats, week, data)
  if (!period) return undefined
  return repeats.early === 'afterWorkdays' ? lastWorkdayOf(period.start, weekInfo(week)) : period.end
}

/**
 * What a page reads on `today`: `current` the entry of the running period, `next` the one of the period after it, out of
 * `items` (a bundle's entries, all online). The composable of both homes uses this one function.
 */
export function periodEntries<T extends { data: Record<string, unknown> }>(repeats: Pick<Repeats, 'start' | 'early'>, week: SiteWeek, today: string, items: readonly T[]): { current: T | undefined; next: T | undefined } {
  const of = (period: Period) => items.find((item) => entryPeriod(repeats, week, item.data)?.start === period.start)
  return { current: of(runningPeriod(repeats, week, today)), next: of(nextPeriod(repeats, week, today)) }
}
