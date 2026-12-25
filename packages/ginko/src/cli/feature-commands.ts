// `ginko add | remove | update` (spec 5.10, D187): a feature's files copied into the site, its lines written into
// ginko.config.ts, and a note of both in ginko.features.json beside the config. They write inside the repository only, so
// none asks for --yes. Text for a person on stderr (`log`), the summary in the JSON line (run.ts).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { addressLine, brickExpression, canonicalLine, hasDirectKey, importLine, lineEndProblem, placeLines, presentLines, relativeImports, removeLines, type Block, type ConfigLines } from './config-lines.ts'
import { contentLocale, isSitePath, type FeatureManifest } from './features.ts'
import { pruneLabels } from '../../../create-ginko/locale-labels.mjs'
import { linksToBricks, usesOfDeleted, type FeatureUse } from './feature-uses.ts'
import { CliError } from './model.ts'

export const NOTE = 'ginko.features.json'

/** One feature in ginko.features.json: the version `add` (or `update --merged`) took it from, the sha256 of each feature
 *  file it wrote (the feature's bytes, not the site's later ones), and the config lines it wrote. */
export interface NotedFeature {
  version: string
  files: Record<string, string>
  config: string[]
  /** The packages add wrote into package.json for it, which remove may take out again. A note without the field (older
   *  notes, a template's note) means every package stays: the site had it, or nobody knows who wrote it. */
  dependencies?: string[]
}
export type FeatureNote = Record<string, NotedFeature>

/** One line of "Left for you". `blocking`: the site does not load or build until the owner does it (exit 1, ruling I). */
interface Left { text: string; blocking?: boolean }
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export interface SiteInput {
  /** The folder of ginko.config.ts. */
  root: string
  configPath: string
  locales: readonly string[]
  features: Map<string, FeatureManifest>
  featuresDir: string
  /** The installed version of @lupinum/ginko: the features' version. */
  version: string
  log: (line: string) => void
}

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')

/** The key of a config line as add writes it (`events` of `events: events(),` and of `events,`). */
export const lineKey = (line: string) => /^([\w$]+)\s*[:,]/.exec(line)?.[1]

export function readNote(root: string): FeatureNote {
  const path = join(root, NOTE)
  if (!existsSync(path)) return {}
  const note: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!isRecord(note)) throw new CliError(`${NOTE}: it is not an object of features.`, 'INVALID')
  for (const [name, f] of Object.entries(note)) {
    const wrong = (what: string) => new CliError(`${NOTE}: the feature “${name}” ${what}.`, 'INVALID')
    if (!isRecord(f) || typeof f.version !== 'string' || !Array.isArray(f.config) || !f.config.every((line) => typeof line === 'string')) throw wrong('is not in the shape add writes (version, files, config)')
    if (!isRecord(f.files)) throw wrong('has “files” that is not an object of paths and hashes')
    for (const [file, hash] of Object.entries(f.files)) {
      if (typeof hash !== 'string') throw wrong(`has the entry “${file}” in “files” without a hash`)
      if (!isSitePath(file)) throw wrong(`has the entry “${file}” in “files”, which is not a path inside the site (absolute, or with a .. part)`)
    }
    if (f.dependencies !== undefined && !(Array.isArray(f.dependencies) && f.dependencies.every((dep) => typeof dep === 'string'))) throw wrong('has “dependencies” that is not a list of package names')
  }
  return note as FeatureNote
}

/** Features and paths sorted, two-space JSON, so a note changes only where the site changed. */
export function noteText(note: FeatureNote): string {
  const sorted = Object.fromEntries(Object.keys(note).sort().map((name) => {
    const f = note[name]!
    return [name, { version: f.version, files: Object.fromEntries(Object.keys(f.files).sort().map((path) => [path, f.files[path]!])), config: f.config, ...(f.dependencies?.length ? { dependencies: f.dependencies } : {}) }]
  }))
  return `${JSON.stringify(sorted, null, 2)}\n`
}

