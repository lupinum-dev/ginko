<!-- One area: a single's form, or a collection's entries (with order and the removed ones). -->
<script setup lang="ts">
import { ChevronDownIcon, ChevronUpIcon, PlusIcon } from '@lucide/vue'
import { api } from '#convex/api'
import { shownUntil, statusOf, treeOf, type EntryStatus } from '@lupinum/ginko/internal'
import { periodTitle, repeatsOf } from '../../../../../utils/periods'
import { useFreePeriods } from '../../../../../composables/useFreePeriods'
import { languageName, listingDetail } from '../../../../../utils/content'
import { rowView } from '../../../../../utils/rowView'
import type { ListSort } from '../../../../../components/SavedViews.vue'
import { opErrorOf } from '../../../../../composables/useOps'
import { useCrumbs } from '../../../../../composables/usePageHeader'
import { Badge } from '@studio/components/ui/badge'
import { Button } from '@studio/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@studio/components/ui/dropdown-menu'
import { Skeleton } from '@studio/components/ui/skeleton'

definePageMeta({ layout: 'site' })
const route = useRoute()
const s = await useSiteData()
const { editable, tasksFor } = allAccess(s)
const key = computed(() => String(route.params.brick))
const brick = computed(() => s.schema.value?.bricks[key.value])
const access = computed(() => (brick.value ? tasksFor(key.value, brick.value) : undefined))
const allowed = computed(() => editable.value.some(([k]) => k === key.value))
const { shown, currency } = useStudioSite()
const { t, format, locale: uiLocale } = useI18n()
useHead(() => ({ title: t('site.title.area', { area: brick.value ? shown(brick.value.label) : t('site.fallback.area') }) }))
// A single's form (EntryEditor) replaces these crumbs with its own.
useCrumbs(() => [{ label: t('nav.all'), to: `/s/${s.slug.value}/all` }, { label: brick.value ? shown(brick.value.label) : t('site.fallback.area') }])

// Search and sort of the list (UI.md 10.6) run on the server (entries.list), which sends the first `limit` rows.
// Entries match by text in every language. The search box asks once typing pauses.
const PAGE = 50
const search = ref('')
const asked = ref('')
let typing: ReturnType<typeof setTimeout> | undefined
watch(search, (text) => {
  clearTimeout(typing)
  typing = setTimeout(() => { asked.value = text.trim() }, 250)
})
onBeforeUnmount(() => clearTimeout(typing))
const sort = ref<ListSort | undefined>()
const narrowed = computed(() => !!search.value.trim() || !!sort.value)
const limit = ref(PAGE)
watch([key, asked, sort], () => { limit.value = PAGE })
const list = useConvexQuery(api.entries.list, () => (brick.value?.kind === 'collection' && allowed.value
  ? { site: s.slug.value, brick: key.value, ...(asked.value ? { search: asked.value } : {}), ...(sort.value ? { sort: sort.value } : {}), limit: limit.value, language: uiLocale.value }
  : 'skip'), { keepPreviousData: true })
// While a new answer loads (another search, more rows), the last one stays on screen, dimmed. Nuxt keys the page
// by its path, so each area has its own list and never shows another area's last answer. When the new answer
// fails, the last one also stays (better-convex marks it stale): the page says why and does not dim it as loading.
// `list.isStale` (the shown page is not the answer to the current arguments) guards the search box and the empty
// state; `loading` (an answer is on its way) only drives the dimming and aria-busy.
const page = computed(() => list.data.value)
const rows = computed(() => page.value?.rows ?? [])
const total = computed(() => page.value?.total ?? 0)
const loading = computed(() => list.isStale.value && !list.error.value)
type Row = (typeof rows.value)[number]

const single = useConvexQuery(api.entries.single, () => (brick.value?.kind === 'single' && allowed.value ? { site: s.slug.value, brick: key.value } : 'skip'))
const manual = computed(() => brick.value?.kind === 'collection' && brick.value.order === 'manual')
// A docs-like collection shows its navigation as the website does; a search or sort shows the plain list.
const tree = computed(() => !!brick.value && !!treeOf(brick.value) && !narrowed.value)
// The tree's language: the Studio's when the site has it, else the main one. Titles are the entry's one name in the main
// language (D12); headings, labels and badges follow this language (headings are renamed in it).
const treeLanguage = computed(() => s.schema.value?.locales.find((l) => l === uiLocale.value) ?? s.main.value)
const canCreate = computed(() => !!access.value && (access.value.all || !!access.value.create))
// The tree on screen: "New" starts its sections and tabs through it.
const navTree = ref<{ startHeading: (field: 'section' | 'tab') => void; hasTabs: boolean }>()

