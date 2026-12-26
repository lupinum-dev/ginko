import { effectiveMax, effectiveMin, effectiveProfile, isTranslatable, rowDefaults, rowKeysOf } from './fields.ts'
import { BRICK_KEYS, BRICK_OPTIONS, FIELD_KEYS, FIELD_OPTIONS, SCHEMA_KEYS, type OptionDiff } from './schema.ts'
import { profileCovers } from './markdown.ts'
import { sameLabel } from './labels.ts'
import { bare, msg, type CoreKey, type Described, type Msg } from './messages.ts'
import { matchRedirect, type Redirect } from './redirects.ts'
import { trimPath } from './path.ts'
import { stableJson } from './sha256.ts'
import type { SiteWeek } from './time.ts'
import type { Brick, Currency, Field, Fields, Json, MigrationDescriptor, Schema } from './types.ts'
import type { Repeats } from './periods.ts'

/** A change with its catalog key and parameters (`key`, `params`) next to the German `message`. */
export interface SchemaChange extends Described {
  path: string
  kind: string
  /** For rejected changes: the allowed way to reach the goal, in German; `fixMsg` is the same as a catalog message. */
  fix?: string
  fixMsg?: Msg
  /** For rejected changes that have one: the config lines of the allowed way, with this site's names filled in. */
  snippet?: string
}

export interface SchemaDiff {
  changes: SchemaChange[]
  rejected: SchemaChange[]
}

const fx = (key: Extract<CoreKey, `diff.fix.${string}`> extends `diff.fix.${infer K}` ? K : never) => msg(`diff.fix.${key}`)
// Pure: a bundle that never diffs schemas (the browser) leaves the message catalogs out.
const NEW_FIELD_FIX = /* @__PURE__ */ fx('newField')

/**
 * Production schemas only grow (SPEC 2.4), except where a migration file that is new in `next` says otherwise: it
 * renames a root field, removes a field, a row or a brick, or fills a new required field. Everything not explicitly
 * allowed is rejected.
 */
