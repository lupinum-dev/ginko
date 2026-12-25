// Deprecated: the restaurant bricks and rules live in `@lupinum/ginko/patterns`. This package gives them under their old
// names for one more minor version. Where the general pattern differs, the function here states the option that keeps the
// stored model and the results a site already has. The return types are written, so that the declarations name
// `@lupinum/ginko/patterns` and do not carry a copy of its types (`ReturnType` of `events` is its last overload, the
// restaurant's).
import * as patterns from '@lupinum/ginko/patterns'
import type { Closure, DayRule, HolidayClosure, HoursContext, TodayState } from '@lupinum/ginko/patterns'

export {
  allergenNames, allergensEU, gallery, isLunchPlaceholder, lunch, menu, menuCategories, spansOf, spansText, timesOf, upcomingWeeks, weekdayNames, weekdayOf,
  type Closure, type DayHours, type DayRule, type Exception, type Holiday, type HolidayCalendar, type HolidayClosure, type HolidaysOption, type HoursContext, type HoursData,
  type HoursItem, type HoursSource, type JsonLdMenuSection, type MenuCategory, type RestaurantJsonLdInput, type Span, type TodayState, type UpcomingWeek, type Weekday, type WeekHours,
} from '@lupinum/ginko/patterns'

/** @deprecated Use `hours({ for: 'restaurant' })` of `@lupinum/ginko/patterns`: the same stored model. */
export const hours = (): ReturnType<typeof patterns.hours> => patterns.hours({ for: 'restaurant' })
/** @deprecated Use `notices({ for: 'restaurant' })` of `@lupinum/ginko/patterns`: the same stored model. */
export const notices = (): ReturnType<typeof patterns.notices> => patterns.notices({ for: 'restaurant' })
/** @deprecated Use `events({ for: 'restaurant' })` of `@lupinum/ginko/patterns`: the same stored model. */
export const events = (): ReturnType<typeof patterns.events> => patterns.events({ for: 'restaurant' })

/** The context with Austria as the calendar when it names none. */
const inAustria = (ctx: HoursContext): HoursContext => (ctx.calendar !== undefined || ctx.country ? ctx : { ...ctx, calendar: 'AT' })

/** @deprecated Use `hoursOn` of `@lupinum/ginko/patterns` and state `calendar: 'AT'` or `country` in the context. */
export const hoursOn = (ctx: HoursContext, date: string): DayRule => patterns.hoursOn(inAustria(ctx), date)
/** @deprecated Use `todayState` of `@lupinum/ginko/patterns` and state `calendar: 'AT'` or `country` in the context. */
export const todayState = (ctx: HoursContext, today: string): TodayState => patterns.todayState(inAustria(ctx), today)
/** @deprecated Use `noticesOn` of `@lupinum/ginko/patterns` and state `calendar: 'AT'` or `country` in the context. */
export const noticesOn = <N extends { data: { until?: string | null } }>(notices: readonly N[], ctx: HoursContext, today: string): N[] => patterns.noticesOn(notices, inAustria(ctx), today)
/** @deprecated Use `upcomingClosures` of `@lupinum/ginko/patterns` and state `calendar: 'AT'` or `country` in the context. */
export const upcomingClosures = (ctx: HoursContext, today: string, days: number): Array<Closure | HolidayClosure> => patterns.upcomingClosures(inAustria(ctx), today, days)
/** @deprecated Use `upcomingHolidayClosures` of `@lupinum/ginko/patterns` and state `calendar: 'AT'` or `country` in the context. */
export const upcomingHolidayClosures = (ctx: HoursContext, today: string, days: number): HolidayClosure[] => patterns.upcomingHolidayClosures(inAustria(ctx), today, days)
/** @deprecated Use `restaurantJsonLd` of `@lupinum/ginko/patterns` and state `calendar: 'AT'` or `country` in `hours`. */
export const restaurantJsonLd = (input: patterns.RestaurantJsonLdInput): Record<string, unknown> => patterns.restaurantJsonLd({ ...input, hours: inAustria(input.hours) })

/** @deprecated Use the type of `@lupinum/ginko/patterns`, where `timeZone` is required. */
export type EventJsonLdInput = Omit<patterns.EventJsonLdInput, 'timeZone' | 'location' | 'end' | 'online' | 'country' | 'sessions'> & { timeZone?: string; location: NonNullable<patterns.EventJsonLdInput['location']> }
/** @deprecated Use `eventJsonLd` of `@lupinum/ginko/patterns` and pass `timeZone`; without it the start here has no offset. */
export function eventJsonLd({ timeZone, ...input }: EventJsonLdInput): Record<string, unknown> {
  const ld = patterns.eventJsonLd({ ...input, timeZone: timeZone ?? 'UTC' })
  return timeZone ? ld : { ...ld, startDate: input.start ? `${input.when.from}T${input.start}` : input.when.from }
}
