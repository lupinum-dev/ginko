import { ALT_INVISIBLE, ALT_MAX, effectiveAlt, effectiveMax, effectiveProfile, isShown, isTranslatable, MAX_CENTS, rowKeysOf } from './fields.ts'
import { fileRefUses } from './file-refs.ts'
import { isSafeHref, isNoAddress } from './href.ts'
import { iconName, isIconValue } from './icons.ts'
import { parseMarkdown } from './markdown.ts'
import { labelOf } from './labels.ts'
import { bare, commaList, DEFAULT_LOCALE, msg, shortList, type CoreKey, type Described, type Msg } from './messages.ts'
import { roundedMb, type UploadType } from './uploads.ts'
import { SLUG_PATTERN } from './slug.ts'
import { isPeriodStart } from './periods.ts'
import type { SiteWeek } from './time.ts'
import type { Brick, Field, FileField, Fields, Issue, Json, Locale, MarkdownField, Schema } from './types.ts'

/**
 * Codes of values the Studio and the site cannot read at all (wrong shape, unknown names), and of a link
 * that is no address at all. A `restore` refuses only these: a backup brings back what the platform once stored, even where a rule
 * became stricter since.
 */
export const SHAPE_CODES: ReadonlySet<string> = new Set(['TYPE', 'NOT_OBJECT', 'NOT_LOCALIZED', 'UNKNOWN_FIELD', 'UNKNOWN_LOCALE', 'UNKNOWN_BRICK', 'UNSAFE_LINK'])

/**
 * Codes a `draft` check only warns about (D115): a value must be well formed to be stored; it need not be complete or
 * good enough for visitors. So a missing value, a length, a format, a count, a range, a step, a choice that is no option,
 * a reference that leads nowhere and a text the Markdown profile does not allow only warn. Every other code is refused,
 * a code added later too, until it is listed here: a date that is no date, a time that is no time, a row without a proper
 * or with a doubled `_id`, an address that is no address, a picture reference to a file that is no picture.
 */
const DRAFT_WARNINGS: ReadonlySet<string> = new Set([
  'REQUIRED', 'TOO_LONG', 'FORMAT', 'RANGE', 'STEP', 'DATE_ORDER', 'CHOICE', 'TOO_MANY', 'TOO_FEW', 'REF_MISSING',
  'FILE_REF_MISSING', 'ALT_REQUIRED', 'MARKDOWN',
])
/**
 * `DUPLICATE` is one code for three things; a draft only warns about a doubled value in a list's `unique` column
 * (`duplicateRowValue`), which is about content, and refuses the two that make a value no set (a choice or an entry
 * twice in one field). Told apart by the issue's message key.
 */
const warnsInDraft = (i: Issue) => DRAFT_WARNINGS.has(i.code) || (i.code === 'DUPLICATE' && i.key === 'issues.duplicateRowValue')
const refusedInDraft = (i: Issue) => !warnsInDraft(i)

export interface ValidateOptions {
  /**
   * create/release: everything strict. patch: only paths under `changed` are errors, the rest are warnings.
   * restore (backup import, seed; never a Studio path): only SHAPE_CODES are errors, the rest are warnings.
   * draft (a draft without a time at create, save, copy, undo, revert and in a release, D115): only what is not well
   * formed is an error; what is missing or not good enough for visitors is a warning (DRAFT_WARNINGS).
   * The rules across fields (`ruleIssues`: a plan set by halves, a week that does not start on its first day) bind
   * what is written now: errors in create, and in patch when the save touches one of their fields. Stored data that
   * breaks one (release, restore, draft) only warns.
   */
  mode: 'create' | 'patch' | 'release' | 'restore' | 'draft'
  /** Leaf paths changed by a patch, e.g. `note` or `days.k3Fd9aZ0qx.dish`. */
  changed?: ReadonlySet<string>
  /** Whether entry `id` exists in collection brick `brick`. Without it, referenced IDs are not looked up. */
  refs?: (brick: string, id: string) => boolean
  /** The description text a file has in the Files library, per language. Without it an image field must carry its own main-language alt. */
  fileAlt?: (file: string) => Record<string, string> | undefined
  /**
   * Platform texts: the kind of the ready upload of the site, not in the trash, that a `$file.<id>` in a Markdown text
   * names (`image`, or `file` for a PDF); undefined when there is none. With it, every such reference must name one, a
   * picture must name an image, and every Markdown image needs a description (its own, else the library's in
   * `fileAlt`), the rule of image fields. Without it (file content) none of this is checked.
   */
  uploads?: (file: string) => 'image' | 'file' | undefined
  /**
   * Whether the icon set has the icon `name` (a bare name, `book-open`). With it, a `format: 'icon'` text without another
   * prefix must name one; without it (a file site without the set installed) only the form of the name is checked. A
   * name with another prefix (`docs:github`) is never checked.
   */
  icons?: (name: string) => boolean
}

