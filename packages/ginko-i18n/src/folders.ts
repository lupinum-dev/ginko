import { existsSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

/** The same shape as `MessageSource` (module.ts). */
interface Source { namespace: string, dir: string }

/**
 * The library sources plus one per folder in the app's `i18n/` (`i18n/site/en.json` is read as `site.*`), so shared
 * components find their texts with `useI18n('site')`. They rank with the libraries, below the app's own
 * `i18n/<code>.json`, which still wins per key. A folder registered twice (a site that still has its own copy of the
 * old `modules/feature-messages.ts`) is kept once.
 */
export function withAppFolders(appRoot: string, libraries: Source[]): Source[] {
  const root = resolve(appRoot, 'i18n')
  const folders = existsSync(root) ? readdirSync(root).filter(name => statSync(resolve(root, name)).isDirectory()) : []
  const seen = new Set<string>()
  return [...libraries, ...folders.map(namespace => ({ namespace, dir: resolve(root, namespace) }))].filter((source) => {
    const id = `${source.namespace}\0${resolve(source.dir)}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}
