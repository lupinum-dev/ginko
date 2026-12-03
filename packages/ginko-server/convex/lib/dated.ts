// Dated changes on the platform (D125): fields of an online entry that take their values from a day on, "a new price
// from 1 November". A row in `datedChanges` per entry and day; `datedChanges.applyDue` writes it into the entry at the
// first minute of its day. The core decides what a change may set and how it is applied (`changeIssues`, `dataOn`); this
// file holds what the save, the publish, the run on the day and the readers share.
import type { Json, Label } from '@lupinum/ginko'
import { addDays, changeIssues, dataOn, dayStartIn, entryBytes, fitsBudget, isDate, labelOf, leapDayAlone, MAX_DATED, NAME_MAX, nameIn, nameIssue, occurrence, storedName, sizeDays, startTie, taskShape, todayIn, yearTooLong, type Change, type ChangeIssue, type ChangeName, type Schema, type Task, type Time, type ValidateOptions } from '@lupinum/ginko/internal'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { ConvexError } from 'convex/values'
import { authorize, byOf, fail, type Actor } from './access'
import { fileIdsOf, nextPrints, type Data, type Prints } from './content'
import type { Recorded } from './history'
import { underRoot } from './pending'
import { needsProposal } from './policy'
import { BUDGET, checkNewFiles, checkNewLinks, lookupsFor, overBudget, same as sameValue, syncFileRefs, uploadIdsOf } from './write'
import { checkWaiting, countWaiting, waitingBytes } from './waiting'

export type Dated = Doc<'datedChanges'>

/** Stopped changes an entry keeps: a sixth stop deletes the oldest (S3 f), so stopped rows cannot pile up unbounded. */
export const STOPPED_KEPT = 5

/**
 * After change `just` of the entry stopped: when the entry now has more than `STOPPED_KEPT` stopped changes, the oldest
 * of the others go (by the day they stopped). Nothing else deletes a stopped change by itself (a person cancels, moves
 * or saves it again); the history line and the mail of each stop stay.
 */
export async function trimStopped(ctx: MutationCtx, entry: Id<'entries'>, just: Id<'datedChanges'>) {
  const stopped = (await datedOf(ctx, entry)).filter((r) => r.stopped)
  const older = stopped.filter((r) => r._id !== just).sort((a, b) => a.stopped!.at - b.stopped!.at || a._creationTime - b._creationTime)
  for (const row of older.slice(0, Math.max(0, stopped.length - STOPPED_KEPT))) await dropDated(ctx, row)
}

/** The entry's dated changes, waiting and stopped, in the order of their days. */
export function datedOf(ctx: QueryCtx, entry: Id<'entries'>): Promise<Dated[]> {
  return ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).collect()
}

/** The dated changes of one brick of a site by entry, in the order of their days: one read for a list (D124). */
export async function datedByBrick(ctx: Pick<QueryCtx, 'db'>, site: Id<'sites'>, brick: string): Promise<Map<string, Dated[]>> {
  const rows = await ctx.db.query('datedChanges').withIndex('by_site_brick', (q) => q.eq('site', site).eq('brick', brick)).collect()
  const out = new Map<string, Dated[]>()
  for (const row of rows.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) {
    const list = out.get(row.entry) ?? []
    list.push(row)
    out.set(row.entry, list)
  }
  return out
}

/** The rows as core changes, for the check: a stopped one waits for nobody, so it is left out. */
export function asChanges(rows: readonly Dated[]): Change[] {
  return rows.filter((r) => !r.stopped).map(changeOf)
}

/**
 * The rows the read lays over the entry or announces (slice 3, number 4): a change without an end that waits, an
 * exception whose start run let it through (`holds`), and an exception whose time still waits for its day (a yearly
 * one between two years). Never a stopped row, nor an exception whose day has come but whose start run has not passed.
 */
export function shownChanges(rows: readonly Dated[], today: string): Change[] {
  return rows.filter((r) => {
    if (r.stopped) return false
    if (r.until === undefined || r.holds !== undefined) return true
    const time = timeOf(r, today)
    return time !== undefined && time.from > today
  }).map(changeOf)
}

/** A row as a core change: a yearly one with its first days, `occurrence` gives the others. */
export const changeOf = (r: Dated): Change => ({
  from: r.from, ...(r.until !== undefined ? { until: r.until } : {}), ...(r.yearly ? { yearly: r.yearly } : {}), ...(r.name !== undefined ? { name: r.name } : {}),
  set: r.fields as Record<string, Json>,
})

/**
 * The days of an exception row's time that holds on `day` or comes next (`occurrence`; a yearly row's of that year);
 * undefined for a change without an end and for a one-off one that has ended.
 */
export const timeOf = (r: Dated, day: string): Time | undefined => occurrence(changeOf(r), day)

/** Whether a time of `r` starts on `day`: a change without an end on its day, an exception on the start of a time. */
export const startsOn = (r: Dated, day: string) => (r.until === undefined ? r.from : timeOf(r, day)?.from) === day

