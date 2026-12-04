// What the Studio reads about entries: lists, one entry for its editor, titles, Today's rows, uses, the trash and the
// stopped plans.
import type { Brick, Field, Label } from '@lupinum/ginko'
import { labelOf as labelIn, listHaystack, listSort, searchable, sortEntries, SITE_BUDGET, todayIn, shownUntil, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import { paginationOptsValidator } from 'convex/server'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { actorFor, createdBy, entryByBundleId, entryOf, fail, removeWith, type Actor } from '../access'
import { fieldLabelAt, refIdsIn, type Data } from '../content'
import { historyText } from '../history'
import { labeler } from '../names'
import { DEFAULT_LOCALE } from '../i18n'
import { pendingBySite, pendingOf } from '../pending'
import { DELETED_KEPT, overflowingTrash } from '../lifecycle'
import { directWriteRefused } from '../policy'
import { publicness } from '../publicness'
import { stoppedChangeLines, stoppedLines } from '../stopped'
import { taskFor } from '../agentTools'
import { datedByBrick, datedOf, heldToday } from '../dated'
import { editorEntry, editorEntryWithTranslation, entryLabel as labelOf, listGroup, listRow, rowRequest, slimEntry, statusOfRow, titleOf, type Viewer } from '../list'
import { stateOf, structuralBrick } from './checks'

export const usedByArgs = { site: v.string(), entry: v.string() }

export async function usedByHandler(ctx: QueryCtx, args: ObjectType<typeof usedByArgs>) {
  const actor = await actorFor(ctx, args.site)
  return usesOfEntry(ctx, actor, await entryOf(ctx, actor, args.entry))
}

/** `usedBy` for an entry of the actor's site already loaded; the agent door's remove names the same uses. */
export async function usesOfEntry(ctx: QueryCtx, actor: Actor, target: Doc<'entries'>) {
  const schema = actor.site.schema as Schema
  const out: { entry: string; brick: string; title: string; paths: string[]; fieldLabels: (Label | null)[]; locale: null; missingAlt: false; deleted: false; state: 'draft' | 'live' }[] = []
  for (const [key, brick] of Object.entries(schema.bricks)) {
    if (brick.retired) continue
    const fields = Object.fromEntries(Object.entries(brick.fields).filter(([, field]) => !field.retired && pointsAt(field, target.brick)))
    if (!Object.keys(fields).length) continue
    const rows = await liveRowsQuery(ctx, actor.site._id, key).collect()
    for (const row of rows) {
      if (row._id === target._id) continue
      const paths = refIdsIn(fields, row.data as Data).filter((ref) => ref.to === target.brick && ref.id === target._id).map((ref) => ref.path)
      if (!paths.length) continue
      out.push({
        entry: row._id, brick: key, title: labelOf(schema, key, row.data as Data), paths, fieldLabels: paths.map((path) => fieldLabelAt(schema, key, path)),
        locale: null, missingAlt: false, deleted: false, state: stateOf(row),
      })
    }
  }
  return out
}

/** A `ref` field to `brick`, or a list or rows field with such a column. */
const pointsAt = (field: Field, brick: string): boolean =>
  (field.type === 'ref' && field.to === brick) || ((field.type === 'list' || field.type === 'rows') && Object.values(field.of).some((inner) => !inner.retired && pointsAt(inner, brick)))

export const removedArgs = { site: v.string(), brick: v.string() }

export async function removedHandler(ctx: QueryCtx, args: ObjectType<typeof removedArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  const brick = Object.hasOwn(schema.bricks, args.brick) ? schema.bricks[args.brick] : undefined
  // Absent deletedAt sorts before numbers, so the lower bound keeps live entries out.
  const rows = await ctx.db.query('entries')
    .withIndex('by_site_brick_deleted', (q) => q.eq('site', actor.site._id).eq('brick', args.brick).gt('deletedAt', 0))
    .order('desc')
    .take(100)
  return rows.map((e) => ({ _id: e._id, title: brick ? titleOf(schema, brick, e.data as Data, undefined) : null, lifeRev: e.lifeRev, deletedAt: e.deletedAt! }))
}

// ---- What the Studio's pages read (VOL-1): each page subscribes only to the entries it shows. ----
// Any member may read, as with every Studio read (SPEC 2.7). Each reads only the live rows (by_site_brick_deleted), never
// the brick's trash: one brick's live rows are bounded by SITE_BUDGET (bytes and entries), which keeps a whole-brick
// read inside Convex's per-query limits.

/** A brick of the schema that is not retired. */
function liveBrick(schema: Schema, key: string) {
  const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key] : undefined
  if (!brick || brick.retired) fail('INVALID', 'errors.brickNoLongerEditable')
  return brick
}

