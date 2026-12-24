// `ginko diff` and `ginko push <brick…> | --all` (spec 5.6): what the files of Studio bricks changed since the last
// `ginko pull`, and sending it to the Studio.
//
// One plan serves both: read the bricks' files with the file reader (as file bricks), compare each entry's roots with the
// note (note.ts), and fetch GET /pull once for what the Studio has now (revs, unpublished changes, open proposals, the
// files it has). An entry is sent only with the roots that changed; an entry the Studio changed since the pull is
// refused, not overwritten. `diff` lists the plan; `push` without `--yes` lists it and sends nothing; `push --yes` uploads
// the new images, sets changed focus points, sends the entries (25 per call, one write per entry on the platform) and
// notes what the Studio has now, so the next push and pull start from there. `push --propose` sends the same as
// proposals of the key's person: values, new entries, removals and confirms ask for a yes in the Studio; what has no
// proposal form (a slug, an order change, old paths, dated changes, a focus point) holds back its entry.
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import type { Field, Fields, Json } from '../core/types.ts'
import {
  entryLinkRefs, imageInfo, imagePropsOf, mapMarkdownTexts, matchRedirect, remapFileIds, rewriteEntryLinks, serializeSchema, slugKeyOf, slugOfAddress, trimPath, zonedDateTime,
  type Change, type Redirect, type Schema, type SiteInput,
} from '../core/index.ts'
import { localSources, toFileRefs } from './files-export.ts'
import { CliError, isObject } from './model.ts'
import { readNote, rootsOf, sha256Of, writeNote, type BrickNote, type EntryNote, type Note, type UploadNote } from './note.ts'
import type { PullAnswer, PullEntry, PushItem, PushOutcome, PushRefusal } from './platform.ts'
import { filesOf } from './pull-bricks.ts'

type Content = typeof import('@lupinum/ginko-content')
type FileEntry = import('@lupinum/ginko-content').FileEntry
type Focus = { x: number; y: number }

/** The platform calls of a push, for one site. */
export interface PushPlatform {
  pull: () => Promise<PullAnswer>
  push: (items: PushItem[]) => Promise<PushOutcome[]>
  upload: (name: string, mime: string, bytes: Uint8Array) => Promise<string>
  uploadStatus: (upload: string) => Promise<'processing' | 'ready' | 'failed' | 'missing'>
  focus: (upload: string, focus: Focus | null) => Promise<void>
}

export interface PushInput {
  config: SiteInput
  /** The folder of ginko.config.ts: content/, public/ and the note are below it. */
  root: string
  site: string
  bricks: string[] | 'all'
  /** `diff` lists, `plan` (push without --yes) lists and sends nothing, `send` (push --yes) sends. */
  mode: 'diff' | 'plan' | 'send'
  /** `--remove`: a missing file removes its entry (or its language) in the Studio. */
  remove: boolean
  /** `--propose`: the entries go to the Studio as proposals; an entry with a change a proposal cannot carry is refused. */
  propose?: boolean
  platform: PushPlatform
  log: (line: string) => void
  content: Content
  now?: Date
  /** Waits between two looks at an upload that is still being processed. */
  sleep?: (ms: number) => Promise<void>
}

/**
 * An entry's old paths (`$redirectFrom`) as the Studio takes them: addresses of its collection, of which it keeps the
 * slug. A path that is none, and that the site's `redirects` forward to one, is sent as that address (D194): after a
 * collection moved (D192) the files still name the paths of the old address, and the rule the move asked for leads
 * them to the new one. `moved` names those; `unknown` the paths that are no address either way. `route` is the
 * collection's route on the platform, which reads the paths: a route the site file changed and no release sent yet
 * is not it. A slash at the end of a path or of a rule's target does not count, as on the site.
 */
export function oldAddresses(route: Partial<Record<string, string>> | undefined, redirects: readonly Redirect[], paths: readonly string[]) {
  const sent = new Set<string>()
  const moved: { from: string; to: string }[] = []
  const unknown: string[] = []
  for (const path of paths) {
    const at = trimPath(path)
    if (slugOfAddress(route, at)) { sent.add(at); continue }
    const to = matchRedirect(redirects, at)?.to
    if (to !== undefined && slugOfAddress(route, trimPath(to))) { sent.add(trimPath(to)); moved.push({ from: path, to: trimPath(to) }) }
    else unknown.push(path)
  }
  return { sent: [...sent].sort(), moved, unknown }
}

/** The most entries one POST /push takes (the platform's PUSH_MAX). */
const BATCH = 25
/** How long a push waits for the platform to process one upload. */
const UPLOAD_WAIT_MS = 120_000
const STATE_ROOTS = ['$draft', '$publishAt'] as const

/** One entry the push would send. */
interface Planned {
  brick: string
  name: string
  /** `menu/schnitzel`, or the brick key of a single. */
  key: string
  kind: 'change' | 'new' | 'remove'
  /** The roots that changed in the files (for the list). */
  roots: string[]
  /** Per language the outdated translations a removed `$outdated` mark says are still right (print paths). */
  confirm?: { locale: string; leaves: string[] }[]
  /** Manual order: the entry this one follows now (null: first); only when it moved or is new. */
  after?: string | null
  read?: FileEntry
  noted?: EntryNote
  studio?: PullEntry
  /** Paths under public/ (or beside a Markdown file) the values to send use. */
  paths: string[]
  /** Place in the files' order, so the calls keep it. */
  index: number
}