/** Whether `r` is the row of the days `from` to `until` (one row per days, slice 3): a yearly one by its time then. */
export const isRowOf = (r: Dated, from: string, until: string | undefined) => (until === undefined || r.until === undefined
  ? r.until === until && r.from === from
  : timeOf(r, from)?.from === from && timeOf(r, from)?.until === until)

/**
 * Whether `from`–`until` are the days of `r`: its stored ones, or for a yearly row the days of its time of `today`, which
 * the list names in a later year (round N8). Only for comparing: a save keeps checking the days that were sent.
 */
export const hasDays = (r: Dated, from: string, until: string | undefined, today: string) => (r.from === from && r.until === until)
  || (r.yearly === true && until !== undefined && timeOf(r, today)?.from === from && timeOf(r, today)?.until === until)

/** An exception that holds: its start run passed and it has not been stopped. */
export const isHolding = (r: Dated) => r.until !== undefined && r.holds !== undefined && !r.stopped

/** The rows as `statusOf` reads them (`StatusInput.changes`). */
export function statusChanges(rows: readonly Dated[]) {
  return rows.map((r) => ({ from: r.from, ...(r.until !== undefined ? { until: r.until } : {}), ...(r.yearly ? { yearly: r.yearly } : {}), ...(r.name !== undefined ? { name: r.name } : {}), fields: Object.keys(r.fields), ...(r.by ? { by: r.by } : {}), ...(r.stopped ? { stopped: r.stopped } : {}) }))
}

/**
 * The changes with an end that hold on `today`: their start run passed and `today` lies inside the days of their time
 * (a yearly one's of this year). Not one that waits, nor one whose last day has passed before its end run: Today reads
 * what the website shows today, and no future value leaves for it (slice 6).
 */
export function heldRowsOn(rows: readonly Dated[], today: string): { row: Dated; time: Time }[] {
  return rows.flatMap((row) => {
    const time = isHolding(row) ? timeOf(row, today) : undefined
    return time && time.from <= today && today <= time.until ? [{ row, time }] : []
  })
}

/**
 * Today's line of each change that holds (`heldRowsOn`): its days, name and values, and `lift` when `actor` may lift it
 * (rule 4, the rule of `datedChanges.cancel`): `{}` with the full rights of the brick, else the first task of the brick
 * that could have made it, which the cancel then sends.
 */
export async function heldToday(ctx: QueryCtx, actor: Actor, schema: Schema, entry: Doc<'entries'>, rows: readonly Dated[], today: string) {
  const tasks = actor.role === 'staff' ? (schema.bricks[entry.brick]?.tasks ?? []).filter((t) => taskShape(t).dated).map((t) => `${entry.brick}.${t.id}`) : []
  const out = []
  for (const { row, time } of heldRowsOn(rows, today)) {
    let lift: { task?: string } | undefined
    for (const task of [undefined, ...tasks]) {
      if (await datedRefusal(ctx, actor, schema, task, entry, row, 'cancel')) continue
      lift = task === undefined ? {} : { task }
      break
    }
    out.push({ id: row._id, from: time.from, until: time.until, ...(row.yearly ? { yearly: row.yearly } : {}), ...shownName(schema, row), values: row.fields as Record<string, Json>, ...(lift ? { lift } : {}) })
  }
  return out
}

/** A name in the main language: the owner's label in the Studio, the history and its requests (`nameIn`). */
export function mainName(schema: Pick<Schema, 'locales'>, name: ChangeName | undefined): string | undefined {
  const main = schema.locales[0]!
  return nameIn(name, main, main)?.text
}

/** A row's name as the Studio shows it (`mainName`), only when it has one. */
export function shownName(schema: Schema, row: Pick<Dated, 'name'>): { name?: string } {
  const name = mainName(schema, row.name)
  return name ? { name } : {}
}

/** The names per language of a row the Studio's sheet edits: the stored map, only when the row has one. */
export const namesOf = (name: ChangeName | undefined): { names?: Readonly<Record<string, string>> } => (typeof name === 'object' ? { names: name } : {})

/**
 * The name a save writes over the row it goes into (`given`, in its stored form). The form the save sent (`sent`)
 * decides: a map (the Studio's name lines, a file) replaces the whole stored name, also when it holds the main name
 * only. One text (the assistant's door) over a name per language replaces only the main language's text, so the
 * names in other languages stay.
 */
export function mergedName(given: ChangeName | undefined, sent: ChangeName | undefined, row: Dated | undefined, main: string): ChangeName | undefined {
  if (typeof sent === 'object' || typeof given !== 'string' || row?.name === undefined || typeof row.name === 'string') return given
  return storedName({ ...row.name, [main]: given }, main)
}

/** The first instant of `day` in the site's zone, in ms: when a change of that day starts (`dayStartIn`). */
export const dayStart = dayStartIn

/** The first instant after `until` in the site's zone: when an exception ends (its end run). */
export const endOf = (until: string, timeZone: string) => dayStartIn(addDays(until, 1), timeZone)