/** The rows of a brick that are not removed. Index order, not the site's order: sort them when the order matters. */
function liveRowsQuery(ctx: QueryCtx, site: Id<'sites'>, key: string) {
  return ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site).eq('brick', key).eq('deletedAt', undefined))
}

/** The live rows of a brick, in the site's order for a collection (core sortEntries, as on the website). */
async function liveRowsOf(ctx: QueryCtx, site: Id<'sites'>, key: string, brick: Brick): Promise<Doc<'entries'>[]> {
  const rows = await liveRowsQuery(ctx, site, key).collect()
  if (brick.kind !== 'collection') return rows
  const byId = new Map(rows.map((row) => [row._id as string, row]))
  return sortEntries(brick, rows.map((row): StoredEntry => ({ id: row._id, order: row.order, data: row.data }))).map((stored) => byId.get(stored.id)!)
}

/** The requests of a brick that wait (the open ones), oldest first. One index range. */
async function brickRequests(ctx: QueryCtx, site: Id<'sites'>, brick: string): Promise<Doc<'proposals'>[]> {
  return await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', site).eq('status', 'open').eq('brick', brick)).collect()
}

/** `brickRequests` by entry; an add request has no entry yet and stays out (R2). */
async function waitingRequests(ctx: QueryCtx, site: Id<'sites'>, brick: string): Promise<Map<string, Doc<'proposals'>[]>> {
  const out = new Map<string, Doc<'proposals'>[]>()
  for (const p of await brickRequests(ctx, site, brick)) if (p.entry) out.set(p.entry, [...out.get(p.entry) ?? [], p])
  return out
}

/** Who reads: owners and admins decide requests. */
const viewerOf = (actor: { user: { id: string }; role: string }): Viewer => ({ user: actor.user.id, approver: actor.role !== 'staff' })

/** The waiting requests of one entry as this reader may see them (F3). */
async function entryRequests(ctx: QueryCtx, row: Doc<'entries'>, viewer: Viewer) {
  return (await brickRequests(ctx, row.site, row.brick)).filter((p) => p.entry === row._id).map((p) => rowRequest(p, viewer))
}

/** Rows a list shows at first and adds per "Show more". */
export const LIST_PAGE = 50

/** Longest search text the list takes; more is cut. */
const SEARCH_MAX = 200

export const listArgs = {
    site: v.string(),
    brick: v.string(),
    search: v.optional(v.string()),
    sort: v.optional(v.object({ field: v.string(), dir: v.union(v.literal('asc'), v.literal('desc')) })),
    limit: v.optional(v.number()),
    /** The person's language, for labels inside a title (a planned week's "Woche ab"); default: the site's main language. */
    language: v.optional(v.string()),
  }

export async function listHandler(ctx: QueryCtx, args: ObjectType<typeof listArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  const brick = structuralBrick(schema, args.brick)
  const limit = args.limit !== undefined && Number.isFinite(args.limit) ? Math.min(Math.max(Math.floor(args.limit), 1), SITE_BUDGET.entries) : LIST_PAGE
  let rows = await liveRowsOf(ctx, actor.site._id, args.brick, brick)
  const words = searchable((args.search ?? '').trim().slice(0, SEARCH_MAX)).split(/\s+/).filter(Boolean)
  if (words.length) {
    rows = rows.filter((row) => {
      const hay = listHaystack(brick, row.data as Data, schema.locales)
      return words.every((word) => hay.includes(word))
    })
  }
  if (args.sort) rows = listSort(rows, brick, args.sort, schema.locales[0]!)
  const held = await pendingBySite(ctx, actor.site._id)
  const dated = await datedByBrick(ctx, actor.site._id, args.brick)
  const requests = await waitingRequests(ctx, actor.site._id, args.brick)
  const viewer = viewerOf(actor)
  // The groups of R8 on the site's day; the search and sort order stay inside each group. A query is not re-run at
  // midnight, so a group can lag the day until the next write (the badges use the Studio's own day, D113).
  const today = todayIn(schema.timeZone)
  const shown = rows.map((row, index) => {
    const waits = { held: held.get(row._id), dated: dated.get(row._id), requests: requests.get(row._id)?.map((p) => rowRequest(p, viewer)) }
    const [group, at] = listGroup(statusOfRow(brick, row, waits.held, today, schema.week, waits.dated, waits.requests))
    return { row, waits, group, at, index }
  }).sort((a, b) => a.group - b.group || a.at - b.at || a.index - b.index)
  return { total: rows.length, rows: shown.slice(0, limit).map(({ row, waits }) => listRow(schema, args.brick, row, args.language, waits)) }
}

