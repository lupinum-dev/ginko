// Approvals (SPEC 17): "a change that needs a yes". The write operations in
// entries.ts create the proposals (lib/policy.ts); this file decides them. Approving runs the
// same operation again as the author, with the approver named in the change row, so there is one
// write path. A change that no longer fits (revision moved on) becomes `stale` and writes nothing.
import type { Json } from '@lupinum/ginko'
import { isDate, sha256, stableJson, todayIn, type ChangeName, type Schema } from '@lupinum/ginko/internal'
import { paginationOptsValidator } from 'convex/server'
import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { createAs, removeAs } from './lib/entries/structure'
import { checkFuture, publishAs, unpublishAs } from './lib/entries/publishing'
import { isPeriodRequest, savePeriodAs } from './lib/entries/period'
import { stateOf } from './lib/entries/checks'
import { saveAs } from './lib/entries/save'
import { currentUser, fail, memberOf, SYSTEM, type Actor } from './lib/access'
import { rootOf } from './lib/content'
import { diffFields } from './lib/diff'
import { historyText, msg, recorded, type HistoryMsg, type Param } from './lib/history'
import { localeOfUser, t, type MessageKey } from './lib/i18n'
import { queueMail, mailAvailable, siteOrigin } from './mail'
import { labeler, namer, type Labeler } from './lib/names'
import { pendingOf } from './lib/pending'
import { answerPublishRequests, closeProposal, isApprover, isOwnProposal, markApplied, syncProposalRefs, taskOf } from './lib/policy'
import type { Shows } from './lib/approved'
import { dayStart, mainName } from './lib/dated'
import { advance, stepArgs } from './lib/migrations'
import { cancelWaiting, titleOr } from './datedChanges'

const PAGE_SIZE = 50
const REASON_MAX = 300

const status = v.union(v.literal('open'), v.literal('approved'), v.literal('applied'), v.literal('rejected'), v.literal('stale'), v.literal('withdrawn'))

// ---- Who may do what ----

function requireDecide(actor: Actor, p: Doc<'proposals'>) {
  if (!isApprover(actor)) fail('FORBIDDEN', 'errors.ownersOnly')
  if (isOwnProposal(actor, p)) fail('FORBIDDEN', 'errors.cannotApproveOwnProposal')
}

/** The signed-in person as a member of the proposal's site. A foreign proposal looks like a missing one. */
async function actorForProposal(ctx: QueryCtx, id: string): Promise<{ actor: Actor; proposal: Doc<'proposals'> }> {
  const user = await currentUser(ctx)
  const key = ctx.db.normalizeId('proposals', id)
  const proposal = key ? await ctx.db.get(key) : null
  const site = proposal ? await ctx.db.get(proposal.site) : null
  const actor = site ? await memberOf(ctx, site, user) : null
  if (!proposal || !actor) fail('NOT_FOUND', 'errors.proposalNotFound')
  return { actor, proposal }
}

async function siteActor(ctx: QueryCtx, slug: string): Promise<Actor> {
  const user = await currentUser(ctx)
  const site = await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', slug)).unique()
  const actor = site ? await memberOf(ctx, site, user) : null
  if (!actor) fail('FORBIDDEN', 'errors.noAccess')
  return actor
}

// ---- Applying ----

/** Why a proposal no longer fits: the German text (stored in `reason`, the fallback) and the catalog message (`reasonMsg`) the Studio renders in the reader's language. */
type Stale = { reason: string; msg: HistoryMsg }

const staleBecause = (key: MessageKey, params?: Record<string, Param>): Stale => {
  const message = msg(key, params)
  return { reason: historyText(message, 'de', undefined), msg: message }
}

type Applied = { ok: true; change?: Id<'changes'>; shows?: Shows } | ({ ok: false } & Stale)

/** A refusal of the operation (`fail`: code, catalog key, params) as the reason: its own text, then the ask to propose again. */
function reasonOf(data: { code?: string; key?: string; params?: Record<string, string | number> }): Stale {
  if (data.code === 'CHANGED_SINCE') return staleBecause('history.staleChanged')
  const why = data.key ? msg(data.key as MessageKey, data.params) : msg('history.staleNoLonger')
  return staleBecause('history.staleRefused', { why })
}

/**
 * Compatibility (D130, internals/migrations.md): a request from before D130 to take a planned time off ("unpublish"
 * whose after is online). That time no longer exists, and a yes now would take the entry offline.
 */
const timeGone = (p: Doc<'proposals'>) => p.op === 'unpublish' && (p.after as { state?: unknown } | undefined)?.state === 'live'

