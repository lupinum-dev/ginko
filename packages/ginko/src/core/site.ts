import type { ComponentRegistry } from './components.ts'
import type { HolidaysOption } from './holidays.ts'
import type { LinkConfig } from './links.ts'
import type { Redirect } from './redirects.ts'
import type { SiteWeek } from './time.ts'
import type {
  Brick, BrickSource, BrickTimeline, CollectionBrick, CollectionListing, CollectionStatus, CollectionTree, Currency, Fields, Json, Label, Locale, PeriodTask, RetiredRule, ShowUntilRule, SingleBrick, SingleStatus, Task,
} from './types.ts'
import type { Repeats } from './periods.ts'

export interface MigrationContext {
  locales: Locale[]
  mainLocale: Locale
  /** Set when the target field is translatable; `entry` is then resolved for this locale. */
  locale?: Locale
}

export interface Migration {
  brick: string
  fills: string
  /** Pure: no network, no clock, no randomness. Runs locally or in CI, never on the platform. */
  compute: (entry: Record<string, Json>, ctx: MigrationContext) => Json | undefined
}

/** A role as a site states it: lists left out are empty. */
export interface RoleInput {
  label: Label
  alone?: readonly string[]
  withYes?: readonly string[]
}

export interface SiteInput {
  site: string
  name: string
  /**
   * The address of the live site, absolute `http(s)://`, without user, query or `#fragment` (page paths are appended
   * to it). Canonical URLs, the sitemap and share images start with it.
   */
  url: string
  /**
   * The hosted Ginko platform the site reads its content from: the Studio's address, such as
   * `https://cms.example.com`. Not part of the schema contract. `NUXT_PUBLIC_GINKO_PLATFORM` overrides it (`pnpm local:dev`
   * sets the local platform that way). Without both, dev reads the local platform on http://localhost:3100.
   */
  platform?: string
  timeZone: string
  /** The site's locales. The first entry is the main locale: the default for content, routes and plain-path pages. */
  locales: readonly [Locale, ...Locale[]]
  /** The BCP 47 language per locale for `lang`, hreflang and dates, e.g. `{ de: 'de-AT' }`. Default: the locale itself. Keys are entries of `locales`. */
  languages?: Partial<Record<Locale, string>>
  /**
   * The site's week: the day the calendar week starts on and the workdays, by day key (`mo` to `su`), e.g.
   * `{ firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] }`. Weeks start on `firstDay` (the calendar, the periods
   * of `repeats`); after the workday that comes last in the week, the coming week counts; rows of `'workdays'` are
   * these days. The language of the site does not decide it.
   */
  week: SiteWeek
  currency: Currency
  /**
   * The country of the site (ISO 3166-1 alpha-2, e.g. `AT`). It picks the public-holiday calendar (`calendar`) and is
   * the default `addressCountry` of JSON-LD. A country Ginko has no calendar for keeps no public holidays (`ginko check` warns).
   */
  country?: string
  /**
   * Which public holidays count for opening hours: `AT`, `DE` (nationwide only), `SG`, `none`, or your own function
   * `(year) => Holiday[]`. Default: the calendar of `country`. Stored in the schema as `holidays` (a function as `custom`).
   */
  calendar?: HolidaysOption
  /**
   * Static pages by key: `{ menu: { de: '/speisekarte', en: '/en/menu' } }`. A plain path is the page in
   * the main locale only. The home page is the page whose main-locale path is `/`. The sitemap pairs a page's locales by key.
   */
  pages: Record<string, string | Partial<Record<Locale, string>>>
  bricks: Record<string, Brick>
  /** How the link check (`checkLinks`) rates findings; default: broken `error`, anchors and redirected `warn`; external links are checked only when `external` is set. */
  linkCheck?: LinkConfig
  /** Old URLs that answer with a redirect (patterns: `:name`, trailing `*`). Not part of the schema contract; file entries add theirs with `$redirectFrom`. */
  redirects?: Redirect[]
  /** The RSS feeds by collection, as `defineSite` resolves `feeds`: each language's address (with the prefix) and the fields an item reads. Not part of the schema contract. */
  feeds?: Record<string, { paths: Partial<Record<Locale, string>>; title: string; date: string; description?: string; authors?: string }>
  /** Site-wide SEO defaults for `useGinkoSeo`. Not part of the schema contract. */
  seo?: {
    /** `%s` is the page title; default `%s · <name>`. */
    titleTemplate?: string
    description?: string
    /** Fallback Open Graph image: a public path (`/og.png`) or an absolute URL. Generated share cards replace it. */
    image?: string
    /** The brand colour, `#rrggbb` or `#rgb`: the background of generated share cards (nuxt-og-image). */
    color?: string
    /** The home page's Organization JSON-LD. A page with its own (`siteJsonLd` of `@lupinum/ginko/patterns`) gets none from here. */
    organization?: { logo?: string; sameAs?: string[] }
    /**
     * Keys of `pages` that stay out of search, such as a thank-you page after a form: they leave the sitemap and
     * answer with `X-Robots-Tag: noindex` in every locale.
     */
    noindex?: string[]
  }
  /** Text for AI agents (`/llms.txt`, `<page>.md`). Whether an assistant's writes wait for a yes is a switch on each key (D145). */
  agents?: {
    /** The line below the site name in `/llms.txt`; default: `seo.description`. */
    description?: string
    /** `false` turns all of it off. Default `true`. */
    enabled?: boolean
  }
  /** Markdown components for `page` texts, defined once with `defineComponents`. Part of the schema contract. */
  components?: ComponentRegistry
  /**
   * Values of single bricks that texts may quote, as `brick.field`: `['practice.price', 'site.phone']`. Ginko adds the
   * inline component `fact` (`:fact{name="practice.price"}`); pages, search and the Markdown twin show the value in
   * effect, so a price changed in the Studio changes in every text. Text, number, money, date, time, choice(s) and
   * lists with one column.
   */
  facts?: readonly string[]
  /** What a person with a role may do (the site file's `studio.roles`). Items: `brick` or `brick.task`. */
  roles?: Record<string, RoleInput>
  migrations?: Record<string, Migration>
  retired?: Record<string, RetiredRule>
}