/**
 * A feature file as a site with these locales gets it: npm create ginko cuts the labels of app/bricks to the site's
 * languages, so add writes and update compares the same cut bytes (one function, bundled from create-ginko).
 */
function featureBytes(featuresDir: string, name: string, file: string, locales: readonly string[]): Buffer {
  const bytes = readFileSync(join(featuresDir, name, file))
  return /^app\/bricks\/.*\.ts$/.test(file) ? Buffer.from(pruneLabels(bytes.toString('utf8'), locales)) : bytes
}

/** The files of a feature a site with these locales gets: texts and content only in its languages. */
export function filesFor(manifest: FeatureManifest, locales: readonly string[]): string[] {
  return manifest.files.filter((file) => { const locale = contentLocale(file); return !locale || locales.includes(locale) })
}

type BrickNeed = { expression: string; has: string; reason: string; by: string }

/** Code without white space, to compare a brick's expression with the form a feature writes or needs. */
const squash = (code: string) => code.replace(/\s+/g, '')

/** The bricks these features need in another form than the feature that brings them writes them (`needsBricks`), by brick key. */
function brickNeeds(features: Map<string, FeatureManifest>, names: readonly string[]): Map<string, BrickNeed> {
  const needs = new Map<string, BrickNeed>()
  for (const name of names) {
    for (const [brick, need] of Object.entries(features.get(name)?.needsBricks ?? {})) if (!needs.has(brick)) needs.set(brick, { ...need, by: name })
  }
  return needs
}

/**
 * The config lines a feature writes for these locales, and the addresses that fell back to `en`. A brick in `needs` is
 * written in the form another feature of the site needs (`people({ pages: true })` for sessions).
 */
export function linesFor(manifest: FeatureManifest, locales: readonly string[], needs: ReadonlyMap<string, BrickNeed> = new Map()): { lines: ConfigLines; untranslated: string[] } {
  const untranslated: string[] = []
  const blocks: ConfigLines['blocks'] = {}
  for (const block of ['pages', 'entries', 'feeds'] as const) {
    for (const [key, address] of Object.entries(manifest[block])) {
      const { line, untranslated: missing } = addressLine(key, address, locales)
      ;(blocks[block] ??= []).push(line)
      if (missing.length) untranslated.push(key)
    }
  }
  for (const [key, own] of Object.entries(manifest.bricks)) {
    const expression = needs.get(key)?.expression ?? own
    ;(blocks.bricks ??= []).push(expression === key ? `${key},` : `${key}: ${expression},`)
  }
  return { lines: { imports: manifest.imports, blocks }, untranslated }
}

/**
 * The note of a site made from a template (create-ginko's build): each of its features as `add` would have noted it,
 * with the hashes of the feature files and the config lines `add` would write. So remove and update work from day one;
 * a line the template wrote in its own way is one remove reports instead of deleting. `withoutBricks` (the template's
 * package.json): bricks the template does not have although a feature of it brings them, so the note has no line for them.
 */
export function templateNote(features: Map<string, FeatureManifest>, featuresDir: string, names: readonly string[], locales: readonly string[], version: string, withoutBricks: readonly string[] = []): FeatureNote {
  const needs = brickNeeds(features, names)
  return Object.fromEntries(names.map((name) => {
    const manifest = features.get(name)
    if (!manifest) throw new Error(`The template names the feature “${name}”, which has no feature.json.`)
    const { lines } = linesFor(manifest, locales, needs)
    const bricks = lines.blocks.bricks?.filter((line) => !withoutBricks.includes(lineKey(line) ?? ''))
    const config = allLines({ ...lines, blocks: { ...lines.blocks, ...(bricks ? { bricks } : {}) } })
    return [name, { version, files: Object.fromEntries(filesFor(manifest, locales).map((file) => [file, sha256(readFileSync(join(featuresDir, name, file)))])), config }]
  }))
}

/** add, remove and update --merged leave a config with Windows line ends alone and write nothing (ruling G). */
function refuseLineEnds(configText: string, log: (line: string) => void): void {
  const problem = lineEndProblem(configText)
  if (!problem) return
  log('Nothing was written.')
  throw new CliError(`ginko.config.ts was not changed, because ${problem}.`, 'INVALID')
}

