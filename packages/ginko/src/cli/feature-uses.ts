// The uses `ginko remove` looks for before it deletes a feature's files (ruling J): a file that stays and uses a file that
// would go would leave a site that no longer builds. Static, no build: the three kinds of use that the templates have
// (measured in checkpoint 6): a component by its tag, a file by its import path, an auto-imported composable or util by
// its name. Markdown content had none, so no matcher reads it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

export interface FeatureUse {
  /** The file that stays and uses `of`. */
  file: string
  /** What it uses, as the refusal prints it: `<BlockFaq>`, `~/composables/useBlog` or `useHours`. */
  what: string
  /** The file remove would delete. */
  of: string
}

const SKIP = new Set(['node_modules', '.nuxt', '.output', '.data', '.git', '.vercel', 'dist'])
const CODE = /\.(?:vue|[cm]?[jt]sx?)$/

function walk(root: string, dir = root, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const path = join(dir, name)
    const stat = statSync(path, { throwIfNoEntry: false })
    if (stat?.isDirectory()) walk(root, path, out)
    else if (stat?.isFile() && CODE.test(name)) out.push(relative(root, path))
  }
  return out
}

/** `block` → `Block`, `accordion-item` → `AccordionItem`. */
const pascal = (word: string) => word.split(/[-_.]/).filter(Boolean).map((part) => part[0]!.toUpperCase() + part.slice(1)).join('')
const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

/**
 * The folders under app/components that the site registers without their path in the name: shadcn's `componentDir`
 * with its `prefix`, and a `components` entry with `pathPrefix: false`. Read from the text of nuxt.config.ts.
 */
