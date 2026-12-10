/// <reference path="../schema.d.ts" />
// `getGinkoItems` for a site's own server routes (a feed, a calendar file): the entries a page would list, read on the
// server, for file bricks and platform bricks alike.
import { createError, useRuntimeConfig, type RequestEvent } from 'nuxt/server'
import schema from '#ginko/schema'
import { pageEntry, type Brick, type Locale, type PageEntry } from '../../../internal.ts'
import type { GinkoPublicConfig } from '../shared.ts'
import { loadServerBundles } from './bundles.ts'

/** An entry as `getGinkoItems` returns it, the shape a page reads: `url` is its path in the requested language (collections with a route). */
export type GinkoServerItem = PageEntry

/**
 * The visible entries of collection `brick` in `locale` (default: the main language), in the collection's order, as
 * `useGinko(brick).items` has them on a page: drafts and entries that ended are left out, references are the entries
 * they point to (one level deep), `lang` names the texts in the main language. Throws a 404
 * for a language the site does not have or a key that is no collection, and a 503 when the platform cannot be reached.
 */
export async function getGinkoItems(event: RequestEvent, brick: string, locale?: string): Promise<GinkoServerItem[]> {
  const config = useRuntimeConfig().public.ginko as GinkoPublicConfig
  const code = (locale ?? config.mainLocale) as Locale
  const def = schema.bricks[brick] as Brick | undefined
  if (!config.locales.includes(code) || def?.kind !== 'collection') throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const bundle = (await loadServerBundles(event, config, [code]))[code]
  const value = bundle?.bricks[brick]
  if (!bundle || value?.kind !== 'collection') return []
  const ctx = { bundle, schema, tag: config.languages[config.mainLocale] ?? config.mainLocale }
  return value.items.map((item) => pageEntry(item, brick, ctx))
}