export function diffSchema(prod: Schema, next: Schema): SchemaDiff {
  const changes: SchemaChange[] = []
  const rejected: SchemaChange[] = []
  const ok: Report = (path, kind, m) => changes.push({ path, kind, ...m })
  const no: Report = (path, kind, m, fix = NEW_FIELD_FIX, snippet) => rejected.push({ path, kind, ...m, fix: fix.message, fixMsg: bare(fix), ...(snippet ? { snippet } : {}) })
  unknownChanges('Schema', prod, next, SCHEMA_KEYS, no)

  if (prod.site !== next.site) no('site', 'site', msg('diff.siteRenamed'), fx('newSite'))
  // A release never changes the form of the stored model; the platform's upgrade does, for every site at once.
  if (prod.format !== next.format) no('format', 'formatChanged', msg('diff.unknownChange', { at: 'Schema', prop: 'format' }), fx('keepProperty'))
  // A site without bricks has no content yet (sites.create, sites:bootstrap): its first release sets
  // currency, languages and time zone freely; from then on they are fixed (Astra 9).
  const fresh = Object.keys(prod.bricks).length === 0
  if (fresh) {
    for (const k of ['currency', 'timeZone'] as const) if (prod[k] !== next[k]) ok(k, k, msg('diff.freshSetting', { name: k, value: next[k] }))
    if (prod.locales.join(',') !== next.locales.join(',')) ok('locales', 'locales', msg('diff.freshLocales', { locales: next.locales.join(', ') }))
  } else {
    if (prod.currency !== next.currency) no('currency', 'currency', msg('diff.currencyChanged'), fx('moneyFields'))
    if (prod.locales[0] !== next.locales[0]) no('locales', 'mainLocale', msg('diff.mainLocaleChanged'), fx('planMigration'))
    for (const locale of prod.locales) if (!next.locales.includes(locale)) no('locales', 'localeRemoved', msg('diff.localeRemoved', { locale }), fx('keepLocale'))
    const prodOrder = prod.locales.join(',')
    if (next.locales.slice(0, prod.locales.length).join(',') !== prodOrder && prod.locales.every((l) => next.locales.includes(l))) {
      no('locales', 'localeOrder', msg('diff.localeOrder'), fx('keepLocaleOrder'))
    }
    for (const locale of next.locales) if (!prod.locales.includes(locale)) ok('locales', 'localeAdded', msg('diff.localeAdded', { locale }))
    // The time zone moves the end of every stored expiry date, so it is not a free text like name and url.
    if (prod.timeZone !== next.timeZone) no('timeZone', 'timeZone', msg('diff.timezoneChanged'), fx('keepTimezone'))
  }
  for (const k of ['name', 'url'] as const) if (prod[k] !== next[k]) ok(k, k, msg('diff.valueChanged', { name: k }))
  if (stableJson(prod.week) !== stableJson(next.week)) ok('week', 'week', msg('diff.valueChanged', { name: 'week' }))
  if (stableJson((prod.languages ?? null) as Json) !== stableJson((next.languages ?? null) as Json)) ok('languages', 'languages', msg('diff.valueChanged', { name: 'languages' }))
  // Stored texts that use a changed component are checked again by the release (recheckAll), so no change is refused here.
  if (stableJson((prod.components ?? null) as Json) !== stableJson((next.components ?? null) as Json)) ok('components', 'components', msg('diff.valueChanged', { name: 'components' }))
  if ((prod.holidays ?? null) !== (next.holidays ?? null)) ok('holidays', 'holidays', msg('diff.valueChanged', { name: 'holidays' }))
  if (stableJson(prod.pages) !== stableJson(next.pages)) ok('pages', 'pages', msg('diff.pagesChanged'))
  // Who may do what changes no stored shape either; the server refuses a release that drops a role someone holds.
  const before = prod.roles ?? {}
  const after = next.roles ?? {}
  for (const [key, role] of Object.entries(before)) {
    if (!Object.hasOwn(after, key)) ok(`roles.${key}`, 'roles', msg('diff.roleRemoved', { key }))
    else if (stableJson(role as unknown as Json) !== stableJson(after[key] as unknown as Json)) ok(`roles.${key}`, 'roles', msg('diff.roleChanged', { key }))
  }
  for (const key of Object.keys(after)) if (!Object.hasOwn(before, key)) ok(`roles.${key}`, 'roles', msg('diff.roleAdded', { key }))

  // Migration files: a known id keeps its descriptor; a file a release applied may leave the site (D4).
  const prodMigrations = new Map(prod.migrations.map((m) => [m.id, m]))
  const newMigrations = next.migrations.filter((m) => !prodMigrations.has(m.id))
  for (const m of next.migrations) {
    const before = prodMigrations.get(m.id)
    if (before && stableJson(before as unknown as Json) !== stableJson(m as unknown as Json)) no(`migrations.${m.id}`, 'migrationChanged', msg('diff.migrationChanged', { id: m.id }), fx('newMigrationId'))
  }
  for (const m of newMigrations) ok(`migrations.${m.id}`, 'migrationAdded', msg('diff.migrationAdded', { id: m.id }))
  for (const m of prod.migrations) if (!next.migrations.some((x) => x.id === m.id)) ok(`migrations.${m.id}`, 'migrationDropped', msg('diff.migrationDropped', { id: m.id }))
  const model = modelOf(prod, next, newMigrations, no)

  const newLocales = new Set(next.locales.filter((l) => !prod.locales.includes(l)))
  for (const [key, before] of Object.entries(prod.bricks)) {
    const after = next.bricks[key]
    if (!after) {
      const id = model.removed.get(key)
      if (id !== undefined) ok(key, 'removed', msg('diff.brickRemovedNamed', { key, id }))
      else no(key, 'brickRemoved', msg('diff.brickRemoved', { key }), fx('removeBrick'), removeBrickSnippet(key))
      continue
    }
    diffBrick(key, before, after, newLocales, next.currency, { weeks: [prod.week, next.week], model }, ok, no)
  }
  for (const [key, brick] of Object.entries(next.bricks)) {
    if (prod.bricks[key]) continue
    ok(key, 'brickAdded', msg('diff.brickAdded', { key }))
    if (brick.kind === 'single') {
      for (const [name, field] of Object.entries(brick.fields)) {
        if (!field.optional && !hasStart(field)) no(`${key}.${name}`, 'singleWithoutDefault', msg('diff.singleWithoutDefault', { name }), fx('defaultOrOptional'))
      }
    }
  }
  return { changes, rejected }
}

/** What the new migration files of a release do, as diffFields reads it: only the parts production allows. */
interface Model {
  /** `brick.field` → the new key and the migration. */
  renamed: Map<string, { to: string; id: string }>
  /** `brick.newKey` of each rename: the new field is the old one under another key, not an added field. */
  renamedTo: Set<string>
  /** `brick`, `brick.field`, `brick.field.row` or `brick.field.column` → the migration. */
  removed: Map<string, string>
  /** `brick.field` that a new migration fills. */
  fills: Set<string>
  /** Every path the new migrations name, also a refused one: its refusal says it once, the field loop stays quiet. */
  named: Set<string>
}

const fieldOf = (schema: Schema, brick: string, name: string): Field | undefined =>
  Object.hasOwn(schema.bricks, brick) && Object.hasOwn(schema.bricks[brick]!.fields, name) ? schema.bricks[brick]!.fields[name] : undefined

