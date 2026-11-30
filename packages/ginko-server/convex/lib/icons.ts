// The icon set of `format: 'icon'` texts (Lucide), the one server module that imports it: the name check of a save, the
// drawings a bundle carries (`withIcons`) and the Studio picker's search. The Studio and the sites never load the set.
import { icons as lucide } from '@iconify-json/lucide'
import type { IconDrawing } from '@lupinum/ginko/internal'

const width = lucide.width ?? 16
const height = lucide.height ?? 16

/** The icon's own name: `name` itself, or the icon an alias stands for; undefined for a name the set does not have. */
function ownName(name: string): string | undefined {
  if (Object.hasOwn(lucide.icons, name)) return name
  const alias = Object.hasOwn(lucide.aliases ?? {}, name) ? lucide.aliases![name]!.parent : undefined
  return alias && Object.hasOwn(lucide.icons, alias) ? alias : undefined
}

/** The drawing of the icon `name` (a bare name or an alias), or undefined. */
export function iconDrawing(name: string): IconDrawing | undefined {
  const own = ownName(name)
  if (!own) return undefined
  const icon = lucide.icons[own]!
  return { body: icon.body, viewBox: `0 0 ${icon.width ?? width} ${icon.height ?? height}` }
}

/** Whether the set has the icon `name`: validate()'s `icons`. */
export const hasIcon = (name: string): boolean => ownName(name) !== undefined