/**
 * The changes with an end that hold today, with their values (`holding`, none when nothing holds): Today's lines and row
 * badges, and the website panel's "today only" tasks. `data` stays the normal values; nothing that waits is sent. The
 * one source of the field for entries.ofBricks, entries.get and entries.single.
 */
async function holdingOf(ctx: QueryCtx, actor: Actor, schema: Schema, row: Doc<'entries'>, dated: readonly Doc<'datedChanges'>[], today: string) {
  const holding = await heldToday(ctx, actor, schema, row, dated, today)
  return holding.length ? { holding } : {}
}

export const byBundleIdArgs = { site: v.string(), id: v.string() }

/** The entry a bundle id names (D162), for the website view's mark click: its Convex id, or null when it is gone. */
export async function byBundleIdHandler(ctx: QueryCtx, args: ObjectType<typeof byBundleIdArgs>): Promise<Id<'entries'> | null> {
  const actor = await actorFor(ctx, args.site)
  const row = await entryByBundleId(ctx, actor.site, args.id)
  return row && !row.deletedAt ? row._id : null
}

export const getArgs = { site: v.string(), entry: v.string() }

export async function getHandler(ctx: QueryCtx, args: ObjectType<typeof getArgs>) {
  const actor = await actorFor(ctx, args.site)
  const id = ctx.db.normalizeId('entries', args.entry)
  const row = id ? await ctx.db.get(id) : null
  if (!row || row.site !== actor.site._id) return null
  // `own`: the person created it, so staff may change it with their create task (lib/access.ts `authorize`).
  const requests = await entryRequests(ctx, row, viewerOf(actor))
  // `removeWith`: the create task through which this person may remove it (lib/access.ts `removeWith`).
  const schema = actor.site.schema as Schema
  const remover = removeWith(actor, schema, row)
  const dated = await datedOf(ctx, row._id)
  return {
    ...editorEntryWithTranslation(schema, row, await pendingOf(ctx, row._id), actor.user.id, dated, requests),
    ...await holdingOf(ctx, actor, schema, row, dated, todayIn(schema.timeZone)),
    ...(createdBy(actor, row) ? { own: true } : {}), ...(remover ? { removeWith: remover } : {}),
  }
}

export const singleArgs = { site: v.string(), brick: v.string() }

export async function singleHandler(ctx: QueryCtx, args: ObjectType<typeof singleArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  if (liveBrick(schema, args.brick).kind !== 'single') return null
  const row = await liveRowsQuery(ctx, actor.site._id, args.brick).first()
  if (!row) return null
  const dated = await datedOf(ctx, row._id)
  return {
    ...editorEntryWithTranslation(schema, row, await pendingOf(ctx, row._id), actor.user.id, dated, await entryRequests(ctx, row, viewerOf(actor))),
    ...await holdingOf(ctx, actor, schema, row, dated, todayIn(schema.timeZone)),
  }
}

export const titlesArgs = { site: v.string(), brick: v.string(), language: v.optional(v.string()) }

export async function titlesHandler(ctx: QueryCtx, args: ObjectType<typeof titlesArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  const brick = Object.hasOwn(schema.bricks, args.brick) ? schema.bricks[args.brick] : undefined
  if (!brick) fail('INVALID', 'errors.brickNoLongerEditable')
  return (await liveRowsOf(ctx, actor.site._id, args.brick, brick)).map((row) => {
    const until = shownUntil(brick, row.data as Data, schema.week)
    return {
      _id: row._id,
      title: titleOf(schema, brick, row.data as Data, args.language),
      ...(row.state === undefined ? {} : { state: row.state }),
      ...(until === undefined ? {} : { until }),
    }
  })
}

export const ofBricksArgs = { site: v.string(), bricks: v.array(v.string()), slim: v.optional(v.boolean()) }

