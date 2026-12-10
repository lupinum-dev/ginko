// Entries as a whole: create, duplicate, remove, restore, purge, and their order in a list.
import type { Brick, CollectionBrick, Field, Json } from '@lupinum/ginko'
import { effectiveMax, entryBytes, deletesEnded, shownOn, sha256, sortEntries, todayIn, validate, withPublishedOn, planDay, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import { internal } from '../../_generated/api'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { actorFor, authorize, byOf, checkRev, entryOf, fail, idempotent, SYSTEM, type Actor } from '../access'
import { fileIdsOf, newOrder, nextPrints, treesOf, type Data } from '../content'
import { msg, recorded } from '../history'
import { isLocale, t } from '../i18n'
import { countersOf, purgeEntry, softRemove, writeCounters } from '../lifecycle'
import { needsProposal, propose, refuseDirectWrite } from '../policy'
import { translationNotes } from '../translation'
import { BUDGET, checkFiles, brokenNewLinks, checkNewLinks, entryUses, lookupsFor, overBudget, sizeText, syncEntryRefs, syncFileRefs, uploadIdsOf } from '../write'
import { putTrees } from '../trees'
import { entryLabel as labelOf, statusOfRow } from '../list'
import { current, failedFields, lifeStateOf, liveField, onlineErrors, refuseSecondEntry, rowsOf, structuralBrick } from './checks'
import { nameFixedFor, namedAs, namedFor, plainObject } from './names'
import { checkFuture, lapsed, publishAs } from './publishing'

/**
 * Room for one more live entry in a collection (SPEC 4.2 create). Returns the expired entries
 * to remove first, oldest order first; fails when the collection is full and nothing expired.
 */
function roomPlan(actor: Actor, brick: CollectionBrick, rows: Doc<'entries'>[]): Doc<'entries'>[] {
  const live = rows.filter((r) => !r.deletedAt)
  // A brick with `repeats` has no max: one entry per period (rule 1) is its limit.
  if (brick.max === undefined || live.length < brick.max) return []
  const need = live.length - brick.max + 1
  const schema = actor.site.schema as Schema
  const today = todayIn(schema.timeZone)
  // A draft is never expired: it is not published yet (SPEC 15). It still takes a place in `max`.
  const expired = deletesEnded(brick) ? live.filter((r) => r.state !== 'draft' && !shownOn(brick as Brick, r.data, today, schema.week)) : []
  if (expired.length < need) fail('INVALID', 'errors.collectionFull', { max: brick.max }, { max: brick.max })
  return expired.slice(0, need)
}

export const createArgs = {
  site: v.string(),
  opId: v.string(),
  task: v.optional(v.string()),
  brick: v.string(),
  /** Stored-format values of the whole entry; list rows carry their `_id`s. Slugs are set by the server. */
  data: v.record(v.string(), v.any()),
  /**
   * Only for a collection with `drafts` (SPEC 15). Absent: a draft. `{}`: live at once.
   * `{ at }`: a draft that goes online at `at` (ms). Ignored for a collection without `drafts`.
   */
  publish: v.optional(v.object({ at: v.optional(v.number()) })),
}

/** `create` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
/**
 * `name`: the entry comes with its own name and slugs (`ginko push`: the file name, checked free by the caller); without
 * it the name is made from the entry's title.
 */
export async function createAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof createArgs>, opts: { copy?: boolean; inner?: true; name?: string } = {}) {
  // `inner`: a door that runs inside its own repeated-op step (`savePeriod`) creates without a second one.
  const run = async () => {
    const schema = actor.site.schema as Schema
    const brick = structuralBrick(schema, args.brick)
    // A create task that lists `fields` writes only those (`authorize`); a copy carries over what the entry already holds.
    authorize(actor, schema, { task: args.task, brick: args.brick, kind: 'create', ...(opts.copy ? {} : { fields: Object.keys(args.data), values: args.data as Record<string, Json> }) })

    // Retired fields are not writable (SPEC 4.1 step 3); validation skips them, so reject them here.
    for (const key of Object.keys(args.data)) liveField(brick, key)
    const slugged = opts.name === undefined ? await namedFor(ctx, actor, args.brick, brick, args.data as Data) : await namedAs(ctx, actor, args.brick, brick, args.data as Data, opts.name)
    // A new entry is a draft (SPEC 15); only `publish: {}` puts it live at once. "Show me first" asks to go online.
    const publish = args.publish ?? (actor.forceProposal ? {} : undefined)
    const lateAt = lapsed(actor, publish?.at)
    const draft = publish === undefined || (publish.at !== undefined && !lateAt)
    const at = draft ? publish?.at : undefined
    // Checked before anything reads it as a day (`planDay`) and before anything is written, so a late failure (apply
    // of a proposal) leaves no half-done removal behind.
    if (at !== undefined) checkFuture(at)
    // Online at once, an empty `publishedOn` field holds the site's day; a draft's is filled when it goes online, and
    // counts as filled for the check (D108).
    const data = draft ? slugged.data : withPublishedOn(schema, args.brick, slugged.data)
    // Translations sent with a new entry are fresh: every foreign leaf gets the print of its main value.
    const prints = nextPrints({ fields: brick.fields, roots: Object.keys(brick.fields), before: {}, after: data, prints: {}, main: schema.locales[0]!, confirm: undefined })
    // A draft without a time may be incomplete, not badly formed (D115, mode `draft`), and what it lacks comes back as
    // warnings. Online at once or planned, it is checked in full.
    const { errors, warnings } = await validate(schema, args.brick, withPublishedOn(schema, args.brick, data, planDay(schema, at)), { mode: draft && at === undefined ? 'draft' : 'create', ...(await lookupsFor(ctx, actor.site._id, brick.fields, data)) })
    if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
    await refuseSecondEntry(ctx, actor, args.brick, brick, data)

    const rows = await rowsOf(ctx, actor.site._id, args.brick)
    const removing = roomPlan(actor, brick, rows)
    const c = countersOf(actor.site)
    if (c.entryCount - removing.length >= BUDGET.entries) fail('TOO_LARGE', 'errors.siteEntryLimitReached')
    const size = entryBytes(data, prints)
    if (size > BUDGET.entryBytes) fail('TOO_LARGE', 'errors.entryTooLarge', overBudget(size, BUDGET.entryBytes))
    if (c.bytes + size > BUDGET.siteBytes) fail('TOO_LARGE', 'errors.siteStorageLimitReached', overBudget(c.bytes + size, BUDGET.siteBytes))
    const trees = await treesOf(brick.fields, data)
    if (c.treeBytes + trees.bytes > BUDGET.treeBytes) fail('TOO_LARGE', 'errors.entryTooComplex')
    const files = fileIdsOf(brick.fields, data, { isUploadId: uploadIdsOf(ctx) })
    await checkFiles(ctx, actor.site._id, files, fileIdsOf(brick.fields, data, { only: 'image' }))

    // A plain draft is not live; a live or scheduled entry is (SPEC 17). An add that waits for a yes is a draft plus a
    // request to publish it (slice 4, A2b): the draft is the asker's to correct, and the yes is for the draft the owner
    // looks at (D153). The request is checked as the publish is (the full check, its links), now and again at the yes.
    if (await needsProposal(ctx, actor, 'create', args.task, args.brick, { state: draft && at === undefined ? 'draft' : 'live' })) {
      const made = await createAs(ctx, { ...actor, forceProposal: false }, { ...args, publish: undefined }, { ...opts, inner: true }) as { entry: Id<'entries'>; rev: number; contentRev: number; state: 'draft'; warnings: Json }
      const { lifeRev } = (await ctx.db.get(made.entry))!
      const asked = await publishAs(ctx, actor, { site: args.site, opId: `${args.opId}:publish`, ...(args.task === undefined ? {} : { task: args.task }), entry: made.entry, lifeRev, ...(at === undefined ? {} : { at }) }, { inner: true }) as { proposal?: Id<'proposals'>; status?: string }
      // The add waits for a yes, so its publish must be a request too. Any other answer would put the entry online
      // without a yes: fail, so the whole call rolls back, draft included (roles and keys: proposals.test, P1).
      if (asked.status !== 'open' || asked.proposal === undefined) throw new Error('An add that waits for a yes was published without one.')
      return { ...made, proposal: asked.proposal, status: 'open' as const }
    }

    for (const expired of removing) {
      await softRemove(ctx, c, expired, args.opId, SYSTEM, recorded(msg('history.expiredRemoved', { title: labelOf(schema, args.brick, expired.data) }), schema))
    }
    const order = newOrder(brick, rows.map((r) => r.order))
    const entry = await ctx.db.insert('entries', {
      site: actor.site._id, brick: args.brick, kind: 'item', order, data, rev: 1,
      fieldRevs: Object.fromEntries(Object.keys(brick.fields).map((name) => [name, 1])), lifeRev: 1, prints, bytes: size, treeBytes: trees.bytes,
      // A draft's `contentAt` is set again when it goes live.
      contentAt: Date.now(),
      ...(draft ? { state: 'draft' as const } : {}),
      // Online or planned from the start, the name is fixed at once (D96); a name a file gives (a push) is fixed too.
      name: slugged.name, ...(!draft || at !== undefined || opts.name !== undefined ? { nameFixed: true as const } : {}),
      // Staff always create through a create task, and may change what they created with it later (`authorize`).
      ...(actor.role === 'staff' ? { createdBy: actor.user.id } : {}),
    })
    await putTrees(ctx, actor.site._id, entry, trees.json)
    if (at !== undefined) await ctx.db.patch(entry, { publishAt: at, publishBy: actor.user.id, publishJob: await ctx.scheduler.runAt(at, internal.entries.publishDue, { entry, at }) })
    for (const row of slugged.slugs) {
      await ctx.db.insert('slugs', { site: actor.site._id, brick: args.brick, locale: row.locale, slug: row.slug, entry })
    }
    // A live or scheduled entry puts its links online; checked after the insert so its own URL is known (a failure undoes the whole create).
    if (!draft || at !== undefined) await checkNewLinks(ctx, actor.site, [{ entry: (await ctx.db.get(entry))!, fields: brick.fields, before: {}, after: data }], at)
    c.entryCount += 1
    c.bytes += size
    c.treeBytes += trees.bytes
    if (!draft) c.contentRev += 1
    const label = labelOf(schema, args.brick, data)
    const change = await ctx.db.insert('changes', {
      site: actor.site._id, entry, brick: args.brick, ...byOf(actor), opId: args.opId, kind: 'create',
      ...recorded(!draft ? (lateAt ? msg('history.publishedLate', { title: label }) : msg('history.created', { title: label })) : at === undefined ? msg('history.draftCreated', { title: label }) : msg('history.draftCreatedScheduled', { title: label, at }), schema),
      after: data, entryRev: 1, contentRev: c.contentRev, at: Date.now(),
    })
    await syncEntryRefs(ctx, actor.site._id, entry, await entryUses(ctx, brick.fields, data, schema.locales))
    if (files.size) await syncFileRefs(ctx, actor.site._id, 'change', change, files)
    await writeCounters(ctx, actor.site._id, c)

    // What the other languages show of the new entry (the Studio's message after saving); a draft is not on the website.
    const translation = draft ? [] : translationNotes(schema, args.brick, { _id: entry, data, prints }, {}, Object.keys(brick.fields))
    return { entry, rev: 1, contentRev: c.contentRev, state: draft ? 'draft' : 'live', ...(at === undefined ? {} : { publishAt: at }), translation, warnings: warnings as unknown as Json }
  }
  return opts.inner ? await run() : await idempotent(ctx, actor, args, run)
}