/**
 * The renames, removals and fills of the new migration files against production, with the refusals: a rename needs a
 * root field production has, out of the site file, into a new key the site file defines (the brick loop then diffs the
 * two definitions, so a type change is refused there); an address (slug) field is never renamed or removed; each path is
 * named once. A brick in neither model is skipped: it lives in files (ginko migrate changes those) or was never released.
 * A removal of something production does not have is skipped too: there is nothing to remove.
 */
function modelOf(prod: Schema, next: Schema, fresh: MigrationDescriptor[], no: Report): Model {
  const model: Model = { renamed: new Map(), renamedTo: new Set(), removed: new Map(), fills: new Set(), named: new Set() }
  const named = new Map<string, string[]>()
  const name = (path: string, id: string) => {
    named.set(path, [...(named.get(path) ?? []), id])
    model.named.add(path)
  }
  const known = (brick: string) => Object.hasOwn(prod.bricks, brick) || Object.hasOwn(next.bricks, brick)
  for (const m of fresh) {
    const at = `migrations.${m.id}`
    for (const { from, to } of m.rename) {
      const [brick = '', field = ''] = from.split('.')
      if (!known(brick)) continue
      const target = `${brick}.${to}`
      name(from, m.id)
      name(target, m.id)
      const old = fieldOf(prod, brick, field)
      if (!old) no(at, 'renameUnknown', msg('diff.renameUnknown', { id: m.id, from }), fx('renameExisting'))
      else if (fieldOf(next, brick, field)) no(at, 'renameSourceKept', msg('diff.renameSourceKept', { id: m.id, from }), fx('takeOut'))
      else if (!fieldOf(next, brick, to)) no(at, 'renameTargetMissing', msg('diff.renameTargetMissing', { id: m.id, from, to: target }), fx('defineTarget'))
      else if (fieldOf(prod, brick, to)) no(at, 'renameIntoExisting', msg('diff.renameIntoExisting', { id: m.id, from, to: target }), fx('renameNew'))
      else if (old.type === 'slug') no(at, 'renameSlug', msg('diff.renameSlug', { id: m.id, from }), fx('keepSlug'))
      else {
        model.renamed.set(from, { to, id: m.id })
        model.renamedTo.add(target)
      }
    }
    for (const path of m.remove) {
      const [brick = '', field, row] = path.split('.')
      if (field === undefined) {
        if (!Object.hasOwn(prod.bricks, brick)) continue
        name(path, m.id)
        if (Object.hasOwn(next.bricks, brick)) no(at, 'removeKept', msg('diff.removeKept', { id: m.id, path }), fx('takeOut'))
        else model.removed.set(path, m.id)
        continue
      }
      const old = fieldOf(prod, brick, field)
      const now = fieldOf(next, brick, field)
      if (row === undefined) {
        if (!old && !now) continue
        name(path, m.id)
        if (now) no(at, 'removeKept', msg('diff.removeKept', { id: m.id, path }), fx('takeOut'))
        else if (old!.type === 'slug') no(at, 'removeSlug', msg('diff.removeSlug', { id: m.id, path }), fx('keepSlug'))
        else model.removed.set(path, m.id)
        continue
      }
      // Three parts: a row of a rows field, or a column of a list or rows field. Each such path is accepted or refused
      // here, so the release never removes inner values the model did not accept (migrationSteps runs every path).
      if (!old && !now) continue
      name(path, m.id)
      const isRow = old?.type === 'rows' && rowKeysOf(old, prod.week).includes(row)
      const isColumn = (old?.type === 'list' || old?.type === 'rows') && Object.hasOwn(old.of, row)
      const kept = isRow ? now?.type === 'rows' && rowKeysOf(now, next.week).includes(row) : (now?.type === 'list' || now?.type === 'rows') && Object.hasOwn(now.of, row)
      if (isRow && isColumn) no(at, 'removeRowOrColumn', msg('diff.removeRowOrColumn', { id: m.id, path, field: `${brick}.${field}` }), fx('rowOrColumn'))
      else if (!isRow && !isColumn) no(at, 'removeUnknown', msg('diff.removeUnknown', { id: m.id, path }), fx('removeExisting'))
      else if (kept) no(at, 'removeKept', msg('diff.removeKept', { id: m.id, path }), fx('takeOut'))
      else model.removed.set(path, m.id)
    }
    for (const { brick, field } of m.fill) {
      if (!known(brick)) continue
      const target = `${brick}.${field}`
      name(target, m.id)
      const now = fieldOf(next, brick, field)
      if (fieldOf(prod, brick, field)) no(at, 'migrationFillsExisting', msg('diff.migrationFillsExisting', { id: m.id, target }), fx('fillNewFieldsOnly'))
      else if (!now) no(at, 'fillTargetMissing', msg('diff.fillTargetMissing', { id: m.id, target }), fx('defineTarget'))
      else if (now.type === 'slug') no(at, 'fillSlug', msg('diff.fillSlug', { id: m.id, target }), fx('keepSlug'))
      else model.fills.add(target)
    }
  }
  for (const [path, ids] of named) if (ids.length > 1) no('migrations', 'namedTwice', msg('diff.namedTwice', { path, ids: [...new Set(ids)].join(', ') }), fx('nameOnce'))
  return model
}

