// The restaurant bricks: the menu and the lunch week, with the owner's quick tasks. The opening hours, notices and events
// of a restaurant are the general patterns with `for: 'restaurant'` (bricks.ts). Each brick is made from a private
// builder of the stored form and turned into the written form by `defOf`.
// Labels and prefilled texts come in German and English. The site keeps the texts of its own locales when its main
// locale is `de` or `en` (exactly: `de-CH` does not count); otherwise it starts without the prefilled texts.
import { defOf } from '../authoring/from-stored.ts'
import { f } from '../core/fields.ts'
import { collection } from '../core/site.ts'
import type { BooleanField, ChoiceOption, ChoicesField, RowsField, Task } from '../core/types.ts'
import { both } from './hours-bricks.ts'
import { allergenNames } from './restaurant-names.ts'

/** Allergen codes on dishes: the EU list of 14, none at all (the field is left out), or your own list. */
export type AllergenSet = 'EU' | 'none' | readonly ChoiceOption[]

/** The 14 EU allergens (LMIV) with the letter codes used in Austria, as options. */
export const allergensEU: readonly ChoiceOption[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'L', 'M', 'N', 'O', 'P', 'R'].map((code) => ({
  value: code,
  label: both(`${code} ${allergenNames.de[code]}`, `${code} ${allergenNames.en[code]}`),
}))

/** The categories of `menu()`, in the order of a menu. A site groups its dishes by these values. */
export const menuCategories = ['starters', 'soups', 'mains', 'desserts', 'drinks'] as const
export type MenuCategory = (typeof menuCategories)[number]
const categoryLabels: Record<MenuCategory, { de: string, en: string }> = {
  starters: both('Vorspeisen', 'Starters'), soups: both('Suppen', 'Soups'), mains: both('Hauptspeisen', 'Mains'),
  desserts: both('Nachspeisen', 'Desserts'), drinks: both('Getränke', 'Drinks'),
}

/** The `allergens` field type: present unless the set is `'none'`. */
type AllergenFields<A extends AllergenSet> = A extends 'none' ? {} : { allergens: ChoicesField<string> }

/** The allergen choices for a set, or `undefined` when the field is left out. */
function allergenChoices(set: AllergenSet | undefined): readonly ChoiceOption[] | undefined {
  if (set === 'none') return undefined
  if (set === undefined || set === 'EU') return allergensEU
  return set
}

const lunchPlaceholder = { de: 'Wird noch bekannt gegeben', en: 'To be announced' } as const

/** True for the dish text a fresh site's lunch week starts with, in any language: such a day has no real dish, so no allergens to show. */
export function isLunchPlaceholder(dish: unknown): boolean {
  const placeholders: string[] = Object.values(lunchPlaceholder)
  return typeof dish === 'string' && placeholders.includes(dish)
}

/** The list of lunch days; `allergens` left out when the set is `'none'`. */
function lunchDays<A extends AllergenSet>(allergens: A | undefined) {
  const choices = allergenChoices(allergens)
  // A day starts with the placeholder dish and no allergens: the columns' defaults fill every workday of the site.
  const columns = {
    dish: f.text(both('Gericht', 'Dish'), { max: 200, default: lunchPlaceholder }),
    price: f.money(both('Preis', 'Price'), { optional: true }),
  }
  // `allergens` exists only when the set is not 'none', which the type cannot see here.
  return (choices
    ? f.rows(both('Tage', 'Days'), { rows: 'workdays', fields: { ...columns, allergens: f.choices(both('Allergene', 'Allergens'), { options: choices, askAgainWhen: 'dish', default: [] }) } })
    : f.rows(both('Tage', 'Days'), { rows: 'workdays', fields: columns })) as RowsField<typeof columns & AllergenFields<A>, 'workdays'>
}

/**
 * The lunch menu, one entry per week (`repeats`): `current` on the page is the running week, `next` the coming one. A
 * week shows from its first day and is over after its last; after the last workday the coming week is the running one.
 * The form of a missing week starts from the week before. 12 past weeks stay; older ones go to the trash by themselves.
 * The mail goes out at 17:00 the day before a week that has no menu. Whether a week a staff member enters waits for a
 * yes, the site's roles say (`withYes: ['lunch']`).
 */
export function lunch<const A extends AllergenSet = 'EU'>(opts: { allergens?: A } = {}) {
  // A site of before that passes it would silently let staff publish a week without a yes; stop instead.
  if (Object.hasOwn(opts, 'needsApproval')) throw new Error("lunch({ needsApproval }) is gone: whether a week waits for a yes comes from the roles. Remove the option and write withYes: ['lunch'] in a role of studio.roles.")
  return defOf(storedLunch(opts), { item: both('Woche', 'a week') })
}

function storedLunch<const A extends AllergenSet>(opts: { allergens?: A }) {
  return collection({
    label: both('Mittagsmenü', 'Lunch menu'),
    listing: { title: 'weekOf' },
    untranslated: 'fallback',
    fields: {
      weekOf: f.date(both('Woche ab', 'Week starting')),
      days: lunchDays(opts.allergens),
      note: f.text(both('Hinweis', 'Note'), { max: 200, optional: true }),
      // Many houses also hand out the week as a PDF; replacing it in the Files library updates every link.
      pdf: f.file(both('Mittagsmenü als PDF', 'Lunch menu as PDF'), { accept: ['pdf'], maxBytes: 5 * 1024 * 1024, optional: true }),
    },
    order: { field: 'weekOf', dir: 'desc' },
    repeats: { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12, remind: { daysBefore: 1, at: '17:00' } },
    tasks: [
      { id: 'thisWeek', label: both('Mittagsmenü dieser Woche', 'This week’s lunch menu'), kind: 'period', period: 'current', fields: ['days', 'note'] },
      { id: 'nextWeek', label: both('Nächste Woche eintragen', 'Enter next week'), kind: 'period', period: 'next', fields: ['days', 'note'] },
    ],
  })
}