export interface ValidationResult {
  errors: Issue[]
  warnings: Issue[]
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/
const rowIdPattern = /^[A-Za-z0-9_-]{10}$/

/**
 * Validates stored data of one brick entry against the schema (SPEC 2.3). Async because Markdown
 * values are parsed to check them against their field's profile.
 */
export async function validate(schema: Schema, brickKey: string, data: unknown, opts: ValidateOptions): Promise<ValidationResult> {
  // hasOwn: 'constructor' or '__proto__' must not find an Object.prototype member.
  const brick = Object.hasOwn(schema.bricks, brickKey) ? schema.bricks[brickKey] : undefined
  if (!brick) return { errors: [issue('', 'UNKNOWN_BRICK', 'unknownBrick', { brick: brickKey })], warnings: [] }
  const texts: MarkdownLeaf[] = []
  const issues = checkFields(brick.fields, data, '', { locales: schema.locales, main: schema.locales[0]!, week: schema.week, texts, refs: opts.refs, fileAlt: opts.fileAlt, icons: opts.icons })
  for (const { field, text, path, locale } of texts) {
    const { problemMessages: problems, value } = await parseMarkdown(text, { profile: effectiveProfile(field), components: schema.components })
    const label = shown(field, schema.locales[0]!)
    for (const problem of problems) {
      const found = problem.line === undefined
        ? issue(path, 'MARKDOWN', 'markdown', { label, problem: bare(problem) })
        : issue(path, 'MARKDOWN', 'markdownAt', { label, line: problem.line, problem: bare(problem) })
      issues.push({ ...found, detail: problem.key })
    }
    if (opts.uploads) issues.push(...fileRefIssues(value.nodes, path, label, locale, schema, opts.uploads, opts.fileAlt))
  }
  const rules = ruleIssues(schema, brick, data)
  if (opts.mode === 'restore') return { errors: issues.filter((i) => SHAPE_CODES.has(i.code)), warnings: [...issues.filter((i) => !SHAPE_CODES.has(i.code)), ...rules.map((r) => r.issue)] }
  if (opts.mode === 'draft') return { errors: issues.filter(refusedInDraft), warnings: [...issues.filter((i) => !refusedInDraft(i)), ...rules.map((r) => r.issue)] }
  if (opts.mode === 'release') return { errors: issues, warnings: rules.map((r) => r.issue) }
  if (opts.mode === 'create') return { errors: [...issues, ...rules.map((r) => r.issue)], warnings: [] }
  const changed = opts.changed ?? new Set<string>()
  const errors: Issue[] = []
  const warnings: Issue[] = []
  for (const issue of issues) {
    // An issue counts when it lies inside a changed leaf or on a container of it (e.g. a list's row count).
    const related = [...changed].some((c) => issue.path === c || issue.path.startsWith(`${c}.`) || c.startsWith(`${issue.path}.`))
    if (related || issue.code === 'UNKNOWN_FIELD') errors.push(issue)
    else warnings.push(issue)
  }
  for (const { issue, touches } of rules) {
    if (touches.some((field) => [...changed].some((c) => c === field || c.startsWith(`${field}.`)))) errors.push(issue)
    else warnings.push(issue)
  }
  return { errors, warnings }
}

/** An issue of a rule across fields, with the fields whose change makes it the saver's to fix. */
interface RuleIssue { issue: Issue; touches: string[] }

/**
 * The rules that span fields of a brick: times in order (`after`); the start of an entry of a brick with `repeats`
 * holds the first day of a week of the site (a week stored as a Thursday never shows).
 */
function ruleIssues(schema: Schema, brick: Brick, data: unknown): RuleIssue[] {
  if (!isRecord(data)) return []
  const out: RuleIssue[] = []
  const main = schema.locales[0]!
  out.push(...timeOrderIssues(brick.fields, data, '', main))
  // The same inside every row of a rows field: its columns may name each other in `after`.
  for (const [name, field] of Object.entries(brick.fields)) {
    const rows = data[name]
    if (field.type !== 'rows' || !isRecord(rows)) continue
    for (const [key, row] of Object.entries(rows)) if (isRecord(row)) out.push(...timeOrderIssues(field.of, row, `${name}.${key}.`, main))
  }
  // A brick with `repeats` (slice 5): the start of an entry is the first day of its period (only weeks are built, so the
  // week's sentence says it).
  const repeats = brick.kind === 'collection' ? brick.repeats : undefined
  const begins = repeats ? data[repeats.start] : undefined
  if (repeats && isDate(begins) && !isPeriodStart(schema.week, begins)) {
    out.push({ issue: issue(repeats.start, 'NOT_PERIOD_START', 'notWeekStart', { label: shown(brick.fields[repeats.start]!, main) }), touches: [repeats.start] })
  }
  return out
}

/** An end time after its start (`after`), e.g. a session from 10:00 to 11:30. Equal times are an empty slot. */
function timeOrderIssues(fields: Fields, data: Record<string, unknown>, prefix: string, main: Locale): RuleIssue[] {
  const out: RuleIssue[] = []
  for (const [name, field] of Object.entries(fields)) {
    if (field.type !== 'time' || !field.after) continue
    const [start, end] = [data[field.after], data[name]]
    if (typeof start === 'string' && typeof end === 'string' && timePattern.test(start) && timePattern.test(end) && end <= start) {
      out.push({ issue: issue(`${prefix}${name}`, 'TIME_ORDER', 'timeOrder', { start: shown(fields[field.after]!, main), end: shown(field, main) }), touches: [`${prefix}${field.after}`, `${prefix}${name}`] })
    }
  }
  return out
}

/** One issue per kind and text: a `$file` reference to no live upload, a picture that is a PDF, and a Markdown image without any description. */
function fileRefIssues(nodes: Json[], path: string, label: string, locale: Locale, schema: Schema, uploads: NonNullable<ValidateOptions['uploads']>, fileAlt: ValidateOptions['fileAlt']): Issue[] {
  const out: Issue[] = []
  const refs = fileRefUses(nodes, schema.components)
  if (refs.some((ref) => !uploads(ref.id))) out.push(issue(path, 'FILE_REF_MISSING', 'fileRefMissing', { label }))
  if (refs.some((ref) => ref.kind !== 'link' && uploads(ref.id) === 'file')) out.push(issue(path, 'FILE_REF_NOT_IMAGE', 'fileRefPdf', { label }))
  const library = new Map(refs.filter((ref) => ref.kind === 'img').map((ref) => [ref.node, fileAlt?.(ref.id)]))
  let described = true
  eachNode(nodes, (node) => { if (node[0] === 'img' && !effectiveAlt({ [locale]: node[1].alt }, library.get(node), locale)) described = false })
  if (!described) out.push(issue(path, 'ALT_REQUIRED', 'markdownImageAltMissing', { label }))
  return out
}

function eachNode(nodes: readonly Json[], fn: (node: [string, Record<string, Json>, ...Json[]]) => void) {
  for (const node of nodes) {
    if (!Array.isArray(node) || typeof node[0] !== 'string' || !isRecord(node[1])) continue
    fn(node as [string, Record<string, Json>, ...Json[]])
    eachNode(node.slice(2), fn)
  }
}

interface MarkdownLeaf { field: MarkdownField; text: string; path: string; locale: Locale }
/** `texts` collects Markdown values for the profile check, which needs the async parser. */
interface Ctx { locales: Locale[]; main: Locale; week: SiteWeek; texts?: MarkdownLeaf[]; refs?: ValidateOptions['refs']; fileAlt?: ValidateOptions['fileAlt']; icons?: ValidateOptions['icons'] }

/** `listRow`: the fields are the columns of a list row, which also holds its `_id`. */
function checkFields(fields: Fields, data: unknown, path: string, ctx: Ctx, listRow = false): Issue[] {
  if (!isRecord(data)) return [issue(path, 'NOT_OBJECT', 'notObject')]
  const issues: Issue[] = []
  for (const key of Object.keys(data)) {
    if (key === '_id' && listRow) continue
    if (!Object.hasOwn(fields, key)) issues.push(issue(join(path, key), 'UNKNOWN_FIELD', 'unknownField'))
  }
  for (const [key, field] of Object.entries(fields)) {
    if (field.retired) continue
    const at = join(path, key)
    const value = data[key]
    if (value === undefined || value === null) {
      // A required field with `showWhen` is required while the Studio shows it (a fixed price needs its amount).
      if (!field.optional && isShown(field, data as Record<string, Json | undefined>)) issues.push(issue(at, 'REQUIRED', 'fieldMissing', { label: shown(field, ctx.main) }))
      continue
    }
    issues.push(...checkField(field, value, at, ctx))
  }
  return issues
}

function checkField(field: Field, value: unknown, path: string, ctx: Ctx): Issue[] {
  if (isTranslatable(field)) {
    if (!isRecord(value)) return [issue(path, 'NOT_LOCALIZED', 'notLocalized', { label: shown(field, ctx.main) })]
    const out: Issue[] = []
    for (const locale of Object.keys(value)) {
      if (!ctx.locales.includes(locale as Locale)) out.push(issue(join(path, locale), 'UNKNOWN_LOCALE', 'unknownLocale', { locale }))
    }
    const main = value[ctx.main]
    if (main === undefined || main === null || main === '') {
      if (!field.optional) out.push(issue(join(path, ctx.main), 'REQUIRED', 'fieldMissing', { label: shown(field, ctx.main) }))
    }
    for (const locale of ctx.locales) {
      const v = value[locale]
      if (v === undefined || v === null || v === '') continue
      out.push(...checkScalar(field, v, join(path, locale), locale as Locale, ctx))
    }
    return out
  }
  return checkScalar(field, value, path, undefined, ctx)
}

/** A value as a choice message names it: a text as it is, anything else as JSON (a number, a list). */
const shownValue = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value) ?? String(value))
/** The values a choice field allows, as files write them (not their labels). */
const allowedValues = (field: { options: readonly { value: string | number }[] }) => shortList(field.options.map((o) => String(o.value)))

