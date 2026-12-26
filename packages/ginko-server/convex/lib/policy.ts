// The approval policy (SPEC 17), in one place: which writes become proposals, and the proposal
// itself. The operations in entries.ts ask `needsProposal` after their checks passed and call
// `propose` instead of writing. Approving runs the same operation again (proposals.ts).
import type { Json, Task } from '@lupinum/ginko'
import { byteSize, type Schema } from '@lupinum/ginko/internal'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { fail, type Actor } from './access'
import { fileIdsOf, rootOf, type Data } from './content'
import { mailApproved, type Shows } from './approved'
import type { Recorded } from './history'
import { syncFileRefs, uploadIdsOf } from './write'

export type ProposalOp = Doc<'proposals'>['op']

/** Digest mail: the first open proposal of a site sends it this long later; later ones join it. */
export const DIGEST_DELAY = 10 * 60 * 1000
/** An open proposal holds the operation's arguments and the changed fields twice: keep it far below the 1 MiB row limit. */
const PROPOSAL_BYTES = 900 * 1024
/** Open proposals per site; more than this is a flood, not a review queue. */
export const OPEN_MAX = 200
/**
 * The stored bytes of a site's open proposals together. Reads of them (`openCount`, the digest, this check) stay far
 * below Convex's 16 MiB read limit however large single proposals are; over it a new one is refused as over `OPEN_MAX`.
 */
export const OPEN_BYTES = 6 * 1024 * 1024

/**
 * Whether agent writes of this key are proposals: the key's own switch (D145, ruling 8; a new key has it on). A key
 * stored before the switch has none until the migration `2026-11-29-key-review` gives it `oldReview`, so until then it
 * reads that value (internals/migrations.md).
 */
export function effectiveReview(key: Pick<Doc<'agentKeys'>, 'review'> | null, site: Pick<Doc<'sites'>, 'agentReview' | 'schema'>): boolean {
  return key?.review ?? oldReview(site)
}

/** Temporary (internals/migrations.md): what held before the switch was on the key, the site's setting, then `agents.review` of the stored model, then off. */
export function oldReview(site: Pick<Doc<'sites'>, 'agentReview' | 'schema'>): boolean {
  return site.agentReview ?? (site.schema as { agents?: { review?: boolean } }).agents?.review ?? false
}

/** Whether a held task waits for a yes: it is under the role's `withYes` (D145). */
const waits = (actor: Actor, brick: string, task: Task) => actor.withYes.includes(`${brick}.${task.id}`)

/** The tasks that may publish and unpublish (as `authorizeWriter`): create and edit (the period door names its task). */
const writes = (task: Task) => task.kind === 'create' || task.kind === 'edit'

/** The tasks of a brick that the actor holds; `ref` (a `brick.id` TaskRef) narrows to one. */
function heldTasks(actor: Actor, brick: string, ref?: string): Task[] {
  const schema = actor.site.schema as Schema
  const def = Object.hasOwn(schema.bricks, brick) ? schema.bricks[brick] : undefined
  const tasks = def?.tasks ?? []
  return tasks.filter((t) => actor.held.includes(`${brick}.${t.id}`) && (ref === undefined || ref === `${brick}.${t.id}`))
}

/**
 * Does this write wait for a yes? `entry` is the entry it touches; for `create` pass what the new
 * entry will be (`{ state: 'draft' }` for a plain draft). True when
 *  (a) staff holds the task under their role's `withYes` and the write touches live content (a draft is not
 *      live, so editing or removing one is direct; publish and unpublish always touch live content), or
 *  (b) the call came through an agent key whose effective review is on.
 *  (c) the assistant asked for it with `propose: true` (SPEC 16), whatever the entry's state.
 * Owners and admins in the platform are always direct. An approved proposal being applied is too.
 * For publish and unpublish no single task is named, so staff needs approval when any create or
 * edit task of the brick they hold is under `withYes`: the tasks `authorizeWriter` accepts. Through the period door the
 * named period task alone decides.
 */
