// Unpublished changes of an online entry: written by a save, published now or as a dated change, or discarded.
// The read side (which fields wait, their values over the entry) is lib/pending.ts.
import type { Json, Locale } from '@lupinum/ginko'
import { entryBytes, fitsBudget, todayIn, validate, type Schema } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { authorize, byOf, checkRev, entryOf, fail, idempotent, type Actor } from '../access'
import { treesOf, type Data, type Prints } from '../content'
import { msg, recorded, type Recorded } from '../history'
import { dropPending, overlay, pendingOf, syncPendingRefs, underRoot, type Pending } from '../pending'
import { needsProposal, propose } from '../policy'
import { translationNotes } from '../translation'
import { BUDGET, checkNewFiles, checkNewLinks, commitEntry, lookupsFor, overBudget, same } from '../write'
import { checkDay, datedOf, fieldNames, planDated, refuseTaskWithoutDay, writeDated } from '../dated'
import { entryLabel as labelOf } from '../list'
import { brickOf, current, fieldOrder, lifeStateOf, refuseSecondEntry, refuseUndatable } from './checks'
import { freeSlug, moveSlugRows, plainObject, textOf } from './names'
import type { publishArgs } from './args'
import { datedWords } from './lines'
import { checkWaiting, countWaiting, waitingBytes } from '../waiting'

export const printsOf = (p: Prints, root: string) => Object.fromEntries(Object.entries(p).filter(([leaf]) => underRoot(leaf, root)))

// ---- Unpublished changes (lib/pending.ts): saved, published, scheduled, discarded. ----

/**
 * Keeps a checked save of a live entry as unpublished changes. The entry's rev and the fieldRevs of the roots move, so
 * other open forms see a conflict as after any save; the content, its counters and the website stay as they are. A root
 * saved back to its live value leaves the set, and an empty set leaves nothing behind.
 */
export async function savePending(ctx: MutationCtx, actor: Actor, w: { entry: Doc<'entries'>; held: Pending | null; roots: string[]; data: Data; prints: Prints; warnings: Json }) {
  const { entry, held } = w
  const site = actor.site
  // The limits as if it were published, so publishing never fails on them; the bytes count once they are published.
  const bytes = entryBytes(w.data, w.prints)
  if (!fitsBudget(bytes, entry.bytes, BUDGET.entryBytes)) fail('TOO_LARGE', 'errors.entryTooLarge', overBudget(bytes, BUDGET.entryBytes))
  const siteBytes = site.bytes - entry.bytes + bytes
  if (!fitsBudget(siteBytes, site.bytes, BUDGET.siteBytes)) fail('TOO_LARGE', 'errors.siteStorageLimitReached', overBudget(siteBytes, BUDGET.siteBytes))
  const trees = await treesOf(brickOf(site.schema as Schema, entry).fields, w.data)
  const treeBytes = (site.treeBytes ?? 0) - (entry.treeBytes ?? 0) + trees.bytes
  if (!fitsBudget(treeBytes, site.treeBytes ?? 0, BUDGET.treeBytes)) fail('TOO_LARGE', 'errors.entryTooComplex')

  const rev = entry.rev + 1
  const fields: Record<string, Json> = { ...held?.fields }
  const revs: Record<string, number> = { ...held?.revs }
  const prints: Prints = Object.fromEntries(Object.entries(held?.prints ?? {}).filter(([leaf]) => !w.roots.some((r) => underRoot(leaf, r))))
  const live = entry.data as Data
  for (const root of w.roots) {
    if (same(w.data[root], live[root]) && same(printsOf(w.prints, root), printsOf(entry.prints, root))) {
      delete fields[root]
      delete revs[root]
      continue
    }
    fields[root] = w.data[root] ?? null
    revs[root] = rev
    Object.assign(prints, printsOf(w.prints, root))
  }
  await bumpRevs(ctx, entry, w.roots)
  const now = Date.now()
  const pending = Object.keys(fields).length > 0
  if (!pending) {
    if (held) await dropPending(ctx, held)
  } else {
    // What waits on the site grows by this entry's unpublished changes (lib/waiting.ts).
    await checkWaiting(ctx, site._id, waitingBytes(held), waitingBytes({ fields, prints }))
    if (held) await ctx.db.patch(held._id, { fields, prints, revs, by: actor.user.id, at: now })
    else await ctx.db.insert('pendingChanges', { site: site._id, entry: entry._id, brick: entry.brick, fields, prints, revs, by: actor.user.id, since: now, at: now })
    await countWaiting(ctx, site._id, waitingBytes({ fields, prints }) - waitingBytes(held))
    await syncPendingRefs(ctx, site.schema as Schema, { site: site._id, entry: entry._id, brick: entry.brick, fields })
  }
  return { entry: entry._id, rev, contentRev: site.contentRev, warnings: w.warnings, translation: [], pending }
}

