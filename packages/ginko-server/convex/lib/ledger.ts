// The ledger of applied migration files (`migrationsApplied`), read as stored descriptors. A row written before
// migration files (one filled field: `brick`, `fills`, `fingerprint`) reads as a migration with that one fill
// (internals/migrations.md).
import { KEEP_OLD, type DatedMigration, type MigrationDescriptor } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

type Row = Pick<Doc<'migrationsApplied'>, 'id' | 'rename' | 'remove' | 'fill' | 'keepOld' | 'brick' | 'fills' | 'fingerprint'>

export function ledgerDescriptor(row: Row): MigrationDescriptor {
  const old = row.brick !== undefined && row.fills !== undefined ? [{ brick: row.brick, field: row.fills, fingerprint: row.fingerprint ?? '' }] : []
  return { id: row.id, rename: row.rename ?? [], remove: row.remove ?? [], fill: row.fill ?? old, keepOld: row.keepOld ?? KEEP_OLD.days }
}

/** The bricks a ledger row changed: its fills, renames and removals. An undo of an older save there is refused (undoBlockOf). */
export function ledgerBricks(row: Row): string[] {
  const m = ledgerDescriptor(row)
  return [...new Set([...m.fill.map((f) => f.brick), ...m.rename.map((r) => r.from.split('.')[0]!), ...m.remove.map((path) => path.split('.')[0]!)])]
}

/** The ledger in the order of its releases, each migration with the time of the release that applied it (old names, D4). */
export async function datedLedger(ctx: QueryCtx, site: Id<'sites'>): Promise<DatedMigration[]> {
  const rows = await ctx.db.query('migrationsApplied').withIndex('by_site_id', (q) => q.eq('site', site)).collect()
  // One release writes its rows in id order, a moment apart.
  return rows.map((row) => ({ ...ledgerDescriptor(row), at: row._creationTime })).sort((a, b) => a.at - b.at)
}
