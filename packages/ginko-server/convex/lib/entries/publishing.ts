// Drafts and online entries: publish now or at a time, unpublish, and the scheduled job that publishes a planned draft.
import type { Json } from '@lupinum/ginko'
import { entryBytes, todayIn, treeFields, treeOf, withPublishedOn, planDay, type Schema } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import type { StopReason } from '../../schema'
import { internal } from '../../_generated/api'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { authorizeWriter, byOf, checkRev, entryOf, fail, idempotent, SYSTEM, type Actor, type By } from '../access'
import type { Data } from '../content'
import { msg, recorded, type HistoryMsg, type Recorded } from '../history'
import { dropPending, overlay, pendingOf } from '../pending'
import { countersOf, NO_PLAN, writeCounters, type Counters } from '../lifecycle'
import { answerPublishRequests, needsProposal, propose, withdrawOlderPublish } from '../policy'
import { translationNotes } from '../translation'
import { errorKind, mailStopped } from '../stopped'
import { brokenNewLinks, checkNewLinks, commitEntry } from '../write'
import { taskHasEnd } from '../dated'
import { entryLabel as labelOf } from '../list'
import { brickOf, conflictAuthors, current, failedFields, lifeStateOf, onlineErrors, refuseOnlineErrors, stateOf, structuralBrick } from './checks'
import { nameFixedFor } from './names'
import { publishPending } from './pending'
import { publishArgs } from './args'
import { saveMsg } from './lines'

// ---- Drafts (SPEC 15): publish, unpublish and the scheduled publishDue. ----

const YEAR = 365 * 24 * 60 * 60 * 1000

/** A publish time must lie in the future and at most one year ahead. */
export function checkFuture(at: number) {
  const now = Date.now()
  if (!Number.isFinite(at) || !Number.isInteger(at)) fail('INVALID', 'errors.timeInvalid')
  if (at <= now) fail('INVALID', 'errors.timeMustBeFuture')
  if (at > now + YEAR) fail('INVALID', 'errors.timeTooFarAhead')
}

/**
 * A proposal that asked for a publish time is approved after that time: the approval publishes at once, it does not
 * refuse (the author cannot send it again, and the approver did not choose the time). Only an approved proposal being
 * applied (`approvedBy`) gets this; a person's own call with a past time is still refused by `checkFuture`.
 */
export function lapsed(actor: Actor, at: number | undefined): boolean {
  return actor.approvedBy !== undefined && at !== undefined && at <= Date.now()
}

async function cancelJob(ctx: MutationCtx, entry: Doc<'entries'>) {
  if (entry.publishJob) await ctx.scheduler.cancel(entry.publishJob)
}

/**
 * A plan takes the entry as the person last saw it (D105): content saved after `rev` (the rev the form was opened or
 * last saved with) refuses the plan, naming who changed what, as a save's conflict does. A move (the order, a place in
 * a navigation tree) changes no content and refuses nothing.
 */
async function refuseChangedSince(ctx: QueryCtx, actor: Actor, entry: Doc<'entries'>, rev: number) {
  const brick = structuralBrick(actor.site.schema as Schema, entry.brick)
  const tree = treeOf(brick)
  const place = new Set<string>(tree ? treeFields(tree) : [])
  const conflicts = Object.keys(brick.fields).filter((root) => !place.has(root) && (entry.fieldRevs[root] ?? 0) > rev)
  if (conflicts.length) fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhile', undefined, { ...(current(entry) as object), conflicts, by: await conflictAuthors(ctx, actor, entry, conflicts, rev, null) })
}

/**
 * Draft → live: state, no schedule, `contentAt`, lifeRev+1, contentRev+1 and one 'publish' change. An empty
 * `publishedOn` field gets the site's day in the same write, with its field revision, and the change names it (D108).
 * Shared by `publishAs` and `publishDue`.
 */
