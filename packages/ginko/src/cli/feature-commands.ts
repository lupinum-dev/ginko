// `ginko add | remove | update` (spec 5.10, D187): a feature's files copied into the site, its lines written into
// ginko.config.ts, and a note of both in ginko.features.json beside the config. They write inside the repository only, so
// none asks for --yes. Text for a person on stderr (`log`), the summary in the JSON line (run.ts).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { addressLine, brickExpression, canonicalLine, importLine, placeLines, removeLines, type Block, type ConfigLines } from './config-lines.ts'
import { contentLocale, type FeatureManifest } from './features.ts'
import { pruneLabels } from '../../../create-ginko/locale-labels.mjs'
import { CliError } from './model.ts'

export const NOTE = 'ginko.features.json'

/** One feature in ginko.features.json: the version `add` (or `update --merged`) took it from, the sha256 of each feature
 *  file it wrote (the feature's bytes, not the site's later ones), and the config lines it wrote. */
export interface NotedFeature { version: string; files: Record<string, string>; config: string[] }
export type FeatureNote = Record<string, NotedFeature>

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
  const note = JSON.parse(readFileSync(path, 'utf8')) as FeatureNote
  for (const [name, f] of Object.entries(note)) {
    if (typeof f?.version !== 'string' || typeof f.files !== 'object' || !Array.isArray(f.config)) throw new CliError(`${NOTE}: the feature “${name}” is not in the shape add writes (version, files, config).`, 'INVALID')
  }
  return note
}

/** Features and paths sorted, two-space JSON, so a note changes only where the site changed. */
export function noteText(note: FeatureNote): string {
  const sorted = Object.fromEntries(Object.keys(note).sort().map((name) => {
    const f = note[name]!
    return [name, { version: f.version, files: Object.fromEntries(Object.keys(f.files).sort().map((path) => [path, f.files[path]!])), config: f.config }]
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

/** The command a site installs with, from its lockfile. */
export function installCommand(root: string): string {
  if (existsSync(join(root, 'pnpm-lock.yaml'))) return 'pnpm install'
  if (existsSync(join(root, 'yarn.lock'))) return 'yarn install'
  if (existsSync(join(root, 'bun.lock')) || existsSync(join(root, 'bun.lockb'))) return 'bun install'
  return 'npm install'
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
  const needs = brickNeeds(input.features, order)
  const squash = (code: string) => code.replace(/\s+/g, '')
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
    for (const dep of manifest.dependencies) {
      if (pkg.dependencies?.[dep] || pkg.devDependencies?.[dep] || deps.includes(dep)) continue
      ;(pkg.dependencies ??= {})[dep] = `^${input.version}`
      deps.push(dep)
    }
    note[name] = { version: input.version, files: Object.fromEntries(files.map(({ file, bytes }) => [file, sha256(bytes)])), config }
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
  const dependents = Object.keys(note).filter((other) => other !== name && input.features.get(other)?.needs.includes(name))
  if (dependents.length) throw new CliError(`${name} is needed by ${dependents.join(' and ')}. Remove ${dependents.length === 1 ? dependents[0] : 'them'} first: ${dependents.map((other) => `ginko remove ${other}`).join(', then ')}.`, 'USAGE')
  const left: string[] = []
  const verb = input.dryRun ? 'would delete' : 'deleted'
  log(`${name} ${noted.version}`)
  let deleted = 0
  for (const [file, hash] of Object.entries(noted.files)) {
    const path = join(root, file)
    if (!existsSync(path)) continue
    if (sha256(readFileSync(path)) !== hash) { left.push(`${name}: kept ${file}, because it changed since add. It is your file now: delete it or keep it.`); continue }
    log(`  ${verb} ${file}`)
    if (!input.dryRun) rmSync(path)
    deleted++
  }
  const configText = readFileSync(input.configPath, 'utf8')
  const { text, removed, missing } = removeLines(configText, noted.config)
  if (removed.length) log(`  ${input.dryRun ? 'would remove from' : 'removed from'} ginko.config.ts:`)
  const manifest = input.features.get(name)
  const blocks = manifest ? linesFor(manifest, input.locales).lines.blocks : {}
  for (const line of placed(removed, blocks)) log(`    ${line}`)
  const configLines = text.split('\n').map((line) => line.trim())
  let stays = 0
  for (const line of missing) {
    const key = lineKey(line)
    // Gone already: nothing to report. Changed: the owner takes it out (ruling 5 of S4b).
    if (!key || !configLines.some((l) => l.startsWith(`${key}:`) || l === `${key},`)) continue
    stays++
    left.push(manifest && Object.hasOwn(manifest.bricks, key) ? `${name}: ginko.config.ts still has the brick “${key}”: remove its lines by hand.` : `${name}: ginko.config.ts still has a line for “${key}” that add did not write as it is now: remove it by hand.`)
  }
  // A dependency goes when no other noted feature needs it and the config no longer imports from it.
  const pkgPath = join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { dependencies?: Record<string, string> }
  const gone = (manifest?.dependencies ?? []).filter((dep) => pkg.dependencies?.[dep]
    && !Object.keys(note).some((other) => other !== name && input.features.get(other)?.dependencies.includes(dep))
    && !text.includes(`from '${dep}`))
  if (gone.length) log(`${input.dryRun ? 'would remove from' : 'removed from'} package.json: ${gone.join(', ')}`)
  if (left.length) {
    log('Left for you:')
    for (const line of left) log(`  - ${line}`)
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
  const kept = left.length - stays
  // Exit 1 only when the config still holds lines of the feature: a kept file is the owner's now (S4b copy pass, ruling 2).
  return { feature: name, deleted, config: removed.length, ...(kept ? { kept } : {}), ...(stays ? { configLeft: stays, ok: false } : {}) }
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
    const files = Object.fromEntries([...installed].filter(([file]) => existsSync(join(root, file))).map(([file, bytes]) => [file, sha256(bytes)]))
    note[name] = { ...noted, version: input.version, files }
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
