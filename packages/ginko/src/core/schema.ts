import { effectiveMax, effectiveMin, effectiveProfile, isTable, isTranslatable, MAX_CENTS, rowKeysOf } from './fields.ts'
import { isCurrency, isLocale, labelProblem, MAX_LOCALES } from './labels.ts'
import { sha256, stableJson } from './sha256.ts'
import { formatMb, limitOf } from './uploads.ts'
import { DAY_KEYS } from './time.ts'
import { CALENDAR_NAMES, holidaysOf, STORED_HOLIDAYS } from './holidays.ts'
import { registryProblems, type ComponentDef, type ComponentRegistry } from './components.ts'
import { factComponent, factProblem, FACT_TAG } from './facts.ts'
import { MARKDOWN_PROFILES, profileCovers } from './markdown.ts'
import type { Migration, SiteInput } from './site.ts'
import { isPrefillToken, LISTING_DETAIL_TYPES, LISTING_TITLE_TYPES, PREFILL_TOKENS, SCHEMA_FORMAT, type Brick, type CollectionBrick, type Currency, type Field, type Fields, type Json, type Label, type Locale, type MigrationDescriptor, type Schema, type Task } from './types.ts'
import { coreMessage } from './messages.ts'
import { aspectProblems } from './frames.ts'
import { checkValue } from './validate.ts'
import { changeRefusal } from './changes.ts'
import type { RuleField, StatusRules } from './status.ts'
import { messagesOf, mp, type ModelProblem } from './model-problems.ts'

// Keys that would resolve to Object.prototype members in plain-object lookups, plus `prototype`.
const RESERVED_KEYS = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype'])
/** `$page.<key>` and `$file.<id>` in Markdown texts (links.ts, file-refs.ts): no brick may take these names. */
const LINK_HEADS = new Set(['page', 'file'])
// A path that could leave the site or name a query or fragment instead of a page.
const UNSAFE_PATH = /\.\.|\/\/|[?#]/

// The serialized schema grammar. Unknown properties are rejected here and in diffSchema (deny by default).
export const SCHEMA_KEYS = new Set(['format', 'site', 'name', 'url', 'timeZone', 'locales', 'languages', 'currency', 'week', 'holidays', 'pages', 'bricks', 'migrations', 'retired', 'components', 'roles', 'agents'])
export const COMPONENT_KEYS = new Set(['kind', 'label', 'describe', 'props', 'slots', 'children', 'parents', 'editor', 'open'])
// `drafts` is no option since 0.13 (every collection keeps changes until they are published), but schemas released
// before carry it: it stays known, so they still pass checkSchema and diffSchema, and nothing reads it.
/** How diffSchema treats a changed option: `rule` by its own lines, `allowed` one line (no stored value changes), `silent` none. */
export type OptionDiff = 'rule' | 'allowed' | 'silent'
type KeyOf<T> = T extends unknown ? keyof T : never
/** Every option of a brick. A new option does not compile without an entry here, which says how the diff treats it. */
export const BRICK_OPTIONS: Record<KeyOf<Brick> | 'drafts', OptionDiff> = {
  pos: 'silent', drafts: 'silent', source: 'allowed', body: 'allowed',
  kind: 'rule', label: 'rule', describe: 'rule', fields: 'rule', preview: 'rule', layout: 'rule', tasks: 'rule', max: 'rule', order: 'rule', listing: 'rule', tree: 'rule', route: 'rule', showUntil: 'rule', untranslated: 'rule', publishedOn: 'rule', repeats: 'rule', timeline: 'rule', status: 'rule', retired: 'rule',
}
export const BRICK_KEYS = new Set(Object.keys(BRICK_OPTIONS))
/** `planned` was a brick key before dated changes (D129): checkSchema tells a schema that still has it how to move. */
const BRICK_KEYS_AND_PLANNED = new Set([...BRICK_KEYS, 'planned', 'plans'])
/** Every option of a field, like `BRICK_OPTIONS`. */
export const FIELD_OPTIONS: Record<KeyOf<Field>, OptionDiff> = {
  pos: 'silent', askAgainWhen: 'allowed', aspect: 'allowed',
  type: 'rule', label: 'rule', hint: 'rule', unit: 'rule', optional: 'rule', default: 'rule', translate: 'rule', retired: 'rule', max: 'rule', min: 'rule', step: 'rule', format: 'rule', currency: 'rule', from: 'rule', accept: 'rule', maxBytes: 'rule', options: 'rule', of: 'rule', itemLabel: 'rule', unique: 'rule', rows: 'rule', profile: 'rule', to: 'rule', multiple: 'rule', showWhen: 'rule', group: 'rule', after: 'rule',
}
export const FIELD_KEYS = new Set(Object.keys(FIELD_OPTIONS))

export const SCHEMA_LIMITS = { bytes: 256 * 1024, bricks: 30, fieldsPerBrick: 60 } as const

/**
 * Plain JSON for the platform: the site file plus the migration files (`migrations/<id>.ts`, by id), whose functions
 * become fingerprints. A value JSON cannot hold (function, Symbol, BigInt, undefined in a field, NaN, a cycle) is
 * not dropped silently: it is replaced by a `{ $lost }` marker, which checkSchema reports with its path.
 */
export function serializeSchema(site: SiteInput, migrations: Readonly<Record<string, Migration>> = {}): Schema {
  // fromEntries creates own properties, so a key such as `__proto__` stays visible to checkSchema.
  const bricks = Object.fromEntries(Object.entries(site.bricks).map(([key, brick], pos) => {
    const fields: Fields = Object.fromEntries(Object.entries(brick.fields).map(([name, input]) => [name, storedField(input, site.locales)]))
    const tasks = brick.tasks?.map((task) => {
      const prefill = 'prefill' in task && task.prefill ? { prefill: storedPrefill(task.prefill, brick.fields, site.locales) } : {}
      // Fixed values are stored like a prefill; a token is not resolved in them (the check refuses it as a value).
      const set = 'set' in task && task.set ? { set: storedPrefill(task.set, brick.fields, site.locales) } : {}
      return { ...task, ...prefill, ...set }
    })
    // A config written for 0.12 or older may still say `drafts`: the new schema leaves it out (BRICK_KEYS).
    const { drafts: _drafts, ...rest } = brick as typeof brick & { drafts?: unknown }
    return [key, { ...rest, pos, fields: positioned(fields), ...(tasks ? { tasks } : {}) }]
  }))
  return plain({
    format: SCHEMA_FORMAT,
    site: site.site,
    name: site.name,
    url: site.url,
    timeZone: site.timeZone,
    locales: [...site.locales],
    // The language tag per locale ("de-AT"), so the platform and the Studio format values (facts) as the site does.
    ...(site.languages && Object.keys(site.languages).length ? { languages: { ...site.languages } } : {}),
    currency: site.currency,
    // As the site states it; the server, the Studio and the site all read `schema.week`.
    week: site.week,
    // Resolved once, so the server and the Studio never run the site's code to know its holidays.
    ...withHolidays(site),
    pages: Object.fromEntries(Object.entries(site.pages).map(([key, page]) => [key, typeof page === 'string' ? { [site.locales[0]]: page } : page])),
    bricks,
    migrations: migrationDescriptors(migrations),
    ...withComponents(site),
    // Both lists of every role are stored, so no reader guesses a missing one.
    ...(site.roles && Object.keys(site.roles).length
      ? { roles: Object.fromEntries(Object.entries(site.roles).map(([key, role]) => [key, { label: role.label, alone: [...(role.alone ?? [])], withYes: [...(role.withYes ?? [])] }])) }
      : {}),
  }, [], []) as Schema
}

/**
 * `{ components }`: the site's registry plus the fact component of `facts` (facts.ts). Nothing when the site has
 * neither, so a schema without components stays as it was. Facts with problems are left out here; checkSite names them.
 */
function withComponents(site: SiteInput): { components?: ComponentRegistry } {
  const facts = (site.facts ?? []).filter((path) => factProblem(path, site.bricks) === undefined)
  // Without components of its own the site's texts stay open: the fact component alone makes none of their tags unknown.
  const fact = (): ComponentDef => ({ ...factComponent(facts, site.bricks), ...(site.components === undefined ? { open: true as const } : {}) })
  const registry = facts.length && !Object.hasOwn(site.components ?? {}, FACT_TAG) ? { ...site.components, [FACT_TAG]: fact() } : site.components
  return registry ? { components: storedComponents(registry, site.locales) } : {}
}

/** `{ holidays }` when the config sets `calendar` or `country`; nothing otherwise, so a 0.4 schema stays as it was. */
function withHolidays(site: SiteInput): { holidays?: NonNullable<Schema['holidays']> } {
  const holidays = holidaysOf(site)
  return holidays === undefined ? {} : { holidays }
}

// Defaults and prefills are written in the input form (`f.text('Name', { default: 'Linde' })`) and stored in the
// stored form, here and nowhere else: the validator, the diff and the platform only see the stored form.

/** `field` with its `default` (and the defaults of list columns) in the stored form, keys in their order; see `storedValue`. */
function storedField(field: Field, locales: readonly Locale[]): Field {
  return Object.fromEntries(Object.entries(field).flatMap(([key, value]) => {
    if (key === 'of' && isTable(field)) return [[key, Object.fromEntries(Object.entries(field.of).map(([name, column]) => [name, storedField(column, locales)]))]]
    if (key !== 'default' || value === undefined) return [[key, value]]
    const stored = storedValue(field, value as Json, locales)
    return stored === undefined ? [] : [[key, stored]]
  })) as Field
}

/** Component props with their defaults in the stored form, like brick fields. A malformed `props` stays for checkSchema to report. */
function storedComponents(registry: ComponentRegistry, locales: readonly Locale[]): ComponentRegistry {
  return Object.fromEntries(Object.entries(registry).map(([tag, def]) => {
    if (!def || typeof def.props !== 'object' || def.props === null) return [tag, def]
    return [tag, { ...def, props: Object.fromEntries(Object.entries(def.props).map(([name, prop]) => [name, storedField(prop, locales)])) }]
  }))
}

function storedPrefill(prefill: Readonly<Record<string, Json | undefined>>, fields: Fields, locales: readonly Locale[]): Record<string, Json> {
  const out: Record<string, Json> = {}
  for (const [name, input] of Object.entries(prefill)) {
    if (input === undefined) continue
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    // Tokens stay; the platform resolves them when the task opens. Any other text is a value like a default.
    const value = field && !isPrefillToken(input) ? storedValue(field, input, locales) : input
    if (value !== undefined) out[name] = value
  }
  return out
}

/**
 * A config value in the stored form: the plain text of a translatable field is the main language's text, and texts
 * per language keep only the site's locales (a preset writes `{ de, en }` for every site). `undefined` when no text
 * in the main language is left: such a default or prefill was written for other sites and is left out, as if it had
 * none. The rule must not depend on the site's other locales, or a preset's `{ de, en }` would fail the schema check
 * on a site with the locales `fr`, `de`, `en`.
 */
function storedValue(field: Field, value: Json, locales: readonly Locale[]): Json | undefined {
  if (isTranslatable(field)) {
    if (typeof value === 'string') return { [locales[0]!]: value }
    // Anything but one text per language stays as it is, so the schema check reports it.
    if (!isRecord(value) || Object.values(value).some((text) => typeof text !== 'string')) return value
    const kept = Object.fromEntries(Object.entries(value).filter(([locale]) => locales.includes(locale)))
    return Object.hasOwn(kept, locales[0]!) ? kept : undefined
  }
  if (!isTable(field)) return value
  const storedRow = (row: Json): Json | undefined => {
    if (!isRecord(row)) return row
    const stored: Record<string, Json> = {}
    for (const [name, cell] of Object.entries(row)) {
      const column = Object.hasOwn(field.of, name) ? field.of[name] : undefined
      const v = column ? storedValue(column, cell, locales) : cell
      if (v === undefined) return undefined
      stored[name] = v
    }
    return stored
  }
  // A list's rows in order; a rows field's rows by key. Anything else stays as it is, so the schema check reports it.
  const entries: [string, Json][] | undefined = field.type === 'list' ? (Array.isArray(value) ? value.map((row, i) => [String(i), row]) : undefined) : isRecord(value) ? Object.entries(value) : undefined
  if (!entries) return value
  const rows: [string, Json][] = []
  for (const [key, row] of entries) {
    const stored = storedRow(row)
    if (stored === undefined) return undefined
    rows.push([key, stored])
  }
  return field.type === 'list' ? rows.map(([, row]) => row) : Object.fromEntries(rows)
}

const isRecord = (value: Json): value is { [key: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value)

const LOST = '$lost'

/** Copy as plain JSON data. Anything JSON would drop or change is replaced by `{ $lost: <what> }`. */
function plain(value: unknown, path: string[], ancestors: unknown[]): unknown {
  switch (typeof value) {
    case 'string': case 'boolean': return value
    case 'number': return Number.isFinite(value) ? value : { [LOST]: String(value) }
    case 'bigint': return { [LOST]: 'a BigInt' }
    case 'symbol': return { [LOST]: 'a symbol' }
    case 'function': return { [LOST]: 'a function' }
    case 'undefined': return { [LOST]: 'undefined' }
  }
  if (value === null) return null
  if (ancestors.includes(value)) return { [LOST]: 'a circular structure' }
  ancestors.push(value)
  try {
    if (Array.isArray(value)) return value.map((item, i) => plain(item, [...path, String(i)], ancestors))
    const record = value as Record<string, unknown>
    // `undefined` is dropped like an absent property, except inside a field definition where it can hide a mistake.
    const keep = (key: string) => record[key] !== undefined || (path[0] === 'bricks' && path[2] === 'fields' && path.length >= 4)
    return Object.fromEntries(Object.keys(record).filter(keep).map((key) => [key, plain(record[key], [...path, key], ancestors)]))
  } finally {
    ancestors.pop()
  }
}

/** `bricks.menu.fields.price.default` → `menu.price.default`, like the other problem paths. */
function displayPath(path: string[]): string {
  return path.join('.').replace(/^bricks\./, '').replace(/\.fields\./, '.').replace(/\.of\./g, '.')
}

/** Problems for every `{ $lost }` marker in a schema, with the path of the value. */
function lostValues(value: unknown, path: string[]): ModelProblem[] {
  if (typeof value !== 'object' || value === null) return []
  if (!Array.isArray(value) && Object.hasOwn(value, LOST)) {
    return [mp('invalidValue', `${displayPath(path)}: ${String((value as Record<string, unknown>)[LOST])} cannot be stored (allowed: text, numbers, booleans, lists and objects).`)]
  }
  return Object.keys(value).flatMap((key) => lostValues((value as Record<string, unknown>)[key], [...path, key]))
}

/** Fields with their config position, list columns too (stored objects lose key order). */
function positioned(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).map(([name, field], pos) => [name, isTable(field) ? { ...field, pos, of: positioned(field.of) } : { ...field, pos }]))
}

