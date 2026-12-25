// `ginko check`: SPEC 5.3. Steps 2–4 of the release against production, plus the budget.
// It reads the state and never writes.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { calendarOfCountry, siteProblems, effectiveMax, isTranslatable, largestEntryBytes, largestFieldBytes, platformSchema, serializeSchema, SITE_BUDGET, type Migration, type SiteInput } from '../core/index.ts'
import type { Fetch } from '../nuxt/external-links.ts'
import { checkFileLinks } from './content-links.ts'
import { installCommand, lineKey, readNote } from './feature-commands.ts'
import { featuresDir, readFeatures } from './features.ts'
import { CliError } from './model.ts'
import { plan } from './plan.ts'
import type { Platform } from './platform.ts'
import type { ModelProblem } from '../core/model-problems.ts'
import { modelProblem, type Problem } from './problems.ts'
import { english, explainChanges, explainProblems, explainRejected, kib } from './report.ts'
import { statusRules } from '../patterns/rules.ts'

/**
 * Prints the report and returns true when the config is valid, the content files have no broken links and a
 * release with this schema and content would go through. Without `connect` (a site of file bricks only, or
 * --offline) the release part is skipped. `connect` runs only after the local checks, and when those failed a platform
 * failure (a missing GINKO_PLATFORM, an unreachable platform) is only logged: the result stays a code problem. `root` is the folder of ginko.config.ts (content/ and public/ are below it).
 * `fetch` sends the external-link checks. Every message it prints is also one record in `problems` (cli/problems.ts);
 * the lines that only say what was checked (OK, sizes, allowed changes) are none. `configFile` is the config's path
 * relative to `root`, the `file` of its records.
 */
export async function check(input: {
  config: SiteInput
  /** The files of migrations/ by id (loadMigrations). */
  migrations?: Readonly<Record<string, Migration>>
  connect: (() => Platform) | undefined
  root: string
  configFile: string
  fetch: Fetch
  log: (line: string) => void
  problems: Problem[]
}): Promise<boolean> {
  // The same check as the Nuxt build, first: an invalid config fails here in CI, not later in `nuxt build`.
  const migrations = input.migrations ?? {}
  const problems = siteProblems(input.config, statusRules, serializeSchema(input.config, migrations))
  if (problems.length > 0) {
    logConfigProblems(problems, input.configFile, input.log, input.problems)
    return false
  }
  const say = (problem: Problem, line: string) => {
    input.log(line)
    input.problems.push(problem)
  }
  warnEntrySize(input.config, say)
  warnNoCalendar(input.config, say)
  noteNoMarks(input.config, input.root, say)
  warnVersions(input.root, say)
  const image = checkSeoImage(input.config, input.root, input.configFile, say)
  const featureBricks = checkFeatureBricks(input.config, input.root, input.configFile, say)
  const links = await checkFileLinks({ config: input.config, root: input.root, log: input.log, fetch: input.fetch, problems: input.problems }) && image && featureBricks
  if (!input.connect) {
    if (links) input.log('OK: schema and links are fine.')
    return links
  }
  try {
    return await checkRelease({ config: input.config, migrations, platform: input.connect(), log: input.log, say, problems: input.problems }) && links
  } catch (error) {
    // A local problem needs a code fix (exit 1). A platform failure must not replace it with an exit code that says
    // a rerun helps.
    if (links) throw error
    const message = `Skipped the comparison with production: ${error instanceof Error ? error.message : String(error)}`
    say({ code: 'check.comparisonFailed', severity: 'note', message }, message)
    return false
  }
}

/** The problems of the config as `ginko check` prints them, one record each (file: the config, or the texts file a message names). */
export function logConfigProblems(problems: ModelProblem[], configFile: string, log: (line: string) => void, records: Problem[]) {
  log(`${configFile} is invalid:`)
  for (const problem of problems) {
    log(`  ✗ ${problem.message}`)
    records.push(modelProblem(problem, configFile))
  }
}

type Say = (problem: Problem, line: string) => void

/**
 * A brick whose maxima add up past the entry limit allows values the platform refuses at Save. Only a warning: it is an
 * estimate (largestEntryBytes), and existing configs must not fail CI for it. File bricks are skipped: they never reach the
 * platform.
 */