/** The same date next year: no day of a change may be later. */
const yearAhead = (today: string) => `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`
/**
 * The days a dated save is read at (its `before` and `after`) and named by in its history line and answer: the typed
 * ones; for a yearly one the time that holds today or comes next, since its first `from` may lie up to a year back
 * (round N8). The row keeps the typed days.
 */
export function savedTime(schema: Schema, from: string, until: string | undefined, yearly: boolean | undefined): { from: string; until: string | undefined } {
  const time = yearly && until !== undefined ? occurrence({ from, until, yearly: true }, todayIn(schema.timeZone)) : undefined
  return time ? { from: time.from, until: time.until } : { from, until }
}

/** The same date last year: a yearly change may start no earlier (slice 4, decision 3). */
const yearBack = (today: string) => `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`

/**
 * A day for a new or moved change: a real day, at most a year ahead (the same date next year). A change without an end
 * starts after the site's today; an exception (`exception`) may start today, never before (slice 3); a yearly one
 * (`yearly`) up to a year back, so a season typed inside its days holds at once (slice 4, decision 3). That year back is
 * checked when the save is sent, not at the yes to its request (`approved`), which may come days later (round N5).
 */
export function checkDay(schema: Schema, from: unknown, opts: { exception?: boolean; yearly?: boolean; approved?: boolean } = {}): asserts from is string {
  if (!isDate(from)) fail('INVALID', 'errors.dayInvalid')
  const today = todayIn(schema.timeZone)
  if (opts.yearly) {
    if (!opts.approved && from < yearBack(today)) fail('INVALID', 'errors.dayTooFarBack')
  } else if (opts.exception ? from < today : from <= today) fail('INVALID', opts.exception ? 'errors.dayBeforeToday' : 'errors.dayNotAhead')
  if (from > yearAhead(today)) fail('INVALID', 'errors.dayTooFarAhead')
}

/**
 * The last day of an exception: a real day, on or after `from`, not before today and at most a year ahead. A yearly
 * one's end may have passed (it waits for next year) unless its time holds now (`holding`), and its days must be
 * shorter than a year, else it would never end (`yearTooLong`), and more than 29 February alone (`leapDayAlone`).
 */
export function checkUntil(schema: Schema, from: string, until: unknown, opts: { yearly?: boolean; holding?: boolean } = {}): asserts until is string {
  if (!isDate(until)) fail('INVALID', 'errors.dayInvalid')
  if (until < from) fail('INVALID', 'errors.untilBeforeFrom')
  const today = todayIn(schema.timeZone)
  if ((!opts.yearly || opts.holding) && until < today) fail('INVALID', 'errors.dayBeforeToday')
  if (opts.yearly) {
    if (yearTooLong({ from, until, yearly: true, set: {} })) fail('INVALID', 'errors.yearlyTooLong')
    if (leapDayAlone({ from, until, yearly: true, set: {} })) fail('INVALID', 'errors.yearlyLeapDay')
  } else if (until > yearAhead(today)) fail('INVALID', 'errors.dayTooFarAhead')
}

/**
 * `yearly` and `name` of a save (slice 4): both only with an end; each text of the name trimmed, 1 to `NAME_MAX`
 * characters; a name per language holds the main language's (`locales[0]`). Gives the name as it is stored: a string
 * while only the main name is given (`storedName`).
 */
export function checkLabels(until: string | undefined, yearly: true | undefined, name: ChangeName | undefined, locales: readonly string[]): ChangeName | undefined {
  if (yearly && until === undefined) fail('INVALID', 'errors.yearlyNeedsUntil')
  if (name === undefined) return undefined
  if (until === undefined) fail('INVALID', 'errors.nameNeedsUntil')
  // One check with the files and the sheet (core `nameIssue`, round O4).
  const problem = nameIssue(name, locales)
  if (problem === 'length') fail('INVALID', 'errors.nameLength', { max: NAME_MAX })
  if (problem === 'control') fail('INVALID', 'errors.nameControl')
  if (problem === 'main') fail('INVALID', 'errors.nameMain')
  return storedName(name, locales[0]!)
}

/** The task `ref` (`brick.id`) of the schema, or undefined. */
export function taskOf(schema: Schema, ref: string | undefined): Task | undefined {
  if (ref === undefined) return undefined
  const [brick, id] = ref.split('.')
  return brick !== undefined && Object.hasOwn(schema.bricks, brick) ? schema.bricks[brick]!.tasks?.find((t) => t.id === id) : undefined
}

/**
 * A save, publish, move or cancel through a task may give a day only when the task says so (D123): `when.from: 'ask'` or
 * `'@today'`. With `days` it checks a write's days against the task: a task with `until` only with both days, an end
 * only through such a task, a today-only task only for today, and `yearly` or a name only through a task that asks
 * for it (slice 4). The full rights of a brick (no task) may always date.
 */
