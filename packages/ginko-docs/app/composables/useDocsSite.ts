// The site's own links outside Markdown (app.config nav, footer and banner, the start page's links and cards): their
// texts and their addresses.
import schema from '#ginko/schema'
import { docView } from '../../shared/docsCollections'
import { docsMainPath, docsRouteLink } from '../lib/docsPage'

export function useDocsSite() {
  const { t, localePath } = useI18n()
  const collections = useDocsCollections()
  const keys = collections.map((c) => c.key)
  // One list per collection, so `$<key>.<page>` works for each of them.
  const items = Object.fromEntries(collections.map((c) => [c.key, { names: c.names, docs: useGinko(c.key as 'docs') }]))
  const locale = useGinkoLocale()
  const { mainLocale } = useGinkoSite()
  const pages = schema.pages as Record<string, Partial<Record<string, string>> | undefined>
  const routeOf = (brick: string) => (schema.bricks as Record<string, { route?: Partial<Record<string, string>> } | undefined>)[brick]?.route
  const find = {
    // A page the current language lacks leads to its main-language page.
    doc: (brick: string, ref: string) => {
      const own = items[brick]
      const found = own?.docs.value.items.find((d) => d.id === `${brick}/${ref}` || docView(own.names, d.data).slug === ref)
      return found?.url ?? docsMainPath(routeOf(brick), mainLocale, ref)
    },
    page: (key: string) => pages[key]?.[locale.value] ?? pages[key]?.[mainLocale],
  }
  return {
    /** A message key the site defines (`docs.nav.<id>`, `docs.footer.<id>`, `docs.banner.<id>`); the layer's types do not know them. */
    text: t as (key: string) => string,
    /**
     * An address in the reader's language: a route link (`$<key>.<page>` for a page of a docs collection, `$page.<key>`)
     * becomes the page's path, an internal path gets the language prefix; an absolute URL, a mail link or an anchor stays as written.
     */
    href: (raw: string) => {
      // A route link that names nothing never becomes an address: it would be a relative link to a 404.
      if (raw.startsWith('$')) return docsRouteLink(raw, find, keys) ?? localePath('/')
      return raw.startsWith('/') && !raw.startsWith('//') ? localePath(raw) : raw
    },
  }
}
