// Helpers for showing and editing stored values in the UI. The storage format is the server's
// (SPEC 2.2); these only translate it for people and back.
import { type Brick, type CollectionBrick, type Currency, type Field, type Fields, type Json, type Locale, type Task } from '@lupinum/ginko'
import { DAY_KEYS, createAsks, entryTitle, fileRefsIn, isTranslatable, leavesOf, ordered, printOf, slugBases, slugify, stableJson, statusOf, untranslatedMode, urlsFor, type DayKey, type Schema } from '@lupinum/ginko/internal'
import { textIn } from '@lupinum/ginko-editor'
import type { api } from '#convex/api'
import type { FunctionReturnType } from 'convex/server'
import { shownLabel } from './labels'
import type { Words } from './when'
import { periodTitle } from './periods'

/** The Studio's words (`useI18n()`: t, format) and the site's currency (`useStudioSite().currency()`), for values shown as text. */
export type ValueWords = Words & { currency: Currency }

export type Data = Record<string, Json>
export type { Task }

/**
 * The addresses a new entry will get, per slug field and language, read from the text each is made of as the server
 * reads it (entries.ts `namedFor`, core `slugBases`): a language without its own text takes the main language's, and
 * the main language without text takes the brick key (`events`). The server adds "-2" when an address is taken; the
 * preview of an entry not saved yet does without.
 */
export function draftSlugs(brickKey: string, brick: Brick, locales: readonly Locale[], data: Data): Data {
  const out: Data = {}
  for (const [name, field] of Object.entries(brick.fields)) {
    if (field.type !== 'slug' || field.retired) continue
    const from = data[field.from]
    const texts = Object.fromEntries(locales.map((locale) => {
      const text = from && typeof from === 'object' && !Array.isArray(from) ? from[locale] : undefined
      return [locale, typeof text === 'string' ? text : '']
    }))
    const bases = slugBases(locales, texts, slugify(brickKey))
    out[name] = Object.fromEntries(locales.map((locale) => [locale, bases[locale] ?? bases[locales[0]!] ?? '']))
  }
  return out
}

/** A short name for an entry: the field `listing.title` names, in the main language, else the brick's label. */
export function titleOf(brick: Brick, data: Data, locale: Locale): string {
  return typedTitle(brick, data, locale) ?? shownLabel(brick.label, locale)
}

/** The name the entry's own input gives it (core `entryTitle`, labels for the person; a period by its days); undefined while nothing is typed. */
export const typedTitle = (brick: Brick, data: Data, locale: Locale): string | undefined => periodTitle(brick, data) ?? entryTitle(brick, data, locale, (label) => shownLabel(label, locale))

/** The publish panel's question about what was typed, new entry or edited: "Wann soll „Herbstfest“ online gehen?". */
export function publishQuestion(brick: Brick, data: Data, locale: Locale, t: Words['t']): string {
  const name = typedTitle(brick, data, locale)
  return name ? t('entry.publish.whenOnline', { title: name }) : t('entry.publish.whenOnlineUntitled')
}

/**
 * The brick's `publishedOn` field while the day typed into it is after `today` (the site's day): its label and that
 * day. The field never holds an entry back (D108), so an entry published now shows at once with a day to come; the
 * publish step says so and offers that day as the time to go online (D196). Undefined for any other brick or day.
 */
export function publishedOnAhead(brick: Brick, data: Data, today: string, main: Locale): { field: string; day: string } | undefined {
  const key = brick.kind === 'collection' ? brick.publishedOn : undefined
  const field = key !== undefined && Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
  const day = key === undefined ? undefined : data[key]
  if (!field || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day <= today) return undefined
  return { field: shownLabel(field.label, main), day }
}

/** The name of a list row: its first filled text or choice column ("Dienstag", a dish). `key` tells which column it is. */
export function rowTitle(columns: Fields, row: unknown, locale: Locale, words: ValueWords): { key: string; text: string } | undefined {
  if (!row || typeof row !== 'object') return undefined
  for (const [key, field] of ordered(columns)) {
    if (field.retired || (field.type !== 'text' && field.type !== 'longtext' && field.type !== 'choice')) continue
    const value = (row as Record<string, unknown>)[key]
    if (value === undefined || value === null || value === '') continue
    const text = displayValue(field, value, locale, words).trim()
    if (text) return { key, text }
  }
  return undefined
}