// ---- Duplicate (SPEC 4.2): a new entry made with the normal create path. ----

export const duplicateArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string() }

/** The same row `_id` for the same operation, so a retry with the same `opId` sends the same data and is replayed. */
const rowIdFor = (opId: string, path: string) => sha256(`${opId}:${path}`).slice(0, 10)

/** List rows of the copy get their own `_id`s, so the two entries share no row identity (history, translation prints). */
function withNewRowIds(field: Field, value: Json, path: string, opId: string): Json {
  if (field.type !== 'list' || !Array.isArray(value)) return value
  return value.map((row, i) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return row
    const out: Record<string, Json> = { ...row, _id: rowIdFor(opId, `${path}.${i}`) }
    for (const [key, inner] of Object.entries(field.of)) if (out[key] !== undefined) out[key] = withNewRowIds(inner, out[key]!, `${path}.${i}.${key}`, opId)
    return out
  })
}

/** The copy's label in that text's language ("Weinabend (Kopie)", "Wine evening (copy)"); English for a language the catalog lacks. */
const copyText = (text: string, locale: string) => t(isLocale(locale) ? locale : 'en', 'content.copyOf', { text })

/** The copy mark after every text of the value, or the value as it is when one of them would then be too long. `main` is the language of a plain text. */
function withCopySuffix(field: Field, value: Json, main: string): Json {
  const texts: [string, Json][] = typeof value === 'string' ? [[main, value]] : Object.entries(plainObject(value))
  const max = effectiveMax(field)
  const marked = texts.map(([locale, text]) => [locale, typeof text === 'string' && text !== '' ? copyText(text, locale) : text] as const)
  if (marked.some(([, text]) => typeof text === 'string' && [...text].length > max)) return value
  return typeof value === 'string' ? marked[0]![1] : Object.fromEntries(marked)
}

