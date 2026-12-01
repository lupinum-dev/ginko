// SPEC 5.1 step 4: the candidate the platform would build, computed here so the CLI can refuse
// a release before it is sent. The platform repeats the same work in sites.release (SPEC 5.2),
// so both must stay in step: same migration rules, same defaults, same validation.
import {
  siteProblems, defaultsFor, entryBytes, migrationSteps, stepValues, recheckAll, fitsBudget, isTranslatable, planDay, releaseData, SITE_BUDGET, validate, withPublishedOn,
  type Field, type Fields, type Json, type Locale, type Migration, type Schema, type SiteInput,
} from '../core/index.ts'
import { type Candidate, isObject, type ReleaseState, type Write } from './model.ts'
import { english, kib } from './report.ts'
import { statusRules } from '../patterns/rules.ts'

type Fill = NonNullable<Migration['fill']>[string]

/**
 * Builds the release candidate from the stored state and the local config. Runs every `fill` of the migration files
 * that the platform has not applied yet over every entry of its brick, deleted ones too. Writes are merged: one write
 * per entry, holding all target fields of the new migrations. `schema` is the platform schema of `site` (without file
 * bricks, CONTENT.md); `plan()` passes the one it built, with the descriptors of `migrations`.
 */
export async function buildCandidate(state: ReleaseState, site: SiteInput, schema: Schema, migrations: Readonly<Record<string, Migration>> = {}): Promise<Candidate> {
  const problems: Candidate['problems'] = siteProblems(site, statusRules, schema)
  const applied = new Set([...state.schema.migrations, ...state.migrations].map((m) => m.id))
  const fresh = schema.migrations.filter((m) => !applied.has(m.id))

  const writes = new Map<string, Record<string, Json>>()
  for (const [index, descriptor] of fresh.entries()) {
    // A fill sees the entry after the renames and removals of the new files up to and including its own (in order).
    const before = migrationSteps(fresh.slice(0, index + 1)).steps
    for (const target of descriptor.fill) {
      const fields = Object.hasOwn(schema.bricks, target.brick) ? schema.bricks[target.brick]!.fields : undefined
      const field = fields && Object.hasOwn(fields, target.field) ? fields[target.field] : undefined
      // A brick in files is not on the platform; a missing or slug target is refused by diffSchema.
      if (!fields || !field || field.type === 'slug') continue
      const compute = migrations[descriptor.id]?.fill?.[`${target.brick}.${target.field}`]
      if (!compute) continue
      for (const entry of state.entries) {
        if (entry.brick !== target.brick) continue
        let value: Json
        try {
          value = migrate(compute, field, fields, schema, stepValues(before.get(target.brick) ?? [], entry.data, 'replace'))
        } catch (error) {
          problems.push({ code: 'candidate.migrationFailed', message: `migrations/${descriptor.id}.ts fails for entry ${entry.id} (fill “${target.brick}.${target.field}”): ${error instanceof Error ? error.message : String(error)}` })
          continue
        }
        writes.set(entry.id, { ...writes.get(entry.id), [target.field]: value })
      }
    }
  }

  const { steps, gone } = migrationSteps(fresh)
  const changed: Candidate['changed'] = []
  const created: Candidate['created'] = []
  const checked: { id: string; brick: string; data: Record<string, Json>; draft: boolean; planned?: number }[] = []
  for (const [key, brick] of Object.entries(schema.bricks)) {
    if (!Object.hasOwn(state.schema.bricks, key)) {
      if (brick.kind === 'single') created.push({ brick: key, data: defaultsFor(brick.fields, schema.week) })
      continue
    }
    const all = recheckAll(state.schema, schema, key)
    for (const entry of state.entries) {
      if (entry.brick !== key) continue
      const next = releaseData(state.schema.bricks[key]!.fields, brick.fields, entry.data, writes.get(entry.id) ?? {}, [state.schema.week, schema.week], steps.get(key))
      if (next.roots.length) changed.push({ id: entry.id, brick: key, data: next.data })
      // A draft without a time may be incomplete, not badly formed (D115, mode `draft`); a planned one is checked with its
      // empty `publishedOn` filled by the plan's day (rule 9, D108). As sites.release does.
      if (next.roots.length || all) {
        const draft = entry.state === 'draft'
        checked.push({ id: entry.id, brick: key, data: next.data, draft: draft && entry.publishAt === undefined, ...(draft && entry.publishAt !== undefined ? { planned: entry.publishAt } : {}) })
      }
    }
  }

  // Every entry of a brick whose fields changed is checked, not only the written ones (break-it 9).
  for (const entry of checked) {
    const data = entry.planned === undefined ? entry.data : withPublishedOn(schema, entry.brick, entry.data, planDay(schema, entry.planned))
    for (const issue of (await validate(schema, entry.brick, data, { mode: entry.draft ? 'draft' : 'release' })).errors) {
      problems.push({ code: issue.detail ?? issue.key, message: `Entry ${entry.id} (${entry.brick}), ${issue.path || 'entry'}: ${english(issue)}` })
    }
  }
  for (const single of created) {
    for (const issue of (await validate(schema, single.brick, single.data, { mode: 'release' })).errors) {
      problems.push({ code: issue.detail ?? issue.key, message: `The new single brick “${single.brick}”, ${issue.path || 'entry'}: ${english(issue)}` })
    }
  }

  // Budget, as sites.release counts it (core SITE_BUDGET, entryBytes, fitsBudget): only the live entries this release
  // writes and the singles it creates must fit the entry limit, and only if they grow; removed entries count apart, in the
  // trash. The state carries no translation prints, so sizes here are of the data alone; the platform has the exact ones.
  const changedData = new Map(changed.map((c) => [c.id, c.data]))
  const bytes = { site: 0, largest: 0 }
  let siteBefore = 0
  const limit = `the limit is ${kib(SITE_BUDGET.entryBytes)}`
  for (const entry of state.entries) {
    // The entries of a removed brick are deleted for good by the release.
    if (entry.deletedAt !== null || gone.has(entry.brick)) continue
    const before = entryBytes(entry.data)
    const next = changedData.get(entry.id)
    const after = next ? entryBytes(next) : before
    siteBefore += before
    bytes.site += after
    bytes.largest = Math.max(bytes.largest, after)
    if (!fitsBudget(after, before, SITE_BUDGET.entryBytes)) problems.push({ code: 'candidate.entryTooLarge', message: `Entry ${entry.id} (${entry.brick}) would be ${kib(after)} after the release; ${limit}.` })
  }
  for (const single of created) {
    const size = entryBytes(single.data)
    bytes.site += size
    bytes.largest = Math.max(bytes.largest, size)
    if (size > SITE_BUDGET.entryBytes) problems.push({ code: 'candidate.singleTooLarge', message: `The new single brick “${single.brick}” would be ${kib(size)}; ${limit}.` })
  }
  if (!fitsBudget(bytes.site, siteBefore, SITE_BUDGET.siteBytes)) problems.push({ code: 'candidate.siteStorageFull', message: `The site would use ${kib(bytes.site)} of its ${kib(SITE_BUDGET.siteBytes)} of storage.` })

  // The limit counts live entries only, plus the singles this release creates (the platform checks the same in sites.release).
  const liveEntries = state.entries.filter((entry) => entry.deletedAt === null && !gone.has(entry.brick)).length
  if (liveEntries + created.length > SITE_BUDGET.entries) problems.push({ code: 'candidate.entryLimit', message: `The site has reached its limit of ${SITE_BUDGET.entries} entries.` })

  return {
    schema,
    writes: [...writes].map(([entry, fields]): Write => ({ entry, fields })),
    changed,
    created,
    problems,
    bytes,
  }
}