/**
 * The name of a row of a rows field: for the days of the week the weekday in the Studio's language ("Montag"), worded
 * as the Studio words weekdays elsewhere; for an own list of rows its label. The stored field keeps no weekday names.
 */
export function rowLabel(field: Extract<Field, { type: 'rows' }>, key: string, locale: Locale, words: Words): string {
  if (typeof field.rows !== 'string') {
    const row = field.rows.find((r) => r.key === key)
    return row ? shownLabel(row.label, locale) : key
  }
  const day = DAY_KEYS.indexOf(key as DayKey)
  // 1 January 2024 was a Monday: day n of that week names the weekday.
  return day === -1 ? key : words.format.date(`2024-01-0${day + 1}`, { weekday: 'long', timeZone: 'UTC' })
}

/** The choice field that groups a pick list (`listing.group`, such as Kategorie), when the brick names one. */
export function groupField(brick: Brick): { key: string; field: Extract<Field, { type: 'choice' }> } | undefined {
  const key = brick.kind === 'collection' ? brick.listing.group : undefined
  const field = key !== undefined && Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
  return key !== undefined && field?.type === 'choice' && !field.retired ? { key, field } : undefined
}

/** Root fields whose value differs between two data objects. */
export function changedRoots(before: Data, after: Data): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].filter((k) => stableJson(before[k] ?? null) !== stableJson(after[k] ?? null))
}

/**
 * The fields a task shows: `edit` its fields; `create` every live field it asks for (`createAsks`: its `fields`, else all but the slug).
 */
export function taskFields(brick: Brick, task: Task): Fields {
  // A period task writes its `fields`, by default every field but the start, which its period gives (`repeats`, rule 3).
  const start = brick.kind === 'collection' ? brick.repeats?.start : undefined
  const keys = task.kind === 'edit' ? task.fields : task.kind === 'period' && task.fields ? task.fields : ordered(brick.fields).map(([k]) => k).filter((k) => task.kind !== 'period' || k !== start)
  const out: Fields = {}
  for (const key of keys) {
    const field = brick.fields[key]
    if (!field || field.retired) continue
    if (task.kind === 'create' && !createAsks(brick, key, task)) continue
    out[key] = field
  }
  return out
}

/**
 * The fields a task's dated changes are about: those it shows and those it sets (`set`). Its notices, the hints under
 * fields and the lines about overlaps read these, so a task with only fixed values still sees its own changes (round N3).
 */
export function taskTouches(brick: Brick, task: Task): Fields {
  const out = taskFields(brick, task)
  for (const key of Object.keys((task.kind === 'edit' ? task.set : undefined) ?? {})) {
    const field = brick.fields[key]
    if (field && !field.retired) out[key] = field
  }
  return out
}

/** A field with text to translate: translatable itself, an image (alt text), or a list or rows field with such columns (Astra phase 8). */
export function hasTranslation(f: Field): boolean {
  if (f.type === 'list' || f.type === 'rows') return Object.values(f.of).some(hasTranslation)
  return (isTranslatable(f) && f.type !== 'slug') || f.type === 'image'
}

/**
 * The value at a leaf path: `name`, `image.alt`, inside a list `images.<rowId>.image.alt`, or inside a rows field
 * `days.<rowKey>.dish` (the paths of the server's leavesOf and of the prints).
 */
export function leafValue(data: Record<string, unknown> | undefined, path: string): unknown {
  const [root, ...rest] = path.split('.')
  let value: unknown = data?.[root!]
  // A path of two parts is an image's description (`image.alt`); any other two-part path names no text.
  if (rest.length === 1) return rest[0] === 'alt' ? (value as { alt?: unknown } | undefined)?.alt : undefined
  if (rest.length) {
    const [row, column, ...tail] = rest
    // A list keeps its rows in order, each with an `_id`; a rows field (f.rows) keeps them by row key.
    const found = Array.isArray(value)
      ? value.find((r) => (r as { _id?: string })._id === row)
      : typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[row!] : undefined
    value = (found as Record<string, unknown> | undefined)?.[column!]
    if (tail[0] === 'alt') value = (value as { alt?: unknown } | undefined)?.alt
  }
  return value
}

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === 'object' && value !== null && !Array.isArray(value)
const same = (a: unknown, b: unknown) => stableJson(a ?? null) === stableJson(b ?? null)

