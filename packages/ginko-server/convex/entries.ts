// Entry operations (SPEC 4.2). `save` is the reference for the shared flow of SPEC 4.1:
// actor → repeated op → load → may they → precondition → check → write → record op.
import type { Brick, CollectionBrick, Field, Fields, Json, Label, Locale } from '@lupinum/ginko'
import { changeRefusal, dataOn, isDate, blockedSlugs, effectiveMax, nameBase, nameSource, numberedName, SLUG_PATTERN, entryBytes, fitsBudget, isTranslatable, labelOf as labelIn, leavesOf, listHaystack, listSort, deletesEnded, shownOn, searchable, sha256, slugBases, slugify, sortEntries, SITE_BUDGET, slugKeyOf, todayIn, treeFields, treeOf, uniqueSlug, urlsFor, validate, shownUntil, withPublishedOn, planDay, entryPeriod, isPeriodStart, type Period, type Repeats, type Schema, type StoredEntry, type ValidationResult } from '@lupinum/ginko/internal'
import { paginationOptsValidator } from 'convex/server'
import { ConvexError, v, type ObjectType } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { StopReason } from './schema'
import { internal } from './_generated/api'
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { actorFor, authorize, authorizeWriter, byOf, checkRev, createdBy, entryOf, fail, idempotent, SYSTEM, type Actor, type By } from './lib/access'
import { periodFields, periodOfTask, periodParams, periodStartOf, periodTaskOf, repeatsOf, requestPeriod } from './lib/periods'
import { fieldLabelAt, fileIdsOf, mergeField, newOrder, nextPrints, refIdsIn, rootOf, treesOf, withoutLocale, type Data, type Prints } from './lib/content'
import { labeler, type Who } from './lib/names'
import { historyText, msg, recorded, undoBlockOf, type HistoryMsg, type Recorded } from './lib/history'
import { DEFAULT_LOCALE, isLocale, t } from './lib/i18n'
import { dropPending, dropPendingRoots, keepsPending, overlay, pendingBySite, pendingInfo, pendingOf, syncPendingRefs, type Pending } from './lib/pending'
import { countersOf, DELETED_KEPT, NO_PLAN, overflowingTrash, purgeEntry, softRemove, storageSums, writeCounters, type Counters } from './lib/lifecycle'
import { directWriteRefused, needsProposal, propose, refuseAgentUndo, refuseDirectWrite } from './lib/policy'
import { publicness } from './lib/publicness'
import { translationNotes } from './lib/translation'
import { errorKind, mailStopped, stoppedChangeLines, stoppedLines } from './lib/stopped'
import { taskFor } from './lib/agentTools'
import { BUDGET, checkFiles, checkNewFiles, brokenNewLinks, checkNewLinks, commitEntry, entryUses, lookupsFor, overBudget, same, sizeText, syncEntryRefs, syncFileRefs, untrashFilesOf, uploadIdsOf } from './lib/write'
import { putTrees, readTreesJson } from './lib/trees'
import { asChanges, baseRows, checkDay, checkLabels, checkUntil, datedByBrick, datedOf, dayStart, fieldNames, heldToday, isHolding, isRowOf, planDated, hasDays, refuseTaskWithoutDay, rowLabels, savedTime, shownChanges, startsOn, taskHasEnd, taskOf, taskSet, timeOf, writeDated, type DatedLine, type DatedPlan } from './lib/dated'
import { advance, stepArgs } from './lib/migrations'
import { editorEntry, editorEntryWithTranslation, entryLabel as labelOf, listRow, slimEntry, titleOf } from './lib/list'
import { diffFields, localeDiffs } from './lib/diff'

const underRoot = (leaf: string, root: string) => leaf === root || leaf.startsWith(`${root}.`)

function liveField(brick: Schema['bricks'][string], key: string): Field {
  const field = Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
  if (!field || field.retired) fail('INVALID', 'errors.fieldNoLongerExists', { key }, { field: key })
  return field
}

/** Refuses `roots` when one may not be in a dated change (`changeRefusal`), naming those fields in the brick's order. */
function refuseUndatable(schema: Schema, entry: Doc<'entries'>, brick: Schema['bricks'][string], roots: readonly string[]) {
  const refused = roots.filter((r) => changeRefusal(schema, brick, r) !== undefined).sort((a, b) => fieldOrder(brick, a) - fieldOrder(brick, b))
  if (refused.length) fail('INVALID', 'errors.fieldsCannotDate', { fields: labelIn(fieldNames(schema, entry.brick, refused), schema.locales[0]!, schema.locales[0]!) }, { fields: refused })
}

function brickOf(schema: Schema, entry: Doc<'entries'>) {
  const brick = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  if (!brick || brick.retired) fail('INVALID', 'errors.brickNoLongerEditable')
  return brick
}

function current(entry: Doc<'entries'>): Json {
  return { entry: entry._id, rev: entry.rev, data: entry.data as Json, fieldRevs: entry.fieldRevs, deleted: !!entry.deletedAt }
}

/**
 * Who made the newest change of each conflicting root, for the conflict panel ("anna@… hat „…“ hinzugefügt").
 * Only the changes after the person's base are read, newest first, and only on this failing path.
 */
async function conflictAuthors(ctx: QueryCtx, actor: Actor, entry: Doc<'entries'>, roots: string[], baseRev: number, held: Pending | null): Promise<Record<string, Who>> {
  const names = await labeler(ctx, actor)
  const by: Record<string, Who> = {}
  const open = new Set(roots)
  // A field saved as an unpublished change after the base has no history line yet: its saver is the last one.
  for (const root of roots) {
    if (held && (held.revs[root] ?? 0) > baseRev && open.delete(root)) by[root] = await names.who(held.by)
  }
  for await (const change of ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry._id)).order('desc')) {
    if (!open.size || (change.entryRev !== undefined && change.entryRev <= baseRev)) break
    for (const root of change.fields ?? []) {
      if (!open.delete(root)) continue
      by[root] = await names.who(change.actor)
    }
  }
  return by
}

const saveArgs = {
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
   * With `from`: the last day of an exception (slice 3). The fields lie over the entry's from `from` (today at the
   * earliest) to `until` and are never written into it; the same two days join their row.
   */
  until: v.optional(v.string()),
  /** With `until`: the holding exception this save edits (its end and values may change, its start may not). */
  change: v.optional(v.string()),
  /**
   * With `until`: the exception comes back every year on the same days (slice 4). `from` may then lie up to a year
   * back; days whose time has passed this year wait for next year.
   */
  yearly: v.optional(v.literal(true)),
  /** With `until`: the exception's name ("Sommer"), 1 to 60 characters, trimmed; not translated. */
  name: v.optional(v.string()),
}

export const save = mutation({ args: saveArgs, handler: async (ctx, args) => saveAs(ctx, await actorFor(ctx, args.site), args) })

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
function saveMsg(schema: Schema, brick: Schema['bricks'][string], entry: Doc<'entries'>, roots: string[], after: Data, onlyConfirm: boolean): HistoryMsg {
  if (onlyConfirm) return msg('history.translationConfirmed')
  const main = schema.locales[0]!
  const fields: Label = Object.fromEntries(schema.locales.map((l) => [l, roots.map((k) => labelIn(brick.fields[k]!.label, l, main)).join(', ')]))
  const languages = onlyTranslations(schema, brick, roots, entry.data as Data, after)
  if (brick.kind === 'single') return languages ? msg('history.changedSingleIn', { label: brick.label, fields, languages }) : msg('history.changedSingle', { label: brick.label, fields })
  const title = labelOf(schema, entry.brick, entry.data as Data)
  return languages ? msg('history.changedEntryIn', { fields, title, languages }) : msg('history.changedEntry', { fields, title })
}

/**
 * Rule 1 of `repeats`: a brick with `repeats` holds at most one entry per period, counted over drafts, planned and online
 * entries; the trash does not count. Checked on every write that can put an entry on a period: create, save, restore,
 * revert and undo. `self` is the entry being written, `changed` its changed fields (a write that keeps the start is not
 * checked). A create or save is refused at the start field, so the Studio's form shows it there; a restore or undo has
 * no form, so its message says it (`whole`).
 */
async function refuseSecondEntry(ctx: QueryCtx, actor: Actor, brickKey: string, brick: Brick, data: Data, o: { self?: Id<'entries'>; changed?: readonly string[]; whole?: boolean } = {}) {
  const repeats = repeatsOf(brick)
  const field = repeats?.start
  if (!repeats || !field || data[field] === undefined || (o.changed && !o.changed.includes(field))) return
  const schema = actor.site.schema as Schema
  const period = entryPeriod(repeats, schema.week, data)
  if (!period || !(await rowsOf(ctx, actor.site._id, brickKey)).some((r) => r._id !== o.self && !r.deletedAt && periodStartOf(schema, repeats, r) === period.start)) return
  const { params, days } = periodParams(period)
  const issue = { path: field, code: 'periodTaken', key: 'errors.periodTaken', params, message: t(DEFAULT_LOCALE, 'errors.periodTaken', params) }
  fail('INVALID', o.whole ? 'errors.periodTaken' : 'errors.pleaseCheckMarkedFields', o.whole ? params : undefined, { errors: [issue], ...days })
}

/**
 * The answer of a save or revert that had nothing to write: the entry as it is, and no history row. A named type, so
 * the answers that wrote one keep `change` as a required field instead of an optional one (which JSON cannot hold).
 */
type Unchanged = { entry: Id<'entries'>; rev: number; contentRev: number; warnings: Json[] }

/** Whether `id` names a dated change that holds now (a request that edits an offer names its row). */
async function holdingRow(ctx: QueryCtx, id: string): Promise<boolean> {
  const normalized = ctx.db.normalizeId('datedChanges', id)
  const row = normalized ? await ctx.db.get(normalized) : null
  return !!row && isHolding(row)
}

