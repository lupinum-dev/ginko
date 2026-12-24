// The one-time upgrade of a stored model written before format numbers (checkpoint 6, temporary: internals/migrations.md,
// "A stored model without a format number"). Its first `ginko release` on this platform converts it in the same
// transaction, or refuses and says why. Delete this file, its export and the two branches that call it (release.ts,
// cli/plan.ts) together.
import { msg } from './messages.ts'
import { ordered, roleTasks, KEEP_OLD } from './schema.ts'
import { namesOf } from './slug.ts'
import { rowKeysOf } from './fields.ts'
import { DAY_KEYS } from './time.ts'
import { SCHEMA_FORMAT, type Field, type Fields, type Json, type ListField, type MigrationDescriptor, type RowsField, type Schema } from './types.ts'
import type { SchemaChange } from './diff.ts'

type Raw = Record<string, unknown>
const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A stored model without a format number: the form a release on this platform converts first. */
export const beforeFormats = (schema: unknown): boolean => isRaw(schema) && schema.format === undefined

/**
 * The stored model in this platform's form, from the old model alone (raw JSON, never through checkSchema). It is the
 * left side of the release's diff: what the old form says the same way is written the new way, what it says no longer
 * goes (the site file states it now). Field and brick `retired` markers stay, so the diff still refuses to bring back a
 * retired field with its hidden values.
 */
export function upgradeStored(old: Raw): Schema {
  const { agents: _agents, retired: _retired, week, migrations, bricks, ...rest } = old
  const locales = Array.isArray(old.locales) ? old.locales as string[] : []
  return {
    format: SCHEMA_FORMAT,
    ...rest,
    week: upgradeWeek(week),
    migrations: (Array.isArray(migrations) ? migrations : []).map(upgradeMigration),
    bricks: Object.fromEntries(Object.entries(isRaw(bricks) ? bricks : {}).map(([key, brick]) => [key, upgradeBrick(brick as Raw, locales.length)])),
  } as unknown as Schema
}

/** `{ firstDay: 1..7, weekend: [6, 7] }` (ISO days) becomes `{ firstDay: 'mo', workdays: [...] }`; a new week stays. */
function upgradeWeek(week: unknown): Json {
  if (!isRaw(week) || typeof week.firstDay !== 'number') return (week ?? { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }) as Json
  const weekend = new Set(Array.isArray(week.weekend) ? week.weekend : [])
  return { firstDay: DAY_KEYS[week.firstDay - 1] ?? 'mo', workdays: DAY_KEYS.filter((_, i) => !weekend.has(i + 1)) }
}

/** A migration of one fill (`brick`, `fills`, `fingerprint`) as the ledger reads such a row (lib/ledger.ts). */
function upgradeMigration(m: unknown): MigrationDescriptor {
  const r = m as Raw
  if (Array.isArray(r.fill)) return r as unknown as MigrationDescriptor
  return { id: String(r.id), rename: [], remove: [], fill: [{ brick: String(r.brick), field: String(r.fills), fingerprint: String(r.fingerprint ?? '') }], keepOld: KEEP_OLD.days }
}

function upgradeBrick(brick: Raw, locales: number): Raw {
  const { visible, planned: _planned, plans, status, tasks, ...rest } = brick
  // Its own field record: planUpgrade turns a list into rows in it.
  const out: Raw = { ...rest, ...(isRaw(rest.fields) ? { fields: { ...rest.fields } } : {}) }
  // `visible: { mode: 'until' }` is `showUntil` under other names (D110); `always` was the default.
  if (isRaw(visible) && visible.mode === 'until') {
    out.showUntil = { field: visible.field, ...(visible.days === undefined ? {} : { plusDays: visible.days }), ...(visible.deleteExpired === undefined ? {} : { thenDelete: visible.deleteExpired }) }
  }
  // `status: { hours }` is the opening-hours rule (D100).
  if (isRaw(status) && status.hours !== undefined) out.status = { rule: 'opening-hours', ...(isRaw(status.hours) && typeof status.hours.plans === 'string' ? { plans: status.hours.plans } : {}) }
  else if (status !== undefined) out.status = status
  // Who must wait for a yes is a role's `withYes` now (D145).
  if (Array.isArray(tasks)) out.tasks = tasks.map((t) => { const { needsApproval: _n, ...task } = t as Raw; return task })
  if (brick.kind === 'collection') {
    // The name a list showed: the date of `plans`, else the first live text or long text in field order.
    if (!isRaw(out.listing)) {
      const fields = isRaw(brick.fields) ? brick.fields as Record<string, Field> : {}
      const title = isRaw(plans) && typeof plans.field === 'string' ? plans.field
        : ordered(fields).find(([, f]) => (f.type === 'text' || f.type === 'longtext') && !f.retired)?.[0]
      if (title) out.listing = { title }
    }
    // Absent meant `fallback` (resolve.ts before format numbers); a site with more than one language states it now.
    if (locales > 1 && out.untranslated === undefined) out.untranslated = 'fallback'
  }
  return out
}

