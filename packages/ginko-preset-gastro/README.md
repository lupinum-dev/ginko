# @lupinum/ginko-preset-gastro

Restaurant bricks for [Ginko](https://github.com/lupinum-dev/ginko) sites, with the owner's quick tasks
built in: "Closed today", "Fully booked today", "Dish sold out today", the lunch menu of the week, a price change.

- **Bricks:** `hours()`, `notices()`, `lunch()`, `menu()`, `events()`, `gallery()`. Each one is a pattern: a brick of the
  site file's form, which `extend` of `@lupinum/ginko` changes (`extend(menu(), { preview: 'menu' })`).
- **Allergens:** the 14 EU allergens with the Austrian letter codes (`allergensEU`), and visitor names in
  German and English (`allergenNames`).
- **Opening hours:** a closure ("Heute geschlossen", "Urlaub oder Ruhetag eintragen") and a season ("Saisonzeiten
  eintragen") are dated changes of the `hours` brick. `todayState({ hours }, today)` says open (with the times),
  closed (with the owner's reason), closed for a public holiday, or rest day. `upcomingClosures` lists the closures
  guests should know about soon, `upcomingWeeks` the seasons and new hours ahead. Public holiday names come in German
  and English (`holiday.de`, `holiday.en`).

## Install

```bash
npm install @lupinum/ginko @lupinum/ginko-preset-gastro
```

`@lupinum/ginko` is a peer dependency: the bricks are built by your site's copy of it.

## Options

| Option | Default | What it does |
|---|---|---|
| `allergens` (`menu`, `lunch`) | `'EU'` | `'EU'`, `'none'` (no allergen field), or your own `[{ value, label }]`. |
| `needsApproval` (`lunch`) | `false` | A week a staff member enters waits for the owner's yes. |

`hours()`, `notices()`, `events()` and `gallery()` take no options.

The site file says where each brick lives: a brick named in `studio.bricks` is edited in Ginko Studio (without a
running platform the dev server answers 503 for it); every other brick reads Markdown from `content/`. The page of an
event is a line in `entries`.

```ts
// ginko.config.ts
import { defineSite, extend } from '@lupinum/ginko'
import { events, gallery, hours, lunch, menu, notices } from '@lupinum/ginko-preset-gastro'

export default defineSite({
  studio: { id: 'gasthaus', bricks: 'all' },
  name: 'Gasthaus zur Linde',
  url: 'https://example.com',
  timeZone: 'Europe/Vienna',
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  locales: ['de', 'en'],
  currency: 'EUR',
  pages: { home: '/' },
  entries: { events: { de: '/veranstaltungen/[slug]', en: '/events/[slug]' } },
  bricks: {
    hours: hours(),
    notices: notices(),
    lunch: lunch(),
    menu: extend(menu(), { preview: 'menu' }),
    events: events(),
    gallery: gallery(),
  },
})
```

Schnell ändern lists bricks in config order.

**The quick tasks.** Each brick brings the owner's jobs as tasks; a site grants them by id (`hours.closedToday`):

| Brick | Task id | Label (de / en) | What it does |
|---|---|---|---|
| `hours` | `closedToday` | Heute geschlossen / Closed today | One press, today only, with an optional reason the website shows. |
| `hours` | `closure` | Urlaub oder Ruhetag eintragen / Enter closed days | Closed from one day to another, once or every year, with a name. |
| `hours` | `season` | Saisonzeiten eintragen / Enter seasonal hours | Another week for some days, once or every year, with a name. |
| `hours` | `newHours` | Neue Öffnungszeiten ab … / New opening hours from … | A new week from a day on. |
| `hours` | `holiday` | Andere Zeiten an einzelnen Tagen / Other hours on single days | The list of single days with other hours, and how many days ahead closures are announced. |
| `hours` | `holidaySetting` | Öffnungszeiten an Feiertagen / Opening hours on public holidays | Like Sunday, closed, or the weekday's usual hours. |
| `notices` | `soldOut` | Heute ausgebucht / Fully booked today | A notice that ends today. |
| `menu` | `soldOut` | Gericht heute aus / Dish sold out today | Pick a dish, one press: sold out today, back tomorrow. |
| `menu` | `price` | Preis ändern / Change a price | The price at once or from a day on. |
| `menu` | `season` | Saisongericht / Seasonal dish | A dish on the menu the same days every year, with a name. |
| `lunch` | `thisWeek`, `nextWeek` | Mittagsmenü dieser Woche, Nächste Woche eintragen | The lunch week. |
| `events` | `soldOut` | Veranstaltung ausgebucht / Event fully booked | The booking link turns into "fully booked". |

A today-only task is not offered while its values hold today already: the Studio shows the change with "Aufheben"
instead.

**The lunch menu** is one entry per week (`repeats` on the collection). The page reads `useGinko('lunch').value.current`,
the entry of the running week (after the last workday of the site's `week`, the coming week), and `.next`, the week
after it; both are undefined when that week has no menu online. In the Studio the cook or the owner enters "Mittagsmenü
dieser Woche" or "Nächste Woche eintragen"; the form of a missing week starts from the week before. 12 past weeks stay,
older ones go to the trash by themselves, and a reminder mail goes out at 17:00 the day before a week without a menu.

## Exports

These are all the public names. Everything else in the package is internal and can change in any release.

**Brick factories.** `hours`, `notices`, `lunch`, `menu`, `events`, `gallery`: see [Options](#options).
Their stored field names (`week`, `closed`, `exceptions`, `holidayNoticeDays`, `holidays`, `from1` to `to2`, `weekOf`,
`days`, `note`, `onMenu`, `soldOut`, `price` and so on) are the data of your site. They do not change.

A new price can start on a later day: "Change a price" asks "Starts on" (a dated change, `when: { from: 'ask' }`), and
`menu()` has `timeline: { public: ['price', 'soldOut'] }`, so a page reads the price of the day and `item.upcoming`
(the prices still to come, each with its `from`) to announce it.

Availability: a dish has `onMenu` ("On the menu", off after its season; the dish stays saved) and `soldOut` (sold
out; "Dish sold out today" sets it for today only, as a dated change). A page reads a dish's values of the day with
`valuesOn(item, today).data` (also right for a page built before today): `onMenu !== false` and `soldOut === true`. An event has `soldOut` ("Fully booked", quick task "Event
fully booked"): show it instead of the booking link. All three are optional, so older entries and Markdown files stay
valid: a missing field means on the menu, not sold out, and bookable.

Opening hours: `closed` is a switch ("Closed"); "Heute geschlossen" and "Urlaub oder Ruhetag eintragen" set it for some
days as a dated change, whose name is the reason. A season is a dated change of `week` with an end. `hours()` has
`timeline: { public: ['week', 'closed'] }`, so the bundle's `hours` single carries `upcoming` (changes still to come)
and `holding` (changes that hold today, with the normal values). Give the rules the whole single, not only its data:
`{ hours: { data, upcoming, holding } }`.

A day has at most two opening periods (`from1`–`to1` and `from2`–`to2`, the first and second opening time of a day). This is a limit of
the stored data, the same in the week, in a season and in other hours on single days.

| Name | What it is |
|---|---|
| `allergensEU` | The 14 EU allergens as `{ value, label }` options (letter codes). |
| `allergenNames` | `{ de, en }`: the allergen name per code, for visitors. |
| `menuCategories` | The categories of `menu()` in menu order: `starters`, `soups`, `mains`, `desserts`, `drinks`. Group the dishes by these, so a site and the brick never disagree. |
| `weekdayNames` | `{ de, en }`: the weekday name per `mo`, `tu`, `we`, `th`, `fr`, `sa`, `su`. |
| `isLunchPlaceholder(dish)` | True for the dish text a new lunch week starts with ("Wird noch bekannt gegeben"), in any language: such a day has no real dish, so show no allergens. |
| `hoursOn({ hours, calendar? }, date)` | What applies on a date (`YYYY-MM-DD`): `{ closed, times, reason?, source, field?, holiday? }`. Order: a closure (its name is the reason), other hours on single days, a public holiday, the week of that day (a season's while one runs). The one rule every display builds on. |
| `todayState(ctx, today)` | `{ kind: 'open', times }`, `{ kind: 'closed', reason }`, `{ kind: 'holiday', holiday }` or `{ kind: 'restDay' }`. |
| `noticesOn(notices, ctx, today)` | The notices to show today: on a day the owner closed, a notice that ends today ("Fully booked today") is left out, because the closure wins. |
| `upcomingClosures(ctx, today, days)` | The owner's closures that start after today (from `hours.upcoming`, a yearly one with its next days; its name is `reason`) and the public holidays that close the house, in the next `days` days. A closure that holds today is today's state, not in this list. |
| `upcomingHolidayClosures(ctx, today, days)` | Only the closing public holidays. |
| `upcomingWeeks(hours, today, days)` | The seasons and new hours that start in the next `days` days, each with `starts`, `ends` (a season's last day; none for new hours), `name`, `yearly` and its `week`. |
| `weekdayOf(date)` | The weekday key (`'mo'` to `'su'`) of a date. |
| `timesOf(day, and)` | One day's opening times as text: `11:30–14:00 and 17:30–22:00` (empty when closed). |
| `spansOf(times)`, `spansText(spans, and)` | The time spans of a day, and the spans joined as text. |
| `restaurantJsonLd(input)` | schema.org `Restaurant` data. Prices are in minor units (cents), so `1250` is `12.50`. |
| `eventJsonLd(input)` | schema.org `Event` data for one event. Same price rule. With `soldOut: true` the offer says `SoldOut` and has no booking link. |

Types: `HoursItem` (the `hours` single as a page gets it), `HoursData`, `HoursContext`, `WeekHours`, `DayHours`, `DayRule`
(what `hoursOn` returns), `HoursSource`, `Span`, `Exception`, `Closure`, `HolidayClosure`, `UpcomingWeek`, `TodayState`,
`Weekday`, `Holiday`, `HolidayCalendar`, `HolidaysOption` (what `calendar` takes), `MenuCategory`,
`RestaurantJsonLdInput`, `EventJsonLdInput`, `JsonLdMenuSection`.

## Outside Austria

Defaults are Austrian (German and English labels, Austrian holidays, the 14 EU allergens). Change them per site:

- Labels and prefilled texts (such as the lunch placeholder) come in German and English. The site keeps the texts of its own locales when its main locale is `de` or `en`; otherwise it starts without the prefilled texts. With another main locale a new lunch week starts with empty dishes. A code with a region such as `de-CH` does not count as `de`.
- `calendar` in the context of the hours rules: `'AT'` (default), `'DE'` (nationwide days only, no regional ones), `'SG'`, `'none'` (no public holidays), or your own `(year) => Holiday[]`. This is code, not an owner setting, and not part of `hours()`. Pass it to every call that reads holidays: `hoursOn({ hours, today, calendar }, date)`, `todayState({ hours, calendar }, today)`, `upcomingClosures` and `upcomingHolidayClosures`. Instead of `calendar` you can pass `country` (`useRuntimeConfig().public.ginko.country`, from `country` in `ginko.config.ts`): its calendar counts, and a country without one counts none. A call with neither counts Austrian holidays. Keep the value in one constant of your site so all calls agree. Set `country` (or `calendar`) in `ginko.config.ts` too: the schema then stores the calendar (`holidays`), so the Studio and the reminder mail use the same holidays as the site. These bricks and rules now live in `@lupinum/ginko/patterns` (without the Austrian default and the restaurant wording); the names here stay. The stored field `holidays` (the owner's choice for those days: like Sunday, closed, normal) is a different thing and keeps its name.
- Singapore's lunar, Islamic and Hindu holidays are a table for 2026 and 2027 (source: [MOM](https://www.mom.gov.sg/employment-practices/public-holidays)). Add a row each year; other years only know the fixed dates.
- `allergens` on `menu()` and `lunch()`: `'EU'` (default), `'none'` (no field), or your own `[{ value, label }]`.
- `restaurantJsonLd` has no default currency or country: pass `currency` and `address.country`.
- `eventJsonLd` writes an Event per event: dates from `when`, plus the optional `start` time (`HH:MM`, site time zone) in `startDate` with that day's offset from `timeZone` (required: the site's IANA time zone, e.g. `2026-12-03T19:00:00+01:00`), and `offers` only with a price. It needs `currency` for prices that carry none.

```ts
import type { HolidaysOption } from '@lupinum/ginko-preset-gastro'

// One constant for the holiday calendar, passed to every hours rule.
export const calendar = 'SG' satisfies HolidaysOption

export default defineSite({
  studio: { id: 'kopi-corner', bricks: 'all' },
  name: 'Kopi Corner',
  url: 'https://example.com',
  timeZone: 'Asia/Singapore',
  week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
  locales: ['en'],
  currency: 'SGD',
  pages: { home: '/' },
  bricks: {
    hours: hours(),
    notices: notices(),
    lunch: lunch({ allergens: 'none' }),
    menu: menu({ allergens: 'none' }),
  },
})

// In a component, with the hours single of the bundle (`useGinko('hours').value`: data, upcoming, holding):
todayState({ hours, calendar }, today)
```

Components stay in your site, because their look belongs to the site's design. The demo restaurant in
[`sites/restaurant`](https://github.com/lupinum-dev/ginko/tree/main/sites/restaurant) shows a complete set. It runs
inside the Ginko repository against a fake platform, and its page files have German names.

To start a new site with this preset, run `npm create ginko@latest my-restaurant -- --preset gastro`.

## License

MIT © Lupinum OG