type Report = (path: string, kind: string, message: Described, fix?: Described, snippet?: string) => void
/**
 * What a field's diff reads from the two schemas: the site's week in production and in the release (the days of a
 * rows field of weekdays or workdays come from it), and what the new migration files rename, remove and fill.
 */
interface Sides { weeks: readonly [SiteWeek, SiteWeek]; model: Model }

/** A value a new field starts with: its default, or for a rows field, rows its columns' defaults fill (`startValue`). */
const hasStart = (field: Field) => field.default !== undefined || (field.type === 'rows' && rowDefaults(field.of) !== undefined)

// Presentation only: texts, the config position (`pos`) and an image's frame never change stored data.
const TEXT_KEYS = ['label', 'hint', 'unit', 'itemLabel', 'describe', 'group', 'pos', 'aspect']

function unknownChanges(at: string, a: object, b: object, known: Set<string>, no: Report) {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    // Absent and null differ: `future: null` appearing is a change too.
    if (!known.has(k) && (Object.hasOwn(x, k) !== Object.hasOwn(y, k) || stableJson((x[k] ?? null) as Json) !== stableJson((y[k] ?? null) as Json))) no(at, 'unknownChange', msg('diff.unknownChange', { at, prop: k }), fx('keepProperty'))
  }
}

/** One line per changed option that is `allowed` in `options`: a change no other rule reports. */
function allowedChanges(at: string, a: object, b: object, options: Record<string, OptionDiff>, ok: Report, path: (option: string) => string) {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  for (const [option, treatment] of Object.entries(options)) {
    if (treatment === 'allowed' && stableJson((x[option] ?? null) as Json) !== stableJson((y[option] ?? null) as Json)) ok(path(option), option, msg('diff.valueChanged', { name: option }))
  }
}

/** A field's data contract without its texts: what old code relies on. Nested `retired` flags stay part of it. */
function contract(field: Field, top = true): string {
  const copy = JSON.parse(JSON.stringify(field)) as Record<string, unknown>
  for (const k of TEXT_KEYS) delete copy[k]
  if (top) delete copy.retired
  if (Array.isArray(copy.options)) copy.options = (copy.options as { value: string }[]).map((o) => o.value)
  if (copy.of) copy.of = Object.fromEntries(Object.entries(copy.of as Fields).map(([k, v]) => [k, JSON.parse(contract(v, false))]))
  return stableJson(copy as never)
}

