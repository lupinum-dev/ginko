// The site's docs collections (shared/docsCollections.ts: every collection with a tree, a text and an address, in the
// order of the site file) and the one of the current page.
import schema from '#ginko/schema'
import { docsCollections, type DocsCollection } from '../../shared/docsCollections'

export function useDocsCollections(): DocsCollection[] {
  return docsCollections(schema.bricks, useGinkoSite().mainLocale)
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
