// A save with a day (`from`, with `until` an exception): the fields become a dated change of the online entry.
import type { Brick, Json, Label, Locale } from '@lupinum/ginko'
import { dataOn, todayIn, type Schema } from '@lupinum/ginko/internal'
import type { ObjectType } from 'convex/values'
import type { Doc } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { fail, type Actor } from '../access'
import { mergeField, type Data } from '../content'
import { msg, recorded } from '../history'
import { needsProposal, propose } from '../policy'
import { same } from '../write'
import { asChanges, baseRows, checkDay, checkLabels, checkUntil, datedOf, dayStart, fieldNames, isHolding, isRowOf, planDated, hasDays, refuseTaskWithoutDay, rowLabels, savedTime, shownChanges, startsOn, taskOf, taskSet, timeOf, writeDated, type DatedLine, type DatedPlan } from '../dated'
import { entryLabel as labelOf } from '../list'
import { type Unchanged, stateOf } from './checks'
import type { saveArgs } from './save'

/**
 * `save` with `from` (D125): the fields become a dated change of the online entry, merged into the change of that day.
 * It goes online by itself on its day, so it needs a yes like a save with `publish: true`; the request holds `from`.
 */
export async function saveDated(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Brick, args: ObjectType<typeof saveArgs>, from: string, taskBrick: string) {
  const schema = actor.site.schema as Schema
  const { until, yearly } = args
  // The main language is the whole value on a site where a change may hold text (one language, D119).
  if (args.publish || (args.locale !== undefined && args.locale !== schema.locales[0]) || args.confirm?.length) fail('INVALID', 'errors.datedNotWith')
  // An offer cannot fall back to a save without a day (its task has an end): its refusal says to publish first.
  if (stateOf(entry) !== 'live') fail('INVALID', until !== undefined ? 'errors.exceptionOnlyOnline' : 'errors.datedOnlyOnline')
  const name = checkLabels(until, yearly, args.name)
  const rows = await datedOf(ctx, entry._id)
  // "Bearbeiten" on an exception edits that row: its end and values may change. A holding one's start may
  // not; a waiting one is edited while the save keeps its start, and another start is a second exception. A
  // yearly row is edited by the days of its time of today, and cannot stop coming back while it holds (there is
  // no "only this year").
  const named = until !== undefined && args.change !== undefined ? rows.find((r) => r._id === args.change && r.until !== undefined) : undefined
  const holdingNamed = named !== undefined && isHolding(named)
  if (holdingNamed && from !== (timeOf(named, todayIn(schema.timeZone)) ?? named).from) fail('INVALID', 'errors.holdingFromFixed')
  const edited = named && (holdingNamed || startsOn(named, from)) ? named : undefined
  const editsHolding = edited !== undefined && isHolding(edited)
  // The row this save writes, however it was found: its rights and its name are decided on it.
  const joined = edited ?? rows.find((r) => isRowOf(r, from, until))
  const rowName = rowLabels(schema, args.task, joined, yearly, name)
  if (!editsHolding) checkDay(schema, from, { exception: until !== undefined, yearly, approved: actor.approvedBy !== undefined })
  if (until !== undefined) checkUntil(schema, from, until, { yearly, holding: editsHolding })
  refuseTaskWithoutDay(schema, args.task, { from, until, yearly, name })
  if (args.change === undefined) refuseDoneToday(schema, args.task, entry, rows)
  // A value is given as for a save of the entry; its other parts are those it has on that day.
  // Read at the time of today for a yearly one whose first day lies back (`savedTime`).
  const before = dataOn(entry.data as Data, asChanges(baseRows(rows.filter((r) => r._id !== joined?._id), until)), savedTime(schema, from, until, yearly).from)
  const set: Record<string, Json> = {}
  for (const [key, value] of Object.entries(args.fields)) set[key] = value === null ? null : (mergeField(brick.fields[key]!, before[key], value as Json, args.locale as Locale | undefined) ?? null)
  const plan = await planDated(ctx, actor.site, entry, from, set, rows, { ...(until !== undefined ? { until } : {}), ...(edited ? { same: edited } : {}), ...(yearly ? { yearly } : {}), ...(rowName !== undefined ? { name: rowName } : {}) })
  // A stopped change of that day starts again with the same values: only a waiting one is left as it is.
  const sameLabels = plan.same?.yearly === plan.yearly && plan.same?.name === plan.name
  if (plan.same && !plan.same.stopped ? same(plan.fields, plan.same.fields) && hasDays(plan.same, from, until, todayIn(schema.timeZone)) && sameLabels : !plan.same && !Object.keys(plan.fields).length) {
    const unchanged: Unchanged = { entry: entry._id, rev: entry.rev, contentRev: actor.site.contentRev, warnings: [] }
    return unchanged
  }
  const words = datedWords(schema, entry, plan)
  if (await needsProposal(ctx, actor, 'save', args.task, taskBrick, entry)) {
    return await propose(ctx, actor, {
      op: 'save', brick: entry.brick, entry: entry._id, args: args as unknown as Json,
      base: { rev: entry.rev, fieldRevs: Object.fromEntries(plan.roots.map((r) => [r, entry.fieldRevs[r] ?? 0])) },
      before: plan.before as Json, after: plan.after as Json, ...recorded(msg(until !== undefined ? 'history.datedProposalUntil' : 'history.datedProposal', words), schema),
    })
  }
  // The history names the fields the save keeps in the change and, as a cancel, those it takes out (given their value of
  // the day before); a save that leaves nothing takes the change of that day away. A stopped change the save starts
  // again is saved as a whole: every field left in it.
  const kept = plan.same?.stopped ? Object.keys(plan.fields) : plan.roots.filter((r) => Object.hasOwn(plan.fields, r))
  const removed = Object.keys(plan.same?.fields ?? {}).filter((r) => !Object.hasOwn(plan.fields, r))
  const lines: DatedLine[] = []
  if (kept.length) lines.push({ kind: 'dated', history: recorded(savedLine(words, fieldNames(schema, entry.brick, kept), until !== undefined, plan), schema) })
  if (removed.length) lines.push({ kind: 'datedCancelled', history: recorded(msg('history.datedCancelled', { ...words, fields: fieldNames(schema, entry.brick, removed) }), schema) })
  const written = await writeDated(ctx, actor, entry, plan, {}, lines, args.opId)
  return { entry: entry._id, rev: entry.rev, contentRev: written.contentRev, change: written.change, warnings: [], dated: written.dated ?? null, from: plan.time.from, ...(plan.time.until !== undefined ? { until: plan.time.until } : {}) }
}