export function refuseTaskWithoutDay(schema: Schema, ref: string | undefined, days?: { from: string | undefined; until: string | undefined; yearly?: true; name?: ChangeName }) {
  if (ref === undefined) return
  const task = taskOf(schema, ref)
  const shape = task && taskShape(task)
  if (!shape?.dated) fail('FORBIDDEN', 'errors.taskCannotDate')
  if (!days) return
  if (shape.ends && (days.from === undefined || days.until === undefined)) fail('FORBIDDEN', 'errors.taskNeedsDays')
  // A task with an end and no `until` was refused just above, so only an end through a task without one is left.
  if (days.until !== undefined && !shape.ends) fail('FORBIDDEN', 'errors.taskCannotEnd')
  if (days.yearly && !shape.yearly) fail('FORBIDDEN', 'errors.taskCannotYearly')
  if (days.name !== undefined && !shape.name) fail('FORBIDDEN', 'errors.taskCannotName')
  const today = todayIn(schema.timeZone)
  if (shape.time === 'today' && (days.from !== today || days.until !== today)) fail('FORBIDDEN', 'errors.todayOnly')
}

/**
 * The rights on the row a save writes, however it was found (by `change` or by the same days; round N1): a yearly row is
 * edited only through a task that asks `yearly` (or without a task), and while a row holds `yearly` changes in neither
 * direction. A name is a label, not a right: through a task that does not ask one the row keeps its name. Gives the name
 * the row gets.
 */
export function rowLabels(schema: Schema, ref: string | undefined, row: Dated | undefined, yearly: true | undefined, name: ChangeName | undefined): ChangeName | undefined {
  if (!row) return name
  const task = ref === undefined ? undefined : taskOf(schema, ref)
  const asks = task && taskShape(task)
  if (row.yearly && ref !== undefined && !asks?.yearly) fail('FORBIDDEN', 'errors.taskCannotYearly')
  // Each direction has its own sentence: switching off speaks of a season, switching on of a one-off change.
  if (isHolding(row) && !!row.yearly !== !!yearly) fail('INVALID', row.yearly ? 'errors.yearlyWhileHolding' : 'errors.yearlyOnWhileHolding')
  return ref !== undefined && !asks?.name ? row.name : name
}

/** Whether a task has an end (`when.until`): its values lie over an entry for some days and never go into it. */
export function taskHasEnd(schema: Schema, ref: string | undefined): boolean {
  const task = taskOf(schema, ref)
  return task !== undefined && taskShape(task).ends
}

/** The fixed values of a task (`set`), or none. */
export function taskSet(schema: Schema, ref: string | undefined): Record<string, Json> {
  const task = taskOf(schema, ref)
  return task?.kind === 'edit' && task.set ? task.set as Record<string, Json> : {}
}

/** Whether a change of `roots` changes what a page reads ahead (`timeline.public`), so the site's cache must go (D125). */
export function touchesPublic(schema: Schema, brickKey: string, roots: readonly string[]): boolean {
  const brick = Object.hasOwn(schema.bricks, brickKey) ? schema.bricks[brickKey] : undefined
  return !!brick?.timeline?.public.some((name) => roots.includes(name))
}

/** The labels of `roots` in each language, joined; a field that is gone since keeps its key. */
export function fieldNames(schema: Schema, brickKey: string, roots: readonly string[]): Label {
  const fields = schema.bricks[brickKey]?.fields ?? {}
  const main = schema.locales[0]!
  return Object.fromEntries(schema.locales.map((l) => [l, roots.map((k) => (Object.hasOwn(fields, k) ? labelOf(fields[k]!.label, l, main) : k)).join(', ')]))
}

/** The file references of one dated change (holder 'dated', one per change), so the uploads sweep keeps its files. */
export async function syncDatedRefs(ctx: MutationCtx, schema: Schema, row: Pick<Dated, '_id' | 'site' | 'brick' | 'fields'>) {
  const brick = Object.hasOwn(schema.bricks, row.brick) ? schema.bricks[row.brick] : undefined
  const ids = brick ? fileIdsOf(brick.fields, row.fields as Data, { isUploadId: uploadIdsOf(ctx) }) : new Set<string>()
  await syncFileRefs(ctx, row.site, 'dated', row._id, ids)
}

/**
 * The waiting changes that come with an entry from outside (an import, the demo corpus, the migration of `planned`):
 * a row and a run per change, without a person and without prints. A row the entry already has for that day takes the
 * fields it lacks (one row per day, D125); its own values stay. `rev` is the entry's rev they were made at. The caller
 * checked them (`changeIssues`) and already wrote the passed ones into the entry (`dataOn`, `waitingChanges`).
 */
