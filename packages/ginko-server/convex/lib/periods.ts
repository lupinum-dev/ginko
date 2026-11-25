// One entry per period (`repeats`, checkpoint 3 slice 5): what the server's doors share. The period itself comes from
// the core (`runningPeriod`, `nextPeriod`, `entryPeriod`), so the server, the Studio and a file site agree on it.
import { entryPeriod, nextPeriod, runningPeriod, todayIn, type Brick, type Period, type Repeats, type Schema, type Task } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import { fail } from './fail'

export type PeriodTask = Extract<Task, { kind: 'period' }>

/** The `repeats` of a brick, or undefined for a single and a collection without it. */
export const repeatsOf = (brick: Brick | undefined): Repeats | undefined => (brick?.kind === 'collection' ? brick.repeats : undefined)

/** The period task a `TaskRef` (`brick.id`) names, with its brick; anything else is not a period task. */
export function periodTaskOf(schema: Schema, ref: string): { brickKey: string; brick: Brick; repeats: Repeats; task: PeriodTask } {
  const [brickKey = '', taskId, ...rest] = ref.split('.')
  const brick = Object.hasOwn(schema.bricks, brickKey) ? schema.bricks[brickKey] : undefined
  const task = rest.length === 0 ? brick?.tasks?.find((t) => t.id === taskId) : undefined
  const repeats = repeatsOf(brick)
  if (!brick || !repeats || task?.kind !== 'period') fail('INVALID', 'errors.notAPeriodTask')
  return { brickKey, brick, repeats, task }
}

/** The period a period task works on now, read on the site's today: the running one or the one after it. */
export function periodOfTask(schema: Schema, repeats: Repeats, task: PeriodTask): Period {
  const today = todayIn(schema.timeZone)
  return task.period === 'current' ? runningPeriod(repeats, schema.week, today) : nextPeriod(repeats, schema.week, today)
}

/**
 * The days of a period as the params of a sentence a person reads ("vom 30. Nov. bis 6. Dez.", `{from, date, ::MMMd}`):
 * noon UTC of each day, as `errors.datedSameStart` passes its day, so the day reads the same in the German text of
 * `fail`, in the Studio and in the history, for every site zone from UTC-11 to UTC+11. `days` keeps the plain days
 * (`YYYY-MM-DD`) for an error's details, where the Studio words the period itself.
 */
export function periodParams(period: Period): { params: { from: number; until: number }; days: { period: { start: string; end: string } } } {
  const noon = (day: string) => Date.parse(`${day}T12:00:00Z`)
  return { params: { from: noon(period.start), until: noon(period.end) }, days: { period: { start: period.start, end: period.end } } }
}

/** The first day of the period an entry falls in (by "contains", so a later change of `week.firstDay` keeps it). */
export const periodStartOf = (schema: Schema, repeats: Repeats, entry: Pick<Doc<'entries'>, 'data'>): string | undefined =>
  entryPeriod(repeats, schema.week, entry.data as Record<string, unknown>)?.start

/** The first day of the period a request through a period task was made for (its stored `period`), else undefined. */
export function requestPeriod(args: unknown): string | undefined {
  const period = (args as { period?: unknown } | null)?.period
  return typeof period === 'string' ? period : undefined
}

/** The fields a period task writes: its `fields`, by default every field but the start. */
export const periodFields = (brick: Brick, repeats: Repeats, task: PeriodTask): readonly string[] =>
  task.fields ?? Object.keys(brick.fields).filter((key) => key !== repeats.start)