/** The command a site installs with, from its lockfile; in a monorepo that file lies in a folder above. */
export function installCommand(root: string): string {
  if (existsSync(join(root, 'pnpm-lock.yaml'))) return 'pnpm install'
  if (existsSync(join(root, 'yarn.lock'))) return 'yarn install'
  if (existsSync(join(root, 'bun.lock')) || existsSync(join(root, 'bun.lockb'))) return 'bun install'
  const parent = dirname(root)
  return parent === root || existsSync(join(root, 'package-lock.json')) ? 'npm install' : installCommand(parent)
}

const BLOCK_NAMES: Block[] = ['pages', 'entries', 'feeds', 'bricks']
const PRINT_ORDER = ['at the top', 'in bricks', 'in pages', 'in entries', 'in feeds']

/** Config lines as add and remove print them: each with its place (`events:` alone is three lines), imports first, then bricks, pages, entries, feeds. */
function placed(lines: readonly string[], blocks: ConfigLines['blocks']): string[] {
  const placeOf = (line: string) => (line.startsWith('import ') ? 'at the top' : `in ${BLOCK_NAMES.find((block) => blocks[block]?.includes(line)) ?? 'the config'}`)
  const rank = (place: string) => { const i = PRINT_ORDER.indexOf(place); return i < 0 ? PRINT_ORDER.length : i }
  return lines.map((line) => ({ line, place: placeOf(line) })).sort((a, b) => rank(a.place) - rank(b.place)).map(({ line, place }) => `${place}: ${line}`)
}

/** Every line a feature writes, imports first (the note keeps them in this order). */
const allLines = (lines: ConfigLines) => [...Object.entries(lines.imports).map(([module, names]) => importLine(module, names)), ...BLOCK_NAMES.flatMap((block) => lines.blocks[block] ?? [])]

function manifestOf(input: SiteInput, name: string): FeatureManifest {
  const manifest = input.features.get(name)
  if (!manifest) throw new CliError(`There is no feature “${name}”. ${featureList(input.features)}`, 'USAGE')
  return manifest
}

const featureList = (features: Map<string, FeatureManifest>) => `The features: ${[...features].filter(([, m]) => m.addable !== false).map(([name]) => name).join(', ')}.`

/** `ginko add` without a name: every feature that `add` takes, with its line and whether the site has it. */
export function listFeatures(input: SiteInput, mode: 'add' | 'noted') {
  const note = readNote(input.root)
  if (mode === 'noted') {
    const names = Object.keys(note).sort()
    for (const name of names) input.log(`${name} ${note[name]!.version}`)
    if (!names.length) input.log(`No feature is noted in ${NOTE}.`)
    return { features: names.map((name) => ({ name, version: note[name]!.version })) }
  }
  const rows = [...input.features].filter(([, m]) => m.addable !== false)
  const width = Math.max(...rows.map(([name]) => name.length))
  for (const [name, m] of rows) input.log(`${name.padEnd(width)}  ${m.summary}${note[name] ? ` (added, ${note[name].version})` : ''}`)
  return { features: rows.map(([name, m]) => ({ name, summary: m.summary, ...(note[name] ? { added: note[name].version } : {}) })) }
}

/** The order to add in: each needed feature before the one that needs it, the noted ones left out. */
function addOrder(input: SiteInput, names: string[], note: FeatureNote): { order: string[]; neededBy: Map<string, string> } {
  const order: string[] = []
  const neededBy = new Map<string, string>()
  const visit = (name: string, by?: string) => {
    if (order.includes(name) || note[name]) return
    const manifest = manifestOf(input, name)
    if (manifest.addable === false) {
      throw new CliError(name === 'ui' || name === 'site'
        ? `This site has no “${name}” feature, and add does not bring it: start from a template, npm create ginko <name> -- --template starter.`
        : `The feature “${name}” is not added with ginko add. ${featureList(input.features)}`, 'USAGE')
    }
    for (const need of manifest.needs) visit(need, name)
    if (by && !neededBy.has(name)) neededBy.set(name, by)
    order.push(name)
  }
  for (const name of names) visit(name)
  return { order, neededBy }
}

