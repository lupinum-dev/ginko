// The writer: one entry → the text of one content file, the inverse of read.ts (CONTENT.md "Dateien").
// A file that exists is patched: only the keys whose value changed are written again (D171). A new file is written in
// the one form (D172). Both read back to the same entry.
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { Brick, Field, Fields, Json, Locale } from '@lupinum/ginko'
import { fromMinor, isTranslatable, printOf, rowKeysOf, serializeMarkdown, slugKeyOf, type Change, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import { dump, JSON_SCHEMA, load, loadAll } from 'js-yaml'
import { renameInText } from './images.ts'
import { leftOutList } from './read.ts'

/** A read entry with the state its main file states: `$draft: true`, or the `$publishAt` time (`YYYY-MM-DDTHH:MM`). */
export interface FileEntry extends StoredEntry {
  draft?: true
  publishAt?: string
}

/** The print `$outdated` gives a translated leaf: no main value has it, so the translation shows as outdated. */
export const OUTDATED_PRINT = 'outdated'

/** The keys that are no fields, in the order a file holds them: after the fields (W5). */
export const META_KEYS = ['$draft', '$publishAt', '$redirectFrom', '$changes', '$outdated'] as const

export interface WriteFileInput {
  schema: Schema
  brick: string
  entry: FileEntry
  locale: Locale
  /** The file under `content/`, such as `menu/3.soup.en.md`: `.md` has front matter and body, `.yml`/`.yaml` only keys. */
  file: string
  /** The file's text today. Keys whose value did not change keep their lines and the comments above them. */
  existing?: string
  /** The `content/` folder and the read's `images` (served URL → absolute path): a body image goes back to its path beside the file. */
  contentDir?: string
  images?: Map<string, string>
  /** Upload id → path under `public/`, for image and file values that hold an upload id (a platform entry). */
  filePaths?: Record<string, string>
  /**
   * The focus point of a file, by what an image value holds (an upload id, or a path under `public/` as the reader
   * gives it): written into every image value that shows that file. A file without one gets no `focus`.
   */
  fileFocus?: Record<string, { x: number; y: number }>
}

type View = Record<string, unknown>
/** What the body's image paths depend on. */
type BodyInput = Pick<WriteFileInput, 'file' | 'contentDir' | 'images'>
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const extOf = (file: string) => file.slice(file.lastIndexOf('.') + 1)

/** What the writer needs to know about the place of a value: its field, or the keys of the map it is. */
/** How a value is written: by its field, and for an image's `focus` (`point`) in flow form `{ x: 0.5, y: 0.4 }`. */
interface Shape { field?: Field; keys?: (key: string) => Shape; point?: true; inChange?: true }
const shapeOf = (field: Field | undefined): Shape => {
  if (field?.type === 'list') return { field, keys: (k) => shapeOf(field.of[k]) }
  if (field?.type === 'rows') return { field, keys: () => ({ keys: (k) => shapeOf(field.of[k]) }) }
  if (field?.type === 'image') return { field, keys: (k) => (k === 'focus' ? { point: true } : {}) }
  return { field }
}

/**
 * The text of one locale's file of an entry, or `undefined` when that locale has nothing to write (a translation
 * without any translated value). Throws for what no content file can hold: a body in a `.yml` file, a JSON or CSV file.
 */
export async function writeEntryFile(input: WriteFileInput): Promise<string | undefined> {
  const { schema, entry, locale } = input
  const brick = schema.bricks[input.brick]
  if (!brick) throw new Error(`No brick “${input.brick}”.`)
  const ext = extOf(input.file)
  if (ext !== 'md' && ext !== 'yml' && ext !== 'yaml') throw new Error(`The writer writes .md and .yml files, not .${ext} (${input.file}).`)
  const main = schema.locales[0]!
  const isMain = locale === main
  const data = await withTexts(brick, entry.data)
  const cx: ViewCx = { schema, locale, isMain, filePaths: input.filePaths ?? {}, fileFocus: input.fileFocus ?? {}, name: entry.id.includes('/') ? entry.id.slice(entry.id.indexOf('/') + 1) : entry.id, slugKey: slugKeyOf(brick), fields: brick.fields }
  const view = viewOf(brick.fields, data, cx, brick.body)
  // Prints are of the stored values (a tree, when the read kept trees), so outdated leaves are found on those.
  Object.assign(view, metaOf(brick, entry, entry.data, cx))
  const bodyKey = brick.body
  const bodyField = bodyKey === undefined ? undefined : brick.fields[bodyKey]
  // A body that is not translated is the text of the main file only.
  const rawBody = !bodyField ? undefined : isTranslatable(bodyField) ? (data[bodyKey!] as Record<string, unknown> | undefined)?.[locale] : isMain ? data[bodyKey!] : undefined
  const body = typeof rawBody === 'string' ? bodyPaths(rawBody, input) : undefined
  if (body !== undefined && ext !== 'md') throw new Error(`“${bodyKey}” is the text of the file, and a .${ext} file has no text: write ${input.file.replace(/\.ya?ml$/, '.md')}.`)
  const order = keyOrder(brick, Object.keys(view))
  const shape: Shape = { keys: (k) => (k === '$changes' ? changesShape(brick.fields) : shapeOf(brick.fields[k])) }
  if (input.existing !== undefined) return patch(input.existing, ext, view, body, order, shape, cx, input)
  if (!isMain && Object.keys(view).length === 0 && body === undefined) return undefined
  const lines = order.filter((k) => view[k] !== undefined).flatMap((k) => emit(k, view[k], shape.keys!(k), ''))
  if (ext !== 'md') return lines.length ? `${lines.join('\n')}\n` : ''
  return lines.length ? `---\n${lines.join('\n')}\n---\n${body ? `\n${body}` : ''}` : (body ?? '')
}

export interface RewriteFileInput {
  schema: Schema
  brick: string
  locale: Locale
  /** The file under `content/`, `.md`, `.yml` or `.yaml`. */
  file: string
  existing: string
  /** Gets the file's keys as YAML gives them (a copy) and returns them changed; it may throw to refuse the file. */
  edit: (keys: Record<string, unknown>) => Record<string, unknown>
}

/**
 * A file with its keys changed in place (`ginko migrate`): the keys of the front matter (or of the `.yml`) go through
 * `edit`. Keys whose value did not change keep their lines and comments, a key that is gone loses its lines, a new or
 * changed key is written in the one form, and the body stays as it is. Returns the text unchanged when `edit` changed
 * nothing or the keys do not parse (the reader reports that), and `undefined` for a translation left with nothing.
 */
export function rewriteFile(input: RewriteFileInput): string | undefined {
  const { schema, existing, locale, file } = input
  const brick = schema.bricks[input.brick]
  if (!brick) throw new Error(`No brick “${input.brick}”.`)
  const ext = extOf(file)
  if (ext !== 'md' && ext !== 'yml' && ext !== 'yaml') throw new Error(`The writer writes .md and .yml files, not .${ext} (${file}).`)
  const split = ext === 'md' ? splitFrontMatter(existing) : undefined
  if (ext === 'md' && !split) return existing
  let old: unknown
  try {
    old = ext === 'md' ? loadAll(split!.front, null, { schema: JSON_SCHEMA })[0] : load(existing)
  } catch {
    return existing
  }
  if (!isRecord(old)) return existing
  const view = input.edit(structuredClone(old))
  if (JSON.stringify(view) === JSON.stringify(old)) return existing
  const cx: ViewCx = { schema, locale, isMain: locale === schema.locales[0], filePaths: {}, fileFocus: {}, name: fileParts(file.slice(file.lastIndexOf('/') + 1)).name, slugKey: slugKeyOf(brick), fields: brick.fields }
  const shape: Shape = { keys: (k) => (k === '$changes' ? changesShape(brick.fields) : shapeOf(brick.fields[k])) }
  const body = split ? bodyOfAfter(split.after) : undefined
  return patch(existing, ext, view, body, keyOrder(brick, Object.keys(view)), shape, cx, { file })
}

/**
 * The path under `content/` of a new file of the entry (W8): `<brick>/<n>.<name>[.<locale>].<ext>` or
 * `<brick>[.<locale>].<ext>`. A translation follows the entry's main file; otherwise the number prefix is written when
 * the folder's files carry one (or the brick's order is manual), and the extension is the one most of the folder's files
 * have (`.md` when there are none, and always when the brick has a body). `names` are the file names in the folder
 * (the brick's folder for a collection, `content/` for a single).
 */
export function newEntryFile(schema: Schema, brickKey: string, entry: Pick<StoredEntry, 'id' | 'order'>, locale: Locale, names: string[]): string {
  const brick = schema.bricks[brickKey]
  if (!brick) throw new Error(`No brick “${brickKey}”.`)
  const main = schema.locales[0]!
  const collection = brick.kind === 'collection'
  if (collection && !entry.id.startsWith(`${brickKey}/`)) throw new Error(`The entry id “${entry.id}” is not ${brickKey}/<name>.`)
  const name = collection ? entry.id.slice(brickKey.length + 1) : brickKey
  const files = names.filter((n) => /\.(md|ya?ml|json|csv)$/.test(n))
  const parts = files.map((n) => ({ n, ...fileParts(n) }))
  const own = parts.find((p) => p.name === name && p.locale === undefined)
  const suffix = locale === main ? '' : `.${locale}`
  if (own) return `${collection ? `${brickKey}/` : ''}${own.number !== undefined ? `${own.number}.` : ''}${name}${suffix}.${extOf(own.n)}`
  const pool = collection ? parts : parts.filter((p) => p.name === name)
  const counts = new Map<string, number>()
  for (const p of pool) if (p.ext !== 'csv' && p.ext !== 'json') counts.set(p.ext, (counts.get(p.ext) ?? 0) + 1)
  const ext = brick.body !== undefined ? 'md' : ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'md')
  const numbered = collection && (pool.some((p) => p.number !== undefined) || (brick as { order?: unknown }).order === 'manual')
  const number = numbered ? (entry.order ?? Math.max(0, ...pool.map((p) => p.number ?? 0)) + 1) : undefined
  return `${collection ? `${brickKey}/` : ''}${number !== undefined ? `${number}.` : ''}${name}${suffix}.${ext}`
}

