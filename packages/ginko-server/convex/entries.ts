// Entry operations (SPEC 4.2): the registered functions only, so their path stays `api.entries.<name>`. Their bodies live
// in lib/entries/*, one file per job. `save` (lib/entries/save.ts) is the reference for the shared flow of SPEC 4.1:
// actor → repeated op → load → may they → precondition → check → write → record op.
import { v } from 'convex/values'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import { actorFor } from './lib/access'
import { stepArgs } from './lib/migrations'
import { changeSlugArgs, changeSlugHandler } from './lib/entries/names'
import { discardArgs, discardAs } from './lib/entries/pending'
import { publishArgs, saveArgs } from './lib/entries/args'
import { saveAs } from './lib/entries/save'
import { savePeriodArgs, savePeriodAs } from './lib/entries/period'
import { goLiveDueArgs, goLiveDueHandler, publishAs, publishDueArgs, publishDueHandler, unpublishArgs, unpublishAs } from './lib/entries/publishing'
import { createArgs, createAs, duplicateArgs, duplicateAs, moveArgs, moveHandler, purgeArgs, purgeHandler, removeArgs, removeAs, restoreArgs, restoreHandler } from './lib/entries/structure'
import { revertArgs, revertAs, undoArgs, undoAs, versionAtAs } from './lib/entries/versions'
import { byBundleIdArgs, byBundleIdHandler, getArgs, getHandler, listArgs, listHandler, ofBricksArgs, ofBricksHandler, removedArgs, removedHandler, singleArgs, singleHandler, stoppedPlansArgs, stoppedPlansHandler, titlesArgs, titlesHandler, trashArgs, trashHandler, trashOverflowArgs, trashOverflowHandler, usedByArgs, usedByHandler, whyNotPublicArgs, whyNotPublicHandler } from './lib/entries/reads'
import { migrateStorageHandler, recountStorageHandler, storageStatusArgs, storageStatusHandler } from './lib/entries/storage'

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

/**
 * The live entries that point at an entry through a `ref` field (a single ref, a `multiple` list, a list
 * row), drafts too, in the shape of a file's "Used in" (files.ts), so the Studio shows both lists alike.
 * Removing still works: the entry goes to the trash, and these entries show without it until it is back.
 * The referring bricks are read whole; they are part of the site, which its storage budget bounds.
 * Refs in retired fields are not counted: the website no longer shows them. Any member may read (SPEC 2.7).
 */
export const usedBy = query({ args: usedByArgs, handler: usedByHandler })

/**
 * Removed entries of a brick that can still be restored (30 days, SPEC 12), newest first, with only what the area list
 * shows: the title (null while untitled, as in `list`) and what a restore needs. Any member may read (SPEC 2.7).
 */
export const removed = query({ args: removedArgs, handler: removedHandler })

/**
 * One collection's list (SPEC 4.2): the live entries in the site's order, narrowed by `search` (every word in a text or
 * longtext field, any language, without accents) and sorted by `sort` (a saved view), the first `limit` of them as
 * small rows (lib/list.ts listRow). `total` counts every match.
 */
export const list = query({ args: listArgs, handler: listHandler })

/**
 * One entry for an editor, with its translation gaps; `null` when no such entry of this site exists. A removed entry
 * comes back with `deleted: true`, so a form open on it keeps the person's input.
 */
export const get = query({ args: getArgs, handler: getHandler })

/** The Convex id of the entry a bundle id names, for the website view's mark click (D162); null when it is gone. */
export const byBundleId = query({ args: byBundleIdArgs, handler: byBundleIdHandler })

/** The one entry of a single brick for its editor, with its translation gaps; `null` before it exists (and for a collection). */
export const single = query({ args: singleArgs, handler: singleHandler })

/**
 * The live entries of a brick by title (lib/list.ts titleOf; null while untitled), with their state and the last day
 * they show (`until`, for `showUntil`): what a ref picker, a pick list and the duplicate check need. About 60 B a row.
 * A retired brick still answers: a ref field that points at it keeps showing the titles of the entries it holds.
 */
export const titles = query({ args: titlesArgs, handler: titlesHandler })

/**
 * The live entries of the named bricks for an editor (lib/list.ts editorEntry), each collection in the site's order:
 * Schnell ändern's sections and the preview, which builds the site from them. Names the schema lacks are skipped.
 * `slim`: collection entries carry only their titles and dates (lib/list.ts slimEntry), as Schnell ändern needs.
 */
export const ofBricks = query({ args: ofBricksArgs, handler: ofBricksHandler })

/**
 * Plans that did not go online (D103) for Today's "waits for you" (D104), and dated changes that did not take effect on
 * their day (D127, `change` names the row and its day): every one for an owner or admin, a staff member's own. Newest first,
 * at most 50: a stopped plan stays until someone plans, publishes, cancels or removes it; a stopped change until it gets
 * a new day, a save into it, or is cancelled. Each row says it in the catalog's words and, as the fallback, in German.
 */
export const stoppedPlans = query({ args: stoppedPlansArgs, handler: stoppedPlansHandler })

/**
 * The trash (SPEC 12): removed entries that can still be restored, newest first, across bricks or in one. A
 * paginated query (`useConvexPaginatedQuery`), at most 50 entries a page. Any member may read; `mayRestore` says
 * whether this person can use `restore` (staff needs the remove task, and it must not need approval).
 */
export const trash = query({ args: trashArgs, handler: trashHandler })

/**
 * The removed entries that removing `entry` now would delete for good, oldest first, because the trash would pass
 * SITE_BUDGET.trashBytes (lib/lifecycle softRemove): the remove question names them. Usually none. Any member may ask.
 */
export const trashOverflow = query({ args: trashOverflowArgs, handler: trashOverflowHandler })

/** Why an entry is not on the website in a language (default: the main language), in plain German. Any member may ask. */
export const whyNotPublic = query({ args: whyNotPublicArgs, handler: whyNotPublicHandler })

/**
 * Brings every entry to the storage model of now (internals/migrations.md) and writes its Markdown trees again
 * from its data, also after a parser change (a row keeps the trees of the parser it was saved with). Per entry:
 * `bytes` = core `entryBytes`, the trees into `entryTrees` (none in the trash), `treeBytes`, no legacy `trees`, and
 * `contentAt` from its change history when it has none. A migration step (lib/migrations.ts): 10 entries per page;
 * the list runs `recountStorage` after it. Running it again is safe. Entries of a brick the schema no longer has keep
 * the trees they have. After a parser change, add a new list entry that points here.
 */
export const migrateStorage = internalMutation({ args: stepArgs, handler: migrateStorageHandler })

/** A migration step after the entry migrations: per site (one per page), `bytes`, `trashBytes` and `treeBytes` become the sums over its entries. */
export const recountStorage = internalMutation({ args: stepArgs, handler: recountStorageHandler })

/**
 * Read-only check of the storage migrations, one site per call (repeat with `cursor` until `isDone`): entries that still
 * hold legacy `trees` or have no `contentAt`, counters that differ from the sums over the entries, and entries over
 * the entry limit (expected: none of each).
 */
export const storageStatus = internalQuery({ args: storageStatusArgs, handler: storageStatusHandler })
