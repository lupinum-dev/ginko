// `savePeriod`: the week plan of a brick with `repeats`, created, saved or published in one press.
import type { Brick, Json } from '@lupinum/ginko'
import { isDate, validate, isPeriodStart, type Period, type Repeats, type Schema } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { checkRev, entryOf, fail, idempotent, type Actor } from '../access'
import { periodFields, periodOfTask, periodParams, periodStartOf, periodTaskOf, requestPeriod } from '../periods'
import type { Data } from '../content'
import { labeler, type Who } from '../names'
import { msg, recorded } from '../history'
import { needsProposal, propose } from '../policy'
import { lookupsFor } from '../write'
import { entryLabel as labelOf } from '../list'
import { current, rowsOf, stateOf } from './checks'
import { saveNow } from './save'
import { saveMsg } from './lines'
import { publishAs } from './publishing'
import { createAs } from './structure'

// ---- One entry per period (`repeats`, rule 3): a period task names no entry; the server finds or makes it. ----

/** A person in a sentence ("{who} hat …"), as the Studio writes them; none for the reader, the platform or a nameless member. */
const nameOf = (who: Who) => ('email' in who ? (who.name ? `${who.name} (${who.email})` : who.email) : 'name' in who && who.name ? who.name : undefined)

export const savePeriodArgs = {
  site: v.string(),
  opId: v.string(),
  /** The period task (`brick.id`, a task with `period: 'current' | 'next'`). */
  task: v.string(),
  /**
   * The first day of the period the sheet showed (`YYYY-MM-DD`). When the task's period at the time of the save is
   * another (the period turned while the sheet was open), nothing is written.
   */
  period: v.string(),
  /** Root field → value in storage format. Never the start: the period gives it. */
  fields: v.record(v.string(), v.any()),
  /**
   * What the sheet showed: the period's entry with its rev and its life state (`lifeRev`), or null for none. Anything
   * else found writes nothing (an unpublish moves no field rev, so only `lifeRev` tells that it went offline).
   */
  seen: v.union(v.null(), v.object({ entry: v.string(), rev: v.number(), lifeRev: v.number() })),
}

/**
 * The press's arguments; a request made through a period task (state E) stores them as they are, with `baseRev`, the
 * rev the freshness check of a request reads. Its `period` lets the yes tell that the period is over (rule 6).
 */
type PeriodRequest = ObjectType<typeof savePeriodArgs> & { baseRev?: number }

/**
 * Whether a request's stored arguments came from a period task: its yes runs `savePeriodAs` again. It tells by `period`,
 * which every press sends too: that holds because only requests store their arguments (a press is never stored).
 */
export const isPeriodRequest = (args: unknown): args is PeriodRequest => requestPeriod(args) !== undefined

/** `savePeriod` for an actor already known: the signed-in person, or the author of a request at its yes. */
export async function savePeriodAs(ctx: MutationCtx, actor: Actor, args: PeriodRequest) {
  if (args.seen) checkRev(args.seen.rev)
  return idempotent(ctx, actor, args, () => savePeriodNow(ctx, actor, args))
}

