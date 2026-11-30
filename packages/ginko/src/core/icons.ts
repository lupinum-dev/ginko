// Icons named by a text with `format: 'icon'`. A bare name or a `lucide:` name is an icon of the Lucide set: the platform
// checks it, and the bundle carries the drawing of each such name its entries use (`Bundle.icons`), so a page draws it
// without an icon set in the browser and without a rebuild. A name with another prefix (`docs:github`) is an icon the site
// draws itself: accepted as written, never checked, no drawing.
import type { Bundle } from './bundle.ts'
import { mapTextValues } from './text-values.ts'
import type { Schema } from './types.ts'

/** The drawing of one icon: the inside of its `<svg>` and its `viewBox` (`0 0 24 24`). */
export interface IconDrawing { body: string; viewBox: string }

/** The form of an icon value: a name, with or without a prefix. Also the tool schema's `pattern`. */
export const ICON_FORM = '^([a-z0-9]+(-[a-z0-9]+)*:)?[a-z0-9]+(-[a-z0-9]+)*$'
const FORM = new RegExp(ICON_FORM)

/** Whether `value` has the form of an icon value (`book-open`, `lucide:book-open`, `docs:github`). */
export const isIconValue = (value: string): boolean => FORM.test(value)

/**
 * The bare name of the set an icon value names: `book-open`, also for the older `lucide:book-open` (stored values keep
 * their form). Undefined for a value with another prefix (an icon the site draws itself) or one that is no name.
 */
export function iconName(value: string): string | undefined {
  if (!FORM.test(value)) return undefined
  const colon = value.indexOf(':')
  if (colon === -1) return value
  return value.slice(0, colon) === 'lucide' ? value.slice(colon + 1) : undefined
}

/** The parts of an Iconify JSON set (`@iconify-json/lucide/icons.json`) the lookup reads. */
export interface IconSetData {
  icons: Record<string, { body: string; width?: number; height?: number; hidden?: boolean }>
  aliases?: Record<string, { parent: string }>
  width?: number
  height?: number
}

/**
 * The drawing of an icon of `set` by its name or an alias of it, or undefined. The platform and the file reader each pass
 * their own import of the set, so core imports none.
 */
export function iconLookup(set: IconSetData): (name: string) => IconDrawing | undefined {
  return (name) => {
    const alias = Object.hasOwn(set.aliases ?? {}, name) ? set.aliases![name]!.parent : undefined
    const own = Object.hasOwn(set.icons, name) ? name : alias !== undefined && Object.hasOwn(set.icons, alias) ? alias : undefined
    if (own === undefined) return undefined
    const icon = set.icons[own]!
    return { body: icon.body, viewBox: `0 0 ${icon.width ?? set.width ?? 16} ${icon.height ?? set.height ?? 16}` }
  }
}

/**
 * The drawing of an icon value as stored (`leaf`, `lucide:leaf`) from the loaded bundles' `icons`, or undefined: a name
 * with another prefix (`docs:github`) or one no bundle carries has none. A drawing is the same in every language, so any
 * bundle that has it serves. The site's Nuxt plugin provides this under GINKO_ICONS_KEY.
 */
export function bundleIcon(bundles: Iterable<Pick<Bundle, 'icons'> | undefined>, value: string): IconDrawing | undefined {
  const name = iconName(value)
  if (name === undefined) return undefined
  for (const bundle of bundles) if (bundle?.icons && Object.hasOwn(bundle.icons, name)) return bundle.icons[name]
  return undefined
}

/**
 * The bundle with the drawings of the icon names its entries use (`format: 'icon'` texts, also in list and rows cells and
 * in the values ahead and holding), each once, under its bare name. A name `drawingOf` does not know is left out (the
 * page draws nothing for it). A bundle that uses none comes back as it is, without an `icons` key.
 */
export function withIcons(bundle: Bundle, schema: Pick<Schema, 'bricks'>, drawingOf: (name: string) => IconDrawing | undefined): Bundle {
  const icons: Record<string, IconDrawing> = { ...bundle.icons }
  mapTextValues(bundle, schema, 'icon', (value) => {
    const name = iconName(value)
    if (name && !Object.hasOwn(icons, name)) {
      const drawing = drawingOf(name)
      if (drawing) icons[name] = { body: drawing.body, viewBox: drawing.viewBox }
    }
    return value
  })
  const names = Object.keys(icons).sort()
  return names.length ? { ...bundle, icons: Object.fromEntries(names.map((name) => [name, icons[name]!])) } : bundle
}
