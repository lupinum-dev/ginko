// Opening hours: one rule, `hoursOn`, answers "what applies on day X". Every display builds on it.

import { calendarOfCountry, type StoredHolidays } from '../core/holidays.ts'
import { todayIn } from '../core/time.ts'
import { valuesOn } from '../core/changes.ts'
import type { Holding, Upcoming } from '../core/bundle.ts'
import { addDays, weekdayKeys, weekdayOf, type Weekday } from './weekdays.ts'
import { austrianHolidays, calendarOf, type Holiday, type HolidayNames, type HolidaysOption } from './holidays.ts'

export { addDays, weekdayKeys, weekdayOf, type Weekday }
export { austrianHolidays, type Holiday, type HolidayNames }

export interface Times { from1?: string; to1?: string; from2?: string; to2?: string }
export interface DayHours extends Times { closed: boolean }
/** A week as the rows field `week` stores it: the hours of each day by its key. A day without a row reads as unknown. */
export type WeekHours = Partial<Record<Weekday, DayHours>>
/** An item of the list of other hours on single days: its days, a reason and its times. Without times it does nothing. */
export interface Exception extends Times {
  _id: string
  when: { from: string; to: string }
  reason: string
}
/** A public holiday on which the house is closed, listed with the closures (see `upcomingClosures`). Guests read its name in their language from `holiday`. */
export interface HolidayClosure {
  _id: string
  when: { from: string; to: string }
  closed: true
  holiday: HolidayNames
}
/**
 * A closure ahead, a dated change of `closed` (see `upcomingClosures`): its days, `reason` = the change's name in the
 * page's language (else the main language's, then `lang.reason` is its tag), `yearly` when it comes back every year.
 */
export interface Closure {
  _id: string
  when: { from: string; to: string }
  closed: true
  reason?: string
  lang?: { reason: string }
  yearly?: true
}
export type HolidaySetting = 'sunday' | 'closed' | 'normal'
export interface HoursData {
  week: WeekHours
  /** Closed until someone switches it back; a closure for some days is a dated change of it. Missing reads as open. */
  closed?: boolean
  exceptions: Exception[]
  holidays?: HolidaySetting
}
/**
 * The single of `hours()` as a page gets it: today's values (`data`), the changes still ahead (`upcoming`) and those that
 * hold today (`holding`). A closure is a dated change of `closed`, a season a dated change of `week`.
 */
export interface HoursItem { data: HoursData; upcoming?: readonly Upcoming[]; holding?: readonly Holding[] }

export interface Span { from: string; to: string }
export function spansOf(t: Times): Span[] {
  return [[t.from1, t.to1], [t.from2, t.to2]].filter((p): p is [string, string] => !!p[0] && !!p[1]).map(([from, to]) => ({ from, to }))
}
export function spansText(spans: Span[], and: string): string {
  return spans.map((s) => `${s.from}–${s.to}`).join(` ${and} `)
}

/** The opening times of one weekday as text: `11:30–14:00 and 17:30–22:00` with `and` = "and". Empty when closed. */
export function timesOf(day: DayHours | undefined, and: string): string {
  if (!day || day.closed) return ''
  return spansText(spansOf(day), and)
}

/** The public holiday on `date` in `calendar`. */
export function holidayOn(date: string, calendar: HolidaysOption): Holiday | undefined {
  return calendarOf(calendar)(Number(date.slice(0, 4))).find((h) => h.date === date)
}

/** What decided a day: a closure (`closed`), an item of the list, a public holiday, a season (a change of `week` with an end), the week (new hours for good
 * that have come are the week). */
export type HoursSource = 'closure' | 'exception' | 'holiday' | 'season' | 'week'
export interface DayRule {
  closed: boolean
  times: Span[]
  /** The owner's text: the name of the closure, or the reason of an item of the list. */
  reason?: string
  source: HoursSource
  /** Bundle path of an item's reason, so the page can set its language (`exceptions.<id>.reason`). */
  field?: string
  /** A closure's name shown in the main language: its tag, for the page's `lang`. */
  lang?: { reason: string }
  /** Set when a public holiday decided the result: its name in German and English. */
  holiday?: HolidayNames
}
export interface HoursContext {
  hours: HoursItem
  /** Which public holidays count. Code-level config of the site, not an owner setting; wins over `country`. */
  calendar?: HolidaysOption
  /**
   * The site's country (`useRuntimeConfig().public.ginko.country`): its calendar counts when `calendar` is not given.
   * Neither given: no public holidays, and a warning in the server's log. A country without a calendar: none either.
   */
  country?: string
}