/** The reference fields of a brick, also those in list rows and rows fields, with their paths (`team.members.person`). */
function refsOf(fields: Fields, at: string): [string, Extract<Field, { type: 'ref' }>][] {
  return Object.entries(fields).flatMap(([name, field]): [string, Extract<Field, { type: 'ref' }>][] =>
    field.type === 'ref' ? [[`${at}.${name}`, field]] : isTable(field) ? refsOf(field.of, `${at}.${name}`) : [])
}

/**
 * The schema the platform stores: without file bricks, which only the site's build reads (CONTENT.md). A role item on
 * such a brick (`brick` or `brick.task`) is left out with it: it does nothing until the brick is in the Studio, like a
 * task of a file brick (review R1). The role stays, also with no item left; `checkSite` on the whole model still
 * refuses an item that names no brick.
 */
export function platformSchema(schema: Schema): Schema {
  const inFiles = (item: string) => schema.bricks[item.split('.')[0]!]?.source === 'files'
  const kept = (items: readonly string[]) => items.filter((item) => !inFiles(item))
  const roles = schema.roles && Object.fromEntries(Object.entries(schema.roles).map(([key, role]) => [key, { ...role, alone: kept(role.alone), withYes: kept(role.withYes) }]))
  return { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).filter(([, brick]) => brick.source !== 'files')), ...(roles ? { roles } : {}) }
}

/** Entries of bricks or fields in config order (`pos`), for anything that shows them in sequence. */
export function ordered<T extends { pos?: number }>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a, x], [b, y]) => (x.pos ?? Number.MAX_SAFE_INTEGER) - (y.pos ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b))
}

/**
 * A staff member's rights (`brick.task` grants, SPEC 2.7) by area: the live bricks in schema order, each with the
 * labels of its granted tasks in task order. A grant whose brick or task is gone or retired grants nothing and is
 * left out. The one reading of grants for the Team page, the invite mail and the invite page.
 */
export function grantGroups(schema: Pick<Schema, 'bricks'>, grants: readonly string[]): { brick: string; label: Label; tasks: Label[] }[] {
  const held = new Set(grants)
  return ordered(schema.bricks)
    .filter(([, brick]) => !brick.retired)
    .map(([key, brick]) => ({ brick: key, label: brick.label, tasks: (brick.tasks ?? []).filter((task) => held.has(`${key}.${task.id}`)).map((task) => task.label) }))
    .filter((group) => group.tasks.length > 0)
}

/** The keys of the roles every site has; a site's own role may not take them. */
const FIXED_ROLES = new Set(['owner', 'admin', 'staff'])

/**
 * The tasks a role gives (`held`, as `brick.task`, live bricks in schema order, tasks in task order) and the part of
 * them that waits for a yes (`withYes`). A `brick.task` item wins over its brick's item, in both directions; a brick
 * item covers every task of the brick, also one added later. Fail closed: a key the model has no role for (also
 * `owner`, or the old `staff`), a retired brick or an item that no longer resolves gives nothing. The one reading of
 * roles for the server, the Studio, `ginko check` and the upgrade.
 */
export function roleTasks(schema: Pick<Schema, 'bricks' | 'roles'>, key: string): { held: string[]; withYes: string[] } {
  const role = schema.roles && Object.hasOwn(schema.roles, key) ? schema.roles[key] : undefined
  if (!role) return { held: [], withYes: [] }
  const alone = new Set(role.alone)
  const yes = new Set(role.withYes)
  const held: string[] = []
  const withYes: string[] = []
  for (const [brickKey, brick] of ordered(schema.bricks)) {
    if (brick.retired) continue
    for (const task of brick.tasks ?? []) {
      const ref = `${brickKey}.${task.id}`
      const place = yes.has(ref) ? 'yes' : alone.has(ref) ? 'alone' : yes.has(brickKey) ? 'yes' : alone.has(brickKey) ? 'alone' : undefined
      if (!place) continue
      held.push(ref)
      if (place === 'yes') withYes.push(ref)
    }
  }
  return { held, withYes }
}

/**
 * What a role may do, as the screens and the invitation mail say it: the role's tasks that go out alone and those that
 * wait for an owner's yes, each grouped by area as `grantGroups` groups them. Built from `roleTasks`, so the words
 * cannot differ from the rule; a key the model has no role for gives two empty lists.
 */
export function roleSummary(schema: Pick<Schema, 'bricks' | 'roles'>, key: string): { alone: ReturnType<typeof grantGroups>; withYes: ReturnType<typeof grantGroups> } {
  const { held, withYes } = roleTasks(schema, key)
  const waits = new Set(withYes)
  return { alone: grantGroups(schema, held.filter((ref) => !waits.has(ref))), withYes: grantGroups(schema, withYes) }
}

/** Problems of `roles` in a stored model: keys, labels, and every item naming a live brick or one of its tasks. */
function roleProblems(schema: Schema, main: string): ModelProblem[] {
  const roles: unknown = schema.roles
  if (roles === undefined) return []
  if (typeof roles !== 'object' || roles === null || Array.isArray(roles)) return [mp('invalidShape', 'roles must be an object.')]
  const problems: ModelProblem[] = []
  for (const [key, role] of Object.entries(roles as Record<string, unknown>)) {
    if (FIXED_ROLES.has(key)) { problems.push(mp('reserved', `roles: “${key}” is a fixed role; choose another key.`)); continue }
    if (!/^[a-z][a-zA-Z0-9]{0,40}$/.test(key) || RESERVED_KEYS.has(key)) { problems.push(mp('invalidValue', `Invalid role name “${key}”.`)); continue }
    if (typeof role !== 'object' || role === null || Array.isArray(role)) { problems.push(mp('invalidShape', `roles.${key} must be an object.`)); continue }
    for (const k of Object.keys(role)) if (!['label', 'alone', 'withYes'].includes(k)) problems.push(mp('unknownKey', `roles.${key}: unknown property “${k}”.`))
    const label = labelProblem(`roles.${key}.label`, (role as { label?: unknown }).label, main)
    if (label) problems.push(label)
    const lists: Record<string, string[]> = {}
    for (const list of ['alone', 'withYes'] as const) {
      const items: unknown = (role as Record<string, unknown>)[list]
      if (!Array.isArray(items) || items.some((item) => typeof item !== 'string')) { problems.push(mp('invalidShape', `roles.${key}.${list} must be a list of “brick” or “brick.task”.`)); continue }
      lists[list] = items
      const seen = new Set<string>()
      for (const item of items as string[]) {
        if (seen.has(item)) { problems.push(mp('duplicate', `roles.${key}.${list}: “${item}” is listed twice.`)); continue }
        seen.add(item)
        const problem = itemProblem(schema, item)
        if (problem) problems.push({ ...problem, message: `roles.${key}.${list}: ${problem.message}` })
      }
    }
    for (const item of new Set(lists.alone ?? [])) if ((lists.withYes ?? []).includes(item)) problems.push(mp('duplicate', `roles.${key}: “${item}” is in alone and in withYes; keep it in one list.`))
  }
  return problems
}

/** Why a role item names nothing live, or undefined when it names a brick or one of its tasks. */
function itemProblem(schema: Schema, item: string): ModelProblem | undefined {
  const parts = item.split('.')
  if (parts.length > 2 || parts.some((part) => part === '')) return mp('invalidShape', `“${item}” is neither a brick nor a task (write “brick” or “brick.task”).`)
  const [brickKey, taskId] = parts as [string, string | undefined]
  const brick = Object.hasOwn(schema.bricks, brickKey) ? schema.bricks[brickKey] : undefined
  if (!brick) return mp('unknownName', `“${item}” names no brick.`)
  if (brick.retired) return mp('notAllowedHere', `“${item}” names a retired brick.`)
  if (taskId !== undefined && !(brick.tasks ?? []).some((task) => task.id === taskId)) return mp('unknownName', `“${item}” names no task of the brick “${brickKey}”.`)
  // Staff do nothing in a brick without tasks (`authorize`), so the item would read as a right that is not there (ruling 17).
  if (taskId === undefined && !brick.tasks?.length) return mp('notAllowedHere', `“${item}” has no task, so the role gets nothing there; give the brick a task, or remove the item.`)
  return undefined
}

