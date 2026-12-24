// A template's site as an owner moves it to the platform (both-homes.test.ts, pull.test.ts): a copy of its content/
// and public/ whose config re-exports the template's, with every SVG the content names turned into a PNG, since the
// Files library takes no SVG (`siteExport`, gate 7). Node only: it reads and writes folders on disk.
import { cp, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rasterizeSvgImages } from '../../../scripts/templates/platform.ts'

export const TEMPLATES = resolve(import.meta.dirname, '../../../templates')

/** The copy's folder; `dirs` collects it for the test's cleanup. `config` replaces the re-export (a module text). */
export async function siteCopy(template: string, dirs: string[], config?: (templateConfig: string) => string): Promise<string> {
  const siteDir = join(TEMPLATES, template)
  const copy = await mkdtemp(join(tmpdir(), 'ginko-site-'))
  dirs.push(copy)
  const url = JSON.stringify(pathToFileURL(join(siteDir, 'ginko.config.ts')).href)
  await writeFile(join(copy, 'ginko.config.ts'), config ? config(url) : `export { default } from ${url}\n`)
  for (const folder of ['content', 'public']) await cp(join(siteDir, folder), join(copy, folder), { recursive: true })
  await rasterizeSvgImages(copy, siteDir)
  return copy
}
