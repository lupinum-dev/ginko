<!-- Website (slice 6, design V2 5.13 part 4): the site as it is online in the one frame (PreviewPane fed by
     `bundle.online`), with outlines on what the person may change. „Ändern“: a click on an outline opens the panel with
     that entry's state and the person's tasks for it, other links are followed; „Ansehen“: the plain website. A task
     opens the same sheet as on Today (useTaskRunner, TaskHost). The address keeps the page, the language and the
     selected entry (`?path=&locale=&entry=`), so a reload and a shared link open the same place. Below 768 px: one
     line with a link to the public page. -->
<script setup lang="ts">
import { api } from '#convex/api'
import type { Brick, Json, Task } from '@lupinum/ginko'
import { isSitePath } from '@lupinum/ginko/internal'
import { shownUntil, statusOf } from '@lupinum/ginko/internal'
import { useMediaQuery } from '@vueuse/core'
import WebsitePanel from '../../../../components/WebsitePanel.vue'
import TaskHost from '../../../../components/TaskHost.vue'
import { allAccess } from '../../../../composables/useAll'
import { useTaskRunner } from '../../../../composables/useTaskRunner'
import { useLift } from '../../../../composables/useLift'
import { pressLift } from '../../../../utils/datedLines'
import { pressable, valuesToday } from '../../../../utils/today'
import type { PanelItem } from '../../../../components/WebsitePanel.vue'
import type { Entry } from '../../../../composables/useSiteData'
import { pageOf, titleOf } from '../../../../utils/content'
import { shownLabel } from '../../../../utils/labels'
import { siteOrigin } from '../../../../utils/origin'
import { entryIn, periodOfTask, repeatsOf } from '../../../../utils/periods'
import { startPage } from '../../../../utils/previewPage'
import { rowView } from '../../../../utils/rowView'
import { Sheet, SheetContent, SheetTitle } from '@studio/components/ui/sheet'

definePageMeta({ layout: 'site' })
const s = await useSiteData()
const route = useRoute()
const router = useRouter()
const { t, format } = useI18n()
useHead(() => ({ title: t('website.pageTitle', { site: s.site.value?.name ?? t('site.fallback.site') }) }))
const { editable, tasksFor } = allAccess(s)

// The server renders without a screen width: the phone line and the frame are both in the HTML and CSS picks one; the frame
// mounts in the browser only (a class the server wrote for another width would stay, Vue does not correct attributes).
const phone = useMediaQuery('(max-width: 767px)')
const wide = useMediaQuery('(min-width: 1024px)')
const mounted = ref(false)
onMounted(() => { mounted.value = true })
/**
 * The reads start in the browser: during server rendering `useMediaQuery` cannot tell a phone, which would get the whole
 * bundle in the page's payload, and the frame and the panel mount in the browser only anyway.
 */
const reading = computed(() => mounted.value && !phone.value)

// The address is the one source of the page, the language and the selected entry.
const query = (key: string) => (typeof route.query[key] === 'string' ? route.query[key] as string : undefined)
const locale = computed(() => {
  const l = query('locale')
  return l && s.schema.value?.locales.includes(l) ? l : s.main.value
})
// Only a site path: `@host/…` or `//host` from a shared link would turn every link to the site into a link to that host.
const path = computed(() => {
  const asked = query('path')
  return isSitePath(asked) ? asked : s.schema.value ? startPage(s.schema.value, locale.value) : '/'
})
/** The clicked mark: an entry's id, or a single's brick key. */
const selected = computed(() => query('entry'))
function keep(next: { path?: string; locale?: string; entry?: string | null }) {
  const merged: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...route.query, ...next })) if (typeof v === 'string') merged[k] = v
  router.replace({ query: merged })
}
/**
 * The language of a page the frame went to: the first segment when it names a language other than the main one.
 * Assumes the site's i18n strategy is `prefix_except_default` or `prefix` (the two ginko-i18n has; `localeFromPath` agrees).
 */
function localeOf(p: string) {
  const first = p.split('/')[1]
  return s.schema.value?.locales.find((l) => l !== s.main.value && l === first) ?? s.main.value
}

