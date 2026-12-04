// Steps 1, 2 and 4 of the shared write flow (SPEC 4.1): who, repeated op, may they.
// Every write operation goes through `beginOp` and ends with `finishOp`.
import type { Json, Task } from '@lupinum/ginko'
import { roleTasks, sha256, stableJson, type Schema } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../_generated/dataModel'
import type { ActionCtx, MutationCtx, QueryCtx } from '../_generated/server'
import { auth } from '../auth'
import { isRev, OP_ID } from './input'

import { fail } from './fail'

// Errors carry a code, a catalog key and a message in the caller's language (SPEC 11); see `fail`.
export { fail, type ErrorCode } from './fail'

export interface User { id: string; email?: string }

/**
 * The signed-in user, read live from the Better Auth session. The Convex JWT only names the
 * session (`sid`); `auth.getUser` checks that session row, so a revoked or deleted session
 * loses access at once instead of at token expiry.
 */
export async function currentUser(ctx: QueryCtx | ActionCtx): Promise<User> {
  const user = await auth.getUser(ctx)
  if (!user) fail('FORBIDDEN', 'errors.signInRequired')
  // Invites and admin rights follow the email, so only a proven address counts.
  return { id: user.id, ...(user.email && user.emailVerified ? { email: user.email } : {}) }
}

export interface Actor {
  user: User
  site: Doc<'sites'>
  /** `staff`: a member with a role key (`roleKey`); owners and admins hold every right without one. */
  role: 'admin' | 'owner' | 'staff'
  /** A staff member's role, as stored on the membership. */
  roleKey?: string
  /** The `brick.task` refs a staff member holds, computed from the role and the current model at every call (D145). */
  held: string[]
  /** The part of `held` that waits for a yes (`withYes` of the role). */
  withYes: string[]
  /** Set when the call came through the agent door (SPEC 16): the person's key, for the change log. */
  agentKey?: Id<'agentKeys'>
  /** Set only while an approved proposal is applied (SPEC 17): the approver. The write goes direct and names them in the change row. */
  approvedBy?: string
  /** Set when the assistant asked to "show me first" (`propose: true`, SPEC 16): this call becomes a proposal even where the person could write directly. */
  forceProposal?: boolean
  /**
   * Set only by `entries.savePeriod` (rule 3 of `repeats`), after it checked the period task, its fields and its period:
   * the create, save and publish it runs then accept that task. A direct call with a period task never has it.
   */
  periodDoor?: true
}

/** Step 1: the user must be admin or a member of the site. Unknown site and foreign site look the same. */
export async function actorFor(ctx: QueryCtx, siteSlug: string): Promise<Actor> {
  const user = await currentUser(ctx)
  const site = await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', siteSlug)).unique()
  if (!site) fail('FORBIDDEN', 'errors.noAccess')
  const actor = await memberOf(ctx, site, user)
  if (!actor) fail('FORBIDDEN', 'errors.noAccess')
  return actor
}

/**
 * Role and rights (from the role and the current model, D145) of a user on a site right now, or null when they are neither admin nor member. A site that is
 * being deleted has no access for anyone (also not for agent keys and scheduled approvals), unless `deleting`
 * is set: only the cancel and status calls of `sites.ts` do that.
 */
export async function memberOf(ctx: QueryCtx, site: Doc<'sites'>, user: User, opts: { deleting?: boolean } = {}): Promise<Actor | null> {
  if (site.deleting && !opts.deleting) return null
  const admin = await ctx.db.query('admins').withIndex('by_user', (q) => q.eq('user', user.id)).unique()
  if (admin) return { user, site, role: 'admin', held: [], withYes: [] }
  const member = await ctx.db.query('memberships').withIndex('by_user_site', (q) => q.eq('user', user.id).eq('site', site._id)).unique()
  if (!member) return null
  if (member.role === 'owner') return { user, site, role: 'owner', held: [], withYes: [] }
  const { held, withYes } = roleTasks(site.schema as Schema, member.role)
  return { user, site, role: 'staff', roleKey: member.role, held, withYes }
}

/** What a stored role is to the platform: an owner, or staff with a role key. */
export const kindOf = (role: string): 'owner' | 'staff' => (role === 'owner' ? 'owner' : 'staff')

/** Who a change row names: a person (with their agent key when the agent door made the call), or the system. */
export interface By { actor: string; via?: 'agent'; agentKey?: Id<'agentKeys'>; approvedBy?: string }
export const SYSTEM: By = { actor: 'system' }
export const byOf = (actor: Actor): By => ({
  actor: actor.user.id,
  ...(actor.agentKey ? { via: 'agent', agentKey: actor.agentKey } : {}),
  ...(actor.approvedBy ? { approvedBy: actor.approvedBy } : {}),
})