export async function ofBricksHandler(ctx: QueryCtx, args: ObjectType<typeof ofBricksArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  const out = []
  const held = await pendingBySite(ctx, actor.site._id)
  const today = todayIn(schema.timeZone)
  for (const key of new Set(args.bricks)) {
    const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key]! : undefined
    if (!brick) continue
    const dated = await datedByBrick(ctx, actor.site._id, key)
    const requests = await waitingRequests(ctx, actor.site._id, key)
    for (const row of await liveRowsOf(ctx, actor.site._id, key, brick)) {
      const pending = held.get(row._id)
      const base = args.slim && brick.kind === 'collection' ? slimEntry(brick, row, pending, actor.user.id, dated.get(row._id)) : editorEntry(row, pending, actor.user.id, dated.get(row._id))
      const entry = { ...base, ...await holdingOf(ctx, actor, schema, row, dated.get(row._id) ?? [], today) }
      // A draft says since when it exists and whether the person made it: Heute lists a person's own drafts (staff see no others).
      // Its waiting requests too, and those of unpublished changes: a draft or a change whose publish waits for this
      // person's yes leads to the request (F2), and Today leaves it out of the drafts line (slice 5, F1).
      const asks = row.state === 'draft' || pending ? requests.get(row._id)?.map((p) => rowRequest(p, viewerOf(actor))) : undefined
      const asked = asks?.length ? { requests: asks } : {}
      out.push(row.state === 'draft' ? { ...entry, since: row._creationTime, ...(createdBy(actor, row) ? { own: true } : {}), ...asked } : { ...entry, ...asked })
    }
  }
  return out
}

const TRASH_PAGE = 50

/** Bytes of removed entries one trash page reads at most (as changes.list): fewer rows when they are large. */
const TRASH_PAGE_BYTES = 2 * 1024 * 1024

/** The collections whose removed entries the trash shows (not retired ones); `only` narrows them to one. */
const trashBricks = (schema: Schema, only?: string) =>
  Object.entries(schema.bricks).filter(([key, def]) => def.kind === 'collection' && !def.retired && (only === undefined || only === key)).map(([key]) => key)

export const stoppedPlansArgs = { site: v.string() }

export async function stoppedPlansHandler(ctx: QueryCtx, args: ObjectType<typeof stoppedPlansArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  // Absent `stopped` sorts before numbers, so the lower bound keeps every other entry out. A staff member reads only
  // their own (`by_site_stopped_by`), so newer plans of others never hide them; removed rows are left out before the
  // 50 are taken.
  const query = actor.role === 'staff'
    ? ctx.db.query('entries').withIndex('by_site_stopped_by', (q) => q.eq('site', actor.site._id).eq('stopped.by', actor.user.id).gt('stopped.at', 0))
    : ctx.db.query('entries').withIndex('by_site_stopped', (q) => q.eq('site', actor.site._id).gt('stopped.at', 0))
  const rows = await query.filter((q) => q.eq(q.field('deletedAt'), undefined)).order('desc').take(50)
  // Who planned it (Today's third line), as the reader may see the person.
  const names = await labeler(ctx, actor)
  const plans = []
  for (const row of rows) {
    const stopped = row.stopped
    if (!stopped) continue
    const { title, cause } = stoppedLines(schema, { brick: row.brick, stopped, title: labelOf(schema, row.brick, row.data as Data) })
    plans.push({ entry: row._id, brick: row.brick, at: stopped.at, mine: stopped.by === actor.user.id, by: stopped.by ? await names.who(stopped.by) : null, title, titleText: historyText(title, DEFAULT_LOCALE, schema), cause, causeText: historyText(cause, DEFAULT_LOCALE, schema) })
  }
  const dated = await (actor.role === 'staff'
    ? ctx.db.query('datedChanges').withIndex('by_site_by_stopped', (q) => q.eq('site', actor.site._id).eq('by', actor.user.id).gt('stopped.at', 0))
    : ctx.db.query('datedChanges').withIndex('by_site_stopped', (q) => q.eq('site', actor.site._id).gt('stopped.at', 0))).order('desc').take(50)
  const changes = []
  for (const row of dated) {
    const entry = await ctx.db.get(row.entry)
    if (!entry || !row.stopped) continue
    const { title, cause } = stoppedChangeLines(schema, { brick: row.brick, title: labelOf(schema, row.brick, entry.data as Data), day: row.stopped.at, fields: Object.keys(row.fields), reason: row.stopped.reason })
    changes.push({ entry: entry._id, brick: row.brick, at: row.stopped.at, mine: row.by === actor.user.id, by: row.by ? await names.who(row.by) : null, change: { id: row._id, from: row.from }, title, titleText: historyText(title, DEFAULT_LOCALE, schema), cause, causeText: historyText(cause, DEFAULT_LOCALE, schema) })
  }
  return [...plans, ...changes].sort((a, b) => b.at - a.at).slice(0, 50)
}

