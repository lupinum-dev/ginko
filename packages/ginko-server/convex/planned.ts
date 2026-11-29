// "Geplant für einen Tag" on the page Changes (slice 4, B1): the rows of lib/planned.ts for the signed-in member.
import { v } from 'convex/values'
import { query } from './_generated/server'
import { actorFor } from './lib/access'
import { plannedRows } from './lib/planned'

export const list = query({
  // The page's filters (round T7): "Nur meine", an area, one entry. They apply before the cap, so a filter never hides a
  // row that exists.
  args: { site: v.string(), mine: v.optional(v.boolean()), brick: v.optional(v.string()), entry: v.optional(v.string()) },
  handler: async (ctx, { site, ...only }) => plannedRows(ctx, await actorFor(ctx, site), only),
})
