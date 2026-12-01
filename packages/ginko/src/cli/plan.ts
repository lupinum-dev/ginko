// SPEC 5.1 steps 2–4 as one pure function: the local schema against the stored state. Used by
// `ginko release` (then sends it) and `ginko check` (then only reports it).
import { checkSchema, diffSchema, linkTargets, migrationSteps, oldNameRejection, platformSchema, serializeSchema, todayIn, type Json, type Migration, type MigrationDescriptor, type Schema, type SchemaChange, type SiteInput } from '../core/index.ts'
import { buildCandidate } from './candidate.ts'
import type { Candidate, ReleaseState } from './model.ts'
import { statusRules } from '../patterns/rules.ts'

export interface Plan {
  schema: Schema
  /** Allowed changes, for the report. */
  changes: SchemaChange[]
  /** Rejected changes. Non-empty: the release stops here and `candidate` is null. */
  rejected: SchemaChange[]
  candidate: Candidate | null
  /** What the new migrations delete or move in production, with the number of entries: the report names it first (D4). */
  removals: string[]
}

/** `migrations`: the files of migrations/ by id (loadMigrations). */
export async function plan(state: ReleaseState, site: SiteInput, migrations: Readonly<Record<string, Migration>> = {}): Promise<Plan> {
  // File bricks (CONTENT.md) never reach the platform.
  const schema = platformSchema(serializeSchema(site, migrations))
  // A schema that is not well-formed gets no diff: diffSchema assumes valid input, and its answers
  // (e.g. a "removed" language for a doubled one) would hide the real problem, which the candidate reports.
  if (checkSchema(schema, statusRules).length > 0) return { schema, changes: [], rejected: [], candidate: await buildCandidate(state, site, schema, migrations), removals: [] }
  // The ledger of applied migrations overrides the schema's copy, as in sites.release (SPEC 5.2 step 3).
  const known = new Map<string, MigrationDescriptor>()
  for (const m of [...state.schema.migrations, ...state.migrations]) known.set(m.id, { id: m.id, rename: m.rename, remove: m.remove, fill: m.fill, keepOld: m.keepOld })
  const { changes, rejected } = diffSchema({ ...state.schema, migrations: [...known.values()] }, schema)
  // The platform's release refuses a new field that takes an old name still answered (D4, keepOld): same rejection here.
  const dated = [...state.migrations.flatMap((m) => (m.at === undefined ? [] : [{ ...m, at: m.at }])).sort((a, b) => a.at - b.at), ...schema.migrations.filter((m) => !known.has(m.id)).map((m) => ({ ...m, at: Date.now() }))]
  const reused = oldNameRejection(dated, schema, todayIn(schema.timeZone))
  if (reused) rejected.push(reused)
  const removals = removalLines(state, schema, schema.migrations.filter((m) => !known.has(m.id)))
  if (rejected.length > 0) return { schema, changes, rejected, candidate: null, removals }
  return { schema, changes, rejected, candidate: await buildCandidate(state, site, schema, migrations), removals }
}

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === 'object' && value !== null && !Array.isArray(value)
const filled = (value: Json | undefined) => value !== undefined && value !== null

/**
 * One line per brick, field, row or column the new migrations remove or rename in production, with the entries it
 * touches (the trash included): a removed brick's entries go for good, a removed field's values go.
 */
export function removalLines(state: ReleaseState, next: Schema, fresh: readonly MigrationDescriptor[]): string[] {
  const { steps, gone } = migrationSteps(fresh)
  const entries = (brick: string) => state.entries.filter((e) => e.brick === brick)
  const count = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`
  const lines: string[] = []
  for (const brick of gone) {
    if (!Object.hasOwn(state.schema.bricks, brick) || Object.hasOwn(next.bricks, brick)) continue
    const all = entries(brick)
    const trash = all.filter((e) => e.deletedAt !== null).length
    lines.push(`Removing the brick “${brick}” deletes its ${count(all.length)} for good${trash ? ` (${trash} of them in the trash)` : ''}.`)
    // A note, not a refusal (as for one entry removed in the Studio): such a link shows as plain text after the release
    // (resolveRouteLinks marks it broken, the page unwraps it). Only the stored values of the remaining entries outside
    // the trash are read; unpublished, dated and proposed values are not looked at. An entry is named as diff and push
    // name it: `<brick>` for a single, `<brick>/<name>` for a collection entry (its id while it has no name).
    const linking = state.entries.filter((e) => e.deletedAt === null && !gone.has(e.brick) && Object.hasOwn(state.schema.bricks, e.brick)
      && [...linkTargets(state.schema.bricks[e.brick]!.fields, e.data)].some((href) => href.startsWith(`$${brick}.`)))
      .map((e) => (state.schema.bricks[e.brick]!.kind === 'single' ? e.brick : `${e.brick}/${e.name ?? e.id}`))
    if (linking.length) {
      const named = linking.slice(0, 10).join(', ') + (linking.length > 10 ? ` and ${linking.length - 10} more` : '')
      const [entries, its] = linking.length === 1 ? ['entry links', 'its'] : ['entries link', 'their']
      lines.push(`${linking.length} ${entries} into “${brick}”. After the release ${its} links there show as plain text: ${named}.`)
    }
  }
  for (const [brick, list] of steps) {
    if (!Object.hasOwn(state.schema.bricks, brick) || !Object.hasOwn(next.bricks, brick)) continue
    for (const step of list) {
      if (step.kind === 'rename') {
        lines.push(`Renaming “${brick}.${step.from}” to “${step.to}” moves its value in ${count(entries(brick).filter((e) => filled(e.data[step.from])).length)}.`)
      } else if (step.kind === 'remove') {
        lines.push(`Removing “${brick}.${step.field}” deletes its value in ${count(entries(brick).filter((e) => filled(e.data[step.field])).length)}.`)
      } else {
        const holds = (value: Json | undefined) => (Array.isArray(value) ? value.some((row) => isRecord(row) && filled(row[step.name]))
          : isRecord(value) && (filled(value[step.name]) || Object.values(value).some((row) => isRecord(row) && filled(row[step.name]))))
        lines.push(`Removing “${brick}.${step.field}.${step.name}” deletes its values in ${count(entries(brick).filter((e) => holds(e.data[step.field])).length)}.`)
      }
    }
  }
  return lines
}
