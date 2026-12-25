// Events and sessions of the patterns. Wrong behaviour caught: search engines show an event an hour off (no offset, or
// the winter offset in summer), a cancelled session still looks scheduled, a session that ends before it starts is
// saved, and the sessions brick does not pass the platform's schema check.
import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import { collection, coreMessage, defineSite, f, serializeSchema, checkSchema, validate, type Issue } from '../../src/core/index.ts'
import { events, sessions } from '../../src/patterns/functions.ts'
import { eventJsonLd, sessionsInOrder, type EventJsonLdInput } from '../../src/patterns/index.ts'

const event = (over: Partial<EventJsonLdInput> = {}): EventJsonLdInput => ({
  title: 'Open Data Days', url: 'https://odd.example/en/events/odd', when: { from: '2026-12-03', to: '2026-12-04' }, timeZone: 'Europe/Vienna', ...over,
})

describe('eventJsonLd', () => {
  it.each([
    ['a winter date (CET)', { when: { from: '2026-12-03', to: '2026-12-04' }, start: '09:00', end: '17:30' }, '2026-12-03T09:00:00+01:00', '2026-12-04T17:30:00+01:00'],
    ['a summer date (CEST)', { when: { from: '2026-07-02', to: '2026-07-02' }, start: '19:00', end: '22:00' }, '2026-07-02T19:00:00+02:00', '2026-07-02T22:00:00+02:00'],
    ['across the change to winter time', { when: { from: '2026-10-24', to: '2026-10-25' }, start: '10:00', end: '16:00' }, '2026-10-24T10:00:00+02:00', '2026-10-25T16:00:00+01:00'],
    ['dates only', { when: { from: '2026-12-03', to: '2026-12-04' } }, '2026-12-03', '2026-12-04'],
  ])('%s', (_, over, startDate, endDate) => {
    expect(eventJsonLd(event(over))).toMatchObject({ startDate, endDate })
  })

  it('a place, an online address or both set the attendance mode; the site country fills the address', () => {
    const place = { name: 'Volkshalle', address: { street: 'Rathausplatz 1', city: 'Wien' } }
    expect(eventJsonLd(event({ location: place, country: 'AT' }))).toMatchObject({
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Volkshalle', address: { '@type': 'PostalAddress', streetAddress: 'Rathausplatz 1', addressLocality: 'Wien', addressCountry: 'AT' } },
    })
    expect(eventJsonLd(event({ online: 'https://meet.example/odd' }))).toMatchObject({
      eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode', location: { '@type': 'VirtualLocation', url: 'https://meet.example/odd' },
    })
    expect(eventJsonLd(event({ location: { name: 'Volkshalle' }, online: 'https://meet.example/odd' }))).toMatchObject({
      eventAttendanceMode: 'https://schema.org/MixedEventAttendanceMode',
      location: [{ '@type': 'Place', name: 'Volkshalle' }, { '@type': 'VirtualLocation', url: 'https://meet.example/odd' }],
    })
  })

  it('sessions become sub-events with their offset, room, speakers and status', () => {
    const ld = eventJsonLd(event({
      sessions: [
        { title: 'Keynote', date: '2026-12-03', from: '09:30', to: '10:15', room: 'Saal 1', speakers: ['Ada Lind'] },
        { title: 'Workshop', date: '2026-12-03', from: '11:00', to: '12:30', status: 'soldOut' },
        { title: 'Panel', date: '2026-12-04', from: '14:00', to: '15:00', status: 'cancelled' },
      ],
    }))
    expect(ld.subEvent).toEqual([
      {
        '@type': 'Event', name: 'Keynote', startDate: '2026-12-03T09:30:00+01:00', endDate: '2026-12-03T10:15:00+01:00', eventStatus: 'https://schema.org/EventScheduled',
        location: { '@type': 'Place', name: 'Saal 1' }, performer: [{ '@type': 'Person', name: 'Ada Lind' }],
      },
      {
        '@type': 'Event', name: 'Workshop', startDate: '2026-12-03T11:00:00+01:00', endDate: '2026-12-03T12:30:00+01:00', eventStatus: 'https://schema.org/EventScheduled',
        offers: { '@type': 'Offer', availability: 'https://schema.org/SoldOut' },
      },
      { '@type': 'Event', name: 'Panel', startDate: '2026-12-04T14:00:00+01:00', endDate: '2026-12-04T15:00:00+01:00', eventStatus: 'https://schema.org/EventCancelled' },
    ])
  })
})