function diffBrick(key: string, before: Brick, after: Brick, newLocales: Set<string>, currency: Currency, sides: Sides, ok: Report, no: Report) {
  if (before.kind !== after.kind) return no(key, 'kindChanged', msg('diff.kindChanged', { key }))
  unknownChanges(key, before, after, BRICK_KEYS, no)
  allowedChanges(key, before, after, BRICK_OPTIONS, ok, (option) => `${key}.${option}`)
  if (before.retired && !after.retired) no(key, 'unretired', msg('diff.unretired', { path: key }), fx('removeBrick'))
  if (!sameLabel(before.label, after.label)) ok(`${key}.label`, 'text', msg('diff.textChanged'))
  if (!sameLabel(before.describe ?? '', after.describe ?? '')) ok(`${key}.describe`, 'text', msg('diff.textChanged'))
  if ((before.layout ?? 'sections') !== (after.layout ?? 'sections')) ok(`${key}.layout`, 'text', msg('diff.textChanged'))
  if (stableJson(before.tasks ?? []) !== stableJson(after.tasks ?? [])) ok(`${key}.tasks`, 'tasks', msg('diff.tasksChanged'))
  // A rule on stored values, not a stored shape: no value changes when it comes, goes or names other fields.
  if (stableJson(before.timeline ?? null) !== stableJson(after.timeline ?? null)) ok(`${key}.timeline`, 'timeline', msg('diff.valueChanged', { name: 'timeline' }))
  // Presentation only, like a label: the Today page's status line reads the data, it stores nothing.
  if (stableJson(before.status ?? null) !== stableJson(after.status ?? null)) ok(`${key}.status`, 'text', msg('diff.textChanged'))
  // Presentation only: which field names an entry in a list changes no stored value.
  if (before.kind === 'collection' && after.kind === 'collection' && stableJson(before.listing ?? null) !== stableJson(after.listing ?? null)) ok(`${key}.listing`, 'text', msg('diff.textChanged'))
  if (before.kind === 'collection' && after.kind === 'collection' && stableJson(before.tree ?? null) !== stableJson(after.tree ?? null)) ok(`${key}.tree`, 'text', msg('diff.textChanged'))
  if ((before.preview ?? null) !== (after.preview ?? null)) ok(`${key}.preview`, 'text', msg('diff.textChanged'))
  if (before.kind === 'collection' && after.kind === 'collection') {
    // A brick with `repeats` has no max (one entry per period): no limit to lower.
    const [was, now] = [before.max ?? Infinity, after.max ?? Infinity]
    if (now < was) no(`${key}.max`, 'maxLowered', msg('diff.maxLowered', { at: key }), fx('keepMax'))
    else if (now > was) ok(`${key}.max`, 'maxRaised', msg('diff.maxRaised'))
    if (!before.route && after.route) ok(`${key}.route`, 'routeAdded', msg('diff.routeAdded'))
    else if (before.route && !after.route) no(`${key}.route`, 'routeRemoved', msg('diff.routeRemoved', { key }), fx('keepRoute'))
    // An address may move (D192). What keeps the old one working is not in the model: the site's `redirects`, which the
    // CLI asks for (routeMoveProblems); the platform refuses a new address that is taken (release.ts).
    else for (const locale of new Set([...Object.keys(before.route ?? {}), ...Object.keys(after.route ?? {})])) {
      const [from, to] = [before.route?.[locale], after.route?.[locale]]
      if (from === to) continue
      if (!from && newLocales.has(locale)) ok(`${key}.route`, 'routeAdded', msg('diff.routeAddedLocale'))
      // An address for a language that is not new in this release: none of the site's languages, or a stored model no check has passed.
      else if (!from) no(`${key}.route`, 'routeChanged', msg('diff.unknownChange', { at: key, prop: `route.${locale}` }), fx('keepProperty'))
      else if (!to) no(`${key}.route`, 'routeRemoved', msg('diff.routeRemoved', { key }), fx('keepRoute'))
      else ok(`${key}.route`, 'routeMoved', msg('diff.routeMoved', { from, to }))
    }
    for (const k of ['order', 'showUntil', 'untranslated', 'publishedOn'] as const) {
      if (stableJson(before[k] ?? null) !== stableJson(after[k] ?? null)) ok(`${key}.${k}`, k, msg('diff.valueChanged', { name: k }))
    }
    diffRepeats(key, before.repeats, after.repeats, ok, no)
  }
  diffFields(key, before.fields, after.fields, ok, no, sides, currency)
}

/**
 * `repeats` of a collection that exists (P-5): adding it is refused (its entries may share a week or have no start), and
 * so is another `start` (every entry's week is stored there). A lower `keep` sends old weeks to the trash at the next
 * daily run, which its line says; the trash keeps them, as with `showUntil`. Every other change is a rule, not a shape.
 */
function diffRepeats(key: string, before: Repeats | undefined, after: Repeats | undefined, ok: Report, no: Report) {
  if (stableJson((before ?? null) as never) === stableJson((after ?? null) as never)) return
  if (!before) return no(`${key}.repeats`, 'repeatsAdded', msg('diff.repeatsAdded', { at: key }), fx('newBrick'))
  if (after && after.start !== before.start) return no(`${key}.repeats.start`, 'repeatsStartChanged', msg('diff.repeatsStartChanged', { at: key }), fx('keepProperty'))
  const lowered = after !== undefined && after.keep !== 'all' && (before.keep === 'all' || after.keep < before.keep)
  if (lowered) ok(`${key}.repeats.keep`, 'repeatsKeepLowered', msg('diff.repeatsKeepLowered', { keep: after.keep as number }))
  if (!lowered || stableJson({ ...before, keep: null } as never) !== stableJson({ ...after, keep: null } as never)) ok(`${key}.repeats`, 'repeats', msg('diff.valueChanged', { name: 'repeats' }))
}

/** A collection whose entries' pages get another address in one language: `from` and `to` are routes (`/news/[slug]`). */
export interface RouteMove { brick: string; locale: string; from: string; to: string }

/** The addresses `next` moves (D192), per collection and language. A first address and a removed one are no move. */
export function routeMoves(prod: Schema, next: Schema): RouteMove[] {
  const moves: RouteMove[] = []
  for (const [brick, before] of Object.entries(prod.bricks)) {
    const after = next.bricks[brick]
    if (before.kind !== 'collection' || after?.kind !== 'collection') continue
    for (const [locale, from] of Object.entries(before.route ?? {})) {
      const to = after.route?.[locale]
      if (from && to && from !== to) moves.push({ brick, locale, from, to })
    }
  }
  return moves
}

/**
 * What the site's `redirects` must do for a moved address (D192), one rejection per move that fails it: a rule sends
 * the old address to the new one, and no rule matches the new one. `ginko check` and `ginko release` ask this; the
 * platform does not know a site's redirects.
 */
