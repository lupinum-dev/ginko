<!-- "Wartet auf dich" (slice 5): what needs the person, in the list form of Changes ("Geplant für einen Tag"): a plan
     that did not go online, requests to decide, a no to fix, unsaved input, the due areas, then the line of their own
     drafts. One action per row; the first row's action is the page's one filled button. Five rows show, the rest
     behind "{n} weitere"; the drafts line is always the last and always shows, and opens its rows in place. It waits
     for every source, so it never says "nothing" while something loads; a failed read says so instead. -->
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { CircleAlertIcon } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'
import { Skeleton } from '@studio/components/ui/skeleton'
import { GROW_SM } from '../../utils/todayButton'

export interface WaitRow {
  id: string
  kind: 'notLive' | 'review' | 'rejected' | 'unsaved' | 'due'
  /** The first line says what; the others its cause, who or when. `warn`: the line says what went wrong. */
  lines: { text: string; warn?: boolean }[]
  /** A short verb; the row's first line describes it. A link with `to`, else a button. */
  action: { label: string; to?: string; run?: () => void }
}

const props = defineProps<{
  rows: WaitRow[]
  /** The drafts line's words, when the person has drafts or unpublished changes; its rows are the default slot. */
  drafts?: string
  state: 'loading' | 'error' | 'ready'
}>()
const { t } = useI18n()

const hooks: Record<WaitRow['kind'], string> = { notLive: 'not-live', review: 'to-review', rejected: 'own-rejected', unsaved: 'unsaved', due: 'due' }
const SHOWN = 5
const expanded = ref(false)
const shown = computed(() => (expanded.value ? props.rows : props.rows.slice(0, SHOWN)))
const list = ref<HTMLElement>()
/** The button goes away, so focus moves to the action of the first row that was hidden. */
function expand() {
  expanded.value = true
  nextTick(() => list.value?.children[SHOWN]?.querySelector<HTMLElement>('a[href], button')?.focus())
}
const draftsOpen = ref(false)
const variant = (i: number) => (i === 0 ? 'default' : 'outline')
const rowClass = 'grid gap-2 px-4 py-3 min-[640px]:grid-cols-[minmax(0,1fr)_auto] min-[640px]:items-center min-[640px]:gap-x-4'
const reload = () => reloadNuxtApp({ force: true })
</script>

<template>
  <section class="grid gap-3" aria-labelledby="today-waiting">
    <h2 id="today-waiting" class="text-base font-semibold">{{ t('today.waiting.label') }}</h2>
    <p v-if="state === 'error'" class="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
      <CircleAlertIcon class="size-4 flex-none" aria-hidden="true" />{{ t('today.loadFailed') }}
      <Button type="button" variant="ghost" size="sm" class="max-[639px]:min-h-12" @click="reload">{{ t('errors.reload') }}</Button>
    </p>
    <div v-else-if="state === 'loading'" class="divide-y rounded-xl border bg-card" aria-hidden="true">
      <div v-for="n in 2" :key="n" class="flex gap-4 px-4 py-3.5"><Skeleton class="h-4 flex-1" /><Skeleton class="h-4 w-20" /></div>
    </div>
    <p v-else-if="!rows.length && !drafts" class="text-muted-foreground min-[900px]:text-sm">{{ t('today.waiting.empty') }}</p>
    <template v-else>
      <ol ref="list" class="m-0 list-none divide-y rounded-xl border bg-card p-0">
        <li v-for="(row, i) in shown" :key="row.id" :class="rowClass" :data-test="hooks[row.kind]">
          <div class="grid min-w-0 gap-0.5">
            <p v-for="(line, n) in row.lines" :id="n === 0 ? `w-${row.id}` : undefined" :key="n" class="[overflow-wrap:anywhere]" :class="n === 0 ? 'font-medium min-[900px]:text-sm' : line.warn ? 'text-[13px] font-medium text-warning' : 'text-[13px] text-muted-foreground'">{{ line.text }}</p>
          </div>
          <Button v-if="row.action.to" as-child :variant="variant(i)" size="sm" :class="GROW_SM" class="justify-self-start max-[639px]:min-h-12">
            <NuxtLink :to="row.action.to" :aria-describedby="`w-${row.id}`">{{ row.action.label }}</NuxtLink>
          </Button>
          <Button v-else type="button" :variant="variant(i)" size="sm" :class="GROW_SM" class="justify-self-start max-[639px]:min-h-12" :aria-describedby="`w-${row.id}`" @click="row.action.run?.()">{{ row.action.label }}</Button>
        </li>
        <li v-if="drafts" :class="rowClass" data-test="own-drafts">
          <p id="w-own-drafts" class="font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">{{ drafts }}</p>
          <Button type="button" :variant="rows.length ? 'outline' : 'default'" size="sm" :class="GROW_SM" class="justify-self-start max-[639px]:min-h-12" aria-controls="own-drafts-rows" :aria-expanded="draftsOpen ? 'true' : 'false'" aria-describedby="w-own-drafts" @click="draftsOpen = !draftsOpen">
            {{ draftsOpen ? t('today.drafts.hide') : t('today.drafts.show') }}
          </Button>
          <div v-if="draftsOpen" id="own-drafts-rows" class="grid gap-3 min-[640px]:col-span-2"><slot /></div>
        </li>
      </ol>
      <Button v-if="rows.length > SHOWN && !expanded" type="button" variant="ghost" size="sm" class="justify-self-start max-[639px]:min-h-12" data-test="waiting-more" @click="expand">
        {{ t('today.waiting.more', { count: rows.length - SHOWN }) }}
      </Button>
    </template>
  </section>
</template>