/** A member or an open invitation of a site as stored before roles: `role` is `owner` or `staff`, `grants` its tasks. */
export interface OldPerson {
  id: string
  /** As the Team page names the person: their name, else their email. */
  who: string
  role: string
  grants?: readonly string[]
  /** Their assistant keys that are not revoked: they act as the person, so they follow the person's role. */
  keys: number
}

/** A stored entry as the upgrade reads it. */
export interface OldEntry { id: string; brick: string; data: Record<string, Json>; name?: string }

export interface UpgradePlan {
  /** The stored model converted (upgradeStored), with each list that becomes rows already a rows field. */
  schema: Schema
  /** Each list field that becomes rows, with the number of entries whose value converts. */
  rows: { brick: string; field: string; entries: number }[]
  /** Each text field that becomes an icon field (`format: 'icon'` in the site file), as its path. No value changes. */
  icons: string[]
  /** Entry id → the converted values of those fields. */
  values: Map<string, Record<string, Json>>
  /** Entry id → the name made for a collection entry that has none (fixed, as an import fixes made names). */
  names: Map<string, string>
  /** How many made names got `-2`, `-3`, … because another entry had the name. */
  numbered: number
  /**
   * Person id → the role of `next.roles` a staff member or invitation gets, with the old tasks the site file no longer
   * has (`gone`) and the tasks the role adds that the old model did not have (`added`).
   */
  roles: Map<string, { role: string; gone: string[]; added: string[] }>
  /** What the release cannot convert: it writes nothing and names each. */
  refused: SchemaChange[]
}

const no = (path: string, kind: string, m: ReturnType<typeof msg>, fix: ReturnType<typeof msg>): SchemaChange => ({ path, kind, ...m, fix: fix.message, fixMsg: { key: fix.key, ...(fix.params ? { params: fix.params } : {}) } })
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length
const listOf = (refs: readonly string[]) => (refs.length ? refs.join(', ') : '–')

/**
 * Everything the upgrade release does besides storing `next`, from the old model, the new one, the stored entries and
 * the people: the lists that become rows, the entry names, each staff member's role, and what it refuses. The server
 * applies it in the release transaction; `ginko check` and `ginko release` print it first.
 */
