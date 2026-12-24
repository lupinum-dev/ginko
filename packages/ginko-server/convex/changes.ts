// The change log of a site, newest first (SPEC 3). Any admin or member of the site may read it (SPEC 2.7).
import type { Json } from '@lupinum/ginko'
import type { Schema } from '@lupinum/ginko/internal'
import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { query, type QueryCtx } from './_generated/server'
import { labeler } from './lib/names'
import { actorFor, createdBy, fail, type Actor } from './lib/access'
import { diffFields } from './lib/diff'
import { undoBlockOf, type UndoBlock } from './lib/history'

const PAGE_SIZE = 50
/**
 * A change row stores the `before` and `after` of its fields and the prints, up to 2 x 480 KiB (SITE_BUDGET.entryBytes).
 * A page of 50 such rows would pass Convex's 16 MiB read limit, so a page also ends once it has read this much
 * and hands out the cursor for the rest.
 */
const PAGE_BYTES = 2 * 1024 * 1024

type ReadEntry = (id: Id<'entries'>) => Promise<Doc<'entries'> | null>

/**
 * The rows without before/after/prints (those are for undo and the release, not for the list: the
 * history page shows the message), with who did it and who approved it as data (`Who`, lib/names.ts) and,
 * for a change through the agent door, the label of that person's key (SPEC 16). `inTrash`: a removal whose entry is
 * still in the trash (not restored, not deleted for good), so the Studio links there only while it is. `own` marks a
 * save of an entry the reader created: staff undo and revert it with their create task (lib/access.ts `authorize`),
 * as entries.get says.
 */
/** Reads each entry once per query run, however many rows name it. */
function entryReader(ctx: QueryCtx): ReadEntry {
  const read = new Map<Id<'entries'>, Promise<Doc<'entries'> | null>>()
  return (id) => {
    if (!read.has(id)) read.set(id, ctx.db.get(id))
    return read.get(id)!
  }
}

async function summaries(ctx: QueryCtx, actor: Actor, rows: Doc<'changes'>[], readEntry = entryReader(ctx)) {
  const names = await labeler(ctx, actor)
  // Each entry is read once; the entries of a site fit in its storage budget, so this stays well under the read
  // limit, and the list follows later saves, restores and removals live. A caller that read entries already passes
  // its reader, so they are not read again.
  const { blocks, own } = await saveFacts(ctx, actor, rows, readEntry)
  const out = []
  for (const { before: _before, after: _after, printsBefore: _printsBefore, printsAfter: _printsAfter, ...change } of rows) {
    const inTrash = change.kind === 'remove' && !!change.entry && !!(await readEntry(change.entry))?.deletedAt
    out.push({
      ...change, who: await names.who(change.actor), agent: await names.key(change.agentKey), undoBlocked: blocks.get(change._id) ?? null, inTrash,
      // An applied proposal: the owner or admin who approved it ("Freigabe: …").
      approver: change.approvedBy ? await names.who(change.approvedBy) : null,
      // A dated change the system wrote on its day: the person who planned it ("Geplant von …", D126).
      planner: change.plannedBy ? await names.who(change.plannedBy) : null,
      ...(own.has(change._id) ? { own: true as const } : {}),
    })
  }
  return out
}

/**
 * For each save on the page: why it can no longer be undone (undoBlockOf, the rule the undo mutation uses), and
 * whether the reader created its entry (`createdBy`).
 */
async function saveFacts(ctx: QueryCtx, actor: Actor, rows: Doc<'changes'>[], readEntry: ReadEntry): Promise<{ blocks: Map<Id<'changes'>, UndoBlock>; own: Set<Id<'changes'>> }> {
  const blocks = new Map<Id<'changes'>, UndoBlock>()
  const own = new Set<Id<'changes'>>()
  if (!rows.some((row) => row.kind === 'save' && row.entry)) return { blocks, own }
  const migrated = await ctx.db.query('migrationsApplied').withIndex('by_site_id', (q) => q.eq('site', actor.site._id)).collect()
  for (const change of rows) {
    if (change.kind !== 'save' || !change.entry) continue
    const entry = await readEntry(change.entry)
    const block = undoBlockOf(change, entry, migrated)
    if (block) blocks.set(change._id, block)
    if (createdBy(actor, entry)) own.add(change._id)
  }
  return { blocks, own }
}

