// Loads ginko.config.ts with Node's built-in type stripping (Node 22.19+ and 24, the engines of
// this repo), so no build step and no loader dependency. A changed file is read again with a
// new query string, which gives Node a fresh module instance.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { siteForContent, type SiteInput } from '../core/index.ts'
import type { ModelProblem } from '../core/model-problems.ts'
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
