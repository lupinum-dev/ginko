// An entry's names and addresses: free slugs and names, a draft's name that follows its title, slug rows on a move or
// an undo, and `changeSlug`.
import type { Brick, CollectionBrick, Json, Locale } from '@lupinum/ginko'
import { blockedSlugs, msg as coreMsg, nameBase, nameSource, numberedName, routeMoves, SLUG_PATTERN, isTranslatable, slugBases, slugify, slugKeyOf, uniqueSlug, urlsFor, type Schema, type SchemaChange } from '@lupinum/ginko/internal'
import { v, type ObjectType } from 'convex/values'
import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { actorFor, entryOf, fail, idempotent, type Actor } from '../access'
import type { Data, Prints } from '../content'
import { msg, recorded } from '../history'
import { patchPendingFields, pendingOf } from '../pending'
import { commitEntry } from '../write'
import { entryLabel as labelOf } from '../list'
import { brickOf, current, stateOf } from './checks'

export async function moveSlugRows(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, locale: Locale, moved: { slug: string }[]) {
  const rows = (await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()).filter((r) => r.locale === locale && !r.old)
  for (const { slug } of moved) {
    // The slugs rows hold no field key: this pairs them by language only, which is exact while a brick has one slug field.
    const row = rows.shift()
    if (row) await ctx.db.patch(row._id, { slug })
    else await ctx.db.insert('slugs', { site: actor.site._id, brick: entry.brick, locale, slug, entry: entry._id })
  }
}

export const changeSlugArgs = { site: v.string(), opId: v.string(), entry: v.string(), locale: v.string(), slug: v.string() }

export async function changeSlugHandler(ctx: MutationCtx, args: ObjectType<typeof changeSlugArgs>) {
  return changeSlugAs(ctx, await actorFor(ctx, args.site), args)
}

/** `changeSlug` for an actor already known: the platform's signed-in person, or a push key's person (`ginko push`). */
export async function changeSlugAs(ctx: MutationCtx, actor: Actor, args: ObjectType<typeof changeSlugArgs>) {
  if (actor.role === 'staff') fail('FORBIDDEN', 'errors.ownersOnly')
  return idempotent(ctx, actor, args, async () => {
    const entry = await entryOf(ctx, actor, args.entry)
    if (entry.deletedAt) fail('CHANGED_SINCE', 'errors.thisEntryDeletedSince', undefined, current(entry))
    const schema = actor.site.schema as Schema
    const brick = brickOf(schema, entry)
    const locale = args.locale as Locale
    if (!schema.locales.includes(locale)) fail('INVALID', 'errors.languageNotSetUp', { locale })
    const key = slugKeyOf(brick)
    if (brick.kind !== 'collection' || !brick.route?.[locale] || !key) fail('INVALID', 'errors.addressFixed')
    const slug = args.slug.trim()
    if (!SLUG_PATTERN.test(slug)) fail('INVALID', 'errors.addressFormat')
    const before = entry.data as Data
    const was = textOf(plainObject(before[key])[locale])
    if (slug === was) return { entry: entry._id, rev: entry.rev, slug }
    if ((await freeSlug(ctx, actor, entry.brick, locale, slug, entry._id)) !== slug) fail('INVALID', 'errors.addressTaken')

    await moveSlugRow(ctx, actor, entry, brick, locale, slug)

    const data: Data = { ...before, [key]: { ...plainObject(before[key]), [locale]: slug } }
    const history = recorded(msg('history.addressChanged', { title: labelOf(schema, entry.brick, data), from: was, to: slug }), schema)
    const written = await commitEntry(ctx, { actor, entry, fields: brick.fields, roots: [key], data, prints: entry.prints as Prints, kind: 'save', history, opId: args.opId })
    // Unpublished changes that hold the address would put the old one back when they are published.
    const held = await pendingOf(ctx, entry._id)
    if (held && Object.hasOwn(held.fields, key)) await patchPendingFields(ctx, held, { ...held.fields, [key]: { ...plainObject(held.fields[key] as Json), [locale]: slug } })
    return { entry: entry._id, rev: written.rev, slug }
  })
}

/**
 * Moves an entry's current slug row in `locale` to `slug`, as `changeSlug` and the undo of an address change do. A page
 * that is online keeps its old address as a forward; one that is not (a draft, an untranslated language) just moves.
 * Taking back one of its own old slugs makes that one current again. Called before the entry's data changes.
 */