/**
 * The data of the copy: live fields only; slugs left out (create makes new, free ones from their source,
 * so "Wildwoche (Kopie)" becomes `wildwoche-kopie`, then `wildwoche-kopie-2`). The copy mark goes on the field that
 * names an entry (`listing.title`) when it is a text or longtext field (a date title stays a date), and on the text a
 * slug is made from.
 */
function copyOf(brick: CollectionBrick, data: Data, opId: string, main: string): Data {
  // A period's start stays behind: the copy is a draft without a week, and the editor asks for one.
  const start = brick.repeats?.start
  const slugSources = new Set(Object.values(brick.fields).flatMap((field) => (field.type === 'slug' && !field.retired ? [field.from] : [])))
  const label = brick.listing.title
  const out: Data = {}
  for (const [name, field] of Object.entries(brick.fields)) {
    if (field.retired || field.type === 'slug' || name === start || data[name] === undefined) continue
    const value = withNewRowIds(field, data[name]!, name, opId)
    const marked = (name === label && (field.type === 'text' || field.type === 'longtext')) || (field.type === 'text' && slugSources.has(name))
    out[name] = marked ? withCopySuffix(field, value, main) : value
  }
  return out
}

/**
 * Creates a copy of an entry. Rights, limits, checks, file references and the approval policy are
 * those of `create`; the copy is a draft. Staff names the create task.
 */
