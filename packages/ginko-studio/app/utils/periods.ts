// One entry per period (`repeats`, checkpoint 3 slice 5) in the Studio: which entry a period task works on, the entry a
// new period copies from, and the words for a period. The period itself comes from core (`runningPeriod`, `nextPeriod`),
// the same functions the server reads at the press, so the sheet and the server name the same week.
import type { Brick } from '@lupinum/ginko'
import { entryPeriod, nextPeriod, runningPeriod, type Period, type Repeats, type Schema } from '@lupinum/ginko/internal'
import type { Task } from './content'

export type PeriodTask = Extract<Task, { kind: 'period' }>

/** What these rules read of an entry: a live row of the Studio (`Entry`) has it, so does a test's row. */
export type PeriodRow = { data: unknown; state?: string; deleted?: unknown }

/** The `repeats` of a brick, or undefined for a single and a collection without it. */
export const repeatsOf = (brick: Brick | undefined): Repeats | undefined => (brick?.kind === 'collection' ? brick.repeats : undefined)

/** The period a period task works on today: the running one, or the one after it. */
export const periodOfTask = (schema: Schema, repeats: Repeats, task: PeriodTask, today: string): Period =>
  task.period === 'current' ? runningPeriod(repeats, schema.week, today) : nextPeriod(repeats, schema.week, today)

/** The first day of the period an entry falls in (by "contains", as the server counts). */
export const startOf = (schema: Schema, repeats: Repeats, entry: Pick<PeriodRow, 'data'>): string | undefined =>
  entryPeriod(repeats, schema.week, entry.data as Record<string, unknown>)?.start

/** The entry of `period` among the brick's live entries (drafts, planned and online; the trash is not in the list). */
export const entryIn = <E extends PeriodRow>(schema: Schema, repeats: Repeats, entries: readonly E[], period: Period): E | undefined =>
  entries.find((e) => !e.deleted && startOf(schema, repeats, e) === period.start)

/** The newest entry before `period` that a new period copies from (`copyLast`), drafts left out. */
export function earlierOf<E extends PeriodRow>(schema: Schema, repeats: Repeats, entries: readonly E[], period: Period): E | undefined {
  let best: { entry: E; start: string } | undefined
  for (const entry of entries) {
    const start = startOf(schema, repeats, entry)
    if (entry.deleted || entry.state === 'draft' || !start || start >= period.start) continue
    if (!best || start > best.start) best = { entry, start }
  }
  return best?.entry
}

/** A period "Neu" offers, and whether it is the running one or the one after it. */
export type FreePeriod = Period & { which: 'current' | 'next' }

/**
 * The periods "Neu" in the full editor offers (rule 2): the running and the coming one, each only while it has no
 * entry among `entries` (drafts, planned and online; the trash does not count). Empty when both have one.
 */
export function freePeriods(schema: Schema, repeats: Repeats, entries: readonly PeriodRow[], today: string): FreePeriod[] {
  const running = runningPeriod(repeats, schema.week, today)
  const next = nextPeriod(repeats, schema.week, today)
  const both: FreePeriod[] = [{ ...running, which: 'current' }, ...(next.start === running.start ? [] : [{ ...next, which: 'next' as const }])]
  return both.filter((p) => !entryIn(schema, repeats, entries, p))
}

/**
 * A period's first and last day for a sentence, never as an ISO day or a week number (decision 4): "30. Nov." and
 * "6. Dez."; within one month the first day drops its month ("23." bis "29. Nov."). In the language's own order: the day
 * keeps the mark that follows it where the day comes first (German "23."), else it stands alone (English "23").
 */
export function periodDays(period: Period, locale: string): { from: string; until: string } {
  const long = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const at = (day: string) => new Date(`${day}T12:00:00Z`)
  const dayOnly = (day: string) => {
    const parts = long.formatToParts(at(day))
    const i = parts.findIndex((p) => p.type === 'day')
    return i === 0 && parts[1]?.type === 'literal' ? `${parts[0]!.value}${parts[1].value.trim()}` : parts[i]!.value
  }
  const sameMonth = period.start.slice(0, 7) === period.end.slice(0, 7)
  return { from: sameMonth ? dayOnly(period.start) : long.format(at(period.start)), until: long.format(at(period.end)) }
}

/** A sentence whose value ends with a full stop ("bis 29. Nov.") gets no second one; an ellipsis stays. */
export const oneStop = (text: string) => text.replace(/(?<!\.)\.\.(?!\.)/g, '.')
