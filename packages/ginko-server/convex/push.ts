// `ginko pull` and `ginko push` (spec 5.6, D3). The CLI reaches these through routes/push.ts with a key that has the
// `push` scope (or `pull` for reading); the key acts for the person who made it, with the role that person holds now.
// A push writes one entry per mutation: the refusals (changed since the pull, unpublished changes, an open proposal) are
// read and the entry is written in that one transaction, and an entry that is refused or invalid leaves the others of
// the call as they are. Every write goes through the Studio's own paths (create, save, changeSlug, remove, dated save
// and cancel), so validation, history, file refs and prints stay in one place.
import type { CollectionBrick, Fields, Json } from '@lupinum/ginko'
import { isEntryName, remapEntryRefs, sha256, SLUG_PATTERN, slugKeyOf, stableJson, storedName, type Schema } from '@lupinum/ginko/internal'
import { v, type Infer } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from './_generated/server'
import { snapshotOf } from './backup'
import { cancelDatedAs } from './datedChanges'
import { setFocusAs } from './files'
import { byOf, entryByBundleId, fail, memberOf, type Actor } from './lib/access'
import { refIdsIn, type Data } from './lib/content'
import { asChanges, datedOf } from './lib/dated'
import { changeSlugAs } from './lib/entries/names'
import { saveAs } from './lib/entries/save'
import { createAs, removeAs, renumber } from './lib/entries/structure'
import { msg, recorded } from './lib/history'
import { countersOf, writeCounters } from './lib/lifecycle'
import { changeName } from './lib/input'
import { t } from './lib/i18n'
import { pendingOf } from './lib/pending'
import { OPEN_MAX } from './lib/policy'

/** The most entries one `POST /push` takes; each is its own mutation, so the call stays far from an action's limits. */
export const PUSH_MAX = 25

const change = v.object({
  from: v.string(),
  until: v.optional(v.string()),
  yearly: v.optional(v.literal(true)),
  name: v.optional(changeName),
  set: v.record(v.string(), v.any()),
})

/**
 * One entry of a push. `rev` present: an entry the pull saw at that rev; absent: a new entry. Every other key is sent
 * only when the files changed it since the pull: `fields` (root → value in storage form, refs as `<brick>/<name>`,
 * files as upload ids), `after` (manual order: the entry it follows, null for first), `redirectFrom` (the whole list of
 * old paths), `changes` (the whole list of coming dated changes), `confirm` (per language the leaves whose outdated
 * translation a file's removed `$outdated` mark says is still right, by their print paths). `state` is for a new entry
 * only: an existing entry's life state stays with the Studio (the CLI refuses a changed `$draft`/`$publishAt`).
 * `propose`: the values, a new entry (a draft plus the request to publish it), a removal and the confirms become
 * proposals of the key's person, one per entry and language, through the policy's `forceProposal` (as the agent's
 * `propose: true`). A proposal cannot carry a slug, an existing entry's place, old paths or dated changes: such an item
 * is refused whole (the CLI never sends one).
 */
export const pushItem = v.object({
  brick: v.string(),
  name: v.string(),
  rev: v.optional(v.number()),
  fields: v.optional(v.record(v.string(), v.any())),
  state: v.optional(v.object({ draft: v.optional(v.literal(true)), publishAt: v.optional(v.number()) })),
  after: v.optional(v.union(v.string(), v.null())),
  redirectFrom: v.optional(v.array(v.string())),
  changes: v.optional(v.array(change)),
  confirm: v.optional(v.array(v.object({ locale: v.string(), leaves: v.array(v.string()) }))),
  remove: v.optional(v.literal(true)),
  propose: v.optional(v.literal(true)),
})
export type PushItem = Infer<typeof pushItem>

/** Why an entry was not written; the CLI turns each into its sentence. */
export type Refusal = 'changed' | 'pending' | 'proposal' | 'gone' | 'exists' | 'inTrash' | 'repository' | 'unknownBrick'
export type PushResult =
  | { status: 'sent'; id: Id<'entries'>; rev: number }
  | { status: 'proposed'; id: Id<'entries'>; rev: number; proposals: number }
  | { status: 'refused'; reason: Refusal }

