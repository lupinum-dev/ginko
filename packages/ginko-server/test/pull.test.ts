// @vitest-environment node
// `ginko pull` against the platform (spec 5.6, D3): the CLI's real command, GET /pull on the test backend, the files
// read back by the file reader. (Node: the CLI writes and reads a site folder on disk.)
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { main } from '../../../packages/ginko/src/cli/index.ts'
import type { Note } from '../../../packages/ginko/src/cli/note.ts'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { opId, setup } from './setup'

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

async function pull(s: Setup, root: string, ...args: string[]) {
  const key = (await s.as.owner.mutation(api.release.createPushKey, { site: 'restaurant', label: 'Laptop', scopes: ['pull'] })).key
  const logs: string[] = []
  const stdout: string[] = []
  const code = await main(['pull', ...args, '--config', join(root, 'ginko.config.ts')], {
    env: { GINKO_PLATFORM: PLATFORM, GINKO_KEY: key }, git: async () => '', stdout: (t) => stdout.push(t), log: (l) => logs.push(l), fetch: fetchOf(s),
  })
  return { code, logs, result: JSON.parse(stdout.join('')) as Record<string, unknown> }
}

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

  // Wrong behaviour caught: images stay behind, come back as the site's processed copies, or lose their crop point.
  it('saves an image as uploaded under public/media/<brick>/ with its focus point in the value', async () => {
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
    const { code, result } = await pull(s, root, 'events')
    expect([code, result.images]).toEqual([0, 1])
    expect(await readFile(join(root, 'public/media/events/garten-abend.jpg'), 'utf8')).toBe(original)
    const name = (await row(s, made.entry)).name!
    const file = (await ls(root, 'content/events')).find((f) => f.includes(name) && !/\.en\./.test(f))!
    expect(await text(root, `content/events/${file}`)).toContain('image:\n  src: /media/events/garten-abend.jpg\n  alt: Der Garten\n  focus: { x: 0.25, y: 0.75 }\n')
    expect((await noteOf(root)).bricks.events!.uploads['/media/events/garten-abend.jpg']).toEqual({ upload, sha256: createHash('sha256').update(original).digest('hex'), focus: { x: 0.25, y: 0.75 } })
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
