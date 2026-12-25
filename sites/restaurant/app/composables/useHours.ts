// The opening hours as the bundle has them (today's values with the dated changes ahead and the ones that hold), shaped
// for the `hoursOn` rule. One place, so the Heute board, the hours table and the JSON-LD read the same context.
import type { HoursContext, HoursData, HoursItem } from '../utils/site'

/** Awaited. */
export async function useHours() {
  // `country` of ginko.config.ts: its public holidays count, as in the Studio. Read before the first await: Nuxt loses the request after it.
  const country = useRuntimeConfig().public.ginko.country
  const hours = await useGinko('hours')
  const data = computed(() => hours.value.data as unknown as HoursData & { holidayNoticeDays: number })
  const item = computed<HoursItem>(() => ({ data: data.value, upcoming: hours.value.upcoming, holding: hours.value.holding }))
  const ctx = computed<HoursContext>(() => ({ hours: item.value, country }))
  return { hours, data, item, ctx }
}
