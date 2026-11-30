// Bundle reads for the public endpoint (SPEC 6) and the Studio's website view. The HTTP layer lives in routes/bundle.ts;
// the bundle itself is built by the core `servedBundle`, never here.
import type { Json } from '@lupinum/ginko'
import { servedBundle, todayIn, withIcons, type Bundle, type FileInfo, type MarkdownTrees, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, internalQuery, query, type QueryCtx } from './_generated/server'
import { actorFor } from './lib/access'
import { bundleIdOf, newOrder } from './lib/content'
import { datedByBrick, isHolding, shownChanges } from './lib/dated'
import { iconDrawing } from './lib/icons'
import { readTrees } from './lib/trees'

/** SPEC 6: 600 requests per minute and site. */
export const RATE_LIMIT = 600
export const RATE_WINDOW_MS = 60_000

export function windowOf(now: number): number {
  return Math.floor(now / RATE_WINDOW_MS)
}

/** Header with which a site's own server proves it is the site: the refresh token it already shares with the platform (`sites:setRefreshToken`). */
export const SITE_TOKEN_HEADER = 'x-ginko-site-token'

/**
 * Counts one request in the current minute window. Returns RATE_LIMITED for the 601st.
 * The limit is public and per site, so strangers can use it up; the site's own server, which sends
 * the site's refresh token, is not counted, so nobody can block the site's fetches.
 * An unknown site is reported without a counter row.
 */
export const admit = internalMutation({
  args: { slug: v.string(), token: v.optional(v.string()) },
  handler: async (ctx, { slug, token }): Promise<'OK' | 'SITE_NOT_FOUND' | 'RATE_LIMITED'> => {
    const site = await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', slug)).unique()
    if (!site || site.deleting) return 'SITE_NOT_FOUND'
    if (token !== undefined && site.refreshToken !== undefined && sameSecret(token, site.refreshToken)) return 'OK'
    const window = windowOf(Date.now())
    const row = await ctx.db.query('rateWindows').withIndex('by_site_kind_window', (q) => q.eq('site', site._id).eq('kind', undefined).eq('window', window)).unique()
    if (row && row.count >= RATE_LIMIT) return 'RATE_LIMITED'
    if (row) await ctx.db.patch(row._id, { count: row.count + 1 })
    else await ctx.db.insert('rateWindows', { site: site._id, window, count: 1 })
    return 'OK'
  },
})

/** Compares two secrets in time that does not depend on where they differ. */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * The bundle of one site and locale. `minRev` is `<schemaRev>.<contentRev>` as numbers;
 * a smaller stored number answers STALE, so a refresh never caches older content.
 */
export const build = internalQuery({
  args: {
    slug: v.string(),
    locale: v.string(),
    /** The public site asks for file URLs on its own address (`/__ginko/file/…`) instead of live storage URLs. */
    stableFiles: v.optional(v.boolean()),
    minRev: v.optional(v.object({ schemaRev: v.number(), contentRev: v.number() })),
  },
  handler: async (ctx, { slug, locale, minRev, stableFiles }): Promise<Bundle | 'SITE_NOT_FOUND' | 'STALE'> => {
    const site = await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', slug)).unique()
    if (!site || site.deleting) return 'SITE_NOT_FOUND'
    if (minRev && (site.schemaRev < minRev.schemaRev || site.contentRev < minRev.contentRev)) return 'STALE'
    return bundleOf(ctx, site, locale, { stableFiles })
  },
})

/**
 * What is online for a member of the site (slice 6, the website view): the bundle the public endpoint returns for this
 * language, with the public site's file addresses. It shows nothing a visitor could not see; the Studio subscribes,
 * so a change that reaches the website re-runs it.
 */
export const online = query({
  args: { site: v.string(), locale: v.string() },
  handler: async (ctx, args): Promise<Bundle> => {
    const actor = await actorFor(ctx, args.site)
    return bundleOf(ctx, actor.site, args.locale, { stableFiles: true })
  },
})