const site = (withPeople: boolean) => defineSite({
  site: 'odd', name: 'Open Data Days', url: 'https://odd.example', timeZone: 'Europe/Vienna', locales: ['en', 'de'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }, pages: { home: '/' },
  bricks: {
    events: { ...events(), route: { en: '/events/[slug]', de: '/de/veranstaltungen/[slug]' } },
    ...(withPeople ? { people: collection({ untranslated: 'fallback', listing: { title: 'name' }, label: 'People', max: 100, order: 'manual', fields: { name: f.text('Name') } }), sessions: sessions({ people: 'people' }) } : { sessions: sessions() }),
  },
})
const pairs = (issues: Issue[]) => issues.map((i) => [i.path, i.code])

describe('eventJsonLd: the whole output', () => {
  const place = { '@type': 'Place', name: 'Gasthaus zur Linde', address: { '@type': 'PostalAddress', streetAddress: 'Dorfstraße 12', postalCode: '5020', addressLocality: 'Salzburg', addressCountry: 'AT' } }
  it.each<[string, Partial<EventJsonLdInput>, Record<string, unknown>]>([
    ['a full event: plain text description, price and booking', {
      title: 'Weinabend', url: 'https://linde.example/veranstaltungen/weinabend', when: { from: '2026-11-06', to: '2026-11-07' },
      location: { name: 'Gasthaus zur Linde', address: { street: 'Dorfstraße 12', postalCode: '5020', city: 'Salzburg', country: 'AT' } },
      description: { nodes: [['p', {}, 'Ein Abend mit ', ['strong', {}, 'Wein'], '.']] },
      image: 'https://linde.example/img/weinabend.jpg', price: { amount: 2500 }, currency: 'EUR', booking: 'https://linde.example/reservierung',
    }, {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Weinabend',
      startDate: '2026-11-06',
      endDate: '2026-11-07',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: place,
      url: 'https://linde.example/veranstaltungen/weinabend',
      image: 'https://linde.example/img/weinabend.jpg',
      description: 'Ein Abend mit Wein.',
      offers: { '@type': 'Offer', price: '25.00', priceCurrency: 'EUR', url: 'https://linde.example/reservierung' },
    }],
    // Wrong behaviour caught: every price was divided by 100, so a JPY price came out 100 times too small.
    ['a price in a currency without minor units (JPY)', {
      title: 'Sake', url: 'https://linde.example/veranstaltungen/sake', when: { from: '2026-11-06', to: '2026-11-06' },
      location: { name: 'Gasthaus zur Linde' }, price: { amount: 3500, currency: 'JPY' },
    }, {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Sake',
      startDate: '2026-11-06',
      endDate: '2026-11-06',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Gasthaus zur Linde' },
      url: 'https://linde.example/veranstaltungen/sake',
      offers: { '@type': 'Offer', price: '3500', priceCurrency: 'JPY' },
    }],
    // Wrong behaviour caught: a fully booked event still offered its booking link to search engines.
    ['fully booked: the offer says SoldOut and drops the booking link', {
      title: 'Weinabend', url: 'https://linde.example/veranstaltungen/weinabend', when: { from: '2026-11-06', to: '2026-11-06' },
      location: { name: 'Gasthaus zur Linde' }, price: { amount: 2500 }, currency: 'EUR', booking: 'https://linde.example/reservierung', soldOut: true,
    }, {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Weinabend',
      startDate: '2026-11-06',
      endDate: '2026-11-06',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Gasthaus zur Linde' },
      url: 'https://linde.example/veranstaltungen/weinabend',
      offers: { '@type': 'Offer', price: '25.00', priceCurrency: 'EUR', availability: 'https://schema.org/SoldOut' },
    }],
    ['fully booked without a price: an offer with only the availability', {
      title: 'Frühschoppen', url: 'https://linde.example/veranstaltungen/fruehschoppen', when: { from: '2026-11-08', to: '2026-11-08' },
      location: { name: 'Gasthaus zur Linde' }, soldOut: true,
    }, {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Frühschoppen',
      startDate: '2026-11-08',
      endDate: '2026-11-08',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Gasthaus zur Linde' },
      url: 'https://linde.example/veranstaltungen/fruehschoppen',
      offers: { '@type': 'Offer', availability: 'https://schema.org/SoldOut' },
    }],
    ['a minimal event: no image, description, offers or address', {
      title: 'Frühschoppen', url: 'https://linde.example/veranstaltungen/fruehschoppen', when: { from: '2026-11-08', to: '2026-11-08' },
      location: { name: 'Gasthaus zur Linde' },
    }, {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Frühschoppen',
      startDate: '2026-11-08',
      endDate: '2026-11-08',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: 'Gasthaus zur Linde' },
      url: 'https://linde.example/veranstaltungen/fruehschoppen',
    }],
  ])('writes the event for %s', (_name, input, expected) => {
    expect(eventJsonLd(event(input))).toEqual(expected)
  })
})

