// One entry per period (`repeats`, checkpoint 3 slice 5) in the Studio: which entry a period task works on, the entry a
// new period copies from, and the words for a period. The period itself comes from core (`runningPeriod`, `nextPeriod`),
// the same functions the server reads at the press, so the sheet and the server name the same week.
import { useI18n } from '#imports'
import { hasInjectionContext, inject, type Ref } from 'vue'
import type { Brick } from '@lupinum/ginko'
import { entryPeriod, nextPeriod, runningPeriod, todayIn, type Period, type Repeats, type Schema, type SiteWeek } from '@lupinum/ginko/internal'
import type { Task } from './content'
import { useStudioSite } from './labels'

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
 * A period's days for a sentence, never as an ISO day or a week number (decision 4): the language's own date range
 * ("23.–29. Nov.", "Nov 30 – Dec 6"). The texts never put it right before a full stop, as it may end with one. A week
 * that reaches into another year than `today` (the site's day) names the year (F9).
 */
export function periodDays(period: Pick<Period, 'start' | 'end'>, locale: string, today: string): string {
  const at = (day: string) => new Date(`${day}T12:00:00Z`)
  const year = [period.start, period.end].every((day) => day.slice(0, 4) === today.slice(0, 4)) ? {} : { year: 'numeric' } as const
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC', ...year }).formatRange(at(period.start), at(period.end))
}

/**
 * The name of an entry of a repeating collection as the sheet words its week ("Woche vom 7.–13. Dez."), the one form of
 * the Studio. It reads the site and the Studio's language from the screen it runs in (as `shownLabel` does); undefined
 * for another entry, without a start, or outside a screen, so the caller falls back to the core title.
 */
export function periodTitle(brick: Brick, data: Record<string, unknown>): string | undefined {
  const repeats = repeatsOf(brick)
  if (!repeats || !hasInjectionContext()) return undefined
  const week = inject<Ref<SiteWeek | undefined> | undefined>('ginko:week', undefined)?.value
  const period = week && entryPeriod(repeats, week, data)
  if (!period) return undefined
  const { t, locale } = useI18n()
  return t('period.week', { days: periodDays(period, locale.value, todayIn(useStudioSite().timeZone())) })
}
