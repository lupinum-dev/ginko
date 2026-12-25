// The deprecated package gives what it always gave. Wrong behaviour caught: a restaurant that updates without reading the
// notes gets the general opening hours, notices and events (another stored model, which a release changes on a live
// site), or loses its Austrian holidays.
import { describe, expect, it } from 'vitest'
import { defineSite } from '@lupinum/ginko'
import { serializeSchema } from '@lupinum/ginko/internal'
import * as patterns from '@lupinum/ginko/patterns'
import { eventJsonLd, events, hours, hoursOn, notices, type HoursContext } from '../src/index.ts'

const storedOf = (bricks: object) => serializeSchema(defineSite({
  name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna', locales: ['de', 'en'], currency: 'EUR',
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' }, entries: { events: '/events/[slug]' } as never, bricks: bricks as never,
})).bricks

it('hours, notices and events are the restaurant ones', () => {
  expect(storedOf({ hours: hours(), notices: notices(), events: events() })).toEqual(storedOf({
    hours: patterns.hours({ for: 'restaurant' }), notices: patterns.notices({ for: 'restaurant' }), events: patterns.events({ for: 'restaurant' }),
  }))
  // Also in the types: `ReturnType` of the overloaded pattern must stay the restaurant's.
  // @ts-expect-error a restaurant's event has no end time
  expect(events().fields.end).toBeUndefined()
})

it('an event without a time zone starts at its local time', () => {
  const input = { title: 'Weinabend', url: 'https://linde.example/events/weinabend', when: { from: '2026-11-06', to: '2026-11-06' }, start: '19:00', location: { name: 'Linde' } }
  expect(eventJsonLd(input).startDate).toBe('2026-11-06T19:00')
  expect(eventJsonLd({ ...input, timeZone: 'Europe/Vienna' }).startDate).toBe('2026-11-06T19:00:00+01:00')
})

describe('the rules keep Austria as the default calendar', () => {
  const week = Object.fromEntries((['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'] as const).map((day) => [day, { closed: false, from1: '09:00', to1: '17:00' }]))
  const ctx = (over: Partial<HoursContext>): HoursContext => ({ hours: { data: { week, exceptions: [], holidays: 'closed' } }, ...over })
  // 26 Oct 2026 is the Austrian National Day, 3 Oct German Unity Day.
  it.each([
    // context, date, closed
    [{}, '2026-10-26', true],
    [{ country: '' }, '2026-10-26', true],
    [{ country: 'DE' }, '2026-10-26', false],
    [{ country: 'DE' }, '2026-10-03', true],
    [{ country: 'FR' }, '2026-10-26', false],
    [{ calendar: 'none' }, '2026-10-26', false],
  ] as const)('%o on %s', (over, date, closed) => {
    expect(hoursOn(ctx(over), date).closed).toBe(closed)
  })
})
