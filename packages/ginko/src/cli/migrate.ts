// `ginko migrate [--dry-run]`: the files under content/ follow the files of migrations/. A rename moves the key, a
// removal deletes it (a removed row or column in every row), in the front matter or the keys of a `.yml`, in every
// language's file, in each `$changes[].set` and in `$outdated`; a removed brick loses its files.
//
// A step is due only while ginko.config.ts agrees: the old name is gone from it and the new one (or a later step that
// handles it) is there. So a second run, or an old migration file, changes nothing, and no record of applied files is
// needed. The planned files are written into a staging copy of content/ first; only when that copy reads with the new
// config without an error in the bricks that change is anything written. CSV and JSON files have no writer: a file that
// needs a change is listed as one to change by hand (exit 1), and the rest is written.
import { cp, mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Field, Fields, MigrationDescriptor } from '../core/types.ts'
import { checkSite, migrationDescriptors, rowKeysOf, serializeSchema, StepClash, stepPath, stepRoots, stepValues, type Migration, type MigrationStep, type Schema, type SiteInput } from '../core/index.ts'
import { CliError, isObject } from './model.ts'
import { NOTE_DIR, readNote, rootsOf, sha256Of, writeNote } from './note.ts'
import { filesOf, outdatedOf } from './pull-bricks.ts'
import { statusRules } from '../patterns/rules.ts'

type Content = typeof import('@lupinum/ginko-content')

export interface MigrateInput {
  config: SiteInput
  /** The files of migrations/ by id (loadMigrations). */
  migrations: Readonly<Record<string, Migration>>
  /** The folder of ginko.config.ts: content/, public/ and the pull note are below it. */
  root: string
  dryRun: boolean
  log: (line: string) => void
  content: Content
  now?: Date
}

/** What is due: the steps per brick that ginko.config.ts still has, the bricks it no longer has, and the file of each step. */
export interface MigratePlan { steps: Map<string, MigrationStep[]>; gone: Set<string>; fileOf: Map<MigrationStep, string> }

/** The rows and columns of a field: what a three-part removal (`brick.field.name`) names. */
const innerNames = (field: Field, schema: Schema): string[] =>
  field.type === 'rows' ? [...rowKeysOf(field, schema.week), ...Object.keys(field.of)] : field.type === 'list' ? Object.keys(field.of) : []

/**
 * The due steps. A rename is due when its old name is gone from the config and its new name is in it, or a later
 * step handles the new name (a → b in one file, b → c in a later one); a removal when the name is gone from the config.
 * Within one file the removals come before the renames.
 */
export function duePlan(schema: Schema, descriptors: readonly MigrationDescriptor[]): MigratePlan {
  const gone = new Set<string>()
  const steps = new Map<string, MigrationStep[]>()
  // Per brick: the names a file may hold because the config has them or a later step handles them.
  const handled = new Map<string, Set<string>>()
  const handledOf = (brick: string) => {
    if (!handled.has(brick)) handled.set(brick, new Set(Object.keys(schema.bricks[brick]!.fields)))
    return handled.get(brick)!
  }
  const reversed: { brick: string; step: MigrationStep }[] = []
  const fileOf = new Map<MigrationStep, string>()
  for (const d of [...descriptors].reverse()) {
    const at = reversed.length
    for (const { from, to } of [...d.rename].reverse()) {
      const [brick, field] = from.split('.') as [string, string]
      if (!schema.bricks[brick] || schema.bricks[brick].fields[field] || !handledOf(brick).has(to)) continue
      handledOf(brick).add(field)
      reversed.push({ brick, step: { kind: 'rename', from: field, to } })
    }
    for (const path of [...d.remove].reverse()) {
      const [brick, field, name] = path.split('.') as [string, string | undefined, string | undefined]
      const now = schema.bricks[brick]
      if (field === undefined) {
        if (!now) gone.add(brick)
        continue
      }
      if (!now) continue
      const def = now.fields[field]
      if (name === undefined) {
        if (def) continue
        handledOf(brick).add(field)
        reversed.push({ brick, step: { kind: 'remove', field } })
      } else if (def && !innerNames(def, schema).includes(name)) {
        reversed.push({ brick, step: { kind: 'removeInner', field, name } })
      }
    }
    for (const { step } of reversed.slice(at)) fileOf.set(step, `migrations/${d.id}.ts`)
  }
  for (const { brick, step } of reversed.reverse()) steps.set(brick, [...(steps.get(brick) ?? []), step])
  return { steps, gone, fileOf }
}