/** The save itself, steps 3 to 7 of SPEC 4.1 without the repeated-op step: `revert` wraps it in its own and words the line (`line`). */
async function saveNow(ctx: MutationCtx, actor: Actor, input: ObjectType<typeof saveArgs>, line?: HistoryMsg) {
  const entry = await entryOf(ctx, actor, input.entry)
  const schema = actor.site.schema as Schema
  const today = todayIn(schema.timeZone)
  // A task with an end saves only with both days, whoever calls it: its values lie over the entry for those days and
  // never go into it (number 2), also when a caller leaves the days out and the task's `set` would be merged below.
  if (taskHasEnd(schema, input.task)) refuseTaskWithoutDay(schema, input.task, { from: input.from, until: input.until, yearly: input.yearly, name: input.name })
  // `yearly` and a name belong to a dated save with an end (slice 4).
  if (input.from === undefined) checkLabels(input.until, input.yearly, input.name)
  // A yes on or after the day of a dated save writes online at once what the run on that day would have written (D127):
  // the values onto the online entry, as a save with `publish: true`, while unpublished changes of its fields keep
  // waiting, as the run leaves them. An exception is never written into the entry: a yes after its end comes too late
  // (stale), a yes inside its days lets it hold from today. A yearly one keeps its days: it comes back (slice 4).
  if (actor.approvedBy !== undefined && input.until !== undefined && input.until < today && !input.yearly) fail('INVALID', 'history.staleTimeGone')
  const lateDay = input.from !== undefined && input.until === undefined && actor.approvedBy !== undefined && input.from <= today ? input.from : undefined
  // A request that edits a holding offer (`change`) keeps its start, which is fixed (decision 4); only a new offer holds
  // from today (round L3).
  const editsHolding = input.change !== undefined && await holdingRow(ctx, input.change)
  const lateOffer = input.from !== undefined && input.until !== undefined && actor.approvedBy !== undefined && input.from < today && !editsHolding && !input.yearly
  const { from: _from, ...rest } = input
  // A task's fixed values (`set`) are part of every save through it; a value sent for one of them must be that value.
  const fixed = taskSet(schema, input.task)
  for (const [key, value] of Object.entries(input.fields)) if (Object.hasOwn(fixed, key) && !same(value, fixed[key])) fail('FORBIDDEN', 'errors.taskSetFixed')
  const withFixed = Object.keys(fixed).length ? { fields: { ...input.fields, ...fixed } } : {}
  const args: ObjectType<typeof saveArgs> = lateDay !== undefined ? { ...rest, ...withFixed, publish: true } : { ...input, ...withFixed, ...(lateOffer ? { from: today } : {}) }
  const brick = brickOf(schema, entry)
  const main = schema.locales[0]!
  const locale = args.locale as Locale | undefined
  if (locale !== undefined && !schema.locales.includes(locale)) fail('INVALID', 'errors.languageNotSetUp', { locale })
  const confirm = args.confirm ?? []
  if (confirm.length && (!locale || locale === main)) fail('INVALID', 'errors.confirmOnlyForForeignLanguage')

  for (const key of Object.keys(args.fields)) {
    if (liveField(brick, key).type === 'slug') fail('INVALID', 'errors.addressFixed', undefined, { field: key })
  }
  // A late yes writes what the run would, so it refuses what the run would stop (G3): a field a change may no longer
  // set (it became fixed, or got text per language) since the request.
  if (lateDay !== undefined) refuseUndatable(schema, entry, brick, Object.keys(args.fields))
  for (const leaf of confirm) liveField(brick, rootOf(leaf))
  // Confirmed leaves count like a change of their root field: rights and conflicts (SPEC 3).
  const roots = [...new Set([...Object.keys(args.fields), ...confirm.map(rootOf)])]
  const taskBrick = entry.brick
  // The task's fixed values come with it, so its rights cover them (they were checked against `set` above).
  authorize(actor, schema, { task: args.task, brick: taskBrick, kind: 'edit', fields: roots.filter((r) => !Object.hasOwn(fixed, r)), entry })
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
  if (args.from !== undefined) return await saveDated(ctx, actor, entry, brick, args, args.from, taskBrick)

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
  const mode = stateOf(entry) === 'draft' && entry.publishAt === undefined ? 'draft' : 'patch'
  const check = async () => await validate(schema, entry.brick, checked, { mode, changed: new Set(Object.keys(args.fields)), ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
  if (!changed.length) {
    // Published as it is online: what waited for these fields is no longer wanted.
    if (held && !toPending && lateDay === undefined) await dropPendingRoots(ctx, schema, held, roots)
    // A draft saved unchanged still lacks what it lacked: its warnings come back, so the form keeps its notes (D116).
    const warnings = stateOf(entry) === 'draft' ? (await check()).warnings as unknown as Json[] : []
    const unchanged: Unchanged = { entry: entry._id, rev: entry.rev, contentRev: actor.site.contentRev, warnings }
    return unchanged
  }

  const { errors, warnings } = await check()
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
  // While an exception holds, the website shows its values over the normal ones (slice 3): the save must fit what the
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

  const onlyConfirm = Object.keys(args.fields).length === 0
  // Nothing goes online: no proposal, no history line yet (publishing writes it).
  // A foreign address made from a new title (`foreignSlugs`) waits with it; its row moves when it is published.
  if (toPending) return await savePending(ctx, actor, { entry, held, roots: [...new Set([...changed, ...moved.map((m) => m.key)])], data, prints, warnings: warnings as unknown as Json })

  const late = lateDay === undefined ? undefined : msg('history.datedAppliedLate', { title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldNames(schema, entry.brick, changed), day: dayStart(lateDay, schema.timeZone) })
  const history = recorded(line ?? late ?? saveMsg(schema, brick, entry, changed, data, onlyConfirm), schema)

  // Everything is checked: a change that needs a yes becomes a proposal and writes nothing (SPEC 17).
  if (await needsProposal(ctx, actor, 'save', args.task, taskBrick, entry)) {
    const pick = (d: Data) => Object.fromEntries(changed.filter((r) => d[r] !== undefined).map((r) => [r, d[r]!]))
    return await propose(ctx, actor, {
      op: 'save', brick: entry.brick, entry: entry._id, args: (publishNow ? { ...args, publish: true } : args) as unknown as Json,
      base: { rev: entry.rev, fieldRevs: Object.fromEntries(changed.map((r) => [r, entry.fieldRevs[r] ?? 0])) },
      before: pick(before) as Json, after: pick(data) as Json, ...history,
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

/**
 * `save` with `from` (D125): the fields become a dated change of the online entry, merged into the change of that day.
 * It goes online by itself on its day, so it needs a yes like a save with `publish: true`; the request holds `from`.
 */
async function saveDated(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Brick, args: ObjectType<typeof saveArgs>, from: string, taskBrick: string) {
  const schema = actor.site.schema as Schema
  const { until, yearly } = args
  // The main language is the whole value on a site where a change may hold text (one language, D119).
  if (args.publish || (args.locale !== undefined && args.locale !== schema.locales[0]) || args.confirm?.length) fail('INVALID', 'errors.datedNotWith')
  // An offer cannot fall back to a save without a day (its task has an end): its refusal says to publish first (L10).
  if (stateOf(entry) !== 'live') fail('INVALID', until !== undefined ? 'errors.exceptionOnlyOnline' : 'errors.datedOnlyOnline')
  const name = checkLabels(until, yearly, args.name)
  const rows = await datedOf(ctx, entry._id)
  // "Bearbeiten" on an exception edits that row: its end and values may change (decision 4). A holding one's start may
  // not; a waiting one is edited while the save keeps its start, and another start is a second exception (H1.4, L7). A
  // yearly row is edited by the days of its time of today, and cannot stop coming back while it holds (slice 4,
  // decision 2: no "only this year").
  const named = until !== undefined && args.change !== undefined ? rows.find((r) => r._id === args.change && r.until !== undefined) : undefined
  const holdingNamed = named !== undefined && isHolding(named)
  if (holdingNamed && from !== (timeOf(named, todayIn(schema.timeZone)) ?? named).from) fail('INVALID', 'errors.holdingFromFixed')
  const edited = named && (holdingNamed || startsOn(named, from)) ? named : undefined
  const editsHolding = edited !== undefined && isHolding(edited)
  // The row this save writes, however it was found: its rights and its name are decided on it (round N1).
  const joined = edited ?? rows.find((r) => isRowOf(r, from, until))
  const rowName = rowLabels(schema, args.task, joined, yearly, name)
  if (!editsHolding) checkDay(schema, from, { exception: until !== undefined, yearly, approved: actor.approvedBy !== undefined })
  if (until !== undefined) checkUntil(schema, from, until, { yearly, holding: editsHolding })
  refuseTaskWithoutDay(schema, args.task, { from, until, yearly, name })
  if (args.change === undefined) refuseDoneToday(schema, args.task, entry, rows)
  // A value is given as for a save of the entry; its other parts are those it has on that day.
  // Read at the time of today for a yearly one whose first day lies back (round N8, `savedTime`).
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
  // the day before); a save that leaves nothing takes the change of that day away (G8). A stopped change the save starts
  // again is saved as a whole: every field left in it (H2).
  const kept = plan.same?.stopped ? Object.keys(plan.fields) : plan.roots.filter((r) => Object.hasOwn(plan.fields, r))
  const removed = Object.keys(plan.same?.fields ?? {}).filter((r) => !Object.hasOwn(plan.fields, r))
  const lines: DatedLine[] = []
  if (kept.length) lines.push({ kind: 'dated', history: recorded(savedLine(words, fieldNames(schema, entry.brick, kept), until !== undefined, plan), schema) })
  if (removed.length) lines.push({ kind: 'datedCancelled', history: recorded(msg('history.datedCancelled', { ...words, fields: fieldNames(schema, entry.brick, removed) }), schema) })
  const written = await writeDated(ctx, actor, entry, plan, {}, lines, args.opId)
  return { entry: entry._id, rev: entry.rev, contentRev: written.contentRev, change: written.change, warnings: [], dated: written.dated ?? null, from: plan.time.from, ...(plan.time.until !== undefined ? { until: plan.time.until } : {}) }
}

/**
 * Rule 3 of slice 6: a today-only press that only fixes values (`set`, no field to ask), whose values all hold today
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
 * The words of a dated save's history line and request: the fields it keeps in the change, not those it gave with their
 * online value; and the last day of an exception (`until`, as the first instant of that day).
 */
/**
 * The history line of a dated save: a yearly one says "jedes Jahr", and a named change with an end is named by its
 * name instead of its fields (round O2). The one-off key keeps its `fields` param, so lines stored before still read.
 */
function savedLine(words: ReturnType<typeof datedWords>, fields: Label, ends: boolean, plan: Pick<DatedPlan, 'yearly' | 'name'>) {
  if (!ends) return msg('history.datedSaved', { ...words, fields })
  if (plan.yearly) return msg('history.datedSavedYearly', { title: words.title, what: plan.name ?? fields, day: words.day, until: words.until! })
  return msg('history.datedSavedUntil', { ...words, fields: plan.name ?? fields })
}

function datedWords(schema: Schema, entry: Doc<'entries'>, plan: DatedPlan) {
  const kept = plan.roots.filter((r) => Object.hasOwn(plan.fields, r))
  return {
    title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldNames(schema, entry.brick, kept.length ? kept : plan.roots), day: dayStart(plan.time.from, schema.timeZone),
    ...(plan.time.until !== undefined ? { until: dayStart(plan.time.until, schema.timeZone) } : {}),
  }
}

const printsOf = (p: Prints, root: string) => Object.fromEntries(Object.entries(p).filter(([leaf]) => underRoot(leaf, root)))

async function moveSlugRows(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, locale: Locale, moved: { slug: string }[]) {
  const rows = (await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()).filter((r) => r.locale === locale && !r.old)
  for (const { slug } of moved) {
    // The slugs rows hold no field key: this pairs them by language only, which is exact while a brick has one slug field.
    const row = rows.shift()
    if (row) await ctx.db.patch(row._id, { slug })
    else await ctx.db.insert('slugs', { site: actor.site._id, brick: entry.brick, locale, slug, entry: entry._id })
  }
}

/**
 * An owner or admin changes an entry's address in one language (decisions.md D35; a save never sends a slug, D9). When
 * the entry has a page there, the old slug stays as an `old` row: still reserved, and the site forwards it with a 301
 * (bundle `oldUrls`). Taking back one of its own old slugs makes that one current again.
 */
export const changeSlug = mutation({
  args: { site: v.string(), opId: v.string(), entry: v.string(), locale: v.string(), slug: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    if (actor.role === 'staff') fail('FORBIDDEN', 'errors.ownersOnly')
    return idempotent(ctx, actor, args, async () => {
      const entry = await entryOf(ctx, actor, args.entry)
      if (entry.deletedAt) fail('CHANGED_SINCE', 'errors.thisEntryDeletedSince', undefined, current(entry))
      const schema = actor.site.schema as Schema
      const brick = brickOf(schema, entry)
      const locale = args.locale as Locale
      if (!schema.locales.includes(locale)) fail('INVALID', 'errors.languageNotSetUp', { locale })
      const key = slugKeyOf(brick)
      if (brick.kind !== 'collection' || !brick.route?.[locale] || !key) fail('INVALID', 'errors.addressFixed')
      const slug = args.slug.trim()
      if (!SLUG_PATTERN.test(slug)) fail('INVALID', 'errors.addressFormat')
      const before = entry.data as Data
      const was = textOf(plainObject(before[key])[locale])
      if (slug === was) return { entry: entry._id, rev: entry.rev, slug }
      if ((await freeSlug(ctx, actor, entry.brick, locale, slug, entry._id)) !== slug) fail('INVALID', 'errors.addressTaken')

      await moveSlugRow(ctx, actor, entry, brick, locale, slug)

      const data: Data = { ...before, [key]: { ...plainObject(before[key]), [locale]: slug } }
      const history = recorded(msg('history.addressChanged', { title: labelOf(schema, entry.brick, data), from: was, to: slug }), schema)
      const written = await commitEntry(ctx, { actor, entry, fields: brick.fields, roots: [key], data, prints: entry.prints as Prints, kind: 'save', history, opId: args.opId })
      // Unpublished changes that hold the address would put the old one back when they are published.
      const held = await pendingOf(ctx, entry._id)
      if (held && Object.hasOwn(held.fields, key)) await ctx.db.patch(held._id, { fields: { ...held.fields, [key]: { ...plainObject(held.fields[key] as Json), [locale]: slug } } })
      return { entry: entry._id, rev: written.rev, slug }
    })
  },
})

/**
 * Moves an entry's current slug row in `locale` to `slug`, as `changeSlug` and the undo of an address change do. A page
 * that is online keeps its old address as a forward; one that is not (a draft, an untranslated language) just moves.
 * Taking back one of its own old slugs makes that one current again. Called before the entry's data changes.
 */
async function moveSlugRow(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: CollectionBrick, locale: Locale, slug: string) {
  const schema = actor.site.schema as Schema
  const online = stateOf(entry) === 'live' && !!urlsFor(schema, entry.brick, brick, { id: entry._id, data: entry.data as Data, prints: entry.prints as Prints })[locale]
  const rows = (await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()).filter((r) => r.locale === locale)
  const currentRow = rows.find((r) => !r.old)
  const back = rows.find((r) => r.old && r.slug === slug)
  if (currentRow) {
    if (online) await ctx.db.patch(currentRow._id, { old: true })
    else await ctx.db.delete(currentRow._id)
  }
  if (back) await ctx.db.patch(back._id, { old: undefined })
  else await ctx.db.insert('slugs', { site: actor.site._id, brick: entry.brick, locale, slug, entry: entry._id })
}

/**
 * The slugs an undo brings back (a change that held the address: `changeSlug`, or a title change the slug followed),
 * per language. Each must still be free; the rows move as in `changeSlug`, and unpublished changes that hold the
 * address take the slug that comes back.
 */
async function undoSlugs(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Brick, roots: readonly string[], data: Data) {
  const key = slugKeyOf(brick)
  if (brick.kind !== 'collection' || key === undefined || !roots.includes(key)) return
  const now = plainObject((entry.data as Data)[key])
  const back = plainObject(data[key])
  const moves = Object.entries(back).flatMap(([locale, value]) => {
    const slug = textOf(value)
    return slug && slug !== textOf(now[locale]) ? [{ locale: locale as Locale, slug }] : []
  })
  for (const { locale, slug } of moves) {
    if ((await freeSlug(ctx, actor, entry.brick, locale, slug, entry._id)) !== slug) fail('NOT_UNDOABLE', 'errors.undoAddressTaken', { slug }, { slug })
  }
  for (const { locale, slug } of moves) await moveSlugRow(ctx, actor, entry, brick, locale, slug)
  const held = moves.length ? await pendingOf(ctx, entry._id) : null
  if (held && Object.hasOwn(held.fields, key)) await ctx.db.patch(held._id, { fields: { ...held.fields, [key]: { ...plainObject(held.fields[key] as Json), ...Object.fromEntries(moves.map((m) => [m.locale, m.slug])) } } })
}

// ---- Unpublished changes (lib/pending.ts): saved, published, scheduled, discarded. ----

/**
 * Keeps a checked save of a live entry as unpublished changes. The entry's rev and the fieldRevs of the roots move, so
 * other open forms see a conflict as after any save; the content, its counters and the website stay as they are. A root
 * saved back to its live value leaves the set, and an empty set leaves nothing behind.
 */
async function savePending(ctx: MutationCtx, actor: Actor, w: { entry: Doc<'entries'>; held: Pending | null; roots: string[]; data: Data; prints: Prints; warnings: Json }) {
  const { entry, held } = w
  const site = actor.site
  // The limits as if it were published, so publishing never fails on them; the bytes count once they are published.
  const bytes = entryBytes(w.data, w.prints)
  if (!fitsBudget(bytes, entry.bytes, BUDGET.entryBytes)) fail('TOO_LARGE', 'errors.entryTooLarge', overBudget(bytes, BUDGET.entryBytes))
  const siteBytes = site.bytes - entry.bytes + bytes
  if (!fitsBudget(siteBytes, site.bytes, BUDGET.siteBytes)) fail('TOO_LARGE', 'errors.siteStorageLimitReached', overBudget(siteBytes, BUDGET.siteBytes))

  const rev = entry.rev + 1
  const fields: Record<string, Json> = { ...held?.fields }
  const revs: Record<string, number> = { ...held?.revs }
  const prints: Prints = Object.fromEntries(Object.entries(held?.prints ?? {}).filter(([leaf]) => !w.roots.some((r) => underRoot(leaf, r))))
  const live = entry.data as Data
  for (const root of w.roots) {
    if (same(w.data[root], live[root]) && same(printsOf(w.prints, root), printsOf(entry.prints, root))) {
      delete fields[root]
      delete revs[root]
      continue
    }
    fields[root] = w.data[root] ?? null
    revs[root] = rev
    Object.assign(prints, printsOf(w.prints, root))
  }
  await bumpRevs(ctx, entry, w.roots)
  const now = Date.now()
  const pending = Object.keys(fields).length > 0
  if (!pending) {
    if (held) await dropPending(ctx, held)
  } else {
    if (held) await ctx.db.patch(held._id, { fields, prints, revs, by: actor.user.id, at: now })
    else await ctx.db.insert('pendingChanges', { site: site._id, entry: entry._id, brick: entry.brick, fields, prints, revs, by: actor.user.id, since: now, at: now })
    await syncPendingRefs(ctx, site.schema as Schema, { site: site._id, entry: entry._id, brick: entry.brick, fields })
  }
  return { entry: entry._id, rev, contentRev: site.contentRev, warnings: w.warnings, translation: [], pending }
}

/** Moves the entry's rev and the fieldRevs of `roots` without touching its content, so open forms see a conflict. */
async function bumpRevs(ctx: MutationCtx, entry: Doc<'entries'>, roots: string[]) {
  const rev = entry.rev + 1
  await ctx.db.patch(entry._id, { rev, fieldRevs: { ...entry.fieldRevs, ...Object.fromEntries(roots.map((r) => [r, rev])) } })
  return rev
}

/**
 * What publishing the unpublished changes writes, checked like a save that puts them live: no root changed online
 * since it was saved (an undo, a revert or an older proposal), the values still fit the schema, files and links
 * hold, and a foreign address is still free. Reads only, so a scheduled run can catch the refusal.
 */
async function pendingPlan(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending) {
  const schema = actor.site.schema as Schema
  const brick = brickOf(schema, entry)
  // In the form's order, for the history line.
  const roots = Object.keys(held.fields).sort((a, b) => fieldOrder(brick, a) - fieldOrder(brick, b))
  const moved = roots.filter((r) => (entry.fieldRevs[r] ?? 0) > (held.revs[r] ?? 0))
  if (moved.length) fail('CHANGED_SINCE', 'errors.liveChangedMeanwhile', undefined, { ...(current(entry) as object), conflicts: moved })
  const { data, prints } = overlay(entry, held)
  const live = entry.data as Data
  const { errors } = await validate(schema, entry.brick, data, { mode: 'patch', changed: new Set(roots), ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
  await refuseSecondEntry(ctx, actor, entry.brick, brick, data, { self: entry._id, changed: roots })
  await checkNewFiles(ctx, actor.site._id, brick.fields, live, data)
  await checkNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before: live, after: data }])
  // A foreign address made while saving goes online now: still free, or the next free one.
  const slugs: { locale: Locale; moved: { slug: string }[] }[] = []
  for (const root of roots) {
    const field = brick.fields[root]
    if (field?.type !== 'slug') continue
    const next = plainObject(data[root])
    const was = plainObject(live[root])
    for (const locale of schema.locales.slice(1)) {
      const wanted = textOf(next[locale])
      if (!wanted || wanted === textOf(was[locale])) continue
      const slug = await freeSlug(ctx, actor, entry.brick, locale, wanted, entry._id)
      data[root] = { ...plainObject(data[root]), [locale]: slug }
      slugs.push({ locale, moved: [{ slug }] })
    }
  }
  return { brick, roots, data, prints, slugs }
}

const fieldOrder = (brick: Brick, key: string) => {
  const at = Object.keys(brick.fields).indexOf(key)
  return at === -1 ? Number.MAX_SAFE_INTEGER : at
}

type PendingPlan = Awaited<ReturnType<typeof pendingPlan>>

/** Puts the unpublished changes online through the normal write path: one undoable change with the diff to the live version. */
async function applyPending(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending, plan: PendingPlan, history: Recorded, opId: string) {
  const written = await commitEntry(ctx, { actor, entry, fields: plan.brick.fields, roots: plan.roots, data: plan.data, prints: plan.prints, kind: 'save', history, opId })
  for (const s of plan.slugs) await moveSlugRows(ctx, actor, entry, s.locale, s.moved)
  await dropPending(ctx, held)
  return written
}

const pickRoots = (roots: string[], d: Data) => Object.fromEntries(roots.filter((r) => d[r] !== undefined).map((r) => [r, d[r]!]))

/** The field names of the unpublished changes, one label per language, for the history lines. */
function fieldsLabel(schema: Schema, brick: Brick, roots: string[]): Label {
  const main = schema.locales[0]!
  return Object.fromEntries(schema.locales.map((l) => [l, roots.map((k) => labelIn(brick.fields[k]!.label, l, main)).join(', ')]))
}

/**
 * Puts an entry's unpublished changes online now, as "Publish" does (the same check and write), for a caller that
 * already decided (the dated-changes migration of a time that has come). Refusals throw as for a person.
 */
export async function publishHeldNow(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending, opId: string) {
  const schema = actor.site.schema as Schema
  const plan = await pendingPlan(ctx, actor, entry, held)
  const history = recorded(msg('history.publishedChanges', { title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldsLabel(schema, plan.brick, plan.roots) }), schema)
  return await applyPending(ctx, actor, entry, held, plan, history, opId)
}

/**
 * `publish` of a live entry: its unpublished changes, now or, with `from`, as a dated change of that day (D125). A time
 * (`at`) is for a draft only (D130); an approved request whose day has passed publishes at once. `rev` (optional) is
 * the version the person saw.
 */
async function publishPending(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, args: ObjectType<typeof publishArgs>) {
  const schema = actor.site.schema as Schema
  const held = await pendingOf(ctx, entry._id)
  if (!held) fail('INVALID', 'errors.entryAlreadyOnline', undefined, lifeStateOf(entry))
  // Publishing puts every waiting field online: the person needs the right to change each of them, as for a save.
  authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'edit', fields: Object.keys(held.fields), entry })
  if (args.rev !== undefined && args.rev !== entry.rev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
  if (args.at !== undefined) fail('INVALID', 'errors.liveTakesDay')
  const lateDay = args.from !== undefined && actor.approvedBy !== undefined && args.from <= todayIn(schema.timeZone)
  if (args.from !== undefined && !lateDay) return await publishPendingDated(ctx, actor, entry, held, args, args.from)
  const late = lateDay
  // As a late yes of a save (G3): the run would stop a field a change may no longer set.
  if (late) refuseUndatable(schema, entry, brickOf(schema, entry), Object.keys(held.fields))
  const plan = await pendingPlan(ctx, actor, entry, held)
  const title = labelOf(schema, entry.brick, entry.data as Data)
  const fields = fieldsLabel(schema, plan.brick, plan.roots)

  if (await needsProposal(ctx, actor, 'publish', args.task, entry.brick, entry)) {
    return await propose(ctx, actor, {
      op: 'publish', brick: entry.brick, entry: entry._id, args: { ...args, rev: entry.rev } as unknown as Json, base: { lifeRev: entry.lifeRev, rev: entry.rev },
      before: pickRoots(plan.roots, entry.data as Data) as Json, after: pickRoots(plan.roots, plan.data) as Json,
      ...recorded(msg('history.publishChangesProposal', { title, fields }), schema),
    })
  }
  const written = await applyPending(ctx, actor, entry, held, plan, recorded(msg(late ? 'history.publishedChangesLate' : 'history.publishedChanges', { title, fields }), schema), args.opId)
  const translation = translationNotes(schema, entry.brick, { _id: entry._id, data: plan.data, prints: plan.prints }, entry.data as Data, plan.roots)
  return { entry: entry._id, lifeRev: entry.lifeRev, rev: written.rev, contentRev: written.contentRev, change: written.change, state: 'live', translation }
}

/**
 * `publish` with `from` of a live entry (D125): its unpublished changes become one dated change of that day (fields,
 * prints and revs move; the unpublished row is gone). The whole call is refused when one of the fields may not be in a
 * change (the address, the fields that say when or where; a new address in another language waits as the address).
 */
async function publishPendingDated(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending, args: ObjectType<typeof publishArgs>, from: string) {
  const schema = actor.site.schema as Schema
  const brick = brickOf(schema, entry)
  checkDay(schema, from)
  refuseTaskWithoutDay(schema, args.task)
  const roots = Object.keys(held.fields).sort((a, b) => fieldOrder(brick, a) - fieldOrder(brick, b))
  refuseUndatable(schema, entry, brick, roots)
  const moved = roots.filter((r) => (entry.fieldRevs[r] ?? 0) > (held.revs[r] ?? 0))
  if (moved.length) fail('CHANGED_SINCE', 'errors.liveChangedMeanwhile', undefined, { ...(current(entry) as object), conflicts: moved })
  const plan = await planDated(ctx, actor.site, entry, from, held.fields as Record<string, Json>, await datedOf(ctx, entry._id))
  const words = datedWords(schema, entry, plan)
  if (await needsProposal(ctx, actor, 'publish', args.task, entry.brick, entry)) {
    return await propose(ctx, actor, {
      op: 'publish', brick: entry.brick, entry: entry._id, args: { ...args, rev: entry.rev } as unknown as Json, base: { lifeRev: entry.lifeRev, rev: entry.rev },
      before: plan.before as Json, after: plan.after as Json, ...recorded(msg('history.datedFromPendingProposal', words), schema),
    })
  }
  const written = await writeDated(ctx, actor, entry, plan, held.revs, [{ kind: 'dated', history: recorded(msg('history.datedFromPending', words), schema) }], args.opId)
  await dropPending(ctx, held)
  return { entry: entry._id, lifeRev: entry.lifeRev, rev: entry.rev, contentRev: written.contentRev, change: written.change, state: 'live', from, translation: [] }
}

const discardArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), rev: v.optional(v.number()) }

export const discard = mutation({ args: discardArgs, handler: async (ctx, args) => discardAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * Verwerfen: the unpublished changes go, the live version stays. Needs the right to change those fields, no yes (nothing
 * online changes). `rev`: the version the person saw, so a newer save of someone else is not thrown away unseen.
 */
export async function discardAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof discardArgs>) {
  if (args.rev !== undefined) checkRev(args.rev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const held = await pendingOf(ctx, entry._id)
    if (!held) fail('INVALID', 'errors.noUnpublishedChanges')
    const roots = Object.keys(held.fields)
    authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'edit', fields: roots, entry })
    if (args.rev !== undefined && args.rev !== entry.rev) fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhile', undefined, current(entry))
    await dropPending(ctx, held)
    // Open forms that show the unpublished values see a conflict, as after a save.
    const rev = await bumpRevs(ctx, entry, roots)
    const change = await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'discard',
      ...recorded(msg('history.changesDiscarded', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema), entryRev: rev, contentRev: actor.site.contentRev, at: Date.now(),
    })
    return { entry: entry._id, rev, change }
  })
}

const undoArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), change: v.string() }

export const undo = mutation({ args: undoArgs, handler: async (ctx, args) => undoAs(ctx, await actorFor(ctx, args.site), args) })

/** `undo` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function undoAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof undoArgs>): Promise<Json> {
  return idempotent(ctx, actor, args, async () => {
    const changeId = ctx.db.normalizeId('changes', args.change)
    const change = changeId ? await ctx.db.get(changeId) : null
    if (!change || change.site !== actor.site._id) fail('NOT_FOUND', 'errors.changeNotFound')
    // Structural changes (remove, restore, reorder) and releases are not undoable (SPEC 4.2).
    if (change.kind !== 'save' || !change.entry) fail('NOT_UNDOABLE', 'errors.changeNotUndoable')
    const entry = await entryOf(ctx, actor, change.entry)
    const schema = actor.site.schema as Schema
    const brick = brickOf(schema, entry)
    // A start that is set stays (P-15): the undo leaves it out and does the rest.
    const start = repeatsOf(brick)?.start
    const roots = (change.fields ?? []).filter((root) => root !== start || (entry.data as Data)[root] === undefined)
    if (!roots.length) fail('NOT_UNDOABLE', 'errors.changeNotUndoable')
    const taskBrick = entry.brick
    authorize(actor, schema, { task: args.task, brick: taskBrick, kind: 'edit', fields: roots, entry })
    refuseDirectWrite(actor, taskBrick, args.task)
    await refuseAgentUndo(ctx, actor, entry)

    const migrated = await ctx.db.query('migrationsApplied').withIndex('by_site_id', (q) => q.eq('site', actor.site._id)).collect()
    const block = undoBlockOf(change, entry, migrated)
    if (block === 'undone') fail('NOT_UNDOABLE', 'errors.changeNotUndoable')
    if (block === 'removed') fail('NOT_UNDOABLE', 'errors.entryDeletedSince')
    if (block === 'changed') fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhileNoUndo', undefined, current(entry))
    if (block === 'schema') fail('NOT_UNDOABLE', 'errors.schemaChangedSinceChange')

    // Values and prints come back exactly; an undo never confirms a translation.
    const before = (change.before ?? {}) as Data
    const data: Data = { ...(entry.data as Data) }
    for (const root of roots) {
      liveField(brick, root)
      if (before[root] === undefined) delete data[root]
      else data[root] = before[root]!
    }
    const prints: Prints = Object.fromEntries(Object.entries(entry.prints).filter(([leaf]) => !roots.some((r) => underRoot(leaf, r))))
    Object.assign(prints, (change.printsBefore ?? {}) as Prints)

    const restoredFiles = await untrashFilesOf(ctx, actor.site._id, brick.fields, entry.data as Data, data)
    const checked = stateOf(entry) === 'draft' ? withPublishedOn(schema, entry.brick, data, planDay(schema, entry.publishAt)) : data
    // Held to the check of a save (D101): a draft without a time in mode `draft` (well formed, may be incomplete, D115).
    const mode = stateOf(entry) === 'draft' && entry.publishAt === undefined ? 'draft' : 'patch'
    const { errors, warnings } = await validate(schema, entry.brick, checked, { mode, changed: new Set(roots), ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
    if (errors.length) fail('NOT_UNDOABLE', 'errors.oldVersionNoLongerFitsSchema', undefined, { errors: errors as unknown as Json })
    // An undo of a planned draft is held to the full check, as a save is (D101).
    if (stateOf(entry) === 'draft' && entry.publishAt !== undefined) refuseOnlineErrors(await onlineErrors(ctx, actor.site._id, schema, { brick: entry.brick, data }, planDay(schema, entry.publishAt)))
    // Moving a plan back to a week that was planned again since would hide one of the two.
    await refuseSecondEntry(ctx, actor, entry.brick, brick, data, { self: entry._id, changed: roots, whole: true })
    await checkNewFiles(ctx, actor.site._id, brick.fields, entry.data as Data, data)
    if (stateOf(entry) === 'live') await checkNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before: entry.data as Data, after: data }])
    else if (entry.publishAt !== undefined) await checkNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before: entry.data as Data, after: data }], entry.publishAt)

    await undoSlugs(ctx, actor, entry, brick, roots, data)
    const followed = await followName(ctx, actor, entry, brick, entry.data as Data, data)
    const written = await commitEntry(ctx, {
      actor, entry, fields: brick.fields, roots: rootsWith(roots, brick, followed), data, prints, kind: 'undo', history: recorded(msg('history.undo', { what: change.msg ? (change.msg as HistoryMsg) : change.sentence }), schema), opId: args.opId,
    })
    if (followed) await writeFollowedName(ctx, actor, entry, followed)
    await ctx.db.patch(change._id, { undoneBy: written.change })
    // A draft's warnings say what it lacks after the undo (D116), as a save's do; a live entry's are not shown.
    const result: Json = { entry: entry._id, rev: written.rev, contentRev: written.contentRev, warnings: stateOf(entry) === 'draft' ? warnings as unknown as Json : [], ...(restoredFiles.length ? { restoredFiles: restoredFiles.map((f) => f.name) } : {}) }
    return result
  })
}

// ---- Verlauf (SPEC 4.2): an earlier version of an entry, and going back to it. ----

/**
 * The entry's field values right after `changeId`. Per field, the earliest later change of this entry
 * that touched it gives the value through its `before`; a field no later change touched keeps its
 * current live value. `touched` lists the fields that a later change touched or that wait as unpublished changes
 * (the only ones that can differ). `now` is what the Studio shows: the live values under the unpublished changes.
 */
async function versionOf(ctx: QueryCtx, actor: Actor, entryId: string, changeId: string) {
  const entry = await entryOf(ctx, actor, entryId)
  const id = ctx.db.normalizeId('changes', changeId)
  const change = id ? await ctx.db.get(id) : null
  // A change older than the retention window is gone (SPEC 12): then there is no such version.
  if (!change || change.site !== actor.site._id || change.entry !== entry._id) fail('NOT_FOUND', 'errors.versionNotFound')
  // The index lists the entry's changes oldest first; "later" is what follows the requested one.
  const all = await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()
  const later = all.slice(all.findIndex((c) => c._id === change._id) + 1)
  const data: Data = { ...(entry.data as Data) }
  const touched = new Set<string>()
  for (const c of later) {
    const before = (c.before ?? {}) as Data
    for (const root of c.fields ?? []) {
      if (touched.has(root)) continue
      touched.add(root)
      if (before[root] === undefined) delete data[root]
      else data[root] = before[root]
    }
  }
  const held = await pendingOf(ctx, entry._id)
  for (const root of Object.keys(held?.fields ?? {})) touched.add(root)
  return { entry, change, data, touched: [...touched], now: overlay(entry, held).data }
}

/**
 * What going back to `data` writes: the touched fields whose value differs from now (`null` removes one), without
 * the address (it is fixed), a period's start that is set (P-15: it is fixed too), fields the schema no longer has, and a navigation tree's place fields: a move changes
 * several pages at once, so only the tree moves a page (navigation.move); one page's old place would split a section
 * or nest a page inside its own subpages.
 */
function revertFields(brick: Brick | undefined, touched: string[], data: Data, now: Data): Record<string, Json> {
  const fields: Record<string, Json> = {}
  const tree = brick && treeOf(brick)
  const place = tree ? new Set(treeFields(tree)) : undefined
  const start = repeatsOf(brick)?.start
  for (const root of touched) {
    const field = brick && Object.hasOwn(brick.fields, root) ? brick.fields[root] : undefined
    if (!field || field.retired || field.type === 'slug' || place?.has(root) || (root === start && now[root] !== undefined)) continue
    if (!same(data[root], now[root])) fields[root] = data[root] ?? null
  }
  return fields
}

/** What a revert writes (`revertFields`): `revert` saves exactly these and `versionAt` shows exactly these. */
function revertWrites(schema: Schema, entry: Doc<'entries'>, touched: string[], data: Data, now: Data): Record<string, Json> {
  const brick = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  return revertFields(brick, touched, data, now)
}

/**
 * The entry right after a change (`data`; `fields` names the ones a later change touched), plus `diff`: what going
 * back to it changes, field by field, with now as `before` and that version as `after`. Empty: it is the current
 * version. One answer for the Studio (`versionAt`, shown before the person confirms) and the agent door
 * (`ginko_version_at`), for an actor already known (SPEC 16).
 */
export async function versionAtAs(ctx: QueryCtx, actor: Actor, args: { entry: string; change: string; task?: string | undefined }) {
  const { entry, change, data, touched, now } = await versionOf(ctx, actor, args.entry, args.change)
  const schema = actor.site.schema as Schema
  const brick = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  const fields = revertWrites(schema, entry, touched, data, now)
  const pick = (from: Data) => Object.fromEntries(Object.keys(fields).filter((root) => from[root] !== undefined).map((root) => [root, from[root]!]))
  return { entry: entry._id, change: change._id, at: change.at, data, fields: touched, diff: diffFields(brick?.fields, pick(now), pick(data), schema.locales[0]!, schema.week) }
}

export const versionAt = query({
  args: { site: v.string(), task: v.optional(v.string()), entry: v.string(), change: v.string() },
  handler: async (ctx, args) => versionAtAs(ctx, await actorFor(ctx, args.site), args),
})

const revertArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), change: v.string() }

