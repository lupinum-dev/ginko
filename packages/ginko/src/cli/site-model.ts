// `ginko model`: what a site is made of, read from its files, for a person (text on stderr) and a tool (the JSON line).
// The bricks are `serializeSchema`'s; the addresses come from the functions the Nuxt module registers the routes with
// (nuxt/pages.ts `pagePaths`, ginko-i18n `localizePath`); "read in" is a plain scan of `useGinko*('…')` string literals
// over app/**: it says which files name a brick, not which page shows it.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { localizePath, resolveConfig } from '@lupinum/ginko-i18n/core'
import { serializeSchema, type Brick, type Field, type Schema, type SiteInput } from '../core/index.ts'
import { pagePaths } from '../nuxt/pages.ts'
import { CliError } from './model.ts'

/** A brick as `serializeSchema` stores it, plus where its entries live: a `content/…` file or folder, or `Studio`. */
export type ModelBrick = Brick & { home: string }

/** A Vue page: its file, its route in ginko.config.ts form, and its served address per language when ginko.config.ts gives it one. */
export interface ModelPage { file: string; route: string; paths?: Record<string, string> }

/** The JSON line of `ginko model`. */
export interface SiteModel {
  site: string
  /** The main language first. */
  locales: string[]
  bricks: Record<string, ModelBrick>
  pages: ModelPage[]
  /** Brick → the files under app/ that name it in a `useGinko*('…')` call. */
  reads: Record<string, string[]>
}

