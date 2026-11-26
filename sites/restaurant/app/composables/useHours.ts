// The opening hours as the bundle has them (today's values with the dated changes ahead and the ones that hold), shaped
// for the preset's `hoursOn` rule. One place, so the Heute board, the hours table and the JSON-LD read the same context.
import type { HoursContext, HoursData, HoursItem } from '../utils/site'

export function useHours() {
  const hours = useGinko('hours')
  const { today } = useSite()
  const data = computed(() => hours.value.data as unknown as HoursData & { holidayNoticeDays: number })
  const item = computed<HoursItem>(() => ({ data: data.value, upcoming: hours.value.upcoming, holding: hours.value.holding }))
  const ctx = computed<HoursContext>(() => ({ hours: item.value, today: today.value }))
  return { hours, data, item, ctx }
}