export function planUpgrade(old: Raw, next: Schema, entries: readonly OldEntry[], people: readonly OldPerson[]): UpgradePlan {
  const schema = upgradeStored(old)
  const refused: SchemaChange[] = []
  const rows: UpgradePlan['rows'] = []
  const values = new Map<string, Record<string, Json>>()
  const main = next.locales[0]!

  // A list becomes rows only where the site file declares rows and the list names each row once (its `unique` choice).
  for (const [brickKey, brick] of Object.entries(schema.bricks)) {
    const after = Object.hasOwn(next.bricks, brickKey) ? next.bricks[brickKey]! : undefined
    if (!after) continue
    for (const [name, field] of Object.entries(brick.fields)) {
      const target = after.fields[name]
      if (field.type !== 'list' || target?.type !== 'rows') continue
      const at = `${brickKey}.${name}`
      const keys = rowKeysOf(target, next.week)
      const by = (field as ListField).unique
      const column = by ? field.of[by] : undefined
      if (!by || column?.type !== 'choice' || !keys.every((k) => column.options.some((o) => o.value === k))) {
        refused.push(no(at, 'upgradeRowsShape', msg('diff.upgradeRowsShape', { at, rows: keys.join(', ') }), msg('diff.fix.rowsByMigration')))
        continue
      }
      const own = entries.filter((e) => e.brick === brickKey)
      const converted = own.map((e) => [e, rowsFromList(e.data[name], by, keys)] as const)
      // The stored field is converted even when a value cannot be: the release then names the values, not also the type.
      const bad = converted.filter(([, v]) => v === undefined).length
      if (bad) refused.push(no(at, 'upgradeRowsValue', msg('diff.upgradeRowsValue', { at, rows: keys.join(', '), count: bad }), msg('diff.fix.rowsByMigration')))
      else for (const [e, v] of converted) if (e.data[name] !== undefined) values.set(e.id, { ...values.get(e.id), [name]: v! })
      const { of, unique: _u, min: _min, max: _max, itemLabel: _l, default: given, type: _t, ...keep } = field as ListField & { default?: Json }
      const { [by]: _day, ...cells } = of
      const defaults = given === undefined ? undefined : rowsFromList(given, by, keys)
      brick.fields[name] = { ...keep, type: 'rows', rows: target.rows, of: cells, ...(defaults === undefined ? {} : { default: defaults }) } as unknown as RowsField
      if (!bad) rows.push({ brick: brickKey, field: name, entries: converted.filter(([e]) => e.data[name] !== undefined).length })
    }
  }

  // A plain text becomes an icon field where the site file says so (the docs pattern's icons since 0.19): the stored
  // value stays the text it is, so the converted model takes the format. The diff of a later release refuses a
  // changed format, and without this it would refuse the upgrade of every docs site.
  const icons: string[] = []
  const withIcons = (stored: Fields, target: Fields, at: string): Fields => Object.fromEntries(Object.entries(stored).map(([name, field]) => {
    const to = Object.hasOwn(target, name) ? target[name]! : undefined
    if (field.type === 'text' && to?.type === 'text' && field.format === undefined && to.format === 'icon') {
      icons.push(`${at}.${name}`)
      return [name, { ...field, format: 'icon' as const }]
    }
    if ((field.type === 'list' || field.type === 'rows') && (to?.type === 'list' || to?.type === 'rows')) return [name, { ...field, of: withIcons(field.of, to.of, `${at}.${name}`) }]
    return [name, field]
  }))
  for (const [brickKey, brick] of Object.entries(schema.bricks)) {
    if (Object.hasOwn(next.bricks, brickKey)) Object.assign(brick.fields, withIcons(brick.fields, next.bricks[brickKey]!.fields, brickKey))
  }

  // A name for every collection entry without one, from the new model's address or list title (D96).
  const names = new Map<string, string>()
  let numbered = 0
  for (const [brickKey, brick] of Object.entries(next.bricks)) {
    if (brick.kind !== 'collection' || !Object.hasOwn(schema.bricks, brickKey)) continue
    const own = entries.filter((e) => e.brick === brickKey)
    const unnamed = own.filter((e) => e.name === undefined)
    if (!unnamed.length) continue
    const taken = new Set(own.flatMap((e) => (e.name === undefined ? [] : [e.name])))
    const made = namesOf(brickKey, brick, main, unnamed.map((e) => ({ ...e.data, ...values.get(e.id) })), (n) => taken.has(n), () => numbered++)
    unnamed.forEach((e, i) => names.set(e.id, made[i]!))
  }

  // A staff member keeps exactly the tasks they had, compared on the tasks both models have (D189): an old task the site
  // file dropped cannot be held, and a task new in the site file was never theirs to have or not. The one role that
  // equals them there, never the nearest (D145); what drops out or comes new is said per person.
  const roles: UpgradePlan['roles'] = new Map()
  const yesOf = needsYes(old)
  const live = liveTasks(old)
  const nextTasks = new Set(Object.entries(next.bricks).flatMap(([key, brick]) => (brick.retired ? [] : (brick.tasks ?? []).map((t) => `${key}.${t.id}`))))
  const keys = Object.keys(next.roles ?? {})
  const inOld = (refs: readonly string[]) => refs.filter((r) => live.has(r))
  for (const person of people) {
    if (person.role !== 'staff') continue
    const had = [...new Set((person.grants ?? []).filter((g) => live.has(g)))]
    const gone = had.filter((g) => !nextTasks.has(g))
    const kept = had.filter((g) => nextTasks.has(g))
    const withYes = kept.filter((g) => yesOf.has(g))
    const fits = keys.filter((key) => { const r = roleTasks(next, key); return sameSet(inOld(r.held), kept) && sameSet(inOld(r.withYes), withYes) })
    if (fits.length === 1) {
      roles.set(person.id, { role: fits[0]!, gone, added: roleTasks(next, fits[0]!).held.filter((t) => !live.has(t)) })
      continue
    }
    const alone = kept.filter((g) => !yesOf.has(g))
    const params = { who: person.who, alone: listOf(alone), withYes: listOf(withYes), keys: person.keys, gone: listOf(gone), goneCount: gone.length }
    refused.push(fits.length === 0
      ? no(`roles`, 'upgradeRoleNone', msg('diff.upgradeRoleNone', params), msg('diff.fix.addRole'))
      : no(`roles`, 'upgradeRoleSeveral', msg('diff.upgradeRoleSeveral', { ...params, roles: fits.join(', ') }), msg('diff.fix.oneRole')))
  }
  return { schema, rows, icons, values, names, numbered, roles, refused }
}

/** A list with one row per row key (named by its `by` column) as rows; undefined when it is not exactly that. */
function rowsFromList(value: unknown, by: string, keys: readonly string[]): Json | undefined {
  if (!Array.isArray(value) || value.length !== keys.length) return undefined
  const out: Record<string, Json> = {}
  for (const row of value) {
    if (!isRaw(row) || typeof row[by] !== 'string' || !keys.includes(row[by]) || Object.hasOwn(out, row[by])) return undefined
    const { _id: _i, [by]: key, ...cells } = row
    out[key as string] = cells as Json
  }
  return out
}

/** `brick.task` of every task of a live brick in the old model. */
function liveTasks(old: Raw): Set<string> {
  const out = new Set<string>()
  for (const [key, brick] of Object.entries(isRaw(old.bricks) ? old.bricks : {})) {
    if (!isRaw(brick) || brick.retired || !Array.isArray(brick.tasks)) continue
    for (const t of brick.tasks) if (isRaw(t)) out.add(`${key}.${String(t.id)}`)
  }
  return out
}

/** The old tasks whose work went live only after an owner's yes (`needsApproval`). */
function needsYes(old: Raw): Set<string> {
  const out = new Set<string>()
  for (const [key, brick] of Object.entries(isRaw(old.bricks) ? old.bricks : {})) {
    if (!isRaw(brick) || !Array.isArray(brick.tasks)) continue
    for (const t of brick.tasks) if (isRaw(t) && t.needsApproval === true) out.add(`${key}.${String(t.id)}`)
  }
  return out
}
