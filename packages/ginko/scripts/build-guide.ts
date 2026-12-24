// Builds guide/ of this package from the docs (scripts/guide.ts). Runs after unbuild in `build` (and so before `pnpm pack`).
import { join } from 'node:path'
import { buildGuide, GUIDE_PAGES } from './guide.ts'

const root = join(import.meta.dirname, '..')
const problems = await buildGuide(join(root, '../../sites/docs/content/docs'), join(root, 'guide'))
if (problems.length) {
  console.error(`@lupinum/ginko: the guide has links that do not resolve:\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`@lupinum/ginko: wrote ${GUIDE_PAGES.length} guide pages to guide/`)
