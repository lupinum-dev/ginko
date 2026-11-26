// `save`: an entry's fields from the form or a task, with every check of SPEC 4.1; a save with a day goes to datedSave.
import type { Json, Locale } from '@lupinum/ginko'
import { dataOn, isTranslatable, leavesOf, todayIn, treeFields, treeOf, validate, withPublishedOn, planDay, type Schema } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { authorize, checkRev, entryOf, fail, idempotent, type Actor } from '../access'
import { repeatsOf } from '../periods'
import { mergeField, nextPrints, rootOf, withoutLocale, type Data } from '../content'
import { msg, recorded, type HistoryMsg } from '../history'
import { dropPendingRoots, keepsPending, overlay, pendingOf } from '../pending'
import { needsProposal, propose } from '../policy'
import { translationNotes } from '../translation'
import { checkNewFiles, checkNewLinks, commitEntry, lookupsFor, same } from '../write'
import { asChanges, checkLabels, datedOf, dayStart, fieldNames, isHolding, refuseTaskWithoutDay, taskHasEnd, taskSet } from '../dated'
import { entryLabel as labelOf } from '../list'
import { localeDiffs } from '../diff'
import { type Unchanged, brickOf, conflictAuthors, current, liveField, onlineErrors, refuseOnlineErrors, refuseSecondEntry, refuseUndatable, stateOf } from './checks'
import { followName, foreignSlugs, moveSlugRows, rootsWith, writeFollowedName } from './names'
import { saveDated } from './datedSave'
import { pickRoots, printsOf, savePending } from './pending'

export const saveArgs = {
  site: v.string(),
  opId: v.string(),
  task: v.optional(v.string()),
  entry: v.string(),
  baseRev: v.number(),
  /** Root field → value in storage format, or null to remove an optional field. A list is one field. */
  fields: v.record(v.string(), v.any()),
  /** Replace translatable values only in this locale; required with `confirm`. */
  locale: v.optional(v.string()),
  /** Leaf paths whose outdated translation in `locale` stays as is and counts as fresh. */
  confirm: v.optional(v.array(v.string())),
  /** Ignored: the server words the history line itself (`saveMsg`). Still accepted so older callers keep working. */
  sentence: v.optional(v.string()),
  /**
   * true: a save of a live entry goes online at once instead of waiting as unpublished changes (a task's
   * "Veröffentlichen", an assistant asked to publish). Only the saved fields go; other unpublished ones keep waiting.
   */
  publish: v.optional(v.literal(true)),
  /**
   * A day (`YYYY-MM-DD`, after the site's today, within a year): the saved fields become a dated change of an online
   * entry that starts on that day (D125); the entry and its unpublished changes stay as they are.
   */
  from: v.optional(v.string()),
  /**
   * With `from`: the last day of an exception. The fields lie over the entry's from `from` (today at the
   * earliest) to `until` and are never written into it; the same two days join their row.
   */
  until: v.optional(v.string()),
  /** With `until`: the holding exception this save edits (its end and values may change, its start may not). */
  change: v.optional(v.string()),
  /**
   * With `until`: the exception comes back every year on the same days. `from` may then lie up to a year
   * back; days whose time has passed this year wait for next year.
   */
  yearly: v.optional(v.literal(true)),
  /** With `until`: the exception's name ("Sommer"), 1 to 60 characters, trimmed; not translated. */
  name: v.optional(v.string()),
}

/** `save` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function saveAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof saveArgs>) {
  checkRev(args.baseRev)
  return idempotent(ctx, actor, args, () => saveNow(ctx, actor, args))
}

/**
 * The languages a save changed when it changed only translations: the upper-case codes (as the diff tags them), or
 * undefined when it changed the main language or a field that has no languages.
 */
function onlyTranslations(schema: Schema, brick: Schema['bricks'][string], roots: string[], before: Data, after: Data): string | undefined {
  const main = schema.locales[0]!
  const changed = new Set<string>()
  for (const root of roots) {
    if (!isTranslatable(brick.fields[root]!)) return undefined
    for (const { locale } of localeDiffs(before[root] ?? null, after[root] ?? null)) changed.add(locale)
  }
  if (!changed.size || changed.has(main)) return undefined
  return schema.locales.filter((l) => changed.has(l)).map((l) => l.toUpperCase()).join(', ')
}