export async function duplicateAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof duplicateArgs>) {
  const entry = await entryOf(ctx, actor, args.entry)
  const schema = actor.site.schema as Schema
  const brick = structuralBrick(schema, entry.brick)
  authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'create' })
  if (entry.deletedAt) fail('INVALID', 'errors.removedEntryCannotCopy')
  return createAs(ctx, actor, {
    site: args.site, opId: args.opId, ...(args.task === undefined ? {} : { task: args.task }),
    brick: entry.brick, data: copyOf(brick, entry.data as Data, args.opId, schema.locales[0]!),
  }, { copy: true })
}

export const removeArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() }

/** `remove` for an actor already known: the platform's signed-in person, or the agent door's key (SPEC 16). */
export async function removeAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof removeArgs>) {
  checkRev(args.lifeRev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    structuralBrick(schema, entry.brick)
    authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'remove', entry })
    if (entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))

    const label = labelOf(schema, entry.brick, entry.data as Data)
    if (await needsProposal(ctx, actor, 'remove', args.task, entry.brick, entry)) {
      return await propose(ctx, actor, {
        op: 'remove', brick: entry.brick, entry: entry._id, args: args as unknown as Json, base: { lifeRev: entry.lifeRev },
        before: entry.data as Json, ...recorded(msg('history.removeProposal', { title: label }), schema),
      })
    }

    const c = countersOf(actor.site)
    await softRemove(ctx, c, entry, args.opId, byOf(actor), recorded(msg('history.removed', { title: label }), schema))
    await writeCounters(ctx, actor.site._id, c)
    // The new lifeRev lets the UI undo this at once (restore after remove, remove after restore).
    return { entry: entry._id, contentRev: c.contentRev, lifeRev: entry.lifeRev + 1 }
  })
}

export const restoreArgs = { site: v.string(), opId: v.string(), task: v.optional(v.string()), entry: v.string(), lifeRev: v.number() }

