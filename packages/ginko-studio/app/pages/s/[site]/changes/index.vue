<!-- Änderungen (slice 4, B2): everything that changes the website, in three groups: what waits for a person (requests),
     what is planned for a day (the website does it by itself), and what is done (the change log, with its ways back).
     Filters on top: Alle / Nur meine / Über KI, and an area. "Nur meine" and the area apply to all three groups; under
     "Über KI" the planned group is not shown, since a plan cannot be filtered by that. `?entry=<id>` (from the editor and
     the Content row) shows one entry's rows; `?request=<id>` (the digest) opens one request. The filter and the area stay
     in the address (`?filter=`, `?area=`), so a reload or a shared link shows the same rows (F11), and the page follows the
     address: the navigation's plain link shows all rows again (round T10). -->
<script setup lang="ts">
import { api } from '#convex/api'
import { labelOf } from '@lupinum/ginko/internal'
import { NativeSelect, NativeSelectOption } from '@studio/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@studio/components/ui/toggle-group'
import type { StoppedRow } from '../../../../components/ChangeRows.vue'
import { useTextOf } from '../../../../composables/useTextOf'
import { entryPath } from '../../../../utils/basics'
import { titleOf } from '../../../../utils/content'

definePageMeta({ layout: 'site' })

const { t, locale } = useI18n()
const s = await useSiteData()
const route = useRoute()
const { shown } = useStudioSite()
useHead(() => ({ title: t('changes.pageTitle', { site: s.site.value?.name ?? t('site.fallback.site') }) }))

type Filter = 'all' | 'mine' | 'ai' | 'entry'
const query = (name: string) => (typeof route.query[name] === 'string' ? route.query[name] as string : undefined)
const entry = computed(() => query('entry'))
const request = computed(() => query('request'))
/** Without `?filter=`: "Dieser Eintrag" when the page was opened for an entry, else "Alle". */
const plain = (): Filter => (entry.value ? 'entry' : 'all')
const filterOfAddress = (): Filter => {
  const asked = query('filter')
  return asked === 'all' || asked === 'mine' || asked === 'ai' || (asked === 'entry' && entry.value) ? asked : plain()
}
const areaOfAddress = () => {
  const asked = query('area')
  return asked && Object.hasOwn(s.schema.value?.bricks ?? {}, asked) ? asked : ''
}
const filter = ref<Filter>(filterOfAddress())
const area = ref(areaOfAddress())
// The address leads: a link to the page (the navigation, a link with `?filter=mine`) sets what it shows. The page writes
// its own choices back into the address, which then reads the same, so the two watchers settle at once.
watch(() => [route.query.filter, route.query.area, route.query.entry], () => {
  filter.value = filterOfAddress()
  area.value = areaOfAddress()
})
const router = useRouter()
watch([filter, area], ([f, a]) => void router.replace({ query: { ...route.query, filter: f === plain() ? undefined : f, area: a || undefined } }))
const filters = computed<{ id: Filter; label: string }[]>(() => [
  { id: 'all', label: t('changes.filter.all') },
  { id: 'mine', label: t('changes.filter.mine') },
  { id: 'ai', label: t('changes.filter.ai') },
  ...(entry.value ? [{ id: 'entry' as const, label: t('changes.filter.entry') }] : []),
])
const main = computed(() => s.schema.value?.locales[0] ?? 'de')
const areas = computed(() => Object.entries(s.schema.value?.bricks ?? {}).filter(([, b]) => !b.retired).map(([key, b]) => ({ key, label: labelOf(b.label, locale.value, main.value) })))
/** What each group filters by: the entry only under "Dieser Eintrag", the area unless one entry is shown. */
const by = computed(() => ({
  mine: filter.value === 'mine',
  ai: filter.value === 'ai',
  brick: filter.value !== 'entry' && area.value ? area.value : undefined,
  entry: filter.value === 'entry' ? entry.value : undefined,
}))

// Under "Dieser Eintrag" a group without rows is not shown; with none in all three, one line says so (F9).
const empty = reactive<Record<'waiting' | 'planned' | 'done', boolean | undefined>>({ waiting: undefined, planned: undefined, done: undefined })
const hidden = (group: keyof typeof empty) => filter.value === 'entry' && empty[group] === true
const nothing = computed(() => filter.value === 'entry' && empty.waiting === true && empty.planned === true && empty.done === true)