async function moveSlugRow(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: CollectionBrick, locale: Locale, slug: string) {
  const schema = actor.site.schema as Schema
  const online = stateOf(entry) === 'live' && !!urlsFor(schema, entry.brick, brick, { id: entry._id, data: entry.data as Data, prints: entry.prints as Prints })[locale]
  const rows = (await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()).filter((r) => r.locale === locale)
  const currentRow = rows.find((r) => !r.old)
  const back = rows.find((r) => r.old && r.slug === slug)
  if (currentRow) {
    if (online) await ctx.db.patch(currentRow._id, { old: true })
    else await ctx.db.delete(currentRow._id)
  }
  if (back) await ctx.db.patch(back._id, { old: undefined })
  else await ctx.db.insert('slugs', { site: actor.site._id, brick: entry.brick, locale, slug, entry: entry._id })
}

/**
 * The slugs an undo brings back (a change that held the address: `changeSlug`, or a title change the slug followed),
 * per language. Each must still be free; the rows move as in `changeSlug`, and unpublished changes that hold the
 * address take the slug that comes back.
 */
export async function undoSlugs(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Brick, roots: readonly string[], data: Data) {
  const key = slugKeyOf(brick)
  if (brick.kind !== 'collection' || key === undefined || !roots.includes(key)) return
  const now = plainObject((entry.data as Data)[key])
  const back = plainObject(data[key])
  const moves = Object.entries(back).flatMap(([locale, value]) => {
    const slug = textOf(value)
    return slug && slug !== textOf(now[locale]) ? [{ locale: locale as Locale, slug }] : []
  })
  for (const { locale, slug } of moves) {
    if ((await freeSlug(ctx, actor, entry.brick, locale, slug, entry._id)) !== slug) fail('NOT_UNDOABLE', 'errors.undoAddressTaken', { slug }, { slug })
  }
  for (const { locale, slug } of moves) await moveSlugRow(ctx, actor, entry, brick, locale, slug)
  const held = moves.length ? await pendingOf(ctx, entry._id) : null
  if (held && Object.hasOwn(held.fields, key)) await patchPendingFields(ctx, held, { ...held.fields, [key]: { ...plainObject(held.fields[key] as Json), ...Object.fromEntries(moves.map((m) => [m.locale, m.slug])) } })
}

// ---- Structural operations (SPEC 4.2): create, remove, restore, move. ----
// They follow the flow of SPEC 4.1 like `save`. The site's counters (`Counters` in lib/lifecycle.ts)
// are changed in memory and written back once at the end.

export const plainObject = (value: Json | undefined): Record<string, Json> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}

export const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : '')

/**
 * The slugs of one brick and locale that `own` may not take: those of the brick's other entries (removed ones keep
 * theirs until they are deleted for good, old forwarding rows count), and those whose URL a static page or another
 * brick's entry has.
 */
async function slugsTaken(ctx: MutationCtx, actor: Actor, brick: string, locale: Locale, own?: Id<'entries'>) {
  const schema = actor.site.schema as Schema
  const rowsOf = (key: string) => ctx.db.query('slugs').withIndex('by_key', (q) => q.eq('site', actor.site._id).eq('brick', key).eq('locale', locale)).collect()
  const taken = new Set((await rowsOf(brick)).filter((r) => r.entry !== own).map((r) => r.slug))
  const others: Record<string, string[]> = {}
  for (const [key, other] of Object.entries(schema.bricks)) if (key !== brick && other.kind === 'collection' && other.route) others[key] = (await rowsOf(key)).map((r) => r.slug)
  for (const slug of blockedSlugs(schema, brick, locale, others)) taken.add(slug)
  return taken
}

/**
 * The addresses a release moves (D192) onto one that a static page or another brick's entry has in `next`: a release
 * refuses them, as a save refuses such a slug (`slugsTaken`). Old forwarding rows count: they are addresses too.
 */
export async function movedOntoTaken(ctx: QueryCtx, site: Doc<'sites'>, stored: Schema, next: Schema): Promise<SchemaChange[]> {
  const rejected: SchemaChange[] = []
  for (const { brick, locale, to } of routeMoves(stored, next)) {
    const rowsOf = (key: string) => ctx.db.query('slugs').withIndex('by_key', (q) => q.eq('site', site._id).eq('brick', key).eq('locale', locale)).collect()
    const others: Record<string, string[]> = {}
    for (const [key, other] of Object.entries(next.bricks)) if (key !== brick && other.kind === 'collection' && other.route) others[key] = (await rowsOf(key)).map((r) => r.slug)
    const blocked = blockedSlugs(next, brick, locale, others)
    const hit = (await rowsOf(brick)).find((r) => blocked.has(r.slug))
    if (!hit) continue
    const fix = coreMsg('diff.fix.freeAddress')
    rejected.push({ path: `${brick}.route`, kind: 'routeTaken', ...coreMsg('diff.routeTaken', { key: brick, url: to.replace('[slug]', hit.slug) }), fix: fix.message, fixMsg: { key: fix.key } })
  }
  return rejected
}