/** The storage URL of `storage` when it belongs to a ready upload of `slug` (original, processed copy or variant); else null. */
export const fileUrl = internalQuery({
  args: { slug: v.string(), upload: v.string(), storage: v.string() },
  handler: async (ctx, { slug, upload, storage }): Promise<string | null> => {
    const site = await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', slug)).unique()
    if (!site || site.deleting) return null
    const id = ctx.db.normalizeId('uploads', upload)
    const row = id ? await ctx.db.get(id) : null
    if (!row || row.site !== site._id || row.status !== 'ready') return null
    const allowed = new Set<string>([row.processedId ?? row.storageId, ...(row.variants ?? []).map((variant) => variant.storageId)])
    if (!allowed.has(storage)) return null
    const storageId = ctx.db.system.normalizeId('_storage', storage)
    return storageId ? ctx.storage.getUrl(storageId) : null
  },
})

/** A file on the site's own address; the site's `/__ginko/file/:upload/:storage` route forwards it to the platform's `/file/<site>/…`. */
export function stableFileUrl(upload: Id<'uploads'>, storageId: Id<'_storage'>): string {
  return `/__ginko/file/${upload}/${storageId}`
}

/** An entry that is not stored yet, with its bundle id (a temporary one while it has no name), as the link check sees it. */
export interface NewItem { brick: string; id: string; data: Record<string, Json> }

/** The stored trees of a row: its `entryTrees`, else the legacy `trees` on the row (until `entries:migrateStorage` ran). */
async function storedTrees(ctx: QueryCtx, row: Doc<'entries'>): Promise<MarkdownTrees | undefined> {
  return (await readTrees(ctx, row._id)) ?? (row.trees === undefined ? undefined : (JSON.parse(row.trees) as MarkdownTrees))
}

/** The newest `updatedAt` of the served entries (ISO), or the site's creation time when it has none. */
function latestChange(entries: Record<string, StoredEntry[]>, fallback: number): string {
  let latest = new Date(fallback).toISOString()
  for (const list of Object.values(entries)) for (const { updatedAt } of list) if (updatedAt && updatedAt > latest) latest = updatedAt
  return latest
}

/** What a link check or the site asks of `bundleOf`. */
export interface BundleOptions {
  /** Data that is about to be written, by entry id; it also lets a draft through (the link check reads the state after the write). */
  overrides?: ReadonlyMap<string, Record<string, Json>>
  /** Entries that do not exist yet (a create that is only proposed). */
  added?: readonly NewItem[]
  /** File URLs on the site's own address (`/__ginko/file/…`) instead of live storage URLs. */
  stableFiles?: boolean
  /** For the link check of a plan (D106), in ms: a draft planned for that time or earlier counts as online. */
  plannedBy?: number
  /** For the link checks: keep the entries that ended, without an address (core `buildBundle`, D111). */
  keepEnded?: boolean
}