/** The calendar of a context: `calendar`, else the one of `country`, else none. */
export function calendarIn(ctx: Pick<HoursContext, 'calendar' | 'country'>): HolidaysOption {
  return ctx.calendar ?? (ctx.country ? calendarOfCountry(ctx.country) : undefined) ?? 'none'
}

let warned = false
/**
 * The owner chose what happens on public holidays, and the page names no calendar, so the site says "open" on Christmas
 * Day. Once per process and on the server only (the dev terminal, the build, the function's log), never in a visitor's console.
 */
function warnNoCalendar(ctx: HoursContext) {
  if (warned || ctx.calendar !== undefined || ctx.country || 'window' in globalThis) return
  warned = true
  console.warn("[ginko] The opening hours count no public holidays: the context of `hoursOn`, `todayState` and the other hours rules has no `calendar` and no `country`. Pass `calendar: 'AT'` or `country` (set it in ginko.config.ts, read it from useRuntimeConfig().public.ginko.country), or `calendar: 'none'` to keep it so.")
}

/** @internal The week that applies on `day` (a season's or the normal one), for the JSON-LD. */
export function weekOn(ctx: Pick<HoursContext, 'hours'>, day: string): WeekHours {
  return valuesOn(ctx.hours, day).data.week
}

function ruleOfDay(day: DayHours | undefined, source: HoursSource): DayRule {
  if (!day || day.closed) return { closed: true, times: [], source }
  return { closed: false, times: spansOf(day), source }
}

/**
 * What applies on `date`. Order: a closure (`closed` is true, the name of the change that gives it is the reason), an
 * item of the list of other hours that covers the date, a public holiday (by the holiday setting; `'sunday'` takes the
 * Sunday row of that day's week), the week of that day (a season's when a change gives it). Any day reads what the
 * bundle knows of it (`valuesOn`).
 */
export function hoursOn(ctx: HoursContext, date: string): DayRule {
  const { data, by } = valuesOn(ctx.hours, date)
  if (data.closed === true) return { closed: true, times: [], ...closureReason(by.closed), source: 'closure' }

  const exception = (data.exceptions ?? []).find((e) => e.when.from <= date && date <= e.when.to && spansOf(e).length > 0)
  if (exception) return { closed: false, times: spansOf(exception), reason: exception.reason, source: 'exception', field: `exceptions.${exception._id}.reason` }

  const { week } = data
  const holiday = holidayOn(date, calendarIn(ctx))
  const setting = data.holidays ?? 'sunday'
  if (setting !== 'normal') warnNoCalendar(ctx)
  if (holiday && setting !== 'normal') {
    const base = setting === 'closed' ? undefined : week.su
    return { ...ruleOfDay(base, 'holiday'), holiday: { de: holiday.de, en: holiday.en } }
  }

  // A season is a change of the week with an end; new hours for good that have come are the normal week.
  return ruleOfDay(week[weekdayOf(date)], by.week?.until !== undefined ? 'season' : 'week')
}

/** The 7 days from `monday`, each with what applies. */
export function weekOf(ctx: HoursContext, monday: string): Array<DayRule & { date: string; weekday: Weekday }> {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i)
    return { date, weekday: weekdayOf(date), ...hoursOn(ctx, date) }
  })
}

/** The reason of a closure: the name of the change that gives it, and its `lang` when that is the main language's text. */
function closureReason(time: { name?: string; lang?: { name: string } } | undefined): { reason?: string; lang?: { reason: string } } {
  return time?.name ? { reason: time.name, ...(time.lang ? { lang: { reason: time.lang.name } } : {}) } : {}
}

/**
 * `times` are the opening spans; join them with `spansText(times, and)` in the page's language. `field` is the bundle
 * path of an item's reason, for its language; a closure's reason (its name) has `lang.reason` when it is shown in the
 * main language.
 */
export type TodayState =
  | { kind: 'open'; times: Span[]; reason?: string; field?: string }
  | { kind: 'closed'; reason?: string; lang?: { reason: string } }
  /** Closed for a public holiday; `holiday` has its name in German and English. */
  | { kind: 'holiday'; holiday: HolidayNames }
  | { kind: 'restDay' }