/** Exact source text: a changed literal inside the function must change the fingerprint. */
export function migrationFingerprint(brick: string, field: string, compute: (...args: never[]) => unknown): string {
  return sha256(`${brick}\n${field}\n${compute.toString()}`)
}

/** `keepOld` of a migration file that leaves it out, and the largest allowed value (days). */
export const KEEP_OLD = { days: 30, max: 365 } as const

/** The stored form of the migration files, in id order (the order a release applies them in). */
export function migrationDescriptors(migrations: Readonly<Record<string, Migration>>): MigrationDescriptor[] {
  return Object.keys(migrations).sort().map((id) => {
    const m = migrations[id]!
    return {
      id,
      rename: Object.entries(m.rename ?? {}).map(([from, to]) => ({ from, to })),
      remove: [...(m.remove ?? [])],
      fill: Object.entries(m.fill ?? {}).map(([path, compute]) => {
        // A deeper path keeps its rest in `field`, so checkSchema refuses it instead of filling the whole field.
        const [brick = '', ...rest] = path.split('.')
        const field = rest.join('.')
        // A fill that is no function gets no fingerprint; checkSchema names it.
        return { brick, field, fingerprint: typeof compute === 'function' ? migrationFingerprint(brick, field, compute) : '' }
      }),
      keepOld: m.keepOld ?? KEEP_OLD.days,
    }
  })
}

export function mainLocale(schema: Pick<Schema, 'locales'>): Locale {
  return schema.locales[0]!
}

/** For a task that still says `needsApproval` (written or stored): the roles say what waits for a yes now (slice 2). */
export const NEEDS_APPROVAL_GONE = 'needsApproval is gone: whether a task waits for a yes comes from the roles. Remove needsApproval and list the task under withYes of a role in studio.roles.'
const AGENTS_REVIEW_GONE = 'agents.review is gone: each assistant key has its own switch in the Studio, and a new key waits for a yes. Remove agents.review.'

// The top-level keys of a site config, typed against `SiteInput`: a new or renamed key fails the type check here.
const SITE_KEYS = {
  site: true, name: true, url: true, platform: true, timeZone: true, locales: true, languages: true, week: true, currency: true,
  pages: true, bricks: true, linkCheck: true, redirects: true, feeds: true, seo: true, agents: true, components: true,
  country: true, calendar: true, facts: true, roles: true,
} satisfies Record<keyof SiteInput, true>

/** For a site file or a stored model that still states `retired` (D4): the model changes in migration files now. */
export const RETIRED_GONE = 'retired is no longer part of the site file. Delete the field or brick there and name it under remove, or rename, in a file in migrations/. See "Change the model".'
/** For a site file that still states `migrations`: each one is a file in migrations/ now. */
export const MIGRATIONS_GONE = 'migrations is no longer part of the site file. Write each migration as a file in migrations/ beside ginko.config.ts, with defineMigration. See "Change the model".'
/** The keys as `defineSite` takes them: `site`, `platform` and `roles` are written in `studio`, and three keys are not stored. */
const WRITTEN_KEYS = [...Object.keys(SITE_KEYS).filter((key) => !['site', 'platform', 'roles'].includes(key)), 'entries', 'studio', 'texts']
const GONE_KEYS: Record<string, string> = { retired: RETIRED_GONE, migrations: MIGRATIONS_GONE }

/**
 * Problems of a site config: those of its schema, plus the options that stay out of the schema (`country`, `calendar`).
 * The Nuxt build, `ginko check` and `ginko release` run it; the platform checks only the schema (checkSchema).
 * `rules`: the status rules the caller knows (`statusRules` of `@lupinum/ginko/patterns`). `schema` is the site's
 * serialized schema, passed by callers that already have it.
 */
export function checkSite(site: SiteInput, rules: StatusRules, given?: Schema): string[] {
  return messagesOf(siteProblems(site, rules, given))
}

/** `checkSite` with the code of each problem (`model.<class>`), for `ginko check`'s records. */
export function siteProblems(site: SiteInput, rules: StatusRules, given?: Schema): ModelProblem[] {
  // The languages and the time zone have no default (design V2 5.4), and nothing else can be checked without them.
  const missing = [
    ...(!Array.isArray(site.locales) || site.locales.length === 0 ? [mp('missing', MISSING_LOCALES)] : []),
    ...(site.timeZone === undefined ? [mp('missing', MISSING_TIME_ZONE)] : []),
  ]
  if (missing.length) return missing
  const schema = given ?? serializeSchema(site)
  // A typo in a top-level key (`redirect`) would otherwise change nothing, silently.
  const problems = Object.keys(site).filter((key) => !Object.hasOwn(SITE_KEYS, key))
    .map((key) => (Object.hasOwn(GONE_KEYS, key) ? mp('oldForm', GONE_KEYS[key]!) : mp('unknownKey', `Unknown key “${key}”. Known keys: ${WRITTEN_KEYS.join(', ')}.`)))
  // The switch moved to each assistant key (D145): a site file that still sets it would expect a review nobody does.
  if ((site.agents as { review?: unknown } | undefined)?.review !== undefined) problems.push(mp('oldForm', AGENTS_REVIEW_GONE))
  if (site.country !== undefined && !/^[A-Z]{2}$/.test(String(site.country))) problems.push(mp('invalidValue', `country: invalid country “${String(site.country)}” (expected an ISO 3166-1 code such as “AT” or “DE”).`))
  if (site.calendar !== undefined && typeof site.calendar !== 'function' && !CALENDAR_NAMES.includes(site.calendar)) {
    problems.push(mp('unknownName', `calendar: unknown calendar “${String(site.calendar)}” (expected AT, DE, SG, none or a function (year) => holidays).`))
  }
  if (site.platform !== undefined && !isPlatformAddress(site.platform)) {
    problems.push(mp('invalidValue', `platform: invalid address “${String(site.platform)}” (expected the Studio's https:// origin, such as “https://cms.example.com”; http:// only for localhost).`))
  }
  // The share cards' brand colour; any other format would draw them grey without a word.
  const color = site.seo?.color
  if (color !== undefined && !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) problems.push(mp('invalidValue', `seo.color: invalid colour “${String(color)}” (expected “#rrggbb” or “#rgb”).`))
  // `feeds` is never stored: only `defineSite` resolves it (addresses with the prefix, the brick's `feed`). A site config
  // written without it would otherwise lose its feeds, silently.
  for (const [key, feed] of Object.entries(site.feeds ?? {})) {
    if (typeof feed?.paths !== 'object' || typeof feed.title !== 'string' || typeof feed.date !== 'string') problems.push(mp('invalidShape', `feeds.${key}: write \`feeds\` in defineSite of @lupinum/ginko, which resolves it; a site config without defineSite has no feeds.`))
  }
  // A key that names no page would keep nothing out of search, silently.
  for (const key of site.seo?.noindex ?? []) if (!Object.hasOwn(site.pages, key)) problems.push(mp('unknownName', `seo.noindex: “${key}” is not a key of pages.`))
  if (site.facts !== undefined) {
    if (!Array.isArray(site.facts)) problems.push(mp('invalidShape', 'facts must be a list of “brick.field” paths.'))
    else {
      for (const path of site.facts) {
        const problem = factProblem(String(path), site.bricks)
        if (problem) problems.push(problem)
      }
      if (new Set(site.facts).size !== site.facts.length) problems.push(mp('duplicate', 'facts: a path is listed twice.'))
      if (site.facts.length && Object.hasOwn(site.components ?? {}, FACT_TAG)) problems.push(mp('reserved', `components: “${FACT_TAG}” is the component of facts; rename the site's own component.`))
      if (site.facts.length > 50) problems.push(mp('limit', 'facts: at most 50.'))
    }
  }
  // A rename or fill names a brick of the site file: with a typo it would otherwise do nothing, silently. A removal may
  // name a brick that is gone. Here and not in checkSchema: the platform's schema has no bricks in files.
  for (const m of Array.isArray(schema.migrations) ? schema.migrations : []) {
    const paths = [...(m.rename ?? []).map((r) => ['rename', r.from] as const), ...(m.fill ?? []).map((f) => ['fill', `${f.brick}.${f.field}`] as const)]
    for (const [key, path] of paths) {
      const brick = String(path).split('.')[0]!
      if (!Object.hasOwn(schema.bricks, brick)) problems.push(mp('unknownName', `migrations/${m.id}.ts: ${key} “${path}” names the brick “${brick}”, which the site file does not have. Check the name, or delete the file if a release applied it before the brick went.`))
    }
  }
  return [...problems, ...schemaCheck(schema, rules)]
}

/**
 * Structural problems of a schema itself (not of content). Empty when usable. The platform gets
 * schemas from the network (release, devPush), so any value is a problem list, never a crash. `rules`: the status
 * rules the caller knows; a status that names another rule is a problem.
 */
export function checkSchema(schema: unknown, rules: StatusRules): string[] {
  return messagesOf(schemaCheck(schema, rules))
}

function schemaCheck(schema: unknown, rules: StatusRules): ModelProblem[] {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return [mp('invalidShape', 'The schema is not an object.')]
  // Every other rule belongs to one form; a schema of another form would get a list of problems that are not its own.
  const format = (schema as { format?: unknown }).format
  if (format === undefined) return [mp('oldForm', `The schema has no format number, so it was written by a Ginko older than this one. Update @lupinum/ginko in the site to the version of the platform (format ${SCHEMA_FORMAT}) and release again.`)]
  if (format !== SCHEMA_FORMAT) return [mp('invalidValue', `The schema has format ${JSON.stringify(format)}, and this Ginko reads format ${SCHEMA_FORMAT} only. Use the same version of Ginko in the site and on the platform.`)]
  try {
    return schemaProblems(schema as Schema, rules)
  } catch {
    return [mp('invalidShape', 'The schema has an invalid structure.')]
  }
}

