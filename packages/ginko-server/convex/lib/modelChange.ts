// The renames and removals of a release's new migrations on the rows that hold field values besides the entries (D4):
// unpublished changes, dated changes, open proposals and saved views; and a removed brick, deleted for good by the
// trash's purge path. History rows, ops and the ledger keep what they said. The entries themselves change in
// release.ts (core releaseData), in the same transaction.
import type { Json } from '@lupinum/ginko'
import { stepPath, stepPrints, stepRoots, stepValues, type MigrationStep, type Schema } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { dropDated, syncDatedRefs } from './dated'
import { historyText, msg } from './history'
import { purgeEntry, type Counters, type OwnRows } from './lifecycle'
import { dropPending, syncPendingRefs } from './pending'
import { closeProposal, syncProposalRefs } from './policy'
import { countWaiting, waitingBytes } from './waiting'

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Why an open proposal went stale in a release: what it changes is gone from the site (copy: needs ruling). */
function staleOf(by: string) {
  const message = msg('history.staleModelChanged')
  return { status: 'stale' as const, reason: historyText(message, 'de', undefined), reasonMsg: message, decidedBy: by, decidedAt: Date.now() }
}

/**
 * The steps of one brick on its unpublished changes, dated changes, open proposals and views. A row left with no field
 * goes: unpublished changes are dropped, a dated change is cancelled with its run, an open proposal goes stale with a
 * reason. A row that shrinks or grows changes the site's waiting bytes by as much (lib/waiting.ts). `by` decides the
 * stale proposals (the release's actor).
 */
export async function stepRows(ctx: MutationCtx, site: Id<'sites'>, next: Schema, brick: string, steps: readonly MigrationStep[], by: string) {
  for (const p of await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', site)).collect()) {
    if (p.brick !== brick) continue
    const fields = stepValues(steps, p.fields, 'replace')
    if (!Object.keys(fields).length) { await dropPending(ctx, p); continue }
    const prints = stepPrints(steps, p.prints)
    await ctx.db.patch(p._id, { fields, prints, revs: stepRoots(steps, p.revs) })
    await countWaiting(ctx, site, waitingBytes({ fields, prints }) - waitingBytes(p))
    await syncPendingRefs(ctx, next, { ...p, fields })
  }
  for (const d of await ctx.db.query('datedChanges').withIndex('by_site_brick', (q) => q.eq('site', site).eq('brick', brick)).collect()) {
    const fields = stepValues(steps, d.fields, 'replace')
    if (!Object.keys(fields).length) { await dropDated(ctx, d); continue }
    const prints = stepPrints(steps, d.prints)
    await ctx.db.patch(d._id, { fields, prints, revs: stepRoots(steps, d.revs) })
    await countWaiting(ctx, site, waitingBytes({ fields, prints }) - waitingBytes(d))
    await syncDatedRefs(ctx, next, { ...d, fields })
  }
  for (const p of await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', site).eq('status', 'open').eq('brick', brick)).collect()) {
    const patch = stepProposal(p, steps, by)
    if (patch.status === 'stale') await closeProposal(ctx, p, { ...patch, status: 'stale' })
    else {
      await ctx.db.patch(p._id, patch)
      await syncProposalRefs(ctx, next, { ...p, ...patch })
    }
  }
  for (const view of await ctx.db.query('views').withIndex('by_site_user_brick', (q) => q.eq('site', site)).collect()) {
    if (view.brick !== brick) continue
    const query = view.query as { text?: string; filters?: Record<string, Json>; sort?: { field: string; dir: 'asc' | 'desc' } }
    const filters = query.filters && stepRoots(steps, query.filters)
    const sort = query.sort && stepRoots(steps, { [query.sort.field]: query.sort.dir })
    const [field, dir] = sort ? (Object.entries(sort)[0] ?? []) : []
    await ctx.db.patch(view._id, { query: {
      ...(query.text === undefined ? {} : { text: query.text }),
      ...(filters && Object.keys(filters).length ? { filters } : {}),
      ...(field !== undefined && dir !== undefined ? { sort: { field, dir } } : {}),
    } })
  }
}