/**
 * The history line of a save, built from what changed: "{brick}: {fields} changed" for a single,
 * "{fields} changed in “{title}”" for an entry, with the languages in brackets when only translations changed.
 * The field names are one label per locale, joined, so every reader gets their own language. The title is the
 * entry's before the save, like the Studio showed it.
 */
export function saveMsg(schema: Schema, brick: Schema['bricks'][string], entry: Doc<'entries'>, roots: string[], after: Data, onlyConfirm: boolean): HistoryMsg {
  if (onlyConfirm) return msg('history.translationConfirmed')
  const fields = fieldNames(schema, entry.brick, roots)
  const languages = onlyTranslations(schema, brick, roots, entry.data as Data, after)
  if (brick.kind === 'single') return languages ? msg('history.changedSingleIn', { label: brick.label, fields, languages }) : msg('history.changedSingle', { label: brick.label, fields })
  const title = labelOf(schema, entry.brick, entry.data as Data)
  return languages ? msg('history.changedEntryIn', { fields, title, languages }) : msg('history.changedEntry', { fields, title })
}

/** Whether `id` names a dated change that holds now (a request that edits an offer names its row). */
async function holdingRow(ctx: QueryCtx, id: string): Promise<boolean> {
  const normalized = ctx.db.normalizeId('datedChanges', id)
  const row = normalized ? await ctx.db.get(normalized) : null
  return !!row && isHolding(row)
}

/**
 * The save itself, steps 3 to 7 of SPEC 4.1 without the repeated-op step: `revert` wraps it in its own and words the line
 * (`line`). Each kind of save has its own path: a save with a day (datedSave), unpublished changes of a live entry
 * (pending), a save that changes nothing, and a save that writes the entry (`writeSave`).
 */
export async function saveNow(ctx: MutationCtx, actor: Actor, input: ObjectType<typeof saveArgs>, line?: HistoryMsg) {
  const entry = await entryOf(ctx, actor, input.entry)
  const request = await requestOf(ctx, actor, input)
  const scope = await refuseRequest(ctx, actor, entry, request)
  if (request.args.from !== undefined) return await saveDated(ctx, actor, entry, scope.brick, request.args, request.args.from, entry.brick)
  const plan = await planSave(ctx, actor, entry, request, scope)
  if (!plan.changed.length) return await saveUnchanged(ctx, actor, entry, request, scope, plan)
  const warnings = await refuseInvalid(ctx, actor, entry, request, scope, plan)
  // Nothing goes online: no proposal, no history line yet (publishing writes it).
  // A foreign address made from a new title (`foreignSlugs`) waits with it; its row moves when it is published.
  if (plan.toPending) return await savePending(ctx, actor, { entry, held: scope.held, roots: [...new Set([...plan.changed, ...plan.moved.map((m) => m.key)])], data: plan.data, prints: plan.prints, warnings: warnings as unknown as Json })
  return await writeSave(ctx, actor, entry, request, scope, plan, warnings, line)
}

/** A save request after a late yes (D127), with the task's fixed values (`set`) merged into its fields. */
interface SaveRequest {
  args: ObjectType<typeof saveArgs>
  /** The day of a dated save whose yes came on or after it: written online at once. */
  lateDay: string | undefined
  fixed: ReturnType<typeof taskSet>
  today: string
}