function schemaProblems(schema: Schema, rules: StatusRules): ModelProblem[] {
  // Values that never made it into the schema: every other check would only repeat the damage.
  const lost = lostValues(schema, [])
  if (lost.length) return lost
  const problems: ModelProblem[] = []
  let retiredSeen = false
  const unknown = (path: string, value: object, keys: Set<string>) => {
    for (const k of Object.keys(value)) if (!keys.has(k)) problems.push(mp('unknownKey', `${path}: unknown property “${k}”.`))
  }
  unknown('Schema', schema, SCHEMA_KEYS)
  const main = schema.locales[0] ?? ''
  const pushLabel = (path: string, label: unknown) => { const p = labelProblem(path, label, main); if (p) problems.push(p) }
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(schema.site)) problems.push(mp('invalidValue', `Invalid site name “${schema.site}”.`))
  if (schema.locales.length === 0) problems.push(mp('missing', 'Locales are missing. Add at least one locale to `locales`.'))
  if (schema.locales.length > MAX_LOCALES) problems.push(mp('limit', `Too many locales (at most ${MAX_LOCALES}).`))
  // Locales are the keys of the stored content: any canonical language tag, e.g. `es`, `pt-BR`, `zh-Hant`.
  for (const locale of schema.locales) if (!isLocale(locale)) problems.push(mp('invalidValue', `Invalid locale “${String(locale)}” (expected a canonical language code such as “es”, “pt-BR” or “zh-Hant”).`))
  if (schema.languages !== undefined) {
    if (typeof schema.languages !== 'object' || schema.languages === null || Array.isArray(schema.languages)) problems.push(mp('invalidShape', 'languages must be an object.'))
    else {
      for (const [locale, language] of Object.entries(schema.languages)) {
        if (!schema.locales.includes(locale)) problems.push(mp('unknownName', `languages: locale “${locale}” is not in locales.`))
        if (!isLocale(language)) problems.push(mp('invalidValue', `languages.${locale}: invalid language “${String(language)}” (expected a canonical language tag such as “de-AT” or “en-US”).`))
      }
    }
  }
  for (const locale of new Set(schema.locales.filter((l, i) => schema.locales.indexOf(l) !== i))) problems.push(mp('duplicate', `Locale “${locale}” is listed twice.`))
  if (!isSiteUrl(schema.url)) problems.push(mp('invalidValue', `Invalid site url “${String(schema.url)}” (expected an absolute http(s) address such as “https://linde.example”).`))
  if (schema.timeZone === undefined) problems.push(mp('missing', MISSING_TIME_ZONE))
  else if (!isTimeZone(schema.timeZone)) problems.push(mp('invalidValue', `Invalid time zone “${String(schema.timeZone)}” (expected for example “Europe/Vienna”).`))
  // Every site states its week, as its time zone: the calendar, planned weeks and rows of days read it.
  if (schema.week === undefined) problems.push(mp('missing', MISSING_WEEK))
  else if (!isWeek(schema.week)) problems.push(mp('invalidShape', `week must be { firstDay, workdays }: firstDay one of ${DAY_KEYS.join(', ')}, workdays a list of 1 to 7 different days of these, for example \`week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }\`.`))
  if (schema.holidays !== undefined && !STORED_HOLIDAYS.includes(schema.holidays)) problems.push(mp('invalidValue', `holidays must be one of ${STORED_HOLIDAYS.join(', ')}.`))
  if (!isCurrency(schema.currency)) problems.push(mp('invalidValue', `Invalid currency “${String(schema.currency)}” (expected an ISO 4217 code such as “EUR” or “JPY”).`))
  const pageOwner = new Map<string, string>()
  for (const [key, paths] of Object.entries(schema.pages)) {
    if (!/^[a-z][a-zA-Z0-9-]{0,40}$/.test(key) || RESERVED_KEYS.has(key)) problems.push(mp('invalidValue', `Invalid page name “${key}”.`))
    if (typeof paths !== 'object' || paths === null || Array.isArray(paths)) { problems.push(mp('missing', `pages.${key}: needs a path for each locale.`)); continue }
    for (const [locale, path] of Object.entries(paths)) {
      if (!schema.locales.includes(locale as Locale)) problems.push(mp('unknownName', `pages.${key}: locale “${locale}” is not in locales.`))
      if (typeof path !== 'string' || !path.startsWith('/') || UNSAFE_PATH.test(path)) { problems.push(mp('invalidValue', `pages.${key}.${locale}: page “${String(path)}” must start with “/” and must not contain “..”, “//”, “?” or “#”.`)); continue }
      const owner = pageOwner.get(`${locale}:${path}`)
      if (owner) problems.push(mp('duplicate', `pages.${key}.${locale}: page “${path}” is already used by “${owner}”.`))
      else pageOwner.set(`${locale}:${path}`, key)
    }
  }
  if (new TextEncoder().encode(JSON.stringify(schema)).byteLength > SCHEMA_LIMITS.bytes) problems.push(mp('limit', 'The schema is too large (at most 256 KiB).'))
  const brickKeys = Object.keys(schema.bricks)
  if (brickKeys.length > SCHEMA_LIMITS.bricks) problems.push(mp('limit', `Too many bricks (at most ${SCHEMA_LIMITS.bricks}).`))
  const routes = new Map<string, string>()
  for (const [key, brick] of Object.entries(schema.bricks)) {
    if (!/^[a-z][a-zA-Z0-9]{0,40}$/.test(key) || RESERVED_KEYS.has(key)) problems.push(mp('invalidValue', `Invalid brick name “${key}”.`))
    else if (LINK_HEADS.has(key)) problems.push(mp('reserved', `The brick name “${key}” is reserved: \`$${key}.…\` in a Markdown text means ${key === 'page' ? 'a page' : 'a file of the Files library'}.`))
    // A stored `planned` (before dated changes) gets its own sentence below.
    unknown(key, brick, BRICK_KEYS_AND_PLANNED)
    pushLabel(`${key}.label`, brick.label)
    if (brick.describe !== undefined) pushLabel(`${key}.describe`, brick.describe)
    if (brick.source !== undefined && brick.source !== 'files') problems.push(mp('invalidValue', `${key}: source must be “files” or missing.`))
    if (brick.source === 'files' && Object.values(brick.fields).some((fd) => isTable(fd) && Object.values(fd.of).some((c) => c.type === 'markdown'))) problems.push(mp('notAllowedHere', `${key}: in file bricks, markdown is only allowed as the text of the file, not in a list or a rows field.`))
    if (brick.body !== undefined) {
      const field = typeof brick.body === 'string' && Object.hasOwn(brick.fields, brick.body) ? brick.fields[brick.body] : undefined
      if (field?.type !== 'markdown' || field.retired) problems.push(mp('invalidValue', `${key}.body: “${String(brick.body)}” is not a markdown field of this brick.`))
    }
    if (brick.preview !== undefined) {
      const pageKeys = Object.keys(schema.pages ?? {})
      if (brick.kind === 'collection' && brick.route) problems.push(mp('notAllowedHere', `${key}.preview: the entries of “${key}” have pages of their own (route), so the preview opens them. Leave preview out.`))
      else if (typeof brick.preview !== 'string' || !Object.hasOwn(schema.pages ?? {}, brick.preview)) problems.push(mp('unknownName', `${key}.preview: “${String(brick.preview)}” is not a key of pages. Write one of ${pageKeys.length ? pageKeys.join(', ') : '(no pages yet)'}.`))
    }
    // The platform holds only platform bricks: a reference from one to a file brick finds no entry there ever.
    if (brick.source !== 'files') {
      for (const [path, ref] of refsOf(brick.fields, key)) {
        if (schema.bricks[ref.to]?.source === 'files') problems.push(mp('notAllowedHere', `${path}: points at “${ref.to}”, which comes from files; a brick on the platform can only point at platform bricks. Keep “${ref.to}” on the platform or move “${key}” to files.`))
      }
    }
    if (brick.layout !== undefined && brick.layout !== 'sections' && brick.layout !== 'tabs') problems.push(mp('invalidValue', `${key}: layout must be “sections” or “tabs”.`))
    const names = Object.keys(brick.fields)
    if (names.length > SCHEMA_LIMITS.fieldsPerBrick) problems.push(mp('limit', `${key}: too many fields.`))
    for (const [name, field] of Object.entries(brick.fields)) {
      if (!/^[a-z][a-zA-Z0-9]{0,40}$/.test(name) || name === '_id' || RESERVED_KEYS.has(name)) problems.push(mp('invalidValue', `${key}: invalid field name “${name}”.`))
      problems.push(...checkField(`${key}.${name}`, field, brick.fields, true, schema))
      if (field.retired) retiredSeen = true
    }
    problems.push(...taskIdProblems(key, brick))
    for (const task of brick.tasks ?? []) {
      pushLabel(`${key}.${task.id}.label`, task.label)
      // A prefill is checked like a default: a value the field cannot hold would start the form broken.
      for (const [name, value] of Object.entries('prefill' in task ? task.prefill ?? {} : {})) {
        const field = Object.hasOwn(brick.fields, name) ? brick.fields[name] : undefined
        const path = `${key}.${task.id}.prefill.${name}`
        const token = isPrefillToken(value)
        const week = value === '@workWeek' ? 'current' : value === '@nextWorkWeek' ? 'next' : undefined
        if (week) problems.push(mp('oldForm', `${path}: the token “${value}” is gone. Make the brick a collection with \`repeats: { every: 'week', start: '${name}', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }\` and write this task as \`{ id: '${task.id}', label, period: '${week}' }\`.`))
        else if (!field) problems.push(mp('missing', `${path}: the field is missing.`))
        else if (!token && field.type === 'date' && typeof value === 'string' && value.startsWith('@')) problems.push(mp('unknownKey', `${path}: unknown token “${value}” (known: ${PREFILL_TOKENS.join(', ')}).`))
        else if (!token) for (const p of checkValueIn(schema, field, value, path)) problems.push({ code: p.key, message: `${p.path}: ${coreMessage('en', p.key, p.params)}` })
        else if (field.type !== 'date') problems.push(mp('invalidValue', `${path}: “${value}” needs a date field.`))
      }
      if (task.kind === 'create' && task.fields !== undefined) problems.push(...createFieldsProblems(`${key}.${task.id}.fields`, task, brick))
      if (Object.hasOwn(task, 'needsApproval')) problems.push(mp('oldForm', `${key}.${task.id}: ${NEEDS_APPROVAL_GONE}`))
      if ('when' in task && task.when !== undefined) problems.push(...whenProblems(`${key}.${task.id}`, task, task.when, brick, schema))
      if ('set' in task && task.set !== undefined) problems.push(...setProblems(`${key}.${task.id}`, task, task.set, brick, schema))
      if (task.kind === 'period') problems.push(...periodTaskProblems(key, task, brick))
    }
    if (brick.kind === 'single' && 'repeats' in brick) problems.push(mp('notAllowedHere', `${key}: repeats is only for collections.`))
    if (Object.hasOwn(brick, 'planned')) problems.push(mp('oldForm', `${key}.planned: a planned change is a dated change now. Remove planned and its two fields, and write \`timeline: { public: ['<field>'] }\` on the brick and \`when: { from: 'ask' }\` on the task that changes the field.`))
    if (brick.timeline !== undefined) problems.push(...timelineProblems(key, brick, schema))
    if (brick.status !== undefined) problems.push(...statusProblems(key, brick, rules))
    if (Object.hasOwn(brick, 'plans')) problems.push(mp('oldForm', `${key}.plans: a brick that plans the weeks of another is gone. Keep every week in one collection with \`repeats: { every: 'week', start: '<date field>', early: 'afterWorkdays', copyLast: true, keep: 12, remind: false }\` and the tasks \`{ id: 'thisWeek', label, period: 'current' }\` and \`{ id: 'nextWeek', label, period: 'next' }\`; remove plans and the single it planned.`))
    if (brick.kind === 'single' && 'publishedOn' in brick) problems.push(mp('notAllowedHere', `${key}: publishedOn is only allowed for collections.`))
    if (brick.kind === 'collection') {
      if (brick.repeats !== undefined) problems.push(...repeatsProblems(key, brick))
      else if (!(brick.max !== undefined && brick.max >= 1 && brick.max <= 500)) problems.push(mp('invalidValue', `${key}: max must be between 1 and 500.`))
      problems.push(...listingProblems(key, brick))
      if (brick.tree !== undefined) problems.push(...treeProblems(key, brick))
      if (brick.untranslated !== undefined && brick.untranslated !== 'hide' && brick.untranslated !== 'fallback') problems.push(mp('invalidValue', `${key}: untranslated must be “hide” or “fallback”.`))
      else if (brick.untranslated === undefined && Array.isArray(schema.locales) && schema.locales.length > 1) {
        problems.push(mp('missing', `${key}: untranslated is missing. The site has more than one language, so say what an entry does in a language it has no text in: 'hide' leaves it out there, 'fallback' shows the main language.`))
      }
      if (brick.publishedOn !== undefined) {
        const field = typeof brick.publishedOn === 'string' ? brick.fields[brick.publishedOn] : undefined
        if (field?.type !== 'date' || field.retired) problems.push(mp('unknownName', `${key}.publishedOn: “${String(brick.publishedOn)}” is no date field of the brick. Name the date field that holds the day an entry was published, such as 'date'.`))
      }
      if (brick.order !== 'manual' && !brick.fields[brick.order.field]) problems.push(mp('missing', `${key}: the sort field is missing.`))
      if (brick.order !== 'manual' && brick.order.dir !== undefined && brick.order.dir !== 'asc' && brick.order.dir !== 'desc') problems.push(mp('invalidValue', `${key}: order.dir must be “asc” or “desc”.`))
      if (brick.route) {
        for (const locale of schema.locales) {
          const route = brick.route[locale]
          if (typeof route !== 'string' || !/^\/[^\s]*\[slug\][^\s]*$/.test(route)) problems.push(mp('missing', `${key}: route for “${locale}” is missing or has no [slug].`))
          else if (UNSAFE_PATH.test(route)) problems.push(mp('invalidValue', `${key}: route for “${locale}” must not contain “..”, “//”, “?” or “#”.`))
          else if (!brick.retired) {
            const other = routes.get(`${locale} ${route}`)
            if (other !== undefined) problems.push(mp('duplicate', `${key}: route “${route}” for “${locale}” is also used by “${other}”.`))
            else routes.set(`${locale} ${route}`, key)
          }
        }
        if (!Object.values(brick.fields).some((fd) => fd.type === 'slug')) problems.push(mp('missing', `${key}: route needs a slug field.`))
      }
      const slugs = Object.entries(brick.fields).filter(([, fd]) => fd.type === 'slug' && !fd.retired).map(([name]) => name)
      if (slugs.length > 1) problems.push(mp('notAllowedHere', `${key}: a collection has one address (slug) field, not ${slugs.length} (${slugs.join(', ')}). Keep one; remove the others in a migration file.`))
      if (brick.showUntil !== undefined) problems.push(...showUntilProblems(key, brick.showUntil, brick.fields))
    } else if (brick.fields && Object.values(brick.fields).some((fd) => fd.type === 'slug')) {
      problems.push(mp('notAllowedHere', `${key}: single bricks have no address (slug).`))
    }
  }
  // A stored model from before migration files may hold `retired`; a new one never does (D4, internals/migrations.md).
  if (retiredSeen || Object.values(schema.bricks).some((brick) => brick.retired) || Object.keys(schema.retired ?? {}).length) problems.push(mp('oldForm', RETIRED_GONE))
  // `agents.review` moved to each assistant key (D145). A stored model may still hold it, so the key stays known and a
  // release drops it without a diff line; a new model refuses it (internals/migrations.md).
  if ((schema as { agents?: unknown }).agents !== undefined) problems.push(mp('oldForm', AGENTS_REVIEW_GONE))
  problems.push(...roleProblems(schema, main))
  if (schema.components !== undefined) {
    if (typeof schema.components !== 'object' || schema.components === null || Array.isArray(schema.components)) problems.push(mp('invalidShape', 'components must be an object.'))
    else {
      problems.push(...registryProblems(schema.components, main))
      for (const [tag, def] of Object.entries(schema.components)) {
        unknown(`components.${tag}`, def, COMPONENT_KEYS)
        for (const [slot, { label }] of Object.entries(def.slots ?? {})) pushLabel(`components.${tag}.slots.${slot}.label`, label)
        // Props are ordinary fields: same grammar and limits as brick fields (`ref` must name a collection).
        for (const [name, field] of Object.entries(def.props ?? {})) problems.push(...checkField(`components.${tag}.props.${name}`, field, def.props, false, schema))
      }
    }
  }
  problems.push(...migrationProblems(schema.migrations))
  return problems
}