type Touched = Set<MigrationStep>

/** `stepValues`, one step at a time: each step that changes `values` is added to `touched`. */
function stepped<V>(steps: readonly MigrationStep[], values: Record<string, V>, touched: Touched): Record<string, V> {
  let out = values
  for (const step of steps) {
    const next = stepValues([step], out)
    if (JSON.stringify(next) !== JSON.stringify(out)) touched.add(step)
    out = next
  }
  return out
}

/** `stepPath`, one step at a time: each step that moves or drops `path` is added to `touched`. */
function steppedPath(steps: readonly MigrationStep[], path: string, touched: Touched): string | undefined {
  let out: string | undefined = path
  for (const step of steps) {
    if (out === undefined) break
    const next = stepPath([step], out)
    if (next !== out) touched.add(step)
    out = next
  }
  return out
}

/**
 * The edit of one file's keys: the fields, each dated change's `set` (a change left with nothing goes, and its place
 * is given to `dropped` with the steps that emptied it) and `$outdated`. A translation file's `$changes` holds names by
 * position: it loses the rows of the places its main file lost (`gone`). Every step that changes the file is added to
 * `touched`, so its line can name the migration files.
 */
function editOf(steps: readonly MigrationStep[], touched: Touched, gone: ReadonlyMap<number, Touched> = new Map(), dropped?: Map<number, Touched>) {
  return (file: Record<string, unknown>): Record<string, unknown> => {
    const keys = stepped(steps, file, touched)
    if (Array.isArray(keys.$changes)) {
      const changes = keys.$changes.flatMap((change: unknown, i) => {
        const lost = gone.get(i)
        if (lost) {
          for (const step of lost) touched.add(step)
          return []
        }
        if (!isObject(change) || !isObject(change.set)) return [change]
        const own: Touched = new Set()
        const set = stepped(steps, change.set, own)
        for (const step of own) touched.add(step)
        if (Object.keys(set).length) return [{ ...change, set }]
        dropped?.set(i, own)
        return []
      })
      if (changes.length) keys.$changes = changes
      else delete keys.$changes
    }
    if (typeof keys.$outdated === 'string') {
      const path = steppedPath(steps, keys.$outdated, touched)
      if (path === undefined) delete keys.$outdated
      else keys.$outdated = path
    } else if (Array.isArray(keys.$outdated)) {
      const paths = keys.$outdated.flatMap((p: unknown) => (typeof p === 'string' ? (steppedPath(steps, p, touched) ?? []) : [p]))
      if (paths.length) keys.$outdated = paths
      else delete keys.$outdated
    }
    return keys
  }
}

/** The names the steps look for: an old name, a removed field or row or column. */
const namesOf = (steps: readonly MigrationStep[]) => new Set(steps.map((s) => (s.kind === 'rename' ? s.from : s.kind === 'remove' ? s.field : s.name)))

/** Whether a CSV or JSON file holds a name the steps change: a header cell, or a key anywhere in the JSON. */
function needsHand(ext: string, text: string, names: ReadonlySet<string>): boolean {
  if (ext === 'csv') {
    const header = text.split(/\r?\n/, 1)[0] ?? ''
    return header.split(/[,;\t]/).some((cell) => names.has(cell.trim().replace(/^"|"$/g, '')))
  }
  const keys = new Set<string>()
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk)
    else if (isObject(value)) for (const [k, v] of Object.entries(value)) { keys.add(k); walk(v) }
  }
  try { walk(JSON.parse(text)) } catch { return false }
  return [...names].some((n) => keys.has(n))
}

type Op = { kind: 'write'; rel: string; text: string } | { kind: 'remove'; rel: string }

async function apply(dir: string, ops: readonly Op[]): Promise<void> {
  for (const op of ops) {
    if (op.kind === 'remove') await rm(join(dir, op.rel), { force: true })
    else {
      await mkdir(dirname(join(dir, op.rel)), { recursive: true })
      await writeFile(join(dir, op.rel), op.text)
    }
  }
}

