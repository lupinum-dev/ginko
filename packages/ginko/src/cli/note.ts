// The note `ginko pull` keeps of what it wrote (spec 5.6), read by `ginko diff` and `ginko push`: per brick and entry the
// rev the Studio had, the files and their bytes, and one hash per root key of the entry as the files give it, so a
// push sends only the roots that changed in the files since the pull. `.ginko/pull.json` at the site root; pull also
// writes `.ginko/.gitignore` with `*`, so the note stays out of git without touching the site's own .gitignore.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Fields, Json } from '../core/types.ts'
import { stableJson } from '../core/index.ts'
import { CliError, isObject } from './model.ts'

export const NOTE_DIR = '.ginko'
export const NOTE_FILE = 'pull.json'

export interface Note {
  format: 1
  site: string
  bricks: Record<string, BrickNote>
}

export interface BrickNote {
  pulledAt: string
  /** By entry name (a single: its brick key). */
  entries: Record<string, EntryNote>
  /** By path under `public/` (`/media/menu/schnitzel.jpg`): the upload it is, its bytes and its focus point. */
  uploads: Record<string, UploadNote>
}

export interface EntryNote {
  /** The entry's id on the platform. */
  id: string
  rev: number
  /** Its place 1..n in a brick with manual order. */
  rank?: number
  /** Per locale the file under `content/` and the sha256 of its bytes as pull wrote them. */
  files: Record<string, { path: string; sha256: string }>
  /** Per root key (a field, `$redirectFrom`, `$changes`, `$draft`, `$publishAt`, `$outdated`): the hash of its value. */
  roots: Record<string, string>
  /** A push would be refused: unpublished changes, or an open proposal (as of the pull). */
  pending?: true
  proposal?: true
}

export interface UploadNote {
  upload: string
  sha256: string
  focus?: { x: number; y: number }
}

export const sha256Of = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** The value as files give it, without the row ids the reader numbers by position (they are no content). */
function withoutRowIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutRowIds)
  if (isObject(value)) return Object.fromEntries(Object.entries(value).filter(([k]) => k !== '_id').map(([k, v]) => [k, withoutRowIds(v)]))
  return value
}

/** What a read entry (or one about to be written) holds besides its fields. */
export interface EntryMeta { redirectFrom?: string[]; changes?: unknown[]; draft?: true; publishAt?: string; outdated?: string[] }

/**
 * One hash per root key: every field of the brick (a missing one hashes as null) and the `$` keys. Two reads of the
 * same files give the same hashes; a root whose hash differs from the note's was changed in the files.
 */
export function rootsOf(fields: Fields, data: Record<string, Json>, meta: EntryMeta): Record<string, string> {
  const hash = (value: unknown) => sha256Of(stableJson(withoutRowIds(value ?? null)))
  const roots: Record<string, string> = {}
  for (const key of Object.keys(fields)) roots[key] = hash(data[key])
  roots.$redirectFrom = hash([...(meta.redirectFrom ?? [])].sort())
  roots.$changes = hash(meta.changes ?? [])
  roots.$draft = hash(meta.draft ?? false)
  roots.$publishAt = hash(meta.publishAt ?? null)
  roots.$outdated = hash([...(meta.outdated ?? [])].sort())
  return roots
}

/** The note of the site at `root`, or undefined before the first pull. A note of another site is an error. */
export async function readNote(root: string, site: string): Promise<Note | undefined> {
  let text: string
  try {
    text = await readFile(join(root, NOTE_DIR, NOTE_FILE), 'utf8')
  } catch {
    return undefined
  }
  let note: unknown
  try {
    note = JSON.parse(text)
  } catch {
    throw new CliError(`${NOTE_DIR}/${NOTE_FILE} is no JSON. Delete it and pull again.`, 'USAGE')
  }
  if (!isObject(note) || note.format !== 1 || typeof note.site !== 'string' || !isObject(note.bricks)) throw new CliError(`${NOTE_DIR}/${NOTE_FILE} is not a note of ginko pull. Delete it and pull again.`, 'USAGE')
  if (note.site !== site) throw new CliError(`${NOTE_DIR}/${NOTE_FILE} is the note of the site “${note.site}”, not of “${site}”. Delete it and pull again.`, 'USAGE')
  return note as unknown as Note
}

export async function writeNote(root: string, note: Note): Promise<void> {
  await mkdir(join(root, NOTE_DIR), { recursive: true })
  await writeFile(join(root, NOTE_DIR, '.gitignore'), '*\n')
  await writeFile(join(root, NOTE_DIR, NOTE_FILE), `${JSON.stringify(note, null, 2)}\n`)
}
