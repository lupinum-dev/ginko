// schema.org Restaurant for search engines. The opening hours come from the same rule as the page (`hoursOn`),
// so Google never shows "open" on a day the site says "closed".
import type { HoursContext } from './hours.ts'
import { openingHoursJsonLd } from './hours-jsonld.ts'
import { offerPrice, postalAddress, type Money, type PostalAddressInput } from './offer.ts'

export interface JsonLdMenuSection { name: string; items: Array<{ name: string; description?: string; price: Money }> }
export interface RestaurantJsonLdInput {
  name: string
  url: string
  today: string
  hours: HoursContext
  /** Street, postal code and city as the owner typed them. The postal code is left out of the output when not given. */
  address?: PostalAddressInput
  telephone?: string
  email?: string
  servesCuisine?: string[]
  /** Dishes with the price that applies today. Without sections but with `url`, only the menu link is given. */
  menu?: { url?: string; sections?: JsonLdMenuSection[] }
  /** The site's currency (ISO 4217), used for a price that carries none. There is no default. */
  currency?: string
  /** How many days from `today` get special entries (default 60). */
  days?: number
}

/** schema.org Restaurant. Which public holidays count is `calendar` or `country` of `hours`. */
export function restaurantJsonLd(input: RestaurantJsonLdInput): Record<string, unknown> {
  const currency = input.currency
  const sections = input.menu?.sections?.filter((s) => s.items.length)
  const menu = sections?.length
    ? {
        '@type': 'Menu',
        ...(input.menu?.url ? { url: input.menu.url } : {}),
        hasMenuSection: sections.map((s) => ({
          '@type': 'MenuSection',
          name: s.name,
          hasMenuItem: s.items.map((i) => ({
            '@type': 'MenuItem',
            name: i.name,
            ...(i.description ? { description: i.description } : {}),
            offers: { '@type': 'Offer', ...offerPrice(i.price, currency) },
          })),
        })),
      }
    : input.menu?.url
  return {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: input.name,
    url: input.url,
    ...(input.address ? { address: postalAddress(input.address) } : {}),
    ...(input.telephone ? { telephone: input.telephone } : {}),
    ...(input.email ? { email: input.email } : {}),
    ...(input.servesCuisine?.length ? { servesCuisine: input.servesCuisine } : {}),
    ...(menu ? { hasMenu: menu } : {}),
    ...openingHoursJsonLd(input.hours, input.today, input.days ?? 60),
  }
}
