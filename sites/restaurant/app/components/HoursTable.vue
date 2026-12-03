<!-- The weekly opening hours, today's row marked with what applies today (a closure or special hours win), plus the closures still ahead. -->
<script setup lang="ts">
import { daysOf, hoursOn, spansOf, spansText, timesOf, todayState, upcomingClosures, upcomingWeeks, weekdayOf, type Closure, type DayHours, type Exception, type HolidayClosure } from '../utils/site'


const { lang, labels, today } = useSite()
const { t, format } = useI18n()
const { hours, data, item, ctx } = await useHours()

// Special hours are listed only where they apply: a closure over the same day wins (see hoursOn).
const shown = (e: Exception) => spansOf(e).length > 0 && hoursOn(ctx.value, e.when.from).field === `exceptions.${e._id}.reason`
// The week that applies today (the bundle's values are today's, so a running season is in them), then the changes of the
// week that start soon, each headed with its dates (a season with its end, new hours from a day with its start only).
const week = computed(() => daysOf(data.value.week))
const coming = computed(() => upcomingWeeks(item.value, today.value, 120))
// A closure that holds today is listed with its last day; then the ones ahead and the public holidays that close.
const holding = computed<Closure[]>(() => (item.value.holding ?? []).filter((h) => h.data.closed === true)
  .map((h) => ({ _id: `closure-${h.from}`, when: { from: h.from, to: h.until }, closed: true as const, ...(h.name ? { reason: h.name, ...(h.lang ? { lang: { reason: h.lang.name } } : {}) } : {}) })))
const ahead = computed<Array<Exception | Closure | HolidayClosure>>(() => [
  ...data.value.exceptions.filter((e) => e.when.to >= today.value && shown(e)),
  ...holding.value,
  ...upcomingClosures(ctx.value, today.value, 90),
].sort((a, b) => a.when.from.localeCompare(b.when.from)))
const todayKey = computed(() => weekdayOf(today.value))
const isClosure = (e: Exception | Closure | HolidayClosure): e is Closure | HolidayClosure => 'closed' in e
const reasonOf = (e: Exception | Closure | HolidayClosure) => ('holiday' in e ? e.holiday[lang.value] : e.reason)
// A closure's or a season's name carries `lang` only when it is the main language's text (none in this language).
const reasonLang = (e: Exception | Closure | HolidayClosure) => ('holiday' in e ? lang.value : isClosure(e) ? e.lang?.reason : hours.value.lang[`exceptions.${e._id}.reason`])
const special = (e: Exception) => spansText(spansOf(e), t('and'))
const dayMonth = { day: 'numeric', month: 'long' } as const
// A season's dates wrap only after the dash, never inside a date ("1. November 2026–" / "31. März 2027" on a phone).
const planDates = (c: { starts: string; ends?: string }) => (c.ends ? format.range(c.starts, c.ends, dayMonth).replace(/ /g, '\u00a0') : t('fromDate', { date: format.date(c.starts, dayMonth) }))
const cell = (d: DayHours) => (d.closed ? t('closedDay') : timesOf(d, t('and')))
// Today's row says what applies today, by the same rule as the Heute board: a closure, a holiday or special hours.
const todayCell = computed(() => {
  const state = todayState(ctx.value, today.value)
  if (state.kind === 'open') return spansText(state.times, t('and'))
  return state.kind === 'restDay' ? t('closedDay') : t('closedToday')
})
</script>

<template>
  <div v-ginko="hours" class="hours">
    <table>
      <caption class="sr">{{ t('hours') }}</caption>
      <tbody>
        <tr v-for="d in week" :key="d.day" :class="{ today: d.day === todayKey }">
          <th scope="row">{{ labels.weekdays[d.day] }}</th>
          <td>{{ d.day === todayKey ? todayCell : cell(d) }}</td>
        </tr>
      </tbody>
    </table>
    <div v-for="c in coming" :key="c.starts" class="plan">
      <h3>{{ planDates(c) }}<template v-if="c.name">: <span :lang="c.lang?.name">{{ c.name }}</span></template></h3>
      <table>
        <tbody>
          <tr v-for="d in daysOf(c.week)" :key="d.day">
            <th scope="row">{{ labels.weekdays[d.day] }}</th>
            <td>{{ cell(d) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="ahead.length" class="exceptions">
      <h3>{{ t('exceptions') }}</h3>
      <ul>
        <li v-for="e in ahead" :key="e._id">
          <span class="when">{{ format.range(e.when.from, e.when.to) }}</span>
          <!-- The owner's reason and the state on their own lines: a reason is free text and may end in a full stop. -->
          <span class="what">
            <span v-if="reasonOf(e)" :lang="reasonLang(e)">{{ reasonOf(e) }}</span>
            <span class="state">{{ isClosure(e) ? t('closed') : special(e) }}</span>
          </span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 9px 0; border-bottom: 1px solid var(--rule); vertical-align: baseline; }
th { font-weight: 500; padding-right: 16px; width: 9rem; }
td { color: var(--ink-2); }
tr.today th, tr.today td { color: var(--ink); font-weight: 700; }
tr.today th::after { content: ''; display: inline-block; width: 8px; height: 8px; margin-left: 8px; border-radius: 50%; background: var(--linde); vertical-align: middle; }
.plan { margin-top: 28px; }
.plan h3 { font-size: 1.25rem; margin-bottom: 8px; }
.exceptions { margin-top: 28px; }
.exceptions h3 { font-size: 1.25rem; margin-bottom: 8px; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
li { display: grid; gap: 0 16px; }
.when { font-weight: 700; }
.what > span { display: block; }
.state { color: var(--ink-2); }
@media (min-width: 720px) { li { grid-template-columns: 18rem 1fr; } }
</style>
