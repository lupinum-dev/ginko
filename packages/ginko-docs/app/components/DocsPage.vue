<script setup lang="ts">
import { docView } from '../../shared/docsCollections'
import { docsIssueUrl, docsPageEditUrl } from '../lib/docsPage'
import { markdownComponents } from '../lib/markdownComponents'
// One doc: breadcrumbs, title, lead and page actions, the text with the layer's Markdown components, the edit
// link and date, previous/next; the table of contents beside it (or in the docs bar, see doc.vue).
import { breadcrumbJsonLd, type ItemOf } from '@lupinum/ginko'
import { articleLd } from '@lupinum/ginko/internal'
import type { docsCollection } from '@lupinum/ginko-docs/config'

// `source` (the page's repository path) is in the bundle because this layer asks for it (hook `ginko:files`, nuxt.config.ts).
const props = defineProps<{ doc: ItemOf<ReturnType<typeof docsCollection>['fields']> & { source?: string } }>()
const { t, format, language } = useI18n()
const { crumbs, key: brick, names } = useDocs()
// The entry read through the names of its collection's model, so a tree collection made by hand shows the same way.
const view = computed(() => docView(names, props.doc.data))
const body = computed(() => props.doc.data[names.body as 'body'])
const langOf = useGinkoLang()
const neighbors = useGinkoNeighbors(brick, () => props.doc.id)
const short = (item: { data: Readonly<Record<string, unknown>> }) => {
  const v = docView(names, item.data)
  return v.navTitle || v.title
}
const site = useGinkoSite()
// The Studio link needs the platform address and the site name: internal keys of the Ginko module, read by its own layer.
const { platform, site: siteName } = useRuntimeConfig().public.ginko as { site: string, platform: string }
const route = useRoute()
useGinkoSeo(() => ({
  title: view.value.title,
  description: view.value.description,
  section: view.value.section,
  type: 'article',
  jsonLd: [
    // articleLd fixes the type to Article; docs are TechArticle.
    { ...articleLd({ title: view.value.title, url: new URL(route.path, site.url).href, description: view.value.description, modified: props.doc.updatedAt, lang: language.value }), '@type': 'TechArticle' },
    ...(crumbs.value.length > 1 ? [breadcrumbJsonLd(crumbs.value, site.url)] : []),
  ],
}))

const { repository, studioEditLink } = useAppConfig().docs ?? {}
const editUrl = computed(() => docsPageEditUrl(props.doc, { repository, studioEditLink, platform, site: siteName, brick }))
const issueUrl = computed(() => docsIssueUrl(repository, view.value.title, new URL(route.path, site.url).href))
const updated = computed(() => props.doc.updatedAt && {
  iso: props.doc.updatedAt,
  text: format.date(new Date(props.doc.updatedAt), 'long'),
})
// The toc comes with the text (page state holds only its ref); the same request as <GinkoMarkdown> below.
const tree = await useGinkoMarkdown(() => body.value)
const toc = computed(() => tree.value?.toc?.links ?? [])
const top = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
</script>

<template>
  <div class="docs-page">
    <article v-ginko="doc" class="docs-article">
      <nav v-if="crumbs.length > 1" class="docs-crumbs" :aria-label="t('docs.breadcrumb')">
        <ol>
          <li v-for="(c, i) in crumbs" :key="c.path + i">
            <DocsIcon v-if="i" name="lucide:chevron-right" class="docs-icon" />
            <span v-if="i === crumbs.length - 1" aria-current="page">{{ c.title }}</span>
            <NuxtLink v-else :to="c.path">{{ c.title }}</NuxtLink>
          </li>
        </ol>
      </nav>
      <header class="docs-page-head">
        <h1>{{ view.title }}</h1>
        <p v-if="view.description" class="docs-lead" :lang="langOf(doc, 'description')">{{ view.description }}</p>
        <DocsPageActions :path="route.path" :origin="site.url" />
      </header>
      <GinkoMarkdown :value="body" :components="markdownComponents" class="docs-prose" />
      <DocsPageEnd :doc="doc" />
      <footer>
        <div v-if="editUrl || updated" class="docs-page-foot">
          <a v-if="editUrl" :href="editUrl" target="_blank" rel="noopener"><DocsIcon name="lucide:pencil" class="docs-icon" />{{ t('docs.edit') }}</a>
          <span v-if="updated">{{ t('docs.updated') }} <time :datetime="updated.iso">{{ updated.text }}</time></span>
        </div>
        <nav v-if="neighbors.prev || neighbors.next" class="docs-pager" :aria-label="t('docs.pager')">
          <NuxtLink v-if="neighbors.prev" :to="neighbors.prev.url" rel="prev">
            <small><DocsIcon name="lucide:arrow-left" class="docs-icon" />{{ t('docs.previous') }}</small>{{ short(neighbors.prev) }}
          </NuxtLink>
          <NuxtLink v-if="neighbors.next" :to="neighbors.next.url" rel="next" class="is-next">
            <small>{{ t('docs.next') }}<DocsIcon name="lucide:arrow-right" class="docs-icon" /></small>{{ short(neighbors.next) }}
          </NuxtLink>
        </nav>
      </footer>
    </article>
    <DocsToc v-if="toc.length" :links="toc" variant="aside">
      <div class="docs-toc-more">
        <a v-if="editUrl" :href="editUrl" target="_blank" rel="noopener"><DocsIcon name="lucide:pencil" class="docs-icon" />{{ t('docs.edit') }}</a>
        <a v-if="issueUrl" :href="issueUrl" target="_blank" rel="noopener"><DocsIcon name="lucide:circle-alert" class="docs-icon" />{{ t('docs.issue') }}</a>
        <button type="button" @click="top"><DocsIcon name="lucide:arrow-up" class="docs-icon" />{{ t('docs.top') }}</button>
      </div>
    </DocsToc>
  </div>
</template>
