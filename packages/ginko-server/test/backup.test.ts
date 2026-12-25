// @vitest-environment node
// (Node, not edge-runtime: sharp in the upload pipeline of imported originals reads only Node's own byte arrays.)
// Export, import and pull (SPEC 9, 12): GET /export, `ginko export` against it, and the import into a
// second backend. Two convex-test backends stand for production and the local platform.
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeFunctionReference } from 'convex/server'
import sharp from 'sharp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkImport, importSite } from '../../../packages/ginko/src/cli/import.ts'
import { main } from '../../../packages/ginko/src/cli/index.ts'
import { main as local } from '../../../packages/ginko/src/cli/monorepo.ts'
import { exportSite } from '../../../packages/ginko/src/cli/export.ts'
import type { Runner } from '../../../packages/ginko/src/cli/local.ts'
import { createPlatform } from '../../../packages/ginko/src/cli/platform.ts'
import type { SiteExport } from '../../../packages/ginko/src/cli/model.ts'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { printOf } from '@lupinum/ginko/internal'
import { waitingSum } from '../convex/lib/waiting'
import { errorOf, opId, setup } from './setup'

type Setup = Awaited<ReturnType<typeof setup>>

const PLATFORM = 'https://platform.test'
const STORAGE = 'https://some-deployment.convex.cloud/api/storage/'

const dirs: string[] = []
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'ginko-backup-test-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function pushKey(s: Setup, scopes: ('release' | 'pull' | 'check' | 'export')[], who: 'owner' | 'stranger' = 'owner') {
  const site = who === 'owner' ? 'restaurant' : 'andere'
  return (await s.as[who].mutation(api.release.createPushKey, { site, label: 'Sicherung', scopes })).key
}

function getExport(s: Setup, key: string | undefined, site = 'restaurant') {
  return s.t.fetch(`/export?site=${site}`, { headers: key ? { authorization: `Bearer ${key}` } : {} })
}

/** A ready upload with real bytes in storage. A processed image keeps its original mime and has a WebP copy. */
async function readyUpload(s: Setup, opts: { name: string; mime: string; original: string; processed?: string; status?: 'ready' | 'processing' }) {
  return s.t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob([opts.original], { type: opts.mime }))
    const processedId = opts.processed === undefined ? undefined : await ctx.storage.store(new Blob([opts.processed], { type: 'image/webp' }))
    return ctx.db.insert('uploads', {
      site: s.site, uploader: 'u-wirtin', storageId, ...(processedId ? { processedId } : {}), name: opts.name,
      size: (opts.processed ?? opts.original).length, mime: opts.mime,
      ...(opts.processed === undefined ? {} : { width: 640, height: 480 }),
      status: opts.status ?? 'ready', attempts: 0,
    })
  })
}

/** Points an entry's data at uploads and keeps the file references in step, as a save does. */
async function setFiles(s: Setup, entry: Id<'entries'>, patch: Record<string, unknown>, files: Id<'uploads'>[]) {
  await s.t.run(async (ctx) => {
    const row = (await ctx.db.get(entry))!
    await ctx.db.patch(entry, { data: { ...(row.data as object), ...patch } })
    for (const file of files) await ctx.db.insert('fileRefs', { site: s.site, file, holder: 'entry', holderId: entry })
  })
}

/**
 * "Production": the corpus plus two images in the gallery (one of them also on an event), a deleted
 * menu entry, and uploads that must stay out of the export (unreferenced, still processing).
 */
async function production() {
  const s = await setup()
  const kitchen = await readyUpload(s, { name: 'kueche.jpg', mime: 'image/jpeg', original: 'original-jpeg-1', processed: 'webp-bytes-kitchen' })
  const dining = await readyUpload(s, { name: 'gastraum.png', mime: 'image/png', original: 'original-png-2', processed: 'webp-bytes-dining' })
  await readyUpload(s, { name: 'unbenutzt.pdf', mime: 'application/pdf', original: '%PDF-1.4 unbenutzt' })
  const pending = await readyUpload(s, { name: 'wartet.jpg', mime: 'image/jpeg', original: 'pending', status: 'processing' })

  await setFiles(s, s.entries.gallery!, {
    images: [
      { _id: 'galA', image: { file: kitchen, alt: { de: 'Küche', en: 'Kitchen' } } },
      { _id: 'galB', image: { file: dining, alt: { de: 'Gastraum' } } },
    ],
  }, [kitchen, dining])
  await setFiles(s, s.entries.weinabend!, { image: { file: kitchen, alt: { de: 'Küche beim Weinabend' } } }, [kitchen])
  await setFiles(s, s.entries.sommerfest!, { image: { file: pending, alt: { de: 'Noch nicht fertig' } } }, [pending])
  await s.t.run((ctx) => ctx.db.patch(s.entries['menu-saibling']!, { deletedAt: Date.parse('2026-10-07T12:00:00Z'), lifeRev: 2 }))
  return { s, kitchen, dining }
}

/** The fetch of the CLI: the platform's routes and the signed storage URLs of a backend. */
function fetchOf(s: Setup) {
  return async (input: string, init?: RequestInit) => {
    if (input.startsWith(STORAGE)) {
      // convex-test puts the file's SHA-256 into the URL where the real backend puts a signature.
      const sha = input.slice(STORAGE.length)
      const bytes = await s.t.run(async (ctx) => {
        const row = (await ctx.db.system.query('_storage').collect()).find((f) => f.sha256 === sha)
        return row ? (await ctx.storage.get(row._id))?.arrayBuffer() ?? null : null
      })
      return bytes ? new Response(bytes) : new Response(null, { status: 404 })
    }
    const { pathname, search } = new URL(input)
    return s.t.fetch(pathname + search, init)
  }
}