/** The refusal of a key made by an operator (`release:bootstrapKey`): it belongs to no person, so it cannot write. */
const NO_PERSON = t('en', 'errors.pushKeyNoPerson')

/**
 * The person a push key acts for: who made the key, with the role they hold now. A push writes live content, which
 * only an owner or an admin may; a key made by an operator (`bootstrap`) has no person and cannot push.
 */
async function keyActor(ctx: QueryCtx, keyId: Id<'pushKeys'>): Promise<Actor | string> {
  const key = await ctx.db.get(keyId)
  const site = key && await ctx.db.get(key.site)
  if (!key || !site) return 'The key is missing or invalid.'
  if (key.createdBy === 'bootstrap') return NO_PERSON
  const actor = await memberOf(ctx, site, { id: key.createdBy })
  if (!actor || actor.role === 'staff') return 'This key was made by someone who is no longer an owner or admin of the site. A push writes content directly, so an owner or admin makes a new key on the Team page.'
  return actor
}

/** The key's person for the upload route: refused before the route reads the file. */
export const pushOwner = internalQuery({
  args: { key: v.id('pushKeys') },
  handler: async (ctx, { key }): Promise<{ site: Id<'sites'>; user: string } | { refused: string }> => {
    const actor = await keyActor(ctx, key)
    return typeof actor === 'string' ? { refused: actor } : { site: actor.site._id, user: actor.user.id }
  },
})

/** Whether an upload of the site is ready to be used in a value (its processing has run). */
export const uploadStatus = internalQuery({
  args: { site: v.id('sites'), upload: v.string() },
  handler: async (ctx, { site, upload }): Promise<{ status: Doc<'uploads'>['status'] | 'missing' }> => {
    const id = ctx.db.normalizeId('uploads', upload)
    const row = id && await ctx.db.get(id)
    return { status: row && row.site === site && row.trashedAt === undefined ? row.status : 'missing' }
  },
})

/**
 * `GET /pull`: the export (backup.ts `snapshotOf`) with each file's original bytes, and per entry what files carry beyond it: its old paths
 * (`redirectFrom`, as `$redirectFrom`), and whether a push would be refused for unpublished changes (`pending`) or an
 * open proposal (`proposal`). One query, so the revs and the refusals are of the same moment.
 */
export const pull = internalQuery({
  args: { site: v.id('sites') },
  handler: async (ctx, { site: siteId }) => {
    const snapshot = await snapshotOf(ctx, siteId)
    const schema = snapshot.schema as unknown as Schema
    const extra = new Map<string, { redirectFrom?: string[]; pending?: true; proposal?: true }>()
    const add = (entry: string, more: { redirectFrom?: string[]; pending?: true; proposal?: true }) => { extra.set(entry, { ...extra.get(entry), ...more }) }
    for (const row of await ctx.db.query('slugs').withIndex('by_site_old', (q) => q.eq('site', siteId).eq('old', true)).collect()) {
      const brick = schema.bricks[row.brick]
      const route = brick?.kind === 'collection' ? brick.route?.[row.locale] : undefined
      if (route) add(row.entry, { redirectFrom: [...(extra.get(row.entry)?.redirectFrom ?? []), route.replace('[slug]', row.slug)].sort() })
    }
    for (const row of await ctx.db.query('pendingChanges').withIndex('by_site', (q) => q.eq('site', siteId)).collect()) add(row.entry, { pending: true })
    for (const row of await ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', siteId).eq('status', 'open')).collect()) {
      if (row.entry) add(row.entry, { proposal: true })
    }
    // A pull writes the file as it was uploaded where the original is still stored (a PDF; an image only until its
    // processing deletes it, uploads.markReady): same quality. A hash goes out as `sha256` only with the bytes it is the
    // hash of, and `uploads.sha256` is the hash of the original: storage, which knows the hash of what it holds, says
    // whether the stored file is that original (an import may hold a processed copy with the hash of an original that
    // was never here, seed.ts). The Studio's copy goes without `sha256` (the CLI notes the hash of what it wrote) and
    // with `originalSha256`, which finds that original in the site's public/ folder.
    const files = []
    for (const file of snapshot.files) {
      const row = await ctx.db.get(file.id)
      const stored = row?.sha256 === undefined ? null : await ctx.db.system.get(row.storageId)
      const url = stored && hexOf(stored.sha256) === row!.sha256 ? await ctx.storage.getUrl(row!.storageId) : null
      const { sha256, ...copy } = file
      files.push(url ? { ...file, url, mime: row!.mime, size: stored!.size, original: true as const } : { ...copy, ...(sha256 === undefined ? {} : { originalSha256: sha256 }) })
    }
    return { ...snapshot, files, entries: snapshot.entries.map((entry) => ({ ...entry, ...extra.get(entry.id) })) }
  },
})

