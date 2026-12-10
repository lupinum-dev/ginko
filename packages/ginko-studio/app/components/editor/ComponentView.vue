<!-- Node view of a Markdown component (`::callout`). Two looks, chosen by `componentMode` from the registry:
     live = the real Vue component of @lupinum/ginko-components with the editable text in its default slot;
     card = a frame with the label and a one-line summary of the props, the editable content below.
     Both get the settings button and the settings panel (ComponentSettings), and can be selected as a block. -->
<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUpdated, ref, toRaw, watch, watchEffect } from 'vue'
import { useI18n } from '#imports'
import { ImageOff, Plus, Settings2 } from '@lucide/vue'
import type { ComponentRegistry } from '@lupinum/ginko/internal'
import { blockSummary, componentMode, GINKO_ASSETS, insertComponent, shownSrc, type ComponentProps } from '@lupinum/ginko-editor'
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { Button } from '@studio/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@studio/components/ui/sheet'
import { EDITOR_FILES, isPhoneWidth, type SettingsBus } from './context.ts'
import ComponentSettings from './ComponentSettings.vue'
import { useStudioSite } from '../../utils/labels'
import { EDITOR_PROPS, LIVE_COMPONENTS, LIVE_TAGS } from './liveComponents.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const options = props.extension.options as { components?: ComponentRegistry; bus?: SettingsBus }

const tag = computed(() => String(props.node.attrs.tag ?? ''))
const def = computed(() => (options.components && Object.hasOwn(options.components, tag.value) ? options.components[tag.value] : undefined))
const { shown } = useStudioSite()
const label = computed(() => (def.value ? shown(def.value.label) : tag.value))
const values = computed(() => (props.node.attrs.props ?? {}) as ComponentProps)
const mode = computed(() => componentMode(tag.value, options.components, LIVE_TAGS))
const live = computed(() => (mode.value === 'live' ? LIVE_COMPONENTS[tag.value] : undefined))
const summary = computed(() => blockSummary(values.value, def.value, { label: shown, fileName: (id) => files.value?.[id]?.name }))
// Pictures of image props: a library file loads through the editor's file source, a web address directly. A relative
// address belongs to the site, not to the Studio, so it is not loaded here.
const assets = inject(GINKO_ASSETS, undefined)
// The ids come from a summary without names: the names are what `files` loads.
const libraryIds = computed(() => blockSummary(values.value, def.value, { label: shown }).pictures.flatMap((p) => (p.file ? [p.file] : [])))
const files = assets ? assets.details(libraryIds) : ref(undefined)
const editorFiles = inject(EDITOR_FILES, undefined)
watchEffect(() => { for (const { src, file } of summary.value.pictures) if (file) editorFiles?.images.want(src) })
/** Shown addresses that did not load. */
const broken = ref(new Set<string>())
/** `url` undefined = still loading (nothing drawn yet), null = the library file is gone or did not load. */
const pictures = computed(() => summary.value.pictures.flatMap(({ key, src, file, note }) => {
  const url = file ? (editorFiles ? shownSrc(editorFiles.images, src) : undefined) : /^https?:\/\//.test(src) ? src : undefined
  if (url === undefined && !file) return []
  // The focus point set in Files: the card crops like the page does.
  const focus = file ? files.value?.[file]?.focus : undefined
  return [{ key, note, url: url && broken.value.has(url) ? null : url, position: focus ? `${focus.x * 100}% ${focus.y * 100}%` : undefined }]
}))
const crop = computed(() => (values.value.fit === 'contain' ? 'object-contain' : 'object-cover'))
// A card without text (a data block, a figure) has no box to type in. Only a card that says nothing else (no picture,
// no title) explains what the block is, and in a container only the first child does: a gallery of four empty photos
// must not repeat the same sentence four times.
const empty = computed(() => props.node.childCount === 0)
const describe = computed(() => (def.value ? shown(def.value.describe) : ''))
function laterChild() {
  const pos = props.getPos()
  if (pos === undefined) return false
  const at = props.editor.state.doc.resolve(pos)
  return at.parent.type.name === 'component' && at.index() > 0
}
const explains = () => empty.value && !!describe.value && !pictures.value.length && !summary.value.title && !laterChild()
/**
 * A container that names its children (a gallery of figures) and holds only pictures without text lays them out as a
 * grid. A child with a picture is a photo tile and drops its own head there; a child still without a picture keeps
 * its card, with the block label and the settings button (see the style below). A container for any content (a
 * column) is no gallery: a picture alone in it keeps the full width.
 */
