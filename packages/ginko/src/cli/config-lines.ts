// Writes and removes the lines of a feature in ginko.config.ts as text, for the form every template and `npm create
// ginko` write: `export default defineSite({` with the top-level keys at two spaces, and `pages`, `entries`, `feeds` and
// `bricks` as blocks of one line per key at four spaces (D187). A config in another form is not touched: the caller prints
// the lines with their place instead. No parser: what this file cannot find in that form it reports, it does not guess.
import type { Address } from './features.ts'

export type Block = 'pages' | 'entries' | 'feeds' | 'bricks'
/** The blocks in the order a new one is placed: before `bricks`, so the bricks stay last as in the templates. */
const NEW_BLOCKS: Block[] = ['pages', 'entries', 'feeds']

/** What one feature writes: per module the names to import, per block the lines (without indentation). */
export interface ConfigLines {
  imports: Record<string, string[]>
  blocks: Partial<Record<Block, string[]>>
}

/** A JS string literal in the templates' quoting. */
const quote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

/**
 * The line of one address for the site's locales: one string when every locale has the same address, else a map in
 * locale order. A locale the manifest has no address for gets the `en` one and is returned in `untranslated`.
 */
export function addressLine(key: string, address: Address, locales: readonly string[]): { line: string; untranslated: string[] } {
  if (typeof address === 'string') return { line: `${key}: ${quote(address)},`, untranslated: [] }
  const fallback = address.en ?? Object.values(address)[0]!
  const untranslated = locales.filter((locale) => address[locale] === undefined)
  const paths = locales.map((locale) => [locale, address[locale] ?? fallback] as const)
  if (paths.every(([, path]) => path === paths[0]![1])) return { line: `${key}: ${quote(paths[0]![1])},`, untranslated }
  return { line: `${key}: { ${paths.map(([locale, path]) => `${/^[a-z]+$/.test(locale) ? locale : quote(locale)}: ${quote(path)}`).join(', ')} },`, untranslated }
}

/**
 * A config line in one form for comparing: an address map whose paths are all the same is that one path
 * (`menu: { en: '/menu' },` is `menu: '/menu',`), and a map's entries are in the order of their language codes.
 * create-ginko's language pruning leaves such maps in the template's order; `add` writes the site's order.
 */
export function canonicalLine(line: string): string {
  const map = /^([\w$]+): \{ (.*) \},$/.exec(line)
  if (!map) return line
  const found = [...map[2]!.matchAll(/(?:^|, )([a-z]+|'[^']+'): ('(?:[^'\\]|\\.)*')/g)]
  // Only a map of plain `locale: 'path'` entries; anything else is compared as written.
  if (!found.length || found.map((entry) => entry[0]).join('') !== map[2]) return line
  const entries = found.map((entry) => [entry[1]!, entry[2]!] as const)
  if (entries.every(([, path]) => path === entries[0]![1])) return `${map[1]}: ${entries[0]![1]},`
  return `${map[1]}: { ${entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([locale, path]) => `${locale}: ${path}`).join(', ')} },`
}

/** The import line `add` notes for these names; `remove` takes the names out of the module's import again. */
export const importLine = (module: string, names: readonly string[]) => `import { ${names.join(', ')} } from ${quote(module)}`

const IMPORT = /^import \{ ([^}]*) \} from '([^']+)'$/
const isOpen = (line: string, block: Block) => line === `  ${block}: {`
const isClose = (line: string) => /^ {2}\},?$/.test(line)
const isComment = (line: string) => /^\s*\/\//.test(line)

/** The line indexes of a block's opening and closing line, or undefined when it is not there in the form. */
function findBlock(lines: string[], block: Block): { open: number; close: number } | undefined {
  const open = lines.findIndex((line) => isOpen(line, block))
  if (open < 0) return undefined
  const close = lines.findIndex((line, i) => i > open && isClose(line))
  return close < 0 ? undefined : { open, close }
}

/**
 * The expression of a brick's line in the `bricks` block as written (`people()` for `people: people(),`, the key for the
 * shorthand `people,`), or undefined when the config has no `bricks` block in the form or no line for the key.
 */
export function brickExpression(text: string, key: string): string | undefined {
  const lines = text.split('\n')
  const found = findBlock(lines, 'bricks')
  if (!found) return undefined
  for (const line of lines.slice(found.open + 1, found.close)) {
    if (line.trim() === `${key},`) return key
    const match = new RegExp(`^ {4}${key}:\\s*(.*?),?\\s*$`).exec(line)
    if (match) return match[1]
  }
  return undefined
}

