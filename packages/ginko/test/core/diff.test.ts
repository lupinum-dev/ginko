import { describe, expect, it } from 'vitest'
import { statusRules } from '@lupinum/ginko/patterns'
import restaurant from '../../../../sites/restaurant/ginko.config.ts'
import {
  checkSchema, checkSite, coreMessage, diffSchema, migrationDescriptors, migrationFingerprint, ordered, RETIRED_GONE, serializeSchema,
  type MigrationDescriptor, type ChoiceOption, type Schema,
} from '../../src/core/index.ts'

// The production baseline is the restaurant config as the platform stores it (SPEC 13).
const base = (): Schema => structuredClone(serializeSchema(restaurant))

// Mutable JSON node at a dotted path, e.g. node(s, 'bricks.seo.fields.title').
function node(s: Schema, path: string): Record<string, unknown> {
  let cur: unknown = s
  for (const key of path.split('.')) cur = (cur as Record<string, unknown>)[key]
  return cur as Record<string, unknown>
}
const fieldsOf = (s: Schema, brick: string) => node(s, `bricks.${brick}.fields`)
const field = (s: Schema, path: string) => {
  const [brick, name] = path.split('.')
  return node(s, `bricks.${brick}.fields.${name}`)
}
// A field retired in a model stored before migration files.
const retire = (s: Schema, path: string, rule: NonNullable<Schema['retired']>[string]) => {
  field(s, path).retired = true
  s.retired = { ...s.retired, [path]: rule }
}

/** One migration file as stored: `migration('2026-11-01-x', { remove: ['menu.soldOut'] })`. */
const migration = (id: string, m: { rename?: Record<string, string>; remove?: string[]; fill?: Record<string, (entry: Record<string, unknown>) => unknown> }): MigrationDescriptor =>
  migrationDescriptors({ [id]: m as never })[0]!

// A production schema that already ran a migration and the field it filled.
const withTagMigration = (s: Schema) => {
  fieldsOf(s, 'menu').tag = { type: 'text', label: 'Kennzeichnung', max: 40 }
  s.migrations.push(migration('2026-11-01-menu-tag', { fill: { 'menu.tag': (e) => e.name } }))
}
// The release's site file without `events.booking`, which a migration renames to `reservation` (same definition).
const renameBooking = (s: Schema, to: Record<string, unknown> = { ...field(s, 'events.booking') }) => {
  delete fieldsOf(s, 'events').booking
  fieldsOf(s, 'events').reservation = to
  s.migrations.push(migration('2026-12-01-booking', { rename: { 'events.booking': 'reservation' } }))
}

// The release's site file with `events.title` renamed to `name` (same definition; the listing follows).
const renameTitle = (s: Schema) => {
  fieldsOf(s, 'events').name = field(s, 'events.title')
  delete fieldsOf(s, 'events').title
  const events = s.bricks.events!
  if (events.kind === 'collection' && events.listing) events.listing = { ...events.listing, title: 'name' }
  s.migrations.push(migration('2026-12-01-name', { rename: { 'events.title': 'name' } }))
}
// Two optional time fields of `events`, the second after the first.
const withDoors = (s: Schema) => {
  fieldsOf(s, 'events').doors = { type: 'time', label: 'Einlass', optional: true }
  fieldsOf(s, 'events').ends = { type: 'time', label: 'Ende', optional: true, after: 'doors' }
}

interface Row {
  name: string
  /** Edits the production schema before the change (default: none). */
  prod?: (s: Schema) => void
  /** Edits the next schema, derived from production. */
  mutate: (s: Schema) => void
}
interface RejectedRow extends Row { kind: string }