/** Moves the entry's rev and the fieldRevs of `roots` without touching its content, so open forms see a conflict. */
async function bumpRevs(ctx: MutationCtx, entry: Doc<'entries'>, roots: string[]) {
  const rev = entry.rev + 1
  await ctx.db.patch(entry._id, { rev, fieldRevs: { ...entry.fieldRevs, ...Object.fromEntries(roots.map((r) => [r, rev])) } })
  return rev
}

/**
 * What publishing the unpublished changes writes, checked like a save that puts them live: no root changed online
 * since it was saved (an undo, a revert or an older proposal), the values still fit the schema, files and links
 * hold, and a foreign address is still free. Reads only, so a scheduled run can catch the refusal.
 */
async function pendingPlan(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending) {
  const schema = actor.site.schema as Schema
  const brick = brickOf(schema, entry)
  // In the form's order, for the history line.
  const roots = Object.keys(held.fields).sort((a, b) => fieldOrder(brick, a) - fieldOrder(brick, b))
  const moved = roots.filter((r) => (entry.fieldRevs[r] ?? 0) > (held.revs[r] ?? 0))
  if (moved.length) fail('CHANGED_SINCE', 'errors.liveChangedMeanwhile', undefined, { ...(current(entry) as object), conflicts: moved })
  const { data, prints } = overlay(entry, held)
  const live = entry.data as Data
  const { errors } = await validate(schema, entry.brick, data, { mode: 'patch', changed: new Set(roots), ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
  await refuseSecondEntry(ctx, actor, entry.brick, brick, data, { self: entry._id, changed: roots })
  await checkNewFiles(ctx, actor.site._id, brick.fields, live, data)
  await checkNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before: live, after: data }])
  // A foreign address made while saving goes online now: still free, or the next free one.
  const slugs: { locale: Locale; moved: { slug: string }[] }[] = []
  for (const root of roots) {
    const field = brick.fields[root]
    if (field?.type !== 'slug') continue
    const next = plainObject(data[root])
    const was = plainObject(live[root])
    for (const locale of schema.locales.slice(1)) {
      const wanted = textOf(next[locale])
      if (!wanted || wanted === textOf(was[locale])) continue
      const slug = await freeSlug(ctx, actor, entry.brick, locale, wanted, entry._id)
      data[root] = { ...plainObject(data[root]), [locale]: slug }
      slugs.push({ locale, moved: [{ slug }] })
    }
  }
  return { brick, roots, data, prints, slugs }
}

type PendingPlan = Awaited<ReturnType<typeof pendingPlan>>

/** Puts the unpublished changes online through the normal write path: one undoable change with the diff to the live version. */
async function applyPending(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending, plan: PendingPlan, history: Recorded, opId: string) {
  const written = await commitEntry(ctx, { actor, entry, fields: plan.brick.fields, roots: plan.roots, data: plan.data, prints: plan.prints, kind: 'save', history, opId })
  for (const s of plan.slugs) await moveSlugRows(ctx, actor, entry, s.locale, s.moved)
  await dropPending(ctx, held)
  return written
}

export const pickRoots = (roots: string[], d: Data) => Object.fromEntries(roots.filter((r) => d[r] !== undefined).map((r) => [r, d[r]!]))

/**
 * Puts an entry's unpublished changes online now, as "Publish" does (the same check and write), for a caller that
 * already decided (the dated-changes migration of a time that has come). Refusals throw as for a person.
 */
export async function publishHeldNow(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending, opId: string) {
  const schema = actor.site.schema as Schema
  const plan = await pendingPlan(ctx, actor, entry, held)
  const history = recorded(msg('history.publishedChanges', { title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldNames(schema, entry.brick, plan.roots) }), schema)
  return await applyPending(ctx, actor, entry, held, plan, history, opId)
}

/**
 * `publish` of a live entry: its unpublished changes, now or, with `from`, as a dated change of that day (D125). A time
 * (`at`) is for a draft only (D130); an approved request whose day has passed publishes at once. `rev` (optional) is
 * the version the person saw.
 */
