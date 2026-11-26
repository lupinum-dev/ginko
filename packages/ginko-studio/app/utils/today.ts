// Today's pure rules (UI.md 3): which tasks are buttons and which go into a card's "⋯" menu, the values of today
// (rule 3 and the row badges), what waits for the person and how many things the verdict line counts. Generic: nothing
// here knows the restaurant.
import type { CollectionBrick, Json } from '@lupinum/ginko'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '#convex/api'
import type { Task } from './content'

/** One row of the person's unsaved input that this browser kept (useLocalDraftRows reads them). */
export interface LocalDraftRow {
  /** The draft's target: an entry id, `new:<brick>` or `task:<brick>.<task>`. */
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
  /** …or a create task's sheet. */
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
  if (task.kind !== 'edit' || task.when?.from !== '@today') return true
  const fixed = Object.entries(task.set ?? {})
  return !fixed.length || !fixed.every(([key, value]) => JSON.stringify(today[key] ?? null) === JSON.stringify(value))
}

/** One tile of "Wartet auf dich", in rank order. */
export type WaitingItem =
  | { kind: 'rejected'; key: string; p: OwnRow; fix: Task | undefined }
  | { kind: 'review'; count: number }
  | { kind: 'unsaved'; row: LocalDraftRow }
  | { kind: 'stopped'; row: StoppedRow }
  | { kind: 'notLive'; key: string; p: OwnRow }

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * "Wartet auf dich": rejected own proposals (newest decision first), the review count for managers, unsaved input
 * (newest first, as given), plans of entries that did not go online (newest first; they stay until someone acts on
 * them), then planned changes that did not go live in the last 7 days (newest first). The caller passes only proposals
 * of sections on Today; a stopped plan shows wherever its entry is.
 */
export function waitingOf(i: {
  manager: boolean
  review?: number
  rejected: readonly { key: string; p: OwnRow; fix?: Task }[]
  unsaved: readonly LocalDraftRow[]
  stopped?: readonly StoppedRow[]
  notLive: readonly { key: string; p: OwnRow }[]
  now: number
}): WaitingItem[] {
  const newest = <T extends { p: OwnRow }>(rows: readonly T[], at: (p: OwnRow) => number) => rows.toSorted((a, b) => at(b.p) - at(a.p))
  const decided = (p: OwnRow) => p.decidedAt ?? p.at ?? 0
  return [
    ...newest(i.rejected, (p) => p.decidedAt ?? 0).map((r): WaitingItem => ({ kind: 'rejected', key: r.key, p: r.p, fix: r.fix })),
    ...(i.manager && i.review ? [{ kind: 'review', count: i.review } as const] : []),
    ...i.unsaved.map((row): WaitingItem => ({ kind: 'unsaved', row })),
    ...(i.stopped ?? []).toSorted((a, b) => b.at - a.at).map((row): WaitingItem => ({ kind: 'stopped', row })),
    ...newest(i.notLive.filter((r) => decided(r.p) >= i.now - WEEK_MS), decided).map((r): WaitingItem => ({ kind: 'notLive', key: r.key, p: r.p })),
  ]
}

/** What the verdict counts: each tile that is work (a plan that did not go online or live is information) and each due area. */
export function verdictCount(items: readonly WaitingItem[], dueKeys: readonly string[]): number {
  return items.filter((x) => x.kind !== 'notLive' && x.kind !== 'stopped').length + dueKeys.length
}

/**
 * The yes/no fields a row marks with a badge ("Ausgebucht", "Aus"): set in `data` (pass the values of today,
 * `valuesToday`) and changed by an edit task the person holds, through its fields or its fixed values (`set`).
 */
export function rowFlags(brick: CollectionBrick, tasks: readonly Task[], data: Record<string, Json>): string[] {
  const edited = new Set(tasks.flatMap((t) => (t.kind === 'edit' ? [...t.fields, ...Object.keys(t.set ?? {})] : [])))
  return Object.entries(brick.fields).filter(([key, field]) => field.type === 'boolean' && edited.has(key) && data[key] === true).map(([key]) => key)
}
