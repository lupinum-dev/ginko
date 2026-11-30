// What is docs-specific on top of Ginko's navigation: the tree comes from `useGinkoNav`, the
// breadcrumb chain from `useGinkoBreadcrumbs`; this adds tabs and sections from the entries' fields.
import { labelOf, navTabs } from '@lupinum/ginko/internal'
import { docView } from '../../shared/docsCollections'
import { enrichNav, type DocNode, type DocTab } from '../lib/docsNav'

/** One docs collection: `brick` is its key, by default the current page's collection (useDocsBrick). */
export function useDocs(brick: string = useDocsBrick()) {
  const key = brick as 'docs'
  const collection = useDocsCollections().find((c) => c.key === key)
  const names = collection?.names ?? { title: 'title', body: 'body' }
  const items = useGinko(key)
  const tree = useGinkoNav([key])
  const chain = useGinkoBreadcrumbs([key])

  // Ginko's nodes carry title and path; badge, icon, section and tab live on the entry, read through the names of the
  // collection's model (rules: enrichNav).
  const byId = computed(() => new Map(items.value.items.map((d) => [d.id, docView(names, d.data)])))
  const nodes = computed<DocNode[]>(() => enrichNav(tree.value, (id) => byId.value.get(id)))

  const tabs = computed<DocTab[]>(() => {
    const out = new Map<string, DocTab>()
    for (const n of nodes.value) if (n.tab && !out.has(n.tab)) out.set(n.tab, { title: n.tab, path: n.path })
    return out.size > 1 ? [...out.values()] : []
  })
  const activeTab = computed(() => (tabs.value.length ? nodes.value.find((n) => n.path === chain.value[0]?.path)?.tab ?? tabs.value[0]!.title : undefined))

  // Roots of the active tab, grouped by `section` (a section is a run of neighbours with the same one; rule: navTabs).
  const sections = computed(() => {
    const all = navTabs(nodes.value)
    return (all.find((t) => t.title === activeTab.value) ?? all[0]!).sections
  })

  // Tab (when tabs are shown), then the parent chain down to this page.
  const crumbs = computed<{ title: string; path: string }[]>(() => {
    const tab = tabs.value.find((t) => t.title === activeTab.value)
    const short = (id: string | undefined) => (id ? byId.value.get(id)?.navTitle : undefined)
    return [...(tab ? [tab] : []), ...chain.value.map(({ id, title, path }) => ({ title: short(id) || title, path }))]
  })

  /** The first page of the collection in this language: where its address (and `/` without a start page) lead. */
  const first = computed(() => nodes.value[0]?.path)

  /** Where the collection lives in this language (its line in `entries` of the site file), e.g. `/de/docs`. */
  const { t, localePath } = useI18n()
  const locale = useGinkoLocale()
  const { mainLocale } = useGinkoSite()
  const mainBase = collection?.base ?? '/docs'
  const base = computed(() => localePath(mainBase))

  /**
   * The collection's name for visitors: with one collection the layer's word ("Docs"), with several the brick's label
   * in the reader's language, so the header and the search tell them apart.
   */
  const several = useDocsCollections().length > 1
  const label = computed(() => (several && collection ? labelOf(collection.label, locale.value, mainLocale) : t('docs.docs')))

  return { key, names, nodes, tabs, activeTab, sections, crumbs, first, base, mainBase, label }
}