/**
 * A paginated query (`useConvexPaginatedQuery` in the Studio): a page holds at most 50 rows. `entry`, `brick` and
 * `by` narrow the list on the server, so a page is rows of the filter and the cursor walks on in it; without them
 * it is the whole site. `by: 'me'` is what the signed-in person did (also
 * through their own agent key), `by: 'ai'` everything done through the agent door.
 */
export const list = query({
  args: {
    site: v.string(), paginationOpts: paginationOptsValidator, entry: v.optional(v.string()), brick: v.optional(v.string()),
    by: v.optional(v.union(v.literal('me'), v.literal('ai'))),
  },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const siteId = actor.site._id
    const entry = args.entry === undefined ? undefined : ctx.db.normalizeId('entries', args.entry)
    if (args.entry !== undefined && !entry) fail('NOT_FOUND', 'errors.entryNotFound')
    const brick = args.brick
    const by = args.by
    const me = actor.user.id
    // The index narrows by entry, else by who, else by brick; what it does not cover is a filter on the same walk.
    const rows = entry
      ? ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry)).order('desc')
        .filter((q) => q.and(
          q.eq(q.field('site'), siteId),
          brick === undefined ? true : q.eq(q.field('brick'), brick),
          by === undefined ? true : by === 'me' ? q.eq(q.field('actor'), me) : q.eq(q.field('via'), 'agent'),
        ))
      : by !== undefined
        ? (by === 'me'
          ? ctx.db.query('changes').withIndex('by_site_actor_at', (q) => q.eq('site', siteId).eq('actor', me))
          : ctx.db.query('changes').withIndex('by_site_via_at', (q) => q.eq('site', siteId).eq('via', 'agent')))
          .order('desc').filter((q) => (brick === undefined ? true : q.eq(q.field('brick'), brick)))
        : brick !== undefined
          ? ctx.db.query('changes').withIndex('by_site_brick_at', (q) => q.eq('site', siteId).eq('brick', brick)).order('desc')
          : ctx.db.query('changes').withIndex('by_site_at', (q) => q.eq('site', siteId)).order('desc')
    const opts = args.paginationOpts
    let result
    try {
      result = await rows.paginate({ ...opts, numItems: Math.min(opts.numItems, PAGE_SIZE), maximumBytesRead: PAGE_BYTES })
    } catch (error) {
      // The cursor comes from the client; the database refuses one it did not hand out.
      if (opts.cursor === null) throw error
      fail('INVALID', 'errors.pageMarkerInvalid')
    }
    return { ...result, page: await summaries(ctx, actor, result.page) }
  },
})

/** At most this many rows of "Seit gestern"; the link to Changes shows the rest. */
const RECENT_MAX = 20
const DAY = 24 * 60 * 60 * 1000

/** An entry's life after a row, read backwards from the entry as it is now: its `state` field and whether it is removed. */
type Life = { draft: boolean; removed: boolean }

/**
 * Whether a row changed what the website shows (Today's "Seit gestern"), and the entry's life before it. A row does not
 * store this, and `contentRev` is no sign of it (a dated change of a later day raises it: pages read ahead), so it
 * follows from the row's kind and message and from the entry's life after it: a publish; an unpublish of an online
 * entry; a removal or restore of an online entry; a save, undo, creation, new order or navigation write (`place`) of an
 * online entry; a dated change that started, ended or was ended early, or that was saved for a time that holds at once
 * ("heute aus"). A schema release is a developer's deploy, not content: it is left out (D161).
 */
function shownBy(row: Doc<'changes'>, after: Life): { shown: boolean; before: Life } {
  const key = row.msg?.key
  const online = !after.draft && !after.removed
  switch (row.kind) {
    case 'publish': return { shown: true, before: { draft: true, removed: false } }
    case 'unpublish': return { shown: key === 'history.unpublished', before: { draft: key !== 'history.unpublished', removed: false } }
    // A removal written since review R6 says whether the entry was online; an older one is read from the entry.
    case 'remove': {
      const online = row.msg?.params?.online
      const draft = typeof online === 'boolean' ? !online : after.draft
      return { shown: !draft, before: { draft, removed: false } }
    }
    // A restore that found the entry invalid or with a broken link made it a draft; it was online before its removal.
    case 'restore': return { shown: key === 'history.restored' && online, before: { draft: key === 'history.restored' ? after.draft : false, removed: true } }
    case 'save': case 'undo': case 'confirm': case 'place': case 'reorder': case 'create': return { shown: online, before: after }
    case 'datedStarted': case 'datedEnded': return { shown: true, before: after }
    case 'datedCancelled': return { shown: key === 'history.datedEndedNow' || key === 'history.datedEndedYearlyNow', before: after }
    case 'dated': {
      const { day, until } = (row.msg?.params ?? {}) as { day?: unknown; until?: unknown }
      return { shown: typeof day === 'number' && typeof until === 'number' && day <= row.at && row.at < until + DAY, before: after }
    }
    default: return { shown: false, before: after }
  }
}

