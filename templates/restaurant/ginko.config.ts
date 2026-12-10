// Restaurant template: a family Gasthaus in Vienna with opening hours, a menu with allergens, a lunch week, events,
// a gallery and a few free pages, in English (main), German and Italian.
// Every brick reads Markdown from content/, so the site runs without an account.
// To let the owner change a brick in Ginko Studio instead, name it in `studio.bricks` (README, "Move to the Studio").
import { defineSite, extend, f, single, siteUrl } from '@lupinum/ginko'
import { events, legal, site } from '@lupinum/ginko/patterns'
import { gallery, hours, lunch, menu, notices } from '@lupinum/ginko-preset-gastro'
import { pages } from './app/bricks/pages.ts'

export default defineSite({
  name: 'Gasthaus zur Linde',
  // `color` fills the share cards: the light `--brand` of app/assets/css/main.css.
  seo: { description: 'A family Gasthaus in Vienna: Viennese cooking, a lunch menu on weekdays, and a shady garden.', color: '#c2410c', noindex: ['menuPrint'] },
  url: siteUrl('https://example.com'),
  timeZone: 'Europe/Vienna',
  // Austrian public holidays count for the opening hours (stored as `holidays: 'AT'`), and JSON-LD names Austria.
  country: 'AT',
  locales: ['en', 'de', 'it'],
  languages: { en: 'en-GB', de: 'de-AT', it: 'it-IT' },
  currency: 'EUR',
  // The site's week: a lunch week starts on this day, and the opening hours list it first.
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  pages: {
    home: '/',
    menu: { en: '/menu', de: '/speisekarte', it: '/menu' },
    // The print version of the menu (app/pages/menu/print.vue): out of the sitemap, and search engines skip it.
    menuPrint: { en: '/menu/print', de: '/speisekarte/drucken', it: '/menu/stampa' },
    lunch: { en: '/lunch', de: '/mittagsmenue', it: '/pranzo' },
    events: { en: '/events', de: '/veranstaltungen', it: '/eventi' },
    gallery: { en: '/gallery', de: '/galerie', it: '/galleria' },
    reservations: { en: '/reservations', de: '/reservierung', it: '/prenotazioni' },
  },
  // The site's id on a Ginko platform, and the bricks the owner edits in Ginko Studio: none yet, every brick is in files.
  // `roles`: what the people the owner invites may do there. The kitchen changes the menu, and its lunch weeks go
  // online after the owner's yes; the service marks a dish as sold out for today.
  studio: {
    id: 'restaurant',
    bricks: [],
    roles: {
      kitchen: { label: { en: 'Kitchen', de: 'Küche', it: 'Cucina' }, alone: ['menu.edit', 'menu.price', 'menu.add', 'menu.remove'], withYes: ['lunch'] },
      service: { label: { en: 'Service', de: 'Service', it: 'Sala' }, alone: ['menu.soldOut'] },
    },
  },
  // The page of one entry, by brick.
  entries: {
    legal: { en: '/legal/[slug]', de: '/rechtliches/[slug]', it: '/legale/[slug]' },
    events: { en: '/events/[slug]', de: '/veranstaltungen/[slug]', it: '/eventi/[slug]' },
    pages: '/[slug]',
  },
  bricks: {
    // The home page: title, lead and photo of the first screen (content/home.md).
    home: single({
      label: { en: 'Home page', de: 'Startseite' },
      fields: {
        title: f.text({ en: 'Title', de: 'Titel' }, { max: 80, default: 'Welcome' }),
        lead: f.longtext({ en: 'Lead', de: 'Einleitung' }, { max: 300, default: 'A short introduction: who you are and what you offer.' }),
        image: f.image({ en: 'Photo', de: 'Foto' }, { optional: true }),
      },
    }),
    // The reservations page: title, lead and the text below the call and email buttons and the opening hours
    // (content/reservations.md).
    reservations: single({
      preview: 'reservations',
      label: { en: 'Reservations', de: 'Reservierung' },
      body: 'body',
      fields: {
        title: f.text({ en: 'Title', de: 'Titel' }, { max: 80, default: 'Reservations' }),
        lead: f.longtext({ en: 'Lead', de: 'Einleitung' }, { max: 300, optional: true }),
        body: f.markdown({ en: 'Text', de: 'Text' }, { profile: 'page', optional: true }),
      },
    }),
    // Legal name, address, phone and email. One entry, used in the footer, the imprint, the reservation links and the
    // Restaurant JSON-LD. The country comes from `country` above.
    site: site(),
    // Privacy policy, terms and imprint: one file per text in content/legal/.
    legal: legal(),
    // Short lines at the top of every page ("Fully booked tonight"), each until a date.
    notices: notices(),
    // The usual week (two periods a day), closures such as the summer holiday, and what happens on public holidays.
    hours: hours(),
    // The menu: one file per dish with category, price, allergens (EU letters A–R) and vegetarian or vegan.
    menu: extend(menu(), { preview: 'menu' }),
    // The lunch menu, one file per week in content/lunch/ (`weekOf` is the week's Monday), Monday to Friday. The page
    // shows the running week. In the Studio the kitchen enters the week and the owner says yes (`roles` above).
    lunch: extend(lunch(), { preview: 'lunch' }),
    // Wine evenings, cooking classes and the like. An event leaves the site after its last day.
    events: events(),
    // Photos of the house, the food and the garden.
    gallery: extend(gallery(), { preview: 'gallery' }),
    // Free pages such as About: content/pages/.
    pages,
  },
})