const site = computed(() => s.site.value)
const platformHost = useRequestURL().hostname
const publicHref = computed(() => (site.value ? `${siteOrigin(site.value, platformHost)}${path.value}` : undefined))
const onlineRead = useConvexQuery(api.bundle.online, () => (reading.value ? { site: s.slug.value, locale: locale.value } : 'skip'))
/** What visitors see in this language; a bundle of the language before stays out of the frame while the new one loads. */
const online = computed(() => {
  const b = onlineRead.data.value
  return b && (b.requestedLocale ?? b.locale) === locale.value ? b : undefined
})

const mode = ref<'change' | 'view'>('change')
/** Outlined: every area for an owner or admin; for a person with a role, the areas where they change or remove entries. */
const markBricks = computed(() => s.bricks.value
  .filter(([key, brick]) => s.isManager.value || (brick.tasks ?? []).some((task) => task.kind !== 'create' && s.may(key, task)))
  .map(([key]) => key))
// The frame names entries by their bundle id (D162); the address keeps the Convex id.
const selectedInFrame = computed(() => singleKey.value ?? (entry.value?._id === selected.value ? entry.value?.bundleId : undefined))
const marks = computed(() => ({ on: mode.value === 'change', bricks: markBricks.value, ...(selectedInFrame.value ? { selected: selectedInFrame.value } : {}) }))
const convex = useConvex()
/** A clicked mark: a single by its brick key, an entry by the Convex id its bundle id names (a mark of an entry gone since does nothing). */
async function pick(id: string) {
  if (s.schema.value?.bricks[id]?.kind === 'single') return keep({ entry: id })
  const entry = await convex.query(api.entries.byBundleId, { site: s.slug.value, id })
  if (entry) keep({ entry })
}
/** The marks on the frame's page, as the site reports them; a site that cannot draw marks has none. */
const marksHere = ref<number>()
function onReady(can: readonly string[]) {
  if (!can.includes('marks')) marksHere.value = 0
}
function onAt(p: string, count: number) {
  marksHere.value = count
  if (p !== path.value) keep({ path: p })
}
function onNavigate(p: string) {
  marksHere.value = undefined
  keep({ path: p, locale: localeOf(p) })
}
const line = computed(() => {
  if (mode.value !== 'change' || marksHere.value === undefined) return undefined
  if (marksHere.value === 0) return t('website.noMarks')
  return selected.value ? undefined : t('website.hint')
})

// The selected entry, live: a collection's entry by its id, a single by its brick (null until it is filled).
const singleKey = computed(() => (selected.value && s.schema.value?.bricks[selected.value]?.kind === 'single' ? selected.value : undefined))
const getRead = useConvexQuery(api.entries.get, () => (selected.value && !singleKey.value && reading.value ? { site: s.slug.value, entry: selected.value } : 'skip'))
const singleRead = useConvexQuery(api.entries.single, () => (singleKey.value && reading.value ? { site: s.slug.value, brick: singleKey.value } : 'skip'))
const live = computed<Entry | undefined>(() => {
  if (singleKey.value) return singleRead.data.value ?? undefined
  const e = getRead.data.value
  return e && !e.deleted && e._id === selected.value ? e : undefined
})
const { entry: kept } = useKeptEntry(() => (singleKey.value ? undefined : selected.value), () => live.value)
const loaded = computed(() => (singleKey.value ? singleRead.data.value !== undefined : getRead.data.value !== undefined))
const entry = computed(() => (singleKey.value ? live.value : kept.value))
const brickKey = computed(() => singleKey.value ?? entry.value?.brick)
const brick = computed<Brick | undefined>(() => (brickKey.value ? s.schema.value?.bricks[brickKey.value] : undefined))
const readFailed = computed(() => !!(singleKey.value ? singleRead : getRead).error.value)
const panelState = computed(() => {
  if (!loaded.value) return readFailed.value ? 'failed' as const : 'loading' as const
  if (singleKey.value) return live.value ? 'ready' as const : 'empty' as const
  return live.value ? 'ready' as const : 'gone' as const
})

/** The person's tasks for this entry, in the model's order: edit tasks, the period task whose period it is, remove. */
const tasks = computed<Task[]>(() => {
  const key = brickKey.value
  const b = brick.value
  const schema = s.schema.value
  if (!key || !b || !schema || panelState.value === 'gone' || panelState.value === 'loading' || panelState.value === 'failed') return []
  const mine = (b.tasks ?? []).filter((task) => s.may(key, task))
  const e = entry.value
  const repeats = repeatsOf(b)
  const period = mine.filter((task) => task.kind === 'period' && !!repeats && !!e && entryIn(schema, repeats, [e], periodOfTask(schema, repeats, task, s.today.value))?._id === e._id)
  return [...mine.filter((task) => task.kind === 'edit'), ...period, ...(e ? mine.filter((task) => task.kind === 'remove') : [])]
})