export async function needsProposal(
  ctx: QueryCtx, actor: Actor, op: ProposalOp, taskRef: string | undefined, brick: string, entry: Pick<Doc<'entries'>, 'state'>,
): Promise<boolean> {
  if (actor.approvedBy) return false
  if (actor.forceProposal) return true
  if (entry.state === 'draft' && op !== 'publish' && op !== 'unpublish') return false
  if (actor.role === 'staff') {
    // Inside the period door the named period task alone decides (review R2): the door asked for it before it saved, so
    // the publish of the week's draft does not ask again with the other writing tasks the person holds.
    const all = (op === 'publish' || op === 'unpublish') && !actor.periodDoor
    const tasks = all ? heldTasks(actor, brick).filter(writes) : heldTasks(actor, brick, taskRef)
    if (tasks.some((t) => waits(actor, brick, t))) return true
  }
  if (actor.agentKey) return effectiveReview(await ctx.db.get(actor.agentKey), actor.site)
  return false
}

/**
 * Undo and restore write live content without a task of their own. Staff whose task waits for a yes
 * may not use them to get around the proposal: they propose the change again instead.
 */
export function directWriteRefused(actor: Actor, brick: string, taskRef: string | undefined): boolean {
  return actor.role === 'staff' && !actor.approvedBy && heldTasks(actor, brick, taskRef).some((t) => waits(actor, brick, t))
}

export function refuseDirectWrite(actor: Actor, brick: string, taskRef: string | undefined) {
  if (directWriteRefused(actor, brick, taskRef)) {
    fail('FORBIDDEN', 'errors.needsYesProposeAgain')
  }
}

/**
 * Undo has no proposal form, so an agent key under review may not undo live content: it would write
 * past the review (SPEC 17). `ginko_revert` goes back as a normal save, which becomes a proposal.
 */
export async function refuseAgentUndo(ctx: QueryCtx, actor: Actor, entry: Pick<Doc<'entries'>, 'state'>) {
  if (!actor.agentKey || actor.approvedBy || entry.state === 'draft') return
  if (effectiveReview(await ctx.db.get(actor.agentKey), actor.site)) fail('FORBIDDEN', 'errors.agentUndoNeedsReview')
}

/** The bytes a proposal row stores that grow with its content: the arguments, bases, both sides and its texts. */
export const proposalBytes = (p: Pick<Doc<'proposals'>, 'args' | 'base' | 'before' | 'after' | 'sentence' | 'msg'>): number => byteSize([p.args, p.base, p.before, p.after, p.sentence, p.msg])

export interface NewProposal extends Recorded {
  op: ProposalOp
  brick: string
  entry?: Id<'entries'>
  /** The arguments of the operation, as called (with `opId`). */
  args: Json
  /** Revisions the author saw: what the freshness check at approval compares against. */
  base: Json
  before?: Json
  after?: Json
}

/**
 * Stores the proposal and makes sure the site's digest mail is scheduled. The result tells the caller that nothing was written.
 * A save can replace the author's older open save of the same entry (`withdrawReplaced`).
 */
export async function propose(ctx: MutationCtx, actor: Actor, p: NewProposal): Promise<{ proposal: Id<'proposals'>; status: 'open' }> {
  if (byteSize([p.args, p.before, p.after]) > PROPOSAL_BYTES) fail('TOO_LARGE', 'errors.proposalTooLarge')
  if (p.op === 'save' && p.entry) await withdrawReplaced(ctx, actor, p.entry, p.args)
  const open = await ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', actor.site._id).eq('status', 'open')).take(OPEN_MAX)
  if (open.length >= OPEN_MAX) fail('INVALID', 'errors.tooManyOpenProposals', { openMax: OPEN_MAX })
  if (open.reduce((sum, row) => sum + proposalBytes(row), proposalBytes(p)) > OPEN_BYTES) fail('INVALID', 'errors.openProposalsTooLarge')
  const proposal = await ctx.db.insert('proposals', {
    site: actor.site._id, op: p.op, brick: p.brick, ...(p.entry ? { entry: p.entry } : {}),
    args: p.args, base: p.base, ...(p.before === undefined ? {} : { before: p.before }), ...(p.after === undefined ? {} : { after: p.after }),
    sentence: p.sentence, msg: p.msg, author: actor.user.id, via: actor.agentKey ? 'agent' : 'ui', ...(actor.agentKey ? { agentKey: actor.agentKey } : {}),
    status: 'open', createdAt: Date.now(),
  })
  await syncProposalRefs(ctx, actor.site.schema as Schema, (await ctx.db.get(proposal))!)
  await scheduleDigest(ctx, actor.site._id)
  return { proposal, status: 'open' }
}