const MIGRATION_ID = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/
const FIELD_NAME = /^[a-z][a-zA-Z0-9]{0,40}$/
const BRICK_NAME = /^[a-z][a-zA-Z0-9]{0,40}$/

/**
 * The form of the migration files: ids, paths, `keepOld`. Whether a path names something production has is the
 * diff's question (diffSchema): a file that a release applied stays valid when the model moves on.
 */
function migrationProblems(migrations: unknown): ModelProblem[] {
  if (!Array.isArray(migrations)) return [mp('invalidShape', 'migrations must be a list.')]
  const problems: ModelProblem[] = []
  const list = migrations as MigrationDescriptor[]
  if (new Set(list.map((m) => m.id)).size !== list.length) problems.push(mp('duplicate', 'Migrations: duplicate ID.'))
  for (const m of list) {
    if (typeof m.id !== 'string' || !MIGRATION_ID.test(m.id)) {
      problems.push(mp('invalidValue', `Migration “${String(m.id)}”: the file name must look like “2026-11-30-rename-headline.ts”.`))
      continue
    }
    const at = `migrations/${m.id}.ts`
    if (!Array.isArray(m.rename) || !Array.isArray(m.remove) || !Array.isArray(m.fill)) {
      problems.push(mp('invalidShape', `${at}: write it with defineMigration({ rename, remove, fill, keepOld }).`))
      continue
    }
    if (!Number.isInteger(m.keepOld) || m.keepOld < 0 || m.keepOld > KEEP_OLD.max) problems.push(mp('invalidValue', `${at}: keepOld must be a whole number of days from 0 to ${KEEP_OLD.max}.`))
    const named = new Set<string>()
    const once = (path: string) => {
      if (named.has(path)) problems.push(mp('duplicate', `${at}: “${path}” is named twice.`))
      named.add(path)
    }
    for (const { from, to } of m.rename) {
      const [brick, field, ...rest] = String(from).split('.')
      if (!brick || !field || rest.length || !BRICK_NAME.test(brick) || !FIELD_NAME.test(field)) {
        problems.push(mp('invalidShape', `${at}: rename “${String(from)}”: write \`brick.field\`. A rename moves a root field, not a row or a column of a list.`))
        continue
      }
      once(String(from))
      if (typeof to !== 'string' || !FIELD_NAME.test(to)) problems.push(mp('invalidValue', `${at}: rename “${from}”: write the new field key of the same brick, such as 'title'.`))
      else if (to === field) problems.push(mp('invalidValue', `${at}: rename “${from}”: the new key is the old one.`))
    }
    for (const path of m.remove) {
      const parts = String(path).split('.')
      if (parts.length > 3 || !BRICK_NAME.test(parts[0]!) || (parts[1] !== undefined && !FIELD_NAME.test(parts[1])) || parts[2] === '') {
        problems.push(mp('invalidShape', `${at}: remove “${String(path)}”: write \`brick\`, \`brick.field\` or \`brick.field.row\`.`))
        continue
      }
      once(String(path))
    }
    for (const { brick, field, fingerprint } of m.fill) {
      const path = `${brick}.${field}`
      if (!BRICK_NAME.test(brick) || !FIELD_NAME.test(field)) {
        problems.push(mp('invalidShape', `${at}: fill “${path}”: write \`brick.field\`. A fill writes a root field, not a row or a column of a list.`))
        continue
      }
      once(path)
      if (!/^[0-9a-f]{64}$/.test(fingerprint)) problems.push(mp('invalidValue', `${at}: fill “${path}” is not a function.`))
    }
  }
  return problems
}

/**
 * `listing` of a collection: an object with `title`, and optionally `detail`, `group` and `image`, each naming a live
 * field of a type that can show it. Required: without it the Studio would have to guess which field names an entry.
 */
function listingProblems(key: string, brick: CollectionBrick): ModelProblem[] {
  const listing: unknown = brick.listing
  if (listing === undefined) return [mp('missing', `${key}: listing is missing. Write \`listing: { title: '<field>' }\` with the field that names an entry (a text, longtext or date field).`)]
  if (typeof listing !== 'object' || listing === null || Array.isArray(listing)) return [mp('invalidShape', `${key}: listing must be an object such as { title: 'name' }.`)]
  const problems: ModelProblem[] = []
  for (const k of Object.keys(listing)) if (!['title', 'detail', 'group', 'image'].includes(k)) problems.push(mp('unknownKey', `${key}.listing: unknown property “${k}” (known: title, detail, group, image).`))
  const rules: [string, readonly string[], string][] = [
    ['title', LISTING_TITLE_TYPES, 'a text, longtext or date field'],
    ['detail', LISTING_DETAIL_TYPES, 'a field that reads as one line (not a list, Markdown, image, file, reference or address)'],
    ['group', ['choice'], 'a choice field'],
    ['image', ['image'], 'an image field'],
  ]
  const values = listing as Record<string, unknown>
  for (const [name, types, what] of rules) {
    const value = values[name]
    if (value === undefined && name !== 'title') continue
    const field = typeof value === 'string' && Object.hasOwn(brick.fields, value) ? brick.fields[value] : undefined
    if (!field) problems.push(mp('unknownName', `${key}.listing.${name}: “${String(value)}” is not a field of this brick. Name ${what}.`))
    else if (field.retired) problems.push(mp('notAllowedHere', `${key}.listing.${name}: “${String(value)}” is retired. Name another field first.`))
    else if (!types.includes(field.type)) problems.push(mp('invalidValue', `${key}.listing.${name}: “${String(value)}” is a ${field.type} field. Name ${what}.`))
  }
  return problems
}

const TREE_KEYS = ['parent', 'section', 'tab', 'label', 'badge'] as const

/**
 * `tree` of a collection: `parent` names a live ref field to the same collection (one entry, not several); `section`,
 * `tab`, `label` and `badge` name live text fields. The tree is the owner's order, so the collection is sorted by hand.
 */
function treeProblems(key: string, brick: CollectionBrick): ModelProblem[] {
  const tree: unknown = brick.tree
  if (typeof tree !== 'object' || tree === null || Array.isArray(tree)) return [mp('invalidShape', `${key}: tree must be an object such as { parent: 'parent' }.`)]
  const problems: ModelProblem[] = []
  for (const k of Object.keys(tree)) if (!TREE_KEYS.includes(k as (typeof TREE_KEYS)[number])) problems.push(mp('unknownKey', `${key}.tree: unknown property “${k}” (known: ${TREE_KEYS.join(', ')}).`))
  const values = tree as Record<string, unknown>
  for (const name of TREE_KEYS) {
    const value = values[name]
    if (value === undefined && name !== 'parent') continue
    const what = name === 'parent' ? `a ref field to ${key} itself (one entry)` : 'a text field'
    const field = typeof value === 'string' && Object.hasOwn(brick.fields, value) ? brick.fields[value] : undefined
    if (!field) problems.push(mp('unknownName', `${key}.tree.${name}: “${String(value)}” is not a field of this brick. Name ${what}.`))
    else if (field.retired) problems.push(mp('notAllowedHere', `${key}.tree.${name}: “${String(value)}” is retired. Name another field first.`))
    else if (name === 'parent' ? field.type !== 'ref' || field.to !== key || field.multiple : field.type !== 'text') problems.push(mp('invalidValue', `${key}.tree.${name}: “${String(value)}” is not ${what}.`))
  }
  if (brick.order !== 'manual') problems.push(mp('notAllowedHere', `${key}.tree: a navigation tree is sorted by hand. Write \`order: 'manual'\`.`))
  return problems
}