export async function insertWaiting(ctx: MutationCtx, schema: Schema, entry: Pick<Doc<'entries'>, '_id' | 'site' | 'brick' | 'rev'> & { state?: 'draft' | 'live' }, changes: readonly Change[]) {
  const today = todayIn(schema.timeZone)
  for (const change of changes) {
    // An exception is a row of its own (identity: entry, from, until). One that holds today was checked with the entry
    // like a start run, so it holds at once; the others wait for their start run. On an entry that is not online a
    // current one comes back stopped, as its start run stops it (ruling 3, round L5): it would show unchecked the moment
    // the entry goes online. A yearly one keeps its first days; its time of today decides (slice 4).
    if (change.until !== undefined) {
      const time = occurrence(change, today)
      const started = time !== undefined && time.from <= today
      const stopped = started && entry.state === 'draft'
        ? { at: dayStart(time.from, schema.timeZone), reason: { code: 'invalid' as const, fields: Object.keys(change.set), cause: { key: 'errors.exceptionNotOnline' } } }
        : undefined
      const holds = started && !stopped
      const dated = await ctx.db.insert('datedChanges', {
        site: entry.site, entry: entry._id, brick: entry.brick, from: change.from, until: change.until,
        ...(change.yearly ? { yearly: change.yearly } : {}), ...(change.name !== undefined ? { name: change.name } : {}), fields: change.set, prints: {},
        revs: Object.fromEntries(Object.keys(change.set).map((root) => [root, entry.rev])), at: Date.now(), ...(holds ? { holds: Date.now() } : {}), ...(stopped ? { stopped } : {}),
      })
      await countWaiting(ctx, entry.site, waitingBytes({ fields: change.set }))
      if (!stopped) await ctx.db.patch(dated, { job: await scheduleRun(ctx, schema, dated, change, holds) })
      else await trimStopped(ctx, entry._id, dated)
      await syncDatedRefs(ctx, schema, { _id: dated, site: entry.site, brick: entry.brick, fields: change.set })
      continue
    }
    const same = (await datedOf(ctx, entry._id)).find((r) => r.from === change.from && r.until === undefined)
    if (same) {
      const added = Object.keys(change.set).filter((root) => !Object.hasOwn(same.fields as object, root))
      const fields = { ...Object.fromEntries(added.map((root) => [root, change.set[root]!])), ...(same.fields as Record<string, Json>) }
      // Fields joined into a waiting row come from someone other than its `by` (H2).
      await ctx.db.patch(same._id, { fields, revs: { ...Object.fromEntries(added.map((root) => [root, entry.rev])), ...same.revs }, ...(added.length && !same.stopped ? { shared: true as const } : {}) })
      await countWaiting(ctx, entry.site, waitingBytes({ fields, prints: same.prints }) - waitingBytes(same))
      await syncDatedRefs(ctx, schema, { _id: same._id, site: entry.site, brick: entry.brick, fields })
      continue
    }
    const dated = await ctx.db.insert('datedChanges', {
      site: entry.site, entry: entry._id, brick: entry.brick, from: change.from, fields: change.set, prints: {},
      revs: Object.fromEntries(Object.keys(change.set).map((root) => [root, entry.rev])), at: Date.now(),
    })
    await countWaiting(ctx, entry.site, waitingBytes({ fields: change.set }))
    await ctx.db.patch(dated, { job: await ctx.scheduler.runAt(dayStart(change.from, schema.timeZone), internal.datedChanges.applyDue, { change: dated, from: change.from }) })
    await syncDatedRefs(ctx, schema, { _id: dated, site: entry.site, brick: entry.brick, fields: change.set })
  }
}

/**
 * The run a row waits for: the start of its day (`applyDue`: written into the entry, or an exception's start run), or,
 * for an exception that holds, its end (`endDue`, the first minute after `until`). An exception's days are those of its
 * time of today (`occurrence`): a yearly one between two years waits for its next start.
 */
export function scheduleRun(ctx: MutationCtx, schema: Schema, id: Id<'datedChanges'>, change: Change, holds: boolean) {
  const time = occurrence(change, todayIn(schema.timeZone))
  if (holds && change.until !== undefined) {
    const until = time?.until ?? change.until
    return ctx.scheduler.runAt(endOf(until, schema.timeZone), internal.datedChanges.endDue, { change: id, until })
  }
  const from = time?.from ?? change.from
  return ctx.scheduler.runAt(dayStart(from, schema.timeZone), internal.datedChanges.applyDue, { change: id, from })
}

/** Deletes a dated change with its job (unless that run is the one calling) and its file references. */
export async function dropDated(ctx: MutationCtx, row: Dated, running = false) {
  if (row.job && !running) await ctx.scheduler.cancel(row.job)
  await syncFileRefs(ctx, row.site, 'dated', row._id, new Set())
  // The stored row: a caller may hold a copy from before a patch in the same mutation.
  const stored = await ctx.db.get(row._id)
  if (!stored) return
  await countWaiting(ctx, row.site, -waitingBytes(stored))
  await ctx.db.delete(row._id)
}

/** What a checked dated save or publish writes: the row of that day (new or merged) and the values around it. */
export interface DatedPlan {
  from: string
  /** The last day of an exception; absent for a change without an end. */
  until: string | undefined
  /** The days the save is read at and named by (`savedTime`): the typed ones, a yearly one's time of today (round N8). */
  time: { from: string; until: string | undefined }
  /** An exception that comes back every year, and its name (slice 4): the row takes both as they are here. */
  yearly: true | undefined
  name: ChangeName | undefined
  /** The row of the same days (or the holding row being edited) that it merges into. */
  same: Dated | undefined
  /** Every field of the row after the merge, and the prints under them. */
  fields: Record<string, Json>
  prints: Prints
  /** The fields this save gives, with the values of the day before and after, for the history and a request. */
  roots: string[]
  before: Record<string, Json>
  after: Record<string, Json>
}

