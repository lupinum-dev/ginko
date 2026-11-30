<!-- Heute (UI.md 3, slice 5) in groups: "Wartet auf dich" (what needs the person and is not a task button), then
     "Schnell ändern", one grid of area cards in schema order, every brick with tasks the person may do, each task
     button once; a plan brick sits in the card of the brick it plans; then "Passiert von selbst" (the next planned
     things and what changed since yesterday). What the cards read and show is useTodayAreas;
     this page owns the sheets and the writes. Generic: nothing here knows the restaurant. -->
<script setup lang="ts">
import { provide } from 'vue'
import { taskShape } from '@lupinum/ginko/internal'
import type { Entry } from '../../../composables/useSiteData'
import { useTodayAreas, type HeldView } from '../../../composables/useTodayAreas'
import { taskRef, titleOf, type Task } from '../../../utils/content'
import { shownLabel } from '../../../utils/labels'
import type { OwnRow } from '../../../utils/today'
import { useTextOf } from '../../../composables/useTextOf'
import { whoText } from '../../../utils/who'
import { api } from '#convex/api'
import EntryRemoveDialog, { type EntryUses, type TrashOverflow } from '../../../components/EntryRemoveDialog.vue'
import ChangesPlanned from '../../../components/ChangesPlanned.vue'
import TodayCard from '../../../components/today/TodayCard.vue'
import TodayRecent from '../../../components/today/TodayRecent.vue'
import TodayDrafts from '../../../components/TodayDrafts.vue'
import TodayWaiting, { type WaitRow } from '../../../components/today/TodayWaiting.vue'
import { Button } from '@studio/components/ui/button'
import { TODAY } from '../../../components/today/context'
import { earlierOf, entryIn, periodOfTask, repeatsOf } from '../../../utils/periods'
import { useLift } from '../../../composables/useLift'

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

// The open sheet: a task, and for edit tasks the entry; `reopen` is a rejected own proposal it starts from. A period task
// (`repeats`) carries its period, the entry it found there, and the earlier entry a new period copies (`copyId`, null for
// none); `adopted`: the sheet took over the entry someone made meanwhile and stays open while it loads.
const open = ref<{ key: string; task: Task; entryId?: string; reopen?: string; period?: { start: string; end: string }; copyId?: string | null; adopted?: boolean } | null>(null)
/** The open task's entry, live: the sheet sees changes others save meanwhile, and keeps it when someone removes it (N1). */
const openRead = useConvexQuery(api.entries.get, () => (open.value?.entryId ? { site: s.slug.value, entry: open.value.entryId } : 'skip'))
const { entry: openEntry, removed: openRemoved } = useKeptEntry(
  () => open.value?.entryId,
  () => { const e = openRead.data.value; return e && !e.deleted && e._id === open.value?.entryId ? e : undefined },
)
/** The earlier entry a new period starts from, whole (the Today list holds slim rows). */
const copyRead = useConvexQuery(api.entries.get, () => (open.value?.copyId ? { site: s.slug.value, entry: open.value.copyId } : 'skip'))
const copyEntry = computed(() => {
  // No copy (another task, an entry exists, no earlier one): null; still loading: undefined, and the sheet waits.
  if (!open.value?.copyId) return null
  const e = copyRead.data.value
  return e && !e.deleted && e._id === open.value?.copyId ? e : undefined
})
/** A create task points out a new entry that is already there (same title, still on the website). */
const twinRead = useConvexQuery(api.entries.titles, () => (open.value?.task.kind === 'create' && s.schema.value?.bricks[open.value.key]?.kind === 'collection' ? { site: s.slug.value, brick: open.value.key, language: locale.value } : 'skip'))
const existing = computed(() => {
  const brick = open.value ? s.schema.value?.bricks[open.value.key] : undefined
  if (!brick || !twinRead.data.value) return undefined
  return twinRead.data.value.filter((e) => e.until === undefined || e.until >= s.today.value).map((e) => e.title ?? shownLabel(brick.label, s.main.value))
})
const picking = ref<{ key: string; task: Task } | null>(null)
// The pick list groups by a choice field and shows prices, so it reads the entries of its one brick while open: slim
// rows (titles, choices, prices), not whole entries; the sheet that edits the pick reads it whole.
const pickRead = useConvexQuery(api.entries.ofBricks, () => (picking.value ? { site: s.slug.value, bricks: [picking.value.key], slim: true } : 'skip'))

// Closing the sheets returns the focus to the button that started the task; the sheets are removed, so the browser has nowhere to put it back.
let launcher: HTMLElement | null = null
watch([open, picking], ([sheet, pick]) => {
  if (sheet || pick || !launcher) return
  const button = launcher
  launcher = null
  nextTick(() => { if (button.isConnected) button.focus() })
})

/** Remembers what started a sheet: the given element (the "⋯" trigger of a menu item), else the focused one. */
function launchedFrom(el?: HTMLElement) {
  if (el) launcher = el
  else if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) launcher = document.activeElement
}

/**
 * A task waits for the entries: a week's task would open as an empty week without last week's copy, and a task with a
 * day could be pressed although it is entered already (rule 3 reads the values of today from them).
 */
const waits = (task: Task) => (taskShape(task).time !== 'now') && areas.shownRead.data.value === undefined

