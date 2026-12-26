import { mkdirSync, readFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { Locale } from '@lupinum/ginko'
import { buildBundle, imageInfo, resolveRouteLinks, todayIn, withIcons, withMarkdownTrees, type Bundle, type Field, type FileInfo, type Schema } from '@lupinum/ginko/internal'
import { hashOf, head } from './images.ts'
import { installedIcons } from './icons.ts'
import { makeVariants } from './variants.ts'
import { readContent, type ContentError, type ReadOptions } from './read.ts'

/** The schema with only the file bricks: what the site's build turns into a bundle (CONTENT.md). */
export function fileSchema(schema: Schema): Schema {
  return { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).filter(([, brick]) => brick.source === 'files')) }
}

/**
 * The bundle a site serves to everyone (`/__ginko/files/*`, page state, search): the repo path `source` is dropped
 * unless `keepSource` is set (docs pages need it for their "Edit this page" link). Entries that ended are already left
 * out by `buildBundle` (D111); the page filters by its own day after that.
 * @internal Loaded by the Ginko module and CLI; sites do not import it.
 */
export function publicBundle(bundle: Bundle, options: { keepSource?: boolean } = {}): Bundle {
  const bricks = Object.fromEntries(Object.entries(bundle.bricks).map(([key, brick]) => {
    if (brick.kind !== 'collection') return [key, brick]
    const items = brick.items.map(({ source, ...item }) => (options.keepSource && source !== undefined ? { ...item, source } : item))
    return [key, { ...brick, items }]
  }))
  return { ...bundle, bricks }
}

/**
 * One bundle per locale from the files, built by the core's buildBundle, so visibility, order, URLs
 * and fallbacks follow the same rules as platform content. Revisions are 0: files have no history.
 * @internal Loaded by the Ginko module and CLI; sites do not import it.
 */
export async function buildFileBundles(options: BuildOptions): Promise<BuildResult> {
  const { contentDir, publicDir, schema, now = new Date() } = options
  const files = fileSchema(schema)
  // The icon set only for a site whose file bricks have an icon text: the site's own installed copy.
  const iconBrick = brickWithIcons(files)
  const drawingOf = iconBrick ? installedIcons(options.rootDir ?? dirname(contentDir)) : undefined
  const { entries, entryFiles, files: fileInfo, images, errors, warnings, notes } = await readContent(contentDir, publicDir, files, { ...options, now, ...(drawingOf ? { icons: (name: string) => drawingOf(name) !== undefined } : {}) })
  if (iconBrick && !drawingOf) notes.push({ code: 'content.iconsUnchecked', file: files.bricks[iconBrick]!.kind === 'collection' ? `${iconBrick}/` : iconBrick, message: 'Icon names are checked only for their form, and pages draw no icon from the bundle: add @iconify-json/lucide to the site (pnpm add @iconify-json/lucide) to check them against the set and to carry their drawings.' })
  const imageFiles = new Set<string>()
  if (options.imageDir) await addVariants(fileInfo, images, publicDir, options.imageDir, imageFiles)
  const build = (locale: Locale) => buildBundle({
    schema: files, requestedLocale: locale, entries, files: (id) => fileInfo[id],
    schemaRev: 0, contentRev: 0, generatedAt: now.toISOString(), today: todayIn(schema.timeZone, now),
    ...(options.keepEnded ? { keepEnded: true } : {}),
  })
  // A Markdown field beside the body is still a text: a bundle carries the tree of every one (not for `markdown: 'text'`).
  const trees = async (bundle: Bundle) => (options.markdown === 'text' ? bundle : withMarkdownTrees(bundle, files))
  // Links to an entry left out of a language (not translated) go to its main-language page.
  const main = await trees(build(schema.locales[0]!))
  const bundles: Partial<Record<Locale, Bundle>> = {}
  for (const locale of schema.locales) {
    const bundle = resolveRouteLinks(locale === main.locale ? main : await trees(build(locale)), files, main)
    bundles[locale] = drawingOf ? withIcons(bundle, files, drawingOf) : bundle
  }
  return { bundles, images, imageFiles, errors, warnings, notes, entryFiles }
}

/** The first brick with a text of `format: 'icon'` (a list or rows cell included), or undefined. */
function brickWithIcons(schema: Schema): string | undefined {
  const has = (field: Field): boolean => (field.type === 'text' && field.format === 'icon') || ((field.type === 'list' || field.type === 'rows') && Object.values(field.of).some(has))
  return Object.keys(schema.bricks).find((key) => Object.values(schema.bricks[key]!.fields).some(has))
}

export interface BuildOptions extends ReadOptions {
  /** The site's `content/` folder. */
  contentDir: string
  /** The site's `public/` folder. */
  publicDir: string
  schema: Schema
  /** Where the WebP variants of the site's images are written (the folder served at `/_ginko/img`). Without it, no variants are made. */
  imageDir?: string
  /** The site's folder, where an installed `@iconify-json/lucide` is looked up. Default: the folder that holds `contentDir`. */
  rootDir?: string
  /** For `ginko check`: keep the entries that ended, without an address, so their links are checked too (core `buildBundle`). */
  keepEnded?: boolean
}

export interface BuildResult {
  /** One bundle per locale of the schema. */
  bundles: Partial<Record<Locale, Bundle>>
  /** Co-located Markdown images: served URL to absolute path. */
  images: Map<string, string>
  /** Every WebP variant file name that was written to `imageDir`. */
  imageFiles: Set<string>
  errors: ContentError[]
  /** Problems that do not stop a build but should be fixed (`ReadResult.warnings`). */
  warnings: ContentError[]
  /** Things worth a look that do not stop a build (`ReadResult.notes`). */
  notes: ContentError[]
  /** The files of each entry by language (`ReadResult.entryFiles`): `ginko check` names them in its link problems. */
  entryFiles: Record<string, Partial<Record<Locale, string>>>
}

/**
 * WebP copies (480, 960, 1600 px, narrower than the image) of the images in `public/` that frontmatter fields use
 * (set on their `FileInfo`, so image values carry `variants`) and of the co-located images in Markdown.
 * `names` receives every variant file name. Logs one line with the count and time when something was encoded.
 */
async function addVariants(fileInfo: Record<string, FileInfo>, images: Map<string, string>, publicDir: string, imageDir: string, names: Set<string>) {
  mkdirSync(imageDir, { recursive: true })
  const started = performance.now()
  const counter = { encoded: 0 }
  const jobs: (() => Promise<void>)[] = []
  for (const file of Object.values(fileInfo)) {
    if (!file.width) continue
    const abs = join(publicDir, file.url.replace(/^\/+/, ''))
    jobs.push(async () => {
      const variants = await makeVariants(abs, hashOf(readFileSync(abs)), file.width!, imageDir, names, counter)
      if (variants.length) file.variants = variants
    })
  }
  for (const [url, abs] of images) {
    jobs.push(async () => {
      const info = imageInfo(head(abs, 64 * 1024))
      if (info) await makeVariants(abs, basename(url, extname(url)), info.width, imageDir, names, counter)
    })
  }
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map((job) => job()))
  if (counter.encoded) console.log(`[ginko] ${counter.encoded} image variants (WebP) in ${((performance.now() - started) / 1000).toFixed(1)} s`)
}