export function addFeatures(input: SiteInput & { names: string[]; dryRun: boolean }) {
  const { root, log } = input
  const note = readNote(root)
  // Every feature needs the design base, which only a template brings (cut 1 of S4b).
  for (const base of ['ui', 'site']) {
    if (!note[base]) throw new CliError('ginko add needs the features “ui” and “site”, and this site has neither. Start from a template that has them: npm create ginko <name> -- --template starter.', 'USAGE')
  }
  for (const name of input.names) {
    manifestOf(input, name)
    if (note[name]) log(`${name} is added already (${note[name].version}); ginko update ${name} shows what changed in it.`)
  }
  const { order, neededBy } = addOrder(input, input.names, note)
  if (!order.length) return { features: [], files: 0, config: 0 }

  // A brick another feature needs in a form the config does not have (`people()` where sessions needs pages): nothing is
  // written, the owner changes the line knowingly. A missing brick is written in the needed form below.
  const configText = readFileSync(input.configPath, 'utf8')
  refuseLineEnds(configText, log)
  const needs = brickNeeds(input.features, order)
  const changes = [...needs].flatMap(([brick, need]) => {
    const current = brickExpression(configText, brick)
    if (current === undefined || squash(current).includes(squash(need.has))) return []
    const own = [...input.features.values()].find((m) => Object.hasOwn(m.bricks, brick))?.bricks[brick]
    const change = own !== undefined && squash(current) === squash(own)
      ? `change \`${current}\` to \`${need.expression}\``
      : `add \`${need.has}\` to the line \`${brick}: ${current},\` (as in \`${need.expression}\`)`
    return [`${need.by} needs ${need.reason}. In ginko.config.ts ${change}, then run \`ginko add ${input.names.join(' ')}\` again.`]
  })
  if (changes.length) {
    for (const line of changes) log(line)
    log('Nothing was written.')
    return { features: [], files: 0, config: 0, ok: false }
  }

  // Nothing is written when a site file stands where a feature file goes: the site's own file is never overwritten.
  const clashes: string[] = []
  const plans = order.map((name) => {
    const manifest = manifestOf(input, name)
    const files = filesFor(manifest, input.locales).map((file) => {
      const bytes = featureBytes(input.featuresDir, name, file, input.locales)
      const target = join(root, file)
      const same = existsSync(target) && sha256(readFileSync(target)) === sha256(bytes)
      if (existsSync(target) && !same) clashes.push(file)
      return { file, bytes, same }
    })
    return { name, manifest, files }
  })
  if (clashes.length) {
    for (const file of clashes) log(`refused ${file}: the site has its own file there, and add does not overwrite it.`)
    log('Nothing was written. Move or rename those files, then run ginko add again.')
    return { features: [], files: 0, config: 0, refused: clashes, ok: false }
  }

  const presentKeys = new Set([...configText.matchAll(/^ {2}([\w$]+):/gm)].map((m) => m[1]!))
  const pkgPath = join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  const left: string[] = []
  const deps: string[] = []
  let text = configText
  let unplaced: string | undefined
  let written = 0
  for (const { name, manifest, files } of plans) {
    log(`${name} ${input.version}${neededBy.has(name) ? ` (${neededBy.get(name)} needs it)` : ''}`)
    for (const { file, bytes, same } of files) {
      if (same) { log(`  kept ${file} (it is the feature's file already)`); continue }
      log(`  ${input.dryRun ? 'would write' : 'wrote'} ${file}`)
      if (!input.dryRun) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), bytes)
      }
      written++
    }
    const { lines, untranslated } = linesFor(manifest, input.locales, needs)
    const result = unplaced ? undefined : placeLines(text, lines)
    let config: string[]
    if (result && !result.unplaced) {
      text = result.text
      config = result.written
      if (config.length) log(`  ${input.dryRun ? 'would write in' : 'wrote in'} ${input.configPath === join(root, 'ginko.config.ts') ? 'ginko.config.ts' : input.configPath}:`)
      for (const line of placed(config, lines.blocks)) log(`    ${line}`)
      for (const line of result.present) log(`  kept ginko.config.ts: “${/^([\w$]+)/.exec(line)?.[1]}” is there already, add left its line as it is`)
    } else {
      // Not in the form: the lines go into the note anyway, so remove finds them once the owner pasted them.
      unplaced ??= result?.unplaced
      config = allLines(lines)
      left.push(`${name}: ginko.config.ts was not changed, because ${unplaced}. Add these lines by hand:`, ...placed(config, lines.blocks).map((line) => `    ${line}`))
    }
    for (const key of manifest.keys) if (!presentKeys.has(key)) left.push(`${name}: set \`${key}\` in ginko.config.ts.`)
    if (untranslated.length) left.push(`${name}: it has no address in every language for ${untranslated.join(', ')}, so it uses the English one there. Translate them as the guide's page “Translate addresses” shows.`)
    const texts = manifest.files.filter((file) => file.startsWith(`i18n/`))
    const missingTexts = input.locales.filter((locale) => texts.length && !texts.some((file) => contentLocale(file) === locale))
    if (missingTexts.length) left.push(`${name}: it has no texts in ${missingTexts.join(', ')}. Translate ${texts.find((file) => contentLocale(file) === 'en') ?? texts[0]} into those languages.`)
    left.push(...manifest.leftForYou.map((sentence) => `${name}: ${sentence}`))
    // The note keeps the packages this add wrote, so remove takes out only those (ruling D); one the site had stays.
    const own: string[] = []
    for (const dep of manifest.dependencies) {
      if (pkg.dependencies?.[dep] || pkg.devDependencies?.[dep] || deps.includes(dep)) continue
      ;(pkg.dependencies ??= {})[dep] = `^${input.version}`
      deps.push(dep)
      own.push(dep)
    }
    note[name] = { version: input.version, files: Object.fromEntries(files.map(({ file, bytes }) => [file, sha256(bytes)])), config, ...(own.length ? { dependencies: own } : {}) }
  }
  if (deps.length) {
    log(`${input.dryRun ? 'would add to' : 'added to'} package.json: ${deps.map((dep) => `${dep} ^${input.version}`).join(', ')}`)
    log(`Run ${installCommand(root)} now: until then ginko.config.ts does not load.`)
  }
  if (left.length) {
    log('Left for you:')
    for (const line of left) log(line.startsWith('    ') ? line : `  - ${line}`)
  }
  if (input.dryRun) log('Nothing was written (--dry-run).')
  else {
    if (text !== configText) writeFileSync(input.configPath, text)
    if (deps.length) writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)
    writeFileSync(join(root, NOTE), noteText(note))
  }
  return { features: order, files: written, config: order.reduce((n, name) => n + note[name]!.config.length, 0), ...(deps.length ? { dependencies: deps } : {}), ...(left.length ? { leftForYou: left.length } : {}), ...(unplaced ? { ok: false } : {}) }
}