/** The first free slug from `base` in one brick and locale (`slugsTaken`). `own` is the entry the slug is for: its own slug in that locale is free for it. */
export async function freeSlug(ctx: MutationCtx, actor: Actor, brick: string, locale: Locale, base: string, own?: Id<'entries'>) {
  const taken = await slugsTaken(ctx, actor, brick, locale, own)
  return uniqueSlug(base, (s) => taken.has(s))
}

/**
 * The first free name from `base` (D96): no other entry of the brick holds it, drafts and the trash included. In a
 * brick with an address field it is also free as the main-language slug, because the two are made together.
 */
async function freeName(ctx: MutationCtx, actor: Actor, brickKey: string, brick: CollectionBrick, base: string, own?: Id<'entries'>) {
  const main = (actor.site.schema as Schema).locales[0]!
  const slugs = slugKeyOf(brick) ? await slugsTaken(ctx, actor, brickKey, main, own) : new Set<string>()
  for (let n = 1; ; n++) {
    const name = numberedName(base, n)
    if (slugs.has(name)) continue
    const holder = await ctx.db.query('entries').withIndex('by_site_brick_name', (q) => q.eq('site', actor.site._id).eq('brick', brickKey).eq('name', name)).first()
    if (!holder || holder._id === own) return name
  }
}

/**
 * A draft's name follows its title until it is fixed (D96): when a save changes the text the name is made from, the
 * name is made again, and the main-language slug with it while that slug is still the name (one set by hand stays).
 * A foreign slug that is still the old main slug was copied from it (`namedFor`), not made from its own text: it
 * follows the main slug too, free in its language. One made from its own text, or set by hand, stays.
 * Writes the slugs into `data`; returns what the caller writes once the save is committed (`writeFollowedName`).
 */
export async function followName(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Brick, before: Data, data: Data) {
  if (entry.kind !== 'item' || entry.nameFixed || stateOf(entry) !== 'draft' || entry.publishAt !== undefined || brick.kind !== 'collection') return undefined
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  if (entry.name !== undefined && nameSource(brick, data, main) === nameSource(brick, before, main)) return undefined
  const name = await freeName(ctx, actor, entry.brick, brick, nameBase(entry.brick, brick, data, main), entry._id)
  const slugKey = slugKeyOf(brick)
  const slugs: Record<string, string> = {}
  if (slugKey !== undefined) {
    const own = plainObject(data[slugKey])
    const was = textOf(own[main])
    if (was === entry.name && was !== name) {
      slugs[main] = name
      const from = plainObject(data[(brick.fields[slugKey] as { from: string }).from])
      for (const locale of schema.locales) {
        if (locale === main || textOf(own[locale]) !== was || slugify(textOf(from[locale])) === was) continue
        slugs[locale] = await freeSlug(ctx, actor, entry.brick, locale, name, entry._id)
      }
      data[slugKey] = { ...own, ...slugs }
    }
  }
  if (name === entry.name && !Object.keys(slugs).length) return undefined
  return { name, slugs }
}

/** The roots a write commits: `roots`, plus the address field when `followName` moved a slug, so its revision and the change row carry it. */
export function rootsWith(roots: string[], brick: Brick, followed: { slugs: Record<string, string> } | undefined): string[] {
  const slugKey = slugKeyOf(brick)
  return followed && slugKey !== undefined && Object.keys(followed.slugs).length && !roots.includes(slugKey) ? [...roots, slugKey] : roots
}

/** Writes what `followName` made: the name, and each followed slug row in place (a draft has no address online, so no old row stays). */
export async function writeFollowedName(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, followed: { name: string; slugs: Record<string, string> }) {
  await ctx.db.patch(entry._id, { name: followed.name })
  const rows = (await ctx.db.query('slugs').withIndex('by_entry', (q) => q.eq('entry', entry._id)).collect()).filter((r) => !r.old)
  for (const [locale, slug] of Object.entries(followed.slugs)) {
    const row = rows.find((r) => r.locale === locale)
    if (row) await ctx.db.patch(row._id, { slug })
    else await ctx.db.insert('slugs', { site: actor.site._id, brick: entry.brick, locale, slug, entry: entry._id })
  }
}

