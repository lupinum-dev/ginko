<script setup lang="ts">
import { clickedTabPage } from '../lib/docsNav'
// The standalone header: brand, the site's sections (Docs, Blog, Changelog and the site's own links), search,
// language, light/dark and social links. On phones the menu button opens one full-screen menu: the
// languages as links at its top, the docs navigation (on docs pages), the site links and social links, and the
// Auto/Light/Dark switch. The light/dark button stays in the header on phones too.
// The menu is a native modal dialog, like DocsNavSheet: focus stays inside, Escape closes it, focus returns to the
// button, and the page behind cannot be reached.
const { t, localePath } = useI18n()
const cfg = useAppConfig().docs ?? {}
const title = cfg.title ?? useGinkoSite().name
// One link per docs collection, in the order of the site file (one collection: the layer's word "Docs", as before).
const [{ text, href }, ...collections] = await Promise.all([useDocsSite(), ...useDocsCollections().map((c) => useDocs(c.key))])
const blog = useDocsBlog()
const route = useRoute()

const within = (base: string | undefined) => !!base && (route.path === base || route.path.startsWith(`${base}/`))
const links = computed(() => [
  ...collections.flatMap((docs) => (docs.first.value ? [{ key: docs.key, label: docs.label.value, to: docs.first.value, active: within(docs.base.value) }] : [])),
  ...(blog.hasPosts ? [{ key: 'blog', label: t('docs.blog'), to: blog.blogPath.value, active: within(blog.blogPath.value) }] : []),
  ...(blog.hasChangelog ? [{ key: 'changelog', label: t('docs.changelog'), to: blog.changelogPath.value, active: within(blog.changelogPath.value) }] : []),
  ...(cfg.nav ?? []).map((l) => ({ key: l.id, label: text(`docs.nav.${l.id}`), to: href(l.href), active: within(href(l.href)) })),
])

// The phone menu. Where the docs navigation shows: on the docs pages only (not the blog or the start page); it is the
// navigation of the current page's collection (DocsSidebar).
const menu = ref(false)
const inDocs = computed(() => collections.some((docs) => within(docs.base.value)))
const panel = useTemplateRef<HTMLDialogElement>('panel')

// The page a section tab of the menu's docs navigation leads to: the menu stays open on that page. Every click in
// the menu sets it or clears it.
let tabPage: string | undefined
function onClick(event: MouseEvent) {
  tabPage = clickedTabPage(event)
}

// The dialog returns the focus to the button. `menu` changes at once, because the browser sends the dialog's `close`
// event later; that event counts only for the dialog on screen (after Escape), not for one that is already gone.
function close() {
  panel.value?.close()
  menu.value = false
}
const onClose = (event: Event) => { if (event.target === panel.value) menu.value = false }
const wide = import.meta.client ? matchMedia('(min-width: 64rem)') : undefined
const onWide = () => { if (wide?.matches) close() }

// While open: the page behind does not scroll.
watch(menu, async (open) => {
  document.documentElement.style.overflow = open ? 'hidden' : ''
  if (open) {
    wide?.addEventListener('change', onWide)
    await nextTick()
    panel.value?.showModal()
  } else {
    tabPage = undefined
    wide?.removeEventListener('change', onWide)
  }
})
watch(() => route.fullPath, async () => {
  if (route.path !== tabPage) return close()
  // The keyboard stays on the tabs (the list of tabs, where the chosen link stood, closes on a page change).
  await nextTick()
  panel.value?.querySelector<HTMLElement>('.docs-tabs [aria-current], .docs-tabs-menu > button')?.focus()
})
onBeforeUnmount(() => {
  document.documentElement.style.overflow = ''
  wide?.removeEventListener('change', onWide)
})
</script>

<template>
  <header class="docs-header">
    <div class="docs-header-inner">
      <NuxtLink :to="localePath('/')" class="docs-brand">
        <template v-if="cfg.logo">
          <img :class="{ 'docs-when-light': cfg.logo.dark }" :src="cfg.logo.light" :alt="cfg.logo.wordmark ? title : ''">
          <img v-if="cfg.logo.dark" class="docs-when-dark" :src="cfg.logo.dark" alt="">
        </template>
        <span v-if="!cfg.logo?.wordmark">{{ title }}</span>
      </NuxtLink>
      <nav v-if="links.length > 1 || cfg.nav?.length" class="docs-nav-links" :aria-label="t('docs.siteLinks')">
        <NuxtLink v-for="l in links" :key="l.key" :to="l.to" :aria-current="l.active ? 'page' : undefined">{{ l.label }}</NuxtLink>
      </nav>
      <div class="docs-header-end">
        <DocsSearch v-if="cfg.search !== false" />
        <DocsLanguage />
        <DocsThemeToggle />
        <template v-if="cfg.social?.length">
          <span class="docs-header-sep" aria-hidden="true" />
          <div class="docs-social">
            <a v-for="s in cfg.social" :key="s.href" class="docs-icon-button" :href="s.href" target="_blank" rel="noopener" :aria-label="s.label" :title="s.label">
              <DocsIcon :name="s.icon" class="docs-icon" />
            </a>
          </div>
        </template>
        <button
          type="button" class="docs-icon-button docs-header-menu" aria-haspopup="dialog" :aria-expanded="menu"
          :aria-label="t('docs.siteMenu')" @click="menu = true"
        >
          <DocsIcon name="lucide:menu" class="docs-icon" />
        </button>
      </div>
    </div>
    <Teleport to="body">
      <dialog
        v-if="menu" ref="panel" class="docs-menu" :aria-label="t('docs.siteMenu')"
        @click="onClick" @close="onClose"
      >
        <div class="docs-menu-head">
          <p>{{ t('docs.siteMenu') }}</p>
          <button type="button" class="docs-icon-button" :aria-label="t('docs.close')" @click="close">
            <DocsIcon name="lucide:x" class="docs-icon" />
          </button>
        </div>
        <DocsLanguage list />
        <div v-if="inDocs" class="docs-menu-scroll">
          <DocsSidebar />
        </div>
        <div class="docs-menu-more">
          <nav class="docs-menu-links" :aria-label="t('docs.siteLinks')">
            <NuxtLink v-for="l in links" :key="l.key" :to="l.to" :aria-current="l.active ? 'page' : undefined">{{ l.label }}</NuxtLink>
            <a v-for="s in cfg.social ?? []" :key="s.href" :href="s.href" target="_blank" rel="noopener">{{ s.label }}</a>
          </nav>
        </div>
        <div class="docs-menu-foot">
          <DocsThemeToggle segmented />
        </div>
      </dialog>
    </Teleport>
  </header>
</template>
