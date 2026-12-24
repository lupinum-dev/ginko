// The site's Nuxt pages and the paths of ginko.config.ts, both ways (pure, so it is unit tested): the address of each Vue
// page per language from ginko.config.ts, and the build-time check for paths no page serves.
import type { Schema } from '../core/index.ts'

type Paths = Pick<Schema, 'locales' | 'pages' | 'bricks'>

/** `/news/:slug()` (Nuxt) ↔ `/news/[slug]` (ginko.config.ts). */
export const toConfigPath = (path: string) => path.replace(/:(\w+)\(\)/g, '[$1]')
export const toNuxtPath = (path: string) => path.replace(/\[(\w+)\]/g, ':$1()')

/**
 * The path of a page file (`/news/[slug]`, without a language prefix) per language, also without the prefix, or
 * undefined when ginko.config.ts gives it none: the page then answers at its file path in the main language and with the
 * prefix in the others. So a page and its links never disagree, and a page file keeps its name in every site:
 *   1. a path of `pages` or of a brick `route` that is the file path in one of the languages: its paths in all of them
 *      (`menu.vue` and `pages.menu: { en: '/menu', de: '/speisekarte' }`);
 *   2. else a key of `pages` named like the file's first folder (`news/[slug].vue` and `pages.news`): that page's path
 *      per language, followed by the rest of the file path (`/de/aktuelles/[slug]`).
 * A page whose `definePageMeta` sets `i18n` keeps its own paths (the module skips it).
 */
export function pagePaths(schema: Paths, file: string): Record<string, string> | undefined {
  const [main] = schema.locales
  /** A configured path without its language prefix: `/de/aktuelles` → `/aktuelles`. */
  const bare = (locale: string, path: string) => {
    if (locale === main) return path
    if (path === `/${locale}`) return '/'
    return path.startsWith(`/${locale}/`) ? path.slice(locale.length + 1) : path
  }
  const routes = Object.values(schema.bricks).flatMap((brick) => (brick.kind === 'collection' && brick.route ? [brick.route] : []))
  const maps: Partial<Record<string, string>>[] = [...Object.values(schema.pages), ...routes]
  const exact = maps.find((map) => schema.locales.some((locale) => map[locale] !== undefined && bare(locale, map[locale]) === file))
  if (exact) return Object.fromEntries(schema.locales.flatMap((locale) => (exact[locale] ? [[locale, bare(locale, exact[locale])]] : [])))
  const [, key, ...rest] = file.split('/')
  const page: Partial<Record<string, string>> | undefined = key ? schema.pages[key] : undefined
  if (!page) return undefined
  const tail = rest.map((part) => `/${part}`).join('')
  return Object.fromEntries(schema.locales.flatMap((locale) => {
    const base = page[locale] === undefined ? undefined : bare(locale, page[locale])
    return base === undefined ? [] : [[locale, `${base === '/' ? '' : base}${tail}` || '/']]
  }))
}

/**
 * Paths from ginko.config.ts that no Nuxt page serves: a static page, or a collection route (tried
 * with a sample slug). Renaming a page file would otherwise break links and the sitemap silently.
 * Only the site's languages count: a preset's default route for another language is never served.
 */
export function unservedPaths(schema: Paths, pages: { path: string, children?: { path: string }[] }[]): string[] {
  const patterns: RegExp[] = []
  const add = (list: { path: string, children?: { path: string }[] }[], prefix: string) => {
    for (const page of list) {
      const path = page.path.startsWith('/') ? page.path : `${prefix.replace(/\/$/, '')}/${page.path}`
      // Parameters first (catch-all, optional, required), then everything else is literal.
      const source = path
        .replace(/\/:\w+\(\.\*\)\*/g, '\u0001')
        .replace(/:\w+\(\)\?|:\w+\?/g, '\u0002')
        .replace(/:\w+(\(\))?/g, '\u0003')
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\u0001/g, '(/.*)?').replace(/\u0002/g, '[^/]*').replace(/\u0003/g, '[^/]+')
      patterns.push(new RegExp(`^${source}/?$`))
      if (page.children) add(page.children, path)
    }
  }
  add(pages, '')
  const served = (path: string) => patterns.some((pattern) => pattern.test(path))
  const warnings: string[] = []
  const ours = (locale: string) => schema.locales.includes(locale)
  for (const [key, paths] of Object.entries(schema.pages)) {
    for (const [locale, path] of Object.entries(paths)) if (path && ours(locale) && !served(path)) warnings.push(`pages.${key}.${locale}: no page at “${path}”. Fix: create the page or change the path in ginko.config.ts.`)
  }
  for (const [key, brick] of Object.entries(schema.bricks)) {
    if (brick.kind !== 'collection' || !brick.route) continue
    for (const [locale, route] of Object.entries(brick.route)) if (route && ours(locale) && !served(route.replace('[slug]', 'beispiel'))) warnings.push(`${key}.route.${locale}: no page at “${route}”. Fix: create the page (for example pages/…/[slug].vue) or change the route.`)
  }
  return warnings
}