export const trashArgs = { site: v.string(), brick: v.optional(v.string()), paginationOpts: paginationOptsValidator }

export async function trashHandler(ctx: QueryCtx, args: ObjectType<typeof trashArgs>) {
  const actor = await actorFor(ctx, args.site)
  const schema = actor.site.schema as Schema
  if (args.brick !== undefined && !(Object.hasOwn(schema.bricks, args.brick) && schema.bricks[args.brick]!.kind === 'collection')) fail('INVALID', 'errors.brickNotFound')
  const site = actor.site._id
  const brick = args.brick
  const keys = trashBricks(schema, brick)
  // Absent deletedAt sorts before numbers, so the lower bound keeps live entries out.
  const rows = (brick === undefined
    ? ctx.db.query('entries').withIndex('by_site_deleted', (q) => q.eq('site', site).gt('deletedAt', 0))
    : ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site).eq('brick', brick).gt('deletedAt', 0)))
    .filter((q) => (keys.length ? q.or(...keys.map((key) => q.eq(q.field('brick'), key))) : false))
    .order('desc')
  const opts = args.paginationOpts
  let result
  try {
    result = await rows.paginate({ ...opts, numItems: Math.min(opts.numItems, TRASH_PAGE), maximumBytesRead: TRASH_PAGE_BYTES })
  } catch (error) {
    // The cursor comes from the client; the database refuses one it did not hand out.
    if (opts.cursor === null) throw error
    fail('INVALID', 'errors.pageMarkerInvalid')
  }

  const page = await Promise.all(result.page.map(async (row) => {
    // Every write refuses a removed entry, so its newest change is the removal (none after an import). Older changes
    // can hold the full before and after of a 480 KiB entry: reading them made the page pass Convex's read limit.
    const newest = await ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', row._id)).order('desc').first()
    const removal = newest?.kind === 'remove' ? newest : undefined
    const member = removal && removal.actor !== 'system'
      ? await ctx.db.query('memberships').withIndex('by_user_site', (q) => q.eq('user', removal.actor).eq('site', actor.site._id)).unique()
      : null
    const task = actor.role === 'staff' ? taskFor(actor, row.brick, 'remove') : undefined
    return {
      entry: row._id, brick: row.brick, brickLabel: labelIn(schema.bricks[row.brick]!.label, schema.locales[0]!, schema.locales[0]!), label: labelOf(schema, row.brick, row.data as Data),
      lifeRev: row.lifeRev, deletedAt: row.deletedAt!, purgeAt: row.deletedAt! + DELETED_KEPT, wasDraft: row.state === 'draft',
      deletedBy: removal ? { actor: removal.actor, ...(member?.email ? { email: member.email } : {}), ...(removal.via ? { via: removal.via } : {}) } : null,
      mayRestore: actor.role !== 'staff' || (task !== undefined && !directWriteRefused(actor, row.brick, task)),
      mayPurge: actor.role !== 'staff',
      ...(task === undefined ? {} : { task }),
    }
  }))
  return { ...result, page }
}

export const trashOverflowArgs = { site: v.string(), entry: v.string() }

export async function trashOverflowHandler(ctx: QueryCtx, args: ObjectType<typeof trashOverflowArgs>) {
  const actor = await actorFor(ctx, args.site)
  const entry = await entryOf(ctx, actor, args.entry)
  if (entry.deletedAt) return []
  const schema = actor.site.schema as Schema
  const rows = await overflowingTrash(ctx, actor.site._id, (actor.site.trashBytes ?? 0) + entry.bytes)
  return rows.map((row) => ({ entry: row._id, brick: row.brick, title: labelOf(schema, row.brick, row.data as Data) }))
}

export const whyNotPublicArgs = { site: v.string(), entry: v.string(), locale: v.optional(v.string()) }

export async function whyNotPublicHandler(ctx: QueryCtx, args: ObjectType<typeof whyNotPublicArgs>) {
  const actor = await actorFor(ctx, args.site)
  const entry = await entryOf(ctx, actor, args.entry)
  const schema = actor.site.schema as Schema
  const locale = schema.locales.find((l) => l === (args.locale ?? schema.locales[0]))
  if (!locale) fail('INVALID', 'errors.languageNotOnSite', { locale: args.locale ?? '' })
  if (!Object.hasOwn(schema.bricks, entry.brick)) fail('NOT_FOUND', 'errors.entryNotFound')
  return { locale, ...publicness(actor.site, entry.brick, entry, locale) }
}
