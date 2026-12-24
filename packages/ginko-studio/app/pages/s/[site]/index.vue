<!-- Heute (UI.md 3, slice 5) in groups: "Wartet auf dich" (what needs the person and is not a task button), then
     "Schnell ändern", one grid of area cards in schema order, every brick with tasks the person may do, each task
     button once; a plan brick sits in the card of the brick it plans; then "Passiert von selbst" (the next planned
     things and what changed since yesterday). What the cards read and show is useTodayAreas; the task sheets are
     useTaskRunner and TaskHost (shared with the website view); this page owns the other writes. Generic: nothing here
     knows the restaurant. -->
<script setup lang="ts">
import { provide } from 'vue'
import { useTodayAreas, type HeldView } from '../../../composables/useTodayAreas'
import { shownLabel } from '../../../utils/labels'
import type { OwnRow } from '../../../utils/today'
import { useTextOf } from '../../../composables/useTextOf'
import { whoText } from '../../../utils/who'
import ChangesPlanned from '../../../components/ChangesPlanned.vue'
import TodayCard from '../../../components/today/TodayCard.vue'
import TodayRecent from '../../../components/today/TodayRecent.vue'
import TodayDrafts from '../../../components/TodayDrafts.vue'
import TodayWaiting, { type WaitRow } from '../../../components/today/TodayWaiting.vue'
import { Button } from '@studio/components/ui/button'
import { TODAY } from '../../../components/today/context'
import { useLift } from '../../../composables/useLift'
import { useTaskRunner } from '../../../composables/useTaskRunner'
import TaskHost from '../../../components/TaskHost.vue'

definePageMeta({ layout: 'site' })

const { t, format, locale } = useI18n()
const s = await useSiteData()
useHead(() => ({ title: t('site.title.quick', { site: s.site.value?.name ?? t('site.fallback.site') }) }))
const ops = useOps(s.slug)
const areas = useTodayAreas(s)
const { sections, views, entriesOf, singleOf, ownRead, ownLine, ownWhen, fixTask, waiting, drafts, ready, loadError } = areas

// An owner or admin without quick tasks has nothing to do here: Content is the place.
watchEffect(() => {
  if (s.schema.value && !sections.value.length && s.isManager.value) navigateTo(`/s/${s.slug.value}/all`, { replace: true })
})

// Opening tasks and their sheets (useTaskRunner, shown by <TaskHost>): the same as on the website view.
const runner = useTaskRunner(s, {
  entriesOf, singleOf, fixTask,
  loaded: () => areas.shownRead.data.value !== undefined,
  removeTaskOf: (key) => sections.value.find((x) => x.key === key)?.remove,
})
const { start, waits, fix, openRow, removeEntry, removing } = runner

// "Korrigieren" on Changes and the rejection mail link here with ?task=<brick.task>&reopen=<proposal>: opened once,
// then the address drops it. A rejection that is no longer to fix (fixed, or changed since) opens nothing.
const route = useRoute()
let linked: string | undefined
watch([() => route.query.reopen, () => ownRead.data.value, () => s.schema.value], () => {
  // proposals.mine renders on the server: opening the sheet (focus, the address) belongs to the browser.
  if (import.meta.server) return
  const { task, reopen } = route.query
  if (typeof reopen !== 'string') linked = undefined
  if (typeof task !== 'string' || typeof reopen !== 'string' || reopen === linked || !ownRead.data.value || !s.schema.value) return
  linked = reopen
  const p = ownRead.data.value.rejected.find((r) => r.proposal === reopen && r.task === task && r.via === 'ui')
  if (p) fix(task.split('.')[0]!, p)
  navigateTo({ path: route.path, query: {} }, { replace: true })
}, { immediate: true })

const { lifting, lift: liftChange } = useLift(ops, useToast().show)
/** "Aufheben" / "Jetzt beenden" on Today: the change goes, the website shows the normal values at once. */
function lift(held: HeldView): Promise<boolean> {
  return liftChange(held.id, held.lift?.task, held.lift?.said)
}

const labelOf = (key: string) => shownLabel(s.schema.value!.bricks[key]!.label, s.main.value)