// The entry the page was opened for: its name in the heading and the way back to it.
const opened = useConvexQuery(api.entries.get, () => (entry.value ? { site: s.slug.value, entry: entry.value } : 'skip'))
const entryTitle = computed(() => {
  const found = opened.data.value
  const brick = found && s.schema.value && Object.hasOwn(s.schema.value.bricks, found.brick) ? s.schema.value.bricks[found.brick] : undefined
  if (!found || !brick) return undefined
  return brick.kind === 'single' ? shown(brick.label) : titleOf(brick, found.data, s.main.value)
})
const heading = computed(() => (filter.value === 'entry' && entryTitle.value ? t('changes.entryHeading', { title: entryTitle.value }) : t('changes.title')))
const back = computed(() => {
  const found = opened.data.value
  return found && entryTitle.value ? { to: entryPath(s.slug.value, s.schema.value, found.brick, found._id), label: t('changes.backToEntry', { title: entryTitle.value }) } : undefined
})

// Plans that did not go online, among the done rows (a staff member reads their own; owners every one).
const stoppedRead = useConvexQuery(api.entries.stoppedPlans, () => ({ site: s.slug.value }))
const textOf = useTextOf(() => ({ timeZone: s.schema.value?.timeZone, main: s.main.value }))
const stopped = computed<StoppedRow[]>(() => (filter.value === 'ai' ? [] : (stoppedRead.data.value ?? []))
  .filter((r) => !('change' in r) && (!by.value.mine || r.mine) && (!by.value.brick || r.brick === by.value.brick) && (!by.value.entry || r.entry === by.value.entry))
  .map((r) => ({ key: `stopped:${r.entry}`, at: r.at, brick: r.brick, title: textOf(r.title, r.titleText), cause: textOf(r.cause, r.causeText), to: entryPath(s.slug.value, s.schema.value, r.brick, r.entry) })))
</script>

<template>
  <StudioPage :title="heading">
    <template #lede>
      <NuxtLink v-if="back" :to="back.to" class="inline-flex min-h-11 items-center gap-1.5 font-medium text-foreground underline-offset-4 hover:underline min-[900px]:min-h-0"><span aria-hidden="true">←</span> {{ back.label }}</NuxtLink>
      <template v-else>{{ t('changes.lede') }}</template>
    </template>
    <!-- StudioPage keeps a minimum width for the title, so on narrow screens the filters wrap under it by themselves. -->
    <!-- The filters and the area have one height, as the Content page's row: 36 px from 900 px, 40 px below, 44 px by touch
         (the segmented track adds 6 px to its items). -->
    <template v-if="s.schema.value" #actions>
      <div class="flex max-w-full flex-wrap items-center gap-2">
        <ToggleGroup
          type="single" variant="segmented" class="max-w-full flex-wrap max-[899px]:*:flex-auto" :aria-label="t('changes.filter.label')"
          :model-value="filter" @update:model-value="(next) => { if (next) filter = next as Filter }"
        >
          <ToggleGroupItem v-for="f in filters" :key="f.id" :value="f.id" class="px-3 max-[899px]:h-[34px] pointer-coarse:h-[38px]">{{ f.label }}</ToggleGroupItem>
        </ToggleGroup>
        <NativeSelect v-if="filter !== 'entry' && areas.length > 1" v-model="area" class="min-[900px]:h-9 min-[900px]:text-sm" :aria-label="t('site.all.colArea')">
          <NativeSelectOption value="">{{ t('site.all.allAreas') }}</NativeSelectOption>
          <NativeSelectOption v-for="a in areas" :key="a.key" :value="a.key">{{ a.label }}</NativeSelectOption>
        </NativeSelect>
      </div>
    </template>
    <div v-if="s.schema.value" class="grid gap-10">
      <SiteZoneNote :zone="s.schema.value.timeZone" class="-mt-3 -mb-5 min-[900px]:text-[13px]" />
      <p v-if="nothing" class="text-muted-foreground min-[900px]:text-sm">{{ t('changes.entryEmpty') }}</p>
      <ChangesWaiting
        v-show="!hidden('waiting')"
        :site="s.slug.value" :schema="s.schema.value" :manager="s.isManager.value" :held="s.held.value"
        :mine="by.mine" :ai="by.ai" :brick="by.brick" :entry="by.entry" :request="request"
        @empty="empty.waiting = $event"
      />
      <ChangesPlanned v-if="filter !== 'ai'" v-show="!hidden('planned')" :site="s.slug.value" :schema="s.schema.value" :mine="by.mine" :brick="by.brick" :entry="by.entry" @empty="empty.planned = $event" />
      <section v-show="!hidden('done')" class="grid gap-3" aria-labelledby="changes-done">
        <div class="grid gap-0.5">
          <h2 id="changes-done" class="text-base font-semibold">{{ t('changes.done.title') }}</h2>
          <p class="text-[13px] text-muted-foreground">{{ t('changes.done.lede') }}</p>
        </div>
        <ChangeRows
          :site="s.slug.value" :schema="s.schema.value" :manager="s.isManager.value" :held="s.held.value" :with-yes="s.withYes.value"
          :filter="filter" :entry="entry" :brick="by.brick" :stopped="stopped"
          @empty="empty.done = $event"
        />
      </section>
    </div>
  </StudioPage>
</template>