export const revert = mutation({ args: revertArgs, handler: async (ctx, args) => revertAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * Goes back to the version after `change` as a new, normal save: rights, validation, prints, file
 * references, proposals and undo all apply. Only fields that differ from now are written. Like undo it goes online at
 * once (D60): going back is a repair of what the website shows; those fields leave any unpublished changes.
 */
export async function revertAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof revertArgs>) {
  return idempotent(ctx, actor, args, async () => {
    const { entry, change, data, touched, now } = await versionOf(ctx, actor, args.entry, args.change)
    if (entry.deletedAt) fail('INVALID', 'errors.entryDeletedRestoreFirst')
    const schema = actor.site.schema as Schema
    const brick = brickOf(schema, entry)
    const fields = revertWrites(schema, entry, touched, data, now)
    if (!Object.keys(fields).length) {
      const unchanged: Unchanged = { entry: entry._id, rev: entry.rev, contentRev: actor.site.contentRev, warnings: [] }
      return unchanged
    }
    // Out of the trash before the save, so its file checks pass.
    const restoredFiles = await untrashFilesOf(ctx, actor.site._id, brick.fields, now, { ...now, ...fields })
    const saved = await saveNow(ctx, actor, {
      site: args.site, opId: args.opId, ...(args.task === undefined ? {} : { task: args.task }),
      entry: entry._id, baseRev: entry.rev, fields, publish: true,
    }, msg('history.revert', { when: change.at }))
    // A revert that needs a yes writes nothing, so the files go back to the trash: taking a file out of it is the
    // owner's step (files.restore). The approval then refuses until someone restored the file.
    if ('proposal' in saved) {
      for (const file of restoredFiles) await ctx.db.patch(file.id, { trashedAt: file.trashedAt })
      return saved
    }
    return restoredFiles.length ? { ...saved, restoredFiles: restoredFiles.map((f) => f.name) } : saved
  })
}

// ---- Structural operations (SPEC 4.2): create, remove, restore, move. ----
// They follow the flow of SPEC 4.1 like `save`. The site's counters (`Counters` in lib/lifecycle.ts)
// are changed in memory and written back once at the end.

const plainObject = (value: Json | undefined): Record<string, Json> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}

const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : '')

export { labelOf }

function structuralBrick(schema: Schema, key: string): CollectionBrick {
  const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key] : undefined
  if (!brick || brick.retired) fail('INVALID', 'errors.brickNoLongerEditable')
  if (brick.kind !== 'collection') fail('INVALID', 'errors.brickNotCollection', undefined, { brick: key })
  return brick
}

/** Every row of a brick in order, deleted ones included: their order values stay in use. */
function rowsOf(ctx: QueryCtx, site: Id<'sites'>, brick: string) {
  return ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site).eq('brick', brick)).collect()
}

const stateOf = (entry: Doc<'entries'>) => entry.state ?? 'live'

/** What the UI needs to show an entry's place in its life: deleted, draft, scheduled or live (SPEC 15). */
const lifeStateOf = (entry: Doc<'entries'>): Json => ({
  entry: entry._id, lifeRev: entry.lifeRev, deleted: !!entry.deletedAt, state: stateOf(entry),
  ...(entry.publishAt === undefined ? {} : { publishAt: entry.publishAt }),
})

/**
 * The slugs of one brick and locale that `own` may not take: those of the brick's other entries (removed ones keep
 * theirs until they are deleted for good, old forwarding rows count), and those whose URL a static page or another
 * brick's entry has.
 */
async function slugsTaken(ctx: MutationCtx, actor: Actor, brick: string, locale: Locale, own?: Id<'entries'>) {
  const schema = actor.site.schema as Schema
  const rowsOf = (key: string) => ctx.db.query('slugs').withIndex('by_key', (q) => q.eq('site', actor.site._id).eq('brick', key).eq('locale', locale)).collect()
  const taken = new Set((await rowsOf(brick)).filter((r) => r.entry !== own).map((r) => r.slug))
  const others: Record<string, string[]> = {}
  for (const [key, other] of Object.entries(schema.bricks)) if (key !== brick && other.kind === 'collection' && other.route) others[key] = (await rowsOf(key)).map((r) => r.slug)
  for (const slug of blockedSlugs(schema, brick, locale, others)) taken.add(slug)
  return taken
}

/** The first free slug from `base` in one brick and locale (`slugsTaken`). `own` is the entry the slug is for: its own slug in that locale is free for it. */
async function freeSlug(ctx: MutationCtx, actor: Actor, brick: string, locale: Locale, base: string, own?: Id<'entries'>) {
  const taken = await slugsTaken(ctx, actor, brick, locale, own)
  return uniqueSlug(base, (s) => taken.has(s))
}

/**
 * The first free name from `base` (D96): no other entry of the brick holds it, drafts and the trash included. In a
 * brick with an address field it is also free as the main-language slug, because the two are made together.
 */
async function freeName(ctx: MutationCtx, actor: Actor, brickKey: string, brick: CollectionBrick, base: string, own?: Id<'entries'>) {
  const main = (actor.site.schema as Schema).locales[0]!
  const slugs = slugKeyOf(brick) ? await slugsTaken(ctx, actor, brickKey, main, own) : new Set<string>()
  for (let n = 1; ; n++) {
    const name = numberedName(base, n)
    if (slugs.has(name)) continue
    const holder = await ctx.db.query('entries').withIndex('by_site_brick_name', (q) => q.eq('site', actor.site._id).eq('brick', brickKey).eq('name', name)).first()
    if (!holder || holder._id === own) return name
  }
}

/**
 * A draft's name follows its title until it is fixed (D96): when a save changes the text the name is made from, the
 * name is made again, and the main-language slug with it while that slug is still the name (one set by hand stays).
 * A foreign slug that is still the old main slug was copied from it (`namedFor`), not made from its own text: it
 * follows the main slug too, free in its language. One made from its own text, or set by hand, stays.
 * Writes the slugs into `data`; returns what the caller writes once the save is committed (`writeFollowedName`).
 */
export async function followName(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Brick, before: Data, data: Data) {
  if (entry.kind !== 'item' || entry.nameFixed || stateOf(entry) !== 'draft' || entry.publishAt !== undefined || brick.kind !== 'collection') return undefined
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  if (entry.name !== undefined && nameSource(brick, data, main) === nameSource(brick, before, main)) return undefined
  const name = await freeName(ctx, actor, entry.brick, brick, nameBase(entry.brick, brick, data, main), entry._id)
  const slugKey = slugKeyOf(brick)
  const slugs: Record<string, string> = {}
  if (slugKey !== undefined) {
    const own = plainObject(data[slugKey])
    const was = textOf(own[main])
    if (was === entry.name && was !== name) {
      slugs[main] = name
      const from = plainObject(data[(brick.fields[slugKey] as { from: string }).from])
      for (const locale of schema.locales) {
        if (locale === main || textOf(own[locale]) !== was || slugify(textOf(from[locale])) === was) continue
        slugs[locale] = await freeSlug(ctx, actor, entry.brick, locale, name, entry._id)
      }
      data[slugKey] = { ...own, ...slugs }
    }
  }
  if (name === entry.name && !Object.keys(slugs).length) return undefined
  return { name, slugs }
}

/** The roots a write commits: `roots`, plus the address field when `followName` moved a slug, so its revision and the change row carry it. */
export function rootsWith(roots: string[], brick: Brick, followed: { slugs: Record<string, string> } | undefined): string[] {
  const slugKey = slugKeyOf(brick)
  return followed && slugKey !== undefined && Object.keys(followed.slugs).length && !roots.includes(slugKey) ? [...roots, slugKey] : roots
}

/** Writes what `followName` made: the name, and each followed slug row in place (a draft has no address online, so no old row stays). */
export async function writeFollowedName(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, followed: { name: string; slugs: Record<string, string> }) {
  await ctx.db.patch(entry._id, { name: followed.name })
  const rows = (await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()).filter((r) => !r.old)
  for (const [locale, slug] of Object.entries(followed.slugs)) {
    const row = rows.find((r) => r.locale === locale)
    if (row) await ctx.db.patch(row._id, { slug })
    else await ctx.db.insert('slugs', { site: actor.site._id, brick: entry.brick, locale, slug, entry: entry._id })
  }
}

/**
 * The name and slugs of a new entry (SPEC 2.2, D96): the name from the slug's source text in the main language (or
 * from `listing.title`), free as a name and as the main slug, which is the same text; a foreign slug from its own
 * text, unique in the brick and locale. A missing foreign value takes the main-language slug of the same entry until
 * the translated title is saved (`foreignSlugs`).
 */
async function namedFor(ctx: MutationCtx, actor: Actor, brickKey: string, brick: CollectionBrick, data: Data) {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const name = await freeName(ctx, actor, brickKey, brick, nameBase(brickKey, brick, data, main))
  const out: Data = { ...data }
  const rows: { locale: string; slug: string }[] = []
  const slugKey = slugKeyOf(brick)
  if (slugKey !== undefined) {
    const from = plainObject(data[(brick.fields[slugKey] as { from: string }).from])
    const bases = slugBases(schema.locales, Object.fromEntries(schema.locales.map((locale) => [locale, textOf(from[locale])])), name)
    const made: Record<string, string> = { [main]: name }
    for (const locale of schema.locales) if (locale !== main) made[locale] = await freeSlug(ctx, actor, brickKey, locale, bases[locale] ?? name)
    out[slugKey] = made
    for (const [locale, slug] of Object.entries(made)) rows.push({ locale, slug })
  }
  return { name, data: out, slugs: rows }
}

/**
 * A foreign address comes from the translated title (SPEC 2.2, decisions.md): an entry made in the main language has
 * the main slug in every other language. While the entry has no page in `locale`, a new title there makes its slug
 * there anew; once the page is online, its address stays. The main slug never changes. Writes into `data` and returns
 * the new slugs, whose rows the caller moves once the save is written.
 */
async function foreignSlugs(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Schema['bricks'][string], locale: Locale, before: Data, data: Data) {
  const schema = actor.site.schema as Schema
  const made: { key: string; slug: string }[] = []
  if (brick.kind !== 'collection' || !brick.route?.[locale]) return made
  if (urlsFor(schema, entry.brick, brick, { id: entry._id, data: before, prints: entry.prints as Prints })[locale]) return made
  for (const [key, field] of Object.entries(brick.fields)) {
    if (field.type !== 'slug' || field.retired) continue
    const from = Object.hasOwn(brick.fields, field.from) ? brick.fields[field.from]! : undefined
    if (!from || from.retired || !isTranslatable(from)) continue
    const title = textOf(plainObject(data[field.from])[locale])
    if (!title || title === textOf(plainObject(before[field.from])[locale])) continue
    const base = slugify(title)
    if (!base) continue
    const slug = await freeSlug(ctx, actor, entry.brick, locale, base, entry._id)
    if (slug === plainObject(data[key])[locale]) continue
    data[key] = { ...plainObject(data[key]), [locale]: slug }
    made.push({ key, slug })
  }
  return made
}

/**
 * Room for one more live entry in a collection (SPEC 4.2 create). Returns the expired entries
 * to remove first, oldest order first; fails when the collection is full and nothing expired.
 */
function roomPlan(actor: Actor, brick: CollectionBrick, rows: Doc<'entries'>[]): Doc<'entries'>[] {
  const live = rows.filter((r) => !r.deletedAt)
  // A brick with `repeats` has no max: one entry per period (rule 1) is its limit.
  if (brick.max === undefined || live.length < brick.max) return []
  const need = live.length - brick.max + 1
  const schema = actor.site.schema as Schema
  const today = todayIn(schema.timeZone)
  // A draft is never expired: it is not published yet (SPEC 15). It still takes a place in `max`.
  const expired = deletesEnded(brick) ? live.filter((r) => r.state !== 'draft' && !shownOn(brick as Brick, r.data, today, schema.week)) : []
  if (expired.length < need) fail('INVALID', 'errors.collectionFull', { max: brick.max }, { max: brick.max })
  return expired.slice(0, need)
}

const createArgs = {
  site: v.string(),
  opId: v.string(),
  task: v.optional(v.string()),
  brick: v.string(),
  /** Stored-format values of the whole entry; list rows carry their `_id`s. Slugs are set by the server. */
  data: v.record(v.string(), v.any()),
  /**
   * Only for a collection with `drafts` (SPEC 15). Absent: a draft. `{}`: live at once.
   * `{ at }`: a draft that goes online at `at` (ms). Ignored for a collection without `drafts`.
   */
  publish: v.optional(v.object({ at: v.optional(v.number()) })),
}

export const create = mutation({ args: createArgs, handler: async (ctx, args) => createAs(ctx, await actorFor(ctx, args.site), args) })

/** `create` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function createAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof createArgs>, opts: { copy?: boolean; inner?: true } = {}) {
  // `inner`: a door that runs inside its own repeated-op step (`savePeriod`) creates without a second one.
  const run = async () => {
    const schema = actor.site.schema as Schema
    const brick = structuralBrick(schema, args.brick)
    // A create task that lists `fields` writes only those (`authorize`); a copy carries over what the entry already holds.
    authorize(actor, schema, { task: args.task, brick: args.brick, kind: 'create', ...(opts.copy ? {} : { fields: Object.keys(args.data), values: args.data as Record<string, Json> }) })

    // Retired fields are not writable (SPEC 4.1 step 3); validation skips them, so reject them here.
    for (const key of Object.keys(args.data)) liveField(brick, key)
    const slugged = await namedFor(ctx, actor, args.brick, brick, args.data as Data)
    // A new entry is a draft (SPEC 15); only `publish: {}` puts it live at once. "Show me first" asks to go online.
    const publish = args.publish ?? (actor.forceProposal ? {} : undefined)
    const lateAt = lapsed(actor, publish?.at)
    const draft = publish === undefined || (publish.at !== undefined && !lateAt)
    const at = draft ? publish?.at : undefined
    // Checked before anything reads it as a day (`planDay`) and before anything is written, so a late failure (apply
    // of a proposal) leaves no half-done removal behind.
    if (at !== undefined) checkFuture(at)
    // Online at once, an empty `publishedOn` field holds the site's day; a draft's is filled when it goes online, and
    // counts as filled for the check (D108).
    const data = draft ? slugged.data : withPublishedOn(schema, args.brick, slugged.data)
    // Translations sent with a new entry are fresh: every foreign leaf gets the print of its main value.
    const prints = nextPrints({ fields: brick.fields, roots: Object.keys(brick.fields), before: {}, after: data, prints: {}, main: schema.locales[0]!, confirm: undefined })
    // A draft without a time may be incomplete, not badly formed (D115, mode `draft`), and what it lacks comes back as
    // warnings. Online at once or planned, it is checked in full.
    const { errors, warnings } = await validate(schema, args.brick, withPublishedOn(schema, args.brick, data, planDay(schema, at)), { mode: draft && at === undefined ? 'draft' : 'create', ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
    if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
    await refuseSecondEntry(ctx, actor, args.brick, brick, data)

    const rows = await rowsOf(ctx, actor.site._id, args.brick)
    const removing = roomPlan(actor, brick, rows)
    const c = countersOf(actor.site)
    if (c.entryCount - removing.length >= BUDGET.entries) fail('TOO_LARGE', 'errors.siteEntryLimitReached')
    const size = entryBytes(data, prints)
    if (size > BUDGET.entryBytes) fail('TOO_LARGE', 'errors.entryTooLarge', overBudget(size, BUDGET.entryBytes))
    if (c.bytes + size > BUDGET.siteBytes) fail('TOO_LARGE', 'errors.siteStorageLimitReached', overBudget(c.bytes + size, BUDGET.siteBytes))
    const trees = await treesOf(brick.fields, data)
    if (c.treeBytes + trees.bytes > BUDGET.treeBytes) fail('TOO_LARGE', 'errors.entryTooComplex')
    const files = fileIdsOf(brick.fields, data, { isUploadId: uploadIdsOf(ctx) })
    await checkFiles(ctx, actor.site._id, files, fileIdsOf(brick.fields, data, { only: 'image' }))

    // A plain draft is not live; a live or scheduled entry is (SPEC 17).
    if (await needsProposal(ctx, actor, 'create', args.task, args.brick, { state: draft && at === undefined ? 'draft' : 'live' })) {
      // A proposal that would go live with a broken link is refused now, not only when approved. The entry does not exist yet: it joins the link check under a temporary id.
      if (!draft || at !== undefined) await checkNewLinks(ctx, actor.site, [{ entry: { _id: 'proposed' as Id<'entries'>, brick: args.brick }, fields: brick.fields, before: {}, after: data, isNew: true }], at)
      return await propose(ctx, actor, {
        // A copy keeps its flag, so applying the proposal skips the fields check like the direct write.
        op: 'create', brick: args.brick, args: { ...args, ...(publish ? { publish } : {}), ...(opts.copy ? { copy: true } : {}) } as unknown as Json, base: {}, after: data as Json,
        ...recorded(msg('history.createProposal', { title: labelOf(schema, args.brick, data) }), schema),
      })
    }

    for (const expired of removing) {
      await softRemove(ctx, c, expired, args.opId, SYSTEM, recorded(msg('history.expiredRemoved', { title: labelOf(schema, args.brick, expired.data) }), schema))
    }
    const order = newOrder(brick, rows.map((r) => r.order))
    const entry = await ctx.db.insert('entries', {
      site: actor.site._id, brick: args.brick, kind: 'item', order, data, rev: 1,
      fieldRevs: Object.fromEntries(Object.keys(brick.fields).map((name) => [name, 1])), lifeRev: 1, prints, bytes: size, treeBytes: trees.bytes,
      // A draft's `contentAt` is set again when it goes live.
      contentAt: Date.now(),
      ...(draft ? { state: 'draft' as const } : {}),
      // Online or planned from the start, the name is fixed at once (D96).
      name: slugged.name, ...(!draft || at !== undefined ? { nameFixed: true as const } : {}),
      // Staff always create through a create task, and may change what they created with it later (`authorize`).
      ...(actor.role === 'staff' ? { createdBy: actor.user.id } : {}),
    })
    await putTrees(ctx, actor.site._id, entry, trees.json)
    if (at !== undefined) await ctx.db.patch(entry, { publishAt: at, publishBy: actor.user.id, publishJob: await ctx.scheduler.runAt(at, internal.entries.publishDue, { entry, at }) })
    for (const row of slugged.slugs) {
      await ctx.db.insert('slugs', { site: actor.site._id, brick: args.brick, locale: row.locale, slug: row.slug, entry })
    }
    // A live or scheduled entry puts its links online; checked after the insert so its own URL is known (a failure undoes the whole create).
    if (!draft || at !== undefined) await checkNewLinks(ctx, actor.site, [{ entry: (await ctx.db.get(entry))!, fields: brick.fields, before: {}, after: data }], at)
    c.entryCount += 1
    c.bytes += size
    c.treeBytes += trees.bytes
    if (!draft) c.contentRev += 1
    const label = labelOf(schema, args.brick, data)
    const change = await ctx.db.insert('changes', {
      site: actor.site._id, entry, brick: args.brick, ...byOf(actor), opId: args.opId, kind: 'create',
      ...recorded(!draft ? (lateAt ? msg('history.publishedLate', { title: label }) : msg('history.created', { title: label })) : at === undefined ? msg('history.draftCreated', { title: label }) : msg('history.draftCreatedScheduled', { title: label, at }), schema),
      after: data, entryRev: 1, contentRev: c.contentRev, at: Date.now(),
    })
    await syncEntryRefs(ctx, actor.site._id, entry, await entryUses(ctx, brick.fields, data, schema.locales))
    if (files.size) await syncFileRefs(ctx, actor.site._id, 'change', change, files)
    await writeCounters(ctx, actor.site._id, c)

    // What the other languages show of the new entry (the Studio's message after saving); a draft is not on the website.
    const translation = draft ? [] : translationNotes(schema, args.brick, { _id: entry, data, prints }, {}, Object.keys(brick.fields))
    return { entry, rev: 1, contentRev: c.contentRev, state: draft ? 'draft' : 'live', ...(at === undefined ? {} : { publishAt: at }), translation, warnings: warnings as unknown as Json }
  }
  return opts.inner ? await run() : await idempotent(ctx, actor, args, run)
}

// ---- One entry per period (`repeats`, rule 3): a period task names no entry; the server finds or makes it. ----

/** A person in a sentence ("{who} hat …"), as the Studio writes them; none for the reader, the platform or a nameless member. */
const nameOf = (who: Who) => ('email' in who ? (who.name ? `${who.name} (${who.email})` : who.email) : 'name' in who && who.name ? who.name : undefined)

