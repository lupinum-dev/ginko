// Shared shapes of the CLI: what the platform's release state looks like, what the CLI sends
// back, and the error type that ends a command with an English message and a coded failure.
import type { Change, Json, MigrationDescriptor, OldPerson, Schema } from '../core/index.ts'
import type { ModelProblem } from '../core/model-problems.ts'

/** GET /release/state (SPEC 5.1 step 2): the stored schema and the data of every entry, deleted ones too. */
export interface ReleaseState {
  site: string
  schema: Schema
  schemaRev: number
  contentRev: number
  /** The ledger of applied migration files, each as stored (one from before migration files reads as a single fill), with
   *  the time of the release that applied it (`at`, absent from an older platform). */
  migrations: (MigrationDescriptor & { schemaRev: number; at?: number })[]
  /**
   * `state` and `publishAt` are absent from an older platform: such an entry is checked in full. `name`: a collection
   * entry's name, absent for one without a name and from an older platform.
   */
  entries: { id: string; name?: string; brick: string; data: Record<string, Json>; deletedAt: number | null; state?: 'draft' | 'live'; publishAt?: number }[]
  /** Only for a stored model without a format number: the members and open invitations the upgrade release gives roles. */
  people?: OldPerson[]
}

/** One write of a migration result: the target values of one entry (SPEC 5.2 step 6). */
export interface Write {
  entry: string
  fields: Record<string, Json>
}

/** The candidate the CLI checks locally before it sends the release (SPEC 5.1 steps 3 and 4). */
export interface Candidate {
  schema: Schema
  writes: Write[]
  /** Existing entries whose data changes; validated in release mode. */
  changed: { id: string; brick: string; data: Record<string, Json> }[]
  /** New singles, created from their defaults. */
  created: { brick: string; data: Record<string, Json> }[]
  /** Messages in English with their code (`candidate.…`, `model.…` or an `issues.…` key). Empty when the candidate may be sent. */
  problems: { code: string; message: string }[]
  bytes: { site: number; largest: number }
}

/**
 * The `error.code` of a CLI failure that is not the platform's own answer. It decides the exit code (run.ts):
 * INVALID 1 (fix the config, schema or content), USAGE 2 (fix the call or the environment),
 * UNAVAILABLE 3 (platform unreachable or the outcome unknown: running the same commit again is safe), FORBIDDEN 4.
 */
export type CliCode = 'INVALID' | 'USAGE' | 'UNAVAILABLE' | 'FORBIDDEN'

/**
 * A command that stops here. The message is shown as it is. `fields` go into the JSON line beside `error`
 * (`ginko check`'s `problems`).
 */
export class CliError extends Error {
  readonly code: CliCode
  readonly fields: Record<string, unknown>

  constructor(message: string, code: CliCode = 'INVALID', fields: Record<string, unknown> = {}) {
    super(message)
    this.code = code
    this.fields = fields
  }
}

/** The problems of a config that `defineSite` refused while it was loaded (`ConfigProblems` of authoring/site.ts). */
export class ConfigLoadError extends CliError {
  readonly problems: ModelProblem[]