const photoGrid = computed(() => {
  const registry = options.components
  const named = def.value?.children
  if (!registry || !named || props.node.childCount === 0) return false
  let all = true
  props.node.forEach((child) => {
    const childTag = child.type.name === 'component' ? String(child.attrs.tag) : undefined
    const childDef = childTag !== undefined && named.includes(childTag) && Object.hasOwn(registry, childTag) ? registry[childTag] : undefined
    if (!childDef || child.childCount > 0 || !Object.values(childDef.props).some((field) => field.type === 'image')) all = false
  })
  return all
})
function hidePicture(src: string) { broken.value = new Set([...broken.value, src]) }
// The component gets the props as the page gives them: `:open` (a bare attribute) arrives as `open`.
const liveProps = computed(() => ({
  ...Object.fromEntries(Object.entries(values.value).map(([name, raw]) => [name.replace(/^:/, ''), raw])),
  ...EDITOR_PROPS[tag.value],
}))

// A text shown for reading only (the main-language text beside a translation): no settings, no selecting.
const editable = props.editor.isEditable
const open = ref(false)
const requiredFirst = ref(false)
const frame = ref<HTMLElement>()

// Where the settings panel sits, read when it opens: at the right edge of the window under the Studio's top bar (the
// panel is not modal, so the bar's buttons stay in reach), on a phone from below. The bar's height is a custom
// property of the page and does not reach the panel's portal; inside a task sheet it is 0.
const side = ref<'right' | 'bottom'>('right')
const top = ref('0px')
watch(open, (isOpen) => {
  if (!isOpen) { requiredFirst.value = false; return }
  side.value = isPhoneWidth() ? 'bottom' : 'right'
  top.value = (frame.value && getComputedStyle(frame.value).getPropertyValue('--studio-header-height').trim()) || '0px'
})

// Asked by the slash menu (after an insert) and by Enter on the selected block.
watch(() => options.bus?.request, (request) => {
  if (!request || request.pos !== props.getPos()) return
  requiredFirst.value = request.missing.length > 0
  if (options.bus) options.bus.request = null
  // After an insert, TipTap's `focus()` moves the focus into the text on the next frame; a panel opened before
  // that would count it as a focus outside and close.
  setTimeout(() => { open.value = true }, 100)
}, { immediate: true, flush: 'post' })

function update(next: ComponentProps) {
  props.updateAttributes({ props: next })
}

/** A short form (`warning`) becomes the long form (`callout` with `type`); the content and the other props stay. */
function convert(target: string, next: ComponentProps) {
  props.updateAttributes({ tag: target, props: next })
}

/** The editor itself: Vue wraps `props.editor` in a reactive proxy, and a transaction from the proxy does not fit the state of the editor. */
const editor = () => toRaw(props.editor)

/** Closes the panel first, so the focus it hands back does not land in the middle of the deletion. */
async function remove() {
  open.value = false
  await nextTick()
  const from = props.getPos()
  if (from === undefined) return
  editor().commands.deleteRange({ from, to: from + props.node.nodeSize })
  editor().commands.focus()
}

// A container (a gallery, tabs) gets one button per kind of child its registry entry names (not plain tags like `pre`):
// the only way to add one, since its content holds no empty line for "/".
const childTags = computed(() => (def.value?.children ?? []).filter((child) => options.components && Object.hasOwn(options.components, child) && options.components[child]!.kind === 'block'))
const childLabel = (child: string) => shown(options.components![child]!.label)

/** Adds a `child` at the end of the content (before the named slots, which come last) and opens its settings. */
async function addChild(child: string) {
  const pos = props.getPos()
  if (pos === undefined || !options.components) return
  let at = pos + props.node.nodeSize - 1
  props.node.forEach((node, offset) => { if (node.type.name === 'slot') at = Math.min(at, pos + 1 + offset) })
  const inserted = await insertComponent(editor(), { tag: child, profile: 'page', components: options.components, at, child: true })
  if (!inserted) return
  editor().commands.setNodeSelection(inserted.pos)
  if (options.bus) options.bus.request = { pos: inserted.pos, missing: inserted.missing }
}

/**
 * A click on the frame (not on the text) selects the block. A click on the head of a card, or on the drawn
 * part of a live component (its title and symbol), also opens the settings: that is where people look for them.
 */