/** `1.einstieg.en.md` → number 1, name `einstieg`, locale `en`, ext `md` (the reader's `parseFileName`). */
function fileParts(file: string): { name: string; number?: number; locale?: string; ext: string } {
  const ext = extOf(file)
  const stem = file.slice(0, file.lastIndexOf('.'))
  const numbered = /^(\d+)\.(.+)$/.exec(stem)
  const rest = numbered ? numbered[2]! : stem
  const dot = rest.lastIndexOf('.')
  const number = numbered ? Number(numbered[1]) : undefined
  return dot < 0 ? { name: rest, number, ext } : { name: rest.slice(0, dot), number, locale: rest.slice(dot + 1), ext }
}

// ---- data → the values of one file --------------------------------------------------------------------------------

interface ViewCx {
  schema: Schema
  locale: Locale
  isMain: boolean
  filePaths: Record<string, string>
  fileFocus: Record<string, { x: number; y: number }>
  /** The entry's name: a main slug equal to it is the default and is not written (W6). */
  name: string
  slugKey: string | undefined
  fields: Fields
}

/** Markdown values held as trees (a read without `markdown: 'text'`) become text; a stored text stays as it is (W12). */
async function withTexts(brick: Brick, data: Record<string, Json>): Promise<Record<string, Json>> {
  const out = { ...data }
  const textOf = async (value: Json) => (isRecord(value) && Array.isArray(value.nodes) ? await serializeMarkdown(value.nodes as Json[]) : value)
  for (const [key, field] of Object.entries(brick.fields)) {
    if (field.type !== 'markdown' || !isRecord(out[key])) continue
    if (!isTranslatable(field)) { out[key] = await textOf(out[key]!); continue }
    const texts: Record<string, Json> = {}
    for (const [locale, value] of Object.entries(out[key] as Record<string, Json>)) texts[locale] = await textOf(value)
    out[key] = texts
  }
  return out
}