/**
 * The problems that `changes` has and `others` (the same list without the new change) does not, by day, path and code:
 * what the new change breaks on any day, also on the day of another change (a field it clears that a later change
 * shows). A problem a waiting change already has by itself is not the new change's.
 */
export async function newIssues(schema: Schema, brick: string, live: Data, others: Change[], changes: Change[], lookups: Omit<ValidateOptions, 'mode' | 'changed'>) {
  const keyOf = (i: ChangeIssue) => `${i.from}\u0000${i.path}\u0000${i.code}`
  const had = new Set((await changeIssues(schema, brick, live, others, lookups)).map(keyOf))
  return (await changeIssues(schema, brick, live, changes, lookups)).filter((i) => !had.has(keyOf(i)))
}

/**
 * The rows whose values a change of `from` starts from (its `before`): a change without an end starts from the normal
 * values, so only the other changes without an end (round L5); an exception from what the day shows with them all.
 */
export const baseRows = (rows: readonly Dated[], until: string | undefined) => (until === undefined ? rows.filter((r) => r.until === undefined) : rows)

/**
 * Checks a dated change of `entry` and merges it into the row of the same day (D125): `set` holds root fields in storage
 * format (null clears). The check of D119 runs over every waiting change, and only what this change adds refuses it
 * (`newIssues`); then the files and the links it adds (a draft planned for that day counts as
 * online), the entry's budget with every waiting change applied, and at most `MAX_DATED` waiting changes. A field given
 * with the value it already has on that day leaves the row; `fields` empty means nothing waits for that day any more.
 *
 * With `until` it is an exception (slice 3): its row is the one of the same two days, or `same` (the holding row a save
 * edits, whose end and values may change). Every field sent stays in it (an exception says what visitors see on its
 * days, also where that is the normal value), and a second exception whose time starts on a day a time of this one
 * starts may not set one of its fields (`startTie`, `errors.datedSameStart`, naming the end of that other time). With
 * `yearly` it comes back every year (slice 4), `name` labels it.
 */
export async function planDated(ctx: QueryCtx, site: Doc<'sites'>, entry: Doc<'entries'>, from: string, set: Record<string, Json>, rows: readonly Dated[], opts: { until?: string; same?: Dated; yearly?: true; name?: ChangeName; freed?: number } = {}): Promise<DatedPlan>{
  const schema = site.schema as Schema
  const brick = schema.bricks[entry.brick]!
  const { until, yearly, name } = opts
  const same = opts.same ?? rows.find((r) => isRowOf(r, from, until))
  const others = rows.filter((r) => r._id !== same?._id)
  const live = entry.data as Data
  const time = savedTime(schema, from, until, yearly)
  const before = dataOn(live, asChanges(baseRows(others, until)), time.from)
  const fields: Record<string, Json> = { ...(same?.fields as Record<string, Json> | undefined) }
  const roots = Object.keys(set)
  // Every field sent is meant: it leaves the change only when it holds the live value and no earlier waiting change
  // sets it. A value that only an earlier change gives stays, so cancelling that change does not take this one along.
  // A stopped change gives nothing (G4).
  const earlier = others.filter((r) => !r.stopped && r.from < from)
  for (const root of roots) {
    if (until === undefined && sameValue(set[root], live[root]) && !earlier.some((r) => Object.hasOwn(r.fields as object, root))) delete fields[root]
    else fields[root] = set[root] ?? null
  }
  const own: Change = { from, ...(until !== undefined ? { until } : {}), ...(yearly ? { yearly } : {}), set: fields }
  if (until !== undefined) {
    const tie = startTie({ ...own, until }, others.filter((r) => !r.stopped).map(changeOf))
    // An error's text is worded without the site's zone (UTC on the server, the reader's in the Studio): noon UTC of the
    // day is that day from UTC-12 to UTC+11, where the first instant of a Vienna day is the day before in UTC.
    if (tie) fail('INVALID', 'errors.datedSameStart', { until: Date.parse(`${occurrence(tie.other, tie.day)!.until}T12:00:00Z`) })
  }
  const after = dataOn(before, [own], time.from)
  const main = schema.locales[0]!
  const keys = Object.keys(fields)
  const kept = Object.fromEntries(Object.entries(same?.prints ?? {}).filter(([leaf]) => !roots.some((r) => underRoot(leaf, r))))
  const fresh = nextPrints({ fields: brick.fields, roots, before, after, prints: entry.prints as Prints, main, confirm: undefined })
  const prints: Prints = { ...kept, ...Object.fromEntries(Object.entries(fresh).filter(([leaf]) => roots.some((r) => keys.includes(r) && underRoot(leaf, r)))) }
  const pick = (d: Data) => Object.fromEntries(roots.filter((r) => d[r] !== undefined).map((r) => [r, d[r]!]))
  const plan: DatedPlan = { from, until, time, yearly, name, same, fields, prints, roots, before: pick(before), after: pick(after) }
  if (!keys.length) return plan

  const changes: Change[] = [...asChanges(others), own]
  const issues = await newIssues(schema, entry.brick, live, asChanges(others), changes, await lookupsFor(ctx, site._id, brick.fields, after))
  if (issues.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: issues.map(({ change: _, from: _day, ...issue }) => issue) as unknown as Json })
  await checkNewFiles(ctx, site._id, brick.fields, before, after)
  await checkNewLinks(ctx, site, [{ entry, fields: brick.fields, before, after }], dayStart(time.from, schema.timeZone))
  // The entry must fit on every day its changes give it values: after the last one, and on each exception's days.
  const allPrints = { ...(entry.prints as Prints), ...prints }
  const bytes = Math.max(...sizeDays(changes).map((day) => entryBytes(dataOn(live, changes, day), allPrints)))
  if (!fitsBudget(bytes, entry.bytes, BUDGET.entryBytes)) fail('TOO_LARGE', 'errors.entryTooLarge', overBudget(bytes, BUDGET.entryBytes))
  // A new day, or a stopped change that starts waiting again (H2).
  if ((!same || same.stopped) && others.filter((r) => !r.stopped).length >= MAX_DATED) fail('TOO_LARGE', 'errors.tooManyDated', { max: MAX_DATED })
  // The site's waiting bytes: the row of that day replaces `same`, and a move frees the row it moves (`freed`).
  await checkWaiting(ctx, site._id, waitingBytes(same) + (opts.freed ?? 0), waitingBytes({ fields, prints }))
  return plan
}