/** A stored file's sha256 as the hex the uploads table and the CLI use (the system table gives base64; hex passes as it is). */
const hexOf = (sha: string) => /^[0-9a-f]{64}$/i.test(sha) ? sha.toLowerCase() : Array.from(atob(sha), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')

/** The op id of one step of one entry (an op id is at most 64 characters): the same push call gives the same ids. */
const op = (...parts: (string | number)[]) => sha256(parts.join(':')).slice(0, 48)

/** The site as it is now: every write in this mutation changes its counters, and the next one must start from them. */
async function fresh(ctx: MutationCtx, actor: Actor): Promise<Actor> {
  return { ...actor, site: (await ctx.db.get(actor.site._id))! }
}

async function openProposalFor(ctx: QueryCtx, entry: Doc<'entries'>): Promise<boolean> {
  const open = await ctx.db.query('proposals').withIndex('by_site_status_brick', (q) => q.eq('site', entry.site).eq('status', 'open').eq('brick', entry.brick)).take(OPEN_MAX)
  return open.some((p) => p.entry === entry._id)
}

/** Refs in files name an entry `<brick>/<name>` (D96); the platform stores its id. An unknown name is refused. */
async function storedRefs(ctx: QueryCtx, actor: Actor, fields: Fields, data: Data): Promise<Data> {
  const map = new Map<string, string>()
  for (const { to, id } of refIdsIn(fields, data)) {
    if (map.has(id)) continue
    const row = await entryByBundleId(ctx, actor.site, id)
    if (!row || row.brick !== to || row.deletedAt) fail('NOT_FOUND', 'errors.noEntryWithId', { id })
    map.set(id, row._id)
  }
  return map.size ? remapEntryRefs(fields, data as Record<string, Json>, map) as Data : data
}

/** The locale and slug an old path names, by the brick's routes (`/en/things/[slug]` → `en`, the slug). */
function slugOfPath(brick: CollectionBrick, path: string): { locale: string; slug: string } | undefined {
  for (const [locale, route] of Object.entries(brick.route ?? {})) {
    if (!route) continue
    const [head, tail = ''] = route.split('[slug]')
    if (head === undefined || !path.startsWith(head) || !path.endsWith(tail)) continue
    const slug = path.slice(head.length, path.length - tail.length)
    if (SLUG_PATTERN.test(slug)) return { locale, slug }
  }
  return undefined
}

/** Makes the entry's old addresses exactly `paths`: a new one becomes an old slug row, a dropped one goes. */
async function setRedirects(ctx: MutationCtx, entry: Doc<'entries'>, brick: CollectionBrick, paths: string[]) {
  const wanted = new Map<string, { locale: string; slug: string }>()
  for (const path of paths) {
    const at = slugOfPath(brick, path)
    if (!at) fail('INVALID', 'errors.addressFormat')
    wanted.set(`${at.locale}:${at.slug}`, at)
  }
  const rows = await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()
  let changed = false
  for (const row of rows) if (row.old && !wanted.delete(`${row.locale}:${row.slug}`)) { await ctx.db.delete(row._id); changed = true }
  for (const row of rows) if (!row.old) wanted.delete(`${row.locale}:${row.slug}`)
  for (const { locale, slug } of wanted.values()) {
    const taken = await ctx.db.query('slugs').withIndex('by_key', (q) => q.eq('site', entry.site).eq('brick', entry.brick).eq('locale', locale).eq('slug', slug)).first()
    if (taken) fail('INVALID', 'errors.addressTaken')
    await ctx.db.insert('slugs', { site: entry.site, brick: entry.brick, locale, slug, entry: entry._id, old: true })
    changed = true
  }
  // The bundle carries the forwards, so the site's content changed; the entry's rev tells the next push.
  if (!changed) return
  const site = (await ctx.db.get(entry.site))!
  const c = countersOf(site)
  c.contentRev += 1
  await ctx.db.patch(entry._id, { rev: (await ctx.db.get(entry._id))!.rev + 1 })
  await writeCounters(ctx, entry.site, c)
}

/** Puts the entry right after `after` (null: first) in a brick with manual order, as one move in the Studio does. */
async function place(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: CollectionBrick, after: string | null, opId: string) {
  if (brick.order !== 'manual') fail('INVALID', 'errors.collectionAutoSorted', undefined, { brick: entry.brick })
  const siblings = async () => (await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', entry.site).eq('brick', entry.brick)).collect())
    .filter((row) => row.deletedAt === undefined && row._id !== entry._id)
  const slot = (rows: Doc<'entries'>[]) => {
    const at = after === null ? -1 : rows.findIndex((row) => row.name === after)
    if (at === -1 && after !== null) fail('NOT_FOUND', 'errors.noEntryWithId', { id: `${entry.brick}/${after}` })
    return { prev: rows[at]?.order, next: rows[at + 1]?.order }
  }
  let { prev, next } = slot(await siblings())
  const self = (await ctx.db.get(entry._id))!
  if ((prev === undefined || self.order > prev) && (next === undefined || self.order < next)) return
  let order = prev === undefined ? (next === undefined ? 1 : next - 1) : next === undefined ? prev + 1 : (prev + next) / 2
  if ((prev !== undefined && order <= prev) || (next !== undefined && order >= next)) {
    // Equal orders from older data, or a gap used up: number the brick 1..n, then place.
    await renumber(ctx, brick, entry.site, entry.brick)
    ;({ prev, next } = slot(await siblings()))
    order = prev === undefined ? (next === undefined ? 1 : next - 1) : next === undefined ? prev + 1 : (prev + next) / 2
  }
  const now = (await ctx.db.get(entry._id))!
  const site = (await ctx.db.get(entry.site))!
  const c = countersOf(site)
  c.contentRev += 1
  await ctx.db.patch(entry._id, { order, rev: now.rev + 1 })
  await ctx.db.insert('changes', {
    site: entry.site, entry: entry._id, brick: entry.brick, ...byOf(actor), opId, kind: 'reorder',
    ...recorded(msg('history.reordered', { label: brick.label }), site.schema as Schema), entryRev: now.rev + 1, contentRev: c.contentRev, at: Date.now(),
  })
  await writeCounters(ctx, entry.site, c)
}

/** Makes the entry's coming dated changes exactly `wanted`: one that is gone is cancelled, a new one is saved. */
async function setChanges(ctx: MutationCtx, actor: Actor, entryId: Id<'entries'>, wanted: Infer<typeof change>[], opId: string) {
  // A name compares in its stored form (`storedName`, keys in order): a map of the files with only the main name is that name.
  const main = (actor.site.schema as Schema).locales[0]!
  const key = (c: Infer<typeof change>) => JSON.stringify([c.from, c.until ?? null, c.yearly ?? false, c.name === undefined ? null : stableJson(storedName(c.name, main)), Object.entries(c.set).sort(([a], [b]) => a.localeCompare(b))])
  const rows = (await datedOf(ctx, entryId)).filter((row) => !row.stopped)
  const now = new Map(rows.map((row, i) => [key(asChanges([row])[0]!), { row, i }]))
  const keep = new Set(wanted.map(key))
  for (const [k, { row, i }] of now) if (!keep.has(k)) await cancelDatedAs(ctx, await fresh(ctx, actor), { site: actor.site.slug, opId: op(opId, 'cancel', i), change: row._id })
  for (const [i, c] of wanted.entries()) {
    if (now.has(key(c))) continue
    const entry = (await ctx.db.get(entryId))!
    const fields = await storedRefs(ctx, actor, (actor.site.schema as Schema).bricks[entry.brick]!.fields, c.set as Data)
    await saveAs(ctx, await fresh(ctx, actor), {
      site: actor.site.slug, opId: op(opId, 'dated', i), entry: entryId, baseRev: entry.rev, fields, from: c.from,
      ...(c.until === undefined ? {} : { until: c.until }), ...(c.yearly ? { yearly: true as const } : {}), ...(c.name === undefined ? {} : { name: c.name }),
    })
  }
}

const isProposal = (result: unknown) => !!result && typeof result === 'object' && 'proposal' in result && !!result.proposal

/** What a proposal cannot carry (a write with no proposal form): such an item is refused whole, before anything is written. */
function unproposable(item: PushItem, slugKey: string | undefined): string | undefined {
  if (item.rev !== undefined && item.after !== undefined) return 'an order change'
  if (item.redirectFrom !== undefined) return 'old paths'
  if (item.changes !== undefined) return 'dated changes'
  if (slugKey !== undefined && item.rev !== undefined && item.fields && Object.hasOwn(item.fields, slugKey)) return 'a slug change'
  return undefined
}

/** One entry of `POST /push`: refused (nothing written), or written whole. An invalid value throws and rolls it back. */
export const entry = internalMutation({
  args: { key: v.id('pushKeys'), opId: v.string(), item: pushItem },
  handler: async (ctx, { key, opId, item }): Promise<PushResult> => {
    const person = await keyActor(ctx, key)
    if (typeof person === 'string') fail('FORBIDDEN', person === NO_PERSON ? 'errors.pushKeyNoPerson' : 'errors.noAccess')
    const actor = person
    const schema = actor.site.schema as Schema
    const brick = schema.bricks[item.brick]
    if (!brick) return { status: 'refused', reason: 'unknownBrick' }
    if (brick.source === 'files') return { status: 'refused', reason: 'repository' }
    const site = actor.site.slug
    const id = `${opId}:${item.brick}/${item.name}`
    const row = await entryByBundleId(ctx, actor.site, brick.kind === 'single' ? item.brick : `${item.brick}/${item.name}`)
    const cannot = item.propose ? unproposable(item, brick.kind === 'collection' ? slugKeyOf(brick) : undefined) : undefined
    if (cannot) throw new Error(`A proposal cannot carry ${cannot}.`)
    // Under `propose` the writes that have a proposal form ask for a yes; without it a push writes live, and a proposal
    // made by accident (a review the person's role does not have) fails and rolls the entry back.
    const asking: Actor = item.propose ? { ...actor, forceProposal: true } : actor
    let proposals = 0
    const written = (result: unknown): void => {
      if (!isProposal(result)) return
      if (!item.propose) throw new Error('A push made a proposal instead of a write.')
      proposals += 1
    }

    let target: Id<'entries'>
    if (item.rev === undefined) {
      if (brick.kind !== 'collection') return { status: 'refused', reason: 'exists' }
      if (row) return { status: 'refused', reason: row.deletedAt ? 'inTrash' : 'exists' }
      if (!isEntryName(item.name)) fail('INVALID', 'errors.addressFormat')
      const data = await storedRefs(ctx, actor, brick.fields, (item.fields ?? {}) as Data)
      const publish = item.state?.draft ? undefined : item.state?.publishAt !== undefined ? { at: item.state.publishAt } : {}
      // A new draft needs no yes (it is not online): it is created as it is, also under `propose`.
      const made = await createAs(ctx, item.state?.draft ? actor : asking, { site, opId: op(id, 'create'), brick: item.brick, data, ...(publish ? { publish } : {}) }, { name: item.name }) as { entry: Id<'entries'>; proposal?: string }
      written(made)
      target = made.entry
    } else {
      if (!row || row.deletedAt) return { status: 'refused', reason: 'gone' }
      if (row.rev !== item.rev) return { status: 'refused', reason: 'changed' }
      if (await pendingOf(ctx, row._id)) return { status: 'refused', reason: 'pending' }
      if (await openProposalFor(ctx, row)) return { status: 'refused', reason: 'proposal' }
      target = row._id
      if (item.remove) {
        written(await removeAs(ctx, asking, { site, opId: op(id, 'remove'), entry: row._id, lifeRev: row.lifeRev }))
        return done(row._id)
      }
      // Old paths first: a slug changed below then adds its own forward to the list the file gives.
      if (brick.kind === 'collection' && item.redirectFrom !== undefined) await setRedirects(ctx, row, brick, item.redirectFrom)
      if (item.fields) {
        const slugKey = brick.kind === 'collection' ? slugKeyOf(brick) : undefined
        const { [slugKey ?? '']: slugs, ...rest } = item.fields as Data
        const fields = await storedRefs(ctx, actor, brick.fields, slugKey === undefined ? item.fields as Data : rest)
        if (Object.keys(fields).length) {
          const now = (await ctx.db.get(target))!
          written(await saveAs(ctx, await fresh(ctx, asking), { site, opId: op(id, 'save'), entry: target, baseRev: now.rev, fields, ...((now.state ?? 'live') === 'live' ? { publish: true as const } : {}) }))
        }
        // An address changes as in the Studio (`changeSlug`): an online page keeps its old one as a forward.
        if (slugKey !== undefined && slugs !== undefined) {
          for (const [locale, slug] of Object.entries((slugs ?? {}) as Record<string, unknown>)) {
            if (typeof slug === 'string' && slug !== '') await changeSlugAs(ctx, await fresh(ctx, actor), { site, opId: op(id, 'slug', locale), entry: target, locale, slug })
          }
        }
      }
      // "Still right" for outdated translations, as the Studio's confirm does: a save of no values with `confirm`.
      for (const { locale, leaves } of item.confirm ?? []) {
        if (!leaves.length) continue
        const now = (await ctx.db.get(target))!
        written(await saveAs(ctx, await fresh(ctx, asking), { site, opId: op(id, 'confirm', locale), entry: target, baseRev: now.rev, fields: {}, locale, confirm: leaves, ...((now.state ?? 'live') === 'live' ? { publish: true as const } : {}) }))
      }
    }
    if (brick.kind === 'collection') {
      const now = (await ctx.db.get(target))!
      if (item.after !== undefined) await place(ctx, actor, now, brick, item.after, op(id, 'order'))
      if (item.rev === undefined && item.redirectFrom !== undefined) await setRedirects(ctx, now, brick, item.redirectFrom)
    }
    if (item.changes !== undefined) await setChanges(ctx, actor, target, item.changes, id)
    return done(target)

    async function done(entry: Id<'entries'>): Promise<PushResult> {
      const rev = (await ctx.db.get(entry))!.rev
      return proposals ? { status: 'proposed', id: entry, rev, proposals } : { status: 'sent', id: entry, rev }
    }
  },
})

/** `POST /push/focus`: the focus point of an image upload, set (or with null cleared) as the key's person. */
export const focus = internalMutation({
  args: { key: v.id('pushKeys'), upload: v.string(), focus: v.union(v.object({ x: v.number(), y: v.number() }), v.null()) },
  handler: async (ctx, args): Promise<null> => {
    const actor = await keyActor(ctx, args.key)
    if (typeof actor === 'string') fail('FORBIDDEN', actor === NO_PERSON ? 'errors.pushKeyNoPerson' : 'errors.noAccess')
    return setFocusAs(ctx, actor, args.upload, args.focus)
  },
})