/** The request as the save writes it: the refusals of its days and labels, a late yes, and the task's fixed values. */
async function requestOf(ctx: MutationCtx, actor: Actor, input: ObjectType<typeof saveArgs>): Promise<SaveRequest> {
  const schema = actor.site.schema as Schema
  const today = todayIn(schema.timeZone)
  // A task with an end saves only with both days, whoever calls it: its values lie over the entry for those days and
  // never go into it, also when a caller leaves the days out and the task's `set` would be merged below.
  if (taskHasEnd(schema, input.task)) refuseTaskWithoutDay(schema, input.task, { from: input.from, until: input.until, yearly: input.yearly, name: input.name })
  // `yearly` and a name belong to a dated save with an end.
  if (input.from === undefined) checkLabels(input.until, input.yearly, input.name)
  // A yes on or after the day of a dated save writes online at once what the run on that day would have written (D127):
  // the values onto the online entry, as a save with `publish: true`, while unpublished changes of its fields keep
  // waiting, as the run leaves them. An exception is never written into the entry: a yes after its end comes too late
  // (stale), a yes inside its days lets it hold from today. A yearly one keeps its days: it comes back.
  if (actor.approvedBy !== undefined && input.until !== undefined && input.until < today && !input.yearly) fail('INVALID', 'history.staleTimeGone')
  const lateDay = input.from !== undefined && input.until === undefined && actor.approvedBy !== undefined && input.from <= today ? input.from : undefined
  // A request that edits a holding offer (`change`) keeps its start, which is fixed; only a new offer holds
  // from today.
  const editsHolding = input.change !== undefined && await holdingRow(ctx, input.change)
  const lateOffer = input.from !== undefined && input.until !== undefined && actor.approvedBy !== undefined && input.from < today && !editsHolding && !input.yearly
  const { from: _from, ...rest } = input
  // A task's fixed values (`set`) are part of every save through it; a value sent for one of them must be that value.
  const fixed = taskSet(schema, input.task)
  for (const [key, value] of Object.entries(input.fields)) if (Object.hasOwn(fixed, key) && !same(value, fixed[key])) fail('FORBIDDEN', 'errors.taskSetFixed')
  const withFixed = Object.keys(fixed).length ? { fields: { ...input.fields, ...fixed } } : {}
  const args: ObjectType<typeof saveArgs> = lateDay !== undefined ? { ...rest, ...withFixed, publish: true } : { ...input, ...withFixed, ...(lateOffer ? { from: today } : {}) }
  return { args, lateDay, fixed, today }
}

/** What the refusals found out about the request: its brick, language, confirmed leaves, roots and unpublished changes. */
type SaveScope = Awaited<ReturnType<typeof refuseRequest>>

/** Refuses a request the entry cannot take: fields, languages, rights, the period start, and a conflict (SPEC 3). */
async function refuseRequest(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, { args, lateDay, fixed }: SaveRequest) {
  const schema = actor.site.schema as Schema
  const brick = brickOf(schema, entry)
  const main = schema.locales[0]!
  const locale = args.locale as Locale | undefined
  if (locale !== undefined && !schema.locales.includes(locale)) fail('INVALID', 'errors.languageNotSetUp', { locale })
  const confirm = args.confirm ?? []
  if (confirm.length && (!locale || locale === main)) fail('INVALID', 'errors.confirmOnlyForForeignLanguage')

  for (const key of Object.keys(args.fields)) {
    if (liveField(brick, key).type === 'slug') fail('INVALID', 'errors.addressFixed', undefined, { field: key })
  }
  // A late yes writes what the run would, so it refuses what the run would stop: a field a change may no longer
  // set (it became fixed, or got text per language) since the request.
  if (lateDay !== undefined) refuseUndatable(schema, entry, brick, Object.keys(args.fields))
  for (const leaf of confirm) liveField(brick, rootOf(leaf))
  // Confirmed leaves count like a change of their root field: rights and conflicts (SPEC 3).
  const roots = [...new Set([...Object.keys(args.fields), ...confirm.map(rootOf)])]
  // The task's fixed values come with it, so its rights cover them (they were checked against `set` above).
  authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'edit', fields: roots.filter((r) => !Object.hasOwn(fixed, r)), entry })
  // Rule 2 of `repeats`: the start of an entry that exists is fixed once it is set, for every door and for a dated
  // change. A draft saved without one may still get it (rule 1 then counts it, refuseSecondEntry).
  const repeats = repeatsOf(brick)
  const stored = repeats ? (entry.data as Data)[repeats.start] : undefined
  if (repeats && stored !== undefined && Object.hasOwn(args.fields, repeats.start) && !same(args.fields[repeats.start], stored)) fail('INVALID', 'errors.periodStartFixed', undefined, { field: repeats.start })

  if (entry.deletedAt) fail('CHANGED_SINCE', 'errors.thisEntryDeletedSince', undefined, current(entry))
  // A base above the entry's revision was never read, so it cannot vouch for anything.
  if (args.baseRev > entry.rev) fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhile', undefined, current(entry))
  const held = await pendingOf(ctx, entry._id)
  const conflicts = roots.filter((r) => (entry.fieldRevs[r] ?? 0) > args.baseRev)
  // The conflict panel shows what the Studio shows: unpublished changes over the live version.
  if (conflicts.length) fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhile', undefined, { ...(current(entry) as object), data: overlay(entry, held).data as Json, conflicts, by: await conflictAuthors(ctx, actor, entry, conflicts, args.baseRev, held) })
  return { brick, main, locale, confirm, roots, held }
}