export function removeFeature(input: SiteInput & { name: string; dryRun: boolean }) {
  const { root, log, name } = input
  const note = readNote(root)
  const noted = note[name]
  if (!noted) throw new CliError(`The feature “${name}” is not in ${NOTE}, so remove has nothing to take out.`, 'USAGE')
  const manifest = input.features.get(name)
  // The design base and the docs rules come with the template: remove would take what the pages build on (ruling C).
  if (manifest?.addable === false) throw new CliError(`“${name}” is part of the template, and ginko add could not bring it back, so remove does not take it out.`, 'INVALID')
  const dependents = Object.keys(note).filter((other) => other !== name && input.features.get(other)?.needs.includes(name))
  if (dependents.length) throw new CliError(`${name} is needed by ${dependents.join(' and ')}. Remove ${dependents.length === 1 ? dependents[0] : 'them'} first: ${dependents.map((other) => `ginko remove ${other}`).join(', then ')}.`, 'USAGE')
  const configText = readFileSync(input.configPath, 'utf8')
  refuseLineEnds(configText, log)
  // What happens to each file, decided before anything is written: a file another noted feature lists too (DESIGN.md of
  // ui and docs) stays for that feature, a file that changed since add stays as the owner's, the rest goes.
  const fates = Object.entries(noted.files).filter(([file]) => existsSync(join(root, file))).map(([file, hash]) => {
    const keeper = Object.keys(note).find((other) => other !== name && Object.hasOwn(note[other]!.files, file))
    return { file, keeper, changed: !keeper && sha256(readFileSync(join(root, file))) !== hash }
  })
  const deleted = fates.filter((fate) => !fate.keeper && !fate.changed).map((fate) => fate.file)
  const keptChanged = fates.filter((fate) => fate.changed).map((fate) => fate.file)
  // A file that stays and uses a file that would go leaves a site that does not build (ruling J): refuse, write nothing.
  // The same for content that links to an entry of a brick whose lines remove takes out of the config.
  const bricksGone = Object.keys(manifest?.bricks ?? {}).filter((brick) => noted.config.some((line) => lineKey(line) === brick) && !Object.keys(note).some((other) => other !== name && Object.hasOwn(input.features.get(other)?.bricks ?? {}, brick)))
  const uses = [...usesOfDeleted(root, deleted), ...linksToBricks(root, bricksGone)]
  if (uses.length) {
    const line = (use: FeatureUse) => `${use.file}${keptChanged.includes(use.file) ? ', which you changed, so it stays,' : ''} uses ${use.what} (${use.of}).`
    throw new CliError(uses.length === 1
      ? `${name} was not removed: ${line(uses[0]!)} Take it out there, then run ginko remove ${name} again.`
      : `${name} was not removed:\n${uses.map((use) => `  ${line(use)}`).join('\n')}\nTake each use out there, then run ginko remove ${name} again.`, 'INVALID', { uses })
  }
  const left: Left[] = []
  const verb = input.dryRun ? 'would delete' : 'deleted'
  log(`${name} ${noted.version}`)
  for (const { file, keeper, changed } of fates) {
    if (keeper) log(`  kept ${file}: the feature “${keeper}” has it too`)
    else if (changed) left.push({ text: `${name}: kept ${file}, because it changed since add. It is your file now: delete it or keep it.` })
    else {
      log(`  ${verb} ${file}`)
      if (!input.dryRun) rmSync(join(root, file))
    }
  }
  // Each noted line is looked for in its own block only (ruling A): the block the feature writes it in, when the
  // feature still writes that exact line; else any of the four blocks, still only among their direct lines.
  const blocks = manifest ? linesFor(manifest, input.locales, brickNeeds(input.features, Object.keys(note))).lines.blocks : {}
  const blockOf = (line: string) => BLOCK_NAMES.find((block) => blocks[block]?.includes(line))
  const { text, removed, missing } = removeLines(configText, noted.config, blockOf)
  if (removed.length) log(`  ${input.dryRun ? 'would remove from' : 'removed from'} ginko.config.ts:`)
  for (const line of placed(removed, blocks)) log(`    ${line}`)
  let stays = 0
  for (const line of missing) {
    const key = lineKey(line)
    const own = blockOf(line)
    // Gone already: nothing to report. Changed: the owner takes it out (ruling 5 of S4b). Blocking: the line stays
    // while the feature's files are gone, so the config can point at a brick or page that no longer exists.
    const where = key ? (own ? [own] : BLOCK_NAMES).find((block) => hasDirectKey(text, block, key)) : undefined
    if (!key || !where) continue
    stays++
    // The brick's own line names the brick; its page, entries or feed line names its block (both may stay at once).
    const what = manifest && Object.hasOwn(manifest.bricks, key)
      ? where === 'bricks' ? `still has the brick “${key}”: remove its lines by hand.` : `still has a line for “${key}” in ${where}: remove it by hand.`
      : `still has a line for “${key}” that add did not write as it is now: remove it by hand.`
    left.push({ blocking: true, text: `${name}: ginko.config.ts ${what}` })
  }
  // Backstop of ruling B: an import that stayed although its file is gone would stop the config from loading.
  for (const module of relativeImports(text)) {
    const file = relative(root, resolve(root, module))
    if (deleted.includes(file) || deleted.includes(`${file}.ts`)) left.push({ blocking: true, text: `${name}: ginko.config.ts still imports ${module}, which remove deleted: take out that import and the lines that use it.` })
  }
  // A brick that stays in the form this feature needed (`people({ pages: true })` for sessions): with nothing that shows
  // its pages, ginko check refuses it until the owner changes the line (ruling H).
  const othersNeed = brickNeeds(input.features, Object.keys(note).filter((other) => other !== name))
  for (const [brick, need] of Object.entries(manifest?.needsBricks ?? {})) {
    const current = brickExpression(text, brick)
    if (current === undefined || othersNeed.has(brick) || !squash(current).includes(squash(need.has)) || hasDirectKey(text, 'entries', brick)) continue
    const own = [...input.features.values()].find((m) => Object.hasOwn(m.bricks, brick))?.bricks[brick]
    const change = own !== undefined && squash(current) === squash(need.expression) ? `change \`${current}\` to \`${own === brick ? brick : own}\`` : `take \`${need.has}\` out of the line \`${brick}: ${current},\``
    left.push({ blocking: true, text: `${name}: “${brick}” keeps \`${need.has}\`, but no page shows its entries any more, and ginko check refuses that. In ginko.config.ts ${change}.` })
  }
  // A package goes only when this feature's add wrote it (ruling D), no other noted feature needs it, the config no
  // longer imports it, and no changed file of the feature stays that may import it.
  const pkgPath = join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> }
  const gone: string[] = []
  for (const dep of noted.dependencies ?? []) {
    if (!pkg.dependencies?.[dep]) continue
    if (Object.keys(note).some((other) => other !== name && (input.features.get(other)?.dependencies.includes(dep) || note[other]!.dependencies?.includes(dep)))) continue
    if (new RegExp(`\\bfrom\\s+['"]${dep.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?:/[^'"]*)?['"]`).test(text)) continue
    if (keptChanged.length) { left.push({ text: `${name}: kept ${dep} in package.json, because ${keptChanged.join(', ')} stayed and may use it. Remove it when nothing does.` }); continue }
    gone.push(dep)
  }
  if (gone.length) log(`${input.dryRun ? 'would remove from' : 'removed from'} package.json: ${gone.join(', ')}`)
  if (left.length) {
    log('Left for you:')
    for (const line of left) log(`  - ${line.text}`)
  }
  if (input.dryRun) log('Nothing was deleted (--dry-run).')
  else {
    if (text !== configText) writeFileSync(input.configPath, text)
    if (gone.length) {
      for (const dep of gone) delete pkg.dependencies![dep]
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)
    }
    delete note[name]
    writeFileSync(join(root, NOTE), noteText(note))
  }
  // Exit 1 only for a Left line that keeps the site from loading or building (ruling I): a kept file or package is the
  // owner's now (S4b copy pass, ruling 2).
  const blocking = left.some((line) => line.blocking)
  return { feature: name, deleted: deleted.length, config: removed.length, ...(keptChanged.length ? { kept: keptChanged.length } : {}), ...(stays ? { configLeft: stays } : {}), ...(blocking ? { ok: false } : {}) }
}