/**
 * The files an open request would put into the content count as used (holder `proposal`), so the daily sweep, the Files
 * trash and "used in" keep them until it is decided. Replaces the references of one request with what it holds now.
 */
export async function syncProposalRefs(ctx: MutationCtx, schema: Schema, p: Pick<Doc<'proposals'>, '_id' | 'site' | 'brick' | 'args' | 'after'>) {
  await syncFileRefs(ctx, p.site, 'proposal', p._id, await proposalFiles(ctx, schema, p))
}

/** The files of this site that a request's values name. */
export async function proposalFiles(ctx: QueryCtx, schema: Schema, p: Pick<Doc<'proposals'>, 'site' | 'brick' | 'args' | 'after'>): Promise<Set<string>> {
  const fields = Object.hasOwn(schema.bricks, p.brick) ? schema.bricks[p.brick]!.fields : {}
  const args = (p.args ?? {}) as { fields?: Data; data?: Data }
  const ids = new Set<string>()
  for (const values of [p.after as Data | undefined, args.fields, args.data]) {
    for (const id of fileIdsOf(fields, values ?? {}, { isUploadId: uploadIdsOf(ctx) })) {
      const key = ctx.db.normalizeId('uploads', id)
      if (key && (await ctx.db.get(key))?.site === p.site) ids.add(id)
    }
  }
  return ids
}

/** The one way a request leaves `open`: it takes the new status, and its files are no longer held for it. */
export async function closeProposal(ctx: MutationCtx, p: Pick<Doc<'proposals'>, '_id' | 'site'>, patch: Partial<Doc<'proposals'>> & { status: Exclude<Doc<'proposals'>['status'], 'open'> }) {
  await ctx.db.patch(p._id, patch)
  await syncFileRefs(ctx, p.site, 'proposal', p._id, new Set())
}

/** The task a proposal was made with (`args.task`), if any. */
export const taskOf = (args: unknown): string | undefined => {
  const task = (args as { task?: unknown } | null)?.task
  return typeof task === 'string' ? task : undefined
}

/** What a save writes: its task, its language (the main one when none is given) and its root fields, confirmed leaves by their root. */
function scopeOf(schema: Schema, args: unknown) {
  const a = (args ?? {}) as { locale?: unknown; fields?: unknown; confirm?: unknown }
  const fields = typeof a.fields === 'object' && a.fields !== null ? Object.keys(a.fields) : []
  const confirm = Array.isArray(a.confirm) ? a.confirm.filter((c): c is string => typeof c === 'string') : []
  return { task: taskOf(args), locale: typeof a.locale === 'string' ? a.locale : schema.locales[0], roots: new Set([...fields, ...confirm.map(rootOf)]) }
}

/**
 * A save supersedes the author's older open saves of the same entry through the same task, door and language whose
 * fields it all writes again: the Studio's sheet starts from the open proposal, so sending it again carries every value
 * of it, and an assistant that sets the same field again means the newer value. The older one is withdrawn instead of
 * going stale when the newer one is approved. One with a field the new save leaves out stays open, since nothing
 * replaces that value (two edits of one dish through one task, a revert of only some fields).
 */
async function withdrawReplaced(ctx: MutationCtx, actor: Actor, entry: Id<'entries'>, args: Json) {
  const schema = actor.site.schema as Schema
  const via = actor.agentKey ? 'agent' : 'ui'
  const now = scopeOf(schema, args)
  const open = await ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => q.eq('site', actor.site._id).eq('author', actor.user.id).eq('status', 'open')).take(OPEN_MAX)
  for (const old of open) {
    if (old.op !== 'save' || old.entry !== entry || old.via !== via) continue
    const was = scopeOf(schema, old.args)
    if (was.task !== now.task || was.locale !== now.locale || [...was.roots].some((r) => !now.roots.has(r))) continue
    await closeProposal(ctx, old, { status: 'withdrawn', decidedBy: actor.user.id, decidedAt: Date.now() })
  }
}

