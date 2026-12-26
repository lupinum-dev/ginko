import type { ComponentRegistry } from './components.ts'
import type { MarkdownProfile } from './markdown.ts'
import type { ValueInput } from './fields.ts'
import type { Msg } from './messages.ts'
import type { SiteWeek } from './time.ts'
import type { Repeats } from './periods.ts'
import type { StoredHolidays } from './holidays.ts'
// The schema as plain data. This is what `ginko.config.ts` describes, what
// `ginko release` sends, and what the platform stores. SPEC.md part 2.

/**
 * A locale code: a canonical BCP-47 tag such as `de`, `es`, `pt-BR` or `zh-Hant`, the key of every translated
 * value and the URL segment (not the `languages` tag used for `lang` and formats). Open; `isLocale` is the runtime check.
 */
export type Locale = string
/** An ISO-4217 code such as `EUR`, `CHF` or `JPY`; `isCurrency` is the runtime check. Money is stored in minor units (cents). */
export type Currency = string
/** A name shown to people: a string is the main language; a record has one text per language and must contain the main language or English (the fallback). */
export type Label = string | Record<Locale, string>
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** A translatable value: one entry per locale, always, even for one-language sites. */
export type Localized<T> = Partial<Record<Locale, T>>

export interface ChoiceOption {
  value: string
  label: Label
}

interface FieldBase {
  label: Label
  /** @internal Platform-managed: position in the config, set by serializeSchema (stored objects lose key order). Do not set it. */
  pos?: number
  /** A short help text under the field, per language like `label`. */
  hint?: Label
  optional?: boolean
  /** Storage format. Translatable fields use Localized. */
  default?: Json
  /** `false` turns translation off for a translatable type; `'manual'` never gets machine suggestions. */
  translate?: false | 'manual'
  /** @internal Only in a schema stored before migration files (a field listed in the old `retired`). Do not set it. */
  retired?: true
  /**
   * Show the field in the Studio only while a sibling field (same brick, list row or component) `is` a value,
   * or is `not` that value (a missing value counts as not equal). Display only: stored values and checks stay.
   */
  showWhen?: { field: string; is: Json } | { field: string; not: Json }
  /** Shows the field under this heading in the Studio, with the other fields of the same group. Display only. */
  group?: Label
}

/**
 * A short text. `format` checks its form: `url` a web address (http or https), `email`, `tel`, and `link` where a button or
 * a navigation line leads: a page of the site (`/path`, or the route link `$<brick>.<id>` the Studio stores for a picked
 * page, which the bundle turns into the page's path), an `#anchor`, a web address, or a `mailto:`/`tel:` link (`isSafeHref`).
 * `icon` names an icon of the Lucide set (`book-open`; the older `lucide:book-open` names the same one); the bundle carries
 * its drawing (`Bundle.icons`) and `<GinkoIcon>` draws it. A name with another prefix (`docs:github`) is an icon the site
 * draws itself: accepted as written, not checked, no drawing.
 */
export interface TextField extends FieldBase { type: 'text'; max?: number; format?: 'url' | 'email' | 'tel' | 'link' | 'icon' }
export interface LongTextField extends FieldBase { type: 'longtext'; max?: number }
/**
 * Markdown text (V1.md rule 1), stored as a string; the bundle carries the parsed tree. `profile`
 * limits the syntax (default `rich`), `max` the characters (default 50000). In a file brick it is the file's body.
 */
export interface MarkdownField extends FieldBase { type: 'markdown'; profile?: MarkdownProfile; max?: number }
export interface NumberField extends FieldBase { type: 'number'; min: number; max: number; step: number; unit?: string }
export interface MoneyField extends FieldBase { type: 'money'; min?: number; max?: number; currency?: Currency }
export interface BooleanField extends FieldBase { type: 'boolean' }
export interface DateField extends FieldBase { type: 'date' }
export interface TimeField extends FieldBase {
  type: 'time'
  /** Another time field of the brick that this one must be later than (an end after its start), checked when both are set. */
  after?: string
}
export interface DateRangeField extends FieldBase { type: 'daterange' }
export interface ChoiceField<V extends string = string> extends FieldBase { type: 'choice'; options: readonly { value: V; label: Label }[] }
export interface ChoicesField<V extends string = string> extends FieldBase { type: 'choices'
  options: readonly { value: V; label: Label }[]
  max?: number
  /**
   * A text field next to this one (a field of the same brick, or a column of the same list row) that this choice answers
   * for, such as the dish of its allergens. When that text changes in the main language and this choice does not, the
   * Studio asks whether it is still right and Save waits for the answer.
   */
  askAgainWhen?: string
}
export interface ListField<F extends Fields = Fields> extends FieldBase {
  type: 'list'; of: F; itemLabel: Label; max: number
  /** Fewest rows. */
  min?: number
  /** A required subfield (choice, text, date or time) whose value must differ in every row, such as session times. */
  unique?: string
}
/** One row of a rows field with its own rows: `key` names it in the stored value and in paths, `label` heads it in the Studio. */
export interface RowDef { key: string; label: Label }
/**
 * The rows of a rows field: `'weekdays'` the seven days (keys `mo` … `su`), `'workdays'` the site's workdays
 * (`week.workdays` days from `week.firstDay` on), or an own list of rows. A list and not an object: the platform sorts object keys.
 */
