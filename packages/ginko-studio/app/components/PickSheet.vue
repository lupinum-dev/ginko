<!-- Choose the entry for a pick task (UI.md 3): search by name, grouped by `listing.group`, the detail beside each name.
     An entry the task's today-only press is entered for already (rule 3 of slice 6, "Gericht heute aus" on a dish
     that is out) stays in its place with its badge ("Aus") and is not offered. -->
<script setup lang="ts">
import type { Brick, CollectionBrick, Json, Locale } from '@lupinum/ginko'
import { searchable } from '@lupinum/ginko/internal'
import type { Entry } from '../composables/useSiteData'
import { displayValue, groupField, titleOf, type Task } from '../utils/content'
import { useStudioSite } from '../utils/labels'
import { pressable, rowFlags, valuesToday } from '../utils/today'
import { Input } from '@studio/components/ui/input'
import { XIcon } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'
import { SHEET_DIALOG } from '../utils/sheetDialog'

const props = defineProps<{ brick: Brick; task: Task; entries: Entry[]; main: Locale }>()
const emit = defineEmits<{ pick: [entry: Entry]; close: [] }>()

const { shown, currency } = useStudioSite()
const { t, format } = useI18n()
const term = ref('')
const dialog = ref<HTMLDialogElement | null>(null)
const search = ref<{ $el: HTMLElement } | null>(null)
onMounted(() => { dialog.value?.showModal(); search.value?.$el.focus() })

const group = computed(() => groupField(props.brick))
// The detail next to each name (`listing.detail`, such as the price of a dish), so "Preis ändern" shows what it changes.
const detailKey = computed(() => {
  const key = props.brick.kind === 'collection' ? props.brick.listing.detail : undefined
  return key !== undefined && props.brick.fields[key] && !props.brick.fields[key]!.retired ? key : undefined
})
const detailOf = (e: Entry) => {
  const key = detailKey.value
  if (!key) return ''
  const value = e.data[key]
  return value != null ? displayValue(props.brick.fields[key]!, value, props.main, { t, format, currency: currency() }) : ''
}
/** The badges of an entry the task cannot be pressed for today, else none (the entry is offered). */
const doneOf = (e: Entry): string[] => {
  const today = valuesToday(e.data as Record<string, Json>, e.holding)
  if (pressable(props.task, today) || props.brick.kind !== 'collection') return []
  return rowFlags(props.brick as CollectionBrick, [props.task], today).map((key) => shown(props.brick.fields[key]!.label))
}
const matches = computed(() => {
  const t = searchable(term.value.trim())
  return props.entries.filter((e) => !t || searchable(titleOf(props.brick, e.data, props.main)).includes(t))
})
const groups = computed(() => {
  const g = group.value
  if (!g) return [{ label: '', items: matches.value }]
  return g.field.options
    .map((o) => ({ label: shown(o.label), items: matches.value.filter((e) => e.data[g.key] === o.value) }))
    .filter((x) => x.items.length)
})
</script>

<template>
  <dialog ref="dialog" :class="[SHEET_DIALOG, 'h-[92dvh] min-[900px]:h-dvh']" aria-labelledby="pick-title" @cancel.prevent="emit('close')">
    <div class="grid h-full grid-rows-[auto_auto_1fr]">
      <header class="flex items-center justify-between gap-3 bg-card pt-4 pr-4 pb-2 pl-5">
        <h2 id="pick-title" class="text-lg font-semibold">{{ shown(task.label) }}</h2>
        <Button type="button" variant="ghost" size="icon" class="flex-none rounded-full" :aria-label="t('entry.close')" @click="emit('close')">
          <XIcon aria-hidden="true" />
        </Button>
      </header>
      <div class="border-b bg-card px-4 pt-2 pb-3">
        <label for="pick-search" class="sr-only">{{ t('entry.pick.search') }}</label>
        <Input id="pick-search" ref="search" v-model="term" type="search" :placeholder="t('entry.pick.search')" autocomplete="off" />
      </div>
      <div class="overflow-auto px-4 pt-2 pb-6">
        <p v-if="!matches.length" class="px-1 py-4 text-muted-foreground">{{ t('entry.pick.empty') }}</p>
        <section v-for="g in groups" :key="g.label">
          <h3 v-if="g.label" class="mx-1 mt-4 mb-1.5 text-sm font-semibold text-muted-foreground">{{ g.label }}</h3>
          <ul class="grid gap-1">
            <li v-for="e in g.items" :key="e._id">
              <p v-if="doneOf(e).length" class="flex min-h-13 w-full items-center justify-between gap-3 rounded-md border border-dashed px-3.5 py-2.5 text-muted-foreground" data-test="pick-done">
                <span class="min-w-0 font-semibold">{{ titleOf(brick, e.data, main) }}</span>
                <span class="flex-none text-sm">{{ doneOf(e).join(', ') }}</span>
              </p>
              <button v-else type="button" class="flex min-h-13 w-full items-center justify-between gap-3 rounded-md border bg-card px-3.5 py-2.5 text-left font-semibold outline-none hover:border-primary hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/80" @click="emit('pick', e)">
                <span class="min-w-0">{{ titleOf(brick, e.data, main) }}</span>
                <span v-if="detailOf(e)" class="flex-none font-normal text-muted-foreground tabular-nums">{{ detailOf(e) }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </dialog>
</template>