/** The local platform as the CLI sees it: functions by their `convex run` names, storage by upload. */
function localOf(s: Setup) {
  const calls: string[] = []
  const run: Runner = async (fn, args) => {
    calls.push(fn)
    // `convex run` runs both kinds; convex-test needs to know which one.
    return fn === 'seed:importBatch' ? s.t.action(makeFunctionReference<'action'>(fn), args) : s.t.mutation(makeFunctionReference<'mutation'>(fn), args)
  }
  const upload = (_url: string, bytes: Uint8Array, mime: string) => s.t.run((ctx) => ctx.storage.store(new Blob([bytes], { type: mime })))
  return { run, upload, calls }
}

async function exportOf(s: Setup, dir: string) {
  const key = await pushKey(s, ['export'])
  const platform = createPlatform({ url: PLATFORM, key, fetch: fetchOf(s) })
  return exportSite({ platform, site: 'restaurant', dir, fetch: (url) => fetchOf(s)(url), log: () => undefined })
}

describe('GET /export', () => {
  it('refuses a missing key, a key of another site and a key without scope export or pull', async () => {
    const { s } = await production()
    const stranger = await pushKey(s, ['export'], 'stranger')
    const releaseOnly = await pushKey(s, ['release', 'check'])
    const cases: [string, Response, number, string][] = [
      ['no key', await getExport(s, undefined), 401, 'UNAUTHORIZED'],
      ['key of another site', await getExport(s, stranger), 403, 'FORBIDDEN'],
      ['key without scope', await getExport(s, releaseOnly), 403, 'FORBIDDEN'],
    ]
    for (const [name, response, status, code] of cases) {
      expect([name, response.status, ((await response.json()) as { code: string }).code]).toEqual([name, status, code])
    }
    expect((await getExport(s, await pushKey(s, ['export']), 'andere')).status).toBe(403)
    expect((await s.t.fetch('/export', { headers: { authorization: `Bearer ${await pushKey(s, ['pull'])}` } })).status).toBe(400)
  })

  it('answers with every entry including deleted ones and with the ready files that entries use', async () => {
    const { s, kitchen, dining } = await production()
    const response = await getExport(s, await pushKey(s, ['pull']))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      format: number; site: string; entries: { id: string; brick: string; deletedAt?: number; rev: number; prints: object }[]
      files: { id: string; name: string; mime: string; size: number; width?: number; url: string }[]
    }
    expect(body).toMatchObject({ format: 1, site: 'restaurant', name: 'Gasthaus zur Linde', schemaRev: 1, contentRev: 1 })
    const all = await s.t.run((ctx) => ctx.db.query('entries').collect())
    expect(body.entries).toHaveLength(all.length)
    expect(body.entries.find((e) => e.id === s.entries['menu-saibling'])).toMatchObject({ brick: 'menu', deletedAt: Date.parse('2026-10-07T12:00:00Z'), rev: 1 })
    expect(body.entries.find((e) => e.id === s.entries['menu-dal'])).not.toHaveProperty('deletedAt')
    // Unreferenced and unfinished uploads stay out; a processed image is described by its WebP copy.
    expect(body.files.map((f) => f.id).sort()).toEqual([kitchen, dining].sort())
    expect(body.files.find((f) => f.id === kitchen)).toMatchObject({ name: 'kueche.jpg', mime: 'image/webp', size: 'webp-bytes-kitchen'.length, width: 640 })
    expect(body.files.every((f) => f.url.startsWith(STORAGE))).toBe(true)
  })
})

describe('backup.download (Studio, Team > Sicherung)', () => {
  // Wrong behaviour caught (admin-3): an owner without the CLI had no way to get a copy; a staff member must not get
  // every entry (also of areas they cannot open); and the Studio's ZIP must hold what `ginko export` and the import read.
  it('refuses staff and gives owners and admins the snapshot GET /export gives', async () => {
    const { s } = await production()
    expect(await errorOf(s.as.cook.query(api.backup.download, { site: 'restaurant' }))).toMatchObject({ code: 'FORBIDDEN', key: 'errors.backupOwnersOnly' })
    const { exportedAt: _, ...fromCli } = await s.t.query(internal.backup.snapshot, { site: s.site })
    for (const who of ['owner', 'admin'] as const) {
      const { exportedAt, ...answer } = await s.as[who].query(api.backup.download, { site: 'restaurant' })
      expect(answer).toEqual(fromCli)
      expect(typeof exportedAt).toBe('string')
    }
    expect(fromCli.files).toHaveLength(2)
  })
})

