// Which bricks the layer serves as documentation, and how it reads their entries. The rule reads the model, not a key:
// every collection with a navigation tree, a Markdown text and an address in `entries`, in the order of the site file.
// So `docsCollection` under any key is served, and a tree collection made by hand too. Pure, shared by the page module
// and the app, so the test can check every case.

import type { Label } from '@lupinum/ginko'

/** A label as the site file stores it: one text, or one per language. */
export type LabelLike = Label

/** The parts of a stored brick the rule reads (`ginko.config.ts` after `defineSite`, or `#ginko/schema`). */
export interface BrickLike {
  kind?: string
  label?: LabelLike
  route?: Partial<Record<string, string>>
  body?: string
  listing?: { title?: string }
  tree?: { parent?: string; section?: string; tab?: string; label?: string; badge?: string }
  fields?: Record<string, { type?: string; to?: string } | undefined>
}

export interface DocsCollection {
  /** The brick's key in `bricks`. */
  key: string
  label: LabelLike
  /** Where it lives in the main language, without the language prefix: `/docs` for `docs: '/docs/[slug]'`. */
  base: string
  /** The field names of the model: the title (`listing.title`), the text (`body`), the address and the tree's fields. */
  names: { title?: string; body: string; slug?: string; section?: string; tab?: string; navTitle?: string; badge?: string }
}

/** The docs collections of a site, in the order of its file. `main` is the main language. */
export function docsCollections(bricks: Record<string, BrickLike | undefined> | undefined, main: string): DocsCollection[] {
  const out: DocsCollection[] = []
  for (const [key, brick] of Object.entries(bricks ?? {})) {
    const route = brick?.route?.[main]
    if (!brick?.tree || !brick.body || !route?.endsWith('/[slug]')) continue
    const base = route.replace(/\/\[slug\]$/, '')
    if (base.includes('[')) continue
    const { tree } = brick
    const slug = Object.entries(brick.fields ?? {}).find(([, field]) => field?.type === 'slug')?.[0]
    out.push({
      key, label: brick.label ?? key, base,
      names: { title: brick.listing?.title, body: brick.body, slug, section: tree.section, tab: tree.tab, navTitle: tree.label, badge: tree.badge },
    })
  }
  return out
}

/** What a docs page shows of an entry. `description` and `icon` are read by these names and are optional. */
export interface DocView {
  title: string
  description?: string
  body: unknown
  slug?: string
  navTitle?: string
  section?: string
  tab?: string
  badge?: string
  icon?: string
}

/** The entry's data by the names of its collection's model. */
export function docView(names: DocsCollection['names'], data: Readonly<Record<string, unknown>>): DocView {
  const text = (name: string | undefined) => {
    const value = name === undefined ? undefined : data[name]
    return typeof value === 'string' && value ? value : undefined
  }
  return {
    title: text(names.title) ?? '',
    description: text('description'),
    body: data[names.body],
    slug: text(names.slug),
    navTitle: text(names.navTitle),
    section: text(names.section),
    tab: text(names.tab),
    badge: text(names.badge),
    icon: text('icon'),
  }
}