export async function restoreHandler(ctx: MutationCtx, args: ObjectType<typeof restoreArgs>) {
  const actor = await actorFor(ctx, args.site)
  checkRev(args.lifeRev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const brick = structuralBrick(schema, entry.brick)
    // Restoring belongs to the remove task (SPEC 2.7: restore is part of remove); so the maker of a draft that was never
    // out may restore it with their add task, as they may remove it (D156).
    authorize(actor, schema, { task: args.task, brick: entry.brick, kind: 'remove', entry })
    refuseDirectWrite(actor, entry.brick, args.task)
    if (!entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))

    const rows = await rowsOf(ctx, actor.site._id, entry.brick)
    const live = rows.filter((r) => !r.deletedAt).length
    if (brick.max !== undefined && live >= brick.max) fail('INVALID', 'errors.collectionFull', { max: brick.max }, { max: brick.max })
    // A plan whose week was planned again while it was in the trash would hide one of the two.
    await refuseSecondEntry(ctx, actor, entry.brick, brick, entry.data as Data, { whole: true })
    const c = countersOf(actor.site)
    if (c.entryCount >= BUDGET.entries) fail('TOO_LARGE', 'errors.siteEntryLimitReached')
    // The trash does not count toward the site's budget, so a restore needs room for the entry again.
    if (c.bytes + entry.bytes > BUDGET.siteBytes) fail('TOO_LARGE', 'errors.restoreNoRoom', { limit: sizeText(BUDGET.siteBytes) })
    // The trash keeps no trees: they are made again.
    const trees = await treesOf(brick.fields, entry.data as Data)
    if (c.treeBytes + trees.bytes > BUDGET.treeBytes) fail('TOO_LARGE', 'errors.entryTooComplex')

    const order = newOrder(brick, rows.map((r) => r.order))
    const now = Date.now()
    await ctx.db.patch(entry._id, { deletedAt: undefined, lifeRev: entry.lifeRev + 1, rev: entry.rev + 1, order, treeBytes: trees.bytes })
    await putTrees(ctx, actor.site._id, entry._id, trees.json)
    const label = labelOf(schema, entry.brick, entry.data as Data)
    // An entry that was online comes back online only when it passes the full check and its links lead somewhere
    // (D109): a field may have become required, or a target removed, while it was in the trash. Else it comes back
    // as a draft and the history says why. Checked after `deletedAt` is cleared, so its own address counts.
    let history = msg('history.restored', { title: label })
    let online = entry.state !== 'draft'
    if (online) {
      // Restore fills no `publishedOn`: the entry was online before, and today would be a wrong date on it (D109).
      const invalid = await onlineErrors(ctx, actor.site._id, schema, entry, false)
      const broken = invalid.length ? undefined : await brokenNewLinks(ctx, actor.site, [{ entry, fields: brick.fields, before: {}, after: entry.data as Data }])
      if (invalid.length) history = msg('history.restoredAsDraftInvalid', { title: label, ...failedFields(schema, entry.brick, invalid) })
      else if (broken) history = msg('history.restoredAsDraftBrokenLink', { title: label, link: broken.href })
      online = !invalid.length && !broken
    }
    // A live entry is online again: its name no longer follows the title (D96), also for one removed before names were fixed.
    if (online) await ctx.db.patch(entry._id, { contentAt: now, ...nameFixedFor(entry) })
    else if (entry.state !== 'draft') await ctx.db.patch(entry._id, { state: 'draft' })
    c.entryCount += 1
    c.bytes += entry.bytes
    c.trashBytes -= entry.bytes
    c.treeBytes += trees.bytes
    // A restored draft stays out of the bundle (its schedule went with the removal).
    if (online) c.contentRev += 1
    await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'restore',
      ...recorded(history, schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: now,
    })
    await writeCounters(ctx, actor.site._id, c)
    // The new lifeRev lets the UI undo this at once (restore after remove, remove after restore). `state` is what it came
    // back as, by the one status rule of the list badge on the site's day: 'ended' is live with its time over (a removal
    // takes the plan away, so it never comes back planned).
    const status = statusOfRow(brick, { ...entry, state: online ? 'live' : 'draft' }, undefined, todayIn(schema.timeZone), schema.week)
    return { entry: entry._id, contentRev: c.contentRev, lifeRev: entry.lifeRev + 1, state: status.now }
  })
}

export const purgeArgs = { site: v.string(), opId: v.string(), entry: v.string(), lifeRev: v.number() }

export async function purgeHandler(ctx: MutationCtx, args: ObjectType<typeof purgeArgs>): Promise<Json> {
  const actor = await actorFor(ctx, args.site)
  if (actor.role === 'staff') fail('FORBIDDEN', 'errors.purgeOwnersOnly')
  checkRev(args.lifeRev)
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    if (!entry.deletedAt || entry.lifeRev !== args.lifeRev) fail('CHANGED_SINCE', 'errors.entryChangedMeanwhile', undefined, lifeStateOf(entry))
    const schema = actor.site.schema as Schema
    const c = countersOf(actor.site)
    await purgeEntry(ctx, c, entry)
    await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'purge',
      ...recorded(msg('history.purged', { title: labelOf(schema, entry.brick, entry.data as Data) }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
    })
    await writeCounters(ctx, actor.site._id, c)
    const result: Json = { entry: entry._id }
    return result
  })
}