/** Control characters other than tab and line breaks: pasted junk that breaks XML, mail and search. */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** `locale` is the language of a translatable value; undefined for a value that serves every language. */
function checkScalar(field: Field, value: unknown, path: string, locale: Locale | undefined, ctx?: Ctx): Issue[] {
  const isMain = locale === undefined || locale === ctx?.main
  const label = shown(field, ctx?.main)
  const fail = (code: string, key: IssueKey, params?: Msg['params']) => [issue(path, code, key, { label, ...params })]
  switch (field.type) {
    case 'text':
    case 'longtext':
    case 'markdown': {
      if (typeof value !== 'string') return fail('TYPE', 'notText')
      const max = effectiveMax(field)
      if (!field.optional && isMain && value.trim() === '') return fail('REQUIRED', 'fieldEmpty')
      if (value.length > max) return fail('TOO_LONG', 'tooLong', { max })
      // Refused in every mode, so before the control characters, which only warn in a draft.
      if (field.type === 'text' && (field.format === 'link' || field.format === 'url') && isNoAddress(value)) return fail('UNSAFE_LINK', field.format === 'link' ? 'badLink' : 'badFormat')
      if (CONTROL.test(value)) return fail('FORMAT', 'controlChars')
      if (field.type === 'markdown') ctx?.texts?.push({ field, text: value, path, locale: locale ?? ctx!.main })
      if (field.type === 'text' && field.format && value !== '') {
        // A link names what is wrong with it: "dokumentation/ueber-uns" (no leading /) is the usual slip.
        if (field.format === 'link') return isSafeHref(value) ? [] : fail('FORMAT', 'badLink')
        // An icon: a name of the set (`lucide:book-open` names `book-open`), checked when the set is given; a name with
        // another prefix is an icon the site draws itself and is not checked. The stored value stays as stored.
        if (field.format === 'icon') {
          const name = iconName(value)
          const known = isIconValue(value) && (name === undefined || (ctx?.icons?.(name) ?? true))
          return known ? [] : fail('FORMAT', 'iconUnknown', { name: value })
        }
        const ok = field.format === 'url' ? /^https?:\/\/[^\s]+$/i.test(value)
          : field.format === 'email' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
          : /^\+?[0-9 ()/-]{5,30}$/.test(value) && (value.match(/[0-9]/g)?.length ?? 0) >= 5
        if (!ok) return fail('FORMAT', 'badFormat')
      }
      return []
    }
    case 'slug':
      if (typeof value !== 'string' || !SLUG_PATTERN.test(value)) return fail('SLUG', 'badSlug')
      return []
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return fail('TYPE', 'notNumber')
      if (value < field.min || value > field.max) return fail('RANGE', 'outOfRange', { min: field.min, max: field.max })
      if (Math.abs(Math.round((value - field.min) / field.step) * field.step - (value - field.min)) > 1e-9) return fail('STEP', 'badStep', { step: field.step })
      return []
    case 'money': {
      if (!isRecord(value) || !Number.isSafeInteger(value.amount) || Object.keys(value).some((k) => k !== 'amount')) return fail('TYPE', 'notMoney')
      const cents = value.amount as number
      if (cents < (field.min ?? 0) || cents > effectiveMax(field)) return fail('RANGE', 'moneyOutOfRange')
      return []
    }
    case 'boolean':
      return typeof value === 'boolean' ? [] : fail('TYPE', 'notBoolean')
    case 'date':
      return isDate(value) ? [] : fail('DATE', 'badDate')
    case 'time':
      return typeof value === 'string' && timePattern.test(value) ? [] : fail('TIME', 'badTime')
    case 'daterange': {
      // A side that is there must be a date; a side that is not there is missing (a draft keeps a half-filled period).
      if (!isRecord(value) || Object.keys(value).some((k) => k !== 'from' && k !== 'to')) return fail('DATE', 'badDateRange')
      if ([value.from, value.to].some((side) => side !== undefined && !isDate(side))) return fail('DATE', 'badDateRange')
      if (value.from === undefined && value.to === undefined) return fail('REQUIRED', 'fieldMissing')
      if (value.from === undefined) return fail('REQUIRED', 'dateRangeFromMissing')
      if (value.to === undefined) return fail('REQUIRED', 'dateRangeToMissing')
      return (value.from as string) <= (value.to as string) ? [] : fail('DATE_ORDER', 'dateRangeOrder')
    }
    case 'choice': {
      if (typeof value === 'string' && field.options.some((o) => o.value === value)) return []
      return fail('CHOICE', 'badChoice', { value: shownValue(value), allowed: allowedValues(field) })
    }
    case 'choices': {
      const wrong = Array.isArray(value) ? value.filter((v) => typeof v !== 'string' || !field.options.some((o) => o.value === v)) : [value]
      if (!Array.isArray(value) || wrong.length) return fail('CHOICE', 'badChoices', { values: commaList(wrong.map(shownValue)), allowed: allowedValues(field) })
      if (new Set(value).size !== value.length) return fail('DUPLICATE', 'duplicateValues')
      if (field.max !== undefined && value.length > field.max) return fail('TOO_MANY', 'tooManyChosen', { max: field.max })
      return []
    }
    case 'ref': {
      const ids = field.multiple ? value : [value]
      if (!Array.isArray(ids) || ids.some((v) => typeof v !== 'string' || v === '')) return fail('TYPE', field.multiple ? 'notIdList' : 'notId')
      if (new Set(ids).size !== ids.length) return fail('DUPLICATE', 'duplicateEntries')
      if (field.multiple && field.max !== undefined && ids.length > field.max) return fail('TOO_MANY', 'tooManyChosen', { max: field.max })
      const missing = ctx?.refs ? ids.filter((id) => !ctx.refs!(field.to, id as string)) : []
      return missing.length ? fail('REF_MISSING', 'refGone') : []
    }
    case 'list': {
      if (!Array.isArray(value)) return fail('TYPE', 'notList')
      if (value.length > field.max) return fail('TOO_MANY', 'tooManyRows', { max: field.max })
      if (field.min !== undefined && value.length < field.min) return fail('TOO_FEW', 'tooFewRows', { min: field.min })
      const out: Issue[] = []
      if (field.unique) {
        const key = field.unique
        const seen = new Set<string>()
        for (const row of value) {
          const v = isRecord(row) ? row[key] : undefined
          if (typeof v !== 'string') continue
          if (seen.has(v)) { out.push(issue(path, 'DUPLICATE', 'duplicateRowValue', { label, value: v })); break }
          seen.add(v)
        }
      }
      const ids = new Set<string>()
      value.forEach((row, index) => {
        const id = isRecord(row) && typeof row._id === 'string' ? row._id : undefined
        if (!id || !rowIdPattern.test(id)) { out.push(issue(join(path, String(index)), 'ROW_ID', 'badRowId', { label, row: index + 1 })); return }
        if (ids.has(id)) { out.push(issue(join(path, id), 'ROW_ID', 'duplicateRowId', { label })); return }
        ids.add(id)
        out.push(...checkFields(field.of, row, join(path, id), ctx!, true))
      })
      return out
    }
    case 'rows': {
      // Exactly the rows of the field, by key. A day set needs the site's week (checkSchema requires it): `rowKeysOf` throws without one.
      if (!isRecord(value)) return fail('TYPE', 'notRows')
      const keys = rowKeysOf(field, ctx!.week)
      const out: Issue[] = []
      for (const key of Object.keys(value)) if (!keys.includes(key)) out.push(issue(join(path, key), 'UNKNOWN_ROW', 'unknownRow', { label, row: key }))
      for (const key of keys) {
        const row = value[key]
        if (row === undefined || row === null) out.push(issue(join(path, key), 'REQUIRED', 'rowMissing', { label, row: key }))
        else out.push(...checkFields(field.of, row, join(path, key), ctx!))
      }
      return out
    }
    case 'image':
      if (!isRecord(value) || typeof value.file !== 'string' || !isRecord(value.alt) || Object.keys(value).some((k) => k !== 'file' && k !== 'alt')) return fail('TYPE', 'notImage')
      for (const l of Object.keys(value.alt)) if (!ctx!.locales.includes(l as Locale)) return [issue(join(path, `alt.${l}`), 'UNKNOWN_LOCALE', 'unknownLocale', { locale: l })]
      if (effectiveAlt(value.alt, ctx!.fileAlt?.(value.file), ctx!.main) === '') return [issue(join(path, 'alt'), 'ALT_REQUIRED', 'altMissing', { label })]
      return Object.entries(value.alt).flatMap(([l, a]) => typeof a !== 'string' || a.length > ALT_MAX ? [issue(join(path, `alt.${l}`), 'TOO_LONG', 'altTooLong', { label })]
        : ALT_INVISIBLE.test(a) ? [issue(join(path, `alt.${l}`), 'FORMAT', 'controlChars', { label })] : [])
    case 'file':
      return isRecord(value) && typeof value.file === 'string' && Object.keys(value).length === 1 ? [] : fail('TYPE', 'notFile')
  }
}