// "Wartet auf dich" in words, one action per row (TodayWaiting fills the first one: the page's one filled button).
const textOf = useTextOf(() => ({ timeZone: s.schema.value?.timeZone, main: s.main.value }))
const changes = computed(() => `/s/${s.slug.value}/changes`)
const rows = computed<WaitRow[]>(() => waiting.value.map((item): WaitRow => {
  switch (item.kind) {
    // A plan that did not go online opens the entry (D104). One entry can have a stopped plan and stopped changes: a
    // change's row is keyed by the change.
    case 'stopped': {
      const row = item.row
      const by = row.mine ? t('today.stopped.byYou') : row.by ? t('today.stopped.by', { who: whoText(row.by, t) }) : undefined
      return {
        id: `s-${stoppedChangeId(row) ?? row.entry}`, kind: 'notLive',
        lines: [{ text: textOf(row.title, row.titleText) }, { text: textOf(row.cause, row.causeText) }, ...(by ? [{ text: by }] : [])],
        action: { label: t('today.waiting.open'), to: `/s/${s.slug.value}/all/${row.brick}/${row.entry}` },
      }
    }
    case 'review': return { id: 'review', kind: 'review', lines: [{ text: t('site.quick.toReview', { count: item.count }) }], action: { label: t('nav.review'), to: changes.value } }
    case 'rejected': {
      const reason = item.p.reason ?? ''
      return {
        id: `r-${item.p.proposal}`, kind: 'rejected',
        lines: [{ text: ownLine(item.p) }, { text: item.p.decidedBy ? t('today.rejectedBy', { who: whoText(item.p.decidedBy, t), reason }) : t('site.quick.rejected', { reason }), warn: true }],
        action: item.fix ? { label: t('site.quick.fix'), run: () => fix(item.key, item.p) } : { label: t('today.waiting.inHistory'), to: changes.value },
      }
    }
    case 'unsaved': {
      const row = item.row
      const task = row.task
      return {
        // The time on its own line: in one string it broke the title in the middle of the date.
        id: `u-${row.key}`, kind: 'unsaved', lines: [{ text: row.label }, { text: row.name !== row.area ? `${row.area} · ${row.time}` : row.time }],
        action: { label: t('site.quick.drafts.continue'), to: row.to, run: task ? () => start(task.brick, task.task) : undefined },
      }
    }
    // A due area: its status line and its first task (the card's main button).
    case 'due': {
      const sec = sections.value.find((x) => x.key === item.key)!
      const task = sec.split.buttons[0] ?? sec.split.more[0]
      const status = areas.sectionStatus(sec)?.text ?? t('today.due.badge')
      return {
        id: `d-${item.key}`, kind: 'due', lines: [{ text: t('today.dueRow', { area: labelOf(item.key), status }) }],
        action: task ? { label: shownLabel(task.label, s.main.value), run: () => start(item.key, task) } : { label: t('today.waiting.open'), to: `/s/${s.slug.value}/all/${item.key}` },
      }
    }
  }
}))
/**
 * The drafts line: „Noch nicht online: 3 Entwürfe und 1 unveröffentlichte Änderung“ (staff: „Von dir, …“), each part
 * only when not 0. It counts the rows it opens: at most ten, in area order, then "{n} weitere".
 */
const DRAFTS_SHOWN = 10
const draftsAll = ref(false)
const draftsTotal = computed(() => drafts.value.reduce((n, area) => n + area.rows.length, 0))
const draftsText = computed(() => {
  const d = drafts.value.reduce((n, area) => n + area.rows.filter((e) => e.state === 'draft').length, 0)
  const c = draftsTotal.value - d
  const parts = [...(d ? [t('today.drafts.drafts', { count: d })] : []), ...(c ? [t('today.drafts.changes', { count: c })] : [])]
  if (!parts.length) return undefined
  return t(s.isManager.value ? 'today.drafts.lineAll' : 'today.drafts.line', { parts: new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(parts) })
})
/** The areas under the drafts line, each with its share of the ten rows (every row once "{n} weitere" is pressed). */
const draftAreas = computed(() => {
  let left = draftsAll.value ? Infinity : DRAFTS_SHOWN
  return drafts.value.flatMap((area) => {
    const limit = Math.min(area.rows.length, left)
    left -= limit
    return limit ? [{ sec: sections.value.find((x) => x.key === area.key)!, limit }] : []
  })
})
/** The button goes away, so focus moves to the step of the first row that was hidden. */
function moreDrafts() {
  draftsAll.value = true
  nextTick(() => document.querySelectorAll<HTMLElement>('#own-drafts-rows li')[DRAFTS_SHOWN]?.querySelector<HTMLElement>('a[href], button')?.focus())
}
const waitState = computed(() => (loadError.value ? 'error' : ready.value ? 'ready' : 'loading'))

