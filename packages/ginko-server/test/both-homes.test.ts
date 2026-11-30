// @vitest-environment node
// (Node, not edge-runtime: the files side reads the template's content/ and public/ from disk, as a site's build does.)
// The same content in both homes gives the same bundle (checkpoint 5): a template's content/ read by the file reader,
// against the same content exported (`ginko files-export`), imported into the platform and served by `/bundle`.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { makeFunctionReference } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { importSite } from '../../../packages/ginko/src/cli/import.ts'
import { filesExport } from '../../../packages/ginko/src/cli/files-export.ts'
import { loadConfig } from '../../../packages/ginko/src/cli/config.ts'
import type { Runner } from '../../../packages/ginko/src/cli/local.ts'
import { buildFileBundles } from '../../../packages/ginko-content/src/bundle.ts'
import { serializeSchema, type Bundle, type Schema } from '@lupinum/ginko/internal'
import { setup } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>

const TEMPLATES = resolve(import.meta.dirname, '../../../templates')
const STORAGE_URL = /https:\/\/some-deployment\.convex\.cloud\/api\/storage\/[\w+/=-]+/g

const dirs: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** The local platform as the CLI sees it (as in backup.test.ts): functions by their `convex run` names, storage by upload. */
function localOf(s: Setup) {
  // `convex run` runs every kind; convex-test needs to know which one.
  const run: Runner = async (fn, args) => {
    if (fn === 'seed:importBatch') return s.t.action(makeFunctionReference<'action'>(fn), args)
    if (fn === 'seed:importUploads') return s.t.query(makeFunctionReference<'query'>(fn), args)
    return s.t.mutation(makeFunctionReference<'mutation'>(fn), args)
  }
  const upload = (_url: string, bytes: Uint8Array, mime: string) => s.t.run((ctx) => ctx.storage.store(new Blob([bytes], { type: mime })))
  return { run, upload }
}

/**
 * What must differ between the homes, and nothing else (the list of step 0, question 6): revisions and time, the file
 * a file entry comes from, old addresses (until pull and push carry them), and file URLs. A difference anywhere else is
 * a finding. `names` maps the platform's entry ids to `<brick>/<name>`: ids and refs are compared by the entry they name.
 */
function normalized(bundle: Bundle, names: Map<string, string> = new Map()): unknown {
  const { schemaRev: _a, contentRev: _b, generatedAt: _c, ...rest } = bundle
  const bricks = Object.fromEntries(Object.entries(rest.bricks).map(([key, brick]) => [key, brick.kind !== 'collection' ? brick : {
    ...brick, items: brick.items.map(({ updatedAt: _u, source: _s, oldUrls: _o, ...item }) => item),
  }]))
  let text = JSON.stringify({ ...rest, bricks }).replace(STORAGE_URL, '<file>')
  for (const [id, name] of names) text = text.replaceAll(id, name)
  return fileUrls(JSON.parse(text))
}

/**
 * A file value as served (`url` with `width`, `size` or `alt`) has the URL of its home: a storage URL, or a path in
 * `public/` with its variants under `/_ginko/img`. Route addresses are `urls` and stay compared.
 */
function fileUrls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fileUrls)
  if (value === null || typeof value !== 'object') return value
  const out = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, fileUrls(inner)]))
  if (typeof out.url !== 'string' || !('width' in out || 'size' in out || 'alt' in out)) return out
  const variants = Array.isArray(out.variants) ? { variants: out.variants.map((v: { width: number }) => ({ ...v, url: '<file>' })) } : {}
  return { ...out, url: '<file>', ...variants }
}

async function platformSide(s: Setup, template: string) {
  vi.stubEnv('GINKO_LOCAL', '1')
  const dir = await mkdtemp(join(tmpdir(), 'ginko-both-homes-'))
  dirs.push(dir)
  const exported = await filesExport({ config: join(TEMPLATES, template, 'ginko.config.ts'), dir, log: () => undefined })
  await importSite({ dir, ...localOf(s), log: () => undefined })
  const rows = await s.t.run(async (ctx) => {
    const site = (await ctx.db.query('sites').withIndex('by_slug', (q) => q.eq('slug', exported.site)).unique())!
    return ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', site._id)).collect()
  })
  const names = new Map(rows.flatMap((row) => (row.name === undefined ? [] : [[row._id as string, `${row.brick}/${row.name}`] as const])))
  const bundle = async (locale: string) => (await (await s.t.fetch(`/bundle/${exported.site}?format=3&locale=${locale}`)).json()) as Bundle
  return { site: exported.site, names, bundle }
}

async function filesSide(template: string) {
  const root = join(TEMPLATES, template)
  const plain = serializeSchema(await loadConfig(join(root, 'ginko.config.ts')))
  // Every brick of a template is a file brick (`studio.bricks: []`), as files-export reads them.
  const schema: Schema = { ...plain, bricks: Object.fromEntries(Object.entries(plain.bricks).map(([key, brick]) => [key, { ...brick, source: 'files' as const }])) }
  // As a site's build: the WebP variants of the images go to a folder of their own (served at `/_ginko/img`).
  const imageDir = await mkdtemp(join(tmpdir(), 'ginko-both-homes-img-'))
  dirs.push(imageDir)
  const { bundles, errors } = await buildFileBundles({ contentDir: join(root, 'content'), publicDir: join(root, 'public'), imageDir, rootDir: root, schema, drafts: false })
  expect(errors).toEqual([])
  return { schema, bundles }
}

describe('the same content in both homes gives the same bundle', () => {
  // company: files-export refuses its customer logos (public/logos/*.svg; the Files library takes JPEG, PNG, WebP and
  // PDF), so its content cannot reach the platform yet; this row (the one with refs: services) waits until it can.
  it.todo('company: content/ read by the file reader = the same content imported and served by the platform')

  it.each(['restaurant'])('%s: content/ read by the file reader = the same content imported and served by the platform', async (template) => {
    const files = await filesSide(template)
    const platform = await platformSide(await setup(), template)
    for (const locale of files.schema.locales) {
      expect(normalized(await platform.bundle(locale), platform.names), locale).toEqual(normalized(files.bundles[locale]!))
    }
  }, 60_000)
})
