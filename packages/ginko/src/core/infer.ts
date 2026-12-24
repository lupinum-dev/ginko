// Types inferred from a site config: the values a page reads from useGinko() (SPEC 5.8). `T` maps a collection brick key
// to the entry a reference to it reads as on a page; left out (`never`), a reference is the target's id, as in the bundle.
import type { MarkdownValue } from './markdown.ts'
import type {
  AspectRatio, BooleanField, ChoiceField, ChoicesField, CollectionBrick, Currency, DateField, DateRangeField, Field, Fields,
  FileField, ImageField, ListField, LongTextField, MarkdownField, MoneyField, NumberField, RefField, RowsField, SingleBrick,
  SlugField, TextField, TimeField,
} from './types.ts'
import type { RowKeyOf } from './fields.ts'
import type { DayKey } from './time.ts'

declare const unknownChoice: unique symbol
/** A choice value this code does not know yet (added by a later schema release). Handle it with a fallback. */
export type UnknownChoice = string & { readonly [unknownChoice]: true }

export interface Money {
  /** In minor units, e.g. cents: 12.50 EUR is 1250. Never negative. */
  amount: number
  currency: Currency
}
export interface ImageValue {
  url: string
  alt: string
  width: number
  height: number
  /** Where the owner wants a cropped image centred (0..1 from the top left); absent when not set. */
  focus?: { x: number; y: number }
  /** Smaller WebP copies of the image, ascending width; each narrower than `width`. Absent when the file has none. */
  variants?: { width: number; url: string }[]
  /** The field's frame or frames (`f.image(…, { aspect })`), for `<GinkoImage>`; absent when the field has none. */
  aspect?: AspectRatio | Readonly<Record<string, AspectRatio>>
}
export interface FileValue { url: string; name: string; size: number }

/** The entry a reference to brick `K` reads as, by `T`; `unknown` for a brick `T` does not name. */
type TargetOf<T, K> = K extends keyof T ? T[K] : unknown

export type ValueOf<F extends Field, T = never> =
  F extends RefField ? ([T] extends [never] ? (F['multiple'] extends true ? string[] : string) : F['multiple'] extends true ? TargetOf<T, F['to']>[] : TargetOf<T, F['to']>)
  : F extends ChoiceField<infer V> ? V | UnknownChoice
  : F extends ChoicesField<infer V> ? (V | UnknownChoice)[]
  : F extends ListField<infer Of> ? (DataOf<Of, T> & { _id: string })[]
  // The site's week decides which days are workdays, so each of them may be absent in the type.
  : F extends RowsField<infer Of, infer R> ? (R extends 'workdays' ? { [K in DayKey]?: DataOf<Of, T> } : { [K in RowKeyOf<R>]: DataOf<Of, T> })
  : F extends MarkdownField ? MarkdownValue
  : F extends MoneyField ? Money
  : F extends ImageField ? ImageValue
  : F extends FileField ? FileValue
  : F extends DateRangeField ? { from: string; to: string }
  : F extends NumberField ? number
  : F extends BooleanField ? boolean
  : F extends TextField | LongTextField | SlugField | DateField | TimeField ? string
  : unknown

/** Optional fields, and fields with `showWhen`: those are required only while shown, so a value can be absent. */
type OptionalKeys<F extends Fields> = { [K in keyof F]: F[K]['optional'] extends true ? K : F[K] extends { showWhen: object } ? K : never }[keyof F]
type RetiredKeys<F extends Fields> = { [K in keyof F]: F[K]['retired'] extends true ? K : never }[keyof F]
/** Single references read as entries (`T` given): absent when the target is not shown, so they are optional. */
type ResolvedRefKeys<F extends Fields, T> = [T] extends [never] ? never : { [K in keyof F]: F[K] extends RefField ? (F[K]['multiple'] extends true ? never : K) : never }[keyof F]

