// Drafts and online entries: publish now or at a time, unpublish, and the scheduled job that publishes a planned draft.
import { v } from 'convex/values'

export const publishArgs = {
  site: v.string(),
  opId: v.string(),
  task: v.optional(v.string()),
  entry: v.string(),
  lifeRev: v.number(),
  /** A draft only. Absent: online now. Present: online at this time (ms, in the future, within a year). */
  at: v.optional(v.number()),
  /** An online entry only: its unpublished changes start on this day as a dated change (D125). */
  from: v.optional(v.string()),
  /**
   * The entry rev the person saw. For a live entry's unpublished changes a newer save refuses the publish; for a draft
   * with a time, content saved since refuses the plan (D105).
   */
  rev: v.optional(v.number()),
}