/**
 * A request that puts a draft online (publishing a draft, or a period press on a week that is a draft, also one taken
 * offline since) is not a snapshot: it points at the living draft, which anybody who may edit it can still correct
 * (slice 4, A1). What would go online if decided now: the draft, with a press's fields laid over it. Undefined for the
 * kinds that are snapshots (save, unpublished changes, dated change, remove, unpublish, an add), which keep their pins.
 */
async function draftNow(ctx: QueryCtx, p: Doc<'proposals'>): Promise<Record<string, Json> | undefined> {
  if (!p.entry) return undefined
  const period = isPeriodRequest(p.args)
  if (!period && (p.op !== 'publish' || (p.before as { state?: unknown } | undefined)?.state !== 'draft')) return undefined
  const entry = await ctx.db.get(p.entry)
  if (!entry || entry.deletedAt || stateOf(entry) !== 'draft') return undefined
  const data = entry.data as Record<string, Json>
  return period ? { ...data, ...((p.args as { fields?: Record<string, Json> }).fields ?? {}) } : data
}

/** The token of what the owner looked at: `get` hands it out with the draft, `approve` takes it back (A1). */
const seenOf = (draft: Record<string, Json>) => sha256(stableJson(draft))

/**
 * Applies a proposal with the yes of `approver`, all or nothing: some operations write before their last check (an add
 * checks its links once it has its address, a period press saves before it publishes), so the operation runs in a
 * transaction of its own (`applyOne`), which Convex rolls back when it throws. A refusal becomes the reason the
 * proposal is stale. Any other error is a bug and is thrown.
 */
async function applyNow(ctx: MutationCtx, p: Doc<'proposals'>, approver: string): Promise<Applied> {
  try {
    return await ctx.runMutation(internal.proposals.applyOne, { proposal: p._id, approver })
  } catch (error) {
    if (error instanceof ConvexError && typeof error.data === 'object' && error.data !== null && 'code' in error.data) return { ok: false, ...reasonOf(error.data as { code?: string; key?: string; params?: Record<string, string | number> }) }
    throw error
  }
}

/** The transaction of `applyNow`: runs the proposal's operation as its author, with `approver` named in the change row. */
export const applyOne = internalMutation({
  args: { proposal: v.id('proposals'), approver: v.string() },
  handler: async (ctx, args): Promise<Applied> => runOperation(ctx, (await ctx.db.get(args.proposal))!, args.approver),
})

async function runOperation(ctx: MutationCtx, p: Doc<'proposals'>, approver: string): Promise<Applied> {
  if (timeGone(p)) return { ok: false, ...staleBecause('history.staleTimeGone') }
  const site = await ctx.db.get(p.site)
  if (!site) return { ok: false, ...staleBecause('history.staleSiteGone') }
  const author = await memberOf(ctx, site, { id: p.author })
  if (!author) return { ok: false, ...staleBecause('history.staleAuthorLeft') }
  const actor: Actor = { ...author, approvedBy: approver, ...(p.agentKey ? { agentKey: p.agentKey } : {}) }
  const before = p.entry ? await ctx.db.get(p.entry) : null
  const wasLive = !!before && !before.deletedAt && stateOf(before) === 'live'
  // A new op ID per proposal: a retry of the same apply finds its stored result.
  const { copy, ...stored } = p.args as { copy?: boolean }
  const args = { ...stored, opId: `p-${p._id}` } as never
  let result: Json
  // A request made through a period task (`repeats`) goes through that door again, which reads its period anew (rule 6).
  if (isPeriodRequest(stored)) result = await savePeriodAs(ctx, actor, args)
  else switch (p.op) {
    case 'save': result = await saveAs(ctx, actor, args); break
    case 'create': result = await createAs(ctx, actor, args, copy ? { copy } : {}); break
    case 'remove': result = await removeAs(ctx, actor, args); break
    case 'publish': result = await publishAs(ctx, actor, args); break
    case 'unpublish': result = await unpublishAs(ctx, actor, args); break
  }
  const data = result as { change?: Id<'changes'>; entry?: Id<'entries'>; publishAt?: number; from?: string }
  // Only a save can end without a change (the values were already there); every other operation writes one.
  const entry = data.entry ?? p.entry
  const change = data.change ?? (p.op !== 'save' && entry ? (await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry)).order('desc').first())?._id : undefined)
  const shows = await showsOf(ctx, p, data, change, (site.schema as Schema).timeZone, wasLive)
  return { ok: true, ...(change ? { change } : {}), ...(shows === undefined ? {} : { shows }) }
}