/**
 * Step 4 (SPEC 2.7): admin and owner may do everything on the site. Staff needs a granted
 * task of this brick and kind whose fields cover every touched root field. A create task without `fields` fills every
 * field; with `fields` it covers those, its prefill keys and, with their default value only,
 * the fields that have a default. One exception: staff
 * may change an entry they created themselves (`createdBy`, set by `createAs`) with
 * a create task of its brick that they still hold. Such an entry is theirs: the create task covers every field of the
 * change, whatever its `fields` list. They may also remove it with that task while it is a draft that was never online
 * and never planned (`neverOut`), so a no to their add does not leave them a draft they cannot delete (slice 4, A2a).
 * The platform and the agent door both decide this here.
 */
export function authorize(actor: Actor, schema: Schema, need: { task?: string; brick: string; kind: Task['kind']; fields?: string[]; values?: Record<string, Json>; entry?: Pick<Doc<'entries'>, 'createdBy' | 'state' | 'nameFixed' | 'publishAt'> }) {
  if (actor.role !== 'staff') return
  const task = grantedTask(actor, schema, need.brick, need.task)
  const covers = (held: Task) => (need.fields ?? []).every((f) => held.kind === 'edit' ? held.fields.includes(f) : held.kind !== 'create' || createCovers(schema, need.brick, held, f, need.values))
  if (need.kind === 'edit' && task?.kind === 'create' && createdBy(actor, need.entry)) return
  if (need.kind === 'remove' && task?.kind === 'create' && ownNeverOut(actor, need.entry)) return
  if (actor.periodDoor && task?.kind === 'period' && (need.kind === 'create' || need.kind === 'edit')) return
  if (!task || task.kind !== need.kind || !covers(task)) fail('FORBIDDEN', 'errors.notYourTask')
}

/**
 * Whether a create task covers the root field `key`: all fields without `fields`, else those and its prefill. A field the
 * task does not list but that has a default takes only that default (or no value, when `values` is not given).
 */
function createCovers(schema: Schema, brickKey: string, task: Extract<Task, { kind: 'create' }>, key: string, values?: Record<string, Json>): boolean {
  if (!task.fields || task.fields.includes(key) || Object.hasOwn(task.prefill ?? {}, key)) return true
  const field = schema.bricks[brickKey]?.fields[key]
  return field?.default !== undefined && values !== undefined && stableJson(values[key]) === stableJson(field.default)
}

/**
 * A draft that never went online and was never planned: `nameFixed` is set the first time an entry is planned or goes
 * online, and never taken back (D96).
 */
const neverOut = (entry: Pick<Doc<'entries'>, 'state' | 'nameFixed' | 'publishAt'>) => entry.state === 'draft' && !entry.nameFixed && entry.publishAt === undefined

/** Staff's own draft that was never out: their create task removes it (`authorize`, A2a). */
const ownNeverOut = (actor: Actor, entry: Pick<Doc<'entries'>, 'createdBy' | 'state' | 'nameFixed' | 'publishAt'> | undefined) =>
  !!entry && createdBy(actor, entry) && neverOut(entry)

/**
 * The create task through which staff may remove this entry (A2a), as `brick.task`; none for anyone else. The editor
 * offers its remove action with it (slice 4, R2), so the rule stays here.
 */
export function removeWith(actor: Actor, schema: Schema, entry: Doc<'entries'>): string | undefined {
  if (actor.role !== 'staff' || !ownNeverOut(actor, entry)) return undefined
  const def = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  const task = (def?.tasks ?? []).find((t) => t.kind === 'create' && actor.held.includes(`${entry.brick}.${t.id}`))
  return task ? `${entry.brick}.${task.id}` : undefined
}

/** Whether `actor` created this entry. Entries made before `createdBy` existed, and by owners or admins, have none. */
export const createdBy = (actor: Actor, entry: Pick<Doc<'entries'>, 'createdBy'> | null | undefined): boolean =>
  entry?.createdBy !== undefined && entry.createdBy === actor.user.id

/**
 * Like `authorize` for operations that belong to no single task (publish, unpublish, SPEC 15):
 * staff needs any granted task of this brick that creates or edits.
 */
export function authorizeWriter(actor: Actor, schema: Schema, need: { task?: string; brick: string }) {
  if (actor.role !== 'staff') return
  const task = grantedTask(actor, schema, need.brick, need.task)
  if (actor.periodDoor && task?.kind === 'period') return
  if (task?.kind !== 'create' && task?.kind !== 'edit') fail('FORBIDDEN', 'errors.notYourTask')
}

