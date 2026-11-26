// Entry operations (SPEC 4.2). `save` is the reference for the shared flow of SPEC 4.1:
// actor → repeated op → load → may they → precondition → check → write → record op.
import type { Brick, Field, Label } from '@lupinum/ginko'
import { entryBytes, labelOf as labelIn, listHaystack, listSort, searchable, sortEntries, SITE_BUDGET, todayIn, shownUntil, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import { paginationOptsValidator } from 'convex/server'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { actorFor, createdBy, entryOf, fail, type Actor } from './lib/access'
import { fieldLabelAt, refIdsIn, treesOf, type Data } from './lib/content'
import { historyText } from './lib/history'
import { DEFAULT_LOCALE } from './lib/i18n'
import { pendingBySite, pendingOf } from './lib/pending'
import { DELETED_KEPT, overflowingTrash, storageSums } from './lib/lifecycle'
import { directWriteRefused } from './lib/policy'
import { publicness } from './lib/publicness'
import { stoppedChangeLines, stoppedLines } from './lib/stopped'
import { taskFor } from './lib/agentTools'
import { BUDGET } from './lib/write'
import { putTrees, readTreesJson } from './lib/trees'
import { datedByBrick, datedOf, heldToday } from './lib/dated'
import { advance, stepArgs } from './lib/migrations'
import { editorEntry, editorEntryWithTranslation, entryLabel as labelOf, listRow, slimEntry, titleOf } from './lib/list'
import { stateOf, structuralBrick } from './lib/entries/checks'
import { changeSlugArgs, changeSlugHandler } from './lib/entries/names'
import { discardArgs, discardAs } from './lib/entries/pending'
import { publishArgs } from './lib/entries/publishing'
import { saveArgs, saveAs } from './lib/entries/save'
import { savePeriodArgs, savePeriodAs } from './lib/entries/period'
import { goLiveDueArgs, goLiveDueHandler, publishAs, publishDueArgs, publishDueHandler, unpublishArgs, unpublishAs } from './lib/entries/publishing'
import { createArgs, createAs, duplicateArgs, duplicateAs, moveArgs, moveHandler, purgeArgs, purgeHandler, removeArgs, removeAs, restoreArgs, restoreHandler } from './lib/entries/structure'
import { revertArgs, revertAs, undoArgs, undoAs, versionAtAs } from './lib/entries/versions'

export const save = mutation({ args: saveArgs, handler: async (ctx, args) => saveAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * An owner or admin changes an entry's address in one language (decisions.md D35; a save never sends a slug, D9). When
 * the entry has a page there, the old slug stays as an `old` row: still reserved, and the site forwards it with a 301
 * (bundle `oldUrls`). Taking back one of its own old slugs makes that one current again.
 */
export const changeSlug = mutation({ args: changeSlugArgs, handler: changeSlugHandler })

export const discard = mutation({ args: discardArgs, handler: async (ctx, args) => discardAs(ctx, await actorFor(ctx, args.site), args) })

export const undo = mutation({ args: undoArgs, handler: async (ctx, args) => undoAs(ctx, await actorFor(ctx, args.site), args) })

export const versionAt = query({
  args: { site: v.string(), task: v.optional(v.string()), entry: v.string(), change: v.string() },
  handler: async (ctx, args) => versionAtAs(ctx, await actorFor(ctx, args.site), args),
})

export const revert = mutation({ args: revertArgs, handler: async (ctx, args) => revertAs(ctx, await actorFor(ctx, args.site), args) })

export { labelOf }

export const create = mutation({ args: createArgs, handler: async (ctx, args) => createAs(ctx, await actorFor(ctx, args.site), args) })

export const savePeriod = mutation({ args: savePeriodArgs, handler: async (ctx, args) => savePeriodAs(ctx, await actorFor(ctx, args.site), args) })

export const duplicate = mutation({ args: duplicateArgs, handler: async (ctx, args) => duplicateAs(ctx, await actorFor(ctx, args.site), args) })

export const remove = mutation({ args: removeArgs, handler: async (ctx, args) => removeAs(ctx, await actorFor(ctx, args.site), args) })

export const restore = mutation({ args: restoreArgs, handler: restoreHandler })

/**
 * Deletes a removed entry for good now, as retention does after 30 days (lib/lifecycle purgeEntry): its slugs, file
 * references, trees and the row. Its change rows stay, with their old values, as long as retention keeps them. Owners
 * and admins only, because it cannot be undone; the agent door has no tool for it.
 */
export const purge = mutation({ args: purgeArgs, handler: purgeHandler })

export const publish = mutation({ args: publishArgs, handler: async (ctx, args) => publishAs(ctx, await actorFor(ctx, args.site), args) })

export const unpublish = mutation({ args: unpublishArgs, handler: async (ctx, args) => unpublishAs(ctx, await actorFor(ctx, args.site), args) })

/**
 * The scheduled job of a draft (SPEC 15): publishes it when it is still a draft with exactly this
 * `publishAt` (a rescheduled, unpublished or removed entry does nothing). The actor is `system`.
 */
export const publishDue = internalMutation({ args: publishDueArgs, handler: publishDueHandler })

/** The writes of `publishDue` once its checks passed, as a transaction of its own: an error rolls all of them back. */
export const goLiveDue = internalMutation({ args: goLiveDueArgs, handler: goLiveDueHandler })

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