// A repeating collection names each entry by its period ("Woche vom 23. bis 29. Nov."), never by its first day.
const repeats = computed(() => repeatsOf(brick.value))
const rowTitle = (row: Row) => (brick.value && periodTitle(brick.value, row.dates as Record<string, unknown>)) || row.title || (brick.value ? shown(brick.value.label) : '')
// "Neu" offers a free period (the running or the coming one without an entry); with none it says why instead.
const free = useFreePeriods({ site: () => s.slug.value, schema: () => s.schema.value, key: () => key.value, today: () => s.today.value })
const noneFree = computed(() => !!free.value && !free.value.length)

/** The one status of a row (D113), on the site's day: the same `statusOf` the server's readers ask. */
function rowStatus(row: Row): EntryStatus | undefined {
  const b = brick.value
  const site = s.schema.value
  if (!b || !site) return undefined
  return statusOf(b, {
    data: row.dates,
    state: row.state ?? 'live',
    ...(row.publishAt === undefined ? {} : { publishAt: row.publishAt }),
    ...(row.pending ? { unpublished: row.pending } : {}),
    ...(row.changes ? { changes: row.changes } : {}),
    ...(row.stopped ? { stopped: row.stopped } : {}),
    ...(row.requests ? { requests: row.requests } : {}),
  }, s.today.value, site.week)
}

/**
 * The badges and the first action of each row (utils/rowView: R5, R11). An entry that ended names its last day, except a
 * period or a date range, which is just over ("vorbei").
 */
const views = computed(() => {
  const site = s.schema.value
  const b = brick.value
  const out = new Map<string, ReturnType<typeof rowView>>()
  if (!site || !b) return out
  const words = { t, format }
  // The rights come from the same `tasksFor` as the editor (F7), so no button leads to a form the person may not change.
  const overOnly = !!repeats.value || (b.kind === 'collection' && !!b.showUntil && b.fields[b.showUntil.field]?.type === 'daterange')
  const may = access.value
  const canEdit = !!may && (may.all || !!may.save)
  for (const row of rows.value) {
    const st = rowStatus(row)
    if (!st) continue
    const endedOn = st.now === 'ended' && !overOnly ? shownUntil(b, row.dates, site.week) : undefined
    out.set(row._id, rowView(st, { approver: s.isManager.value, timeZone: site.timeZone, today: s.today.value, main: site.locales[0]!, repeats: !!repeats.value, canEdit, ...(endedOn ? { endedOn } : {}) }, words))
  }
  return out
})

/** The row's first action as a list of none or one, for the template. */
const actionsOf = (row: Row) => {
  const action = views.value.get(row._id)?.action
  return action ? [action] : []
}

/** After "Anfrage zurücknehmen" the button goes; the focus goes to the row's title link, not to the page (F12). */
const focusRow = (id: string) => nextTick(() => document.getElementById(`row-${id}`)?.focus())

const moving = ref(false)
async function move(row: Row, by: -1 | 1) {
  moving.value = true
  try {
    await ops.moveEntry(row._id, by < 0 ? 'up' : 'down')
  } finally {
    moving.value = false
  }
}

const { data: removed, error: removedError } = useConvexQuery(api.entries.removed, () => (brick.value?.kind === 'collection' && access.value && (access.value.all || access.value.remove) ? { site: s.slug.value, brick: key.value } : 'skip'))
// One alert above both lists: a failed "Entfernt" keeps its last answer (an entry restored meanwhile still shows), so
// the page says it is out of date. The next write in this area runs both queries again.
const loadError = computed(() => list.error.value ?? removedError.value)
const ops = useOps(s.slug)
</script>