/** The task a `TaskRef` (`brick.id`) names, if it belongs to this brick and the actor holds it. */
function grantedTask(actor: Actor, schema: Schema, brickKey: string, ref: string | undefined): Task | undefined {
  const brick = Object.hasOwn(schema.bricks, brickKey) ? schema.bricks[brickKey] : undefined
  // `task` is a TaskRef `brick.id` (SPEC 2.7), the same form as held tasks and tasks.prefill; it must name this brick.
  const [taskBrick, taskId, ...rest] = (ref ?? '').split('.')
  const named = taskBrick === brickKey && taskId && rest.length === 0 && actor.held.includes(ref!)
  return named ? brick?.tasks?.find((t) => t.id === taskId) : undefined
}

/**
 * Step 2: a known opId with the same argument hash returns the stored result; a different
 * hash is OP_REUSED. Returns undefined for a new op.
 */
export async function replayed(ctx: QueryCtx, actor: Actor, opId: string, args: Json): Promise<{ hash: string; result?: Json }> {
  if (!OP_ID.test(opId)) fail('INVALID', 'errors.actionIdInvalid')
  const hash = sha256(stableJson(args))
  const row = await ctx.db.query('ops').withIndex('by_site_actor_op', (q) => q.eq('site', actor.site._id).eq('actor', actor.user.id).eq('opId', opId)).unique()
  if (!row) return { hash }
  if (row.hash !== hash) fail('OP_REUSED', 'errors.actionReusedWithOtherContent')
  return { hash, result: row.result as Json }
}

/** Last step: store the result so a retry after a lost answer gets the same one. */
export async function recordOp(ctx: MutationCtx, actor: Actor, opId: string, hash: string, result: Json) {
  await ctx.db.insert('ops', { site: actor.site._id, actor: actor.user.id, opId, hash, result, at: Date.now() })
}

/**
 * Steps 2 and 5 of a repeated op: replay the stored result, or run `run` and record its result.
 * Checks that need no loaded state belong before this call; checks after the replay go inside `run`.
 */
export async function idempotent<T extends Json>(ctx: MutationCtx, actor: Actor, args: { opId: string }, run: () => Promise<T>): Promise<T> {
  // The op hash covers every argument, so the full args object is passed; `Json` is only the stored shape.
  const { hash, result: stored } = await replayed(ctx, actor, args.opId, args as unknown as Json)
  if (stored !== undefined) return stored as T
  const result = await run()
  await recordOp(ctx, actor, args.opId, hash, result)
  return result
}

/** A revision from the client must be a whole number from 0 up. NaN would pass every `>` comparison of the conflict check. */
export function checkRev(value: number) {
  if (!isRev(value)) fail('INVALID', 'errors.versionInvalid')
}

/** Step 3: an ID must exist and belong to the site; anything else is NOT_FOUND, never a hint about other sites. */
export async function entryOf(ctx: QueryCtx, actor: Actor, id: string): Promise<Doc<'entries'>> {
  const normalized = ctx.db.normalizeId('entries', id)
  const entry = normalized ? await ctx.db.get(normalized) : null
  if (!entry || entry.site !== actor.site._id) fail('NOT_FOUND', 'errors.entryNotFound')
  return entry
}

/**
 * The stored entry a bundle id names on the site (D1), or null: `<brick>/<name>` by its name, a single by its brick
 * key, and a Convex id only for a collection entry without a name (until the upgrade of checkpoint 6). Removed entries
 * are found too; the caller decides what they mean.
 */
export async function entryByBundleId(ctx: QueryCtx, site: Doc<'sites'>, id: string): Promise<Doc<'entries'> | null> {
  const schema = site.schema as Schema
  const slash = id.indexOf('/')
  if (slash > 0) {
    const brick = id.slice(0, slash)
    const name = id.slice(slash + 1)
    return await ctx.db.query('entries').withIndex('by_site_brick_name', (q) => q.eq('site', site._id).eq('brick', brick).eq('name', name)).first()
  }
  if (Object.hasOwn(schema.bricks, id)) {
    if (schema.bricks[id]!.kind !== 'single') return null
    return await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site._id).eq('brick', id)).first()
  }
  const key = ctx.db.normalizeId('entries', id)
  const row = key ? await ctx.db.get(key) : null
  return row && row.site === site._id && row.kind === 'item' && row.name === undefined ? row : null
}

export type SiteId = Id<'sites'>