describe('sessions', () => {
  it.each([['with a people collection', true], ['with speakers as text', false]])('passes the schema check %s', (_, withPeople) => {
    const schema = serializeSchema(site(withPeople))
    expect(checkSchema(schema, statusRules)).toEqual([])
    expect(schema.bricks.sessions!.fields.speakers).toMatchObject(withPeople ? { type: 'ref', to: 'people', multiple: true } : { type: 'text' })
  })

  const session = (from: string, to: string) => ({ event: 'ev1', date: '2026-12-03', from, to, title: { en: 'Keynote' }, status: 'open' })
  it.each([
    ['ends after it starts', '09:30', '10:15', []],
    ['ends when it starts', '09:30', '09:30', [['to', 'TIME_ORDER']]],
    ['ends before it starts', '10:15', '09:30', [['to', 'TIME_ORDER']]],
  ])('a session that %s', async (_, from, to, errors) => {
    const result = await validate(serializeSchema(site(false)), 'sessions', session(from, to), { mode: 'create' })
    expect(pairs(result.errors)).toEqual(errors)
  })

  // The owner reads this on a phone during the event: it names the two fields of the form, and equal times are wrong too.
  it('says the end must be later than the start, with the field labels', async () => {
    const [error] = (await validate(serializeSchema(site(false)), 'sessions', session('09:30', '09:30'), { mode: 'create' })).errors
    expect(coreMessage('en', error!.key, error!.params)).toBe('“Ende” must be later than “Beginn”.')
    expect(error!.message).toBe('„Ende“ muss nach „Beginn“ liegen.')
  })

  it('a time order needs another time field of the brick', () => {
    const schema = serializeSchema(defineSite({
      ...site(false),
      bricks: { slots: collection({ untranslated: 'fallback', listing: { title: 'day' }, label: 'Slots', max: 5, order: 'manual', fields: { day: f.date('Day'), to: f.time('To', { after: 'day' }) } }) },
    }))
    expect(checkSchema(schema, statusRules)).toEqual(['slots.to.after: “day” is not another time field of the brick.'])
  })

  it('sessionsInOrder sorts by date, then start time', () => {
    const rows = [['2026-12-04', '09:00', 'C'], ['2026-12-03', '14:00', 'B'], ['2026-12-03', '09:30', 'A']].map(([date, from, title]) => ({ data: { date: date!, from: from!, title } }))
    expect(sessionsInOrder(rows).map((r) => r.data.title)).toEqual(['A', 'B', 'C'])
  })
})