type SavePlan = Awaited<ReturnType<typeof planSave>>

/** The entry's values and prints after the save, which roots it changed, and how it is checked. */
async function planSave(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, { args, lateDay }: SaveRequest, { brick, main, locale, confirm, roots, held }: SaveScope) {
  const schema = actor.site.schema as Schema
  // A live entry keeps the save as unpublished changes (SPEC 15): the form showed them, so they are the base.
  // "Show me first" (`forceProposal`) asks for a yes to go online, so it publishes once approved.
  const publishNow = args.publish === true || actor.forceProposal === true
  const toPending = keepsPending(entry) && !publishNow
  // A navigation tree's place goes online at once and only through the tree (navigation.move): never into pending changes.
  const tree = treeOf(schema.bricks[entry.brick]!)
  if (toPending && tree && treeFields(tree).some((k) => Object.hasOwn(args.fields, k))) fail('INVALID', 'errors.moveInNavigationTree')
  const shown = overlay(entry, held)
  // Published at once, the save writes over the website's version: the other fields stay as they are online.
  const base = toPending ? shown : { data: entry.data as Data, prints: entry.prints }
  const before = base.data
  const data: Data = { ...before }
  for (const [key, value] of Object.entries(args.fields)) {
    const field = brick.fields[key]!
    // The form's value (an unpublished one included) is what the input changed; a dated value is given over the online one.
    const was = lateDay === undefined ? shown.data[key] : before[key]
    // Cleared in a foreign language: only that language's value goes, the main language stays.
    const merged = value === null
      ? (locale && locale !== main && isTranslatable(field) ? withoutLocale(was, locale) : undefined)
      : mergeField(field, was, value as Json, locale)
    if (merged === undefined) delete data[key]
    else data[key] = merged
  }
  const moved = locale !== undefined && locale !== main ? await foreignSlugs(ctx, actor, entry, brick, locale, before, data) : []
  for (const leaf of confirm) {
    if (!leavesOf(brick.fields[rootOf(leaf)]!, data[rootOf(leaf)], rootOf(leaf)).has(leaf)) fail('INVALID', 'errors.leafNotTranslatable', { leaf }, { leaf })
  }
  const prints = nextPrints({ fields: brick.fields, roots, before, after: data, prints: base.prints, main, confirm: confirm.length ? { locale: locale!, leaves: confirm } : undefined })

  // A root counts as changed when its value or one of its prints changed.
  const changed = roots.filter((r) => !same(data[r], before[r]) || !same(printsOf(prints, r), printsOf(base.prints, r)))
  // A draft's empty `publishedOn` field is filled when it goes online, so it counts as filled (D108): with the day of
  // its plan, else today.
  const checked = stateOf(entry) === 'draft' ? withPublishedOn(schema, entry.brick, data, planDay(schema, entry.publishAt)) : data
  // A draft without a time may be incomplete, not badly formed (D115, mode `draft`); a revert saves through here too.
  const mode = stateOf(entry) === 'draft' && entry.publishAt === undefined ? 'draft' as const : 'patch' as const
  const check = async () => await validate(schema, entry.brick, checked, { mode, changed: new Set(Object.keys(args.fields)), ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
  return { publishNow, toPending, before, data, moved, prints, changed, checked, mode, check }
}

/** A save that changes nothing writes nothing. */
async function saveUnchanged(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, { lateDay }: SaveRequest, { roots, held }: SaveScope, plan: SavePlan) {
  // Published as it is online: what waited for these fields is no longer wanted.
  if (held && !plan.toPending && lateDay === undefined) await dropPendingRoots(ctx, actor.site.schema as Schema, held, roots)
  // A draft saved unchanged still lacks what it lacked: its warnings come back, so the form keeps its notes (D116).
  const warnings = stateOf(entry) === 'draft' ? (await plan.check()).warnings as unknown as Json[] : []
  const unchanged: Unchanged = { entry: entry._id, rev: entry.rev, contentRev: actor.site.contentRev, warnings }
  return unchanged
}

/** Refuses values the entry may not hold, today and at its plan's time; the warnings of the values it may hold. */
async function refuseInvalid(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, { args, today }: SaveRequest, { brick }: SaveScope, plan: SavePlan) {
  const schema = actor.site.schema as Schema
  const { before, data, changed, checked, mode, toPending } = plan
  const { errors, warnings } = await plan.check()
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
  // While an exception holds, the website shows its values over the normal ones: the save must fit what the
  // website shows today too, not only the stored values.
  const holding = (await datedOf(ctx, entry._id)).filter(isHolding)
  if (holding.length) {
    const shownToday = dataOn(checked, asChanges(holding), today)
    const { errors: todayErrors } = await validate(schema, entry.brick, shownToday, { mode, changed: new Set(Object.keys(args.fields)), ...(await lookupsFor(ctx, actor.site._id, brick.fields, shownToday)) })
    if (todayErrors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: todayErrors as unknown as Json })
  }
  // A planned draft goes online at its time without a person: a save that leaves it failing the full check is refused
  // now, not stopped then (D101). The person fills the field or cancels the plan first.
  if (stateOf(entry) === 'draft' && entry.publishAt !== undefined) refuseOnlineErrors(await onlineErrors(ctx, actor.site._id, schema, { brick: entry.brick, data }, planDay(schema, entry.publishAt)))
  await refuseSecondEntry(ctx, actor, entry.brick, brick, data, { self: entry._id, changed })
  await checkNewFiles(ctx, actor.site._id, brick.fields, before, data)
  // A draft and unpublished changes are not online yet: their links are checked when they go live. A planned draft's new
  // links are checked now against its time (D106), so the plan does not stop at night for a link this save added.
  if (stateOf(entry) === 'live' && !toPending) await checkNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before, after: data }])
  else if (stateOf(entry) === 'draft' && entry.publishAt !== undefined) await checkNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before, after: data }], entry.publishAt)
  return warnings
}

