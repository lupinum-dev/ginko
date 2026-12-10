/// <reference path="../schema.d.ts" />
// The RSS feeds of the site config's `feeds` table: one handler, registered by module.ts for each feed address in each
// language. Items come from `getGinkoItems`, so file bricks and platform bricks give the same feed.
import { createError, defineEventHandler, getRequestURL, serverFetch, useRuntimeConfig } from 'nuxt/server'
import feeds from '#ginko/feeds'
import schema from '#ginko/schema'
import { labelOf, plainText, rssXml, type Brick, type CollectionBrick, type Locale, type MarkdownTree, type MarkdownValue, type PageEntry } from '../../../internal.ts'
import type { GinkoPublicConfig } from '../shared.ts'
import { getGinkoItems } from './items.ts'

/** A feed address as module.ts registers it: the collection, the language and the fields an item reads. */
export interface FeedRoute { brick: string; locale: Locale; title: string; date: string; description?: string; authors?: string }

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

export default defineEventHandler(async (event) => {
  const path = getRequestURL(event).pathname
  const feed = (feeds as Record<string, FeedRoute | undefined>)[path]
  const brick = feed && schema.bricks[feed.brick] as Brick | undefined
  if (!feed || brick?.kind !== 'collection') throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const config = useRuntimeConfig().public.ginko as GinkoPublicConfig
  const origin = config.url.replace(/\/$/, '')
  // The feed's folder: `/news/rss.xml` belongs to `/news`. An entry without its own page links there, to its name.
  const folder = path.slice(0, path.lastIndexOf('/')) || '/'
  const entries = await getGinkoItems(event, feed.brick, feed.locale)
  const authorName = authorNameOf(brick, feed)
  // Markdown gives its summary (the text before `<!-- more -->`); a platform text arrives as a reference and is loaded
  // from the site, in-process, as a page loads it.
  const descriptionOf = async (value: unknown) => {
    if (typeof value === 'string') return oneLine(value)
    if (!value || typeof value !== 'object') return ''
    const markdown = value as MarkdownValue
    const tree = 'nodes' in markdown ? markdown : (await (await serverFetch(event, markdown.ref)).json()) as MarkdownTree
    return tree.summary ? oneLine(plainText(tree.summary)) : ''
  }
  const items = await Promise.all(entries.map(async (entry) => ({
    title: String(entry.data[feed.title] ?? ''),
    link: entry.url ? `${origin}${entry.url}` : `${origin}${folder === '/' ? '' : folder}#${entry.id.slice(entry.id.indexOf('/') + 1)}`,
    description: (feed.description && await descriptionOf(entry.data[feed.description])) || undefined,
    date: String(entry.data[feed.date]),
    authors: feed.authors ? targets(entry.data[feed.authors]).flatMap((person) => authorName(person) || []) : [],
  })))
  const title = `${config.name}: ${labelOf(brick.label, feed.locale, config.mainLocale)}`
  event.res.headers.set('content-type', 'application/rss+xml; charset=utf-8')
  return rssXml({
    title,
    link: `${origin}${folder === '/' ? '/' : folder}`,
    self: `${origin}${path}`,
    // `seo.description` is one text, in the main language: a feed of another language says its name instead.
    description: (feed.locale === config.mainLocale && config.seo.description) || title,
    language: config.languages[feed.locale] ?? feed.locale,
    items,
  })
})

/** The entries of a resolved reference field: one entry, a list of them, or none (a target not shown is absent). */
const targets = (value: unknown): PageEntry[] => (Array.isArray(value) ? value : value ? [value] : []).filter((target): target is PageEntry => typeof target === 'object' && target !== null)

/** The name of an entry the `authors` ref field names: the value of its brick's `listing.title`. */
function authorNameOf(brick: CollectionBrick, feed: FeedRoute): (person: PageEntry) => string {
  const field = feed.authors ? brick.fields[feed.authors] : undefined
  const target = field?.type === 'ref' ? schema.bricks[field.to] as Brick | undefined : undefined
  if (target?.kind !== 'collection') return () => ''
  return (person) => String(person.data[target.listing.title] ?? '')
}
