// The words of the history lines a save, a dated save and a publish of unpublished changes write. A leaf: it imports no
// other file of lib/entries, so save, datedSave, pending, publishing and period all use it without a cycle.
import { isTranslatable, type Schema } from '@lupinum/ginko/internal'
import type { Doc } from '../../_generated/dataModel'
import type { Data } from '../content'
import { msg, type HistoryMsg } from '../history'
import { dayStart, fieldNames, type DatedPlan } from '../dated'
import { entryLabel as labelOf } from '../list'
import { localeDiffs } from '../diff'

/**
 * The languages a save changed when it changed only translations: the upper-case codes (as the diff tags them), or
 * undefined when it changed the main language or a field that has no languages.
 */
function onlyTranslations(schema: Schema, brick: Schema['bricks'][string], roots: string[], before: Data, after: Data): string | undefined {
  const main = schema.locales[0]!
  const changed = new Set<string>()
  for (const root of roots) {
    if (!isTranslatable(brick.fields[root]!)) return undefined
    for (const { locale } of localeDiffs(before[root] ?? null, after[root] ?? null)) changed.add(locale)
  }
  if (!changed.size || changed.has(main)) return undefined
  return schema.locales.filter((l) => changed.has(l)).map((l) => l.toUpperCase()).join(', ')
}

/**
 * The history line of a save, built from what changed: "{brick}: {fields} changed" for a single,
 * "{fields} changed in “{title}”" for an entry, with the languages in brackets when only translations changed.
 * The field names are one label per locale, joined, so every reader gets their own language. The title is the
 * entry's before the save, like the Studio showed it.
 */
export function saveMsg(schema: Schema, brick: Schema['bricks'][string], entry: Doc<'entries'>, roots: string[], after: Data, onlyConfirm: boolean): HistoryMsg {
  if (onlyConfirm) return msg('history.translationConfirmed')
  const fields = fieldNames(schema, entry.brick, roots)
  const languages = onlyTranslations(schema, brick, roots, entry.data as Data, after)
  if (brick.kind === 'single') return languages ? msg('history.changedSingleIn', { label: brick.label, fields, languages }) : msg('history.changedSingle', { label: brick.label, fields })
  const title = labelOf(schema, entry.brick, entry.data as Data)
  return languages ? msg('history.changedEntryIn', { fields, title, languages }) : msg('history.changedEntry', { fields, title })
}

/**
 * The words of a dated save's history line and request: the fields it keeps in the change, not those it gave with their
 * online value; and the last day of an exception (`until`, as the first instant of that day).
 */
export function datedWords(schema: Schema, entry: Doc<'entries'>, plan: DatedPlan) {
  const kept = plan.roots.filter((r) => Object.hasOwn(plan.fields, r))
  return {
    title: labelOf(schema, entry.brick, entry.data as Data), fields: fieldNames(schema, entry.brick, kept.length ? kept : plan.roots), day: dayStart(plan.time.from, schema.timeZone),
    ...(plan.time.until !== undefined ? { until: dayStart(plan.time.until, schema.timeZone) } : {}),
  }
}
