// Copies the repository's templates (templates/<name>, without build output and installs) into templates/ here, so the
// published package carries them; create-ginko --template <name> copies them from there. Next to each copy goes
// <name>.json (template-files.mjs manifestOf): the locales and the date fields, read from the template's config,
// which only the monorepo can import. Runs before `pnpm pack` (prepack) and in the root `pnpm build`.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { manifestOf, notCopied } from './template-files.mjs'
import { NOTE, noteText, templateNote } from '../ginko/src/cli/feature-commands.ts'
import { readFeatures } from '../ginko/src/cli/features.ts'

const source = fileURLToPath(new URL('../../templates/', import.meta.url))
const out = fileURLToPath(new URL('./templates/', import.meta.url))
const featuresSource = join(source, '_features')
// The features' version is @lupinum/ginko's (one fixed group, so also this package's).
const { version } = JSON.parse(readFileSync(new URL('../ginko/package.json', import.meta.url), 'utf8'))

rmSync(out, { recursive: true, force: true })
mkdirSync(out)
const names = readdirSync(source).filter((name) => !name.startsWith('_') && existsSync(join(source, name, 'package.json')) && statSync(join(source, name)).isDirectory())
for (const name of names) {
  const target = join(out, name)
  cpSync(join(source, name), target, { recursive: true, filter: (path) => !notCopied.has(basename(path)) })
  // A file that `pnpm templates sync` wrote starts with a line for this repository ("Synced from … Edit the source,
  // not this copy"). In a new site the copy is the source: the line goes.
  for (const file of readdirSync(target, { recursive: true }).map((path) => join(target, String(path)))) {
    if (!statSync(file).isFile() || !/\.(?:ts|mjs|vue|css)$/.test(file)) continue
    const text = readFileSync(file, 'utf8')
    const own = text.replace(/^((?:#!.*\n)?)(?:<!--|\/\/|\/\*) Synced from templates\/_features\/[^\n]*\n/, '$1')
    if (own !== text) writeFileSync(file, own)
  }
  // npm drops .gitignore from published packages; create-ginko renames it back.
  if (existsSync(join(target, '.gitignore'))) renameSync(join(target, '.gitignore'), join(target, 'gitignore'))
  const site = (await import(pathToFileURL(join(source, name, 'ginko.config.ts')).href)).default
  writeFileSync(join(out, `${name}.json`), `${JSON.stringify(manifestOf(site), null, 2)}\n`)
  // The note `ginko add` keeps (ginko.features.json): the template's features as add would have noted them, so a new
  // site can remove and update them from day one. index.mjs trims it with the languages.
  const { features = [], withoutBricks = [] } = JSON.parse(readFileSync(join(source, name, 'package.json'), 'utf8')).ginko ?? {}
  if (features.length) writeFileSync(join(target, NOTE), noteText(templateNote(readFeatures(featuresSource), featuresSource, features, site.locales, version, withoutBricks)))
}
console.log(`create-ginko: bundled ${names.length} template${names.length === 1 ? '' : 's'} (${names.join(', ')})`)