  constructor(message: string, problems: ModelProblem[]) {
    super(message)
    this.problems = problems
  }
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Checks the shape of the state JSON from the platform. The schema is trusted once its parts exist. A bad answer is
 * UNAVAILABLE, not INVALID: the site's code is not at fault, the platform (or what answers at GINKO_PLATFORM) is.
 */
export function parseReleaseState(value: unknown): ReleaseState {
  if (!isObject(value)) throw new CliError('The platform did not return a valid state.', 'UNAVAILABLE')
  const { site, schema, schemaRev, contentRev, migrations, entries } = value
  const valid = typeof site === 'string'
    && isObject(schema) && isObject(schema.bricks) && Array.isArray(schema.migrations)
    && typeof schemaRev === 'number' && typeof contentRev === 'number'
    && Array.isArray(migrations) && Array.isArray(entries)
    && entries.every((e) => isObject(e) && typeof e.id === 'string' && typeof e.brick === 'string' && isObject(e.data))
  if (!valid) throw new CliError('The platform returned an incomplete state.', 'UNAVAILABLE')
  return value as unknown as ReleaseState
}

/** One file of an export: its upload ID in the exported site, name, type of the exported bytes and size. */
export interface ExportFileInfo {
  id: string
  name: string
  mime: string
  size: number
  width?: number
  height?: number
  /** Library state (SPEC 12). Absent in older exports: the ID of the file's folder in `folders`, kept, focus point, hash. */
  folder?: string
  kept?: boolean
  focus?: { x: number; y: number }
  sha256?: string
  /** The bytes are the original file (`local:files-export`), not a processed copy: the import runs them through the upload pipeline. */
  original?: true
  /** The description written in the Files library, per language. Absent in older exports. */
  alt?: Record<string, string>
}

/** A folder of the asset library; `parent` is another folder's `id`. */
export interface ExportFolder {
  id: string
  name: string
  parent?: string
}

export interface ExportEntry {
  id: string
  brick: string
  kind: 'single' | 'item'
  order: number
  data: Record<string, Json>
  prints: Record<string, Record<string, string>>
  rev: number
  deletedAt?: number
  /** Absent: online. */
  state?: 'draft' | 'live'
  /** A collection entry's name (D96): the file name in a files export, the stored name in a platform export. */
  name?: string
  /** The name no longer follows the title: the entry was planned or online. */
  nameFixed?: true
  /** Its waiting dated changes (D128): `$changes` of a file, the waiting rows of a platform entry. */
  changes?: Change[]
  /** The slugs it had before, which the site forwards. Absent when there are none, and in older exports. */
  oldSlugs?: { locale: string; slug: string }[]
  /** Its unpublished changes, without the person who saved them. Absent when there are none, and in older exports. */
  unpublished?: ExportUnpublished
}

/** What waits to be published on an online entry: the platform's row, with the fields that changed online since (`conflicts`). */
export interface ExportUnpublished {
  /** Root field → its unpublished value; null: the field is removed. */
  fields: Record<string, Json>
  prints: Record<string, Record<string, string>>
  since: number
  at: number
  conflicts?: string[]
}

/** GET /export (SPEC 9, 12): the site with every entry (deleted ones too) and a signed URL per file. */
export interface ExportAnswer {
  format: 1
  site: string
  name: string
  schema: Schema
  schemaRev: number
  contentRev: number
  exportedAt: string
  entries: ExportEntry[]
  /** Absent in older exports. */
  folders?: ExportFolder[]
  files: (ExportFileInfo & { url: string })[]
  /** How many dated changes stopped on their day: they stay behind (D128). Absent when there are none. */
  stoppedChanges?: number
  /** How many requests wait for a yes: they stay behind. Absent when there are none. */
  openRequests?: number
}

/** The line that says how many stopped dated changes an export leaves behind, or nothing when there are none. */
export function stoppedLine(count: number | undefined): string | undefined {
  if (!count) return undefined
  return `Warning: ${count === 1 ? '1 stopped change stays' : `${count} stopped changes stay`} behind: an export carries only the dated changes that still wait.`
}

/** The line that says how many open requests an export leaves behind, or nothing when there are none. */
export function requestsLine(count: number | undefined): string | undefined {
  if (!count) return undefined
  return `Warning: ${count === 1 ? '1 open request stays' : `${count} open requests stay`} behind: an export does not carry the requests that wait for a yes.`
}

/** `<dir>/export.json`: the answer without the URLs; each file lies at `path` below the folder. */
export interface SiteExport extends Omit<ExportAnswer, 'files'> {
  files: (ExportFileInfo & { path: string })[]
}

// The layout of an export folder. `ginko export` writes it, and the Studio's backup ZIP holds the same folder
// (through @lupinum/ginko/internal), so one import reads both.
export const EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'application/pdf': '.pdf',
}