/**
 * What the panel offers, as Today's pick list does (PickSheet): a task the entry is done for today („Gericht heute aus“
 * on a dish that is out) is not offered; when its press made that change and the person may lift it, „Aufheben“ stands
 * in its place.
 */
const offered = computed<PanelItem[]>(() => {
  const e = entry.value
  if (!e) return tasks.value.map((task) => ({ task }))
  const today = valuesToday(e.data as Record<string, Json>, e.holding)
  return tasks.value.flatMap((task) => {
    if (pressable(task, today)) return [{ task }]
    const change = pressLift(task, e.holding, s.today.value)
    return change ? [{ task, lift: change }] : []
  })
})
const { lifting, lift: liftChange } = useLift(useOps(s.slug), useToast().show)
/** „Aufheben“ in the panel: the same cancel as Today's line; the live read brings the task back. */
const lift = (change: NonNullable<PanelItem['lift']>) => liftChange(change.id, change.lift?.task, 'taken')

const runner = useTaskRunner(s, {
  entriesOf: (key) => (key === brickKey.value && entry.value ? [entry.value] : []),
  singleOf: (key) => (key === singleKey.value ? live.value : undefined),
  loaded: () => loaded.value,
  removeTaskOf: (key) => (key === brickKey.value ? tasks.value.find((task) => task.id === 'remove') : undefined),
})
/** A task on this entry opens its sheet the way a Today row does; a single not filled yet opens its edit task empty. */
function press(task: Task) {
  const key = brickKey.value
  const e = entry.value
  if (!key) return
  if (task.kind === 'remove') { if (e) runner.removeEntry(key, e, task); return }
  if (task.kind === 'edit' && e) runner.openRow(key, task, e._id)
  else runner.start(key, task)
}

// What the entry's list row shows (utils/rowView), from the one status (`statusOf`, pending maps to unpublished).
const view = computed(() => {
  const b = brick.value
  const schema = s.schema.value
  const e = live.value
  if (!b || !schema || !e) return undefined
  const state = e.state ?? 'live'
  const pending = state === 'live' ? e.pending : undefined
  const st = statusOf(b, {
    data: e.data,
    state,
    ...(e.publishAt === undefined ? {} : { publishAt: e.publishAt }),
    ...(pending ? { unpublished: { since: pending.since } } : {}),
    ...(e.changes ? { changes: e.changes } : {}),
    ...(e.stopped ? { stopped: e.stopped } : {}),
    ...(e.requests ? { requests: e.requests } : {}),
  }, s.today.value, schema.week)
  const repeats = repeatsOf(b)
  const overOnly = !!repeats || (b.kind === 'collection' && !!b.showUntil && b.fields[b.showUntil.field]?.type === 'daterange')
  const endedOn = st.now === 'ended' && !overOnly ? shownUntil(b, e.data, schema.week) : undefined
  const may = tasksFor(brickKey.value!, b, e)
  return rowView(st, { approver: s.isManager.value, timeZone: schema.timeZone, today: s.today.value, main: schema.locales[0]!, repeats: !!repeats, canEdit: may.all || !!may.save, ...(endedOn ? { endedOn } : {}) }, { t, format })
})
const editorPath = computed(() => (brickKey.value ? `/s/${s.slug.value}/all/${brickKey.value}${singleKey.value ? '' : `/${entry.value?._id}`}` : undefined))
const actionHref = computed(() => {
  const a = view.value?.action
  if (!a || a.kind === 'withdraw') return undefined
  return a.kind === 'review' ? `/s/${s.slug.value}/changes?entry=${entry.value?._id}` : `${editorPath.value}?do=${a.do}`
})
const area = computed(() => (brick.value ? shownLabel(brick.value.label, s.main.value) : undefined))
const title = computed(() => (brick.value && entry.value && brick.value.kind === 'collection' ? titleOf(brick.value, entry.value.data, s.main.value) : undefined))
/** The entry's own page when it is online there and the frame shows another one. */
const ownPage = computed(() => {
  const b = brick.value
  const e = live.value
  if (!b || b.kind !== 'collection' || !e || !s.schema.value) return undefined
  const page = pageOf(s.schema.value, brickKey.value!, b, e, locale.value, { released: !!site.value?.release, today: s.today.value })
  return page?.online && page.path !== path.value ? page.path : undefined
})
const editor = computed(() => (entry.value || singleKey.value) && editable.value.some(([k]) => k === brickKey.value) ? editorPath.value : undefined)
/**
 * The editor path when the panel has no task and the editor's form is not read-only for this person and entry (the
 * entry editor's own rule: all access, or `save` among the tasks for it); a single not filled yet opens to be filled.
 */