/**
 * From when the website shows what a yes carried out (the yes mail, B4): a plan's time, a dated change's first day while
 * it is ahead, else now. What changed nothing online shows nowhere (round T6): a save into a draft, into unpublished
 * changes or of values already there; and a remove or an unpublish of an entry that was not online (the cancelled
 * plan of a draft, a draft removed). `wasLive`: whether the entry was online before the yes.
 */
async function showsOf(ctx: MutationCtx, p: Doc<'proposals'>, data: { entry?: Id<'entries'>; publishAt?: number; from?: string }, change: Id<'changes'> | undefined, timeZone: string, wasLive: boolean): Promise<Shows> {
  if (data.publishAt !== undefined) return data.publishAt
  if (data.from !== undefined) {
    const start = dayStart(data.from, timeZone)
    return start > Date.now() ? { day: start } : 'now'
  }
  if (p.op === 'remove' || p.op === 'unpublish') return wasLive ? 'now' : undefined
  if (p.op !== 'save' || isPeriodRequest(p.args)) return 'now'
  const written = change ? await ctx.db.get(change) : null
  const entry = await ctx.db.get((data.entry ?? p.entry)!)
  return written?.kind === 'save' && entry && stateOf(entry) === 'live' && !(await pendingOf(ctx, entry._id)) ? 'now' : undefined
}

/**
 * Whether the proposal still fits, without writing: the same preconditions the operation checks
 * (SPEC 4.2). Returns the reason (German text and catalog message) when it does not.
 */
async function staleReason(ctx: QueryCtx, p: Doc<'proposals'>): Promise<Stale | null> {
  const retry = staleBecause('history.staleChanged')
  const site = await ctx.db.get(p.site)
  if (!site) return staleBecause('history.staleSiteGone')
  if (!(await memberOf(ctx, site, { id: p.author }))) return staleBecause('history.staleAuthorLeft')
  if (!p.entry) return null
  const entry = await ctx.db.get(p.entry)
  if (!entry || entry.site !== p.site) return staleBecause('history.staleEntryGone')
  if (entry.deletedAt) return staleBecause('history.staleEntryDeleted')
  const args = p.args as { baseRev?: number; lifeRev?: number; rev?: number; fields?: Record<string, Json>; confirm?: string[]; until?: string; yearly?: true; seen?: { lifeRev?: number } }
  if (p.op === 'save') {
    // A request for some days whose last day has passed comes too late (as its yes refuses it, round L5); one that comes
    // back every year never does: its yes waits for next year (slice 4).
    if (args.until !== undefined && !args.yearly && args.until < todayIn((site.schema as Schema).timeZone)) return staleBecause('history.staleTimeGone')
    const roots = [...new Set([...Object.keys(args.fields ?? {}), ...(args.confirm ?? []).map(rootOf)])]
    const base = args.baseRev ?? 0
    if (base > entry.rev || roots.some((r) => (entry.fieldRevs[r] ?? 0) > base)) return retry
    return null
  }
  // A press's request to publish its draft week (A2c) names the draft's life state in `seen`.
  if (entry.lifeRev !== (isPeriodRequest(p.args) ? args.seen?.lifeRev : args.lifeRev)) return retry
  if (p.op === 'publish' && (entry.state ?? 'live') !== 'draft') {
    // Publishing unpublished changes: they must still be the ones the author sent (the rev moves with every save).
    if (args.rev === undefined) return staleBecause('history.staleAlreadyLive')
    if (entry.rev !== args.rev || !(await pendingOf(ctx, entry._id))) return retry
  }
  if (timeGone(p)) return staleBecause('history.staleTimeGone')
  if (p.op === 'unpublish' && (entry.state ?? 'live') === 'draft' && entry.publishAt === undefined && !entry.stopped) return staleBecause('history.staleAlreadyDraft')
  return null
}

async function markStale(ctx: MutationCtx, p: Doc<'proposals'>, why: Stale, by: string) {
  await closeProposal(ctx, p, { status: 'stale', reason: why.reason, reasonMsg: why.msg, decidedBy: by, decidedAt: Date.now() })
}

// ---- Deciding one proposal ----

/**
 * A yes to one proposal applies it now. A single change for a later day is a dated change, which its author asks for
 * with the day (D130); a draft's time is in its publish request (D154).
 */