/** A plain line diff (`-` the site's line, `+` the feature's), with up to two lines of context around each change. */
export function lineDiff(from: string, to: string): string[] {
  const a = from.split('\n')
  const b = to.split('\n')
  const n = a.length
  const m = b.length
  // Lengths of the longest common subsequence of every suffix pair; the files are small.
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
  const ops: [' ' | '-' | '+', string][] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push([' ', a[i]!]); i++; j++ } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) ops.push(['-', a[i++]!])
    else ops.push(['+', b[j++]!])
  }
  while (i < n) ops.push(['-', a[i++]!])
  while (j < m) ops.push(['+', b[j++]!])
  const near = (k: number) => ops.slice(Math.max(0, k - 2), k + 3).some(([op]) => op !== ' ')
  const out: string[] = []
  let gap = false
  ops.forEach(([op, line], k) => {
    if (op !== ' ' || near(k)) { out.push(`${op} ${line}`); gap = false } else if (!gap) { out.push('  …'); gap = true }
  })
  return out
}

export function updateFeature(input: SiteInput & { name: string; merged: boolean }) {
  const { root, log, name } = input
  const note = readNote(root)
  const noted = note[name]
  if (!noted) throw new CliError(`The feature “${name}” is not in ${NOTE}: ginko add ${name} adds it.`, 'USAGE')
  const manifest = manifestOf(input, name)
  const installed = new Map(filesFor(manifest, input.locales).map((file) => [file, featureBytes(input.featuresDir, name, file, input.locales)]))
  if (input.merged) {
    const configText = readFileSync(input.configPath, 'utf8')
    refuseLineEnds(configText, log)
    const files = Object.fromEntries([...installed].filter(([file]) => existsSync(join(root, file))).map(([file, bytes]) => [file, sha256(bytes)]))
    // The noted lines become the feature's current lines that the config has as written (ruling E), so a later remove
    // takes out what the owner pasted from this version.
    const { lines } = linesFor(manifest, input.locales, brickNeeds(input.features, Object.keys(note)))
    note[name] = { ...noted, version: input.version, files, config: presentLines(configText, lines) }
    writeFileSync(join(root, NOTE), noteText(note))
    log(`${name} ${noted.version} → ${input.version}: noted as merged. From now on, ginko update ${name} compares with ${input.version}.`)
    return { feature: name, version: input.version, merged: true }
  }
  log(`${name} ${noted.version === input.version ? input.version : `${noted.version} → ${input.version}`}`)
  const siteHash = (file: string) => (existsSync(join(root, file)) ? sha256(readFileSync(join(root, file))) : undefined)
  let changed = 0
  let both = 0
  const added: string[] = []
  for (const [file, bytes] of installed) {
    const old = noted.files[file]
    const now = sha256(bytes)
    const site = siteHash(file)
    if (old === undefined) { added.push(file); continue }
    if (old === now) continue
    changed++
    if (site === undefined) { log(`  ${file}: the feature changed it; the site has no such file any more.`); continue }
    if (site === old) log(`  ${file}: the feature changed it, you did not. The change (- your file, + the feature's):`)
    else { both++; log(`  ${file}: the feature changed it, and so did you. This shows your file against the feature's new file (- yours, + the feature's). It cannot tell the feature's change from yours:`) }
    for (const line of lineDiff(readFileSync(join(root, file), 'utf8'), bytes.toString('utf8'))) log(`    ${line}`)
  }
  for (const file of added) log(`  ${file}: new in the feature${existsSync(join(root, file)) ? ' (the site has a file there)' : ''}.`)
  const dropped = Object.keys(noted.files).filter((file) => !installed.has(file))
  for (const file of dropped) log(`  ${file}: the feature no longer has it${existsSync(join(root, file)) ? '; the site still does' : ''}.`)
  const { lines } = linesFor(manifest, input.locales, brickNeeds(input.features, Object.keys(note)))
  const now = allLines(lines)
  const notedLines = new Set(noted.config.map(canonicalLine))
  const configNew = now.filter((line) => !notedLines.has(canonicalLine(line)) && !line.startsWith('import '))
  for (const line of configNew) log(`  ginko.config.ts: the feature now writes ${line}`)
  const nothing = !changed && !added.length && !dropped.length && !configNew.length
  if (nothing) log('  Nothing to do: the feature has not changed since you added or merged it.')
  else {
    log(`  The feature's files are in node_modules/@lupinum/ginko/features/${name}/.`)
    log(`  When you have merged the changes, run ginko update ${name} --merged.`)
  }
  return { feature: name, version: { noted: noted.version, installed: input.version }, changed, ...(both ? { changedByBoth: both } : {}), new: added.length, dropped: dropped.length, config: configNew.length, nothingToDo: nothing }
}
