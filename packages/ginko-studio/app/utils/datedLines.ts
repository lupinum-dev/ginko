// What the Studio says about an entry's changes with days beside their own notice text (slice 3), in one place for the
// task sheet, the editor's notices, the editor's fields and Today: two exceptions on the same days (the later start
// wins), a change without an end that waits for an exception's end, under a field an exception covers today what the
// website shows instead (the form always edits the normal value), and Today's line of a change that holds (slice 6).
import type { InjectionKey } from 'vue'
import type { Brick, Fields, Json, Locale } from '@lupinum/ginko'
import { taskShape } from '@lupinum/ginko/internal'
import { changesText, valuesText, type Data, type Task, type ValueWords } from './content'
import { shownLabel } from './labels'
import { dayMonth, shortDay, yearlyDay } from './when'

/** A change that waits or holds (stopped ones left out), as `datedChanges.list` gives it. */
export interface DatedRow { id: string; from: string; until?: string; holds?: boolean; fields: readonly string[]; values: Data }


/** An exception's days and labels as `datedChanges.list` gives them (the days of its time of today). */
export interface ExceptionNotice { from: string; until: string; holds?: boolean; yearly?: boolean; name?: string | null }

/**
 * Which words a waiting exception's days take: one day is named once ("am 24. Dez.", round N8), a yearly one says "jedes
 * Jahr". The editor's notice and a list row's badge (rowView, without the values) both ask this.
 */
export const waitingKey = (c: { from: string; until: string; yearly?: boolean }) =>
  c.yearly ? (c.from === c.until ? 'waitingYearlyOn' as const : 'waitingYearly' as const) : (c.from === c.until ? 'waitingOn' as const : 'waitingUntil' as const)

/**
 * The notice of an exception, in the task sheet and the editor: its days and `changes`, while it holds what the website
 * shows instead of `normal`. The name leads when there is one; a yearly one names its days without a year and, while
 * it holds, says that it comes back (slice 4).
 */
export function exceptionText(c: ExceptionNotice, changes: string | null, normal: string | undefined, words: ValueWords): string {
  const { t } = words
  const name = c.name ?? ''
  // `changes` null: the change sets the sheet's task's own values, which its title says; its name and days say the rest
  // (round Q-17, `dated.days`).
  const named = name ? 'Named' : ''
  const say = (key: 'waitingOn' | 'waitingUntil' | 'waitingYearly' | 'waitingYearlyOn' | 'holding' | 'holdingPlain', params: Record<string, string>) =>
    t(changes === null && key !== 'holdingPlain' ? `dated.days.${key}${named}` : `dated.${key}${named}`, params)
  if (!c.holds) {
    const day = (d: string) => (c.yearly ? yearlyDay(d, words.format) : shortDay(d, words.format))
    return say(waitingKey(c), { day: day(c.from), until: day(c.until), changes: changes ?? '', name })
  }
  const text = say(normal || changes === null ? 'holding' : 'holdingPlain', { until: shortDay(c.until, words.format), changes: changes ?? '', name, normal: normal ?? '' })
  // A text that ends with a period gets no second one (round N8).
  return c.yearly ? t('dated.comesBack', { text: text.replace(/\.$/, '') }) : text
}

/**
 * The line under the notice of `n`: an exception that starts inside an earlier one of a shared field names the days
 * both hold and that the website shows the later one; a change without an end inside an exception waits for its end.
 */
export function datedLine(rows: readonly DatedRow[], n: DatedRow, words: ValueWords): { test: 'dated-overlap' | 'dated-after-end'; text: string } | undefined {
  const around = rows.filter((o) => o.id !== n.id && o.until !== undefined && o.fields.some((k) => n.fields.includes(k)))
  if (n.until === undefined) return around.some((o) => o.from <= n.from && n.from <= o.until!) ? { test: 'dated-after-end', text: words.t('dated.afterEnd') } : undefined
  const earlier = around.find((o) => o.from < n.from && n.from <= o.until!)
  if (!earlier) return undefined
  const end = earlier.until! < n.until ? earlier.until! : n.until
  return { test: 'dated-overlap', text: words.t('dated.overlap', { from: dayMonth(n.from, words.format), until: dayMonth(end, words.format) }) }
}