/** Checks one stored value against one field, e.g. the `value` of a retired rule. */
export function checkValue(schema: Pick<Schema, 'locales' | 'week'>, field: Field, value: unknown, path: string): Issue[] {
  const ctx = { locales: schema.locales, main: schema.locales[0]!, week: schema.week }
  if (value === undefined || value === null) return field.optional ? [] : [issue(path, 'REQUIRED', 'fieldMissing', { label: shown(field, ctx.main) })]
  return checkField(field, value, path, ctx)
}

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !datePattern.test(value)) return false
  const year = Number(value.slice(0, 4))
  if (year < 1900 || year > 2199) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

const FILE_TYPES: Record<FileField['accept'][number], UploadType> = { pdf: 'application/pdf' }

/**
 * Why a file may not be attached to a file field, or undefined when it may. Server and editor both
 * call it, so a file over `maxBytes` or of another type is refused the same way everywhere.
 * It carries the catalog key and parameters, so each reader gets the text in their language.
 */
export function fileProblem(field: FileField, file: { size: number; contentType: string; name?: string }): Described | undefined {
  const type = file.contentType.split(';')[0]!.trim().toLowerCase()
  if (!field.accept.some((kind) => FILE_TYPES[kind] === type)) return msg('file.typeNotAllowed', { allowed: field.accept.map((kind) => kind.toUpperCase()).join(', ') })
  if (file.size > field.maxBytes) return msg('file.tooBig', { max: roundedMb(field.maxBytes) })
  return undefined
}

/** The field label in the language of the (German) issue texts, else the main language. */
const shown = (field: Field, main: string | undefined) => labelOf(field.label, DEFAULT_LOCALE, main ?? DEFAULT_LOCALE)

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function join(path: string, key: string) {
  return path ? `${path}.${key}` : key
}

type IssueKey = Stripped<CoreKey>
type Stripped<T> = T extends `issues.${infer K}` ? K : never

function issue(path: string, code: string, key: IssueKey | Described, params?: Msg['params']): Issue {
  const described = typeof key === 'string' ? msg(`issues.${key}`, params) : key
  return { path, code, ...described }
}
