// Gasthaus zur Linde: the v1 acceptance target (SPEC 13, DEMOS.md demo 3).
// Hours, notices, lunch, menu, events and gallery come from `@lupinum/ginko/patterns`; the rest is this house's own.
import { defineSite, extend, f, single } from '@lupinum/ginko'
import { events, gallery, hours, lunch, menu, notices } from '@lupinum/ginko/patterns'

/** The pattern's menu with its own tasks; this house adds a task with an end (below). */
const dishes = menu()

export default defineSite({
  name: 'Gasthaus zur Linde',
  url: 'https://ginko-demo-restaurant.vercel.app',
  timeZone: 'Europe/Vienna',
  locales: ['de', 'en'],
  languages: { de: 'de-AT', en: 'en-GB' },
  currency: 'EUR',
  // The site's week: a lunch week starts on this day.
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  // Austrian public holidays for the opening hours (stored as `holidays: 'AT'`).
  country: 'AT',
  // The site's id on the platform. Every brick is edited in Ginko Studio.
  studio: {
    id: 'restaurant',
    bricks: 'all',
    // The kitchen keeps the menu and enters the lunch week, which goes live after the owner's yes; the service marks
    // a dish as sold out for today.
    roles: {
      kitchen: { label: { de: 'Küche', en: 'Kitchen' }, alone: ['menu.edit', 'menu.price', 'menu.add', 'menu.remove'], withYes: ['lunch'] },
      service: { label: { de: 'Service', en: 'Service' }, alone: ['menu.soldOut'] },
    },
  },
  // Paths are written without the language prefix: Ginko adds `/en`.
  pages: {
    home: '/',
    menu: { de: '/speisekarte', en: '/menu' },
    lunch: { de: '/mittagsmenue', en: '/lunch' },
    events: { de: '/veranstaltungen', en: '/events' },
    gallery: { de: '/galerie', en: '/gallery' },
    imprint: { de: '/impressum', en: '/imprint' },
    privacy: { de: '/datenschutz', en: '/privacy' },
  },
  // The page of one event.
  entries: {
    events: { de: '/veranstaltungen/[slug]', en: '/events/[slug]' },
  },
  bricks: {
    // Schnell ändern lists bricks in this order, so each plan sits right after the brick it plans.
    hours: hours({ for: 'restaurant' }),
    notices: notices({ for: 'restaurant' }),
    // One lunch menu per week: the kitchen enters this week or the next; it goes live after the owner's yes (`roles` above).
    lunch: extend(lunch(), { preview: 'lunch' }),
    // The menu's fields named: the new tasks' `fields` and `set` would otherwise take part in guessing them.
    menu: extend<typeof dishes.fields>(dishes, {
      preview: 'menu',
      tasks: [
        ...(dishes.tasks ?? []),
        // A price for some days; the normal price comes back by itself after the last day.
        { id: 'offer', label: { de: 'Aktionspreis', en: 'Special price' }, fields: ['price'], when: { from: 'ask', until: 'ask' } },
      ],
    }),
    events: events({ for: 'restaurant' }),
    gallery: extend(gallery(), { preview: 'gallery' }),
    // A rare job (moving, new number): no quick task, found under this label in Alles bearbeiten.
    contact: single({
      label: 'Adresse und Kontakt',
      fields: {
        street: f.text('Straße und Hausnummer', { group: { de: 'Adresse', en: 'Address' }, max: 80, translate: false, default: 'Dorfstraße 12' }),
        postalCode: f.text({ de: 'PLZ', en: 'Postal code' }, { group: { de: 'Adresse', en: 'Address' }, max: 10, translate: false, optional: true, default: '5020' }),
        city: f.text('Ort', { group: { de: 'Adresse', en: 'Address' }, max: 80, translate: false, default: 'Salzburg' }),
        phone: f.text('Telefon', { group: { de: 'Erreichbarkeit', en: 'How to reach you' }, format: 'tel', default: '+43 662 000 000' }),
        email: f.text('E-Mail', { group: { de: 'Erreichbarkeit', en: 'How to reach you' }, format: 'email', optional: true, default: 'office@gasthaus-linde.example' }),
      },
    }),
    legal: single({
      label: 'Rechtliches',
      // Two long texts: one tab each on wide screens, one below the other on phones.
      layout: 'tabs',
      fields: {
        imprint: f.markdown('Impressum', { group: 'Impressum', profile: 'basic', translate: 'manual', optional: true }),
        privacy: f.markdown('Datenschutz', { group: 'Datenschutz', profile: 'basic', translate: 'manual', optional: true }),
      },
    }),
    seo: single({
      label: 'Suchmaschinen',
      fields: {
        title: f.text('Titel', { max: 70, default: { de: 'Gasthaus zur Linde, Salzburg' } }),
        description: f.text('Beschreibung', { max: 160, default: { de: 'Wirtshausküche in Salzburg: Mittagsmenü, Speisekarte und Veranstaltungen.' } }),
        image: f.image('Vorschaubild', { optional: true }),
      },
    }),
  },
})
