// @vitest-environment node
// `ginko pull`, `ginko diff` and `ginko push` against the platform (spec 5.6, D3): the CLI's real commands, GET /pull and
// POST /push on the test backend, the files read back by the file reader. (Node: the CLI writes and reads a site folder
// on disk, and the platform processes uploaded images with sharp.)
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { serializeSchema, type Schema } from '@lupinum/ginko/internal'
import { readContent } from '../../../packages/ginko-content/src/read.ts'
import { loadConfig, loadMigrations } from '../../../packages/ginko/src/cli/config.ts'
import { main } from '../../../packages/ginko/src/cli/index.ts'
import type { Note } from '../../../packages/ginko/src/cli/note.ts'
import { createPlatform } from '../../../packages/ginko/src/cli/platform.ts'
import { release } from '../../../packages/ginko/src/cli/release.ts'
import { api, internal } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { opId, people, setup } from './setup'
import { siteCopy } from './sites'

type Setup = Awaited<ReturnType<typeof setup>>

const PLATFORM = 'https://platform.test'
const STORAGE = 'https://some-deployment.convex.cloud/api/storage/'
const RESTAURANT = resolve(import.meta.dirname, '../../../sites/restaurant/ginko.config.ts')

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** The CLI's network: the backend's routes, and storage URLs by the file's sha256 (as convex-test builds them). */
function fetchOf(s: Setup) {
  return async (input: string, init?: RequestInit) => {
    if (input.startsWith(STORAGE)) {
      const sha = input.slice(STORAGE.length)
      const bytes = await s.t.run(async (ctx) => {
        const row = (await ctx.db.system.query('_storage').collect()).find((f) => f.sha256 === sha)
        return row ? (await ctx.storage.get(row._id))?.arrayBuffer() ?? null : null
      })
      return bytes ? new Response(bytes) : new Response(null, { status: 404 })
    }
    const { pathname, search } = new URL(input)
    // The platform processes an upload in a scheduled action: it has run before the CLI asks whether it is ready.
    if (pathname === '/push/upload' && (init?.method ?? 'GET') === 'GET') {
      await new Promise((done) => setTimeout(done, 0))
      await s.t.finishInProgressScheduledFunctions()
    }
    return s.t.fetch(pathname + search, init)
  }
}

/** An empty site folder whose ginko.config.ts is the restaurant's. */
async function siteFolder() {
  const root = await mkdtemp(join(tmpdir(), 'ginko-pull-'))
  dirs.push(root)
  await writeFile(join(root, 'ginko.config.ts'), `export { default } from ${JSON.stringify(pathToFileURL(RESTAURANT).href)}\n`)
  return root
}

/** One CLI command in the site folder `root`, with a new key of the owner (pull: scope pull only, as a laptop key may be). */
async function cli(s: Setup, root: string, argv: string[], site = 'restaurant', opts: { scopes?: ('pull' | 'push')[]; fetch?: ReturnType<typeof fetchOf> } = {}) {
  const scopes = opts.scopes ?? (argv[0] === 'pull' ? ['pull'] : ['pull', 'push'])
  const key = (await s.as.owner.mutation(api.release.createPushKey, { site, label: 'Laptop', scopes })).key
  const logs: string[] = []
  const stdout: string[] = []
  const code = await main([...argv, '--config', join(root, 'ginko.config.ts')], {
    env: { GINKO_PLATFORM: PLATFORM, GINKO_KEY: key }, git: async () => '', stdout: (t) => stdout.push(t), log: (l) => logs.push(l), fetch: opts.fetch ?? fetchOf(s),
  })
  return { code, logs, result: JSON.parse(stdout.join('')) as Record<string, unknown> }
}
const pull = (s: Setup, root: string, ...args: string[]) => cli(s, root, ['pull', ...args])
const push = (s: Setup, root: string, ...args: string[]) => cli(s, root, ['push', ...args])

const ls = async (root: string, dir: string) => (await readdir(join(root, dir))).sort()
const text = (root: string, rel: string) => readFile(join(root, rel), 'utf8')
const noteOf = async (root: string) => JSON.parse(await text(root, '.ginko/pull.json')) as Note
const row = (s: Setup, id: Id<'entries'>) => s.t.run(async (ctx) => (await ctx.db.get(id))!)
const nameOf = async (s: Setup, id: string) => (await row(s, s.entries[id]!)).name!

