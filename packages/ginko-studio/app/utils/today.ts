// Today's pure rules (UI.md 3): which tasks are buttons and which go into a card's "⋯" menu, the values of today
// (rule 3 and the row badges), what waits for the person and the count of their drafts. Generic: nothing here knows the
// restaurant.
import { doneToday, putsOnline, type RequestOp } from '@lupinum/ginko/internal'
import type { CollectionBrick, Json } from '@lupinum/ginko'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '#convex/api'
import type { Task } from './content'

/** One row of the person's unsaved input that this browser kept (useLocalDraftRows reads them). */
export interface LocalDraftRow {
  /** The draft's target: an entry id, `new:<brick>`, `task:<brick>.<task>` or `period:<brick>:<start>`. */
  key: string
  /** "„title“ · time", or "area: new entry · time". */
  text: string
  /** The same without the time: "„title“", or "area: new entry". */
  label: string
  name: string
  area: string
  time: string
  /** Where the input was typed: an entry or a new entry in Content… */
  to?: string
  /** …or a create task's sheet, or a period task's sheet. */
  task?: { brick: string; task: Task }
}

/** One of the person's own proposals as proposals.mine returns it. */
export type OwnRow = FunctionReturnType<typeof api.proposals.mine>['open'][number]
/** A plan that did not go online (entries.stoppedPlans): the planner's and the owners' (D104). */
export type StoppedRow = FunctionReturnType<typeof api.entries.stoppedPlans>[number]

/** A section's tasks: the visible buttons, in schema order, and the rare ones behind "⋯". */
export interface Split { buttons: Task[]; more: Task[] }

/**
 * Buttons and "⋯" of one card. A remove task goes on the rows when the timed list has them (`removeOnRows`, at most
 * 10 real rows), else into "⋯". A card without any button (staff with only a remove task) shows its "⋯" tasks as buttons.
 */
export function taskSplit(tasks: readonly Task[], removeOnRows: boolean): Split {
  const buttons = tasks.filter((t) => t.kind !== 'remove')
  const more = removeOnRows ? [] : tasks.filter((t) => t.kind === 'remove')
  return buttons.length ? { buttons, more } : { buttons: more, more: [] }
}

/**
 * The values of today: the entry's normal values with the changes that hold today laid over them, the later start
 * last (it wins, as on the website). Today's badges and rule 3 read these; the entry form edits the normal values.
 */
export function valuesToday(data: Record<string, Json>, holding: readonly { from: string; values: Record<string, Json> }[] | undefined): Record<string, Json> {
  const over = (holding ?? []).toSorted((a, b) => a.from.localeCompare(b.from)).map((h) => h.values)
  return Object.assign({}, data, ...over)
}

/**
 * Rule 3 of slice 6 on Today: a today-only task whose fixed values (`set`) all hold today already is not offered (the
 * server refuses it; the line of the change that gives the values stands in its place). Every other task is.
 */
export function pressable(task: Task, today: Record<string, Json>): boolean {
  return !doneToday(task, today)
}

/** One row of "Wartet auf dich" (rows 1 to 5 of slice 5; the drafts line is apart), in rank order. */
export type WaitingItem =
  | { kind: 'stopped'; row: StoppedRow }
  | { kind: 'review'; count: number }
  | { kind: 'rejected'; key: string; p: OwnRow; fix: Task | undefined }
  | { kind: 'unsaved'; row: LocalDraftRow }
  | { kind: 'due'; key: string }

/**
 * "Wartet auf dich", in the order of slice 5: plans that did not go online (newest first; they stay until someone acts
 * on them), the review count for managers, rejected own proposals (newest decision first), unsaved input (newest first,
 * as given), then the due areas (as given). The caller passes only proposals of sections on Today; a stopped plan
 * shows wherever its entry is.
 */
export function waitingOf(i: {
  manager: boolean
  review?: number
  rejected: readonly { key: string; p: OwnRow; fix?: Task }[]
  unsaved: readonly LocalDraftRow[]
  stopped?: readonly StoppedRow[]
  due: readonly string[]
}): WaitingItem[] {
  return [
    ...(i.stopped ?? []).toSorted((a, b) => b.at - a.at).map((row): WaitingItem => ({ kind: 'stopped', row })),
    ...(i.manager && i.review ? [{ kind: 'review', count: i.review } as const] : []),
    ...i.rejected.toSorted((a, b) => (b.p.decidedAt ?? 0) - (a.p.decidedAt ?? 0)).map((r): WaitingItem => ({ kind: 'rejected', key: r.key, p: r.p, fix: r.fix })),
    ...i.unsaved.map((row): WaitingItem => ({ kind: 'unsaved', row })),
    ...i.due.map((key): WaitingItem => ({ kind: 'due', key })),
  ]
}

/** An entry as Today's drafts read it (entries.ofBricks, slim). */
type DraftEntry = { _id: string; state?: string; deleted?: boolean; own?: boolean; since?: number; pending?: { own?: boolean; since: number }; requests?: readonly { mine?: true; op: RequestOp }[] }

/**
 * The drafts and unpublished changes Today offers one person, newest first: staff see the drafts they made and the
 * changes they saved last, owners and admins all of them (an owner publishes what others prepared). Removed entries,
 * entries the person already asked to publish (`asked`: the request line says so) and, for an owner or admin, entries
 * whose publish waits for their yes (the review row says so, slice 5 F1; a request to remove or unpublish puts nothing
 * online, so it hides nothing: review R1) are left out. TodayDrafts lists them; the
 * drafts line of "Wartet auf dich" (row 6) counts them.
 */
export function todayDrafts<E extends DraftEntry>(entries: readonly E[], asked: ReadonlySet<string>, manager: boolean): E[] {
  const since = (e: E) => e.since ?? e.pending?.since ?? 0
  const toDecide = (e: E) => manager && !!e.requests?.some((r) => !r.mine && putsOnline(r.op))
  return entries
    .filter((e) => !e.deleted && !asked.has(e._id) && !toDecide(e) && (e.state === 'draft' ? manager || !!e.own : !!e.pending && (manager || !!e.pending.own)))
    .toSorted((a, b) => since(b) - since(a))
}

/**
 * The yes/no fields a row marks with a badge ("Ausgebucht", "Aus"): set in `data` (pass the values of today,
 * `valuesToday`) and changed by an edit task the person holds, through its fields or its fixed values (`set`).
 */
export function rowFlags(brick: CollectionBrick, tasks: readonly Task[], data: Record<string, Json>): string[] {
  const edited = new Set(tasks.flatMap((t) => (t.kind === 'edit' ? [...t.fields, ...Object.keys(t.set ?? {})] : [])))
  return Object.entries(brick.fields).filter(([key, field]) => field.type === 'boolean' && edited.has(key) && data[key] === true).map(([key]) => key)
}
