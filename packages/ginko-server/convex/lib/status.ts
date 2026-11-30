// The status lines of the Today page (UI.md 3, `status` on a brick): computed here with core `brickStatus` and rule 4
// of `repeats`, shown by the Studio (sites.today) and mailed when due (reminders.ts) in the same words.
// A single's line comes from a status rule of the patterns, by name (`statusRules`).
import type { Brick, Json } from '@lupinum/ginko'
import { brickStatus, dataOn, labelOf, putsOnline, runningPeriod, type Schema, type TodayLine } from '@lupinum/ginko/internal'
import { statusRules } from '@lupinum/ginko/patterns'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { datedByBrick, shownChanges } from './dated'
import { t } from './i18n'
import { periodStartOf, repeatsOf, requestPeriod } from './periods'

export interface BrickState {
  brick: string
  line: TodayLine | null
  /** The section needs doing: its status is due, or its running period has no entry (`repeats`). */
  due: boolean
}

/**
 * The state of each brick in `keys` on `today` (retired and unknown ones left out). `own`: a staff member's user id;
 * their drafts line counts only the drafts they created. `decider`: the user id of an owner or admin, who says yes to
 * the requests of others.
 */
export async function statesOf(ctx: Pick<QueryCtx, 'db'>, site: Doc<'sites'>, keys: readonly string[], today: string, own?: string, decider?: string): Promise<BrickState[]> {
  const schema = site.schema as Schema
  const cache = new Map<string, Doc<'entries'>[]>()
  const rowsOf = async (key: string) => {
    let rows = cache.get(key)
    if (!rows) {
      rows = await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site._id).eq('brick', key).eq('deletedAt', undefined)).collect()
      cache.set(key, rows)
    }
    return rows
  }
  const out: BrickState[] = []
  for (const key of keys) {
    const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key]! : undefined
    if (!brick || brick.retired) continue
    const rows = (await rowsOf(key)).filter((row) => own === undefined || row.state !== 'draft' || row.createdBy === own)
    // Rule 6 of slice 6: a line reads the values of today, the entry with the changes that hold today laid over it.
    const dated = await datedByBrick(ctx, site._id, key)
    const valuesOf = (row: Doc<'entries'>) => dataOn(row.data as Record<string, Json>, shownChanges(dated.get(row._id) ?? [], today), today)
    const status = brickStatus(brick, rows.map((row) => ({ data: valuesOf(row), ...(row.state ? { state: row.state } : {}), ...(row.publishAt !== undefined ? { publishAt: row.publishAt } : {}) })), { today, locales: schema.locales, schema }, statusRules)
    let missing = false
    // Rule 4 of `repeats`: due while the running period has no online entry; not for a person whose own request for that
    // period waits, and not for a person who decides while a request of someone else for it waits (slice 5, F1: Today's
    // review row says so already).
    const repeats = repeatsOf(brick)
    if (repeats) {
      const running = runningPeriod(repeats, schema.week, today).start
      const entered = rows.some((row) => row.state !== 'draft' && periodStartOf(schema, repeats, row) === running)
      // A request is for the running period through its period task, or as a request on that period's entry. Only one
      // that puts the week online on a yes stands for it (review R1): a request to remove the draft leaves the week missing.
      const forRunning = (p: Doc<'proposals'>) => putsOnline(p.op === 'create' ? 'add' : p.op) && (requestPeriod(p.args) === running || (!!p.entry && rows.some((row) => row._id === p.entry && periodStartOf(schema, repeats, row) === running)))
      const asked = own !== undefined && (await ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => q.eq('site', site._id).eq('author', own).eq('status', 'open')).take(100))
        .some((p) => p.brick === key && requestPeriod(p.args) === running)
      // As isOwnProposal: an agent's request through the person's key is still theirs to decide.
      const toDecide = decider !== undefined && (await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', site._id).eq('status', 'open').eq('brick', key)).take(100))
        .some((p) => (p.author !== decider || p.via === 'agent') && forRunning(p))
      missing = !entered && !asked && !toDecide
    }
    out.push({ brick: key, line: status.line, due: status.due || missing })
  }
  return out
}

/** A `YYYY-MM-DD` day as the Studio shows it (`formatDay`): day, month and year in the reader's language. */
const dayIn = (date: string, locale: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

/** The words of a status line in `locale`, as the Studio's Today page writes them (for the reminder mail). */
export function statusText(locale: string, schema: Schema, brick: Brick, line: TodayLine): string {
  const main = schema.locales[0]!
  const title = (value: string | null) => value ?? labelOf(brick.label, locale, main)
  switch (line.kind) {
    case 'next': return t(locale, 'status.next', { title: title(line.title), date: dayIn(line.date, locale) })
    case 'count': return line.ending > 0 ? t(locale, 'status.ending', { count: line.ending }) : t(locale, 'status.online', { count: line.online })
    case 'missing': return t(locale, 'status.missing', { count: line.count, field: labelOf(brick.fields[line.field]?.label ?? line.field, locale, main) })
    case 'age': return line.weeks > 0 ? t(locale, 'status.age', { title: title(line.title), weeks: line.weeks }) : t(locale, 'status.ageThisWeek', { title: title(line.title) })
    case 'drafts': return t(locale, 'status.drafts', { drafts: line.drafts, scheduled: line.scheduled })
    // One renderer per rule, keyed by its name (D6); a general line form comes with the Today redesign (checkpoint 4).
    case 'rule': {
      // Only the opening-hours rule has these words; another rule gets none until it has its own.
      if (line.rule !== 'opening-hours') return ''
      const today = line.today
      if ('ranges' in today) return t(locale, 'status.open', { ranges: new Intl.ListFormat(locale, { style: 'short', type: 'unit' }).format(today.ranges.map(([from, to]) => `${from}–${to}`)) })
      if ('unknown' in today) return t(locale, 'status.hoursUnknown')
      return today.reason ? t(locale, 'status.closedBecause', { reason: labelOf(today.reason, locale, main) }) : t(locale, 'status.closed')
    }
  }
}