async function goLive(ctx: MutationCtx, schema: Schema, c: Counters, entry: Doc<'entries'>, by: By, opId: string, history: Recorded, now = Date.now()) {
  await cancelJob(ctx, entry)
  const rev = entry.rev + 1
  const data = entry.data as Data
  const filled = withPublishedOn(schema, entry.brick, data)
  const day = Object.keys(filled).filter((root) => filled[root] !== data[root])
  const bytes = day.length ? entryBytes(filled, entry.prints) : entry.bytes
  await ctx.db.patch(entry._id, {
    state: 'live', ...NO_PLAN, lifeRev: entry.lifeRev + 1, rev, contentAt: now, ...nameFixedFor(entry),
    ...(day.length ? { data: filled, bytes, fieldRevs: { ...entry.fieldRevs, ...Object.fromEntries(day.map((root) => [root, rev])) } } : {}),
  })
  c.contentRev += 1
  c.bytes += bytes - entry.bytes
  return ctx.db.insert('changes', {
    site: entry.site, entry: entry._id, brick: entry.brick, ...by, opId, kind: 'publish', ...history,
    ...(day.length ? { fields: day, before: {}, after: Object.fromEntries(day.map((root) => [root, filled[root]!])) } : {}),
    entryRev: rev, contentRev: c.contentRev, at: now,
  })
}