function showUntilProblems(key: string, rule: unknown, fields: Fields): ModelProblem[] {
  if (typeof rule !== 'object' || rule === null || Array.isArray(rule)) return [mp('invalidShape', `${key}: showUntil must be an object { field, plusDays?, thenDelete? }.`)]
  const { field, plusDays, thenDelete } = rule as Record<string, unknown>
  const problems: ModelProblem[] = []
  for (const k of Object.keys(rule)) if (!['field', 'plusDays', 'thenDelete'].includes(k)) problems.push(mp('unknownKey', `${key}.showUntil: unknown property “${k}”.`))
  const def = typeof field === 'string' && Object.hasOwn(fields, field) ? fields[field] : undefined
  if ((def?.type !== 'date' && def?.type !== 'daterange') || def.retired) problems.push(mp('invalidValue', `${key}.showUntil needs a date or daterange field.`))
  if (plusDays !== undefined && !(Number.isInteger(plusDays) && (plusDays as number) >= 0)) problems.push(mp('invalidValue', `${key}.showUntil: plusDays must be a whole number from 0.`))
  if (thenDelete !== undefined && typeof thenDelete !== 'boolean') problems.push(mp('invalidValue', `${key}.showUntil: thenDelete must be true or false.`))
  return problems
}

/** `rows` of a rows field: `'weekdays'`, `'workdays'` or 1 to 50 rows `{ key, label }` with unique keys in the field-name pattern. */
function rowSetProblems(path: string, rows: unknown, main: Locale): ModelProblem[] {
  if (rows === 'weekdays' || rows === 'workdays') return []
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50) return [mp('invalidShape', `${path}.rows: must be 'weekdays', 'workdays' or a list of 1 to 50 rows { key, label }.`)]
  const problems: ModelProblem[] = []
  const seen = new Set<string>()
  for (const row of rows as Json[]) {
    if (!isRecord(row) || Object.keys(row).sort().join(',') !== 'key,label') { problems.push(mp('invalidShape', `${path}.rows: every row is { key, label }.`)); continue }
    const key = row.key
    if (typeof key !== 'string' || !/^[a-z][a-zA-Z0-9]{0,40}$/.test(key) || RESERVED_KEYS.has(key)) { problems.push(mp('invalidValue', `${path}.rows: invalid row key “${String(key)}” (a lowercase letter, then letters or digits, as a field name).`)); continue }
    if (seen.has(key)) problems.push(mp('duplicate', `${path}.rows: the row key “${key}” is listed twice.`))
    seen.add(key)
    const label = labelProblem(`${path}.rows.${key}.label`, row.label as Label, main)
    if (label) problems.push(label)
  }
  return problems
}

/** `checkValue`, except for a rows field of days on a site without a valid week: its rows are unknown, and the week's own problem stands. */
function checkValueIn(schema: Schema, field: Field, value: unknown, path: string) {
  return field.type === 'rows' && typeof field.rows === 'string' && !isWeek(schema.week) ? [] : checkValue(schema, field, value, path)
}

function isWeek(week: unknown): boolean {
  if (typeof week !== 'object' || week === null || Array.isArray(week)) return false
  const { firstDay, workdays, ...rest } = week as { firstDay?: unknown; workdays?: unknown }
  const isDay = (day: unknown) => (DAY_KEYS as readonly unknown[]).includes(day)
  return isDay(firstDay) && Array.isArray(workdays) && workdays.length >= 1 && workdays.length <= 7 && workdays.every(isDay)
    && new Set(workdays).size === workdays.length && !Object.keys(rest).length
}

/** The kind each standard task id stands for: the Studio opens the task `edit` from a row, so the ids are fixed. */
const STANDARD_KINDS: Record<string, Task['kind']> = { add: 'create', edit: 'edit', remove: 'remove' }

/**
 * The ids of a brick's tasks: a letter, then letters and digits; unique in the brick; `add`, `edit` and `remove` only for
 * the task of that kind. An edit task names fields the brick has.
 */
function taskIdProblems(key: string, brick: Brick): ModelProblem[] {
  const problems: ModelProblem[] = []
  const seen = new Set<string>()
  for (const task of brick.tasks ?? []) {
    const id: unknown = task.id
    if (typeof id !== 'string' || !/^[a-z][a-zA-Z0-9]{0,40}$/.test(id)) problems.push(mp('invalidValue', `${key}.tasks: “${String(id)}” is not a task id. Write a letter, then letters and digits, such as “price”.`))
    else if (seen.has(id)) problems.push(mp('duplicate', `${key}.tasks: the id “${id}” is used by two tasks. Give one of them another id.`))
    else if (Object.hasOwn(STANDARD_KINDS, id) && STANDARD_KINDS[id] !== task.kind) problems.push(mp('reserved', `${key}.${id}: “${id}” is the id of the standard ${STANDARD_KINDS[id] === 'create' ? 'add' : STANDARD_KINDS[id]} task. Give this ${task.kind === 'create' ? 'add' : task.kind} task another id.`))
    if (typeof id === 'string') seen.add(id)
    if (task.kind === 'edit' || task.kind === 'period') {
      for (const name of Array.isArray(task.fields) ? task.fields : []) {
        if (!Object.hasOwn(brick.fields, name)) problems.push(mp('unknownName', `${key}.${String(id)}.fields: “${name}” is not a field of this brick.`))
      }
    }
  }
  return problems
}

/**
 * What a task's form is, read from its declaration: the one place that turns `kind`, `when`, `fields` and `set` into the
 * facts the Studio and the server act on. `time`: `period` for a period task; for an edit task `days` when it asks a day
 * (`when.from: 'ask'`), `today` when it holds for today only (`when.from: '@today'`), else `now`, as every other task.
 * `dated`: its saves are dated changes (`days` or `today`). `ends`: they end by themselves (`when.until`). `yearly` and
 * `name`: it asks "Jedes Jahr wiederholen" and a name. `onlyFixes`: it shows no field and sets fixed values (`set`), as
 * "Heute geschlossen" (checkSchema refuses a task field that is retired, so its `fields` are the ones the form shows).
 */
export interface TaskShape {
  time: 'now' | 'days' | 'today' | 'period'
  dated: boolean
  ends: boolean
  yearly: boolean
  name: boolean
  onlyFixes: boolean
}

export function taskShape(task: Task): TaskShape {
  if (task.kind !== 'edit') return { time: task.kind === 'period' ? 'period' : 'now', dated: false, ends: false, yearly: false, name: false, onlyFixes: false }
  const when = task.when
  const time = when?.from === 'ask' ? 'days' : when?.from === '@today' ? 'today' : 'now'
  return {
    time,
    dated: time !== 'now',
    ends: when !== undefined && 'until' in when,
    yearly: when !== undefined && 'yearly' in when && when.yearly === 'ask',
    name: when !== undefined && 'name' in when && when.name === 'ask',
    onlyFixes: task.fields.length === 0 && Object.keys(task.set ?? {}).length > 0,
  }
}

/**
 * A today-only task that only fixes values, all of which the website shows today already (`now`: the values of today,
 * the normal ones with the changes that hold laid over them). Its press would change nothing, so the server refuses it
 * and Today does not offer it ("Heute geschlossen" on a closed day, "Gericht heute aus" on a dish that is out).
 */
export function doneToday(task: Task, now: Readonly<Record<string, Json | undefined>>): boolean {
  if (task.kind !== 'edit') return false
  const shape = taskShape(task)
  return shape.time === 'today' && shape.onlyFixes && Object.entries(task.set ?? {}).every(([key, value]) => stableJson(now[key] ?? null) === stableJson(value ?? null))
}

/**
 * `when` of a task (D123, slice 3, slice 4): an edit task only, one of `{ from: 'now' }`, `{ from: 'ask' }`, `{ from:
 * 'ask', until: 'ask' }` (with `yearly: 'ask'` and `name: 'ask'` if wanted), `{ from: '@today', until: '@today' }`; a
 * task that dates its values has only fields a change may set (`changeRefusal`), so the form never offers a day for a
 * field that cannot take one.
 */
function whenProblems(path: string, task: Task, when: unknown, brick: Brick, schema: Schema): ModelProblem[] {
  if (task.kind !== 'edit') return [mp('notAllowedHere', `${path}: when is only for an edit task.`)]
  const forms = `${path}.when must be { from: 'now' }, { from: 'ask' }, { from: 'ask', until: 'ask' } (yearly: 'ask' and name: 'ask' may be added) or { from: '@today', until: '@today' } (name: 'ask' may be added).`
  if (typeof when !== 'object' || when === null || Array.isArray(when) || Object.keys(when).some((k) => !['from', 'until', 'yearly', 'name'].includes(k))) return [mp('invalidShape', forms)]
  const { from, until, yearly, name } = when as { from?: unknown; until?: unknown; yearly?: unknown; name?: unknown }
  // Both days asked: a season or a named time. Today only: a name, such as the reason of "Heute geschlossen" (slice 6).
  const bothAsked = from === 'ask' && until === 'ask'
  const todayOnly = from === '@today' && until === '@today'
  if ((yearly !== undefined && !(bothAsked && yearly === 'ask')) || (name !== undefined && !((bothAsked || todayOnly) && name === 'ask'))) {
    return [mp('invalidShape', `${path}.when: yearly needs { from: 'ask', until: 'ask' }; name needs that or { from: '@today', until: '@today' }; both take only 'ask'.`)]
  }
  if (from === 'now' && (until === 'ask' || until === '@today')) return [mp('notAllowedHere', `${path}.when: until needs from: 'ask' or '@today'. With from: 'now' the values hold at once, for good.`)]
  const valid = (from === 'now' && until === undefined) || (from === 'ask' && (until === undefined || until === 'ask')) || (from === '@today' && until === '@today')
  if (!valid) return [mp('invalidShape', forms)]
  if (from === 'now') return []
  const out: ModelProblem[] = []
  for (const name of task.fields) {
    const refusal = changeRefusal(schema, brick, name)
    if (refusal === 'changeFixed') out.push(mp('notAllowedHere', `${path}.when: “${name}” decides when or where an entry shows, so it cannot start on a day. Leave it out of the task or drop when.`))
    else if (refusal === 'changeTranslated') out.push(mp('notAllowedHere', `${path}.when: “${name}” has text per language. A change from a day is not possible for such a field yet.`))
  }
  return out
}

/**
 * `set` of a task (slice 3): an edit task only; each field is one of the brick, not also asked in `fields`, holds a
 * value the field takes, and in a task that dates its values is one a change may set.
 */
function setProblems(path: string, task: Task, set: unknown, brick: Brick, schema: Schema): ModelProblem[] {
  if (task.kind !== 'edit') return [mp('notAllowedHere', `${path}: set is only for an edit task.`)]
  if (typeof set !== 'object' || set === null || Array.isArray(set)) return [mp('invalidShape', `${path}.set must be an object of field values, such as { shown: false }.`)]
  const out: ModelProblem[] = []
  for (const [name, value] of Object.entries(set)) {
    const field = Object.hasOwn(brick.fields, name) ? brick.fields[name] : undefined
    if (!field || field.retired) { out.push(mp('unknownName', `${path}.set: “${name}” is not a field of this brick.`)); continue }
    if (task.fields.includes(name)) { out.push(mp('notAllowedHere', `${path}.set: “${name}” is in the task's fields too. A field is either asked or set.`)); continue }
    const refusal = taskShape(task).dated ? changeRefusal(schema, brick, name) : undefined
    if (refusal === 'changeFixed') { out.push(mp('notAllowedHere', `${path}.set: “${name}” decides when or where an entry shows, so it cannot start on a day.`)); continue }
    if (refusal === 'changeTranslated') { out.push(mp('notAllowedHere', `${path}.set: “${name}” has text per language. A change from a day is not possible for such a field yet.`)); continue }
    for (const p of checkValueIn(schema, field, value, `${path}.set.${name}`)) out.push({ code: p.key, message: `${p.path}: ${coreMessage('en', p.key, p.params)}` })
  }
  return out
}