// SPEC 2.4, "Erlaubt": every row must produce no rejection.
const allowed: Row[] = [
  { name: 'an unchanged schema', mutate: () => {} },
  // A column goes like a field: the site file drops it and a migration file names it (`brick.field.column`).
  { name: 'a column of a list removed with a migration', mutate: (s) => { delete node(s, 'bricks.hours.fields.exceptions.of').to2; s.migrations.push(migration('2026-12-01-x', { remove: ['hours.exceptions.to2'] })) } },
  // A slug's `from` and a time's `after` follow a rename of the field they name (title is the field renamed most).
  { name: 'a rename of the field a slug is made from', mutate: (s) => { renameTitle(s); field(s, 'events.slug').from = 'name' } },
  {
    name: 'a rename of the time field another one comes after',
    prod: withDoors,
    mutate: (s) => { fieldsOf(s, 'events').opens = field(s, 'events.doors'); delete fieldsOf(s, 'events').doors; field(s, 'events.ends').after = 'opens'; s.migrations.push(migration('2026-12-01-opens', { rename: { 'events.doors': 'opens' } })) },
  },
  { name: 'a required column of a rows field removed with a migration', mutate: (s) => { delete node(s, 'bricks.lunch.fields.days.of').allergens; s.migrations.push(migration('2026-12-01-x', { remove: ['lunch.days.allergens'] })) } },
  {
    name: 'a new single brick with only optional fields',
    mutate: (s) => { s.bricks.extra = { kind: 'single', label: 'Extra', fields: { note: { type: 'text', label: 'Notiz', max: 50, optional: true } } } },
  },
  {
    name: 'a new single brick with a required field that has a default',
    mutate: (s) => { s.bricks.extra = { kind: 'single', label: 'Extra', fields: { count: { type: 'number', label: 'Anzahl', min: 0, max: 10, step: 1, default: 1 } } } },
  },
  {
    name: 'a new optional field on a collection',
    mutate: (s) => { fieldsOf(s, 'menu').note = { type: 'text', label: 'Notiz', max: 100, optional: true } },
  },
  {
    name: 'a new required field with a default',
    mutate: (s) => { fieldsOf(s, 'menu').badge = { type: 'text', label: 'Plakette', max: 40, default: { de: 'neu' } } },
  },
  {
    name: 'a new required field filled by a new migration',
    mutate: (s) => {
      fieldsOf(s, 'menu').tag = { type: 'text', label: 'Kennzeichnung', max: 40 }
      s.migrations.push(migration('2026-11-01-menu-tag', { fill: { 'menu.tag': (e) => e.name } }))
    },
  },
  {
    name: 'a migration file that a release applied is deleted',
    prod: withTagMigration,
    mutate: (s) => { s.migrations = [] },
  },
  { name: 'a root field renamed by a new migration', mutate: (s) => renameBooking(s) },
  { name: 'a renamed field whose new definition only grows (max raised)', mutate: (s) => renameBooking(s, { ...field(s, 'events.booking'), max: 500 }) },
  { name: 'a field removed by a new migration', mutate: (s) => { delete fieldsOf(s, 'menu').soldOut; s.migrations.push(migration('2026-12-01-sold-out', { remove: ['menu.soldOut'] })) } },
  { name: 'a brick removed by a new migration', mutate: (s) => { delete s.bricks.legal; s.migrations.push(migration('2026-12-01-legal', { remove: ['legal'] })) } },
  {
    name: 'a field retired in a stored model, removed by a new migration',
    prod: (s) => { retire(s, 'seo.description', { value: { de: 'Alt' } }) },
    mutate: (s) => { delete fieldsOf(s, 'seo').description; delete s.retired; s.migrations.push(migration('2026-12-01-seo', { remove: ['seo.description'] })) },
  },
  // A migration of a brick in files reaches no platform brick: ginko migrate changes the files.
  { name: 'a migration of a brick that neither model has (it lives in files)', mutate: (s) => { s.migrations.push(migration('2026-12-01-posts', { rename: { 'posts.headline': 'title' }, remove: ['posts.note', 'authors'] })) } },
  {
    name: 'a new choice option',
    mutate: (s) => { (field(s, 'menu.category').options as ChoiceOption[]).push({ value: 'sides', label: 'Beilagen' }) },
  },
  {
    name: 'a choice option label renamed',
    mutate: (s) => { (field(s, 'menu.category').options as ChoiceOption[]).find((o) => o.value === 'starters')!.label = 'Vorspeise' },
  },
  // The option stores no data, so adding it to a choices field that production already has is free.
  { name: 'askAgainWhen added to a choices field', prod: (s) => { delete field(s, 'menu.allergens').askAgainWhen }, mutate: (s) => { field(s, 'menu.allergens').askAgainWhen = 'name' } },
  { name: 'askAgainWhen removed from a choices field', mutate: (s) => { delete field(s, 'menu.allergens').askAgainWhen } },
  { name: 'a list min lowered', prod: (s) => { field(s, 'hours.exceptions').min = 2 }, mutate: (s) => { field(s, 'hours.exceptions').min = 1 } },
  { name: 'a number min lowered', mutate: (s) => { field(s, 'hours.holidayNoticeDays').min = -5 } },
  { name: 'a field max raised', mutate: (s) => { field(s, 'seo.title').max = 90 } },
  { name: 'a list max raised', mutate: (s) => { field(s, 'hours.exceptions').max = 25 } },
  { name: 'unique removed from a list', prod: (s) => { field(s, 'hours.exceptions').unique = 'reason' }, mutate: (s) => { delete field(s, 'hours.exceptions').unique } },
  { name: 'a collection max raised', mutate: (s) => { node(s, 'bricks.menu').max = 200 } },
  // An added row is like a new required field: allowed when the columns' defaults fill it.
  { name: 'a row added to a rows field, filled from the column defaults', prod: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }] }, mutate: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }, { key: 'tu', label: 'Dienstag' }] } },
  { name: 'a workday added to the site week: the lunch week gains a row filled from the column defaults', mutate: (s) => { s.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr', 'sa'] } } },
  // A removed row is named in a migration file, like a removed field; the release then drops it.
  { name: 'a workday removed from the site week, named by a migration', mutate: (s) => { s.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th'] }; s.migrations.push(migration('2026-12-01-friday', { remove: ['lunch.days.fr'] })) } },
  { name: 'a row removed from an own row list, named by a migration', prod: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }, { key: 'tu', label: 'Dienstag' }] }, mutate: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }]; s.migrations.push(migration('2026-12-01-tuesday', { remove: ['lunch.days.tu'] })) } },
  // The row came back, so its retired line may go: the row is an added row again, filled from the column defaults.
  { name: 'a row retired in a stored model comes back, its retired line gone', prod: (s) => { s.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th'] }; s.retired = { 'lunch.days.fr': { drop: true } } }, mutate: (s) => { s.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }; delete s.retired } },
  { name: 'a new locale appended at the end', mutate: (s) => { s.locales = ['de', 'en', 'fr'] } },
  {
    name: 'a route added to a collection that had none',
    mutate: (s) => { node(s, 'bricks.notices').route = { de: '/hinweise/[slug]', en: '/en/hinweise/[slug]' } },
  },
  {
    name: 'showUntil and order changed',
    mutate: (s) => {
      node(s, 'bricks.events').showUntil = { field: 'when', plusDays: 1 }
      node(s, 'bricks.events').order = { field: 'when', dir: 'desc' }
    },
  },
  // 0.12 and older stored `drafts` (true or false); the next release leaves it out (SPEC 15, every collection has drafts).
  {
    name: 'drafts, stored by an older release, left out',
    prod: (s) => { node(s, 'bricks.menu').drafts = false; node(s, 'bricks.events').drafts = true },
    mutate: (s) => { delete node(s, 'bricks.menu').drafts; delete node(s, 'bricks.events').drafts },
  },
  {
    name: 'labels, hints, describe and itemLabel changed',
    mutate: (s) => {
      node(s, 'bricks.menu').label = 'Gerichte'
      node(s, 'bricks.menu').describe = 'Alle Gerichte der Karte'
      field(s, 'seo.title').label = 'Seitentitel'
      field(s, 'hours.holidayNoticeDays').hint = 'Erscheint auf der Startseite'
      node(s, 'bricks.hours.fields.week').itemLabel = 'Wochentag'
    },
  },
  {
    name: 'field group and brick layout added, changed or removed',
    mutate: (s) => {
      field(s, 'seo.title').group = 'SEO'
      node(s, 'bricks.menu').layout = 'tabs'
    },
  },
  { name: 'a status line added', mutate: (s) => { node(s, 'bricks.events').status = { next: 'when' } } },
  { name: 'a status line removed', prod: (s) => { node(s, 'bricks.events').status = { next: 'when' } }, mutate: (s) => { delete node(s, 'bricks.events').status } },
  // Slice 2: a stored model of before may mark a task with needsApproval; the next release drops it.
  { name: 'a stored needsApproval dropped from a task', prod: (s) => { Object.assign((node(s, 'bricks.hours').tasks as object[])[0]!, { needsApproval: true }) }, mutate: (s) => { delete ((node(s, 'bricks.hours').tasks as object[])[0] as { needsApproval?: boolean }).needsApproval } },
  // D145: a stored model of before may hold `agents`; the next release drops it.
  { name: 'a stored agents setting dropped', prod: (s) => { (s as { agents?: unknown }).agents = { review: true } }, mutate: (s) => { delete (s as { agents?: unknown }).agents } },
  { name: 'tasks changed', mutate: (s) => { node(s, 'bricks.hours').tasks = [] } },
  { name: 'static pages changed', mutate: (s) => { s.pages.neu = { de: '/neu' } } },
  {
    name: 'site name and url changed',
    mutate: (s) => { s.name = 'Neuer Name'; s.url = 'https://example.org' },
  },
]

// SPEC 2.4, "Abgelehnt": every row must produce exactly the expected rejection kind.
const rejected: RejectedRow[] = [
  {
    name: 'a new single brick with a required field without default',
    mutate: (s) => { s.bricks.extra = { kind: 'single', label: 'Extra', fields: { note: { type: 'text', label: 'Notiz', max: 50 } } } },
    kind: 'singleWithoutDefault',
  },
  {
    name: 'a new required field in a collection without default or migration',
    mutate: (s) => { fieldsOf(s, 'menu').tag = { type: 'text', label: 'Kennzeichnung', max: 40 } },
    kind: 'requiredWithoutDefault',
  },
  { name: 'a field removed that no migration names', mutate: (s) => { delete fieldsOf(s, 'menu').name }, kind: 'fieldRemoved' },
  // Wrong behaviour caught: a release drops `planned` from a stored model the platform has not converted yet (D130), so
  // the planned prices in its entries are never converted. The platform's migration removes it, never a release.
  {
    name: 'a stored planned removed by a release',
    prod: (s) => { (s.bricks.menu as { planned?: unknown }).planned = { field: 'price', next: 'nextPrice', from: 'priceFrom' } },
    mutate: (s) => { delete (s.bricks.menu as { planned?: unknown }).planned },
    kind: 'unknownChange',
  },
  { name: 'a brick removed that no migration names', mutate: (s) => { delete s.bricks.legal }, kind: 'brickRemoved' },
  { name: 'a field type changed', mutate: (s) => { field(s, 'seo.title').type = 'longtext' }, kind: 'typeChanged' },
  { name: 'an optional field made required', mutate: (s) => { delete field(s, 'seo.image').optional }, kind: 'madeRequired' },
  {
    name: 'a choice option removed',
    mutate: (s) => { field(s, 'menu.category').options = (field(s, 'menu.category').options as ChoiceOption[]).filter((o) => o.value !== 'drinks') },
    kind: 'optionRemoved',
  },
  { name: 'a field max lowered', mutate: (s) => { field(s, 'seo.title').max = 60 }, kind: 'maxLowered' },
  { name: 'a list min raised', mutate: (s) => { field(s, 'hours.exceptions').min = 1 }, kind: 'minRaised' },
  { name: 'a number min raised', mutate: (s) => { field(s, 'hours.holidayNoticeDays').min = 1 }, kind: 'minRaised' },
  { name: 'a number step changed', mutate: (s) => { field(s, 'hours.holidayNoticeDays').step = 0.5 }, kind: 'stepChanged' },
  { name: 'translatability changed', mutate: (s) => { field(s, 'seo.title').translate = false }, kind: 'translationChanged' },
  { name: 'money currency changed', mutate: (s) => { field(s, 'menu.price').currency = 'CHF' }, kind: 'currencyChanged' },
  { name: 'a locale removed', mutate: (s) => { s.locales = ['de'] }, kind: 'localeRemoved' },
  {
    name: 'a route removed',
    mutate: (s) => { delete node(s, 'bricks.events').route },
    kind: 'routeRemoved',
  },
  {
    name: 'a field retired in a stored model, kept live in the site file',
    prod: (s) => { retire(s, 'seo.description', { value: { de: 'Alt' } }) },
    mutate: (s) => { delete field(s, 'seo.description').retired; delete s.retired },
    kind: 'unretired',
  },
  { name: 'a rename of a field production does not have', mutate: (s) => { fieldsOf(s, 'events').reservation = { ...field(s, 'events.booking') }; s.migrations.push(migration('2026-12-01-x', { rename: { 'events.bookings': 'reservation' } })) }, kind: 'renameUnknown' },
  { name: 'a rename whose old field stays in the site file', mutate: (s) => { fieldsOf(s, 'events').reservation = { ...field(s, 'events.booking') }; s.migrations.push(migration('2026-12-01-x', { rename: { 'events.booking': 'reservation' } })) }, kind: 'renameSourceKept' },
  { name: 'a rename into a key the site file does not define', mutate: (s) => { delete fieldsOf(s, 'events').booking; s.migrations.push(migration('2026-12-01-x', { rename: { 'events.booking': 'reservation' } })) }, kind: 'renameTargetMissing' },
  { name: 'a rename into an existing name', mutate: (s) => { delete fieldsOf(s, 'events').booking; s.migrations.push(migration('2026-12-01-x', { rename: { 'events.booking': 'title' } })) }, kind: 'renameIntoExisting' },
  { name: 'a rename of the slug field', mutate: (s) => { fieldsOf(s, 'events').path = field(s, 'events.slug'); delete fieldsOf(s, 'events').slug; s.migrations.push(migration('2026-12-01-x', { rename: { 'events.slug': 'path' } })) }, kind: 'renameSlug' },
  { name: 'a rename with a type change', mutate: (s) => renameBooking(s, { type: 'boolean', label: 'Reservierung', optional: true }), kind: 'typeChanged' },
  { name: 'a rename whose new definition lowers max', mutate: (s) => renameBooking(s, { ...field(s, 'events.booking'), max: 10 }), kind: 'maxLowered' },
  { name: 'a removal of a field the site file still has', mutate: (s) => { s.migrations.push(migration('2026-12-01-x', { remove: ['menu.soldOut'] })) }, kind: 'removeKept' },
  // Wrong: the column stays in the model while the release deletes its values in every row.
  { name: 'a slug made from another field in the same release as a rename', mutate: (s) => { renameTitle(s); field(s, 'events.slug').from = 'description' }, kind: 'fromChanged' },
  { name: 'a removal of a column the site file still has', mutate: (s) => { s.migrations.push(migration('2026-12-01-x', { remove: ['hours.exceptions.to2'] })) }, kind: 'removeKept' },
  { name: 'a column dropped without a migration', mutate: (s) => { delete node(s, 'bricks.hours.fields.exceptions.of').to2 }, kind: 'fieldRemoved' },
  { name: 'a removal of a name that is a row and a column', prod: (s) => { node(s, 'bricks.lunch.fields.days.of').mo = { type: 'text', label: 'Montag', max: 40, optional: true } }, mutate: (s) => { s.migrations.push(migration('2026-12-01-x', { remove: ['lunch.days.mo'] })) }, kind: 'removeRowOrColumn' },
  { name: 'a removal of an inner name production does not have', mutate: (s) => { s.migrations.push(migration('2026-12-01-x', { remove: ['hours.exceptions.note'] })) }, kind: 'removeUnknown' },
  { name: 'a removal of the slug field', mutate: (s) => { delete fieldsOf(s, 'events').slug; s.migrations.push(migration('2026-12-01-x', { remove: ['events.slug'] })) }, kind: 'removeSlug' },
  { name: 'a fill of a field the site file does not define', mutate: (s) => { s.migrations.push(migration('2026-12-01-x', { fill: { 'menu.tag': (e) => e.name } })) }, kind: 'fillTargetMissing' },
  {
    name: 'a field named by two new migrations',
    mutate: (s) => {
      delete fieldsOf(s, 'menu').soldOut
      s.migrations.push(migration('2026-12-01-a', { remove: ['menu.soldOut'] }), migration('2026-12-02-b', { remove: ['menu.soldOut'] }))
    },
    kind: 'namedTwice',
  },
  {
    name: 'a known migration with a changed fingerprint',
    prod: withTagMigration,
    mutate: (s) => { s.migrations[0] = migration('2026-11-01-menu-tag', { fill: { 'menu.tag': (e) => e.description } }) },
    kind: 'migrationChanged',
  },
  {
    name: 'a known migration that fills another field',
    prod: withTagMigration,
    mutate: (s) => { s.migrations[0] = { ...s.migrations[0]!, fill: [{ ...s.migrations[0]!.fill[0]!, field: 'name' }] } },
    kind: 'migrationChanged',
  },
  {
    name: 'a new migration that fills an existing field',
    mutate: (s) => { s.migrations.push(migration('2026-12-01-seo-title', { fill: { 'seo.title': (e) => e.description } })) },
    kind: 'migrationFillsExisting',
  },
  // A removed row is like a removed field: stored rows would lose their values unless a migration names it.
  { name: 'a workday removed from the site week that no migration names', mutate: (s) => { s.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th'] } }, kind: 'rowRemoved' },
  { name: 'unique added to a list', mutate: (s) => { field(s, 'hours.exceptions').unique = 'reason' }, kind: 'uniqueChanged' },
  { name: 'unique changed on a list', prod: (s) => { field(s, 'hours.exceptions').unique = 'reason' }, mutate: (s) => { field(s, 'hours.exceptions').unique = 'when' }, kind: 'uniqueChanged' },
  { name: 'a row removed from a rows field', prod: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }, { key: 'tu', label: 'Dienstag' }] }, mutate: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }] }, kind: 'rowRemoved' },
  // An added row is like a new required field: refused when a required column has no default to fill it.
  {
    name: 'a row added to a rows field whose required column has no default',
    prod: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }]; delete node(s, 'bricks.lunch.fields.days.of.dish').default },
    mutate: (s) => { field(s, 'lunch.days').rows = [{ key: 'mo', label: 'Montag' }, { key: 'tu', label: 'Dienstag' }]; delete node(s, 'bricks.lunch.fields.days.of.dish').default },
    kind: 'rowWithoutDefault',
  },
  {
    name: 'a locale reordered (main language unchanged)',
    prod: (s) => { s.locales = ['de', 'en', 'fr'] },
    mutate: (s) => { s.locales = ['de', 'fr', 'en'] },
    kind: 'localeOrder',
  },
]

