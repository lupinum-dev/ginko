// Types of the entries the layer's pages read (docs pages, blog, changelog). Kept out of `composables/` so that they are
// not auto-imported into the host app.
import type { ItemOf } from '@lupinum/ginko'
import type { blogCollections, changelogCollection, docsCollection } from '@lupinum/ginko-docs/config'

/** A docs page as the readers give it. Its references are resolved, but the layer cannot name the site's bricks (a
 *  page's `parent` points to its own collection, whatever its key), so their entries are `unknown` here. */
export type DocEntry = ItemOf<ReturnType<typeof docsCollection>['fields'], boolean, Record<string, unknown>>

type Blog = ReturnType<typeof blogCollections>
export type Author = ItemOf<Blog['authors']['fields']>
/** A post as pages read it: its `authors` are the author entries. */
export type Post = ItemOf<Blog['posts']['fields'], boolean, { authors: Author }> & { url?: string }
export type ChangelogEntry = ItemOf<ReturnType<typeof changelogCollection>['fields']>
