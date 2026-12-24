// The icon set of `format: 'icon'` texts (Lucide), the one server module that imports it: the name check of a save, the
// drawings a bundle carries (`withIcons`) and the Studio picker's search. The Studio and the sites never load the set.
import { icons as lucide } from '@iconify-json/lucide'
import { iconLookup, type IconDrawing } from '@lupinum/ginko/internal'

/** The drawing of the icon `name` (a bare name or an alias), or undefined. */
export const iconDrawing = iconLookup(lucide)

/** Whether the set has the icon `name`: validate()'s `icons`. */
export const hasIcon = (name: string): boolean => iconDrawing(name) !== undefined

/**
 * The names the picker lists: the icons the set does not hide (an old name stays valid for stored values, unlisted),
 * and the aliases of those icons. Built on the first search, so a save, which loads this module too, does not pay for it.
 */
let names: { listed: string[]; aliases: Array<readonly [string, string]> } | undefined
function pickerNames() {
  if (names) return names
  const listed = Object.keys(lucide.icons).filter((name) => !lucide.icons[name]!.hidden).sort()
  const shown = new Set(listed)
  const aliases = Object.entries(lucide.aliases ?? {}).map(([alias, { parent }]) => [alias, parent] as const).filter(([, parent]) => shown.has(parent))
  return (names = { listed, aliases })
}

/**
 * The picker's search: a name matches when it holds every typed word; an alias matches and gives its icon's own name.
 * Names that start with the text come first, then the rest, each by alphabet. An empty text lists the first names by
 * alphabet, so the owner sees what the list is. At most `limit` drawings; `total` counts every match.
 */
export function findIcons(text: string, limit: number): { total: number; items: Array<{ name: string } & IconDrawing> } {
  const words = text.toLowerCase().trim().split(/[\s-]+/).filter(Boolean)
  const { listed, aliases } = pickerNames()
  const holds = (name: string) => words.every((word) => name.includes(word))
  const found = new Set(listed.filter(holds))
  for (const [alias, parent] of aliases) if (holds(alias)) found.add(parent)
  const start = words.join('-')
  const sorted = [...found].sort((a, b) => Number(b.startsWith(start)) - Number(a.startsWith(start)) || (a < b ? -1 : a > b ? 1 : 0))
  return { total: sorted.length, items: sorted.slice(0, limit).map((name) => ({ name, ...iconDrawing(name)! })) }
}