/** A history row of `writeDated`: the save of a change (`dated`) or fields taken out of one (`datedCancelled`). */
export type DatedLine = { kind: 'dated' | 'datedCancelled'; history: Recorded }

/**
 * Writes a checked plan: the row of its day (merged: `by` becomes this person, a stop is cleared and its run planned
 * again), its run at the first minute of the day, its file references, its history rows (`lines`, in order; `change` is
 * the first) and, when it touches a field of `timeline.public`, a new `contentRev`. An empty plan drops the row of that
 * day. The entry is not touched. `revs`: the entry rev each given root was saved at.
 */
export async function writeDated(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, plan: DatedPlan, revs: Record<string, number>, lines: DatedLine[], opId: string) {
  const site = actor.site
  const schema = site.schema as Schema
  const now = Date.now()
  const touched = [...new Set([...plan.roots, ...Object.keys(plan.same?.fields ?? {})])]
  // An exception whose time holds today is its own start run (planDated checked it like one): it holds at once. A
  // holding row a save joins keeps holding.
  const today = todayIn(schema.timeZone)
  const change: Change = { from: plan.from, ...(plan.until !== undefined ? { until: plan.until } : {}), ...(plan.yearly ? { yearly: plan.yearly } : {}), set: plan.fields }
  const time = occurrence(change, today)
  const holding: number | undefined = plan.until === undefined ? undefined
    : plan.same && isHolding(plan.same) ? plan.same.holds
    : time !== undefined && time.from <= today ? now : undefined
  let id: Id<'datedChanges'> | undefined
  if (!Object.keys(plan.fields).length) {
    if (plan.same) await dropDated(ctx, plan.same)
  } else {
    const keptRevs = Object.fromEntries(Object.entries(plan.same?.revs ?? {}).filter(([root]) => Object.hasOwn(plan.fields, root)))
    const row = {
      fields: plan.fields, prints: plan.prints, revs: { ...keptRevs, ...Object.fromEntries(plan.roots.filter((r) => Object.hasOwn(plan.fields, r)).map((r) => [r, revs[r] ?? entry.rev])) }, by: actor.user.id, at: now,
      ...(plan.until !== undefined ? { until: plan.until } : {}), ...(holding !== undefined ? { holds: holding } : {}),
      ...(plan.yearly ? { yearly: plan.yearly } : {}), ...(plan.name !== undefined ? { name: plan.name } : {}),
    }
    if (plan.same) {
      id = plan.same._id
      // Someone else saves into a waiting row, or restarts a stopped one and keeps fields of it: it now holds values of
      // several people (H2, I2); a patch keeps a set flag. A save that gives every field of the row anew leaves none of
      // the old values and the saver is `by`: the row is theirs alone again, so the mark goes.
      const keepsOld = Object.keys(plan.same.fields).some((root) => !plan.roots.includes(root) && Object.hasOwn(plan.fields, root))
      const mark = !keepsOld ? { shared: undefined } : plan.same.by !== actor.user.id ? { shared: true as const } : {}
      // The save says yearly and the name anew: one it leaves out goes.
      const was = waitingBytes(await ctx.db.get(id))
      await ctx.db.patch(id, { yearly: undefined, name: undefined, ...row, from: plan.from, stopped: undefined, ...mark })
      await countWaiting(ctx, site._id, waitingBytes(row) - was)
      // New days move its run (a waiting exception moved, the end of a holding one, yearly switched); a restarted
      // (stopped) row gets its run again.
      if (!plan.same.job || plan.same.from !== plan.from || plan.same.until !== plan.until || plan.same.yearly !== plan.yearly || (holding !== undefined && plan.same.holds === undefined)) {
        if (plan.same.job) await ctx.scheduler.cancel(plan.same.job)
        await ctx.db.patch(id, { job: await scheduleRun(ctx, schema, id, change, holding !== undefined) })
      }
    } else {
      id = await ctx.db.insert('datedChanges', { site: site._id, entry: entry._id, brick: entry.brick, from: plan.from, ...row })
      await countWaiting(ctx, site._id, waitingBytes(row))
      await ctx.db.patch(id, { job: await scheduleRun(ctx, schema, id, change, holding !== undefined) })
    }
    await syncDatedRefs(ctx, schema, { _id: id, site: site._id, brick: entry.brick, fields: plan.fields })
  }
  // What a page reads ahead changed, or what it shows today (a holding row, saved into or dropped).
  const shownToday = holding !== undefined || (plan.same !== undefined && isHolding(plan.same))
  const contentRev = shownToday || touchesPublic(schema, entry.brick, touched) ? site.contentRev + 1 : site.contentRev
  if (contentRev !== site.contentRev) await ctx.db.patch(site._id, { contentRev })
  const changes: Id<'changes'>[] = []
  for (const { kind, history } of lines) {
    changes.push(await ctx.db.insert('changes', {
      site: site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId, kind, ...history,
      entryRev: entry.rev, contentRev, at: now,
    }))
  }
  return { dated: id, change: changes[0]!, contentRev }
}