export const approve = mutation({
  // `seen`: the token `get` returned with the draft, for a request that puts a draft online; other kinds ignore it.
  args: { proposal: v.string(), seen: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Json> => {
    const { actor, proposal: p } = await actorForProposal(ctx, args.proposal)
    requireDecide(actor, p)
    if (p.status !== 'open') fail('CHANGED_SINCE', 'errors.proposalNoLongerOpen', undefined, { status: p.status })
    // A yes is for the draft the owner looked at: one changed since is refused, and the open detail shows it anew.
    const draft = await draftNow(ctx, p)
    if (draft && args.seen !== seenOf(draft)) fail('CHANGED_SINCE', 'errors.draftChangedLookAgain')
    const by = actor.user.id

    const applied = await applyNow(ctx, p, by)
    if (!applied.ok) {
      await markStale(ctx, p, applied, by)
      return { proposal: p._id, status: 'stale', reason: applied.reason, reasonMsg: applied.msg }
    }
    await markApplied(ctx, p, by, applied.change, applied.shows)
    // A yes to publish a draft answers the other people's open requests to publish it too (F2, round T2): what they asked
    // for is done. The inner publish ran as the asker (`approvedBy`), so it answered none.
    const entry = p.op === 'publish' && (p.before as { state?: unknown } | undefined)?.state === 'draft' && p.entry ? await ctx.db.get(p.entry) : null
    if (entry && applied.change) await answerPublishRequests(ctx, actor, entry, applied.change, applied.shows)
    // A week planned ahead: the approver is told from when it shows.
    return { proposal: p._id, status: 'applied', change: applied.change ?? null }
  },
})

export const reject = mutation({
  args: { proposal: v.string(), reason: v.string() },
  handler: async (ctx, args): Promise<Json> => {
    const { actor, proposal: p } = await actorForProposal(ctx, args.proposal)
    requireDecide(actor, p)
    const reason = args.reason.trim()
    if (reason.length < 1 || reason.length > REASON_MAX) fail('INVALID', 'errors.reasonOneSentence', { reasonMax: REASON_MAX })
    if (p.status !== 'open') fail('CHANGED_SINCE', 'errors.proposalNoLongerOpen', undefined, { status: p.status })
    await closeProposal(ctx, p, { status: 'rejected', reason, decidedBy: actor.user.id, decidedAt: Date.now() })
    // A rejection needs the author to act, often the same day; an approval needs nothing (decisions: email on rejection only).
    if (p.author !== actor.user.id) await mailRejected(ctx, p, reason)
    return { proposal: p._id, status: 'rejected' }
  },
})

/** The author takes their own proposal back, as long as nobody decided it. */
export const withdraw = mutation({
  args: { proposal: v.string() },
  handler: async (ctx, args): Promise<Json> => {
    const { actor, proposal: p } = await actorForProposal(ctx, args.proposal)
    if (p.author !== actor.user.id) fail('FORBIDDEN', 'errors.onlyProposerCanWithdraw')
    if (p.status !== 'open') fail('CHANGED_SINCE', 'errors.proposalNoLongerOpen', undefined, { status: p.status })
    return await withdrawAs(ctx, actor, p)
  },
})

/** Withdraws an open proposal of `actor`: the platform's button and the assistant's ginko_undo take this one path. */
export async function withdrawAs(ctx: MutationCtx, actor: Actor, p: Doc<'proposals'>): Promise<Json> {
  await closeProposal(ctx, p, { status: 'withdrawn', decidedBy: actor.user.id, decidedAt: Date.now() })
  return { proposal: p._id, status: 'withdrawn' }
}

// ---- Reading ----

async function summary(p: Doc<'proposals'>, actor: Actor, names: Labeler) {
  return {
    proposal: p._id, op: p.op, brick: p.brick, entry: p.entry ?? null, task: taskOf(p.args) ?? null, sentence: p.sentence, msg: p.msg ?? null, status: p.status,
    author: await names.who(p.author), mine: p.author === actor.user.id, via: p.via, agent: await names.key(p.agentKey),
    createdAt: p.createdAt,
    decidedBy: p.decidedBy ? await names.who(p.decidedBy) : null, decidedAt: p.decidedAt ?? null, reason: p.reason ?? null, reasonMsg: p.reasonMsg ?? null,
    change: p.change ?? null,
    /** Whether the signed-in person may approve or reject it (not staff, not their own). */
    canDecide: isApprover(actor) && !isOwnProposal(actor, p) && p.status === 'open',
  }
}

/** A row of the inbox: an open one carries `conflict` (and its message `conflictMsg`), why it would be stale if decided now. */
async function inboxRow(ctx: QueryCtx, p: Doc<'proposals'>, actor: Actor, names: Labeler) {
  const conflict = p.status === 'open' ? await staleReason(ctx, p) : null
  return { ...(await summary(p, actor, names)), conflict: conflict?.reason ?? null, conflictMsg: conflict?.msg ?? null }
}

/** Open requests that wait for this person's yes: none for a person who may not decide, and never their own. */
async function openCount(ctx: QueryCtx, actor: Actor): Promise<number> {
  if (!isApprover(actor)) return 0
  const open = await ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', actor.site._id).eq('status', 'open')).collect()
  return open.filter((p) => !isOwnProposal(actor, p)).length
}

/**
 * Proposals of a site, newest first (`order: 'oldest'` reverses it). Approvers see all of them, authors their own.
 * `status` narrows. A paginated query (`useConvexPaginatedQuery`), at most 50 rows a page. Every row is an
 * `inboxRow`, so the inbox needs no `get` per row. `count` is the number of open ones.
 */
export const list = query({
  args: { site: v.string(), status: v.optional(status), order: v.optional(v.union(v.literal('newest'), v.literal('oldest'))), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const actor = await siteActor(ctx, args.site)
    const site = actor.site._id
    const wanted = args.status
    const rows = isApprover(actor)
      ? wanted
        ? ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', site).eq('status', wanted))
        : ctx.db.query('proposals').withIndex('by_site', (q) => q.eq('site', site))
      : ctx.db.query('proposals').withIndex('by_site_author', (q) => q.eq('site', site).eq('author', actor.user.id)).filter((q) => (wanted ? q.eq(q.field('status'), wanted) : true))
    const opts = args.paginationOpts
    let page
    try {
      page = await rows.order(args.order === 'oldest' ? 'asc' : 'desc').paginate({ ...opts, numItems: Math.min(opts.numItems, PAGE_SIZE) })
    } catch (error) {
      // The cursor comes from the client; the database refuses one it did not hand out.
      if (opts.cursor === null) throw error
      fail('INVALID', 'errors.pageMarkerInvalid')
    }
    const names = await labeler(ctx, actor)
    return { ...page, page: await Promise.all(page.page.map((p) => inboxRow(ctx, p, actor, names))) }
  },
})

/**
 * The actor's own proposals of one status (else of any), 50 at most: newest first; of one decided status the
 * latest decided first. `since` keeps only those decided after it.
 */
async function ownDocs(ctx: QueryCtx, actor: Actor, wanted?: Doc<'proposals'>['status'], since?: number) {
  const own = wanted
    ? ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => {
        const status = q.eq('site', actor.site._id).eq('author', actor.user.id).eq('status', wanted)
        return since === undefined ? status : status.gt('decidedAt', since)
      })
    : ctx.db.query('proposals').withIndex('by_site_author', (q) => q.eq('site', actor.site._id).eq('author', actor.user.id))
  return own.order('desc').take(PAGE_SIZE)
}