/** The brick keys whose value is a time rule: printed in the config's own form, so a new option needs no new text. */
const RULES: readonly string[] = ['repeats', 'showUntil', 'timeline']
const SCANNED = /\.(vue|ts|js|mjs|tsx|jsx)$/
const READ = /useGinko\w*\(\s*['"]([^'"]+)['"]/g

/** The served address per language of a route in ginko.config.ts form, as the Nuxt module registers it; undefined when the config gives it none. */
function servedPaths(schema: Schema): (route: string) => Record<string, string> | undefined {
  const i18n = resolveConfig({ locales: [...schema.locales], defaultLocale: schema.locales[0] })
  return (route) => {
    const paths = pagePaths(schema, route)
    return paths && Object.fromEntries(Object.entries(paths).map(([locale, path]) => [locale, localizePath(path, locale, i18n)]))
  }
}

export async function siteModel(root: string, config: SiteInput): Promise<{ model: SiteModel; text: string }> {
  const schema = serializeSchema(config)
  const served = servedPaths(schema)
  const singles = await singleFiles(root, schema)
  const bricks = Object.fromEntries(Object.entries(schema.bricks).map(([key, brick]): [string, ModelBrick] => {
    const home = brick.source !== 'files' ? 'Studio' : brick.kind === 'collection' ? `content/${key}/` : singles[key] ? `content/${singles[key]}` : `content/${key}.* (no file)`
    return [key, { ...brick, home }]
  }))
  const app = join(root, 'app')
  const pagesDir = join(app, 'pages')
  const pages = filesIn(pagesDir).filter((file) => file.endsWith('.vue')).map((file): ModelPage => {
    const route = routeOf(relative(pagesDir, file))
    const paths = served(route)
    return { file: posix(relative(root, file)), route, ...(paths ? { paths } : {}) }
  })
  const reads: Record<string, string[]> = Object.fromEntries(Object.keys(schema.bricks).map((key) => [key, []]))
  for (const file of filesIn(app).filter((f) => SCANNED.test(f))) {
    const names = new Set([...readFileSync(file, 'utf8').matchAll(READ)].map((m) => m[1]!))
    for (const name of names) if (Object.hasOwn(reads, name)) reads[name]!.push(posix(relative(root, file)))
  }
  const model: SiteModel = { site: schema.site, locales: [...schema.locales], bricks, pages, reads }
  return { model, text: modelText(model, schema) }
}

/** The text of `ginko model`: the site, one block per brick in config order, then the pages. Wraps at `width` columns. */
export function modelText(model: SiteModel, schema: Schema, width = 100): string {
  const served = servedPaths(schema)
  const main = model.locales[0]!
  const out: string[] = []
  const line = (label: string, value: string) => out.push(...wrap(`  ${label.padEnd(10)}  `, value, width))
  const addresses = (paths: Record<string, string>) => Object.entries(paths).map(([locale, path]) => `${locale} ${path}`).join(' · ')
  out.push(`${model.site} · locales ${model.locales.map((l, i) => (i === 0 ? `${l} (main)` : l)).join(', ')}`, '')
  for (const [key, brick] of Object.entries(model.bricks)) {
    out.push(`${key} · ${brick.kind} · ${brick.home}`)
    const route = brick.kind === 'collection' ? brick.route?.[main] : undefined
    const routePaths = route === undefined ? undefined : served(route)
    if (routePaths) line('address', addresses(routePaths))
    const preview = brick.preview === undefined ? undefined : schema.pages[brick.preview]?.[main]
    if (brick.preview !== undefined) line('preview', preview === undefined ? brick.preview : `${brick.preview} (${served(preview)?.[main] ?? preview})`)
    line('fields', fieldsText(brick.fields))
    for (const [rule, value] of Object.entries(brick)) if (RULES.includes(rule) && value !== undefined) line(rule, literal(value))
    if (brick.tasks?.length) line('tasks', brick.tasks.map(taskText).join(' · '))
    line('read in', model.reads[key]?.length ? model.reads[key]!.join(', ') : '(no file names it)')
    out.push('')
  }
  if (model.pages.length) {
    out.push('pages')
    const column = Math.max(...model.pages.map((page) => page.file.length)) + 3
    for (const page of model.pages) out.push(...wrap(`  ${page.file.padEnd(column)}`, page.paths ? addresses(page.paths) : `${page.route} (not in ginko.config.ts)`, width))
    out.push('')
  }
  out.push('* required · everything as data: ginko model --json')
  return `${out.join('\n')}\n`
}

/** `name* type`, children of rows and lists in `{ }`, a slug as `slug(<source field>)`. */
function fieldsText(fields: Record<string, Field>): string {
  return Object.entries(fields).map(([name, field]) => {
    const required = 'optional' in field && field.optional ? '' : '*'
    const type = field.type === 'slug' ? `slug(${field.from})` : field.type === 'rows' ? `rows(${field.rows})` : field.type
    const children = field.type === 'rows' || field.type === 'list' ? ` { ${fieldsText(field.of)} }` : ''
    return `${name}${required} ${type}${children}`
  }).join(', ')
}

/** `id (kind, from=@today until=@today, asks name)`; a period task `id (period current)`. */
function taskText(task: NonNullable<Brick['tasks']>[number]): string {
  if (task.kind === 'period') return `${task.id} (period ${task.period})`
  const when = task.kind === 'edit' && task.when ? Object.entries(task.when) : []
  const fixed = when.filter(([, value]) => value !== 'ask').map(([key, value]) => `${key}=${String(value)}`)
  const asks = when.filter(([, value]) => value === 'ask').map(([key]) => key)
  return `${task.id} (${[task.kind, fixed.join(' '), asks.length ? `asks ${asks.join(' ')}` : ''].filter(Boolean).join(', ')})`
}

/** A value as a JS object literal: single quotes, keys unquoted where they are names. */
export function literal(value: unknown): string {
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
  if (Array.isArray(value)) return `[${value.map(literal).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined)
    if (!entries.length) return '{}'
    return `{ ${entries.map(([k, v]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : literal(k)}: ${literal(v)}`).join(', ')} }`
  }
  return String(value)
}

/** `prefix` then `value`, broken at spaces so no line passes `width`; a continued line starts under the value. */
function wrap(prefix: string, value: string, width: number): string[] {
  const lines: string[] = []
  let current = prefix
  let empty = true
  for (const word of value.split(' ')) {
    if (!empty && current.length + 1 + word.length > width) {
      lines.push(current)
      current = ' '.repeat(prefix.length) + word
    } else current += (empty ? '' : ' ') + word
    empty = false
  }
  lines.push(current)
  return lines
}

/** The route of a page file in ginko.config.ts form: `events/[slug].vue` → `/events/[slug]`, `index.vue` → `/`. */
function routeOf(file: string): string {
  const parts = file.replace(/\.vue$/, '').split(sep).filter((part) => !/^\(.*\)$/.test(part))
  if (parts.at(-1) === 'index') parts.pop()
  return `/${parts.join('/')}`
}

/** Every file below `dir`, sorted; none when it does not exist. */
function filesIn(dir: string): string[] {
  let names: string[]
  try { names = readdirSync(dir).sort() } catch { return [] }
  return names.flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesIn(path) : [path]
  })
}

const posix = (path: string) => path.split(sep).join('/')

/** The main-language file of each single file brick, as the content reader finds it (`content/hours.yml`). */
async function singleFiles(root: string, schema: Schema): Promise<Record<string, string>> {
  const files = { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).filter(([, brick]) => brick.source === 'files' && brick.kind === 'single')) }
  if (!Object.keys(files.bricks).length) return {}
  let content: typeof import('@lupinum/ginko-content')
  try {
    content = await import('@lupinum/ginko-content')
  } catch (error) {
    if ((error as { code?: string }).code !== 'ERR_MODULE_NOT_FOUND') throw error
    throw new CliError('Install @lupinum/ginko-content to read file content.', 'USAGE')
  }
  // Drafts too: a single marked `$draft` still lives in its file.
  const { entryFiles } = await content.readContent(join(root, 'content'), join(root, 'public'), files, { markdown: 'text', drafts: true })
  return Object.fromEntries(Object.keys(files.bricks).flatMap((key) => (entryFiles[key]?.[schema.locales[0]!] ? [[key, entryFiles[key]![schema.locales[0]!]!]] : [])))
}
