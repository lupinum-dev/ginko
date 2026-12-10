// The Studio's words for a period (`repeats`): its days, and the free periods "Neu" offers (rule 2), on the restaurant's
// week (Monday to Friday, `early: 'afterWorkdays'`).
import { describe, expect, test } from 'vitest'
import { serializeSchema, type Repeats } from '@lupinum/ginko/internal'
import restaurant from '../../../sites/restaurant/ginko.config'
import { freePeriods, periodDays, type PeriodRow } from '../app/utils/periods'

const schema = serializeSchema(restaurant)
const repeats = (schema.bricks.lunch as { repeats: Repeats }).repeats
const entry = (weekOf: string, state = 'live'): PeriodRow => ({ state, data: { weekOf } })

describe('freePeriods', () => {
  // Wrong behaviour caught: "Neu" offers a week that already has an entry (a draft counts), so the person types a
  // whole menu and the server refuses it; or it hides a free week; or on the weekend it offers the week that is over.
  test.each([
    ['Wednesday, no entry', '2026-11-25', [], [['current', '2026-11-23'], ['next', '2026-11-30']]],
    ['Wednesday, this week a draft', '2026-11-25', [entry('2026-11-23', 'draft')], [['next', '2026-11-30']]],
    ['Wednesday, next week entered', '2026-11-25', [entry('2026-11-30')], [['current', '2026-11-23']]],
    ['Wednesday, both entered', '2026-11-25', [entry('2026-11-23'), entry('2026-11-30')], []],
    ['Saturday after the workdays: the running week is the coming one', '2026-11-28', [entry('2026-11-23')], [['current', '2026-11-30'], ['next', '2026-12-07']]],
  ])('%s', (_, today, entries, expected) => {
    expect(freePeriods(schema, repeats, entries, today).map((p) => [p.which, p.start])).toEqual(expected)
  })
})

describe('periodDays', () => {
  // Wrong behaviour caught: the days in the language's wrong order ("23 to Nov 29" in English), an ISO day, or a month
  // repeated inside one month. The thin spaces around the dash are the platform's own (Intl formatRange).
  test.each([
    ['de', '2026-11-23', '2026-11-29', '23.–29. Nov.'],
    ['de', '2026-11-30', '2026-12-06', '30. Nov.\u2009–\u20096. Dez.'],
    ['en', '2026-11-23', '2026-11-29', 'Nov 23\u2009–\u200929'],
    ['en', '2026-11-30', '2026-12-06', 'Nov 30\u2009–\u2009Dec 6'],
    // F9: a week that reaches into another year than the site's day names the year.
    ['de', '2026-12-28', '2027-01-03', '28. Dez. 2026\u2009–\u20093. Jan. 2027'],
  ])('%s %s to %s', (locale, start, end, expected) => {
    expect(periodDays({ start, end }, locale, '2026-11-26')).toBe(expected)
  })
})