/** The actor's own proposals, newest first (50 at most), also for an approver: the agent door tells a person what of theirs still waits (SPEC 16). */
export async function ownAs(ctx: QueryCtx, actor: Actor, wanted?: Doc<'proposals'>['status']) {
  const rows = await ownDocs(ctx, actor, wanted)
  const names = await labeler(ctx, actor)
  return Promise.all(rows.map((p) => summary(p, actor, names)))
}

/** Long enough to be read after a weekend off; older rejections are only in the history. */
const RECENT_MS = 14 * 24 * 60 * 60 * 1000

/**
 * "Wartet auf eine Person" on Changes (UI.md 10.4), also for an approver: the person's own open proposals (`open`) and their own
 * proposals rejected in the last two weeks (`rejected`). Each list reads at most 50 rows through an index.
 */
export const mine = query({
  args: { site: v.string() },
  handler: async (ctx, args) => {
    const actor = await siteActor(ctx, args.site)
    // The window is an index range over decidedAt, so a proposal created long ago and decided today is not
    // crowded out by 50 newer ones. Convex does not re-run a query as time passes: a row may stay past day 14
    // until something else changes the result.
    const since = Date.now() - RECENT_MS
    const names = await labeler(ctx, actor)
    const rows = (docs: Doc<'proposals'>[]) => Promise.all(docs.map((p) => summary(p, actor, names)))
    // A rejected save stays only while it is still the thing to fix (`followUp`): not after a newer proposal on the
    // entry, nor after a later change of its fields.
    const recent = await ownDocs(ctx, actor)
    const rejected = []
    for (const p of await ownDocs(ctx, actor, 'rejected', since)) {
      if (p.op !== 'save' || !p.entry || p.via !== 'ui' || (await followUp(ctx, recent, p.entry))?._id === p._id) rejected.push(p)
    }
    return {
      open: await rows(await ownDocs(ctx, actor, 'open')),
      rejected: await rows(rejected),
    }
  },
})