/** The folder `ginko export` writes to when no folder is given: `ginko-export-<site>-<YYYY-MM-DD>` (UTC). */
export function defaultDir(site: string, now: Date): string {
  return `ginko-export-${site}-${now.toISOString().slice(0, 10)}`
}

/** Where a file lies in the export folder, relative to it. */
export function pathOf(file: { id: string; mime: string }): string {
  return `files/${file.id}${EXTENSIONS[file.mime] ?? ''}`
}

/**
 * Checks the shape of an export. `locator` is the key that says where a file is: `url` (platform) or `path` (folder).
 * A bad platform answer is UNAVAILABLE (as in parseReleaseState); a bad local export.json is INVALID.
 */
export function parseExport(value: unknown, locator: 'url', problem: string): ExportAnswer
export function parseExport(value: unknown, locator: 'path', problem: string): SiteExport
export function parseExport(value: unknown, locator: 'url' | 'path', problem: string): ExportAnswer | SiteExport {
  const optionalNumber = (v: unknown) => v === undefined || typeof v === 'number'
  const optionalString = (v: unknown) => v === undefined || typeof v === 'string'
  const valid = isObject(value) && value.format === 1
    && typeof value.site === 'string' && typeof value.name === 'string' && typeof value.exportedAt === 'string'
    && isObject(value.schema) && isObject(value.schema.bricks)
    && typeof value.schemaRev === 'number' && typeof value.contentRev === 'number'
    && Array.isArray(value.entries) && value.entries.every((e) => isObject(e)
      && typeof e.id === 'string' && typeof e.brick === 'string' && (e.kind === 'single' || e.kind === 'item')
      && typeof e.order === 'number' && isObject(e.data) && isObject(e.prints) && typeof e.rev === 'number' && optionalNumber(e.deletedAt)
      && optionalString(e.name) && (e.nameFixed === undefined || e.nameFixed === true)
      && (e.changes === undefined || (Array.isArray(e.changes) && e.changes.every((c) => isObject(c) && typeof c.from === 'string' && isObject(c.set))))
      && (e.unpublished === undefined || (isObject(e.unpublished) && isObject(e.unpublished.fields) && isObject(e.unpublished.prints)
        && typeof e.unpublished.since === 'number' && typeof e.unpublished.at === 'number'
        && (e.unpublished.conflicts === undefined || (Array.isArray(e.unpublished.conflicts) && e.unpublished.conflicts.every((f) => typeof f === 'string'))))))
    && Array.isArray(value.files) && value.files.every((f) => isObject(f)
      && typeof f.id === 'string' && typeof f.name === 'string' && typeof f.mime === 'string' && typeof f.size === 'number'
      && typeof f[locator] === 'string' && optionalNumber(f.width) && optionalNumber(f.height)
      && optionalString(f.folder) && optionalString(f.sha256) && optionalString(f.originalSha256) && (f.kept === undefined || typeof f.kept === 'boolean') && (f.original === undefined || f.original === true)
      && (f.alt === undefined || (isObject(f.alt) && Object.values(f.alt).every((text) => typeof text === 'string')))
      && (f.focus === undefined || (isObject(f.focus) && typeof f.focus.x === 'number' && typeof f.focus.y === 'number')))
    && (value.folders === undefined || (Array.isArray(value.folders) && value.folders.every((f) => isObject(f)
      && typeof f.id === 'string' && typeof f.name === 'string' && optionalString(f.parent))))
    && optionalNumber(value.stoppedChanges) && optionalNumber(value.openRequests)
  if (!valid) throw new CliError(problem, locator === 'url' ? 'UNAVAILABLE' : 'INVALID')
  return value as unknown as ExportAnswer | SiteExport
}