/** `theirs` with the languages that differ between `base` and `mine` taken from `mine` (absent there: removed). */
function textsOver(base: Record<string, Json>, mine: Record<string, Json>, theirs: Json | undefined): Record<string, Json> {
  const out = { ...(isRecord(theirs) ? theirs : {}) }
  for (const l of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (same(base[l], mine[l])) continue
    if (mine[l] === undefined) delete out[l]
    else out[l] = mine[l]
  }
  return out
}

/**
 * The person's own changes to one root field (`base` → `mine`) over someone else's newer value (`theirs`), for "Meine
 * behalten" and for a restored local copy. A form that saves every language sends whole texts, so a text keeps the
 * languages the person did not change, also in a list row both still have and in a photo description. Everything else
 * (a number, the photo itself, which rows a list has and their order) comes from `mine`, as it always did.
 */
export function ownChangesOver(field: Field, base: Json | undefined, mine: Json | undefined, theirs: Json | undefined): Json | undefined {
  if (isTranslatable(field)) {
    if (!isRecord(base) || !isRecord(mine)) return mine
    const texts = textsOver(base, mine, theirs)
    return Object.keys(texts).length ? texts : undefined
  }
  if (field.type === 'image' && isRecord(mine) && isRecord(base) && isRecord(mine.alt) && isRecord(base.alt)) {
    return { ...mine, alt: textsOver(base.alt, mine.alt, isRecord(theirs) ? theirs.alt : undefined) }
  }
  if (field.type === 'list' && Array.isArray(mine) && Array.isArray(base) && Array.isArray(theirs)) {
    const byId = (rows: Json[]) => new Map(rows.filter(isRecord).map((row) => [row._id, row]))
    const [was, now] = [byId(base), byId(theirs)]
    return mine.map((row) => {
      const b = isRecord(row) ? was.get(row._id) : undefined
      const t = isRecord(row) ? now.get(row._id) : undefined
      if (!isRecord(row) || !b || !t) return row
      const out: Record<string, Json> = { ...row }
      for (const [key, inner] of Object.entries(field.of)) {
        const value = ownChangesOver(inner, b[key], row[key], t[key])
        if (value === undefined) delete out[key]
        else out[key] = value
      }
      return out
    })
  }
  // A rows field has the same rows on both sides: a row I left as it was takes theirs; a row I changed merges like a
  // list row both still have.
  if (field.type === 'rows' && isRecord(mine) && isRecord(base) && isRecord(theirs)) {
    const out: Record<string, Json> = {}
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const [row, b, t] = [mine[key], base[key], theirs[key]]
      if (t !== undefined && stableJson(row ?? null) === stableJson(b ?? null)) { out[key] = t; continue }
      if (row === undefined) continue
      if (!isRecord(row) || !isRecord(b) || !isRecord(t)) { out[key] = row; continue }
      const merged: Record<string, Json> = { ...row }
      for (const [col, inner] of Object.entries(field.of)) {
        const value = ownChangesOver(inner, b[col], row[col], t[col])
        if (value === undefined) delete merged[col]
        else merged[col] = value
      }
      out[key] = merged
    }
    return out
  }
  return mine
}

/**
 * The languages of the texts that `after` sets differently from `before` (root fields of `fields`, a text in a list row,
 * a photo description). A text of a removed row does not count: it goes in every language with its row.
 */
export function changedTextLanguages(fields: Fields, before: Data, after: Data): Set<string> {
  const out = new Set<string>()
  for (const [key, value] of Object.entries(after)) {
    const field = fields[key]
    if (!field) continue
    const was = leavesOf(field, before[key], key)
    for (const [leaf, now] of leavesOf(field, value, key)) {
      const old = was.get(leaf) ?? {}
      for (const l of new Set([...Object.keys(old), ...Object.keys(now)])) if (!same(old[l], now[l])) out.add(l)
    }
  }
  return out
}

/** "brick.task" (SPEC 2.7 TaskRef). */
export const taskRef = (brick: string, task: Task) => `${brick}.${task.id}`

/**
 * Whether this person's publish or unpublish of an entry of `brick` waits for a yes: any create or edit task of the
 * brick they hold is under their role's withYes. The server's rule (lib/policy.ts `needsProposal`); owners hold none.
 */
export function publishWaits(brick: string, held: readonly Task[], withYes: Iterable<string>): boolean {
  const waiting = new Set(withYes)
  return held.some((task) => (task.kind === 'create' || task.kind === 'edit') && waiting.has(taskRef(brick, task)))
}

