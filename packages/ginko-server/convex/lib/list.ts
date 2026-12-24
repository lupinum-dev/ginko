// What the Studio's pages read of entries (sites.meta has no entries): a list row with what a list shows, and the
// entry an editor opens. Each page subscribes only to the rows it shows, so a save elsewhere sends it little or nothing.
import type { Brick, Locale } from '@lupinum/ginko'
import { entryTitle, labelOf, statusOf, type EntryStatus, type RequestOp, type Schema, type SiteWeek, type StatusInput } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import { bundleIdOf, type Data } from './content'
import { leafStatus, type LeafStatus } from './translation'
import { overlay, pendingInfo, type Pending } from './pending'
import { statusChanges, type Dated } from './dated'
import { stopCause } from './stopped'

/**
 * `statusOf` of a stored row (D113): what visitors see now and what waits, from its state, plan, stop, unpublished
 * changes and dated changes (D124), on the site's day `today`. The server's readers ask this; the Studio asks `statusOf`
 * with the same input.
 */
export function statusOfRow(
  brick: Brick, row: Doc<'entries'>, held: Pending | null | undefined, today: string, week: SiteWeek, dated?: readonly Dated[], requests?: readonly RowRequest[],
): EntryStatus {
  return statusOf(brick, {
    data: row.data as Data,
    state: row.state ?? 'live',
    ...(row.publishAt === undefined ? {} : { publishAt: row.publishAt }),
    ...(row.publishBy === undefined ? {} : { publishBy: row.publishBy }),
    ...(row.stopped === undefined ? {} : { stopped: row.stopped }),
    ...(held ? { unpublished: { by: held.by, since: held.since } } : {}),
    ...(dated?.length ? { changes: statusChanges(dated) } : {}),
    ...(requests?.length ? { requests } : {}),
  }, today, week)
}

/** Who reads a row: the person, and whether they decide requests (owners and admins). */
export interface Viewer { user: string; approver: boolean }

/** A waiting request as a row carries it, in the shape `statusOf` reads (`StatusInput.requests`). */
export type RowRequest = NonNullable<StatusInput['requests']>[number]

/**
 * A request of the store as a row and an editor carry it (R3, F4): every member learns that it waits and what it asks
 * for; its id, who asked, when and for which day only an approver and the asker (`mine`). `decide`: this viewer says yes
 * to it, as `isOwnProposal` rules (review R2): Today reads this one fact instead of guessing it from `mine`.
 */
export function rowRequest(p: Doc<'proposals'>, viewer: Viewer): RowRequest {
  const op: RequestOp = p.op === 'create' ? 'add' : p.op
  const mine = p.author === viewer.user
  const known = mine || viewer.approver
  const from = (p.args as { from?: unknown } | null)?.from
  return {
    ...(known ? { id: p._id, by: p.author, at: p.createdAt } : {}),
    op,
    ...(known && typeof from === 'string' ? { from } : {}),
    ...(mine ? { mine: true as const } : {}),
    ...(viewer.approver && !(mine && p.via !== 'agent') ? { decide: true as const } : {}),
  }
}

/** A stopped plan as the Studio's readers get it: when and why, without who planned it (Today names that to the people who may know). */
function stopOf(row: Doc<'entries'>) {
  if (!row.stopped) return {}
  const { by: _, ...stopped } = row.stopped
  return { stopped }
}

/**
 * The place of a row in a list (R8): a stop first, then plans (the soonest first), requests, drafts, and everything
 * else in the order the list already has. The server orders before it cuts the page, so the first page holds what waits.
 */
export function listGroup(status: EntryStatus): [group: number, at: number] {
  const planned = status.waiting.find((w) => w.kind === 'planned')
  if (status.waiting.some((w) => w.kind === 'stopped')) return [0, 0]
  if (planned) return [1, planned.at]
  if (status.waiting.some((w) => w.kind === 'request')) return [2, 0]
  if (status.now === 'draft') return [3, 0]
  return [4, 0]
}

/**
 * The fields a list row shows beside its title: the field `showUntil` reads (ended or not) and the field
 * `listing.detail` names (the line under the title). Only these values travel with a row.
 */
function shownKeys(brick: Brick): string[] {
  const keys = new Set<string>()
  if (brick.kind === 'collection' && brick.showUntil) keys.add(brick.showUntil.field)
  // The period's first day: the row's name in the Studio ("Woche vom …") and when it is over ("vorbei").
  if (brick.kind === 'collection' && brick.repeats) keys.add(brick.repeats.start)
  if (brick.kind === 'collection' && brick.listing.detail !== undefined) keys.add(brick.listing.detail)
  return [...keys]
}

/**
 * Missing and outdated texts per foreign language, by the bundle's rule (leafStatus). Drafts get none: they are not
 * on the website yet, so the translation status leaves them out too.
 */
function gapsOf(schema: Schema, brick: string, row: Doc<'entries'>) {
  if (row.state === 'draft') return []
  return schema.locales.slice(1).map((locale) => {
    const status = leafStatus(schema, brick, row, locale)
    return { locale, missing: status.missing.length, outdated: status.outdated.length }
  })
}

/**
 * An entry's title as the Studio shows it: its own text in the main language, a planned week with the field label in
 * the person's `language`; null while nothing is typed (the Studio shows the brick's label then).
 */
export function titleOf(schema: Schema, brick: Brick, data: Data, language: string | undefined): string | null {
  const main = schema.locales[0]!
  return entryTitle(brick, data, main, (label) => labelOf(label, language ?? main, main)) ?? null
}