/**
 * The author's proposal to follow up on for one entry in the Studio, from their newest own proposals (`ownDocs`): their
 * newest save of the entry made in the Studio (an agent's proposals are reviewed in the inbox) when it is open, or when
 * it was rejected in the last two weeks and still fits (`staleReason`). A newer own proposal on the entry, or a later
 * change of those fields, makes an older rejection moot.
 */
async function followUp(ctx: QueryCtx, recent: Doc<'proposals'>[], entry: Id<'entries'>): Promise<Doc<'proposals'> | null> {
  const p = recent.find((r) => r.op === 'save' && r.via === 'ui' && r.entry === entry)
  if (!p) return null
  if (p.status === 'open') return p
  if (p.status !== 'rejected' || (p.decidedAt ?? 0) <= Date.now() - RECENT_MS) return null
  return (await staleReason(ctx, p)) ? null : p
}

/**
 * The signed-in person's own proposal that a task sheet starts from: for an entry (`followUp`), or for a period task by
 * the first day of the period the sheet shows (state E of `repeats`, which may have no entry yet). It gives the fields
 * it sent, and for a rejection who rejected it and why. `fits` is false for an open one whose fields someone changed
 * since (`staleReason`): the sheet then starts from the stored values, so sending again does not bring the old ones
 * back with a fresh base. `null` when there is nothing to follow up.
 */
export const ownFor = query({
  // Exactly one of `entry` or `task` with `period`; both or neither is refused.
  args: { site: v.string(), entry: v.optional(v.string()), task: v.optional(v.string()), period: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const byEntry = args.entry !== undefined
    const byPeriod = args.task !== undefined && args.period !== undefined
    if (byEntry === byPeriod || (!byPeriod && (args.task !== undefined || args.period !== undefined))) fail('INVALID', 'errors.ownForShape')
    if (byPeriod && !isDate(args.period!)) fail('INVALID', 'errors.dayInvalid')
    const actor = await siteActor(ctx, args.site)
    const recent = await ownDocs(ctx, actor)
    const entry = byEntry ? ctx.db.normalizeId('entries', args.entry!) : null
    // A period request: only the open one (a press replaces it, so there is at most one per task and period).
    const p = byPeriod
      ? recent.find((r) => r.status === 'open' && isPeriodRequest(r.args) && r.args.task === args.task && r.args.period === args.period) ?? null
      : entry ? await followUp(ctx, recent, entry) : null
    if (!p) return null
    const names = await labeler(ctx, actor)
    const sent = p.args as { fields?: Record<string, Json>; from?: string; until?: string; yearly?: true; name?: ChangeName }
    return {
      proposal: p._id, status: p.status, task: taskOf(p.args) ?? null, fields: sent.fields ?? {}, createdAt: p.createdAt,
      // What it asks: 'publish' is the request to put a draft online, which is for the draft as it is (F1).
      op: p.op,
      // The day a dated request starts on: a form that reopens it keeps it (I2).
      from: sent.from ?? null,
      // The last day of a request for an exception (slice 3).
      until: sent.until ?? null,
      // Whether it comes back every year, and its name (slice 4).
      yearly: sent.yearly ?? null,
      name: mainName(actor.site.schema as Schema, sent.name) ?? null,
      // Its names per language, when it sent a map (the sheet's name lines).
      names: typeof sent.name === 'object' ? sent.name : null,
      // A rejection `followUp` returns fits already.
      fits: p.status !== 'open' || (await staleReason(ctx, p)) === null,
      decidedAt: p.decidedAt ?? null, decidedBy: p.decidedBy ? await names.who(p.decidedBy) : null, reason: p.reason ?? null,
    }
  },
})

/** The count on "Änderungen" (UI.md 10.2): open requests that wait for the signed-in person's yes, by `isApprover`. */
export const count = query({
  args: { site: v.string() },
  handler: async (ctx, args): Promise<number> => {
    const actor = await siteActor(ctx, args.site)
    return openCount(ctx, actor)
  },
})

