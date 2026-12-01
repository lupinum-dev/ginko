<!-- Synced from templates/_features/hours/app/components/hours/Table.vue by `pnpm templates sync`. Edit the source, not this copy. -->
<script setup lang="ts">
import { spansOf, weekdayOf, type DayHours, type UpcomingWeek } from '@lupinum/ginko/patterns'
import { ChevronDown } from '@lucide/vue'

/**
 * The week's opening hours with today in bold and the word "Today" (no background: the rows already have lines; today's
 * row says what applies today, a closure or other hours win), the hours that start soon (winter hours, new hours from a
 * date; folded, one line each), the rule for public holidays and the closures ahead (a single day with its weekday,
 * flush with the rows of the week). Times in tabular numbers; a span never breaks across lines. Place it in a section that gives
 * the heading ("Opening hours"); `level` is the heading level of "Closures" inside it (default 3, under an h2).
 */
const props = withDefaults(defineProps<{ level?: 3 | 4 }>(), { level: 3 })
const { hours, week, today, todayRule, comingWeeks, closures, ctx } = await useHours()
const { t, format, locale } = useI18n('hours')
// The name of a closure or a season is written once, in the site's main language.
const { mainLocale } = useGinkoSite()

// 1 January 2024 was a Monday: the weekday names in the page's language from one reference week.
const REFERENCE: Record<string, string> = { mo: '2024-01-01', tu: '2024-01-02', we: '2024-01-03', th: '2024-01-04', fr: '2024-01-05', sa: '2024-01-06', su: '2024-01-07' }
const weekday = (key: string) => format.date(REFERENCE[key] ?? REFERENCE.mo!, { weekday: 'long' })
const todayKey = computed(() => weekdayOf(today.value))
// One entry per time range: the cell shows each on its own line (the "and" join stays in the one-line readers).
const timesOf = (day: DayHours) => (day.closed || !spansOf(day).length ? [t('closed')] : spanLines(spansOf(day)))
const todayTimes = computed(() => (todayRule.value.closed ? [t('closed')] : spanLines(todayRule.value.times)))
const dayMonth = { day: 'numeric', month: 'long' } as const
/** Two dates as a range: Intl's short form in one year ("1–15 November"); across a year each date in full, joined by
 *  a spaced dash ("1 November 2026 – 31 March 2027"; Intl writes "01 novembre" in Italian there). */
const dateRange = (from: string, to: string) => {
  if (from.slice(0, 4) === to.slice(0, 4)) return format.range(from, to, dayMonth)
  const full = { ...dayMonth, year: 'numeric' } as const
  return `${format.date(from, full)} – ${format.date(to, full)}`
}
/** A closure's dates; a single day with its weekday ("Fri 27 November"), so the visitor sees which day is lost. */
const closureDates = (from: string, to: string) => (from === to ? format.date(from, { weekday: 'short', ...dayMonth }) : dateRange(from, to))
const holidayRule = computed(() => {
  const rule = ctx.value.hours.data.holidays ?? 'sunday'
  return rule === 'normal' ? undefined : t(rule === 'closed' ? 'holidays.closed' : 'holidays.sunday')
})
// A season that runs today, with its end (a yearly season: this year's end, which may be next year).
const season = computed(() => {
  const s = week.value.season
  if (!s) return undefined
  const date = format.date(s.ends, dayMonth)
  return s.name ? t('season', { name: s.name, date }) : t('seasonUnnamed', { date })
})
const planTitle = (coming: UpcomingWeek) => {
  const dates = coming.ends ? dateRange(coming.starts, coming.ends) : t('from', { date: format.date(coming.starts, dayMonth) })
  return coming.name ? `${dates}: ${coming.name}` : dates
}
const reasonOf = (closure: (typeof closures.value)[number]) => {
  if ('holiday' in closure) return locale.value === 'de' || locale.value === 'en' ? closure.holiday[locale.value] : t('holiday')
  return closure.reason
}
const reasonLang = (closure: (typeof closures.value)[number]) => ('holiday' in closure ? undefined : mainLocale)
</script>

<template>
  <div v-ginko="hours" class="flex flex-col gap-10">
    <div class="flex flex-col gap-3">
      <p v-if="season" class="text-small text-muted-foreground">
        {{ season }}
      </p>
      <table class="w-full tabular-nums">
        <caption class="sr-only">{{ t('title') }}</caption>
        <tbody>
          <tr
            v-for="day in week.days"
            :key="day.day"
            :aria-current="day.day === todayKey ? 'date' : undefined"
            class="border-b first:border-t"
          >
            <th scope="row" class="py-3 pe-6 text-start align-baseline font-normal">
              <span :class="day.day === todayKey && 'font-semibold'">{{ weekday(day.day) }}</span>
              <span v-if="day.day === todayKey" class="ms-2 text-small text-muted-foreground">{{ t('today') }}</span>
            </th>
            <td class="py-3 text-end align-baseline" :class="day.day === todayKey && 'font-semibold'">
              <span v-for="line in (day.day === todayKey ? todayTimes : timesOf(day))" :key="line" class="block whitespace-nowrap">{{ line }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="holidayRule" class="text-small text-muted-foreground">{{ holidayRule }}</p>
    </div>

    <details v-for="coming in comingWeeks" :key="coming.starts" class="group flex flex-col gap-3">
      <summary class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-semibold tabular-nums [&::-webkit-details-marker]:hidden">
        {{ planTitle(coming) }}
        <ChevronDown class="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <table class="mt-2 w-full text-small tabular-nums">
        <caption class="sr-only">{{ planTitle(coming) }}</caption>
        <tbody>
          <!-- The days in the site's order (as the week above); a day the change does not list reads as closed. -->
          <tr v-for="{ day } in week.days" :key="day" class="border-b first:border-t">
            <th scope="row" class="py-2 pe-6 text-start font-normal">{{ weekday(day) }}</th>
            <td class="py-2 text-end"><span v-for="line in timesOf(coming.week[day] ?? { closed: true })" :key="line" class="block whitespace-nowrap">{{ line }}</span></td>
          </tr>
        </tbody>
      </table>
    </details>

    <div v-if="closures.length" class="flex flex-col gap-3">
      <component :is="`h${props.level}`" class="text-body font-semibold">{{ t('closures') }}</component>
      <ul class="flex flex-col">
        <li v-for="closure in closures" :key="closure._id" class="flex flex-wrap justify-between gap-x-6 border-b py-2 first:border-t">
          <span class="tabular-nums">{{ closureDates(closure.when.from, closure.when.to) }}</span>
          <span class="text-muted-foreground"><span :lang="reasonLang(closure)">{{ reasonOf(closure) || t('closedDays') }}</span></span>
        </li>
      </ul>
    </div>
  </div>
</template>