export function mainLocaleOf(schema: Schema): Locale {
  return schema.locales[0]!
}

/** An amount in minor units in the Studio's language, with no-break spaces as `formatMoney` writes them. */
function moneyText(amount: number, currency: Currency, format: Words['format']): string {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  return format.currency(amount / 10 ** digits, currency).replace(/\s/g, '\u00a0')
}

/** A value as a short text for people (conflict notes, summaries). Money shows in the field's currency, else the site's. */
export function displayValue(field: Field, value: unknown, locale: Locale, words: ValueWords): string {
  const { t, format } = words
  if (value === undefined || value === null || value === '') return t('ops.value.empty')
  switch (field.type) {
    case 'text': case 'longtext': case 'slug': return textIn(value, locale) || t('ops.value.empty')
    // Money, number and day follow the Studio's language (`format`); only a text keeps the site's `locale`.
    case 'money': return moneyText((value as { amount: number }).amount, field.currency ?? words.currency, format)
    case 'boolean': return value ? t('ops.value.yes') : t('ops.value.no')
    case 'date': return formatDay(String(value), format)
    case 'time': return String(value)
    case 'daterange': {
      // A draft may lack a side: it shows as "…".
      const r = value as { from?: string; to?: string }
      const day = (d: string | undefined) => (d ? formatDay(d, format) : '…')
      return r.from === r.to ? day(r.from) : `${day(r.from)} – ${day(r.to)}`
    }
    case 'choice': { const o = field.options.find((x) => x.value === value); return o ? shownLabel(o.label, locale) : String(value) }
    case 'choices': { const v = value as string[]; return v.length ? field.options.filter((o) => v.includes(o.value)).map((o) => shownLabel(o.label, locale)).join(', ') : t('ops.value.none') }
    case 'list': return t('ops.value.items', { count: (value as unknown[]).length })
    case 'rows': return t('ops.value.items', { count: Object.keys(value as object).length })
    case 'number': return `${format.number(Number(value), { useGrouping: false, maximumFractionDigits: 20 })}${field.unit ? ` ${field.unit}` : ''}`
    default: return t('ops.value.changed')
  }
}

/** The fields whose value a notice names in a few characters; any other field is named by its label alone. */
const SHORT_VALUES: ReadonlySet<Field['type']> = new Set(['money', 'number', 'date', 'time', 'choice', 'boolean'])

/**
 * What a planned change sets, for its notice (E2): "Preis 22,90 €, Beschreibung". A field with a short value (money,
 * number, date, time, choice) shows its label and the value as a list shows it, a switch "Auf der Karte: nein"; any
 * other field its label.
 */
export function changesText(fields: Fields, keys: readonly string[], values: Data, main: Locale, words: ValueWords): string {
  return keys.map((key) => {
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined
    if (!field) return key
    const name = shownLabel(field.label, main)
    if (field.type === 'boolean') return words.t('ops.value.flag', { label: name, on: values[key] === true ? 'yes' : 'no' })
    return SHORT_VALUES.has(field.type) ? `${name} ${displayValue(field, values[key], main, words)}` : name
  }).join(', ')
}

/**
 * The values alone, as a list shows them ("12,90 €"), for the normal value an exception covers (slice 3); undefined when
 * one of the fields has no short value, which only its label could name.
 */
export function valuesText(fields: Fields, keys: readonly string[], values: Data, main: Locale, words: ValueWords): string | undefined {
  const shown = keys.map((key) => {
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined
    return field && SHORT_VALUES.has(field.type) ? displayValue(field, values[key], main, words) : undefined
  })
  return shown.every((s) => s !== undefined) ? shown.join(', ') : undefined
}

/** 2026-10-08 → 8.10.2026 in German, 10/8/2026 in English: a calendar date, so no time zone shifts it. */
export function formatDay(date: string, format: Words['format']): string {
  const [y, m, d] = date.split('-')
  return y && m && d ? format.date(date, { day: 'numeric', month: 'numeric', year: 'numeric' }) : date
}

/**
 * The line under an entry's name in a list: the value of the field `listing.detail` names, in the main language `main`
 * (a range shows "von – bis", money its amount). Undefined when the brick names none or the value is empty.
 */