function applyRow(row: Row): { prod: Schema; next: Schema } {
  const prod = base()
  row.prod?.(prod)
  const next = structuredClone(prod)
  row.mutate(next)
  return { prod, next }
}

describe('diffSchema: allowed changes (SPEC 2.4)', () => {
  it.each(allowed)('allows: $name', (row) => {
    const { prod, next } = applyRow(row)
    expect(diffSchema(prod, next).rejected).toEqual([])
  })
})

describe('diffSchema: rejected changes (SPEC 2.4)', () => {
  it.each(rejected)('rejects with kind $kind: $name', (row) => {
    const { prod, next } = applyRow(row)
    const { rejected: found } = diffSchema(prod, next)
    expect(found.map((r) => r.kind)).toEqual([row.kind])
    // Wrong behaviour caught: a rejection that does not tell the developer the allowed way out.
    for (const r of found) expect(r.fix?.trim()).toBeTruthy()
  })

  // SPEC 2.4: a changed main language is rejected. The code also reports localeOrder,
  // because every old locale moved. Both are rejections; this test checks the main-language one.
  it('rejects a changed main language', () => {
    const next = base()
    next.locales = ['en', 'de']
    expect(diffSchema(base(), next).rejected.map((r) => r.kind)).toContain('mainLocale')
  })

  // Wrong behaviour caught: a rejection that is German text only, so a reader of another language gets no translation,
  // or advice that names the agency instead of "your developer".
  it('carries a catalog key with parameters, and the advice is the same for every site', () => {
    const next = base()
    next.locales = ['en', 'de']
    const change = diffSchema(base(), next).rejected.find((r) => r.kind === 'mainLocale')!
    expect(change).toMatchObject({ key: 'diff.mainLocaleChanged', message: 'Die Hauptsprache kann nicht geändert werden.', fixMsg: { key: 'diff.fix.planMigration' } })
    expect(coreMessage('en', change.key, change.params)).toBe('The main language cannot be changed.')
    expect(coreMessage('en', change.fixMsg!.key)).toBe('Plan a migration with your developer.')
    expect(change.fix).toBe('Mit eurer Entwicklerin oder eurem Entwickler eine Migration planen.')

    const gone = base()
    gone.locales = ['de']
    const removed = diffSchema(base(), gone).rejected.find((r) => r.kind === 'localeRemoved')!
    expect(coreMessage('en', removed.key, removed.params)).toBe('Language “en” cannot be removed.')
  })
})