describe('ginko pull', () => {
  // Wrong behaviour caught: a Studio brick cannot become files, the manual order is lost, or the note does not know
  // what the pull wrote (so push could not tell what changed).
  it('writes nothing with --dry-run, then the entries as files in their order, and a note with the rev and a hash per root', async () => {
    const s = await setup()
    const root = await siteFolder()
    const dry = await pull(s, root, 'menu', '--dry-run')
    expect([dry.code, dry.result.dryRun, existsSync(join(root, 'content')), existsSync(join(root, '.ginko'))]).toEqual([0, true, false, false])
    expect(dry.logs).toContain('Nothing was written (--dry-run).')
    expect([dry.logs.some((l) => l.startsWith('would write content/menu/')), dry.logs.some((l) => l.startsWith('would have'))]).toEqual([true, false])
    const { code, result } = await pull(s, root, 'menu', 'notices', 'contact')
    expect([code, result.ok]).toEqual([0, true])
    const menu = await ls(root, 'content/menu')
    const order = (await s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'menu')).collect())).filter((e) => !e.deletedAt).sort((a, b) => a.order - b.order)
    expect(menu.filter((f) => /^\d+\.[a-z0-9-]+\.md$/.test(f) || /^\d+\.[a-z0-9-]+\.yml$/.test(f)).map((f) => f.replace(/\.(md|yml)$/, ''))).toEqual(order.map((e, i) => `${i + 1}.${e.name}`).sort())
    expect(await ls(root, 'content')).toEqual(['contact.md', 'menu', 'notices'])
    const saibling = await nameOf(s, 'menu-saibling')
    const note = await noteOf(root)
    expect(note.bricks.menu!.entries[saibling]).toMatchObject({ id: s.entries['menu-saibling'], rev: 1, rank: 1, roots: { price: expect.any(String), $changes: expect.any(String) } })
    expect(await text(root, '.ginko/.gitignore')).toBe('*\n')
    expect(existsSync(join(root, '.ginko/stage'))).toBe(false)
  })

  // Wrong behaviour caught: an entry whose image is null (as the local demo data has it) keeps a print for the alt from
  // before; the writer marks that alt under `$outdated` in a translation file that holds no alt, or the read back counts
  // the left-out null as another value, and nothing of the brick is pulled.
  it('pulls an entry with a print for the alt of an image it no longer has, and a second pull changes nothing', async () => {
    const s = await setup()
    const id = s.entries['weinabend']!
    await s.t.run(async (ctx) => {
      const entry = (await ctx.db.get(id))!
      await ctx.db.patch(id, { data: { ...entry.data as object, image: null } })
    })
    expect(Object.keys((await row(s, id)).prints)).toContain('image.alt')
    const root = await siteFolder()
    const first = await pull(s, root, 'events')
    expect([first.code, first.result.refused], first.logs.join('\n')).toEqual([0, undefined])
    expect((await pull(s, root, 'events')).result).toMatchObject({ files: 0, removed: 0 })
  })

  // Wrong behaviour caught: a pull without changes rewrites files (git shows noise), or a reorder renumbers the folder.
  it('changes nothing on a second pull, and a move in the Studio renames only the two files that swap', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const before = await ls(root, 'content/menu')
    expect((await pull(s, root, 'menu')).result).toMatchObject({ files: 0, removed: 0 })
    expect(await ls(root, 'content/menu')).toEqual(before)
    const second = await s.t.run(async (ctx) => (await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'menu')).collect()).sort((a, b) => a.order - b.order)[1]!)
    await s.as.owner.mutation(api.entries.move, { site: 'restaurant', opId: opId(), entry: second._id, direction: 'up' })
    const { logs } = await pull(s, root, 'menu')
    expect(logs.filter((l) => l.startsWith('renamed') && !l.includes('.en.'))).toHaveLength(2)
    expect(await ls(root, 'content/menu')).toContain(before.find((f) => f.startsWith('2.'))!.replace(/^2\./, '1.'))
  })

  // Wrong behaviour caught: a pull overwrites work in the files that was not pushed or committed.
  it('refuses a file changed since the last pull, writes the rest, and takes the version of the Studio with --force', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const saiblingName = await nameOf(s, 'menu-saibling')
    const saibling = (await ls(root, 'content/menu')).find((f) => f.includes(`.${saiblingName}.`) && !/\.en\./.test(f))!
    await writeFile(join(root, 'content/menu', saibling), (await text(root, `content/menu/${saibling}`)).replace(/^price: .*$/m, 'price: 99'))
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.entries['menu-frittaten']!, baseRev: 1, fields: { price: { amount: 777 } }, publish: true })
    const refused = await pull(s, root, 'menu')
    expect(refused.code).toBe(1)
    expect(refused.result.refused).toEqual([`menu/${saibling}: changed since your last pull. Commit or discard the change, or pull --force.`])
    expect(await text(root, `content/menu/${saibling}`)).toContain('price: 99\n')
    const frittaten = await nameOf(s, 'menu-frittaten')
    expect(refused.logs.some((l) => l.startsWith('wrote content/menu/') && l.includes(frittaten))).toBe(true)
    expect((await pull(s, root, 'menu', '--force')).code).toBe(0)
    expect(await text(root, `content/menu/${saibling}`)).toContain('price: 13.5\n')
  })

  // Wrong behaviour caught: an entry removed in the Studio stays as a file, so the next push would bring it back.
  it('removes the file of an entry removed in the Studio', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'notices')
    const gone = await row(s, s.entries['notice-urlaub']!)
    await s.as.owner.mutation(api.entries.remove, { site: 'restaurant', opId: opId(), entry: gone._id, lifeRev: gone.lifeRev })
    const { logs } = await pull(s, root, 'notices')
    expect(logs.some((l) => l.startsWith('removed content/notices/') && l.includes(gone.name!))).toBe(true)
    expect((await ls(root, 'content/notices')).some((f) => f.includes(gone.name!))).toBe(false)
    expect((await noteOf(root)).bricks.notices!.entries[gone.name!]).toBeUndefined()
  })

  // Wrong behaviour caught: the first pull turns every older text (stored with a leading line break) into a change.
  it('writes an older text without its leading line break, and notes it as the files give it', async () => {
    const s = await setup()
    const root = await siteFolder()
    await s.t.run(async (ctx) => {
      const legal = (await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'legal')).first())!
      const data = legal.data as { imprint: Record<string, string> }
      await ctx.db.patch(legal._id, { data: { ...data, imprint: { ...data.imprint, de: `\n${data.imprint.de}` } } })
    })
    expect((await pull(s, root, 'legal')).code).toBe(0)
    expect(await text(root, 'content/legal.md')).not.toMatch(/imprint: \|[-+]?\n\s*\n/)
    expect((await pull(s, root, 'legal')).result).toMatchObject({ files: 0 })
  })

  // Wrong behaviour caught: pull stops with a bare YAMLException ("the input is empty") on an entry that holds an empty
  // text; or an emptied translation, which the files leave out, reads back as a difference and the pull is refused.
  it('writes an empty text as two quotes, leaves an empty translation out, and a second pull changes nothing', async () => {
    const s = await setup()
    const root = await siteFolder()
    await s.t.run(async (ctx) => {
      const legal = (await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'legal')).first())!
      const data = legal.data as { privacy: Record<string, string> }
      await ctx.db.patch(legal._id, { data: { ...data, imprint: { de: '' }, privacy: { ...data.privacy, en: '' } } })
    })
    const first = await pull(s, root, 'legal')
    expect(first.code, first.logs.join('\n')).toBe(0)
    expect(await text(root, 'content/legal.md')).toMatch(/^imprint: ""$/m)
    expect(existsSync(join(root, 'content/legal.en.md'))).toBe(false)
    expect((await pull(s, root, 'legal')).result).toMatchObject({ files: 0 })
  })

  // Wrong behaviour caught: pull refuses an entry that has no value for a list field ("reads back with other values"),
  // because the file reader gives every list field a list. Entries saved before a list field came are in this state.
  it('pulls an entry that has no value for a list field, and a push after it sends nothing', async () => {
    const s = await setup()
    const root = await siteFolder()
    await s.t.run(async (ctx) => {
      const gallery = (await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'gallery')).first())!
      const { images: _images, ...data } = gallery.data as Record<string, unknown>
      await ctx.db.patch(gallery._id, { data })
    })
    const first = await pull(s, root, 'gallery')
    expect(first.code, first.logs.join('\n')).toBe(0)
    expect((await push(s, root, 'gallery')).logs).toEqual(['Nothing to send.'])
    expect((await pull(s, root, 'gallery')).result).toMatchObject({ files: 0 })
  })

  // Wrong behaviour caught: images stay behind, come back as the site's processed copies, or lose their crop point.
  it('saves an image whose original the Studio still has as uploaded, with its focus point, and refuses other bytes', async () => {
    const s = await setup()
    const root = await siteFolder()
    const original = 'original-jpeg-bytes'
    const upload = await s.t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob([original], { type: 'image/jpeg' }))
      const processedId = await ctx.storage.store(new Blob(['webp-copy'], { type: 'image/webp' }))
      return ctx.db.insert('uploads', {
        site: s.site, uploader: 'u-wirtin', storageId, processedId, name: 'Garten Abend.JPG', size: original.length, mime: 'image/jpeg',
        width: 640, height: 480, status: 'ready', attempts: 0, focus: { x: 0.25, y: 0.75 }, sha256: createHash('sha256').update(original).digest('hex'),
      })
    })
    const made = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'events', publish: {}, data: {
      title: { de: 'Gartenfest' }, when: { from: '2026-11-20', to: '2026-11-20' }, description: { de: 'Im Garten.' }, image: { file: upload, alt: { de: 'Der Garten' } },
    } }) as { entry: Id<'entries'> }
    // The seeded events point at fixture images that are no uploads: only the new one stays.
    await s.t.run(async (ctx) => {
      for (const e of await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'events')).collect()) if (e._id !== made.entry) await ctx.db.patch(e._id, { deletedAt: Date.now() })
    })
    // Other bytes than the original's hash names (a broken download): refused, nothing saved.
    const other = fetchOf(s)
    const broken = await cli(s, root, ['pull', 'events'], 'restaurant', { fetch: async (input, init) => input.startsWith(STORAGE) ? new Response('other-bytes') : other(input, init) })
    expect([broken.code, broken.logs.at(-1), existsSync(join(root, 'public/media/events/garten-abend.jpg'))]).toEqual([3, '/media/events/garten-abend.jpg arrived with other bytes than the Studio has. Run pull again.', false])
    const { code, result } = await pull(s, root, 'events')
    expect([code, result.images]).toEqual([0, 1])
    expect(await readFile(join(root, 'public/media/events/garten-abend.jpg'), 'utf8')).toBe(original)
    const name = (await row(s, made.entry)).name!
    const file = (await ls(root, 'content/events')).find((f) => f.includes(name) && !/\.en\./.test(f))!
    expect(await text(root, `content/events/${file}`)).toContain('image:\n  src: /media/events/garten-abend.jpg\n  alt: Der Garten\n  focus: { x: 0.25, y: 0.75 }\n')
    expect((await noteOf(root)).bricks.events!.uploads['/media/events/garten-abend.jpg']).toEqual({ upload, sha256: createHash('sha256').update(original).digest('hex'), focus: { x: 0.25, y: 0.75 } })
  })

  // Wrong behaviour caught: pull stops on every photo the Studio processed ("arrived with other bytes"), because it sends
  // the hash of the uploaded original with the processed copy; or the push right after such a pull uploads the photo
  // again or moves its point, or a second pull writes it again.
  it.each(['uploaded in the Studio, whose original went after processing', 'imported from an export, whose original never was here'])('an image %s: pull saves the copy, push sends nothing, a second pull writes nothing', async (how) => {
    const s = await setup()
    const root = await siteFolder()
    const photo = await png('#a53')
    const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')
    const upload = await s.t.run(async (ctx) => {
      const base = { site: s.site, uploader: people.owner, name: 'garten.png', attempts: 0, focus: { x: 0.25, y: 0.75 } }
      if (how.startsWith('uploaded')) {
        const storageId = await ctx.storage.store(new Blob([photo], { type: 'image/png' }))
        return ctx.db.insert('uploads', { ...base, storageId, size: photo.length, mime: 'image/png', status: 'processing' })
      }
      // As seed.ts writes a file an export gave without its original: the processed WebP and the original's hash.
      const storageId = await ctx.storage.store(new Blob([await sharp(photo).webp().toBuffer()], { type: 'image/webp' }))
      return ctx.db.insert('uploads', { ...base, uploader: 'import', storageId, processedId: storageId, size: 40, mime: 'image/webp', width: 8, height: 6, status: 'ready', sha256: hash(photo) })
    })
    if (how.startsWith('uploaded')) {
      await s.t.action(internal.uploadsNode.run, { upload })
      await new Promise((done) => setTimeout(done, 0))
      await s.t.finishInProgressScheduledFunctions()
    }
    const stored = (await s.t.run((ctx) => ctx.db.get(upload)))!
    const served = await s.t.run(async (ctx) => (await ctx.storage.get(stored.processedId!))!.arrayBuffer())
    // The state the test is about: the row's hash names bytes that are not what the Studio serves.
    expect([stored.status, stored.sha256, hash(new Uint8Array(served)) === stored.sha256]).toEqual(['ready', hash(photo), false])
    const made = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'events', publish: {}, data: {
      title: { de: 'Gartenfest' }, when: { from: '2026-12-20', to: '2026-12-20' }, description: { de: 'Im Garten.' }, image: { file: upload, alt: { de: 'Der Garten' } },
    } }) as { entry: Id<'entries'> }
    await s.t.run(async (ctx) => {
      for (const e of await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'events')).collect()) if (e._id !== made.entry) await ctx.db.patch(e._id, { deletedAt: Date.now() })
    })
    const uploads = () => s.t.run(async (ctx) => (await ctx.db.query('uploads').withIndex('by_site', (q) => q.eq('site', s.site)).collect()).length)

    const first = await pull(s, root, 'events')
    expect([first.code, first.result.images], first.logs.join('\n')).toEqual([0, 1])
    const saved = await readFile(join(root, 'public/media/events/garten.webp'))
    expect(hash(saved)).toBe(hash(new Uint8Array(served)))
    expect((await noteOf(root)).bricks.events!.uploads['/media/events/garten.webp']).toEqual({ upload, sha256: hash(saved), focus: { x: 0.25, y: 0.75 } })

    const before = await uploads()
    expect((await push(s, root, 'events')).logs).toEqual(['Nothing to send.'])
    const sent = await push(s, root, 'events', '--yes')
    expect([sent.code, sent.logs]).toEqual([0, []])
    expect(await uploads()).toBe(before)
    expect((await pull(s, root, 'events')).result).toMatchObject({ images: 0, files: 0, removed: 0 })
  })

  // Wrong behaviour caught: the files show a Studio edit that is not on the website, or nobody learns that push will refuse it.
  it('writes the published version of an entry with unpublished changes and names it', async () => {
    const s = await setup()
    const root = await siteFolder()
    const made = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'events', publish: {}, data: { title: { de: 'Weinabend' }, when: { from: '2026-11-20', to: '2026-11-20' }, description: { de: 'Test' } } }) as { entry: Id<'entries'> }
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: made.entry, baseRev: 1, fields: { title: { de: 'Weinabend neu' } } })
    await s.t.run(async (ctx) => {
      for (const e of await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'events')).collect()) if (e._id !== made.entry) await ctx.db.patch(e._id, { deletedAt: Date.now() })
    })
    const { code, logs } = await pull(s, root, 'events')
    expect(code).toBe(0)
    const name = (await row(s, made.entry)).name!
    expect(await text(root, `content/events/${(await ls(root, 'content/events')).find((f) => f.includes(name) && !f.includes('.en.'))!}`)).toContain('title: Weinabend\n')
    expect(logs).toContain(`events/${name}: has unpublished changes in the Studio; the files show the published version. A push refuses it until that is decided.`)
    expect((await noteOf(root)).bricks.events!.entries[name]).toMatchObject({ pending: true })
  })
})

