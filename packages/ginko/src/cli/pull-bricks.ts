// `ginko pull <brick…> | --all` (spec 5.6): the Studio's entries of those bricks as files under content/, their images
// under public/, and the note (note.ts) that `ginko diff` and `ginko push` compare against.
//
// Order of the work: fetch GET /pull once; plan every file (write, rename, remove) and image; refuse a file that was
// changed since the last pull (its bytes differ from the note) or, without a note, one whose bytes the pull would change;
// save the new images; write the planned content files into a staging copy of content/ and read it back. Only when the
// read gives back exactly the Studio's entries are the files moved into content/ and the note written. A refusal skips
// that file and is listed (exit 1); everything else is written.
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { Fields, Json } from '../core/types.ts'
import { carryPrints, FILE_REF, mapMarkdownTexts, remapEntryRefs, rewriteEntryLinks, serializeSchema, slugify, stableJson, wallClockIn, type Schema, type SiteInput } from '../core/index.ts'
import type { Change } from '../core/index.ts'
import { CliError, EXTENSIONS, isObject } from './model.ts'
import { NOTE_DIR, readNote, rootsOf, sha256Of, writeNote, type BrickNote, type EntryNote, type Note, type UploadNote } from './note.ts'
import type { PullAnswer, PullEntry } from './platform.ts'

type Content = typeof import('@lupinum/ginko-content')
type FileEntry = import('@lupinum/ginko-content').FileEntry

export interface PullInput {
  config: SiteInput
  /** The folder of ginko.config.ts: content/, public/ and the note are below it. */
  root: string
  site: string
  pull: () => Promise<PullAnswer>
  bricks: string[] | 'all'
  force: boolean
  dryRun: boolean
  fetch: (input: string, init?: RequestInit) => Promise<Response>
  log: (line: string) => void
  content: Content
  now?: Date
}

/** A file under content/ as the folder holds it: `menu/3.schnitzel.en.md`. */
export interface Existing { rel: string; name: string; number?: number; locale?: string; ext: string }

type Op =
  | { kind: 'write'; rel: string; text: string; from?: string }
  | { kind: 'remove'; rel: string }

const isWritable = (ext: string) => ext === 'md' || ext === 'yml' || ext === 'yaml'

/** `3.schnitzel.en.md` → number 3, name `schnitzel`, locale `en`, ext `md` (the reader's file names). */
function partsOf(file: string, locales: readonly string[]): Omit<Existing, 'rel'> {
  const ext = file.slice(file.lastIndexOf('.') + 1)
  const stem = file.slice(0, file.lastIndexOf('.'))
  const numbered = /^(\d+)\.(.+)$/.exec(stem)
  const rest = numbered ? numbered[2]! : stem
  const dot = rest.lastIndexOf('.')
  const locale = dot >= 0 && locales.includes(rest.slice(dot + 1)) ? rest.slice(dot + 1) : undefined
  return { name: locale ? rest.slice(0, dot) : rest, ...(numbered ? { number: Number(numbered[1]) } : {}), ...(locale ? { locale } : {}), ext }
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((d) => d.isFile() && !d.name.startsWith('.')).map((d) => d.name)
  } catch {
    return []
  }
}

/** The files of a brick under content/: the brick's folder for a collection, `content/<brick>.*` for a single. */
export async function filesOf(contentDir: string, brickKey: string, collection: boolean, locales: readonly string[]): Promise<Existing[]> {
  const names = await listFiles(collection ? join(contentDir, brickKey) : contentDir)
  return names.map((n) => ({ rel: collection ? `${brickKey}/${n}` : n, ...partsOf(n, locales) }))
    .filter((f) => ['md', 'yml', 'yaml', 'json', 'csv'].includes(f.ext) && (collection || f.name === brickKey))
}

/** Every file under public/, by path from / (`/media/a.jpg`), for matching an upload by its bytes. */
async function publicFiles(dir: string, base = dir): Promise<string[]> {
  let found: string[] = []
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return [] }
  for (const d of entries) {
    if (d.name.startsWith('.')) continue
    const abs = join(dir, d.name)
    if (d.isDirectory()) found = found.concat(await publicFiles(abs, base))
    else if (/\.(jpe?g|png|webp|avif|pdf)$/i.test(d.name)) found.push(`/${relative(base, abs).split(sep).join('/')}`)
  }
  return found
}