function flatDirs(root: string): { dir: string; prefix: string }[] {
  const path = join(root, 'nuxt.config.ts')
  if (!existsSync(path)) return []
  const text = readFileSync(path, 'utf8')
  const dirs: { dir: string; prefix: string }[] = []
  for (const [object] of text.matchAll(/\{[^{}]*\}/g)) {
    const dir = /componentDir:\s*['"]([^'"]+)['"]/.exec(object)?.[1] ?? (/pathPrefix:\s*false/.test(object) ? /path:\s*['"]([^'"]+)['"]/.exec(object)?.[1] : undefined)
    if (dir) dirs.push({ dir: dir.replace(/^\.\//, '').replace(/^~\//, 'app/').replace(/\/$/, ''), prefix: /prefix:\s*['"]([^'"]*)['"]/.exec(object)?.[1] ?? '' })
  }
  return dirs
}

/**
 * The names Nuxt registers for a component file: the path name with the folders the file name already starts with
 * dropped (`event/EventCard.vue` is `EventCard`, `block/Faq.vue` is `BlockFaq`), or the bare file name in a flat folder.
 */
export function componentNames(file: string, flat: readonly { dir: string; prefix: string }[]): string[] {
  const names = new Set<string>()
  for (const { dir, prefix } of flat) if (file.startsWith(`${dir}/`)) names.add(prefix + pascal(file.split('/').at(-1)!.replace(/\.vue$/, '')))
  const parts = file.replace(/^app\/components\//, '').replace(/\.vue$/, '').split('/').map(pascal)
  const base = parts.pop()!
  const own = base === 'Index' ? '' : base
  let name = parts.join('') + own
  for (let k = parts.length; k > 0; k--) {
    if (own.startsWith(parts.slice(-k).join(''))) { name = parts.slice(0, -k).join('') + own; break }
  }
  if (name) names.add(name)
  return [...names]
}

/** The file an import path names, when it is one of `files`: `~/` and `@/` are app/, `~~/` and `@@/` the site, `./` the file's folder. */
function importTarget(spec: string, from: string, files: ReadonlySet<string>): string | undefined {
  const base = /^[~@]\//.test(spec) ? join('app', spec.slice(2)) : /^(?:~~|@@)\//.test(spec) ? spec.slice(3) : spec.startsWith('.') ? relative('.', join(dirname(from), spec)) : undefined
  if (base === undefined) return undefined
  return [base, `${base}.ts`, `${base}.js`, `${base}.vue`, `${base}/index.ts`, `${base}/index.js`].find((candidate) => files.has(candidate))
}

/** The names an auto-imported file exports (Nuxt scans app/composables and app/utils). */
function exportedNames(text: string): string[] {
  const names = [...text.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/g)].map((m) => m[1]!)
  for (const [, list] of text.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of list!.split(',')) names.push(part.trim().split(/\s+as\s+/).at(-1)!)
  return names.filter(Boolean)
}

/**
 * Every link (`$pages.donate`) in the content of another brick to an entry of a brick that remove takes out of the config:
 * ginko check refuses a link to an entry that no brick has (found by the remove probe: `remove pages` on nonprofit). The
 * folder of the brick itself stays unread once its brick is gone, so links inside it are no use.
 */
export function linksToBricks(root: string, bricks: readonly string[]): FeatureUse[] {
  const dir = join(root, 'content')
  if (!bricks.length || !existsSync(dir)) return []
  const uses: FeatureUse[] = []
  const files = readdirSync(dir, { recursive: true }).map(String).filter((file) => /\.(?:md|ya?ml|json|csv)$/.test(file)).sort()
  for (const file of files) {
    if (bricks.some((brick) => file === brick || file.startsWith(`${brick}/`) || file.startsWith(`${brick}.`))) continue
    const text = readFileSync(join(dir, file), 'utf8')
    const seen = new Set<string>()
    for (const brick of bricks) {
      for (const [link] of text.matchAll(new RegExp(`\\$${brick}\\.[\\w-]+`, 'g'))) {
        if (seen.has(link)) continue
        seen.add(link)
        uses.push({ file: `content/${file}`, what: link, of: `an entry of the brick “${brick}”, which remove takes out of ginko.config.ts` })
      }
    }
  }
  return uses
}

/**
 * Every use, in a file that stays, of a file in `deleted`. A file that stays is every code file of the site outside
 * node_modules and build output that is not deleted, except ginko.config.ts: remove edits that one itself and names
 * what it cannot take out there as a Left line.
 */
export function usesOfDeleted(root: string, deleted: readonly string[]): FeatureUse[] {
  const gone = new Set(deleted)
  const flat = flatDirs(root)
  const components = deleted.filter((file) => /^app\/components\/.*\.vue$/.test(file)).flatMap((of) => componentNames(of, flat).map((name) => ({ name, of })))
  const autoImports = deleted.filter((file) => /^app\/(?:composables|utils)\/[^/]+\.[jt]s$|^app\/(?:composables|utils)\/[^/]+\/index\.[jt]s$/.test(file)).flatMap((of) => exportedNames(readFileSync(join(root, of), 'utf8')).map((name) => ({ name, of })))
  const uses: FeatureUse[] = []
  for (const file of walk(root)) {
    if (gone.has(file) || file === 'ginko.config.ts') continue
    const text = readFileSync(join(root, file), 'utf8')
    const found = new Map<string, FeatureUse>()
    const add = (what: string, of: string) => { if (!found.has(what)) found.set(what, { file, what, of }) }
    for (const { name, of } of components) {
      if (new RegExp(`<(?:Lazy)?${name}(?=[\\s/>])|<(?:lazy-)?${kebab(name)}(?=[\\s/>])`).test(text)) add(`<${name}>`, of)
    }
    for (const [, spec] of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      const of = importTarget(spec!, file, gone)
      if (of) add(spec!, of)
    }
    // A name counts outside import lines, comments and quoted paths (`import.meta.glob('…/useSessions.ts')` is an
    // optional use), as a word that is not a property (`a.useHours`), unless the file declares it. Double quotes stay:
    // a template's attribute (`:label="plusDays(1)"`) is code.
    const code = text.split('\n').filter((line) => !/^\s*import\b/.test(line)).join('\n')
      .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<![:\w])\/\/.*$/gm, '')
      .replace(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, "''")
    // A name the file imports itself from a module that stays is that module's, not the auto-import (`plusDays` of date-fns).
    const imported = new Set<string>()
    for (const [, clause, spec] of text.matchAll(/\bimport\s+(?:type\s+)?([\w$\s{},*]+?)\s+from\s*['"]([^'"]+)['"]/g)) {
      if (importTarget(spec!, file, gone)) continue
      for (const part of clause!.replace(/[{}]/g, ',').split(',')) { const local = part.trim().split(/\s+as\s+/).at(-1)?.trim(); if (local) imported.add(local) }
    }
    for (const { name, of } of autoImports) {
      if (imported.has(name)) continue
      const word = name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
      if (new RegExp(`(?:^|[^\\w$.])${word}(?![\\w$])`).test(code) && !new RegExp(`\\b(?:function|const|let|var|class)\\s+${word}(?![\\w$])`).test(code)) add(name, of)
    }
    uses.push(...found.values())
  }
  return uses
}
