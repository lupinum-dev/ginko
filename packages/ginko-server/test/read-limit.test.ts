// The reads that load every entry of a site stay under Convex's 16 MiB read limit when the site is full to its budget
// (SITE_BUDGET): live entries and the trash together. convex-test enforces the limit only when asked
// (`setup({ transactionLimits: true })`).
import { entryBytes, SITE_BUDGET, type MigrationDescriptor, type Schema } from '@lupinum/ginko/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from '../convex/_generated/api'
import { treesOf } from '../convex/lib/content'
import { OPEN_BYTES } from '../convex/lib/policy'
import { putTrees } from '../convex/lib/trees'
import { errorOf, setup } from './setup'

const NOW = Date.parse('2026-10-08T10:00:00Z')

afterEach(() => {
  vi.useRealTimers()
})

describe('a site full to its budget', () => {
  // Wrong behaviour caught: a read of all entries (the areas, the search, Today's lines, the planned list) loads the
  // live entries and the trash more than once, passes 16 MiB at a full budget and the page stops loading for good.
  it('is read by the areas, the search, Today, the planned list and the backup within the read limit', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const s = await setup({ transactionLimits: true })
    // Live and trash each hold the budget, in entries of the largest size the budget allows; every live one is a planned
    // draft with a planned change, so the planned list reads each of them again.
    const size = SITE_BUDGET.entryBytes - 30_000
    const count = Math.floor(SITE_BUDGET.siteBytes / size)
    await s.t.run(async (ctx) => {
      for (const trashed of [false, true]) {
        for (let i = 0; i < count; i++) {
          const entry = await ctx.db.insert('entries', {
            site: s.site, brick: 'notices', kind: 'item', order: i + 1, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, bytes: size,
            data: { text: { de: `Aviso ${i} ${'x '.repeat(size / 2)}` } },
            ...(trashed ? { deletedAt: NOW - 1000 } : { state: 'draft' as const, publishAt: NOW + 2 * 24 * 60 * 60 * 1000 }),
          })
          if (!trashed) await ctx.db.insert('datedChanges', { site: s.site, entry, brick: 'notices', from: '2026-10-20', fields: { text: { de: 'später' } }, prints: {}, revs: {}, at: NOW })
        }
      }
      // What waits is full too: unpublished changes, and open requests, which the backup counts in a read of its own.
      for (const entry of [s.entries.weinabend!, s.entries.martinigans!]) {
        await ctx.db.insert('pendingChanges', { site: s.site, entry, brick: 'events', fields: { description: { de: 'x '.repeat(SITE_BUDGET.waitingBytes / 4) } }, prints: {}, revs: {}, by: 'u-wirtin', since: NOW, at: NOW })
      }
      for (let i = 0; i < 7; i++) {
        await ctx.db.insert('proposals', { site: s.site, op: 'save', brick: 'notices', args: { x: 'x'.repeat(OPEN_BYTES / 7) }, base: {}, sentence: 'x', author: 'u-koch', via: 'ui', status: 'open', createdAt: NOW })
      }
    })
    const as = s.as.owner
    const areas = await as.query(api.sites.areas, { site: 'restaurant' })
    expect(areas.find((a) => a.brick === 'notices')!.count).toBeGreaterThanOrEqual(count)
    expect((await as.query(api.search.studio, { site: 'restaurant', query: 'aviso' })).entries.length).toBeGreaterThan(0)
    await as.query(api.sites.today, { site: 'restaurant' })
    expect((await as.query(api.planned.list, { site: 'restaurant' })).rows.length).toBeGreaterThan(0)
    expect((await as.query(api.backup.download, { site: 'restaurant' })).entries.filter((e) => e.unpublished)).toHaveLength(2)
    expect(await as.query(api.backup.openRequests, { site: 'restaurant' })).toBe(7)
    // Filling a whole site budget takes about 4 s alone and more on a busy machine, past vitest's 5 s default.
  }, 30_000)

  // Wrong behaviour caught: the export asked the database twice for each entry and once or more for each file. Convex
  // allows 4,096 reads per call, so a site with many small entries could not be backed up or pulled at all.
  it('can be exported and pulled with as many entries as it may hold', async () => {
    const s = await setup({ transactionLimits: true })
    const files = 500
    for (let done = 0; done < SITE_BUDGET.entries; done += 500) {
      await s.t.run(async (ctx) => {
        for (let i = done; i < done + 500; i++) {
          const entry = await ctx.db.insert('entries', { site: s.site, brick: 'notices', kind: 'item', order: i + 1, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, bytes: 50, data: { text: { de: `Aviso ${i}` } } })
          if (i >= files) continue
          const storageId = await ctx.storage.store(new Blob([`file ${i}`]))
          const file = await ctx.db.insert('uploads', { site: s.site, uploader: 'u-wirtin', storageId, name: `${i}.pdf`, size: 8, mime: 'application/pdf', status: 'ready', attempts: 0 })
          await ctx.db.insert('fileRefs', { site: s.site, file, holder: 'entry', holderId: entry })
        }
      })
    }
    for (const read of [internal.backup.snapshot, internal.push.pull]) {
      const { entries, files: exported } = await s.t.query(read, { site: s.site })
      expect([entries.length >= SITE_BUDGET.entries, exported.length]).toEqual([true, files])
    }
  }, 30_000)
})

