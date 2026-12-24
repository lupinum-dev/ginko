// The checks and small reads that every entry write shares (convex/entries.ts registers the operations; lib/entries/*
// holds their bodies, and nothing here is registered, so `api.entries.*` stays the only path).
import type { Brick, CollectionBrick, Field, Json, Label } from '@lupinum/ginko'
import { changeRefusal, labelOf as labelIn, validate, withPublishedOn, entryPeriod, type Schema, type ValidationResult } from '@lupinum/ginko/internal'
import type { Doc, Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { fail, type Actor } from '../access'
import { periodParams, periodStartOf, repeatsOf } from '../periods'
import { rootOf, type Data } from '../content'
import { labeler, type Who } from '../names'
import { DEFAULT_LOCALE, t } from '../i18n'
import type { Pending } from '../pending'
import { lookupsFor } from '../write'
import { fieldNames } from '../dated'

export function liveField(brick: Schema['bricks'][string], key: string): Field {
  const field = Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
  if (!field || field.retired) fail('INVALID', 'errors.fieldNoLongerExists', { key }, { field: key })
  return field
}

/** Refuses `roots` when one may not be in a dated change (`changeRefusal`), naming those fields in the brick's order. */
export function refuseUndatable(schema: Schema, entry: Doc<'entries'>, brick: Schema['bricks'][string], roots: readonly string[]) {
  const refused = roots.filter((r) => changeRefusal(schema, brick, r) !== undefined).sort((a, b) => fieldOrder(brick, a) - fieldOrder(brick, b))
  if (refused.length) fail('INVALID', 'errors.fieldsCannotDate', { fields: labelIn(fieldNames(schema, entry.brick, refused), schema.locales[0]!, schema.locales[0]!) }, { fields: refused })
}

export function brickOf(schema: Schema, entry: Doc<'entries'>) {
  const brick = Object.hasOwn(schema.bricks, entry.brick) ? schema.bricks[entry.brick] : undefined
  if (!brick || brick.retired) fail('INVALID', 'errors.brickNoLongerEditable')
  return brick
}

export function current(entry: Doc<'entries'>): Json {
  return { entry: entry._id, rev: entry.rev, data: entry.data as Json, fieldRevs: entry.fieldRevs, deleted: !!entry.deletedAt }
}

/**
 * Who made the newest change of each conflicting root, for the conflict panel ("anna@… hat „…“ hinzugefügt").
 * Only the changes after the person's base are read, newest first, and only on this failing path.
 */
export async function conflictAuthors(ctx: QueryCtx, actor: Actor, entry: Doc<'entries'>, roots: string[], baseRev: number, held: Pending | null): Promise<Record<string, Who>> {
  const names = await labeler(ctx, actor)
  const by: Record<string, Who> = {}
  const open = new Set(roots)
  // A field saved as an unpublished change after the base has no history line yet: its saver is the last one.
  for (const root of roots) {
    if (held && (held.revs[root] ?? 0) > baseRev && open.delete(root)) by[root] = await names.who(held.by)
  }
  for await (const change of ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry._id)).order('desc')) {
    if (!open.size || (change.entryRev !== undefined && change.entryRev <= baseRev)) break
    for (const root of change.fields ?? []) {
      if (!open.delete(root)) continue
      by[root] = await names.who(change.actor)
    }
  }
  return by
}

/**
 * Rule 1 of `repeats`: a brick with `repeats` holds at most one entry per period, counted over drafts, planned and online
 * entries; the trash does not count. Checked on every write that can put an entry on a period: create, save, restore,
 * revert and undo. `self` is the entry being written, `changed` its changed fields (a write that keeps the start is not
 * checked). A create or save is refused at the start field, so the Studio's form shows it there; a restore or undo has
 * no form, so its message says it (`whole`).
 */