/** The save writes the entry, or becomes a proposal when it needs a yes (SPEC 17). */
async function writeSave(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, { args, lateDay }: SaveRequest, { brick, locale, held }: SaveScope, plan: SavePlan, warnings: unknown, line?: HistoryMsg) {
  const schema = actor.site.schema as Schema
  const { before, data, prints, changed, moved } = plan
  const onlyConfirm = Object.keys(args.fields).length === 0
  const late = lateDay === undefined ? undefined : msg('history.datedAppliedLate', { title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldNames(schema, entry.brick, changed), day: dayStart(lateDay, schema.timeZone) })
  const history = recorded(line ?? late ?? saveMsg(schema, brick, entry, changed, data, onlyConfirm), schema)

  // Everything is checked: a change that needs a yes becomes a proposal and writes nothing (SPEC 17).
  if (await needsProposal(ctx, actor, 'save', args.task, entry.brick, entry)) {
    return await propose(ctx, actor, {
      op: 'save', brick: entry.brick, entry: entry._id, args: (plan.publishNow ? { ...args, publish: true } : args) as unknown as Json,
      base: { rev: entry.rev, fieldRevs: Object.fromEntries(changed.map((r) => [r, entry.fieldRevs[r] ?? 0])) },
      before: pickRoots(changed, before) as Json, after: pickRoots(changed, data) as Json, ...history,
    })
  }

  const followed = await followName(ctx, actor, entry, brick, before, data)
  const written = await commitEntry(ctx, {
    actor, entry, fields: brick.fields, roots: rootsWith(changed, brick, followed), data, prints,
    kind: onlyConfirm ? 'confirm' : 'save', history, opId: args.opId,
  })
  if (followed) await writeFollowedName(ctx, actor, entry, followed)
  if (moved.length) await moveSlugRows(ctx, actor, entry, locale!, moved)
  // What is online now no longer waits; the other unpublished fields do.
  if (held && lateDay === undefined) await dropPendingRoots(ctx, schema, held, changed)
  // What the other languages show now (the Studio's message after saving); a draft is not on the website.
  const translation = stateOf(entry) === 'draft' ? [] : translationNotes(schema, entry.brick, { _id: entry._id, data, prints }, before, changed, locale)
  return { entry: entry._id, rev: written.rev, contentRev: written.contentRev, change: written.change, warnings: warnings as unknown as Json, translation }
}