describe('ginko export', () => {
  it('writes export.json and every file, prints one JSON line and never the key', async () => {
    const { s, kitchen, dining } = await production()
    const key = await pushKey(s, ['export'])
    const out = join(await tempDir(), 'backup')
    const stdout: string[] = []
    const logs: string[] = []
    const code = await main(['export', out], {
      env: { GINKO_PLATFORM: PLATFORM, GINKO_KEY: key }, git: async () => '', stdout: (t) => stdout.push(t), log: (l) => logs.push(l), fetch: fetchOf(s),
    })
    expect(code).toBe(0)
    expect(JSON.parse(stdout.join(''))).toEqual({ ok: true, dir: out, entries: expect.any(Number), files: 2 })
    expect(stdout.join('') + logs.join('\n')).not.toContain(key)

    const written = JSON.parse(await readFile(join(out, 'export.json'), 'utf8')) as SiteExport
    expect(written.entries).toHaveLength(JSON.parse(stdout.join('')).entries)
    expect(written.files.every((f) => !('url' in f))).toBe(true)
    expect(JSON.stringify(written)).not.toContain(STORAGE)
    expect(written.files.map((f) => f.path).sort()).toEqual([`files/${kitchen}.webp`, `files/${dining}.webp`].sort())
    expect(await readFile(join(out, `files/${kitchen}.webp`), 'utf8')).toBe('webp-bytes-kitchen')
    expect((await readdir(join(out, 'files'))).length).toBe(2)
  })

  it('refuses a folder that already holds something, before it asks the platform, and keeps its content', async () => {
    const { s } = await production()
    const key = await pushKey(s, ['export'])
    const out = await tempDir()
    await writeFile(join(out, 'wichtig.txt'), 'bleibt')
    const requests: string[] = []
    const logs: string[] = []
    expect(await main(['export', out], {
      env: { GINKO_PLATFORM: PLATFORM, GINKO_KEY: key }, git: async () => '', stdout: () => undefined, log: (l) => logs.push(l),
      fetch: async (input, init) => { requests.push(input); return fetchOf(s)(input, init) },
    })).toBe(2)
    expect(logs.join('\n')).toMatch(/is not empty/)
    expect(requests).toEqual([])
    expect(await readFile(join(out, 'wichtig.txt'), 'utf8')).toBe('bleibt')
  })

  it('stops on a file with the wrong number of bytes and leaves no folder that looks finished', async () => {
    const { s } = await production()
    const key = await pushKey(s, ['export'])
    const out = join(await tempDir(), 'backup')
    const cut = fetchOf(s)
    const logs: string[] = []
    expect(await main(['export', out], {
      env: { GINKO_PLATFORM: PLATFORM, GINKO_KEY: key }, git: async () => '', stdout: () => undefined, log: (l) => logs.push(l),
      fetch: async (input, init) => (input.startsWith(STORAGE) ? new Response('zu kurz') : cut(input, init)),
    })).toBe(3)
    expect(logs.join('\n')).toMatch(/is incomplete/)
    await expect(readdir(out)).rejects.toThrow()
  })
})

/** The bundle without what must differ between two backends: revisions, time, entry ids and file URLs. */
async function bundleOf(s: Setup, locale: string) {
  const bundle = (await (await s.t.fetch(`/bundle/restaurant?format=4&locale=${locale}`)).json()) as {
    schemaRev: number; contentRev: number; generatedAt: string; bricks: Record<string, { items?: { id?: string }[] }>
  }
  const { schemaRev: _a, contentRev: _b, generatedAt: _c, ...rest } = bundle
  for (const brick of Object.values(rest.bricks)) brick.items = brick.items?.map(({ id: _id, ...item }) => item)
  return JSON.parse(JSON.stringify(rest).replace(/https:\/\/some-deployment\.convex\.cloud\/api\/storage\/[a-z0-9]+/g, '<file>')) as unknown
}

