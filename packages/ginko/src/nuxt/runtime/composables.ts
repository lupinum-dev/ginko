/// <reference path="./schema.d.ts" />
// What a site page uses (SPEC 8 "Composables"). Everything reads one state, `ginko:bundle`,
// which the plugin fills per locale (or the preview fills by message), so nothing here fetches.
import { computed, createError, toRaw, toRef, toValue, useI18n, useHead, useRoute, useRuntimeConfig, useState, type ComputedRef, type MaybeRefOrGetter, type Ref } from '#imports'
import schema from '#ginko/schema'
import { defineOgImage, ogTemplate } from '#ginko/og'
import { useSchemaOrg } from '#ginko/schema-org'
import {
  applyDefaults, breadcrumbs, factText, navTree, neighbors, pageEntry, pageSingle, periodEntries, shownBundle, organizationLd, ORGANIZATION_TYPES, query, seoHead, todayIn, weekInfo, websiteLd, withCountry, withAbsoluteImages,
  type Brick, type BrickValue, type Bundle, type BundleItem, type Locale, type NavNode, type PageEntry, type Query, type QueryResult, type SeoImage, type SiteInput, type WeekInfo,
} from '../../internal.ts'
import type { GinkoPublicConfig } from './shared.ts'

/** Filled by the generated types/ginko.d.ts with the site's own config. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface GinkoRegister {}
type Site = GinkoRegister extends { site: infer S extends SiteInput } ? S : SiteInput
type Bricks = Site['bricks']
type BrickKey = keyof Bricks & string
type CollectionKey = { [K in BrickKey]: Bricks[K] extends { kind: 'collection' } ? K : never }[BrickKey]

/** An entry as a reference to it reads: one level deep, so its own references stay ids. */
type GinkoTarget<K extends CollectionKey> = BrickValue<Bricks[K]> extends { items: (infer I)[] } ? I : never
type Targets = { [K in CollectionKey]: GinkoTarget<K> }
/** What `useGinko(brick)` gives: references read as the entries they point to (`Targets`). */
type GinkoValue<K extends BrickKey> = BrickValue<Bricks[K], Targets>

/** One entry of a collection, for component props: `defineProps<{ dish: GinkoItem<'menu'> }>()`. Auto-imported. */
export type GinkoItem<K extends CollectionKey> = GinkoValue<K> extends { items: (infer I)[] } ? I : never
/** The `data` of one entry as the bundle holds it (references as ids): what `useGinkoQuery` filters and sorts by. */
type GinkoData<K extends CollectionKey> = GinkoTarget<K> extends { data: infer D } ? D : never

export const BUNDLE_STATE = 'ginko:bundle'
/** Set by the preview page on mount: the session and locale it accepts bundles for (SPEC 8 "Vorschau"). */
export const PREVIEW_STATE = 'ginko:preview'

/** The keys of the site's `pages` in ginko.config.ts. Auto-imported. */
export type GinkoPageKey = keyof Site['pages'] & string
/** The collections with a feed in `feeds` of ginko.config.ts. */
export type GinkoFeedKey = keyof NonNullable<Site['feeds']> & string
/** The site's `locales` (a subset of the core `Locale`). Auto-imported. */
export type GinkoLocale = Site['locales'][number]

/** The public facts of the site from ginko.config.ts. The rest of `runtimeConfig.public.ginko` is internal. */
export interface GinkoSite {
  name: string
  /** The production address, for absolute links. */
  url: string
  locales: readonly GinkoLocale[]
  /** The first of `locales`. */
  mainLocale: GinkoLocale
  /** IANA time zone, e.g. `Europe/Vienna`. */
  timeZone: string
}

/** `const { url, mainLocale } = useGinkoSite()`: name, address, locales and time zone of the site. Auto-imported. */
export function useGinkoSite(): GinkoSite {
  const { name, url, locales, mainLocale, timeZone } = useRuntimeConfig().public.ginko as GinkoPublicConfig
  // The runtime config is this site's own config, so its locales are the site's.
  return { name, url, locales: locales as GinkoLocale[], mainLocale: mainLocale as GinkoLocale, timeZone }
}

/** The current locale. ginko-i18n owns it (URL, strategy, excluded paths); it only ever takes a locale of the site. */
export function useGinkoLocale(): ComputedRef<GinkoLocale> {
  const { locale } = useI18n()
  return locale as ComputedRef<GinkoLocale>
}

/**
 * The path of a page of the site config (`pages`) in a locale, default the current one:
 * `const path = useGinkoPath(); path('menu')`, `path('menu', 'en')`. A page without a path in that
 * locale gives its main-locale path, as ginko-i18n's alternates do.
 */