function select(event: MouseEvent) {
  const target = event.target as HTMLElement
  if (!editable || target.closest('[data-node-view-content], .ginko-settings')) return
  const pos = props.getPos()
  if (pos === undefined) return
  editor().commands.setNodeSelection(pos)
  editor().commands.focus()
  if (target.closest('.ginko-block-head, .ginko-block-media, .ginko-live')) open.value = true
}

/**
 * Nothing in the drawn component but its text may take focus. Links, summaries and the like get `tabindex=-1`
 * (also a link that wraps the text, as a whole-card link does); CSS (`.ginko-live`) takes their pointer events.
 */
function lock() {
  // The text is part of the editor's own editing area (a nested editing host would take the focus and the cursor
  // away from ProseMirror: the cursor could not leave the box). Everything else drawn around it is not editable.
  const content = frame.value?.querySelector('.ginko-live [data-node-view-content]')
  for (let el = content ?? null; el && el !== frame.value; el = el.parentElement) {
    for (const sibling of Array.from(el.parentElement?.children ?? [])) if (sibling !== el) sibling.setAttribute('contenteditable', 'false')
  }
  for (const node of frame.value?.querySelectorAll<HTMLElement>('a, button, summary, input, select, textarea, [tabindex]') ?? []) {
    if (node.closest('.ginko-settings, [data-node-view-content]')) continue
    node.tabIndex = -1
  }
}
onMounted(() => nextTick(lock))
onUpdated(lock)

/** Clicks on links and summaries of the drawn component do nothing in the editor. */
function noFollow(event: MouseEvent) {
  const target = event.target as HTMLElement
  if (target.closest('a, summary')) event.preventDefault()
}
</script>