export type RowSet = 'weekdays' | 'workdays' | readonly RowDef[]
/**
 * A table with a fixed set of rows and the same columns in every row (`of`), such as the hours of each weekday. The
 * value is a map from row key to row (`{ mo: { closed, … }, … }`) with exactly the rows of the field.
 */
export interface RowsField<F extends Fields = Fields, R extends RowSet = RowSet> extends FieldBase { type: 'rows'; rows: R; of: F }
/** Points to entries of a collection brick `to`; stores the entry ID (a list of IDs with `multiple`). `max` only with `multiple`. */
export interface RefField extends FieldBase { type: 'ref'; to: string; multiple?: boolean; max?: number }
/** A frame's shape as `width:height`, such as `3:2`, `1:1` or `1.91:1`. */
export type AspectRatio = `${number}:${number}`
export interface ImageField extends FieldBase {
  type: 'image'
  /**
   * The frame the site shows the photo in: one ratio (`'3:4'`), or named frames when the site shows it in several
   * places (`{ card: '3:2', header: '21:9' }`). The Studio previews the photo in each frame with its focus point,
   * and `<GinkoImage>` crops to it (`frame="card"`). Display only: no stored value changes with it.
   */
  aspect?: AspectRatio | Readonly<Record<string, AspectRatio>>
}
export interface FileField extends FieldBase { type: 'file'; accept: readonly 'pdf'[]; maxBytes: number }
export interface SlugField extends FieldBase { type: 'slug'; from: string }

export type Field =
  | TextField | LongTextField | MarkdownField | NumberField | MoneyField | BooleanField
  | DateField | TimeField | DateRangeField | ChoiceField | ChoicesField | ListField | RowsField
  | ImageField | FileField | SlugField | RefField

export type FieldType = Field['type']
export type Fields = Record<string, Field>

/** Values the platform resolves in the site's time zone when a task opens: `@today`. */
export const PREFILL_TOKENS = ['@today'] as const
export type PrefillToken = typeof PREFILL_TOKENS[number]
export const isPrefillToken = (value: unknown): value is PrefillToken => PREFILL_TOKENS.includes(value as PrefillToken)

/**
 * A quick task of a brick. Who may do it, and whether it waits for a yes, the roles say (`studio.roles`). `F` is the fields of the brick: in `single()` and `collection()` a task names only
 * fields the brick has, and a prefill is written like that field's value (see `ValueInput`). The release check
 * reports a token on a field that is not a `date`. A `create` task may list `fields`: it then asks for and writes only
 * those (besides its prefill and the fields' defaults), like an `edit` task. Without `fields` it asks for every field
 * but the slug and the plan of a planned change. The release check wants every required field without a default
 * (and not a slug) in `fields` or in the prefill. `when` on an `edit` task says whether its form asks from which day the
 * values hold, and until which day (`TaskWhen`). `set` on an `edit` task gives fields fixed values that every save of
 * the task writes, such as `{ soldOut: true }` for "Gericht heute aus"; a field is either in `fields` or in `set`.
 */
export type Task<F extends Fields = Fields> =
  | { id: string; label: Label; kind: 'edit'; fields: readonly (keyof F & string)[]; pick?: boolean; prefill?: Prefill<F>; when?: TaskWhen; set?: TaskSet<F> }
  | { id: string; label: Label; kind: 'create'; fields?: readonly (keyof F & string)[]; prefill?: Prefill<F> }
  | { id: string; label: Label; kind: 'remove' }
  | PeriodTask<F>