/** One proposal with before/after per field, for the diff. `conflict` is the reason it would be stale if decided now. */
export const get = query({
  args: { site: v.string(), proposal: v.string() },
  handler: async (ctx, args) => {
    const actor = await siteActor(ctx, args.site)
    const id = ctx.db.normalizeId('proposals', args.proposal)
    const p = id ? await ctx.db.get(id) : null
    if (!p || p.site !== actor.site._id || (!isApprover(actor) && p.author !== actor.user.id)) fail('NOT_FOUND', 'errors.proposalNotFound')
    const schema = actor.site.schema as Schema
    const brick = Object.hasOwn(schema.bricks, p.brick) ? schema.bricks[p.brick] : undefined
    const before = (p.before ?? {}) as Record<string, Json>
    const after = (p.after ?? {}) as Record<string, Json>
    // In the reader's language; the dates are written in the site's zone.
    const locale = await localeOfUser(ctx, actor.user.id)
    const when = (state: Json | undefined, publishAt: Json | undefined) => {
      if (typeof state !== 'string') return null
      const name = state === 'draft' ? msg('history.stateDraft') : state === 'live' ? msg('history.stateLive') : undefined
      if (typeof publishAt !== 'number') return name ? historyText(name, locale, schema) : state
      return historyText(msg('history.stateScheduled', { state: name ?? state, at: publishAt }), locale, schema)
    }
    // Publishing unpublished changes shows their fields; any other publish or unpublish shows the state.
    const diff = (p.op === 'publish' || p.op === 'unpublish') && before.state !== undefined
      ? [{ field: 'state', label: t(locale, 'history.stateField'), kind: 'state', before: when(before.state, before.publishAt), after: when(after.state, after.publishAt) }]
      : diffFields(brick?.fields, before, after, schema.locales[0]!, schema.week)
    const names = await labeler(ctx, actor)
    const conflict = p.status === 'open' ? await staleReason(ctx, p) : null
    // A request that puts a draft online shows the draft as it would go online now, after what the request itself
    // changes, and the token of exactly that for the yes (A1).
    const draft = p.status === 'open' ? await draftNow(ctx, p) : undefined
    const shown = new Set(diff.map((d) => d.field))
    const rest = draft ? Object.fromEntries(Object.entries(draft).filter(([name]) => !shown.has(name))) : {}
    return {
      ...(await summary(p, actor, names)), diff: [...diff, ...(draft ? diffFields(brick?.fields, {}, rest, schema.locales[0]!, schema.week) : [])], base: p.base as Json,
      conflict: conflict?.reason ?? null, conflictMsg: conflict?.msg ?? null, seen: draft ? seenOf(draft) : null,
    }
  },
})

/**
 * Tells the author at once that their proposal was not approved, with the approver's reason and a link that reopens
 * it in its task (Schnell ändern), else Schnell ändern itself. An assistant's proposal is not reopened in the Studio
 * (`followUp`): its link is Changes, which lists it with the reason. In the author's language.
 */
async function mailRejected(ctx: MutationCtx, p: Doc<'proposals'>, reason: string) {
  const site = await ctx.db.get(p.site)
  if (!site || !mailAvailable()) return
  const member = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).filter((q) => q.eq(q.field('user'), p.author)).first()
  if (!member?.email) return
  const locale = await localeOfUser(ctx, member.user)
  const task = taskOf(p.args)
  const fix = p.via === 'agent' ? '/changes' : p.op === 'save' && p.entry && task ? `?task=${encodeURIComponent(task)}&reopen=${p._id}` : ''
  await queueMail(ctx, 'rejected', {
    to: member.email,
    subject: t(locale, 'mail.rejected.subject', { site: site.name }),
    locale,
    parts: [
      { hello: t(locale, 'mail.hello') },
      { text: t(locale, 'mail.rejected.text', { site: site.name, what: p.msg ? historyText(p.msg as HistoryMsg, locale, site.schema as Schema) : p.sentence, reason }) },
      { button: t(locale, 'mail.rejected.action'), url: `${siteOrigin()}/s/${site.slug}${fix}` },
    ],
  })
}

// ---- Mail: one digest for the approvers ----

/**
 * The digest mail (SPEC 17): runs 10 minutes after the first open proposal of a site and lists every
 * open proposal not yet mailed, so proposals made in the window share one mail. Goes to the owners
 * of the site; nothing is sent when none is still open or mail is not set up.
 */