/** The dated change a stopped tile stands for (entries.stoppedPlans adds `change: { id, from }`), or none for a plan. */
function stoppedChangeId(row: object): string | undefined {
  const change = 'change' in row ? row.change : undefined
  return change && typeof change === 'object' && 'id' in change && typeof change.id === 'string' ? change.id : undefined
}

provide(TODAY, reactive({
  slug: s.slug, main: s.main, isManager: s.isManager, today: s.today, timeZone: computed(() => s.schema.value?.timeZone ?? 'UTC'),
  removing, lifting, entriesOf, isTimed: areas.isTimed,
  contentFailed: computed(() => !!areas.shownRead.error?.value && areas.shownRead.data.value === undefined),
  start, waits, withYes: s.withYes, asked: areas.askedToPublish, openRow, remove: removeEntry, lift, showExpired: areas.showExpired, expand: areas.expand,
}))
</script>

<template>
  <div class="@container w-full max-w-[1400px] px-4 pt-4 pb-10 min-[900px]:px-8 min-[900px]:pt-[26px] min-[900px]:pb-12">
    <header class="mb-4 grid gap-2">
      <div class="flex flex-wrap items-baseline gap-x-3">
        <h1>{{ t('nav.quick') }}</h1>
        <p v-if="s.today.value" class="text-sm text-muted-foreground">{{ format.date(s.today.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) }}</p>
      </div>
    </header>

    <div class="grid gap-8">
      <!-- Without areas, the group shows only when something waits: a no, unsaved input or a stopped plan of Content. -->
      <TodayWaiting v-if="!s.schema.value || sections.length || rows.length || draftsText" :rows="rows" :drafts="draftsText" :state="waitState">
        <div v-for="{ sec, limit } in draftAreas" :key="sec.key" class="grid gap-1.5">
          <p class="text-[13px] font-medium text-muted-foreground">{{ labelOf(sec.key) }}</p>
          <TodayDrafts
            :slug="s.slug.value" :brick-key="sec.key" :brick="sec.brick" :entries="entriesOf(sec.key)" :tasks="sec.tasks"
            :with-yes="s.withYes.value" :asked="areas.askedToPublish.value" :limit="limit"
            :is-manager="s.isManager.value" :main="s.main.value" :time-zone="s.schema.value?.timeZone ?? 'UTC'"
          />
        </div>
        <Button v-if="!draftsAll && draftsTotal > DRAFTS_SHOWN" type="button" variant="ghost" size="sm" class="justify-self-start max-[639px]:min-h-12" data-test="drafts-more" @click="moreDrafts">
          {{ t('today.waiting.more', { count: draftsTotal - DRAFTS_SHOWN }) }}
        </Button>
      </TodayWaiting>
      <p v-if="!sections.length && s.schema.value" class="rounded-[14px] border bg-card p-[18px] text-muted-foreground">{{ t('site.quick.nothingForYou') }}</p>
      <section v-else class="grid gap-3" aria-labelledby="today-quick">
        <h2 id="today-quick" class="text-base font-semibold">{{ t('today.groups.quick') }}</h2>
        <div class="grid grid-cols-1 gap-3 @[680px]:grid-cols-2 @[680px]:gap-4 @[1060px]:grid-cols-3">
          <TodayCard v-for="card in sections" :key="card.key" :card="card" :views="views" :own-line="ownLine" :own-when="ownWhen" />
        </div>
      </section>
      <!-- What the website does at its time, and what changed it since yesterday without the person's own press. -->
      <section v-if="s.schema.value && s.today.value" class="grid gap-6" aria-labelledby="today-auto">
        <h2 id="today-auto" class="text-base font-semibold">{{ t('today.groups.auto') }}</h2>
        <div class="grid gap-3">
          <ChangesPlanned :site="s.slug.value" :schema="s.schema.value" :title="t('today.next.title')" :limit="5" />
          <div><Button as-child variant="outline" size="sm" class="max-[639px]:min-h-12"><NuxtLink :to="changes">{{ t('today.next.all') }}</NuxtLink></Button></div>
        </div>
        <TodayRecent :site="s.slug.value" :schema="s.schema.value" :today="s.today.value" />
      </section>
    </div>

    <TaskHost :runner="runner" :site="s" />
  </div>
</template>
