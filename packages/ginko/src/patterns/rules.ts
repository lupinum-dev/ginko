// The status rules of the patterns: the lines a single shows on the Studio's Today page, by name
// (`status: { rule: 'opening-hours' }`). The core knows a rule only by name: every caller that checks a schema or
// computes a line (`checkSchema`, `checkSite`, `brickStatus`) passes `statusRules`, so the server knows the rules of the
// pattern packages it was built with. A site names a rule; it cannot add one.
import type { Label, StatusLine, StatusRule } from '../core/index.ts'
import { hoursLine } from './hours.ts'

/**
 * Today's opening hours of a single with `status: { rule: 'opening-hours' }`: closed (with the public holiday's name
 * when a holiday closes the house), open in `ranges` (`['11:30', '14:30']`), or unknown (the hours give no answer for
 * today, which makes the section due). A closure's reason is the name of its change, not a value: Today shows it in the
 * change's own line.
 */
export type HoursToday = { closed: true; reason?: Label } | { ranges: readonly (readonly [string, string])[] } | { unknown: true }

/** The days of a week, the row set of the hours' `week`. */
const WEEK = { type: 'rows', rows: 'weekdays' } as const

/**
 * The opening hours of `hours()`: today's hours on `today`, by the hours rules with the site's stored `holidays`, from
 * the values of today (a closure or a season that holds today is in them). A public holiday's name is the `reason`. No
 * line (not due) when the hours are entered and only a holiday calendar the server cannot run could decide the day;
 * `unknown` (due) is for hours missing for that day.
 */
export const openingHours: StatusRule<HoursToday> = {
  inputs: { week: WEEK, closed: { type: 'boolean' }, exceptions: { type: 'list' }, holidays: { type: 'choice' } },
  today(data, { today, schema }) {
    // hoursLine reads "today" from a clock in a zone; noon UTC of the given day is that day in UTC.
    const line = hoursLine(data, { timeZone: 'UTC', now: new Date(`${today}T12:00:00Z`), ...(schema.holidays !== undefined ? { holidays: schema.holidays } : {}) })
    if (line.state === 'open') return { line: { ranges: line.ranges }, due: false }
    if (line.state === 'unknown') return line.calendar ? null : { line: { unknown: true }, due: true }
    const reason = line.reason ?? (line.holiday && { de: line.holiday.de, en: line.holiday.en })
    return { line: reason ? { closed: true, reason } : { closed: true }, due: false }
  },
}

/** The status rules Ginko knows, by name. Pass them to `checkSchema`, `checkSite` and `brickStatus`. */
export const statusRules = { 'opening-hours': openingHours } satisfies Record<string, StatusRule>

/** The name of a status rule Ginko knows: what `status: { rule }` takes in a site file. */
export type StatusRuleName = keyof typeof statusRules

/** A line of the Today page with the lines of the known rules: what the server computes and the Studio renders. */
export type TodayLine = StatusLine<typeof statusRules>
