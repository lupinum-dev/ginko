// Copies the features of templates/_features into features/ of this package, so `npx ginko add` in a site outside the
// monorepo finds them at the version the site installed (spec 5.10). Each feature keeps its feature.json and the files it
// lists; the e2e specs and the README stay in the repository. Runs after unbuild in `build` (and so before `pnpm pack`).
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readFeatures } from '../src/cli/features.ts'

const root = join(import.meta.dirname, '..')
const source = join(root, '../../templates/_features')
const out = join(root, 'features')

rmSync(out, { recursive: true, force: true })
const features = readFeatures(source)
for (const [name, manifest] of features) {
  for (const file of ['feature.json', ...manifest.files]) {
    mkdirSync(dirname(join(out, name, file)), { recursive: true })
    cpSync(join(source, name, file), join(out, name, file))
  }
}
console.log(`@lupinum/ginko: copied ${features.size} features to features/`)