export const sendDigest = internalMutation({
  args: { site: v.id('sites') },
  handler: async (ctx, args): Promise<null> => {
    const site = await ctx.db.get(args.site)
    if (!site || site.deleting) return null
    await ctx.db.patch(site._id, { digestAt: undefined })
    const open = (await ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', site._id).eq('status', 'open')).collect())
      .filter((p) => p.mailedAt === undefined)
    if (!open.length || !mailAvailable()) return null
    const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
    const emailOf = new Map(members.map((m) => [m.user as string, m.email]))
    const nameOf = namer(ctx)
    const schema = site.schema as Schema
    const who: { author: string; name?: string; viaAgent: boolean; ai: string | null; sentence: string; msg?: HistoryMsg }[] = []
    for (const p of open) {
      // The key's label ("Claude Code"); null when the key is gone, then the line says only "via AI".
      const ai = p.agentKey ? (await ctx.db.get(p.agentKey))?.label ?? null : null
      const name = await nameOf(p.author)
      who.push({ author: p.author, ...(name ? { name } : {}), viaAgent: p.via === 'agent', ai, sentence: p.sentence, ...(p.msg ? { msg: p.msg as HistoryMsg } : {}) })
    }
    // Each owner gets the mail in their own language.
    for (const owner of members.filter((m) => m.role === 'owner' && m.email)) {
      const locale = await localeOfUser(ctx, owner.user)
      const lines = who.map((w) => {
        // As the Studio shows people to owners: the name the person set, with the address they verified.
        const email = emailOf.get(w.author)
        const name = email ? (w.name ? `${w.name} (${email})` : email) : w.name ?? t(locale, 'mail.digest.someone')
        const via = !w.viaAgent ? '' : ` ${w.ai ? t(locale, 'mail.digest.viaAi', { ai: w.ai }) : t(locale, 'mail.digest.viaAiUnnamed')}`
        return `- ${name}${via}: ${w.msg ? historyText(w.msg, locale, schema) : w.sentence}`
      })
      await queueMail(ctx, 'digest', {
        to: owner.email!,
        subject: t(locale, 'mail.digest.subject', { count: open.length, site: site.name }),
        locale,
        parts: [
          { hello: t(locale, 'mail.hello') },
          { text: t(locale, 'mail.digest.text', { count: open.length, site: site.name, lines: lines.join('\n') }) },
          { button: t(locale, 'mail.digest.action'), url: `${siteOrigin()}/s/${site.slug}/changes${open.length === 1 ? `?request=${open[0]!._id}` : ''}` },
        ],
      })
    }
    const now = Date.now()
    for (const p of open) await ctx.db.patch(p._id, { mailedAt: now })
    return null
  },
})

// ---- Migration: groups go (D155) ----

/**
 * `2026-11-29-no-groups`: a group of requests (`releases`) no longer exists. A member with a yes for the group's time
 * (`scheduled`) is open again, so an approver decides it anew, with one history line on its entry that names the time;
 * every member loses `release`; the group's waiting run is cancelled and the group row goes. Ten groups per page.
 */
export const migrateNoGroups = internalMutation({
  args: stepArgs,
  handler: async (ctx, args): Promise<null> => {
    const page = await ctx.db.query('releases').paginate({ cursor: args.cursor, numItems: 10 })
    for (const group of page.page) {
      if (group.job) await cancelWaiting(ctx, group.job)
      const site = await ctx.db.get(group.site)
      for (const p of await ctx.db.query('proposals').withIndex('by_release', (q) => q.eq('release', group._id)).collect()) {
        if (p.status !== 'scheduled') {
          await ctx.db.patch(p._id, { release: undefined })
          continue
        }
        await ctx.db.patch(p._id, { status: 'open', release: undefined, at: undefined, decidedBy: undefined, decidedAt: undefined })
        const entry = p.entry ? await ctx.db.get(p.entry) : null
        if (!site || !entry || p.at === undefined) continue
        const schema = site.schema as Schema
        await ctx.db.insert('changes', {
          site: site._id, entry: entry._id, brick: entry.brick, ...SYSTEM, opId: `migrate:no-groups:${p._id}`, kind: 'requestReopened',
          ...recorded(msg('history.requestReopened', { title: titleOr(schema, entry), at: p.at }), schema), entryRev: entry.rev, contentRev: site.contentRev, at: Date.now(),
        })
      }
      await ctx.db.delete(group._id)
    }
    return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
  },
})

// ---- Migration: files of open requests count as used ----

/**
 * `2026-12-26-proposal-file-refs`: requests opened before `fileRefs` had the holder `proposal` get their references, so
 * the daily sweep keeps their files. A file that is already gone gets none. Safe to run again; ten requests per page.
 */
export const migrateFileRefs = internalMutation({
  args: stepArgs,
  handler: async (ctx, args): Promise<null> => {
    const page = await ctx.db.query('proposals').paginate({ cursor: args.cursor, numItems: 10 })
    for (const p of page.page) {
      if (p.status !== 'open') continue
      const site = await ctx.db.get(p.site)
      if (site) await syncProposalRefs(ctx, site.schema as Schema, p)
    }
    return advance(ctx, args.run, page.isDone ? null : page.continueCursor)
  },
})
