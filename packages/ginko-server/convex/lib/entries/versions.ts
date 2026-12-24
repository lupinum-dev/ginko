// Going back: undo the last change, read an older version, and revert to it.
import type { Brick, Json } from '@lupinum/ginko'
import { treeFields, treeOf, validate, withPublishedOn, planDay, type Schema } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { authorize, entryOf, fail, idempotent, type Actor } from '../access'
import { repeatsOf } from '../periods'
import type { Data, Prints } from '../content'
import { msg, recorded, undoBlockOf, type HistoryMsg } from '../history'
import { overlay, pendingOf, underRoot } from '../pending'
import { refuseAgentUndo, refuseDirectWrite } from '../policy'
import { checkNewFiles, checkNewLinks, commitEntry, lookupsFor, same, untrashFilesOf } from '../write'
import { diffFields } from '../diff'
import { type Unchanged, brickOf, current, liveField, onlineErrors, refuseOnlineErrors, refuseSecondEntry, stateOf } from './checks'
import { followName, rootsWith, undoSlugs, writeFollowedName } from './names'
import { saveNow } from './save'

export const undoArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), change: v.string() }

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

export const revertArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), change: v.string() }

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