describe('export → import round trip (SPEC 12)', () => {
  it('gives the imported site the same bundle, new ready uploads, deleted entries and exact counters', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const { s: prod, kitchen } = await production()
    // The Files library description must survive the backup (it is the default text of every use).
    await prod.as.owner.mutation(api.files.setAlt, { site: 'restaurant', file: kitchen, locale: 'de', text: 'Ein Hund' })
    const local = await setup() // the plain corpus, without the gallery images and the deletion: import must replace it
    const dir = await tempDir()
    await exportOf(prod, dir)
    // An hour later: an imported entry keeps when it last changed, not the import time (the bundle's updatedAt).
    vi.setSystemTime(Date.now() + 3_600_000)

    const { run, upload, calls } = localOf(local)
    // A small batch size forces several importExport calls; the files and counters must survive that.
    const done = await importSite({ dir, run, upload, log: () => undefined, batchBytes: 4000 })
    expect(calls.filter((c) => c === 'seed:importBatch').length).toBeGreaterThan(1)
    // Every batch is stored before the local content is cleared (Astra 9).
    expect(calls.lastIndexOf('seed:uploadUrl')).toBeLessThan(calls.indexOf('seed:importClear'))
    // Imported files are already processed, so the editor can show them (uploads.urls needs processedId).
    const uploadRows = await local.t.run((ctx) => ctx.db.query('uploads').collect())
    expect(uploadRows.filter((u) => u.uploader === 'import').every((u) => u.processedId === u.storageId)).toBe(true)
    expect(done.files).toBe(2)

    for (const locale of ['de', 'en']) expect(await bundleOf(local, locale)).toEqual(await bundleOf(prod, locale))

    const rows = await local.t.run(async (ctx) => ({
      entries: await ctx.db.query('entries').collect(),
      uploads: await ctx.db.query('uploads').collect(),
      refs: await ctx.db.query('fileRefs').collect(),
      slugs: await ctx.db.query('slugs').collect(),
      site: (await ctx.db.get(local.site))!,
    }))
    // Image references point to new uploads of this backend that are ready, imported and referenced.
    const gallery = rows.entries.find((e) => e.brick === 'gallery')!
    const fileIds = (gallery.data as { images: { image: { file: string } }[] }).images.map((i) => i.image.file)
    expect(fileIds).toHaveLength(2)
    const imported = rows.uploads.filter((u) => u.uploader === 'import')
    expect(imported.map((u) => u._id).sort()).toEqual([...fileIds].sort())
    expect(imported.every((u) => u.status === 'ready' && u.site === local.site && u.width === 640)).toBe(true)
    // The bytes moved with them: the first image's upload serves the exported WebP copy from the local storage.
    const first = imported.find((u) => u._id === fileIds[0])!
    expect(await local.t.run(async (ctx) => (await ctx.storage.get(first.storageId))?.text())).toBe('webp-bytes-kitchen')
    expect(first.alt).toEqual({ de: 'Ein Hund' })
    expect(rows.refs.filter((r) => r.holder === 'entry').map((r) => r.file).sort()).toEqual([...fileIds, fileIds[0]].sort())

    // Deleted entries come back deleted; the addresses are rebuilt; counters count live entries only.
    const saibling = rows.entries.find((e) => e.brick === 'menu' && e.deletedAt !== undefined)!
    expect(saibling).toMatchObject({ deletedAt: Date.parse('2026-10-07T12:00:00Z'), rev: 1 })
    expect(rows.slugs.map((slug) => `${slug.brick}/${slug.locale}/${slug.slug}`).sort()).toEqual(
      (await prod.t.run((ctx) => ctx.db.query('slugs').collect())).map((slug) => `${slug.brick}/${slug.locale}/${slug.slug}`).sort(),
    )
    const prodRows = await prod.t.run((ctx) => ctx.db.query('entries').collect())
    expect(rows.entries).toHaveLength(prodRows.length)
    expect(rows.site.entryCount).toBe(rows.entries.filter((e) => !e.deletedAt).length)
    expect(rows.site.bytes).toBe(rows.entries.filter((e) => !e.deletedAt).reduce((sum, e) => sum + e.bytes, 0))
    expect(rows.site.trashBytes).toBe(rows.entries.filter((e) => e.deletedAt).reduce((sum, e) => sum + e.bytes, 0))
  })

  // Wrong behaviour caught: one clear call sizes its work by document count, so on a site with large entries it passes a
  // mutation's read limit, fails, and leaves the local site partly emptied.
  it('clears a site that is bigger than one call by bytes, and refuses everything outside GINKO_LOCAL=1', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    await s.t.run(async (ctx) => {
      const template = (await ctx.db.get(s.entries['menu-dal']!))!
      const { _id: _i, _creationTime: _t, ...row } = template
      // 24 entries of 200,000 characters: about 4.8 MB, far fewer documents than one call took before.
      for (let i = 0; i < 24; i++) await ctx.db.insert('entries', { ...row, order: 100 + i, data: { ...(row.data as object), description: { de: 'x'.repeat(200_000) } } })
    })
    const clear = makeFunctionReference<'mutation'>('seed:importClear')
    const answers = []
    do answers.push(await s.t.mutation(clear, { site: 'restaurant' }) as { done: boolean })
    while (!answers.at(-1)!.done)
    expect(answers.length).toBeGreaterThan(1)
    expect(await s.t.run((ctx) => ctx.db.query('entries').collect())).toHaveLength(0)
    expect(await s.t.run((ctx) => ctx.db.get(s.site))).toMatchObject({ entryCount: 0, bytes: 0, contentRev: 2 })

    vi.stubEnv('GINKO_LOCAL', '')
    const keep = await setup()
    for (const [fn, args] of [['seed:importClear', { site: 'restaurant' }], ['seed:uploadUrl', { site: 'restaurant' }], ['seed:importExport', { site: 'restaurant', files: [], entries: [] }]] as const) {
      expect([fn, (await errorOf(keep.t.mutation(makeFunctionReference<'mutation'>(fn), args))).code]).toEqual([fn, 'FORBIDDEN'])
    }
    expect(await keep.t.run((ctx) => ctx.db.query('entries').collect())).not.toHaveLength(0)
  })
})

describe('import of local:files-export originals', () => {
  // Wrong behaviour caught: an original was stored as if processed (no content check, metadata kept, a 3000 px image
  // served as it is, no smaller copies), and every repeated import added the same pictures again.
  it('an original image from files-export goes through the upload pipeline', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    vi.useFakeTimers()
    const s = await setup()
    const jpeg = new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#2f7d4a' } }).jpeg().toBuffer())
    // files-export names an original by the SHA-256 of its bytes, the hash the upload pipeline records.
    const hash = createHash('sha256').update(jpeg).digest('hex')
    const store = () => s.t.run((ctx) => ctx.storage.store(new Blob([jpeg], { type: 'image/jpeg' })))
    const event = { id: 'e1', brick: 'events', kind: 'item' as const, order: 1, prints: {}, rev: 1, data: { title: { de: 'Weinabend' }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de: 'hi' }, image: { file: hash, alt: { de: 'Ein Hund' } } } }
    const importOnce = async () => s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [{ id: hash, storageId: await store(), name: 'a.jpg', mime: 'image/jpeg', size: jpeg.byteLength, sha256: hash, original: true }], entries: [event],
    })
    await importOnce()
    await s.t.finishAllScheduledFunctions(vi.runAllTimers)
    await importOnce()
    const uploads = await s.t.run((ctx) => ctx.db.query('uploads').collect())
    expect(uploads.map((u) => ({ status: u.status, width: u.width, height: u.height, processed: u.processedId !== u.storageId, variants: u.variants?.map((x) => x.width) })))
      .toEqual([{ status: 'ready', width: 2400, height: 1600, processed: true, variants: [480, 960, 1600] }])
  })
})

