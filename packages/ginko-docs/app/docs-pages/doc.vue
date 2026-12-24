<script setup lang="ts">
const route = useRoute()
// The page of the route's collection; its text is the field its model names (`body` for docsCollection).
const { key, names } = await useDocs()
const doc = await useGinkoEntry(key, () => route.params.slug)
// The toc comes with the text (page state holds only its ref); the same request as the page's <GinkoMarkdown>.
const tree = await useGinkoMarkdown(() => doc.value.data[names.body as 'body'])
const toc = computed(() => tree.value?.toc?.links ?? [])
</script>

<template>
  <DocsShell>
    <template v-if="toc.length" #bar>
      <DocsToc :links="toc" variant="menu" />
    </template>
    <DocsPage :doc="doc" />
  </DocsShell>
</template>