<template>
  <NodeViewWrapper
    class="ginko-block group/block relative my-3 rounded-md" :data-selected="selected || undefined" :data-component="tag" :data-mode="mode"
    @click="select"
  >
    <!-- Not modal: the text stays in view and is not dimmed, so a change shows in the block at once; a click in the
         text closes the panel. -->
    <Sheet v-model:open="open" :modal="false">
      <div ref="frame" class="ginko-block-frame relative">
        <!-- contenteditable=false: the button is not part of the text. Visible on hover, on focus, while selected or open, and on touch. -->
        <div v-if="editable" class="ginko-settings absolute top-1.5 right-1.5 z-10" contenteditable="false">
          <SheetTrigger as-child>
            <Button
              type="button" variant="ghost" size="sm" :aria-label="t('editor.block.settingsFor', { label })"
              class="h-8 min-w-8 gap-1.5 bg-background/80 px-2 text-muted-foreground backdrop-blur-sm [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11"
            >
              <Settings2 />
              <!-- No pointer events: a press on the word must hit the button itself. The editor leaves a press on a
                   button alone; a press on the word moved the selection, the word went away with it, and the
                   browser then sent no click. -->
              <span v-if="selected" class="pointer-events-none text-xs">{{ t('editor.block.settings') }}</span>
            </Button>
          </SheetTrigger>
        </div>

        <component :is="live" v-if="live" v-bind="liveProps" class="ginko-live" @click.capture="noFollow">
          <NodeViewContent class="ginko-live-content" />
        </component>

        <div v-else class="ginko-block-card rounded-lg border bg-card text-card-foreground" :class="[photoGrid && 'is-photo-grid', pictures.length > 0 && 'has-picture']">
          <div class="ginko-block-head flex min-h-10 cursor-pointer items-baseline gap-2 border-b py-2.5 pl-3 text-[13px] leading-5 select-none" :class="selected ? 'pr-36' : 'pr-12'" contenteditable="false">
            <span class="shrink-0 whitespace-nowrap text-muted-foreground">{{ label }}</span>
            <span v-if="summary.title" class="min-w-0 truncate font-medium text-foreground" :title="summary.title">{{ summary.title }}</span>
            <span v-if="summary.facts.length" class="min-w-0 shrink-[2] truncate text-muted-foreground">{{ summary.facts.join(' · ') }}</span>
          </div>
          <!-- One picture at the card's width; several as tiles. Not part of the text, and a click on it opens the settings. -->
          <div
            v-if="pictures.length" class="ginko-block-media grid cursor-pointer gap-2 px-3 pt-3" :class="[pictures.length > 1 && 'grid-cols-2 sm:grid-cols-4', empty && 'pb-3']"
            contenteditable="false"
          >
            <figure v-for="p in pictures" :key="p.key" class="m-0 grid min-w-0 gap-1.5">
              <div
                class="ginko-picture relative w-full overflow-hidden rounded-md bg-muted"
                :class="p.url === null ? 'h-16' : pictures.length > 1 ? 'aspect-[4/3]' : 'aspect-video max-h-40'"
              >
                <img v-if="p.url" :src="p.url" alt="" class="ginko-card-img absolute inset-0 size-full" :class="crop" :style="p.position && { objectPosition: p.position }" @error="hidePicture(p.url)">
                <p v-else-if="p.url === null" class="flex size-full items-center justify-center gap-2 p-3 text-[13px] text-muted-foreground">
                  <ImageOff class="size-4 shrink-0" aria-hidden="true" />{{ t('editor.image.missing') }}
                </p>
              </div>
              <figcaption v-if="p.note" class="ginko-picture-note truncate text-[13px] text-muted-foreground" :title="p.note">{{ p.note }}</figcaption>
              <!-- In a gallery grid the tile has no head: its title is the line under the photo. -->
              <figcaption v-if="summary.title" class="ginko-tile-title hidden truncate text-[13px] text-muted-foreground" :title="summary.title">{{ summary.title }}</figcaption>
            </figure>
          </div>
          <p v-if="explains()" class="px-3 py-2.5 text-sm text-muted-foreground" contenteditable="false">{{ describe }}</p>
          <!-- It stays the editor's place for the content even when hidden. -->
          <NodeViewContent class="ginko-block-content p-3" :class="[empty && 'hidden', photoGrid && 'ginko-photo-grid']" />
          <div v-if="childTags.length" class="flex flex-wrap gap-2 border-t px-3 py-2" contenteditable="false">
            <Button
              v-for="child in childTags" :key="child" type="button" variant="outline" size="sm" class="[@media(pointer:coarse)]:h-11"
              @click.stop="addChild(child)"
            >
              <Plus aria-hidden="true" />{{ t('editor.block.addChild', { label: childLabel(child) }) }}
            </Button>
          </div>
        </div>
      </div>
      <!-- A panel at the window's edge, not a popover at the button: the settings of a figure are some 1200px of
           fields, and a popover showed 340px of them. The name stays on top, the fields scroll under it.
           `--scrollbar-width` is set while a list or a dialog opened from the panel locks the page's scrolling: the
           panel then stays where it was and does not jump into the scrollbar's place. -->
      <SheetContent
        :side="side" :style="side === 'right' ? { top, height: 'auto', right: 'var(--scrollbar-width, 0px)' } : undefined"
        :class="['gap-0 data-[state=closed]:duration-200 data-[state=open]:duration-300', side === 'bottom' && 'max-h-[85dvh] pb-[env(safe-area-inset-bottom)]']"
        v-bind="describe ? {} : { 'aria-describedby': 'undefined' }"
      >
        <SheetHeader class="border-b py-3 pr-14">
          <SheetTitle>{{ label }}</SheetTitle>
          <SheetDescription v-if="describe">{{ describe }}</SheetDescription>
        </SheetHeader>
        <div class="min-h-0 flex-1 overflow-y-auto p-4">
          <ComponentSettings
            v-if="options.components"
            :tag="tag" :registry="options.components" :values="values" :required-first="requiredFirst" hide-heading
            @update="update" @convert="convert" @remove="remove"
          />
        </div>
      </SheetContent>
    </Sheet>
  </NodeViewWrapper>
</template>

<style scoped>
/* A gallery of photo cards: the photos as tiles (two per row on a phone, four on a wide card), each with its line
   below and its settings button over the photo; the label "Abbildung" on every tile would only repeat. */
.ginko-photo-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}
@media (min-width: 640px) {
  .ginko-photo-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
.ginko-photo-grid .ginko-block { margin: 0; }
.ginko-photo-grid .ginko-block-card.has-picture { border: 0; background: transparent; }
.ginko-photo-grid .has-picture .ginko-block-head { display: none; }
.ginko-photo-grid .ginko-block-media { padding: 0; }
.ginko-photo-grid .ginko-picture { aspect-ratio: 4 / 3; max-height: none; }
.ginko-photo-grid .ginko-picture-note { display: none; }
.ginko-photo-grid .ginko-tile-title { display: block; }
</style>
