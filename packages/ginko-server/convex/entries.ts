// Entry operations (SPEC 4.2). `save` is the reference for the shared flow of SPEC 4.1:
// actor → repeated op → load → may they → precondition → check → write → record op.
import type { Brick, CollectionBrick, Field, Json, Label } from '@lupinum/ginko'
import { isDate, effectiveMax, entryBytes, labelOf as labelIn, listHaystack, listSort, deletesEnded, shownOn, searchable, sha256, sortEntries, SITE_BUDGET, todayIn, treeFields, treeOf, validate, shownUntil, withPublishedOn, planDay, isPeriodStart, type Period, type Repeats, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import { paginationOptsValidator } from 'convex/server'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { StopReason } from './schema'
import { internal } from './_generated/api'
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { actorFor, authorize, authorizeWriter, byOf, checkRev, createdBy, entryOf, fail, idempotent, SYSTEM, type Actor, type By } from './lib/access'
import { periodFields, periodOfTask, periodParams, periodStartOf, periodTaskOf, repeatsOf, requestPeriod } from './lib/periods'
import { fieldLabelAt, fileIdsOf, newOrder, nextPrints, refIdsIn, treesOf, type Data, type Prints } from './lib/content'
import { labeler, type Who } from './lib/names'
import { historyText, msg, recorded, undoBlockOf, type HistoryMsg, type Recorded } from './lib/history'
import { DEFAULT_LOCALE, isLocale, t } from './lib/i18n'
import { dropPending, overlay, pendingBySite, pendingOf, underRoot } from './lib/pending'
import { countersOf, DELETED_KEPT, NO_PLAN, overflowingTrash, purgeEntry, softRemove, storageSums, writeCounters, type Counters } from './lib/lifecycle'
import { directWriteRefused, needsProposal, propose, refuseAgentUndo, refuseDirectWrite } from './lib/policy'
import { publicness } from './lib/publicness'
import { translationNotes } from './lib/translation'
import { errorKind, mailStopped, stoppedChangeLines, stoppedLines } from './lib/stopped'
import { taskFor } from './lib/agentTools'
import { BUDGET, checkFiles, checkNewFiles, brokenNewLinks, checkNewLinks, commitEntry, entryUses, lookupsFor, overBudget, same, sizeText, syncEntryRefs, syncFileRefs, untrashFilesOf, uploadIdsOf } from './lib/write'
import { putTrees, readTreesJson } from './lib/trees'
import { datedByBrick, datedOf, heldToday, taskHasEnd } from './lib/dated'
import { advance, stepArgs } from './lib/migrations'
import { editorEntry, editorEntryWithTranslation, entryLabel as labelOf, listRow, slimEntry, titleOf } from './lib/list'
import { diffFields } from './lib/diff'
import { type Unchanged, brickOf, conflictAuthors, current, failedFields, lifeStateOf, liveField, onlineErrors, refuseOnlineErrors, refuseSecondEntry, rowsOf, stateOf, structuralBrick } from './lib/entries/checks'
import { changeSlugArgs, changeSlugHandler, followName, nameFixedFor, namedFor, plainObject, rootsWith, undoSlugs, writeFollowedName } from './lib/entries/names'
import { discardArgs, discardAs, publishPending } from './lib/entries/pending'
import { publishArgs } from './lib/entries/publishing'
import { saveArgs, saveAs, saveMsg, saveNow } from './lib/entries/save'

export const save = mutation({ args: saveArgs, handler: async (ctx, args) => saveAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * An owner or admin changes an entry's address in one language (decisions.md D35; a save never sends a slug, D9). When
 * the entry has a page there, the old slug stays as an `old` row: still reserved, and the site forwards it with a 301
 * (bundle `oldUrls`). Taking back one of its own old slugs makes that one current again.
 */
export const changeSlug = mutation({ args: changeSlugArgs, handler: changeSlugHandler })

export const discard = mutation({ args: discardArgs, handler: async (ctx, args) => discardAs(ctx, await actorFor(ctx, args.site), args) })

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
    // A start that is set stays: the undo leaves it out and does the rest.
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
 * the address (it is fixed), a period's start that is set (it is fixed too), fields the schema no longer has, and a navigation tree's place fields: a move changes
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

export { labelOf }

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
   * another (the period turned while the sheet was open), nothing is written.
   */
  period: v.string(),
  /** Root field → value in storage format. Never the start: the period gives it. */
  fields: v.record(v.string(), v.any()),
  /**
   * What the sheet showed: the period's entry with its rev and its life state (`lifeRev`), or null for none. Anything
   * else found writes nothing (an unpublish moves no field rev, so only `lifeRev` tells that it went offline).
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
  // A day inside a week is a bad call, not a turned week: only a period's first day can be one the sheet showed.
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
  // The period the sheet showed is over: a press gets the conflict that says so; the yes to a request after
  // its period is over is stale (rule 6).
  if (args.period !== period.start) {
    if (actor.approvedBy) fail('INVALID', 'history.staleTimeGone')
    fail('CHANGED_SINCE', 'errors.periodTurned', params, days)
  }

  let entry: Doc<'entries'> | undefined
  if (args.seen) {
    const row = await entryOf(ctx, actor, args.seen.entry)
    const start = row.brick === brickKey ? periodStartOf(schema, repeats, row) : undefined
    // An entry of a later period is never this task's; one of an earlier period means the period turned.
    if (start === undefined || start > period.start) fail('FORBIDDEN', 'errors.notYourTask')
    if (start < period.start) fail('CHANGED_SINCE', 'errors.periodTurned', params, found(row))
    if (row.deletedAt) fail('CHANGED_SINCE', 'errors.periodEntryRemoved', params, await foundBy(row))
    // Taken offline since the sheet showed it: the press would put the week online again unseen. One that went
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
  // A period's start stays behind: the copy is a draft without a week, and the editor asks for one.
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

const restoreArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() }

async function restoreHandler(ctx: MutationCtx, args: ObjectType<typeof restoreArgs>) {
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
}

export const restore = mutation({ args: restoreArgs, handler: restoreHandler })

const purgeArgs = { site: v.string(), opId: v.string(), entry: v.string(), lifeRev: v.number() }

async function purgeHandler(ctx: MutationCtx, args: ObjectType<typeof purgeArgs>): Promise<Json> {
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
}

/**
 * Deletes a removed entry for good now, as retention does after 30 days (lib/lifecycle purgeEntry): its slugs, file
 * references, trees and the row. Its change rows stay, with their old values, as long as retention keeps them. Owners
 * and admins only, because it cannot be undone; the agent door has no tool for it.
 */
export const purge = mutation({ args: purgeArgs, handler: purgeHandler })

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
    // A publish has no end: through a task with an end it would put the values into the entry for good.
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

const publishDueArgs = { entry: v.id('entries'), at: v.number() }

async function publishDueHandler(ctx: MutationCtx, args: ObjectType<typeof publishDueArgs>): Promise<null> {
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
}

/**
 * The scheduled job of a draft (SPEC 15): publishes it when it is still a draft with exactly this
 * `publishAt` (a rescheduled, unpublished or removed entry does nothing). The actor is `system`.
 */
export const publishDue = internalMutation({ args: publishDueArgs, handler: publishDueHandler })

const goLiveDueArgs = { entry: v.id('entries'), at: v.number() }

async function goLiveDueHandler(ctx: MutationCtx, args: ObjectType<typeof goLiveDueArgs>): Promise<null> {
  const entry = (await ctx.db.get(args.entry))!
  const site = (await ctx.db.get(entry.site))!
  const schema = site.schema as Schema
  const c = countersOf(site)
  // The job is running now, so there is nothing left to cancel.
  await goLive(ctx, schema, c, { ...entry, publishJob: undefined }, SYSTEM, `publish:${entry._id}:${args.at}`, recorded(msg('history.publishedDue', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema))
  await writeCounters(ctx, site._id, c)
  return null
}

/** The writes of `publishDue` once its checks passed, as a transaction of its own: an error rolls all of them back. */
export const goLiveDue = internalMutation({ args: goLiveDueArgs, handler: goLiveDueHandler })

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

const moveArgs = { site: v.string(), opId: v.string(), entry: v.string(), direction: v.union(v.literal('up'), v.literal('down')) }

async function moveHandler(ctx: MutationCtx, args: ObjectType<typeof moveArgs>): Promise<Json> {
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
}

/**
 * Moves one entry of a manually ordered collection one place up or down (SPEC 4.2). It writes one order value
 * between the neighbours, so moves by two people at once both apply. Owners and admins only: no task covers it.
 */
export const move = mutation({ args: moveArgs, handler: moveHandler })

const usedByArgs = { site: v.string(), entry: v.string() }

async function usedByHandler(ctx: QueryCtx, args: ObjectType<typeof usedByArgs>) {
  const actor = await actorFor(ctx, args.site)
  return usesOfEntry(ctx, actor, await entryOf(ctx, actor, args.entry))
}

/**
 * The live entries that point at an entry through a `ref` field (a single ref, a `multiple` list, a list
 * row), drafts too, in the shape of a file's "Used in" (files.ts), so the Studio shows both lists alike.
 * Removing still works: the entry goes to the trash, and these entries show without it until it is back.
 * The referring bricks are read whole; they are part of the site, which its storage budget bounds.
 * Refs in retired fields are not counted: the website no longer shows them. Any member may read (SPEC 2.7).
 */
export const usedBy = query({ args: usedByArgs, handler: usedByHandler })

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

const removedArgs = { site: v.string(), brick: v.string() }

async function removedHandler(ctx: QueryCtx, args: ObjectType<typeof removedArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  const brick = Object.hasOwn(schema.bricks, args.brick) ? schema.bricks[args.brick] : undefined
  // Absent deletedAt sorts before numbers, so the lower bound keeps live entries out.
  const rows = await ctx.db.query('entries')
    .withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', args.brick).gt('deletedAt', 0))
    .order('desc')
    .take(100)
  return rows.map((e) => ({ _id: e._id, title: brick ? titleOf(schema, brick, e.data as Data, undefined) : null, lifeRev: e.lifeRev, deletedAt: e.deletedAt! }))
}

/**
 * Removed entries of a brick that can still be restored (30 days, SPEC 12), newest first, with only what the area list
 * shows: the title (null while untitled, as in `list`) and what a restore needs. Any member may read (SPEC 2.7).
 */
export const removed = query({ args: removedArgs, handler: removedHandler })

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

const listArgs = {
    site: v.string(),
    brick: v.string(),
    search: v.optional(v.string()),
    sort: v.optional(v.object({ field: v.string(), dir: v.union(v.literal('asc'), v.literal('desc')) })),
    limit: v.optional(v.number()),
    /** The person's language, for labels inside a title (a planned week's "Woche ab"); default: the site's main language. */
    language: v.optional(v.string()),
  }

async function listHandler(ctx: QueryCtx, args: ObjectType<typeof listArgs>) {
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
}

/**
 * One collection's list (SPEC 4.2): the live entries in the site's order, narrowed by `search` (every word in a text or
 * longtext field, any language, without accents) and sorted by `sort` (a saved view), the first `limit` of them as
 * small rows (lib/list.ts listRow). `total` counts every match.
 */
export const list = query({ args: listArgs, handler: listHandler })

const getArgs = { site: v.string(), entry: v.string() }

async function getHandler(ctx: QueryCtx, args: ObjectType<typeof getArgs>) {
  const actor = await actorFor(ctx, args.site)
  const id = ctx.db.normalizeId('entries', args.entry)
  const row = id ? await ctx.db.get(id) : null
  if (!row || row.site !== actor.site._id) return null
  // `own`: the person created it, so staff may change it with their create task (lib/access.ts `authorize`).
  return { ...editorEntryWithTranslation(actor.site.schema as Schema, row, await pendingOf(ctx, row._id), actor.user.id, await datedOf(ctx, row._id)), ...(createdBy(actor, row) ? { own: true } : {}) }
}

/**
 * One entry for an editor, with its translation gaps; `null` when no such entry of this site exists. A removed entry
 * comes back with `deleted: true`, so a form open on it keeps the person's input.
 */
export const get = query({ args: getArgs, handler: getHandler })

const singleArgs = { site: v.string(), brick: v.string() }

async function singleHandler(ctx: QueryCtx, args: ObjectType<typeof singleArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  if (liveBrick(schema, args.brick).kind !== 'single') return null
  const row = await liveRowsQuery(ctx, actor.site._id, args.brick).first()
  return row ? editorEntryWithTranslation(schema, row, await pendingOf(ctx, row._id), actor.user.id, await datedOf(ctx, row._id)) : null
}

/** The one entry of a single brick for its editor, with its translation gaps; `null` before it exists (and for a collection). */
export const single = query({ args: singleArgs, handler: singleHandler })

const titlesArgs = { site: v.string(), brick: v.string(), language: v.optional(v.string()) }

async function titlesHandler(ctx: QueryCtx, args: ObjectType<typeof titlesArgs>) {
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
}

/**
 * The live entries of a brick by title (lib/list.ts titleOf; null while untitled), with their state and the last day
 * they show (`until`, for `showUntil`): what a ref picker, a pick list and the duplicate check need. About 60 B a row.
 * A retired brick still answers: a ref field that points at it keeps showing the titles of the entries it holds.
 */
export const titles = query({ args: titlesArgs, handler: titlesHandler })

const ofBricksArgs = { site: v.string(), bricks: v.array(v.string()), slim: v.optional(v.boolean()) }

async function ofBricksHandler(ctx: QueryCtx, args: ObjectType<typeof ofBricksArgs>) {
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
      // The changes with an end that hold today, with their values: Today's lines and row badges. `data`
      // stays the normal values; nothing that waits is sent.
      const holding = await heldToday(ctx, actor, schema, row, dated.get(row._id) ?? [], today)
      const entry = holding.length ? { ...base, holding } : base
      // A draft says since when it exists and whether the person made it: Heute lists a person's own drafts (staff see no others).
      out.push(row.state === 'draft' ? { ...entry, since: row._creationTime, ...(createdBy(actor, row) ? { own: true } : {}) } : entry)
    }
  }
  return out
}

/**
 * The live entries of the named bricks for an editor (lib/list.ts editorEntry), each collection in the site's order:
 * Schnell ändern's sections and the preview, which builds the site from them. Names the schema lacks are skipped.
 * `slim`: collection entries carry only their titles and dates (lib/list.ts slimEntry), as Schnell ändern needs.
 */
export const ofBricks = query({ args: ofBricksArgs, handler: ofBricksHandler })

const TRASH_PAGE = 50
/** Bytes of removed entries one trash page reads at most (as changes.list): fewer rows when they are large. */
const TRASH_PAGE_BYTES = 2 * 1024 * 1024

/** The collections whose removed entries the trash shows (not retired ones); `only` narrows them to one. */
const trashBricks = (schema: Schema, only?: string) =>
  Object.entries(schema.bricks).filter(([key, def]) => def.kind === 'collection' && !def.retired && (only === undefined || only === key)).map(([key]) => key)

const stoppedPlansArgs = { site: v.string() }

async function stoppedPlansHandler(ctx: QueryCtx, args: ObjectType<typeof stoppedPlansArgs>) {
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
}

/**
 * Plans that did not go online (D103) for Today's "waits for you" (D104), and dated changes that did not take effect on
 * their day (D127, `change` names the row and its day): every one for an owner or admin, a staff member's own. Newest first,
 * at most 50: a stopped plan stays until someone plans, publishes, cancels or removes it; a stopped change until it gets
 * a new day, a save into it, or is cancelled. Each row says it in the catalog's words and, as the fallback, in German.
 */
export const stoppedPlans = query({ args: stoppedPlansArgs, handler: stoppedPlansHandler })

const trashArgs = { site: v.string(), brick: v.optional(v.string()), paginationOpts: paginationOptsValidator }

async function trashHandler(ctx: QueryCtx, args: ObjectType<typeof trashArgs>) {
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
}

/**
 * The trash (SPEC 12): removed entries that can still be restored, newest first, across bricks or in one. A
 * paginated query (`useConvexPaginatedQuery`), at most 50 entries a page. Any member may read; `mayRestore` says
 * whether this person can use `restore` (staff needs the remove task, and it must not need approval).
 */
export const trash = query({ args: trashArgs, handler: trashHandler })

const trashOverflowArgs = { site: v.string(), entry: v.string() }

async function trashOverflowHandler(ctx: QueryCtx, args: ObjectType<typeof trashOverflowArgs>) {
  const actor = await actorFor(ctx, args.site)
  const entry = await entryOf(ctx, actor, args.entry)
  if (entry.deletedAt) return []
  const schema = actor.site.schema as Schema
  const rows = await overflowingTrash(ctx, actor.site._id, (actor.site.trashBytes ?? 0) + entry.bytes)
  return rows.map((row) => ({ entry: row._id, brick: row.brick, title: labelOf(schema, row.brick, row.data as Data) }))
}

/**
 * The removed entries that removing `entry` now would delete for good, oldest first, because the trash would pass
 * SITE_BUDGET.trashBytes (lib/lifecycle softRemove): the remove question names them. Usually none. Any member may ask.
 */
export const trashOverflow = query({ args: trashOverflowArgs, handler: trashOverflowHandler })

const whyNotPublicArgs = { site: v.string(), entry: v.string(), locale: v.optional(v.string()) }

async function whyNotPublicHandler(ctx: QueryCtx, args: ObjectType<typeof whyNotPublicArgs>) {
  const actor = await actorFor(ctx, args.site)
  const entry = await entryOf(ctx, actor, args.entry)
  const schema = actor.site.schema as Schema
  const locale = schema.locales.find((l) => l === (args.locale ?? schema.locales[0]))
  if (!locale) fail('INVALID', 'errors.languageNotOnSite', { locale: args.locale ?? '' })
  if (!Object.hasOwn(schema.bricks, entry.brick)) fail('NOT_FOUND', 'errors.entryNotFound')
  return { locale, ...publicness(actor.site, entry.brick, entry, locale) }
}

/** Why an entry is not on the website in a language (default: the main language), in plain German. Any member may ask. */
export const whyNotPublic = query({ args: whyNotPublicArgs, handler: whyNotPublicHandler })

/** Change kinds that alter what the public bundle shows: before `contentAt`, the newest of them was an entry's `updatedAt`. */
const CONTENT_KINDS = new Set(['create', 'save', 'confirm', 'undo', 'restore', 'publish'])

async function migrateStorageHandler(ctx: MutationCtx, args: ObjectType<typeof stepArgs>): Promise<null> {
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
}

/**
 * Brings every entry to the storage model of now (internals/migrations.md) and writes its Markdown trees again
 * from its data, also after a parser change (a row keeps the trees of the parser it was saved with). Per entry:
 * `bytes` = core `entryBytes`, the trees into `entryTrees` (none in the trash), `treeBytes`, no legacy `trees`, and
 * `contentAt` from its change history when it has none. A migration step (lib/migrations.ts): 10 entries per page;
 * the list runs `recountStorage` after it. Running it again is safe. Entries of a brick the schema no longer has keep
 * the trees they have. After a parser change, add a new list entry that points here.
 */
export const migrateStorage = internalMutation({ args: stepArgs, handler: migrateStorageHandler })

async function recountStorageHandler(ctx: MutationCtx, args: ObjectType<typeof stepArgs>): Promise<null> {
  const page = await ctx.db.query('sites').paginate({ cursor: args.cursor, numItems: 1 })
  for (const site of page.page) {
    const rows = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site._id)).collect()
    await ctx.db.patch(site._id, storageSums(rows))
  }
  return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
}

/** A migration step after the entry migrations: per site (one per page), `bytes`, `trashBytes` and `treeBytes` become the sums over its entries. */
export const recountStorage = internalMutation({ args: stepArgs, handler: recountStorageHandler })

const storageStatusArgs = { cursor: v.optional(v.union(v.string(), v.null())) }

async function storageStatusHandler(ctx: QueryCtx, args: ObjectType<typeof storageStatusArgs>) {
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
}

/**
 * Read-only check of the storage migrations, one site per call (repeat with `cursor` until `isDone`): entries that still
 * hold legacy `trees` or have no `contentAt`, counters that differ from the sums over the entries, and entries over
 * the entry limit (expected: none of each).
 */
export const storageStatus = internalQuery({ args: storageStatusArgs, handler: storageStatusHandler })