// P-5. Wrong behaviour caught: a release adds `repeats` to a collection whose entries may share a week or have no start,
// moves the field every entry's week is stored in, or lowers `keep` (old weeks go to the trash) without a line that
// says so; or a brick that is new in the release may not have `repeats`.
describe('diffSchema: repeats (P-5)', () => {
  const repeats = (s: Schema) => node(s, 'bricks.lunch.repeats')
  it.each<[string, ((s: Schema) => void) | undefined, (s: Schema) => void, string[][], string[][]]>([
    ['the same repeats', undefined, () => {}, [], []],
    ['repeats added to a collection that exists', undefined, (s) => { node(s, 'bricks.events').repeats = { ...repeats(s), start: 'when' } }, [], [
      ['repeatsAdded', '“events”: `repeats` cannot be added to a collection that exists: its entries may share a week or have no start.', 'Make a new brick.'],
    ]],
    ['repeats.start changed', undefined, (s) => { repeats(s).start = 'note' }, [], [
      ['repeatsStartChanged', "“lunch”: `repeats.start` cannot change: every entry's week is stored in that field.", 'Keep the property.'],
    ]],
    ['keep lowered', undefined, (s) => { repeats(s).keep = 4 }, [['repeatsKeepLowered', 'Entries whose week ended more than 4 weeks ago go to the trash at the next daily run.']], []],
    ['keep from all to a number', (s) => { repeats(s).keep = 'all' }, (s) => { repeats(s).keep = 12 }, [['repeatsKeepLowered', 'Entries whose week ended more than 12 weeks ago go to the trash at the next daily run.']], []],
    ['keep raised', undefined, (s) => { repeats(s).keep = 20 }, [['repeats', 'repeats changed.']], []],
    ['early, copyLast and remind changed', undefined, (s) => { Object.assign(repeats(s), { early: 'never', copyLast: false, remind: false }) }, [['repeats', 'repeats changed.']], []],
    ['repeats removed', undefined, (s) => { delete node(s, 'bricks.lunch').repeats }, [['repeats', 'repeats changed.']], []],
    ['a new brick with repeats', undefined, (s) => { s.bricks.weekly = structuredClone(s.bricks.lunch!) }, [], []],
  ])('%s', (_, before, mutate, lines, refused) => {
    const prod = base()
    before?.(prod)
    const next = structuredClone(prod)
    mutate(next)
    const { changes, rejected } = diffSchema(prod, next)
    const en = (c: { key?: string; params?: Record<string, unknown> }) => coreMessage('en', c.key!, c.params as never)
    expect([
      changes.filter((c) => c.path.includes('.repeats')).map((c) => [c.kind, en(c)]),
      rejected.map((r) => [r.kind, en(r), coreMessage('en', r.fixMsg!.key)]),
    ]).toEqual([lines, refused])
  })
})