/**
 * Today's "Seit gestern": the rows since `since` (ms) that changed the website, newest first, at most `limit`, in the
 * form of `list`. Every member reads them, as `list`. `notMine` leaves out the reader's own presses: a row is theirs when
 * the last press of a person on it was theirs (their yes, or their change without a yes and not through their agent key).
 * So a request of theirs that someone else approved stays in, and their yes to another person's change goes.
 * Rows are filtered before the limit; one read ends at the byte budget of a page of `list`, so a very busy day may show
 * fewer: `more` says the read ended before `since` with fewer than `limit` rows kept (review R3), and Today points to
 * Changes then.
 *
 * What one run reads, against Convex's 16 MiB read limit (SITE_BUDGET in core budget.ts):
 * - the change rows: PAGE_BYTES (2 MiB), plus the row that crosses it (at most 1 MiB, the document limit): 3 MiB;
 * - each entry the rows name, once (one reader for the walk and the summaries): live entries and drafts at most
 *   `siteBytes` (4 MiB) together, removed ones in the trash at most `trashBytes` (4 MiB); an entry deleted for good
 *   reads as null;
 * - the summaries' other reads (names of members and keys, the applied migrations): far below 1 MiB.
 * Together at most 3 + 4 + 4 + 1 = 12 MiB, whatever the number of rows or entries, so no count limit is needed.
 * Raising `siteBytes` or `trashBytes` needs this sum checked again.
 */
export const recent = query({
  args: { site: v.string(), since: v.number(), limit: v.number(), notMine: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const me = actor.user.id
    // As listHandler: a limit that is no finite number (NaN passes Math.min) takes the cap (review R7).
    const limit = Number.isFinite(args.limit) ? Math.max(1, Math.min(Math.floor(args.limit), RECENT_MAX)) : RECENT_MAX
    const { page, isDone } = await ctx.db.query('changes').withIndex('by_site_at', (q) => q.eq('site', actor.site._id).gte('at', args.since)).order('desc')
      .paginate({ cursor: null, numItems: 500, maximumBytesRead: PAGE_BYTES })
    const readEntry = entryReader(ctx)
    const lives = new Map<Id<'entries'>, Life>()
    const kept: Doc<'changes'>[] = []
    for (const row of page) {
      let shown = false
      if (row.entry) {
        let after = lives.get(row.entry)
        if (!after) {
          const entry = await readEntry(row.entry)
          // An entry deleted for good reads as removed: none of its rows shows.
          after = entry ? { draft: entry.state === 'draft', removed: entry.deletedAt !== undefined } : { draft: true, removed: true }
        }
        const step = shownBy(row, after)
        lives.set(row.entry, step.before)
        shown = step.shown
      }
      // The last press of a person on the row (review R5): the yes when there is one, else the change, unless the
      // person's agent key made it (`via: 'agent'`): that is not a press of theirs.
      const mine = row.approvedBy ? row.approvedBy === me : row.actor === me && row.via !== 'agent'
      if (!shown || (args.notMine && mine)) continue
      kept.push(row)
      if (kept.length === limit) break
    }
    return { rows: await summaries(ctx, actor, kept, readEntry), more: !isDone && kept.length < limit }
  },
})

/** One change as in `list`, plus its field-level `diff` (SPEC 4.2 "Verlauf"). A change of another site does not exist. */
export const get = query({
  args: { site: v.string(), change: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const id = ctx.db.normalizeId('changes', args.change)
    const change = id ? await ctx.db.get(id) : null
    if (!change || change.site !== actor.site._id) fail('NOT_FOUND', 'errors.changeNotFound')
    const schema = actor.site.schema as Schema
    const brick = Object.hasOwn(schema.bricks, change.brick) ? schema.bricks[change.brick] : undefined
    // before/after hold exactly the changed roots; a change without fields (publish, remove) has no field diff.
    const diff = diffFields(brick?.fields, (change.before ?? {}) as Record<string, Json>, (change.after ?? {}) as Record<string, Json>, schema.locales[0]!, schema.week)
    const [summary] = await summaries(ctx, actor, [change])
    return { ...summary!, diff }
  },
})