/** Why the config is not in the form (the end of "ginko.config.ts was not changed, because …"), or undefined when it is. */
function formProblem(lines: string[]): string | undefined {
  if (!lines.some((line) => /^export default defineSite\(\{\s*$/.test(line))) return 'it has no line `export default defineSite({`'
  if (!findBlock(lines, 'bricks')) return 'it has no `bricks: {` block in the form ginko add can write'
  return undefined
}

/**
 * The config with these lines in it. A key that is already in its block is left as it is and returned in `present`.
 * `unplaced`: why the config is not in the form; then `text` is unchanged and nothing was written.
 */
export function placeLines(text: string, add: ConfigLines): { text: string; written: string[]; present: string[]; unplaced?: string } {
  const lines = text.split('\n')
  const problem = formProblem(lines)
  if (problem) return { text, written: [], present: [], unplaced: problem }
  const written: string[] = []
  const present: string[] = []
  for (const block of [...NEW_BLOCKS, 'bricks'] as Block[]) {
    const wanted = add.blocks[block] ?? []
    if (!wanted.length) continue
    let found = findBlock(lines, block)
    const keyOf = (line: string) => /^\s*([\w$]+)\s*[:,]/.exec(line)?.[1]
    if (found) {
      const keys = new Set(lines.slice(found.open + 1, found.close).map(keyOf).filter(Boolean))
      const fresh = wanted.filter((line) => !keys.has(keyOf(line)))
      present.push(...wanted.filter((line) => keys.has(keyOf(line))))
      if (!fresh.length) continue
      // The last line with a value must end with a comma (or be the opening line), or the new line would break the object.
      const last = lines.slice(found.open, found.close).filter((line) => line.trim() && !isComment(line)).at(-1)!
      if (!/[,{]\s*$/.test(last)) return { text, written: [], present: [], unplaced: `the last line of its \`${block}: {\` block does not end with a comma` }
      lines.splice(found.close, 0, ...fresh.map((line) => `    ${line}`))
      written.push(...fresh)
    } else {
      found = findBlock(lines, 'bricks')!
      lines.splice(found.open, 0, `  ${block}: {`, ...wanted.map((line) => `    ${line}`), '  },')
      written.push(...wanted)
    }
  }
  for (const [module, names] of Object.entries(add.imports)) {
    const at = lines.findIndex((line) => IMPORT.exec(line)?.[2] === module)
    if (at >= 0) {
      const have = IMPORT.exec(lines[at]!)![1]!.split(',').map((name) => name.trim()).filter(Boolean)
      const fresh = names.filter((name) => !have.includes(name))
      if (!fresh.length) continue
      const all = [...have, ...fresh]
      // Keep the order a site chose; sort when it was sorted (as in the templates).
      const sorted = have.every((name, i) => i === 0 || have[i - 1]! <= name)
      lines[at] = importLine(module, sorted ? all.sort() : all)
      written.push(importLine(module, fresh))
    } else {
      // After the last import; a relative module (a brick the feature brings) after the package imports.
      const last = lines.reduce((found, line, i) => (/^import .* from '[^']+'$/.test(line) || /^\} from '[^']+'$/.test(line) ? i : found), -1)
      lines.splice(last + 1, 0, importLine(module, names))
      written.push(importLine(module, names))
    }
  }
  return { text: lines.join('\n'), written, present }
}

/**
 * The config without the lines `add` noted. A block line goes when a line of the config is that line (indentation
 * aside); an import line takes its names out of the module's import when nothing else in the config names them.
 * `missing`: noted lines not found as written (changed or already gone); they stay for the owner to remove.
 */
export function removeLines(text: string, noted: readonly string[]): { text: string; removed: string[]; missing: string[] } {
  let lines = text.split('\n')
  const removed: string[] = []
  const missing: string[] = []
  const isEmpty = (block: Block) => { const found = findBlock(lines, block); return found !== undefined && found.close === found.open + 1 }
  const emptyBefore = new Set(NEW_BLOCKS.filter(isEmpty))
  for (const line of noted.filter((l) => !IMPORT.test(l))) {
    const at = lines.findIndex((l) => l.trim() === line)
    if (at < 0) { missing.push(line); continue }
    lines.splice(at, 1)
    removed.push(line)
  }
  // A block that this removal left empty goes too (`add` made it when the config had none); one empty before stays.
  for (const block of NEW_BLOCKS) {
    if (!isEmpty(block) || emptyBefore.has(block)) continue
    const { open } = findBlock(lines, block)!
    lines.splice(open, 2)
  }
  for (const line of noted.filter((l) => IMPORT.test(l))) {
    const [, list, module] = IMPORT.exec(line)!
    const at = lines.findIndex((l) => IMPORT.exec(l)?.[2] === module)
    const names = list!.split(',').map((n) => n.trim())
    if (at < 0) { missing.push(line); continue }
    const rest = lines.filter((_, i) => i !== at).join('\n')
    const unused = names.filter((name) => !new RegExp(`\\b${name}\\b`).test(rest))
    if (!unused.length) continue
    const kept = IMPORT.exec(lines[at]!)![1]!.split(',').map((n) => n.trim()).filter((n) => n && !unused.includes(n))
    lines = kept.length ? lines.map((l, i) => (i === at ? importLine(module!, kept) : l)) : lines.filter((_, i) => i !== at)
    removed.push(importLine(module!, unused))
  }
  return { text: lines.join('\n'), removed, missing }
}