export function useGinkoPath(): (key: GinkoPageKey, locale?: GinkoLocale) => string {
  const current = useGinkoLocale()
  const { mainLocale } = useRuntimeConfig().public.ginko as GinkoPublicConfig
  return (key, locale = current.value) => {
    const paths = schema.pages[key]
    const path = paths?.[locale] ?? paths?.[mainLocale]
    if (path === undefined) throw new Error(`[ginko] Page “${key}” is missing from pages in ginko.config.ts.`)
    return path
  }
}

/**
 * The address of a collection's RSS feed (`feeds` in ginko.config.ts) for the current locale, or `locale`:
 * `const feed = useGinkoFeedPath(); feed('posts')`. A feed without an address in that locale gives its main-locale
 * address, as `useGinkoPath` does; undefined when the site has no feed for the collection.
 */
export function useGinkoFeedPath(): (brick: GinkoFeedKey, locale?: GinkoLocale) => string | undefined {
  const current = useGinkoLocale()
  const { mainLocale, feeds } = useRuntimeConfig().public.ginko as GinkoPublicConfig
  return (brick, locale = current.value) => feeds[brick]?.[locale] ?? feeds[brick]?.[mainLocale]
}

/** Set on the server; the client plugin (today.client.ts) moves it on when midnight passes in the site's zone. */
export const TODAY_STATE = 'ginko:today'

/**
 * Today's date (YYYY-MM-DD) in the site's time zone. The server's value is the first one, so server and
 * client render the same day; a tab left open, or a cached page opened, after midnight then moves on.
 */
export function useGinkoToday(): Ref<string> {
  return useState<string>(TODAY_STATE, () => todayIn((useRuntimeConfig().public.ginko as GinkoPublicConfig).timeZone))
}

/**
 * The text of a fact (`facts` in ginko.config): `useGinkoFact('practice.price')` → "98 €", the value that holds today
 * (read from the visible bundle, like `useGinko`), formatted for the current language. The same text `:fact{name="…"}`
 * shows in a Markdown field, in search and in the page's Markdown twin. Undefined while the field is empty.
 */
export function useGinkoFact(name: MaybeRefOrGetter<string>): ComputedRef<string | undefined> {
  const bundle = useVisibleBundle()
  const { languages } = useRuntimeConfig().public.ginko as GinkoPublicConfig
  return computed(() => {
    const b = bundle.value
    return factText(toValue(name), { bricks: schema.bricks, data: b.bricks, locale: b.locale, mainLocale: b.mainLocale, language: languages[b.locale] ?? b.locale })
  })
}

/**
 * First day of the week and weekend days of the site, from `week` in ginko.config.ts, the same the server and the Studio
 * use. Throws with a sentence when the site states no week.
 */
export function useGinkoWeek(): WeekInfo {
  return weekInfo(schema.week)
}

/**
 * The content of one brick, as a page reads it (SPEC 5.8): `{ id, data, lang }` for a single (`id` is its brick key, so
 * `v-ginko` can mark it), `{ items }` for a collection, each item `{ id, data, lang, url?, urls?, upcoming?, holding?,
 * updatedAt? }`. A reference is the entry it points to, one level deep, absent (or left out of a list) when that entry
 * is not shown; `lang` names the texts shown in the main language (`:lang="item.lang.note"`).
 * Collections contain only the entries shown today (`showUntil`), in order. A collection with `repeats` also has
 * `current` and `next`: the entry of the running period and of the one after it, by the site's today, so an open tab
 * turns at midnight.
 *
 * Awaited: `const menu = await useGinko('menu')`. Nothing is loaded yet behind the call (the bundle is in the state); the
 * promise lets Ginko load by brick later without a second change to the pages. All Nuxt context is read before the
 * promise is made, so a composable that reads twice starts both reads and awaits them together (`Promise.all`).
 */
export function useGinko<K extends BrickKey>(brick: K): Promise<ComputedRef<GinkoValue<K>>> {
  return awaited('useGinko', () => ginkoValue(brick))
}

/**
 * The promise of a reader: `read` runs at the call (Nuxt context), a throw becomes a rejection as in an `async` function.
 * Without `await`, a page gets the promise and `.value` would be `undefined` with no word why; the getter says it.
 */
function awaited<T>(name: string, read: () => T): Promise<T> {
  let promise: Promise<T>
  try { promise = Promise.resolve(read()) } catch (error) { promise = Promise.reject(error) }
  Object.defineProperty(promise, 'value', { get() { throw new Error(`${name}(…) returns a promise: write \`await\` before the call`) } })
  return promise
}

