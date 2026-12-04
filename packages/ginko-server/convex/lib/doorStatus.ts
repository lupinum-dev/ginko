// The status the agent door gives an entry (`ginko_read`, `ginko_search`): the core's own (`statusOfRow`, D113), the
// same as the Studio's list, so the door and the Studio cannot disagree. Only the words for the model are the door's:
// times as ISO text, and no person ids.
import type { ChangeName, EntryStatus, Schema, Waiting } from '@lupinum/ginko/internal'
import { todayIn } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import type { Actor } from './access'
import { datedByBrick } from './dated'
import { rowRequest, statusOfRow } from './list'
import { pendingBySite } from './pending'

/** One waiting thing as the door says it: the core's kind with its days or time, no person. */
export type DoorWaiting =
  | { kind: 'planned' | 'stopped' | 'unpublished'; at: string }
  | { kind: 'change'; from: string; until?: string; yearly?: true; name?: ChangeName; fields: string[] }
  | { kind: 'request'; op: string; from?: string }
  | { kind: 'ends'; on: string }

export interface DoorStatus { status: EntryStatus['now']; waiting?: DoorWaiting[] }

const iso = (ms: number) => new Date(ms).toISOString()

function doorWaiting(w: Waiting): DoorWaiting {
  switch (w.kind) {
    case 'planned': return { kind: 'planned', at: iso(w.at) }
    case 'stopped': return { kind: 'stopped', at: iso(w.at) }
    case 'unpublished': return { kind: 'unpublished', at: iso(w.since) }
    case 'change': return { kind: 'change', from: w.from, ...(w.until ? { until: w.until } : {}), ...(w.yearly ? { yearly: w.yearly } : {}), ...(w.name ? { name: w.name } : {}), fields: w.fields }
    case 'request': return { kind: 'request', op: w.op, ...(w.from ? { from: w.from } : {}) }
    case 'ends': return { kind: 'ends', on: w.on }
  }
}

/** `status` always; `waiting` only when something waits. */
export function doorStatus(status: EntryStatus): DoorStatus {
  return { status: status.now, ...(status.waiting.length ? { waiting: status.waiting.map(doorWaiting) } : {}) }
}

/**
 * The status of each row (keyed by its Convex id), read as the Studio's list reads it: the site's unpublished changes,
 * and per brick its dated changes and open requests. Each brick is read once, however many of its rows are asked.
 */
export async function statusesOf(ctx: QueryCtx, actor: Actor, rows: readonly Doc<'entries'>[]): Promise<Map<string, DoorStatus>> {
  const schema = actor.site.schema as Schema
  const today = todayIn(schema.timeZone)
  const viewer = { user: actor.user.id, approver: actor.role !== 'staff' }
  const held = rows.length ? await pendingBySite(ctx, actor.site._id) : new Map()
  const out = new Map<string, DoorStatus>()
  for (const brickKey of new Set(rows.map((row) => row.brick))) {
    const brick = schema.bricks[brickKey]
    if (!brick) continue
    const dated = await datedByBrick(ctx, actor.site._id, brickKey)
    const open = await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', actor.site._id).eq('status', 'open').eq('brick', brickKey)).collect()
    for (const row of rows) {
      if (row.brick !== brickKey) continue
      const requests = open.filter((p) => p.entry === row._id).map((p) => rowRequest(p, viewer))
      out.set(row._id, doorStatus(statusOfRow(brick, row, held.get(row._id), today, schema.week, dated.get(row._id), requests)))
    }
  }
  return out
}