export function routeMoveProblems(prod: Schema, next: Schema, redirects: readonly Redirect[]): SchemaChange[] {
  // Any slug shows whether a rule carries the slug over: the rule matches a path, not the entries that exist.
  const at = (route: string) => trimPath(route.replace('[slug]', 'a-slug'))
  const rejected: SchemaChange[] = []
  const no = (brick: string, kind: string, m: Described, fix: Described, snippet?: string) => rejected.push({ path: `${brick}.route`, kind, ...m, fix: fix.message, fixMsg: bare(fix), ...(snippet ? { snippet } : {}) })
  for (const { brick, from, to } of routeMoves(prod, next)) {
    // The site answers a rule before a page: a rule that matches the new address hides every page there. It is the
    // rule of an earlier move when a collection goes back, and then the two rules send a visitor in a circle.
    if (matchRedirect(redirects, at(to))) no(brick, 'routeRedirected', msg('diff.routeRedirected', { key: brick, to }), fx('dropRedirect'))
    else if (trimPath(matchRedirect(redirects, at(from))?.to ?? '') !== at(to)) {
      no(brick, 'routeNotRedirected', msg('diff.routeNotRedirected', { key: brick, from, to }), fx('redirectRoute'),
        ['// ginko.config.ts', 'redirects: [', `  { from: '${from.replace('[slug]', ':slug')}', to: '${to.replace('[slug]', ':slug')}' },`, '],'].join('\n'))
    }
  }
  return rejected
}

/**
 * `currency` is set for the top-level fields of a brick, which a rejection can replace with a new field (snippets);
 * `sides` for them too, since only a top-level field can be a rows field.
 */
function diffFields(path: string, before: Fields, after: Fields, ok: Report, no: Report, sides: Sides, currency?: Currency) {
  const topLevel = currency !== undefined
  const { model } = sides
  for (const [name, old] of Object.entries(before)) {
    const at = `${path}.${name}`
    const next = after[name]
    if (!next) {
      const renamed = topLevel ? model.renamed.get(at) : undefined
      // A column of a list or rows field that a migration removes (`brick.field.column`) is named like a field.
      const removed = model.removed.get(at)
      if (renamed) {
        // The values keep their meaning under the new key: its definition must hold every one of them, as for a kept field.
        const to = `${path}.${renamed.to}`
        ok(at, 'renamed', msg('diff.renamed', { from: at, to, id: renamed.id }))
        diffField(to, old, after[renamed.to]!, ok, no, sides)
      } else if (removed !== undefined) ok(at, 'removed', msg('diff.removed', { path: at, id: removed }))
      else if (!(topLevel && model.named.has(at))) no(at, 'fieldRemoved', msg('diff.fieldRemoved', { at }), fx('removeOrRename'), topLevel ? replaceSnippet(path, name, old) : undefined)
      continue
    }
    // A changed data contract of a top-level field takes the way of a new field; the snippet spells it out.
    const noField: Report = topLevel ? (p, kind, m, fix, snippet) => no(p, kind, m, fix, snippet ?? (FIXED_DEFINITION.has(kind) ? undefined : replaceSnippet(path, name, old, next))) : no
    diffField(at, old, next, ok, noField, sides)
  }
  for (const [name, field] of Object.entries(after)) {
    if (before[name]) continue
    const at = `${path}.${name}`
    if (topLevel && (model.renamedTo.has(at) || (model.named.has(at) && !model.fills.has(at)))) continue
    if (field.optional) ok(at, 'fieldAdded', msg('diff.fieldAdded', { at }))
    else if (hasStart(field)) ok(at, 'fieldAdded', msg('diff.fieldAddedDefault', { at }))
    else if (topLevel && model.fills.has(at)) ok(at, 'fieldAdded', msg('diff.fieldAddedMigration', { at }))
    else no(at, 'requiredWithoutDefault', msg('diff.requiredWithoutDefault', { at }), fx('defaultMigrationOrOptional'), topLevel ? fillSnippet(path, name) : undefined)
  }
}

