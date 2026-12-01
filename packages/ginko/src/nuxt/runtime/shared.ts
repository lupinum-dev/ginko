// Runtime config and helpers without Nuxt imports, so the module's unit tests can load them.
import { markdownRequestPath, type Locale, type SiteInput, type StoredHolidays } from '../../internal.ts'

export interface GinkoPublicConfig {
  site: string; name: string; url: string; platform: string; locales: Locale[]; mainLocale: Locale; timeZone: string
  /** The language tag per locale (`languages` of the config, else the code), for formats such as facts. */
  languages: Record<string, string>
  /** `country` of the site config (ISO 3166-1), or '' when unset. */
  country: string
  /** The stored holiday calendar (`AT`, `DE`, `SG`, `none`, `custom`), or '' when the config sets neither `calendar` nor `country`. */
  holidays: StoredHolidays | ''
  /** `seo` of the site config (`useGinkoSeo` defaults). */
  seo: NonNullable<SiteInput['seo']>
  /** `agents` of the site config (llms.txt, Markdown routes). */
  agents: NonNullable<SiteInput['agents']>
  /** Which sources the site's bricks use (CONTENT.md): a site with only file bricks never asks the platform. */
  sources: { platform: boolean; files: boolean }
  /** True keeps every host of this deployment out of search, its own address included: a demo, or a site served on a
   *  preview address before its domain switch. Set per deployment with NUXT_PUBLIC_GINKO_NOINDEX=true. */
  noindex: boolean
  /** The RSS feed addresses by collection and language (`feeds` of the site config, resolved), for `useGinkoFeedPath`. */
  feeds: Record<string, Partial<Record<Locale, string>>>
}

/**
 * The page a request may ask Markdown for (docs: seo-and-agents "Addresses and headers"): `<page>.md` always
 * does; any other path is a page if an entry has that URL, also with a dot in its last segment (`/blog/v1.2`).
 * Ginko's and Nuxt's own paths are no pages.
 * Files from public/ never get here: the host serves them first.
 */
export function agentRequest(path: string): { page: string; asMarkdown: boolean } | undefined {
  if (/^\/(__ginko|_nuxt|_ginko)(\/|$)/.test(path)) return undefined
  const page = markdownRequestPath(path)
  return page === undefined ? { page: path, asMarkdown: false } : { page, asMarkdown: true }
}

/**
 * The items of a routed brick, each with `url`: its address in `locale`. An entry without a page there (listed under
 * `untranslated: 'fallback'`) links to its page in the main language `main`.
 */
export function withUrl<T extends { urls?: Partial<Record<string, string>> }>(items: T[], locale: Locale, main: Locale): (T & { url?: string })[] {
  return items.map((item) => ({ ...item, url: item.urls?.[locale] ?? item.urls?.[main] }))
}
