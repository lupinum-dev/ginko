import { useDocs } from '../composables/useDocs'

/**
 * Leads to the first page of the current page's docs collection in this language (the first collection on a page that
 * is no docs page, such as `/`). A collection without any page yet gets a 404 instead: a redirect to `/` would loop,
 * because `/` leads here when the site has no start page.
 */
export async function toFirstDoc() {
  // The Nuxt context ends at the `await` on the server; `navigateTo` needs it, so it runs in the app taken before.
  const nuxtApp = useNuxtApp()
  const docs = await useDocs()
  const first = docs.first.value
  if (!first) throw createError({ statusCode: 404, statusMessage: `No docs page yet: add a Markdown file to content/${docs.key}/.` })
  return nuxtApp.runWithContext(() => navigateTo(first, { redirectCode: 302 }))
}