export function listingDetail(brick: Brick, data: Data, main: Locale, words: ValueWords): string | undefined {
  const key = brick.kind === 'collection' ? brick.listing.detail : undefined
  const field = key !== undefined && Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
  if (key === undefined || !field || field.retired) return undefined
  const value = data[key]
  if (value === undefined || value === null || value === '') return undefined
  return displayValue(field, value, main, words)
}

/** "de" → "German" (en) or "Deutsch" (de): language names in the Studio's language (`language`, e.g. `en-GB`). */
export function languageName(locale: string, language: string): string {
  try {
    return new Intl.DisplayNames(language, { type: 'language' }).of(locale) ?? locale
  } catch {
    return locale
  }
}

/** The language name standing alone (a heading, a button): capitalized, also where the language writes it in lower case ("Inglés"). */
export function languageLabel(locale: string, language: string): string {
  const name = languageName(locale, language)
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1)
}

/**
 * Upload ids referenced anywhere in stored data: `{ file: id }` of image and file fields and, with `texts`, `$file.<id>`
 * in Markdown texts, in lists too.
 */
function fileIdsIn(value: unknown, out: Set<string>, texts: boolean): Set<string> {
  if (typeof value === 'string') { if (texts) for (const id of fileRefsIn(value)) out.add(id) }
  else if (Array.isArray(value)) for (const v of value) fileIdsIn(v, out, texts)
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'file' && typeof v === 'string') out.add(v)
      else fileIdsIn(v, out, texts)
    }
  }
  return out
}

/** How many files one `uploads.urls` query answers. */
const MAX_FILES = 200

/**
 * The files the preview asks for: it shows any page of the site, so in principle every file of every entry. One query
 * answers at most `MAX_FILES`, so the most likely shown come first: the open entry's own (`draft`), then the image and
 * file fields of the other entries (lists show them), then the pictures in their texts (only their own page shows them).
 */
export function previewFileIds(draft: unknown, entries: readonly unknown[]): string[] {
  const ids = fileIdsIn(draft, new Set(), true)
  fileIdsIn(entries, ids, false)
  fileIdsIn(entries, ids, true)
  return [...ids].slice(0, MAX_FILES)
}

/**
 * A foreign language's state of the stored entry, as `entries.get` sends it (server lib/translation.ts `LeafStatus`):
 * missing and outdated texts, the missing ones its page waits for, and what the website shows (`page`).
 */
export type StoredTranslation = NonNullable<FunctionReturnType<typeof api.entries.get>>['translation'][string]

/** What the website shows of an entry in a foreign language: nothing yet (`hidden`), a link to its main-language page (`mainPage`), or the entry (`shown`). */
export type TranslationPage = StoredTranslation['page']

/**
 * The page of an entry in one language (the address line of a translation): none while the entry has no page there
 * (its required texts are not translated yet); `online` only while the website shows it: the site has a release, the
 * entry is online by `statusOf` (D113; `today` in the site's zone): no draft, and its date has not passed.
 */
export function pageOf(
  schema: Schema, key: string, brick: CollectionBrick, entry: { _id: string; data: Data; prints?: Record<string, Record<string, string>>; state?: 'draft' | 'live' },
  locale: Locale, site: { released: boolean; today: string },
): { path: string; online: boolean } | undefined {
  const path = urlsFor(schema, key, brick, { id: entry._id, data: entry.data, prints: entry.prints })[locale]
  if (!path) return undefined
  return { path, online: site.released && statusOf(brick, { data: entry.data, state: entry.state ?? 'live' }, site.today, schema.week).now === 'online' }
}

/** The language names the translation notes use: the foreign one (`lang`) and the main one, in the Studio's language. */
export interface LanguageNames { lang: string; main: string }

/**
 * The note under a field whose translation is missing, from the stored state (what the website shows now). Without
 * one (a draft) it only says so; on a page that is not online in the language, it names the texts the page waits for.
 * `hiddenTitle` is the entry's title when the website leaves the entry out of the language while this text is missing
 * (hidesUntranslated): an entry online in the language then disappears there, so the note says so instead of "shows main".
 */
export function missingNote(stored: StoredTranslation | undefined, leaf: string, t: Words['t'], names: LanguageNames, hiddenTitle?: string): string {
  if (!stored) return t('fields.translation.notTranslated')
  if (stored.page === 'shown' && hiddenTitle !== undefined) return t('fields.translation.notTranslatedHidden', { title: hiddenTitle, lang: names.lang })
  if (stored.page === 'shown') return t('fields.translation.notTranslatedShowsMain', { name: names.main })
  return stored.blocking.includes(leaf) ? t('fields.translation.notTranslatedBlocks', { lang: names.lang }) : t('fields.translation.notTranslated')
}