describe('diffSchema: a removed row', () => {
  // Wrong: the refusal names a fix the developer cannot follow (keep a workday the restaurant no longer opens on).
  it('is refused with one sentence and the migration file to write', () => {
    const next = base()
    next.week = { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th'] }
    const [change] = diffSchema(base(), next).rejected
    expect(coreMessage('en', change!.fixMsg!.key, change!.fixMsg!.params)).toBe("Keep the row, or write `remove: ['lunch.days.fr']` in a migration file: the release then removes it from every stored entry.")
    expect(change!.snippet).toBe([
      '// migrations/YYYY-MM-DD-remove-lunch-days-fr.ts',
      "import { defineMigration } from '@lupinum/ginko'",
      '',
      'export default defineMigration({',
      "  remove: ['lunch.days.fr'],",
      '})',
    ].join('\n'))
  })
})

describe('migrations (SPEC 2.4, 2.6)', () => {
  it('changes the fingerprint when a string literal inside from changes', () => {
    const before = migrationFingerprint('menu', 'tag', (e: Record<string, unknown>) => e.name ?? 'Alt')
    const after = migrationFingerprint('menu', 'tag', (e: Record<string, unknown>) => e.name ?? 'Neu')
    expect(after).not.toBe(before)
  })

  it('keeps the fingerprint when from is unchanged', () => {
    const from = (e: Record<string, unknown>) => e.name ?? 'Alt'
    expect(migrationFingerprint('menu', 'tag', from)).toBe(migrationFingerprint('menu', 'tag', from))
  })
})

describe('serializeSchema', () => {
  // Convex stores objects with sorted keys; without pos every form would list fields alphabetically.
  it('keeps the config order of bricks, fields and list columns through a key-sorting store', () => {
    const sortKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(sortKeys)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sortKeys(x)])) : v
    const stored = sortKeys(serializeSchema(restaurant)) as Schema
    expect(ordered(stored.bricks).map(([k]) => k)).toEqual(Object.keys(restaurant.bricks))
    expect(ordered(stored.bricks.menu!.fields).map(([k]) => k)).toEqual(Object.keys(restaurant.bricks.menu.fields))
    const week = stored.bricks.hours!.fields.week as Extract<Schema['bricks'][string]['fields'][string], { type: 'rows' }>
    expect(ordered(week.of).map(([k]) => k)).toEqual(['closed', 'from1', 'to1', 'from2', 'to2'])
  })

  it('treats a changed position as presentation, not as a schema change', () => {
    const next = base()
    field(next, 'menu.name').pos = 0
    field(next, 'menu.category').pos = 1
    node(next, 'bricks.seo').pos = 0
    expect(diffSchema(base(), next).rejected).toEqual([])
  })

  it('produces plain JSON that survives a round trip, with the migration files as descriptors in id order', () => {
    const out = serializeSchema(restaurant, {
      '2026-12-02-second': { remove: ['menu.soldOut'], keepOld: 0 },
      '2026-12-01-first': { rename: { 'events.booking': 'reservation' }, fill: { 'menu.tag': (e) => e.name } },
    })
    expect(out.migrations).toEqual([
      { id: '2026-12-01-first', rename: [{ from: 'events.booking', to: 'reservation' }], remove: [], fill: [{ brick: 'menu', field: 'tag', fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) }], keepOld: 30 },
      { id: '2026-12-02-second', rename: [], remove: ['menu.soldOut'], fill: [], keepOld: 0 },
    ])
    expect(out).not.toHaveProperty('retired')
    expect(JSON.parse(JSON.stringify(out))).toStrictEqual(out)
  })
})