/** `useGinko` without the promise, for the readers here; reads the Nuxt context at the call. */
function ginkoValue<K extends BrickKey>(brick: K): ComputedRef<GinkoValue<K>> {
  const page = usePageEntries()
  const today = useGinkoToday()
  return computed(() => {
    const { bundle, entry, single } = page.value
    const value = bundle.bricks[brick]
    const def = schema.bricks[brick] as Brick | undefined
    if (value?.kind === 'collection' && def?.kind === 'collection') {
      const items = value.items.map((item) => entry(item, brick))
      const periods = def.repeats ? periodEntries(def.repeats, schema.week, today.value, items) : {}
      return { items, ...periods } as unknown as GinkoValue<K>
    }
    // The bundle is checked against this schema on load (bundleFits), so its brick has this shape.
    return (value?.kind === 'single' ? single(value, brick) : value) as unknown as GinkoValue<K>
  })
}

/**
 * The bundle brought up to the reader's day (`shownBundle`): only the entries shown today (`showUntil`), in every
 * collection, and the values of today in a brick with a `timeline`. A page from a cache is right after midnight
 * (D111), and references are resolved in it, so a reference to an entry that ended reads as absent, as one to an entry
 * that does not exist. The server routes apply the same rule (`loadServerBundles`).
 */
function useVisibleBundle(): ComputedRef<Bundle> {
  const bundles = useState<Partial<Record<Locale, Bundle>>>(BUNDLE_STATE, () => ({}))
  const locale = useGinkoLocale()
  const today = useGinkoToday()
  return computed(() => {
    const bundle = bundles.value[locale.value]
    // The plugin loads the bundle before any page renders; a missing one is a platform failure.
    if (!bundle) throw createError({ statusCode: 503, statusMessage: 'Content unavailable', fatal: true })
    return visibleOn(toRaw(bundle), today.value)
  })
}

const visible = new WeakMap<Bundle, { today: string; bundle: Bundle }>()

/**
 * The visible form of a bundle on one day, made once for all readers of a page: it goes over the whole content, and a
 * page has many readers. The bundle in the state is replaced, never changed in place, so the object itself is the key.
 */
function visibleOn(bundle: Bundle, today: string): Bundle {
  let made = visible.get(bundle)
  if (made?.today !== today) visible.set(bundle, (made = { today, bundle: shownBundle(applyDefaults(bundle, schema), schema, today) }))
  return made.bundle
}

/** The visible bundle and the page pass over it (`pageEntry`): references, `lang` with the main language's tag, `url`. */
function usePageEntries() {
  const bundle = useVisibleBundle()
  const { mainLocale, languages } = useRuntimeConfig().public.ginko as GinkoPublicConfig
  const tag = languages[mainLocale] ?? mainLocale
  return computed(() => {
    const ctx = { bundle: bundle.value, schema, tag }
    return {
      bundle: bundle.value,
      entry: (item: BundleItem, brick: string) => pageEntry(item, brick, ctx),
      single: (value: Parameters<typeof pageSingle>[0], brick: string) => pageSingle(value, brick, ctx),
    }
  })
}

/**
 * Query a collection (SPEC 2.1 / core `query`): where, order, limit, page, facets. It runs over the visible
 * entries in the client state, so a hidden entry is neither in `items` nor in `total`; `where` compares a reference by
 * the target's id. `q` may be a ref or getter (a page number from the route), and the result follows it.
 */
export function useGinkoQuery<K extends CollectionKey>(brick: K, q: MaybeRefOrGetter<Query<GinkoData<K>>> = {}): Promise<ComputedRef<Omit<QueryResult, 'items'> & { items: GinkoItem<K>[] }>> {
  return awaited('useGinkoQuery', () => {
    const page = usePageEntries()
    return computed(() => {
      const result = query(page.value.bundle, brick, toValue(q) as Query, schema)
      // The core returns bundle items; the page pass gives the brick's GinkoItem (same cast as useGinko).
      return { ...result, items: result.items.map((item) => page.value.entry(item, brick)) } as never
    })
  })
}

/** The entries before and after `id` among the visible ones, in `options.order` (the `Query` order) or bundle order. */
export function useGinkoNeighbors<K extends CollectionKey>(brick: K, id: MaybeRefOrGetter<string>, options: Pick<Query<GinkoData<K>>, 'order'> = {}): Promise<ComputedRef<{ prev?: GinkoItem<K>; next?: GinkoItem<K> }>> {
  return awaited('useGinkoNeighbors', () => {
    const page = usePageEntries()
    return computed(() => {
      const { prev, next } = neighbors(page.value.bundle, brick, toValue(id), options.order as Query['order'])
      const one = (item?: BundleItem) => item && page.value.entry(item, brick)
      return { prev: one(prev), next: one(next) } as never
    })
  })
}

