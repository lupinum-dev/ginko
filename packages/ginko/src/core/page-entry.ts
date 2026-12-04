import type { Bundle, BundleItem, Holding, Upcoming } from './bundle.ts'
import type { Field, Fields, Schema } from './types.ts'

/**
 * An entry as a page reads it (SPEC 5.8), made from a bundle item at read time; the bundle keeps ids and `fallback`.
 * `lang` names the texts shown in the main language: field path (`list.<_id>.field` inside a list) → the main
 * language's tag. `url` and `urls` exist on routed bricks only.
 */
export interface PageEntry {
  id: string
  data: Record<string, unknown>
  lang: Record<string, string>
  url?: string
  urls?: Partial<Record<string, string>>
  upcoming?: Upcoming[]
  holding?: Holding[]
  updatedAt?: string
  /** The entry's file in the repository, only when a layer asks for it (hook `ginko:files`): the docs edit link. */
  source?: string
}

export interface PageEntryContext {
  /** The bundle the page reads: the visible one (`shownBundle`), so a target that is hidden today is not found. */
  bundle: Bundle
  schema: Pick<Schema, 'bricks'>
  /** The language tag of the main language (`de-AT`), the value of `lang`. */
  tag: string
}

/** One index per collection's item list (the visible bundle makes new lists when the day or the content changes). */
const indexes = new WeakMap<readonly BundleItem[], Map<string, BundleItem>>()

function targetOf(ctx: PageEntryContext, brick: string, id: unknown): PageEntry | undefined {
  const value = typeof id === 'string' && Object.hasOwn(ctx.bundle.bricks, brick) ? ctx.bundle.bricks[brick] : undefined
  if (value?.kind !== 'collection') return undefined
  let index = indexes.get(value.items)
  if (!index) indexes.set(value.items, (index = new Map(value.items.map((item) => [item.id, item]))))
  const item = index.get(id as string)
  // One level: the target's own references stay ids.
  return item && entryOf(item, brick, ctx, false)
}

/**
 * The data with every reference replaced by its target (`resolve`), at every depth (list rows, `rows`), and an
 * optional text stored as `''` left out. A single reference whose target is not in the bundle (a draft in a build, an
 * entry outside its life, a missing id) is left out; in a multiple reference that target is dropped.
 */
function dataOf(fields: Fields, data: Record<string, unknown>, ctx: PageEntryContext, resolve: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data }
  for (const [name, field] of Object.entries(fields) as [string, Field][]) {
    const value = data[name]
    if (value === undefined) continue
    if (field.type === 'ref') {
      if (!resolve) continue
      if (Array.isArray(value)) out[name] = value.flatMap((id) => targetOf(ctx, field.to, id) ?? [])
      else {
        const target = targetOf(ctx, field.to, value)
        if (target) out[name] = target
        else delete out[name]
      }
    } else if (field.type === 'list' && Array.isArray(value)) {
      out[name] = value.map((row) => dataOf(field.of, row as Record<string, unknown>, ctx, resolve))
    } else if (field.type === 'rows' && value && typeof value === 'object') {
      out[name] = Object.fromEntries(Object.entries(value).map(([key, row]) => [key, row && typeof row === 'object' ? dataOf(field.of, row as Record<string, unknown>, ctx, resolve) : row]))
    } else if (value === '' && field.optional && (field.type === 'text' || field.type === 'longtext')) {
      delete out[name]
    }
  }
  return out
}

/** A change line as a page reads it: its `fallback` becomes `lang` (`{ name: '<main tag>' }`). */
function lineOf<L extends Upcoming | Holding>(line: L, ctx: PageEntryContext): L {
  const { fallback, ...rest } = line
  return (fallback?.length ? { ...rest, lang: { name: ctx.tag } } : rest) as L
}

function entryOf(item: BundleItem, brick: string, ctx: PageEntryContext, resolve: boolean): PageEntry {
  const def = ctx.schema.bricks[brick]
  const { fallback, oldUrls: _oldUrls, upcoming, holding, ...rest } = item
  const entry: PageEntry = {
    ...rest,
    data: def ? dataOf(def.fields, item.data, ctx, resolve) : item.data,
    lang: Object.fromEntries(fallback.map((path) => [path, ctx.tag])),
    ...(upcoming ? { upcoming: upcoming.map((u) => lineOf(u, ctx)) } : {}),
    ...(holding ? { holding: holding.map((h) => lineOf(h, ctx)) } : {}),
  }
  if (def?.kind === 'collection' && def.route) entry.url = item.urls?.[ctx.bundle.locale] ?? item.urls?.[ctx.bundle.mainLocale]
  return entry
}

/** A collection item as a page reads it: references resolved one level deep, `lang`, `url` on a routed brick. */
export function pageEntry(item: BundleItem, brick: string, ctx: PageEntryContext): PageEntry {
  return entryOf(item, brick, ctx, true)
}

/** A single as a page reads it: its brick key as `id`, references resolved one level deep, `lang`. */
export function pageSingle(value: { data: Record<string, unknown>; fallback: string[]; upcoming?: Upcoming[]; holding?: Holding[] }, brick: string, ctx: PageEntryContext): PageEntry {
  const { kind: _kind, ...rest } = value as typeof value & { kind?: string }
  return entryOf({ ...rest, id: brick }, brick, ctx, true)
}
