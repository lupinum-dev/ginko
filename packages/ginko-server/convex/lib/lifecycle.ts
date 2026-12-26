// Entry lifecycle shared by the entry operations and the retention job (SPEC 4.2, 12),
// so a removal writes the same fields and counters wherever it happens.
import { SITE_BUDGET, type Schema } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { By } from './access'
import type { Data } from './content'
import { dropDated, isHolding } from './dated'
import { msg, recorded, type Recorded } from './history'
import { entryLabel } from './list'
import { dropPending } from './pending'
import { dropTrees } from './trees'

/** A removed entry can be restored this long, then retention deletes it for good (SPEC 12). */
export const DELETED_KEPT = 30 * 24 * 60 * 60 * 1000

/**
 * Site values one operation changes, changed in memory and written back once. `entryCount` and `bytes` count the
 * live entries (drafts included), `trashBytes` the removed ones, `treeBytes` the stored trees of the live ones.
 */
export interface Counters {
  contentRev: number
  entryCount: number
  bytes: number
  trashBytes: number
  treeBytes: number
}

export const countersOf = (site: Doc<'sites'>): Counters => ({
  contentRev: site.contentRev, entryCount: site.entryCount, bytes: site.bytes, trashBytes: site.trashBytes ?? 0, treeBytes: site.treeBytes ?? 0,
})

export async function writeCounters(ctx: MutationCtx, site: Id<'sites'>, c: Counters) {
  await ctx.db.patch(site, { contentRev: c.contentRev, entryCount: c.entryCount, bytes: c.bytes, trashBytes: c.trashBytes, treeBytes: c.treeBytes })
}

/** The byte counters of a site as the sums over its entry rows: what every write keeps them equal to. */
export function storageSums(rows: readonly Pick<Doc<'entries'>, 'deletedAt' | 'bytes' | 'treeBytes'>[]) {
  let bytes = 0
  let trashBytes = 0
  let treeBytes = 0
  for (const row of rows) {
    if (row.deletedAt === undefined) {
      bytes += row.bytes
      treeBytes += row.treeBytes ?? 0
    } else trashBytes += row.bytes
  }
  return { bytes, trashBytes, treeBytes }
}

/** What a write that ends a draft's plan clears: the time, its job, the planner (D102) and a stopped plan (D103). */
export const NO_PLAN = { publishAt: undefined, publishJob: undefined, publishBy: undefined, stopped: undefined } as const

/**
 * Soft-deletes one entry (SPEC 4.2 remove): `deletedAt`, lifeRev+1, one change row. Its slug stays reserved and its
 * file references stay; its trees go (the trash keeps none). Its bytes move from `bytes` to `trashBytes`, so removing
 * frees room at once; when the trash then holds more than SITE_BUDGET.trashBytes, the oldest removed entries are deleted for good
 * now instead of after 30 days. A draft was never in the bundle, so removing it leaves `contentRev` alone; a scheduled
 * draft loses its job and its time. Its dated changes are cancelled with one history row of their own (D127): a restore
 * does not bring them back.
 */