const savePeriodArgs = {
  site: v.string(),
  opId: v.string(),
  /** The period task (`brick.id`, a task with `period: 'current' | 'next'`). */
  task: v.string(),
  /**
   * The first day of the period the sheet showed (`YYYY-MM-DD`). When the task's period at the time of the save is
   * another (the period turned while the sheet was open), nothing is written (ruling P1 after Part A).
   */
  period: v.string(),
  /** Root field → value in storage format. Never the start: the period gives it. */
  fields: v.record(v.string(), v.any()),
  /**
   * What the sheet showed: the period's entry with its rev and its life state (`lifeRev`), or null for none. Anything
   * else found writes nothing (P-4: an unpublish moves no field rev, so only `lifeRev` tells that it went offline).
   */
  seen: v.union(v.null(), v.object({ entry: v.string(), rev: v.number(), lifeRev: v.number() })),
}

export const savePeriod = mutation({ args: savePeriodArgs, handler: async (ctx, args) => savePeriodAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * The press's arguments; a request made through a period task (state E) stores them as they are, with `baseRev`, the
 * rev the freshness check of a request reads. Its `period` lets the yes tell that the period is over (rule 6).
 */
type PeriodRequest = ObjectType<typeof savePeriodArgs> & { baseRev?: number }

/**
 * Whether a request's stored arguments came from a period task: its yes runs `savePeriodAs` again. It tells by `period`,
 * which every press sends too: that holds because only requests store their arguments (a press is never stored).
 */
export const isPeriodRequest = (args: unknown): args is PeriodRequest => requestPeriod(args) !== undefined

/** `savePeriod` for an actor already known: the signed-in person, or the author of a request at its yes. */
export async function savePeriodAs(ctx: MutationCtx, actor: Actor, args: PeriodRequest) {
  if (args.seen) checkRev(args.seen.rev)
  return idempotent(ctx, actor, args, () => savePeriodNow(ctx, actor, args))
}

async function savePeriodNow(ctx: MutationCtx, actor: Actor, args: PeriodRequest) {
  const schema = actor.site.schema as Schema
  const { brickKey, brick, repeats, task } = periodTaskOf(schema, args.task)
  if (actor.role === 'staff' && !actor.grants.includes(args.task)) fail('FORBIDDEN', 'errors.notYourTask')
  // A day inside a week is a bad call, not a turned week (P-13): only a period's first day can be one the sheet showed.
  if (!isDate(args.period) || !isPeriodStart(schema.week, args.period)) fail('INVALID', 'errors.dayInvalid')
  // The period gives the start: a call that sends one is refused, the right one too.
  if (Object.hasOwn(args.fields, repeats.start)) fail('INVALID', 'errors.periodStartFixed', undefined, { field: repeats.start })
  const allowed = periodFields(brick, repeats, task)
  if (Object.keys(args.fields).some((key) => !allowed.includes(key))) fail('FORBIDDEN', 'errors.notYourTask')
  // Read at the time of the save, so a sheet opened before midnight (or before the weekend rule) cannot write the old week.
  const period = periodOfTask(schema, repeats, task)
  const { params, days } = periodParams(period)
  /** A conflict's details: the row the server found with its life state (the sheet's next `seen`), and the plain days of the period that runs now. */
  const found = (row: Doc<'entries'>) => ({ ...(current(row) as Record<string, Json>), lifeRev: row.lifeRev, ...days })
  /** The same with who last wrote the row (made, saved or removed it), for the sheet's "{name} hat diese Woche …". */
  const lastBy = async (row: Doc<'entries'>) => {
    const last = await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', row._id)).order('desc').first()
    return last ? await (await labeler(ctx, actor)).who(last.actor) : undefined
  }
  const foundBy = async (row: Doc<'entries'>) => {
    const who = await lastBy(row)
    return { ...found(row), ...(who ? { who: who as Json } : {}) }
  }
  // The period the sheet showed is over (ruling P1): a press gets the conflict that says so; the yes to a request after
  // its period is over is stale (rule 6).
  if (args.period !== period.start) {
    if (actor.approvedBy) fail('INVALID', 'history.staleTimeGone')
    fail('CHANGED_SINCE', 'errors.periodTurned', params, days)
  }

  let entry: Doc<'entries'> | undefined
  if (args.seen) {
    const row = await entryOf(ctx, actor, args.seen.entry)
    const start = row.brick === brickKey ? periodStartOf(schema, repeats, row) : undefined
    // An entry of a later period is never this task's (number 3); one of an earlier period means the period turned.
    if (start === undefined || start > period.start) fail('FORBIDDEN', 'errors.notYourTask')
    if (start < period.start) fail('CHANGED_SINCE', 'errors.periodTurned', params, found(row))
    if (row.deletedAt) fail('CHANGED_SINCE', 'errors.periodEntryRemoved', params, await foundBy(row))
    // Taken offline since the sheet showed it (P-4): the press would put the week online again unseen. One that went
    // online meanwhile is what the press wanted; at the yes of a request the person who says yes decides.
    if (!actor.approvedBy && stateOf(row) === 'draft' && row.lifeRev !== args.seen.lifeRev) {
      const who = await lastBy(row)
      const name = who ? nameOf(who) : undefined
      fail('CHANGED_SINCE', 'errors.periodOffline', { named: name ? 'yes' : 'no', who: name ?? '' }, { ...found(row), ...(who ? { who: who as Json } : {}) })
    }
    entry = row
  } else {
    const taken = (await rowsOf(ctx, actor.site._id, brickKey)).find((r) => !r.deletedAt && periodStartOf(schema, repeats, r) === period.start)
    // A press gets the conflict (the sheet loads that entry); at the yes of a request there is no sheet, so the request is
    // stale with the sentence of rule 1 (rule 6), which a refusal gives and a conflict does not (`reasonOf`).
    if (taken) fail(actor.approvedBy ? 'INVALID' : 'CHANGED_SINCE', 'errors.periodTaken', params, actor.approvedBy ? found(taken) : await foundBy(taken))
  }

  // A press always puts its period online, so it counts as touching live content.
  if (await needsProposal(ctx, actor, entry ? 'save' : 'create', args.task, brickKey, { state: 'live' })) return await askForPeriod(ctx, actor, { args, brickKey, brick, repeats, period, entry })
  const door: Actor = { ...actor, periodDoor: true }
  if (!entry) return await createAs(ctx, door, { site: args.site, opId: args.opId, task: args.task, brick: brickKey, data: { ...args.fields, [repeats.start]: period.start }, publish: {} }, { inner: true })
  const saved = await saveNow(ctx, door, { site: args.site, opId: args.opId, task: args.task, entry: entry._id, baseRev: args.seen!.rev, fields: args.fields, publish: true })
  // State C: the press saves a draft and puts it online.
  const after = (await ctx.db.get(entry._id))!
  if (stateOf(after) !== 'draft') return saved
  return await publishAs(ctx, door, { site: args.site, opId: args.opId, task: args.task, entry: entry._id, lifeRev: after.lifeRev }, { inner: true })
}

/**
 * A press that needs a yes (state E): checked as the write would be, then one request per person, task and period. A
 * second press replaces the person's own waiting one, so the yes never puts older values online.
 */
async function askForPeriod(ctx: MutationCtx, actor: Actor, p: { args: PeriodRequest; brickKey: string; brick: Brick; repeats: Repeats; period: Period; entry?: Doc<'entries'> }) {
  const schema = actor.site.schema as Schema
  const before = (p.entry?.data ?? {}) as Data
  const data: Data = { ...before, ...p.args.fields, [p.repeats.start]: p.period.start }
  const { errors } = await validate(schema, p.brickKey, data, { mode: p.entry ? 'patch' : 'create', ...(await lookupsFor(ctx, actor.site._id, p.brick.fields, data)) })
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
  const own = await ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => q.eq('site', actor.site._id).eq('author', actor.user.id).eq('status', 'open')).take(100)
  for (const old of own) {
    if (isPeriodRequest(old.args) && old.args.task === p.args.task && old.args.period === p.period.start) await ctx.db.patch(old._id, { status: 'withdrawn', decidedBy: actor.user.id, decidedAt: Date.now(), release: undefined })
  }
  const roots = Object.keys(p.args.fields)
  const pick = (d: Data) => Object.fromEntries(roots.filter((r) => d[r] !== undefined).map((r) => [r, d[r]!]))
  const request: PeriodRequest = { ...p.args, ...(p.args.seen ? { baseRev: p.args.seen.rev } : {}) }
  if (!p.entry) {
    return await propose(ctx, actor, {
      op: 'create', brick: p.brickKey, args: request as unknown as Json, base: {}, after: data as Json,
      ...recorded(msg('history.createProposal', { title: labelOf(schema, p.brickKey, data) }), schema),
    })
  }
  const entry = p.entry
  return await propose(ctx, actor, {
    op: 'save', brick: p.brickKey, entry: entry._id, args: request as unknown as Json,
    base: { rev: entry.rev, fieldRevs: Object.fromEntries(roots.map((r) => [r, entry.fieldRevs[r] ?? 0])) },
    before: pick(before) as Json, after: pick(data) as Json, ...recorded(saveMsg(schema, p.brick, entry, roots, data, false), schema),
  })
}

// ---- Duplicate (SPEC 4.2): a new entry made with the normal create path. ----

const duplicateArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string() }

/** The same row `_id` for the same operation, so a retry with the same `opId` sends the same data and is replayed. */
const rowIdFor = (opId: string, path: string) => sha256(`${opId}:${path}`).slice(0, 10)

/** List rows of the copy get their own `_id`s, so the two entries share no row identity (history, translation prints). */
function withNewRowIds(field: Field, value: Json, path: string, opId: string): Json {
  if (field.type !== 'list' || !Array.isArray(value)) return value
  return value.map((row, i) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return row
    const out: Record<string, Json> = { ...row, _id: rowIdFor(opId, `${path}.${i}`) }
    for (const [key, inner] of Object.entries(field.of)) if (out[key] !== undefined) out[key] = withNewRowIds(inner, out[key]!, `${path}.${i}.${key}`, opId)
    return out
  })
}

/** The copy's label in that text's language ("Weinabend (Kopie)", "Wine evening (copy)"); English for a language the catalog lacks. */
const copyText = (text: string, locale: string) => t(isLocale(locale) ? locale : 'en', 'content.copyOf', { text })

/** The copy mark after every text of the value, or the value as it is when one of them would then be too long. `main` is the language of a plain text. */
function withCopySuffix(field: Field, value: Json, main: string): Json {
  const texts: [string, Json][] = typeof value === 'string' ? [[main, value]] : Object.entries(plainObject(value))
  const max = effectiveMax(field)
  const marked = texts.map(([locale, text]) => [locale, typeof text === 'string' && text !== '' ? copyText(text, locale) : text] as const)
  if (marked.some(([, text]) => typeof text === 'string' && [...text].length > max)) return value
  return typeof value === 'string' ? marked[0]![1] : Object.fromEntries(marked)
}

/**
 * The data of the copy: live fields only; slugs left out (create makes new, free ones from their source,
 * so "Wildwoche (Kopie)" becomes `wildwoche-kopie`, then `wildwoche-kopie-2`). The copy mark goes on the field that
 * names an entry (`listing.title`) when it is a text or longtext field (a date title stays a date), and on the text a
 * slug is made from.
 */
function copyOf(brick: CollectionBrick, data: Data, opId: string, main: string): Data {
  // A period's start stays behind (P-14): the copy is a draft without a week, and the editor asks for one.
  const start = brick.repeats?.start
  const slugSources = new Set(Object.values(brick.fields).flatMap((field) => (field.type === 'slug' && !field.retired ? [field.from] : [])))
  const label = brick.listing.title
  const out: Data = {}
  for (const [name, field] of Object.entries(brick.fields)) {
    if (field.retired || field.type === 'slug' || name === start || data[name] === undefined) continue
    const value = withNewRowIds(field, data[name]!, name, opId)
    const marked = (name === label && (field.type === 'text' || field.type === 'longtext')) || (field.type === 'text' && slugSources.has(name))
    out[name] = marked ? withCopySuffix(field, value, main) : value
  }
  return out
}

export const duplicate = mutation({ args: duplicateArgs, handler: async (ctx, args) => duplicateAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * Creates a copy of an entry. Rights, limits, checks, file references and the approval policy are
 * those of `create`; the copy is a draft. Staff names the create task.
 */
export async function duplicateAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof duplicateArgs>) {
  const entry = await entryOf(ctx, actor, args.entry)
  const schema = actor.site.schema as Schema
  const brick = structuralBrick(schema, entry.brick)
  authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'create' })
  if (entry.deletedAt) fail('INVALID', 'errors.removedEntryCannotCopy')
  return createAs(ctx, actor, {
    site: args.site, opId: args.opId, ...(args.task === undefined ? {} : { task: args.task }),
    brick: entry.brick, data: copyOf(brick, entry.data as Data, args.opId, schema.locales[0]!),
  }, { copy: true })
}

const removeArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() }

export const remove = mutation({ args: removeArgs, handler: async (ctx, args) => removeAs(ctx, await actorFor(ctx, args.site), args) })

/** `remove` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function removeAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof removeArgs>) {
  checkRev(args.lifeRev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    structuralBrick(schema, entry.brick)
    authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'remove' })
    if (entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))

    const label = labelOf(schema, entry.brick, entry.data as Data)
    if (await needsProposal(ctx, actor, 'remove', args.task, entry.brick, entry)) {
      return await propose(ctx, actor, {
        op: 'remove', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev: entry.lifeRev },
        before: entry.data as Json, ...recorded(msg('history.removeProposal', { title: label }), schema),
      })
    }

    const c = countersOf(actor.site)
    await softRemove(ctx, c, entry, args.opId, byOf(actor), recorded(msg('history.removed', { title: label }), schema))
    await writeCounters(ctx, actor.site._id, c)
    // The new lifeRev lets the UI undo this at once (restore after remove, remove after restore).
    return { entry: entry._id, contentRev: c.contentRev, lifeRev: entry.lifeRev + 1 }
  })
}

export const restore = mutation({
  args: { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    checkRev(args.lifeRev)
    return idempotent(ctx, actor, args, async () => {
      const entry = await entryOf(ctx, actor, args.entry)
      const schema = actor.site.schema as Schema
      const brick = structuralBrick(schema, entry.brick)
      // Restoring belongs to the remove task (SPEC 2.7: restore is part of remove).
      authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'remove' })
      refuseDirectWrite(actor, entry.brick, args.task)
      if (!entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))

      const rows = await rowsOf(ctx, actor.site._id, entry.brick)
      const live = rows.filter((r) => !r.deletedAt).length
      if (brick.max !== undefined && live >= brick.max) fail('INVALID', 'errors.collectionFull', { max: brick.max }, { max: brick.max })
      // A plan whose week was planned again while it was in the trash would hide one of the two.
      await refuseSecondEntry(ctx, actor, entry.brick, brick, entry.data as Data, { whole: true })
      const c = countersOf(actor.site)
      if (c.entryCount >= BUDGET.entries) fail('TOO_LARGE', 'errors.siteEntryLimitReached')
      // The trash does not count toward the site's budget, so a restore needs room for the entry again.
      if (c.bytes + entry.bytes > BUDGET.siteBytes) fail('TOO_LARGE', 'errors.restoreNoRoom', { limit: sizeText(BUDGET.siteBytes) })
      // The trash keeps no trees: they are made again.
      const trees = await treesOf(brick.fields, entry.data as Data)
      if (c.treeBytes + trees.bytes > BUDGET.treeBytes) fail('TOO_LARGE', 'errors.entryTooComplex')

      const order = newOrder(brick, rows.map((r) => r.order))
      const now = Date.now()
      await ctx.db.patch(entry._id, { deletedAt: undefined, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, order, treeBytes: trees.bytes })
      await putTrees(ctx, actor.site._id, entry._id, trees.json)
      const label = labelOf(schema, entry.brick, entry.data as Data)
      // An entry that was online comes back online only when it passes the full check and its links lead somewhere
      // (D109): a field may have become required, or a target removed, while it was in the trash. Else it comes back
      // as a draft and the history says why. Checked after `deletedAt` is cleared, so its own address counts.
      let history = msg('history.restored', { title: label })
      let online = entry.state !== 'draft'
      if (online) {
        // Restore fills no `publishedOn`: the entry was online before, and today would be a wrong date on it (D109).
        const invalid = await onlineErrors(ctx, actor.site._id, schema, entry, false)
        const broken = invalid.length ? undefined : await brokenNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before: {}, after: entry.data as Data }])
        if (invalid.length) history = msg('history.restoredAsDraftInvalid', { title: label, ...failedFields(schema, entry.brick, invalid) })
        else if (broken) history = msg('history.restoredAsDraftBrokenLink', { title: label, link: broken.href })
        online = !invalid.length && !broken
      }
      // A live entry is online again: its name no longer follows the title (D96), also for one removed before names were fixed.
      if (online) await ctx.db.patch(entry._id, { contentAt: now, ...nameFixedFor(entry) })
      else if (entry.state !== 'draft') await ctx.db.patch(entry._id, { state: 'draft' })
      c.entryCount += 1
      c.bytes += entry.bytes
      c.trashBytes -= entry.bytes
      c.treeBytes += trees.bytes
      // A restored draft stays out of the bundle (its schedule went with the removal).
      if (online) c.contentRev += 1
      await ctx.db.insert('changes', {
        site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'restore',
        ...recorded(history, schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: now,
      })
      await writeCounters(ctx, actor.site._id, c)
      // The new lifeRev lets the UI undo this at once (restore after remove, remove after restore).
      return { entry: entry._id, contentRev: c.contentRev, lifeRev: entry.lifeRev + 1 }
    })
  },
})

/**
 * Deletes a removed entry for good now, as retention does after 30 days (lib/lifecycle purgeEntry): its slugs, file
 * references, trees and the row. Its change rows stay, with their old values, as long as retention keeps them. Owners
 * and admins only, because it cannot be undone; the agent door has no tool for it.
 */
