// "Geplant für einen Tag" (slice 4, B1): everything the website will do by itself, soonest first, for every member of the
// site. One row per thing that happens on a day: an entry goes online at its plan, a dated change starts, an exception
// ends, an entry with an end leaves the website. Each source is capped; a reactive query has no clock, so the rows are
// as of "today" at the last write and the Studio hides a row whose day has passed.
import { addDays, dayStartIn, occurrence, shownUntil, taskShape, todayIn, type Schema } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { authorizeWriter, type Actor } from './access'
import { changeOf, datedByBrick, datedRefusal, isHolding, type Dated } from './dated'
import { entryLabel } from './list'
import { labeler, type Who } from './names'
import { needsProposal } from './policy'
import { stateOf } from './entries/checks'

/** Rows per source; when a source has more, the Studio says that only the next ones are shown (ruling 9). */
export const PLANNED_CAP = 100

export interface PlannedRow {
  /** Stable for the list: the source, its id and the kind. */
  key: string
  /** `online`: a planned publish; `starts`/`ends`: a dated change (an exception's two ends); `leaves`: the entry's end. */
  kind: 'online' | 'starts' | 'ends' | 'leaves'
  /** The day it happens, in the site's zone; for `ends` and `leaves` the last day (it happens after that day). */
  day: string
  /** A clock time (ms), for a planned publish that is not at the start of its day; absent: all day. */
  at?: number
  entry: Id<'entries'>
  brick: string
  title: string
  /** The root fields a dated change sets. */
  fields?: string[]
  name?: string
  yearly?: true
  /** Who planned it; absent when nobody is known (an import, the seed). */
  by?: Who
  change?: Id<'datedChanges'>
  /** A planned publish: the entry's `lifeRev`, which moving or cancelling the plan sends. */
  lifeRev?: number
  /** The steps this person may take on the row, with the task to send: only where the server would let them now. */
  move?: { task?: string }
  cancel?: { task?: string }
  /** Whether this person may open the entry: an owner or admin, or someone who holds a task of its area, the entry page's own check (F4). */
  open: boolean
}

/** A row as the sources build it; `open` is added once per area at the end. */
type Row = Omit<PlannedRow, 'open'>

/** An end or a leave is "after this day": within a day it comes after what starts (ruling of 29 Nov). */
const last = (row: Row) => (row.kind === 'ends' || row.kind === 'leaves' ? 1 : 0)
const byDay = (a: Row, b: Row) => (a.day < b.day ? -1 : a.day > b.day ? 1 : last(a) - last(b) || (a.at ?? 0) - (b.at ?? 0))

/** The first `PLANNED_CAP` rows of a source by day, and whether it had more. */
function capped(rows: Row[]): { rows: Row[]; more: boolean } {
  const sorted = rows.toSorted(byDay)
  return { rows: sorted.slice(0, PLANNED_CAP), more: sorted.length > PLANNED_CAP }
}

/**
 * The step a person may take on a planned publish, moving it (a new time) or cancelling it, with the task to send. As
 * `publishAs` and `unpublishAs` decide: a writing task of the brick for staff, and only a direct step: a request to move
 * or cancel a plan is not offered (no job asks for it).
 */
async function planStep(ctx: QueryCtx, actor: Actor, schema: Schema, entry: Doc<'entries'>, op: 'publish' | 'unpublish'): Promise<{ task?: string } | undefined> {
  const def = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  const tasks = actor.role === 'staff' ? (def?.tasks ?? []).filter((t) => t.kind === 'create' || t.kind === 'edit').map((t) => `${entry.brick}.${t.id}`) : [undefined]
  for (const task of tasks) {
    try {
      authorizeWriter(actor, schema, { task, brick: entry.brick })
    } catch {
      continue
    }
    if (await needsProposal(ctx, actor, op, task, entry.brick, entry)) continue
    return task === undefined ? {} : { task }
  }
  return undefined
}

/** The step a person may take on a dated change, with the task to send (`datedRefusal`, as the editor's list). */
async function datedStep(ctx: QueryCtx, actor: Actor, schema: Schema, entry: Doc<'entries'>, row: Dated, step: 'cancel' | 'move'): Promise<{ task?: string } | undefined> {
  const def = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  const tasks = actor.role === 'staff' ? (def?.tasks ?? []).filter((t) => taskShape(t).dated).map((t) => `${entry.brick}.${t.id}`) : [undefined]
  for (const task of tasks) {
    const days = { from: row.from, until: row.until, ...(row.yearly ? { yearly: row.yearly } : {}) }
    if (await datedRefusal(ctx, actor, schema, task, entry, row, step === 'cancel' ? 'cancel' : { move: days })) continue
    return task === undefined ? {} : { task }
  }
  return undefined
}

/** What the page shows (round T7): what the person planned, one area, one entry. */
export interface PlannedFilter {
  mine?: boolean
  brick?: string
  entry?: string
}

