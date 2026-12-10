// Synced from templates/_features/site/app/composables/usePageSeo.ts by `pnpm templates sync`. Edit the source, not this copy.
import { breadcrumbJsonLd } from '@lupinum/ginko'
import { siteJsonLd } from '@lupinum/ginko/patterns'

export interface PageSeoInput {
  title?: string
  description?: string
  image?: GinkoSeoInput['image']
  /** The home page: the organisation from the `site` brick instead of WebPage and BreadcrumbList. */
  home?: boolean
  /** Home page: more properties of the organisation, which win over those from content/site.md (a subtype such as
   *  `Restaurant`, opening hours, a menu). */
  organization?: Record<string, unknown>
  /** Keeps the page out of search engines (a print version). */
  noindex?: boolean
  /** More JSON-LD for this page, for example a FAQPage. */
  jsonLd?: Record<string, unknown>[]
}

/**
 * Title, description, share card and JSON-LD of a page (useGinkoSeo). The home page describes the organisation
 * (Organization, LocalBusiness or NGO from app.config.ts, with address and contact from content/site.md and the
 * country from ginko.config.ts); every other page is a WebPage with a BreadcrumbList from home to itself. Awaited:
 * `await usePageSeo(() => ({ … }))`.
 */
export async function usePageSeo(input: () => PageSeoInput) {
  const config = useSiteAppConfig()
  const { name, url } = useGinkoSite()
  const route = useRoute()
  const path = useGinkoPath()
  const { t, language } = useI18n('site')
  const absolute = (p: string) => new URL(p, url).href
  // useGinkoSeo (useHead) belongs to the page's setup, before any `await`: after one, a plain composable has no Nuxt
  // context on the server, and a head entry made there would outlive the page. The `site` brick arrives with the read
  // awaited at the end; the head follows it (the server renders the head after setup, so it has the organisation).
  const reading = useGinko('site')
  const site = shallowRef<Awaited<typeof reading>>()
  useGinkoSeo(() => {
    const page = input()
    const own = page.jsonLd ?? []
    if (page.home) {
      const data = site.value?.value.data
      const organization = data && siteJsonLd(data, {
        name,
        url,
        type: config.organization,
        logo: config.logo ? absolute(config.logo.src) : undefined,
        sameAs: config.socials.map((social) => social.url),
      })
      return { title: page.title, description: page.description, image: page.image, noindex: page.noindex, jsonLd: organization ? [{ ...organization, ...page.organization }, ...own] : own }
    }
    const webPage = { '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, url: absolute(route.path), description: page.description, inLanguage: language.value }
    const breadcrumbs = breadcrumbJsonLd([{ title: t('home'), path: path('home') }, { title: page.title ?? name, path: route.path }], url)
    return { title: page.title, description: page.description, image: page.image, noindex: page.noindex, jsonLd: [webPage, breadcrumbs, ...own] }
  })
  site.value = await reading
}