const edit = computed(() => {
  const b = brick.value
  if (offered.value.length || !editor.value || !b) return undefined
  if (panelState.value === 'empty') return editor.value
  if (panelState.value !== 'ready' || !entry.value) return undefined
  const may = tasksFor(brickKey.value!, b, entry.value)
  return may.all || may.save ? editor.value : undefined
})
const panel = computed(() => ({
  area: area.value, title: title.value, state: panelState.value, badges: view.value?.badges ?? [], action: view.value?.action,
  actionHref: actionHref.value, items: offered.value, lifting: lifting.value, main: s.main.value, waits: (task: Task) => runner.waits(brickKey.value!, task), page: ownPage.value,
  // The filled button and the text link go to the same place: only one of them shows.
  edit: edit.value, editor: edit.value ? undefined : editor.value,
}))
const close = () => keep({ entry: null })
</script>

<template>
  <div>
  <h1 class="sr-only">{{ t('nav.website') }}</h1>
  <div class="grid justify-items-start gap-3 p-4 min-[768px]:hidden">
    <p class="text-muted-foreground">{{ t('website.phone') }}</p>
    <a v-if="publicHref" :href="publicHref" target="_blank" rel="noopener" class="font-medium">{{ t('website.openPublic') }}<span class="sr-only"> {{ t('nav.newTab') }}</span></a>
  </div>
  <div class="flex h-[calc(100dvh-var(--studio-header-height)-7.5rem)] max-[767px]:hidden min-[900px]:h-[calc(100dvh-var(--studio-header-height)-1.5rem)]">
    <PreviewPane
      v-if="mounted && !phone && site && s.schema.value"
      class="min-w-0 flex-1"
      :site="site" :schema="s.schema.value" :entries="undefined" :online="online" :follow="true" :marks="marks"
      :locale="locale" :path="path" docked
      @ready="onReady" @mark="pick" @at="onAt" @navigate="onNavigate"
    >
      <template #header>
        <div class="flex flex-none gap-0.5 rounded-[9px] bg-muted p-[3px]" role="group" :aria-label="t('website.mode')">
          <button
            v-for="m in (['change', 'view'] as const)" :key="m" type="button" :aria-pressed="mode === m"
            class="inline-flex h-7 items-center rounded-md px-2.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/80 aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs dark:aria-pressed:bg-input/40 pointer-coarse:h-10"
            @click="mode = m"
          >{{ t(`website.${m}`) }}</button>
        </div>
      </template>
      <template v-if="line && !wide" #bar>
        <p data-test="website-line">{{ line }}</p>
      </template>
    </PreviewPane>
    <!-- „Ändern“ from 1024 px: the aside is always there, so a click never narrows the frame under the pointer; with
         nothing selected it holds the line the bar holds below 1024 px. „Ansehen“: no panel, the frame has the width. -->
    <aside v-if="mounted && wide && mode === 'change'" class="w-[360px] flex-none overflow-y-auto border-l bg-card" :aria-label="selected ? area ?? t('nav.website') : t('nav.website')">
      <WebsitePanel v-if="selected" v-bind="panel" closable @press="press" @lift="lift" @go="(p) => keep({ path: p })" @close="close" />
      <p v-else-if="line" class="p-5 text-sm text-muted-foreground" data-test="website-line">{{ line }}</p>
    </aside>
    <Sheet v-else-if="mounted && !wide && !phone && mode === 'change'" :open="!!selected" @update:open="(o) => { if (!o) close() }">
      <SheetContent side="right" class="w-[360px] max-w-full">
        <SheetTitle class="sr-only">{{ area ?? t('nav.website') }}</SheetTitle>
        <WebsitePanel v-bind="panel" @press="press" @lift="lift" @go="(p) => keep({ path: p })" @close="close" />
      </SheetContent>
    </Sheet>
    <TaskHost :runner="runner" :site="s" />
  </div>
  </div>
</template>
