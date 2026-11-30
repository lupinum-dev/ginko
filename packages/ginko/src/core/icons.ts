// Icons named by a text with `format: 'icon'`: a name of the Lucide set. The bundle carries the drawing of each name its
// entries use (`Bundle.icons`), so a page draws it without an icon set in the browser and without a rebuild.
import type { Bundle } from './bundle.ts'
import { mapTextValues } from './text-values.ts'
import type { Schema } from './types.ts'

/** The drawing of one icon: the inside of its `<svg>` and its `viewBox` (`0 0 24 24`). */
export interface IconDrawing { body: string; viewBox: string }

const NAME = /^(?:lucide:)?([a-z0-9]+(?:-[a-z0-9]+)*)$/

/**
 * The bare name an icon value names: `book-open`, also for the older `lucide:book-open` (stored values keep their form);
 * undefined for a value that is no name (capitals, spaces, another set's prefix).
 */
export function iconName(value: string): string | undefined {
  return NAME.exec(value)?.[1]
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