/** A small PNG of one colour, as a camera would never make it but the platform processes like any photo. */
const png = (color: string) => sharp({ create: { width: 8, height: 6, channels: 3, background: color } }).png().toBuffer()

/** The only event of the site: one with an uploaded PNG and a focus point, pulled into `root`. */
async function eventWithImage(s: Setup, root: string) {
  const bytes = await png('#a53')
  const upload = await s.t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob([bytes], { type: 'image/png' }))
    return ctx.db.insert('uploads', {
      site: s.site, uploader: people.owner, storageId, name: 'garten.png', size: bytes.length, mime: 'image/png',
      width: 8, height: 6, status: 'ready', attempts: 0, focus: { x: 0.25, y: 0.75 }, sha256: createHash('sha256').update(bytes).digest('hex'),
    })
  })
  const made = await s.as.owner.mutation(api.entries.create, { site: 'restaurant', opId: opId(), brick: 'events', publish: {}, data: {
    title: { de: 'Gartenfest' }, when: { from: '2026-12-20', to: '2026-12-20' }, description: { de: 'Im Garten.' }, image: { file: upload, alt: { de: 'Der Garten' } },
  } }) as { entry: Id<'entries'> }
  await s.t.run(async (ctx) => {
    for (const e of await ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'events')).collect()) if (e._id !== made.entry) await ctx.db.patch(e._id, { deletedAt: Date.now() })
  })
  const pulled = await pull(s, root, 'events')
  expect(pulled.code, pulled.logs.join('\n')).toBe(0)
  const name = (await row(s, made.entry)).name!
  return { name, file: (await ls(root, 'content/events')).find((f) => f.includes(name) && !/\.en\./.test(f))! }
}

