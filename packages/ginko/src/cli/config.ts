// Loads ginko.config.ts with Node's built-in type stripping (Node 22.19+ and 24, the engines of
// this repo), so no build step and no loader dependency. A changed file is read again with a
// new query string, which gives Node a fresh module instance.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { siteForContent, type Migration, type SiteInput } from '../core/index.ts'
import { mp, type ModelProblem } from '../core/model-problems.ts'
import { installCommand } from './feature-commands.ts'
import { CliError, ConfigLoadError, isObject } from './model.ts'

/** Whether the package.json beside ginko.config.ts names this package. */
function dependsOn(root: string, name: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies?: object }
    return Object.hasOwn(pkg.dependencies ?? {}, name) || Object.hasOwn(pkg.devDependencies ?? {}, name)
  } catch { return false }
}

/** `{ code, message }` with two texts: the shape of defineSite's problems. */
const isModelProblem = (value: unknown): value is ModelProblem => isObject(value) && typeof value.code === 'string' && typeof value.message === 'string'

export async function loadConfig(path: string, revision = 0): Promise<SiteInput> {
  const url = pathToFileURL(path).href + (revision > 0 ? `?rev=${revision}` : '')
  let module: unknown
  try {
    module = await import(url)
  } catch (error) {
    const message = `ginko.config.ts could not be loaded (${path}): ${error instanceof Error ? error.message : String(error)}`
    // defineSite's own refusal: its problems one by one (`ginko check` turns them into records). Read by shape, not
    // by class: the site may load another copy of @lupinum/ginko than this CLI.
    const problems = (error as { ginkoProblems?: unknown } | null)?.ginkoProblems
    if (Array.isArray(problems) && problems.every(isModelProblem)) throw new ConfigLoadError(message, problems)
    // A package the site depends on but has not installed yet (right after `ginko add`, before the install).
    const missing = /Cannot find package '([^']+)'/.exec(error instanceof Error ? error.message : '')?.[1]
    if (missing && dependsOn(dirname(path), missing)) throw new CliError(`ginko.config.ts imports “${missing}”, which is not installed. Run ${installCommand(dirname(path))}.`)
    throw new CliError(message)
  }
  const config = isObject(module) ? module.default : undefined
  if (!isObject(config) || typeof config.site !== 'string' || !isObject(config.bricks)) {
    throw new CliError(`${path} needs a default export with defineSite(…).`)
  }
  try {
    return siteForContent(config as unknown as SiteInput, process.env.GINKO_CONTENT)
  } catch (error) {
    throw new CliError((error as Error).message)
  }
}

/**
 * The migration files beside the site file: `migrations/<id>.ts`, each with a default export of defineMigration. The
 * file name without `.ts` is the id. Other files in the folder are not read. Problems of their form end the command;
 * what they name is checked against the model by checkSchema and against production by diffSchema.
 */
export async function loadMigrations(configPath: string, revision = 0): Promise<Record<string, Migration>> {
  const dir = join(dirname(configPath), 'migrations')
  if (!existsSync(dir)) return {}
  const migrations: Record<string, Migration> = {}
  const problems: ModelProblem[] = []
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts')).sort()) {
    let module: unknown
    try {
      module = await import(pathToFileURL(join(dir, name)).href + (revision > 0 ? `?rev=${revision}` : ''))
    } catch (error) {
      throw new CliError(`migrations/${name} could not be loaded: ${error instanceof Error ? error.message : String(error)}`)
    }
    const migration = isObject(module) ? module.default : undefined
    const found = migrationProblems(`migrations/${name}`, migration)
    problems.push(...found)
    if (!found.length) migrations[name.slice(0, -3)] = migration as Migration
  }
  // `ginko check` turns each one into a record, as the problems of the site file.
  if (problems.length) throw new ConfigLoadError(problems.map((p) => p.message).join('\n'), problems)
  return migrations
}

const MIGRATION_KEYS = ['rename', 'remove', 'fill', 'keepOld']

/** The form of one migration file's default export, before it is stored (migrationDescriptors). */
function migrationProblems(file: string, value: unknown): ModelProblem[] {
  if (!isObject(value)) return [mp('missing', `${file}: there is no default export. Write export default defineMigration({ … }).`)]
  const problems = Object.keys(value).filter((key) => !MIGRATION_KEYS.includes(key)).map((key) => mp('unknownKey', `${file}: unknown key “${key}”. Known keys: ${MIGRATION_KEYS.join(', ')}.`))
  const { rename, remove, fill, keepOld } = value
  if (rename !== undefined && (!isObject(rename) || Object.values(rename).some((to) => typeof to !== 'string'))) problems.push(mp('invalidShape', `${file}: rename maps 'brick.field' to the new key, such as { 'menu.headline': 'title' }.`))
  if (remove !== undefined && (!Array.isArray(remove) || remove.some((path) => typeof path !== 'string'))) problems.push(mp('invalidShape', `${file}: remove is a list such as ['menu.note'].`))
  if (fill !== undefined && (!isObject(fill) || Object.values(fill).some((compute) => typeof compute !== 'function'))) problems.push(mp('invalidShape', `${file}: fill maps 'brick.field' to a function, such as { 'menu.title': (entry) => entry.headline }.`))
  if (keepOld !== undefined && typeof keepOld !== 'number') problems.push(mp('invalidValue', `${file}: keepOld is a number of days.`))
  const size = (part: unknown) => (Array.isArray(part) ? part.length : isObject(part) ? Object.keys(part).length : 0)
  if (!problems.length && size(rename) + size(remove) + size(fill) === 0) problems.push(mp('missing', `${file}: there is nothing to rename, remove or fill.`))
  return problems
}
