// The opening hours brick (`hours`): the weekly hours, other hours on single days and the public-holiday setting. A
// closure and a season are dated changes of `closed` and `week` (slice 6); the rules that read them are in hours.ts.
// Labels in German and English; a site in another language falls back to English. Stored names and types are data of
// the sites: never rename them.
import { f } from '../core/fields.ts'
import { single } from '../core/site.ts'
import type { Label } from '../core/types.ts'
import type { BasicsOptions, TradeOptions } from './shared.ts'
import { weekdayKeys, type Weekday } from './weekdays.ts'

export type { BasicsOptions, TradeOptions }

/** A schema label in both languages. */
export const both = (de: string, en: string) => ({ de, en })

/** The default week: one row per day key, as the rows field `week` stores it. */
type WeekDefault = Record<Weekday, { closed: boolean; from1?: string; to1?: string; from2?: string; to2?: string }>

/** Monday to Friday 09:00–17:00, closed at the weekend. */
const officeWeek = Object.fromEntries(weekdayKeys.map((day) => {
  const closed = day === 'sa' || day === 'su'
  return [day, { closed, ...(closed ? {} : { from1: '09:00', to1: '17:00' }) }]
})) as WeekDefault

/** A restaurant's week: closed on Monday; 11:30–14:00 and 17:30–22:00 on the other days. */
const restaurantWeek = Object.fromEntries(weekdayKeys.map((day) => [day, day === 'mo' ? { closed: true } : { closed: false, from1: '11:30', to1: '14:00', from2: '17:30', to2: '22:00' }])) as WeekDefault

/** Every text of the hours brick. */
interface HoursTexts {
  hours: Label
  week: Label; closed: Label
  opens: Label; closes: Label; opensAgain: Label; opensAgainHint: Label; closesAgain: Label
  /** The switch `closed` of the brick: closed until switched back. */
  closedNow: Label
  otherHours: Label; otherHoursItem: Label; dates: Label; reason: Label; reasonHint: Label
  noticeDays: Label; noticeDaysHint: Label
  holidays: Label; holidaySunday: Label; holidayClosed: Label; holidayNormal: Label; holidaysHint: Label
  closedToday: Label; closure: Label; season: Label; newHours: Label; holidaySetting: Label
}

const neutral: HoursTexts = {
  hours: both('Öffnungszeiten', 'Opening hours'),
  week: both('Wochenplan', 'Weekly hours'), closed: both('Ganztägig geschlossen', 'Closed all day'),
  opens: both('Öffnet um', 'Opens at'), closes: both('Schließt um', 'Closes at'), opensAgain: both('Öffnet wieder um', 'Opens again at'),
  opensAgainHint: both('Nur wenn du untertags eine Pause machst.', 'Only if you close for a break during the day.'),
  closesAgain: both('Schließt wieder um', 'Closes again at'),
  closedNow: both('Geschlossen', 'Closed'),
  otherHours: both('Andere Zeiten an einzelnen Tagen', 'Other hours on single days'), otherHoursItem: both('Andere Zeiten', 'Other hours'), dates: both('Zeitraum', 'Dates'),
  reason: both('Grund', 'Reason'),
  reasonHint: both('Kurz, z. B. „Silvester“ oder „Inventur“. Steht so auf der Website.', 'Keep it short, e.g. “New Year’s Eve” or “Stocktaking”. Shown like this on the website.'),
  noticeDays: both('Schließungen ankündigen (Tage vorher)', 'Announce closures (days ahead)'),
  noticeDaysHint: both('So viele Tage vorher kündigt die Website eine Schließung oder einen geschlossenen Feiertag an.', 'How many days ahead the website announces a closure or a public holiday when you are closed.'),
  holidays: both('An Feiertagen', 'On public holidays'),
  holidaySunday: both('wie am Sonntag', 'same as Sunday'), holidayClosed: both('geschlossen', 'closed'), holidayNormal: both('normale Zeiten des Wochentags', 'the weekday’s usual hours'),
  holidaysHint: both(
    'Gilt für alle gesetzlichen Feiertage. „Wie am Sonntag“ nimmt die Sonntagszeiten, die an dem Tag gelten. Für andere Zeiten an einem einzelnen Feiertag trag sie unter „Andere Zeiten an einzelnen Tagen“ ein.',
    'Applies to every public holiday. “Same as Sunday” uses the Sunday hours that apply on that day. For other hours on a single holiday, add them under “Other hours on single days”.',
  ),
  closedToday: both('Heute geschlossen', 'Closed today'), closure: both('Urlaub oder Ruhetag eintragen', 'Enter closed days'),
  season: both('Saisonzeiten eintragen', 'Enter seasonal hours'), newHours: both('Neue Öffnungszeiten ab …', 'New opening hours from …'),
  holidaySetting: both('Öffnungszeiten an Feiertagen', 'Opening hours on public holidays'),
}