/** The bundle of a site that is known to exist; the link checks build one per language with it. */
export async function bundleOf(ctx: QueryCtx, site: Doc<'sites'>, locale: string, options: BundleOptions = {}): Promise<Bundle> {
  const { overrides, added = [], stableFiles = false, plannedBy, keepEnded } = options
  const schema = site.schema as Schema
  // A missing locale parameter (empty string) means the main language, not an unknown locale.
  const requestedLocale = locale === '' ? schema.locales[0]! : locale
  const today = todayIn(schema.timeZone)
  const entries: Record<string, StoredEntry[]> = {}
  // Entries, refs and links are stored by Convex id; the bundle names every entry by `bundleIdOf` (D1). Drafts are in
  // the map too, so a ref to one has the same form as any other (it finds no item either way).
  const storedIds = new Map<string, string>()
  for (const key of Object.keys(schema.bricks)) {
    // Live rows only, through the index: the trash is never read (servedBundle sorts the items itself).
    const rows = await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site._id).eq('brick', key).eq('deletedAt', undefined)).collect()
    for (const row of rows) storedIds.set(row._id, bundleIdOf(row))
    // Drafts never leave the platform (SPEC 15); their slugs stay reserved in the slugs table.
    // An override (a save that is about to happen) replaces the stored data and also lets a draft through: the link check reads the state after the write.
    const live = rows.filter((row) => row.state !== 'draft' || overrides?.has(row._id) || (plannedBy !== undefined && row.publishAt !== undefined && row.publishAt <= plannedBy))
    // The dated changes (D128, slice 3) as `shownChanges` picks them: core lays the exceptions that hold over the values
    // of today (in every brick) and reads only the fields of `timeline.public` from the rest (`upcoming`, `holding`). The
    // rows hold the normal values of today; a change without an end is written into them by its run on its day. A brick
    // without `timeline` gets only the holding exceptions, so its read stays as it was while none holds.
    const timeline = schema.bricks[key]!.timeline !== undefined
    const dated = live.length ? await datedByBrick(ctx, site._id, key) : undefined
    // An overridden row's stored trees belong to its old data: its texts are parsed, as are those of a row without trees.
    const list: StoredEntry[] = await Promise.all(live.map(async (row) => {
      const override = overrides?.get(row._id)
      const trees = override === undefined ? await storedTrees(ctx, row) : undefined
      // `contentAt` is when the entry last changed for the public; an entry from before it counts from its creation.
      const updatedAt = new Date(row.contentAt ?? row._creationTime).toISOString()
      const own = dated?.get(row._id) ?? []
      const changes = shownChanges(timeline ? own : own.filter(isHolding), today)
      return { id: row._id, order: row.order, data: override ?? row.data, prints: row.prints, ...(trees ? { trees } : {}), updatedAt, ...(changes.length ? { changes } : {}) }
    }))
    // An entry that does not exist yet (a create that is only proposed) joins its collection where entries.create puts it.
    const brick = schema.bricks[key]!
    for (const item of added) {
      if (item.brick === key && brick.kind === 'collection') list.push({ id: item.id, order: newOrder(brick, list.map((e) => e.order ?? 0)), data: item.data, prints: {}, updatedAt: new Date().toISOString() })
    }
    entries[key] = list
  }

  // Files: only ready uploads, with the URL of the processed copy when there is one.
  const files = new Map<string, FileInfo>()
  const uploads = await ctx.db.query('uploads').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  for (const upload of uploads) {
    if (upload.status !== 'ready') continue
    // A stable URL names the storage id, which the file route checks against the upload; it never calls the storage.
    const fileUrl = async (storageId: Id<'_storage'>) => (stableFiles ? stableFileUrl(upload._id, storageId) : ctx.storage.getUrl(storageId))
    const url = await fileUrl(upload.processedId ?? upload.storageId)
    if (!url) continue
    const variants: { width: number; url: string }[] = []
    for (const variant of upload.variants ?? []) {
      const variantUrl = await fileUrl(variant.storageId)
      if (variantUrl) variants.push({ width: variant.width, url: variantUrl })
    }
    variants.sort((a, b) => a.width - b.width)
    files.set(upload._id, {
      url, name: upload.name, size: upload.size,
      ...(upload.width !== undefined ? { width: upload.width } : {}),
      ...(upload.height !== undefined ? { height: upload.height } : {}),
      ...(variants.length ? { variants } : {}),
      ...(upload.focus ? { focus: upload.focus } : {}),
      ...(upload.alt && Object.keys(upload.alt).length ? { alt: upload.alt } : {}),
    })
  }

  const bundle = await servedBundle({
    schema,
    requestedLocale,
    entries,
    files: (id) => files.get(id),
    schemaRev: site.schemaRev,
    contentRev: site.contentRev,
    // The newest content change, not the clock: the same content must give the same bundle, byte for byte, or every
    // ISR revalidation of a site page stores a "changed" page and is billed as a write (ISR efficiency plan).
    generatedAt: latestChange(entries, site._creationTime),
    today,
    ...(keepEnded ? { keepEnded } : {}),
    storedIds,
  })
  // Addresses an entry had before entries.changeSlug: the site forwards them to its page there (301).
  for (const row of await ctx.db.query('slugs').withIndex('by_site_old', (q) => q.eq('site', site._id).eq('old', true)).collect()) {
    const brick = schema.bricks[row.brick]
    const route = brick?.kind === 'collection' ? brick.route?.[row.locale] : undefined
    const served = bundle.bricks[row.brick]
    const id = storedIds.get(row.entry) ?? row.entry
    const item = route && served?.kind === 'collection' ? served.items.find((i) => i.id === id) : undefined
    if (!route || !item?.urls?.[row.locale]) continue
    const urls = (item.oldUrls ??= {})
    ;(urls[row.locale] ??= []).push(route.replace('[slug]', row.slug))
  }
  // The drawings of the icon names the entries use, each once; a bundle without one has no `icons` key.
  return withIcons(bundle, schema, iconDrawing)
}
