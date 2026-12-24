// The Studio's icon picker and preview (`format: 'icon'` texts): the matches and the drawings come from here, so the
// Studio does not ship the icon set.
import { v } from 'convex/values'
import { query } from './_generated/server'
import { actorFor } from './lib/access'
import { findIcons, iconDrawing } from './lib/icons'
import type { IconDrawing } from '@lupinum/ginko/internal'

/** Icons whose name holds every typed word, for a signed-in member of the site. `limit` is at most 48. */
export const find = query({
  args: { site: v.string(), text: v.string(), limit: v.number() },
  handler: async (ctx, { site, text, limit }) => {
    await actorFor(ctx, site)
    return findIcons(text.slice(0, 100), Math.max(0, Math.min(48, Math.floor(limit))))
  },
})

/**
 * The drawings of the icons `names` (bare names) by name, for the Studio's preview: the bundle it builds from the form
 * carries them like the platform's own. An unknown name is left out; at most 500 names are read.
 */
export const drawings = query({
  args: { site: v.string(), names: v.array(v.string()) },
  handler: async (ctx, { site, names }) => {
    await actorFor(ctx, site)
    const out: Record<string, IconDrawing> = {}
    for (const name of names.slice(0, 500)) {
      const drawing = iconDrawing(name.slice(0, 100))
      if (drawing) out[name] = drawing
    }
    return out
  },
})