/** `publish` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function publishAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof publishArgs>, opts: { inner?: true } = {}) {
  checkRev(args.lifeRev)
  // `inner`: as for `createAs`, the press of a period task publishes a draft inside its own repeated-op step.
  const run = async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    // A single is always live: publishing it means its unpublished changes.
    brickOf(schema, entry)
    // A publish has no end: through a task with an end it would put the values into the entry for good.
    if (taskHasEnd(schema, args.task)) fail('FORBIDDEN', 'errors.taskNeedsDays')
    authorizeWriter(actor, schema, { task: args.task, brick: entry.brick })
    if (entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
    if (stateOf(entry) !== 'draft') return await publishPending(ctx, actor, entry, args)
    if (args.from !== undefined) fail('INVALID', 'errors.draftTakesTime')
    const late = lapsed(actor, args.at)
    const at = late ? undefined : args.at
    if (at !== undefined) checkFuture(at)
    // A person's own plan call takes the entry as that person saw it (D105). An approved request is never held to the
    // asker's rev, before or after its time: a plan does not freeze the text, and what goes online is the entry now.
    if (at !== undefined && args.rev !== undefined && actor.approvedBy === undefined) await refuseChangedSince(ctx, actor, entry, args.rev)
    // Everything the draft holds goes live: the full check first, then every link in it counts as new. A plan is
    // checked now and again by the job at its time (D101).
    refuseOnlineErrors(await onlineErrors(ctx, actor.site._id, schema, entry, planDay(schema, at)))
    // A plan may link to an entry planned for its time or earlier (D106).
    await checkNewLinks(ctx, actor.site, [{ entry, fields: structuralBrick(schema, entry.brick).fields, before: {}, after: entry.data as Data }], at)

    const label = labelOf(schema, entry.brick, entry.data as Data)
    if (await needsProposal(ctx, actor, 'publish', args.task, entry.brick, entry)) {
      await withdrawOlderPublish(ctx, actor, entry._id)
      return await propose(ctx, actor, {
        op: 'publish', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev: entry.lifeRev },
        before: { state: 'draft' }, after: at === undefined ? { state: 'live' } : { state: 'draft', publishAt: at },
        ...recorded(at === undefined ? msg('history.publishProposal', { title: label }) : msg('history.publishProposalScheduled', { title: label, at }), schema),
      })
    }
    const c = countersOf(actor.site)
    let change: Id<'changes'>
    if (at === undefined) {
      change = await goLive(ctx, schema, c, entry, byOf(actor), args.opId, recorded(msg(late ? 'history.publishedLate' : 'history.published', { title: label }), schema))
    } else {
      // A new time replaces the old job, so the entry never goes online at the old time.
      await cancelJob(ctx, entry)
      const publishJob = await ctx.scheduler.runAt(at, internal.entries.publishDue, { entry: entry._id, at })
      await ctx.db.patch(entry._id, { publishAt: at, publishJob, publishBy: actor.user.id, stopped: undefined, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, ...nameFixedFor(entry) })
      change = await ctx.db.insert('changes', {
        site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'schedule',
        ...recorded(msg('history.scheduled', { title: label, at }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
      })
    }
    // Publishing now or planning a time: either is the decider's answer to the open requests to publish this draft (F2).
    await answerPublishRequests(ctx, actor, entry, change, at ?? 'now')
    await writeCounters(ctx, actor.site._id, c)
    // What the other languages show of the entry that went online now (the Studio's message after publishing, as after a create).
    const translation = at === undefined ? translationNotes(schema, entry.brick, entry, {}, Object.keys(structuralBrick(schema, entry.brick).fields)) : []
    return {
      entry: entry._id, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, contentRev: c.contentRev, change,
      state: at === undefined ? 'live' : 'draft', ...(at === undefined ? {} : { publishAt: at }), translation,
    }
  }
  return opts.inner ? await run() : await idempotent(ctx, actor, args, run)
}

export const unpublishArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() }

/** `unpublish` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function unpublishAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof unpublishArgs>) {
  checkRev(args.lifeRev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const brick = brickOf(schema, entry)
    authorizeWriter(actor, schema, { task: args.task, brick: entry.brick })
    if (entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
    const wasLive = stateOf(entry) === 'live'
    // A draft with a time or a stopped plan can be cancelled; a plain draft has nothing to cancel.
    if (!wasLive && entry.publishAt === undefined && !entry.stopped) fail('INVALID', 'errors.entryAlreadyDraft', undefined, lifeStateOf(entry))
    const held = wasLive ? await pendingOf(ctx, entry._id) : null
    // A single has no draft state: it never goes offline.
    if (brick.kind === 'single') fail('INVALID', 'errors.singleStaysOnline', undefined, lifeStateOf(entry))

    const label = labelOf(schema, entry.brick, entry.data as Data)
    if (await needsProposal(ctx, actor, 'unpublish', args.task, entry.brick, entry)) {
      return await propose(ctx, actor, {
        op: 'unpublish', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev: entry.lifeRev },
        before: { state: wasLive ? 'live' : 'draft' }, after: { state: 'draft' },
        ...recorded(msg(wasLive ? 'history.unpublishProposal' : 'history.unscheduleProposal', { title: label }), schema),
      })
    }

    const c = countersOf(actor.site)
    await cancelJob(ctx, entry)
    await ctx.db.patch(entry._id, { state: 'draft', ...NO_PLAN, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1 })
    // Only a live entry leaves the bundle; a scheduled draft was never in it.
    if (wasLive) c.contentRev += 1
    const change = await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'unpublish',
      ...recorded(msg(wasLive ? 'history.unpublished' : 'history.unscheduled', { title: label }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
    })
    await writeCounters(ctx, actor.site._id, c)
    // A draft is not online: its unpublished changes become part of it.
    if (held) {
      const draft = (await ctx.db.get(entry._id))!
      const { data, prints } = overlay(entry, held)
      const roots = Object.keys(held.fields)
      const brick = brickOf(schema, entry)
      const written = await commitEntry(ctx, { actor: { ...actor, site: (await ctx.db.get(actor.site._id))! }, entry: draft, fields: brick.fields, roots, data, prints, kind: 'save', history: recorded(saveMsg(schema, brick, entry, roots, data, false), schema), opId: args.opId })
      await dropPending(ctx, held)
      return { entry: entry._id, lifeRev: entry.lifeRev + 1, rev: written.rev, contentRev: written.contentRev, change, state: 'draft' }
    }
    return { entry: entry._id, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, contentRev: c.contentRev, change, state: 'draft' }
  })
}

/**
 * A5 (slice 4): a person whose publishing waits for a yes changed a draft that has a plan. The plan becomes that person's
 * request to publish the draft at the same time, so nothing goes online that nobody who may publish has looked at; a
 * person who may publish alone keeps the plan (D105). Runs after the save is written; returns the plan's time.
 */
export async function planToRequest(ctx: MutationCtx, actor: Actor, id: Id<'entries'>, task: string | undefined, opId: string): Promise<number> {
  const entry = (await ctx.db.get(id))!
  const at = entry.publishAt!
  const schema = actor.site.schema as Schema
  await cancelJob(ctx, entry)
  const lifeRev = entry.lifeRev + 1
  await ctx.db.patch(entry._id, { ...NO_PLAN, lifeRev })
  const args: ObjectType<typeof publishArgs> = { site: actor.site.slug, opId: `${opId}:plan`, ...(task === undefined ? {} : { task }), entry: entry._id, lifeRev, at }
  // This request is the person's only one to publish the draft: an older "publish now" would be a second yes for it.
  await withdrawOlderPublish(ctx, actor, entry._id)
  await propose(ctx, actor, {
    op: 'publish', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev },
    before: { state: 'draft' }, after: { state: 'draft', publishAt: at },
    ...recorded(msg('history.publishProposalScheduled', { title: labelOf(schema, entry.brick, entry.data as Data), at }), schema),
  })
  return at
}