describe('import of an export that somebody changed', () => {
  const file = (over: object) => ({ id: 'f1', name: 'bild.webp', mime: 'image/webp', size: 4, path: 'files/f1.webp', ...over })
  async function schemaWithLink(s: Setup) {
    return s.t.run(async (ctx) => {
      const schema = structuredClone((await ctx.db.get(s.site))!.schema) as SiteExport['schema']
      schema.bricks.events!.fields.ticket = { type: 'text', label: 'Tickets', format: 'link', optional: true }
      await ctx.db.patch(s.site, { schema })
      return schema
    })
  }
  const event = (ticket: string) => ({ id: 'e1', brick: 'events', kind: 'item' as const, order: 1, prints: {}, rev: 1, data: { title: { de: 'Fest' }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de: 'hi' }, ticket } })

  // Wrong behaviour caught: the import stores a link that no save would take. A link that is only not well written still
  // comes back (a backup restores what the platform once stored).
  it.each([['javascript:alert(1)', false], ['example.org/tickets', true]])('an entry with the link %s: stored %s', async (ticket, stored) => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const schema = await schemaWithLink(s)
    expect((await checkImport(schema, [event(ticket)])).length === 0).toBe(stored)
    const call = s.t.mutation(internal.seed.importExport, { site: 'restaurant', files: [], entries: [event(ticket)] })
    if (stored) expect(await call).toMatchObject({ entries: 1, warnings: 1 })
    else expect(await errorOf(call)).toMatchObject({ code: 'INVALID', key: 'errors.importEntryInvalid', params: { path: 'ticket' } })
  })

  // Wrong behaviour caught: the import stores a file of a type that no upload may have.
  it('a file of a type no upload may have is refused, by the CLI before it changes anything', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const storageId = await s.t.run((ctx) => ctx.storage.store(new Blob(['<svg/>'], { type: 'image/svg+xml' })))
    expect(await errorOf(s.t.mutation(internal.seed.importExport, { site: 'restaurant', entries: [], files: [{ id: 'f1', storageId, name: 'bild.svg', mime: 'image/svg+xml', size: 6 }] })))
      .toMatchObject({ code: 'INVALID', key: 'errors.uploadWrongType' })
    const dir = await tempDir()
    const schema = await s.t.run(async (ctx) => (await ctx.db.get(s.site))!.schema)
    await writeFile(join(dir, 'export.json'), JSON.stringify({
      format: 1, site: 'restaurant', name: 'Linde', exportedAt: '2026-11-01T00:00:00Z', schema, schemaRev: 1, contentRev: 1, entries: [], files: [file({ name: 'bild.svg', mime: 'image/svg+xml' })],
    }))
    const run = vi.fn()
    await expect(importSite({ dir, run, upload: vi.fn(), log: () => undefined })).rejects.toThrow('bild.svg')
    expect(run).not.toHaveBeenCalled()
  })
})

describe('import of a text with a library picture', () => {
  // Wrong behaviour caught: the import gives the picture a new file ID inside the German text, so every English text
  // with a picture showed "German changed since the translation" right after the import (v7 case studies).
  it('keeps a current translation current when the picture gets its new file ID', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
    const hash = createHash('sha256').update(bytes).digest('hex')
    const de = `Wein und Jause.\n\n![Ein Hund]($file.${hash})`
    const event = {
      id: 'e1', brick: 'events', kind: 'item' as const, order: 1, rev: 1,
      data: { title: { de: 'Weinabend', en: 'Wine evening' }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de, en: `Wine and a cold platter.\n\n![A dog]($file.${hash})` } },
      prints: { title: { en: printOf('Weinabend') }, description: { en: printOf(de) } },
    }
    await s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', entries: [event],
      files: [{ id: hash, storageId: await s.t.run((ctx) => ctx.storage.store(new Blob([bytes], { type: 'image/webp' }))), name: 'hund.webp', mime: 'image/webp', size: bytes.byteLength, sha256: hash }],
    })
    const events = await s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'events')).collect())
    const row = events.find((e) => (e.data as { description: { de: string } }).description.de.startsWith('Wein und Jause'))
    const description = (row!.data as { description: { de: string } }).description.de
    expect(description).not.toContain(hash)
    expect(row!.prints).toEqual({ title: { en: printOf('Weinabend') }, description: { en: printOf(description) } })
  })
})

describe('import of a backup with the same picture twice', () => {
  // Wrong behaviour caught: two library files of one backup with the same bytes became one on restore, and the second
  // lost its description and kept flag (the entries using it showed the first file's description).
  it('restores two files with the same bytes as two library files, also when imported again', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])
    const hash = createHash('sha256').update(bytes).digest('hex')
    const file = async (id: string, extra: object) => ({ id, storageId: await s.t.run((ctx) => ctx.storage.store(new Blob([bytes], { type: 'image/webp' }))), name: `${id}.webp`, mime: 'image/webp', size: bytes.byteLength, sha256: hash, ...extra })
    const importOnce = async () => s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [await file('a', { alt: { de: 'Hund' }, kept: true }), await file('b', { alt: { de: 'Katze' }, kept: true })], entries: [],
    })
    await importOnce()
    await importOnce()
    const uploads = await s.t.run((ctx) => ctx.db.query('uploads').withIndex('by_site_sha256', (q) => q.eq('site', s.site).eq('sha256', hash)).collect())
    expect(uploads.map((u) => [u.alt, u.kept])).toEqual([[{ de: 'Hund' }, true], [{ de: 'Katze' }, true]])
  })
})

describe('import of a backup made before a row was retired', () => {
  // Wrong behaviour caught: the restore stores a Saturday the lunch week no longer has, so the entry carries a row
  // no form shows and every later save warns about it.
  it('drops the row with its warning and stores the rest', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const day = (dish: string) => ({ dish: { de: dish }, allergens: [] })
    const days = { mo: day('Suppe'), tu: day('Gulasch'), we: day('Strudel'), th: day('Knödel'), fr: day('Fisch'), sa: day('Alt') }
    const result = await s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [], entries: [{ id: 'plan-kw50', brick: 'lunch', kind: 'item', order: 2, data: { weekOf: '2026-12-07', days }, prints: {}, rev: 1 }],
    })
    expect([result.warnings, result.firstWarning]).toEqual([1, expect.objectContaining({ id: 'plan-kw50', path: 'days.sa', key: 'issues.unknownRow' })])
    const [, id] = result.ids[0]!
    const stored = await s.t.run((ctx) => ctx.db.get(id))
    expect(Object.keys(stored!.data.days as object).sort()).toEqual(['fr', 'mo', 'th', 'tu', 'we'])
  })
})

