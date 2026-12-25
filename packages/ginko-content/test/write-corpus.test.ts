// The writer over every content file of the templates and sites/docs (D171, D172): unchanged data gives the file's
// own bytes back, and the new-file form reads back to the same entries and is stable.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { serializeSchema, type Schema } from '@lupinum/ginko/internal'
import { loadConfig } from '../../ginko/src/cli/config.ts'
import { readContent, type ReadOptions } from '../src/read.ts'
import { newEntryFile, writeEntryFile, type FileEntry } from '../src/write.ts'

const root = resolve(import.meta.dirname, '../../..')
const sites = [...readdirSync(join(root, 'templates')).filter((name) => !name.startsWith('_') && !name.includes('.')).map((name) => `templates/${name}`), 'sites/docs']
// A fixed day before the dated changes of the templates, so no change is written into the values while reading.
const options: ReadOptions = { markdown: 'text', drafts: true, now: new Date('2026-01-01T00:00:00Z') }

async function siteOf(dir: string) {
  const schema: Schema = serializeSchema(await loadConfig(join(root, dir, 'ginko.config.ts')))
  return { schema, content: join(root, dir, 'content'), public: join(root, dir, 'public') }
}

/** Every source file of every entry: the brick, the entry, the locale and the path under content/. */
function filesOf(entries: Record<string, FileEntry[]>) {
  return Object.entries(entries).flatMap(([brick, list]) => list.flatMap((entry) => Object.entries(entry.sources ?? {}).map(([locale, source]) => ({ brick, entry, locale, file: source!.slice(source!.lastIndexOf('content/') + 'content/'.length) }))))
}

/** The entry as files carry it: not where and when the file was written. */
/** The focus points the read found, by path: the writer writes them into every image value that shows the file. */
const focusOf = (files: Record<string, { focus?: { x: number; y: number } }>) => Object.fromEntries(Object.entries(files).flatMap(([path, file]) => (file.focus ? [[path, file.focus]] : [])))

const content = (entries: Record<string, FileEntry[]>) => Object.fromEntries(Object.entries(entries).map(([brick, list]) => [brick, list.map(({ sources: _s, updatedAt: _u, ...entry }) => entry)]))

// Every page of a site is read and written several times, so the time grows with the docs: more than the default 5 s on a busy computer.
describe.each(sites)('%s', { timeout: 30_000 }, (dir) => {
  // Wrong behaviour caught: a pull rewrites files whose content did not change (quoting, comments, key order, body).
  it('writes every file back byte for byte when its data did not change', async () => {
    const site = await siteOf(dir)
    const read = await readContent(site.content, site.public, site.schema, options)
    expect(read.errors).toEqual([])
    const differ: string[] = []
    const files = filesOf(read.entries)
    for (const { brick, entry, locale, file } of files) {
      const existing = readFileSync(join(site.content, file), 'utf8')
      const out = await writeEntryFile({ schema: site.schema, brick, entry, locale, file, existing, contentDir: site.content, images: read.images, fileFocus: focusOf(read.files) })
      if (out !== existing) differ.push(file)
      }
    expect(differ).toEqual([])
    expect(files.length).toBeGreaterThan(0)
  })

  // Wrong behaviour caught: a new file loses or changes a value, or a second write changes the bytes again.
  it('writes new files that read back to the same entries, and the same bytes a second time', async () => {
    const site = await siteOf(dir)
    const first = await readContent(site.content, site.public, site.schema, options)
    const copy = join(mkdtempSync(join(tmpdir(), 'ginko-write-')), 'content')
    cpSync(site.content, copy, { recursive: true })
    const written = new Map<string, string>()
    for (const { brick, entry, locale, file } of filesOf(first.entries)) {
      const text = await writeEntryFile({ schema: site.schema, brick, entry, locale, file, contentDir: site.content, images: first.images, fileFocus: focusOf(first.files) })
      // A translation that translates nothing is no file of its own.
      if (text === undefined) { rmSync(join(copy, file)); continue }
      written.set(file, text)
      writeFileSync(join(copy, file), text)
    }
    const again = await readContent(copy, site.public, site.schema, options)
    expect(again.errors).toEqual([])
    expect(content(again.entries)).toEqual(content(first.entries))
    expect(focusOf(again.files)).toEqual(focusOf(first.files))
    for (const { brick, entry, locale, file } of filesOf(again.entries)) {
      expect(await writeEntryFile({ schema: site.schema, brick, entry, locale, file, contentDir: copy, images: again.images, fileFocus: focusOf(again.files) }), file).toBe(written.get(file))
    }
  })
})

