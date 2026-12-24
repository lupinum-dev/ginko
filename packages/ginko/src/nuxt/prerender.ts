// The routes `nuxt generate` must write for a Git-only site (pure, so it is unit tested without Nuxt).
import type { Bundle, Locale, Schema, SiteInput } from '../core/index.ts'

/** The `.md` twin of a page path, as the markdown middleware answers it (`/` is `/index.md`). */
export function markdownTwin(path: string): string {
  return path === '/' ? '/index.md' : `${path.replace(/\/+$/, '')}.md`
}

/**
 * Every route a static host must serve: the pages, the entry pages and their `.md` twins, the generated
 * documents, and the JSON the client plugin and the search load. `trees` holds the paths of the
 * markdown tree routes (keys of the `#ginko/files-md` template), `feeds` the RSS feed addresses (`feedRoutes`).
 */
export function prerenderRoutes(
  schema: Pick<Schema, 'pages' | 'locales'>,
  bundles: Partial<Record<string, Bundle>>,
  trees: Iterable<string>,
  served: { robots: boolean, sitemap: boolean, llms: boolean, llmsFull: boolean, markdown: boolean },
  feeds: Iterable<string> = [],
): string[] {
  const routes = new Set<string>()
  for (const paths of Object.values(schema.pages)) for (const path of Object.values(paths)) if (path) routes.add(path)
  for (const bundle of Object.values(bundles)) {
    if (!bundle) continue
    for (const brick of Object.values(bundle.bricks)) {
      if (brick.kind !== 'collection') continue
      for (const item of brick.items) {
        const url = item.urls?.[bundle.locale]
        if (!url) continue
        routes.add(url)
        if (served.markdown) routes.add(markdownTwin(url))
      }
    }
  }
  if (served.sitemap) routes.add('/sitemap.xml')
  if (served.robots) routes.add('/robots.txt')
  if (served.llms) routes.add('/llms.txt')
  if (served.llmsFull) routes.add('/llms-full.txt')
  for (const locale of schema.locales) {
    routes.add(`/__ginko/files/${locale}.json`)
    routes.add(`/__ginko/search/${locale}.json`)
  }
  for (const tree of trees) routes.add(tree)
  for (const feed of feeds) routes.add(feed)
  return [...routes]
}

/** The feed addresses of the site config's `feeds` (resolved by `defineSite`), each with its collection, language and fields. */
export function feedRoutes(site: Pick<SiteInput, 'feeds'>) {
  const routes: Record<string, { brick: string; locale: Locale; title: string; date: string; description?: string; authors?: string }> = {}
  for (const [brick, { paths, ...fields }] of Object.entries(site.feeds ?? {})) {
    for (const [locale, path] of Object.entries(paths) as [Locale, string | undefined][]) if (path) routes[path] = { brick, locale, ...fields }
  }
  return routes
}