describe('import budget (SPEC 3)', () => {
  // Wrong behaviour caught: an import stores entries over the entry limit (the Studio then cannot save them), and the
  // CLI clears the local site before the platform refuses anything, so a refused import leaves it half-imported.
  it('an export entry over the entry limit is refused with every problem, and nothing is stored or cleared', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const notice = (id: string, text: string) => ({ id, brick: 'notices', kind: 'item' as const, order: 1, data: { text: { de: text } }, prints: {}, rev: 1 })
    const entries = [notice('e1', 'x'.repeat(500 * 1024)), notice('e2', 'kurz'), notice('e3', 'y'.repeat(600 * 1024))]
    const before = await s.t.run((ctx) => ctx.db.query('entries').collect())

    const refused = await errorOf(s.t.mutation(internal.seed.importExport, { site: 'restaurant', files: [], entries }))
    expect(refused).toMatchObject({ code: 'TOO_LARGE', message: 'Eintrag „e1“ ist zu groß (500 KB, höchstens 480 KB).' })
    // This call clears nothing, so the site's own three notices count toward the collection's max too.
    expect(refused.details).toMatchObject({ problems: [
      { message: 'Eintrag „e1“ ist zu groß (500 KB, höchstens 480 KB).' }, { message: 'Eintrag „e3“ ist zu groß (600 KB, höchstens 480 KB).' },
      { message: 'Die Sammlung „notices“ hat 6 Einträge, höchstens 5 gehen.' },
    ] })

    const dir = await tempDir()
    const schema = (await s.t.run((ctx) => ctx.db.get(s.site)))!.schema
    await writeFile(join(dir, 'export.json'), JSON.stringify({
      format: 1, site: 'restaurant', name: 'Linde', schema, schemaRev: 1, contentRev: 1, exportedAt: '2026-10-14T00:00:00.000Z', entries, files: [],
    }))
    const { run, upload, calls } = localOf(s)
    await expect(importSite({ dir, run, upload, log: () => undefined })).rejects.toThrow([
      'The platform would refuse this export:',
      '  ✗ Entry e1 (notices) is 501 KiB; the limit is 480 KiB.',
      '  ✗ Entry e3 (notices) is 601 KiB; the limit is 480 KiB.',
      'Nothing was imported. Fix these entries in export.json, then run the command again.',
    ].join('\n'))
    expect(calls).toEqual([])
    expect(await s.t.run((ctx) => ctx.db.query('entries').collect())).toEqual(before)
  })
})

describe('local:import and local:pull refuse a target that is not the local backend', () => {
  it('stops before it reads the folder, asks the platform or runs anything', async () => {
    const { s } = await production()
    const key = await pushKey(s, ['pull'])
    vi.stubEnv('CONVEX_DEPLOYMENT', 'prod:happy-animal-123')
    const requests: string[] = []
    const logs: string[] = []
    const deps = {
      env: { GINKO_PLATFORM: PLATFORM, GINKO_KEY: key }, git: async () => '', stdout: () => undefined, log: (l: string) => logs.push(l),
      fetch: async (input: string, init?: RequestInit) => { requests.push(input); return fetchOf(s)(input, init) },
    }
    const missing = join(await tempDir(), 'gibt-es-nicht')
    expect(await local(['import', missing], deps)).toBe(2)
    expect(await local(['pull'], deps)).toBe(2)
    expect(logs).toEqual([expect.stringMatching(/local:import stopped.*not the local backend/), expect.stringMatching(/local:pull stopped.*not the local backend/)])
    expect(requests).toEqual([])
  })
})

describe('import and export of a plan (D107)', () => {
  // Wrong behaviour caught: a backup restored days later made every past plan go online at once, unchecked and with
  // nobody told; and an export lost the stopped state, so a restored stopped plan looked like a plain draft.
  it('a past plan comes back stopped, a future one planned, a stopped one stopped; the export keeps the stop without a person', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const now = Date.now()
    const event = (id: string, extra: object) => ({ id, brick: 'events', kind: 'item' as const, order: 1, prints: {}, rev: 1, state: 'draft' as const, data: { title: { de: id }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de: 'hi' } }, ...extra })
    const { ids } = await s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [], entries: [
        event('past', { publishAt: now - 60_000 }),
        event('future', { publishAt: now + 3_600_000 }),
        event('stopped', { stopped: { at: now - 7_200_000, reason: { code: 'link', href: '/nowhere' } } }),
      ],
    })
    const rows = await s.t.run(async (ctx) => Promise.all(ids.map(async ([key, id]) => {
      const e = (await ctx.db.get(id))!
      return [key, { publishAt: e.publishAt, job: e.publishJob !== undefined, publishBy: e.publishBy, stopped: e.stopped }]
    })))
    expect(Object.fromEntries(rows)).toEqual({
      past: { publishAt: undefined, job: false, publishBy: undefined, stopped: { at: now - 60_000, reason: { code: 'late' } } },
      future: { publishAt: now + 3_600_000, job: true, publishBy: undefined, stopped: undefined },
      stopped: { publishAt: undefined, job: false, publishBy: undefined, stopped: { at: now - 7_200_000, reason: { code: 'link', href: '/nowhere' } } },
    })

    await s.t.run((ctx) => ctx.db.patch(ids[2]![1], { stopped: { at: now - 7_200_000, by: 'u-wirtin', reason: { code: 'link', href: '/nowhere' } } }))
    const { entries } = await s.t.query(internal.backup.snapshot, { site: s.site })
    const keyOf = new Map(ids.map(([key, id]) => [String(id), key]))
    const exported = Object.fromEntries(entries.filter((e) => e.stopped).map((e) => [keyOf.get(e.id), e.stopped]))
    expect(exported).toEqual({
      past: { at: now - 60_000, reason: { code: 'late' } },
      stopped: { at: now - 7_200_000, reason: { code: 'link', href: '/nowhere' } },
    })
  })
})

