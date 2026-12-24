// What waits beside a site's entries (S3 f): its dated changes (waiting and stopped) and its unpublished changes. The
// public bundle, the Studio's list and the agent door read all of them in one query, so their bytes are counted in
// `sites.waitingBytes` and capped by SITE_BUDGET.waitingBytes. Every write of such a row calls `countWaiting` with what
// it changed; nothing else sets the counter (the recount migration sets it from the rows once).
import { entryBytes } from '@lupinum/ginko/internal'
import type { ObjectType } from 'convex/values'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { fail } from './fail'
import { advance, type stepArgs } from './migrations'
import { BUDGET } from './write'

/** The bytes a dated or unpublished change counts: its values and their prints, as an entry counts (`entryBytes`). */
export const waitingBytes = (row: { fields: unknown; prints?: unknown } | null | undefined): number => (row ? entryBytes(row.fields, row.prints ?? {}) : 0)

/** Changes the site's waiting bytes by `delta` (a row added, grown, shrunk or gone). */
export async function countWaiting(ctx: MutationCtx, site: Id<'sites'>, delta: number) {
  if (delta === 0) return
  const row = await ctx.db.get(site)
  if (row) await ctx.db.patch(site, { waitingBytes: (row.waitingBytes ?? 0) + delta })
}

/**
 * Refuses a write that adds a row or makes one larger when the site's waiting bytes would pass the cap. `before` and
 * `after` are the bytes of the rows the write replaces and writes; a write that does not grow the total always passes,
 * so a site over the cap can still publish, discard or shorten.
 */
export async function checkWaiting(ctx: QueryCtx, site: Id<'sites'>, before: number, after: number) {
  if (after <= before) return
  const used = (await ctx.db.get(site))?.waitingBytes ?? 0
  if (used - before + after > BUDGET.waitingBytes) fail('TOO_LARGE', 'errors.tooManyWaiting')
}

/** The sum the counter must hold: every dated and unpublished change of the site. */
export async function waitingSum(ctx: QueryCtx, site: Id<'sites'>): Promise<number> {
  let sum = 0
  for await (const row of ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', site))) sum += waitingBytes(row)
  for await (const row of ctx.db.query('datedChanges').withIndex('by_site_brick', (q) => q.eq('site', site))) sum += waitingBytes(row)
  return sum
}

/**
 * The migration `2026-12-01-recount-waiting`, one site per page: sets each site's `waitingBytes` to the sum over its
 * rows (internals/migrations.md). It sets, never adds, so running it again is safe.
 */
export async function recountWaitingHandler(ctx: MutationCtx, args: ObjectType<typeof stepArgs>): Promise<null> {
  const page = await ctx.db.query('sites').paginate({ cursor: args.cursor, numItems: 1 })
  for (const site of page.page) await ctx.db.patch(site._id, { waitingBytes: await waitingSum(ctx, site._id) })
  return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
}
