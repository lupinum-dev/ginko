<script setup lang="ts">
import { legalPages, type LegalKey } from '../../utils/site'


// AGB, AVV, privacy and imprint: written by hand in every language (translate: 'manual'). A language without
// its own text shows the main language's text, marked with its `lang`.
const props = defineProps<{ field: LegalKey }>()
const { labels } = useSite()
const page = legalPages[props.field]
usePageSeo(page)
const legal = await useGinko('legal')
</script>

<template>
  <div class="wrap page-body">
    <h1 class="page-title">{{ labels.pages[page].title }}</h1>
    <GinkoMarkdown v-ginko="legal" :value="legal.data[field]" class="prose body" :lang="legal.lang[field]" />
  </div>
</template>

<style scoped>
.body { margin-top: 28px; }
</style>
