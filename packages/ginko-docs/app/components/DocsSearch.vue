<script setup lang="ts">
// The search button of the docs, with `/` and Ctrl/⌘ K. The dialog (DocsSearchDialog) is a chunk of its own, mounted on
// the first open; until then the page carries only this button (R5: the search loads its code when opened).
// `shortcut` (default true): `/` and Ctrl/⌘ K open this search. A second trigger on the same page sets it to false.
const { shortcut = true } = defineProps<{ shortcut?: boolean }>()
const { t } = useI18n()
const mac = ref(true)
const wanted = ref(false)
const dialog = useTemplateRef<{ open: () => void }>('dialog')
function open() {
  if (dialog.value) dialog.value.open()
  else wanted.value = true
}

function onKey(e: KeyboardEvent) {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement)?.isContentEditable
  if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
    e.preventDefault()
    open()
  }
}
onMounted(() => {
  mac.value = /Mac|iPhone|iPad/.test(navigator.platform)
  if (shortcut) window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <button type="button" class="docs-search-trigger" :aria-label="t('docs.search')" @click="open">
    <DocsIcon name="lucide:search" class="docs-icon" />
    <span class="docs-search-label">{{ t('docs.searchPlaceholder') }}</span>
    <kbd class="docs-kbd">{{ mac ? '⌘' : 'Ctrl' }} K</kbd>
  </button>
  <LazyDocsSearchDialog v-if="wanted" ref="dialog" />
</template>