export async function plannedRows(ctx: QueryCtx, actor: Actor, only: PlannedFilter = {}): Promise<{ rows: PlannedRow[]; cap: number; capped: boolean }> {
  const schema = actor.site.schema as Schema
  const today = todayIn(schema.timeZone)
  const names = await labeler(ctx, actor)
  const who = async (user: string | undefined) => (user ? { by: await names.who(user) } : {})
  const titleOf = (entry: Doc<'entries'>) => entryLabel(schema, entry.brick, entry.data as Record<string, never>)
  const one = only.entry === undefined ? undefined : ctx.db.normalizeId('entries', only.entry)
  if (only.entry !== undefined && !one) return { rows: [], cap: PLANNED_CAP, capped: false }
  /** Whether an entry and the person who planned it pass the filters; `by` is absent for what nobody planned (an end). */
  const passes = (entry: Doc<'entries'>, by: string | undefined) =>
    (one === undefined || entry._id === one) && (only.brick === undefined || entry.brick === only.brick) && (!only.mine || by === actor.user.id)

  // 1. Planned publishing: one index range, soonest first, the filters before the cap.
  const scheduled: Doc<'entries'>[] = []
  if (one) {
    const entry = await ctx.db.get(one)
    if (entry && entry.site === actor.site._id && entry.publishAt !== undefined) scheduled.push(entry)
  } else {
    for await (const entry of ctx.db.query('entries').withIndex('by_site_publishAt', (q) => q.eq('site', actor.site._id).gte('publishAt', 0))) {
      if (!entry.deletedAt && passes(entry, entry.publishBy) && scheduled.push(entry) > PLANNED_CAP) break
    }
  }
  const online: Row[] = []
  for (const entry of scheduled.slice(0, PLANNED_CAP)) {
    if (entry.deletedAt || entry.publishAt === undefined || !passes(entry, entry.publishBy)) continue
    const day = todayIn(schema.timeZone, new Date(entry.publishAt))
    const move = await planStep(ctx, actor, schema, entry, 'publish')
    const cancel = await planStep(ctx, actor, schema, entry, 'unpublish')
    online.push({
      key: `plan:${entry._id}`, kind: 'online', day, ...(entry.publishAt === dayStartIn(day, schema.timeZone) ? {} : { at: entry.publishAt }),
      entry: entry._id, brick: entry.brick, title: titleOf(entry), lifeRev: entry.lifeRev, ...(await who(entry.publishBy)), ...(move ? { move } : {}), ...(cancel ? { cancel } : {}),
    })
  }

  // 2. Dated changes, of entries that are online or planned (a plain draft's change does not reach the website).
  // 3. Entries with an end (a lunch week, a notice with a last day) that are online: on their last day.
  const dated: Row[] = []
  const leaves: Row[] = []
  for (const [key, brick] of Object.entries(schema.bricks)) {
    if (brick.retired || (only.brick !== undefined && key !== only.brick)) continue
    const byEntry = await datedByBrick(ctx, actor.site._id, key)
    for (const [id, rows] of byEntry) {
      if (one && id !== one) continue
      const entry = await ctx.db.get(id as Id<'entries'>)
      if (!entry || entry.deletedAt || (stateOf(entry) === 'draft' && entry.publishAt === undefined)) continue
      for (const row of rows) {
        if (row.stopped || !passes(entry, row.by)) continue
        const base = { entry: entry._id, brick: key, title: titleOf(entry), fields: Object.keys(row.fields), ...(row.name !== undefined ? { name: row.name } : {}), ...(row.yearly ? { yearly: row.yearly } : {}), change: row._id, ...(await who(row.by)) }
        const starts = async (day: string): Promise<Row> => {
          const move = await datedStep(ctx, actor, schema, entry, row, 'move')
          const cancel = await datedStep(ctx, actor, schema, entry, row, 'cancel')
          return { key: `dated:${row._id}:starts`, kind: 'starts', day, ...base, ...(move ? { move } : {}), ...(cancel ? { cancel } : {}) }
        }
        // An end row offers no step of its own (ruling 8): "Eintrag öffnen".
        const ends = (until: string): Row => ({ key: `dated:${row._id}:ends`, kind: 'ends', day: until, ...base })
        if (row.until === undefined) {
          if (row.from > today) dated.push(await starts(row.from))
          continue
        }
        const time = occurrence(changeOf(row), today)
        if (!time) continue
        if (isHolding(row) || time.from <= today) {
          dated.push(ends(time.until))
          // A yearly one comes back: its next start is the next row (its own end follows when it holds).
          const next = row.yearly ? occurrence(changeOf(row), addDays(time.until, 1)) : undefined
          if (next && next.from > today) dated.push(await starts(next.from))
        } else {
          dated.push(await starts(time.from), ends(time.until))
        }
      }
    }
    // An end the person typed (`showUntil`) is a plan; a period's end is the brick's rhythm (`repeats`), not a plan (F3).
    // Nobody planned an end: "Nur meine" has none.
    if (brick.kind !== 'collection' || !brick.showUntil || brick.repeats || only.mine) continue
    for (const entry of await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', key).eq('deletedAt', undefined)).collect()) {
      if (stateOf(entry) !== 'live' || !passes(entry, undefined)) continue
      const until = shownUntil(brick, entry.data as Record<string, unknown>, schema.week)
      if (until === undefined || until < today) continue
      leaves.push({ key: `end:${entry._id}`, kind: 'leaves', day: until, entry: entry._id, brick: key, title: titleOf(entry) })
    }
  }

  const sources = [{ rows: online.toSorted(byDay), more: scheduled.length > PLANNED_CAP }, capped(dated), capped(leaves)]
  const open = (brick: string) => actor.role !== 'staff' || (schema.bricks[brick]?.tasks ?? []).some((t) => actor.held.includes(`${brick}.${t.id}`))
  const rows = sources.flatMap((s) => s.rows).toSorted(byDay).map((row) => ({ ...row, open: open(row.brick) }))
  return { rows, cap: PLANNED_CAP, capped: sources.some((s) => s.more) }
}
