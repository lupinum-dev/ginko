// The file-brick part of `ginko check` (CONTENT.md, "Links zwischen Seiten"): the same bundles and link check as
// the Nuxt build (src/nuxt/module.ts, useFiles), without writing anything. Needs @lupinum/ginko-content, an optional peer.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ContentError } from '@lupinum/ginko-content'
import { fileLinkIssues, type Fetch } from '../nuxt/external-links.ts'
import { serializeSchema, type Bundle, type SiteInput } from '../core/index.ts'
import { lineOfKey, type Problem, type Severity } from './problems.ts'
import { english } from './report.ts'

/** Prints the issues, adds one record each to `problems`, and returns false when one of them is an error (warnings do not fail the check). */
export async function checkFileLinks(input: { config: SiteInput; root: string; log: (line: string) => void; fetch: Fetch; problems: Problem[] }): Promise<boolean> {
  const schema = serializeSchema(input.config)
  if (!Object.values(schema.bricks).some((b) => b.source === 'files')) return true
  let content: typeof import('@lupinum/ginko-content')
  try {
    content = await import('@lupinum/ginko-content')
  } catch (error) {
    if ((error as { code?: string }).code !== 'ERR_MODULE_NOT_FOUND') throw error
    const message = 'Install @lupinum/ginko-content to check file content.'
    input.log(message)
    input.problems.push({ code: 'check', severity: 'note', message })
    return true
  }
  const contentDir = join(input.root, 'content')
  const publicDir = join(input.root, 'public')
  // Entries that ended are checked too: an end date moved forward puts their links online (D111).
  const result = await content.buildFileBundles({ contentDir, publicDir, schema, drafts: false, keepEnded: true })
  const texts = new Map<string, string | undefined>()
  const textOf = (rel: string) => {
    // A collection-wide message names its folder (`lunch`), which has no lines.
    if (!texts.has(rel)) texts.set(rel, statSync(join(contentDir, rel), { throwIfNoEntry: false })?.isFile() ? readFileSync(join(contentDir, rel), 'utf8') : undefined)
    return texts.get(rel)
  }
  const record = (e: ContentError, severity: Severity): Problem => {
    // A front-matter field gets the line of its key; a parse error, a CSV row or a Markdown line brings its own.
    const text = e.line === undefined && e.path !== undefined ? textOf(e.file) : undefined
    const line = e.line ?? (text !== undefined ? lineOfKey(text, e.file, e.path!) : undefined)
    return {
      code: e.code ?? 'content',
      severity,
      file: `content/${e.file}`,
      ...(line !== undefined ? { line } : {}),
      ...((e.display ?? e.path) !== undefined ? { path: e.display ?? e.path } : {}),
      message: e.message,
    }
  }
  let ok = true
  for (const e of result.errors) {
    input.log(content.errorLine(e))
    input.problems.push(record(e, 'error'))
    ok = false
  }
  // Warnings and notes do not fail the check (a dated change whose day has come; a `publishedOn` date that does not fit `$publishAt`).
  for (const w of result.warnings) {
    input.log(`Warning: ${content.errorLine(w)}`)
    input.problems.push(record(w, 'warning'))
  }
  for (const n of result.notes) {
    input.log(`Note: ${content.errorLine(n)}`)
    input.problems.push(record(n, 'note'))
  }
  const main = schema.locales[0]!
  const issues = await fileLinkIssues({ bundles: Object.values(result.bundles) as Bundle[], schema, site: input.config, publicDir, root: input.root, log: input.log, fetch: input.fetch, external: true })
  for (const i of issues) {
    const message = english(i)
    input.log(`content/${i.id}: ${message}`)
    // The link is in the file of the bundle's language, or in the main file when that language has no file.
    const files = result.entryFiles[i.id]
    const file = files?.[i.locale] ?? files?.[main]
    input.problems.push({
      code: i.key,
      severity: i.severity === 'error' ? 'error' : 'warning',
      ...(file !== undefined ? { file: `content/${file}` } : {}),
      path: i.field,
      message,
    })
    if (i.severity === 'error') ok = false
  }
  return ok
}
