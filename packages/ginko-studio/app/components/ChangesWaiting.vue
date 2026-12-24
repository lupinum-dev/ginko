<!-- "Wartet auf eine Person" on Changes (slice 4, B2): the open requests, oldest first. An owner or admin sees every one
     of the site ("Wartet auf dein Ja"), a person with a role their own ("Wartet auf ein Ja", with "Anfrage zurücknehmen";
     one that no longer fits says why and offers "Korrigieren", ruling 6). Below them, the person's own requests that got
     a no, with the reason and "Korrigieren", for 14 days or until corrected (ruling 5); a no is not a row in "Erledigt".
     From 1100px the requests are a list with the selected one beside it (the oldest by default, the next one after a
     decision); below, each row opens in place. `request` (`?request=<id>`, from the digest and Today's "Ansehen") opens one,
     or says it was decided meanwhile. -->
<script setup lang="ts">
import { api } from '#convex/api'
import type { Schema } from '@lupinum/ginko/internal'
import { useEventListener, useMediaQuery, useMounted, useResizeObserver } from '@vueuse/core'
import { Button } from '@studio/components/ui/button'
import { Skeleton } from '@studio/components/ui/skeleton'
import { opErrorOf } from '../composables/useOps'
import { useTextOf } from '../composables/useTextOf'
import type { ProposalRow } from '../utils/review'
import { whenFull } from '../utils/when'
import { isYou, whoText } from '../utils/who'

const props = defineProps<{
  site: string
  schema: Schema
  manager: boolean
  held: ReadonlySet<string>
  mine?: boolean
  ai?: boolean
  brick?: string
  entry?: string
  request?: string
}>()
const { t, format } = useI18n()

const PAGE = 50
// Owners and admins get every open request of the site, everyone else their own (proposals.list decides).
const list = useConvexPaginatedQuery(api.proposals.list, () => ({ site: props.site, status: 'open' as const, order: 'oldest' as const }), { initialNumItems: PAGE })
const own = useConvexQuery(api.proposals.mine, () => ({ site: props.site }))

type Rejected = NonNullable<typeof own.data.value>['rejected'][number]
const matches = (p: { mine: boolean; via: string; brick: string; entry: string | null }) =>
  (!props.mine || p.mine) && (!props.ai || p.via === 'agent') && (!props.brick || p.brick === props.brick) && (!props.entry || p.entry === props.entry)
const queue = computed(() => (list.data.value ?? []).filter(matches))
const rejected = computed(() => (own.data.value?.rejected ?? []).filter(matches))
const count = computed(() => queue.value.length + rejected.value.length)
const loading = computed(() => list.data.value === undefined && !list.error.value)
const emit = defineEmits<{ empty: [empty: boolean | undefined] }>()
/** For the page (F9): true when the group has no rows, undefined while its reads load. */
watch(() => (list.error.value ? false : list.data.value === undefined || own.data.value === undefined ? undefined : count.value === 0), (v) => emit('empty', v), { immediate: true })

const textOf = useTextOf(() => ({ timeZone: props.schema.timeZone, main: props.schema.locales[0] }))
const rejectedText = (p: Rejected) => {
  const reason = textOf(p.reasonMsg, p.reason ?? '')
  return isYou(p.decidedBy) ? t('changes.rejectedByYou', { reason }) : t('changes.rejectedBy', { who: p.decidedBy ? whoText(p.decidedBy, t) : t('who.member'), reason })
}
/** "Korrigieren" opens the request's task on its entry with its values; only for one made in the Studio, with that task. */
const fixLink = (p: { proposal: string; via: string; task: string | null; entry: string | null }) =>
  (p.via === 'ui' && p.task && p.entry && (props.manager || props.held.has(p.task)) ? `/s/${props.site}?task=${encodeURIComponent(p.task)}&reopen=${p.proposal}` : undefined)
const fixOf = (p: ProposalRow) => (p.mine && !p.canDecide ? fixLink(p) : undefined)

// Wide: one selected request beside the list. When it leaves the list (decided here or elsewhere), the one that took
// its place is selected: the next one, or the new last one. Only after mounting: the server renders the narrow form.
const mounted = useMounted()
const wideScreen = useMediaQuery('(min-width: 1100px)')
const wide = computed(() => mounted.value && wideScreen.value)
const selectedId = ref<string>()
const at = ref(0)
const selected = computed(() => queue.value.find((p) => p.proposal === selectedId.value) ?? queue.value[Math.min(at.value, queue.value.length - 1)])
watch([selected, queue], ([p, rows]) => {
  if (!p) return
  const left = !!selectedId.value && selectedId.value !== p.proposal && !rows.some((r) => r.proposal === selectedId.value)
  selectedId.value = p.proposal
  at.value = rows.indexOf(p)
  // The decided one's pane went with the focus in it: the next one's heading takes it.
  if (left && wide.value) void nextTick(() => { if (document.activeElement === document.body) document.getElementById('review-detail-title')?.focus() })
})
// Narrow: a row answered or taken back went with the focus in it: the part's heading takes it (round T12).
watch(() => queue.value.map((p) => p.proposal), (now, before) => {
  if (wide.value || !before?.some((id) => !now.includes(id))) return
  void nextTick(() => { if (document.activeElement === document.body) document.getElementById('changes-waiting')?.focus() })
})

// Wide: the detail is sticky under the page head and never taller than the window below where it starts, so its answer
// bar is in view without a page scroll (F5). Where the pair starts on the page, measured when the layout moves.
const pair = useTemplateRef<HTMLElement>('pair')
const pairTop = ref<number>()
function measure() {
  const el = pair.value
  pairTop.value = el && wide.value ? Math.round(el.getBoundingClientRect().top + window.scrollY) : undefined
}
useResizeObserver(() => (wide.value ? document.body : null), measure)
useEventListener('resize', measure)
watch(wide, () => nextTick(measure))

// Narrow: rows that open in place, several at once.
const openIds = ref(new Set<string>())
function toggle(id: string) {
  const next = new Set(openIds.value)
  if (!next.delete(id)) next.add(id)
  openIds.value = next
}

/** A link to a request that is no longer open: everything is loaded and it is not there. */
const gone = ref(false)
onMounted(() => {
  const id = props.request
  if (!id) return
  openIds.value = new Set([id])
  selectedId.value = id
  // Once found, it stays found: deciding it here removes it from the list, which is not "decided meanwhile".
  let seen = false
  watch(
    () => [(list.data.value ?? []).some((p) => p.proposal === id), list.isExhausted.value] as const,
    ([found, loaded]) => {
      if (found) seen = true
      gone.value = !seen && loaded
      if (found) nextTick(() => document.getElementById(id)?.scrollIntoView({ block: 'nearest' }))
    },
    { immediate: true },
  )
})
const when = (at: number) => whenFull(at, props.schema.timeZone, format)
</script>

<template>
  <section class="grid gap-3" aria-labelledby="changes-waiting">
    <div class="grid gap-0.5">
      <h2 id="changes-waiting" tabindex="-1" class="text-base font-semibold outline-none">{{ t('changes.waiting.title') }}</h2>
      <p class="text-[13px] text-muted-foreground">{{ count ? t('changes.count', { count, text: t('changes.waiting.lede') }) : t('changes.waiting.lede') }}</p>
    </div>
    <p v-if="list.error.value" class="font-medium text-destructive" role="alert">{{ opErrorOf(list.error.value, t('basics.loadFailed')).message }}</p>
    <p v-if="gone" class="max-w-[65ch] rounded-lg bg-muted/50 px-4 py-3 text-sm" role="status">{{ t('changes.gone') }}</p>

    <div v-if="queue.length" ref="pair" :class="wide && 'grid grid-cols-[minmax(0,380px)_minmax(0,1fr)] items-start gap-6'" :style="pairTop === undefined ? undefined : { '--pair-top': `${pairTop}px` }">
      <div class="grid gap-3">
        <ul class="m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0" :aria-label="t('changes.waiting.title')">
          <ReviewItem
            v-for="p in queue" :key="p.proposal"
            :site="site" :schema="schema" :proposal="p" :fix="fixOf(p)"
            :variant="wide ? 'select' : 'row'"
            :open="wide ? selected?.proposal === p.proposal : openIds.has(p.proposal)"
            @toggle="wide ? (selectedId = p.proposal) : toggle(p.proposal)"
          />
        </ul>
        <Button v-if="list.canLoadMore.value || list.isLoadingMore.value" type="button" variant="outline" class="justify-self-start" :disabled="!list.canLoadMore.value" @click="list.loadMore(PAGE)">{{ t('basics.loadMore') }}</Button>
      </div>
      <ReviewItem v-if="wide && selected" :key="selected.proposal" :site="site" :schema="schema" :proposal="selected" :fix="fixOf(selected)" variant="pane" open />
    </div>
    <div v-else-if="loading" class="divide-y overflow-hidden rounded-xl border bg-card" :class="wide && 'max-w-[380px]'" aria-hidden="true">
      <div v-for="n in 2" :key="n" class="grid gap-2 px-4 py-4"><Skeleton class="h-4 w-3/4" /><Skeleton class="h-3 w-1/2" /></div>
    </div>

    <!-- The asker's requests that got a no: the reason, and "Korrigieren" while it is still the thing to fix. -->
    <ul v-if="rejected.length" class="m-0 list-none divide-y rounded-xl border bg-card p-0" :aria-label="t('changes.notApproved')">
      <li v-for="p in rejected" :key="p.proposal" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5" data-rejected>
        <div class="grid min-w-0 flex-1 gap-0.5">
          <p class="font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">{{ textOf(p.msg, p.sentence) }}</p>
          <p class="[overflow-wrap:anywhere] min-[900px]:text-sm">{{ rejectedText(p) }}</p>
          <p class="text-[13px] text-muted-foreground tabular-nums">{{ when(p.decidedAt ?? p.createdAt) }}</p>
        </div>
        <Button v-if="fixLink(p)" as-child variant="outline" size="sm"><NuxtLink :to="fixLink(p)">{{ t('changes.fix') }}</NuxtLink></Button>
      </li>
    </ul>
    <p v-if="!loading && !list.error.value && !count" class="text-muted-foreground min-[900px]:text-sm">{{ t('changes.waiting.empty') }}</p>
  </section>
</template>
