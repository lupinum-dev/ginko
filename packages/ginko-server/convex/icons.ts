// The Studio's icon picker (`format: 'icon'` texts): the matches and their drawings come from here, so the Studio does
// not ship the icon set.
import { v } from 'convex/values'
import { query } from './_generated/server'
import { actorFor } from './lib/access'
import { findIcons } from './lib/icons'

/** Icons whose name holds every typed word, for a signed-in member of the site. `limit` is at most 48. */
export const find = query({
  args: { site: v.string(), text: v.string(), limit: v.number() },
  handler: async (ctx, { site, text, limit }) => {
    await actorFor(ctx, site)
    return findIcons(text.slice(0, 100), Math.max(0, Math.min(48, Math.floor(limit))))
  },
})