/** Whether the house is open on `today` (the reader's day, which may be after the item's day), by `hoursOn`. */
export function todayState(ctx: HoursContext, today: string): TodayState {
  const rule = hoursOn(ctx, today)
  if (!rule.closed) return { kind: 'open', times: rule.times, ...(rule.source === 'exception' ? { reason: rule.reason, field: rule.field } : {}) }
  if (rule.source === 'closure') return { kind: 'closed', ...(rule.reason ? { reason: rule.reason } : {}), ...(rule.lang ? { lang: rule.lang } : {}) }
  if (rule.holiday) return { kind: 'holiday', holiday: rule.holiday }
  return { kind: 'restDay' }
}

/**
 * The notices to show on `today`. A notice that ends today (`until` is today) is about today, so a closure today wins
 * over it: on a day the house is closed ("Heute geschlossen" or a closure of several days), such a notice ("Heute sind
 * wir ausgebucht.") is left out. Rest days and public holidays do not hide notices, and notices that end later stay.
 */
export function noticesOn<N extends { data: { until?: string | null } }>(notices: readonly N[], ctx: HoursContext, today: string): N[] {
  if (todayState(ctx, today).kind !== 'closed') return [...notices]
  return notices.filter((n) => n.data.until !== today)
}

/**
 * Public holidays on which the house is closed, starting after `today` and within `days` days. A holiday on a day the
 * week of that day (a season's or the normal one) closes anyway is left out: it closes nothing the visitor could have
 * come on.
 */
export function upcomingHolidayClosures(ctx: HoursContext, today: string, days: number): HolidayClosure[] {
  const out: HolidayClosure[] = []
  for (let i = 1; i <= days; i++) {
    const date = addDays(today, i)
    const rule = hoursOn(ctx, date)
    if (rule.source === 'holiday' && rule.closed && rule.holiday && !ruleOfDay(weekOn(ctx, date)[weekdayOf(date)], 'week').closed) {
      out.push({ _id: `holiday-${date}`, when: { from: date, to: date }, closed: true, holiday: rule.holiday })
    }
  }
  return out
}

/**
 * Closures that start after `today` and within `days` days: the dated changes of `closed` with an end (`hours.upcoming`;
 * a yearly one with its next days), and the public holidays that close the house (by `calendarIn(ctx)`). A holiday
 * entry has `holiday`, an owner's closure its name as `reason`. A closure that holds is today's state (`todayState`).
 */
export function upcomingClosures(ctx: HoursContext, today: string, days: number): Array<Closure | HolidayClosure> {
  const until = addDays(today, days)
  const closures: Array<Closure | HolidayClosure> = (ctx.hours.upcoming ?? [])
    .filter((u): u is Upcoming & { until: string } => u.until !== undefined && u.data.closed === true && u.from > today && u.from <= until)
    .map((u) => ({ _id: `closure-${u.from}`, when: { from: u.from, to: u.until }, closed: true as const, ...closureReason(u), ...(u.yearly ? { yearly: true as const } : {}) }))
  closures.push(...upcomingHolidayClosures(ctx, today, days))
  return closures.sort((a, b) => a.when.from.localeCompare(b.when.from))
}

/** A coming week of hours (see `upcomingWeeks`). */
export interface UpcomingWeek { starts: string; ends?: string; name?: string; lang?: { name: string }; yearly?: true; week: WeekHours }

/**
 * The changes of `week` that start after `today` and within `days` days, in the order of their starts: a season with its
 * own last day (`ends`, not cut by a later season), or new hours for good (no `ends`). A season that holds is today's.
 */
export function upcomingWeeks(hours: Pick<HoursItem, 'upcoming'>, today: string, days: number): UpcomingWeek[] {
  const until = addDays(today, days)
  return (hours.upcoming ?? [])
    .filter((u) => Object.hasOwn(u.data, 'week') && u.data.week !== null && u.from > today && u.from <= until)
    .map((u) => ({ starts: u.from, ...(u.until ? { ends: u.until } : {}), ...(u.name ? { name: u.name, ...(u.lang ? { lang: u.lang } : {}) } : {}), ...(u.yearly ? { yearly: true as const } : {}), week: u.data.week as WeekHours }))
    .sort((a, b) => a.starts.localeCompare(b.starts))
}