export type DataOf<F extends Fields, T = never> = {
  [K in Exclude<keyof F, OptionalKeys<F> | RetiredKeys<F> | ResolvedRefKeys<F, T>>]: ValueOf<F[K], T>
} & {
  [K in Exclude<OptionalKeys<F> | ResolvedRefKeys<F, T>, RetiredKeys<F>>]?: ValueOf<F[K], T>
}

/**
 * A change that starts later (`upcoming`): its day and the values of the brick's `timeline.public` fields it sets. A
 * field it clears is `null`. Typed over every field of the brick: `single` and `collection` keep the names of
 * `timeline.public` as plain strings (`BrickTimeline`), not as literals, so the type cannot narrow to them; at runtime
 * only those fields are in `data`.
 */
export interface UpcomingOf<F extends Fields> {
  from: string
  /** The last day of an exception: its values hold from `from` to `until`, then the normal values come back. */
  until?: string
  /** The owner's name for it ("Sommer"), in the page's language, else in the main language (then `lang.name` is set). */
  name?: string
  /** Set when `name` is the main language's text: its language tag, for `:lang="c.lang?.name"`. */
  lang?: { name: string }
  /** It comes back every year; `from` and `until` are the days of its next time. */
  yearly?: true
  /** A yearly change whose rule names 29 February as this day (see `valuesOn`). */
  leapDay?: 'from' | 'until'
  data: { [K in keyof DataOf<F>]?: DataOf<F>[K] | null }
}

/**
 * An exception that holds today (`holding`): its days, its values of the brick's `timeline.public` fields (already in
 * `data`) and the normal values they cover, so a page can write "9,90 € bis 31. Dez. (sonst 12,90 €)". Typed like
 * `UpcomingOf`.
 */
export interface HoldingOf<F extends Fields> {
  /** The days of the time that holds (for a yearly change: this year's). */
  from: string
  until: string
  /** The owner's name for it, in the page's language, else in the main language (then `lang.name` is set). */
  name?: string
  /** Set when `name` is the main language's text: its language tag. */
  lang?: { name: string }
  /** It comes back every year. */
  yearly?: true
  /** A yearly change whose rule names 29 February as this day (see `valuesOn`). */
  leapDay?: 'from' | 'until'
  data: { [K in keyof DataOf<F>]?: DataOf<F>[K] | null }
  normal: { [K in keyof DataOf<F>]?: DataOf<F>[K] | null }
}

export type ItemOf<F extends Fields, Routed extends boolean = boolean, T = never> = {
  id: string
  data: DataOf<F, T>
  /** The texts shown in the main language because a translation is missing: field path (`list.<_id>.field` inside a
   * list) → the main language's tag, for `:lang="item.lang.note"`. */
  lang: Partial<Record<string, string>>
  /** The waiting changes of the fields in the brick's `timeline.public`, in the order of their days. Absent when none waits. */
  upcoming?: UpcomingOf<F>[]
  /** The exceptions of the fields in the brick's `timeline.public` that hold today. Absent when none holds. */
  holding?: HoldingOf<F>[]
  /** The address in every language the entry exists in (language switcher, hreflang). Routed bricks only. */
  urls?: Partial<Record<string, string>>
  /** When the entry last changed (ISO 8601, UTC). Absent when unknown. */
  updatedAt?: string
  /** The entry's file in the repository, only when a layer asks for it (hook `ginko:files`). */
  source?: string
} & (Routed extends true ? {
  /** The address in the current language: a visible routed entry always has one. */
  url: string
} : unknown)

/** A brick with `repeats`: the online entry of the running period and of the one after it, each absent when none. */
export interface PeriodEntriesOf<I> {
  current?: I
  next?: I
}

export type BrickValue<B, T = never> =
  B extends SingleBrick<infer F> ? { id: string; data: DataOf<F, T>; lang: Partial<Record<string, string>>; upcoming?: UpcomingOf<F>[]; holding?: HoldingOf<F>[] }
  : B extends CollectionBrick<infer F, infer R> ? { items: ItemOf<F, undefined extends R ? false : true, T>[] } & (B extends { repeats: object } ? PeriodEntriesOf<ItemOf<F, undefined extends R ? false : true, T>> : unknown)
  : never
