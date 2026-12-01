// What a rename or removal of a migration file does to stored values, one function for both homes: `ginko migrate`
// on the files, the release on the platform's entries, unpublished changes, dated changes, proposals and views.
import type { MigrationDescriptor } from './types.ts'

/** One step on the values of one brick: a root field renamed or removed, or a row or column of a field removed. */
export type MigrationStep =
  | { kind: 'rename'; from: string; to: string }
  | { kind: 'remove'; field: string }
  | { kind: 'removeInner'; field: string; name: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The steps of these migrations, in their order (the ids sort by day), per brick; within one file the removals come
 * before the renames. `gone`: the bricks they remove.
 */
export function migrationSteps(migrations: readonly Pick<MigrationDescriptor, 'rename' | 'remove'>[]): { steps: Map<string, MigrationStep[]>; gone: Set<string> } {
  const steps = new Map<string, MigrationStep[]>()
  const gone = new Set<string>()
  const add = (brick: string, step: MigrationStep) => steps.set(brick, [...(steps.get(brick) ?? []), step])
  for (const m of migrations) {
    for (const path of m.remove) {
      const [brick, field, name] = path.split('.') as [string, string | undefined, string | undefined]
      if (field === undefined) gone.add(brick)
      else add(brick, name === undefined ? { kind: 'remove', field } : { kind: 'removeInner', field, name })
    }
    for (const { from, to } of m.rename) {
      const [brick, field] = from.split('.') as [string, string]
      add(brick, { kind: 'rename', from: field, to })
    }
  }
  return { steps, gone }
}

/** A step met a value it cannot place: the old and the new name both hold one. */
export class StepClash extends Error {
  constructor(from: string, to: string) {
    super(`holds both “${from}” and “${to}”, which ${from} is renamed to`)
  }
}

/**
 * Field values (an entry's data, the fields of a change, a file's keys) after the steps, as a copy. A rename onto a name
 * that holds a value throws StepClash, or with `replace` the renamed value wins (the platform: an old value kept under
 * that name is no field any more).
 */
export function stepValues<V>(steps: readonly MigrationStep[], values: Record<string, V>, clash: 'throw' | 'replace' = 'throw'): Record<string, V> {
  const out = structuredClone(values)
  for (const step of steps) {
    if (step.kind === 'rename') {
      if (!Object.hasOwn(out, step.from)) continue
      if (Object.hasOwn(out, step.to) && clash === 'throw') throw new StepClash(step.from, step.to)
      out[step.to] = out[step.from]!
      delete out[step.from]
    } else if (step.kind === 'remove') {
      delete out[step.field]
    } else {
      const value: unknown = out[step.field]
      // A list: the column in each row. Rows: the row, and the column in each row.
      if (Array.isArray(value)) {
        for (const row of value) if (isRecord(row)) delete row[step.name]
      } else if (isRecord(value)) {
        delete value[step.name]
        for (const row of Object.values(value)) if (isRecord(row)) delete row[step.name]
      }
    }
  }
  return out
}

/**
 * A leaf path (`items.r1a2b3c4d5.text`, `items.2.text`, `week.mo.open`, `image.alt`) after the steps, or undefined when
 * the steps remove it.
 */
export function stepPath(steps: readonly MigrationStep[], path: string): string | undefined {
  const parts = path.split('.')
  for (const step of steps) {
    if (step.kind === 'rename') {
      if (parts[0] === step.from) parts[0] = step.to
    } else if (parts[0] === step.field && (step.kind === 'remove' || parts[1] === step.name || parts[2] === step.name)) {
      return undefined
    }
  }
  return parts.join('.')
}

/** A record keyed by root field (fieldRevs, the revs of a change, a view's sort): renamed keys move, removed ones go. */
export function stepRoots<V>(steps: readonly MigrationStep[], record: Record<string, V>): Record<string, V> {
  const out = { ...record }
  for (const step of steps) {
    if (step.kind === 'rename' && Object.hasOwn(out, step.from)) {
      out[step.to] = out[step.from]!
      delete out[step.from]
    } else if (step.kind === 'remove') delete out[step.field]
  }
  return out
}

/** Prints (leaf path → locale → print) after the steps: they move with their text, and go with it. */
export function stepPrints<P>(steps: readonly MigrationStep[], prints: Record<string, P>): Record<string, P> {
  return Object.fromEntries(Object.entries(prints).flatMap(([path, p]) => {
    const now = stepPath(steps, path)
    return now === undefined ? [] : [[now, p] as const]
  }))
}

/** The name each renamed field had before the steps (a chain a → b → c gives c → a). */
export function renamedFrom(steps: readonly MigrationStep[]): Map<string, string> {
  const was = new Map<string, string>()
  for (const step of steps) {
    if (step.kind !== 'rename') continue
    was.set(step.to, was.get(step.from) ?? step.from)
    was.delete(step.from)
  }
  return was
}