function diffField(at: string, old: Field, next: Field, ok: Report, no: Report, sides: Sides) {
  if (old.type !== next.type) return no(at, 'typeChanged', msg('diff.typeChanged', { at, from: old.type, to: next.type }))
  if (old.retired && !next.retired) no(at, 'unretired', msg('diff.unretired', { path: at }), fx('removeOrRename'))
  // Rollback contract (SPEC 2.5): retiring freezes the production definition; old code reads it.
  if ((old.retired || next.retired) && contract(old) !== contract(next)) {
    return no(at, 'retiredFieldChanged', msg('diff.retiredFieldChanged', { at }), fx('keepDefinition'))
  }
  unknownChanges(at, old, next, FIELD_KEYS, no)
  if (old.optional && !next.optional) no(at, 'madeRequired', msg('diff.madeRequired', { at }))
  if (!old.optional && next.optional) ok(at, 'madeOptional', msg('diff.madeOptional', { at }))
  // 'manual' only stops machine suggestions; switching it changes no stored shape.
  if (isTranslatable(old) !== isTranslatable(next)) no(at, 'translationChanged', msg('diff.translationChanged', { at }))
  if (stableJson(old.default ?? null) !== stableJson(next.default ?? null)) no(at, 'defaultChanged', msg('diff.defaultChanged', { at }), fx('keepDefault'))
  const o = old as unknown as Record<string, unknown>
  const n = next as unknown as Record<string, unknown>
  if (!sameLabel(old.label, next.label)) ok(at, 'text', msg('diff.textChanged'))
  if (!sameLabel(old.hint ?? '', next.hint ?? '')) ok(at, 'text', msg('diff.textChanged'))
  if (!sameLabel(old.group ?? '', next.group ?? '')) ok(at, 'text', msg('diff.textChanged'))
  if (o.unit !== n.unit) ok(at, 'text', msg('diff.textChanged'))
  allowedChanges(at, old, next, FIELD_OPTIONS, ok, () => at)
  diffShowWhen(at, old, next, ok, no, sides.model)
  if (old.type === 'markdown' && next.type === 'markdown') {
    const [was, now] = [effectiveProfile(old), effectiveProfile(next)]
    // A wider profile holds every stored text; a stricter one is refused like a lowered `max`.
    if (was !== now && profileCovers(now, was)) ok(at, 'profile', msg('diff.valueChanged', { name: 'profile' }))
    else if (was !== now) no(at, 'profileChanged', msg('diff.propChanged', { at, prop: 'profile' }))
  }
  // Effective limits: removing `max: 500` from a text field means 200 again, which is a lowering.
  const [maxA, maxB] = [effectiveMax(old), effectiveMax(next)]
  if (maxB < maxA) no(at, 'maxLowered', msg('diff.maxLowered', { at }), fx('keepMax'))
  else if (maxB > maxA) ok(at, 'maxRaised', msg('diff.maxRaised'))
  const [minA, minB] = [effectiveMin(old), effectiveMin(next)]
  if (minB > minA) no(at, 'minRaised', msg('diff.minRaised', { at }), fx('keepMin'))
  else if (minB < minA) {
    // The allowed values of a number lie on a grid that starts at `min`. A lower min must keep every stored value on it.
    const step = (next as { step?: number }).step ?? 0
    const onGrid = next.type !== 'number' || (step > 0 && Math.abs(Math.round((minA - minB) / step) * step - (minA - minB)) <= 1e-9)
    if (onGrid) ok(at, 'minLowered', msg('diff.minLowered'))
    else no(at, 'minOffGrid', msg('diff.minOffGrid', { at, step }), fx('minOnGrid'))
  }
  for (const k of ['step', 'format', 'currency', 'from', 'accept', 'to', 'multiple', 'after'] as const) {
    if (stableJson(o[k] ?? null) === stableJson(n[k] ?? null)) continue
    // A slug's `from` and a time's `after` name a field of the brick: they may follow that field's rename in this
    // release, and only that (stored slugs stay as they are).
    if ((k === 'from' || k === 'after') && followsRename(at, o[k], n[k], sides.model)) continue
    no(at, `${k}Changed`, msg('diff.propChanged', { at, prop: k }))
  }
  if ((old.type === 'choice' || old.type === 'choices') && (next.type === 'choice' || next.type === 'choices')) {
    for (const option of old.options) {
      const now = next.options.find((x) => x.value === option.value)
      if (!now) no(at, 'optionRemoved', msg('diff.optionRemoved', { at, option: option.value }), fx('keepOption'))
      else if (!sameLabel(now.label, option.label)) ok(at, 'text', msg('diff.optionRenamed'))
    }
    for (const option of next.options) if (!old.options.some((x) => x.value === option.value)) ok(at, 'optionAdded', msg('diff.optionAdded', { option: option.value }))
  }
  if (old.type === 'list' && next.type === 'list') {
    if (!sameLabel(old.itemLabel, next.itemLabel)) ok(at, 'text', msg('diff.textChanged'))
    if (old.unique !== next.unique) {
      if (next.unique) no(at, 'uniqueChanged', msg('diff.uniqueChanged', { at }), fx('newList'))
      else ok(at, 'uniqueDropped', msg('diff.uniqueDropped', { at }))
    }
    diffFields(at, old.of, next.of, ok, no, sides)
  }
  if (old.type === 'rows' && next.type === 'rows') {
    // The rows each side stores, by its site's week (a changed week can change the workdays). The order is presentation.
    const [before, after] = [rowKeysOf(old, sides.weeks[0]), rowKeysOf(next, sides.weeks[1])]
    // A removed row is stored data, like a removed field: a migration file names it under `remove` (`brick.field.row`),
    // and the release removes the row from every stored entry (releaseData). Without that line it is refused, so a
    // changed week or row list never drops stored values unasked.
    for (const row of before) {
      if (after.includes(row)) continue
      const path = `${at}.${row}`
      const id = sides.model.removed.get(path)
      if (id !== undefined) ok(at, 'removed', msg('diff.removed', { path, id }))
      else no(at, 'rowRemoved', msg('diff.rowRemoved', { at, row }), msg('diff.fix.removeRow', { line: `\`remove: ['${path}']\`` }), migrationSnippet(`remove-${path}`, [`remove: ['${path}'],`]))
    }
    // An added row is a new value in every stored entry, like a new required field (diffFields): the release fills it
    // from the columns' defaults (releaseData), or it is refused.
    for (const row of after) {
      if (before.includes(row)) continue
      if (rowDefaults(next.of)) ok(at, 'rowAdded', msg('diff.rowAdded', { at, row }))
      else no(at, 'rowWithoutDefault', msg('diff.rowWithoutDefault', { at, row }), fx('rowDefaults'))
    }
    if (stableJson(old.rows as Json) !== stableJson(next.rows as Json) && before.every((row) => after.includes(row)) && after.every((row) => before.includes(row))) ok(at, 'text', msg('diff.textChanged'))
    diffFields(at, old.of, next.of, ok, no, sides)
  }
}