const leftOutIsEmpty = (field: Field) => {
  const value = leftOutList(field)
  return Array.isArray(value) && value.length === 0
}

const pathOf = (value: unknown, cx: ViewCx) => (typeof value === 'string' ? (cx.filePaths[value] ?? value) : value)

/**
 * Stored data → the keys of one locale's file, each in its file form: a translatable leaf holds this locale's text,
 * money is units, an image `{ src, alt, focus }` (`alt` alone in a translation), a list's rows lose their `_id`, a list of
 * one subfield is written as plain values. A translation holds only what it translates.
 */
function viewOf(fields: Fields, data: Record<string, unknown>, cx: ViewCx, bodyKey?: string): View {
  const out: View = {}
  for (const [key, field] of Object.entries(fields)) {
    if (field.retired || key === bodyKey) continue
    const value = valueOf(field, data[key], cx, key === cx.slugKey)
    if (value !== undefined) out[key] = value
  }
  return out
}

function valueOf(field: Field, value: unknown, cx: ViewCx, isSlug = false): unknown {
  if (value === undefined || value === null) return undefined
  if (isTranslatable(field)) {
    const text = isRecord(value) ? value[cx.locale] : undefined
    if (text === undefined || (!cx.isMain && text === '')) return undefined
    // The main slug equal to the name is the default; a translation's own slug is always its own (W6).
    return isSlug && cx.isMain && text === cx.name ? undefined : text
  }
  switch (field.type) {
    case 'list': {
      if (!Array.isArray(value)) return undefined
      // An empty list is left out where the reader gives a left-out list back as `[]`, and written where it does not.
      if (value.length === 0) return cx.isMain && !leftOutIsEmpty(field) ? [] : undefined
      const rows = value.map((row) => (isRecord(row) ? viewOf(field.of, row, cx) : {}))
      if (!cx.isMain && rows.every((row) => Object.keys(row).length === 0)) return undefined
      // `tags: [a, b]` for a list of one subfield, when every value is a single-line word (the reader's shorthand).
      const keys = Object.keys(field.of)
      const only = keys.length === 1 ? keys[0]! : undefined
      const plain = (v: unknown) => typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && !v.includes('\n'))
      if (only !== undefined && rows.every((row) => Object.keys(row).length === 0 || plain(row[only]))) return rows.map((row) => (only in row ? row[only] : {}))
      return rows
    }
    case 'rows': {
      if (!isRecord(value)) return undefined
      const keys = [...rowKeysOf(field, cx.schema.week).filter((k) => k in value), ...Object.keys(value).filter((k) => !rowKeysOf(field, cx.schema.week).includes(k))]
      const rows = Object.fromEntries(keys.map((k) => [k, isRecord(value[k]) ? viewOf(field.of, value[k] as Record<string, unknown>, cx) : {}]))
      if (!cx.isMain) {
        const kept = Object.entries(rows).filter(([, cells]) => Object.keys(cells).length > 0)
        return kept.length ? Object.fromEntries(kept) : undefined
      }
      return rows
    }
    case 'image': {
      if (!isRecord(value)) return undefined
      const alt = isRecord(value.alt) ? value.alt[cx.locale] : undefined
      if (!cx.isMain) return alt === undefined || alt === '' ? undefined : { alt }
      const focus = typeof value.file === 'string' ? cx.fileFocus[value.file] : undefined
      return { src: pathOf(value.file, cx), ...(alt !== undefined ? { alt } : {}), ...(focus ? { focus: { x: focus.x, y: focus.y } } : {}) }
    }
    default:
      // Everything else is stated once, in the main-language file.
      if (!cx.isMain) return undefined
      if (field.type === 'money') return isRecord(value) && typeof value.amount === 'number' ? fromMinor(value.amount, field.currency ?? cx.schema.currency) : value
      if (field.type === 'file') return isRecord(value) ? pathOf(value.file, cx) : value
      // An empty choice on a required field is "none" said on purpose; `[]` there is refused by the reader.
      if (field.type === 'choices' && Array.isArray(value) && value.length === 0 && !field.optional) return 'none'
      return value
  }
}