export const purge = mutation({
  args: { site: v.string(), opId: v.string(), entry: v.string(), lifeRev: v.number() },
  handler: async (ctx, args): Promise<Json> => {
    const actor = await actorFor(ctx, args.site)
    if (actor.role === 'staff') fail('FORBIDDEN', 'errors.purgeOwnersOnly')
    checkRev(args.lifeRev)
    return idempotent(ctx, actor, args, async () => {
      const entry = await entryOf(ctx, actor, args.entry)
      if (!entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
      const schema = actor.site.schema as Schema
      const c = countersOf(actor.site)
      await purgeEntry(ctx, c, entry)
      await ctx.db.insert('changes', {
        site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'purge',
        ...recorded(msg('history.purged', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
      })
      await writeCounters(ctx, actor.site._id, c)
      const result: Json = { entry: entry._id }
      return result
    })
  },
})

// ---- Drafts (SPEC 15): publish, unpublish and the scheduled publishDue. ----

const YEAR = 365 * 24 * 60 * 60 * 1000

/** A publish time must lie in the future and at most one year ahead. */
export function checkFuture(at: number) {
  const now = Date.now()
  if (!Number.isFinite(at) || !Number.isInteger(at)) fail('INVALID', 'errors.timeInvalid')
  if (at <= now) fail('INVALID', 'errors.timeMustBeFuture')
  if (at > now + YEAR) fail('INVALID', 'errors.timeTooFarAhead')
}

/**
 * A proposal that asked for a publish time is approved after that time: the approval publishes at once, it does not
 * refuse (the author cannot send it again, and the approver did not choose the time). Only an approved proposal being
 * applied (`approvedBy`) gets this; a person's own call with a past time is still refused by `checkFuture`.
 */
function lapsed(actor: Actor, at: number | undefined): boolean {
  return actor.approvedBy !== undefined && at !== undefined && at <= Date.now()
}

async function cancelJob(ctx: MutationCtx, entry: Doc<'entries'>) {
  if (entry.publishJob) await ctx.scheduler.cancel(entry.publishJob)
}

/** Planned or online, an item's name no longer follows its title (D96). */
const nameFixedFor = (entry: Doc<'entries'>) => (entry.kind === 'item' ? { nameFixed: true as const } : {})

type Issue = ValidationResult['errors'][number]

/**
 * The full check of a draft that goes online or gets a time (D101): every rule of the schema, as a create runs it.
 * A draft may hold what a create refuses (a draft without a time may be incomplete, D115; an import keeps
 * what fits the shape; a referenced entry was removed since; a field became required), so passing as a draft says
 * nothing about going online. The field errors; empty: it passes.
 * `publishedOn`: the day an empty `publishedOn` field gets on the way online, so it counts as filled (D108); `false`
 * where nothing fills it (a restore, D109), so an empty required date fails.
 */
async function onlineErrors(ctx: QueryCtx, site: Id<'sites'>, schema: Schema, entry: { brick: string; data: unknown }, publishedOn: string | false): Promise<Issue[]> {
  const fields = structuralBrick(schema, entry.brick).fields
  const data = publishedOn === false ? entry.data as Data : withPublishedOn(schema, entry.brick, entry.data as Data, publishedOn)
  return (await validate(schema, entry.brick, data, { mode: 'create', ...(await lookupsFor(ctx, site, fields, data)) })).errors
}

/** Refuses a write with the field errors of `onlineErrors`, as the form shows them. */
function refuseOnlineErrors(errors: Issue[]) {
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
}

/** The fields of the errors, by their label in each language: what the history names when a plan stopped. */
function failedFields(schema: Schema, brickKey: string, errors: Issue[]): { fields: Label; count: number } {
  const brick = structuralBrick(schema, brickKey)
  const main = schema.locales[0]!
  const roots = [...new Set(errors.map((e) => rootOf(e.path)).filter((r) => Object.hasOwn(brick.fields, r)))]
  return { fields: Object.fromEntries(schema.locales.map((l) => [l, roots.map((r) => labelIn(brick.fields[r]!.label, l, main)).join(', ')])), count: roots.length }
}

/**
 * A plan takes the entry as the person last saw it (D105): content saved after `rev` (the rev the form was opened or
 * last saved with) refuses the plan, naming who changed what, as a save's conflict does. A move (the order, a place in
 * a navigation tree) changes no content and refuses nothing.
 */
async function refuseChangedSince(ctx: QueryCtx, actor: Actor, entry: Doc<'entries'>, rev: number) {
  const brick = structuralBrick(actor.site.schema as Schema, entry.brick)
  const tree = treeOf(brick)
  const place = new Set<string>(tree ? treeFields(tree) : [])
  const conflicts = Object.keys(brick.fields).filter((root) => !place.has(root) && (entry.fieldRevs[root] ?? 0) > rev)
  if (conflicts.length) fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhile', undefined, { ...(current(entry) as object), conflicts, by: await conflictAuthors(ctx, actor, entry, conflicts, rev, null) })
}

/**
 * Draft → live: state, no schedule, `contentAt`, lifeRev+1, contentRev+1 and one 'publish' change. An empty
 * `publishedOn` field gets the site's day in the same write, with its field revision, and the change names it (D108).
 * Shared by `publishAs` and `publishDue`.
 */
async function goLive(ctx: MutationCtx, schema: Schema, c: Counters, entry: Doc<'entries'>, by: By, opId: string, history: Recorded, now = Date.now()) {
  await cancelJob(ctx, entry)
  const rev = entry.rev + 1
  const data = entry.data as Data
  const filled = withPublishedOn(schema, entry.brick, data)
  const day = Object.keys(filled).filter((root) => filled[root] !== data[root])
  const bytes = day.length ? entryBytes(filled, entry.prints) : entry.bytes
  await ctx.db.patch(entry._id, {
    state: 'live', ...NO_PLAN, lifeRev: entry.lifeRev + 1, rev, contentAt: now, ...nameFixedFor(entry),
    ...(day.length ? { data: filled, bytes, fieldRevs: { ...entry.fieldRevs, ...Object.fromEntries(day.map((root) => [root, rev])) } } : {}),
  })
  c.contentRev += 1
  c.bytes += bytes - entry.bytes
  return ctx.db.insert('changes', {
    site: entry.site, entry: entry._id, brick: entry.brick, ...by, opId, kind: 'publish', ...history,
    ...(day.length ? { fields: day, before: {}, after: Object.fromEntries(day.map((root) => [root, filled[root]!])) } : {}),
    entryRev: rev, contentRev: c.contentRev, at: now,
  })
}

const publishArgs = {
  site: v.string(),
  opId: v.string(),
  task: v.optional(v.string()),
  entry: v.string(),
  lifeRev: v.number(),
  /** A draft only. Absent: online now. Present: online at this time (ms, in the future, within a year). */
  at: v.optional(v.number()),
  /** An online entry only: its unpublished changes start on this day as a dated change (D125). */
  from: v.optional(v.string()),
  /**
   * The entry rev the person saw. For a live entry's unpublished changes a newer save refuses the publish; for a draft
   * with a time, content saved since refuses the plan (D105).
   */
  rev: v.optional(v.number()),
}

export const publish = mutation({ args: publishArgs, handler: async (ctx, args) => publishAs(ctx, await actorFor(ctx, args.site), args) })

/** `publish` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function publishAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof publishArgs>, opts: { inner?: true } = {}) {
  checkRev(args.lifeRev)
  // `inner`: as for `createAs`, the press of a period task publishes a draft inside its own repeated-op step.
  const run = async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    // A single is always live: publishing it means its unpublished changes.
    brickOf(schema, entry)
    // A publish has no end: through a task with an end it would put the values into the entry for good (number 2).
    if (taskHasEnd(schema, args.task)) fail('FORBIDDEN', 'errors.taskNeedsDays')
    authorizeWriter(actor, schema, { task: args.task, brick: entry.brick })
    if (entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
    if (stateOf(entry) !== 'draft') return await publishPending(ctx, actor, entry, args)
    if (args.from !== undefined) fail('INVALID', 'errors.draftTakesTime')
    const late = lapsed(actor, args.at)
    const at = late ? undefined : args.at
    if (at !== undefined) checkFuture(at)
    // A person's own plan call takes the entry as that person saw it (D105). An approved request is never held to the
    // asker's rev, before or after its time: a plan does not freeze the text, and what goes online is the entry now.
    if (at !== undefined && args.rev !== undefined && actor.approvedBy === undefined) await refuseChangedSince(ctx, actor, entry, args.rev)
    // Everything the draft holds goes live: the full check first, then every link in it counts as new. A plan is
    // checked now and again by the job at its time (D101).
    refuseOnlineErrors(await onlineErrors(ctx, actor.site._id, schema, entry, planDay(schema, at)))
    // A plan may link to an entry planned for its time or earlier (D106).
    await checkNewLinks(ctx, actor.site, [{ entry, fields: structuralBrick(schema, entry.brick).fields, before: {}, after: entry.data as Data }], at)

    const label = labelOf(schema, entry.brick, entry.data as Data)
    if (await needsProposal(ctx, actor, 'publish', args.task, entry.brick, entry)) {
      return await propose(ctx, actor, {
        op: 'publish', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev: entry.lifeRev },
        before: { state: 'draft' }, after: at === undefined ? { state: 'live' } : { state: 'draft', publishAt: at },
        ...recorded(at === undefined ? msg('history.publishProposal', { title: label }) : msg('history.publishProposalScheduled', { title: label, at }), schema),
      })
    }
    const c = countersOf(actor.site)
    let change: Id<'changes'>
    if (at === undefined) {
      change = await goLive(ctx, schema, c, entry, byOf(actor), args.opId, recorded(msg(late ? 'history.publishedLate' : 'history.published', { title: label }), schema))
    } else {
      // A new time replaces the old job, so the entry never goes online at the old time.
      await cancelJob(ctx, entry)
      const publishJob = await ctx.scheduler.runAt(at, internal.entries.publishDue, { entry: entry._id, at })
      await ctx.db.patch(entry._id, { publishAt: at, publishJob, publishBy: actor.user.id, stopped: undefined, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, ...nameFixedFor(entry) })
      change = await ctx.db.insert('changes', {
        site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'schedule',
        ...recorded(msg('history.scheduled', { title: label, at }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
      })
    }
    await writeCounters(ctx, actor.site._id, c)
    // What the other languages show of the entry that went online now (the Studio's message after publishing, as after a create).
    const translation = at === undefined ? translationNotes(schema, entry.brick, entry, {}, Object.keys(structuralBrick(schema, entry.brick).fields)) : []
    return {
      entry: entry._id, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, contentRev: c.contentRev, change,
      state: at === undefined ? 'live' : 'draft', ...(at === undefined ? {} : { publishAt: at }), translation,
    }
  }
  return opts.inner ? await run() : await idempotent(ctx, actor, args, run)
}

const unpublishArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() }

export const unpublish = mutation({ args: unpublishArgs, handler: async (ctx, args) => unpublishAs(ctx, await actorFor(ctx, args.site), args) })

/** `unpublish` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function unpublishAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof unpublishArgs>) {
  checkRev(args.lifeRev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const brick = brickOf(schema, entry)
    authorizeWriter(actor, schema, { task: args.task, brick: entry.brick })
    if (entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
    const wasLive = stateOf(entry) === 'live'
    // A draft with a time or a stopped plan can be cancelled; a plain draft has nothing to cancel.
    if (!wasLive && entry.publishAt === undefined && !entry.stopped) fail('INVALID', 'errors.entryAlreadyDraft', undefined, lifeStateOf(entry))
    const held = wasLive ? await pendingOf(ctx, entry._id) : null
    // A single has no draft state: it never goes offline.
    if (brick.kind === 'single') fail('INVALID', 'errors.singleStaysOnline', undefined, lifeStateOf(entry))

    const label = labelOf(schema, entry.brick, entry.data as Data)
    if (await needsProposal(ctx, actor, 'unpublish', args.task, entry.brick, entry)) {
      return await propose(ctx, actor, {
        op: 'unpublish', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev: entry.lifeRev },
        before: { state: wasLive ? 'live' : 'draft' }, after: { state: 'draft' },
        ...recorded(msg(wasLive ? 'history.unpublishProposal' : 'history.unscheduleProposal', { title: label }), schema),
      })
    }

    const c = countersOf(actor.site)
    await cancelJob(ctx, entry)
    await ctx.db.patch(entry._id, { state: 'draft', ...NO_PLAN, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1 })
    // Only a live entry leaves the bundle; a scheduled draft was never in it.
    if (wasLive) c.contentRev += 1
    const change = await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'unpublish',
      ...recorded(msg(wasLive ? 'history.unpublished' : 'history.unscheduled', { title: label }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
    })
    await writeCounters(ctx, actor.site._id, c)
    // A draft is not online: its unpublished changes become part of it.
    if (held) {
      const draft = (await ctx.db.get(entry._id))!
      const { data, prints } = overlay(entry, held)
      const roots = Object.keys(held.fields)
      const brick = brickOf(schema, entry)
      const written = await commitEntry(ctx, { actor: { ...actor, site: (await ctx.db.get(actor.site._id))! }, entry: draft, fields: brick.fields, roots, data, prints, kind: 'save', history: recorded(saveMsg(schema, brick, entry, roots, data, false), schema), opId: args.opId })
      await dropPending(ctx, held)
      return { entry: entry._id, lifeRev: entry.lifeRev + 1, rev: written.rev, contentRev: written.contentRev, change, state: 'draft' }
    }
    return { entry: entry._id, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, contentRev: c.contentRev, change, state: 'draft' }
  })
}

/**
 * The scheduled job of a draft (SPEC 15): publishes it when it is still a draft with exactly this
 * `publishAt` (a rescheduled, unpublished or removed entry does nothing). The actor is `system`.
 */
export const publishDue = internalMutation({
  args: { entry: v.id('entries'), at: v.number() },
  handler: async (ctx, args): Promise<null> => {
    const entry = await ctx.db.get(args.entry)
    // An online entry has no job of its own: unpublished changes for a later day are a dated change (D130).
    if (!entry || entry.deletedAt || stateOf(entry) === 'live' || entry.publishAt !== args.at) return null
    const site = await ctx.db.get(entry.site)
    if (!site || site.deleting) return null
    const schema = site.schema as Schema
    const label = labelOf(schema, entry.brick, entry.data as Data)
    // The full check and the links run again: the entry or what it points to may have changed since it was planned
    // (D101). A throwing job would fail silently, so the entry stays a draft and the history says why.
    // The entry stays a draft and keeps why, for its planner and the owners (D103).
    const stop = async (reason: StopReason, history: HistoryMsg) => {
      const stopped = { at: args.at, ...(entry.publishBy ? { by: entry.publishBy } : {}), reason }
      await ctx.db.patch(entry._id, { ...NO_PLAN, stopped })
      // Telling people never undoes the stop: a throw here would roll the job back and leave the plan for ever.
      try {
        await mailStopped(ctx, site, { _id: entry._id, brick: entry.brick, stopped, title: label })
      } catch (error) {
        console.error(`Mail stopped ${entry._id} not queued (${errorKind(error)}).`)
      }
      await ctx.db.insert('changes', {
        site: entry.site, entry: entry._id, brick: entry.brick, ...SYSTEM, opId: `publish:${entry._id}:${args.at}`, kind: 'publishStopped',
        ...recorded(history, schema), entryRev: entry.rev, contentRev: site.contentRev, at: Date.now(),
      })
      return null
    }
    try {
      const invalid = await onlineErrors(ctx, site._id, schema, entry, todayIn(schema.timeZone))
      if (invalid.length) return await stop({ code: 'invalid', fields: [...new Set(invalid.map((e) => e.path))] }, msg('history.publishStoppedInvalid', { title: label, ...failedFields(schema, entry.brick, invalid) }))
      // A target due at the same time counts as online, whichever job runs first (D106).
      const broken = await brokenNewLinks(ctx, site, [{ entry, fields: structuralBrick(schema, entry.brick).fields, before: {}, after: entry.data as Data }], args.at)
      if (broken) return await stop({ code: 'link', href: broken.href }, msg('history.publishStoppedBrokenLink', { title: label, link: broken.href }))
      await ctx.runMutation(internal.entries.goLiveDue, args)
    } catch (error) {
      // Any other error of the run: its writes roll back (`goLiveDue` is a transaction of its own), and the plan stops
      // with `failed` instead of failing silently and staying planned for a run that never comes again.
      console.error(`Plan ${entry._id} failed (${errorKind(error)}).`)
      return await stop({ code: 'failed' }, msg('history.publishStoppedFailed', { title: label }))
    }
    return null
  },
})

/** The writes of `publishDue` once its checks passed, as a transaction of its own: an error rolls all of them back. */
export const goLiveDue = internalMutation({
  args: { entry: v.id('entries'), at: v.number() },
  handler: async (ctx, args): Promise<null> => {
    const entry = (await ctx.db.get(args.entry))!
    const site = (await ctx.db.get(entry.site))!
    const schema = site.schema as Schema
    const c = countersOf(site)
    // The job is running now, so there is nothing left to cancel.
    await goLive(ctx, schema, c, { ...entry, publishJob: undefined }, SYSTEM, `publish:${entry._id}:${args.at}`, recorded(msg('history.publishedDue', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema))
    await writeCounters(ctx, site._id, c)
    return null
  },
})

/**
 * The new order value of `entry` one place up or down: halfway to the live neighbour after the next one, or one past
 * the last. `null`: it is first or last already. `undefined`: no value fits (a live entry shares its order, or the gap
 * between the neighbours is used up); `renumber` makes room.
 */
async function movedOrder(ctx: QueryCtx, entry: Doc<'entries'>, direction: 'up' | 'down'): Promise<number | null | undefined> {
  const tied = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', entry.site).eq('brick', entry.brick).eq('order', entry.order)).collect()
  if (tied.some((row) => row._id !== entry._id && row.deletedAt === undefined)) return undefined
  const rows = ctx.db.query('entries')
    .withIndex('by_site_brick_order', (q) => (direction === 'up' ? q.eq('site', entry.site).eq('brick', entry.brick).lt('order', entry.order) : q.eq('site', entry.site).eq('brick', entry.brick).gt('order', entry.order)))
    .order(direction === 'up' ? 'desc' : 'asc')
  // Removed entries keep their order values (a restore puts them first again); they are passed over.
  const live: number[] = []
  for await (const row of rows) {
    if (row.deletedAt !== undefined) continue
    live.push(row.order)
    if (live.length === 2) break
  }
  const [near, far] = live
  if (near === undefined) return null
  const order = far === undefined ? near + (direction === 'up' ? -1 : 1) : (near + far) / 2
  return order === near || order === far ? undefined : order
}

/** Gives the rows of a manual brick the orders 1..n in their current order (sortEntries, removed ones included); only `order` changes. */
async function renumber(ctx: MutationCtx, brick: CollectionBrick, site: Id<'sites'>, key: string) {
  const rows = await rowsOf(ctx, site, key)
  const byId = new Map(rows.map((row) => [row._id as string, row]))
  const sorted = sortEntries(brick, rows.map((row): StoredEntry => ({ id: row._id, order: row.order, data: row.data })))
  for (const [index, stored] of sorted.entries()) {
    const row = byId.get(stored.id)!
    if (row.order !== index + 1) await ctx.db.patch(row._id, { order: index + 1 })
  }
}

/**
 * Moves one entry of a manually ordered collection one place up or down (SPEC 4.2). It writes one order value
 * between the neighbours, so moves by two people at once both apply. Owners and admins only: no task covers it.
 */
export const move = mutation({
  args: { site: v.string(), opId: v.string(), entry: v.string(), direction: v.union(v.literal('up'), v.literal('down')) },
  handler: async (ctx, args): Promise<Json> => {
    const actor = await actorFor(ctx, args.site)
    return idempotent(ctx, actor, args, async () => {
      let entry = await entryOf(ctx, actor, args.entry)
      const schema = actor.site.schema as Schema
      const brick = structuralBrick(schema, entry.brick)
      if (brick.order !== 'manual') fail('INVALID', 'errors.collectionAutoSorted', undefined, { brick: entry.brick })
      // A navigation tree moves a page with its subpages and headings (navigation.move); one order step would not.
      if (brick.tree) fail('INVALID', 'errors.moveInNavigationTree')
      // No task covers reordering (SPEC 2.7), so staff may not reorder.
      if (actor.role === 'staff') fail('FORBIDDEN', 'errors.notYourTask')
      if (entry.deletedAt) fail('CHANGED_SINCE', 'errors.thisEntryDeletedSince', undefined, current(entry))

      const c = countersOf(actor.site)
      let order = await movedOrder(ctx, entry, args.direction)
      if (order === undefined) {
        // Rare: equal orders from older data, or about 50 moves into the same gap.
        await renumber(ctx, brick, actor.site._id, entry.brick)
        entry = (await ctx.db.get(entry._id))!
        order = await movedOrder(ctx, entry, args.direction)
      }
      // Already first or last: nothing to do.
      if (order === null || order === undefined) {
        const result: Json = { order: entry.order, contentRev: c.contentRev }
        return result
      }
      await ctx.db.patch(entry._id, { order, rev: entry.rev + 1 })
      c.contentRev += 1
      await ctx.db.insert('changes', {
        site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'reorder',
        ...recorded(msg('history.reordered', { label: brick.label }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
      })
      await writeCounters(ctx, actor.site._id, c)
      const result: Json = { order, contentRev: c.contentRev }
      return result
    })
  },
})

/**
 * The live entries that point at an entry through a `ref` field (a single ref, a `multiple` list, a list
 * row), drafts too, in the shape of a file's "Used in" (files.ts), so the Studio shows both lists alike.
 * Removing still works: the entry goes to the trash, and these entries show without it until it is back.
 * The referring bricks are read whole; they are part of the site, which its storage budget bounds.
 * Refs in retired fields are not counted: the website no longer shows them. Any member may read (SPEC 2.7).
 */
export const usedBy = query({
  args: { site: v.string(), entry: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    return usesOfEntry(ctx, actor, await entryOf(ctx, actor, args.entry))
  },
})

/** `usedBy` for an entry of the actor's site already loaded; the agent door's remove names the same uses. */
export async function usesOfEntry(ctx: QueryCtx, actor: Actor, target: Doc<'entries'>) {
  const schema = actor.site.schema as Schema
  const out: { entry: string; brick: string; title: string; paths: string[]; fieldLabels: (Label | null)[]; locale: null; missingAlt: false; deleted: false; state: 'draft' | 'live' }[] = []
  for (const [key, brick] of Object.entries(schema.bricks)) {
    if (brick.retired) continue
    const fields = Object.fromEntries(Object.entries(brick.fields).filter(([, field]) => !field.retired && pointsAt(field, target.brick)))
    if (!Object.keys(fields).length) continue
    const rows = await liveRowsQuery(ctx, actor.site._id, key).collect()
    for (const row of rows) {
      if (row._id === target._id) continue
      const paths = refIdsIn(fields, row.data as Data).filter((ref) => ref.to === target.brick && ref.id === target._id).map((ref) => ref.path)
      if (!paths.length) continue
      out.push({
        entry: row._id, brick: key, title: labelOf(schema, key, row.data as Data), paths, fieldLabels: paths.map((path) => fieldLabelAt(schema, key, path)),
        locale: null, missingAlt: false, deleted: false, state: stateOf(row),
      })
    }
  }
  return out
}

/** A `ref` field to `brick`, or a list or rows field with such a column. */
const pointsAt = (field: Field, brick: string): boolean =>
  (field.type === 'ref' && field.to === brick) || ((field.type === 'list' || field.type === 'rows') && Object.values(field.of).some((inner) => !inner.retired && pointsAt(inner, brick)))

/**
 * Removed entries of a brick that can still be restored (30 days, SPEC 12), newest first, with only what the area list
 * shows: the title (null while untitled, as in `list`) and what a restore needs. Any member may read (SPEC 2.7).
 */
export const removed = query({
  args: { site: v.string(), brick: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    const brick = Object.hasOwn(schema.bricks, args.brick) ? schema.bricks[args.brick] : undefined
    // Absent deletedAt sorts before numbers, so the lower bound keeps live entries out.
    const rows = await ctx.db.query('entries')
      .withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', args.brick).gt('deletedAt', 0))
      .order('desc')
      .take(100)
    return rows.map((e) => ({ _id: e._id, title: brick ? titleOf(schema, brick, e.data as Data, undefined) : null, lifeRev: e.lifeRev, deletedAt: e.deletedAt! }))
  },
})

// ---- What the Studio's pages read (VOL-1): each page subscribes only to the entries it shows. ----
// Any member may read, as with every Studio read (SPEC 2.7). Each reads only the live rows (by_site_brick_deleted), never
// the brick's trash: one brick's live rows are bounded by SITE_BUDGET (bytes and entries), which keeps a whole-brick
// read inside Convex's per-query limits.

/** A brick of the schema that is not retired. */
function liveBrick(schema: Schema, key: string) {
  const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key] : undefined
  if (!brick || brick.retired) fail('INVALID', 'errors.brickNoLongerEditable')
  return brick
}

/** The rows of a brick that are not removed. Index order, not the site's order: sort them when the order matters. */
function liveRowsQuery(ctx: QueryCtx, site: Id<'sites'>, key: string) {
  return ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site).eq('brick', key).eq('deletedAt', undefined))
}

/** The live rows of a brick, in the site's order for a collection (core sortEntries, as on the website). */
async function liveRowsOf(ctx: QueryCtx, site: Id<'sites'>, key: string, brick: Brick): Promise<Doc<'entries'>[]> {
  const rows = await liveRowsQuery(ctx, site, key).collect()
  if (brick.kind !== 'collection') return rows
  const byId = new Map(rows.map((row) => [row._id as string, row]))
  return sortEntries(brick, rows.map((row): StoredEntry => ({ id: row._id, order: row.order, data: row.data }))).map((stored) => byId.get(stored.id)!)
}

/** Rows a list shows at first and adds per "Show more". */
export const LIST_PAGE = 50
/** Longest search text the list takes; more is cut. */
const SEARCH_MAX = 200

/**
 * One collection's list (SPEC 4.2): the live entries in the site's order, narrowed by `search` (every word in a text or
 * longtext field, any language, without accents) and sorted by `sort` (a saved view), the first `limit` of them as
 * small rows (lib/list.ts listRow). `total` counts every match.
 */
export const list = query({
  args: {
    site: v.string(),
    brick: v.string(),
    search: v.optional(v.string()),
    sort: v.optional(v.object({ field: v.string(), dir: v.union(v.literal('asc'), v.literal('desc')) })),
    limit: v.optional(v.number()),
    /** The person's language, for labels inside a title (a planned week's "Woche ab"); default: the site's main language. */
    language: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    const brick = structuralBrick(schema, args.brick)
    const limit = args.limit !== undefined && Number.isFinite(args.limit) ? Math.min(Math.max(Math.floor(args.limit), 1), SITE_BUDGET.entries) : LIST_PAGE
    let rows = await liveRowsOf(ctx, actor.site._id, args.brick, brick)
    const words = searchable((args.search ?? '').trim().slice(0, SEARCH_MAX)).split(/\s+/).filter(Boolean)
    if (words.length) {
      rows = rows.filter((row) => {
        const hay = listHaystack(brick, row.data as Data, schema.locales)
        return words.every((word) => hay.includes(word))
      })
    }
    if (args.sort) rows = listSort(rows, brick, args.sort, schema.locales[0]!)
    const held = await pendingBySite(ctx, actor.site._id)
    const dated = await datedByBrick(ctx, actor.site._id, args.brick)
    return { total: rows.length, rows: rows.slice(0, limit).map((row) => listRow(schema, args.brick, row, args.language, held.get(row._id), dated.get(row._id))) }
  },
})

/**
 * One entry for an editor, with its translation gaps; `null` when no such entry of this site exists. A removed entry
 * comes back with `deleted: true`, so a form open on it keeps the person's input (N1).
 */
export const get = query({
  args: { site: v.string(), entry: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const id = ctx.db.normalizeId('entries', args.entry)
    const row = id ? await ctx.db.get(id) : null
    if (!row || row.site !== actor.site._id) return null
    // `own`: the person created it, so staff may change it with their create task (lib/access.ts `authorize`).
    return { ...editorEntryWithTranslation(actor.site.schema as Schema, row, await pendingOf(ctx, row._id), actor.user.id, await datedOf(ctx, row._id)), ...(createdBy(actor, row) ? { own: true } : {}) }
  },
})

/** The one entry of a single brick for its editor, with its translation gaps; `null` before it exists (and for a collection). */
export const single = query({
  args: { site: v.string(), brick: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    if (liveBrick(schema, args.brick).kind !== 'single') return null
    const row = await liveRowsQuery(ctx, actor.site._id, args.brick).first()
    return row ? editorEntryWithTranslation(schema, row, await pendingOf(ctx, row._id), actor.user.id, await datedOf(ctx, row._id)) : null
  },
})

/**
 * The live entries of a brick by title (lib/list.ts titleOf; null while untitled), with their state and the last day
 * they show (`until`, for `showUntil`): what a ref picker, a pick list and the duplicate check need. About 60 B a row.
 * A retired brick still answers: a ref field that points at it keeps showing the titles of the entries it holds.
 */
export const titles = query({
  args: { site: v.string(), brick: v.string(), language: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    const brick = Object.hasOwn(schema.bricks, args.brick) ? schema.bricks[args.brick] : undefined
    if (!brick) fail('INVALID', 'errors.brickNoLongerEditable')
    return (await liveRowsOf(ctx, actor.site._id, args.brick, brick)).map((row) => {
      const until = shownUntil(brick, row.data as Data, schema.week)
      return {
        _id: row._id,
        title: titleOf(schema, brick, row.data as Data, args.language),
        ...(row.state === undefined ? {} : { state: row.state }),
        ...(until === undefined ? {} : { until }),
      }
    })
  },
})

/**
 * The live entries of the named bricks for an editor (lib/list.ts editorEntry), each collection in the site's order:
 * Schnell ändern's sections and the preview, which builds the site from them. Names the schema lacks are skipped.
 * `slim`: collection entries carry only their titles and dates (lib/list.ts slimEntry), as Schnell ändern needs.
 */
export const ofBricks = query({
  args: { site: v.string(), bricks: v.array(v.string()), slim: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    const out = []
    const held = await pendingBySite(ctx, actor.site._id)
    const today = todayIn(schema.timeZone)
    for (const key of new Set(args.bricks)) {
      const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key]! : undefined
      if (!brick) continue
      const dated = await datedByBrick(ctx, actor.site._id, key)
      for (const row of await liveRowsOf(ctx, actor.site._id, key, brick)) {
        const pending = held.get(row._id)
        const base = args.slim && brick.kind === 'collection' ? slimEntry(brick, row, pending, actor.user.id, dated.get(row._id)) : editorEntry(row, pending, actor.user.id, dated.get(row._id))
        // The changes with an end that hold today, with their values: Today's lines and row badges (slice 6). `data`
        // stays the normal values; nothing that waits is sent.
        const holding = await heldToday(ctx, actor, schema, row, dated.get(row._id) ?? [], today)
        const entry = holding.length ? { ...base, holding } : base
        // A draft says since when it exists and whether the person made it: Heute lists a person's own drafts (staff see no others).
        out.push(row.state === 'draft' ? { ...entry, since: row._creationTime, ...(createdBy(actor, row) ? { own: true } : {}) } : entry)
      }
    }
    return out
  },
})

const TRASH_PAGE = 50
/** Bytes of removed entries one trash page reads at most (as changes.list): fewer rows when they are large. */
const TRASH_PAGE_BYTES = 2 * 1024 * 1024

/** The collections whose removed entries the trash shows (not retired ones); `only` narrows them to one. */
const trashBricks = (schema: Schema, only?: string) =>
  Object.entries(schema.bricks).filter(([key, def]) => def.kind === 'collection' && !def.retired && (only === undefined || only === key)).map(([key]) => key)

/**
 * Plans that did not go online (D103) for Today's "waits for you" (D104), and dated changes that did not take effect on
 * their day (D127, `change` names the row and its day): every one for an owner or admin, a staff member's own. Newest first,
 * at most 50: a stopped plan stays until someone plans, publishes, cancels or removes it; a stopped change until it gets
 * a new day, a save into it, or is cancelled. Each row says it in the catalog's words and, as the fallback, in German.
 */
export const stoppedPlans = query({
  args: { site: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    // Absent `stopped` sorts before numbers, so the lower bound keeps every other entry out. A staff member reads only
    // their own (`by_site_stopped_by`), so newer plans of others never hide them; removed rows are left out before the
    // 50 are taken.
    const query = actor.role === 'staff'
      ? ctx.db.query('entries').withIndex('by_site_stopped_by', (q) => q.eq('site', actor.site._id).eq('stopped.by', actor.user.id).gt('stopped.at', 0))
      : ctx.db.query('entries').withIndex('by_site_stopped', (q) => q.eq('site', actor.site._id).gt('stopped.at', 0))
    const rows = await query.filter((q) => q.eq(q.field('deletedAt'), undefined)).order('desc').take(50)
    const plans = rows.flatMap((row) => {
      const stopped = row.stopped
      if (!stopped) return []
      const { title, cause } = stoppedLines(schema, { brick: row.brick, stopped, title: labelOf(schema, row.brick, row.data as Data) })
      return [{ entry: row._id, brick: row.brick, at: stopped.at, title, titleText: historyText(title, DEFAULT_LOCALE, schema), cause, causeText: historyText(cause, DEFAULT_LOCALE, schema) }]
    })
    const dated = await (actor.role === 'staff'
      ? ctx.db.query('datedChanges').withIndex('by_site_by_stopped', (q) => q.eq('site', actor.site._id).eq('by', actor.user.id).gt('stopped.at', 0))
      : ctx.db.query('datedChanges').withIndex('by_site_stopped', (q) => q.eq('site', actor.site._id).gt('stopped.at', 0))).order('desc').take(50)
    const changes = []
    for (const row of dated) {
      const entry = await ctx.db.get(row.entry)
      if (!entry || !row.stopped) continue
      const { title, cause } = stoppedChangeLines(schema, { brick: row.brick, title: labelOf(schema, row.brick, entry.data as Data), day: row.stopped.at, fields: Object.keys(row.fields), reason: row.stopped.reason })
      changes.push({ entry: entry._id, brick: row.brick, at: row.stopped.at, change: { id: row._id, from: row.from }, title, titleText: historyText(title, DEFAULT_LOCALE, schema), cause, causeText: historyText(cause, DEFAULT_LOCALE, schema) })
    }
    return [...plans, ...changes].sort((a, b) => b.at - a.at).slice(0, 50)
  },
})

/**
 * The trash (SPEC 12): removed entries that can still be restored, newest first, across bricks or in one. A
 * paginated query (`useConvexPaginatedQuery`), at most 50 entries a page. Any member may read; `mayRestore` says
 * whether this person can use `restore` (staff needs the remove task, and it must not need approval).
 */
export const trash = query({
  args: { site: v.string(), brick: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const schema = actor.site.schema as Schema
    if (args.brick !== undefined && !(Object.hasOwn(schema.bricks, args.brick) && schema.bricks[args.brick]!.kind === 'collection')) fail('INVALID', 'errors.brickNotFound')
    const site = actor.site._id
    const brick = args.brick
    const keys = trashBricks(schema, brick)
    // Absent deletedAt sorts before numbers, so the lower bound keeps live entries out.
    const rows = (brick === undefined
      ? ctx.db.query('entries').withIndex('by_site_deleted', (q) => q.eq('site', site).gt('deletedAt', 0))
      : ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site).eq('brick', brick).gt('deletedAt', 0)))
      .filter((q) => (keys.length ? q.or(...keys.map((key) => q.eq(q.field('brick'), key))) : false))
      .order('desc')
    const opts = args.paginationOpts
    let result
    try {
      result = await rows.paginate({ ...opts, numItems: Math.min(opts.numItems, TRASH_PAGE), maximumBytesRead: TRASH_PAGE_BYTES })
    } catch (error) {
      // The cursor comes from the client; the database refuses one it did not hand out.
      if (opts.cursor === null) throw error
      fail('INVALID', 'errors.pageMarkerInvalid')
    }

    const page = await Promise.all(result.page.map(async (row) => {
      // Every write refuses a removed entry, so its newest change is the removal (none after an import). Older changes
      // can hold the full before and after of a 480 KiB entry: reading them made the page pass Convex's read limit.
      const newest = await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', row._id)).order('desc').first()
      const removal = newest?.kind === 'remove' ? newest : undefined
      const member = removal && removal.actor !== 'system'
        ? await ctx.db.query('memberships').withIndex('by_user_site', (q) => q.eq('user', removal.actor).eq('site', actor.site._id)).unique()
        : null
      const task = actor.role === 'staff' ? taskFor(actor, row.brick, 'remove') : undefined
      return {
        entry: row._id, brick: row.brick, brickLabel: labelIn(schema.bricks[row.brick]!.label, schema.locales[0]!, schema.locales[0]!), label: labelOf(schema, row.brick, row.data as Data),
        lifeRev: row.lifeRev, deletedAt: row.deletedAt!, purgeAt: row.deletedAt! + DELETED_KEPT, wasDraft: row.state === 'draft',
        deletedBy: removal ? { actor: removal.actor, ...(member?.email ? { email: member.email } : {}), ...(removal.via ? { via: removal.via } : {}) } : null,
        mayRestore: actor.role !== 'staff' || (task !== undefined && !directWriteRefused(actor, row.brick, task)),
        mayPurge: actor.role !== 'staff',
        ...(task === undefined ? {} : { task }),
      }
    }))
    return { ...result, page }
  },
})