describe('backup of old addresses', () => {
  // Wrong behaviour caught: the export left out the addresses an entry had before, so after a restore every old link and
  // search result of the site answered 404 instead of the redirect.
  it('restores them, so the site still forwards its old links', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const { s: prod } = await production()
    const local = await setup()
    await prod.as.owner.mutation(api.entries.changeSlug, { site: 'restaurant', opId: opId(), entry: prod.entries.weinabend!, locale: 'de', slug: 'weinverkostung' })
    const dir = await tempDir()
    await exportOf(prod, dir)
    const { run, upload } = localOf(local)
    await importSite({ dir, run, upload, log: () => undefined })

    const restored = await bundleOf(local, 'de')
    expect(restored).toEqual(await bundleOf(prod, 'de'))
    expect(JSON.stringify(restored)).toContain('"oldUrls":{"de":["/veranstaltungen/')
  })
})

describe('backup of unpublished changes', () => {
  /**
   * A wine evening online with changes that wait: a German text with a new picture and a link, its English translation
   * and another picture. Both new pictures are used nowhere else.
   */
  async function withUnpublished() {
    const { s } = await production()
    // The restaurant's events take no pictures in the text; this one does.
    await s.t.run(async (ctx) => {
      const { schema } = (await ctx.db.get(s.site))!
      schema.bricks.events.fields.description.profile = 'rich'
      await ctx.db.patch(s.site, { schema })
    })
    const upload = (name: string) => readyUpload(s, { name, mime: 'image/png', original: name, processed: `webp-${name}` })
    const [cellar, glass] = [await upload('keller.png'), await upload('glas.png')]
    const entry = s.entries.weinabend!
    const save = async (fields: Record<string, unknown>, locale?: string) => {
      const { rev } = (await s.t.run((ctx) => ctx.db.get(entry)))!
      expect(await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry, baseRev: rev, fields, ...(locale ? { locale } : {}) })).toMatchObject({ pending: true })
    }
    await save({ description: { de: `Neuer Text, [Gansl]($events.${s.entries.martinigans!}).\n\n![Keller]($file.${cellar})` }, image: { file: glass, alt: { de: 'Ein Glas Wein' } } })
    await save({ description: { en: `New text.\n\n![Cellar]($file.${cellar})` } }, 'en')
    return s
  }
  const heldOf = (s: Setup) => s.t.run((ctx) => ctx.db.query('pendingChanges').collect())
  const online = (s: Setup) => s.t.run(async (ctx) => (await ctx.db.query('entries').collect()).find((e) => e.brick === 'events' && JSON.stringify(e.data).includes('Weinabend'))!)

  // Wrong behaviour caught: "Save" on an online entry keeps the change beside the entry; the backup left it out without a
  // word, so a restore lost the work. Also: the restored text names pictures and entries of the old site, its current
  // translation counts as outdated, or the site's waiting bytes miss it.
  it('restores them as they waited, with their pictures and links, and they can be published', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const prod = await withUnpublished()
    const local = await setup()
    const dir = await tempDir()
    await exportOf(prod, dir)
    const { run, upload } = localOf(local)
    await importSite({ dir, run, upload, log: () => undefined })

    const before = (await heldOf(prod))[0]!
    const rows = await heldOf(local)
    const entry = await online(local)
    expect(rows.map((r) => [r.entry, r.since, r.at, r.by])).toEqual([[entry._id, before.since, before.at, 'system']])
    const held = rows[0]!
    const uploads = await local.t.run((ctx) => ctx.db.query('uploads').collect())
    const idOf = (name: string) => uploads.find((u) => u.name === name)!._id
    const linkedId = (await local.t.run(async (ctx) => (await ctx.db.query('entries').collect()).find((e) => e.brick === 'events' && JSON.stringify(e.data).includes('Martini-Gansl'))!))._id
    const de = `Neuer Text, [Gansl]($events.${linkedId}).\n\n![Keller]($file.${idOf('keller.png')})`
    expect(held.fields).toEqual({
      description: { ...(before.fields.description as object), de, en: `New text.\n\n![Cellar]($file.${idOf('keller.png')})` },
      image: { file: idOf('glas.png'), alt: { de: 'Ein Glas Wein' } },
    })
    expect(held.prints).toEqual({ ...before.prints, description: { en: printOf(de) } })
    // The website still shows what was online, and both pictures count as used.
    expect(JSON.stringify(entry.data)).not.toContain('Neuer Text')
    const refs = await local.t.run((ctx) => ctx.db.query('fileRefs').withIndex('by_holder', (q) => q.eq('holder', 'pending').eq('holderId', entry._id)).collect())
    expect(refs.map((r) => r.file).sort()).toEqual([idOf('keller.png'), idOf('glas.png')].sort())
    expect((await local.t.run((ctx) => ctx.db.get(local.site)))!.waitingBytes).toBe(await local.t.run((ctx) => waitingSum(ctx, local.site)))

    await local.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: entry._id, lifeRev: entry.lifeRev, rev: entry.rev })
    expect((await online(local)).data).toMatchObject({ description: { de }, image: { file: idOf('glas.png') } })
    expect(await heldOf(local)).toEqual([])
  })

  // Wrong behaviour caught: `ginko pull`, which reads the same snapshot, gets the unpublished values and downloads
  // pictures that nothing online uses.
  it('stay out of a pull, which only says that they wait', async () => {
    const prod = await withUnpublished()
    const pulled = await prod.t.query(internal.push.pull, { site: prod.site })
    const entry = pulled.entries.find((e) => e.id === prod.entries.weinabend)
    expect(entry).toMatchObject({ pending: true })
    expect(entry).not.toHaveProperty('unpublished')
    expect(pulled.files.map((f) => f.name).filter((name) => ['keller.png', 'glas.png'].includes(name))).toEqual([])
  })

  // Wrong behaviour caught: a backup made before the field existed is refused, or gets an empty unpublished change.
  it('a backup without them still imports', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const prod = await withUnpublished()
    const local = await setup()
    const dir = await tempDir()
    await exportOf(prod, dir)
    const file = join(dir, 'export.json')
    const old = JSON.parse(await readFile(file, 'utf8')) as SiteExport
    for (const entry of old.entries) delete entry.unpublished
    await writeFile(file, JSON.stringify(old))
    const { run, upload } = localOf(local)
    expect(await importSite({ dir, run, upload, log: () => undefined })).toMatchObject({ entries: old.entries.length })
    expect(await heldOf(local)).toEqual([])
    expect(await bundleOf(local, 'de')).toEqual(await bundleOf(prod, 'de'))
  })

  const event = { id: 'e1', brick: 'events', kind: 'item' as const, order: 1, prints: {}, rev: 3, data: { title: { de: 'Hoffest' }, when: { from: '2026-11-01', to: '2026-11-02' }, description: { de: 'hi' } } }
  const waits = (fields: Record<string, unknown>, more = {}) => ({ unpublished: { fields, prints: {}, since: 1, at: 2, ...more } })

  // Wrong behaviour caught: an import stores unpublished values the editor cannot open, or puts them beside an entry
  // that takes a save itself, where nobody ever sees them.
  it.each([
    ['an unknown field', { ...event, ...waits({ nope: 'x' }) }, 'nope'],
    ['a value of the wrong type', { ...event, ...waits({ title: 5 }) }, 'title'],
    ['a draft', { ...event, state: 'draft' as const, ...waits({ title: { de: 'Neu' } }) }, 'unpublished'],
    ['a removed entry', { ...event, deletedAt: 5, ...waits({ title: { de: 'Neu' } }) }, 'unpublished'],
  ])('refuses %s, in the platform and before it in the CLI', async (_case, entry, path) => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const refused = await errorOf(s.t.mutation(internal.seed.importExport, { site: 'restaurant', files: [], entries: [entry] }))
    expect(refused).toMatchObject({ code: 'INVALID', key: 'errors.importEntryInvalid', params: { id: 'e1', path } })
    const schema = (await s.t.run((ctx) => ctx.db.get(s.site)))!.schema
    expect(await checkImport(schema, [entry])).toEqual([expect.stringContaining('Entry e1 (events)')])
  })

  // Wrong behaviour caught: a value that waited while the field changed online is published over the newer one after a
  // restore, without the refusal the exported site gives; also when a dated change of the field came due before the import.
  it('a field that changed online since its unpublished value was saved is still refused at publish', async () => {
    vi.stubEnv('GINKO_LOCAL', '1')
    const s = await setup()
    const { ids } = await s.t.mutation(internal.seed.importExport, {
      site: 'restaurant', files: [], entries: [
        { ...event, id: 'marked', ...waits({ title: { de: 'Neu' } }, { conflicts: ['title'] }) },
        { id: 'due', brick: 'menu', kind: 'item', order: 50, prints: {}, rev: 1, data: { category: 'starters', name: { de: 'Suppe' }, price: { amount: 500 }, allergens: ['A'], veg: 'none' },
          changes: [{ from: '2020-01-01', set: { price: { amount: 600 } } }], ...waits({ price: { amount: 550 } }) },
        { ...event, id: 'free', ...waits({ title: { de: 'Neu' } }) },
      ],
    })
    const publish = (id: Id<'entries'>) => s.as.owner.mutation(api.entries.publish, { site: 'restaurant', opId: opId(), entry: id, lifeRev: 1 })
    for (const [, id] of ids.slice(0, 2)) expect(await errorOf(publish(id))).toMatchObject({ code: 'CHANGED_SINCE', key: 'errors.liveChangedMeanwhile' })
    expect(await publish(ids[2]![1])).toMatchObject({ state: 'live' })
    // The export says it: the first two again, the published one no longer waits.
    const { entries } = await s.t.query(internal.backup.snapshot, { site: s.site })
    const conflicts = new Map(entries.map((e) => [e.id as string, e.unpublished?.conflicts]))
    expect(ids.map(([key, id]) => [key, conflicts.get(id)])).toEqual([['marked', ['title']], ['due', ['price']], ['free', undefined]])
  })
})

describe('open requests in a backup', () => {
  // Wrong behaviour caught: requests that wait for a yes are not in a backup, and nobody is told.
  it('stay out, and the CLI export and the Studio get their number', async () => {
    const { s } = await production()
    const request = (status: 'open' | 'rejected') => s.t.run((ctx) => ctx.db.insert('proposals', {
      site: s.site, op: 'save', brick: 'menu', args: {}, base: {}, sentence: 'x', author: 'u-koch', via: 'ui', status, createdAt: 1,
    }))
    const key = await pushKey(s, ['export'])
    expect(await (await getExport(s, key)).json()).not.toHaveProperty('openRequests')
    for (const status of ['open', 'open', 'rejected'] as const) await request(status)
    expect(await (await getExport(s, key)).json()).toMatchObject({ openRequests: 2 })
    expect(await s.as.owner.query(api.backup.openRequests, { site: 'restaurant' })).toBe(2)
    expect((await errorOf(s.as.cook.query(api.backup.openRequests, { site: 'restaurant' }))).code).toBe('FORBIDDEN')
  })
})
