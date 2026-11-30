// The areas of the search dialog's hits (one per docs collection, the blog, the changelog). Pure, so the rule has a test.

/** An area of the search: hits under `base` (main language, without the language prefix) sit under `label`. */
export interface SearchArea { base: string; label: string }

/**
 * The area of a hit's URL: the one whose base address holds it, the longest base first (`/docs/api` before `/docs`).
 * `locale` is the reader's language; its prefix is removed before the match. Undefined when no area holds it.
 */
export function searchAreaOf(url: string, locale: string, areas: readonly SearchArea[]): SearchArea | undefined {
  const local = url.startsWith(`/${locale}/`) ? url.slice(locale.length + 1) : url
  const path = local.split(/[#?]/)[0]!
  return [...areas].sort((a, b) => b.base.length - a.base.length).find((area) => path === area.base || path.startsWith(`${area.base}/`))
}