/**
 * The `$` keys of one file: the state and the dated changes in the main file; `$outdated` and the changes' names of
 * that language in a translation (one row per change by position, `{}` for a change without one, trailing ones left out).
 */
function metaOf(brick: Brick, entry: FileEntry, data: Record<string, unknown>, cx: ViewCx): View {
  if (!cx.isMain) {
    const outdated = outdatedLeaves(brick.fields, data, entry.prints ?? {}, cx.schema.locales[0]!, cx.locale).map((l) => l.file)
    const names = (entry.changes ?? []).map((change) => (typeof change.name === 'object' ? change.name[cx.locale] : undefined))
    while (names.length && names.at(-1) === undefined) names.pop()
    return { ...(outdated.length ? { $outdated: outdated } : {}), ...(names.length ? { $changes: names.map((name) => (name === undefined ? {} : { name })) } : {}) }
  }
  const out: View = {}
  if (entry.draft) out.$draft = true
  if (entry.publishAt !== undefined) out.$publishAt = entry.publishAt
  if (entry.redirectFrom?.length) out.$redirectFrom = entry.redirectFrom.length === 1 ? entry.redirectFrom[0] : entry.redirectFrom
  if (entry.changes?.length) out.$changes = entry.changes.map((change) => changeView(brick.fields, change, cx))
  return out
}

/** A stored change → its file form: the days and the main name as they are, `set` read like the fields (`null` clears a field). */
function changeView(fields: Fields, change: Change, cx: ViewCx): View {
  const set: View = {}
  for (const [key, field] of Object.entries(fields)) {
    if (!(key in change.set)) continue
    const value = change.set[key]
    // A change that empties a list says so: a key left out of `set` changes nothing.
    set[key] = value === null ? null : field.type === 'list' && Array.isArray(value) && value.length === 0 ? [] : valueOf(field, value, cx)
  }
  for (const key of Object.keys(change.set)) if (!(key in set)) set[key] = change.set[key]
  // The main file holds the main language's name; the other languages' go into their translation files (`metaOf`).
  const main = cx.schema.locales[0]!
  const name = typeof change.name === 'object' ? change.name[main] : change.name
  return { from: change.from, ...(change.until !== undefined ? { until: change.until } : {}), ...(change.yearly ? { yearly: true } : {}), ...(name !== undefined ? { name } : {}), set }
}

/** A list of changes: each item's `set` holds fields. */
const changesShape = (fields: Fields): Shape => ({ keys: (k) => (k === 'set' ? { keys: (f) => ({ ...shapeOf(fields[f]), inChange: true }) } : {}) })