function start(key: string, task: Task, from?: HTMLElement) {
  if (waits(task)) return
  launchedFrom(from)
  const brick = s.schema.value!.bricks[key]!
  const repeats = repeatsOf(brick)
  if (task.kind === 'period' && repeats) {
    // The period as the server will read it at the press; its entry, else the newest earlier one to copy.
    const schema = s.schema.value!
    const period = periodOfTask(schema, repeats, task, s.today.value)
    const entry = entryIn(schema, repeats, entriesOf(key), period)
    open.value = { key, task, period, entryId: entry?._id, copyId: entry || !repeats.copyLast ? null : earlierOf(schema, repeats, entriesOf(key), period)?._id ?? null }
    return
  }
  if (task.kind === 'remove' || (task.kind === 'edit' && brick.kind === 'collection')) {
    picking.value = { key, task }
    return
  }
  open.value = { key, task, entryId: task.kind === 'edit' ? singleOf(key)?._id : undefined }
}
/** "Korrigieren": the rejected proposal's task on its entry, starting from the proposal's values. */
function fix(key: string, p: OwnRow) {
  const task = fixTask(key, p)
  if (!task || !p.entry) return
  launchedFrom()
  open.value = { key, task, entryId: p.entry, reopen: p.proposal }
}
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

function picked(entry: Entry) {
  const p = picking.value!
  picking.value = null
  if (p.task.kind === 'remove') return removeEntry(p.key, entry, p.task)
  open.value = { key: p.key, task: p.task, entryId: entry._id }
}

/** Entries whose removal is on its way, one per row: a row that finishes does not unlock another that still runs. */
const removing = reactive(new Set<string>())
const convex = useConvex()
/**
 * An entry other entries point at (N5), or one whose removal deletes older removed entries for good (a full trash): the
 * remove question with those lists. Other entries go at once, as before.
 */
const askRemove = ref<{ key: string; entry: Entry; task: Task; uses: EntryUses; overflow: TrashOverflow } | null>(null)
async function removeEntry(key: string, entry: Entry, task: Task) {
  removing.add(entry._id)
  try {
    // A failed lookup does not stop the removal: it only warns.
    const [uses, overflow] = await Promise.all([
      convex.query(api.entries.usedBy, { site: s.slug.value, entry: entry._id }).catch(() => []),
      convex.query(api.entries.trashOverflow, { site: s.slug.value, entry: entry._id }).catch(() => []),
    ])
    if (uses.length || overflow.length) askRemove.value = { key, entry, task, uses, overflow }
    else await removeNow(key, entry, task)
  } finally {
    removing.delete(entry._id)
  }
}
async function removeNow(key: string, entry: Entry, task: Task) {
  await ops.removeEntry(entry._id, entry.lifeRev, taskRef(key, task), titleOf(s.schema.value!.bricks[key]!, entry.data, s.main.value), entry.state === 'draft')
}
async function confirmRemove() {
  const ask = askRemove.value
  if (!ask) return
  removing.add(ask.entry._id)
  try {
    await removeNow(ask.key, ask.entry, ask.task)
    askRemove.value = null
  } finally {
    removing.delete(ask.entry._id)
  }
}

const { lifting, lift: liftChange } = useLift(ops, useToast().show)
/** "Aufheben" / "Jetzt beenden" on Today: the change goes, the website shows the normal values at once. */
function lift(held: HeldView): Promise<boolean> {
  return liftChange(held.id, held.lift?.task, held.lift?.said)
}

/** A listed entry opens in its edit task's sheet; the row gets the focus back. */
function openRow(key: string, task: Task, entryId: string) {
  launchedFrom()
  open.value = { key, task, entryId }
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

    <!-- An edit task opens once its entry is here, so the form starts from the stored values. -->
    <TaskSheet
      v-if="open && s.schema.value && (!open.entryId || openEntry || open.adopted) && copyEntry !== undefined"
      :site="s.slug.value"
      :brick-key="open.key"
      :brick="s.schema.value.bricks[open.key]!"
      :task="open.task"
      :entry="openEntry"
      :main="s.main.value"
      :locales="s.schema.value.locales"
      :schema="s.schema.value"
      :remove-task="sections.find((x) => x.key === open!.key)?.remove"
      :removed="openRemoved"
      :may-restore="s.isManager.value || !!sections.find((x) => x.key === open!.key)?.remove"
      :existing="existing"
      :reopen="open.reopen"
      :approval="!s.isManager.value && s.needsYes(open.key, open.task)"
      :period="open.period"
      :copy-from="copyEntry"
      @entry="(id) => { if (open) Object.assign(open, { entryId: id, adopted: true }) }"
      @close="open = null"
    />
    <EntryRemoveDialog
      v-if="askRemove && s.schema.value"
      :open="true" :slug="s.slug.value" :uses="askRemove.uses" :overflow="askRemove.overflow" :busy="removing.has(askRemove.entry._id)" :draft="askRemove.entry.state === 'draft'"
      :title="titleOf(s.schema.value.bricks[askRemove.key]!, askRemove.entry.data, s.main.value)"
      @update:open="askRemove = null" @confirm="confirmRemove"
    />
    <PickSheet
      v-if="picking && s.schema.value && pickRead.data.value"
      :brick="s.schema.value.bricks[picking.key]!"
      :task="picking.task"
      :entries="pickRead.data.value"
      :main="s.main.value"
      :site="s.slug.value"
      @pick="picked"
      @close="picking = null"
    />
  </div>
</template>
