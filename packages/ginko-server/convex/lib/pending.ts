// Unpublished changes (save without publishing): Speichern on a live entry, of a collection or a single, keeps the
// changed fields in `pendingChanges` instead of the entry. The website reads only the entry, the Studio reads both
// (`overlay`). Publishing writes them through the normal write path (entries.ts `applyPending` → `commitEntry`).
import type { Json } from '@lupinum/ginko'
import type { Schema } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { SYSTEM } from './access'
import { fileIdsOf, type Data, type Prints } from './content'
import { syncFileRefs, uploadIdsOf } from './write'
import { countWaiting, waitingBytes } from './waiting'

export type Pending = Doc<'pendingChanges'>

/** Whether a save of this entry waits as an unpublished change: every live entry does (a draft takes the save itself). */
export function keepsPending(entry: Pick<Doc<'entries'>, 'state'>): boolean {
  return (entry.state ?? 'live') === 'live'
}

export function pendingOf(ctx: QueryCtx, entry: Id<'entries'>): Promise<Pending | null> {
  return ctx.db.query('pendingChanges').withIndex('by_entry', (q) => q.eq('entry', entry)).unique()
}

/** The site's unpublished changes by entry: one read for a list of entries. */
export async function pendingBySite(ctx: QueryCtx, site: Id<'sites'>): Promise<Map<string, Pending>> {
  const rows = await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', site)).collect()
  return new Map(rows.map((row) => [row.entry as string, row]))
}

export const underRoot = (leaf: string, root: string) => leaf === root || leaf.startsWith(`${root}.`)

/** The entry as its unpublished changes make it: their fields and the prints under them over the stored ones. */
export function overlay(entry: Pick<Doc<'entries'>, 'data' | 'prints'>, pending: Pick<Pending, 'fields' | 'prints'> | null | undefined): { data: Data; prints: Prints } {
  if (!pending) return { data: entry.data as Data, prints: entry.prints }
  const roots = Object.keys(pending.fields)
  const data: Data = { ...(entry.data as Data) }
  for (const root of roots) {
    const value = pending.fields[root]
    if (value === null || value === undefined) delete data[root]
    else data[root] = value
  }
  const prints: Prints = Object.fromEntries(Object.entries(entry.prints).filter(([leaf]) => !roots.some((r) => underRoot(leaf, r))))
  Object.assign(prints, pending.prints)
  return { data, prints }
}

/** What the Studio shows about unpublished changes: since when, the last save, the fields. */
export function pendingInfo(pending: Pending, user?: string) {
  return {
    since: pending.since,
    at: pending.at,
    fields: Object.keys(pending.fields),
    ...(user !== undefined && pending.by === user ? { own: true } : {}),
  }
}

/**
 * Unpublished changes as an export carries them (backup.ts), without the person. `conflicts`: the fields that changed
 * online since their value was saved, which publishing refuses; the revisions that say so start anew in an import.
 */
export interface Unpublished { fields: Record<string, Json>; prints: Prints; since: number; at: number; conflicts?: string[] }

export function unpublishedOf(entry: Pick<Doc<'entries'>, 'fieldRevs'>, held: Pending): Unpublished {
  const conflicts = Object.keys(held.fields).filter((r) => (entry.fieldRevs[r] ?? 0) > (held.revs[r] ?? 0))
  return { fields: held.fields, prints: held.prints, since: held.since, at: held.at, ...(conflicts.length ? { conflicts } : {}) }
}

/** Stores the unpublished changes that came with an imported entry, all of whose fields are at `entry.rev`; nobody is named as their author. */
export async function insertUnpublished(ctx: MutationCtx, schema: Schema, entry: Pick<Doc<'entries'>, '_id' | 'site' | 'brick' | 'rev'>, { conflicts, ...row }: Unpublished) {
  const revs = Object.fromEntries(Object.keys(row.fields).map((r) => [r, conflicts?.includes(r) ? entry.rev - 1 : entry.rev]))
  await ctx.db.insert('pendingChanges', { site: entry.site, entry: entry._id, brick: entry.brick, ...row, revs, by: SYSTEM.actor })
  await countWaiting(ctx, entry.site, waitingBytes(row))
  await syncPendingRefs(ctx, schema, { site: entry.site, entry: entry._id, brick: entry.brick, fields: row.fields })
}

/**
 * Keeps the file references of an entry's unpublished changes (holder 'pending', one per entry) to exactly the files
 * they name, so the uploads sweep, the "unused" view and the trash treat those files as in use.
 */
export async function syncPendingRefs(ctx: MutationCtx, schema: Schema, pending: Pick<Pending, 'site' | 'entry' | 'brick' | 'fields'>) {
  const brick = Object.hasOwn(schema.bricks, pending.brick) ? schema.bricks[pending.brick] : undefined
  const ids = brick ? fileIdsOf(brick.fields, pending.fields as Data, { isUploadId: uploadIdsOf(ctx) }) : new Set<string>()
  await syncFileRefs(ctx, pending.site, 'pending', pending.entry, ids)
}

/**
 * Takes `roots` out of the unpublished changes after a save put them online at once (`entries.save` with `publish`):
 * the published value replaces what waited, the other fields keep waiting. An empty set goes.
 */
export async function dropPendingRoots(ctx: MutationCtx, schema: Schema, held: Pending, roots: readonly string[]) {
  if (!roots.some((r) => Object.hasOwn(held.fields, r))) return
  const fields = Object.fromEntries(Object.entries(held.fields).filter(([r]) => !roots.includes(r)))
  if (!Object.keys(fields).length) return dropPending(ctx, held)
  const revs = Object.fromEntries(Object.entries(held.revs).filter(([r]) => !roots.includes(r)))
  const prints = Object.fromEntries(Object.entries(held.prints).filter(([leaf]) => !roots.some((r) => underRoot(leaf, r))))
  await ctx.db.patch(held._id, { fields, revs, prints })
  await countWaiting(ctx, held.site, waitingBytes({ fields, prints }) - waitingBytes(held))
  await syncPendingRefs(ctx, schema, { ...held, fields })
}

/** Replaces the values of unpublished changes that only move a slug (lib/entries/names.ts): files and roots stay. */
export async function patchPendingFields(ctx: MutationCtx, held: Pending, fields: Pending['fields']) {
  await ctx.db.patch(held._id, { fields })
  await countWaiting(ctx, held.site, waitingBytes({ fields, prints: held.prints }) - waitingBytes(held))
}

/** Deletes unpublished changes with their file references. */
export async function dropPending(ctx: MutationCtx, held: Pending) {
  await syncFileRefs(ctx, held.site, 'pending', held.entry, new Set())
  // The stored row: a caller may hold a copy from before a patch in the same mutation.
  const stored = await ctx.db.get(held._id)
  if (!stored) return
  await countWaiting(ctx, held.site, -waitingBytes(stored))
  await ctx.db.delete(held._id)
}