function warnEntrySize(config: SiteInput, say: Say) {
  const { bricks, locales } = platformSchema(serializeSchema(config))
  for (const [key, brick] of Object.entries(bricks)) {
    const max = largestEntryBytes(brick.fields, locales)
    if (max <= SITE_BUDGET.entryBytes) continue
    const fields = Object.entries(brick.fields).map(([name, field]) => ({ name, field, bytes: largestFieldBytes(field, locales) }))
    const largest = fields.filter((f) => f.bytes > 0).sort((a, b) => b.bytes - a.bytes).slice(0, 3).map(({ name, field, bytes }) => {
      if (field.type === 'list') return `${name} ${field.max} rows`
      if (field.type === 'rows') return `${name} ${Array.isArray(field.rows) ? field.rows.length : 7} rows`
      if (field.type !== 'text' && field.type !== 'longtext' && field.type !== 'markdown') return `${name} ${kib(bytes)}`
      const languages = isTranslatable(field) && locales.length > 1 ? ` × ${locales.length} languages` : ''
      return `${name} ${effectiveMax(field).toLocaleString('en-US')}${languages}`
    })
    const uncounted = fields.filter(({ field }) => field.type === 'ref' && field.multiple && field.max === undefined).map((f) => f.name)
    const message = `Brick “${key}” can hold about ${kib(max)} per entry (largest: ${largest.join(', ')}); the entry limit is ${kib(SITE_BUDGET.entryBytes)}.${uncounted.length ? ` Not counted: ${uncounted.join(', ')} (entries without a max).` : ''}`
    const fix = 'Lower a max so a full entry fits.'
    say({ code: 'check.entrySize', severity: 'warning', path: `bricks.${key}`, message, fix }, `Warning: brick “${key}” can hold about ${kib(max)} per entry (largest: ${largest.join(', ')}); the entry limit is ${kib(SITE_BUDGET.entryBytes)}. ${fix}${uncounted.length ? ` Not counted: ${uncounted.join(', ')} (entries without a max).` : ''}`)
  }
}

/** A country without a built-in calendar keeps no public holidays (`holidays: 'none'`): a warning, so the owner is not surprised. */
function warnNoCalendar(config: SiteInput, say: Say) {
  if (config.country === undefined || config.calendar !== undefined || calendarOfCountry(config.country)) return
  const message = `Ginko has no public-holiday calendar for country “${config.country}”, so opening hours count no public holidays (stored as holidays: 'none').`
  const fix = "Set `calendar` in ginko.config.ts to your own function (year) => holidays, or to 'none' to keep it so."
  say({ code: 'check.noCalendar', severity: 'warning', path: 'country', message, fix }, `Warning: ${message} ${fix}`)
}

/**
 * A site with Studio bricks whose `app/` holds no `v-ginko` gives the Studio's website view nothing to outline: one note,
 * never a failure. Per page it cannot be decided (cards and blocks draw an entry in another file), so it is one note for
 * the site; the view's own line covers a single page without marks.
 */
function noteNoMarks(config: SiteInput, root: string, say: Say) {
  if (!Object.values(config.bricks).some((b) => b.source !== 'files')) return
  if (vueFiles(join(root, 'app')).some((file) => readFileSync(file, 'utf8').includes('v-ginko'))) return
  const message = "No page marks its content with v-ginko: the Studio's website view will have nothing to click."
  say({ code: 'check.noMarks', severity: 'note', message }, `Note: ${message}`)
}

/** The version of an installed package, looked up from `dir` as Node does; undefined when it is not installed. */
function installedVersion(dir: string, name: string): string | undefined {
  const file = join(dir, 'node_modules', name, 'package.json')
  if (existsSync(file)) return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version
  return dirname(dir) === dir ? undefined : installedVersion(dirname(dir), name)
}

/** Orders versions as semver does for Ginko's own: 0.20.0-beta.1 comes before 0.20.0. */
function compareVersions(a: string, b: string): number {
  const [, coreA, preA] = /^([^-]*)(.*)$/.exec(a)!
  const [, coreB, preB] = /^([^-]*)(.*)$/.exec(b)!
  const order = (x = '', y = '') => x.localeCompare(y, 'en', { numeric: true })
  return order(coreA, coreB) || Number(!preA) - Number(!preB) || order(preA, preB)
}

/**
 * All Ginko packages release with one version. A site that raised only some gets a second copy of the others (a package
 * brings its own version of `@lupinum/ginko-i18n`, say): a warning that names each version and the one command to fix it.
 */
function warnVersions(root: string, say: Say) {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as { dependencies?: object; devDependencies?: object }
  const installed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter((name) => /^@lupinum\/ginko(-|$)/.test(name))
    .flatMap((name) => {
      const version = installedVersion(root, name)
      return version ? [{ name, version }] : []
    })
  const newest = installed.map((p) => p.version).sort(compareVersions).at(-1)
  const behind = installed.filter((p) => p.version !== newest)
  if (!behind.length) return
  const message = `The Ginko packages of this site have different versions: ${installed.map((p) => `${p.name} ${p.version}`).join(', ')}.`
  const command = installCommand(root).replace(/^(pnpm|yarn|bun) install$/, '$1 add')
  const fix = `Run ${command} ${behind.map((p) => `${p.name}@${newest}`).join(' ')}`
  say({ code: 'check.packageVersions', severity: 'warning', file: 'package.json', message, fix }, `Warning: ${message} ${fix}`)
}

