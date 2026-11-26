// The storage migration of entries (internals/migrations.md): trees into `entryTrees`, the site counters recounted.
// Registered as `entries:migrateStorage`, `entries:recountStorage` and `entries:storageStatus`.
import { entryBytes, type Schema } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { treesOf, type Data } from '../content'
import { storageSums } from '../lifecycle'
import { BUDGET } from '../write'
import { putTrees, readTreesJson } from '../trees'
import { advance, stepArgs } from '../migrations'

/** Change kinds that alter what the public bundle shows: before `contentAt`, the newest of them was an entry's `updatedAt`. */
const CONTENT_KINDS = new Set(['create', 'save', 'confirm', 'undo', 'restore', 'publish'])

export async function migrateStorageHandler(ctx: MutationCtx, args: ObjectType<typeof stepArgs>): Promise<null> {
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

export async function recountStorageHandler(ctx: MutationCtx, args: ObjectType<typeof stepArgs>): Promise<null> {
  const page = await ctx.db.query('sites').paginate({ cursor: args.cursor, numItems: 1 })
  for (const site of page.page) {
    const rows = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site._id)).collect()
    await ctx.db.patch(site._id, storageSums(rows))
  }
  return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
}

export const storageStatusArgs = { cursor: v.optional(v.union(v.string(), v.null())) }

export async function storageStatusHandler(ctx: QueryCtx, args: ObjectType<typeof storageStatusArgs>) {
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