/**
 * An open proposal after the steps: its fields (`args.fields`, `args.data`), confirmed leaves, the revs it saw and both
 * sides it shows. One whose fields and confirmed leaves were all removed goes stale.
 */
function stepProposal(p: Doc<'proposals'>, steps: readonly MigrationStep[], by: string): Partial<Doc<'proposals'>> {
  const args = isRecord(p.args) ? { ...p.args } : p.args
  if (!isRecord(args)) return {}
  const named = (a: Record<string, Json>) => [...(isRecord(a.fields) ? Object.keys(a.fields) : []), ...(Array.isArray(a.confirm) ? a.confirm : [])].length
  const before = named(args)
  if (isRecord(args.fields)) args.fields = stepValues(steps, args.fields, 'replace')
  if (isRecord(args.data)) args.data = stepValues(steps, args.data, 'replace')
  if (Array.isArray(args.confirm)) {
    const confirm: Json[] = []
    for (const path of args.confirm) {
      const now = typeof path === 'string' ? stepPath(steps, path) : path
      if (now !== undefined) confirm.push(now)
    }
    args.confirm = confirm
  }
  const base = isRecord(p.base) && isRecord(p.base.fieldRevs) ? { ...p.base, fieldRevs: stepRoots(steps, p.base.fieldRevs) } : p.base
  const side = (value: Json | undefined) => (isRecord(value) ? stepValues(steps, value, 'replace') : value)
  return {
    args, base, ...(p.before === undefined ? {} : { before: side(p.before as Json) }), ...(p.after === undefined ? {} : { after: side(p.after as Json) }),
    ...(p.op === 'save' && before > 0 && named(args) === 0 ? staleOf(by) : {}),
  }
}

/**
 * Deletes a removed brick for good: each entry (the trash's purge path: unpublished and dated changes, slugs, file
 * references, trees, the row, and a planned publishing run), then its open proposals (stale), views, sent reminders and
 * its key in `sites.orderRevs`. No history row per entry: the release writes one row that names the brick and the count.
 * The site's counters are the release's to write; `purgeEntry` changes a scratch copy here.
 */
export async function purgeBrick(ctx: MutationCtx, site: Doc<'sites'>, brick: string, entries: readonly Doc<'entries'>[], by: string) {
  const scratch: Counters = { contentRev: 0, entryCount: 0, bytes: 0, trashBytes: 0, treeBytes: 0 }
  // Read at once: a lookup per entry and table passes Convex's 4,096 lookups before RELEASE_LIMITS.purged entries.
  const own = new Map<string, OwnRows>(entries.map((entry) => [entry._id, { pending: [], dated: [], slugs: [], refs: [] }]))
  for (const p of await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', site._id)).collect()) own.get(p.entry)?.pending.push(p)
  for (const d of await ctx.db.query('datedChanges').withIndex('by_site_brick', (q) => q.eq('site', site._id).eq('brick', brick)).collect()) own.get(d.entry)?.dated.push(d)
  for (const slug of await ctx.db.query('slugs').withIndex('by_key', (q) => q.eq('site', site._id).eq('brick', brick)).collect()) own.get(slug.entry)?.slugs.push(slug)
  for (const ref of await ctx.db.query('fileRefs').withIndex('by_site_holder', (q) => q.eq('site', site._id).eq('holder', 'entry')).collect()) own.get(ref.holderId)?.refs.push(ref)
  for (const entry of entries) {
    if (entry.publishJob) await ctx.scheduler.cancel(entry.publishJob)
    await purgeEntry(ctx, scratch, entry, own.get(entry._id))
  }
  for (const p of await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', site._id).eq('status', 'open').eq('brick', brick)).collect()) {
    await closeProposal(ctx, p, staleOf(by))
  }
  for (const view of await ctx.db.query('views').withIndex('by_site_user_brick', (q) => q.eq('site', site._id)).collect()) {
    if (view.brick === brick) await ctx.db.delete(view._id)
  }
  for (const r of await ctx.db.query('reminders').withIndex('by_site_brick_week_user', (q) => q.eq('site', site._id).eq('brick', brick)).collect()) await ctx.db.delete(r._id)
}
