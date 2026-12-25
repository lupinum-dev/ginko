<!-- "Geplant für einen Tag" on Changes (slice 4, B2, ruling 9 and the lead's wording ruling): everything the website will do
     by itself, soonest first (planned.list). The day leads each row (and the time, for a plan with one); the sentence says
     what happens, then the area, "jedes Jahr" for a yearly change, and who planned it. Five rows, then "Alle {n} zeigen".
     Steps only where the server allows them: a dated start offers the editor's own steps (DatedNotices, one change), a
     planned publish "Tag ändern" (the publish panel's date field) and "Plan aufheben"; an end or a leave none (ruling 8).
     Every row the person may open (`open`, the entry page's own check) has the quiet link "Eintrag öffnen ↗"; without it
     the row is information only (F4). The query has no clock: a row whose day has passed is left out here.
     On Today ("Als Nächstes", slice 5) it has its own heading (`title`, an h3 without the lede) and shows the first
     `limit` rows; the page links to Changes for the rest. -->
<script setup lang="ts">
import { api } from '#convex/api'
import { labelOf, todayIn, type Schema } from '@lupinum/ginko/internal'
import type { Brick } from '@lupinum/ginko'
import { ArrowUpRightIcon } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'
import { Skeleton } from '@studio/components/ui/skeleton'
import { entryPath } from '../utils/basics'
import { whenClock, yearUnless } from '../utils/when'
import { whoText } from '../utils/who'
import DatedNotices from './DatedNotices.vue'
import ScheduleField from './ScheduleField.vue'

const props = defineProps<{
  site: string
  schema: Schema
  /** "Nur meine": the plans of this person; the area filter: one brick; `?entry=`: one entry. */
  mine?: boolean
  brick?: string
  entry?: string
  /** Today: the heading (an h3 under "Passiert von selbst", no lede) and the number of rows; no "Alle {n} zeigen". */
  title?: string
  limit?: number
}>()
const { t, format, locale } = useI18n()
const ops = useOps(computed(() => props.site))

const SHOWN = 5
// The server filters before its cap, so a filter never hides a row that exists (round T7).
const planned = useConvexQuery(api.planned.list, () => ({ site: props.site, mine: props.mine || undefined, brick: props.brick, entry: props.entry }))
type Row = NonNullable<typeof planned.data.value>['rows'][number]

const today = computed(() => todayIn(props.schema.timeZone))
const rows = computed(() => (planned.data.value?.rows ?? []).filter((r) => r.day >= today.value))
const filtered = computed(() => !!(props.mine || props.brick || props.entry))
const all = ref(false)
const emit = defineEmits<{ empty: [empty: boolean | undefined] }>()
/** For the page (F9): true when the group has no rows, undefined while the read loads. */
watch(() => (planned.error.value ? false : planned.data.value === undefined ? undefined : rows.value.length === 0), (v) => emit('empty', v), { immediate: true })
const shown = computed(() => (all.value ? rows.value : rows.value.slice(0, props.limit ?? SHOWN)))

const main = () => props.schema.locales[0]!
const brickOf = (key: string): Brick | undefined => (Object.hasOwn(props.schema.bricks, key) ? props.schema.bricks[key] as Brick : undefined)
const areaOf = (r: Row) => { const b = brickOf(r.brick); return b ? labelOf(b.label, locale.value, main()) : undefined }
const fieldsOf = (r: Row) => {
  const fields = brickOf(r.brick)?.fields ?? {}
  return new Intl.ListFormat(locale.value, { type: 'conjunction' }).format((r.fields ?? []).map((k) => (Object.hasOwn(fields, k) ? labelOf(fields[k]!.label, locale.value, main()) : k)))
}
function sentence(r: Row): string {
  const many = (r.fields?.length ?? 0) > 1
  if (r.kind === 'online') return t('changes.planned.online', { title: r.title })
  if (r.kind === 'leaves') return t('changes.planned.leaves', { title: r.title })
  // "Betriebsurlaub" tells more than the fields it sets ("Geschlossen").
  if (r.name) return t(`changes.planned.${r.kind}Named`, { title: r.title, name: r.name })
  return t(`changes.planned.${r.kind}${many ? 'Many' : 'One'}`, { title: r.title, fields: fieldsOf(r) })
}
function meta(r: Row): string {
  const by = r.by === undefined ? undefined : 'self' in r.by ? t('changes.planned.byYou') : t('changes.planned.by', { name: 'email' in r.by ? (r.by.name ?? r.by.email) : whoText(r.by, t) })
  return [areaOf(r), r.yearly ? t('changes.planned.yearly') : undefined, by].filter(Boolean).join(' · ')
}
/** "Do., 26. Nov.": the day in the Studio's language, with the year only when it is not this year's (utils/when). */
const dayText = (day: string) => format.date(day, { weekday: 'short', day: 'numeric', month: 'short', ...yearUnless(day, today.value) })
const clock = (at: number) => whenClock(at, props.schema.timeZone, format)
const entryTo = (r: Row) => entryPath(props.site, props.schema, r.brick, r.entry)

// A planned publish: one row at a time has its date field open.
const moving = ref<string>()
const local = ref('')
const picked = ref<number>()
const busy = ref(false)
const error = ref('')
/** The row `error` belongs to. */
const errorAt = ref<string>()
function startMove(r: Row) {
  moving.value = r.key
  local.value = ''
  picked.value = undefined
  error.value = ''
}
async function run(key: string, work: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  errorAt.value = key
  try {
    await work()
    moving.value = undefined
  } catch (e) {
    error.value = (e as { message?: string }).message ?? String(e)
  } finally {
    busy.value = false
  }
}
const movePlan = (r: Row) => run(r.key, () => ops.publishEntry(r.entry, r.lifeRev!, { at: picked.value!, task: r.move?.task, timeZone: props.schema.timeZone, main: main() }))
const cancelPlan = (r: Row) => run(r.key, () => ops.unpublishEntry(r.entry, r.lifeRev!, { task: r.cancel?.task, timeZone: props.schema.timeZone, wasLive: false, main: main() }))
</script>

<template>
  <section class="grid gap-3" :aria-labelledby="title ? 'today-next' : 'changes-planned'">
    <h3 v-if="title" id="today-next" class="text-sm font-semibold">{{ title }}</h3>
    <div v-else class="grid gap-0.5">
      <h2 id="changes-planned" class="text-base font-semibold">{{ t('changes.planned.title') }}</h2>
      <p class="text-[13px] text-muted-foreground">{{ rows.length ? t('changes.count', { count: rows.length, text: t('changes.planned.lede') }) : t('changes.planned.lede') }}</p>
    </div>
    <div v-if="planned.data.value === undefined && !planned.error.value" class="divide-y rounded-xl border bg-card" aria-hidden="true">
      <div v-for="n in 2" :key="n" class="flex gap-4 px-4 py-3.5"><Skeleton class="h-4 w-20" /><Skeleton class="h-4 flex-1" /></div>
    </div>
    <p v-else-if="planned.error.value" class="font-semibold text-destructive" role="alert">{{ t('changes.loadFailed') }}</p>
    <p v-else-if="!rows.length" class="text-muted-foreground min-[900px]:text-sm">{{ filtered ? t('changes.noMatches') : t('changes.planned.empty') }}</p>
    <ol v-else class="m-0 list-none divide-y rounded-xl border bg-card p-0">
      <li v-for="r in shown" :key="r.key" class="grid gap-x-4 gap-y-2 px-4 py-3 min-[640px]:grid-cols-[7.5rem_minmax(0,1fr)]" :data-planned="r.kind">
        <p class="text-[13px] font-medium tabular-nums min-[640px]:pt-0.5">{{ dayText(r.day) }}<span v-if="r.at !== undefined" class="text-muted-foreground"> · {{ clock(r.at) }}</span></p>
        <!-- From 1100px the steps and the quiet link sit at the right of the sentence; below, under the text (F4). -->
        <div class="grid min-w-0 gap-2 min-[1100px]:grid-cols-[minmax(0,1fr)_auto] min-[1100px]:items-start min-[1100px]:gap-x-4">
          <div class="grid gap-0.5">
            <p class="font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">{{ sentence(r) }}</p>
            <p v-if="meta(r)" class="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{{ meta(r) }}</p>
          </div>
          <div v-if="moving === r.key" class="grid gap-2 min-[1100px]:col-span-2">
            <ScheduleField v-model:local="local" v-model:picked="picked" :zone="schema.timeZone" :input-id="`plan-${r.entry}`" class="max-w-80" />
            <div class="flex flex-wrap gap-2">
              <Button type="button" size="sm" :disabled="busy || picked === undefined" @click="movePlan(r)">{{ t('entry.publish.schedule') }}</Button>
              <Button type="button" variant="ghost" size="sm" @click="moving = undefined">{{ t('entry.cancel') }}</Button>
            </div>
          </div>
          <div v-else-if="r.open || r.move || r.cancel" class="flex flex-wrap items-center gap-2 min-[1100px]:-mt-1 min-[1100px]:justify-end">
            <!-- A dated start: the editor's own steps for this one change, with the task the server named. -->
            <DatedNotices
              v-if="r.kind === 'starts' && r.change && (r.move || r.cancel) && brickOf(r.brick)"
              :site="site" :entry="r.entry" :brick="brickOf(r.brick)!" :main="main()" :time-zone="schema.timeZone" :currency="schema.currency"
              :task="r.move?.task ?? r.cancel?.task" :only="r.change" bare
            />
            <template v-else-if="r.kind === 'online' && (r.move || r.cancel) && r.lifeRev !== undefined">
              <Button v-if="r.move" type="button" variant="outline" size="sm" :disabled="busy" @click="startMove(r)">{{ t('dated.changeDay') }}</Button>
              <Button v-if="r.cancel" type="button" variant="outline" size="sm" :disabled="busy" @click="cancelPlan(r)">{{ t('entry.publish.clearSchedule') }}</Button>
            </template>
            <!-- The way to the entry, as in the head of a request's detail; only for a person who may open its area. -->
            <Button v-if="r.open" as-child variant="ghost" size="sm" class="text-muted-foreground max-[1099px]:-ml-3">
              <NuxtLink :to="entryTo(r)">{{ t('changes.openEntry') }}<ArrowUpRightIcon class="size-4" aria-hidden="true" /></NuxtLink>
            </Button>
          </div>
          <p v-if="error && errorAt === r.key" class="text-sm font-medium text-destructive min-[1100px]:col-span-2" role="alert">{{ error }}</p>
        </div>
      </li>
    </ol>
    <div v-if="limit === undefined && rows.length > SHOWN && !all"><Button type="button" variant="outline" size="sm" @click="all = true">{{ t('changes.planned.showAll', { n: rows.length }) }}</Button></div>
    <p v-if="limit === undefined && planned.data.value?.capped" class="text-[13px] text-muted-foreground">{{ t('changes.planned.capped', { n: planned.data.value.cap }) }}</p>
  </section>
</template>