/**
 * Runs one fill of a migration file. A translatable target is called once per locale with the entry resolved
 * to that locale, and returns a Localized value; a locale without source stays empty. Any other
 * target is called once with the raw entry. A missing result is stored as null.
 */
function migrate(compute: Fill, field: Field, fields: Fields, schema: Schema, data: Record<string, Json>): Json {
  const mainLocale = schema.locales[0]!
  if (!isTranslatable(field)) {
    return compute(structuredClone(data), { locales: schema.locales, mainLocale }) ?? null
  }
  const out: Record<string, Json> = {}
  for (const locale of schema.locales) {
    const value = compute(forLocale(fields, data, locale), { locales: schema.locales, mainLocale, locale })
    if (value !== undefined && value !== null) out[locale] = value
  }
  return out
}

/** The entry with its translatable values (top level and inside the rows of lists and rows fields) resolved to one locale. A missing locale is left out. */
function forLocale(fields: Fields, data: Record<string, Json>, locale: Locale): Record<string, Json> {
  const out: Record<string, Json> = {}
  for (const [name, value] of Object.entries(data)) {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined
    if (field && isTranslatable(field)) {
      const picked = isObject(value) ? (value as Record<string, Json>)[locale] : undefined
      if (picked !== undefined) out[name] = picked
    } else if (field?.type === 'list' && Array.isArray(value)) {
      out[name] = value.map((row) => (isObject(row) ? forLocale(field.of, row as Record<string, Json>, locale) : row))
    } else if (field?.type === 'rows' && isObject(value)) {
      out[name] = Object.fromEntries(Object.entries(value as Record<string, Json>).map(([key, row]) => [key, isObject(row) ? forLocale(field.of, row as Record<string, Json>, locale) : row]))
    } else {
      out[name] = value
    }
  }
  return out
}