export async function refuseSecondEntry(ctx: QueryCtx, actor: Actor, brickKey: string, brick: Brick, data: Data, o: { self?: Id<'entries'>; changed?: readonly string[]; whole?: boolean } = {}) {
  const repeats = repeatsOf(brick)
  const field = repeats?.start
  if (!repeats || !field || data[field] === undefined || (o.changed && !o.changed.includes(field))) return
  const schema = actor.site.schema as Schema
  const period = entryPeriod(repeats, schema.week, data)
  if (!period || !(await rowsOf(ctx, actor.site._id, brickKey)).some((r) => r._id !== o.self && !r.deletedAt && periodStartOf(schema, repeats, r) === period.start)) return
  const { params, days } = periodParams(period)
  const issue = { path: field, code: 'periodTaken', key: 'errors.periodTaken', params, message: t(DEFAULT_LOCALE, 'errors.periodTaken', params) }
  fail('INVALID', o.whole ? 'errors.periodTaken' : 'errors.pleaseCheckMarkedFields', o.whole ? params : undefined, { errors: [issue], ...days })
}

/**
 * The answer of a save or revert that had nothing to write: the entry as it is, and no history row. A named type, so
 * the answers that wrote one keep `change` as a required field instead of an optional one (which JSON cannot hold).
 */
export type Unchanged = { entry: Id<'entries'>; rev: number; contentRev: number; warnings: Json[] }

export const fieldOrder = (brick: Brick, key: string) => {
  const at = Object.keys(brick.fields).indexOf(key)
  return at === -1 ? Number.MAX_SAFE_INTEGER : at
}

export function structuralBrick(schema: Schema, key: string): CollectionBrick {
  const brick = Object.hasOwn(schema.bricks, key) ? schema.bricks[key] : undefined
  if (!brick || brick.retired) fail('INVALID', 'errors.brickNoLongerEditable')
  if (brick.kind !== 'collection') fail('INVALID', 'errors.brickNotCollection', undefined, { brick: key })
  return brick
}

/** Every row of a brick in order, deleted ones included: their order values stay in use. */
export function rowsOf(ctx: QueryCtx, site: Id<'sites'>, brick: string) {
  return ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site).eq('brick', brick)).collect()
}

export const stateOf = (entry: Doc<'entries'>) => entry.state ?? 'live'

/** What the UI needs to show an entry's place in its life: deleted, draft, scheduled or live (SPEC 15). */
export const lifeStateOf = (entry: Doc<'entries'>): Json => ({
  entry: entry._id, lifeRev: entry.lifeRev, deleted: !!entry.deletedAt, state: stateOf(entry),
  ...(entry.publishAt === undefined ? {} : { publishAt: entry.publishAt }),
})

type Issue = ValidationResult['errors'][number]

/**
 * The full check of a draft that goes online or gets a time (D101): every rule of the schema, as a create runs it.
 * A draft may hold what a create refuses (a draft without a time may be incomplete, D115; an import keeps
 * what fits the shape; a referenced entry was removed since; a field became required), so passing as a draft says
 * nothing about going online. The field errors; empty: it passes.
 * `publishedOn`: the day an empty `publishedOn` field gets on the way online, so it counts as filled (D108); `false`
 * where nothing fills it (a restore, D109), so an empty required date fails.
 */
export async function onlineErrors(ctx: QueryCtx, site: Id<'sites'>, schema: Schema, entry: { brick: string; data: unknown }, publishedOn: string | false): Promise<Issue[]> {
  const fields = structuralBrick(schema, entry.brick).fields
  const data = publishedOn === false ? entry.data as Data : withPublishedOn(schema, entry.brick, entry.data as Data, publishedOn)
  return (await validate(schema, entry.brick, data, { mode: 'create', ...(await lookupsFor(ctx, site, fields, data)) })).errors
}

/** Refuses a write with the field errors of `onlineErrors`, as the form shows them. */
export function refuseOnlineErrors(errors: Issue[]) {
  if (errors.length) fail('INVALID', 'errors.pleaseCheckMarkedFields', undefined, { errors: errors as unknown as Json })
}

/** The fields of the errors, by their label in each language: what the history names when a plan stopped. */
export function failedFields(schema: Schema, brickKey: string, errors: Issue[]): { fields: Label; count: number } {
  const brick = structuralBrick(schema, brickKey)
  const roots = [...new Set(errors.map((e) => rootOf(e.path)).filter((r) => Object.hasOwn(brick.fields, r)))]
  return { fields: fieldNames(schema, brickKey, roots), count: roots.length }
}