export const publishDueArgs = { entry: v.id('entries'), at: v.number() }

export async function publishDueHandler(ctx: MutationCtx, args: ObjectType<typeof publishDueArgs>): Promise<null> {
  const entry = await ctx.db.get(args.entry)
  // An online entry has no job of its own: unpublished changes for a later day are a dated change (D130).
  if (!entry || entry.deletedAt || stateOf(entry) === 'live' || entry.publishAt !== args.at) return null
  const site = await ctx.db.get(entry.site)
  if (!site || site.deleting) return null
  const schema = site.schema as Schema
  const label = labelOf(schema, entry.brick, entry.data as Data)
  // The full check and the links run again: the entry or what it points to may have changed since it was planned
  // (D101). A throwing job would fail silently, so the entry stays a draft and the history says why.
  // The entry stays a draft and keeps why, for its planner and the owners (D103).
  const stop = async (reason: StopReason, history: HistoryMsg) => {
    const stopped = { at: args.at, ...(entry.publishBy ? { by: entry.publishBy } : {}), reason }
    await ctx.db.patch(entry._id, { ...NO_PLAN, stopped })
    // Telling people never undoes the stop: a throw here would roll the job back and leave the plan for ever.
    try {
      await mailStopped(ctx, site, { _id: entry._id, brick: entry.brick, stopped, title: label })
    } catch (error) {
      console.error(`Mail stopped ${entry._id} not queued (${errorKind(error)}).`)
    }
    await ctx.db.insert('changes', {
      site: entry.site, entry: entry._id, brick: entry.brick, ...SYSTEM, opId: `publish:${entry._id}:${args.at}`, kind: 'publishStopped',
      ...recorded(history, schema), entryRev: entry.rev, contentRev: site.contentRev, at: Date.now(),
    })
    return null
  }
  try {
    const invalid = await onlineErrors(ctx, site._id, schema, entry, todayIn(schema.timeZone))
    if (invalid.length) return await stop({ code: 'invalid', fields: [...new Set(invalid.map((e) => e.path))] }, msg('history.publishStoppedInvalid', { title: label, ...failedFields(schema, entry.brick, invalid) }))
    // A target due at the same time counts as online, whichever job runs first (D106).
    const broken = await brokenNewLinks(ctx, site, [{ entry, fields: structuralBrick(schema, entry.brick).fields, before: {}, after: entry.data as Data }], args.at)
    if (broken) return await stop({ code: 'link', href: broken.href }, msg('history.publishStoppedBrokenLink', { title: label, link: broken.href }))
    await ctx.runMutation(internal.entries.goLiveDue, args)
  } catch (error) {
    // Any other error of the run: its writes roll back (`goLiveDue` is a transaction of its own), and the plan stops
    // with `failed` instead of failing silently and staying planned for a run that never comes again.
    console.error(`Plan ${entry._id} failed (${errorKind(error)}).`)
    return await stop({ code: 'failed' }, msg('history.publishStoppedFailed', { title: label }))
  }
  return null
}

export const goLiveDueArgs = { entry: v.id('entries'), at: v.number() }

export async function goLiveDueHandler(ctx: MutationCtx, args: ObjectType<typeof goLiveDueArgs>): Promise<null> {
  const entry = (await ctx.db.get(args.entry))!
  const site = (await ctx.db.get(entry.site))!
  const schema = site.schema as Schema
  const c = countersOf(site)
  // The job is running now, so there is nothing left to cancel.
  await goLive(ctx, schema, c, { ...entry, publishJob: undefined }, SYSTEM, `publish:${entry._id}:${args.at}`, recorded(msg('history.publishedDue', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema))
  await writeCounters(ctx, site._id, c)
  return null
}
