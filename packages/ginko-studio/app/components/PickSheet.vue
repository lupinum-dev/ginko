<!-- Choose the entry for a pick task (UI.md 3): search by name, grouped by `listing.group`, the detail beside each name.
     An entry the task's today-only press is entered for already (rule 3 of slice 6, "Gericht heute aus" on a dish
     that is out) stays in its place with its badge ("Aus") and is not offered. When that press made it and the person
     may lift it (rule 4), "Aufheben" beside the badge sends the same cancel as Today's line; the row is offered again
     through the live read, and the focus goes to it (to the search when another change keeps it done). The sheet says
     a refusal itself, at the top of the list: a toast would sit behind the open dialog. -->
<script setup lang="ts">
import type { Brick, CollectionBrick, Json, Locale } from '@lupinum/ginko'
import { searchable, todayIn } from '@lupinum/ginko/internal'
import type { Entry } from '../composables/useSiteData'
import { displayValue, groupField, titleOf, type Task } from '../utils/content'
import { useStudioSite } from '../utils/labels'
import { pressable, rowFlags, valuesToday } from '../utils/today'
import { pressLift } from '../utils/datedLines'
import { useLift } from '../composables/useLift'
import { Input } from '@studio/components/ui/input'
import { XIcon } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'
import { PROBLEM, SHEET_DIALOG } from '../utils/sheetDialog'

const props = defineProps<{ brick: Brick; task: Task; entries: Entry[]; main: Locale; site: string }>()
const emit = defineEmits<{ pick: [entry: Entry]; close: [] }>()

const { shown, currency, timeZone } = useStudioSite()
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
/** The change of this task's press that the person may lift, on an entry that is done for today. */
const liftOf = (e: Entry) => pressLift(props.task, e.holding, todayIn(timeZone()))
/** A refused "Aufheben", said at the top of the list (round Q-12). */
const refused = ref('')
const { lifting, lift } = useLift(useOps(computed(() => props.site)), (text) => { refused.value = text })
/** The entry whose row gets the focus once it is offered again (after "Aufheben"). */
const focusNext = ref<string | null>(null)
function focusLifted() {
  const id = focusNext.value
  const button = id ? dialog.value?.querySelector<HTMLButtonElement>(`button[data-entry="${id}"]`) : null
  if (!button) return
  focusNext.value = null
  button.focus()
}
// The live read brings the row back as a pick button; it may arrive after the cancel's answer.
watch(() => props.entries, () => nextTick(focusLifted))
async function liftPress(e: Entry) {
  const change = liftOf(e)
  if (!change) return
  refused.value = ''
  focusNext.value = e._id
  // No toast: the row coming back says it (`null`).
  if (!(await lift(change.id, change.lift?.task, null))) {
    focusNext.value = null
    return
  }
  await nextTick()
  focusLifted()
  // The cancel's answer comes after the live read has it (Convex). Still done (another change holds it): the row does
  // not come back as a button, so the focus goes to the search (round Q-22).
  const now = props.entries.find((x) => x._id === e._id)
  if (focusNext.value && (!now || doneOf(now).length)) {
    focusNext.value = null
    search.value?.$el.focus()
  }
}
const matches = computed(() => {
  const t = searchable(term.value.trim())
  return props.entries.filter((e) => !t || searchable(titleOf(props.brick, e.data, props.main)).includes(t))
})
/** Enter in the search picks the one hit, unless it is done for today (then nothing is offered to pick). */
function pickOnly() {
  const [only, ...rest] = matches.value
  if (only && !rest.length && !doneOf(only).length) emit('pick', only)
}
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
        <Input id="pick-search" ref="search" v-model="term" type="search" :placeholder="t('entry.pick.search')" autocomplete="off" @keydown.enter.prevent="pickOnly" />
      </div>
      <div class="overflow-auto px-4 pt-2 pb-6">
        <p v-if="refused" role="alert" :class="PROBLEM">{{ refused }}</p>
        <p v-if="!matches.length" class="px-1 py-4 text-muted-foreground">{{ t('entry.pick.empty') }}</p>
        <section v-for="g in groups" :key="g.label">
          <h3 v-if="g.label" class="mx-1 mt-4 mb-1.5 text-sm font-semibold text-muted-foreground">{{ g.label }}</h3>
          <ul class="grid gap-1">
            <li v-for="e in g.items" :key="e._id">
              <div v-if="doneOf(e).length" class="flex min-h-13 w-full items-center justify-between gap-3 rounded-md border border-dashed py-1 pr-1 pl-3.5 text-muted-foreground" data-test="pick-done">
                <span class="min-w-0 py-1.5 font-semibold">{{ titleOf(brick, e.data, main) }}</span>
                <span class="flex flex-none items-center gap-3">
                  <span class="text-sm" :class="{ 'pr-2.5': !liftOf(e) }">{{ doneOf(e).join(', ') }}</span>
                  <Button v-if="liftOf(e)" type="button" variant="outline" class="min-h-11" data-test="pick-lift" :aria-label="t('entry.pick.lift', { name: titleOf(brick, e.data, main) })" :disabled="lifting" @click="liftPress(e)">{{ t('site.quick.clearToday') }}</Button>
                </span>
              </div>
              <button v-else type="button" :data-entry="e._id" class="flex min-h-13 w-full items-center justify-between gap-3 rounded-md border bg-card px-3.5 py-2.5 text-left font-semibold outline-none hover:border-primary hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/80" @click="emit('pick', e)">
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
