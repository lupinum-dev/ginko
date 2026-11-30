// Registers the layer's pages and feeds from the site's Ginko config, so every address has one source (the bricks' routes)
// and a site that embeds the docs gets only the pages it has content for. A page the site defines itself wins.
import { addServerHandler, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
import type { NuxtModule } from 'nuxt/schema'
import { docsCollections } from '../shared/docsCollections.ts'
import { layerRoutes, type SiteOptions } from '../shared/layerRoutes.ts'
import { BLOG_PATH, CHANGELOG_PATH } from '../shared/paths.ts'

// Typed here so the build can write its declaration without naming @nuxt/schema's internal path.
const docsPages: NuxtModule = defineNuxtModule({
  meta: { name: '@lupinum/ginko-docs/pages' },
  setup(_options, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useLogger('ginko-docs')
    // The site's ginko.config.ts, passed to the Ginko module as `ginko` in nuxt.config.ts.
    const site = (nuxt.options as { ginko?: SiteOptions }).ginko
    // The addresses follow from the site config alone, so they are set here, before Nuxt writes the runtime config.
    // The app links to them, whoever serves the page (the layer or the site's own page).
    const { addresses, docs } = layerRoutes(site, [])
    nuxt.options.runtimeConfig.public.ginkoDocs = { blog: addresses.blog ?? '', changelog: addresses.changelog ?? '' }
    // The browser's schema has no labels (core's appSchema), so the names of several docs collections (header, search)
    // come from here, by brick key; with one collection the layer says "Docs" and needs none.
    const collections = docsCollections(site?.bricks, site?.locales?.[0] ?? '')
    const labels = collections.length > 1 ? Object.fromEntries(collections.map((c) => [c.key, c.label])) : {}
    const template = addTemplate({ filename: 'docs-labels.mjs', write: true, getContents: () => `export default ${JSON.stringify(labels)}\n` })
    nuxt.options.alias['#docs-labels'] = template.dst
    addTypeTemplate({
      filename: 'types/docs-labels.d.ts',
      getContents: () => `declare module '#docs-labels' {\n  const labels: Record<string, string | Record<string, string>>\n  export default labels\n}\n`,
    })
    if (site?.bricks && !docs.length) logger.warn('ginko.config.ts has no docs collection, so the layer adds no docs pages. Fix: add `docs: docsCollection()` to `bricks` and `docs: \'/docs/[slug]\'` to `entries`.')
    // The blog feeds are registered here, in setup: Nitro copies the server handlers when it starts, and a handler added
    // later is missing from the build. Nuxt resolves the pages before that only for a site without an `app/pages` folder.
    const feeds = addresses.blog
      ? [
          { route: `${addresses.blog}/rss.xml`, handler: resolve('../server/feeds/blog.get') },
          { route: `/:locale${addresses.blog}/rss.xml`, handler: resolve('../server/feeds/blog-locale.get') },
        ]
      : []
    for (const feed of feeds) addServerHandler({ ...feed, method: 'get' })
    // A blog page of the site's own wins, and then its feed too (or none): the layer's handlers leave Nitro's list
    // before it bundles, which is always after the pages are resolved.
    let siteHasBlog = false
    nuxt.hook('nitro:build:before', (nitro) => {
      if (!siteHasBlog) return
      const ours = new Set(feeds.map((feed) => feed.handler))
      nitro.options.handlers = nitro.options.handlers.filter((h) => !ours.has(h.handler))
    })
    let announced = false
    // `pages:resolved`, not `pages:extend`: it runs after every `pages:extend` hook (the templates' page-paths module has
    // given each page its address by then), so "the site has a page there" is decided on the final list. Dev runs it on
    // every page change; the pages are added each time, the feed decision and warnings once.
    nuxt.hook('pages:resolved', (pages) => {
      const r = layerRoutes(site, pages)
      for (const page of r.pages) pages.push({ ...page, file: resolve(`../app/docs-pages/${page.file}`) })
      if (announced) return
      announced = true
      siteHasBlog = !!addresses.blog && !r.blog
      if (r.blog) {
        // The list pages work without an entry in `pages`, but the sitemap and the static build only know pages listed there.
        if (!site?.pages?.blog) logger.warn(`The layer adds the blog at ${r.blog} but the site has no \`blog: '${BLOG_PATH}'\` in \`pages\`: the blog list is missing from the sitemap and the static build.`)
      }
      if (r.changelog && !site?.pages?.changelog) logger.warn(`The layer adds the changelog at ${r.changelog} but the site has no \`changelog: '${CHANGELOG_PATH}'\` in \`pages\`: it is missing from the sitemap and the static build.`)
      for (const brick of r.noAddress)
        logger.warn(brick === 'changelog'
          ? `The changelog brick has no address: add \`changelog: '${CHANGELOG_PATH}'\` to \`pages\`. No changelog page is added.`
          : `The posts brick has no page for the main language: add \`posts: '${BLOG_PATH}/[slug]'\` to \`entries\`. The layer adds no blog page.`)
    })
  },
})

export default docsPages