const COMMIT = 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a1b2c3d4'
const IMAGE_PATH = /\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|pdf)/g

/**
 * A new site on the platform for a template whose config names every brick in `studio.bricks`, as an owner moves in:
 * the site row with no bricks, the owner, and a release of the config (which makes the singles from their defaults).
 */
async function studioFor(s: Setup, root: string): Promise<Schema> {
  const config = await loadConfig(join(root, 'ginko.config.ts'))
  const schema = serializeSchema(config)
  await s.t.run(async (ctx) => {
    const site = await ctx.db.insert('sites', { url: schema.url, previewOrigins: [], schema: { ...schema, bricks: {} }, schemaRev: 1, contentRev: 1, entryCount: 0, bytes: 0, release: null, slug: schema.site, name: schema.name })
    await ctx.db.insert('memberships', { site, user: people.owner, email: 'wirtin@example.com', role: 'owner' })
  })
  const { key } = await s.as.owner.mutation(api.release.createPushKey, { site: schema.site, label: 'CI', scopes: ['release'] })
  const platform = createPlatform({ url: PLATFORM, key, fetch: fetchOf(s) })
  await release({ config, commit: COMMIT, platform, branchHead: async () => COMMIT, sleep: async () => undefined, log: () => undefined })
  return schema
}

/**
 * The content of a site folder as the file reader gives it, for comparing two folders: the values (rows without ids),
 * order, old paths, changes, state, outdated translations, and each image by its bytes with its focus point (a path is
 * where a file lies, not what it is).
 */
async function contentOf(root: string, schema: Schema) {
  const asFiles: Schema = { ...schema, bricks: Object.fromEntries(Object.entries(schema.bricks).map(([k, b]) => [k, { ...b, source: 'files' as const }])) }
  const read = await readContent(join(root, 'content'), join(root, 'public'), asFiles, { markdown: 'text', drafts: true, now: new Date('2026-12-01T10:00:00Z') })
  expect(read.errors.map((e) => `${e.file}: ${e.message}`)).toEqual([])
  const strip = (value: unknown): unknown => Array.isArray(value) ? value.map(strip)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([k]) => k !== '_id').map(([k, v]) => [k, strip(v)])) : value
  const entries = Object.fromEntries(Object.entries(read.entries).map(([brick, list]) => [brick, [...list].sort((a, b) => a.id.localeCompare(b.id)).map((e) => ({
    id: e.id, data: strip(e.data), order: (schema.bricks[brick] as { order?: string }).order === 'manual' ? e.order : undefined,
    redirectFrom: e.redirectFrom ?? [], changes: strip(e.changes ?? []), draft: e.draft ?? false, publishAt: e.publishAt ?? null,
    outdated: Object.entries(e.prints ?? {}).flatMap(([leaf, byLocale]) => Object.entries(byLocale ?? {}).filter(([, p]) => p === 'outdated').map(([l]) => `${leaf}:${l}`)).sort(),
  }))]))
  const text = JSON.stringify(entries)
  const shas = new Map<string, string>()
  for (const path of new Set(text.match(IMAGE_PATH) ?? [])) {
    const bytes = await readFile(read.images.get(path) ?? join(root, 'public', path)).catch(() => undefined)
    if (bytes) shas.set(path, createHash('sha256').update(bytes).digest('hex').slice(0, 12))
  }
  const focus = Object.fromEntries([...shas].filter(([path]) => read.files[path]?.focus).map(([path, sha]) => [sha, read.files[path]!.focus]))
  return { entries: JSON.parse(text.replace(IMAGE_PATH, (path) => shas.get(path) ?? path)) as unknown, focus }
}