// Labels and hints are part of every site's stored schema: a changed word here is a changed model there.
const restaurant: HoursTexts = {
  ...neutral,
  closed: both('Ruhetag', 'Closed all day'),
  reasonHint: both('Kurz, z. B. „Heiligabend“ oder „Silvester“. Steht so auf der Website.', 'Keep it short, e.g. “Christmas Eve” or “New Year’s Eve”. Shown like this on the website.'),
  holidaysHint: both(
    'Gilt für alle gesetzlichen Feiertage. „Wie am Sonntag“ nimmt die Sonntagszeiten, die an dem Tag gelten. Für andere Zeiten an einem einzelnen Feiertag, z. B. am 26.12., trag sie unter „Andere Zeiten an einzelnen Tagen“ ein.',
    'Applies to every public holiday. “Same as Sunday” uses the Sunday hours that apply on that day. For other hours on a single holiday, such as 26 December, add them under “Other hours on single days”.',
  ),
}

/** Times of a weekday only when it is not closed (a closed day keeps its stored times). */
const open = { showWhen: { field: 'closed', not: true } } as const

/**
 * The two opening periods of a day (the stored limit). Neutral words, not "lunch" and "evening": a winter plan keeps
 * 17:00–21:30 in the first period, and the owner must not read that as lunch. `shown` is the weekday's `showWhen`; an
 * item of other hours has no `closed` next to its times.
 */
function timeFields(t: HoursTexts, shown: typeof open | object = {}) {
  return {
    from1: f.time(t.opens, { optional: true, ...shown }),
    to1: f.time(t.closes, { optional: true, ...shown }),
    from2: f.time(t.opensAgain, { optional: true, ...shown, hint: t.opensAgainHint }),
    to2: f.time(t.closesAgain, { optional: true, ...shown }),
  }
}

/** One row per weekday (`mo` … `su`): the normal week, and the week a season or new hours set. */
function weekField(t: HoursTexts, week: WeekDefault) {
  return f.rows(t.week, {
    rows: 'weekdays',
    fields: {
      closed: f.boolean(t.closed),
      ...timeFields(t, open),
    },
    default: week,
  })
}

/**
 * Weekly hours (two periods a day), other hours on single days, closures and seasons as dated changes, and the owner's
 * choice for public holidays. Which holidays count is the site's `country` or `calendar`; pass it to the rules
 * (`hoursOn`, `todayState`) as `ctx.country` or `ctx.calendar`.
 */
export function hours(opts: TradeOptions = {}) {
  const [t, week] = opts.for === 'restaurant' ? [restaurant, restaurantWeek] : [neutral, officeWeek]
  // A closure (from, until, every year, a reason as its name) and a season (its week, its days) are dated changes; the
  // page reads them ahead (`timeline`) and `hoursOn` decides each day.
  const days = { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' } as const
  return single({
    label: opts.label ?? t.hours,
    // Today's hours on the Studio's Today page (closed, open from … to …, or due when nothing is entered for today).
    status: { rule: 'opening-hours' },
    fields: {
      week: weekField(t, week),
      // Closed until someone switches it back. Optional: a file written before it reads as open.
      closed: f.boolean(t.closedNow, { optional: true, default: false }),
      exceptions: f.list(t.otherHours, {
        itemLabel: t.otherHoursItem,
        fields: {
          when: f.daterange(t.dates),
          reason: f.text(t.reason, { max: 140, hint: t.reasonHint }),
          // Other hours, e.g. 24 December from 11:00 to 14:00. A closure is a task of its own.
          ...timeFields(t),
        },
        max: 20, default: [],
      }),
      holidayNoticeDays: f.number(t.noticeDays, { min: 0, max: 60, step: 1, default: 14, hint: t.noticeDaysHint }),
      // Which holidays count is the site's `country` or `calendar` (code), so the hint says what the choice covers and
      // where a single holiday gets other hours.
      holidays: f.choice(t.holidays, {
        options: [
          { value: 'sunday', label: t.holidaySunday }, { value: 'closed', label: t.holidayClosed }, { value: 'normal', label: t.holidayNormal },
        ],
        optional: true, default: 'sunday', hint: t.holidaysHint,
      }),
    },
    timeline: { public: ['week', 'closed'] },
    tasks: [
      { id: 'closedToday', label: t.closedToday, kind: 'edit', fields: [], set: { closed: true }, when: { from: '@today', until: '@today', name: 'ask' } },
      { id: 'closure', label: t.closure, kind: 'edit', fields: [], set: { closed: true }, when: days },
      { id: 'season', label: t.season, kind: 'edit', fields: ['week'], when: days },
      { id: 'newHours', label: t.newHours, kind: 'edit', fields: ['week'], when: { from: 'ask' } },
      // The lead time sits under the list, so the owner sees when visitors first read about a closure.
      { id: 'holiday', label: t.otherHours, kind: 'edit', fields: ['exceptions', 'holidayNoticeDays'] },
      { id: 'holidaySetting', label: t.holidaySetting, kind: 'edit', fields: ['holidays'] },
    ],
  })
}