/**
 * A task of a collection with `repeats` (slice 5) that works on the entry of one period: `'current'` the running one,
 * `'next'` the one after it. It names no entry: the server finds the entry of that period or makes it. `fields`: what it
 * asks, all but the start without it. Authored as `{ id, label, period }`; `collection()` stores it with `kind: 'period'`.
 */
export type PeriodTask<F extends Fields = Fields> = { id: string; label: Label; kind: 'period'; period: 'current' | 'next'; fields?: readonly (keyof F & string)[] }

/**
 * From when, and until when, the values of an edit task hold (D123, slice 3): `{ from: 'now' }` (the default when absent)
 * at once, for good; `{ from: 'ask' }` the form asks for a day, and a day ahead saves them as a dated change (`Change`);
 * `{ from: 'ask', until: 'ask' }` the form asks for both days and saves an exception that ends by itself;
 * `{ from: '@today', until: '@today' }` an exception for today only, with no day field. Every field of a task that asks
 * a day must be one a change may set. With both days asked, `yearly: 'ask'` offers "Jedes Jahr wiederholen" (the days
 * come back every year) and `name: 'ask'` a name for the change (slice 4). A today-only task may ask a name too
 * ("Heute geschlossen" with a reason, slice 6).
 */
export type TaskWhen = { from: 'now' | 'ask' } | { from: 'ask'; until: 'ask'; yearly?: 'ask'; name?: 'ask' } | { from: '@today'; until: '@today'; name?: 'ask' }

/** Fixed values of an edit task (`set`), written like the fields' values. */
type TaskSet<F extends Fields> = Fields extends F
  ? { readonly [name: string]: Json | undefined }
  : { readonly [P in keyof F]?: ValueInput<F[P]> }

/** Prefill values by field name. Without known fields (the stored schema) any JSON or token. */
type Prefill<F extends Fields> = Fields extends F
  ? { readonly [name: string]: Json | PrefillToken | undefined }
  : { readonly [P in keyof F]?: ValueInput<F[P]> }

/**
 * The end of an entry's life (stored form): it is shown until the date in `field` (a `date`, or the end `to` of a
 * `daterange`) has passed, plus `plusDays` more (a week that starts on that day: `plusDays: 6`). An empty field never
 * ends. `thenDelete: true` lets the platform delete entries that ended. The written form is `ShowUntil` of the site file.
 */
export interface ShowUntilRule<K extends string = string> { field: K; plusDays?: number; thenDelete?: boolean }

/**
 * The one-line status of a collection on the Studio's Today page, computed on the server from the live entries:
 * `next` the first entry whose date (a `date`, or a `daterange` that has not ended) is today or later; `count` how many
 * entries end within 7 days (needs `showUntil`); `missing` how many entries leave an optional field
 * without a default empty; `age` the newest entry by a date field and how long ago that is. A status also says when a
 * section is due: entries end within 7 days, entries miss the field, or the next entry is within 7 days and misses a
 * required text. Changing it changes no stored data.
 */
export type CollectionStatus<D extends string = string, K extends string = string> =
  | { next: D }
  | { count: true }
  | { missing: K }
  | { age: D }

/**
 * The status of a single brick on the Studio's Today page: the line of a status rule, by name (`{ rule: '<name>' }`).
 * The rule comes from a pattern and states the fields it reads; `checkSchema` refuses a name its caller does not know.
 */
export type SingleStatus = { rule: string }

/** The status line of a brick of either kind. */
export type BrickStatus = CollectionStatus | SingleStatus

/** Where a brick's content comes from: the platform (default) or Markdown files in the site's repo (CONTENT.md). */
export type BrickSource = 'files'

/** `timeline` of a brick: `public` names the fields whose waiting changes a page may read. */
export interface BrickTimeline<K extends string = string> { public: readonly K[] }