describe('checkSchema: migration files and retired', () => {
  it('accepts the untouched restaurant config', () => {
    expect(checkSchema(base(), statusRules)).toEqual([])
  })

  it.each([
    {
      // A model from an older Ginko that still states retired: the platform refuses it instead of serving the old answer for good.
      name: 'a retired rule and its marker',
      mutate: (s: Schema) => { retire(s, 'seo.description', { value: { de: 'Alt' } }) },
      problems: [RETIRED_GONE],
    },
    { name: 'a retired brick', mutate: (s: Schema) => { s.bricks.gallery!.retired = true }, problems: [RETIRED_GONE] },
    { name: 'a file name without a day', mutate: (s: Schema) => { s.migrations.push(migration('2026-12-rename', { remove: ['menu.soldOut'] })) }, problems: ['Migration “2026-12-rename”: the file name must look like “2026-11-30-rename-headline.ts”.'] },
    { name: 'keepOld above a year', mutate: (s: Schema) => { s.migrations.push({ ...migration('2026-12-01-x', { remove: ['menu.soldOut'] }), keepOld: 400 }) }, problems: ['migrations/2026-12-01-x.ts: keepOld must be a whole number of days from 0 to 365.'] },
    { name: 'a rename of a column', mutate: (s: Schema) => { s.migrations.push(migration('2026-12-01-x', { rename: { 'hours.week.from1': 'opens' } })) }, problems: ['migrations/2026-12-01-x.ts: rename “hours.week.from1”: write `brick.field`. A rename moves a root field, not a row or a column of a list.'] },
    { name: 'a fill of a column', mutate: (s: Schema) => { s.migrations.push(migration('2026-12-01-x', { fill: { 'hours.exceptions.note': () => 'x' } })) }, problems: ['migrations/2026-12-01-x.ts: fill “hours.exceptions.note”: write `brick.field`. A fill writes a root field, not a row or a column of a list.'] },
    { name: 'a fill that is no function', mutate: (s: Schema) => { s.migrations.push(migration('2026-12-01-x', { fill: { 'menu.tag': 'Neu' as never } })) }, problems: ['migrations/2026-12-01-x.ts: fill “menu.tag” is not a function.'] },
    { name: 'a path named twice in one file', mutate: (s: Schema) => { s.migrations.push(migration('2026-12-01-x', { rename: { 'menu.soldOut': 'gone' }, remove: ['menu.soldOut'] })) }, problems: ['migrations/2026-12-01-x.ts: “menu.soldOut” is named twice.'] },
    {
      name: 'a sort direction other than asc or desc',
      mutate: (s: Schema) => { Object.assign(s.bricks.events!, { order: { field: 'when', dir: 'up' } }) },
      problems: ['events: order.dir must be “asc” or “desc”.'],
    },
  ])('reports: $name', ({ mutate, problems }) => {
    const s = base()
    mutate(s)
    expect(checkSchema(s, statusRules)).toEqual(problems)
  })

  // Wrong behaviour caught: a rename or fill with a mistyped brick does nothing and the release goes through, or a
  // removal of a brick the site file no longer has (which it must not have) is refused.
  it('refuses a rename or fill whose brick the site file does not have, and lets a removal of a gone brick through', () => {
    const schema = serializeSchema(restaurant, { '2026-12-01-x': { rename: { 'menus.name': 'title' }, fill: { 'evnts.tag': () => 'x' }, remove: ['promos'] } })
    expect(checkSite(restaurant, statusRules, schema)).toEqual([
      'migrations/2026-12-01-x.ts: rename “menus.name” names the brick “menus”, which the site file does not have. Check the name, or delete the file if a release applied it before the brick went.',
      'migrations/2026-12-01-x.ts: fill “evnts.tag” names the brick “evnts”, which the site file does not have. Check the name, or delete the file if a release applied it before the brick went.',
    ])
  })
})

