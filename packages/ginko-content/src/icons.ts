// The icon set of `format: 'icon'` texts on a file site: `@iconify-json/lucide` when the site has it installed. With it,
// the reader checks each name against the set and the bundles carry the drawings; without it, only the form is checked.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { iconLookup, type IconDrawing, type IconSetData } from '@lupinum/ginko/internal'

/**
 * The drawing of an icon by name, read from the set installed for `root` (the site's folder): its `node_modules`, or
 * that of a folder above it (a workspace). Undefined without one. Not Node's resolver: it also follows `NODE_PATH`,
 * which pnpm sets for every script, so a set the site never installed would count.
 */
export function installedIcons(root: string): ((name: string) => IconDrawing | undefined) | undefined {
  for (let dir = root; ; dir = dirname(dir)) {
    const path = join(dir, 'node_modules', '@iconify-json', 'lucide', 'icons.json')
    if (existsSync(path)) return iconLookup(JSON.parse(readFileSync(path, 'utf8')) as IconSetData)
    if (dirname(dir) === dir) return undefined
  }
}