const exists = (abs: string) => stat(abs).then((s) => s.isFile(), () => false)

/** Upload ids an entry uses: image and file values (also in rows and dated changes) and `$file.<id>` in Markdown. */
function uploadIdsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') for (const m of value.matchAll(FILE_REF)) out.add(m[1]!)
  else if (Array.isArray(value)) for (const v of value) uploadIdsOf(v, out)
  else if (isObject(value)) {
    if (typeof value.file === 'string' && !value.file.startsWith('/')) out.add(value.file)
    for (const v of Object.values(value)) uploadIdsOf(v, out)
  }
  return out
}

/** `$file.<id>` in a Markdown text → the file's path under public/, which the reader reads back to the same file. */
function filePathsInText(text: string, paths: Record<string, string>): string {
  return text.replace(FILE_REF, (whole, id: string) => paths[id] ?? whole)
}

/**
 * The Studio's entry as a file entry: refs and links by name (D96), Markdown texts with paths from / and without the
 * leading line breaks of older texts (D172), the rank as its order, the state in the form files write it.
 */
function fileEntryOf(schema: Schema, brickKey: string, entry: PullEntry, rank: number | undefined, names: ReadonlyMap<string, string>, links: ReadonlyMap<string, string>, paths: Record<string, string>): FileEntry {
  const brick = schema.bricks[brickKey]!
  const fields = brick.fields
  const main = schema.locales[0]!
  const text = (t: string) => filePathsInText(rewriteEntryLinks(t, links), paths).replace(/^(\r?\n)+/, '')
  const remap = (data: Record<string, Json>) => mapMarkdownTexts(fields, remapEntryRefs(fields, data, names), text)
  const data = remap(entry.data)
  // The prints of the stored texts, moved to the same texts as written, so a translation stays current.
  const prints = carryPrints(fields, entry.data, data, entry.prints ?? {}, main)
  const changes = entry.changes?.map((c) => ({ ...c, set: remap(c.set as Record<string, Json>) })) as Change[] | undefined
  return {
    id: brick.kind === 'collection' ? `${brickKey}/${entry.name}` : brickKey,
    data,
    ...(rank === undefined ? {} : { order: rank }),
    ...(Object.keys(prints).length ? { prints } : {}),
    ...(entry.redirectFrom?.length ? { redirectFrom: [...entry.redirectFrom].sort() } : {}),
    ...(changes?.length ? { changes } : {}),
    ...(entry.state === 'draft' && entry.publishAt === undefined ? { draft: true as const } : {}),
    ...(entry.publishAt !== undefined ? { publishAt: wallClockIn(schema.timeZone, new Date(entry.publishAt)) } : {}),
  }
}

/** The `$outdated` leaves of a read entry, as `leaf:locale`. */
export const outdatedOf = (prints: FileEntry['prints'], mark: string) => Object.entries(prints ?? {}).flatMap(([leaf, byLocale]) => Object.entries(byLocale ?? {}).filter(([, p]) => p === mark).map(([locale]) => `${leaf}:${locale}`))

/**
 * The file reader gives every list field a list (ginko-content `merge`): a list the entry does not have, or has as
 * null, reads back as an empty one. So both sides of the comparison get the list, in rows of a list as well.
 */
function withLists(fields: Fields, data: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data }
  for (const [key, field] of Object.entries(fields)) {
    if (field.retired || field.type !== 'list') continue
    out[key] = (Array.isArray(out[key]) ? out[key] : []).map((row) => (isObject(row) ? withLists(field.of, row) : row))
  }
  return out
}

