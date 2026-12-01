// The ledger of applied migration files (`migrationsApplied`), read as stored descriptors. A row written before
// migration files (one filled field: `brick`, `fills`, `fingerprint`) reads as a migration with that one fill
// (internals/migrations.md).
import { KEEP_OLD, type MigrationDescriptor } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'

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
