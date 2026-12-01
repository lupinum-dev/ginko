import { useDocs } from '../composables/useDocs'

/**
 * Leads to the first page of the current page's docs collection in this language (the first collection on a page that
 * is no docs page, such as `/`). A collection without any page yet gets a 404 instead: a redirect to `/` would loop,
 * because `/` leads here when the site has no start page.
 */
export async function toFirstDoc() {
  const docs = await useDocs()
  const first = docs.first.value
  if (!first) throw createError({ statusCode: 404, statusMessage: `No docs page yet: add a Markdown file to content/${docs.key}/.` })
  return navigateTo(first, { redirectCode: 302 })
}
