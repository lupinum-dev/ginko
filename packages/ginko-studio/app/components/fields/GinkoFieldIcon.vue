<!-- A text with `format: 'icon'`: a button that shows the chosen icon and its name, and a popover with a search box and a
     grid of drawings. The names of the set are English, and the screen says so. The matches and their drawings come
     from the platform (useIcons), so the Studio does not ship the set. Keyboard: the arrow down key goes from the search
     box into the grid, the arrows move in it, Enter picks; Escape closes, and the focus goes back to the button. -->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { ChevronDownIcon } from '@lucide/vue'
import { iconName } from '@lupinum/ginko/internal'
import { Button } from '@studio/components/ui/button'
import { Input } from '@studio/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@studio/components/ui/popover'
import { useIcons, type FoundIcon } from './icons'

const props = defineProps<{ id: string; modelValue: string; invalid: boolean; describedBy?: string; optional: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string | undefined] }>()
const { t } = useI18n()
const { find } = useIcons()

const LIMIT = 48
const COLUMNS = 8

const open = ref(false)
const query = ref('')
/** What was sent: the typed text after 150 ms without a key. */
const sent = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
watch(query, (text) => {
  clearTimeout(timer)
  timer = setTimeout(() => { sent.value = text }, 150)
})
watch(open, (isOpen) => {
  if (!isOpen) return
  clearTimeout(timer)
  query.value = ''
  sent.value = ''
})

const found = find(() => (open.value ? sent.value : undefined), LIMIT)
/**
 * The bare name of the stored value (`lucide:book-open` is `book-open`), for the button and the ring. A name with another
 * prefix (`docs:github`, an icon the site draws itself) shows as written, without a drawing; a pick replaces it.
 */
const setName = computed(() => iconName(props.modelValue))
const chosen = computed(() => setName.value ?? props.modelValue)
// The button's drawing: the stored name searched for itself comes first (names that start with the text lead).
const own = find(() => setName.value, 1)
const drawing = computed(() => (setName.value && own.value?.items[0]?.name === setName.value ? own.value.items[0] : undefined))

const items = computed(() => found.value?.items ?? [])
const total = computed(() => found.value?.total ?? 0)

// One cell of the grid takes the Tab key (the chosen icon, else the first); the arrows move from there.
const active = ref(0)
watch(items, (list) => { active.value = Math.max(0, list.findIndex((i) => i.name === chosen.value)) })
const search = ref<InstanceType<typeof Input>>()
const cells = ref<HTMLButtonElement[]>([])
function focusCell(index: number) {
  if (!items.value.length) return
  active.value = Math.min(items.value.length - 1, Math.max(0, index))
  cells.value[active.value]?.focus()
}
function onGridKey(event: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[event.key]
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    return focusCell(event.key === 'Home' ? 0 : items.value.length - 1)
  }
  if (step === undefined) return
  event.preventDefault()
  // Up from the first row goes back to the search box.
  if (active.value + step < 0 && step === -COLUMNS) return (search.value?.$el as HTMLInputElement | undefined)?.focus()
  focusCell(active.value + step)
}

function pick(icon: FoundIcon | undefined) {
  emit('update:modelValue', icon?.name)
  open.value = false
}
// The popover's own focus return puts it back on the button after a pick, "Kein Icon" and Escape.
async function onOpened() {
  await nextTick()
  ;(search.value?.$el as HTMLInputElement | undefined)?.focus()
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        :id="id" type="button" variant="outline" :aria-expanded="open" aria-haspopup="dialog" :aria-invalid="invalid" :aria-describedby="describedBy"
        class="h-10 w-full justify-between gap-2 font-normal pointer-coarse:h-11 aria-invalid:border-destructive"
      >
        <span class="flex min-w-0 items-center gap-2">
          <svg v-if="drawing" xmlns="http://www.w3.org/2000/svg" class="size-4 shrink-0" :viewBox="drawing.viewBox" aria-hidden="true" v-html="drawing.body" />
          <span :class="['truncate', !modelValue && 'text-muted-foreground']">{{ modelValue ? chosen : t('fields.icon.choose') }}</span>
        </span>
        <ChevronDownIcon class="size-4 shrink-0 opacity-50" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent class="grid w-80 max-w-[calc(100vw-1rem)] gap-3 p-3" align="start" @open-auto-focus.prevent="onOpened">
      <Input
        ref="search" v-model="query" type="search" autocomplete="off" autocapitalize="off" spellcheck="false"
        :placeholder="t('fields.icon.search')" :aria-label="t('fields.icon.search')"
        @keydown.down.prevent="focusCell(active)"
      />
      <div v-if="items.length" class="grid grid-cols-8 gap-1" @keydown="onGridKey">
        <button
          v-for="(icon, i) in items" :key="icon.name" ref="cells" type="button" :title="icon.name" :aria-label="icon.name"
          :aria-pressed="icon.name === chosen" :tabindex="i === active ? 0 : -1"
          :class="['grid size-8 place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/80', icon.name === chosen && 'ring-2 ring-ring']"
          @click="pick(icon)" @focus="active = i"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="size-5" :viewBox="icon.viewBox" aria-hidden="true" v-html="icon.body" />
        </button>
      </div>
      <p v-if="found && !items.length" class="text-sm text-muted-foreground" role="status">{{ t('fields.icon.nothing') }}</p>
      <p v-else-if="found" class="text-xs text-muted-foreground" role="status">
        {{ total > items.length ? t('fields.icon.firstOf', { limit: LIMIT, count: total }) : t('fields.icon.count', { count: total }) }}
      </p>
      <Button v-if="optional && modelValue" type="button" variant="ghost" class="justify-self-start" @click="pick(undefined)">{{ t('fields.icon.none') }}</Button>
    </PopoverContent>
  </Popover>
</template>