/** `sends`: the sentence of `push --yes`; a diff and a plan say what a push would do. */
const SENTENCES: Record<PushRefusal, (key: string, brick: string, sends?: boolean) => string> = {
  changed: (key, _brick, sends = true) => `${key}: changed in the Studio since your last pull, so your change ${sends ? 'was not sent' : 'would not be sent'}. Commit your files, run pull --force and make the change again.`,
  pending: (key) => `${key}: has unpublished changes in the Studio. Publish or discard them there, then pull and push again.`,
  proposal: (key) => `${key}: has an open proposal in the Studio. Accept or decline it there, then pull and push again.`,
  gone: (key) => `${key}: is no longer in the Studio (removed, or in the trash). Pull to remove its file, or restore the entry in the Studio.`,
  exists: (key) => `${key}: the Studio already has an entry with this name. Pull first, or rename the file.`,
  inTrash: (key) => `${key}: an entry with this name is in the Studio's trash. Restore or delete it there, or rename the file.`,
  repository: (_key, brick) => `${brick} lives in the repository on the platform (studio.bricks did not list it at the last release). Release the site with ${brick} in studio.bricks, then push.`,
  unknownBrick: (_key, brick) => `${brick}: the Studio has no such brick. Release the site with it first.`,
}

const CANNOT = (key: string, what: string[]) => `${key}: A proposal cannot carry ${what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0]}: push it without --propose, or change it in the Studio.`

const SVG = (file: string) => `${file} is an SVG. The Studio takes JPEG, PNG and WebP: convert the file, or keep this brick in the repository.`

/** A row id as the platform makes them (`rowIdPattern`): 10 characters of A-Z a-z 0-9 _ -. */
const ROW_ID = /^[A-Za-z0-9_-]{10}$/
const newRowId = () => randomBytes(8).toString('base64url').slice(0, 10)

/**
 * The value with the row ids the Studio has, by position (`before` is the Studio's value of the same root): the reader
 * numbers rows by their place, the platform keeps its own ids, and a new row gets a new one.
 */
function withRowIds(value: Json, before: unknown): Json {
  if (Array.isArray(value)) {
    return value.map((item, i) => {
      const prior = Array.isArray(before) ? before[i] : undefined
      const out = withRowIds(item, prior)
      if (!isObject(out)) return out
      const id = isObject(prior) && typeof prior._id === 'string' && ROW_ID.test(prior._id) ? prior._id : newRowId()
      return { ...out, _id: id }
    })
  }
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === '_id' ? v : withRowIds(v as Json, isObject(before) ? before[k] : undefined)]))
  return value
}

/** The `file` paths of image and file values (also in rows) of these roots. */
function valuePaths(fields: Fields, data: Record<string, Json>, out: Set<string>): void {
  const walk = (field: Field, value: Json | undefined) => {
    if (value === undefined || value === null) return
    if ((field.type === 'image' || field.type === 'file') && isObject(value) && typeof value.file === 'string' && value.file.startsWith('/')) out.add(value.file)
    if ((field.type === 'list' || field.type === 'rows') && isObject(field.of)) {
      const rows = Array.isArray(value) ? value : isObject(value) ? Object.values(value) : []
      for (const row of rows) if (isObject(row)) for (const [k, inner] of Object.entries(field.of as Fields)) walk(inner, row[k] as Json | undefined)
    }
  }
  for (const [key, value] of Object.entries(data)) if (fields[key]) walk(fields[key]!, value)
}

/** The longest run of entries that kept their order (ranks rising): the others moved. Returns the indexes kept. */
function keptInOrder(ranks: (number | undefined)[]): Set<number> {
  const idx = ranks.map((r, i) => [r, i] as const).filter((x): x is readonly [number, number] => x[0] !== undefined)
  const tails: number[] = []
  const prev = new Map<number, number | undefined>()
  for (let j = 0; j < idx.length; j++) {
    let lo = 0
    let hi = tails.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (idx[tails[mid]!]![0] < idx[j]![0]) lo = mid + 1; else hi = mid }
    prev.set(j, lo > 0 ? tails[lo - 1] : undefined)
    tails[lo] = j
  }
  const kept = new Set<number>()
  for (let j: number | undefined = tails[tails.length - 1]; j !== undefined; j = prev.get(j)) kept.add(idx[j]![1])
  return kept
}

/** The bytes of a file a value names, its MIME type, or a refusal. */
function mimeOf(path: string, bytes: Uint8Array): string | undefined {
  const info = imageInfo(bytes)
  if (info?.type === 'jpeg') return 'image/jpeg'
  if (info?.type === 'png') return 'image/png'
  if (info?.type === 'webp') return 'image/webp'
  if (!info && Buffer.from(bytes.subarray(0, 5)).toString('latin1') === '%PDF-') return 'application/pdf'
  return /\.svg$/i.test(path) ? 'image/svg+xml' : undefined
}