<template>
  <AllShell :slug="s.slug.value" :bricks="editable" :current="key" :back="{ to: `/s/${s.slug.value}/all`, label: t('site.all.allAreas') }">
    <p v-if="!brick" class="text-destructive">{{ t('site.area.missing') }}</p>
    <p v-else-if="!editable.some(([k]) => k === key)" class="text-muted-foreground">{{ t('site.area.noAccess') }}</p>
    <template v-else-if="brick.kind === 'single'">
      <EntryEditor
        v-if="single.data.value && s.site.value && s.schema.value"
        :site="s.site.value" :schema="s.schema.value" :brick-key="key" :brick="brick" :entry="single.data.value"
        :tasks="access?.all ? undefined : access" :can-remove="false"
      />
    </template>
    <div v-else class="max-w-[1200px] pb-10 min-[900px]:pb-12">
      <!-- The title row of StudioPage (AllShell already pads the cell). -->
      <header class="mb-5 flex flex-wrap items-start gap-x-4 gap-y-3">
        <h1 class="min-w-0 flex-1">{{ shownLabel(brick.label, s.main.value) }}</h1>
        <template v-if="canCreate && noneFree">
          <Button type="button" aria-disabled="true" aria-describedby="none-free"><PlusIcon aria-hidden="true" />{{ t('site.all.new') }}</Button>
          <p id="none-free" class="basis-full text-sm text-muted-foreground" data-test="none-free">{{ t('period.noneFree') }}</p>
        </template>
        <!-- A navigation tree's "New" also starts a section or a tab (owners and admins; the tree holds the dialog). -->
        <DropdownMenu v-else-if="canCreate && s.isManager.value && navTree">
          <DropdownMenuTrigger as-child>
            <Button type="button"><PlusIcon aria-hidden="true" />{{ t('site.all.new') }}<ChevronDownIcon class="opacity-70" aria-hidden="true" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="min-w-44">
            <DropdownMenuItem @select="navigateTo(`/s/${s.slug.value}/all/${key}/new`)">{{ t('site.tree.menuPage') }}</DropdownMenuItem>
            <DropdownMenuItem @select="navTree?.startHeading('section')">{{ t('site.tree.menuSection') }}</DropdownMenuItem>
            <DropdownMenuItem v-if="navTree.hasTabs" @select="navTree?.startHeading('tab')">{{ t('site.tree.menuTab') }}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button v-else-if="canCreate" as-child><NuxtLink :to="`/s/${s.slug.value}/all/${key}/new`"><PlusIcon aria-hidden="true" />{{ t('site.all.new') }}</NuxtLink></Button>
      </header>
      <!-- While the shown page is not the answer to the current arguments (loading, or that answer failed), it can be an
           empty search: the box stays (it may hold the focus) and no empty state shows. -->
      <SavedViews v-if="total || asked || search || (page && list.isStale.value)" v-model:search="search" v-model:sort="sort" :slug="s.slug.value" :brick-key="key" :brick="brick" />
      <p class="sr-only" aria-live="polite">{{ loading && asked ? t('site.all.searching') : '' }}</p>
      <p v-if="loadError" class="mb-3 font-semibold text-destructive" role="alert">{{ opErrorOf(loadError, t('basics.loadFailed')).message }}</p>
      <div v-if="!page || (!total && list.isStale.value)" v-show="!list.error.value" class="divide-y overflow-hidden rounded-xl border bg-card">
        <p class="sr-only" role="status">{{ t('entry.loading') }}</p>
        <div v-for="n in 4" :key="n" class="flex min-h-16 items-center px-4 py-3" aria-hidden="true">
          <div class="grid flex-1 gap-2"><Skeleton class="h-4 w-1/3" /><Skeleton class="h-3 w-24" /></div>
        </div>
      </div>
      <p v-else-if="!total && !asked" class="rounded-xl border bg-card px-4 py-8 text-center text-muted-foreground min-[900px]:text-sm">{{ t('site.all.noEntries') }}</p>
      <p v-else-if="!total" class="rounded-xl border bg-card px-4 py-8 text-center text-muted-foreground min-[900px]:text-sm">{{ t('basics.views.noMatch') }}</p>
      <NavTree
        v-else-if="tree && brick.kind === 'collection'" ref="navTree"
        :slug="s.slug.value" :brick-key="key" :brick="brick" :can-arrange="s.isManager.value" :can-create="canCreate" :language="treeLanguage"
      />
      <template v-else>
        <!-- A container: a row lays out by its own width, not the window's (the side column and the sidebar take room). -->
        <ol class="@container m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0 transition-opacity aria-busy:opacity-60" :aria-busy="loading || undefined">
          <!-- The title is the row's one link (its name is the title) and covers the row; badges and arrows sit above it. -->
          <li v-for="(e, i) in rows" :key="e._id" class="group/row relative flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 @min-[40rem]:min-h-13 @min-[40rem]:py-2.5 hover:bg-foreground/[0.03] focus-within:bg-foreground/[0.03]" :data-dim="(rowStatus(e)?.now ?? 'online') !== 'online' || undefined">
            <!-- The title keeps its line: it starts at 60 % of the row, so the button goes under it when both do not fit. -->
            <div class="min-w-0 flex-[1_1_60%]">
              <NuxtLink :id="`row-${e._id}`" :to="`/s/${s.slug.value}/all/${key}/${e._id}`" class="line-clamp-2 font-medium text-foreground no-underline outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/80 focus-visible:after:ring-inset group-data-dim/row:font-normal group-data-dim/row:text-muted-foreground min-[900px]:text-sm">{{ rowTitle(e) }}</NuxtLink>
              <span v-if="listingDetail(brick, e.dates, s.main.value, { t, format, currency: currency() })" class="block text-[13px] text-muted-foreground tabular-nums">{{ listingDetail(brick, e.dates, s.main.value, { t, format, currency: currency() }) }}</span>
              <!-- The badges wrap as a group under the title, and a long one wraps inside itself: none is ever cut off (F6). -->
              <div class="relative mt-1 flex flex-wrap items-center gap-1.5">
                <Badge v-for="b in views.get(e._id)?.badges ?? []" :key="b.key" :variant="b.tone" class="h-auto max-w-full whitespace-normal">{{ b.text }}</Badge>
                <TranslationBadges
                  v-for="g in e.gaps" :key="g.locale" :locale="g.locale" :missing="g.missing" :outdated="g.outdated"
                  :to="`/s/${s.slug.value}/all/${key}/${e._id}?lang=${g.locale}`" :label="t('basics.translation.open', { title: rowTitle(e), language: languageName(g.locale, uiLocale) })"
                />
              </div>
            </div>
            <!-- The first action (R5, R6): a border button when the row waits for a person, a plain one for a choice. Its name
                 says the row (F12). In a narrow row (a phone) it has its own line under the badges; the quiet ones pull back by the button's padding so their text lines up with the badges. -->
            <div v-if="actionsOf(e).length" class="relative flex items-center @max-[32rem]:order-last @max-[32rem]:basis-full">
              <template v-for="a in actionsOf(e)" :key="a.kind">
                <ProposalWithdraw v-if="a.kind === 'withdraw'" :proposal="a.request" :label="a.label" class="@max-[32rem]:-ml-3.5" :aria-label="t('site.action.named', { action: a.label, title: rowTitle(e) })" @withdrawn="focusRow(e._id)" />
                <Button v-else as-child :variant="a.needed ? 'outline' : 'ghost'" :class="['h-11 min-[900px]:h-9', !a.needed && '@max-[32rem]:-ml-3.5']" data-test="row-action">
                  <NuxtLink :to="a.kind === 'review' ? `/s/${s.slug.value}/changes?entry=${e._id}` : `/s/${s.slug.value}/all/${key}/${e._id}?do=${a.do}`" :aria-label="t('site.action.named', { action: a.label, title: rowTitle(e) })">{{ a.label }}</NuxtLink>
                </Button>
              </template>
            </div>
            <!-- Always in the row, after the badges: quiet until the row is hovered or focused. Laid over the row, they would
                 cover the last badge's link. -->
            <span
              v-if="manual && s.isManager.value && !narrowed"
              class="relative -my-1 -mr-2 flex text-muted-foreground/60 group-hover/row:text-muted-foreground group-focus-within/row:text-muted-foreground"
            >
              <Button type="button" variant="ghost" size="icon" :disabled="i === 0 || moving" :aria-label="t('site.all.moveUp', { title: rowTitle(e) })" @click="move(e, -1)">
                <ChevronUpIcon aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon" :disabled="i === total - 1 || moving" :aria-label="t('site.all.moveDown', { title: rowTitle(e) })" @click="move(e, 1)">
                <ChevronDownIcon aria-hidden="true" />
              </Button>
            </span>
          </li>
        </ol>
        <div v-if="total > rows.length" class="mt-3 flex flex-wrap items-center gap-3">
          <!-- After a failed answer the same limit would ask again with the same arguments and do nothing; the alert says why. -->
          <Button type="button" variant="outline" :disabled="loading || !!list.error.value" @click="limit = rows.length + PAGE">{{ t('site.all.showMore', { count: Math.min(PAGE, total - rows.length) }) }}</Button>
          <p class="text-sm text-muted-foreground">{{ t('site.all.shownOf', { shown: rows.length, total }) }}</p>
        </div>
      </template>
      <section v-if="removed?.length" class="mt-8" aria-labelledby="removed-title">
        <h2 id="removed-title" class="mb-3 text-base font-semibold">{{ t('site.all.removed') }}</h2>
        <ul class="m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0">
          <li v-for="e in removed" :key="e._id" class="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 text-muted-foreground">
            <span class="min-w-0 break-words min-[900px]:text-sm">{{ e.title ?? shown(brick.label) }}</span>
            <Button type="button" variant="outline" size="sm" @click="ops.restoreEntry(e._id, e.lifeRev, access?.all ? undefined : access?.remove)">{{ t('site.all.restore') }}</Button>
          </li>
        </ul>
      </section>
    </div>
  </AllShell>
</template>