/**
 * `showWhen` also says when a required field is asked for. Every stored entry stays valid unless a required field that
 * was hidden somewhere now has another condition or none.
 */
function diffShowWhen(at: string, old: Field, next: Field, ok: Report, no: Report, model: Model) {
  const [before, after] = [old.showWhen, next.showWhen]
  const followed = before && after && followsRename(at, before.field, after.field, model) ? { ...before, field: after.field } : before
  if (stableJson(followed ?? null) === stableJson(after ?? null)) return
  if (before && !old.optional && !next.optional) no(at, 'showWhenChanged', msg('diff.propChanged', { at, prop: 'showWhen' }))
  else ok(at, 'showWhen', msg('diff.valueChanged', { name: 'showWhen' }))
}

/** `before` names a root field that a new migration renames to `after`; `at` is a root field of the same brick. */
function followsRename(at: string, before: unknown, after: unknown, model: Model): boolean {
  const [brick, , deeper] = at.split('.')
  return deeper === undefined && typeof before === 'string' && model.renamed.get(`${brick}.${before}`)?.to === after
}

// Rejections whose fix is to keep the definition, not to move to a new field.
const FIXED_DEFINITION = new Set(['unknownChange', 'retiredFieldChanged', 'unretired'])

// The snippets are code, so they stay English in every locale. `YYYY-MM-DD` is for the author to fill in.
function migrationSnippet(name: string, body: string[]): string {
  return [
    `// migrations/YYYY-MM-DD-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ts`,
    "import { defineMigration } from '@lupinum/ginko'",
    '',
    'export default defineMigration({',
    ...body.map((line) => `  ${line}`),
    '})',
  ].join('\n')
}

/** Remove or rename `brick.name`; with `next`, first move its values into a new field with that definition. */
function replaceSnippet(brick: string, name: string, old: Field, next?: Field): string {
  const path = `${brick}.${name}`
  if (!next) {
    return [
      `// Keep “${name}” in bricks.${brick}.fields as it is in production, or remove it (or rename it) in a migration file:`,
      migrationSnippet(`remove-${path}`, [`remove: ['${path}'], // or rename: { '${path}': '<new key>' }`]),
    ].join('\n')
  }
  const fresh = `${name}2`
  return [
    `// To change it: keep “${name}” in bricks.${brick}.fields as it is in production, add the new definition as “${fresh}” (any new key)`,
    `// and fill it in a migration file. Once the pages read “${fresh}”, remove “${name}” in a later one.`,
    migrationSnippet(`fill-${brick}-${fresh}`, [`fill: { '${brick}.${fresh}': (entry) => entry.${name} },${old.type === next.type ? '' : ` // convert ${old.type} to ${next.type}`}`]),
  ].join('\n')
}

function fillSnippet(brick: string, name: string): string {
  return ['// Or fill it once for every stored entry:', migrationSnippet(`fill-${brick}-${name}`, [`fill: { '${brick}.${name}': (entry) => … },`])].join('\n')
}

function removeBrickSnippet(key: string): string {
  return [`// Keep the brick “${key}” in bricks as it is in production, or remove it and its entries for good:`, migrationSnippet(`remove-${key}`, [`remove: ['${key}'],`])].join('\n')
}
