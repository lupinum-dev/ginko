// The site's docs collections (shared/docsCollections.ts: every collection with a tree, a text and an address, in the
// order of the site file) and the one of the current page.
import labels from '#docs-labels'
import schema from '#ginko/schema'
import { labelOf } from '@lupinum/ginko/internal'
import { docsCollections, type DocsCollection } from '../../shared/docsCollections'

export function useDocsCollections(): DocsCollection[] {
  // The browser's schema carries no labels; the page module writes them when the site has several collections.
  return docsCollections(schema.bricks, useGinkoSite().mainLocale).map((c) => ({ ...c, label: labels[c.key] ?? c.label }))
}

/**
 * A collection's name for visitors (header link, search area, the 404 button): with one collection the layer's word
 * ("Docs"), with several the brick's label in the reader's language, so they can be told apart.
 */
export function useDocsLabel(): (collection: DocsCollection | undefined) => string {
  const { t } = useI18n()
  const locale = useGinkoLocale()
  const { mainLocale } = useGinkoSite()
  const several = useDocsCollections().length > 1
  return (collection) => (several && collection ? labelOf(collection.label, locale.value, mainLocale) : t('docs.docs'))
}

/**
 * The key of the current page's docs collection: the layer's docs pages carry it in their route meta
 * (shared/layerRoutes.ts). A page that is no docs page (the start page, the blog, a 404) gets the first collection.
 * Typed as `docs`: the layer reads every collection through the names of its model, and cannot know the keys at
 * compile time.
 */
export function useDocsBrick() {
  const key = useRoute().meta.docsBrick
  return (typeof key === 'string' ? key : useDocsCollections()[0]?.key ?? 'docs') as 'docs'
}