export interface SingleBrick<F extends Fields = Fields> {
  kind: 'single'
  source?: BrickSource
  label: Label
  /** @internal Platform-managed position in the config (see FieldBase.pos). Do not set it. */
  pos?: number
  /** What the brick is for, shown in the Studio; a text or a text per language like `label`. Fields have `hint` instead. */
  describe?: Label
  fields: F
  /** The markdown field that is the text of the brick's file (`content/<brick>.md`); other fields are its front matter. */
  body?: string
  /** The key of the page (`pages`) the Studio's preview opens for an entry; only for a brick without `route`. */
  preview?: string
  /** How the Studio shows field groups: headings one below the other, or tabs on wide screens (phones always show headings). */
  layout?: 'sections' | 'tabs'
  tasks?: readonly Task[]
  /**
   * The fields whose dated changes a page may read ahead (`upcoming` in the bundle): "from 1 November 19.50". Live fields
   * that a change may set. Every other waiting value stays on the server (D121).
   */
  timeline?: BrickTimeline
  /** The status line on the Studio's Today page (see `SingleStatus`). */
  status?: SingleStatus
  /** @internal Only in a schema stored before migration files (a brick listed in the old `retired`). Do not set it. */
  retired?: true
}

/** `R` is the type of `route`: a brick with a route has detail pages, so its items carry a `url` (see ItemOf). */
export interface CollectionBrick<F extends Fields = Fields, R extends Partial<Record<Locale, string>> | undefined = Partial<Record<Locale, string>> | undefined> {
  kind: 'collection'
  source?: BrickSource
  label: Label
  /** @internal Platform-managed position in the config (see FieldBase.pos). Do not set it. */
  pos?: number
  /** What the brick is for, shown in the Studio; a text or a text per language like `label`. Fields have `hint` instead. */
  describe?: Label
  fields: F
  /** The markdown field that is the text of the brick's file (`content/<brick>.md`); other fields are its front matter. */
  body?: string
  /** The key of the page (`pages`) the Studio's preview opens for an entry; only for a brick without `route`. */
  preview?: string
  /** How the Studio shows field groups: headings one below the other, or tabs on wide screens (phones always show headings). */
  layout?: 'sections' | 'tabs'
  tasks?: readonly Task[]
  /**
   * The fields whose dated changes a page may read ahead (`upcoming` in the bundle): "from 1 November 19.50". Live fields
   * that a change may set. Every other waiting value stays on the server (D121).
   */
  timeline?: BrickTimeline
  /** At most this many entries. Required, except on a brick with `repeats` (one entry per period, `keep`), which has none. */
  max?: number
  /** At most one entry per period, such as a lunch menu per week (slice 5, `Repeats`). Not with `max`, `showUntil` or `tree`. */
  repeats?: Repeats
  /** `manual`: the owner sorts the entries. Else by a field, ascending unless `dir: 'desc'`. */
  order: 'manual' | { field: string; dir?: 'asc' | 'desc' }
  /** How an entry appears in lists (see `CollectionListing`). */
  listing: CollectionListing
  /** The entries are pages of a navigation tree (see `CollectionTree`). */
  tree?: CollectionTree
  route?: R
  showUntil?: ShowUntilRule
  /**
   * What an entry does in a language where a translatable required field is missing (an outdated translation still
   * counts): `'hide'` leaves it out of that language (no page, not in lists, sitemap or hreflang); `'fallback'` shows
   * the main language there and, with a `route`, links to the main-language page. Required when the site has more than
   * one language.
   */
  untranslated?: 'fallback' | 'hide'
  /**
   * The date field that holds the day an entry was published (a live `date` field of the brick), such as the date a
   * post shows. It never hides an entry: a file entry waits for its `$publishAt`, and `ginko check` notes a date that
   * does not fit it.
   */
  publishedOn?: string
  /** The status line on the Studio's Today page (see `CollectionStatus`). Without one, the collection shows its drafts and scheduled entries. */
  status?: CollectionStatus
  /** @internal Only in a schema stored before migration files (a brick listed in the old `retired`). Do not set it. */
  retired?: true
}

export type Brick = SingleBrick | CollectionBrick

/** The field types `listing.title` may name: the name of an entry is a text, or the day it is for. */
export const LISTING_TITLE_TYPES = ['text', 'longtext', 'date'] as const
/** The field types `listing.detail` may name: a value that reads as one short line. */
export const LISTING_DETAIL_TYPES = ['text', 'longtext', 'number', 'money', 'date', 'daterange', 'time', 'choice', 'choices', 'boolean'] as const

/**
 * How an entry of a collection appears in the Studio's lists, pick lists and search, and in the site's lists of
 * entries (navigation, llms.txt, search): `title` is the field that names it, `detail` the value shown beside or under
 * the name, `group` a choice field whose options group a pick list, `image` a picture shown with it. Field names only;
 * the stored data does not change with it.
 */