/**
 * Today's line of the hours (the Studio's status, SPEC templates 7.1): the opening ranges, closed (with the owner's
 * text in `reason`, or the public holiday in `holiday`), or unknown. Unknown: the data is not hours (no week row for
 * today), an open day has no times, a site calendar in code (`holidays: 'custom'`) could decide the day and only the
 * site can run it, or the schema stores no calendar and today is an Austrian public holiday (see `HoursLineContext`).
 * `calendar`: the hours of today are entered and only a holiday calendar the line cannot run is in the way, so nothing
 * is missing for the owner to enter.
 */
export type HoursLine =
  | { state: 'open'; ranges: Array<[from: string, to: string]> }
  | { state: 'closed'; reason?: string | Record<string, string>; holiday?: HolidayNames }
  | { state: 'unknown'; calendar?: true }

export interface HoursLineContext {
  /** The site's IANA time zone: "today" is the date there. */
  timeZone: string
  /** Default: the current time. */
  now?: Date
  /**
   * `schema.holidays`. Absent: a schema released before `country` existed. Its site may close on Austrian holidays
   * (a site of `@lupinum/ginko-preset-gastro`) or on none (the neutral pattern), and the schema cannot tell which; on a day where
   * the two differ the line is unknown rather than wrong.
   */
  holidays?: StoredHolidays
  /**
   * The name of the closure that holds today, which the values do not carry (`valuesOn(item, today).by.closed?.name`):
   * a line closed by `closed` gives it as `reason`.
   */
  reason?: string
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string | Record<string, string> => typeof v === 'string' ? v !== '' : isRecord(v) && Object.values(v).every((x) => typeof x === 'string')

/** Hours data as the server stores it: a week of day rows by key, maybe the list of other hours and `closed`. */
function asHours(data: unknown): HoursData | undefined {
  if (!isRecord(data) || !isRecord(data.week) || !Object.values(data.week).every(isRecord)) return undefined
  if (data.exceptions !== undefined && data.exceptions !== null && !(Array.isArray(data.exceptions) && data.exceptions.every((e) => isRecord(e) && isRecord(e.when)))) return undefined
  return { ...data, exceptions: (data.exceptions ?? []) } as unknown as HoursData
}

/**
 * `hours` (the values of today of the single of `hours()`: a closure or a season that holds today is in them) today in
 * the site's time zone; see `HoursLine`. `ctx.reason` names a closure that holds today.
 */
export function hoursLine(data: unknown, ctx: HoursLineContext): HoursLine {
  const hours = asHours(data)
  if (!hours) return { state: 'unknown' }
  const line = lineToday(hours, ctx)
  return line.state === 'closed' && hours.closed === true && ctx.reason ? { state: 'closed', reason: ctx.reason } : line
}

function lineToday(hours: HoursData, ctx: HoursLineContext): HoursLine {
  const today = todayIn(ctx.timeZone, ctx.now)
  if (ctx.holidays === undefined) {
    const [none, at] = [lineOn(hours, today, 'none'), lineOn(hours, today, 'AT')]
    if (JSON.stringify(none) === JSON.stringify(at)) return none
    // Hours missing for today stay missing whatever the calendar; otherwise only the calendar is in doubt.
    return none.state === 'unknown' ? none : at.state === 'unknown' ? at : { state: 'unknown', calendar: true }
  }
  const rule = hoursOn({ hours: { data: hours }, calendar: ctx.holidays === 'custom' ? 'none' : ctx.holidays }, today)
  const line = lineOf(rule, hours, today)
  // An owner's rule decides before any holiday; below it, a calendar only the site's code knows could.
  if (ctx.holidays === 'custom' && line.state !== 'unknown' && rule.source !== 'closure' && rule.source !== 'exception') return { state: 'unknown', calendar: true }
  return line
}

function lineOn(hours: HoursData, today: string, calendar: 'none' | 'AT'): HoursLine {
  return lineOf(hoursOn({ hours: { data: hours }, calendar }, today), hours, today)
}

function lineOf(rule: DayRule, hours: HoursData, today: string): HoursLine {
  if ((rule.source === 'week' || rule.source === 'season') && !hours.week[weekdayOf(today)]) return { state: 'unknown' }
  if (rule.closed) {
    if (rule.holiday) return { state: 'closed', holiday: { de: rule.holiday.de, en: rule.holiday.en } }
    return isText(rule.reason) ? { state: 'closed', reason: rule.reason } : { state: 'closed' }
  }
  const ranges = rule.times.filter((s) => TIME.test(s.from) && TIME.test(s.to)).map((s): [string, string] => [s.from, s.to])
  return ranges.length ? { state: 'open', ranges } : { state: 'unknown' }
}