/**
 * A today-only press that only fixes values (`set`, no field to ask), whose values all hold today
 * already, by a change that holds or the normal values, does nothing the website would show: it is refused, whoever made
 * what holds ("Heute geschlossen" on a closed day, "Gericht heute aus" on a dish that is out). Today does not offer such
 * a task. A save that edits a row (a new reason) is not a press; the caller skips the check for it.
 */
function refuseDoneToday(schema: Schema, ref: string | undefined, entry: Doc<'entries'>, rows: readonly Doc<'datedChanges'>[]) {
  const task = ref === undefined ? undefined : taskOf(schema, ref)
  if (task?.kind !== 'edit' || task.when?.from !== '@today' || task.fields.length) return
  const fixed = Object.entries(taskSet(schema, ref))
  if (!fixed.length) return
  const today = todayIn(schema.timeZone)
  const now = dataOn(entry.data as Data, shownChanges(rows, today), today)
  if (fixed.every(([key, value]) => same(now[key], value))) fail('INVALID', 'errors.alreadyToday')
}

/**
 * The history line of a dated save: a yearly one says "jedes Jahr", and a named change with an end is named by its
 * name instead of its fields. The one-off key keeps its `fields` param, so lines stored before still read.
 */
function savedLine(words: ReturnType<typeof datedWords>, fields: Label, ends: boolean, plan: Pick<DatedPlan, 'yearly' | 'name'>) {
  if (!ends) return msg('history.datedSaved', { ...words, fields })
  if (plan.yearly) return msg('history.datedSavedYearly', { title: words.title, what: plan.name ?? fields, day: words.day, until: words.until! })
  return msg('history.datedSavedUntil', { ...words, fields: plan.name ?? fields })
}

/**
 * The words of a dated save's history line and request: the fields it keeps in the change, not those it gave with their
 * online value; and the last day of an exception (`until`, as the first instant of that day).
 */
export function datedWords(schema: Schema, entry: Doc<'entries'>, plan: DatedPlan) {
  const kept = plan.roots.filter((r) => Object.hasOwn(plan.fields, r))
  return {
    title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldNames(schema, entry.brick, kept.length ? kept : plan.roots), day: dayStart(plan.time.from, schema.timeZone),
    ...(plan.time.until !== undefined ? { until: dayStart(plan.time.until, schema.timeZone) } : {}),
  }
}