/** Navigation tree of the visible entries of these collections in the current locale (core `navTree`). */
export function useGinkoNav(bricks: MaybeRefOrGetter<CollectionKey[]>): ComputedRef<NavNode[]> {
  const bundle = useVisibleBundle()
  const locale = useGinkoLocale()
  return computed(() => navTree(bundle.value, toValue(bricks), locale.value, schema))
}

/** The nodes from the root down to the current route's path; empty when the path is not in the tree. */
export function useGinkoBreadcrumbs(bricks: MaybeRefOrGetter<CollectionKey[]>): ComputedRef<NavNode[]> {
  const tree = useGinkoNav(bricks)
  const route = useRoute()
  return computed(() => breadcrumbs(tree.value, route.path))
}

/**
 * The visible entry whose slug in the current locale is `slug`, as `useGinko` gives it; otherwise a real 404 (SPEC 8).
 * An entry without a page in this locale (untranslated) is a 404 too, also when a list links it to its main-language
 * page. `slug` may be a getter such as `() => route.params.slug`, so a reused page follows client navigation; an array
 * (catch-all route) is joined with `/`. The 404 is thrown on every read of the value while no entry matches, not at the
 * call. Awaited, like `useGinko`.
 */
export function useGinkoEntry<K extends CollectionKey>(brick: K, slug: MaybeRefOrGetter<string | string[] | undefined>): Promise<Readonly<Ref<GinkoItem<K>>>> {
  return awaited('useGinkoEntry', () => ginkoEntry(brick, slug))
}

function ginkoEntry<K extends CollectionKey>(brick: K, slug: MaybeRefOrGetter<string | string[] | undefined>): Readonly<Ref<GinkoItem<K>>> {
  const items = ginkoValue(brick)
  const locale = useGinkoLocale()
  const entry = computed(() => {
    const def = schema.bricks[brick]!
    const route = def.kind === 'collection' ? def.route?.[locale.value] : undefined
    const value = toValue(slug)
    const path = value === undefined ? undefined : route?.replace('[slug]', Array.isArray(value) ? value.join('/') : value)
    return (items.value as unknown as { items: PageEntry[] }).items.find((i) => path && i.urls?.[locale.value] === path)
  })
  // A getter ref, not a computed that throws: such a computed throws only on the first read after a change and then
  // returns its last value. When other code reads the entry before the template (such as the useAsyncData key of
  // useGinkoMarkdown, a sync watcher), the template would get the old entry instead of the 404.
  return toRef(() => {
    const item = entry.value
    // Fatal: on the client, Nuxt opens the error page only for a fatal error, so a navigation to a missing slug shows the 404.
    if (!item) throw createError({ statusCode: 404, statusMessage: 'Not found', fatal: true })
    return item as never
  })
}

export interface GinkoSeoInput {
  title?: string
  /** `false` uses `title` as written, without the site's `seo.titleTemplate`: for a title that already names the site. */
  titleTemplate?: false
  description?: string
  /**
   * A public path (`/og.png`), an absolute URL, or a `SeoImage` with size and alt text; a path becomes absolute with
   * the site `url`. Default: `seo.image` of the site config. Read once at setup to choose the generated card (below).
   */
  image?: SeoImage | string
  type?: 'website' | 'article'
  /** The small label above the title on the generated share card (a docs page shows its section). No card, no effect. */
  section?: string
  noindex?: boolean
  /** Extra JSON-LD objects, for example an `Event` or a `FAQPage`. */
  jsonLd?: Record<string, unknown>[]
}

/**
 * Title, description, Open Graph, Twitter card, robots and JSON-LD of a page in one call (SPEC 8 "SEO").
 * Defaults come from `seo` in ginko.config.ts. The home page of the locale also gets WebSite (and,
 * with `seo.organization`, Organization) JSON-LD. Canonical, hreflang and og:locale are ginko-i18n's.
 * With nuxt-schema-org the page's JSON-LD joins that module's graph, which brings WebSite, WebPage and
 * the organization (nuxt-seo.ts), so nothing is written twice.
 */