/**
 * The leaves of a translation whose print is not the main value's (the Studio shows them as outdated; a file's
 * `$outdated` gives them a print no main value has): the print path (`items.r1a2b3c4d5.text`) and the same leaf as a
 * file writes it, a list row by its place (`items.2.text`). `ginko push` compares the Studio's with a file's this way.
 */
export function outdatedLeaves(fields: Fields, data: Record<string, unknown>, prints: Record<string, Partial<Record<Locale, string>>>, main: Locale, locale: Locale): { print: string; file: string }[] {
  const out: { print: string; file: string }[] = []
  for (const [path, byLocale] of Object.entries(prints)) {
    const print = byLocale[locale]
    if (print === undefined) continue
    const at = leafAt(fields, data, path.split('.'))
    // As the reader: a leaf is outdated only where this translation holds its text (the alt of an image without a
    // value has a print from before, but no text a file could mark).
    if (!at || !isRecord(at.value) || at.value[locale] === undefined) continue
    if (print !== printOf(isRecord(at.value) ? at.value[main] : undefined)) out.push({ print: path, file: at.file })
  }
  return out
}

/** The stored value at a print path (`items.r1a2b3c4d5.text`, `image.alt`) and the same path as a file writes it. */
function leafAt(fields: Fields, data: unknown, segments: string[]): { value: unknown; file: string } | undefined {
  let value = data
  let set: Fields | undefined = fields
  let field: Field | undefined
  const file: string[] = []
  for (const segment of segments) {
    if (field?.type === 'list') {
      const index = Array.isArray(value) ? value.findIndex((row) => isRecord(row) && row._id === segment) : -1
      if (index < 0) return undefined
      file.push(String(index))
      value = (value as unknown[])[index]
      set = field.of
      field = undefined
    } else if (field?.type === 'rows') {
      file.push(segment)
      value = isRecord(value) ? value[segment] : undefined
      set = field.of
      field = undefined
    } else if (field?.type === 'image') {
      file.push(segment)
      value = isRecord(value) ? value[segment] : undefined
    } else {
      field = set?.[segment]
      if (!field) return undefined
      file.push(segment)
      value = isRecord(value) ? value[segment] : undefined
    }
  }
  return { value, file: file.join('.') }
}

/**
 * The keys in the order a file holds them: the fields in schema order, the slug right after the field it is made
 * from (W6), then the `$` keys (W5).
 */
function keyOrder(brick: Brick, keys: string[]): string[] {
  const order = Object.keys(brick.fields).filter((k) => !brick.fields[k]!.retired)
  const slug = slugKeyOf(brick)
  const from = slug === undefined ? undefined : (brick.fields[slug] as { from?: string }).from
  if (slug !== undefined && from !== undefined && order.includes(from)) {
    order.splice(order.indexOf(slug), 1)
    order.splice(order.indexOf(from) + 1, 0, slug)
  }
  return [...order, ...META_KEYS, ...keys.filter((k) => !order.includes(k) && !(META_KEYS as readonly string[]).includes(k))]
}

// ---- the one form --------------------------------------------------------------------------------------------------

/** A string as YAML writes it where plain text is allowed, double-quoted where YAML needs it (W1); both readers read it back. */
function scalarText(value: string): string {
  let text = dump(value, { schema: JSON_SCHEMA, lineWidth: -1, quoteStyle: 'double' }).replace(/\n$/, '')
  // Front matter is read with the JSON schema, .yml files with the default one: `~` or `0x10` must be quoted for both.
  // js-yaml 5 dumps an empty text as nothing at all, which no reader reads back (and `load` refuses).
  if (text === '' || (!text.startsWith('"') && !text.startsWith('|') && load(text) !== value)) text = JSON.stringify(value)
  return nbspRaw(text)
}

/** js-yaml escapes a no-break space as `\_` inside double quotes; the files write the character itself. */
const nbspRaw = (text: string) => text.replace(/(^|[^\\])((?:\\\\)*)\\_/g, (_m, before: string, slashes: string) => `${before}${slashes}\u00a0`)