/**
 * The three contracts hold platform data, not files. Written as new files and read back, each entry must be the same,
 * except for exactly three things files cannot hold (W10): list row `_id`s (the reader gives position ids), prints (the
 * reader marks every present translation as current) and upload ids (an image or file value names its path under
 * `public/` through the file map). Beside them, a file entry carries where and when its file was written (`sources`,
 * `updatedAt`), and the reader gives every collection entry a rank: `order` is compared where the brick's order is manual
 * and the platform entry has one. A manual entry without one gets its rank from the file name, in the list's order.
 */
describe.each(['industrie', 'restaurant', 'saas'])('contract %s', (name) => {
  // Wrong behaviour caught: a brick or a value the platform holds cannot be written as a file, or is changed on the way.
  it('writes every entry as files that read back to the same entry', async () => {
    const plain = JSON.parse(readFileSync(join(root, 'contracts', name, 'schema.json'), 'utf8')) as Schema
    const schema: Schema = { ...plain, bricks: Object.fromEntries(Object.entries(plain.bricks).map(([key, brick]) => [key, { ...brick, source: 'files' as const }])) }
    const stored = JSON.parse(readFileSync(join(root, 'contracts', name, 'data.json'), 'utf8')) as Record<string, FileEntry[]>
    // Files name an entry `<brick>/<name>` (D96); the contracts keep platform ids, so ids and refs are mapped first.
    const named = new Map(Object.entries(stored).flatMap(([brick, list]) => (schema.bricks[brick]!.kind === 'collection' ? list.map((e) => [e.id, `${brick}/${e.id}`] as const) : [])))
    const data = JSON.parse(JSON.stringify(stored), (_key, value: unknown) => (typeof value === 'string' && named.has(value) ? named.get(value) : value)) as Record<string, FileEntry[]>
    const dir = mkdtempSync(join(tmpdir(), 'ginko-contract-'))
    const ids = new Set<string>()
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(collect)
      else if (value && typeof value === 'object') {
        const file = (value as Record<string, unknown>).file
        if (typeof file === 'string' && !file.startsWith('/')) ids.add(file)
        Object.values(value).forEach(collect)
      }
    }
    collect(data)
    const filePaths = Object.fromEntries([...ids].map((id) => [id, `/media/${id}.png`]))
    for (const path of Object.values(filePaths)) { mkdirSync(dirname(join(dir, 'public', path)), { recursive: true }); writeFileSync(join(dir, 'public', path), '') }
    const names = new Map<string, string[]>()
    for (const [brick, list] of Object.entries(data)) {
      const folder = schema.bricks[brick]!.kind === 'collection' ? brick : ''
      for (const entry of list) {
        for (const locale of schema.locales) {
          const file = newEntryFile(schema, brick, entry, locale, names.get(folder) ?? [])
          const text = await writeEntryFile({ schema, brick, entry, locale, file, filePaths })
          if (text === undefined) continue
          mkdirSync(dirname(join(dir, 'content', file)), { recursive: true })
          writeFileSync(join(dir, 'content', file), text)
          names.set(folder, [...(names.get(folder) ?? []), file.slice(folder ? folder.length + 1 : 0)])
        }
      }
    }
    const back = await readContent(join(dir, 'content'), join(dir, 'public'), schema, { ...options, now: new Date('2026-01-01T00:00:00Z') })
    expect(back.errors).toEqual([])
    const paths = new Map(Object.entries(filePaths))
    const ranked = new Set(Object.values(data).flatMap((list) => list.filter((entry) => entry.order !== undefined).map((entry) => entry.id)))
    const comparable = (brick: string, entry: FileEntry) => {
      const manual = (schema.bricks[brick] as { order?: unknown }).order === 'manual'
      const { prints: _p, sources: _s, updatedAt: _u, order, ...rest } = entry
      return JSON.parse(JSON.stringify({ ...rest, ...(manual && order !== undefined && ranked.has(entry.id) ? { order } : {}) }, (key, value: unknown) => (key === '_id' ? undefined : key === 'file' && typeof value === 'string' ? (paths.get(value) ?? value) : value)))
    }
    for (const [brick, list] of Object.entries(data)) {
      const read = new Map((back.entries[brick] ?? []).map((entry) => [entry.id, entry]))
      for (const entry of list) {
        const got = read.get(entry.id)
        expect(got && comparable(brick, got), `${brick} ${entry.id}`).toEqual(comparable(brick, entry))
      }
      const unranked = list.filter((entry) => !ranked.has(entry.id)).map((entry) => read.get(entry.id)?.order ?? 0)
      if ((schema.bricks[brick] as { order?: unknown }).order === 'manual') expect(unranked, `${brick} keeps the list's order`).toEqual([...unranked].sort((a, b) => a - b))
    }
  })
})