export async function migrateFiles(input: MigrateInput) {
  const { root, content, log } = input
  const schema = serializeSchema(input.config, input.migrations)
  const problems = checkSite(input.config, statusRules, schema)
  if (problems.length) throw new CliError(['ginko.config.ts is invalid, so nothing was changed:', ...problems.map((p) => `  ✗ ${p}`)].join('\n'))
  const main = schema.locales[0]!
  const contentDir = join(root, 'content')
  const plan = duePlan(schema, migrationDescriptors(input.migrations))

  const ops: Op[] = []
  const lines: string[] = []
  const manual: string[] = []
  const refused: string[] = []
  // The text of every file of a changing brick before the run, by path under content/.
  const before = new Map<string, string>()
  const skip = new Set<string>()

  for (const brick of plan.gone) {
    const files = [...await filesOf(contentDir, brick, true, schema.locales), ...await filesOf(contentDir, brick, false, schema.locales)]
    for (const file of files) {
      ops.push({ kind: 'remove', rel: file.rel })
      lines.push(`removed content/${file.rel} (the brick “${brick}” is removed)`)
    }
  }
  for (const [brickKey, steps] of plan.steps) {
    const brick = schema.bricks[brickKey]!
    const names = namesOf(steps)
    const files = await filesOf(contentDir, brickKey, brick.kind === 'collection', schema.locales)
    const isMain = (file: { locale?: string }) => file.locale === undefined || file.locale === main
    // The places of the changes each main file loses, by entry: its translation files lose the same rows of names.
    const entryOf = (file: { rel: string; name: string }) => `${file.rel.slice(0, file.rel.lastIndexOf('/') + 1)}${file.name}`
    const goneOf = new Map<string, Map<number, Touched>>()
    for (const file of files.filter((f) => isMain(f) && f.ext !== 'csv' && f.ext !== 'json')) {
      const dropped = new Map<number, Touched>()
      try {
        content.rewriteFile({ schema, brick: brickKey, locale: main, file: file.rel, existing: await readFile(join(contentDir, file.rel), 'utf8'), edit: editOf(steps, new Set(), undefined, dropped) })
      } catch (error) {
        if (!(error instanceof StepClash)) throw error
      }
      if (dropped.size) goneOf.set(entryOf(file), dropped)
    }
    for (const file of files) {
      const text = await readFile(join(contentDir, file.rel), 'utf8')
      before.set(file.rel, text)
      if (file.ext === 'csv' || file.ext === 'json') {
        if (!needsHand(file.ext, text, names)) continue
        skip.add(file.rel)
        manual.push(`content/${file.rel}: change this file by hand: ginko migrate does not write ${file.ext.toUpperCase()} files (${describe(steps)}).`)
        continue
      }
      let next: string | undefined
      const touched: Touched = new Set()
      try {
        next = content.rewriteFile({ schema, brick: brickKey, locale: file.locale ?? main, file: file.rel, existing: text, edit: editOf(steps, touched, isMain(file) ? undefined : goneOf.get(entryOf(file))) })
      } catch (error) {
        if (!(error instanceof StepClash)) throw error
        skip.add(file.rel)
        refused.push(`content/${file.rel}: not changed. It ${error.message}. Keep one of them and run ginko migrate again.`)
        continue
      }
      if (next === text) continue
      const by = [...new Set(steps.filter((s) => touched.has(s)).map((s) => plan.fileOf.get(s)!))].join(', ')
      if (next === undefined) {
        ops.push({ kind: 'remove', rel: file.rel })
        lines.push(`removed content/${file.rel} (nothing left in it; ${by})`)
      } else {
        ops.push({ kind: 'write', rel: file.rel, text: next })
        lines.push(`rewrote content/${file.rel} (${by})`)
      }
    }
  }

  // `fill` runs only in a release, on the platform's entries. A fill for a brick in files is named while one of its
  // entries has no value for the field: the values are written by hand.
  const notRun: string[] = []
  const fills = migrationDescriptors(input.migrations).flatMap((d) => d.fill.map((f) => ({ id: d.id, ...f })))
    .filter((f) => schema.bricks[f.brick]?.source === 'files' && Object.hasOwn(schema.bricks[f.brick]!.fields, f.field))
  if (fills.length) {
    const own: Schema = { ...schema, bricks: Object.fromEntries([...new Set(fills.map((f) => f.brick))].map((k) => [k, schema.bricks[k]!])) }
    const read = await content.readContent(contentDir, join(root, 'public'), own, { markdown: 'text', drafts: true, now: input.now ?? new Date() })
    for (const f of fills) {
      const empty = (read.entries[f.brick] ?? []).some((e) => e.data[f.field] === undefined || e.data[f.field] === null)
      const missing = read.errors.some((e) => e.file.replace(/^.*content\//, '').startsWith(f.brick) && e.message.includes(f.field))
      if (empty || missing) notRun.push(`migrations/${f.id}.ts: fill for “${f.brick}.${f.field}” is not run for a brick in files. Write the values by hand.`)
    }
  }

  const failed = manual.length + refused.length > 0
  const summary = { files: ops.filter((o) => o.kind === 'write').length, removed: ops.filter((o) => o.kind === 'remove').length, ...(manual.length ? { byHand: manual.length } : {}), ...(refused.length ? { refused: refused.length } : {}), ...(failed ? { ok: false as const } : {}) }
  const report = () => {
    for (const line of manual) log(line)
    for (const line of refused) log(line)
    for (const line of notRun) log(line)
  }
  if (!ops.length) {
    report()
    if (!failed && !notRun.length) log('Nothing to change: the files already follow ginko.config.ts and migrations/.')
    return summary
  }
  if (input.dryRun) {
    for (const line of lines) log(line.replace(/^rewrote/, 'would rewrite').replace(/^removed/, 'would remove'))
    report()
    log('Nothing was written (--dry-run).')
    return { ...summary, dryRun: true }
  }

  // The staging copy: it must read with the new config, without an error in the bricks that change.
  const stage = join(root, NOTE_DIR, 'stage')
  await rm(stage, { recursive: true, force: true })
  await mkdir(stage, { recursive: true })
  await cp(contentDir, join(stage, 'content'), { recursive: true })
  await apply(join(stage, 'content'), ops)
  const changing = [...plan.steps.keys()]
  const asFiles: Schema = { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).map(([k, b]) => [k, changing.includes(k) ? { ...b, source: 'files' as const } : b])) }
  const back = await content.readContent(join(stage, 'content'), join(root, 'public'), asFiles, { markdown: 'text', drafts: true, now: input.now ?? new Date() })
  await rm(stage, { recursive: true, force: true })
  const ofChanging = (rel: string) => changing.some((k) => rel === k || rel.startsWith(`${k}/`) || rel.startsWith(`${k}.`))
  const errors = back.errors.map((e) => ({ ...e, rel: e.file.replace(/^.*content\//, '') })).filter((e) => ofChanging(e.rel) && !skip.has(e.rel))
  if (errors.length) {
    throw new CliError([
      'With the new ginko.config.ts the files would not read without errors, so nothing was written:',
      ...errors.map((e) => `content/${e.rel}${e.line === undefined ? '' : `:${e.line}`}: ${e.message}`),
    ].join('\n'))
  }

  await apply(contentDir, ops)
  for (const brick of plan.gone) await rmdir(join(contentDir, brick)).catch(() => {})
  for (const line of lines) log(line)
  report()

  // The pull note: an entry whose files were as pulled gets the new bytes and roots, so the next pull does not refuse
  // them as changed and diff shows no change; an entry changed since the pull keeps its bytes, with its roots renamed.
  const note = await readNote(root, schema.site)
  if (note) {
    const written = new Map(ops.map((op) => [op.rel, op.kind === 'write' ? op.text : undefined]))
    for (const brick of plan.gone) delete note.bricks[brick]
    for (const [brickKey, brickNote] of Object.entries(note.bricks)) {
      const steps = plan.steps.get(brickKey)
      const brick = schema.bricks[brickKey]
      if (!steps || !brick) continue
      for (const [name, entry] of Object.entries(brickNote.entries)) {
        const files = Object.values(entry.files)
        if (!files.some((f) => written.has(f.path))) continue
        const asPulled = files.every((f) => before.get(f.path) !== undefined && sha256Of(before.get(f.path)!) === f.sha256)
        const got = back.entries[brickKey]?.find((e) => e.id === (brick.kind === 'collection' ? `${brickKey}/${name}` : brickKey))
        if (asPulled && got) {
          for (const [locale, f] of Object.entries(entry.files)) {
            if (!written.has(f.path)) continue
            const text = written.get(f.path)
            if (text === undefined) delete entry.files[locale]
            else f.sha256 = sha256Of(text)
          }
          entry.roots = rootsOf(brick.fields as Fields, got.data, { redirectFrom: got.redirectFrom, changes: got.changes, draft: got.draft, publishAt: got.publishAt, outdated: outdatedOf(got.prints, 'outdated') })
        } else {
          entry.roots = stepRoots(steps, entry.roots)
        }
      }
    }
    await writeNote(root, note)
  }
  return summary
}

/** The steps as the "change by hand" line names them: `rename headline to title, remove note`. */
function describe(steps: readonly MigrationStep[]): string {
  return steps.map((s) => (s.kind === 'rename' ? `rename ${s.from} to ${s.to}` : s.kind === 'remove' ? `remove ${s.field}` : `remove ${s.field}.${s.name}`)).join(', ')
}