/**
 * Label of an entry for history lines, proposals, search hits and file uses: its title as the Studio shows it (core
 * `entryTitle`, so a planned week is "Woche ab 19.10.2026"), else the brick's label, in the main language.
 */
export function entryLabel(schema: Schema, brickKey: string, data: Data): string {
  const brick = Object.hasOwn(schema.bricks, brickKey) ? schema.bricks[brickKey] : undefined
  if (!brick) return brickKey
  const main = schema.locales[0]!
  return titleOf(schema, brick, data, undefined) ?? labelOf(brick.label, main, main)
}

/**
 * One row of a collection list (about 150 B): its title, its state, the values the row shows (`dates`: the expiry and the
 * detail), its translation gaps, and what `statusOf` reads of what waits: a stop, unpublished changes, dated changes and
 * requests (`rowRequest`).
 */
export function listRow(schema: Schema, brick: string, row: Doc<'entries'>, language?: string, waits: { held?: Pending; dated?: readonly Dated[]; requests?: readonly RowRequest[] } = {}) {
  const { held, dated, requests } = waits
  const def = schema.bricks[brick]!
  const data = row.data as Data
  const dates: Data = {}
  for (const key of shownKeys(def)) if (data[key] !== undefined) dates[key] = data[key]!
  return {
    _id: row._id,
    order: row.order,
    ...(row.state === undefined ? {} : { state: row.state }),
    ...(row.publishAt === undefined ? {} : { publishAt: row.publishAt }),
    // Saved changes wait to be published since then (lib/pending.ts); the title stays the website's. With `state`,
    // `publishAt` and `dates` it is the input of the Studio's `statusOf` (D113).
    ...(held ? { pending: { since: held.since } } : {}),
    // Its dated changes, waiting or stopped, as `statusOf` reads them (D124).
    ...(dated?.length ? { changes: statusChanges(dated) } : {}),
    ...stopOf(row),
    ...(requests?.length ? { requests } : {}),
    title: titleOf(schema, def, data, language),
    dates,
    gaps: gapsOf(schema, brick, row),
  }
}

/**
 * An entry as an editor needs it: the stored row without its derived trees and counters, and `deleted` instead of the
 * time it went to the trash (an open form keeps the person's input when someone removes the entry). With unpublished
 * changes, `data` and `prints` are the version they make (the editor and the preview show it) and `pending` says so;
 * `user` marks the person's own (`pending.own`).
 */
export function editorEntry(row: Doc<'entries'>, held?: Pending | null, user?: string, dated?: readonly Dated[], requests?: readonly RowRequest[]) {
  const { data, prints } = overlay(row, held)
  return {
    _id: row._id,
    // The id a bundle names it by (D162): the Studio's preview builds with it, and the website view marks it.
    bundleId: bundleIdOf(row),
    brick: row.brick,
    kind: row.kind,
    order: row.order,
    data,
    rev: row.rev,
    fieldRevs: row.fieldRevs,
    lifeRev: row.lifeRev,
    prints,
    ...(row.state === undefined ? {} : { state: row.state }),
    ...(row.publishAt === undefined ? {} : { publishAt: row.publishAt }),
    ...(held ? { pending: pendingInfo(held, user) } : {}),
    ...(dated?.length ? { changes: statusChanges(dated) } : {}),
    ...stopOf(row),
    // The requests that wait for this entry (F3), as `rowRequest` gives them to this reader.
    ...(requests?.length ? { requests } : {}),
    deleted: row.deletedAt !== undefined,
  }
}

/**
 * `editorEntry` of a collection entry with only what a row of Schnell ändern and its pick list read: the text fields
 * its title comes from, the dates that plan or time it, the choices and prices
 * the pick list groups and shows, and the yes/no fields a row marks ("Ausgebucht").
 * Long texts, lists and files stay out, so a timed collection near the site budget does not send megabytes on every
 * change; a sheet that edits the entry reads it whole (entries.get).
 */
export function slimEntry(brick: Brick, row: Doc<'entries'>, held?: Pending | null, user?: string, dated?: readonly Dated[]) {
  const dates = new Set([brick.kind === 'collection' ? brick.repeats?.start : undefined, brick.kind === 'collection' ? brick.showUntil?.field : undefined])
  const small = new Set(['text', 'longtext', 'choice', 'money', 'boolean'])
  const keep = (key: string) => dates.has(key) || small.has(brick.fields[key]?.type ?? '')
  const entry = editorEntry(row, held, user, dated)
  return { ...entry, data: Object.fromEntries(Object.entries(entry.data).filter(([key]) => keep(key))), prints: {} }
}

/**
 * `editorEntry` with each foreign language's translation state: the texts it misses or has outdated (the language
 * switch shows a dot), the missing ones that keep the entry from having a page there, and what the website shows.
 */
export function editorEntryWithTranslation(schema: Schema, row: Doc<'entries'>, held?: Pending | null, user?: string, dated?: readonly Dated[], requests?: readonly RowRequest[]) {
  const translation: Record<Locale, LeafStatus> = {}
  if (row.state !== 'draft' && row.deletedAt === undefined && Object.hasOwn(schema.bricks, row.brick)) {
    for (const locale of schema.locales.slice(1)) translation[locale] = leafStatus(schema, row.brick, row, locale)
  }
  const entry = editorEntry(row, held, user, dated, requests)
  // The editor says why a plan stopped (R15): the cause as a catalog message, which the Studio words in its language.
  const stopped = entry.stopped && Object.hasOwn(schema.bricks, row.brick) ? { stopped: { ...entry.stopped, cause: stopCause(schema, row.brick, entry.stopped.reason) } } : {}
  return { ...entry, ...stopped, translation }
}