export type CollectionListing<T extends string = string, D extends string = string, G extends string = string, I extends string = string> = {
  title: T
  detail?: D
  group?: G
  image?: I
}

/**
 * A collection whose entries are pages of a navigation tree, such as documentation: `parent` is a ref field to the
 * same collection that nests a page under another, `section` and `tab` are text fields that start a heading or a tab
 * at a top-level page, `label` is a text field with the short name the tree shows in place of the title, `badge` a
 * text field shown as a badge beside it. The order is the owner's (`order: 'manual'`). Field names only; any name works.
 */
export type CollectionTree<P extends string = string, S extends string = string, T extends string = string, L extends string = string, B extends string = string> = {
  parent: P
  section?: S
  tab?: T
  label?: L
  badge?: B
}

/**
 * What a retired field (SPEC 2.5) answers to old code: `from` mirrors another field of the brick, `value` is a fixed
 * value, `drop: true` gives no value (optional fields only). A retired brick takes `{ drop: true }`.
 */
export type RetiredRule = { from: string } | { value: Json } | { drop: true }

/**
 * A migration file (`migrations/<id>.ts`) as stored and transferred: each `fill` function is a fingerprint, the function
 * itself never leaves the developer's machine or CI. `rename` maps `brick.field` to the new key in the same brick;
 * `remove` names `brick.field`, `brick.field.row` or `brick`. Lists, so no stored key holds a dot.
 */
export interface MigrationDescriptor {
  /** The file name without `.ts`: `YYYY-MM-DD-<name>`. */
  id: string
  rename: { from: string; to: string }[]
  remove: string[]
  fill: { brick: string; field: string; fingerprint: string }[]
  /** Days after the release that applied it in which the bundle still answers a renamed field's old name. */
  keepOld: number
}

/**
 * The number of the stored model's form. A platform reads one form only (it serves every site from one deployment), so
 * it refuses a schema of another form, and a release never changes it: the platform's upgrade does.
 */
export const SCHEMA_FORMAT = 2

/** The serialized schema (JSON). `serializeSchema()` produces it; the platform stores it. */
export interface Schema {
  /** The form of the stored model (`SCHEMA_FORMAT`). */
  format: typeof SCHEMA_FORMAT
  site: string
  name: string
  url: string
  timeZone: string
  locales: Locale[]
  /** The language tag per locale for numbers, money and dates (`SiteInput.languages`, "de-AT"); absent when the site sets none. */
  languages?: Partial<Record<Locale, string>>
  currency: Currency
  /** The site's week as the site states it (`SiteInput.week`). */
  week: SiteWeek
  /** The public-holiday calendar of the site (`calendar`, else from `country`); absent when the config sets neither. */
  holidays?: StoredHolidays
  /** Static pages by key, each with its path per locale (the home page is the one whose main-locale path is `/`). */
  pages: Record<string, Partial<Record<Locale, string>>>
  bricks: Record<string, Brick>
  migrations: MigrationDescriptor[]
  /**
   * Only in a schema stored before migration files: what a retired field answers (resolveEntry). A new schema has none
   * (checkSchema refuses it); internals/migrations.md.
   */
  retired?: Record<string, RetiredRule>
  /** Markdown components of `page` texts (components.ts). Absent: any tag except the blocked ones, with the global attributes only (attributeProblem). */
  components?: ComponentRegistry
  /** What a person with a role may do (`studio.roles` of the site file); absent when the site has none. */
  roles?: Record<string, Role>
}

/**
 * A role of the site file as stored: an item is a brick (every task of it, also later ones) or `brick.task`. A
 * `brick.task` item wins over its brick's item. `roleTasks` is the one reading of it.
 */
export interface Role {
  label: Label
  /** Done directly. */
  alone: string[]
  /** Done as a request that waits for a yes. */
  withYes: string[]
}

export interface Issue {
  /** Dotted path; list rows by `_id`, e.g. `days.k3Fd9aZ0qx.dish`; locales as last segment, e.g. `note.en`. */
  path: string
  code: string
  /** Catalog key (`issues.tooLong`) and its parameters: translate with `coreMessage(locale, key, params)`. */
  key: string
  params?: Msg['params']
  /** The German text, built from the same catalog. */
  message: string
  /** The catalog key of the problem inside a Markdown issue (`markdown.componentNotClosed`): `ginko check`'s code for it. */
  detail?: string
}
