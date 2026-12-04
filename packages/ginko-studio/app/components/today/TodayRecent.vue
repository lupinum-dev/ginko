<!-- "Seit gestern" on Today (slice 5): what changed the website since the start of yesterday in the site's time zone and
     was not the person's own press (changes.recent, D161), newest first, at most five, in the row form of "Erledigt" on
     Changes (time, sentence, area, who, "Ja: {who}") under the day labels "Heute" and "Gestern". Information only:
     the steps of a change are on Changes, which the link under the list opens. When the read stopped before yesterday
     (`more`, a very busy day), the group never says that nothing happened: one line points to Changes. -->
<script setup lang="ts">
import { api } from '#convex/api'
import { addDays, dayStartIn, labelOf, type Schema } from '@lupinum/ginko/internal'
import { useTextOf } from '../../composables/useTextOf'
import { byText, whoText } from '../../utils/who'
import { msToZoned, whenClock, whenFull } from '../../utils/when'
import { Badge } from '@studio/components/ui/badge'
import { Button } from '@studio/components/ui/button'
import { Skeleton } from '@studio/components/ui/skeleton'

const props = defineProps<{
  site: string
  schema: Schema
  /** The site's day today (YYYY-MM-DD). */
  today: string
}>()
const { t, format, locale } = useI18n()

const SHOWN = 5
const zone = () => props.schema.timeZone
const yesterday = computed(() => addDays(props.today, -1))
const recent = useConvexQuery(api.changes.recent, () => ({ site: props.site, since: dayStartIn(yesterday.value, zone()), limit: SHOWN, notMine: true }))
type Change = NonNullable<typeof recent.data.value>['rows'][number]

/** The rows by day, newest first: "Heute", then "Gestern". */
const days = computed(() => {
  const groups: { key: string; label: string; rows: Change[] }[] = []
  for (const change of recent.data.value?.rows ?? []) {
    const key = msToZoned(change.at, zone()).slice(0, 10)
    let group = groups.at(-1)
    if (group?.key !== key) {
      group = { key, label: key === props.today ? t('changes.today') : t('changes.yesterday'), rows: [] }
      groups.push(group)
    }
    group.rows.push(change)
  }
  return groups
})

const textOf = useTextOf(() => ({ timeZone: zone(), main: props.schema.locales[0] }))
const clock = (at: number) => whenClock(at, zone(), format)
const fullDate = (at: number) => whenFull(at, zone(), format)
const whoLine = (c: Change) => {
  const name = byText(c.who, c.via, c.agent, t)
  return c.approver ? `${name} · ${t('changes.approval', { who: whoText(c.approver, t) })}` : name
}
const areaOf = (c: Change) => (Object.hasOwn(props.schema.bricks, c.brick) ? labelOf(props.schema.bricks[c.brick]!.label, locale.value, props.schema.locales[0]!) : undefined)
</script>

<template>
  <section class="grid gap-3" aria-labelledby="today-since">
    <h3 id="today-since" class="text-sm font-semibold">{{ t('today.since.title') }}</h3>
    <p v-if="recent.error.value" class="text-sm text-muted-foreground" role="alert">{{ t('changes.loadFailed') }}</p>
    <div v-else-if="recent.data.value === undefined" class="divide-y rounded-xl border bg-card" aria-hidden="true">
      <div v-for="n in 2" :key="n" class="flex gap-4 px-4 py-3.5"><Skeleton class="h-4 w-10" /><Skeleton class="h-4 flex-1" /></div>
    </div>
    <p v-else-if="!days.length && !recent.data.value.more" class="text-muted-foreground min-[900px]:text-sm">{{ t('today.since.empty') }}</p>
    <div v-for="day in days" :key="day.key" class="grid gap-2">
      <h4 class="text-[13px] leading-5 font-medium text-muted-foreground">{{ day.label }}</h4>
      <!-- From 640px the rows share the card's columns (subgrid): the time, then what and who. -->
      <ol class="m-0 list-none divide-y rounded-xl border bg-card p-0 min-[640px]:grid min-[640px]:grid-cols-[auto_minmax(0,1fr)]">
        <li v-for="c in day.rows" :key="c._id" class="grid grid-cols-1 gap-y-2 px-4 py-3 min-[640px]:col-span-full min-[640px]:grid-cols-subgrid min-[640px]:gap-x-2 min-[640px]:py-2.5" data-test="since-row">
          <time :datetime="new Date(c.at).toISOString()" :title="fullDate(c.at)" class="hidden text-[13px] tabular-nums text-muted-foreground min-[640px]:block min-[640px]:pr-2 min-[640px]:pt-0.5">{{ clock(c.at) }}</time>
          <div class="grid min-w-0 gap-0.5">
            <p class="text-base font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">
              {{ textOf(c.msg, c.sentence) }}
              <Badge v-if="areaOf(c)" as="span" variant="soft" class="ml-1 align-[1px] font-normal text-muted-foreground max-[639px]:hidden">{{ areaOf(c) }}</Badge>
            </p>
            <div class="flex flex-wrap items-center gap-x-1 text-[13px] text-muted-foreground">
              <p class="text-[13px] [overflow-wrap:anywhere]">{{ whoLine(c) }}</p>
              <span class="tabular-nums min-[640px]:hidden" :title="fullDate(c.at)">· {{ clock(c.at) }}</span>
              <Badge v-if="areaOf(c)" as="span" variant="soft" class="font-normal text-muted-foreground min-[640px]:hidden">{{ areaOf(c) }}</Badge>
            </div>
          </div>
        </li>
      </ol>
    </div>
    <p v-if="recent.data.value?.more" class="text-[13px] text-muted-foreground" data-test="since-more">{{ t('today.since.more') }}</p>
    <div>
      <Button as-child variant="outline" size="sm" class="max-[639px]:min-h-12"><NuxtLink :to="`/s/${site}/changes`">{{ t('today.since.all') }}</NuxtLink></Button>
    </div>
  </section>
</template>
