import { weekdayOf } from '../utils/site'

/**
 * The lunch week to show: the entry of the running week (`current` of the `lunch` collection, which turns to the coming
 * week after the last workday). `week` is undefined when that week has no menu online; the page then shows `lunchPending`. Awaited.
 */
export async function useLunchWeek() {
  const { today } = useSite()
  const lunch = await useGinko('lunch')
  const week = computed(() => lunch.value.current)
  const todayKey = computed(() => weekdayOf(today.value))
  /** The lunch days from the week's first day (`weekOf`) on, each with its day key: the rows are the site's workdays. */
  const days = computed(() => {
    const data = week.value?.data
    if (!data) return []
    const start = Date.parse(`${data.weekOf}T12:00:00Z`)
    return Array.from({ length: 7 }, (_, i) => weekdayOf(new Date(start + i * 86_400_000).toISOString().slice(0, 10))).flatMap((day) => {
      const row = data.days[day]
      return row ? [{ day, ...row }] : []
    })
  })
  return { week, todayKey, days }
}