/** The field keys `retired` takes: `menu.headline` for the field `headline` of the brick `menu`. */
type RetiredFieldPath<B> = { [K in keyof B & string]: `${K}.${B[K] extends { fields: infer F } ? keyof F & string : never}` }[keyof B & string]

/** The field paths of the single bricks of a config: `practice.price`. */
type SingleFieldPath<B> = { [K in keyof B & string]: B[K] extends { kind: 'single'; fields: infer F } ? `${K}.${keyof F & string}` : never }[keyof B & string]

/** `facts` names fields of single bricks; a list typed only as `string[]` (built elsewhere) is left to checkSite. */
type FactsInput<S extends SiteInput> = NonNullable<S['facts']> extends readonly (infer P)[] ? (string extends P ? readonly string[] : readonly SingleFieldPath<S['bricks']>[]) : never

/**
 * The row keys `retired` takes: `team.shifts.mo` for the row `mo` of the rows field `shifts`. The row is one the field no
 * longer has, so any key; `checkSchema` checks it.
 */
type RetiredRowPath<B> = { [K in keyof B & string]: B[K] extends { fields: infer F } ? { [N in keyof F & string]: F[N] extends { type: 'rows' } ? `${K}.${N}.${string}` : never }[keyof F & string] : never }[keyof B & string]

/**
 * `retired` names bricks of the config (they take `{ drop: true }`), their fields (any rule) and removed rows of their
 * rows fields (`{ drop: true }`); anything else fails.
 */
type RetiredInput<S extends SiteInput> = { [P in keyof S['retired']]: P extends keyof S['bricks'] ? { drop: true } : P extends RetiredFieldPath<S['bricks']> ? RetiredRule : P extends RetiredRowPath<S['bricks']> ? { drop: true } : never }

export function defineSite<const S extends SiteInput>(site: S & { retired?: RetiredInput<S>; facts?: FactsInput<S> }): S {
  return site
}

/**
 * `site` as it runs on the platform: every brick without `source`, so the owner edits it in the Studio. A template
 * that reads its content from files and this twin must both pass `checkSite`; tools and tests use it to prove that a
 * files site can move to the platform without changing its bricks.
 */
export function withoutFiles<const S extends SiteInput>(site: S): WithoutFiles<S> {
  const bricks = Object.fromEntries(Object.entries(site.bricks).map(([key, { source: _, ...brick }]) => [key, brick]))
  return { ...site, bricks } as WithoutFiles<S>
}

/**
 * The site for the content source `GINKO_CONTENT` names: unset or empty keeps the config as it is, `platform` is
 * `withoutFiles(site)`. A files site deployed with `GINKO_CONTENT=platform` reads the Studio without a code change
 * (the hosted template demos); the Nuxt module and the CLI both read it, so the build and `ginko release` agree.
 */