/** Under field `key` when an exception covers it today: what the website shows instead, and until when. */
export function coveredHint(rows: readonly DatedRow[], key: string, fields: Fields, main: Locale, words: ValueWords): string {
  const n = rows.find((o) => o.holds && o.fields.includes(key))
  if (!n?.until) return ''
  const value = valuesText(fields, [key], n.values, main, words)
  return value ? words.t('dated.covered', { until: dayMonth(n.until, words.format), value }) : words.t('dated.coveredOther', { until: dayMonth(n.until, words.format) })
}

/** The id of the hint under field `path` (GinkoField's own id plus `-covered`), which the field is described by. */
export const coveredId = (path: string) => `f-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}-covered`

/** The editor's hint per field (`coveredHint` over the entry's changes), for EntryFields. */
export const COVERED: InjectionKey<(key: string) => string> = Symbol('ginko:covered')

/** A change that holds today, as Today reads it (entries.ofBricks `holding`): the days of its time of today. */
export interface HeldLine { from: string; until: string; yearly?: boolean; name?: string; values: Data }

/**
 * Today's line of a change that holds (slice 6, "Today, the card of a single"). A today-only one is named by the
 * today-only task whose fixed values it holds ("Heute geschlossen"), else by its values, with its name after it
 * ("Heute geschlossen · Krankheit"); a longer one by its name, else the labels of its fields (a whole week's values do
 * not fit a line), with its last day ("Betriebsurlaub · bis 14. Aug.", "Wochenplan · bis 31. März").
 */
export function todayLine(c: HeldLine, brick: Brick, today: string, main: Locale, words: ValueWords): string {
  if (c.from === today && c.until === today) {
    const task = (brick.tasks ?? []).find((t) => t.kind === 'edit' && taskShape(t).time === 'today' && t.set !== undefined && sameValues(t.set, c.values))
    const head = task ? shownLabel(task.label, main) : changesText(brick.fields, Object.keys(c.values), c.values, main, words)
    return c.name ? `${head} · ${c.name}` : head
  }
  const labels = Object.keys(c.values).flatMap((key) => (brick.fields[key] ? [shownLabel(brick.fields[key]!.label, main)] : [])).join(', ')
  return `${c.name ?? labels} · ${words.t('site.status.until', { date: dayMonth(c.until, words.format) })}`
}

/** The values a task fixes are exactly those of the change. */
export const sameValues = (a: Readonly<Record<string, Json | undefined>>, b: Data) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => JSON.stringify(v) === JSON.stringify(b[k]))

/**
 * The change a today-only press of `task` made and the person may lift: today only, exactly the task's `set` values,
 * and `lift` from the server (rule 4). Undefined when the values hold for another reason (the normal value, a longer
 * change, a change the person may not lift); then the pick list offers no "Aufheben".
 */
export function pressLift<C extends HeldLine & { id: string; lift?: { task?: string } }>(task: Task, holding: readonly C[] | undefined, today: string): C | undefined {
  if (task.kind !== 'edit' || taskShape(task).time !== 'today' || task.set === undefined) return undefined
  const set = task.set
  return holding?.find((c) => c.lift !== undefined && c.from === today && c.until === today && sameValues(set, c.values))
}

/**
 * Today's lift of a one-time change that holds: a today-only one is lifted ("Aufheben"), a longer one ends now ("Jetzt
 * beenden", with its question first). A yearly one has none on Today (round Q-15).
 */
export function liftOf(c: HeldLine, today: string): { label: 'site.quick.clearToday' | 'dated.endNow'; question?: 'dated.endQuestion'; said: 'taken' | 'ended' } {
  if (c.from === today && c.until === today) return { label: 'site.quick.clearToday', said: 'taken' }
  return { label: 'dated.endNow', question: 'dated.endQuestion', said: 'ended' }
}
