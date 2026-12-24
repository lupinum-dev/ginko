// The arguments of `save` and `publish`, apart from their bodies so that save, datedSave, pending and publishing can
// name their type without importing each other. Registered in convex/entries.ts.
import { v } from 'convex/values'
import { changeName } from '../input'

export const saveArgs = {
  site: v.string(),
  opId: v.string(),
  task: v.optional(v.string()),
  entry: v.string(),
  baseRev: v.number(),
  /** Root field → value in storage format, or null to remove an optional field. A list is one field. */
  fields: v.record(v.string(), v.any()),
  /** Replace translatable values only in this locale; required with `confirm`. */
  locale: v.optional(v.string()),
  /** Leaf paths whose outdated translation in `locale` stays as is and counts as fresh. */
  confirm: v.optional(v.array(v.string())),
  /** Ignored: the server words the history line itself (`saveMsg`). Still accepted so older callers keep working. */
  sentence: v.optional(v.string()),
  /**
   * true: a save of a live entry goes online at once instead of waiting as unpublished changes (a task's
   * "Veröffentlichen", an assistant asked to publish). Only the saved fields go; other unpublished ones keep waiting.
   */
  publish: v.optional(v.literal(true)),
  /**
   * A day (`YYYY-MM-DD`, after the site's today, within a year): the saved fields become a dated change of an online
   * entry that starts on that day (D125); the entry and its unpublished changes stay as they are.
   */
  from: v.optional(v.string()),
  /**
   * With `from`: the last day of an exception. The fields lie over the entry's from `from` (today at the
   * earliest) to `until` and are never written into it; the same two days join their row.
   */
  until: v.optional(v.string()),
  /** With `until`: the holding exception this save edits (its end and values may change, its start may not). */
  change: v.optional(v.string()),
  /**
   * With `until`: the exception comes back every year on the same days. `from` may then lie up to a year
   * back; days whose time has passed this year wait for next year.
   */
  yearly: v.optional(v.literal(true)),
  /** With `until`: the exception's name ("Sommer"), 1 to 60 characters, trimmed; not translated. */
  name: v.optional(changeName),
}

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