async function savePeriodNow(ctx: MutationCtx, actor: Actor, args: PeriodRequest) {
  const schema = actor.site.schema as Schema
  const { brickKey, brick, repeats, task } = periodTaskOf(schema, args.task)
  if (actor.role === 'staff' && !actor.held.includes(args.task)) fail('FORBIDDEN', 'errors.notYourTask')
  // A day inside a week is a bad call, not a turned week: only a period's first day can be one the sheet showed.
  if (!isDate(args.period) || !isPeriodStart(schema.week, args.period)) fail('INVALID', 'errors.dayInvalid')
  // The period gives the start: a call that sends one is refused, the right one too.
  if (Object.hasOwn(args.fields, repeats.start)) fail('INVALID', 'errors.periodStartFixed', undefined, { field: repeats.start })
  const allowed = periodFields(brick, repeats, task)
  if (Object.keys(args.fields).some((key) => !allowed.includes(key))) fail('FORBIDDEN', 'errors.notYourTask')
  // Read at the time of the save, so a sheet opened before midnight (or before the weekend rule) cannot write the old week.
  const period = periodOfTask(schema, repeats, task)
  const { params, days } = periodParams(period)
  /** A conflict's details: the row the server found with its life state (the sheet's next `seen`), and the plain days of the period that runs now. */
  const found = (row: Doc<'entries'>) => ({ ...(current(row) as Record<string, Json>), lifeRev: row.lifeRev, ...days })
  /** The same with who last wrote the row (made, saved or removed it), for the sheet's "{name} hat diese Woche …". */
  const lastBy = async (row: Doc<'entries'>) => {
    const last = await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', row._id)).order('desc').first()
    return last ? await (await labeler(ctx, actor)).who(last.actor) : undefined
  }
  const foundBy = async (row: Doc<'entries'>) => {
    const who = await lastBy(row)
    return { ...found(row), ...(who ? { who: who as Json } : {}) }
  }
  // The period the sheet showed is over: a press gets the conflict that says so; the yes to a request after
  // its period is over is stale (rule 6).
  if (args.period !== period.start) {
    if (actor.approvedBy) fail('INVALID', 'history.staleTimeGone')
    fail('CHANGED_SINCE', 'errors.periodTurned', params, days)
  }

  let entry: Doc<'entries'> | undefined
  if (args.seen) {
    const row = await entryOf(ctx, actor, args.seen.entry)
    const start = row.brick === brickKey ? periodStartOf(schema, repeats, row) : undefined
    // An entry of a later period is never this task's; one of an earlier period means the period turned.
    if (start === undefined || start > period.start) fail('FORBIDDEN', 'errors.notYourTask')
    if (start < period.start) fail('CHANGED_SINCE', 'errors.periodTurned', params, found(row))
    if (row.deletedAt) fail('CHANGED_SINCE', 'errors.periodEntryRemoved', params, await foundBy(row))
    // Taken offline since the sheet showed it: the press would put the week online again unseen. One that went
    // online meanwhile is what the press wanted; at the yes of a request the person who says yes decides.
    if (!actor.approvedBy && stateOf(row) === 'draft' && row.lifeRev !== args.seen.lifeRev) {
      const who = await lastBy(row)
      const name = who ? nameOf(who) : undefined
      fail('CHANGED_SINCE', 'errors.periodOffline', { named: name ? 'yes' : 'no', who: name ?? '' }, { ...found(row), ...(who ? { who: who as Json } : {}) })
    }
    entry = row
  } else {
    const taken = (await rowsOf(ctx, actor.site._id, brickKey)).find((r) => !r.deletedAt && periodStartOf(schema, repeats, r) === period.start)
    // A press gets the conflict (the sheet loads that entry); at the yes of a request there is no sheet, so the request is
    // stale with the sentence of rule 1 (rule 6), which a refusal gives and a conflict does not (`reasonOf`).
    if (taken) fail(actor.approvedBy ? 'INVALID' : 'CHANGED_SINCE', 'errors.periodTaken', params, actor.approvedBy ? found(taken) : await foundBy(taken))
  }

  // A press always puts its period online, so it counts as touching live content.
  if (await needsProposal(ctx, actor, entry ? 'save' : 'create', args.task, brickKey, { state: 'live' })) return await askForPeriod(ctx, actor, { args, brickKey, brick, repeats, period, entry })
  const door: Actor = { ...actor, periodDoor: true }
  if (!entry) return await createAs(ctx, door, { site: args.site, opId: args.opId, task: args.task, brick: brickKey, data: { ...args.fields, [repeats.start]: period.start }, publish: {} }, { inner: true })
  const saved = await saveNow(ctx, door, { site: args.site, opId: args.opId, task: args.task, entry: entry._id, baseRev: args.seen!.rev, fields: args.fields, publish: true })
  // State C: the press saves a draft and puts it online.
  const after = (await ctx.db.get(entry._id))!
  if (stateOf(after) !== 'draft') return saved
  return await publishAs(ctx, door, { site: args.site, opId: args.opId, task: args.task, entry: entry._id, lifeRev: after.lifeRev }, { inner: true })
}

/**
 * A press that needs a yes (state E): checked as the write would be, then one request per person, task and period. A
 * second press on an online week replaces the person's own waiting one, so the yes never puts older values online.
 * A week that is a draft is visible work, and saving it needs no yes (A2, F1): the press saves the draft, and the
 * request is to publish the draft as it is. An open one of this person stays, with its time; otherwise one is made.
 * A draft with a plan is the exception (A5, D154): the save made the plan this person's request for its time, so that
 * one waits alone and an older request to publish at once is withdrawn.
 */
