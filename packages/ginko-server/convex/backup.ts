// Read side of `ginko export`, `pnpm local:pull` and the Studio's backup download (SPEC 9, 12). The CLI reaches
// `snapshot` through GET /export (routes/export.ts), which resolves the push key to its site first; the Studio calls
// `download` with the person's session. Both answer with the same shape, so a Studio backup is a `ginko export` folder.
import type { Json } from '@lupinum/ginko'
import type { Change } from '@lupinum/ginko/internal'
import { v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { internalQuery, query, type QueryCtx } from './_generated/server'
import { actorFor, fail } from './lib/access'
import { asChanges, datedByBrick } from './lib/dated'
import { pendingBySite, unpublishedOf, type Pending } from './lib/pending'
import { OPEN_MAX } from './lib/policy'

/** The format of the export file. It changes only with an incompatible change of the shape below. */
export const EXPORT_FORMAT = 1

/**
 * Everything of one site in one read: schema, every entry (deleted ones too) and every ready upload
 * that an entry or its unpublished changes reference, each with a signed storage URL. People, changes, requests and ops
 * are not part of it.
 * A processed image is a WebP copy, so `mime` names the exported bytes, not the original upload.
 */
export const snapshot = internalQuery({
  args: { site: v.id('sites') },
  handler: (ctx, args) => snapshotOf(ctx, args.site),
})

/**
 * The same snapshot for an owner or admin in the Studio (Team > Sicherung), who builds the ZIP in the browser.
 * Staff get FORBIDDEN: a backup holds every entry, also those of areas they cannot open. Signed file URLs are fetched
 * right after this answer, so the Studio calls it once (not as a subscription).
 */
export const download = query({
  args: { site: v.string() },
  handler: async (ctx, args) => {
    return snapshotOf(ctx, await backupSite(ctx, args.site))
  },
})

/**
 * How many requests wait for a yes: they stay out of an export, which says so (`openRequests`). A query of its own: open
 * requests hold up to `OPEN_BYTES`, which beside a full site leaves about 1 MiB of what one query may read.
 */
export const requestsLeftOut = internalQuery({
  args: { site: v.id('sites') },
  handler: (ctx, args) => countOpen(ctx, args.site),
})

/** The same number for the Studio's backup, for the people who may download it. */
export const openRequests = query({
  args: { site: v.string() },
  handler: async (ctx, args) => countOpen(ctx, await backupSite(ctx, args.site)),
})

async function backupSite(ctx: QueryCtx, slug: string): Promise<Id<'sites'>> {
  const actor = await actorFor(ctx, slug)
  if (actor.role === 'staff') fail('FORBIDDEN', 'errors.backupOwnersOnly')
  return actor.site._id
}

async function countOpen(ctx: QueryCtx, site: Id<'sites'>): Promise<number> {
  return (await ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', site).eq('status', 'open')).take(OPEN_MAX)).length
}

/**
 * `online`: without unpublished changes and the files only they use, for `ginko pull`, which writes entries as they are
 * online and adds the old addresses itself (`redirectFrom`).
 */
export async function snapshotOf(ctx: QueryCtx, siteId: Id<'sites'>, { online = false }: { online?: boolean } = {}) {
  const site = await ctx.db.get(siteId)
  if (!site) fail('SITE_NOT_FOUND', 'errors.siteNotFound')
  const entries = await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', siteId)).collect()

  const referenced = new Set<Id<'uploads'>>()
  const changes = new Map<Id<'entries'>, Change[]>()
  const unpublished = online ? new Map<string, Pending>() : await pendingBySite(ctx, siteId)
  // Addresses the entries had before: without them, a restored site answers its old links with 404.
  const oldSlugs = new Map<Id<'entries'>, { locale: string; slug: string }[]>()
  if (!online) {
    for (const { entry, locale, slug } of await ctx.db.query('slugs').withIndex('by_site_old', (q) => q.eq('site', siteId).eq('old', true)).collect()) {
      oldSlugs.set(entry, [...(oldSlugs.get(entry) ?? []), { locale, slug }])
    }
  }
  // One read per table or collection, never one per entry or file: a query may make 4,096 reads, and a site may hold
  // 2,000 entries.
  // Open requests do not travel (counted as `openCount`), so the files only they hold stay behind with them.
  const filesOf = async (holder: 'entry' | 'pending' | 'dated') => {
    const files = new Map<string, Id<'uploads'>[]>()
    for (const ref of await ctx.db.query('fileRefs').withIndex('by_site_holder', (q) => q.eq('site', siteId).eq('holder', holder)).collect()) {
      const held = files.get(ref.holderId)
      if (held) held.push(ref.file)
      else files.set(ref.holderId, [ref.file])
    }
    return files
  }
  const [entryFiles, pendingFiles, datedFiles] = [await filesOf('entry'), await filesOf('pending'), await filesOf('dated')]
  const refer = (files: Id<'uploads'>[] = []) => { for (const file of files) referenced.add(file) }
  const datedOf = new Map<string, Awaited<ReturnType<typeof datedByBrick>>>()
  for (const brick of new Set(entries.map((e) => e.brick))) datedOf.set(brick, await datedByBrick(ctx, siteId, brick))
  let stopped = 0
  for (const entry of entries) {
    refer(entryFiles.get(entry._id))
    if (unpublished.has(entry._id)) refer(pendingFiles.get(entry._id))
    // The waiting dated changes travel as `$changes` (D128); a stopped one stays behind, like a person's name.
    const dated = datedOf.get(entry.brick)!.get(entry._id) ?? []
    if (asChanges(dated).length) changes.set(entry._id, asChanges(dated))
    for (const row of dated) {
      if (row.stopped) stopped += 1
      else refer(datedFiles.get(row._id))
    }
  }
  // Library files that no entry uses yet (kept or in a folder) belong to a backup too.
  const library = await ctx.db.query('uploads').withIndex('by_site', (q) => q.eq('site', siteId)).collect()
  for (const upload of library) if ((upload.kept || upload.folder) && !upload.trashedAt) referenced.add(upload._id)
  const uploads = new Map(library.map((upload) => [upload._id, upload]))
  const files = []
  for (const id of referenced) {
    const upload = uploads.get(id)
    if (!upload || upload.status !== 'ready') continue
    const stored = upload.processedId ?? upload.storageId
    const url = await ctx.storage.getUrl(stored)
    if (!url) continue
    files.push({
      id: upload._id,
      name: upload.name,
      mime: stored === upload.storageId ? upload.mime : 'image/webp',
      size: upload.size,
      ...(upload.width === undefined ? {} : { width: upload.width }),
      ...(upload.height === undefined ? {} : { height: upload.height }),
      url,
      ...(upload.folder === undefined ? {} : { folder: upload.folder }),
      ...(upload.kept ? { kept: true } : {}),
      ...(upload.focus === undefined ? {} : { focus: upload.focus }),
      ...(upload.sha256 === undefined ? {} : { sha256: upload.sha256 }),
      ...(upload.alt && Object.keys(upload.alt).length ? { alt: upload.alt } : {}),
    })
  }

  return {
    format: EXPORT_FORMAT,
    site: site.slug,
    name: site.name,
    schema: site.schema as Json,
    schemaRev: site.schemaRev,
    contentRev: site.contentRev,
    exportedAt: new Date().toISOString(),
    entries: entries.map((e) => ({
      id: e._id, brick: e.brick, kind: e.kind, order: e.order, data: e.data as Json, prints: e.prints, rev: e.rev,
      ...(e.deletedAt === undefined ? {} : { deletedAt: e.deletedAt }),
      // Drafts keep their state in a backup (SPEC 15); a missing state means live.
      ...(e.state === undefined ? {} : { state: e.state }),
      ...(e.publishAt === undefined ? {} : { publishAt: e.publishAt }),
      // A stopped plan keeps its time and reason, not its person (D107).
      ...(e.stopped ? { stopped: { at: e.stopped.at, reason: e.stopped.reason } } : {}),
      // What the bundle shows as updatedAt, so a restored site keeps it (an entry from before contentAt counts from its creation).
      contentAt: e.contentAt ?? e._creationTime,
      ...(e.name === undefined ? {} : { name: e.name }),
      ...(e.nameFixed ? { nameFixed: true } : {}),
      ...(oldSlugs.has(e._id) ? { oldSlugs: oldSlugs.get(e._id) } : {}),
      ...(changes.has(e._id) ? { changes: changes.get(e._id) } : {}),
      // Saved and not published yet, without the person who saved it.
      ...(unpublished.has(e._id) ? { unpublished: unpublishedOf(e, unpublished.get(e._id)!) } : {}),
    })),
    folders: (await ctx.db.query('folders').withIndex('by_site_parent', (q) => q.eq('site', siteId)).collect())
      .map((f) => ({ id: f._id, name: f.name, ...(f.parent === undefined ? {} : { parent: f.parent }) })),
    files,
    // The export says how many stayed behind, so `ginko export` and `ginko import` can tell.
    ...(stopped ? { stoppedChanges: stopped } : {}),
  }
}
