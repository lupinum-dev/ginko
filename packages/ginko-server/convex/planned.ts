// "Geplant für einen Tag" on the page Changes (slice 4, B1): the rows of lib/planned.ts for the signed-in member.
import { v } from 'convex/values'
import { query } from './_generated/server'
import { actorFor } from './lib/access'
import { plannedRows } from './lib/planned'

export const list = query({
  args: { site: v.string() },
  handler: async (ctx, args) => plannedRows(ctx, await actorFor(ctx, args.site)),
})