/**
 * The name and slugs of a new entry (SPEC 2.2, D96): the name from the slug's source text in the main language (or
 * from `listing.title`), free as a name and as the main slug, which is the same text; a foreign slug from its own
 * text, unique in the brick and locale. A missing foreign value takes the main-language slug of the same entry until
 * the translated title is saved (`foreignSlugs`).
 */
export async function namedFor(ctx: MutationCtx, actor: Actor, brickKey: string, brick: CollectionBrick, data: Data) {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const name = await freeName(ctx, actor, brickKey, brick, nameBase(brickKey, brick, data, main))
  const out: Data = { ...data }
  const rows: { locale: string; slug: string }[] = []
  const slugKey = slugKeyOf(brick)
  if (slugKey !== undefined) {
    const from = plainObject(data[(brick.fields[slugKey] as { from: string }).from])
    const bases = slugBases(schema.locales, Object.fromEntries(schema.locales.map((locale) => [locale, textOf(from[locale])])), name)
    const made: Record<string, string> = { [main]: name }
    for (const locale of schema.locales) if (locale !== main) made[locale] = await freeSlug(ctx, actor, brickKey, locale, bases[locale] ?? name)
    out[slugKey] = made
    for (const [locale, slug] of Object.entries(made)) rows.push({ locale, slug })
  }
  return { name, data: out, slugs: rows }
}

/**
 * The name and slugs of an entry that comes with its own name (`ginko push`: the file name, D96), instead of one made
 * from its title. The slugs are the ones in `data`, each checked as free; the main one defaults to the name. A language
 * without a slug stays without one and takes the main slug, as a file does (D170).
 */
export async function namedAs(ctx: MutationCtx, actor: Actor, brickKey: string, brick: CollectionBrick, data: Data, name: string) {
  const slugKey = slugKeyOf(brick)
  const out: Data = { ...data }
  const rows: { locale: string; slug: string }[] = []
  if (slugKey !== undefined) {
    const main = (actor.site.schema as Schema).locales[0]!
    const given = Object.fromEntries(Object.entries(plainObject(data[slugKey])).filter((pair): pair is [string, string] => typeof pair[1] === 'string' && pair[1] !== ''))
    const made: Record<string, string> = { ...given, [main]: given[main] ?? name }
    for (const [locale, slug] of Object.entries(made)) {
      if (!SLUG_PATTERN.test(slug)) fail('INVALID', 'errors.addressFormat')
      if ((await freeSlug(ctx, actor, brickKey, locale as Locale, slug)) !== slug) fail('INVALID', 'errors.addressTaken')
      rows.push({ locale, slug })
    }
    out[slugKey] = made
  }
  return { name, data: out, slugs: rows }
}

/**
 * A foreign address comes from the translated title (SPEC 2.2, decisions.md): an entry made in the main language has
 * the main slug in every other language. While the entry has no page in `locale`, a new title there makes its slug
 * there anew; once the page is online, its address stays. The main slug never changes. Writes into `data` and returns
 * the new slugs, whose rows the caller moves once the save is written.
 */
export async function foreignSlugs(ctx: MutationCtx, actor: Actor, entry: Doc<'entries'>, brick: Schema['bricks'][string], locale: Locale, before: Data, data: Data) {
  const schema = actor.site.schema as Schema
  const made: { key: string; slug: string }[] = []
  if (brick.kind !== 'collection' || !brick.route?.[locale]) return made
  if (urlsFor(schema, entry.brick, brick, { id: entry._id, data: before, prints: entry.prints as Prints })[locale]) return made
  for (const [key, field] of Object.entries(brick.fields)) {
    if (field.type !== 'slug' || field.retired) continue
    const from = Object.hasOwn(brick.fields, field.from) ? brick.fields[field.from]! : undefined
    if (!from || from.retired || !isTranslatable(from)) continue
    const title = textOf(plainObject(data[field.from])[locale])
    if (!title || title === textOf(plainObject(before[field.from])[locale])) continue
    const base = slugify(title)
    if (!base) continue
    const slug = await freeSlug(ctx, actor, entry.brick, locale, base, entry._id)
    if (slug === plainObject(data[key])[locale]) continue
    data[key] = { ...plainObject(data[key]), [locale]: slug }
    made.push({ key, slug })
  }
  return made
}

/** Planned or online, an item's name no longer follows its title (D96). */
export const nameFixedFor = (entry: Doc<'entries'>) => (entry.kind === 'item' ? { nameFixed: true as const } : {})