/** What the read-back must give again: the values (rows without ids), order, old paths, changes and state. */
function comparable(entry: FileEntry, fields: Fields, manual: boolean, paths: Record<string, string>): string {
  // An empty text is no text (core `isEmpty`, a translation's status): the files leave an empty translation out, so a
  // text '' and a missing one are the same here.
  const swap = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(swap)
    if (isObject(value)) return Object.fromEntries(Object.entries(value).filter(([k, v]) => k !== '_id' && v !== '').map(([k, v]) => [k, k === 'file' && typeof v === 'string' ? (paths[v] ?? v) : swap(v)]))
    return value
  }
  // A root stored as null has no value: the file leaves it out, as it does an absent one, and a text with no language left.
  const data = Object.fromEntries(Object.entries(swap(withLists(fields, entry.data)) as Record<string, unknown>).filter(([, v]) => v !== null && !(isObject(v) && !Object.keys(v).length)))
  return stableJson(swap({ data, order: manual ? entry.order ?? null : null, redirectFrom: entry.redirectFrom ?? [], changes: entry.changes ?? [], draft: entry.draft ?? false, publishAt: entry.publishAt ?? null }))
}

export async function pullBricks(input: PullInput) {
  const { root, content, log } = input
  const schema: Schema = serializeSchema(input.config)
  if (schema.site !== input.site) throw new CliError(`GINKO_KEY is a key of the site “${input.site}”, and ginko.config.ts is the site “${schema.site}”.`, 'USAGE')
  const keys = input.bricks === 'all' ? Object.keys(schema.bricks).filter((k) => schema.bricks[k]!.source !== 'files') : input.bricks
  if (!keys.length) throw new CliError(input.bricks === 'all' ? 'No brick of ginko.config.ts lives in the Studio, so --all pulls nothing. Name the bricks: ginko pull <brick>.' : 'Name the bricks to pull (ginko pull menu events), or pull --all for every brick that lives in the Studio.', 'USAGE')
  for (const key of keys) if (!schema.bricks[key]) throw new CliError(`There is no brick “${key}” in ginko.config.ts.`, 'USAGE')

  const answer = await input.pull()
  for (const key of keys) {
    if (!answer.schema.bricks[key]) throw new CliError(`The Studio has no brick “${key}” yet: release the site with it first.`, 'USAGE')
  }
  const contentDir = join(root, 'content')
  const publicDir = join(root, 'public')
  const note: Note = (await readNote(root, schema.site)) ?? { format: 1, site: schema.site, bricks: {} }
  const live = answer.entries.filter((e) => e.deletedAt === undefined)
  // Refs and links name an entry by `<brick>/<name>` (a single by its brick key); a Markdown link by its name.
  const names = new Map(live.map((e) => [e.id, schema.bricks[e.brick]?.kind === 'collection' ? `${e.brick}/${e.name}` : e.brick]))
  const links = new Map(live.filter((e) => e.name !== undefined).map((e) => [e.id, e.name!]))
  const filesById = new Map(answer.files.map((f) => [f.id, f]))

  const ops: Op[] = []
  const refused: string[] = []
  const images: { path: string; url: string; sha256?: string }[] = []
  const paths: Record<string, string> = {}
  const focus: Record<string, { x: number; y: number }> = {}
  const written: { brick: string; entry: FileEntry; source: PullEntry; files: Record<string, string> }[] = []
  let unchanged = 0
  const heldBack = new Map<string, Set<string>>()
  // Files a refusal leaves as they are: what the reader says about them is not the pull's doing.
  const untouched = new Set<string>()

  // Images first: every entry of the pulled bricks needs its paths before it is written.
  const used = new Set<string>()
  for (const e of live) if (keys.includes(e.brick)) uploadIdsOf([e.data, e.changes ?? []], used)
  const known = new Map(Object.values(note.bricks).flatMap((b) => Object.entries(b.uploads).map(([path, u]) => [u.upload, { path, ...u }] as const)))
  let onDisk: Map<string, string> | undefined
  const taken = new Set<string>()
  for (const id of used) {
    const file = filesById.get(id)
    if (!file) continue
    if (file.mime === 'image/svg+xml') continue
    const noted = known.get(id)
    let path = noted && (await exists(join(publicDir, noted.path))) ? noted.path : undefined
    // The same file already in public/: the bytes the Studio serves, or the original it processed them from.
    const sha = file.sha256 ?? file.originalSha256
    if (!path && sha) {
      onDisk ??= new Map(await Promise.all((await publicFiles(publicDir)).map(async (p) => [sha256Of(await readFile(join(publicDir, p))), p] as const)))
      path = onDisk.get(sha)
    }
    if (!path) {
      const brick = live.find((e) => uploadIdsOf([e.data, e.changes ?? []]).has(id))!.brick
      const stem = slugify(file.name.replace(/\.[^.]+$/, '')) || 'file'
      const ext = EXTENSIONS[file.mime] ?? ''
      for (let n = 1; ; n++) {
        const candidate = `/media/${brick}/${stem}${n === 1 ? '' : `-${n}`}${ext}`
        if (!taken.has(candidate) && !(await exists(join(publicDir, candidate)))) { path = candidate; break }
      }
      images.push({ path, url: file.url, ...(file.sha256 ? { sha256: file.sha256 } : {}) })
    }
    taken.add(path)
    paths[id] = path
    if (file.focus) focus[id] = file.focus
  }

  for (const brickKey of keys) {
    const brick = schema.bricks[brickKey]!
    const collection = brick.kind === 'collection'
    const manual = (brick as { order?: unknown }).order === 'manual'
    const noted = note.bricks[brickKey]
    const existing = await filesOf(contentDir, brickKey, collection, schema.locales)
    const dataFile = existing.find((f) => !isWritable(f.ext))
    if (dataFile) { refused.push(`${dataFile.rel}: pull writes Markdown and YAML files, and this brick is a ${dataFile.ext.toUpperCase()} file. Move its entries to .md or .yml files first.`); continue }
    const entries = live.filter((e) => e.brick === brickKey).sort((a, b) => a.order - b.order)
    const numbered = collection && (manual || existing.some((f) => f.number !== undefined))
    const kept = new Set<string>()
    const held = new Set<string>()
    // Bytes the note knows for a file: changed since the pull when they differ.
    const notedSha = new Map(Object.values(noted?.entries ?? {}).flatMap((n) => Object.values(n.files).map((f) => [f.path, f.sha256] as const)))
    const guard = async (rel: string, next?: string): Promise<boolean> => {
      if (input.force) return true
      const now = await readFile(join(contentDir, rel), 'utf8')
      const sha = notedSha.get(rel)
      if (sha !== undefined ? sha256Of(now) === sha : now === next) return true
      untouched.add(rel)
      refused.push(sha !== undefined
        ? `${rel}: changed since your last pull. Commit or discard the change, or pull --force.`
        : `${rel}: differs from the Studio and there is no note of a pull. Commit it, then pull --force to take the Studio's version.`)
      return false
    }
    for (const [index, source] of entries.entries()) {
      const name = collection ? source.name! : brickKey
      const entry = fileEntryOf(schema, brickKey, source, manual ? index + 1 : undefined, names, links, paths)
      const own = existing.filter((f) => f.name === name)
      const mainFile = own.find((f) => f.locale === undefined)
      const files: Record<string, string> = {}
      // An entry is written whole or not at all: a refused file holds back its other files too.
      const plan: Op[] = []
      const refusedBefore = refused.length
      for (const locale of schema.locales) {
        const suffix = locale === schema.locales[0] ? '' : `.${locale}`
        const old = own.find((f) => (f.locale ?? schema.locales[0]) === locale)
        const ext = old?.ext ?? mainFile?.ext
        const number = manual ? index + 1 : old?.number ?? mainFile?.number
        const target = ext
          ? `${collection ? `${brickKey}/` : ''}${numbered && number !== undefined ? `${number}.` : ''}${name}${suffix}.${ext}`
          : content.newEntryFile(schema, brickKey, entry, locale, existing.filter((f) => f.name !== name).map((f) => f.rel.slice(collection ? brickKey.length + 1 : 0)))
        const before = old ? await readFile(join(contentDir, old.rel), 'utf8') : undefined
        const text = await content.writeEntryFile({ schema, brick: brickKey, entry, locale, file: target, ...(before !== undefined ? { existing: before } : {}), filePaths: paths, fileFocus: focus })
        if (old) kept.add(old.rel)
        if (text === undefined) {
          if (old && (await guard(old.rel))) plan.push({ kind: 'remove', rel: old.rel })
          continue
        }
        files[locale] = target
        if (old && before === text && old.rel === target) { unchanged++; continue }
        if (old && !(await guard(old.rel, text))) continue
        plan.push({ kind: 'write', rel: target, text, ...(old && old.rel !== target ? { from: old.rel } : {}) })
      }
      if (refused.length > refusedBefore) { held.add(name); for (const f of own) untouched.add(f.rel); continue }
      ops.push(...plan)
      written.push({ brick: brickKey, entry, source, files })
    }
    heldBack.set(brickKey, held)
    // Files of entries the Studio no longer has (removed, or never pushed).
    for (const file of existing) {
      if (kept.has(file.rel)) continue
      const sha = notedSha.get(file.rel)
      if (input.force || (sha !== undefined && sha256Of(await readFile(join(contentDir, file.rel), 'utf8')) === sha)) ops.push({ kind: 'remove', rel: file.rel })
      else untouched.add(file.rel), refused.push(sha !== undefined
        ? `${file.rel}: its entry is gone from the Studio, and the file changed since your last pull. Delete it, or pull --force.`
        : `${file.rel}: the Studio has no entry “${file.name}”. Push it first, delete it, or pull --force to remove it.`)
    }
  }

  const svg = [...used].filter((id) => filesById.get(id)?.mime === 'image/svg+xml')
  for (const id of svg) refused.push(`${filesById.get(id)!.name}: an SVG in the Studio cannot be pulled. Replace it in the Studio with a JPEG, PNG or WebP.`)

  const lines = [
    ...images.map((i) => `saved public${i.path}`),
    ...ops.map((op) => (op.kind === 'remove' ? `removed content/${op.rel}` : op.from ? `renamed content/${op.from} → content/${op.rel}` : `wrote content/${op.rel}`)),
  ]
  const waiting = written.filter((w) => w.source.pending || w.source.proposal).map((w) => `${w.entry.id}: ${w.source.pending ? 'has unpublished changes in the Studio; the files show the published version' : 'has an open proposal in the Studio'}. A push refuses it until that is decided.`)
  const summary = { bricks: keys, files: ops.filter((o) => o.kind === 'write').length, removed: ops.filter((o) => o.kind === 'remove').length, images: images.length, unchanged, ...(refused.length ? { refused, ok: false } : {}), ...(waiting.length ? { waiting: waiting.length } : {}) }
  if (input.dryRun) {
    const would = { saved: 'would save', removed: 'would remove', renamed: 'would rename', wrote: 'would write' } as const
    for (const line of lines) log(line.replace(/^(saved|removed|renamed|wrote)/, (verb) => would[verb as keyof typeof would]))
    for (const line of [...waiting, ...refused.map((r) => `refused ${r}`)]) log(line)
    log('Nothing was written (--dry-run).')
    return { ...summary, dryRun: true }
  }

  // Images, then the content files in a staging copy that the reader must read back to exactly the Studio's entries.
  const savedImages: string[] = []
  try {
    for (const image of images) {
      const response = await input.fetch(image.url)
      if (!response.ok) throw new CliError(`Could not download ${image.path} from the Studio (HTTP ${response.status}). Run pull again.`, 'UNAVAILABLE')
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (image.sha256 && sha256Of(bytes) !== image.sha256) throw new CliError(`${image.path} arrived with other bytes than the Studio has. Run pull again.`, 'UNAVAILABLE')
      await mkdir(dirname(join(publicDir, image.path)), { recursive: true })
      await writeFile(join(publicDir, image.path), bytes)
      savedImages.push(image.path)
    }
    const stage = join(root, NOTE_DIR, 'stage')
    await rm(stage, { recursive: true, force: true })
    await mkdir(stage, { recursive: true })
    if (await stat(contentDir).then(() => true, () => false)) await cp(contentDir, join(stage, 'content'), { recursive: true })
    await apply(join(stage, 'content'), ops)
    const now = input.now ?? new Date()
    // The reader reads file bricks only: the pulled bricks are read as files here, whatever their home.
    const asFiles: Schema = { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).map(([k, b]) => [k, keys.includes(k) ? { ...b, source: 'files' as const } : b])) }
    const back = await content.readContent(join(stage, 'content'), publicDir, asFiles, { markdown: 'text', drafts: true, now })
    await rm(stage, { recursive: true, force: true })
    const mine = (file: string) => keys.some((k) => file === `${k}` || file.startsWith(`${k}/`) || file.startsWith(`${k}.`))
    const errors = back.errors.filter((e) => { const rel = e.file.replace(/^.*content\//, ''); return mine(rel) && !untouched.has(rel) })
    const differ: string[] = []
    const read = new Map(keys.flatMap((k) => (back.entries[k] ?? []).map((e) => [e.id, e] as const)))
    for (const w of written) {
      const got = read.get(w.entry.id)
      const manual = (schema.bricks[w.brick] as { order?: unknown }).order === 'manual'
      const fields = schema.bricks[w.brick]!.fields as Fields
      if (!got || comparable(got, fields, manual, {}) !== comparable(w.entry, fields, manual, paths)) differ.push(w.entry.id)
    }
    for (const [id, point] of Object.entries(focus)) {
      const got = back.files[paths[id]!]?.focus
      if (got && (got.x !== point.x || got.y !== point.y)) differ.push(paths[id]!)
    }
    if (errors.length || differ.length) {
      throw new CliError([
        'The files would not read back to the Studio\'s entries, so nothing was written:',
        ...errors.map((e) => `${e.file.replace(/^.*content\//, 'content/')}: ${e.message}`),
        ...differ.map((id) => `${id} reads back with other values.`),
      ].join('\n'))
    }

    await apply(contentDir, ops)
    for (const line of lines) log(line)
    for (const line of [...waiting, ...refused.map((r) => `refused ${r}`)]) log(line)

    // The note: what each pulled entry is now in the files, as the reader gave it back.
    const mark = 'outdated'
    for (const brickKey of keys) {
      const brick = schema.bricks[brickKey]!
      // An entry held back by a refusal keeps what the last pull noted of it.
      const entries: Record<string, EntryNote> = Object.fromEntries(Object.entries(note.bricks[brickKey]?.entries ?? {}).filter(([n]) => heldBack.get(brickKey)?.has(n)))
      for (const w of written.filter((x) => x.brick === brickKey)) {
        const got = read.get(w.entry.id)!
        const files: EntryNote['files'] = {}
        for (const [locale, rel] of Object.entries(w.files)) files[locale] = { path: rel, sha256: sha256Of(await readFile(join(contentDir, rel), 'utf8')) }
        entries[brick.kind === 'collection' ? w.source.name! : brickKey] = {
          id: w.source.id, rev: w.source.rev, ...(w.entry.order === undefined ? {} : { rank: w.entry.order }), files,
          roots: rootsOf(brick.fields as Fields, got.data, { redirectFrom: got.redirectFrom, changes: got.changes, draft: got.draft, publishAt: got.publishAt, outdated: outdatedOf(got.prints, mark) }),
          ...(w.source.pending ? { pending: true as const } : {}), ...(w.source.proposal ? { proposal: true as const } : {}),
        }
      }
      const uploads: Record<string, UploadNote> = {}
      for (const [id, path] of Object.entries(paths)) {
        const file = filesById.get(id)!
        if (!written.some((w) => w.brick === brickKey && uploadIdsOf([w.source.data, w.source.changes ?? []]).has(id))) continue
        uploads[path] = { upload: id, sha256: file.sha256 ?? sha256Of(await readFile(join(publicDir, path))), ...(file.focus ? { focus: file.focus } : {}) }
      }
      note.bricks[brickKey] = { pulledAt: (input.now ?? new Date()).toISOString(), entries, uploads } satisfies BrickNote
    }
    await writeNote(root, note)
  } catch (error) {
    for (const path of savedImages) await rm(join(publicDir, path), { force: true })
    throw error
  }
  return summary
}

/**
 * Applies the planned writes, renames and removals to a content folder. Every old file goes first: a reorder swaps
 * numbers (2.a → 3.a while 3.b → 2.b), and a write must never land on a file that is still to be renamed.
 */
async function apply(dir: string, ops: Op[]): Promise<void> {
  for (const op of ops) {
    if (op.kind === 'remove') await rm(join(dir, op.rel), { force: true })
    else if (op.from) await rm(join(dir, op.from), { force: true })
  }
  for (const op of ops) {
    if (op.kind !== 'write') continue
    await mkdir(dirname(join(dir, op.rel)), { recursive: true })
    await writeFile(join(dir, op.rel), op.text)
  }
}
