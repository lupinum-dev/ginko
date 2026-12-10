<script setup lang="ts">
// The docs navigation on phones when a site's layout holds the docs (in the layer's own frame the header menu has it):
// a sheet from the start edge. A native modal dialog: focus stays inside, Escape and a tap beside it close it, and the
// page behind cannot be reached. It closes on navigation and when the window grows to the sidebar width.
// A section tab is the exception: it opens the first page of its section, and the reader goes on to pick a page from
// its list, so the sheet stays open on that page.
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const route = useRoute()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const wide = import.meta.client ? matchMedia('(min-width: 64rem)') : undefined
const onWide = () => { if (wide?.matches) open.value = false }
// The page a tab of the sheet leads to. Page state, because a docs page (doc.vue) is built anew on every page change
// and this sheet with it: the sheet of that page opens by itself, without the opening animation.
const tabPage = useState<string | undefined>('docs-nav-sheet-tab-page', () => undefined)
const resumed = ref(false)

// Every click in the sheet says where it leads: to a tab's page, or (a page link, the close button) not.
function onClick(event: MouseEvent) {
  const tab = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('.docs-tabs a, .docs-tabs-menu a') : null
  tabPage.value = tab?.pathname
}
function onClose() {
  open.value = false
  tabPage.value = undefined
}

watch(open, (value) => {
  if (value) {
    dialog.value?.showModal()
    wide?.addEventListener('change', onWide)
  } else {
    dialog.value?.close()
    wide?.removeEventListener('change', onWide)
  }
})
// For a page that stays while the address changes (a site's own page in <DocsShell>).
watch(() => route.fullPath, () => { if (route.path !== tabPage.value) open.value = false })
onMounted(async () => {
  if (route.path !== tabPage.value) return
  resumed.value = true
  open.value = true
  // The keyboard stays on the tab (showModal would put it on the close button).
  await nextTick()
  dialog.value?.querySelector<HTMLElement>('.docs-tabs [aria-current], .docs-tabs-menu > button')?.focus()
})
onBeforeUnmount(() => wide?.removeEventListener('change', onWide))
</script>

<template>
  <dialog
    ref="dialog" class="docs-nav-sheet" :class="{ 'docs-nav-sheet-resumed': resumed }" :aria-label="t('docs.nav')"
    @close="onClose" @click="onClick" @click.self="open = false"
  >
    <div class="docs-nav-sheet-head">
      <p>{{ t('docs.contents') }}</p>
      <button type="button" class="docs-icon-button" :aria-label="t('docs.close')" @click="open = false">
        <DocsIcon name="lucide:x" class="docs-icon" />
      </button>
    </div>
    <div class="docs-nav-sheet-body">
      <DocsSidebar />
    </div>
  </dialog>
</template>
