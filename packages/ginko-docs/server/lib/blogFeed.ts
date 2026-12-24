// The blog feed of one language, read from the build-time file bundle (what /__ginko/files/<locale>.json serves).
// Only file blogs have a feed: posts that live on the platform are not in that bundle.
import { createError, useRuntimeConfig, type RequestEvent } from 'nuxt/server'
import schema from '#ginko/schema'
import fileBundles from '#ginko/files'
import locales from '#ginko/locales'
import type { Brick } from '@lupinum/ginko'
import { shownOn, todayIn } from '@lupinum/ginko/internal'
import { rssXml } from '@lupinum/ginko/patterns'

export function serveBlogFeed(event: RequestEvent, locale: string) {
  const config = useRuntimeConfig().public.ginko as { name: string; url: string; locales: string[]; timeZone: string; seo: { description?: string } }
  const bundle = config.locales.includes(locale) ? fileBundles[locale as keyof typeof fileBundles] : undefined
  const posts = bundle?.bricks.posts
  const def = schema.bricks.posts as Brick | undefined
  if (!bundle || posts?.kind !== 'collection' || def?.kind !== 'collection') throw createError({ statusCode: 404, statusMessage: 'No blog' })

  const base = config.url.replace(/\/$/, '')
  const authors = bundle.bricks.authors?.kind === 'collection' ? bundle.bricks.authors.items : []
  const today = todayIn(config.timeZone)
  const route = def.route?.[locale as keyof typeof def.route]
  if (!route) throw createError({ statusCode: 404, statusMessage: 'No blog' })
  const items = posts.items.filter((p) => p.urls?.[bundle.locale] && shownOn(def, p.data, today, schema.week)).map((p) => ({
    title: String(p.data.title),
    link: base + p.urls![bundle.locale],
    description: typeof p.data.description === 'string' ? p.data.description : undefined,
    date: String(p.data.date),
    authors: ((p.data.authors as string[] | undefined) ?? []).flatMap((id) => authors.find((a) => a.id === id)?.data.name ?? []).map(String),
  }))
  const page = base + route.replace('/[slug]', '')
  // RSS <language> is the BCP 47 tag of the locale (`languages` in the config), like the page head.
  const language = locales.locales.find((l) => l.code === locale)?.language ?? locale
  event.res.headers.set('content-type', 'application/rss+xml; charset=utf-8')
  return rssXml({ title: `${config.name} Blog`, link: page, self: `${page}/rss.xml`, description: config.seo.description ?? `${config.name} Blog`, language, items })
}