export async function publishPending(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, args: ObjectType<typeof publishArgs>) {
  const schema = actor.site.schema as Schema
  const held = await pendingOf(ctx, entry._id)
  if (!held) fail('INVALID', 'errors.entryAlreadyOnline', undefined, lifeStateOf(entry))
  // Publishing puts every waiting field online: the person needs the right to change each of them, as for a save.
  authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'edit', fields: Object.keys(held.fields), entry })
  if (args.rev !== undefined && args.rev !== entry.rev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
  if (args.at !== undefined) fail('INVALID', 'errors.liveTakesDay')
  const lateDay = args.from !== undefined && actor.approvedBy !== undefined && args.from <= todayIn(schema.timeZone)
  if (args.from !== undefined && !lateDay) return await publishPendingDated(ctx, actor, entry, held, args, args.from)
  const late = lateDay
  // As a late yes of a save: the run would stop a field a change may no longer set.
  if (late) refuseUndatable(schema, entry, brickOf(schema, entry), Object.keys(held.fields))
  const plan = await pendingPlan(ctx, actor, entry, held)
  const title = labelOf(schema, entry.brick, entry.data as Data)
  const fields = fieldNames(schema, entry.brick, plan.roots)

  if (await needsProposal(ctx, actor, 'publish', args.task, entry.brick, entry)) {
    return await propose(ctx, actor, {
      op: 'publish', brick: entry.brick, entry: entry._id, args: { ...args, rev: entry.rev } as unknown as Json, base: { lifeRev: entry.lifeRev, rev: entry.rev },
      before: pickRoots(plan.roots, entry.data as Data) as Json, after: pickRoots(plan.roots, plan.data) as Json,
      ...recorded(msg('history.publishChangesProposal', { title, fields }), schema),
    })
  }
  const written = await applyPending(ctx, actor, entry, held, plan, recorded(msg(late ? 'history.publishedChangesLate' : 'history.publishedChanges', { title, fields }), schema), args.opId)
  const translation = translationNotes(schema, entry.brick, { _id: entry._id, data: plan.data, prints: plan.prints }, entry.data as Data, plan.roots)
  return { entry: entry._id, lifeRev: entry.lifeRev, rev: written.rev, contentRev: written.contentRev, change: written.change, state: 'live', translation }
}

/**
 * `publish` with `from` of a live entry (D125): its unpublished changes become one dated change of that day (fields,
 * prints and revs move; the unpublished row is gone). The whole call is refused when one of the fields may not be in a
 * change (the address, the fields that say when or where; a new address in another language waits as the address).
 */
async function publishPendingDated(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, held: Pending, args: ObjectType<typeof publishArgs>, from: string) {
  const schema = actor.site.schema as Schema
  const brick = brickOf(schema, entry)
  checkDay(schema, from)
  refuseTaskWithoutDay(schema, args.task)
  const roots = Object.keys(held.fields).sort((a, b) => fieldOrder(brick, a) - fieldOrder(brick, b))
  refuseUndatable(schema, entry, brick, roots)
  const moved = roots.filter((r) => (entry.fieldRevs[r] ?? 0) > (held.revs[r] ?? 0))
  if (moved.length) fail('CHANGED_SINCE', 'errors.liveChangedMeanwhile', undefined, { ...(current(entry) as object), conflicts: moved })
  const plan = await planDated(ctx, actor.site, entry, from, held.fields as Record<string, Json>, await datedOf(ctx, entry._id))
  const words = datedWords(schema, entry, plan)
  if (await needsProposal(ctx, actor, 'publish', args.task, entry.brick, entry)) {
    return await propose(ctx, actor, {
      op: 'publish', brick: entry.brick, entry: entry._id, args: { ...args, rev: entry.rev } as unknown as Json, base: { lifeRev: entry.lifeRev, rev: entry.rev },
      before: plan.before as Json, after: plan.after as Json, ...recorded(msg('history.datedFromPendingProposal', words), schema),
    })
  }
  const written = await writeDated(ctx, actor, entry, plan, held.revs, [{ kind: 'dated', history: recorded(msg('history.datedFromPending', words), schema) }], args.opId)
  await dropPending(ctx, held)
  return { entry: entry._id, lifeRev: entry.lifeRev, rev: entry.rev, contentRev: written.contentRev, change: written.change, state: 'live', from, translation: [] }
}

export const discardArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), rev: v.optional(v.number()) }

/**
 * Verwerfen: the unpublished changes go, the live version stays. Needs the right to change those fields, no yes (nothing
 * online changes). `rev`: the version the person saw, so a newer save of someone else is not thrown away unseen.
 */
export async function discardAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof discardArgs>) {
  if (args.rev !== undefined) checkRev(args.rev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const held = await pendingOf(ctx, entry._id)
    if (!held) fail('INVALID', 'errors.noUnpublishedChanges')
    const roots = Object.keys(held.fields)
    authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'edit', fields: roots, entry })
    if (args.rev !== undefined && args.rev !== entry.rev) fail('CHANGED_SINCE', 'errors.someoneChangedMeanwhile', undefined, current(entry))
    await dropPending(ctx, held)
    // Open forms that show the unpublished values see a conflict, as after a save.
    const rev = await bumpRevs(ctx, entry, roots)
    const change = await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'discard',
      ...recorded(msg('history.changesDiscarded', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema), entryRev: rev, contentRev: actor.site.contentRev, at: Date.now(),
    })
    return { entry: entry._id, rev, change }
  })
}
