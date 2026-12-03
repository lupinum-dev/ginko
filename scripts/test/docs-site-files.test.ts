// The site files in the docs are in the form this version takes. The guide shipped in @lupinum/ginko is built from these
// pages (packages/ginko/scripts/build-guide.ts) into an ignored folder, so it is not read here: a build from an earlier
// state of the docs would fail this test for text that is no longer in the repository.
// Wrong behaviour caught: a page shows a site file that defineSite refuses (`kind: 'create'`, the stored status shapes,
// `site:` at the top), so a reader who copies it is refused; a sweep of 56 pages missed exactly these (checkpoint 6).
// Rule for what loads: a code block with `export default defineSite(` and both required keys `name:` and `url:` is a
// complete site file and must load; one that leaves them out is a fragment. A block with a relative import (`./app/…`)
// needs files beside it and is skipped. Package imports are pointed at the workspace sources.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '../..')
const blocks = ['sites/docs/content/docs'].flatMap((dir) =>readdirSync(join(repo, dir)).filter((name) => name.endsWith('.md')).flatMap((name) => {
  const text = readFileSync(join(repo, dir, name), 'utf8')
  return [...text.matchAll(/^```(\S*)[^\n]*\n([\s\S]*?)^```/gm)].map((m) => ({
    where: `${dir}/${name}:${text.slice(0, m.index).split('\n').length}`, lang: m[1]!, code: m[2]!,
  }))
}))

/** `@lupinum/ginko/patterns` → the file its package's `exports` names in packages/. */
function resolveSpec(spec: string): string {
  const [, pkg, sub] = /^@lupinum\/([^/]+)(\/.*)?$/.exec(spec) ?? []
  if (!pkg) return spec
  const exports = JSON.parse(readFileSync(join(repo, 'packages', pkg, 'package.json'), 'utf8')).exports as Record<string, string | { import?: string; default?: string }>
  const target = exports[`.${sub ?? ''}`]
  const file = typeof target === 'string' ? target : target?.import ?? target?.default
  return file ? pathToFileURL(join(repo, 'packages', pkg, file)).href : spec
}

const OLD = [
  [/kind:\s*'create'/, "kind: 'create' (the stored form; write kind: 'add')"],
  [/^ {2}(?:site|platform):/m, 'site or platform at the top of defineSite (write studio: { id, url })'],
  [/\broute:\s*[{']/, 'route on a brick (write a line in entries)'],
  [/\bvisible:/, 'visible (write showUntil)'],
  [/\bneedsApproval\b/, 'needsApproval (write the task under withYes of a role)'],
  [/\bplanned:/, 'planned (write timeline and when)'],
] as const

describe('site files in the docs', () => {
  it('no code block holds a key of the old form', () => {
    const found = blocks.flatMap(({ where, code }) => OLD.filter(([pattern]) => pattern.test(code)).map(([, what]) => `${where}: ${what}`))
    expect(found.join('\n')).toBe('')
  })

  const complete = blocks.filter(({ code }) => code.includes('export default defineSite(') && /\bname:/.test(code) && /\burl:/.test(code) && !/from\s+['"]\.{1,2}\//.test(code))
  const dir = mkdtempSync(join(tmpdir(), 'ginko-docs-site-'))
  it.each(complete.map((block, i) => [block.where, block, i] as const))('%s loads through defineSite', async (_where, block, i) => {
    const file = join(dir, `site-${i}.ts`)
    writeFileSync(file, block.code.replace(/(from\s+)['"](@lupinum\/[^'"]+)['"]/g, (_m, from: string, spec: string) => `${from}'${resolveSpec(spec)}'`))
    await expect(import(pathToFileURL(file).href)).resolves.toHaveProperty('default')
  })
})