/**
 * A create task that lists `fields` names fields the brick has and can ask for, and leaves no required field without a
 * value: the slug is made from the title, a retired field is gone, and a field with a default or a prefill has a value.
 */
function createFieldsProblems(path: string, task: Extract<Task, { kind: 'create' }>, brick: Brick): ModelProblem[] {
  if (!Array.isArray(task.fields)) return [mp('invalidShape', `${path}: must be a list of field names.`)]
  const fields = brick.fields
  const listed: readonly string[] = task.fields
  const problems: ModelProblem[] = []
  for (const name of listed) {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    if (!field) problems.push(mp('unknownName', `${path}: “${name}” is not a field of this brick.`))
    else if (field.type === 'slug') problems.push(mp('notAllowedHere', `${path}: “${name}” is the address and is made from “${field.from}”, so the task cannot ask for it.`))
    else if (field.retired) problems.push(mp('notAllowedHere', `${path}: “${name}” is retired, so the task cannot ask for it.`))
  }
  const prefilled = Object.keys(task.prefill ?? {})
  for (const [name, field] of Object.entries(fields)) {
    if (field.optional || field.default !== undefined || field.type === 'slug' || field.retired) continue
    if (!listed.includes(name) && !prefilled.includes(name)) problems.push(mp('missing', `${path}: “${name}” is required and has no default, so the task must ask for it.`))
  }
  return problems
}

const REPEATS_KEYS = ['every', 'start', 'early', 'copyLast', 'keep', 'remind'] as const

/**
 * `repeats` on a collection (slice 5): every key given, only weeks built (decision 1), the start a required date field,
 * and no `max`, `showUntil` or `tree` beside it (the period decides how many entries there are and when one ends).
 */
function repeatsProblems(key: string, brick: CollectionBrick): ModelProblem[] {
  const r = brick.repeats as unknown
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return [mp('invalidShape', `${key}.repeats must be an object with ${REPEATS_KEYS.join(', ')}.`)]
  const given = r as Record<string, unknown>
  const problems: ModelProblem[] = []
  const missing = REPEATS_KEYS.filter((k) => !Object.hasOwn(given, k))
  if (missing.length) problems.push(mp('missing', `${key}.repeats: every, start, early, copyLast, keep and remind are all required; ${missing.map((k) => `“${k}”`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing.`))
  for (const k of Object.keys(given)) if (!(REPEATS_KEYS as readonly string[]).includes(k)) problems.push(mp('unknownKey', `${key}.repeats: unknown key “${k}”.`))
  if (Object.hasOwn(given, 'every') && given.every !== 'week') problems.push(mp('invalidValue', `${key}.repeats.every: only “week” is built; “${String(given.every)}” is not built yet.`))
  const start = Object.hasOwn(given, 'start') && typeof given.start === 'string' && Object.hasOwn(brick.fields, given.start) ? brick.fields[given.start] : undefined
  if (Object.hasOwn(given, 'start') && (start?.type !== 'date' || start.optional || start.retired)) problems.push(mp('invalidValue', `${key}.repeats.start: “${String(given.start)}” must name a required date field of this brick.`))
  if (Object.hasOwn(given, 'early') && given.early !== 'never' && given.early !== 'afterWorkdays') problems.push(mp('invalidValue', `${key}.repeats.early must be “never” or “afterWorkdays”.`))
  if (Object.hasOwn(given, 'copyLast') && typeof given.copyLast !== 'boolean') problems.push(mp('invalidValue', `${key}.repeats.copyLast must be true or false.`))
  if (Object.hasOwn(given, 'keep') && given.keep !== 'all' && !(Number.isInteger(given.keep) && (given.keep as number) >= 1)) problems.push(mp('invalidValue', `${key}.repeats.keep must be a whole number from 1, or “all”.`))
  if (Object.hasOwn(given, 'remind') && given.remind !== false && !remindOk(given.remind)) problems.push(mp('invalidValue', `${key}.repeats.remind must be false or { daysBefore: 1 to 6, at: “HH:00” }.`))
  if (brick.showUntil !== undefined) problems.push(mp('notAllowedHere', `${key}: a brick with repeats has no showUntil: an entry ends when its week is over.`))
  if (brick.max !== undefined) problems.push(mp('notAllowedHere', `${key}: a brick with repeats has no max: it holds one entry per week, and keep says how many stay.`))
  if (brick.tree !== undefined) problems.push(mp('notAllowedHere', `${key}: a brick with repeats cannot be a tree.`))
  return problems
}

function remindOk(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { daysBefore, at, ...rest } = value as Record<string, unknown>
  return Number.isInteger(daysBefore) && (daysBefore as number) >= 1 && (daysBefore as number) <= 6
    && typeof at === 'string' && /^([01]\d|2[0-3]):00$/.test(at) && !Object.keys(rest).length
}

/** A period task (slice 5): on a brick with `repeats`, for the running or the next period, never asking the start. */
function periodTaskProblems(key: string, task: Extract<Task, { kind: 'period' }>, brick: Brick): ModelProblem[] {
  const path = `${key}.${task.id}`
  const repeats = brick.kind === 'collection' ? brick.repeats : undefined
  const problems: ModelProblem[] = []
  if (!repeats) problems.push(mp('missing', `${path}: a task with period needs repeats on its brick.`))
  if (task.period !== 'current' && task.period !== 'next') problems.push(mp('invalidValue', `${path}.period must be “current” or “next”.`))
  if (repeats && task.fields?.includes(repeats.start)) problems.push(mp('notAllowedHere', `${path}.fields: “${repeats.start}” is the start of the period; a period task never asks it.`))
  return problems
}

/** A rule's field as words: “a date field”, “a rows field of weekdays”. */
const ruleFieldText = (need: RuleField) => `a ${need.type} field${need.rows ? ` of ${need.rows}` : ''}`

/** True when `field` is live and what `need` says. */
const meets = (field: Field | undefined, need: RuleField) => !!field && !field.retired && field.type === need.type && (need.rows === undefined || (field.type === 'rows' && field.rows === need.rows))

/**
 * A status line (`status`): exactly one kind. A collection takes next, count, missing or age: the field it names must be
 * live (a retired field needs the status removed first) and of the right type. A single takes the rule of a name in
 * `rules`, with every field the rule states.
 */
function statusProblems(key: string, brick: Brick, rules: StatusRules): ModelProblem[] {
  const status: unknown = brick.status
  if (brick.kind === 'single') return ruleProblems(key, brick, rules)
  const shape = '{ next }, { count: true }, { missing } or { age }'
  if (typeof status !== 'object' || status === null || Array.isArray(status)) return [mp('invalidShape', `${key}: status must be ${shape}.`)]
  const entries = Object.entries(status)
  if (entries.length !== 1 || !['next', 'count', 'missing', 'age'].includes(entries[0]![0])) return [mp('invalidShape', `${key}: status must be ${shape}.`)]
  const [kind, value] = entries[0]!
  if (kind === 'count') {
    if (value !== true) return [mp('invalidValue', `${key}: status.count must be true.`)]
    return (brick as CollectionBrick).showUntil ? [] : [mp('missing', `${key}: status { count: true } needs showUntil.`)]
  }
  const field = typeof value === 'string' && Object.hasOwn(brick.fields, value) ? brick.fields[value] : undefined
  if (!field) return [mp('unknownName', `${key}: status.${kind} names “${String(value)}”, which is not a field of the brick.`)]
  if (field.retired) return [mp('notAllowedHere', `${key}: status.${kind} names the retired field “${value}”; remove the status or name another field.`)]
  if (kind === 'missing') return field.optional && field.default === undefined ? [] : [mp('invalidValue', `${key}: status.missing needs an optional field without a default, “${value}” is not.`)]
  return field.type === 'date' || field.type === 'daterange' ? [] : [mp('invalidValue', `${key}: status.${kind} needs a date or daterange field, “${value}” is a ${field.type} field.`)]
}

/** The status of a single: `{ rule }`, a rule the caller knows, with the fields it states. */
function ruleProblems(key: string, brick: Brick, rules: StatusRules): ModelProblem[] {
  const status: unknown = brick.status
  const known = Object.keys(rules).join(', ') || 'none'
  const isObject = typeof status === 'object' && status !== null && !Array.isArray(status)
  // Slice 6: hour plans were a second brick the rule read; a season is a dated change of the week now.
  if (isObject && Object.hasOwn(status, 'plans')) {
    return [mp('oldForm', `${key}: status.plans is gone: a season is a dated change of the week. Remove \`plans\` and the plans brick; write \`timeline: { public: ['week', 'closed'] }\` on the brick and a task with \`when: { from: 'ask', until: 'ask', yearly: 'ask', name: 'ask' }\`.`)]
  }
  if (!isObject || typeof (status as { rule?: unknown }).rule !== 'string' || Object.keys(status).some((k) => k !== 'rule')) return [mp('invalidShape', `${key}: status must be { rule: '<name>' }. Known rules: ${known}.`)]
  const { rule: name } = status as { rule: string }
  const rule = Object.hasOwn(rules, name) ? rules[name]! : undefined
  if (!rule) return [mp('unknownName', `${key}: status.rule “${name}” is no rule Ginko knows. Known rules: ${known}.`)]
  const problems: ModelProblem[] = []
  for (const [field, need] of Object.entries(rule.inputs)) {
    if (!meets(Object.hasOwn(brick.fields, field) ? brick.fields[field] : undefined, need)) problems.push(mp('missing', `${key}: status.rule “${name}” needs the live field “${field}” (${ruleFieldText(need)}).`))
  }
  return problems
}

/**
 * `timeline: { public: [fields] }` (D121): the fields whose waiting changes a page may read. Each is a live field that a
 * dated change may set (`changeRefusal`), named once.
 */
function timelineProblems(key: string, brick: Brick, schema: Pick<Schema, 'locales'>): ModelProblem[] {
  const timeline: unknown = brick.timeline
  if (typeof timeline !== 'object' || timeline === null || Array.isArray(timeline)) return [mp('invalidShape', `${key}: timeline must be an object { public: [fields] }, such as \`{ public: ['price'] }\`.`)]
  const problems: ModelProblem[] = []
  for (const k of Object.keys(timeline)) if (k !== 'public') problems.push(mp('unknownKey', `${key}.timeline: unknown property “${k}”.`))
  const names: unknown = (timeline as Record<string, unknown>).public
  if (!Array.isArray(names) || !names.length || names.some((name) => typeof name !== 'string')) return [...problems, mp('invalidShape', `${key}.timeline.public must list field names, such as \`['price']\`.`)]
  if (new Set(names).size !== names.length) problems.push(mp('duplicate', `${key}.timeline.public names a field twice.`))
  for (const name of names as string[]) {
    const refusal = changeRefusal(schema, brick, name)
    if (refusal === 'unknownField') problems.push(mp('unknownName', `${key}.timeline.public: “${name}” is not a field of the brick.`))
    else if (refusal === 'changeFixed') problems.push(mp('notAllowedHere', `${key}.timeline.public: “${name}” decides when or where an entry shows, so it cannot change on a day.`))
    else if (refusal === 'changeTranslated') problems.push(mp('notAllowedHere', `${key}.timeline.public: “${name}” has text per language. On a site with several languages, a change from a day is not possible for such a field yet.`))
  }
  return problems
}

function holdsFiles(field: Field): boolean {
  return field.type === 'image' || field.type === 'file' || (isTable(field) && Object.values(field.of).some(holdsFiles))
}

const NUMBER_OPTIONS = ['min', 'max', 'step', 'maxBytes'] as const