describe('checkSchema: limits and structure (SPEC 2.1)', () => {
  it.each([
    {
      name: 'a 31st brick',
      mutate: (s: Schema) => {
        for (let i = 0; i < 23; i++) s.bricks[`extra${i}`] = { kind: 'single', label: 'Extra', fields: {} }
      },
      problems: ['Too many bricks (at most 30).'],
    },
    {
      name: 'a brick key with a capital letter',
      mutate: (s: Schema) => { s.bricks.Hours = s.bricks.hours!; delete s.bricks.hours },
      problems: ['Invalid brick name “Hours”.'],
    },
    {
      name: 'a field name with a capital letter',
      mutate: (s: Schema) => { fieldsOf(s, 'hours').Note = { type: 'text', label: 'Notiz', max: 50 } },
      problems: ['hours: invalid field name “Note”.'],
    },
    {
      name: 'a field named _id',
      mutate: (s: Schema) => { fieldsOf(s, 'hours')._id = { type: 'text', label: 'Kennung', max: 50 } },
      problems: ['hours: invalid field name “_id”.'],
    },
    {
      name: 'a list inside a list',
      mutate: (s: Schema) => { node(s, 'bricks.hours.fields.week.of').inner = { type: 'list', label: 'Innen', itemLabel: 'Zeile', max: 2, of: {}, optional: true } },
      problems: ['hours.week.inner: lists and rows fields cannot be nested.'],
    },
    {
      name: 'a slug field in a single brick',
      mutate: (s: Schema) => { fieldsOf(s, 'contact').slug = { type: 'slug', label: 'Adresse', from: 'street' } },
      problems: ['contact: single bricks have no address (slug).'],
    },
    {
      name: 'a route without [slug]',
      mutate: (s: Schema) => { node(s, 'bricks.events.route').de = '/veranstaltungen' },
      problems: ['events: route for “de” is missing or has no [slug].'],
    },
    {
      name: 'a route missing for one locale',
      mutate: (s: Schema) => { delete node(s, 'bricks.events.route').en },
      problems: ['events: route for “en” is missing or has no [slug].'],
    },
    {
      name: 'a brick with more than 60 fields',
      mutate: (s: Schema) => {
        for (let i = 0; i < 60; i++) fieldsOf(s, 'gallery')[`f${i}`] = { type: 'boolean', label: 'Feld' }
      },
      problems: ['gallery: too many fields.'],
    },
    {
      name: 'a week in the old shape (a weekday name and a count)',
      mutate: (s: Schema) => { (s as { week: unknown }).week = { firstDay: 'monday', workdays: 5 } },
      problems: ["week must be { firstDay, workdays }: firstDay one of mo, tu, we, th, fr, sa, su, workdays a list of 1 to 7 different days of these, for example `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`."],
    },
    {
      name: 'a week in numbers',
      mutate: (s: Schema) => { (s as { week: unknown }).week = { firstDay: 1, weekend: [6, 7] } },
      problems: ["week must be { firstDay, workdays }: firstDay one of mo, tu, we, th, fr, sa, su, workdays a list of 1 to 7 different days of these, for example `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`."],
    },
    {
      name: 'a schema over 256 KiB of ASCII',
      mutate: (s: Schema) => { node(s, 'bricks.hours').label = 'x'.repeat(270_000) },
      problems: ['The schema is too large (at most 256 KiB).'],
    },
  ])('reports: $name', ({ mutate, problems }) => {
    const s = base()
    mutate(s)
    expect(checkSchema(s, statusRules)).toEqual(problems)
  })

  // SPEC 2.1: Schema-JSON ≤ 256 KiB (bytes); code does compare JSON.stringify(...).length, i.e. UTF-16 characters, so multi-byte text is under-counted.
  it('SPEC 2.1: the 256 KiB limit counts bytes, so 140 000 umlauts (280 000 bytes) fail', () => {
    const s = base()
    node(s, 'bricks.hours').label = 'ä'.repeat(140_000)
    expect(checkSchema(s, statusRules)).toEqual(['The schema is too large (at most 256 KiB).'])
  })
})

