// The public surface, listed on purpose: everything not named here is internal and may change in any release.
// Every name below is described in the README.
export { allergensEU, events, isLunchPlaceholder, gallery, hours, lunch, menu, menuCategories, notices, type MenuCategory } from './bricks.ts'
export { allergenNames, weekdayNames } from './names.ts'
export {
  hoursOn, noticesOn, spansOf, spansText, timesOf, todayState, upcomingClosures, upcomingHolidayClosures, upcomingWeeks, weekdayOf,
  type Closure, type DayHours, type DayRule, type Exception, type Holiday, type HolidayClosure, type HoursContext, type HoursData, type HoursItem, type HoursSource,
  type Span, type TodayState, type UpcomingWeek, type Weekday, type WeekHours,
} from './hours.ts'
export type { HolidayCalendar, HolidaysOption } from './holidays.ts'
export { eventJsonLd, restaurantJsonLd, type EventJsonLdInput, type JsonLdMenuSection, type RestaurantJsonLdInput } from './jsonld.ts'