/**
 * An absolute http(s) address without credentials, query or fragment: page paths are appended to it. The parsed
 * parts are '' for an empty `?` or `#`, so the normalised address is compared instead.
 */
function isSiteUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.href === url.origin + url.pathname
  } catch {
    return false
  }
}

/** An origin without path: the site appends `/bundle/…` to it. Plain http only for the machine itself. */
function isPlatformAddress(value: unknown): boolean {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    return (url.protocol === 'https:' || (url.protocol === 'http:' && local)) && value.replace(/\/$/, '') === url.origin
  } catch {
    return false
  }
}

const MISSING_LOCALES = "locales is missing. Write the site's languages, the main language first, for example `locales: ['de', 'en']`."
const MISSING_WEEK = "week is missing. Write the site's week, for example `week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`: the calendar and planned weeks start on firstDay, and rows of workdays are the workdays."
const MISSING_TIME_ZONE = "timeZone is missing. Write the site's time zone, for example `timeZone: 'Europe/Vienna'`: Ginko counts today, the week and planned dates in it."

/** An IANA time zone name this runtime's `Intl` knows, e.g. `Europe/Vienna`. */
export function isTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== 'string' || timeZone === '') return false
  try {
    new Intl.DateTimeFormat(undefined, { timeZone })
    return true
  } catch {
    return false
  }
}

/** `inRow`: a column of a rows field, whose `after` may name another column of the row. */
function checkField(path: string, field: Field, siblings: Fields, topLevel: boolean, schema: Schema, inRow = false): ModelProblem[] {
  const problems: ModelProblem[] = []
  for (const k of Object.keys(field)) if (!FIELD_KEYS.has(k)) problems.push(mp('unknownKey', `${path}: unknown property “${k}”.`))
  const labelIssue = labelProblem(`${path}.label`, field.label, schema.locales[0] ?? '')
  if (labelIssue) problems.push(labelIssue)
  const hintIssue = field.hint === undefined ? null : labelProblem(`${path}.hint`, field.hint, schema.locales[0] ?? '')
  if (hintIssue) problems.push(hintIssue)
  if (field.group !== undefined) {
    const groupIssue = labelProblem(`${path}.group`, field.group, schema.locales[0] ?? '')
    if (groupIssue) problems.push(groupIssue)
    else if (!topLevel) problems.push(mp('notAllowedHere', `${path}.group: only fields of a brick can be grouped, not list columns.`))
  }
  if (field.showWhen !== undefined) {
    const when = field.showWhen as Record<string, unknown>
    const keys = Object.keys(when ?? {}).sort().join(',')
    if (keys !== 'field,is' && keys !== 'field,not') problems.push(mp('missing', `${path}.showWhen: needs \`field\` and one of \`is\` or \`not\`.`))
    else if (typeof when.field !== 'string' || !Object.hasOwn(siblings, when.field) || when.field === path.split('.').pop()) problems.push(mp('unknownName', `${path}.showWhen: “${String(when.field)}” is not another field next to this one.`))
  }
  if (field.type !== 'image' && (field as { aspect?: unknown }).aspect !== undefined) problems.push(mp('notAllowedHere', `${path}.aspect: only image fields have a frame.`))
  if (field.type === 'choices' && field.askAgainWhen !== undefined) {
    const target = field.askAgainWhen
    const sibling = typeof target === 'string' && Object.hasOwn(siblings, target) ? siblings[target] : undefined
    if (target === path.split('.').pop() || (sibling?.type !== 'text' && sibling?.type !== 'longtext')) problems.push(mp('invalidValue', `${path}.askAgainWhen: must name a text field next to it.`))
  }
  // Every number option is a finite number: JSON turns NaN and Infinity into null, which then compares as "no limit".
  let numbersOk = true
  for (const key of NUMBER_OPTIONS) {
    const value = (field as unknown as Record<string, unknown>)[key]
    const required = field.type === 'number' && key !== 'maxBytes'
    if ((value !== undefined || required) && !(typeof value === 'number' && Number.isFinite(value))) {
      problems.push(mp('invalidValue', `${path}: ${key} must be a finite number.`))
      numbersOk = false
    }
  }
  // A default on rows of workdays is refused below with one sentence; checking its rows would only repeat it.
  const refusedDefault = field.type === 'rows' && field.rows === 'workdays'
  if (field.default !== undefined && !refusedDefault) for (const p of checkValueIn(schema, field, field.default, `${path}.default`)) problems.push({ code: p.key, message: `${p.path}: ${coreMessage('en', p.key, p.params)}` })
  // Retirement is per top-level field or brick (SPEC 2.5); a list column cannot be retired on its own. A component's
  // prop can: the editor no longer offers it, and texts that have it stay valid.
  if (!topLevel && field.retired && !path.startsWith('components.')) problems.push(mp('notAllowedHere', `${path}: columns of a list cannot be retired one by one.`))
  switch (field.type) {
    case 'text': {
      // Addresses run longer than prose (a Google Maps embed URL is often 600+ characters).
      const limit = field.format === 'url' || field.format === 'link' ? 2000 : 500
      if (field.max !== undefined && field.max > limit) problems.push(mp('limit', `${path}: max at most ${limit}.`))
      break
    }
    case 'longtext': if (field.max !== undefined && field.max > 5000) problems.push(mp('limit', `${path}: max at most 5000.`)); break
    case 'markdown':
      if (field.max !== undefined && field.max > 500000) problems.push(mp('limit', `${path}: max at most 500000.`))
      if (field.profile !== undefined && !MARKDOWN_PROFILES.includes(field.profile)) problems.push(mp('invalidValue', `${path}: profile must be ${MARKDOWN_PROFILES.join(', ')}.`))
      if (field.default !== undefined) problems.push(mp('notAllowedHere', `${path}: markdown cannot have a default.`))
      break
    case 'number': if (numbersOk && (!(field.step > 0) || field.min > field.max)) problems.push(mp('invalidValue', `${path}: min/max/step is invalid.`)); break
    case 'money':
      if (numbersOk) {
        if (field.min !== undefined && field.min < 0) problems.push(mp('invalidValue', `${path}: min cannot be negative.`))
        if (field.max !== undefined && field.max > MAX_CENTS) problems.push(mp('limit', `${path}: max at most ${MAX_CENTS} cents.`))
        if (field.min !== undefined && field.max !== undefined && field.min > field.max) problems.push(mp('invalidValue', `${path}: min/max is invalid.`))
      }
      if (field.currency !== undefined && !isCurrency(field.currency)) problems.push(mp('invalidValue', `${path}: currency must be an ISO 4217 code (for example EUR, JPY).`))
      break
    case 'choice': case 'choices':
      if (field.options.length === 0 || field.options.length > 50) problems.push(mp('limit', `${path}: 1 to 50 options.`))
      if (new Set(field.options.map((o) => o.value)).size !== field.options.length) problems.push(mp('duplicate', `${path}: options are duplicated.`))
      for (const o of field.options) { const p = labelProblem(`${path}.${o.value}.label`, o.label, schema.locales[0] ?? ''); if (p) problems.push(p) }
      break
    case 'list':
      if (!topLevel) problems.push(mp('notAllowedHere', `${path}: lists and rows fields cannot be nested.`))
      if (!(field.max >= 1 && field.max <= 50)) problems.push(mp('invalidValue', `${path}: max must be between 1 and 50.`))
      if (field.min !== undefined && !(Number.isInteger(field.min) && field.min >= 0 && field.min <= field.max)) problems.push(mp('invalidValue', `${path}: min must be between 0 and max.`))
      if (field.unique !== undefined) {
        const u = field.of[field.unique]
        if (!u || u.optional || !['choice', 'text', 'date', 'time'].includes(u.type) || (u.type === 'text' && isTranslatable(u))) problems.push(mp('missing', `${path}: unique needs a required column of type choice, date, time or a text that is not translatable.`))
      }
      { const p = labelProblem(`${path}.itemLabel`, field.itemLabel, schema.locales[0] ?? ''); if (p) problems.push(p) }
      for (const [name, inner] of Object.entries(field.of)) {
        if (!/^[a-z][a-zA-Z0-9]{0,40}$/.test(name) || name === '_id' || RESERVED_KEYS.has(name)) problems.push(mp('invalidValue', `${path}: invalid column name “${name}”.`))
        if (isTable(inner)) problems.push(mp('notAllowedHere', `${path}.${name}: lists and rows fields cannot be nested.`))
        else if (inner.type === 'slug') problems.push(mp('notAllowedHere', `${path}.${name}: slug is only allowed at the top level.`))
        else problems.push(...checkField(`${path}.${name}`, inner, field.of, false, schema))
      }
      break
    case 'rows':
      if (!topLevel) problems.push(mp('notAllowedHere', `${path}: lists and rows fields cannot be nested.`))
      // A row is unique by its key; `unique` belongs to lists.
      if (Object.hasOwn(field, 'unique')) problems.push(mp('unknownKey', `${path}: unknown property “unique”.`))
      problems.push(...rowSetProblems(path, field.rows, schema.locales[0] ?? ''))
      // The rows of workdays follow the site's week, so a value for them all would break when the week changes.
      if (field.rows === 'workdays' && field.default !== undefined) problems.push(mp('notAllowedHere', `${path}: rows of workdays follow the site's week, so they take no default. Give the columns defaults instead (each new row starts with them).`))
      for (const [name, inner] of Object.entries(field.of)) {
        if (!/^[a-z][a-zA-Z0-9]{0,40}$/.test(name) || name === '_id' || RESERVED_KEYS.has(name)) problems.push(mp('invalidValue', `${path}: invalid column name “${name}”.`))
        if (isTable(inner)) problems.push(mp('notAllowedHere', `${path}.${name}: lists and rows fields cannot be nested.`))
        else if (inner.type === 'slug') problems.push(mp('notAllowedHere', `${path}.${name}: slug is only allowed at the top level.`))
        else problems.push(...checkField(`${path}.${name}`, inner, field.of, false, schema, true))
      }
      break
    case 'ref': {
      const target = Object.hasOwn(schema.bricks, field.to) ? schema.bricks[field.to] : undefined
      if (target?.kind !== 'collection') problems.push(mp('invalidValue', `${path}: to must name a collection (“${field.to}” ${target ? 'is a single' : 'does not exist'}).`))
      if (field.max !== undefined && !field.multiple) problems.push(mp('notAllowedHere', `${path}: max needs multiple.`))
      if (field.max !== undefined && !(Number.isInteger(field.max) && field.max > 0)) problems.push(mp('invalidValue', `${path}: max must be greater than 0.`))
      break
    }
    case 'image': if (field.aspect !== undefined) problems.push(...aspectProblems(path, field.aspect, RESERVED_KEYS)); break
    case 'file': if (!(field.maxBytes > 0 && field.maxBytes <= limitOf('file'))) problems.push(mp('limit', `${path}: maxBytes at most ${formatMb(limitOf('file'))} MB.`)); break
    case 'time':
      if (field.after !== undefined && (!(topLevel || inRow) || siblings[field.after]?.type !== 'time' || field.after === path.split('.').pop())) {
        problems.push(mp('unknownName', `${path}.after: “${String(field.after)}” is not another time field of the ${inRow ? 'row' : 'brick'}.`))
      }
      break
    case 'slug': {
      const source = siblings[field.from]
      if (!source || !['text', 'longtext'].includes(source.type)) problems.push(mp('invalidValue', `${path}: from must be a text field.`))
      if (!topLevel) problems.push(mp('notAllowedHere', `${path}: slug is only allowed at the top level.`))
      break
    }
  }
  return problems
}