/** Approvers are owners and admins. Staff reads and proposes, never decides. */
export const isApprover = (actor: Actor) => actor.role !== 'staff'

/** Nobody approves their own proposal, except one made by their own agent key: that is "show me first". */
export const isOwnProposal = (actor: Actor, p: Doc<'proposals'>) => p.author === actor.user.id && p.via !== 'agent'

/**
 * A proposal decided with a yes and carried out: by `approve`, or by a direct publish or plan of the draft it asks for
 * (F2). The asker is told (B4), with `shows`: from when the website shows it.
 */
export async function markApplied(ctx: MutationCtx, p: Doc<'proposals'>, by: string, change: Id<'changes'> | undefined, shows: Shows) {
  await closeProposal(ctx, p, { status: 'applied', decidedBy: by, decidedAt: Date.now(), ...(change ? { change } : {}) })
  await mailApproved(ctx, p, by, shows)
}

/**
 * What a member may do now with an entry of `brick` through `op`: do it alone, change it and ask for a yes, or neither
 * (no task that writes it). The mails about a stopped plan or change say only what the reader can do (B4).
 */
export async function rightsOf(ctx: QueryCtx, actor: Actor, op: 'publish' | 'save', brick: string, entry: Pick<Doc<'entries'>, 'state'>): Promise<'alone' | 'withYes' | 'none'> {
  if (isApprover(actor)) return 'alone'
  if (!heldTasks(actor, brick).some(writes)) return 'none'
  return (await needsProposal(ctx, actor, op, undefined, brick, entry)) ? 'withYes' : 'alone'
}

/**
 * A person who may say yes publishes a draft themselves, now or with a plan (F2): the open requests to publish that draft
 * are answered by it, as if they had said yes. Only requests on the living draft (op 'publish'); a snapshot request (a save, also a period
 * one on an online week) is not what went online and keeps its own pins. The history row stays the publish's own.
 */
export async function answerPublishRequests(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, change: Id<'changes'>, shows: Shows) {
  if (!isApprover(actor) || actor.agentKey || actor.approvedBy !== undefined) return
  const open = await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', actor.site._id).eq('status', 'open').eq('brick', entry.brick)).take(OPEN_MAX)
  for (const p of open) if (p.entry === entry._id && p.op === 'publish' && !isOwnProposal(actor, p)) await markApplied(ctx, p, actor.user.id, change, shows)
}

/**
 * A person asks again to publish the same draft (a second press, another time, or the plan that A5 turns into their
 * request): their older open publish requests of that entry are withdrawn, as a newer save withdraws an older one, so
 * the owner decides once and the asker gets one yes (slice 4, R1, round T3).
 */
export async function withdrawOlderPublish(ctx: MutationCtx, actor: Actor, entry: Id<'entries'>) {
  const via = actor.agentKey ? 'agent' : 'ui'
  const open = await ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => q.eq('site', actor.site._id).eq('author', actor.user.id).eq('status', 'open')).take(OPEN_MAX)
  for (const old of open) {
    if (old.op === 'publish' && old.entry === entry && old.via === via) await closeProposal(ctx, old, { status: 'withdrawn', decidedBy: actor.user.id, decidedAt: Date.now() })
  }
}

/** The first open proposal schedules the digest; proposals created before it runs ride along. A lost job is replaced after an hour. */
async function scheduleDigest(ctx: MutationCtx, siteId: Id<'sites'>) {
  const site = await ctx.db.get(siteId)
  const now = Date.now()
  if (!site || (site.digestAt !== undefined && site.digestAt > now - 60 * 60 * 1000)) return
  await ctx.db.patch(siteId, { digestAt: now + DIGEST_DELAY })
  await ctx.scheduler.runAfter(DIGEST_DELAY, internal.proposals.sendDigest, { site: siteId })
}