async function askForPeriod(ctx: MutationCtx, actor: Actor, p: { args: PeriodRequest; brickKey: string; brick: Brick; repeats: Repeats; period: Period; entry?: Doc<'entries'> }) {
  const schema = actor.site.schema as Schema
  const before = (p.entry?.data ?? {}) as Data
  const data: Data = { ...before, ...p.args.fields, [p.repeats.start]: p.period.start }
  const { errors } = await validate(schema, p.brickKey, data, { mode: p.entry ? 'patch' : 'create', ...(await lookupsFor(ctx, actor.site._id, p.brick.fields, data)) })
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
  const draftWeek = p.entry !== undefined && stateOf(p.entry) === 'draft'
  // A planned draft week and nothing changed: it goes online at its time by itself, so there is nothing to ask (F1 × A5).
  if (draftWeek && !Object.keys(p.args.fields).length && p.entry!.publishAt !== undefined) return { entry: p.entry!._id, rev: p.entry!.rev, saved: true as const }
  const own = await ctx.db.query('proposals').withIndex('by_site_author_status_decided', (q) => q.eq('site', actor.site._id).eq('author', actor.user.id).eq('status', 'open')).take(100)
  const mine = own.filter((old) => isPeriodRequest(old.args) && old.args.task === p.args.task && old.args.period === p.period.start)
  const waiting = draftWeek ? mine.find((old) => old.op === 'publish' && old.entry === p.entry!._id) : undefined
  for (const old of mine) if (old !== waiting) await ctx.db.patch(old._id, { status: 'withdrawn', decidedBy: actor.user.id, decidedAt: Date.now() })
  const roots = Object.keys(p.args.fields)
  const pick = (d: Data) => Object.fromEntries(roots.filter((r) => d[r] !== undefined).map((r) => [r, d[r]!]))
  const request: PeriodRequest = { ...p.args, ...(p.args.seen ? { baseRev: p.args.seen.rev } : {}) }
  const door: Actor = { ...actor, periodDoor: true, forceProposal: false }
  // The request to publish a draft week names the draft's state in `seen` and carries no values of its own: the draft
  // holds them, so a later save of the draft is what the yes puts online (laid over, old values would undo it).
  const toPublish = (draft: Doc<'entries'>) => ({ ...request, fields: {}, seen: { entry: draft._id, rev: draft.rev, lifeRev: draft.lifeRev }, baseRev: draft.rev }) as unknown as Json
  const askToPublish = async (draft: Doc<'entries'>) => ({ entry: draft._id, rev: draft.rev, ...await propose(ctx, actor, {
    op: 'publish', brick: p.brickKey, entry: draft._id, args: toPublish(draft),
    base: { lifeRev: draft.lifeRev }, before: { state: 'draft' }, after: { state: 'live' },
    ...recorded(msg('history.publishProposal', { title: labelOf(schema, p.brickKey, draft.data as Data) }), schema),
  }) })
  // State E: the week is made as a draft, and the request is to publish it (slice 4, A2c). The yes goes through the door
  // again with that draft, like a press of state C. The sheet goes on with the draft: its id and rev come back.
  if (!p.entry) {
    const made = await createAs(ctx, door, { site: p.args.site, opId: `${p.args.opId}:draft`, task: p.args.task, brick: p.brickKey, data }, { inner: true }) as { entry: Id<'entries'> }
    return await askToPublish((await ctx.db.get(made.entry))!)
  }
  if (draftWeek) {
    const saved = roots.length ? await saveNow(ctx, door, { site: p.args.site, opId: `${p.args.opId}:draft`, task: p.args.task, entry: p.entry._id, baseRev: p.args.seen!.rev, fields: p.args.fields }) : undefined
    const draft = (await ctx.db.get(p.entry._id))!
    if (saved && 'planWaits' in saved && saved.planWaits !== undefined) {
      if (waiting) await ctx.db.patch(waiting._id, { status: 'withdrawn', decidedBy: actor.user.id, decidedAt: Date.now() })
      const planned: { entry: Id<'entries'>; rev: number; planWaits: number } = { entry: draft._id, rev: draft.rev, planWaits: saved.planWaits }
      return planned
    }
    if (!waiting) return await askToPublish(draft)
    await ctx.db.patch(waiting._id, { args: { ...(waiting.args as Record<string, Json>), ...(toPublish(draft) as Record<string, Json>), opId: (waiting.args as { opId: string }).opId } })
    return { entry: draft._id, rev: draft.rev, saved: true as const }
  }
  const entry = p.entry
  return await propose(ctx, actor, {
    op: 'save', brick: p.brickKey, entry: entry._id, args: request as unknown as Json,
    base: { rev: entry.rev, fieldRevs: Object.fromEntries(roots.map((r) => [r, entry.fieldRevs[r] ?? 0])) },
    before: pick(before) as Json, after: pick(data) as Json, ...recorded(saveMsg(schema, p.brick, entry, roots, data, false), schema),
  })
}