/** The dishes of the menu, with allergens (`allergens`: the EU list, `'none'` or your own), a planned price and "sold out today". */
export function menu<const A extends AllergenSet = 'EU'>(opts: { allergens?: A } = {}) {
  return defOf(storedMenu(opts), { item: both('Gericht', 'a dish') })
}

function storedMenu<const A extends AllergenSet>(opts: { allergens?: A }) {
  const choices = allergenChoices(opts.allergens)
  const fields = {
    category: f.choice(both('Kategorie', 'Category'), {
      options: menuCategories.map((value) => ({ value, label: categoryLabels[value] })),
    }),
    name: f.text(both('Name', 'Name'), { max: 120 }),
    description: f.longtext(both('Beschreibung', 'Description'), { max: 500, optional: true }),
    price: f.money(both('Preis', 'Price')),
    ...(choices ? { allergens: f.choices(both('Allergene', 'Allergens'), { options: choices, askAgainWhen: 'name' }) } : {}) as AllergenFields<A>,
    veg: f.choice(both('Vegetarisch', 'Vegetarian'), {
      options: [
        { value: 'none', label: both('nicht vegetarisch', 'not vegetarian') }, { value: 'vegetarian', label: both('vegetarisch', 'vegetarian') }, { value: 'vegan', label: both('vegan', 'vegan') },
      ],
    }),
    // Both switches are optional, so dishes stored before them and Markdown files stay valid: a missing `onMenu` means
    // on the menu, a missing `soldOut` not sold out. The page reads `onMenu !== false` and `soldOut === true`.
    onMenu: f.boolean(both('Auf der Karte', 'On the menu'), {
      optional: true, default: true,
      hint: both('Ausschalten, wenn es das Gericht eine Zeit lang nicht gibt, z. B. nach der Saison. Es bleibt gespeichert, und du kannst es wieder einschalten.', 'Turn this off when the dish is not offered for a while, e.g. after its season. It stays saved, and you can turn it back on.'),
    }),
    // "Gericht heute aus" sets it for today only (a dated change): the next day the dish is back by itself.
    soldOut: f.boolean(both('Aus', 'Sold out'), { optional: true, default: false }),
  }
  // `allergens` exists only when the set is not 'none', which the type cannot see here.
  const dishFields = (choices
    ? ['category', 'name', 'description', 'price', 'allergens', 'veg', 'onMenu']
    : ['category', 'name', 'description', 'price', 'veg', 'onMenu']) as readonly (keyof typeof fields & string)[]
  // A new dish is on the menu and not sold out, so "add" does not ask for `onMenu`. Same cast as `dishFields`.
  const addFields = (choices
    ? ['category', 'name', 'description', 'price', 'allergens', 'veg']
    : ['category', 'name', 'description', 'price', 'veg']) as readonly (keyof typeof fields & string)[]
  // The allergen set keeps `fields` generic, so the type cannot check a fixed value against it (as with `dishFields`).
  // `satisfies` checks each task against its one switch first; the cast only widens it to the generic fields.
  const soldOut = ({
    id: 'soldOut', label: both('Gericht heute aus', 'Dish sold out today'), kind: 'edit', pick: true, fields: [], set: { soldOut: true }, when: { from: '@today', until: '@today' },
  } satisfies Task<{ soldOut: BooleanField }>) as unknown as Task<typeof fields>
  // A dish that is on the menu only in its season: the same days every year, with a name ("Marillenzeit"). The entry
  // keeps "not on the menu"; the website shows the dish on those days.
  const season = ({
    id: 'season', label: both('Saisongericht', 'Seasonal dish'), kind: 'edit', pick: true, fields: [], set: { onMenu: true }, when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' },
  } satisfies Task<{ onMenu: BooleanField }>) as unknown as Task<typeof fields>
  return collection({
    label: both('Speisekarte', 'Menu'),
    listing: { title: 'name', detail: 'price', group: 'category' },
    untranslated: 'fallback', // a dish without an English name is shown in German
    fields,
    // A new price can start on a later day (a dated change, "Preis ändern" asks the day), and a page may announce it;
    // "Gericht heute aus" is a change of `soldOut` for today, which a page built before today must be able to end.
    timeline: { public: ['price', 'soldOut'] },
    max: 150,
    order: 'manual',
    tasks: [
      // The daily job first: it becomes the main quick task. One press, today only: the dish is back tomorrow.
      soldOut,
      { id: 'edit', label: both('Gericht bearbeiten', 'Edit a dish'), kind: 'edit', pick: true, fields: dishFields },
      // The price at once or from a day on ("Gilt ab").
      { id: 'price', label: both('Preis ändern', 'Change a price'), kind: 'edit', pick: true, fields: ['price'], when: { from: 'ask' } },
      season,
      { id: 'add', label: both('Gericht hinzufügen', 'Add a dish'), kind: 'create', fields: addFields },
      { id: 'remove', label: both('Gericht entfernen', 'Remove a dish'), kind: 'remove' },
    ],
  })
}