describe('ginko push', () => {
  // Wrong behaviour caught: a brick cannot move from files into the Studio and back without losing or changing content
  // (images, refs, order, translations, dated changes, old paths), or a pull right after a push finds something to send.
  it.each(['restaurant', 'company'])('%s: the files go into a new Studio and a pull gives back the same content', async (template) => {
    const s = await setup()
    // Every brick in the Studio (as `studio.bricks` naming them all gives), under a slug of its own beside the seeded site.
    const root = await siteCopy(template, dirs, (url) => `import site from ${url}\nconst bricks = Object.fromEntries(Object.entries(site.bricks).map(([k, { source: _, ...b }]) => [k, b]))\nexport default { ...site, site: 'moving-${template}', bricks }\n`)
    const schema = await studioFor(s, root)
    const sent = await cli(s, root, ['push', '--all', '--yes'], schema.site)
    expect(sent.code, sent.logs.join('\n')).toBe(0)
    const again = await cli(s, root, ['push', '--all'], schema.site)
    expect(again.result, again.logs.join('\n')).toMatchObject({ changed: 0, new: 0, removed: 0, focus: 0 })

    const back = await mkdtemp(join(tmpdir(), 'ginko-pull-'))
    dirs.push(back)
    await cp(join(root, 'ginko.config.ts'), join(back, 'ginko.config.ts'))
    await cp(join(root, 'public'), join(back, 'public'), { recursive: true })
    const pulled = await cli(s, back, ['pull', '--all'], schema.site)
    expect(pulled.code, pulled.logs.join('\n')).toBe(0)
    expect(await contentOf(back, schema)).toEqual(await contentOf(root, schema))
    const nothing = await cli(s, back, ['diff', '--all'], schema.site)
    expect(nothing.logs).toEqual(['No differences.'])
  }, 120_000)
  // Wrong behaviour caught: a push overwrites what someone changed in the Studio since the pull, or one refusal stops the
  // other entries; the plan without --yes sends something.
  it('refuses an entry the Studio changed since the pull, sends the others, and sends nothing without --yes', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const saibling = await nameOf(s, 'menu-saibling')
    const frittaten = await nameOf(s, 'menu-frittaten')
    for (const name of [saibling, frittaten]) {
      const file = (await ls(root, 'content/menu')).find((f) => f.includes(`.${name}.`) && !/\.en\./.test(f))!
      await writeFile(join(root, 'content/menu', file), (await text(root, `content/menu/${file}`)).replace(/^price: .*$/m, 'price: 99'))
    }
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: s.entries['menu-frittaten']!, baseRev: 1, fields: { price: { amount: 777 } }, publish: true })
    const refusal = `menu/${frittaten}: changed in the Studio since your last pull, so your change was not sent. Commit your files, run pull --force and make the change again.`
    // A diff and a plan send nothing: they say what a push would do.
    const wouldRefuse = refusal.replace('was not sent', 'would not be sent')
    const diff = await cli(s, root, ['diff', 'menu'])
    expect([diff.code, diff.logs]).toEqual([1, [`change menu/${saibling}: price`, `refused ${wouldRefuse}`]])
    const plan = await push(s, root, 'menu')
    expect(plan.logs.slice(-2)).toEqual([`refused ${wouldRefuse}`, 'Nothing sent. push --yes sends it.'])
    expect((await row(s, s.entries['menu-saibling']!)).data.price).toEqual({ amount: 1350 })
    const sent = await push(s, root, 'menu', '--yes')
    expect([sent.code, sent.result.sent, sent.result.refused]).toEqual([1, 1, [refusal]])
    expect((await row(s, s.entries['menu-saibling']!)).data.price).toEqual({ amount: 9900 })
    expect((await row(s, s.entries['menu-frittaten']!)).data.price).toEqual({ amount: 777 })
    // The note has the rev the push made: the sent entry is no change any more.
    expect((await cli(s, root, ['diff', 'menu'])).logs).toEqual([`refused ${wouldRefuse}`])
  })

  // Wrong behaviour caught: a name in another language that the translation file no longer holds stays on the platform,
  // so the website keeps showing it in that language.
  it('removes the name in another language when the translation file drops its row', async () => {
    const s = await setup()
    await s.t.run(async (ctx) => {
      const schema = (await ctx.db.get(s.site))!.schema as Schema
      ;(schema.bricks.menu as { timeline?: { public: string[] } }).timeline = { public: ['price'] }
      await ctx.db.patch(s.site, { schema })
    })
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const saibling = s.entries['menu-saibling']!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: saibling, baseRev: 1, fields: { price: { amount: 1500 } }, from: day(5), until: day(10), name: { de: 'Sommerpreis', en: 'Summer price' } })
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const name = await nameOf(s, 'menu-saibling')
    const en = (await ls(root, 'content/menu')).find((f) => f.includes(`.${name}.en.`))!
    const file = await text(root, `content/menu/${en}`)
    expect(file).toContain('$changes:\n  - name: Summer price\n')
    await writeFile(join(root, 'content/menu', en), file.replace('$changes:\n  - name: Summer price\n', ''))
    const sent = await push(s, root, 'menu', '--yes')
    expect(sent.code, sent.logs.join('\n')).toBe(0)
    const rows = await s.t.run((ctx) => ctx.db.query('datedChanges').withIndex('by_entry', (q) => q.eq('entry', saibling)).collect())
    expect(rows.filter((r) => !r.cancelled).map((r) => r.name)).toEqual(['Sommerpreis'])
  })

  // Wrong behaviour caught: a push whose call fails notes the unsent file as pulled, so the next diff finds no change,
  // a later push sends nothing and a pull overwrites the file without a refusal.
  it('keeps the old note of an entry a failed call did not send: diff lists it again and pull refuses its file', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const saibling = await nameOf(s, 'menu-saibling')
    const file = (await ls(root, 'content/menu')).find((f) => f.includes(`.${saibling}.`) && !/\.en\./.test(f))!
    await writeFile(join(root, 'content/menu', file), (await text(root, `content/menu/${file}`)).replace(/^price: .*$/m, 'price: 99'))
    const before = (await noteOf(root)).bricks.menu!.entries[saibling]
    const failed = await cli(s, root, ['push', 'menu', '--yes'], 'restaurant', { scopes: ['pull'] })
    expect(failed.code).not.toBe(0)
    expect((await row(s, s.entries['menu-saibling']!)).rev).toBe(1)
    expect((await noteOf(root)).bricks.menu!.entries[saibling]).toEqual(before)
    expect((await cli(s, root, ['diff', 'menu'])).logs).toEqual([`change menu/${saibling}: price`])
    expect((await pull(s, root, 'menu')).result.refused).toEqual([`menu/${file}: changed since your last pull. Commit or discard the change, or pull --force.`])
  })

  // Wrong behaviour caught: one item of a push comes back failed and its file is noted as pulled, or the sent ones are not.
  it('keeps the old note of an item that failed, and notes the sent one with its new rev', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const [saibling, frittaten] = [await nameOf(s, 'menu-saibling'), await nameOf(s, 'menu-frittaten')]
    for (const name of [saibling, frittaten]) {
      const file = (await ls(root, 'content/menu')).find((f) => f.includes(`.${name}.`) && !/\.en\./.test(f))!
      await writeFile(join(root, 'content/menu', file), (await text(root, `content/menu/${file}`)).replace(/^price: .*$/m, 'price: 99'))
    }
    const before = (await noteOf(root)).bricks.menu!.entries
    // The platform answers the item of the frittaten as failed and does not write it.
    const real = fetchOf(s)
    const failing: typeof real = async (input, init) => {
      if (!input.endsWith('/push') || init?.method !== 'POST') return real(input, init)
      const body = JSON.parse(String(init.body)) as { items: { name: string }[] }
      const at = body.items.findIndex((item) => item.name === frittaten)
      if (at < 0) return real(input, init)
      const answer = await (await real(input, { ...init, body: JSON.stringify({ ...body, items: body.items.filter((_, i) => i !== at) }) })).json() as { results: unknown[] }
      answer.results.splice(at, 0, { brick: 'menu', name: frittaten, status: 'failed', code: 'INVALID', message: 'Not valid.' })
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const sent = await cli(s, root, ['push', 'menu', '--yes'], 'restaurant', { fetch: failing })
    expect([sent.result.sent, sent.result.failed]).toEqual([1, [`menu/${frittaten}: Not valid.`]])
    const after = (await noteOf(root)).bricks.menu!.entries
    expect([after[saibling]!.rev, after[frittaten]]).toEqual([2, before[frittaten]])
    expect((await cli(s, root, ['diff', 'menu'])).logs).toEqual([`change menu/${frittaten}: price`])
  })

  // Wrong behaviour caught: a file deleted by mistake removes content in the Studio, or --remove leaves it there.
  it('refuses a missing file without --remove; with it, the language or the entry goes in the Studio', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const saibling = await nameOf(s, 'menu-saibling')
    const frittaten = await nameOf(s, 'menu-frittaten')
    const files = await ls(root, 'content/menu')
    const english = files.find((f) => f.includes(`.${saibling}.en.`))!
    const main = files.find((f) => f.includes(`.${frittaten}.`))!
    await unlink(join(root, 'content/menu', english))
    for (const f of files.filter((f) => f.includes(`.${frittaten}.`))) await unlink(join(root, 'content/menu', f))
    const refused = await push(s, root, 'menu', '--yes')
    expect([refused.code, refused.result.refused]).toEqual([1, [
      `content/menu/${english} is missing. Restore the file, or push --remove to remove its language of menu/${saibling} in the Studio.`,
      `content/menu/${main} is missing. Restore the file, or push --remove to remove menu/${frittaten} in the Studio.`,
    ]])
    expect([(await row(s, s.entries['menu-saibling']!)).rev, (await row(s, s.entries['menu-frittaten']!)).deletedAt]).toEqual([1, undefined])
    const removed = await push(s, root, 'menu', '--yes', '--remove')
    expect(removed.code, removed.logs.join('\n')).toBe(0)
    expect((await row(s, s.entries['menu-saibling']!)).data.name).toEqual({ de: 'Gebeizter Saibling' })
    expect((await row(s, s.entries['menu-frittaten']!)).deletedAt).toEqual(expect.any(Number))
  })

  // Wrong behaviour caught: a focus point set in a file never reaches the Studio, a value without `focus` clears a point
  // nobody removed, or an image of a new entry arrives without its point.
  it('sets a changed focus point, clears one removed from the file, and uploads a new image with its point', async () => {
    const s = await setup()
    const root = await siteFolder()
    const { name, file } = await eventWithImage(s, root)
    const upload = async (id: string) => (await s.t.run((ctx) => ctx.db.get(id as Id<'uploads'>)))!
    const edit = async (from: RegExp, to: string) => writeFile(join(root, 'content/events', file), (await text(root, `content/events/${file}`)).replace(from, to))
    const id = (await noteOf(root)).bricks.events!.uploads['/media/events/garten.png']!.upload

    await edit(/focus: \{ x: 0\.25, y: 0\.75 \}/, 'focus: { x: 0.5, y: 0.4 }')
    expect((await push(s, root, 'events')).logs).toEqual(['focus public/media/events/garten.png: { x: 0.5, y: 0.4 }', 'Nothing sent. push --yes sends it.'])
    expect((await push(s, root, 'events', '--yes')).code).toBe(0)
    expect((await upload(id)).focus).toEqual({ x: 0.5, y: 0.4 })
    await edit(/\n  focus: .*/, '')
    expect((await push(s, root, 'events', '--yes')).code).toBe(0)
    expect((await upload(id)).focus).toBeUndefined()
    // No point in the file and none in the note: nothing to do.
    expect((await push(s, root, 'events')).logs).toEqual(['Nothing to send.'])

    await writeFile(join(root, 'public/media/events/hof.png'), await png('#3a7'))
    const copy = (await text(root, `content/events/${file}`)).replace(/^title: .*$/m, 'title: Hoffest').replace(/^slug: .*$/m, 'slug: hoffest')
      .replace('/media/events/garten.png', '/media/events/hof.png').replace(/(\n  alt: .*)/, '$1\n  focus: { x: 0.1, y: 0.2 }')
    await writeFile(join(root, 'content/events', file.replace(name, 'hoffest')), copy)
    const sent = await push(s, root, 'events', '--yes')
    expect(sent.code, sent.logs.join('\n')).toBe(0)
    expect(sent.logs).toContain('uploaded public/media/events/hof.png')
    const made = (await s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_name', (q) => q.eq('site', s.site).eq('brick', 'events').eq('name', 'hoffest')).unique()))!
    const image = (made.data as { image: { file: string } }).image
    expect([(await upload(image.file)).focus, (await upload(image.file)).status]).toEqual([{ x: 0.1, y: 0.2 }, 'ready'])
  })

  // Wrong behaviour caught: an SVG goes up although the Studio cannot show it, or the sentence does not say what to do.
  it('refuses an entry with an SVG image with the sentence that says what to do', async () => {
    const s = await setup()
    const root = await siteFolder()
    const { name, file } = await eventWithImage(s, root)
    await writeFile(join(root, 'public/logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')
    await writeFile(join(root, 'content/events', file), (await text(root, `content/events/${file}`)).replace('/media/events/garten.png', '/logo.svg').replace(/\n  focus: .*/, ''))
    const refused = await push(s, root, 'events', '--yes')
    expect([refused.code, refused.result.refused]).toEqual([1, [`events/${name}: logo.svg is an SVG. The Studio takes JPEG, PNG and WebP: convert the file, or keep this brick in the repository.`]])
  })
  // Wrong behaviour caught: a translation checked in the files ("still right": the mark removed) stays outdated in the
  // Studio, so the next pull writes the mark back and the files can never clear it.
  it('confirms an outdated translation whose mark the file removed, and the next pull writes no mark', async () => {
    const s = await setup()
    const root = await siteFolder()
    const schnitzel = s.entries['menu-schnitzel']!
    await s.as.owner.mutation(api.entries.save, { site: 'restaurant', opId: opId(), entry: schnitzel, baseRev: 1, locale: 'de', fields: { name: { de: 'Schnitzel vom Kalb' } }, publish: true })
    await pull(s, root, 'menu')
    const name = await nameOf(s, 'menu-schnitzel')
    const english = (await ls(root, 'content/menu')).find((f) => f.includes(`.${name}.en.`))!
    const marked = await text(root, `content/menu/${english}`)
    expect(marked).toMatch(/\$outdated:/)
    await writeFile(join(root, 'content/menu', english), marked.replace(/\$outdated:.*\n(?:\s+- .*\n)*/, ''))
    const plan = await push(s, root, 'menu')
    expect(plan.logs).toEqual([`change menu/${name}: still right in en: name`, 'Nothing sent. push --yes sends it.'])
    expect((await push(s, root, 'menu', '--yes')).code).toBe(0)
    const after = await row(s, schnitzel)
    expect((after.prints as Record<string, Record<string, string>>).name!.en).toBe(createHash('sha256').update(JSON.stringify('Schnitzel vom Kalb')).digest('hex'))
    expect((await pull(s, root, 'menu')).result).toMatchObject({ files: 0 })
    expect(await text(root, `content/menu/${english}`)).not.toMatch(/\$outdated/)
  })

  // Wrong behaviour caught: `push --propose` writes the value at once instead of asking for a yes, notes it as sent (so the
  // next diff forgets it), or the yes does not write it.
  it('proposes a changed value: the entry stays, the Studio has an open proposal, and the yes writes it', async () => {
    const s = await setup()
    const root = await siteFolder()
    await pull(s, root, 'menu')
    const saibling = await nameOf(s, 'menu-saibling')
    const file = (await ls(root, 'content/menu')).find((f) => f.includes(`.${saibling}.`) && !/\.en\./.test(f))!
    await writeFile(join(root, 'content/menu', file), (await text(root, `content/menu/${file}`)).replace(/^price: .*$/m, 'price: 99'))
    const plan = await push(s, root, 'menu', '--propose')
    expect([plan.logs, plan.result.proposals]).toEqual([[`change menu/${saibling}: price`, 'Nothing sent. push --propose --yes opens 1 proposal.'], 1])
    const sent = await push(s, root, 'menu', '--propose', '--yes')
    expect([sent.code, sent.logs, sent.result.sent, sent.result.proposed]).toEqual([0, [`proposed menu/${saibling}`], 0, 1])
    const entry = s.entries['menu-saibling']!
    expect([(await row(s, entry)).rev, (await row(s, entry)).data.price]).toEqual([1, { amount: 1350 }])
    const open = await s.t.run((ctx) => ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', s.site).eq('status', 'open')).collect())
    expect(open.map((p) => [p.op, p.entry, p.author])).toEqual([['save', entry, people.owner]])
    // The note stays: the change waits for the yes, and a second push is refused until someone decides.
    expect((await cli(s, root, ['diff', 'menu'])).logs).toEqual([`refused menu/${saibling}: has an open proposal in the Studio. Accept or decline it there, then pull and push again.`])
    await s.as.admin.mutation(api.proposals.approve, { proposal: open[0]!._id })
    expect((await row(s, entry)).data.price).toEqual({ amount: 9900 })
  })

  // Wrong behaviour caught: a change with no proposal form (a slug, a place, old paths, dated changes, a focus point) is
  // written at once under --propose, or splits the entry into a proposal and a direct write.
  it.each([
    ['a slug change', 'events'],
    ['an order change', 'menu'],
    ['new old paths', 'events'],
    ['dated changes', 'menu'],
    ['a focus change', 'events'],
  ] as const)('refuses an entry that needs %s under --propose and opens no proposal', async (what, brick) => {
    const s = await setup()
    const root = await siteFolder()
    let key: string
    const frontMatter = async (rel: string, lines: string) => {
      const before = await text(root, rel)
      await writeFile(join(root, rel), before.startsWith('---\n') ? before.replace('---\n', `---\n${lines}`) : lines + before)
    }
    if (brick === 'events') {
      const { name, file } = await eventWithImage(s, root)
      const rel = `content/events/${file}`
      key = what === 'a focus change' ? 'public/media/events/garten.png' : `events/${name}`
      // The file name is the slug while they match; a `slug` line gives the page another address.
      if (what === 'a slug change') await frontMatter(rel, 'slug: neues-fest\n')
      if (what === 'new old paths') await frontMatter(rel, '$redirectFrom:\n  - /veranstaltungen/altes-fest\n')
      if (what === 'a focus change') await writeFile(join(root, rel), (await text(root, rel)).replace(/focus: \{ x: 0\.25, y: 0\.75 \}/, 'focus: { x: 0.5, y: 0.4 }'))
    } else {
      await pull(s, root, 'menu')
      const files = (await ls(root, 'content/menu')).filter((f) => !/\.en\./.test(f))
      const first = files[0]!
      const name = first.split('.')[1]!
      key = `menu/${name}`
      if (what === 'dated changes') await frontMatter(`content/menu/${first}`, '$changes:\n  - from: 2027-01-05\n    set:\n      price: 12\n')
      else for (const f of await ls(root, 'content/menu')) if (f.startsWith(`${first.split('.')[0]}.`)) await rename(join(root, 'content/menu', f), join(root, 'content/menu', f.replace(/^\d+/, '9999')))
    }
    const sent = await push(s, root, brick, '--propose', '--yes')
    expect([sent.code, sent.result.refused, sent.result.proposed]).toEqual([1, [`${key}: A proposal cannot carry ${what}: push it without --propose, or change it in the Studio.`], 0])
    expect(await s.t.run(async (ctx) => (await ctx.db.query('proposals').collect()).length)).toBe(0)
  })
})

describe('a rename between pull and push (D4)', () => {
  /** The pulled contact in a folder of its own whose site file renames contact.phone to telephone, with a migration
   *  file that says so; `edit` changes the pulled file first, as a local change not pushed yet. (A folder of its own:
   *  the config loader keeps a module it loaded once per path.) */
  async function renamed(s: Awaited<ReturnType<typeof setup>>, edit?: (text: string) => string) {
    const first = await siteFolder()
    expect((await pull(s, first, 'contact')).code).toBe(0)
    expect(await text(first, 'content/contact.md')).toMatch(/^phone: /m)
    const root = await mkdtemp(join(tmpdir(), 'ginko-pull-'))
    dirs.push(root)
    for (const folder of ['content', '.ginko']) await cp(join(first, folder), join(root, folder), { recursive: true })
    if (edit) await writeFile(join(root, 'content/contact.md'), edit(await text(root, 'content/contact.md')))
    const url = JSON.stringify(pathToFileURL(RESTAURANT).href)
    await writeFile(join(root, 'ginko.config.ts'), `import site from ${url}\nconst { phone, ...fields } = site.bricks.contact.fields\nexport default { ...site, bricks: { ...site.bricks, contact: { ...site.bricks.contact, fields: { ...fields, telephone: phone } } } }\n`)
    await mkdir(join(root, 'migrations'))
    await writeFile(join(root, 'migrations/2026-12-01-telephone.ts'), "export default { rename: { 'contact.phone': 'telephone' } }\n")
    const migrated = await cli(s, root, ['migrate'])
    expect([migrated.code, migrated.result.files], migrated.logs.join('\n')).toEqual([0, 1])
    expect(await text(root, 'content/contact.md')).toMatch(/^telephone: /m)
    const configPath = join(root, 'ginko.config.ts')
    const { key } = await s.as.owner.mutation(api.release.createPushKey, { site: 'restaurant', label: 'CI', scopes: ['release'] })
    const platform = createPlatform({ url: PLATFORM, key, fetch: fetchOf(s) })
    await release({ config: await loadConfig(configPath), migrations: await loadMigrations(configPath), commit: COMMIT, platform, branchHead: async () => COMMIT, sleep: async () => undefined, log: () => undefined })
    return root
  }

  // Wrong behaviour caught: after a rename the files and the Studio speak of different fields, so the next pull refuses
  // the migrated file as changed, diff lists the renamed field, or a push of the new name is refused.
  it('pull, migrate, release: diff finds nothing, a pull writes nothing, and a push of the renamed field arrives', async () => {
    const s = await setup()
    const root = await renamed(s)
    expect((await cli(s, root, ['diff', 'contact'])).logs).toEqual(['No differences.'])
    expect((await pull(s, root, 'contact')).result).toMatchObject({ files: 0, removed: 0 })
    await writeFile(join(root, 'content/contact.md'), (await text(root, 'content/contact.md')).replace(/^telephone: .*$/m, 'telephone: "+43 662 111 111"'))
    expect((await push(s, root, 'contact', '--yes')).code).toBe(0)
    const contact = (await s.t.run((ctx) => ctx.db.query('entries').withIndex('by_site_brick_order', (q) => q.eq('site', s.site).eq('brick', 'contact')).first()))!
    expect([(contact.data as Record<string, unknown>).telephone, 'phone' in (contact.data as object)]).toEqual(['+43 662 111 111', false])
  }, 60_000)

  // Wrong behaviour caught: migrate gives a file with a local change the sha of its rewrite, so the next pull takes
  // the Studio's version over the change without a word.
  it('a file changed since the pull stays changed after migrate: the next pull refuses it and keeps the change', async () => {
    const s = await setup()
    const root = await renamed(s, (t) => t.replace(/^phone: .*$/m, 'phone: "+43 662 222 222"'))
    const pulled = await pull(s, root, 'contact')
    expect([pulled.code, pulled.result.refused]).toEqual([1, ['contact.md: changed since your last pull. Commit or discard the change, or pull --force.']])
    expect(await text(root, 'content/contact.md')).toMatch(/^telephone: "?\+43 662 222 222"?$/m)
  }, 60_000)
})

describe('a collection moved between pull and push (D192, D194)', () => {
  // Wrong behaviour caught: after a collection moved, the files still name old paths under its former address, and a
  // push of a changed list fails with the sentence about a slug's letters, while a pull refuses the changed file.
  it('sends an old path of the former address as the address the site forwards it to, and names one that leads nowhere', async () => {
    const s = await setup()
    const first = await siteFolder()
    const { name, file } = await eventWithImage(s, first)
    const rel = `content/events/${file}`
    await writeFile(join(first, rel), (await text(first, rel)).replace('---\n', '---\n$redirectFrom:\n  - /veranstaltungen/altes-fest\n'))
    expect((await push(s, first, 'events', '--yes')).code).toBe(0)

    // The site file moves the events to /termine and forwards the old address, in a folder of its own (see `renamed`).
    const root = await mkdtemp(join(tmpdir(), 'ginko-pull-'))
    dirs.push(root)
    for (const folder of ['content', '.ginko', 'public']) await cp(join(first, folder), join(root, folder), { recursive: true })
    const url = JSON.stringify(pathToFileURL(RESTAURANT).href)
    await writeFile(join(root, 'ginko.config.ts'), `import site from ${url}\nexport default { ...site, bricks: { ...site.bricks, events: { ...site.bricks.events, route: { ...site.bricks.events.route, de: '/termine/[slug]' } } }, redirects: [...(site.redirects ?? []), { from: '/veranstaltungen/:slug', to: '/termine/:slug' }] }\n`)
    const configPath = join(root, 'ginko.config.ts')
    const oldSlugs = () => s.t.run(async (ctx) => (await ctx.db.query('slugs').collect()).filter((r) => r.old).map((r) => `${r.locale}:${r.slug}`).sort())
    const add = async (path: string) => writeFile(join(root, rel), `${(await text(root, rel)).replace(/(\$redirectFrom:\n(?: {2}- .*\n)+)/, `$1  - ${path}\n`)}`)

    // No release yet: the Studio still has the old address, so a path under it goes as it is.
    await add('/veranstaltungen/vor-dem-umzug')
    const early = await push(s, root, 'events', '--yes')
    expect([early.code, early.logs]).toEqual([0, [`sent events/${name}`]])

    const { key } = await s.as.owner.mutation(api.release.createPushKey, { site: 'restaurant', label: 'CI', scopes: ['release'] })
    await release({ config: await loadConfig(configPath), migrations: await loadMigrations(configPath), commit: COMMIT, platform: createPlatform({ url: PLATFORM, key, fetch: fetchOf(s) }), branchHead: async () => COMMIT, sleep: async () => undefined, log: () => undefined })
    await add('/veranstaltungen/noch-aelter')
    const sent = await push(s, root, 'events', '--yes')
    expect([sent.code, sent.logs]).toEqual([0, [`sent events/${name} (old paths as \`redirects\` forwards them: /veranstaltungen/altes-fest → /termine/altes-fest, /veranstaltungen/vor-dem-umzug → /termine/vor-dem-umzug, /veranstaltungen/noch-aelter → /termine/noch-aelter)`]])
    expect(await oldSlugs()).toEqual(['de:altes-fest', 'de:noch-aelter', 'de:vor-dem-umzug'])

    await add('/archiv/fest-2019')
    const refused = await push(s, root, 'events', '--yes')
    expect([refused.code, refused.result.refused]).toEqual([1, [`${rel}: “/archiv/fest-2019” in $redirectFrom is not an address of events (/termine/[slug], /en/events/[slug]), and \`redirects\` in ginko.config.ts does not forward it to one. Write the old address of the entry, or add the rule.`]])
    expect(await oldSlugs()).toEqual(['de:altes-fest', 'de:noch-aelter', 'de:vor-dem-umzug'])
  }, 60_000)
})