describe('a release that changes the model of a big site', () => {
  /** The restaurant with `count` more events (490 online, the rest in the trash), each with an address and `text`. */
  async function withEvents(count: number, text: string) {
    const s = await setup({ transactionLimits: true })
    await s.t.run(async (ctx) => {
      // The corpus names pictures that no upload has.
      for (const row of await ctx.db.query('entries').collect()) await ctx.db.patch(row._id, { data: JSON.parse(JSON.stringify(row.data, (key, x: unknown) => (/^images?$/.test(key) ? undefined : x))) })
      const { schema } = (await ctx.db.get(s.site))!
      schema.bricks.events.max = 500
      await ctx.db.patch(s.site, { schema })
    })
    const fields = await s.t.run(async (ctx) => (await ctx.db.get(s.site))!.schema.bricks.events.fields)
    for (let done = 0; done < count; done += 100) {
      await s.t.run(async (ctx) => {
        for (let i = done; i < Math.min(done + 100, count); i++) {
          const data = { title: { de: `Fest ${i}` }, slug: { de: `fest-${i}` }, when: { from: '2027-01-01', to: '2027-01-02' }, description: { de: text, en: text } }
          const trees = i < 490 ? await treesOf(fields, data) : { json: '', bytes: 0 }
          const entry = await ctx.db.insert('entries', { site: s.site, brick: 'events', kind: 'item', order: 100 + i, rev: 1, fieldRevs: {}, lifeRev: 1, prints: {}, data, bytes: entryBytes(data), treeBytes: trees.bytes, ...(i < 490 ? {} : { deletedAt: NOW }) })
          await ctx.db.insert('slugs', { site: s.site, brick: 'events', locale: 'de', slug: `fest-${i}`, entry })
          await putTrees(ctx, s.site, entry, trees.json)
        }
      })
    }
    return s
  }
  async function release(s: Awaited<ReturnType<typeof setup>>, change: (schema: Schema) => Partial<MigrationDescriptor>) {
    const site = await s.t.run(async (ctx) => (await ctx.db.get(s.site))!)
    const schema = structuredClone(site.schema) as Schema
    schema.migrations.push({ id: '2026-12-01-events', rename: [], remove: [], fill: [], keepOld: 30, ...change(schema) })
    return s.t.mutation(internal.release.release, { site: s.site, actor: 'pushkey:test', commit: 'a'.repeat(40), expectedSchemaRev: site.schemaRev, expectedContentRev: site.contentRev, schema, writes: [] })
  }

  // Wrong behaviour caught: the purge asked the database five times for each entry, so a release that removes a brick
  // with 990 entries passed Convex's 4,096 lookups and failed for good, although it may delete 1,000.
  it('deletes a removed brick with as many entries as a release may delete', async () => {
    const s = await withEvents(990, 'kurz')
    await release(s, (schema) => {
      delete schema.bricks.events
      return { remove: ['events'] }
    })
    const left = await s.t.run(async (ctx) => [await ctx.db.query('entries').collect(), await ctx.db.query('slugs').collect()].map((rows) => rows.filter((row) => row.brick === 'events').length))
    expect(left).toEqual([0, 0])
  }, 30_000)

  // Wrong behaviour caught: more text than one call may read ended in "Server Error", which names no way out.
  it('refuses a rename in more text than one release can change, with the way out', async () => {
    const s = await withEvents(490, 'x '.repeat(2100))
    const rename = release(s, (schema) => {
      const brick = schema.bricks.events as Schema['bricks'][string] & { body?: string }
      brick.fields.info = brick.fields.description!
      delete brick.fields.description
      brick.body = 'info'
      brick.tasks = JSON.parse(JSON.stringify(brick.tasks).replaceAll('"description"', '"info"')) as typeof brick.tasks
      return { rename: [{ from: 'events.description', to: 'info' }] }
    })
    expect(await errorOf(rename)).toMatchObject({ code: 'RELEASE_TOO_LARGE', key: 'errors.releaseTooLarge' })
  }, 30_000)
})