export function useGinkoSeo(input: MaybeRefOrGetter<GinkoSeoInput>): void {
  const config = useRuntimeConfig().public.ginko as GinkoPublicConfig
  const locale = useGinkoLocale()
  const path = useGinkoPath()
  const route = useRoute()
  const i18n = useI18n()
  const absolute = (src: string) => (/^https?:\/\//.test(src) ? src : new URL(src, config.url).href)
  const withAbsolute = <T>(node: T) => withAbsoluteImages(node, config.url)
  // Images of the site itself stay paths: nuxt-og-image reads them from the site, not from its public address.
  const cardImage = (raw: GinkoSeoInput['image'] | string | undefined) => (raw === undefined ? '' : typeof raw === 'string' ? raw : raw.url)
  // With nuxt-og-image installed, every page gets a generated card with the page's image in it (the site's
  // default `seo.image` gives way to it).
  const generated = defineOgImage !== undefined && ogTemplate !== undefined
  if (defineOgImage && ogTemplate) {
    const { seo } = config
    defineOgImage(ogTemplate, {
      title: () => toValue(input).title ?? config.name,
      description: () => toValue(input).description ?? seo.description ?? '',
      siteName: config.name,
      section: () => toValue(input).section ?? '',
      image: () => cardImage(toValue(input).image),
      logo: cardImage(seo.organization?.logo),
      color: seo.color ?? '',
    }, {
      // The image's alt text describes the card, which shows that image.
      alt: () => { const image = toValue(input).image; return (typeof image === 'object' ? image.alt : undefined) ?? toValue(input).title ?? config.name },
      // A card with a photo is a JPEG: as PNG it weighs 400-700 KB, and WhatsApp drops preview images over about 300 KB.
      // A card of text and colour stays PNG, which keeps it sharp and small.
      extension: cardImage(toValue(input).image) ? 'jpeg' : 'png',
    })
  }
  // With nuxt-schema-org the page's JSON-LD joins that module's graph; `@context` belongs to the graph, not to a node.
  // The page's JSON-LD with the site's `country` where a builder left it out (siteJsonLd, jobJsonLd).
  const pageLd = () => (toValue(input).jsonLd ?? []).map((node) => withCountry(withAbsolute(node), config.country))
  if (useSchemaOrg) useSchemaOrg(computed(() => pageLd().map(({ '@context': _context, ...node }) => node)))
  const trim = (p: string) => (p.length > 1 ? p.replace(/\/$/, '') : p)
  useHead(() => {
    const page = toValue(input)
    const { seo } = config
    const raw = generated ? undefined : (page.image ?? seo.image)
    const image = raw === undefined ? undefined : typeof raw === 'string' ? { url: absolute(raw) } : { ...raw, url: absolute(raw.url) }
    const head = seoHead({ siteName: config.name, titleTemplate: page.titleTemplate ?? seo.titleTemplate, title: page.title, description: page.description ?? seo.description, image, type: page.type, noindex: page.noindex })
    const ld = useSchemaOrg ? [] : pageLd()
    // The home page is the page whose main-language path is `/`.
    const home = Object.keys(schema.pages).find((key) => schema.pages[key]?.[config.mainLocale] === '/')
    if (!useSchemaOrg && home !== undefined && trim(route.path) === trim(path(home as GinkoPageKey, locale.value))) {
      const lang = i18n.locales.find((l) => l.code === locale.value)?.language ?? locale.value
      ld.unshift(websiteLd({ name: config.name, url: config.url, lang }))
      // A page that writes its own organisation node (`siteJsonLd` of the `site()` brick) has the one with the address
      // and contact: a second node from `seo.organization` would describe the same organisation twice.
      const own = ld.some((node) => (ORGANIZATION_TYPES as readonly unknown[]).includes(node['@type']))
      if (seo.organization && !own) ld.splice(1, 0, organizationLd({ name: config.name, url: config.url, ...seo.organization, logo: seo.organization.logo && absolute(seo.organization.logo) }))
    }
    return {
      title: head.title,
      // The title is complete (seo.titleTemplate is applied above): no template of the site or of
      // nuxt-seo-utils may add the site name a second time.
      titleTemplate: null,
      // A generated card is large: nuxt-og-image writes `twitter:card` with its image, so ours (`summary`, no image) stays out.
      meta: generated ? head.meta.filter((m) => !('name' in m && m.name === 'twitter:card')) : head.meta,
      // `<` is escaped so a value such as "</script>" cannot end the script element.
      script: ld.map((entry, i) => ({ key: `ginko-ld-${i}`, type: 'application/ld+json', innerHTML: JSON.stringify(entry).replace(/</g, '\\u003c') })),
    }
  })
}