// Wrong behaviour caught: a changed option without a rule of its own passes in silence, and `ginko check` says
// "No schema changes" for a real change.
describe('an option of a field or brick without a line of its own', () => {
  const column = (s: Schema, name: string) => node(s, `bricks.hours.fields.exceptions.of.${name}`)
  const text = (s: Schema, extra: Record<string, unknown>) => Object.assign(fieldsOf(s, 'menu'), { story: { type: 'markdown', label: 'Geschichte', optional: true, ...extra } })
  // `events.title` is required, `events.booking` optional.
  const when = (s: Schema, is: string, at = 'events.title') => { field(s, at).showWhen = { field: 'start', is } }

  it.each<[string, (s: Schema) => void, (s: Schema) => void, [string, string][], [string, string][]]>([
    ['a wider profile', (s) => { text(s, { profile: 'basic' }) }, (s) => { text(s, { profile: 'page' }) }, [['menu.story', 'profile']], []],
    ['a stricter profile', (s) => { text(s, {}) }, (s) => { text(s, { profile: 'inline' }) }, [], [['menu.story', 'profileChanged']]],
    ['the default profile written out', (s) => { text(s, {}) }, (s) => { text(s, { profile: 'rich' }) }, [], []],
    ['showWhen on an optional field', () => {}, (s) => { when(s, 'a', 'events.booking') }, [['events.booking', 'showWhen']], []],
    ['showWhen added to a required field', () => {}, (s) => { when(s, 'a') }, [['events.title', 'showWhen']], []],
    ['showWhen changed on a required field', (s) => { when(s, 'a') }, (s) => { when(s, 'b') }, [], [['events.title', 'showWhenChanged']]],
    ['showWhen removed from a required field', (s) => { when(s, 'a') }, (s) => { delete field(s, 'events.title').showWhen }, [], [['events.title', 'showWhenChanged']]],
    ['askAgainWhen', () => {}, (s) => { column(s, 'reason').askAgainWhen = 'other' }, [['hours.exceptions.reason', 'askAgainWhen']], []],
    ['the body of a brick', () => {}, (s) => { node(s, 'bricks.menu').body = 'name' }, [['menu.body', 'body']], []],
  ])('%s', (_, prod, mutate, changes, rejected) => {
    const before = base()
    prod(before)
    const next = structuredClone(before)
    mutate(next)
    const diff = diffSchema(before, next)
    expect(diff.changes.map((c) => [c.path, c.kind])).toEqual(changes)
    expect(diff.rejected.map((c) => [c.path, c.kind])).toEqual(rejected)
  })
})