export async function pushBricks(input: PushInput) {
  const { root, content, log, platform } = input
  const schema: Schema = serializeSchema(input.config)
  if (schema.site !== input.site) throw new CliError(`GINKO_KEY is a key of the site “${input.site}”, and ginko.config.ts is the site “${schema.site}”.`, 'USAGE')
  const command = input.mode === 'diff' ? 'diff' : 'push'
  const keys = input.bricks === 'all' ? Object.keys(schema.bricks).filter((k) => schema.bricks[k]!.source !== 'files') : input.bricks
  if (!keys.length) throw new CliError(input.bricks === 'all' ? `No brick of ginko.config.ts lives in the Studio, so --all has nothing to ${command}.` : `Name the bricks (ginko ${command} menu events), or use --all for every brick that lives in the Studio.`, 'USAGE')
  for (const key of keys) if (!schema.bricks[key]) throw new CliError(`There is no brick “${key}” in ginko.config.ts.`, 'USAGE')

  const refused: string[] = []
  // A brick the config keeps in the repository has no Studio entries to write.
  const local = keys.filter((k) => schema.bricks[k]!.source === 'files')
  for (const key of local) refused.push(`${key} lives in the repository (studio.bricks in ginko.config.ts does not list it). Add it to studio.bricks, release, then push.`)
  const bricks = keys.filter((k) => !local.includes(k))

  const contentDir = join(root, 'content')
  const publicDir = join(root, 'public')
  const now = input.now ?? new Date()
  // The reader reads file bricks only: the bricks to push are read as files here, whatever their home.
  const asFiles: Schema = { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).map(([k, b]) => [k, bricks.includes(k) ? { ...b, source: 'files' as const } : b])) }
  const read = await content.readContent(contentDir, publicDir, asFiles, { markdown: 'text', drafts: true, now })
  const mine = (rel: string) => bricks.some((k) => rel === k || rel.startsWith(`${k}/`) || rel.startsWith(`${k}.`))
  const errors = read.errors.filter((e) => mine(e.file.replace(/^.*content\//, '')))
  if (errors.length) throw new CliError(`The files have errors, so nothing was compared:\n${errors.map(content.errorLine).join('\n')}`)

  const note: Note = (await readNote(root, schema.site)) ?? { format: 1, site: schema.site, bricks: {} }
  const answer = await platform.pull()
  const live = answer.entries.filter((e) => e.deletedAt === undefined)
  /** A collection's route as the Studio has it: the platform reads an entry's old paths by it (oldAddresses). */
  const studioRoute = (brickKey: string) => {
    const brick = answer.schema.bricks[brickKey]
    return brick?.kind === 'collection' ? brick.route : undefined
  }
  const studioByKey = new Map(live.map((e) => [schema.bricks[e.brick]?.kind === 'collection' ? `${e.brick}/${e.name}` : e.brick, e]))
  const studioById = new Map(answer.entries.map((e) => [e.id, e]))
  const imageProps = imagePropsOf(input.config.components)

  const planned: Planned[] = []
  /** Entries whose files changed and that the push will not send: their note stays as it was. */
  const held = new Set<string>()
  let unchanged = 0
  let index = 0

  for (const brickKey of bricks) {
    const brick = schema.bricks[brickKey]!
    if (!answer.schema.bricks[brickKey]) { refused.push(SENTENCES.unknownBrick(brickKey, brickKey)); continue }
    if (answer.schema.bricks[brickKey]!.source === 'files') { refused.push(SENTENCES.repository(brickKey, brickKey)); continue }
    const collection = brick.kind === 'collection'
    const manual = (brick as { order?: unknown }).order === 'manual'
    const fields = brick.fields as Fields
    const noted = note.bricks[brickKey]
    // A single the release made from its defaults and nobody saved since (rev 1) counts as empty: a first push makes it
    // what the file says (a default the file leaves out is emptied).
    const untouched = (e: PullEntry) => e.kind === 'single' && e.rev === 1 && !e.pending && !e.proposal
    const inStudio = live.filter((e) => e.brick === brickKey)
    if (!noted && inStudio.some((e) => !untouched(e))) {
      refused.push(`${brickKey}: there is no note of a pull, and the Studio has entries of this brick. Pull it first (ginko pull ${brickKey}), then push.`)
      continue
    }
    const files = await filesOf(contentDir, brickKey, collection, schema.locales)
    const entries = [...(read.entries[brickKey] ?? [])].sort((a, b) => (manual ? (a.order ?? 0) - (b.order ?? 0) : 0))
    const nameOf = (e: FileEntry) => (collection ? e.id.slice(brickKey.length + 1) : brickKey)
    const keyOf = (name: string) => (collection ? `${brickKey}/${name}` : brickKey)
    const fileOf = (name: string, locale?: string) => files.find((f) => f.name === name && f.locale === locale)?.rel
    const brickPlans: Planned[] = []
    // An old path the Studio could not keep holds back its entry and is named (the platform would refuse the entry).
    const oldPathProblem = (name: string, entry: FileEntry): string | undefined => {
      if (brick.kind !== 'collection' || !entry.redirectFrom?.length) return undefined
      const at = fileOf(name) ? `content/${fileOf(name)}` : keyOf(name)
      const route = studioRoute(brickKey)
      if (!route) return `${at}: ${brickKey} has no pages in the Studio (no line in \`entries\`), so its entries have no old paths. Remove $redirectFrom.`
      const { unknown } = oldAddresses(route, input.config.redirects ?? [], entry.redirectFrom)
      if (!unknown.length) return undefined
      const [is, it] = unknown.length === 1 ? ['is', 'it'] : ['are', 'them']
      return `${at}: ${unknown.map((p) => `“${p}”`).join(', ')} in $redirectFrom ${is} not an address of ${brickKey} (${[...new Set(Object.values(route))].join(', ')}), and \`redirects\` in ginko.config.ts does not forward ${it} to one. Write the old address of the entry, or add the rule.`
    }

    for (const entry of entries) {
      const name = nameOf(entry)
      const key = keyOf(name)
      const studioSingle = !collection && !noted ? studioByKey.get(brickKey) : undefined
      const before = noted?.entries[name] ?? (studioSingle && untouched(studioSingle) ? { id: studioSingle.id, rev: 1, files: {}, roots: rootsOf(fields, studioSingle.data, {}) } : undefined)
      const roots = rootsOf(fields, entry.data, { redirectFrom: entry.redirectFrom, changes: entry.changes, draft: entry.draft, publishAt: entry.publishAt })
      const plan: Planned = { brick: brickKey, name, key, kind: before ? 'change' : 'new', roots: [], read: entry, paths: [], index: index++ }
      if (!before) {
        if (!collection) { refused.push(`${key}: the Studio has this single and there is no note of it. Pull it first (ginko pull ${brickKey}), then push.`); held.add(key); continue }
        const problem = oldPathProblem(name, entry)
        if (problem) { refused.push(problem); held.add(key); continue }
        brickPlans.push(plan)
        continue
      }
      plan.noted = before
      plan.studio = studioById.get(before.id)
      plan.roots = Object.keys(roots).filter((r) => r !== '$outdated' && roots[r] !== before.roots[r])
      // `$outdated`: the platform marks a translation outdated when the main text changes, so an added mark is not
      // sent. A removed one says "checked, still right": a leaf the Studio has as outdated and the file no longer marks
      // (and whose field is not sent anyway) is confirmed.
      if (roots.$outdated !== before.roots.$outdated && plan.studio) {
        const studio = plan.studio
        const confirm = schema.locales.slice(1).map((locale) => {
          const marked = new Set(content.outdatedLeaves(fields, entry.data, entry.prints ?? {}, schema.locales[0]!, locale).map((l) => l.file))
          const leaves = content.outdatedLeaves(fields, studio.data, studio.prints ?? {}, schema.locales[0]!, locale)
            .filter((l) => !marked.has(l.file) && !plan.roots.includes(l.print.split('.')[0]!)).map((l) => l.print)
          return { locale, leaves }
        }).filter((c) => c.leaves.length)
        if (confirm.length) plan.confirm = confirm
      }
      // A translation file the pull wrote and that is gone now.
      const lost = Object.entries(before.files).filter(([locale]) => locale !== schema.locales[0] && !entry.sources?.[locale]).map(([, f]) => f.path)
      const problems: string[] = []
      if (lost.length && !input.remove) for (const path of lost) problems.push(`content/${path} is missing. Restore the file, or push --remove to remove its language of ${key} in the Studio.`)
      const state = plan.roots.filter((r) => (STATE_ROOTS as readonly string[]).includes(r))
      if (state.length) problems.push(`${fileOf(name) ? `content/${fileOf(name)}` : key}: ${state.join(' and ')} changed. The Studio keeps the state of an entry it has: publish, unpublish or schedule it there, then pull.`)
      const oldPath = plan.roots.includes('$redirectFrom') ? oldPathProblem(name, entry) : undefined
      if (oldPath) problems.push(oldPath)
      brickPlans.push(plan)
      if (problems.length) { refused.push(...problems); held.add(key); plan.roots = [] }
    }

    // Manual order: entries that left the longest run of kept ranks moved; they and new entries name the entry before them.
    if (manual) {
      const ranks = brickPlans.map((p) => (held.has(p.key) ? undefined : p.noted?.rank))
      const kept = keptInOrder(ranks)
      brickPlans.forEach((p, i) => {
        if (held.has(p.key) || kept.has(i)) return
        p.after = i === 0 ? null : brickPlans[i - 1]!.name
      })
    }

    // Files of entries the pull wrote that are gone now.
    const present = new Set(entries.map(nameOf))
    for (const [name, before] of Object.entries(noted?.entries ?? {})) {
      if (present.has(name)) continue
      const key = keyOf(name)
      const studio = studioById.get(before.id)
      if (!studio || studio.deletedAt !== undefined) continue
      const main = before.files[schema.locales[0]!]?.path ?? Object.values(before.files)[0]?.path ?? key
      if (!collection) { refused.push(`content/${main} is missing. A single cannot be removed: restore the file.`); held.add(key); continue }
      if (!input.remove) { refused.push(`content/${main} is missing. Restore the file, or push --remove to remove ${key} in the Studio.`); held.add(key); continue }
      brickPlans.push({ brick: brickKey, name, key, kind: 'remove', roots: [], noted: before, studio, paths: [], index: index++ })
    }

    for (const plan of brickPlans) {
      if (held.has(plan.key)) continue
      if (plan.kind === 'change' && !plan.roots.length && plan.after === undefined && !plan.confirm) { unchanged++; continue }
      planned.push(plan)
    }
  }

  // What the Studio says about an entry before anything is sent: changed since the pull, unpublished changes, a proposal.
  const toSend: Planned[] = []
  for (const plan of planned) {
    if (plan.kind !== 'new') {
      const studio = plan.studio
      const reason: PushRefusal | undefined = !studio || studio.deletedAt !== undefined ? 'gone' : studio.rev !== plan.noted!.rev ? 'changed' : studio.pending ? 'pending' : studio.proposal ? 'proposal' : undefined
      if (reason) { refused.push(SENTENCES[reason](plan.key, plan.brick, input.mode === 'send')); held.add(plan.key); continue }
    } else if (studioByKey.has(plan.key)) {
      refused.push(SENTENCES.exists(plan.key, plan.brick)); held.add(plan.key); continue
    }
    toSend.push(plan)
  }

  // The files the values to send use; an SVG holds back its entry.
  const located = new Map<string, string>()
  const locate = (src: string): string | undefined => {
    if (located.has(src)) return located.get(src)
    const beside = read.images.get(src)
    const abs = beside ?? resolve(publicDir, src.replace(/^\/+/, ''))
    if (!beside && !abs.startsWith(resolve(publicDir) + sep)) return undefined
    located.set(src, abs)
    return abs
  }
  const bytesOf = new Map<string, Uint8Array>()
  const loaded = async (src: string) => {
    if (!bytesOf.has(src)) bytesOf.set(src, new Uint8Array(await readFile(locate(src)!)))
    return bytesOf.get(src)!
  }
  const sending: Planned[] = []
  for (const plan of toSend) {
    if (plan.kind === 'remove') { sending.push(plan); continue }
    const fields = schema.bricks[plan.brick]!.fields as Fields
    const data = rootsData(plan)
    const paths = new Set<string>()
    valuePaths(fields, data, paths)
    for (const change of plan.roots.includes('$changes') || plan.kind === 'new' ? plan.read!.changes ?? [] : []) valuePaths(fields, change.set as Record<string, Json>, paths)
    const texts: string[] = []
    mapMarkdownTexts(fields, data, (t) => { texts.push(t); return t })
    for (const text of texts) for (const src of await localSources(text, imageProps)) if (locate(src)) paths.add(src)
    // A path without a file stays as it is (the reader names a missing file of a value; a text keeps its path).
    const found: string[] = []
    const svg: string[] = []
    for (const path of paths) {
      const bytes = locate(path) && await loaded(path).catch(() => undefined)
      if (!bytes) continue
      if (mimeOf(path, bytes) === 'image/svg+xml') svg.push(SVG(basename(path)))
      found.push(path)
    }
    if (svg.length) { refused.push(...svg.map((s) => `${plan.key}: ${s}`)); held.add(plan.key); continue }
    plan.paths = found
    sending.push(plan)
  }

  /** The fields of an entry the push sends, as the files give them: all of a new entry, else the changed ones. */
  function rootsData(plan: Planned): Record<string, Json> {
    const data = plan.read!.data
    if (plan.kind === 'new') return data
    // A field that is gone from the files is sent as null: the Studio empties it.
    return Object.fromEntries(plan.roots.filter((r) => !r.startsWith('$')).map((r) => [r, Object.hasOwn(data, r) ? data[r]! : null]))
  }

  // Focus points: the file's point, against what the note (or, for a file new to the note, the Studio) knows.
  const uploadsNoted = new Map<string, UploadNote>()
  for (const key of bricks) for (const [path, u] of Object.entries(note.bricks[key]?.uploads ?? {})) uploadsNoted.set(path, u)
  // A file in public/ is the Studio's when its bytes are what the Studio serves or the original it processed them from.
  const studioBySha = new Map(answer.files.flatMap((f) => [f.sha256, f.originalSha256].filter((sha) => sha !== undefined).map((sha) => [sha, f] as const)))
  // Entry ids of the reader are `<brick>/<name>`, a single's its brick key: the keys of this push.
  const pathsOf = (key: string) => {
    const out = new Set<string>()
    for (const entry of read.entries[key] ?? []) if (!held.has(entry.id)) valuePaths(schema.bricks[key]!.fields as Fields, entry.data, out)
    return out
  }
  const usedPaths = new Set(bricks.flatMap((key) => [...pathsOf(key)]))
  const focusPlan: { path: string; focus: Focus | null; known?: string }[] = []
  for (const path of usedPaths) {
    if (!locate(path)) continue
    const bytes = await loaded(path).catch(() => undefined)
    if (!bytes || mimeOf(path, bytes) === 'image/svg+xml' || !mimeOf(path, bytes)?.startsWith('image/')) continue
    const sha = sha256Of(bytes)
    const want = read.files[path]?.focus
    const notedUpload = uploadsNoted.get(path)
    const same = (a?: Focus | null, b?: Focus | null) => (a?.x ?? null) === (b?.x ?? null) && (a?.y ?? null) === (b?.y ?? null)
    if (notedUpload && notedUpload.sha256 === sha) {
      // A missing focus clears the point only when the note had one: then the file's point was removed on purpose.
      if (!same(want, notedUpload.focus)) focusPlan.push({ path, focus: want ?? null, known: notedUpload.upload })
      continue
    }
    const studio = studioBySha.get(sha)
    if (want && !same(want, studio?.focus)) focusPlan.push({ path, focus: want, ...(studio ? { known: studio.id } : {}) })
  }

  // `--propose`: what has no proposal form holds back its entry; a focus point of a file the Studio has is one of them.
  // An upload new to the Studio still takes its point (uploads go directly; no value uses it before a yes).
  /** How many proposals the push of an entry opens: values and confirms one per language, a new entry its request. */
  const proposalsOf = (plan: Planned) => plan.kind === 'remove' ? 1 : plan.kind === 'new' ? (plan.read!.draft ? 0 : 1)
    : (plan.roots.some((r) => !r.startsWith('$')) ? 1 : 0) + (plan.confirm?.length ?? 0)
  if (input.propose) {
    const focusRefused = new Set(focusPlan.filter((f) => f.known).map((f) => f.path))
    for (const path of focusRefused) refused.push(CANNOT(`public${path}`, ['a focus change']))
    focusPlan.splice(0, focusPlan.length, ...focusPlan.filter((f) => !focusRefused.has(f.path)))
    const kept = sending.filter((plan) => {
      if (plan.kind === 'remove') return true
      const brick = schema.bricks[plan.brick]!
      const slugKey = brick.kind === 'collection' ? slugKeyOf(brick) : undefined
      const has = (root: string, list?: unknown[]) => plan.kind === 'new' ? !!list?.length : plan.roots.includes(root)
      const what = [
        ...(plan.kind === 'change' && slugKey !== undefined && plan.roots.includes(slugKey) ? ['a slug change'] : []),
        ...(plan.kind === 'change' && plan.after !== undefined ? ['an order change'] : []),
        ...(has('$redirectFrom', plan.read!.redirectFrom) ? ['new old paths'] : []),
        ...(has('$changes', plan.read!.changes) ? ['dated changes'] : []),
        ...(plan.paths.some((p) => focusRefused.has(p)) ? ['a focus change'] : []),
      ]
      if (!what.length) return true
      refused.push(CANNOT(plan.key, what)); held.add(plan.key)
      return false
    })
    sending.splice(0, sending.length, ...kept)
  }

  /** Said with the entry: the old paths of a former address in its list, and the address each one is sent as. */
  const forwarded = (plan: Planned) => {
    const brick = schema.bricks[plan.brick]!
    if (brick.kind !== 'collection' || plan.kind === 'remove' || !(plan.kind === 'new' || plan.roots.includes('$redirectFrom'))) return ''
    const { moved } = oldAddresses(studioRoute(plan.brick), input.config.redirects ?? [], plan.read!.redirectFrom ?? [])
    return moved.length ? ` (old paths as \`redirects\` forwards them: ${moved.map((m) => `${m.from} → ${m.to}`).join(', ')})` : ''
  }

  // The list.
  const lines: string[] = []
  for (const plan of sending) {
    const where = plan.kind === 'remove' ? 'remove' : plan.kind === 'new' ? 'new' : plan.roots.length || plan.confirm ? 'change' : 'move'
    const what = plan.kind === 'change' ? [...plan.roots, ...(plan.after !== undefined ? ['order'] : []), ...(plan.confirm ?? []).map((c) => `still right in ${c.locale}: ${c.leaves.join(', ')}`)].join(', ') : ''
    lines.push(`${where} ${plan.key}${what ? `: ${what}` : ''}${forwarded(plan)}`)
  }
  for (const f of focusPlan) lines.push(f.focus ? `focus public${f.path}: { x: ${f.focus.x}, y: ${f.focus.y} }` : `focus public${f.path}: none`)
  const summary = {
    bricks: keys, changed: sending.filter((p) => p.kind === 'change').length, new: sending.filter((p) => p.kind === 'new').length,
    removed: sending.filter((p) => p.kind === 'remove').length, focus: focusPlan.length, unchanged,
    ...(input.propose ? { proposals: sending.reduce((n, p) => n + proposalsOf(p), 0) } : {}),
    ...(refused.length ? { refused, ok: false } : {}),
  }
  if (input.mode !== 'send') {
    for (const line of lines) log(line)
    for (const line of refused) log(`refused ${line}`)
    if (input.mode === 'plan' && input.propose && sending.length) log(`Nothing sent. push --propose --yes opens ${summary.proposals} ${summary.proposals === 1 ? 'proposal' : 'proposals'}${focusPlan.length || sending.some((p) => !proposalsOf(p)) ? ' and sends the rest' : ''}.`)
    else if (input.mode === 'plan') log(sending.length || focusPlan.length ? 'Nothing sent. push --yes sends it.' : 'Nothing to send.')
    else if (!sending.length && !focusPlan.length && !refused.length) log('No differences.')
    return summary
  }

  // Send: uploads first (each must be processed before a value may use it), then focus points, then the entries.
  const sleep = input.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const uploadOf = new Map<string, string>()
  const failed: string[] = []
  const resolveUpload = async (path: string): Promise<string> => {
    if (uploadOf.has(path)) return uploadOf.get(path)!
    const bytes = await loaded(path)
    const sha = sha256Of(bytes)
    const noted = uploadsNoted.get(path)
    const id = noted && noted.sha256 === sha ? noted.upload : studioBySha.get(sha)?.id ?? await uploadNew(path, bytes)
    uploadOf.set(path, id)
    return id
  }
  const uploadNew = async (path: string, bytes: Uint8Array): Promise<string> => {
    const id = await platform.upload(basename(locate(path)!), mimeOf(path, bytes) ?? 'application/octet-stream', bytes)
    const until = Date.now() + UPLOAD_WAIT_MS
    for (let wait = 250; ; wait = Math.min(wait * 2, 4000)) {
      const status = await platform.uploadStatus(id)
      if (status === 'ready') break
      if (status !== 'processing') throw new CliError(`The Studio could not process ${path} (${status}). Check the file and push again.`)
      if (Date.now() > until) throw new CliError(`The Studio is still processing ${path}. Push again in a minute.`, 'UNAVAILABLE')
      await sleep(wait)
    }
    log(`uploaded public${path}`)
    return id
  }

  const results = new Map<string, { id: string; rev: number }>()
  let proposed = 0
  /** New entries a proposal made as drafts: noted like sent ones, counted as proposed. */
  const proposedNew = new Set<string>()
  const focusDone = new Map<string, Focus | null>()
  try {
    for (const plan of sending) for (const path of plan.paths) await resolveUpload(path)
    for (const f of focusPlan) {
      const id = f.known ?? await resolveUpload(f.path)
      uploadOf.set(f.path, id)
      await platform.focus(id, f.focus)
      focusDone.set(f.path, f.focus)
      log(f.focus ? `set the focus of public${f.path}` : `cleared the focus of public${f.path}`)
    }

    // Links in Markdown name an entry `$brick.name`; the Studio stores its id, known once the entry exists.
    const linkIds = new Map(live.map((e) => [`${e.brick}/${e.name}`, e.id]))
    const newKeys = new Set(sending.filter((p) => p.kind === 'new').map((p) => p.key))
    const itemOf = (plan: Planned): PushItem | undefined => {
      if (plan.kind === 'remove') return { brick: plan.brick, name: plan.name, rev: plan.noted!.rev, remove: true }
      const fields = schema.bricks[plan.brick]!.fields as Fields
      const refs = new Map(plan.paths.map((p) => [p, `$file.${uploadOf.get(p)!}`]))
      const ids = new Map(plan.paths.map((p) => [p, uploadOf.get(p)!]))
      let waiting = false
      const text = (t: string) => {
        for (const ref of entryLinkRefs(t)) if (newKeys.has(ref) && !linkIds.has(ref)) waiting = true
        return rewriteEntryLinks(toFileRefs(t, refs, imageProps), linkIds)
      }
      const stored = (data: Record<string, Json>, before: Record<string, Json> | undefined) => {
        const out = mapMarkdownTexts(fields, remapFileIds(fields, data, ids), text)
        return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, withRowIds(v, before?.[k])]))
      }
      const entry = plan.read!
      const studioData = plan.studio?.data
      const item: PushItem = { brick: plan.brick, name: plan.name }
      const data = rootsData(plan)
      if (Object.keys(data).length) item.fields = stored(data, studioData)
      if (plan.kind === 'new' || plan.roots.includes('$changes')) {
        const changes = (entry.changes ?? []).map((c): Change => ({ ...c, set: stored(c.set as Record<string, Json>, studioData) } as Change))
        if (plan.kind === 'change' || changes.length) item.changes = changes.map(({ from, until, yearly, name, set }) => ({ from, ...(until ? { until } : {}), ...(yearly ? { yearly } : {}), ...(name ? { name } : {}), set }) as Change)
      }
      if (plan.kind === 'new' || plan.roots.includes('$redirectFrom')) {
        // A path of a collection's former address goes as the address the site's `redirects` give it (oldAddresses).
        const brick = schema.bricks[plan.brick]!
        const paths = brick.kind === 'collection' ? oldAddresses(studioRoute(plan.brick), input.config.redirects ?? [], entry.redirectFrom ?? []).sent : [...(entry.redirectFrom ?? [])].sort()
        if (plan.kind === 'change' || paths.length) item.redirectFrom = paths
      }
      if (plan.after !== undefined) item.after = plan.after
      if (plan.confirm) item.confirm = plan.confirm
      if (input.propose) item.propose = true
      if (plan.kind === 'change') item.rev = plan.noted!.rev
      else {
        const [date, time] = entry.publishAt?.split('T') ?? []
        if (date && time) item.state = { publishAt: Date.parse(zonedDateTime(date, time, schema.timeZone)) }
        else if (entry.draft) item.state = { draft: true }
      }
      return waiting ? undefined : item
    }

    // Rounds: an entry that names another entry of this push (a ref, a link, its place) waits until that one exists.
    let queue = [...sending]
    for (;;) {
      const next: Planned[] = []
      const ready: [Planned, PushItem][] = []
      for (const plan of queue) {
        const item = itemOf(plan)
        if (item) ready.push([plan, item])
        else next.push(plan)
      }
      let progress = false
      const lastTry: [Planned, string][] = []
      for (let i = 0; i < ready.length; i += BATCH) {
        const batch = ready.slice(i, i + BATCH)
        const outcomes = await platform.push(batch.map(([, item]) => item))
        outcomes.forEach((outcome, j) => {
          const plan = batch[j]![0]
          if (outcome.status === 'sent') {
            progress = true
            results.set(plan.key, { id: outcome.id, rev: outcome.rev })
            if (plan.kind === 'new') linkIds.set(plan.key, outcome.id)
            log(`${plan.kind === 'remove' ? 'removed' : plan.kind === 'new' ? 'created' : 'sent'} ${plan.key}${forwarded(plan)}`)
          } else if (outcome.status === 'proposed') {
            progress = true
            proposed += outcome.proposals
            // A new entry is a draft in the Studio now (noted, so the next push does not make it again); a change or a
            // removal changed nothing yet, so its note stays and the next diff still lists it.
            if (plan.kind === 'new') { results.set(plan.key, { id: outcome.id, rev: outcome.rev }); linkIds.set(plan.key, outcome.id); proposedNew.add(plan.key) } else held.add(plan.key)
            log(`proposed ${plan.key}${outcome.proposals > 1 ? ` (${outcome.proposals} proposals)` : ''}`)
          } else if (outcome.status === 'refused') {
            refused.push(SENTENCES[outcome.reason](plan.key, plan.brick)); held.add(plan.key)
          } else if (outcome.code === 'NOT_FOUND') {
            next.push(plan); lastTry.push([plan, outcome.message])
          } else {
            failed.push(`${plan.key}: ${outcome.message}`); held.add(plan.key)
          }
        })
      }
      if (!next.length) break
      if (!progress) {
        const reasons = new Map(lastTry.map(([p, m]) => [p.key, m]))
        for (const plan of next) { failed.push(`${plan.key}: ${reasons.get(plan.key) ?? 'it links to an entry of this push that could not be written.'}`); held.add(plan.key) }
        break
      }
      queue = next.sort((a, b) => a.index - b.index)
    }
  } finally {
    await noteAfter()
  }

  /**
   * The note after a push: sent entries as the files have them now, entries the files left unchanged with their files.
   * An entry the push planned to send and did not (the call failed, or its item failed or was refused) keeps its old
   * note, so the next diff lists its change again and a pull refuses its file.
   */
  async function noteAfter() {
    const planned = new Set(sending.map((plan) => plan.key))
    for (const brickKey of bricks) {
      const brick = schema.bricks[brickKey]!
      const noted = note.bricks[brickKey]
      if (!noted && ![...results.keys()].some((k) => k === brickKey || k.startsWith(`${brickKey}/`))) continue
      const collection = brick.kind === 'collection'
      const manual = (brick as { order?: unknown }).order === 'manual'
      const files = await filesOf(contentDir, brickKey, collection, schema.locales)
      const entries: Record<string, EntryNote> = { ...noted?.entries }
      const ordered = [...(read.entries[brickKey] ?? [])].sort((a, b) => (manual ? (a.order ?? 0) - (b.order ?? 0) : 0))
      for (const [i, entry] of ordered.entries()) {
        const name = collection ? entry.id.slice(brickKey.length + 1) : brickKey
        const key = collection ? `${brickKey}/${name}` : brickKey
        const sent = results.get(key)
        if (held.has(key) || (!sent && planned.has(key))) continue
        const before = noted?.entries[name]
        // An entry the push did not send keeps its rev; it is noted anew only while the Studio still has that rev.
        if (!sent && (!before || studioById.get(before.id)?.rev !== before.rev)) continue
        const own: EntryNote['files'] = {}
        for (const f of files.filter((x) => x.name === name)) own[f.locale ?? schema.locales[0]!] = { path: f.rel, sha256: sha256Of(await readFile(join(contentDir, f.rel), 'utf8')) }
        entries[name] = {
          id: sent?.id ?? before!.id, rev: sent?.rev ?? before!.rev, ...(manual ? { rank: i + 1 } : {}), files: own,
          roots: rootsOf(brick.fields as Fields, entry.data, { redirectFrom: entry.redirectFrom, changes: entry.changes, draft: entry.draft, publishAt: entry.publishAt }),
        }
      }
      for (const plan of sending) if (plan.brick === brickKey && plan.kind === 'remove' && results.has(plan.key)) delete entries[plan.name]
      // The images of the brick's values with the upload each one is now, and its focus point.
      const uploads: Record<string, UploadNote> = { ...noted?.uploads }
      const own = pathsOf(brickKey)
      for (const [path, id] of uploadOf) {
        if (!own.has(path)) continue
        const prior = uploads[path]?.upload === id ? uploads[path]!.focus : answer.files.find((f) => f.id === id)?.focus
        const focus = focusDone.has(path) ? focusDone.get(path) : prior
        uploads[path] = { upload: id, sha256: sha256Of(await loaded(path)), ...(focus ? { focus } : {}) }
      }
      note.bricks[brickKey] = { pulledAt: noted?.pulledAt ?? now.toISOString(), entries, uploads } satisfies BrickNote
    }
    await writeNote(root, note)
  }

  const sentCount = results.size - proposedNew.size
  for (const line of refused) log(`refused ${line}`)
  for (const line of failed) log(`failed ${line}`)
  return {
    bricks: keys, sent: sentCount, ...(input.propose ? { proposed } : {}), focus: focusDone.size, unchanged,
    ...(refused.length ? { refused } : {}), ...(failed.length ? { failed } : {}),
    ...(refused.length || failed.length ? { ok: false } : {}),
  }
}
