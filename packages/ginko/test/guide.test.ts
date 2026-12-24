import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { buildGuide, GUIDE_PAGES } from '../scripts/guide.ts'

const docs = fileURLToPath(new URL('../../../sites/docs/content/docs', import.meta.url))

// Wrong behaviour caught: a docs change renames a heading or a page, and the guide an agent reads offline has a dead
// link (the build fails on it, so the pack would too).
it('builds the guide from the docs with every relative link and anchor resolving', async () => {
  const out = mkdtempSync(join(tmpdir(), 'ginko-guide-'))
  expect(await buildGuide(docs, out)).toEqual([])
  for (const slug of GUIDE_PAGES) expect(existsSync(join(out, `${slug}.md`)), slug).toBe(true)
  const cli = readFileSync(join(out, 'cli.md'), 'utf8')
  expect(cli.startsWith('# ginko CLI\n')).toBe(true)
  // A page outside the guide is linked on the docs site; one inside it as a file beside it.
  expect(cli).toContain('](https://ginko.lupinum.com/docs/connect-a-website)')
  expect(readFileSync(join(out, 'work-on-a-site-with-an-agent.md'), 'utf8')).toContain('](./write-content-in-files.md)')
})
