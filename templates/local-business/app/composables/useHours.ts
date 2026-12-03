// Synced from templates/_features/hours/app/composables/useHours.ts by `pnpm templates sync`. Edit the source, not this copy.
import { valuesOn } from '@lupinum/ginko'
import {
  calendarOfCountry, hoursLine, hoursOn, upcomingClosures, upcomingWeeks,
  type Closure, type DayHours, type HoursContext, type HoursData, type HoursItem, type Weekday,
} from '@lupinum/ginko/patterns'

/** The day keys of the stored week, Monday first. */
const KEYS: Weekday[] = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']
/** The owner's choices for public holidays (`HolidaySetting`). */
const HOLIDAY_SETTINGS = ['sunday', 'closed', 'normal'] as const

/**
 * The opening hours of the site, read once per component: the `hours` single as the bundle has it (today's values, the
 * dated changes ahead in `upcoming` and the ones that hold in `holding`), shaped for the rules of
 * `@lupinum/ginko/patterns`, with the site's country for public holidays. `now` is the time of the server's
 * render, carried to the browser, so both show the same state; HoursToday moves it on every minute.
 */
export async function useHours() {
  const today = useGinkoToday()
  const locale = useGinkoLocale()
  const { timeZone } = useGinkoSite()
  // `country` of ginko.config.ts (ISO 3166-1, '' when unset): its public holidays count, as in the Studio.
  const country: string = useRuntimeConfig().public.ginko.country
  const now = useState('hours:now', () => Date.now())
  const { firstDay } = useGinkoWeek()
  const hours = await useGinko('hours')

  const data = computed<HoursData>(() => {
    const { week, closed, exceptions, holidays } = hours.value.data
    return {
      week,
      ...(closed === true ? { closed: true } : {}),
      exceptions: exceptions.map((e) => ({ ...e, reason: e.reason ?? '' })),
      holidays: HOLIDAY_SETTINGS.find((setting) => setting === holidays),
    }
  })
  const item = computed<HoursItem>(() => ({ data: data.value, upcoming: hours.value.upcoming, holding: hours.value.holding }))
  const ctx = computed<HoursContext>(() => ({ hours: item.value, country }))
  /** Today's values, also from a bundle made before today (a cached page over midnight, a file site built last week),
   *  with the change that gives each field (`by`: a closure's name, a season's days). */
  const todays = computed(() => valuesOn(item.value, today.value))

  /** Today's opening spans (empty when closed). */
  const todayRule = computed(() => hoursOn(ctx.value, today.value))
  const line = computed(() => hoursLine(todays.value.data, { timeZone, now: new Date(now.value), holidays: calendarOfCountry(country) ?? 'none', reason: todays.value.by.closed?.name }))
  // On the first day of new opening hours, yesterday's span past midnight is taken from the new hours.
  const yesterday = computed(() => {
    const rule = hoursOn(ctx.value, plusDays(today.value, -1))
    return rule.closed ? [] : rule.times
  })
  const state = computed(() => hoursNow(line.value, clockIn(timeZone, now.value), locale.value, yesterday.value))
  /** The language of a closure's name when it is the main language's text (no name in this language). */
  const reasonLang = computed(() => todays.value.by.closed?.lang?.name)
  /** The next day after today on which the place opens, within two weeks, with its first opening time. */
  const nextOpen = computed(() => {
    for (let i = 1; i <= 14; i++) {
      const date = plusDays(today.value, i)
      const rule = hoursOn(ctx.value, date)
      if (!rule.closed && rule.times[0]) return { date, from: rule.times[0].from }
    }
    return undefined
  })
  /** The week that applies today (today's values: a running season is in them), in the order of the site's week, with
   *  the season that holds (its name and this time's last day). */
  const week = computed(() => {
    const keys = [...KEYS.slice(firstDay - 1), ...KEYS.slice(0, firstDay - 1)]
    const by = todays.value.by.week
    const season = by?.until !== undefined ? { ends: by.until, ...(by.name ? { name: by.name } : {}) } : undefined
    return { season, days: keys.map((key) => ({ day: key, ...(todays.value.data.week[key] ?? { closed: true }) } satisfies DayHours & { day: Weekday })) }
  })
  /** Seasons and new hours that start within 120 days. */
  const comingWeeks = computed(() => upcomingWeeks(item.value, today.value, 120))
  /** Closures that run on past today (a holiday that started) and those that start within 90 days (the owner's and
   *  closing public holidays), the next first. */
  const closures = computed(() => [
    ...(item.value.holding ?? []).filter((h) => h.data.closed === true && h.until > today.value)
      .map((h): Closure => ({ _id: `closure-${h.from}`, when: { from: h.from, to: h.until }, closed: true, ...(h.name ? { reason: h.name, ...(h.lang ? { lang: { reason: h.lang.name } } : {}) } : {}) })),
    ...upcomingClosures(ctx.value, today.value, 90),
  ])

  return { hours, ctx, now, today, state, reasonLang, todayRule, nextOpen, week, comingWeeks, closures }
}
