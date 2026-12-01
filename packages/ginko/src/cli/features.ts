// The features `ginko add | remove | update` work with (spec 5.10): pages, components and texts that show a brick, each
// described by `feature.json`. In the monorepo they live in templates/_features/<name>/ and `pnpm templates sync` copies
// them into the templates; the published package carries the same folders in `features/` (built at prepack).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** An address: the same in every language, or one per language. */
export type Address = string | Record<string, string>

/** `templates/_features/<name>/feature.json`. */
export interface FeatureManifest {
  /** One line for `ginko add` without a name. */
  summary: string
  /** False for the design base (`ui`, `site`) and the docs layer's rules: they come with a template, not through `add`. */
  addable?: false
  /** Features this one needs; `add` adds the missing ones first. */
  needs: string[]
  /** Paths relative to the feature folder, copied to the same path in the site. */
  files: string[]
  /** Module → the names `ginko.config.ts` imports from it (`./app/bricks/pages.ts` for a brick the feature brings). */
  imports: Record<string, string[]>
  /** Brick key → the expression after `<key>: ` (the key alone for a shorthand line). */
  bricks: Record<string, string>
  pages: Record<string, Address>
  entries: Record<string, Address>
  feeds: Record<string, Address>
  /** Top-level keys of `ginko.config.ts` the feature needs (`currency`, `timeZone`, `country`). */
  keys: string[]
  /** npm packages the site needs for the imports. */
  dependencies: string[]
  /** What `add` cannot write, as sentences for the site's owner. */
  leftForYou: string[]
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isAddress = (value: unknown) => typeof value === 'string' || (isRecord(value) && Object.values(value).every((v) => typeof v === 'string'))

/** Reads and checks one manifest; throws with the file and the field when it is not in the shape above. */
export function readManifest(dir: string, name: string): FeatureManifest {
  const file = join(dir, name, 'feature.json')
  const m = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  const wrong = (field: string) => new Error(`${file}: "${field}" is not in the shape of a feature manifest`)
  if (typeof m.summary !== 'string') throw wrong('summary')
  if (m.addable !== undefined && m.addable !== false) throw wrong('addable')
  for (const field of ['needs', 'files', 'keys', 'dependencies', 'leftForYou']) if (!isStrings(m[field])) throw wrong(field)
  if (!isRecord(m.imports) || !Object.values(m.imports).every(isStrings)) throw wrong('imports')
  if (!isRecord(m.bricks) || !Object.values(m.bricks).every((v) => typeof v === 'string')) throw wrong('bricks')
  for (const field of ['pages', 'entries', 'feeds']) if (!isRecord(m[field]) || !Object.values(m[field]).every(isAddress)) throw wrong(field)
  return m as unknown as FeatureManifest
}

/**
 * The features folder of this copy of @lupinum/ginko: in the monorepo the sources (templates/_features), so a change
 * needs no build; in an installed package `features/` beside `dist/`. Found from the package root, because the bundler
 * may put this code into a shared chunk anywhere under `dist/`.
 */
export function featuresDir(from: string = fileURLToPath(import.meta.url)): string {
  let dir = dirname(from)
  while (!isPackageRoot(dir)) {
    if (dirname(dir) === dir) throw new Error(`No package.json of @lupinum/ginko above ${from}`)
    dir = dirname(dir)
  }
  const sources = join(dir, '../../templates/_features')
  return existsSync(sources) ? sources : join(dir, 'features')
}

function isPackageRoot(dir: string): boolean {
  try { return (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string }).name === '@lupinum/ginko' } catch { return false }
}

/** Every feature of a features folder by name, sorted. */
export function readFeatures(dir: string): Map<string, FeatureManifest> {
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => existsSync(join(dir, name, 'feature.json'))).sort() : []
  return new Map(names.map((name) => [name, readManifest(dir, name)]))
}
