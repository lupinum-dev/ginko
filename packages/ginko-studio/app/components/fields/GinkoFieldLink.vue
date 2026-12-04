<!-- A text with `format: 'link'`: where a button or a navigation line leads. The box takes a typed address, or a title
     that lists the site's own pages under it (LinkTargetList, as in the link dialog of a text); a picked page is stored
     as its route link (`$<brick>.<id>`) and shows its title with its area, not the stored value. The list shows only while
     the box has the focus: a search left in a form must not keep a list open under it. -->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { ListboxFilter } from 'reka-ui'
import { Command } from '@studio/components/ui/command'
import { LOOKS_LIKE_ADDRESS } from '../editor/context.ts'
import LinkTargetList, { type LinkTarget } from '../editor/LinkTargetList.vue'

const props = defineProps<{ id: string; modelValue: string; invalid: boolean; describedBy?: string; maxlength?: number }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()

/** What the box shows: a typed address or search, or the title of the picked page. */
const text = ref('')
/** A page of the site, picked from the list or already stored: its route link, shown by its title. */
const target = ref<LinkTarget | null>(null)
/** The value this box gave last; another one comes from outside (undo, a reset) and is shown afresh. */
let given: string | undefined

watch(() => props.modelValue, (value) => {
  if (value === given) return
  given = value
  // A route link shows as written until the list names it (`found`).
  target.value = value.startsWith('$') ? { href: value, label: value, area: '' } : null
  text.value = value
}, { immediate: true })

const focused = ref(false)
const query = computed(() => (!focused.value || target.value || LOOKS_LIKE_ADDRESS.test(text.value.trim()) ? '' : text.value))
// The box can be the last field on the screen: the list (or its "no page" line) opens in view.
const list = ref<HTMLElement>()
watch(query, async (q) => {
  if (!q.trim()) return
  await nextTick()
  list.value?.firstElementChild?.scrollIntoView({ block: 'nearest' })
})
const input = ref<{ $el: HTMLInputElement }>()
/** A click beside the typed text (on the area) still puts the caret in the box. */
function focusBox(event: MouseEvent) {
  if (event.target === input.value?.$el) return
  event.preventDefault()
  input.value?.$el.focus()
}
function onFocusOut(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) focused.value = false
}

function give(value: string) {
  given = value
  emit('update:modelValue', value)
}
function onText(value: string) {
  text.value = value
  target.value = null
  give(value)
}
function found(hit: LinkTarget) {
  if (target.value?.href !== hit.href || text.value !== target.value.label) return
  target.value = hit
  text.value = hit.label
}
function pick(hit: LinkTarget) {
  target.value = hit
  text.value = hit.label
  give(hit.href)
}
</script>

<template>
  <!-- Enter on a highlighted page picks it (the list handles it). -->
  <Command class="gap-2 overflow-visible bg-transparent" @focusin="focused = true" @focusout="onFocusOut">
    <!-- Home and End move the caret in the typed address; the list would take them (and cancel them) even when none shows. -->
    <!-- The box is the frame; a picked entry's area stands at its right end, muted, as in the list. -->
    <div
      :class="['flex h-10 pointer-coarse:h-11 w-full min-w-0 cursor-text items-center gap-2 rounded-lg border border-input bg-background px-3 transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/80', invalid && 'border-destructive ring-destructive/20 dark:ring-destructive/40']"
      @mousedown="focusBox" @keydown.home.capture.stop @keydown.end.capture.stop
    >
      <ListboxFilter
        :id="id" ref="input" :model-value="text" :maxlength="target ? undefined : maxlength" autocapitalize="off" autocomplete="off" spellcheck="false"
        :placeholder="t('editor.link.placeholder')" :aria-invalid="invalid" :aria-describedby="describedBy"
        class="placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground h-full min-w-0 flex-1 bg-transparent py-1 text-base outline-none md:text-sm"
        @update:model-value="onText"
      />
      <span v-if="target?.area" class="max-w-[50%] shrink-0 truncate text-xs text-muted-foreground">{{ target.area }}</span>
    </div>
    <!-- A click on a page keeps the focus in the box, so the list does not close before the click lands. -->
    <div ref="list" class="contents" @mousedown.prevent>
      <LinkTargetList :query="query" :current="target?.href" @pick="pick" @found="found" />
    </div>
  </Command>
</template>
