// Old field names after a rename (D4, keepOld): a website built before the release still reads the old name, so for
// `keepOld` days after the release that applied the rename the bundle answers the old name beside the new one, in every
// build. After that day nothing; a removed field answers nothing from its release on. Only the platform keeps the
// ledger that dates a rename; files have none.
import type { Bundle } from './bundle.ts'
import type { SchemaChange } from './diff.ts'
import { bare, msg } from './messages.ts'
import { addDays, todayIn } from './time.ts'
import type { MigrationDescriptor, Schema } from './types.ts'

/** A migration of the ledger with the time of the release that applied it (ms). */
export type DatedMigration = Pick<MigrationDescriptor, 'rename' | 'remove' | 'keepOld'> & { at: number }

/** An old name the bundle still answers: `from` gets the value of the field's name today, `to`, until the day `until`. */
export interface OldName { brick: string; from: string; to: string; until: string }

/** The first day an old name is no longer answered (and free for a new field): `keepOld` days after the release day. */
export function oldNameUntil(at: number, keepOld: number, timeZone: string): string {
  return addDays(todayIn(timeZone, new Date(at)), keepOld)
}

/**
 * The renames of `migrations` (in id order) whose `keepOld` days are not over on `today`, each with the name its field
 * has after the later migrations: `name` follows later renames (a → b → c ends at c) and is undefined once a later
 * migration removed the field; `last` is the name it had before that.
 */
function openRenames(migrations: readonly DatedMigration[], timeZone: string, today: string) {
  const out: { brick: string; from: string; name: string | undefined; last: string; until: string }[] = []
  migrations.forEach((m, i) => {
    for (const rename of m.rename) {
      const [brick, from] = rename.from.split('.') as [string, string]
      const until = oldNameUntil(m.at, m.keepOld, timeZone)
      if (until <= today) continue
      let name: string | undefined = rename.to
      let last = rename.to
      for (const later of migrations.slice(i + 1)) {
        if (name === undefined) break
        if (later.remove.includes(`${brick}.${name}`)) name = undefined
        else last = name = later.rename.find((r) => r.from === `${brick}.${name}`)?.to ?? name
      }
      out.push({ brick, from, name, last, until })
    }
  })
  return out
}

/**
 * The old names still answered on `today`, from the migrations in id order. A rename followed by later renames answers
 * with the field's name today (a → b → c: a and b answer c); one whose field was removed later, is not in `schema`, or
 * has its old name again (a → b → a), answers nothing.
 */
export function answeredOldNames(migrations: readonly DatedMigration[], schema: Schema, today: string): OldName[] {
  return openRenames(migrations, schema.timeZone, today).flatMap(({ brick, from, name, until }) =>
    // A rename taken back (a → b, then b → a) ends at its own name: the field has it again, nothing to answer.
    name !== undefined && name !== from && schema.bricks[brick]?.fields[name] ? [{ brick, from, to: name, until }] : [])
}

/**
 * The first field of `next` that takes an old name before its day (a release refuses it): a website built before the
 * rename still reads that name. This holds also when the renamed field was removed later; only the field itself may
 * take its old name back. `migrations` are the applied ones and the new ones, in the order of their releases.
 */
export function takenOldName(migrations: readonly DatedMigration[], next: Schema, today: string): OldName | undefined {
  const taken = openRenames(migrations, next.timeZone, today).find(({ brick, from, name }) => name !== from && next.bricks[brick]?.fields[from])
  return taken && { brick: taken.brick, from: taken.from, to: taken.name ?? taken.last, until: taken.until }
}

/**
 * `takenOldName` as a rejected schema change, the one sentence `ginko check`, `ginko release` and the platform's release
 * give. `migrations` without a time (a stored copy from before the ledger) answer nothing.
 */
export function oldNameRejection(migrations: readonly DatedMigration[], next: Schema, today: string): SchemaChange | undefined {
  const taken = takenOldName(migrations, next, today)
  if (!taken) return undefined
  const path = `${taken.brick}.${taken.from}`
  const fix = msg('diff.fix.otherNameOrWait', { until: taken.until })
  return { path, kind: 'oldNameStillAnswered', ...msg('diff.oldNameStillAnswered', { path, to: taken.to, until: taken.until }), fix: fix.message, fixMsg: bare(fix) }
}

/**
 * The bundle with each old name answered beside its field: in `data`, the `fallback` leaves, and the data of `upcoming`
 * and `holding`. An old name that is a field of `schema` again is left alone (a release refuses that while it is
 * answered).
 */
export function withOldNames(bundle: Bundle, schema: Schema, names: readonly OldName[]): Bundle {
  for (const { brick, from, to } of names) {
    const target = bundle.bricks[brick]
    if (!target || schema.bricks[brick]?.fields[from]) continue
    const answer = (data: Record<string, unknown>) => { if (Object.hasOwn(data, to)) data[from] = data[to] }
    const fallback = (leaves: string[]) => {
      for (const leaf of [...leaves]) if (leaf === to || leaf.startsWith(`${to}.`)) leaves.push(from + leaf.slice(to.length))
    }
    for (const item of target.kind === 'single' ? [target] : target.items) {
      answer(item.data)
      fallback(item.fallback)
      for (const u of item.upcoming ?? []) answer(u.data)
      for (const h of item.holding ?? []) { answer(h.data); answer(h.normal) }
    }
  }
  return bundle
}