export function siteForContent(site: SiteInput, content: string | undefined): SiteInput {
  if (!content) return site
  if (content === 'platform') {
    const bricks = Object.fromEntries(Object.entries(site.bricks).map(([key, brick]) => {
      const copy = { ...brick }
      delete copy.source
      return [key, copy]
    }))
    return { ...site, bricks }
  }
  throw new Error(`GINKO_CONTENT must be "platform" or unset, not "${content}".`)
}

/** `S` with no `source` on any brick. */
export type WithoutFiles<S extends SiteInput> = Omit<S, 'bricks'> & { bricks: { [K in keyof S['bricks']]: Omit<S['bricks'][K], 'source'> } }

/** The names of the fields in `F` whose type is one of `T`. */
type FieldsOfType<F, T extends string> = { [K in keyof F]: F[K] extends { type: T } ? K : never }[keyof F] & string

/** A collection's detail page per locale: a path with `[slug]` where the entry's slug goes, e.g. `/blog/[slug]`. */
export type RouteTemplate = `/${string}[slug]${string}`

export function single<const F extends Fields>(input: { label: Label; describe?: Label; source?: BrickSource; fields: F; body?: keyof F & string; preview?: string; layout?: 'sections' | 'tabs'; tasks?: readonly Task<F>[]; timeline?: BrickTimeline<keyof F & string>; status?: SingleStatus }): SingleBrick<F> {
  // A task's prefill is typed by the brick's fields here and stored as JSON; TypeScript cannot relate the two for a generic `F`.
  return { kind: 'single', ...input, tasks: input.tasks as readonly Task[] | undefined }
}

export function collection<const F extends Fields, const R extends Record<Locale, RouteTemplate> | undefined = undefined, const P extends (Repeats & { start: FieldsOfType<F, 'date'> }) | undefined = undefined>(input: {
  label: Label
  describe?: Label
  source?: BrickSource
  fields: F
  /** The markdown field that is the text of the brick's file; other fields are its front matter. */
  body?: keyof F & string
  /** The key of the page the Studio's preview opens for an entry (a brick without `route`). */
  preview?: string
  layout?: 'sections' | 'tabs'
  /** A period task (`repeats`) is written `{ id, label, period }`; it is stored with `kind: 'period'`. */
  tasks?: readonly (Task<F> | PeriodTaskInput<F>)[]
  /** The fields whose dated changes a page may read ahead (`upcoming`). */
  timeline?: BrickTimeline<keyof F & string>
  /** At most this many entries; not with `repeats` (one entry per period). */
  max?: number
  /** At most one entry per period, such as a lunch menu per week: `{ every: 'week', start, early, copyLast, keep, remind }`. */
  repeats?: P
  order: 'manual' | { field: keyof F & string; dir?: 'asc' | 'desc' }
  /**
   * How an entry appears in lists: the field that names it, and optionally a detail, a group and an image. Field names
   * only, as in `timeline`: a factory with generic fields could not name them otherwise; `checkSchema` checks the types.
   */
  listing: CollectionListing<keyof F & string, keyof F & string, keyof F & string, keyof F & string>
  /** The entries are pages of a navigation tree: `parent` (a ref to this collection), `section` and `tab` (text fields). */
  tree?: CollectionTree<keyof F & string, keyof F & string, keyof F & string, keyof F & string, keyof F & string>
  route?: R
  showUntil?: ShowUntilRule<FieldsOfType<F, 'date' | 'daterange'>>
  /**
   * A required translatable field is missing in a language: `'hide'` leaves the entry out there; `'fallback'` shows the
   * main language and links to the main-language page. Required when the site has more than one language.
   */
  untranslated?: 'fallback' | 'hide'
  /** The date field that holds the day an entry was published, such as the date a post shows. */
  publishedOn?: FieldsOfType<F, 'date'>
  /** The status line on the Studio's Today page (see `CollectionStatus`). */
  status?: CollectionStatus<FieldsOfType<F, 'date' | 'daterange'>, keyof F & string>
}): CollectionBrick<F, R> & (P extends Repeats ? { repeats: Repeats } : unknown) {
  // See single(): the prefill types of the tasks. A period task gets its stored kind.
  const tasks = input.tasks?.map((task): Task => ('period' in task && task.kind === undefined ? { ...task, kind: 'period' } : task) as Task)
  return { kind: 'collection', ...input, tasks } as CollectionBrick<F, R> & (P extends Repeats ? { repeats: Repeats } : unknown)
}

/** A period task as authored: `kind` may be left out. */
type PeriodTaskInput<F extends Fields> = Omit<PeriodTask<F>, 'kind'> & { kind?: 'period' }