/** The lines under the language switch: whether the page is online in this language, and what shows where a text is missing or outdated. */
export function translationLines(stored: StoredTranslation | undefined, t: Words['t'], names: LanguageNames): string[] {
  if (!stored) return []
  if (stored.page === 'hidden') return [t('entry.translationState.hidden', { lang: names.lang })]
  if (stored.page === 'mainPage') return [t('entry.translationState.mainPage', { lang: names.lang, main: names.main })]
  return [
    ...(stored.missing.length ? [t('entry.translationState.missing', { lang: names.lang, main: names.main })] : []),
    ...(stored.outdated.length ? [t('entry.translationState.outdated', { lang: names.lang, main: names.main })] : []),
  ]
}

/** One language in the answer of a save, create or publish (server lib/translation.ts `translationNotes`). */
export type TranslationNote = Extract<FunctionReturnType<typeof api.entries.create>, { translation: unknown }>['translation'][number]

/**
 * The sentences the message after a save adds about the other languages: one per kind, the languages of a kind
 * named together ("Englisch und Französisch"). A language counts once, for its most important kind: a page that is
 * not online, then a link to the main-language page, then missing texts, then outdated ones. `language` is the
 * Studio's language, `main` the site's main locale.
 */
export function translationNote(notes: readonly TranslationNote[] | undefined, t: Words['t'], language: string, main: string): string {
  const kinds = { hidden: [] as string[], mainPage: [] as string[], missing: [] as string[], outdated: [] as string[] }
  for (const note of notes ?? []) {
    const kind = note.page !== 'shown' ? note.page : note.missing ? 'missing' : note.outdated ? 'outdated' : undefined
    if (kind) kinds[kind].push(languageName(note.locale, language))
  }
  const list = (names: string[]) => {
    try {
      return new Intl.ListFormat(language, { type: 'conjunction' }).format(names)
    } catch {
      return names.join(', ')
    }
  }
  const mainName = languageName(main, language)
  return (Object.entries(kinds) as [keyof typeof kinds, string[]][])
    .filter(([, names]) => names.length)
    .map(([kind, names]) => t(`ops.translation.${kind}`, { langs: list(names), main: mainName }))
    .join(' ')
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === ''

/**
 * Translation state of one leaf in a foreign language: `missing` when the main language has a text and this language
 * has none, `stale` when the stored translation was made for an older main-language text (its print no longer
 * matches), else `fine`. A leaf that is empty in the main language too has nothing to translate. `confirmed`: the
 * person said the translation fits as it is. A text typed here (`draft` differs from `storedForeign`) is saved as a
 * fresh translation, so only an untouched stored one can be stale.
 */
export function leafTranslation(input: { draft: Record<string, unknown> | undefined; locale: string; main: string; storedMain: unknown; storedForeign: unknown; print: string | undefined; confirmed: boolean }): 'missing' | 'stale' | 'fine' {
  if (isEmpty(input.draft?.[input.locale])) return isEmpty(input.draft?.[input.main]) ? 'fine' : 'missing'
  if (input.confirmed || input.draft?.[input.locale] !== input.storedForeign) return 'fine'
  return input.storedMain !== undefined && input.print !== printOf(input.storedMain) ? 'stale' : 'fine'
}

/**
 * Whether the website leaves the whole entry out of a language while this leaf has no text there (`name`, `image.alt`,
 * or `days.<rowId>.dish` in a list, `days.mo.dish` in a rows field). It mirrors core resolve.ts `localized()`: a required text of a collection whose
 * untranslated entries are hidden (`untranslatedMode`, pages by default) makes the entry untranslated; slugs and image
 * descriptions never do, and parts of pages fall back to the main language instead.
 */
export function hidesUntranslated(brick: Brick, leaf: string): boolean {
  if (brick.kind !== 'collection' || untranslatedMode(brick) !== 'hide' || leaf.endsWith('.alt')) return false
  const [root, , column] = leaf.split('.')
  const top = brick.fields[root!]
  const field = column === undefined ? top : top?.type === 'list' || top?.type === 'rows' ? top.of[column] : undefined
  return !!field && isTranslatable(field) && !field.optional && field.type !== 'slug'
}