/**
 * The new order value of `entry` one place up or down: halfway to the live neighbour after the next one, or one past
 * the last. `null`: it is first or last already. `undefined`: no value fits (a live entry shares its order, or the gap
 * between the neighbours is used up); `renumber` makes room.
 */
async function movedOrder(ctx: QueryCtx, entry: Doc<'entries'>, direction: 'up' | 'down'): Promise<number | null | undefined> {
  const tied = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', entry.site).eq('brick', entry.brick).eq('order', entry.order)).collect()
  if (tied.some((row) => row._id !== entry._id && row.deletedAt === undefined)) return undefined
  const rows = ctx.db.query('entries')
    .withIndex('by_site_brick_order', (q) => (direction === 'up' ? q.eq('site', entry.site).eq('brick', entry.brick).lt('order', entry.order) : q.eq('site', entry.site).eq('brick', entry.brick).gt('order', entry.order)))
    .order(direction === 'up' ? 'desc' : 'asc')
  // Removed entries keep their order values (a restore puts them first again); they are passed over.
  const live: number[] = []
  for await (const row of rows) {
    if (row.deletedAt !== undefined) continue
    live.push(row.order)
    if (live.length === 2) break
  }
  const [near, far] = live
  if (near === undefined) return null
  const order = far === undefined ? near + (direction === 'up' ? -1 : 1) : (near + far) / 2
  return order === near || order === far ? undefined : order
}

/** Gives the rows of a manual brick the orders 1..n in their current order (sortEntries, removed ones included); only `order` changes. */
export async function renumber(ctx: MutationCtx, brick: CollectionBrick, site: Id<'sites'>, key: string) {
  const rows = await rowsOf(ctx, site, key)
  const byId = new Map(rows.map((row) => [row._id as string, row]))
  const sorted = sortEntries(brick, rows.map((row): StoredEntry => ({ id: row._id, order: row.order, data: row.data })))
  for (const [index, stored] of sorted.entries()) {
    const row = byId.get(stored.id)!
    if (row.order !== index + 1) await ctx.db.patch(row._id, { order: index + 1 })
  }
}

export const moveArgs = { site: v.string(), opId: v.string(), entry: v.string(), direction: v.union(v.literal('up'), v.literal('down')) }

export async function moveHandler(ctx: MutationCtx, args: ObjectType<typeof moveArgs>): Promise<Json> {
  const actor = await actorFor(ctx, args.site)
  return idempotent(ctx, actor, args, async () => {
    let entry = await entryOf(ctx, actor, args.entry)
    const schema = actor.site.schema as Schema
    const brick = structuralBrick(schema, entry.brick)
    if (brick.order !== 'manual') fail('INVALID', 'errors.collectionAutoSorted', undefined, { brick: entry.brick })
    // A navigation tree moves a page with its subpages and headings (navigation.move); one order step would not.
    if (brick.tree) fail('INVALID', 'errors.moveInNavigationTree')
    // No task covers reordering (SPEC 2.7), so staff may not reorder.
    if (actor.role === 'staff') fail('FORBIDDEN', 'errors.notYourTask')
    if (entry.deletedAt) fail('CHANGED_SINCE', 'errors.thisEntryDeletedSince', undefined, current(entry))

    const c = countersOf(actor.site)
    let order = await movedOrder(ctx, entry, args.direction)
    if (order === undefined) {
      // Rare: equal orders from older data, or about 50 moves into the same gap.
      await renumber(ctx, brick, actor.site._id, entry.brick)
      entry = (await ctx.db.get(entry._id))!
      order = await movedOrder(ctx, entry, args.direction)
    }
    // Already first or last: nothing to do.
    if (order === null || order === undefined) {
      const result: Json = { order: entry.order, contentRev: c.contentRev }
      return result
    }
    await ctx.db.patch(entry._id, { order, rev: entry.rev + 1 })
    c.contentRev += 1
    await ctx.db.insert('changes', {
      site: actor.site._id, entry: entry._id, brick: entry.brick, ...byOf(actor), opId: args.opId, kind: 'reorder',
      ...recorded(msg('history.reordered', { label: brick.label }), schema), entryRev: entry.rev + 1, contentRev: c.contentRev, at: Date.now(),
    })
    await writeCounters(ctx, actor.site._id, c)
    const result: Json = { order, contentRev: c.contentRev }
    return result
  })
}
