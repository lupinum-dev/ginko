// Search engines show the hours from this JSON. Wrong output makes Google say "open" on a closure day or lists a day twice.
import { describe, expect, it } from 'vitest'
import { restaurantJsonLd, type DayHours, type Exception, type WeekHours } from '../../src/patterns/index.ts'

const full: DayHours = { closed: false, from1: '11:30', to1: '14:00', from2: '17:30', to2: '22:00' }
const week: WeekHours = {
  mo: { closed: true }, tu: full, we: full, th: full, fr: full, sa: full,
  su: { closed: false, from1: '11:30', to1: '15:00' },
}
const exceptions: Exception[] = [
  { _id: 'e2', when: { from: '2026-11-06', to: '2026-11-06' }, reason: 'Feier', from1: '11:00', to1: '14:00' },
]
// A closure is a dated change of `closed` (slice 6).
const outing = { from: '2026-11-04', until: '2026-11-05', name: 'Betriebsausflug', data: { closed: true } }

const base = { name: 'Gasthaus zur Linde', url: 'https://linde.example/', today: '2026-10-20', days: 30, currency: 'EUR' }
const weekly = [
  { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '11:30', closes: '14:00' },
  { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '17:30', closes: '22:00' },
  { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday'], opens: '11:30', closes: '15:00' },
]

describe('restaurantJsonLd', () => {
  it('lists the weekly rule and only the days that differ: a closure range, special times, a holiday set to closed', () => {
    expect(restaurantJsonLd({
      ...base,
      hours: { hours: { data: { week, exceptions, holidays: 'closed' }, upcoming: [outing] }, calendar: 'AT' },
      address: { street: 'Dorfstraße 12', postalCode: '5020', city: 'Salzburg', country: 'AT' },
      telephone: '+43 662 000 000',
    })).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      name: 'Gasthaus zur Linde',
      url: 'https://linde.example/',
      address: { '@type': 'PostalAddress', streetAddress: 'Dorfstraße 12', postalCode: '5020', addressLocality: 'Salzburg', addressCountry: 'AT' },
      telephone: '+43 662 000 000',
      openingHoursSpecification: weekly,
      specialOpeningHoursSpecification: [
        // Allerheiligen (Sunday, 1 Nov): the holiday setting is "closed"
        { '@type': 'OpeningHoursSpecification', validFrom: '2026-11-01', validThrough: '2026-11-01', opens: '00:00', closes: '00:00' },
        { '@type': 'OpeningHoursSpecification', validFrom: '2026-11-04', validThrough: '2026-11-05', opens: '00:00', closes: '00:00' },
        { '@type': 'OpeningHoursSpecification', validFrom: '2026-11-06', validThrough: '2026-11-06', opens: '11:00', closes: '14:00' },
      ],
    })
  })

  it.each([
    ['SG', { street: '1 Raffles Place', postalCode: '018956', city: 'Singapore', country: 'SG' }, { '@type': 'PostalAddress', streetAddress: '1 Raffles Place', postalCode: '018956', addressLocality: 'Singapore', addressCountry: 'SG' }],
  ])('writes the postal code from its own field for %s', (_country, address, expected) => {
    expect(restaurantJsonLd({ ...base, hours: { hours: { data: { week, exceptions: [], holidays: 'normal' } } }, address })).toMatchObject({ address: expected })
  })

  it('has no special entries when nothing differs, and no cuisine, menu, address or phone when there is no data', () => {
    expect(restaurantJsonLd({ ...base, hours: { hours: { data: { week, exceptions: [], holidays: 'normal' } } } })).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      name: 'Gasthaus zur Linde',
      url: 'https://linde.example/',
      openingHoursSpecification: weekly,
    })
  })

  it('takes the week of a running season and adds cuisine and menu with the price given', () => {
    // A season that holds today: today's values carry its week.
    const winter = { ...week, tu: { closed: true } }
    expect(restaurantJsonLd({
      ...base,
      hours: { hours: { data: { week: winter, exceptions: [], holidays: 'normal' }, holding: [{ from: '2026-10-01', until: '2027-03-31', data: { week: winter }, normal: { week } }] } },
      servesCuisine: ['Austrian'],
      menu: { url: 'https://linde.example/speisekarte', sections: [{ name: 'Suppen', items: [{ name: 'Frittatensuppe', description: 'Hausgemacht', price: { amount: 690 } }] }] },
    })).toMatchObject({
      servesCuisine: ['Austrian'],
      hasMenu: {
        '@type': 'Menu',
        url: 'https://linde.example/speisekarte',
        hasMenuSection: [{ '@type': 'MenuSection', name: 'Suppen', hasMenuItem: [{ '@type': 'MenuItem', name: 'Frittatensuppe', description: 'Hausgemacht', offers: { '@type': 'Offer', price: '6.90', priceCurrency: 'EUR' } }] }],
      },
      openingHoursSpecification: [
        { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '11:30', closes: '14:00' },
        { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '17:30', closes: '22:00' },
        weekly[2],
      ],
    })
  })
})
