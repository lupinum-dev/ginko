<script setup lang="ts">
import { markdownComponents } from '../lib/markdownComponents'
// The changelog: one page, one section per release, newest first (the collection's order). Each release is anchored by
// its entry's name, the part of its id after the slash (`changelog/v4-6-0` → `#v4-6-0`), as the feed links it.
const { t, language } = useI18n()
const blog = useDocsBlog()
const entries = await blog.changelog()
const anchor = (id: string) => id.slice(id.indexOf('/') + 1)
// A list page: CollectionPage JSON-LD, so search engines read it as the index of its entries.
const site = useGinkoSite()
const route = useRoute()
useGinkoSeo(() => ({
  title: t('docs.changelog'),
  description: t('docs.changelogLead'),
  jsonLd: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: t('docs.changelog'), url: new URL(route.path, site.url).href, inLanguage: language.value }],
}))
</script>

<template>
  <div class="docs-blog">
    <div class="docs-blog-panel">
      <header class="docs-blog-head">
        <h1>{{ t('docs.changelog') }}</h1>
      </header>
      <p v-if="!entries.items.length" class="docs-meta">{{ t('docs.changelogEmpty') }}</p>
      <section v-for="entry in entries.items" :id="anchor(entry.id)" :key="entry.id" v-ginko="entry" class="docs-release">
        <div class="docs-release-meta">
          <h2><a :href="`#${anchor(entry.id)}`">{{ entry.data.version }}</a></h2>
          <p class="docs-meta"><time :datetime="entry.data.date">{{ blog.formatDate(entry.data.date) }}</time></p>
        </div>
        <GinkoMarkdown :value="entry.data.body" :components="markdownComponents" :id-prefix="anchor(entry.id)" class="docs-prose" :lang="entry.lang.body" />
      </section>
    </div>
  </div>
</template>