/** The days a move gives a row, checked like a save's: `until` as asked, else the row's own end; it keeps yearly and its name. */
export type Days = { from: string; until: string | undefined; yearly?: true; name?: ChangeName }

/**
 * Who may move or cancel a dated change (D125): who may make it, with the same task (`when: { from: 'ask' }`) or the full
 * rights of the brick, and the owners and admins. A move is checked at the days the row will have (`days`, round L2),
 * as a save of those days would be: a task that asks one day moves no end, and a today-only task moves nothing (its
 * row's days are fixed as today). A cancel is checked as a save of the row's own days: a task cancels only a row it could
 * have made (round M1), so "Preis ändern" ends no offer and an offer task takes away no change for good.
 */
function mayChange(actor: Actor, schema: Schema, task: string | undefined, entry: Doc<'entries'>, row: Dated, days?: Days) {
  if (actor.role !== 'staff') return
  const named = taskOf(schema, task)
  if (days && named && taskShape(named).time === 'today') fail('FORBIDDEN', 'errors.todayOnly')
  // A cancel has no days of its own: the task must be one that could have made the row, checked as a save of the row's
  // days (round M1). The name is a label, not a right, so it is left out.
  refuseTaskWithoutDay(schema, task, days ?? { from: row.from, until: row.until, ...(row.yearly ? { yearly: row.yearly } : {}) })
  // The task's fixed values (`set`) come with it, so its rights cover them.
  const fixed = taskSet(schema, task)
  authorize(actor, schema, { task, brick: entry.brick, kind: 'edit', fields: Object.keys(row.fields).filter((root) => !Object.hasOwn(fixed, root)), entry })
}

/**
 * Why `actor` may not take `step` on `row` through `task`, as the error the step throws; undefined when it may. One rule
 * for `cancel`, `setDay` and the list the editor reads (G7): the task's rights over the change's fields; and a person
 * whose change needs a yes moves none and cancels only their own (taking away someone else's planned values needs one):
 * a row they saved last that holds no one else's values (`shared`, H2). On a draft nothing needs a yes, as for a save on a
 * draft (`needsProposal`), so this last rule does not apply there.
 */
export async function datedRefusal(ctx: QueryCtx, actor: Actor, schema: Schema, task: string | undefined, entry: Doc<'entries'>, row: Dated, step: 'cancel' | { move: Days }): Promise<ConvexError<Json> | undefined> {
  try {
    mayChange(actor, schema, task, entry, row, step === 'cancel' ? undefined : step.move)
    if (step !== 'cancel' && entry.deletedAt) fail('NOT_FOUND', 'errors.datedNotFound')
    const own = row.by === actor.user.id && !row.shared
    // Neither a move nor a cancel has a request form: a person moving their own change reads what works (cancel it, plan it
    // again, R8); one taking away another person's planned values is sent to an owner (B5).
    if ((step !== 'cancel' || !own) && await needsProposal(ctx, actor, 'save', task, entry.brick, entry)) fail('FORBIDDEN', own ? 'errors.needsYesMove' : 'errors.needsYesNoRequest')
    return undefined
  } catch (error) {
    if (error instanceof ConvexError) return error as ConvexError<Json>
    throw error
  }
}