export async function softRemove(ctx: MutationCtx, c: Counters, entry: Doc<'entries'>, opId: string, by: By, history: Recorded, at = Date.now()) {
  // rev counts every change of the entry (SPEC 3), structural ones included.
  await ctx.db.patch(entry._id, { deletedAt: at, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, ...NO_PLAN, trees: undefined, treeBytes: 0 })
  await dropTrees(ctx, entry._id)
  if (entry.publishJob) await ctx.scheduler.cancel(entry.publishJob)
  // Unpublished changes go with the entry: a restore brings back the live version.
  for (const p of await ctx.db.query('pendingChanges').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()) await dropPending(ctx, p)
  // Its dated changes go too; a live entry leaves the bundle (contentRev below), a draft's never reached it.
  const dated = await ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()
  for (const row of dated) await dropDated(ctx, row)
  c.entryCount -= 1
  c.bytes -= entry.bytes
  c.trashBytes += entry.bytes
  c.treeBytes -= entry.treeBytes ?? 0
  if (entry.state !== 'draft') c.contentRev += 1
  // The row says that the entry was online (`online` in its message, review R6): once the entry is deleted for good,
  // its state can no longer tell "Seit gestern" that this removal took it off the website.
  const online = entry.state !== 'draft' ? { msg: { ...history.msg, params: { ...history.msg.params, online: true } } } : {}
  await ctx.db.insert('changes', {
    site: entry.site, entry: entry._id, brick: entry.brick, ...by, opId, kind: 'remove', ...history, ...online,
    entryRev: entry.rev + 1, contentRev: c.contentRev, at,
  })
  // One line for the planned changes and one for those that held (round M3: a running one is no planned one).
  const holding = dated.filter(isHolding).length
  for (const [key, count] of [['history.datedCancelledWithEntry', dated.length - holding], ['history.datedEndedWithEntry', holding]] as const) {
    if (!count) continue
    const schema = (await ctx.db.get(entry.site))!.schema as Schema
    await ctx.db.insert('changes', {
      site: entry.site, entry: entry._id, brick: entry.brick, ...by, opId, kind: 'datedCancelled',
      ...recorded(msg(key, { title: entryLabel(schema, entry.brick, entry.data as Data), count }), schema),
      entryRev: entry.rev + 1, contentRev: c.contentRev, at,
    })
  }
  for (const oldest of await overflowingTrash(ctx, entry.site, c.trashBytes)) await purgeEntry(ctx, c, oldest)
}

/**
 * The removed entries of a site, oldest first, that a trash of `trashBytes` deletes for good to get back within
 * SITE_BUDGET.trashBytes. `softRemove` deletes exactly these; entries.trashOverflow names them before a removal.
 */
export async function overflowingTrash(ctx: QueryCtx, site: Id<'sites'>, trashBytes: number): Promise<Doc<'entries'>[]> {
  const out: Doc<'entries'>[] = []
  let bytes = trashBytes
  if (bytes <= SITE_BUDGET.trashBytes) return out
  for await (const row of ctx.db.query('entries').withIndex('by_site_deleted', (q) => q.eq('site', site).gt('deletedAt', 0))) {
    out.push(row)
    bytes -= row.bytes
    if (bytes <= SITE_BUDGET.trashBytes) break
  }
  return out
}

/** The rows that belong to an entry and go with it, besides its trees. */
export interface OwnRows {
  pending: Doc<'pendingChanges'>[]
  dated: Doc<'datedChanges'>[]
  slugs: Doc<'slugs'>[]
  refs: Doc<'fileRefs'>[]
}

async function ownRowsOf(ctx: MutationCtx, entry: Id<'entries'>): Promise<OwnRows> {
  return {
    pending: await ctx.db.query('pendingChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).collect(),
    dated: await ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).collect(),
    slugs: await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry)).collect(),
    refs: await ctx.db.query('fileRefs').withIndex('by_holder', (q) => q.eq('holder', 'entry').eq('holderId', entry)).collect(),
  }
}

/**
 * Deletes a removed entry for good: its slugs, file references, trees and the row. Its changes stay for a year (SPEC 12).
 * `own`: its rows, when the caller has read those of many entries at once.
 */
export async function purgeEntry(ctx: MutationCtx, c: Counters, row: Doc<'entries'>, own?: OwnRows) {
  const { pending, dated, slugs, refs } = own ?? await ownRowsOf(ctx, row._id)
  for (const p of pending) await dropPending(ctx, p)
  // A removed entry has none (softRemove cancels them); a row left from before that rule goes with it.
  for (const d of dated) await dropDated(ctx, d)
  for (const slug of slugs) await ctx.db.delete(slug._id)
  for (const ref of refs) await ctx.db.delete(ref._id)
  await dropTrees(ctx, row._id)
  await ctx.db.delete(row._id)
  // entryCount and bytes dropped at the soft delete; only the trash shrinks now.
  c.trashBytes -= row.bytes
}
