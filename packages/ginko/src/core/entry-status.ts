// One status for an entry (design V2 5.13 part 1): what visitors see now, and what waits. Every reader (the platform's
// lists and editor, the Studio, later Changes, the agent door and `ginko diff`) asks this function, so they cannot
// disagree. It returns data; the reader words it in its own language.
import { occurrence } from './changes.ts'
import { shownOn, shownUntil } from './resolve.ts'
import type { Brick, Json } from './types.ts'
import type { SiteWeek } from './time.ts'

/** A moment in ms since the epoch. */
export type Time = number
/** A day, `YYYY-MM-DD`, in the site's time zone. */
export type Day = string

/** Why a plan did not go online: a link that leads nowhere, fields that fail the full check, an import after its time, or an error of the run. */
export type StopReason = { code: 'link'; href: string } | { code: 'invalid'; fields: string[]; cause?: { key: string; params?: Record<string, string | number> } } | { code: 'late' } | { code: 'failed' }

/** What a request asks for (`add` is a new entry: it has no row of its own to show it on). */
export type RequestOp = 'publish' | 'unpublish' | 'save' | 'add' | 'remove'

/**
 * One thing that waits. `by` is a user id; a file entry and an imported plan have no person. A `planned` with
 * `request` is a draft's publish request with a yes for a later time (R4, F2): the yes is given, the time is set, and
 * nobody planned it in the editor, so it has no `by`.
 */
export type Waiting =
  | { kind: 'planned'; at: Time; by?: string; request?: true }
  | { kind: 'stopped'; at: Time; by?: string; reason: StopReason; change?: { from: Day; fields: string[] } }
  | { kind: 'unpublished'; by?: string; since: Time }
  | { kind: 'change'; from: Day; until?: Day; yearly?: true; name?: string; fields: string[]; by?: string }
  | { kind: 'request'; id?: string; op: RequestOp; by?: string; at?: Time; from?: Day; group?: string; mine?: true; yesAt?: Time }
  | { kind: 'ends'; on: Day }

/**
 * `ended`: it was online, and `showUntil` took it off the website. `now` and `waiting` are independent (spec 5.13.1):
 * an ended entry can still have unpublished changes. `waiting` is empty when nothing waits.
 */
export interface EntryStatus {
  now: 'online' | 'draft' | 'ended'
  waiting: Waiting[]
}

/** What `statusOf` reads of an entry. */
export interface StatusInput {
  data: Record<string, Json | undefined>
  state: 'draft' | 'live'
  publishAt?: Time
  publishBy?: string
  stopped?: { at: Time; by?: string; reason: StopReason }
  /** Saved changes of an online entry that are not on the website yet. */
  unpublished?: { by?: string; since: Time }
  /** The entry's dated changes still to come (D117), waiting or stopped on their day (`stopped`, D103 reasons). */
  changes?: readonly { from: Day; until?: Day; yearly?: true; name?: string; fields: string[]; by?: string; stopped?: { at: Time; reason: StopReason } }[]
  /**
   * The entry's requests that wait: open ones, and ones with a yes for a later time (`yesAt`, a release member). `id`,
   * `by`, `at` (when it was asked) and `from` only when the reader may know who asked; `mine` when the reader asked.
   */
  requests?: readonly { id?: string; op: RequestOp; by?: string; at?: Time; from?: Day; group?: string; mine?: true; yesAt?: Time }[]
}

/**
 * The status of `entry` of `brick` on `today` (the site's day). A draft has at most one of `planned` and `stopped`
 * of its own. Its requests come next (one with a yes for a later time is `planned`: the yes is given, R4); an online
 * entry's come after its unpublished changes. The dated changes follow in the order of their days, in every state (D124): a waiting one
 * as `change`, one that stopped on its day as `stopped` with the `change` it was.
 */
export function statusOf(brick: Brick, entry: StatusInput, today: Day, week: SiteWeek): EntryStatus {
  const waiting: Waiting[] = []
  if (entry.state === 'draft') {
    if (entry.publishAt !== undefined) waiting.push({ kind: 'planned', at: entry.publishAt, ...(entry.publishBy ? { by: entry.publishBy } : {}) })
    else if (entry.stopped) waiting.push({ kind: 'stopped', at: entry.stopped.at, ...(entry.stopped.by ? { by: entry.stopped.by } : {}), reason: entry.stopped.reason })
    waiting.push(...requestsOf(entry), ...changesOf(entry, today))
    return { now: 'draft', waiting }
  }
  if (entry.unpublished) waiting.push({ kind: 'unpublished', ...(entry.unpublished.by ? { by: entry.unpublished.by } : {}), since: entry.unpublished.since })
  waiting.push(...requestsOf(entry), ...changesOf(entry, today))
  if (!shownOn(brick, entry.data, today, week)) return { now: 'ended', waiting }
  const on = shownUntil(brick, entry.data, week)
  if (on !== undefined) waiting.push({ kind: 'ends', on })
  return { now: 'online', waiting }
}

/**
 * The requests of `entry` as waiting things, in the order given. A draft's publish request with a yes for a later time
 * is `planned` at that time (R4); every other request, also one with a yes (`yesAt`), stays a `request`.
 */
function requestsOf(entry: StatusInput): Waiting[] {
  return (entry.requests ?? []).map((r): Waiting => (r.yesAt !== undefined && r.op === 'publish' && entry.state === 'draft'
    ? { kind: 'planned', at: r.yesAt, request: true }
    : { kind: 'request', ...r }))
}

/**
 * The dated changes of `entry` as waiting things, in the order of their next day. A change with an end is named by its
 * time that comes next (`occurrence`: a yearly one's of this or next year, round O3) and left out while it holds on
 * `today`; it is no longer coming. A change for good and a stopped one keep their stored day.
 */
function changesOf(entry: StatusInput, today: Day): Waiting[] {
  const out: { day: Day; waiting: Waiting }[] = []
  for (const c of entry.changes ?? []) {
    const by = c.by ? { by: c.by } : {}
    const name = c.name ? { name: c.name } : {}
    const fields = [...c.fields]
    if (c.stopped) out.push({ day: c.from, waiting: { kind: 'stopped', at: c.stopped.at, ...by, reason: c.stopped.reason, change: { from: c.from, fields } } })
    else if (c.until === undefined) out.push({ day: c.from, waiting: { kind: 'change', from: c.from, ...name, fields, ...by } })
    else {
      const time = occurrence(c, today)
      if (time && time.from > today) out.push({ day: time.from, waiting: { kind: 'change', from: time.from, until: time.until, ...(c.yearly ? { yearly: c.yearly } : {}), ...name, fields, ...by } })
    }
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).map((o) => o.waiting)
}