/** A Markdown text in the front matter as a literal block `key: |` (W9), or undefined when no literal block can hold it. */
function literalBlock(key: string, text: string, pad: string): string[] | undefined {
  if (text === '' || text.includes('\r') || /[\u0000-\u0008\u000b-\u001f\u007f\u0085\u2028\u2029\ufeff]/.test(text) || /^[ \t]+$/m.test(text)) return undefined
  const chomp = text.endsWith('\n\n') ? '+' : text.endsWith('\n') ? '' : '-'
  const lines = text.split('\n')
  if (chomp !== '-') lines.pop()
  const first = lines.find((l) => l !== '')
  const indicator = first !== undefined && /^\s/.test(first) ? '2' : ''
  const out = [`${pad}${key}: |${indicator}${chomp}`, ...lines.map((l) => (l === '' ? '' : `${pad}  ${l}`))]
  // The block must read back as the same text; a text that does not (a rare shape) is written double-quoted.
  const back = (load(out.map((l) => l.slice(Math.min(pad.length, l.length))).join('\n'), { schema: JSON_SCHEMA }) as Record<string, unknown>)[key]
  return back === text ? out : undefined
}

const isScalar = (value: unknown) => value === null || typeof value !== 'object'

/** One key and its value as lines at the indent `pad`. */
function emit(key: string, value: unknown, shape: Shape, pad: string): string[] {
  const field = shape.field
  if (typeof value === 'string' && field?.type === 'markdown') {
    const block = literalBlock(key, value, pad)
    if (block) return block
  }
  // A time is quoted (W2): `'19:00'`, as all of the files write it.
  if (typeof value === 'string' && field?.type === 'time' && /^\d\d:\d\d$/.test(value)) return [`${pad}${key}: '${value}'`]
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}${key}: []`]
    // Words in flow form `[a, b]` (W3); a row of a list of one subfield may be `{}` (nothing to translate).
    if (value.every((v) => isScalar(v) || (isRecord(v) && Object.keys(v).length === 0)) && value.every((v) => typeof v !== 'string' || !v.includes('\n'))) {
      return [`${pad}${key}: [${value.map((v) => (isRecord(v) ? '{}' : flowItem(v))).join(', ')}]`]
    }
    // Rows in block form, indented 2 (W4).
    const out = [`${pad}${key}:`]
    for (const item of value) {
      if (!isRecord(item)) { out.push(`${pad}  - ${scalarOf(item)}`); continue }
      const lines = Object.entries(item).flatMap(([k, v]) => emit(k, v, shape.keys?.(k) ?? {}, `${pad}    `))
      if (lines.length === 0) { out.push(`${pad}  - {}`); continue }
      out.push(`${pad}  - ${lines[0]!.slice(pad.length + 4)}`, ...lines.slice(1))
    }
    return out
  }
  if (isRecord(value)) {
    const entries = Object.entries(value)
    if (entries.length === 0) return [`${pad}${key}: {}`]
    if (shape.point) return [`${pad}${key}: { ${entries.map(([k, v]) => `${k}: ${scalarOf(v)}`).join(', ')} }`]
    const inner = field?.type === 'list' ? undefined : shape.keys
    return [`${pad}${key}:`, ...entries.flatMap(([k, v]) => emit(k, v, inner?.(k) ?? {}, `${pad}  `))]
  }
  if (typeof value === 'string' && value.includes('\n')) {
    return nbspRaw(dump({ [key]: value }, { schema: JSON_SCHEMA, lineWidth: -1, quoteStyle: 'double' }).replace(/\n$/, '')).split('\n').map((l) => (l === '' ? l : pad + l))
  }
  return [`${pad}${key}: ${scalarOf(value)}`]
}

/** One word of a flow list: quoted where a flow list needs it (`,`, brackets), and read back the same by both readers. */
function flowItem(value: unknown): string {
  if (typeof value !== 'string') return scalarOf(value)
  const text = nbspRaw(dump([value], { schema: JSON_SCHEMA, flowLevel: 0, lineWidth: -1, quoteStyle: 'double' }).replace(/\n$/, '').slice(1, -1))
  const back = (s: string, schema?: typeof JSON_SCHEMA) => (load(`[${s}]`, schema ? { schema } : undefined) as unknown[])[0]
  return back(text) === value && back(text, JSON_SCHEMA) === value ? text : JSON.stringify(value)
}

const scalarOf = (value: unknown): string => (typeof value === 'string' ? scalarText(value) : value === null ? 'null' : String(value))

// ---- the patcher: an existing file changes only where its values changed (W7) --------------------------------------

/** A top-level key of a front matter: the comment and blank lines above it, and its own lines. */
interface Block { key: string; above: string[]; own: string[] }

/** The front matter of a `.md` text as the reader splits it (comark): `undefined` without one; `after` follows the closing `---`. */
export function splitFrontMatter(text: string): { front: string; after: string } | undefined {
  if (!text.startsWith('---\n')) return undefined
  const end = text.indexOf('\n---', 3)
  // `---` right after `---` is no front matter for the parser: the whole text is the body.
  if (end <= 3) return undefined
  return { front: text.slice(4, end + 1), after: text.slice(end + 4) }
}

/** The body text the reader stores for `after`: without the line break that ends the `---` line and the blank line after it. */
export const bodyOfAfter = (after: string) => after.replace(/^\r?\n/, '').replace(/^\r?\n/, '')

// A plain key ends at its last character that is no space, so the spaces before the colon are read once (a lazy
// `[^:]*?` before `\s*` reads them again for every length it tries).
const KEY_LINE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#"'\-?:,[\]{}](?:[^:]*[^:\s])?)\s*:(?:\s|$)/

function blocksOf(lines: string[]): { blocks: Block[]; tail: string[] } {
  const blocks: Block[] = []
  let pending: string[] = []
  let current: Block | undefined
  for (const line of lines) {
    const key = KEY_LINE.exec(line)
    if (key) {
      current = { key: key[1]!.replace(/^["']|["']$/g, ''), above: pending, own: [line] }
      blocks.push(current)
      pending = []
    } else if (line.trim() === '' || line.startsWith('#')) {
      pending.push(line)
    } else if (current) {
      current.own.push(...pending, line)
      pending = []
    } else {
      pending.push(line)
    }
  }
  return { blocks, tail: pending }
}

function patch(existing: string, ext: string, view: View, body: string | undefined, order: string[], shape: Shape, cx: ViewCx, input: BodyInput): string | undefined {
  const isMd = ext === 'md'
  const split = isMd ? splitFrontMatter(existing) : undefined
  const front = isMd ? (split?.front ?? '') : existing
  const lines = front === '' ? [] : front.replace(/\n$/, '').split('\n')
  const { blocks, tail } = blocksOf(lines)
  let old: Record<string, unknown> = {}
  try {
    old = ((isMd ? loadAll(front, null, { schema: JSON_SCHEMA })[0] : load(front)) ?? {}) as Record<string, unknown>
  } catch { /* an unreadable front matter: every key is written again */ }
  if (!isRecord(old)) old = {}
  // Each kept or rewritten key is one piece (its comments above it, then its lines); new keys become pieces of their own.
  const pieces: { key: string; lines: string[] }[] = []
  for (const block of blocks) {
    if (pieces.some((p) => p.key === block.key)) continue
    const now = view[block.key]
    if (sameValue(block.key, old[block.key], now, cx)) pieces.push({ key: block.key, lines: [...block.above, ...block.own] })
    else if (now !== undefined) pieces.push({ key: block.key, lines: [...block.above, ...emit(block.key, now, shape.keys!(block.key), '')] })
  }
  // A new key goes right after the nearest key before it in the key order that the file has; the file's own order stays.
  for (const key of order) {
    if (view[key] === undefined || pieces.some((p) => p.key === key)) continue
    const before = order.slice(0, order.indexOf(key)).reverse().find((k) => pieces.some((p) => p.key === k))
    const at = before === undefined ? 0 : pieces.findIndex((p) => p.key === before) + 1
    pieces.splice(at, 0, { key, lines: emit(key, view[key], shape.keys!(key), '') })
  }
  const out = pieces.flatMap((p) => p.lines)
  const placed = new Set(pieces.map((p) => p.key))
  const fm = [...out, ...tail]
  const hasKeys = placed.size > 0
  if (!isMd) return fm.length ? `${fm.join('\n')}${existing.endsWith('\n') || existing === '' ? '\n' : ''}` : (cx.isMain ? '' : undefined)
  const oldBody = split ? bodyOfAfter(split.after) : existing
  const keepBody = body !== undefined && renamedBody(oldBody, input) === unrenamed(body, input)
  if (!hasKeys && body === undefined && !cx.isMain && !tail.some((l) => l.trim() !== '')) return undefined
  const text = keepBody && !split ? existing : undefined
  if (!hasKeys && !tail.some((l) => l.trim() !== '')) return text ?? (body ?? '')
  const after = keepBody && split ? split.after : `\n${body ? `\n${body}` : ''}`
  return `---\n${fm.join('\n')}\n---${after}`
}

/**
 * Whether a key's old value means what the writer would write now, at the level of the file's values: money as
 * units, a list's plain values against its rows, `none` against `[]`, a slug
 * left out against the entry's name.
 */
function sameValue(key: string, old: unknown, now: unknown, cx: ViewCx): boolean {
  if (key === cx.slugKey && now === undefined) return old === undefined || (cx.isMain && old === cx.name)
  if (key === '$redirectFrom') return canon(toList(old)) === canon(toList(now))
  if (key === '$publishAt') return publishText(old) === publishText(now)
  const shape = key === '$changes' ? changesShape(cx.fields) : shapeOf(cx.fields[key])
  return canon(norm(old, shape, cx)) === canon(norm(now, shape, cx))
}

const toList = (value: unknown) => (value === undefined ? undefined : Array.isArray(value) ? value : [value])
const publishText = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value)

/** A file value in the shape the reader turns it into, without its conversions: what two forms of one value share. */
function norm(value: unknown, shape: Shape, cx: ViewCx): unknown {
  const field = shape.field
  if (value === null) return undefined
  if (field?.type === 'list' && Array.isArray(value)) {
    const keys = Object.keys(field.of)
    const only = keys.length === 1 ? keys[0]! : undefined
    const rows = value.map((row) => (isRecord(row) ? row : only !== undefined ? { [only]: row } : row))
    const normed = rows.map((row) => (isRecord(row) ? normMap(row, shape.keys!, cx) : row))
    if (normed.length === 0) return cx.isMain && (shape.inChange || !leftOutIsEmpty(field)) ? [] : undefined
    if (!cx.isMain && normed.every((row) => isRecord(row) && Object.keys(row).length === 0)) return undefined
    return normed
  }
  if (field?.type === 'rows' && isRecord(value)) {
    const rows = Object.fromEntries(Object.entries(value).map(([k, cells]) => [k, isRecord(cells) ? normMap(cells, shape.keys!(k).keys!, cx) : cells]))
    if (!cx.isMain && Object.values(rows).every((cells) => isRecord(cells) && Object.keys(cells).length === 0)) return undefined
    return rows
  }
  if (field?.type === 'image' && isRecord(value)) {
    const out: Record<string, unknown> = {}
    if (value.src !== undefined) out.src = value.src
    if (value.alt !== undefined && value.alt !== null && !(value.alt === '' && !cx.isMain)) out.alt = value.alt
    if (isRecord(value.focus)) out.focus = { x: value.focus.x, y: value.focus.y }
    return Object.keys(out).length ? out : undefined
  }
  if (field?.type === 'money' && isRecord(value) && typeof value.amount === 'number') return fromMinor(value.amount, field.currency ?? cx.schema.currency)
  if (field?.type === 'choices' && value === 'none') return field.options.some((o) => o.value === 'none') ? ['none'] : []
  if (field && isTranslatable(field) && value === '' && !cx.isMain) return undefined
  if (Array.isArray(value)) return value.map((v) => (isRecord(v) && shape.keys ? normMap(v, shape.keys, cx) : v))
  if (isRecord(value) && shape.keys) return normMap(value, shape.keys, cx)
  return value
}

function normMap(map: Record<string, unknown>, keys: (k: string) => Shape, cx: ViewCx): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(map)) {
    const n = norm(v, keys(k), cx)
    if (n !== undefined) out[k] = n
  }
  return out
}

/** JSON with sorted keys: two values that differ only in key order are the same. */
function canon(value: unknown): string {
  return JSON.stringify(value ?? null, (_k, v: unknown) => (isRecord(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v))
}

// ---- body images: the served URL in the stored text ↔ the path beside the file -------------------------------------

/** The stored text with each content image the read registered (`/_ginko/img/…`) written as its path relative to the file. */
function bodyPaths(text: string, input: BodyInput): string {
  return unrenamed(text, input)
}

function unrenamed(text: string, input: BodyInput): string {
  if (!input.images?.size || input.contentDir === undefined) return text
  const dir = dirname(join(input.contentDir, input.file))
  const back = new Map<string, string>()
  for (const [url, abs] of input.images) if (text.includes(url)) back.set(url, relative(dir, abs).split(sep).join('/'))
  return back.size ? renameInText(text, back) : text
}

/**
 * The old body as the read stored it (its relative image paths renamed to the served URLs), then turned back as the
 * writer would: two bodies that differ only in how a path is spelled (`./a.jpg`, `a.jpg`) compare equal.
 */
function renamedBody(text: string, input: BodyInput): string {
  if (!input.images?.size || input.contentDir === undefined) return text
  const root = resolve(input.contentDir)
  const dir = dirname(join(root, input.file))
  const byPath = new Map([...input.images].map(([url, abs]) => [abs, url]))
  const renames = new Map<string, string>()
  // Each character is read once: an alt text stops at the next `![` (the image starts there, as Markdown reads it,
  // and the text before it is searched for attributes like any other), and an attribute name starts only at the
  // start of its word.
  for (const match of text.matchAll(/!\[(?:[^\]!]|!(?!\[))*\]\(<?([^)\s>]+)|(?<![\w-])[\w-]+="([^"]+)"/g)) {
    const src = match[1] ?? match[2]!
    if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(src)) continue
    let path: string
    try { path = decodeURI(src.split(/[?#]/)[0]!) } catch { continue }
    const url = byPath.get(resolve(dir, path))
    if (url) renames.set(src, url)
  }
  return unrenamed(renames.size ? renameInText(text, renames) : text, input)
}