/**
 * The removed entries that removing `entry` now would delete for good, oldest first, because the trash would pass
 * SITE_BUDGET.trashBytes (lib/lifecycle softRemove): the remove question names them. Usually none. Any member may ask.
 */
export const trashOverflow = query({
  args: { site: v.string(), entry: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const entry = await entryOf(ctx, actor, args.entry)
    if (entry.deletedAt) return []
    const schema = actor.site.schema as Schema
    const rows = await overflowingTrash(ctx, actor.site._id, (actor.site.trashBytes ?? 0) + entry.bytes)
    return rows.map((row) => ({ entry: row._id, brick: row.brick, title: labelOf(schema, row.brick, row.data as Data) }))
  },
})

/** Why an entry is not on the website in a language (default: the main language), in plain German. Any member may ask. */
export const whyNotPublic = query({
  args: { site: v.string(), entry: v.string(), locale: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const locale = schema.locales.find((l) => l === (args.locale ?? schema.locales[0]))
    if (!locale) fail('INVALID', 'errors.languageNotOnSite', { locale: args.locale ?? '' })
    if (!Object.hasOwn(schema.bricks, entry.brick)) fail('NOT_FOUND', 'errors.entryNotFound')
    return { locale, ...publicness(actor.site, entry.brick, entry, locale) }
  },
})

/** Change kinds that alter what the public bundle shows: before `contentAt`, the newest of them was an entry's `updatedAt`. */
const CONTENT_KINDS = new Set(['create', 'save', 'confirm', 'undo', 'restore', 'publish'])

/**
 * Brings every entry to the storage model of now (internals/migrations.md) and writes its Markdown trees again
 * from its data, also after a parser change (a row keeps the trees of the parser it was saved with). Per entry:
 * `bytes` = core `entryBytes`, the trees into `entryTrees` (none in the trash), `treeBytes`, no legacy `trees`, and
 * `contentAt` from its change history when it has none. A migration step (lib/migrations.ts): 10 entries per page;
 * the list runs `recountStorage` after it. Running it again is safe. Entries of a brick the schema no longer has keep
 * the trees they have. After a parser change, add a new list entry that points here.
 */
export const migrateStorage = internalMutation({
  args: stepArgs,
  handler: async (ctx, args): Promise<null> => {
    const page = await ctx.db.query('entries').paginate({ cursor: args.cursor, numItems: 10 })
    const sites = new Map<Id<'sites'>, Doc<'sites'> | null>()
    const changed = new Set<Id<'sites'>>()
    for (const row of page.page) {
      if (!sites.has(row.site)) sites.set(row.site, await ctx.db.get(row.site))
      const schema = sites.get(row.site)?.schema as Schema | undefined
      const brick = schema && Object.hasOwn(schema.bricks, row.brick) ? schema.bricks[row.brick]! : undefined
      const stored = row.trees ?? await readTreesJson(ctx, row._id)
      const json = row.deletedAt !== undefined ? '' : brick ? (await treesOf(brick.fields, row.data as Data)).json : stored
      const treeBytes = new TextEncoder().encode(json).byteLength
      const bytes = entryBytes(row.data, row.prints)
      let contentAt = row.contentAt
      if (contentAt === undefined) {
        const recent = await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', row._id)).order('desc').take(10)
        contentAt = recent.find((change) => CONTENT_KINDS.has(change.kind))?.at ?? row._creationTime
      }
      if (json === stored && row.trees === undefined && bytes === row.bytes && treeBytes === row.treeBytes && contentAt === row.contentAt) continue
      await ctx.db.patch(row._id, { bytes, treeBytes, contentAt, trees: undefined })
      if (json !== stored || row.trees !== undefined) await putTrees(ctx, row.site, row._id, json)
      // New trees change what the bundle serves: its caches must refresh.
      if (json !== stored && row.deletedAt === undefined && row.state !== 'draft') changed.add(row.site)
    }
    for (const id of changed) {
      const site = sites.get(id)
      if (site) await ctx.db.patch(id, { contentRev: site.contentRev + 1 })
    }
    return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
  },
})

/** A migration step after the entry migrations: per site (one per page), `bytes`, `trashBytes` and `treeBytes` become the sums over its entries. */
export const recountStorage = internalMutation({
  args: stepArgs,
  handler: async (ctx, args): Promise<null> => {
    const page = await ctx.db.query('sites').paginate({ cursor: args.cursor, numItems: 1 })
    for (const site of page.page) {
      const rows = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site._id)).collect()
      await ctx.db.patch(site._id, storageSums(rows))
    }
    return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
  },
})

/**
 * Read-only check of the storage migrations, one site per call (repeat with `cursor` until `isDone`): entries that still
 * hold legacy `trees` or have no `contentAt`, counters that differ from the sums over the entries, and entries over
 * the entry limit (expected: none of each).
 */
export const storageStatus = internalQuery({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query('sites').paginate({ cursor: args.cursor ?? null, numItems: 1 })
    const sites = []
    for (const site of page.page) {
      const rows = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site._id)).collect()
      const sums = storageSums(rows)
      const counters = { bytes: site.bytes, trashBytes: site.trashBytes, treeBytes: site.treeBytes }
      sites.push({
        site: site.slug,
        legacyRows: rows.filter((row) => row.trees !== undefined || row.contentAt === undefined || row.treeBytes === undefined).length,
        countersMatch: counters.bytes === sums.bytes && counters.trashBytes === sums.trashBytes && counters.treeBytes === sums.treeBytes,
        counters,
        sums,
        overLimit: rows.filter((row) => entryBytes(row.data, row.prints) > BUDGET.entryBytes).map((row) => row._id),
      })
    }
    return { sites, cursor: page.continueCursor, isDone: page.isDone }
  },
})