/** Every `.vue` file below `dir` (none when it is missing), without node_modules and dot folders. */
function vueFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return vueFiles(path)
    return entry.name.endsWith('.vue') ? [path] : []
  })
}

/**
 * A feature `ginko add` noted (ginko.features.json) whose brick is not in the config: its pages read a brick the site does
 * not have. Happens when add could not write the config (not in the template's form) and the lines were not pasted.
 */
function checkFeatureBricks(config: SiteInput, root: string, configFile: string, say: Say): boolean {
  const note = readNote(root)
  if (!Object.keys(note).length) return true
  const features = readFeatures(featuresDir())
  let ok = true
  for (const [name, noted] of Object.entries(note)) {
    // Only the bricks the note has a line for: a template that uses a feature without one of its bricks (`withoutBricks`)
    // never had that line.
    const notedKeys = new Set(noted.config.map(lineKey))
    for (const key of Object.keys(features.get(name)?.bricks ?? {})) {
      if (config.bricks[key] || !notedKeys.has(key)) continue
      ok = false
      const message = `The feature “${name}” is in ginko.features.json, but ginko.config.ts has no brick “${key}”: its pages have nothing to show.`
      const fix = `Add the brick lines ginko add ${name} printed, or run ginko remove ${name}.`
      say({ code: 'check.featureNotInConfig', severity: 'error', file: configFile, path: `bricks.${key}`, message, fix }, `${configFile}: ${message} Fix: ${fix.charAt(0).toLowerCase()}${fix.slice(1)}`)
    }
  }
  return ok
}

/** `seo.image` as a path (`/og.png`) must exist in public/: otherwise every page points its share image at a 404. Absolute URLs are not fetched. */
function checkSeoImage(config: SiteInput, root: string, configFile: string, say: Say): boolean {
  const image = config.seo?.image
  if (!image || !image.startsWith('/') || image.startsWith('//')) return true
  const file = image.split(/[?#]/)[0]!
  if (existsSync(join(root, 'public', file))) return true
  const message = `seo.image "${image}" is missing.`
  const fix = `Add the file public${file}, or change seo.image.`
  say({ code: 'check.seoImageMissing', severity: 'error', file: configFile, path: 'seo.image', message, fix }, `${configFile}: ${message} Fix: ${fix.charAt(0).toLowerCase()}${fix.slice(1)}`)
  return false
}

async function checkRelease(input: { config: SiteInput; migrations: Readonly<Record<string, Migration>>; platform: Platform; log: (line: string) => void; say: Say; problems: Problem[] }): Promise<boolean> {
  const state = await input.platform.state(input.config.site)
  if (state.site !== input.config.site) throw new CliError(`The key belongs to the site “${state.site}”, not to “${input.config.site}”.`, 'FORBIDDEN')
  const result = await plan(state, input.config, input.migrations)
  for (const line of result.upgrade) input.log(line)
  input.log(`Site “${state.site}”: schema version ${state.schemaRev}, content ${state.contentRev}.`)
  for (const line of result.removals) input.log(line)
  if (result.rejected.length > 0) {
    for (const line of explainRejected(result.rejected)) input.log(line)
    for (const r of result.rejected) {
      const fix = r.fixMsg ? english(r.fixMsg) : r.fix
      input.problems.push({ code: r.key, severity: 'error', path: r.path, message: english(r), ...(fix ? { fix } : {}) })
    }
    return false
  }
  if (result.changes.length > 0) {
    input.log('Allowed changes:')
    for (const line of explainChanges(result.changes)) input.log(line)
  } else {
    input.log('No schema changes.')
  }
  const candidate = result.candidate!
  const migrations = result.schema.migrations.filter((m) => !state.migrations.some((s) => s.id === m.id)
    && !state.schema.migrations.some((s) => s.id === m.id))
  if (migrations.length > 0) input.log(`New migrations: ${migrations.map((m) => m.id).join(', ')}. Writes: ${candidate.writes.length} entries.`)
  input.log(`Size: site ${kib(candidate.bytes.site)} of ${kib(SITE_BUDGET.siteBytes)}, largest entry ${kib(candidate.bytes.largest)} (limit ${kib(SITE_BUDGET.entryBytes)}).`)
  if (candidate.problems.length > 0) {
    for (const line of explainProblems(candidate.problems)) input.log(line)
    for (const { code, message } of candidate.problems) input.problems.push({ code, severity: 'error', message })
    return false
  }
  input.log('OK: A release with this schema would be accepted.')
  return true
}
